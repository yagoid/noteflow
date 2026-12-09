// Seeded generator of FULL scenarios (see scenario.ts): several notes whose
// sections, names, order, folders and contents change on every device, next to
// the edits and the agents of the classic ones.
//
// Like the classic one it keeps ONE picture of the notes (every step applied, as
// if everything were always in sync) and who wrote what; a compatible scenario
// only takes steps no other origin has a claim on. The device that runs a step
// may not hold yet what it names: the runner skips it then.
import { Prng } from './prng'
import { ROBOT, applyEdit, attrsOf, freeKeys, keyOf, lines, markerOf, twinLine, type Edit } from './doc'
import { INITIAL_GROUPS, type Dev, type NetPlan, type NoteField, type NoteInit, type Scenario, type Sec, type Step, type TaskCmd } from './scenario'
import type { Decision } from './world'

const DTS: ReadonlyArray<readonly [number, number]> = [[500, 2], [2000, 4], [6000, 3], [20_000, 2], [300_000, 1]]
const ids = (c: string) => Array.from({ length: 8 }, (_, i) => `${c}${c}${c}${c}${String.fromCharCode(97 + i)}`)

interface GenSec {
  note: string
  sec: Sec
  text: string
  alive: boolean
}

interface GenNote {
  key: string
  alive: boolean
  encrypted: boolean
}

export interface FullOptions {
  compatible?: number
  net?: boolean
  phone?: 'old' | 'new' | 'none'
}

