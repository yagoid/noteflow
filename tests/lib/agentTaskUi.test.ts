// Agent tasks — the decisions of the interface (src/lib/agentTaskUi.ts): what
// the chip does on click, which actions the report menu offers per state, the
// facts it lists, and what the discard-by-age may really remove.
import { describe, it, expect } from 'vitest'
import {
  agentAcceptedNowOn,
  agentBoxGlyph,
  agentBoxOpensReport,
  agentBoxTint,
  agentCanSend,
  agentChangedFiles,
  agentCheckEffect,
  agentChipAction,
  agentDismissNeedsConfirm,
  agentFacts,
  agentFactsEmpty,
  agentFootLayout,
  agentIsLive,
  agentLineStates,
  agentMaintenanceDue,
  agentPercent,
  agentPrimaryAction,
  agentProgressLog,
  agentProgressLogText,
  AGENT_PROGRESS_LOG_TEXT_MAX,
  agentReportActions,
  agentShortPaths,
  agentStateTone,
  agentThread,
  agentUsage,
  confirmedAgentDiscards,
  foldAgentThread,
  formatAgentDuration,
  formatAgentTokens,
  formatAgentUsd,
  hasLiveAgentBlocks,
  noteHasAgentMarkers,
  resolveAgentDisplayState,
  withoutAgentMarkers,
} from '../../src/lib/agentTaskUi'
import { AGENT_TASK_STATES } from '../../src/lib/agentTasks'

const ROBOT = '\u{1F916}'
const NOW = Date.parse('2026-11-20T12:00:00.000Z')
const MIN = 60_000
const ALL_STATES = [...AGENT_TASK_STATES, 'no-signal', 'paused-by-app']

describe('agentStateTone', () => {
  it('is the state itself when known, no-signal for the derived one, unknown otherwise', () => {
    for (const state of AGENT_TASK_STATES) expect(agentStateTone(state)).toBe(state)
    expect(agentStateTone('no-signal')).toBe('no-signal')
    expect(agentStateTone('accepted')).toBe('accepted')
    expect(agentStateTone('paused-by-app')).toBe('unknown')
    expect(agentStateTone('')).toBe('unknown')
  })
})

describe('agentChipAction', () => {
  it('no marker hands the task over; queued takes it back; anything else opens the report', () => {
    expect(agentChipAction(null, null)).toBe('queue')
    expect(agentChipAction(undefined, undefined)).toBe('queue')
    expect(agentChipAction('aaaa1', null)).toBe('queue') // half a marker is no marker
    expect(agentChipAction('aaaa1', 'queued')).toBe('unqueue')
    for (const state of ['accepted', 'running', 'waiting', 'review', 'done', 'failed', 'interrupted', 'paused-by-app']) {
      expect(agentChipAction('aaaa1', state)).toBe('report')
    }
  })
})

describe('an accepted task (an agent has it and has not started it)', () => {
  const editable = { checked: false, editable: true }

  it('is not sent again; ticking its parent takes it out of the queue, as a queued one', () => {
    expect(agentCanSend('accepted', false)).toBe(false)
    expect(agentCheckEffect('accepted')).toBe('unqueue')
    expect(agentBoxGlyph('accepted', false)).toBeNull() // its chip stays beside the box
    expect(agentBoxTint('accepted', false)).toBe('accepted')
  })

  it('its report: the conversation when it is here, back to the queue, discard, copy id — no "Mark as done", no Run', () => {
    expect(agentReportActions('accepted', editable)).toEqual(['requeue', 'dismiss', 'copyId'])
    const withSession = agentReportActions('accepted', { ...editable, session: true })
    expect(withSession).toEqual(['requeue', 'openSession', 'dismiss', 'copyId'])
    expect(agentFootLayout('accepted', withSession)).toMatchObject({ main: 'openSession', secondary: 'requeue', icons: [] })
    expect(agentFootLayout('accepted', agentReportActions('accepted', editable)).main).toBe('requeue')
    expect(agentReportActions('accepted', { checked: false, editable: false, session: true })).toEqual(['openSession', 'copyId'])
    expect(agentDismissNeedsConfirm('accepted')).toBe(true) // an agent may be about to start it
  })

  it('the state shown comes from the acceptance, only for a queued line', () => {
    const known = { hasBlock: true, lastSignal: null, settled: true, staleMinutes: 90, nowMs: NOW, accepted: true }
    expect(resolveAgentDisplayState('queued', known)).toBe('accepted')
    expect(resolveAgentDisplayState('queued', { ...known, accepted: false })).toBe('queued')
    expect(resolveAgentDisplayState('review', known)).toBe('review')
  })

  it('agentAcceptedNowOn: the text of the task its agent is on, when one of the group runs with a signal', () => {
    const at = (min: number) => new Date(NOW - min * MIN).toISOString()
    const metas: Record<string, Record<string, string>> = {
      aaaa1: { state: 'done', title: 'One', lastSignal: at(1) },
      bbbb2: { state: 'running', title: 'Two', lastSignal: at(2) },
      cccc3: { state: 'queued', title: 'Three' },
    }
    const nowOn = (own: string, ids: string[]) => agentAcceptedNowOn(ids, own, (id) => metas[id], 90, NOW)
    expect(nowOn('cccc3', ['aaaa1', 'bbbb2', 'cccc3'])).toBe('Two')
    expect(nowOn('cccc3', ['aaaa1', 'cccc3', 'zzzz9'])).toBeNull()
    metas.bbbb2.lastSignal = at(200)
    expect(nowOn('cccc3', ['bbbb2', 'cccc3'])).toBeNull()
  })
})

