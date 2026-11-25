// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { imagePasteOf, imagePasteSource } from '../../src/lib/imagePaste'

const DATA = 'data:image/jpeg;base64,AAAA'
const chrome = (body: string) => `<html>\r\n<body>\r\n<!--StartFragment-->${body}<!--EndFragment-->\r\n</body>\r\n</html>`

describe('imagePasteSource', () => {
  it('pastes both for a bitmap whose HTML carries no image', () => {
    expect(imagePasteSource('', '')).toBe('both')
    expect(imagePasteSource('two words', '')).toBe('both')
    expect(imagePasteSource('two words', '<p>two <b>words</b></p>')).toBe('both')
  })

  it('pastes only the file of an image copied from a browser', () => {
    expect(imagePasteSource('', chrome('<img src="https://x.test/a.png" alt="a"/>'))).toBe('file')
    expect(imagePasteSource('https://x.test/a.png', '<meta charset="utf-8"><img src="//x.test/a.png">')).toBe('file')
    expect(imagePasteSource('', '<style>p{color:red}</style><a href="https://x.test"><img src="https://x.test/a.png"></a>')).toBe('file')
  })

  it('pastes only the file when the HTML image is a file of the other app', () => {
    expect(imagePasteSource('', '<p><img src="file:///C:/Temp/clip_image001.png"></p>')).toBe('file')
  })

  it('keeps the HTML of an embedded image, except in a linked note or a code block', () => {
    const html = chrome(`<img src="${DATA}" alt="pic" width="60"/>`)
    expect(imagePasteSource('', html)).toBe('html')
    expect(imagePasteSource('', html, { embed: false })).toBe('file')
  })

  it('pastes the HTML when the image is part of richer content', () => {
    expect(imagePasteSource('Hi', '<p>Hi</p><img src="https://x.test/a.png">')).toBe('html')
    expect(imagePasteSource('', `<img src="${DATA}"><img src="https://x.test/b.png">`)).toBe('html')
    // …unless its images can't be shown outside the app it came from.
    expect(imagePasteSource('Hi', '<p>Hi</p><img src="file:///C:/Temp/a.png">')).toBe('both')
  })

  it('pastes the HTML of a NoteFlow copy and the table of a spreadsheet range', () => {
    expect(imagePasteSource('', '<p data-pm-slice="1 1 []"><img src="https://x.test/a.png"></p>')).toBe('html')
    expect(imagePasteSource('a\tb\n1\t2', '<table><tr><td>a</td><td>b</td></tr></table>')).toBe('html')
  })
})

describe('imagePasteOf', () => {
  const data = (items: { kind: string; type: string }[], html = '') =>
    ({ items, getData: (t: string) => (t === 'text/html' ? html : '') }) as unknown as DataTransfer

  it('is null without an image file', () => {
    expect(imagePasteOf(null)).toBeNull()
    expect(imagePasteOf(data([{ kind: 'string', type: 'text/html' }], '<img src="https://x.test/a.png">'))).toBeNull()
  })

  it('decides when there is one', () => {
    expect(imagePasteOf(data([{ kind: 'file', type: 'image/png' }], '<img src="https://x.test/a.png">'))).toBe('file')
  })
})
