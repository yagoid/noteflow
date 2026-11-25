// Section merge: the findings of its first review, each as a case. Every result
// is also checked for what must always hold (final).
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { mergeSectionText as appMerge, mergeAgentDoc, DEFAULT_SECTION_CONFLICT_LABELS as L, type SectionConflictLabels } from '../../electron/sectionMerge'
import { parseAgentDoc } from '../../electron/agentTasks'
import { EN, J, T, block } from './lib/sectionCases'
import { ROBOT, WARN } from './lib/sectionModel'
import { legacyLineMerge } from './lib/legacyLineMerge'

const require = createRequire(import.meta.url)
const cli = require('../../cli/noteflow.js') as { mergeSectionText: typeof appMerge }
const SWAPPED: SectionConflictLabels = { local: L.remote, remote: L.local, end: L.end }

/** The merge, after checking that it is the same in the CLI and with the sides swapped, and final (unless `once`). */
function merge(base: string | null, local: string, remote: string, once = false) {
  const m = appMerge(base, local, remote)
  expect(cli.mergeSectionText(base, local, remote)).toEqual(m)
  expect(appMerge(base, remote, local, SWAPPED)).toEqual(m)
  if (!once) {
    expect(appMerge(base, m.content, remote).content).toBe(m.content)
    expect(appMerge(base, local, m.content).content).toBe(m.content)
  }
  return m
}
const count = (text: string, part: string) => text.split(part).length - 1
const W = `${WARN}️`

describe('1. only a conflict label is a conflict label', () => {
  const notes = (x = 'Cuidado con X', mid = 'texto') => J(`> ${W} ${x}`, '', mid, '', `> ${W} Ojo con Y`, '', 'mas', '', `> ${W} Nota Z`)

  it('three warnings of the user are three quotes: both edits of one are kept', () => {
    const m = merge(notes(), notes('Cuidado con AAA'), notes('Cuidado con BBB'))
    expect(m.conflicts).toBe(1)
    expect(m.content).toContain('Cuidado con AAA')
    expect(m.content).toContain('Cuidado con BBB')
  })

  it('two warnings edited apart, and the text between them', () => {
    const l = notes().replace('Ojo con Y', 'Ojo con YYY')
    expect(merge(notes(), l, notes('Cuidado con XXX', 'texto nuevo'))).toEqual({ content: notes('Cuidado con XXX', 'texto nuevo').replace('Ojo con Y', 'Ojo con YYY'), conflicts: 0 })
  })

  it('no base: nothing of either is lost, nothing is there twice', () => {
    const m = merge(null, notes('Cuidado con AAA'), notes('Cuidado con BBB', 'texto nuevo'))
    for (const part of ['Cuidado con AAA', 'Cuidado con BBB', 'texto nuevo']) expect(m.content).toContain(part)
    expect(count(m.content, 'Ojo con Y')).toBe(1)
    expect(count(m.content, 'Nota Z')).toBe(1)
  })

  it('a note written on a real label survives the other side resolving the block', () => {
    const marked = J(T('alpha'), '', ...block([T('mine')], [T('theirs')], EN), '', T('gamma'))
    const noted = marked.replace(`${EN[0]}`, `${EN[0]} ask Ana first`)
    expect(noted).not.toBe(marked)
    const m = merge(marked, noted, J(T('alpha'), T('mine'), T('gamma')))
    expect(m.content).toContain('ask Ana first')
    const both = merge(marked, noted, marked.replace(`${EN[2]}`, `${EN[2]} (Bea: keep mine)`))
    expect(both.content).toContain('ask Ana first')
    expect(both.content).toContain('(Bea: keep mine)')
    const clash = merge(marked, noted, marked.replace(`${EN[0]}`, `${EN[0]} ask Bea first`))
    expect(clash.content).toContain('ask Ana first')
    expect(clash.content).toContain('ask Bea first')
  })
})

describe('2 and 12. drawings keep what their elements need', () => {
  const F = '```'
  const scene = (...els: string[]) => J('<!-- drawing -->', `${F}excalidraw`, '{"type":"excalidraw","version":2}', ...els, F, '<!-- /drawing -->')
  const img = (id: string, x: number) => `{"id":"${id}","type":"image","x":${x},"fileId":"f1"}`
  const file = '{"file":{"id":"f1","mimeType":"image/png","created":1,"dataURL":"data:image/png;base64,AAAA"}}'
  const box = (x: number) => `{"id":"c1","type":"rectangle","x":${x},"boundElements":[{"id":"t1","type":"text"}]}`
  const bound = (text: string) => `{"id":"t1","type":"text","x":1,"containerId":"c1","text":"${text}"}`
  const other = '{"id":"z","type":"rectangle","x":9}'

  it('the image deleted on one side and moved on the other: its file stays', () => {
    expect(merge(scene(img('a', 1), other, file), scene(other), scene(img('a', 5), other, file))).toEqual({ content: scene(img('a', 5), other, file), conflicts: 0 })
  })

  it('…or duplicated on the other: the copy has its file', () => {
    const m = merge(scene(img('a', 1), other, file), scene(other), scene(img('a', 1), img('b', 7), other, file))
    expect(m.conflicts).toBe(0)
    expect(m.content).toContain(img('b', 7))
    expect(m.content).toContain(file)
  })

  it('a container deleted on one side, its text edited on the other: the text has its container', () => {
    const m = merge(scene(box(1), bound('one'), other), scene(other), scene(box(1), bound('two'), other))
    expect(m.conflicts).toBe(0)
    expect(m.content).toContain(bound('two'))
    expect(m.content).toContain(box(1))
  })
})

