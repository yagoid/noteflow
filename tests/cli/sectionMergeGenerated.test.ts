// cli/noteflow.js carries the pure merges transpiled from electron/sectionMerge.ts and
// electron/anchorMerge.ts (their only source). Out of date → run: node scripts/gen-cli-section-merge.cjs
import { it, expect } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'

const require = createRequire(import.meta.url)
const gen = require('../../scripts/gen-cli-section-merge.cjs') as {
  generate: (source: string, mod?: { source: string }) => string
  locate: (cli: string, mod?: { source: string }) => [number, number]
  MODULES: Array<{ source: string }>
  CLI: string
}
const lf = (text: string) => text.replace(/\r\n/g, '\n')

const read = (mod: { source: string }) => fs.readFileSync(path.resolve(path.dirname(gen.CLI), '..', mod.source), 'utf8')

for (const mod of gen.MODULES) {
  it(`the generated block of cli/noteflow.js is the transpiled ${mod.source}`, () => {
    const cli = lf(fs.readFileSync(gen.CLI, 'utf8'))
    const [start, end] = gen.locate(cli, mod)
    expect(cli.slice(start, end) === gen.generate(read(mod), mod), 'run node scripts/gen-cli-section-merge.cjs').toBe(true)
  })

  it(`${mod.source} imports nothing (the CLI, the renderer and the phone take it alone)`, () => {
    const source = lf(read(mod))
    expect(source).not.toMatch(/^\s*import\b/m)
    expect(source).not.toMatch(/\brequire\(|\bprocess\.|\bBuffer\b/)
  })
}
