// El validador de la documentación (scripts/check-docs.mjs) sobre repos de fixture en un directorio
// temporal: un caso por infracción, que comprueba la regla y que el mensaje dice cómo arreglarlo.
// Los enlaces de .claude/ se escriben como fichero-ruta (lo que deja git con core.symlinks=false).
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { checkDocs, errorsForFile, isWatchedPath } from '../../scripts/check-docs.mjs'
import { assertInsideTmp } from '../helpers/tmpGuard'

type DocError = { rule: string; file: string; line?: number; message: string }
type Frozen = Record<string, { maxLines?: number; maxBytes?: number; rules: string[] }>

const ROLE_DESC = 'Ejecuta una tarea de código y se autoverifica.'

const BASE: Record<string, string> = {
  'AGENTS.md': [
    '# Proyecto',
    '',
    'Guía de autoría: `.agents/rules/docs-authoring.md`. Código en `src/main.ts`.',
    '',
    '## Mapa del proyecto',
    '',
    '| Tema | Fichero |',
    '|---|---|',
    '| Arquitectura | `.agents/context/architecture.md` |',
    '| Producto | skill `noteflow-features` |',
    '',
    '## Reglas',
    '',
    '- Diseña con la skill `noteflow-features` § «Diseñar UI nueva».',
    '- Capas en `architecture.md` § "Capas"; ver [Reglas](#reglas).',
    '',
  ].join('\n'),
  'CLAUDE.md': '@AGENTS.md\n',
  'src/main.ts': 'export {}\n',
  '.agents/context/architecture.md': '# Arquitectura\n\n## Capas\n\nEl renderer no usa Node (§ "Capas").\n\n- **Etiqueta en negrita:** vale como destino.\n',
  '.agents/rules/docs-authoring.md': '# Guía de autoría\n\nTexto breve.\n',
  '.agents/roles/implementer.md': `---\nname: implementer\ndescription: "${ROLE_DESC}"\ntools: Read\n---\n\n# Implementador\n\nVe a \`AGENTS.md\` § "Reglas".\n`,
  '.agents/skills/noteflow-features/SKILL.md': '---\nname: noteflow-features\ndescription: x\n---\n\n# Features\n\n## Diseñar UI nueva\n\nTexto.\n',
  '.codex/agents/implementer.toml': `name = "implementer"\ndescription = "${ROLE_DESC}"\ndeveloper_instructions = """\nLee .agents/roles/implementer.md\n"""\n`,
  'cli/noteflow.js': "#!/usr/bin/env node\n'use strict'\n// v1.2.3 — marker\n\nconst CLI_VERSION = '1.2.3'\n",
  'cli/noteflow-cli/SKILL.md': '---\nname: noteflow-cli\ndescription: CLI\nversion: 1.2.3\n---\n\n# CLI\n\nTexto.\n',
  '.claude/agents/implementer.md': '../../.agents/roles/implementer.md',
  '.claude/rules/docs-authoring.md': '../../.agents/rules/docs-authoring.md',
  '.claude/skills/noteflow-features': '../../.agents/skills/noteflow-features',
  'scripts/docs-exceptions.json': '{ "files": {} }\n',
}

let tmp: string
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-docs-')) })
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }) })

/** Crea el repo de fixture con BASE + `overrides` (null = no crear ese fichero). */
function repo(overrides: Record<string, string | null> = {}, eol = '\n'): string {
  const files = { ...BASE, ...overrides }
  for (const [rel, content] of Object.entries(files)) {
    if (content === null) continue
    const abs = assertInsideTmp(path.join(tmp, rel), tmp)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, eol === '\n' ? content : content.replace(/\n/g, eol), 'utf8')
  }
  return tmp
}

const check = (root: string, frozenExceptions: Frozen = {}): DocError[] => checkDocs({ root, frozenExceptions })
const ofRule = (errors: DocError[], rule: string) => errors.filter((e) => e.rule === rule)

/** Documento de `n` líneas con índice, encabezados correctos y sin referencias. */
function longDoc(n: number, title = 'Largo'): string {
  const head = [`# ${title}`, '', '- [Uno](#uno)', '- [Dos](#dos)', '- [Tres](#tres)', '', '## Uno', '', '## Dos', '', '## Tres', '']
  const filler = Array.from({ length: n - head.length }, (_, i) => `Línea de relleno ${i}.`)
  return [...head, ...filler].join('\n') + '\n'
}

