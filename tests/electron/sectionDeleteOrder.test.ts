// The structure of a note folder across devices: a section is deleted first and
// the note.md that drops it goes up after (sectionDeletesAwaited), and a section
// that a remote note.md drops stays listed only with proof that an edit beat the
// deletion (keepAliveSections, through planThreeWayDir) — on both backends.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { hashForBase, ownSectionDeletions, planThreeWayDir, revivedChanges, revivedSettledBy, sectionDeletesAwaited } from '../../electron/cloudSyncLogic'
import { cliDeletionStands } from '../../electron/diskBases'
import { planGithubDirMerge } from '../../electron/githubMerge'
import { gitBlobSha } from '../../electron/mirrorPlan'
import { serializeNoteFolder, NOTE_MD, type DiskNote } from '../../electron/noteFormat'

const DIR = 'plan-abc12345'
const ANCHOR = `${DIR}/${NOTE_MD}`
const T1 = '2026-11-20T10:00:00.000Z'
const T2 = '2026-11-21T10:00:00.000Z'
const NOW = '2026-11-22T10:00:00.000Z'

function folder(updated: string, sections: Record<string, string>, extra?: Partial<DiskNote>): Record<string, string> {
  const note: DiskNote = {
    id: 'abc12345', title: 'Plan', tags: [], created: T1, updated,
    sections: Object.entries(sections).map(([id, content]) => ({ id, name: id.toUpperCase(), content })), ...extra,
  }
  return Object.fromEntries(Object.entries(serializeNoteFolder(note, { preserveUpdated: true }).files).map(([f, c]) => [`${DIR}/${f}`, c]))
}

const cli = createRequire(import.meta.url)('../../cli/noteflow.js')
const listed = (anchor: string) => [...anchor.matchAll(/file: (\S+)/g)].map((m) => m[1])

describe('sectionDeletesAwaited: a note.md waits for the deletion of the sections it drops', () => {
  const anchor = folder(T2, { s1: 'a', s2: 'b' })[ANCHOR]
  const bases = [`${DIR}/s1.md`, `${DIR}/s2.md`, `${DIR}/s3.md`, ANCHOR, `${DIR}/agent.md`, 'other-x/s9.md']

  it('a section with a base, gone from the disk and not listed: awaited', () => {
    expect(sectionDeletesAwaited(DIR, anchor, bases, (rel) => rel !== `${DIR}/s3.md` && rel !== `${DIR}/agent.md`)).toEqual([`${DIR}/s3.md`])
  })

  it('nothing for a file still on disk, a listed one, agent.md or another note', () => {
    expect(sectionDeletesAwaited(DIR, anchor, bases, () => true)).toEqual([])
    expect(sectionDeletesAwaited(DIR, anchor, [`${DIR}/s1.md`, `${DIR}/agent.md`], () => false)).toEqual([])
  })

  it('never for an encrypted or unreadable note.md (encrypting goes note.md first)', () => {
    const enc = folder(T2, {}, { encryption: { v: 1, ct: 'x' } } as Partial<DiskNote>)[ANCHOR]
    expect(sectionDeletesAwaited(DIR, enc, bases, () => false)).toEqual([])
    expect(sectionDeletesAwaited(DIR, 'not a note.md', bases, () => false)).toEqual([])
  })
})

