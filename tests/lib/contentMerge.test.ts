// @vitest-environment happy-dom
// The renderer's merge of a section (src/lib/contentMerge): the sync engines' one
// (electron/sectionMerge.ts) where the line merge of the renderer used to leave two lines
// with one 🤖 id and no mark. The real editors run on it in
// tests/components/editorExternalContent.test.ts.
import { describe, it, expect, afterEach, beforeAll } from 'vitest'
import { holdsSave, mergeContent, mergeInEditorForm, newestHeld, rebaseContent, setSectionNormalizer } from '../../src/lib/contentMerge'
import { createContentSync, resolveExternalContent } from '../../src/lib/externalContentSync'
import { rebaseSections } from '../../src/lib/encryptedSession'
import { useLanguageStore } from '../../src/stores/languageStore'
import { en } from '../../src/i18n/en'
import { es } from '../../src/i18n/es'
import { mergeSectionText } from '../../electron/sectionMerge'
import { getMessages as mainMessages } from '../../electron/i18n'
import { load, save } from '../helpers/editorPipeline'

const text = (...lines: string[]) => lines.join('\n')
const ids = (s: string) => [...s.matchAll(/🤖([a-z0-9]{5}):/gu)].map((m) => m[1])
const marks = (s: string) => s.split('\n').filter((l) => /^>\s*⚠/u.test(l)).length
const L = en.editor.conflictMarkers
// The halves in the engine's own order (the same on every device).
const block = (mine: string, theirs: string) => text(`> ${L.local}`, '', mine, '', `> ${L.remote}`, '', theirs, '', `> ${L.end}`)

afterEach(() => useLanguageStore.setState({ lang: 'en', dict: en }))

describe('the same task on both sides (user here, agent there)', () => {
  // The audit's matrix: every list of 2–7 tasks × the task the agent moved to review.
  const ops = {
    tick: (ls: string[], i: number) => { ls[i] = ls[i].replace('- [ ]', '- [x]') },
    'tick and move to the end': (ls: string[], i: number) => { const [l] = ls.splice(i, 1); ls.push(l.replace('- [ ]', '- [x]')) },
    'edit the text': (ls: string[], i: number) => { ls[i] = ls[i].replace('task', 'edited task') },
  }
  for (const [name, op] of Object.entries(ops)) {
    it(`${name}: one line, both changes, no marks (27/27) — merge, refused save and editor`, () => {
      let cases = 0
      for (let n = 2; n <= 7; n++) {
        for (let i = 0; i < n; i++) {
          const line = (k: number, state: string) => `- [ ] task number ${k} 🤖a000${k}:${state}`
          const base = Array.from({ length: n }, (_, k) => line(k, 'queued'))
          const theirs = base.map((l, k) => (k === i ? line(k, 'review') : l))
          const ours = [...base]
          op(ours, i)
          const expected = ours.map((l) => l.replace(`🤖a000${i}:queued`, `🤖a000${i}:review`)).join('\n')
          const [b, o, t] = [base, ours, theirs].map((ls) => ls.join('\n'))
          expect(mergeContent(b, o, t)).toEqual({ text: expected, conflict: false })
          const sec = (content: string) => [{ id: 's', name: 'S', content }]
          expect(rebaseSections(sec(b), sec(o), sec(t))[0].content).toBe(expected)
          expect(resolveExternalContent(createContentSync(b), { incoming: t, current: o, pending: true }))
            .toEqual({ kind: 'merge', merged: expected, conflict: false })
          cases++
        }
      }
      expect(cases).toBe(27)
    })
  }

  it('a task next to the one the agent changed', () => {
    const base = text('- [ ] alpha', '- [ ] beta 🤖k3f9a:queued', '- [ ] gamma')
    const m = mergeContent(base, text('- [ ] beta 🤖k3f9a:queued', '- [ ] gamma', '- [x] alpha'), base.replace('queued', 'running'))
    expect(m).toEqual({ text: text('- [ ] beta 🤖k3f9a:running', '- [ ] gamma', '- [x] alpha'), conflict: false })
  })

  // Not closed by electron/sectionMerge.ts (not this module's to fix): a task half a word long
  // when the CLI marks it and the user finishes the word. Two lines, none lost, no mark.
  it.fails('known limit of the engine: the word being typed when the marker lands', () => {
    const m = mergeContent('- [ ] Repro', '- [ ] Reproducir', '- [ ] Repro 🤖k3f9a:queued')
    expect(m).toEqual({ text: '- [ ] Reproducir 🤖k3f9a:queued', conflict: false })
  })
})

