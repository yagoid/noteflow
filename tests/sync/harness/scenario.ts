// A scenario = a list of steps on up to three devices (A = a PC with the app
// and the CLI on one disk, B = another PC, M = the phone model), run against
// the real engines, then left to sync until nothing moves, then CHECKED.
//
// The checks are the invariants of the audit (docs-ai/auditoria-sync/PROMPT.md):
//   inv1  no user text is lost
//   inv2  every device converges to the remote, in a bounded number of rounds
//   inv3  syncing again with no change writes nothing, locally or remotely
//   inv4  no task id on two lines, no line duplicated
//   inv5  a deletion does not come back; an edit is not deleted
//   inv6  a ⚠️ block is never nested nor left half open
//   falseConflict   the ORACLE says every operation was compatible (no two
//         origins wrote the same attribute of the same item; A's app and CLI
//         are ONE origin) and yet there are ⚠️ markers or conflict copies
//   content         same oracle: the final text is not "every operation applied"
// inv7 (GitHub = Cloud) and inv8 (app = CLI merge) are checked by comparing
// runs (fuzz.ts) and by the differential test.
import { Sim, type Backend, type Pc, type CliRun } from './sim'
import { Mobile } from './mobile'
import type { ArmOptions, Decision, Op, Proc } from './world'
import {
  applyEdit, attrsOf, keyOfAgent, keyOf, keysIn, lines, scanBlocks, hasMarkers, agentIdsIn, WORD_ALL_RE,
  type Attr, type Edit,
} from './doc'

export type Dev = 'A' | 'B' | 'M'
export type Sec = 's1' | 's2'
export const DIR = 'plan-abc12345'
const TITLE = 'Plan'

export interface NetPlan {
  /** Park the n-th request of the operation before it reaches the server… */
  hold?: number
  /** …and run these steps (other devices, other processes) meanwhile. */
  during?: Step[]
  /** What happens to the n-th request (lost answer, cut, 5xx, lagging read). */
  faults?: Record<number, Decision>
  /** Kill the process right before its n-th disk write. */
  kill?: number
}

export type TaskCmd = 'start' | 'report' | 'ask' | 'finish' | 'fail' | 'dismiss'

export type Step = { dt?: number; net?: NetPlan } & (
  | { t: 'edit'; dev: Dev; via?: 'app' | 'cli'; sec: Sec; e: Edit }
  | { t: 'task'; dev: 'A' | 'B'; cmd: TaskCmd; id: string }
  | { t: 'cli'; dev: 'A' | 'B'; cmd: 'pull' | 'push' | 'touch' }
  | { t: 'rename'; dev: 'A' | 'B'; via: 'app' | 'cli'; sec: Sec; name: string }
  /** One automatic sync cycle (app tick / phone sync). */
  | { t: 'sync'; dev: Dev }
  /** The debounce elapses: the device's pending pushes go out. */
  | { t: 'fire'; dev: Dev }
  /** The app is killed and started again (the phone: reopened). */
  | { t: 'restart'; dev: Dev }
  /** The device's clock is off by `ms` from now on. */
  | { t: 'skew'; dev: Dev; ms: number }
)

export interface Scenario {
  backend: Backend
  seed: number
  devices: Dev[]
  init: { s1: string; s2: string }
  steps: Step[]
}

export interface Violation {
  inv: 'inv1' | 'inv2' | 'inv3' | 'inv4' | 'inv5' | 'inv6' | 'falseConflict' | 'content' | 'harness'
  kind: string
  detail: string
}

export interface Outcome {
  violations: Violation[]
  /** Oracle: were all executed operations compatible? */
  compatible: boolean
  /** Coarse cause, from the oracle: who wrote what. */
  cause: string
  /** Converged only after a manual `noteflow pull` + `push`. */
  orphan: boolean
  executed: number
  skipped: number
  final: { s1: string; s2: string }
  ideal: { s1: string; s2: string }
  report: string
  /** CLI output and network trace, for whoever debugs a failure. */
  debug: string
}

const TASK_STATE: Record<TaskCmd, string | null> = { start: 'running', report: 'running', ask: 'waiting', finish: 'review', fail: 'failed', dismiss: null }

