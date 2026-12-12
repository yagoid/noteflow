import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
// The same transformation `npm --prefix docs run notes` applies (plain JS, shared on purpose).
import { COPIES, lf, toWebCopy } from '../../docs/scripts/notes-sync.mjs'
import * as appRail from '../../src/lib/taskProgress'
import * as webRail from '../../docs/src/notes/taskProgress'
import * as appGroupPeek from '../../src/lib/groupPeek'
import * as webGroupPeek from '../../docs/src/notes/groupPeek'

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

// The progress rail can't be a generated copy (the app's module takes a ProseMirror document), so
// the web ports its numbers and labels (docs/src/notes/taskProgress.ts): they must answer the same.
describe('web port of the checklist progress rail (docs/src/notes/taskProgress.ts)', () => {
  it('has the same constants', () => {
    for (const k of ['TASK_PROGRESS_MIN_TASKS', 'TASK_PROGRESS_OFFSET', 'TASK_PROGRESS_WIDTH', 'TASK_PROGRESS_MARGIN', 'TASK_PROGRESS_MIN_GUTTER'] as const) {
      expect(webRail[k], k).toBe(appRail[k])
    }
  })

  it('computes the same fit, room, fraction, label, percent, pop and tooltip split', () => {
    for (const px of [0, 40, 77, 78, 79, 120.6, 400]) {
      expect(webRail.fitsTaskProgressRail(px)).toBe(appRail.fitsTaskProgressRail(px))
      expect(webRail.taskProgressTipRoom(px)).toBe(appRail.taskProgressTipRoom(px))
    }
    for (const [done, total] of [[0, 0], [0, 3], [1, 3], [3, 3], [5, 3], [2, 8]]) {
      expect(webRail.taskProgressFraction(done, total)).toBe(appRail.taskProgressFraction(done, total))
      expect(webRail.taskProgressLabel(done, total)).toBe(appRail.taskProgressLabel(done, total))
      expect(webRail.taskProgressPercent(done, total)).toBe(appRail.taskProgressPercent(done, total))
    }
    for (const [prev, next] of [[undefined, 1], [0.5, 1], [1, 1], [0.2, 0.6]] as const) {
      expect(webRail.taskProgressShouldPop(prev, next)).toBe(appRail.taskProgressShouldPop(prev, next))
    }
    for (const t of ['{progress} tasks done · {percent}%', '{progress} · list complete', 'no placeholder']) {
      expect(webRail.splitProgressTemplate(t)).toEqual(appRail.splitProgressTemplate(t))
    }
  })
})

// The sidebar's peek engine, the note-switch motion and the group peek are ported by hand too (the
// app's are React components or import the app's stores and search): their timings and the group
// peek's pure helpers must stay the app's.
const timings = (file: string) => {
  const src = readFileSync(join(ROOT, file), 'utf8')
  return Object.fromEntries([...src.matchAll(/^const ([A-Z_]+) = (\d+)$/gm)].map((m) => [m[1], Number(m[2])]))
}

describe('web port of the sidebar peek engine (docs/src/notes/sectionPeekEngine.ts)', () => {
  it('uses the same delays and grace periods', () => {
    const app = timings('src/components/Sidebar/sectionPeekEngine.ts')
    expect(Object.keys(app).length).toBeGreaterThan(5)
    expect(timings('docs/src/notes/sectionPeekEngine.ts')).toEqual(app)
  })
})

describe('web port of the note-switch motion (docs/src/notes/noteSwitch.ts)', () => {
  it('uses the same duration and row cap as NoteSectionFlip.tsx', () => {
    const app = timings('src/components/Sidebar/NoteSectionFlip.tsx')
    expect(Object.keys(app).length).toBeGreaterThan(1)
    expect(timings('docs/src/notes/noteSwitch.ts')).toEqual(app)
  })
})

describe('web port of the group peek (docs/src/notes/groupPeek.ts)', () => {
  it('uses the same delays and width as GroupPeek.tsx', () => {
    const app = timings('src/components/Sidebar/GroupPeek.tsx')
    const web = timings('docs/src/notes/groupPeek.ts')
    expect(Object.keys(app).length).toBeGreaterThan(2)
    expect(Object.fromEntries(Object.keys(app).map((k) => [k, web[k]]))).toEqual(app)
  })

  it('places the peek and moves the selection as the app', () => {
    expect(webGroupPeek.GROUP_PEEK_GAP).toBe(appGroupPeek.GROUP_PEEK_GAP)
    expect(webGroupPeek.GROUP_PEEK_MARGIN).toBe(appGroupPeek.GROUP_PEEK_MARGIN)
    const viewports = [{ width: 1280, height: 800 }, { width: 520, height: 300 }, { width: 200, height: 120 }]
    for (const viewport of viewports) {
      for (const anchor of [{ top: 40, sidebarRight: 284 }, { top: 700, sidebarRight: 400 }, { top: -20, sidebarRight: 0 }]) {
        for (const size of [{ width: 248, height: 180 }, { width: 248, height: 600 }]) {
          expect(webGroupPeek.groupPeekPosition(anchor, size, viewport)).toEqual(appGroupPeek.groupPeekPosition(anchor, size, viewport))
        }
      }
    }
    for (const [index, length] of [[-1, 0], [-1, 3], [0, 3], [2, 3], [5, 3]]) {
      for (const delta of [1, -1] as const) {
        expect(webGroupPeek.moveGroupPeekSelection(index, delta, length)).toBe(appGroupPeek.moveGroupPeekSelection(index, delta, length))
      }
    }
  })
})