describe('3. the longer text wins only when the shorter one took nothing away', () => {
  it('a correction on one side, an addition on the other: a conflict', () => {
    const m = merge(T('call Ana and Bea'), T('call Ana'), T('call Ana and Bea tomorrow'))
    expect(m.conflicts).toBe(1)
    expect(merge('one two three', 'one two', 'one two three four').conflicts).toBe(1)
    const table = (cell: string) => J('| a |', '| --- |', `| ${cell} |`)
    expect(merge(table('one two three'), table('one two'), table('one two three four')).conflicts).toBe(1)
  })

  it('a word both took out, and one of them kept typing: not a deletion undone', () => {
    expect(merge(J(T('item k6'), T('item k7')), J(T('item k6'), T('item k11 w2')), J(T('item k6'), T('item k11')))).toEqual({ content: J(T('item k6'), T('item k11 w2')), conflicts: 0 })
    expect(merge(T('call the doctor Anabel'), T('call the doctor Ana'), T('call the doctor Anab')).conflicts).toBe(1)
    expect(merge(T('a b b c'), T('a b c'), T('a b c b')).conflicts).toBe(1)
  })

  it('typing on, on top of a version already synced, is not', () => {
    expect(merge(T('call Ana'), T('call Ana and Bea tomorrow'), T('call Ana and Bea'))).toEqual({ content: T('call Ana and Bea tomorrow'), conflicts: 0 })
    expect(merge('hol', 'hola', 'hola amigo')).toEqual({ content: 'hola amigo', conflicts: 0 })
    expect(merge(null, 'one two', 'one two three')).toEqual({ content: 'one two three', conflicts: 0 })
  })
})

describe('4. merging the result again', () => {
  it('a continuation line added on one side, the first line rewritten on the other', () => {
    const m = merge(T('uno dos comun', 'x'), J(T('uno dos comun', 'x'), 'otra linea'), T('cuatro dos comun', 'x'))
    expect(m).toEqual({ content: J(T('cuatro dos comun', 'x'), 'otra linea'), conflicts: 0 })
  })

  it('a paragraph added above and a word changed on one side, a tick on the other', () => {
    const m = merge(T('uno dos tres'), J('Un parrafo.', '', T('uno dos cuatro')), T('uno dos tres', 'x'))
    expect(m).toEqual({ content: J('Un parrafo.', '', T('uno dos cuatro', 'x')), conflicts: 0 })
  })

  it('a block resolved on one side, items with a continuation inserted on the other', () => {
    const marked = J(T('alpha one'), '', ...block([T('beta of mine')], [T('beta of theirs')], EN), '', T('gamma three'))
    const m = merge(marked, J(T('alpha one'), T('beta of mine'), T('gamma three')), marked.replace(T('gamma three'), J(T('delta new'), 'and its detail', T('gamma three'), 'more of gamma')))
    expect(m.conflicts).toBe(0)
    expect(m.content).not.toContain(WARN)
  })
})

describe('5. cost: every shape within its time', () => {
  // Targets: 1 s each on a free machine; the limit leaves room for a busy one.
  const LIMIT = 2500
  const timed = (b: string | null, l: string, r: string) => {
    const t0 = performance.now()
    appMerge(b, l, r)
    return performance.now() - t0
  }
  const n = (k: number, f: (i: number) => string) => Array.from({ length: k }, (_, i) => f(i)).join('\n')
  it('3000 items with a word added here, and that one and another there', () => {
    const b = n(3000, (i) => T(`task number ${i} of the list`))
    const l = n(3000, (i) => T(`task number ${i} of the list now`))
    const r = n(3000, (i) => T(`task number ${i} of the list now then`))
    expect(timed(b, l, r)).toBeLessThan(LIMIT)
    expect(timed(null, l, r)).toBeLessThan(LIMIT)
  })
  it('490 paragraphs of 300 words rewritten on both sides', () => {
    const p = (tag: string) => n(490, (i) => Array.from({ length: 300 }, (_, k) => `${tag}${(i * 31 + k * 7) % 997}`).join(' '))
    expect(timed(p('a'), p('b'), p('c'))).toBeLessThan(LIMIT)
    const same = (tag: string) => n(490, (i) => Array.from({ length: 300 }, (_, k) => `w${(i * 31 + k * 7) % 97}${k % 3 ? '' : tag}`).join(' '))
    expect(timed(same('a'), same('b'), same('c'))).toBeLessThan(LIMIT)
    expect(timed(null, same('b'), same('c'))).toBeLessThan(LIMIT)
  })
  it('a table of 490 rows', () => {
    const t = (tag: string) => J('| a | b |', '| --- | --- |', n(490, (i) => `| ${tag} ${i} one | two ${tag} |`))
    expect(timed(t('x'), t('y'), t('z'))).toBeLessThan(LIMIT)
  })
  it('3000 tasks with one text', () => {
    const day = (i: number) => `\u{1F4C5}${2000 + Math.floor(i / 336)}-${String(1 + (Math.floor(i / 28) % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`
    const dated = (from: number) => n(3000, (i) => `- [ ] riego ${day(i + from)}`)
    const under = (from: number, more = '') => n(1500, (i) => `- [ ] padre ${i}${more}\n  - [ ] probar ${day(i + from)}`)
    const ids = (c: string, k = (i: number) => i) => n(3000, (i) => `- [ ] riego ${ROBOT}${c}${String(k(i)).padStart(4, '0')}:queued`)
    const plain = n(3000, () => '- [ ] riego')
    for (const [b, l, r] of [[dated(0), dated(7), dated(1500)], [dated(0), dated(5000), dated(9000)], [under(0), under(5000), under(9000, ' x')], [plain, dated(0), dated(5000)], [plain, ids('a'), ids('b')], [plain, ids('a'), ids('a', (i) => 2999 - i)], [null, dated(7), dated(1500)]]) expect(timed(b, l as string, r as string)).toBeLessThan(LIMIT)
  }, 60_000)
  it('markers never closed, blanks and comments by the thousand', () => {
    const open = n(3000, () => `> ${EN[0]}`)
    expect(timed(open, `${open}\nmine`, `theirs\n${open}`)).toBeLessThan(LIMIT)
    expect(timed(n(3000, () => `> ${W} x`), n(3000, () => `> ${W} y`), n(3000, () => `> ${W} z`))).toBeLessThan(LIMIT)
    const odd = [`<!-- drawing${' '.repeat(3000)}x`, `<!-- kanban${' '.repeat(3000)}x`, `<!-- ${'a'.repeat(20000)} -->`, `a${' '.repeat(20000)}b`, `- [ ] a${' '.repeat(20000)}b`, `- [ ] ${'-'.repeat(20000)}a`, `|${' '.repeat(20000)}b|`, `\`\`\`${' '.repeat(20000)}x`, `<!-- drawing ${'x="'.repeat(5000)}-->`, `> ${W} Sync conflict ${'('.repeat(20000)}`]
    for (const line of odd) expect(timed(line, `${line} l`, `${line} r`), line.slice(0, 20)).toBeLessThan(LIMIT)
  })
})

