// Seeded generator of CLASSIC scenarios (the full ones: full.ts), the shrinker,
// and the campaign runner.
//
// generate(seed) is a pure function of the seed (the backend is not part of
// it: the same steps run on GitHub and on Cloud, which is what inv7 compares).
// Most scenarios are generated COMPATIBLE on purpose — each origin keeps to
// its own (item, attribute) pairs — because a false conflict can only be
// called on those; the rest mix in true conflicts, to check that both versions
// survive.
import { Prng } from './prng'
import { ROBOT, applyEdit, attrsOf, keyOf, lines, markerOf, type Edit } from './doc'
import { runScenario, formatScenario, signatures, type Dev, type NetPlan, type NoteInit, type Outcome, type Scenario, type Step, type TaskCmd } from './scenario'
import { generateFull } from './full'
import type { Backend } from './sim'
import type { Decision } from './world'


const AGENT_IDS = ['aaaaa', 'bbbbb', 'ccccc', 'ddddd', 'eeeee', 'fffff', 'ggggg', 'hhhhh']
const DTS: ReadonlyArray<readonly [number, number]> = [[500, 2], [2000, 4], [6000, 3], [20_000, 2], [300_000, 1]]

export interface GenOptions {
  /** Share of scenarios generated compatible (default 0.75). */
  compatible?: number
  /** Network-level interleavings and faults (default true). */
  net?: boolean
  /** The shape of the scenarios (default: classic, as the pinned seeds were made). */
  gen?: 'classic' | 'full'
  /** Which phone: the old engine (legacy), today's (the new engine), half and half by seed, or none (another PC instead). Default: new. */
  phone?: 'old' | 'new' | 'mix' | 'none'
}

/** The scenario of a seed: a pure function of the seed and the options. */
export function generate(seed: number, opts: GenOptions = {}): Omit<Scenario, 'backend'> {
  const phone = opts.phone === 'mix' ? (new Prng((seed ^ 0x5bd1e995) >>> 0).chance(0.5) ? 'old' : 'new') : opts.phone ?? 'new'
  if (opts.gen === 'full') return generateFull(seed, { ...opts, phone })
  const sc = generateClassic(seed, { ...opts, phone })
  return phone === 'old' && sc.devices.includes('M') ? { ...sc, phone } : sc
}

type Sec = 's1' | 's2'

