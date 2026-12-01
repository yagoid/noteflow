// Seeded generator of (base, local, remote) sections made of EVERY shape a note
// has — checklists, numbered lists, nested items, kanban boards, tables, code,
// drawings, prose, ⚠️ blocks of older clients — and of what a person does to
// them on two devices. It knows the truth: which node and attribute each side
// wrote, and the text of applying both. No production code is imported.
// (sectionModel.ts is the other generator: checklists only, with a finer oracle.)
import { mulberry32, ROBOT, WARN } from './sectionModel'

export type NodeKind = 'task' | 'bullet' | 'ol' | 'para' | 'head' | 'table' | 'code' | 'mermaid' | 'scene' | 'board' | 'column' | 'card' | 'raw'

export interface Node {
  u: number
  kind: NodeKind
  text: string
  box: boolean
  state: string
  id: string
  /** A continuation line of an item, or ''. */
  cont: string
  /** The 📅 annotation of a task, or ''. */
  due: string
  /** Children: sub-items of an item, columns of a board, cards of a column, rows / lines / elements of a block. */
  kids: Node[]
}

type Doc = Node[]

export interface Op {
  name: string
  /** Attributes written, `<uid>:<attr>` ('text', 'box', 'state', 'del', 'pos'). */
  writes: string[]
  run: (doc: Doc) => Doc
}

class Rng {
  private readonly next: () => number
  constructor(seed: number) { this.next = mulberry32(seed) }
  int(n: number): number { return Math.floor(this.next() * n) }
  chance(p: number): boolean { return this.next() < p }
  pick<T>(items: readonly T[]): T { return items[this.int(items.length)] }
}

// ── Text ─────────────────────────────────────────────────────────────────────

const F = '```'
const box = (n: Node) => (n.box ? '[x]' : '[ ]')
const marker = (n: Node) => (n.id ? ` ${ROBOT}${n.id}:${n.state}` : '')

function itemLines(n: Node, depth: number, ord: number): string[] {
  const pad = '  '.repeat(depth)
  const head = n.kind === 'ol' ? `${pad}${ord}. ${n.text}` : n.kind === 'bullet' ? `${pad}- ${n.text}` : `${pad}- ${box(n)} ${n.text}${n.due ? ` \u{1F4C5}${n.due}` : ''}${marker(n)}`
  return [head, ...(n.cont ? [n.cont] : []), ...n.kids.flatMap((k) => itemLines(k, depth + 1, 1))]
}

function nodeLines(n: Node, ord: number): string[] {
  switch (n.kind) {
    case 'task': case 'bullet': case 'ol': return itemLines(n, 0, ord)
    case 'para': return [n.text]
    case 'head': return [`## ${n.text}`]
    case 'table': return ['| k | v |', '| --- | --- |', ...n.kids.map((r) => `| ${r.kids[0].text} | ${r.kids[1].text} |`)]
    case 'code': return [`${F}js`, ...n.kids.map((k) => `  ${k.text}`), F]
    case 'mermaid': return ['<!-- drawing -->', `${F}mermaid`, 'flowchart TD', ...n.kids.map((k) => `  ${k.text}`), F, '<!-- /drawing -->']
    case 'scene': return ['<!-- drawing height="320" -->', `${F}excalidraw`, '{"type":"excalidraw","version":2}', ...n.kids.map((k) => `{"id":"e${k.u}","type":"rectangle","x":1,"text":"${k.text}"}`), F, '<!-- /drawing -->']
    case 'board': return ['<!-- kanban done="Done" -->', ...n.kids.flatMap((c) => [`- ${c.text}`, ...c.kids.map((k) => `  - ${box(k)} ${k.text}${marker(k)}`)]), '<!-- /kanban -->']
    case 'raw': return n.text.split('\n')
    default: return []
  }
}

const isItem = (n: Node) => n.kind === 'task' || n.kind === 'bullet' || n.kind === 'ol'

