// Guardián de comandos Bash para subagentes de Claude Code (hook PreToolUse). Limita por el harness, y
// no por prosa, lo que pueden ejecutar los roles `tester` (solo la suite y leer su salida) y `reviewer`
// (solo lectura + comandos de verificación). No es una defensa contra un adversario sino una barrera
// contra un modelo que se desvía: lista blanca estricta y, en la duda, denegar.
//
//   node scripts/agent-bash-guard.mjs --role <rol>   → lee el JSON de PreToolUse por stdin
//
// Sale con 0 sin salida si permite (o si no hay rol o no es uno de ROLES: no es asunto suyo) y con 2 y el
// motivo por stderr si deniega. Sin `--role`, el rol sale de `agent_type` del stdin.
//
// Sin shebang a propósito: con core.autocrlf=true el checkout lo deja en CRLF y Vite (Vitest)
// no lo acepta al importar el módulo («Invalid or unexpected token»).
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROLES = ['tester', 'reviewer']

const EDIT_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit', 'MultiEdit'])

// ── Tokenizador ─────────────────────────────────────────────────────────────────────────────────

const deny = (reason) => ({ allowed: false, reason })

/**
 * Parte el comando en segmentos (por `&&`, `||`, `;`, `|` y salto de línea) y cada segmento en palabras,
 * respetando comillas simples y dobles. Devuelve `{ segments }` o `{ error }` si encuentra una
 * construcción del shell que el guardián no admite. Las redirecciones admitidas se descartan.
 */
function tokenize(command) {
  const s = command
  const segments = []
  let words = []
  let word = null
  let quote = null
  const pushWord = () => {
    if (word !== null) words.push(word)
    word = null
  }
  // Separador que abrió el segmento en curso (null = principio del comando).
  let opener = null
  // Cierra el segmento con el separador `sep` (null = fin del comando). Un segmento vacío solo se
  // tolera como línea en blanco o como `;` o salto de línea finales; devuelve false si no es el caso.
  const endSegment = (sep) => {
    pushWord()
    if (words.length === 0) {
      const afterStatement = opener === ';' || opener === '\n'
      if (sep === '\n' ? !(afterStatement || opener === null) : !(sep === null && afterStatement)) return false
      if (sep !== null) opener = '\n'
      return true
    }
    segments.push(words)
    words = []
    opener = sep
    return true
  }
  const EMPTY = { error: 'hay un segmento vacío entre separadores (`&&`, `||`, `;`, `|`)' }

  let i = 0
  while (i < s.length) {
    const c = s[i]
    const next = s[i + 1]

    if (quote === "'") {
      if (c === "'") quote = null
      else word += c
      i++
      continue
    }

    // Fuera de comillas simples: lo que el shell expande o ejecuta también entre comillas dobles.
    if (c === '`') return { error: 'las comillas invertidas (sustitución de comandos) no se permiten' }
    if (c === '$' && next === '(') return { error: 'la sustitución de comandos `$(…)` no se permite' }
    if ((c === '<' || c === '>') && next === '(') return { error: 'la sustitución de procesos `<(…)`/`>(…)` no se permite' }
    if (c === '<' && next === '<') return { error: 'los heredoc (`<<`) no se permiten' }
    // `{--fix,src}` se expande a dos argumentos que la lista blanca vería como uno.
    if (c === '{' || c === '}') return { error: 'las llaves (`{`, `}`) no se permiten fuera de comillas simples (el shell las expande)' }

    if (quote === '"') {
      if (c === '\\' && (next === '"' || next === '\\')) {
        word += next
        i += 2
        continue
      }
      if (c === '"') quote = null
      else word += c
      i++
      continue
    }

    // Fuera de cualquier comilla.
    if (c === "'" || c === '"') {
      quote = c
      word ??= ''
      i++
      continue
    }
    // `$'…'` admite `\'` dentro, y este tokenizador lo leería como fin de comilla.
    if (c === '$' && (next === "'" || next === '"')) return { error: "las comillas `$'…'` y `$\"…\"` no se permiten" }
    if (c === '\\') return { error: 'la barra invertida fuera de comillas no se permite (pon el argumento entre comillas)' }
    // Un comentario esconde al tokenizador las comillas que contenga; el shell las ignora.
    if (c === '#' && word === null) return { error: 'los comentarios (`#`) no se permiten' }
    if (c === ' ' || c === '\t' || c === '\r') {
      pushWord()
      i++
      continue
    }
    if (c === '\n' || c === ';') {
      if (!endSegment(c)) return EMPTY
      i++
      continue
    }
    if (c === '|') {
      if (!endSegment(next === '|' ? '||' : '|')) return EMPTY
      i += next === '|' ? 2 : 1
      continue
    }
    if (c === '&' && next === '&') {
      if (!endSegment('&&')) return EMPTY
      i += 2
      continue
    }
    if (c === '<') return { error: 'la redirección de entrada (`<`) no se permite' }
    if (c === '>' || (c === '&' && next === '>')) {
      const both = c === '&'
      let j = i + (both ? 2 : 1)
      if (s[j] === '>') j++
      while (s[j] === ' ' || s[j] === '\t') j++
      const m = /^(\/dev\/null|&[12])(?![^\s;|&])/.exec(s.slice(j))
      if (!m || (both && m[1] !== '/dev/null')) {
        return { error: 'la redirección de salida a un fichero no se permite (solo `2>&1`, `>/dev/null`, `2>/dev/null`, `&>/dev/null`)' }
      }
      // `2>…`: los dígitos pegados al `>` son el descriptor, no un argumento.
      if (!both && word !== null && /^\d+$/.test(word)) word = null
      else pushWord()
      i = j + m[1].length
      continue
    }
    if (c === '&') return { error: 'el `&` suelto (segundo plano) no se permite' }
    word = (word ?? '') + c
    i++
  }
  if (quote) return { error: 'hay una comilla sin cerrar' }
  if (!endSegment(null)) return EMPTY
  return { segments }
}

