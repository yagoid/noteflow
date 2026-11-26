// A second `task start` of the same id while `task finish` / `task fail` waits for its
// upload (fuzz seed 96178, one computer, the CLI only). The finish/fail is redone over
// the start there; the disk keeps the start, which that process synced already. The
// disk must end with what went up: read from the reading of the closing command, the
// start on the disk passed for a change of its own and went up over the finish/fail
// (its state, its reason or the agent's report lost).
import { describe, it, expect } from 'vitest'
import { runScenario, signatures, type Scenario } from './harness/scenario'
import { ROBOT } from './harness/doc'

describe.each(['github', 'cloud'] as const)('%s', (backend) => {
  for (const cmd of ['finish', 'fail'] as const) {
    for (const hold of [1, 2, 3]) {
      it(`task ${cmd} with its request ${hold} held, another task start of the same id meanwhile: the ${cmd} stays`, async () => {
        const sc: Scenario = {
          backend, seed: 1, devices: ['A'],
          init: { s1: `- [ ] item k1\n- [ ] item k2 ${ROBOT}bbbbb:queued`, s2: 'nota k8' },
          steps: [
            { t: 'task', dev: 'A', cmd: 'start', id: 'bbbbb', dt: 6000 },
            { t: 'task', dev: 'A', cmd, id: 'bbbbb', dt: 300_000, net: { hold, during: [{ t: 'task', dev: 'A', cmd: 'start', id: 'bbbbb', dt: 500 }] } },
          ],
        }
        const o = await runScenario(sc)
        expect(o.skipped, o.report).toBe(0)
        expect(signatures(o), o.report).toEqual([])
      }, 120_000)
    }
  }
})
