// The false positives of the oracle found by the 10,000-seed campaign (docs-ai/auditoria-sync/clasif-c{1,2,3}.md),
// fixed in the harness (front F4). Each fix has its reduced case in clasif-c{1,3}.test.ts (its KNOWN is [] now);
// here, what each fix still sees — the oracle must not get blind with them (the review of F4,
// docs-ai/auditoria-sync/review-arnes-full.md § «Revisión F4», found three places where it did):
//   - C1-O1: a box ticked on a line whose marker the device never saw is applied as the device wrote it (box only):
//     the ideal keeps the other device's marker, so a merge that drops it is still a lost change;
//   - C3-R10: a failed command whose state was up a moment is excused only when ITS line went with its section or
//     its note — not by another section deleted, nor by a ⚠️ block settled somewhere (real code, no mutant);
//   - C3-R1: a refused start is skipped only when it did not write the line (the disk it is judged by may lag);
//   - C1-O2: a held command that landed first and then came to nothing leaves only ITS line unjudged;
//   - lost-report: a report is looked for anywhere, also in a section the oracle cannot tell;
//   - C1-O2 too: that line is judged again once an intent after the command writes its state (second review);
//   - C2-P4: GitHub and Cloud are compared only on runs of the same steps (a step skipped on one backend only), and a
//     step that FAILED on one backend only is a warning that counts for --strict (parity.unlikeFailed).
import { describe, it, expect, afterEach } from 'vitest'
import { checkAsSeen, ROBOT } from './harness/doc'
import { campaign, parityVerdict } from './harness/fuzz'
import { runScenario, signatures, type NoteInit, type Scenario, type Step } from './harness/scenario'
import type { Backend } from './harness/sim'
import { writeMutant } from './lib/cliMutants'

afterEach(() => { delete process.env.SYNC_HARNESS_CLI })

const BACKENDS: Backend[] = ['github', 'cloud']
const N = { note: 'plan', sec: 's1' }
const plan = (sections: Array<{ id: string; name: string; content: string }>): NoteInit[] => [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections }]
const scenario = (backend: Backend, notes: NoteInit[], steps: Step[]): Scenario => ({ backend, seed: 1, devices: ['A', 'B'], init: { s1: '', s2: '' }, notes, steps })

describe('C1-O1: a tick on a marker the device did not hold', () => {
  it('keeps the marker it never saw, and ticks the box', () => {
    expect(checkAsSeen(`- [ ] item k11 ${ROBOT}qjlr4:queued`, '- [ ] item k11', 'k11', false)).toBe(`- [x] item k11 ${ROBOT}qjlr4:queued`)
  })
  it('is not the case when the device held that marker (the editor rule applies: null)', () => {
    expect(checkAsSeen(`- [ ] item k11 ${ROBOT}qjlr4:queued`, `- [ ] item k11 ${ROBOT}qjlr4:queued`, 'k11', false)).toBeNull()
  })
  it('a device that unqueued what another one had dismissed meanwhile changes nothing more', () => {
    expect(checkAsSeen('- [ ] item k11', `- [ ] item k11 ${ROBOT}qjlr4:queued`, 'k11', false)).toBe('- [ ] item k11')
  })
  it('a tick of a task in review it saw, over a claim it did not: its own marker (the claim is a true conflict)', () => {
    expect(checkAsSeen(`- [ ] item k11 ${ROBOT}aaaaa:running\n- [ ] item k12`, `- [ ] item k11 ${ROBOT}aaaaa:review\n- [ ] item k12`, 'k11', true))
      .toBe(`- [ ] item k12\n- [x] item k11 ${ROBOT}aaaaa:done`)
  })
})

// fullCases `ask-half-up-then-finished-elsewhere` (inv10/failed-but-applied, production), with one more step meanwhile.
const BLOCK = ['> ⚠️ Sync conflict (2026-11-20 10:00) — version from PC:', '', 'nota k18 una', '', '> ⚠️ Sync conflict — version already synced:', '', 'nota k18 otra', '', '> ⚠️ End of sync conflict'].join('\n')
const askHalfUp = (backend: Backend, extra: Step[]): Scenario => scenario(backend,
  plan([{ id: 's1', name: 'Tasks', content: `- [ ] item k12 ${ROBOT}aaaab:running` }, { id: 's2', name: 'Notes', content: `nota k17\n\n${BLOCK}` }, { id: 's3', name: 'Datos', content: 'nota k19' }]),
  [{ t: 'task', dev: 'A', cmd: 'ask', id: '@k12', ...N, net: { hold: backend === 'github' ? 5 : 7, during: [
    { t: 'cli', dev: 'B', cmd: 'pull', dt: 300 },
    { t: 'task', dev: 'B', cmd: 'finish', id: '@k12', ...N, token: 'r1', dt: 500 },
    ...extra,
  ] } }])

