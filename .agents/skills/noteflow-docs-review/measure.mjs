// Medidas de la documentación para agentes (paso 1 de SKILL.md, en esta carpeta): tamaño y tokens por
// fichero (tokens ≈ caracteres/4, sin \r), ficheros que no caben en una lectura (más de 25.000 tokens
// o 256 KB), referencias «§» que resuelven, rutas citadas que faltan y referencias posicionales.
//
//   node measure.mjs <raíz-a-medir> <validador.mjs> [--rows]
//   (desde la raíz del repo: node .agents/skills/noteflow-docs-review/measure.mjs . scripts/check-docs.mjs)
//
// Imprime un JSON; --rows añade la fila de cada fichero. La resolución de referencias usa el validador
// que se le pase, sin la lista de excepciones congeladas: para comparar dos revisiones (o dos ramas),
// mide las dos con el mismo validador, el más reciente, y así «antes» y «después» siguen la misma regla.
// Sin shebang: ver la nota de scripts/check-docs.mjs.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

if (!process.argv[2] || !process.argv[3]) {
  console.error('uso: node measure.mjs <raíz-a-medir> <validador.mjs> [--rows]')
  process.exit(1)
}
const ROOT = path.resolve(process.argv[2])
const { checkDocs } = await import(pathToFileURL(path.resolve(process.argv[3])).href)

const files = []
const walk = (rel) => {
  const abs = path.join(ROOT, rel)
  if (!fs.existsSync(abs)) return
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const r = `${rel}/${e.name}`
    if (e.isDirectory()) walk(r)
    else if (e.name.endsWith('.md')) files.push(r)
  }
}
for (const f of ['AGENTS.md', 'CLAUDE.md', 'cli/noteflow-cli/SKILL.md']) if (fs.existsSync(path.join(ROOT, f))) files.push(f)
walk('.agents')
files.sort()

const rows = []
let refs = 0
let positional = 0
let pathSpans = 0
for (const f of files) {
  const text = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n?/g, '\n')
  const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
  const bytes = Buffer.byteLength(text)
  const chars = [...text].length
  const tokens = Math.round(chars / 4)
  rows.push({ f, lines, bytes, chars, tokens, fits: tokens <= 25000 && bytes <= 256000 })
  refs += (text.match(/§\s*(?:["«“`][^"»”`\n]+["»”`]|[\p{L}\p{N}])/gu) ?? []).length
  positional += (text.match(/\b(más abajo|justo debajo|la sección siguiente|abajo|arriba)\b/giu) ?? []).length
  pathSpans += (text.match(/`(?:\.agents|src|electron|cli|scripts|tests|docs|\.github|build)\/[^`\s]+`/g) ?? []).length
}
const errors = checkDocs({ root: ROOT, frozenExceptions: {} })
const by = (r) => errors.filter((e) => e.rule === r).length
const sum = (k, pred = () => true) => rows.filter(pred).reduce((a, r) => a + r[k], 0)
const ctx = (r) => r.f.startsWith('.agents/context/')
const out = {
  root: ROOT,
  files: rows.length,
  corpus: { lines: sum('lines'), bytes: sum('bytes'), tokens: sum('tokens') },
  context: { files: rows.filter(ctx).length, lines: sum('lines', ctx), bytes: sum('bytes', ctx), tokens: sum('tokens', ctx) },
  largest: [...rows].sort((a, b) => b.bytes - a.bytes).slice(0, 5).map((r) => `${r.f} ${r.lines}L ${r.bytes}B ${r.tokens}t`),
  notFitting: rows.filter((r) => !r.fits).map((r) => `${r.f} (${r.tokens} t, ${r.bytes} B)`),
  over500Lines: rows.filter((r) => r.lines > 500).length,
  over50KB: rows.filter((r) => r.bytes > 50000).length,
  agentsMd: rows.find((r) => r.f === 'AGENTS.md'),
  sectionRefs: { total: refs, unresolved: by('section-refs'), resolvedPct: refs ? Math.round((1 - by('section-refs') / refs) * 1000) / 10 : null },
  pathRefs: { spans: pathSpans, missing: by('paths') },
  positionalRefs: positional,
  validatorErrorsByRule: Object.fromEntries([...new Set(errors.map((e) => e.rule))].map((r) => [r, by(r)])),
}
if (process.argv.includes('--rows')) out.rows = rows
console.log(JSON.stringify(out, null, 2))
