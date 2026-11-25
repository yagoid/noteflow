// Seeded fuzz of the sync engines (harness/fuzz.ts), in two sizes.
//
// SHORT (always, part of `npm test`): a few fixed seeds on both backends. The
// current code violates invariants on them; the exact set of violations per
// seed is pinned in KNOWN (fuzz.known.ts) — the suite stays green, a NEW
// violation fails it, and so does a fix (the entry must then be removed).
//
// LONG (only with SYNC_FUZZ_SEQUENCES): a campaign with shrinking and a report.
//   $env:SYNC_FUZZ_SEQUENCES = 2000   # seeds; each runs on every backend
//   $env:SYNC_FUZZ_SEED = 1000        # first seed (default 1)
//   $env:SYNC_FUZZ_BACKENDS = 'github,cloud'
//   $env:SYNC_FUZZ_SHRINK = 2         # failures shrunk per signature and backend (default 1; 0 = none)
//   $env:SYNC_FUZZ_OUT = '<file>'     # report (default: <tmp>/noteflow-sync-harness/fuzz-<seed>-<n>.txt)
//   $env:SYNC_FUZZ_STRICT = 1         # fail the test when anything is violated (phase 2: must be 0)
//   npx vitest run tests/sync/fuzz.test.ts
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { campaign, formatCampaign, generate } from './harness/fuzz'
import { runScenario, signatures } from './harness/scenario'
import type { Backend } from './harness/sim'
import { KNOWN } from './fuzz.known'

const N = Number(process.env.SYNC_FUZZ_SEQUENCES || 0)
const FIRST = Number(process.env.SYNC_FUZZ_SEED || 1)
const BACKENDS = (process.env.SYNC_FUZZ_BACKENDS || 'github,cloud').split(',') as Backend[]
const OUT_DIR = path.join(os.tmpdir(), 'noteflow-sync-harness')

describe('sync fuzz — short (fixed seeds)', () => {
  for (const [seedText, expected] of Object.entries(KNOWN)) {
    const seed = Number(seedText)
    for (const backend of ['github', 'cloud'] as Backend[]) {
      it(`seed ${seed} on ${backend}: ${expected[backend].length ? `known violations [${expected[backend].join(', ')}]` : 'no violation'}`, async () => {
        const outcome = await runScenario({ ...generate(seed), backend })
        expect(signatures(outcome), outcome.report).toEqual(expected[backend])
      }, 120_000)
    }
  }
})

// SYNC_FUZZ_PIN=1,2,3: writes what fuzz.known.ts should say for those seeds (run twice: it must not change).
describe('sync fuzz — pin (SYNC_FUZZ_PIN)', () => {
  it.skipIf(!process.env.SYNC_FUZZ_PIN)('writes the signatures of the given seeds', async () => {
    const lines: string[] = []
    for (const seed of String(process.env.SYNC_FUZZ_PIN).split(',').map(Number)) {
      const row: Record<string, string[]> = {}
      for (const backend of ['github', 'cloud'] as Backend[]) row[backend] = signatures(await runScenario({ ...generate(seed), backend }))
      lines.push(`  ${seed}: ${JSON.stringify(row).replace(/"(github|cloud)":/g, ' $1: ').replace(/"/g, "'").replace(/}$/, ' }')},`)
    }
    fs.mkdirSync(OUT_DIR, { recursive: true })
    fs.writeFileSync(path.join(OUT_DIR, 'known.txt'), `${lines.join('\n')}\n`)
  }, 3600_000)
})

describe('sync fuzz — long (SYNC_FUZZ_SEQUENCES)', () => {
  it.skipIf(N <= 0)(`${N} seeds from ${FIRST} on ${BACKENDS.join(' + ')}`, async () => {
    const seeds = Array.from({ length: N }, (_, i) => FIRST + i)
    const started = Date.now()
    const out = process.env.SYNC_FUZZ_OUT || path.join(OUT_DIR, `fuzz-${FIRST}-${N}.txt`)
    fs.mkdirSync(path.dirname(out), { recursive: true })
    const res = await campaign({
      seeds,
      backends: BACKENDS,
      shrinkPerSignature: Number(process.env.SYNC_FUZZ_SHRINK ?? 1),
      onProgress: (done, total) => {
        if (done % 25 === 0) fs.writeFileSync(`${out}.progress`, `${done}/${total} seeds, ${Math.round((Date.now() - started) / 1000)} s\n`)
      },
    })
    const text = `${formatCampaign(res, { seeds })}\n\nelapsed: ${Math.round((Date.now() - started) / 1000)} s\n`
    fs.writeFileSync(out, text)
    const { minimal: _m, ...summary } = res
    void _m
    fs.writeFileSync(out.replace(/\.txt$/, '') + '.json', JSON.stringify({ first: FIRST, n: N, ...summary }))
    if (process.env.SYNC_FUZZ_STRICT) expect(Object.values(res.failed).reduce((a, b) => a + b, 0), text).toBe(0)
  }, 24 * 3600_000)
})
