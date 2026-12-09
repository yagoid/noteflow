// electron/importers/oneNote.ts — OneNote "Single File Web Page (*.mht)" exports.
// Two kinds of fixtures: real exports from OneNote (tests/fixtures/onenote, at the
// end), and synthetic MHTML archives for what those don't exercise: windows-1252
// (charset in the header, or only in <meta>), a base64 HTML part, a cid: image,
// the size cap, and a frameset + index + one part per page (other exporters).
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  extractPages,
  parseMhtml,
  decodePartText,
  decodeQuotedPrintable,
  parseDateLine,
  parseTimeLine,
  parseOneNote,
  MAX_IMAGE_BYTES,
  MAX_FILE_BYTES,
} from '../../electron/importers/oneNote'

const BOUNDARY = '----=_NextPart_01DA0000.12345678'
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex')

/** Quoted-printable encoding of `bytes` (76-char lines, soft breaks, CRLF). */
function qp(bytes: Buffer): string {
  const lines: string[] = []
  let line = ''
  const push = (tok: string) => {
    if (line.length + tok.length > 75) { lines.push(line + '='); line = '' }
    line += tok
  }
  for (const b of bytes) {
    if (b === 0x0a) { lines.push(line); line = ''; continue }
    if (b === 0x0d) continue
    push(b === 0x3d || b < 0x20 || b > 0x7e ? `=${b.toString(16).toUpperCase().padStart(2, '0')}` : String.fromCharCode(b))
  }
  lines.push(line)
  return lines.join('\r\n')
}

function b64(bytes: Buffer): string {
  return bytes.toString('base64').replace(/.{76}/g, '$&\r\n')
}

interface Part { headers: Record<string, string>; body: string }

function mht(parts: Part[], extraType = ''): Buffer {
  const out = [
    'From: <Saved by Microsoft OneNote>',
    'Subject: test',
    'MIME-Version: 1.0',
    `Content-Type: multipart/related;\r\n\tboundary="${BOUNDARY}";\r\n\ttype="text/html"${extraType}`,
    '',
    'This document is a Single File Web Page, also known as a Web Archive file.',
    '',
  ]
  for (const p of parts) {
    out.push(`--${BOUNDARY}`)
    for (const [k, v] of Object.entries(p.headers)) out.push(`${k}: ${v}`)
    out.push('', p.body, '')
  }
  out.push(`--${BOUNDARY}--`, '')
  return Buffer.from(out.join('\r\n'), 'latin1')
}

const htmlPart = (loc: string, html: string, charset = 'utf-8'): Part => ({
  headers: {
    'Content-Location': loc,
    'Content-Transfer-Encoding': 'quoted-printable',
    'Content-Type': `text/html; charset="${charset}"`,
  },
  body: qp(Buffer.from(html, 'utf-8')),
})

const imagePart = (loc: string, data: Buffer, type = 'image/png', extra: Record<string, string> = {}): Part => ({
  headers: { 'Content-Location': loc, 'Content-Transfer-Encoding': 'base64', 'Content-Type': type, ...extra },
  body: b64(data),
})

