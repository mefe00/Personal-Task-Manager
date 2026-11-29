import { supabase } from './supabaseClient'
import { downloadText } from './convert'

/**
 * The research notebook lives in `project_notes`: quick notes, web clips
 * (selections, code, links, images), and AI-written notes and reports, each
 * either attached to a specific project OR placed in General (`project_id = null`).
 */

export const NOTE_KINDS = {
  note: 'Note',
  text: 'Clip',
  code: 'Code',
  link: 'Link',
  image: 'Image',
  report: 'Report',
}

export const NOTE_COLUMNS =
  'id, user_id, project_id, kind, title, content, source_url, tags, created_at, updated_at, projects(name)'
export const NOTE_COLUMNS_LEGACY =
  'id, user_id, project_id, kind, title, content, source_url, tags, created_at, projects(name)'

export const NOTE_PREVIEW_LIMIT = 220

const CHANNEL = 'planning-notes'
const MAX_TAGS = 20
const LOCAL_UPDATED_KEY = 'planning.notes.updated_at'
const RECONCILED_KEY_PREFIX = 'planning.notes.reconciled.v1.'

function readLocalUpdatedMap() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_UPDATED_KEY)) || {}
  } catch {
    return {}
  }
}

function recordLocalUpdated(noteId, iso = new Date().toISOString()) {
  if (!noteId) return
  try {
    const map = readLocalUpdatedMap()
    map[noteId] = iso
    localStorage.setItem(LOCAL_UPDATED_KEY, JSON.stringify(map))
  } catch {
    /* ignore storage errors */
  }
}

/** Resolve the effective last-update timestamp of a note (ISO string). */
export function getNoteUpdatedAt(note) {
  if (!note) return ''
  const localMap = readLocalUpdatedMap()
  const localIso = localMap[note.id]
  const dbIso = note.updated_at || note.created_at || ''
  if (localIso && dbIso) return localIso > dbIso ? localIso : dbIso
  return localIso || dbIso
}

/** Sort notes by most recently updated first (falls back to created_at). */
export function sortNotesByUpdated(notes = []) {
  const localMap = readLocalUpdatedMap()
  const ts = (n) => {
    const localIso = localMap[n.id]
    const dbIso = n.updated_at || n.created_at || ''
    return localIso && localIso > dbIso ? localIso : dbIso
  }
  return [...notes].sort((a, b) => ts(b).localeCompare(ts(a)))
}

/** "#MCU, power supply" -> ["mcu", "power-supply"]: lower case, no "#", no duplicates. */
export function normalizeTags(tags) {
  const list = (Array.isArray(tags) ? tags : String(tags || '').split(','))
    .map((t) => t.trim().replace(/^#+/, '').replace(/\s+/g, '-').toLowerCase().slice(0, 40))
    .filter(Boolean)
  return [...new Set(list)].slice(0, MAX_TAGS)
}

/** Only http(s) links are rendered or followed. */
export const safeUrl = (url) => (/^https?:\/\//i.test(url || '') ? url : null)

/** Detect whether a note's content contains rich HTML formatting tags. */
export function isRichHtml(content = '') {
  return /<\/?(p|div|span|strong|b|em|i|u|s|h[1-6]|ul|ol|li|blockquote|pre|code|br|font)\b[^>]*>/i.test(
    String(content)
  )
}

/** Escape plain text into safe HTML. */
export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Sanitize rich HTML note content: keeps safe formatting tags and safe inline
 * font-family / font-size styles while stripping scripts, event handlers, etc.
 */
export function sanitizeNoteHtml(html = '') {
  if (!html) return ''
  if (typeof DOMParser === 'undefined') return String(html)

  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  const allowedTags = new Set([
    'P',
    'DIV',
    'SPAN',
    'BR',
    'STRONG',
    'B',
    'EM',
    'I',
    'U',
    'S',
    'H1',
    'H2',
    'H3',
    'H4',
    'UL',
    'OL',
    'LI',
    'BLOCKQUOTE',
    'PRE',
    'CODE',
    'A',
    'HR',
  ])

  const cleanStyle = (styleStr = '') => {
    const safeProps = []
    styleStr.split(';').forEach((decl) => {
      const [rawProp, rawVal] = decl.split(':').map((s) => s?.trim())
      if (!rawProp || !rawVal) return
      const prop = rawProp.toLowerCase()
      if (
        (prop === 'font-family' || prop === 'font-size' || prop === 'font-weight' || prop === 'font-style' || prop === 'text-decoration') &&
        !/url\s*\(|expression|javascript/i.test(rawVal)
      ) {
        safeProps.push(`${prop}: ${rawVal}`)
      }
    })
    return safeProps.join('; ')
  }

  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 1) {
        const tag = child.tagName.toUpperCase()
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'OBJECT') {
          child.remove()
          continue
        }
        // Convert legacy <font> tags to <span>
        if (tag === 'FONT') {
          const span = doc.createElement('span')
          const face = child.getAttribute('face')
          const size = child.getAttribute('size')
          const sizeMap = { 1: '12px', 2: '13px', 3: '15px', 4: '18px', 5: '22px', 6: '26px', 7: '30px' }
          const styles = []
          if (face) styles.push(`font-family: ${face}`)
          if (size && sizeMap[size]) styles.push(`font-size: ${sizeMap[size]}`)
          if (styles.length) span.setAttribute('style', styles.join('; '))
          while (child.firstChild) span.appendChild(child.firstChild)
          child.replaceWith(span)
          walk(span)
          continue
        }
        if (!allowedTags.has(tag)) {
          const frag = doc.createDocumentFragment()
          while (child.firstChild) frag.appendChild(child.firstChild)
          child.replaceWith(frag)
          walk(node)
          continue
        }
        // Strip unsafe attributes
        for (const attr of [...child.attributes]) {
          const name = attr.name.toLowerCase()
          if (name === 'style') {
            const cleaned = cleanStyle(attr.value)
            if (cleaned) child.setAttribute('style', cleaned)
            else child.removeAttribute('style')
          } else if (tag === 'A' && name === 'href' && safeUrl(attr.value)) {
            child.setAttribute('target', '_blank')
            child.setAttribute('rel', 'noopener noreferrer')
          } else {
            child.removeAttribute(attr.name)
          }
        }
        walk(child)
      }
    }
  }

  const root = doc.body.firstElementChild
  if (!root) return ''
  walk(root)
  return root.innerHTML
}