// ── Lista blanca ────────────────────────────────────────────────────────────────────────────────

const NPM_SCRIPTS = new Set(['test', 'lint', 'check:docs', 'check:dist-electron'])
const NPM_SCRIPTS_REVIEWER = new Set(['build', 'build:electron'])

const GIT_READ_ONLY = new Set([
  'status', 'diff', 'log', 'show', 'blame', 'ls-files', 'ls-tree', 'rev-parse', 'merge-base', 'grep',
  'shortlog', 'describe', 'cat-file', 'rev-list', 'for-each-ref', 'check-ignore',
])

// `git branch`: flags admitidos, y los que lo ponen en modo listado aunque lleve un argumento posicional
// (sin uno de estos, `git branch -v nombre` crea la rama).
const GIT_BRANCH_FLAGS = new Set([
  '--show-current', '-a', '--all', '-r', '--remotes', '-v', '-vv', '--list', '--contains', '--merged', '--no-merged',
])
const GIT_BRANCH_LIST_MODE = new Set(['--list', '--contains', '--merged', '--no-merged'])
const GIT_TAG_WRITE = new Set(['-d', '--delete', '-f', '--force', '-a', '-s', '-u', '-m', '-F', '-e', '--edit', '--create-reflog'])

const TEXT_FILTERS = new Set(['head', 'wc', 'cat', 'ls', 'grep', 'cut', 'tr', 'echo', 'pwd'])

const FIND_DENIED = new Set(['-delete', '-exec', '-execdir', '-ok', '-okdir', '-fls'])

/** `npm.cmd` → `npm`, solo para los tres que en Windows existen con ese sufijo. */
function baseName(name) {
  const m = /^(npm|npx|git)\.(?:cmd|exe)$/.exec(name)
  return m ? m[1] : name
}

const longName = (arg) => arg.split('=')[0]
/** `-x` o un grupo de flags cortos (`-xy`), no `--largo`. */
const isShort = (arg) => /^-[^-]/.test(arg)

const VITEST_REPORTERS = new Set([
  'default', 'verbose', 'dot', 'basic', 'json', 'tap', 'tap-flat', 'junit', 'github-actions', 'hanging-process',
])

