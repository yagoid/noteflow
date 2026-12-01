// Merge of two versions of a note.md (the anchor of a note folder) FIELD BY
// FIELD, and the question every upload of it asks: did only its `updated`
// stamps change? Every save rewrites `updated`, so two devices that touch
// different sections of a note always hold two different note.md.
//
// Pure, no imports: the only source. cli/noteflow.js carries it transpiled
// (scripts/gen-cli-section-merge.cjs), so the app and the CLI write the same
// bytes. There is no YAML library here: the frontmatter is read as text blocks
// — a `key:` line plus its continuation lines, which is how js-yaml (the app)
// and serializeNoteMd (the CLI) write it. Blocks nobody changed keep their
// exact text, so a merge never reformats a note; values are compared by what
// they mean (`"a"` and `a` are the same title). What this reader does not
// understand for sure is UNREADABLE, never misread.

interface Block {
  key: string
  /** The `key: …` line and its continuation lines, at column 0. */
  lines: string[]
}

interface Item {
  /** Section file it points at (its identity). */
  file: string
  blocks: Block[]
}

interface Doc {
  blocks: Block[]
  /** null = no `sections` list. */
  items: Item[] | null
  tags: Tag[] | null
  /** `tags` is something else than a list (a text): taken as one value. */
  oddTags: string | null
  encrypted: boolean
  body: string
}

interface Tag {
  /** What it means (scalarValue). */
  value: string
  raw: string
}

const KEY_RE = /^([A-Za-z_][\w-]*):(.*)$/
const TRUE_RE = /^(true|True|TRUE)$/
const FALSE_RE = /^(false|False|FALSE)$/
const NULL_RE = /^(|~|null|Null|NULL)$/
const NUMBER_RE = /^[-+]?(\d[\d_]*(\.\d*)?|\.\d+)([eE][-+]?\d+)?$|^0x[0-9a-fA-F_]+$|^0o[0-7_]+$|^[-+]?\.(inf|Inf|INF)$|^\.(nan|NaN|NAN)$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}([Tt]|[ \t]+)\d{2}:\d{2}:\d{2}(\.\d+)?[ \t]*([Zz]|[-+]\d{2}(:?\d{2})?)?$|^\d{4}-\d{2}-\d{2}$/

// Keys this version knows: removing one is a change like any other. A key it
// does not know is never removed by a merge — the version without it may just
// be written by a client that does not know it either.
const NOTE_KEYS = ['id', 'title', 'tags', 'created', 'updated', 'formatVersion', 'sections', 'archived', 'favorited', 'group', 'folder', 'expiresAt', 'localOnly', 'encryption']
const SECTION_KEYS = ['id', 'name', 'file', 'isRawMode', 'aiHidden', 'created', 'updated']
const DATE_KEYS = ['created', 'updated', 'expiresAt']
// Keys a client leaves out when they are off: `x: false` is the same as no `x`.
const OPTIONAL_KEYS = ['archived', 'favorited', 'group', 'folder', 'expiresAt', 'localOnly', 'isRawMode', 'aiHidden']

// ── Reading ───────────────────────────────────────────────────────────────────

function splitAnchor(content: string): { frontmatter: string; body: string } | null {
  const s = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  if (!s.startsWith('---\n')) return null
  const end = s.indexOf('\n---\n', 4)
  if (end === -1) return s.endsWith('\n---') ? { frontmatter: s.slice(4, -4), body: '' } : null
  return { frontmatter: s.slice(4, end), body: s.slice(end + 5) }
}

/** `key: value` blocks at column 0, or null (a repeated key, a line that is neither a key nor a continuation). */
function parseBlocks(lines: readonly string[]): Block[] | null {
  const blocks: Block[] = []
  for (const line of lines) {
    const m = KEY_RE.exec(line)
    if (m && (m[2] === '' || /^\s/.test(m[2]))) {
      if (blocks.some((b) => b.key === m[1])) return null
      blocks.push({ key: m[1], lines: [line] })
      continue
    }
    const blank = line.trim() === '' || line.startsWith('#')
    if (!blank && !/^\s/.test(line) && line !== '-' && !line.startsWith('- ')) return null
    if (blocks.length > 0) blocks[blocks.length - 1].lines.push(line)
    else if (!blank) return null
  }
  return blocks
}

const inlineOf = (block: Block): string => block.lines[0].slice(block.key.length + 1).trim()
const indentOf = (line: string): number => line.length - line.trimStart().length
const meaningful = (line: string): boolean => line.trim() !== '' && !line.trim().startsWith('#')
const nestedOf = (block: Block): string[] => block.lines.slice(1).filter(meaningful)
const findBlock = (blocks: readonly Block[], key: string): Block | undefined => blocks.find((b) => b.key === key)

/** Is this inline value one scalar with nothing after it (no comment, no unclosed quote)? */
function oneScalar(value: string): boolean {
  const quote = value[0]
  if (quote !== '"' && quote !== "'") return !/(^|\s)#/.test(value)
  let i = 1
  for (; i < value.length; i++) {
    if (quote === '"' && value[i] === '\\') { i++; continue }
    if (value[i] !== quote) continue
    if (quote === "'" && value[i + 1] === "'") { i++; continue }
    break
  }
  return i === value.length - 1
}

function unescapeDouble(text: string): string {
  const simple: Record<string, string> = {
    '0': '\0', a: '\x07', b: '\b', t: '\t', n: '\n', v: '\v', f: '\f', r: '\r', e: '\x1b', N: '\x85', _: '\xa0', L: '\u2028', P: '\u2029',
  }
  return text.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|[\s\S])/g, (_m, e: string) => {
    if (e.length > 1) {
      const code = parseInt(e.slice(1), 16)
      return code <= 0x10ffff ? String.fromCodePoint(code) : _m
    }
    return simple[e] ?? e
  })
}

