// @vitest-environment happy-dom
//
// The list the queue bar's counts open (src/lib/agentTaskList.ts): which tasks
// it shows, in which groups and order, what each row says on its right (the
// place in the queue, the percent) and under its text.

import { describe, expect, it } from 'vitest'
import {
  agentListStep,
  agentListTasksOfDoc,
  agentStateCounts,
  agentTaskListDetail,
  agentTaskListGroups,
  plainInlineMarkdown,
  taskLineText,
} from '../../src/lib/agentTaskList'
import { agentTasksOfDoc, queuedAgentIds, type AgentDisplayOf } from '../../src/lib/agentSend'
import { load } from '../helpers/editorPipeline'

const ROBOT = '\u{1F916}'
const NOW = Date.parse('2026-11-20T12:00:00.000Z')

const asWritten: AgentDisplayOf = (_id, state) => state
const lostOne: AgentDisplayOf = (id, state) => (id === 'aaaa1' ? 'no-signal' : state)

const doc = load([
  `- [ ] Wire the **login** form ${ROBOT}aaaa1:running`,
  `  - [ ] A child ${ROBOT}bbbb2:queued`,
  '- [ ] Plain',
  `- [x] Ticked but queued ${ROBOT}cccc3:queued`,
  `- [ ] Asked something ${ROBOT}dddd4:waiting`,
  `- [ ] Broke ${ROBOT}eeee5:failed`,
  `- [x] Already done ${ROBOT}iiii9:done`,
  `- [ ] Look at it ${ROBOT}jjjj1:review`,
  `- [ ] Second running ${ROBOT}kkkk2:running`,
  '',
  '<!-- kanban -->',
  '- Todo',
  `  - [ ] Card with [a link](https://x.y) and \`code\` ${ROBOT}ffff6:queued`,
  '  - [ ] Plain card',
  '- Doing',
  `  - [ ] Other card ${ROBOT}gggg7:queued`,
  '<!-- /kanban -->',
  '',
  `- [ ] Last ${ROBOT}hhhh8:queued`,
].join('\n'))

describe('agentListTasksOfDoc', () => {
  it('lists the marked tasks with their first line as plain text and where they are', () => {
    const tasks = agentListTasksOfDoc(doc)
    expect(tasks.map((t) => `${t.kind}:${t.id}:${t.text}`)).toEqual([
      'item:aaaa1:Wire the login form', 'item:bbbb2:A child', 'item:cccc3:Ticked but queued', 'item:dddd4:Asked something',
      'item:eeee5:Broke', 'item:iiii9:Already done', 'item:jjjj1:Look at it', 'item:kkkk2:Second running',
      'card:ffff6:Card with a link and code', 'card:gggg7:Other card', 'item:hhhh8:Last',
    ])
    // The same tasks the bar counts, in the same order.
    expect(tasks.map((t) => t.id)).toEqual(agentTasksOfDoc(doc).map((t) => t.id))
    expect(doc.nodeAt(tasks[0].pos)?.type.name).toBe('taskItem')
    expect(tasks.find((t) => t.id === 'gggg7')).toMatchObject({ col: 1, idx: 0 })
    expect(doc.nodeAt(tasks.find((t) => t.id === 'gggg7')!.pos)?.attrs.board).toBeDefined()
  })
})

describe('taskLineText', () => {
  it('a line break inside a task reads as a space, not glued (the list rows and the report title)', () => {
    const multi = load([`- [ ] First line ${ROBOT}aaaa1:queued`, 'second line'].join('\n'))
    const item = multi.firstChild!.firstChild!
    expect(item.firstChild!.childCount).toBeGreaterThan(1) // the hardBreak is there
    expect(item.firstChild!.textContent).toContain('First line')
    expect(agentListTasksOfDoc(multi)[0].text).toBe('First line second line')
    expect(taskLineText(item.firstChild)).toBe('First line second line')
    expect(taskLineText(null)).toBe('')
  })
})

