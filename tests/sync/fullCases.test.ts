// What the full generator (harness/full.ts) found in the production code, reduced to
// a few steps each, on the REAL engines. Every case states which invariants it breaks
// TODAY on each backend (KNOWN): the suite stays green; a fix makes its test fail
// until the entry says [] (the behaviour wanted). A new violation fails it too.
//   SYNC_CASES_PIN=1 → writes what KNOWN should say to <tmp>/noteflow-sync-harness/full-cases.txt
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ROBOT, type Edit } from './harness/doc'
import { runScenario, signatures, type Dev, type NoteInit, type Scenario, type Step } from './harness/scenario'
import type { Backend } from './harness/sim'
import { generateFull } from './harness/full'

const PLAN: NoteInit = {
  key: 'plan', dir: 'plan-abc12345', title: 'Plan',
  sections: [
    { id: 's1', name: 'Tasks', content: ['- [ ] item k11', `- [ ] item k12 ${ROBOT}aaaaa:running`, `- [ ] item k13 ${ROBOT}bbbbb:queued`].join('\n') },
    { id: 's2', name: 'Notes', content: 'nota k14\nnota k15' },
    { id: 's3', name: 'Datos', content: 'nota k16' },
  ],
}
const OTHER: NoteInit = { key: 'otra', dir: 'otra-def67890', title: 'Otra', sections: [{ id: 'o1', name: 'Texto', content: 'nota k30' }] }
const OFFLINE = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, 'cut' as const]))
/** The notes a generated scenario starts with (a few cases need their shape: a table, an agents section). */
const notesOf = (seed: number): NoteInit[] => generateFull(seed, { phone: 'none' }).notes as NoteInit[]
const type = (dev: Dev, sec: string, key: string, word: string, dt = 2000): Step => ({ t: 'edit', dev, via: 'app', note: 'plan', sec, e: { k: 'text', key, word }, dt })

/** What A does before B (which pulls it all) deletes the note: each item or field changed twice. */
const appEdit = (sec: string, e: Edit): Step => ({ t: 'edit', dev: 'A', via: 'app', note: 'plan', sec, e })
const DOMINATED: Record<string, Step[]> = {
  'task-started-and-finished': [
    { t: 'task', dev: 'A', cmd: 'start', id: 'bbbbb', note: 'plan', sec: 's1' },
    { t: 'task', dev: 'A', cmd: 'finish', id: 'bbbbb', note: 'plan', sec: 's1', token: 'r1' },
  ],
  'box-ticked-and-unticked': [appEdit('s1', { k: 'check', key: 'k11' }), appEdit('s1', { k: 'uncheck', key: 'k11' })],
  'moved-then-line-above-deleted': [appEdit('s1', { k: 'move', key: 'k13', to: 'up' }), appEdit('s1', { k: 'delete', key: 'k11' })],
  'section-renamed-twice': [
    { t: 'rename', dev: 'A', via: 'app', note: 'plan', sec: 's2', name: 'Uno' },
    { t: 'rename', dev: 'A', via: 'app', note: 'plan', sec: 's2', name: 'Dos' },
  ],
  'title-changed-twice': [
    { t: 'noteMeta', dev: 'A', via: 'app', note: 'plan', field: 'title', value: 'Uno' },
    { t: 'noteMeta', dev: 'A', via: 'app', note: 'plan', field: 'title', value: 'Dos' },
  ],
  'sections-reordered-twice': [
    { t: 'secOrder', dev: 'A', note: 'plan', sec: 's3', to: 'first' },
    { t: 'secOrder', dev: 'A', note: 'plan', sec: 's2', to: 'first' },
  ],
}

/**
 * Two machines start one task (the reviewer's doubleClaim): A's claim is on its way when B's user puts the task back and B starts it.
 * `second`: what A does meanwhile on another task of the note — another start, or a report (it moves the base of the note to the
 * version with B's claim: the claim of A, judged over that base, took B's for nobody's).
 */
const doubleClaim = (hold: number, cutFrom: number, second: 'start' | 'report' = 'start'): Case => ({
  why: 'A starts aaaaa (its request HOLD held); meanwhile B pulls, B\'s user puts the task back in the queue, B starts it (3 requests from CUT cut) and another start of A runs. Before: on GitHub A took its own line by its bytes (upOnce) and set its agent to work too; on Cloud the same through doneWhole: two agents on one task',
  devices: ['A', 'B'],
  classic: { s1: `- [ ] item k1 ${ROBOT}aaaaa:queued\n- [ ] item k3 ${ROBOT}ccccc:queued\n- [ ] item k4 ${ROBOT}ddddd:queued\n- [ ] item k5 ${ROBOT}eeeee:queued`, s2: 'nota k8' },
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
      second === 'start' ? { t: 'task', dev: 'A', cmd: 'start', id: 'eeeee', dt: 300 } : { t: 'task', dev: 'A', cmd: 'report', id: 'ddddd', dt: 300 },
    ] } },
  ],
})

/** A's start of aaaaa waits at its request HOLD while B starts it too; A's clock SKEW ahead (the reviewer's skewClaim). */
const skewClaim = (hold: number, skew: number): Case => ({
  why: `GitHub: A starts aaaaa (its request ${hold} held, its clock ${skew / 60_000} min ahead) while B starts it. Before: the claims were told apart by startedAt alone and merged key by key — the later startedAt (A's) with B's machine, B confirmed by its line, A by its startedAt: two agents on one task`,
  devices: ['A', 'B'],
  notes: [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: `- [ ] item k11\n- [ ] item k12 ${ROBOT}aaaaa:queued\n- [ ] item k13 ${ROBOT}bbbbb:running` }] }],
  steps: [
    { t: 'task', dev: 'A', cmd: 'report', id: 'bbbbb', note: 'plan', sec: 's1', dt: 2000 },
    ...(skew ? [{ t: 'skew', dev: 'A', ms: skew } as Step] : []),
    { t: 'task', dev: 'A', cmd: 'start', id: 'aaaaa', note: 'plan', sec: 's1', dt: 2000, net: { hold, during: [
      { t: 'task', dev: 'B', cmd: 'start', id: 'aaaaa', note: 'plan', sec: 's1', dt: 500 },
    ] } },
  ],
  only: 'github',
})

interface Case {
  /** Why it fails, in a line. */
  why: string
  devices: Dev[]
  steps: Step[] | ((backend: Backend) => Step[])
  notes?: NoteInit[]
  /** It converges on its own, without the manual `noteflow pull` + `push` the harness tries last. */
  settles?: true
  /** Which phone M is (default 'new': today's; 'old': the engine it had before). */
  phone?: 'old' | 'new'
  /** Only on this backend (a held request whose number is the other one's on the other). */
  only?: Backend
  /** Steps that end refused, rightly (by default every step runs). */
  skips?: number
  /** The classic shape (one note, sections s1/s2 from these texts) instead of `notes`. */
  classic?: { s1: string; s2: string }
}

