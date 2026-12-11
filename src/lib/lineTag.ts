// The folded formatting toolbar (components/Editor/ToolbarLineTag.tsx): a tag in the left
// margin, level with the cursor line, that names the kind of line and opens a card with the
// toolbar. Pure parts: which kind of line the cursor is in, its glyph and tone, and where the
// card goes.

/** The kind of line, as the toolbar converts it (one per entry of its list of blocks). */
export type BlockKind = 'paragraph' | 'h1' | 'h2' | 'h3' | 'bullet' | 'ordered' | 'task' | 'quote' | 'code'

/** A node around the cursor: its type name and, for a heading, its level. */
export interface BlockAncestor {
  type: string
  level?: number
}

/**
 * The kind of line of the cursor, from its ancestors listed innermost first: the closest
 * heading, code block, list or quote decides (a heading inside a list item is a heading; a
 * bullet list nested in a task is a bullet). Anything else is plain text (a paragraph, a
 * table cell, a selected image).
 */
export function blockKindOf(ancestors: readonly BlockAncestor[]): BlockKind {
  for (const node of ancestors) {
    switch (node.type) {
      case 'heading': return node.level === 1 ? 'h1' : node.level === 2 ? 'h2' : 'h3'
      case 'codeBlock': return 'code'
      case 'bulletList': return 'bullet'
      case 'orderedList': return 'ordered'
      case 'taskList': return 'task'
      case 'blockquote': return 'quote'
    }
  }
  return 'paragraph'
}

/** What the tag says for each kind of line (literal: a glyph, not a word to translate). */
export const LINE_TAG_GLYPH: Record<BlockKind, string> = {
  paragraph: '¶', h1: 'H1', h2: 'H2', h3: 'H3', bullet: '•', ordered: '1.', task: '☐', quote: '❝', code: '</>',
}

/** The colour family of the tag's edge line: headings, lists (tasks and quotes too), code, text. */
export type LineTone = 'heading' | 'list' | 'code' | 'text'

export function lineTone(kind: BlockKind): LineTone {
  switch (kind) {
    case 'h1': case 'h2': case 'h3': return 'heading'
    case 'bullet': case 'ordered': case 'task': case 'quote': return 'list'
    case 'code': return 'code'
    default: return 'text'
  }
}

/** Gap (px) kept between the card and the edges of the editor area. */
export const CARD_EDGE = 6

export interface CardPlacementInput {
  /** The tag's box, in the editor area's coordinates. */
  tagTop: number
  tagLeft: number
  tagWidth: number
  tagHeight: number
  cardWidth: number
  cardHeight: number
  /** The editor area the card must stay inside. */
  areaWidth: number
  areaHeight: number
}

/**
 * Where the card opens: under the tag; if it doesn't fit below, above it; if it fits neither
 * way, beside it (to its right), centred on it as far as the area allows. Always inside the
 * area horizontally. The card overlays the text: nothing moves to make room.
 */
export function placeLineCard(i: CardPlacementInput): { top: number; left: number } {
  let top = i.tagTop + i.tagHeight + 5
  let left = i.tagLeft
  if (top + i.cardHeight > i.areaHeight - CARD_EDGE) {
    if (i.tagTop - i.cardHeight - CARD_EDGE >= CARD_EDGE) {
      top = i.tagTop - i.cardHeight - CARD_EDGE
    } else {
      top = Math.max(CARD_EDGE, Math.min(i.tagTop - i.cardHeight / 2, i.areaHeight - i.cardHeight - CARD_EDGE))
      left = i.tagLeft + i.tagWidth + CARD_EDGE
    }
  }
  left = Math.max(CARD_EDGE, Math.min(left, i.areaWidth - i.cardWidth - CARD_EDGE))
  return { top, left }
}
