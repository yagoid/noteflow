// What a task of the agents has spent (cli/noteflow.js "Agent tasks ─ what a
// task has spent"): the `usage` key `noteflow task report / ask / finish /
// fail` write by themselves, measured from the session records of Claude Code
// and Codex. The records here are synthetic, in throwaway CLAUDE_CONFIG_DIR /
// CODEX_HOME dirs. Docs: `.agents/context/agent-tasks/cli-task.md` § "Uso y coste (`usage`)".
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { serializeNoteFolder } from '../../electron/noteFormat'
import { assertInsideTmp } from '../helpers/tmpGuard'

type Model = { model: string; input: number; output: number; cacheRead: number; cacheWrite: number; usd: number | null }
type Usage = { tokens: number; usd: number | null; partial: boolean; models: (Model & { tokens: number })[] }
type ClaudeCost = { model: string; input: number; output: number; cacheRead: number; cacheWrite5m: number; cacheWrite1h: number; fast: boolean; us: boolean; webSearches: number }
type OpenaiCost = { model: string; input: number; output: number; cacheRead: number; cacheWrite: number; long: boolean }
type Block = { id: string; meta: Record<string, string>; body: string }

const require = createRequire(import.meta.url)
const CLI = require.resolve('../../cli/noteflow.js')
const cli = require(CLI) as {
  AGENT_MD: string
  parseAgentDoc: (text: string) => Block[]
  serializeAgentDoc: (blocks: Block[]) => string
  parseAgentUsage: (v: unknown) => Usage | null
  serializeAgentUsage: (models: Model[]) => string
  agentClaudeCost: (r: ClaudeCost) => number | null
  agentOpenaiCost: (r: OpenaiCost) => number | null
  agentTaskIdsInCommand: (command: string, verbs: string, strict: boolean) => string[]
  measureClaudeUsage: (session: string, id: string, startedAtMs: number, opts?: { inRun?: boolean; deadline?: number }) => Model[] | null
  measureCodexUsage: (thread: string, id: string, startedAtMs: number, opts?: { inRun?: boolean; deadline?: number }) => Model[] | null
}

const SESSION = '11111111-2222-3333-4444-555555555555'
const THREAD = '01a10000-1111-7222-8333-444444444444'
const OPUS = 'claude-opus-5-5'
const START = Date.parse('2026-11-24T10:00:00.000Z')
const at = (seconds: number) => new Date(START + seconds * 1000).toISOString()

let tmp: string
let claudeDir: string
let codexDir: string
const saved = { claude: process.env.CLAUDE_CONFIG_DIR, codex: process.env.CODEX_HOME }
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nf-agent-usage-'))
  claudeDir = path.join(tmp, 'claude')
  codexDir = path.join(tmp, 'codex')
  process.env.CLAUDE_CONFIG_DIR = claudeDir
  process.env.CODEX_HOME = codexDir
})
afterEach(() => {
  for (const [key, value] of [['CLAUDE_CONFIG_DIR', saved.claude], ['CODEX_HOME', saved.codex]] as const) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  fs.rmSync(assertInsideTmp(claudeDir, tmp), { recursive: true, force: true })
  fs.rmSync(tmp, { recursive: true, force: true })
})

// ── Synthetic records

let uid = 0
const tool = (command: string, id = `toolu_${++uid}`) => ({ type: 'tool_use', id, name: 'Bash', input: { command } })
const agentCall = (id: string, prompt: string) => ({ type: 'tool_use', id, name: 'Agent', input: { prompt } })
/** One assistant line: a whole response, or one of the several a response takes (same `id`). */
function assistant(when: string, usage: Record<string, unknown>, opts: { id?: string; model?: string; content?: unknown[] } = {}) {
  return {
    type: 'assistant', timestamp: when, uuid: `u${++uid}`,
    message: { id: opts.id ?? `msg_${++uid}`, model: opts.model ?? OPUS, role: 'assistant', content: opts.content ?? [{ type: 'text', text: 'x' }], usage },
  }
}
const human = (when: string, extra: Record<string, unknown> = { origin: { kind: 'human' } }) => ({ type: 'user', timestamp: when, message: { role: 'user', content: 'do it' }, ...extra })
const toks = (output: number) => ({ input_tokens: 0, output_tokens: output })
const jsonl = (lines: unknown[]) => lines.map((l) => JSON.stringify(l)).join('\n') + '\n'
function writeSession(lines: unknown[], project = 'C--proj') {
  const dir = path.join(claudeDir, 'projects', project)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `${SESSION}.jsonl`), jsonl(lines))
}
function writeSubagent(name: string, toolUseId: string | null, lines: unknown[], sub = '') {
  const dir = path.join(claudeDir, 'projects', 'C--proj', SESSION, 'subagents', sub)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `agent-${name}.jsonl`), jsonl(lines))
  if (toolUseId !== null) fs.writeFileSync(path.join(dir, `agent-${name}.meta.json`), JSON.stringify({ toolUseId }))
}
/** Inside the run that claimed the task: without a `task start` in the session it is the session's own. */
const measure = (id = 'abcd1', startedAt = START) => cli.measureClaudeUsage(SESSION, id, startedAt, { inRun: true })
/** Anywhere else: only the session that started the task. */
const measureOwn = (id = 'abcd1', startedAt = START) => cli.measureClaudeUsage(SESSION, id, startedAt)
const measureCodex = () => cli.measureCodexUsage(THREAD, 'abcd1', START, { inRun: true })
const outOf = (models: Model[] | null) => (models ?? []).reduce((n, m) => n + m.output, 0)
function writeRollout(lines: unknown[], day = '2026/11/24') {
  const dir = path.join(codexDir, 'sessions', ...day.split('/'))
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, `rollout-2026-11-24T10-00-00-${THREAD}.jsonl`), jsonl(lines))
}
type CodexCount = { input_tokens: number; cached_input_tokens: number; cache_write_input_tokens?: number; output_tokens: number }
const count = (when: string, total: CodexCount | null, last: CodexCount | null = null) => ({
  type: 'event_msg', timestamp: when, payload: { type: 'token_count', info: total && { total_token_usage: total, last_token_usage: last } },
})
const turn = (when: string, model: string) => ({ type: 'turn_context', timestamp: when, payload: { model } })
const userItem = (when: string) => ({ type: 'event_msg', timestamp: when, payload: { type: 'item_completed', item: { type: 'UserMessage' } } })
const exec = (when: string, command: string) => ({
  type: 'response_item', timestamp: when, payload: { type: 'custom_tool_call', name: 'exec', input: `const r = await tools.exec_command(${JSON.stringify({ cmd: command })})` },
})

