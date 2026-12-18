// @vitest-environment happy-dom
//
// Formulas on screen: KaTeX behind src/lib/mathRender.ts (errors, limits, macros, nothing
// trusted) and the `<nf-math>` element that paints itself (src/lib/mathElement.ts).

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { htmlFromMarkdown, htmlToMarkdown } from '../../src/lib/markdownHtml'
import { defineMathElement, mathElementsIn, withMathSources } from '../../src/lib/mathElement'
import { loadKatex, MAX_TEX_LENGTH, renderMath } from '../../src/lib/mathRender'
import { mathToHtml } from '../../src/lib/mathMarkdown'

const show = (markdown: string) => {
  const host = document.createElement('div')
  host.innerHTML = htmlFromMarkdown(markdown)
  return document.body.appendChild(host)
}
afterEach(() => document.body.replaceChildren())

// First in the file: before anything has loaded KaTeX.
it('shows the source until KaTeX loads, then the formula', async () => {
  defineMathElement()
  defineMathElement()
  expect(renderMath('x', false)).toBeNull()
  const host = show('a $x^2$')
  expect(host.textContent).toBe('a $x^2$')
  await vi.waitFor(() => expect(host.querySelector('.katex')).not.toBeNull(), 10_000)
})

describe('renderMath', () => {
  beforeAll(() => loadKatex())

  it('gives HTML and MathML, with the source in it', () => {
    const { html } = renderMath('x<1', false)!
    expect(html).toContain('<math')
    expect(html).toContain('application/x-tex">x&lt;1<')
    expect(renderMath('x', true)!.html).toContain('katex-display')
    expect(renderMath('\\ce{H2O}', false)!.error).toBeNull()
    expect(renderMath('\\begin{align}a&=b\\\\c&=d\\end{align}', true)!.error).toBeNull()
  })

  it('an error is a message, not an exception', () => {
    for (const tex of ['\\frac{a', '\\nosuch', '}', '\\begin{align}', '{'.repeat(9000)]) {
      const result = renderMath(tex, false)!
      expect(result.html, tex.slice(0, 20)).toBeNull()
      expect(result.error, tex.slice(0, 20)).toBeTruthy()
      expect(result.error).not.toMatch(/\u0332|KaTeX parse error/)
    }
    expect(renderMath('x'.repeat(MAX_TEX_LENGTH + 1), false)).toEqual({ html: null, error: null })
  })

  it('a recursive or expanding macro ends soon', () => {
    const start = performance.now()
    expect(renderMath('\\def\\a{\\a\\a}\\a', false)!.html).toBeNull()
    expect(renderMath('\\def\\a{xx}\\def\\b{\\a\\a\\a\\a}\\def\\c{\\b\\b\\b\\b\\b\\b\\b\\b}' + '\\c'.repeat(200), false)!.html).toBeNull()
    expect(performance.now() - start).toBeLessThan(2000)
  })

  it('a definition stays in its formula', () => {
    expect(renderMath('\\gdef\\nuevo{y}\\nuevo', false)!.error).toBeNull()
    expect(renderMath('\\nuevo', false)!.html).toBeNull()
  })

  it('nothing is trusted: no links, images nor HTML; no huge size', () => {
    for (const tex of ['\\href{javascript:alert(1)}{x}', '\\includegraphics{https://a.b/c.png}', '\\htmlStyle{color:red}{x}', '\\url{https://a.b}']) {
      const { html } = renderMath(tex, false)!
      expect(html ?? '', tex).not.toMatch(/<a |<img|href=|src=|style="color:red/)
    }
    expect(renderMath('\\rule{9999em}{9999em}', false)!.html).not.toContain('9999em;')
  })

  it('keeps a bounded number of results', () => {
    const first = renderMath('cache_0', false)
    expect(renderMath('cache_0', false)).toBe(first)
    for (let i = 1; i < 700; i++) renderMath(`c_{${i}}`, false)
    expect(renderMath('cache_0', false)).not.toBe(first)
  })
})

describe('<nf-math>', () => {
  beforeAll(async () => { defineMathElement(); await loadKatex() })

  it('paints itself at once, and again when its attributes change', () => {
    const host = show('$x$')
    const el = host.querySelector('nf-math')!
    expect(el.querySelector('.katex')).not.toBeNull()
    el.setAttribute('data-tex', '\\frac{')
    expect(el.querySelector('.nf-math-error')!.textContent).toBe('$\\frac{$')
    expect((el.querySelector('.nf-math-error') as HTMLElement).title).not.toBe('')
    el.setAttribute('data-tex', '')
    expect(el.querySelector('.nf-math-empty')).not.toBeNull()
  })

  it('while it is edited, a half-typed formula keeps the last one that could be shown', () => {
    const el = show('$x$').querySelector('nf-math')!
    el.setAttribute('data-editing', '')
    el.setAttribute('data-tex', 'x+\\frac{')
    expect(el.querySelector('.katex')).not.toBeNull()
    el.removeAttribute('data-editing')
    expect(el.querySelector('.nf-math-error')).not.toBeNull()
  })

  it('never renders markup of the TeX as HTML', () => {
    const host = document.body.appendChild(document.createElement('div'))
    for (const tex of ['<img src=x onerror=alert(1)>', '\\text{<script>alert(1)</script>}', '\\frac{<b>']) {
      host.innerHTML = mathToHtml({ tex, delim: '$' })
      expect(host.querySelector('img, script, b'), tex).toBeNull()
    }
  })

  it('painted, it still reads back as its source', () => {
    const md = 'a $x^2$ b\n\n$$\ny\n$$\n\n- c $$z$$'
    const host = show(md)
    expect(host.querySelectorAll('.katex').length).toBe(3)
    expect(htmlToMarkdown(host.innerHTML)).toBe(md)
  })

  it('what is read from the page says the source, and it is painted again', () => {
    const host = show('a $x^2$ b')
    expect(withMathSources(mathElementsIn(host), () => host.textContent)).toBe('a $x^2$ b')
    expect(host.querySelector('.katex')).not.toBeNull()
  })

  it('copying a selection that cuts a formula takes it whole, as its source', () => {
    const host = show('uno $x^2$ dos')
    const range = document.createRange()
    range.setStart(host.querySelector('p')!.firstChild!, 2)
    range.setEnd(host.querySelector('.katex-html')!, 0)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    const data: Record<string, string> = {}
    const event = Object.assign(new Event('copy', { bubbles: true, cancelable: true }), { clipboardData: { setData: (t: string, v: string) => { data[t] = v } } })
    host.querySelector('p')!.dispatchEvent(event)
    expect(data['text/plain']).toBe('o $x^2$')
    expect(data['text/html']).toContain('data-tex="x^2"')
    expect(data['text/html']).not.toContain('katex')
    expect(event.defaultPrevented).toBe(true)
  })
})