describe('agentReportActions', () => {
  const editable = { checked: false, editable: true }

  it('offers "back to the queue" only where the agent is through or lost', () => {
    const ticked = { checked: true, editable: true }
    const requeue = ALL_STATES.filter((s) => agentReportActions(s, ticked).includes('requeue'))
    expect(requeue.sort()).toEqual(['failed', 'interrupted', 'no-signal', 'review'])
  })

  it('a done task whose box was unticked by hand is open again: it can go back to the queue', () => {
    expect(agentReportActions('done', { checked: false, editable: true })).toEqual(['markDone', 'requeue', 'copyPrompt', 'run', 'dismiss', 'copyId'])
    // Ticked, its box opens the report instead of toggling: the report unticks it.
    expect(agentReportActions('done', { checked: true, editable: true })).toEqual(['reopen', 'dismiss', 'copyId'])
    // Unticking does not make any other state requeue-able.
    for (const state of ['running', 'waiting', 'queued', 'paused-by-app']) {
      expect(agentReportActions(state, { checked: false, editable: true })).not.toContain('requeue')
    }
  })

  it('offers "mark as done" until the task is done and ticked', () => {
    for (const state of ALL_STATES) {
      if (state !== 'done') expect(agentReportActions(state, { checked: true, editable: true })).toContain('markDone')
    }
    expect(agentReportActions('done', { checked: false, editable: true })).toContain('markDone')
    expect(agentReportActions('done', { checked: true, editable: true })).not.toContain('markDone')
  })

  it('always offers discard and copy id, in that order, last', () => {
    for (const state of ALL_STATES) {
      expect(agentReportActions(state, editable).slice(-2)).toEqual(['dismiss', 'copyId'])
    }
    expect(agentReportActions('review', editable)).toEqual(['markDone', 'requeue', 'dismiss', 'copyId'])
    expect(agentReportActions('running', editable)).toEqual(['markDone', 'dismiss', 'copyId'])
  })

  it('offers "copy prompt" exactly where the task can be sent to an agent', () => {
    const offered = ALL_STATES.filter((s) => agentReportActions(s, editable).includes('copyPrompt'))
    expect(offered.sort()).toEqual(['done', 'failed', 'interrupted', 'no-signal', 'queued'])
    // To review: read it, then mark it done or put it back in the queue — neither copy prompt nor run.
    expect(agentReportActions('review', editable)).not.toContain('copyPrompt')
    expect(agentReportActions('review', editable)).not.toContain('run')
    // Never for a task whose box is checked, whatever its state.
    for (const state of ALL_STATES) {
      expect(agentReportActions(state, { checked: true, editable: true })).not.toContain('copyPrompt')
    }
  })

  it('a read-only note only gets what changes nothing', () => {
    for (const state of ALL_STATES) {
      expect(agentReportActions(state, { checked: false, editable: false })).toEqual(['copyId'])
    }
  })

  it('stresses the action the state is waiting for', () => {
    const primary = (state: string) => agentPrimaryAction(state, agentReportActions(state, editable))
    expect(primary('review')).toBe('markDone')
    expect(primary('failed')).toBe('requeue')
    expect(primary('interrupted')).toBe('requeue')
    expect(primary('no-signal')).toBe('requeue')
    expect(primary('running')).toBeNull()
    expect(primary('waiting')).toBeNull()
    expect(primary('done')).toBeNull()
    expect(agentPrimaryAction('review', ['copyId'])).toBeNull() // read-only: nothing to stress
  })
})

describe('agentCheckEffect (ticking the box of an agent task)', () => {
  it('queued leaves the queue; to review / failed / interrupted / no signal close as done; running / waiting tick nothing', () => {
    expect(agentCheckEffect('queued')).toBe('unqueue')
    for (const state of ['review', 'failed', 'interrupted', 'no-signal']) expect(agentCheckEffect(state)).toBe('done')
    for (const state of ['running', 'waiting']) expect(agentCheckEffect(state)).toBe('blocked')
  })

  it('no marker, done, or a state this version does not know: just ticked, the marker as it is', () => {
    for (const state of [null, undefined, '', 'done', 'paused-by-v9']) expect(agentCheckEffect(state)).toBe('keep')
  })

  it('every state this version knows has a rule', () => {
    for (const state of AGENT_TASK_STATES) expect(['unqueue', 'done', 'blocked', 'keep']).toContain(agentCheckEffect(state))
  })
})

describe('agentBoxGlyph (the states drawn in the task’s own box)', () => {
  it('running while unticked, done while ticked — nothing else', () => {
    expect(agentBoxGlyph('running', false)).toBe('running')
    expect(agentBoxGlyph('done', true)).toBe('done')
    expect(agentBoxGlyph('running', true)).toBeNull() // odd: the plain box and the text chip
    expect(agentBoxGlyph('done', false)).toBeNull() // reopened by hand
    for (const tone of ['queued', 'waiting', 'review', 'failed', 'interrupted', 'no-signal', 'unknown'] as const) {
      expect(agentBoxGlyph(tone, false)).toBeNull()
      expect(agentBoxGlyph(tone, true)).toBeNull()
    }
    expect(agentBoxGlyph(null, false)).toBeNull()
  })

  it('agentBoxTint: the plain box takes the colour of the states that ask for a look, unticked only', () => {
    for (const tone of ['waiting', 'review', 'failed', 'interrupted', 'no-signal'] as const) {
      expect(agentBoxTint(tone, false)).toBe(tone)
      expect(agentBoxTint(tone, true)).toBeNull()
    }
    for (const tone of ['queued', 'running', 'done', 'unknown'] as const) {
      expect(agentBoxTint(tone, false)).toBeNull()
      expect(agentBoxTint(tone, true)).toBeNull()
    }
    expect(agentBoxTint(null, false)).toBeNull()
  })

  it('agentBoxOpensReport: the unticked box of a task an agent is on, or a tinted one, opens the report', () => {
    for (const s of ['accepted', 'running', 'waiting', 'review', 'failed', 'interrupted', 'no-signal']) {
      expect(agentBoxOpensReport(s, false)).toBe(true)
      expect(agentBoxOpensReport(s, true)).toBe(false)
    }
    for (const s of ['queued', 'done', 'from-a-newer-client']) {
      expect(agentBoxOpensReport(s, false)).toBe(false)
    }
    expect(agentBoxOpensReport(null, false)).toBe(false)
    // Closing it stays in the report: "Mark as done" is offered in every tinted state.
    for (const s of ['waiting', 'review', 'failed', 'interrupted', 'no-signal']) {
      expect(agentReportActions(s, { checked: false, editable: true })).toContain('markDone')
    }
  })

  it('only a ticked done task offers "reopen"', () => {
    const offered = ALL_STATES.flatMap((s) => [false, true].map((checked) => [s, checked] as const))
      .filter(([s, checked]) => agentReportActions(s, { checked, editable: true }).includes('reopen'))
    expect(offered).toEqual([['done', true]])
  })
})

describe('agentFootLayout (the report’s foot)', () => {
  const layout = (state: string, checked = false, drop: string[] = []) =>
    agentFootLayout(state, agentReportActions(state, { checked, editable: true }).filter((a) => !drop.includes(a)))

  it('copy id and discard are the quiet icons on the left', () => {
    expect(layout('review').quiet).toEqual(['copyId', 'dismiss'])
  })

  it('the action the state waits for is the main button; the next one that matters is the secondary; the rest fold into icons', () => {
    expect(layout('review')).toMatchObject({ main: 'markDone', secondary: 'requeue', icons: [] })
    expect(layout('failed')).toMatchObject({ main: 'requeue', secondary: 'run', icons: ['markDone', 'copyPrompt'] })
    expect(layout('failed', false, ['run'])).toMatchObject({ main: 'requeue', secondary: 'copyPrompt', icons: ['markDone'] })
  })

  it('with nothing to wait for, "Run" is the main button when offered', () => {
    expect(layout('done')).toMatchObject({ main: 'run', secondary: 'requeue', icons: ['markDone', 'copyPrompt'] })
    expect(layout('running')).toMatchObject({ main: null, secondary: 'markDone', icons: [] })
    expect(layout('done', true)).toMatchObject({ main: null, secondary: 'reopen', icons: [] })
  })

  it('read-only: only the id', () => {
    expect(agentFootLayout('review', ['copyId'])).toEqual({ quiet: ['copyId'], main: null, secondary: null, icons: [] })
  })
})

