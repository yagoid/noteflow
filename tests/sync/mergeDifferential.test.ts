// The section merge, on its own: the same seeded (base, local, remote) triples
// through the implementations that must give the same text —
//   app    electron/sectionMerge.ts  mergeSectionText
//   CLI    cli/noteflow.js           mergeSectionText (generated from it)
//   phone  noteflow-mobile/src/core/cloudSyncLogic.ts (read by path; skipped
//          when that checkout is not next to this one): still the line merge the
//          desktop had, lib/legacyLineMerge.ts — when it is ported, it must give
//          what the app gives (tests/sync/vectors/section-merge.json) and the
//          phone of the sync harness must use the new one
// — and, with the model of tests/sync/lib/mergeModel.ts (which KNOWS which
// lines each side touched), against the truth:
//   false conflict   the sides touched disjoint lines and gaps, and there is a ⚠️ block
//   silent duplicate no block, and a task id (or a line) is there twice
//   lost line        a line one side wrote, the other left alone, is gone
//   resurrected      a line one side deleted, the other left alone, is back
//
// Sizes: SYNC_DIFF_CASES (default 3000) seeds from SYNC_DIFF_SEED (default 1).
// The counts of the default run are pinned in KNOWN_MERGE: they only change on
// purpose, and down. What is left is of this generator alone, which edits a section
// line by line: an item inserted between a task and its continuation line takes the
// line (so it reads), and a task edited on one side keeps all its lines.
import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { mergeSectionText as appMerge } from '../../electron/cloudSyncLogic'
import { legacyLineMerge } from './lib/legacyLineMerge'
import { genCase, caseTruth, shrinkCase, formatCase, markerIdsIn, splitText, type MergeCase, type CaseTruth } from './lib/mergeModel'

const require = createRequire(import.meta.url)
const cli = require(process.env.SYNC_HARNESS_CLI || '../../cli/noteflow.js') as { mergeSectionText: Merge }

type Merge = (base: string | null, local: string, remote: string, labels?: { local: string; remote: string; end: string }) => { content: string; conflicts: number }
const LABELS = { local: '⚠️ L', remote: '⚠️ R', end: '⚠️ E' }
const N = Number(process.env.SYNC_DIFF_CASES || 3000)
const FIRST = Number(process.env.SYNC_DIFF_SEED || 1)
const OUT = path.join(os.tmpdir(), 'noteflow-sync-harness', `merge-${FIRST}-${N}.txt`)

/** Pinned result of the default run (3000 seeds from 1) on the current merge. */
export const KNOWN_MERGE = { falseConflict: 0, silentDuplicate: 7, lostLine: 0, resurrected: 37 }

function mobileRoot(): string | null {
  const candidates = [process.env.SYNC_HARNESS_MOBILE, path.resolve(__dirname, '../../../noteflow-mobile'), path.resolve(__dirname, '../../../../../../noteflow-mobile')]
  for (const c of candidates) if (c && fs.existsSync(path.join(c, 'src', 'core', 'cloudSyncLogic.ts'))) return c
  return null
}
const MOBILE = mobileRoot()

export type MergeProblem = 'falseConflict' | 'silentDuplicate' | 'lostLine' | 'resurrected'

/** What is wrong with the app's merge of a case, according to the model's truth. */
export function judgeCase(c: MergeCase, merge: Merge = appMerge): MergeProblem[] {
  const t: CaseTruth = caseTruth(c)
  if (t.ambiguous) return []
  const m = merge(t.base, t.local, t.remote, LABELS)
  const out = new Set<MergeProblem>()
  const result = splitText(m.content)
  const count = (lines: readonly string[], text: string) => lines.filter((l) => l === text).length
  const baseText = new Map(c.base.map((l) => [l.id, l.text]))
  if (t.disjoint && m.conflicts > 0) out.add('falseConflict')
  if (m.conflicts === 0) {
    const inputs = [splitText(t.base), splitText(t.local), splitText(t.remote)]
    const ids = result.flatMap(markerIdsIn)
    const dupId = ids.some((id, i) => ids.indexOf(id) !== i && inputs.every((ls) => ls.flatMap(markerIdsIn).filter((x) => x === id).length <= 1))
    const dupLine = result.some((l) => l.trim() !== '' && count(result, l) > 1 && count(result, l) > Math.max(...inputs.map((ls) => count(ls, l))))
    if (dupId || dupLine) out.add('silentDuplicate')
    for (const [mine, theirs] of [[t.L, t.R], [t.R, t.L]] as const) {
      for (const id of mine.deleted) {
        const text = baseText.get(id) as string
        if (!theirs.touched.has(id) && text.trim() !== '' && result.includes(text)) out.add('resurrected')
      }
    }
  }
  for (const [mine, theirs] of [[t.L, t.R], [t.R, t.L]] as const) {
    for (const line of mine.lines) {
      const wrote = mine.inserted.includes(line.id) || mine.edited.has(line.id)
      if (!wrote || theirs.touched.has(line.id) || line.text.trim() === '') continue
      if (!result.includes(line.text)) out.add('lostLine')
    }
  }
  return [...out]
}

