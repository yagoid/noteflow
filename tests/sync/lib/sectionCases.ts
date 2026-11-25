// Named cases of the section merge: (base, local, remote) → the result of applying
// both changes. Used by sectionMerge.test.ts (app and CLI) and written to the
// vectors the phone validates its port with (vectors/section-merge.json).
import { ROBOT, WARN } from './sectionModel'

export interface NamedCase {
  name: string
  /** null = its content is unknown. */
  base: string | null
  local: string
  remote: string
  /** The expected text (several: any of them would do; the merge is deterministic). Empty = only the invariants. */
  ok: string[]
}

export const J = (...lines: string[]): string => lines.join('\n')
export const T = (text: string, box = ' ', marker = ''): string => `- [${box}] ${text}${marker ? ` ${ROBOT}${marker}` : ''}`
const X = (line: string): string => line.replace('- [ ]', '- [x]')
const F = '```'

const A = T('alpha')
const B = T('beta')
const C = T('gamma')
const D = T('delta')
const Bk = (state: string, box = ' ', text = 'beta') => T(text, box, `bbbbb:${state}`)
const Ck = (state: string, box = ' ') => T('gamma', box, `ccccc:${state}`)

/** A ⚠️ block as a client writes it. */
export function block(first: string[], second: string[], labels: [string, string, string] = EN): string[] {
  return [`> ${labels[0]}`, '', ...first, '', `> ${labels[1]}`, '', ...second, '', `> ${labels[2]}`]
}
export const EN: [string, string, string] = [
  `${WARN}️ Sync conflict (2026-11-20 10:00) — version from PC-A:`,
  `${WARN}️ Sync conflict — version already synced:`,
  `${WARN}️ End of sync conflict`,
]
export const ES: [string, string, string] = [
  `${WARN}️ Conflicto de sincronización (2026-11-20 10:00) — versión de PC-B:`,
  `${WARN}️ Conflicto de sincronización — versión ya sincronizada:`,
  `${WARN}️ Fin del conflicto de sincronización`,
]
/** The first build that wrote markers. */
export const OLD_EN: [string, string, string] = [
  `${WARN}️ Sync conflict — this device’s version:`,
  `${WARN}️ Sync conflict — version from another device:`,
  `${WARN}️ End of sync conflict`,
]
export const OLD_ES: [string, string, string] = [
  `${WARN}️ Conflicto de sincronización — versión de este dispositivo:`,
  `${WARN}️ Conflicto de sincronización — versión de otro dispositivo:`,
  `${WARN}️ Fin del conflicto de sincronización`,
]

const K_OPEN = '<!-- kanban done="Done" -->'
const K_CLOSE = '<!-- /kanban -->'
const board = (...lines: string[]) => J(K_OPEN, ...lines, K_CLOSE)
const scene = (...els: string[]) => J('<!-- drawing -->', `${F}excalidraw`, '{"type":"excalidraw","version":2}', ...els, F, '<!-- /drawing -->')
const el = (id: string, x: number) => `{"id":"${id}","type":"rectangle","x":${x}}`