describe('6. agent.md: always by its blocks', () => {
  const agent = (id: string, ...meta: string[]) => J(`<!-- task:${id} -->`, 'title: T', ...meta, '---', 'body of ' + id, `<!-- /task:${id} -->`, '')
  const both = (b: string | null, l: string, r: string) => {
    const m = mergeAgentDoc(b, l, r).content
    expect(mergeAgentDoc(b, r, l).content).toBe(m)
    expect(mergeAgentDoc(b, m, r).content).toBe(m)
    expect(mergeAgentDoc(b, l, m).content).toBe(m)
    return m
  }
  it('a loose line on one side does not break the blocks', () => {
    const l = `my own note\n\n${agent('aaaaa', 'state: running', 'progress: p')}\n${agent('ccccc', 'state: queued')}`
    const r = `${agent('aaaaa', 'state: done')}\n${agent('bbbbb', 'state: queued')}`
    const m = both(agent('aaaaa', 'state: running'), l, r)
    expect(parseAgentDoc(m).map((x) => x.id).sort()).toEqual(['aaaaa', 'bbbbb', 'ccccc'])
    expect(parseAgentDoc(m).find((x) => x.id === 'aaaaa')!.meta).toMatchObject({ state: 'done', progress: 'p' })
    expect(m).toContain('my own note')
  })
  it('an odd line in a header is kept in its block', () => {
    const l = agent('aaaaa', 'state: running').replace('title: T', 'title: T\nan odd line')
    const m = both(agent('aaaaa', 'state: running'), l, agent('aaaaa', 'state: done'))
    expect(m).toContain('an odd line')
    expect(parseAgentDoc(m)[0].meta.state).toBe('done')
  })
  it('lastSignal never goes back', () => {
    const at = (t: string, ...more: string[]) => agent('aaaaa', `lastSignal: 2026-11-0${t}T10:00:00.000Z`, ...more)
    expect(parseAgentDoc(both(at('5'), at('3', 'progress: late clock'), at('5', 'question: q')))[0].meta.lastSignal).toBe('2026-11-05T10:00:00.000Z')
    expect(parseAgentDoc(both(at('5'), at('3'), at('4')))[0].meta.lastSignal).toBe('2026-11-04T10:00:00.000Z')
  })
})

