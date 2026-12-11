import { describe, it, expect } from 'vitest'
import { blockKindOf, lineTone, placeLineCard, CARD_EDGE } from '../../src/lib/lineTag'

describe('blockKindOf', () => {
  it('is plain text with no heading, code, list or quote around', () => {
    expect(blockKindOf([{ type: 'paragraph' }, { type: 'doc' }])).toBe('paragraph')
    expect(blockKindOf([{ type: 'paragraph' }, { type: 'tableCell' }, { type: 'tableRow' }, { type: 'table' }])).toBe('paragraph')
    expect(blockKindOf([])).toBe('paragraph')
  })

  it('names the heading level', () => {
    expect(blockKindOf([{ type: 'heading', level: 1 }])).toBe('h1')
    expect(blockKindOf([{ type: 'heading', level: 2 }])).toBe('h2')
    expect(blockKindOf([{ type: 'heading', level: 3 }])).toBe('h3')
  })

  it('takes the closest list or quote', () => {
    const inTask = [{ type: 'paragraph' }, { type: 'taskItem' }, { type: 'taskList' }]
    expect(blockKindOf(inTask)).toBe('task')
    expect(blockKindOf([{ type: 'paragraph' }, { type: 'listItem' }, { type: 'bulletList' }, ...inTask.slice(1)])).toBe('bullet')
    expect(blockKindOf([{ type: 'paragraph' }, { type: 'listItem' }, { type: 'orderedList' }, { type: 'blockquote' }])).toBe('ordered')
    expect(blockKindOf([{ type: 'paragraph' }, { type: 'blockquote' }])).toBe('quote')
  })

  it('lets a heading or a code block inside a list win', () => {
    expect(blockKindOf([{ type: 'heading', level: 2 }, { type: 'listItem' }, { type: 'bulletList' }])).toBe('h2')
    expect(blockKindOf([{ type: 'codeBlock' }, { type: 'listItem' }, { type: 'bulletList' }])).toBe('code')
  })
})

describe('lineTone', () => {
  it('groups headings, lists (tasks and quotes too), code and text', () => {
    expect(lineTone('h3')).toBe('heading')
    expect(lineTone('task')).toBe('list')
    expect(lineTone('quote')).toBe('list')
    expect(lineTone('code')).toBe('code')
    expect(lineTone('paragraph')).toBe('text')
  })
})

describe('placeLineCard', () => {
  const base = { tagLeft: 16, tagWidth: 24, tagHeight: 19, cardWidth: 380, cardHeight: 260, areaWidth: 900, areaHeight: 600 }

  it('opens under the tag when it fits', () => {
    expect(placeLineCard({ ...base, tagTop: 100 })).toEqual({ top: 124, left: 16 })
  })

  it('opens above the tag when it does not fit below', () => {
    expect(placeLineCard({ ...base, tagTop: 400 })).toEqual({ top: 400 - 260 - CARD_EDGE, left: 16 })
  })

  it('opens beside the tag when it fits neither below nor above', () => {
    const { top, left } = placeLineCard({ ...base, tagTop: 150, areaHeight: 320 })
    expect(left).toBe(16 + 24 + CARD_EDGE)
    expect(top).toBeGreaterThanOrEqual(CARD_EDGE)
    expect(top + 260).toBeLessThanOrEqual(320 - CARD_EDGE)
  })

  it('stays inside the area horizontally', () => {
    expect(placeLineCard({ ...base, tagTop: 100, tagLeft: 700 }).left).toBe(900 - 380 - CARD_EDGE)
    expect(placeLineCard({ ...base, tagTop: 100, tagLeft: 0 }).left).toBe(CARD_EDGE)
  })
})
