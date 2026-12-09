// Long run of the sync fuzz (tests/sync/fuzz.test.ts), split over several vitest processes.
//   node scripts/sync-fuzz.cjs [--seeds 10000] [--from 1] [--jobs 8] [--backends github,cloud] [--shrink 1] [--gen full|classic] [--phone new|old|mix|none] [--strict] [--out <dir>]
// --phone: today's phone (the desktop's engine, default), the old one (legacy), both half and half by seed, or none. The strict criterion is none and new.
// One report per slice in <out> (default <tmp>/noteflow-sync-harness/<from>-<seeds>) plus summary.json with the totals.
// Exit code 1 when a slice could not run, or with --strict when anything was violated or GitHub and Cloud ended
// differently where they are compared (inv7, counted apart in summary.json: parity), or a step ran on one backend
// and FAILED on the other (parity.unlikeFailed).
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : fallback
}
const seeds = Number(arg('seeds', 10000))
const from = Number(arg('from', 1))
const jobs = Math.max(1, Number(arg('jobs', Math.max(1, Math.floor(os.cpus().length / 2)))))
const backends = arg('backends', 'github,cloud')
const shrink = arg('shrink', '1')
const gen = arg('gen', 'full')
const phone = arg('phone', 'new')
const strict = process.argv.includes('--strict')
const out = path.resolve(arg('out', path.join(os.tmpdir(), 'noteflow-sync-harness', `${gen}-${phone}-${from}-${seeds}`)))
fs.mkdirSync(out, { recursive: true })

const SLICE = Math.max(1, Math.min(250, Math.ceil(seeds / jobs)))
const queue = []
for (let s = 0; s < seeds; s += SLICE) queue.push({ first: from + s, n: Math.min(SLICE, seeds - s) })
const total = queue.length
const broken = []
let done = 0

function runSlice(slice) {
  return new Promise((resolve) => {
    const report = path.join(out, `fuzz-${slice.first}-${slice.n}.txt`)
    // The vitest entry, not npx: no shell, so it also works with spaces in the path.
    const child = spawn(process.execPath, [path.join(path.dirname(require.resolve('vitest/package.json')), 'vitest.mjs'), 'run', 'tests/sync/fuzz.test.ts', '-t', 'long'], {
      cwd: path.resolve(__dirname, '..'),
      env: {
        ...process.env,
        SYNC_FUZZ_SEQUENCES: String(slice.n),
        SYNC_FUZZ_SEED: String(slice.first),
        SYNC_FUZZ_BACKENDS: backends,
        SYNC_FUZZ_SHRINK: shrink,
        SYNC_FUZZ_OUT: report,
        SYNC_FUZZ_GEN: gen,
        SYNC_FUZZ_PHONE: phone,
        SYNC_FUZZ_STRICT: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let text = ''
    child.stdout.on('data', (d) => { text += d })
    child.stderr.on('data', (d) => { text += d })
    child.on('close', (code) => {
      done++
      if (code !== 0) {
        broken.push(slice.first)
        fs.writeFileSync(`${report}.error.txt`, text)
      }
      console.log(`${done}/${total} slices (seeds ${slice.first}–${slice.first + slice.n - 1})${code ? ' — could not run' : ''}`)
      resolve()
    })
  })
}

async function worker() {
  for (let slice = queue.shift(); slice; slice = queue.shift()) await runSlice(slice)
}

Promise.all(Array.from({ length: jobs }, worker)).then(() => {
  const sum = { seeds, from, gen, phone, backends, kinds: {}, unmarked: {}, failed: {}, compatible: {}, orphans: {}, parity: { compared: 0, diverged: [], unlike: [], unlikeFailed: [] }, signatures: {}, brokenSlices: broken }
  const add = (into, counts) => { for (const [k, n] of Object.entries(counts || {})) into[k] = (into[k] || 0) + n }
  for (const f of fs.readdirSync(out).filter((n) => /^fuzz-\d+-\d+\.json$/.test(n))) {
    const r = JSON.parse(fs.readFileSync(path.join(out, f), 'utf8'))
    add(sum.failed, r.failed)
    add(sum.compatible, r.compatible)
    add(sum.orphans, r.orphans)
    add(sum.kinds, r.kinds)
    for (const [backend, list] of Object.entries(r.unmarked || {})) sum.unmarked[backend] = (sum.unmarked[backend] || 0) + list.length
    sum.parity.compared += r.parity.compared
    sum.parity.diverged.push(...r.parity.diverged)
    sum.parity.unlike.push(...(r.parity.unlike || []))
    sum.parity.unlikeFailed.push(...(r.parity.unlikeFailed || []))
    for (const [backend, bySignature] of Object.entries(r.failures || {})) {
      const row = (sum.signatures[backend] ||= {})
      for (const [signature, list] of Object.entries(bySignature)) {
        const entry = (row[signature] ||= { sequences: 0, firstSeeds: [] })
        entry.sequences += list.length
        entry.firstSeeds = [...entry.firstSeeds, ...list].sort((x, y) => x - y).slice(0, 5)
      }
    }
  }
  fs.writeFileSync(path.join(out, 'summary.json'), `${JSON.stringify(sum, null, 2)}\n`)
  console.log(JSON.stringify(sum, null, 2))
  const violations = Object.values(sum.failed).reduce((a, b) => a + b, 0)
  process.exit(broken.length || (strict && (violations || sum.parity.diverged.length || sum.parity.unlikeFailed.length)) ? 1 : 0)
})