const withMapRow = (row: string) =>
  BASE['AGENTS.md'].replace('| Producto |', `${row}\n| Producto |`)

describe('checkDocs sobre un repo de fixture', () => {
  it('un repo que cumple todo no da errores', () => {
    expect(check(repo())).toEqual([])
  })

  it('tolera CRLF: el mismo repo con fines de línea de Windows tampoco da errores', () => {
    expect(check(repo({}, '\r\n'))).toEqual([])
  })

  it('budget: un fichero nuevo por encima del presupuesto', () => {
    const errors = check(repo({
      'AGENTS.md': withMapRow('| Grande | `.agents/context/big.md` |'),
      '.agents/context/big.md': longDoc(501),
    }))
    const [e] = ofRule(errors, 'budget')
    expect(e.file).toBe('.agents/context/big.md')
    expect(e.message).toMatch(/501 líneas/)
    expect(e.message).toMatch(/Parte el fichero por temas o retira lo obsoleto/)
  })

  it('budget: los roles tienen su propio techo de 150 líneas', () => {
    const role = BASE['.agents/roles/implementer.md'] + Array.from({ length: 150 }, (_, i) => `l${i}`).join('\n') + '\n'
    const errors = check(repo({ '.agents/roles/implementer.md': role }))
    expect(ofRule(errors, 'budget').map((e) => e.file)).toEqual(['.agents/roles/implementer.md'])
  })

  describe('exceptions', () => {
    const frozen: Frozen = { '.agents/context/big.md': { maxLines: 520, maxBytes: 20000, rules: ['budget'] } }
    const big = (lines: number, entry: object) => repo({
      'AGENTS.md': withMapRow('| Grande | `.agents/context/big.md` |'),
      '.agents/context/big.md': longDoc(lines),
      'scripts/docs-exceptions.json': JSON.stringify({ files: { '.agents/context/big.md': entry } }),
    })

    it('un fichero listado dentro de su techo no da errores', () => {
      expect(check(big(510, { maxLines: 520, maxBytes: 20000, rules: ['budget'] }), frozen)).toEqual([])
    })

    it('un fichero listado que crece por encima de su techo', () => {
      const errors = check(big(530, { maxLines: 520, maxBytes: 20000, rules: ['budget'] }), frozen)
      const [e] = ofRule(errors, 'exceptions')
      expect(e.message).toMatch(/creció por encima de su techo \(530 líneas/)
      expect(e.message).toMatch(/retira lo obsoleto o parte el fichero; no subas el techo/)
      expect(ofRule(errors, 'budget')).toEqual([])
    })

    it('una entrada nueva en la lista de excepciones', () => {
      const errors = check(big(510, { maxLines: 520, maxBytes: 20000, rules: ['budget'] }), {})
      const [e] = ofRule(errors, 'exceptions')
      expect(e.file).toBe('scripts/docs-exceptions.json')
      expect(e.message).toMatch(/no se admiten excepciones nuevas: haz que el fichero cumpla el presupuesto \(parte o poda\)/)
    })

    it('un techo por encima del congelado, o una regla exenta que no estaba congelada', () => {
      const errors = check(big(510, { maxLines: 600, maxBytes: 20000, rules: ['budget', 'toc'] }), frozen)
      const messages = ofRule(errors, 'exceptions').map((e) => e.message).join('\n')
      expect(messages).toMatch(/maxLines 600 supera el techo congelado \(520\): los techos solo bajan/)
      expect(messages).toMatch(/la regla "toc" no estaba exenta en la foto congelada/)
    })

    it('un fichero listado que ya cumple: quita la regla o la entrada', () => {
      const fixed = check(big(400, { maxLines: 520, maxBytes: 20000, rules: ['budget'] }), frozen)
      expect(ofRule(fixed, 'exceptions').map((e) => e.message)).toEqual([
        expect.stringMatching(/ya cumple budget: quita su entrada/),
      ])
      const frozenTwo: Frozen = { '.agents/context/big.md': { maxLines: 520, maxBytes: 20000, rules: ['budget', 'toc'] } }
      const partly = check(big(510, { maxLines: 520, maxBytes: 20000, rules: ['budget', 'toc'] }), frozenTwo)
      expect(ofRule(partly, 'exceptions').map((e) => e.message)).toEqual([
        expect.stringMatching(/ya cumple "toc": quita "toc" de su entrada/),
      ])
    })

    it('un techo que no es un entero ≥ 0 se rechaza y no anula el congelado', () => {
      for (const bad of [{}, 'x', -1, 1.5, null]) {
        const errors = check(big(530, { maxLines: bad, maxBytes: 20000, rules: ['budget'] }), frozen)
        const messages = ofRule(errors, 'exceptions').map((e) => e.message).join('\n')
        expect(messages, JSON.stringify(bad)).toMatch(/maxLines = .* no es un entero ≥ 0: pon el tamaño actual/)
        // Sigue mandando el techo congelado (520): 530 líneas es crecer.
        expect(messages, JSON.stringify(bad)).toMatch(/creció por encima de su techo \(530 líneas.*techo 520 líneas/)
      }
    })

    it('el techo efectivo es el menor entre el congelado y el JSON: el JSON no puede subirlo', () => {
      const above = check(big(530, { maxLines: 9999, maxBytes: 999999, rules: ['budget'] }), frozen)
      const messages = ofRule(above, 'exceptions').map((e) => e.message).join('\n')
      expect(messages).toMatch(/creció por encima de su techo \(530 líneas.*techo 520 líneas \/ 20000 bytes/)
      expect(messages).toMatch(/maxLines 9999 supera el techo congelado \(520\)/)
      // Bajarlo en el JSON sí cuenta: 510 líneas con techo 505 es crecer.
      const lowered = check(big(510, { maxLines: 505, maxBytes: 20000, rules: ['budget'] }), frozen)
      expect(ofRule(lowered, 'exceptions').map((e) => e.message)).toEqual([
        expect.stringMatching(/creció por encima de su techo \(510 líneas.*techo 505 líneas/),
      ])
    })
  })

  it('budget y map también cubren las subcarpetas de .agents/context/', () => {
    const errors = check(repo({ '.agents/context/sync/fusion.md': longDoc(501) }))
    expect(ofRule(errors, 'budget').map((e) => e.file)).toEqual(['.agents/context/sync/fusion.md'])
    expect(ofRule(errors, 'map').map((e) => e.message)).toEqual([
      expect.stringMatching(/`\.agents\/context\/sync\/fusion\.md` no está en el mapa/),
    ])
  })

  it('map: un documento de contexto fuera del mapa', () => {
    const errors = check(repo({ '.agents/context/huerfano.md': '# Huérfano\n' }))
    const [e] = ofRule(errors, 'map')
    expect(e.message).toMatch(/`\.agents\/context\/huerfano\.md` no está en el mapa/)
    expect(e.message).toMatch(/añade una fila/)
  })

  it('map: una entrada del mapa que no existe', () => {
    const errors = check(repo({ 'AGENTS.md': withMapRow('| Fantasma | `.agents/context/fantasma.md` |') }))
    const [e] = ofRule(errors, 'map')
    expect(e.message).toMatch(/cita `\.agents\/context\/fantasma\.md`, que no existe: corrige la ruta o quita la fila/)
  })

  it('map: una guía de .agents/rules/ que AGENTS.md no cita', () => {
    const errors = check(repo({ '.agents/rules/otra.md': '# Otra\n', '.claude/rules/otra.md': '../../.agents/rules/otra.md' }))
    expect(ofRule(errors, 'map').map((e) => e.message)).toEqual([
      expect.stringMatching(/`\.agents\/rules\/otra\.md` no se cita en AGENTS\.md: añade una línea/),
    ])
  })

  it('section-refs: una referencia § colgante', () => {
    const errors = check(repo({
      '.agents/context/architecture.md': BASE['.agents/context/architecture.md'] + '\nVer `AGENTS.md` § "Sección que no existe".\n',
    }))
    const [e] = ofRule(errors, 'section-refs')
    expect(e.file).toBe('.agents/context/architecture.md')
    expect(e.message).toMatch(/§ "Sección que no existe" no coincide con ningún encabezado de AGENTS\.md: corrígela/)
  })

  it('section-refs: § sin documento apunta al propio fichero; § de otro repo o de un fichero no Markdown se salta', () => {
    const errors = check(repo({
      '.agents/context/architecture.md': BASE['.agents/context/architecture.md'] +
        '\nVer § Capas, § «Etiqueta en negrita» y § "No existe aquí".\n' +
        'En el móvil, `roadmap.md` § "Lo que sea"; el test `tests/x.test.ts` § "describe del test".\n',
    }))
    expect(ofRule(errors, 'section-refs').map((e) => e.message)).toEqual([
      expect.stringMatching(/§ "No existe aquí" no coincide con ningún encabezado de \.agents\/context\/architecture\.md/),
    ])
  })

  it('paths: una ruta citada que no existe', () => {
    const errors = check(repo({
      '.agents/context/architecture.md': BASE['.agents/context/architecture.md'] +
        '\nEl IPC vive en `src/ipc.ts:12` y en `src/main.ts:3-9`; `noexiste/x.ts` y `src/<x>.ts` no se comprueban.\n',
    }))
    const [e] = ofRule(errors, 'paths')
    expect(ofRule(errors, 'paths')).toHaveLength(1)
    expect(e.message).toMatch(/`src\/ipc\.ts:12` no existe: corrígela a la ruta actual/)
  })

  it('paths: no mira dentro de bloques de código', () => {
    const errors = check(repo({
      '.agents/context/architecture.md': BASE['.agents/context/architecture.md'] + '\n```md\nver `src/nada.ts` § "Nada"\n```\n',
    }))
    expect(errors).toEqual([])
  })

  it('anchors: un enlace a un ancla que no existe y un enlace relativo roto', () => {
    const errors = check(repo({
      '.agents/context/architecture.md': BASE['.agents/context/architecture.md'] + '\nVer [capas](#capas), [nada](#nada) y [otro](./otro.md).\n',
    }))
    const messages = ofRule(errors, 'anchors').map((e) => e.message)
    expect(messages).toHaveLength(2)
    expect(messages[0]).toMatch(/"#nada" no resuelve a ningún encabezado .*: corrige el ancla/)
    expect(messages[1]).toMatch(/"\.\/otro\.md" no resuelve a ningún fichero.*: corrige la ruta o quita el enlace/)
  })

  it('anchors: slugs de GitHub con acentos, puntuación y duplicados', () => {
    const doc = '# Título\n\n## Qué es `x` — y por qué?\n\n## Repetido\n\n## Repetido\n\n[a](#qué-es-x--y-por-qué) [b](#repetido-1)\n'
    const errors = check(repo({ '.agents/context/architecture.md': doc }))
    expect(ofRule(errors, 'anchors')).toEqual([])
  })

  it('headings: un salto de nivel y un primer encabezado que no es #', () => {
    const errors = check(repo({
      '.agents/context/architecture.md': '# Arquitectura\n\n## Capas\n\n#### Salto\n',
      '.agents/rules/docs-authoring.md': '## Guía sin título\n',
    }))
    const messages = ofRule(errors, 'headings').map((e) => e.message)
    expect(messages).toEqual([
      expect.stringMatching(/"Salto" salta de nivel 2 a 4: usa "### "/),
      expect.stringMatching(/el primer encabezado de \.agents\/rules\/docs-authoring\.md es de nivel 2.*debe empezar con un encabezado "# Título"/),
    ])
  })

  it('toc: un documento de más de 100 líneas sin índice', () => {
    const doc = '# Largo\n\n## Uno\n\n' + Array.from({ length: 120 }, (_, i) => `Línea ${i}.`).join('\n') + '\n'
    const errors = check(repo({ 'AGENTS.md': withMapRow('| Largo | `.agents/context/largo.md` |'), '.agents/context/largo.md': doc }))
    const [e] = ofRule(errors, 'toc')
    expect(e.file).toBe('.agents/context/largo.md')
    expect(e.message).toMatch(/le falta el índice: añade al principio/)
    // Con índice, el mismo largo pasa.
    expect(check(repo({ 'AGENTS.md': withMapRow('| Largo | `.agents/context/largo.md` |'), '.agents/context/largo.md': longDoc(120) }))).toEqual([])
  })

  it('cli-version: versiones desiguales entre la cabecera, CLI_VERSION y la skill', () => {
    const errors = check(repo({ 'cli/noteflow-cli/SKILL.md': BASE['cli/noteflow-cli/SKILL.md'].replace('1.2.3', '1.2.4') }))
    const [e] = ofRule(errors, 'cli-version')
    expect(e.message).toMatch(/cabecera 1\.2\.3, CLI_VERSION 1\.2\.3, skill 1\.2\.4/)
    expect(e.message).toMatch(/sube juntos la cabecera/)
  })

  it('role-description: la description de un rol distinta entre .agents/roles y .codex/agents', () => {
    const errors = check(repo({ '.codex/agents/implementer.toml': BASE['.codex/agents/implementer.toml'].replace(ROLE_DESC, 'Otra cosa.') }))
    const [e] = ofRule(errors, 'role-description')
    expect(e.file).toBe('.codex/agents/implementer.toml')
    expect(e.message).toMatch(/no es idéntica .*copia la del frontmatter/)
  })

  it('role-description: un rol sin envoltorio de Codex', () => {
    const errors = check(repo({ '.codex/agents/implementer.toml': null }))
    expect(ofRule(errors, 'role-description').map((e) => e.message)).toEqual([
      expect.stringMatching(/falta `\.codex\/agents\/implementer\.toml`: crea el envoltorio/),
    ])
  })

  it('claude-links: un enlace de .claude ausente o que apunta a otro sitio', () => {
    const errors = check(repo({
      '.claude/agents/implementer.md': null,
      '.claude/rules/docs-authoring.md': '../../.agents/rules/otra.md',
    }))
    const links = ofRule(errors, 'claude-links')
    expect(links.map((e) => e.file)).toEqual(['.claude/agents/implementer.md', '.claude/rules/docs-authoring.md'])
    expect(links[0].message).toMatch(/no existe: debe ser un enlace simbólico a `\.agents\/roles\/implementer\.md`\. Créalo con/)
  })
})

describe('isWatchedPath (modo --hook)', () => {
  it('reconoce los ficheros cubiertos y los que alimentan reglas', () => {
    for (const p of ['AGENTS.md', '.agents/context/sync.md', '.agents/skills/noteflow-features/SKILL.md', 'cli/noteflow.js',
      'cli/noteflow-cli/SKILL.md', '.codex/agents/reviewer.toml', 'scripts/docs-exceptions.json', '.claude/agents/reviewer.md']) {
      expect(isWatchedPath(p), p).toBe(true)
    }
    for (const p of ['src/main.ts', 'README.md', 'docs/index.md', 'scripts/check-docs.mjs', 'electron/main.ts']) {
      expect(isWatchedPath(p), p).toBe(false)
    }
  })
})

describe('errorsForFile (modo --hook: solo los errores del fichero editado)', () => {
  // Dos sesiones en el mismo árbol: una deja web.md a medias; la otra edita architecture.md.
  const errors = [
    { rule: 'paths', file: '.agents/context/web.md', line: 3, message: 'la ruta citada `src/x.ts` no existe: corrígela.' },
    { rule: 'section-refs', file: '.agents/context/sync.md', line: 9, message: 'la referencia § "Capas" no coincide con ningún encabezado de .agents/context/architecture.md: corrígela.' },
    { rule: 'map', file: 'AGENTS.md', line: 50, message: '`.agents/context/nuevo.md` no está en el mapa de AGENTS.md: añade una fila.' },
    { rule: 'exceptions', file: '.agents/context/patterns.md', message: '.agents/context/patterns.md creció por encima de su techo.' },
    { rule: 'cli-version', file: 'cli/noteflow.js', message: 'las versiones del CLI no coinciden: sube juntos … cli/noteflow-cli/SKILL.md.' },
  ]
  const rules = (rel: string) => errorsForFile(errors, rel).map((e: DocError) => `${e.rule} ${e.file}`)

  it('deja los del propio fichero y los que lo nombran, no los de otra sesión', () => {
    expect(rules('.agents/context/architecture.md')).toEqual(['section-refs .agents/context/sync.md'])
    expect(rules('.agents/context/web.md')).toEqual(['paths .agents/context/web.md'])
    expect(rules('.agents/context/nuevo.md')).toEqual(['map AGENTS.md'])
    expect(rules('.agents/roles/implementer.md')).toEqual([])
  })

  it('la lista de excepciones arrastra los de exceptions; el CLI y su skill, los de cli-version', () => {
    expect(rules('scripts/docs-exceptions.json')).toEqual(['exceptions .agents/context/patterns.md'])
    expect(rules('cli/noteflow.js')).toEqual(['cli-version cli/noteflow.js'])
    expect(rules('cli/noteflow-cli/SKILL.md')).toEqual(['cli-version cli/noteflow.js'])
  })

  it('editar por el enlace de .claude/ cuenta como editar el canónico de .agents/', () => {
    expect(rules('.claude/context/web.md')).toEqual(['paths .agents/context/web.md'])
  })
})
