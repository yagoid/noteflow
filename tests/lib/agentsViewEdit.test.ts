// The agents view of the brain — the edits of a section's markdown its actions
// make (src/lib/agentsViewEdit.ts): a task's block (its brief and what hangs
// under it), its title, its brief, a new task (title + brief) at the end of a
// section, and moving a task within a section or into another one.

import { describe, expect, it } from 'vitest'
import { agentTaskContinues, agentTaskLines } from '../../src/lib/agentTasks'
import {
  agentAddTask,
  agentCutTask,
  agentDescriptionLines,
  agentInsertTask,
  agentMoveTaskWithin,
  agentSortCheckedTask,
  agentSortOnCheck,
  agentTaskCheckedAt,
  agentTaskBlock,
  agentTaskDescription,
  agentTaskTitleText,
  withAgentTaskDescription,
  withAgentTaskTitle,
} from '../../src/lib/agentsViewEdit'

const md = (...lines: string[]) => lines.join('\n')

describe("a task's block", () => {
  it('its brief (the continuation lines) and its subtasks, with their own continuations', () => {
    const lines = [
      '- [ ] Parent',
      'its brief',
      'more brief',
      '  - [ ] child',
      'lazy line of the child',
      '    - [x] grandchild',
      '- [ ] Next',
    ]
    expect(agentTaskBlock(lines, 0)).toEqual({ descEnd: 3, end: 6 })
  })

  it('a blank line ends it, unless more of it (deeper) follows', () => {
    expect(agentTaskBlock(['- [ ] A', '', 'Paragraph'], 0)).toEqual({ descEnd: 1, end: 1 })
    expect(agentTaskBlock(['- [ ] A', '', '  - [ ] loose child', '', '- [ ] B'], 0)).toEqual({ descEnd: 1, end: 3 })
  })

  it('a kanban card: a deeper line hangs under it, it is not its brief', () => {
    const board = ['<!-- kanban -->', '- Todo', '  - [ ] Card', '    extra under it', '  - [ ] Other', '<!-- /kanban -->']
    expect(agentTaskBlock(board, 2)).toEqual({ descEnd: 3, end: 4 })
  })
})

describe('the title', () => {
  it('reads the first line without annotations nor marker, inline marks kept', () => {
    expect(agentTaskTitleText('- [ ] **Fix** the login 📅2026-12-03 🔺high 🤖abc12:queued')).toBe('**Fix** the login')
    expect(agentTaskTitleText('plain text')).toBe('')
  })

  it('a new title keeps the box, the annotations and the marker (written last)', () => {
    const content = md('Intro', '- [x] Old title 📅2026-12-03 ⏰09:30 🔺high 🤖abc12:review', 'its brief')
    expect(withAgentTaskTitle(content, 1, '  New\ntitle  ')).toBe(md('Intro', '- [x] New title 📅2026-12-03 ⏰09:30 🔺high 🤖abc12:review', 'its brief'))
  })

  it('nothing to write: an empty title, the same one, or no task there', () => {
    const content = md('- [ ] Same')
    expect(withAgentTaskTitle(content, 0, '   ')).toBeNull()
    expect(withAgentTaskTitle(content, 0, 'Same')).toBeNull()
    expect(withAgentTaskTitle('Paragraph', 0, 'x')).toBeNull()
  })

  it('keeps CRLF line ends and a BOM', () => {
    expect(withAgentTaskTitle('﻿- [ ] a\r\n- [ ] b', 1, 'B')).toBe('﻿- [ ] a\r\n- [ ] B')
  })
})