describe('agentTaskListGroups', () => {
  it('needs you first, then running, no signal, queued — then review, failed, and done last — never a ticked queued task', () => {
    const groups = agentTaskListGroups(agentListTasksOfDoc(doc), asWritten)
    expect(groups.map((g) => `${g.key}:${g.rows.map((r) => r.task.id).join(',')}`)).toEqual([
      'waiting:dddd4', 'running:aaaa1,kkkk2', 'queued:bbbb2,ffff6,gggg7,hhhh8', 'review:jjjj1', 'failed:eeee5', 'done:iiii9',
    ])
  })

  it('done: ticked done tasks and ticked reviews (cards too); a done task unticked by hand, a ticked failed / interrupted one, no', () => {
    const settled = load([
      `- [x] Finished ${ROBOT}aaaa1:done`,
      `- [ ] Reopened ${ROBOT}bbbb2:done`,
      `- [x] Accepted ${ROBOT}cccc3:review`,
      `- [x] Gave up ${ROBOT}dddd4:failed`,
      `- [x] Stopped ${ROBOT}eeee5:interrupted`,
      '',
      '<!-- kanban -->',
      '- Done',
      `  - [x] Card done ${ROBOT}ffff6:done`,
      '<!-- /kanban -->',
    ].join('\n'))
    const groups = agentTaskListGroups(agentListTasksOfDoc(settled), asWritten)
    expect(groups.map((g) => `${g.key}:${g.rows.map((r) => r.task.id).join(',')}`)).toEqual(['done:aaaa1,cccc3,ffff6'])
    expect(groups[0].rows.every((r) => r.display === 'done' && r.queuePosition === null)).toBe(true)
  })

  it('the queued rows carry their place in the order Copy prompt / Run hands them over', () => {
    const tasks = agentListTasksOfDoc(doc)
    const queued = agentTaskListGroups(tasks, asWritten).find((g) => g.key === 'queued')!
    expect(queued.rows.map((r) => r.queuePosition)).toEqual([1, 2, 3, 4])
    expect(queued.rows.map((r) => r.task.id)).toEqual(queuedAgentIds(agentTasksOfDoc(doc), asWritten))
    // Only queued rows have one.
    expect(agentTaskListGroups(tasks, asWritten).filter((g) => g.key !== 'queued').every((g) => g.rows.every((r) => r.queuePosition === null))).toBe(true)
  })

  it('an accepted task: its own group, after what runs and before the queue, without a place in it', () => {
    const taken: AgentDisplayOf = (id, state) => (id === 'bbbb2' || id === 'cccc3' ? 'accepted' : state)
    const groups = agentTaskListGroups(agentListTasksOfDoc(doc), taken)
    expect(groups.map((g) => g.key)).toEqual(['waiting', 'running', 'accepted', 'queued', 'review', 'failed', 'done'])
    expect(groups.find((g) => g.key === 'accepted')!.rows.map((r) => [r.task.id, r.queuePosition])).toEqual([['bbbb2', null]])
    expect(groups.find((g) => g.key === 'queued')!.rows.map((r) => r.queuePosition)).toEqual([1, 2, 3])
  })

  it('a silent running task moves to "no signal" — the groups agree with the bar\'s counts', () => {
    const tasks = agentListTasksOfDoc(doc)
    const groups = agentTaskListGroups(tasks, lostOne)
    expect(groups.map((g) => g.key)).toEqual(['waiting', 'running', 'no-signal', 'queued', 'review', 'failed', 'done'])
    expect(groups.find((g) => g.key === 'no-signal')!.rows[0]).toMatchObject({ display: 'no-signal', task: { id: 'aaaa1' } })
    // The bar counts every group of the list, with its size (from the bar's own walk of the document).
    const counts = agentStateCounts(agentTasksOfDoc(doc), lostOne)
    for (const [key, n] of Object.entries(counts)) expect(groups.find((g) => g.key === key)?.rows.length ?? 0).toBe(n)
  })

  it('an id twice (a sync merge) keeps its first place in the queue', () => {
    const twice = load(`- [ ] A ${ROBOT}aaaa1:queued\n- [ ] B ${ROBOT}bbbb2:queued\n- [ ] A again ${ROBOT}aaaa1:queued`)
    const rows = agentTaskListGroups(agentListTasksOfDoc(twice), asWritten)[0].rows
    expect(rows.map((r) => r.queuePosition)).toEqual([1, 2, 1])
  })

  it('nothing marked: no groups', () => {
    expect(agentTaskListGroups(agentListTasksOfDoc(load('- [ ] nothing')), asWritten)).toEqual([])
  })
})