/** Items of one kind touch each other; everything else has a blank line around it. */
export function render(doc: Doc): string {
  const out: string[] = []
  let ord = 0
  doc.forEach((n, i) => {
    const prev = doc[i - 1]
    if (prev && !(isItem(n) && isItem(prev))) out.push('')
    ord = n.kind === 'ol' && prev && prev.kind === 'ol' ? ord + 1 : 1
    out.push(...nodeLines(n, ord))
  })
  return out.join('\n')
}

// ── Tree edits by uid ────────────────────────────────────────────────────────

const clone = (doc: Doc): Doc => doc.map((n) => ({ ...n, kids: clone(n.kids) }))

function walk(doc: Doc, fn: (n: Node, list: Doc, i: number, parent: Node | null) => void, parent: Node | null = null): void {
  for (let i = 0; i < doc.length; i++) {
    fn(doc[i], doc, i, parent)
    walk(doc[i].kids, fn, doc[i])
  }
}

function at(doc: Doc, u: number): { list: Doc; i: number } | null {
  let found: { list: Doc; i: number } | null = null
  walk(doc, (n, list, i) => { if (n.u === u) found = { list, i } })
  return found
}

const setOp = (u: number, attr: string, name: string, fn: (n: Node) => void): Op => ({
  name: `${name} #${u}`,
  writes: [`${u}:${attr}`],
  run: (doc) => {
    const d = clone(doc)
    const p = at(d, u)
    if (p) fn(p.list[p.i])
    return d
  },
})

/** Everything under a node (its uid included). */
function under(n: Node): number[] {
  return [n.u, ...n.kids.flatMap(under)]
}

// ── Generator ────────────────────────────────────────────────────────────────

const VERBS = ['revisar', 'preparar', 'enviar', 'cerrar', 'probar', 'escribir', 'llamar']
const NOUNS = ['informe', 'demo', 'factura', 'reunion', 'backup', 'boceto', 'correo']
const STATES = ['queued', 'running', 'waiting', 'interrupted', 'review', 'failed', 'done']
const LABELS: Array<[string, string, string]> = [
  [`${WARN}️ Sync conflict (2026-11-20 10:00) — version from PC-A:`, `${WARN}️ Sync conflict — version already synced:`, `${WARN}️ End of sync conflict`],
  [`${WARN}️ Conflicto de sincronización (2026-11-20 10:00) — versión de PC-B:`, `${WARN}️ Conflicto de sincronización — versión ya sincronizada:`, `${WARN}️ Fin del conflicto de sincronización`],
  [`${WARN}️ Sync conflict — this device’s version:`, `${WARN}️ Sync conflict — version from another device:`, `${WARN}️ End of sync conflict`],
  [`${WARN}️ Sync conflict — version already synced:`, `${WARN}️ Sync conflict (2026-11-20 10:00) — version from PC-A:`, `${WARN}️ End of sync conflict`],
]

interface Gen { rng: Rng; u: number; w: number; tag: string; ids: Set<string> }

const word = (g: Gen) => `${g.tag}${g.w++}`
const phrase = (g: Gen) => `${g.rng.pick(VERBS)} ${g.rng.pick(NOUNS)} ${word(g)} ${word(g)}`
function node(g: Gen, kind: NodeKind, text = phrase(g), kids: Node[] = []): Node {
  return { u: g.u++, kind, text, box: false, state: '', id: '', cont: '', due: '', kids }
}
function task(g: Gen, kind: NodeKind = 'task'): Node {
  const n = node(g, kind)
  n.box = g.rng.chance(0.2)
  if (kind === 'task' && g.rng.chance(0.15)) n.cont = `sigue ${phrase(g)}`
  if (kind === 'task' && g.rng.chance(0.2)) n.due = `2026-12-${10 + g.rng.int(20)}`
  if (g.rng.chance(0.35)) {
    do { n.id = Array.from({ length: 5 }, () => 'abcdefghij0123456789'[g.rng.int(20)]).join('') } while (g.ids.has(n.id))
    g.ids.add(n.id)
    n.state = n.box ? 'done' : g.rng.pick(STATES.slice(0, 5))
  }
  return n
}
const many = <T>(n: number, make: () => T): T[] => Array.from({ length: n }, make)

