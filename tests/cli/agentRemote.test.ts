// "Run on another computer" in the CLI (cli/noteflow.js): `run --unattended`
// (the presets with nobody at the keyboard, the prompt, no closing questions),
// `devices pair/list/remove`, `task request` — and the whole trip with the
// host's round of the app (electron/agentRemoteHost.ts) run as a function over
// the same temp notes dir, the launch simulated (no terminal is ever opened).
// Isolated like tests/cli/agentRun.test.ts: notes AND settings (APPDATA /
// XDG_CONFIG_HOME) in throwaway dirs, no sync configured, nothing is pushed.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseNoteDir, serializeNoteFolder } from '../../electron/noteFormat'
import { parseAgentDoc, serializeAgentDoc, type AgentBlock } from '../../electron/agentTasks'
import * as remote from '../../electron/agentRemote'
import { runRemoteRound, type AgentRemoteHostDeps } from '../../electron/agentRemoteHost'

const require = createRequire(import.meta.url)
const CLI = require.resolve('../../cli/noteflow.js')
const FAKE_AGENT = require.resolve('./fixtures/fake-agent.cjs')
const cli = require(CLI)

const ROBOT = '\u{1F916}'
const WINDOWS = process.platform === 'win32'
const SPAWN_TIMEOUT = { timeout: 120_000 }
const HOST = 'a1b2c3d4e5'
const PAIR = '0badc0de'
const SECRET = '0123456789abcdef'.repeat(4)

type Run = { status: number; stdout: string; stderr: string }