describe('section merge — app, CLI and phone on the same seeded inputs', () => {
  it(`app = CLI on ${N} seeded triples (with a base and without)`, () => {
    const diverged: number[] = []
    for (let seed = FIRST; seed < FIRST + N; seed++) {
      const t = caseTruth(genCase(seed))
      for (const base of [t.base, null]) {
        const a = appMerge(base, t.local, t.remote, LABELS)
        const c = cli.mergeSectionText(base, t.local, t.remote, LABELS)
        if (a.content !== c.content || a.conflicts !== c.conflicts) diverged.push(seed)
      }
    }
    expect(diverged, `app and CLI merge differently on seeds ${diverged.slice(0, 20).join(' ')}`).toEqual([])
  }, 120_000)

  it.skipIf(!MOBILE)(`phone = the line merge before this one, on ${N} seeded triples (noteflow-mobile read by path)`, async () => {
    vi.doMock(path.join(MOBILE as string, 'node_modules/expo-crypto/build/Crypto.js'), () => ({
      getRandomValues: <T extends Uint8Array>(a: T) => globalThis.crypto.getRandomValues(a),
    }))
    const mob = (await import(/* @vite-ignore */ pathToFileURL(path.join(MOBILE as string, 'src/core/cloudSyncLogic.ts')).href)) as { mergeSectionText: Merge }
    const diverged: number[] = []
    for (let seed = FIRST; seed < FIRST + N; seed++) {
      const t = caseTruth(genCase(seed))
      for (const base of [t.base, null]) {
        const a = legacyLineMerge(base, t.local, t.remote, LABELS)
        const p = mob.mergeSectionText(base, t.local, t.remote, LABELS)
        if (a.content !== p.content || a.conflicts !== p.conflicts) diverged.push(seed)
      }
    }
    expect(diverged, `the phone merges differently on seeds ${diverged.slice(0, 20).join(' ')}`).toEqual([])
  })

  it(`against the truth: ${N} seeded triples (pinned counts)`, () => {
    const found: Record<MergeProblem, number[]> = { falseConflict: [], silentDuplicate: [], lostLine: [], resurrected: [] }
    const byKind = new Map<string, { n: number; bad: number }>()
    let disjoint = 0
    let judged = 0
    for (let seed = FIRST; seed < FIRST + N; seed++) {
      const c = genCase(seed)
      const t = caseTruth(c)
      if (t.ambiguous) continue
      judged++
      if (t.disjoint) disjoint++
      const problems = judgeCase(c)
      for (const p of problems) found[p].push(seed)
      if (c.labelsL.length === 1 && c.labelsR.length === 1 && t.disjoint) {
        const key = [c.labelsL[0], c.labelsR[0]].sort().join(' × ')
        const row = byKind.get(key) ?? { n: 0, bad: 0 }
        row.n++
        if (problems.includes('falseConflict')) row.bad++
        byKind.set(key, row)
      }
    }
    const lines: string[] = [`seeds ${FIRST}…${FIRST + N - 1}: ${judged} judged (unambiguous), ${disjoint} with the two sides on disjoint lines`]
    for (const [k, seeds] of Object.entries(found)) lines.push(`${k}: ${seeds.length}  (seeds ${seeds.slice(0, 12).join(' ')}${seeds.length > 12 ? ' …' : ''})`)
    lines.push('', 'false conflicts by pair of single operations (disjoint lines only):')
    for (const [k, row] of [...byKind].sort((a, b) => b[1].bad / b[1].n - a[1].bad / a[1].n)) {
      if (row.bad > 0) lines.push(`  ${k.padEnd(28)} ${row.bad}/${row.n}`)
    }
    lines.push('', 'minimal cases:')
    for (const [k, seeds] of Object.entries(found) as Array<[MergeProblem, number[]]>) {
      if (seeds.length === 0) continue
      const min = shrinkCase(genCase(seeds[0]), (c) => judgeCase(c).includes(k), 1500)
      const t = caseTruth(min)
      const m = appMerge(t.base, t.local, t.remote, LABELS)
      lines.push(`--- ${k} (seed ${seeds[0]})`, formatCase(min), `// result (${m.conflicts} conflict block(s)):`, ...splitText(m.content).map((l) => `//   ${l}`), '')
    }
    fs.mkdirSync(path.dirname(OUT), { recursive: true })
    fs.writeFileSync(OUT, lines.join('\n'))
    const counts = Object.fromEntries(Object.entries(found).map(([k, v]) => [k, v.length]))
    if (N === 3000 && FIRST === 1) expect(counts, lines.slice(0, 5).join('\n')).toEqual(KNOWN_MERGE)
  }, 120_000)
})
