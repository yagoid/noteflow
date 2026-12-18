// @vitest-environment happy-dom
//
// LaTeX formulas in markdown (src/lib/mathMarkdown.ts): which dollars open one,
// the contextual `\$`, the `$$` block, and that any TeX can be written. On the
// editor's real schema, in both of its versions (a note's and a linked note's).
// The round-trip fuzz with formulas is in editorRoundTrip and markdownEscapes.

import { describe, expect, it } from 'vitest'
import { createDocument, getHTMLFromFragment, getSchema } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { schemaExtensions } from '../../src/components/Editor/editorExtensions'
import { splitTopBlocks, joinTopBlocks, preserveUnchangedBlocks } from '../../src/lib/linkedMarkdown'
import { htmlFromMarkdown, htmlToMarkdown, looksLikeMarkdown } from '../../src/lib/markdownHtml'
import { inlineToHtml } from '../../src/lib/markdownInline'
import { mathBlockTex, mathToHtml, matchMathBlock, readMathSpan, writeMathBlock, writeMathSpan } from '../../src/lib/mathMarkdown'
import { notionBodyToMarkdown } from '../../src/lib/notionHtml'
import { load, save, schema } from '../helpers/editorPipeline'
import { makeRng, mathInline, paragraph, type JNode } from '../helpers/docFuzz'
import { installMiniDom } from '../helpers/miniDom'
import * as FIXTURES from '../helpers/roundTripFixtures'

const plainSchema = getSchema(schemaExtensions({ plain: true }))
const loadPlain = (md: string) => createDocument(htmlFromMarkdown(md, { plain: true }), plainSchema)
const savePlain = (doc: PMNode) => htmlToMarkdown(getHTMLFromFragment(doc.content, plainSchema), { plain: true })

/** The formulas of a document: `delim` + TeX, `block:` + TeX. */
function formulas(doc: PMNode): string[] {
  const out: string[] = []
  doc.descendants((n) => {
    if (n.type.name === 'mathInline') out.push(`${n.attrs.delim} ${n.attrs.tex}`)
    if (n.type.name === 'mathBlock') out.push(`block:${n.attrs.tex}`)
  })
  return out
}
const inLine = (md: string) => formulas(load(md))
const t = (text: string): JNode => ({ type: 'text', text })
const docOf = (...content: JNode[]) => schema.nodeFromJSON({ type: 'doc', content })

