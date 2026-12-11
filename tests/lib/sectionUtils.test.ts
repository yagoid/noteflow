import { describe, it, expect } from 'vitest'
import { duplicateSectionInList, moveSectionInList, moveSectionToEnd, patchSectionInList, restoreSectionInList, sectionsForTemplate, sectionsFromTemplate, stampSectionEdits } from '../../src/lib/sectionUtils'
import type { NoteSection } from '../../src/types'

const NOW = '2026-10-11T12:00:00.000Z'

const base = (): NoteSection[] => [
  { id: 'a', name: 'Alpha', content: 'one' },
  { id: 'b', name: 'Beta', content: '# two', isRawMode: true, aiHidden: true },
  { id: 'c', name: 'Gamma', content: 'three' },
]

describe('duplicateSectionInList', () => {
  it('inserts the copy right after the original', () => {
    const result = duplicateSectionInList(base(), 'a', { id: 'new', name: 'Alpha (copy)', created: NOW })
    expect(result?.sections.map((s) => s.id)).toEqual(['a', 'new', 'b', 'c'])
  })

  it('appends when duplicating the last section', () => {
    const result = duplicateSectionInList(base(), 'c', { id: 'new', name: 'Gamma (copy)', created: NOW })
    expect(result?.sections.map((s) => s.id)).toEqual(['a', 'b', 'c', 'new'])
  })

  it('keeps content, isRawMode and aiHidden; takes the new id, name and created (also as its updated)', () => {
    const result = duplicateSectionInList(base(), 'b', { id: 'new', name: 'Beta (copy)', created: NOW })
    expect(result?.section).toEqual({
      id: 'new', name: 'Beta (copy)', content: '# two', isRawMode: true, aiHidden: true, created: NOW, updated: NOW,
    })
    expect(result?.sections[2]).toBe(result?.section)
  })

  it('takes the given content instead of the original one (restored version)', () => {
    const result = duplicateSectionInList(base(), 'b', { id: 'new', name: 'Beta (v)', created: NOW, content: 'old text' })
    expect(result?.section).toEqual({
      id: 'new', name: 'Beta (v)', content: 'old text', isRawMode: true, aiHidden: true, created: NOW, updated: NOW,
    })
    expect(result?.sections[1].content).toBe('# two')
  })

  it('does not mutate the input', () => {
    const sections = base()
    const snapshot = JSON.parse(JSON.stringify(sections))
    const result = duplicateSectionInList(sections, 'b', { id: 'new', name: 'Beta (copy)', created: NOW })
    expect(sections).toEqual(snapshot)
    expect(result?.sections).not.toBe(sections)
    expect(result?.sections[1]).toBe(sections[1])
  })

  it('returns null for an unknown section', () => {
    expect(duplicateSectionInList(base(), 'zzz', { id: 'new', name: 'x', created: NOW })).toBeNull()
  })

  it('stamps the copy with its own creation time, not the original one', () => {
    const sections: NoteSection[] = [{ id: 'a', name: 'Alpha', content: 'one', created: '2020-01-01T00:00:00.000Z' }]
    const result = duplicateSectionInList(sections, 'a', { id: 'new', name: 'Alpha (copy)', created: NOW })
    expect(result?.section.created).toBe(NOW)
    expect(result?.sections[0].created).toBe('2020-01-01T00:00:00.000Z')
  })

  it('does not carry the original last-edit stamp over to the copy', () => {
    const sections: NoteSection[] = [{ id: 'a', name: 'Alpha', content: 'one', updated: '2020-01-02T00:00:00.000Z' }]
    const result = duplicateSectionInList(sections, 'a', { id: 'new', name: 'Alpha (copy)', created: NOW })
    expect(result?.section.updated).toBe(NOW)
    expect(result?.sections[0].updated).toBe('2020-01-02T00:00:00.000Z')
  })
})

describe('stampSectionEdits', () => {
  const OLD = '2026-01-01T00:00:00.000Z'
  const before = (): NoteSection[] => [
    { id: 'a', name: 'Alpha', content: 'one', updated: OLD },
    { id: 'b', name: 'Beta', content: 'two' },
  ]

  it('stamps a section whose content changed, and only that one', () => {
    const next = stampSectionEdits(before(), [{ ...before()[0] }, { ...before()[1], content: 'two!' }], NOW)
    expect(next.map((s) => s.updated)).toEqual([OLD, NOW])
  })

  it('stamps a rename', () => {
    const next = stampSectionEdits(before(), [{ ...before()[0], name: 'A' }, before()[1]], NOW)
    expect(next[0].updated).toBe(NOW)
    expect(next[1]).not.toHaveProperty('updated')
  })

  it('leaves text mode, AI visibility, order and identical re-saves alone (same array back)', () => {
    const [a, b] = before()
    for (const next of [
      [{ ...a, isRawMode: true }, b],
      [{ ...a, aiHidden: true }, b],
      [b, a],
      [{ ...a }, { ...b }],
    ]) {
      expect(stampSectionEdits(before(), next, NOW)).toBe(next)
    }
  })

  it('keeps the previous stamp when the written section dropped it', () => {
    const [a, b] = before()
    const { updated: _dropped, ...bare } = a
    expect(stampSectionEdits(before(), [bare, b], NOW)[0].updated).toBe(OLD)
  })

  it('a new section takes its own created; without one (an undeleted old section) it stays unstamped', () => {
    const next = stampSectionEdits(before(), [...before(), { id: 'c', name: 'New', content: '', created: NOW }, { id: 'd', name: 'Old', content: 'x' }], 'LATER')
    expect(next[2].updated).toBe(NOW)
    expect(next[3]).not.toHaveProperty('updated')
    // An undeleted section brings its own stamp back.
    const restored = stampSectionEdits(before(), [...before(), { id: 'e', name: 'E', content: 'x', created: OLD, updated: NOW }], 'LATER')
    expect(restored[2].updated).toBe(NOW)
  })
})

