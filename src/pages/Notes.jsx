import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { StickyNote, Search, Plus, Sparkles, FileText, Scissors, ExternalLink, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { useNotes } from '../hooks/useNotes'
import { useProjects } from '../hooks/useProjects'
import { usePreferences } from '../contexts/PreferencesContext'
import { NOTE_KINDS } from '../lib/notes'
import { cn } from '../lib/utils'
import NoteCard from '../components/notes/NoteCard'
import NoteEditor from '../components/notes/NoteEditor'
import AiDigest from '../components/notes/AiDigest'

// The real sites open in new tabs (they refuse to be embedded); the clipper
// brings anything worth keeping back here.
const AI_SITES = [
  { name: 'ChatGPT', url: 'https://chatgpt.com/' },
  { name: 'Gemini', url: 'https://gemini.google.com/app' },
  { name: 'Claude', url: 'https://claude.ai/new' },
  { name: 'DeepSeek', url: 'https://chat.deepseek.com/' },
  { name: 'Perplexity', url: 'https://www.perplexity.ai/' },
]

const FIELD =
  'h-11 px-4 rounded-xl bg-field border border-line text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all'
const PILL = 'flex items-center gap-1.5 h-10 px-4 rounded-full text-sm font-semibold transition-colors'

/**
 * Notes - The research notebook. Route: /notes
 *
 * Every note from `project_notes`: quick notes, web clips from the browser
 * extension or bookmarklet (selections, code, links, images), and AI-written
 * notes and reports. Search, filter by project, type and tags, edit tags in
 * place, and let AI organize the notes in view or turn them into a report.
 */
export default function Notes() {
  const { notes, loading, error, deleteNote, upsertLocal } = useNotes()
  const { projects } = useProjects()
  const { preferences } = usePreferences()
  const [query, setQuery] = useState('')
  const [project, setProject] = useState('all') // all | general | <project id>
  const [kind, setKind] = useState('all')
  const [tags, setTags] = useState([])
  const [editing, setEditing] = useState(null)
  const [digest, setDigest] = useState(null) // { mode, notes, scope }
  const [confirmId, setConfirmId] = useState(null)

  const tagCounts = useMemo(() => {
    const counts = {}
    notes.forEach((n) => (n.tags || []).forEach((t) => (counts[t] = (counts[t] || 0) + 1)))
    return Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [notes])

  const visible = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return notes.filter((n) => {
      if (project === 'general' ? n.project_id : project !== 'all' && n.project_id !== project) return false
      if (kind !== 'all' && n.kind !== kind) return false
      if (!tags.every((t) => n.tags?.includes(t))) return false
      const haystack = `${n.title || ''} ${n.content} ${n.source_url || ''} ${(n.tags || []).join(' ')}`.toLowerCase()
      return words.every((w) => haystack.includes(w))
    })
  }, [notes, query, project, kind, tags])

  const filtered = query || project !== 'all' || kind !== 'all' || tags.length > 0
  const scope = [
    project === 'all' ? 'all projects' : project === 'general' ? 'General' : projects.find((p) => p.id === project)?.name,
    ...tags.map((t) => `#${t}`),
    kind !== 'all' && NOTE_KINDS[kind],
    query && `"${query}"`,
  ]
    .filter(Boolean)
    .join(', ')

  const toggleTag = (tag) => setTags((current) => (current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag]))
  const clearFilters = () => {
    setQuery('')
    setProject('all')
    setKind('all')
    setTags([])
  }

  // Two-step delete: first click arms the confirm, second click deletes.
  const requestDelete = async (id) => {
    if (confirmId !== id) {
      setConfirmId(id)
      window.setTimeout(() => setConfirmId((c) => (c === id ? null : c)), 3500)
      return
    }
    const { error } = await deleteNote(id)
    setConfirmId(null)
    if (error) toast.error(`Couldn't delete note: ${error.message || error}`)
    else toast.success('Note deleted')
  }

  // New notes start in the project and tags currently filtered.
  const newNote = (fields = {}) =>
    setEditing({
      kind: 'note',
      project_id: project !== 'all' && project !== 'general' ? project : '',
      tags,
      ...fields,
    })

  const hasKey = Boolean(preferences?.ai_api_key)

  return (
    <div>
      {/* Header */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-3xl sm:text-[2.5rem] leading-tight text-slate-900 dark:text-white mb-2">Notes</h1>
          <p className="text-slate-600 dark:text-slate-400">
            Your research notebook: web clips, code, links, images, quick notes and AI reports.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Link to="/settings#clipper" className={cn(PILL, 'bg-ink/[0.06] text-slate-700 dark:text-slate-200 hover:bg-ink/10')}>
            <Scissors className="w-4 h-4" />
            Web clipper
          </Link>
          <button onClick={() => newNote()} className={cn(PILL, 'bg-blue-600 text-white hover:bg-blue-700 shadow-neon')}>
            <Plus className="w-4 h-4" />
            New note
          </button>
        </div>
      </div>

      {/* Research elsewhere, keep it here */}
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-medium text-slate-500 dark:text-slate-400">Research with</span>
        {AI_SITES.map((site) => (
          <a
            key={site.name}
            href={site.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 h-8 px-3 rounded-full panel text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400"
          >
            {site.name}
            <ExternalLink className="w-3 h-3 opacity-60" />
          </a>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Search notes</span>
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notes, links and code"
            className={cn(FIELD, 'w-full pl-10')}
          />
        </label>
        <div className="grid grid-cols-2 gap-2 md:flex">
          <select value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project" className={FIELD}>
            <option value="all">All projects</option>
            <option value="general">General (no project)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type" className={FIELD}>
            <option value="all">All types</option>
            {Object.entries(NOTE_KINDS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {tagCounts.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {tagCounts.map(([tag, count]) => (
            <button
              key={tag}
              onClick={() => toggleTag(tag)}
              aria-pressed={tags.includes(tag)}
              className={cn(
                'h-7 px-2.5 rounded-full text-xs font-medium transition-colors',
                tags.includes(tag)
                  ? 'bg-blue-600 text-white'
                  : 'bg-ink/[0.06] text-slate-700 dark:text-slate-200 hover:bg-ink/10'
              )}
            >
              #{tag} <span className="opacity-60">{count}</span>
            </button>
          ))}
        </div>
      )}

      {/* AI over what is in view */}
      {!loading && notes.length > 0 && (
        <div className="mt-4 mb-6 flex flex-wrap items-center gap-2 p-2 pl-4 rounded-2xl bg-ink/[0.04]">
          <p className="flex-1 min-w-[12rem] text-sm text-slate-600 dark:text-slate-300">
            {visible.length} of {notes.length} notes
            {filtered && (
              <button onClick={clearFilters} className="ml-2 inline-flex items-center gap-0.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                <X className="w-3 h-3" />
                Clear filters
              </button>
            )}
          </p>
          {hasKey ? (
            <>
              <button
                onClick={() => setDigest({ mode: 'organize', notes: visible, scope })}
                disabled={!visible.length}
                className={cn(PILL, 'bg-white/70 dark:bg-white/10 text-slate-800 dark:text-slate-100 hover:bg-white dark:hover:bg-white/15 disabled:opacity-40')}
              >
                <Sparkles className="w-4 h-4 text-[#bf5af2]" />
                Organize with AI
              </button>
              <button
                onClick={() => setDigest({ mode: 'report', notes: visible, scope })}
                disabled={!visible.length}
                className={cn(PILL, 'bg-white/70 dark:bg-white/10 text-slate-800 dark:text-slate-100 hover:bg-white dark:hover:bg-white/15 disabled:opacity-40')}
              >
                <FileText className="w-4 h-4 text-blue-600" />
                Write report
              </button>
            </>
          ) : (
            <Link to="/settings#assistant" className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline pr-2">
              Add an AI key to organize notes and write reports
            </Link>
          )}
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div className="flex items-center justify-center py-24">
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}
            className="w-10 h-10 rounded-full border-4 border-blue-500/30 border-t-blue-500"
          />
        </div>
      )}

      {/* Error */}
      {!loading && error && (
        <div className="text-center py-16">
          <span className="text-red-500">Unable to load notes: {error}</span>
        </div>
      )}

      {/* Empty notebook */}
      {!loading && !error && notes.length === 0 && (
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="text-center py-20">
          <motion.div
            animate={{ y: [0, -10, 0] }}
            transition={{ repeat: Infinity, duration: 3 }}
            className="inline-flex items-center justify-center w-20 h-20 rounded-3xl bg-blue-500/10 text-blue-500 mb-6"
          >
            <StickyNote className="w-10 h-10" />
          </motion.div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">Your notebook is empty</h2>
          <p className="text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Send selections, code, links and images from any site with the{' '}
            <Link to="/settings#clipper" className="text-blue-600 dark:text-blue-400 font-medium hover:underline">
              web clipper
            </Link>
            , or start a note here.
          </p>
        </motion.div>
      )}

      {/* Nothing matches the filters */}
      {!loading && !error && notes.length > 0 && visible.length === 0 && (
        <p className="py-16 text-center text-slate-500 dark:text-slate-400">No notes match these filters.</p>
      )}

      {/* Masonry grid */}
      {!loading && !error && visible.length > 0 && (
        <div className="columns-1 sm:columns-2 lg:columns-3 gap-5">
          {visible.map((note, index) => (
            <NoteCard
              key={note.id}
              note={note}
              index={index}
              activeTags={tags}
              onTag={toggleTag}
              onEdit={setEditing}
              onDelete={requestDelete}
              confirmingDelete={confirmId === note.id}
            />
          ))}
        </div>
      )}

      <NoteEditor note={editing} onClose={() => setEditing(null)} onSaved={upsertLocal} />

      {digest && (
        <AiDigest
          {...digest}
          onClose={() => setDigest(null)}
          onSave={(fields) => {
            setDigest(null)
            newNote(fields)
          }}
        />
      )}
    </div>
  )
}