const CASES: Record<string, Case> = {
  'report-overwritten-by-a-restart': {
    why: 'Cloud: agent.md uploaded by the CLI has no base in the app; at its restart the app keeps its older copy (by `updated`) and its catch-up uploads it over the report',
    devices: ['A', 'B'],
    steps: [
      { t: 'task', dev: 'A', cmd: 'start', id: 'bbbbb', note: 'plan', sec: 's1' },
      { t: 'queue', dev: 'B', via: 'cli', note: 'plan', sec: 's1', key: 'k11', id: '' },
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's1', e: { k: 'add', key: 'k20', after: null, task: true } },
      { t: 'task', dev: 'A', cmd: 'finish', id: 'bbbbb', note: 'plan', sec: 's1', token: 'r1' },
      { t: 'restart', dev: 'B' },
    ],
  },
  'section-text-overwritten-by-a-restart': {
    why: 'Cloud: a section the CLI created has no base in the app; another device writes in it; the app restarts and uploads its empty copy over it',
    devices: ['A', 'B'],
    notes: [PLAN, OTHER],
    steps: [
      { t: 'secAdd', dev: 'A', via: 'cli', note: 'plan', sec: 'c1', name: 'Nueva c1', content: '', dt: 500 },
      { t: 'sync', dev: 'B', dt: 300_000 },
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 'c1', e: { k: 'add', key: 'k21', after: null, task: true }, dt: 500 },
      { t: 'edit', dev: 'A', via: 'cli', note: 'otra', sec: 'o1', e: { k: 'add', key: 'k22', after: null, task: false }, dt: 6000 },
      type('A', 's3', 'k16', 'w2'),
      { t: 'restart', dev: 'A', dt: 500 },
    ],
  },
  'section-deleted-against-an-edit-ends-unlisted': {
    why: 'both: an edit elsewhere beats the deletion of its section, but note.md no longer lists the file (invisible text)',
    devices: ['A', 'B'],
    steps: [type('A', 's1', 'k11', 'w1'), type('B', 's3', 'k16', 'w2'), { t: 'secDel', dev: 'B', via: 'app', note: 'plan', sec: 's1', dt: 20_000 }, type('B', 's2', 'k14', 'w3', 500)],
  },
  'note-deletion-cut-half-way': {
    why: 'GitHub: the DELETE of note.md fails and the sections are deleted all the same; an edit elsewhere brings note.md back without them',
    devices: ['A', 'B'],
    steps: [{ t: 'noteDel', dev: 'B', via: 'app', note: 'plan', net: { faults: { 3: 'cut' } } }, type('A', 's2', 'k14', 'w2')],
  },
  'groups-of-two-devices': {
    settles: true,
    why: 'Cloud: groups.json has no merge with a base: of two groups added on two devices one is lost',
    devices: ['A', 'B'],
    steps: [{ t: 'group', dev: 'B', via: 'app', op: 'add', id: 'g1', name: 'GB' }, { t: 'group', dev: 'A', via: 'app', op: 'add', id: 'g2', name: 'GA', dt: 500 }],
  },
  'group-created-by-the-cli': {
    settles: true,
    why: 'Cloud: a group the CLI creates is not journaled; the next pull of the app with any groups.json row writes over it',
    devices: ['A', 'B'],
    steps: [{ t: 'group', dev: 'B', via: 'app', op: 'add', id: 'g1', name: 'GB' }, { t: 'fire', dev: 'B' }, { t: 'group', dev: 'A', via: 'cli', op: 'add', id: 'g2', name: 'GA' }, { t: 'sync', dev: 'A' }],
  },
  'group-created-by-the-cli-alone': {
    settles: true,
    why: 'Cloud: `noteflow group create` writes groups.json and nothing else; the app, with no base to tell an edit, takes the remote over it at its next pull',
    devices: ['A'],
    steps: [{ t: 'group', dev: 'A', via: 'cli', op: 'add', id: 'g1', name: 'GA' }],
  },
  'group-deleted-by-the-cli': {
    settles: true,
    why: 'Cloud: a group the CLI deletes comes back with the next groups.json of the app',
    devices: ['A', 'B'],
    steps: [{ t: 'group', dev: 'B', via: 'cli', op: 'del', id: 'grp00001', name: 'Uno' }, { t: 'group', dev: 'A', via: 'app', op: 'add', id: 'g2', name: 'GA' }],
  },
  'group-deleted-while-a-note-joins-it': {
    settles: true,
    why: "Cloud: a group deleted on A while B moves a note into it and adds another group came back with B's groups.json (no base: the union resurrected it); the deletion must win, the note keeps a dangling id",
    devices: ['A', 'B'],
    steps: [
      { t: 'group', dev: 'A', via: 'app', op: 'del', id: 'grp00001', name: 'Uno' },
      { t: 'noteMeta', dev: 'B', via: 'app', note: 'plan', field: 'group', value: 'grp00001', dt: 500 },
      { t: 'group', dev: 'B', via: 'app', op: 'add', id: 'g2', name: 'GB', dt: 500 },
    ],
  },
  'group-renamed-on-both': {
    settles: true,
    why: 'guard: a group renamed on both devices, plus a group added on one, must converge (either name) without losing the addition',
    devices: ['A', 'B'],
    steps: [
      { t: 'group', dev: 'A', via: 'app', op: 'rename', id: 'grp00001', name: 'Dos' },
      { t: 'group', dev: 'B', via: 'app', op: 'rename', id: 'grp00001', name: 'Tres', dt: 500 },
      { t: 'group', dev: 'B', via: 'app', op: 'add', id: 'g2', name: 'GB', dt: 500 },
    ],
  },
  'group-created-offline': {
    settles: true,
    why: 'guard: a group created by the app without network goes up once it is back, merged with the one the other device added meanwhile',
    devices: ['A', 'B'],
    steps: [
      { t: 'group', dev: 'A', via: 'app', op: 'add', id: 'g1', name: 'GA' },
      { t: 'fire', dev: 'A', net: { faults: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, 'cut' as const])) } },
      { t: 'group', dev: 'B', via: 'app', op: 'add', id: 'g2', name: 'GB' },
      { t: 'fire', dev: 'B' },
      { t: 'sync', dev: 'A', dt: 30_000 },
    ],
  },
  'group-created-by-the-cli-offline': {
    settles: true,
    why: 'Cloud: `noteflow group create` without network was never uploaded nor journaled; the app took the remote over it',
    devices: ['A', 'B'],
    steps: [
      { t: 'group', dev: 'A', via: 'cli', op: 'add', id: 'g1', name: 'GA', net: { faults: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, 'cut' as const])) } },
      { t: 'group', dev: 'B', via: 'app', op: 'add', id: 'g2', name: 'GB' },
      { t: 'fire', dev: 'B' },
    ],
  },
  'groups-after-a-lost-state': {
    settles: true,
    why: 'Cloud: the app lost its sync state; a group it creates then was uploaded blind (no base) or taken over by the remote',
    devices: ['A', 'B'],
    steps: [
      { t: 'group', dev: 'B', via: 'app', op: 'add', id: 'g1', name: 'GB' },
      { t: 'fire', dev: 'B' },
      { t: 'lose', dev: 'A', who: 'app' },
      { t: 'group', dev: 'A', via: 'app', op: 'add', id: 'g2', name: 'GA' },
      { t: 'group', dev: 'B', via: 'app', op: 'add', id: 'g3', name: 'GB2', dt: 500 },
    ],
  },
  'groups-after-a-lost-cli-state': {
    settles: true,
    why: 'Cloud: the same when the CLI lost its sync state',
    devices: ['A', 'B'],
    steps: [
      { t: 'group', dev: 'B', via: 'app', op: 'add', id: 'g1', name: 'GB' },
      { t: 'fire', dev: 'B' },
      { t: 'lose', dev: 'A', who: 'cli' },
      { t: 'group', dev: 'A', via: 'cli', op: 'add', id: 'g2', name: 'GA' },
      { t: 'group', dev: 'B', via: 'app', op: 'add', id: 'g3', name: 'GB2', dt: 500 },
    ],
  },
  'push-brings-a-deleted-note-back': {
    why: 'GitHub: `noteflow push` uploads again a note another device deleted, with nothing changed here',
    devices: ['A', 'B'],
    steps: [{ t: 'noteDel', dev: 'B', via: 'app', note: 'plan' }, { t: 'cli', dev: 'A', cmd: 'push' }],
  },
  'push-brings-back-a-note-deleted-after-seeing-it': {
    why: 'GitHub: the same, when the device that deleted the note had pulled the last edit first (a deletion that saw everything)',
    devices: ['A', 'B'],
    steps: [type('A', 's2', 'k14', 'w1'), { t: 'fire', dev: 'A' }, { t: 'sync', dev: 'B', dt: 30_000 }, { t: 'noteDel', dev: 'B', via: 'app', note: 'plan', dt: 60_000 }, { t: 'cli', dev: 'A', cmd: 'push' }],
  },
  ...Object.fromEntries(Object.entries(DOMINATED).map(([name, before]): [string, Case] => [`push-brings-back-a-note-deleted-after-seeing-it-${name}`, {
    why: 'GitHub: the same, when what the deleter saw had changed more than once (the oracle must take the last change as seen)',
    devices: ['A', 'B'],
    steps: [...before, { t: 'fire', dev: 'A' }, { t: 'sync', dev: 'B', dt: 30_000 }, { t: 'noteDel', dev: 'B', via: 'app', note: 'plan', dt: 60_000 }, { t: 'cli', dev: 'A', cmd: 'push' }],
  }])),
  // The oracle itself: a later change of the deleter does not make it have seen an earlier one of another device
  // (a true conflict: the note may stay), and lines moved later do not hide a move it did see.
  'deleter-wrote-the-same-line-without-seeing-it': {
    why: '',
    devices: ['A', 'B'],
    steps: [type('A', 's2', 'k14', 'w1'), { t: 'fire', dev: 'A' }, type('B', 's2', 'k14', 'w2'), { t: 'noteDel', dev: 'B', via: 'app', note: 'plan' }],
  },
  'deleter-unqueued-a-task-started-elsewhere': {
    why: '',
    devices: ['A', 'B'],
    steps: [{ t: 'task', dev: 'A', cmd: 'start', id: 'bbbbb', note: 'plan', sec: 's1' }, { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's1', e: { k: 'check', key: 'k13' } }, { t: 'noteDel', dev: 'B', via: 'app', note: 'plan' }],
  },
  'push-brings-back-a-note-deleted-after-seeing-it-moved-then-another-moved': {
    why: 'GitHub: the same, when the deleter had seen the move of A and then moved another line itself',
    devices: ['A', 'B'],
    steps: [
      appEdit('s1', { k: 'move', key: 'k13', to: 'up' }), { t: 'fire', dev: 'A' }, { t: 'sync', dev: 'B', dt: 30_000 },
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's1', e: { k: 'move', key: 'k11', to: 'end' } }, { t: 'fire', dev: 'B' },
      { t: 'noteDel', dev: 'B', via: 'app', note: 'plan', dt: 60_000 }, { t: 'cli', dev: 'A', cmd: 'push' },
    ],
  },
  'push-brings-back-a-section-deleted-after-seeing-it': {
    why: 'both: B deletes a section after pulling the two changes of a task of A; `noteflow push` of A puts the file back, unlisted',
    devices: ['A', 'B'],
    steps: [
      { t: 'task', dev: 'A', cmd: 'start', id: 'bbbbb', note: 'plan', sec: 's1' },
      { t: 'task', dev: 'A', cmd: 'finish', id: 'bbbbb', note: 'plan', sec: 's1', token: 'r1' },
      { t: 'sync', dev: 'B', dt: 30_000 }, { t: 'secDel', dev: 'B', via: 'app', note: 'plan', sec: 's1', dt: 60_000 }, { t: 'cli', dev: 'A', cmd: 'push' },
    ],
  },
  'remote-folder-over-an-unsent-cli-edit': {
    why: 'GitHub: a section deleted there and changed here sends the app down the old path (remote folder + copy of what it journaled): the CLI edit of another section, not sent, is lost',
    devices: ['A', 'B'],
    steps: [
      { t: 'queue', dev: 'A', via: 'app', note: 'plan', sec: 's1', key: 'k11', id: 'qw844' },
      { t: 'secDel', dev: 'B', via: 'app', note: 'plan', sec: 's1' },
      { t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's2', e: { k: 'text', key: 'k14', word: 'w3' }, net: { faults: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, 'cut' as const])) } },
    ],
  },
  'cli-section-delete-lost-answer': {
    why: 'Cloud: `section delete` whose request fails leaves no pending deletion: the file stays there, unlisted, and here it is gone',
    devices: ['A'],
    steps: [{ t: 'secDel', dev: 'A', via: 'cli', note: 'plan', sec: 's3', net: { faults: { 3: 'lost' } } }],
  },
  'app-state-lost-after-a-rejection': {
    why: 'Cloud: an upload refused (the CLI moved the file), then the sync state is lost: the bootstrap takes the remote over the unsent edit',
    devices: ['A'],
    steps: [
      { t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's1', e: { k: 'add', key: 'k20', after: 'k12', task: true } },
      type('A', 's1', 'k12', 'w1', 500),
      { t: 'lose', dev: 'A', who: 'app', dt: 300_000 },
    ],
  },
  'one-pc-pull-while-typing': {
    why: 'both: the app uploaded a line and the user keeps typing on it; a `noteflow pull` merges from the CLI\'s older base (one base per process: stage 7)',
    devices: ['A', 'B'],
    steps: [{ t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's1', e: { k: 'add', key: 'k20', after: 'k13', task: true } }, { t: 'fire', dev: 'A', dt: 6000 }, type('B', 's1', 'k20', 'w1'), { t: 'cli', dev: 'B', cmd: 'pull' }],
  },
  'one-pc-queue-then-check': {
    why: 'both: the CLI hands a task over and the app ticks it; the app merges from its older base and the marker comes back (stage 7)',
    devices: ['A'],
    steps: [{ t: 'queue', dev: 'A', via: 'cli', note: 'plan', sec: 's1', key: 'k11', id: '' }, { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's1', e: { k: 'check', key: 'k11' } }],
  },
  'claim-undone-by-another-cli': {
    why: 'both: a task in review is started on A while the CLI of B hands another one over from its older copy; B writes the old state into the block, and the merge of agent.md keeps it: the line says running, the block says review',
    devices: ['A', 'B'],
    notes: [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: `- [ ] item k15 ${ROBOT}aaaae:review\n- [ ] item k16` }] }],
    steps: [{ t: 'task', dev: 'A', cmd: 'start', id: '@k15', note: 'plan', sec: 's1' }, { t: 'queue', dev: 'B', via: 'cli', note: 'plan', sec: 's1', key: 'k16', id: '' }],
  },
  'offline-dismiss-undoes-a-claim': {
    why: 'GitHub: a `task dismiss` without network on A, then B starts another task of the note; when A uploads its agent.md, the claim of B goes back to the old state (block failed, line running)',
    devices: ['A', 'B'],
    notes: [{ key: 'otra', dir: 'otra-def67890', title: 'Otra', sections: [{ id: 'o1', name: 'Lista', content: `- [x] item k28 ${ROBOT}ccccb:done\n- [ ] item k29 ${ROBOT}ccccc:failed` }] }],
    steps: [
      { t: 'task', dev: 'A', cmd: 'dismiss', id: '@k28', note: 'otra', sec: 'o1', net: { faults: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, 'cut' as const])) } },
      { t: 'task', dev: 'B', cmd: 'start', id: '@k29', note: 'otra', sec: 'o1' },
    ],
  },
  // ── Production pass, front P3 (seeds of the 63000 campaign, reduced) ──
  'claim-under-an-old-block-by-dates': {
    why: 'Cloud: B starts k11; A dismisses k14 and its answer is lost; the pull of A takes its agent.md (no base, newer note.md) over the claim of B by the dates rule: line running, block failed without startedAt (63021)',
    devices: ['A', 'B'],
    notes: [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: `- [ ] item k11 ${ROBOT}aaaaa:failed\n- [ ] item k14 ${ROBOT}aaaad:review` }] }],
    steps: [
      { t: 'task', dev: 'B', cmd: 'start', id: '@k11', note: 'plan', sec: 's1' },
      { t: 'task', dev: 'A', cmd: 'dismiss', id: '@k14', note: 'plan', sec: 's1', net: { faults: { 4: 'lost' } } },
    ],
  },
  'finish-up-whole-then-dismissed-elsewhere': {
    why: 'both: the finish put its line and block up, B dismissed the task over them; the finish, redone for its note.md, said it failed (63096; the held request is the 6th on GitHub, the 7th on Cloud)',
    devices: ['A', 'B'],
    notes: [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: `- [ ] item k14 ${ROBOT}aaaad:running` }] }],
    steps: (b) => [{ t: 'task', dev: 'A', cmd: 'finish', id: '@k14', note: 'plan', sec: 's1', token: 'r1', net: { hold: b === 'github' ? 6 : 8, during: [{ t: 'task', dev: 'B', cmd: 'dismiss', id: '@k14', note: 'plan', sec: 's1', dt: 500 }] } }],
  },
  'ask-up-whole-then-finished-here': {
    why: 'both: the ask put its line up (GitHub: and its block; Cloud: its block went up in the write of the finish, which read it), a finish of this computer closed the task; the ask, redone for its note.md, said "Not saved" (63491, 69130; the held request is the 6th on GitHub, the 7th on Cloud)',
    devices: ['A'],
    notes: [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: `- [ ] item k12 ${ROBOT}aaaab:running` }] }],
    steps: (b) => [{ t: 'task', dev: 'A', cmd: 'ask', id: '@k12', note: 'plan', sec: 's1', net: { hold: b === 'github' ? 6 : 7, during: [{ t: 'task', dev: 'A', cmd: 'finish', id: '@k12', note: 'plan', sec: 's1', token: 'r1', dt: 500 }] } }],
  },
  'start-refused-after-pulling-the-claim': {
    why: 'oracle: B is refused (A started it); its pull brought the claim of A to its disk, which is not its effect (63454)',
    devices: ['A', 'B'],
    notes: [{ key: 'otra', dir: 'otra-def67890', title: 'Otra', sections: [{ id: 'o1', name: 'Lista', content: `- [ ] item k29 ${ROBOT}ccccb:queued` }] }],
    steps: [{ t: 'task', dev: 'A', cmd: 'start', id: '@k29', note: 'otra', sec: 'o1' }, { t: 'task', dev: 'B', cmd: 'start', id: '@k29', note: 'otra', sec: 'o1' }],
  },
  'claim-own-line-taken-for-another': {
    only: 'github', // (on Cloud no held request makes it: the start in between pulls first, and its upload carries the first one's agent.md whole, claim included)
    why: 'GitHub: a start put its line up; another start of this computer sent agent.md without its claim (the remote had none) before its own agent.md; redone, the first start took its own line for somebody else\'s claim and refused itself (the run with real processes)',
    devices: ['A'],
    notes: [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: `- [ ] item k1 ${ROBOT}aaaaa:queued\n- [ ] item k2 ${ROBOT}bbbbb:queued\n- [ ] item k3 ${ROBOT}ccccc:queued` }] }],
    steps: [
      { t: 'task', dev: 'A', cmd: 'start', id: 'ccccc', note: 'plan', sec: 's1', dt: 6000 },
      { t: 'task', dev: 'A', cmd: 'finish', id: 'ccccc', note: 'plan', sec: 's1', dt: 6000 },
      { t: 'task', dev: 'A', cmd: 'start', id: 'aaaaa', note: 'plan', sec: 's1', dt: 6000, net: { hold: 11, during: [{ t: 'task', dev: 'A', cmd: 'start', id: 'bbbbb', note: 'plan', sec: 's1', dt: 300 }] } },
    ],
  },
  'claim-over-a-merge-with-two-versions-of-the-line': {
    why: 'oracle: the pull of the start left the two versions of the line here (⚠️); the marker it took off the second one is no change of the remote, which has one version, claimed (63339)',
    devices: ['A', 'B'],
    notes: [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: `- [ ] item k13 ${ROBOT}aaaac:queued` }] }],
    steps: [
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's1', e: { k: 'text', key: 'k13', word: 'w1' } },
      { t: 'edit', dev: 'B', via: 'cli', note: 'plan', sec: 's1', e: { k: 'text', key: 'k13', word: 'w3' } },
      { t: 'task', dev: 'A', cmd: 'start', id: '@k13', note: 'plan', sec: 's1' },
    ],
  },
  'start-pulls-a-conflict-copy-and-says-synced': {
    why: 'GitHub: the pull of a start makes a conflict copy (a section deleted there, edited here) and leaves it unsent: the start said "Synced" with the copy only here (63504)',
    devices: ['A', 'B'],
    notes: [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: '- [ ] item k11' }, { id: 's4', name: 'Agents', content: `- [ ] item k23 ${ROBOT}bbbba:review` }] }],
    steps: [
      { t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's1', e: { k: 'text', key: 'k11', word: 'w1' }, net: { faults: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, 'cut' as const])) } },
      { t: 'secDel', dev: 'B', via: 'app', note: 'plan', sec: 's1' },
      { t: 'task', dev: 'A', cmd: 'start', id: '@k23', note: 'plan', sec: 's4' },
    ],
  },
  'edit-held-then-note-deleted-here': {
    why: 'Cloud: an edit put its section up; `noteflow delete` of this computer deleted the note meanwhile; the edit said "uploaded again, whole" (nothing was) and left its files pending (63571)',
    devices: ['A'],
    notes: [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: '- [ ] item k12' }] }],
    steps: [{ t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's1', e: { k: 'add', key: 'k27', after: 'k12', task: true }, net: { hold: 7, during: [{ t: 'noteDel', dev: 'A', via: 'cli', note: 'plan', dt: 500 }] } }],
  },
  'cli-settle-over-an-app-move': {
    why: 'both: the app moves a line while the upload of a CLI edit of the same section is held; the CLI brings its disk to what it uploaded and the move is lost (63187)',
    devices: ['A'],
    notes: [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's4', name: 'Agents', content: '- [ ] item k22' }] }],
    steps: [
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's4', e: { k: 'add', key: '\u{1F4C5}2026-12-04', after: 'k22', task: true } },
      { t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's4', e: { k: 'check', key: '\u{1F4C5}2026-12-04' }, net: { hold: 7, during: [{ t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's4', e: { k: 'move', key: 'k22', to: 'down' }, dt: 500 }] } },
    ],
  },
  'agent-md-pending-for-a-change-of-the-app': {
    why: 'oracle: the app ticked another task and its sync put that state in the block too (agentDocWithLineStates; not uploaded yet); a finish went up: agent.md stays pending for the change of the app, not for the finish (66246; the oracle used to count it)',
    devices: ['A'],
    notes: [{ key: 'otra', dir: 'otra-def67890', title: 'Otra', sections: [{ id: 'o1', name: 'Lista', content: `- [ ] item k23 ${ROBOT}cccca:queued\n- [ ] item k24 ${ROBOT}ccccb:failed` }] }],
    steps: [
      { t: 'task', dev: 'A', cmd: 'start', id: '@k23', note: 'otra', sec: 'o1', dt: 500 },
      { t: 'edit', dev: 'A', via: 'app', note: 'otra', sec: 'o1', e: { k: 'checkMove', key: 'k24' }, dt: 20_000 },
      { t: 'sync', dev: 'A' },
      { t: 'task', dev: 'A', cmd: 'finish', id: '@k23', note: 'otra', sec: 'o1', token: 'r1', dt: 1000 },
    ],
  },
  'push-takes-a-held-finish-along': {
    why: 'Cloud: a finish waits at its request 6; `noteflow push` of this computer sent its files (the finish had them on their way), a dismiss here then removed the task; the finish, refused, said nothing was uploaded (61018)',
    only: 'cloud',
    skips: 1, // the finish: the task is gone when its turn comes, and nothing of it went up
    devices: ['A'],
    notes: [{ key: 'otra', dir: 'otra-def67890', title: 'Otra', sections: [{ id: 'o1', name: 'Lista', content: `- [ ] item k26 ${ROBOT}ccccb:running` }] }],
    steps: [{ t: 'task', dev: 'A', cmd: 'finish', id: '@k26', note: 'otra', sec: 'o1', token: 'r1', net: { hold: 6, during: [{ t: 'cli', dev: 'A', cmd: 'push', dt: 500 }, { t: 'task', dev: 'A', cmd: 'dismiss', id: '@k26', note: 'otra', sec: 'o1', dt: 500 }] } }],
  },
  'table-two-way-without-a-base': {
    why: 'Cloud: B lost its sync state and adds a row; A types in another row; without a base the table is not merged row by row (mergeRow needs the base row): whole into a ⚠️ block (63487)',
    devices: ['A', 'B'],
    notes: [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's3', name: 'Datos', content: '\n| fila | dato |\n| --- | --- |\n| fila k20 | uno |\n| fila k22 | tres |' }] }],
    steps: [
      { t: 'lose', dev: 'B', who: 'app' },
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's3', e: { k: 'add', key: 'k27', after: 'k20', task: false } },
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's3', e: { k: 'text', key: 'k22', word: 'w2' } },
    ],
  },
  'offline-claim-sets-no-agent': {
    why: 'A starts the task; B, without network, starts it too (its pull and its upload never get there): a claim nobody else can see must not set an agent to work',
    skips: 1, // B's start: refused, rightly
    devices: ['A', 'B'],
    notes: [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: `- [ ] item k11 ${ROBOT}aaaaa:queued` }] }],
    steps: [
      { t: 'task', dev: 'A', cmd: 'start', id: '@k11', note: 'plan', sec: 's1' },
      { t: 'task', dev: 'B', cmd: 'start', id: '@k11', note: 'plan', sec: 's1', net: { faults: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, 'cut' as const])) } },
    ],
  },
  'start-held-then-ask-here': {
    why: 'both: a start waits at its request (GitHub 8th, Cloud 6th) and the agent asks meanwhile (an ask of this computer, over the claim on disk); the start, redone, claimed again over the ask: the question gone, its block running under a waiting line (the reviewer\'s startAsk)',
    devices: ['A'],
    notes: [{ key: 'otra', dir: 'otra-def67890', title: 'Otra', sections: [{ id: 'o1', name: 'Lista', content: `- [ ] item k18 ${ROBOT}cccca:failed` }] }],
    steps: (b) => [{ t: 'task', dev: 'A', cmd: 'start', id: '@k18', note: 'otra', sec: 'o1', net: { hold: b === 'github' ? 8 : 6, during: [{ t: 'task', dev: 'A', cmd: 'ask', id: '@k18', note: 'otra', sec: 'o1', dt: 500 }] } }],
  },
  'finish-held-while-the-app-puts-the-task-back': {
    why: 'both: a finish waits at its request (GitHub 6th, Cloud 8th) while the app puts the task back in the queue; the app has the last word on the state, and the report of the finish is still watched (mechanismMutants: lostReport)',
    devices: ['A', 'B'],
    notes: [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: `- [ ] item k11\n- [ ] item k12 ${ROBOT}aaaaa:running` }] }],
    steps: (b) => [{ t: 'task', dev: 'A', cmd: 'finish', id: 'aaaaa', note: 'plan', sec: 's1', token: 'r1', dt: 6000, net: { hold: b === 'github' ? 6 : 8, during: [
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's1', e: { k: 'agent', key: 'k12', state: 'queued' }, dt: 300 },
      { t: 'fire', dev: 'A', dt: 6000 },
    ] } }],
  },
  'ask-half-up-then-finished-elsewhere': {
    why: 'both: an ask put its line up (waiting) and waits to send its block; meanwhile B pulls and finishes the task over that line; the ask, refused, can not take back a line B already wrote over (open: only a block-first order for every task command would avoid it, and that moves a task brought from another section later; see prod-p3)',
    devices: ['A', 'B'],
    skips: 1,
    notes: [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: `- [ ] item k12 ${ROBOT}aaaab:running` }] }],
    steps: (b) => [{ t: 'task', dev: 'A', cmd: 'ask', id: '@k12', note: 'plan', sec: 's1', net: { hold: b === 'github' ? 5 : 7, during: [
      { t: 'cli', dev: 'B', cmd: 'pull', dt: 300 },
      { t: 'task', dev: 'B', cmd: 'finish', id: '@k12', note: 'plan', sec: 's1', token: 'r1', dt: 500 },
    ] } }],
  },
  'two-agents-on-one-task-github': { ...doubleClaim(12, 17), only: 'github' },
  'two-agents-on-one-task-cloud': { ...doubleClaim(8, 12), only: 'cloud' },
  // ── Second review of P3 (S1–S5) ──
  'two-agents-after-a-report-moved-the-base': {
    ...doubleClaim(12, 17, 'report'), only: 'github',
    why: 'GitHub (S3a): as two-agents-on-one-task, but A reports another task of the note meanwhile: that report brings B\'s claim here and moves the base of the note to it, so the claim of A, judged over that base, took B\'s running task for nobody\'s change. Now a claim is judged on the remote as it is: a live claim of another one there (or its block on its way) refuses it',
  },
  'two-agents-clock-ahead': skewClaim(11, 600_000),
  'two-agents-claims-merged': { ...skewClaim(5, 0), why: 'GitHub (S3b): A starts aaaaa (its request 5 held) while B starts it. Before: B confirmed by what it had put up, A by its startedAt on a block that the merge of the two claims made of both: two agents on one task' },
  'fail-held-while-this-computer-dismisses': {
    why: 'both (S4, open): a fail waits at its request (GitHub 5th, Cloud 7th) while a dismiss of the same computer takes the task out; the dismiss finds no agent.md there yet (nothing to delete) and says Synced, then the fail puts its agent.md up — the dismissed block is back. Two commands of one computer on a file the remote does not have yet; see prod-p3',
    devices: ['A'],
    notes: [{ key: 'otra', dir: 'otra-def67890', title: 'Otra', sections: [{ id: 'o1', name: 'Lista', content: `- [ ] item k26 ${ROBOT}cccca:review\n- [ ] item k27 ${ROBOT}ccccb:running` }] }],
    steps: (b) => [{ t: 'task', dev: 'A', cmd: 'fail', id: '@k27', note: 'otra', sec: 'o1', net: { hold: b === 'github' ? 5 : 7, during: [{ t: 'task', dev: 'A', cmd: 'dismiss', id: '@k27', note: 'otra', sec: 'o1', dt: 500 }] } }],
  },
  'cli-state-lost-loses-an-app-line': {
    why: 'Cloud: the CLI of B lost its sync state; the app of B adds a line; the next command of the CLI (without bases) writes the remote over it',
    devices: ['A', 'B'],
    notes: [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [
      { id: 's1', name: 'Tasks', content: '- [ ] regar las plantas 📅2026-12-01' },
      { id: 's4', name: 'Agents', content: `- [ ] item k18 ${ROBOT}bbbba:running\n- [ ] item k19\n- [ ] item k20` },
    ] }],
    steps: [
      { t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's1', e: { k: 'check', key: '📅2026-12-01' }, dt: 500 },
      { t: 'lose', dev: 'B', who: 'cli', dt: 6000 },
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's1', e: { k: 'add', key: 'k22', after: null, task: true }, dt: 500 },
      { t: 'task', dev: 'B', cmd: 'report', id: '@k18', note: 'plan', sec: 's4', token: 'r3', dt: 20_000 },
    ],
  },
  'section-deleted-on-an-older-note-md': {
    why: 'both: the CLI deletes a section from a note.md that still lists one another device deleted; its merge kept that one listed (its file still on this disk) and the app put it back up, listed without a file',
    devices: ['A', 'B'],
    steps: [
      { t: 'secDel', dev: 'B', via: 'app', note: 'plan', sec: 's1', dt: 500 }, { t: 'fire', dev: 'B', dt: 6000 },
      { t: 'secOrder', dev: 'A', note: 'plan', sec: 's2', to: 'last', dt: 500 }, { t: 'secDel', dev: 'A', via: 'cli', note: 'plan', sec: 's2' },
    ],
  },
  'section-edited-after-its-deletion-went-up': {
    why: 'Cloud: an edit made offline over a section another device deleted beats that deletion, but the note.md of the deleter (uploaded after) leaves it unlisted',
    devices: ['A', 'B'],
    notes: notesOf(63470),
    steps: [
      { t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's1', e: { k: 'checkMove', key: 'k12' }, dt: 500 },
      { t: 'secDel', dev: 'B', via: 'app', note: 'plan', sec: 's3', dt: 500 },
      { t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's3', e: { k: 'text', key: 'k21', word: 'w1' }, dt: 500, net: { faults: OFFLINE } },
      { t: 'sync', dev: 'B', dt: 20_000 },
    ],
  },
  'section-edited-while-its-deletion-waits': {
    why: 'GitHub: the deleter merges its note.md before the edit lands; the editor then takes that note.md as a fast-forward and leaves its own section unlisted',
    devices: ['A', 'B'],
    notes: notesOf(63541),
    steps: [
      { t: 'task', dev: 'A', cmd: 'ask', id: '@k11', note: 'plan', sec: 's1', token: 'q1' },
      { t: 'secDel', dev: 'B', via: 'app', note: 'plan', sec: 's3' },
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's3', e: { k: 'text', key: 'k19', word: 'w1' }, dt: 300_000 },
      { t: 'sync', dev: 'B', dt: 6000 },
    ],
  },
  'set-in-flight-and-section-delete-on-one-pc': {
    why: 'both: `section delete` keeps a section an unsent `set` of the same PC changed (it took it for a change made elsewhere); the `set` then puts it back',
    devices: ['A', 'B'],
    steps: [{ t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's2', e: { k: 'text', key: 'k14', word: 'w3' }, net: { hold: 1, during: [{ t: 'secDel', dev: 'A', via: 'cli', note: 'plan', sec: 's2', dt: 500 }] } }],
  },
  'note-put-back-while-it-is-deleted': {
    why: 'Cloud: `noteflow touch` on another device puts the note.md back between the deletion of note.md and of its sections: the note comes back without them',
    devices: ['A', 'B'],
    steps: [{ t: 'noteDel', dev: 'A', via: 'app', note: 'plan', net: { hold: 3, during: [{ t: 'cli', dev: 'B', cmd: 'touch', note: 'plan', dt: 500 }] } }],
  },
  'note-put-back-by-a-cli-edit-while-it-is-deleted': {
    why: 'Cloud (seed 63394, from P1): a `noteflow set` on another device finds note.md deleted and uploads the note whole between the deletion of note.md and of its sections: the note comes back without them',
    devices: ['A', 'B'],
    notes: notesOf(63394),
    steps: [{ t: 'noteDel', dev: 'B', via: 'app', note: 'plan', net: { hold: 4, during: [{ t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's1', e: { k: 'check', key: 'k13' }, dt: 500 }] } }],
  },
  'encrypted-while-a-section-is-edited': {
    why: 'Cloud: a section edited on another device kept beside the ciphertext (an upload of it still journaled took it for a change of this disk)',
    devices: ['A', 'B'],
    notes: notesOf(60432),
    steps: [
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's1', e: { k: 'add', key: 'k24', after: null, task: true }, dt: 6000 },
      { t: 'queue', dev: 'A', via: 'cli', note: 'plan', sec: 's1', key: 'k24', id: '' },
      { t: 'restart', dev: 'B' }, { t: 'encrypt', dev: 'B', note: 'plan', dt: 500 }, { t: 'sync', dev: 'B', dt: 20_000 },
    ],
  },
  'cli-note-delete-cut': {
    why: 'GitHub: `noteflow delete` whose requests are cut journals the deletion, but the app of the same PC downloads the note again before `noteflow push` resumes it',
    devices: ['A', 'B'],
    steps: [{ t: 'noteDel', dev: 'A', via: 'cli', note: 'plan', net: { faults: { 3: 'cut', 4: 'cut' } } }],
  },
  // Review of P2: a deletion that uploads note.md BEFORE deleting the file (the old phone, still on
  // devices not updated, `noteflow push`, earlier apps) seen half way: the unchanged section must not be kept.
  // The old phone stays here as the producer of that legacy order; the new-phone runs are today's.
  ...Object.fromEntries(([2, 3, 4] as const).flatMap((h) => (['old', 'new'] as const).map((phone): [string, Case] => [`${phone}-phone-section-delete-seen-half-way-${h}`, {
    why: phone === 'old'
      ? 'both: the old phone deletes a section (note.md first, the file after); another device that syncs in between kept the unchanged section listed: listed without its file once the file goes'
      : 'both: the same deletion by the phone of today (it deletes the file before the note.md that drops it): nothing is left half way',
    devices: ['A', 'B', 'M'],
    phone,
    steps: [{ t: 'secDel', dev: 'M', via: 'app', note: 'plan', sec: 's2' }, { t: 'sync', dev: 'M', net: { hold: h, during: [{ t: 'sync', dev: 'B' }] } }],
  }]))),
  ...Object.fromEntries([1, 4, 6].map((h): [string, Case] => [`push-after-an-offline-section-delete-${h}`, {
    why: 'both: `section delete` without network, then `noteflow push`: Cloud uploaded the note.md without the section and never deleted it; GitHub uploaded note.md first',
    devices: ['A', 'B'],
    steps: [
      { t: 'secDel', dev: 'A', via: 'cli', note: 'plan', sec: 's2', net: { faults: OFFLINE } },
      { t: 'cli', dev: 'A', cmd: 'push', net: { hold: h, during: [{ t: 'sync', dev: 'B' }] } },
    ],
  }])),
  'section-delete-refused-then-note-deleted': {
    why: 'Cloud: a refused section deletion stays stale; the note is then deleted there and nothing ever completes it (seed 68109)',
    devices: ['A', 'B'],
    steps: [
      type('B', 's2', 'k14', 'w1'), { t: 'fire', dev: 'B', dt: 6000 },
      { t: 'secDel', dev: 'A', via: 'app', note: 'plan', sec: 's2' }, { t: 'noteDel', dev: 'B', via: 'app', note: 'plan', dt: 1000 },
    ],
  },
  'note-put-back-while-deleted-with-an-unsent-edit': {
    why: 'Cloud: the deleter had an edit of s2 not up yet; another device puts note.md back half way: s2 was not put back (its text looked up by the disk hash)',
    devices: ['A', 'B'],
    steps: [
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's2', e: { k: 'text', key: 'k14', word: 'w1' }, dt: 500 },
      { t: 'noteDel', dev: 'A', via: 'app', note: 'plan', dt: 500, net: { hold: 3, during: [{ t: 'cli', dev: 'B', cmd: 'touch', note: 'plan', dt: 500 }] } },
    ],
  },
  // Second review of P2 (R2-1): B has an edit of s2 not up yet while A deletes s2; the
  // uploads cross. The edit beats the deletion and must end listed, whatever the order.
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((h): [string, Case] => [`edit-over-a-deletion-crossing-its-note-md-${h}`, {
    why: 'both: A\u2019s note.md without s2 lands after B wrote s2 back over the deletion; B then took that note.md (its own upload was its base: no proof left) and s2 ended unlisted',
    devices: ['A', 'B'],
    steps: [
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's2', e: { k: 'text', key: 'k14', word: 'w1' }, dt: 500 },
      { t: 'secDel', dev: 'A', via: 'app', note: 'plan', sec: 's2', dt: 500 },
      { t: 'fire', dev: 'A', net: { hold: h, during: [{ t: 'fire', dev: 'B' }, { t: 'sync', dev: 'B' }, { t: 'sync', dev: 'B' }] } },
    ],
  }])),
  'cli-deleted-note-edited-elsewhere': {
    why: 'both (R2-2): `noteflow delete` without network, then B edits the note; the app of A skipped the folder for ever (the CLI journal), the edit never came back without a manual command',
    devices: ['A', 'B'],
    steps: [
      { t: 'noteDel', dev: 'A', via: 'cli', note: 'plan', net: { faults: OFFLINE } },
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's2', e: { k: 'text', key: 'k14', word: 'w1' }, dt: 2000 },
      { t: 'fire', dev: 'B', dt: 6000 },
      { t: 'sync', dev: 'A', dt: 20_000 }, { t: 'sync', dev: 'A', dt: 300_000 },
    ],
  },
  // Third review of P2 (R3-1): B writes s2 back over A's deletion (revived mark); the
  // phone deletes s2 again later. B's mark must be settled by its own note.md listing s2,
  // or B keeps s2 alive against that later, legitimate deletion. The old phone (note.md
  // first) is what makes B see the deletion half way; `-new-phone`: the same with today's.
  ...Object.fromEntries(([3, 4, 'restart'] as const).flatMap((h) => (['old', 'new'] as const).map((phone): [string, Case] => [`revived-section-deleted-again-later-${h}${phone === 'new' ? '-new-phone' : ''}`, {
    why: 'GitHub: the revived mark of B was cleared only by a reconcile, never by its own note.md listing s2: a later deletion of s2 seen half way by B was undone',
    devices: ['A', 'B', 'M'],
    phone,
    steps: [
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's2', e: { k: 'text', key: 'k14', word: 'w1' }, dt: 500 },
      { t: 'fire', dev: 'B', net: { faults: OFFLINE } },
      { t: 'secDel', dev: 'A', via: 'app', note: 'plan', sec: 's2', dt: 500 }, { t: 'fire', dev: 'A' },
      { t: 'sync', dev: 'B' }, { t: 'fire', dev: 'B' }, { t: 'sync', dev: 'B' },
      { t: 'sync', dev: 'A' }, { t: 'sync', dev: 'M' }, { t: 'sync', dev: 'B' },
      ...(h === 'restart' ? [{ t: 'restart', dev: 'B' } as Step] : []),
      { t: 'secDel', dev: 'M', via: 'app', note: 'plan', sec: 's2' },
      { t: 'sync', dev: 'M', net: { hold: h === 'restart' ? 3 : h, during: [{ t: 'sync', dev: 'B' }] } },
    ],
  }]))),
  // Third review of P2: B keeps its edit of s2 over A's deletion (tombstone base, upload
  // journaled) and loses the app's sync state before that upload goes: the catch-up must send it.
  ...Object.fromEntries([1, 8].map((h): [string, Case] => [`edit-kept-over-a-deletion-then-app-state-lost-${h}`, {
    why: 'Cloud: s2 kept over the deletion, its upload journaled; the journal is lost and the catch-up skipped every file with a tombstone base: s2 listed, never uploaded',
    devices: ['A', 'B'],
    steps: [
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's2', e: { k: 'text', key: 'k14', word: 'w1' }, dt: 500 },
      { t: 'secDel', dev: 'A', via: 'app', note: 'plan', sec: 's2', dt: 500 },
      { t: 'fire', dev: 'A', net: { hold: h, during: [{ t: 'fire', dev: 'B' }, { t: 'sync', dev: 'B' }, { t: 'sync', dev: 'B' }, { t: 'lose', dev: 'B', who: 'app' }] } },
    ],
  }])),
  'section-deleted-then-note-deleted-by-the-cli-offline': {
    why: 'both (seed 68133): the app deletes a section, then the CLI of the same PC deletes the note without network; the app downloads the note again before the CLI resumes',
    devices: ['A', 'B'],
    steps: [
      { t: 'secDel', dev: 'B', via: 'app', note: 'plan', sec: 's2' },
      { t: 'noteDel', dev: 'B', via: 'cli', note: 'plan', dt: 500, net: { faults: OFFLINE } },
    ],
  },
}

