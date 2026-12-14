// Spell check in the note editor: what the checker must leave alone. Chromium checks the
// whole editable text; the editor (components/Editor/SpellcheckScope.ts) turns it off with
// `spellcheck="false"` decorations on code, links, URLs and e-mail addresses, and on the
// text blocks written in a language the active dictionaries don't cover
// (lib/spellcheckLanguage.ts). Context: `.agents/context/editor/spellcheck.md`.

import type { Node as PMNode } from '@tiptap/pm/model'
import {
  addLangStats, blockSpellchecked, emptyLangStats, langStatsOf, langVerdict, type LangStats,
} from './spellcheckLanguage'

/** A range the checker skips: a whole node (`block`) or a run of text. */
export interface SpellcheckSkip {
  from: number
  to: number
  block: boolean
}

interface BlockInfo {
  stats: LangStats
  /** Offsets in the block's content of code, links, URLs and addresses. */
  skips: [number, number][]
}

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi
const SKIPPED_MARKS = new Set(['code', 'link'])
const LEAF = '￼'

// Nodes are immutable and an edit keeps the untouched ones: a walk only reads the changed blocks.
const blockCache = new WeakMap<PMNode, BlockInfo>()

function blockInfo(block: PMNode): BlockInfo {
  const cached = blockCache.get(block)
  if (cached) return cached
  // One char per position of the content, so a string index is an offset in the block.
  let text = ''
  const skips: [number, number][] = []
  block.forEach((child, offset) => {
    if (child.isText) {
      if (child.marks.some((m) => SKIPPED_MARKS.has(m.type.name))) skips.push([offset, offset + child.nodeSize])
      text += child.text
    } else {
      text += LEAF.repeat(child.nodeSize)
    }
  })
  for (const m of text.matchAll(URL_RE)) skips.push([m.index, m.index + m[0].length])
  // What the language guess reads: the prose, without what is skipped anyway.
  let prose = text
  for (const [from, to] of skips) prose = prose.slice(0, from) + ' '.repeat(to - from) + prose.slice(to)
  const info = { stats: langStatsOf(prose.replaceAll(LEAF, ' ')), skips: mergeRanges(skips) }
  blockCache.set(block, info)
  return info
}

function mergeRanges(ranges: [number, number][]): [number, number][] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  for (const r of sorted) {
    const last = out[out.length - 1]
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
    else out.push([r[0], r[1]])
  }
  return out
}

/**
 * The ranges of `doc` the checker skips. `covered`: the base languages of the active
 * dictionaries, or null to skip no text for its language (the system detects it, or the
 * dictionaries aren't known yet).
 */
export function spellcheckSkips(doc: PMNode, covered: ReadonlySet<string> | null): SpellcheckSkip[] {
  const blocks: { pos: number; node: PMNode; info: BlockInfo }[] = []
  const skips: SpellcheckSkip[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    if (node.type.spec.code) skips.push({ from: pos, to: pos + node.nodeSize, block: true })
    else blocks.push({ pos, node, info: blockInfo(node) })
    return false
  })
  const section = covered ? langVerdict(blocks.reduce((all, b) => addLangStats(all, b.info.stats), emptyLangStats()), covered) : 'unknown'
  for (const { pos, node, info } of blocks) {
    if (covered && !blockSpellchecked(langVerdict(info.stats, covered), section)) {
      skips.push({ from: pos, to: pos + node.nodeSize, block: true })
      continue
    }
    for (const [from, to] of info.skips) skips.push({ from: pos + 1 + from, to: pos + 1 + to, block: false })
  }
  return skips.sort((a, b) => a.from - b.from)
}
