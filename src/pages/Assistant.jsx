import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { Sparkles, ArrowUp, Square, KeyRound, SquarePen, Paperclip, Loader2, X, FileText, BookmarkPlus, Copy } from 'lucide-react'
import toast from 'react-hot-toast'
import { useTasks } from '../hooks/useTasks'
import { useProjects } from '../hooks/useProjects'
import { useTimeLogs } from '../hooks/useTimeLogs'
import { useNotes } from '../hooks/useNotes'
import { useReminders } from '../hooks/useReminders'
import { usePreferences } from '../contexts/PreferencesContext'
import { PROVIDERS, providerFor, modelFor, buildSystemPrompt, sendChat, describeError } from '../lib/assistant'
import { getEmailsForAiAssistant, getCachedRecentEmails, MAIL_CHANGED_EVENT } from '../lib/mail'
import { pdfToMarkdown } from '../lib/convert'
import { cn } from '../lib/utils'
import NoteEditor from '../components/notes/NoteEditor'

const CHAT_KEY = 'planning.assistant.chat'
// crypto.randomUUID needs a secure context; plain-http LAN testing has none.
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
const SUGGESTIONS = [
  'How many tasks do I have today?',
  'Summarize my recent emails and extract tasks or meetings',
  'Summarize my latest research notes',
  'What should I focus on next?',
]

// Attachments: PDFs go through the same converter as Tools; text and code files are read as they are.
const TEXT_FILE = /\.(txt|md|markdown|csv|tsv|json|xml|ya?ml|toml|ini|log|html?|css|jsx?|tsx?|py|c|h|cpp|hpp|cs|java|kt|go|rs|rb|php|sh|sql|ino)$/i
const MAX_ATTACHMENT = 80000

async function readAttachment(file) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return (await pdfToMarkdown(file)).markdown
  if (file.type.startsWith('text/') || TEXT_FILE.test(file.name)) return file.text()
  throw new Error('Attach PDFs or text and code files')
}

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

