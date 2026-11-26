// A task close (`task finish` / `task fail`, or a `task report`) whose upload is still
// on its way while other writes of the same computer touch the same files: another
// `task start` of the same id, the app typing, the CLI editing, a pull… (fuzz seed
// 96178 and the reviewer's matrix around it; one computer, request N held).
//   - Another command of this computer that synced a file since the close read it:
//     the disk is brought to what went up merged from THAT version (I1), never from
//     the close's own reading — there the start passed for a change of the disk and
//     went up over the finish/fail (its state, its reason, the agent's report lost).
//   - A file the close already put up, changed there since by such a command: the
//     close is done again over it too — the whole operation lands after the other
//     one, never its line one way and its block the other.
//   - What the app typed meanwhile stays (merged), in every case.
import { describe, it, expect } from 'vitest'
import { runScenario, signatures, type Scenario, type Step } from './harness/scenario'
import { ROBOT, type Edit } from './harness/doc'

const app = (e: Edit, dt = 300): Step => ({ t: 'edit', dev: 'A', via: 'app', sec: 's1', e, dt })
const cli = (e: Edit, dt = 300): Step => ({ t: 'edit', dev: 'A', via: 'cli', sec: 's1', e, dt })
const start: Step = { t: 'task', dev: 'A', cmd: 'start', id: 'bbbbb', dt: 300 }
const MEANWHILE: Record<string, Step[]> = {
  'another start': [start],
  'another start, then the app types': [start, app({ k: 'text', key: 'k1', word: 'w2' })],
  'the app types, then another start': [app({ k: 'text', key: 'k1', word: 'w2' }), start],
  'another start, then the app types and its push fires': [start, app({ k: 'text', key: 'k1', word: 'w3' }), { t: 'fire', dev: 'A', dt: 300 }],
  'the app types on the task line': [app({ k: 'text', key: 'k2', word: 'w1' })],
  'the app ticks the task box': [app({ k: 'check', key: 'k2' })],
  'the app types on another line': [app({ k: 'text', key: 'k1', word: 'w1' })],
  'the app ticks and unticks another box, then types': [app({ k: 'check', key: 'k1' }), app({ k: 'uncheck', key: 'k1' }), app({ k: 'text', key: 'k1', word: 'w9' })],
  'the CLI types on the task line': [cli({ k: 'text', key: 'k2', word: 'w1' })],
  'the CLI types on another line': [cli({ k: 'text', key: 'k1', word: 'w1' })],
  'another report': [{ t: 'task', dev: 'A', cmd: 'report', id: 'bbbbb', dt: 300 }],
  'a pull of the CLI': [{ t: 'cli', dev: 'A', cmd: 'pull', dt: 300 }],
}
const RESTARTS = ['another start', 'another start, then the app types', 'the app types, then another start', 'another start, then the app types and its push fires']

/** Which (close, meanwhile, held request) this file runs: every request of a finish with a restart, a sample of the rest. */
function cases(): Array<[cmd: 'finish' | 'fail' | 'report', meanwhile: string, hold: number]> {
  const out: Array<['finish' | 'fail' | 'report', string, number]> = []
  for (const name of RESTARTS) {
    for (let hold = 1; hold <= 8; hold++) out.push(['finish', name, hold])
    for (const hold of [2, 4, 6, 8]) out.push(['fail', name, hold])
  }
  for (const cmd of ['finish', 'report'] as const) {
    for (const name of Object.keys(MEANWHILE).filter((n) => !RESTARTS.includes(n))) out.push([cmd, name, 2])
  }
  return out
}

describe.each(['github', 'cloud'] as const)('%s', (backend) => {
  for (const [cmd, name, hold] of cases()) {
    it(`task ${cmd}, its request ${hold} held — meanwhile ${name}: everything stays`, async () => {
      const sc: Scenario = {
        backend, seed: 1, devices: ['A'],
        init: { s1: `- [ ] item k1\n- [ ] item k2 ${ROBOT}bbbbb:queued`, s2: 'nota k8' },
        steps: [
          { t: 'task', dev: 'A', cmd: 'start', id: 'bbbbb', dt: 6000 },
          { t: 'task', dev: 'A', cmd, id: 'bbbbb', dt: 300_000, net: { hold, during: MEANWHILE[name] } },
        ],
      }
      const o = await runScenario(sc)
      expect(signatures(o), o.report).toEqual([])
    }, 120_000)
  }
})
