// C3 classification (agent tasks and the truth of the CLI) of the 10,000-seed campaign
// (docs-ai/auditoria-sync/clasif-c3.md): one minimal case per root cause, reduced from the
// campaign seeds with the harness shrinker, on the REAL engines. Each case states the
// signatures it gives TODAY per backend (KNOWN): the suite stays green; a fix makes its test
// fail until the entry says what the fix leaves ([] for a production cause; an oracle cause
// is fixed in the harness and its entry then says [] too).
//   C3_PIN=1 → writes what KNOWN should say to <tmp>/noteflow-sync-harness/clasif-c3.txt
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { generate } from './harness/fuzz'
import { runScenario, signatures, type Dev, type Scenario, type Step } from './harness/scenario'
import type { Backend } from './harness/sim'

interface Case {
  /** Root cause (as in clasif-c3.md) and class. */
  why: string
  /** The campaign seed it was reduced from: its notes are the starting notes. */
  seed: number
  phone: 'none' | 'new'
  devices: Dev[]
  steps: Step[]
  /** Signatures today, per backend. */
  known: { github: string[]; cloud: string[] }
  /** Steps that end refused, rightly, per backend (default 0). */
  skips?: { github?: number; cloud?: number }
}

const OFFLINE = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, 'cut' as const]))