describe('a section stays listed against a remote note.md that drops it only with proof that an edit beat the deletion', () => {
  // Here: s1, s2 listed and on disk, at their bases. There: note.md without s2.
  const base = folder(T1, { s1: 'a', s2: 'b' })
  const remoteAnchor = folder(T2, { s1: 'a' })[ANCHOR]
  const bases = Object.fromEntries(Object.entries(base).map(([rel, c]) => [rel, { seq: 1, hash: hashForBase(rel, c) }]))
  const plan = (s2Row: { seq: number; content: string | null } | null) =>
    planThreeWayDir({
      dir: DIR,
      local: base,
      remote: [{ relPath: ANCHOR, seq: 9, content: remoteAnchor, updatedAtMs: Date.parse(T2) }, ...(s2Row ? [{ relPath: `${DIR}/s2.md`, ...s2Row, updatedAtMs: 0 }] : [])],
      bases,
      pendingUpserts: new Set(), staleUpserts: new Set(), copiedUpserts: new Set(), pendingDeletes: new Set(), nowIso: NOW,
    })
  const anchorOf = (p: ReturnType<typeof plan>) => p.writes.find((w) => w.relPath === ANCHOR)?.content ?? base[ANCHOR]

  it('Cloud: its row edited there since this base, or newer than that note.md → still listed, and note.md goes up', () => {
    for (const p of [plan({ seq: 8, content: 'b edited there' }), plan({ seq: 10, content: 'b' })]) {
      expect(listed(anchorOf(p))).toContain('s2.md')
      expect(p.upload).toContain(ANCHOR)
    }
  })

  it('Cloud: unchanged next to the note.md that drops it (a deletion on its way: note.md first, the file after) → dropped', () => {
    for (const p of [plan({ seq: 1, content: 'b' }), plan(null)]) expect(listed(anchorOf(p))).not.toContain('s2.md')
  })

  it('Cloud: its row a tombstone (the deletion did happen) → dropped', () => {
    const p = plan({ seq: 8, content: null })
    expect(p.removes).toContain(`${DIR}/s2.md`)
    expect(listed(anchorOf(p))).not.toContain('s2.md')
  })

  it('GitHub: the same through planGithubDirMerge (only the sha says it was edited)', () => {
    const files = (s2Remote: string | null) => [
      { path: ANCHOR, base: gitBlobSha(base[ANCHOR]), remote: { sha: gitBlobSha(remoteAnchor), content: remoteAnchor }, local: base[ANCHOR], localSha: gitBlobSha(base[ANCHOR]) },
      { path: `${DIR}/s1.md`, base: gitBlobSha('a'), remote: { sha: gitBlobSha('a'), content: 'a' }, local: 'a', localSha: gitBlobSha('a') },
      { path: `${DIR}/s2.md`, base: gitBlobSha('b'), remote: s2Remote === null ? null : { sha: gitBlobSha(s2Remote), content: s2Remote }, local: 'b', localSha: gitBlobSha('b') },
    ]
    const edited = planGithubDirMerge({ dir: DIR, files: files('b edited there'), nowIso: NOW })!
    expect(listed(edited.final[ANCHOR])).toContain('s2.md')
    expect(edited.final[`${DIR}/s2.md`]).toBe('b edited there')
    const unchanged = planGithubDirMerge({ dir: DIR, files: files('b'), nowIso: NOW })!
    expect(listed(unchanged.final[ANCHOR])).not.toContain('s2.md')
    const gone = planGithubDirMerge({ dir: DIR, files: files(null), nowIso: NOW })!
    expect(listed(gone.final[ANCHOR])).not.toContain('s2.md')
    expect(gone.final[`${DIR}/s2.md`]).toBeUndefined()
  })
})

