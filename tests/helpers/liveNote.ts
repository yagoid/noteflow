// A note open in the REAL editors (NoteEditor / StickyApp, TipTap, the notes store and its
// write queue) over a fake note folder on "disk", with another process writing to it: what
// the external-content tests run on. main's side is the real check of a conditional write
// (electron/notesWatchFilter) and the watcher's broadcast (150 ms, notes-updated → syncNote).
//
// Only from `// @vitest-environment happy-dom` files, with fake timers on.

import { vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Editor as TiptapEditor } from '@tiptap/core'
import { HoverPreviewProvider } from '../../src/components/SectionPreview/HoverPreviewProvider'
import { NoteEditor } from '../../src/components/Editor/NoteEditor'
import { StickyApp } from '../../src/components/StickyApp'
import { setWindowRole, useNotesStore } from '../../src/stores/notesStore'
import { NOTE_MD, noteDirname, parseNoteFolder, serializeNoteFolder } from '../../src/lib/noteUtils'
import { htmlToMarkdown } from '../../src/lib/markdownHtml'
import { changedExpectedFiles } from '../../electron/notesWatchFilter'
import type { Note, NoteSection, NoteWritePayload } from '../../src/types'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const NOTES_DIR = '/home/me/noteflow-notes'
const T0 = '2026-11-01T10:00:00.000Z'
const DIR = noteDirname('n1', 'Inbox')
export const FILE_PATH = `${NOTES_DIR}/${DIR}`
/** The watcher's per-folder debounce (main.ts startNotesWatcher). */
const WATCH_MS = 150

export interface LiveNote {
  /** Files of the note folder. */
  disk: Record<string, string>
  writes: NoteWritePayload[]
  /** Time main takes to answer a write (a queue that has to wait). */
  writeMs: number
  /** Called with a section's text on disk before and after each write of the app that changed it. */
  onWrite: ((before: string, after: string, id: string) => void) | null
  content(id?: string): string
  stored(id?: string): string
  /** The sections of the store's note. */
  storedIds(): string[]
  /** Another process rewrites a section (and note.md); the windows hear of it WATCH_MS later. */
  external(id: string, fn: (content: string) => string): void
  /** The same for the section list (one deleted or added by another process). */
  externalSections(fn: (sections: NoteSection[]) => NoteSection[]): void
  /** Mounts the note in a pane (`raw`: text mode comes from the section). Several = split panes. */
  pane(sectionId?: string): Promise<Pane>
  sticky(sectionId: string): Promise<Pane>
  tick(ms: number): Promise<void>
  /** Every debounce, write and broadcast done. */
  settle(): Promise<void>
  unmount(): Promise<void>
}

export interface Pane {
  host: HTMLElement
  editor(): TiptapEditor
  textarea(): HTMLTextAreaElement
  /** What the pane shows, as Markdown. */
  text(): string
  /** Rich: types at the end of the text block that holds `after` (right after it). */
  type(after: string, text: string): Promise<void>
  /** Rich: ticks / unticks the task with that text. */
  tick(task: string): Promise<void>
  /** Text mode: the textarea's new value, caret included. */
  input(value: string, caret?: number): Promise<void>
  close(): Promise<void>
}