function rawBlock(g: Gen): Node {
  const [a, b, e] = g.rng.pick(LABELS)
  const line = () => `- [ ] ${phrase(g)}`
  const block = (first: string[], second: string[]) => [`> ${a}`, '', ...first, '', `> ${b}`, '', ...second, '', `> ${e}`]
  const kind = g.rng.int(5)
  if (kind === 0) return node(g, 'raw', block(block([line()], [line()]), [line()]).join('\n')) // nested
  if (kind === 1) return node(g, 'raw', `> ${g.rng.pick([a, b, e])}`) // a marker on its own
  return node(g, 'raw', block([line()], [line()]).join('\n'))
}

function genDoc(g: Gen): Doc {
  const out: Doc = []
  const n = 1 + g.rng.int(4)
  for (let i = 0; i < n; i++) {
    switch (g.rng.int(9)) {
      case 0: case 1: {
        for (const t of many(2 + g.rng.int(4), () => task(g))) {
          if (g.rng.chance(0.25)) t.kids = many(1 + g.rng.int(2), () => task(g))
          out.push(t)
        }
        break
      }
      case 2: out.push(...many(2 + g.rng.int(4), () => node(g, 'ol'))); break
      case 3: out.push(node(g, 'head'), node(g, 'para'), ...many(g.rng.int(2), () => node(g, 'para'))); break
      case 4: out.push(node(g, 'table', '', many(1 + g.rng.int(3), () => node(g, 'para', '', [node(g, 'para', word(g)), node(g, 'para', word(g))])))); break
      case 5: out.push(node(g, 'code', '', many(1 + g.rng.int(4), () => node(g, 'para', `const ${word(g)} = ${word(g)}`)))); break
      case 6: out.push(g.rng.chance(0.5)
        ? node(g, 'mermaid', '', many(1 + g.rng.int(3), () => node(g, 'para', `${word(g)} --> ${word(g)}`)))
        : node(g, 'scene', '', many(1 + g.rng.int(4), () => node(g, 'para', word(g))))); break
      case 7: out.push(node(g, 'board', '', many(2 + g.rng.int(2), () => node(g, 'column', phrase(g), many(g.rng.int(3), () => task(g, 'card')))))); break
      default: out.push(rawBlock(g))
    }
  }
  return out
}

