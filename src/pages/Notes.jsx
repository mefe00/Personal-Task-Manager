import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { StickyNote, Search, Plus, Sparkles, FileText, Scissors, ExternalLink, X, Tag } from 'lucide-react'
import toast from 'react-hot-toast'
import { useNotes } from '../hooks/useNotes'
import { usePreferences } from '../contexts/PreferencesContext'
import { NOTE_KINDS, stripHtmlToText } from '../lib/notes'
import { cn } from '../lib/utils'
import NoteCard from '../components/notes/NoteCard'
import NoteEditor from '../components/notes/NoteEditor'
import NoteReaderModal from '../components/notes/NoteReaderModal'
import AiDigest from '../components/notes/AiDigest'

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
 * Notes - The General research notebook. Route: /notes
 *
 * Displays ONLY General notes (`project_id IS NULL`). Notes attached to a
 * specific project live exclusively inside that project's page.
 *
 * Filter criteria (1.7):
 *  - Title
 *  - Type
 *  - Tags
 */
export default function Notes() {
  const { notes, loading, error, deleteNote, upsertLocal } = useNotes({ generalOnly: true })
  const { preferences } = usePreferences()
  const [titleQuery, setTitleQuery] = useState('')
  const [kind, setKind] = useState('all')
  const [tags, setTags] = useState([])
  const [tagFilterSelect, setTagFilterSelect] = useState('')
  const [editing, setEditing] = useState(null)
  const [reading, setReading] = useState(null)
  const [digest, setDigest] = useState(null) // { mode, notes, scope }
  const [confirmId, setConfirmId] = useState(null)

  const tagCounts = useMemo(() => {
    const counts = {}
    notes.forEach((n) => (n.tags || []).forEach((t) => (counts[t] = (counts[t] || 0) + 1)))
    return Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [notes])

  const visible = useMemo(() => {
    const words = titleQuery.toLowerCase().split(/\s+/).filter(Boolean)
    return notes.filter((n) => {
      if (kind !== 'all' && n.kind !== kind) return false
      if (!tags.every((t) => n.tags?.includes(t))) return false
      if (words.length > 0) {
        const fallbackTitle = stripHtmlToText(n.content || '').split('\n')[0] || ''
        const titleHaystack = `${n.title || ''} ${fallbackTitle}`.toLowerCase()
        if (!words.every((w) => titleHaystack.includes(w))) return false
      }
      return true
    })
  }, [notes, titleQuery, kind, tags])

  const filtered = Boolean(titleQuery.trim()) || kind !== 'all' || tags.length > 0
  const scope = [
    'General',
    ...tags.map((t) => `#${t}`),
    kind !== 'all' && NOTE_KINDS[kind],
    titleQuery && `"${titleQuery}"`,
  ]
    .filter(Boolean)
    .join(', ')

  const toggleTag = (tag) =>
    setTags((current) => (current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag]))

  const handleTagDropdown = (e) => {
    const val = e.target.value
    setTagFilterSelect('')
    if (val && !tags.includes(val)) {
      setTags((prev) => [...prev, val])
    }
  }

  const clearFilters = () => {
    setTitleQuery('')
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

  // New notes created here default to General (`project_id: ''`) and currently filtered tags.
  const newNote = (fields = {}) =>
    setEditing({
      kind: 'note',
      project_id: '',
      tags,
      ...fields,
    })

  const hasKey = Boolean(preferences?.ai_api_key)

  return (
    <div>
      {/* Header */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-3xl sm:text-[2.5rem] leading-tight text-slate-900 dark:text-white mb-2">
            General Notes
          </h1>
          <p className="text-slate-600 dark:text-slate-400">
            Your general research notebook: web clips, code, links, images, quick notes and AI reports. Project notes live inside their respective project pages.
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

      {/* Filters: Title, Type, Tags */}
      <div className="flex flex-col md:flex-row gap-2">
        {/* Title filter */}
        <label className="relative flex-1">
          <span className="sr-only">Filter by Title</span>
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            value={titleQuery}
            onChange={(e) => setTitleQuery(e.target.value)}
            placeholder="Filter by Title…"
            aria-label="Filter by Title"
            className={cn(FIELD, 'w-full pl-10')}
          />
        </label>

        <div className="grid grid-cols-2 gap-2 md:flex">
          {/* Type filter */}
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            aria-label="Filter by Type"
            className={FIELD}
          >
            <option value="all">Type: All types</option>
            {Object.entries(NOTE_KINDS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>

          {/* Tags filter selector */}
          <div className="relative">
            <Tag className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
            <select
              value={tagFilterSelect}
              onChange={handleTagDropdown}
              aria-label="Filter by Tags"
              className={cn(FIELD, 'w-full pl-9')}
            >
              <option value="">
                {tags.length ? `Tags (${tags.length} active)` : 'Tags: All tags'}
              </option>
              {tagCounts.map(([tag, count]) => (
                <option key={tag} value={tag}>
                  #{tag} ({count})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Tag chips */}
      {tagCounts.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {tagCounts.map(([tag, count]) => (
            <button
              key={tag}
              type="button"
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
            {visible.length} of {notes.length} general notes
            {filtered && (
              <button
                type="button"
                onClick={clearFilters}
                className="ml-2 inline-flex items-center gap-0.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
              >
                <X className="w-3 h-3" />
                Clear filters
              </button>
            )}
          </p>
          {hasKey ? (
            <>
              <button
                type="button"
                onClick={() => setDigest({ mode: 'organize', notes: visible, scope })}
                disabled={!visible.length}
                className={cn(
                  PILL,
                  'bg-white/70 dark:bg-white/10 text-slate-800 dark:text-slate-100 hover:bg-white dark:hover:bg-white/15 disabled:opacity-40'
                )}
              >
                <Sparkles className="w-4 h-4 text-[#bf5af2]" />
                Organize with AI
              </button>
              <button
                type="button"
                onClick={() => setDigest({ mode: 'report', notes: visible, scope })}
                disabled={!visible.length}
                className={cn(
                  PILL,
                  'bg-white/70 dark:bg-white/10 text-slate-800 dark:text-slate-100 hover:bg-white dark:hover:bg-white/15 disabled:opacity-40'
                )}
              >
                <FileText className="w-4 h-4 text-blue-600" />
                Write report
              </button>
            </>
          ) : (
            <Link
              to="/settings#assistant"
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline pr-2"
            >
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
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">No general notes yet</h2>
          <p className="text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Send selections, code, links and images from any site with the{' '}
            <Link to="/settings#clipper" className="text-blue-600 dark:text-blue-400 font-medium hover:underline">
              web clipper
            </Link>
            , or start a general note here.
          </p>
        </motion.div>
      )}

      {/* Nothing matches the filters */}
      {!loading && !error && notes.length > 0 && visible.length === 0 && (
        <p className="py-16 text-center text-slate-500 dark:text-slate-400">
          No notes match these Title, Type or Tag filters.
        </p>
      )}

      {/* Balanced grid of NoteCards */}
      {!loading && !error && visible.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch">
          {visible.map((note, index) => (
            <NoteCard
              key={note.id}
              note={note}
              index={index}
              activeTags={tags}
              onTag={toggleTag}
              onRead={setReading}
              onEdit={setEditing}
              onDelete={requestDelete}
              confirmingDelete={confirmId === note.id}
            />
          ))}
        </div>
      )}

      <NoteReaderModal
        note={reading}
        onClose={() => setReading(null)}
        onEdit={setEditing}
        onTag={toggleTag}
      />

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
