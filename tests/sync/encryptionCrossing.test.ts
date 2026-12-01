// Encrypting a note while another device (or another process of the same PC) changes it,
// on the real engines of both backends (front F3 of the final fixes, docs-ai/auditoria-sync/fix-f3.md).
// What must hold, whatever crossed the encryption:
//   - the note stays encrypted (the encryption wins over plain changes made there);
//   - no plain section is left next to an encrypted note.md on the remote — checked here
//     directly: the oracle (inv9/plain-beside-encrypted) does not look at it in a true conflict;
//   - no text is lost: what can't go inside the ciphertext is kept apart (a copy);
//   - GitHub and Cloud end alike.
// The cases are the minimal ones of clasif-c1/c2/c3 (C1-P1, C1-P2, C1-P5, C2-R8, C2-P1, C2-P2, C3-R3)
// plus variants (the same crossing without the command that hid it).
import { describe, it, expect, vi } from 'vitest'
import { runScenario, signatures, type Dev, type NoteInit, type Outcome, type Step } from './harness/scenario'
import { Sim, type Backend } from './harness/sim'
import { generateFull } from './harness/full'

// The remote as the run left it (the harness reads it once more at the end, for its checks).
let lastRemote = new Map<string, string>()
const remoteFiles = Sim.prototype.remoteFiles
vi.spyOn(Sim.prototype, 'remoteFiles').mockImplementation(async function (this: Sim) {
  lastRemote = await remoteFiles.call(this)
  return lastRemote
})

interface Case {
  why: string
  devices: Dev[]
  /** A campaign seed (its starting notes), or the notes themselves. */
  seed?: number
  notes?: NoteInit[]
  phone?: 'new'
  steps: Step[]
  /** Signatures still expected (a cause of another front), per backend. */
  known?: Partial<Record<Backend, string[]>>
  /** The folder of the note that must end encrypted (null: none). */
  encrypted: string | null
  /** Its title at the end (a plain field of an encrypted note.md). */
  title?: string
  /** Words that must be in a note apart from the original (a copy). */
  apart?: string[]
  /** Section names a note apart from the original (a copy) must list. */
  apartNamed?: string[]
  /** Only these backends (the case is about one). */
  only?: Backend
  /** GitHub and Cloud end alike (the text of the tracked notes). */
  parity?: boolean
  /** No conflict / unencrypted copy at all. */
  noCopy?: boolean
}

const PLAN = 'plan-abc12345'
const OTRA = 'otra-def67890'

// Review F3-2: a section another device added crosses the encryption. The structure gives way
// to it (the device that encrypts can't put a section it never held inside the ciphertext from
// the sync engine: the password is only in the editor): the section goes to a copy apart.
// F5: that copy keeps the section's name (read from the plain note.md the encryption goes up
// over), so the section is in it — before, a section named "Note", and `inv1/lost-section`.
const SECTION_ADDED_NOTES: NoteInit[] = [{ key: 'plan', dir: 'plan-abc12345', title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: '- [ ] item k11' }] }]
const SECTION_ADDED_CASES: Record<string, Case> = {
  'F3-2: a section added on another device and up before the encryption: its text goes to a copy': {
    why: 'B adds c2 and it goes up; A, which has not pulled it, encrypts the note',
    devices: ['A', 'B'],
    notes: SECTION_ADDED_NOTES,
    steps: [
      { t: 'secAdd', dev: 'B', via: 'app', note: 'plan', sec: 'c2', name: 'Nueva c2', content: 'nota k90 w7' },
      { t: 'encrypt', dev: 'A', note: 'plan', dt: 6000 },
    ],
    encrypted: PLAN,
    apart: ['w7'],
    apartNamed: ['Nueva c2'],
  },
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((hold) => [`F3-2: a section added on another device whose upload is held at request ${hold} while the note is encrypted: its text is kept`, {
    why: `B adds c2; request ${hold} of its upload is held while A encrypts the note`,
    devices: ['A', 'B'] as Dev[],
    notes: SECTION_ADDED_NOTES,
    steps: [
      { t: 'secAdd', dev: 'B', via: 'app', note: 'plan', sec: 'c2', name: 'Nueva c2', content: 'nota k90 w7', dt: 500 },
      { t: 'fire', dev: 'B', dt: 500, net: { hold, during: [{ t: 'encrypt', dev: 'A', note: 'plan', dt: 500 }] } },
    ] as Step[],
    encrypted: PLAN,
    apart: ['w7'],
    apartNamed: ['Nueva c2'],
  } satisfies Case])),
}

