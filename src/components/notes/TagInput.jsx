import { useState } from 'react'
import { X } from 'lucide-react'
import { normalizeTags } from '../../lib/notes'

/**
 * TagInput - Tag chips plus a text field. Enter or comma adds a tag,
 * Backspace on an empty field removes the last one; earlier tags are offered
 * as suggestions.
 */
export default function TagInput({ id, value, onChange, suggestions = [] }) {
  const [draft, setDraft] = useState('')

  const add = (raw) => {
    onChange(normalizeTags([...value, ...raw.split(',')]))
    setDraft('')
  }

  const handleKeyDown = (e) => {
    if ((e.key === 'Enter' || e.key === ',') && draft.trim()) {
      e.preventDefault()
      add(draft)
    } else if (e.key === 'Backspace' && !draft && value.length) {
      onChange(value.slice(0, -1))
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 rounded-xl bg-field border border-line focus-within:ring-2 focus-within:ring-blue-500/50 transition-all">
      {value.map((tag) => (
        <span
          key={tag}
          className="flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-300 text-xs font-medium"
        >
          #{tag}
          <button
            type="button"
            onClick={() => onChange(value.filter((t) => t !== tag))}
            aria-label={`Remove tag ${tag}`}
            className="p-0.5 rounded-full hover:bg-blue-500/20"
          >
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}
      <input
        id={id}
        list={`${id}-suggestions`}
        autoComplete="off" // only the user's own tags, not the browser's form history

        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => draft.trim() && add(draft)}
        placeholder={value.length ? 'Add another' : 'Add tags, e.g. mcu, datasheet'}
        className="flex-1 min-w-[8rem] py-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none"
      />
      <datalist id={`${id}-suggestions`}>
        {suggestions
          .filter((s) => !value.includes(s))
          .map((s) => (
            <option key={s} value={s} />
          ))}
      </datalist>
    </div>
  )
}
