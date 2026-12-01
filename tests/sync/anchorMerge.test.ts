// Merge of note.md (electron/anchorMerge.ts) as a property test: a seeded
// generator of (base, local, remote) with the fields, sections and tags of a
// real anchor, written the way the app does (js-yaml) or the way the CLI does,
// and an oracle of its own (plain data, no text).
//
//   SYNC_ANCHOR_CASES=50000 npx vitest run tests/sync/anchorMerge.test.ts   (default: 800)
//   SYNC_ANCHOR_SEED=1
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import yaml from 'js-yaml'
import { hashForBase, mergeAnchors, planRefusedAnchorUpload, baseStoreText, type AnchorMergeInput } from '../../electron/cloudSyncLogic'
import { anchorOnlyStamps } from '../../electron/anchorMerge'
import { splitFrontmatter } from '../../electron/noteFormat'

const require = createRequire(import.meta.url)
const cli = require('../../cli/noteflow.js')

const ANCHOR = 'n-abc12345/note.md'
const CASES = Number(process.env.SYNC_ANCHOR_CASES || 800)
const SEED = Number(process.env.SYNC_ANCHOR_SEED || 20261125)
const NOW = '2026-11-25T12:00:00.000Z'
const T0 = Date.parse('2026-11-20T09:00:00.000Z')
const iso = (ms: number) => new Date(ms).toISOString()

interface Section { id: string; name: string; file: string; isRawMode?: boolean; aiHidden?: boolean; created?: string; updated?: string; extra?: string }
interface Note {
  id: string; title: string; tags: string[]; created: string; updated: string; formatVersion: number
  sections?: Section[]; encryption?: Record<string, unknown>
  archived?: boolean; favorited?: boolean; group?: string; folder?: string; expiresAt?: string
  [unknown: string]: unknown
}

function prng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
type Rnd = () => number
const pick = <T>(rnd: Rnd, list: readonly T[]): T => list[Math.floor(rnd() * list.length)]
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T

const TITLES = ['Plan', 'Buy: milk', "it's", 'say "hi"', '2026', 'true', '- dash', 'a # b', 'Reunión 🤖', '', ' x ', 'null', '2026-11-20']
const WORDS = ['dev', 'pc', 'a,b', '2026', 'yes', "o'k", '#x', 'ñ']

function appText(n: Note): string {
  return `---\n${yaml.dump(clone(n), { lineWidth: -1, quotingType: '"' })}---\n`
}
/** The layout of the CLI's serializer: every string in double quotes, tags in a flow list. */
function cliText(n: Note): string {
  const known = cli.serializeNoteMd({ ...clone(n), sections: n.sections ?? [] }, { preserveUpdated: true }) as string
  return n.sections ? known : known.replace(/^sections:\n/m, '')
}
const write = (n: Note, asCli: boolean) => (asCli ? cliText(n) : appText(n))
/** Only notes without anything the CLI's serializer leaves out can be written its way. */
const cliCanWrite = (n: Note) => !n.encryption && n.x1 === undefined && n.x2 === undefined && !(n.sections ?? []).some((s) => s.extra !== undefined)
const load = (text: string): Note => {
  const n = yaml.load(splitFrontmatter(text).frontmatter) as Note
  // The CLI writes a note without sections as an empty `sections:`.
  return 'sections' in n ? { ...n, sections: n.sections ?? [] } : n
}

function baseNote(rnd: Rnd): Note {
  const n: Note = { id: 'abc12345', title: pick(rnd, TITLES), tags: WORDS.filter(() => rnd() < 0.3), created: iso(T0 - 1e6), updated: iso(T0), formatVersion: 2 }
  n.sections = Array.from({ length: Math.floor(rnd() * 5) }, (_, i) => ({
    id: `s${i}`, name: `${pick(rnd, TITLES)}${i}`, file: `s${i}.md`,
    ...(rnd() < 0.2 ? { isRawMode: true } : {}), ...(rnd() < 0.2 ? { aiHidden: true } : {}),
    ...(rnd() < 0.5 ? { created: iso(T0 - 5e5) } : {}), ...(rnd() < 0.5 ? { updated: iso(T0 - i * 1000) } : {}),
    ...(rnd() < 0.1 ? { extra: 'kept' } : {}),
  }))
  if (rnd() < 0.3) n.favorited = true
  if (rnd() < 0.3) n.group = 'g1'
  if (rnd() < 0.3) n.folder = 'f1'
  if (rnd() < 0.2) n.archived = true
  if (rnd() < 0.1) n.expiresAt = iso(T0 + 1e8)
  if (rnd() < 0.15) n.x1 = pick(rnd, ['u', 7, ['p', 'q'], { deep: { a: 1, b: [1, 2] } }])
  return n
}