/** Argumentos de vitest y eslint (directos o tras `npm … --`) que escriben, ejecutan otro código o no terminan. */
function runnerArgProblem(args) {
  for (let k = 0; k < args.length; k++) {
    const arg = args[k]
    if (isShort(arg)) {
      // También agrupados (`-wu`) o con el valor pegado (`-ofichero`). `-c` carga otra configuración.
      if (/^-[A-Za-z]*[uwoc]/.test(arg)) return arg
      continue
    }
    const name = longName(arg)
    if (['--update', '--watch', '--ui', '--fix', '--standalone', '--init', '--prune-suppressions', '--mcp'].includes(name)) return arg
    if (/^--(fix-|outputFile|output-file|coverage|api|cache|inspect|config|suppress)/.test(name)) return arg
    if (/exec-?argv/i.test(name)) return arg
    // Un reporter que no es de los incluidos es un módulo que vitest carga y ejecuta.
    if (name === '--reporter') {
      const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : args[++k]
      if (!VITEST_REPORTERS.has(value)) return `--reporter ${value ?? ''}`.trim()
    }
  }
  return null
}

const argDenied = (cmd, arg) => deny(`\`${cmd}\` no admite el argumento \`${arg}\` (escribe en disco, ejecuta otro programa o no termina)`)

function checkNpm(role, args) {
  let script
  let rest
  if (args[0] === 'test') {
    script = 'test'
    rest = args.slice(1)
  } else if (args[0] === 'run' && args.length > 1) {
    script = args[1]
    rest = args.slice(2)
  } else {
    return deny(`\`${['npm', ...args.slice(0, 1)].join(' ')}\` no se permite: solo \`npm test\` y \`npm run <script>\` con los scripts de la lista`)
  }
  const ok = NPM_SCRIPTS.has(script) || (role === 'reviewer' && NPM_SCRIPTS_REVIEWER.has(script))
  if (!ok) return deny(`el script \`npm run ${script}\` no se permite para el rol ${role}`)
  if (rest.length === 0) return { allowed: true }
  // Antes del `--` los argumentos son de npm (`--prefix`, `--script-shell`, `--node-options`…).
  if (rest[0] !== '--') return deny(`tras \`npm run ${script}\` solo se admiten argumentos después de \`--\` (\`${rest[0]}\` sería una opción de npm)`)
  const bad = runnerArgProblem(rest.slice(1))
  return bad ? argDenied(`npm run ${script}`, bad) : { allowed: true }
}

function checkNpx(role, args) {
  const [tool, ...rest] = args
  if (tool === 'vitest') {
    if (rest[0] !== 'run') return deny('`npx vitest` solo se permite como `npx vitest run …` (sin `run` se queda en modo watch)')
    const bad = runnerArgProblem(rest.slice(1))
    return bad ? argDenied('npx vitest run', bad) : { allowed: true }
  }
  if (role === 'reviewer' && tool === 'tsc') {
    // tsc no distingue mayúsculas en sus opciones.
    const lower = rest.map((a) => a.toLowerCase())
    const at = lower.indexOf('--noemit')
    if (at === -1 || lower.includes('false')) return deny('`npx tsc` solo se permite con `--noEmit` (y sin ningún argumento `false`)')
    const TSC_DENIED = ['-w', '--watch', '--init', '--generatetrace', '--generatecpuprofile', '-b', '--build', '--incremental', '--tsbuildinfofile', '--clean']
    const bad = rest.find((a, k) => TSC_DENIED.includes(lower[k]))
    return bad ? argDenied('npx tsc', bad) : { allowed: true }
  }
  if (role === 'reviewer' && tool === 'eslint') {
    const bad = runnerArgProblem(rest)
    return bad ? argDenied('npx eslint', bad) : { allowed: true }
  }
  return deny(`\`npx ${tool ?? ''}\` no se permite para el rol ${role}`)
}

