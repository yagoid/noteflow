import { create } from 'zustand'

// The agents view of the brain (components/Brain/agents/): its UI state, for the
// session. What it shows comes from the notes (lib/agentsView.ts) and the agent
// reports (agentTasksStore); whether the brain view opens on it is a setting of
// brainSettingsStore (viewMode). Only showDone outlives the session: it is
// remembered on this machine (localStorage).

// Whether the done tasks are shown: '1' shown, '0' hidden. Absent until the user toggles: hidden.
const SHOW_DONE_KEY = 'noteflow:agents-show-done'

function readShowDone(): boolean {
  try {
    return localStorage.getItem(SHOW_DONE_KEY) === '1'
  } catch {
    return false
  }
}

/** A task of the view: its note and its key (lib/agentsView.ts → AgentViewTask.key). */
export interface AgentViewTaskRef {
  noteId: string
  key: string
}

/** A section of a project: where the in-place "+ task" is open. */
export interface AgentViewSectionRef {
  noteId: string
  sectionId: string
}

/** What the view says after an action (a run started or not, a copy): one line under the column's header. */
export interface AgentViewNotice {
  text: string
  tone: 'ok' | 'warn'
}

interface AgentsViewState {
  /** The project whose ganglion is open and whose tasks the column shows (null: the first one). */
  focusedNoteId: string | null
  /** The task chosen in the column: its card is marked; its detail (column 3) shows it. */
  selected: AgentViewTaskRef | null
  /** The detail opens with its title ready to edit (a double click on a card): the key it was asked for. */
  editTitleKey: string | null
  /** The title being typed in the detail: its card shows it at once (written when the field is left). */
  titleDraft: (AgentViewTaskRef & { text: string }) | null
  /** Show the done tasks (the header's toggle and the "N done" of a section). Hidden by default; the choice is remembered on this machine. */
  showDone: boolean
  /** The section of the focused ganglion under the pointer: the tasks of the others step back. */
  hoverSectionId: string | null
  /** The header's list of handed-over tasks is open. */
  listOpen: boolean
  /** The Run ▾ of the column's header is open. */
  runMenuOpen: boolean
  /** The section whose in-place "+ task" field is open (one at a time). */
  adding: AgentViewSectionRef | null
  /** The last thing an action had to say, shown under the column's header for a while. */
  notice: AgentViewNotice | null
  /** Notes made from the view in this session: projects already, before they have a task or a folder. */
  pinnedNoteIds: string[]
  /**
   * A section without an agent task the user asked to see ("+ task in another
   * section" of the ganglion): shown with its tasks until the focus goes to
   * another project or the view closes — by then, a task handed to an agent
   * keeps it shown on its own; without one it hides again.
   */
  revealed: AgentViewSectionRef | null

  focusProject: (noteId: string) => void
  /** Selects a task, or — the selected one again — lets it go. */
  toggleTask: (ref: AgentViewTaskRef) => void
  /** Selects a task (`editTitle`: its detail opens on its title), or none. */
  selectTask: (ref: AgentViewTaskRef | null, opts?: { editTitle?: boolean }) => void
  /** The title field took the request of editTitleKey. */
  clearEditTitle: () => void
  setTitleDraft: (draft: (AgentViewTaskRef & { text: string }) | null) => void
  setShowDone: (show: boolean) => void
  setHoverSection: (sectionId: string | null) => void
  setListOpen: (open: boolean) => void
  setRunMenuOpen: (open: boolean) => void
  setAdding: (where: AgentViewSectionRef | null) => void
  setNotice: (notice: AgentViewNotice | null) => void
  pinProject: (noteId: string) => void
  unpinProject: (noteId: string) => void
  /** Forgets every note pinned in this session (the view closes: a note without a task or a folder is a plain note again). */
  clearPinned: () => void
  /** Shows a section without an agent task (one at a time) with its new task field open; null: none. */
  reveal: (where: AgentViewSectionRef | null) => void
}

export const useAgentsViewStore = create<AgentsViewState>((set) => ({
  focusedNoteId: null,
  selected: null,
  editTitleKey: null,
  titleDraft: null,
  showDone: readShowDone(),
  hoverSectionId: null,
  listOpen: false,
  runMenuOpen: false,
  adding: null,
  notice: null,
  pinnedNoteIds: [],
  revealed: null,

  focusProject: (noteId) => set((s) => (s.focusedNoteId === noteId ? s : {
    focusedNoteId: noteId,
    hoverSectionId: null,
    runMenuOpen: false,
    revealed: s.revealed && s.revealed.noteId !== noteId ? null : s.revealed,
  })),
  toggleTask: (ref) => set((s) => ({
    selected: s.selected && s.selected.noteId === ref.noteId && s.selected.key === ref.key ? null : ref,
    editTitleKey: null,
  })),
  selectTask: (ref, opts) => set({ selected: ref, editTitleKey: ref && opts?.editTitle ? ref.key : null }),
  clearEditTitle: () => set({ editTitleKey: null }),
  setTitleDraft: (draft) => set({ titleDraft: draft }),
  setShowDone: (show) => {
    try { localStorage.setItem(SHOW_DONE_KEY, show ? '1' : '0') } catch { /* no storage: kept for this session only */ }
    set({ showDone: show })
  },
  setHoverSection: (sectionId) => set((s) => (s.hoverSectionId === sectionId ? s : { hoverSectionId: sectionId })),
  setListOpen: (open) => set({ listOpen: open, ...(open ? { runMenuOpen: false } : {}) }),
  setRunMenuOpen: (open) => set({ runMenuOpen: open, ...(open ? { listOpen: false } : {}) }),
  setAdding: (where) => set({ adding: where }),
  setNotice: (notice) => set({ notice }),
  pinProject: (noteId) => set((s) => (s.pinnedNoteIds.includes(noteId) ? s : { pinnedNoteIds: [...s.pinnedNoteIds, noteId] })),
  unpinProject: (noteId) => set((s) => ({ pinnedNoteIds: s.pinnedNoteIds.filter((id) => id !== noteId) })),
  clearPinned: () => set((s) => (s.pinnedNoteIds.length === 0 ? s : { pinnedNoteIds: [] })),
  reveal: (where) => set({ revealed: where, adding: where }),
}))