describe('one text written differently on both sides', () => {
  it('stays in the note as one ⚠️ block with both versions, never as two bare lines', () => {
    const m = mergeContent('intro\n\nfoo\n\nend', 'intro\n\nfoo mine\n\nend', 'intro\n\nfoo theirs\n\nend')
    expect(m.conflict).toBe(true)
    expect(m.text).toBe(text('intro', '', block('foo mine', 'foo theirs'), '', 'end'))
  })

  it('a task: one block, its 🤖 id once', () => {
    const base = text('- [ ] a', '- [ ] foo 🤖k3f9a:queued', '- [ ] z')
    const m = mergeContent(base, base.replace('foo', 'foo mine'), base.replace('foo', 'foo theirs'))
    expect(m.conflict).toBe(true)
    expect(marks(m.text)).toBe(3)
    expect(ids(m.text)).toEqual(['k3f9a'])
  })

  it('typing on in one of the versions while the other changes again: the same block, not a second one', () => {
    let current = mergeContent('foo', 'foo m', 'foo theirs').text
    for (const [was, now, typed] of [['foo theirs', 'foo theirs 2', 'foo mi'], ['foo theirs 2', 'foo theirs 3', 'foo min'], ['foo theirs 3', 'foo theirs 4', 'foo mine']]) {
      current = mergeContent(was, current.replace(/foo m\w*/, typed), now).text
      expect(marks(current)).toBe(3)
    }
    expect(current).toBe(block('foo mine', 'foo theirs 4'))
  })
})

describe('the marker labels', () => {
  it.each([['en', en], ['es', es]] as const)('%s: device neutral, and recognised as main\'s by the engine', (lang, dict) => {
    useLanguageStore.setState({ lang, dict })
    const labels = dict.editor.conflictMarkers
    const main = mainMessages(lang).sync.conflictMarkers
    expect(labels.end).toBe(main.end) // what closes a block, for every client
    for (const label of [labels.local, labels.remote]) expect(label).toMatch(/^⚠️ .+:$/u)
    // Same sign and opening words as main's.
    expect(labels.local.slice(0, 12)).toBe(main.local.slice(0, 12))
    const m = mergeContent('foo', 'foo mine', 'foo theirs')
    expect(m.text).toContain(`> ${labels.local}`)
    // Opaque to a later merge made elsewhere, with main's labels: kept whole, not nested.
    const later = mergeSectionText(`${m.text}\n\nend`, `${m.text}\n\nend here`, `${m.text}\n\nend there`, { local: 'L:', remote: 'R:', end: main.end })
    expect(later.conflicts).toBe(1)
    expect(later.content.startsWith(m.text)).toBe(true)
  })
})