function mutate(rnd: Rnd, base: Note, side: string): Note {
  const n = clone(base)
  const ops = Math.floor(rnd() * 4)
  const at = T0 + 1000 * (1 + Math.floor(rnd() * 5)) // ties happen
  const secs = () => n.sections as Section[]
  for (let k = 0; k < ops; k++) {
    const s = secs().length > 0 ? pick(rnd, secs()) : null
    switch (Math.floor(rnd() * 14)) {
      case 0: n.title = pick(rnd, TITLES) + (rnd() < 0.5 ? side : ''); break
      case 1: if (rnd() < 0.5) delete n.group; else n.group = pick(rnd, ['g1', 'g2', `g${side}`]); break
      case 2: if (rnd() < 0.5) delete n.folder; else n.folder = pick(rnd, ['f1', 'f2']); break
      case 3: if (n.favorited) delete n.favorited; else n.favorited = true; break
      case 4: if (n.archived) delete n.archived; else n.archived = true; break
      case 5: { const t = pick(rnd, WORDS); n.tags = n.tags.includes(t) ? n.tags.filter((x) => x !== t) : [...n.tags, t]; break }
      case 6: n.tags = [...n.tags, `t${side}`].filter((t, i, all) => all.indexOf(t) === i); break
      case 7: if (s) { s.name = pick(rnd, TITLES) + (rnd() < 0.5 ? side : ''); s.updated = iso(at) } break
      case 8: if (s) { if (s.aiHidden) delete s.aiHidden; else s.aiHidden = true } break
      case 9: secs().splice(Math.floor(rnd() * (secs().length + 1)), 0, { id: `${side}${k}`, name: 'New', file: `${side}${k}.md`, updated: iso(at) }); break
      case 10: if (s) secs().splice(secs().indexOf(s), 1); break
      case 11: if (s) { secs().splice(secs().indexOf(s), 1); secs().splice(Math.floor(rnd() * (secs().length + 1)), 0, s) } break
      case 12: if (s) s.updated = iso(at); break
      case 13: if (rnd() < 0.5) n.x1 = pick(rnd, ['u', side, 8]); else n.x2 = side; break
    }
  }
  if (ops > 0 || rnd() < 0.5) n.updated = iso(at)
  return n
}

interface Case { base: Note; local: Note; remote: Note; baseText: string; localText: string; remoteText: string; files: Set<string> }

function makeCase(seed: number): Case {
  const rnd = prng(seed)
  const base = baseNote(rnd)
  const local = mutate(rnd, base, 'l')
  const remote = mutate(rnd, base, 'r')
  const text = (n: Note) => write(n, cliCanWrite(n) && rnd() < 0.4)
  // Files once the section rows are applied: a file is gone when a side that had it dropped it.
  const ids = (n: Note) => (n.sections as Section[]).map((s) => s.file)
  const files = new Set([...ids(local), ...ids(remote)].filter((f) => !ids(base).includes(f) || (ids(local).includes(f) && ids(remote).includes(f))))
  return { base, local, remote, baseText: text(base), localText: text(local), remoteText: text(remote), files }
}

function input(c: Case, localText: string, remoteText: string, o?: Partial<AnchorMergeInput>): AnchorMergeInput {
  return {
    local: localText, remote: remoteText, baseHash: hashForBase(ANCHOR, c.baseText), baseContent: c.baseText,
    sectionFilesOnDisk: c.files, knownSectionFiles: new Set((c.base.sections as Section[]).map((s) => s.file)),
    folderKeepsLocalChanges: true, keptLocalSectionFiles: new Set(), nowIso: NOW, ...o,
  }
}

// ── Oracle, on data ───────────────────────────────────────────────────────────

const sorted = (x: unknown): unknown =>
  Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, sorted(v)])) : x
const J = (x: unknown) => JSON.stringify(sorted(x)) ?? 'undefined'
const noStamps = (n: Note) => {
  const { updated: _u, sections, ...rest } = n
  void _u
  return J([Object.entries(rest).sort(([a], [b]) => (a < b ? -1 : 1)), (sections ?? []).map((s) => Object.entries({ ...s, updated: undefined }).sort(([a], [b]) => (a < b ? -1 : 1)))])
}

