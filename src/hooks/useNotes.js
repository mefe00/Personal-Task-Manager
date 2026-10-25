import { useState, useEffect, useCallback } from 'react'
import { supabase } from '../lib/supabaseClient'
import { useAuth } from '../contexts/AuthContext'
import { NOTE_COLUMNS, onNotesChanged } from '../lib/notes'

/**
 * useNotes - Custom hook for the project_notes table (the research notebook).
 *
 * Fetches the current user's notes, newest first. When `projectId` is provided
 * it only returns notes for that project; otherwise it returns ALL of the
 * user's notes. The project name is joined in so notes can show which project
 * they belong to (general notes have an empty project). The list refreshes
 * when a note is saved elsewhere (the clip window, Tools, the Assistant) and
 * when the window regains focus.
 *
 * @param {{ projectId?: string | null }} [options]
 */
export function useNotes({ projectId = null } = {}) {
  const { user } = useAuth()
  const [notes, setNotes] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const fetchNotes = useCallback(async () => {
    let query = supabase
      .from('project_notes')
      .select(NOTE_COLUMNS)
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
    if (projectId) query = query.eq('project_id', projectId)
    return query
  }, [user, projectId])

  useEffect(() => {
    if (!user) return undefined
    let isMounted = true

    const load = async () => {
      const { data, error } = await fetchNotes()
      if (!isMounted) return
      setError(error ? error.message : null)
      if (!error) setNotes(data || [])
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

  /** Manually refetch the notes (e.g. after inserting a new one). */
  const refetch = useCallback(async () => {
    if (!user) return
    const { data, error } = await fetchNotes()
    if (error) setError(error.message)
    else setNotes(data || [])
  }, [user, fetchNotes])

  /** Put a saved row (from saveNote) into the list without a refetch. */
  const upsertLocal = useCallback((row) => {
    setNotes((prev) => [row, ...prev.filter((n) => n.id !== row.id)].sort((a, b) => b.created_at.localeCompare(a.created_at)))
  }, [])

  /**
   * Permanently delete a note. Used from the global Notes view — the note is
   * removed everywhere (the row is gone from the database).
   */
  const deleteNote = useCallback(async (id) => {
    const { error } = await supabase.from('project_notes').delete().eq('id', id)
    if (!error) {
      setNotes((prev) => prev.filter((n) => n.id !== id))
    }
    return { error }
  }, [])

  /**
   * Detach a note from its project (project_id -> null) without deleting it.
   * Used from the Project Details -> Project Notes view, so the note only
   * disappears from THAT project but stays available in the global Notes view.
   */
  const detachNote = useCallback(async (id) => {
    const { error } = await supabase
      .from('project_notes')
      .update({ project_id: null })
      .eq('id', id)

    if (!error) {
      // In a project-filtered view the note no longer belongs to this project.
      setNotes((prev) => prev.filter((n) => n.id !== id))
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
