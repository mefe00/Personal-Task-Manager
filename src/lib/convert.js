/**
 * Converters that run entirely in the browser (Tools page, Assistant
 * attachments): images between PNG/JPEG/WebP, PDF to Markdown, CSV and JSON,
 * plus a small ZIP writer for batch downloads. Nothing here touches the
 * network; scripts/check-converters.mjs exercises the pure parts.
 */

// --- Downloads ---------------------------------------------------------------

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const downloadText = (text, name, type = 'text/markdown') => downloadBlob(new Blob([text], { type }), name)

export const fileToBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

export const formatBytes = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`)

// --- Images ------------------------------------------------------------------

export const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

export const renameExtension = (name, ext) => `${name.replace(/\.[^.]+$/, '') || 'image'}.${ext}`

/**
 * Re-encode one image. maxSize (px, longest side) only ever shrinks. JPEG has
 * no transparency, so transparent areas become white instead of black.
 */
export async function convertImage(file, { type, quality = 0.9, maxSize = 0 }) {
  const bitmap = await createImageBitmap(file)
  const scale = maxSize > 0 ? Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height)) : 1
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (type === 'image/jpeg') {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
  }
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, quality))
  // Browsers that cannot write a format silently hand back PNG instead.
  if (!blob || blob.type !== type) throw new Error(`This browser cannot write ${IMAGE_TYPES[type].toUpperCase()}`)
  return { blob, name: renameExtension(file.name, IMAGE_TYPES[type]), width, height }
}

// --- ZIP (stored, no compression: images are compressed already) -----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(bytes) {
  let c = 0xffffffff
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Same name twice gets " (2)", " (3)" ... before the extension. */
export function uniqueNames(names) {
  const seen = new Map()
  return names.map((name) => {
    const count = (seen.get(name.toLowerCase()) || 0) + 1
    seen.set(name.toLowerCase(), count)
    return count === 1 ? name : name.replace(/(\.[^.]+)?$/, ` (${count})$1`)
  })
}

/** [{ name, blob }] -> one .zip Blob. ponytail: 32-bit sizes, fine below 4 GB. */
export async function zipFiles(files, now = new Date()) {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  const encoder = new TextEncoder()
  const local = []
  const central = []
  let offset = 0

  for (const [i, name] of uniqueNames(files.map((f) => f.name)).entries()) {
    const data = new Uint8Array(await files[i].blob.arrayBuffer())
    const nameBytes = encoder.encode(name)
    const crc = crc32(data)

    const head = new DataView(new ArrayBuffer(30))
    head.setUint32(0, 0x04034b50, true)
    head.setUint16(4, 20, true) // version needed
    head.setUint16(6, 0x0800, true) // UTF-8 file names
    head.setUint16(10, time, true)
    head.setUint16(12, date, true)
    head.setUint32(14, crc, true)
    head.setUint32(18, data.length, true)
    head.setUint32(22, data.length, true)
    head.setUint16(26, nameBytes.length, true)
    local.push(head, nameBytes, data)

    const entry = new DataView(new ArrayBuffer(46))
    entry.setUint32(0, 0x02014b50, true)
    entry.setUint16(4, 20, true) // version made by
    entry.setUint16(6, 20, true)
    entry.setUint16(8, 0x0800, true)
    entry.setUint16(12, time, true)
    entry.setUint16(14, date, true)
    entry.setUint32(16, crc, true)
    entry.setUint32(20, data.length, true)
    entry.setUint32(24, data.length, true)
    entry.setUint16(28, nameBytes.length, true)
    entry.setUint32(42, offset, true)
    central.push(entry, nameBytes)

    offset += 30 + nameBytes.length + data.length
  }

  const centralSize = central.reduce((sum, part) => sum + part.byteLength, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, centralSize, true)
  end.setUint32(16, offset, true)
  return new Blob([...local, ...central, end], { type: 'application/zip' })
}

// --- CSV and JSON ------------------------------------------------------------

/** Comma, semicolon (Excel in many locales) or tab: whichever the first line uses most. */
export function detectDelimiter(text) {
  const firstLine = text.slice(0, text.search(/\r?\n|$/))
  return [',', ';', '\t'].reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best), ',')
}

/** RFC 4180 parsing: quoted fields may hold delimiters, quotes ("") and line breaks. */
export function parseCsv(text, delimiter = detectDelimiter(text)) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"' && field === '') quoted = true
    else if (c === delimiter) {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.length > 1 || r[0] !== '')
}

/** First row is the header; every later row becomes an object. Values stay strings. */
export function csvToJson(text) {
  const [header, ...rows] = parseCsv(text.replace(/^\uFEFF/, ''))
  if (!header) throw new Error('The CSV is empty')
  return JSON.stringify(
    rows.map((r) => Object.fromEntries(header.map((key, i) => [key, r[i] ?? '']))),
    null,
    2
  )
}

const csvField = (value, delimiter) => {
  const text = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
  return /["\r\n]/.test(text) || text.includes(delimiter) ? `"${text.replace(/"/g, '""')}"` : text
}

