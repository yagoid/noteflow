// The "world" of a sync scenario: one OS process simulating several devices.
//
// Every engine under test (the app's electron/githubSync.ts + cloudSync.ts, the
// CLI's cli/noteflow.js) is the REAL code; what is simulated is everything
// around it, and all of it is owned by this object:
//   - processes ("procs"): one per app run and one per CLI command, each with
//     its own environment (APPDATA / HOME / NOTEFLOW_NOTES_DIR), clock skew,
//     timers and output. Only ONE proc advances at a time: `enter()` switches
//     process.env and the clock before a proc is given the CPU;
//   - the network: every request of a proc goes through `request()`, which can
//     park it before it reaches the server ("req" gate) or before its answer
//     comes back ("res" gate), cut it, lose its answer, answer 5xx or serve a
//     lagging read. The simulated servers apply a request when it is released;
//   - time: setTimeout / setInterval / Date are fake and advance only when the
//     scheduler says so, per proc;
//   - the disk: the mutating calls of `fs` are counted per proc ("disk steps");
//     a proc can be KILLED at step k (ProcessKilled is thrown from that call and
//     from every later one; nothing of it reaches the network again) or made to
//     run a synchronous action of ANOTHER proc right before step k.
//
// Nothing here is random: every choice comes from the scenario.
import { vi } from 'vitest'
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Prng } from './prng'

const require = createRequire(import.meta.url)
const https = require('node:https') as { request: unknown }
const childProcess = require('node:child_process') as { execFileSync: (file: string, ...rest: unknown[]) => unknown }
const nodeOs = require('node:os') as { hostname: () => string }
const nodeCrypto = require('node:crypto') as { randomBytes: (n: number) => Buffer; webcrypto: { subtle: Record<string, unknown> } }

/** Thrown by a disk step of a killed proc. The proc never runs again. */
export class ProcessKilled extends Error {
  constructor() {
    super('process killed (simulated)')
    this.name = 'ProcessKilled'
  }
}

/**
 * What happens to one request:
 *   ok      delivered and answered
 *   cut     the connection drops before the server sees it
 *   timeout nothing comes back and the server never saw it
 *   lost    the server applies it, the answer never arrives
 *   http5xx the server refuses it with 502 (not applied)
 *   stale   (reads) answered from the state before the last write
 */
export type Decision = 'ok' | 'cut' | 'timeout' | 'lost' | 'http5xx' | 'stale'

export interface NetRequest {
  /** 1-based number of the request within the proc's current operation. */
  n: number
  backend: 'github' | 'cloud'
  method: string
  path: string
  body?: unknown
  headers?: Record<string, string>
}

export interface NetResponse {
  status: number
  json: unknown
  headers?: Record<string, string>
}

export interface Gate {
  proc: Proc
  req: NetRequest
  phase: 'req' | 'res'
  release: () => void
}

export interface Proc {
  id: string
  kind: 'app' | 'cli' | 'mobile'
  env: Record<string, string>
  cwd: string
  skewMs: number
  killed: boolean
  /** Requests sent / disk steps taken since the counters were last armed. */
  net: number
  fsSteps: number
  /** Requests (by number) parked before they reach the server / before their answer. */
  holdReq: Set<number>
  holdRes: Set<number>
  faults: Map<number, Decision>
  killAtStep: number | null
  /** Runs synchronously right BEFORE disk step k (another proc's action on the same disk). */
  diskHooks: Map<number, () => void>
  logs: string[]
  /** Every write of a note file (`<dir>/<file>.md`) by a CLI command: what was there, and what it left (null = absent). */
  noteWrites: Array<{ rel: string; before: string | null; after: string | null }>
}

export interface Op<T = unknown> {
  proc: Proc
  state: 'running' | 'done' | 'failed' | 'killed'
  value?: T
  error?: unknown
}

interface Timer {
  id: number
  at: number
  cb: () => void
  proc: Proc
  every: number | null
}

const MUTATORS = ['writeFileSync', 'renameSync', 'unlinkSync', 'rmSync', 'rmdirSync', 'copyFileSync', 'appendFileSync'] as const
const SUBTLE = ['encrypt', 'decrypt', 'sign', 'verify', 'digest', 'importKey', 'exportKey', 'deriveBits', 'deriveKey', 'generateKey', 'wrapKey', 'unwrapKey']

