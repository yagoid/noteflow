// Clasificación C2 (estructura y paridad) de la campaña de 10.000 semillas (100000–109999, generador
// `full`, sobre 26cc098): un caso mínimo por causa raíz, sobre los motores REALES, con la firma de HOY
// en cada backend (KNOWN). Como fullCases.test.ts: la batería sigue en verde; un arreglo hace fallar su
// test hasta poner su entrada a lo que se quiere, y una violación nueva también lo hace fallar.
// Causas (R1…R13, P1…P2, O1) y su análisis: docs-ai/auditoria-sync/clasif-c2.md (fuera de git).
//   SYNC_C2_PIN=1   → escribe lo que KNOWN debería decir en <tmp>/noteflow-sync-harness/clasif-c2.txt
//   SYNC_C2_DEBUG=1 → añade el informe y la traza de cada caso en el mismo fichero
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runScenario, signatures, type Dev, type NoteInit, type Outcome, type Scenario, type Step } from './harness/scenario'
import type { Backend } from './harness/sim'
import { generateFull } from './harness/full'

/** The notes a campaign seed starts with. */
const notesOf = (seed: number, phone: 'none' | 'new' = 'none'): NoteInit[] => generateFull(seed, { phone }).notes as NoteInit[]
const OFFLINE = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, 'cut' as const]))

interface Case {
  /** Root cause (see clasif-c2.md). */
  why: string
  /** The campaign seed it was reduced from (its starting notes). */
  seed: number
  phone?: 'none' | 'new'
  devices: Dev[]
  steps: Step[]
  /** Steps the runner skips today (not executable), per backend. */
  skips?: Partial<Record<Backend, number>>
}

