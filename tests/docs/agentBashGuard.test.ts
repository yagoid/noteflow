// El guardián de comandos Bash de los subagentes (scripts/agent-bash-guard.mjs): tabla de comandos
// permitidos y denegados por rol, y el modo hook lanzado como proceso (códigos de salida y stderr).
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { checkCommand, ROLES } from '../../scripts/agent-bash-guard.mjs'

const SCRIPT = path.resolve(__dirname, '../../scripts/agent-bash-guard.mjs')

const BOTH = ['tester', 'reviewer']

const ALLOWED_BOTH = [
  'npm test',
  'npm test 2>&1 | tail -40',
  'npm test > /dev/null 2>&1',
  'npm test &>/dev/null',
  'npm test 2>/dev/null || echo rojo',
  'npm.cmd test',
  'npm run test',
  'npm run lint',
  'npm run check:docs',
  'npm run check:dist-electron',
  'npm test -- tests/docs -t "caso con espacios"',
  'cd "C:/x y" && npx vitest run tests/sync --maxWorkers=2',
  'npx vitest run',
  'npx vitest run tests/docs --reporter=dot --no-coverage',
  'git --no-pager diff --stat',
  'git status',
  'git -C "C:/x y" --no-pager log --oneline -5',
  'git diff HEAD -- src/a.ts | head -100',
  'git show HEAD:src/a.ts',
  'git branch --show-current',
  'git.exe ls-files',
  'git grep -n "foo" -- src',
  'grep "a > b; c" f',
  "grep 'a && b | c `d` $(e) <<' f",
  'grep -c "x" f | sort -n | uniq -c',
  'cat a.txt\nwc -l a.txt',
  'ls -la; pwd',
  'echo "no es & segundo plano"',
  'echo ""',
  'tail -n 20 salida.log',
  // Segmento vacío tolerado: `;` final y líneas en blanco.
  'npm test;',
  'npm test\n\nls',
  'npm test;\n\ngit status\n',
  'npm test || true',
  'true',
  "grep 'a{1,3} {x}' f",
  'npm test -- --reporter=verbose',
  'npm test -- --reporter dot tests/docs',
  'npx vitest run --reporter=json --reporter default',
  'npm run lint -- src/a.ts',
  // git de lectura ampliado.
  'git rev-list --count HEAD',
  'git for-each-ref refs/heads',
  'git check-ignore -v dist',
  'git reflog',
  'git reflog show -5',
  'git reflog -n 5',
  'git tag -l',
  'git tag --list "v2*"',
  'git remote',
  'git remote -v',
  'git stash list',
  'git stash list -p',
  'git branch -a',
  'git branch -vv',
  'git branch -r -v',
  'git branch --list "feat*"',
  'git branch --contains HEAD',
  'git branch --merged',
  'git branch --no-merged main',
  'git branch -a --contains=HEAD',
  // Solo se deniegan las abreviaturas reales de --output, --ext-diff y --textconv.
  'git diff --output-indicator-new=x',
  'git grep --extended-regexp "a|b"',
  'git log --text -1',
]

const ALLOWED_REVIEWER_ONLY = [
  'npm run build',
  'npm run build:electron',
  'npm run build 2>&1 | tail -20',
  'npx tsc --noEmit -p tsconfig.electron.json',
  'npx eslint src/a.ts scripts/b.mjs',
  'find . -name "*.ts" -newer package.json',
  'diff a.txt b.txt',
]

