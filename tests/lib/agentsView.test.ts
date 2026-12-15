// The agents view of the brain — its pure logic (src/lib/agentsView.ts): which
// notes are projects, the tasks of a section as the view shows them (in the
// order of the note, their state, subtasks), the sections left out, the counts,
// the signals of a ganglion, the running count of the title bar and the edits
// of a task's line its actions make.

import { describe, expect, it } from 'vitest'
import {
  agentBlockMarkers,
  agentBlockTravels,
  agentProjectSignals,
  agentProjects,
  agentQueuedIds,
  agentRunningCount,
  agentSectionTasks,
  agentViewCounts,
  agentViewListGroups,
  agentViewTaskPin,
  agentViewTaskPinHolds,
  agentViewTaskState,
  agentViewTaskTravels,
  editAgentViewTask,
  findAgentViewTask,
  isAgentProject,
  locateAgentViewTask,
  withTaskChecked,
  emptyAgentViewCounts,
  type AgentViewNote,
} from '../../src/lib/agentsView'
import type { AgentDisplayOf } from '../../src/lib/agentSend'

/** The display state as written (no block knowledge): a running task stays running. */
const asWritten = (_id: string, state: string) => state

const note = (id: string, sections: Array<[string, string]>, extra: Partial<AgentViewNote> = {}): AgentViewNote => ({
  id,
  title: id.toUpperCase(),
  filePath: `/notes/${id}`,
  sections: sections.map(([name, content], i) => ({ id: `${id}-s${i}`, name, content })),
  ...extra,
})

describe('the state the view shows for a task line', () => {
  it('no marker: open, or done with the box ticked', () => {
    expect(agentViewTaskState(null, false, asWritten)).toBe('open')
    expect(agentViewTaskState(null, true, asWritten)).toBe('done')
  })

  it('the agent states as written; a done task unticked by hand is open again', () => {
    for (const s of ['queued', 'review', 'failed', 'interrupted'] as const) {
      expect(agentViewTaskState({ id: 'aaaaa', state: s }, false, asWritten)).toBe(s)
    }
    expect(agentViewTaskState({ id: 'aaaaa', state: 'done' }, true, asWritten)).toBe('done')
    expect(agentViewTaskState({ id: 'aaaaa', state: 'done' }, false, asWritten)).toBe('open')
  })

  it('ticked by the user: over, unless an agent still has it', () => {
    for (const s of ['queued', 'review', 'failed', 'interrupted']) {
      expect(agentViewTaskState({ id: 'aaaaa', state: s }, true, asWritten)).toBe('done')
    }
    expect(agentViewTaskState({ id: 'aaaaa', state: 'running' }, true, asWritten)).toBe('running')
    expect(agentViewTaskState({ id: 'aaaaa', state: 'waiting' }, true, asWritten)).toBe('waiting')
  })

  it('a silent running / waiting task shows "no signal" (from the display state); an unknown state is unknown', () => {
    const silent = () => 'no-signal'
    expect(agentViewTaskState({ id: 'aaaaa', state: 'running' }, false, silent)).toBe('no-signal')
    expect(agentViewTaskState({ id: 'aaaaa', state: 'waiting' }, false, silent)).toBe('no-signal')
    expect(agentViewTaskState({ id: 'aaaaa', state: 'paused' }, false, asWritten)).toBe('unknown')
  })
})