interface Intent {
  origin: Dev
  sec: Sec
  key: string
  attr: Attr
}

const sig = (v: Violation) => `${v.inv}/${v.kind}`
export const signatures = (o: Outcome): string[] => [...new Set(o.violations.map(sig))].sort()

export async function runScenario(sc: Scenario): Promise<Outcome> {
  const sim = new Sim(sc.backend, sc.seed)
  try {
    return await new Runner(sim, sc).run()
  } finally {
    sim.dispose()
  }
}

class Runner {
  private pcs = new Map<'A' | 'B', Pc>()
  private mobile: Mobile | null = null
  private ideal: { s1: string; s2: string }
  private names: Record<Sec, string> = { s1: 'Tasks', s2: 'Notes' }
  private intents: Intent[] = []
  /** What was to happen while a command waited, for a command that never waited (see cli). */
  private afterStep: Array<() => Promise<void>> = []
  private idealBroken = false
  private busy = new Set<Proc>()
  private violations: Violation[] = []
  private log: string[] = []
  private executed = 0
  private skipped = 0
  private words = new Map<string, string>()
  private diffDetail: string[] = []

  constructor(private sim: Sim, private sc: Scenario) {
    this.ideal = { ...sc.init }
  }

  async run(): Promise<Outcome> {
    const { sim, sc } = this
    const t0 = '2026-11-20T10:00:00.000Z'
    await sim.seedNote(DIR, {
      id: 'abc12345', title: TITLE, tags: [], created: t0, updated: t0,
      sections: [{ id: 's1', name: this.names.s1, content: sc.init.s1 }, { id: 's2', name: this.names.s2, content: sc.init.s2 }],
    })
    for (const dev of sc.devices) {
      if (dev === 'M') {
        this.mobile = new Mobile(sim)
        await this.mobile.sync()
      } else {
        const pc = sim.newPc(dev)
        this.pcs.set(dev, pc)
        await pc.startApp()
        await pc.cli(['pull'])
      }
    }
    sim.world.advance(60_000)
    let stuck = false
    try {
      for (const step of sc.steps) await this.step(step, 0)
    } catch (e) {
      stuck = true
      this.violations.push({ inv: 'harness', kind: 'threw', detail: String((e as Error)?.stack ?? e) })
    }
    let orphan = false
    if (!stuck) {
      try {
        orphan = await this.quiesce()
      } catch (e) {
        this.violations.push({ inv: 'harness', kind: 'threw-in-quiesce', detail: String((e as Error)?.stack ?? e) })
      }
    }
    const remote = await sim.remoteFiles()
    const final = { s1: remote.get(`${DIR}/s1.md`) ?? '', s2: remote.get(`${DIR}/s2.md`) ?? '' }
    const { compatible, cause } = this.oracle()
    this.checkContent(remote, compatible)
    const report = this.report(final, compatible, cause, remote)
    return { violations: this.violations, compatible, cause, orphan, executed: this.executed, skipped: this.skipped, final, ideal: { ...this.ideal }, report, debug: this.debug() }
  }

  // ── Steps ───────────────────────────────────────────────────────────────────

  private pc(dev: Dev): Pc | null {
    return dev === 'M' ? null : this.pcs.get(dev) ?? null
  }

  private read(dev: Dev, sec: Sec): string | null {
    const rel = `${DIR}/${sec}.md`
    return dev === 'M' ? this.mobile?.readFile(rel) ?? null : this.pc(dev)?.readFile(rel) ?? null
  }

  /** Debounced pushes whose time has come go out by themselves. */
  private async fireDue(except?: Dev): Promise<void> {
    for (const pc of this.pcs.values()) {
      if (!pc.appRunning || this.busy.has(pc.appProc) || pc.name === except) continue
      await pc.runAppTimers(0)
      pc.reapApp()
    }
    if (this.mobile && except !== 'M' && !this.busy.has(this.mobile.proc) && this.mobile.hasDuePushes()) await this.mobile.firePushes({}, true)
  }

  private skip(step: Step, why: string, depth: number): void {
    this.skipped++
    this.log.push(`${'    '.repeat(depth)}  (skipped: ${why}) ${formatStep(step)}`)
  }

