// A scenario = a list of steps on up to three devices (A = a PC with the app
// and the CLI on one disk, B = another PC, M = a phone model), run against
// the real engines, then left to sync until nothing moves, then CHECKED.
//
// Two shapes of scenario:
//   classic  one note, two sections, edits of their lines (init.s1 / init.s2);
//   full     several notes (`notes`): sections and notes are created, deleted,
//            renamed, moved, archived, encrypted; tables, twin tasks, a ⚠️ block
//            from before; tasks in several sections; groups.json. The steps name
//            notes and sections by LOGICAL ids ('plan', 's1', 'c3'): the real
//            ones of what the CLI creates are found on its disk.
//
// The checks are the invariants of the audit (docs-ai/auditoria-sync/PROMPT.md):
//   inv1  no user text is lost (nor a section, a note, a report, a group)
//   inv2  every device converges to the remote, in a bounded number of rounds
//   inv3  syncing again with no change writes nothing, locally or remotely
//   inv4  no task id on two lines, no line duplicated
//   inv5  a deletion does not come back (line, section, note, group)
//   inv6  a ⚠️ block is never nested nor left half open; a table stays a table
//   inv9  a listed section has its file and a section file is listed
//   inv10 a command says "Synced" only when what it wrote is on the remote
//   inv11 nothing is left in a journal once everything is at rest
//   falseConflict   the ORACLE says every operation was compatible (no two
//         origins wrote the same attribute of the same item; A's app and CLI
//         are ONE origin) and yet there are ⚠️ markers or conflict copies
//   content         same oracle: the final text is not "every operation applied"
// Classic: the oracle judges the scenario as a whole. Full: section by section
// (and field by field of note.md), so one true conflict does not blind the rest.
// An edit beats a deletion: what is contested that way is never a failure, but
// the text the deleter had not seen must be somewhere.
// inv7 (GitHub = Cloud) and inv8 (app = CLI merge) are checked by comparing
// runs (fuzz.ts) and by the differential test.
import fs from 'node:fs'
import path from 'node:path'
import { Sim, type Backend, type Pc, type CliRun } from './sim'
import { Mobile, type Phone } from './mobile'
import { MobileNew } from './mobileNew'
import type { ArmOptions, Decision, Op, Proc } from './world'
import {
  applyEdit, attrsOf, checkAsSeen, keyOfAgent, keyOf, keysIn, lines, scanBlocks, hasMarkers, agentIdsIn, normalizeMarkers, keyInBlock, markerOf, isRow, sinkKeys, checkedKeys, WORD_ALL_RE,
  type Attr, type Edit,
} from './doc'
import { cipherText, dumpAnchor, editAnchor, encryptedAnchor, fileOf, listedFiles, readAnchor, setField, type AnchorData } from './anchor'

export type Dev = 'A' | 'B' | 'M'
export type Sec = string
export const DIR = 'plan-abc12345'
const TITLE = 'Plan'
const T0 = '2026-11-20T10:00:00.000Z'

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
export type NoteField = 'title' | 'archived' | 'favorited' | 'group'

export type Step = { dt?: number; net?: NetPlan } & (
  | { t: 'edit'; dev: Dev; via?: 'app' | 'cli'; note?: string; sec: Sec; e: Edit }
  /** `id`: the task's id, or '@<key>' = whatever marker the line of that key carries. `token`: a word of the report. */
  | { t: 'task'; dev: 'A' | 'B'; cmd: TaskCmd; id: string; note?: string; sec?: Sec; token?: string }
  | { t: 'queue'; dev: 'A' | 'B'; via: 'app' | 'cli'; note: string; sec: Sec; key: string; id: string }
  | { t: 'cli'; dev: 'A' | 'B'; cmd: 'pull' | 'push' | 'touch'; note?: string }
  | { t: 'rename'; dev: Dev; via: 'app' | 'cli'; note?: string; sec: Sec; name: string }
  | { t: 'secAdd'; dev: Dev; via: 'app' | 'cli'; note: string; sec: Sec; name: string; content: string }
  | { t: 'secDel'; dev: Dev; via: 'app' | 'cli'; note: string; sec: Sec }
  | { t: 'secOrder'; dev: Dev; note: string; sec: Sec; to: 'first' | 'last' }
  | { t: 'noteAdd'; dev: Dev; via: 'app' | 'cli'; note: string; title: string; content: string }
  | { t: 'noteDel'; dev: Dev; via: 'app' | 'cli'; note: string }
  | { t: 'noteMeta'; dev: Dev; via: 'app' | 'cli'; note: string; field: NoteField; value: string | boolean }
  | { t: 'encrypt'; dev: Dev; note: string }
  | { t: 'group'; dev: 'A' | 'B'; via: 'app' | 'cli'; op: 'add' | 'rename' | 'del'; id: string; name: string }
  /** One automatic sync cycle (app tick / phone sync). */
  | { t: 'sync'; dev: Dev }
  /** The debounce elapses: the device's pending pushes go out. */
  | { t: 'fire'; dev: Dev }
  /** The app is killed and started again (the phone: reopened). */
  | { t: 'restart'; dev: Dev }
  /** The sync state of the app (which restarts) or of the CLI is gone. */
  | { t: 'lose'; dev: 'A' | 'B'; who: 'app' | 'cli' }
  /** The device's clock is off by `ms` from now on. */
  | { t: 'skew'; dev: Dev; ms: number }
)

export interface NoteInit {
  /** Logical id. */
  key: string
  dir: string
  title: string
  sections: Array<{ id: string; name: string; content: string }>
}

export interface Scenario {
  backend: Backend
  seed: number
  devices: Dev[]
  init: { s1: string; s2: string }
  steps: Step[]
  /** Which phone M is: 'new' (default) = today's noteflow-mobile, with the desktop's engine; 'old' = the engine it had before (legacy). */
  phone?: 'old' | 'new'
  /** Full scenario: the starting notes (`init` is then unused). */
  notes?: NoteInit[]
}

export interface Violation {
  inv: 'inv1' | 'inv2' | 'inv3' | 'inv4' | 'inv5' | 'inv6' | 'inv9' | 'inv10' | 'inv11' | 'falseConflict' | 'content' | 'harness'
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
  /** Which steps were skipped (their place in the scenario, depth first): inv7 compares two runs of the same steps only. */
  skippedSteps: string
  /** Of those, the ones whose command ended with an error (a failure, not "not applicable"): see inv7. */
  skippedFailed: string
  final: { s1: string; s2: string }
  ideal: { s1: string; s2: string }
  /** The whole remote by names, markers normalized: what inv7 compares. */
  finalText: string
  /** True conflicts left as two lines without marks (see checkContent). */
  unmarked: string[]
  /** Executed steps by kind. */
  kinds: Record<string, number>
  report: string
  /** CLI output and network trace, for whoever debugs a failure. */
  debug: string
}

const TASK_STATE: Record<TaskCmd, string | null> = { start: 'running', report: 'running', ask: 'waiting', finish: 'review', fail: 'failed', dismiss: null }

interface Intent {
  origin: Dev
  note: string
  /** null: about the note itself. */
  sec: Sec | null
  /** null: about the section itself. */
  key: string | null
  attr: Attr
  /**
   * Does a device's view show what this wrote? (Absent: never assumed seen.) `moved`: lines moved after it,
   * left out when a place is compared.
   */
  seen?: (v: View, moved?: ReadonlySet<string>) => boolean
  /** Earlier intents of other origins on the same item and attribute its device did NOT show when it wrote. */
  blind?: Set<number>
  /** A deletion / an encryption: the intents of other origins, before it, its device did NOT show. */
  unseen?: number[]
}

/** What a device holds, read when it acts. */
interface View {
  text(note: string, sec: Sec): string | null
  anchor(note: string): AnchorData | null
}

const lineIn = (text: string | null, key: string): string | undefined => (text === null ? undefined : lines(text).find((l) => keyOf(l) === key))
/** A line without its task marker. */
const bare = (line: string): string => line.replace(/[ \t]\u{1F916}[a-z0-9]{5}:[A-Za-z]+/u, '').trimEnd()
const keysOf = (text: string): string[] => lines(text).map(keyOf).filter((k): k is string => !!k)
/** Same place relative to the lines both texts hold (what is gone or new around it does not count). */
const samePlace = (a: string, b: string, key: string, moved: ReadonlySet<string> = new Set()): boolean => {
  const [ka, kb] = [keysOf(a), keysOf(b)]
  const both = new Set(ka.filter((k) => kb.includes(k) && !moved.has(k)))
  const before = (ks: string[]) => ks.slice(0, ks.indexOf(key)).filter((k) => both.has(k)).join()
  return before(ka) === before(kb)
}
const ticked = (line: string) => /^\s*[-*+] \[[xX]\]/.test(line)
const sameMarker = (a: string | undefined, b: string | undefined) =>
  JSON.stringify(a === undefined ? null : markerOf(a)) === JSON.stringify(b === undefined ? null : markerOf(b))
const sectionIds = (a: AnchorData | null) => JSON.stringify((a?.sections ?? []).map((x) => x.id))

/** Did a view show what an edit of one item wrote (`after`: the device's text right after it)? */
function itemSeen(note: string, sec: Sec, key: string, attr: Attr, after: string, e: Edit): (v: View, moved?: ReadonlySet<string>) => boolean {
  const want = lineIn(after, key)
  return (v, moved) => {
    const text = v.text(note, sec)
    if (text === null) return false
    const have = lineIn(text, key)
    switch (attr) {
      case 'exist': return have === undefined
      case 'new': return have !== undefined
      case 'text': return have !== undefined && e.k === 'text' && new RegExp(`\\b${e.word}\\b`).test(have)
      case 'box': return have !== undefined && want !== undefined && ticked(have) === ticked(want)
      case 'agent': return have !== undefined && sameMarker(have, want)
      case 'pos': return have !== undefined && samePlace(text, after, key, moved)
      case 'block': return !hasMarkers(text)
      default: return false
    }
  }
}

interface NoteState {
  key: string
  dir: string | null
  alive: boolean
  order: Sec[]
  fields: { title: string; archived: boolean; favorited: boolean; group: string }
}

interface SecState {
  note: string
  sec: Sec
  /** Real id (file stem). */
  id: string | null
  name: string
  alive: boolean
  ideal: string
  /** The ideal text can no longer be followed (a true conflict). */
  broken: boolean
  /**
   * Lines whose task state cannot be told (see taskStep) → how many intents there were when that became so. Only
   * the marker of the line is left out of the comparison, and only until another intent writes its state again.
   */
  brokenKeys?: Map<string, number>
}

/** The note of an intent taken back (a command whose early effect came to nothing): it matches no note, so it counts nowhere. */
const WITHDRAWN = '(withdrawn)'
const sig = (v: Violation) => `${v.inv}/${v.kind}`
/** Did this let go of the task on `key` (in `sec` of `note`)? A change of its own line, its section deleted, or the whole note (deleted, encrypted). */
const lets = (r: { note: string; sec: Sec | null; key: string | null }, note: string, sec: Sec, key: string | null): boolean =>
  r.note === note && (r.key === null ? r.sec === null || r.sec === sec : r.key === key)
