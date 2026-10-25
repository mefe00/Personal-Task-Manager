import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { Sparkles, ArrowUp, Square, KeyRound, SquarePen } from 'lucide-react'
import { useTasks } from '../hooks/useTasks'
import { useProjects } from '../hooks/useProjects'
import { useTimeLogs } from '../hooks/useTimeLogs'
import { usePreferences } from '../contexts/PreferencesContext'
import { PROVIDERS, providerFor, modelFor, buildSystemPrompt, sendChat, describeError } from '../lib/assistant'
import { cn } from '../lib/utils'

const CHAT_KEY = 'planning.assistant.chat'
// crypto.randomUUID needs a secure context; plain-http LAN testing has none.
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
const SUGGESTIONS = [
  'How many tasks do I have today?',
  'What is overdue?',
  'How many hours did I track this week?',
  'What should I focus on next?',
]

const bubble = {
  initial: { opacity: 0, y: 14, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1, transition: { type: 'spring', stiffness: 380, damping: 30 } },
}

function readChat() {
  try {
    return JSON.parse(localStorage.getItem(CHAT_KEY)) || []
  } catch {
    return []
  }
}

function TypingDots() {
  return (
    <span className="flex items-center gap-1 h-5" aria-label="Thinking">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="w-1.5 h-1.5 rounded-full bg-slate-400"
          animate={{ y: [0, -4, 0], opacity: [0.4, 1, 0.4] }}
          transition={{ repeat: Infinity, duration: 0.9, delay: i * 0.15, ease: 'easeInOut' }}
        />
      ))}
    </span>
  )
}

function AssistantAvatar() {
  return (
    <span className="grid place-items-center w-8 h-8 shrink-0 rounded-full bg-gradient-to-br from-[#0a84ff] to-[#bf5af2] text-white">
      <Sparkles className="w-4 h-4" strokeWidth={2} />
    </span>
  )
}

function Message({ message }) {
  if (message.role === 'user') {
    return (
      <motion.li {...bubble} className="flex justify-end">
        <p className="max-w-[85%] px-4 py-2.5 rounded-[1.25rem] rounded-br-md bg-blue-600 text-white text-[15px] leading-relaxed whitespace-pre-wrap break-words">
          {message.text}
        </p>
      </motion.li>
    )
  }
  return (
    <motion.li {...bubble} className="flex items-end gap-2.5">
      <AssistantAvatar />
      <p
        className={cn(
          'max-w-[85%] px-4 py-3 rounded-[1.25rem] rounded-bl-md text-[15px] leading-relaxed whitespace-pre-wrap break-words',
          message.error
            ? 'bg-red-500/10 text-red-700 dark:text-red-300'
            : 'panel text-slate-800 dark:text-slate-100'
        )}
      >
        {message.text}
      </p>
    </motion.li>
  )
}

/**
 * Assistant - Chat with an AI model about your own planning data (BYOK).
 * The user's Anthropic or OpenAI key from Settings is used straight from the
 * browser. Every question carries a fresh snapshot of their tasks, projects
 * and time logs in the system prompt, so it can answer things like "How many
 * tasks do I have today?". The conversation stays in this browser.
 */