/**
 * What a one-line scalar means: 's:…' text, 'n' null, 'b:…' boolean, 'd:…'
 * number — or null when it is not one plain readable scalar.
 */
function scalarValue(value: string): string | null {
  if (!oneScalar(value)) return null
  if (value[0] === '"') return `s:${unescapeDouble(value.slice(1, -1))}`
  if (value[0] === "'") return `s:${value.slice(1, -1).replace(/''/g, "'")}`
  if (NULL_RE.test(value)) return 'n'
  if (/^[[\]{}&*!|>%@`,?]/.test(value) || /:(\s|$)/.test(value)) return null
  if (TRUE_RE.test(value)) return 'b:true'
  if (FALSE_RE.test(value)) return 'b:false'
  if (NUMBER_RE.test(value)) return `d:${value}`
  return `s:${value}`
}

const textOf = (value: string | null): string | null => (value !== null && value.startsWith('s:') ? value.slice(2) : null)

/** Items of a flow (`[a, "b"]`) or block (`- a`) list of one-line scalars, as written; null = not such a list. */
function listItems(block: Block): string[] | null {
  const inline = inlineOf(block)
  const nested = nestedOf(block)
  if (inline.startsWith('[')) {
    if (!inline.endsWith(']') || nested.length > 0) return null
    if (inline.slice(1, -1).trim() === '') return []
    const items: string[] = []
    let cur = ''
    let quote = ''
    for (let i = 1; i < inline.length - 1; i++) {
      const ch = inline[i]
      if (quote) {
        cur += ch
        if (quote === '"' && ch === '\\') cur += inline[++i] ?? ''
        else if (ch === quote) quote = ''
        continue
      }
      if ('[]{}'.includes(ch)) return null
      // A quote only opens at the start of an item: `it's` is plain text.
      if ((ch === '"' || ch === "'") && cur.trim() === '') quote = ch
      if (ch === ',') { items.push(cur.trim()); cur = '' } else cur += ch
    }
    if (cur.trim() !== '' || items.length === 0) items.push(cur.trim()) // a trailing comma adds no item
    return items.every((it) => it !== '' && scalarValue(it) !== null) ? items : null
  }
  if (inline !== '' || nested.length === 0) return null
  const dash = indentOf(nested[0])
  const items: string[] = []
  for (const line of nested) {
    if (indentOf(line) !== dash || !/^-\s+\S/.test(line.trimStart())) return null
    const raw = line.trimStart().slice(1).trim()
    if (scalarValue(raw) === null) return null
    items.push(raw)
  }
  return items
}

/** Lines of a `|` scalar: indented as its first one (trailing spaces and blank lines are text). */
function literalLines(lines: readonly string[]): string[] {
  const end = lines.findIndex((l) => l.trim() !== '' && indentOf(l) === 0)
  const own = end < 0 ? lines : lines.slice(0, end)
  const first = own.find((l) => l.trim() !== '')
  const by = first === undefined ? Infinity : indentOf(first)
  return own.map((l) => l.slice(by))
}

function dedent(lines: readonly string[]): string[] {
  const filled = lines.filter((l) => l.trim() !== '')
  const by = filled.length > 0 ? Math.min(...filled.map(indentOf)) : 0
  return lines.map((l) => l.slice(by))
}

/** What the value of a block means, comparable between versions written by different clients. */
function meaning(block: Block | undefined, key: string): string {
  if (!block) return OPTIONAL_KEYS.includes(key) ? 'n' : ''
  const inline = inlineOf(block)
  const nested = nestedOf(block)
  const off = (v: string) => {
    if (OPTIONAL_KEYS.includes(key) && (v === 'b:false' || v === 's:')) return 'n'
    const text = DATE_KEYS.includes(key) ? textOf(v) : null
    const ms = text !== null && DATE_RE.test(text) ? Date.parse(text) : NaN
    return Number.isFinite(ms) ? `s:${new Date(ms).toISOString()}` : v
  }
  if (/^\|[-+]?$/.test(inline)) {
    const lines = literalLines(block.lines.slice(1))
    if (inline === '|+') return `s:${lines.map((l) => `${l}\n`).join('')}`
    const text = lines.join('\n').replace(/\n+$/, '')
    return inline === '|-' ? off(`s:${text}`) : `s:${text === '' ? '' : `${text}\n`}`
  }
  if (nested.length === 0 || inline.startsWith('[')) {
    const value = nested.length === 0 ? scalarValue(inline) : null
    if (value !== null) return off(value)
  }
  const items = listItems(block)
  if (items !== null) return `l:${JSON.stringify(items.map(scalarValue))}`
  return `r:${inline}\n${dedent(block.lines.slice(1)).join('\n').replace(/\n+$/, '')}`
}