/** What the merged note must say where the sides do not clash. Returns the list of wrong fields. */
function wrong(c: Case, merged: Note): string[] {
  const { base, local, remote } = c
  if (noStamps(local) === noStamps(base)) return noStamps(merged) === noStamps(remote) ? [] : ['only the remote changed']
  if (noStamps(remote) === noStamps(base)) return noStamps(merged) === noStamps(local) ? [] : ['only the local changed']
  const bad: string[] = []
  const field = (path: string, b: unknown, l: unknown, r: unknown, m: unknown, known: boolean) => {
    const ok = J(l) === J(r) ? [l] : J(l) === J(b) ? [r] : J(r) === J(b) ? [l] : local.updated > remote.updated ? [l] : local.updated < remote.updated ? [r] : [l, r]
    if (!known && ok.some((x) => x === undefined)) { if (m === undefined && (l !== undefined || r !== undefined)) bad.push(path); return }
    if (!ok.some((x) => J(x) === J(m))) bad.push(`${path}: ${J(m)} — wanted ${ok.map(J).join(' or ')}`)
  }
  for (const key of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
    if (['sections', 'tags', 'updated'].includes(key)) continue
    field(key, base[key], local[key], remote[key], merged[key], !/^x\d/.test(key))
  }
  for (const t of new Set([...base.tags, ...local.tags, ...remote.tags])) {
    const stays = base.tags.includes(t) ? local.tags.includes(t) && remote.tags.includes(t) : true
    if (merged.tags.includes(t) !== stays) bad.push(`tag ${t}`)
  }
  const sec = (n: Note, f: string) => (n.sections as Section[]).find((s) => s.file === f)
  const files = (merged.sections as Section[]).map((s) => s.file)
  if (new Set(files).size !== files.length) bad.push('a section twice')
  if (J([...files].sort()) !== J([...c.files].sort())) bad.push(`sections ${J(files)}`)
  for (const f of files) {
    const [b, l, r, m] = [sec(base, f), sec(local, f), sec(remote, f), sec(merged, f) as Section]
    if (!l || !r) { if (J(m) !== J(l ?? r)) bad.push(`section ${f}`); continue }
    for (const key of new Set([...Object.keys(l), ...Object.keys(r)]) as Set<keyof Section>) {
      if (key === 'updated') { if (m.updated !== [l.updated ?? '', r.updated ?? ''].sort()[1]) bad.push(`${f}.updated`); continue }
      field(`${f}.${key}`, b?.[key], l[key], r[key], m[key], key !== 'extra')
    }
  }
  // Order: what one side alone reordered.
  const inBase = (n: Note) => (n.sections as Section[]).map((s) => s.file).filter((f) => sec(base, f))
  const kept = (list: string[]) => list.filter((f) => files.includes(f))
  const moved = (n: Note) => J(inBase(n)) !== J(inBase(base).filter((f) => sec(n, f)))
  const wanted = moved(local) && !moved(remote) ? [local] : moved(remote) && !moved(local) ? [remote] : moved(local) ? [local, remote] : [base]
  const got = J(kept(inBase(merged)))
  if (!wanted.some((n) => J(kept(inBase(n))) === got)) bad.push('order')
  return bad
}