describe('the proof an edit beat a deletion, kept by whoever wrote it back (BaseState.revived)', () => {
  const anchor = (files: string[]) => folder(T2, Object.fromEntries(files.map((f) => [f, 'x'])))[ANCHOR]
  it('marked when written back over a deletion; kept while the note.md is the one of then; cleared by a later one that lists it, or with the file gone', () => {
    const onDisk = () => true
    expect(revivedChanges({ dir: DIR, revived: {}, kept: [`${DIR}/s2.md`], remoteAnchor: anchor(['s1', 's2']), anchorBase: 'A1', onDisk })).toEqual({ mark: [`${DIR}/s2.md`], clear: [] })
    const marked = { [`${DIR}/s2.md`]: { anchor: 'A1' } }
    // The note.md that lists it is still the one of then: a deletion of it may be on its way.
    expect(revivedChanges({ dir: DIR, revived: marked, kept: [], remoteAnchor: anchor(['s1', 's2']), anchorBase: 'A1', onDisk }).clear).toEqual([])
    // One that drops it: kept (the planner keeps the section listed).
    expect(revivedChanges({ dir: DIR, revived: marked, kept: [], remoteAnchor: anchor(['s1']), anchorBase: 'A2', onDisk }).clear).toEqual([])
    expect(revivedChanges({ dir: DIR, revived: marked, kept: [], remoteAnchor: anchor(['s1', 's2']), anchorBase: 'A3', onDisk }).clear).toEqual([`${DIR}/s2.md`])
    expect(revivedChanges({ dir: DIR, revived: marked, kept: [], remoteAnchor: null, anchorBase: 'A3', onDisk: () => false }).clear).toEqual([`${DIR}/s2.md`])
  })

  it('the planner keeps a revived section listed against a note.md that drops it, even with no row of it in the batch (its own upload)', () => {
    const base = folder(T1, { s1: 'a', s2: 'b' })
    const bases = Object.fromEntries(Object.entries(base).map(([rel, c]) => [rel, { seq: 1, hash: hashForBase(rel, c) }]))
    const p = planThreeWayDir({
      dir: DIR, local: base, bases,
      remote: [{ relPath: ANCHOR, seq: 9, content: folder(T2, { s1: 'a' })[ANCHOR], updatedAtMs: Date.parse(T2) }],
      pendingUpserts: new Set(), staleUpserts: new Set(), copiedUpserts: new Set(), pendingDeletes: new Set(), nowIso: NOW,
      revived: new Set([`${DIR}/s2.md`]),
    })
    expect(listed(p.writes.find((w) => w.relPath === ANCHOR)?.content ?? base[ANCHOR])).toContain('s2.md')
  })

  it('an own note.md that lands listing a revived section settles its mark — not the very note.md it was set over (revivedSettledBy)', () => {
    const marks = { [`${DIR}/s2.md`]: { anchor: 'A1' }, [`${DIR}/s3.md`]: { anchor: 'A1' }, 'other-x/s2.md': { anchor: 'A1' } }
    const lists = anchor(['s1', 's2'])
    expect(revivedSettledBy(DIR, lists, 'A2', marks)).toEqual([`${DIR}/s2.md`])
    expect(revivedSettledBy(DIR, lists, 'A1', marks)).toEqual([])
    expect(revivedSettledBy(DIR, anchor(['s1']), 'A2', marks)).toEqual([])
    expect(revivedSettledBy(DIR, 'encryption: x', 'A2', marks)).toEqual([])
    for (const [content, at] of [[lists, 'A2'], [lists, 'A1'], [anchor(['s1', 's3']), 'A9']] as const) {
      expect(cli.revivedSettledBy(DIR, content, at, marks)).toEqual(revivedSettledBy(DIR, content, at, marks))
    }
  })

  it('whoever deleted a section does not settle its note.md as "only stamps" (ownSectionDeletions)', () => {
    const before = folder(T1, { s1: 'a', s2: 'b' })[ANCHOR]
    const now = folder(T2, { s1: 'a' })[ANCHOR]
    expect(ownSectionDeletions(DIR, before, now, () => false)).toEqual([`${DIR}/s2.md`])
    expect(ownSectionDeletions(DIR, before, now, () => true)).toEqual([]) // its deletion not confirmed: sectionDeletesAwaited's
  })
})

describe('a `noteflow delete` journaled by the CLI is not undone by the app — while the remote still is what it deletes (cliDeletionStands)', () => {
  it('stands while every file there is a version it deletes; not with another version or another file', () => {
    expect(cliDeletionStands({ 'd/note.md': 'a', 'd/s1.md': 'b' }, new Map([['d/note.md', 'a'], ['d/s1.md', 'b']]))).toBe(true)
    expect(cliDeletionStands({ 'd/note.md': 3, 'd/s1.md': 4 }, new Map([['d/s1.md', 4]]))).toBe(true)
    expect(cliDeletionStands({ 'd/note.md': 'a', 'd/s1.md': 'b' }, new Map([['d/s1.md', 'c']]))).toBe(false)
    expect(cliDeletionStands({ 'd/note.md': 3 }, new Map([['d/s9.md', 12]]))).toBe(false)
  })
})