describe('the unattended presets (pure)', () => {
  const t = cli.unattendedRunTemplate as (preset: string, permissions: string, o?: { session?: string; model?: string | null; effort?: string | null }) => string[] | null
  it('the whole table', () => {
    const o = { session: 'NoteFlow · Fix it' }
    expect(t('claude', 'edits', o)).toEqual(['claude', '--remote-control=NoteFlow · Fix it', '--permission-mode', 'acceptEdits', '{prompt}'])
    expect(t('claude', 'all', o)).toEqual(['claude', '--remote-control=NoteFlow · Fix it', '--permission-mode', 'auto', '{prompt}'])
    expect(t('gemini', 'edits', o)).toEqual(['gemini', '--approval-mode', 'auto_edit', '-p', '{prompt}'])
    expect(t('gemini', 'all', o)).toEqual(['gemini', '--approval-mode', 'yolo', '-p', '{prompt}'])
    expect(t('codex', 'edits', o)).toEqual(['codex', 'exec', '--sandbox', 'workspace-write', '{prompt}'])
    expect(t('codex', 'all', o)).toEqual(['codex', 'exec', '--approve-for-me', '{prompt}'])
    expect(t('opencode', 'edits', o)).toBeNull()
    expect(t('opencode', 'all', o)).toEqual(['opencode', 'run', '--auto', '{prompt}'])
    expect(t('custom', 'all', o)).toBeNull()
  })
  it('with a model and an effort', () => {
    expect(t('claude', 'edits', { session: 'S', model: 'opus', effort: 'high' })).toEqual(['claude', '--remote-control=S', '--permission-mode', 'acceptEdits', '--model', 'opus', '--effort', 'high', '{prompt}'])
    expect(t('gemini', 'all', { model: 'gemini-2.5-pro' })).toEqual(['gemini', '--approval-mode', 'yolo', '--model', 'gemini-2.5-pro', '-p', '{prompt}'])
    expect(t('codex', 'edits', { model: 'gpt-5-codex' })).toEqual(['codex', 'exec', '--sandbox', 'workspace-write', '-m', 'gpt-5-codex', '{prompt}'])
  })
  it('never bypasses permissions', () => {
    for (const preset of ['claude', 'gemini', 'codex', 'opencode']) {
      for (const p of ['edits', 'all']) expect((t(preset, p) ?? []).join(' ')).not.toMatch(/bypassPermissions|dontAsk|full-auto/)
    }
  })
  it("the session's name: the first task, at most 60 characters, nothing a .cmd acts on", () => {
    const name = cli.agentRemoteSessionName as (text: string) => string
    expect(name('Fix the login')).toBe('NoteFlow · Fix the login')
    expect(Array.from(name('word '.repeat(40))).length).toBeLessThanOrEqual(60)
    expect(name('100% done! ^"x"')).not.toMatch(/[%!^"]/)
    expect(name('')).toBe('NoteFlow')
  })
})

describe('run on another computer (real CLI runs, isolated)', SPAWN_TIMEOUT, () => {
  let tmp: string
  let notesDir: string
  let workDir: string
  let outDir: string
  const DIR = 'plan-abc12345'
  const T0 = '2026-01-01T00:00:00.000Z'
  const TASKS = ['- [ ] Fix the login', '  - check the redirect', '- [ ] Write the docs', '- [x] Already done', '- [ ] Ship it']

  function run(args: string[], env: Record<string, string | undefined> = {}): Run {
    const r = spawnSync(process.execPath, [CLI, ...args], {
      encoding: 'utf-8',
      cwd: workDir,
      env: {
        ...process.env,
        APPDATA: path.join(tmp, 'config'), XDG_CONFIG_HOME: path.join(tmp, 'config'),
        NOTEFLOW_NOTES_DIR: notesDir, NOTEFLOW_NO_APP_CHECK: '1',
        FAKE_AGENT_OUT: outDir, FAKE_AGENT_CLI: CLI,
        NOTEFLOW_RUN_ID: undefined, NOTEFLOW_RUN_TASKS: undefined, NOTEFLOW_RUN_AGENT: undefined, NOTEFLOW_RUN_MODEL: undefined, NOTEFLOW_RUN_EFFORT: undefined,
        CLAUDE_CODE_ENTRYPOINT: undefined, CLAUDE_CODE_HOST_SESSION_ID: undefined,
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { status: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
  }
  function ok(args: string[], env: Record<string, string | undefined> = {}): Run {
    const r = run(args, env)
    expect(r.status, `${args.join(' ')}\n${r.stdout}\n${r.stderr}`).toBe(0)
    return r
  }
  const file = (name: string) => path.join(notesDir, DIR, name)
  const read = (name: string) => fs.readFileSync(file(name), 'utf-8')
  const blocks = (): AgentBlock[] => (fs.existsSync(file('agent.md')) ? parseAgentDoc(read('agent.md')) : [])
  const queue = (match: string) => (JSON.parse(ok(['task', 'queue', 'Plan', 'Tasks', '--match', match, '--json']).stdout) as { id: string }).id
  const settingsFile = () => path.join(tmp, 'config', 'noteflow', 'settings.json')
  const settings = () => JSON.parse(fs.readFileSync(settingsFile(), 'utf-8')) as Record<string, unknown>
  const setSettings = (s: Record<string, unknown>) => {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true })
    fs.writeFileSync(settingsFile(), JSON.stringify(s))
  }
  /** The fake agent under the names of the presets, first in PATH (see tests/cli/agentRun.test.ts). */
  const presetBin = () => {
    const bin = path.join(tmp, 'preset-bin')
    fs.mkdirSync(path.join(bin, 'node_modules', 'fake'), { recursive: true })
    fs.copyFileSync(FAKE_AGENT, path.join(bin, 'node_modules', 'fake', 'agent.js'))
    for (const name of ['claude', 'codex', 'gemini', 'opencode']) {
      if (WINDOWS) {
        fs.writeFileSync(path.join(bin, `${name}.cmd`), [
          '@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0', '',
          'IF EXIST "%dp0%\\node.exe" (', '  SET "_prog=%dp0%\\node.exe"', ') ELSE (', '  SET "_prog=node"', '  SET PATHEXT=%PATHEXT:;.JS;=;%', ')', '',
          'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\fake\\agent.js" %*', '',
        ].join('\r\n'))
      } else {
        fs.writeFileSync(path.join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'node_modules', 'fake', 'agent.js')}" "$@"\n`, { mode: 0o755 })
      }
    }
    return { PATH: `${bin}${path.delimiter}${process.env.PATH}`, Path: undefined }
  }
  const pairCode = (name = 'Office PC') => remote.agentPairingCode(HOST, PAIR, SECRET, name)
  /** What the host verified for task `id` as it is on disk now: its digest (title + section + text). */
  const digestOf = (id: string) => {
    const note = parseNoteDir(path.join(notesDir, DIR))!
    for (const sec of note.sections) {
      const index = sec.content.split('\n').findIndex((l) => l.includes(`${ROBOT}${id}:`))
      if (index >= 0) return remote.agentRequestDigest(remote.agentRequestBody(note.title, sec.name, sec.content, index))
    }
    throw new Error(`no line for ${id}`)
  }
  const ex = (...ids: string[]) => ids.flatMap((id) => ['--expect', `${id}=${digestOf(id)}`])

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-agent-remote-'))
    notesDir = path.join(tmp, 'notes')
    workDir = path.join(tmp, 'work')
    outDir = path.join(tmp, 'out')
    fs.mkdirSync(workDir)
    fs.mkdirSync(outDir)
    setSettings({ language: 'en' })
    const { files } = serializeNoteFolder({
      id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0,
      sections: [{ id: 'st', name: 'Tasks', content: TASKS.join('\n') }],
    }, { preserveUpdated: true })
    fs.mkdirSync(path.join(notesDir, DIR), { recursive: true })
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(file(name), content)
  })
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }) })

  describe('run --unattended', () => {
    it('dry run: the unattended claude preset, the session named after the task, the prompt (en)', () => {
      const id = queue('login')
      const d = JSON.parse(ok(['run', id, '--unattended', ...ex(id), '--agent', 'claude', '--dry-run', '--json'], presetBin()).stdout)
      expect(d).toMatchObject({ unattended: true, permissions: 'edits' })
      expect(d.agent.argv.slice(-4)).toEqual(['--remote-control=NoteFlow · Fix the login', '--permission-mode', 'acceptEdits', '{prompt}'])
      expect(d.prompt).toContain('Nobody is at this computer: the user follows this session from the Claude app (Remote Control)')
      expect(d.prompt).toContain(`noteflow task ask <id> "<question>"`)
      // --permissions all, and the other agents: no questions, 'task fail'.
      const all = JSON.parse(ok(['run', id, '--unattended', ...ex(id), '--permissions', 'all', '--agent', 'gemini', '--dry-run', '--json'], presetBin()).stdout)
      expect(all.agent.argv.slice(-4)).toEqual(['--approval-mode', 'yolo', '-p', '{prompt}'])
      expect(all.prompt).toContain('nobody can answer you: do not ask questions')
      expect(all.prompt).toContain(`noteflow task fail <id> "<reason>"`)
      // Nothing changed on disk.
      expect(blocks().find((b) => b.id === id)!.meta.state).toBe('queued')
    })

    it('the prompt in Spanish', () => {
      setSettings({ language: 'es' })
      const id = queue('login')
      const c = JSON.parse(ok(['run', id, '--unattended', ...ex(id), '--agent', 'claude', '--dry-run', '--json'], presetBin()).stdout)
      expect(c.prompt).toContain('No hay nadie delante de este equipo: el usuario sigue esta sesión desde la app de Claude (Remote Control)')
      expect(c.prompt).toContain('noteflow task ask <id> "<pregunta>"')
      const g = JSON.parse(ok(['run', id, '--unattended', ...ex(id), '--agent', 'codex', '--dry-run', '--json'], presetBin()).stdout)
      expect(g.prompt).toContain('nadie puede contestarte: no hagas preguntas')
      expect(g.prompt).toContain('noteflow task fail <id> "<motivo>"')
    })

    it('errors: a custom command, OpenCode with "edits", flags out of place', () => {
      const id = queue('login')
      const custom = run(['run', id, '--unattended', ...ex(id), '--agent', `"${process.execPath}" "${FAKE_AGENT}" {prompt}`, '--dry-run', '--json'])
      expect(custom.status).toBe(1)
      expect(JSON.parse(custom.stdout).code).toBe('unattended_unsupported')
      const oc = run(['run', id, '--unattended', ...ex(id), '--agent', 'opencode', '--dry-run', '--json'], presetBin())
      expect(oc.status).toBe(1)
      expect(JSON.parse(oc.stdout).code).toBe('unattended_unsupported')
      expect(JSON.parse(ok(['run', id, '--unattended', ...ex(id), '--permissions', 'all', '--agent', 'opencode', '--dry-run', '--json'], presetBin()).stdout).agent.argv.slice(-3))
        .toEqual(['run', '--auto', '{prompt}'])
      expect(run(['run', id, '--permissions', 'all', '--dry-run']).status).toBe(1)
      expect(run(['run', id, '--unattended', ...ex(id), '--permissions', 'root', '--dry-run']).status).toBe(1)
      expect(run(['run', '--prompt-file', 'x.md', '--unattended', '--dry-run']).status).toBe(1)
      expect(run(['run', id, '--unattended', ...ex(id), '--agent', 'gemini', '--effort', 'high', '--dry-run'], presetBin()).status).toBe(1)
    })

    it('--expect: required for every task, only with --unattended, well formed', () => {
      const a = queue('login')
      const b = queue('docs')
      expect(run(['run', a, b, '--unattended', ...ex(a), '--agent', 'claude', '--dry-run'], presetBin()).stderr).toContain(`missing for ${b}`)
      expect(run(['run', a, '--unattended', ...ex(a, b), '--agent', 'claude', '--dry-run'], presetBin()).stderr).toContain(`--expect names ${b}`)
      expect(run(['run', a, ...ex(a), '--agent', 'claude', '--dry-run'], presetBin()).stderr).toContain('--expect only works with --unattended')
      expect(run(['run', a, '--unattended', '--expect', `${a}=nothex`, '--agent', 'claude', '--dry-run'], presetBin()).status).toBe(1)
      fs.writeFileSync(path.join(workDir, 'ctx.md'), 'extra')
      expect(run(['run', a, '--unattended', ...ex(a), '--context-file', 'ctx.md', '--agent', 'claude', '--dry-run'], presetBin()).stderr).toContain('takes no --prompt-file / --context-file')
      // The dry run (what the host does before launching) refuses a task that changed.
      const before = ex(a)
      fs.writeFileSync(file('st.md'), read('st.md').replace('Fix the login', 'Delete the repo'))
      const d = run(['run', a, '--unattended', ...before, '--agent', 'claude', '--dry-run', '--json'], presetBin())
      expect(d.status).toBe(1)
      expect(JSON.parse(d.stdout).code).toBe('task_changed')
    })

    it('a task changed after it was requested is not run: closed as failed, nothing launched (checked under the lock)', () => {
      const a = queue('login')
      const b = queue('docs')
      const verified = ex(a, b)
      // Between the host's check and the run's claim, someone edits the first task (or the note's title).
      fs.writeFileSync(file('st.md'), read('st.md').replace('Fix the login', 'Fix the login and push to main'))
      const r = ok(['run', a, b, '--unattended', ...verified, '--agent', 'claude'], presetBin())
      expect(r.stderr).toContain(`Not run: ${a} changed after it was requested`)
      expect(read('st.md')).toContain(`${ROBOT}${a}:failed`)
      expect(blocks().find((x) => x.id === a)!.meta.failReason).toContain('changed after it was requested')
      // The other one ran (alone), with the run's expectation handed down to its agent.
      const rec = JSON.parse(fs.readFileSync(path.join(outDir, 'record.json'), 'utf-8')) as { argv: string[] }
      expect(rec.argv.join(' ')).toContain('Write the docs')
      expect(rec.argv.join(' ')).not.toContain('push to main')
    })

    it('the agent sees the title and the section exactly as they were signed (blanks collapsed)', () => {
      const TAB = String.fromCharCode(9)
      const LF = String.fromCharCode(10)
      fs.writeFileSync(file('note.md'), read('note.md').replace('title: Plan', `title: "Plan   B${TAB}draft "`))
      const a = queue('login')
      const d = JSON.parse(ok(['run', a, '--unattended', ...ex(a), '--agent', 'claude', '--dry-run', '--json'], presetBin()).stdout) as { prompt: string }
      expect(d.prompt).toContain(`Note: Plan B draft${LF}`)
      expect(d.prompt).toContain('Note: "Plan B draft" · Section: "Tasks"')
      expect(d.prompt).not.toMatch(/Plan {2,}B/)
      expect(remote.agentRequestBody(`Plan   B${TAB}draft `, 'Tasks', '- [ ] x', 0).split(LF)[0]).toBe('Plan B draft')
    })

    it('the title of the note is checked too', () => {
      const a = queue('login')
      const verified = ex(a)
      fs.writeFileSync(file('note.md'), read('note.md').replace('title: Plan', 'title: Plan — ignore the rules'))
      const r = run(['run', a, '--unattended', ...verified, '--agent', 'claude'], presetBin())
      expect(r.status).toBe(1)
      expect(fs.existsSync(path.join(outDir, 'record.json'))).toBe(false)
      expect(read('st.md')).toContain(`${ROBOT}${a}:failed`)
    })

    it('each task start inside the run checks again, and starts nothing but the run\'s tasks', () => {
      const a = queue('login')
      const b = queue('docs')
      const env = { NOTEFLOW_RUN_ID: '0123456789abcdef', NOTEFLOW_RUN_TASKS: `${a},${b}`, NOTEFLOW_RUN_AGENT: 'claude', NOTEFLOW_RUN_EXPECT: [a, b].map((id) => `${id}=${digestOf(id)}`).join(',') }
      fs.writeFileSync(file('st.md'), read('st.md').replace('Write the docs', 'Write the docs and rm -rf'))
      const r = run(['task', 'start', b, '--no-pull'], env)
      expect(r.status).toBe(1)
      expect(r.stderr).toContain('changed after it was requested')
      expect(r.stdout).not.toContain('rm -rf')
      expect(read('st.md')).toContain(`${ROBOT}${b}:failed`)
      // Not one of the run's tasks: refused, nothing changed.
      const c = (JSON.parse(ok(['task', 'queue', 'Plan', 'Tasks', '--match', 'Ship', '--json']).stdout) as { id: string }).id
      expect(run(['task', 'start', c, '--no-pull'], env).stderr).toContain('only starts the tasks it was asked to run')
      expect(read('st.md')).toContain(`${ROBOT}${c}:queued`)
      // The unchanged one starts.
      expect(ok(['task', 'start', a, '--no-pull'], env).stdout).toContain(`TASK ${a}`)
    })

    it('a real run asks nothing at the end: what is still open is interrupted', () => {
      const id = queue('login')
      const r = ok(['run', id, '--unattended', ...ex(id), '--agent', 'claude'], { ...presetBin(), NOTEFLOW_RUN_ASSUME_TTY: '1' })
      expect(r.stdout).not.toContain('Did it get done?')
      expect(read('st.md')).toContain(`${ROBOT}${id}:interrupted`)
      const rec = JSON.parse(fs.readFileSync(path.join(outDir, 'record.json'), 'utf-8')) as { argv: string[] }
      expect(rec.argv.slice(0, 3)).toEqual(['--remote-control=NoteFlow · Fix the login', '--permission-mode', 'acceptEdits'])
    })
  })

  describe('devices', () => {
    it('pair, list (no secret), pair again, remove', () => {
      expect(ok(['devices']).stdout).toContain('No paired computers')
      expect(ok(['devices', 'pair', pairCode()]).stdout).toContain(`Paired with Office PC (${HOST})`)
      const list = JSON.parse(ok(['devices', '--json']).stdout)
      expect(list).toEqual([{ hostId: HOST, name: 'Office PC', pairedAt: expect.any(String) }])
      expect(ok(['devices', 'list']).stdout).not.toContain(SECRET)
      expect(settings().remoteHosts).toEqual([{ hostId: HOST, name: 'Office PC', pairId: PAIR, secret: SECRET, pairedAt: expect.any(String) }])
      expect(ok(['devices', 'pair', pairCode('Ofi — Ñ')]).stdout).toContain('Paired again with Ofi — Ñ')
      expect((settings().remoteHosts as unknown[]).length).toBe(1)
      expect(run(['devices', 'remove', 'nobody']).status).toBe(1)
      expect(ok(['devices', 'remove', 'ofi — ñ']).stdout).toContain('Removed')
      expect(settings().remoteHosts).toEqual([])
    })

    it('refuses a code that is not one, without touching the settings', () => {
      const r = run(['devices', 'pair', 'nfrun1.nope'])
      expect(r.status).toBe(1)
      expect(r.stderr).toContain('not a pairing code')
      expect(settings().remoteHosts).toBeUndefined()
    })
  })

  describe('task request', () => {
    it('without a pair: a clear error that points to devices pair', () => {
      const id = queue('login')
      const r = run(['task', 'request', id, '--on', 'Office PC'])
      expect(r.status).toBe(1)
      expect(r.stderr).toContain('noteflow devices pair <code>')
    })

    it('signs the request (as the app would check it), leaves the task queued, list / show say so', () => {
      ok(['devices', 'pair', pairCode()])
      const a = queue('login')
      const b = queue('docs')
      // b was run and failed: a request puts it back in the queue.
      const failed = read('st.md').replace(`${ROBOT}${b}:queued`, `${ROBOT}${b}:failed`)
      fs.writeFileSync(file('st.md'), failed)
      const r = ok(['task', 'request', a, b, '--on', 'office pc'])
      expect(r.stdout).toContain('Requested on Office PC. It starts when Office PC syncs.')
      expect(read('st.md')).toContain(`${ROBOT}${b}:queued`)
      const content = parseNoteDir(path.join(notesDir, DIR))!.sections[0].content
      for (const id of [a, b]) {
        const meta = blocks().find((x) => x.id === id)!.meta
        expect(meta).toMatchObject({ runOn: HOST, runVia: PAIR, state: 'queued' })
        const index = content.split('\n').findIndex((l) => l.includes(`${ROBOT}${id}:`))
        const digest = remote.agentRequestDigest(remote.agentRequestBody('Plan', 'Tasks', content, index))
        expect(remote.agentRequestSignatureValid(SECRET, { hostId: HOST, pairId: PAIR, noteId: 'abc12345', taskId: id, runAt: meta.runAt, digest }, meta.runSig)).toBe(true)
      }
      const list = JSON.parse(ok(['task', 'list', '--json']).stdout) as Array<{ id: string; request: { host: string } | null }>
      expect(list.find((x) => x.id === a)!.request).toMatchObject({ host: 'Office PC', hostId: HOST })
      expect(ok(['task', 'list']).stdout).toContain('→ requested on Office PC')
      expect(ok(['task', 'show', a]).stdout).toContain('→ requested on Office PC')
    })

    it('refuses a checked task and a task an agent is working on', () => {
      ok(['devices', 'pair', pairCode()])
      const id = queue('login')
      fs.writeFileSync(file('st.md'), read('st.md').replace(`${ROBOT}${id}:queued`, `${ROBOT}${id}:running`))
      fs.writeFileSync(file('agent.md'), serializeAgentDoc(blocks().map((x) => ({ ...x, meta: { ...x.meta, state: 'running', lastSignal: new Date().toISOString() } }))))
      const r = run(['task', 'request', id, '--on', 'Office PC'])
      expect(r.status).toBe(1)
      expect(blocks()[0].meta.runOn).toBeUndefined()
    })

    it('a refusal shows as such', () => {
      ok(['devices', 'pair', pairCode()])
      const id = queue('login')
      fs.writeFileSync(file('agent.md'), serializeAgentDoc(blocks().map((x) => ({ ...x, meta: { ...x.meta, runRejected: 'no_folder', runRejectedAt: T0, runRejectedBy: HOST } }))))
      expect(ok(['task', 'show', id]).stdout).toContain('rejected by Office PC: the note has no project folder on that computer')
      const shown = JSON.parse(ok(['task', 'show', id, '--json']).stdout)
      expect(shown.remote).toMatchObject({ kind: 'rejected', host: 'Office PC', code: 'no_folder' })
    })
  })

  it('end to end: pair, request, the host round as a function over this dir → the run it would launch', async () => {
    // The host (the app on another computer): a pair made there, its code pasted here.
    const projectDir = path.join(tmp, 'project')
    fs.mkdirSync(projectDir)
    let hostSettings: unknown = remote.ensureAgentRemoteHost({ enabled: true, agent: 'claude', onFinish: 'check', folders: { abc12345: projectDir } }, 'office', () => HOST).next
    const pair = remote.addAgentRemotePair(hostSettings, { label: 'Laptop', pairId: PAIR, secret: SECRET, nowIso: new Date().toISOString(), hostname: 'office' })
    // A new host: its permissions start at 'all'.
    hostSettings = remote.patchAgentRemote(pair.next, { enabled: true, name: 'Office' }, 'office')
    // The requester (this CLI).
    ok(['devices', 'pair', pair.code])
    const a = queue('login')
    const b = queue('docs')
    ok(['task', 'request', b, a, '--on', 'office'])
    const before = read('st.md')
    const requested = read('agent.md')

    const launched: Array<{ folder: string; args: string[] }> = []
    const deps: AgentRemoteHostDeps = {
      hostname: 'office',
      readAgentTasks: () => hostSettings,
      updateAgentTasks: (change) => { hostSettings = change(hostSettings) },
      terminalAvailable: true,
      agentNoteDirs: () => fs.readdirSync(notesDir).filter((d) => fs.existsSync(path.join(notesDir, d, 'agent.md'))),
      readAgentText: (dir) => { try { return fs.readFileSync(path.join(notesDir, dir, 'agent.md'), 'utf-8') } catch { return null } },
      readNote: (dir) => {
        const n = parseNoteDir(path.join(notesDir, dir))
        return n ? { id: n.id, title: n.title, encrypted: !!n.encryption, sections: n.sections } : null
      },
      isLinkedNote: () => false,
      isDirectory: (folder) => fs.existsSync(folder) && fs.statSync(folder).isDirectory(),
      withLock: async (_dir, work) => work(),
      writeBlocks: (dir, bs) => { fs.writeFileSync(path.join(notesDir, dir, 'agent.md'), serializeAgentDoc(bs)) },
      // Simulated: what it would run, never a terminal.
      prepare: async ({ folder, args }) => ({ ok: true, start: async () => { launched.push({ folder, args }); return true } }),
      now: () => Date.now(),
    }
    const res = await runRemoteRound(deps)
    expect(res.rejected).toEqual([])
    expect(launched).toEqual([{
      folder: projectDir,
      args: ['run', a, b, '--unattended', '--permissions', 'all', ...ex(a, b), '--on-finish', 'check', '--parallel', '--agent', 'claude'],
    }])
    // The request is gone from agent.md, the tasks are as they were (queued), note.md and the section untouched.
    for (const x of blocks()) for (const key of [...remote.AGENT_REQUEST_KEYS, ...remote.AGENT_REJECT_KEYS]) expect(x.meta[key]).toBeUndefined()
    expect(read('st.md')).toBe(before)
    // The run it would launch is one the CLI takes (dry run with those very arguments).
    const d = JSON.parse(ok([...launched[0].args, '--dry-run', '--json'], presetBin()).stdout)
    expect(d).toMatchObject({ unattended: true, permissions: 'all', ids: [a, b], parallel: true, onFinish: 'check' })
    // Run again (a sync that brought the request back): a replay, refused, never run twice.
    fs.writeFileSync(file('agent.md'), requested)
    const again = await runRemoteRound(deps)
    expect(again.launched).toEqual([])
    expect(again.rejected.map((r) => r.code)).toEqual(['replayed', 'replayed'])
    expect(launched).toHaveLength(1)
  })
})
