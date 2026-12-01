import { describe, it, expect } from 'vitest'
import {
  OUTBOX_LIMIT,
  createContentSync,
  decideExternalContent,
  lastHandedOff,
  mapOffsetThroughChange,
  needsSave,
  recordSave,
  resolveExternalContent,
} from '../../src/lib/externalContentSync'

describe('decideExternalContent', () => {
  const input = { current: 'shown', pending: false }
  /** A sync with these saves in flight (the store confirmed something else before). */
  const withOutbox = (...outbox: string[]) => ({ base: 'confirmed', outbox, expected: [...outbox] })

  it('recognises an echo of our own saves (exact, newlines normalized), the oldest match first', () => {
    expect(decideExternalContent({ ...input, incoming: 'a', sync: withOutbox('a', 'ab') })).toEqual({ kind: 'echo', index: 0 })
    // Re-read from disk by a full reload: BOM stripped, CRLF → LF — still our echo.
    expect(decideExternalContent({ ...input, incoming: 'a\nb', sync: withOutbox(`${String.fromCharCode(0xfeff)}a\r\nb`) })).toEqual({ kind: 'echo', index: 0 })
    // Whitespace is content: an indented version is not our echo.
    expect(decideExternalContent({ ...input, incoming: '  a', sync: withOutbox('a') }).kind).toBe('merge')
    expect(decideExternalContent({ ...input, incoming: 'ab', sync: withOutbox('a', 'ab') })).toEqual({ kind: 'echo', index: 1 })
    expect(decideExternalContent({ ...input, incoming: 'a', sync: withOutbox('a', 'b', 'a') })).toEqual({ kind: 'echo', index: 0 })
  })
  it('a save merged on its way with what reached the editor: that is its echo', () => {
    const sync = { base: 'x', outbox: ['a'], expected: ['a + x'] }
    expect(decideExternalContent({ ...input, incoming: 'a + x', sync })).toEqual({ kind: 'echo', index: 0 })
  })
  it('echo wins over a pending edit: an older save coming back is never applied', () => {
    expect(decideExternalContent({ ...input, current: 'abc', incoming: 'a', sync: withOutbox('a'), pending: true }).kind).toBe('echo')
  })
  it('is same when the editor already shows it (string or equivalent document), or was made on it', () => {
    expect(decideExternalContent({ ...input, incoming: 'shown', sync: withOutbox() })).toEqual({ kind: 'same' })
    expect(decideExternalContent({ ...input, incoming: ' shown\n', sync: withOutbox() }).kind).toBe('apply')
    expect(decideExternalContent({ ...input, incoming: 'other', sync: withOutbox(), isEquivalent: () => true }).kind).toBe('same')
    expect(decideExternalContent({ ...input, incoming: 'confirmed', sync: withOutbox(), pending: true }).kind).toBe('same')
  })
  it('applies genuine external content when nothing local is in flight — even if focused', () => {
    expect(decideExternalContent({ ...input, incoming: 'remote', sync: withOutbox() }).kind).toBe('apply')
    expect(decideExternalContent({ ...input, incoming: 'remote', sync: withOutbox(), isEquivalent: () => false }).kind).toBe('apply')
  })
  it('merges when a local edit is pending or a save is still in flight', () => {
    expect(decideExternalContent({ ...input, incoming: 'remote', sync: withOutbox(), pending: true }).kind).toBe('merge')
    expect(decideExternalContent({ ...input, incoming: 'remote', sync: withOutbox('mine') }).kind).toBe('merge')
  })
})

