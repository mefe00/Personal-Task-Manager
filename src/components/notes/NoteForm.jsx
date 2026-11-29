import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabaseClient'
import { useAuth } from '../../contexts/AuthContext'
import { useProjects } from '../../hooks/useProjects'
import { NOTE_KINDS, saveNote, safeUrl, stripHtmlToText } from '../../lib/notes'
import { cn } from '../../lib/utils'
import TagInput from './TagInput'
import NoteRichEditor from './NoteRichEditor'

const FIELD =
  'w-full px-4 py-3 rounded-xl bg-field border border-line text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all'
const LABEL = 'block mb-1 text-sm font-medium text-slate-700 dark:text-slate-300'

// Every tag used so far, most used first.
function useTagSuggestions() {
  const { user } = useAuth()
  const [tags, setTags] = useState([])
  useEffect(() => {
    if (!user) return
    supabase
      .from('project_notes')
      .select('tags')
      .eq('user_id', user.id)
      .then(({ data }) => {
        const counts = {}
        ;(data || []).forEach((row) => (row.tags || []).forEach((t) => (counts[t] = (counts[t] || 0) + 1)))
        setTags(Object.keys(counts).sort((a, b) => counts[b] - counts[a]))
      })
  }, [user])
  return tags
}

/**
 * NoteForm - Fields of one notebook entry: kind, title, content (with rich
 * formatting toolbar), source, project and tags. Shared by the note editor,
 * the clip window, Tools and the Assistant.
 */
export default function NoteForm({ initial, onSaved, onCancel, submitLabel = 'Save', autoFocus = 'content' }) {
  const { user } = useAuth()
  const { projects } = useProjects()
  const suggestions = useTagSuggestions()
  const [fields, setFields] = useState(() => ({
    kind: 'note',
    title: '',
    content: '',
    source_url: '',
    project_id: '',
    tags: [],
    ...initial,
  }))
  const [saving, setSaving] = useState(false)

  const set = (key) => (e) => setFields((f) => ({ ...f, [key]: e.target.value }))
  const image = fields.kind === 'image' && safeUrl(fields.content.split('\n')[0].trim())
  const usesRichEditor = fields.kind !== 'code' && fields.kind !== 'image'

  const submit = async (e) => {
    e.preventDefault()
    const hasBody = stripHtmlToText(fields.content).trim().length > 0 || fields.content.trim().length > 0
    if (!hasBody && !fields.title.trim() && !fields.source_url.trim()) {
      toast.error('Add some content first')
      return
    }
    if (fields.source_url.trim() && !safeUrl(fields.source_url.trim())) {
      toast.error('The source must be an http(s) address')
      return
    }
    setSaving(true)
    const { data, error } = await saveNote({ ...fields, userId: user.id })
    setSaving(false)
    if (error) {
      toast.error(`Could not save: ${error.message}`)
      return
    }
    onSaved?.(data)
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {image && (
        <img
          src={image}
          alt=""
          referrerPolicy="no-referrer"
          className="w-full max-h-56 object-contain rounded-xl bg-well"
        />
      )}

      <div className="grid grid-cols-[1fr_auto] gap-3">
        <div>
          <label htmlFor="note-title" className={LABEL}>
            Title
          </label>
          <input
            id="note-title"
            value={fields.title}
            onChange={set('title')}
            maxLength={300}
            placeholder="Optional"
            autoFocus={autoFocus === 'title'}
            className={FIELD}
          />
        </div>
        <div>
          <label htmlFor="note-kind" className={LABEL}>
            Type
          </label>
          <select id="note-kind" value={fields.kind} onChange={set('kind')} className={FIELD}>
            {Object.entries(NOTE_KINDS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="note-content" className={LABEL}>
          {fields.kind === 'image' ? 'Image address' : 'Content'}
        </label>
        {usesRichEditor ? (
          <NoteRichEditor
            value={fields.content}
            onChange={(html) => setFields((f) => ({ ...f, content: html }))}
            autoFocus={autoFocus === 'content'}
          />
        ) : (
          <textarea
            id="note-content"
            value={fields.content}
            onChange={set('content')}
            rows={fields.kind === 'image' ? 3 : 14}
            autoFocus={autoFocus === 'content'}
            spellCheck={fields.kind !== 'code'}
            className={cn(FIELD, 'resize-y', fields.kind === 'code' && 'font-mono text-[13px] min-h-[280px]')}
          />
        )}
      </div>

      <div>
        <label htmlFor="note-source" className={LABEL}>
          Source
        </label>
        <input
          id="note-source"
          type="url"
          value={fields.source_url}
          onChange={set('source_url')}
          placeholder="https://"
          className={FIELD}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="note-project" className={LABEL}>
            Project
          </label>
          <select id="note-project" value={fields.project_id || ''} onChange={set('project_id')} className={FIELD}>
            <option value="">No project (General)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="note-tags" className={LABEL}>
            Tags
          </label>
          <TagInput
            id="note-tags"
            value={fields.tags}
            onChange={(tags) => setFields((f) => ({ ...f, tags }))}
            suggestions={suggestions}
          />
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-1">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="h-11 px-5 rounded-full bg-ink/[0.06] text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-ink/10"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={saving}
          className="flex items-center gap-2 h-11 px-6 rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-60"
        >
          {saving && <Loader2 className="w-4 h-4 animate-spin" />}
          {submitLabel}
        </button>
      </div>
    </form>
  )
}