export function generateFull(seed: number, opts: FullOptions = {}): Omit<Scenario, 'backend'> {
  const rng = new Prng((seed ^ 0x2f6e2b1) >>> 0)
  const phone = opts.phone ?? 'new'
  const devices = phone === 'none'
    ? rng.weighted<Dev[]>([[['A', 'B'], 9], [['A'], 1]])
    : rng.weighted<Dev[]>([[['A', 'M'], 4], [['A', 'B'], 3], [['A', 'B', 'M'], 2], [['A'], 1]])
  const compatibleOnly = rng.chance(opts.compatible ?? 0.7)
  const withNet = opts.net !== false

  // ── The starting notes ────────────────────────────────────────────────────
  let nextKey = 11
  let nextWord = 1
  let nextReport = 1
  let nextTwin = 1
  let nextName = 1
  const key = () => `k${nextKey++}`
  const checklist = (n: number, agents: string[]): string[] => Array.from({ length: n }, (_, i) => {
    const checked = rng.chance(0.15)
    let line = `- [${checked ? 'x' : ' '}] item ${key()}`
    if (agents[i] && rng.chance(0.5)) line += ` ${ROBOT}${agents[i]}:${checked ? 'done' : rng.pick(['queued', 'running', 'running', 'review', 'waiting', 'failed'])}`
    return line
  })
  const twins = (n: number) => Array.from({ length: n }, () => {
    const line = twinLine(`📅2026-12-${String(nextTwin++).padStart(2, '0')}`)
    return rng.chance(0.3) ? line.replace('[ ]', '[x]') : line
  })
  const paragraphs = () => [`nota ${key()}`, `nota ${key()}`, '', `nota ${key()}`]
  const table = () => ['| fila | dato |', '| --- | --- |', `| fila ${key()} | uno |`, `| fila ${key()} | dos |`, `| fila ${key()} | tres |`]
  const oldBlock = () => {
    const k = key()
    return ['> ⚠️ Sync conflict (2026-11-20 10:00) — version from PC:', '', `nota ${k} una`, '', '> ⚠️ Sync conflict — version already synced:', '', `nota ${k} otra`, '', '> ⚠️ End of sync conflict']
  }
  const s1 = checklist(rng.range(4, 6), ids('a'))
  if (rng.chance(0.4)) s1.splice(rng.int(s1.length + 1), 0, ...twins(rng.range(2, 3)))
  const s2 = rng.chance(0.25) ? [`nota ${key()}`, '', ...oldBlock(), '', `nota ${key()}`] : rng.chance(0.4) ? paragraphs() : [`nota ${key()}`, `nota ${key()}`, `nota ${key()}`]
  const plan: NoteInit = { key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: s1.join('\n') }, { id: 's2', name: 'Notes', content: s2.join('\n') }] }
  if (rng.chance(0.6)) plan.sections.push({ id: 's3', name: 'Datos', content: [`nota ${key()}`, '', ...table(), '', `nota ${key()}`].join('\n') })
  if (rng.chance(0.5)) plan.sections.push({ id: 's4', name: 'Agents', content: checklist(3, ids('b')).join('\n') })
  const notes = [plan]
  if (rng.chance(0.6)) {
    notes.push({
      key: 'otra', dir: 'otra-def67890', title: 'Otra',
      sections: [{ id: 'o1', name: 'Lista', content: checklist(3, ids('c')).join('\n') }, { id: 'o2', name: 'Texto', content: paragraphs().join('\n') }],
    })
  }

  // ── The picture of them, and who wrote what ───────────────────────────────
  const gnotes = new Map<string, GenNote>(notes.map((n) => [n.key, { key: n.key, alive: true, encrypted: false }]))
  const gsecs: GenSec[] = notes.flatMap((n) => n.sections.map((s) => ({ note: n.key, sec: s.id, text: s.content, alive: true })))
  const groups = new Map<string, boolean>()
  const claims = new Map<string, Dev>() // scope/attr → origin
  const touched = new Map<string, Set<Dev>>() // scope → origins
  const others = (scope: string, dev: Dev) => [...(touched.get(scope) ?? [])].some((d) => d !== dev)
  const free = (scope: string, attr: string, dev: Dev) => !compatibleOnly || (claims.get(`${scope}/${attr}`) ?? dev) === dev
  const take = (scopes: string[], attr: string, dev: Dev) => {
    claims.set(`${scopes[0]}/${attr}`, dev)
    for (const s of scopes) touched.set(s, (touched.get(s) ?? new Set()).add(dev))
  }
  const claimEdit = (dev: Dev, s: GenSec, e: Edit): boolean => {
    const attrs = attrsOf(s.text, e)
    if (attrs === null) return false
    const scope = (k: string) => `${s.note}/${s.sec}/${k}`
    for (const a of attrs) {
      if (!free(scope(a.key), a.attr, dev)) return false
      if (compatibleOnly && a.attr === 'exist' && others(scope(a.key), dev)) return false
    }
    for (const a of attrs) take([scope(a.key), `${s.note}/${s.sec}`, s.note], a.attr, dev)
    s.text = applyEdit(s.text, e) as string
    return true
  }

  const dt = () => rng.weighted(DTS)
  const pcs = devices.filter((d): d is 'A' | 'B' => d !== 'M')
  const via = (dev: Dev): 'app' | 'cli' => (dev !== 'M' && rng.chance(dev === 'A' ? 0.35 : 0.1) ? 'cli' : 'app')
  const liveSecs = () => gsecs.filter((s) => s.alive && gnotes.get(s.note)?.alive && !gnotes.get(s.note)?.encrypted)
  const liveNotes = () => [...gnotes.values()].filter((n) => n.alive)
  /** A true conflict may also be about what somebody else has just deleted. */
  const pool = () => (compatibleOnly || rng.chance(0.8) ? liveSecs() : gsecs.filter((s) => !gnotes.get(s.note)?.encrypted))
  // Most of the work goes to one note, or nothing would meet.
  const pickSec = (): GenSec | null => {
    const list = pool()
    const main = list.filter((s) => s.note === 'plan')
    return list.length === 0 ? null : main.length && rng.chance(0.75) ? (rng.chance(0.4) ? main[0] : rng.pick(main)) : rng.pick(list)
  }

  const genEdit = (dev: Dev, forced?: { s: GenSec; via: 'app' | 'cli'; key?: string }): Step | null => {
    for (let attempt = 0; attempt < 12; attempt++) {
      const s = forced?.s ?? pickSec()
      if (!s) return null
      const keys = freeKeys(s.text)
      if (keys.length === 0) {
        const e: Edit = { k: 'add', key: `k${nextKey}`, after: null, task: rng.chance(0.5) }
        if (!claimEdit(dev, s, e)) continue
        nextKey++
        return { t: 'edit', dev, via: dev === 'M' ? undefined : forced?.via ?? via(dev), note: s.note, sec: s.sec, e, dt: dt() }
      }
      const contested = compatibleOnly ? [] : keys.filter((k) => others(`${s.note}/${s.sec}/${k}`, dev))
      const k = forced?.key ?? (contested.length && rng.chance(0.6) ? rng.pick(contested) : rng.pick(keys))
      const tasks = /^- \[/m.test(s.text)
      const kind = forced?.key ? 'text' : contested.includes(k) && rng.chance(0.6) ? 'text' : rng.weighted<Edit['k'] | 'twin'>(tasks
        ? [['check', 25], ['uncheck', 5], ['text', 20], ['move', 10], ['checkMove', 12], ['delete', 6], ['add', 12], ['sink', 3], ['twin', nextTwin > 1 ? 4 : 0]]
        : [['text', 50], ['move', 15], ['delete', 8], ['add', 22], ['resolve', 5]])
      let e: Edit
      if (kind === 'text') e = { k: 'text', key: k, word: `w${nextWord}` }
      else if (kind === 'move') e = { k: 'move', key: k, to: rng.pick(['end', 'top', 'up', 'down'] as const) }
      else if (kind === 'add') e = { k: 'add', key: `k${nextKey}`, after: rng.chance(0.4) ? null : k, task: tasks }
      else if (kind === 'twin') e = { k: 'add', key: `📅2026-12-${String(nextTwin).padStart(2, '0')}`, after: k, task: true }
      else if (kind === 'sink' || kind === 'resolve') e = { k: kind }
      else e = { k: kind, key: k } as Edit
      if (!claimEdit(dev, s, e)) continue
      if (e.k === 'text') nextWord++
      if (kind === 'add') nextKey++
      if (kind === 'twin') nextTwin++
      return { t: 'edit', dev, via: dev === 'M' ? undefined : forced?.via ?? via(dev), note: s.note, sec: s.sec, e, dt: dt() }
    }
    return null
  }

  const genTask = (): Step | null => {
    const dev = pcs.length > 1 && rng.chance(0.15) ? 'B' : 'A'
    for (let attempt = 0; attempt < 8; attempt++) {
      const s = rng.pick(liveSecs().length ? liveSecs() : gsecs)
      const tasks = lines(s.text).map((l) => ({ key: keyOf(l), mk: markerOf(l), text: l })).filter((t) => t.key && t.mk)
      if (tasks.length === 0 || !s.alive) continue
      const t = rng.pick(tasks)
      const state = (t.mk as { state: string }).state
      const cmds: TaskCmd[] = state === 'queued' ? ['start']
        : state === 'running' ? ['report', 'report', 'ask', 'finish', 'finish', 'fail']
          : state === 'waiting' ? ['report', 'finish']
            : state === 'done' ? ['dismiss'] : ['start', 'dismiss']
      const cmd = rng.pick(cmds)
      const next = { start: 'running', report: 'running', ask: 'waiting', finish: 'review', fail: 'failed', dismiss: null }[cmd]
      const scope = `${s.note}/${s.sec}/${t.key as string}`
      if (next === state) {
        if (!free(scope, 'agent', dev)) continue
        take([scope, `${s.note}/${s.sec}`, s.note], 'agent', dev)
      } else if (!claimEdit(dev, s, { k: 'agent', key: t.key as string, state: next })) continue
      const token = cmd === 'report' || cmd === 'finish' ? `r${nextReport++}` : undefined
      return { t: 'task', dev, cmd, id: `@${t.key as string}`, note: s.note, sec: s.sec, ...(token ? { token } : {}), dt: dt() }
    }
    return null
  }

  const genQueue = (): Step | null => {
    const dev = rng.pick(pcs)
    for (let attempt = 0; attempt < 8; attempt++) {
      const s = pickSec()
      if (!s) return null
      const open = lines(s.text).filter((l) => /^- \[ \] item k\d+/.test(l) && !markerOf(l))
      if (open.length === 0) continue
      const k = keyOf(rng.pick(open)) as string
      const id = `q${rng.id(4)}`
      if (!claimEdit(dev, s, { k: 'queue', key: k, id })) continue
      return { t: 'queue', dev, via: rng.chance(0.6) ? 'cli' : 'app', note: s.note, sec: s.sec, key: k, id, dt: dt() }
    }
    return null
  }

  /**
   * A deletion of what others wrote in a compatible scenario: everybody's pending saves go out and the
   * deleter syncs first, so that it (most likely) deletes what it has seen. The runner judges what it saw.
   */
  const prep: Step[] = []
  const syncFirst = (dev: Dev): boolean => {
    if (!rng.chance(0.6)) return false
    for (const d of devices) if (d !== dev) prep.push({ t: 'fire', dev: d, dt: 6000 }, { t: 'sync', dev: d, dt: 500 })
    prep.push({ t: 'sync', dev, dt: 500 })
    if (dev !== 'M') prep.push({ t: 'cli', dev, cmd: 'pull', dt: 500 })
    return true
  }

  const genStruct = (dev: Dev): Step | null => {
    const kind = rng.weighted([['secAdd', 22], ['secDel', 16], ['rename', 18], ['secOrder', 10], ['noteAdd', 8], ['noteDel', 8], ['noteMeta', 26], ['encrypt', 2]] as const)
    const n = nextName
    if (kind === 'noteAdd') {
      const note = `n${n}`
      const title = `Nueva${n}`
      const how = via(dev)
      nextName++
      const content = how === 'cli' ? '' : `nota ${key()}`
      gnotes.set(note, { key: note, alive: true, encrypted: false })
      gsecs.push({ note, sec: 'n', text: content, alive: true })
      take([note], 'new', dev)
      return { t: 'noteAdd', dev, via: how, note, title, content, dt: dt() }
    }
    const target = (): string => {
      const list = liveNotes().map((x) => x.key)
      return list.includes('plan') && rng.chance(0.6) ? 'plan' : rng.pick(list.length ? list : ['plan'])
    }
    const note = target()
    const g = gnotes.get(note) as GenNote
    if (!g.alive || g.encrypted) return null
    if (kind === 'noteDel') {
      // 'plan' is where most steps are: it goes only now and then.
      if (liveNotes().length < 2 && rng.chance(0.7)) return null
      if (compatibleOnly && others(note, dev) && !syncFirst(dev)) return null
      g.alive = false
      take([note], 'exist', dev)
      return { t: 'noteDel', dev, via: via(dev), note, dt: dt() }
    }
    if (kind === 'encrypt') {
      if (dev === 'M' || (compatibleOnly && others(note, dev))) return null
      g.encrypted = true
      take([note], 'cipher', dev)
      return { t: 'encrypt', dev, note, dt: dt() }
    }
    if (kind === 'noteMeta') {
      const field = rng.pick(['title', 'archived', 'favorited', 'group'] as const) as NoteField
      if (!free(note, field, dev)) return null
      take([note], field, dev)
      nextName++
      const value = field === 'title' ? `Titulo${n}` : field === 'group' ? (rng.chance(0.75) ? INITIAL_GROUPS[0].id : '') : rng.chance(0.7)
      return { t: 'noteMeta', dev, via: via(dev), note, field, value, dt: dt() }
    }
    if (kind === 'secAdd') {
      const how = via(dev)
      const sec = `c${n}`
      nextName++
      const content = how === 'cli' ? '' : rng.chance(0.5) ? `- [ ] item ${key()}` : `nota ${key()}`
      gsecs.push({ note, sec, text: content, alive: true })
      take([`${note}/${sec}`, note], 'new', dev)
      return { t: 'secAdd', dev, via: how, note, sec, name: `Nueva ${sec}`, content, dt: dt() }
    }
    const list = liveSecs().filter((s) => s.note === note)
    if (list.length === 0) return null
    const s = rng.pick(list)
    const scope = `${note}/${s.sec}`
    if (kind === 'secOrder') {
      if (!free(note, 'order', dev)) return null
      take([note], 'order', dev)
      return { t: 'secOrder', dev, note, sec: s.sec, to: rng.pick(['first', 'last'] as const), dt: dt() }
    }
    if (kind === 'secDel') {
      if (list.length < 2 || (compatibleOnly && others(scope, dev) && !syncFirst(dev))) return null
      s.alive = false
      take([scope, note], 'exist', dev)
      return { t: 'secDel', dev, via: via(dev), note, sec: s.sec, dt: dt() }
    }
    if (!free(scope, 'name', dev)) return null
    nextName++
    take([scope, note], 'name', dev)
    return { t: 'rename', dev, via: via(dev), note, sec: s.sec, name: `Seccion r${n}`, dt: dt() }
  }

  const genGroup = (): Step | null => {
    const dev = rng.pick(pcs)
    const live = [...groups].filter(([, alive]) => alive).map(([id]) => id)
    const op = live.length === 0 ? 'add' : rng.pick(['add', 'rename', 'del'] as const)
    const id = op === 'add' ? `g${nextName}` : rng.pick(live)
    if (op !== 'add' && compatibleOnly && others(`#${id}`, dev)) return null
    take([`#${id}`], op, dev)
    groups.set(id, op !== 'del')
    return { t: 'group', dev, via: op !== 'rename' && rng.chance(0.3) ? 'cli' : 'app', op, id, name: `Grupo${nextName++}`, dt: dt() }
  }

  /** Two saves of one line inside the debounce, maybe with a command of an agent in between or right after. */
  const genBurst = (): Step[] => {
    const dev = rng.pick(pcs)
    const s = pickSec()
    if (!s) return []
    const first = genEdit(dev, { s, via: 'app' })
    const out = first ? [{ ...first, dt: dt() }] : []
    const k = first && first.t === 'edit' && 'key' in first.e && freeKeys(s.text).includes(first.e.key) ? first.e.key : undefined
    const push = (step: Step | null) => { if (step) out.push({ ...step, dt: rng.pick([500, 1000]) }) }
    if (rng.chance(0.4)) push(genTask())
    push(genEdit(dev, { s, via: 'app', key: k }))
    if (rng.chance(0.5)) push(genTask())
    return out
  }

  const genSimple = (exclude?: Dev): Step | null => {
    const dev = rng.pick(devices)
    const kind = rng.weighted([['edit', 42], ['task', 17], ['queue', 5], ['sync', 13], ['fire', 8], ['cli', 5], ['struct', 16], ['group', 2]] as const)
    if (kind === 'edit') return genEdit(dev)
    if (kind === 'task') return genTask()
    if (kind === 'queue') return genQueue()
    if (kind === 'struct') return genStruct(dev)
    if (kind === 'group') return genGroup()
    if (kind === 'cli') return { t: 'cli', dev: rng.pick(pcs), cmd: rng.pick(['pull', 'push', 'touch'] as const), note: 'plan', dt: dt() }
    if (dev === exclude) return null
    return { t: kind, dev, dt: dt() }
  }

  /** No network for the whole operation. */
  const offline = (): NetPlan => ({ faults: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, 'cut' as Decision])) })

  const netPlan = (step: Step): NetPlan | undefined => {
    if (!withNet || !rng.chance(0.35)) return undefined
    const owner: Dev | undefined = step.t === 'sync' || step.t === 'fire' ? step.dev : undefined
    const what = rng.weighted([['hold', 46], ['lost', 20], ['cut', 6], ['http5xx', 6], ['stale', 6], ['kill', 9], ['offline', 7]] as const)
    if (what === 'hold') {
      const during: Step[] = []
      for (let i = rng.range(1, 2); i > 0; i--) {
        const s = genSimple(owner)
        if (s) during.push({ ...s, dt: 500 })
      }
      return during.length ? { hold: rng.range(1, 9), during } : undefined
    }
    if (what === 'kill') return 'via' in step && step.via === 'app' || step.t === 'sync' || step.t === 'fire' ? undefined : { kill: rng.range(1, 6) }
    if (what === 'offline') return offline()
    return { faults: { [rng.range(1, 9)]: what as Decision } }
  }
  /** Somebody deletes (or encrypts) what somebody else is editing, each without having seen the other. */
  const genClash = (): Step[] => {
    if (devices.length < 2) return []
    const editor = rng.pick(devices)
    const deleter = rng.pick(devices.filter((d) => d !== editor))
    const s = pickSec()
    if (!s || !s.alive) return []
    const how = via(editor)
    const k = rng.pick(freeKeys(s.text).length ? freeKeys(s.text) : [''])
    const edit = k === '' ? null : genEdit(editor, { s, via: how, key: k })
    if (!edit) return []
    const edits: Step[] = [edit]
    if (how === 'cli' && withNet && rng.chance(0.5)) edits[0] = { ...edit, net: offline() }
    if (rng.chance(0.5)) edits.push({ t: 'fire', dev: editor, dt: 6000 })
    const whole = rng.chance(0.4)
    const g = gnotes.get(s.note) as GenNote
    let gone: Step | null = null
    if (!whole && liveSecs().filter((x) => x.note === s.note).length > 1) {
      s.alive = false
      gone = { t: 'secDel', dev: deleter, via: via(deleter), note: s.note, sec: s.sec, dt: dt() }
    } else if (deleter !== 'M' && rng.chance(0.15)) {
      g.encrypted = true
      gone = { t: 'encrypt', dev: deleter, note: s.note, dt: dt() }
    } else {
      g.alive = false
      gone = { t: 'noteDel', dev: deleter, via: via(deleter), note: s.note, dt: dt() }
    }
    return rng.chance(0.5) ? [...edits, gone] : [gone, ...edits]
  }

  const talks = (s: Step) => s.t === 'task' || s.t === 'cli' || s.t === 'sync' || s.t === 'fire' || s.t === 'secDel' || s.t === 'noteDel' || ('via' in s && s.via === 'cli')
  const steps: Step[] = []
  const add = (step: Step | null) => {
    steps.push(...prep.splice(0))
    if (!step) return
    const net = talks(step) && !('dev' in step && step.dev === 'M' && step.t !== 'sync' && step.t !== 'fire') ? netPlan(step) : undefined
    steps.push(net ? { ...step, net } : step)
  }
  const count = rng.range(5, 13)
  for (let i = 0; i < count; i++) {
    const kind = rng.weighted([['simple', 84], ['burst', 7], ['clash', compatibleOnly ? 0 : 14], ['restart', 4], ['skew', 2], ['lose', 1.5], ['wait', 3]] as const)
    if (kind === 'simple') add(genSimple())
    else if (kind === 'burst') genBurst().forEach(add)
    else if (kind === 'clash') genClash().forEach((s) => (s.net ? steps.push(s) : add(s)))
    else if (kind === 'restart') add({ t: 'restart', dev: rng.pick(devices), dt: dt() })
    else if (kind === 'lose') add({ t: 'lose', dev: rng.pick(pcs), who: rng.pick(['app', 'cli'] as const), dt: dt() })
    else if (kind === 'skew') add({ t: 'skew', dev: rng.pick(devices), ms: rng.pick([-90_000, -5000, 5000, 120_000]) })
    else add({ t: 'sync', dev: rng.pick(devices), dt: 300_000 })
  }
  return { seed, devices, init: { s1: '', s2: '' }, steps, notes, ...(phone === 'none' || !devices.includes('M') ? {} : { phone }) }
}