const real = {
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
  setInterval: globalThis.setInterval,
  clearInterval: globalThis.clearInterval,
  setImmediate: globalThis.setImmediate,
  fetch: globalThis.fetch,
}

/** Start of every scenario's clock (true time; a proc sees it plus its skew). */
export const EPOCH = Date.parse('2026-11-25T09:00:00.000Z')

export class World {
  readonly root: string
  readonly idPrng: Prng
  now = EPOCH
  current: Proc | null = null
  gates: Gate[] = []
  /** Readable log of what happened, for a failing scenario's report. */
  trace: string[] = []
  /** Mutating disk calls inside `root`, in order: `<proc> <call> <path relative to root>`. */
  diskLog: string[] = []
  /** Set by the scenario: how each backend answers. */
  githubHandler: ((proc: Proc, req: NetRequest, stale: boolean) => NetResponse) | null = null
  cloudHandler: ((proc: Proc, req: NetRequest, stale: boolean) => Promise<NetResponse> | NetResponse) | null = null

  private timers: Timer[] = []
  private timerSeq = 0
  private procSeq = 0
  private activity = 0
  private pendingReal = 0
  private restore: Array<() => void> = []
  private disposed = false

  constructor(seed: number, label = 'world') {
    this.root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `noteflow-syncharness-${label}-`)))
    this.idPrng = new Prng((seed ^ 0x9e3779b9) >>> 0)
    this.install()
  }

  // ── Procs ───────────────────────────────────────────────────────────────────

  newProc(kind: Proc['kind'], name: string, env: Record<string, string>, cwd: string, skewMs = 0): Proc {
    return {
      id: `${name}#${++this.procSeq}`, kind, env, cwd, skewMs, killed: false, net: 0, fsSteps: 0,
      holdReq: new Set(), holdRes: new Set(), faults: new Map(), killAtStep: null, diskHooks: new Map(), logs: [], noteWrites: [],
    }
  }

  /** Gives the CPU to `proc` (null: the harness itself). */
  enter(proc: Proc | null): void {
    this.current = proc
    if (proc) {
      for (const [k, v] of Object.entries(proc.env)) process.env[k] = v
      vi.setSystemTime(this.now + proc.skewMs)
    } else {
      vi.setSystemTime(this.now)
    }
  }

  /** Runs a synchronous action as `proc` from inside another proc's step, then gives the CPU back. */
  nested<T>(proc: Proc, fn: () => T): T {
    const back = this.current
    this.enter(proc)
    try {
      return fn()
    } finally {
      this.enter(back)
    }
  }

  /** New counters, holds and faults for the next operation of `proc`. */
  arm(proc: Proc, opts: ArmOptions = {}): void {
    proc.net = 0
    proc.fsSteps = 0
    proc.holdReq = new Set(opts.holdReq ?? [])
    proc.holdRes = new Set(opts.holdRes ?? [])
    proc.faults = new Map(Object.entries(opts.faults ?? {}).map(([n, d]) => [Number(n), d]))
    proc.killAtStep = opts.killAtStep ?? null
    proc.diskHooks = new Map(Object.entries(opts.diskHooks ?? {}).map(([n, f]) => [Number(n), f]))
  }

  kill(proc: Proc): void {
    if (proc.killed) return
    proc.killed = true
    this.timers = this.timers.filter((t) => t.proc !== proc)
    this.gates = this.gates.filter((g) => g.proc !== proc)
    this.activity++
  }

  /** A CLI command that returned: the process is gone, and so are its timers. */
  exited(proc: Proc): void {
    this.timers = this.timers.filter((t) => t.proc !== proc)
  }

  // ── Operations ──────────────────────────────────────────────────────────────

  /**
   * Starts `fn` as `proc` and lets it run until it finishes, is parked at a
   * held request, or dies. While it only waits for time (a retry sleep), time
   * passes for it.
   */
  async exec<T>(proc: Proc, fn: () => T | Promise<T>): Promise<Op<T>> {
    const op: Op<T> = { proc, state: 'running' }
    this.enter(proc)
    let p: Promise<T>
    try {
      p = Promise.resolve(fn())
    } catch (e) {
      p = Promise.reject(e)
    }
    p.then(
      (v) => { op.state = 'done'; op.value = v; this.activity++ },
      (e) => { op.state = e instanceof ProcessKilled ? 'killed' : 'failed'; op.error = e; this.activity++ },
    )
    await this.drive(op)
    return op
  }

  /** Releases every request `op`'s proc has parked and lets it run on (see exec). */
  async resume(op: Op): Promise<void> {
    if (op.proc.killed) return
    op.proc.holdReq.clear()
    op.proc.holdRes.clear()
    this.enter(op.proc)
    for (const g of this.parked(op.proc)) {
      this.gates.splice(this.gates.indexOf(g), 1)
      g.release()
    }
    await this.drive(op)
  }

  /** Releases ONE parked request and lets its proc run until it stops again. */
  async release(gate: Gate): Promise<void> {
    const at = this.gates.indexOf(gate)
    if (at < 0) return
    this.gates.splice(at, 1)
    this.enter(gate.proc)
    gate.release()
    await this.settle()
    this.enter(null)
  }

  /** Releases everything `proc` has parked (an operation with no Op: fired timers) and lets it run on. */
  async resumeProc(proc: Proc): Promise<void> {
    if (proc.killed) return
    proc.holdReq.clear()
    proc.holdRes.clear()
    this.enter(proc)
    for (const g of this.parked(proc)) {
      this.gates.splice(this.gates.indexOf(g), 1)
      g.release()
    }
    await this.settle()
    this.enter(null)
  }

  parked(proc: Proc): Gate[] {
    return this.gates.filter((g) => g.proc === proc)
  }

  private async drive(op: Op): Promise<void> {
    for (let guard = 0; guard < 500; guard++) {
      await this.settle()
      if (op.proc.killed) {
        if (op.state === 'running') op.state = 'killed'
        break
      }
      if (op.state !== 'running') break
      if (this.parked(op.proc).length > 0) break
      const t = this.nextTimer(op.proc)
      if (!t) break // waits for something that never comes: reported by the caller as "still running"
      this.fire(t)
    }
    this.enter(null)
  }

  /** Fires the timers of `proc` due within `ms` (those armed meanwhile too), in order, and lets time pass. */
  async runTimers(proc: Proc, ms: number): Promise<void> {
    const until = this.now + ms
    for (let guard = 0; guard < 500; guard++) {
      const t = this.nextTimer(proc)
      if (!t || t.at > until || proc.killed) break
      this.fire(t)
      await this.settle()
    }
    this.now = Math.max(this.now, until)
    await this.settle()
    this.enter(null)
  }

  hasTimers(proc: Proc): boolean {
    return this.timers.some((t) => t.proc === proc)
  }

  /** Time passes for everybody; no timer fires by itself. */
  advance(ms: number): void {
    this.now += ms
    vi.setSystemTime(this.now + (this.current?.skewMs ?? 0))
  }

  private nextTimer(proc: Proc): Timer | undefined {
    let best: Timer | undefined
    for (const t of this.timers) if (t.proc === proc && (!best || t.at < best.at || (t.at === best.at && t.id < best.id))) best = t
    return best
  }

  private fire(t: Timer): void {
    if (t.every === null) this.timers.splice(this.timers.indexOf(t), 1)
    else t.at = Math.max(this.now, t.at) + t.every
    this.now = Math.max(this.now, t.every === null ? t.at : t.at - t.every)
    this.enter(t.proc)
    this.activity++
    try {
      t.cb()
    } catch (e) {
      if (!(e instanceof ProcessKilled)) this.trace.push(`!! timer of ${t.proc.id} threw: ${String(e)}`)
    }
  }

  /** Waits until the running proc has nothing left to do without the scheduler. */
  async settle(): Promise<void> {
    let idle = 0
    let seen = this.activity
    for (let i = 0; i < 200_000 && idle < 3; i++) {
      await new Promise<void>((r) => real.setImmediate(r))
      if (this.activity !== seen || this.pendingReal > 0) {
        seen = this.activity
        idle = 0
      } else {
        idle++
      }
    }
  }

  // ── Network ─────────────────────────────────────────────────────────────────

  /** One request of `proc` to a simulated backend, through its gates and faults. */
  async request(proc: Proc, backend: 'github' | 'cloud', method: string, urlPath: string, body: unknown, headers?: Record<string, string>): Promise<NetResponse> {
    if (proc.killed) return new Promise<NetResponse>(() => {})
    const req: NetRequest = { n: ++proc.net, backend, method, path: urlPath, body, headers }
    this.activity++
    // Always asynchronous, as a socket is.
    await this.realTick()
    const fault = proc.faults.get(req.n) ?? 'ok'
    if (proc.holdReq.has(req.n)) await this.park(proc, req, 'req')
    if (proc.killed) return new Promise<NetResponse>(() => {})
    const short = `${proc.id} ${method} ${shortPath(urlPath)}`
    if (fault === 'cut' || fault === 'timeout') {
      this.trace.push(`net ${short} → ${fault} (never reached the server)`)
      throw new NetFault(fault)
    }
    if (fault === 'http5xx') {
      this.trace.push(`net ${short} → 502`)
      return { status: 502, json: { message: 'Bad Gateway' } }
    }
    const handler = backend === 'github' ? this.githubHandler : this.cloudHandler
    if (!handler) throw new Error(`no simulated ${backend} in this scenario (${short})`)
    const res = await handler(proc, req, fault === 'stale')
    if (method !== 'GET' || fault !== 'ok') this.trace.push(`net ${short} → ${res.status}${fault === 'ok' ? '' : ` (${fault})`}`)
    if (proc.holdRes.has(req.n)) await this.park(proc, req, 'res')
    if (proc.killed) return new Promise<NetResponse>(() => {})
    if (fault === 'lost') throw new NetFault('lost')
    return res
  }

  private park(proc: Proc, req: NetRequest, phase: 'req' | 'res'): Promise<void> {
    this.activity++
    return new Promise<void>((resolve) => {
      this.gates.push({ proc, req, phase, release: () => { this.activity++; resolve() } })
    })
  }

  private async realTick(): Promise<void> {
    this.pendingReal++
    try {
      await new Promise<void>((r) => real.setImmediate(r))
    } finally {
      this.pendingReal--
      this.activity++
    }
  }

  /** Tracks a really asynchronous piece of work (so `settle` waits for it). */
  async track<T>(work: () => Promise<T>): Promise<T> {
    this.pendingReal++
    try {
      return await work()
    } finally {
      this.pendingReal--
      this.activity++
    }
  }

  // ── Installation ────────────────────────────────────────────────────────────

  private install(): void {
    vi.useFakeTimers({ toFake: ['Date'], now: this.now })
    this.restore.push(() => vi.useRealTimers())

    // Timers.
    const handleOf = (t: Timer) => ({
      __sim: t,
      unref() { return this },
      ref() { return this },
      hasRef: () => true,
      refresh() { return this },
      [Symbol.toPrimitive]: () => t.id,
    })
    const arm = (every: boolean) => (cb: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) => {
      const proc = this.current
      if (!proc) return (every ? real.setInterval : real.setTimeout)(cb, ms, ...args)
      const delay = Math.max(0, Number(ms) || 0)
      const t: Timer = { id: ++this.timerSeq, at: this.now + delay, cb: () => cb(...args), proc, every: every ? Math.max(1, delay) : null }
      if (!proc.killed) this.timers.push(t)
      this.activity++
      return handleOf(t)
    }
    const disarm = (fallback: (h: never) => void) => (h: unknown) => {
      const sim = (h as { __sim?: Timer } | null | undefined)?.__sim
      if (sim) {
        const at = this.timers.indexOf(sim)
        if (at >= 0) this.timers.splice(at, 1)
        return
      }
      fallback(h as never)
    }
    const g = globalThis as Record<string, unknown>
    g.setTimeout = arm(false)
    g.setInterval = arm(true)
    g.clearTimeout = disarm(real.clearTimeout)
    g.clearInterval = disarm(real.clearInterval)
    this.restore.push(() => {
      g.setTimeout = real.setTimeout
      g.setInterval = real.setInterval
      g.clearTimeout = real.clearTimeout
      g.clearInterval = real.clearInterval
    })

    // Disk steps.
    const fsAny = fs as unknown as Record<string, (...a: unknown[]) => unknown>
    for (const name of MUTATORS) {
      const orig = fsAny[name]
      fsAny[name] = (...args: unknown[]) => {
        this.diskStep(name, args)
        return orig.apply(fs, args)
      }
      this.restore.push(() => { fsAny[name] = orig })
    }

    // Network: GitHub (https.request) and the CLI's Cloud (fetch).
    const origRequest = https.request
    https.request = (opts: { method: string; path: string; headers?: Record<string, string> }, cb: (res: unknown) => void) => this.httpsRequest(opts, cb)
    this.restore.push(() => { https.request = origRequest })
    globalThis.fetch = ((url: unknown, init?: { method?: string; body?: string; headers?: Record<string, string> }) => this.fetch(String(url), init)) as typeof fetch
    this.restore.push(() => { globalThis.fetch = real.fetch })

    // WebCrypto runs on the thread pool: `settle` must wait for it.
    const subtle = nodeCrypto.webcrypto.subtle
    for (const name of SUBTLE) {
      const orig = subtle[name] as ((...a: unknown[]) => Promise<unknown>) | undefined
      if (typeof orig !== 'function') continue
      const wrapped = (...a: unknown[]) => this.track(() => orig.apply(subtle, a))
      Object.defineProperty(subtle, name, { value: wrapped, configurable: true, writable: true })
      this.restore.push(() => { Object.defineProperty(subtle, name, { value: orig, configurable: true, writable: true }) })
    }

    // Ids and lock tokens of the CLI: deterministic.
    const origRandom = nodeCrypto.randomBytes
    nodeCrypto.randomBytes = (n: number) => (this.current ? this.idPrng.bytes(n) : origRandom(n))
    this.restore.push(() => { nodeCrypto.randomBytes = origRandom })

    // `noteflow task start / finish` ask git about the working directory: a
    // simulated process has no git (a spawn per command would dominate the run).
    const origExecFile = childProcess.execFileSync
    childProcess.execFileSync = (file: string, ...rest: unknown[]) => {
      if (this.current && file === 'git') throw Object.assign(new Error('spawnSync git ENOENT'), { code: 'ENOENT' })
      return origExecFile(file, ...rest)
    }
    this.restore.push(() => { childProcess.execFileSync = origExecFile })

    // The device name written into conflict markers: the same on every machine that runs the harness.
    const origHostname = nodeOs.hostname
    nodeOs.hostname = () => (this.current ? `sim-${this.current.id.split('.')[0].split('#')[0]}` : origHostname())
    this.restore.push(() => { nodeOs.hostname = origHostname })

    // A proc's working directory (the CLI asks git about it) and output.
    const origCwd = process.cwd
    process.cwd = () => (this.current ? this.current.cwd : origCwd.call(process))
    this.restore.push(() => { process.cwd = origCwd })
    const con = console as unknown as Record<string, (...a: unknown[]) => void>
    for (const name of ['log', 'error', 'warn', 'info']) {
      const orig = con[name]
      con[name] = (...a: unknown[]) => {
        if (this.current) this.current.logs.push(a.map((x) => (typeof x === 'string' ? x : safeString(x))).join(' '))
        else orig.apply(console, a)
      }
      this.restore.push(() => { con[name] = orig })
    }
    const origWrite = process.stdout.write
    process.stdout.write = ((chunk: unknown, ...rest: unknown[]) => {
      if (this.current) {
        this.current.logs.push(String(chunk))
        return true
      }
      return (origWrite as (...a: unknown[]) => boolean).call(process.stdout, chunk, ...rest)
    }) as typeof process.stdout.write
    this.restore.push(() => { process.stdout.write = origWrite })

    const env = { ...process.env }
    const argv = process.argv
    const exitCode = process.exitCode
    this.restore.push(() => {
      // Key by key: replacing process.env with a plain object would cut it off from the
      // real environment, and os.homedir() of the NEXT world would keep reading this one's.
      for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k]
      for (const [k, v] of Object.entries(env)) if (v !== undefined && process.env[k] !== v) process.env[k] = v
      process.argv = argv
      process.exitCode = exitCode
    })
  }

  private diskStep(name: string, args: unknown[]): void {
    const proc = this.current
    if (!proc) return
    const target = String(args[name === 'renameSync' || name === 'copyFileSync' ? 1 : 0])
    if (!path.resolve(target).startsWith(this.root)) return
    if (proc.killed) throw new ProcessKilled()
    const n = ++proc.fsSteps
    this.activity++
    const hook = proc.diskHooks.get(n)
    if (hook) {
      proc.diskHooks.delete(n)
      this.trace.push(`disk ${proc.id} step ${n} (${name} ${path.basename(target)}): another process acts first`)
      hook()
    }
    if (proc.killAtStep === n) {
      this.trace.push(`disk ${proc.id} KILLED before step ${n} (${name} ${path.relative(this.root, target)})`)
      this.kill(proc)
      throw new ProcessKilled()
    }
    const rel = path.relative(this.root, target).replace(/\\/g, '/')
    // (Removing what is not there writes nothing.)
    if ((name === 'unlinkSync' || name === 'rmSync' || name === 'rmdirSync') && !fs.existsSync(target)) return
    this.diskLog.push(`${proc.id} ${name} ${rel}`)
    const note = proc.kind === 'cli' ? /noteflow-notes\/([^/]+\/[^/]+\.md)$/.exec(rel) : null
    if (note) {
      const after = name === 'renameSync' ? readText(String(args[0])) : name === 'writeFileSync' ? String(args[1]) : null
      proc.noteWrites.push({ rel: note[1], before: readText(target), after })
    }
  }

  private httpsRequest(opts: { method: string; path: string; headers?: Record<string, string> }, cb: (res: unknown) => void): unknown {
    const proc = this.current
    const req = new EventEmitter() as EventEmitter & Record<string, unknown>
    let payload = ''
    let onTimeout: (() => void) | null = null
    req.setTimeout = (_ms: number, fn?: () => void) => { onTimeout = fn ?? null; return req }
    req.destroy = () => {}
    req.write = (chunk: string) => { payload += chunk }
    req.end = () => {
      if (!proc) throw new Error('https.request outside a simulated process')
      this.request(proc, 'github', opts.method, opts.path, payload ? JSON.parse(payload) : undefined, opts.headers).then(
        (r) => {
          const res = new EventEmitter() as EventEmitter & { statusCode: number; headers: Record<string, string> }
          res.statusCode = r.status
          res.headers = r.headers ?? {}
          cb(res)
          if (r.status !== 204 && r.status !== 304) res.emit('data', JSON.stringify(r.json))
          res.emit('end')
        },
        (e) => {
          if (e instanceof NetFault && e.kind === 'timeout' && onTimeout) onTimeout()
          else req.emit('error', e instanceof NetFault ? new Error('read ECONNRESET') : e)
        },
      )
    }
    return req
  }

  private async fetch(url: string, init?: { method?: string; body?: string; headers?: Record<string, string> }): Promise<unknown> {
    const proc = this.current
    if (!proc) throw new Error(`fetch outside a simulated process: ${url}`)
    const u = new URL(url)
    try {
      const r = await this.request(proc, 'cloud', init?.method ?? 'GET', u.pathname + u.search, init?.body ? JSON.parse(init.body) : undefined, init?.headers)
      return { status: r.status, ok: r.status < 400, json: async () => r.json, text: async () => JSON.stringify(r.json) }
    } catch (e) {
      if (e instanceof NetFault) throw new TypeError('fetch failed')
      throw e
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.current = null
    this.timers = []
    this.gates = []
    for (const undo of this.restore.reverse()) undo()
    fs.rmSync(this.root, { recursive: true, force: true })
  }
}

export interface ArmOptions {
  holdReq?: number[]
  holdRes?: number[]
  faults?: Record<number, Decision>
  killAtStep?: number | null
  diskHooks?: Record<number, () => void>
}

/** A request that failed on the wire (never an HTTP answer). */
export class NetFault extends Error {
  constructor(readonly kind: 'cut' | 'timeout' | 'lost') {
    super(kind === 'timeout' ? 'request timed out' : 'fetch failed')
    this.name = 'NetFault'
  }
}

function shortPath(p: string): string {
  const q = p.indexOf('?')
  const base = decodeURIComponent(q < 0 ? p : p.slice(0, q)).replace(/^\/repos\/[^/]+\/[^/]+/, '')
  return base.length > 70 ? `${base.slice(0, 67)}…` : base
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf-8')
  } catch {
    return null
  }
}

function safeString(x: unknown): string {
  try {
    return typeof x === 'object' ? JSON.stringify(x) : String(x)
  } catch {
    return String(x)
  }
}