// ── The line, and the prices

describe('the usage line', () => {
  const m = (model: string, input: number, usd: number | null): Model => ({ model, input, output: 2, cacheRead: 3, cacheWrite: 4, usd })

  it('is one line, most tokens first, then by name, and reads back', () => {
    const line = cli.serializeAgentUsage([m('b-model', 1, null), m('a-model', 1, 0.5), m('claude-opus-5-5', 1000, 1.23456)])
    expect(line).toBe('claude-opus-5-5 in=1000 out=2 cacheRead=3 cacheWrite=4 usd=1.2346; a-model in=1 out=2 cacheRead=3 cacheWrite=4 usd=0.5; b-model in=1 out=2 cacheRead=3 cacheWrite=4')
    expect(cli.parseAgentUsage(line)).toMatchObject({ tokens: 1029, usd: 1.7346, partial: true, models: [{ model: 'claude-opus-5-5', usd: 1.2346 }, { usd: 0.5 }, { usd: null }] })
  })

  it('never writes exponents, names with spaces or <synthetic>, nor a model with no tokens', () => {
    expect(cli.serializeAgentUsage([m('x', 1, 1e-9)])).toContain(' usd=0')
    expect(cli.serializeAgentUsage([m('x', 1, 120)])).toContain(' usd=120')
    expect(cli.serializeAgentUsage([m('<synthetic>', 1, 1), m('two words', 1, 1), { ...m('empty', 0, 0), output: 0, cacheRead: 0, cacheWrite: 0 }])).toBe('')
  })
})

describe('official prices', () => {
  const claude = (model: string, over: Partial<ClaudeCost> = {}) =>
    cli.agentClaudeCost({ model, input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, fast: false, us: false, webSearches: 0, ...over })
  const M = 1_000_000

  it('Claude: input, output, cache read, and the two cache writes', () => {
    expect(claude(OPUS, { input: M })).toBeCloseTo(4, 9)
    expect(claude(OPUS, { output: M })).toBeCloseTo(20, 9)
    expect(claude(OPUS, { cacheRead: M })).toBeCloseTo(0.2, 9)
    expect(claude(OPUS, { cacheWrite5m: M })).toBeCloseTo(5, 9)
    expect(claude(OPUS, { cacheWrite1h: M })).toBeCloseTo(8, 9)
    expect(claude(OPUS, { webSearches: 3 })).toBeCloseTo(0.03, 9)
  })

  it('the name matches exactly, once the date and [1m] are off', () => {
    expect(claude('claude-opus-4-20250514', { input: M })).toBeCloseTo(15, 9)
    expect(claude('claude-opus-4-5-20251101[1m]', { input: M })).toBeCloseTo(5, 9)
    for (const unknown of ['claude-opus-5-9', 'opus-5-5', 'claude-opus', 'claude-constructor', 'gpt-5', '']) expect(claude(unknown, { input: M }), unknown).toBeNull()
  })

  it('fast mode: its own prices, the cache ones scaled; unknown for a model without it', () => {
    expect(claude(OPUS, { fast: true, input: M, output: M })).toBeCloseTo(48, 9)
    expect(claude(OPUS, { fast: true, cacheRead: M })).toBeCloseTo(0.4, 9)
    expect(claude(OPUS, { fast: true, cacheWrite5m: M })).toBeCloseTo(10, 9)
    expect(claude('claude-sonnet-5-5', { fast: true, input: M })).toBeNull()
  })

  it('US-only inference: 1.1× from 4.6 on', () => {
    expect(claude('claude-opus-4-6', { us: true, input: M })).toBeCloseTo(5.5, 9)
    expect(claude('claude-opus-4-5', { us: true, input: M })).toBeCloseTo(5, 9)
  })

  it('Haiku 5.5: the dear tier when the whole prompt of the request goes over 100K', () => {
    expect(claude('claude-haiku-5-5', { input: 60_000, cacheRead: 40_000 })).toBeCloseTo(0.006 + 0.0004, 9)
    expect(claude('claude-haiku-5-5', { input: 60_000, cacheRead: 40_001 })).toBeCloseTo(0.03 + 0.00200005, 9)
    expect(claude('claude-haiku-5-5', { input: 60_000, cacheWrite1h: 50_000, output: 1000 })).toBeCloseTo(0.03 + 0.05 + 0.0025, 9)
  })

  it('OpenAI: the four prices, the long tier, and no price of its own for a cache write', () => {
    const openai = (model: string, over: Partial<OpenaiCost>) => cli.agentOpenaiCost({ model, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, long: false, ...over })
    expect(openai('gpt-5.6-sol', { input: M, output: M, cacheRead: M, cacheWrite: M })).toBeCloseTo(29.4, 9)
    expect(openai('gpt-5.6-sol', { input: M, long: true })).toBeCloseTo(8, 9)
    expect(openai('gpt-5.5', { cacheWrite: M })).toBeCloseTo(5, 9)
    expect(openai('gpt-5-mini', { output: M, long: true })).toBeCloseTo(2, 9)
    expect(openai('gpt-5.4-2026-03-05', { input: M })).toBeCloseTo(2.5, 9)
    expect(openai('codex-auto-review', { input: M })).toBeNull()
  })
})

