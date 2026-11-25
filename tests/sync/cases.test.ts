// The three real cases of the sync audit as fixed scenarios, on GitHub and on
// NoteFlow Cloud, through the REAL engines (see harness/sim.ts). Texts are
// anonymized; the shape is the one of the real notes.
//
// Every test states the INVARIANT (no violation at all). The ones the current
// code breaks are listed in KNOWN_FAILURES and run with it.fails: the suite
// stays green, and the day one is fixed vitest fails the test until its entry
// is removed from the list.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ROBOT } from './harness/doc'
import { runScenario, signatures, type Scenario, type Step } from './harness/scenario'
import type { Backend } from './harness/sim'

const OUT = process.env.SYNC_HARNESS_OUT || path.join(os.tmpdir(), 'noteflow-sync-harness')
function record(name: string, text: string): void {
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, `${name}.txt`), text)
}

/** `<case> <backend>` → why it fails today. Remove the entry when the fix lands. */
export const KNOWN_FAILURES: Record<string, string> = {
  'case3 github': 'line merge (diff3): a moved line + the state of ANOTHER task end in one ⚠️ block with the three ids duplicated',
  'case3 cloud': 'same merge, same block',
  'case3-app github': 'the app\'s pull runs the same line merge',
  'case3-app cloud': 'the app\'s pull runs the same line merge',
  'case2 github': 'the CLI resolves the whole folder and merges the section the app has just saved against the app\'s own previous upload',
  'case2 cloud': 'cloudPullNow has no scope: `task report` reconciles and uploads the section the app is saving',
  'lost-answer-app-restart github': 'the memory of doubtful uploads (ownVersions) dies with the process: the app merges against its own upload',
  'lost-answer-app-restart cloud': 'the same (unconfirmedUploads)',
  'lost-answer-cli github': 'the CLI does not know its PUT landed: its next command merges against its own upload',
  'lost-answer-cli cloud': 'the same; the block is written by the app of that computer',
  'contiguous-lines github': 'diff3 by lines: two changes on contiguous lines fall in one hunk',
  'contiguous-lines cloud': 'the same',
  'same-pc-cli-then-app github': 'two bases on one disk: the app merges its save against what the CLI of the same computer uploaded — a line twice, no markers',
  'same-pc-cli-then-app cloud': 'the same',
}

const S2 = ['nota k7', 'nota k8', 'nota k9'].join('\n')

// Case 3 — the shape of docs-ai/auditoria-sync/caso-3: a plain task with a
// continuation line, then three agent tasks.
const C3 = [
  '- [ ] item k1 un fallo explicado con bastante detalle',
  '  y su linea de continuacion',
  `- [ ] item k2 primer fallo de la lista ${ROBOT}aaaaa:running`,
  `- [ ] item k3 segundo fallo ${ROBOT}bbbbb:review`,
  `- [ ] item k4 tercer fallo ${ROBOT}ccccc:review`,
].join('\n')

/** Another device ticks k4 (already last), then ticks k3 and moves it to the end; two saves, two uploads. */
const otherDeviceTicksAndMoves = (dev: 'B' | 'M'): Step[] => [
  { t: 'edit', dev, sec: 's1', e: { k: 'checkMove', key: 'k4' } },
  { t: 'fire', dev, dt: 6000 },
  { t: 'edit', dev, sec: 's1', e: { k: 'checkMove', key: 'k3' }, dt: 7000 },
  { t: 'fire', dev, dt: 6000 },
]