describe('the tasks of a section', () => {
  const content = [
    'Intro paragraph',
    '',
    '- [ ] First 📅2026-12-02 🔺high',
    '  - [ ] its subtask',
    '    - [x] a deeper one',
    '- [x] Second 🤖abc12:review',
    '  - [ ] nested with its own agent 🤖def34:queued',
    '- plain bullet',
    '  - [ ] under a bullet',
    '- [ ] **Bold** and [a link](https://x.y)',
    '```',
    '- [ ] in a code block',
    '```',
  ].join('\n')
  const tasks = agentSectionTasks(content, 'n', 's', asWritten)

  it('in the order of the note: top-level tasks, and a nested one only with its own marker', () => {
    expect(tasks.map((t) => t.title)).toEqual(['First', 'Second', 'nested with its own agent', 'under a bullet', 'Bold and a link'])
  })

  it('their state, subtasks, importance and deadline', () => {
    const [first, second, nested, bullet] = tasks
    expect(first).toMatchObject({ state: 'open', subtasks: 2, importance: 'high', due: '2026-12-02', id: null })
    expect(second).toMatchObject({ state: 'done', id: 'abc12', lineState: 'review', checked: true, subtasks: 1 })
    expect(nested).toMatchObject({ state: 'queued', id: 'def34' })
    expect(bullet).toMatchObject({ state: 'open', subtasks: 0 })
  })

  it('a stable key: the marker id, else the text and which occurrence of it', () => {
    expect(tasks[1].key).toBe('abc12')
    const twice = agentSectionTasks('- [ ] same\n- [ ] same', 'n', 's', asWritten)
    expect(twice[0].key).not.toBe(twice[1].key)
    // A line inserted above does not change the key of a task.
    const moved = agentSectionTasks('- [ ] new one\n- [ ] same\n- [ ] same', 'n', 's', asWritten)
    expect(moved[1].key).toBe(twice[0].key)
  })

  it('a kanban card is a task (its column is a plain bullet)', () => {
    const board = ['<!-- kanban done="Done" -->', '- Todo', '  - [ ] Card 🤖kkk11:running', '- Done', '  - [x] Old card', '<!-- /kanban -->'].join('\n')
    expect(agentSectionTasks(board, 'n', 's', asWritten).map((t) => [t.title, t.state])).toEqual([['Card', 'running'], ['Old card', 'done']])
  })

  it('the title is the first line; the continuation lines are its brief', () => {
    const [task] = agentSectionTasks('- [ ] **Title** 📅2026-12-02 🤖ttt11:queued\nthe brief\nand more', 'n', 's', asWritten)
    expect(task).toMatchObject({ title: 'Title', description: ['the brief', 'and more'], inKanban: false })
  })

  it('a kanban card says so', () => {
    const board = ['<!-- kanban -->', '- Todo', '  - [ ] Card', '<!-- /kanban -->'].join('\n')
    expect(agentSectionTasks(board, 'n', 's', asWritten)[0].inKanban).toBe(true)
  })

  it('a task after a paragraph that broke the list is not nested', () => {
    const text = ['- [ ] Parent', '', 'A paragraph', '  - [ ] indented, but its own list'].join('\n')
    expect(agentSectionTasks(text, 'n', 's', asWritten).map((t) => t.title)).toEqual(['Parent', 'indented, but its own list'])
  })
})

describe('which notes are projects', () => {
  const withAgent = note('a', [['Tasks', '- [ ] x 🤖aaaaa:queued']])
  const plain = note('b', [['Tasks', '- [ ] just a task']])

  it('a note with an agent task, or with a project folder', () => {
    expect(isAgentProject(withAgent, false)).toBe(true)
    expect(isAgentProject(plain, false)).toBe(false)
    expect(isAgentProject(plain, true)).toBe(true)
    expect(isAgentProject(plain, false, true)).toBe(true)
  })

  it('never an encrypted, linked or archived note', () => {
    expect(isAgentProject({ ...withAgent, encryption: { alg: 'x' } }, true)).toBe(false)
    expect(isAgentProject({ ...withAgent, linked: {} }, true)).toBe(false)
    expect(isAgentProject({ ...withAgent, archived: true }, true)).toBe(false)
  })

  it('a 🤖 outside a task line does not make one', () => {
    expect(isAgentProject(note('c', [['S', 'A robot 🤖abcde:queued in a paragraph']]), false)).toBe(false)
  })
})