/** Convert plain text or rich HTML into clean readable plain text for card previews. */
export function stripHtmlToText(content = '') {
  const raw = String(content || '')
  if (!raw) return ''
  if (!isRichHtml(raw)) return raw
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(
      raw
        .replace(/<\/(p|div|h[1-6]|li|blockquote|pre)>/gi, '$&\n')
        .replace(/<br\s*\/?>/gi, '\n'),
      'text/html'
    )
    return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim()
  }
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|pre)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Convert plain text or rich HTML into displayable HTML for the editor & reader modal. */
export function contentToHtml(content = '') {
  const raw = String(content || '')
  if (!raw.trim()) return ''
  if (isRichHtml(raw)) return sanitizeNoteHtml(raw)
  return raw
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

/** Convert rich HTML (or plain text) note content to Markdown preserving formatting. */
export function contentToMarkdown(content = '', kind = 'note') {
  const raw = String(content || '')
  if (!raw.trim()) return ''
  if (kind === 'code') {
    return `\`\`\`\n${stripHtmlToText(raw)}\n\`\`\``
  }
  if (!isRichHtml(raw) || typeof DOMParser === 'undefined') {
    return raw
  }

  const doc = new DOMParser().parseFromString(`<div>${raw}</div>`, 'text/html')
  const serialize = (node) => {
    if (node.nodeType === 3) return node.nodeValue || ''
    if (node.nodeType !== 1) return ''
    const tag = node.tagName.toUpperCase()
    const inner = [...node.childNodes].map(serialize).join('')
    switch (tag) {
      case 'BR':
        return '\n'
      case 'H1':
        return `\n# ${inner.trim()}\n\n`
      case 'H2':
        return `\n## ${inner.trim()}\n\n`
      case 'H3':
      case 'H4':
        return `\n### ${inner.trim()}\n\n`
      case 'STRONG':
      case 'B':
        return inner.trim() ? `**${inner.trim()}**` : ''
      case 'EM':
      case 'I':
        return inner.trim() ? `*${inner.trim()}*` : ''
      case 'U':
        return inner.trim() ? `<u>${inner.trim()}</u>` : ''
      case 'S':
        return inner.trim() ? `~~${inner.trim()}~~` : ''
      case 'CODE':
        return node.parentElement?.tagName.toUpperCase() === 'PRE' ? inner : `\`${inner}\``
      case 'PRE':
        return `\n\`\`\`\n${node.textContent?.trim() || ''}\n\`\`\`\n\n`
      case 'BLOCKQUOTE':
        return `\n${inner
          .trim()
          .split('\n')
          .map((l) => `> ${l}`)
          .join('\n')}\n\n`
      case 'UL':
        return `\n${[...node.children]
          .map((li) => `- ${serialize(li).trim()}`)
          .join('\n')}\n\n`
      case 'OL':
        return `\n${[...node.children]
          .map((li, idx) => `${idx + 1}. ${serialize(li).trim()}`)
          .join('\n')}\n\n`
      case 'LI':
        return inner
      case 'A': {
        const href = node.getAttribute('href')
        return href ? `[${inner || href}](${href})` : inner
      }
      case 'P':
      case 'DIV':
        return `${inner.trim()}\n\n`
      default:
        return inner
    }
  }

  return serialize(doc.body.firstElementChild)
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function slugifyFileName(title, fallback = 'note') {
  const cleaned = String(title || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9ğüşıöçİ\s_-]/gi, '')
    .replace(/\s+/g, '-')
    .slice(0, 60)
  return cleaned || fallback
}

/**
 * Export a note as a Markdown (.md) file preserving title, metadata and formatting.
 */
export function exportNoteAsMarkdown(note) {
  if (!note) return
  const title = note.title?.trim() || NOTE_KINDS[note.kind] || 'Note'
  const category = note.project_id ? note.projects?.name || 'Project' : 'General'
  const dateStr = getNoteUpdatedAt(note)
    ? new Date(getNoteUpdatedAt(note)).toLocaleString('tr-TR')
    : ''
  const lines = [`# ${title}`, '']

  const meta = [`**Kategori:** ${category}`, `**Tür:** ${NOTE_KINDS[note.kind] || 'Note'}`]
  if (dateStr) meta.push(`**Son Güncelleme:** ${dateStr}`)
  if (note.tags?.length) meta.push(`**Etiketler:** ${note.tags.map((t) => `#${t}`).join(' ')}`)
  if (note.source_url) meta.push(`**Kaynak:** ${note.source_url}`)

  lines.push(meta.join(' · '), '', '---', '')
  lines.push(contentToMarkdown(note.content, note.kind))

  const fileName = `${slugifyFileName(title)}-${new Date().toISOString().slice(0, 10)}.md`
  downloadText(lines.join('\n'), fileName, 'text/markdown;charset=utf-8')
}

/**
 * Export a note as PDF preserving typography, font styles, code blocks and metadata.
 */
export function exportNoteAsPdf(note) {
  if (!note) return
  const title = note.title?.trim() || NOTE_KINDS[note.kind] || 'Not'
  const category = note.project_id ? note.projects?.name || 'Project' : 'General'
  const dateStr = getNoteUpdatedAt(note)
    ? new Date(getNoteUpdatedAt(note)).toLocaleString('tr-TR', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : ''
  const tagsHtml = (note.tags || [])
    .map((t) => `<span class="tag">#${escapeHtml(t)}</span>`)
    .join(' ')

  const image = note.kind === 'image' && safeUrl(note.content.split('\n')[0].trim())
  const textBody = image ? note.content.split('\n').slice(1).join('\n').trim() : note.content

  let bodyHtml = ''
  if (image) {
    bodyHtml += `<div class="img-wrap"><img src="${escapeHtml(image)}" alt="${escapeHtml(title)}" /></div>`
  }
  if (textBody) {
    if (note.kind === 'code') {
      bodyHtml += `<pre><code>${escapeHtml(stripHtmlToText(textBody))}</code></pre>`
    } else {
      bodyHtml += `<div class="content">${contentToHtml(textBody)}</div>`
    }
  }

  const html = `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4; margin: 20mm 18mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', Roboto, sans-serif;
      color: #1d1d1f;
      line-height: 1.65;
      font-size: 14px;
      margin: 0;
      padding: 0;
    }
    header {
      border-bottom: 1px solid #e5e5ea;
      padding-bottom: 14px;
      margin-bottom: 20px;
    }
    h1.doc-title {
      font-size: 24px;
      font-weight: 700;
      margin: 0 0 8px 0;
      letter-spacing: -0.02em;
      color: #1d1d1f;
    }
    .meta {
      font-size: 12px;
      color: #6e6e73;
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
    }
    .badge {
      display: inline-block;
      padding: 2px 9px;
      border-radius: 999px;
      background: #eef6ff;
      color: #0071e3;
      font-weight: 600;
    }
    .tags { margin-top: 10px; display: flex; flex-wrap: wrap; gap: 6px; }
    .tag {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      background: #f2f2f7;
      color: #3a3a3c;
      font-size: 11px;
      font-weight: 500;
    }
    .source {
      margin-top: 8px;
      font-size: 12px;
      color: #0071e3;
      word-break: break-all;
    }
    .content p { margin: 0 0 12px 0; }
    .content h1 { font-size: 22px; margin: 18px 0 8px; }
    .content h2 { font-size: 18px; margin: 16px 0 8px; }
    .content h3 { font-size: 16px; margin: 14px 0 6px; }
    .content ul, .content ol { margin: 0 0 12px 20px; padding: 0; }
    .content li { margin-bottom: 4px; }
    .content blockquote {
      margin: 12px 0;
      padding: 8px 14px;
      border-left: 3px solid #0071e3;
      background: #f5f5f7;
      border-radius: 6px;
    }
    pre {
      background: #1c1c1e;
      color: #f5f5f7;
      padding: 14px;
      border-radius: 10px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      white-space: pre-wrap;
      word-break: break-word;
      overflow-x: auto;
    }
    .img-wrap { margin-bottom: 16px; }
    .img-wrap img { max-width: 100%; max-height: 420px; border-radius: 10px; }
  </style>
</head>
<body>
  <header>
    <h1 class="doc-title">${escapeHtml(title)}</h1>
    <div class="meta">
      <span class="badge">${escapeHtml(category)}</span>
      <span>${escapeHtml(NOTE_KINDS[note.kind] || 'Note')}</span>
      ${dateStr ? `<span>• ${escapeHtml(dateStr)}</span>` : ''}
    </div>
    ${tagsHtml ? `<div class="tags">${tagsHtml}</div>` : ''}
    ${note.source_url ? `<div class="source">${escapeHtml(note.source_url)}</div>` : ''}
  </header>
  ${bodyHtml}
</body>
</html>`

  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  document.body.appendChild(iframe)

  const doc = iframe.contentWindow?.document
  if (!doc) {
    document.body.removeChild(iframe)
    return
  }
  doc.open()
  doc.write(html)
  doc.close()

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus()
      iframe.contentWindow?.print()
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe)
      }, 1500)
    }
  }, 250)
}

