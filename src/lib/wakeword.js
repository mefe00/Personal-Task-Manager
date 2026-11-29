/**
 * Dynamic Wake Word detection ("Hey <AssistantName>", e.g. "Hey Muzaffer" or
 * "Hey Planning").
 *
 * 1. Primary engine: Browser's continuous SpeechRecognition / webkitSpeechRecognition
 *    configured for Turkish & multi-lingual recognition, matching "Hey <Name>",
 *    "Selam <Name>" or "<Name>" with Turkish phonetic normalization.
 * 2. Fallback engine: Offline Vosk WebAssembly recognizer when Web Speech API
 *    is unavailable.
 */

const MODEL_URL =
  'https://raw.githubusercontent.com/ccoreilly/vosk-browser/gh-pages/models/vosk-model-small-en-us-0.15.tar.gz'

let model = null

/** Normalize Turkish and English text for tolerant wake-word matching. */
export function normalizeWakeText(str = '') {
  return String(str)
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/i̇/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Check whether a recognized utterance contains the wake phrase for `assistantName`. */
export function matchesWakeWord(utterance = '', assistantName = 'Planning') {
  const text = normalizeWakeText(utterance)
  const name = normalizeWakeText(assistantName || 'Planning') || 'planning'
  if (!text || !name) return false

  const candidates = [
    `hey ${name}`,
    `ey ${name}`,
    `hi ${name}`,
    `selam ${name}`,
    `merhaba ${name}`,
  ]
  if (candidates.some((phrase) => text.includes(phrase))) return true

  // Also allow fuzzy match on the name after "hey" / "selam" (e.g. slight STT spelling variation)
  const words = text.split(' ')
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    if ((w === 'hey' || w === 'ey' || w === 'selam' || w === 'merhaba') && words[i + 1]) {
      const target = words[i + 1]
      if (target === name) return true
      if (name.length >= 4 && target.length >= 4) {
        if (target.startsWith(name.slice(0, 4)) || name.startsWith(target.slice(0, 4))) {
          return true
        }
      }
    }
  }
  return false
}

const loadVoskModel = () =>
  (model ??= import('vosk-browser')
    .then(
      ({ Model }) =>
        new Promise((resolve, reject) => {
          const m = new Model(MODEL_URL)
          m.on('load', (message) =>
            message.result ? resolve(m) : reject(new Error('The speech model did not load'))
          )
          m.on('error', (message) => {
            if (m.ready) return
            m.terminate()
            reject(new Error(message.error))
          })
        })
    )
    .catch((error) => {
      model = null
      throw error
    }))

/**
 * Start listening for "Hey <assistantName>"; `onWake` runs each time the phrase
 * is heard. Resolves to a stop function that releases the microphone.
 */
export async function listenForWakeWord(onWake, assistantName = 'Planning') {
  const SpeechRecognition =
    typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)

  // Primary engine: Native Web Speech API (supports Turkish & any custom name like "Muzaffer")
  if (SpeechRecognition) {
    // Verify microphone permission first so NotAllowedError is surfaced cleanly
    const testStream = await navigator.mediaDevices.getUserMedia({ audio: true })
    testStream.getTracks().forEach((t) => t.stop())

    let stopped = false
    let triggeredRecently = false
    const recognition = new SpeechRecognition()
    recognition.lang = 'tr-TR'
    recognition.continuous = true
    recognition.interimResults = true
    recognition.maxAlternatives = 3

    recognition.onresult = (event) => {
      if (stopped || triggeredRecently) return
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i]
        for (let a = 0; a < res.length; a++) {
          const transcript = res[a]?.transcript || ''
          if (matchesWakeWord(transcript, assistantName)) {
            triggeredRecently = true
            try {
              recognition.stop()
            } catch {
              /* ignore */
            }
            onWake()
            return
          }
        }
      }
    }

    recognition.onend = () => {
      if (!stopped && !triggeredRecently) {
        setTimeout(() => {
          if (!stopped && !triggeredRecently) {
            try {
              recognition.start()
            } catch {
              /* already started */
            }
          }
        }, 300)
      }
    }

    recognition.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        stopped = true
      }
    }

    recognition.start()

    return () => {
      stopped = true
      try {
        recognition.onend = null
        recognition.onresult = null
        recognition.stop()
      } catch {
        /* ignore */
      }
    }
  }

  // Fallback engine: Vosk WebAssembly recognizer
  const { KaldiRecognizer } = await loadVoskModel()
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
  })
  const ctx = new AudioContext()
  const normName = normalizeWakeText(assistantName) || 'planning'
  const grammar = JSON.stringify([`hey ${normName}`, 'hey planning', normName, '[unk]'])
  const recognizer = new KaldiRecognizer(ctx.sampleRate, grammar)
  recognizer.on('result', (message) => {
    const text = message.result?.text || ''
    if (matchesWakeWord(text, assistantName) || text.includes(`hey ${normName}`)) {
      onWake()
    }
  })

  const source = ctx.createMediaStreamSource(stream)
  const tap = ctx.createScriptProcessor(4096, 1, 1)
  tap.onaudioprocess = (e) => recognizer.acceptWaveform(e.inputBuffer)
  source.connect(tap)
  tap.connect(ctx.destination)
  ctx.resume()

  return () => {
    tap.disconnect()
    source.disconnect()
    stream.getTracks().forEach((t) => t.stop())
    recognizer.remove()
    ctx.close()
  }
}