// F5 (fix-f5.md): the same crossing from the 10,000-seed campaign on dd01097 (`inv1/lost-section`,
// and with the new phone on GitHub `inv1/lost-line`: its text lost). The phone pushes its new section
// and its note.md, then pulls in the same cycle: it finds the encrypted note.md and deletes, as a plain
// section of an encrypted note, the section it just created — before the device that encrypted pulls
// and keeps it apart (its `strays`). The device that encrypts now reads those sections before its
// note.md goes up over the plain one that lists them, and keeps them apart, named, right after.
const CREATED_WHILE_ENCRYPTING: Record<string, Case> = {
  'F5: a section created on another device that went up just before the encryption: kept apart with its name (seed 305020)': {
    why: 'A adds c1 and it goes up; B, which has not pulled it, encrypts the note',
    seed: 305020,
    devices: ['A', 'B'],
    steps: [
      { t: 'secAdd', dev: 'A', via: 'app', note: 'plan', sec: 'c1', name: 'Nueva c1', content: '- [ ] item k33', dt: 2000 },
      { t: 'encrypt', dev: 'B', note: 'plan', dt: 2000 },
    ],
    encrypted: PLAN,
    apart: ['k33'],
    apartNamed: ['Nueva c1'],
  },
  'F5: the same, the device that encrypts going up later (seed 306813)': {
    why: 'B adds c1 and it goes up; A encrypts the note six seconds later',
    seed: 306813,
    devices: ['A', 'B'],
    steps: [
      { t: 'secAdd', dev: 'B', via: 'app', note: 'plan', sec: 'c1', name: 'Nueva c1', content: 'nota k28', dt: 6000 },
      { t: 'encrypt', dev: 'A', note: 'plan', dt: 6000 },
    ],
    encrypted: PLAN,
    apart: ['k28'],
    apartNamed: ['Nueva c1'],
  },
  'F5: a section the new phone created while the note is encrypted: the phone deletes it, its text is not lost (seed 309735)': {
    why: 'M adds c1 (and pulls the encrypted note.md in the same cycle); A encrypts the note',
    seed: 309735,
    phone: 'new',
    devices: ['A', 'M'],
    steps: [
      { t: 'secAdd', dev: 'M', via: 'app', note: 'plan', sec: 'c1', name: 'Nueva c1', content: '- [ ] item k30', dt: 6000 },
      { t: 'encrypt', dev: 'A', note: 'plan', dt: 6000 },
    ],
    encrypted: PLAN,
    apart: ['k30'],
    apartNamed: ['Nueva c1'],
  },
  'F5: the same with three devices, another one encrypting (seed 308312)': {
    why: 'M adds c2; B encrypts the note',
    seed: 308312,
    phone: 'new',
    devices: ['A', 'B', 'M'],
    steps: [
      { t: 'secAdd', dev: 'M', via: 'app', note: 'plan', sec: 'c2', name: 'Nueva c2', content: '- [ ] item k25', dt: 2000 },
      { t: 'encrypt', dev: 'B', note: 'plan', dt: 6000 },
    ],
    encrypted: PLAN,
    apart: ['k25'],
    apartNamed: ['Nueva c2'],
  },
}

