import { useState } from 'react'
import ImageConverter from '../components/tools/ImageConverter'
import PdfToMarkdown from '../components/tools/PdfToMarkdown'
import CsvJson from '../components/tools/CsvJson'
import NoteEditor from '../components/notes/NoteEditor'

/**
 * Tools - Free converters that run in the browser, so files do not go
 * through ad-filled conversion sites: images in bulk, PDF to Markdown and
 * CSV/JSON. Text results can be saved straight to the notebook.
 * Route: /tools
 */
export default function Tools() {
  const [saving, setSaving] = useState(null)

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-3xl sm:text-[2.5rem] leading-tight text-slate-900 dark:text-white mb-2">Tools</h1>
        <p className="text-slate-600 dark:text-slate-400">
          Free converters that run on this device. Your files are not uploaded anywhere, except in AI mode.
        </p>
      </div>

      <div className="grid gap-6">
        <ImageConverter />
        <PdfToMarkdown onSave={setSaving} />
        <CsvJson />
      </div>

      <NoteEditor note={saving} onClose={() => setSaving(null)} />
    </div>
  )
}
