// Seeded generator of (base, local, remote) checklists that KNOWS the truth: every
// item carries a uid that never reaches the text and every operation says which
// item and attribute it touches. Hence the ORACLE: when the operations of the two
// sides are compatible, the expected result is applying both, with no ⚠️ marks.
// No production code is imported: the model must not inherit its bugs.
// (sectionShapes.ts is the other generator: every shape of a note.)

export const ROBOT = '\u{1F916}'
export const WARN = '\u26A0'

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

class Rng {
  private readonly next: () => number
  constructor(seed: number) { this.next = mulberry32(seed) }
  int(n: number): number { return Math.floor(this.next() * n) }
  chance(p: number): boolean { return this.next() < p }
  pick<T>(items: readonly T[]): T { return items[this.int(items.length)] }
}

export type Kind = 'task' | 'bullet' | 'para' | 'head' | 'gap'

export interface Item {
  uid: number
  kind: Kind
  text: string
  checked: boolean
  marker: { id: string; state: string } | null
  /** A continuation line of the item (a line break inside it), or ''. */
  cont: string
  /** 0 = top level, 1 = a sub-item (hangs from the item above; moves and dies with it). */
  depth: 0 | 1
}

export function renderItem(it: Item): string[] {
  if (it.kind === 'gap') return ['']
  if (it.kind === 'para') return [it.text]
  if (it.kind === 'head') return [`## ${it.text}`]
  const pad = '  '.repeat(it.depth)
  const head = it.kind === 'bullet'
    ? `${pad}- ${it.text}`
    : `${pad}- [${it.checked ? 'x' : ' '}] ${it.text}${it.marker ? ` ${ROBOT}${it.marker.id}:${it.marker.state}` : ''}`
  return it.cont ? [head, it.cont] : [head]
}

export function renderDoc(doc: readonly Item[]): string {
  return doc.flatMap(renderItem).join('\n')
}

export type Op =
  | { k: 'check'; u: number }
  | { k: 'uncheck'; u: number }
  | { k: 'state'; u: number; state: string }
  | { k: 'addMarker'; u: number; id: string }
  | { k: 'rmMarker'; u: number }
  | { k: 'edit'; u: number; text: string }
  /** The continuation line of an item ('' = none). */
  | { k: 'cont'; u: number; text: string }
  | { k: 'insert'; item: Item; after: number | null }
  /** The item and what hangs from it. */
  | { k: 'delete'; u: number }
  /** The item and what hangs from it, to right after the block of `after` (null = top). */
  | { k: 'move'; u: number; after: number | null }

/** The item at `i` with its sub-items. */
function blockAt(doc: readonly Item[], i: number): Item[] {
  let j = i + 1
  if (doc[i].depth === 0 && (doc[i].kind === 'task' || doc[i].kind === 'bullet')) while (j < doc.length && doc[j].depth === 1) j++
  return doc.slice(i, j)
}

export interface Applied { doc: Item[]; skipped: boolean }