/** The entries of `sections:` (null = not a list), or undefined when unreadable. */
function parseItems(block: Block): Item[] | null | undefined {
  const inline = inlineOf(block)
  if (inline === '[]') return nestedOf(block).length > 0 ? undefined : []
  if (!NULL_RE.test(inline)) return undefined
  const raw: string[][] = []
  let dash = -1
  for (const line of block.lines.slice(1)) {
    if (!meaningful(line) && raw.length === 0) continue
    if (line.trim() === '') { raw[raw.length - 1].push(line); continue }
    const indent = indentOf(line)
    const isDash = line[indent] === '-' && (line.length === indent + 1 || line[indent + 1] === ' ')
    if (dash === -1) {
      if (!isDash) return undefined
      dash = indent
    }
    if (isDash && indent === dash) raw.push([line])
    else if (indent <= dash) return undefined
    else raw[raw.length - 1].push(line)
  }
  if (raw.length === 0) return null
  if (inline !== '') return undefined
  const items: Item[] = []
  for (const lines of raw) {
    const first = `${' '.repeat(dash + 1)}${lines[0].slice(dash + 1)}`
    const own = [first, ...lines.slice(1)].filter((l, i) => i > 0 || l.trim() !== '')
    const by = own.length > 0 ? indentOf(own[0]) : 0
    if (own.some((l) => l.trim() !== '' && indentOf(l) < by)) return undefined
    const blocks = parseBlocks(own.map((l) => l.slice(by)))
    if (!blocks || blocks.length === 0) return undefined
    for (const key of ['id', 'file', 'aiHidden']) {
      const b = findBlock(blocks, key)
      if (b && (nestedOf(b).length > 0 || scalarValue(inlineOf(b)) === null)) return undefined
    }
    const name = (key: string) => {
      const b = findBlock(blocks, key)
      const v = b ? scalarValue(inlineOf(b)) : 'n'
      return v === null || v === 'n' ? null : textOf(v) ?? v.slice(2)
    }
    const id = name('id')
    const file = name('file') ?? (id === null ? null : `${id}.md`)
    // An entry without a file points at nothing, and a repeated one at the same text.
    if (file !== null && !items.some((it) => it.file === file)) items.push({ file, blocks })
  }
  return items
}

/**
 * Is there a YAML anchor or alias (`&x`, `*x`)? Its text means something somewhere
 * else: no block can be moved on its own. (Not in the text of a block scalar.)
 */