describe('mergeAnchors — properties', () => {
  it(`${CASES} cases: right fields, symmetric, stable, the same bytes in the CLI, nothing reformatted`, () => {
    for (let i = 0; i < CASES; i++) {
      const c = makeCase(SEED + i)
      const where = () => `seed ${SEED + i}\n--- base\n${c.baseText}--- local\n${c.localText}--- remote\n${c.remoteText}`
      const m = mergeAnchors(input(c, c.localText, c.remoteText))
      expect(m.source, where()).not.toBe('whole')
      const merged = load(m.content)
      const bad = wrong(c, merged)
      if (bad.length) expect.fail(`${bad.join('\n')}\n${where()}--- merged\n${m.content}`)

      // The same bytes with the sides swapped (but two ways of writing the very same version: the remote stays).
      const swapped = mergeAnchors(input(c, c.remoteText, c.localText))
      const stamps = (n: Note) => J([n.updated, (n.sections as Section[]).map((s) => [s.file, s.updated])])
      const sameVersion = noStamps(c.local) === noStamps(c.remote) && stamps(c.local) === stamps(c.remote)
      if (!sameVersion && m.content !== swapped.content) {
        expect.fail(`not symmetric: ${where()}--- merged ---${m.content}--- swapped ---${swapped.content}`)
      }
      // Merging again with either side changes nothing.
      for (const [l, r] of [[m.content, c.remoteText], [c.localText, m.content], [m.content, m.content]]) {
        const again = mergeAnchors(input(c, l, r))
        if (again.content !== m.content) expect.fail(`not stable\n${where()}--- merged\n${m.content}--- again (${l === m.content ? 'local' : 'remote'})\n${again.content}`)
      }
      // The CLI writes the same bytes; so does a base kept without its stamps.
      expect(cli.mergeAnchors(input(c, c.localText, c.remoteText)), where()).toEqual(m)
      expect(mergeAnchors(input(c, c.localText, c.remoteText, { baseContent: baseStoreText(ANCHOR, c.baseText) })), where()).toEqual(m)

      // `updated`: the later one, or just after it.
      const late = [c.local.updated, c.remote.updated].sort()[1]
      expect([late, iso(Date.parse(late) + 1)], where()).toContain(merged.updated)
      // A line nobody changed keeps its spelling: every line of the result is in one of the versions, but stamps and lists.
      const lines = new Set([...c.baseText.split('\n'), ...c.localText.split('\n'), ...c.remoteText.split('\n')])
      for (const line of m.content.split('\n')) {
        if (/^updated:|^tags:|^ {2}- |^sections:/.test(line)) continue
        expect(lines.has(line), `${line}\n${where()}`).toBe(true)
      }
      // Without a base, or with one that is not it: the rules of before, also the same on both sides.
      const blind = { baseContent: null, baseHash: 'unknown' }
      expect(cli.mergeAnchors(input(c, c.localText, c.remoteText, blind)), where()).toEqual(mergeAnchors(input(c, c.localText, c.remoteText, blind)))
    }
  }, 600_000)

  it(`${CASES} cases: a refused upload is settled when one of the two only moved its stamps, and only then`, () => {
    for (let i = 0; i < CASES; i++) {
      const c = makeCase(SEED + i)
      const o = { local: c.localText, remote: c.remoteText, baseHash: hashForBase(ANCHOR, c.baseText), baseContent: c.baseText, nowIso: NOW }
      const s = planRefusedAnchorUpload(o)
      expect(cli.planRefusedAnchorUpload(o)).toEqual(s)
      const [b, l, r] = [noStamps(c.base), noStamps(c.local), noStamps(c.remote)]
      const where = `seed ${SEED + i}\n${c.baseText}${c.localText}${c.remoteText}`
      const files = (n: Note) => (n.sections as Section[]).map((x) => x.file)
      const [mine, theirs] = l === b ? [c.remote, c.local] : [c.local, c.remote]
      const dropped = l !== r && files(theirs).some((f) => !files(mine).includes(f))
      expect(s.kind === 'conflict', where).toBe((l !== b && r !== b && l !== r) || dropped)
      if (s.kind === 'conflict') continue
      const result = load(s.content)
      expect(noStamps(result), where).toBe(l === b ? r : l)
      expect(result.updated >= c.local.updated && result.updated >= c.remote.updated, where).toBe(true)
      expect(s.kind === 'done', where).toBe(s.content === c.remoteText)
      expect(s.holds, where).toBe(l === r || r === b)
      // Settled: asking again about the result says there is nothing to do.
      expect(planRefusedAnchorUpload({ ...o, remote: s.content }), where).toMatchObject({ kind: 'done', content: s.content })
    }
  }, 600_000)
})