describe('the tasks a command names', () => {
  const ids = cli.agentTaskIdsInCommand
  it('ids, not the values of flags nor the words of a text', () => {
    expect(ids('noteflow task start abcd1 efgh2 --agent codex --on-finish check', 'start', true)).toEqual(['abcd1', 'efgh2'])
    expect(ids('noteflow.cmd task start --agent codex abcd1; noteflow.cmd task start other', 'start', true)).toEqual(['abcd1', 'other'])
    expect(ids('noteflow task fail abcd1 "could never reach it"', 'finish|fail', true)).toEqual(['abcd1'])
    expect(ids('noteflow task finish --file r.md abcd1', 'finish|fail', true)).toEqual(['abcd1'])
    expect(ids('noteflow task start <id> [--on-finish check|review]', 'start', true)).toEqual([])
    expect(ids('noteflow task finish $ID --summary x', 'finish|fail', true)).toEqual(['$ID'])
    expect(ids('for i in a b; do noteflow task start "$i"; done', 'start', true)).toEqual(['$i'])
  })

  it('reads like a shell: quoted values whole, up to a comment or the quote that closes the command', () => {
    expect(ids('noteflow task start --title "My other notes" abcd1', 'start', true)).toEqual(['abcd1'])
    expect(ids("noteflow task finish --title='My other notes' abcd1", 'finish|fail', true)).toEqual(['abcd1'])
    expect(ids('noteflow task start --title "C# notes" abcd1 # wxyz9 comes later', 'start', true)).toEqual(['abcd1'])
    expect(ids('  # noteflow task start wxyz9\nnoteflow task start abcd1', 'start', true)).toEqual(['abcd1'])
    expect(ids('powershell -Command "noteflow task start abcd1" ; echo other words', 'start', true)).toEqual(['abcd1'])
    expect(ids('{"cmd":"noteflow task start --title \\"My other notes\\" abcd1","cwd":"x wxyz9"}', 'start', true)).toEqual(['abcd1'])
    expect(ids('noteflow task start "abcd1" \'efgh2\'', 'start', true)).toEqual(['abcd1', 'efgh2'])
  })

  it('strict: only the CLI being run, however it is called', () => {
    for (const run of ['& "C:\\x\\cli\\noteflow.ps1"', 'node "$CLI"', '$NF', './nf.sh', 'cmd //c "noteflow', '/c/cli/noteflow.cmd', 'const r = {"cmd":"noteflow']) {
      expect(ids(`${run} task start abcd1"}`, 'start', true), run).toEqual(['abcd1'])
    }
    const commit = 'git commit -m "task start keeps the percent"'
    expect(ids(commit, 'start', true)).toEqual([])
    expect(ids(commit, 'start', false)).toEqual(['keeps'])
  })
})

// ── Claude Code