export default function Assistant() {
  const { preferences, loading: preferencesLoading } = usePreferences()
  const { tasks, loading: tasksLoading } = useTasks()
  const { projects, loading: projectsLoading } = useProjects()
  const { logs, loading: logsLoading } = useTimeLogs()

  const [messages, setMessages] = useState(readChat)
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState(null) // reply in progress: '' until the first words arrive
  const controller = useRef(null)
  const partial = useRef('')
  const endRef = useRef(null)

  const apiKey = preferences?.ai_api_key
  const provider = PROVIDERS[providerFor(apiKey)]
  const model = modelFor(preferences)
  const dataLoading = tasksLoading || projectsLoading || logsLoading
  const busy = pending !== null

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-40)))
    } catch {
      // Storage unavailable: the chat lasts for this visit only.
    }
  }, [messages])

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [messages, pending])

  // Leaving the page cancels a reply in progress.
  useEffect(() => () => controller.current?.abort(), [])

  const send = async (text) => {
    const question = text.trim()
    if (!question || busy || !apiKey || dataLoading) return

    const history = [...messages, { id: newId(), role: 'user', text: question }]
    setMessages(history)
    setDraft('')
    setPending('')
    partial.current = ''
    const request = new AbortController()
    controller.current = request

    let reply
    try {
      reply = await sendChat({
        apiKey,
        model,
        system: buildSystemPrompt({ tasks, projects, logs }),
        // Skip error bubbles, and start at a user turn even when the saved
        // window was trimmed mid-exchange (the API requires that).
        messages: history
          .filter((m) => !m.error)
          .filter((m, i, list) => i >= list.findIndex((x) => x.role === 'user')),
        onText: (snapshot) => {
          partial.current = snapshot
          setPending(snapshot)
        },
        signal: request.signal,
      })
    } catch (err) {
      reply = request.signal.aborted
        ? partial.current && { text: partial.current }
        : { text: describeError(err), error: true }
    }
    // "New chat" during the reply dropped this request: keep nothing from it.
    if (controller.current !== request) return
    if (reply) setMessages((m) => [...m, { id: newId(), role: 'assistant', ...reply }])
    setPending(null)
    controller.current = null
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send(draft)
    }
  }

  const newChat = () => {
    controller.current?.abort()
    controller.current = null
    setPending(null)
    setMessages([])
  }

  return (
    <div className="max-w-3xl mx-auto flex flex-col min-h-[calc(100dvh-13rem)]">
      <header className="flex items-end justify-between gap-4 mb-6">
        <div className="min-w-0">
          <h1 className="text-3xl sm:text-[2.5rem] leading-tight text-slate-900 dark:text-white">Assistant</h1>
          <p className="text-slate-600 dark:text-slate-400">Ask about your tasks, projects and tracked time.</p>
        </div>
        {messages.length > 0 && (
          <button
            onClick={newChat}
            className="shrink-0 flex items-center gap-2 h-10 px-4 rounded-full bg-ink/[0.06] text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10"
          >
            <SquarePen className="w-4 h-4" />
            New chat
          </button>
        )}
      </header>

      {!preferencesLoading && !apiKey ? (
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          className="panel rounded-3xl px-6 py-12 flex flex-col items-center text-center"
        >
          <span className="grid place-items-center w-14 h-14 rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
            <KeyRound className="w-7 h-7" strokeWidth={1.75} />
          </span>
          <h2 className="mt-5 text-xl font-semibold text-slate-900 dark:text-white">Connect your AI provider</h2>
          <p className="mt-2 max-w-md text-slate-600 dark:text-slate-300">
            Add an Anthropic, OpenAI or Google Gemini API key in Settings. Questions go straight from your
            browser to the provider, together with your tasks, projects and time logs.
          </p>
          <Link
            to="/settings#assistant"
            className="mt-6 flex items-center gap-2 h-11 px-5 rounded-full bg-blue-600 text-white font-semibold hover:bg-blue-700 shadow-neon"
          >
            Open Settings
          </Link>
        </motion.section>
      ) : (
        <>
          <div className="flex-1">
            {messages.length === 0 && !busy ? (
              <motion.section
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex flex-col items-center text-center pt-6 sm:pt-12"
              >
                <motion.span
                  animate={{ rotate: [0, 8, -8, 0], scale: [1, 1.06, 1] }}
                  transition={{ repeat: Infinity, duration: 6, ease: 'easeInOut' }}
                  className="grid place-items-center w-16 h-16 rounded-[1.4rem] bg-gradient-to-br from-[#0a84ff] to-[#bf5af2] text-white shadow-[0_18px_40px_-16px_rgb(94_92_230/0.7)]"
                >
                  <Sparkles className="w-8 h-8" strokeWidth={1.75} />
                </motion.span>
                <h2 className="mt-5 text-2xl font-semibold text-slate-900 dark:text-white">What would you like to know?</h2>
                <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                  {dataLoading
                    ? 'Reading your planner…'
                    : `Reads ${tasks.length} tasks, ${projects.length} projects and ${logs.length} time logs. ${provider.label} · ${model}`}
                </p>
                <div className="mt-8 w-full grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {SUGGESTIONS.map((s, i) => (
                    <motion.button
                      key={s}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0, transition: { delay: 0.1 + i * 0.05 } }}
                      onClick={() => send(s)}
                      disabled={dataLoading || preferencesLoading}
                      className="panel rounded-2xl px-4 py-3.5 text-left text-[15px] text-slate-800 dark:text-slate-100 hover:bg-ink/[0.03] disabled:opacity-50"
                    >
                      {s}
                    </motion.button>
                  ))}
                </div>
              </motion.section>
            ) : (
              <ul className="space-y-4" aria-live="polite">
                {messages.map((m) => (
                  <Message key={m.id} message={m} />
                ))}
                <AnimatePresence>
                  {busy && (
                    <motion.li key="pending" {...bubble} exit={{ opacity: 0 }} className="flex items-end gap-2.5">
                      <AssistantAvatar />
                      <p className="max-w-[85%] px-4 py-3 rounded-[1.25rem] rounded-bl-md panel text-[15px] leading-relaxed whitespace-pre-wrap break-words text-slate-800 dark:text-slate-100">
                        {pending ? (
                          <>
                            {pending}
                            <span className="inline-block w-[2px] h-[1.1em] -mb-[0.2em] ml-0.5 bg-blue-500 animate-pulse" />
                          </>
                        ) : (
                          <TypingDots />
                        )}
                      </p>
                    </motion.li>
                  )}
                </AnimatePresence>
              </ul>
            )}
            <div ref={endRef} />
          </div>

          {/* Composer; leaves room for the Quick Notes button on small screens */}
          <div className="sticky bottom-[calc(1.25rem+env(safe-area-inset-bottom))] mt-6 mr-[4.5rem] lg:mr-0">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                send(draft)
              }}
              className="glass flex items-end gap-2 p-2 pl-4 rounded-[1.75rem]"
            >
              <label htmlFor="assistant-input" className="sr-only">
                Message
              </label>
              <textarea
                id="assistant-input"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                rows={1}
                placeholder="Ask about your day…"
                className="flex-1 min-w-0 max-h-40 py-2 resize-none bg-transparent text-[15px] text-slate-900 dark:text-white placeholder:text-slate-500 focus:outline-none [field-sizing:content]"
              />
              {busy ? (
                <button
                  type="button"
                  onClick={() => controller.current?.abort()}
                  aria-label="Stop the reply"
                  className="grid place-items-center w-10 h-10 shrink-0 rounded-full bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!draft.trim() || dataLoading}
                  aria-label="Send"
                  className="grid place-items-center w-10 h-10 shrink-0 rounded-full bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40"
                >
                  <ArrowUp className="w-5 h-5" strokeWidth={2.25} />
                </button>
              )}
            </form>
            <p className="mt-2 px-4 text-xs text-slate-500 dark:text-slate-400">
              Uses your {provider.label} key. Your planner data is sent with each question.
            </p>
          </div>
        </>
      )}
    </div>
  )
}
