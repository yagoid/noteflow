// The section merge on seeded inputs, against generators that know the truth
// (lib/sectionModel.ts: checklists; lib/sectionShapes.ts: every shape of a note).
//
// (lib/sectionWild.ts: any lines at all, for what must never happen whatever they are;
// lib/sectionTables.ts: tables whose rows AND columns change; lib/sectionTwins.ts: tasks
// with the same text and another date, agent task, box or parent.)
//
// Never, on any seed: text lost, a 🤖 id twice, a box or an id on another line, a
// result that depends on which side is which, a different result in app and CLI,
// more marks by merging a result again, marks inside code / tables / drawings.
// Counted (and pinned on the default seeds): what no rule can tell from three
// texts — see "limits" in sectionMerge.test.ts.
//
//   SECTION_MERGE_CASES  seeds per generator (default 1500)
//   SECTION_MERGE_SEED   first one (default 1)
//   SECTION_MERGE_OUT    a report of the numbers
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import { mergeSectionText as appMerge, DEFAULT_SECTION_CONFLICT_LABELS as L, type SectionConflictLabels } from '../../electron/sectionMerge'
import { ROBOT, formatCase, genCase, judge, shrink, truthOf, type Case } from './lib/sectionModel'
import { genShape } from './lib/sectionShapes'
import { genWild, wildWords } from './lib/sectionWild'
import { genTable, misplaced, valuesIn } from './lib/sectionTables'
import { genCopies, genTwins, judgeTwins, twinsText } from './lib/sectionTwins'

const require = createRequire(import.meta.url)
const cli = require('../../cli/noteflow.js') as { mergeSectionText: typeof appMerge }
const SWAPPED: SectionConflictLabels = { local: L.remote, remote: L.local, end: L.end }

const N = Number(process.env.SECTION_MERGE_CASES || 1500)
const FIRST = Number(process.env.SECTION_MERGE_SEED || 1)
const PINNED = N === 1500 && FIRST === 1
const report: string[] = []

type Count = Record<string, number[]>
const add = (c: Count, key: string, seed: number) => { (c[key] ??= []).push(seed) }
const summary = (c: Count) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.length]))

const marksOf = (text: string) => text.split(/\r?\n/).filter((l) => /^>[ \t]*⚠/.test(l)).length
const idsOf = (text: string) => [...text.matchAll(new RegExp(`${ROBOT}([a-z0-9]{5}):`, 'gu'))].map((m) => m[1])

/** Counts common to both generators: what must never happen, and what is only counted ('~'). */
function check(c: Count, seed: number, base: string, local: string, remote: string) {
  const m = appMerge(base, local, remote)
  if (cli.mergeSectionText(base, local, remote).content !== m.content) add(c, 'app and CLI differ', seed)
  if (appMerge(base, remote, local, SWAPPED).content !== m.content) add(c, 'depends on the sides', seed)
  const again = [appMerge(base, m.content, remote), appMerge(base, local, m.content)]
  if (again.some((x) => x.content !== m.content)) add(c, '~not final', seed)
  if (again.some((x) => x.conflicts > 0)) add(c, '~merged again, a conflict', seed)
  const ids = idsOf(m.content)
  if (new Set(ids).size < ids.length) add(c, 'an agent id twice', seed)
  if (m.conflicts === 0 && marksOf(m.content) > Math.max(marksOf(base), marksOf(local), marksOf(remote))) add(c, 'marks without a conflict', seed)
  const two = appMerge(null, local, remote)
  if (cli.mergeSectionText(null, local, remote).content !== two.content) add(c, 'no base: app and CLI differ', seed)
  if (appMerge(null, remote, local, SWAPPED).content !== two.content) add(c, 'no base: depends on the sides', seed)
  if (appMerge(null, two.content, remote).content !== two.content || appMerge(null, local, two.content).content !== two.content) add(c, '~no base: not final', seed)
  const twoIds = idsOf(two.content)
  if (new Set(twoIds).size < twoIds.length) add(c, 'no base: an agent id twice', seed)
  return { m, two }
}

const never = (c: Count) => Object.fromEntries(Object.entries(c).filter(([k]) => !k.startsWith('~')))

