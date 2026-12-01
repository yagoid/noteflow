// The sync's merge and agent tasks (mergeSectionText, electron/sectionMerge.ts and
// its generated copy in cli/noteflow.js). The bug it first fixed (2026-11-21): an
// agent ran `noteflow task start` → `report` → `finish` while the desktop app, open
// on the same notes dir, synced on its own; the pull after `finish` found the
// task's line changed on both sides and kept BOTH versions between ⚠️ markers:
//     - [x] <text> 🤖9qi5t:done        (this machine)
//     - [ ] <text> 🤖9qi5t:running     (already synced)
// — a task id on two lines, which no `noteflow task` command accepts. The box,
// the marker and the text of a task are three separate merges: the side that
// changed one wins it; both → the state further along (box: ticked); only the
// text written differently on both sides is a conflict, with the id on one line.
// Every case runs on the app's code and on the CLI's.
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { mergeSectionText, DEFAULT_SECTION_CONFLICT_LABELS as L } from '../../electron/cloudSyncLogic'

const require = createRequire(import.meta.url)
const cli = require('../../cli/noteflow.js')

const ROBOT = '\u{1F916}'
const DUE = '\u{1F4C5}'
const ID = '9qi5t'
const task = (state: string, checked = false, text = 'Fix the sync', id = ID) => `- [${checked ? 'x' : ' '}] ${text} ${ROBOT}${id}:${state}`
const section = (...lines: string[]) => ['- [ ] before', ...lines, '- [ ] after'].join('\n')
/** A conflict block: the versions in an order of their own (the same on every device), each under its label. */
const block = (local: string[], remote: string[]) => {
  const halves = [[`> ${L.local}`, '', ...local, ''], [`> ${L.remote}`, '', ...remote, '']]
  const text = (lines: string[]) => lines.join('\n').replace(/^- \[[ x]\]|[ ]\u{1F916}\S+$/gmu, '')
  return [...(text(local) <= text(remote) ? halves : halves.reverse()).flat(), `> ${L.end}`]
}

type Merge = (base: string | null, local: string, remote: string) => { content: string; conflicts: number }