export const signatures = (o: Outcome): string[] => [...new Set(o.violations.map(sig))].sort()
export const initialNotes = (sc: Scenario): NoteInit[] => sc.notes ?? [{
  key: 'plan', dir: DIR, title: TITLE,
  sections: [{ id: 's1', name: 'Tasks', content: sc.init.s1 }, { id: 's2', name: 'Notes', content: sc.init.s2 }],
}]
export const INITIAL_GROUPS = [{ id: 'grp00001', name: 'Uno', color: '--accent', order: 0 }]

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
  private mobile: Phone | null = null
  private notes = new Map<string, NoteState>()
  private secs = new Map<string, SecState>()
  private groups = new Map<string, { name: string; alive: boolean; origins: Map<string, Set<Dev>> }>()
  private groupsTouched = false
  private intents: Intent[] = []
  /** What was to happen while a command waited, for a command that never waited (see cli). */
  private afterStep: Array<() => Promise<void>> = []
  private busy = new Set<Proc>()
  private violations: Violation[] = []
  private log: string[] = []
  private executed = 0
  private skipped = 0
  /** Each step of the scenario (depth first, meanwhile-steps included) → its place; the places of the skipped ones. */
  private stepIds = new Map<Step, number>()
  private skippedIds: number[] = []
  private failedIds: number[] = []
  private kinds: Record<string, number> = {}
  private words = new Map<string, { note: string; sec: Sec; key: string }>()
  /** Words somebody deleted on purpose, having seen them. */
  private excused = new Set<string>()
  /** Word of the last `finish` of a task → where. */
  /** Scopes (note, note/sec) whose deletion by a command did not end: whether it happens cannot be told. */
  private unsure = new Set<string>()
  /** Some device lost its bases: what it merges it merges without them (nothing is lost, deletions may come back). */
  private stateLost = false
  private reports = new Map<string, { note: string; sec: Sec; key: string }>()
  private diffDetail: string[] = []
  private soft: string[] = []
  /** Full: every key that ever was in a note, and those somebody deleted having it in front. */
  private expectedKeys = new Set<string>()
  private excusedKeys = new Set<string>()
  /** Notes with changes not uploaded on a device that then lost its sync state → that device. */
  private lostNotes = new Map<string, { devs: Set<Dev>; since: number }>()
  /** Device → number of intents when it last synced (its view is at least that recent). */
  private lastSync = new Map<Dev, number>()
  /** Tasks a `task start` claimed: note → ids. */
  private started = new Map<string, Set<string>>()
  /** `task start`s that set an agent to work (exit 0), with when they began and ended (world time). */
  private claims: Array<{ note: string; sec: Sec; id: string; dev: Dev; t0: number; t1: number; key?: string; landed?: number }> = []
  /** `task start`s that ended with an error (no agent set to work): when they ran (world time, and on that device's clock). */
  private failedStarts: Array<{ note: string; sec: Sec; id: string; key: string; dev: Dev; t1: number; landed?: number; from: string; to: string }> = []
  /** When something let a task go — closed, dismissed, put back, ticked, deleted (key null: the whole note). */
  /** Checks that need the final remote (see taskStep). */
  private endChecks: Array<(remote: Map<string, string>) => Violation | null> = []
  private releases: Array<{ note: string; sec: Sec | null; key: string | null; t: number }> = []
  /** Task commands (not `report`) that ended well, per note/key: an earlier `finish`'s report is theirs to keep. */
  private taskCmdsOn = new Map<string, number>()
  /** Tasks (note/key → id) whose state a `task` command set last: nothing but the CLI's own changes after it. */
  private cliLast = new Map<string, { note: string; id: string }>()
  /** The question of the last `ask` of a task (note/key), while nothing after it has answered or dropped it. */
  private questions = new Map<string, { note: string; sec: Sec; key: string; id: string }>()
  private readonly full: boolean

  constructor(private sim: Sim, private sc: Scenario) {
    this.full = sc.notes !== undefined
    const number = (steps: Step[]) => {
      for (const st of steps) {
        if (!this.stepIds.has(st)) this.stepIds.set(st, this.stepIds.size)
        number(st.net?.during ?? [])
      }
    }
    number(sc.steps)
    for (const n of initialNotes(sc)) {
      this.notes.set(n.key, { key: n.key, dir: n.dir, alive: true, order: n.sections.map((s) => s.id), fields: { title: n.title, archived: false, favorited: false, group: '' } })
      for (const s of n.sections) this.secs.set(`${n.key}/${s.id}`, { note: n.key, sec: s.id, id: s.id, name: s.name, alive: true, ideal: s.content, broken: false })
      for (const s of n.sections) for (const k of keysIn(s.content)) this.expectedKeys.add(k)
    }
    if (this.full) for (const g of INITIAL_GROUPS) this.groups.set(g.id, { name: g.name, alive: true, origins: new Map() })
  }

  async run(): Promise<Outcome> {
    const { sim, sc } = this
    for (const n of initialNotes(sc)) {
      await sim.seedNote(n.dir, { id: n.dir.slice(-8), title: n.title, tags: [], created: T0, updated: T0, sections: n.sections })
    }
    if (this.full) await sim.seedFile('groups.json', JSON.stringify(INITIAL_GROUPS, null, 2), T0)
    for (const dev of sc.devices) {
      if (dev === 'M') {
        this.mobile = sc.phone === 'old' ? new Mobile(sim) : new MobileNew(sim)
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
    const oracle = this.oracle()
    this.checkContent(remote, oracle)
    for (const check of this.endChecks) {
      const v = check(remote)
      if (v) this.violations.push(v)
    }
    if (!stuck) this.checkFolders(remote)
    await this.checkGroups()
    const { compatible, cause } = oracle
    const ideal = { s1: this.secs.get('plan/s1')?.ideal ?? '', s2: this.secs.get('plan/s2')?.ideal ?? '' }
    return {
      violations: this.violations, compatible, cause, orphan, executed: this.executed, skipped: this.skipped, skippedSteps: [...this.skippedIds].sort((a, b) => a - b).join(), skippedFailed: [...this.failedIds].sort((a, b) => a - b).join(), final, ideal,
      finalText: this.full ? this.textOf(remote) : normalizeMarkers(`${final.s1}\n--\n${final.s2}`), kinds: this.kinds, unmarked: this.soft,
      report: this.report(compatible, cause, remote), debug: this.debug(),
    }
  }

  // ── Devices ─────────────────────────────────────────────────────────────────

  private pc(dev: Dev): Pc | null {
    return dev === 'M' ? null : this.pcs.get(dev) ?? null
  }

  private readRel(dev: Dev, rel: string): string | null {
    return dev === 'M' ? this.mobile?.readFile(rel) ?? null : this.pc(dev)?.readFile(rel) ?? null
  }

  private secOf(note: string | undefined, sec: Sec): SecState | undefined {
    return this.secs.get(`${note ?? 'plan'}/${sec}`)
  }

  private relOf(note: string | undefined, sec: Sec): string | null {
    const dir = this.notes.get(note ?? 'plan')?.dir
    const id = this.secOf(note, sec)?.id
    return dir && id ? `${dir}/${id}.md` : null
  }

  private read(dev: Dev, note: string | undefined, sec: Sec): string | null {
    const rel = this.relOf(note, sec)
    return rel === null ? null : this.readRel(dev, rel)
  }

  private anchorOf(dev: Dev, note: string | undefined): { dir: string; text: string; data: AnchorData } | null {
    const dir = this.notes.get(note ?? 'plan')?.dir
    const text = dir ? this.readRel(dev, `${dir}/note.md`) : null
    const data = readAnchor(text)
    return dir && text !== null && data ? { dir, text, data } : null
  }

  private nowIso(dev: Dev): string {
    const skew = dev === 'M' ? this.mobile?.proc.skewMs ?? 0 : this.pc(dev)?.skewMs ?? 0
    return new Date(this.sim.world.now + skew).toISOString()
  }

  /** Can this device's app / phone save now? (Full: also while a request of its own is on the wire.) */
  private canSave(dev: Dev, deletes: boolean): boolean {
    if (dev === 'M') return !!this.mobile && (!this.busy.has(this.mobile.proc) || (this.full && !deletes))
    const pc = this.pc(dev)
    return !!pc && pc.appRunning && (!this.busy.has(pc.appProc) || (this.full && !deletes))
  }

  /** A note write by the app or the phone. */
  private async write(dev: Dev, dir: string, files: Record<string, string>, deletes: string[], step: Step, depth: number): Promise<void> {
    if (dev === 'M') {
      this.mobile?.write(dir, files, deletes)
      return
    }
    const pc = this.pc(dev) as Pc
    await this.finishOp(pc, await pc.write(dir, files, deletes, this.arm(step.net)), step, depth)
  }

  private async finishOp(pc: Pc, op: Op | null, step: Step, depth: number): Promise<void> {
    if (!op) return
    await this.during(step.net, pc.appProc, depth)
    if (op.state === 'running') await this.sim.world.resume(op)
    if (op.state === 'running') this.violations.push({ inv: 'harness', kind: 'app-hung', detail: formatStep(step) })
    if (pc.reapApp()) this.log.push(`  (the app of ${pc.name} died at a disk write)`)
  }

  private stamped(anchor: string, dev: Dev, fn: (data: AnchorData) => void): string {
    return editAnchor(anchor, (data) => {
      fn(data)
      data.updated = this.nowIso(dev)
    })
  }

  // ── Steps ───────────────────────────────────────────────────────────────────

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
    this.skippedIds.push(this.stepIds.get(step) ?? -1)
    if (/^command (?!done \(exit 0\))|could not rename/.test(why)) this.failedIds.push(this.stepIds.get(step) ?? -1)
    this.log.push(`${'    '.repeat(depth)}  (skipped: ${why}) ${formatStep(step)}`)
  }

  private intent(origin: Dev, note: string, sec: Sec | null, key: string | null, attr: Attr, seen?: (v: View, moved?: ReadonlySet<string>) => boolean): Intent {
    const i: Intent = { origin, note, sec, key, attr, ...(seen ? { seen } : {}) }
    // What its device had in front before it wrote (the step's snapshot): the earlier changes of others it did not show
    // are not dominated by this one. (Without a snapshot: none is.)
    const at = this.intents.length
    const pre = this.preView
    i.blind = new Set(this.intents.map((k, n) => [k, n] as const)
      .filter(([k]) => k.origin !== origin && k.note === note && k.sec === sec && k.key === key && k.attr === attr)
      .filter(([, n]) => !pre || !this.shows(pre, n, at))
      .map(([, n]) => n))
    this.intents.push(i)
    return i
  }

  /**
   * Does `v` show intent `n`: itself, or a later one (before `upto`) on the same item and attribute whose device had
   * it in front (the last change dominates — a task started then finished, a box ticked then unticked). Not for text,
   * which only adds: a later word says nothing of an earlier one. A place is compared without the lines moved later.
   */
  private shows(v: View, n: number, upto: number): boolean {
    const i = this.intents[n]
    const moved = (from: number) => new Set(this.intents.slice(from + 1).filter((j) => j.attr === 'pos' && j.note === i.note && j.sec === i.sec && j.key !== null).map((j) => j.key as string))
    const direct = (k: Intent, at: number) => {
      try {
        return k.seen?.(v, k.attr === 'pos' ? new Set([...moved(at)].filter((x) => x !== k.key)) : undefined) ?? false
      } catch {
        return false
      }
    }
    if (direct(i, n)) return true
    if (i.attr === 'text') return false
    for (let m = n + 1; m < upto; m++) {
      const k = this.intents[m]
      if (k.note !== i.note || k.sec !== i.sec || k.key !== i.key || k.attr !== i.attr || k.blind?.has(n)) continue
      if (direct(k, m)) return true
    }
    return false
  }

  /** What the device of the step being run held when the step started. */
  private preView: View | null = null

  /** A command parked at its held request while other steps ran: how long the disk log was then. */
  private readonly heldAt = new WeakMap<CliRun, number>()

  private snapshotView(dev: Dev): View {
    const texts = new Map<string, string | null>()
    const anchors = new Map<string, AnchorData | null>()
    for (const n of this.notes.values()) anchors.set(n.key, this.anchorOf(dev, n.key)?.data ?? null)
    for (const s of this.secs.values()) texts.set(`${s.note}/${s.sec}`, this.read(dev, s.note, s.sec))
    return { text: (note, sec) => texts.get(`${note}/${sec}`) ?? null, anchor: (note) => anchors.get(note) ?? null }
  }

  /** A device's view, read live (call it when the device acts). */
  private viewOf(dev: Dev): View {
    return { text: (note, sec) => this.read(dev, note, sec), anchor: (note) => this.anchorOf(dev, note)?.data ?? null }
  }

  /** The intents of other origins under a note (or one of its sections) this device does not show now (see shows). */
  private unseenUnder(dev: Dev, note: string, sec: Sec | null): number[] {
    const v = this.viewOf(dev)
    const out: number[] = []
    this.intents.forEach((i, n) => {
      if (i.origin === dev || i.note !== note || (sec !== null && i.sec !== sec)) return
      if (!this.shows(v, n, this.intents.length)) out.push(n)
    })
    return out
  }

  private excuseKeys(text: string | null): void {
    for (const k of keysIn(text ?? '')) this.excusedKeys.add(k)
  }

  /** Words of `text` its deleter could see: their loss is not one. */
  private excuse(text: string | null): void {
    for (const w of text?.match(WORD_ALL_RE) ?? []) this.excused.add(w)
  }

  private record(dev: Dev, note: string, sec: Sec, text: string, e: Edit): void {
    const after = applyEdit(text, e) ?? text
    if (['agent', 'check', 'checkMove', 'uncheck', 'delete', 'queue', 'resolve'].includes(e.k)) {
      // (Settling a ⚠️ block lets go of no task: it names none.)
      if ('key' in e) this.releases.push({ note, sec, key: e.key, t: this.sim.world.now })
      for (const k of [...this.cliLast.keys()]) if (k.startsWith(`${note}/`) && (!('key' in e) || k === `${note}/${e.key}`)) this.cliLast.delete(k)
      for (const [k, q] of this.questions) if (q.note === note && (!('key' in e) || q.key === e.key)) this.questions.delete(k)
    }
    for (const a of attrsOf(text, e) ?? []) this.intent(dev, note, sec, a.key, a.attr, itemSeen(note, sec, a.key, a.attr, after, e))
    if (e.k === 'text') this.words.set(e.word, { note, sec, key: e.key })
    if (e.k === 'add') this.expectedKeys.add(e.key)
    if (e.k === 'delete') {
      this.excuse(lines(text).filter((l) => keyOf(l) === e.key).join('\n'))
      this.excusedKeys.add(e.key)
    }
    // Settling a block drops its second version only: what that one said is what goes.
    if (e.k === 'resolve') this.excuse((scanBlocks(text).halves[0]?.[1] ?? []).join('\n'))
    const s = this.secOf(note, sec) as SecState
    // What it did on the device: an item that already was the last one there did not move.
    const stayed = e.k === 'checkMove' && keyOf(lines(text).pop() ?? '') === e.key
    // A box ticked on a line whose marker the device did not hold as the ideal does: what it wrote, not the
    // editor's rule on a marker it never saw (C1-O1: queued on one device, ticked on the other → both stay).
    const asSeen = this.full && (e.k === 'check' || e.k === 'checkMove') ? checkAsSeen(s.ideal, text, e.key, e.k === 'checkMove' && !stayed) : null
    const next = asSeen !== null ? asSeen
      : this.full && e.k === 'sink' ? sinkKeys(s.ideal, checkedKeys(text)) : applyEdit(s.ideal, this.full && stayed ? { k: 'check', key: e.key } : e)
    if (next === null) s.broken = true
    else s.ideal = next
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

  /** `parked`: the command is waiting at a held request, before anything else happens. */
  private async cli(pc: Pc, args: string[], step: Step, depth: number, parked?: (run: CliRun) => void): Promise<CliRun> {
    const mark = this.sim.remoteMark()
    // The notes a command names by folder are on this disk when it starts (the CLI does not read an encrypted one).
    const named = args.filter((a) => [...this.notes.values()].some((n) => n.dir === a) && readAnchor(pc.readFile(`${a}/note.md`)) !== null && !readAnchor(pc.readFile(`${a}/note.md`))?.encryption)
    const run = await pc.cli(args, this.arm(step.net))
    const said = () => run.proc.logs.join(' ')
    const lostEnv = () => /Not connected/.test(said()) || named.some((d) => said().includes(`No note found: "${d}"`))
    const checkEnv = () => {
      // A connected computer whose command does not see its connection or its notes: the harness ran another one.
      if (lostEnv()) this.violations.push({ inv: 'harness', kind: 'cli-environment', detail: `noteflow ${args.slice(0, 3).join(' ')}: ${said().slice(0, 200)}` })
    }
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
    } else {
      if (run.op.state === 'running') {
        parked?.(run)
        this.heldAt.set(run, this.sim.world.diskLog.length)
      }
      await this.during(step.net, run.proc, depth)
    }
    if (run.op.state === 'running') await pc.cliResume(run)
    if (run.op.state === 'running') this.violations.push({ inv: 'harness', kind: 'cli-hung', detail: `noteflow ${args.join(' ')} never finished` })
    checkEnv()
    const synced = run.proc.logs.some((l) => /^\s*Synced to /m.test(l))
    if (synced && run.op.state === 'done' && run.exitCode === 0 && args[0] !== 'pull' && args[0] !== 'push') await this.checkSynced(run, mark, step)
    return run
  }

  /** inv10: each change the command wrote is in some version the remote has held since it started. */
  private async checkSynced(run: CliRun, mark: number, step: Step): Promise<void> {
    const missing: string[] = []
    // A lagging read (a `stale` fault) its pull wrote: a version the remote held before the command started,
    // not the one it held then — not a change of the command (C3-R13).
    const lagging = Object.values(step.net?.faults ?? {}).includes('stale')
    for (const w of run.proc.noteWrites) {
      if (w.before === w.after) continue
      if (w.after === null && run.proc.logs.some((l) => /not deleted/.test(l))) continue // it said so
      const versions = await this.sim.versionsSince(w.rel, mark)
      if (lagging && w.after !== null && !versions.includes(w.after) && (await this.sim.versionsSince(w.rel, 0)).includes(w.after)) continue
      // Held while another command of this computer wrote the same file over it (under the note's
      // lock, after this one's write: it read this one's change and went on from it — an ask the
      // finish answered, a line it closed): what this one wrote there may have been replaced by it.
      const held = this.heldAt.get(run)
      const pcName = run.proc.id.slice(0, run.proc.id.indexOf('.'))
      const overWritten = held !== undefined && this.sim.world.diskLog.slice(held).some((l) => l.startsWith(`${pcName}.cli`) && !l.startsWith(`${run.proc.id} `) && l.endsWith(`noteflow-notes/${w.rel}`))
      if (overWritten) continue
      const why = versions.map((v) => notThere(w.rel, w.before, w.after, v))
      if (why.every((x) => x !== null)) missing.push(`${w.rel}: ${why[why.length - 1] as string}`)
    }
    // Alone on this computer, what it says is synced is not left as pending either.
    if (this.full && !run.proc.killed && this.busy.size === 0) {
      const pc = [...this.pcs.values()].find((p) => run.proc.id.startsWith(`${p.name}.`))
      const wrote = new Set(run.proc.noteWrites.map((w) => w.rel))
      const remote = await this.sim.remoteFiles()
      // An agent.md stays pending, by design, while this disk holds MORE than the remote that is not this
      // command's (settledPending): bookkeeping the CLI never sends without its line (an orphan kept for its
      // week, the block of a task the app queued and has not uploaded), or a block the app changed and has
      // not uploaded yet. Not when the disk is what the remote has (nothing to send: a stale entry), nor
      // when what this command wrote is not there (false-synced says so).
      const withheld = (rel: string): boolean => {
        if (!pc || !rel.endsWith('/agent.md')) return false
        const disk = pc.readFile(rel)
        const now = remote.get(rel) ?? null
        const own = run.proc.noteWrites.filter((w) => w.rel === rel)
        return disk !== null && disk !== now && own.every((w) => notThere(w.rel, w.before, w.after, now) === null)
      }
      const left = (pc?.journals().cli ?? []).filter((j) => wrote.has(j.slice(j.indexOf(':') + 1)) && !withheld(j.slice(j.indexOf(':') + 1)))
      if (left.length) this.violations.push({ inv: 'inv11', kind: 'pending-after-synced', detail: `noteflow ${run.args.slice(0, 3).join(' ')} — ${left.join(', ')}` })
    }
    if (missing.length) this.violations.push({ inv: 'inv10', kind: 'false-synced', detail: `noteflow ${run.args.slice(0, 3).join(' ')} — ${[...new Set(missing)].join(' | ')}` })
  }

  /** The name a section has on a PC's disk. */
  private sectionName(pc: Pc, note: string | undefined, sec: Sec): string {
    const s = this.secOf(note, sec) as SecState
    if (this.full) return this.anchorOf(pc.name as Dev, note)?.data.sections?.find((x) => x.id === s.id)?.name ?? s.name
    const anchor = pc.readFile(`${DIR}/note.md`) ?? ''
    return new RegExp(`- id: "?${sec}"?\\r?\\n\\s+name: "?([^"\\n]*)"?`).exec(anchor)?.[1] ?? s.name
  }

  /** How a command names a note: by its title (classic) or by its folder. */
  private noteRef(note: string | undefined): string {
    return this.full ? this.notes.get(note ?? 'plan')?.dir ?? '?' : TITLE
  }

  private async step(step: Step, depth: number): Promise<void> {
    const outer = this.preView
    const queued = this.afterStep.length
    try {
      await this.stepIn(step, depth)
    } finally {
      this.preView = outer
    }
    for (const later of this.afterStep.splice(queued)) await later()
  }

  private async stepIn(step: Step, depth: number): Promise<void> {
    const { world } = this.sim
    // `fire` IS the passing of the debounce (6 s) for one device: nothing may fire it before, without its network plan.
    if (step.t !== 'fire') world.advance(step.dt ?? 2000)
    await this.fireDue(step.t === 'fire' ? step.dev : undefined)
    this.preView = this.full ? this.snapshotView(step.dev) : null
    const pad = '    '.repeat(depth)
    const before = this.skipped
    const mark = this.log.length
    switch (step.t) {
      case 'edit': {
        const note = step.note ?? 'plan'
        const text = this.read(step.dev, note, step.sec)
        const next = text === null ? null : applyEdit(text, step.e)
        if (text === null || next === null) {
          this.skip(step, 'not applicable to what the device holds', depth)
          break
        }
        if (this.full) {
          const anchorKey = step.e.k === 'add' ? step.e.after : 'key' in step.e ? step.e.key : null
          if (anchorKey && keyInBlock(text, anchorKey)) return this.skip(step, 'inside a ⚠️ block', depth)
          const listed = this.anchorOf(step.dev, note)?.data.sections
          if (!listed?.some((s) => fileOf(s) === `${this.secOf(note, step.sec)?.id}.md`)) return this.skip(step, 'the device does not show that section', depth)
        }
        const dir = this.notes.get(note)?.dir as string
        const file = `${this.secOf(note, step.sec)?.id}.md`
        if (step.dev === 'M') {
          if (!this.canSave('M', false)) return this.skip(step, 'device busy', depth)
          this.mobile?.save(dir, { [file]: next })
          this.record('M', note, step.sec, text, step.e)
          break
        }
        const pc = this.pc(step.dev)
        if (!pc) return this.skip(step, 'no such device', depth)
        if (step.via === 'cli') {
          const name = this.sectionName(pc, note, step.sec)
          if (next === '') return this.skip(step, 'nothing left to set', depth)
          const args = step.e.k === 'add' && step.e.after === null
            ? ['add', lines(next).pop() as string, '--title', this.noteRef(note), '--section', name]
            : ['set', this.noteRef(note), name, '--text', next]
          // Written before its first request: what happens meanwhile comes after it.
          let early = false
          const parked = () => {
            early = this.full && this.editLanded(pc, `${dir}/${file}`, step.e, next)
            if (early) this.record(step.dev, note, step.sec, text, step.e)
          }
          const run = await this.cli(pc, args, step, depth, parked)
          if (early) break
          const ok = run.op.state === 'done' && run.exitCode === 0
          // A command cut half way did its edit if the item reads as intended on disk.
          const landed = ok || this.editLanded(pc, `${dir}/${file}`, step.e, next)
          if (landed) this.record(step.dev, note, step.sec, text, step.e)
          else this.skip(step, `command ${run.op.state} (exit ${run.exitCode})`, depth)
        } else {
          if (!this.canSave(step.dev, false)) return this.skip(step, 'app closed or busy', depth)
          pc.save(dir, { [file]: next })
          this.record(step.dev, note, step.sec, text, step.e)
        }
        break
      }
      case 'task':
        await this.taskStep(step, depth)
        break
      case 'queue': {
        const pc = this.pc(step.dev)
        const text = this.read(step.dev, step.note, step.sec)
        const edit: Edit = { k: 'queue', key: step.key, id: step.id }
        if (!pc || text === null || attrsOf(text, edit) === null || keyInBlock(text, step.key)) return this.skip(step, 'no such free task on this disk', depth)
        if (step.via === 'app') {
          if (!this.canSave(step.dev, false)) return this.skip(step, 'app closed or busy', depth)
          pc.save(this.notes.get(step.note)?.dir as string, { [`${this.secOf(step.note, step.sec)?.id}.md`]: applyEdit(text, edit) as string })
          this.record(step.dev, step.note, step.sec, text, edit)
          break
        }
        const rel = this.relOf(step.note, step.sec) as string
        const queuedOn = (t: string | null) => markerOf(lines(t ?? '').find((l) => keyOf(l) === step.key) ?? '')
        // Held after it wrote its marker on this disk: it comes before what runs meanwhile (as a task command).
        let early = false
        const parked = (r: CliRun) => {
          const mk = queuedOn(pc.readFile(rel))
          if (!this.full || mk?.state !== 'queued' || !r.proc.noteWrites.some((w) => w.rel === rel && queuedOn(w.after)?.id === mk.id)) return
          early = true
          this.record(step.dev, step.note, step.sec, text, { ...edit, id: mk.id })
        }
        const run = await this.cli(pc, ['task', 'queue', this.noteRef(step.note), this.sectionName(pc, step.note, step.sec), '--match', `item ${step.key}`], step, depth, parked)
        if (early) break
        const mk = queuedOn(this.read(step.dev, step.note, step.sec))
        const said = /Queued ([a-z0-9]{5}):/.exec(run.proc.logs.join('\n'))?.[1]
        if (mk) this.record(step.dev, step.note, step.sec, text, { ...edit, id: mk.id })
        else if (run.op.state === 'done' && run.exitCode === 0 && said) this.record(step.dev, step.note, step.sec, text, { ...edit, id: said })
        else this.skip(step, `command ${run.op.state} (exit ${run.exitCode})`, depth)
        break
      }
      case 'cli': {
        const pc = this.pc(step.dev)
        if (!pc) return this.skip(step, 'no such device', depth)
        if (step.cmd === 'pull') this.lastSync.set(step.dev, this.intents.length)
        await this.cli(pc, step.cmd === 'touch' ? ['touch', this.noteRef(step.note)] : [step.cmd], step, depth)
        if (step.cmd === 'touch' && this.full) this.intent(step.dev, step.note ?? 'plan', null, null, 'pos', () => true)
        break
      }
      case 'rename': {
        const note = step.note ?? 'plan'
        const s = this.secOf(note, step.sec)
        if (!s) return this.skip(step, 'no such section', depth)
        let done = false
        let early = false
        const named = () => {
          this.intent(step.dev, note, step.sec, null, 'name', (v) => v.anchor(note)?.sections?.find((x) => x.id === s.id)?.name === step.name)
          s.name = step.name
        }
        if (step.dev === 'M') {
          const a = this.anchorOf('M', note)
          const item = a?.data.sections?.find((x) => x.id === s.id)
          if (a && item && this.canSave('M', false)) {
            this.mobile?.write(a.dir, { 'note.md': this.stamped(a.text, 'M', (d) => { for (const x of d.sections ?? []) if (x.id === s.id) x.name = step.name }) })
            done = true
          }
        } else {
          const pc = this.pc(step.dev)
          if (!pc) return this.skip(step, 'no such device', depth)
          if (this.full && !this.anchorOf(step.dev, note)?.data.sections?.some((x) => x.id === s.id)) return this.skip(step, 'the device does not show that section', depth)
          if (step.via === 'cli') {
            // Held after it wrote note.md on this disk: it comes before what runs meanwhile (C1-O2).
            const parked = (r: CliRun) => {
              const dir = this.notes.get(note)?.dir
              if (!this.full || this.sectionName(pc, note, step.sec) !== step.name || !r.proc.noteWrites.some((w) => w.rel === `${dir}/note.md`)) return
              early = true
              named()
            }
            const run = await this.cli(pc, ['section', 'rename', this.noteRef(note), this.sectionName(pc, note, step.sec), step.name], step, depth, parked)
            if (early) break
            done = run.op.state === 'done' && run.exitCode === 0
            if (this.full) done ||= this.sectionName(pc, note, step.sec) === step.name
          } else if (this.canSave(step.dev, false)) {
            const dir = this.notes.get(note)?.dir as string
            const re = new RegExp(`(- id: "?${s.id}"?\\r?\\n\\s+name: ).*`)
            done = pc.save(dir, {}, (anchor) => anchor.replace(re, `$1${JSON.stringify(step.name)}`))
          }
        }
        if (!done) return this.skip(step, 'could not rename', depth)
        named()
        break
      }
      case 'secAdd':
      case 'secDel':
      case 'secOrder':
        if (!(await this.sectionStep(step, depth))) return
        if (step.t === 'secDel') this.releases.push({ note: step.note, sec: step.sec, key: null, t: this.sim.world.now })
        break
      case 'noteAdd':
      case 'noteDel':
      case 'noteMeta':
      case 'encrypt':
        if (!(await this.noteStep(step, depth))) return
        if (step.t === 'noteDel' || step.t === 'encrypt') this.releases.push({ note: step.note, sec: null, key: null, t: this.sim.world.now })
        break
      case 'group':
        if (!(await this.groupStep(step, depth))) return
        break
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
        if (step.t === 'sync') this.lastSync.set(step.dev, this.intents.length)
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
        this.lastSync.set(step.dev, this.intents.length)
        await pc.startApp()
        break
      }
      case 'lose': {
        const pc = this.pc(step.dev)
        if (!pc || (step.who === 'app' && this.busy.has(pc.appProc))) return this.skip(step, 'app busy', depth)
        for (const n of await this.unsentNotes(pc)) {
          const was = this.lostNotes.get(n)
          const since = Math.min(was?.since ?? Infinity, this.lastSync.get(step.dev) ?? 0)
          this.lostNotes.set(n, { devs: (was?.devs ?? new Set<Dev>()).add(step.dev), since })
        }
        if (step.who === 'app' && pc.appRunning) pc.killApp()
        pc.loseState(step.who)
        if (step.who === 'app') await pc.startApp()
        this.stateLost = true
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
      const kind = step.t === 'edit' ? `edit:${step.e.k}` : step.t === 'task' ? `task:${step.cmd}` : step.t === 'noteMeta' ? `noteMeta:${step.field}` : step.t
      this.kinds[kind] = (this.kinds[kind] ?? 0) + 1
      this.log.splice(mark, 0, `${pad}${formatStep(step, false)}`)
    }
  }

  /** Notes with a file on this computer's disk that no version of the remote ever held: changes not uploaded. */
  private async unsentNotes(pc: Pc): Promise<string[]> {
    const out: string[] = []
    const disk = pc.diskFiles()
    for (const n of this.notes.values()) {
      if (!n.dir) continue
      for (const [rel, content] of disk) {
        if (!rel.startsWith(`${n.dir}/`)) continue
        if (!(await this.sim.versionsSince(rel, 0)).includes(content)) {
          out.push(n.key)
          break
        }
      }
    }
    return out
  }

  private async taskStep(step: Step & { t: 'task' }, depth: number): Promise<void> {
    const pc = this.pc(step.dev)
    const note = step.note ?? 'plan'
    const sec = step.sec ?? 's1'
    const text = pc ? this.read(step.dev, note, sec) : null
    let id = step.id
    if (id.startsWith('@')) {
      const line = lines(text ?? '').find((l) => keyOf(l) === id.slice(1))
      const mk = line ? markerOf(line) : null
      if (!mk) return this.skip(step, 'no such task on this disk', depth)
      id = mk.id
    }
    const key = text === null ? null : keyOfAgent(text, id)
    if (!pc || text === null || key === null) return this.skip(step, 'no such task on this disk', depth)
    const args = ['task', step.cmd, id]
    if (step.cmd === 'report') args.push(`avance${step.token ? ` ${step.token}` : ''}`)
    if (step.cmd === 'ask') args.push('una duda')
    if (step.cmd === 'fail') args.push('un motivo')
    if (step.cmd === 'finish') args.push('--summary', `hecho${step.token ? ` ${step.token}` : ''}`)
    const before = markerOf(lineIn(text, key) ?? '')?.state ?? null
    const rel = this.relOf(note, sec) as string
    const mark = this.sim.remoteMark()
    const s0 = this.secOf(note, sec)
    const taskOf = (t: string | undefined) => {
      const l = t === undefined ? undefined : lineIn(t, key)
      return l === undefined ? 'gone' : `${markerOf(l)?.id ?? ''}:${markerOf(l)?.state ?? ''}:${/^\s*[-*+] \[[xX]\]/.test(l)}`
    }
    const taskBefore = taskOf(s0?.ideal)
    const cmdsBefore = this.taskCmdsOn.get(`${note}/${key}`) ?? 0
    const t0 = this.sim.world.now
    const e: Edit & { k: 'agent' } = { k: 'agent', key, state: TASK_STATE[step.cmd] }
    const shows = (t: string | null) => {
      const l = t === null ? undefined : lineIn(t, key)
      return l !== undefined && (e.state === null ? !l.includes(`${id}:`) : l.includes(`${id}:${e.state}`))
    }
    // Held after it wrote its line on this disk (a change of the state it had): what runs meanwhile on this
    // computer reads it, so it came FIRST — its effect goes on the ideal now, before theirs (C1-O2). (`landed`:
    // when. A later write of its own is a merge under the note's lock: it keeps what they did.)
    let landed = null as number | null
    let early = null as { intent: Intent; undo: () => void; breaks: boolean } | null
    const parked = (r: CliRun) => {
      if (!this.full || e.state === before || !shows(pc.readFile(rel)) || !r.proc.noteWrites.some((w) => w.rel === rel && shows(w.after))) return
      landed = this.sim.world.now
      this.log.push(`${'    '.repeat(depth)}  (its line was on this disk before the steps that run meanwhile: it comes first)`)
      early = { intent: this.intent(step.dev, note, sec, key, 'agent', itemSeen(note, sec, key, 'agent', pc.readFile(rel) ?? '', e)), ...this.applyTask(note, sec, id, e, step.cmd, true, true) }
    }
    const run = await this.cli(pc, args, step, depth, parked)
    const ok = run.op.state === 'done' && run.exitCode === 0
    const after = this.read(step.dev, note, sec) ?? ''
    const line = lines(after).find((l) => keyOf(l) === key) ?? ''
    const blockState = (agent: string | null) => new RegExp(`<!-- task:${id} -->\\n(?:[^\\n]*\\n)*?state: (\\w+)`).exec(agent ?? '')?.[1] ?? null
    const dir = this.notes.get(note)?.dir as string
    // Its effect is there when the line says so AND its block in agent.md agrees.
    const reads = e.state === null ? !line.includes(`${id}:`) : line.includes(`${id}:${e.state}`) && blockState(pc.readFile(`${dir}/agent.md`)) === e.state
    // A command that ended with an error by itself (no fault of the network, not killed) leaves nothing of it on the remote.
    const clean = !step.net?.faults && !step.net?.kill
    if (!ok && run.op.state === 'done' && clean && e.state !== null && e.state !== before) {
      const has = (v: string | null) => lines(v ?? '').some((l) => keyOf(l) === key && l.includes(`${id}:${e.state}`))
      const versions = await this.sim.versionsSince(rel, mark)
      const there = versions.slice(1).some(has)
      // On disk as the remote had it when the command started (its pull brought it — another
      // device did that): not its effect, unless its block is not that one.
      const blockOf = (agent: string | null) => {
        const from = (agent ?? '').indexOf(`<!-- task:${id} -->`)
        return from < 0 ? null : (agent as string).slice(from, (agent as string).indexOf(`<!-- /task:${id} -->`, from) + 1 || undefined)
      }
      const pulled = has(versions[0]) && blockOf(pc.readFile(`${dir}/agent.md`)) === blockOf((await this.sim.versionsSince(`${dir}/agent.md`, mark))[0])
      // A claim refused because another device holds the task now (its block, its machine, on the
      // remote): it did not set its agent to work, which is the point — whatever of it got there
      // before the other one took the task (a user put it back meanwhile) is not left half done.
      const remoteNow = step.cmd === 'start' ? await this.sim.remoteFiles() : null
      const holder = /^machine: (.+)$/m.exec(blockOf(remoteNow?.get(`${dir}/agent.md`) ?? null) ?? '')?.[1]
      const takenOver = step.cmd === 'start' && holder !== undefined && holder !== `sim-${step.dev}` && has(remoteNow?.get(rel) ?? null)
      // A start whose task was let go while it ran (its section deleted, the task closed …): what of its claim
      // was there a moment is not left behind — only what is there still. The other commands: only when the
      // line itself went — ITS section or the note deleted, the note encrypted — and is not on the remote at the
      // end (C3-R10: a report half up, then this computer's user deleted the section). Another section deleted, a
      // block settled elsewhere, an encryption that lost: the task outlived them, and a state of the command up a
      // moment is what another device may have acted on.
      const detail = `noteflow ${args.slice(0, 3).join(' ')} exited ${run.exitCode} and its "${e.state}" is ${there ? 'on the remote' : 'on disk'}: ${run.proc.logs.join(' ').slice(0, 300)}`
      if (step.cmd === 'start') {
        const letGo = this.releases.some((r) => r.t >= t0 && lets(r, note, sec, key))
        const stays = letGo ? has((await this.sim.remoteFiles()).get(rel) ?? null) || (reads && !pulled) : there || (reads && !pulled)
        if (!takenOver && stays) this.violations.push({ inv: 'inv10', kind: 'failed-but-applied', detail })
      } else if (reads && !pulled) this.violations.push({ inv: 'inv10', kind: 'failed-but-applied', detail })
      else if (there) {
        // Judged at the end: let go only if its state is nowhere on the remote then — not in its place, nor in a copy,
        // another file or an encrypted note.md (agent.md repeats the lines of its tasks: not a place).
        const goneWith = this.releases.some((r) => r.t >= t0 && r.key === null && lets(r, note, sec, key))
        const anywhere = (remote: Map<string, string>) => [...remote].some(([f, t]) => !f.endsWith('/agent.md') && has(f.endsWith('/note.md') ? cipherText(t) : t))
        this.endChecks.push((remote) => (goneWith && !anywhere(remote) ? null : { inv: 'inv10', kind: 'failed-but-applied', detail }))
      }
    }
    const s = this.secOf(note, sec) as SecState
    if (!ok && !reads) {
      // Its line was here while the others ran, and the command came to nothing: its intent is taken back (as if it
      // had not run, which is what it says), the reports and question it had replaced are back, and only that line —
      // whose text the others may have built on — is left out of the comparison. The rest of the section is judged.
      if (early) {
        early.intent.note = WITHDRAWN
        delete early.intent.seen
        // (Unless what ran meanwhile let go of the task, or another task command replaced them.)
        const since = landed as number
        if ((this.taskCmdsOn.get(`${note}/${key}`) ?? 0) === cmdsBefore && !this.releases.some((r) => lets(r, note, sec, key) && r.t >= since)) early.undo()
        ;(s.brokenKeys ??= new Map()).set(key, this.intents.length)
      }
      return this.skip(step, `command ${run.op.state} (exit ${run.exitCode})`, depth)
    }
    // (It did take effect: a task the ideal no longer had, as always, leaves the section unjudged.)
    if (early?.breaks) s.broken = true
    const skew = pc.skewMs ?? 0
    const [from, to] = [new Date(t0 + skew).toISOString(), new Date(this.sim.world.now + skew).toISOString()]
    // A start refused (U1) on a task that already was running before it: it changed nothing and claimed nothing —
    // not a claim of its own, nor a failed one (C3-R1), unless its block (its machine, a startedAt while it ran) is there.
    // (`before` is this disk, which may lag behind: the start pulls first and acts on the remote. So only when the
    // command never changed that line itself — its pull included —, or the remote had it running when it began.)
    const changedLine = run.proc.noteWrites.some((w) => w.rel === rel && lineIn(w.before, key) !== lineIn(w.after, key))
    const runningThere = lineIn((await this.sim.versionsSince(rel, mark))[0] ?? null, key)?.includes(`${id}:${e.state}`) === true
    if (step.cmd === 'start' && !ok && before === e.state && (!changedLine || runningThere)) {
      const own = (agent: string | null) => {
        const from0 = (agent ?? '').indexOf(`<!-- task:${id} -->`)
        const block = from0 < 0 ? '' : (agent as string).slice(from0, (agent as string).indexOf(`<!-- /task:${id} -->`, from0))
        const at = /^startedAt: (.+)$/m.exec(block)?.[1] ?? ''
        return /^machine: (.+)$/m.exec(block)?.[1] === `sim-${step.dev}` && at >= from && at <= to
      }
      if (!own(pc.readFile(`${dir}/agent.md`)) && !own((await this.sim.remoteFiles()).get(`${dir}/agent.md`) ?? null)) {
        return this.skip(step, `command ${run.op.state} (exit ${run.exitCode}): the task already was ${before}, nothing of it here`, depth)
      }
    }
    if (step.cmd === 'start') this.started.set(note, (this.started.get(note) ?? new Set()).add(id))
    if (ok && (step.cmd === 'finish' || step.cmd === 'fail' || step.cmd === 'dismiss')) this.releases.push({ note, sec, key, t: landed ?? this.sim.world.now })
    // (A claim that landed first is let go by what ran meanwhile on it: a finish of this computer that read it — C3-R9.)
    if (ok && step.cmd === 'start') this.claimed({ note, sec, id, dev: step.dev, t0, t1: this.sim.world.now, ...(landed !== null ? { landed } : {}) }, key)
    if (step.cmd === 'start' && run.op.state === 'done' && run.exitCode !== 0) {
      this.failedStarts.push({ note, sec, id, key, dev: step.dev, t1: this.sim.world.now, ...(landed !== null ? { landed } : {}), from, to })
    }
    if (ok && step.cmd !== 'report') this.taskCmdsOn.set(`${note}/${key}`, (this.taskCmdsOn.get(`${note}/${key}`) ?? 0) + 1)
    const last = (this.taskCmdsOn.get(`${note}/${key}`) ?? 0) === cmdsBefore + 1
    if (landed !== null) {
      // Its effect is on the ideal already, before what ran meanwhile. Its report and question are its own to keep,
      // unless a task command of the same task came after it (that one replaces or drops it, as always).
      if (step.cmd === 'finish' && step.token && ok && last) this.reports.set(step.token, { note, sec, key })
      if (step.cmd === 'ask' && ok && last) this.questions.set(`${note}/${key}`, { note, sec, key, id })
      const touched = this.releases.some((r) => lets(r, note, sec, key) && r.t > (landed as number))
      if (ok && step.cmd !== 'dismiss' && last && !touched) this.cliLast.set(`${note}/${key}`, { note, id })
      else if (ok) this.cliLast.delete(`${note}/${key}`)
      return
    }
    this.intent(step.dev, note, sec, key, 'agent', itemSeen(note, sec, key, 'agent', after, e))
    // Held while other steps ran (one computer: they read the disk it had written), and not
    // written again after them: it came BEFORE them. When one of them changed this task's
    // state, that one is the last word (and the report it had is theirs to keep or drop).
    const held = this.heldAt.get(run)
    const wroteAfter = held !== undefined && this.sim.world.diskLog.slice(held).some((l) => l.startsWith(`${run.proc.id} `) && l.includes(`noteflow-notes/${dir}/`) && !l.endsWith('/note.md') && !l.endsWith('.tmp'))
    const overtaken = held !== undefined && !wroteAfter && s === s0 && taskOf(s.ideal) !== taskBefore
    if (overtaken) {
      this.log.push(`${'    '.repeat(depth)}  (it landed before the steps that ran meanwhile, which changed the task: theirs is the last word)`)
      // Its report is still its own to keep, unless a task command of the same task came after it
      // (that one replaces or drops it, as always).
      if (step.cmd === 'finish' && step.token && ok && last) this.reports.set(step.token, { note, sec, key })
      if (step.cmd === 'ask' && ok && last) this.questions.set(`${note}/${key}`, { note, sec, key, id })
      return
    }
    this.applyTask(note, sec, id, e, step.cmd, ok)
    if (step.cmd === 'finish' && step.token && ok) this.reports.set(step.token, { note, sec, key })
    // (Not when something else changed the task while this one ran: which of the two came last is
    // not known — and the app's model does not write agent.md when it changes a state.)
    const editedMeanwhile = this.releases.some((r) => lets(r, note, sec, key) && r.t >= t0 && r.t < this.sim.world.now)
    if (ok && step.cmd !== 'dismiss' && !editedMeanwhile) this.cliLast.set(`${note}/${key}`, { note, id })
    else if (ok) this.cliLast.delete(`${note}/${key}`)
    if (step.cmd === 'ask' && ok) this.questions.set(`${note}/${key}`, { note, sec, key, id })
  }

  /** A task command's effect on the ideal: its state on the line; the report and question it replaces go. */
  private applyTask(note: string, sec: Sec, id: string, e: Edit & { k: 'agent' }, cmd: TaskCmd, ok = true, early = false): { undo: () => void; breaks: boolean } {
    const s = this.secOf(note, sec) as SecState
    const next = applyEdit(s.ideal, e)
    // `report` on a running task changes nothing: fine. A task the ideal no longer has: not comparable.
    // (Early — a held command that landed first —: whether that breaks the section waits for how the command ends.)
    const breaks = next === null && keyOfAgent(s.ideal, id) === null
    if (next !== null) s.ideal = next
    else if (breaks && !early) s.broken = true
    const dropped = [...this.reports].filter(([, r]) => r.key === e.key && r.note === note && cmd !== 'report')
    for (const [token] of dropped) this.reports.delete(token)
    const question = this.questions.get(`${note}/${e.key}`)
    if (ok) this.questions.delete(`${note}/${e.key}`)
    // (What it replaced, back: for a command whose effect came to nothing.)
    const undo = () => {
      for (const [token, r] of dropped) if (!this.reports.has(token)) this.reports.set(token, r)
      if (ok && question && !this.questions.has(`${note}/${e.key}`)) this.questions.set(`${note}/${e.key}`, question)
    }
    return { undo, breaks }
  }

  /**
   * Two agents on one task: two `task start`s of different devices that both set their agent to
   * work, with nothing that let the task go (closed, dismissed, put back, ticked, deleted) after
   * the first of them was through and before the second one was. (A device starting the task
   * again is its own business: same machine. A claim without network sets no agent to work
   * (claimConfirmed): it is not one.)
   */
  private claimed(c: { note: string; sec: Sec; id: string; dev: Dev; t0: number; t1: number; landed?: number }, key: string): void {
    for (const p of this.claims) {
      if (p.note !== c.note || p.id !== c.id || p.dev === c.dev) continue
      const [first, second] = p.t1 <= c.t1 ? [p, c] : [c, p]
      const let_go = this.releases.some((r) => lets(r, c.note, c.sec, key) && r.t >= first.t1 && r.t <= second.t1)
      if (!let_go) this.violations.push({ inv: 'inv10', kind: 'two-agents', detail: `${c.note} ${c.id}: started on ${p.dev} and on ${c.dev}, both told to work` })
    }
    this.claims.push({ ...c, key })
  }

  private async sectionStep(step: Step & { t: 'secAdd' | 'secDel' | 'secOrder' }, depth: number): Promise<boolean> {
    const no = (why: string) => {
      this.skip(step, why, depth)
      return false
    }
    const a = this.anchorOf(step.dev, step.note)
    const note = this.notes.get(step.note)
    if (!a || !note || a.data.encryption || !a.data.sections) return no('the device does not hold that note')
    const pc = this.pc(step.dev)
    if (step.t === 'secAdd') {
      if (this.secOf(step.note, step.sec)) return no('already there')
      const bind = (id: string, content: string) => {
        this.secs.set(`${step.note}/${step.sec}`, { note: step.note, sec: step.sec, id, name: step.name, alive: true, ideal: content, broken: false })
        note.order.push(step.sec)
        for (const k of keysIn(content)) this.expectedKeys.add(k)
        this.intent(step.dev, step.note, step.sec, null, 'new', (v) => !!v.anchor(step.note)?.sections?.some((x) => x.id === id))
      }
      if (step.via === 'cli' && pc) {
        const idOn = () => this.anchorOf(step.dev, step.note)?.data.sections?.find((s) => s.name === step.name)?.id
        // Held after it wrote note.md on this disk: it comes before what runs meanwhile (C1-O2).
        let early = false
        const parked = (r: CliRun) => {
          const id = idOn()
          if (!this.full || !id || !r.proc.noteWrites.some((w) => w.rel === `${a.dir}/note.md`)) return
          early = true
          bind(id, '')
        }
        const run = await this.cli(pc, ['section', 'add', a.dir, step.name], step, depth, parked)
        if (early) return true
        const id = idOn()
        if (!id) return no(`command ${run.op.state} (exit ${run.exitCode})`)
        bind(id, '')
        return true
      }
      if (!this.canSave(step.dev, false)) return no('device busy')
      const files = {
        [`${step.sec}.md`]: step.content,
        'note.md': this.stamped(a.text, step.dev, (d) => d.sections?.push({ id: step.sec, name: step.name, file: `${step.sec}.md`, created: this.nowIso(step.dev), updated: this.nowIso(step.dev) })),
      }
      await this.write(step.dev, a.dir, files, [], step, depth)
      bind(step.sec, step.content)
      return true
    }
    const s = this.secOf(step.note, step.sec)
    const item = s && a.data.sections.find((x) => x.id === s.id)
    if (!s || !item) return no('the device does not show that section')
    if (step.t === 'secOrder') {
      const i = a.data.sections.indexOf(item)
      const j = step.to === 'first' ? 0 : a.data.sections.length - 1
      if (i === j || !this.canSave(step.dev, false)) return no('nothing to move')
      await this.write(step.dev, a.dir, {
        'note.md': this.stamped(a.text, step.dev, (d) => {
          const list = d.sections as NonNullable<AnchorData['sections']>
          list.splice(j, 0, ...list.splice(i, 1))
        }),
      }, [], step, depth)
      const order = sectionIds(this.anchorOf(step.dev, step.note)?.data ?? null)
      this.intent(step.dev, step.note, null, null, 'order', (v) => sectionIds(v.anchor(step.note)) === order)
      note.order = note.order.filter((x) => x !== step.sec)
      note.order.splice(step.to === 'first' ? 0 : note.order.length, 0, step.sec)
      return true
    }
    if (a.data.sections.length <= 1) return no('the last section of the note')
    const seen = this.read(step.dev, step.note, step.sec)
    const unseen = this.unseenUnder(step.dev, step.note, step.sec)
    const gone = () => {
      this.excuse(seen)
      this.excuseKeys(seen)
      this.intent(step.dev, step.note, step.sec, null, 'exist', (v) => !v.anchor(step.note)?.sections?.some((x) => x.id === s.id)).unseen = unseen
      s.alive = false
      note.order = note.order.filter((x) => x !== step.sec)
      for (const [token, r] of this.reports) if (r.note === step.note && r.sec === step.sec) this.reports.delete(token)
    }
    if (step.via === 'cli' && pc) {
      const run = await this.cli(pc, ['section', 'delete', a.dir, item.name, '--yes'], step, depth)
      const left = this.anchorOf(step.dev, step.note)?.data.sections?.some((x) => x.id === s.id)
      if (left !== false && !(run.op.state === 'done' && run.exitCode === 0)) return no(`command ${run.op.state} (exit ${run.exitCode})`)
      // (Left there by an edit made elsewhere: the deletion was intended all the same.)
      gone()
      if (!(run.op.state === 'done' && run.exitCode === 0)) this.unsure.add(`${step.note}/${step.sec}`)
      return true
    }
    if (!this.canSave(step.dev, true)) return no('device busy')
    const files = { 'note.md': this.stamped(a.text, step.dev, (d) => { d.sections = d.sections?.filter((x) => x.id !== s.id) }) }
    gone()
    await this.write(step.dev, a.dir, files, [fileOf(item)], step, depth)
    return true
  }

  private async noteStep(step: Step & { t: 'noteAdd' | 'noteDel' | 'noteMeta' | 'encrypt' }, depth: number): Promise<boolean> {
    const no = (why: string) => {
      this.skip(step, why, depth)
      return false
    }
    const pc = this.pc(step.dev)
    if (step.t === 'noteAdd') {
      if (this.notes.has(step.note)) return no('already there')
      const bind = (dir: string, id: string, name: string, content: string) => {
        this.notes.set(step.note, { key: step.note, dir, alive: true, order: ['n'], fields: { title: step.title, archived: false, favorited: false, group: '' } })
        this.secs.set(`${step.note}/n`, { note: step.note, sec: 'n', id, name, alive: true, ideal: content, broken: false })
        for (const k of keysIn(content)) this.expectedKeys.add(k)
        this.intent(step.dev, step.note, null, null, 'new', (v) => v.anchor(step.note) !== null)
      }
      if (step.via === 'cli' && pc) {
        const run = await this.cli(pc, ['new', step.title], step, depth)
        const dir = fs.readdirSync(pc.notesDir).find((d) => readAnchor(pc.readFile(`${d}/note.md`))?.title === step.title)
        const sec = dir ? readAnchor(pc.readFile(`${dir}/note.md`))?.sections?.[0] : undefined
        if (!dir || !sec) return no(`command ${run.op.state} (exit ${run.exitCode})`)
        bind(dir, sec.id, sec.name, '')
        return true
      }
      if (!this.canSave(step.dev, false)) return no('device busy')
      const id = `${step.note}xxxxxxxx`.slice(0, 8)
      const dir = `${step.title.toLowerCase()}-${id}`
      const now = this.nowIso(step.dev)
      await this.write(step.dev, dir, {
        'note.md': dumpAnchor({ id, title: step.title, tags: [], created: now, updated: now, formatVersion: 2, sections: [{ id: 'n', name: 'Note', file: 'n.md', created: now, updated: now }] }),
        'n.md': step.content,
      }, [], step, depth)
      bind(dir, 'n', 'Note', step.content)
      return true
    }
    const a = this.anchorOf(step.dev, step.note)
    const note = this.notes.get(step.note)
    if (!a || !note) return no('the device does not hold that note')
    if (step.t === 'noteMeta') {
      const read = () => {
        const d = this.anchorOf(step.dev, step.note)?.data
        return step.field === 'title' ? d?.title : step.field === 'group' ? d?.group ?? '' : d?.[step.field] === true
      }
      if (read() === step.value) return no('nothing to change')
      const set = () => {
        const want = step.value
        const field = step.field
        this.intent(step.dev, step.note, null, null, field, (v) => {
          const d = v.anchor(step.note)
          return d !== null && (field === 'title' ? d.title : field === 'group' ? d.group ?? '' : d[field] === true) === want
        })
        ;(note.fields as Record<string, string | boolean>)[step.field] = step.value
      }
      if (step.via === 'cli' && pc) {
        const args = step.field === 'title' ? ['rename', a.dir, String(step.value)]
          : step.field === 'group' ? (step.value === '' ? ['move', a.dir, '--ungroup'] : ['move', a.dir, '--group', INITIAL_GROUPS[0].name])
            : [step.field === 'archived' ? 'archive' : 'favorite', a.dir]
        // Held after it wrote note.md on this disk: it comes before what runs meanwhile (C1-O2).
        let early = false
        const parked = (r: CliRun) => {
          if (!this.full || read() !== step.value || !r.proc.noteWrites.some((w) => w.rel === `${a.dir}/note.md`)) return
          early = true
          set()
        }
        const run = await this.cli(pc, args, step, depth, parked)
        if (early) return true
        if (!(run.op.state === 'done' && run.exitCode === 0) && read() !== step.value) return no(`command ${run.op.state} (exit ${run.exitCode})`)
        set()
        return true
      }
      if (!this.canSave(step.dev, false)) return no('device busy')
      await this.write(step.dev, a.dir, { 'note.md': this.stamped(a.text, step.dev, (d) => setField(d, step.field, step.value)) }, [], step, depth)
      set()
      return true
    }
    if (a.data.encryption) return no('encrypted')
    const held = [...this.secs.values()].filter((s) => s.note === step.note).map((s) => ({ s, text: this.read(step.dev, step.note, s.sec) }))
    const unseen = this.unseenUnder(step.dev, step.note, null)
    if (step.t === 'encrypt') {
      if (!this.canSave(step.dev, true)) return no('device busy')
      const sections = (a.data.sections ?? []).map((s) => ({ id: s.id, name: s.name, content: this.readRel(step.dev, `${a.dir}/${fileOf(s)}`) ?? '' }))
      const files = { 'note.md': encryptedAnchor(a.text, sections, this.nowIso(step.dev)) }
      const gone = [...sections.map((s) => `${s.id}.md`), ...(this.readRel(step.dev, `${a.dir}/agent.md`) !== null ? ['agent.md'] : [])]
      this.intent(step.dev, step.note, null, null, 'cipher', (v) => !!v.anchor(step.note)?.encryption).unseen = unseen
      // (Its reports go with the encryption only if the note ends encrypted: see `sealed` in checkStructure.)
      await this.write(step.dev, a.dir, files, gone, step, depth)
      return true
    }
    const gone = () => {
      for (const h of held) {
        this.excuse(h.text)
        this.excuseKeys(h.text)
      }
      this.excuse(cipherText(a.text))
      this.excuseKeys(cipherText(a.text))
      this.intent(step.dev, step.note, null, null, 'exist', (v) => v.anchor(step.note) === null).unseen = unseen
      note.alive = false
      for (const [token, r] of this.reports) if (r.note === step.note) this.reports.delete(token)
    }
    if (step.via === 'cli' && pc) {
      const mark = this.sim.remoteMark()
      const run = await this.cli(pc, ['delete', a.dir, '--yes'], step, depth)
      if (pc.readFile(`${a.dir}/note.md`) !== null && !(run.op.state === 'done' && run.exitCode === 0)) return no(`command ${run.op.state} (exit ${run.exitCode})`)
      gone()
      if (!(run.op.state === 'done' && run.exitCode === 0)) this.unsure.add(step.note)
      if (run.proc.logs.some((l) => /Deleted from /.test(l)) && !(await this.sim.versionsSince(`${a.dir}/note.md`, mark)).includes(null)) {
        this.violations.push({ inv: 'inv10', kind: 'false-synced', detail: `noteflow delete ${a.dir}: said deleted, its note.md is on the remote` })
      }
      return true
    }
    if (!this.canSave(step.dev, true)) return no('device busy')
    gone()
    if (step.dev === 'M') this.mobile?.removeNote(a.dir)
    else await this.finishOp(pc as Pc, await (pc as Pc).removeNote(a.dir, this.arm(step.net)), step, depth)
    return true
  }

  private async groupStep(step: Step & { t: 'group' }, depth: number): Promise<boolean> {
    const no = (why: string) => {
      this.skip(step, why, depth)
      return false
    }
    const pc = this.pc(step.dev)
    if (!pc) return no('no such device')
    const read = () => {
      try {
        return JSON.parse(pc.readFile('groups.json') ?? '[]') as Array<{ id: string; name: string; [k: string]: unknown }>
      } catch {
        return []
      }
    }
    const list = read()
    const g = this.groups.get(step.id)
    const here = g && list.find((x) => x.id === step.id || x.name === g.name)
    if (step.op === 'add' ? !!g : !here) return no('not applicable to what the device holds')
    if (step.via === 'cli') {
      const run = await this.cli(pc, step.op === 'del' ? ['group', 'delete', (here as { name: string }).name, '--yes'] : ['group', 'create', step.name], step, depth)
      if (!(run.op.state === 'done' && run.exitCode === 0)) return no(`command ${run.op.state} (exit ${run.exitCode})`)
    } else {
      if (!pc.appRunning) return no('app closed')
      const next = step.op === 'add' ? [...list, { id: step.id, name: step.name, color: '--accent', order: list.length }]
        : step.op === 'del' ? list.filter((x) => x !== here) : list.map((x) => (x === here ? { ...x, name: step.name } : x))
      pc.writeRoot('groups.json', JSON.stringify(next, null, 2))
    }
    this.groupsTouched = true
    const state = g ?? { name: step.name, alive: true, origins: new Map<string, Set<Dev>>() }
    state.origins.set(step.op, (state.origins.get(step.op) ?? new Set()).add(step.dev))
    if (step.op === 'del') state.alive = false
    else state.name = step.name
    this.groups.set(step.id, state)
    return true
  }

  private editLanded(pc: Pc, rel: string, e: Edit, intended: string): boolean {
    const now = pc.readFile(rel)
    if (now === null) return false
    if (e.k === 'sink' || e.k === 'resolve') return now === intended
    // (A move leaves the line as it was: only its place tells.)
    if (e.k === 'move') return lines(now).map(keyOf).join() === lines(intended).map(keyOf).join()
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
    if (this.full) {
      const canon = (text: string | null) => {
        try {
          return JSON.stringify(JSON.parse(text ?? '[]'))
        } catch {
          return text
        }
      }
      const there = canon(await this.sim.remoteRoot('groups.json'))
      for (const pc of this.pcs.values()) if (canon(pc.readFile('groups.json')) !== there) diff.push(`${pc.name}:groups.json`)
    }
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
    if (!stable) this.violations.push({ inv: 'inv2', kind: 'no-quiescence', detail: `still writing after ${MAX} rounds of automatic sync and ${MAX} with a manual pull + push${this.mobile?.pending() ? ` (phone: ${this.mobile.journalText()})` : ''}` })
    else if (diff.length > 0) this.violations.push({ inv: 'inv2', kind: diff.every((d) => d.endsWith(':groups.json')) ? 'diverged-groups' : 'diverged', detail: diff.join(', ') })
    else if (orphan) this.log.push('(converged only after a manual `noteflow pull` + `noteflow push`)')
    if (stable && diff.length === 0) {
      // (What a command that died left pending goes with the next command: that is not a write for nothing.
      // Nor finishing a claim the CLI could not confirm: its next pull does it, in any mode.)
      const cliLeft = (pc: Pc) => pc.journals().cli.filter((j) => this.full || j.startsWith('unconfirmedClaim:'))
      if ([...this.pcs.values()].some((pc) => cliLeft(pc).length > 0)) {
        const before = this.sim.remoteWrites()
        await this.round(true)
        // (What that round put up reaches the apps before the round that must write nothing.)
        if (this.sim.remoteWrites() > before) await settle(false)
      }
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
    if (stable) {
      // inv11: at rest (a whole round after the last change) nothing is waiting to go up. (A command's own leftovers
      // wait for the next command: the manual round above was one.)
      const left = [...this.pcs.values()].flatMap((pc) => {
        const j = pc.journals()
        return [...j.app.map((x) => `${pc.name}.app ${x}`), ...(diff.length === 0 ? j.cli.map((x) => `${pc.name}.cli ${x}`) : [])]
      })
      if (left.length) this.violations.push({ inv: 'inv11', kind: 'journal-pending', detail: left.join(', ') })
    }
    return orphan && stable && diff.length === 0
  }

  // ── Oracle and checks ───────────────────────────────────────────────────────

  private oracle(): Oracle {
    const items = new Map<string, Intent[]>()
    const scopes = new Map<string, Intent[]>() // everything said under a note or a section
    const add = (m: Map<string, Intent[]>, k: string, i: Intent) => m.set(k, [...(m.get(k) ?? []), i])
    for (const i of this.intents) {
      add(items, `${i.note}/${i.sec ?? ''}/${i.key ?? ''}`, i)
      add(scopes, i.note, i)
      if (i.sec !== null) add(scopes, `${i.note}/${i.sec}`, i)
    }
    const origins = (list: Intent[]) => new Set(list.map((i) => i.origin))
    const several = (list: Intent[], attr: Attr) => origins(list.filter((i) => i.attr === attr)).size > 1
    const badNotes = new Set<string>()
    const badSecs = new Set<string>()
    const badFields = new Set<string>()
    let sameItem = false
    const contested = new Set<string>()
    for (const list of items.values()) {
      if (origins(list).size < 2) continue
      const { note, sec, key } = list[0]
      const clash = [...new Set(list.map((i) => i.attr))].filter((attr) => several(list, attr))
      if (key !== null) {
        sameItem = true
        if (clash.length) contested.add(`${note}/${sec as Sec}/${key}`)
        if (list.some((i) => i.attr === 'exist') || clash.length) badSecs.add(`${note}/${sec as Sec}`)
      } else if (sec !== null) {
        if (clash.length) badSecs.add(`${note}/${sec}`)
      } else for (const attr of clash) if (attr !== 'pos') badFields.add(`${note}/${attr}`)
    }
    // A deletion (or an encryption) against what another origin did under it and its device did not show:
    // before it and not on its disk, or after it.
    this.intents.forEach((i, at) => {
      if (i.key !== null || (i.attr !== 'exist' && i.attr !== 'cipher')) return
      const under = scopes.get(i.sec === null ? i.note : `${i.note}/${i.sec}`) ?? []
      const others = under.filter((x) => {
        const n = this.intents.indexOf(x)
        return x.origin !== i.origin && (n > at || !i.unseen || i.unseen.includes(n))
      })
      if (i.attr === 'exist' && others.length) {
        if (i.sec === null) badNotes.add(i.note)
        else badSecs.add(`${i.note}/${i.sec}`)
      }
      if (i.attr === 'cipher' && others.some((x) => x.sec !== null || x.attr === 'cipher' || x.attr === 'exist' || x.attr === 'order' || x.attr === 'pos')) badNotes.add(i.note)
    })
    // A device that lost its bases merges what it had not uploaded without them: only where others were active too.
    for (const [n, { devs, since }] of this.lostNotes) if (this.intents.some((i, at) => at >= since && i.note === n && !devs.has(i.origin))) badNotes.add(n)
    for (const scope of this.unsure) (scope.includes('/') ? badSecs : badNotes).add(scope)
    for (const s of this.secs.values()) if (s.broken) badSecs.add(`${s.note}/${s.sec}`)
    const encrypted = new Set(this.intents.filter((i) => i.attr === 'cipher').map((i) => i.note))
    const compatible = badNotes.size + badSecs.size + badFields.size === 0
    const all = new Set(this.intents.map((i) => i.origin))
    const cause = !compatible ? 'true-conflict'
      : all.size <= 1 ? 'one-origin'
        : sameItem ? 'same-item-other-attribute'
          : this.intents.some((i) => i.attr === 'pos' && i.key !== null) ? 'other-items-with-move' : 'other-items'
    return {
      compatible, cause, encrypted,
      item: (note, sec, key) => contested.has(`${note}/${sec}/${key}`),
      note: (key) => !badNotes.has(key),
      sec: (note, sec) => (this.full ? !badNotes.has(note) && !badSecs.has(`${note}/${sec}`) : compatible),
      field: (note, attr) => !badNotes.has(note) && !badFields.has(`${note}/${attr}`),
    }
  }

  private push(inv: Violation['inv'], kind: string, detail: string): void {
    this.violations.push({ inv, kind, detail })
  }

  /** Folders no step of the scenario made. */
  private copies(remote: Map<string, string>): Set<string> {
    const known = new Set([...this.notes.values()].map((n) => n.dir))
    const out = new Set<string>()
    const collect = (files: Iterable<string>) => { for (const rel of files) if (!known.has(rel.split('/')[0])) out.add(rel.split('/')[0]) }
    collect(remote.keys())
    for (const pc of this.pcs.values()) collect(pc.diskFiles().keys())
    if (this.mobile) collect(this.mobile.files.keys())
    return out
  }

  private checkContent(remote: Map<string, string>, oracle: Oracle): void {
    const { compatible } = oracle
    const copies = this.copies(remote)
    const all = [...remote].map(([rel, text]) => (rel.endsWith('/note.md') ? `${text}\n${cipherText(text)}` : text)).join('\n')
    // (agent.md repeats the text of its tasks: it does not keep a lost line alive.)
    const notesText = [...remote].filter(([rel]) => !rel.endsWith('/agent.md')).map(([rel, text]) => (rel.endsWith('/note.md') ? cipherText(text) : text)).join('\n')
    const phone = this.sc.phone === 'old' ? 'phone-old' : 'phone-new'

    // inv1: every word a user typed is somewhere (unless it was deleted on purpose by who had it in front).
    const deleted = new Set(this.intents.filter((i) => i.attr === 'exist' && i.key !== null).map((i) => `${i.note}/${i.sec as Sec}/${i.key as string}`))
    const gone = (w: string, at: { note: string; sec: Sec; key: string }) => (this.full ? this.excused.has(w) : deleted.has(`${at.note}/${at.sec}/${at.key}`))
    const lost = [...this.words].filter(([word, at]) => !gone(word, at) && !new RegExp(`\\b${word}\\b`).test(this.full ? notesText : all)).map(([w, at]) => `${w} (on ${at.key})`)
    if (lost.length) this.push('inv1', 'lost-text', lost.join(', '))
    // Full: every line nobody deleted on purpose is somewhere — in its place, in a ⚠️ block, in a copy — whatever the oracle can tell.
    if (this.full) {
      const missing = [...this.expectedKeys].filter((k) => !this.excusedKeys.has(k) && !(k.startsWith('📅') ? notesText.includes(k) : new RegExp(`\\b${k}\\b`).test(notesText)))
      if (missing.length) this.push('inv1', 'lost-line', `anywhere: ${missing.join(', ')}`)
    }

    let markers = 0
    for (const note of this.notes.values()) {
      const outsideIds: string[] = []
      const cipher = note.dir ? cipherText(remote.get(`${note.dir}/note.md`) ?? '') : ''
      for (const s of this.secs.values()) {
        if (s.note !== note.key || !note.dir || !s.id) continue
        const name = this.full ? `${s.note}/${s.sec}` : s.sec
        const text = remote.get(`${note.dir}/${s.id}.md`) ?? ''
        const scan = scanBlocks(text)
        const blocks = scan.blocks + scan.malformed.length + (scan.blocks === 0 && scan.malformed.length === 0 && hasMarkers(text) ? 1 : 0)
        const had = scanBlocks(s.ideal).blocks
        markers += Math.max(0, blocks - had)
        if (scan.malformed.length) this.push('inv6', 'malformed-block', `${name}: ${scan.malformed.join('; ')}`)
        // inv4: outside conflict blocks no key and no agent id twice; inside, not twice in one half.
        const dup = (ls: string[]) => {
          const seen = new Map<string, number>()
          for (const k of keysIn(ls.join('\n'))) seen.set(k, (seen.get(k) ?? 0) + 1)
          return [...seen].filter(([, n]) => n > 1).map(([k]) => k)
        }
        const dups = [...dup(scan.outside), ...scan.halves.flatMap(([a, b]) => [...dup(a), ...dup(b)])]
        // Two texts of one line two devices really wrote differently, both kept without marks: what the merge
        // does when it cannot tell (an item with no id, also moved). Counted apart, not a failure.
        const versions = (k: string) => scan.outside.filter((l) => keyOf(l) === k).map((l) => l.trim())
        // Only for an item two origins really wrote (the same attribute): anything else twice is a duplicate.
        const unmarked = this.full ? dups.filter((k) => oracle.item(s.note, s.sec, k) && versions(k).length > 1 && new Set(versions(k)).size === versions(k).length && !versions(k).some((l) => markerOf(l))) : []
        if (unmarked.length) this.soft.push(`${name}: ${unmarked.join(', ')}`)
        const bad = dups.filter((k) => !unmarked.includes(k))
        if (bad.length) this.push('inv4', 'duplicated-line', `${name}: ${bad.join(', ')}`)
        outsideIds.push(...agentIdsIn(scan.outside.join('\n')))
        // A line both outside a block and inside it is a duplicate too.
        const inBlocks = new Set(scan.halves.flatMap(([a, b]) => keysIn([...a, ...b].join('\n'))))
        const both = keysIn(scan.outside.join('\n')).filter((k) => inBlocks.has(k))
        if (both.length) this.push('inv4', 'duplicated-line', `${name}: ${both.join(', ')} outside and inside a block`)
        if (this.full) {
          // A block wraps only what was really written twice: an item no two origins wrote, the same in both halves, is a neighbour it swallowed.
          // (Not a row of a table: a table is wrapped whole, as no marker may go inside one.)
          const swallowed = scan.halves.flatMap(([a, b]) => keysIn(a.join('\n')).filter((k) => !oracle.item(s.note, s.sec, k) && !isRow(a.find((l) => keyOf(l) === k) ?? '') && a.find((l) => keyOf(l) === k)?.trim() === b.find((l) => keyOf(l) === k)?.trim()))
          if (swallowed.length) this.push('falseConflict', `block-swallows-item-${this.markersBy(text, phone).replace('markers-by-', '')}`, `${name}: ${[...new Set(swallowed)].join(', ')}`)
          // (Inside a ⚠️ block, a table both sides changed is whole twice.)
          if (text.trim() !== '' && (scan.blocks === 0 || oracle.sec(s.note, s.sec))) this.checkTable(name, s.ideal, scan.outside)
          if (oracle.sec(s.note, s.sec) && note.alive && s.alive && !oracle.encrypted.has(s.note)) {
            if (blocks > had) this.push('falseConflict', this.markersBy(text, phone), `${name}: ${blocks - had} block(s)`)
            else if (blocks < had) this.push('content', 'lost-block', name)
          }
        }
      }
      if (this.full && !cipher) {
        const agentIds = outsideIds.filter((id, i) => outsideIds.indexOf(id) !== i)
        if (agentIds.length) this.push('inv4', 'duplicated-task-id', `${note.key}: ${[...new Set(agentIds)].join(', ')}`)
      } else if (!this.full) {
        const idDups = outsideIds.filter((id, i) => outsideIds.indexOf(id) !== i)
        if (idDups.length) this.push('inv4', 'duplicated-task-id', [...new Set(idDups)].join(', '))
      }
    }

    if (this.full) this.checkStructure(remote, oracle, all)
    if (!this.full && compatible) {
      if (markers > 0) this.push('falseConflict', this.markersBy(all, phone), `${markers} block(s)`)
    }
    const clean = [...copies].filter((c) => compatible || [...this.notes.values()].some((n) => n.dir && c.startsWith(n.dir.replace(/-[a-z0-9]{8}$/, '')) && this.noteClean(n.key, oracle)))
    if (clean.length > 0 && (this.full || compatible)) this.push('falseConflict', this.mobile && this.mobile.conflictCopies > 0 ? `copy-by-${phone}` : 'copy', clean.join(', '))

    // A line whose task state cannot be told (see taskStep): its marker is left out of the comparison until an intent made
    // after that writes its state again — the box and the text are compared as always.
    const unsure = (s: SecState, key: string) => {
      const at = s.brokenKeys?.get(key)
      return at !== undefined && !this.intents.slice(at).some((i) => i.note === s.note && i.sec === s.sec && i.key === key && i.attr === 'agent')
    }
    for (const s of this.secs.values()) {
      const note = this.notes.get(s.note) as NoteState
      if (!oracle.sec(s.note, s.sec) || !note.alive || !s.alive || !note.dir || !s.id || oracle.encrypted.has(s.note)) continue
      const name = this.full ? `${s.note}/${s.sec}` : s.sec
      const want = lines(s.ideal).filter((l) => keyOf(l))
      const have = lines(remote.get(`${note.dir}/${s.id}.md`) ?? '').filter((l) => keyOf(l))
      const wantBy = new Map(want.map((l) => [keyOf(l) as string, l]))
      const count = new Map<string, number>()
      for (const l of have) count.set(keyOf(l) as string, (count.get(keyOf(l) as string) ?? 0) + 1)
      let clean = true
      for (const [key, line] of wantBy) {
        const n = count.get(key) ?? 0
        if (n === 0) this.push('inv1', 'lost-line', `${name}: ${key}`)
        else if (n > 1) continue // reported by inv4
        else if (unsure(s, key) && bare(have.find((l) => keyOf(l) === key) as string) === bare(line)) continue
        else if (have.find((l) => keyOf(l) === key) !== line) this.push('content', 'lost-change', `${name}: expected "${line}", got "${have.find((l) => keyOf(l) === key)}"`)
        else continue
        clean = false
      }
      for (const key of count.keys()) {
        if (!wantBy.has(key)) {
          this.push('inv5', 'resurrected', `${name}: ${key}`)
          clean = false
        }
      }
      const structural = new Set(this.intents.filter((i) => i.note === s.note && i.sec === s.sec && (i.attr === 'pos' || i.attr === 'new' || i.attr === 'block' || (this.full && i.attr === 'exist'))).map((i) => i.origin))
      const twice = [...wantBy.keys()].filter((k) => lines(s.ideal).filter((l) => keyOf(l) === k).length > 1)
      if (clean && structural.size <= 1 && [...count].every(([k, n]) => n === 1 || twice.includes(k)) && have.join('\n') !== want.join('\n')) {
        this.push('content', 'order', `${name}: expected ${want.map(keyOf).join(' ')}, got ${have.map(keyOf).join(' ')}`)
      }
    }
    for (const s of this.secs.values()) {
      const note = this.notes.get(s.note) as NoteState
      const origins = new Set(this.intents.filter((i) => i.attr === 'name' && i.note === s.note && i.sec === s.sec).map((i) => i.origin))
      if (origins.size !== 1 || !note.alive || !s.alive || !oracle.sec(s.note, s.sec) || oracle.encrypted.has(s.note)) continue
      const got = readAnchor(remote.get(`${note.dir}/note.md`))?.sections?.find((x) => x.id === s.id)?.name
      if (got !== s.name) this.push('content', 'lost-rename', `${s.sec}: expected "${s.name}", got "${got}"`)
    }
  }

  private markersBy(text: string, phone: string): string {
    const who = /version from ([^:\n]*):/.exec(text)?.[1] ?? ''
    return `markers-by-${/CLI/.test(who) ? 'cli' : /Phone/.test(who) ? phone : 'app'}`
  }

  private noteClean(key: string, oracle: Oracle): boolean {
    return oracle.note(key) && !oracle.encrypted.has(key) && [...this.secs.values()].every((s) => s.note !== key || oracle.sec(s.note, s.sec))
  }

  /** A table in the section is still one: one separator, every row right under it. */
  private checkTable(name: string, ideal: string, outside: string[]): void {
    const isSep = (l: string) => /^\|[ :|-]+\|$/.test(l)
    if (!lines(ideal).some(isSep)) return
    const seps = outside.map((l, i) => (isSep(l) ? i : -1)).filter((i) => i >= 0)
    const bad = seps.length !== 1 || !isRow(outside[seps[0] - 1] ?? '')
    const rows = outside.map((l, i) => (isRow(l) && keyOf(l) ? i : -1)).filter((i) => i >= 0)
    const from = seps[0] + 1
    if (bad || rows.some((r, i) => r !== from + i)) this.push('inv6', 'broken-table', `${name}: ${JSON.stringify(outside)}`)
  }

  /** Full scenarios: what exists — notes, sections, their fields, the reports of the agents. */
  private checkStructure(remote: Map<string, string>, oracle: Oracle, all: string): void {
    // Whatever the oracle can tell: a note and a section nobody deleted are still somewhere (theirs, or a copy).
    const anchors = [...remote].filter(([rel]) => rel.endsWith('/note.md')).map(([rel, text]) => ({ dir: rel.split('/')[0], data: readAnchor(text), cipher: cipherText(text) }))
    for (const n of this.notes.values()) {
      if (!n.dir || !n.alive) continue
      const titles = [n.fields.title, initialNotes(this.sc).find((x) => x.key === n.key)?.title].filter(Boolean) as string[]
      const there = anchors.find((a) => a.dir === n.dir) ?? anchors.find((a) => a.dir !== n.dir && titles.some((t) => String(a.data?.title ?? '').startsWith(t)))
      if (!there) {
        this.push('inv1', 'lost-note', `${n.key} (anywhere)`)
        continue
      }
      for (const s of this.secs.values()) {
        if (s.note !== n.key || !s.alive || !s.id) continue
        const held = anchors.some((a) => a.cipher.includes(`"id":"${s.id}"`) || (a.data?.sections ?? []).some((x) => (a.dir === n.dir ? x.id === s.id : x.id === s.id || x.name === s.name) && remote.has(`${a.dir}/${fileOf(x)}`)))
        if (!held) this.push('inv1', 'lost-section', `${n.key}/${s.sec} (${s.name}, anywhere)`)
      }
    }
    // A task a `task start` claimed that is running / waiting has the block of a start: who, where, since when.
    for (const [key, ids] of this.started) {
      const n = this.notes.get(key)
      if (!n?.dir || !n.alive) continue
      const agent = remote.get(`${n.dir}/agent.md`) ?? ''
      const text = [...remote].filter(([rel]) => rel.startsWith(`${n.dir}/`) && !rel.endsWith('/agent.md') && !rel.endsWith('/note.md')).map(([, t]) => t).join('\n')
      for (const id of ids) {
        const state = new RegExp(`\u{1F916}${id}:(\\w+)`, 'u').exec(text)?.[1]
        if (state !== 'running' && state !== 'waiting') continue
        const block = new RegExp(`<!-- task:${id} -->\\n([\\s\\S]*?)\\n---`).exec(agent)?.[1] ?? ''
        if (!/^startedAt: /m.test(block) || !/^machine: /m.test(block) || !new RegExp(`^state: ${state}$`, 'm').test(block)) {
          this.push('inv9', 'agent-block-mismatch', `${key} ${id}: line ${state}, block ${JSON.stringify(block.split('\n').filter((l) => /^(state|startedAt|machine):/.test(l)))}`)
        }
      }
    }
    // A task left running / waiting by a `task start` that ended with an error — the last start of
    // it, nothing that let it go after it —: its block is that start's (its machine, a startedAt
    // while it ran) or nobody's (no startedAt, no machine: what a half undoing leaves). No agent
    // was set to work on it, and nobody else can start it while it looks taken.
    for (const f of this.failedStarts) {
      const n = this.notes.get(f.note)
      if (!n?.dir || !n.alive) continue
      if (this.claims.some((c) => c.note === f.note && c.id === f.id && c.t1 > f.t1) || this.failedStarts.some((g) => g !== f && g.note === f.note && g.id === f.id && g.t1 > f.t1)) continue
      if (this.releases.some((r) => lets(r, f.note, f.sec, f.key) && r.t >= (f.landed ?? f.t1))) continue
      const text = [...remote].filter(([rel]) => rel.startsWith(`${n.dir}/`) && !rel.endsWith('/agent.md') && !rel.endsWith('/note.md')).map(([, t]) => t).join('\n')
      const state = new RegExp(`\u{1F916}${f.id}:(\\w+)`, 'u').exec(text)?.[1]
      if (state !== 'running' && state !== 'waiting') continue
      const block = new RegExp(`<!-- task:${f.id} -->\\n([\\s\\S]*?)\\n---`).exec(remote.get(`${n.dir}/agent.md`) ?? '')?.[1] ?? ''
      const startedAt = /^startedAt: (.+)$/m.exec(block)?.[1] ?? ''
      const machine = /^machine: (.+)$/m.exec(block)?.[1]
      if ((machine === `sim-${f.dev}` && startedAt >= f.from && startedAt <= f.to) || (!startedAt && machine === undefined)) {
        this.push('inv10', 'claim-left-running', `${f.note} ${f.id}: ${state} as the claim of a \`task start\` on ${f.dev} that ended with an error (startedAt ${startedAt})`)
      }
    }
    // The last `task start` of a task that set its agent to work: the task is still taken (running,
    // waiting) at the end, unless something let it go after it (closed, put back, deleted …) —
    // an agent told to work on a task nobody holds any more.
    const lastClaim = new Map<string, { note: string; sec: Sec; id: string; dev: Dev; t1: number; key?: string; landed?: number }>()
    for (const c of this.claims) if ((lastClaim.get(`${c.note}/${c.id}`)?.t1 ?? -1) <= c.t1) lastClaim.set(`${c.note}/${c.id}`, c)
    for (const c of lastClaim.values()) {
      const n = this.notes.get(c.note)
      if (!n?.dir || !n.alive || !oracle.note(c.note)) continue
      if (this.releases.some((r) => lets(r, c.note, c.sec, c.key ?? null) && r.t >= (c.landed ?? c.t1))) continue
      const text = [...remote].filter(([rel]) => rel.startsWith(`${n.dir}/`) && !rel.endsWith('/agent.md') && !rel.endsWith('/note.md')).map(([, t]) => t).join('\n')
      const state = new RegExp(`\u{1F916}${c.id}:(\\w+)`, 'u').exec(text)?.[1]
      if (state !== undefined && state !== 'running' && state !== 'waiting') this.push('inv10', 'claim-undone', `${c.note} ${c.id}: started on ${c.dev} (its agent told to work), ${state} at the end with nothing that let it go`)
    }
    // A task whose state a `task` command set last (no app, no other edit of its line after it): its
    // block says the state its line says. (The app's own changes of a state are left out: the model
    // of the app does not write agent.md.)
    for (const { note, id } of this.cliLast.values()) {
      const n = this.notes.get(note)
      if (!n?.dir || !n.alive || !oracle.note(note)) continue
      const agent = remote.get(`${n.dir}/agent.md`)
      const text = [...remote].filter(([rel]) => rel.startsWith(`${n.dir}/`) && !rel.endsWith('/agent.md') && !rel.endsWith('/note.md')).map(([, t]) => t).join('\n')
      const line = new RegExp(`\u{1F916}${id}:(\\w+)`, 'u').exec(text)?.[1]
      const block = agent === undefined ? undefined : new RegExp(`<!-- task:${id} -->\\n(?:[^\\n]*\\n)*?state: (\\w+)`).exec(agent)?.[1]
      if (line !== undefined && block !== undefined && line !== block) this.push('inv9', 'agent-block-mismatch', `${note} ${id}: line ${line}, block ${block} (a task command was the last to set it)`)
    }
    for (const n of this.notes.values()) {
      if (!n.dir) continue
      const text = remote.get(`${n.dir}/note.md`)
      const files = [...remote.keys()].filter((rel) => rel.startsWith(`${n.dir as string}/`))
      if (!oracle.note(n.key)) continue
      if (!n.alive) {
        if (files.length) this.push('inv5', 'note-resurrected', files.join(', '))
        continue
      }
      const data = readAnchor(text)
      if (!data) {
        this.push('inv1', 'lost-note', n.key)
        continue
      }
      for (const field of ['title', 'archived', 'favorited', 'group'] as const) {
        const origins = new Set(this.intents.filter((i) => i.note === n.key && i.sec === null && i.attr === field).map((i) => i.origin))
        if (origins.size !== 1 || !oracle.field(n.key, field)) continue
        const got = field === 'title' ? data.title : field === 'group' ? data.group ?? '' : data[field] === true
        if (got !== n.fields[field]) this.push('content', `lost-note-${field}`, `${n.key}: expected ${JSON.stringify(n.fields[field])}, got ${JSON.stringify(got)}`)
      }
      if (oracle.encrypted.has(n.key)) {
        if (!data.encryption) this.push('content', 'lost-encryption', n.key)
        continue
      }
      const ids = (data.sections ?? []).map((s) => s.id)
      for (const s of this.secs.values()) {
        if (s.note !== n.key || !oracle.sec(s.note, s.sec)) continue
        const listed = ids.includes(s.id as string)
        if (s.alive && (!listed || !remote.has(`${n.dir}/${s.id}.md`))) this.push('inv1', 'lost-section', `${n.key}/${s.sec} (${s.name})`)
        if (!s.alive && (listed || remote.has(`${n.dir}/${s.id}.md`))) this.push('inv5', 'section-resurrected', `${n.key}/${s.sec} (${s.name})`)
      }
      const movers = new Set(this.intents.filter((i) => i.note === n.key && ((i.sec === null && i.attr === 'order') || (i.key === null && i.sec !== null && i.attr !== 'name'))).map((i) => i.origin))
      if (movers.size === 1 && oracle.field(n.key, 'order')) {
        const want = n.order.map((sec) => this.secOf(n.key, sec)?.id)
        if (want.length === ids.length && want.every((id) => ids.includes(id as string)) && want.join() !== ids.join()) this.push('content', 'section-order', `${n.key}: expected ${want.join(' ')}, got ${ids.join(' ')}`)
      }
    }
    // (A note that ends encrypted has no agent.md: its reports and questions go with the encryption, on purpose. One
    // whose encryption lost — the note plain at the end, the encrypted one a copy — keeps them: C1-O3, C3-R3.)
    const sealed = (key: string) => {
      const dir = this.notes.get(key)?.dir
      return !!dir && !!readAnchor(remote.get(`${dir}/note.md`))?.encryption
    }
    const lost = [...this.reports].filter(([token, r]) => {
      const s = this.secOf(r.note, r.sec) as SecState
      // (Like a typed word: somewhere, whatever the oracle can tell of the section — unless its line was deleted by
      // whoever had it in front. Where the oracle can tell, the ideal must still have the task.)
      const kept = oracle.sec(r.note, r.sec) ? lines(s.ideal).some((l) => keyOf(l) === r.key) : !this.excusedKeys.has(r.key)
      return kept && !sealed(r.note) && this.notes.get(r.note)?.alive && s.alive && !new RegExp(`\\b${token}\\b`).test(all)
    })
    if (lost.length) this.push('inv1', 'lost-report', lost.map(([t, r]) => `${t} (${r.note}/${r.sec} ${r.key})`).join(', '))
    // The question of an ask nothing answered or dropped afterwards is in the block of its task.
    const unasked = [...this.questions.values()].filter((q) => {
      const s = this.secOf(q.note, q.sec) as SecState
      const n = this.notes.get(q.note)
      if (!oracle.sec(q.note, q.sec) || sealed(q.note) || !n?.alive || !n.dir || !s.alive || !lines(s.ideal).some((l) => keyOf(l) === q.key)) return false
      const agent = remote.get(`${n.dir}/agent.md`) ?? ''
      const from = agent.indexOf(`<!-- task:${q.id} -->`)
      const block = from < 0 ? '' : agent.slice(from, agent.indexOf(`<!-- /task:${q.id} -->`, from))
      return !/^question: una duda$/m.test(block)
    })
    if (unasked.length) this.push('inv1', 'lost-question', unasked.map((q) => `${q.note}/${q.sec} ${q.key} (${q.id})`).join(', '))
  }

  /** inv9: note.md and the files next to it say the same. */
  private checkFolders(remote: Map<string, string>): void {
    for (const dir of new Set([...remote.keys()].map((rel) => rel.split('/')[0]))) {
      const files = [...remote.keys()].filter((rel) => rel.startsWith(`${dir}/`)).map((rel) => rel.slice(dir.length + 1))
      const anchor = remote.get(`${dir}/note.md`)
      if (anchor === undefined) {
        this.push('inv9', 'files-without-note', `${dir}: ${files.join(', ')}`)
        continue
      }
      const listed = listedFiles(anchor)
      const sections = files.filter((f) => f !== 'note.md' && f !== 'agent.md')
      // A section in clear next to an encrypted note.md is never right, whatever the oracle can tell of the note
      // (a true conflict — an edit crossing the encryption — included): listed nowhere, and readable on the remote.
      // Nor in a copy.
      if (listed === null) {
        if (sections.length) this.push('inv9', 'plain-beside-encrypted', `${dir}: ${sections.join(', ')}`)
        continue
      }
      const missing = listed.filter((f) => !files.includes(f))
      const unlisted = sections.filter((f) => !listed.includes(f))
      if (missing.length) this.push('inv9', 'listed-without-file', `${dir}: ${missing.join(', ')}`)
      if (unlisted.length) this.push('inv9', 'file-unlisted', `${dir}: ${unlisted.join(', ')}`)
    }
  }

  private async checkGroups(): Promise<void> {
    if (!this.full || !this.groupsTouched) return
    let names: string[] = []
    try {
      names = (JSON.parse((await this.sim.remoteRoot('groups.json')) ?? '[]') as Array<{ name: string }>).map((g) => g.name)
    } catch {
      this.push('inv1', 'groups-unreadable', 'groups.json')
      return
    }
    for (const [id, g] of this.groups) {
      const who = new Set([...g.origins.values()].flatMap((s) => [...s]))
      const origins = (op: string) => g.origins.get(op)?.size ?? 0
      if (origins('rename') > 1 || (!g.alive && who.size > 1)) continue
      if (this.stateLost && !g.alive) continue
      if (g.alive && !names.includes(g.name)) this.push('inv1', 'lost-group', `${id} "${g.name}" (there: ${names.join(', ')})`)
      if (!g.alive && names.includes(g.name)) this.push('inv5', 'group-resurrected', `${id} "${g.name}"`)
    }
  }

  /** The remote by names: note title, then each section in order. */
  private textOf(remote: Map<string, string>): string {
    const out: string[] = []
    for (const n of [...this.notes.values()].sort((a, b) => (a.key < b.key ? -1 : 1))) {
      const data = readAnchor(n.dir ? remote.get(`${n.dir}/note.md`) : null)
      if (!data) continue
      out.push(`# ${n.key} ${JSON.stringify([data.title, data.archived ?? false, data.favorited ?? false, data.group ?? ''])}`)
      for (const s of data.sections ?? []) out.push(`## ${s.name}`, normalizeMarkers(remote.get(`${n.dir}/${fileOf(s)}`) ?? '(no file)'))
    }
    // Ids of tasks handed over by the CLI are its own on each run.
    return out.join('\n').replace(/\u{1F916}[a-z0-9]{5}:/gu, '\u{1F916}:')
  }

  private report(compatible: boolean, cause: string, remote: Map<string, string>): string {
    const { sc } = this
    const out: string[] = []
    out.push(`backend ${sc.backend} · seed ${sc.seed} · devices ${sc.devices.join(',')}${sc.devices.includes('M') ? ` · phone ${sc.phone ?? 'new'}` : ''}${this.full ? ' · full' : ''}`)
    out.push(`oracle: ${compatible ? 'all operations compatible' : 'true conflict possible'} (${cause})`)
    out.push('VIOLATIONS:', ...(this.violations.length ? this.violations.map((v) => `  ${v.inv} ${v.kind}: ${v.detail}`) : ['  none']))
    out.push('STEPS (as executed):', ...this.log.map((l) => `  ${l}`))
    for (const n of initialNotes(sc)) for (const s of n.sections) out.push(`START ${n.key}/${s.id}:`, indent(s.content))
    for (const s of this.secs.values()) {
      const note = this.notes.get(s.note) as NoteState
      const got = remote.get(`${note.dir}/${s.id}.md`)
      const want = note.alive && s.alive ? s.ideal : undefined
      if (this.full && got === want) continue
      if (!this.full && s.sec === 's2' && got === want) continue
      out.push(`FINAL ${s.note}/${s.sec} (remote):`, got === undefined ? '    (none)' : indent(got), `EXPECTED ${s.note}/${s.sec} (every operation applied):`, want === undefined ? '    (none)' : indent(want))
    }
    if (this.full) for (const [rel, text] of remote) if (rel.endsWith('/note.md') || (rel.endsWith('/agent.md') && this.violations.some((v) => v.kind === 'lost-report'))) out.push(`REMOTE ${rel}:`, indent(text))
    const copies = this.copies(remote)
    if (copies.size) out.push(`OTHER NOTES: ${[...copies].join(', ')}`)
    return out.join('\n')
  }

  /** For a failing fixed case: what the CLI printed and what went over the wire. */
  debug(): string {
    return [...[...this.pcs.values()].flatMap((pc) => [...pc.cliLogs, ...pc.appProc.logs.slice(-40).map((l) => `${pc.name}.app: ${l.trimEnd()}`)]), ...this.sim.world.trace, ...this.sim.world.diskLog.filter((l) => l.includes('noteflow-notes/')).slice(-120).map((l) => `disk ${l}`), ...this.diffDetail.slice(-6)].join('\n')
  }
}

interface Oracle {
  compatible: boolean
  cause: string
  /** Notes somebody encrypted. */
  encrypted: Set<string>
  /** Did two origins write the same attribute of this item? */
  item(note: string, sec: Sec, key: string): boolean
  /** Can the final state of this be told? */
  note(key: string): boolean
  sec(note: string, sec: Sec): boolean
  field(note: string, attr: Attr): boolean
}

/** Is the change `before` → `after` of a note file in `remote`? null = yes, else what is missing. */
function notThere(rel: string, before: string | null, after: string | null, remote: string | null, said = true): string | null {
  if (remote === after) return null
  const name = path.posix.basename(rel)
  // (agent.md also carries bookkeeping of other tasks, which need not go up: only what an agent said counts.)
  if (name !== 'agent.md') {
    if (after === null) return remote === null ? null : `${rel} is still there`
    if (remote === null) return `${rel} is not on the remote`
  }
  if (name === 'note.md') {
    const [b, a, r] = [readAnchor(before), readAnchor(after), readAnchor(remote)]
    if (!a || !r) return null
    for (const k of ['title', 'archived', 'favorited', 'group'] as const) if (a[k] !== b?.[k] && r[k] !== a[k]) return `${k}: ${JSON.stringify(a[k])}`
    const by = (d: AnchorData | null) => new Map((d?.sections ?? []).map((s) => [s.id, s.name]))
    for (const [id, nm] of by(a)) if (by(b).get(id) !== nm && by(r).get(id) !== nm) return `section ${id} "${nm}"`
    return null
  }
  const left = lines(before ?? '')
  const added = lines(after ?? '').filter((l) => {
    const i = left.indexOf(l)
    if (i >= 0) left.splice(i, 1)
    return i < 0 && l.trim() !== ''
  })
  const there = lines(remote ?? '')
  if (name === 'agent.md') {
    const tokens = added.filter((l) => !/^\w+:/.test(l)).flatMap((l) => l.match(/\br\d+\b/g) ?? [])
    const missing = tokens.filter((t) => !new RegExp(`\\b${t}\\b`).test(remote ?? ''))
    // …and what an agent asked or why it gave up (`question`, `failReason`): what it said, not bookkeeping.
    const lost = said ? added.filter((l) => /^(question|failReason): \S/.test(l) && !there.includes(l)) : []
    return missing.length ? `report ${missing.join(', ')}` : lost.length ? lost.join(' / ') : null
  }
  const words = (l: string): string[] => l.match(WORD_ALL_RE) ?? []
  const box = (l: string) => /^\s*[-*+] \[[xX]\]/.test(l)
  for (const l of added) {
    if (there.includes(l) || /^> ⚠️/.test(l)) continue
    const key = keyOf(l)
    const same = key ? there.filter((x) => keyOf(x) === key) : []
    if (!key || same.length === 0) return `line "${l}"`
    // (Of two versions of the line — a ⚠️ block on this disk —, the one it changed.)
    const bare = (x: string) => x.replace(/[ \t]\u{1F916}[a-z0-9]{5}:\S+/gu, '').trimEnd()
    const twins = lines(before ?? '').filter((x) => keyOf(x) === key)
    const was = twins.find((x) => bare(x) === bare(l)) ?? twins[0]
    if (was === undefined) continue
    const typed = words(l).filter((w) => !words(was).includes(w))
    // The task of another version of this line written here (a ⚠️ block: the two versions of a merge).
    const other = lines(after ?? '').filter((y) => y !== l && keyOf(y) === key).map(markerOf).find((m) => !!m)
    const ok = same.some((x) => typed.every((w) => words(x).includes(w)) && (box(l) === box(was) || box(x) === box(l)) &&
      // (A marker it put there may have moved on since: a later command of the task.)
      ((markerOf(l)?.state ?? '') === (markerOf(was)?.state ?? '') || markerOf(x)?.state === markerOf(l)?.state || (!!markerOf(l) && markerOf(x)?.id === markerOf(l)?.id && markerOf(was)?.id !== markerOf(l)?.id) ||
        // (Its marker taken off one of two versions of the line, the task staying on the other: one id, one line. The
        // remote, which has one version of the line, holds the task on it.)
        (!markerOf(l) && !!other && markerOf(x)?.id === other.id && markerOf(x)?.state === other.state)))
    if (!ok) return `line "${l}" (there: "${same.join('" / "')}")`
  }
  return null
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
    case 'resolve': return 'settle the ⚠️ block (its first version stays)'
    default: return `${e.k} ${e.key}`
  }
}