/** Create (no id) or update a note. Resolves to { data, error }. */
export async function saveNote({ id, userId, ...fields }) {
  const nowIso = new Date().toISOString()
  const baseRow = {
    kind: fields.kind || 'note',
    title: fields.title?.trim().slice(0, 300) || null,
    content: fields.content ?? '',
    source_url: safeUrl(fields.source_url?.trim())?.slice(0, 2048) || null,
    project_id: fields.project_id || null,
    tags: normalizeTags(fields.tags),
  }

  const runQuery = (includeUpdated) => {
    const row = includeUpdated ? { ...baseRow, updated_at: nowIso } : baseRow
    const cols = includeUpdated ? NOTE_COLUMNS : NOTE_COLUMNS_LEGACY
    const query = id
      ? supabase.from('project_notes').update(row).eq('id', id)
      : supabase.from('project_notes').insert({ ...row, user_id: userId })
    return query.select(cols).single()
  }

  let result = await runQuery(true)
  // Fallback if `updated_at` column has not been migrated in the DB yet
  if (result.error && /updated_at/i.test(result.error.message || '')) {
    result = await runQuery(false)
  }

  if (!result.error && result.data) {
    result.data = { ...result.data, updated_at: result.data.updated_at || nowIso }
    recordLocalUpdated(result.data.id, nowIso)
    announceNotesChanged()
  }
  return result
}

