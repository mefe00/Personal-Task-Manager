import { useState } from 'react'
import { motion } from 'framer-motion'
import {
  StickyNote,
  Quote,
  Code2,
  Link2,
  Image as ImageIcon,
  FileText,
  FolderKanban,
  Sparkles,
  ExternalLink,
  Copy,
  Pencil,
  Trash2,
  Check,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { NOTE_KINDS, safeUrl } from '../../lib/notes'
import { cn } from '../../lib/utils'

const KIND_ICON = { note: StickyNote, text: Quote, code: Code2, link: Link2, image: ImageIcon, report: FileText }
const ACTION = 'p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-ink/5 transition-colors'

const formatDate = (iso) =>
  iso
    ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : ''

// Short on the card ("Oct 25", the year only when it is not this one); the full time is in the tooltip.
const shortDate = (iso) => {
  if (!iso) return ''
  const date = new Date(iso)
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/**
 * NoteCard - One notebook entry, drawn by kind: code in a dark block, images
 * as a preview, links with their site, long text folded behind "Show more".
 * Tags filter the notebook when clicked.
 */
export default function NoteCard({ note, index, activeTags, onTag, onEdit, onDelete, confirmingDelete }) {
  const [expanded, setExpanded] = useState(false)
  const Icon = KIND_ICON[note.kind] || StickyNote
  const source = safeUrl(note.source_url)
  const image = note.kind === 'image' && safeUrl(note.content.split('\n')[0].trim())
  const text = image ? note.content.split('\n').slice(1).join('\n').trim() : note.content
  const long = text.length > 700 || text.split('\n').length > 14
  const folded = long && !expanded ? 'max-h-72 overflow-hidden [mask-image:linear-gradient(to_bottom,black_75%,transparent)]' : ''

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(note.content)
      toast.success('Copied')
    } catch {
      toast.error('Could not copy')
    }
  }

  return (
    <motion.article
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.04, 0.4) }}
      className="break-inside-avoid mb-5 panel rounded-2xl p-5"
    >
      <header className="flex items-start gap-3">
        <span
          className={cn(
            'grid place-items-center w-8 h-8 shrink-0 rounded-xl',
            note.kind === 'report' ? 'bg-gradient-to-br from-[#0a84ff] to-[#bf5af2] text-white' : 'bg-ink/[0.06] text-slate-600 dark:text-slate-300'
          )}
          title={NOTE_KINDS[note.kind]}
        >
          <Icon className="w-4 h-4" />
        </span>
        <div className="min-w-0 flex-1">
          {note.title && (
            <h3 className="text-[15px] font-semibold leading-snug text-slate-900 dark:text-white break-words">{note.title}</h3>
          )}
          {source ? (
            <a
              href={source}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-0.5 flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline min-w-0"
            >
              <ExternalLink className="w-3 h-3 shrink-0" />
              <span className="truncate">{hostOf(source)}</span>
            </a>
          ) : (
            !note.title && <p className="text-xs font-medium text-slate-500 dark:text-slate-400 pt-1.5">{NOTE_KINDS[note.kind]}</p>
          )}
        </div>
      </header>

      {image && (
        <a href={image} target="_blank" rel="noopener noreferrer" className="block mt-3">
          <img
            src={image}
            alt={note.title || 'Clipped image'}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full max-h-80 object-contain rounded-xl bg-well"
          />
        </a>
      )}

      {text &&
        (note.kind === 'code' ? (
          <pre
            className={cn(
              'mt-3 p-3 rounded-xl bg-[#1c1c1e] text-[#e5e5ea] text-xs leading-relaxed font-mono overflow-x-auto',
              folded
            )}
          >
            <code>{text}</code>
          </pre>
        ) : (
          <p className={cn('mt-3 text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words leading-relaxed', folded)}>
            {text}
          </p>
        ))}
      {long && (
        <button onClick={() => setExpanded((v) => !v)} className="mt-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}

      {note.tags?.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-3">
          {note.tags.map((tag) => (
            <button
              key={tag}
              onClick={() => onTag(tag)}
              className={cn(
                'px-2 py-0.5 rounded-full text-xs font-medium transition-colors',
                activeTags.includes(tag)
                  ? 'bg-blue-600 text-white'
                  : 'bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20'
              )}
            >
              #{tag}
            </button>
          ))}
        </div>
      )}

      <footer className="flex items-center justify-between gap-3 mt-4">
        <span
          className={cn(
            'min-w-0 px-2.5 py-1 rounded-full text-xs font-medium flex items-center gap-1.5',
            note.project_id
              ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
              : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
          )}
        >
          {note.project_id ? <FolderKanban className="w-3 h-3 shrink-0" /> : <Sparkles className="w-3 h-3 shrink-0" />}
          <span className="truncate">{note.project_id ? note.projects?.name || 'Project' : 'General'}</span>
        </span>

        <div className="flex items-center gap-0.5 shrink-0">
          <time dateTime={note.created_at} title={formatDate(note.created_at)} className="mr-1.5 text-xs text-slate-400 dark:text-slate-500">
            {shortDate(note.created_at)}
          </time>
          <button onClick={copy} className={ACTION} title="Copy" aria-label="Copy note">
            <Copy className="w-4 h-4" />
          </button>
          <button onClick={() => onEdit(note)} className={ACTION} title="Edit" aria-label="Edit note">
            <Pencil className="w-4 h-4" />
          </button>
          <button
            onClick={() => onDelete(note.id)}
            className={cn(
              'p-1.5 rounded-lg transition-all',
              confirmingDelete
                ? 'bg-red-500/15 text-red-500'
                : 'text-slate-400 dark:text-slate-500 hover:text-red-500 hover:bg-red-500/10'
            )}
            title={confirmingDelete ? 'Click again to confirm deletion' : 'Delete note (removes it everywhere)'}
            aria-label={confirmingDelete ? 'Confirm delete note' : 'Delete note'}
          >
            {confirmingDelete ? <Check className="w-4 h-4" /> : <Trash2 className="w-4 h-4" />}
          </button>
        </div>
      </footer>
    </motion.article>
  )
}