export async function openLiveNote(sections: NoteSection[]): Promise<LiveNote> {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const roots: Array<{ root: Root; host: HTMLElement }> = []
  const note = (list: NoteSection[]) => ({ id: 'n1', title: 'Inbox', tags: [], created: T0, updated: T0, archived: false, favorited: false, sections: list, filePath: FILE_PATH })
  const live = {
    disk: serializeNoteFolder(note(sections)).files,
    writes: [] as NoteWritePayload[],
    writeMs: 0,
    onWrite: null,
  } as LiveNote
  const onDisk = (): Note => parseNoteFolder(live.disk[NOTE_MD], live.disk, FILE_PATH)
  const known: Record<string, (...args: unknown[]) => unknown> = {
    writeNote: async (raw) => {
      const payload = raw as NoteWritePayload
      if (live.writeMs > 0) await new Promise((r) => setTimeout(r, live.writeMs))
      live.writes.push(payload)
      if (payload.expectNoteMd !== undefined && payload.expectNoteMd !== live.disk[NOTE_MD]) return { ok: false, error: 'note-changed', changed: true }
      if (payload.expectFiles !== undefined && changedExpectedFiles(payload.expectFiles, (f) => live.disk[f] ?? null).length > 0) {
        return { ok: false, error: 'note-changed', changed: true, ...(live.disk[NOTE_MD] === undefined ? { gone: true } : {}) }
      }
      const before = live.disk
      live.disk = { ...live.disk, ...payload.files }
      for (const f of Object.keys(payload.files)) {
        if (f !== NOTE_MD && before[f] !== payload.files[f]) live.onWrite?.(before[f] ?? '', payload.files[f], f.replace('.md', ''))
      }
      for (const f of payload.deleteFiles) delete live.disk[f]
      return { ok: true }
    },
    readNoteDir: async () => ({
      dir: DIR, path: FILE_PATH, noteMd: live.disk[NOTE_MD],
      sections: Object.entries(live.disk).filter(([f]) => f !== NOTE_MD).map(([file, content]) => ({ file, content })),
    }),
    readAllNotes: async () => [await known.readNoteDir()],
    getNotesDir: async () => NOTES_DIR,
    getUiState: async () => ({}),
    linkedList: async () => [],
    linkedGet: async () => null,
    agentTasksGetSettings: async () => ({ enabled: false }),
    agentTasksRead: async () => ({ ok: true, host: 'pc', blocks: [] }),
    agentTasksMaintain: async () => ({ ok: true, changed: false, blocks: [] }),
    getSnippets: async () => [],
    getLanguage: () => 'en',
    windowId: () => 1,
  }
  ;(window as unknown as { noteflow: unknown }).noteflow = new Proxy({ platform: 'win32' }, {
    get: (target: Record<string, unknown>, name: string) => {
      if (name in target) return target[name]
      if (known[name]) return known[name]
      if (name.startsWith('on')) return () => () => undefined
      return () => Promise.resolve(undefined)
    },
  })
  setWindowRole('main')
  useNotesStore.setState({ notes: [onDisk()], openPanes: [{ paneId: 'p1', noteId: 'n1' }], activePaneId: 'p1', activeNoteId: 'n1', sessionPasswords: {}, isLoading: false })

  const store = () => useNotesStore.getState()
  const flush = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve() })

  live.content = (id = 'a') => onDisk().sections.find((s) => s.id === id)!.content
  live.stored = (id = 'a') => store().notes.find((n) => n.id === 'n1')!.sections.find((s) => s.id === id)!.content
  live.storedIds = () => store().notes[0].sections.map((s) => s.id)
  live.externalSections = (fn) => {
    live.disk = serializeNoteFolder(note(fn(onDisk().sections))).files
    setTimeout(() => { void store().syncNote(FILE_PATH) }, WATCH_MS)
  }
  live.external = (id, fn) =>
    live.externalSections((list) => list.map((s) => (s.id === id ? { ...s, content: fn(s.content), updated: new Date().toISOString() } : s)))
  live.tick = async (ms) => {
    await act(async () => { await vi.advanceTimersByTimeAsync(ms) })
    await flush()
  }
  live.settle = async () => { for (let i = 0; i < 12; i++) await live.tick(500) }

  const mount = async (element: ReturnType<typeof createElement>): Promise<Pane> => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    roots.push({ root, host })
    await act(async () => { root.render(element) })
    await live.tick(50)
    const pane: Pane = {
      host,
      editor: () => (host.querySelector('.ProseMirror') as unknown as { editor: TiptapEditor }).editor,
      textarea: () => host.querySelector('textarea') as HTMLTextAreaElement,
      text: () => (host.querySelector('.ProseMirror') ? htmlToMarkdown(pane.editor().getHTML()) : pane.textarea().value),
      type: async (after, text) => {
        const ed = pane.editor()
        let at = -1
        ed.state.doc.descendants((node, pos) => {
          if (at >= 0 || !node.isTextblock) return at < 0
          const i = node.textContent.indexOf(after)
          if (i >= 0) at = pos + 1 + i + after.length
          return false
        })
        if (at < 0) throw new Error(`"${after}" is not in the editor`)
        await act(async () => { ed.chain().setTextSelection(at).insertContent(text).run() })
      },
      tick: async (task) => {
        const ed = pane.editor()
        let at = -1
        ed.state.doc.descendants((node, pos) => {
          if (node.type.name === 'taskItem' && node.firstChild?.textContent.startsWith(task)) at = pos
          return true
        })
        if (at < 0) throw new Error(`no task "${task}"`)
        await act(async () => {
          const item = ed.state.doc.nodeAt(at)!
          ed.view.dispatch(ed.state.tr.setNodeMarkup(at, undefined, { ...item.attrs, checked: !item.attrs.checked }))
        })
      },
      input: async (value, caret = value.length) => {
        const area = pane.textarea()
        await act(async () => {
          area.focus()
          const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(area), 'value')!.set!
          set.call(area, value)
          area.setSelectionRange(caret, caret)
          area.dispatchEvent(new Event('input', { bubbles: true }))
        })
      },
      close: async () => {
        const i = roots.findIndex((r) => r.root === root)
        if (i >= 0) roots.splice(i, 1)
        await act(async () => { root.unmount() })
        host.remove()
      },
    }
    return pane
  }
  let panes = 0
  live.pane = (sectionId) => {
    const paneId = `p${++panes}`
    act(() => useNotesStore.setState((s) => ({ openPanes: [...s.openPanes.filter((p) => p.paneId !== paneId), { paneId, noteId: 'n1', ...(sectionId ? { sectionId } : {}) }], activePaneId: paneId })))
    return mount(createElement(HoverPreviewProvider, null, createElement(NoteEditor, { noteId: 'n1', paneId })))
  }
  live.sticky = (sectionId) => {
    window.location.hash = `#sticky?noteId=n1&sectionId=${sectionId}`
    return mount(createElement(StickyApp))
  }
  live.unmount = async () => {
    for (const { root, host } of roots.splice(0)) {
      await act(async () => { root.unmount() })
      host.remove()
    }
    await live.settle()
    window.location.hash = ''
    useNotesStore.setState({ notes: [], openPanes: [], activePaneId: null, activeNoteId: null, sessionPasswords: {} })
  }
  return live
}