describe('mergeContent', () => {
  it('one side unchanged, or both the same', () => {
    expect(mergeContent('a\nb', 'a\nb', 'a\nB')).toEqual({ text: 'a\nB', conflict: false })
    expect(mergeContent('a\nb', 'A\nb', 'a\nb')).toEqual({ text: 'A\nb', conflict: false })
    expect(mergeContent('a', 'a\nx', 'a\nx')).toEqual({ text: 'a\nx', conflict: false })
  })
  it('changes to different lines, adjacent ones too', () => {
    expect(mergeContent('1\n2\n3\n4\n5', '1\nTWO\n3\n4\n5', '1\n2\n3\nFOUR\n5')).toEqual({ text: '1\nTWO\n3\nFOUR\n5', conflict: false })
    expect(mergeContent('a\nb', 'x\na\nb', 'a\nb\ny')).toEqual({ text: 'x\na\nb\ny', conflict: false })
  })
  it('one side already holds what the other added: once', () => {
    expect(mergeContent('a', 'a\n\ntyped', 'a\n\ntyped\n- cli')).toEqual({ text: 'a\n\ntyped\n- cli', conflict: false })
    // Typed right under the CLI's line (its own text, for the block merge).
    expect(mergeContent('a', 'a\n- cli\ntyped', 'a\n- cli')).toEqual({ text: 'a\n- cli\ntyped', conflict: false })
    expect(mergeContent('a', 'a\n- cli', 'a\n- cli\ntyped')).toEqual({ text: 'a\n- cli\ntyped', conflict: false })
  })
  it('empty base', () => {
    expect(mergeContent('', 'local', '')).toEqual({ text: 'local', conflict: false })
    expect(mergeContent('', '', 'remote')).toEqual({ text: 'remote', conflict: false })
  })
})

describe('rebaseContent: a queued save meeting the store', () => {
  it('finds one of the versions it was made on: goes as it is', () => {
    expect(rebaseContent(['s0', 's1'], 's2', 's1').text).toBe('s2')
    // The save before it failed: the store is still at the last confirmed one.
    expect(rebaseContent(['s0', 's1'], 's2', 's0').text).toBe('s2')
  })
  it('finds an earlier save, the next one (a deletion) not landed yet: goes as it is, what it deleted stays deleted', () => {
    const history = ['a', 'a\n\nx\n\ny', 'a\n\nx']
    expect(rebaseContent(history, 'a\n\nx\n\nz', 'a\n\nx\n\ny').text).toBe('a\n\nx\n\nz')
  })
  it('finds somebody else\'s text: merged in, from the last confirmed version', () => {
    expect(rebaseContent(['a\n\nb'], 'a typed\n\nb', 'a\n\nb\n\ncli').text).toBe('a typed\n\nb\n\ncli')
  })
  it('a save that never reached the store takes nothing away from the next one', () => {
    // s1 (one line more) failed; the store got the CLI's line meanwhile.
    expect(rebaseContent(['a\n\nz', 'a\n\nfirst\n\nz'], 'a\n\nfirst\n\nsecond\n\nz', 'a\n\nz\n\ncli').text).toBe('a\n\nfirst\n\nsecond\n\nz\n\ncli')
  })
  it('finds an earlier save with somebody else\'s change on it: merged from that save', () => {
    const m = rebaseContent(['foo', 'foo b'], 'foo b\n\nmore', 'foo b EXT')
    expect(m).toEqual({ text: 'foo b EXT\n\nmore', conflict: false })
  })
  it('newestHeld / holdsSave', () => {
    expect(holdsSave('a', 'a\n\nb', 'a\n\nb\n\nc')).toBe(true)
    expect(holdsSave('a', 'a\n\nb', 'a\n\nc')).toBe(false)
    expect(newestHeld('a', ['a\n\nb', 'a\n\nb\n\nc'], 'a\n\nb\n\nx')).toBe(0)
    expect(newestHeld('a', ['a'], 'a\n\nx')).toBe(-1) // a save equal to the base says nothing
  })
})