describe('a Claude Code session', () => {
  it('a response counts once, with the greatest output of its lines — also when it is copied', () => {
    const usage = { input_tokens: 2, cache_read_input_tokens: 100, cache_creation_input_tokens: 70, cache_creation: { ephemeral_5m_input_tokens: 20, ephemeral_1h_input_tokens: 50 }, output_tokens: 5 }
    writeSession([
      human(at(-20)),
      assistant(at(-10), usage, { id: 'm1', content: [tool('noteflow task start abcd1')] }),
      assistant(at(-9), { ...usage, output_tokens: 9 }, { id: 'm1' }),
      assistant(at(-8), { ...usage, output_tokens: 9 }, { id: 'm1' }),
      assistant(at(5), toks(1000), { id: 'm2', content: [agentCall('toolu_child', 'x')] }),
      assistant(at(6), toks(7), { model: '<synthetic>' }),
    ])
    // A fork: it starts with a copy of the conversation.
    writeSubagent('fork', 'toolu_child', [assistant(at(-9), { ...usage, output_tokens: 9 }, { id: 'm1' }), assistant(at(5), toks(1000), { id: 'm2' }), assistant(at(9), toks(30))])
    expect(measure()).toEqual([{
      model: OPUS, input: 2, output: 1039, cacheRead: 100, cacheWrite: 70, usd: expect.closeTo((2 * 4 + 1039 * 20 + 100 * 0.2 + 20 * 5 + 50 * 8) / 1e6, 12),
    }])
  })

  it('without the breakdown, what was written to the cache is the 5-minute one', () => {
    writeSession([assistant(at(1), { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1_000_000 })])
    expect(measure()![0]).toMatchObject({ cacheWrite: 1_000_000, usd: expect.closeTo(5, 9) })
  })

  it('nor is what the breakdown does not tell lost: an empty one, or a duration of its own', () => {
    const written = (cache_creation: unknown) => {
      writeSession([assistant(at(1), { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1_000_000, cache_creation })])
      return measure()![0]
    }
    expect(written({})).toMatchObject({ cacheWrite: 1_000_000, usd: expect.closeTo(5, 9) })
    expect(written({ ephemeral_24h_input_tokens: 1_000_000 })).toMatchObject({ cacheWrite: 1_000_000, usd: expect.closeTo(5, 9) })
    expect(written({ ephemeral_1h_input_tokens: 400_000, ephemeral_24h_input_tokens: 600_000 })).toMatchObject({ cacheWrite: 1_000_000, usd: expect.closeTo(3.2 + 3, 9) })
  })

  it('only the session that started the task is measured (but for the run that claimed it)', () => {
    // Another session, with its own work, that only closes it.
    writeSession([human(at(-300)), assistant(at(-200), toks(5000)), assistant(at(900), toks(1), { content: [tool('noteflow task fail abcd1 "gave up"')] })])
    expect(measureOwn()).toBeNull()
    expect(outOf(measure())).toBe(5001)
    // It tried to start it, too late: somebody else's already.
    writeSession([assistant(at(-200), toks(5000)), assistant(at(900), toks(1), { content: [tool('noteflow task start abcd1')] })])
    expect(measureOwn()).toBeNull()
    for (const start of ['noteflow task start abcd1', 'for i in abcd1 wxyz9; do noteflow.cmd task start $i; done', 'mycli task start abcd1']) {
      writeSession([assistant(at(-5), toks(7), { content: [tool(start)] })])
      expect(outOf(measureOwn()), start).toBe(7)
    }
    writeSession([assistant(at(-500), toks(7), { content: [tool('noteflow task start $i')] })])
    expect(measureOwn()).toBeNull()
  })

  it('what says "task start" later does not take the task from the subagent that started it', () => {
    for (const later of ['grep -rn "task start abcd1" .', 'git commit -m "task start abcd1: done"', 'noteflow task start abcd1', 'for i in x; do noteflow task start $i; done']) {
      for (const when of [5, 60, 600]) {
        writeSession([human(at(-60)), assistant(at(-50), toks(1), { content: [agentCall('toolu_a', 'x')] }), assistant(at(when), toks(1000), { content: [tool(later)] })])
        writeSubagent('a', 'toolu_a', [assistant(at(-2), toks(20), { content: [tool('noteflow task start abcd1')] })])
        expect(outOf(measureOwn()), `${later} +${when}`).toBe(20)
        expect(outOf(measure()), `${later} +${when}, in a run`).toBe(20)
      }
    }
    // A grep nearer to the start than the start itself.
    writeSession([assistant(at(-1), toks(1000), { content: [tool('grep "task start abcd1" x')] }), assistant(at(-50), toks(1), { content: [agentCall('toolu_a', 'x')] })])
    writeSubagent('a', 'toolu_a', [assistant(at(-20), toks(20), { content: [tool('noteflow task start abcd1')] })])
    expect(outOf(measureOwn())).toBe(20)
  })

  it('no account id gets into the line', () => {
    writeSession([
      assistant(at(1), toks(1), { model: 'arn:aws:bedrock:us-east-1:123456789012:inference-profile/us.anthropic.claude-opus-5-5-v1:0' }),
      assistant(at(2), toks(2), { model: 'arn:aws:bedrock:us-east-1:123456789012:opaque' }),
      assistant(at(3), toks(3), { model: 'projects/my-account/models/claude-opus-5-5' }),
      assistant(at(4), toks(4), { model: 'models/123456789012' }),
    ])
    expect(cli.serializeAgentUsage(measure()!)).toBe(
      'claude-opus-5-5 in=0 out=3 cacheRead=0 cacheWrite=0 usd=0.0001; us.anthropic.claude-opus-5-5-v1:0 in=0 out=1 cacheRead=0 cacheWrite=0',
    )
  })

  it('counts from the last thing the person wrote before the start', () => {
    writeSession([
      human(at(-300)),
      assistant(at(-290), toks(1)),
      human(at(-100)),
      assistant(at(-90), toks(10)),
      // None of these is the person writing.
      human(at(-80), { origin: { kind: 'peer' }, isMeta: true }),
      human(at(-79), { origin: { kind: 'task-notification' } }),
      human(at(-78), { isCompactSummary: true }),
      human(at(-77), { message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] } }),
      human(at(-76), { message: { role: 'user', content: '<system-reminder>x</system-reminder>' } }),
      human(at(-75), { isMeta: true }),
      assistant(at(-60), toks(100), { content: [tool('noteflow task start abcd1')] }),
      human(at(50)), // an answer in the middle of the task
      assistant(at(60), toks(1000)),
    ])
    expect(outOf(measure())).toBe(1110)
  })

  it('a message with no origin (older versions) is the person when it is plain text', () => {
    for (const content of ['do it', [{ type: 'text', text: 'do it' }]]) {
      writeSession([assistant(at(-50), toks(1)), human(at(-40), { message: { role: 'user', content } }), assistant(at(-30), toks(10))])
      expect(outOf(measure())).toBe(10)
    }
  })

  it('counts from the finish / fail of the task before it, its own response left out; a task taken up again counts anew', () => {
    writeSession([
      human(at(-500)),
      assistant(at(-400), toks(1), { content: [tool('noteflow task start wxyz9')] }),
      assistant(at(-300), toks(2), { id: 'fin' }),
      assistant(at(-299), toks(2), { id: 'fin', content: [tool('noteflow task finish wxyz9 --file r.md')] }),
      assistant(at(-298), toks(2), { id: 'fin', content: [tool('ls')] }),
      assistant(at(-10), toks(10), { content: [tool('noteflow task start abcd1')] }),
      assistant(at(10), toks(100)),
    ])
    expect(outOf(measure())).toBe(110)
    expect(outOf(measure('wxyz9', START - 399_000))).toBe(113) // (its own start: everything since the person wrote)
    writeSession([
      human(at(-500)),
      assistant(at(-400), toks(1), { content: [tool('noteflow task start abcd1')] }),
      assistant(at(-200), toks(2), { content: [tool('noteflow task fail abcd1 "no way"')] }),
      assistant(at(-1), toks(10), { content: [tool('noteflow task start abcd1')] }),
    ])
    expect(outOf(measure())).toBe(10)
    // A commit message that says "task finish" is no limit.
    writeSession([human(at(-500)), assistant(at(-400), toks(1), { content: [tool('git commit -m "task fail: never"')] }), assistant(at(-1), toks(10))])
    expect(outOf(measure())).toBe(11)
  })

  it('a task started by a subagent is the subagent’s: not the session’s, nor the other subagents’', () => {
    writeSession([
      human(at(-60)),
      assistant(at(-50), toks(1), { content: [agentCall('toolu_a', 'run noteflow task start abcd1'), agentCall('toolu_b', 'run noteflow task start wxyz9')] }),
      assistant(at(50), toks(2)),
    ])
    writeSubagent('a', 'toolu_a', [
      assistant(at(-40), toks(10)),
      assistant(at(-2), toks(20), { content: [tool('noteflow task start abcd1'), agentCall('toolu_a1', 'help')] }),
      assistant(at(20), toks(40)),
    ])
    writeSubagent('a1', 'toolu_a1', [assistant(at(5), toks(1000))], 'workflows')
    writeSubagent('b', 'toolu_b', [assistant(at(-1), toks(20_000), { content: [tool('noteflow task start wxyz9')] })])
    expect(outOf(measure())).toBe(1070)
    expect(outOf(measure('wxyz9'))).toBe(20_000)
    // The second task of the same subagent: from the finish of its first.
    writeSubagent('b', 'toolu_b', [
      assistant(at(-100), toks(20_000), { content: [tool('noteflow task start wxyz9')] }),
      assistant(at(-50), toks(5), { content: [tool('noteflow task finish wxyz9 --summary ok')] }),
      assistant(at(-1), toks(7), { content: [tool('noteflow task start efgh2')] }),
    ])
    expect(outOf(measure('efgh2'))).toBe(7)
  })

  it('the session’s own task takes its subagents along, except those on another task and what hangs from them', () => {
    writeSession([
      human(at(-60)),
      assistant(at(-5), toks(1), { content: [tool('noteflow task start abcd1')] }),
      assistant(at(5), toks(2), { content: [agentCall('toolu_h', 'help'), agentCall('toolu_o', 'other')] }),
    ])
    writeSubagent('h', 'toolu_h', [assistant(at(6), toks(10), { content: [agentCall('toolu_h1', 'x')] })])
    writeSubagent('h1', 'toolu_h1', [assistant(at(7), toks(100))])
    writeSubagent('o', 'toolu_o', [assistant(at(8), toks(5000), { content: [tool('noteflow task start wxyz9'), agentCall('toolu_o1', 'x')] })])
    writeSubagent('o1', 'toolu_o1', [assistant(at(9), toks(50_000))])
    writeSubagent('nometa', null, [assistant(at(10), toks(1000))])
    writeSubagent('before', 'toolu_h', [assistant(at(-100), toks(700_000))])
    expect(outOf(measure())).toBe(1113)
  })

  it('a subagent’s file older than the window is still followed to a later one it launched', () => {
    writeSession([assistant(at(-900), toks(1), { content: [agentCall('toolu_p', 'x')] }), human(at(-60)), assistant(at(-5), toks(2))])
    writeSubagent('p', 'toolu_p', [assistant(at(-800), toks(10), { content: [agentCall('toolu_c', 'x')] })])
    writeSubagent('c', 'toolu_c', [assistant(at(5), toks(100))])
    const dir = path.join(claudeDir, 'projects', 'C--proj', SESSION, 'subagents')
    fs.utimesSync(path.join(dir, 'agent-p.jsonl'), START / 1000 - 800, START / 1000 - 800)
    expect(outOf(measure())).toBe(102)
  })

  it('a model with no known price is counted, without an amount', () => {
    writeSession([assistant(at(1), toks(5), { model: 'claude-opus-9-9' }), assistant(at(2), toks(1), { model: 'claude-haiku-4-5-20251001' })])
    expect(cli.serializeAgentUsage(measure()!)).toBe('claude-opus-9-9 in=0 out=5 cacheRead=0 cacheWrite=0; claude-haiku-4-5-20251001 in=0 out=1 cacheRead=0 cacheWrite=0 usd=0')
  })

  it('the newest transcript of the session wins; a line being written, or with any junk, is skipped; none → null', () => {
    expect(measure()).toBeNull()
    writeSession([assistant(at(1), toks(1))], 'old')
    const old = path.join(claudeDir, 'projects', 'old', `${SESSION}.jsonl`)
    fs.utimesSync(old, 1000, 1000)
    writeSession([assistant(at(1), toks(2))])
    expect(outOf(measure())).toBe(2)
    fs.appendFileSync(path.join(claudeDir, 'projects', 'C--proj', `${SESSION}.jsonl`), 'null\n{"type":"assistant"}\n{"type":"assistant","timestamp":"' + at(3) + '","message":{"id"')
    expect(outOf(measure())).toBe(2)
  })

  it('reads lines longer than a chunk and accents split across two of them', () => {
    writeSession([
      { type: 'user', timestamp: at(0), message: { role: 'user', content: [{ type: 'tool_result', content: 'ñ'.repeat(1_500_000) }] } },
      assistant(at(1), toks(3), { content: [{ type: 'text', text: 'á'.repeat(1_200_000) }] }),
      assistant(at(2), toks(4)),
    ])
    expect(outOf(measure())).toBe(7)
  })

  it('gives up past its time', () => {
    writeSession([assistant(at(1), toks(1))])
    expect(() => cli.measureClaudeUsage(SESSION, 'abcd1', START, { deadline: Date.now() - 1 })).toThrow()
  })
})