describe('"Open in Claude" (the agent’s Claude Desktop session, on this machine)', () => {
  const actions = (state: string, checked = false, editable = true, session = true) => agentReportActions(state, { checked, editable, session })
  const layout = (state: string, checked = false, session = true) => agentFootLayout(state, actions(state, checked, true, session))

  it('is offered in every state but queued — only when the caller has a session here', () => {
    const offered = ALL_STATES.filter((s) => actions(s).includes('openSession'))
    expect(offered.sort()).toEqual(ALL_STATES.filter((s) => s !== 'queued').sort())
    expect(actions('done', true)).toContain('openSession') // done and ticked: to read the conversation again
    for (const state of ALL_STATES) {
      expect(agentReportActions(state, { checked: false, editable: true })).not.toContain('openSession')
      expect(actions(state, false, true, false)).not.toContain('openSession')
    }
    // Before discard and copy id, which stay last.
    expect(actions('review')).toEqual(['markDone', 'requeue', 'openSession', 'dismiss', 'copyId'])
  })

  it('read-only too: it changes nothing in the note', () => {
    expect(actions('waiting', false, false)).toEqual(['openSession', 'copyId'])
    expect(actions('queued', false, false)).toEqual(['copyId'])
    expect(agentFootLayout('waiting', actions('waiting', false, false))).toEqual({ quiet: ['copyId'], main: 'openSession', secondary: null, icons: [] })
  })

  it('is the main button while an agent has the task: running, waiting (its question is answered there), no signal', () => {
    expect(layout('running')).toMatchObject({ main: 'openSession', secondary: 'markDone', icons: [] })
    expect(layout('waiting')).toMatchObject({ main: 'openSession', secondary: 'markDone', icons: [] })
    expect(layout('no-signal')).toMatchObject({ main: 'openSession', secondary: 'requeue', icons: ['markDone', 'copyPrompt', 'run'] })
    expect(agentPrimaryAction('running', actions('running'))).toBe('openSession')
    // Without a session here: as before.
    expect(layout('no-signal', false, false)).toMatchObject({ main: 'requeue', secondary: 'run' })
    expect(layout('running', false, false)).toMatchObject({ main: null, secondary: 'markDone' })
  })

  it('is the secondary button once the agent is through: what to read before deciding', () => {
    expect(layout('review')).toMatchObject({ main: 'markDone', secondary: 'openSession', icons: ['requeue'] })
    expect(layout('failed')).toMatchObject({ main: 'requeue', secondary: 'openSession', icons: ['markDone', 'copyPrompt', 'run'] })
    expect(layout('interrupted')).toMatchObject({ main: 'requeue', secondary: 'openSession' })
    expect(layout('done')).toMatchObject({ main: 'run', secondary: 'openSession', icons: ['markDone', 'requeue', 'copyPrompt'] })
    expect(layout('done', true)).toMatchObject({ main: null, secondary: 'openSession', icons: ['reopen'] })
  })
})