const MERGES: Array<[string, Merge]> = [
  ['app', (b, l, r) => mergeSectionText(b, l, r)],
  ['CLI', (b, l, r) => cli.mergeSectionText(b, l, r)],
]
for (const [name, merge] of MERGES) {
  describe(`mergeSectionText — the same agent task changed on both sides (${name})`, () => {
    const local = section(task('done', true))
    const remote = section(task('running'))

    it('the real case: done here, running already synced → done, one line, no conflict', () => {
      // …with the base still at `queued` (the diff3 path),
      expect(merge(section(task('queued')), local, remote)).toEqual({ content: local, conflicts: 0 })
      // …with no base content (the two-way union),
      expect(merge(null, local, remote)).toEqual({ content: local, conflicts: 0 })
      // …and with the base at `running` (only this side changed: plain diff3).
      expect(merge(remote, local, remote)).toEqual({ content: local, conflicts: 0 })
      // The line appears once, and no marker of a conflict is written.
      for (const base of [section(task('queued')), null, remote]) {
        const { content } = merge(base, local, remote)
        expect(content.split('\n').filter((l) => l.includes(`${ROBOT}${ID}:`))).toEqual([task('done', true)])
        expect(content).not.toContain('⚠️')
      }
    })

    it('the other way round: running here, done already synced → the synced line wins', () => {
      expect(merge(section(task('queued')), remote, local)).toEqual({ content: local, conflicts: 0 })
      expect(merge(null, remote, local)).toEqual({ content: local, conflicts: 0 })
    })

    it('base = running but the line right above changed too (the app wrote it on the same disk): still clean', () => {
      // diff3 has no stable line between the two changes: one chunk, refined by
      // the two-way union — which used to see two versions of the task line.
      const base = ['- [ ] before', task('running'), '- [ ] after'].join('\n')
      const theirs = ['- [x] before', task('running'), '- [ ] after'].join('\n')
      const mine = ['- [x] before', task('done', true), '- [ ] after'].join('\n')
      expect(merge(base, mine, theirs)).toEqual({ content: mine, conflicts: 0 })
    })

    it('a restart is not undone: base and one side interrupted / failed / review, the other side running', () => {
      // The line above changed on both sides too, so diff3 has ONE chunk for the
      // two lines and the task line reaches the hunk rule — where the rank alone
      // would have put the old state back.
      for (const [old, checked] of [['interrupted', false], ['failed', false], ['review', false], ['done', true]] as const) {
        const lines = (first: string, t: string) => [first, t, '- [ ] after'].join('\n')
        const base = lines('- [ ] before', task(old, checked))
        const restarted = lines('- [x] before', task('running'))
        const untouched = lines('- [x] before', task(old, checked))
        // restarted here, the other device only checked the line above
        expect(merge(base, restarted, untouched)).toEqual({ content: restarted, conflicts: 0 })
        // …and the other way round
        expect(merge(base, untouched, restarted)).toEqual({ content: restarted, conflicts: 0 })
      }
    })

    it('without the base text nothing says who changed the line: the rank decides (known limit for a restart)', () => {
      const restarted = section(task('running'))
      const old = section(task('interrupted'))
      expect(merge(null, restarted, old)).toEqual({ content: old, conflicts: 0 })
      expect(merge(null, old, restarted)).toEqual({ content: old, conflicts: 0 })
    })

    it('the states are in one order on every device: queued < running < waiting < interrupted < review < failed < done < one it does not know', () => {
      const order = ['queued', 'running', 'waiting', 'interrupted', 'review', 'failed', 'done', 'paused-by-app']
      for (let lo = 0; lo < order.length; lo++) for (let hi = lo + 1; hi < order.length; hi++) {
        const [low, high] = [section(task(order[lo])), section(task(order[hi]))]
        for (const [a, b] of [[low, high], [high, low]]) {
          expect(merge(null, a, b)).toEqual({ content: high, conflicts: 0 })
          expect(merge(section(task('some-base')), a, b)).toEqual({ content: high, conflicts: 0 })
        }
      }
    })

    it('the box goes its own way: ticked on either side', () => {
      expect(merge(null, section(task('review', true)), section(task('review')))).toEqual({ content: section(task('review', true)), conflicts: 0 })
      expect(merge(null, section(task('failed')), section(task('done', true)))).toEqual({ content: section(task('done', true)), conflicts: 0 })
    })

    it('indentation, the bullet, annotations and a marker in the middle of the line come with their own change', () => {
      const at = (s: string, box: string) => section(`  * [${box}] T ${ROBOT}${ID}:${s} ${DUE}2026-12-01`)
      expect(merge(at('queued', ' '), at('done', 'X'), at('running', ' '))).toEqual({ content: at('done', 'X'), conflicts: 0 })
      const plain = section(`  * [ ] T ${ROBOT}${ID}:running`)
      expect(merge(plain, section(`- [ ] T ${ROBOT}${ID}:running`), section(`  * [ ] T ${DUE}2026-12-01 ${ROBOT}${ID}:running`)))
        .toEqual({ content: section(`- [ ] T ${DUE}2026-12-01 ${ROBOT}${ID}:running`), conflicts: 0 })
    })

    it('several task lines in one hunk: each pair settles on its own', () => {
      const a = (s: string, c = false) => task(s, c, 'Task A', 'aaaaa')
      const b = (s: string, c = false) => task(s, c, 'Task B', 'bbbbb')
      const base = section(a('queued'), b('queued'))
      const mine = section(a('done', true), b('running'))
      const theirs = section(a('running'), b('failed'))
      const merged = section(a('done', true), b('failed'))
      expect(merge(base, mine, theirs)).toEqual({ content: merged, conflicts: 0 })
      expect(merge(null, mine, theirs)).toEqual({ content: merged, conflicts: 0 })
    })

    it('both sides ADDED the task line (the base has none of it): kept once, not twice', () => {
      const base = section()
      expect(merge(base, local, remote)).toEqual({ content: local, conflicts: 0 })
    })

    it('CRLF sections and a final newline behave the same', () => {
      const crlf = (s: string) => `${s.replace(/\n/g, '\r\n')}\r\n`
      expect(merge(crlf(section(task('queued'))), crlf(local), crlf(remote))).toEqual({ content: crlf(local), conflicts: 0 })
      expect(merge(null, crlf(local), crlf(remote))).toEqual({ content: crlf(local), conflicts: 0 })
    })

    it('another task is another task: both lines, no conflict', () => {
      for (const base of [section(), null]) {
        const m = merge(base, section(task('done', true)), section(task('running', false, 'Write the docs', 'aaaaa')))
        expect(m).toEqual({ content: section(task('done', true), task('running', false, 'Write the docs', 'aaaaa')), conflicts: 0 })
      }
    })

    it('a box ticked on one side, the marker gone on the other: both, with a base; without one the marked line', () => {
      expect(merge(section(task('running')), section(task('running', true)), section('- [ ] Fix the sync'))).toEqual({ content: section('- [x] Fix the sync'), conflicts: 0 })
      expect(merge(null, section(task('running')), section('- [x] Fix the sync'))).toEqual({ content: section(task('running', true)), conflicts: 0 })
    })

    it('a detail added below on one side, the state on the other', () => {
      expect(merge(section(task('queued')), section(task('done', true), '  - a detail'), section(task('running'))))
        .toEqual({ content: section(task('done', true), '  - a detail'), conflicts: 0 })
    })

    it('the text written differently on both sides is a conflict of that line alone: the id and the state on one version', () => {
      const base = section(task('running'))
      const m = merge(base, section(task('done', true, 'Fix the sync, and the docs')), section(task('running', false, 'Fix the whole sync')))
      const out = (l: string[], r: string[]) => ['- [ ] before', '', ...block(l, r), '', '- [ ] after'].join('\n')
      expect(m).toEqual({ content: out([task('done', true, 'Fix the sync, and the docs')], ['- [x] Fix the whole sync']), conflicts: 1 })
    })
  })
}

