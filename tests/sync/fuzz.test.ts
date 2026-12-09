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
//   $env:SYNC_FUZZ_GEN = 'full'       # classic | full: the shape of the scenarios (default full)
//   $env:SYNC_FUZZ_PHONE = 'none'     # new | old | mix | none: today's phone (the desktop's engine, default), the one it had
//                                     # before (legacy), half and half by seed, no phone. 'none' and 'new' are the strict criterion:
//                                     # signatures ending in phone-old say what the OLD phone did.
//   $env:SYNC_FUZZ_STRICT = 1         # fail the test when anything is violated or GitHub ≠ Cloud (inv7) (phase 2: must be 0)
//   npx vitest run tests/sync/fuzz.test.ts
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { campaign, formatCampaign, generate, type GenOptions } from './harness/fuzz'
import { runScenario, signatures } from './harness/scenario'
import type { Backend } from './harness/sim'
import { KNOWN, KNOWN_FULL } from './fuzz.known'

const N = Number(process.env.SYNC_FUZZ_SEQUENCES || 0)
const FIRST = Number(process.env.SYNC_FUZZ_SEED || 1)
const BACKENDS = (process.env.SYNC_FUZZ_BACKENDS || 'github,cloud').split(',') as Backend[]
const GEN: GenOptions = {
  gen: process.env.SYNC_FUZZ_GEN === 'classic' ? 'classic' : 'full',
  phone: (['old', 'new', 'mix', 'none'] as const).find((p) => p === process.env.SYNC_FUZZ_PHONE) ?? 'new',
}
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
  for (const [id, expected] of Object.entries(KNOWN_FULL)) {
    const [phone, seed] = id.split(' ')
    for (const backend of ['github', 'cloud'] as Backend[]) {
      it(`full scenario, phone ${phone}, seed ${seed} on ${backend}: ${expected[backend].length ? `known violations [${expected[backend].join(', ')}]` : 'no violation'}`, async () => {
        const outcome = await runScenario({ ...generate(Number(seed), { gen: 'full', phone: phone as GenOptions['phone'] }), backend })
        expect(signatures(outcome), outcome.report).toEqual(expected[backend])
      }, 120_000)
    }
  }
})

// SYNC_FUZZ_PIN=1,2,3 (with SYNC_FUZZ_GEN / SYNC_FUZZ_PHONE; unset = classic, new): writes what fuzz.known.ts should say for those seeds (run twice: it must not change).
describe('sync fuzz — pin (SYNC_FUZZ_PIN)', () => {
  it.skipIf(!process.env.SYNC_FUZZ_PIN)('writes the signatures of the given seeds', async () => {
    const lines: string[] = []
    const full = process.env.SYNC_FUZZ_GEN === 'full'
    const pinned: GenOptions = full ? GEN : { gen: 'classic', phone: GEN.phone === 'mix' ? 'new' : GEN.phone }
    for (const seed of String(process.env.SYNC_FUZZ_PIN).split(',').map(Number)) {
      const row: Record<string, string[]> = {}
      for (const backend of ['github', 'cloud'] as Backend[]) row[backend] = signatures(await runScenario({ ...generate(seed, pinned), backend }))
      lines.push(`  ${full ? `'${pinned.phone} ${seed}'` : seed}: ${JSON.stringify(row).replace(/"(github|cloud)":/g, ' $1: ').replace(/"/g, "'").replace(/}$/, ' }')},`)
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
      gen: GEN,
      shrinkPerSignature: Number(process.env.SYNC_FUZZ_SHRINK ?? 1),
      onProgress: (done, total) => {
        if (done % 25 === 0) fs.writeFileSync(`${out}.progress`, `${done}/${total} seeds, ${Math.round((Date.now() - started) / 1000)} s\n`)
      },
    })
    const text = `gen ${GEN.gen}, phone ${GEN.phone}\n${formatCampaign(res, { seeds })}\n\nelapsed: ${Math.round((Date.now() - started) / 1000)} s\n`
    fs.writeFileSync(out, text)
    const { minimal: _m, ...summary } = res
    void _m
    fs.writeFileSync(out.replace(/\.txt$/, '') + '.json', JSON.stringify({ first: FIRST, n: N, gen: GEN, ...summary }))
    // Strict: no violation, and GitHub = Cloud where they are compared (inv7).
    if (process.env.SYNC_FUZZ_STRICT) expect(Object.values(res.failed).reduce((a, b) => a + b, 0) + res.parity.diverged.length + res.parity.unlikeFailed.length, text).toBe(0)
  }, 24 * 3600_000)
})
