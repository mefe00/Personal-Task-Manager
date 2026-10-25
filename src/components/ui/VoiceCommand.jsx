import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence, useMotionValue, useSpring, useTransform } from 'framer-motion'
import { Mic, Square, X, CheckCircle2, CalendarPlus, Undo2, Sparkles, AlertTriangle, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { useAuth } from '../../contexts/AuthContext'
import { usePreferences } from '../../contexts/PreferencesContext'
import { providerFor, modelFor, describeError } from '../../lib/assistant'
import {
  recordingToWav,
  loadVoiceContext,
  planVoiceCommand,
  applyPlan,
  undoPlan,
  speak,
  stopSpeaking,
  playAudio,
  acknowledgement,
  chime,
  voiceSettings,
  saveVoiceSettings,
  VOICE_SETTINGS_CHANGED,
} from '../../lib/voice'
import { listenForWakeWord } from '../../lib/wakeword'

const MAX_RECORDING_MS = 60000
// End of speech, read from the microphone level (0-1, see the meter below).
// ponytail: fixed thresholds; raise SPEECH_LEVEL for a noisy room or a hot mic.
const SPEECH_LEVEL = 0.12
const END_SILENCE_MS = 1800
const NO_SPEECH_MS = 8000
const ORB = 'conic-gradient(from 0deg, #0a84ff, #5e5ce6, #bf5af2, #ff375f, #ff9f0a, #30d158, #0a84ff)'
const SPRING = { type: 'spring', stiffness: 320, damping: 28 }

const spokenLanguage = () => ((navigator.language || 'en').toLowerCase().startsWith('tr') ? 'tr' : 'en')

function dueLabel(due) {
  if (!due) return 'no date'
  const today = new Date()
  today.setHours(12, 0, 0, 0)
  const date = new Date(`${due}T12:00:00`)
  const days = Math.round((date - today) / 86400000)
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

const RESULT_TEXT = {
  completed: () => 'Marked done',
  logged: () => 'Added as done',
  created: (r) => `Added for ${dueLabel(r.due)}`,
}

/** Siri-style orb: breathes with the microphone level, spins faster while busy. */
function Orb({ level, busy }) {
  const scale = useTransform(level, [0, 1], [1, 1.5])
  return (
    <div className="relative grid place-items-center w-48 h-48" aria-hidden="true">
      <motion.div style={{ scale, backgroundImage: ORB }} className="absolute inset-6 rounded-full blur-2xl opacity-70" />
      <motion.div
        animate={{ rotate: 360 }}
        transition={{ repeat: Infinity, duration: busy ? 1.4 : 6, ease: 'linear' }}
        style={{ scale, backgroundImage: ORB }}
        className="relative w-28 h-28 rounded-full shadow-[inset_0_0_36px_rgba(255,255,255,0.5)]"
      />
      <span className="absolute grid place-items-center w-20 h-20 rounded-full bg-black/25 backdrop-blur-md text-white">
        {busy ? <Loader2 className="w-7 h-7 animate-spin" /> : <Mic className="w-7 h-7" />}
      </span>
    </div>
  )
}

/**
 * VoiceCommand - Hands-free task updates. The microphone button (or "Hey
 * Planning", when enabled in Settings) records a spoken command ("I finished
 * the POWER schematic in Actuator; tomorrow I'll do the MCU one"); recording
 * stops by itself when the user goes quiet. Gemini (the user's free Google AI
 * Studio key) understands it against the user's projects and open tasks, the
 * matching task is ticked off or created, and the next step is scheduled. The
 * app answers out loud: a quick "on it" while working, then what it did. In
 * conversation mode it listens again after each answer, so follow-up
 * questions and commands need no tap. Everything a conversation changed can
 * be undone from the result card.
 */
export default function VoiceCommand() {
  const { user } = useAuth()
  const { preferences } = usePreferences()
  const [phase, setPhase] = useState('idle') // idle | listening | thinking | done | error
  const [outcome, setOutcome] = useState(null)
  const [error, setError] = useState(null) // { message, needsKey? }
  const [undoing, setUndoing] = useState(false)
  const [settings, setSettings] = useState(voiceSettings)
  const [wakeReady, setWakeReady] = useState(false)
  const level = useMotionValue(0)
  const smoothLevel = useSpring(level, { stiffness: 260, damping: 22 })
  const phaseRef = useRef('idle')
  const session = useRef(null) // the live recording
  const pending = useRef(null) // AbortController of the request in flight
  const audioCtx = useRef(null)
  const talk = useRef(null) // this conversation: { history, results, undo }
  const startRef = useRef(null)

  const apiKey = preferences?.ai_api_key
  const ready = Boolean(apiKey) && providerFor(apiKey) === 'gemini'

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

  // Release the microphone and the level meter of one recording.
  const release = useCallback(
    (s) => {
      if (!s || s.released) return
      s.released = true
      clearTimeout(s.timer)
      s.meter.onaudioprocess = null
      s.meter.disconnect()
      s.source.disconnect()
      s.stream.getTracks().forEach((t) => t.stop())
      if (session.current === s) session.current = null
      level.set(0)
    },
    [level]
  )

  // Stop the live recording without sending it.
  const dropRecording = useCallback(() => {
    const s = session.current
    if (s?.recorder.state === 'recording') {
      s.discard = true
      s.recorder.stop()
    }
    release(s)
  }, [release])

  const close = useCallback(() => {
    dropRecording()
    pending.current?.abort()
    stopSpeaking()
    go('idle')
  }, [dropRecording, go])

  // Ends a conversation but keeps its summary (and Undo) on screen.
  const finishConversation = () => {
    dropRecording()
    go('done')
  }

  const process = async (blob, context) => {
    go('thinking')
    const ctx = audioCtx.current
    const lang = spokenLanguage()
    const conversation = talk.current
    const request = new AbortController()
    pending.current = request

    // "On it" while the first command is worked on; follow-ups stay snappy.
    if (!conversation.history.length) {
      acknowledgement(apiKey, lang)
        .then((audio) => phaseRef.current === 'thinking' && playAudio(ctx, audio))
        .catch(() => {})
    }

    try {
      const audio = await recordingToWav(blob, ctx)
      const data = await context
      const plan = await planVoiceCommand({
        apiKey,
        model: modelFor(preferences),
        audio,
        context: data,
        history: conversation.history,
        signal: request.signal,
      })
      if (request.signal.aborted) return
      const applied = await applyPlan({ plan, userId: user.id, ...data })
      conversation.history.push(plan)
      conversation.results.push(...applied.results)
      conversation.undo.push(...applied.undo)
      setOutcome({
        transcript: plan.transcript,
        reply: plan.reply,
        error: applied.error,
        results: [...conversation.results],
        undo: [...conversation.undo],
      })
      go('done')
      if (applied.error) return
      await speak({ ctx, apiKey, text: plan.reply, lang: plan.language || lang })
      // Conversation mode: the user's turn again, unless they said goodbye or moved on.
      const stillHere = phaseRef.current === 'done' && talk.current === conversation
      if (stillHere && voiceSettings().conversation && !plan.end_conversation) listen()
    } catch (err) {
      if (!request.signal.aborted) fail(describeError(err))
    } finally {
      if (pending.current === request) pending.current = null
    }
  }

  const listen = async () => {
    stopSpeaking()
    setError(null)
    if (!ready) {
      fail('Voice commands run on Google Gemini. Add your free Google AI Studio key in Settings, AI assistant.', true)
      return
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      fail('This browser cannot record audio.')
      return
    }
    // Created inside the tap, so later replies are allowed to play.
    audioCtx.current ??= new AudioContext()
    audioCtx.current.resume()
    const ctx = audioCtx.current
    go('listening')
    await chime(ctx) // before recording, so the tone is not taken for speech

    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch (err) {
      fail(
        err?.name === 'NotAllowedError'
          ? 'Microphone access is blocked. Allow it for this site, then try again.'
          : 'No microphone was found.'
      )
      return
    }
    if (phaseRef.current !== 'listening') {
      stream.getTracks().forEach((t) => t.stop()) // closed while the browser asked
      return
    }

    const source = ctx.createMediaStreamSource(stream)
    const meter = ctx.createScriptProcessor(2048, 1, 1)
    const recorder = new MediaRecorder(stream)
    const chunks = []
    // Projects and open tasks load while the user is still talking.
    const context = loadVoiceContext(user.id)
    context.catch(() => {}) // surfaced by process()
    const clock = () => ctx.currentTime * 1000 // the meter runs on the audio clock
    const s = { stream, source, meter, recorder, discard: false, heard: false, started: clock(), lastVoice: 0 }
    s.stop = (silent) => {
      if (recorder.state !== 'recording') return
      s.silent = silent
      recorder.stop()
    }

    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    recorder.onstop = () => {
      release(s)
      if (s.discard) return
      // Nothing said: end quietly, keeping the summary of a conversation.
      if (s.silent) talk.current.history.length ? go('done') : close()
      else process(new Blob(chunks, { type: recorder.mimeType }), context)
    }
    // Level for the orb plus end-of-speech detection. Runs on the audio
    // thread, so it keeps working while the tab is in the background.
    meter.onaudioprocess = (e) => {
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
      if (s.heard ? now - s.lastVoice > END_SILENCE_MS : now - s.started > NO_SPEECH_MS) s.stop(!s.heard)
    }
    source.connect(meter)
    meter.connect(ctx.destination) // outputs silence; required for the callback to run
    s.timer = setTimeout(() => s.stop(false), MAX_RECORDING_MS)
    session.current = s
    recorder.start()
  }

  const start = () => {
    talk.current = { history: [], results: [], undo: [] }
    setOutcome(null)
    listen()
  }

  const finish = () => session.current?.stop(false)

  const handleUndo = async () => {
    setUndoing(true)
    try {
      await undoPlan(outcome.undo)
      toast.success('Undone')
      close()
    } catch (err) {
      toast.error(`Could not undo: ${err.message}`)
    } finally {
      setUndoing(false)
    }
  }

  useEffect(() => {
    startRef.current = start
  })

  useEffect(() => {
    const sync = () => setSettings(voiceSettings())
    window.addEventListener(VOICE_SETTINGS_CHANGED, sync)
    return () => window.removeEventListener(VOICE_SETTINGS_CHANGED, sync)
  }, [])

  // "Hey Planning": listens in the background while the overlay is closed and
  // hands the microphone over when it opens.
  const wakeOn = Boolean(user) && ready && settings.wakeWord
  useEffect(() => {
    if (!wakeOn || phase !== 'idle') return
    let stop = null
    let cancelled = false
    listenForWakeWord(() => phaseRef.current === 'idle' && startRef.current())
      .then((stopListening) => {
        if (cancelled) return stopListening()
        stop = stopListening
        setWakeReady(true)
      })
      .catch((err) => {
        if (cancelled) return
        toast.error(
          err?.name === 'NotAllowedError'
            ? '“Hey Planning” needs microphone access. Allow it for this site and turn it on again.'
            : '“Hey Planning” could not start: the offline speech model did not load. Check your connection and turn it on again.'
        )
        saveVoiceSettings({ wakeWord: false })
      })
    return () => {
      cancelled = true
      stop?.()
      setWakeReady(false)
    }
  }, [wakeOn, phase])

  useEffect(() => {
    if (phase === 'idle') return
    const onKey = (e) => e.key === 'Escape' && close()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [phase, close])

  // Leaving the app shell (sign out) stops everything.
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
  const followUp = phase === 'listening' && outcome
  const fabLabel = wakeReady ? 'Voice command (or say “Hey Planning”)' : 'Voice command'

  return (
    <>
      {/* Floating microphone, above the Quick Notes button */}
      <motion.button
        whileHover={{ scale: 1.06 }}
        whileTap={{ scale: 0.94 }}
        onClick={start}
        aria-label={fabLabel}
        title={fabLabel}
        style={{ bottom: 'calc(5.5rem + env(safe-area-inset-bottom))' }}
        className="fixed right-5 sm:right-6 z-40 grid place-items-center w-14 h-14 rounded-full text-white shadow-[0_14px_30px_-12px_rgba(94,92,230,0.9)]"
      >
        <span className="absolute inset-0 rounded-full" style={{ backgroundImage: ORB }} />
        <span className="absolute inset-[3px] rounded-full bg-[#1c1c1e]/85" />
        <Mic className="relative w-6 h-6" />
        {wakeOn && (
          // Green: listening for "Hey Planning"; amber: starting (the first start downloads the model).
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
            className="fixed inset-0 z-[70] flex items-center justify-center px-4 bg-black/50 backdrop-blur-xl"
            onClick={(e) => e.target === e.currentTarget && phase !== 'listening' && close()}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Voice command"
              initial={{ y: 24, scale: 0.96 }}
              animate={{ y: 0, scale: 1 }}
              transition={SPRING}
              className="w-full max-w-md flex flex-col items-center text-center"
            >
              {(phase === 'listening' || busy) && (
                <>
                  <Orb level={smoothLevel} busy={busy} />
                  <p className="mt-4 text-2xl font-semibold text-white" aria-live="polite">
                    {busy ? 'On it…' : 'Listening…'}
                  </p>
                  <p className="mt-2 max-w-sm text-[15px] text-white/70">
                    {busy
                      ? 'Matching your words to your projects and tasks.'
                      : followUp
                        ? 'Ask something else or add more. Stay quiet to finish.'
                        : 'Say what you finished and what comes next. For example: “I finished the POWER schematic in Actuator, tomorrow I will do the MCU one.”'}
                  </p>
                  {followUp && (
                    <p className="mt-4 max-w-sm px-4 py-3 rounded-2xl bg-white/10 text-sm text-white/85">{outcome.reply}</p>
                  )}
                  <div className="mt-8 flex items-center gap-3">
                    <button
                      onClick={followUp ? finishConversation : close}
                      className="flex items-center gap-2 h-12 px-5 rounded-full bg-white/10 text-white font-semibold hover:bg-white/15"
                    >
                      <X className="w-4 h-4" />
                      {followUp ? 'End' : 'Cancel'}
                    </button>
                    {!busy && (
                      <button
                        onClick={finish}
                        autoFocus
                        className="flex items-center gap-2 h-12 px-6 rounded-full bg-white text-slate-900 font-semibold hover:bg-white/90"
                      >
                        <Square className="w-3.5 h-3.5 fill-current" />
                        Send
                      </button>
                    )}
                  </div>
                </>
              )}

              {phase === 'done' && outcome && (
                <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="panel w-full rounded-3xl p-5 text-left">
                  <div className="flex items-start gap-3">
                    <span className="grid place-items-center w-9 h-9 shrink-0 rounded-full text-white" style={{ backgroundImage: ORB }}>
                      <Sparkles className="w-4 h-4" />
                    </span>
                    <p className="pt-1.5 text-[15px] leading-relaxed text-slate-900 dark:text-white">{outcome.reply}</p>
                  </div>

                  {outcome.results.length > 0 && (
                    <ul className="mt-4 space-y-2">
                      {outcome.results.map((r, i) => (
                        <motion.li
                          key={i}
                          initial={{ opacity: 0, x: -8 }}
                          animate={{ opacity: 1, x: 0, transition: { delay: 0.1 + i * 0.08 } }}
                          className="flex items-start gap-3 p-3 rounded-2xl bg-well"
                        >
                          {r.kind === 'created' ? (
                            <CalendarPlus className="w-5 h-5 shrink-0 text-blue-500" />
                          ) : (
                            <CheckCircle2 className="w-5 h-5 shrink-0 text-[#30d158]" />
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                              {RESULT_TEXT[r.kind](r)}
                              {r.project && ` · ${r.project}`}
                            </p>
                            <p className="text-sm font-semibold text-slate-900 dark:text-white">{r.title}</p>
                          </div>
                        </motion.li>
                      ))}
                    </ul>
                  )}

                  {outcome.error && (
                    <p className="mt-3 text-sm text-red-600 dark:text-red-400">
                      Some changes could not be saved: {outcome.error.message || String(outcome.error)}
                    </p>
                  )}

                  {outcome.transcript && (
                    <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                      You said: “{outcome.transcript}”
                    </p>
                  )}

                  <div className="mt-5 flex items-center gap-2">
                    {outcome.undo.length > 0 && (
                      <button
                        onClick={handleUndo}
                        disabled={undoing}
                        className="flex items-center gap-1.5 h-10 px-4 rounded-full bg-ink/[0.06] text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10 disabled:opacity-50"
                      >
                        {undoing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Undo2 className="w-4 h-4" />}
                        Undo
                      </button>
                    )}
                    <button
                      onClick={start}
                      className="flex items-center gap-1.5 h-10 px-4 rounded-full bg-ink/[0.06] text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10"
                    >
                      <Mic className="w-4 h-4" />
                      Again
                    </button>
                    <button
                      onClick={close}
                      autoFocus
                      className="ml-auto h-10 px-5 rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
                    >
                      Done
                    </button>
                  </div>
                </motion.section>
              )}

              {phase === 'error' && error && (
                <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="panel w-full rounded-3xl p-6">
                  <AlertTriangle className="w-7 h-7 mx-auto text-[#ff9f0a]" />
                  <p className="mt-3 text-[15px] text-slate-800 dark:text-slate-100">{error.message}</p>
                  <div className="mt-5 flex justify-center gap-2">
                    {error.needsKey ? (
                      <Link
                        to="/settings#assistant"
                        onClick={close}
                        className="flex items-center h-10 px-5 rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
                      >
                        Open Settings
                      </Link>
                    ) : (
                      <button
                        onClick={start}
                        className="flex items-center gap-1.5 h-10 px-5 rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
                      >
                        <Mic className="w-4 h-4" />
                        Try again
                      </button>
                    )}
                    <button
                      onClick={close}
                      className="h-10 px-5 rounded-full bg-ink/[0.06] text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10"
                    >
                      Close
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