describe('agentThread (the report’s timeline)', () => {
  const started = '2026-11-20T10:00:00.000Z'
  const finished = '2026-11-20T11:30:00.000Z'
  const thread = (meta: Record<string, string>, state: string) => agentThread(meta, state, agentFacts(meta, state, NOW))
  const kinds = (t: ReturnType<typeof thread>) => t.events.map((e) => `${e.kind}${e.now ? '*' : ''}`)

  it('running: started, then what it is doing now', () => {
    const t = thread({ startedAt: started, progress: ' Writing the tests ', gitBranch: 'fix/x' }, 'running')
    expect(kinds(t)).toEqual(['started', 'progress*'])
    expect(t.events[0].at).toBe(Date.parse(started))
    expect(t.events[1]).toMatchObject({ at: null, text: 'Writing the tests' }) // no hour is made up
    expect(t.leftover.branch).toBeNull() // shown with the start
  })

  it('running with nothing to say yet: the start is now', () => {
    expect(kinds(thread({ startedAt: started }, 'running'))).toEqual(['started*'])
  })

  it('waiting: the question is now, even when it did not reach the report', () => {
    expect(kinds(thread({ startedAt: started, question: 'Which branch?' }, 'waiting'))).toEqual(['started', 'question*'])
    expect(thread({}, 'waiting').events).toEqual([{ kind: 'question', at: null, text: null, now: true }])
  })

  it('failed: why, at the time it finished', () => {
    const t = thread({ startedAt: started, finishedAt: finished, failReason: 'Tests red' }, 'failed')
    expect(kinds(t)).toEqual(['started', 'failed*'])
    expect(t.events[1]).toMatchObject({ at: Date.parse(finished), text: 'Tests red' })
  })

  it('done / review: finished carries the commits and files; without a start the branch goes to the strip', () => {
    const t = thread({ finishedAt: finished, gitBranch: 'fix/x', gitCommits: '2', gitFilesChanged: '5' }, 'review')
    expect(kinds(t)).toEqual(['finished*'])
    expect(t.leftover).toEqual({ branch: 'fix/x', commits: null, filesChanged: null })
  })

  it('a done task without a finish time: the start is not "now", and the counts go to the strip', () => {
    const t = thread({ startedAt: started, gitCommits: '1' }, 'done')
    expect(kinds(t)).toEqual(['started'])
    expect(t.leftover.commits).toBe(1)
  })

  it('no signal and interrupted say so; progress is only news while the agent is live', () => {
    expect(kinds(thread({ startedAt: started, progress: 'old' }, 'no-signal'))).toEqual(['started', 'noSignal*'])
    expect(kinds(thread({ progress: 'old' }, 'interrupted'))).toEqual(['interrupted*'])
    expect(thread({}, 'paused-by-app').events).toEqual([])
  })

  // The history of the attempt (`progressLog`, CLI 2.32.0): every report at its time.
  const at1 = '2026-11-20T10:05:00.000Z'
  const at2 = '2026-11-20T10:20:00.000Z'
  const at3 = '2026-11-20T10:40:00.000Z'
  const log = `${at1} 10 Reading the code; ${at2} - Keep the old cookie%3B 100%25 sure; ${at3} 60 Writing the tests`

  it('running: the whole history at its times, the latest report is now; the current line is not repeated', () => {
    const t = thread({ startedAt: started, progress: 'Writing the tests', lastSignal: at3, progressLog: log }, 'running')
    expect(kinds(t)).toEqual(['started', 'progress', 'progress', 'progress*'])
    expect(t.events.slice(1).map((e) => [e.at, e.text])).toEqual([
      [Date.parse(at1), 'Reading the code'],
      [Date.parse(at2), 'Keep the old cookie; 100% sure'],
      [Date.parse(at3), 'Writing the tests'],
    ])
  })

  it('a report with --percent alone is no event; the line it kept is not repeated', () => {
    const later = '2026-11-20T10:50:00.000Z'
    const t = thread({ startedAt: started, progress: 'Writing the tests', lastSignal: later, progressLog: `${log}; ${later} 80` }, 'running')
    expect(kinds(t)).toEqual(['started', 'progress', 'progress', 'progress*'])
  })

  it('waiting: the history, then the question at the time of the ask (askedAt — not lastSignal, which a run\'s heartbeat moves on)', () => {
    const asked = '2026-11-20T10:45:00.000Z'
    const beat = '2026-11-20T10:55:00.000Z'
    const t = thread({ startedAt: started, progress: 'Writing the tests', question: 'Which branch?', askedAt: asked, lastSignal: beat, progressLog: log }, 'waiting')
    expect(kinds(t)).toEqual(['started', 'progress', 'progress', 'progress', 'question*'])
    expect(t.events[4]).toMatchObject({ at: Date.parse(asked), text: 'Which branch?' })
    // No askedAt (a CLI before 2.32.0), or one from before the start (an earlier attempt's): no time.
    expect(thread({ startedAt: started, question: 'Q?', lastSignal: beat }, 'waiting').events[1]).toMatchObject({ kind: 'question', at: null })
    expect(thread({ startedAt: started, question: 'Q?', askedAt: '2026-11-20T09:00:00.000Z' }, 'waiting').events[1]).toMatchObject({ kind: 'question', at: null })
  })

  it('a heartbeat after a report cut in the log: the line is not repeated without a time', () => {
    const long = `Writing ${'the tests '.repeat(40)}`.trim()
    const cut = Array.from(long).slice(0, 279).join('').trimEnd() + '…'
    const beat = '2026-11-20T10:55:00.000Z'
    const t = thread({ startedAt: started, progress: long, lastSignal: beat, progressLog: `${at1} 10 Reading the code; ${at3} 60 ${cut}` }, 'running')
    expect(kinds(t)).toEqual(['started', 'progress', 'progress*'])
    expect(t.events[2]).toMatchObject({ at: Date.parse(at3), text: cut })
  })

  it('an earlier attempt\'s reports are no work in progress: queued shows none, and a report is "now" only while it runs', () => {
    const meta = { startedAt: started, progress: 'Writing the tests', lastSignal: at3, progressLog: log }
    // Put back in the queue (retry / requeue keep the block): nothing of the attempt but its start, nothing now.
    expect(kinds(thread(meta, 'queued'))).toEqual(['started'])
    expect(kinds(thread(meta, 'paused-by-app'))).toEqual(['started'])
    // To review without a finish time: the history, none of it now.
    expect(kinds(thread(meta, 'review'))).toEqual(['started', 'progress', 'progress', 'progress'])
    expect(kinds(thread(meta, 'running'))).toEqual(['started', 'progress', 'progress', 'progress*'])
  })

  it('a report of an older CLI after the log (newer signal): its line goes last, with no time', () => {
    const later = '2026-11-20T10:50:00.000Z'
    const t = thread({ startedAt: started, progress: 'Fixing the lint', lastSignal: later, progressLog: log }, 'running')
    expect(kinds(t)).toEqual(['started', 'progress', 'progress', 'progress', 'progress*'])
    expect(t.events[4]).toMatchObject({ at: null, text: 'Fixing the lint' })
  })

  it('finished: the history stays, before the end', () => {
    const t = thread({ startedAt: started, finishedAt: finished, progress: 'Writing the tests', progressLog: log }, 'review')
    expect(kinds(t)).toEqual(['started', 'progress', 'progress', 'progress', 'finished*'])
    expect(kinds(thread({ startedAt: started, finishedAt: finished, failReason: 'Red', progressLog: log }, 'failed')))
      .toEqual(['started', 'progress', 'progress', 'progress', 'failed*'])
  })

  it('entries from before the start are an earlier attempt\'s: left out', () => {
    const restarted = '2026-11-20T10:30:00.000Z'
    const t = thread({ startedAt: restarted, lastSignal: at3, progressLog: log }, 'running')
    expect(t.events.map((e) => e.text)).toEqual([null, 'Writing the tests'])
  })
})