describe('recordSave: what goes with a write', () => {
  it('the versions the content was made on: the confirmed one and the saves in flight', () => {
    const sync = createContentSync('s0')
    expect(recordSave(sync, 's1', 's0').history).toEqual(['s0'])
    expect(recordSave(sync, 's2', 's0').history).toEqual(['s0', 's1'])
  })
  it('landed: what comes next was written on top of that save — its echo is no longer awaited', () => {
    const sync = createContentSync('foo')
    const save = recordSave(sync, 'foo b', 'foo')
    save.onLanded()
    expect(sync).toEqual({ base: 'foo b', outbox: [], expected: [] })
    // Never seen as such: the store already holds it with somebody else's words on it.
    expect(resolveExternalContent(sync, { incoming: 'foo b EXT', current: 'foo b', pending: false })).toEqual({ kind: 'apply' })
    // The echo, when it is seen, changes nothing.
    const other = createContentSync('foo')
    recordSave(other, 'foo b', 'foo').onLanded()
    expect(resolveExternalContent(other, { incoming: 'foo b', current: 'foo bar', pending: true })).toEqual({ kind: 'same' })
  })
  it('landed twice (the same save asked for again) is harmless', () => {
    const sync = createContentSync('a')
    const save = recordSave(sync, 'b', 'a')
    save.onLanded()
    recordSave(sync, 'c', 'b')
    save.onLanded()
    expect(sync).toEqual({ base: 'b', outbox: ['c'], expected: ['c'] })
  })
})

describe('recordSave / needsSave / lastHandedOff', () => {
  it('skips contents the store already holds when nothing is in flight (no echo will come back)', () => {
    const sync = createContentSync('x')
    expect(needsSave(sync, 'x', 'x')).toBe(false)
    expect(needsSave(sync, 'x\r\n', 'x\n')).toBe(false)
    recordSave(sync, 'x', 'x')
    expect(sync.outbox).toEqual([])
    expect(needsSave(sync, 'y', 'x')).toBe(true)
    recordSave(sync, 'y', 'x')
    expect(sync.outbox).toEqual(['y'])
  })
  it('a whitespace-only edit is a change (section files are written verbatim)', () => {
    const sync = createContentSync('foo')
    expect(needsSave(sync, '    foo', 'foo')).toBe(true) // indent the first line
    expect(needsSave(sync, '\nfoo', 'foo')).toBe(true) // leading blank line
    expect(needsSave(sync, 'foo\n', 'foo')).toBe(true) // trailing newline
    recordSave(sync, '    foo', 'foo')
    expect(sync.outbox).toEqual(['    foo'])
    expect(resolveExternalContent(sync, { incoming: '    foo', current: '    foo', pending: false })).toEqual({ kind: 'echo' })
  })
  it('compares with the last content handed off, not the store, while saves are in flight', () => {
    // Sticky repro: "a" written, "ab" in flight (store still "a"), then Backspace → "a".
    const sync = createContentSync('a')
    recordSave(sync, 'ab', 'a')
    expect(lastHandedOff(sync, 'a')).toBe('ab')
    expect(needsSave(sync, 'a', 'a')).toBe(true) // must be written: "ab" will land first
    recordSave(sync, 'a', 'a')
    expect(sync.outbox).toEqual(['ab', 'a'])
    expect(needsSave(sync, 'a', 'a')).toBe(false) // the same again: nothing new
    // Both echoes are recognised; the editor ends on "a" like the store.
    expect(resolveExternalContent(sync, { incoming: 'ab', current: 'a', pending: false })).toEqual({ kind: 'echo' })
    expect(resolveExternalContent(sync, { incoming: 'a', current: 'a', pending: false })).toEqual({ kind: 'echo' })
    expect(sync.outbox).toEqual([])
  })
  it('recognises every late echo of a long burst of saves (no eviction → no duplicating merge)', () => {
    const sync = createContentSync('')
    const saves = Array.from({ length: 15 }, (_, i) => 'x'.repeat(i + 1))
    for (const saved of saves) recordSave(sync, saved, '')
    for (const echo of saves) {
      expect(resolveExternalContent(sync, { incoming: echo, current: saves.at(-1)!, pending: false }).kind).toBe('echo')
    }
    expect(sync.outbox).toEqual([])
  })
  it('only forgets entries beyond a bound far above what debounced saves can queue', () => {
    expect(OUTBOX_LIMIT).toBeGreaterThanOrEqual(100)
    const sync = createContentSync('')
    for (let i = 0; i < OUTBOX_LIMIT + 5; i++) recordSave(sync, `v${i}`, '')
    expect(sync.outbox).toHaveLength(OUTBOX_LIMIT)
    expect(sync.outbox[0]).toBe('v5')
  })
})

