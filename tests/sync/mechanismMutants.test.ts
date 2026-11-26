// Each mechanism of the agent-task sync (P3) taken out, one at a time, in a mutant of the
// CLI (lib/cliMutants.ts): a scenario must notice — the oracle, or the case itself. The
// same scenarios with the real CLI are in fullCases.test.ts (no violation there).
//   - lostReport: the report of a finish that another step overtook is still watched;
//   - claimDoneWhole: a claim refused there once it was up does not set its agent to work;
//   - lineBeforeBlock: a task's new state never goes up on its line without its block;
//   - unconfirmedClaim: a claim the remote did not get sets no agent to work.
// (The three-way rule of planNoteWrite for a block, 66041, is fixed in tests/cli/agentTasks.test.ts:
// the harness's app does not write agent.md, so no scenario here can show it.)
import { describe, it, expect, afterEach } from 'vitest'
import { runScenario, signatures, type Scenario, type Step } from './harness/scenario'
import { ROBOT } from './harness/doc'
import type { Backend } from './harness/sim'
import { writeMutant } from './lib/cliMutants'

afterEach(() => { delete process.env.SYNC_HARNESS_CLI })

const plan = (content: string) => [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content }] }]
const N = { note: 'plan', sec: 's1' }

/** A finish held at its request `hold` while the app puts the task back in the queue. */
const requeuedWhileFinishing = (backend: Backend, hold: number): Scenario => ({
  backend, seed: 1, devices: ['A', 'B'], init: { s1: '', s2: '' },
  notes: plan(`- [ ] item k11\n- [ ] item k12 ${ROBOT}aaaaa:running`),
  steps: [{ t: 'task', dev: 'A', cmd: 'finish', id: 'aaaaa', ...N, token: 'r1', dt: 6000, net: { hold, during: [
    { t: 'edit', dev: 'A', via: 'app', ...N, e: { k: 'agent', key: 'k12', state: 'queued' }, dt: 300 },
    { t: 'fire', dev: 'A', dt: 6000 },
  ] } }],
})

/** Two machines start one task: A's claim on its way, B's user puts it back and B starts it (fullCases doubleClaim). */
const doubleClaim = (backend: Backend, hold: number, cutFrom: number): Scenario => ({
  backend, seed: 1, devices: ['A', 'B'],
  init: { s1: `- [ ] item k1 ${ROBOT}aaaaa:queued\n- [ ] item k3 ${ROBOT}ccccc:queued\n- [ ] item k4 ${ROBOT}ddddd:queued\n- [ ] item k5 ${ROBOT}eeeee:queued`, s2: 'nota k8' },
  steps: [
    { t: 'task', dev: 'A', cmd: 'start', id: 'ccccc', dt: 6000 },
    { t: 'task', dev: 'A', cmd: 'finish', id: 'ccccc', dt: 6000 },
    { t: 'task', dev: 'A', cmd: 'start', id: 'ddddd', dt: 6000 },
    { t: 'task', dev: 'A', cmd: 'start', id: 'aaaaa', dt: 6000, net: { hold, during: [
      { t: 'cli', dev: 'B', cmd: 'pull', dt: 300 },
      { t: 'edit', dev: 'B', via: 'app', sec: 's1', e: { k: 'agent', key: 'k1', state: 'queued' }, dt: 300 },
      { t: 'sync', dev: 'B', dt: 300 },
      { t: 'fire', dev: 'B', dt: 6000 },
      { t: 'task', dev: 'B', cmd: 'start', id: 'aaaaa', dt: 300, net: { faults: { [cutFrom]: 'cut', [cutFrom + 1]: 'cut', [cutFrom + 2]: 'cut' } } },
      { t: 'task', dev: 'A', cmd: 'start', id: 'eeeee', dt: 300 },
    ] as Step[] } },
  ],
})

/** A starts the task; B starts it without network. */
const offlineClaim = (backend: Backend): Scenario => ({
  backend, seed: 1, devices: ['A', 'B'], init: { s1: '', s2: '' },
  notes: plan(`- [ ] item k11 ${ROBOT}aaaaa:queued`),
  steps: [
    { t: 'task', dev: 'A', cmd: 'start', id: '@k11', ...N },
    { t: 'task', dev: 'B', cmd: 'start', id: '@k11', ...N, net: { faults: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, 'cut' as const])) } },
  ],
})

/** A start held while another start of this computer sends agent.md without its claim (fullCases claim-own-line-taken-for-another). */
const ownLine = (): Scenario => ({
  backend: 'github', seed: 1, devices: ['A'], init: { s1: '', s2: '' },
  notes: plan(`- [ ] item k1 ${ROBOT}aaaaa:queued
- [ ] item k2 ${ROBOT}bbbbb:queued
- [ ] item k3 ${ROBOT}ccccc:queued`),
  steps: [
    { t: 'task', dev: 'A', cmd: 'start', id: 'ccccc', ...N, dt: 6000 },
    { t: 'task', dev: 'A', cmd: 'finish', id: 'ccccc', ...N, dt: 6000 },
    { t: 'task', dev: 'A', cmd: 'start', id: 'aaaaa', ...N, dt: 6000, net: { hold: 11, during: [{ t: 'task', dev: 'A', cmd: 'start', id: 'bbbbb', ...N, dt: 300 }] } },
  ],
})

// (The held request of each: where the scenario shows the mechanism with today's order of requests.)
const CAUGHT: Array<[mutant: string, name: string, scenario: Scenario, signature: string]> = [
  ['lostReport', 'finish held, the app puts the task back (GitHub)', requeuedWhileFinishing('github', 6), 'inv1/lost-report'],
  ['lostReport', 'finish held, the app puts the task back (Cloud)', requeuedWhileFinishing('cloud', 8), 'inv1/lost-report'],
  ['claimDoneWhole', 'two machines start one task (Cloud)', doubleClaim('cloud', 8, 12), 'inv10/two-agents'],
  ['lineBeforeBlock', 'a start that takes its own line for another one (GitHub)', ownLine(), 'inv10/failed-but-applied'],
  ['unconfirmedClaim', 'a claim without network (GitHub)', offlineClaim('github'), 'inv10/two-agents'],
  ['unconfirmedClaim', 'a claim without network (Cloud)', offlineClaim('cloud'), 'inv10/two-agents'],
]

describe('a mechanism taken out is noticed', () => {
  for (const [mutant, name, sc, signature] of CAUGHT) {
    it(`${mutant}: ${name} → ${signature}`, async () => {
      process.env.SYNC_HARNESS_CLI = writeMutant(mutant)
      const o = await runScenario(sc)
      expect(signatures(o), o.report).toContain(signature)
    }, 120_000)
  }
})