  private record(dev: Dev, sec: Sec, text: string, e: Edit): void {
    for (const a of attrsOf(text, e) ?? []) this.intents.push({ origin: dev, sec, key: a.key, attr: a.attr })
    if (e.k === 'text') this.words.set(e.word, e.key)
    const next = applyEdit(this.ideal[sec], e)
    if (next === null) this.idealBroken = true
    else this.ideal[sec] = next
  }

  private arm(net: NetPlan | undefined): ArmOptions {
    if (!net) return {}
    return { holdReq: net.hold ? [net.hold] : [], faults: net.faults ?? {}, killAtStep: net.kill ?? null }
  }

  private async during(net: NetPlan | undefined, proc: Proc, depth: number): Promise<void> {
    if (!net?.during?.length) return
    this.busy.add(proc)
    try {
      for (const s of net.during) await this.step(s, depth + 1)
    } finally {
      this.busy.delete(proc)
    }
  }

  private async cli(pc: Pc, args: string[], step: Step, depth: number): Promise<CliRun> {
    const run = await pc.cli(args, this.arm(step.net))
    if (run.op.state === 'running' && this.sim.world.parked(run.proc).length === 0) {
      this.violations.push({ inv: 'harness', kind: 'cli-hung', detail: `noteflow ${args.join(' ')} never finished` })
      return run
    }
    // A command that ended before the request to hold was reached: what was to happen
    // meanwhile happens after it, once it is recorded (it came first).
    if (run.op.state !== 'running' && step.net?.during?.length) {
      this.afterStep.push(() => {
        this.log.push(`${'    '.repeat(depth)}  (the request to hold was never reached: what follows ran after it)`)
        return this.during(step.net, run.proc, depth)
      })
      return run
    }
    await this.during(step.net, run.proc, depth)
    if (run.op.state === 'running') await pc.cliResume(run)
    if (run.op.state === 'running') this.violations.push({ inv: 'harness', kind: 'cli-hung', detail: `noteflow ${args.join(' ')} never finished` })
    return run
  }

  private sectionName(pc: Pc, sec: Sec): string {
    const anchor = pc.readFile(`${DIR}/note.md`) ?? ''
    return new RegExp(`- id: "?${sec}"?\\r?\\n\\s+name: "?([^"\\n]*)"?`).exec(anchor)?.[1] ?? this.names[sec]
  }

  private async step(step: Step, depth: number): Promise<void> {
    const queued = this.afterStep.length
    await this.stepItself(step, depth)
    for (const later of this.afterStep.splice(queued)) await later()
  }

