// `noteflow group …` / `folder …` write groups.json and folders.json under the
// file's lock — the one the app's pulls and the CLI's merges plan and write them
// under — and atomically (review P1, 5): with the lock held by another process
// they write nothing; they never leave a temp file behind.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const CLI = require.resolve('../../cli/noteflow.js')

let tmp = ''
let notesDir = ''
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nf-metadata-writes-'))
  notesDir = path.join(tmp, 'notes')
  fs.mkdirSync(notesDir, { recursive: true })
  fs.writeFileSync(path.join(notesDir, 'groups.json'), JSON.stringify([{ id: 'g1', name: 'Uno', color: '--accent', order: 0 }], null, 2))
})
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

function run(args: string[], env: Record<string, string> = {}) {
  return spawnSync(process.execPath, [CLI, ...args], {
    encoding: 'utf-8',
    cwd: tmp,
    env: {
      ...process.env,
      APPDATA: path.join(tmp, 'config'),
      XDG_CONFIG_HOME: path.join(tmp, 'config'),
      HOME: tmp,
      USERPROFILE: tmp,
      NOTEFLOW_NOTES_DIR: notesDir,
      NOTEFLOW_NO_APP_CHECK: '1',
      ...env,
    },
  })
}

const lockFile = (rel: string) => path.join(tmp, 'config', 'noteflow', 'agent-locks', `${encodeURIComponent(rel)}.lock`)
const hold = (rel: string) => {
  fs.mkdirSync(path.dirname(lockFile(rel)), { recursive: true })
  fs.writeFileSync(lockFile(rel), JSON.stringify({ host: os.hostname(), token: 'someone-else', pid: process.pid, at: new Date().toISOString() }))
}

describe('root metadata writes of the CLI', () => {
  it('with the lock of groups.json held by another process, `group create` / `group delete` write nothing', () => {
    const before = fs.readFileSync(path.join(notesDir, 'groups.json'), 'utf-8')
    hold('groups.json')
    for (const args of [['group', 'create', 'Dos'], ['group', 'delete', 'Uno', '--yes']]) {
      const r = run(args, { NOTEFLOW_AGENT_LOCK_WAIT_MS: '300' })
      expect(r.status, r.stderr).toBe(1)
      expect(r.stderr).toContain('nothing was written')
      expect(fs.readFileSync(path.join(notesDir, 'groups.json'), 'utf-8')).toBe(before)
    }
    fs.rmSync(lockFile('groups.json'))
    hold('folders.json')
    const r = run(['folder', 'create', 'Carpeta', '--group', 'Uno'], { NOTEFLOW_AGENT_LOCK_WAIT_MS: '300' })
    expect(r.status, r.stderr).toBe(1)
    expect(fs.existsSync(path.join(notesDir, 'folders.json'))).toBe(false)
  })

  it('free: they write, release the locks and leave no temp file', () => {
    expect(run(['group', 'create', 'Dos']).status).toBe(0)
    expect(run(['folder', 'create', 'Carpeta', '--group', 'Dos']).status).toBe(0)
    expect(run(['folder', 'rename', 'Carpeta', 'Otra']).status).toBe(0)
    expect(run(['group', 'delete', 'Dos', '--yes']).status).toBe(0)
    expect(JSON.parse(fs.readFileSync(path.join(notesDir, 'groups.json'), 'utf-8')).map((g: { name: string }) => g.name)).toEqual(['Uno'])
    expect(JSON.parse(fs.readFileSync(path.join(notesDir, 'folders.json'), 'utf-8'))).toEqual([])
    expect(fs.readdirSync(notesDir).sort()).toEqual(['folders.json', 'groups.json'])
    expect(fs.existsSync(lockFile('groups.json')) || fs.existsSync(lockFile('folders.json'))).toBe(false)
  })
})