/** Applies one op by uid. `skipped`: a place it refers to (an anchor) is gone. A missing TARGET is a silent no-op. */
export function applyOp(doc: readonly Item[], op: Op): Applied {
  const at = (u: number) => doc.findIndex((x) => x.uid === u)
  const set = (u: number, fn: (it: Item) => Item | null): Applied => {
    const i = at(u)
    if (i < 0) return { doc: [...doc], skipped: false }
    const next = fn(doc[i])
    if (!next) return { doc: [...doc], skipped: false }
    const out = [...doc]
    out[i] = next
    return { doc: out, skipped: false }
  }
  switch (op.k) {
    case 'check': return set(op.u, (it) => (it.kind === 'task' ? { ...it, checked: true } : null))
    case 'uncheck': return set(op.u, (it) => (it.kind === 'task' ? { ...it, checked: false } : null))
    case 'state': return set(op.u, (it) => (it.marker ? { ...it, marker: { id: it.marker.id, state: op.state } } : null))
    case 'addMarker': return set(op.u, (it) => (it.kind === 'task' && !it.marker ? { ...it, marker: { id: op.id, state: 'queued' } } : null))
    case 'rmMarker': return set(op.u, (it) => (it.marker ? { ...it, marker: null } : null))
    case 'edit': return set(op.u, (it) => ({ ...it, text: op.text }))
    case 'cont': return set(op.u, (it) => (it.kind === 'task' || it.kind === 'bullet' ? { ...it, cont: op.text } : null))
    case 'insert': {
      if (at(op.item.uid) >= 0) return { doc: [...doc], skipped: false }
      if (op.after === null) return { doc: [op.item, ...doc], skipped: false }
      const i = at(op.after)
      if (i < 0) return { doc: [...doc, op.item], skipped: true }
      const end = i + blockAt(doc, i).length
      return { doc: [...doc.slice(0, end), op.item, ...doc.slice(end)], skipped: false }
    }
    case 'delete': {
      const i = at(op.u)
      if (i < 0) return { doc: [...doc], skipped: false }
      const gone = new Set(blockAt(doc, i).map((x) => x.uid))
      return { doc: doc.filter((x) => !gone.has(x.uid)), skipped: false }
    }
    case 'move': {
      const i = at(op.u)
      if (i < 0) return { doc: [...doc], skipped: false }
      const block = blockAt(doc, i)
      const ids = new Set(block.map((x) => x.uid))
      if (op.after !== null && ids.has(op.after)) return { doc: [...doc], skipped: false }
      const rest = doc.filter((x) => !ids.has(x.uid))
      if (op.after === null) return { doc: [...block, ...rest], skipped: false }
      const j = rest.findIndex((x) => x.uid === op.after)
      if (j < 0) return { doc: [...doc], skipped: true }
      const end = j + blockAt(rest, j).length
      return { doc: [...rest.slice(0, end), ...block, ...rest.slice(end)], skipped: false }
    }
  }
}

export function applyAll(doc: readonly Item[], ops: readonly Op[]): Applied {
  let cur: Item[] = [...doc]
  let skipped = false
  for (const op of ops) {
    const r = applyOp(cur, op)
    cur = r.doc
    skipped = skipped || r.skipped
  }
  return { doc: cur, skipped }
}

export interface Case {
  seed: number
  base: Item[]
  opsL: Op[]
  opsR: Op[]
}

type Attr = 'text' | 'cont' | 'checked' | 'marker'
const attrOf = (it: Item, a: Attr): string => (a === 'text' ? it.text : a === 'cont' ? it.cont : a === 'checked' ? String(it.checked) : it.marker ? `${it.marker.id}:${it.marker.state}` : '')

export interface Truth {
  base: string
  local: string
  remote: string
  /** The two sets of operations do not contradict each other. */
  compatible: boolean
  /** Why not (first reason). */
  reason: string
  /** Applying L then R and R then L gives the same sequence: the expected text is exact. */
  orderDefined: boolean
  /** Expected text (L then R). Exact when orderDefined; else only its lines as a multiset. */
  expected: string
  /** Some side moved something. */
  hasMove: boolean
  /** Both sides changed (different attributes of) one item. */
  sameItem: boolean
  /** Smallest distance in base positions between an item L touched and one R touched (Infinity = none). */
  distance: number
  /** Texts a side wrote that the base did not have (new or edited): must survive every merge. */
  newTexts: string[]
  /** Text of a task → the boxes and agent ids ITS item has on some version. */
  owners: Map<string, { boxes: Set<boolean>; ids: Set<string> }>
}