describe('which dollars are a formula', () => {
  const math: [string, string[]][] = [
    ['$x$', ['$ x']],
    ['a $x_1$, ($y$) y «$z$».', ['$ x_1', '$ y', '$ z']],
    ['设$x$为实数', ['$ x']],
    ['$a_1 * b_1$ and *$c$*', ['$ a_1 * b_1', '$ c']],
    ['$\\$5$ and $a \\\\$', ['$ \\$5', '$ a \\\\']],
    ['$-1$-th, $n$\'s', ['$ -1', '$ n']],
    ['word$`x`$s', ['$` x']],
    ['a$$x$$b and $$ y $$', ['$$ x', '$$  y ']],
    ['`$x$` $y$', ['$ y']],
    ['$\\text{``a\'\' and `b\'}$', ['$ \\text{``a\'\' and `b\'}']],
    ['[$x$](https://a.b)', ['$ x']],
    ['# T $x$', ['$ x']],
    // Whole inside a link's text, or around whole ones.
    ['[a $x$](https://a.b) y $z$', ['$ x', '$ z']],
    ['$f[a](b)$ y $]0,1[$ y [web](https://a.b)', ['$ f[a](b)', '$ ]0,1[']],
    ['𝐱$y$', ['$ y']],
  ]
  for (const [md, expected] of math) {
    it(`${md} → ${expected.join(' · ')}`, () => {
      expect(inLine(md)).toEqual(expected)
      expect(save(load(md))).toBe(md)
      expect(formulas(loadPlain(md))).toEqual(expected)
      expect(savePlain(loadPlain(md))).toBe(md)
    })
  }

  const text = [
    '$5 and $6', '$5/$10', 'US$5 a US$6', '5$ y 6$', '$HOME/$USER', '$foo$bar', '$a, $b', '$env:PATH', '${x}', 'echo $$', '$$$$', '$$ $$',
    '${a}/${b}', '$(a)$(b)', '$HOME/$(whoami)', '$HOME or `$`', 'echo $$ and `$$`', '$x `a$b` c$', '$ x$', '$x $', '$x$y$', '$', '$``$',
    // Code spans next to dollars.
    '$`ls` y `$HOME`', '$`a`b`$ c',
    'C:\\$Recycle.Bin', '\\\\server\\c$ y d$', '$dir\\$file', 'C:\\dir\\$x$', 'a\\\\$x$', '\\$5', 'x\\$',
  ]
  for (const md of text) {
    it(`${md} stays text`, () => {
      const doc = load(md)
      expect(formulas(doc)).toEqual([])
      expect(doc.textContent.replaceAll('`', '')).toBe(md.replaceAll('`', ''))
      expect(save(doc)).toBe(md)
      expect(savePlain(loadPlain(md))).toBe(md)
    })
  }

  it('not with one dollar in a link (its text, its URL) and the other out of it: the link stays', () => {
    const links = [
      '[$5](https://shop.com) frente a 10$', '[a](https://x/$ref) cuesta 5$', 'cuesta $5 en [la $ web](https://x)',
      '$5 [a](https://x/$b)', '[$$5](https://shop.com) frente a 10$$', '[$ref](noteflow://n/s) y 5$',
    ]
    for (const md of links) {
      expect(inLine(md), md).toEqual([])
      expect(htmlFromMarkdown(md), md).toMatch(/<a |section-relation/)
      expect(save(load(md)), md).toBe(md)
    }
    expect(save(load('![a $b](c.png) y 5$'))).toBe('![a $b](c.png) y 5$')
  })

  it('the name of a section link keeps its formulas as text, with no backslash', () => {
    for (const md of ['[$x$ sec](noteflow://n/s)', '[a $$y$$](noteflow://n/s "card") y $z$']) expect(save(load(md))).toBe(md)
    expect(load('[$x$ sec](noteflow://n/s)').textContent).not.toContain('\\')
    expect(save(load('[\\$x$ sec](noteflow://n/s)'))).toBe('[$x$ sec](noteflow://n/s)')
  })
})

describe('`\\$` is an escape only before a dollar that would open a formula', () => {
  it('reads and writes it', () => {
    expect(load('\\$x$').textContent).toBe('$x$')
    expect(load('a \\$$x$$').textContent).toBe('a $$x$$')
    expect(inLine('\\\\$x$')).toEqual(['$ x'])
    expect(load('\\\\\\$x$').textContent).toBe('\\$x$')
    expect(save(docOf(paragraph([t('$x$ y $$z$$')])))).toBe('\\$x$ y \\$$z$$')
    expect(save(docOf(paragraph([t('\\'), t('$x$')])))).toBe('\\\\\\$x$')
    expect(save(docOf(paragraph([t('a\\'), mathInline('x')])))).toBe('a\\\\$`x`$')
  })

  it('`$…$` becomes `` $`…`$ `` where its neighbours would hide it', () => {
    expect(save(docOf(paragraph([mathInline('x'), t('s')])))).toBe('$`x`$s')
    expect(save(docOf(paragraph([t('US'), mathInline('x')])))).toBe('US$`x`$')
    expect(save(docOf(paragraph([mathInline('x'), mathInline('y')])))).toBe('$`x`$$`y`$')
    expect(save(docOf(paragraph([t('$'), mathInline('x'), t(' $')])))).toBe('$$`x`$ $')
  })

  it('a dollar in a URL never swallows what follows the link', () => {
    const link = (text: string, href: string): JNode => ({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] })
    const md = save(docOf(paragraph([link('a', 'https://x.y/$q'), t(','), link('b', 'https://x.y/$')])))
    expect(md).toBe('[a](https://x.y/$q),[b](https://x.y/$)')
    expect(save(load('[a](https://x.y/$id$/b?$top=1)'))).toBe('[a](https://x.y/$id$/b?$top=1)')
  })
})