describe('agentTaskListDetail', () => {
  const started = new Date(NOW - 12 * 60_000).toISOString()
  it('running: the percent, what it is doing and how long it has been at it', () => {
    expect(agentTaskListDetail('running', { percent: '40 %', progress: ' Writing\n tests ', startedAt: started }, NOW))
      .toMatchObject({ percent: 40, doing: 'Writing tests', elapsedMs: 12 * 60_000 })
    expect(agentTaskListDetail('running', { percent: '140' }, NOW)).toMatchObject({ percent: null, doing: null, elapsedMs: null })
  })
  it('waiting: its question; no signal: how long since it was heard of; failed: why', () => {
    expect(agentTaskListDetail('waiting', { question: 'Which DB?', percent: '50' }, NOW)).toMatchObject({ question: 'Which DB?', percent: null })
    expect(agentTaskListDetail('no-signal', { lastSignal: new Date(NOW - 3 * 3600_000).toISOString() }, NOW).silentMs).toBe(3 * 3600_000)
    expect(agentTaskListDetail('failed', { failReason: 'No tests' }, NOW).failReason).toBe('No tests')
  })
  it('done: how long since it finished', () => {
    expect(agentTaskListDetail('done', { finishedAt: new Date(NOW - 2 * 3600_000).toISOString(), percent: '100' }, NOW))
      .toMatchObject({ finishedMs: 2 * 3600_000, percent: null })
    expect(agentTaskListDetail('done', {}, NOW).finishedMs).toBeNull()
  })
  it('accepted: the computer and how long ago', () => {
    const at = new Date(NOW - 5 * 60_000).toISOString()
    expect(agentTaskListDetail('accepted', { accepted: `${at} ids=bbbb2 machine=MY%20PC`, machine: 'OLD' }, NOW))
      .toMatchObject({ acceptedOn: 'MY PC', acceptedMs: 5 * 60_000 })
  })
  it('no block: nothing', () => {
    expect(agentTaskListDetail('running', undefined, NOW)).toEqual({
      percent: null, doing: null, elapsedMs: null, question: null, silentMs: null, acceptedOn: null, acceptedMs: null, failReason: null, finishedMs: null,
    })
  })
})

describe('plainInlineMarkdown', () => {
  it('drops the marks, keeps the words', () => {
    expect(plainInlineMarkdown('**Bold** and _it_ and ~~gone~~ and `x` and [t](u) and [[Note|alias]]')).toBe('Bold and it and gone and x and t and alias')
    expect(plainInlineMarkdown('snake_case_name stays')).toBe('snake_case_name stays')
  })
})

describe('agentListStep', () => {
  it('arrows wrap around, Home / End jump, other keys do nothing', () => {
    expect(agentListStep(-1, 3, 'ArrowDown')).toBe(0)
    expect(agentListStep(2, 3, 'ArrowDown')).toBe(0)
    expect(agentListStep(0, 3, 'ArrowUp')).toBe(2)
    expect(agentListStep(1, 3, 'Home')).toBe(0)
    expect(agentListStep(1, 3, 'End')).toBe(2)
    expect(agentListStep(1, 3, 'Enter')).toBeNull()
    expect(agentListStep(0, 0, 'ArrowDown')).toBeNull()
  })
})
