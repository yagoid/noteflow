// La documentación para agentes del repo real pasa el validador (scripts/check-docs.mjs), regla a
// regla: si una falla, el diff del expect muestra los mensajes, y cada uno dice cómo arreglarlo.
// Lo mismo que `npm run check:docs`, dentro de `npm test` y de la CI.
import { describe, it, expect } from 'vitest'
import path from 'node:path'
import { checkDocs } from '../../scripts/check-docs.mjs'

type DocError = { rule: string; file: string; line?: number; message: string }

const root = path.resolve(__dirname, '../..')
const errors: DocError[] = checkDocs({ root })
const of = (rule: string) =>
  errors.filter((e) => e.rule === rule).map((e) => `${e.file}${e.line ? `:${e.line}` : ''} — ${e.message}`)

describe('documentación para agentes (scripts/check-docs.mjs)', () => {
  it('budget: cada fichero cabe en su presupuesto de líneas y bytes', () => {
    expect(of('budget')).toEqual([])
  })
  it('toc: los ficheros de más de 100 líneas tienen índice', () => {
    expect(of('toc')).toEqual([])
  })
  it('headings: empiezan en # y no saltan niveles', () => {
    expect(of('headings')).toEqual([])
  })
  it('anchors: los enlaces a anclas y a ficheros resuelven', () => {
    expect(of('anchors')).toEqual([])
  })
  it('paths: las rutas citadas entre comillas invertidas existen', () => {
    expect(of('paths')).toEqual([])
  })
  it('section-refs: las referencias § apuntan a un encabezado que existe', () => {
    expect(of('section-refs')).toEqual([])
  })
  it('map: el mapa de AGENTS.md cubre .agents/context/ y .agents/rules/ y solo cita ficheros que existen', () => {
    expect(of('map')).toEqual([])
  })
  it('references: cada referencia de una skill está en references/ (un nivel) y enlazada desde su SKILL.md', () => {
    expect(of('references')).toEqual([])
  })
  it('decisions: cada registro de decisión tiene "## Decisión" y "## Motivo" y se cita desde otro documento', () => {
    expect(of('decisions')).toEqual([])
  })
  it('rule-paths: los patrones paths: de las reglas apuntan a rutas que existen', () => {
    expect(of('rule-paths')).toEqual([])
  })
  it('code-refs: las rutas a la documentación (y sus §) citadas desde el código existen', () => {
    expect(of('code-refs')).toEqual([])
  })
  it('cli-version: la cabecera // v, CLI_VERSION y el version: de la skill del CLI son iguales', () => {
    expect(of('cli-version')).toEqual([])
  })
  it('role-description: cada rol tiene su envoltorio de Codex con la misma description', () => {
    expect(of('role-description')).toEqual([])
  })
  it('claude-links: .claude/ enlaza cada rol, skill y regla de .agents/', () => {
    expect(of('claude-links')).toEqual([])
  })
  it('exceptions: la lista de excepciones solo encoge y nadie crece por encima de su techo', () => {
    expect(of('exceptions')).toEqual([])
  })
  it('no hay errores de reglas sin test propio', () => {
    const known = ['budget', 'toc', 'headings', 'anchors', 'paths', 'section-refs', 'map', 'references', 'decisions',
      'rule-paths', 'code-refs', 'cli-version', 'role-description', 'claude-links', 'exceptions']
    expect(errors.filter((e) => !known.includes(e.rule))).toEqual([])
  })
})
