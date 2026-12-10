// The pictures of an agent's report (cli/noteflow.js embedAgentReportFiles):
// `task finish` embeds the LOCAL files a report points at — an image as a
// data: URI, an Excalidraw / Mermaid file as a NoteFlow drawing block — and the
// app must read what it writes (src/lib/drawing/drawingBlock.ts,
// src/lib/markdownHtml.ts). See `.agents/context/agent-tasks/format.md` § "Imágenes y dibujos en el informe".
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseDrawingMarkdown, drawingText } from '../../src/lib/drawing/drawingBlock'
import { htmlFromMarkdown } from '../../src/lib/markdownHtml'

const require = createRequire(import.meta.url)
const cli = require('../../cli/noteflow.js')
type Embedded = { report: string; images: number; drawings: number } | { error: string }
const embed = cli.embedAgentReportFiles as (report: string, baseDir: string) => Embedded
const forTerminal = cli.agentReportForTerminal as (report: string) => string
const MAX = cli.AGENT_REPORT_FILES_MAX as number

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('rest of a png')])
const SCENE = {
  type: 'excalidraw',
  version: 2,
  source: 'https://excalidraw.com',
  elements: [
    { id: 'r1', type: 'rectangle', x: 0, y: 0, width: 120, height: 60, angle: 0, seed: 1, boundElements: [{ id: 't1', type: 'text' }] },
    { id: 't1', type: 'text', x: 10, y: 20, width: 40, height: 20, containerId: 'r1', text: 'Idea', originalText: 'Idea', fontSize: 20, fontFamily: 5 },
    { id: 'gone', type: 'ellipse', x: 0, y: 0, width: 1, height: 1, isDeleted: true },
  ],
  appState: { viewBackgroundColor: '#ffffff', zoom: { value: 2 }, gridSize: 20 },
  files: { unused: { id: 'unused', mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' } },
}

let dir: string
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nf-report-files-')) })
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

const ok = (report: string) => {
  const r = embed(report, dir)
  if ('error' in r) throw new Error(r.error)
  return r
}

describe('a report\'s local pictures, embedded by task finish', () => {
  it('an image: the same markdown image with the file as a data: URI (its type from its bytes), the alt kept', () => {
    fs.mkdirSync(path.join(dir, 'shots'))
    fs.writeFileSync(path.join(dir, 'shots', 'after.png'), PNG)
    fs.writeFileSync(path.join(dir, 'my shot.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]))
    const r = ok('## Done\n\nThe bar now: ![the new bar](shots/after.png){width=320} and ![](<my shot.jpg>).')
    expect(r).toMatchObject({ images: 2, drawings: 0 })
    expect(r.report).toContain(`![the new bar](data:image/png;base64,${PNG.toString('base64')}){width=320}`)
    expect(r.report).toContain('![](data:image/jpeg;base64,')
    // What the app makes of it: an <img> with the data URI.
    expect(htmlFromMarkdown(r.report)).toContain(`src="data:image/png;base64,${PNG.toString('base64')}"`)
  })

  it('an absolute path and a file: URL are local too; a URL, a data: URI and an anchor are left as they are', () => {
    const file = path.join(dir, 'a.png')
    fs.writeFileSync(file, PNG)
    const r = ok(`![a](${file}) ![b](file:///${file.replace(/\\/g, '/').replace(/^\//, '')})\n![c](https://example.com/x.png) ![d](data:image/png;base64,AAAA) ![e](#top)`)
    expect(r.images).toBe(2)
    expect(r.report).toContain('![c](https://example.com/x.png) ![d](data:image/png;base64,AAAA) ![e](#top)')
  })

  it('nothing inside code: a fence, a code span', () => {
    fs.writeFileSync(path.join(dir, 'a.png'), PNG)
    const text = 'Write `![x](a.png)` to show one:\n\n```md\n![x](a.png)\n```\n\n~~~\n![x](a.png)\n~~~'
    const r = ok(text)
    expect(r).toEqual({ report: text, images: 0, drawings: 0 })
  })

  it('a missing file, or one that is not the image its name says: an error, and nothing written', () => {
    expect(embed('![x](nope.png)', dir)).toMatchObject({ error: expect.stringContaining('Cannot read nope.png') })
    fs.writeFileSync(path.join(dir, 'fake.png'), 'not a png')
    expect(embed('![x](fake.png)', dir)).toMatchObject({ error: 'fake.png is not a PNG image' })
    // An extension that is not a picture is not ours: left as it is.
    expect(ok('![x](notes.txt)').report).toBe('![x](notes.txt)')
  })

  it('more than the limit in all: an error that says what to do', () => {
    fs.writeFileSync(path.join(dir, 'big.png'), Buffer.concat([PNG, Buffer.alloc(MAX)]))
    const r = embed('![x](big.png)', dir)
    expect('error' in r && r.error).toContain('Crop the screenshots')
  })

  it('an Excalidraw file on a line of its own: a drawing block the app reads, with only what it needs', () => {
    fs.writeFileSync(path.join(dir, 'sketch.excalidraw'), JSON.stringify(SCENE, null, 2))
    const r = ok('Before.\n![](sketch.excalidraw)\nAfter.')
    expect(r).toMatchObject({ images: 0, drawings: 1 })
    const lines = r.report.split('\n')
    // A block of its own: blank lines around it, the markers in column 0.
    expect(lines.slice(0, 3)).toEqual(['Before.', '', '<!-- drawing -->'])
    expect(lines.slice(-3)).toEqual(['<!-- /drawing -->', '', 'After.'])
    const block = parseDrawingMarkdown(lines.slice(2, -2).join('\n'))
    expect(block?.kind).toBe('excalidraw')
    if (block?.kind !== 'excalidraw') return
    expect(block.scene.elements.map((e) => e.id)).toEqual(['r1', 't1'])
    expect(block.scene.files).toEqual({})
    expect(drawingText(block)).toContain('Idea')
    // The app renders it as a drawing (the report draws it: agentReportFigures.ts).
    expect(htmlFromMarkdown(r.report)).toContain('data-type="drawing" data-kind="excalidraw"')
  })

  it('a Mermaid file: a mermaid drawing block, its source as it is', () => {
    fs.writeFileSync(path.join(dir, 'flow.mmd'), 'flowchart TD\r\n  A[Login] --> B{OK?}\r\n')
    const r = ok('![](flow.mmd)')
    const block = parseDrawingMarkdown(r.report)
    expect(block).toEqual({ kind: 'mermaid', attrs: '', source: 'flowchart TD\n  A[Login] --> B{OK?}' })
  })

  it('an indented drawing (under a list item) comes out in column 0: the app reads no indented marker', () => {
    fs.writeFileSync(path.join(dir, 'flow.mmd'), 'flowchart TD\n  A --> B')
    const r = ok('- the flow:\n  ![](flow.mmd)\n- next')
    expect(r.report).toBe('- the flow:\n\n<!-- drawing -->\n```mermaid\nflowchart TD\n  A --> B\n```\n<!-- /drawing -->\n\n- next')
    expect(htmlFromMarkdown(r.report)).toContain('data-type="drawing" data-kind="mermaid"')
  })

  it('an image of the scene without its media type: an error (the app would show the block as text)', () => {
    const scene = {
      ...SCENE,
      elements: [...SCENE.elements, { id: 'i1', type: 'image', x: 0, y: 0, width: 10, height: 10, fileId: 'f1' }],
      files: { f1: { id: 'f1', dataURL: 'data:image/png;base64,AAAA' } },
    }
    fs.writeFileSync(path.join(dir, 'pic.excalidraw'), JSON.stringify(scene))
    expect(embed('![](pic.excalidraw)', dir)).toMatchObject({ error: expect.stringContaining('mimeType') })
    // With it, the app reads the drawing and keeps the image.
    fs.writeFileSync(path.join(dir, 'pic.excalidraw'), JSON.stringify({ ...scene, files: { f1: { ...scene.files.f1, mimeType: 'image/png' } } }))
    const block = parseDrawingMarkdown(ok('![](pic.excalidraw)').report)
    expect(block?.kind === 'excalidraw' && Object.keys(block.scene.files)).toEqual(['f1'])
  })

  it('a drawing inside a line of text, or a file that is not a drawing: an error', () => {
    fs.writeFileSync(path.join(dir, 'sketch.excalidraw'), JSON.stringify(SCENE))
    expect(embed('See ![](sketch.excalidraw) here', dir)).toMatchObject({ error: expect.stringContaining('on a line of its own') })
    fs.writeFileSync(path.join(dir, 'bad.excalidraw'), '{"type":"other"}')
    expect(embed('![](bad.excalidraw)', dir)).toMatchObject({ error: 'bad.excalidraw is not an Excalidraw file' })
    fs.writeFileSync(path.join(dir, 'newer.excalidraw'), JSON.stringify({ ...SCENE, version: 3 }))
    expect(embed('![](newer.excalidraw)', dir)).toMatchObject({ error: expect.stringContaining('newer format') })
    fs.writeFileSync(path.join(dir, 'twice.excalidraw'), JSON.stringify({ ...SCENE, elements: [SCENE.elements[0], SCENE.elements[0]] }))
    expect(embed('![](twice.excalidraw)', dir)).toMatchObject({ error: expect.stringContaining('same id') })
  })

  it('a report with no local picture comes back the same', () => {
    const text = '## Done\n\n- fixed it\n\n![web](https://example.com/a.png)'
    expect(ok(text)).toEqual({ report: text, images: 0, drawings: 0 })
  })
})

describe('the report in the terminal (task show)', () => {
  it('an embedded image as a short mark with its size, an Excalidraw drawing as one line; the rest as it is', () => {
    fs.writeFileSync(path.join(dir, 'a.png'), PNG)
    fs.writeFileSync(path.join(dir, 'sketch.excalidraw'), JSON.stringify(SCENE))
    fs.writeFileSync(path.join(dir, 'flow.mmd'), 'flowchart TD\n  A --> B')
    const r = ok('Done ![bar](a.png)\n\n![](sketch.excalidraw)\n\n![](flow.mmd)')
    const shown = forTerminal(r.report)
    expect(shown).toContain(`Done ![bar](data:image/png;base64,… (${PNG.length} B))`)
    expect(shown).toContain('```excalidraw\n(Excalidraw drawing — see it in NoteFlow)\n```')
    expect(shown).not.toContain('"elements"')
    expect(shown).toContain('```mermaid\nflowchart TD\n  A --> B\n```')
  })
})