export function truthOf(c: Case): Truth {
  const L = applyAll(c.base, c.opsL).doc
  const R = applyAll(c.base, c.opsR).doc
  const byUid = (doc: readonly Item[]) => new Map(doc.map((x) => [x.uid, x]))
  const mb = byUid(c.base)
  const ml = byUid(L)
  const mr = byUid(R)
  let compatible = true
  let reason = ''
  let sameItem = false
  const touchedL: number[] = []
  const touchedR: number[] = []
  const order = (doc: readonly Item[]) => doc.filter((x) => mb.has(x.uid)).map((x) => x.uid).join(',')
  const baseOrder = (keep: Map<number, Item>) => c.base.filter((x) => keep.has(x.uid)).map((x) => x.uid).join(',')
  c.base.forEach((b, i) => {
    const l = ml.get(b.uid)
    const r = mr.get(b.uid)
    const changed = (s: Item | undefined) => (s ? (['text', 'cont', 'checked', 'marker'] as Attr[]).filter((a) => attrOf(s, a) !== attrOf(b, a)) : [])
    const cl = changed(l)
    const cr = changed(r)
    if (!l || cl.length) touchedL.push(i)
    if (!r || cr.length) touchedR.push(i)
    if ((!l && cr.length) || (!r && cl.length)) { compatible = false; reason ||= 'deleted vs edited' }
    if (l && r) {
      for (const a of cl) if (cr.includes(a) && attrOf(l, a) !== attrOf(r, a)) { compatible = false; reason ||= `the same attribute (${a}), two values` }
      if (cl.length && cr.length) sameItem = true
    }
  })
  // A sub-item written under an item the other side deleted: an edit of what was deleted.
  for (const [side, other] of [[L, mr], [R, ml]] as const) {
    let parent: Item | null = null
    for (const it of side) {
      if (it.depth === 0) { parent = it; continue }
      const b = mb.get(it.uid)
      const wrote = !b || renderItem(b).join('\n') !== renderItem(it).join('\n')
      if (wrote && parent && mb.has(parent.uid) && !other.has(parent.uid)) { compatible = false; reason ||= 'written under a deleted item' }
    }
  }
  const hasMove = order(L) !== baseOrder(ml) || order(R) !== baseOrder(mr)
  for (const op of [...c.opsL.map((o) => ['L', o] as const), ...c.opsR.map((o) => ['R', o] as const)]) {
    const o = op[1]
    const i = c.base.findIndex((x) => x.uid === ('u' in o ? o.u : o.after ?? -1))
    if ((o.k === 'insert' || o.k === 'move') && i >= 0) (op[0] === 'L' ? touchedL : touchedR).push(i)
    if (o.k === 'insert' && o.after !== null) {
      const j = c.base.findIndex((x) => x.uid === o.after)
      if (j >= 0) (op[0] === 'L' ? touchedL : touchedR).push(j)
    }
  }
  let distance = Infinity
  for (const a of touchedL) for (const b of touchedR) distance = Math.min(distance, Math.abs(a - b))
  const e1 = applyAll(L, c.opsR)
  const e2 = applyAll(R, c.opsL)
  // Attributes: three-way on the NET change of each side (a side that ticked and
  // unticked changed nothing); the sequence: the ops of both, one after the other.
  const net = (it: Item): Item => {
    const b = mb.get(it.uid)
    const l = ml.get(it.uid)
    const r = mr.get(it.uid)
    if (!b) return l ?? r ?? it
    if (!l || !r) return it
    const pickA = <T>(get: (x: Item) => T, same: (x: T, y: T) => boolean): T => (same(get(l), get(b)) ? get(r) : get(l))
    return {
      ...it,
      text: pickA((x) => x.text, (x, y) => x === y),
      cont: pickA((x) => x.cont, (x, y) => x === y),
      checked: pickA((x) => x.checked, (x, y) => x === y),
      marker: pickA((x) => x.marker, (x, y) => (x ? `${x.id}:${x.state}` : '') === (y ? `${y.id}:${y.state}` : '')),
    }
  }
  const expected = renderDoc(e1.doc.map(net))
  const orderDefined = !e1.skipped && !e2.skipped && e1.doc.map((x) => x.uid).join(',') === e2.doc.map((x) => x.uid).join(',')
  const baseTexts = new Set(c.base.flatMap((x) => [x.text, x.cont]))
  const newTexts = [...new Set([...L, ...R].flatMap((x) => [x.text, x.cont]).filter((t) => t && !baseTexts.has(t)))]
  const owners = new Map<string, { boxes: Set<boolean>; ids: Set<string> }>()
  for (const uid of new Set([...c.base, ...L, ...R].map((x) => x.uid))) {
    const versions = [mb.get(uid), ml.get(uid), mr.get(uid)].filter((x): x is Item => !!x && x.kind === 'task')
    for (const text of new Set(versions.map((x) => x.text))) {
      const o = owners.get(text) ?? { boxes: new Set<boolean>(), ids: new Set<string>() }
      for (const v of versions) {
        o.boxes.add(v.checked)
        if (v.marker) o.ids.add(v.marker.id)
      }
      owners.set(text, o)
    }
  }
  return { base: renderDoc(c.base), local: renderDoc(L), remote: renderDoc(R), compatible, reason, orderDefined, expected, hasMove, sameItem, distance, newTexts, owners }
}