export const CASES: NamedCase[] = [
  // Moves and changes of neighbours
  { name: 'a move and the state of the line next to it', base: J(A, Bk('running'), C, D), local: J(A, Bk('review'), C, D), remote: J(A, Bk('running'), D, C), ok: [J(A, Bk('review'), D, C)] },
  { name: 'a move and the text of the line next to it', base: J(A, B, C, D), local: J(A, T('beta touched up'), C, D), remote: J(A, B, D, C), ok: [J(A, T('beta touched up'), D, C)] },
  { name: 'a ticked task sinks to the end, the state of its neighbour changes', base: J(A, Bk('running'), Ck('review'), D), local: J(A, Bk('review'), Ck('review'), D), remote: J(A, Bk('running'), D, Ck('done', 'x')), ok: [J(A, Bk('review'), D, Ck('done', 'x'))] },
  { name: 'one side moves a line, the other ticks it', base: J(A, B, C, D), local: J(A, B, X(C), D), remote: J(A, B, D, C), ok: [J(A, B, D, X(C))] },
  { name: 'one side moves an agent task, the other changes its state', base: J(A, Bk('running'), C, D), local: J(A, Bk('review'), C, D), remote: J(A, C, D, Bk('running')), ok: [J(A, C, D, Bk('review'))] },
  { name: 'the list reversed on one side, a line ticked on the other', base: J(A, B, C, D), local: J(D, C, B, A), remote: J(A, X(B), C, D), ok: [J(D, C, X(B), A)] },
  { name: 'each side moves another line', base: J(A, B, C, D), local: J(B, C, D, A), remote: J(D, A, B, C), ok: [J(D, B, C, A)] },
  { name: 'both move the same line to two places: once', base: J(A, B, C, D), local: J(B, A, C, D), remote: J(B, C, D, A), ok: [J(B, A, C, D), J(B, C, D, A)] },
  // Contiguous lines
  { name: 'two contiguous boxes', base: J(A, B, C), local: J(X(A), B, C), remote: J(A, X(B), C), ok: [J(X(A), X(B), C)] },
  { name: 'a box and the state of the next task', base: J(A, Bk('running'), C), local: J(X(A), Bk('running'), C), remote: J(A, Bk('review'), C), ok: [J(X(A), Bk('review'), C)] },
  { name: 'a text and the box of the next task', base: J(A, B, C), local: J(T('alpha touched up'), B, C), remote: J(A, X(B), C), ok: [J(T('alpha touched up'), X(B), C)] },
  // Insertions and deletions
  { name: 'both add a line in one place', base: J(A, B), local: J(A, T('mine'), B), remote: J(A, T('theirs'), B), ok: [J(A, T('mine'), T('theirs'), B)] },
  { name: 'both add the same line', base: J(A, B), local: J(A, T('new one'), B), remote: J(A, T('new one'), B), ok: [J(A, T('new one'), B)] },
  { name: 'a stale base: one side already has the other one’s line', base: J(A, B), local: J(A, B, T('theirs'), T('mine')), remote: J(A, B, T('theirs')), ok: [J(A, B, T('theirs'), T('mine'))] },
  { name: 'an insertion below a line the other side ticks', base: J(A, B), local: J(A, T('mine'), B), remote: J(X(A), B), ok: [J(X(A), T('mine'), B)] },
  { name: 'an insertion below a task the other side ticks and sinks', base: J(A, B, C), local: J(A, T('mine'), B, C), remote: J(B, C, X(A)), ok: [J(T('mine'), B, C, X(A))] },
  { name: 'a deletion and the box of the next line', base: J(A, B, C, D), local: J(A, C, D), remote: J(A, B, X(C), D), ok: [J(A, X(C), D)] },
  { name: 'an edit beats a deletion', base: J(A, B, C), local: J(A, C), remote: J(A, T('beta touched up'), C), ok: [J(A, T('beta touched up'), C)] },
  { name: 'a dismissed agent task the other side deletes: gone', base: J(A, Bk('review'), C), local: J(A, B, C), remote: J(A, C), ok: [J(A, C)] },
  // Nested items
  { name: 'an item moves with its sub-items, one of them ticked elsewhere', base: J(A, B, '  - [ ] sub one', '  - [ ] sub two', C), local: J(A, C, B, '  - [ ] sub one', '  - [ ] sub two'), remote: J(A, B, '  - [x] sub one', '  - [ ] sub two', C), ok: [J(A, C, B, '  - [x] sub one', '  - [ ] sub two')] },
  { name: 'an item moves, the other side adds a sub-item to it', base: J(A, B, '  - [ ] sub one', C), local: J(A, C, B, '  - [ ] sub one'), remote: J(A, B, '  - [ ] sub one', '  - [ ] sub new', C), ok: [J(A, C, B, '  - [ ] sub one', '  - [ ] sub new')] },
  { name: 'an item with a continuation line moves, its neighbour changes', base: J(A, 'and more about alpha', Bk('running'), C), local: J(Bk('running'), C, A, 'and more about alpha'), remote: J(A, 'and more about alpha', Bk('review'), C), ok: [J(Bk('review'), C, A, 'and more about alpha')] },
  { name: 'both add under one item: a sub-item and a sibling', base: J(A, B), local: J(A, '  - [ ] sub', B), remote: J(A, T('sibling'), B), ok: [J(A, '  - [ ] sub', T('sibling'), B)] },
  { name: 'a sub-item written under a task the other side deletes keeps its task', base: J(A, Bk('running'), C), local: J(A, Bk('running'), '  - [ ] sub', C), remote: J(A, C), ok: [J(A, Bk('running'), '  - [ ] sub', C)] },
  { name: 'an item inserted between an item and its continuation line: nobody gets its tick', base: J(T('write the demo'), 'with the details', C), local: J(X(T('write the demo')), 'with the details', C), remote: J(T('write the demo'), T('another task here'), 'with the details', C), ok: [] },
  // Identical lines
  { name: 'two identical tasks, the second one ticked', base: J(T('same'), B, T('same'), C), local: J(T('same'), B, X(T('same')), C), remote: J(T('same'), B, T('same'), C, D), ok: [J(T('same'), B, X(T('same')), C, D)] },
  { name: 'two identical tasks: one deleted, the other ticked', base: J(A, T('same'), T('same'), B), local: J(A, T('same'), B), remote: J(A, T('same'), X(T('same')), B), ok: [J(A, X(T('same')), B)] },
  { name: 'empty boxes: one filled in, another ticked', base: J('- [ ] ', '- [ ] ', '- [ ] '), local: J('- [ ] ', T('filled'), '- [ ] '), remote: J('- [x] ', '- [ ] ', '- [ ] '), ok: [J('- [x] ', T('filled'), '- [ ] ')] },
  { name: 'the same text added under two headings stays in both', base: J('## Mon', A, '## Tue', B), local: J('## Mon', A, T('run'), '## Tue', B), remote: J('## Mon', A, '## Tue', B, T('run')), ok: [J('## Mon', A, T('run'), '## Tue', B, T('run'))] },
  // One task, several attributes
  { name: 'its text on one side, its state on the other', base: J(A, Bk('running'), C), local: J(A, Bk('running', ' ', 'beta touched up'), C), remote: J(A, Bk('review'), C), ok: [J(A, Bk('review', ' ', 'beta touched up'), C)] },
  { name: 'both change the state: the one further along', base: J(A, Bk('running'), C), local: J(A, Bk('waiting'), C), remote: J(A, Bk('review'), C), ok: [J(A, Bk('review'), C)] },
  { name: 'queued on one side, ticked on the other', base: J(A, B, C), local: J(A, Bk('queued'), C), remote: J(A, X(B), C), ok: [J(A, Bk('queued', 'x'), C)] },
  { name: 'the same line typed further on one side (its own upload as the remote)', base: J(A, 'note', C), local: J(A, 'note one two', C), remote: J(A, 'note one', C), ok: [J(A, 'note one two', C)] },
  { name: 'a number is not typed further', base: J(A, 'total 0', C), local: J(A, 'total 1', C), remote: J(A, 'total 12', C), ok: [] },
  { name: 'templates: deleting PR 12 and adding PR 14 is not an edit of PR 12', base: J(T('review PR 12'), B), local: J(T('review PR 14'), B), remote: J(X(T('review PR 12')), B), ok: [J(T('review PR 14'), X(T('review PR 12')), B), J(X(T('review PR 12')), T('review PR 14'), B)] },
  // Blank lines, ends of line
  { name: 'trailing blanks and a tick', base: J(A, B, C), local: J(A, `${B} `, C), remote: J(A, X(B), C), ok: [J(A, `${X(B)} `, C)] },
  { name: 'a blank line added above a ticked one', base: J(A, B, C), local: J(A, '', B, C), remote: J(A, X(B), C), ok: [J(A, '', X(B), C)] },
  { name: 'CRLF on one side only', base: J(A, B, C), local: J(X(A), B, C).replace(/\n/g, '\r\n'), remote: J(A, B, X(C)), ok: [J(X(A), B, X(C))] },
  { name: 'CRLF on both sides', base: J(A, B, C).replace(/\n/g, '\r\n'), local: J(X(A), B, C).replace(/\n/g, '\r\n'), remote: J(A, B, X(C)).replace(/\n/g, '\r\n'), ok: [J(X(A), B, X(C)).replace(/\n/g, '\r\n')] },
  { name: 'a final newline added on one side', base: J(A, B), local: `${J(A, B)}\n`, remote: J(A, X(B)), ok: [`${J(A, X(B))}\n`] },
  // Prose
  { name: 'contiguous paragraphs, one each', base: J('First long sentence of the text.', 'Second long sentence of the text.'), local: J('First long sentence of the text, touched.', 'Second long sentence of the text.'), remote: J('First long sentence of the text.', 'Second long sentence of the text, changed.'), ok: [J('First long sentence of the text, touched.', 'Second long sentence of the text, changed.')] },
  { name: 'the same paragraph rewritten on both sides: a conflict', base: 'One two three. Four five six.', local: 'One TWO three. Four five six.', remote: 'One two three. Four FIVE six.', ok: [] },
  { name: 'paragraphs added in one place', base: J('One.', '', 'Two.'), local: J('One.', '', 'Mine.', '', 'Two.'), remote: J('One.', '', 'Theirs.', '', 'Two.'), ok: [J('One.', '', 'Mine.', '', 'Theirs.', '', 'Two.')] },
  // Tables, code
  { name: 'table: a cell each, contiguous rows', base: J('| a | b |', '| --- | --- |', '| 1 | 2 |', '| 3 | 4 |'), local: J('| a | b |', '| --- | --- |', '| 1 | 20 |', '| 3 | 4 |'), remote: J('| a | b |', '| --- | --- |', '| 1 | 2 |', '| 30 | 4 |'), ok: [J('| a | b |', '| --- | --- |', '| 1 | 20 |', '| 30 | 4 |')] },
  { name: 'table: two cells of one row', base: J('| a | b |', '| --- | --- |', '| one | two |'), local: J('| a | b |', '| --- | --- |', '| ONE | two |'), remote: J('| a | b |', '| --- | --- |', '| one | TWO |'), ok: [J('| a | b |', '| --- | --- |', '| ONE | TWO |')] },
  { name: 'table: the column widths on one side, a cell on the other', base: J('| a | b |', '| --- | --- |', '| one | two |'), local: J('| a | b |', '| ------------ | --- |', '| one | two |'), remote: J('| a | b |', '| --- | --- |', '| one | TWO |'), ok: [J('| a | b |', '| ------------ | --- |', '| one | TWO |')] },
  { name: 'table: one cell written differently on both sides', base: J('| a | b |', '| --- | --- |', '| one | two |'), local: J('| a | b |', '| --- | --- |', '| one | mine |'), remote: J('| a | b |', '| --- | --- |', '| one | theirs |'), ok: [] },
  { name: 'table: a row added on each side', base: J('| a |', '| --- |', '| 1 |'), local: J('| a |', '| --- |', '| 1 |', '| mine |'), remote: J('| a |', '| --- |', '| 1 |', '| theirs |'), ok: [J('| a |', '| --- |', '| 1 |', '| mine |', '| theirs |')] },
  { name: 'code: contiguous lines', base: J(`${F}js`, 'const a = 1', 'const b = 2', F), local: J(`${F}js`, 'const a = 10', 'const b = 2', F), remote: J(`${F}js`, 'const a = 1', 'const b = 20', F), ok: [J(`${F}js`, 'const a = 10', 'const b = 20', F)] },
  { name: 'code: the same line', base: J(`${F}js`, 'const a = 1', F), local: J(`${F}js`, 'const a = 10', F), remote: J(`${F}js`, 'const a = 20', F), ok: [] },
  { name: 'code: lines that look like tasks and marks are code', base: J(F, '- [ ] not a task', F, A), local: J(F, '- [x] not a task', F, A), remote: J(F, '- [ ] not a task', F, X(A)), ok: [J(F, '- [x] not a task', F, X(A))] },
  { name: 'a fence left open on one side does not swallow the rest', base: J(F, 'code', F, A, B), local: J(F, 'code', A, B), remote: J(F, 'code', F, X(A), B), ok: [J(F, 'code', X(A), B)] },
  // Kanban
  { name: 'kanban: a card moved and ticked, another added', base: board('- Todo', '  - [ ] one', '  - [ ] two', '- Done'), local: board('- Todo', '  - [ ] two', '- Done', '  - [x] one'), remote: board('- Todo', '  - [ ] one', '  - [ ] two', '  - [ ] three', '- Done'), ok: [board('- Todo', '  - [ ] two', '  - [ ] three', '- Done', '  - [x] one')] },
  { name: 'kanban: a column renamed, a card moved into it', base: board('- Todo', '  - [ ] one', '- Doing', '- Done'), local: board('- Todo', '  - [ ] one', '- In progress', '- Done'), remote: board('- Todo', '- Doing', '  - [ ] one', '- Done'), ok: [] },
  { name: 'kanban: a column added where the other side puts a card', base: board('- Todo', '  - [ ] one', '- Done', '  - [x] two'), local: board('- Todo', '  - [ ] one', '- Doing', '- Done', '  - [x] two'), remote: board('- Todo', '  - [ ] one', '  - [ ] two', '- Done'), ok: [board('- Todo', '  - [ ] one', '  - [ ] two', '- Doing', '- Done')] },
  { name: 'kanban: the done column on one side, a card on the other', base: J(K_OPEN, '- Todo', '  - [ ] one', K_CLOSE), local: J('<!-- kanban done="Shipped" -->', '- Todo', '  - [ ] one', K_CLOSE), remote: J(K_OPEN, '- Todo', '  - [x] one', K_CLOSE), ok: [J('<!-- kanban done="Shipped" -->', '- Todo', '  - [x] one', K_CLOSE)] },
  { name: 'kanban: the column of a new card deleted elsewhere is kept', base: board('- Todo', '  - [ ] one', '- Later'), local: board('- Todo', '  - [ ] one'), remote: board('- Todo', '  - [ ] one', '- Later', '  - [ ] new card'), ok: [board('- Todo', '  - [ ] one', '- Later', '  - [ ] new card')] },
  // Numbered lists
  { name: 'numbered: a move on one side, an addition on the other', base: J('1. one', '2. two', '3. three'), local: J('1. three', '2. one', '3. two'), remote: J('1. one', '2. two', '3. three', '4. four'), ok: [J('1. three', '2. one', '3. two', '4. four'), J('1. three', '2. four', '3. one', '4. two')] },
  { name: 'numbered: a deletion and an edit', base: J('1. one', '2. two', '3. three'), local: J('1. one', '2. three'), remote: J('1. one', '2. two', '3. three and more'), ok: [J('1. one', '2. three and more')] },
  { name: 'numbered: every item 1 stays 1', base: J('1. one', '1. two'), local: J('1. one', '1. mine', '1. two'), remote: J('1. one', '1. two', '1. theirs'), ok: [J('1. one', '1. mine', '1. two', '1. theirs')] },
  // Drawings
  { name: 'drawing: contiguous elements', base: scene(el('a', 1), el('b', 1)), local: scene(el('a', 2), el('b', 1)), remote: scene(el('a', 1), el('b', 2)), ok: [scene(el('a', 2), el('b', 2))] },
  { name: 'drawing: one element moved to the back, another edited and one added', base: scene(el('a', 1), el('b', 1)), local: scene(el('b', 1), el('a', 1)), remote: scene(el('a', 1), el('b', 2), el('c', 3)), ok: [scene(el('b', 2), el('c', 3), el('a', 1)), scene(el('b', 2), el('a', 1), el('c', 3))] },
  { name: 'drawing: the same element', base: scene(el('a', 1)), local: scene(el('a', 2)), remote: scene(el('a', 3)), ok: [] },
  { name: 'drawing: each side draws its own in one place', base: J('One.', '', 'Two.'), local: J('One.', '', scene(el('a', 1)), '', 'Two.'), remote: J('One.', '', scene(el('b', 1)), '', 'Two.'), ok: [J('One.', '', scene(el('a', 1)), '', scene(el('b', 1)), '', 'Two.')] },
  // No base
  { name: 'no base: a stale copy, a box ticked', base: null, local: J(A, B, C), remote: J(A, X(B), C), ok: [J(A, X(B), C)] },
  { name: 'no base: a stale copy, a state further along', base: null, local: J(A, Bk('running'), C), remote: J(A, Bk('review'), C), ok: [J(A, Bk('review'), C)] },
  { name: 'no base: a line of its own on each side', base: null, local: J(T('mine'), A, B), remote: J(A, B, T('theirs')), ok: [J(T('mine'), A, B, T('theirs'))] },
  { name: 'no base: one text written two ways is a conflict', base: null, local: J(A, T('call the bank about the loan'), C), remote: J(A, T('call the bank about the card'), C), ok: [] },
  { name: 'no base: a deletion comes back', base: null, local: J(A, B, C), remote: J(A, C), ok: [J(A, B, C)] },
  // Existing ⚠️ blocks: opaque
  ...([['EN', EN], ['ES', ES], ['old EN', OLD_EN], ['old ES', OLD_ES]] as const).flatMap(([lang, labels]): NamedCase[] => {
    const marked = J(A, '', ...block([T('beta mine')], [T('beta theirs')], [...labels]), '', C)
    return [
      { name: `block (${lang}): resolved on one side, a change elsewhere on the other`, base: marked, local: J(A, T('beta mine'), C), remote: marked.replace(C, X(C)), ok: [J(A, T('beta mine'), X(C))] },
      { name: `block (${lang}): each side touches one version`, base: marked, local: marked.replace('beta mine', 'beta mine too'), remote: marked.replace('beta theirs', 'beta theirs too'), ok: [marked.replace('beta mine', 'beta mine too').replace('beta theirs', 'beta theirs too')] },
      { name: `block (${lang}): another device merges an old copy against it`, base: J(A, B, C), local: J(X(A), B, C), remote: marked, ok: [marked.replace(A, X(A))] },
      { name: `block (${lang}): a line ticked right above and right below`, base: marked, local: marked.replace(A, X(A)), remote: marked.replace(C, X(C)), ok: [marked.replace(A, X(A)).replace(C, X(C))] },
    ]
  }),
  { name: 'block: the same conflict written by two devices is one', base: J(A, B, C), local: J(A, '', ...block(['beta mine'], ['beta theirs'], EN), '', C), remote: J(A, '', ...block(['beta mine'], ['beta theirs'], ES), '', C), ok: [] },
  { name: 'block nested in another (an older client): kept as it is', base: J(A, '', ...block(block(['one'], ['two'], OLD_EN), ['three'], EN), '', C), local: J(X(A), '', ...block(block(['one'], ['two'], OLD_EN), ['three'], EN), '', C), remote: J(A, '', ...block(block(['one'], ['two'], OLD_EN), ['three'], EN), '', X(C)), ok: [J(X(A), '', ...block(block(['one'], ['two'], OLD_EN), ['three'], EN), '', X(C))] },
  { name: 'a marker on its own is text', base: J(A, '', `> ${EN[1]}`, '', C), local: J(X(A), '', `> ${EN[1]}`, '', C), remote: J(A, '', `> ${EN[1]}`, '', X(C)), ok: [J(X(A), '', `> ${EN[1]}`, '', X(C))] },
  { name: 'a marker inside a code block (an older client) is code', base: J(F, `> ${EN[0]}`, 'x', F, A), local: J(F, `> ${EN[0]}`, 'x', F, X(A)), remote: J(F, `> ${EN[0]}`, 'x', 'y', F, A), ok: [J(F, `> ${EN[0]}`, 'x', 'y', F, X(A))] },
]
