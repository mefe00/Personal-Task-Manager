import { useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  X,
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
  FileDown,
  Download,
} from 'lucide-react'
import toast from 'react-hot-toast'
import {
  NOTE_KINDS,
  safeUrl,
  contentToHtml,
  stripHtmlToText,
  getNoteUpdatedAt,
  exportNoteAsMarkdown,
  exportNoteAsPdf,
} from '../../lib/notes'
import { cn } from '../../lib/utils'

const KIND_ICON = {
  note: StickyNote,
  text: Quote,
  code: Code2,
  link: Link2,
  image: ImageIcon,
  report: FileText,
}

const formatFullDate = (iso) =>
  iso
    ? new Date(iso).toLocaleString('tr-TR', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : ''

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/**
 * NoteReaderModal - Centered, focus-oriented reading modal over a blurred
 * backdrop for reading the full content of any note and exporting it to
 * PDF or Markdown (.md).
 */
export default function NoteReaderModal({ note, onClose, onEdit, onTag }) {
  useEffect(() => {
    if (!note) return
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [note, onClose])

  if (!note) return null

  const Icon = KIND_ICON[note.kind] || StickyNote
  const source = safeUrl(note.source_url)
  const image = note.kind === 'image' && safeUrl(note.content.split('\n')[0].trim())
  const rawBody = image ? note.content.split('\n').slice(1).join('\n').trim() : note.content
  const updatedAt = getNoteUpdatedAt(note)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(stripHtmlToText(note.content))
      toast.success('Not kopyalandı')
    } catch {
      toast.error('Kopyalanamadı')
    }
  }

  return (
    <AnimatePresence>
      {note && (
        <>
          {/* Blurred backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-md"
          />

          {/* Centered Reader Panel */}
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 24, filter: 'blur(8px)' }}
            animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, scale: 0.96, y: 16, filter: 'blur(6px)' }}
            transition={{ type: 'spring', stiffness: 360, damping: 32 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 pointer-events-none"
          >
            <article
              role="dialog"
              aria-modal="true"
              aria-label={note.title || NOTE_KINDS[note.kind] || 'Not'}
              className="w-full max-w-3xl max-h-[86dvh] flex flex-col pointer-events-auto panel rounded-3xl overflow-hidden shadow-2xl"
            >
              {/* Header */}
              <header className="flex items-start justify-between gap-4 px-6 pt-6 pb-4 border-b border-line shrink-0">
                <div className="flex items-start gap-3.5 min-w-0">
                  <span
                    className={cn(
                      'grid place-items-center w-10 h-10 shrink-0 rounded-2xl',
                      note.kind === 'report'
                        ? 'bg-gradient-to-br from-[#0a84ff] to-[#bf5af2] text-white'
                        : 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                    )}
                  >
                    <Icon className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white break-words leading-snug">
                      {note.title || NOTE_KINDS[note.kind] || 'Not'}
                    </h2>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-medium',
                          note.project_id
                            ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                            : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        )}
                      >
                        {note.project_id ? (
                          <FolderKanban className="w-3 h-3 shrink-0" />
                        ) : (
                          <Sparkles className="w-3 h-3 shrink-0" />
                        )}
                        {note.project_id ? note.projects?.name || 'Project' : 'General'}
                      </span>
                      <span>•</span>
                      <span>{NOTE_KINDS[note.kind] || 'Note'}</span>
                      {updatedAt && (
                        <>
                          <span>•</span>
                          <time dateTime={updatedAt}>{formatFullDate(updatedAt)}</time>
                        </>
                      )}
                      {source && (
                        <>
                          <span>•</span>
                          <a
                            href={source}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            <ExternalLink className="w-3 h-3" />
                            {hostOf(source)}
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Kapat"
                  className="p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-ink/5 transition-colors shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </header>

              {/* Scrollable Note Content */}
              <div className="flex-1 overflow-y-auto px-6 sm:px-8 py-6 space-y-5">
                {image && (
                  <a href={image} target="_blank" rel="noopener noreferrer" className="block">
                    <img
                      src={image}
                      alt={note.title || 'Clipped image'}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[26rem] object-contain rounded-2xl bg-well"
                    />
                  </a>
                )}

                {rawBody &&
                  (note.kind === 'code' ? (
                    <pre className="p-4 rounded-2xl bg-[#1c1c1e] text-[#e5e5ea] text-[13px] leading-relaxed font-mono overflow-x-auto whitespace-pre-wrap break-words">
                      <code>{stripHtmlToText(rawBody)}</code>
                    </pre>
                  ) : (
                    <div
                      className="rich-text-editor text-[15px] sm:text-base leading-relaxed text-slate-800 dark:text-slate-100 break-words space-y-3"
                      dangerouslySetInnerHTML={{ __html: contentToHtml(rawBody) }}
                    />
                  ))}

                {note.tags?.length > 0 && (
                  <div className="pt-4 border-t border-line flex flex-wrap gap-1.5">
                    {note.tags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          onTag?.(tag)
                          onClose?.()
                        }}
                        className="px-2.5 py-1 rounded-full text-xs font-medium bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 transition-colors"
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Footer Actions: Export PDF / Markdown, Copy, Edit */}
              <footer className="flex flex-wrap items-center justify-between gap-2 px-6 py-4 border-t border-line bg-well/60 shrink-0">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => exportNoteAsPdf(note)}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-ink/[0.06] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10 transition-colors"
                    title="PDF olarak dışa aktar"
                  >
                    <FileDown className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    PDF İndir
                  </button>
                  <button
                    type="button"
                    onClick={() => exportNoteAsMarkdown(note)}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-ink/[0.06] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10 transition-colors"
                    title="Markdown (.md) olarak dışa aktar"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    Markdown (.md)
                  </button>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-ink/[0.06] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10 transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Kopyala
                  </button>
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  {onEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = note
                        onClose?.()
                        onEdit(target)
                      }}
                      className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Düzenle
                    </button>
                  )}
                </div>
              </footer>
            </article>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}