/** `<case> <backend>` → the signatures today. */
const KNOWN: Record<string, { github: string[]; cloud: string[] }> = {
  'report-overwritten-by-a-restart': { github: [], cloud: [] },
  'section-text-overwritten-by-a-restart': { github: [], cloud: [] },
  'section-deleted-against-an-edit-ends-unlisted': { github: [], cloud: [] },
  'note-deletion-cut-half-way': { github: [], cloud: [] },
  'push-brings-a-deleted-note-back': { github: [], cloud: [] },
  'remote-folder-over-an-unsent-cli-edit': { github: [], cloud: [] },
  'cli-section-delete-lost-answer': { github: [], cloud: [] },
  'app-state-lost-after-a-rejection': { github: [], cloud: [] },
  'one-pc-pull-while-typing': { github: [], cloud: [] },
  'one-pc-queue-then-check': { github: [], cloud: [] },
  'push-brings-back-a-note-deleted-after-seeing-it': { github: [], cloud: [] },
  ...Object.fromEntries(Object.keys(DOMINATED).map((name) => [`push-brings-back-a-note-deleted-after-seeing-it-${name}`, { github: [], cloud: [] }])),
  'push-brings-back-a-note-deleted-after-seeing-it-moved-then-another-moved': { github: [], cloud: [] },
  'push-brings-back-a-section-deleted-after-seeing-it': { github: [], cloud: [] },
  'claim-undone-by-another-cli': { github: [], cloud: [] },
  'offline-dismiss-undoes-a-claim': { github: [], cloud: [] },
  'cli-state-lost-loses-an-app-line': { github: [], cloud: [] },
  'section-deleted-on-an-older-note-md': { github: [], cloud: [] },
  'section-edited-after-its-deletion-went-up': { github: [], cloud: [] },
  'section-edited-while-its-deletion-waits': { github: [], cloud: [] },
  'set-in-flight-and-section-delete-on-one-pc': { github: [], cloud: [] },
  'note-put-back-while-it-is-deleted': { github: [], cloud: [] },
  'note-put-back-by-a-cli-edit-while-it-is-deleted': { github: [], cloud: [] },
  'encrypted-while-a-section-is-edited': { github: [], cloud: [] },
  'cli-note-delete-cut': { github: [], cloud: [] },
  ...Object.fromEntries([2, 3, 4].flatMap((h) => ['old', 'new'].map((p) => [`${p}-phone-section-delete-seen-half-way-${h}`, { github: [], cloud: [] }]))),
  ...Object.fromEntries([1, 4, 6].map((h) => [`push-after-an-offline-section-delete-${h}`, { github: [], cloud: [] }])),
  'section-delete-refused-then-note-deleted': { github: [], cloud: [] },
  'note-put-back-while-deleted-with-an-unsent-edit': { github: [], cloud: [] },
  'section-deleted-then-note-deleted-by-the-cli-offline': { github: [], cloud: [] },
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((h) => [`edit-over-a-deletion-crossing-its-note-md-${h}`, { github: [], cloud: [] }])),
  'cli-deleted-note-edited-elsewhere': { github: [], cloud: [] },
  ...Object.fromEntries([3, 4, 'restart'].flatMap((h) => ['', '-new-phone'].map((p) => [`revived-section-deleted-again-later-${h}${p}`, { github: [], cloud: [] }]))),
  ...Object.fromEntries([1, 8].map((h) => [`edit-kept-over-a-deletion-then-app-state-lost-${h}`, { github: [], cloud: [] }])),
  'cli-settle-over-an-app-move': { github: [], cloud: [] }, // fixed (F2, C1-P7): settledPatchText
  'table-two-way-without-a-base': { github: [], cloud: ['falseConflict/markers-by-app', 'inv6/broken-table'] },
  'ask-half-up-then-finished-elsewhere': { github: ['inv10/failed-but-applied'], cloud: ['inv10/failed-but-applied'] },
  'fail-held-while-this-computer-dismisses': { github: ['inv10/false-synced'], cloud: ['inv10/false-synced'] },
}