describe('the brief', () => {
  it('reads the continuation lines, trimmed, one per line', () => {
    const content = md('- [ ] Task 🤖abc12:queued', 'first line', '   second `code`', '  - [ ] subtask')
    expect(agentTaskDescription(content, 0)).toBe('first line\nsecond `code`')
  })

  it('writes the lines under the first one, at column 0; blank ones dropped; the subtasks stay', () => {
    const content = md('- [ ] Task', 'old brief', '  - [ ] subtask', '- [ ] Next')
    const next = withAgentTaskDescription(content, 0, 'new one\n\n  and more  ')
    expect(next).toBe(md('- [ ] Task', 'new one', 'and more', '  - [ ] subtask', '- [ ] Next'))
    expect(agentTaskLines(next as string)[0].more).toEqual(['new one', 'and more'])
  })

  it('an empty brief removes it', () => {
    expect(withAgentTaskDescription(md('- [ ] Task', 'old'), 0, '  ')).toBe('- [ ] Task')
  })

  it('a line that would start a block of its own stays text', () => {
    const lines = agentDescriptionLines('- a bullet\n* another\n12. a number\n```js\n<!-- note -->\n~~~')
    expect(lines).toEqual(['• a bullet', '• another', '12) a number', '```` ```js ````', '` <!-- note --> `', '` ~~~ `'])
    for (const line of lines) expect(agentTaskContinues(line)).toBe(true)
    const content = withAgentTaskDescription('- [ ] Task', 0, '- a bullet\n```js') as string
    expect(agentTaskLines(content)).toHaveLength(1)
    expect(agentTaskLines(content)[0].more).toHaveLength(2)
  })

  it('a kanban card has none to write (a card is one line)', () => {
    const board = md('<!-- kanban -->', '- Todo', '  - [ ] Card', '<!-- /kanban -->')
    expect(withAgentTaskDescription(board, 2, 'brief')).toBeNull()
  })
})

describe('a new task', () => {
  it('the first line is the title, the rest its brief; queued, at the end of the section', () => {
    const content = md('- [ ] First', '  - [ ] its child', '- [ ] Second', '', 'A closing paragraph')
    const added = agentAddTask(content, '\n  New task  \nwhat to do\n\n- step one', 'zz999')
    expect(added).toEqual({
      content: md('- [ ] First', '  - [ ] its child', '- [ ] Second', '- [ ] New task 🤖zz999:queued', 'what to do', '• step one', '', 'A closing paragraph'),
      index: 3,
    })
  })

  it('above the ticked tasks the last list ends with, as the editor keeps them', () => {
    const content = md('- [ ] First', '  - [x] its child', '- [x] Second', '  - [ ] under it', '- [X] Third', '', 'After')
    expect(agentAddTask(content, 'New', 'zz999')).toEqual({
      content: md('- [ ] First', '  - [x] its child', '- [ ] New 🤖zz999:queued', '- [x] Second', '  - [ ] under it', '- [X] Third', '', 'After'),
      index: 2,
    })
  })

  it('a ticked task between unticked ones does not count: only the run at the end', () => {
    const content = md('- [x] A', '- [ ] B', '- [x] C')
    expect(agentAddTask(content, 'New', 'zz999')?.content).toBe(md('- [x] A', '- [ ] B', '- [ ] New 🤖zz999:queued', '- [x] C'))
  })

  it('a list of only ticked tasks takes it first', () => {
    expect(agentAddTask(md('Intro', '- [x] A', '- [x] B'), 'New', 'zz999')?.content).toBe(md('Intro', '- [ ] New 🤖zz999:queued', '- [x] A', '- [x] B'))
  })

  it('after a text that is not a task: a blank line first (a list of its own)', () => {
    expect(agentAddTask('Some notes\n', 'Do it', 'zz999')).toEqual({ content: 'Some notes\n\n- [ ] Do it 🤖zz999:queued\n', index: 2 })
  })

  it('an empty section takes it as its only line', () => {
    expect(agentAddTask('', 'Do it', 'zz999')).toEqual({ content: '- [ ] Do it 🤖zz999:queued', index: 0 })
  })

  it('not into a kanban board: after it', () => {
    const board = md('<!-- kanban -->', '- Todo', '  - [ ] Card', '<!-- /kanban -->')
    expect(agentAddTask(board, 'Do it', 'zz999')?.content).toBe(md(board, '', '- [ ] Do it 🤖zz999:queued'))
  })

  it('no title, no task', () => {
    expect(agentAddTask('- [ ] a', ' \n ', 'zz999')).toBeNull()
  })

  it('CRLF sections get CRLF lines', () => {
    expect(agentAddTask('- [ ] a\r\n', 'B\nbrief', 'zz999')?.content).toBe('- [ ] a\r\n- [ ] B 🤖zz999:queued\r\nbrief\r\n')
  })
})