describe('7. tables: a value never goes to another column', () => {
  const t = (...rows: string[]) => J(...rows)
  const base = t('| name | price |', '| --- | --- |', '| milk | 1 |', '| bread | 2 |')
  it('a column added on one side, a row added and one edited on the other', () => {
    const l = t('| name | qty | price |', '| --- | --- | --- |', '| milk | 5 | 1 |', '| bread | 6 | 2 |')
    const r = t('| name | price |', '| --- | --- |', '| milk | 9 |', '| bread | 2 |', '| eggs | 3 |')
    expect(merge(base, l, r)).toEqual({ content: t('| name | qty | price |', '| --- | --- | --- |', '| milk | 5 | 9 |', '| bread | 6 | 2 |', '| eggs |  | 3 |'), conflicts: 0 })
  })
  it('the columns swapped on one side, a row added on the other', () => {
    const l = t('| price | name |', '| --- | --- |', '| 1 | milk |', '| 2 | bread |')
    const r = t('| name | price |', '| --- | --- |', '| milk | 1 |', '| bread | 2 |', '| eggs | 3 |')
    expect(merge(base, l, r)).toEqual({ content: t('| price | name |', '| --- | --- |', '| 1 | milk |', '| 2 | bread |', '| 3 | eggs |'), conflicts: 0 })
  })
  it('a column deleted on one side and written on the other: a conflict', () => {
    const l = t('| name |', '| --- |', '| milk |', '| bread |')
    const r = t('| name | price |', '| --- | --- |', '| milk | 9 |', '| bread | 2 |')
    const m = merge(base, l, r)
    expect(m.conflicts).toBe(1)
    expect(m.content).toContain('| milk | 9 |')
  })
  it('a column deleted on one side, a row added on the other: a conflict (its value has no column)', () => {
    const l = t('| name |', '| --- |', '| milk |', '| bread |')
    const m = merge(base, l, `${base}\n| eggs | 3 |`)
    expect(m.content).toContain('| eggs | 3 |')
    expect(m.conflicts).toBe(1)
  })
  it('a column renamed on one side, a row added on the other', () => {
    expect(merge(base, base.replace('price', 'cost'), `${base}\n| eggs | 3 |`)).toEqual({ content: `${base.replace('price', 'cost')}\n| eggs | 3 |`, conflicts: 0 })
  })
  it('both changed the columns: a conflict', () => {
    const l = t('| name | qty | price |', '| --- | --- | --- |', '| milk | 5 | 1 |', '| bread | 6 | 2 |')
    const r = t('| name | price | shop |', '| --- | --- | --- |', '| milk | 1 | a |', '| bread | 2 | b |')
    expect(merge(base, l, r).conflicts).toBe(1)
  })
  it('the rows sorted on one side, one edited on the other: one row', () => {
    const l = t('| name | price |', '| --- | --- |', '| bread | 2 |', '| milk | 1 |')
    expect(merge(base, l, base.replace('| milk | 1 |', '| milk | 7 |'))).toEqual({ content: t('| name | price |', '| --- | --- |', '| bread | 2 |', '| milk | 7 |'), conflicts: 0 })
  })
})

describe('8. the due date, the alarm and the importance of a task are attributes', () => {
  const D = '\u{1F4C5}2026-12-01'
  const D2 = '\u{1F4C5}2026-12-09'
  const A = '⏰09:30'
  const I = '\u{1F53A}high'
  it('a date on one side, the text on the other', () => {
    expect(merge(T('pay the rent'), T(`pay the rent ${D}`), T('pay the rent in cash'))).toEqual({ content: T(`pay the rent in cash ${D}`), conflicts: 0 })
  })
  it('each side another one, and the agent marker last', () => {
    expect(merge(T('pay'), T(`pay ${D} ${I}`), T(`pay ${A}`, 'x', 'kkkkk:done'))).toEqual({ content: T(`pay ${D} ${A} ${I}`, 'x', 'kkkkk:done'), conflicts: 0 })
  })
  it('a date changed on one side and taken away elsewhere: changed; on both: one on every device', () => {
    expect(merge(T(`pay ${D}`), T(`pay ${D2}`), T('pay now'))).toEqual({ content: T(`pay now ${D2}`), conflicts: 0 })
    expect(merge(T('pay'), T(`pay ${D}`), T(`pay ${D2}`)).conflicts).toBe(0)
  })
  it('they do not make two tasks alike, nor one task two', () => {
    const base = J(T(`x ${D} ${A} ${I}`), T('other'))
    const m = merge(base, J(T(`z ${D} ${A} ${I}`), T('other')), J(T(`x ${D} ${A} ${I}`, 'x'), T('other')))
    expect(m.content).not.toContain(`- [x] z`)
    expect(merge(T('short'), T(`short ${D} ${A} ${I}`), T('short', 'x'))).toEqual({ content: T(`short ${D} ${A} ${I}`, 'x'), conflicts: 0 })
  })
})

describe('10. a paragraph split or joined while the other side edits it', () => {
  const [a, b] = ['The first sentence says one thing.', 'The second sentence says another.']
  it('split: the old sentence is not left over without a mark', () => {
    const m = merge(`${a} ${b}`, J(a, '', b), `${a} ${b.replace('another', 'a third one')}`)
    expect(m.content).toContain('a third one')
    if (m.conflicts === 0) expect(m.content).not.toContain(b)
    else expect(m.content.indexOf(b)).toBeGreaterThan(m.content.indexOf(`> ${W}`))
    expect(count(m.content.split(L.end)[1] ?? '', 'second sentence')).toBe(0)
  })
  it('joined: the same', () => {
    const m = merge(J(a, b), `${a} ${b}`, J(a, b.replace('another', 'a third one')))
    expect(m.content).toContain('a third one')
    if (m.conflicts === 0) expect(m.content).not.toContain(b)
    else {
      const outside = m.content.split('\n').filter((l) => l.trim() !== '')
      expect(outside[0]).toMatch(/^> /)
      expect(outside[outside.length - 1]).toMatch(/End of sync conflict/)
    }
  })
})