/** An array of objects (or of arrays) -> CSV. Columns are every key seen, in order. */
export function jsonToCsv(text, delimiter = ',') {
  let data = JSON.parse(text)
  if (!Array.isArray(data)) data = [data]
  if (data.every(Array.isArray)) return data.map((r) => r.map((v) => csvField(v, delimiter)).join(delimiter)).join('\r\n')
  const columns = [...new Set(data.flatMap((r) => (r && typeof r === 'object' ? Object.keys(r) : [])))]
  if (!columns.length) throw new Error('Expected a list of objects, for example [{"name": "R1"}]')
  return [columns, ...data.map((r) => columns.map((c) => r?.[c]))]
    .map((r) => r.map((v) => csvField(v, delimiter)).join(delimiter))
    .join('\r\n')
}

// --- PDF to Markdown ---------------------------------------------------------

const BULLET = /^[•●▪◦‣∙·*-]\s+/
const NUMBERED = /^\(?\d{1,3}[.)]\s+/

/**
 * Text lines ({ text, size, y, page }, top to bottom) -> Markdown. The most
 * common font size is body text; larger lines become headings, bullets become
 * list items, and a vertical gap starts a new paragraph.
 * ponytail: layout heuristics only; tables and columns need AI mode.
 */
export function linesToMarkdown(lines) {
  const weight = {}
  lines.forEach((l) => (weight[l.size] = (weight[l.size] || 0) + l.text.length))
  const body = Number(Object.keys(weight).sort((a, b) => weight[b] - weight[a])[0]) || 10

  const out = []
  let paragraph = []
  let prev = null
  const flush = () => {
    if (paragraph.length) out.push(paragraph.join(' '))
    paragraph = []
  }

  for (const line of lines) {
    const text = line.text.replace(/\s+/g, ' ').trim()
    const gap = prev && prev.page === line.page ? prev.y - line.y : Infinity
    prev = line
    if (!text) {
      flush()
      continue
    }
    if (line.size >= body * 1.15 && text.length <= 120) {
      flush()
      const level = line.size >= body * 1.8 ? 1 : line.size >= body * 1.35 ? 2 : 3
      out.push(`${'#'.repeat(level)} ${text}`)
    } else if (BULLET.test(text) || NUMBERED.test(text)) {
      flush()
      paragraph.push(text.replace(BULLET, '- '))
    } else {
      if (gap > line.size * 1.8) flush()
      const last = paragraph.length - 1
      // "conver-" + "sion" -> "conversion"
      if (last >= 0 && /\p{L}-$/u.test(paragraph[last]) && /^\p{Ll}/u.test(text)) paragraph[last] = paragraph[last].slice(0, -1) + text
      else paragraph.push(text)
    }
  }
  flush()
  return out.join('\n\n').replace(/\n\n(?=- |\(?\d{1,3}[.)] )/g, '\n')
}

/** Extract the text layer of a PDF with pdf.js (lazy-loaded) and shape it as Markdown. */
export async function pdfToMarkdown(file, onProgress) {
  const [pdfjs, { default: workerUrl }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  // pdf.js 6: the loading task (not the document) is what gets destroyed.
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  const pdf = await task.promise
  const pages = pdf.numPages
  const lines = []
  try {
    for (let p = 1; p <= pages; p++) {
      const page = await pdf.getPage(p)
      const { items } = await page.getTextContent()
      let line = null
      for (const item of items) {
        if (typeof item.str !== 'string') continue
        const size = Math.round(Math.hypot(item.transform[2], item.transform[3]) * 10) / 10
        const y = item.transform[5]
        if (line && Math.abs(line.y - y) > Math.max(size, line.size) * 0.5) {
          lines.push(line)
          line = null
        }
        if (!line) line = { text: '', size, y, page: p }
        line.text += item.str
        if (item.str.trim()) line.size = Math.max(line.size, size)
        if (item.hasEOL) {
          lines.push(line)
          line = null
        }
      }
      if (line) lines.push(line)
      page.cleanup()
      onProgress?.(p / pages)
    }
  } finally {
    task.destroy()
  }
  return { markdown: linesToMarkdown(lines), pages }
}