const CASES: Record<string, Case> = {
  // ── R1: a note deletion that loses against an edit drops the device's own half-done structural change ──
  'refused-note-delete-drops-own-section-delete': {
    why: 'R1: B deletes s2 (its file goes first; note.md waits for the debounce), A edits s1 unseen, B deletes the note: the deletion loses to the edit, the timers of the folder were cleared and its bases dropped, so the note.md without s2 never goes up: s2 listed without its file',
    seed: 102758,
    devices: ['A', 'B'],
    steps: [
      { t: 'secDel', dev: 'B', via: 'app', note: 'plan', sec: 's2' },
      { t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's1', e: { k: 'text', key: 'k11', word: 'w1' } },
      { t: 'noteDel', dev: 'B', via: 'app', note: 'plan' },
    ],
  },
  'refused-note-delete-drops-own-new-section': {
    why: 'R1: B adds section c3 (its file goes up, note.md waits), A changes the note unseen, B deletes the note: refused; c3.md stays on the remote, listed nowhere',
    seed: 109547,
    devices: ['A', 'B'],
    steps: [
      { t: 'noteMeta', dev: 'A', via: 'app', note: 'plan', field: 'favorited', value: true },
      { t: 'secAdd', dev: 'B', via: 'app', note: 'plan', sec: 'c3', name: 'Nueva c3', content: 'nota k90', dt: 500 },
      { t: 'noteDel', dev: 'B', via: 'app', note: 'plan', dt: 20_000 },
    ],
  },
  'refused-cli-note-delete-drops-the-apps-section-delete': {
    why: 'R1 with the CLI: the app of B deletes s3, A edits s1 unseen, `noteflow delete` on B loses to that edit; the note.md the app had waiting went with the folder',
    seed: 106341,
    devices: ['A', 'B'],
    steps: [
      { t: 'secDel', dev: 'B', via: 'app', note: 'plan', sec: 's3' },
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's1', e: { k: 'text', key: 'k13', word: 'w1' } },
      { t: 'noteDel', dev: 'B', via: 'cli', note: 'plan', dt: 300_000 },
    ],
  },
  // ── R2: the Cloud CLI's note deletion puts nothing back when note.md comes back half way ──
  'cli-cloud-note-delete-put-back-half-way': {
    why: 'R2: A.cli deletes the note (note.md first); while its request 7 is held B.cli touches the note (note.md back); A goes on deleting the sections. The app (deleteRemoteDirNow) and the GitHub CLI (githubDeleteBlobs) put them back; cloudTombstoneDir does not',
    seed: 106860,
    devices: ['A', 'B'],
    steps: [
      { t: 'noteDel', dev: 'A', via: 'cli', note: 'plan', dt: 500, net: { hold: 7, during: [{ t: 'cli', dev: 'B', cmd: 'touch', note: 'plan', dt: 500 }] } },
    ],
  },
  // ── R3: a CLI write in flight while the same PC deletes the note / the section ──
  'cli-task-in-flight-while-the-app-deletes-the-note': {
    why: 'R3: A.cli task finish (request 1 held) while the app of the same PC deletes the note: the command writes its files over the deleted note and part of it comes back',
    seed: 108507,
    devices: ['A'],
    steps: [
      { t: 'task', dev: 'A', cmd: 'finish', id: '@k14', token: 'r2', net: { hold: 1, during: [{ t: 'noteDel', dev: 'A', via: 'app', note: 'plan', dt: 500 }] } },
    ],
  },
  'cli-add-in-flight-while-the-app-deletes-the-note': {
    why: 'R3: the same with `noteflow add` (request 4 held)',
    seed: 104676,
    phone: 'new',
    devices: ['A'],
    steps: [
      { t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's3', e: { k: 'add', key: 'k33', after: 'k19', task: false }, net: { hold: 4, during: [{ t: 'noteDel', dev: 'A', via: 'app', note: 'plan', dt: 500 }] } },
    ],
  },
  'cli-task-in-flight-while-another-cli-deletes-the-note': {
    why: 'R3: A.cli task start (request 7 held) while another noteflow of the same PC deletes the note',
    seed: 107742,
    devices: ['A'],
    skips: { cloud: 1 },
    steps: [
      { t: 'task', dev: 'A', cmd: 'start', id: '@k13', net: { hold: 7, during: [{ t: 'noteDel', dev: 'A', via: 'cli', note: 'plan', dt: 500 }] } },
    ],
  },
  'cli-add-in-flight-while-another-cli-deletes-the-section': {
    why: 'R3: A.cli add in s2 (request 6 held) while another noteflow of the same PC deletes s2',
    seed: 107843,
    devices: ['A'],
    steps: [
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's2', e: { k: 'text', key: 'k19', word: 'w1' } },
      { t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's2', e: { k: 'add', key: 'k31', after: 'k17', task: false }, dt: 500, net: { hold: 6, during: [{ t: 'secDel', dev: 'A', via: 'cli', note: 'plan', sec: 's2', dt: 500 }] } },
    ],
  },
  // ── R4: the model of the new phone lacks the desktop's "a section revived over its deletion stays listed" ──
  'phone-new-deletes-a-section-the-cli-edits': {
    why: 'R4 (model of the new phone): M deletes s2 (file, then note.md), A.cli edits s2 unseen (the edit wins, s2 comes back listed); M merges note.md three-way against its own base and drops s2 again: mobileNew.apply gives mergeAnchors no keep-alive evidence (keepAliveSections / BaseState.revived)',
    seed: 104857,
    phone: 'new',
    devices: ['A', 'M'],
    steps: [
      { t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's1', e: { k: 'text', key: 'k13', word: 'w3' } },
      { t: 'secDel', dev: 'M', via: 'app', note: 'plan', sec: 's2' },
      { t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's2', e: { k: 'text', key: 'k16', word: 'w8' }, dt: 20_000 },
    ],
  },
  'other-pc-deletes-a-section-the-cli-edits': {
    why: 'R4, control: the same with the desktop engine of B instead of the phone is clean',
    seed: 104857,
    phone: 'new',
    devices: ['A', 'B'],
    steps: [
      { t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's1', e: { k: 'text', key: 'k13', word: 'w3' } },
      { t: 'secDel', dev: 'B', via: 'app', note: 'plan', sec: 's2' },
      { t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's2', e: { k: 'text', key: 'k16', word: 'w8' }, dt: 20_000 },
    ],
  },
  // ── R5: sync state lost (Cloud keeps the content of its bases next to its state) ──
  'state-lost-then-delete-a-line': {
    why: 'R5: B loses its sync state (on Cloud also the content of its bases); B deletes k19 while A edits k20 of the same section: without a base the merge is two-way and k19 comes back (GitHub reads the base blob from the repo)',
    seed: 101027,
    devices: ['A', 'B'],
    steps: [
      { t: 'lose', dev: 'B', who: 'app' },
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's3', e: { k: 'text', key: 'k20', word: 'w1' } },
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's3', e: { k: 'delete', key: 'k19' } },
    ],
  },
  'state-lost-after-a-section-delete': {
    why: 'R5: A deletes s3 and loses its sync state inside the debounce: on Cloud the note.md without s3 never goes up',
    seed: 107683,
    phone: 'new',
    devices: ['A', 'M'],
    steps: [
      { t: 'noteMeta', dev: 'M', via: 'app', note: 'plan', field: 'favorited', value: true },
      { t: 'secDel', dev: 'A', via: 'app', note: 'plan', sec: 's3', dt: 20_000 },
      { t: 'lose', dev: 'A', who: 'app' },
    ],
  },
  // ── R6: Cloud CLI: a `task dismiss` that empties agent.md deletes it without journaling the deletion ──
  'dismiss-twice-second-cut': {
    why: 'R6 (shared with C3): the second dismiss removes the last task and unlinks agent.md, its upload is cut; the next `noteflow pull` sends the pending files but not that deletion: agent.md stays on Cloud',
    seed: 100715,
    devices: ['A'],
    steps: [
      { t: 'task', dev: 'A', cmd: 'dismiss', id: '@k14' },
      { t: 'task', dev: 'A', cmd: 'dismiss', id: '@k11', net: { faults: { 3: 'cut' } } },
    ],
  },
  // ── R7: GitHub: a note.md that only changed its dates beats a note deletion ──
  'touch-then-note-delete': {
    why: 'R7: A.cli touch (only the dates of note.md change), B deletes the note unseen: GitHub compares blob shas (remoteDirChangesSinceBase) and the note comes back; Cloud compares hashForBase (dates left out) and deletes it',
    seed: 109005,
    devices: ['A', 'B'],
    steps: [
      { t: 'cli', dev: 'A', cmd: 'touch', note: 'plan' },
      { t: 'noteDel', dev: 'B', via: 'app', note: 'plan' },
    ],
  },
  // ── R8: encrypting against a structural change of another device ──
  'encrypt-over-a-new-section-github': {
    why: 'R8: B adds c2 (a PUT without sha: a creation), A encrypts the note unseen: on GitHub c2.md stays in clear next to the encrypted note.md and nobody deletes it',
    seed: 103373,
    devices: ['A', 'B'],
    steps: [
      { t: 'secAdd', dev: 'B', via: 'app', note: 'plan', sec: 'c2', name: 'Nueva c2', content: 'nota k90' },
      { t: 'encrypt', dev: 'A', note: 'plan' },
    ],
  },
  // ── R9: GitHub: a note deletion left half done ──
  'note-delete-answer-lost-github': {
    why: 'R9: B deletes the note, the request of s1 fails and the rest goes; A finds the folder half deleted, waits PARTIAL_DIR_WAIT_MS and uploads it whole although what is left is its base; the retry of B then finds the note changed',
    seed: 101046,
    devices: ['A', 'B'],
    steps: [
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's3', e: { k: 'text', key: 'k22', word: 'w1' }, dt: 500 },
      { t: 'noteDel', dev: 'B', via: 'app', note: 'plan', dt: 300_000, net: { faults: { 4: 'lost' } } },
      { t: 'sync', dev: 'A', dt: 20_000 },
      { t: 'sync', dev: 'A', dt: 300_000 },
    ],
  },
  'note-delete-answer-lost-then-phone-edit': {
    why: 'R9 + model: A deletes note.md (answer lost), M edits s2; the retry of A sees the edit, completes the op and drops its bases (handleDeleteDirConflict) as if the note were still whole, but note.md is gone; the model of the phone has no half-deleted-folder rule: sections without note.md',
    seed: 109137,
    phone: 'new',
    devices: ['A', 'M'],
    steps: [
      { t: 'noteDel', dev: 'A', via: 'app', note: 'plan', net: { faults: { 3: 'lost' } } },
      { t: 'edit', dev: 'M', note: 'plan', sec: 's2', e: { k: 'text', key: 'k19', word: 'w1' } },
      { t: 'fire', dev: 'M' },
    ],
  },
  // ── R10: a CLI write of the note drops a section deleted there and edited here (still pending in the app) ──
  'section-delete-vs-edit-then-cli-deletes-another': {
    why: 'R10: A deletes s1; B edits s1 unseen (its upload refused, the reconciliation still waiting); `noteflow section delete s4` on B merges only note.md, takes the removal of s1 and writes it; the app then uploads s1 over the tombstone: s1.md alive and unlisted',
    seed: 103177,
    devices: ['A', 'B'],
    steps: [
      { t: 'secDel', dev: 'A', via: 'app', note: 'plan', sec: 's1' },
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's1', e: { k: 'text', key: 'k14', word: 'w1' } },
      { t: 'sync', dev: 'B' },
      { t: 'secDel', dev: 'B', via: 'cli', note: 'plan', sec: 's4', dt: 6000 },
    ],
  },
  // ── R11: GitHub: the CLI's pull ignores a note deletion the app of the same PC has pending ──
  'app-note-delete-failed-then-cli-pull-github': {
    why: 'R11: the app deletes `otra`, its first request fails (nothing deleted, deleteDir journaled); `noteflow task start` pulls first and downloads `otra` again (the CLI does not read the pending deleteDir of the app); the retry of the app finds the note changed and gives up',
    seed: 109443,
    phone: 'new',
    devices: ['A'],
    steps: [
      { t: 'noteDel', dev: 'A', via: 'app', note: 'otra', dt: 20_000, net: { faults: { 2: 'lost' } } },
      { t: 'task', dev: 'A', cmd: 'start', id: '@k12', dt: 1000 },
    ],
  },
  // ── R12: GitHub: two CLI writes of one note at once, then the note deleted elsewhere comes back ──
  'two-cli-writes-then-note-deleted-elsewhere-github': {
    why: 'R12 (mechanism inferred): `section delete` (held) and `set` of the same note at once on A, the note.md of the first answered 409 and retried; B, having seen it all, deletes the note; the app of A takes its folder for edited and uploads it whole',
    seed: 103071,
    devices: ['A', 'B'],
    steps: [
      { t: 'secDel', dev: 'A', via: 'cli', note: 'plan', sec: 's3', dt: 500, net: { hold: 4, during: [{ t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's2', e: { k: 'text', key: 'k19', word: 'w3' }, dt: 500 }] } },
      { t: 'sync', dev: 'B', dt: 500 },
      { t: 'noteDel', dev: 'B', via: 'app', note: 'plan', dt: 6000 },
    ],
  },
  // ── R13: GitHub: a stale listing makes a note deletion lose against its own last upload ──
  'stale-listing-refuses-own-note-delete-github': {
    why: 'R13 (mechanism inferred): B uploads a change and deletes the note; the listing of the deletion comes from the commit before B\'s own upload, so it takes it for a change from elsewhere and the deletion is not applied',
    seed: 103284,
    devices: ['A', 'B'],
    steps: [
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's4', e: { k: 'checkMove', key: 'k23' }, dt: 300_000 },
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's1', e: { k: 'checkMove', key: 'k11' }, dt: 6000 },
      { t: 'sync', dev: 'B', dt: 500 },
      { t: 'noteDel', dev: 'B', via: 'app', note: 'plan', net: { faults: { 1: 'stale' } } },
    ],
  },
  // ── P1/P2 (parity) and O1 (orphans): no violation, but GitHub and Cloud end differently / a manual push is needed ──
  'note-deleted-while-an-edit-waits': {
    why: 'P1: A edits s3 (upload still waiting), B deletes the note: GitHub uploads the folder of A again in place; Cloud keeps it as a conflict copy (preserveConflictCopy) and the note itself stays deleted',
    seed: 103707,
    devices: ['A', 'B'],
    steps: [
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's3', e: { k: 'text', key: 'k24', word: 'w2' } },
      { t: 'noteDel', dev: 'B', via: 'app', note: 'plan' },
    ],
  },
  'encrypt-over-a-section-delete': {
    why: 'P2: B.cli deletes s2, A encrypts the note unseen: GitHub keeps the note encrypted; Cloud refuses the encrypted note.md (the other side changed more than dates), leaves the note in clear and puts the encrypted version in a conflict copy',
    seed: 105185,
    devices: ['A', 'B'],
    steps: [
      { t: 'secDel', dev: 'B', via: 'cli', note: 'plan', sec: 's2' },
      { t: 'cli', dev: 'A', cmd: 'push', note: 'plan' },
      { t: 'encrypt', dev: 'A', note: 'plan' },
    ],
  },
  'cli-offline-write-waits-for-noteflow-push': {
    why: 'O1: `noteflow set` without network writes the disk and says "run noteflow push": the app of the same PC left what the CLI journaled to the next noteflow command, in both backends (on Cloud the stamps of note.md, which its base hash leaves out, never went up either)',
    seed: 100197,
    devices: ['A'],
    steps: [
      { t: 'edit', dev: 'A', via: 'cli', note: 'plan', sec: 's1', e: { k: 'text', key: 'k14', word: 'w1' }, net: { faults: OFFLINE } },
    ],
  },
  // ── O1, variant `base0` (F1): an agent.md the CLI wrote without network, with the app open ──
  'cli-offline-report-waits-for-noteflow-push': {
    why: 'O1 (base0): `noteflow task report` without network writes only agent.md; the app of the same PC never sent it (nothing of the folder\'s note.md moved, and the CLI journaled it)',
    seed: 100197,
    devices: ['A'],
    steps: [
      { t: 'task', dev: 'A', cmd: 'report', id: '@k12', note: 'plan', sec: 's1', token: 'r1', net: { faults: OFFLINE } },
    ],
  },
  'cli-offline-queue-waits-for-noteflow-push': {
    why: 'O1 (base0): `noteflow task queue` without network writes the line and a new agent.md (no base anywhere); the app of the same PC never sent them',
    seed: 100197,
    devices: ['A'],
    steps: [
      { t: 'queue', dev: 'A', via: 'cli', note: 'plan', sec: 's1', key: 'k14', id: 'zzzzz', net: { faults: OFFLINE } },
    ],
  },
}

