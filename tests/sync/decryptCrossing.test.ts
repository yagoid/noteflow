// Taking the password off a note while another device holds it encrypted (review F3-1), on the
// real engines of both backends — the harness has no `decrypt` step, so the scenario is driven
// here with Sim/Pc as main.ts's applyNoteWrite would. A encrypts, B gets it and removes the
// password: B writes a plain note.md that lists s1 and s2 and their files. Its note.md upload is
// cut (some of its requests), so the sections could reach the remote before it; A syncs then.
// The decrypted note must end whole, in place, with no "unencrypted copy" of its sections.
import { describe, it, expect } from 'vitest'
import { Sim, type Backend, type Pc } from './harness/sim'
import type { Op } from './harness/world'
import { encryptedAnchor } from './harness/anchor'
import { serializeNoteFolder } from '../../electron/noteFormat'

const DIR = 'plan-abc12345'
const T0 = '2026-11-20T10:00:00.000Z'
const SECTIONS = [{ id: 's1', name: 'Tasks', content: 'uno k11\n' }, { id: 's2', name: 'Notes', content: 'dos k12\n' }]

async function finish(sim: Sim, op: Op | null): Promise<void> {
  if (op && op.state === 'running') await sim.world.resume(op)
}

async function round(sim: Sim, pcs: Pc[]): Promise<void> {
  sim.world.advance(30_000)
  for (const pc of pcs) {
    await pc.runAppTimers(6000)
    await finish(sim, await pc.tick())
    await pc.runAppTimers(6000)
  }
}

async function decryptCrossing(backend: Backend, cut: number[], via: 'app' | 'cli' = 'app'): Promise<{ remote: Map<string, string>; disk: string[] }> {
  const sim = new Sim(backend, 1)
  try {
    await sim.seedNote(DIR, { id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0, sections: SECTIONS })
    const [a, b] = [sim.newPc('A'), sim.newPc('B')]
    for (const pc of [a, b]) {
      await pc.startApp()
      await pc.cli(['pull'])
    }
    sim.world.advance(60_000)
    // A encrypts the note (note.md first, then its sections go: applyNoteWrite).
    const plain = a.readFile(`${DIR}/note.md`) as string
    await finish(sim, await a.write(DIR, { 'note.md': encryptedAnchor(plain, SECTIONS, new Date().toISOString()) }, ['s1.md', 's2.md']))
    for (let i = 0; i < 2; i++) await round(sim, [a, b])
    expect(b.readFile(`${DIR}/note.md`)).toMatch(/^encryption:/m)
    // B takes the password off: the plain note.md and its sections; some requests of that upload are cut.
    const files = serializeNoteFolder({ id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: new Date().toISOString(), sections: SECTIONS }).files
    await finish(sim, await b.write(DIR, files))
    const faults = Object.fromEntries(cut.map((n) => [n, 'cut' as const]))
    // (via 'cli': `noteflow push` sends it before the app's debounce does.)
    if (via === 'cli') await b.cli(['push'], { faults })
    else await b.runAppTimers(6000, { faults })
    // A syncs right then, then everybody, until nothing moves.
    await finish(sim, await a.tick())
    await a.runAppTimers(6000)
    for (let i = 0; i < 6; i++) await round(sim, [a, b])
    return { remote: await sim.remoteFiles(), disk: [...b.diskFiles().keys()].sort() }
  } finally {
    sim.dispose()
  }
}

describe('taking the password off while the other device holds the note encrypted (F3-1)', () => {
  for (const backend of ['github', 'cloud'] as Backend[]) {
    for (const cut of [[], [1], [1, 2], [2], [2, 3], [3], [4], [1, 2, 3], [1, 2, 3, 4], [3, 4], [5], [4, 5, 6]]) {
      it(`${backend}, requests ${cut.join('-') || 'none'} of the note.md upload cut: the note ends decrypted and whole, no copy`, async () => {
        const { remote, disk } = await decryptCrossing(backend, cut)
        const anchor = remote.get(`${DIR}/note.md`) ?? ''
        expect(anchor).not.toMatch(/^encryption:/m)
        expect(anchor).toContain('file: s1.md')
        expect(anchor).toContain('file: s2.md')
        expect(remote.get(`${DIR}/s1.md`)).toBe('uno k11\n')
        expect(remote.get(`${DIR}/s2.md`)).toBe('dos k12\n')
        expect([...remote.keys()].filter((rel) => !rel.startsWith(`${DIR}/`))).toEqual([])
        expect(disk.filter((rel) => rel.startsWith(`${DIR}/`))).toEqual([`${DIR}/note.md`, `${DIR}/s1.md`, `${DIR}/s2.md`])
      }, 120_000)
    }
    for (const cut of [[], [1], [2], [3], [4], [5], [6], [7], [8]]) {
      it(`${backend}, \`noteflow push\` of it with requests ${cut.join('-') || 'none'} cut: the note ends decrypted and whole, no copy`, async () => {
        const { remote } = await decryptCrossing(backend, cut, 'cli')
        expect(remote.get(`${DIR}/note.md`) ?? '').not.toMatch(/^encryption:/m)
        expect(remote.get(`${DIR}/s1.md`)).toBe('uno k11\n')
        expect(remote.get(`${DIR}/s2.md`)).toBe('dos k12\n')
        expect([...remote.keys()].filter((rel) => !rel.startsWith(`${DIR}/`))).toEqual([])
      }, 120_000)
    }
  }
})
