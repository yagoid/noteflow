import { Node, type NodeConfig, type NodeViewRenderer } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { asInlineMath, mathAttributes, mathFromElement, mathSource, type MathData, type MathDelim } from '../../lib/mathMarkdown'

// LaTeX formulas (lib/mathMarkdown.ts): atoms whose `tex` is the source exactly as
// the markdown has it. Their HTML is the one htmlFromMarkdown writes, `<nf-math>`,
// with the formula in its attributes. Same nodes in linked notes: `$` is the
// syntax of Obsidian and GitHub, not NoteFlow's own.
//
// On screen each one is that same element, which paints itself (lib/mathElement.ts);
// typing, selecting and editing them: MathEditing.ts and MathPopover.tsx.

export const MATH_INLINE_NODE_NAME = 'mathInline'
export const MATH_BLOCK_NODE_NAME = 'mathBlock'

/** The formula a node is. */
export const mathOfNode = (node: ProseMirrorNode): MathData => (node.type.name === MATH_BLOCK_NODE_NAME
  ? { tex: node.attrs.tex as string, block: true }
  : { tex: node.attrs.tex as string, delim: node.attrs.delim as MathDelim })

const FORMULA_SELECTOR = 'nf-math, .katex-display, .katex, math'
// Where a block formula pasted from a page stays inline, as `$$…$$`: no block fits there.
const INLINE_ONLY = 'li, td, th, h1, h2, h3, h4, h5, h6'

/** The formula an element of pasted or saved HTML is, as the block or the inline node takes it. */
function formulaOf(el: HTMLElement, block: boolean): MathData | null {
  const math = mathFromElement(el)
  if (!math) return null
  const isBlock = 'block' in math && (el.tagName.toLowerCase() === 'nf-math' || !el.closest(INLINE_ONLY))
  if (isBlock !== block) return null
  return block ? math : asInlineMath(math)
}

const positions = new WeakMap<Element, () => number | undefined>()

/** Where the formula shown at `target` (its element or anything inside) is in the document. */
export function mathPosOf(target: EventTarget | null): number | null {
  const dom = target instanceof Element ? target.closest('nf-math') : null
  return (dom && positions.get(dom)?.()) ?? null
}

// Plain DOM, not React: a note can have hundreds. The element is kept while its formula
// changes, so editing one repaints it in place.
const formulaView: NodeViewRenderer = ({ node, decorations, getPos }) => {
  const dom = document.createElement('nf-math')
  dom.setAttribute('spellcheck', 'false')
  positions.set(dom, getPos as () => number | undefined)
  const show = (shown: ProseMirrorNode, decos: typeof decorations) => {
    const attrs = mathAttributes(mathOfNode(shown))
    for (const [name, value] of Object.entries(attrs)) if (dom.getAttribute(name) !== value) dom.setAttribute(name, value)
    dom.toggleAttribute('data-editing', decos.some((d) => (d.spec as { mathEditing?: boolean }).mathEditing === true))
  }
  show(node, decorations)
  return {
    dom,
    update: (next, decos) => {
      if (next.type !== node.type) return false
      show(next, decos)
      return true
    },
    // Its children are the element's own.
    ignoreMutation: () => true,
  }
}

const shared = (name: string, block: boolean): Pick<NodeConfig, 'parseHTML' | 'renderHTML' | 'renderText' | 'extendNodeSchema' | 'addNodeView'> => ({
  addNodeView() {
    return formulaView
  },
  parseHTML() {
    return [{
      tag: FORMULA_SELECTOR,
      getAttrs: (el: HTMLElement | string) => (typeof el !== 'string' && formulaOf(el, block) ? null : false),
    }]
  },
  renderHTML({ node }) {
    const math = mathOfNode(node)
    return ['nf-math', mathAttributes(math), mathSource(math)]
  },
  renderText(props) {
    // TipTap's input rules also ask for it, without a `range`, and take the length of the
    // text as positions in the document: with the source, closing a `**bold**` around a
    // formula would format (and delete) the wrong text.
    return 'range' in props ? mathSource(mathOfNode(props.node)) : '\uFFFC'
  },
  // ProseMirror's own text of a leaf: `textContent` of a heading or a task with a
  // formula keeps it (the index, the agent's prompt).
  extendNodeSchema(extension) {
    return extension.name === name ? { leafText: (node: ProseMirrorNode) => mathSource(mathOfNode(node)) } : {}
  },
})

const texAttribute = (block: boolean) => ({
  default: '',
  rendered: false,
  parseHTML: (el: HTMLElement) => formulaOf(el, block)?.tex ?? '',
})

/** `$…$`, `` $`…`$ `` or `$$…$$` inside a text: `delim` is the one it was read with. `tex` has no line breaks. */
export const MathInline = Node.create({
  name: MATH_INLINE_NODE_NAME,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  ...shared(MATH_INLINE_NODE_NAME, false),
  addAttributes() {
    return {
      tex: texAttribute(false),
      delim: {
        default: '$' as MathDelim,
        rendered: false,
        parseHTML: (el: HTMLElement) => {
          const math = formulaOf(el, false)
          return math && 'delim' in math ? math.delim : '$'
        },
      },
    }
  },
})

/** A `$$` block. `tex` is everything between the two `$$`, line breaks included. */
export const MathBlock = Node.create({
  name: MATH_BLOCK_NODE_NAME,
  group: 'block',
  atom: true,
  selectable: true,
  ...shared(MATH_BLOCK_NODE_NAME, true),
  addAttributes() {
    return { tex: texAttribute(true) }
  },
})
