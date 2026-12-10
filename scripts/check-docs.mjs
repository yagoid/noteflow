// Validador de la documentación para agentes (AGENTS.md, .agents/, la skill del CLI y los
// envoltorios de .codex/). Lo mecánico de `.agents/rules/docs-authoring.md` vive aquí: tamaños,
// índice, encabezados, anclas, rutas citadas, referencias «§», mapa de AGENTS.md, referencias de las
// skills, registros de decisión, `paths:` de las reglas, rutas a la documentación citadas desde el
// código, versión del CLI, roles y enlaces de .claude/. Cada error dice cómo arreglarlo.
//
//   node scripts/check-docs.mjs          → imprime los errores agrupados; sale con 1 si hay alguno
//   node scripts/check-docs.mjs --hook   → hook PostToolUse de Claude Code (lee el JSON de stdin)
//
// Sin shebang a propósito: con core.autocrlf=true el checkout lo deja en CRLF y Vite (Vitest)
// no lo acepta al importar el módulo («Invalid or unexpected token»).
// Solo usa fs/path (sin git) para poder probarlo sobre repos de fixture: `checkDocs({ root })`.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// ── Presupuestos ────────────────────────────────────────────────────────────────────────────────

// El primero que casa gana: los específicos van antes que los genéricos.
const BUDGETS = [
  { test: (f) => f === 'AGENTS.md', maxLines: 200, maxBytes: 24000 },
  // También en subcarpetas: trocear un tema en `.agents/context/<tema>/` no lo saca del presupuesto.
  { test: (f) => /^\.agents\/context\/.+\.md$/.test(f), maxLines: 500, maxBytes: 50000 },
  // La skill del CLI es un solo fichero que la app y `noteflow self-update` copian a los directorios de
  // skills del usuario: no puede repartirse en `references/`, así que tiene más bytes que las demás.
  { test: (f) => f === 'cli/noteflow-cli/SKILL.md', maxLines: 500, maxBytes: 40000 },
  // ≈ 5.000 tokens: lo que se carga entero al activar la skill; el detalle va en sus `references/`.
  { test: (f) => /^\.agents\/skills\/[^/]+\/SKILL\.md$/.test(f), maxLines: 500, maxBytes: 22000 },
  { test: (f) => /^\.agents\/skills\/[^/]+\/references\/[^/]+\.md$/.test(f), maxLines: 500, maxBytes: 50000 },
  { test: (f) => /^\.agents\/decisions\/.+\.md$/.test(f), maxLines: 40, maxBytes: 4000 },
  { test: (f) => /^\.agents\/roles\/[^/]+\.md$/.test(f), maxLines: 150 },
  { test: (f) => /^\.agents\/rules\/[^/]+\.md$/.test(f), maxLines: 60 },
]
const TOC_MIN_LINES = 100
const TOC_WINDOW = 40
const TOC_MIN_LINKS = 3

// Excepciones congeladas el 2026-12-10: los ficheros que ese día incumplían `budget`, `toc` o
// `headings`, con su tamaño de ese día como techo. NO se añaden entradas ni se suben techos: esta
// lista solo puede encoger (bajar un techo, quitar una regla o quitar una entrada).
// `scripts/docs-exceptions.json` es la copia editable y no puede ir por encima de esta foto.
export const FROZEN_EXCEPTIONS = {
  '.agents/context/ai.md': { maxLines: 1034, maxBytes: 101002, rules: ['budget', 'toc', 'headings'] },
  '.agents/context/architecture.md': { maxLines: 1097, maxBytes: 146539, rules: ['budget', 'toc'] },
  '.agents/context/monetization.md': { maxLines: 2678, maxBytes: 247535, rules: ['budget', 'toc'] },
  '.agents/context/note-format.md': { maxLines: 769, maxBytes: 69817, rules: ['budget', 'toc'] },
  '.agents/context/patterns.md': { maxLines: 8900, maxBytes: 858440, rules: ['budget', 'toc', 'headings'] },
  '.agents/context/release.md': { maxLines: 956, maxBytes: 74442, rules: ['budget', 'toc'] },
  '.agents/context/sync.md': { maxLines: 2220, maxBytes: 210162, rules: ['budget', 'toc', 'headings'] },
  '.agents/context/web.md': { maxLines: 766, maxBytes: 81713, rules: ['budget', 'toc'] },
  '.agents/skills/noteflow-features/SKILL.md': { maxLines: 3209, maxBytes: 269263, rules: ['budget', 'toc'] },
  'cli/noteflow-cli/SKILL.md': { maxLines: 652, maxBytes: 51304, rules: ['budget'] },
}
const EXEMPTABLE = ['budget', 'toc', 'headings']
const EXCEPTIONS_FILE = 'scripts/docs-exceptions.json'

const KNOWN_SKILLS = {
  'noteflow-features': '.agents/skills/noteflow-features/SKILL.md',
  'noteflow-cli': 'cli/noteflow-cli/SKILL.md',
}
const SECTION_REF_DIRS = ['.agents/context', '.agents/roles', '.agents/rules', '']

// Regla `paths`: salidas de build y directorios locales ignorados por git. Existen o no según la
// máquina (un checkout limpio, como el de la CI, no los tiene), así que citarlos no se comprueba.
const GENERATED_PREFIXES = ['dist', 'docs/dist', 'release', '.electron-dev', '.claude/worktrees']
// Regla `paths`: documentos que describen otro proyecto del repo con rutas relativas a él. La
// documentación de la web (web.md y sus hojas de `web/`, como el inventario) describe el sitio Astro de
// `docs/` y cita sus ficheros como `src/…` y `public/…` (relativos a `docs/`), así que sus rutas también
// se prueban desde ahí; siguen debiendo existir.
const docBaseDirs = (rel) => (rel === '.agents/context/web.md' || rel.startsWith('.agents/context/web/') ? ['docs'] : [])

// Regla `code-refs`: dónde se buscan rutas a la documentación citadas desde el código.
const CODE_DIRS = ['src', 'electron', 'cli', 'scripts', 'docs/src', '.github', 'tests']
const CODE_EXTS = new Set(['.ts', '.tsx', '.js', '.cjs', '.mjs', '.astro', '.yml', '.yaml', '.json', '.md', '.sh', '.ps1', '.cmd'])
// Llevan rutas de ejemplo a propósito (el validador y sus tests) o son su configuración: la lista de
// excepciones nombra ficheros de la documentación y ya la vigila la regla `exceptions`.
const CODE_SKIP = ['tests/docs/', 'scripts/check-docs.mjs', EXCEPTIONS_FILE]
// `~/.agents/skills/…` es el directorio de skills del usuario y `otro-repo/.agents/…` es de otro repo:
// solo cuenta una ruta que no va pegada a un nombre de directorio.
const CODE_REF_RE = /(?<![\w~-]\/)\.agents\/(?:context|decisions|skills|rules)\/[\w./-]*?\.md(?![\w-])/g