// ── Generator ────────────────────────────────────────────────────────────────

const NOUNS = ['informe', 'demo', 'factura', 'reunion', 'backup', 'boceto', 'pruebas', 'correo', 'release', 'presupuesto', 'guion', 'migracion']
const VERBS = ['revisar', 'preparar', 'enviar', 'cerrar', 'probar', 'escribir', 'llamar', 'ordenar', 'publicar', 'medir']
const EXTRA = ['nuevo', 'viejo', 'urgente', 'pendiente', 'final', 'interno', 'del cliente', 'de abril', 'con fotos', 'sin firmar', 'en papel', 'para el lunes', 'del equipo', 'de prueba', 'rapido', 'completo', 'azul', 'grande', 'corto', 'anual']
const STATES = ['queued', 'running', 'waiting', 'interrupted', 'review', 'done', 'failed']

interface Gen { rng: Rng; uid: number; word: number; tag: string; ids: Set<string> }

function phrase(g: Gen): string {
  const n = 2 + g.rng.int(4)
  const words: string[] = [g.rng.pick(VERBS)]
  for (let i = 0; i < n; i++) words.push(g.rng.pick(i % 2 === 0 ? NOUNS : EXTRA))
  return `${words.join(' ')} ${g.tag}${g.word++}.`
}
function agentId(g: Gen): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789'
  let id = ''
  do { id = ''; for (let i = 0; i < 5; i++) id += abc[g.rng.int(abc.length)] } while (g.ids.has(id))
  g.ids.add(id)
  return id
}
function newTask(g: Gen, depth: 0 | 1 = 0): Item {
  const checked = g.rng.chance(0.15)
  const marker = g.rng.chance(0.45) ? { id: agentId(g), state: checked ? 'done' : g.rng.pick(STATES.filter((s) => s !== 'done')) } : null
  return { uid: g.uid++, kind: 'task', text: phrase(g), checked, marker, cont: depth === 0 && g.rng.chance(0.12) ? `sigue ${phrase(g)}` : '', depth }
}

function genBase(g: Gen): Item[] {
  const out: Item[] = []
  const plainItem = (kind: Kind, text: string): Item => ({ uid: g.uid++, kind, text, checked: false, marker: null, cont: '', depth: 0 })
  if (g.rng.chance(0.3)) out.push(plainItem('head', phrase(g)))
  const n = 2 + g.rng.int(7)
  for (let i = 0; i < n; i++) {
    out.push(g.rng.chance(0.1) ? plainItem('bullet', phrase(g)) : newTask(g))
    if (g.rng.chance(0.12)) out.push(newTask(g, 1))
  }
  if (g.rng.chance(0.3)) {
    out.push(plainItem('gap', ''), plainItem('para', `Nota: ${phrase(g)}.`))
    if (g.rng.chance(0.5)) out.push(plainItem('para', `Otra: ${phrase(g)}.`))
  }
  return out
}

export const OP_KINDS = ['check', 'check+end', 'uncheck', 'state', 'addMarker', 'rmMarker', 'edit', 'cont', 'insert', 'delete', 'move', 'moveEnd'] as const
export type OpKind = (typeof OP_KINDS)[number]
const WEIGHTS: Array<[OpKind, number]> = [
  ['check', 3], ['check+end', 2], ['uncheck', 0.7], ['state', 4], ['addMarker', 0.8], ['rmMarker', 0.5],
  ['edit', 2.5], ['cont', 1], ['insert', 2], ['delete', 1.2], ['move', 2], ['moveEnd', 1],
]