// Lo de hoy (26cc098): firmas por backend; `orphan`: solo convergió con `noteflow pull` + `push`
// manual; `parity`: el texto final difiere entre GitHub y Cloud.
const KNOWN: Record<string, { github: string[]; cloud: string[]; orphan?: Partial<Record<Backend, boolean>>; parity?: 'differs' }> = {
  'refused-note-delete-drops-own-section-delete': { github: ['inv9/listed-without-file'], cloud: ['inv9/listed-without-file'] },
  'refused-note-delete-drops-own-new-section': { github: ['inv2/diverged', 'inv9/file-unlisted'], cloud: ['inv9/file-unlisted'] },
  'refused-cli-note-delete-drops-the-apps-section-delete': { github: ['inv9/listed-without-file'], cloud: ['inv9/listed-without-file'] },
  'cli-cloud-note-delete-put-back-half-way': { github: [], cloud: ['inv5/note-resurrected', 'inv9/listed-without-file'], parity: 'differs' },
  'cli-task-in-flight-while-the-app-deletes-the-note': { github: ['inv5/note-resurrected', 'inv9/listed-without-file'], cloud: [], parity: 'differs' },
  'cli-add-in-flight-while-the-app-deletes-the-note': { github: ['inv5/note-resurrected', 'inv9/listed-without-file'], cloud: [], parity: 'differs' },
  'cli-task-in-flight-while-another-cli-deletes-the-note': { github: ['inv5/note-resurrected', 'inv9/listed-without-file'], cloud: ['inv2/diverged', 'inv5/note-resurrected', 'inv9/files-without-note'], parity: 'differs' },
  'cli-add-in-flight-while-another-cli-deletes-the-section': { github: [], cloud: ['inv5/section-resurrected'], parity: 'differs' },
  'phone-new-deletes-a-section-the-cli-edits': { github: ['inv9/file-unlisted'], cloud: ['inv9/file-unlisted'] },
  'other-pc-deletes-a-section-the-cli-edits': { github: [], cloud: [] },
  'state-lost-then-delete-a-line': { github: [], cloud: ['falseConflict/markers-by-app', 'inv5/resurrected', 'inv6/broken-table'], parity: 'differs' },
  'state-lost-after-a-section-delete': { github: [], cloud: ['inv9/listed-without-file'], parity: 'differs' },
  'dismiss-twice-second-cut': { github: [], cloud: ['inv2/diverged'] },
  'touch-then-note-delete': { github: ['inv5/note-resurrected'], cloud: [], parity: 'differs' },
  // F3 (R8): the new plain section is a stray the encrypting device keeps apart, unencrypted.
  'encrypt-over-a-new-section-github': { github: [], cloud: [] },
  'note-delete-answer-lost-github': { github: ['inv5/note-resurrected'], cloud: [], parity: 'differs' },
  'note-delete-answer-lost-then-phone-edit': { github: ['inv2/diverged', 'inv9/files-without-note'], cloud: [], parity: 'differs' },
  // R10, fixed (F2): a CLI write keeps listed a section an edit wrote back over its deletion (liveSectionsThere).
  'section-delete-vs-edit-then-cli-deletes-another': { github: [], cloud: [] },
  // F1: the pull of GitHub of the CLI skips a folder the app has a deleteDir pending for while GitHub still holds it as deleted.
  'app-note-delete-failed-then-cli-pull-github': { github: [], cloud: [] },
  'two-cli-writes-then-note-deleted-elsewhere-github': { github: ['inv5/note-resurrected'], cloud: [], parity: 'differs' },
  'stale-listing-refuses-own-note-delete-github': { github: ['inv5/note-resurrected'], cloud: [], orphan: { github: true }, parity: 'differs' },
  // F3 (P1): Cloud puts the note back in its place too (the edit beats the deletion), no copy.
  'note-deleted-while-an-edit-waits': { github: [], cloud: [] },
  // F3 (P2): the encryption goes up over a plain note.md there whatever it changed, in both.
  'encrypt-over-a-section-delete': { github: [], cloud: [] },
  // F1: the app's journal drain takes over what the CLI left pending (cliLeftoversToTakeOver), in both backends.
  'cli-offline-write-waits-for-noteflow-push': { github: [], cloud: [] },
  // (Both orphan in both backends before F1.)
  'cli-offline-report-waits-for-noteflow-push': { github: [], cloud: [] },
  'cli-offline-queue-waits-for-noteflow-push': { github: [], cloud: [] },
}

