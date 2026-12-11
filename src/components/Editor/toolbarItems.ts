import { useCallback, useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { NodeSelection } from '@tiptap/pm/state'
import type { EditorState } from '@tiptap/pm/state'
import type { LucideIcon } from 'lucide-react'
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Highlighter,
  Code,
  Code2,
  Pilcrow,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  CheckSquare,
  Quote,
  Link,
  Undo2,
  Redo2,
  SquareKanban,
  PenTool,
  Settings,
  Pin,
  PinOff,
} from 'lucide-react'
import { convertTaskListToBoard, insertDefaultBoard, kanbanDefaultColumns, topLevelTaskList } from './kanbanCommands'
import { useT } from '../../i18n/useT'
import { insertDrawing } from './drawingCommands'
import { useDrawingEditorStore } from '../../stores/drawingEditorStore'
import { useEditorSettingsStore } from '../../stores/editorSettingsStore'
import { getWindowRole } from '../../stores/notesStore'
import { blockKindOf, type BlockAncestor, type BlockKind } from '../../lib/lineTag'

// Shared by the two forms of the formatting toolbar (Settings → Editor → Formatting toolbar):
// the row under the note title (EditorToolbar.tsx) and the folded tag beside the cursor line
// with its card (ToolbarLineTag.tsx). Same actions in both; only the layout differs.

export interface ToolItem {
  id: string
  Icon: LucideIcon
  title: string
  action: () => void
  /** A toggle (block type, mark): drawn selected and reported with aria-pressed. */
  active?: boolean
}

export interface BlockItem extends ToolItem {
  id: BlockKind
  /** Short name, for the lists that show it next to the icon. */
  name: string
}

/** The kind of line the selection starts in (a selected block node: the line it is). */
export function blockKindAt(state: EditorState): BlockKind {
  const sel = state.selection
  const $pos = sel instanceof NodeSelection ? sel.$from : sel.$head
  const ancestors: BlockAncestor[] = []
  if (sel instanceof NodeSelection) ancestors.push({ type: sel.node.type.name, level: sel.node.attrs.level })
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d)
    ancestors.push({ type: node.type.name, level: node.attrs.level })
  }
  return blockKindOf(ancestors)
}

// Act on mousedown (+ preventDefault: the editor keeps its focus and selection, so the
// folded tag never steals it) and on a click with detail === 0, what Enter/Space on a
// focused button produce. A mouse click's later onClick has detail ≥ 1 and is ignored.
// Same rules as TableButton / SnippetsButton.
export const fromKeyboard = (e: React.MouseEvent) => e.detail === 0
export const pressProps = (action: () => void) => ({
  onMouseDown: (e: React.MouseEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    action()
  },
  onClick: (e: React.MouseEvent) => { if (fromKeyboard(e)) action() },
})

/** The URL field of the link button, shared by both forms of the toolbar (LinkField). */
export interface LinkInput {
  open: boolean
  url: string
  setUrl: (url: string) => void
  start: () => void
  commit: () => void
  cancel: () => void
}

function useLinkInput(editor: Editor): LinkInput {
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  return {
    open,
    url,
    setUrl,
    start: () => {
      setUrl(editor.getAttributes('link').href ?? '')
      setOpen(true)
    },
    commit: () => {
      const href = url.trim()
      if (href) editor.chain().focus().setLink({ href }).run()
      else editor.chain().focus().unsetLink().run()
      setOpen(false)
      setUrl('')
    },
    cancel: () => {
      setOpen(false)
      setUrl('')
      editor.chain().focus().run()
    },
  }
}

/**
 * Every action of the toolbar, read at render (the editor re-renders it on each transaction).
 * Table and snippets are their own components (TableButton, SnippetsButton): they're placed
 * by the surfaces, at the two ends of the Insert group.
 */