/**
 * Inspect and fix existing notes for the current user so that:
 * 1. Notes belonging to a project are moved out of General into that project.
 * 2. Duplicate General notes that already exist in a project are merged/removed.
 * 3. Exact duplicates within the same scope (General or same Project) are cleaned up.
 * Runs idempotently without losing any content or tags.
 */
export async function reconcileExistingNotes(userId) {
  if (!userId) return false
  const flagKey = `${RECONCILED_KEY_PREFIX}${userId}`

  const [{ data: allNotes, error: notesErr }, { data: projects, error: projErr }] = await Promise.all([
    supabase
      .from('project_notes')
      .select('id, project_id, title, content, tags, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    supabase.from('projects').select('id, name').eq('user_id', userId),
  ])

  if (notesErr || projErr || !allNotes || !projects) return false

  let changed = false
  const projectList = projects
    .map((p) => ({
      id: p.id,
      name: (p.name || '').trim(),
      lower: (p.name || '').trim().toLowerCase(),
      slug: (p.name || '').trim().toLowerCase().replace(/\s+/g, '-'),
    }))
    .filter((p) => p.lower.length >= 3)

  // Step 1: Detect General notes (project_id === null) that belong to a project
  for (const note of allNotes) {
    if (note.project_id) continue
    const titleLower = (note.title || '').trim().toLowerCase()
    const plainLower = stripHtmlToText(note.content || '').toLowerCase()
    const noteTags = (note.tags || []).map((t) => t.toLowerCase())

    const matchedProject = projectList.find(
      (p) =>
        titleLower === p.lower ||
        titleLower.startsWith(`[${p.lower}]`) ||
        titleLower.startsWith(`${p.lower}:`) ||
        titleLower.startsWith(`${p.lower} -`) ||
        noteTags.includes(p.slug) ||
        noteTags.includes(p.lower) ||
        plainLower.startsWith(`[${p.lower}]`) ||
        plainLower.startsWith(`proje: ${p.lower}`) ||
        plainLower.startsWith(`project: ${p.lower}`)
    )

    if (matchedProject) {
      const { error } = await supabase
        .from('project_notes')
        .update({ project_id: matchedProject.id })
        .eq('id', note.id)
      if (!error) {
        note.project_id = matchedProject.id
        changed = true
      }
    }
  }

  // Step 2: If the same note exists both in a Project and in General, merge tags into the project note and remove the General copy
  const projectNotes = allNotes.filter((n) => n.project_id !== null)
  const generalNotes = allNotes.filter((n) => n.project_id === null)
  const deletedIds = new Set()

  const signatureOf = (n) =>
    `${(n.title || '').trim().toLowerCase()}::${stripHtmlToText(n.content || '').trim().toLowerCase()}`

  const projectBySig = new Map()
  for (const pn of projectNotes) {
    const sig = signatureOf(pn)
    if (sig !== '::' && !projectBySig.has(sig)) projectBySig.set(sig, pn)
  }

  for (const gn of generalNotes) {
    const sig = signatureOf(gn)
    if (sig === '::') continue
    const existingProjNote = projectBySig.get(sig)
    if (existingProjNote) {
      const mergedTags = normalizeTags([...(existingProjNote.tags || []), ...(gn.tags || [])])
      if (mergedTags.length > (existingProjNote.tags || []).length) {
        await supabase.from('project_notes').update({ tags: mergedTags }).eq('id', existingProjNote.id)
      }
      const { error } = await supabase.from('project_notes').delete().eq('id', gn.id)
      if (!error) {
        deletedIds.add(gn.id)
        changed = true
      }
    }
  }

  // Step 3: Remove exact duplicates within the same (project_id) scope
  const seenScopeSig = new Map()
  for (const n of allNotes) {
    if (deletedIds.has(n.id)) continue
    const sig = `${n.project_id || 'general'}::${signatureOf(n)}`
    if (signatureOf(n) === '::') continue
    if (seenScopeSig.has(sig)) {
      const keeper = seenScopeSig.get(sig)
      const mergedTags = normalizeTags([...(keeper.tags || []), ...(n.tags || [])])
      if (mergedTags.length > (keeper.tags || []).length) {
        await supabase.from('project_notes').update({ tags: mergedTags }).eq('id', keeper.id)
        keeper.tags = mergedTags
      }
      const { error } = await supabase.from('project_notes').delete().eq('id', n.id)
      if (!error) {
        deletedIds.add(n.id)
        changed = true
      }
    } else {
      seenScopeSig.set(sig, n)
    }
  }

  try {
    sessionStorage.setItem(flagKey, '1')
  } catch {
    /* ignore */
  }

  if (changed) announceNotesChanged()
  return changed
}

export function hasReconciledNotes(userId) {
  try {
    return Boolean(userId && sessionStorage.getItem(`${RECONCILED_KEY_PREFIX}${userId}`))
  } catch {
    return false
  }
}

/** Tell every open window (Notes page, the clip window's opener) that notes changed. */
export function announceNotesChanged() {
  try {
    const channel = new BroadcastChannel(CHANNEL)
    channel.postMessage('changed')
    channel.close()
  } catch {
    /* BroadcastChannel unavailable: other windows refresh on focus */
  }
}

export function onNotesChanged(callback) {
  try {
    const channel = new BroadcastChannel(CHANNEL)
    channel.onmessage = callback
    return () => channel.close()
  } catch {
    return () => {}
  }
}