describe('moving a task within its section', () => {
  const content = md('- [ ] A', 'brief of A', '  - [ ] A child', '- [ ] B', '- [ ] C 🤖ccc11:queued')

  it('before another task, with its brief and subtasks', () => {
    expect(agentMoveTaskWithin(content, 0, { before: 4 })).toEqual({
      content: md('- [ ] B', '- [ ] A', 'brief of A', '  - [ ] A child', '- [ ] C 🤖ccc11:queued'),
      index: 1,
    })
  })

  it('after another task (after what hangs under it)', () => {
    expect(agentMoveTaskWithin(content, 4, { after: 0 })).toEqual({
      content: md('- [ ] A', 'brief of A', '  - [ ] A child', '- [ ] C 🤖ccc11:queued', '- [ ] B'),
      index: 3,
    })
  })

  it('to the end of the section', () => {
    expect(agentMoveTaskWithin(content, 3, 'end')?.content).toBe(md('- [ ] A', 'brief of A', '  - [ ] A child', '- [ ] C 🤖ccc11:queued', '- [ ] B'))
  })

  it('nothing when it would not change, or into itself', () => {
    expect(agentMoveTaskWithin(content, 3, { before: 4 })).toBeNull()
    expect(agentMoveTaskWithin(content, 4, 'end')).toBeNull()
    expect(agentMoveTaskWithin(content, 0, { before: 2 })).toBeNull()
  })

  it('a nested task with its own agent moved before a top-level one takes its indentation', () => {
    const nested = md('- [ ] Parent', '  - [ ] Nested 🤖nnn11:queued', '    - [ ] its child', '- [ ] Other')
    expect(agentMoveTaskWithin(nested, 1, { before: 0 })?.content).toBe(md('- [ ] Nested 🤖nnn11:queued', '  - [ ] its child', '- [ ] Parent', '- [ ] Other'))
  })

  it('never into a kanban board', () => {
    const board = md('- [ ] Loose', '<!-- kanban -->', '- Todo', '  - [ ] Card', '<!-- /kanban -->')
    expect(agentMoveTaskWithin(board, 0, { before: 3 })).toBeNull()
  })

  it('never a kanban card out of its board (it moves in its board)', () => {
    const board = md('- [ ] Loose', '<!-- kanban -->', '- Todo', '  - [ ] Card', '  - [ ] Other card', '<!-- /kanban -->')
    expect(agentMoveTaskWithin(board, 3, { before: 0 })).toBeNull()
    expect(agentMoveTaskWithin(board, 3, 'end')).toBeNull()
  })
})

describe('moving a task into another section', () => {
  it('cut with what hangs under it, inserted before a task there', () => {
    const cut = agentCutTask(md('- [ ] Keep', '- [ ] Go 🤖ggg11:queued', 'its brief', '  - [ ] its child'), 1)
    expect(cut).toEqual({ content: '- [ ] Keep', lines: ['- [ ] Go 🤖ggg11:queued', 'its brief', '  - [ ] its child'], indent: '' })
    expect(agentInsertTask(md('- [ ] X', '- [ ] Y'), cut!, { before: 1 })).toEqual({
      content: md('- [ ] X', '- [ ] Go 🤖ggg11:queued', 'its brief', '  - [ ] its child', '- [ ] Y'),
      index: 1,
    })
  })

  it('to the end of an empty section, or of one with only text', () => {
    const cut = agentCutTask('- [ ] Go', 0)!
    expect(cut.content).toBe('')
    expect(agentInsertTask('', cut, 'end')).toEqual({ content: '- [ ] Go', index: 0 })
    expect(agentInsertTask('Notes', cut, 'end')).toEqual({ content: md('Notes', '', '- [ ] Go'), index: 2 })
  })

  it('a kanban card is not cut out of its board', () => {
    expect(agentCutTask(md('<!-- kanban -->', '- Todo', '  - [ ] Card', '<!-- /kanban -->'), 2)).toBeNull()
  })

  it('a target that is not a task takes nothing', () => {
    expect(agentInsertTask('Text\n- [ ] Y', agentCutTask('- [ ] Go', 0)!, { before: 0 })).toBeNull()
  })
})