const MEANWHILE: Array<[string, Step[]]> = [
  ['another section deleted meanwhile', [{ t: 'secDel', dev: 'A', via: 'app', note: 'plan', sec: 's3', dt: 300 }]],
  ['a ⚠️ block settled in another section meanwhile', [{ t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's2', e: { k: 'resolve' }, dt: 300 }]],
]

describe('C3-R10: let go only when the line of the task went', () => {
  for (const backend of BACKENDS) {
    for (const [what, extra] of MEANWHILE) {
      it(`an ask half up, the task finished elsewhere, ${what}: still failed-but-applied (${backend})`, async () => {
        const o = await runScenario(askHalfUp(backend, extra))
        expect(signatures(o), o.report).toContain('inv10/failed-but-applied')
      }, 180_000)
    }
  }
})

// B queues k12 and uploads; A, its disk still saying "running", starts it: the start claims it for real.
const staleStart = (backend: Backend, dirty: boolean): Scenario => scenario(backend,
  plan([{ id: 's1', name: 'Tasks', content: `- [ ] item k11\n- [ ] item k12 ${ROBOT}aaaaa:running` }]),
  [
    ...(dirty ? [
      { t: 'edit', dev: 'A', via: 'app', ...N, e: { k: 'text', key: 'k11', word: 'w1' } },
      { t: 'edit', dev: 'B', via: 'app', ...N, e: { k: 'text', key: 'k11', word: 'w2' } },
    ] as Step[] : []),
    { t: 'edit', dev: 'B', via: 'app', ...N, e: { k: 'agent', key: 'k12', state: 'queued' } },
    { t: 'fire', dev: 'B' },
    { t: 'task', dev: 'A', cmd: 'start', id: 'aaaaa', ...N, dt: 20000 },
  ])

describe('C3-R1: a start that wrote its claim is not «refused on a task already running»', () => {
  for (const backend of BACKENDS) {
    for (const dirty of [false, true]) {
      it(`a start that leaves the task running with no agent, its disk behind${dirty ? ', the section dirty by another item' : ''}: claim-left-running (${backend})`, async () => {
        process.env.SYNC_HARNESS_CLI = writeMutant('claimWithoutStampThenFail')
        const o = await runScenario(staleStart(backend, dirty))
        expect(signatures(o), o.report).toContain('inv10/claim-left-running')
      }, 180_000)
    }
  }
})

// B dismisses k12, ticks k11 and uploads; A's finish of k12 is held after it wrote its line (it lands first),
// A's app types in k11 meanwhile; the finish then fails (the task is gone there).
const finishLandedThenFailed = (backend: Backend, hold: number): Scenario => scenario(backend,
  plan([{ id: 's1', name: 'Tasks', content: `- [ ] item k11\n- [ ] item k12 ${ROBOT}aaaaa:running` }]),
  [
    { t: 'task', dev: 'B', cmd: 'dismiss', id: 'aaaaa', ...N },
    { t: 'edit', dev: 'B', via: 'app', ...N, e: { k: 'check', key: 'k11' } },
    { t: 'fire', dev: 'B' },
    { t: 'task', dev: 'A', cmd: 'finish', id: 'aaaaa', ...N, token: 'r1', net: { hold, during: [{ t: 'edit', dev: 'A', via: 'app', ...N, e: { k: 'text', key: 'k11', word: 'w1' }, dt: 300 }] } },
  ])

describe('C1-O2: a held command that landed first and came to nothing leaves only its own line unjudged', () => {
  for (const backend of BACKENDS) {
    for (const hold of [1, 3, 6]) {
      it(`a merge that unticks the line next to it is a lost change (${backend}, request ${hold} held)`, async () => {
        process.env.SYNC_HARNESS_CLI = writeMutant('untickK11')
        const o = await runScenario(finishLandedThenFailed(backend, hold))
        expect(o.report, o.report).toMatch(/comes first/)
        expect(signatures(o), o.report).toContain('content/lost-change')
      }, 180_000)
      it(`with the real CLI: nothing (${backend}, request ${hold} held)`, async () => {
        const o = await runScenario(finishLandedThenFailed(backend, hold))
        expect(signatures(o), o.report).toEqual([])
      }, 180_000)
    }
  }
})