const CASES: Record<string, Case> = {
  'edit crossing an encryption: the section written back over its deletion is kept apart, not left next to the ciphertext (C1-P2)': {
    why: 'A types in s1 while B deletes s1 and encrypts the note',
    devices: ['A', 'B'],
    notes: [{ key: 'plan', dir: PLAN, title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: '- [ ] item k11' }, { id: 's2', name: 'Notes', content: '' }] }],
    steps: [
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's1', e: { k: 'text', key: 'k11', word: 'w2' }, dt: 2000 },
      { t: 'secDel', dev: 'B', via: 'app', note: 'plan', sec: 's1', dt: 2000 },
      { t: 'encrypt', dev: 'B', note: 'plan', dt: 2000 },
    ],
    encrypted: PLAN,
    apart: ['w2'],
    parity: true,
  },
  'edit crossing an encryption, with the new-phone model deleting plain sections: the text is kept (C1-P2)': {
    why: 'B types while A encrypts; the phone deletes any plain section of an encrypted note',
    devices: ['A', 'B', 'M'],
    phone: 'new',
    notes: [{ key: 'plan', dir: PLAN, title: 'Plan', sections: [{ id: 's4', name: 'Agents', content: '- [x] item k26' }] }],
    steps: [
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's4', e: { k: 'text', key: 'k26', word: 'w2' }, dt: 2000 },
      { t: 'encrypt', dev: 'A', note: 'plan', dt: 2000 },
    ],
    encrypted: PLAN,
    apart: ['w2'],
  },
  'a section created on another device while the note is encrypted: kept apart, not left next to the ciphertext (C2-R8)': {
    why: 'B adds c2 (a creation), A encrypts the note unseen',
    seed: 103373,
    devices: ['A', 'B'],
    steps: [
      { t: 'secAdd', dev: 'B', via: 'app', note: 'plan', sec: 'c2', name: 'Nueva c2', content: 'nota k90' },
      { t: 'encrypt', dev: 'A', note: 'plan' },
    ],
    encrypted: PLAN,
    apart: ['k90'],
  },
  'encrypting against a section deletion of another device: the note stays encrypted in both backends (C2-P2)': {
    why: 'B.cli deletes s2, A pushes, A encrypts the note',
    seed: 105185,
    devices: ['A', 'B'],
    steps: [
      { t: 'secDel', dev: 'B', via: 'cli', note: 'plan', sec: 's2' },
      { t: 'cli', dev: 'A', cmd: 'push', note: 'plan' },
      { t: 'encrypt', dev: 'A', note: 'plan' },
    ],
    encrypted: PLAN,
    parity: true,
    noCopy: true,
  },
  '…and without the push in between (a true crossing): the encryption still wins, in both (C2-P2)': {
    why: 'B.cli deletes s2, A encrypts the note without having seen it',
    seed: 105185,
    devices: ['A', 'B'],
    steps: [
      { t: 'secDel', dev: 'B', via: 'cli', note: 'plan', sec: 's2' },
      { t: 'encrypt', dev: 'A', note: 'plan' },
    ],
    encrypted: PLAN,
    parity: true,
    noCopy: true,
  },
  'a new title given on another device crossing an encryption that landed first: the note stays encrypted (open: the title)': {
    why: 'B renames the note, A encrypts it without having seen it; the encryption lands first',
    seed: 105185,
    devices: ['A', 'B'],
    steps: [
      { t: 'noteMeta', dev: 'B', via: 'app', note: 'plan', field: 'title', value: 'Plan nuevo' },
      { t: 'encrypt', dev: 'A', note: 'plan' },
    ],
    // Open, as in bf2738c: the side that renamed meets an encrypted note.md and keeps its
    // version as a (plain) conflict copy; the title, a plain field of the encrypted note.md,
    // is not carried onto it. The other way round (the rename lands first) it is carried
    // (encryptedOverPlain). See fix-f3.md.
    known: { github: ['content/lost-note-title', 'falseConflict/copy'], cloud: ['content/lost-note-title', 'falseConflict/copy'] },
    encrypted: PLAN,
    parity: true,
  },
  'a new title given on another device that landed first: the encryption goes up over it and keeps that title (a plain field)': {
    why: 'B renames the note and it goes up; A, which has not pulled it, encrypts the note',
    seed: 105185,
    devices: ['A', 'B'],
    steps: [
      { t: 'noteMeta', dev: 'B', via: 'app', note: 'plan', field: 'title', value: 'Plan nuevo' },
      { t: 'encrypt', dev: 'A', note: 'plan', dt: 6000 },
    ],
    encrypted: PLAN,
    title: 'Plan nuevo',
    parity: true,
    noCopy: true,
  },
  'encrypting against a rename of another device: the encryption wins, its agent.md goes with it (C3-R3)': {
    why: 'B starts k20 and encrypts the note while A renames its section',
    seed: 106277,
    devices: ['A', 'B'],
    steps: [
      { t: 'task', dev: 'B', cmd: 'start', id: '@k20', note: 'otra', sec: 'o1', dt: 2000 },
      { t: 'rename', dev: 'A', via: 'cli', note: 'otra', sec: 'o1', name: 'Seccion r2', dt: 2000 },
      { t: 'encrypt', dev: 'B', note: 'otra', dt: 2000 },
    ],
    encrypted: OTRA,
    parity: true,
    noCopy: true,
  },
  'a CLI report crossing an encryption on the same PC: the encryption is not undone (C1-P5)': {
    why: 'A.cli task report (held) uploads its plain note.md while the app encrypts; then the app restarts',
    devices: ['A'],
    notes: [{ key: 'plan', dir: PLAN, title: 'Plan', sections: [{ id: 's1', name: 'Tasks', content: '- [ ] item k13 🤖aaaac:waiting\n- [ ] item k14' }] }],
    steps: [
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's1', e: { k: 'move', key: 'k13', to: 'down' }, dt: 2000 },
      { t: 'task', dev: 'A', cmd: 'report', id: '@k13', note: 'plan', sec: 's1', token: 'r1', dt: 2000, net: { hold: 9, during: [{ t: 'encrypt', dev: 'A', note: 'plan', dt: 500 }] } },
      { t: 'restart', dev: 'A', dt: 2000 },
    ],
    // The copy left is of what the CLI uploaded, not what it left on the disk the encryption read (C1-P7, F2).
    known: { github: ['falseConflict/copy'], cloud: ['falseConflict/copy'] },
    encrypted: PLAN,
  },
  'noteflow pull over a note encrypted here and not up yet: left as it is, the encryption goes up (C1-P1)': {
    why: 'A encrypts with an edit not up yet; B edits and syncs; a CLI command of A pulls',
    devices: ['A', 'B'],
    notes: [
      { key: 'plan', dir: PLAN, title: 'Plan', sections: [{ id: 's2', name: 'Notes', content: 'nota k18' }, { id: 's3', name: 'Datos', content: '\n| fila | dato |\n| --- | --- |\n| fila k22 | dos |' }] },
      { key: 'otra', dir: OTRA, title: 'Otra', sections: [{ id: 'o1', name: 'Lista', content: '- [ ] item k26 🤖ccccb:queued' }] },
    ],
    steps: [
      { t: 'secDel', dev: 'B', via: 'app', note: 'plan', sec: 's2', dt: 6000 },
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's2', e: { k: 'text', key: 'k18', word: 'w5' }, dt: 20000 },
      { t: 'encrypt', dev: 'A', note: 'plan', dt: 2000 },
      { t: 'edit', dev: 'B', via: 'app', note: 'plan', sec: 's3', e: { k: 'text', key: 'k22', word: 'w6' }, dt: 6000 },
      { t: 'sync', dev: 'B', dt: 6000 },
      { t: 'task', dev: 'A', cmd: 'start', id: '@k26', note: 'otra', sec: 'o1', dt: 500 },
    ],
    encrypted: PLAN,
    apart: ['w6'],
  },
  'a note deleted while another device had an edit not up yet: it comes back in its place in both backends, not as a copy (C2-P1)': {
    why: 'A edits s3 (upload still waiting), B deletes the note',
    seed: 103707,
    devices: ['A', 'B'],
    steps: [
      { t: 'edit', dev: 'A', via: 'app', note: 'plan', sec: 's3', e: { k: 'text', key: 'k24', word: 'w2' } },
      { t: 'noteDel', dev: 'B', via: 'app', note: 'plan' },
    ],
    encrypted: null,
    parity: true,
    noCopy: true,
  },
  ...SECTION_ADDED_CASES,
  ...CREATED_WHILE_ENCRYPTING,
}

