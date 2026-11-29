import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence, useMotionValue, useSpring, useTransform } from 'framer-motion'
import {
  Mic,
  Square,
  X,
  CheckCircle2,
  Undo2,
  Sparkles,
  AlertTriangle,
  Loader2,
  Clock,
  Pause,
  Play,
  Send,
  FileDown,
  BookOpen,
  Bell,
  StickyNote,
  Check,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { useAuth } from '../../contexts/AuthContext'
import { usePreferences } from '../../contexts/PreferencesContext'
import { providerFor, modelFor, describeError } from '../../lib/assistant'
import {
  INTENT_LABELS,
  TASK_CATEGORY_LABELS,
  recordingToWav,
  blobToInlineAudio,
  loadVoiceContext,
  planVoiceCommand,
  applyApprovedProposals,
  undoPlan,
  speak,
  stopSpeaking,
  chime,
  voiceSettings,
  saveVoiceSettings,
  saveDiaryEntry,
  exportDiaryAsPdf,
  VOICE_SETTINGS_CHANGED,
} from '../../lib/voice'
import { listenForWakeWord } from '../../lib/wakeword'
import { formatDuration, cn } from '../../lib/utils'

const MAX_SHORT_RECORDING_MS = 60000
const MAX_LONG_RECORDING_MS = 60 * 60 * 1000 // 1 hour
const LONG_SEGMENT_MAX_BYTES = 4 * 1024 * 1024 // keep inline audio payload bounded
const SPEECH_LEVEL = 0.12
const END_SILENCE_MS = 1900
const NO_SPEECH_MS = 8000
const ORB = 'conic-gradient(from 0deg, #0a84ff, #5e5ce6, #bf5af2, #ff375f, #ff9f0a, #30d158, #0a84ff)'
const SPRING = { type: 'spring', stiffness: 320, damping: 28 }

const spokenLanguage = () => ((navigator.language || 'tr').toLowerCase().startsWith('tr') ? 'tr-TR' : 'en-US')

/** Siri-style orb: breathes with the microphone level, spins faster while busy. */
function Orb({ level, busy, paused = false }) {
  const scale = useTransform(level, [0, 1], [1, 1.48])
  return (
    <div className="relative grid place-items-center w-44 h-44" aria-hidden="true">
      <motion.div
        style={{ scale: paused ? 1 : scale, backgroundImage: ORB }}
        className="absolute inset-6 rounded-full blur-2xl opacity-70"
      />
      <motion.div
        animate={{ rotate: paused ? 0 : 360 }}
        transition={{ repeat: Infinity, duration: busy ? 1.4 : 6, ease: 'linear' }}
        style={{ scale: paused ? 1 : scale, backgroundImage: ORB }}
        className="relative w-28 h-28 rounded-full shadow-[inset_0_0_36px_rgba(255,255,255,0.5)]"
      />
      <span className="absolute grid place-items-center w-20 h-20 rounded-full bg-black/25 backdrop-blur-md text-white">
        {busy ? (
          <Loader2 className="w-7 h-7 animate-spin" />
        ) : paused ? (
          <Pause className="w-7 h-7" />
        ) : (
          <Mic className="w-7 h-7" />
        )}
      </span>
    </div>
  )
}

/**
 * VoiceCommand - AI Voice Assistant & Long-Form (~1 Hour) Speech Analysis.
 *
 * Features (Workflows 4, 5 & 6):
 *  - Custom Wake Word ("Hey <AssistantName>", e.g. "Hey Muzaffer").
 *  - 8-category Intent Recognition (greetings/chat never trigger task creation).
 *  - User-controlled Long-Form (~1 hour) listening mode with Pause/Resume/Stop/Send.
 *  - 3-part analysis output on Send:
 *      1. Digital Diary (only when enabled in Settings & user explicitly narrates their day) + PDF export
 *      2. 7-dimension Conversation Analysis
 *      3. 4-status Task Proposals + Reminder Proposals with mandatory user confirmation before DB write.
 */
export default function VoiceCommand() {
  const { user } = useAuth()
  const { preferences } = usePreferences()
  const [phase, setPhase] = useState('idle') // idle | listening | thinking | done | error
  const [longMode, setLongMode] = useState(false)
  const [paused, setPaused] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [liveTranscript, setLiveTranscript] = useState('')
  const [outcome, setOutcome] = useState(null)
  const [selectedTasks, setSelectedTasks] = useState({})
  const [selectedReminders, setSelectedReminders] = useState({})
  const [selectedNotes, setSelectedNotes] = useState({})
  const [applying, setApplying] = useState(false)
  const [appliedInfo, setAppliedInfo] = useState(null) // { results, undo }
  const [savedDiary, setSavedDiary] = useState(null)
  const [activeTab, setActiveTab] = useState('proposals') // proposals | analysis | diary | transcript
  const [error, setError] = useState(null)
  const [undoing, setUndoing] = useState(false)
  const [settings, setSettings] = useState(voiceSettings)
  const [wakeReady, setWakeReady] = useState(false)

  const level = useMotionValue(0)
  const smoothLevel = useSpring(level, { stiffness: 260, damping: 22 })
  const phaseRef = useRef('idle')
  const session = useRef(null)
  const pending = useRef(null)
  const audioCtx = useRef(null)
  const talk = useRef(null)
  const startRef = useRef(null)
  const liveTranscriptRef = useRef('')

  const apiKey = preferences?.ai_api_key
  const ready = Boolean(apiKey) && providerFor(apiKey) === 'gemini'
  const assistantName = settings.assistantName || 'Planning'

  const go = useCallback((next) => {
    phaseRef.current = next
    setPhase(next)
  }, [])

  const fail = useCallback(
    (message, needsKey = false) => {
      setError({ message, needsKey })
      go('error')
    },
    [go]
  )

  const release = useCallback(
    (s) => {
      if (!s || s.released) return
      s.released = true
      clearTimeout(s.timer)
      clearInterval(s.clockInterval)
      try {
        s.stt?.stop()
      } catch {
        /* ignore */
      }
      if (s.wakeLock) {
        s.wakeLock.release().catch(() => {})
      }
      if (s.meter) {
        s.meter.onaudioprocess = null
        s.meter.disconnect()
      }
      s.source?.disconnect()
      s.stream?.getTracks().forEach((t) => t.stop())
      if (session.current === s) session.current = null
      level.set(0)
    },
    [level]
  )

  const dropRecording = useCallback(() => {
    const s = session.current
    if (s?.recorder && s.recorder.state !== 'inactive') {
      s.discard = true
      s.recorder.stop()
    }
    release(s)
  }, [release])

  const close = useCallback(() => {
    dropRecording()
    pending.current?.abort()
    stopSpeaking()
    setPaused(false)
    setElapsedSec(0)
    go('idle')
  }, [dropRecording, go])

  const finishConversation = () => {
    dropRecording()
    go('done')
  }

  const processRecording = async (blob, contextPromise, isLongSession, transcriptSnapshot) => {
    go('thinking')
    const ctx = audioCtx.current
    const lang = spokenLanguage()
    const conversation = talk.current
    const request = new AbortController()
    pending.current = request

    try {
      const data = await contextPromise
      let audio = null
      let audioParts = null

      if (isLongSession) {
        // For long recordings, keep compressed WebM/Opus audio if under size cap,
        // and combine with the continuous live transcript so 1-hour sessions never fail
        if (blob.size > 0 && blob.size <= LONG_SEGMENT_MAX_BYTES) {
          const inline = await blobToInlineAudio(blob)
          audioParts = [inline]
        } else if (!transcriptSnapshot?.trim() && blob.size > 0) {
          // Slice the tail/head audio within the inline payload limit
          const sliced = blob.slice(0, LONG_SEGMENT_MAX_BYTES, blob.type || 'audio/webm')
          const inline = await blobToInlineAudio(sliced)
          audioParts = [inline]
        }
      } else {
        audio = await recordingToWav(blob, ctx)
      }

      const plan = await planVoiceCommand({
        apiKey,
        model: modelFor(preferences),
        audio,
        audioParts,
        liveTranscript: transcriptSnapshot,
        context: data,
        history: conversation.history,
        isLongMode: isLongSession,
        signal: request.signal,
      })

      if (request.signal.aborted) return

      conversation.history.push(plan)
      conversation.contextData = data

      // Pre-select all detected proposals so the user can review and confirm with one tap
      const taskMap = {}
      ;(plan.task_proposals || []).forEach((_, idx) => {
        taskMap[idx] = true
      })
      const remMap = {}
      ;(plan.reminder_proposals || []).forEach((r, idx) => {
        remMap[idx] = !r.needs_clarification
      })
      const noteMap = {}
      ;(plan.note_proposals || []).forEach((_, idx) => {
        noteMap[idx] = true
      })

      setSelectedTasks(taskMap)
      setSelectedReminders(remMap)
      setSelectedNotes(noteMap)
      setAppliedInfo(null)

      // Auto-save diary entry if a valid Digital Diary was generated
      let diaryEntry = null
      if (plan.diary?.content) {
        diaryEntry = saveDiaryEntry({
          title: plan.diary.title,
          content: plan.diary.content,
          transcript: plan.transcript || transcriptSnapshot,
        })
      }
      setSavedDiary(diaryEntry)

      // Pick default tab to display
      if (diaryEntry) setActiveTab('diary')
      else if (
        (plan.task_proposals || []).length > 0 ||
        (plan.reminder_proposals || []).length > 0 ||
        (plan.note_proposals || []).length > 0
      ) {
        setActiveTab('proposals')
      } else if (plan.analysis && Object.values(plan.analysis).some((arr) => arr?.length > 0)) {
        setActiveTab('analysis')
      } else {
        setActiveTab('proposals')
      }

      setOutcome({
        ...plan,
        fullTranscript: plan.transcript || transcriptSnapshot || '',
      })
      go('done')

      await speak({ ctx, apiKey, text: plan.reply, lang: plan.language || lang })

      const hasProposals =
        (plan.task_proposals || []).length > 0 ||
        (plan.reminder_proposals || []).length > 0 ||
        (plan.note_proposals || []).length > 0
      const stillHere = phaseRef.current === 'done' && talk.current === conversation
      if (
        !isLongSession &&
        !hasProposals &&
        stillHere &&
        voiceSettings().conversation &&
        !plan.end_conversation
      ) {
        listen(false)
      }
    } catch (err) {
      if (!request.signal.aborted) fail(describeError(err))
    } finally {
      if (pending.current === request) pending.current = null
    }
  }

  const listen = async (isLongSession = false) => {
    stopSpeaking()
    setError(null)
    setLongMode(isLongSession)
    setPaused(false)
    setElapsedSec(0)
    setLiveTranscript('')
    liveTranscriptRef.current = ''

    if (!ready) {
      fail(
        'Sesli asistan Google Gemini ile çalışır. Lütfen Settings -> AI Assistant bölümünden ücretsiz Google AI Studio anahtarınızı ekleyin.',
        true
      )
      return
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      fail('Bu tarayıcı ses kaydını desteklemiyor.')
      return
    }

    audioCtx.current ??= new AudioContext()
    await audioCtx.current.resume()
    const ctx = audioCtx.current
    go('listening')
    await chime(ctx)

    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      })
    } catch (err) {
      fail(
        err?.name === 'NotAllowedError'
          ? 'Mikrofon erişimi engellendi. Lütfen tarayıcıdan mikrofon izni verin.'
          : 'Mikrofon bulunamadı.'
      )
      return
    }
    if (phaseRef.current !== 'listening') {
      stream.getTracks().forEach((t) => t.stop())
      return
    }

    const source = ctx.createMediaStreamSource(stream)
    const meter = ctx.createScriptProcessor(2048, 1, 1)

    // Choose low-bitrate Opus in long mode so 1 hour fits easily in memory
    const preferredMime = MediaRecorder.isTypeSupported?.('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : undefined
    const recorder = new MediaRecorder(
      stream,
      preferredMime
        ? { mimeType: preferredMime, audioBitsPerSecond: isLongSession ? 16000 : 32000 }
        : undefined
    )
    const chunks = []
    const contextPromise = loadVoiceContext(user.id)
    contextPromise.catch(() => {})

    const clock = () => ctx.currentTime * 1000
    const s = {
      stream,
      source,
      meter,
      recorder,
      discard: false,
      heard: false,
      started: clock(),
      lastVoice: 0,
      paused: false,
      activeMs: 0,
      lastTickAt: clock(),
      stt: null,
      wakeLock: null,
    }

    // Request screen wake lock for long 1-hour walks
    if (isLongSession && navigator.wakeLock?.request) {
      navigator.wakeLock
        .request('screen')
        .then((wl) => {
          s.wakeLock = wl
        })
        .catch(() => {})
    }

    // Parallel continuous SpeechRecognition for real-time transcript during recording
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (SpeechRecognition) {
      try {
        const stt = new SpeechRecognition()
        stt.lang = 'tr-TR'
        stt.continuous = true
        stt.interimResults = true
        let finalTranscript = ''
        stt.onresult = (event) => {
          let interim = ''
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const piece = event.results[i][0]?.transcript || ''
            if (event.results[i].isFinal) {
              finalTranscript += `${piece.trim()} `
            } else {
              interim += piece
            }
          }
          const combined = `${finalTranscript}${interim}`.trim()
          liveTranscriptRef.current = combined
          setLiveTranscript(combined)
        }
        stt.onend = () => {
          if (!s.released && !s.paused && recorder.state === 'recording') {
            try {
              stt.start()
            } catch {
              /* ignore */
            }
          }
        }
        stt.start()
        s.stt = stt
      } catch {
        /* Web Speech unavailable; Gemini audio analysis handles it */
      }
    }

    s.clockInterval = setInterval(() => {
      if (s.paused || s.released) {
        s.lastTickAt = clock()
        return
      }
      const nowMs = clock()
      s.activeMs += Math.max(0, nowMs - s.lastTickAt)
      s.lastTickAt = nowMs
      setElapsedSec(Math.floor(s.activeMs / 1000))
    }, 500)

    s.stop = (silent) => {
      if (recorder.state === 'inactive') return
      s.silent = silent
      recorder.stop()
    }

    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    recorder.onstop = () => {
      const transcriptSnapshot = liveTranscriptRef.current
      release(s)
      if (s.discard) return
      if (!isLongSession && s.silent) {
        talk.current.history.length ? go('done') : close()
      } else {
        processRecording(
          new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }),
          contextPromise,
          isLongSession,
          transcriptSnapshot
        )
      }
    }

    meter.onaudioprocess = (e) => {
      if (s.paused) {
        level.set(0)
        return
      }
      const samples = e.inputBuffer.getChannelData(0)
      let sum = 0
      for (const v of samples) sum += v * v
      const value = Math.min(1, Math.sqrt(sum / samples.length) * 6)
      level.set(value)
      const now = clock()
      if (value > SPEECH_LEVEL) {
        s.heard = true
        s.lastVoice = now
      }
      // Only auto-stop on silence in short command mode! Long mode is 100% user-controlled.
      if (!isLongSession) {
        if (s.heard ? now - s.lastVoice > END_SILENCE_MS : now - s.started > NO_SPEECH_MS) {
          s.stop(!s.heard)
        }
      }
    }

    source.connect(meter)
    meter.connect(ctx.destination)
    s.timer = setTimeout(
      () => s.stop(false),
      isLongSession ? MAX_LONG_RECORDING_MS : MAX_SHORT_RECORDING_MS
    )
    session.current = s
    recorder.start(isLongSession ? 5000 : undefined)
  }

  const togglePauseLongRecording = () => {
    const s = session.current
    if (!s || !s.recorder) return
    if (s.recorder.state === 'recording') {
      s.recorder.pause()
      s.paused = true
      try {
        s.stt?.stop()
      } catch {
        /* ignore */
      }
      setPaused(true)
    } else if (s.recorder.state === 'paused') {
      s.lastTickAt = audioCtx.current ? audioCtx.current.currentTime * 1000 : 0
      s.paused = false
      s.recorder.resume()
      try {
        s.stt?.start()
      } catch {
        /* ignore */
      }
      setPaused(false)
    }
  }

  const start = (isLongSession = false) => {
    talk.current = { history: [], results: [], undo: [], contextData: null }
    setOutcome(null)
    setAppliedInfo(null)
    setSavedDiary(null)
    listen(isLongSession)
  }

  const switchToLongMode = () => {
    dropRecording()
    start(true)
  }

  const finishAndSend = () => session.current?.stop(false)

  // Confirm & Apply user-approved proposals (5.1 & 6.2 strict confirmation rule)
  const handleConfirmProposals = async () => {
    if (!outcome || !talk.current?.contextData) return
    const approvedTasks = (outcome.task_proposals || []).filter((_, i) => selectedTasks[i])
    const approvedReminders = (outcome.reminder_proposals || []).filter((_, i) => selectedReminders[i])
    const approvedNotes = (outcome.note_proposals || []).filter((_, i) => selectedNotes[i])

    if (!approvedTasks.length && !approvedReminders.length && !approvedNotes.length) {
      toast.error('Uygulanacak en az bir öğe seçin')
      return
    }

    setApplying(true)
    const applied = await applyApprovedProposals({
      approvedTasks,
      approvedReminders,
      approvedNotes,
      userId: user.id,
      ...talk.current.contextData,
    })
    setApplying(false)

    if (applied.error) {
      toast.error(`Bazı işlemler kaydedilemedi: ${applied.error.message || applied.error}`)
    } else {
      toast.success(`${applied.results.length} işlem onaylandı ve sisteme eklendi`)
    }
    setAppliedInfo(applied)
  }

  const handleUndo = async () => {
    if (!appliedInfo?.undo?.length) return
    setUndoing(true)
    try {
      await undoPlan(appliedInfo.undo)
      setAppliedInfo(null)
      toast.success('İşlemler geri alındı')
    } catch (err) {
      toast.error(`Geri alınamadı: ${err.message}`)
    } finally {
      setUndoing(false)
    }
  }

  useEffect(() => {
    startRef.current = () => start(false)
  })

  useEffect(() => {
    const sync = () => setSettings(voiceSettings())
    window.addEventListener(VOICE_SETTINGS_CHANGED, sync)
    return () => window.removeEventListener(VOICE_SETTINGS_CHANGED, sync)
  }, [])

  // Dynamic Wake Word: listens for "Hey <assistantName>" (e.g. "Hey Muzaffer")
  const wakeOn = Boolean(user) && ready && settings.wakeWord
  useEffect(() => {
    if (!wakeOn || phase !== 'idle') return
    let stop = null
    let cancelled = false
    listenForWakeWord(() => phaseRef.current === 'idle' && startRef.current(), assistantName)
      .then((stopListening) => {
        if (cancelled) return stopListening()
        stop = stopListening
        setWakeReady(true)
      })
      .catch((err) => {
        if (cancelled) return
        toast.error(
          err?.name === 'NotAllowedError'
            ? `“Hey ${assistantName}” için mikrofon erişimi gerekiyor. İzin verip tekrar açın.`
            : `“Hey ${assistantName}” başlatılamadı.`
        )
        saveVoiceSettings({ wakeWord: false })
      })
    return () => {
      cancelled = true
      stop?.()
      setWakeReady(false)
    }
  }, [wakeOn, phase, assistantName])

  useEffect(() => {
    if (phase === 'idle') return
    const onKey = (e) => e.key === 'Escape' && phase !== 'listening' && close()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [phase, close])

  useEffect(
    () => () => {
      release(session.current)
      pending.current?.abort()
      stopSpeaking()
    },
    [release]
  )

  if (!user) return null

  const busy = phase === 'thinking'
  const followUp = phase === 'listening' && outcome && !longMode
  const fabLabel = wakeReady ? `Sesli Asistan (veya “Hey ${assistantName}” deyin)` : 'Sesli Asistan'

  const taskProposals = outcome?.task_proposals || []
  const reminderProposals = outcome?.reminder_proposals || []
  const noteProposals = outcome?.note_proposals || []
  const totalProposals = taskProposals.length + reminderProposals.length + noteProposals.length
  const hasAnalysis =
    outcome?.analysis &&
    Object.values(outcome.analysis).some((arr) => Array.isArray(arr) && arr.length > 0)

  return (
    <>
      {/* Floating microphone, above the Quick Notes button */}
      <motion.button
        whileHover={{ scale: 1.06 }}
        whileTap={{ scale: 0.94 }}
        onClick={() => start(false)}
        aria-label={fabLabel}
        title={fabLabel}
        style={{ bottom: 'calc(5.5rem + env(safe-area-inset-bottom))' }}
        className="fixed right-5 sm:right-6 z-40 grid place-items-center w-14 h-14 rounded-full text-white shadow-[0_14px_30px_-12px_rgba(94,92,230,0.9)]"
      >
        <span className="absolute inset-0 rounded-full" style={{ backgroundImage: ORB }} />
        <span className="absolute inset-[3px] rounded-full bg-[#1c1c1e]/85" />
        <Mic className="relative w-6 h-6" />
        {wakeOn && (
          <span
            aria-hidden="true"
            className={`absolute top-0.5 right-0.5 w-3 h-3 rounded-full ring-2 ring-[#1c1c1e] ${
              wakeReady ? 'bg-[#30d158]' : 'bg-[#ff9f0a] animate-pulse'
            }`}
          />
        )}
      </motion.button>

      <AnimatePresence>
        {phase !== 'idle' && (
          <motion.div
            key="voice"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xl overflow-y-auto"
            onClick={(e) => e.target === e.currentTarget && phase !== 'listening' && close()}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Sesli Asistan"
              initial={{ y: 24, scale: 0.96 }}
              animate={{ y: 0, scale: 1 }}
              transition={SPRING}
              className="w-full max-w-2xl flex flex-col items-center text-center my-auto"
            >
              {(phase === 'listening' || busy) && (
                <>
                  <Orb level={smoothLevel} busy={busy} paused={paused} />

                  {/* Mode & Live Duration Header */}
                  <div className="mt-3 flex items-center gap-2">
                    <span className="px-3 py-1 rounded-full bg-white/10 text-xs font-semibold text-white/90">
                      {longMode ? 'Uzun Süreli Dinleme Modu (~1 Saat)' : `Asistan: ${assistantName}`}
                    </span>
                    {longMode && !busy && (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-500/20 text-red-300 text-xs font-mono font-semibold">
                        <span
                          className={cn(
                            'w-2 h-2 rounded-full',
                            paused ? 'bg-amber-400' : 'bg-red-500 animate-pulse'
                          )}
                        />
                        {formatDuration(elapsedSec)} / 01:00:00
                      </span>
                    )}
                  </div>

                  <p className="mt-3 text-2xl font-semibold text-white" aria-live="polite">
                    {busy
                      ? 'Konuşmanız analiz ediliyor…'
                      : paused
                        ? 'Kayıt Duraklatıldı'
                        : 'Seni Dinliyorum…'}
                  </p>

                  <p className="mt-2 max-w-md text-[15px] text-white/75">
                    {busy
                      ? 'Transkript, konuşma niyeti, görevler ve analiz hazırlanıyor.'
                      : longMode
                        ? 'Yürüyüş yaparken veya gününüzü anlatırken 1 saate kadar konuşabilirsiniz. Günlük için "Bugün günümü anlatıyorum" diyerek başlayabilirsiniz. Bitirdiğinizde Send butonuna basın.'
                        : followUp
                          ? 'Devam edebilir veya yeni bir şey sorabilirsiniz.'
                          : 'Sohbet edebilir, soru sorabilir, görev/hatırlatıcı söyleyebilir veya uzun dinleme moduna geçebilirsiniz.'}
                  </p>

                  {/* Live transcript preview */}
                  {liveTranscript && !busy && (
                    <div className="mt-4 w-full max-w-lg max-h-28 overflow-y-auto px-4 py-2.5 rounded-2xl bg-white/10 text-xs text-white/85 text-left">
                      <span className="font-semibold text-blue-300">Canlı Transkript: </span>
                      {liveTranscript}
                    </div>
                  )}

                  {/* Switch to Long-Form 1-Hour Mode button */}
                  {!busy && !longMode && (
                    <button
                      type="button"
                      onClick={switchToLongMode}
                      className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-blue-200 transition-colors"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      Uzun Süreli Dinleme Moduna Geç (~1 Saat)
                    </button>
                  )}

                  {/* Controls */}
                  <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={followUp ? finishConversation : close}
                      className="flex items-center gap-2 h-12 px-5 rounded-full bg-white/10 text-white font-semibold hover:bg-white/15"
                    >
                      <X className="w-4 h-4" />
                      {followUp ? 'Bitir' : 'İptal'}
                    </button>

                    {!busy && longMode && (
                      <button
                        type="button"
                        onClick={togglePauseLongRecording}
                        className="flex items-center gap-2 h-12 px-5 rounded-full bg-white/15 text-white font-semibold hover:bg-white/25"
                      >
                        {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                        {paused ? 'Devam Et' : 'Duraklat'}
                      </button>
                    )}

                    {!busy && (
                      <button
                        type="button"
                        onClick={finishAndSend}
                        autoFocus
                        className="flex items-center gap-2 h-12 px-6 rounded-full bg-blue-600 text-white font-semibold hover:bg-blue-700 shadow-neon"
                      >
                        {longMode ? <Send className="w-4 h-4" /> : <Square className="w-3.5 h-3.5 fill-current" />}
                        Send
                      </button>
                    )}
                  </div>
                </>
              )}

              {/* ===== RESULT & 3-OUTPUT REVIEW MODAL ===== */}
              {phase === 'done' && outcome && (
                <motion.section
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="panel w-full rounded-3xl p-5 sm:p-6 text-left max-h-[85dvh] flex flex-col overflow-hidden"
                >
                  {/* Top Assistant Reply & Intent Badge */}
                  <div className="flex items-start gap-3 pb-4 border-b border-line shrink-0">
                    <span
                      className="grid place-items-center w-10 h-10 shrink-0 rounded-full text-white"
                      style={{ backgroundImage: ORB }}
                    >
                      <Sparkles className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          {assistantName}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[11px] font-semibold">
                          {INTENT_LABELS[outcome.intent] || 'Yanıt'}
                        </span>
                      </div>
                      <p className="text-[15px] leading-relaxed text-slate-900 dark:text-white">
                        {outcome.reply}
                      </p>
                      {outcome.clarification_needed && (
                        <p className="mt-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-700 dark:text-amber-300">
                          {outcome.clarification_needed}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Navigation Tabs when multiple outputs exist */}
                  {(totalProposals > 0 || hasAnalysis || savedDiary || outcome.fullTranscript) && (
                    <div className="flex flex-wrap gap-1.5 pt-3 pb-2 border-b border-line shrink-0">
                      {totalProposals > 0 && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('proposals')}
                          className={cn(
                            'px-3 py-1.5 rounded-full text-xs font-semibold transition-colors',
                            activeTab === 'proposals'
                              ? 'bg-blue-600 text-white'
                              : 'bg-well text-slate-600 dark:text-slate-300 hover:bg-ink/10'
                          )}
                        >
                          Görev & Hatırlatıcı Onayı ({totalProposals})
                        </button>
                      )}
                      {hasAnalysis && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('analysis')}
                          className={cn(
                            'px-3 py-1.5 rounded-full text-xs font-semibold transition-colors',
                            activeTab === 'analysis'
                              ? 'bg-blue-600 text-white'
                              : 'bg-well text-slate-600 dark:text-slate-300 hover:bg-ink/10'
                          )}
                        >
                          Konuşma Analizi
                        </button>
                      )}
                      {savedDiary && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('diary')}
                          className={cn(
                            'px-3 py-1.5 rounded-full text-xs font-semibold transition-colors',
                            activeTab === 'diary'
                              ? 'bg-blue-600 text-white'
                              : 'bg-well text-slate-600 dark:text-slate-300 hover:bg-ink/10'
                          )}
                        >
                          Dijital Günlük
                        </button>
                      )}
                      {outcome.fullTranscript && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('transcript')}
                          className={cn(
                            'px-3 py-1.5 rounded-full text-xs font-semibold transition-colors',
                            activeTab === 'transcript'
                              ? 'bg-blue-600 text-white'
                              : 'bg-well text-slate-600 dark:text-slate-300 hover:bg-ink/10'
                          )}
                        >
                          Transkript
                        </button>
                      )}
                    </div>
                  )}

                  {/* Scrollable Body */}
                  <div className="flex-1 overflow-y-auto py-4 space-y-4">
                    {/* TAB 1: Task, Reminder & Note Proposals (Output 3 - Mandatory User Approval) */}
                    {activeTab === 'proposals' && totalProposals > 0 && (
                      <div className="space-y-4">
                        <div className="p-3 rounded-2xl bg-blue-500/[0.08] border border-blue-500/20 text-xs text-slate-700 dark:text-slate-200">
                          <strong>Onay Mekanizması:</strong> AI ajanı onayınız olmadan görev veya hatırlatıcı oluşturmaz. Eklenmesini istediğiniz maddeleri seçip <strong>&ldquo;Onayla ve Uygula&rdquo;</strong> butonuna basın.
                        </div>

                        {/* Task Proposals */}
                        {taskProposals.length > 0 && (
                          <div className="space-y-2">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                              Tespit Edilen Görevler ({taskProposals.length})
                            </h3>
                            {taskProposals.map((tp, idx) => (
                              <label
                                key={idx}
                                className="flex items-start gap-3 p-3.5 rounded-2xl bg-well border border-line cursor-pointer hover:bg-ink/5 transition-colors"
                              >
                                <input
                                  type="checkbox"
                                  checked={Boolean(selectedTasks[idx])}
                                  onChange={(e) =>
                                    setSelectedTasks((prev) => ({ ...prev, [idx]: e.target.checked }))
                                  }
                                  disabled={Boolean(appliedInfo)}
                                  className="mt-1 w-4 h-4 rounded border-line text-blue-600"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                    <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[11px] font-semibold">
                                      {TASK_CATEGORY_LABELS[tp.category] || tp.category}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full bg-ink/[0.06] text-slate-600 dark:text-slate-300 text-[11px] font-medium">
                                      {tp.action === 'update_existing_task'
                                        ? 'Mevcut Görevi Güncelle'
                                        : 'Yeni Görev Oluştur'}
                                    </span>
                                    {tp.project_name && (
                                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold">
                                        Proje: {tp.project_name}
                                      </span>
                                    )}
                                    {tp.due_date && (
                                      <span className="text-[11px] text-slate-500">
                                        Tarih: {tp.due_date}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                    {tp.title}
                                  </p>
                                  {tp.confirmation_question && (
                                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                      {tp.confirmation_question}
                                    </p>
                                  )}
                                </div>
                              </label>
                            ))}
                          </div>
                        )}

                        {/* Reminder Proposals */}
                        {reminderProposals.length > 0 && (
                          <div className="space-y-2">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                              Tespit Edilen Hatırlatıcılar ({reminderProposals.length})
                            </h3>
                            {reminderProposals.map((rp, idx) => (
                              <label
                                key={idx}
                                className="flex items-start gap-3 p-3.5 rounded-2xl bg-well border border-line cursor-pointer hover:bg-ink/5 transition-colors"
                              >
                                <input
                                  type="checkbox"
                                  checked={Boolean(selectedReminders[idx])}
                                  onChange={(e) =>
                                    setSelectedReminders((prev) => ({ ...prev, [idx]: e.target.checked }))
                                  }
                                  disabled={Boolean(appliedInfo)}
                                  className="mt-1 w-4 h-4 rounded border-line text-blue-600"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[11px] font-semibold">
                                      <Bell className="w-3 h-3" />
                                      Hatırlatıcı
                                    </span>
                                    {rp.reminder_date && (
                                      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                        {rp.reminder_date} {rp.reminder_time || ''}
                                      </span>
                                    )}
                                    {rp.location && (
                                      <span className="text-[11px] text-slate-500">
                                        📍 {rp.location}
                                      </span>
                                    )}
                                    {rp.people && (
                                      <span className="text-[11px] text-slate-500">
                                        👤 {rp.people}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                    {rp.title}
                                  </p>
                                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                    {rp.confirmation_question}
                                  </p>
                                </div>
                              </label>
                            ))}
                          </div>
                        )}

                        {/* Note Proposals */}
                        {noteProposals.length > 0 && (
                          <div className="space-y-2">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                              Tespit Edilen Notlar ({noteProposals.length})
                            </h3>
                            {noteProposals.map((np, idx) => (
                              <label
                                key={idx}
                                className="flex items-start gap-3 p-3.5 rounded-2xl bg-well border border-line cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={Boolean(selectedNotes[idx])}
                                  onChange={(e) =>
                                    setSelectedNotes((prev) => ({ ...prev, [idx]: e.target.checked }))
                                  }
                                  disabled={Boolean(appliedInfo)}
                                  className="mt-1 w-4 h-4 rounded border-line text-blue-600"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 mb-1">
                                    <StickyNote className="w-3.5 h-3.5 text-blue-500" />
                                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                                      {np.title}
                                    </span>
                                  </div>
                                  <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                                    {np.content}
                                  </p>
                                </div>
                              </label>
                            ))}
                          </div>
                        )}

                        {/* Confirm & Apply Button or Applied Summary */}
                        {!appliedInfo ? (
                          <button
                            type="button"
                            onClick={handleConfirmProposals}
                            disabled={applying}
                            className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-neon transition-all disabled:opacity-50"
                          >
                            {applying ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Check className="w-4 h-4" />
                            )}
                            Seçilenleri Onayla ve Sisteme Uygula
                          </button>
                        ) : (
                          <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-between gap-3">
                            <span className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                              {appliedInfo.results.length} işlem onayınızla uygulandı.
                            </span>
                            {appliedInfo.undo?.length > 0 && (
                              <button
                                type="button"
                                onClick={handleUndo}
                                disabled={undoing}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-ink/10 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-ink/20"
                              >
                                {undoing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Undo2 className="w-3.5 h-3.5" />}
                                Geri Al
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* TAB 2: Structured Conversation Analysis (Output 2) */}
                    {activeTab === 'analysis' && outcome.analysis && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {[
                          { key: 'main_topics', label: 'Ana Konular' },
                          { key: 'key_developments', label: 'Önemli Gelişmeler' },
                          { key: 'decisions_made', label: 'Alınan Kararlar' },
                          { key: 'important_info', label: 'Önemli Bilgiler' },
                          { key: 'projects_worked_on', label: 'Üzerinde Çalışılan Projeler' },
                          { key: 'problems_mentioned', label: 'Belirtilen Problemler' },
                          { key: 'future_plans', label: 'Geleceğe Yönelik Planlar' },
                        ].map(({ key, label }) => {
                          const items = outcome.analysis[key] || []
                          if (!items.length) return null
                          return (
                            <div key={key} className="p-3.5 rounded-2xl bg-well border border-line">
                              <h4 className="text-xs font-bold uppercase tracking-wide text-blue-600 dark:text-blue-400 mb-2">
                                {label}
                              </h4>
                              <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-200 list-disc list-inside">
                                {items.map((item, i) => (
                                  <li key={i}>{item}</li>
                                ))}
                              </ul>
                            </div>
                          )
                        })}
                      </div>
                    )}

                    {/* TAB 3: Digital Diary (Output 1) */}
                    {activeTab === 'diary' && savedDiary && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <BookOpen className="w-4 h-4 text-blue-500" />
                            <h3 className="text-base font-bold text-slate-900 dark:text-white">
                              {savedDiary.title}
                            </h3>
                          </div>
                          <button
                            type="button"
                            onClick={() => exportDiaryAsPdf(savedDiary)}
                            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                            Günlüğü PDF İndir
                          </button>
                        </div>
                        <div className="p-4 rounded-2xl bg-well border border-line text-sm leading-relaxed text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words">
                          {savedDiary.content}
                        </div>
                      </div>
                    )}

                    {/* TAB 4: Full Transcript */}
                    {(activeTab === 'transcript' || (totalProposals === 0 && !hasAnalysis && !savedDiary)) &&
                      outcome.fullTranscript && (
                        <div className="p-3.5 rounded-2xl bg-well border border-line">
                          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                            Konuşma Transkripti:
                          </p>
                          <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words">
                            “{outcome.fullTranscript}”
                          </p>
                        </div>
                      )}
                  </div>

                  {/* Footer Actions */}
                  <div className="pt-4 border-t border-line flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => start(false)}
                      className="flex items-center gap-1.5 h-10 px-4 rounded-full bg-ink/[0.06] text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10"
                    >
                      <Mic className="w-4 h-4" />
                      Tekrar Konuş
                    </button>
                    <button
                      type="button"
                      onClick={() => start(true)}
                      className="flex items-center gap-1.5 h-10 px-4 rounded-full bg-ink/[0.06] text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10"
                    >
                      <Clock className="w-4 h-4" />
                      Uzun Kayıt (~1 Saat)
                    </button>
                    <button
                      type="button"
                      onClick={close}
                      autoFocus
                      className="ml-auto h-10 px-5 rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
                    >
                      Tamam
                    </button>
                  </div>
                </motion.section>
              )}

              {phase === 'error' && error && (
                <motion.section
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="panel w-full max-w-md rounded-3xl p-6"
                >
                  <AlertTriangle className="w-7 h-7 mx-auto text-[#ff9f0a]" />
                  <p className="mt-3 text-[15px] text-slate-800 dark:text-slate-100">{error.message}</p>
                  <div className="mt-5 flex justify-center gap-2">
                    {error.needsKey ? (
                      <Link
                        to="/settings#assistant"
                        onClick={close}
                        className="flex items-center h-10 px-5 rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
                      >
                        Settings&apos;i Aç
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => start(longMode)}
                        className="flex items-center gap-1.5 h-10 px-5 rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
                      >
                        <Mic className="w-4 h-4" />
                        Tekrar Dene
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={close}
                      className="h-10 px-5 rounded-full bg-ink/[0.06] text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10"
                    >
                      Kapat
                    </button>
                  </div>
                </motion.section>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
