// Copies the app's Markdown → HTML renderer into the web, so the published notes (/notes/<slug>)
// are drawn with the very HTML the editor loads (tables with their widths, tasks, kanban…), and the
// pure modules of the sidebar's note rows (section map, line, peek, FLIP) and group guides.
//
// htmlFromMarkdown (src/lib/markdownHtml.ts) and what it imports are pure modules: no React, no
// DOM at load time (only htmlToMarkdown, which the web never calls, uses DOMParser). They are
// copied to docs/src/notes/lib/ with their relative imports rewritten (web-copy.mjs) and read at
// build time by docs/src/notes/load.ts. The app's test tests/components/notesWebSync.test.ts
// compares the copies with the app using this same table.
//
//   npm run notes         regenerate the copies
//   npm run notes:check   exit 1 if a copy is out of date with the app (pages.yml runs it)

import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { lf, rewriteCopy } from './web-copy.mjs'

/** app module (path under src/lib/) → its copy (docs/src/notes/lib/) */
export const COPIES = {
  'markdownHtml.ts': 'markdownHtml.ts',
  'markdownInline.ts': 'markdownInline.ts',
  'mathMarkdown.ts': 'mathMarkdown.ts',
  'kanban.ts': 'kanban.ts',
  'tableWidth.ts': 'tableWidth.ts',
  'drawing/drawingBlock.ts': 'drawingBlock.ts',
  'agentTasks.ts': 'agentTasks.ts',
  // Not part of the renderer: the sidebar's note rows (NoteSectionMap.tsx of the app) — the row
  // cap of the open note's cells ("+N"), the folded line's widths, where the peek floats and its
  // aim triangle, and the FLIP that unfolds the peek's cells out of the line.
  'sectionMap.ts': 'sectionMap.ts',
  'sectionLine.ts': 'sectionLine.ts',
  'sectionPeek.ts': 'sectionPeek.ts',
  'flip.ts': 'flip.ts',
  // The groups' "index with guides": where the open note's cursor sits on the guide and its timings.
  'sidebarGuides.ts': 'sidebarGuides.ts',
}

/** relative imports the copies may have, and where they point on the web side (one flat folder) */
export const IMPORTS = {
  './kanban': './kanban',
  './drawing/drawingBlock': './drawingBlock',
  './markdownInline': './markdownInline',
  '../markdownInline': './markdownInline',
  './mathMarkdown': './mathMarkdown',
  './tableWidth': './tableWidth',
  './agentTasks': './agentTasks',
}

export { lf }

/** The web copy of the app module `from` (a key of COPIES) whose source is `src`. */
export function toWebCopy(from, src) {
  const header =
    `// GENERATED — copied from src/lib/${from} by docs/scripts/notes-sync.mjs.\n` +
    `// Do not edit here: change the app's module and run \`npm run notes\` in docs/.\n\n`
  return rewriteCopy(from, src, { imports: IMPORTS, header, where: 'IMPORTS in docs/scripts/notes-sync.mjs' })
}

async function main() {
  const DOCS = join(dirname(fileURLToPath(import.meta.url)), '..')
  const APP_LIB = join(DOCS, '..', 'src', 'lib')
  const WEB_LIB = join(DOCS, 'src', 'notes', 'lib')
  const check = process.argv.includes('--check')
  const stale = []
  await mkdir(WEB_LIB, { recursive: true })
  for (const [from, to] of Object.entries(COPIES)) {
    const path = join(WEB_LIB, to)
    const content = toWebCopy(from, await readFile(join(APP_LIB, from), 'utf8'))
    let current = null
    try { current = lf(await readFile(path, 'utf8')) } catch { /* missing */ }
    if (current === content) continue
    if (check) { stale.push(relative(DOCS, path)); continue }
    await writeFile(path, content)
    console.log('wrote', relative(DOCS, path))
  }
  if (check) {
    if (stale.length) {
      console.error('Out of date with the app (run `npm run notes` in docs/):\n  ' + stale.join('\n  '))
      process.exit(1)
    }
    console.log('notes: the renderer copies are up to date')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