  private async stepItself(step: Step, depth: number): Promise<void> {
    const { world } = this.sim
    // `fire` IS the passing of the debounce (6 s) for one device: nothing may fire it before, without its network plan.
    if (step.t !== 'fire') world.advance(step.dt ?? 2000)
    await this.fireDue(step.t === 'fire' ? step.dev : undefined)
    const pad = '    '.repeat(depth)
    const before = this.skipped
    const mark = this.log.length
    switch (step.t) {
      case 'edit': {
        const text = this.read(step.dev, step.sec)
        const next = text === null ? null : applyEdit(text, step.e)
        if (text === null || next === null) {
          this.skip(step, 'not applicable to what the device holds', depth)
          break
        }
        if (step.dev === 'M') {
          if (!this.mobile || this.busy.has(this.mobile.proc)) return this.skip(step, 'device busy', depth)
          this.mobile.save(DIR, { [`${step.sec}.md`]: next })
          this.record('M', step.sec, text, step.e)
          break
        }
        const pc = this.pc(step.dev)
        if (!pc) return this.skip(step, 'no such device', depth)
        if (step.via === 'cli') {
          const name = this.sectionName(pc, step.sec)
          const args = step.e.k === 'add' && step.e.after === null
            ? ['add', lines(next).pop() as string, '--title', TITLE, '--section', name]
            : ['set', TITLE, name, '--text', next]
          const run = await this.cli(pc, args, step, depth)
          const ok = run.op.state === 'done' && run.exitCode === 0
          // A command cut half way did its edit if the item reads as intended on disk.
          const landed = ok || this.editLanded(pc, step.sec, step.e, next)
          if (landed) this.record(step.dev, step.sec, text, step.e)
          else this.skip(step, `command ${run.op.state} (exit ${run.exitCode})`, depth)
        } else {
          if (!pc.appRunning || this.busy.has(pc.appProc)) return this.skip(step, 'app closed or busy', depth)
          pc.save(DIR, { [`${step.sec}.md`]: next })
          this.record(step.dev, step.sec, text, step.e)
        }
        break
      }
      case 'task': {
        const pc = this.pc(step.dev)
        const text = pc?.readFile(`${DIR}/s1.md`) ?? null
        const key = text === null ? null : keyOfAgent(text, step.id)
        if (!pc || text === null || key === null) return this.skip(step, 'no such task on this disk', depth)
        const args = ['task', step.cmd, step.id]
        if (step.cmd === 'report') args.push('avance')
        if (step.cmd === 'ask') args.push('una duda')
        if (step.cmd === 'fail') args.push('un motivo')
        if (step.cmd === 'finish') args.push('--summary', 'hecho')
        const run = await this.cli(pc, args, step, depth)
        const e: Edit = { k: 'agent', key, state: TASK_STATE[step.cmd] }
        const ok = run.op.state === 'done' && run.exitCode === 0
        const after = pc.readFile(`${DIR}/s1.md`) ?? ''
        const line = lines(after).find((l) => keyOf(l) === key) ?? ''
        const reads = e.state === null ? !line.includes(`${step.id}:`) : line.includes(`${step.id}:${e.state}`)
        if (ok || reads) {
          for (const a of [{ key, attr: 'agent' as Attr }]) this.intents.push({ origin: step.dev, sec: 's1', key: a.key, attr: a.attr })
          const next = applyEdit(this.ideal.s1, e)
          // `report` on a running task changes nothing: fine. A task the ideal no longer has: not comparable.
          if (next !== null) this.ideal.s1 = next
          else if (keyOfAgent(this.ideal.s1, step.id) === null) this.idealBroken = true
        } else this.skip(step, `command ${run.op.state} (exit ${run.exitCode})`, depth)
        break
      }
      case 'cli': {
        const pc = this.pc(step.dev)
        if (!pc) return this.skip(step, 'no such device', depth)
        await this.cli(pc, step.cmd === 'touch' ? ['touch', TITLE] : [step.cmd], step, depth)
        break
      }
      case 'rename': {
        const pc = this.pc(step.dev)
        if (!pc) return this.skip(step, 'no such device', depth)
        let done = false
        if (step.via === 'cli') {
          const run = await this.cli(pc, ['section', 'rename', TITLE, this.sectionName(pc, step.sec), step.name], step, depth)
          done = run.op.state === 'done' && run.exitCode === 0
        } else if (pc.appRunning && !this.busy.has(pc.appProc)) {
          const re = new RegExp(`(- id: "?${step.sec}"?\\r?\\n\\s+name: ).*`)
          done = pc.save(DIR, {}, (anchor) => anchor.replace(re, `$1${JSON.stringify(step.name)}`))
        }
        if (!done) return this.skip(step, 'could not rename', depth)
        this.intents.push({ origin: step.dev, sec: step.sec, key: `#${step.sec}`, attr: 'name' })
        this.names[step.sec] = step.name
        break
      }
      case 'sync':
      case 'fire': {
        if (step.dev === 'M') {
          const m = this.mobile
          if (!m || this.busy.has(m.proc)) return this.skip(step, 'device busy', depth)
          const op = step.t === 'sync' ? await m.sync(this.arm(step.net)) : await m.firePushes(this.arm(step.net))
          await this.during(step.net, m.proc, depth)
          if (op.state === 'running') await world.resume(op)
          break
        }
        const pc = this.pc(step.dev)
        if (!pc || !pc.appRunning || this.busy.has(pc.appProc)) return this.skip(step, 'app closed or busy', depth)
        const proc = pc.appProc
        let op: Op | null = null
        if (step.t === 'sync') op = await pc.tick(this.arm(step.net))
        else await pc.runAppTimers(6000, this.arm(step.net))
        await this.during(step.net, proc, depth)
        if (op && op.state === 'running') await world.resume(op)
        else await world.resumeProc(proc)
        if (pc.reapApp()) this.log.push(`${pad}  (the app of ${step.dev} died at a disk write)`)
        break
      }
      case 'restart': {
        if (step.dev === 'M') {
          this.mobile?.restart()
          break
        }
        const pc = this.pc(step.dev)
        if (!pc || this.busy.has(pc.appProc)) return this.skip(step, 'app busy', depth)
        if (pc.appRunning) pc.killApp()
        await pc.startApp()
        break
      }
      case 'skew': {
        if (step.dev === 'M') this.mobile?.setSkew(step.ms)
        else this.pc(step.dev)?.setSkew(step.ms)
        break
      }
    }
    if (this.skipped === before) {
      this.executed++
      this.log.splice(mark, 0, `${pad}${formatStep(step, false)}`)
    }
  }