function genOp(g: Gen, doc: readonly Item[], kind: OpKind, avoid: ReadonlySet<number>): Op[] | null {
  const { rng } = g
  const pick = (ok: (it: Item) => boolean): Item | null => {
    const c = doc.filter((it) => !avoid.has(it.uid) && it.kind !== 'gap' && ok(it))
    return c.length ? rng.pick(c) : null
  }
  /** Last top-level list item of the list `it` is in (its run of list items). */
  const listOf = (it: Item): Item[] => {
    const i = doc.findIndex((x) => x.uid === it.uid)
    const isList = (x: Item) => x.kind === 'task' || x.kind === 'bullet'
    let a = i
    while (a > 0 && isList(doc[a - 1])) a--
    let b = i
    while (b + 1 < doc.length && isList(doc[b + 1])) b++
    return doc.slice(a, b + 1)
  }
  const top = (it: Item) => it.depth === 0 && (it.kind === 'task' || it.kind === 'bullet')
  const toEnd = (it: Item): Op | null => {
    const tops = listOf(it).filter((x) => x.depth === 0)
    const last = tops[tops.length - 1]
    return last.uid === it.uid ? null : { k: 'move', u: it.uid, after: last.uid }
  }
  switch (kind) {
    case 'check': { const it = pick((x) => x.kind === 'task' && !x.checked); return it && [{ k: 'check', u: it.uid }] }
    case 'check+end': {
      // The app's "move checked to the bottom": tick, the marker (if any) goes to done, the task to the end of its list.
      const it = pick((x) => x.kind === 'task' && !x.checked && top(x))
      const mv = it && toEnd(it)
      if (!it || !mv) return null
      return [{ k: 'check', u: it.uid }, ...(it.marker ? [{ k: 'state', u: it.uid, state: 'done' } as Op] : []), mv]
    }
    case 'uncheck': { const it = pick((x) => x.kind === 'task' && x.checked); return it && [{ k: 'uncheck', u: it.uid }] }
    case 'state': {
      const it = pick((x) => !!x.marker)
      if (!it) return null
      const state = rng.pick(STATES.filter((s) => s !== (it.marker as { state: string }).state))
      return [{ k: 'state', u: it.uid, state }, ...(state === 'done' && !it.checked && rng.chance(0.5) ? [{ k: 'check', u: it.uid } as Op] : [])]
    }
    case 'addMarker': { const it = pick((x) => x.kind === 'task' && !x.marker && !x.checked); return it && [{ k: 'addMarker', u: it.uid, id: agentId(g) }] }
    case 'rmMarker': { const it = pick((x) => !!x.marker); return it && [{ k: 'rmMarker', u: it.uid }] }
    case 'edit': {
      const it = pick(() => true)
      if (!it) return null
      const words = it.text.split(' ')
      // 0: a word more · 1: the last word replaced · 2: the first one · 3: rewritten from scratch
      const mode = rng.int(4)
      const text = mode === 0 ? `${it.text} ${g.tag}mas${g.word++}` : mode === 1 ? [...words.slice(0, -1), `${g.tag}otra${g.word++}`].join(' ') : mode === 2 ? [`${g.tag}otro${g.word++}`, ...words.slice(1)].join(' ') : phrase(g)
      return [{ k: 'edit', u: it.uid, text }]
    }
    case 'cont': {
      const it = pick((x) => x.kind === 'task' || x.kind === 'bullet')
      if (!it) return null
      const mode = it.cont ? rng.int(3) : 0
      return [{ k: 'cont', u: it.uid, text: mode === 1 ? '' : mode === 2 ? `${it.cont} ${g.tag}mas${g.word++}` : `sigue ${phrase(g)}` }]
    }
    case 'insert': {
      const it = pick((x) => x.kind !== 'head')
      const item: Item = it && it.kind === 'para'
        ? { uid: g.uid++, kind: 'para', text: `Apunte: ${phrase(g)}.`, checked: false, marker: null, cont: '', depth: 0 }
        : { uid: g.uid++, kind: 'task', text: phrase(g), checked: false, marker: null, cont: rng.chance(0.2) ? `sigue ${phrase(g)}` : '', depth: it ? it.depth : 0 }
      return it ? [{ k: 'insert', item, after: it.uid }] : null
    }
    case 'delete': { const it = pick(() => true); return it && blockOk(doc, it, avoid) ? [{ k: 'delete', u: it.uid }] : null }
    case 'move': {
      const it = pick(top)
      if (!it || !blockOk(doc, it, avoid)) return null
      const tops = listOf(it).filter((x) => x.depth === 0 && x.uid !== it.uid)
      if (tops.length === 0) return null
      const i = doc.findIndex((x) => x.uid === it.uid)
      const target = rng.pick(tops)
      const before = doc[i - 1]
      // "after the item it already follows" would be a no-op: go to the top of the list instead
      const prevTop = [...doc.slice(0, i)].reverse().find((x) => x.depth === 0)
      if (prevTop && prevTop.uid === target.uid) {
        const first = listOf(it)[0]
        if (first.uid === it.uid) return null
        const j = doc.findIndex((x) => x.uid === first.uid)
        return [{ k: 'move', u: it.uid, after: j > 0 ? doc[j - 1].uid : null }]
      }
      void before
      return [{ k: 'move', u: it.uid, after: target.uid }]
    }
    case 'moveEnd': { const it = pick(top); const mv = it && blockOk(doc, it, avoid) ? toEnd(it) : null; return mv ? [mv] : null }
  }
}

