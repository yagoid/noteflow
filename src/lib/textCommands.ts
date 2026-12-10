// What the right-click menu over text acts on and how it runs its commands (the pure
// part, what it offers, is in textContextMenu.ts). Cut / copy / paste are Chromium's own
// editing commands, asked to main: the same events as Ctrl+X / C / V, so every paste rule
// (tables, images, markdown) and the undo history are theirs too. Decisions:
// `.agents/context/editor/editing.md` § "Menú de texto (botón derecho)".

import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { isEditorWidgetTarget } from './editorFocus'
import { wholeEditorTextForClipboard } from './sectionClipboard'
import { isTextField, pointInRects, type TextMenuCommand, type TextMenuTarget } from './textContextMenu'

type Field = HTMLInputElement | HTMLTextAreaElement

/** What a text menu acts on. */
export type TextOwner =
  | { kind: 'editor'; editor: Editor }
  | { kind: 'field'; field: Field }
  /** `whole`: the block "Copy all" takes (a chat answer); null = only the selection. */
  | { kind: 'text'; whole: HTMLElement | null }

export interface TextMenuContext {
  owner: TextOwner
  target: TextMenuTarget
  /** The link under the pointer. */
  link: string | null
  x: number
  y: number
}

export function textFieldOf(target: EventTarget | null): Field | null {
  return target instanceof HTMLElement && isTextField(target) ? target as Field : null
}

function fieldHasSelection(field: Field): boolean {
  // email / number inputs don't expose theirs: Chromium's selection has its text.
  if (field.selectionStart === null) return document.activeElement === field && !!window.getSelection()?.toString()
  return field.selectionStart !== field.selectionEnd
}

function editorOf(el: Element): Editor | null {
  // The live editor's root, not the static HTML that reuses its class (chat, previews).
  for (let dom = el.closest('.ProseMirror'); dom; dom = dom.parentElement?.closest('.ProseMirror') ?? null) {
    const editor = (dom as Element & { editor?: Editor }).editor
    if (editor && !editor.isDestroyed) return editor
  }
  return null
}

function editorHasSelection(editor: Editor): boolean {
  const { selection } = editor.state
  if (!editor.isEditable) {
    const sel = window.getSelection()
    return !!sel && !sel.isCollapsed && editor.view.dom.contains(sel.anchorNode)
  }
  // A right press has just moved the caret: ProseMirror may not have read it yet.
  if (selection instanceof TextSelection && editor.view.hasFocus()) return !window.getSelection()?.isCollapsed
  return !selection.empty
}

/** What a right click (or the menu key) at `el` acts on, or null: no text there. */
export function textMenuContext(el: Element, x: number, y: number, byKeyboard = false): TextMenuContext | null {
  // The drawing canvas has its own menu.
  if (el.closest('.excalidraw')) return null
  const field = textFieldOf(el)
  if (field) {
    return {
      owner: { kind: 'field', field },
      target: {
        kind: 'field', editable: !field.readOnly, hasSelection: fieldHasSelection(field),
        hasContent: field.value !== '', secret: field.type === 'password',
      },
      link: null, x, y,
    }
  }
  const href = el.closest('a[href]')?.getAttribute('href') ?? ''
  const link = /^(https?:|mailto:)/i.test(href) ? href : null
  const editor = isEditorWidgetTarget(el) ? null : editorOf(el)
  if (editor) {
    return {
      owner: { kind: 'editor', editor },
      target: {
        kind: 'editor', editable: editor.isEditable, hasSelection: editorHasSelection(editor),
        hasContent: !editor.isEmpty, link: !!link, image: el.closest('.nf-image') !== null,
      },
      link, x, y,
    }
  }
  const sel = window.getSelection()
  const selected = !!sel && sel.rangeCount > 0 && !sel.isCollapsed && sel.toString().trim() !== ''
    && (byKeyboard || pointInRects(x, y, sel.getRangeAt(0).getClientRects()))
  const whole = el.closest<HTMLElement>('.chat-md')
  if (!selected && !whole && !link) return null
  return {
    owner: { kind: 'text', whole },
    target: { kind: 'text', editable: false, hasSelection: selected, hasContent: !!whole?.innerText.trim(), link: !!link },
    link, x, y,
  }
}

/** Put `text` (and `html`) on the clipboard without touching the selection or the focus. */
function writeClipboard(text: string, html?: string): void {
  let done = false
  const onCopy = (e: ClipboardEvent) => {
    e.preventDefault()
    e.stopImmediatePropagation()
    e.clipboardData?.setData('text/plain', text)
    if (html) e.clipboardData?.setData('text/html', html)
    done = true
  }
  window.addEventListener('copy', onCopy, true)
  try { document.execCommand('copy') } finally { window.removeEventListener('copy', onCopy, true) }
  if (!done) void navigator.clipboard.writeText(text)
}

function copyAll(owner: TextOwner): void {
  if (owner.kind === 'field') writeClipboard(owner.field.value)
  else if (owner.kind === 'text') {
    if (owner.whole) writeClipboard(owner.whole.innerText, owner.whole.innerHTML)
  } else {
    const { view, state: { doc } } = owner.editor
    const { dom } = view.serializeForClipboard(doc.slice(0, doc.content.size))
    // The clipboard text serializer looks at the current selection, even for this full slice.
    writeClipboard(wholeEditorTextForClipboard(doc), dom.innerHTML)
  }
}

/** Give the focus back to the editor / field if it lost it (its selection is kept). */
function focusOwner(owner: TextOwner): void {
  if (owner.kind === 'editor') {
    if (!owner.editor.view.hasFocus()) owner.editor.view.focus()
  } else if (owner.kind === 'field' && document.activeElement !== owner.field) {
    owner.field.focus({ preventScroll: true })
  }
}

/** Cut / copy / paste in the live editor, as its keyboard shortcut does. */
export function runEditorClipboard(editor: Editor, command: 'cut' | 'copy' | 'paste'): void {
  focusOwner({ kind: 'editor', editor })
  window.noteflow.editCommand(command)
}

export function runTextCommand(ctx: TextMenuContext, command: TextMenuCommand): void {
  const { owner } = ctx
  if (owner.kind === 'editor' && owner.editor.isDestroyed) return
  if (owner.kind === 'field' && !owner.field.isConnected) return
  if (command === 'copyLink') return writeClipboard(ctx.link?.replace(/^mailto:/i, '') ?? '')
  if (command === 'copyImage') return window.noteflow.copyImageAt(ctx.x, ctx.y)
  if (command === 'copyAll') return copyAll(owner)
  focusOwner(owner)
  if (command !== 'selectAll') return window.noteflow.editCommand(command)
  if (owner.kind === 'field') owner.field.select()
  else if (owner.kind === 'editor') owner.editor.commands.selectAll()
}