function genOp(g: Gen, doc: Doc, avoid: ReadonlySet<string>): Op | null {
  const all: Array<{ n: Node; list: Doc; i: number; parent: Node | null }> = []
  walk(doc, (n, list, i, parent) => all.push({ n, list, i, parent }))
  const { rng } = g
  const free = (n: Node) => !under(n).some((u) => ['text', 'box', 'state', 'del', 'pos', 'kids', 'cont', 'due'].some((a) => avoid.has(`${u}:${a}`)))
  const pick = (ok: (x: (typeof all)[number]) => boolean) => {
    const c = all.filter((x) => free(x.n) && ok(x))
    return c.length ? rng.pick(c) : null
  }
  const leafText = (n: Node) => n.text !== '' && n.kind !== 'raw'
  const inside = new Map<number, Node>() // uid → the block (table, code…) it is a part of
  walk(doc, (n, _l, _i, parent) => { if (parent) inside.set(n.u, parent) })
  switch (rng.int(13)) {
    case 10: {
      const x = pick((y) => y.n.kind === 'task')
      const text = x && x.n.cont && rng.chance(0.4) ? '' : `sigue ${phrase(g)}`
      return x && setOp(x.n.u, 'cont', 'continuation', (n) => { n.cont = text })
    }
    case 11: {
      const x = pick((y) => y.n.kind === 'task')
      const due = x && x.n.due && rng.chance(0.3) ? '' : `2026-12-${10 + rng.int(20)}`
      return x && setOp(x.n.u, 'due', 'due date', (n) => { n.due = due })
    }
    case 12: {
      // a paragraph or a task at the very top
      const fresh = rng.chance(0.5) ? node(g, 'para') : task(g)
      return { name: `add #${fresh.u} at the top`, writes: [], run: (d) => [...clone([fresh]), ...clone(d)] }
    }
    case 0: case 1: {
      const x = pick((y) => leafText(y.n))
      if (!x) return null
      const extra = word(g)
      const text = rng.chance(0.6) ? `${x.n.text} ${extra}` : x.n.text.replace(/\S+$/, extra)
      return setOp(x.n.u, 'text', 'edit', (n) => { n.text = text })
    }
    case 2: case 3: {
      const x = pick((y) => y.n.kind === 'task' || y.n.kind === 'card')
      return x && setOp(x.n.u, 'box', 'tick', (n) => { n.box = !n.box })
    }
    case 4: {
      const x = pick((y) => y.n.id !== '')
      const state = rng.pick(STATES)
      return x && x.n.state !== state ? setOp(x.n.u, 'state', `state ${state}`, (n) => { n.state = state }) : null
    }
    case 5: {
      // delete: an item, a card, a row, a line, an element, a paragraph… never the last part of a block
      const x = pick((y) => y.n.kind !== 'column' && !(y.parent && y.parent.kids.length === 1 && !isItem(y.parent) && y.parent.kind !== 'column') && !(y.parent && y.parent.text === '' && y.n.kind === 'para' && y.parent.kind === 'para'))
      if (!x) return null
      const gone = under(x.n)
      return {
        name: `delete #${x.n.u}`,
        writes: gone.map((u) => `${u}:del`),
        run: (d0) => {
          const d = clone(d0)
          const p = at(d, x.n.u)
          if (p) p.list.splice(p.i, 1)
          return d
        },
      }
    }
    case 6: case 7: {
      // add next to a sibling
      const x = pick((y) => y.n.kind !== 'raw' && !(y.parent && y.parent.kind === 'para'))
      if (!x) return null
      const make = (): Node | null => {
        if (x.n.kind === 'task' || x.n.kind === 'card') return node(g, x.n.kind)
        if (x.n.kind === 'ol' || x.n.kind === 'bullet' || x.n.kind === 'column') return node(g, x.n.kind)
        if (!x.parent) return node(g, 'para')
        if (x.parent.kind === 'table') return node(g, 'para', '', [node(g, 'para', word(g)), node(g, 'para', word(g))])
        if (x.parent.kind === 'code') return node(g, 'para', `const ${word(g)} = ${word(g)}`)
        if (x.parent.kind === 'mermaid') return node(g, 'para', `${word(g)} --> ${word(g)}`)
        return x.parent.kind === 'scene' ? node(g, 'para', word(g)) : null
      }
      const fresh = make()
      if (!fresh) return null
      const around = x.parent ? [`${x.parent.u}:kids`] : []
      return {
        name: `add #${fresh.u} after #${x.n.u}`,
        writes: around,
        run: (d0) => {
          const d = clone(d0)
          const p = at(d, x.n.u)
          if (p) p.list.splice(p.i + 1, 0, ...clone([fresh]))
          return d
        },
      }
    }
    case 8: {
      // move among siblings
      const x = pick((y) => (isItem(y.n) || y.n.kind === 'card' || y.n.kind === 'column') && y.list.filter((s) => s.kind === y.n.kind || (isItem(s) && isItem(y.n))).length > 1)
      if (!x) return null
      const others = x.list.filter((s) => s.u !== x.n.u && (x.n.kind === 'ol' ? s.kind === 'ol' : s.kind === x.n.kind))
      if (others.length === 0) return null
      const target = rng.pick(others)
      return moveOp(x.n.u, target.u)
    }
    default: {
      // a card to another column
      const x = pick((y) => y.n.kind === 'card')
      const board = all.filter((y) => y.n.kind === 'column' && (!x || y.n.u !== x.parent?.u) && y.n.kids.length > 0)
      if (!x || board.length === 0) return null
      return moveOp(x.n.u, rng.pick(rng.pick(board).n.kids).u)
    }
  }
}