describe('the projects of the view', () => {
  const notes = [
    note('zeta', [
      ['Agents', '- [ ] one 🤖aaaa1:queued\n- [x] two 🤖aaaa2:done\n- [ ] three 🤖aaaa3:waiting'],
      ['Empty', 'No tasks here'],
      ['Only done', '- [x] finished 🤖aaaa4:done'],
      ['Plain', '- [ ] a plain checklist\n- [x] and a done one'],
    ]),
    note('alpha', [['Tasks', '- [ ] open one']]),
    note('plain', [['Tasks', '- [ ] nothing for agents']]),
  ]
  const folderNoteIds = new Set(['alpha'])

  it('the notes that are projects, sorted by title', () => {
    const projects = agentProjects(notes, asWritten, { folderNoteIds, showDone: false })
    expect(projects.map((p) => p.noteId)).toEqual(['alpha', 'zeta'])
    expect(projects[1].hasMarkers).toBe(true)
    expect(projects[0].hasMarkers).toBe(false)
  })

  it('only a section with a task for agents shows; one with only done tasks too, empty, while they are hidden', () => {
    const [, zeta] = agentProjects(notes, asWritten, { folderNoteIds, showDone: false })
    expect(zeta.sections.map((s) => s.name)).toEqual(['Agents', 'Only done'])
    expect(zeta.sections[0].tasks.map((t) => t.title)).toEqual(['one', 'three'])
    expect(zeta.sections[0]).toMatchObject({ openCount: 2, doneCount: 1 })
    // Used for agents and all done: it stays, to add more there, with its «N done».
    expect(zeta.sections[1]).toMatchObject({ tasks: [], openCount: 0, doneCount: 1 })
  })

  it('a revealed section with nothing to show is left to its new task field', () => {
    const revealed = { noteId: 'zeta', sectionId: 'zeta-s1' }
    const [, zeta] = agentProjects(notes, asWritten, { folderNoteIds, showDone: false, revealed })
    expect(zeta.sections.map((s) => s.name)).toEqual(['Agents', 'Only done'])
  })

  it('a section of plain checklists is left out, its tasks too — also of a project with a folder only', () => {
    const [alpha, zeta] = agentProjects(notes, asWritten, { folderNoteIds, showDone: true })
    expect(zeta.sections.map((s) => s.name)).not.toContain('Plain')
    expect(zeta.tasks.map((t) => t.title)).not.toContain('a plain checklist')
    expect(alpha.sections).toEqual([])
    expect(alpha.tasks).toEqual([])
    expect(alpha.counts.open).toBe(0)
  })

  it('a revealed section shows with its tasks not handed over, and counts them', () => {
    const revealed = { noteId: 'zeta', sectionId: 'zeta-s3' }
    const [, zeta] = agentProjects(notes, asWritten, { folderNoteIds, showDone: true, revealed })
    expect(zeta.sections.map((s) => s.name)).toEqual(['Agents', 'Only done', 'Plain'])
    expect(zeta.sections[2].tasks.map((t) => [t.title, t.state])).toEqual([['a plain checklist', 'open'], ['and a done one', 'done']])
    expect(zeta.counts.open).toBe(1)
    // With the done ones hidden, its done task hides like any other.
    const [, hidden] = agentProjects(notes, asWritten, { folderNoteIds, showDone: false, revealed })
    expect(hidden.sections.find((s) => s.name === 'Plain')?.tasks.map((t) => t.title)).toEqual(['a plain checklist'])
    // Revealed in another note: nothing here.
    const [, other] = agentProjects(notes, asWritten, { folderNoteIds, showDone: true, revealed: { noteId: 'alpha', sectionId: 'zeta-s3' } })
    expect(other.sections.map((s) => s.name)).toEqual(['Agents', 'Only done'])
  })

  it('with the done ones shown, they are in their place; the selected one shows anyway', () => {
    const [, shown] = agentProjects(notes, asWritten, { folderNoteIds, showDone: true })
    expect(shown.sections.map((s) => s.name)).toEqual(['Agents', 'Only done'])
    expect(shown.sections[0].tasks.map((t) => t.title)).toEqual(['one', 'two', 'three'])
    const [, kept] = agentProjects(notes, asWritten, { folderNoteIds, showDone: false, keepKey: 'aaaa2' })
    expect(kept.sections[0].tasks.map((t) => t.title)).toEqual(['one', 'two', 'three'])
  })

  it('the counts cover every task of the sections with tasks for agents, shown or not', () => {
    const [, zeta] = agentProjects(notes, asWritten, { folderNoteIds, showDone: false })
    expect(zeta.counts).toMatchObject({ queued: 1, waiting: 1, done: 2, open: 0 })
    expect(agentViewCounts(zeta.tasks).done).toBe(2)
  })

  it('every section of the note is listed, shown or not (where a task can go), saying which have tasks for agents', () => {
    const [, zeta] = agentProjects(notes, asWritten, { folderNoteIds, showDone: false })
    expect(zeta.allSections.map((s) => [s.name, s.hasAgentTasks])).toEqual([
      ['Agents', true], ['Empty', false], ['Only done', true], ['Plain', false],
    ])
  })

  it('a task is found again by its note and its key', () => {
    const projects = agentProjects(notes, asWritten, { folderNoteIds, showDone: false })
    expect(findAgentViewTask(projects, { noteId: 'zeta', key: 'aaaa3' })?.task.title).toBe('three')
    expect(findAgentViewTask(projects, { noteId: 'zeta', key: 'gone1' })).toBeNull()
    expect(findAgentViewTask(projects, null)).toBeNull()
  })

  it('Run hands over the queued tasks in the order of the note', () => {
    const p = agentProjects([note('q', [['A', '- [ ] a 🤖qqqq1:queued\n- [ ] b 🤖qqqq2:failed'], ['B', '- [ ] c 🤖qqqq3:queued\n- [x] d 🤖qqqq4:queued']])], asWritten, { folderNoteIds: new Set(), showDone: false })[0]
    expect(agentQueuedIds(p.tasks)).toEqual(['qqqq1', 'qqqq3'])
  })
})

