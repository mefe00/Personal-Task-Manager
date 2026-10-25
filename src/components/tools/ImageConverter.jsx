import { useRef, useState } from 'react'
import { ImagePlus, Download, Loader2, Trash2, CheckCircle2, AlertTriangle, Images } from 'lucide-react'
import toast from 'react-hot-toast'
import { convertImage, zipFiles, downloadBlob, formatBytes, IMAGE_TYPES } from '../../lib/convert'
import { cn } from '../../lib/utils'
import ToolCard from './ToolCard'
import { FIELD, SECONDARY, PRIMARY } from './styles'

const isImage = (file) => file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name)
let nextId = 0

/**
 * ImageConverter - Any mix of PNG, JPEG, WebP, GIF, BMP (and AVIF where the
 * browser reads it) to one format, with quality and an optional size limit.
 * Each file downloads on its own, or all of them as one ZIP.
 */
export default function ImageConverter() {
  const [items, setItems] = useState([]) // { id, file, status, result?, error? }
  const [type, setType] = useState('image/webp')
  const [quality, setQuality] = useState(0.85)
  const [maxSize, setMaxSize] = useState('')
  const [running, setRunning] = useState(false)
  const [dragging, setDragging] = useState(false)
  const input = useRef(null)

  const update = (id, changes) => setItems((list) => list.map((item) => (item.id === id ? { ...item, ...changes } : item)))

  const add = (files) => {
    const images = [...files].filter(isImage)
    if (images.length < files.length) toast.error('Only image files can be converted here')
    setItems((list) => [...list, ...images.map((file) => ({ id: ++nextId, file, status: 'ready' }))])
  }

  const convertAll = async () => {
    setRunning(true)
    for (const item of items) {
      update(item.id, { status: 'working', error: null })
      try {
        const result = await convertImage(item.file, { type, quality, maxSize: Number(maxSize) || 0 })
        update(item.id, { status: 'done', result })
      } catch (err) {
        update(item.id, { status: 'error', error: err?.message || 'This image could not be read' })
      }
    }
    setRunning(false)
  }

  const done = items.filter((item) => item.status === 'done')
  const before = done.reduce((sum, item) => sum + item.file.size, 0)
  const after = done.reduce((sum, item) => sum + item.result.blob.size, 0)

  const downloadAll = async () => {
    const zip = await zipFiles(done.map((item) => ({ name: item.result.name, blob: item.result.blob })))
    downloadBlob(zip, `images-${IMAGE_TYPES[type]}.zip`)
  }

  return (
    <ToolCard
      icon={Images}
      tint="bg-[#30d158]/15 text-[#30d158]"
      title="Image converter"
      subtitle="PNG, JPEG and WebP in any mix to one format, in bulk. Runs on this device."
    >
      <div
        role="button"
        tabIndex={0}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          add(e.dataTransfer.files)
        }}
        className={cn(
          'flex flex-col items-center justify-center gap-2 py-8 rounded-2xl border-2 border-dashed cursor-pointer transition-colors',
          dragging ? 'border-blue-500 bg-blue-500/5' : 'border-line hover:bg-ink/[0.03]'
        )}
      >
        <ImagePlus className="w-7 h-7 text-slate-400" />
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Drop images here or <span className="font-semibold text-blue-600 dark:text-blue-400">choose files</span>
        </p>
        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => (add(e.target.files), (e.target.value = ''))} />
      </div>

      <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Convert to
          <select value={type} onChange={(e) => setType(e.target.value)} className={cn(FIELD, 'mt-1 w-full')}>
            <option value="image/webp">WebP</option>
            <option value="image/png">PNG</option>
            <option value="image/jpeg">JPEG</option>
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Quality {type === 'image/png' ? '(lossless)' : `${Math.round(quality * 100)}%`}
          <input
            type="range"
            min="0.4"
            max="1"
            step="0.05"
            value={quality}
            disabled={type === 'image/png'}
            onChange={(e) => setQuality(Number(e.target.value))}
            className="mt-3 w-full accent-blue-600 disabled:opacity-40"
          />
        </label>
        <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Longest side (px)
          <input
            type="number"
            min="16"
            max="20000"
            value={maxSize}
            onChange={(e) => setMaxSize(e.target.value)}
            placeholder="Keep original"
            className={cn(FIELD, 'mt-1 w-full')}
          />
        </label>
      </div>

      {items.length > 0 && (
        <>
          <ul className="mt-4 max-h-72 overflow-y-auto divide-y divide-line rounded-2xl bg-well">
            {items.map((item) => (
              <li key={item.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                {item.status === 'working' ? (
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin text-blue-500" />
                ) : item.status === 'done' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-[#30d158]" />
                ) : item.status === 'error' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-[#ff9f0a]" />
                ) : (
                  <span className="w-4 h-4 shrink-0 rounded-full border-2 border-line" />
                )}
                <span className="flex-1 min-w-0 truncate text-slate-800 dark:text-slate-100" title={item.file.name}>
                  {item.status === 'done' ? item.result.name : item.file.name}
                </span>
                <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
                  {item.status === 'done'
                    ? `${formatBytes(item.file.size)} → ${formatBytes(item.result.blob.size)}`
                    : item.status === 'error'
                      ? item.error
                      : formatBytes(item.file.size)}
                </span>
                {item.status === 'done' && (
                  <button
                    onClick={() => downloadBlob(item.result.blob, item.result.name)}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-ink/5"
                    aria-label={`Download ${item.result.name}`}
                  >
                    <Download className="w-4 h-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button onClick={convertAll} disabled={running} className={PRIMARY}>
              {running && <Loader2 className="w-4 h-4 animate-spin" />}
              Convert {items.length} {items.length === 1 ? 'image' : 'images'}
            </button>
            {done.length > 0 && (
              <button onClick={downloadAll} disabled={running} className={SECONDARY}>
                <Download className="w-4 h-4" />
                Download all (.zip)
              </button>
            )}
            <button onClick={() => setItems([])} disabled={running} className={SECONDARY}>
              <Trash2 className="w-4 h-4" />
              Clear
            </button>
            {done.length > 0 && (
              <span className="ml-auto text-xs text-slate-500 dark:text-slate-400">
                {done.length} converted · {formatBytes(before)} → {formatBytes(after)}
              </span>
            )}
          </div>
        </>
      )}
    </ToolCard>
  )
}