describe('11. the numbers of a list are the user’s', () => {
  it('years stay years', () => {
    expect(merge(J('2023. one', '2024. two'), J('2022. zero', '2023. one', '2024. two'), J('2023. one', '2024. two', '2025. three')))
      .toEqual({ content: J('2022. zero', '2023. one', '2024. two', '2025. three'), conflicts: 0 })
    expect(merge(J('2023. one', '2024. two', '2025. three'), J('2024. two', '2025. three'), J('2023. one', '2024. two again', '2025. three')))
      .toEqual({ content: J('2024. two again', '2025. three'), conflicts: 0 })
  })
  it('a list from 1 is numbered', () => {
    expect(merge(J('1. one', '2. two'), J('1. zero', '2. one', '3. two'), J('1. one', '2. two', '3. three')).content).toBe(J('1. zero', '2. one', '3. two', '4. three'))
  })
})

describe('13, 14 and 15', () => {
  it('a code line moved on one side and edited on the other: never both versions without a mark', () => {
    const f = (...l: string[]) => J('```js', ...l, '```')
    const m = merge(f('const one = 1', 'const two = 2', 'const three = 3'), f('const two = 2', 'const three = 3', 'const one = 1'), f('const one = 100', 'const two = 2', 'const three = 3'))
    if (m.conflicts === 0) expect(count(m.content, 'const one')).toBe(1)
  })
  it('a BOM on one side is not a change of the first line', () => {
    const base = J('## Title', T('a'), T('b'))
    expect(merge(base, `\uFEFF${base.replace(T('a'), T('a', 'x'))}`, base.replace(T('b'), T('b', 'x')))).toEqual({ content: J('## Title', T('a', 'x'), T('b', 'x')), conflicts: 0 })
    const bom = (s: string) => `\uFEFF${s}`
    expect(merge(bom(base), bom(base.replace(T('a'), T('a', 'x'))), bom(base.replace(T('b'), T('b', 'x')))).content).toBe(bom(J('## Title', T('a', 'x'), T('b', 'x'))))
  })
  it('a fence left open on one side (declared limit): a conflict inside it may put its marks in the code; nothing is lost', () => {
    const m = merge(J('```', 'const a = 1', '```', 'end'), J('```', 'const a = 2', 'end'), J('```', 'const a = 3', '```', 'end'))
    for (const part of ['const a = 2', 'const a = 3', 'end']) expect(m.content).toContain(part)
  })
})

describe('what is left in KNOWN_MERGE (mergeDifferential.test.ts): sections edited line by line, as text', () => {
  const F = '```'
  // resurrected: lines one side deleted that stay, each with its reason.
  it('a task one side changed keeps all its lines (an edit beats a deletion, and the item is one text)', () => {
    expect(merge(J(T('llamar backup'), 'su detalle'), '', J(T('llamar backup', 'x'), 'su detalle')).content).toBe(J(T('llamar backup', 'x'), 'su detalle'))
    expect(merge(J(T('publicar backup'), 'su detalle'), '', J(T('publicar backup'), 'otro detalle')).content).toBe(J(T('publicar backup'), 'otro detalle'))
  })
  it('a line that now reads as part of a new task is that task\u2019s', () => {
    expect(merge(J(T('medir pruebas'), 'su detalle'), T('medir pruebas'), J(T('medir pruebas'), T('otra tarea nueva'), 'su detalle')).content)
      .toBe(J(T('medir pruebas'), T('otra tarea nueva'), 'su detalle'))
    expect(merge('Un texto suelto.', '', J(T('una tarea'), 'Un texto suelto.')).content).toBe(J(T('una tarea'), 'Un texto suelto.'))
  })
  it('the parent of a sub-item the other side rewrote', () => {
    expect(merge(J(T('llamar correo'), '  - nota probar release'), '  - nota probar release', J(T('llamar correo'), '  - ordenar otra cosa')).content)
      .toBe(J(T('llamar correo'), '  - ordenar otra cosa'))
  })
  it('a block of code or a table cut open by a line', () => {
    expect(merge(J(F, F), '', J(F, 'una nota', F)).content).toBe(J(F, 'una nota', F))
  })
  // silentDuplicate: all of them are a block (code, table) one side took apart while the other edited inside.
  it('the fences of a code block deleted on one side, a line added inside on the other: both', () => {
    const m = merge(J(F, 'const v = 34', F), 'const v = 34', J(F, 'una nota', 'const v = 34', F))
    expect(m.content).toBe(J(F, 'una nota', 'const v = 34', F, '', 'const v = 34'))
  })
  it('a line under a task that each side put under a task of its own: once', () => {
    const m = merge(J(T('publicar factura'), 'su detalle'), J(T('publicar factura'), T('una mia'), 'su detalle'), J(T('publicar factura'), T('otra suya'), 'su detalle'), true)
    expect(count(m.content, 'su detalle')).toBe(1)
  })
})

describe('with an older client on the same base', () => {
  // Declared: taking the repetition out would be taking out what somebody wrote twice on purpose.
  it('a paragraph it keeps adding stays, as many times as it adds it', () => {
    const [b, l, r] = [J('## uno', '', 'llamar informe'), J('## uno', '', 'enviar informe nuevo'), J(T('cerrar boceto'), '', '## uno', '', 'preparar demo otra', '', 'llamar informe')]
    let m = l
    for (let k = 0; k < 4; k++) m = appMerge(b, legacyLineMerge(b, m, r).content, r).content
    expect(count(m, 'preparar demo otra')).toBeLessThanOrEqual(4)
    expect(m).toContain('preparar demo otra')
    expect(m).toContain('enviar informe nuevo')
  })
})