function generateClassic(seed: number, opts: GenOptions = {}): Omit<Scenario, 'backend'> {
  const rng = new Prng(seed)
  const drawn = rng.weighted<Dev[]>([[['A', 'M'], 4], [['A', 'B'], 3], [['A', 'B', 'M'], 2], [['A'], 1]])
  const devices: Dev[] = opts.phone === 'none' && drawn.includes('M') ? ['A', 'B'] : drawn
  const compatibleOnly = rng.chance(opts.compatible ?? 0.75)
  const withNet = opts.net !== false

  // The starting note.
  let nextKey = 1
  let nextWord = 1
  const s1: string[] = []
  const n = rng.range(4, 7)
  for (let i = 0; i < n; i++) {
    const checked = rng.chance(0.15)
    let line = `- [${checked ? 'x' : ' '}] item k${nextKey++}`
    if (rng.chance(0.5)) line += ` ${ROBOT}${AGENT_IDS[i]}:${checked ? 'done' : rng.pick(['queued', 'running', 'running', 'review', 'review', 'waiting', 'failed'])}`
    s1.push(line)
  }
  const s2 = [`nota k${nextKey++}`, `nota k${nextKey++}`, `nota k${nextKey++}`]
  const init = { s1: s1.join('\n'), s2: s2.join('\n') }

  // Generation-time picture of the note (every op applied) and of who wrote what.
  const ideal: Record<Sec, string> = { ...init }
  const claims = new Map<string, Dev>()
  const touchedBy = new Map<string, Set<Dev>>()
  const gone = new Set<string>()
  const claim = (origin: Dev, sec: Sec, e: Edit): boolean => {
    const attrs = attrsOf(ideal[sec], e)
    if (attrs === null) return false
    if (compatibleOnly) {
      for (const a of attrs) {
        const owner = claims.get(`${a.key}/${a.attr}`)
        if (owner && owner !== origin) return false
        const others = [...(touchedBy.get(a.key) ?? [])].filter((d) => d !== origin)
        if (a.attr === 'exist' && others.length > 0) return false
        if (gone.has(a.key)) return false
      }
    }
    for (const a of attrs) {
      claims.set(`${a.key}/${a.attr}`, origin)
      touchedBy.set(a.key, new Set([...(touchedBy.get(a.key) ?? []), origin]))
      if (a.attr === 'exist') gone.add(a.key)
    }
    ideal[sec] = applyEdit(ideal[sec], e) as string
    return true
  }

  const dt = () => rng.weighted(DTS)
  const pcs = devices.filter((d): d is 'A' | 'B' => d !== 'M')

  const genEdit = (dev: Dev): Step | null => {
    for (let attempt = 0; attempt < 12; attempt++) {
      const sec: Sec = rng.chance(0.8) ? 's1' : 's2'
      const keys = lines(ideal[sec]).map(keyOf).filter((k): k is string => !!k)
      if (keys.length === 0) continue
      // A scenario that may hold true conflicts goes for the items another origin has written.
      const contested = compatibleOnly ? [] : keys.filter((k) => [...(touchedBy.get(k) ?? [])].some((d) => d !== dev))
      const key = contested.length && rng.chance(0.6) ? rng.pick(contested) : rng.pick(keys)
      const kind = contested.includes(key) && rng.chance(0.6) ? 'text' : rng.weighted<Edit['k']>(sec === 's1'
        ? [['check', 25], ['uncheck', 5], ['text', 20], ['move', 10], ['checkMove', 12], ['delete', 6], ['add', 12], ['sink', 3]]
        : [['text', 50], ['move', 15], ['delete', 10], ['add', 25]])
      let e: Edit
      if (kind === 'text') e = { k: 'text', key, word: `w${nextWord}` }
      else if (kind === 'move') e = { k: 'move', key, to: rng.pick(['end', 'top', 'up', 'down'] as const) }
      else if (kind === 'add') e = { k: 'add', key: `k${nextKey}`, after: rng.chance(0.5) ? null : key, task: sec === 's1' }
      else if (kind === 'sink') e = { k: 'sink' }
      else e = { k: kind, key } as Edit
      if (!claim(dev, sec, e)) continue
      if (e.k === 'text') nextWord++
      if (e.k === 'add') nextKey++
      const via = dev === 'A' && rng.chance(0.3) ? 'cli' : 'app'
      return { t: 'edit', dev, via: dev === 'M' ? undefined : via, sec, e, dt: dt() }
    }
    return null
  }

  const genTask = (): Step | null => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const tasks = lines(ideal.s1).map((l) => ({ key: keyOf(l), mk: markerOf(l) })).filter((t) => t.key && t.mk)
      if (tasks.length === 0) return null
      const t = rng.pick(tasks)
      const state = (t.mk as { state: string }).state
      const cmds: TaskCmd[] = state === 'queued' ? ['start']
        : state === 'running' ? ['report', 'report', 'ask', 'finish', 'finish', 'fail']
          : state === 'waiting' ? ['report']
            : state === 'done' ? ['dismiss'] : ['start', 'dismiss']
      const cmd = rng.pick(cmds)
      const next = { start: 'running', report: 'running', ask: 'waiting', finish: 'review', fail: 'failed', dismiss: null }[cmd]
      const e: Edit = { k: 'agent', key: t.key as string, state: next }
      if (next === state) {
        // `report` on a running task: writes agent.md and note.md only.
        const owner = claims.get(`${t.key}/agent`)
        if (compatibleOnly && owner && owner !== 'A') continue
      } else if (!claim('A', 's1', e)) continue
      return { t: 'task', dev: 'A', cmd, id: (t.mk as { id: string }).id, dt: dt() }
    }
    return null
  }

  const genSimple = (exclude?: Dev): Step | null => {
    const dev = rng.pick(devices)
    const kind = rng.weighted([['edit', 50], ['task', 22], ['sync', 14], ['fire', 8], ['cli', 6]] as const)
    if (kind === 'edit') return dev === exclude && dev !== 'A' ? null : genEdit(dev === exclude ? 'A' : dev)
    if (kind === 'task') return genTask()
    if (kind === 'cli') return { t: 'cli', dev: 'A', cmd: rng.pick(['pull', 'push', 'touch'] as const), dt: dt() }
    if (dev === exclude) return null
    return { t: kind, dev, dt: dt() }
  }

  const netPlan = (step: Step): NetPlan | undefined => {
    if (!withNet || !rng.chance(0.35)) return undefined
    const owner: Dev | undefined = step.t === 'sync' || step.t === 'fire' ? step.dev : undefined
    const what = rng.weighted([['hold', 50], ['lost', 22], ['cut', 6], ['http5xx', 6], ['stale', 6], ['kill', 10]] as const)
    if (what === 'hold') {
      const during: Step[] = []
      for (let i = rng.range(1, 2); i > 0; i--) {
        const s = genSimple(owner)
        if (s) during.push({ ...s, dt: 500 })
      }
      return during.length ? { hold: rng.range(1, 9), during } : undefined
    }
    if (what === 'kill') return step.t === 'sync' || step.t === 'fire' ? undefined : { kill: rng.range(1, 6) }
    return { faults: { [rng.range(1, 9)]: what as Decision } }
  }

  const steps: Step[] = []
  const count = rng.range(4, 12)
  for (let i = 0; i < count; i++) {
    const kind = rng.weighted([['simple', 88], ['restart', 4], ['skew', 2], ['rename', 3], ['wait', 3]] as const)
    let step: Step | null = null
    if (kind === 'simple') step = genSimple()
    else if (kind === 'restart') step = { t: 'restart', dev: rng.pick(devices), dt: dt() }
    else if (kind === 'skew') step = { t: 'skew', dev: rng.pick(devices), ms: rng.pick([-90_000, -5000, 5000, 120_000]) }
    else if (kind === 'rename') {
      const sec: Sec = rng.pick(['s1', 's2'] as const)
      const dev = rng.pick(pcs)
      const owner = claims.get(`#${sec}/name`)
      if (!compatibleOnly || !owner || owner === dev) {
        claims.set(`#${sec}/name`, dev)
        step = { t: 'rename', dev, via: dev === 'A' && rng.chance(0.5) ? 'cli' : 'app', sec, name: `Seccion r${i}`, dt: dt() }
      }
    } else step = { t: 'sync', dev: rng.pick(devices), dt: 300_000 }
    if (!step) continue
    if (step.t === 'task' || step.t === 'cli' || step.t === 'sync' || step.t === 'fire' || (step.t === 'edit' && step.via === 'cli')) {
      const net = netPlan(step)
      if (net) step = { ...step, net }
    }
    steps.push(step)
  }
  return { seed, devices, init, steps }
}