describe('a task an agent has accepted', () => {
  const taken: AgentDisplayOf = (id, state) => (id.startsWith('t') ? 'accepted' : state)
  const content = '- [ ] a 🤖taaa1:queued\n- [ ] b 🤖qqqq2:queued\n- [x] c 🤖tccc3:queued\n- [ ] d 🤖rrrr4:running'

  it('has a state of its own — not once it is ticked — and Run does not hand it over', () => {
    const [p] = agentProjects([note('q', [['A', content]])], taken, { folderNoteIds: new Set(), showDone: true })
    expect(p.tasks.map((x) => x.state)).toEqual(['accepted', 'queued', 'done', 'running'])
    expect(p.counts).toMatchObject({ accepted: 1, queued: 1, running: 1 })
    expect(agentQueuedIds(p.tasks)).toEqual(['qqqq2'])
    const groups = agentViewListGroups([p])
    expect(groups.map((g) => g.state)).toEqual(['running', 'accepted', 'queued'])
    expect(groups.map((g) => g.rows[0].queuePosition)).toEqual([null, null, 1])
    expect(agentProjectSignals({ ...emptyAgentViewCounts(), accepted: 2, queued: 3 })).toEqual([{ state: 'accepted', count: 2 }, { state: 'queued', count: 3 }])
  })
})

describe('which tasks can go to another note', () => {
  it('one no agent has worked on: no marker, or queued; a report stays with its note', () => {
    expect(agentBlockTravels(['- [ ] A'], asWritten)).toBe(true)
    expect(agentBlockTravels(['- [ ] A 🤖abc12:queued'], asWritten)).toBe(true)
    for (const state of ['running', 'waiting', 'review', 'failed', 'done', 'interrupted', 'newer']) {
      expect(agentBlockTravels([`- [ ] A 🤖abc12:${state}`], asWritten)).toBe(false)
    }
  })

  it('every marker of the block counts: a subtask an agent worked on keeps the whole task in its note', () => {
    const block = ['- [ ] Parent 🤖ppp11:queued', 'its brief', '  - [ ] Child 🤖ccc11:review', '  - [ ] Plain']
    expect(agentBlockTravels(block, asWritten)).toBe(false)
    expect(agentBlockMarkers(block)).toEqual([{ id: 'ppp11', state: 'queued' }, { id: 'ccc11', state: 'review' }])
    expect(agentBlockTravels(['- [ ] Parent', '  - [ ] Child 🤖ccc11:running'], asWritten)).toBe(false)
    expect(agentBlockTravels(['- [ ] Parent', '  - [ ] Child 🤖ccc11:queued', '    - [ ] Deeper 🤖ddd11:queued'], asWritten)).toBe(true)
    expect(agentBlockMarkers(['- [ ] Parent', '  - [ ] Child 🤖ccc11:queued', '    - [ ] Deeper 🤖ddd11:queued']).map((m) => m.id)).toEqual(['ccc11', 'ddd11'])
  })

  it('read on the section as it is: the task with what hangs under it', () => {
    const content = ['- [ ] Free', '  - [ ] sub 🤖sss11:queued', '- [ ] Held', '  - [ ] sub 🤖hhh11:failed', '- [ ] Last'].join('\n')
    // (A nested task with a marker of its own is shown as a task too: picked by title.)
    const tasks = agentSectionTasks(content, 'n', 's', asWritten)
    const [free, held, last] = ['Free', 'Held', 'Last'].map((title) => tasks.find((x) => x.title === title)!)
    expect(agentViewTaskTravels(content, free, asWritten)).toBe(true)
    expect(agentViewTaskTravels(content, held, asWritten)).toBe(false)
    expect(agentViewTaskTravels(content, last, asWritten)).toBe(true)
    // Gone from the section: nothing to move.
    expect(agentViewTaskTravels('- [ ] other', last, asWritten)).toBe(false)
  })

  it('nor one an agent has accepted, or with an accepted subtask: it would not find it where it took it', () => {
    const taken: AgentDisplayOf = (id, state) => (id === 'ccc11' ? 'accepted' : state)
    expect(agentBlockTravels(['- [ ] A 🤖ccc11:queued'], taken)).toBe(false)
    expect(agentBlockTravels(['- [ ] Parent 🤖ppp11:queued', '  - [ ] Child 🤖ccc11:queued'], taken)).toBe(false)
    expect(agentBlockTravels(['- [ ] Parent', '  - [x] Child 🤖ccc11:queued'], taken)).toBe(true) // ticked: nobody's
  })

  it('never a kanban card: it moves in its board', () => {
    const board = ['<!-- kanban -->', '- Todo', '  - [ ] Card', '<!-- /kanban -->'].join('\n')
    const [card] = agentSectionTasks(board, 'n', 's', asWritten)
    expect(card.inKanban).toBe(true)
    expect(agentViewTaskTravels(board, card, asWritten)).toBe(false)
  })
})

