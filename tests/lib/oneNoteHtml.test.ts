// @vitest-environment happy-dom
// src/lib/oneNoteHtml.ts — OneNote's Word-style page HTML → TipTap-shaped HTML
// → markdown. Synthetic inputs shaped like the <body> of an .mht export, plus the
// whole pipeline on a real export at the end.
import { describe, it, expect } from 'vitest'
import { oneNoteBodyToMarkdown, isDateLine, isTimeLine } from '../../src/lib/oneNoteHtml'

const page = (content: string, title = 'Plan semanal') => `
<div style='direction:ltr;border-width:100%'>
<div style='direction:ltr;margin-top:0in;margin-left:0in;width:6.5in'>
<div style='direction:ltr;margin-top:0in;margin-left:0in;width:3in'>
<p style='margin:0in;font-family:"Calibri Light";font-size:20.0pt'>${title}</p>
</div>
<div style='direction:ltr;margin-top:.0423in;margin-left:0in;width:1.6in'>
<p style='margin:0in;font-size:10.0pt;color:#767676'>lunes, 15 de enero de 2024</p>
<p style='margin:0in;font-size:10.0pt;color:#767676'>10:30</p>
</div>
<div style='direction:ltr;margin-top:.45in;margin-left:0in;width:6.5in'>
${content}
</div>
</div>
</div>`

describe('oneNoteBodyToMarkdown', () => {
  it('drops the repeated title and the date/time; keeps paragraphs', () => {
    const md = oneNoteBodyToMarkdown(page(`<p style='margin:0in'>Primera línea</p>
<p style='margin:0in'>&nbsp;</p>
<p style='margin:0in'>Segunda línea</p>`), 'Plan semanal')
    expect(md).toBe('Primera línea\n\nSegunda línea')
  })

  it('turns inline styles into bold / italic / strike and keeps links', () => {
    const md = oneNoteBodyToMarkdown(page(`<p style='margin:0in'><span style='font-weight:bold'>Negrita</span>,
<span style='font-style:italic'>cursiva</span>, <span style='text-decoration:line-through'>tachado</span> y
<a href="https://example.com">un enlace</a></p>`), 'Plan semanal')
    expect(md).toContain('**Negrita**')
    expect(md).toContain('*cursiva*')
    expect(md).toContain('~~tachado~~')
    expect(md).toContain('[un enlace](https://example.com)')
  })

  it('keeps headings (clamping h4+ to h3)', () => {
    const md = oneNoteBodyToMarkdown(page(`<h1 style='margin:0in;font-size:16.0pt;color:#1E4E79'>Objetivos</h1>
<h4 style='margin:0in'>Detalle</h4><p style='margin:0in'>Texto</p>`), 'Plan semanal')
    expect(md).toBe('# Objetivos\n\n### Detalle\n\nTexto')
  })

  it('nests Word-style <ul><ul> lists under the previous item', () => {
    const md = oneNoteBodyToMarkdown(page(`<ul type=disc style='direction:ltr;margin-top:0in;margin-bottom:0in'>
<li style='margin-top:0;margin-bottom:0'><span style='font-family:Calibri'>Uno</span></li>
<ul type=circle><li><span>Uno.a</span></li></ul>
<li><span>Dos</span></li>
</ul>
<ol type=1><li value=1>Primero</li><li>Segundo</li></ol>`), 'Plan semanal')
    expect(md).toBe('- Uno\n  - Uno.a\n- Dos\n\n1. Primero\n2. Segundo')
  })

  it('keeps real tables (first row as header) and unwraps single-cell layout tables', () => {
    const md = oneNoteBodyToMarkdown(page(`<table border=1 cellpadding=0 cellspacing=0>
<tr><td><p style='margin:0in'>Nombre</p></td><td><p style='margin:0in'>Edad</p></td></tr>
<tr><td><p style='margin:0in'>Ana</p></td><td><p style='margin:0in'>30</p></td></tr>
</table>
<table border=0><tr><td><p style='margin:0in'>Solo una celda</p></td></tr></table>`), 'Plan semanal')
    expect(md).toMatch(/^\| Nombre \| Edad \|\n\| -+ \| -+ \|\n\| Ana +\| 30 +\|/)
    expect(md).toContain('Solo una celda')
    expect(md.match(/\|/g)?.length).toBe(9)
  })

  it('turns runs of monospace paragraphs into a code block, and monospace spans into code', () => {
    const md = oneNoteBodyToMarkdown(page(`<p style='margin:0in'>Ejecuta <span style='font-family:Consolas'>npm test</span>:</p>
<p style='margin:0in;font-family:Consolas'>const a = 1</p>
<p style='margin:0in'><span style='font-family:"Courier New"'>console.log(a)</span></p>`), 'Plan semanal')
    expect(md).toBe('Ejecuta `npm test`:\n\n```\nconst a = 1\nconsole.log(a)\n```')
  })

  it('converts To Do tag icons and box glyphs to tasks; drops other tag icons', () => {
    const md = oneNoteBodyToMarkdown(page(`<p style='margin:0in'><img width=16 height=16 src="data:image/png;base64,AA==" alt="To Do">Comprar pan</p>
<p style='margin:0in'><img width=16 height=16 src="data:image/png;base64,AA==" alt="To Do (completed)">Llamar</p>
<p style='margin:0in'><span style='font-family:Wingdings'>¨</span> Revisar</p>
<p style='margin:0in'>☑ Hecho</p>
<p style='margin:0in'><img width=16 height=16 src="Page_files/image003.png" alt="Important">Ojo</p>`), 'Plan semanal')
    expect(md).toBe('- [ ] Comprar pan\n- [x] Llamar\n- [ ] Revisar\n- [x] Hecho\n\nOjo')
  })

  it('keeps embedded and web images; drops unresolved ones', () => {
    const md = oneNoteBodyToMarkdown(page(`<p style='margin:0in'><img width=300 height=200 src="data:image/png;base64,iVBO" alt="captura"></p>
<img src="Page_files/image009.png" width=300 height=200>
<p style='margin:0in'><img src="https://example.com/a.png" alt=""></p>`), 'Plan semanal')
    expect(md).toBe('![captura](data:image/png;base64,iVBO){width=300}\n\n![](https://example.com/a.png)')
  })

  it('drops conditional comments / VML and loose whitespace, and wraps loose text', () => {
    const md = oneNoteBodyToMarkdown(page(`<!--[if gte vml 1]><v:shape><v:imagedata src="x.emz"/></v:shape><![endif]-->
<div>Texto suelto en un div</div>`), 'Plan semanal')
    expect(md).toBe('Texto suelto en un div')
  })
})