const GUIDE = '`.agents/rules/docs-authoring.md`'

// ── Utilidades ──────────────────────────────────────────────────────────────────────────────────

const toPosix = (p) => p.split(path.sep).join('/')
const normalizeEol = (s) => s.replace(/\r\n?/g, '\n')

function readText(abs) {
  return normalizeEol(fs.readFileSync(abs, 'utf8'))
}

function countLines(text) {
  if (text === '') return 0
  const n = text.split('\n').length
  return text.endsWith('\n') ? n - 1 : n
}

function exists(abs) {
  try {
    fs.statSync(abs)
    return true
  } catch {
    return false
  }
}

function listDir(abs) {
  try {
    return fs.readdirSync(abs, { withFileTypes: true })
  } catch {
    return []
  }
}

function walkMd(root, relDir, out) {
  for (const ent of listDir(path.join(root, relDir))) {
    const rel = relDir ? `${relDir}/${ent.name}` : ent.name
    if (ent.isDirectory()) walkMd(root, rel, out)
    else if (ent.isFile() && ent.name.endsWith('.md')) out.push(rel)
  }
}

/** Ficheros cubiertos, como rutas relativas con `/`. */
export function coveredFiles(root) {
  const files = []
  for (const f of ['AGENTS.md', 'CLAUDE.md', 'cli/noteflow-cli/SKILL.md']) {
    if (exists(path.join(root, f))) files.push(f)
  }
  walkMd(root, '.agents', files)
  for (const ent of listDir(path.join(root, '.codex/agents'))) {
    if (ent.isFile() && ent.name.endsWith('.toml')) files.push(`.codex/agents/${ent.name}`)
  }
  return files.sort()
}

// ── Análisis de un Markdown ─────────────────────────────────────────────────────────────────────

/** Quita el formato inline para obtener el texto que renderiza GitHub. */
function plainInline(s) {
  return s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`+/g, '')
    .replace(/\*+/g, '')
    .replace(/<[^>]+>/g, '')
    .trim()
}

/** Slug de encabezado como lo calcula GitHub (sin el sufijo de duplicados). */
export function githubSlug(text) {
  return plainInline(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-')
}

/** Normalización para comparar el texto de una referencia «§» con encabezados y etiquetas. */
function normRef(s) {
  return s
    .toLowerCase()
    .replace(/[*`"'«»“”‘’…]/g, '')
    .replace(/\.{3}/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Quita los spans de código inline (para buscar enlaces fuera de ellos). */
const stripInlineCode = (line) => line.replace(/(`+)[^`]*?\1/g, (m) => ' '.repeat(m.length))

function parseMarkdown(text) {
  const lines = text.split('\n')
  if (lines.length && lines[lines.length - 1] === '') lines.pop()
  let start = 0
  let frontmatter = null
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1)
    if (end > 0) {
      frontmatter = lines.slice(1, end)
      start = end + 1
    }
  }
  // body[i] = { n: número de línea (1-based), text } solo para líneas fuera de bloques de código
  const body = []
  let fence = null
  for (let i = start; i < lines.length; i++) {
    const line = lines[i]
    const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      // Cierra con la misma marca, al menos igual de larga y sin nada detrás.
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) fence = null
      continue
    }
    // Una valla de comillas invertidas no admite comillas invertidas detrás (CommonMark): «```` ``` ````»
    // al principio de una línea es código inline, no un bloque.
    if (m && !(m[1][0] === '`' && m[2].includes('`'))) {
      fence = m[1]
      continue
    }
    body.push({ n: i + 1, text: line })
  }
  const headings = []
  const counts = new Map()
  for (const { n, text: line } of body) {
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (!h) continue
    const base = githubSlug(h[2])
    const seen = counts.get(base) ?? 0
    counts.set(base, seen + 1)
    headings.push({ n, level: h[1].length, text: h[2], slug: seen ? `${base}-${seen}` : base })
  }
  return { lines, start, frontmatter, body, headings }
}

/** Etiquetas en negrita al principio de una viñeta o de un párrafo (`- **Etiqueta…**`). Una «§» no
 *  puede apuntar a ellas; solo sirven para sugerir que se conviertan en encabezado. */
function boldLabels(doc) {
  const labels = []
  for (const { text: line } of doc.body) {
    // La negrita puede seguir en la línea siguiente: entonces vale el resto de la línea.
    const b = /^\s*(?:(?:[-*+]|\d+[.)])\s+)?\*\*(.+?)(?:\*\*|$)/.exec(line)
    if (b) labels.push(b[1])
  }
  return labels
}

function frontmatterValue(fmLines, key) {
  if (!fmLines) return null
  for (const line of fmLines) {
    const m = new RegExp(`^${key}:\\s*(.*)$`).exec(line)
    if (!m) continue
    const raw = m[1].trim()
    if (raw.startsWith('"')) return unescapeBasic(raw.slice(1, raw.lastIndexOf('"')))
    if (raw.startsWith("'")) return raw.slice(1, raw.lastIndexOf("'")).replace(/''/g, "'")
    return raw
  }
  return null
}

function unescapeBasic(s) {
  return s.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, c) => {
    if (c[0] === 'u') return String.fromCharCode(parseInt(c.slice(1), 16))
    return { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\' }[c] ?? c
  })
}

function tomlString(text, key) {
  for (const line of text.split('\n')) {
    const m = new RegExp(`^\\s*${key}\\s*=\\s*(.*)$`).exec(line)
    if (!m) continue
    const raw = m[1].trim()
    if (raw.startsWith('"') && !raw.startsWith('"""')) {
      const body = /^"((?:[^"\\]|\\.)*)"/.exec(raw)
      return body ? unescapeBasic(body[1]) : null
    }
    if (raw.startsWith("'") && !raw.startsWith("'''")) {
      const body = /^'([^']*)'/.exec(raw)
      return body ? body[1] : null
    }
    return null
  }
  return null
}

// ── Validador ───────────────────────────────────────────────────────────────────────────────────

/**
 * Valida la documentación para agentes de `root`.
 * @param {{ root: string, frozenExceptions?: Record<string, {maxLines?: number, maxBytes?: number, rules: string[]}> }} opts
 * @returns {{ rule: string, file: string, line?: number, message: string }[]}
 */
