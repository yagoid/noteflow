import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Editor, EditorEvents } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { useT } from '../../i18n/useT'
import { OWN_KEYS_PROPS } from '../../lib/keyScope'
import { hasOpenOverlay } from '../../lib/overlays'
import { oneLineTex } from '../../lib/mathMarkdown'
import { loadKatex, renderMath } from '../../lib/mathRender'
import { MATH_BLOCK_NODE_NAME } from './MathNodes'
import { isSameFormula } from './locateFormula'
import { changeFormula, fieldTextOf, leaveFormula, openFormulaOf, opensOrCloses, withoutDelimiters, type OpenFormula } from './MathEditing'

/**
 * The field of the formula being edited (MathEditing.ts says which), under it. The formula
 * in the note is the preview: every keystroke goes to the document, so there is no draft
 * to save or lose. One for the whole editor, mounted by Editor.tsx.
 */
export function MathPopover({ editor }: { editor: Editor }) {
  const [shown, setShown] = useState<{ open: OpenFormula; node: PMNode } | null>(null)
  useEffect(() => {
    let wasOpen = false
    const read = (event?: EditorEvents['transaction']) => {
      const open = openFormulaOf(editor.state)
      // Its formula is gone (a sync): the focus isn't lost with the field. Unless what is
      // selected then is a node (followFormula): the next key would replace it.
      if (!open && wasOpen && event && !opensOrCloses(event.transaction)
        && editor.state.selection instanceof TextSelection && document.activeElement?.closest('.math-popover')) editor.view.focus()
      wasOpen = open !== null
      const node = open && editor.state.doc.nodeAt(open.pos)
      setShown((prev) => (!open || !node ? null : prev?.open === open && prev.node === node ? prev : { open, node }))
    }
    read()
    editor.on('transaction', read)
    return () => { editor.off('transaction', read) }
  }, [editor])
  // Keyed by the session: every opening starts from the formula's text.
  return shown && createPortal(
    <MathField key={shown.open.session} editor={editor} open={shown.open} node={shown.node} />,
    document.body,
  )
}

const GAP = 6
const MARGIN = 8

/** Where the box goes: under what is drawn of the formula (a block, centred), or over it when there is more room. */
function place(box: HTMLElement, formula: HTMLElement, block: boolean): void {
  const drawn = (formula.querySelector('.katex-html') ?? formula.firstElementChild ?? formula).getBoundingClientRect()
  const { offsetWidth: width, offsetHeight: height } = box
  const below = drawn.bottom + GAP
  const fits = below + height <= window.innerHeight - MARGIN
  const top = fits || drawn.top < window.innerHeight - drawn.bottom ? below : drawn.top - GAP - height
  const column = formula.getBoundingClientRect()
  const left = block ? column.left + (column.width - width) / 2 : drawn.left - MARGIN
  const within = (v: number, max: number) => Math.max(MARGIN, Math.min(v, max - MARGIN))
  box.style.top = `${within(top, window.innerHeight - height)}px`
  box.style.left = `${within(left, window.innerWidth - width)}px`
}