describe('agentProgressLog (the block’s `progressLog`)', () => {
  it('reads each entry: time, percent or -, text decoded; skips what does not read', () => {
    expect(agentProgressLog({ progressLog: '2026-11-20T10:05:00.000Z 40 50%25 done%3B next; 2026-11-20T10:06:00Z - Plain; 2026-11-20T10:08:00.000Z 90' }))
      .toEqual([
        { at: '2026-11-20T10:05:00.000Z', percent: 40, text: '50% done; next' },
        { at: '2026-11-20T10:06:00Z', percent: null, text: 'Plain' },
        { at: '2026-11-20T10:08:00.000Z', percent: 90, text: '' },
      ])
    const bad = ['', 'junk', '2026-11-20 10:05 40 x', '2026-11-20T10:05:00.000Z 101 x', '2026-11-20T10:05:00.000Z x text', '2026-11-20T10:05:00.000Z ? Why?', '2026-13-45T10:05:00.000Z - x']
    for (const v of bad) expect(agentProgressLog({ progressLog: v }), v).toEqual([])
    expect(agentProgressLog({})).toEqual([])
    expect(agentProgressLog(null)).toEqual([])
  })

  it('the same reading as the CLI, and the CLI writes what it reads', async () => {
    const { createRequire } = await import('node:module')
    const cli = createRequire(import.meta.url)('../../cli/noteflow.js') as {
      parseAgentProgressLog: (v: unknown) => unknown
      appendAgentProgressLog: (meta: Record<string, string>, e: Record<string, unknown>) => Record<string, string>
      AGENT_PROGRESS_LOG_MAX: number
      AGENT_PROGRESS_LOG_TEXT_MAX: number
    }
    const values = [
      '2026-11-20T10:05:00.000Z 40 50%25 done%3B next; junk; 2026-11-20T10:07:00.000Z ? Why?',
      '2026-11-20T10:05:00.000Z 101 x; 2026-11-20T10:06:00Z - ok %2 raw',
      '', ';;', '2026-11-20T10:08:00.000Z 90',
    ]
    for (const v of values) expect(agentProgressLog({ progressLog: v }), v).toEqual(cli.parseAgentProgressLog(v))
    // Written by the CLI → read by the app as written: '%' and ';' survive, the separator never breaks an entry.
    const meta: Record<string, string> = { startedAt: '2026-11-20T10:00:00.000Z' }
    cli.appendAgentProgressLog(meta, { at: '2026-11-20T10:05:00.000Z', percent: 30, text: '30%; then\nthe rest' })
    cli.appendAgentProgressLog(meta, { at: '2026-11-20T10:06:00.000Z', text: 'A or B' })
    cli.appendAgentProgressLog(meta, { at: '2026-11-20T10:07:00.000Z', percent: 50 })
    expect(agentProgressLog(meta)).toEqual([
      { at: '2026-11-20T10:05:00.000Z', percent: 30, text: '30%; then the rest' },
      { at: '2026-11-20T10:06:00.000Z', percent: null, text: 'A or B' },
      { at: '2026-11-20T10:07:00.000Z', percent: 50, text: '' },
    ])
    // Capped: the last MAX entries, each text cut at TEXT_MAX characters.
    const long: Record<string, string> = { startedAt: '2026-11-20T10:00:00.000Z' }
    for (let i = 0; i < cli.AGENT_PROGRESS_LOG_MAX + 5; i++) {
      cli.appendAgentProgressLog(long, { at: new Date(Date.parse('2026-11-20T10:00:00.000Z') + i * 1000).toISOString(), text: `step ${i} ${'x'.repeat(400)}` })
    }
    const kept = agentProgressLog(long)
    expect(kept).toHaveLength(cli.AGENT_PROGRESS_LOG_MAX)
    expect(kept[0].text.startsWith('step 5 ')).toBe(true)
    expect(Array.from(kept[0].text)).toHaveLength(cli.AGENT_PROGRESS_LOG_TEXT_MAX)
    expect(kept[0].text.endsWith('…')).toBe(true)
    // An earlier attempt's entries go when one is added after a new start.
    const again: Record<string, string> = { startedAt: '2026-11-20T11:00:00.000Z', progressLog: '2026-11-20T10:05:00.000Z - old' }
    cli.appendAgentProgressLog(again, { at: '2026-11-20T11:01:00.000Z', text: 'new' })
    expect(again.progressLog).toBe('2026-11-20T11:01:00.000Z - new')
  })

  it('U+2028 / U+2029 in a report: one space, so the header line still reads; the app clips as the CLI does', async () => {
    const { createRequire } = await import('node:module')
    const cli = createRequire(import.meta.url)('../../cli/noteflow.js') as {
      appendAgentProgressLog: (meta: Record<string, string>, e: Record<string, unknown>) => Record<string, string>
      agentProgressLogText: (v: unknown) => string
      agentOneLine: (v: unknown) => string
      parseAgentDoc: (text: string) => { id: string; meta: Record<string, string>; body: string }[]
      serializeAgentDoc: (blocks: { id: string; meta: Record<string, string>; body: string }[]) => string
      AGENT_PROGRESS_LOG_TEXT_MAX: number
    }
    const LS = String.fromCharCode(0x2028)
    const PS = String.fromCharCode(0x2029)
    const meta: Record<string, string> = { startedAt: '2026-11-20T10:00:00.000Z', progress: cli.agentOneLine(`one${LS}two ${PS} three`) }
    expect(meta.progress).toBe('one two three')
    cli.appendAgentProgressLog(meta, { at: '2026-11-20T10:05:00.000Z', text: `first${LS}line` })
    cli.appendAgentProgressLog(meta, { at: '2026-11-20T10:06:00.000Z', text: `second${PS}line` })
    // Through agent.md and back: the key is still there, with both entries.
    const [back] = cli.parseAgentDoc(cli.serializeAgentDoc([{ id: 'k3f9a', meta: { title: 'T', ...meta }, body: '' }]))
    expect(back.meta.progress).toBe('one two three')
    expect(agentProgressLog(back.meta).map((e) => e.text)).toEqual(['first line', 'second line'])
    // The clip of the app = the CLI's.
    expect(AGENT_PROGRESS_LOG_TEXT_MAX).toBe(cli.AGENT_PROGRESS_LOG_TEXT_MAX)
    for (const v of ['short', `a${LS}b`, ` x \n y `, 'é'.repeat(300), `${'word '.repeat(70)}`, '🙂'.repeat(290)]) {
      expect(agentProgressLogText(v), v.slice(0, 20)).toBe(cli.agentProgressLogText(v))
    }
  })
})

describe('foldAgentThread (a long timeline folds the earlier updates)', () => {
  const ev = (kind: 'started' | 'progress' | 'question' | 'finished', n: number) => ({ kind, at: n, text: kind === 'started' || kind === 'finished' ? null : `#${n}`, now: false })
  const events = [ev('started', 0), ...Array.from({ length: 12 }, (_, i) => ev(i === 3 ? 'question' : 'progress', i + 1)), ev('finished', 13)]

  it('up to the limit nothing folds', () => {
    const short = events.slice(0, 9).concat(ev('finished', 13)) // 8 updates
    expect(foldAgentThread(short, false)).toMatchObject({ foldable: false, before: short, hidden: 0, after: [] })
  })

  it('above it, the start, the fold, then the last five updates and the end; open, all of them after the fold', () => {
    const closed = foldAgentThread(events, false)
    expect(closed.foldable).toBe(true)
    expect(closed.before.map((e) => e.at)).toEqual([0])
    expect(closed.hidden).toBe(7)
    expect(closed.after.map((e) => e.at)).toEqual([8, 9, 10, 11, 12, 13])
    expect(closed.afterFrom).toBe(8)
    const open = foldAgentThread(events, true)
    expect(open).toMatchObject({ foldable: true, hidden: 0, afterFrom: 1 })
    expect(open.after).toHaveLength(13)
  })
})

describe('agentCanSend (one rule for the queue bar, the selection and the report menu)', () => {
  it('a task without a marker can be sent, unless its box is checked', () => {
    expect(agentCanSend(null, false)).toBe(true)
    expect(agentCanSend(undefined, false)).toBe(true)
    expect(agentCanSend(null, true)).toBe(false)
  })

  it('by state: queued, failed, interrupted, no signal and a reopened done — never to review, in progress nor unknown', () => {
    expect(ALL_STATES.filter((s) => agentCanSend(s, false)).sort()).toEqual(['done', 'failed', 'interrupted', 'no-signal', 'queued'])
    expect(ALL_STATES.filter((s) => agentCanSend(s, true))).toEqual([])
  })
})

