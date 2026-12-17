// All persistence goes through this file, so files-on-disk or GitHub sync
// can replace it later without touching the UI.
import { del, entries, get, set } from 'idb-keyval'

export type Note = {
  id: string
  /** Set by renaming or importing. When null, the title comes from the content. */
  name: string | null
  content: string
  updated: number
}

export type Session = { tabs: string[]; active: string; mode: 'edit' | 'read' }

const PREFIX = 'note:'

export async function loadNotes(): Promise<Note[]> {
  const all = await entries<string, Note>()
  return all
    .filter(([k]) => typeof k === 'string' && k.startsWith(PREFIX))
    .map(([, v]) => v)
}

export const saveNote = (note: Note) => set(PREFIX + note.id, note)
export const deleteNote = (id: string) => del(PREFIX + id)
export const loadSession = () => get<Session>('session')
export const saveSession = (s: Session) => set('session', s)