function MathField({ editor, open, node }: { editor: Editor; open: OpenFormula; node: PMNode }) {
  const t = useT()
  const block = node.type.name === MATH_BLOCK_NODE_NAME
  const boxRef = useRef<HTMLDivElement>(null)
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState(() => fieldTextOf(node))

  // The formula changed from outside the field (an undo, a sync): it shows the new one. Its
  // own changes don't come back, nor how the note spells them, or what the formula can't hold
  // yet (a last `\`, a space) would move the caret.
  const tex = node.attrs.tex as string
  const [known, setKnown] = useState(node)
  if (known !== node) {
    setKnown(node)
    if (!isSameFormula(known, node)) setText(fieldTextOf(node))
  }

  // Re-read when KaTeX loads (the first formula of the window).
  const [, setReady] = useState(false)
  useEffect(() => {
    let mounted = true
    void loadKatex().then((ok) => { if (ok && mounted) setReady(true) })
    return () => { mounted = false }
  }, [])
  const rendered = tex.trim() ? renderMath(tex, block || node.attrs.delim === '$$') : null
  const error = rendered?.html === null ? (rendered.error ?? t.editor.math.tooLong) : null

  const leave = useCallback((to: Parameters<typeof leaveFormula>[1]) => leaveFormula(editor.view, to), [editor])

  useLayoutEffect(() => {
    const field = fieldRef.current
    if (!field) return
    const focus = () => field.focus({ preventScroll: true })
    focus()
    field.setSelectionRange(field.value.length, field.value.length)
    // Again a frame later: a command that inserted the formula gives the focus to the editor then.
    const frame = requestAnimationFrame(focus)
    return () => cancelAnimationFrame(frame)
  }, [])

  const formulaDom = () => {
    const now = editor.isDestroyed ? null : openFormulaOf(editor.state)
    const dom = now && editor.view.nodeDOM(now.pos)
    return dom instanceof HTMLElement ? dom : null
  }
  useLayoutEffect(() => {
    const box = boxRef.current
    const formula = formulaDom()
    if (!box || !formula) return
    const update = () => place(box, formula, block)
    update()
    // Either can grow: the field with its text, the formula with its drawing.
    const observer = new ResizeObserver(update)
    observer.observe(box)
    observer.observe(formula)
    window.addEventListener('scroll', update, { capture: true, passive: true })
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', update, { capture: true })
      window.removeEventListener('resize', update)
    }
  })

  // A press outside closes it, and goes on to do its thing. On the formula itself, nothing.
  useEffect(() => {
    const onPress = (e: MouseEvent) => {
      const target = e.target as Element
      if (boxRef.current?.contains(target) || target.closest?.('[role="menu"], [data-overlay]')) return
      if (formulaDom()?.contains(target)) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      leave(null)
    }
    document.addEventListener('mousedown', onPress, true)
    return () => document.removeEventListener('mousedown', onPress, true)
  })

  // The focus went somewhere else by itself (a dialog, another editor). Not when the window
  // loses it, nor to the menu of a right click on the field.
  const onBlur = () => {
    setTimeout(() => {
      const field = fieldRef.current
      if (field?.isConnected && document.hasFocus() && document.activeElement !== field && !hasOpenOverlay()) leave(null)
    })
  }

  const change = (value: string) => {
    let next = withoutDelimiters(value)
    if (!block) next = oneLineTex(next)
    setText(next)
    // Where the formula is now: the note may have changed since it was drawn.
    const now = openFormulaOf(editor.state)
    if (now?.session !== open.session) return
    changeFormula(editor.view, now.pos, next)
    setKnown(editor.state.doc.nodeAt(now.pos)!)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return
    const { selectionStart, selectionEnd, value } = e.currentTarget
    const plain = !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey
    const caretAt = (at: number) => plain && selectionStart === at && selectionEnd === at
    let to: Parameters<typeof leaveFormula>[1] | undefined
    if (e.key === 'Enter' && (!block || e.ctrlKey || e.metaKey)) to = 'after'
    else if (e.key === 'Escape') to = 'on'
    else if (e.key === 'Tab') to = e.shiftKey ? 'before' : 'after'
    else if (e.key === 'ArrowLeft' && caretAt(0)) to = 'before'
    else if (e.key === 'ArrowRight' && caretAt(value.length)) to = 'after'
    else if (e.key === 'Backspace' && value === '') to = 'before'
    if (to === undefined) return
    e.preventDefault()
    e.stopPropagation()
    leave(to)
  }

  return (
    <div ref={boxRef} className="math-popover" {...OWN_KEYS_PROPS}>
      <textarea
        ref={fieldRef}
        value={text}
        rows={1}
        spellCheck={false}
        autoComplete="off"
        placeholder="LaTeX"
        aria-label={t.editor.math.field}
        aria-invalid={error !== null}
        onChange={(e) => change(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      />
      {error !== null && <div className="math-popover-error" role="status">{error}</div>}
    </div>
  )
}