  private editLanded(pc: Pc, sec: Sec, e: Edit, intended: string): boolean {
    const now = pc.readFile(`${DIR}/${sec}.md`)
    if (now === null) return false
    if (e.k === 'sink') return now === intended
    const want = lines(intended).find((l) => keyOf(l) === e.key)
    const have = lines(now).filter((l) => keyOf(l) === e.key)
    return want === undefined ? have.length === 0 : have.includes(want)
  }

  // ── Quiescence ──────────────────────────────────────────────────────────────

  private async snapshot(): Promise<string> {
    const parts: string[] = [String(this.sim.remoteWrites()), String(this.notesWrites())]
    const dump = (m: Map<string, string>) => JSON.stringify([...m].sort(([a], [b]) => (a < b ? -1 : 1)))
    parts.push(dump(await this.sim.remoteFiles()))
    for (const pc of this.pcs.values()) parts.push(dump(pc.diskFiles()))
    if (this.mobile) parts.push(dump(this.mobile.files))
    return parts.join('\u0000')
  }

  private notesWrites(): number {
    return this.sim.world.diskLog.filter((l) => /noteflow-notes\//.test(l)).length
  }

  private async round(manual: boolean): Promise<void> {
    const { world } = this.sim
    world.advance(30_000)
    for (const pc of this.pcs.values()) {
      if (!pc.appRunning) await pc.startApp()
      await pc.runAppTimers(6000)
      await pc.tick()
      await pc.runAppTimers(6000)
      if (manual) {
        await pc.cli(['pull'])
        await pc.cli(['push'])
        await pc.pull()
        await pc.runAppTimers(6000)
      }
      pc.reapApp()
    }
    if (this.mobile) await this.mobile.sync()
  }

  private pending(): boolean {
    return [...this.pcs.values()].some((pc) => pc.appPending()) || Boolean(this.mobile?.pending())
  }

  private async converged(): Promise<string[]> {
    const remote = await this.sim.remoteFiles()
    const diff: string[] = []
    const cmp = (who: string, files: Map<string, string>) => {
      for (const rel of new Set([...remote.keys(), ...files.keys()])) {
        if (remote.get(rel) !== files.get(rel)) this.diffDetail.push(`== ${who}:${rel}\n-- remote\n${remote.get(rel)}\n-- device\n${files.get(rel)}`)
        if (remote.get(rel) !== files.get(rel)) diff.push(`${who}:${rel}${files.has(rel) ? (remote.has(rel) ? '' : ' (not on the remote)') : ' (missing here)'}`)
      }
    }
    for (const pc of this.pcs.values()) cmp(pc.name, pc.diskFiles())
    if (this.mobile) cmp('M', this.mobile.files)
    return diff
  }

  /** Lets everything sync. Returns whether a manual CLI pull + push was needed to converge. */
  private async quiesce(): Promise<boolean> {
    const MAX = 8
    const settle = async (manual: boolean): Promise<boolean> => {
      let prev = ''
      for (let i = 0; i < MAX; i++) {
        await this.round(manual)
        const snap = await this.snapshot()
        if (snap === prev && !this.pending()) return true
        prev = snap
      }
      return false
    }
    this.log.push('— left to sync —')
    let stable = await settle(false)
    let orphan = false
    if (!stable || (await this.converged()).length > 0) {
      orphan = true
      stable = await settle(true)
    }
    const diff = await this.converged()
    if (!stable) this.violations.push({ inv: 'inv2', kind: 'no-quiescence', detail: `still writing after ${MAX} rounds of automatic sync and ${MAX} with a manual pull + push` })
    else if (diff.length > 0) this.violations.push({ inv: 'inv2', kind: 'diverged', detail: diff.join(', ') })
    else if (orphan) this.log.push('(converged only after a manual `noteflow pull` + `noteflow push`)')
    if (stable && diff.length === 0) {
      // inv3: one more full round, manual commands included, must write nothing.
      const remoteBefore = this.sim.remoteWrites()
      const diskBefore = this.sim.world.diskLog.length
      const traceBefore = this.sim.world.trace.length
      await this.round(true)
      const disk = this.sim.world.diskLog.slice(diskBefore).filter((l) => /noteflow-notes\//.test(l))
      const remote = this.sim.remoteWrites() - remoteBefore
      if (remote > 0 || disk.length > 0) {
        const net = this.sim.world.trace.slice(traceBefore).filter((l) => /PUT|POST \/rest\/v1\/(rpc|files)|PATCH|DELETE/.test(l))
        this.violations.push({ inv: 'inv3', kind: remote > 0 ? 'remote-write' : 'local-write', detail: [...net, ...disk].slice(0, 12).join(' | ') })
      }
    }
    return orphan && stable && diff.length === 0
  }

  // ── Oracle and checks ───────────────────────────────────────────────────────

  private oracle(): { compatible: boolean; cause: string } {
    const byItem = new Map<string, Intent[]>()
    for (const i of this.intents) byItem.set(`${i.sec}/${i.key}`, [...(byItem.get(`${i.sec}/${i.key}`) ?? []), i])
    let compatible = !this.idealBroken
    let sameItem = false
    for (const list of byItem.values()) {
      const origins = new Set(list.map((i) => i.origin))
      if (origins.size < 2) continue
      sameItem = true
      const deleters = new Set(list.filter((i) => i.attr === 'exist').map((i) => i.origin))
      if (deleters.size > 0) compatible = false
      for (const attr of new Set(list.map((i) => i.attr))) {
        if (new Set(list.filter((i) => i.attr === attr).map((i) => i.origin)).size > 1) compatible = false
      }
    }
    const origins = new Set(this.intents.map((i) => i.origin))
    const moved = this.intents.some((i) => i.attr === 'pos')
    const cause = !compatible ? 'true-conflict'
      : origins.size <= 1 ? 'one-origin'
        : sameItem ? 'same-item-other-attribute'
          : moved ? 'other-items-with-move' : 'other-items'
    return { compatible, cause }
  }

  private checkContent(remote: Map<string, string>, compatible: boolean): void {
    const push = (inv: Violation['inv'], kind: string, detail: string) => this.violations.push({ inv, kind, detail })
    const copies = new Set<string>()
    const collect = (files: Iterable<string>) => { for (const rel of files) if (!rel.startsWith(`${DIR}/`)) copies.add(rel.split('/')[0]) }
    collect(remote.keys())
    for (const pc of this.pcs.values()) collect(pc.diskFiles().keys())
    if (this.mobile) collect(this.mobile.files.keys())
    const all = [...remote.values()].join('\n')

    // inv1: every word a user typed is somewhere (unless its item was deleted on purpose).
    const deleted = new Set(this.intents.filter((i) => i.attr === 'exist').map((i) => i.key))
    const lost = [...this.words].filter(([word, key]) => !deleted.has(key) && !new RegExp(`\\b${word}\\b`).test(all)).map(([w, k]) => `${w} (on ${k})`)
    if (lost.length) push('inv1', 'lost-text', lost.join(', '))

    let markers = 0
    const outsideIds: string[] = []
    for (const sec of ['s1', 's2'] as Sec[]) {
      const text = remote.get(`${DIR}/${sec}.md`) ?? ''
      const scan = scanBlocks(text)
      markers += scan.blocks + scan.malformed.length + (scan.blocks === 0 && scan.malformed.length === 0 && hasMarkers(text) ? 1 : 0)
      if (scan.malformed.length) push('inv6', 'malformed-block', `${sec}: ${scan.malformed.join('; ')}`)
      // inv4: outside conflict blocks no key and no agent id twice; inside, not twice in one half.
      const dup = (ls: string[]) => {
        const seen = new Map<string, number>()
        for (const k of keysIn(ls.join('\n'))) seen.set(k, (seen.get(k) ?? 0) + 1)
        return [...seen].filter(([, n]) => n > 1).map(([k]) => k)
      }
      const dups = [...dup(scan.outside), ...scan.halves.flatMap(([a, b]) => [...dup(a), ...dup(b)])]
      if (dups.length) push('inv4', 'duplicated-line', `${sec}: ${dups.join(', ')}`)
      outsideIds.push(...agentIdsIn(scan.outside.join('\n')))
      // A line both outside a block and inside it is a duplicate too.
      const inBlocks = new Set(scan.halves.flatMap(([a, b]) => keysIn([...a, ...b].join('\n'))))
      const both = keysIn(scan.outside.join('\n')).filter((k) => inBlocks.has(k))
      if (both.length) push('inv4', 'duplicated-line', `${sec}: ${both.join(', ')} outside and inside a block`)
      void WORD_ALL_RE
    }
    const idDups = outsideIds.filter((id, i) => outsideIds.indexOf(id) !== i)
    if (idDups.length) push('inv4', 'duplicated-task-id', [...new Set(idDups)].join(', '))

    if (!compatible) return
    if (markers > 0) {
      const who = /version from ([^:\n]*):/.exec(all)?.[1] ?? ''
      push('falseConflict', `markers-by-${/CLI/.test(who) ? 'cli' : /Phone/.test(who) ? 'phone-model' : 'app'}`, `${markers} block(s)`)
    }
    if (copies.size > 0) push('falseConflict', this.mobile && this.mobile.conflictCopies > 0 ? 'copy-by-phone-model' : 'copy', [...copies].join(', '))

    for (const sec of ['s1', 's2'] as Sec[]) {
      const want = lines(this.ideal[sec]).filter((l) => keyOf(l))
      const have = lines(remote.get(`${DIR}/${sec}.md`) ?? '').filter((l) => keyOf(l))
      const wantBy = new Map(want.map((l) => [keyOf(l) as string, l]))
      const count = new Map<string, number>()
      for (const l of have) count.set(keyOf(l) as string, (count.get(keyOf(l) as string) ?? 0) + 1)
      let clean = true
      for (const [key, line] of wantBy) {
        const n = count.get(key) ?? 0
        if (n === 0) push('inv1', 'lost-line', `${sec}: ${key}`)
        else if (n > 1) continue // reported by inv4
        else if (have.find((l) => keyOf(l) === key) !== line) push('content', 'lost-change', `${sec}: expected "${line}", got "${have.find((l) => keyOf(l) === key)}"`)
        else continue
        clean = false
      }
      for (const key of count.keys()) {
        if (!wantBy.has(key)) {
          push('inv5', 'resurrected', `${sec}: ${key}`)
          clean = false
        }
      }
      const structural = new Set(this.intents.filter((i) => i.sec === sec && (i.attr === 'pos' || i.attr === 'new')).map((i) => i.origin))
      if (clean && structural.size <= 1 && [...count.values()].every((n) => n === 1) && have.join('\n') !== want.join('\n')) {
        push('content', 'order', `${sec}: expected ${want.map(keyOf).join(' ')}, got ${have.map(keyOf).join(' ')}`)
      }
    }
    const anchor = remote.get(`${DIR}/note.md`) ?? ''
    for (const sec of ['s1', 's2'] as Sec[]) {
      const origins = new Set(this.intents.filter((i) => i.attr === 'name' && i.sec === sec).map((i) => i.origin))
      if (origins.size !== 1) continue
      const got = new RegExp(`- id: "?${sec}"?\\r?\\n\\s+name: "?([^"\\n]*)"?`).exec(anchor)?.[1]
      if (got !== this.names[sec]) push('content', 'lost-rename', `${sec}: expected "${this.names[sec]}", got "${got}"`)
    }
  }

  private report(final: { s1: string; s2: string }, compatible: boolean, cause: string, remote: Map<string, string>): string {
    const { sc } = this
    const out: string[] = []
    out.push(`backend ${sc.backend} · seed ${sc.seed} · devices ${sc.devices.join(',')}`)
    out.push(`oracle: ${compatible ? 'all operations compatible' : 'true conflict possible'} (${cause})`)
    out.push('VIOLATIONS:', ...(this.violations.length ? this.violations.map((v) => `  ${v.inv} ${v.kind}: ${v.detail}`) : ['  none']))
    out.push('STEPS (as executed):', ...this.log.map((l) => `  ${l}`))
    out.push('START s1:', indent(sc.init.s1), 'START s2:', indent(sc.init.s2))
    out.push('FINAL s1 (remote):', indent(final.s1), 'EXPECTED s1 (every operation applied):', indent(this.ideal.s1))
    if (final.s2 !== this.ideal.s2) out.push('FINAL s2 (remote):', indent(final.s2), 'EXPECTED s2:', indent(this.ideal.s2))
    const others = [...remote.keys()].filter((rel) => !rel.startsWith(`${DIR}/`))
    if (others.length) out.push(`OTHER NOTES on the remote: ${others.join(', ')}`)
    return out.join('\n')
  }

  /** For a failing fixed case: what the CLI printed and what went over the wire. */
  debug(): string {
    return [...[...this.pcs.values()].flatMap((pc) => pc.cliLogs), ...this.sim.world.trace, ...this.diffDetail.slice(-6)].join('\n')
  }
}

const indent = (text: string) => lines(text).map((l) => `    ${l}`).join('\n')

function formatEdit(e: Edit): string {
  switch (e.k) {
    case 'text': return `type "${e.word}" on ${e.key}`
    case 'move': return `move ${e.key} ${e.to}`
    case 'checkMove': return `check ${e.key} and move it to the end`
    case 'add': return `add ${e.key}${e.after ? ` after ${e.after}` : ' at the end'}`
    case 'sink': return 'move checked items to the bottom'
    case 'agent': return `agent state of ${e.key} → ${e.state}`
    default: return `${e.k} ${e.key}`
  }
}

export function formatStep(step: Step, withDuring = true): string {
  const dt = step.t === 'fire' ? 6000 : step.dt ?? 2000
  const time = `+${dt >= 60_000 ? `${Math.round(dt / 60_000)}min` : `${dt / 1000}s`}`
  let what: string
  switch (step.t) {
    case 'edit': what = `${step.dev}.${step.dev === 'M' ? 'phone' : step.via === 'cli' ? 'cli' : 'app'} ${step.sec}: ${formatEdit(step.e)}`; break
    case 'task': what = `${step.dev}.cli noteflow task ${step.cmd} ${step.id}`; break
    case 'cli': what = `${step.dev}.cli noteflow ${step.cmd}`; break
    case 'rename': what = `${step.dev}.${step.via} rename section ${step.sec} → "${step.name}"`; break
    case 'sync': what = `${step.dev} sync cycle`; break
    case 'fire': what = `${step.dev} debounced pushes go out`; break
    case 'restart': what = `${step.dev} app restarts`; break
    case 'skew': what = `${step.dev} clock off by ${step.ms / 1000}s`; break
  }
  const net = step.net
  const flags: string[] = []
  if (net?.hold) flags.push(`request ${net.hold} held`)
  for (const [n, d] of Object.entries(net?.faults ?? {})) flags.push(`request ${n}: ${d}`)
  if (net?.kill) flags.push(`killed before disk write ${net.kill}`)
  let out = `${time} ${what}${flags.length ? `  [${flags.join('; ')}]` : ''}`
  if (withDuring && net?.during?.length) out += ` {meanwhile: ${net.during.map((s) => formatStep(s)).join(' ; ')}}`
  else if (net?.during?.length) out += '  — meanwhile:'
  return out
}

export function formatScenario(sc: Scenario): string {
  return [`backend ${sc.backend}, seed ${sc.seed}, devices ${sc.devices.join(',')}`, ...sc.steps.map((s) => `  ${formatStep(s)}`)].join('\n')
}