function moveOp(u: number, after: number): Op {
  return {
    name: `move #${u} after #${after}`,
    writes: [`${u}:pos`],
    run: (d0) => {
      const d = clone(d0)
      const p = at(d, u)
      if (!p) return d
      const [n] = p.list.splice(p.i, 1)
      const t = at(d, after)
      if (!t) return d0
      t.list.splice(t.i + 1, 0, n)
      return d
    },
  }
}

export interface Shape {
  seed: number
  base: string
  local: string
  remote: string
  opsL: string[]
  opsR: string[]
  /** No node attribute written by both sides, nothing deleted by one and touched by the other. */
  compatible: boolean
  /** Local then remote = remote then local: the exact expected text. */
  expected: string | null
  /** Every word that must be in the result. */
  words: string[]
}

export function genShape(seed: number): Shape {
  const rng = new Rng(seed)
  const ids = new Set<string>()
  const base = genDoc({ rng, u: 1, w: 1, tag: 'b', ids })
  const apart = rng.chance(0.6)
  const side = (tag: string, u: number, avoid: ReadonlySet<string>) => {
    const g: Gen = { rng, u, w: 1, tag, ids }
    const ops: Op[] = []
    let doc = base
    const n = 1 + rng.int(3)
    for (let k = 0; k < n; k++) {
      for (let a = 0; a < 6; a++) {
        const op = genOp(g, doc, avoid)
        if (!op) continue
        const next = op.run(doc)
        if (render(next) === render(doc)) continue
        doc = next
        ops.push(op)
        break
      }
    }
    return { ops, doc }
  }
  const L = side('l', 1000, new Set())
  const avoid = new Set<string>()
  if (apart) for (const op of L.ops) for (const w of op.writes) if (!w.endsWith(':kids')) avoid.add(w)
  const R = side('r', 2000, avoid)
  const run = (doc: Doc, ops: readonly Op[]) => ops.reduce((d, op) => op.run(d), doc)
  const lr = render(run(L.doc, R.ops))
  const rl = render(run(R.doc, L.ops))
  const writes = (ops: readonly Op[]) => new Set(ops.flatMap((o) => o.writes))
  const [wl, wr] = [writes(L.ops), writes(R.ops)]
  const uidOf = (w: string) => w.split(':')[0]
  const touched = (ws: ReadonlySet<string>) => new Set([...ws].map(uidOf))
  let compatible = ![...wl].some((w) => wr.has(w) && !w.endsWith(':kids'))
  for (const [a, b] of [[wl, wr], [wr, wl]] as const) {
    const t = touched(b)
    for (const w of a) if (w.endsWith(':del') && t.has(uidOf(w)) && ![...b].some((x) => x === w)) compatible = false
  }
  // A sub-item added (or a card moved) under something the other side deleted: an edit of it.
  const texts = (doc: Doc) => {
    const s = new Set<string>()
    walk(doc, (n) => { for (const w of `${n.text} ${n.cont}`.split(/[^A-Za-z0-9]+/)) if (/^[blr]\d+$/.test(w)) s.add(w) })
    return s
  }
  const [tb, tl, tr] = [texts(base), texts(L.doc), texts(R.doc)]
  const words = new Set<string>()
  for (const w of tl) if (!tb.has(w) || tr.has(w)) words.add(w)
  for (const w of tr) if (!tb.has(w)) words.add(w)
  return {
    seed,
    base: render(base),
    local: render(L.doc),
    remote: render(R.doc),
    opsL: L.ops.map((o) => o.name),
    opsR: R.ops.map((o) => o.name),
    compatible,
    expected: compatible && lr === rl ? lr : null,
    words: [...words],
  }
}