const scenario = (c: Case, backend: Backend): Scenario => {
  const steps = typeof c.steps === 'function' ? c.steps(backend) : c.steps
  const phone = c.phone ? { phone: c.phone } : {}
  return c.classic
    ? { backend, seed: 1, devices: c.devices, init: c.classic, steps, ...phone }
    : { backend, seed: 1, devices: c.devices, init: { s1: '', s2: '' }, notes: c.notes ?? [PLAN], steps, ...phone }
}

describe('production failures found by the full generator', () => {
  for (const [name, c] of Object.entries(CASES)) {
    for (const backend of c.only ? [c.only] : ['github', 'cloud'] as Backend[]) {
      const want = KNOWN[name]?.[backend] ?? []
      it(`${name} on ${backend}: ${want.length ? `known [${want.join(', ')}] — ${c.why}` : 'no violation'}`, async () => {
        const o = await runScenario(scenario(c, backend))
        if (process.env.SYNC_CASES_PIN) {
          const out = path.join(os.tmpdir(), 'noteflow-sync-harness', 'full-cases.txt')
          fs.mkdirSync(path.dirname(out), { recursive: true })
          fs.appendFileSync(out, `${name} ${backend} ${JSON.stringify(signatures(o))} skipped ${o.skipped} orphan ${o.orphan}\n`)
        }
        expect(o.skipped, o.report).toBe(c.skips ?? 0)
        expect(signatures(o), o.report).toEqual(want)
        if (c.settles) expect(o.orphan, `${o.report}\nconverged only after a manual pull + push`).toBe(false)
        // Converged by the automatic sync alone (no manual `noteflow pull` + `push`).
        if (name === 'cli-deleted-note-edited-elsewhere') expect(o.orphan, o.report).toBe(false)
      }, 120_000)
    }
  }
})