function oneNotePage(title: string, date: string, time: string, content: string): string {
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta http-equiv=Content-Type content="text/html; charset=utf-8">
<meta name=ProgId content=OneNote.File>
<meta name=Generator content="Microsoft OneNote 15">
<title>${title}</title>
</head>
<body lang=es style='font-family:Calibri;font-size:11.0pt'>
<div style='direction:ltr;border-width:100%'>
<div style='direction:ltr;margin-top:0in;margin-left:0in;width:6.5in'>
<div style='direction:ltr;margin-top:0in;margin-left:0in;width:3.2in'>
<p style='margin:0in;font-family:"Calibri Light";font-size:20.0pt'>${title}</p>
</div>
<div style='direction:ltr;margin-top:.0423in;margin-left:0in;width:1.6in'>
<p style='margin:0in;font-size:10.0pt;color:#767676'>${date}</p>
<p style='margin:0in;font-size:10.0pt;color:#767676'>${time}</p>
</div>
<div style='direction:ltr;margin-top:.45in;margin-left:0in;width:6.5in'>
${content}
</div>
</div>
</div>
</body>
</html>`
}

describe('MIME basics', () => {
  it('decodes quoted-printable with soft line breaks', () => {
    expect(decodeQuotedPrintable('caf=C3=A9 =\r\nlatte=3D1').toString('utf-8')).toBe('café latte=1')
  })

  it('splits a multipart/related archive into its leaf parts, nested multiparts flattened', () => {
    const inner = '----inner-boundary'
    const nested: Part = {
      headers: { 'Content-Type': `multipart/alternative; boundary="${inner}"` },
      body: [`--${inner}`, 'Content-Type: text/plain', '', 'plain', `--${inner}`, 'Content-Type: image/gif',
        'Content-Transfer-Encoding: base64', '', 'R0lGODlh', `--${inner}--`].join('\r\n'),
    }
    const parts = parseMhtml(mht([htmlPart('file:///C:/X/Page.htm', '<p>hi</p>'), nested]))
    expect(parts.map((p) => p.type)).toEqual(['text/html', 'text/plain', 'image/gif'])
    expect(decodePartText(parts[0]).trim()).toBe('<p>hi</p>')
    expect(parts[1].data.toString()).toBe('plain')
  })
})

describe('extractPages — single page', () => {
  it('reads an UTF-8 quoted-printable page: title, body, created date, embedded image', () => {
    const page = oneNotePage('Reunión de equipo', 'lunes, 15 de enero de 2024', '10:30',
      `<p style='margin:0in'>Acción: revisar el presupuesto — ✓</p>
<p style='margin:0in'><img width=120 height=80 src="Page_files/image001.png" alt="captura"></p>`)
    const buf = mht([
      htmlPart('file:///C:/0A1B2C3D/Page.htm', page),
      imagePart('file:///C:/0A1B2C3D/Page_files/image001.png', PNG),
    ])
    const pages = extractPages(buf, 'Page')
    expect(pages).toHaveLength(1)
    expect(pages[0].title).toBe('Reunión de equipo')
    expect(pages[0].body).toContain('Acción: revisar el presupuesto — ✓')
    expect(pages[0].body).not.toMatch(/<head|<title/i)
    expect(pages[0].body).toContain(`src="data:image/png;base64,${PNG.toString('base64')}"`)
    expect(pages[0].created).toBe(new Date(2024, 0, 15, 10, 30).toISOString())
  })

  it('with no title, takes the first line, then the file name; omits an unreadable date', () => {
    const buf = mht([htmlPart('file:///C:/X/Page.htm', '<html><body><p>Solo texto</p></body></html>')])
    const [page] = extractPages(buf, 'Mi página')
    expect(page.title).toBe('Solo texto')
    expect(page.created).toBeUndefined()
    const bare = mht([htmlPart('file:///C:/X/Page.htm', '<html><body><p><img src="x.png"></p></body></html>')])
    expect(extractPages(bare, 'Mi página')[0].title).toBe('Mi página')
  })

  it('resolves cid: references and leaves images over the size cap unresolved', () => {
    const big = Buffer.alloc(MAX_IMAGE_BYTES + 1, 1)
    const html = '<html><head><title>T</title></head><body><p><img src="cid:img1@x"><img src="Page_files/big.png"></p></body></html>'
    const buf = mht([
      htmlPart('file:///C:/X/Page.htm', html),
      imagePart('file:///C:/X/Page_files/small.png', PNG, 'image/png', { 'Content-ID': '<img1@x>' }),
      imagePart('file:///C:/X/Page_files/big.png', big),
    ])
    const [page] = extractPages(buf, 'Page')
    expect(page.body).toContain('src="data:image/png;base64,')
    expect(page.body).toContain('src="Page_files/big.png"')
  })

  it('decodes windows-1252 from the part charset (8bit)', () => {
    const html = '<html><head><title>Caf\u00e9</title></head><body><p>Precio: 5 \u20ac</p></body></html>'
    const bytes = Buffer.from(html.replace('\u20ac', '\x80'), 'latin1')
    const buf = mht([{
      headers: { 'Content-Location': 'file:///C:/X/Page.htm', 'Content-Transfer-Encoding': '8bit', 'Content-Type': 'text/html; charset="windows-1252"' },
      body: bytes.toString('latin1'),
    }])
    const [page] = extractPages(buf, 'Page')
    expect(page.title).toBe('Café')
    expect(page.body).toContain('Precio: 5 €')
  })

  it('decodes windows-1252 from <meta charset> when the header has none', () => {
    const html = '<html><head><meta http-equiv=Content-Type content="text/html; charset=windows-1252"><title>Ni\u00f1o</title></head><body><p>a\u00f1o</p></body></html>'
    const buf = mht([{
      headers: { 'Content-Location': 'file:///C:/X/Page.htm', 'Content-Transfer-Encoding': 'quoted-printable', 'Content-Type': 'text/html' },
      body: qp(Buffer.from(html, 'latin1')),
    }])
    const [page] = extractPages(buf, 'Page')
    expect(page.title).toBe('Niño')
    expect(page.body).toContain('año')
  })

  it('reads a base64-encoded HTML part', () => {
    const html = oneNotePage('Base64 page', 'Monday, January 1, 2024', '9:05 PM', '<p>Contenido en base64 ✓</p>')
    const buf = mht([{
      headers: { 'Content-Location': 'file:///C:/X/Page.htm', 'Content-Transfer-Encoding': 'base64', 'Content-Type': 'text/html; charset="utf-8"' },
      body: b64(Buffer.from(html, 'utf-8')),
    }])
    const [page] = extractPages(buf, 'Page')
    expect(page.title).toBe('Base64 page')
    expect(page.body).toContain('Contenido en base64 ✓')
    expect(page.created).toBe(new Date(2024, 0, 1, 21, 5).toISOString())
  })
})

describe('extractPages — section (several pages)', () => {
  function sectionMht(): Buffer {
    const frameset = `<html><head><title>Ideas</title></head>
<frameset cols="200,*"><frame src="Ideas_files/toc.htm" name=toc><frame src="Ideas_files/page2.htm" name=main></frameset></html>`
    const toc = `<html><head><title>Ideas</title></head><body>
<p>Ideas</p>
<p><a href="page2.htm" target=main>Segunda página</a></p>
<p><a href="page1.htm" target=main>Primera página</a></p>
</body></html>`
    return mht([
      htmlPart('file:///C:/S/Ideas.htm', frameset),
      htmlPart('file:///C:/S/Ideas_files/toc.htm', toc),
      htmlPart('file:///C:/S/Ideas_files/page1.htm', oneNotePage('Primera página', '2 de febrero de 2024', '8:00', '<p>Uno</p>')),
      htmlPart('file:///C:/S/Ideas_files/page2.htm', oneNotePage('', '3 de febrero de 2024', '9:00', '<p>Dos</p>')),
      imagePart('file:///C:/S/Ideas_files/filelist.xml', Buffer.from('<xml/>'), 'text/xml'),
    ])
  }

  it('skips the frameset and the index; one page per HTML part, in the index order', () => {
    const pages = extractPages(sectionMht(), 'Ideas')
    expect(pages.map((p) => p.body.includes('<p>Dos</p>') ? 'dos' : p.body.includes('<p>Uno</p>') ? 'uno' : '?')).toEqual(['dos', 'uno'])
    expect(pages[1].title).toBe('Primera página')
    // A page with an empty <title> takes its title from the index link.
    expect(pages[0].title).toBe('Segunda página')
    expect(pages[1].created).toBe(new Date(2024, 1, 2, 8, 0).toISOString())
  })
})

describe('dates', () => {
  it('parses long dates in several languages and ISO; rejects the rest', () => {
    expect(parseDateLine('lunes, 15 de enero de 2024')).toEqual([2024, 0, 15])
    expect(parseDateLine('Monday, January 1, 2024')).toEqual([2024, 0, 1])
    expect(parseDateLine('Montag, 1. März 2024')).toEqual([2024, 2, 1])
    expect(parseDateLine('mardi 5 mars 2024')).toEqual([2024, 2, 5])
    expect(parseDateLine('2024-03-05')).toEqual([2024, 2, 5])
    expect(parseDateLine('Budget 2024')).toBeNull()
    expect(parseDateLine('03/05/2024')).toBeNull()   // ambiguous day/month order
  })

  it('parses 12 h and 24 h times', () => {
    expect(parseTimeLine('10:30')).toEqual([10, 30])
    expect(parseTimeLine('9:05 PM')).toEqual([21, 5])
    expect(parseTimeLine('12:15 a. m.')).toEqual([0, 15])
    expect(parseTimeLine('25:00')).toBeNull()
  })
})

describe('parseOneNote — files and folders', () => {
  let tmp: string
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-onenote-')) })
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }) })

  const single = () => mht([htmlPart('file:///C:/X/Page.htm', oneNotePage('Suelta', '1 de enero de 2024', '10:00', '<p>x</p>'))])
  const section = () => mht([
    htmlPart('file:///C:/S/Sec.htm', '<html><frameset><frame src="Sec_files/toc.htm"></frameset></html>'),
    htmlPart('file:///C:/S/Sec_files/toc.htm', '<html><body><a href="a.htm">A</a> <a href="b.htm">B</a></body></html>'),
    htmlPart('file:///C:/S/Sec_files/a.htm', oneNotePage('A', '', '', '<p>a</p>')),
    htmlPart('file:///C:/S/Sec_files/b.htm', oneNotePage('B', '', '', '<p>b</p>')),
  ])

  it('maps subfolders to relPath and adds a multi-page file name as the last segment', () => {
    fs.mkdirSync(path.join(tmp, 'Trabajo'))
    fs.writeFileSync(path.join(tmp, 'Suelta.mht'), single())
    fs.writeFileSync(path.join(tmp, 'Trabajo', 'Sec.mhtml'), section())
    fs.writeFileSync(path.join(tmp, 'Trabajo', 'notas.txt'), 'ignored')
    fs.writeFileSync(path.join(tmp, 'roto.mht'), 'not a mime archive')
    const notes = parseOneNote([tmp])
    const byTitle = Object.fromEntries(notes.map((n) => [n.title, n]))
    expect(Object.keys(byTitle).sort()).toEqual(['A', 'B', 'Suelta'])
    expect(byTitle.Suelta.relPath).toEqual([])
    expect(byTitle.A.relPath).toEqual(['Trabajo', 'Sec'])
    expect(byTitle.B.format).toBe('html')
  })

  it('takes several files directly (no folder segments)', () => {
    const a = path.join(tmp, 'Suelta.mht')
    const b = path.join(tmp, 'Sec.mht')
    fs.writeFileSync(a, single())
    fs.writeFileSync(b, section())
    const notes = parseOneNote([a, b])
    expect(notes.map((n) => [n.title, n.relPath])).toEqual([['Suelta', []], ['A', ['Sec']], ['B', ['Sec']]])
  })

  it('skips a file over the size cap without reading it', () => {
    const big = path.join(tmp, 'Grande.mht')
    fs.writeFileSync(big, single())
    fs.truncateSync(big, MAX_FILE_BYTES + 1)
    fs.writeFileSync(path.join(tmp, 'Suelta.mht'), single())
    expect(parseOneNote([tmp]).map((n) => n.title)).toEqual(['Suelta'])
  })
})

// The parsing runs synchronously in the main process on a file the user picked: no
// scan may turn quadratic on unclosed tags (a lazy match crossing the next opening
// tag, or [^>]* running to the end of the file, took 8–17 s on ~300 KB).
describe('linear time on malformed HTML', () => {
  const N = 100_000
  const bare = (body: string) => Buffer.from(`Content-Type: text/html; charset="utf-8"\r\n\r\n<html><body>${body}</body></html>`, 'utf-8')
  const timed = (fn: () => unknown) => {
    const t0 = performance.now()
    fn()
    return performance.now() - t0
  }

  it.each([
    ['<p>', '<p>a'],
    ['<li>', '<li>a'],
    ['<a', '<a '],
    ['<a href>', '<a href="x">'],
    ['<div', '<div '],
    ['<title', '<title>'],
    ['<!--', '<!-- '],
    ['<', '< '],
    ['href="', 'href="x '],
  ])('%s × 100k unclosed', (_, unit) => {
    expect(timed(() => extractPages(bare(unit.repeat(N)), 'x'))).toBeLessThan(1000)
  })

  it('the index (navigation) part of a several-HTML-part archive with 100k unclosed links', () => {
    const buf = mht([
      htmlPart('file:///C:/S/toc.htm', `<html><body>${'<a href="page.htm">'.repeat(N)}</body></html>`),
      htmlPart('file:///C:/S/page.htm', '<html><body><p>Página</p></body></html>'),
    ])
    expect(timed(() => extractPages(buf, 'x'))).toBeLessThan(1000)
  })
})

// Real exports from OneNote (Microsoft 365, Windows, Spanish UI), made for these
// tests: no personal data. tests/fixtures/onenote/.gitattributes keeps their bytes.
describe('real OneNote exports (tests/fixtures/onenote)', () => {
  const FIXTURES = path.join(__dirname, '..', 'fixtures', 'onenote')
  const read = (name: string) => fs.readFileSync(path.join(FIXTURES, name))

  it('a page export: title from the page (no <title>), date/time, To Do icons marked, image embedded, footer dropped', () => {
    const pages = extractPages(read('pagina.mht'), 'pagina')
    expect(pages).toHaveLength(1)
    const [p] = pages
    expect(p.title).toBe('Página completa ñ áé €')
    expect(p.created).toBe(new Date(2026, 11, 9, 22, 23).toISOString())
    expect(p.body).toContain('data-onenote-todo="unchecked"')
    expect(p.body).toContain('data-onenote-todo="checked"')
    // Other tag icons (Important, Question) and the 79×39 picture are embedded as images.
    expect(p.body.match(/src="data:image\/png;base64,/g)?.length).toBe(3)
    expect(p.body).not.toContain('Creado con OneNote')
  })

  it('a section export: one HTML part holding every page → one page each, untitled page titled by its first line', () => {
    const pages = extractPages(read('seccion-a.mht'), 'seccion-a')
    expect(pages.map((p) => p.title)).toEqual(['Página completa ñ áé €', 'Segunda página', 'Subpágina', 'Página sin título.', 'Página vacía'])
    expect(pages[1].body).toMatch(/Contenido de la\s+segunda página/)
    expect(pages[1].body).not.toContain('Encabezado')
    expect(pages.every((p) => !p.body.includes('Creado con OneNote'))).toBe(true)
  })

  it('a section without images is a bare text/html entity, not multipart', () => {
    const pages = extractPages(read('seccion-b.mht'), 'seccion-b')
    expect(pages).toHaveLength(1)
    expect(pages[0].title).toBe('Única de B')
    expect(pages[0].body).toMatch(/Una sola página en\s+B\./)
  })

  it('a folder of them: a multi-page file becomes a relPath segment, single-page files do not', () => {
    const notes = parseOneNote([FIXTURES])
    expect(notes.map((n) => [n.title, n.relPath.join('/')])).toEqual([
      ['Página completa ñ áé €', ''],
      ['Página completa ñ áé €', 'seccion-a'],
      ['Segunda página', 'seccion-a'],
      ['Subpágina', 'seccion-a'],
      ['Página sin título.', 'seccion-a'],
      ['Página vacía', 'seccion-a'],
      ['Única de B', ''],
    ])
  })
})
