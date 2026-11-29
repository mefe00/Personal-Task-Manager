import toast from 'react-hot-toast'
import Modal from '../ui/Modal'
import NoteForm from './NoteForm'

/**
 * NoteEditor - NoteForm in a spacious centered modal with a blurred backdrop.
 * `note` null keeps it closed; a row edits that note; a partial object without
 * id ({ content, kind, ... }) creates a new note prefilled from Tools, the
 * Assistant or an AI report.
 */
export default function NoteEditor({ note, onClose, onSaved }) {
  return (
    <Modal isOpen={Boolean(note)} onClose={onClose} title={note?.id ? 'Edit note' : 'Save to Notes'} size="xl">
      {note && (
        <NoteForm
          key={note.id || 'new'}
          initial={{
            ...note,
            title: note.title || '',
            content: note.content || '',
            source_url: note.source_url || '',
            project_id: note.project_id || '',
            tags: note.tags || [],
          }}
          autoFocus={note.content ? 'title' : 'content'}
          onCancel={onClose}
          onSaved={(row) => {
            toast.success(note.id ? 'Note updated' : 'Saved to Notes')
            onSaved?.(row)
            onClose()
          }}
        />
      )}
    </Modal>
  )
}