for (const [name, merge] of MERGES) {
  describe(`mergeSectionText — an agent task's text edited on one side, its state on the other (${name})`, () => {
    // The real case (2026-11-22, QA with two devices on a GitHub repo): the
    // CLI started the task (running) and pushed; the app edited its text and
    // pushed; the CLI, without a pull, ran `task ask` (waiting) — its push
    // merged and left the line twice between ⚠️ markers (new state + old
    // text, old state + new text), the same id on both.
    const OLD = 'Escribir las notas de versión'
    const NEW = 'Escribir las notas de versión (v2.3)'
    const conflict = (mine: string[], theirs: string[]) =>
      ['- [ ] before', '', ...block(mine, theirs), '', '- [ ] after'].join('\n')

    it('the real case: waiting here, the text edited there → the new text, waiting, one line, no conflict', () => {
      const base = section(task('running', false, OLD))
      const cli = section(task('waiting', false, OLD))
      const app = section(task('running', false, NEW))
      const merged = section(task('waiting', false, NEW))
      expect(merge(base, cli, app)).toEqual({ content: merged, conflicts: 0 })
      expect(merge(base, app, cli)).toEqual({ content: merged, conflicts: 0 })
    })

    it('…also when the line above changed too, the same on both sides (one diff3 chunk for both lines)', () => {
      const lines = (first: string, t: string) => [first, t, '- [ ] after'].join('\n')
      const base = lines('- [ ] before', task('running', false, OLD))
      const cli = lines('- [x] before', task('waiting', false, OLD))
      const app = lines('- [x] before', task('running', false, NEW))
      expect(merge(base, cli, app)).toEqual({ content: lines('- [x] before', task('waiting', false, NEW)), conflicts: 0 })
    })

    it('a finish (done, box checked) against a text edit: the new text, checked, done', () => {
      const base = section(task('running', false, OLD))
      const merged = section(task('done', true, NEW))
      expect(merge(base, section(task('done', true, OLD)), section(task('running', false, NEW)))).toEqual({ content: merged, conflicts: 0 })
      expect(merge(base, section(task('running', false, NEW)), section(task('done', true, OLD)))).toEqual({ content: merged, conflicts: 0 })
    })

    it('both sides changed the state (one edited the text too): the state further along, with the new text', () => {
      const base = section(task('queued', false, OLD))
      const mine = section(task('running', false, NEW))
      const theirs = section(task('done', true, OLD))
      expect(merge(base, mine, theirs)).toEqual({ content: section(task('done', true, NEW)), conflicts: 0 })
      expect(merge(base, theirs, mine)).toEqual({ content: section(task('done', true, NEW)), conflicts: 0 })
    })

    it('the marker stays where it stands (annotations after it), indentation and bullet come with the text', () => {
      const at = (text: string, state: string) => `  * [ ] ${text} ${ROBOT}${ID}:${state} ${DUE}2026-12-01`
      const base = section(at('T', 'running'))
      expect(merge(base, section(at('T', 'waiting')), section(at('T, v2', 'running'))))
        .toEqual({ content: section(at('T, v2', 'waiting')), conflicts: 0 })
    })

    it('a marker on one side only: the hand-off and the edit both survive — and so do a dismiss and an edit', () => {
      // Handed to an agent here, its text edited there (the base had no marker).
      const handed = section(task('queued', false, OLD))
      const edited = section(`- [ ] ${NEW}`)
      const base = section(`- [ ] ${OLD}`)
      expect(merge(base, handed, edited)).toEqual({ content: section(task('queued', false, NEW)), conflicts: 0 })
      expect(merge(base, edited, handed)).toEqual({ content: section(task('queued', false, NEW)), conflicts: 0 })
      // Dismissed here (marker gone), its text edited there (still marked).
      const marked = section(task('running', false, OLD))
      expect(merge(marked, section(`- [ ] ${OLD}`), section(task('running', false, NEW))))
        .toEqual({ content: section(`- [ ] ${NEW}`), conflicts: 0 })
    })

    it('several tasks in one hunk: an edited one and a moved-on one settle side by side', () => {
      const a = (s: string, text = 'Task A') => task(s, s === 'done', text, 'aaaaa')
      const b = (s: string) => task(s, false, 'Task B', 'bbbbb')
      const base = section(a('running'), b('queued'))
      const mine = section(a('done'), b('running'))
      const theirs = section(a('running', 'Task A, edited'), b('queued'))
      expect(merge(base, mine, theirs)).toEqual({ content: section(a('done', 'Task A, edited'), b('running')), conflicts: 0 })
    })

    it('no base content: the longer text, if it is the other one plus something; else a conflict, the id on one line', () => {
      // NEW is OLD and something more: nothing of OLD is lost.
      expect(merge(null, section(task('waiting', false, OLD)), section(task('running', false, NEW)))).toEqual({ content: section(task('waiting', false, NEW)), conflicts: 0 })
      const other = merge(null, section(task('waiting', false, OLD)), section(task('running', false, 'Escribir las notas de prensa')))
      expect(other.conflicts).toBe(1)
      expect(other.content.split('\n').filter((l) => l.includes(`${ROBOT}${ID}:`))).toHaveLength(1)
      expect(other.content).toContain(`${ROBOT}${ID}:waiting`)
    })

    it('both edited the text: a conflict — unless one is the other plus something', () => {
      const base = section(task('running', false, OLD))
      expect(merge(base, section(task('waiting', false, `${OLD} y las de prensa`)), section(task('running', false, NEW)))).toEqual({
        content: conflict([`- [ ] ${OLD} y las de prensa`], [task('waiting', false, NEW)]), conflicts: 1,
      })
      expect(merge(base, section(task('waiting', false, `${NEW} y más`)), section(task('running', false, NEW)))).toEqual({ content: section(task('waiting', false, `${NEW} y más`)), conflicts: 0 })
    })

    it('another id with another text is another task', () => {
      const base = section(task('running', false, OLD))
      const m = merge(base, section(task('waiting', false, OLD)), section(task('running', false, 'Otra cosa', 'aaaaa')))
      expect(m.conflicts).toBe(0)
      expect(m.content.split('\n').sort()).toEqual([...section(task('waiting', false, OLD), task('running', false, 'Otra cosa', 'aaaaa')).split('\n')].sort())
    })
  })
}

