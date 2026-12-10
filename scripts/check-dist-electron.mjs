// Comprueba que `dist-electron/` (versionado: es lo que se empaqueta) coincide con lo que compila hoy
// `electron/`. Compila con el TypeScript del proyecto a un directorio temporal y compara fichero a
// fichero ignorando `\r`: tsc copia a los template literals de varias líneas el fin de línea que tenga
// el fuente en disco (CRLF en un worktree recién creado, LF en otros), y `dist-electron/** -text`
// (`.gitattributes`) guarda los bytes tal cual se commitearon, así que unos ficheros llevan CR
// (`ai/aiWorker.js`, `githubSync.js`) y otros no (ver `.agents/context/environment.md`).
// Todo lo que hay en `dist-electron/` sale de tsc: no hay ficheros copiados a mano, así que uno que
// tsc ya no emite es un resto que hay que borrar.
//
//   node scripts/check-dist-electron.mjs   → sale con 1 si falta, sobra o difiere algún fichero
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, 'dist-electron')
const FIX = 'ejecuta `npm run build` y commitea `dist-electron/`'

function listFiles(dir, base = dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name)
    if (ent.isDirectory()) listFiles(abs, base, out)
    else if (ent.isFile()) out.push(path.relative(base, abs).split(path.sep).join('/'))
  }
  return out
}

const withoutCr = (buf) => buf.toString('utf8').replace(/\r/g, '')

function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-dist-electron-'))
  try {
    const tsc = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc')
    const res = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.electron.json', '--outDir', tmp], {
      cwd: ROOT,
      encoding: 'utf8',
    })
    if (res.status !== 0) {
      process.stderr.write(`check-dist-electron: tsc falló al compilar electron/ (código ${res.status}):\n${res.stdout}${res.stderr}${res.error ? String(res.error) : ''}\n`)
      return 1
    }
    const emitted = listFiles(tmp).sort()
    const committed = fs.existsSync(DIST) ? listFiles(DIST).sort() : []
    const committedSet = new Set(committed)
    const emittedSet = new Set(emitted)
    const problems = []
    for (const f of emitted) {
      if (!committedSet.has(f)) problems.push(`falta dist-electron/${f}`)
      else if (withoutCr(fs.readFileSync(path.join(tmp, f))) !== withoutCr(fs.readFileSync(path.join(DIST, f)))) {
        problems.push(`dist-electron/${f} no coincide con lo que compila electron/`)
      }
    }
    for (const f of committed) {
      if (!emittedSet.has(f)) problems.push(`sobra dist-electron/${f}: tsc ya no lo emite (bórralo)`)
    }
    if (problems.length) {
      process.stderr.write(`check-dist-electron: dist-electron/ está desfasado (${problems.length}):\n${problems.map((p) => `  - ${p}`).join('\n')}\n→ ${FIX}.\n`)
      return 1
    }
    console.log(`check-dist-electron: OK — ${emitted.length} ficheros de dist-electron/ al día con electron/.`)
    return 0
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

process.exitCode = main()
