// Each mechanism of the agent-task sync (P3) taken out, one at a time, in a mutant of the
// CLI (lib/cliMutants.ts): a scenario must notice — the oracle, or the case itself. The
// same scenarios with the real CLI are in fullCases.test.ts (no violation there).
//   - lostReport: the report of a finish that another step overtook is still watched;
//   - lineBeforeBlock: a task's new state never goes up on its line without its block;
//   - unconfirmedClaim: a claim is confirmed by what the remote has (claimStateThere), or sets no agent to work;
//   - claimByStartedAt: a claim is told by its token and machine, not by its startedAt alone;
//   - doneWholeWithoutAllUp: a command is done there only with every file of it up (M8 of the first review).
// (The three-way rule of planNoteWrite for a block, 66041, is fixed in tests/cli/agentTasks.test.ts:
// the harness's app does not write agent.md, so no scenario here can show it. Two mechanisms of the
// second review no scenario here tells apart — every one of them is also caught by the confirmation
// read — are fixed by unit tests: a claim judged on the remote as it is (claimRefusedThere,
// tests/cli/claimIdentity.test.ts) and two claims merged as one of them whole (mergeAgentDoc,
// tests/electron/mergeAgentDoc.test.ts). And `doneWhole` not for a claim (!claimFirst): a claim
// done whole there is still confirmed by reading the remote, by its identity — no scenario tells the two
// apart any more, so it is no mutant here.)
import { describe, it, expect, afterEach } from 'vitest'
import { runScenario, signatures, type Scenario } from './harness/scenario'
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

/** A's start of aaaaa held at its request `hold` while B starts it too (fullCases skewClaim, the clocks right). */
const sameTime = (hold: number): Scenario => ({
  backend: 'github', seed: 1, devices: ['A', 'B'], init: { s1: '', s2: '' },
  notes: plan(`- [ ] item k11\n- [ ] item k12 ${ROBOT}aaaaa:queued\n- [ ] item k13 ${ROBOT}bbbbb:running`),
  steps: [
    { t: 'task', dev: 'A', cmd: 'report', id: 'bbbbb', ...N, dt: 2000 },
    { t: 'task', dev: 'A', cmd: 'start', id: 'aaaaa', ...N, dt: 2000, net: { hold, during: [{ t: 'task', dev: 'B', cmd: 'start', id: 'aaaaa', ...N, dt: 500 }] } },
  ],
})

/** An ask puts its line up and waits to send its block while B finishes the task over that line (fullCases ask-half-up-then-finished-elsewhere). */
const askHalfUp = (backend: Backend): Scenario => ({
  backend, seed: 1, devices: ['A', 'B'], init: { s1: '', s2: '' },
  notes: plan(`- [ ] item k12 ${ROBOT}aaaab:running`),
  steps: [{ t: 'task', dev: 'A', cmd: 'ask', id: '@k12', ...N, net: { hold: backend === 'github' ? 5 : 7, during: [
    { t: 'cli', dev: 'B', cmd: 'pull', dt: 300 },
    { t: 'task', dev: 'B', cmd: 'finish', id: '@k12', ...N, token: 'r1', dt: 500 },
  ] } }],
})

// (The held request of each: where the scenario shows the mechanism with today's order of requests.)
const CAUGHT: Array<[mutant: string, name: string, scenario: Scenario, signature: string]> = [
  ['lostReport', 'finish held, the app puts the task back (GitHub)', requeuedWhileFinishing('github', 6), 'inv1/lost-report'],
  ['lostReport', 'finish held, the app puts the task back (Cloud)', requeuedWhileFinishing('cloud', 8), 'inv1/lost-report'],
  ['lineBeforeBlock', 'a start that takes its own line for another one (GitHub)', ownLine(), 'inv10/failed-but-applied'],
  ['unconfirmedClaim', 'a claim without network (GitHub)', offlineClaim('github'), 'inv10/two-agents'],
  ['unconfirmedClaim', 'a claim without network (Cloud)', offlineClaim('cloud'), 'inv10/two-agents'],
  ['claimByStartedAt', 'two machines start one task in the same second (GitHub)', sameTime(4), 'inv10/two-agents'],
  // (Noticed by the step it lets through: the ask, half up and closed there by B, says it was done.)
  ['doneWholeWithoutAllUp', 'an ask half up, the task finished elsewhere (GitHub)', askHalfUp('github'), 'skipped:0'],
  ['doneWholeWithoutAllUp', 'an ask half up, the task finished elsewhere (Cloud)', askHalfUp('cloud'), 'skipped:0'],
]

describe('a mechanism taken out is noticed', () => {
  for (const [mutant, name, sc, signature] of CAUGHT) {
    it(`${mutant}: ${name} → ${signature}`, async () => {
      process.env.SYNC_HARNESS_CLI = writeMutant(mutant)
      const o = await runScenario(sc)
      if (signature.startsWith('skipped:')) expect(o.skipped, o.report).toBe(Number(signature.slice(8)))
      else expect(signatures(o), o.report).toContain(signature)
    }, 120_000)
  }
})
