import type { Node as PMNode } from '@tiptap/pm/model'
import { mapLineThroughChange, mapOffsetInLine } from '../../lib/externalContentSync'
import { mathBlockTex, mathSource, sameStoredTex } from '../../lib/mathMarkdown'
import { MATH_BLOCK_NODE_NAME, MATH_INLINE_NODE_NAME, mathOfNode } from './MathNodes'

// Which formula of a document replaced from outside (a sync, an agent, an undo) is the one
// that was being edited. Why it can't be just the mapped position:
// `.agents/context/editor/math.md` § "La fórmula abierta cuando la nota cambia".

/** A formula in the text of its line. */
interface Spot { pos: number; offset: number; source: string; node: PMNode }

/** A text block, or a formula block: its text, with the source of its formulas in it. */
interface Line { pos: number; node: PMNode; text: string; spots: Spot[] }

const sourceOf = (node: PMNode) => ((node.attrs.tex as string).trim() ? mathSource(mathOfNode(node)) : '')

function lineOf(node: PMNode, pos: number): Line {
  if (node.type.name === MATH_BLOCK_NODE_NAME) {
    const source = sourceOf(node)
    return { pos, node, text: source, spots: [{ pos, offset: 0, source, node }] }
  }
  const spots: Spot[] = []
  let text = ''
  node.forEach((child, offset) => {
    const math = child.type.name === MATH_INLINE_NODE_NAME
    // (Two spaces in a row come back from the markdown with a non-breaking one.)
    const source = math ? sourceOf(child) : child.text?.replace(/\u00a0/g, ' ') ?? '\uFFFC'
    if (math) spots.push({ pos: pos + 1 + offset, offset: text.length, source, node: child })
    text += source
  })
  return { pos, node, text, spots }
}

function linesOf(doc: PMNode): Line[] {
  const out: Line[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock && node.type.name !== MATH_BLOCK_NODE_NAME) return true
    out.push(lineOf(node, pos))
    return false
  })
  return out
}

/** The same formula as the note keeps it: what its markdown may have respelled apart. */
export const isSameFormula = (a: PMNode, b: PMNode): boolean => a.type === b.type
  && (a.type.name === MATH_BLOCK_NODE_NAME
    ? mathBlockTex(a.attrs.tex as string) === mathBlockTex(b.attrs.tex as string)
    : sameStoredTex(a.attrs.tex as string, b.attrs.tex as string))

/** Where the formula at `pos` of `before` is in `after`; null when it isn't there any more. */
export function locateFormula(before: PMNode, after: PMNode, pos: number): number | null {
  const a = linesOf(before)
  const b = linesOf(after)
  const index = a.findIndex((line) => line.spots.some((spot) => spot.pos === pos))
  if (index < 0) return null
  const textsA = a.map((line) => line.text)
  const textsB = b.map((line) => line.text)
  const { index: at, like } = mapLineThroughChange(textsA, textsB, index)
  if (!like || at >= b.length || a[index].node.type !== b[at].node.type) return null
  // The most alike of what is left may still be another one, whose own line it was.
  if (textsA[index] !== textsB[at] && mapLineThroughChange(textsB, textsA, at).index !== index) return null
  const from = a[index]
  const to = b[at]
  const spot = from.spots.find((s) => s.pos === pos)!
  const same = to.spots.filter((s) => isSameFormula(s.node, spot.node))
  if (same.length === 1 && from.spots.filter((s) => isSameFormula(s.node, spot.node)).length === 1) return same[0].pos
  const offset = mapOffsetInLine(from.text, to.text, spot.offset)
  const mapped = same.find((s) => s.offset === offset)
  if (mapped) return mapped.pos
  // The same line but for its TeX: this one, changed.
  const rest = from.text.slice(spot.offset + spot.source.length)
  return to.spots.find((s) => s.offset === spot.offset
    && to.text.slice(0, s.offset) === from.text.slice(0, spot.offset)
    && to.text.slice(s.offset + s.source.length) === rest)?.pos ?? null
}