// ── Shrinking ─────────────────────────────────────────────────────────────────

function keysUsed(steps: readonly Step[]): Set<string> {
  const out = new Set<string>()
  const visit = (s: Step) => {
    if (s.t === 'edit') {
      if ('key' in s.e) out.add(s.e.key)
      if (s.e.k === 'add' && s.e.after) out.add(s.e.after)
    }
    if (s.t === 'queue') out.add(s.key)
    if (s.t === 'task' && s.id.startsWith('@')) out.add(s.id.slice(1))
    for (const d of s.net?.during ?? []) visit(d)
  }
  steps.forEach(visit)
  return out
}

/** Smaller variants of a scenario, most promising first. */
function* variants(sc: Scenario): Generator<Scenario> {
  const { steps } = sc
  // Drop halves, then single steps.
  if (steps.length > 3) {
    const half = Math.ceil(steps.length / 2)
    yield { ...sc, steps: steps.slice(half) }
    yield { ...sc, steps: steps.slice(0, half) }
  }
  for (let i = steps.length - 1; i >= 0; i--) yield { ...sc, steps: steps.filter((_, k) => k !== i) }
  // Simplify the network plan of a step.
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]
    if (!s.net) continue
    const without = (net: NetPlan | undefined): Step => {
      const { net: _n, ...rest } = s
      void _n
      return (net && Object.keys(net).length ? { ...rest, net } : rest) as Step
    }
    const put = (repl: Step[]) => ({ ...sc, steps: [...steps.slice(0, i), ...repl, ...steps.slice(i + 1)] })
    yield put([without(undefined)])
    if (s.net.during?.length) {
      // What ran "meanwhile" runs before / after instead: no interleaving needed?
      yield put([...s.net.during, without({ ...s.net, during: undefined, hold: undefined })])
      yield put([without({ ...s.net, during: undefined, hold: undefined }), ...s.net.during])
      for (let k = 0; k < s.net.during.length; k++) yield put([without({ ...s.net, during: s.net.during.filter((_, j) => j !== k) })])
    }
    if (s.net.faults) yield put([without({ ...s.net, faults: undefined })])
    if (s.net.kill) yield put([without({ ...s.net, kill: undefined })])
  }
  // Fewer devices.
  for (const dev of sc.devices) {
    if (sc.devices.length > 1 && !JSON.stringify(steps).includes(`"dev":"${dev}"`)) yield { ...sc, devices: sc.devices.filter((d) => d !== dev) }
  }
  // A smaller starting note: lines no step names.
  const used = keysUsed(steps)
  const agentIds = new Set(steps.flatMap((s) => [s, ...(s.net?.during ?? [])]).filter((s): s is Step & { t: 'task' } => s.t === 'task').map((s) => s.id))
  const texts: Array<[string, (text: string) => Scenario]> = sc.notes
    ? sc.notes.flatMap((n, ni) => n.sections.map((s, si): [string, (text: string) => Scenario] => [s.content, (text) => ({
      ...sc, notes: (sc.notes as NoteInit[]).map((x, i) => (i !== ni ? x : { ...x, sections: x.sections.map((y, j) => (j !== si ? y : { ...y, content: text })) })),
    })]))
    : (['s1', 's2'] as Sec[]).map((sec) => [sc.init[sec], (text) => ({ ...sc, init: { ...sc.init, [sec]: text } })])
  if (sc.notes) {
    const named = JSON.stringify(steps)
    for (const n of sc.notes) {
      if (sc.notes.length > 1 && n.key !== 'plan' && !named.includes(`"note":"${n.key}"`)) yield { ...sc, notes: sc.notes.filter((x) => x !== n) }
      for (const s of n.sections) {
        if (n.sections.length < 2 || named.includes(`"sec":"${s.id}"`)) continue
        yield { ...sc, notes: sc.notes.map((x) => (x !== n ? x : { ...x, sections: x.sections.filter((y) => y !== s) })) }
      }
    }
  }
  for (const [text, put] of texts) {
    const ls = lines(text)
    for (let i = ls.length - 1; i >= 0; i--) {
      const key = keyOf(ls[i])
      const mk = markerOf(ls[i])
      // (The frame of a table or of a block is not a line to drop.)
      if ((key && used.has(key)) || (mk && agentIds.has(mk.id)) || (sc.notes && (!key || /^> ⚠️/m.test(text)))) continue
      yield put(ls.filter((_, k) => k !== i).join('\n'))
    }
    // A marker nobody drives is not needed either.
    for (let i = 0; i < ls.length; i++) {
      const mk = markerOf(ls[i])
      if (!mk || agentIds.has(mk.id) || used.has(keyOf(ls[i]) ?? '')) continue
      yield put(ls.map((l, k) => (k === i ? l.replace(new RegExp(` ${ROBOT}${mk.id}:\\w+`, 'u'), '') : l)).join('\n'))
    }
  }
  // Default pauses.
  if (steps.some((s) => s.dt !== undefined && s.dt !== 2000)) yield { ...sc, steps: steps.map((s) => ({ ...s, dt: 2000 })) }
}