describe('mergeAnchors — the cases of the audit', () => {
  const base: Note = {
    id: 'abc12345', title: 'Note', tags: [], created: iso(T0), updated: iso(T0), formatVersion: 2,
    sections: ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase(), file: `${id}.md` })),
  }
  const edit = (f: (n: Note & { sections: Section[] }) => void, at: number) => {
    const n = clone(base) as Note & { sections: Section[] }
    f(n)
    n.updated = iso(T0 + at)
    return appText(n)
  }
  const merge = (l: string, r: string, files = ['a', 'b', 'c', 'new', 'newL', 'newR'], o?: Partial<AnchorMergeInput>) => {
    const m = mergeAnchors({
      local: l, remote: r, baseHash: hashForBase(ANCHOR, appText(base)), baseContent: appText(base),
      sectionFilesOnDisk: new Set(files.map((f) => `${f}.md`)), knownSectionFiles: new Set(['a.md', 'b.md', 'c.md']),
      folderKeepsLocalChanges: false, keptLocalSectionFiles: new Set(), nowIso: NOW, ...o,
    })
    return { ...m, note: load(m.content) as Note & { sections: Section[] } }
  }
  const names = (n: { sections: Section[] }) => n.sections.map((s) => s.name)

  it('o3 · each side adds a section: both stay', () => {
    const l = edit((n) => n.sections.push({ id: 'newL', name: 'L', file: 'newL.md' }), 1000)
    const r = edit((n) => n.sections.push({ id: 'newR', name: 'R', file: 'newR.md' }), 2000)
    expect(names(merge(l, r).note)).toEqual(['A', 'B', 'C', 'R', 'L'])
    expect(merge(l, r).content).toBe(merge(r, l).content)
  })
  it('o4 · one side reorders, the other adds: both', () => {
    const l = edit((n) => n.sections.reverse(), 1000)
    const r = edit((n) => n.sections.splice(1, 0, { id: 'new', name: 'N', file: 'new.md' }), 2000)
    expect(names(merge(l, r).note)).toEqual(['C', 'B', 'A', 'N'])
  })
  it('o5 · each side renames another section: both', () => {
    const l = edit((n) => { n.sections[0].name = 'Mine' }, 1000)
    const r = edit((n) => { n.sections[1].name = 'Theirs' }, 2000)
    expect(names(merge(l, r).note)).toEqual(['Mine', 'Theirs', 'C'])
  })
  it('o6 / o7 · a rename here and only content there', () => {
    const l = edit((n) => { n.title = 'Renamed'; n.sections[0].name = 'Mine' }, 1000)
    const r = edit((n) => { n.sections[1].updated = iso(T0 + 2000) }, 2000)
    expect(merge(l, r).note).toMatchObject({ title: 'Renamed', updated: iso(T0 + 2001) })
    expect(names(merge(l, r).note)).toEqual(['Mine', 'B', 'C'])
  })
  it('o8 · a section deleted here stays deleted; edited there, its file is back and it is listed', () => {
    const l = edit((n) => { n.sections.splice(1, 1) }, 1000)
    const r = edit((n) => { n.title = 'Other' }, 2000)
    expect(names(merge(l, r, ['a', 'c']).note)).toEqual(['A', 'C'])
    expect(names(merge(l, r, ['a', 'b', 'c'], { restoredRemoteSectionFiles: new Set(['b.md']) }).note)).toEqual(['A', 'B', 'C'])
  })
  it('H10 · a rename here and a tag there: both', () => {
    const m = merge(edit((n) => { n.title = 'Renamed' }, 1000), edit((n) => { n.tags = ['new'] }, 2000))
    expect(m.note).toMatchObject({ title: 'Renamed', tags: ['new'], updated: iso(T0 + 2001) })
  })
  it('a real clash: the later `updated`, whichever side it is on', () => {
    const early = edit((n) => { n.title = 'Early'; n.group = 'g1' }, 1000)
    const late = edit((n) => { n.title = 'Late'; n.folder = 'f1' }, 2000)
    expect(merge(early, late).note).toMatchObject({ title: 'Late', group: 'g1', folder: 'f1' })
    expect(merge(late, early).content).toBe(merge(early, late).content)
  })
  it('a flag taken off on one side stays off; a field removed there and left alone here is gone', () => {
    const l = edit((n) => { n.title = 'T' }, 1000)
    const r = edit((n) => { n.tags = ['x'] }, 2000)
    const withFlags = (t: string) => t.replace('---\n', '---\nfavorited: true\ngroup: g1\n')
    const b = withFlags(appText(base))
    const m = mergeAnchors({
      local: withFlags(l), remote: r, baseHash: hashForBase(ANCHOR, b), baseContent: b, sectionFilesOnDisk: new Set(['a.md', 'b.md', 'c.md']),
      knownSectionFiles: new Set(), folderKeepsLocalChanges: false, keptLocalSectionFiles: new Set(), nowIso: NOW,
    })
    expect(load(m.content)).toMatchObject({ title: 'T', tags: ['x'] })
    expect(load(m.content)).not.toHaveProperty('favorited')
    expect(load(m.content)).not.toHaveProperty('group')
  })
  it('a key no client of today knows is kept, whole, even if a client that does not know it dropped it', () => {
    const l = edit((n) => { n.title = 'T'; n.pomodoro = { cycles: [1, 2], on: true } }, 1000)
    const r = edit((n) => { n.group = 'g1' }, 2000)
    expect(merge(l, r).note).toMatchObject({ title: 'T', group: 'g1', pomodoro: { cycles: [1, 2], on: true } })
    expect(merge(r, l).content).toBe(merge(l, r).content)
  })
  it('the same note.md written by the CLI and by the app is the same version', () => {
    const asCli = cliText({ ...clone(base), tags: ['dev', 'a,b'], title: 'say "hi"' })
    const asApp = appText({ ...clone(base), tags: ['dev', 'a,b'], title: 'say "hi"', updated: iso(T0 + 5) })
    expect(anchorOnlyStamps(asCli, asApp)).toBe(true)
    // Nothing is rewritten for its spelling alone.
    expect(merge(asApp, asCli, undefined, { folderKeepsLocalChanges: false })).toMatchObject({ content: asCli, source: 'remote' })
  })
  it('an encrypted note renamed here and edited there: both; edited on both: the whole copy', () => {
    const enc = (ct: string, title: string, at: number) => appText({ id: 'abc12345', title, tags: [], created: iso(T0), updated: iso(T0 + at), formatVersion: 2, encryption: { v: 1, ct, iv: 'i' } })
    const b = enc('c0', 'Note', 0)
    const m = (l: string, r: string) => mergeAnchors({
      local: l, remote: r, baseHash: hashForBase(ANCHOR, b), baseContent: b, sectionFilesOnDisk: new Set(), knownSectionFiles: new Set(),
      folderKeepsLocalChanges: true, keptLocalSectionFiles: new Set(), nowIso: NOW,
    })
    expect(load(m(enc('c0', 'Renamed', 1000), enc('c2', 'Note', 2000)).content)).toMatchObject({ title: 'Renamed', encryption: { ct: 'c2' } })
    expect(m(enc('c1', 'Renamed', 1000), enc('c2', 'Note', 2000)).source).toBe('whole')
  })
  it('a section with a name in several lines, and CRLF', () => {
    const l = edit((n) => { n.sections[0].name = 'two\nlines' }, 1000)
    const r = edit((n) => { n.sections[1].name = 'Theirs' }, 2000)
    const m = merge(l.replace(/\n/g, '\r\n'), r)
    expect(names(m.note)).toEqual(['two\nlines', 'Theirs', 'C'])
  })
})

