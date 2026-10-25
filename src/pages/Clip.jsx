import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { CheckCircle2, Scissors } from 'lucide-react'
import BrandMark from '../components/ui/BrandMark'
import NoteForm from '../components/notes/NoteForm'
import { safeUrl } from '../lib/notes'

const DESTINATION_KEY = 'planning.clip.destination'

/** The extension and the bookmarklet put what was clipped in the hash as JSON. */
function readClip() {
  try {
    const clip = JSON.parse(decodeURIComponent(window.location.hash.slice(1)))
    return clip && typeof clip === 'object' ? clip : null
  } catch {
    return null
  }
}

function lastDestination() {
  try {
    const saved = JSON.parse(localStorage.getItem(DESTINATION_KEY))
    return { project_id: saved?.project_id || '', tags: Array.isArray(saved?.tags) ? saved.tags : [] }
  } catch {
    return { project_id: '', tags: [] }
  }
}

/** Clip -> note fields. Selections inside <pre>/<code> are kept as code. */
function toNote(clip) {
  const page = safeUrl(clip.url) || ''
  const title = String(clip.title || '').slice(0, 300)
  const text = String(clip.text || '')
  switch (clip.type) {
    case 'selection':
      return { kind: clip.code ? 'code' : 'text', title, content: text, source_url: page }
    case 'link':
      return {
        kind: 'link',
        title: (text || clip.link || '').slice(0, 300),
        content: title ? `Found on: ${title}${page ? ` (${page})` : ''}` : '',
        source_url: safeUrl(clip.link) || page,
      }
    case 'image':
      return { kind: 'image', title, content: safeUrl(clip.src) || '', source_url: page }
    default:
      return { kind: 'link', title: title || page, content: text, source_url: page }
  }
}

/**
 * Clip - The small "Send to Planning" window opened by the browser extension
 * or the bookmarklet. Shows what was clipped, lets the user choose the
 * project, tags and title (the last choice is remembered), saves it to the
 * notebook and closes itself. Route: /clip (protected, no app shell).
 */
export default function Clip() {
  const [clip] = useState(readClip)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    document.title = 'Send to Planning'
  }, [])

  const onSaved = (row) => {
    try {
      localStorage.setItem(DESTINATION_KEY, JSON.stringify({ project_id: row.project_id, tags: row.tags }))
    } catch {
      /* storage blocked: the next clip starts without a destination */
    }
    setSaved(true)
    // Closes when a script opened the window (extension, bookmarklet).
    setTimeout(() => window.close(), 1100)
  }

  const host = (() => {
    try {
      return new URL(clip.url).hostname.replace(/^www\./, '')
    } catch {
      return null
    }
  })()

  return (
    <div className="canvas min-h-screen px-4 py-5">
      <div className="max-w-xl mx-auto">
        <header className="flex items-center gap-3 mb-4">
          <BrandMark />
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-slate-900 dark:text-white leading-tight">Send to Planning</h1>
            {host && <p className="text-xs text-slate-500 dark:text-slate-400 truncate">from {host}</p>}
          </div>
        </header>

        {saved ? (
          <motion.section
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="panel rounded-3xl px-6 py-12 flex flex-col items-center text-center"
          >
            <motion.span initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 18 }}>
              <CheckCircle2 className="w-14 h-14 text-[#30d158]" />
            </motion.span>
            <h2 className="mt-4 text-xl font-semibold text-slate-900 dark:text-white">Saved to Notes</h2>
            <div className="mt-6 flex gap-2">
              <Link to="/notes" className="h-10 px-5 grid place-items-center rounded-full bg-ink/[0.06] text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10">
                Open Notes
              </Link>
              <button onClick={() => window.close()} className="h-10 px-5 rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700">
                Close
              </button>
            </div>
          </motion.section>
        ) : clip ? (
          <section className="panel rounded-3xl p-5">
            <NoteForm
              initial={{ ...toNote(clip), ...lastDestination() }}
              autoFocus="title"
              submitLabel="Save to Notes"
              onCancel={() => window.close()}
              onSaved={onSaved}
            />
          </section>
        ) : (
          <section className="panel rounded-3xl px-6 py-12 text-center">
            <Scissors className="w-10 h-10 mx-auto text-slate-400" />
            <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-white">Nothing to save yet</h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              Select text on any site, then use “Send to Planning” from the browser extension or the bookmarklet.
            </p>
            <Link to="/settings#clipper" className="mt-5 inline-flex h-10 px-5 items-center rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700">
              Set up the clipper
            </Link>
          </section>
        )}
      </div>
    </div>
  )
}