function Message({ message, onSave }) {
  if (message.role === 'user') {
    return (
      <motion.li {...bubble} className="flex flex-col items-end gap-1.5">
        <p className="max-w-[85%] px-4 py-2.5 rounded-[1.25rem] rounded-br-md bg-blue-600 text-white text-[15px] leading-relaxed whitespace-pre-wrap break-words">
          {message.display ?? message.text}
        </p>
        {message.files?.map((name) => (
          <span key={name} className="flex items-center gap-1.5 max-w-[85%] px-3 py-1 rounded-full bg-ink/[0.06] text-xs text-slate-600 dark:text-slate-300">
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{name}</span>
          </span>
        ))}
      </motion.li>
    )
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.text)
      toast.success('Copied')
    } catch {
      toast.error('Could not copy')
    }
  }

  return (
    <motion.li {...bubble} className="flex items-end gap-2.5">
      <AssistantAvatar />
      <div className="max-w-[85%] min-w-0">
        <p
          className={cn(
            'px-4 py-3 rounded-[1.25rem] rounded-bl-md text-[15px] leading-relaxed whitespace-pre-wrap break-words',
            message.error
              ? 'bg-red-500/10 text-red-700 dark:text-red-300'
              : 'panel text-slate-800 dark:text-slate-100'
          )}
        >
          {message.text}
        </p>
        {!message.error && (
          <div className="mt-1 ml-2 flex gap-1">
            <button
              onClick={() => onSave(message.text)}
              className="flex items-center gap-1 h-7 px-2.5 rounded-full text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-ink/5 hover:text-blue-600"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              Save to Notes
            </button>
            <button
              onClick={copy}
              className="flex items-center gap-1 h-7 px-2.5 rounded-full text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-ink/5 hover:text-blue-600"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy
            </button>
          </div>
        )}
      </div>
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
  const { notes, loading: notesLoading } = useNotes()
  const { reminders } = useReminders()

  const [messages, setMessages] = useState(readChat)
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState(null) // reply in progress: '' until the first words arrive
  const [attachments, setAttachments] = useState([]) // { id, name, text, cut }
  const [reading, setReading] = useState(false)
  const [saving, setSaving] = useState(null) // reply being saved to Notes
  const [emails, setEmails] = useState(getCachedRecentEmails)
  const controller = useRef(null)
  const partial = useRef('')
  const endRef = useRef(null)
  const fileInput = useRef(null)

  useEffect(() => {
    let mounted = true
    const loadMails = () => {
      getEmailsForAiAssistant().then((list) => {
        if (mounted) setEmails(list || [])
      })
    }
    loadMails()
    window.addEventListener(MAIL_CHANGED_EVENT, loadMails)
    return () => {
      mounted = false
      window.removeEventListener(MAIL_CHANGED_EVENT, loadMails)
    }
  }, [])

  const apiKey = preferences?.ai_api_key
  const provider = PROVIDERS[providerFor(apiKey)]
  const model = modelFor(preferences)
  const dataLoading = tasksLoading || projectsLoading || logsLoading || notesLoading
  const busy = pending !== null

  const attach = async (files) => {
    setReading(true)
    for (const file of files) {
      try {
        const text = await readAttachment(file)
        if (!text.trim()) throw new Error('No readable text (a scanned PDF? Tools -> PDF to Markdown has an AI mode)')
        setAttachments((list) => [...list, { id: newId(), name: file.name, text: text.slice(0, MAX_ATTACHMENT), cut: text.length > MAX_ATTACHMENT }])
      } catch (err) {
        toast.error(`${file.name}: ${err.message || 'could not be read'}`)
      }
    }
    setReading(false)
  }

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
    const question = text.trim() || (attachments.length ? 'Summarize the attached files.' : '')
    if (!question || busy || !apiKey || dataLoading || reading) return

    // The model gets the files' text; the bubble shows the question and file names.
    const files = attachments
    const full = files.length
      ? `${question}\n\n${files.map((f) => `--- Attached file: ${f.name}${f.cut ? ' (shortened)' : ''} ---\n${f.text}`).join('\n\n')}`
      : question
    const history = [...messages, { id: newId(), role: 'user', text: full, display: question, files: files.map((f) => f.name) }]
    setMessages(history)
    setDraft('')
    setAttachments([])
    setPending('')
    partial.current = ''
    const request = new AbortController()
    controller.current = request

    let reply
    try {
      const freshEmails = await getEmailsForAiAssistant()
      setEmails(freshEmails)
      reply = await sendChat({
        apiKey,
        model,
        system: buildSystemPrompt({ tasks, projects, logs, notes, emails: freshEmails, reminders }),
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
          <p className="text-slate-600 dark:text-slate-400">Ask about your tasks, projects, time, notes and attached files.</p>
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
                    : `Reads ${tasks.length} tasks, ${projects.length} projects, ${notes.length} notes, ${emails.length} recent emails and ${logs.length} time logs. ${provider.label} · ${model}`}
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
                  <Message
                    key={m.id}
                    message={m}
                    onSave={(content) => setSaving({ kind: 'note', title: content.match(/^#+\s+(.+)$/m)?.[1] || '', content })}
                  />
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
            {attachments.length > 0 && (
              <ul className="mb-2 flex flex-wrap gap-1.5 px-2">
                {attachments.map((f) => (
                  <li key={f.id} className="flex items-center gap-1.5 pl-3 pr-1 py-1 rounded-full glass text-xs text-slate-700 dark:text-slate-200">
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    <span className="max-w-[14rem] truncate">{f.name}</span>
                    {f.cut && <span className="text-amber-600 dark:text-amber-400">shortened</span>}
                    <button
                      type="button"
                      onClick={() => setAttachments((list) => list.filter((x) => x.id !== f.id))}
                      aria-label={`Remove ${f.name}`}
                      className="p-0.5 rounded-full hover:bg-ink/10"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                send(draft)
              }}
              className="glass flex items-end gap-2 p-2 pl-4 rounded-[1.75rem]"
            >
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={reading}
                aria-label="Attach PDFs or text files"
                title="Attach PDFs or text and code files"
                className="grid place-items-center w-10 h-10 shrink-0 -ml-2 rounded-full text-slate-500 dark:text-slate-400 hover:bg-ink/5 hover:text-blue-600"
              >
                {reading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Paperclip className="w-5 h-5" />}
              </button>
              <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                accept=".pdf,application/pdf,text/*,.md,.csv,.json,.xml,.yaml,.yml,.toml,.ini,.log,.js,.jsx,.ts,.tsx,.py,.c,.h,.cpp,.hpp,.cs,.java,.kt,.go,.rs,.rb,.php,.sh,.sql,.ino"
                onChange={(e) => {
                  attach([...e.target.files])
                  e.target.value = ''
                }}
              />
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
                  disabled={(!draft.trim() && !attachments.length) || dataLoading || reading}
                  aria-label="Send"
                  className="grid place-items-center w-10 h-10 shrink-0 rounded-full bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40"
                >
                  <ArrowUp className="w-5 h-5" strokeWidth={2.25} />
                </button>
              )}
            </form>
            <p className="mt-2 px-4 text-xs text-slate-500 dark:text-slate-400">
              Uses your {provider.label} key. Your planner data, latest notes and attached files are sent with each question.
            </p>
          </div>
        </>
      )}

      <NoteEditor note={saving} onClose={() => setSaving(null)} />
    </div>
  )
}