describe('"move checked items to the bottom" (a box ticked / unticked from the view)', () => {
  it('a checked task goes after its last sibling, with its brief and subtasks', () => {
    const content = md('- [x] A 🤖aaa11:done', 'brief of A', '  - [x] A child', '- [ ] B', '- [x] C', '', 'after the list')
    expect(agentSortCheckedTask(content, 0)).toEqual({
      content: md('- [ ] B', '- [x] C', '- [x] A 🤖aaa11:done', 'brief of A', '  - [x] A child', '', 'after the list'),
      index: 2,
    })
  })

  it('a checked subtask goes to the end of its own sub-list, not of the parent list', () => {
    const content = md('- [ ] Parent', '  - [x] one 🤖one11:done', '  - [ ] two', '- [ ] Other')
    expect(agentSortCheckedTask(content, 1)).toEqual({
      content: md('- [ ] Parent', '  - [ ] two', '  - [x] one 🤖one11:done', '- [ ] Other'),
      index: 2,
    })
  })

  it('the list ends at a blank line or a line of another kind', () => {
    const content = md('- [x] A', '- [ ] B', '', '- [ ] C')
    expect(agentSortCheckedTask(content, 0)?.content).toBe(md('- [ ] B', '- [x] A', '', '- [ ] C'))
    const mixed = md('- [x] A', '- [ ] B', '- a bullet', '- [ ] C')
    expect(agentSortCheckedTask(mixed, 0)?.content).toBe(md('- [ ] B', '- [x] A', '- a bullet', '- [ ] C'))
  })

  it('an unchecked task goes right before the first checked sibling', () => {
    const content = md('- [ ] A', '- [x] B', '- [ ] C 🤖ccc11:review', '- [x] D')
    expect(agentSortCheckedTask(content, 2)).toEqual({
      content: md('- [ ] A', '- [ ] C 🤖ccc11:review', '- [x] B', '- [x] D'),
      index: 1,
    })
  })

  it('nothing when it is already in place, alone, or a kanban card', () => {
    expect(agentSortCheckedTask(md('- [ ] A', '- [x] B'), 1)).toBeNull()
    expect(agentSortCheckedTask(md('- [x] A'), 0)).toBeNull()
    expect(agentSortCheckedTask(md('- [ ] A', '- [ ] B', '- [ ] C'), 1)).toBeNull()
    expect(agentSortCheckedTask(md('- [ ] A', '- [ ] B', '- [x] C'), 1)).toBeNull()
    const board = md('<!-- kanban -->', '- Todo', '  - [x] Card', '  - [ ] Other card', '<!-- /kanban -->')
    expect(agentSortCheckedTask(board, 2)).toBeNull()
  })

  it('one walk down the section: a long list before the task does not slow it down', () => {
    const before = Array.from({ length: 2000 }, (_, i) => `- [x] t${i}`)
    const content = md(...before, '', '- [x] me', '- [ ] other')
    const started = performance.now()
    expect(agentSortCheckedTask(content, 2001)?.content).toBe(md(...before, '', '- [ ] other', '- [x] me'))
    expect(performance.now() - started).toBeLessThan(500)
  })

  it('keeps CRLF line endings', () => {
    const content = '- [x] A\r\n- [ ] B\r\n'
    expect(agentSortCheckedTask(content, 0)?.content).toBe('- [ ] B\r\n- [x] A\r\n')
  })
})

describe('the box state, and sorting only when the box changed', () => {
  it('reads the box of a task, a BOM on the first line aside; null when it is not a task', () => {
    const bom = '﻿- [x] A\n- [ ] B'
    expect(agentTaskCheckedAt(bom, 0)).toBe(true)
    expect(agentTaskCheckedAt(bom, 1)).toBe(false)
    expect(agentTaskCheckedAt('- [X] A', 0)).toBe(true)
    expect(agentTaskCheckedAt('text', 0)).toBeNull()
  })

  it('a task whose box gets ticked moves; one already ticked stays (a BOM does not make it look changed)', () => {
    const was = md('- [ ] A', '- [ ] B')
    const now = md('- [x] A', '- [ ] B')
    expect(agentSortOnCheck(was, now, 0, true)?.content).toBe(md('- [ ] B', '- [x] A'))
    expect(agentSortOnCheck(now, now, 0, true)).toBeNull()
    const bom = '﻿- [x] A\n- [ ] B'
    expect(agentSortOnCheck(bom, bom, 0, true)).toBeNull()
  })

  it('a task whose box gets unticked goes back above the checked ones', () => {
    const was = md('- [x] A', '- [x] B', '- [x] C')
    const now = md('- [x] A', '- [x] B', '- [ ] C')
    expect(agentSortOnCheck(was, now, 2, false)?.content).toBe(md('- [ ] C', '- [x] A', '- [x] B'))
  })
})
