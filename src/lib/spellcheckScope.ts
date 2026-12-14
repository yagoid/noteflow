// Spell check in the note editor: what the checker must leave alone. Chromium checks the
// whole editable text; the editor (components/Editor/SpellcheckScope.ts) turns it off with
// `spellcheck="false"` decorations on code, links, URLs and e-mail addresses, struck text
// and done tasks, the words that are almost always names or code (nameLikeRanges), and the
// text blocks written in a language the active dictionaries don't cover
// (lib/spellcheckLanguage.ts). Context: `.agents/context/editor/spellcheck.md`.

import type { Node as PMNode } from '@tiptap/pm/model'
import { allowlisted } from './spellcheckAllowlist'
import {
  addLangStats, blockSpellchecked, dominantLanguage, emptyLangStats, langStatsOf, langVerdict, type LangStats,
} from './spellcheckLanguage'

/** A range the checker skips: a whole node (`block`) or a run of text. */
export interface SpellcheckSkip {
  from: number
  to: number
  block: boolean
}

interface BlockInfo {
  stats: LangStats
  /** Offsets in the block's content of code, links, URLs, addresses, struck text and names. */
  skips: [number, number][]
}

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gi
const SKIPPED_MARKS = new Set(['code', 'link', 'strike'])
const LEAF = '￼'

/** Runs of word characters joined by `/` or `.` with no space: `r/unixporn`, `daily.dev`, `a/b`. */
const PATH_RE = /(?<![\p{L}\p{M}\p{N}_./-])[\p{L}\p{M}\p{N}_-]+(?:[./][\p{L}\p{M}\p{N}_-]+)+/gu
const WORD_RE = /[\p{L}\p{M}\p{N}_]+/gu
/** What a sentence starts after; an inline node (a line break, an image) also counts. */
const SENTENCE_END = /[.!?:¿¡…\n￼]/u
/** What may stand between that and the first word: spaces, opening quotes and brackets, dashes. */
const SENTENCE_LEAD = /[\s([{"'«“‘‹*\-–—•]/u

/** Does the word at `index` start a sentence (or the text)? */
function startsSentence(text: string, index: number): boolean {
  let i = index - 1
  while (i >= 0 && SENTENCE_LEAD.test(text[i]) && text[i] !== '\n') i--
  return i < 0 || SENTENCE_END.test(text[i])
}

/** Languages that capitalize every noun: a capital there says nothing about a name. */
const NOUN_CAPITALS = new Set(['de'])

/** Is the word almost surely a name or code, not a word of the dictionaries? */
function nameLike(word: string, sentenceStart: boolean, capitalNames: boolean): boolean {
  if (allowlisted(word)) return true
  if (!/\p{L}/u.test(word)) return false
  // Digits or underscores: v2, mp3, snake_case.
  if (/[\p{N}_]/u.test(word)) return true
  const rest = word.slice(1)
  // An upper-case letter after the first: GitHub, iPhone, MCP (two letters or more).
  if (/\p{Lu}/u.test(rest)) return true
  // Capitalized in the middle of a sentence: a proper name (Obsidian, Store).
  return capitalNames && !sentenceStart && /^\p{Lu}/u.test(word) && rest.length > 0
}

/**
 * Offsets in `text` of what the checker skips because it is almost surely a name or code:
 * paths and bare domains, words with digits, underscores or an inner capital, all-caps
 * words, a capitalized word that doesn't start a sentence (unless `capitalNames` is false:
 * German writes every noun so), and the allowlisted words. A lower-case word, or a capitalized
 * one at the start of a sentence, is still checked, unless lib/spellcheckAllowlist.ts has it. Pure.
 */
export function nameLikeRanges(text: string, capitalNames = true): [number, number][] {
  const out: [number, number][] = []
  const inPath: [number, number][] = []
  for (const m of text.matchAll(PATH_RE)) {
    // A path or domain needs a letter; `3.5` or `1/2` the checker leaves alone anyway.
    if (/\p{L}/u.test(m[0])) inPath.push([m.index, m.index + m[0].length])
  }
  out.push(...inPath)
  for (const m of text.matchAll(WORD_RE)) {
    if (inPath.some(([from, to]) => m.index >= from && m.index < to)) continue
    if (nameLike(m[0], startsSentence(text, m.index), capitalNames)) out.push([m.index, m.index + m[0].length])
  }
  return out
}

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
  const stats = langStatsOf(prose.replaceAll(LEAF, ' '))
  const names = nameLikeRanges(text, !NOUN_CAPITALS.has(dominantLanguage(stats) ?? ''))
  const info = { stats, skips: mergeRanges([...skips, ...names]) }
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
    // A done task is struck through, nested ones too (index.css): nothing there to fix.
    if (node.type.name === 'taskItem' && node.attrs.checked) {
      node.descendants((child, offset) => {
        if (!child.isTextblock) return true
        skips.push({ from: pos + 1 + offset, to: pos + 1 + offset + child.nodeSize, block: true })
        return false
      })
      return false
    }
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
