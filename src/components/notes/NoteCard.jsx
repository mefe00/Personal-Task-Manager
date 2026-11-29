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
  BookOpen,
  FileDown,
  Download,
  Unlink,
} from 'lucide-react'
import toast from 'react-hot-toast'
import {
  NOTE_KINDS,
  NOTE_PREVIEW_LIMIT,
  safeUrl,
  stripHtmlToText,
  getNoteUpdatedAt,
  exportNoteAsMarkdown,
  exportNoteAsPdf,
} from '../../lib/notes'
import { cn } from '../../lib/utils'

const KIND_ICON = { note: StickyNote, text: Quote, code: Code2, link: Link2, image: ImageIcon, report: FileText }
const ACTION =
  'p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-ink/5 transition-colors'

const formatDate = (iso) =>
  iso
    ? new Date(iso).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : ''

const shortDate = (iso) => {
  if (!iso) return ''
  const date = new Date(iso)
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/**
 * NoteCard - Balanced notebook entry card for both General and Project views.
 *
 * - Always keeps a balanced height regardless of whether the content is 10 or 5000 chars.
 * - Truncates long content after NOTE_PREVIEW_LIMIT characters and displays
 *   a "Devamını Oku" button that opens the centered, blurred NoteReaderModal.
 * - Provides direct PDF and Markdown (.md) export actions.
 */
export default function NoteCard({
  note,
  index = 0,
  activeTags = [],
  onTag,
  onRead,
  onEdit,
  onDelete,
  onDetach,
  confirmingDelete = false,
  projectName = null,
}) {
  const Icon = KIND_ICON[note.kind] || StickyNote
  const source = safeUrl(note.source_url)
  const image = note.kind === 'image' && safeUrl(note.content.split('\n')[0].trim())
  const rawBody = image ? note.content.split('\n').slice(1).join('\n').trim() : note.content
  const plainText = stripHtmlToText(rawBody)
  const isLong = plainText.length > NOTE_PREVIEW_LIMIT || plainText.split('\n').length > 4
  const previewText =
    plainText.length > NOTE_PREVIEW_LIMIT
      ? `${plainText.slice(0, NOTE_PREVIEW_LIMIT).trim()}…`
      : plainText
  const updatedIso = getNoteUpdatedAt(note)
  const badgeLabel = note.project_id ? note.projects?.name || projectName || 'Project' : 'General'

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(plainText || note.content)
      toast.success('Copied')
    } catch {
      toast.error('Could not copy')
    }
  }

  return (
    <motion.article
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.04, 0.35) }}
      className="h-full min-h-[15.5rem] flex flex-col justify-between panel rounded-2xl p-5"
    >
      {/* Top & Body */}
      <div className="flex-1 flex flex-col min-h-0">
        <header className="flex items-start gap-3">
          <span
            className={cn(
              'grid place-items-center w-8 h-8 shrink-0 rounded-xl',
              note.kind === 'report'
                ? 'bg-gradient-to-br from-[#0a84ff] to-[#bf5af2] text-white'
                : 'bg-ink/[0.06] text-slate-600 dark:text-slate-300'
            )}
            title={NOTE_KINDS[note.kind]}
          >
            <Icon className="w-4 h-4" />
          </span>
          <div className="min-w-0 flex-1">
            {note.title ? (
              <h3
                onClick={() => onRead?.(note)}
                className="text-[15px] font-semibold leading-snug text-slate-900 dark:text-white line-clamp-1 cursor-pointer hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                title={note.title}
              >
                {note.title}
              </h3>
            ) : (
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 pt-1">
                {NOTE_KINDS[note.kind]}
              </p>
            )}
            {source && (
              <a
                href={source}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-0.5 flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline min-w-0"
              >
                <ExternalLink className="w-3 h-3 shrink-0" />
                <span className="truncate">{hostOf(source)}</span>
              </a>
            )}
          </div>
        </header>

        {image && (
          <button
            type="button"
            onClick={() => onRead?.(note)}
            className="block w-full mt-3 overflow-hidden rounded-xl bg-well"
          >
            <img
              src={image}
              alt={note.title || 'Clipped image'}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="w-full h-32 object-cover"
            />
          </button>
        )}

        {previewText &&
          (note.kind === 'code' ? (
            <pre
              onClick={() => onRead?.(note)}
              className="mt-3 p-3 rounded-xl bg-[#1c1c1e] text-[#e5e5ea] text-xs leading-relaxed font-mono overflow-hidden line-clamp-4 cursor-pointer"
            >
              <code>{previewText}</code>
            </pre>
          ) : (
            <p
              onClick={() => onRead?.(note)}
              className="mt-3 text-sm text-slate-800 dark:text-slate-100 whitespace-pre-line break-words leading-relaxed line-clamp-4 cursor-pointer"
            >
              {previewText}
            </p>
          ))}

        {isLong && (
          <div className="mt-2">
            <button
              type="button"
              onClick={() => onRead?.(note)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              <BookOpen className="w-3.5 h-3.5" />
              Devamını Oku
            </button>
          </div>
        )}

        {note.tags?.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-3 pt-1">
            {note.tags.slice(0, 5).map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => onTag?.(tag)}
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
            {note.tags.length > 5 && (
              <span className="px-1.5 py-0.5 text-[11px] text-slate-400">
                +{note.tags.length - 5}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <footer className="flex items-center justify-between gap-2 mt-4 pt-3 border-t border-line/60">
        <span
          className={cn(
            'min-w-0 px-2.5 py-1 rounded-full text-xs font-medium flex items-center gap-1.5',
            note.project_id
              ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
              : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
          )}
        >
          {note.project_id ? <FolderKanban className="w-3 h-3 shrink-0" /> : <Sparkles className="w-3 h-3 shrink-0" />}
          <span className="truncate">{badgeLabel}</span>
        </span>

        <div className="flex items-center gap-0.5 shrink-0">
          <time
            dateTime={updatedIso}
            title={`Son güncelleme: ${formatDate(updatedIso)}`}
            className="mr-1 text-xs text-slate-400 dark:text-slate-500"
          >
            {shortDate(updatedIso)}
          </time>
          {onRead && (
            <button
              type="button"
              onClick={() => onRead(note)}
              className={ACTION}
              title="Notu oku"
              aria-label="Notu oku"
            >
              <BookOpen className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => exportNoteAsPdf(note)}
            className={ACTION}
            title="PDF olarak dışa aktar"
            aria-label="Export PDF"
          >
            <FileDown className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => exportNoteAsMarkdown(note)}
            className={ACTION}
            title="Markdown (.md) olarak dışa aktar"
            aria-label="Export Markdown"
          >
            <Download className="w-4 h-4" />
          </button>
          <button type="button" onClick={copy} className={ACTION} title="Copy" aria-label="Copy note">
            <Copy className="w-4 h-4" />
          </button>
          {onEdit && (
            <button type="button" onClick={() => onEdit(note)} className={ACTION} title="Edit" aria-label="Edit note">
              <Pencil className="w-4 h-4" />
            </button>
          )}
          {onDetach && (
            <button
              type="button"
              onClick={() => onDetach(note.id)}
              className="p-1.5 rounded-lg text-slate-400 dark:text-slate-500 hover:text-amber-500 hover:bg-amber-500/10 transition-all"
              title="Remove from this project (moves to General Notes)"
              aria-label="Remove note from this project"
            >
              <Unlink className="w-4 h-4" />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(note.id)}
              className={cn(
                'p-1.5 rounded-lg transition-all',
                confirmingDelete
                  ? 'bg-red-500/15 text-red-500'
                  : 'text-slate-400 dark:text-slate-500 hover:text-red-500 hover:bg-red-500/10'
              )}
              title={confirmingDelete ? 'Click again to confirm deletion' : 'Delete note'}
              aria-label={confirmingDelete ? 'Confirm delete note' : 'Delete note'}
            >
              {confirmingDelete ? <Check className="w-4 h-4" /> : <Trash2 className="w-4 h-4" />}
            </button>
          )}
        </div>
      </footer>
    </motion.article>
  )
}