export interface Shrunk {
  scenario: Scenario
  outcome: Outcome
  runs: number
}

/** Reduces `sc` while it keeps violating `target` (an `inv/kind` signature). */
export async function shrink(sc: Scenario, first: Outcome, target: string, budget = 80): Promise<Shrunk> {
  let best = sc
  let outcome = first
  let runs = 0
  let progress = true
  while (progress && runs < budget) {
    progress = false
    for (const candidate of variants(best)) {
      if (runs >= budget) break
      runs++
      const o = await runScenario(candidate)
      if (signatures(o).includes(target)) {
        best = candidate
        outcome = o
        progress = true
        break
      }
    }
  }
  return { scenario: best, outcome, runs }
}

// ── Campaign ──────────────────────────────────────────────────────────────────

export interface CampaignOptions {
  seeds: number[]
  backends: Backend[]
  gen?: GenOptions
  /** Failures shrunk per signature and backend (default 1). */
  shrinkPerSignature?: number
  shrinkBudget?: number
  /** Compare GitHub and Cloud on scenarios they can both run alike (default true with both backends). */
  parity?: boolean
  onProgress?: (done: number, total: number) => void
}

export interface Minimal {
  backend: Backend
  seed: number
  signature: string
  cause: string
  steps: number
  report: string
  scenario: Scenario
}

