import { useEffect, useRef, useState } from 'react'
import {
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Quote,
  Eraser,
  Type,
} from 'lucide-react'
import { contentToHtml, sanitizeNoteHtml, stripHtmlToText } from '../../lib/notes'
import { cn } from '../../lib/utils'

const FONT_FAMILIES = [
  { label: 'Sistem (SF / Inter)', value: "-apple-system, BlinkMacSystemFont, 'Inter', sans-serif" },
  { label: 'Klasik Serif (Georgia)', value: 'Georgia, Cambria, "Times New Roman", serif' },
  { label: 'Modern Sans (Arial)', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Kod / Mono', value: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' },
]

const FONT_SIZES = [
  { label: 'Küçük (13px)', sizeCmd: '2', px: '13px' },
  { label: 'Normal (15px)', sizeCmd: '3', px: '15px' },
  { label: 'Orta (18px)', sizeCmd: '4', px: '18px' },
  { label: 'Büyük (22px)', sizeCmd: '5', px: '22px' },
  { label: 'Başlık (26px)', sizeCmd: '6', px: '26px' },
]

/**
 * NoteRichEditor - Spacious, Word-like rich text editor for notes.
 * Supports text selection formatting for Bold, Italic, Underline,
 * Font Family, Font Size, Lists, Blockquote and Clear Formatting.
 */