describe('third round: tasks with the same text', () => {
  const D = (text: string, day: string, box = ' ') => `- [${box}] ${text} \u{1F4C5}2026-12-${day}`
  const A = (text: string, id: string, state = 'queued') => `- [ ] ${text} ${ROBOT}${id}:${state}`
  /** The merge, the same with the sides swapped, and final. */
  const both = (b: string | null, l: string, r: string, plainConflict = false) => {
    const m = merge(b, l, r, plainConflict)
    return m.content
  }

  it('A. what a side has several times is not a repetition', () => {
    const sub = (parent: string) => J(T(parent), '  - [ ] probar')
    expect(both('- x', J('- x', sub('A'), sub('B')), J('- x', sub('A')))).toBe(J('- x', sub('A'), sub('B')))
    expect(both('- x', J('- x', A('tarea', 'aaaaa'), A('tarea', 'bbbbb')), J('- x', A('tarea', 'aaaaa')))).toBe(J('- x', A('tarea', 'aaaaa'), A('tarea', 'bbbbb')))
    expect(both('- x', J('- x', D('riego', '01'), D('riego', '15')), J('- x', D('riego', '01')))).toBe(J('- x', D('riego', '01'), D('riego', '15')))
    expect(both('- x', J('- x', T('riego', 'x'), T('riego')), J('- x', T('riego', 'x')))).toBe(J('- x', T('riego', 'x'), T('riego')))
  })

  it('A. the same subtask added under two tasks, one on each side: two', () => {
    for (const text of ['probar', 'revisar y aprobar los cambios del mes']) {
      const m = both(J(T('A'), T('B')), J(T('A'), T('B'), `  - [ ] ${text}`), J(T('A'), `  - [ ] ${text}`, T('B')))
      expect(m).toBe(J(T('A'), `  - [ ] ${text}`, T('B'), `  - [ ] ${text}`))
    }
    const two = (box: string, pad = '') => J(`${pad}- [${box}] riego`, `${pad}- [ ] pan`)
    expect(count(both(T('A'), J(two(' '), T('A')), J(T('A'), two('x', '  '))), 'pan')).toBe(2)
    expect(count(both(J('## A', '', '## B'), J('## A', '', '## B', T('pan')), J('## A', T('pan'), '', '## B')), 'pan')).toBe(2)
  })

  it('B. two dates are two tasks, when both are new or the text is there twice', () => {
    expect(both('- x', J('- x', D('riego', '01')), J('- x', D('riego', '15'))).split('\n').sort()).toEqual(['- x', D('riego', '01'), D('riego', '15')].sort())
    const base = J(D('riego', '01'), D('riego', '15'))
    expect(both(base, D('riego', '15'), J(D('riego', '01'), D('riego', '15', 'x')))).toBe(D('riego', '15', 'x'))
    expect(both(base, D('riego', '01'), J(D('riego', '01', 'x'), D('riego', '15')))).toBe(D('riego', '01', 'x'))
    expect(both(base, J(D('riego', '15'), D('riego', '22')), J(D('riego', '01'), D('riego', '15', 'x')))).toBe(J(D('riego', '15', 'x'), D('riego', '22')))
    expect(both(null, D('riego', '20'), D('riego', '10')).split('\n').sort()).toEqual([D('riego', '10'), D('riego', '20')])
    expect(both('- x', J('- x', `- [ ] riego ⏰10:00`), J('- x', `- [ ] riego ⏰12:00`)).split('\n')).toHaveLength(3)
    expect(both('- x', J('- x', `- [ ] riego \u{1F53A}high`), J('- x', `- [ ] riego \u{1F53A}low`)).split('\n')).toHaveLength(3)
  })

  it('B. the date set on a task just written is that task’s', () => {
    expect(both('- x', J('- x', D('riego', '01')), J('- x', T('riego')))).toBe(J('- x', D('riego', '01')))
    expect(both(null, D('riego', '01'), T('riego', 'x'))).toBe(D('riego', '01', 'x'))
    expect(both(J(T('riego'), D('riego', '15')), J(D('riego', '01'), D('riego', '15')), J(T('riego', 'x'), D('riego', '15')))).toBe(J(D('riego', '01', 'x'), D('riego', '15')))
    // Alone with its text: an attribute, as it was.
    expect(both(D('riego', '01'), D('riego', '20'), D('riego', '01', 'x'))).toBe(D('riego', '20', 'x'))
  })

  it('B. the box of one of two tasks with one text stays its own', () => {
    expect(both(J(T('riego', 'x'), T('riego'), T('z')), J(T('riego'), T('z')), J(T('riego', 'x'), T('riego'), T('z', 'x')))).toBe(J(T('riego'), T('z', 'x')))
    expect(both(J(T('riego', 'x'), T('riego'), T('z')), J(T('riego', 'x'), T('z')), J(T('riego', 'x'), T('riego'), T('z', 'x')))).toBe(J(T('riego', 'x'), T('z', 'x')))
  })

  it('B. both rewrote the text and the date: each version with its own', () => {
    const m = merge(D('call the doctor', '01'), D('call the good doctor', '05'), D('call the bad doctor', '09'))
    expect(m.content).toContain(D('call the good doctor', '05'))
    expect(m.content).toContain(D('call the bad doctor', '09'))
  })

  it('B. two agent ids are two tasks', () => {
    expect(both('- x', J('- x', A('tarea', 'aaaaa')), J('- x', A('tarea', 'bbbbb'))).split('\n').sort()).toEqual(['- x', A('tarea', 'aaaaa'), A('tarea', 'bbbbb')].sort())
    expect(both(null, A('tarea', 'aaaaa'), A('tarea', 'bbbbb')).split('\n').sort()).toEqual([A('tarea', 'aaaaa'), A('tarea', 'bbbbb')])
    expect(both(T('tarea'), A('tarea', 'aaaaa'), A('tarea', 'bbbbb')).split('\n').sort()).toEqual([A('tarea', 'aaaaa'), A('tarea', 'bbbbb')])
    // Delegated again on one side only: the new id.
    expect(both(A('tarea', 'aaaaa'), A('tarea', 'ccccc'), A('tarea', 'aaaaa'))).toBe(A('tarea', 'ccccc'))
  })

  it('C. a table of one column: no value goes to another row', () => {
    const t = (...rows: string[]) => J(...rows.map((r) => `| ${r} |`))
    const m = merge(t('H', '---', 'a'), t('H | N', '--- | ---', 'a | n'), t('H', '---', 'w'))
    if (m.conflicts === 0) expect(m.content).not.toContain('| w | n |')
    expect(m.content).not.toMatch(/\| w \| n \|/)
    for (const v of ['a', 'n', 'w']) expect(m.content).toMatch(new RegExp(`\\| ${v} \\|`))
  })

  it('C. columns without a name, or with the same one, that changed places: a conflict', () => {
    for (const [h, k] of [['', ''], ['H', 'H']]) {
      const t = (...rows: string[][]) => J(`| ${h} | ${k} |`, '| --- | --- |', ...rows.map((r) => `| ${r.join(' | ')} |`))
      const m = merge(t(['a1', 'b1'], ['a2', 'b2']), t(['b1', 'a1'], ['b2', 'a2']), t(['a1', 'b1'], ['a2', 'b9']))
      expect(m.conflicts).toBe(1)
      expect(merge(t(['a1', 'b1'], ['a2', 'b2']), t(['a1', 'b7'], ['a2', 'b2']), t(['a1', 'b1'], ['a2', 'b9']))).toEqual({ content: t(['a1', 'b7'], ['a2', 'b9']), conflicts: 0 })
    }
  })

  it('C. columns without a name and other rows: nothing tells which is which', () => {
    const t = (...rows: string[]) => J(...rows.map((r) => `| ${r} |`))
    expect(merge(t(' | ', '--- | ---', 'a0 | b0'), t(' | N', '--- | ---', 'a0 | b0'), t(' | ', '--- | ---', 'b1 | a1'), true).conflicts).toBe(1)
  })

  it('the word being typed when the marker lands', () => {
    expect(both(T('Repro'), T('Reproducir'), A('Repro', 'k3f9a'))).toBe(A('Reproducir', 'k3f9a'))
    expect(both(J(T('uno'), T('Repro'), T('dos')), J(T('uno'), T('Reproducir'), T('dos')), J(T('uno'), T('Repro', 'x'), T('dos')))).toBe(J(T('uno'), T('Reproducir', 'x'), T('dos')))
  })

  it('a side that took the additions of the other in and added its own', () => {
    expect(both('a', J('a', '- cli'), J('a', '- cli', 'typed'))).toBe(J('a', '- cli', 'typed'))
    expect(both(J('a', '- one'), J('a', '- one', '- cli'), J('a', '- one', '- cli', 'typed', 'more'))).toBe(J('a', '- one', '- cli', 'typed', 'more'))
  })

  it('a board added on one side, the first one deleted on the other', () => {
    const board = (name: string) => J('<!-- kanban -->', `- ${name}`, `  - [ ] ${name === 'Todo' ? 'buy the bread' : 'phone the bank'}`, '<!-- /kanban -->')
    const b = J('one', '', board('Todo'), '', 'two')
    const m = merge(b, J('one', '', board('Todo'), '', 'two', '', board('Other')), J('one', '', 'two'))
    expect(m).toEqual({ content: J('one', '', 'two', '', board('Other')), conflicts: 0 })
    for (const at of ['before', 'after'] as const) {
      const l = at === 'before' ? J('one', '', board('Other'), '', board('Todo'), '', 'two') : J('one', '', board('Todo'), '', board('Other'), '', 'two')
      expect(merge(b, l, J('one', '', 'two'))).toEqual({ content: J('one', '', board('Other'), '', 'two'), conflicts: 0 })
    }
  })
})