export function checkDocs({ root, frozenExceptions = FROZEN_EXCEPTIONS }) {
  root = path.resolve(root)
  const errors = []
  const err = (rule, file, line, message) => {
    const e = { rule, file, message }
    if (line) e.line = line
    errors.push(e)
  }

  const files = coveredFiles(root)
  const cache = new Map()
  const loadDoc = (rel) => {
    if (!cache.has(rel)) {
      const abs = path.join(root, rel)
      if (!exists(abs) || !fs.statSync(abs).isFile()) cache.set(rel, null)
      else {
        const text = readText(abs)
        cache.set(rel, { text, ...parseMarkdown(text) })
      }
    }
    return cache.get(rel)
  }

  // Raíz del repo para la regla `paths`.
  const topDirs = new Set()
  const rootFiles = new Set()
  for (const ent of listDir(root)) {
    if (ent.name === 'node_modules' || ent.name === '.git') continue
    if (ent.isDirectory() || (ent.isSymbolicLink() && isDir(path.join(root, ent.name)))) topDirs.add(ent.name)
    else rootFiles.add(ent.name)
  }

  // ── Excepciones ──
  const exceptions = loadExceptions(root, err)
  const facts = new Map() // fichero → { budgetOk, tocOk, headingsOk, lines, bytes }
  const texts = new Map() // fichero cubierto → su texto
  const links = new Map() // fichero cubierto → rutas (relativas a la raíz) a las que enlaza

  for (const rel of files) {
    const abs = path.join(root, rel)
    const raw = readText(abs)
    texts.set(rel, raw)
    const lines = countLines(raw)
    const bytes = Buffer.byteLength(raw, 'utf8')
    const exc = exceptions.get(rel)
    const frozenEntry = frozenExceptions[rel]
    // Solo exime lo que exime a la vez el JSON y la foto congelada: una exención nueva no tiene efecto
    // (y checkExceptionsShrink la marca como error).
    const exempt = (rule) => Boolean(exc?.rules.includes(rule) && frozenEntry?.rules.includes(rule))
    const fact = { lines, bytes, budgetOk: true, tocOk: true, headingsOk: true }
    facts.set(rel, fact)

    // budget
    const budget = BUDGETS.find((b) => b.test(rel))
    if (budget) {
      const overLines = lines > budget.maxLines
      const overBytes = budget.maxBytes !== undefined && bytes > budget.maxBytes
      fact.budgetOk = !overLines && !overBytes
      if (exempt('budget')) {
        // El techo sale de la foto congelada; el JSON solo puede bajarlo.
        const capLines = minDefined(frozenEntry.maxLines ?? budget.maxLines, exc.maxLines)
        const capBytes = minDefined(frozenEntry.maxBytes ?? budget.maxBytes, exc.maxBytes)
        const growsLines = lines > capLines
        const growsBytes = capBytes !== undefined && bytes > capBytes
        if (growsLines || growsBytes) {
          const cap = [`${capLines} líneas`, capBytes !== undefined ? `${capBytes} bytes` : null].filter(Boolean).join(' / ')
          err('exceptions', rel, null,
            `${rel} creció por encima de su techo (${lines} líneas / ${bytes} bytes, techo ${cap}): retira lo obsoleto o parte el fichero; no subas el techo.`)
        }
      } else if (!fact.budgetOk) {
        const lim = [`${budget.maxLines} líneas`, budget.maxBytes !== undefined ? `${budget.maxBytes} bytes` : null].filter(Boolean).join(' y ')
        err('budget', rel, null,
          `${rel} tiene ${lines} líneas y ${bytes} bytes; el presupuesto es ${lim}. Parte el fichero por temas o retira lo obsoleto (guía en ${GUIDE}); no se admiten excepciones nuevas.`)
      }
    }

    if (!rel.endsWith('.md')) continue
    const doc = loadDoc(rel)

    // toc
    if (rel !== 'AGENTS.md' && lines > TOC_MIN_LINES) {
      const window = doc.lines.slice(doc.start, doc.start + TOC_WINDOW).join('\n')
      const tocLinks = (window.match(/\]\(#[^)\s]+\)/g) ?? []).length
      fact.tocOk = tocLinks >= TOC_MIN_LINKS
      if (!fact.tocOk && !exempt('toc')) {
        err('toc', rel, doc.start + 1,
          `${rel} tiene ${lines} líneas y le falta el índice: añade al principio (en sus primeras ${TOC_WINDOW} líneas tras el frontmatter) una lista de al menos ${TOC_MIN_LINKS} enlaces [Sección](#ancla) a sus secciones.`)
      }
    }

    // headings
    let prev = 0
    const headingErrors = []
    for (const h of doc.headings) {
      if (prev === 0 && h.level !== 1) {
        headingErrors.push([h.n, `el primer encabezado de ${rel} es de nivel ${h.level} ("${h.text}"): el documento debe empezar con un encabezado "# Título".`])
      } else if (prev !== 0 && h.level > prev + 1) {
        headingErrors.push([h.n, `el encabezado "${h.text}" salta de nivel ${prev} a ${h.level}: usa "${'#'.repeat(prev + 1)} " o añade el nivel intermedio.`])
      }
      prev = h.level
    }
    fact.headingsOk = headingErrors.length === 0
    if (!exempt('headings')) for (const [n, m] of headingErrors) err('headings', rel, n, m)

    // anchors
    const slugs = new Set(doc.headings.map((h) => h.slug))
    const linked = new Set()
    links.set(rel, linked)
    for (const { n, text: line } of doc.body) {
      const clean = stripInlineCode(line)
      for (const m of clean.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
        const target = m[1]
        if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue // http:, https:, mailto:…
        if (target.startsWith('#')) {
          const anchor = safeDecode(target.slice(1)).toLowerCase()
          if (!slugs.has(anchor)) {
            err('anchors', rel, n,
              `el enlace a "#${anchor}" no resuelve a ningún encabezado de ${rel}: corrige el ancla (slug de GitHub del encabezado: minúsculas, sin puntuación, espacios→guiones) o el encabezado.`)
          }
          continue
        }
        const filePart = safeDecode(target.split('#')[0].split('?')[0])
        if (!filePart) continue
        const resolved = filePart.startsWith('/') ? path.join(root, filePart) : path.join(path.dirname(path.join(root, rel)), filePart)
        linked.add(toPosix(path.relative(root, resolved)))
        if (!exists(resolved)) {
          err('anchors', rel, n,
            `el enlace relativo "${target}" no resuelve a ningún fichero (relativo a ${toPosix(path.dirname(rel)) || '.'}/): corrige la ruta o quita el enlace.`)
        }
      }
    }

    // paths
    for (const { n, text: line } of doc.body) {
      for (const m of line.matchAll(/(`+)([^`]+?)\1/g)) {
        const span = m[2].trim()
        const target = citedPath(span, topDirs, rootFiles)
        if (!target || isGenerated(target)) continue
        const bases = ['', path.dirname(rel), ...docBaseDirs(rel)]
        if (bases.some((b) => exists(path.join(root, b, target)))) continue
        err('paths', rel, n,
          `la ruta citada \`${span}\` no existe: corrígela a la ruta actual, o reescribe la cita sin comillas invertidas si nombra algo que ya no existe o es de otro repo.`)
      }
    }

    // section-refs
    checkSectionRefs(root, rel, doc, loadDoc, err)
  }

  checkExceptionsShrink(exceptions, facts, frozenExceptions, err)
  checkMap(root, loadDoc, err)
  checkReferences(root, loadDoc, err)
  checkDecisions(root, files, texts, links, loadDoc, err)
  checkRulePaths(root, loadDoc, err)
  checkCodeRefs(root, new Set(files), loadDoc, err)
  checkCliVersion(root, err)
  checkRoles(root, err)
  checkClaudeLinks(root, err)

  return errors
}

function isGenerated(rel) {
  const p = rel.replace(/\/+$/, '')
  return GENERATED_PREFIXES.some((g) => p === g || p.startsWith(`${g}/`))
}

function isDir(abs) {
  try {
    return fs.statSync(abs).isDirectory()
  } catch {
    return false
  }
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** Ruta a comprobar para un span entre comillas invertidas, o null si no parece una ruta del repo. */
function citedPath(span, topDirs, rootFiles) {
  if (/[\s*?<>{}$…]|\.\.\./.test(span)) return null
  let p = span.replace(/#.*$/, '').replace(/:\d+(?:-\d+)?$/, '')
  if (!p) return null
  if (rootFiles.has(p)) return p
  const parts = p.split(/[\\/]/)
  if (parts.length < 2 || !topDirs.has(parts[0])) return topDirs.has(p) ? p : null
  if (parts.some((s, i) => s === '' && i !== parts.length - 1)) return null // `a//b`
  if (!/^[\w.@+\-/\\ ()\[\]áéíóúñü]+$/i.test(p)) return null
  return p.replace(/\\/g, '/')
}

function minDefined(a, b) {
  if (a === undefined) return b
  if (b === undefined) return a
  return Math.min(a, b)
}

function loadExceptions(root, err) {
  const map = new Map()
  const abs = path.join(root, EXCEPTIONS_FILE)
  if (!exists(abs)) return map
  let data
  try {
    data = JSON.parse(readText(abs))
  } catch (e) {
    err('exceptions', EXCEPTIONS_FILE, null, `${EXCEPTIONS_FILE} no es JSON válido (${e.message}): corrige su sintaxis.`)
    return map
  }
  for (const [file, entry] of Object.entries(data?.files ?? {})) {
    const parsed = { maxLines: undefined, maxBytes: undefined, rules: [] }
    for (const key of ['maxLines', 'maxBytes']) {
      const v = entry?.[key]
      if (v === undefined) continue
      // Un valor que no es un entero ≥ 0 no puede ser techo: se rechaza y vale el congelado.
      if (Number.isInteger(v) && v >= 0) parsed[key] = v
      else {
        err('exceptions', EXCEPTIONS_FILE, null,
          `${file}: ${key} = ${JSON.stringify(v)} no es un entero ≥ 0: pon el tamaño actual del fichero (o un número menor) o quita la clave.`)
      }
    }
    if (Array.isArray(entry?.rules)) parsed.rules = entry.rules
    else err('exceptions', EXCEPTIONS_FILE, null, `${file}: "rules" debe ser una lista (p. ej. ["budget", "toc"]): corrige su entrada.`)
    map.set(file, parsed)
  }
  return map
}

function checkExceptionsShrink(exceptions, facts, frozen, err) {
  for (const [file, entry] of exceptions) {
    const frozenEntry = frozen[file]
    if (!frozenEntry) {
      err('exceptions', EXCEPTIONS_FILE, null,
        `${file} está en ${EXCEPTIONS_FILE} pero no en la foto congelada: no se admiten excepciones nuevas: haz que el fichero cumpla el presupuesto (parte o poda) y quita su entrada.`)
      continue
    }
    const budget = BUDGETS.find((b) => b.test(file))
    for (const rule of entry.rules) {
      if (!EXEMPTABLE.includes(rule)) {
        err('exceptions', EXCEPTIONS_FILE, null,
          `${file}: la regla "${rule}" no se puede eximir (solo ${EXEMPTABLE.join(', ')}): quítala de su entrada y arregla el fichero.`)
      } else if (!frozenEntry.rules.includes(rule)) {
        err('exceptions', EXCEPTIONS_FILE, null,
          `${file}: la regla "${rule}" no estaba exenta en la foto congelada: no se admiten exenciones nuevas; quítala de su entrada y arregla el fichero.`)
      }
    }
    const frozenLines = frozenEntry.maxLines ?? budget?.maxLines
    const frozenBytes = frozenEntry.maxBytes ?? budget?.maxBytes
    if (entry.maxLines !== undefined && frozenLines !== undefined && entry.maxLines > frozenLines) {
      err('exceptions', EXCEPTIONS_FILE, null,
        `${file}: maxLines ${entry.maxLines} supera el techo congelado (${frozenLines}): los techos solo bajan; déjalo en ${frozenLines} o menos y recorta el fichero.`)
    }
    if (entry.maxBytes !== undefined && (frozenBytes === undefined || entry.maxBytes > frozenBytes)) {
      err('exceptions', EXCEPTIONS_FILE, null,
        `${file}: maxBytes ${entry.maxBytes} supera el techo congelado (${frozenBytes ?? 'sin techo por bytes'}): los techos solo bajan; quita o baja maxBytes y recorta el fichero.`)
    }
    const fact = facts.get(file)
    if (!fact) {
      err('exceptions', EXCEPTIONS_FILE, null, `${file} está en ${EXCEPTIONS_FILE} pero ya no existe: quita su entrada.`)
      continue
    }
    const ok = { budget: fact.budgetOk, toc: fact.tocOk, headings: fact.headingsOk }
    const stillFailing = entry.rules.filter((r) => EXEMPTABLE.includes(r) && !ok[r])
    if (entry.rules.length && stillFailing.length === 0) {
      err('exceptions', EXCEPTIONS_FILE, null, `${file} ya cumple ${entry.rules.join(', ')}: quita su entrada de ${EXCEPTIONS_FILE}.`)
    } else {
      for (const r of entry.rules) {
        if (EXEMPTABLE.includes(r) && ok[r]) {
          err('exceptions', EXCEPTIONS_FILE, null, `${file} ya cumple "${r}": quita "${r}" de su entrada en ${EXCEPTIONS_FILE}.`)
        }
      }
    }
  }
}

// ── Referencias «§» ──

const SKIP = Symbol('skip')
const QUOTES = { '"': '"', '«': '»', '“': '”' }
// Una referencia sin comillas acaba en la primera puntuación que la cierra (o en código inline).
const UNQUOTED_STOP = /[,.;:()—|"«“…`]/

/** Ficheros nombrados en un trozo de línea, en orden: `x.md` (con o sin comillas invertidas),
 *  skills conocidas y, entre comillas invertidas, ficheros de otro tipo (`foo.test.ts`). */
function docCandidates(text) {
  const out = []
  for (const m of text.matchAll(/`([^`\s]+\.[A-Za-z0-9]+)`/g)) {
    out.push({ end: m.index + m[0].length, name: m[1], md: m[1].endsWith('.md') })
  }
  for (const m of text.replace(/`[^`]*`/g, (s) => ' '.repeat(s.length)).matchAll(/(?<![\w/.-])([\w.-]+\.md)\b/g)) {
    out.push({ end: m.index + m[0].length, name: m[1], md: true })
  }
  for (const name of Object.keys(KNOWN_SKILLS)) {
    const re = new RegExp(`(?<![\\w/.-])${name}(?![\\w/.-])`, 'g')
    for (const m of text.matchAll(re)) out.push({ end: m.index + m[0].length, skill: name })
  }
  return out.sort((a, b) => a.end - b.end)
}

function resolveDocName(root, rel, cand) {
  if (cand.skill) return KNOWN_SKILLS[cand.skill]
  const name = cand.name.replace(/\\/g, '/')
  if (name.includes('/')) {
    if (exists(path.join(root, name))) return name
    const fromDoc = toPosix(path.normalize(path.join(path.dirname(rel), name)))
    return exists(path.join(root, fromDoc)) ? fromDoc : null
  }
  for (const dir of SECTION_REF_DIRS) {
    const candidate = dir ? `${dir}/${name}` : name
    if (exists(path.join(root, candidate))) return candidate
  }
  return null
}

/** Texto de la referencia que empieza en `rest` (justo tras el `§` y sus espacios), o null. */
function readSectionRef(rest, nextLine) {
  const open = rest[0]
  if (QUOTES[open]) {
    const close = rest.indexOf(QUOTES[open], 1)
    if (close > 0) return rest.slice(1, close)
    // Título partido entre dos líneas: § "Cliente CLI⏎(headless)".
    const joined = `${rest} ${nextLine.replace(/^[\s>]*/, '').trim()}`
    const close2 = joined.indexOf(QUOTES[open], 1)
    return close2 > 0 ? joined.slice(1, close2) : null
  }
  if (open === '`') {
    const close = rest.indexOf('`', 1)
    return close > 0 ? rest.slice(1, close) : null
  }
  if (!/[\p{L}\p{N}]/u.test(open ?? '')) return null // «§» citado como signo, no como referencia
  const stop = rest.search(UNQUOTED_STOP)
  const text = stop >= 0 ? rest.slice(0, stop) : rest
  return text.trim().split(/\s+/).slice(0, 6).join(' ')
}

/** ¿Casa la referencia con alguno de los títulos `texts`? */
function refMatches(texts, refText) {
  const needle = normRef(refText)
  const norm = texts.map(normRef)
  const num = /^(\d+)(?:[–-]\d+)?$/.exec(needle)
  // `§ 4` (o `§ 2–8`): la sección numerada que empieza por ese número, no cualquier título con un 4.
  if (num) return norm.some((t) => new RegExp(`^${num[1]}(?!\\d)`).test(t))
  return norm.some((t) => t.includes(needle))
}

/** ¿Hay en `dest` un encabezado que case con la referencia? */
const sectionExists = (dest, refText) => refMatches(dest.headings.map((h) => plainInline(h.text)), refText)

/** Cómo arreglar una referencia § que no casa con ningún encabezado de los destinos `[ruta, doc]`. */
function sectionRefFix(dests, refText, otherwise) {
  const label = dests.find(([, d]) => refMatches(boldLabels(d), refText))
  if (label) {
    return `en ${label[0]} es una etiqueta en negrita, no un encabezado, y «§» solo apunta a encabezados: convierte esa etiqueta en encabezado \`###\` (o del nivel que le toque bajo su sección).`
  }
  return otherwise
}

function checkSectionRefs(root, rel, doc, loadDoc, err) {
  const bodyByLine = new Map(doc.body.map((b) => [b.n, b.text]))
  for (const { n, text: line } of doc.body) {
    let prevEnd = 0
    let prevTargets = null
    for (const m of line.matchAll(/§+/g)) {
      if (m[0].length > 1) continue // `§§` es otra cosa (p. ej. citar el signo)
      const next = bodyByLine.get(n + 1) ?? ''
      let rest = line.slice(m.index + 1).replace(/^\s+/, '')
      // `x.md` §⏎"Título": el título empieza en la línea siguiente.
      if (!rest) rest = next.replace(/^[\s>]*/, '')
      const refText = readSectionRef(rest, rest === line.slice(m.index + 1).replace(/^\s+/, '') ? next : '')
      if (!refText || !normRef(refText)) continue
      const between = line.slice(prevEnd, m.index)
      prevEnd = m.index + 1
      let cands = docCandidates(between)
      let targets
      if (cands.length) {
        targets = [cands[cands.length - 1]]
      } else if (prevTargets === SKIP) {
        continue
      } else if (prevTargets) {
        // `x.md` § "A"; … su § "B": la segunda puede ser del mismo documento o del propio fichero.
        targets = [...prevTargets, null]
      } else if (/^[\s>*-]*$/.test(line.slice(0, m.index))) {
        cands = docCandidates(bodyByLine.get(n - 1) ?? '')
        targets = cands.length ? [cands[cands.length - 1]] : [null]
      } else {
        targets = [null]
      }
      const resolved = []
      let skip = false
      for (const cand of targets) {
        if (cand === null) resolved.push(rel)
        else if (typeof cand === 'string') resolved.push(cand)
        else if (!cand.skill && !cand.md) skip = true // § de un fichero que no es Markdown (un test, un script)
        else {
          const r = resolveDocName(root, rel, cand)
          if (r) resolved.push(r)
          else skip = true // documento de otro repo o inexistente: no se comprueba
        }
      }
      prevTargets = skip ? SKIP : resolved
      if (skip || !resolved.length) continue
      const dests = resolved.map((r) => [r, loadDoc(r)]).filter(([, d]) => d)
      if (!dests.length || dests.some(([, d]) => sectionExists(d, refText))) continue
      err('section-refs', rel, n,
        `la referencia § "${refText}" no coincide con ningún encabezado de ${resolved[0]}: ${sectionRefFix(dests, refText,
          'corrígela al encabezado actual (o nombra el documento correcto antes del §); si la sección se movió o se partió, apunta a su nuevo sitio.')}`)
    }
  }
}

// ── Mapa de AGENTS.md ──

function checkMap(root, loadDoc, err) {
  const doc = loadDoc('AGENTS.md')
  if (!doc) return
  const heading = doc.headings.find((h) => h.level === 2 && /^mapa del proyecto/i.test(plainInline(h.text)))
  const contextFiles = []
  walkMd(root, '.agents/context', contextFiles) // con subcarpetas: cada documento tiene su fila
  if (!heading) {
    err('map', 'AGENTS.md', null, 'AGENTS.md no tiene la sección "## Mapa del proyecto": restaura la tabla del mapa con una fila por cada `.agents/context/*.md`.')
    return
  }
  const next = doc.headings.find((h) => h.n > heading.n && h.level <= 2)
  const rows = doc.body.filter((b) => b.n > heading.n && (!next || b.n < next.n) && b.text.trim().startsWith('|'))
  const cited = new Set()
  for (const { n, text } of rows) {
    // Solo rutas (con `/`): un nombre suelto como `agent.md` describe un fichero, no lo enlaza.
    for (const m of text.matchAll(/`([^`\s]*\/[^`\s]*\.md)`/g)) {
      cited.add(m[1])
      if (m[1].startsWith('.agents/decisions/')) {
        err('map', 'AGENTS.md', n, `el mapa cita el registro de decisión \`${m[1]}\`: los registros no van en el mapa; quítalo de la fila y cítalo desde el documento de contexto de su área.`)
      } else if (!exists(path.join(root, m[1]))) {
        err('map', 'AGENTS.md', n, `el mapa cita \`${m[1]}\`, que no existe: corrige la ruta o quita la fila.`)
      }
    }
  }
  for (const f of contextFiles) {
    if (!cited.has(f)) {
      err('map', 'AGENTS.md', heading.n, `\`${f}\` no está en el mapa de AGENTS.md: añade una fila con su tema, \`${f}\` y cuándo abrirlo.`)
    }
  }
  for (const e of listDir(path.join(root, '.agents/rules'))) {
    if (!e.isFile() || !e.name.endsWith('.md')) continue
    const f = `.agents/rules/${e.name}`
    if (!doc.text.includes(f)) {
      err('map', 'AGENTS.md', null, `\`${f}\` no se cita en AGENTS.md: añade una línea que diga cuándo leerla y cite \`${f}\`.`)
    }
  }
}

// ── Referencias de las skills ──

function checkReferences(root, loadDoc, err) {
  for (const skill of names(root, '.agents/skills', '', 'dir')) {
    const dir = `.agents/skills/${skill}/references`
    const skillRel = `.agents/skills/${skill}/SKILL.md`
    const entries = listDir(path.join(root, dir))
    if (!entries.length) continue
    // Enlaces Markdown a `references/<x>.md` (con o sin `./` y `#ancla`), fuera de código.
    const linked = new Set()
    const doc = loadDoc(skillRel)
    for (const { text: line } of doc?.body ?? []) {
      for (const m of stripInlineCode(line).matchAll(/\]\(\s*<?(?:\.\/)?references\/([^)\s#>/]+)(?:#[^)\s>]*)?>?(?:\s+"[^"]*")?\s*\)/g)) {
        linked.add(safeDecode(m[1]))
      }
    }
    for (const ent of entries) {
      const rel = `${dir}/${ent.name}`
      if (ent.isDirectory()) {
        err('references', rel, null,
          `\`${rel}/\` es una subcarpeta: las referencias de una skill van en un solo nivel; mueve sus ficheros a \`${dir}/\` y enlázalos desde ${skillRel}.`)
      } else if (!ent.name.endsWith('.md')) {
        err('references', rel, null,
          `\`${rel}\` no es Markdown: en \`${dir}/\` solo van ficheros .md; conviértelo o sácalo de la skill.`)
      } else if (!linked.has(ent.name)) {
        err('references', rel, null,
          `\`${rel}\` no está enlazada desde ${skillRel}: añade en ${skillRel} un enlace [Tema](references/${ent.name}) que diga cuándo leerla, o bórrala si ya no hace falta.`)
      }
    }
  }
}

// ── Registros de decisión ──

const DECISION_HEADINGS = ['Decisión', 'Motivo']

function checkDecisions(root, files, texts, links, loadDoc, err) {
  for (const rel of files) {
    if (!rel.startsWith('.agents/decisions/') || !rel.endsWith('.md')) continue
    const doc = loadDoc(rel)
    const h2 = new Set(doc.headings.filter((h) => h.level === 2).map((h) => normRef(plainInline(h.text))))
    for (const name of DECISION_HEADINGS) {
      if (!h2.has(normRef(name))) {
        err('decisions', rel, null,
          `${rel} no tiene el encabezado "## ${name}": un registro de decisión lleva "## Decisión" (qué se decidió) y "## Motivo" (por qué); añade el que falta.`)
      }
    }
    const cited = files.some((f) => f !== rel && (texts.get(f).includes(rel) || links.get(f)?.has(rel)))
    if (!cited) {
      err('decisions', rel, null,
        `${rel} no se cita desde ningún otro documento, así que nadie lo encuentra: cita \`${rel}\` desde el documento de contexto de su área (no desde el mapa de AGENTS.md), o bórralo si ya no rige.`)
    }
  }
}

// ── `paths:` de las reglas ──

/** Valores de una clave de frontmatter que es lista YAML (`- "x"`, `["x", "y"]`) o cadena con comas,
 *  con su número de línea en el fichero. */
function frontmatterList(fmLines, key) {
  if (!fmLines) return []
  const out = []
  const unquote = (s) => s.trim().replace(/^(["'])(.*)\1$/, '$2').trim()
  // Parte por comas salvo dentro de llaves: `src/*.{ts,tsx}` es un solo patrón.
  const push = (s, n) => {
    for (const v of s.split(/,(?![^{]*\})/)) if (unquote(v)) out.push({ value: unquote(v), n })
  }
  const i = fmLines.findIndex((l) => new RegExp(`^${key}:`).test(l))
  if (i < 0) return out
  const inline = fmLines[i].slice(key.length + 1).trim()
  if (inline) {
    const flow = /^\[(.*)\]$/.exec(inline)
    push(flow ? flow[1] : unquote(inline), i + 2)
    return out
  }
  for (let j = i + 1; j < fmLines.length; j++) {
    const item = /^\s+-\s+(.*)$/.exec(fmLines[j])
    if (item) push(unquote(item[1]), j + 2)
    else if (/^\S/.test(fmLines[j])) break
  }
  return out
}

function checkRulePaths(root, loadDoc, err) {
  for (const name of names(root, '.agents/rules', '.md')) {
    const rel = `.agents/rules/${name}.md`
    const doc = loadDoc(rel)
    for (const { value, n } of frontmatterList(doc?.frontmatter, 'paths')) {
      const pattern = value.replace(/^\.\//, '')
      const wild = pattern.search(/[*?{[]/)
      const prefix = wild < 0 ? pattern : pattern.slice(0, pattern.lastIndexOf('/', wild) + 1)
      if (!prefix || isGenerated(prefix) || exists(path.join(root, prefix))) continue
      err('rule-paths', rel, n,
        `el patrón "${value}" de paths: no casa con nada porque \`${prefix}\` no existe: corrígelo a la ruta actual o, si esa parte del repo ya no existe, quita el patrón (o la regla entera, si se queda sin ninguno).`)
    }
  }
}

// ── Rutas a la documentación citadas desde el código ──

function walkCode(root, relDir, out) {
  for (const ent of listDir(path.join(root, relDir))) {
    if (ent.name === 'node_modules') continue
    const rel = `${relDir}/${ent.name}`
    if (ent.isDirectory()) {
      if (!CODE_SKIP.includes(`${rel}/`)) walkCode(root, rel, out)
    } else if (ent.isFile() && CODE_EXTS.has(path.extname(ent.name)) && !CODE_SKIP.includes(rel)) {
      out.push(rel)
    }
  }
}

/** Quita el marcador de comentario del principio de una línea de código (`//`, ` * `, `#`, `<!--`). */
const stripCommentLead = (line) => line.replace(/^\s*(?:\/\/+|\/?\*+|#+|<!--|--|rem\b|::)?\s*/i, '')

function checkCodeRefs(root, covered, loadDoc, err) {
  const files = []
  for (const dir of CODE_DIRS) walkCode(root, dir, files)
  const moved = 'apunta el comentario a su nuevo sitio (la tabla del mapa de AGENTS.md dice qué fichero cubre cada tema).'
  for (const rel of files) {
    if (covered.has(rel)) continue // los documentos cubiertos ya pasan por `paths` y `section-refs`
    const raw = fs.readFileSync(path.join(root, rel), 'utf8')
    if (!raw.includes('.agents/')) continue
    const lines = normalizeEol(raw).split('\n')
    lines.forEach((line, i) => {
      if (!line.includes('.agents/')) return
      for (const m of line.matchAll(CODE_REF_RE)) {
        const target = m[0]
        const dest = loadDoc(target)
        if (!dest) {
          err('code-refs', rel, i + 1, `cita \`${target}\`, que no existe: ${moved}`)
          continue
        }
        const after = /^[`'"]?\s*§(?!§)\s*/.exec(line.slice(m.index + target.length))
        if (!after) continue
        let rest = line.slice(m.index + target.length + after[0].length)
        const next = stripCommentLead(lines[i + 1] ?? '')
        const sameLine = Boolean(rest)
        if (!rest) rest = next
        const refText = readSectionRef(rest, sameLine ? next : '')
        if (!refText || !normRef(refText) || sectionExists(dest, refText)) continue
        err('code-refs', rel, i + 1,
          `la referencia \`${target}\` § "${refText}" no coincide con ningún encabezado de ese fichero: ${sectionRefFix([[target, dest]], refText,
            `corrígela al encabezado actual; si la sección se movió o se partió, ${moved}`)}`)
      }
    })
  }
}

// ── Versión del CLI ──

function checkCliVersion(root, err) {
  const cliRel = 'cli/noteflow.js'
  const skillRel = 'cli/noteflow-cli/SKILL.md'
  const hasCli = exists(path.join(root, cliRel))
  const hasSkill = exists(path.join(root, skillRel))
  if (!hasCli && !hasSkill) return
  const fix = 'sube juntos la cabecera `// vX.Y.Z` y `CLI_VERSION` de cli/noteflow.js y el `version:` del frontmatter de cli/noteflow-cli/SKILL.md a la misma versión.'
  const cli = hasCli ? readText(path.join(root, cliRel)) : ''
  const header = /^\/\/ v(\d+\.\d+\.\d+)\b/m.exec(cli)?.[1] ?? null
  const constant = /^const CLI_VERSION = '([^']+)'/m.exec(cli)?.[1] ?? null
  const skill = hasSkill ? frontmatterValue(parseMarkdown(readText(path.join(root, skillRel))).frontmatter, 'version') : null
  const found = { [`${cliRel} (cabecera // v)`]: header, [`${cliRel} (CLI_VERSION)`]: constant, [`${skillRel} (version:)`]: skill }
  const missing = Object.entries(found).filter(([, v]) => !v).map(([k]) => k)
  if (missing.length) {
    err('cli-version', hasCli ? cliRel : skillRel, null, `no encuentro la versión en ${missing.join(', ')}: ${fix}`)
    return
  }
  if (new Set([header, constant, skill]).size > 1) {
    err('cli-version', cliRel, null, `las versiones del CLI no coinciden (cabecera ${header}, CLI_VERSION ${constant}, skill ${skill}): ${fix}`)
  }
}

// ── Roles ──

function names(root, dir, ext, kind) {
  return listDir(path.join(root, dir))
    .filter((e) => (kind === 'dir' ? e.isDirectory() || e.isSymbolicLink() : e.isFile()) && (!ext || e.name.endsWith(ext)))
    .map((e) => (ext ? e.name.slice(0, -ext.length) : e.name))
}

function checkRoles(root, err) {
  const roles = names(root, '.agents/roles', '.md')
  const codex = names(root, '.codex/agents', '.toml')
  for (const r of roles) {
    const roleRel = `.agents/roles/${r}.md`
    const tomlRel = `.codex/agents/${r}.toml`
    if (!codex.includes(r)) {
      err('role-description', roleRel, null, `falta \`${tomlRel}\`: crea el envoltorio de Codex con name = "${r}", la misma description que ${roleRel} y unas developer_instructions que manden leer ${roleRel}.`)
      continue
    }
    const fm = parseMarkdown(readText(path.join(root, roleRel))).frontmatter
    const mdDesc = frontmatterValue(fm, 'description')
    const tomlDesc = tomlString(readText(path.join(root, tomlRel)), 'description')
    if (mdDesc === null || tomlDesc === null) {
      err('role-description', mdDesc === null ? roleRel : tomlRel, null, `falta la description en ${mdDesc === null ? `el frontmatter de ${roleRel}` : tomlRel}: añádela, idéntica en ${roleRel} y ${tomlRel}.`)
    } else if (mdDesc !== tomlDesc) {
      err('role-description', tomlRel, null, `la description de ${tomlRel} no es idéntica a la de ${roleRel}: copia la del frontmatter de ${roleRel} (la fuente canónica) en ${tomlRel}.`)
    }
  }
  for (const r of codex) {
    if (!roles.includes(r)) {
      err('role-description', `.codex/agents/${r}.toml`, null, `\`.codex/agents/${r}.toml\` no tiene rol en \`.agents/roles/${r}.md\`: crea el rol o borra el envoltorio.`)
    }
  }
}

// ── Enlaces de .claude/ ──

function samePath(a, b) {
  const n = (p) => toPosix(path.resolve(p)).replace(/^[a-z]:/, (d) => d.toUpperCase())
  return process.platform === 'win32' ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b)
}

function linkProblem(linkAbs, targetAbs) {
  let st
  try {
    st = fs.lstatSync(linkAbs)
  } catch {
    return 'no existe'
  }
  if (st.isSymbolicLink()) {
    let real
    try {
      real = fs.realpathSync(linkAbs)
    } catch {
      return 'es un enlace roto'
    }
    if (samePath(real, fs.realpathSync(targetAbs))) return null
    if (fs.statSync(targetAbs).isFile() && fs.statSync(real).isFile() && readText(real) === readText(targetAbs)) return null
    return `apunta a ${toPosix(real)}`
  }
  // Checkout sin symlinks (core.symlinks=false): git deja un fichero con la ruta relativa del destino.
  if (st.isFile() && st.size < 1024) {
    const content = fs.readFileSync(linkAbs, 'utf8').trim()
    if (content && !content.includes('\n') && samePath(path.resolve(path.dirname(linkAbs), content), targetAbs)) return null
  }
  return st.isDirectory() ? 'es un directorio real, no un enlace' : 'es un fichero real, no un enlace'
}

function checkClaudeLinks(root, err) {
  const pairs = [
    ...names(root, '.agents/roles', '.md').map((r) => [`.claude/agents/${r}.md`, `.agents/roles/${r}.md`]),
    ...names(root, '.agents/skills', '', 'dir').map((s) => [`.claude/skills/${s}`, `.agents/skills/${s}`]),
    ...names(root, '.agents/rules', '.md').map((x) => [`.claude/rules/${x}.md`, `.agents/rules/${x}.md`]),
  ]
  for (const [link, target] of pairs) {
    const problem = linkProblem(path.join(root, link), path.join(root, target))
    if (!problem) continue
    const rel = toPosix(path.relative(path.dirname(path.join(root, link)), path.join(root, target)))
    err('claude-links', link, null,
      `\`${link}\` ${problem}: debe ser un enlace simbólico a \`${target}\`. Créalo con \`ln -s ${rel} ${link}\` (en Windows, \`mklink\`${link.startsWith('.claude/skills/') ? ' /D' : ''}) y commitéalo (modo 120000).`)
  }
}

// ── CLI / hook ──

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** Ruta comparable: `/` como separador y, en Windows (sistema de ficheros sin mayúsculas), en minúsculas. */
function normForCompare(p) {
  const posix = p.replace(/\\/g, '/').replace(/^\/([a-zA-Z])\//, '$1:/')
  return process.platform === 'win32' ? posix.toLowerCase() : posix
}

/** ¿Es `rel` (relativa a la raíz, con `/`) un fichero cuyo cambio debe revalidar la documentación? */
export function isWatchedPath(rel) {
  const r = canonicalDocPath(rel)
  if (['AGENTS.md', 'CLAUDE.md', 'cli/noteflow-cli/SKILL.md', 'cli/noteflow.js', EXCEPTIONS_FILE].some((f) => samePathKey(f, r))) return true
  return /^\.agents\/.+\.md$/i.test(r) || /^\.codex\/agents\/[^/]+\.toml$/i.test(r)
}

/** .claude/ enlaza a .agents/: editar por esa ruta es editar el canónico. */
function canonicalDocPath(rel) {
  return rel
    .replace(/^\.claude\/agents\//i, '.agents/roles/')
    .replace(/^\.claude\/(rules|context|skills)\//i, '.agents/$1/')
}

const samePathKey = (a, b) => normForCompare(a) === normForCompare(b)

/**
 * Errores que conciernen al fichero editado `rel` (relativa a la raíz, con `/`): los suyos, los que lo
 * nombran (p. ej. una referencia § colgante hacia él, o el mapa que no lo cita) y, para la lista de
 * excepciones y el CLI, los de `exceptions` y `cli-version`. Así otra sesión con documentos a medias
 * en el mismo árbol no bloquea a quien edita otro fichero.
 */
export function errorsForFile(errors, rel) {
  const target = canonicalDocPath(rel)
  const key = normForCompare(target)
  return errors.filter((e) =>
    samePathKey(e.file, target) ||
    normForCompare(e.message).includes(key) ||
    (samePathKey(target, EXCEPTIONS_FILE) && e.rule === 'exceptions') ||
    (samePathKey(target, 'cli/noteflow.js') && e.rule === 'cli-version'))
}

function formatErrors(errors) {
  const byFile = new Map()
  for (const e of errors) {
    if (!byFile.has(e.file)) byFile.set(e.file, [])
    byFile.get(e.file).push(e)
  }
  const out = []
  for (const [file, list] of [...byFile].sort(([a], [b]) => a.localeCompare(b))) {
    out.push(`\n${file}`)
    for (const e of list.sort((a, b) => (a.line ?? 0) - (b.line ?? 0))) {
      out.push(`  ${e.line ? `${e.line}: ` : ''}[${e.rule}] ${e.message}`)
    }
  }
  return out.join('\n')
}

async function readStdin() {
  const chunks = []
  for await (const c of process.stdin) chunks.push(c)
  return Buffer.concat(chunks).toString('utf8')
}

async function runHook() {
  let filePath
  try {
    filePath = JSON.parse(await readStdin())?.tool_input?.file_path
  } catch {
    return 0
  }
  if (typeof filePath !== 'string' || !filePath) return 0
  const rootPosix = toPosix(ROOT).replace(/\/$/, '')
  const filePosix = toPosix(path.resolve(ROOT, filePath))
  if (!normForCompare(filePosix).startsWith(`${normForCompare(rootPosix)}/`)) return 0
  const rel = filePosix.slice(rootPosix.length + 1)
  if (!isWatchedPath(rel)) return 0
  const errors = errorsForFile(checkDocs({ root: ROOT }), rel)
  if (!errors.length) return 0
  process.stderr.write(`Validador de la documentación (scripts/check-docs.mjs): ${errors.length} error(es) relacionados con ${rel}, el fichero que acabas de editar (los de otros ficheros no se muestran; \`npm run check:docs\` los lista todos). Arréglalos antes de seguir:${formatErrors(errors)}\n`)
  return 2
}

function runCli() {
  const t0 = performance.now()
  const errors = checkDocs({ root: ROOT })
  const ms = Math.round(performance.now() - t0)
  if (errors.length) {
    console.error(`check-docs: ${errors.length} error(es) en la documentación para agentes:${formatErrors(errors)}\n`)
    console.error(`Guía de autoría: ${GUIDE.replace(/`/g, '')}`)
    return 1
  }
  console.log(`check-docs: OK — ${coveredFiles(ROOT).length} ficheros revisados, sin errores (${ms} ms).`)
  return 0
}

const isMain = process.argv[1] && samePath(process.argv[1], fileURLToPath(import.meta.url))
if (isMain) {
  if (process.argv.includes('--hook')) process.exitCode = await runHook()
  else process.exitCode = runCli()
}