function checkGit(args) {
  let i = 0
  for (;;) {
    if (args[i] === '--no-pager') i += 1
    else if (args[i] === '-C' && args.length > i + 1) i += 2
    else break
  }
  const sub = args[i]
  const rest = args.slice(i + 1)
  if (sub === undefined) return deny('`git` sin subcomando no se permite')
  if (sub.startsWith('-')) return deny(`la opción global de git \`${sub}\` no se permite (solo \`--no-pager\` y \`-C <ruta>\`)`)
  if (sub === 'branch') {
    const flags = rest.filter((a) => a.startsWith('-')).map(longName)
    const listMode = flags.some((f) => GIT_BRANCH_LIST_MODE.has(f))
    const ok = flags.length > 0 && flags.every((f) => GIT_BRANCH_FLAGS.has(f)) && (listMode || flags.length === rest.length)
    if (!ok) return deny('`git branch` solo se permite para listar (`--show-current`, `-a`, `-r`, `-v`, `-vv`, `--list`, `--contains <ref>`, `--merged`, `--no-merged`)')
  } else if (sub === 'reflog') {
    const ok = rest[0] === undefined || rest[0] === 'show' || rest[0].startsWith('-')
    if (!ok || rest.some((a) => ['expire', 'delete', 'drop'].includes(a))) return deny('`git reflog` solo se permite sin subcomando o con `show`')
  } else if (sub === 'tag') {
    if (rest[0] !== '-l' && rest[0] !== '--list') return deny('`git tag` solo se permite como `git tag -l …` o `git tag --list …`')
    const bad = rest.find((a) => GIT_TAG_WRITE.has(longName(a)))
    if (bad) return argDenied('git tag', bad)
  } else if (sub === 'remote') {
    if (!(rest.length === 0 || (rest.length === 1 && rest[0] === '-v'))) return deny('`git remote` solo se permite sin argumentos o con `-v`')
  } else if (sub === 'stash') {
    if (rest[0] !== 'list') return deny('`git stash` solo se permite como `git stash list …`')
  } else if (!GIT_READ_ONLY.has(sub)) {
    return deny(`\`git ${sub}\` no se permite: solo git de lectura`)
  }
  // git acepta las opciones largas abreviadas (`--outp=f`): se deniegan los prefijos de estas tres.
  const abbreviates = (name, option, min) => name.length >= min && option.startsWith(name)
  for (const arg of rest) {
    const name = longName(arg)
    if (abbreviates(name, '--output', 4) || abbreviates(name, '--ext-diff', 5) || abbreviates(name, '--textconv', 7)) {
      return argDenied(`git ${sub}`, arg)
    }
    // `git grep -O<cmd>` abre los ficheros con un programa, también agrupado (`-nOecho`).
    if (sub === 'grep' && ((isShort(arg) && arg.includes('O')) || arg.startsWith('--op'))) return argDenied('git grep', arg)
  }
  return { allowed: true }
}

function checkSegment(role, words) {
  const [rawName, ...args] = words
  if (/^[A-Za-z_][A-Za-z0-9_]*\+?=/.test(rawName)) {
    return deny(`las asignaciones de entorno delante del comando (\`${rawName}\`) no se permiten`)
  }
  const name = baseName(rawName)

  if (name === 'cd') return args.length === 1 ? { allowed: true } : deny('`cd` solo se permite con un único argumento')
  if (name === 'npm') return checkNpm(role, args)
  if (name === 'npx') return checkNpx(role, args)
  if (name === 'git') return checkGit(args)
  if (name === 'true' || TEXT_FILTERS.has(name)) return { allowed: true }
  if (name === 'tail') {
    const bad = args.find((a) => (isShort(a) && /^-[A-Za-z0-9]*[fF]/.test(a)) || /^--(f|retry)/.test(a))
    return bad ? argDenied('tail', bad) : { allowed: true }
  }
  if (name === 'sort') {
    // `-o` y `--output` escriben; `--compress-program` ejecuta un programa. Por prefijo: admite abreviadas.
    const bad = args.find((a) => (isShort(a) && /^-[A-Za-z]*o/.test(a)) || /^--(o|co)/.test(a))
    return bad ? argDenied('sort', bad) : { allowed: true }
  }
  if (name === 'uniq') {
    // El segundo argumento posicional de uniq es el fichero de salida.
    const bad = args.find((a) => !a.startsWith('-'))
    return bad === undefined ? { allowed: true } : deny('`uniq` solo se permite con flags, sin ficheros (léelo de una tubería)')
  }
  if (role === 'reviewer') {
    if (name === 'find') {
      const bad = args.find((a) => FIND_DENIED.has(a) || a.startsWith('-fprint'))
      return bad ? argDenied('find', bad) : { allowed: true }
    }
    if (name === 'diff') return { allowed: true }
  }
  return deny(`\`${rawName}\` no está en la lista de comandos permitidos para el rol ${role}`)
}