describe('resolveAgentDisplayState', () => {
  const known = { hasBlock: true, lastSignal: new Date(NOW - MIN).toISOString(), settled: true, staleMinutes: 90, nowMs: NOW }

  it('a state that is not running / waiting shows as written, whatever the block says', () => {
    for (const state of ['queued', 'review', 'done', 'failed', 'interrupted', 'paused-by-app']) {
      expect(resolveAgentDisplayState(state, { ...known, hasBlock: false, lastSignal: null })).toBe(state)
    }
  })

  it('running / waiting with a recent signal stay; silent for too long they show as no signal', () => {
    expect(resolveAgentDisplayState('running', known)).toBe('running')
    expect(resolveAgentDisplayState('waiting', known)).toBe('waiting')
    const stale = { ...known, lastSignal: new Date(NOW - 91 * MIN).toISOString() }
    expect(resolveAgentDisplayState('running', stale)).toBe('no-signal')
    expect(resolveAgentDisplayState('waiting', { ...known, lastSignal: null })).toBe('no-signal')
  })

  it('without a block: as written until the reports have loaded, no signal after', () => {
    expect(resolveAgentDisplayState('running', { ...known, hasBlock: false, settled: false })).toBe('running')
    expect(resolveAgentDisplayState('running', { ...known, hasBlock: false, settled: true })).toBe('no-signal')
  })
})

describe('agentDismissNeedsConfirm', () => {
  it('asks while an agent may still be on the task, or the state is not one we know', () => {
    const asks = ALL_STATES.filter(agentDismissNeedsConfirm)
    expect(asks.sort()).toEqual(['no-signal', 'paused-by-app', 'running', 'waiting'])
  })

  it('agentIsLive is running / waiting only (no signal is not "at work")', () => {
    expect(ALL_STATES.filter(agentIsLive).sort()).toEqual(['running', 'waiting'])
  })
})

describe('agentFacts', () => {
  const meta = {
    machine: ' laptop ', agent: 'claude-code', startedAt: '2026-11-20T10:00:00.000Z', finishedAt: '2026-11-20T11:30:00.000Z',
    gitBranch: 'feat/x', gitCommits: '3', gitFilesChanged: '12',
  }

  it('reads the header of a finished run', () => {
    expect(agentFacts(meta, 'done', NOW)).toEqual({
      machine: 'laptop', agent: 'claude-code', model: null, effort: null,
      startedAt: Date.parse(meta.startedAt), finishedAt: Date.parse(meta.finishedAt),
      durationMs: 90 * MIN, branch: 'feat/x', commits: 3, filesChanged: 12,
    })
  })

  it('the model the run launched the agent with, when the block says it', () => {
    expect(agentFacts({ ...meta, model: ' opus ' }, 'done', NOW).model).toBe('opus')
    expect(agentFacts({ ...meta, model: '' }, 'done', NOW).model).toBeNull()
  })

  it('the effort it was launched with: one of the known levels, nothing else', () => {
    expect(agentFacts({ ...meta, effort: 'xhigh' }, 'done', NOW).effort).toBe('xhigh')
    expect(agentFacts({ ...meta, effort: ' max ' }, 'done', NOW).effort).toBe('max')
    for (const junk of ['', 'HIGH', 'extreme', 'high effort']) expect(agentFacts({ ...meta, effort: junk }, 'done', NOW).effort, junk).toBeNull()
  })

  it('counts up to now while the agent is live, and not at all once contact is lost', () => {
    const running = { startedAt: '2026-11-20T11:00:00.000Z' }
    expect(agentFacts(running, 'running', NOW).durationMs).toBe(60 * MIN)
    expect(agentFacts(running, 'waiting', NOW).durationMs).toBe(60 * MIN)
    expect(agentFacts(running, 'no-signal', NOW).durationMs).toBeNull()
    expect(agentFacts(running, 'interrupted', NOW).durationMs).toBeNull()
  })

  it('leaves out what is missing or malformed', () => {
    const facts = agentFacts({ startedAt: 'yesterday', gitCommits: 'three', gitFilesChanged: '', machine: '  ' }, 'done', NOW)
    expect(agentFactsEmpty(facts)).toBe(true)
    expect(agentFactsEmpty(agentFacts({}, 'queued', NOW))).toBe(true)
    expect(agentFactsEmpty(agentFacts({ gitCommits: '0' }, 'done', NOW))).toBe(false) // zero commits is a fact
    // A finish before the start (clocks of two machines): no negative duration.
    expect(agentFacts({ startedAt: meta.finishedAt, finishedAt: meta.startedAt }, 'done', NOW).durationMs).toBeNull()
  })
})

describe('agentPercent (the agent’s estimate, `task report --percent`)', () => {
  it('an integer 0…100, with or without % and spaces', () => {
    expect(agentPercent({ percent: '40' })).toBe(40)
    expect(agentPercent({ percent: '40%' })).toBe(40)
    expect(agentPercent({ percent: ' 40 % ' })).toBe(40)
    expect(agentPercent({ percent: '0' })).toBe(0)
    expect(agentPercent({ percent: '100' })).toBe(100)
    expect(agentPercent({ percent: '007' })).toBe(7)
  })

  it('anything else is no bar: missing, out of range, decimal, sign, junk', () => {
    expect(agentPercent({})).toBeNull()
    expect(agentPercent(undefined)).toBeNull()
    expect(agentPercent(null)).toBeNull()
    for (const bad of ['', ' ', '101', '1000', '-5', '+5', '40.5', '4,5', 'forty', '40%%', '% 40', '40 percent']) {
      expect(agentPercent({ percent: bad }), bad).toBeNull()
    }
  })

  it('the same rule as the CLI', async () => {
    const { createRequire } = await import('node:module')
    const cli = createRequire(import.meta.url)('../../cli/noteflow.js') as { parseAgentPercent: (v: unknown) => number | null }
    for (const v of ['40', '40%', ' 40 % ', '0', '100', '007', '', '101', '-5', '40.5', 'forty', '40%%']) {
      expect(agentPercent({ percent: v }), v).toBe(cli.parseAgentPercent(v))
    }
  })
})