// ── Codex

describe('a Codex thread', () => {
  const c = (input: number, cached: number, output: number, write = 0): CodexCount => ({ input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: write, output_tokens: output })

  it('counts what each event adds: a repeated one nothing, a total that goes back its own last', () => {
    writeRollout([
      turn(at(-60), 'gpt-5.6-sol'),
      userItem(at(-50)),
      count(at(-20), c(1000, 600, 10, 100), c(1000, 600, 10, 100)),
      count(at(-19), c(1000, 600, 10, 100), c(1000, 600, 10, 100)),
      count(at(5), null),
      count(at(10), c(3000, 1600, 30, 100), c(2000, 1000, 20)),
      turn(at(11), 'codex-auto-review'),
      count(at(12), c(50, 0, 5), c(50, 0, 5)),
    ])
    expect(measureCodex()).toEqual([
      { model: 'gpt-5.6-sol', input: 300 + 1000, output: 30, cacheRead: 1600, cacheWrite: 100, usd: expect.closeTo((1300 * 4 + 1600 * 0.4 + 100 * 5 + 30 * 20) / 1e6, 12) },
      { model: 'codex-auto-review', input: 50, output: 5, cacheRead: 0, cacheWrite: 0, usd: null },
    ])
  })

  it('a fork that inherits its parent’s total only counts its own first request', () => {
    writeRollout([turn(at(-1), 'gpt-5.6-sol'), count(at(1), c(900_000, 0, 900), c(100, 0, 1)), count(at(2), c(900_200, 0, 903), c(200, 0, 3))])
    expect(measureCodex()).toMatchObject([{ input: 300, output: 4 }])
  })

  it('each request has its own tier', () => {
    writeRollout([turn(at(-1), 'gpt-5.6-sol'), count(at(1), c(272_000, 0, 0), c(272_000, 0, 0)), count(at(2), c(544_001, 0, 0), c(272_001, 0, 0))])
    expect(measureCodex()![0].usd).toBeCloseTo((272_000 * 4 + 272_001 * 8) / 1e6, 9)
  })

  it('from the last message of the user, or the finish before (whose own response is the next count)', () => {
    const older = { type: 'event_msg', timestamp: at(-50), payload: { type: 'user_message', message: 'do it' } }
    for (const message of [older, userItem(at(-50))]) {
      writeRollout([turn(at(-90), 'gpt-5.6-sol'), count(at(-80), c(1, 0, 0)), message, count(at(-40), c(11, 0, 0)), userItem(at(20)), count(at(30), c(111, 0, 0))])
      expect(measureCodex()).toMatchObject([{ input: 110 }])
    }
    writeRollout([
      turn(at(-90), 'gpt-5.6-sol'), userItem(at(-85)), count(at(-80), c(1, 0, 0)),
      exec(at(-40), 'noteflow task finish wxyz9 --summary ok'), count(at(-39), c(11, 0, 0)),
      exec(at(-1), 'noteflow task start abcd1'), count(at(1), c(111, 0, 0)), exec(at(5), 'noteflow task finish abcd1 --file r.md'), count(at(6), c(1111, 0, 0)),
    ], '2025/01/02')
    fs.rmSync(path.join(codexDir, 'sessions', '2026'), { recursive: true })
    expect(measureCodex()).toMatchObject([{ input: 1100 }])
  })

  it('only the thread that started the task is measured (but for the run that claimed it)', () => {
    const own = () => cli.measureCodexUsage(THREAD, 'abcd1', START)
    writeRollout([turn(at(-9), 'gpt-5.6-sol'), count(at(1), c(100, 0, 0)), exec(at(5), 'noteflow task fail abcd1 "no"')])
    expect(own()).toBeNull()
    expect(measureCodex()).toMatchObject([{ input: 100 }])
    for (const start of ['noteflow task start abcd1', 'for i in abcd1; do noteflow task start $i; done']) {
      writeRollout([turn(at(-9), 'gpt-5.6-sol'), exec(at(-5), start), count(at(1), c(100, 0, 0))])
      expect(own(), start).toMatchObject([{ input: 100 }])
    }
    writeRollout([turn(at(-9), 'gpt-5.6-sol'), exec(at(-500), 'noteflow task start abcd1'), count(at(1), c(100, 0, 0))])
    expect(own()).toBeNull()
  })

  it('no rollout → null', () => {
    expect(measureCodex()).toBeNull()
  })
})

