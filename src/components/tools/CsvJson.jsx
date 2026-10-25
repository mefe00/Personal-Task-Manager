import { useRef, useState } from 'react'
import { Braces, FileUp, Copy, Download, ArrowRight } from 'lucide-react'
import toast from 'react-hot-toast'
import { csvToJson, jsonToCsv, downloadText } from '../../lib/convert'
import { cn } from '../../lib/utils'
import ToolCard from './ToolCard'
import { FIELD, PRIMARY, SECONDARY } from './styles'

const AREA =
  'w-full p-4 rounded-2xl bg-well border border-line text-[13px] font-mono leading-relaxed text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/50 resize-y'

/**
 * CsvJson - Spreadsheet exports (comma, semicolon or tab separated, quoted
 * fields) to JSON and back. Handy for BOMs, lab data and API fixtures.
 */
export default function CsvJson() {
  const [source, setSource] = useState('')
  const [result, setResult] = useState(null) // { text, ext }
  const [error, setError] = useState('')
  const [delimiter, setDelimiter] = useState(',')
  const input = useRef(null)

  const run = (convert, ext) => {
    try {
      setResult({ text: convert(), ext })
      setError('')
    } catch (err) {
      setResult(null)
      setError(err instanceof SyntaxError ? `Not valid JSON: ${err.message}` : err.message)
    }
  }

  const open = async (file) => {
    if (!file) return
    setSource(await file.text())
    setResult(null)
    setError('')
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result.text)
      toast.success('Copied')
    } catch {
      toast.error('Could not copy')
    }
  }

  return (
    <ToolCard
      icon={Braces}
      tint="bg-[#5e5ce6]/15 text-[#5e5ce6]"
      title="CSV and JSON"
      subtitle="Comma, semicolon or tab separated tables to JSON, and back."
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <label htmlFor="csv-json-source" className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Paste CSV or JSON
        </label>
        <button onClick={() => input.current?.click()} className={cn(SECONDARY, 'h-8 px-3 text-xs')}>
          <FileUp className="w-3.5 h-3.5" />
          Open file
        </button>
        <input ref={input} type="file" accept=".csv,.tsv,.json,.txt,text/csv,application/json" hidden onChange={(e) => (open(e.target.files[0]), (e.target.value = ''))} />
      </div>
      <textarea
        id="csv-json-source"
        value={source}
        onChange={(e) => setSource(e.target.value)}
        rows={7}
        placeholder={'part;value;package\nR1;10k;0603'}
        className={AREA}
      />

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button onClick={() => run(() => csvToJson(source), 'json')} disabled={!source.trim()} className={PRIMARY}>
          CSV <ArrowRight className="w-4 h-4" /> JSON
        </button>
        <button onClick={() => run(() => jsonToCsv(source, delimiter), 'csv')} disabled={!source.trim()} className={PRIMARY}>
          JSON <ArrowRight className="w-4 h-4" /> CSV
        </button>
        <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          CSV separator
          <select value={delimiter} onChange={(e) => setDelimiter(e.target.value)} className={cn(FIELD, 'h-9')}>
            <option value=",">Comma</option>
            <option value=";">Semicolon</option>
            <option value={'\t'}>Tab</option>
          </select>
        </label>
      </div>

      {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}

      {result && (
        <>
          <textarea value={result.text} readOnly rows={9} aria-label="Converted result" className={cn(AREA, 'mt-4')} />
          <div className="mt-3 flex gap-2">
            <button onClick={copy} className={SECONDARY}>
              <Copy className="w-4 h-4" />
              Copy
            </button>
            <button
              onClick={() => downloadText(result.text, `converted.${result.ext}`, result.ext === 'json' ? 'application/json' : 'text/csv')}
              className={SECONDARY}
            >
              <Download className="w-4 h-4" />
              converted.{result.ext}
            </button>
          </div>
        </>
      )}
    </ToolCard>
  )
}
