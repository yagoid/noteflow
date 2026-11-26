// The structure of a note folder across devices: a section is deleted first and
// the note.md that drops it goes up after (sectionDeletesAwaited), and a section
// that a remote note.md drops stays listed only with proof that an edit beat the
// deletion (keepAliveSections, through planThreeWayDir) — on both backends.
import { describe, it, expect } from 'vitest'
import { hashForBase, planThreeWayDir, sectionDeletesAwaited } from '../../electron/cloudSyncLogic'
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