describe('agentChangedFiles (the files a task changed, the block’s `gitFiles`)', () => {
  it('reads each file with its lines, and the totals once every file is listed', () => {
    expect(agentChangedFiles({ gitFiles: 'M 24 7 src/a.ts; A 38 0 tests/a.test.ts; A - - logo.png', gitFilesChanged: '3' })).toEqual({
      files: [
        { status: 'M', path: 'src/a.ts', added: 24, deleted: 7 },
        { status: 'A', path: 'tests/a.test.ts', added: 38, deleted: 0 },
        { status: 'A', path: 'logo.png', added: null, deleted: null },
      ],
      total: 3,
      added: 62,
      deleted: 7,
    })
    // More files changed than recorded: no totals, the count is the whole one.
    expect(agentChangedFiles({ gitFiles: 'M 1 1 a.ts', gitFilesChanged: '60' })).toMatchObject({ total: 60, added: null, deleted: null })
    // Without a count, the files listed.
    expect(agentChangedFiles({ gitFiles: 'M 1 1 a.ts; D 0 4 b.ts' })).toMatchObject({ total: 2, added: 1, deleted: 5 })
    expect(agentChangedFiles({ gitFiles: 'A 1 0 a%3B b%2520 c%20' })?.files[0].path).toBe('a; b%20 c ')
    for (const meta of [{}, { gitFiles: '' }, { gitFiles: 'garbage' }, null, undefined]) {
      expect(agentChangedFiles(meta as Record<string, string>)).toBeNull()
    }
  })

  it('the same rule as the CLI', async () => {
    const { createRequire } = await import('node:module')
    const cli = createRequire(import.meta.url)('../../cli/noteflow.js') as {
      parseAgentGitFiles: (v: unknown) => unknown
      serializeAgentGitFiles: (files: unknown[]) => string
    }
    for (const gitFiles of [
      'M 24 7 src/a.ts; A 38 0 tests/a.test.ts', 'A - - x.png', 'M 1 - half.ts', 'X 1 1 bad.ts', ' M  1 1 a.ts', 'M 1 1 a b.ts ;; D 0 3 %25%3B%7F%C3',
      'M 1234567890 1 big.ts', '', ';', 'M 1 1 ', 'D 0 0 dir/ü.md', 'M 1 1 %C2%A0a%E2%80%A8b%E3%80%80', 'A 1 0 %E2%80', 'A 1 0 %C3%B1%2', 'A 1 0 %ZZ%41',
    ]) expect(agentChangedFiles({ gitFiles })?.files ?? null, gitFiles).toEqual(cli.parseAgentGitFiles(gitFiles))
    const written = cli.serializeAgentGitFiles([{ status: 'M', path: ' a;%\tb ', added: 2, deleted: 1 }, { status: 'A', path: 'z.bin', added: null, deleted: null }])
    expect(agentChangedFiles({ gitFiles: written })?.files).toEqual([
      { status: 'M', path: ' a;%\tb ', added: 2, deleted: 1 },
      { status: 'A', path: 'z.bin', added: null, deleted: null },
    ])
  })
})

describe('agentShortPaths (the paths of the changed files, in a narrow column)', () => {
  it('keeps short paths, shortens deep ones to their first folder and name', () => {
    expect(agentShortPaths(['a.ts', 'tests/a.test.ts', 'src/components/Brain/agents-view.ts'])).toEqual([
      'a.ts', 'tests/a.test.ts', 'src/…/agents-view.ts',
    ])
  })

  it('paths that would read the same keep their parent, then the whole path', () => {
    expect(agentShortPaths(['src/a/x/index.ts', 'src/b/y/index.ts', 'src/c/z/view.ts'])).toEqual([
      'src/…/x/index.ts', 'src/…/y/index.ts', 'src/…/view.ts',
    ])
    expect(agentShortPaths(['src/a/x/index.ts', 'src/b/x/index.ts'])).toEqual(['src/a/x/index.ts', 'src/b/x/index.ts'])
  })
})

describe('agentUsage (what a task has spent, the block’s `usage`)', () => {
  const ONE = 'claude-opus-5-5 in=10 out=20 cacheRead=30 cacheWrite=40 usd=1.25'

  it('reads every model and adds them up', () => {
    expect(agentUsage({ usage: ONE })).toEqual({
      tokens: 100, input: 10, output: 20, cacheRead: 30, cacheWrite: 40, usd: 1.25, partial: false,
      models: [{ model: 'claude-opus-5-5', tokens: 100, input: 10, output: 20, cacheRead: 30, cacheWrite: 40, usd: 1.25 }],
    })
    const two = agentUsage({ usage: `${ONE}; gpt-9 in=1 out=1 cacheRead=0 cacheWrite=0` })!
    expect(two).toMatchObject({ tokens: 102, usd: 1.25, partial: true })
    expect(two.models.map((m) => m.usd)).toEqual([1.25, null])
    expect(agentUsage({ usage: 'gpt-9 in=1 out=1 cacheRead=0 cacheWrite=0' })).toMatchObject({ tokens: 2, usd: null, partial: true })
  })

  it('nothing to show: missing, empty, junk, no tokens', () => {
    for (const meta of [undefined, null, {}, { usage: '' }, { usage: ';;' }, { usage: '<synthetic> in=5' }, { usage: 'claude-opus-5-5 in=0' }]) {
      expect(agentUsage(meta as Record<string, string>)).toBeNull()
    }
  })

  it('the same rule as the CLI', async () => {
    const { createRequire } = await import('node:module')
    const cli = createRequire(import.meta.url)('../../cli/noteflow.js') as { parseAgentUsage: (v: unknown) => unknown }
    for (const usage of [
      ONE, `${ONE}; gpt-9 in=1 out=2`, `${ONE}; ${ONE}`, '', 'x', 'x in=1', 'x in=-1 out=2.5 cacheRead=1e9 cacheWrite=7', ' x  in=1   usd=abc ; y out=2 usd=0 later=3',
      'a in=9999999999999999', 'x in=1 usd=1.', 'x in', 'x =1 in=2', '<synthetic> in=1', 'x in=1 in=2',
    ]) expect(agentUsage({ usage }), usage).toEqual(cli.parseAgentUsage(usage))
  })

  it('is shown in the language’s own numbers', () => {
    const plain = (text: string | null) => text?.replace(/[\u00a0\u202f]/g, ' ')
    expect(formatAgentTokens(950, 'en')).toBe('950')
    expect(formatAgentTokens(1_234_567, 'en')).toBe('1.2M')
    expect(plain(formatAgentTokens(1_234_567, 'es'))).toBe('1,2 M')
    expect(formatAgentUsd(3.4, 'en')).toBe('≈ $3.40')
    expect(plain(formatAgentUsd(3.4, 'es'))).toBe('≈ 3,40 US$')
    expect(formatAgentUsd(0.004, 'en')).toBe('< $0.01')
    expect(formatAgentUsd(0, 'en')).toBe('< $0.01')
    expect(formatAgentUsd(3.4, 'en', true)).toBe('≥ $3.40')
    expect(formatAgentUsd(0.004, 'en', true)).toBeNull()
    expect(formatAgentUsd(null, 'en')).toBeNull()
  })
})