const CASES: Record<string, Case> = {
  // R1 — oracle (on top of the known U1): a `task start` refused on a line that was already
  // running without a block (no claim of it, nothing changed) is counted as its claim.
  'start-refused-on-a-line-already-running': {
    why: 'oracle: `start` refused (U1) on a task already running before it; the oracle records it as started/failed-start (`reads` true because the line and the reflected block already said running)',
    seed: 101184, phone: 'new', devices: ['A'],
    steps: [
      { t: 'task', dev: 'A', cmd: 'report', id: '@k11', note: 'plan', sec: 's1', token: 'r1', dt: 2000 },
      { t: 'task', dev: 'A', cmd: 'start', id: '@k15', note: 'plan', sec: 's1', dt: 2000 },
    ],
    // (F4: a start refused on a task already in that state, with no block of its own, is skipped — no claim, no failed claim.)
    known: { github: [], cloud: [] },
    skips: { github: 1, cloud: 1 },
  },
  // R2 — model of the new phone: it writes a section back over a deletion with its old line
  // states and never makes agent.md follow (no agentDocWithLineStates); on Cloud the desktop
  // pull repairs it (step 3b), on GitHub a pull without local changes does not.
  'new-phone-revives-a-section-with-old-states': {
    why: 'mobileNew model (+ GitHub pull without step 3b): A starts k14, deletes s1; the phone types in s1 and writes it back (k14 queued); agent.md keeps running',
    seed: 100624, phone: 'new', devices: ['A', 'M'],
    steps: [
      { t: 'task', dev: 'A', cmd: 'start', id: '@k14', note: 'plan', sec: 's1', dt: 2000 },
      { t: 'secDel', dev: 'A', via: 'app', note: 'plan', sec: 's1', dt: 2000 },
      { t: 'edit', dev: 'M', note: 'plan', sec: 's1', e: { k: 'text', key: '📅2026-12-02', word: 'w2' }, dt: 2000 },
    ],
    // (Fixed on the GitHub side by F2: the pull of the app applies step 3b to a folder it writes as
    // GitHub has it — alignPulledAgentDoc —, as the Cloud pull does. The model of the phone is still wrong.)
    known: { github: [], cloud: [] },
  },
  'pc-revives-a-section-with-old-states': {
    why: 'control of the case above: the same with B (real app engine) instead of the phone — step 3b keeps agent.md with the line',
    seed: 100624, phone: 'none', devices: ['A', 'B'],
    steps: [
      { t: 'task', dev: 'A', cmd: 'start', id: '@k14', note: 'plan', sec: 's1', dt: 2000 },
      { t: 'secDel', dev: 'A', via: 'app', note: 'plan', sec: 's1', dt: 2000 },
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's1', e: { k: 'text', key: '📅2026-12-02', word: 'w2' }, dt: 2000 },
    ],
    known: { github: [], cloud: [] },
  },
  // R3 — production (app): an encryption that loses against a concurrent change (conflict
  // copy) still deletes the agent.md of the plain note that stays.
  'encryption-turned-copy-deletes-agent-md': {
    why: 'production (app, both backends): B starts k20 and encrypts the note while A renames its section; the encryption becomes an encrypted conflict copy, the plain note stays — without its agent.md (deleted there by B)',
    seed: 106277, phone: 'none', devices: ['A', 'B'],
    steps: [
      { t: 'task', dev: 'B', cmd: 'start', id: '@k20', note: 'otra', sec: 'o1', dt: 2000 },
      { t: 'rename', dev: 'A', via: 'cli', note: 'otra', sec: 'o1', name: 'Seccion r2', dt: 2000 },
      { t: 'encrypt', dev: 'B', note: 'otra', dt: 2000 },
    ],
    // F3: the encryption no longer loses against the rename (it goes up over it), and
    // agent.md waits for the encrypted note.md like the sections (if that one loses, it stays).
    known: { github: [], cloud: [] },
  },
  // R4 — production (app, GitHub): the folder merge reads the files one by one; a CLI write
  // between two reads mixes versions, and step 3b puts an old line state into the new agent.md.
  'github-folder-read-file-by-file-mixes-versions': {
    why: 'production (app, GitHub): B\'s sync (request 5 held) read o1 before A\'s `ask` and agent.md after it; step 3b wrote "running" into the block over the ask (PUT on the new sha: 200)',
    seed: 103636, phone: 'none', devices: ['A', 'B'],
    steps: [
      { t: 'edit', dev: 'B', via: 'app', note: 'otra', sec: 'o2', e: { k: 'text', key: 'k26', word: 'w1' }, dt: 500 },
      { t: 'task', dev: 'A', cmd: 'start', id: '@k23', note: 'otra', sec: 'o1', dt: 500 },
      { t: 'sync', dev: 'B', dt: 2000, net: { hold: 5, during: [{ t: 'task', dev: 'A', cmd: 'ask', id: '@k23', note: 'otra', sec: 'o1', dt: 500 }] } },
    ],
    known: { github: [], cloud: [] }, // fixed (F2): a file read with another sha than the listing's defers the folder
  },
  // R5 — production (CLI, GitHub): a task command leaves on disk (pending) an agent.md whose
  // block follows a stale line of this disk; the next pull ("local-ahead") uploads it.
  'cli-leaves-a-stale-block-pending': {
    why: 'production (CLI, GitHub): B fails k12; A has an unsent app edit in s1 and dismisses two tasks of the note; agent.md stays pending with k12 running and `noteflow pull` uploads it over "failed"',
    seed: 104046, phone: 'none', devices: ['A', 'B'],
    steps: [
      { t: 'task', dev: 'B', cmd: 'fail', id: '@k12', note: 'plan', sec: 's1', dt: 2000 },
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's1', e: { k: 'text', key: 'k14', word: 'w2' }, dt: 2000 },
      { t: 'task', dev: 'A', cmd: 'dismiss', id: '@k20', note: 'plan', sec: 's4', dt: 2000 },
      { t: 'task', dev: 'A', cmd: 'dismiss', id: '@k11', note: 'plan', sec: 's1', dt: 2000 },
    ],
    // F1: settleNoteWrite gives a merged agent.md the states of the lines of the sections it settles (step 3b).
    // (F2: the stale block still goes up; B's pull now aligns it with the line — step 3b on a folder
    // GitHub's pull writes as it is — so it does not stay. The cause in the CLI is F1's.)
    known: { github: [], cloud: [] },
  },
  // R6 — production (CLI): claimStateThere takes a `waiting` line as an ask over this claim,
  // also when it is the state from BEFORE the claim (the claim's line never got there).
  'claim-confirmed-on-an-older-waiting-line': {
    why: 'production (CLI, both backends): k11 waiting; A\'s finish is held, A starts k11 meanwhile and leaves s1.md to the finish; the remote line is still "waiting" and the claim counts as confirmed; the finish then puts "review"',
    seed: 101576, phone: 'new', devices: ['A', 'M'],
    steps: [
      { t: 'edit', dev: 'M', note: 'plan', sec: 's2', e: { k: 'text', key: 'k17', word: 'w2' }, dt: 20000 },
      { t: 'sync', dev: 'M', dt: 20000 },
      { t: 'task', dev: 'A', cmd: 'finish', id: '@k11', note: 'plan', sec: 's1', token: 'r2', dt: 2000, net: { hold: 1, during: [{ t: 'task', dev: 'A', cmd: 'start', id: '@k11', note: 'plan', sec: 's1', dt: 500 }] } },
    ],
    // (Cloud: the held request 1 is another one there; the code is common to both.) F4: the finish wrote its line
    // first and the start read it; the held finish then puts "review" over the claim: claim-undone and
    // lost-change say so now on both backends (the oracle applied the finish last before).
    known: { github: ['content/lost-change', 'inv10/claim-undone', 'inv10/false-synced'], cloud: ['content/lost-change', 'inv10/claim-undone'] },
  },
  'claim-confirmed-on-an-older-waiting-line-then-finished': {
    why: 'same cause (R6) + oracle: the held finish r1 is refused because the finish r2 that ran meanwhile closed the task; the oracle takes r2\'s "review" for r1\'s',
    seed: 105941, phone: 'new', devices: ['A'],
    steps: [
      { t: 'task', dev: 'A', cmd: 'finish', id: '@k11', note: 'plan', sec: 's1', token: 'r1', dt: 2000, net: { hold: 3, during: [
        { t: 'task', dev: 'A', cmd: 'start', id: '@k11', note: 'plan', sec: 's1', dt: 500 },
        { t: 'task', dev: 'A', cmd: 'finish', id: '@k11', note: 'plan', sec: 's1', token: 'r2', dt: 500 },
      ] } },
    ],
    known: { github: ['inv10/failed-but-applied'], cloud: ['inv10/failed-but-applied'] },
  },
  // R7 — oracle: a command's "Synced" is checked the moment it ends; a file it left to a held
  // command of the same computer (still on its way) goes up after.
  'report-while-its-ask-is-held': {
    why: 'oracle: the `ask` is held; the `report` of the same computer leaves s1.md (with the ask\'s "waiting") to it and says Synced; the ask puts it up afterwards',
    seed: 105501, phone: 'none', devices: ['A', 'B'],
    steps: [
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's1', e: { k: 'text', key: 'k11', word: 'w1' }, dt: 6000 },
      { t: 'task', dev: 'A', cmd: 'ask', id: '@k14', note: 'plan', sec: 's1', dt: 6000, net: { hold: 2, during: [{ t: 'task', dev: 'A', cmd: 'report', id: '@k14', note: 'plan', sec: 's1', token: 'r1', dt: 500 }] } },
    ],
    // F4: NOT an oracle cause. The ask wrote "waiting" first; the report read it and wrote "running", then put
    // s1.md back to the ask's "waiting" itself and said Synced (the CLI has a message for this — "still on its way
    // from another noteflow command" — and did not print it): the report's state is lost (lost-change, with the ask
    // first now) and its Synced is false.
    known: { github: ['content/lost-change', 'inv10/false-synced'], cloud: ['content/lost-change', 'inv10/false-synced'] },
  },
  // R8 — production (CLI, message): renaming a section the app has created and not uploaded
  // yet: note.md goes up without it (right), and the CLI says "Synced".
  'rename-of-a-section-the-app-has-not-uploaded': {
    why: 'production, cosmetic (CLI, both): the rename rides on the app\'s pending upload of c1; the CLI says "Synced" while GitHub/Cloud do not list c1 yet',
    seed: 109032, phone: 'none', devices: ['A'],
    steps: [
      { t: 'secAdd', dev: 'A', via: 'app', note: 'plan', sec: 'c1', name: 'Nueva c1', content: '- [ ] item k32', dt: 2000 },
      { t: 'rename', dev: 'A', via: 'cli', note: 'plan', sec: 'c1', name: 'Seccion r2', dt: 2000 },
    ],
    known: { github: ['inv10/false-synced'], cloud: ['inv10/false-synced'] },
  },
  'queue-of-a-line-the-app-has-not-uploaded': {
    why: 'same cause (R8): B\'s app adds k26 (not up yet) and B\'s CLI queues it; the CLI change goes up with the app\'s push, the CLI says "Synced" before',
    seed: 108435, phone: 'none', devices: ['A', 'B'],
    steps: [
      { t: 'task', dev: 'A', cmd: 'dismiss', id: '@k14', note: 'plan', sec: 's1', dt: 2000 },
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's1', e: { k: 'delete', key: 'k14' }, dt: 300000 },
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's1', e: { k: 'add', key: 'k26', after: 'k13', task: true }, dt: 20000 },
      { t: 'queue', dev: 'B', via: 'cli', note: 'plan', sec: 's1', key: 'k26', id: 'qe9gl', dt: 6000 },
    ],
    known: { github: ['inv10/false-synced'], cloud: ['inv10/false-synced'] },
  },
  // R15 — production, cosmetic (CLI): the section of a held task command is deleted by the user
  // of the same computer meanwhile; the command says "Synced" (a note gets "deleted meanwhile").
  'dismiss-held-section-deleted-here': {
    why: 'production, cosmetic (CLI): the app deletes s1 while the dismiss is held; its PUT of s1.md gets 409 and it says "Synced" with nothing of s1 up',
    seed: 103575, phone: 'none', devices: ['A'],
    steps: [
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's2', e: { k: 'add', key: 'k25', after: null, task: false }, dt: 2000 },
      { t: 'task', dev: 'A', cmd: 'dismiss', id: '@k11', note: 'plan', sec: 's1', dt: 2000, net: { hold: 8, during: [{ t: 'secDel', dev: 'A', via: 'app', note: 'plan', sec: 's1', dt: 500 }] } },
    ],
    known: { github: ['inv10/false-synced'], cloud: [] },
  },
  // R16 — true conflict kept on one side: a `set` that drops the marker of a task another
  // device just started; the merge keeps the claim and the CLI says "Synced".
  'set-against-a-claim': {
    why: 'true conflict (accepted): B\'s `set` ticks k16 and drops its marker while A starts it; the claim stays (running), B\'s line is not there and B says "Synced"',
    seed: 101031, phone: 'none', devices: ['A', 'B'],
    steps: [
      { t: 'task', dev: 'A', cmd: 'start', id: '@k16', note: 'plan', sec: 's1', dt: 2000 },
      { t: 'edit', dev: 'B', via: 'cli', note: 'plan', sec: 's1', e: { k: 'checkMove', key: 'k16' }, dt: 2000 },
    ],
    known: { github: ['inv10/false-synced'], cloud: ['inv10/false-synced'] },
  },
  // R17 — production (CLI, Cloud): a note deletion of the app cut, edited elsewhere; once the
  // pull put it back, a `noteflow push` sends its files again with the same content.
  'push-resends-a-note-put-back-by-a-pull': {
    why: 'production, cosmetic (CLI, Cloud): A\'s app deletion of the note is cut and refused (B edited it); after the pull of the CLI brings it back, `noteflow push` uploads 3 unchanged files (new versions)',
    seed: 104332, phone: 'none', devices: ['A', 'B'],
    steps: [
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's2', e: { k: 'text', key: 'k18', word: 'w1' }, dt: 500 },
      { t: 'noteDel', dev: 'A', via: 'app', note: 'plan', dt: 300000, net: { faults: { 1: 'cut' } } },
      { t: 'cli', dev: 'A', cmd: 'pull', note: 'plan', dt: 6000 },
    ],
    known: { github: [], cloud: ['inv3/remote-write'] },
  },
  // Known S4 (fail-held-while-this-computer-dismisses), with `finish` instead of `fail`.
  'finish-held-while-this-computer-dismisses': {
    why: 'known S4 with finish: the dismiss says Synced; then the held finish uploads its agent.md with the report the dismiss removed',
    seed: 106874, phone: 'none', devices: ['A'],
    steps: [
      { t: 'task', dev: 'A', cmd: 'finish', id: '@k14', note: 'plan', sec: 's1', token: 'r1', dt: 2000, net: { hold: 1, during: [{ t: 'task', dev: 'A', cmd: 'dismiss', id: '@k14', note: 'plan', sec: 's1', dt: 500 }] } },
    ],
    known: { github: ['inv10/false-synced'], cloud: ['inv10/false-synced'] },
    skips: { github: 1, cloud: 1 },
  },
  // R9 — oracle: a held start whose task a later command of the same computer closed meanwhile.
  'start-held-finished-meanwhile-here': {
    why: 'oracle (Cloud): the held start lands before the finish of the same computer that read its claim; claim-undone does not take that finish (released before the start ended) as the last word',
    seed: 105078, phone: 'none', devices: ['A'],
    steps: [
      { t: 'task', dev: 'A', cmd: 'start', id: '@k20', note: 'otra', sec: 'o1', dt: 2000, net: { hold: 5, during: [
        { t: 'task', dev: 'A', cmd: 'finish', id: '@k20', note: 'otra', sec: 'o1', token: 'r1', dt: 500 },
        { t: 'fire', dev: 'A', dt: 6000 },
      ] } },
    ],
    known: { github: [], cloud: [] },
    skips: { github: 1 },
  },
  // R10 — oracle (+ wording): a report half up, then this computer's user deleted the section.
  'report-held-section-deleted-here': {
    why: 'oracle (Cloud): the report\'s line was up a moment; the user of the same computer then deleted the section (let go): only a `start` is excused today. The CLI says "on another device"',
    seed: 103552, phone: 'new', devices: ['A'],
    steps: [
      { t: 'task', dev: 'A', cmd: 'report', id: '@k14', note: 'plan', sec: 's1', token: 'r1', dt: 2000, net: { hold: 8, during: [
        { t: 'secDel', dev: 'A', via: 'app', note: 'plan', sec: 's1', dt: 500 },
        { t: 'queue', dev: 'A', via: 'cli', note: 'plan', sec: 's4', key: 'k18', id: 'q6rr8', dt: 500 },
      ] } },
    ],
    known: { github: [], cloud: [] },
    skips: { cloud: 1 },
  },
  // R11 — production (app + CLI on one computer, GitHub): B's CLI command held over a sibling
  // task; B's app later puts back the "review" of A's finish over A's new claim.
  'app-puts-an-old-state-over-a-claim-after-its-cli-settled': {
    why: 'production (GitHub): B\'s dismiss of k27 is held while A finishes k26; A then starts k26 (confirmed); B\'s app uploads o1.md with "review" over the claim',
    seed: 107292, phone: 'new', devices: ['A', 'B'],
    steps: [
      { t: 'task', dev: 'B', cmd: 'dismiss', id: '@k27', note: 'otra', sec: 'o1', dt: 20000, net: { hold: 5, during: [{ t: 'task', dev: 'A', cmd: 'finish', id: '@k26', note: 'otra', sec: 'o1', token: 'r1', dt: 500 }] } },
      { t: 'task', dev: 'A', cmd: 'start', id: '@k26', note: 'otra', sec: 'o1', dt: 6000 },
    ],
    known: { github: ['content/lost-change', 'inv10/claim-undone'], cloud: [] },
  },
  // R12 — lost sync state (C1's two-way merge without a base): the claim is undone.
  'claim-undone-by-a-device-that-lost-its-state': {
    why: 'sync state lost (C1): B lost its state and types in o1; its stale "review" wins the two-way merge over A\'s claim',
    seed: 107592, phone: 'none', devices: ['A', 'B'],
    steps: [
      { t: 'lose', dev: 'B', who: 'app', dt: 2000 },
      { t: 'edit', dev: 'B', via: 'app', note: 'otra', sec: 'o1', e: { k: 'text', key: 'k19', word: 'w2' }, dt: 2000 },
      { t: 'task', dev: 'A', cmd: 'start', id: '@k19', note: 'otra', sec: 'o1', dt: 2000 },
    ],
    known: { github: [], cloud: ['content/lost-change', 'inv10/claim-undone'] },
  },
  // R13 — oracle: a lagging read in the start's pull writes an older version of another note.
  'start-pull-with-a-lagging-read': {
    why: 'oracle: the pull of the start read a lagging note.md of another note (stale fault) and wrote it; false-synced takes that pull write for the command\'s change',
    seed: 109955, phone: 'none', devices: ['A', 'B'],
    steps: [
      { t: 'noteAdd', dev: 'B', via: 'app', note: 'n1', title: 'Nueva1', content: 'nota k22', dt: 2000 },
      { t: 'task', dev: 'B', cmd: 'finish', id: '@k14', note: 'plan', sec: 's1', token: 'r2', dt: 2000 },
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's4', e: { k: 'check', key: 'k21' }, dt: 500 },
      { t: 'rename', dev: 'B', via: 'app', note: 'n1', sec: 'n', name: 'Seccion r3', dt: 6000 },
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's1', e: { k: 'move', key: 'k11', to: 'down' }, dt: 6000 },
      { t: 'task', dev: 'A', cmd: 'start', id: '@k13', note: 'plan', sec: 's1', dt: 2000, net: { faults: { 7: 'stale' } } },
    ],
    known: { github: [], cloud: [] },
  },
  // R14 — production (CLI, GitHub): a refused section deletion ("it is back here") keeps its
  // pendingDeletes entry after "Synced".
  'refused-section-delete-stays-pending': {
    why: 'production (CLI, GitHub): offline `section delete` of s3, B edits s3; the next task command says "not deleted … back here" and "Synced" and leaves pendingDeletes:s3.md',
    seed: 102108, phone: 'none', devices: ['A', 'B'],
    steps: [
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's3', e: { k: 'add', key: 'k34', after: null, task: false }, dt: 2000 },
      { t: 'secDel', dev: 'A', via: 'cli', note: 'plan', sec: 's3', dt: 6000, net: { faults: OFFLINE } },
      { t: 'task', dev: 'A', cmd: 'report', id: '@k26', note: 'plan', sec: 's4', token: 'r1', dt: 6000 },
    ],
    known: { github: ['inv11/pending-after-synced'], cloud: [] },
  },
}

const scenarioOf = (c: Case, backend: Backend): Scenario => ({ ...generate(c.seed, { gen: 'full', phone: c.phone }), backend, devices: c.devices, steps: c.steps })

describe('C3 classification: minimal cases of the 10,000-seed campaign', () => {
  for (const [name, c] of Object.entries(CASES)) {
    for (const backend of ['github', 'cloud'] as Backend[]) {
      const want = c.known[backend]
      it(`${name} on ${backend}: ${want.length ? `known [${want.join(', ')}] — ${c.why}` : 'no violation'}`, async () => {
        const o = await runScenario(scenarioOf(c, backend))
        if (process.env.C3_PIN) {
          const out = path.join(os.tmpdir(), 'noteflow-sync-harness', 'clasif-c3.txt')
          fs.mkdirSync(path.dirname(out), { recursive: true })
          fs.appendFileSync(out, `${name} ${backend} ${JSON.stringify(signatures(o))} skipped ${o.skipped} orphan ${o.orphan}\n`)
          return
        }
        expect(o.skipped, o.report).toBe(c.skips?.[backend] ?? 0)
        expect(signatures(o), o.report).toEqual(want)
      }, 180_000)
    }
  }
})