describe('patchSectionInList', () => {
  it('patches only the target section and keeps the others by reference', () => {
    const sections = base()
    const next = patchSectionInList(sections, 'b', { content: 'edited' })
    expect(next?.map((s) => s.content)).toEqual(['one', 'edited', 'three'])
    expect(next?.[0]).toBe(sections[0])
    expect(next?.[1]).toMatchObject({ id: 'b', name: 'Beta', isRawMode: true, aiHidden: true })
    expect(sections[1].content).toBe('# two')
  })

  it('merges onto the latest list: two editors of different sections both survive', () => {
    // Pane A edits "a", pane B edits "c"; each write is applied to the result of the
    // previous one (what the store's per-note queue guarantees).
    const afterA = patchSectionInList(base(), 'a', { content: 'A edit' })!
    const afterB = patchSectionInList(afterA, 'c', { content: 'B edit' })!
    expect(afterB.map((s) => s.content)).toEqual(['A edit', '# two', 'B edit'])
  })

  it('returns null for a deleted section (never resurrects it) or a no-op patch', () => {
    expect(patchSectionInList(base(), 'zzz', { content: 'x' })).toBeNull()
    expect(patchSectionInList(base(), 'a', { content: 'one' })).toBeNull()
  })
})

describe('moveSectionInList', () => {
  it('moves the dragged section to the target position', () => {
    expect(moveSectionInList(base(), 'a', 'c')?.map((s) => s.id)).toEqual(['b', 'c', 'a'])
    expect(moveSectionInList(base(), 'c', 'a')?.map((s) => s.id)).toEqual(['c', 'a', 'b'])
  })

  it('returns null when an id is missing or both are the same', () => {
    expect(moveSectionInList(base(), 'a', 'a')).toBeNull()
    expect(moveSectionInList(base(), 'x', 'a')).toBeNull()
    expect(moveSectionInList(base(), 'a', 'x')).toBeNull()
  })
})

describe('moveSectionToEnd', () => {
  it('moves the dragged section to the end of the list', () => {
    expect(moveSectionToEnd(base(), 'a')?.map((s) => s.id)).toEqual(['b', 'c', 'a'])
    expect(moveSectionToEnd(base(), 'b')?.map((s) => s.id)).toEqual(['a', 'c', 'b'])
  })

  it('returns null when the section is missing or already last', () => {
    expect(moveSectionToEnd(base(), 'c')).toBeNull()
    expect(moveSectionToEnd(base(), 'x')).toBeNull()
  })
})

describe('restoreSectionInList', () => {
  it('re-inserts the deleted section at its index into the CURRENT list', () => {
    const removed = base()[1]
    // Meanwhile another editor changed section "c".
    const current = [{ id: 'a', name: 'Alpha', content: 'one' }, { id: 'c', name: 'Gamma', content: 'changed' }]
    const next = restoreSectionInList(current, removed, 1)
    expect(next?.map((s) => s.id)).toEqual(['a', 'b', 'c'])
    expect(next?.[2].content).toBe('changed')
  })

  it('clamps the index and is a no-op when the section is already back', () => {
    const removed = base()[1]
    expect(restoreSectionInList([], removed, 5)?.map((s) => s.id)).toEqual(['b'])
    expect(restoreSectionInList(base(), removed, 1)).toBeNull()
  })
})

describe('duplicateSectionInList — agent tasks stay with the original', () => {
  const sections = (): NoteSection[] => [
    { id: 'a', name: 'Tasks', content: '- [ ] Fix X 📅2026-12-01 🤖k3f9a:running\n  - child\n- [ ] Other' },
  ]

  it('the copy loses the 🤖 markers of its task lines (a task id is unique); the original keeps them', () => {
    const list = sections()
    const result = duplicateSectionInList(list, 'a', { id: 'new', name: 'Tasks (copy)', created: NOW })
    expect(result?.section.content).toBe('- [ ] Fix X 📅2026-12-01\n  - child\n- [ ] Other')
    expect(result?.sections[0].content).toBe(sections()[0].content)
    expect(list[0].content).toBe(sections()[0].content)
  })

  it('also when the copy takes another content (an old version restored as a new section)', () => {
    const result = duplicateSectionInList(sections(), 'a', { id: 'new', name: 'Old', created: NOW, content: '- [x] Fix X 🤖k3f9a:done' })
    expect(result?.section.content).toBe('- [x] Fix X')
  })
})

describe('templates — agent tasks stay with the source note', () => {
  const marked = '- [ ] Fix X 📅2026-12-01 🤖k3f9a:review\n  - child\n- [ ] Other 🤖b7c2d:done'
  const clean = '- [ ] Fix X 📅2026-12-01\n  - child\n- [ ] Other'

  it('sectionsForTemplate drops the 🤖 markers and the section dates, keeping the rest', () => {
    const source: NoteSection[] = [{ id: 'a', name: 'Tasks', content: marked, isRawMode: true, created: NOW, updated: NOW }]
    expect(sectionsForTemplate(source)).toEqual([{ id: 'a', name: 'Tasks', content: clean, isRawMode: true }])
    expect(source[0].content).toBe(marked)
  })

  it('sectionsFromTemplate gives fresh ids and drops markers an older template still carries', () => {
    let n = 0
    const result = sectionsFromTemplate([{ id: 'a', name: 'Tasks', content: marked }, { id: 'b', name: 'Notes', content: 'plain' }], () => `id${++n}`)
    expect(result).toEqual([{ id: 'id1', name: 'Tasks', content: clean }, { id: 'id2', name: 'Notes', content: 'plain' }])
  })
})
