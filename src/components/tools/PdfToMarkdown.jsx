import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileText, FileUp, Loader2, Copy, Download, BookmarkPlus } from 'lucide-react'
import toast from 'react-hot-toast'
import { usePreferences } from '../../contexts/PreferencesContext'
import { providerFor, modelFor, geminiFetch, geminiModels, describeError } from '../../lib/assistant'
import { pdfToMarkdown, fileToBase64, downloadText, formatBytes } from '../../lib/convert'
import { cn } from '../../lib/utils'
import ToolCard from './ToolCard'
import { PRIMARY, SECONDARY } from './styles'

const AI_LIMIT = 18 * 1024 * 1024 // inline request limit, with room for the prompt
const AI_PROMPT =
  'Convert this PDF to clean Markdown. Keep the reading order, headings, lists, tables (as Markdown tables), code blocks and formulas. Drop page headers, footers and page numbers. Output only the Markdown.'

async function pdfWithGemini({ preferences, file, signal }) {
  const res = await geminiFetch({
    apiKey: preferences.ai_api_key,
    models: geminiModels(modelFor(preferences)),
    action: 'generateContent',
    signal,
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'application/pdf', data: await fileToBase64(file) } }, { text: AI_PROMPT }] }],
    }),
  })
  const data = await res.json()
  return (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').replace(/^```(?:markdown)?\n([\s\S]*?)\n```\s*$/, '$1')
}

/**
 * PdfToMarkdown - Local mode reads the PDF's text layer with pdf.js (private,
 * instant). AI mode sends the file to Gemini with the user's key, which also
 * handles tables, multi-column layouts and scanned pages.
 */
export default function PdfToMarkdown({ onSave }) {
  const { preferences } = usePreferences()
  const [file, setFile] = useState(null)
  const [mode, setMode] = useState('local')
  const [status, setStatus] = useState('idle') // idle | working | done | error
  const [progress, setProgress] = useState(0)
  const [markdown, setMarkdown] = useState('')
  const [message, setMessage] = useState('')
  const input = useRef(null)
  const canUseAi = Boolean(preferences?.ai_api_key) && providerFor(preferences.ai_api_key) === 'gemini'

  const pick = (f) => {
    if (!f) return
    if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) {
      toast.error('Choose a PDF file')
      return
    }
    setFile(f)
    setMarkdown('')
    setMessage('')
    setStatus('idle')
  }

  const convert = async () => {
    setStatus('working')
    setProgress(0)
    setMessage('')
    try {
      let text
      if (mode === 'ai') {
        if (file.size > AI_LIMIT) throw new Error('AI mode takes PDFs up to 18 MB. Use local mode for this one.')
        text = await pdfWithGemini({ preferences, file })
      } else {
        const result = await pdfToMarkdown(file, setProgress)
        text = result.markdown
        if (!text.trim()) setMessage('This PDF has no text layer (probably a scan). AI mode can read it.')
      }
      setMarkdown(text)
      setStatus('done')
    } catch (err) {
      setMessage(err?.status ? describeError(err) : err?.message || 'The PDF could not be read')
      setStatus('error')
    }
  }

  const baseName = file?.name.replace(/\.pdf$/i, '') || 'document'

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(markdown)
      toast.success('Copied')
    } catch {
      toast.error('Could not copy')
    }
  }

  return (
    <ToolCard
      icon={FileText}
      tint="bg-[#ff375f]/15 text-[#ff375f]"
      title="PDF to Markdown"
      subtitle="Papers, datasheets and manuals as editable Markdown."
    >
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => input.current?.click()} className={SECONDARY}>
          <FileUp className="w-4 h-4" />
          {file ? 'Choose another PDF' : 'Choose a PDF'}
        </button>
        <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => (pick(e.target.files[0]), (e.target.value = ''))} />
        {file && (
          <span className="min-w-0 text-sm text-slate-600 dark:text-slate-300 truncate">
            {file.name} · {formatBytes(file.size)}
          </span>
        )}
      </div>

      <fieldset className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
        <legend className="sr-only">Conversion mode</legend>
        {[
          { value: 'local', title: 'Local', text: 'Private and instant. Best for text documents.' },
          { value: 'ai', title: 'AI (Gemini)', text: 'Tables, columns and scans. Sends the PDF to Google.' },
        ].map((option) => (
          <label
            key={option.value}
            className={cn(
              'flex gap-3 p-3 rounded-xl border cursor-pointer transition-colors',
              mode === option.value ? 'border-blue-500 bg-blue-500/5' : 'border-line hover:bg-ink/[0.03]',
              option.value === 'ai' && !canUseAi && 'opacity-50 cursor-not-allowed'
            )}
          >
            <input
              type="radio"
              name="pdf-mode"
              value={option.value}
              checked={mode === option.value}
              disabled={option.value === 'ai' && !canUseAi}
              onChange={() => setMode(option.value)}
              className="mt-1 accent-blue-600"
            />
            <span>
              <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">{option.title}</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">{option.text}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {!canUseAi && (
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          AI mode needs a Google AI Studio key in{' '}
          <Link to="/settings#assistant" className="text-blue-600 dark:text-blue-400 hover:underline">
            Settings
          </Link>
          .
        </p>
      )}

      <div className="mt-4 flex items-center gap-3">
        <button onClick={convert} disabled={!file || status === 'working'} className={PRIMARY}>
          {status === 'working' && <Loader2 className="w-4 h-4 animate-spin" />}
          Convert
        </button>
        {status === 'working' && mode === 'local' && (
          <span className="text-xs text-slate-500 dark:text-slate-400">Reading pages… {Math.round(progress * 100)}%</span>
        )}
        {status === 'working' && mode === 'ai' && <span className="text-xs text-slate-500 dark:text-slate-400">Gemini is reading the PDF…</span>}
      </div>

      {message && (
        <p className={cn('mt-3 text-sm', status === 'error' ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400')}>
          {message}
        </p>
      )}

      {status === 'done' && markdown && (
        <>
          <textarea
            value={markdown}
            onChange={(e) => setMarkdown(e.target.value)}
            rows={14}
            aria-label="Markdown result"
            className="mt-4 w-full p-4 rounded-2xl bg-well border border-line text-[13px] font-mono leading-relaxed text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/50 resize-y"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={copy} className={SECONDARY}>
              <Copy className="w-4 h-4" />
              Copy
            </button>
            <button onClick={() => downloadText(markdown, `${baseName}.md`)} className={SECONDARY}>
              <Download className="w-4 h-4" />
              {baseName}.md
            </button>
            <button onClick={() => onSave({ kind: 'note', title: baseName, content: markdown })} className={cn(PRIMARY, 'ml-auto')}>
              <BookmarkPlus className="w-4 h-4" />
              Save to Notes
            </button>
          </div>
        </>
      )}
    </ToolCard>
  )
}