export interface CampaignResult {
  sequences: number
  /** backend → signature → seeds. */
  failures: Record<string, Record<string, number[]>>
  /** backend → cause → number of failing sequences. */
  causes: Record<string, Record<string, number>>
  failed: Record<string, number>
  compatible: Record<string, number>
  orphans: Record<string, number>
  /** inv7. `unlike`: comparable scenarios not compared because a step ran on one backend and was skipped on the other. */
  parity: { compared: number; diverged: number[]; unlike: number[]; unlikeFailed: number[] }
  /** backend → seeds with a true conflict left as two lines without marks (not a failure). */
  unmarked: Record<string, number[]>
  /** Executed steps by kind (what the campaign exercised). */
  kinds: Record<string, number>
  minimal: Minimal[]
}

/**
 * inv7: may GitHub and Cloud be asked for the same final text? Not with the old phone (it worked differently
 * on each, by design), nor with faults of single requests (the n-th request is not the same thing on both).
 * No network at all (offline) is; and a held request only changes the order, which compatible scenarios do
 * not depend on.
 */
const offlinePlan = (faults: Record<number, Decision>) => Object.keys(faults).length >= 10 && Object.values(faults).every((d) => d === 'cut')
const netComparable = (s: Step): boolean => !s.net || ((!s.net.faults || offlinePlan(s.net.faults)) && !s.net.kill && (s.net.during ?? []).every(netComparable))
const comparable = (sc: Omit<Scenario, 'backend'>) => (!sc.devices.includes('M') || sc.phone !== 'old') && sc.steps.every(netComparable)
const held = (sc: Omit<Scenario, 'backend'>) => JSON.stringify(sc.steps).includes('"hold"')

/**
 * inv7 for one seed: null when the scenario is not one to compare. `unlike`: a step ran on one backend and was skipped
 * on the other — the device did not hold the line yet there, by the timing of each —, so the final texts say nothing of
 * each other (C2-P4); `unlikeFailed`: of those, a step whose command FAILED on one backend (an error, not «not
 * applicable»): that may be a difference of the backends themselves — a warning, and it counts for --strict.
 */
export function parityVerdict(gen: Omit<Scenario, 'backend'>, github: Outcome, cloud: Outcome): 'same' | 'diverged' | 'unlike' | 'unlikeFailed' | null {
  const clean = (o: Outcome) => !o.violations.some((v) => v.inv === 'harness')
  if (!comparable(gen) || !clean(github) || !clean(cloud)) return null
  if (github.skippedSteps !== cloud.skippedSteps) {
    const ids = (x: string) => new Set(x ? x.split(',') : [])
    const [g, c] = [ids(github.skippedSteps), ids(cloud.skippedSteps)]
    const failed = new Set([...ids(github.skippedFailed), ...ids(cloud.skippedFailed)])
    return [...g, ...c].some((id) => g.has(id) !== c.has(id) && failed.has(id)) ? 'unlikeFailed' : 'unlike'
  }
  if (held(gen) && !(github.compatible && cloud.compatible)) return null
  return github.finalText === cloud.finalText ? 'same' : 'diverged'
}