describe('the rich editor\'s own Markdown makes no differences (mergeInEditorForm)', () => {
  const rt = (md: string) => save(load(md))
  beforeAll(() => setSectionNormalizer(rt))
  const sources: Record<string, [string, string]> = {
    'star bullets': ['* alpha one\n* beta two', 'beta two'],
    'continuation line of an item': ['- [ ] alpha one\n  more text\n- [ ] beta two', 'more text'],
    'lazy quote': ['> one\n> two\nlast', 'last'],
    'nested by four': ['- [ ] parent\n    - [ ] child one\n    - [ ] child two', 'child one'],
    'other emphasis marks': ['__bold__ words\n\nrest', 'words'],
    'unpadded table': ['|a|b|\n|-|-|\n|one|two|\n\nafter', 'one'],
    'headings without blank lines': ['# T\nbody here\n## U\n- [ ] alpha', 'body here'],
    'numbers all 1': ['1. alpha\n1. beta\n1. gamma', 'beta'],
    'trailing newline': ['- [ ] alpha\n- [ ] beta\n', 'beta'],
  }
  for (const [name, [base, at]] of Object.entries(sources)) {
    it(`${name}: the user typed elsewhere, somebody else changed a line the editor writes its own way`, () => {
      const ours = `${rt(base)}\n\ntyped here`
      const theirs = base.replace(at, `${at} EXT`)
      const m = mergeInEditorForm(base, ours, theirs)
      expect(m).toEqual({ text: `${rt(theirs)}\n\ntyped here`, conflict: false })
      const sec = (content: string, isRawMode?: boolean) => [{ id: 's', name: 'S', content, ...(isRawMode ? { isRawMode } : {}) }]
      expect(rebaseSections(sec(base), sec(ours), sec(theirs))[0].content).toBe(m.text)
    })
  }
  it('an edit made on the stored text (a discarded marker, text mode) keeps the stored form', () => {
    const base = '* alpha 🤖aaaaa:done\n* beta'
    expect(mergeInEditorForm(base, '* alpha\n* beta', `${base}\n* gamma`).text).toBe('* alpha\n* beta\n* gamma')
    const sec = (content: string) => [{ id: 's', name: 'S', content, isRawMode: true }]
    expect(rebaseSections(sec('* a\n* b'), sec('* a\n* b\n\n- c'), sec('* a EXT\n* b'))[0].content).toBe('* a EXT\n* b\n\n- c')
  })
  it('a ⚠️ block goes through the editor unchanged', () => {
    for (const [b, l, r] of [
      ['intro\n\nfoo\n\nend', 'intro\n\nfoo mine\n\nend', 'intro\n\nfoo theirs\n\nend'],
      ['- [ ] a\n- [ ] foo\n- [ ] z', '- [ ] a\n- [ ] foo mine\n- [ ] z', '- [ ] a\n- [ ] foo theirs\n- [ ] z'],
      ['- [ ] a\n  - [ ] foo\n- [ ] z', '- [ ] a\n  - [ ] foo mine\n- [ ] z', '- [ ] a\n  - [ ] foo theirs\n- [ ] z'],
    ]) {
      const m = mergeContent(b, l, r)
      expect(m.conflict).toBe(true)
      expect(marks(rt(m.text))).toBe(3)
      expect(rt(rt(m.text))).toBe(rt(m.text))
      // …and is still the same block for a merge: nothing new on either side.
      expect(mergeContent(m.text, rt(m.text), m.text)).toEqual({ text: rt(m.text), conflict: false })
    }
  })
})

describe('cost', () => {
  it('3,000 lines, an edit and an agent\'s change: a fraction of a keystroke\'s debounce', () => {
    const base = Array.from({ length: 3000 }, (_, i) => (i % 7 === 0 ? `- [ ] task number ${i} 🤖${String(i).padStart(5, '0')}:queued` : `- [ ] task number ${i}`))
    const ours = [...base]
    ours[1501] += ' typed'
    const theirs = base.map((l, i) => (i === 2100 ? l.replace('queued', 'review') : l))
    const [b, o, t] = [base, ours, theirs].map((ls) => ls.join('\n'))
    mergeContent(b, o, t)
    const t0 = performance.now()
    const m = mergeContent(b, o, t)
    const ms = performance.now() - t0
    expect(m.conflict).toBe(false)
    expect(ms).toBeLessThan(400) // ~40 ms alone; the bound only catches a blow-up on a busy machine
  })
})