export function useToolbarItems(editor: Editor) {
  const t = useT()
  const tb = t.editor.toolbar
  const link = useLinkInput(editor)
  const setToolbarMode = useEditorSettingsStore((s) => s.setToolbarMode)
  // A drawing needs the canvas: only where this window can open it (not in a sticky).
  const canDraw = useDrawingEditorStore((s) => s.available)
  // A linked note's plain-Markdown schema (editorExtensions.ts) has no underline,
  // highlight nor kanban board: their buttons go with them.
  const { marks, nodes } = editor.schema
  // Inside a top-level task list the kanban button converts it (as the `/` menu does).
  const inTaskList = topLevelTaskList(editor) !== null
  const kind = blockKindAt(editor.state)
  const chain = () => editor.chain().focus()

  const block = (id: BlockKind, Icon: LucideIcon, title: string, action: () => void): BlockItem =>
    ({ id, Icon, title, name: tb.blockNames[id], action, active: kind === id })

  // Pressing the current type again turns the line back into text (the toggles do that).
  const blocks: BlockItem[] = [
    block('paragraph', Pilcrow, tb.paragraph, () => chain().clearNodes().run()),
    block('h1', Heading1, tb.heading1, () => chain().toggleHeading({ level: 1 }).run()),
    block('h2', Heading2, tb.heading2, () => chain().toggleHeading({ level: 2 }).run()),
    block('h3', Heading3, tb.heading3, () => chain().toggleHeading({ level: 3 }).run()),
    block('bullet', List, tb.bulletList, () => chain().toggleBulletList().run()),
    block('ordered', ListOrdered, tb.orderedList, () => chain().toggleOrderedList().run()),
    block('task', CheckSquare, tb.taskList, () => chain().toggleTaskList().run()),
    block('quote', Quote, tb.blockquote, () => chain().toggleBlockquote().run()),
    block('code', Code2, tb.codeBlock, () => chain().toggleCodeBlock().run()),
  ]

  const formatting: ToolItem[] = [
    { id: 'bold', Icon: Bold, title: tb.bold, action: () => chain().toggleBold().run(), active: editor.isActive('bold') },
    { id: 'italic', Icon: Italic, title: tb.italic, action: () => chain().toggleItalic().run(), active: editor.isActive('italic') },
    ...(marks.underline ? [{
      id: 'underline', Icon: Underline, title: tb.underline,
      action: () => chain().toggleUnderline().run(), active: editor.isActive('underline'),
    }] : []),
    { id: 'strike', Icon: Strikethrough, title: tb.strikethrough, action: () => chain().toggleStrike().run(), active: editor.isActive('strike') },
    ...(marks.highlight ? [{
      id: 'highlight', Icon: Highlighter, title: tb.highlight,
      action: () => chain().toggleHighlight().run(), active: editor.isActive('highlight'),
    }] : []),
    { id: 'code', Icon: Code, title: tb.inlineCode, action: () => chain().toggleCode().run(), active: editor.isActive('code') },
    {
      id: 'link', Icon: Link, title: tb.insertLink, active: editor.isActive('link'),
      action: () => {
        if (editor.isActive('link')) chain().unsetLink().run()
        else link.start()
      },
    },
  ]

  // Between the table button and the snippets one, which the surfaces place around these.
  const insert: ToolItem[] = [
    ...(nodes.kanbanBoard ? [{
      id: 'kanban', Icon: SquareKanban,
      title: inTaskList ? t.editor.slash.convertToKanban : tb.insertKanban,
      action: () => {
        if (inTaskList) convertTaskListToBoard(editor, kanbanDefaultColumns(t))
        else insertDefaultBoard(editor, kanbanDefaultColumns(t))
      },
    }] : []),
    // Same command as `/draw`: inserts the block and opens the canvas.
    ...(nodes.drawingBlock && canDraw ? [{
      id: 'drawing', Icon: PenTool, title: tb.insertDrawing, action: () => insertDrawing(editor),
    }] : []),
  ]

  // `pinned`: the form showing them (the row folds the toolbar, the folded card pins it).
  const quiet = (pinned: boolean): ToolItem[] => [
    { id: 'undo', Icon: Undo2, title: tb.undo, action: () => chain().undo().run() },
    { id: 'redo', Icon: Redo2, title: tb.redo, action: () => chain().redo().run() },
    // Shortcut to Settings → Editor. Only the main window mounts the Settings modal
    // (TitleBar listens to 'noteflow:open-settings'): a section window has none to open.
    ...(getWindowRole() === 'main' ? [{
      id: 'settings', Icon: Settings, title: tb.editorSettings,
      action: () => window.dispatchEvent(new CustomEvent('noteflow:open-settings', { detail: { section: 'editor' } })),
    }] : []),
    pinned
      ? { id: 'pin', Icon: PinOff, title: tb.fold, action: () => setToolbarMode('folded') }
      : { id: 'pin', Icon: Pin, title: tb.pin, action: () => setToolbarMode('pinned') },
  ]

  return { kind, blocks, formatting, insert, quiet, link }
}

/**
 * Open on hover after `openDelay`, close `closeDelay` after leaving (moving between the
 * trigger and its panel doesn't flicker), as the floating TOC does (EditorToc.tsx). Never opens
 * while a mouse button is down: dragging a text selection past the trigger mustn't pop it.
 */
export function useHoverOpen(openDelay: number, closeDelay: number) {
  const [open, setOpenState] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pressedRef = useRef(false)

  const clear = () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = null
  }
  const setOpen = useCallback((next: boolean) => { clear(); setOpenState(next) }, [])
  const hover = useCallback((next: boolean) => {
    clear()
    if (next && pressedRef.current) return
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      setOpenState(next)
    }, next ? openDelay : closeDelay)
  }, [openDelay, closeDelay])

  useEffect(() => {
    const down = () => { pressedRef.current = true }
    const up = () => { pressedRef.current = false }
    document.addEventListener('mousedown', down, true)
    document.addEventListener('mouseup', up, true)
    return () => {
      clear()
      document.removeEventListener('mousedown', down, true)
      document.removeEventListener('mouseup', up, true)
    }
  }, [])

  return { open, setOpen, hover }
}