describe('formatAgentDuration', () => {
  it('uses the two largest units that matter', () => {
    expect(formatAgentDuration(0)).toBe('<1m')
    expect(formatAgentDuration(59_999)).toBe('<1m')
    expect(formatAgentDuration(MIN)).toBe('1m')
    expect(formatAgentDuration(59 * MIN)).toBe('59m')
    expect(formatAgentDuration(60 * MIN)).toBe('1h 00m')
    expect(formatAgentDuration(125 * MIN)).toBe('2h 05m')
    expect(formatAgentDuration(24 * 60 * MIN)).toBe('1d 0h')
    expect(formatAgentDuration((3 * 24 + 4) * 60 * MIN + 59 * MIN)).toBe('3d 4h')
    expect(formatAgentDuration(-5)).toBe('<1m')
  })
})

describe('agentLineStates / confirmedAgentDiscards', () => {
  const sections = [
    { content: `- [x] Old ${ROBOT}done1:done\n- [ ] Reopened ${ROBOT}reop1:queued\n\`\`\`\n- [x] code ${ROBOT}code1:done\n\`\`\`\n` },
    { content: `- [ ] Failed ${ROBOT}fail1:failed\r\n- plain bullet ${ROBOT}bull1:done\r\n` },
    { content: 'no tasks here' },
    { content: null },
  ]

  it('reads the state of each task line (CRLF tolerant; code and non-task lines are not tasks)', () => {
    expect([...agentLineStates(sections)].sort()).toEqual([['done1', 'done'], ['fail1', 'failed'], ['reop1', 'queued']])
    expect(agentLineStates(null).size).toBe(0)
  })

  it('an id on two lines keeps the state that is not finished', () => {
    const twice = [{ content: `- [x] A ${ROBOT}dupe1:done` }, { content: `- [ ] A again ${ROBOT}dupe1:running` }]
    expect(agentLineStates(twice).get('dupe1')).toBe('running')
    expect(agentLineStates([...twice].reverse()).get('dupe1')).toBe('running')
  })

  it('only discards the reports whose task line is in the note and still says done / failed', () => {
    const reported = ['done1', 'fail1', 'reop1', 'code1', 'bull1', 'gone1']
    // reop1: reopened on its line. code1 / bull1 / gone1: on no task line — left to the orphan rule.
    expect(confirmedAgentDiscards(reported, sections)).toEqual(['done1', 'fail1'])
    expect(confirmedAgentDiscards([], sections)).toEqual([])
    expect(confirmedAgentDiscards(reported, [])).toEqual([])
  })
})

describe('withoutAgentMarkers', () => {
  it('removes the markers of the given ids and nothing else, keeping line endings', () => {
    const sections = [
      { id: 'a', content: `- [x] Old 📅2026-12-01 ${ROBOT}done1:done\r\n- [ ] Keep ${ROBOT}keep1:running\r\n` },
      { id: 'b', content: 'untouched' },
    ]
    const next = withoutAgentMarkers(sections, ['done1', 'nope1'])
    expect(next[0].content).toBe(`- [x] Old 📅2026-12-01\r\n- [ ] Keep ${ROBOT}keep1:running\r\n`)
    expect(next[0].id).toBe('a')
    expect(next[1]).toBe(sections[1]) // same object: not rewritten
  })

  it('returns the same array when no line carried any of the ids (nothing to write)', () => {
    const sections = [{ content: `- [ ] Keep ${ROBOT}keep1:running` }, { content: 'text' }]
    expect(withoutAgentMarkers(sections, ['done1'])).toBe(sections)
    expect(withoutAgentMarkers(sections, [])).toBe(sections)
  })
})

describe('noteHasAgentMarkers / hasLiveAgentBlocks', () => {
  it('is true for any mention of a task id, even outside a task line', () => {
    expect(noteHasAgentMarkers([{ content: 'text' }, { content: `- [ ] A ${ROBOT}aaaa1:queued` }])).toBe(true)
    expect(noteHasAgentMarkers([{ content: `> quoted ${ROBOT}aaaa1:done` }])).toBe(true)
    expect(noteHasAgentMarkers([{ content: `a robot ${ROBOT} and nothing else` }])).toBe(false)
    expect(noteHasAgentMarkers([{ content: null }])).toBe(false)
    expect(noteHasAgentMarkers(undefined)).toBe(false)
  })

  it('…or with a queued one an agent has accepted: that expires', () => {
    const accepted = `${new Date(NOW).toISOString()} ids=aaaa1`
    expect(hasLiveAgentBlocks([{ id: 'aaaa1', meta: { state: 'queued', accepted }, body: '' }])).toBe(true)
    expect(hasLiveAgentBlocks([{ id: 'aaaa1', meta: { state: 'queued', accepted: 'who knows' }, body: '' }])).toBe(false)
    expect(hasLiveAgentBlocks([{ id: 'aaaa1', meta: { state: 'done', accepted }, body: '' }])).toBe(false)
  })

  it('the clock only matters with a running / waiting block', () => {
    const block = (state: string) => ({ id: 'aaaa1', meta: { state }, body: '' })
    expect(hasLiveAgentBlocks([block('done'), block('queued')])).toBe(false)
    expect(hasLiveAgentBlocks([block('done'), block('waiting')])).toBe(true)
    expect(hasLiveAgentBlocks([{ id: 'aaaa1', meta: {}, body: '' }])).toBe(false)
    expect(hasLiveAgentBlocks([])).toBe(false)
  })
})

describe('agentMaintenanceDue', () => {
  const base = { running: false, pendingEdits: false, lastRunAt: undefined, nowMs: NOW, minIntervalMs: MIN, force: false }

  it('runs the first time, and again only after the interval', () => {
    expect(agentMaintenanceDue(base)).toBe(true)
    expect(agentMaintenanceDue({ ...base, lastRunAt: NOW - 1000 })).toBe(false)
    expect(agentMaintenanceDue({ ...base, lastRunAt: NOW - MIN })).toBe(true)
  })

  it('opening the note skips the interval', () => {
    expect(agentMaintenanceDue({ ...base, lastRunAt: NOW - 1000, force: true })).toBe(true)
  })

  it('never while a round is running or the note has an edit waiting to be saved — not even forced', () => {
    expect(agentMaintenanceDue({ ...base, running: true, force: true })).toBe(false)
    expect(agentMaintenanceDue({ ...base, pendingEdits: true, force: true })).toBe(false)
  })
})