describe('planRefusedAnchorUpload', () => {
  const at = (updated: string, title = 'T') => appText({ id: 'x', title, tags: [], created: iso(T0), updated, formatVersion: 2, sections: [] })
  const plan = (local: string, remote: string, base: string | null = at(iso(T0))) =>
    planRefusedAnchorUpload({ local, remote, baseHash: base === null ? null : hashForBase(ANCHOR, base), baseContent: base, nowIso: NOW })

  it('only stamps on both: the later one, and nothing to send when the remote has it', () => {
    const [early, late] = [at(iso(T0 + 1)), at(iso(T0 + 9))]
    expect(plan(early, late)).toEqual({ kind: 'done', content: late, holds: true })
    expect(plan(late, early)).toEqual({ kind: 'upload', content: late, holds: true })
    expect(plan(late, early, null)).toEqual({ kind: 'upload', content: late, holds: true }) // no base needed
  })
  it('only stamps here, a rename there: nothing (the pull brings it) or the rename with the later stamp', () => {
    expect(plan(at(iso(T0 + 1)), at(iso(T0 + 9), 'R'))).toMatchObject({ kind: 'done', holds: false })
    const up = plan(at(iso(T0 + 9)), at(iso(T0 + 1), 'R'))
    expect(up).toMatchObject({ kind: 'upload', holds: false })
    expect(up.kind === 'upload' && load(up.content)).toMatchObject({ title: 'R', updated: iso(T0 + 10) })
  })
  it('a rename here, only stamps there (a clock ahead): the rename, just after it', () => {
    const up = plan(at(iso(T0 + 1), 'Mine'), at(iso(T0 + 9)))
    expect(up).toMatchObject({ kind: 'upload', holds: true })
    expect(up.kind === 'upload' && load(up.content)).toMatchObject({ title: 'Mine', updated: iso(T0 + 10) })
  })
  it('encrypted here over a plain version there (of a plain base): the encryption goes up, whatever that version changed (also from the CLI); no base, an encrypted one, or encrypted there: a conflict', () => {
    const plain = (updated: string, title = 'T') => appText({ id: 'x', title, tags: [], created: iso(T0), updated, formatVersion: 2, sections: [{ id: 'a', name: 'A', file: 'a.md' }] })
    const encAt = (updated: string, ct = 'c') => appText({ id: 'x', title: 'T', tags: [], created: iso(T0), updated, formatVersion: 2, encryption: { v: 1, ct, iv: 'i' } })
    const enc = encAt(iso(T0 + 5))
    const o = { local: enc, remote: plain(iso(T0 + 9)), baseHash: hashForBase(ANCHOR, plain(iso(T0))), baseContent: plain(iso(T0)), nowIso: NOW }
    expect(planRefusedAnchorUpload(o)).toEqual({ kind: 'upload', content: enc, holds: true })
    expect(cli.planRefusedAnchorUpload(o)).toEqual(planRefusedAnchorUpload(o))
    // A plain field changed there (the title) goes into the encrypted note.md, just after both.
    const renamed = { ...o, remote: plain(iso(T0 + 9), 'Renamed') }
    const up = planRefusedAnchorUpload(renamed)
    expect(up).toMatchObject({ kind: 'upload', holds: true })
    expect(up.kind === 'upload' && load(up.content)).toMatchObject({ title: 'Renamed', updated: iso(T0 + 10), encryption: { ct: 'c' } })
    expect(cli.planRefusedAnchorUpload(renamed)).toEqual(up)
    // A change of its sections there gives way to the encryption (they would be inside it).
    const noSections = appText({ id: 'x', title: 'T', tags: [], created: iso(T0), updated: iso(T0 + 9), formatVersion: 2, sections: [] })
    expect(planRefusedAnchorUpload({ ...o, remote: noSections })).toEqual({ kind: 'upload', content: enc, holds: true })
    expect(planRefusedAnchorUpload({ ...o, baseHash: null, baseContent: null }).kind).toBe('conflict')
    // Decrypted there while this side edited the encrypted note: two contents, a conflict.
    expect(planRefusedAnchorUpload({ ...o, baseHash: hashForBase(ANCHOR, encAt(iso(T0), 'c0')), baseContent: encAt(iso(T0), 'c0') }).kind).toBe('conflict')
    // Encrypted on both sides: a conflict.
    expect(planRefusedAnchorUpload({ ...o, remote: encAt(iso(T0 + 9), 'c2') }).kind).toBe('conflict')
  })
  it('both renamed, or no base to tell: a conflict', () => {
    expect(plan(at(iso(T0 + 1), 'A'), at(iso(T0 + 9), 'B')).kind).toBe('conflict')
    expect(plan(at(iso(T0 + 1), 'A'), at(iso(T0 + 9)), null).kind).toBe('conflict')
    expect(plan('garbage', at(iso(T0))).kind).toBe('conflict')
  })
})