function hasReferences(lines: readonly string[]): boolean {
  let scalar = -1 // indent of the block scalar being read
  for (const line of lines) {
    if (line.trim() === '' || line.trim().startsWith('#')) continue
    const indent = indentOf(line)
    if (scalar >= 0 && indent > scalar) continue
    scalar = -1
    let rest = line.trim()
    let at = indent
    for (let m = /^-\s+/.exec(rest); m; m = /^-\s+/.exec(rest)) {
      rest = rest.slice(m[0].length)
      at += m[0].length
    }
    const key = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#&*[\]{},|>][^#]*?):\s+/.exec(rest)
    const value = key ? rest.slice(key[0].length) : rest
    if (/^[&*]\S/.test(value) || /^<<:/.test(rest)) return true
    if (/^[|>]/.test(value)) scalar = key ? at : indent
    if (/^[[{]/.test(value) && /[[{,:]\s*[&*]\S/.test(value.replace(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'/g, '""'))) return true
  }
  return false
}

function parseDoc(content: string): Doc | null {
  const split = splitAnchor(content)
  if (!split || !split.frontmatter) return null
  const lines = split.frontmatter.split('\n')
  const all = hasReferences(lines) ? null : parseBlocks(lines)
  if (!all) return null
  for (const b of all) {
    if (['favorited', 'pinned', 'encryption'].includes(b.key) && !oneScalar(inlineOf(b))) return null
  }
  // `pinned` is the old name of `favorited` (read as `favorited ?? pinned`).
  const hasFavorited = all.some((b) => b.key === 'favorited' && !NULL_RE.test(inlineOf(b)))
  const blocks = all
    .filter((b) => !(b.key === 'pinned' && hasFavorited) && !(b.key === 'favorited' && !hasFavorited && all.some((x) => x.key === 'pinned')))
    .map((b) => (b.key === 'pinned' ? { key: 'favorited', lines: [`favorited:${b.lines[0].slice('pinned:'.length)}`, ...b.lines.slice(1)] } : b))
  let items: Item[] | null = null
  const sections = findBlock(blocks, 'sections')
  if (sections) {
    const parsed = parseItems(sections)
    if (parsed === undefined) return null
    items = parsed ?? []
  }
  let tags: Tag[] | null = null
  let oddTags: string | null = null
  const tagBlock = findBlock(blocks, 'tags')
  if (tagBlock) {
    const list = listItems(tagBlock)
    if (list === null && (!oneScalar(inlineOf(tagBlock)) || nestedOf(tagBlock).length > 0 || inlineOf(tagBlock).startsWith('['))) return null
    const whole = meaning(tagBlock, 'tags')
    if (!list && whole !== 'n' && whole !== 's:') oddTags = whole
    if (list) {
      tags = []
      for (const raw of list) {
        const value = scalarValue(raw) as string
        if (!tags.some((t) => t.value === value)) tags.push({ value, raw })
      }
    }
  }
  const enc = findBlock(blocks, 'encryption')
  const encrypted = !!enc && (inlineOf(enc) === '' ? nestedOf(enc).length > 0 : !/^(~|null|Null|NULL|false|False|FALSE|0|""|'')$/.test(inlineOf(enc)))
  return { blocks, items, tags, oddTags, encrypted, body: split.body }
}

// ── What a version says, without its stamps ───────────────────────────────────

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** Meaning of a list of blocks but `skip`, in an order of its own. */
function blocksMeaning(blocks: readonly Block[], skip: readonly string[]): string {
  return blocks
    .filter((b) => !skip.includes(b.key) && !(OPTIONAL_KEYS.includes(b.key) && meaning(b, b.key) === 'n'))
    .map((b) => `${b.key}=${meaning(b, b.key)}`)
    .sort(byText)
    .join('\n')
}

/** Everything a note.md says but its `updated` (the note's and its sections'). Same text = only stamps differ. */
function docMeaning(doc: Doc): string {
  return JSON.stringify([
    blocksMeaning(doc.blocks, ['updated', 'sections', 'tags']),
    doc.oddTags ?? (doc.tags ?? []).map((t) => t.value),
    doc.items === null || doc.items.length === 0 ? null : doc.items.map((it) => [it.file, blocksMeaning(it.blocks, ['updated'])]),
    doc.body,
  ])
}

function stampMs(blocks: readonly Block[]): number {
  const block = findBlock(blocks, 'updated')
  if (!block) return -Infinity
  const ms = Date.parse(textOf(scalarValue(inlineOf(block))) ?? '')
  return Number.isFinite(ms) ? ms : -Infinity
}

/** The stamps of a version: the note's `updated` and the one of each section. */
function stampsText(doc: Doc): string {
  return JSON.stringify([String(stampMs(doc.blocks)), (doc.items ?? []).map((it) => [it.file, String(stampMs(it.blocks))])])
}

/** Do two note.md differ in their `updated` stamps only (or not at all)? False when either is unreadable. */
export function anchorOnlyStamps(a: string, b: string): boolean {
  if (a === b) return true
  const x = parseDoc(a)
  const y = parseDoc(b)
  return !!x && !!y && docMeaning(x) === docMeaning(y)
}

// ── Merge ─────────────────────────────────────────────────────────────────────

type Side = 'l' | 'r'

/**
 * The block both sides end with, field by field against the base. A real clash
 * (both changed it, differently) goes to the `winner`; a key this version does
 * not know is never dropped.
 */
function mergeField(b: Block | undefined, l: Block | undefined, r: Block | undefined, key: string, known: boolean, winner: Side): Block | undefined {
  const [bv, lv, rv] = [meaning(b, key), meaning(l, key), meaning(r, key)]
  if (lv === rv) return winner === 'l' ? l ?? r : r ?? l
  if (lv === bv) return r ?? (known ? undefined : l)
  if (rv === bv) return l ?? (known ? undefined : r)
  if (!known && (!l || !r)) return l ?? r
  return winner === 'l' ? l : r
}

function mergeBlocks(
  b: readonly Block[],
  l: readonly Block[],
  r: readonly Block[],
  winner: Side,
  knownKeys: readonly string[],
  special: (key: string) => Block | undefined | 'merge',
): Block[] {
  const [first, second] = winner === 'l' ? [l, r] : [r, l]
  const out: Block[] = []
  for (const key of [...first.map((x) => x.key), ...second.map((x) => x.key).filter((k) => !findBlock(first, k))]) {
    const own = special(key)
    const block = own === 'merge' ? mergeField(findBlock(b, key), findBlock(l, key), findBlock(r, key), key, knownKeys.includes(key), winner) : own
    if (block) out.push(block)
  }
  return out
}

function laterStamp(l: readonly Block[], r: readonly Block[], winner: Side): Block | undefined {
  const [x, y] = [findBlock(l, 'updated'), findBlock(r, 'updated')]
  const d = stampMs(l) - stampMs(r)
  if (d > 0) return x
  if (d < 0) return y
  return winner === 'l' ? x ?? y : y ?? x
}

function mergeItem(b: Item | undefined, l: Item, r: Item, winner: Side): Item {
  const blocks = mergeBlocks(b ? b.blocks : [], l.blocks, r.blocks, winner, SECTION_KEYS, (key) =>
    key === 'updated' ? laterStamp(l.blocks, r.blocks, winner) : 'merge')
  const same = (it: Item) => it.blocks.length === blocks.length && it.blocks.every((x, i) => x === blocks[i])
  if (same(l)) return l
  return same(r) ? r : { file: l.file, blocks }
}

/**
 * Order of the sections that stay: the side that reordered them decides (both →
 * the winner); what the other side added goes after the section it follows there.
 */
function mergeOrder(base: readonly string[], l: readonly string[], r: readonly string[], keep: ReadonlySet<string>, winner: Side): string[] {
  const common = base.filter((f) => keep.has(f) && l.includes(f) && r.includes(f))
  const reordered = (side: readonly string[]) => side.filter((f) => common.includes(f)).some((f, i) => f !== common[i])
  const [lMoved, rMoved] = [reordered(l), reordered(r)]
  const lead: Side = lMoved === rMoved ? winner : lMoved ? 'l' : 'r'
  const [first, second] = lead === 'l' ? [l, r] : [r, l]
  const out = first.filter((f) => keep.has(f))
  second.forEach((file, i) => {
    if (!keep.has(file) || first.includes(file)) return
    let at = 0
    for (let j = i - 1; j >= 0; j--) {
      const k = out.indexOf(second[j])
      if (k >= 0) { at = k + 1; break }
    }
    while (at < out.length && !second.includes(out[at]) && !base.includes(out[at])) at++
    out.splice(at, 0, file)
  })
  return out
}

function mergeTags(b: Doc, l: Doc, r: Doc, winner: Side): Block | undefined {
  const [lb, rb] = [findBlock(l.blocks, 'tags'), findBlock(r.blocks, 'tags')]
  const values = (d: Doc) => (d.tags ?? []).map((t) => t.value)
  const [bt, lt, rt] = [values(b), values(l), values(r)]
  const same = (x: string[], y: string[]) => x.length === y.length && x.every((v, i) => v === y[i])
  if (same(lt, rt)) return winner === 'l' ? lb ?? rb : rb ?? lb
  if (same(lt, bt)) return rb
  if (same(rt, bt)) return lb
  const [first, second] = winner === 'l' ? [l, r] : [r, l]
  const stays = (v: string) => (bt.includes(v) ? lt.includes(v) && rt.includes(v) : true)
  const tags = (first.tags ?? []).filter((t) => stays(t.value))
  for (const t of second.tags ?? []) if (stays(t.value) && !tags.some((x) => x.value === t.value)) tags.push(t)
  const out = tags.map((t) => t.value)
  if (same(out, values(first))) return findBlock(first.blocks, 'tags')
  if (same(out, values(second))) return findBlock(second.blocks, 'tags')
  return tagsBlock(tags)
}

function tagsBlock(tags: readonly Tag[]): Block {
  return { key: 'tags', lines: tags.length === 0 ? ['tags: []'] : ['tags:', ...tags.map((t) => `  - ${t.raw}`)] }
}

/** The `sections:` block of these entries — the text of `from` when they are exactly its own. */
function sectionsBlock(items: readonly Item[], from: readonly Doc[]): Block {
  for (const doc of from) {
    const block = findBlock(doc.blocks, 'sections')
    if (block && doc.items && doc.items.length === items.length && doc.items.every((it, i) => it === items[i])) return block
  }
  const lines = ['sections:']
  for (const it of items) {
    it.blocks.flatMap((b) => b.lines).forEach((line, i) => lines.push(i === 0 ? `  - ${line}` : line === '' ? '' : `    ${line}`))
  }
  return { key: 'sections', lines: items.length === 0 ? ['sections: []'] : lines }
}

function setBlock(blocks: readonly Block[], block: Block): Block[] {
  const i = blocks.findIndex((b) => b.key === block.key)
  return i === -1 ? [...blocks, block] : blocks.map((b, j) => (j === i ? block : b))
}

/** The instant just after `ms` (the last one a date can hold has none). */
const after = (ms: number): number => Math.min(ms + 1, 8.64e15)

const updatedBlock = (iso: string): Block => ({ key: 'updated', lines: [`updated: ${JSON.stringify(iso)}`] })

function render(doc: Doc): string {
  return `---\n${doc.blocks.flatMap((b) => b.lines).join('\n')}\n---\n${doc.body}`
}

export interface AnchorMergeInput {
  local: string
  remote: string
  /** The version both come from (its stamps do not matter), or null when unknown. */
  base: string | null
  /** Section FILENAMES on disk once the section rows of the pull are applied. */
  sectionFilesOnDisk: ReadonlySet<string>
  /** Section FILENAMES with a known base (they existed in a version this device reconciled). */
  knownSectionFiles: ReadonlySet<string>
  /** The local `updated` may not have reached the server yet: a later one must not be lost. */
  keepLocalUpdated: boolean
  /** Section FILENAMES whose local change the plan keeps on disk — always listed in the result. */
  keptLocalSectionFiles: ReadonlySet<string>
  /** Section FILENAMES the plan writes from the remote over a MISSING local file — listed when the remote anchor lists them. */
  restoredRemoteSectionFiles?: ReadonlySet<string>
  nowIso: string
  /** A readable version of a note.md this reader can't read (the app re-dumps it with its YAML library). */
  normalize?: (content: string) => string | null
}

export interface AnchorMergeResult {
  content: string
  /**
   * 'local' / 'remote' → that side as is; 'merged' → a new version (it must be
   * uploaded); 'whole' → can't be merged: `content` is the remote and the caller
   * keeps the WHOLE local folder as a copy.
   */
  source: 'local' | 'remote' | 'merged' | 'whole'
}

function read(content: string, normalize?: (content: string) => string | null): Doc | null {
  const doc = parseDoc(content)
  if (doc || !normalize) return doc
  const text = normalize(content)
  return text === null ? null : parseDoc(text)
}

/** The winner of a real clash: the side with the later `updated`; a tie → an order of its own, the same on every device. */
function winnerOf(l: Doc, r: Doc): Side {
  const d = stampMs(l.blocks) - stampMs(r.blocks)
  if (d !== 0) return d > 0 ? 'l' : 'r'
  const m = byText(docMeaning(l), docMeaning(r))
  return (m !== 0 ? m : byText(render(l), render(r))) >= 0 ? 'l' : 'r'
}

const encryptionOf = (d: Doc): string => meaning(findBlock(d.blocks, 'encryption'), 'encryption')

/** Both sides changed and the fields can't be merged: encrypted content changed on both, or the text outside the frontmatter. */
function unmergeable(b: Doc | null, l: Doc, r: Doc): boolean {
  if (l.encrypted || r.encrypted) {
    if (!b || !b.encrypted || !l.encrypted || !r.encrypted) return true
    const [eb, el, er] = [encryptionOf(b), encryptionOf(l), encryptionOf(r)]
    if (el !== er && el !== eb && er !== eb) return true
  }
  return !!b && l.body !== r.body && l.body !== b.body && r.body !== b.body
}

/**
 * Can't merge these two versions: both changed since the base (null = unknown)
 * and one is unreadable, or they are encrypted with different contents.
 */
export function anchorsUnmergeable(m: Pick<AnchorMergeInput, 'local' | 'remote' | 'base' | 'normalize'>): boolean {
  if (m.local === m.remote || m.base === m.local || m.base === m.remote) return false
  const [l, r] = [read(m.local, m.normalize), read(m.remote, m.normalize)]
  if (!l || !r) return !sameText(m.local, m.remote) && (m.base === null || (!sameText(m.base, m.local) && !sameText(m.base, m.remote)))
  const b = m.base === null ? null : read(m.base, m.normalize)
  const [lm, rm] = [docMeaning(l), docMeaning(r)]
  if (lm === rm || (b && (docMeaning(b) === lm || docMeaning(b) === rm))) return false
  return unmergeable(b, l, r)
}

/** Text of an unreadable version without its stamps. */
function sameText(a: string, b: string): boolean {
  const strip = (t: string) => t.replace(/\r\n/g, '\n').replace(/^updated:[^\n]*(\n|$)/m, '').replace(/^ {4}updated:[^\n]*(\n|$)/gm, '')
  return strip(a) === strip(b)
}

/**
 * Field merge of note.md. With the base: per field, whoever changed it; both →
 * the later `updated`. Sections by file (name, flags, order…), tags as a set,
 * unknown keys kept. The stamps are the later ones, and a version whose content
 * is not exactly one of the two sides (or is the older one's) gets the later
 * `updated` + 1 ms: it depends only on the two versions, so every device that
 * merges them writes the same bytes, and merging again changes nothing.
 * Without it, when both changed: the remote's fields + the local sections,
 * tags and flags it lacks (`updated` = now).
 * A section listed by one side only stays listed while its file is on disk (or
 * is an addition still on its way). Sections whose text is kept here stay listed.
 */
export function mergeAnchorTexts(m: AnchorMergeInput): AnchorMergeResult {
  const merged = mergeVersions(m)
  return merged.source === 'whole' ? merged : withKeptSections(merged, m)
}

function mergeVersions(m: AnchorMergeInput): AnchorMergeResult {
  const { local, remote } = m
  const l = read(local, m.normalize)
  const r = read(remote, m.normalize)
  if (!l || !r) {
    if (sameText(local, remote) || (m.base !== null && sameText(m.base, local))) return { content: remote, source: 'remote' }
    if (m.base !== null && sameText(m.base, remote)) return { content: local, source: 'local' }
    return { content: remote, source: 'whole' }
  }
  const baseDoc = m.base === null ? null : read(m.base, m.normalize)
  const [lm, rm] = [docMeaning(l), docMeaning(r)]
  const bm = baseDoc ? docMeaning(baseDoc) : null
  const localAtBase = lm === rm || lm === bm
  const remoteAtBase = rm === lm || rm === bm
  if (localAtBase && !m.keepLocalUpdated) return { content: remote, source: 'remote' }
  if (!localAtBase && !remoteAtBase) {
    if (unmergeable(baseDoc, l, r)) return { content: remote, source: 'whole' }
    if (!baseDoc) return mergeBlind(m, l, r)
  }

  const b = baseDoc ?? (localAtBase ? l : r)
  const winner = winnerOf(l, r)
  const order = winner === 'l' ? [l, r] : [r, l]
  // Only one side changed: that side, whole (an unknown key it dropped was not a clash).
  const changed = localAtBase && remoteAtBase ? null : localAtBase ? r : remoteAtBase ? l : null
  let doc: Doc
  if (localAtBase || remoteAtBase) {
    const from = changed ?? order[0]
    const items = from.items === null ? null : from.items.map((it) => {
      const other = ((from === l ? r : l).items ?? []).find((x) => x.file === it.file)
      const stamp = other && laterStamp(it.blocks, other.blocks, 'l')
      return stamp && stamp !== findBlock(it.blocks, 'updated') && stampMs([stamp]) > stampMs(it.blocks)
        ? { file: it.file, blocks: setBlock(it.blocks, stamp) }
        : it
    })
    const blocks = items === null ? from.blocks : setBlock(from.blocks, sectionsBlock(items, [from]))
    doc = { ...from, items, blocks }
  } else {
    doc = mergeChanged(m, b, l, r, winner)
  }

  // The stamp of the note.
  const [lMs, rMs] = [stampMs(l.blocks), stampMs(r.blocks)]
  const dm = docMeaning(doc)
  const [asLocal, asRemote] = [dm === lm, dm === rm]
  const late = Math.max(lMs, rMs)
  const own = asLocal && asRemote ? late : asLocal && lMs >= rMs ? lMs : asRemote && rMs >= lMs ? rMs : late === -Infinity ? NaN : after(late)
  const stamp = !Number.isFinite(own)
    ? findBlock(l.blocks, 'updated') ?? findBlock(r.blocks, 'updated') ?? updatedBlock(m.nowIso)
    : own === rMs ? findBlock(r.blocks, 'updated') as Block : own === lMs ? findBlock(l.blocks, 'updated') as Block : updatedBlock(new Date(own).toISOString())
  doc = { ...doc, blocks: setBlock(doc.blocks, stamp) }

  const stamps = stampsText(doc)
  if (asRemote && stamps === stampsText(r)) return { content: remote, source: 'remote' }
  if (asLocal && stamps === stampsText(l)) return { content: local, source: 'local' }
  return { content: render(doc), source: 'merged' }
}

/** Both sides changed, and the base is known. */
function mergeChanged(m: AnchorMergeInput, b: Doc, l: Doc, r: Doc, winner: Side): Doc {
  const order = winner === 'l' ? [l, r] : [r, l]
  const itemOf = (d: Doc, file: string) => (d.items ?? []).find((it) => it.file === file)
  let items: Item[] | null = null
  if (l.items !== null || r.items !== null) {
    const files = (d: Doc) => (d.items ?? []).map((it) => it.file)
    const keep = new Set<string>()
    for (const file of [...files(l), ...files(r)]) {
      const [x, y] = [itemOf(l, file), itemOf(r, file)]
      const onDisk = m.sectionFilesOnDisk.has(file)
      // Only there and gone here: deleted on this device if it was known, else an addition still on its way.
      if ((x && y) || onDisk || (y && !itemOf(b, file) && !m.knownSectionFiles.has(file))) keep.add(file)
    }
    items = mergeOrder(files(b), files(l), files(r), keep, winner).map((file) => {
      const [x, y] = [itemOf(l, file), itemOf(r, file)]
      return x && y ? mergeItem(itemOf(b, file), x, y, winner) : (x ?? y) as Item
    })
  }
  const blocks = mergeBlocks(b.blocks, l.blocks, r.blocks, winner, NOTE_KEYS, (key) => {
    if (key === 'updated') return laterStamp(l.blocks, r.blocks, winner)
    if (key === 'sections') return items === null ? undefined : sectionsBlock(items, order)
    return key === 'tags' && [b, l, r].every((d) => d.oddTags === null) ? mergeTags(b, l, r, winner) : 'merge'
  })
  const body = l.body === r.body ? l.body : l.body === b.body ? r.body : l.body
  const tagBlock = findBlock(blocks, 'tags')
  const list = tagBlock ? listItems(tagBlock) : null
  const whole = tagBlock && !list ? meaning(tagBlock, 'tags') : 'n'
  return {
    blocks,
    items,
    tags: list && list.map((raw) => ({ raw, value: scalarValue(raw) as string })),
    oddTags: whole === 'n' || whole === 's:' ? null : whole,
    encrypted: l.encrypted,
    body,
  }
}

/** Both sides changed and nothing is known of what they come from: the remote, plus what only the local has. */
function mergeBlind(m: AnchorMergeInput, l: Doc, r: Doc): AnchorMergeResult {
  const localItems = l.items ?? []
  const remoteItems = r.items ?? []
  const kept = remoteItems
    .filter((it) => localItems.some((x) => x.file === it.file) || m.sectionFilesOnDisk.has(it.file) || !m.knownSectionFiles.has(it.file))
    .map((it) => {
      // Hidden from the AI on EITHER side stays hidden.
      const mine = localItems.find((x) => x.file === it.file)
      const hidden = (x: Item) => meaning(findBlock(x.blocks, 'aiHidden'), 'aiHidden') === 'b:true'
      return mine && hidden(mine) && !hidden(it) ? { file: it.file, blocks: setBlock(it.blocks, { key: 'aiHidden', lines: ['aiHidden: true'] }) } : it
    })
  const added = localItems.filter((it) => !remoteItems.some((x) => x.file === it.file) && m.sectionFilesOnDisk.has(it.file))
  let blocks = setBlock(r.blocks, updatedBlock(m.nowIso))
  if (l.items !== null || r.items !== null) blocks = setBlock(blocks, sectionsBlock([...kept, ...added], [r]))
  if (r.oddTags === null && (r.tags !== null || l.tags !== null)) {
    const extra = (l.tags ?? []).filter((t) => !(r.tags ?? []).some((x) => x.value === t.value))
    if (extra.length > 0 || r.tags === null) blocks = setBlock(blocks, tagsBlock([...(r.tags ?? []), ...extra]))
  }
  if (meaning(findBlock(l.blocks, 'favorited'), 'favorited') === 'b:true') blocks = setBlock(blocks, { key: 'favorited', lines: ['favorited: true'] })
  return { content: render({ ...r, blocks }), source: 'merged' }
}

/** The entries of `from` whose file is in `files` and that `doc` does not list. */
function unlisted(doc: Doc, from: Doc, files: ReadonlySet<string>): Item[] {
  return (from.items ?? []).filter((it) => files.has(it.file) && !(doc.items ?? []).some((x) => x.file === it.file))
}

/**
 * Whatever side won, the sections whose LOCAL change stays on disk and those
 * written back from the remote over a missing file (a remote edit beats a local
 * deletion) must stay listed: otherwise their text would be in a file nothing shows.
 */
function withKeptSections(merged: AnchorMergeResult, m: AnchorMergeInput): AnchorMergeResult {
  const restored = m.restoredRemoteSectionFiles ?? new Set<string>()
  if (m.keptLocalSectionFiles.size === 0 && restored.size === 0) return merged
  const doc = read(merged.content, m.normalize)
  if (!doc || doc.encrypted) return merged
  let now = doc
  for (const [side, files] of [[m.local, m.keptLocalSectionFiles], [m.remote, restored]] as const) {
    const other = files.size > 0 ? read(side, m.normalize) : null
    if (other) now = { ...now, items: [...(now.items ?? []), ...unlisted(now, other, files)] }
  }
  if ((now.items ?? []).length === (doc.items ?? []).length) return merged
  const blocks = setBlock(now.blocks, sectionsBlock(now.items ?? [], []))
  const [l, r] = [read(m.local, m.normalize), read(m.remote, m.normalize)]
  const late = Math.max(l ? stampMs(l.blocks) : -Infinity, r ? stampMs(r.blocks) : -Infinity)
  const bumped = stampMs(doc.blocks) > late || late === -Infinity
  const stamp = merged.source === 'merged' && bumped ? null : updatedBlock(late === -Infinity ? m.nowIso : new Date(after(late)).toISOString())
  return { content: render({ ...now, blocks: stamp ? setBlock(blocks, stamp) : blocks }), source: 'merged' }
}

/**
 * `anchor` (a note.md) with the `sections` entries of `from` whose file is in
 * `files` and that `anchor` does not list appended (`updated` = nowIso; unchanged
 * when none) — or null when either is unreadable or encrypted (the caller must
 * not guess). Used so a section whose file stays on disk never ends unlisted (an
 * orphan the next folder write deletes).
 */
export function relistAnchorSections(
  anchor: string,
  from: string,
  files: ReadonlySet<string>,
  nowIso: string,
  normalize?: (content: string) => string | null,
): string | null {
  const doc = read(anchor, normalize)
  const src = read(from, normalize)
  if (!doc || !src || doc.encrypted || src.encrypted) return null
  const extras = unlisted(doc, src, files)
  if (extras.length === 0) return anchor
  const items = [...(doc.items ?? []), ...extras]
  return render({ ...doc, blocks: setBlock(setBlock(doc.blocks, sectionsBlock(items, [])), updatedBlock(nowIso)) })
}

// The fields of a note.md that an encrypted one keeps outside its ciphertext.
const PLAIN_NOTE_FIELDS = ['title', 'tags', 'archived', 'favorited', 'group', 'folder', 'expiresAt', 'localOnly']

/**
 * An encrypted note.md (here) that goes up over a plain one (there) of a plain base:
 * what only that one changed of the fields an encrypted note keeps in plain (title,
 * tags, flags, group, folder…) goes into it — they are outside the ciphertext, so
 * they are not lost; its sections can't be (they would be inside it). null = nothing
 * to carry. A result that is neither side gets the later `updated` + 1 ms.
 */
function encryptedOverPlainDoc(l: Doc, r: Doc, b: Doc): string | null {
  let blocks = l.blocks
  for (const key of PLAIN_NOTE_FIELDS) {
    const [bb, lb, rb] = [findBlock(b.blocks, key), findBlock(l.blocks, key), findBlock(r.blocks, key)]
    const [bv, lv, rv] = [meaning(bb, key), meaning(lb, key), meaning(rb, key)]
    if (rv === bv || lv !== bv || rv === lv) continue
    blocks = rb ? setBlock(blocks, rb) : blocks.filter((x) => x.key !== key)
  }
  if (blocks === l.blocks) return null
  const late = Math.max(stampMs(l.blocks), stampMs(r.blocks))
  const stamp = Number.isFinite(late) ? updatedBlock(new Date(after(late)).toISOString()) : findBlock(l.blocks, 'updated')
  return render({ ...l, blocks: stamp ? setBlock(blocks, stamp) : blocks })
}

/**
 * The note.md that goes up when a note encrypted here (`local`) meets a plain one
 * there (`remote`) of a plain `base`: the encrypted one, with what only the plain one
 * changed of its plain fields (encryptedOverPlainDoc). null when that is not the case
 * (unreadable, no base, not encrypted here, encrypted there). The upload that the
 * NoteFlow Cloud pull plans (planThreeWayDir, encryptsOver) — the same as settleAnchorUpload's.
 */
export function encryptedOverPlain(o: { local: string; remote: string; base: string | null; normalize?: (content: string) => string | null }): string | null {
  const [l, r] = [read(o.local, o.normalize), read(o.remote, o.normalize)]
  const b = o.base === null ? null : read(o.base, o.normalize)
  if (!l || !r || !b || !l.encrypted || r.encrypted || b.encrypted) return null
  return encryptedOverPlainDoc(l, r, b) ?? o.local
}

export type AnchorUploadSettlement = { kind: 'done' | 'upload'; content: string; holds: boolean } | { kind: 'conflict' }

/**
 * The upload of a note.md was refused: the remote is not the version it was
 * written on. When one of the two only changed its stamps since that version
 * there is nothing to decide, and no reason to reconcile the folder:
 *   - 'done'    → the remote is already what should be there;
 *   - 'upload'  → `content` goes up, on top of the remote version just read
 *                 (a rejection of that one: read again);
 *   - 'conflict' → both really changed (or it can't be told, or the one that did
 *                  dropped a section or encrypted the note): the folder is reconciled.
 *                  Except a note encrypted here over a plain version there (of a
 *                  plain base): the encryption goes up ('upload') whatever changed
 *                  there — its section files are deleted only while they hold what
 *                  it encrypted (an edit made there is kept apart, unencrypted), and
 *                  a change of the note itself (a section deleted, renamed…) gives
 *                  way to it: nothing of its text is lost, and the note stays encrypted.
 * `holds`: whether the disk may take `content` as its own version of the file —
 * false when the remote changed something else (its sections may not be here
 * yet): the file on disk stays as it is, with its base, and the next ordinary
 * pull brings that change.
 */
export function settleAnchorUpload(o: {
  base: string | null
  local: string
  remote: string
  nowIso: string
  normalize?: (content: string) => string | null
}): AnchorUploadSettlement {
  const [l, r] = [read(o.local, o.normalize), read(o.remote, o.normalize)]
  if (!l || !r) return { kind: 'conflict' }
  const b = o.base === null ? null : read(o.base, o.normalize)
  const [lm, rm] = [docMeaning(l), docMeaning(r)]
  const bm = b ? docMeaning(b) : null
  // Encrypted here over a plain version there: the encryption goes up, whatever
  // that version changed. What was written there meanwhile is in its section
  // files, which this encryption deletes only while they hold what it
  // encrypted (else they are kept apart, unencrypted: the edit is not lost);
  // what it changed of the note itself (a section deleted, renamed, added) can't
  // be put inside a ciphertext this side can't read: it gives way to the
  // encryption (the text of an added section is kept apart the same way).
  if (l.encrypted && !r.encrypted && b && !b.encrypted) return { kind: 'upload', content: encryptedOverPlainDoc(l, r, b) ?? o.local, holds: true }
  if (lm !== rm) {
    if (lm !== bm && rm !== bm) return { kind: 'conflict' }
    // A section edited on the other side may be behind its stamp: dropping it,
    // or encrypting over it, is for the pull.
    const [mine, theirs] = lm === bm ? [r, l] : [l, r]
    const listed = (mine.items ?? []).map((it) => it.file)
    if (l.encrypted !== r.encrypted || (theirs.items ?? []).some((it) => !listed.includes(it.file))) return { kind: 'conflict' }
  }
  const merged = mergeVersions({
    local: o.local,
    remote: o.remote,
    base: o.base,
    sectionFilesOnDisk: new Set(),
    knownSectionFiles: new Set(),
    keepLocalUpdated: true,
    keptLocalSectionFiles: new Set(),
    nowIso: o.nowIso,
    normalize: o.normalize,
  })
  if (merged.source === 'whole') return { kind: 'conflict' }
  return { kind: merged.content === o.remote ? 'done' : 'upload', content: merged.content, holds: lm === rm || rm === bm }
}
