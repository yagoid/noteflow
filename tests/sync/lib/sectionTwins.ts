// Seeded checklists of tasks with FEW texts: the same task for several dates, agent
// tasks, boxes and parents. Every task has an identity of its own (`uid`) the texts do
// not show, so what each side did to each one is known.
import { mulberry32, ROBOT, WARN } from './sectionModel'

export interface Task {
  uid: number
  text: string
  due: string
  id: string
  box: ' ' | 'x'
  /** The uid of the task it is under (0 = none). */
  parent: number
}

export interface TwinsCase {
  base: Task[]
  local: Task[]
  remote: Task[]
}

const TEXTS = ['riego', 'pan', 'llamar al banco', 'revisar y aprobar los cambios del mes']
const PARENTS = ['casa', 'huerto', 'oficina']
const DAYS = ['', '01', '08', '15', '22']

export function genTwins(seed: number): TwinsCase {
  const next = mulberry32(seed)
  const int = (n: number) => Math.floor(next() * n)
  const pick = <T>(list: readonly T[]) => list[int(list.length)]
  let uid = 0
  let ids = 0
  // Own date, agent task or neither: most of the twins of one seed differ in the same thing.
  const mode = int(3)
  const task = (parent: number): Task => ({
    uid: ++uid,
    text: pick(TEXTS.slice(0, 1 + int(TEXTS.length))),
    due: mode === 0 || int(4) === 0 ? pick(DAYS) : '',
    id: mode === 1 && int(2) ? `t${String(++ids).padStart(4, '0')}` : '',
    box: int(4) ? ' ' : 'x',
    parent,
  })
  const base: Task[] = []
  const parents: number[] = [0]
  for (const name of PARENTS.slice(0, int(PARENTS.length + 1))) {
    const p: Task = { uid: ++uid, text: name, due: '', id: '', box: ' ', parent: 0 }
    base.push(p)
    parents.push(p.uid)
    for (let n = int(3); n > 0; n--) base.push(task(p.uid))
  }
  for (let n = int(4); n > 0; n--) base.unshift(task(0))
  const edit = (): Task[] => {
    const out = base.map((t) => ({ ...t }))
    for (let n = 1 + int(3); n > 0; n--) {
      const what = int(5)
      const at = int(out.length)
      const t = out[at]
      if (what <= 1 || !t) {
        const parent = pick(parents)
        // At the end of its parent's, or at the top.
        let i = 0
        if (parent) for (i = out.findIndex((x) => x.uid === parent) + 1; i < out.length && out[i].parent === parent;) i++
        out.splice(i, 0, task(parent))
      } else if (parents.includes(t.uid)) t.box = t.box === 'x' ? ' ' : 'x'
      else if (what === 2) out.splice(at, 1)
      else if (what === 3) t.box = t.box === 'x' ? ' ' : 'x'
      else t.due = pick(DAYS.filter((d) => d !== t.due))
    }
    return out
  }
  return { base, local: edit(), remote: edit() }
}

const lineOf = (t: Task): string =>
  `${t.parent ? '  ' : ''}- [${t.box}] ${t.text}${t.due ? ` \u{1F4C5}2026-12-${t.due}` : ''}${t.id ? ` ${ROBOT}${t.id}:queued` : ''}`

export const twinsText = (tasks: readonly Task[]): string => tasks.map(lineOf).join('\n')

/** What says which task a line is: its parent, text, date and agent task. */
const nameOf = (tasks: readonly Task[], t: Task) => `${tasks.find((x) => x.uid === t.parent)?.text ?? ''}/${t.text}/${t.due}/${t.id}`

/** The tasks of a merged text. */
function readTwins(text: string): Array<{ name: string; box: string; bare: string }> {
  let parent = ''
  return text.split('\n').flatMap((line) => {
    const m = /^( *)- \[(.)\] (.*)$/.exec(line)
    if (!m) return []
    const id = new RegExp(` ${ROBOT}([a-z0-9]{5}):\\w+$`, 'u').exec(m[3])
    let rest = id ? m[3].slice(0, id.index) : m[3]
    const due = / \u{1F4C5}2026-12-(\d\d)$/u.exec(rest)
    rest = due ? rest.slice(0, due.index) : rest
    if (!m[1]) parent = rest
    return [{ name: `${m[1] ? parent : ''}/${rest}/${due?.[1] ?? ''}/${id?.[1] ?? ''}`, box: m[2], bare: rest }]
  })
}

