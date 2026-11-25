import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { emptySyncState, journalDropDeletes, journalRecord, localDirIsAtBase, parseSyncState, pruneShas, serializeSyncState } from '../../electron/syncState'

let dir: string
let file: string
let mod: typeof import('../../electron/syncStateFile')

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-state-'))
  file = path.join(dir, 'sync-state.json')
  vi.resetModules()
  mod = await import('../../electron/syncStateFile')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('state files', () => {
  it('written atomically (nothing left behind) with a copy, and read back', () => {
    mod.writeStateFile(file, '{"a":1}')
    expect(fs.readdirSync(dir).sort()).toEqual(['sync-state.json', 'sync-state.json.bak'])
    expect(mod.readStateFile(file)).toEqual({ raw: '{"a":1}', fromCopy: false })
  })

  it('the copy is read when the main file is truncated, not an object, or missing; neither → null', () => {
    mod.writeStateFile(file, '{"a":1}')
    for (const broken of ['{"a":', '[]', '', null]) {
      if (broken === null) fs.rmSync(file)
      else fs.writeFileSync(file, broken)
      expect(mod.readStateFile(file)).toEqual({ raw: '{"a":1}', fromCopy: true })
    }
    fs.writeFileSync(`${file}.bak`, '{')
    expect(mod.readStateFile(file)).toEqual({ raw: null, fromCopy: false })
  })

  it('the copy is refreshed once a minute, not on every write', () => {
    vi.useFakeTimers()
    mod.writeStateFile(file, '{"n":1}')
    mod.writeStateFile(file, '{"n":2}')
    expect(fs.readFileSync(`${file}.bak`, 'utf-8')).toBe('{"n":1}')
    vi.advanceTimersByTime(mod.STATE_BAK_INTERVAL_MS)
    mod.writeStateFile(file, '{"n":3}')
    expect(fs.readFileSync(`${file}.bak`, 'utf-8')).toBe('{"n":3}')
  })

  it('a state reset on purpose never comes back from the copy', () => {
    mod.writeStateFile(file, '{"old":1}')
    mod.writeStateFile(file, '{"new":1}', { fresh: true })
    fs.rmSync(file)
    expect(mod.readStateFile(file).raw).toBe('{"new":1}')
  })
})

describe('what the disk held (SyncJournalOp.disk)', () => {
  it('kept through a re-record without it, replaced by a newer one, round-trips; never on an upsert', () => {
    const state = emptySyncState()
    journalRecord(state, 'd/s1.md', 'delete', 't', { disk: { 'd/s1.md': 'A' } })
    journalRecord(state, 'd/s1.md', 'delete', 't')
    expect(state.ops['d/s1.md'].disk).toEqual({ 'd/s1.md': 'A' })
    expect(journalRecord(state, 'd/s1.md', 'delete', 't', { disk: { 'd/s1.md': 'B' } })).toBe(true)
    journalRecord(state, 'd', 'deleteDir', 't', { disk: { 'd/note.md': 'N' } })
    journalRecord(state, 'e/s1.md', 'upsert', 't', { disk: { x: 'y' } })
    const back = parseSyncState(serializeSyncState(state))
    expect(back.ops.d.disk).toEqual({ 'd/note.md': 'N' })
    expect(back.ops['e/s1.md'].disk).toBeUndefined()
    expect(parseSyncState('{"ops":{"d":{"op":"deleteDir","disk":{"a":1,"b":"B"}}}}').ops.d.disk).toEqual({ b: 'B' })
  })
})

describe('journalDropDeletes (the journal comes from the copy)', () => {
  it('drops the deletions with the bases of what they would delete, so that it is downloaded again; keeps uploads and what it is told', () => {
    const state = emptySyncState()
    journalRecord(state, 'a', 'deleteDir', 't')
    journalRecord(state, 'b/s1.md', 'delete', 't')
    journalRecord(state, 'c/s1.md', 'delete', 't')
    journalRecord(state, 'd/s1.md', 'upsert', 't')
    state.shas = { 'a/note.md': '1', 'a/s1.md': '2', 'ab/note.md': '3', 'b/note.md': '4', 'b/s1.md': '5', 'c/s1.md': '6' }
    state.bases = { 'a/note.md': { seq: 1, hash: 'h' }, 'b/s1.md': { seq: 2, hash: 'h' }, 'c/s1.md': { seq: 3, hash: 'h' } }
    expect(journalDropDeletes(state, (rel) => rel === 'c/s1.md')).toBe(true)
    expect(Object.keys(state.ops)).toEqual(['c/s1.md', 'd/s1.md'])
    expect(Object.keys(state.shas)).toEqual(['ab/note.md', 'b/note.md', 'c/s1.md'])
    expect(Object.keys(state.bases)).toEqual(['c/s1.md'])
  })
})

describe('localDirIsAtBase / pruneShas', () => {
  it('only when every file is exactly its base', () => {
    const state = emptySyncState()
    state.shas = { 'd/note.md': 'A', 'd/s1.md': 'S' }
    expect(localDirIsAtBase(state, { 'd/note.md': 'A', 'd/s1.md': 'S' })).toBe(true)
    expect(localDirIsAtBase(state, { 'd/note.md': 'A', 'd/s1.md': 'S2' })).toBe(false)
    expect(localDirIsAtBase(state, { 'd/note.md': 'A', 'd/new.md': 'X' })).toBe(false)
    expect(localDirIsAtBase(state, { 'd/note.md': 'A', 'd/s1.md': null })).toBe(false)
    expect(localDirIsAtBase(state, {})).toBe(false)
    expect(localDirIsAtBase(emptySyncState(), { 'd/note.md': 'A' })).toBe(false)
    expect(localDirIsAtBase(state, { 'd/note.md': 'A', 'd/s1.md': 'C' }, (rel) => (rel === 'd/s1.md' ? 'C' : undefined))).toBe(true)
  })

  it('pruneShas keeps what it is told is still needed', () => {
    const state = emptySyncState()
    state.shas = { 'gone/note.md': 'G', 'here/note.md': 'H', 'listed/note.md': 'L' }
    pruneShas(state, new Set(['listed/note.md']), (rel) => rel.startsWith('here/'))
    expect(Object.keys(state.shas)).toEqual(['here/note.md', 'listed/note.md'])
  })
})