const cases: Record<string, Omit<Scenario, 'backend' | 'seed'>> = {
  // 25-11 10:27 — `noteflow task finish` of a third task, without having pulled.
  case3: {
    devices: ['A', 'B'],
    init: { s1: C3, s2: S2 },
    steps: [...otherDeviceTicksAndMoves('B'), { t: 'task', dev: 'A', cmd: 'finish', id: 'aaaaa', dt: 120_000 }],
  },
  // The same three changes, the app instead of the CLI: its own state change of a
  // task (as the editor writes it) held back, then merged by its pull.
  'case3-app': {
    devices: ['A', 'B'],
    init: { s1: C3, s2: S2 },
    steps: [...otherDeviceTicksAndMoves('B'), { t: 'edit', dev: 'A', via: 'app', sec: 's1', e: { k: 'agent', key: 'k2', state: 'review' }, dt: 120_000 }],
  },
  // Control: the same ticks WITHOUT moving anything → no conflict today either.
  'case3-control-no-move': {
    devices: ['A', 'B'],
    init: { s1: C3, s2: S2 },
    steps: [
      { t: 'edit', dev: 'B', sec: 's1', e: { k: 'check', key: 'k4' } },
      { t: 'fire', dev: 'B', dt: 6000 },
      { t: 'edit', dev: 'B', sec: 's1', e: { k: 'check', key: 'k3' }, dt: 7000 },
      { t: 'fire', dev: 'B', dt: 6000 },
      { t: 'task', dev: 'A', cmd: 'finish', id: 'aaaaa', dt: 120_000 },
    ],
  },
  // 24-11 20:35 — only the PC edits. The app has uploaded a save of s2 and the
  // user keeps typing on the same line (second save, inside the debounce) when
  // an agent runs `task report` on a task of s1.
  case2: {
    devices: ['A'],
    init: { s1: C3, s2: S2 },
    steps: [
      { t: 'task', dev: 'A', cmd: 'report', id: 'aaaaa' },
      { t: 'sync', dev: 'A', dt: 20_000 },
      { t: 'edit', dev: 'A', via: 'app', sec: 's2', e: { k: 'text', key: 'k8', word: 'w1' }, dt: 20_000 },
      { t: 'fire', dev: 'A', dt: 6000 },
      { t: 'edit', dev: 'A', via: 'app', sec: 's2', e: { k: 'text', key: 'k8', word: 'w2' }, dt: 2000 },
      { t: 'task', dev: 'A', cmd: 'report', id: 'aaaaa', dt: 1000 },
    ],
  },
  // The part of case 2 that IS fixed (383b5af / b8e9953 in the app): the CLI
  // uploads, byte for byte, a save the app still has in its debounce (the phone
  // had moved the note, so the command resolves the folder); the user then goes
  // on typing on that line.
  'case2-fixed-part': {
    devices: ['A', 'M'],
    init: { s1: C3, s2: S2 },
    steps: [
      { t: 'task', dev: 'A', cmd: 'report', id: 'aaaaa' },
      { t: 'sync', dev: 'A', dt: 20_000 },
      { t: 'sync', dev: 'M', dt: 2000 },
      { t: 'edit', dev: 'M', sec: 's1', e: { k: 'text', key: 'k1', word: 'w1' }, dt: 20_000 },
      { t: 'fire', dev: 'M', dt: 6000 },
      { t: 'edit', dev: 'A', via: 'app', sec: 's2', e: { k: 'text', key: 'k8', word: 'w2' }, dt: 20_000 },
      { t: 'task', dev: 'A', cmd: 'report', id: 'aaaaa', dt: 1000 },
      { t: 'edit', dev: 'A', via: 'app', sec: 's2', e: { k: 'text', key: 'k8', word: 'w3' }, dt: 1000 },
    ],
  },
  // 24-11 18:40 — the phone uploads twice; the app pulls the first upload; the
  // CLI then pulls with a base older than the app's (39348e6 / 139c6b7).
  case1: {
    devices: ['A', 'M'],
    init: { s1: C3, s2: S2 },
    steps: [
      { t: 'edit', dev: 'M', sec: 's1', e: { k: 'text', key: 'k1', word: 'w1' } },
      { t: 'edit', dev: 'M', sec: 's2', e: { k: 'text', key: 'k8', word: 'w2' }, dt: 500 },
      { t: 'fire', dev: 'M', dt: 6000 },
      { t: 'sync', dev: 'A', dt: 20_000 },
      { t: 'edit', dev: 'M', sec: 's1', e: { k: 'text', key: 'k1', word: 'w3' }, dt: 20_000 },
      { t: 'edit', dev: 'M', sec: 's2', e: { k: 'add', key: 'k10', after: 'k8', task: false }, dt: 500 },
      { t: 'edit', dev: 'M', sec: 's2', e: { k: 'delete', key: 'k9' }, dt: 500 },
      { t: 'fire', dev: 'M', dt: 6000 },
      { t: 'task', dev: 'A', cmd: 'start', id: 'bbbbb', dt: 20_000 },
    ],
  },
}