/** What a merge got wrong: a task lost, or the box of one on another ('~': counted only). Only what the texts can tell. */
export function judgeTwins(c: TwinsCase, text: string): string[] {
  const out: string[] = []
  const got = readTwins(text)
  const marked = text.includes(WARN)
  const count = (list: readonly string[], x: string) => list.filter((y) => y === x).length
  const namesOf = (s: readonly Task[]) => s.map((t) => nameOf(s, t))
  const names = { b: namesOf(c.base), l: namesOf(c.local), r: namesOf(c.remote), m: got.map((g) => g.name) }
  const of = (s: readonly Task[], uid: number) => s.find((t) => t.uid === uid)
  // A new task of a date or an agent task of its own: as many as either side has.
  for (const x of new Set([...names.l, ...names.r])) {
    if (names.b.includes(x) || /\/\/$/.test(x)) continue
    // (A text there once at most in each of the three: its date and its place are attributes.)
    const text = x.split('/')[1]
    if ([c.base, c.local, c.remote].every((s) => s.filter((t) => t.text === text).length <= 1)) continue
    const fresh = (s: readonly Task[], n: readonly string[]) => s.filter((t, i) => n[i] === x && !of(c.base, t.uid)).length
    const want = Math.max(fresh(c.local, names.l), fresh(c.remote, names.r))
    // (One that carries more may be the same one: the date set on it, the agent task it was given.)
    const more = (n: string) => n.split('/').every((v, i) => v === x.split('/')[i] || (i > 1 && x.split('/')[i] === ''))
    // (The same agent task: there, the date another side took off it or not.)
    const id = x.split('/')[3]
    if (id && names.m.some((n) => n.endsWith(`/${id}`))) continue
    if (!marked && names.m.filter(more).length < want) out.push(`lost: ${x}`)
  }
  // Never fewer tasks of one text than those neither side deleted, plus the new ones of the side that has more.
  for (const t of TEXTS) {
    const same = (s: readonly Task[], b: Task) => { const k = of(s, b.uid); return k !== undefined && nameOf(s, k) === nameOf(c.base, b) }
    const kept = c.base.filter((b) => b.text === t && same(c.local, b) && same(c.remote, b)).length
    const fresh = (s: readonly Task[]) => s.filter((x) => x.text === t && !of(c.base, x.uid)).length
    if (count(got.map((g) => g.bare), t) < kept + Math.max(fresh(c.local), fresh(c.remote))) out.push(`~fewer: ${t}`)
  }
  // What both sides have, as many times as both have it (or its text, with another date) — unless one changed a copy: the one it changed may be the one that is left.
  const bare = (n: string) => n.split('/').slice(0, 2).join('/')
  for (const x of new Set(names.l)) {
    const min = (n: (s: readonly string[]) => number) => Math.min(n(names.l), n(names.r))
    if (count(names.m, x) >= min((s) => count(s, x))) continue
    const touched = (s: readonly Task[], b: Task) => { const k = of(s, b.uid); return k !== undefined && nameOf(s, k) !== nameOf(c.base, b) }
    if (c.base.some((b) => bare(nameOf(c.base, b)) === bare(x) && (touched(c.local, b) || touched(c.remote, b)))) continue
    if (count(names.m.map(bare), bare(x)) < min((s) => count(s.map(bare), bare(x)))) out.push(`gone: ${x}`)
  }
  if (!marked && /^ /.test(text) && twinsText(c.local)[0] !== ' ' && twinsText(c.remote)[0] !== ' ') out.push('no parent: the first line')
  for (const b of c.base) {
    const [l, r] = [of(c.local, b.uid), of(c.remote, b.uid)]
    const name = nameOf(c.base, b)
    if (count(names.b, name) !== 1) continue
    const alone = (n: readonly string[], has: boolean) => count(n, name) === (has ? 1 : 0)
    if (!alone(names.l, l !== undefined) || !alone(names.r, r !== undefined)) continue
    if (l && r) {
      // The box of a task its name tells in the three texts.
      if (nameOf(c.local, l) !== name || nameOf(c.remote, r) !== name) continue
      const g = got.filter((x) => x.name === name)
      if (g.length !== 1 && !marked) out.push(`${g.length} times: ${name}`)
      else if (g.length === 1 && g[0].box !== (l.box === b.box ? r.box : l.box)) out.push(`box of another: ${name}`)
    } else if ((l ?? r) && lineOf((l ?? r) as Task) === lineOf(b) && got.some((g) => g.name === name)) {
      // Deleted on one side, left alone on the other.
      out.push(`~back: ${name}`)
    }
  }
  return out
}

// ── One text twice or more, each side on another copy ────────────────────────

export interface CopiesCase {
  base: string
  local: string
  remote: string
  /** With every change (null: both deleted one, and which ones cannot be told). */
  expected: string | null
}

export function genCopies(seed: number): CopiesCase {
  const next = mulberry32(seed)
  const int = (n: number) => Math.floor(next() * n)
  const task = int(2) === 0
  const text = TEXTS[int(TEXTS.length)]
  const line = (t: string, box = ' ') => (task ? `- [${box}] ${t}` : `- ${t}`)
  const lines: string[] = []
  const copies: number[] = []
  const n = 2 + int(3)
  for (let i = 0; i < n; i++) {
    for (let k = int(3); k > 0; k--) lines.push(line(`tarea ${lines.length} propia`))
    copies.push(lines.length)
    lines.push(line(text))
  }
  lines.push(line(`tarea ${lines.length} propia`))
  const [a, b] = [int(n), int(n - 1)]
  const at = [copies[a], copies[b < a ? b : b + 1]]
  const what = [int(task ? 3 : 2), int(task ? 3 : 2)]
  const change = (s: readonly (string | null)[], side: 0 | 1) => s.map((l, i) => {
    if (i !== at[side]) return l
    return what[side] === 0 ? null : what[side] === 1 ? line(`${text} ${side === 0 ? 'uno' : 'dos'}`) : line(text, 'x')
  })
  const write = (s: readonly (string | null)[]) => s.filter((l) => l !== null).join('\n')
  return {
    base: write(lines),
    local: write(change(lines, 0)),
    remote: write(change(lines, 1)),
    expected: what[0] === 0 && what[1] === 0 ? null : write(change(change(lines, 0), 1)),
  }
}