function blockOk(doc: readonly Item[], it: Item, avoid: ReadonlySet<number>): boolean {
  return blockAt(doc, doc.findIndex((x) => x.uid === it.uid)).every((x) => !avoid.has(x.uid))
}

export interface GenOptions {
  /** Probability that the remote keeps off the items local touched (default 0.6). */
  apart?: number
}

export function genCase(seed: number, opts: GenOptions = {}): Case & { kindsL: OpKind[]; kindsR: OpKind[] } {
  const rng = new Rng(seed)
  const ids = new Set<string>()
  const base = genBase({ rng, uid: 0, word: 1, tag: 'b', ids })
  const side = (tag: string, uid0: number, avoid: ReadonlySet<number>) => {
    const g: Gen = { rng, uid: uid0, word: 1, tag, ids }
    const ops: Op[] = []
    const kinds: OpKind[] = []
    let doc: Item[] = [...base]
    const n = 1 + rng.int(4)
    for (let k = 0; k < n; k++) {
      for (let attempt = 0; attempt < 8; attempt++) {
        let at = rng.int(1000) / 1000 * WEIGHTS.reduce((s, [, w]) => s + w, 0)
        let kind: OpKind = WEIGHTS[0][0]
        for (const [kd, w] of WEIGHTS) { at -= w; if (at < 0) { kind = kd; break } }
        const made = genOp(g, doc, kind, avoid)
        if (!made) continue
        const next = applyAll(doc, made).doc
        if (renderDoc(next) === renderDoc(doc)) continue
        doc = next
        ops.push(...made)
        kinds.push(kind)
        break
      }
    }
    return { ops, kinds, doc }
  }
  const L = side('l', 1000, new Set())
  const apart = rng.chance(opts.apart ?? 0.6)
  const touched = new Set<number>()
  if (apart) {
    const now = new Map(L.doc.map((x) => [x.uid, x]))
    for (const b of base) {
      const l = now.get(b.uid)
      if (!l || renderItem(l).join('\n') !== renderItem(b).join('\n')) touched.add(b.uid)
    }
    for (const op of L.ops) if (op.k === 'move') touched.add(op.u)
  }
  const R = side('r', 2000, touched)
  return { seed, base, opsL: L.ops, opsR: R.ops, kindsL: L.kinds, kindsR: R.kinds }
}

// ── Checks on a merge result ─────────────────────────────────────────────────

export interface Verdict {
  marks: number
  /** Agent ids on more than one line. */
  dupIds: string[]
  /** Non-blank lines (box and marker state aside) more than once. */
  dupLines: string[]
  /** New / edited texts of a side that are not in the result. */
  lost: string[]
  /** Compatible case with no marks whose text is not the expected one. */
  wrong: boolean
  /** ...and not even its lines are (something beyond the order differs). */
  wrongContent: boolean
  /** Lines with a box or an agent id no version of their item has: an attribute that went to another line. */
  stolen: string[]
}

const normLine = (l: string) => l.replace(/^([ \t]*[-*+] \[)[ xX]\]/, '$1]').replace(new RegExp(`${ROBOT}([a-z0-9]{5}):[A-Za-z][A-Za-z0-9_-]*`, 'gu'), `${ROBOT}$1`).trim()