describe('resolveExternalContent', () => {
  it('echo drops that entry and every older one, and rebases', () => {
    const sync = createContentSync('s0')
    for (const saved of ['s1', 's2', 's3']) recordSave(sync, saved, 's0')
    expect(resolveExternalContent(sync, { incoming: 's2', current: 's3+', pending: true })).toEqual({ kind: 'echo' })
    expect(sync.outbox).toEqual(['s3'])
    expect(sync.base).toBe('s2')
  })
  it('apply rebases on the external content and leaves the outbox empty', () => {
    const sync = createContentSync('s0')
    expect(resolveExternalContent(sync, { incoming: 'r', current: 's0', pending: false })).toEqual({ kind: 'apply' })
    expect(sync.base).toBe('r')
    expect(sync.outbox).toEqual([])
  })
  it('merges a pending local edit with the external content against the old base', () => {
    const sync = createContentSync('one\ntwo\nthree')
    const result = resolveExternalContent(sync, {
      incoming: 'one\ntwo\nthree\nfour',
      current: 'ONE\ntwo\nthree',
      pending: true,
    })
    expect(result).toEqual({ kind: 'merge', merged: 'ONE\ntwo\nthree\nfour', conflict: false })
    expect(sync.base).toBe('one\ntwo\nthree\nfour')
  })
  it('merge keeps the outbox: a late echo of an in-flight save is still ignored', () => {
    const sync = createContentSync('a\nb')
    recordSave(sync, 'A\nb', 'a\nb')
    const merged = resolveExternalContent(sync, { incoming: 'a\nB', current: 'A\nb', pending: false })
    expect(merged).toEqual({ kind: 'merge', merged: 'A\nB', conflict: false })
    expect(sync.outbox).toEqual(['A\nb'])
    expect(sync.expected).toEqual(['A\nB']) // what the store will make of it
    expect(resolveExternalContent(sync, { incoming: 'A\nb', current: 'A\nB', pending: true })).toEqual({ kind: 'echo' })
  })
  it('normalizes base and incoming (not the editor text) before merging', () => {
    const sync = createContentSync('* a\n* b')
    const result = resolveExternalContent(sync, {
      incoming: '* a\n* b\n* c',
      current: '- a\n- B',
      pending: true,
      normalize: (md) => md.replace(/^\* /gm, '- '),
    })
    expect(result).toEqual({ kind: 'merge', merged: '- a\n- B\n- c', conflict: false })
  })
  it('a save of ours handed back already combined with a remote change: merged against that save, no repeated line', () => {
    // An encrypted note's refused write rebased on a pulled version (lib/encryptedSession):
    // the store returns S1 + the remote line, which is no echo of S1.
    const S0 = 'l1\nab\nl3\nl4\nl5'
    const S1 = 'l1\nabc\nl3\nl4\nl5'
    const sync = createContentSync(S0)
    recordSave(sync, S1, S0)
    const result = resolveExternalContent(sync, {
      incoming: 'l1\nabc\nl3\nl4\nREMOTE',
      current: 'l1\nabcd\nl3\nl4\nl5', // typed since, still pending
      pending: true,
    })
    expect(result).toEqual({ kind: 'merge', merged: 'l1\nabcd\nl3\nl4\nREMOTE', conflict: false })
    expect(sync.outbox).toEqual([])
  })
  it('only the saves the incoming content holds leave the outbox; newer ones still echo', () => {
    const sync = createContentSync('a\nb\nc\nd\ne')
    recordSave(sync, 'A\nb\nc\nd\ne', 'a\nb\nc\nd\ne')
    recordSave(sync, 'A\nb\nC\nd\ne', 'a\nb\nc\nd\ne')
    const result = resolveExternalContent(sync, { incoming: 'A\nb\nc\nd\nE', current: 'A\nb\nC\nd\ne', pending: false })
    expect(result).toEqual({ kind: 'merge', merged: 'A\nb\nC\nd\nE', conflict: false })
    expect(sync.outbox).toEqual(['A\nb\nC\nd\ne'])
    expect(resolveExternalContent(sync, { incoming: 'A\nb\nC\nd\ne', current: 'A\nb\nC\nd\nE', pending: true })).toEqual({ kind: 'echo' })
  })
  it('a genuinely external change keeps the old base and every save in the outbox', () => {
    // A save equal to the base (typed away and back) says nothing about the incoming content.
    const sync = createContentSync('x\ny\nz')
    recordSave(sync, 'x!\ny\nz', 'x\ny\nz')
    recordSave(sync, 'x\ny\nz', 'x\ny\nz')
    const result = resolveExternalContent(sync, { incoming: 'x\ny\nz!', current: 'x\ny\nz', pending: false })
    expect(result).toEqual({ kind: 'merge', merged: 'x\ny\nz!', conflict: false })
    expect(sync.outbox).toEqual(['x!\ny\nz', 'x\ny\nz'])
  })
  it('a save in flight and two external contents on the same words: one block, and the save\'s echo is known', () => {
    const sync = createContentSync('foo')
    recordSave(sync, 'foo mine', 'foo')
    const first = resolveExternalContent(sync, { incoming: 'foo theirs', current: 'foo mine!', pending: true })
    if (first.kind !== 'merge') throw new Error(first.kind)
    expect(first.conflict).toBe(true)
    // The store merged the save in flight with it: no second block out of the two.
    const landed = sync.expected[0]
    expect(landed).toBe(first.merged.replace('foo mine!', 'foo mine'))
    expect(resolveExternalContent(sync, { incoming: landed, current: first.merged, pending: true })).toEqual({ kind: 'echo' })
    const second = resolveExternalContent(sync, { incoming: landed.replace('foo theirs', 'foo theirs 2'), current: first.merged.replace('mine!', 'mine!!'), pending: true })
    if (second.kind !== 'merge') throw new Error(second.kind)
    expect(second.merged).toBe(first.merged.replace('mine!', 'mine!!').replace('foo theirs', 'foo theirs 2'))
  })
  it('the B1 race: a remote edit arriving while typing survives the next save', () => {
    // Device B's edit lands while A has a pending keystroke: it is merged, not skipped.
    const sync = createContentSync('hello')
    const result = resolveExternalContent(sync, { incoming: 'hello\nfrom B', current: 'hello!', pending: true })
    expect(result).toEqual({ kind: 'merge', merged: 'hello!\nfrom B', conflict: false })
  })
})