const DENIED_BOTH = [
  '',
  '   ',
  'npm install',
  'npm ci',
  'npm exec vitest',
  'npm run dev',
  'npm run dist',
  'npm run',
  'npm',
  'npm --prefix x test',
  'npm run lint -- --fix',
  'npm run lint -- --fix-type=problem',
  'npm run lint -- -o out.txt',
  'npm run lint -- --output-file=out.txt',
  'npm run lint -- --cache',
  'npm test -- -u',
  'npm test -- --watch',
  'npx vitest run -u',
  'npx vitest run --update',
  'npx vitest run -w',
  'npx vitest run -wu',
  'npx vitest run --watch=true',
  'npx vitest run --ui',
  'npx vitest run --outputFile=x.json',
  'npx vitest run --outputFile.json=x.json',
  'npx vitest run --coverage',
  'npx vitest run --coverage.enabled',
  'npx vitest run --api.port=1234',
  'npx vitest run --standalone',
  'npx vitest',
  'npx vitest watch',
  'npx --yes vitest run',
  'npx prettier --write .',
  'npx',
  'git checkout -- x',
  'git restore x',
  'git reset --hard',
  'git stash',
  'git clean -fd',
  'git add .',
  'git commit -m "x"',
  'git push',
  'git pull',
  'git fetch',
  'git merge x',
  'git rebase main',
  'git apply p.diff',
  'git worktree add ../w',
  'git config user.name x',
  'git tag v1',
  'git rm x',
  'git mv a b',
  'git branch',
  'git branch -D x',
  'git branch nueva',
  'git branch --show-current x',
  'git',
  'git --no-pager',
  'git -c core.pager=cat log',
  'git --git-dir=x status',
  'git diff --output=x',
  'git diff --outp=x',
  'git log -p --output x',
  'git diff --ext-diff',
  'git show --textconv',
  'git grep -Oless foo',
  'git grep --open-files-in-pager=less foo',
  'echo hola > src/a.ts',
  'echo hola >src/a.ts',
  'cat a >> b',
  'npm test 2> errores.log',
  'npm test &> salida.log',
  'npm test > /dev/null/../x',
  'npm test >/dev/nullx',
  'npm test >&3',
  'cat < a',
  'cat <<EOF\nhola\nEOF',
  'cat <(git status)',
  'npm test; rm -rf x',
  'npm test && node -e "require(\'fs\').rmSync(\'x\')"',
  'npm test `id`',
  'npm test $(id)',
  'echo "$(id)"',
  'echo "`id`"',
  'FOO=1 npm test',
  'npm test &',
  'npm test & npm run lint',
  'npm test |& tail',
  'npm test &&',
  'npm test ; ; ls',
  'npm test && && ls',
  'npm test | | tail',
  'npm test &&\nls',
  '; npm test',
  ';',
  '>/dev/null',
  // Expansión de llaves.
  'echo {--fix,src}',
  'git diff {--output=x,HEAD}',
  'sort {-o,f} f',
  'echo "{a,b}"',
  'git show stash@{0}',
  // npm: antes del `--` no hay argumentos.
  'npm test --prefix docs',
  'npm test tests/docs',
  'npm run test --script-shell=x',
  'npm run lint --node-options=--require=./x.js',
  'npm run lint --fix',
  // eslint (vía npm run lint).
  'npm run lint -- --suppress-all',
  'npm run lint -- --suppressions-location x',
  'npm run lint -- --prune-suppressions',
  'npm run lint -- --inspect-config',
  'npm run lint -- --mcp',
  'npm run lint -- -c otro.config.mjs',
  'npm run lint -- --config otro.config.mjs',
  // vitest.
  'npx vitest run --config otro.config.ts',
  'npx vitest run --config=otro.config.ts',
  'npx vitest run -c otro.config.ts',
  'npx vitest run --execArgv=--require=./x.js',
  'npx vitest run --poolOptions.forks.execArgv=--require=./x.js',
  'npx vitest run --reporter=./x.js',
  'npx vitest run --reporter ./x.js',
  'npx vitest run --reporter',
  'npx vitest run --reporter=html',
  'npm test -- --config otro.config.ts',
  'npm test -- --reporter=./x.js',
  // git.
  'git grep -nOecho foo',
  'git grep -lOrm foo',
  'git grep --op=less foo',
  'git diff --ou=x',
  'git diff --out x',
  'git diff --ext',
  'git show --textc',
  'git reflog expire --all',
  'git reflog delete HEAD@1',
  'git reflog drop',
  'git reflog main',
  'git tag',
  'git tag -d v1',
  'git tag -l -d v1',
  'git remote add x y',
  'git remote -v update',
  'git remote prune origin',
  'git stash pop',
  'git stash drop',
  'git stash -u',
  'git branch -v nueva',
  'git branch -a nueva',
  'git branch --list -D x',
  'git branch -m a b',
  'git branch --merged --delete x',
  'git branch -u origin/main',
  'git branch --set-upstream-to=origin/main',
  'git branch --unset-upstream',
  'git branch --edit-description',
  'git branch -f x HEAD',
  'git branch -c a b',
  'git rev-list --output=x HEAD',
  '&& npm test',
  'npm test ;; ls',
  '(npm test)',
  'sort -o a a',
  'sort -uo a a',
  'sort --output=a a',
  'sort --compress-program=x a',
  'uniq a b',
  'uniq -c a',
  'tail -f salida.log',
  'tail --follow salida.log',
  'cd',
  'cd a b',
  'sed -i s/a/b/ f',
  'bash -c "npm test"',
  'sh run.sh',
  'node scripts/x.js',
  'python x.py',
  'rm x',
  'mv a b',
  'cp a b',
  'awk "{print}" f',
  'tee out.txt',
  'git status | tee out.txt',
  'ls | xargs rm',
  'curl https://example.com',
  'powershell -Command ls',
  'cmd /c dir',
  'noteflow list',
  'gh pr list',
  './node_modules/.bin/vitest run',
  '/usr/bin/git status',
  'NPM test',
  'npm.bat test',
  'echo.exe hola',
  'echo "sin cerrar',
  "echo 'sin cerrar",
  'echo a\\ b',
  "echo $'a\\'' ; rm x ; '",
  "npm test # it's\nrm -rf x # it's",
  'time npm test',
]