export async function campaign(opts: CampaignOptions): Promise<CampaignResult> {
  const res: CampaignResult = { sequences: 0, failures: {}, causes: {}, failed: {}, compatible: {}, orphans: {}, parity: { compared: 0, diverged: [], unlike: [], unlikeFailed: [] }, unmarked: {}, kinds: {}, minimal: [] }
  const shrunk = new Map<string, number>()
  for (const b of opts.backends) {
    res.failures[b] = {}
    res.causes[b] = {}
    res.failed[b] = 0
    res.compatible[b] = 0
    res.orphans[b] = 0
    res.unmarked[b] = []
  }
  let done = 0
  for (const seed of opts.seeds) {
    const gen = generate(seed, opts.gen)
    const finals: Partial<Record<Backend, Outcome>> = {}
    for (const backend of opts.backends) {
      const sc: Scenario = { ...gen, backend }
      const o = await runScenario(sc)
      finals[backend] = o
      res.sequences++
      if (o.compatible) res.compatible[backend]++
      if (o.orphan) res.orphans[backend]++
      if (o.unmarked.length) res.unmarked[backend].push(seed)
      for (const [kind, n] of Object.entries(o.kinds)) res.kinds[kind] = (res.kinds[kind] ?? 0) + n
      const sigs = signatures(o)
      if (sigs.length > 0) {
        res.failed[backend]++
        res.causes[backend][o.cause] = (res.causes[backend][o.cause] ?? 0) + 1
      }
      for (const s of sigs) {
        ;(res.failures[backend][s] ??= []).push(seed)
        const key = `${backend} ${s}`
        if ((shrunk.get(key) ?? 0) < (opts.shrinkPerSignature ?? 1)) {
          shrunk.set(key, (shrunk.get(key) ?? 0) + 1)
          const min = await shrink(sc, o, s, opts.shrinkBudget ?? 80)
          res.minimal.push({ backend, seed, signature: s, cause: min.outcome.cause, steps: min.scenario.steps.length, report: `${formatScenario(min.scenario)}\n${min.outcome.report}`, scenario: min.scenario })
        }
      }
    }
    if (opts.parity !== false && finals.github && finals.cloud) {
      const v = parityVerdict(gen, finals.github, finals.cloud)
      if (v === 'unlike' || v === 'unlikeFailed') res.parity.unlike.push(seed)
      if (v === 'unlikeFailed') res.parity.unlikeFailed.push(seed)
      if (v === 'same' || v === 'diverged') res.parity.compared++
      if (v === 'diverged') res.parity.diverged.push(seed)
    }
    opts.onProgress?.(++done, opts.seeds.length)
  }
  return res
}

export function formatCampaign(res: CampaignResult, opts: { seeds: number[] }): string {
  const out: string[] = []
  const seeds = opts.seeds
  out.push(`sequences run: ${res.sequences} (seeds ${seeds[0]}…${seeds[seeds.length - 1]}, ${seeds.length} per backend)`)
  for (const [backend, sigs] of Object.entries(res.failures)) {
    const total = seeds.length
    out.push(`\n== ${backend}: ${res.failed[backend]}/${total} sequences violate something (${pct(res.failed[backend], total)}); oracle-compatible sequences: ${res.compatible[backend]}; converged only after a manual CLI pull+push: ${res.orphans[backend]}`)
    for (const [s, list] of Object.entries(sigs).sort((a, b) => b[1].length - a[1].length)) {
      out.push(`  ${s.padEnd(44)} ${String(list.length).padStart(5)}  ${pct(list.length, total).padStart(6)}  seeds ${list.slice(0, 8).join(' ')}${list.length > 8 ? ' …' : ''}`)
    }
    if (res.unmarked[backend].length) out.push(`  (true conflicts left as two lines without marks: ${res.unmarked[backend].length}, seeds ${res.unmarked[backend].slice(0, 8).join(' ')})`)
    out.push(`  failing sequences by oracle cause: ${Object.entries(res.causes[backend]).map(([c, n]) => `${c} ${n}`).join(' · ') || '—'}`)
  }
  out.push(`\n== inv7 (GitHub = Cloud): ${res.parity.compared} scenarios compared, ${res.parity.diverged.length} with a different final text${res.parity.diverged.length ? ` (seeds ${res.parity.diverged.slice(0, 12).join(' ')})` : ''}; not compared, a step skipped on one backend only: ${res.parity.unlike.length}${res.parity.unlike.length ? ` (seeds ${res.parity.unlike.slice(0, 12).join(' ')})` : ''}${res.parity.unlikeFailed.length ? `; WARNING, of them the step FAILED on one backend (counts for --strict): seeds ${res.parity.unlikeFailed.slice(0, 12).join(' ')}` : ''}`)
  out.push(`\n== steps executed: ${Object.entries(res.kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
  out.push('\n== minimal cases')
  for (const m of res.minimal) out.push(`\n--- ${m.backend} · ${m.signature} · cause ${m.cause} · seed ${m.seed} · ${m.steps} step(s) after shrinking\n${m.report}`)
  return out.join('\n')
}

const pct = (n: number, total: number) => `${((100 * n) / Math.max(1, total)).toFixed(1)}%`