describe('the detail tells the task it shows is still the one chosen', () => {
  const tasksOf = (content: string) => agentSectionTasks(content, 'n', 's', asWritten)

  it('a task with a marker is its id, wherever it goes', () => {
    const [task] = tasksOf('- [ ] A 🤖aaaa1:queued')
    const pin = agentViewTaskPin(tasksOf('- [ ] A 🤖aaaa1:queued'), task)
    const now = tasksOf('- [ ] new\n- [ ] A 🤖aaaa1:queued')
    expect(agentViewTaskPinHolds(pin, now, now[1])).toBe(true)
  })

  it('the only task with its text: lines written above it do not matter', () => {
    const before = tasksOf('- [ ] A\n- [ ] B')
    const pin = agentViewTaskPin(before, before[1])
    const now = tasksOf('- [ ] new\n- [ ] A\n- [ ] B')
    const b = now.find((x) => x.key === pin.key)!
    expect(b.lineIndex).toBe(2)
    expect(agentViewTaskPinHolds(pin, now, b)).toBe(true)
  })

  it('a twin added above it takes its key: not the task chosen', () => {
    const before = tasksOf('- [ ] Other\n- [ ] Same\n  its brief')
    const pin = agentViewTaskPin(before, before[1])
    // Another window adds "Same" (no brief) right above: the key now names that one, at the same line.
    const now = tasksOf('- [ ] Other\n- [ ] Same\n- [ ] Same\n  its brief')
    const named = now.find((x) => x.key === pin.key)!
    expect(named.lineIndex).toBe(1)
    expect(named.description).toEqual([])
    expect(agentViewTaskPinHolds(pin, now, named)).toBe(false)
  })

  it('with a twin already there: it holds while its line stays where it was', () => {
    const content = '- [ ] Same\n- [ ] Same\n- [ ] Tail'
    const before = tasksOf(content)
    const pin = agentViewTaskPin(before, before[1])
    expect(agentViewTaskPinHolds(pin, tasksOf(content), tasksOf(content)[1])).toBe(true)
    const shifted = tasksOf('- [ ] new\n- [ ] Same\n- [ ] Same\n- [ ] Tail')
    expect(agentViewTaskPinHolds(pin, shifted, shifted.find((x) => x.key === pin.key)!)).toBe(false)
  })
})

describe('the signals of a ganglion', () => {
  it('the most urgent states with their number, at most two: needs you, failed, running, to review, queued', () => {
    const counts = agentViewCounts([{ state: 'queued' }, { state: 'review' }, { state: 'running' }, { state: 'running' }])
    expect(agentProjectSignals(counts)).toEqual([{ state: 'running', count: 2 }, { state: 'review', count: 1 }])
    const urgent = agentViewCounts([{ state: 'failed' }, { state: 'waiting' }, { state: 'running' }])
    expect(agentProjectSignals(urgent).map((s) => s.state)).toEqual(['waiting', 'failed'])
    expect(agentProjectSignals(agentViewCounts([{ state: 'open' }, { state: 'done' }]))).toEqual([])
  })
})

