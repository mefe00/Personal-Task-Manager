import { useEffect, useRef, useState } from 'react'
import { Loader2, Square, RotateCcw, Copy, Download, BookmarkPlus } from 'lucide-react'
import toast from 'react-hot-toast'
import Modal from '../ui/Modal'
import { usePreferences } from '../../contexts/PreferencesContext'
import { modelFor, sendChat, describeError } from '../../lib/assistant'
import { downloadText } from '../../lib/convert'

// ponytail: notes past this budget are left out (and the prompt says so);
// summarize in batches if notebooks routinely outgrow it.
const MAX_PROMPT_CHARS = 150000
const MAX_NOTE_CHARS = 20000

const DIGESTS = {
  organize: {
    title: 'Organized notes',
    kind: 'note',
    system: [
      "You organize a researcher's raw notebook entries into one clean note.",
      'Group the material by topic under Markdown headings, merge duplicates, and keep every fact, number, part number, formula, link and code snippet.',
      'Keep code in fenced code blocks and cite sources as Markdown links next to the facts they support.',
      'Do not add facts that are not in the notes. Write in the language most of the notes use. Output Markdown only.',
    ].join('\n'),
  },
  report: {
    title: 'Research report',
    kind: 'report',
    system: [
      'You write a research report in Markdown from the notebook entries you are given.',
      'Structure: a title (# heading), a short summary, sections by topic, a comparison table wherever several options are compared (for example components with their key specs and prices), open questions and next steps, and a Sources list of every link used.',
      'Use only the information in the notes; mark gaps as open questions instead of guessing.',
      'Write in the language most of the notes use. Output Markdown only.',
    ].join('\n'),
  },
}

function notesForPrompt(notes) {
  const parts = []
  let used = 0
  for (const [i, note] of notes.entries()) {
    const meta = [
      `kind: ${note.kind}`,
      note.projects?.name && `project: ${note.projects.name}`,
      note.tags?.length && `tags: ${note.tags.join(', ')}`,
      note.source_url && `source: ${note.source_url}`,
    ].filter(Boolean)
    const entry = `### Entry ${i + 1}${note.title ? `: ${note.title}` : ''}\n${meta.join(' | ')}\n\n${note.content.slice(0, MAX_NOTE_CHARS)}\n`
    if (used + entry.length > MAX_PROMPT_CHARS) {
      parts.push(`(${notes.length - i} more entries were left out to keep the request small.)`)
      break
    }
    parts.push(entry)
    used += entry.length
  }
  return parts.join('\n')
}

/**
 * AiDigest - Streams an AI "organize" or "report" over a snapshot of the
 * notes in view and offers the result for copying, download as Markdown, or
 * saving back to the notebook. Runs on the user's own key, like the Assistant.
 */
export default function AiDigest({ mode, notes, scope, onClose, onSave }) {
  const { preferences } = usePreferences()
  const [attempt, setAttempt] = useState(0)
  const [text, setText] = useState('')
  const [status, setStatus] = useState('running') // running | done | error
  const controller = useRef(null)
  const digest = DIGESTS[mode]

  useEffect(() => {
    const request = new AbortController()
    controller.current = request
    sendChat({
      apiKey: preferences.ai_api_key,
      model: modelFor(preferences),
      system: digest.system,
      messages: [{ role: 'user', text: `Notebook (${scope}), ${notes.length} entries:\n\n${notesForPrompt(notes)}` }],
      onText: (snapshot) => setText(snapshot),
      signal: request.signal,
    })
      .then((reply) => {
        setText(reply.text)
        setStatus('done')
      })
      .catch((err) => {
        if (request.signal.aborted) return setStatus('done') // Stop keeps what arrived
        setText(describeError(err))
        setStatus('error')
      })
    return () => request.abort()
  }, [attempt, preferences, digest, notes, scope])

  const again = () => {
    setText('')
    setStatus('running')
    setAttempt((n) => n + 1)
  }

  const running = status === 'running'
  const ready = status === 'done' && text.trim()
  const fileName = `${digest.title.toLowerCase().replace(/\s+/g, '-')}-${new Date().toISOString().slice(0, 10)}.md`
  const secondary =
    'flex items-center gap-1.5 h-10 px-4 rounded-full bg-ink/[0.06] text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10 disabled:opacity-40'

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Copied')
    } catch {
      toast.error('Could not copy')
    }
  }

  return (
    <Modal isOpen onClose={onClose} title={digest.title} wide>
      <p className="-mt-3 mb-3 text-xs text-slate-500 dark:text-slate-400">
        From {notes.length} {notes.length === 1 ? 'note' : 'notes'} · {scope}
      </p>
      <div
        className={`min-h-48 max-h-[55dvh] overflow-y-auto p-4 rounded-2xl bg-well text-sm leading-relaxed whitespace-pre-wrap break-words ${
          status === 'error' ? 'text-red-600 dark:text-red-400' : 'text-slate-800 dark:text-slate-100'
        }`}
        aria-live="polite"
      >
        {text || (
          <span className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            Reading your notes…
          </span>
        )}
        {running && text && <span className="inline-block w-[2px] h-[1.1em] -mb-[0.2em] ml-0.5 bg-blue-500 animate-pulse" />}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {running ? (
          <button onClick={() => controller.current?.abort()} className={secondary}>
            <Square className="w-3.5 h-3.5 fill-current" />
            Stop
          </button>
        ) : (
          <button onClick={again} className={secondary}>
            <RotateCcw className="w-4 h-4" />
            Again
          </button>
        )}
        <button onClick={copy} disabled={!ready} className={secondary}>
          <Copy className="w-4 h-4" />
          Copy
        </button>
        <button onClick={() => downloadText(text, fileName)} disabled={!ready} className={secondary}>
          <Download className="w-4 h-4" />
          .md
        </button>
        <button
          onClick={() => onSave({ kind: digest.kind, title: text.match(/^#\s+(.+)$/m)?.[1] || digest.title, content: text })}
          disabled={!ready}
          className="ml-auto flex items-center gap-1.5 h-10 px-5 rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-40"
        >
          <BookmarkPlus className="w-4 h-4" />
          Save to Notes
        </button>
      </div>
    </Modal>
  )
}
