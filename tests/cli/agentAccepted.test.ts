// The derived state 'accepted' (cli/noteflow.js): a queued task an agent took
// together with others and has not started — who writes the `accepted` key of
// its block (task start, task accept, run), who takes it off, and who passes
// over it (next, run "<note>"). Real runs of the CLI, isolated: notes AND
// settings (APPDATA / XDG_CONFIG_HOME) in throwaway dirs, no sync session.
// The parsing and the expiry are pure: tests/electron/agentTasks.test.ts.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { serializeNoteFolder } from '../../electron/noteFormat'
import { parseAgentAccepted } from '../../electron/agentTasks'

const require = createRequire(import.meta.url)
const CLI = require.resolve('../../cli/noteflow.js')
const FAKE_AGENT = require.resolve('./fixtures/fake-agent.cjs')
const cli = require(CLI)

type Block = { id: string; meta: Record<string, string>; body: string }
type Run = { status: number; stdout: string; stderr: string }
type Env = Record<string, string | undefined>
type Row = { id: string; state: string; markerState: string; accepted: { ids: string[]; machine: string } | null }

const ROBOT = '\u{1F916}'
const DIR = 'plan-abc12345'
const T0 = '2026-01-01T00:00:00.000Z'
const TOKEN = 'ab'.repeat(8)
const DESKTOP: Env = { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop', CLAUDE_CODE_HOST_SESSION_ID: 'local_abc-123' }
const FAKE = `"${process.execPath}" "${FAKE_AGENT}" {prompt}`
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

describe('accepted tasks (real runs, isolated)', { timeout: 120_000 }, () => {
  let tmp: string
  let notesDir: string

  function run(args: string[], env: Env = {}): Run {
    const r = spawnSync(process.execPath, [CLI, ...args], {
      encoding: 'utf-8',
      cwd: tmp,
      env: {
        ...process.env,
        APPDATA: path.join(tmp, 'config'), XDG_CONFIG_HOME: path.join(tmp, 'config'),
        NOTEFLOW_NOTES_DIR: notesDir, NOTEFLOW_NO_APP_CHECK: '1',
        FAKE_AGENT_OUT: tmp, FAKE_AGENT_CLI: CLI,
        // Not inherited from the Claude Desktop session (or `noteflow run`) this suite may run under.
        CLAUDE_CODE_ENTRYPOINT: undefined, CLAUDE_CODE_HOST_SESSION_ID: undefined,
        NOTEFLOW_RUN_ID: undefined, NOTEFLOW_RUN_TASKS: undefined, NOTEFLOW_RUN_AGENT: undefined,
        NOTEFLOW_RUN_MODEL: undefined, NOTEFLOW_RUN_EFFORT: undefined, NOTEFLOW_RUN_EXPECT: undefined,
        ...env,
      } as NodeJS.ProcessEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { status: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
  }
  const ok = (args: string[], env: Env = {}): Run => {
    const r = run(args, env)
    expect(r.status, `${args.join(' ')}\n${r.stdout}\n${r.stderr}`).toBe(0)
    return r
  }
  const fails = (args: string[], env: Env = {}): Run => {
    const r = run(args, env)
    expect(r.status, `${args.join(' ')}\n${r.stdout}\n${r.stderr}`).toBe(1)
    return r
  }
  const file = (name: string) => path.join(notesDir, DIR, name)
  const blocks = () => cli.parseAgentDoc(fs.readFileSync(file('agent.md'), 'utf-8')) as Block[]
  const meta = (id: string) => blocks().find((b) => b.id === id)!.meta
  const acceptedOf = (id: string) => parseAgentAccepted(meta(id).accepted)
  const states = (...args: string[]) => Object.fromEntries((JSON.parse(ok(['task', 'list', '--json', ...args]).stdout) as Row[]).map((r) => [r.id, r.state]))
  const markers = () => fs.readFileSync(file('st.md'), 'utf-8').split(/\r?\n/).map((l) => /🤖(\w+:[\w-]+)/u.exec(l)?.[1])
  const patch = (id: string, change: (m: Record<string, string>) => void) => {
    const all = blocks()
    change(all.find((b) => b.id === id)!.meta)
    fs.writeFileSync(file('agent.md'), cli.serializeAgentDoc(all))
  }
  const write = (lines: string[]) => fs.writeFileSync(file('st.md'), lines.join('\n'))
  const [A, B, C, D] = ['aaaa1', 'bbbb2', 'cccc3', 'dddd4']

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-agent-accepted-'))
    notesDir = path.join(tmp, 'notes')
    fs.mkdirSync(path.join(tmp, 'config', 'noteflow'), { recursive: true })
    fs.writeFileSync(path.join(tmp, 'config', 'noteflow', 'settings.json'), JSON.stringify({ language: 'en', agentTasks: { onFinish: 'check' } }))
    const { files } = serializeNoteFolder({
      id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0,
      sections: [{ id: 'st', name: 'Tasks', content: [A, B, C, D].map((id) => `- [ ] Task ${id} ${ROBOT}${id}:queued`).join('\n') }],
    }, { preserveUpdated: true })
    fs.mkdirSync(path.join(notesDir, DIR), { recursive: true })
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(file(name), content)
  })
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }) })

  describe('task start <a> <b> <c>', () => {
    it('marks the ones it does not start; their lines still say queued, and the claim of each one takes its mark off', () => {
      ok(['task', 'start', A, B, C, '--agent', 'claude-code'], DESKTOP)
      expect(markers()).toEqual([`${A}:running`, `${B}:queued`, `${C}:queued`, `${D}:queued`])
      expect(meta(A).accepted).toBeUndefined()
      expect(acceptedOf(B)).toEqual({ at: meta(A).startedAt, ids: [A, B, C], machine: os.hostname(), agent: 'claude-code', session: 'local_abc-123', run: '' })
      expect(states()).toEqual({ [A]: 'running', [B]: 'accepted', [C]: 'accepted', [D]: 'queued' })
      // Anyone may start an accepted one: nothing tells a subagent of that agent from another agent.
      ok(['task', 'start', B])
      expect(meta(B).accepted).toBeUndefined()
      expect(states()).toMatchObject({ [B]: 'running', [C]: 'accepted' })
    })

    it('one task alone accepts nothing', () => {
      ok(['task', 'start', A])
      expect(states()).toEqual({ [A]: 'running', [B]: 'queued', [C]: 'queued', [D]: 'queued' })
    })

    it('a refused start leaves the marks as they were', () => {
      ok(['task', 'accept', C])
      ok(['task', 'start', A])
      const before = fs.readFileSync(file('agent.md'), 'utf-8')
      fails(['task', 'start', B, A, C])
      expect(fs.readFileSync(file('agent.md'), 'utf-8')).toBe(before)
    })
  })

  describe('task accept', () => {
    it('marks what can be accepted, says what it skips and why, and the last one wins', () => {
      write([
        `- [ ] Queued ${ROBOT}${A}:queued`, `- [ ] Broken ${ROBOT}${B}:interrupted`, `- [x] Closed ${ROBOT}${C}:done`,
        `- [ ] Read me ${ROBOT}${D}:review`, `- [ ] Future ${ROBOT}eeee5:paused`, `- [ ] Silent ${ROBOT}ffff6:queued`,
      ])
      ok(['task', 'start', 'ffff6'])
      patch('ffff6', (m) => { m.lastSignal = ago(200) })
      const said = ok(['task', 'accept', A, B, C, D, 'eeee5', 'ffff6', 'zzzz9'], DESKTOP).stdout
      expect(said).toContain(`Accepted ${A}, ${B}, ffff6`)
      for (const [id, why] of [[C, 'already done'], [D, "user's review"], ['eeee5', 'not known'], ['zzzz9', 'not found']]) {
        expect(said).toMatch(new RegExp(`Skipped ${id}: .*${why}`))
      }
      expect(markers()).toEqual([`${A}:queued`, `${B}:queued`, `${C}:done`, `${D}:review`, 'eeee5:paused', 'ffff6:queued'])
      expect(acceptedOf(B)).toMatchObject({ ids: [A, B, 'ffff6'], session: 'local_abc-123', run: '' })
      expect(states()).toMatchObject({ [A]: 'accepted', [B]: 'accepted', ffff6: 'accepted', [D]: 'review' })
      ok(['task', 'accept', A])
      expect(acceptedOf(A)).toMatchObject({ ids: [A], session: '' })
    })

    it('a task in progress counts in the group and is no failure; nothing left → exit 1, nothing written', () => {
      ok(['task', 'start', A])
      expect(ok(['task', 'accept', A, B]).stdout).toContain(`Skipped ${A}: already running`)
      expect(acceptedOf(B)!.ids).toEqual([A, B])
      const before = fs.readFileSync(file('agent.md'), 'utf-8')
      ok(['task', 'accept', A]) // in progress: nothing to say in the note
      expect(fs.readFileSync(file('agent.md'), 'utf-8')).toBe(before)
      const none = fails(['task', 'accept', 'zzzz9'])
      expect(none.stderr).toContain('Nothing accepted: zzzz9 — not found')
      expect(fails(['task', 'accept']).stderr).toContain('Usage: noteflow task accept')
    })

    it('inside a run it carries its token, its agent and never a Claude Desktop session', () => {
      const env = { ...DESKTOP, NOTEFLOW_RUN_ID: TOKEN, NOTEFLOW_RUN_TASKS: [A, B].join(','), NOTEFLOW_RUN_AGENT: 'codex' }
      ok(['task', 'accept', A, B], env)
      expect(acceptedOf(A)).toMatchObject({ run: TOKEN, agent: 'codex', session: '' })
    })

    it('a subagent that starts its own task: the rest stay accepted while the group gives signs of life', () => {
      ok(['task', 'accept', A, B, C])
      for (const id of [B, C]) patch(id, (m) => { m.accepted = m.accepted.replace(/^\S+/, ago(120)) })
      expect(states()).toMatchObject({ [B]: 'queued' }) // two hours on, nobody heard of
      ok(['task', 'start', A])
      expect(states()).toMatchObject({ [A]: 'running', [B]: 'accepted', [C]: 'accepted' })
      ok(['task', 'finish', A, '--summary', 'did it'])
      expect(states()).toMatchObject({ [A]: 'done', [B]: 'accepted', [C]: 'accepted' })
      patch(A, (m) => { m.finishedAt = ago(100); m.lastSignal = ago(100) })
      expect(states()).toMatchObject({ [B]: 'queued', [C]: 'queued' })
    })
  })

  describe('who takes the mark off', () => {
    it('task queue on an accepted task frees it; a queued one is refused as ever', () => {
      ok(['task', 'accept', A])
      expect(ok(['task', 'queue', 'Plan', 'Tasks', '--match', `Task ${A}`]).stdout).toContain(`Queued ${A}`)
      expect(meta(A).accepted).toBeUndefined()
      expect(states()[A]).toBe('queued')
      expect(fails(['task', 'queue', 'Plan', 'Tasks', '--match', `Task ${A}`]).stderr).toContain('already has an agent marker')
    })

    it('a request to run it on another computer replaces it, and rules while it is pending', () => {
      const settings = path.join(tmp, 'config', 'noteflow', 'settings.json')
      const host = { hostId: 'a'.repeat(10), name: 'Office', pairId: 'b'.repeat(8), secret: 'c'.repeat(64), pairedAt: T0 }
      fs.writeFileSync(settings, JSON.stringify({ language: 'en', remoteHosts: [host] }))
      ok(['task', 'accept', A])
      ok(['task', 'request', A, '--on', 'Office'])
      expect(meta(A).accepted).toBeUndefined()
      expect(meta(A).runOn).toBe(host.hostId)
      // …and an agent that takes it here afterwards clears the request, as `task start` does.
      ok(['task', 'accept', A])
      expect(meta(A).runOn).toBeUndefined()
      expect(states()[A]).toBe('accepted')
    })
  })

  describe('who passes over it', () => {
    it('next: the first free one; with none left it says how many an agent has', () => {
      ok(['task', 'accept', A, B])
      expect(JSON.parse(ok(['task', 'next', 'Plan', '--json']).stdout)).toMatchObject({ id: C })
      ok(['task', 'accept', C, D])
      expect(ok(['task', 'next', 'Plan']).stdout).toContain('4 tasks are accepted: an agent already has them')
      expect(JSON.parse(ok(['task', 'next', 'Plan', '--json']).stdout)).toMatchObject({ id: null, accepted: 4 })
    })

    it('run "<note>" too; run <ids> takes them all the same', () => {
      ok(['task', 'accept', A, B])
      const dry = (...args: string[]) => JSON.parse(ok(['run', ...args, '--agent', FAKE, '--dry-run', '--json']).stdout) as { ids: string[] }
      expect(dry('Plan').ids).toEqual([C, D])
      expect(dry(A, C).ids).toEqual([A, C])
      ok(['task', 'accept', C, D])
      const none = fails(['run', 'Plan', '--agent', FAKE, '--dry-run', '--json'])
      expect(JSON.parse(none.stdout)).toMatchObject({ code: 'no_queued_tasks', accepted: 4 })
      expect(none.stderr).toContain(`noteflow run ${A} ${B} ${C} ${D}`)
    })
  })

  it('list and show say it: the line, --json, --state', () => {
    ok(['task', 'accept', A, B])
    expect(Object.keys(states('--state', 'accepted'))).toEqual([A, B])
    expect(Object.keys(states('--state', 'queued'))).toEqual([C, D])
    expect(ok(['task', 'list']).stdout).toContain(`→ accepted on ${os.hostname()} · just now`)
    expect(ok(['task', 'show', A]).stdout).toContain(`Task ${A} — accepted`)
    expect(JSON.parse(ok(['task', 'show', A, '--json']).stdout)).toMatchObject({ state: 'accepted', markerState: 'queued', accepted: { ids: [A, B] } })
    // A ticked one is nobody's: an agent will not start it.
    write([`- [x] Task ${A} ${ROBOT}${A}:queued`, `- [ ] Task ${B} ${ROBOT}${B}:queued`])
    expect(states()).toEqual({ [A]: 'queued', [B]: 'accepted' })
  })

  describe('noteflow run', () => {
    it.each([[[]], [['--parallel']]])('%j: the ones it does not start are accepted with its token, and lose the mark when it ends', (flags) => {
      const seen = path.join(tmp, 'before-agent.md')
      ok(['run', A, B, C, '--agent', FAKE, ...flags], { FAKE_AGENT_DO: 'snapshot', FAKE_AGENT_WATCH: path.join(notesDir, DIR) })
      const during = cli.parseAgentDoc(fs.readFileSync(seen, 'utf-8')) as Block[]
      const token = during.find((b) => b.id === A)!.meta.run
      expect(token).toMatch(/^[a-f0-9]{16}$/)
      for (const id of [B, C]) expect(parseAgentAccepted(during.find((b) => b.id === id)!.meta.accepted)).toMatchObject({ ids: [A, B, C], run: token })
      expect(states()).toEqual({ [A]: 'interrupted', [B]: 'queued', [C]: 'queued', [D]: 'queued' })
      for (const id of [B, C]) expect(meta(id).accepted).toBeUndefined()
    })

    it('with no task left open either, and only its own marks', () => {
      ok(['task', 'accept', D])
      ok(['run', A, B, '--agent', FAKE], { FAKE_AGENT_DO: 'finish-first' })
      expect(states()).toEqual({ [A]: 'done', [B]: 'queued', [C]: 'queued', [D]: 'accepted' })
    })

    it('an agent that cannot be launched: the marks go back to what they were', () => {
      ok(['task', 'accept', B], DESKTOP)
      const before = blocks()
      const bogus = path.join(tmp, process.platform === 'win32' ? 'bogus.exe' : 'bogus')
      fs.writeFileSync(bogus, process.platform === 'win32' ? 'not a program' : '#!/nonexistent/interpreter\n', { mode: 0o755 })
      fails(['run', A, B, C, '--agent', bogus])
      expect(meta(B)).toEqual(before.find((b) => b.id === B)!.meta)
      expect(meta(C)?.accepted).toBeUndefined()
    })

    it('…but a task another agent accepted in between is that agent\'s, whole; one put back in the queue is as before', () => {
      const bogus = path.join(tmp, process.platform === 'win32' ? 'bogus.exe' : 'bogus')
      fs.writeFileSync(bogus, process.platform === 'win32' ? 'not a program' : '#!/nonexistent/interpreter\n', { mode: 0o755 })
      // Between the claim and the launch that fails: `then`, run by another process.
      const hook = path.join(tmp, 'hook.cjs')
      const launching = (then: string[]) => fs.writeFileSync(hook, `
        const cp = require('node:child_process')
        const { spawn } = cp
        cp.spawn = (...args) => {
          const env = { ...process.env }
          for (const k of Object.keys(env)) if (k === 'NODE_OPTIONS' || k.startsWith('NOTEFLOW_RUN_')) delete env[k]
          cp.execFileSync(process.execPath, ${JSON.stringify([CLI, ...then])}, { env })
          return spawn(...args)
        }`)
      const env = { NODE_OPTIONS: `--require "${hook.replace(/\\/g, '/')}"` }

      launching(['task', 'accept', B, D])
      expect(fails(['run', A, B, C, '--agent', bogus], env).stderr).toContain('the claim was taken back')
      expect(acceptedOf(B)).toMatchObject({ ids: [B, D], run: '' })
      expect(states()).toEqual({ [A]: 'queued', [B]: 'accepted', [C]: 'queued', [D]: 'accepted' })
      expect(meta(C)?.batch).toBeUndefined()

      launching(['task', 'queue', 'Plan', 'Tasks', '--match', `Task ${C}`])
      fails(['run', A, C, '--agent', bogus], env)
      expect(states()).toMatchObject({ [A]: 'queued', [C]: 'queued' })
      for (const id of [A, C]) expect(meta(id)?.batch).toBeUndefined()
    })
  })
})