/**
 * Decide si `role` puede ejecutar `command` con la herramienta Bash.
 * @returns {{ allowed: boolean, reason?: string }}
 */
export function checkCommand(role, command) {
  if (!ROLES.includes(role)) return deny(`rol desconocido: ${String(role)}`)
  if (typeof command !== 'string' || !command.trim()) return deny('el comando está vacío')
  const parsed = tokenize(command.trim())
  if (parsed.error) return deny(parsed.error)
  for (const words of parsed.segments) {
    const result = checkSegment(role, words)
    if (!result.allowed) return result
  }
  return { allowed: true }
}

// ── Hook ────────────────────────────────────────────────────────────────────────────────────────

const ALLOWED_COMMON = '`cd <ruta>`; `npm test`, `npm run test|lint|check:docs|check:dist-electron` (argumentos solo tras `--`); `npx vitest run …`; '
  + 'git de lectura (`status`, `diff`, `log`, `show`, `blame`, `ls-files`, `ls-tree`, `rev-parse`, `rev-list`, `merge-base`, `grep`, `shortlog`, `describe`, `cat-file`, `for-each-ref`, `check-ignore`, `reflog [show]`, `tag -l`, `remote -v`, `stash list`, `branch` para listar); '
  + '`head`, `tail`, `wc`, `cat`, `ls`, `grep`, `cut`, `tr`, `echo`, `pwd`, `sort`, `uniq`, `true`'
const ALLOWED = {
  tester: ALLOWED_COMMON,
  reviewer: `${ALLOWED_COMMON}; \`npm run build|build:electron\`; \`npx tsc --noEmit …\`; \`npx eslint …\` (sin \`--fix\`); \`find\` (sin \`-exec\`/\`-delete\`); \`diff\``,
}

function denyMessage(role, reason) {
  return `Guardián de comandos (scripts/agent-bash-guard.mjs), rol ${role}: denegado, ${reason}.\n`
    + `Permitido para ${role}: ${ALLOWED[role]}. Se encadenan con \`&&\`, \`||\`, \`;\` y \`|\`; `
    + 'sin redirecciones a fichero, `$(…)`, llaves, segundo plano (tampoco `run_in_background`) ni variables de entorno delante. '
    + 'Para leer ficheros usa Read, Grep y Glob. Si la tarea necesita otra cosa, no busques un rodeo: dilo en tu respuesta.\n'
}

function roleFromArgs(argv) {
  const at = argv.indexOf('--role')
  if (at !== -1) return argv[at + 1]
  return argv.find((a) => a.startsWith('--role='))?.slice('--role='.length)
}

async function readStdin() {
  const chunks = []
  for await (const c of process.stdin) chunks.push(c)
  return Buffer.concat(chunks).toString('utf8')
}

async function runHook() {
  let payload = null
  try {
    payload = JSON.parse(await readStdin())
  } catch {
    // Sin payload: si hay rol válido por `--role`, se deniega más adelante (falla cerrado).
  }
  if (payload === null || typeof payload !== 'object') payload = null

  const role = roleFromArgs(process.argv.slice(2)) ?? payload?.agent_type
  if (!ROLES.includes(role)) return 0

  const fail = (reason) => {
    process.stderr.write(denyMessage(role, reason))
    return 2
  }
  const tool = payload?.tool_name
  if (typeof tool !== 'string') return fail('no se pudo leer la llamada a la herramienta (stdin ilegible)')
  if (EDIT_TOOLS.has(tool)) return fail(`el rol ${role} no edita ficheros (herramienta ${tool})`)
  if (tool !== 'Bash') return 0
  if (payload.tool_input?.run_in_background === true) return fail('el rol no lanza comandos en segundo plano (`run_in_background`)')
  const command = payload.tool_input?.command
  if (typeof command !== 'string') return fail('la llamada a Bash no trae `tool_input.command`')
  const result = checkCommand(role, command)
  return result.allowed ? 0 : fail(result.reason)
}

function samePath(a, b) {
  const n = (p) => path.resolve(p).replace(/\\/g, '/')
  return process.platform === 'win32' ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b)
}

const isMain = process.argv[1] && samePath(process.argv[1], fileURLToPath(import.meta.url))
if (isMain) process.exitCode = await runHook()