const encryptedAnchor = (text: string | undefined) => text !== undefined && /^encryption:/m.test(text)

/** Files next to an encrypted note.md on the remote. */
function besideEncrypted(remote: Map<string, string>): string[] {
  const out: string[] = []
  for (const [rel, text] of remote) {
    if (!rel.endsWith('/note.md') || !encryptedAnchor(text)) continue
    const dir = rel.slice(0, rel.indexOf('/'))
    out.push(...[...remote.keys()].filter((r) => r.startsWith(`${dir}/`) && r !== rel))
  }
  return out
}

const finals = new Map<string, Partial<Record<Backend, Outcome>>>()

describe('encrypting while the note changes elsewhere (F3)', () => {
  for (const [name, c] of Object.entries(CASES)) {
    for (const backend of ['github', 'cloud'] as Backend[]) {
      if (c.only && c.only !== backend) continue
      it(`${name} — ${backend}`, async () => {
        const notes = c.notes ?? (c.seed ? (generateFull(c.seed, { phone: c.phone ?? 'none' }).notes as NoteInit[]) : undefined)
        const o = await runScenario({
          backend, seed: c.seed ?? 1, devices: c.devices, init: { s1: '', s2: '' }, notes, steps: c.steps, ...(c.phone ? { phone: c.phone } : {}),
        })
        finals.set(name, { ...finals.get(name), [backend]: o })
        const remote = lastRemote
        expect(signatures(o), `${c.why}\n${o.report}`).toEqual(c.known?.[backend] ?? [])
        expect(o.skipped, o.report).toBe(0)
        expect(o.orphan, o.report).toBe(false)
        expect(besideEncrypted(remote), o.report).toEqual([])
        if (c.encrypted) expect(encryptedAnchor(remote.get(`${c.encrypted}/note.md`)), o.report).toBe(true)
        if (c.encrypted && c.title) expect(remote.get(`${c.encrypted}/note.md`), o.report).toMatch(new RegExp(`^title: "?${c.title}"?$`, 'm'))
        const copies = [...remote.keys()].filter((rel) => !rel.startsWith(`${PLAN}/`) && !rel.startsWith(`${OTRA}/`) && rel.includes('/'))
        const apart = copies.map((rel) => remote.get(rel) ?? '').join('\n')
        for (const word of c.apart ?? []) expect(apart, `${word} kept apart\n${o.report}`).toMatch(new RegExp(`\\b${word}\\b`))
        const copyAnchors = copies.filter((rel) => rel.endsWith('/note.md')).map((rel) => remote.get(rel) ?? '').join('\n')
        for (const name of c.apartNamed ?? []) expect(copyAnchors, `"${name}" kept apart with its name\n${o.report}`).toMatch(new RegExp(`^\\s+name: "?${name}"?$`, 'm'))
        if (c.noCopy) expect(copies.filter((rel) => /copy/.test(rel)), o.report).toEqual([])
      }, 120_000)
    }
    if (c.parity) {
      it(`${name} — GitHub and Cloud end alike`, () => {
        const f = finals.get(name)
        if (!f?.github || !f.cloud) return // (one of the two above failed or was filtered out)
        expect(f.cloud.finalText).toBe(f.github.finalText)
      })
    }
  }
})