// The same failed held finish, then B hands k12 to an agent again and uploads, and A writes in k11 by the CLI (second
// review of F4, `v1c`): the line left unsure by the finish is sure again once B wrote its state after it.
const unsureThenWrittenAgain = (backend: Backend, hold: number): Scenario => scenario(backend,
  plan([{ id: 's1', name: 'Tasks', content: `- [ ] item k11\n- [ ] item k12 ${ROBOT}aaaaa:running` }]),
  [
    { t: 'edit', dev: 'B', via: 'app', ...N, e: { k: 'add', key: 'k30', after: null, task: true }, dt: 500 },
    { t: 'fire', dev: 'B' },
    { t: 'edit', dev: 'A', via: 'app', ...N, e: { k: 'add', key: 'k31', after: 'k11', task: true }, dt: 500 },
    { t: 'fire', dev: 'A' },
    { t: 'sync', dev: 'B', dt: 20000 },
    { t: 'sync', dev: 'A' },
    { t: 'task', dev: 'B', cmd: 'dismiss', id: 'aaaaa', ...N },
    { t: 'task', dev: 'A', cmd: 'finish', id: 'aaaaa', ...N, token: 'r1', net: { hold, during: [{ t: 'edit', dev: 'A', via: 'app', ...N, e: { k: 'text', key: 'k11', word: 'w1' }, dt: 300 }] } },
    { t: 'queue', dev: 'B', via: 'app', ...N, key: 'k12', id: 'qzzzz', dt: 20000 },
    { t: 'fire', dev: 'B' },
    { t: 'edit', dev: 'A', via: 'cli', ...N, e: { k: 'text', key: 'k11', word: 'w2' }, dt: 20000 },
  ])

describe('C1-O2: the line a failed held command leaves unsure is judged again once its state is written after it', () => {
  for (const backend of BACKENDS) {
    for (const hold of [1, 3, 6]) {
      it(`a merge that takes off the queued marker B wrote afterwards is a lost change (${backend}, request ${hold} held)`, async () => {
        process.env.SYNC_HARNESS_CLI = writeMutant('unqueueK12')
        const o = await runScenario(unsureThenWrittenAgain(backend, hold))
        expect(o.report, o.report).toMatch(/comes first/)
        expect(signatures(o), o.report).toContain('content/lost-change')
      }, 180_000)
      it(`with the real CLI: nothing (${backend}, request ${hold} held)`, async () => {
        const o = await runScenario(unsureThenWrittenAgain(backend, hold))
        expect(signatures(o), o.report).toEqual([])
      }, 180_000)
    }
  }
})

describe('lost-report: a report is looked for anywhere', () => {
  for (const backend of BACKENDS) {
    it(`a finish whose report is lost, in a section both devices wrote (the oracle cannot tell it): lost-report (${backend})`, async () => {
      process.env.SYNC_HARNESS_CLI = writeMutant('lostReport')
      const o = await runScenario(scenario(backend, plan([{ id: 's1', name: 'Tasks', content: `- [ ] item k11\n- [ ] item k12 ${ROBOT}aaaaa:running` }]), [
        { t: 'edit', dev: 'A', via: 'app', ...N, e: { k: 'text', key: 'k11', word: 'w1' } },
        { t: 'edit', dev: 'B', via: 'app', ...N, e: { k: 'text', key: 'k11', word: 'w2' } },
        { t: 'task', dev: 'A', cmd: 'finish', id: 'aaaaa', ...N, token: 'r1' },
      ]))
      expect(o.compatible).toBe(false)
      expect(signatures(o), o.report).toContain('inv1/lost-report')
    }, 180_000)
  }
})

describe('C2-P4: inv7 compares runs of the same steps only', () => {
  it('a seed with a step skipped on one backend only is counted apart, not as a divergence (100187)', async () => {
    const res = await campaign({ seeds: [100187], backends: ['github', 'cloud'], gen: { gen: 'full', phone: 'none' }, shrinkPerSignature: 0 })
    expect(res.parity.unlike).toEqual([100187])
    expect(res.parity.diverged).toEqual([])
    expect(res.parity.compared).toBe(0)
  }, 300_000)

  // The same start on both backends, offline on GitHub only: it fails there and runs on Cloud. Not a timing of each
  // backend but a command that failed on one of them — a warning that counts for --strict.
  it('a step that FAILED on one backend only is unlikeFailed, not merely unlike', async () => {
    const OFFLINE = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, 'cut' as const]))
    const steps = (offline: boolean): Step[] => [{ t: 'task', dev: 'A', cmd: 'start', id: 'aaaaa', ...N, ...(offline ? { net: { faults: OFFLINE } } : {}) }]
    const notes = plan([{ id: 's1', name: 'Tasks', content: `- [ ] item k11\n- [ ] item k12 ${ROBOT}aaaaa:queued` }])
    const github = await runScenario(scenario('github', notes, steps(true)))
    const cloud = await runScenario(scenario('cloud', notes, steps(false)))
    expect(github.skippedFailed, github.report).toBe('0')
    expect(cloud.skippedSteps, cloud.report).toBe('')
    const { backend: _b, ...gen } = scenario('github', notes, steps(true))
    void _b
    expect(parityVerdict(gen, github, cloud)).toBe('unlikeFailed')
    // (A step skipped as «not applicable» on one backend only stays a mere unlike.)
    expect(parityVerdict(gen, { ...github, skippedFailed: '' }, cloud)).toBe('unlike')
  }, 300_000)
})