export function judge(t: Truth, content: string): Verdict {
  const lines = content.split(/\r?\n/)
  const marks = lines.filter((l) => l.startsWith(`> ${WARN}`)).length
  const ids = new Map<string, number>()
  const seen = new Map<string, number>()
  for (const l of lines) {
    if (!l.trim() || l.startsWith(`> ${WARN}`)) continue
    for (const m of l.matchAll(new RegExp(`${ROBOT}([a-z0-9]{5}):`, 'gu'))) ids.set(m[1], (ids.get(m[1]) ?? 0) + 1)
    const k = normLine(l)
    seen.set(k, (seen.get(k) ?? 0) + 1)
  }
  const lost = t.newTexts.filter((x) => !content.includes(x))
  let wrong = false
  let wrongContent = false
  if (t.compatible && marks === 0) {
    wrongContent = [...lines].sort().join('\n') !== t.expected.split('\n').sort().join('\n')
    wrong = t.orderDefined ? content !== t.expected : wrongContent
  }
  const stolen: string[] = []
  for (const l of lines) {
    const m = /^[ \t]*- \[([ x])\] (.*)$/.exec(l)
    if (!m) continue
    const mk = new RegExp(`^(.*) ${ROBOT}([a-z0-9]{5}):\\S+$`, 'u').exec(m[2])
    const o = t.owners.get(mk ? mk[1] : m[2])
    if (o && (!o.boxes.has(m[1] === 'x') || (mk && !o.ids.has(mk[2])))) stolen.push(l)
  }
  return {
    marks,
    dupIds: [...ids].filter(([, n]) => n > 1).map(([id]) => id),
    dupLines: [...seen].filter(([, n]) => n > 1).map(([l]) => l),
    lost,
    wrong,
    wrongContent,
    stolen,
  }
}

// ── Shrinking ────────────────────────────────────────────────────────────────

/** The smallest case (fewest ops, then fewest base items) that still `fails`. Greedy to a fixpoint. */
export function shrink(start: Case, fails: (c: Case) => boolean): Case {
  let best: Case = { seed: start.seed, base: start.base, opsL: start.opsL, opsR: start.opsR }
  const attempt = (c: Case): boolean => {
    let ok = false
    try { ok = fails(c) } catch { ok = false }
    if (ok) best = c
    return ok
  }
  let progress = true
  let budget = 3000
  while (progress && budget > 0) {
    progress = false
    for (const side of ['opsL', 'opsR'] as const) {
      for (let i = best[side].length - 1; i >= 0 && budget-- > 0; i--) {
        if (attempt({ ...best, [side]: best[side].filter((_, k) => k !== i) })) progress = true
      }
    }
    for (let i = best.base.length - 1; i >= 0 && budget-- > 0; i--) {
      if (attempt({ ...best, base: best.base.filter((_, k) => k !== i) })) progress = true
    }
    // simpler items: no continuation line, top level
    for (let i = 0; i < best.base.length && budget-- > 0; i++) {
      const it = best.base[i]
      if (it.cont && attempt({ ...best, base: best.base.map((x, k) => (k === i ? { ...x, cont: '' } : x)) })) progress = true
    }
    // ops that no longer do anything
    for (const side of ['opsL', 'opsR'] as const) {
      const kept: Op[] = []
      let doc: Item[] = [...best.base]
      for (const op of best[side]) {
        const next = applyOp(doc, op).doc
        if (renderDoc(next) !== renderDoc(doc)) kept.push(op)
        doc = next
      }
      if (kept.length < best[side].length) best = { ...best, [side]: kept }
    }
  }
  return best
}

export function describeOp(c: Case, op: Op): string {
  const ix = (u: number | null) => {
    if (u === null) return 'the top'
    const i = c.base.findIndex((x) => x.uid === u)
    return i >= 0 ? `#${i}` : `new${u}`
  }
  switch (op.k) {
    case 'insert': return `insert after ${ix(op.after)}`
    case 'move': return `move ${ix(op.u)} after ${ix(op.after)}`
    case 'state': return `state ${ix(op.u)}→${op.state}`
    default: return `${op.k} ${ix(op.u)}`
  }
}

export function formatCase(c: Case): string {
  const t = truthOf(c)
  const ops = (list: readonly Op[]) => list.map((o) => describeOp(c, o)).join(' · ') || '(nothing)'
  const show = (name: string, text: string) => `${name}:\n${text.split('\n').map((l) => `    ${l}`).join('\n')}`
  return [`seed ${c.seed} · local: ${ops(c.opsL)} · remote: ${ops(c.opsR)}`, show('base', t.base), show('local', t.local), show('remote', t.remote), show('expected', t.expected)].join('\n')
}