describe('section merge — properties', () => {
  it(`checklists: ${N} seeds from ${FIRST}`, () => {
    const c: Count = {}
    let compatible = 0
    const classify = (x: Case, into: Count, seed: number) => {
      const t = truthOf(x)
      const { m, two } = check(into, seed, t.base, t.local, t.remote)
      const v = judge(t, m.content)
      if (t.compatible) {
        compatible++
        if (v.marks > 0) add(into, 'false conflict', seed)
        if (v.wrongContent) add(into, '~not the expected lines', seed)
        else if (v.wrong) add(into, '~another order', seed)
        if (v.dupLines.length) add(into, '~a line twice', seed)
      } else if (v.marks > 0) add(into, '~true conflicts with marks', seed)
      if (v.lost.length) add(into, 'text lost', seed)
      if (v.stolen.length) add(into, 'an attribute on another line', seed)
      const w = judge({ ...t, compatible: false }, two.content)
      if (w.lost.length) add(into, 'no base: text lost', seed)
      if (w.marks > 0) add(into, '~no base: marks', seed)
    }
    for (let seed = FIRST; seed < FIRST + N; seed++) classify(genCase(seed), c, seed)
    report.push(`checklists ${FIRST}…${FIRST + N - 1}: ${compatible} compatible ${JSON.stringify(summary(c))}`)
    for (const [k, seeds] of Object.entries(never(c))) {
      const min = shrink(genCase(seeds[0]), (x) => { const into: Count = {}; classify(x, into, 0); return k in into })
      const t = truthOf(min)
      report.push(`--- ${k}`, formatCase(min), appMerge(t.base, t.local, t.remote).content)
    }
    expect(never(c), report.join('\n')).toEqual({})
    if (PINNED) expect(summary(c)).toEqual(KNOWN_CHECKLISTS)
  }, 1_800_000)

  it(`every shape: ${N} seeds from ${FIRST}`, () => {
    const c: Count = {}
    let compatible = 0
    for (let seed = FIRST; seed < FIRST + N; seed++) {
      const t = genShape(seed)
      const { m, two } = check(c, seed, t.base, t.local, t.remote)
      if (t.compatible) {
        compatible++
        if (m.conflicts > 0) add(c, '~false conflict', seed)
        if (t.expected !== null && m.conflicts === 0 && m.content !== t.expected) add(c, '~not the expected text', seed)
      }
      const has = (text: string, w: string) => new RegExp(`(^|[^A-Za-z0-9])${w}([^A-Za-z0-9]|$)`).test(text)
      if (t.words.some((w) => !has(m.content, w))) add(c, 'text lost', seed)
      if (t.words.some((w) => !has(two.content, w))) add(c, 'no base: text lost', seed)
      const clean = broken(t.local).length === 0 && broken(t.remote).length === 0
      if (clean && broken(m.content, m.conflicts === 0).length) add(c, 'broken structure', seed)
      if (clean && broken(two.content, false).length) add(c, 'no base: broken structure', seed)
    }
    report.push(`shapes ${FIRST}…${FIRST + N - 1}: ${compatible} compatible ${JSON.stringify(summary(c))}`)
    for (const [k, seeds] of Object.entries(never(c))) {
      const t = genShape(seeds[0])
      report.push(`--- ${k} (seed ${seeds[0]}: ${t.opsL.join(' · ')} | ${t.opsR.join(' · ')})`, t.base, '--- local', t.local, '--- remote', t.remote, '--- result', appMerge(t.base, t.local, t.remote).content)
    }
    expect(never(c), report.join('\n')).toEqual({})
    if (PINNED) expect(summary(c)).toEqual(KNOWN_SHAPES)
  }, 1_800_000)

  it(`any lines at all: ${N} seeds from ${FIRST}`, () => {
    const c: Count = {}
    for (let seed = FIRST; seed < FIRST + N; seed++) {
      const t = genWild(seed)
      const m = appMerge(t.base, t.local, t.remote)
      expect(cli.mergeSectionText(t.base, t.local, t.remote), `seed ${seed}`).toEqual(m)
      if (appMerge(t.base, t.remote, t.local, SWAPPED).content !== m.content) add(c, 'depends on the sides', seed)
      const [wb, wl, wr, wm] = [t.base ?? '', t.local, t.remote, m.content].map(wildWords)
      const must = [...wl, ...wr].filter((w) => !wb.has(w) || (wl.has(w) && wr.has(w)))
      if (must.some((w) => !wm.has(w))) add(c, 'text lost', seed)
      const count = (text: string, id: string) => idsOf(text).filter((x) => x === id).length
      if (idsOf(m.content).some((id) => count(m.content, id) > Math.max(1, count(t.local, id), count(t.remote, id)))) add(c, 'an agent id more times', seed)
      if (appMerge(t.base, m.content, t.remote).content !== m.content || appMerge(t.base, t.local, m.content).content !== m.content) add(c, '~not final', seed)
    }
    report.push(`wild ${FIRST}…${FIRST + N - 1}: ${JSON.stringify(summary(c))}`)
    expect(never(c), report.join('\n')).toEqual({})
  }, 1_800_000)

  it(`tables: ${N} seeds from ${FIRST}`, () => {
    const c: Count = {}
    for (let seed = FIRST; seed < FIRST + N; seed++) {
      const t = genTable(seed)
      const { m } = check(c, seed, t.base, t.local, t.remote)
      if (m.conflicts > 0) add(c, '~conflicts', seed)
      const [vb, vl, vr, vm] = [t.base, t.local, t.remote, m.content].map(valuesIn)
      if ([...vl, ...vr].some((v) => !vb.includes(v) && !vm.includes(v))) add(c, 'a value lost', seed)
      if (m.conflicts === 0 && new Set(vm).size < vm.length) add(c, 'a value twice', seed)
      if (misplaced(t, m.content)) add(c, 'a value under another column or in another row', seed)
    }
    report.push(`tables ${FIRST}…${FIRST + N - 1}: ${JSON.stringify(summary(c))}`)
    for (const [k, seeds] of Object.entries(never(c))) {
      const t = genTable(seeds[0])
      report.push(`--- ${k} (seed ${seeds[0]})`, t.base, '--- local', t.local, '--- remote', t.remote, '--- result', appMerge(t.base, t.local, t.remote).content)
    }
    expect(never(c), report.join('\n')).toEqual({})
    if (PINNED) expect(summary(c)).toEqual(KNOWN_TABLES)
  }, 1_800_000)

  it(`tasks with one text: ${N} seeds from ${FIRST}`, () => {
    const c: Count = {}
    const of = (seed: number) => {
      const t = genTwins(seed)
      return { t, base: twinsText(t.base), local: twinsText(t.local), remote: twinsText(t.remote) }
    }
    for (let seed = FIRST; seed < FIRST + N; seed++) {
      const { t, base, local, remote } = of(seed)
      const { m } = check(c, seed, base, local, remote)
      if (m.conflicts > 0) add(c, '~conflicts', seed)
      for (const k of new Set(judgeTwins(t, m.content).map((x) => x.split(':')[0]))) add(c, k, seed)
    }
    report.push(`twins ${FIRST}…${FIRST + N - 1}: ${JSON.stringify(summary(c))}`)
    for (const [k, seeds] of Object.entries(never(c))) {
      const { t, base, local, remote } = of(seeds[0])
      const m = appMerge(base, local, remote)
      report.push(`--- ${k} (seed ${seeds[0]}: ${judgeTwins(t, m.content).join(' · ')})`, base, '--- local', local, '--- remote', remote, '--- result', m.content)
    }
    expect(never(c), report.join('\n')).toEqual({})
    if (PINNED) expect(summary(c)).toEqual(KNOWN_TWINS)
  }, 1_800_000)

  it(`one text several times, each side on another copy: ${N} seeds from ${FIRST}`, () => {
    const c: Count = {}
    for (let seed = FIRST; seed < FIRST + N; seed++) {
      const t = genCopies(seed)
      const { m } = check(c, seed, t.base, t.local, t.remote)
      if (m.conflicts > 0) add(c, 'false conflict', seed)
      if (t.expected !== null && m.content !== t.expected) add(c, m.content.split('\n').sort().join('\n') === t.expected.split('\n').sort().join('\n') ? '~another order' : '~not the expected text', seed)
    }
    report.push(`copies ${FIRST}…${FIRST + N - 1}: ${JSON.stringify(summary(c))}`)
    expect(never(c), report.join('\n')).toEqual({})
    if (PINNED) expect(summary(c)).toEqual(KNOWN_COPIES)
  }, 1_800_000)

  it('report', () => {
    if (process.env.SECTION_MERGE_OUT) fs.writeFileSync(process.env.SECTION_MERGE_OUT, `${report.join('\n')}\n`)
  })
})