export default function NoteRichEditor({ value = '', onChange, autoFocus = false, placeholder = 'Notunuzu buraya yazın...' }) {
  const editorRef = useRef(null)
  const savedRangeRef = useRef(null)
  const internalHtmlRef = useRef('')
  const [fontFamily, setFontFamily] = useState(FONT_FAMILIES[0].value)
  const [fontSize, setFontSize] = useState('3')
  const [charCount, setCharCount] = useState(() => stripHtmlToText(value).length)

  // Initialize or sync external value changes
  useEffect(() => {
    const el = editorRef.current
    if (!el) return
    const nextHtml = contentToHtml(value)
    if (value !== internalHtmlRef.current && el.innerHTML !== nextHtml) {
      el.innerHTML = nextHtml
      internalHtmlRef.current = value
      setCharCount(stripHtmlToText(nextHtml).length)
    }
  }, [value])

  useEffect(() => {
    if (!autoFocus) return
    const t = setTimeout(() => {
      editorRef.current?.focus()
    }, 80)
    return () => clearTimeout(t)
  }, [autoFocus])

  const saveSelection = () => {
    const sel = window.getSelection()
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange()
    }
  }

  const restoreSelection = () => {
    const el = editorRef.current
    if (!el) return
    el.focus()
    if (savedRangeRef.current) {
      const sel = window.getSelection()
      sel?.removeAllRanges()
      sel?.addRange(savedRangeRef.current)
    }
  }

  const emitChange = () => {
    const el = editorRef.current
    if (!el) return
    const plain = (el.textContent || '').trim()
    const cleaned = plain ? sanitizeNoteHtml(el.innerHTML) : ''
    internalHtmlRef.current = cleaned
    setCharCount(plain.length)
    onChange?.(cleaned)
  }

  const exec = (command, arg = null) => {
    restoreSelection()
    document.execCommand('styleWithCSS', false, true)
    document.execCommand(command, false, arg)
    saveSelection()
    emitChange()
  }

  const handleFontFamilyChange = (e) => {
    const nextFont = e.target.value
    setFontFamily(nextFont)
    exec('fontName', nextFont)
  }

  const handleFontSizeChange = (e) => {
    const nextSizeCmd = e.target.value
    setFontSize(nextSizeCmd)
    restoreSelection()
    document.execCommand('styleWithCSS', false, false)
    document.execCommand('fontSize', false, nextSizeCmd)
    // Convert any generated <font size="..."> elements immediately to clean <span style="font-size: ...">
    const el = editorRef.current
    if (el) {
      const targetPx = FONT_SIZES.find((s) => s.sizeCmd === nextSizeCmd)?.px || '15px'
      el.querySelectorAll(`font[size="${nextSizeCmd}"]`).forEach((fontNode) => {
        const span = document.createElement('span')
        span.style.fontSize = targetPx
        if (fontNode.getAttribute('face')) {
          span.style.fontFamily = fontNode.getAttribute('face')
        }
        while (fontNode.firstChild) span.appendChild(fontNode.firstChild)
        fontNode.replaceWith(span)
      })
    }
    saveSelection()
    emitChange()
  }

  const btnClass =
    'p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-ink/10 hover:text-slate-900 dark:hover:text-white transition-colors'

  return (
    <div className="rounded-2xl bg-field border border-line overflow-hidden focus-within:ring-2 focus-within:ring-blue-500/50 transition-all">
      {/* Formatting Toolbar */}
      <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-line bg-well/60">
        {/* Font Family */}
        <div className="flex items-center gap-1">
          <Type className="w-3.5 h-3.5 text-slate-400 ml-1 shrink-0" />
          <select
            value={fontFamily}
            onMouseDown={saveSelection}
            onChange={handleFontFamilyChange}
            aria-label="Yazı tipi"
            title="Yazı tipi"
            className="h-8 px-2 rounded-lg bg-field border border-line text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none"
          >
            {FONT_FAMILIES.map((f) => (
              <option key={f.label} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </div>

        {/* Font Size */}
        <select
          value={fontSize}
          onMouseDown={saveSelection}
          onChange={handleFontSizeChange}
          aria-label="Yazı boyutu"
          title="Yazı boyutu"
          className="h-8 px-2 rounded-lg bg-field border border-line text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none"
        >
          {FONT_SIZES.map((s) => (
            <option key={s.sizeCmd} value={s.sizeCmd}>
              {s.label}
            </option>
          ))}
        </select>

        <span className="w-px h-5 bg-line mx-0.5" />

        {/* Bold / Italic / Underline */}
        <button
          type="button"
          title="Kalın (Ctrl+B)"
          aria-label="Kalın"
          onMouseDown={(e) => {
            e.preventDefault()
            saveSelection()
          }}
          onClick={() => exec('bold')}
          className={btnClass}
        >
          <Bold className="w-4 h-4" />
        </button>

        <button
          type="button"
          title="İtalik (Ctrl+I)"
          aria-label="İtalik"
          onMouseDown={(e) => {
            e.preventDefault()
            saveSelection()
          }}
          onClick={() => exec('italic')}
          className={btnClass}
        >
          <Italic className="w-4 h-4" />
        </button>

        <button
          type="button"
          title="Altı Çizili (Ctrl+U)"
          aria-label="Altı Çizili"
          onMouseDown={(e) => {
            e.preventDefault()
            saveSelection()
          }}
          onClick={() => exec('underline')}
          className={btnClass}
        >
          <Underline className="w-4 h-4" />
        </button>

        <span className="w-px h-5 bg-line mx-0.5" />

        {/* Lists & Quote */}
        <button
          type="button"
          title="Madde İşaretli Liste"
          aria-label="Madde İşaretli Liste"
          onMouseDown={(e) => {
            e.preventDefault()
            saveSelection()
          }}
          onClick={() => exec('insertUnorderedList')}
          className={btnClass}
        >
          <List className="w-4 h-4" />
        </button>

        <button
          type="button"
          title="Numaralı Liste"
          aria-label="Numaralı Liste"
          onMouseDown={(e) => {
            e.preventDefault()
            saveSelection()
          }}
          onClick={() => exec('insertOrderedList')}
          className={btnClass}
        >
          <ListOrdered className="w-4 h-4" />
        </button>

        <button
          type="button"
          title="Alıntı Bloğu"
          aria-label="Alıntı Bloğu"
          onMouseDown={(e) => {
            e.preventDefault()
            saveSelection()
          }}
          onClick={() => exec('formatBlock', 'blockquote')}
          className={btnClass}
        >
          <Quote className="w-4 h-4" />
        </button>

        <button
          type="button"
          title="Biçimlendirmeyi Temizle"
          aria-label="Biçimlendirmeyi Temizle"
          onMouseDown={(e) => {
            e.preventDefault()
            saveSelection()
          }}
          onClick={() => exec('removeFormat')}
          className={cn(btnClass, 'ml-auto')}
        >
          <Eraser className="w-4 h-4" />
        </button>
      </div>

      {/* Spacious Editable Content Area */}
      <div className="relative">
        {charCount === 0 && (
          <span className="pointer-events-none select-none absolute top-4 left-4 text-sm text-slate-400">
            {placeholder}
          </span>
        )}
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={emitChange}
          onKeyUp={saveSelection}
          onMouseUp={saveSelection}
          onBlur={() => {
            saveSelection()
            emitChange()
          }}
          role="textbox"
          aria-multiline="true"
          aria-label="Not içeriği"
          className="rich-text-editor min-h-[280px] sm:min-h-[340px] max-h-[52dvh] overflow-y-auto px-4 py-3.5 text-[15px] leading-relaxed text-slate-900 dark:text-white focus:outline-none"
        />
      </div>

      {/* Footer status bar */}
      <div className="flex items-center justify-between px-4 py-1.5 border-t border-line bg-well/40 text-[11px] text-slate-400 dark:text-slate-500">
        <span>Metni seçerek yazı tipi, boyut, kalın veya italik biçimlendirme uygulayabilirsiniz</span>
        <span>{charCount} karakter</span>
      </div>
    </div>
  )
}
