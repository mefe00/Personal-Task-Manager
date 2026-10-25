/**
 * Offline "Hey Planning" detection. Vosk (Kaldi speech recognition compiled to
 * WebAssembly, running in a Web Worker) listens with a two-entry grammar, so
 * it can only ever hear "hey planning" or "something else". No audio leaves
 * the browser; the small English model (about 40 MB) downloads on first use
 * and is kept in IndexedDB after that.
 */

// ponytail: the vosk-browser project's copy (CORS enabled; raw.githubusercontent
// measured ~8x faster than its GitHub Pages site); self-host it if that ever goes away.
const MODEL_URL =
  'https://raw.githubusercontent.com/ccoreilly/vosk-browser/gh-pages/models/vosk-model-small-en-us-0.15.tar.gz'
const GRAMMAR = JSON.stringify(['hey planning', '[unk]'])

let model = null

// vosk-browser's own createModel never settles when the download fails, so
// listen for the worker's error message too.
const loadModel = () =>
  (model ??= import('vosk-browser')
    .then(
      ({ Model }) =>
        new Promise((resolve, reject) => {
          const m = new Model(MODEL_URL)
          m.on('load', (message) => (message.result ? resolve(m) : reject(new Error('The speech model did not load'))))
          m.on('error', (message) => {
            if (m.ready) return // a later, recoverable worker message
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
 * Start listening; `onWake` runs each time the phrase is heard. Resolves to a
 * stop function that releases the microphone.
 */
export async function listenForWakeWord(onWake) {
  const { KaldiRecognizer } = await loadModel()
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
  })
  const ctx = new AudioContext()
  const recognizer = new KaldiRecognizer(ctx.sampleRate, GRAMMAR)
  recognizer.on('result', (message) => message.result?.text?.includes('hey planning') && onWake())

  const source = ctx.createMediaStreamSource(stream)
  // Audio-thread callback, so it keeps running in a background tab.
  const tap = ctx.createScriptProcessor(4096, 1, 1)
  tap.onaudioprocess = (e) => recognizer.acceptWaveform(e.inputBuffer)
  source.connect(tap)
  tap.connect(ctx.destination) // outputs silence; required for the callback to run
  ctx.resume()

  return () => {
    tap.disconnect()
    source.disconnect()
    stream.getTracks().forEach((t) => t.stop())
    recognizer.remove()
    ctx.close()
  }
}