/** Marks inside code / glued to a table, an unpaired drawing or fence, and (`boards`) a kanban board that is none any more. */
function broken(text: string, boards = true): string[] {
  const out: string[] = []
  const lines = text.split(/\r?\n/)
  let fence = ''
  let drawing = 0
  let board = false
  lines.forEach((l, i) => {
    const f = /^[ \t]*(`{3,})(.*)$/.exec(l)
    const mark = /^>[ \t]*⚠/.test(l)
    if (fence) {
      if (mark) out.push('a mark inside a code block')
      if (f && !f[2].trim()) fence = ''
      return
    }
    if (f && !f[2].includes('`')) fence = f[1]
    if (mark && (/^\|/.test(lines[i - 1] ?? '') || /^\|/.test(lines[i + 1] ?? ''))) out.push('a mark glued to a table')
    if (/^<!-- drawing/.test(l)) drawing++
    if (/^<!-- \/drawing/.test(l)) drawing--
    if (drawing < 0 || drawing > 1) out.push('drawing markers')
    if (!boards) return
    if (/^<!-- kanban/.test(l)) {
      if (board) out.push('a board inside a board')
      board = true
    } else if (/^<!-- \/kanban/.test(l)) {
      if (!board) out.push('a board closed twice')
      board = false
    } else if (board && l.trim() && !/^ {0,2}- |^[ \t]{3,}/.test(l)) out.push('not a board line')
  })
  if (fence) out.push('an open fence')
  if (board) out.push('an open board')
  return out
}

/** Pinned results of the default run (1500 seeds from 1): an improvement updates them on purpose, a worsening is a bug. */
const KNOWN_CHECKLISTS: Record<string, number> = { '~another order': 9, '~not the expected lines': 14, '~true conflicts with marks': 12, '~no base: marks': 473 }
const KNOWN_SHAPES: Record<string, number> = { '~not the expected text': 1 }
const KNOWN_TABLES: Record<string, number> = { '~conflicts': 397, '~merged again, a conflict': 4, '~not final': 4 }
const KNOWN_TWINS: Record<string, number> = { '~not final': 82, '~no base: not final': 5 }
const KNOWN_COPIES: Record<string, number> = { '~another order': 36 }
