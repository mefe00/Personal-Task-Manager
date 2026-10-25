import { supabase } from './supabaseClient'

/**
 * The research notebook lives in `project_notes`: quick notes, web clips
 * (selections, code, links, images), and AI-written notes and reports, each
 * optionally attached to a project and tagged.
 */

export const NOTE_KINDS = {
  note: 'Note',
  text: 'Clip',
  code: 'Code',
  link: 'Link',
  image: 'Image',
  report: 'Report',
}

export const NOTE_COLUMNS = 'id, user_id, project_id, kind, title, content, source_url, tags, created_at, projects(name)'

const CHANNEL = 'planning-notes'
const MAX_TAGS = 20

/** "#MCU, power supply" -> ["mcu", "power-supply"]: lower case, no "#", no duplicates. */
export function normalizeTags(tags) {
  const list = (Array.isArray(tags) ? tags : String(tags || '').split(','))
    .map((t) => t.trim().replace(/^#+/, '').replace(/\s+/g, '-').toLowerCase().slice(0, 40))
    .filter(Boolean)
  return [...new Set(list)].slice(0, MAX_TAGS)
}

/** Only http(s) links are rendered or followed. */
export const safeUrl = (url) => (/^https?:\/\//i.test(url || '') ? url : null)

/** Create (no id) or update a note. Resolves to { data, error }. */
export async function saveNote({ id, userId, ...fields }) {
  const row = {
    kind: fields.kind || 'note',
    title: fields.title?.trim().slice(0, 300) || null,
    content: fields.content ?? '',
    source_url: safeUrl(fields.source_url?.trim())?.slice(0, 2048) || null,
    project_id: fields.project_id || null,
    tags: normalizeTags(fields.tags),
  }
  const query = id
    ? supabase.from('project_notes').update(row).eq('id', id)
    : supabase.from('project_notes').insert({ ...row, user_id: userId })
  const result = await query.select(NOTE_COLUMNS).single()
  if (!result.error) announceNotesChanged()
  return result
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