describe('fourth round', () => {
  const add = (parent: string, ...subs: string[]) => J(T(parent), ...subs.map((x) => `  - [ ] ${x}`))

  it('two tasks with one text, each side deleted another one: one stays', () => {
    const [off, on] = [T('tests'), T('tests', 'x')]
    expect(merge(J(off, on), off, on)).toEqual({ content: on, conflicts: 0 })
    expect(merge(J(on, off), off, on)).toEqual({ content: on, conflicts: 0 })
    for (const z of ['z', T('z')]) {
      expect(merge(J(on, off, z), J(off, z), J(on, z))).toEqual({ content: J(on, z), conflicts: 0 })
    }
    expect(merge(J(on, off, T('z')), J(off, T('z'), T('mine')), J(on, T('zz')), true).content.split('\n').sort()).toEqual([on, T('zz'), T('mine')].sort())
    expect(count(merge(J(on, off, off), J(off, off), J(on, off), true).content, 'tests')).toBe(2)
    expect(count(merge(J(`  ${off}`, on), off, on, true).content, 'tests')).toBe(1)
    const lines = (box: string, ...c: string[]) => J(T('tests', box), ...c)
    expect(count(merge(J(lines(' ', 'uno'), lines('x', 'dos')), lines(' ', 'uno'), lines('x', 'dos'), true).content, 'tests')).toBe(1)
    // The date tells them.
    const [a, b] = [T('tests \u{1F4C5}2026-12-01'), T('tests \u{1F4C5}2026-12-02')]
    expect(merge(J(a, b, T('z')), J(a, T('z')), J(b, T('z'))).content).toBe(T('z'))
  })

  it('a new subtask is never left without its parent', () => {
    expect(merge(add('casa', 'pan integral'), add('casa', 'riego'), J(T('pan integral'), T('casa'))).content).toBe(add('casa', 'riego'))
  })

  it('the same new subtask under two tasks, one of them new: two', () => {
    expect(merge(T('A'), add('A', 'probar'), J(T('A'), add('B', 'probar')))).toEqual({ content: J(add('A', 'probar'), add('B', 'probar')), conflicts: 0 })
    expect(merge(J(T('A'), T('z')), J(add('A', 'probar'), T('z')), J(T('A'), add('B', 'probar'), T('z')))).toEqual({ content: J(add('A', 'probar'), add('B', 'probar'), T('z')), conflicts: 0 })
    expect(count(merge(T('A'), J(T('A'), add('C', 'probar')), J(T('A'), add('B', 'probar'))).content, 'probar')).toBe(2)
    // What one side took from the other is there once.
    expect(merge(T('A'), J(T('A'), add('B', 'probar')), J(T('A'), add('B', 'probar', 'otra')))).toEqual({ content: J(T('A'), add('B', 'probar', 'otra')), conflicts: 0 })
    expect(merge('a', J('a', '- cli'), J('a', '- cli', 'typed')).content).toBe(J('a', '- cli', 'typed'))
  })

  it('each side on another copy of one text: both changes, no conflict', () => {
    for (const q of [(t: string) => `- ${t}`, (t: string) => T(t)]) {
      const list = (one: string | null, two: string | null) => J(...['a', one, 'm', two, 'z'].flatMap((t) => (t === null ? [] : [q(t)])))
      const b = list('riego', 'riego')
      expect(merge(b, list('riego uno', 'riego'), list('riego', 'riego dos'))).toEqual({ content: list('riego uno', 'riego dos'), conflicts: 0 })
      expect(merge(b, list(null, 'riego'), list('riego', 'riego dos'))).toEqual({ content: list(null, 'riego dos'), conflicts: 0 })
      expect(merge(b, list('riego uno', 'riego'), list('riego', null))).toEqual({ content: list('riego uno', null), conflicts: 0 })
    }
    const boxes = (one: string, two: string) => J(T('a'), T('riego', one), T('m'), T('riego', two), T('z'))
    expect(merge(boxes(' ', ' '), boxes('x', ' '), boxes(' ', 'x'))).toEqual({ content: boxes('x', 'x'), conflicts: 0 })
    expect(merge(boxes(' ', 'x'), boxes('x', 'x'), boxes(' ', ' '), true)).toEqual({ content: boxes('x', ' '), conflicts: 0 })
    expect(merge(boxes(' ', 'x'), boxes(' ', 'x').replace(`${T('riego')}\n`, ''), boxes(' ', 'x').replace(T('riego', 'x'), T('riego dos', 'x')))).toEqual({ content: J(T('a'), T('m'), T('riego dos', 'x'), T('z')), conflicts: 0 })
  })

  it('a subtask whose parent went away or moved: under one that is there, or not indented', () => {
    // Put under an item the other side deleted: that one stays.
    expect(merge(J(T('sol'), T('rosa'), T('cubo')), J(T('sol'), '  - [ ] rosa', T('cubo')), J(T('rosa'), T('cubo'))).content).toBe(J(T('sol'), '  - [ ] rosa', T('cubo')))
    // Moved from a parent to one the other side deleted: with the parent it had.
    expect(merge(J(T('vino'), add('mar', 'sol', 'lima')), add('mar', 'sol', 'lima'), J(add('vino', 'sol'), add('mar', 'lima')), true).content.split('\n').slice().sort()).toEqual(add('mar', 'sol', 'lima').split('\n').sort())
    // A card moved on one side, its column on the other.
    const board = (...cols: string[]) => J('<!-- kanban -->', ...cols, '<!-- /kanban -->')
    const col = (name: string, ...cards: string[]) => J(`- ${name}`, ...cards.map((c) => `  - [ ] ${c}`))
    const m = merge(board(col('Todo', 'pan'), col('Doing', 'luz')), board(col('Doing', 'luz'), col('Todo', 'pan')), board(col('Todo', 'pan', 'luz'), col('Doing')))
    expect(m).toEqual({ content: board(col('Doing'), col('Todo', 'pan', 'luz')), conflicts: 0 })
  })
})