const DENIED_TESTER_ONLY = [
  ...ALLOWED_REVIEWER_ONLY,
]

const DENIED_REVIEWER = [
  'npx tsc -b',
  'npx tsc',
  'npx tsc -p tsconfig.json',
  'npx tsc --noEmit false',
  'npx tsc --noEmit --watch',
  'npx tsc --noEmit --init',
  'npx tsc -b --noEmit',
  'npx tsc --build --noEmit',
  'npx tsc --noEmit --incremental',
  'npx tsc --noEmit --tsBuildInfoFile x',
  'npx tsc --noEmit --clean',
  'npx tsc --noEmit --noEmit false',
  'npx tsc --noEmit --skipLibCheck FALSE',
  'npx eslint {--fix,src}',
  'npx eslint --suppress-all src',
  'npx eslint --suppress-rule no-console src',
  'npx eslint --prune-suppressions src',
  'npx eslint --inspect-config',
  'npx eslint --mcp',
  'npx eslint -c otro.config.mjs src',
  'npx eslint --config=otro.config.mjs src',
  'npm run build --script-shell=x',
  'find . {-delete,-name} x',
  'npx eslint --fix src',
  'npx eslint --fix-dry-run src',
  'npx eslint src -o out.txt',
  'npx eslint src --output-file out.txt',
  'find . -delete',
  'find . -name "*.tmp" -exec rm {} ;',
  'find . -execdir rm {} +',
  'find . -ok rm {} ;',
  'find . -okdir rm {} ;',
  'find . -fprint out.txt',
  'find . -fprintf out.txt "%p"',
  'find . -fls out.txt',
]

describe('checkCommand', () => {
  it('admite solo los roles tester y reviewer', () => {
    expect(ROLES).toEqual(['tester', 'reviewer'])
    expect(checkCommand('implementer', 'npm test').allowed).toBe(false)
    expect(checkCommand(undefined, 'npm test').allowed).toBe(false)
  })

  for (const role of BOTH) {
    describe(`rol ${role}`, () => {
      it.each(ALLOWED_BOTH)('permite: %s', (command) => {
        expect(checkCommand(role, command)).toEqual({ allowed: true })
      })

      it.each(DENIED_BOTH)('deniega: %j', (command) => {
        const result = checkCommand(role, command)
        expect(result.allowed).toBe(false)
        expect(result.reason).toBeTruthy()
      })
    })
  }

  it.each(ALLOWED_REVIEWER_ONLY)('reviewer, permite: %s', (command) => {
    expect(checkCommand('reviewer', command)).toEqual({ allowed: true })
  })

  it.each(DENIED_TESTER_ONLY)('tester, deniega lo que es solo del reviewer: %s', (command) => {
    expect(checkCommand('tester', command).allowed).toBe(false)
  })

  it.each(DENIED_REVIEWER)('reviewer, deniega: %s', (command) => {
    expect(checkCommand('reviewer', command).allowed).toBe(false)
  })

  it('un solo segmento no permitido deniega todo y el motivo lo nombra', () => {
    const result = checkCommand('reviewer', 'git status && npm test | tail -5; rm -rf x')
    expect(result.allowed).toBe(false)
    expect(result.reason).toContain('rm')
  })

  it('no acepta un comando que no sea texto', () => {
    expect(checkCommand('tester', undefined).allowed).toBe(false)
    expect(checkCommand('tester', 42).allowed).toBe(false)
  })
})