// ── The commands

describe('noteflow task report / ask / finish / fail (real runs, isolated)', { timeout: 120_000 }, () => {
  const DIR = 'plan-abc12345'
  const T0 = '2026-01-01T00:00:00.000Z'
  let notesDir: string
  let workDir: string
  beforeEach(() => {
    notesDir = path.join(tmp, 'notes')
    workDir = path.join(tmp, 'work')
    fs.mkdirSync(path.join(notesDir, DIR), { recursive: true })
    fs.mkdirSync(workDir)
    const { files } = serializeNoteFolder({
      id: 'abc12345', title: 'Plan', tags: [], created: T0, updated: T0,
      sections: [{ id: 'st', name: 'Tasks', content: '- [ ] Fix the login\n- [ ] Write the docs' }],
    }, { preserveUpdated: true })
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(notesDir, DIR, name), text)
  })

  function run(args: string[], env: Record<string, string | undefined> = {}) {
    const r = spawnSync(process.execPath, [CLI, ...args], {
      encoding: 'utf-8', cwd: workDir,
      env: {
        ...process.env, APPDATA: path.join(tmp, 'config'), XDG_CONFIG_HOME: path.join(tmp, 'config'), NOTEFLOW_NOTES_DIR: notesDir, NOTEFLOW_NO_APP_CHECK: '1',
        CLAUDE_CODE_ENTRYPOINT: undefined, CLAUDE_CODE_HOST_SESSION_ID: undefined, NOTEFLOW_RUN_ID: undefined, NOTEFLOW_RUN_TASKS: undefined, NOTEFLOW_RUN_AGENT: undefined,
        CLAUDE_CODE_SESSION_ID: SESSION, ...env,
      } as NodeJS.ProcessEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    expect(r.status, `${args.join(' ')}\n${r.stdout}\n${r.stderr}`).toBe(0)
    return r
  }
  const agentFile = () => path.join(notesDir, DIR, cli.AGENT_MD)
  const meta = (id: string) => cli.parseAgentDoc(fs.readFileSync(agentFile(), 'utf-8')).find((b) => b.id === id)!.meta
  function started(): { id: string; begin: number } {
    const { id } = JSON.parse(run(['task', 'queue', 'Plan', 'Tasks', '--match', 'login', '--json']).stdout) as { id: string }
    run(['task', 'start', id])
    return { id, begin: Date.parse(meta(id).startedAt) }
  }
  const starts = (id: string) => ({ content: [tool(`noteflow task start ${id}`)] })
  const spent = (id: string, begin: number, ...outputs: number[]) =>
    writeSession(outputs.map((n, i) => assistant(new Date(begin + i).toISOString(), toks(n), { id: `msg_real_${i}`, ...(i === 0 ? starts(id) : {}) })))
  const spentInCodex = (id: string, begin: number) => writeRollout([
    turn(new Date(begin - 2).toISOString(), 'gpt-5.6-sol'), exec(new Date(begin - 1).toISOString(), `noteflow task start ${id}`),
    count(new Date(begin + 1).toISOString(), { input_tokens: 7, cached_input_tokens: 0, output_tokens: 0 }),
  ])

  it('record it on report, ask and finish; it never goes down; a new start clears it', () => {
    const { id, begin } = started()
    const quiet = run(['task', 'report', id, 'no transcript yet'])
    expect(quiet.stderr).toBe('')
    expect(meta(id)).not.toHaveProperty('usage')
    expect(run(['task', 'list', '--json']).stdout).not.toContain('"usage"')

    spent(id, begin, 100)
    run(['task', 'report', id, 'reading'])
    expect(meta(id).usage).toBe(`${OPUS} in=0 out=100 cacheRead=0 cacheWrite=0 usd=0.002`)
    spent(id, begin, 100, 900)
    run(['task', 'ask', id, 'which one?'])
    expect(meta(id).usage).toContain('out=1000 ')
    spent(id, begin, 1)
    run(['task', 'report', id, 'going on'])
    expect(meta(id).usage).toContain('out=1000 ') // less than recorded: kept
    spent(id, begin, 100, 900, 500)
    run(['task', 'finish', id, '--summary', 'done'])
    expect(meta(id).usage).toContain('out=1500 ')
    expect(JSON.parse(run(['task', 'list', '--json']).stdout)[0].usage).toMatchObject({ tokens: 1500, usd: 0.03, models: [{ model: OPUS, output: 1500 }] })
    expect(JSON.parse(run(['task', 'show', id, '--json']).stdout).usage).toMatchObject({ tokens: 1500 })
    expect(run(['task', 'show', id]).stdout).toContain(`usage: ${OPUS}`)

    run(['task', 'start', id])
    expect(meta(id)).not.toHaveProperty('usage')
  })

  it('fail records it too; a session that is not one, or does not exist, records nothing', () => {
    const { id, begin } = started()
    spent(id, begin, 100)
    for (const bad of ['../../etc', 'short', '99999999-0000-0000-0000-000000000000', undefined]) {
      run(['task', 'report', id, 'x'], { CLAUDE_CODE_SESSION_ID: bad })
      expect(meta(id), String(bad)).not.toHaveProperty('usage')
    }
    run(['task', 'fail', id, 'no access'])
    expect(meta(id).usage).toContain('out=100 ')
  })

  it('another session that closes the task, with its own work behind, does not touch what is recorded', () => {
    const { id, begin } = started()
    const other = '22222222-2222-3333-4444-555555555555'
    const dir = path.join(claudeDir, 'projects', 'C--proj')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, `${other}.jsonl`), jsonl([
      assistant(new Date(begin - 60_000).toISOString(), toks(900_000)), assistant(new Date(begin + 1).toISOString(), toks(1), { content: [tool(`noteflow task fail ${id} "no"`)] }),
    ]))
    run(['task', 'report', id, 'x'], { CLAUDE_CODE_SESSION_ID: other })
    expect(meta(id)).not.toHaveProperty('usage')
    spent(id, begin, 100)
    run(['task', 'report', id, 'x'])
    run(['task', 'fail', id, 'no'], { CLAUDE_CODE_SESSION_ID: other })
    expect(meta(id).usage).toContain('out=100 ')
  })

  const TOKEN = '0123456789abcdef'
  /** A task started inside a run (`env`: its agent's), which its block names. */
  function startedInRun(agent: string) {
    const { id } = JSON.parse(run(['task', 'queue', 'Plan', 'Tasks', '--match', 'login', '--json']).stdout) as { id: string }
    const env = { NOTEFLOW_RUN_ID: TOKEN, NOTEFLOW_RUN_TASKS: id, NOTEFLOW_RUN_AGENT: agent }
    run(['task', 'start', id], env)
    expect(meta(id).run).toBe(TOKEN)
    return { id, env, begin: Date.parse(meta(id).startedAt) }
  }

  it('the agent of the run that holds the task needs no `task start` of its own', () => {
    const { id, env, begin } = startedInRun('claude')
    writeSession([assistant(new Date(begin + 1).toISOString(), toks(100))])
    run(['task', 'report', id, 'x'], { ...env, NOTEFLOW_RUN_ID: 'fedcba9876543210' }) // another run, whatever its list says
    expect(meta(id)).not.toHaveProperty('usage')
    run(['task', 'report', id, 'x'], env)
    expect(meta(id).usage).toContain('out=100 ')
  })

  it('taken over by another session, the run that had the task measures it no more', () => {
    const { id, env } = startedInRun('claude')
    run(['task', 'start', id, '--force'], { CLAUDE_CODE_SESSION_ID: '22222222-2222-3333-4444-555555555555' })
    const begin = Date.parse(meta(id).startedAt)
    expect(meta(id)).not.toHaveProperty('run')
    const dir = path.join(claudeDir, 'projects', 'C--proj')
    writeSession([assistant(new Date(begin + 1).toISOString(), toks(900_000))]) // the run's
    fs.writeFileSync(path.join(dir, '22222222-2222-3333-4444-555555555555.jsonl'), jsonl([assistant(new Date(begin - 1).toISOString(), toks(50), starts(id))]))
    run(['task', 'report', id, 'mine'], { CLAUDE_CODE_SESSION_ID: '22222222-2222-3333-4444-555555555555' })
    expect(meta(id).usage).toContain('out=50 ')
    run(['task', 'report', id, 'still here'], env)
    expect(meta(id)).toMatchObject({ progress: 'still here', usage: expect.stringContaining('out=50 ') })
  })

  it('inside a run, only the session of the run’s own agent counts (the other is inherited from its shell)', () => {
    const { id, env, begin } = startedInRun('codex')
    spent(id, begin, 100)
    const inRun = (agent: string) => ({ ...env, NOTEFLOW_RUN_AGENT: agent, CODEX_THREAD_ID: THREAD })
    run(['task', 'report', id, 'x'], inRun('gemini'))
    run(['task', 'report', id, 'x'], inRun('codex')) // its thread has no rollout
    expect(meta(id)).not.toHaveProperty('usage')
    spentInCodex(id, begin)
    run(['task', 'report', id, 'x'], inRun('codex'))
    expect(meta(id).usage).toBe('gpt-5.6-sol in=7 out=0 cacheRead=0 cacheWrite=0 usd=0')
    run(['task', 'report', id, 'x'], inRun('claude'))
    expect(meta(id).usage).toContain(`${OPUS} in=0 out=100 `)
  })

  it('outside a run with both: the one that started the task, Claude Code first', () => {
    const { id, begin } = started()
    spentInCodex(id, begin)
    writeSession([assistant(new Date(begin).toISOString(), toks(5000))]) // not the one that started it
    run(['task', 'report', id, 'x'], { CODEX_THREAD_ID: THREAD })
    expect(meta(id).usage).toContain('gpt-5.6-sol in=7')
    spent(id, begin, 100)
    run(['task', 'report', id, 'x'], { CODEX_THREAD_ID: THREAD })
    expect(meta(id).usage).toContain('out=100 ')
  })
})