describe('mapOffsetThroughChange', () => {
  it('a block put around the caret\'s line: the caret stays in the line', () => {
    const before = 'intro\nfoo mine\nend'
    const after = 'intro\n\n> label\n\nfoo theirs\n\n> label\n\nfoo mine\n\n> end\n\nend'
    const caret = before.indexOf('mine') + 2
    expect(mapOffsetThroughChange(before, after, caret)).toBe(after.indexOf('mine') + 2)
    expect(mapOffsetThroughChange(before, after, before.length)).toBe(after.length)
  })
  it('two changes far apart: the text between them keeps its caret', () => {
    const before = 'one\ntwo\nthree\nfour\nfive'
    const after = 'ONE!\nnew\ntwo\nthree\nfour\nfive and more'
    expect(mapOffsetThroughChange(before, after, before.indexOf('three') + 3)).toBe(after.indexOf('three') + 3)
  })
  it('the caret\'s own line changed: its place in the line is kept', () => {
    const before = '- [ ] alpha\n- [ ] beta one\n- [ ] gamma'
    const after = '- [x] alpha\n- [x] beta one EXT\n- [ ] gamma'
    expect(mapOffsetThroughChange(before, after, before.indexOf('beta') + 4)).toBe(after.indexOf('beta') + 4)
  })
  it('the caret\'s line is gone: where it was', () => {
    expect(mapOffsetThroughChange('a\nXYZ\nb', 'a\nb', 4)).toBe(2)
    expect(mapOffsetThroughChange('a\nXYZ', 'a', 4)).toBe(1)
  })
  it('keeps offsets before the change, shifts those after, clamps those inside to its start', () => {
    const before = 'hello world'
    const after = 'hello big world'
    expect(mapOffsetThroughChange(before, after, 3)).toBe(3)
    expect(mapOffsetThroughChange(before, after, 9)).toBe(13)
    expect(mapOffsetThroughChange('abcdef', 'abXYef', 3)).toBe(2)
  })
  it('clamps to the new text', () => {
    expect(mapOffsetThroughChange('abcdef', 'ab', 6)).toBe(2)
    expect(mapOffsetThroughChange('', 'abc', 0)).toBe(0)
  })
})