// Findings of the audit's parts, as scenarios (each fails today on the backends listed in KNOWN_FAILURES).
const SMALL = { s1: ['- [ ] item k1', `- [ ] item k2 ${ROBOT}aaaaa:running`, '- [ ] item k3'].join('\n'), s2: S2 }
const findings: Record<string, (backend: Backend) => Omit<Scenario, 'backend' | 'seed'>> = {
  // The upload of a save lands, its answer is lost, the user fixes the same line and the app restarts.
  // (The request that carries the section: the 4th of the push on GitHub, the 2nd on Cloud.)
  'lost-answer-app-restart': (backend) => ({
    devices: ['A'],
    init: SMALL,
    steps: [
      { t: 'edit', dev: 'A', via: 'app', sec: 's2', e: { k: 'text', key: 'k8', word: 'w1' } },
      { t: 'fire', dev: 'A', net: { faults: { [backend === 'github' ? 4 : 2]: 'lost' } } },
      { t: 'edit', dev: 'A', via: 'app', sec: 's2', e: { k: 'text', key: 'k8', word: 'w2' }, dt: 1000 },
      { t: 'restart', dev: 'A', dt: 1000 },
    ],
  }),
  // The same with the CLI: `noteflow set`, the answer of the section's upload is lost, `set` again on that line.
  'lost-answer-cli': (backend) => ({
    devices: ['A'],
    init: SMALL,
    steps: [
      { t: 'edit', dev: 'A', via: 'cli', sec: 's2', e: { k: 'text', key: 'k8', word: 'w1' }, net: { faults: { [backend === 'github' ? 4 : 6]: 'lost' } } },
      { t: 'edit', dev: 'A', via: 'cli', sec: 's2', e: { k: 'text', key: 'k8', word: 'w2' }, dt: 20_000 },
    ],
  }),
  // No move at all: another device ticks the plain task NEXT to the agent's, the CLI finishes the agent's.
  'contiguous-lines': () => ({
    devices: ['A', 'B'],
    init: SMALL,
    steps: [
      { t: 'edit', dev: 'B', sec: 's1', e: { k: 'check', key: 'k1' } },
      { t: 'fire', dev: 'B' },
      { t: 'task', dev: 'A', cmd: 'finish', id: 'aaaaa', dt: 60_000 },
    ],
  }),
  // One computer against itself: the CLI writes a line, the user then ticks and moves ANOTHER one in the app.
  'same-pc-cli-then-app': () => ({
    devices: ['A'],
    init: { s1: '- [ ] item k1\n- [ ] item k3', s2: S2 },
    steps: [
      { t: 'edit', dev: 'A', via: 'cli', sec: 's1', e: { k: 'text', key: 'k3', word: 'w1' } },
      { t: 'edit', dev: 'A', via: 'app', sec: 's1', e: { k: 'checkMove', key: 'k1' } },
    ],
  }),
}

describe.each(['github', 'cloud'] as Backend[])('the real cases on %s', (backend) => {
  const all = { ...cases, ...Object.fromEntries(Object.entries(findings).map(([name, make]) => [name, make(backend)])) }
  for (const [name, sc] of Object.entries(all)) {
    const id = `${name} ${backend}`
    const run = id in KNOWN_FAILURES ? it.fails : it
    run(`${name}: no invariant is violated${id in KNOWN_FAILURES ? ` — KNOWN FAILURE: ${KNOWN_FAILURES[id]}` : ''}`, async () => {
      const outcome = await runScenario({ ...sc, backend, seed: 1 })
      record(`${name}-${backend}`, outcome.report)
      expect(outcome.skipped, 'every step of a fixed case must run').toBe(0)
      expect(outcome.compatible, 'the oracle must call these operations compatible').toBe(true)
      expect(signatures(outcome), outcome.report).toEqual([])
    }, 120_000)
  }
})
