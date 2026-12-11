import { describe, it, expect } from 'vitest'
import {
  RELATION_SCHEME,
  buildRelationUrl,
  parseRelationUrl,
  extractSectionRelations,
  isRelationCard,
  RELATION_CARD_VIEW,
  RELATION_LINK_RE,
} from '../../src/lib/sectionRelations'

describe('buildRelationUrl / parseRelationUrl', () => {
  it('round-trips a (noteId, sectionId) pair', () => {
    const url = buildRelationUrl('note123', 'secABC')
    expect(url).toBe('noteflow://note123/secABC')
    expect(parseRelationUrl(url)).toEqual({ noteId: 'note123', sectionId: 'secABC' })
  })

  it('uses the RELATION_SCHEME constant as prefix', () => {
    expect(buildRelationUrl('n', 's').startsWith(RELATION_SCHEME)).toBe(true)
  })

  it('rejects URLs without the scheme', () => {
    expect(parseRelationUrl('https://note/sec')).toBeNull()
    expect(parseRelationUrl('note/sec')).toBeNull()
    expect(parseRelationUrl('')).toBeNull()
  })

  it('rejects URLs with no section part (no slash)', () => {
    expect(parseRelationUrl('noteflow://noteOnly')).toBeNull()
  })

  it('rejects URLs with an empty noteId (leading slash)', () => {
    expect(parseRelationUrl('noteflow:///secABC')).toBeNull()
  })

  it('rejects URLs with an empty sectionId (trailing slash)', () => {
    expect(parseRelationUrl('noteflow://noteId/')).toBeNull()
  })

  it('keeps everything after the first slash as the sectionId', () => {
    expect(parseRelationUrl('noteflow://note/sec/with/slashes')).toEqual({
      noteId: 'note',
      sectionId: 'sec/with/slashes',
    })
  })
})

describe('extractSectionRelations', () => {
  it('returns [] for content with no relation links', () => {
    expect(extractSectionRelations('just some text [a link](https://x.com)')).toEqual([])
    expect(extractSectionRelations('')).toEqual([])
  })

  it('extracts multiple distinct relations', () => {
    const content = [
      'See [First](noteflow://n1/s1) and also',
      '[Second](noteflow://n2/s2) for details.',
    ].join('\n')
    expect(extractSectionRelations(content)).toEqual([
      { targetNoteId: 'n1', targetSectionId: 's1' },
      { targetNoteId: 'n2', targetSectionId: 's2' },
    ])
  })

  it('dedupes by (noteId, sectionId)', () => {
    const content =
      '[A](noteflow://n1/s1) then [A again](noteflow://n1/s1) then [B](noteflow://n1/s2)'
    expect(extractSectionRelations(content)).toEqual([
      { targetNoteId: 'n1', targetSectionId: 's1' },
      { targetNoteId: 'n1', targetSectionId: 's2' },
    ])
  })

  it('is stable across repeated calls (global regex lastIndex reset)', () => {
    const content = '[A](noteflow://n1/s1) [B](noteflow://n2/s2)'
    const first = extractSectionRelations(content)
    const second = extractSectionRelations(content)
    expect(first).toEqual(second)
    expect(second).toHaveLength(2)
  })
})

describe('relation links with a title (the card look)', () => {
  const groups = (md: string) => {
    RELATION_LINK_RE.lastIndex = 0
    const m = RELATION_LINK_RE.exec(md)
    return m && { label: m[1], noteId: m[2], sectionId: m[3], title: m[4] }
  }

  it('reads the title apart from the section id', () => {
    expect(groups('[Plan](noteflow://n1/s1 "card")')).toEqual({ label: 'Plan', noteId: 'n1', sectionId: 's1', title: 'card' })
    expect(groups('[Plan](noteflow://n1/s1)')).toEqual({ label: 'Plan', noteId: 'n1', sectionId: 's1', title: undefined })
  })

  it('keeps any other title, and a title with a closing paren', () => {
    expect(groups('[Plan](noteflow://n1/s1 "big (old)")')?.title).toBe('big (old)')
    expect(groups('[Plan](noteflow://n1/s1 "x")')?.sectionId).toBe('s1')
  })

  it('extracts the same relation with and without a title', () => {
    expect(extractSectionRelations('[A](noteflow://n1/s1 "card") and [B](noteflow://n2/s2)')).toEqual([
      { targetNoteId: 'n1', targetSectionId: 's1' },
      { targetNoteId: 'n2', targetSectionId: 's2' },
    ])
    // Inline and card links to one section are one relation.
    expect(extractSectionRelations('[A](noteflow://n1/s1) [A](noteflow://n1/s1 "card")')).toEqual([
      { targetNoteId: 'n1', targetSectionId: 's1' },
    ])
  })

  it('only "card" is the card look', () => {
    expect(isRelationCard(RELATION_CARD_VIEW)).toBe(true)
    expect(isRelationCard('')).toBe(false)
    expect(isRelationCard('Card')).toBe(false)
    expect(isRelationCard(undefined)).toBe(false)
  })
})