describe('note.md written by hand: never misread, never broken', () => {
  const HEAD = 'id: abc12345\ncreated: "2026-11-20T09:00:00.000Z"\nformatVersion: 2\n'
  const doc = (fm: string, at = 0, sections = '  - id: a\n    name: A\n    file: a.md\n') =>
    `---\n${HEAD}updated: "${iso(T0 + at)}"\nsections:\n${sections}${fm}---\n`
  const both = (base: string, local: string, remote: string, withBase = true) => {
    const m = {
      local, remote, baseHash: hashForBase(ANCHOR, base), baseContent: withBase ? base : null, sectionFilesOnDisk: new Set(['a.md', 'b.md']),
      knownSectionFiles: new Set(['a.md']), folderKeepsLocalChanges: true, keptLocalSectionFiles: new Set<string>(), nowIso: NOW,
    }
    return { app: mergeAnchors(m), cli: cli.mergeAnchors(m) as { content: string; source: string } }
  }
  /** What js-yaml reads of the result (throws on broken YAML), on both sides when the CLI can read it. */
  const merged = (base: string, local: string, remote: string) => {
    const { app, cli: mine } = both(base, local, remote)
    if (mine.source !== 'whole') expect(mine).toEqual(app)
    expect(app.source).not.toBe('whole')
    return load(app.content) as Note & Record<string, unknown>
  }

  for (const [list, read] of [
    ["[it's, dev]", ["it's", 'dev']], ["[dev, o'k]", ['dev', "o'k"]], ["[dev, o'k,]", ['dev', "o'k"]], ['[a"b, c]', ['a"b', 'c']],
    ["['x, y', it's]", ['x, y', "it's"]], ['["a, b" , dev]', ['a, b', 'dev']], ["[rock 'n' roll, dev]", ["rock 'n' roll", 'dev']],
  ] as Array<[string, string[]]>) {
    it(`tags: ${list}`, () => {
      const base = doc(`title: T\ntags: ${list}\n`)
      expect(load(base).tags).toEqual(read)
      expect(merged(base, doc(`title: T\ntags: ${list.replace(/,?\]$/, ', mine]')}\n`, 1000), doc(`title: T\ntags: ${list.replace(/,?\]$/, ', theirs]')}\n`, 2000)).tags)
        .toEqual([...read, 'theirs', 'mine'])
      expect(merged(base, doc(`title: T2\ntags: ${list}\n`, 1000), doc(`title: T\ntags: ${list}\ngroup: g\n`, 2000))).toMatchObject({ title: 'T2', group: 'g', tags: read })
    })
  }

  it('tags that are a text: one value, never lost nor taken for "no tags"', () => {
    const base = doc('title: T\ntags: work\n')
    expect(anchorOnlyStamps(base, doc('title: T\ntags: home\n', 5))).toBe(false)
    expect(merged(base, doc('title: T\ntags: home\n', 1000), doc('title: R\ntags: work\n', 2000))).toMatchObject({ title: 'R', tags: 'home' })
    expect(merged(base, doc('title: L\ntags: work\n', 1000), doc('title: T\ntags: [a]\n', 2000))).toMatchObject({ title: 'L', tags: ['a'] })
    // No base: the remote's text is not replaced by the local list.
    const blind = both(base, doc('title: L\ntags: [a]\n', 1000), doc('title: R\ntags: home\n', 2000), false)
    expect(load(blind.app.content).tags).toBe('home')
    expect(blind.cli).toEqual(blind.app)
  })

  it('anchors and aliases: read through the YAML library (the CLI keeps a whole copy), never left dangling', () => {
    const base = doc('title: &t Plan\nnote: *t\n')
    const local = doc('title: Mine\nnote: x\n', 1000)
    const remote = doc('title: &t Plan\nnote: *t\ngroup: g\n', 2000)
    expect(merged(base, local, remote)).toMatchObject({ title: 'Mine', note: 'x', group: 'g' })
    expect(both(base, local, remote).cli.source).toBe('whole')
    const lists = doc('title: T\nk: {a: &x [1], b: *x}\nm: &m {z: 1}\nnn:\n  <<: *m\n  yy: 2\n')
    const r = merged(lists, doc('title: L\nk: {a: &x [1], b: *x}\nm: &m {z: 1}\nnn:\n  <<: *m\n  yy: 2\n', 1000), doc('title: T\nk: {a: &x [1], b: *x}\nm: &m {z: 1}\nnn:\n  <<: *m\n  yy: 3\n', 2000))
    expect(r).toMatchObject({ title: 'L', k: { a: [1], b: [1] }, nn: { z: 1, yy: 3 } })
    // Not references: text that holds those signs.
    for (const t of ['R&D &c', '"&a *b"', "'*x'", 'a *b* c', '"k: &v"']) {
      const b = doc(`title: ${t}\n`)
      expect(both(b, doc(`title: ${t}\ngroup: g\n`, 1000), doc(`title: ${t}\nfolder: f\n`, 2000)).cli.source).toBe('merged')
    }
    const name = (extra: string) => doc(`title: T\n${extra}`, 1000, '  - id: a\n    name: |-\n      *bold*\n      &x\n    file: a.md\n')
    expect(both(name(''), name('group: g\n'), name('folder: f\n')).cli.source).toBe('merged')
  })

  it('the last date there is: no error', () => {
    const last = '+275760-09-13T00:00:00.000Z'
    const at = (text: string, stamp: string) => text.replace(/^updated: .*$/m, `updated: "${stamp}"`)
    const base = doc('title: T\n')
    for (const [l, r] of [[last, iso(T0 + 1)], [iso(T0 + 1), last], [last, last]]) {
      const m = merged(base, at(doc('title: L\n'), l), at(doc('title: T\ngroup: g\n'), r))
      expect(m).toMatchObject({ title: 'L', group: 'g', updated: last })
      expect(planRefusedAnchorUpload({ local: at(doc('title: L\n'), l), remote: at(base, r), baseHash: hashForBase(ANCHOR, base), baseContent: base, nowIso: NOW }).kind).not.toBe('conflict')
    }
  })

  it('a title or a name that looks like a date stays the text it is, also re-dumped', () => {
    const base = doc('title: 2026-11-20\nk: &x 1\n', 0, '  - id: a\n    name: 2026-11-20 10:00:00\n    file: a.md\n')
    const l = doc('title: 2026-11-20\nk: &x 1\ngroup: g\n', 1000, '  - id: a\n    name: 2026-11-20 10:00:00\n    file: a.md\n')
    const r = doc('title: 2026-11-20\nk: &x 1\nfolder: f\n', 2000, '  - id: a\n    name: 2026-11-20 10:00:00\n    file: a.md\n')
    expect(merged(base, l, r)).toMatchObject({ title: '2026-11-20', group: 'g', folder: 'f', sections: [{ name: '2026-11-20 10:00:00' }] })
    expect(anchorOnlyStamps(doc('title: 2026-11-20\n'), doc('title: "2026-11-20"\n'))).toBe(true)
    expect(anchorOnlyStamps(doc('title: 2026-11-20\n'), doc('title: "2026-11-20T00:00:00.000Z"\n'))).toBe(false)
    expect(anchorOnlyStamps(doc('title: T\nexpiresAt: 2026-11-20T10:00:00Z\n'), doc('title: T\nexpiresAt: "2026-11-20T10:00:00.000Z"\n'))).toBe(true)
  })

  it('block scalars: what js-yaml reads decides what is the same', () => {
    const forms = ['|-\n    a\n    b', '|\n    a\n    b', '|+\n    a\n    b\n', '|+\n    a\n    b\n\n', '|-\n    a\n      b', '|-\n\n    a\n    b', '|-\n    a \n    b', '|-\n    a\n     \n    b', '"a\nb"', '|-\n  a\n  b']
    for (const x of forms) for (const y of forms) {
      const [a, b] = [doc(`title: T\nk: ${x}\nz: 1\n`), doc(`title: T\nk: ${y}\nz: 1\n`)]
      expect(anchorOnlyStamps(a, b), `${JSON.stringify(x)} ${JSON.stringify(y)}`).toBe((load(a) as { k?: unknown }).k === (load(b) as { k?: unknown }).k)
    }
    // Moved to another place of the list, a name keeps its text to the byte.
    const name = '|-\n      a \n       \n        b'
    const sec = (id: string, n: string) => `  - id: ${id}\n    name: ${n}\n    file: ${id}.md\n`
    const base = doc('title: T\n', 0, sec('a', name) + sec('b', 'B'))
    const m = merged(base, doc('title: T\n', 1000, sec('b', 'B') + sec('a', name)), doc('title: T\n', 2000, sec('a', name) + sec('b', 'B2')))
    expect(m.sections?.map((s) => s.name)).toEqual(['B2', load(base).sections?.[0].name])
  })
})
