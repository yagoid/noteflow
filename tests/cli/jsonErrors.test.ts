// With --json, every failure leaves exactly one JSON document on stdout (exit 1):
//  - an unknown section in a read-only lookup (get --section, read, path) is
//    { code: "section_not_found" } like in set / add --section;
//  - an ambiguous title is { code: "note_ambiguous", matches };
//  - any other error (history without Cloud, a usage error…) is { code: "error" }.
// Plus: `get --section <missing>` used to exit 0 (and its --json ignored the
// section), and `add "" --title X` blamed stdin instead of the empty text.
// Driven through the real CLI with NOTEFLOW_NOTES_DIR and the settings dir
// pointed at throwaway dirs — no sync session, nothing pushed anywhere.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const CLI = require.resolve('../../cli/noteflow.js')

const SPAWN_TIMEOUT = { timeout: 60_000 }

let tmp: string

type Run = { status: number; stdout: string; stderr: string }

function run(args: string[]): Run {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    encoding: 'utf-8',
    env: {
      ...process.env,
      APPDATA: path.join(tmp, 'config'),
      XDG_CONFIG_HOME: path.join(tmp, 'config'),
      NOTEFLOW_NOTES_DIR: path.join(tmp, 'notes'),
      NOTEFLOW_NO_APP_CHECK: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  return { status: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
}

function ok(args: string[]): Run {
  const r = run(args)
  expect(r.status, `${args.join(' ')}\n${r.stderr}`).toBe(0)
  return r
}

/** Exit 1 with exactly one JSON document on stdout; returns it. */
function jsonFailure(args: string[]): Record<string, unknown> {
  const r = run(args)
  expect(r.status, args.join(' ')).toBe(1)
  const lines = r.stdout.trim().split('\n')
  expect(lines, args.join(' ')).toHaveLength(1)
  return JSON.parse(lines[0])
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-json-errors-'))
  ok(['new', 'Project Alpha'])
  ok(['new', 'Project Beta'])
  ok(['add', 'hola', '--title', 'Project Alpha', '--section', 'Tasks', '--create'])
})
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }) })

describe('get --section', SPAWN_TIMEOUT, () => {
  it('a missing section is an error (it used to print nothing with exit 0)', () => {
    const r = run(['get', 'Project Alpha', '--section', 'Nope'])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('No section "Nope" in "Project Alpha". Sections: Note, Tasks.')
  })

  it('--json returns only that section (it used to return the whole note)', () => {
    const doc = JSON.parse(ok(['get', 'Project Alpha', '--section', 'tasks', '--json']).stdout)
    expect(doc.sections.map((s: { name: string }) => s.name)).toEqual(['Tasks'])
    expect(doc.sections[0].content).toBe('hola')
  })

  it('--json with a missing section → section_not_found', () => {
    const doc = jsonFailure(['get', 'Project Alpha', '--section', 'Tsks', '--json'])
    expect(doc).toMatchObject({ code: 'section_not_found', note: 'Project Alpha', section: 'Tsks', sections: ['Note', 'Tasks'] })
    expect(doc.suggestions).toContain('Tasks')
  })
})

describe('--json failures always leave JSON on stdout', SPAWN_TIMEOUT, () => {
  it('read / path with a missing section → section_not_found', () => {
    for (const cmd of ['read', 'path']) {
      const doc = jsonFailure([cmd, 'Project Alpha', 'Nope', '--json'])
      expect(doc, cmd).toMatchObject({ code: 'section_not_found', note: 'Project Alpha', section: 'Nope' })
    }
  })

  it('an ambiguous title → note_ambiguous with the folder names to pick from', () => {
    const doc = jsonFailure(['read', 'Project', '--json'])
    expect(doc.code).toBe('note_ambiguous')
    expect((doc.matches as { title: string; dirname: string }[]).map(m => m.title).sort()).toEqual(['Project Alpha', 'Project Beta'])
    expect(jsonFailure(['get', 'Project', '--json']).code).toBe('note_ambiguous')
  })

  it('same-named sections → section_ambiguous', () => {
    ok(['section', 'add', 'Project Alpha', 'Tasks'])
    const doc = jsonFailure(['read', 'Project Alpha', 'Tasks', '--json'])
    expect(doc).toMatchObject({ code: 'section_ambiguous', matches: ['Tasks#1', 'Tasks#2'] })
  })

  it('any other error (history without NoteFlow Cloud) → { error, code: "error" }', () => {
    const doc = jsonFailure(['history', 'Project Alpha', '--json'])
    expect(doc.code).toBe('error')
    expect(doc.error).toContain('NoteFlow Cloud')
  })
})

describe('add with an empty text argument', SPAWN_TIMEOUT, () => {
  it('says the text is empty — not that nothing arrived on stdin', () => {
    const r = run(['add', '', '--title', 'Project Alpha'])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain('The text to add is empty')
    expect(r.stderr).not.toContain('stdin in')
  })
})
