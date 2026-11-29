import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import {
  NOTE_COLUMNS,
  NOTE_COLUMNS_LEGACY,
  onNotesChanged,
  sortNotesByUpdated,
  reconcileExistingNotes,
  hasReconciledNotes,
  announceNotesChanged,
} from '../lib/notes'

/**
 * useNotes - Custom hook for the project_notes table (the research notebook).
 *
 * Placement & Scoping rules:
 *  - When `projectId` is provided -> returns ONLY notes attached to that project.
 *  - When `generalOnly: true` is provided -> returns ONLY General notes (`project_id IS NULL`).
 *  - When neither is set (e.g. AI Assistant context) -> returns all user notes.
 *
 * Ordering:
 *  - Always sorted by most recently updated first (`updated_at` DESC, fallback `created_at` DESC).
 *
 * @param {{ projectId?: string | null, generalOnly?: boolean }} [options]
 */
export function useNotes({ projectId = null, generalOnly = false } = {}) {
  const { user } = useAuth()
  const [notes, setNotes] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const fetchNotes = useCallback(async () => {
    const buildQuery = (cols, orderCol) => {
      let query = supabase
        .from('project_notes')
        .select(cols)
        .eq('user_id', user.id)
        .order(orderCol, { ascending: false })
      if (projectId) {
        query = query.eq('project_id', projectId)
      } else if (generalOnly) {
        query = query.is('project_id', null)
      }
      return query
    }

    let res = await buildQuery(NOTE_COLUMNS, 'updated_at')
    if (res.error && /updated_at/i.test(res.error.message || '')) {
      res = await buildQuery(NOTE_COLUMNS_LEGACY, 'created_at')
    }
    return res
  }, [user, projectId, generalOnly])

  useEffect(() => {
    if (!user) return undefined
    let isMounted = true

    const load = async () => {
      // Run one-time reconciliation of existing notes for this user session
      if (!hasReconciledNotes(user.id)) {
        await reconcileExistingNotes(user.id)
      }
      const { data, error } = await fetchNotes()
      if (!isMounted) return
      setError(error ? error.message : null)
      if (!error) setNotes(sortNotesByUpdated(data || []))
      setLoading(false)
    }

    load()
    const stopListening = onNotesChanged(load)
    window.addEventListener('focus', load)
    return () => {
      isMounted = false
      stopListening()
      window.removeEventListener('focus', load)
    }
  }, [user, fetchNotes])

  /** Manually refetch the notes. */
  const refetch = useCallback(async () => {
    if (!user) return
    const { data, error } = await fetchNotes()
    if (error) setError(error.message)
    else setNotes(sortNotesByUpdated(data || []))
  }, [user, fetchNotes])

  /**
   * Put a saved row (from saveNote) into the list without a refetch.
   * Respects strict placement: a note assigned to a project is removed from
   * General, and a note moved to General/another project is removed from the current project.
   */
  const upsertLocal = useCallback(
    (row) => {
      if (!row) return
      setNotes((prev) => {
        const withoutRow = prev.filter((n) => n.id !== row.id)
        if (projectId && row.project_id !== projectId) {
          return withoutRow
        }
        if (generalOnly && row.project_id !== null) {
          return withoutRow
        }
        return sortNotesByUpdated([row, ...withoutRow])
      })
    },
    [projectId, generalOnly]
  )

  /**
   * Permanently delete a note.
   */
  const deleteNote = useCallback(async (id) => {
    const { error } = await supabase.from('project_notes').delete().eq('id', id)
    if (!error) {
      setNotes((prev) => prev.filter((n) => n.id !== id))
      announceNotesChanged()
    }
    return { error }
  }, [])

  /**
   * Move a note from a project to General (`project_id -> null`) without deleting it.
   */
  const detachNote = useCallback(async (id) => {
    const nowIso = new Date().toISOString()
    let { error } = await supabase
      .from('project_notes')
      .update({ project_id: null, updated_at: nowIso })
      .eq('id', id)
    if (error && /updated_at/i.test(error.message || '')) {
      const retry = await supabase.from('project_notes').update({ project_id: null }).eq('id', id)
      error = retry.error
    }

    if (!error) {
      setNotes((prev) => prev.filter((n) => n.id !== id))
      announceNotesChanged()
    }
    return { error }
  }, [])

  return {
    notes,
    loading: Boolean(user) && loading,
    error,
    refetch,
    upsertLocal,
    deleteNote,
    detachNote,
  }
}

export default useNotes