describe('date / time lines', () => {
  it('recognizes a date line, but not a short line that only has a year', () => {
    expect(isDateLine('lunes, 15 de enero de 2024')).toBe(true)
    expect(isDateLine('Monday, January 1, 2024')).toBe(true)
    expect(isDateLine('2024-01-05')).toBe(true)
    expect(isDateLine('Budget 2024')).toBe(false)
    expect(isTimeLine('10:30')).toBe(true)
    expect(isTimeLine('9:05 PM')).toBe(true)
    expect(isTimeLine('Agenda')).toBe(false)
  })
})

// The whole pipeline on a real OneNote export (tests/fixtures/onenote, see
// tests/electron/oneNoteImport.test.ts): main-side parsing + this normalization.
describe('real OneNote export → markdown', () => {
  it('converts the page with every kind of content', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const { extractPages } = await import('../../electron/importers/oneNote')
    const [page] = extractPages(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'onenote', 'pagina.mht')), 'pagina')
    const md = oneNoteBodyToMarkdown(page.body, page.title).replace(/base64,[A-Za-z0-9+/=]+/g, 'base64,…')
    expect(md).toBe([
      'Segundo contenedor flotante',
      '# Encabezado uno',
      'Texto normal con **negrita**, *cursiva*, ++subrayado++, ~~tachado~~ y un [enlace](https://example.com/ruta?a=1&b=2).',
      '## Encabezado dos',
      '- Viñeta uno\n  - Viñeta anidada\n- Viñeta dos',
      '1. Primero\n2. Segundo',
      '- [ ] Tarea sin hacer\n- [x] Tarea hecha',
      'Algo importante',
      'Una pregunta',
      '```\nconst x = 1; // código\n```',
      '| Nombre | Valor |\n| --- | --- |\n| Alfa | 1 |',
      '![](data:image/png;base64,…){width=79}',
      'Fin de la página.',
    ].join('\n\n'))
  })

  it('an empty page (title and date only) has no content, so the import skips it', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const { extractPages } = await import('../../electron/importers/oneNote')
    const pages = extractPages(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'onenote', 'seccion-a.mht')), 'seccion-a')
    const empty = pages.find((p) => p.title === 'Página vacía')!
    expect(oneNoteBodyToMarkdown(empty.body, empty.title)).toBe('')
  })
})