const scenario = (c: Case, backend: Backend): Scenario => ({
  backend, seed: c.seed, devices: c.devices, init: { s1: '', s2: '' }, notes: notesOf(c.seed, c.phone ?? 'none'), steps: c.steps,
  ...(c.devices.includes('M') ? { phone: 'new' as const } : {}),
})

const finals = new Map<string, Partial<Record<Backend, Outcome>>>()

describe('clasificación C2: estructura y paridad (campaña de 10.000)', () => {
  for (const [name, c] of Object.entries(CASES)) {
    for (const backend of ['github', 'cloud'] as Backend[]) {
      const want = KNOWN[name]?.[backend] ?? []
      it(`${name} on ${backend}: ${want.length ? `known [${want.join(', ')}] — ${c.why}` : 'no violation'}`, async () => {
        const o = await runScenario(scenario(c, backend))
        finals.set(name, { ...finals.get(name), [backend]: o })
        if (process.env.SYNC_C2_PIN) {
          const out = path.join(os.tmpdir(), 'noteflow-sync-harness', 'clasif-c2.txt')
          fs.mkdirSync(path.dirname(out), { recursive: true })
          fs.appendFileSync(out, `${name} ${backend} ${JSON.stringify(signatures(o))} skipped ${o.skipped} orphan ${o.orphan}\n`)
          if (process.env.SYNC_C2_DEBUG) fs.appendFileSync(out, `${o.report}\n#### DEBUG\n${o.debug}\n#### END\n`)
        }
        expect(o.skipped, o.report).toBe(c.skips?.[backend] ?? 0)
        expect(signatures(o), o.report).toEqual(want)
        expect(o.orphan, `${o.report}\n(orphan: converged only after a manual pull + push)`).toBe(KNOWN[name]?.orphan?.[backend] ?? false)
      }, 120_000)
    }
    it(`${name}: GitHub and Cloud end ${KNOWN[name]?.parity === 'differs' ? 'differently (known)' : 'alike'}`, () => {
      const f = finals.get(name)
      if (!f?.github || !f.cloud) return // (one of the two above failed or was filtered out)
      if (process.env.SYNC_C2_PIN) fs.appendFileSync(path.join(os.tmpdir(), 'noteflow-sync-harness', 'clasif-c2.txt'), `${name} parity ${f.github.finalText === f.cloud.finalText ? 'same' : 'differs'}\n`)
      expect(f.github.finalText === f.cloud.finalText ? 'same' : 'differs').toBe(KNOWN[name]?.parity ?? 'same')
    })
  }
})
