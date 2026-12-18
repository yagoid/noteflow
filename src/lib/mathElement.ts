// `<nf-math>`: the element every formula is in the HTML (mathMarkdown.ts mathToHtml),
// painted by itself as soon as it's in a page. So the previews, the chat, the agent
// reports and the kanban cards, which insert htmlFromMarkdown's HTML with innerHTML,
// show formulas without knowing about them; the editor's nodes use it too.
//
// Its attributes are the formula; its children, only how it looks: KaTeX's markup, or
// the source until KaTeX loads or when it can't render it. What reads an <nf-math>
// back (htmlToMarkdown, the editor's parseHTML) looks at the attributes only.

import { mathFromElement, mathSource, type MathData } from './mathMarkdown'
import { loadKatex, renderMath } from './mathRender'
import { useLanguageStore } from '../stores/languageStore'

const TAG = 'nf-math'

/** Paint `el` from its attributes. */
function paint(el: HTMLElement): void {
  const math = mathFromElement(el)
  if (!math) return
  if (!math.tex.trim()) {
    // A formula just inserted, its editor open: an empty slot.
    const slot = document.createElement('span')
    slot.className = 'nf-math-empty'
    el.replaceChildren(slot)
    return
  }
  const rendered = renderMath(math.tex, isDisplay(math))
  if (!rendered) {
    showSource(el, math)
    void loadKatex().then((ok) => { if (ok && el.isConnected) paint(el) })
  } else if (rendered.html !== null) {
    el.innerHTML = rendered.html
  } else if (!(el.hasAttribute('data-editing') && el.querySelector('.katex'))) {
    // (While it is being edited, a formula half typed stays as it last was: its editor says why.)
    const source = document.createElement('span')
    source.className = 'nf-math-error'
    source.title = rendered.error ?? useLanguageStore.getState().dict.editor.math.tooLong
    source.textContent = mathSource(math)
    el.replaceChildren(source)
  }
}

const isDisplay = (math: MathData) => 'block' in math || math.delim === '$$'

function showSource(el: HTMLElement, math: MathData | null): void {
  if (math) el.textContent = mathSource(math)
}

/**
 * Runs `read` with every formula of `els` showing its source, then paints them back:
 * what is read from the page as text (innerText, a selection) says `$x^2$`, not the
 * pieces KaTeX is made of. Synchronous, so nothing is seen.
 */
export function withMathSources<T>(els: Iterable<Element>, read: () => T): T {
  const list = Array.from(els) as HTMLElement[]
  for (const el of list) showSource(el, mathFromElement(el))
  try {
    return read()
  } finally {
    for (const el of list) paint(el)
  }
}

export const mathElementsIn = (root: ParentNode): Iterable<Element> => root.querySelectorAll(TAG)

/**
 * Copying a selection of rendered text (a preview, a chat answer) with formulas in it:
 * whole formulas, as their source. The editor writes its own clipboard.
 */
function onCopy(e: ClipboardEvent): void {
  const selection = window.getSelection()
  if (e.defaultPrevented || !e.clipboardData || !selection?.rangeCount || selection.isCollapsed) return
  if (e.target instanceof Element && e.target.closest('input, textarea')) return
  const range = selection.getRangeAt(0).cloneRange()
  const formulaAt = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest(TAG)
  const first = formulaAt(range.startContainer)
  const last = formulaAt(range.endContainer)
  if (first) range.setStartBefore(first)
  if (last) range.setEndAfter(last)
  const common = range.commonAncestorContainer
  const root = common instanceof Element ? common : common.parentElement
  const formulas = root ? Array.from(mathElementsIn(root)).filter((el) => range.intersectsNode(el)) : []
  if (!formulas.length) return
  const { text, html } = withMathSources(formulas, () => {
    selection.removeAllRanges()
    selection.addRange(range)
    const holder = document.createElement('div')
    holder.append(range.cloneContents())
    return { text: selection.toString(), html: holder.innerHTML }
  })
  e.clipboardData.setData('text/plain', text)
  e.clipboardData.setData('text/html', html)
  e.preventDefault()
}

/** Registers the element. Once per window, before anything is rendered. */
export function defineMathElement(): void {
  if (customElements.get(TAG)) return
  customElements.define(TAG, class extends HTMLElement {
    static observedAttributes = ['data-tex', 'data-delim', 'data-display', 'data-editing']
    connectedCallback() { paint(this) }
    attributeChangedCallback(_name: string, before: string | null, now: string | null) {
      if (this.isConnected && before !== now) paint(this)
    }
  })
  window.addEventListener('copy', onCopy)
}