for (const [name, merge] of MERGES) {
  describe(`mergeSectionText — a marked task line vs the same line with no marker (${name})`, () => {
    // The real case (2026-11-21, a note's "Improvements" section): ten queued
    // tasks in a row; this device's lines carried the queue markers, the synced
    // ones the same lines without them, and the remote had changed a line
    // nearby — one diff3 chunk, ten pairs, all of it between ⚠️ markers.
    const ids = ['9xbgw', 'a1b2c', 'd3e4f', 'g5h6i', 'j7k8l', 'm9n0o', 'p1q2r', 's3t4u', 'v5w6x', 'y7z8a']
    const marked = ids.map((id, i) => task('queued', false, `Improvement ${i + 1}`, id))
    const bare = ids.map((_, i) => `- [ ] Improvement ${i + 1}`)

    it('the real case: ten marked lines here, the same lines unmarked there → the marked ones, no conflict', () => {
      const base = ['- [ ] before', ...bare.slice(0, 7), '- [ ] old line', '- [ ] after'].join('\n')
      const mine = ['- [x] before', ...marked, '- [ ] after'].join('\n')
      const theirs = ['- [x] before', ...bare, '- [ ] after'].join('\n')
      for (const b of [base, null]) {
        expect(merge(b, mine, theirs)).toEqual({ content: mine, conflicts: 0 })
        expect(merge(b, theirs, mine)).toEqual({ content: mine, conflicts: 0 })
      }
    })

    it('no base: the marked line wins, on either side', () => {
      expect(merge(null, section(task('queued')), section('- [ ] Fix the sync'))).toEqual({ content: section(task('queued')), conflicts: 0 })
      expect(merge(null, section('- [ ] Fix the sync'), section(task('queued')))).toEqual({ content: section(task('queued')), conflicts: 0 })
    })

    it('base = the marked line and the other side unmarked it (a dismiss): the unmarked line wins', () => {
      // The line above changed on both sides, so the task line reaches the hunk rule.
      const lines = (first: string, t: string) => [first, t, '- [ ] after'].join('\n')
      const base = lines('- [ ] before', task('queued'))
      const dismissed = lines('- [x] before', '- [ ] Fix the sync')
      const untouched = lines('- [x] before', task('queued'))
      expect(merge(base, untouched, dismissed)).toEqual({ content: dismissed, conflicts: 0 })
      expect(merge(base, dismissed, untouched)).toEqual({ content: dismissed, conflicts: 0 })
    })

    it('another box: ticked, and marked', () => {
      for (const base of [section('- [ ] old'), null]) {
        for (const [a, b] of [[task('queued'), '- [x] Fix the sync'], ['- [x] Fix the sync', task('queued')]]) {
          expect(merge(base, section(a), section(b))).toEqual({ content: section(task('queued', true)), conflicts: 0 })
        }
      }
    })
  })
}

describe('mergeSectionText — app ≡ CLI on sections with agent tasks', () => {
  it('same result over a grid of bases × local × remote', () => {
    const states = ['queued', 'running', 'waiting', 'interrupted', 'review', 'done', 'failed', 'paused-by-app']
    const texts = [
      section(),
      section('- [ ] Fix the sync'),
      ...states.map((s) => section(task(s, s === 'done'))),
      section(task('done', true), '  - a detail'),
      section(task('running', false, 'Fix the sync', 'aaaaa')),
      section(task('waiting', false, 'Fix the sync, and the docs')),
      section('- [ ] Fix the sync, and the docs'),
      section(task('done', true, 'Fix the sync, and the docs')),
      ['- [x] before', task('running'), '- [ ] after'].join('\n'),
      `${section(task('review')).replace(/\n/g, '\r\n')}\r\n`,
    ]
    let compared = 0
    for (const base of [null, ...texts]) for (const local of texts) for (const remote of texts) {
      expect(cli.mergeSectionText(base, local, remote)).toEqual(mergeSectionText(base, local, remote))
      compared++
    }
    expect(compared).toBe((texts.length + 1) * texts.length * texts.length)
  })
})