describe('`$$` blocks', () => {
  const blocks: [string, string, string[]][] = [
    ['one line', 'a\n\n$$x$$\n\nb', ['block:x']],
    ['lines of block syntax and blank lines', '$$\n- a\n\n# b\n> c\n| d |\n---\n$$', ['block:\n- a\n\n# b\n> c\n| d |\n---\n']],
    ['TeX next to the dollars', '$$\\begin{a}\nb\n\\end{a}$$', ['block:\\begin{a}\nb\n\\end{a}']],
    ['empty', '$$\n\n$$', ['block:\n\n']],
    ['in a quote', '> $$\n> x\n>\n> y\n> $$', ['block:\nx\n\ny\n']],
  ]
  for (const [name, md, expected] of blocks) {
    it(name, () => {
      expect(inLine(md)).toEqual(expected)
      expect(save(load(md))).toBe(md)
      expect(savePlain(loadPlain(md))).toBe(md)
    })
  }

  it('is cut out of the text it is glued to; a one-line one stays inline there', () => {
    expect(save(load('## T\ntext\n$$\nx\n$$\nmore'))).toBe('## T\n\ntext\n\n$$\nx\n$$\n\nmore')
    expect(inLine('text\n$$x$$')).toEqual(['$$ x'])
    expect(save(load('text\n$$x$$'))).toBe('text\n$$x$$')
  })

  const text: [string, string][] = [
    ['a blank line without the fence form', '$$ a\n\nb $$'],
    ['text after it', '$$\na\n$$ b'],
    ['never closed', '$$\na'],
    ['a board inside', '$$\n\n<!-- kanban -->\n- A\n<!-- /kanban -->\n\n$$'],
    ['code inside', '$$\n\n```\nx\n```\n\n$$'],
    ['in code', '```\n$$\nx\n$$\n```'],
  ]
  for (const [name, md] of text) {
    it(`not a formula: ${name}`, () => {
      expect(inLine(md)).toEqual([])
      expect(save(load(md))).toBe(md)
    })
  }

  it('written over several lines of a list item, it becomes display math of its text', () => {
    expect(save(load('- a:\n  $$\n  x \\\\\n  - y\n  $$\n  b\n- c'))).toBe('- a:\n$$ x \\\\ - y $$\nb\n- c')
    expect(save(load('1. $$\n   x\n   $$\n2. b'))).toBe('1. $$ x $$\n2. b')
    for (const md of ['- $$ is a pid\n- kill $$', '- $$\n- $$', '- a\n  $$ x\n  - b $$']) expect(inLine(md)).toEqual([])
    // A comment would swallow the lines joined after it.
    expect(inLine('- a\n  $$\n  x % c\n  y\n  $$')).toEqual([])
  })

  // How this app leaves on disk the second line of an item: at column 0.
  it('glued to a list item, at column 0 or not, it belongs to the item', () => {
    const cases: [string, string][] = [
      ['1. Paso uno\n$$\nx = 1\n$$\n2. Paso dos', '1. Paso uno\n$$ x = 1 $$\n2. Paso dos'],
      ['- [ ] a\n$$\nx\n$$\n  - [ ] sub', '- [ ] a\n$$ x $$\n  - [ ] sub'],
      ['- a\n$$\nx\n$$\nsigue\n- b', '- a\n$$ x $$\nsigue\n- b'],
      ['> - a\n> $$\n> x\n> $$\n> - b', '> - a\n> $$ x $$\n> - b'],
      // Can't go on a line: text of the item, as it was.
      ['1. a\n$$\nx % c\ny\n$$\n2. b', '1. a\n$$\nx % c\ny\n$$\n2. b'],
    ]
    for (const [md, want] of cases) {
      expect(save(load(md)), md).toBe(want)
      expect(save(load(want)), md).toBe(want)
      expect(savePlain(loadPlain(md)), md).toBe(want)
    }
  })

  it('with a blank line in its TeX it is text, and what comes after it is not', () => {
    const after = 'texto importante\n\n$$\nz\n$$'
    for (const item of [
      '- a\n$$\nx\n\n$$', '- a\n$$\nx\n\ny\n$$', '- a\n$$\n\nx\n\n\ny\n\n$$', '- a\n  $$\n  x\n\n  $$', '- $$\n  x\n\n  y\n  $$', '- $$\nx\n\n$$',
      '1. a\n   $$\n   x\n\n   $$', '- [ ] $$ 🔺high\n  x\n\n  $$', '- uno\n  - dos\n$$\nx\n\n$$\n\n- $$\n  y\n\n  $$',
    ]) {
      const md = `${item}\n\n${after}`
      const saved = save(load(md))
      expect(inLine(md), md).toEqual(['block:\nz\n'])
      expect(load(md).textContent, md).toContain('texto importante')
      expect(saved.endsWith(after), md).toBe(true)
      expect(save(load(saved)), md).toBe(saved)
      // (In plain Markdown the annotation of the task is text, and so is its `$$`.)
      if (!md.includes('🔺')) expect(savePlain(loadPlain(md)).endsWith(after), md).toBe(true)
      expect(inLine(md.replace(/^/gm, '> ')), md).toEqual(['block:\nz\n'])
    }
    // A lone `$$` in an item doesn't take the one that opens a block.
    expect(inLine('- a\n$$\nx\n\n$$\nz\n$$')).toEqual(['block:\nz\n'])
    expect(inLine('- el PID es\n$$\n\ntexto\n\n$$\nz\n$$\n\n$$y$$')).toEqual(['block:\nz\n', 'block:y'])
  })

  it('the annotations of a task stay out of its formula', () => {
    expect(save(load('- [ ] $$ 🤖e6f7g:pending\n  x\n  $$'))).toBe('- [ ] $$ x $$ 🤖e6f7g:pending')
    expect(save(load('- [ ] $$ 📅2026-01-02 ⏰10:00 🔺high\n  x\n  $$\n- [x] b'))).toBe('- [ ] $$ x $$ 📅2026-01-02 ⏰10:00 🔺high\n- [x] b')
  })

  it('prose with two `$$` in an item keeps its line break', () => {
    const md = '- $$ es el PID\n  y se mata con kill $$'
    expect(inLine(md)).toEqual([])
    expect(save(load(md))).toBe('- $$ es el PID\ny se mata con kill $$')
    expect(save(load('- $$\\frac12\n  = y$$'))).toBe('- $$\\frac12 = y$$')
  })

  it('lists with formulas in their items: the first save is the canonical text, byte for byte', async () => {
    const rng = makeRng(7)
    const TEX = [['x = 1'], ['\\frac{a}{b}', '+ c'], ['a \\\\', '= b'], ['\\begin{align}', 'a &= b \\\\', '&= c', '\\end{align}']]
    const build = (depth: number): { src: string[]; want: string[] } => {
      const kind = rng.pick(['ol', 'ul', 'task'] as const)
      const pad = '  '.repeat(depth)
      const src: string[] = []
      const want: string[] = []
      const count = 1 + rng.int(3)
      for (let n = 1; n <= count; n++) {
        const marker = kind === 'ol' ? `${n}. ` : kind === 'ul' ? '- ' : rng.pick(['- [ ] ', '- [x] '])
        const ann = kind === 'task' && rng.chance(0.3) ? rng.pick([' 🤖e6f7g:pending', ' 📅2026-01-02 🔺low']) : ''
        const tex = rng.chance(0.6) ? rng.pick(TEX) : null
        const inMarker = tex !== null && rng.chance(0.25)
        // Hanging under the marker's text; the second line of an item, also at column 0.
        const at = inMarker || rng.chance(0.5) ? ' '.repeat(pad.length + marker.length) : ''
        const glued = tex ? `$$ ${tex.join(' ')} $$` : ''
        if (inMarker) {
          src.push(`${pad}${marker}$$${ann}`)
          want.push(`${pad}${marker}${glued}${ann}`)
        } else {
          src.push(`${pad}${marker}item ${n}${ann}`)
          want.push(`${pad}${marker}item ${n}${ann}`)
          if (tex) { src.push(`${at}$$`); want.push(glued) }
        }
        if (tex) src.push(...tex.map((l) => at + l), `${at}$$`)
        if (rng.chance(0.3)) { src.push(`${at}y más`); want.push('y más') }
        if (depth < 2 && rng.chance(0.35)) {
          const sub = build(depth + 1)
          src.push(...sub.src)
          want.push(...sub.want)
        }
      }
      return { src, want }
    }
    for (let i = 0; i < 3000; i++) {
      const { src, want } = build(0)
      // An item more, with blank lines in its TeX: text, whatever its `$$`; nothing after it is.
      if (rng.chance(0.3)) {
        const indent = rng.pick(['', '  '])
        const inMarker = rng.chance(0.3)
        const lines = rng.pick(TEX).flatMap((l) => (rng.chance(0.4) ? [l, ''] : [l]))
        if (!lines.includes('')) lines.push('')
        const rest = rng.pick([['texto importante'], ['texto importante', '', '$$', 'z', '$$'], ['$$', 'z', '$$', '', 'texto importante', '', '$$y$$']])
        const md = [...src, inMarker ? '- $$' : '- fin', ...(inMarker ? [] : [`${indent}$$`]), ...lines.map((l) => l && indent + l), `${indent}$$`, '', ...rest].join('\n')
        const doc = load(md)
        const blocks = formulas(doc).filter((f) => f.startsWith('block:'))
        expect(blocks, md).toEqual([...(rest.includes('z') ? ['block:\nz\n'] : []), ...(rest.includes('$$y$$') ? ['block:y'] : [])])
        const saved = save(doc)
        expect(saved.endsWith(rest.join('\n')), md).toBe(true)
        expect(save(load(saved)), md).toBe(saved)
      }
      const quote = rng.chance(0.2) ? (l: string) => `> ${l}` : (l: string) => l
      const md = src.map(quote).join('\n')
      expect(save(load(md)), md).toBe(want.map(quote).join('\n'))
      if (i % 200 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }, 60_000)

  it('fenced and indented after a blank line, it is a block at column 0 without the shared indentation', () => {
    expect(save(load('1. Paso\n\n   $$\n   a\n     b\n\n   c\n   $$\n\n2. Otro'))).toBe('1. Paso\n\n$$\na\n  b\n\nc\n$$\n\n1. Otro')
    expect(save(load('  $$\n  x\n  $$'))).toBe('$$\nx\n$$')
    expect(save(load('> a\n>\n>   $$\n>   x\n>   $$'))).toBe('> a\n>\n> $$\n> x\n> $$')
    // Any other form is text.
    for (const md of ['a\n  $$\n  x\n  $$', 'a\n\n  $$x\n  y$$', 'a\n\n  $$\n  x', 'a\n\n```\n  $$\n  x\n  $$\n```']) {
      expect(inLine(md).filter((f) => f.startsWith('block')), md).toEqual([])
    }
    const parts = splitTopBlocks('a\n\n  $$\n  x\n\n  y\n  $$\n\nb')
    expect(parts.blocks).toEqual(['a', '  $$\n  x\n\n  y\n  $$', 'b'])
  })

  it('counts as markdown when pasted', () => {
    expect(looksLikeMarkdown('$$\nx\n$$')).toBe(true)
    expect(looksLikeMarkdown('echo $$\nkill $$')).toBe(false)
    expect(looksLikeMarkdown('it is $5 and $6')).toBe(false)
  })
})

describe('any TeX can be written, and never takes in the text after it', () => {
  const ATOMS = ['a', ' ', '\\', '$', '$$', '`', '`$', '\n', '\n\n', '%', '```\n', '\n```', '\n<!-- kanban -->', '](', ')', '{', '\r\n', '\t', '\n  \n', '\\`', '[', '𝐱']
  const random = (rng: ReturnType<typeof makeRng>) => Array.from({ length: rng.int(8) }, () => rng.pick(ATOMS)).join('')

  it('inline', () => {
    const rng = makeRng(1)
    for (let i = 0; i < 20000; i++) {
      const tex = random(rng)
      const delim = rng.pick(['$', '$$', '$`'] as const)
      const before = rng.pick(['', 'a', ' ', '$', '5', '(', '𝐱', '[t', 'x](u', '[t](u) ', 'a\\'])
      const rest = random(rng).replace(/[\r\n]/g, '')
      const md = writeMathSpan({ tex, delim }, before, rest)
      const label = JSON.stringify({ tex, delim, before, rest, md })
      if (!tex.trim()) { expect(md, label).toBe(''); continue }
      expect(md, label).not.toMatch(/[\r\n]/)
      const span = readMathSpan(md + rest, 0, before)
      expect(span?.end, label).toBe(md.length)
      expect(writeMathSpan(span!, before, rest), label).toBe(md)
      // Only spaces are added, and a lone backtick goes as `\lq` (comments move).
      const bare = (s: string) => s.replace(/\s/g, '').replace(/\\lq/g, '`')
      if (!tex.includes('%')) expect(bare(span!.tex), label).toBe(bare(tex))
    }
  })

  it('block', () => {
    const rng = makeRng(2)
    for (let i = 0; i < 20000; i++) {
      const tex = random(rng)
      const md = writeMathBlock(tex)
      const label = JSON.stringify({ tex, md })
      const lines = md.split('\n')
      const block = matchMathBlock([...lines, '', 'after $$'], 0)
      expect(block, label).toEqual({ end: lines.length - 1, tex: mathBlockTex(tex) })
      expect(mathBlockTex(block!.tex), label).toBe(block!.tex)
      expect(md.replace(/\s/g, ''), label).toBe(`$$${tex.replace(/\s/g, '')}$$`)
    }
  })

  it('the cases the editor can make', () => {
    expect(writeMathSpan({ tex: ' x ', delim: '$' })).toBe('$` x `$')
    expect(writeMathSpan({ tex: 'a\\', delim: '$$' })).toBe('$$a\\ $$')
    expect(writeMathSpan({ tex: 'a % c\nb', delim: '$' })).toBe('$a b % c$')
    expect(writeMathSpan({ tex: "\\text{`a'}", delim: '$$' }, '', ' `code`')).toBe("$$\\text{\\lq a'}$$")
    // `` \` `` is an accent, not a lone backtick.
    expect(writeMathSpan({ tex: '\\text{\\`a}', delim: '$$' }, '', ' `code`')).toBe('$$\\text{\\`a}$$')
    expect(writeMathBlock('')).toBe('$$\n\n$$')
    expect(writeMathBlock('a\n\nb')).toBe('$$\na\n\nb\n$$')
    expect(writeMathBlock('a $$ b')).toBe('$$a $ $ b$$')
  })
})

describe('a line with tens of thousands of dollars (minified code pasted as text)', () => {
  it('is read and written without a wait', () => {
    for (const piece of ['\\$5 ', '\\$$', '$a ', '$$ ']) {
      const md = piece.repeat(Math.ceil(50_000 / piece.length))
      const start = performance.now()
      inlineToHtml(md)
      htmlToMarkdown(`<p>${md}</p>`)
      expect(performance.now() - start, piece).toBeLessThan(5000)
    }
  }, 60_000)
})

describe('HTML', () => {
  it('escapes the TeX in the attribute and in the text', () => {
    const tex = 'a  b & "c" <img src=x onerror=alert(1)>'
    const host = document.createElement('div')
    host.innerHTML = inlineToHtml(`$${tex}$`)
    expect(host.querySelectorAll('*').length).toBe(1)
    expect(host.firstElementChild!.getAttribute('data-tex')).toBe(tex)
    expect(host.textContent).toBe(`$${tex}$`)
    host.innerHTML = mathToHtml({ tex: '\n a  b\n\n\tc\n', block: true })
    expect(host.firstElementChild!.getAttribute('data-tex')).toBe('\n a  b\n\n\tc\n')
  })

  it('round-trips in the node test DOM too', () => {
    const uninstall = installMiniDom()
    try {
      for (const md of [FIXTURES.MATH_SECTION, FIXTURES.DOLLARS_SECTION]) expect(htmlToMarkdown(htmlFromMarkdown(md))).toBe(md)
    } finally {
      uninstall()
    }
  })

  it('a formula keeps its source in the text of its block', () => {
    expect(load('# Sum $x$ y').child(0).textContent).toBe('Sum $x$ y')
  })

  it('a block pasted in a cell goes on one line', () => {
    const html = `<table><tr><th>h</th></tr><tr><td><p>a</p>${mathToHtml({ tex: '\nx <br> y\n|z|\n', block: true })}<p>b</p></td></tr></table>`
    const md = htmlToMarkdown(html)
    expect(md).toBe('| h |\n| --- |\n| a<br>$$x < br> y \\|z\\|$$<br>b |')
    expect(save(load(md))).toBe(md)
  })
})

describe("KaTeX's markup (web pages, ChatGPT, Notion)", () => {
  const katex = (tex: string) => '<span class="katex"><span class="katex-mathml"><math xmlns="http://www.w3.org/1998/Math/MathML"><semantics>' +
    `<mrow><mi>x</mi></mrow><annotation encoding="application/x-tex">${tex}</annotation></semantics></math></span>` +
    '<span class="katex-html" aria-hidden="true">x</span></span>'
  const display = (tex: string) => `<span class="katex-display">${katex(tex)}</span>`

  it('gives its TeX back, once', () => {
    expect(htmlToMarkdown(`<p>a ${katex('x &lt; 1')} b</p>`)).toBe('a $x < 1$ b')
    expect(htmlToMarkdown(`<p>a</p><div>${display('x\ny')}</div>`)).toBe('a\n\n$$\nx\ny\n$$')
    expect(htmlToMarkdown('<p><span class="katex">x</span></p>')).toBe('x')
  })

  it('pasted in the editor', () => {
    const doc = createDocument(`<p>a ${katex('x')}</p>${display('y')}<ul><li><p>b ${display('z')}</p></li></ul>`, schema)
    expect(save(doc)).toBe('a $x$\n\n$$\ny\n$$\n\n- b $$z$$')
  })

  it("Notion's export: equations in a figure and in text", () => {
    const token = `<span class="notion-text-equation-token"><style>@import url('katex.css')</style><span></span><span>${katex('a_1')}<span>\uFEFF</span></span></span>`
    const figure = `<figure class="equation"><style>@import url('katex.css')</style><div class="equation-container">${display('E=mc^2')}</div></figure>`
    expect(notionBodyToMarkdown(`<div class="page-body"><p>Let ${token} be</p>${figure}<ul><li>b ${token}</li></ul></div>`))
      .toBe('Let $a_1$ be\n\n$$\nE=mc^2\n$$\n\n- b $a_1$')
  })
})

describe('linked notes', () => {
  it('write the sections of formulas and dollars back byte for byte', () => {
    for (const md of [FIXTURES.MATH_SECTION, FIXTURES.DOLLARS_SECTION]) expect(savePlain(loadPlain(md))).toBe(md)
  })

  it('a block with blank lines is one block of the source', () => {
    const md = 'a\n\n$$\nx\n\ny\n$$\n\n* b\n'
    const parts = splitTopBlocks(md)
    expect(parts.blocks).toEqual(['a', '$$\nx\n\ny\n$$', '* b'])
    expect(joinTopBlocks(parts)).toBe(md)
    const normalize = (s: string) => savePlain(loadPlain(s))
    expect(preserveUnchangedBlocks(md, 'a!\n\n$$\nx\n\ny\n$$\n\n- b', normalize)).toBe('a!\n\n$$\nx\n\ny\n$$\n\n* b\n')
  })
})
