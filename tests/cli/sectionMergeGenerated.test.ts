// cli/noteflow.js carries the section merge transpiled from electron/sectionMerge.ts
// (its only source). Out of date → run: node scripts/gen-cli-section-merge.cjs
import { it, expect } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'

const require = createRequire(import.meta.url)
const gen = require('../../scripts/gen-cli-section-merge.cjs') as {
  generate: (source: string) => string
  locate: (cli: string) => [number, number]
  SOURCE: string
  CLI: string
}
const lf = (text: string) => text.replace(/\r\n/g, '\n')

it('the generated block of cli/noteflow.js is the transpiled electron/sectionMerge.ts', () => {
  const cli = lf(fs.readFileSync(gen.CLI, 'utf8'))
  const [start, end] = gen.locate(cli)
  expect(cli.slice(start, end) === gen.generate(fs.readFileSync(gen.SOURCE, 'utf8')), 'run node scripts/gen-cli-section-merge.cjs').toBe(true)
})

it('electron/sectionMerge.ts imports nothing (the CLI, the renderer and the phone take it alone)', () => {
  const source = lf(fs.readFileSync(gen.SOURCE, 'utf8'))
  expect(source).not.toMatch(/^\s*import\b/m)
  expect(source).not.toMatch(/\brequire\(|\bprocess\.|\bBuffer\b/)
})