describe('modo hook', () => {
  function hook(args: string[], input: string) {
    return spawnSync(process.execPath, [SCRIPT, ...args], { input, encoding: 'utf8' })
  }
  const bash = (command: unknown, extra: Record<string, unknown> = {}) =>
    JSON.stringify({ tool_name: 'Bash', tool_input: { command }, ...extra })

  it('permite: sale con 0 y sin salida', () => {
    const r = hook(['--role', 'tester'], bash('npm test 2>&1 | tail -40'))
    expect(r.status).toBe(0)
    expect(r.stdout).toBe('')
    expect(r.stderr).toBe('')
  })

  it('deniega: sale con 2 y dice el motivo y lo permitido', () => {
    const r = hook(['--role', 'tester'], bash('npm run build'))
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('npm run build')
    expect(r.stderr).toContain('Permitido para tester')
    expect(r.stderr).toContain('npx vitest run')
  })

  it('el mismo comando pasa con el rol que sí lo tiene', () => {
    expect(hook(['--role', 'reviewer'], bash('npm run build')).status).toBe(0)
    expect(hook(['--role=reviewer'], bash('npm run build')).status).toBe(0)
  })

  it.each(['Edit', 'Write', 'NotebookEdit', 'MultiEdit'])('deniega la herramienta %s con rol', (tool) => {
    const r = hook(['--role', 'reviewer'], JSON.stringify({ tool_name: tool, tool_input: { file_path: 'a.ts' } }))
    expect(r.status).toBe(2)
    expect(r.stderr).toContain(tool)
  })

  it('permite las demás herramientas', () => {
    const r = hook(['--role', 'tester'], JSON.stringify({ tool_name: 'Read', tool_input: { file_path: 'a.ts' } }))
    expect(r.status).toBe(0)
  })

  it('sin rol ni agent_type no es asunto suyo', () => {
    expect(hook([], bash('rm -rf x')).status).toBe(0)
    expect(hook([], JSON.stringify({ tool_name: 'Write', tool_input: { file_path: 'a.ts' } })).status).toBe(0)
    expect(hook([], 'basura').status).toBe(0)
  })

  it('un rol que no es de ROLES no es asunto suyo', () => {
    expect(hook(['--role', 'implementer'], bash('rm -rf x')).status).toBe(0)
    expect(hook([], bash('rm -rf x', { agent_type: 'implementer' })).status).toBe(0)
  })

  it('toma el rol de agent_type si no hay --role', () => {
    expect(hook([], bash('npm run build', { agent_type: 'reviewer' })).status).toBe(0)
    expect(hook([], bash('npm run build', { agent_type: 'tester' })).status).toBe(2)
    expect(hook([], bash('git stash', { agent_type: 'reviewer' })).status).toBe(2)
  })

  it('--role manda sobre agent_type', () => {
    expect(hook(['--role', 'tester'], bash('npm run build', { agent_type: 'reviewer' })).status).toBe(2)
  })

  it('deniega Bash en segundo plano aunque el comando esté permitido', () => {
    const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'npm test', run_in_background: true } })
    const r = hook(['--role', 'tester'], input)
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('run_in_background')
    const foreground = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'npm test', run_in_background: false } })
    expect(hook(['--role', 'tester'], foreground).status).toBe(0)
    expect(hook([], input).status).toBe(0)
  })

  it('falla cerrado: stdin ilegible o Bash sin comando, con rol válido', () => {
    for (const input of ['basura', '', 'null', '{}', JSON.stringify({ tool_name: 'Bash' }), bash(undefined), bash(7)]) {
      const r = hook(['--role', 'tester'], input)
      expect(r.status, input).toBe(2)
      expect(r.stderr).not.toBe('')
    }
  })
})
