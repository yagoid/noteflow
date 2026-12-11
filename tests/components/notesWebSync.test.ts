import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
// The same transformation `npm --prefix docs run notes` applies (plain JS, shared on purpose).
import { COPIES, lf, toWebCopy } from '../../docs/scripts/notes-sync.mjs'

// The website's published notes (docs/, /notes/<slug>) are drawn with this app's Markdown → HTML
// renderer: src/lib/markdownHtml.ts and the pure modules it imports, copied to
// docs/src/notes/lib/. Changing one of them without regenerating leaves the web rendering notes
// the old way, so this fails until the copies are refreshed.

const ROOT = join(__dirname, '..', '..')
const APP = join(ROOT, 'src', 'lib')
const WEB = join(ROOT, 'docs', 'src', 'notes', 'lib')
const FIX = 'the web copy of the Markdown renderer is out of date with the app: run `npm --prefix docs run notes`'

describe('web copy of the Markdown renderer (docs/src/notes/lib)', () => {
  for (const [from, to] of Object.entries(COPIES as Record<string, string>)) {
    it(`docs/src/notes/lib/${to} matches src/lib/${from}`, () => {
      const expected = toWebCopy(from, readFileSync(join(APP, from), 'utf8')) as string
      let actual = ''
      try { actual = lf(readFileSync(join(WEB, to), 'utf8')) as string } catch { /* missing: reported below */ }
      expect(actual === expected, FIX).toBe(true)
    })
  }

  it('refuses modules that would not stay pure', () => {
    expect(() => toWebCopy('x.ts', "import { a } from 'react'\n")).toThrow(/package import/)
    expect(() => toWebCopy('x.ts', 'const m = await import("./kanban")\n')).toThrow(/dynamic import/)
    expect(() => toWebCopy('x.ts', "import { a } from './somethingNew'\n")).toThrow(/no web mapping/)
    expect(toWebCopy('drawing/drawingBlock.ts', "import { escapeHtml } from '../markdownInline'\n")).toContain("from './markdownInline'")
  })
})