describe('the list of handed-over tasks (the pill, the title bar on hover)', () => {
  const projects = agentProjects([
    note('beta', [['S', '- [ ] b1 🤖bbbb1:queued\n- [ ] b2 🤖bbbb2:running\n- [ ] b3 🤖bbbb3:queued\n- [x] b4 🤖bbbb4:done']]),
    note('alpha', [['S', '- [ ] a1 🤖aaaa1:waiting\n- [ ] a2 🤖aaaa2:queued\n- [ ] a3 plain']]),
  ], asWritten, { folderNoteIds: new Set(), showDone: true })

  it('groups by state in the pill order, only the groups with rows, projects in their order', () => {
    const groups = agentViewListGroups(projects)
    expect(groups.map((g) => g.state)).toEqual(['waiting', 'running', 'queued'])
    expect(groups[2].rows.map((r) => [r.project.noteId, r.task.title])).toEqual([['alpha', 'a2'], ['beta', 'b1'], ['beta', 'b3']])
  })

  it('a queued row carries its place in its own project queue; the others none', () => {
    const groups = agentViewListGroups(projects)
    expect(groups[2].rows.map((r) => r.queuePosition)).toEqual([1, 1, 2])
    expect(groups[0].rows[0].queuePosition).toBeNull()
  })

  it('nothing handed over: no groups', () => {
    expect(agentViewListGroups([])).toEqual([])
  })
})

describe('the running tasks of the title bar', () => {
  it('counts the lines that say running, in the notes the view can read', () => {
    const notes = [
      note('a', [['S', '- [ ] x 🤖aaaa1:running\n- [ ] y 🤖aaaa2:running\n- [ ] z 🤖aaaa3:queued']]),
      note('b', [['S', '- [ ] w 🤖bbbb1:running']], { encryption: { alg: 'x' } }),
      note('c', [['S', 'text that says :running but no marker']]),
    ]
    expect(agentRunningCount(notes)).toBe(2)
  })

  it('leaves out the ones `silent` says have no signal', () => {
    const notes = [note('a', [['S', '- [ ] x 🤖aaaa1:running\n- [ ] y 🤖aaaa2:running']])]
    expect(agentRunningCount(notes, (n, id) => n.id === 'a' && id === 'aaaa2')).toBe(1)
  })
})

describe('the edits of a task line', () => {
  it('ticks or unticks the box of a task line, nothing else', () => {
    expect(withTaskChecked('  - [ ] a', true)).toBe('  - [x] a')
    expect(withTaskChecked('- [X] a', false)).toBe('- [ ] a')
    expect(withTaskChecked('- a', true)).toBe('- a')
  })

  it('queues a task without a marker: the marker at the end of its first line', () => {
    const content = 'Intro\n- [ ] Task 📅2026-12-01\n  more text\n- [ ] Other'
    const [task] = agentSectionTasks(content, 'n', 's', asWritten)
    expect(editAgentViewTask(content, task, { id: 'zzzz9', state: 'queued', checked: false }))
      .toBe('Intro\n- [ ] Task 📅2026-12-01 🤖zzzz9:queued\n  more text\n- [ ] Other')
  })

  it('finds the task by its marker, wherever it went; marks it done with its box', () => {
    const before = '- [ ] A 🤖aaaa1:review'
    const [task] = agentSectionTasks(before, 'n', 's', asWritten)
    const moved = '- [ ] new line\n- [ ] A 🤖aaaa1:review'
    expect(editAgentViewTask(moved, task, { id: 'aaaa1', state: 'done', checked: true })).toBe('- [ ] new line\n- [x] A 🤖aaaa1:done')
  })

  it('takes a task out of the queue: the marker goes', () => {
    const content = '- [ ] A 🤖aaaa1:queued\r\n- [ ] B'
    const [task] = agentSectionTasks(content, 'n', 's', asWritten)
    expect(editAgentViewTask(content, task, { id: 'aaaa1', state: null })).toBe('- [ ] A\r\n- [ ] B')
  })

  it('a task without a marker is found by its line, at its index or the nearest equal one', () => {
    const content = '- [ ] B\n- [ ] A'
    const [, a] = agentSectionTasks(content, 'n', 's', asWritten)
    expect(locateAgentViewTask('- [ ] new\n- [ ] B\n- [ ] A', a)).toBe(2)
    expect(locateAgentViewTask('- [ ] B', a)).toBe(-1)
  })

  it('nothing to write when the task is gone or nothing changes', () => {
    const [task] = agentSectionTasks('- [ ] A 🤖aaaa1:queued', 'n', 's', asWritten)
    expect(editAgentViewTask('- [ ] other', task, { id: 'aaaa1', state: 'done' })).toBeNull()
    expect(editAgentViewTask('- [ ] A 🤖aaaa1:queued', task, { id: 'aaaa1', state: 'queued' })).toBeNull()
  })
})