const who = (s: { dev: Dev; via?: string }) => `${s.dev}.${s.dev === 'M' ? 'phone' : s.via === 'cli' ? 'cli' : 'app'}`

export function formatStep(step: Step, withDuring = true): string {
  const dt = step.t === 'fire' ? 6000 : step.dt ?? 2000
  const time = `+${dt >= 60_000 ? `${Math.round(dt / 60_000)}min` : `${dt / 1000}s`}`
  const at = (note: string | undefined, sec: Sec) => (note === undefined ? sec : `${note}/${sec}`)
  let what: string
  switch (step.t) {
    case 'edit': what = `${who(step)} ${at(step.note, step.sec)}: ${formatEdit(step.e)}`; break
    case 'task': what = `${step.dev}.cli noteflow task ${step.cmd} ${step.id}${step.token ? ` "${step.token}"` : ''}`; break
    case 'queue': what = `${who(step)} ${at(step.note, step.sec)}: hand ${step.key} to an agent${step.via === 'cli' ? ' (task queue --match)' : ` (${step.id})`}`; break
    case 'cli': what = `${step.dev}.cli noteflow ${step.cmd}${step.note ? ` ${step.note}` : ''}`; break
    case 'rename': what = `${who(step)} rename section ${at(step.note, step.sec)} → "${step.name}"`; break
    case 'secAdd': what = `${who(step)} new section ${at(step.note, step.sec)} "${step.name}"`; break
    case 'secDel': what = `${who(step)} delete section ${at(step.note, step.sec)}`; break
    case 'secOrder': what = `${who(step)} section ${at(step.note, step.sec)} goes ${step.to}`; break
    case 'noteAdd': what = `${who(step)} new note ${step.note} "${step.title}"`; break
    case 'noteDel': what = `${who(step)} delete note ${step.note}`; break
    case 'noteMeta': what = `${who(step)} note ${step.note}: ${step.field} = ${JSON.stringify(step.value)}`; break
    case 'encrypt': what = `${who(step)} encrypt note ${step.note}`; break
    case 'group': what = `${who(step)} group ${step.op} ${step.id} "${step.name}"`; break
    case 'sync': what = `${step.dev} sync cycle`; break
    case 'fire': what = `${step.dev} debounced pushes go out`; break
    case 'restart': what = `${step.dev} app restarts`; break
    case 'lose': what = `${step.dev}.${step.who} loses its sync state`; break
    case 'skew': what = `${step.dev} clock off by ${step.ms / 1000}s`; break
  }
  const net = step.net
  const flags: string[] = []
  if (net?.hold) flags.push(`request ${net.hold} held`)
  const faults = Object.entries(net?.faults ?? {})
  if (faults.length > 9 && faults.every(([, d]) => d === 'cut')) flags.push('offline')
  else for (const [n, d] of faults) flags.push(`request ${n}: ${d}`)
  if (net?.kill) flags.push(`killed before disk write ${net.kill}`)
  let out = `${time} ${what}${flags.length ? `  [${flags.join('; ')}]` : ''}`
  if (withDuring && net?.during?.length) out += ` {meanwhile: ${net.during.map((s) => formatStep(s)).join(' ; ')}}`
  else if (net?.during?.length) out += '  — meanwhile:'
  return out
}

export function formatScenario(sc: Scenario): string {
  return [`backend ${sc.backend}, seed ${sc.seed}, devices ${sc.devices.join(',')}${sc.devices.includes('M') ? `, phone ${sc.phone ?? 'new'}` : ''}${sc.notes ? ', full' : ''}`, ...sc.steps.map((s) => `  ${formatStep(s)}`)].join('\n')
}
