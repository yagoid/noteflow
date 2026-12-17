// Agent tasks — the decisions of the interface, as pure functions: what a
// click on a task's chip does, which actions the report menu offers in each
// state, the facts it lists and which reports the discard-by-age may remove.
// The marker / agent.md format itself is lib/agentTasks.ts. Covered by
// tests/lib/agentTaskUi.test.ts.
// Docs: `.agents/context/agent-tasks/ui.md`.

import type { Lang } from '../i18n/types'
import {
  AGENT_ACCEPTED,
  AGENT_FINISHED_STATES,
  AGENT_LIVE_STATES,
  AGENT_NO_SIGNAL,
  AGENT_TASK_STATES,
  agentDisplayState,
  agentIdsIn,
  agentTaskLines,
  isAgentEffort,
  parseAgentAccepted,
  setAgentMarkerInContent,
  type AgentBlock,
  type AgentEffort,
} from './agentTasks'

/** The states the interface has a name, a colour and an icon for. Anything else is 'unknown'. */
export type AgentTone = (typeof AGENT_TASK_STATES)[number] | 'accepted' | 'no-signal' | 'unknown'

/** The look of a state to SHOW (agentDisplayState): itself when known, else 'unknown' (a newer client's). */
export function agentStateTone(displayState: string): AgentTone {
  if (displayState === AGENT_NO_SIGNAL) return 'no-signal'
  if (displayState === AGENT_ACCEPTED) return 'accepted'
  return (AGENT_TASK_STATES as readonly string[]).includes(displayState) ? (displayState as AgentTone) : 'unknown'
}

/**
 * What a click on a task's agent chip does:
 *   - no marker → 'queue' (hand the task to the agents, no menu in between);
 *   - queued → 'unqueue' (take it back);
 *   - anything else — an agent has it or has touched it — → 'report' (the big menu).
 * `agentState`: the state SHOWN — an accepted task's line says queued too, and
 * a click must not take it from the agent that has it.
 */
export type AgentChipAction = 'queue' | 'unqueue' | 'report'

export function agentChipAction(agentId: string | null | undefined, agentState: string | null | undefined): AgentChipAction {
  if (!agentId || !agentState) return 'queue'
  return agentState === 'queued' ? 'unqueue' : 'report'
}

/** States a task can go "back to the queue" from: the agent is through with it, or lost. */
const REQUEUE_STATES: readonly string[] = ['failed', 'interrupted', AGENT_NO_SIGNAL, 'review', AGENT_ACCEPTED]
/** States whose report can be discarded without asking: no agent is working on the task. */
const SETTLED_STATES: readonly string[] = [...AGENT_FINISHED_STATES, 'review', 'interrupted', 'queued']

export type AgentReportAction = 'markDone' | 'requeue' | 'copyPrompt' | 'run' | 'openSession' | 'reopen' | 'dismiss' | 'copyId'

/**
 * The two states drawn IN the task's own checkbox instead of a chip next to
 * it — the ones that read without words: 'running' with the box unticked (its
 * border runs) and 'done' with the box ticked (the tick with a spark). A click
 * on such a box opens the report and never toggles it. Any other mix (done
 * but unticked, running but ticked, every other state) keeps the plain box
 * and the text chip. `tone`: agentStateTone of the state SHOWN.
 */
export type AgentBoxGlyph = 'running' | 'done'

export function agentBoxGlyph(tone: AgentTone | null | undefined, checked: boolean): AgentBoxGlyph | null {
  if (tone === 'running' && !checked) return 'running'
  if (tone === 'done' && checked) return 'done'
  return null
}

/**
 * The states that, besides their text chip, are drawn in the unticked box in
 * the chip's colour (AgentTaskBoxGlyph, the "satellite"): waiting ("Needs
 * you": the box glows, its corner dot pulses), to review and failed (a dot on
 * the corner), interrupted (pause bars), no signal (dotted and fading), accepted
 * (a solid, still border with the queue's spark: the line says how far an agent
 * has committed — dashed queued, solid accepted, running moves). Running /
 * done never here (agentBoxGlyph, or a mix the chip alone explains); queued and
 * unknown keep the plain grey box; a ticked box keeps its own.
 */
const BOX_TINT_TONES: readonly AgentTone[] = [AGENT_ACCEPTED, 'waiting', 'review', 'failed', 'interrupted', AGENT_NO_SIGNAL]

export function agentBoxTint(tone: AgentTone | null | undefined, checked: boolean): AgentTone | null {
  if (!tone || checked) return null
  return BOX_TINT_TONES.includes(tone) ? tone : null
}

/**
 * Does a click on the PLAIN, unticked box of this task open its report (the
 * same menu as its chip) instead of ticking it? Yes while an agent is on it
 * (agentCheckEffect 'blocked': ticking would take it from its agent) and for
 * a drawn one (agentBoxTint: the box reads as the chip's twin, so it
 * does what the chip does). Closing such a task is the report's "Mark as
 * done"; the other ways of ticking (a parent ticked with it, a card dropped
 * on the done column) keep agentCheckEffect. `displayState`: the state SHOWN.
 */
export function agentBoxOpensReport(displayState: string | null | undefined, checked: boolean): boolean {
  if (!displayState || checked) return false
  return agentCheckEffect(displayState) === 'blocked' || agentBoxTint(agentStateTone(displayState), checked) !== null
}

/**
 * What TICKING the box of a task does to its agent marker, by the state SHOWN
 * (null = no marker). The box and the marker change in one transaction (one
 * undo takes back both; the block follows the line — agentTasksStore.followLines):
 *   - 'unqueue' — queued, accepted: the task leaves the queue (no marker; its report,
 *     if any, goes as with the Queued chip). A click on its OWN box does only
 *     that and leaves it unticked (the chip's twin, 2026-11-23) — an accepted
 *     one opens the report instead (agentBoxOpensReport); ticked with
 *     a parent it is ticked too;
 *   - 'done' — to review, failed, interrupted, no signal: ticked and closed
 *     as done, the report kept (as "Mark as done"). Their own unticked box
 *     opens the report instead (agentBoxOpensReport): this is for the other
 *     ways of ticking;
 *   - 'blocked' — running, waiting: an agent is still on it. Its box opens the
 *     report and ticks nothing; a parent ticked with it leaves it — and what
 *     hangs from it, its detail — as it is;
 *   - 'keep' — no marker, done, or a state this version does not know: just
 *     ticked, the marker as it is.
 */
export type AgentCheckEffect = 'unqueue' | 'done' | 'blocked' | 'keep'

const CHECK_CLOSES: readonly string[] = ['review', 'failed', 'interrupted', AGENT_NO_SIGNAL]

export function agentCheckEffect(displayState: string | null | undefined): AgentCheckEffect {
  if (!displayState) return 'keep'
  if (displayState === 'queued' || displayState === AGENT_ACCEPTED) return 'unqueue'
  if (CHECK_CLOSES.includes(displayState)) return 'done'
  if (AGENT_LIVE_STATES.includes(displayState)) return 'blocked'
  return 'keep'
}

/**
 * agentCheckEffect for a task given by its id and the state on its LINE — the
 * pure ops (listItemMove, kanbanOps) take one; the editor passes
 * agentCheckRuleOf(editor): agentCheckEffectNow, which judges the state SHOWN (a
 * silent running task has no signal), or agentCheckByLine in an encrypted note
 * (no reports there, so the line's state is what's shown).
 */
export type AgentCheckRule = (id: string, lineState: string) => AgentCheckEffect

/** The default AgentCheckRule: the state on the line, as it is. */
export const agentCheckByLine: AgentCheckRule = (_id, lineState) => agentCheckEffect(lineState)

/**
 * States a task can be SENT to an agent from, besides having no marker at all.
 * Not 'review' (2026-12-03): its work is done and waits for the user to read
 * it — what it asks for is "Mark as done" or "Back to the queue", not another
 * agent on it straight away (copy prompt, run, run on another computer).
 * Nor 'accepted': an agent has it, and sending it again would do it twice.
 */
const SENDABLE_STATES: readonly string[] = ['queued', ...REQUEUE_STATES.filter((s) => s !== 'review' && s !== AGENT_ACCEPTED)]

/**
 * Can this task be handed to an agent now — its id put in a copied prompt or
 * run, here or on another computer (the queue bar, the button over a
 * selection, the report menu, the agents view's detail)? ONE rule for all:
 *   - never a task whose box is checked (the CLI does not start it);
 *   - yes without a marker, or queued, failed, interrupted or with no signal —
 *     and `done` with the box unticked by hand (it is open again);
 *   - never to review nor accepted (back to the queue first), never running / waiting with
 *     a recent signal (a task in progress is not taken from its agent) nor in a
 *     state this version does not know.
 * `displayState`: the state to SHOW (null = no marker). Sending a task that is
 * not `queued` puts it back in the queue first.
 */
export function agentCanSend(displayState: string | null | undefined, checked: boolean): boolean {
  if (checked) return false
  if (!displayState) return true
  return SENDABLE_STATES.includes(displayState) || displayState === 'done'
}

/**
 * The state to SHOW for a marker whose line says `state`, given what this
 * window knows of its block: itself, or 'no-signal' for a running / waiting
 * task whose block has been silent for too long — or that has no block here
 * once the reports are loaded (`settled`; before that, as written: no flicker
 * while a note opens) —, or 'accepted' for a queued one an agent has taken
 * (`accepted`: agentAcceptance found it so; the caller leaves ticked tasks
 * out). The rule behind useAgentDisplayState.
 */
export function resolveAgentDisplayState(
  state: string,
  known: { hasBlock: boolean; lastSignal: string | null | undefined; settled: boolean; staleMinutes: number; nowMs: number; accepted?: boolean },
): string {
  if (state === 'queued') return known.accepted === true ? AGENT_ACCEPTED : state
  if (!AGENT_LIVE_STATES.includes(state)) return state
  if (!known.hasBlock) return known.settled ? AGENT_NO_SIGNAL : state
  return agentDisplayState(state, known.lastSignal ?? undefined, known.staleMinutes, known.nowMs)
}

/**
 * The actions of the report menu for a task in `displayState`, in the order
 * they are shown. A read-only editor only offers what changes nothing.
 * `markDone` goes away once the task is done AND its box checked; `requeue`
 * is for the states in REQUEUE_STATES — and for a done task whose box the user
 * unticked by hand: it is open again, and the queue is where it goes back to.
 * `copyPrompt` and `run` (launch the agent on it) wherever the task can be
 * sent (agentCanSend: not to review); the menu only shows the ones its caller can do.
 * `reopen` (untick the box) only for a done task whose box is ticked: that box
 * opens the report instead of toggling (agentBoxGlyph), so the menu is where
 * it is unticked.
 * `openSession` (open the agent's conversation in Claude Desktop) when the
 * caller says the block has a session on this machine (`session`:
 * agentDesktopSessionHere; for an accepted task, agentAcceptedSessionHere) — in
 * every state but `queued` (no agent has it), and also read-only: it changes
 * nothing in the note.
 * An accepted task has no work to mark as done and is not sent again: its
 * agent's conversation, back to the queue (which drops the block's mark: the
 * line already says queued) or discard.
 */
export function agentReportActions(displayState: string, opts: { checked: boolean; editable: boolean; session?: boolean }): AgentReportAction[] {
  const session = opts.session === true && displayState !== 'queued'
  if (!opts.editable) return session ? ['openSession', 'copyId'] : ['copyId']
  const actions: AgentReportAction[] = []
  if (!(displayState === 'done' && opts.checked) && displayState !== AGENT_ACCEPTED) actions.push('markDone')
  if (REQUEUE_STATES.includes(displayState) || (displayState === 'done' && !opts.checked)) actions.push('requeue')
  if (agentCanSend(displayState, opts.checked)) actions.push('copyPrompt', 'run')
  if (session) actions.push('openSession')
  if (displayState === 'done' && opts.checked) actions.push('reopen')
  actions.push('dismiss', 'copyId')
  return actions
}

/** The actions of the report's foot that move, send or open the task (the right side). */
const FOOT_MAIN_ACTIONS: readonly AgentReportAction[] = ['markDone', 'requeue', 'copyPrompt', 'run', 'openSession', 'reopen']
/**
 * Which one becomes the secondary button when the main one is taken: the first
 * offered. The agent's conversation comes first: when a task has one here, it
 * is what to read before marking it done or sending it again.
 */
const FOOT_SECONDARY_ORDER: readonly AgentReportAction[] = ['openSession', 'requeue', 'run', 'copyPrompt', 'reopen', 'markDone']

/**
 * How the report's foot lays out `actions` (agentReportActions, already
 * filtered by what the caller can do):
 *   - `quiet`: copy id and discard, icons on the left;
 *   - `main`: the solid button — the action the state waits for
 *     (agentPrimaryAction), else "Run" when offered, else none;
 *   - `secondary`: the next one that matters (open the agent's session, back
 *     to the queue, run, copy prompt, reopen, mark as done — the first
 *     offered), a quiet button;
 *   - `icons`: the rest of the right side, folded into their icons.
 */
export function agentFootLayout(displayState: string, actions: readonly AgentReportAction[]): {
  quiet: AgentReportAction[]
  main: AgentReportAction | null
  secondary: AgentReportAction | null
  icons: AgentReportAction[]
} {
  const main = agentPrimaryAction(displayState, actions) ?? (actions.includes('run') ? 'run' : null)
  const secondary = FOOT_SECONDARY_ORDER.find((a) => a !== main && actions.includes(a)) ?? null
  return {
    quiet: (['copyId', 'dismiss'] as const).filter((a) => actions.includes(a)),
    main,
    secondary,
    icons: FOOT_MAIN_ACTIONS.filter((a) => a !== main && a !== secondary && actions.includes(a)),
  }
}

/**
 * What each state waits for, in order of preference (the first one offered).
 * While an agent has the task — at work, asking, or silent — that is its
 * conversation, when it can be opened here: a question is answered there, and a
 * silent agent is often stuck on something only that window shows.
 */
const PRIMARY_BY_STATE: Readonly<Record<string, readonly AgentReportAction[]>> = {
  running: ['openSession'],
  waiting: ['openSession'],
  [AGENT_NO_SIGNAL]: ['openSession', 'requeue'],
  [AGENT_ACCEPTED]: ['openSession', 'requeue'],
  review: ['markDone'],
  failed: ['requeue'],
  interrupted: ['requeue'],
}

/** The action to stress in the menu's footer: the one the state is waiting for, if any. */
export function agentPrimaryAction(displayState: string, actions: readonly AgentReportAction[]): AgentReportAction | null {
  const wanted = Object.prototype.hasOwnProperty.call(PRIMARY_BY_STATE, displayState) ? PRIMARY_BY_STATE[displayState] : []
  return wanted.find((a) => actions.includes(a)) ?? null
}

/** Discarding asks first while an agent may still be on the task (running, waiting, accepted, no signal, a state we don't know). */
export function agentDismissNeedsConfirm(displayState: string): boolean {
  return !SETTLED_STATES.includes(displayState)
}

/** Is the agent (supposedly) at work? Only then a `progress` line is news. */
export function agentIsLive(displayState: string): boolean {
  return AGENT_LIVE_STATES.includes(displayState)
}

/**
 * How much of the task its agent estimates is done (`task report --percent`):
 * the block's optional `percent`, an integer 0…100. Tolerant of what a hand or
 * another version may leave — '40', '40%', ' 40 % ' — and null for anything
 * else (a decimal, a sign, out of range, missing). The same rule as the CLI's
 * (parseAgentPercent). The report shows it only while the agent is live.
 */
export function agentPercent(meta: Readonly<Record<string, string>> | null | undefined): number | null {
  const m = /^\s*(\d{1,3})\s*%?\s*$/.exec(meta?.percent ?? '')
  if (!m) return null
  const n = Number(m[1])
  return n <= 100 ? n : null
}

// What the agent reported while it worked ─ the block's optional `progressLog` line.

/** The longest text an entry keeps (the CLI's AGENT_PROGRESS_LOG_TEXT_MAX). */
export const AGENT_PROGRESS_LOG_TEXT_MAX = 280

/**
 * A report's text as its `progressLog` entry keeps it — one line (line breaks,
 * U+2028 / U+2029 included, and the blanks around them as one space), cut at
 * AGENT_PROGRESS_LOG_TEXT_MAX characters with '…'. The same rule as the CLI's
 * (agentProgressLogText): how the timeline tells `progress` from the log's last entry.
 */
export function agentProgressLogText(value: string): string {
  const chars = Array.from(value.replace(/\s*[\r\n\u2028\u2029]+\s*/g, ' ').trim())
  return chars.length > AGENT_PROGRESS_LOG_TEXT_MAX ? `${chars.slice(0, AGENT_PROGRESS_LOG_TEXT_MAX - 1).join('').trimEnd()}…` : chars.join('')
}

/** The states whose timeline shows the reports of the attempt: at work, silent, or through with it. */
const AGENT_THREAD_HISTORY_STATES: readonly string[] = [...AGENT_LIVE_STATES, AGENT_NO_SIGNAL, 'review', 'done', 'failed', 'interrupted']

export interface AgentProgressEntry {
  /** As stored (ISO). */
  at: string
  /** The report's --percent; null without one. */
  percent: number | null
  /** '' for a report with --percent alone. */
  text: string
}

const AGENT_PROGRESS_LOG_ENTRY_RE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z) (\d{1,3}|-)(?: (.*))?$/

/**
 * The entries of a block's `progressLog` (CLI 2.32.0; one per `task report`,
 * oldest first, '; ' between them: `<ISO> <percent | -> <text>`, '%' and ';'
 * of the text as %25 / %3B) — [] without one. Tolerant:
 * an entry that does not read is skipped. The same reading as the CLI's
 * (parseAgentProgressLog); format in `.agents/context/agent-tasks/format.md` § "`progressLog`".
 */
export function agentProgressLog(meta: Readonly<Record<string, string>> | null | undefined): AgentProgressEntry[] {
  const entries: AgentProgressEntry[] = []
  for (const raw of (meta?.progressLog ?? '').split(';')) {
    const m = AGENT_PROGRESS_LOG_ENTRY_RE.exec(raw.trim())
    if (!m || !Number.isFinite(Date.parse(m[1]))) continue
    const percent = m[2] === '-' ? null : Number(m[2])
    if (percent !== null && percent > 100) continue
    const text = (m[3] ?? '').replace(/%(?:25|3[Bb])/g, (s) => (s === '%25' ? '%' : ';')).trim()
    entries.push({ at: m[1], percent, text })
  }
  return entries
}

// What a task has spent ─ the block's optional `usage` line.

export interface AgentModelUsage {
  model: string
  tokens: number
  /** Input neither read from nor written to the cache. */
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  /** At official API prices; null for a model with no known price. */
  usd: number | null
}

export interface AgentUsage extends Omit<AgentModelUsage, 'model'> {
  /** Some model has no price: `usd` (the sum of the others) falls short. */
  partial: boolean
  models: AgentModelUsage[]
}

const AGENT_USAGE_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/

/**
 * What a task's agent has spent, as `noteflow task report / ask / finish /
 * fail` measures it: 'claude-opus-5-5 in=1 out=2 cacheRead=3 cacheWrite=4
 * usd=0.5; …'. Tolerant — a group or a value that does not read is skipped —
 * and null with nothing to show. The same rule as the CLI's (parseAgentUsage).
 */
export function agentUsage(meta: Readonly<Record<string, string>> | null | undefined): AgentUsage | null {
  const models: AgentModelUsage[] = []
  for (const group of (meta?.usage ?? '').split(';')) {
    const [model, ...fields] = group.trim().split(/\s+/)
    if (!AGENT_USAGE_MODEL_RE.test(model) || models.some((m) => m.model === model)) continue
    const read = new Map(fields.map((f) => [f.slice(0, f.indexOf('=')), f.slice(f.indexOf('=') + 1)]))
    const count = (key: string) => (/^\d{1,15}$/.test(read.get(key) ?? '') ? Number(read.get(key)) : 0)
    const entry: AgentModelUsage = {
      model, tokens: 0, input: count('in'), output: count('out'), cacheRead: count('cacheRead'), cacheWrite: count('cacheWrite'), usd: null,
    }
    entry.tokens = entry.input + entry.output + entry.cacheRead + entry.cacheWrite
    if (/^\d{1,9}(?:\.\d{1,9})?$/.test(read.get('usd') ?? '')) entry.usd = Number(read.get('usd'))
    if (entry.tokens > 0) models.push(entry)
  }
  if (!models.length) return null
  const sum = (key: 'tokens' | 'input' | 'output' | 'cacheRead' | 'cacheWrite') => models.reduce((n, m) => n + m[key], 0)
  const prices = models.map((m) => m.usd).filter((usd): usd is number => usd !== null)
  return {
    tokens: sum('tokens'), input: sum('input'), output: sum('output'), cacheRead: sum('cacheRead'), cacheWrite: sum('cacheWrite'),
    usd: prices.length ? prices.reduce((n, usd) => n + usd, 0) : null, partial: prices.length < models.length, models,
  }
}

const usageFormats = new Map<string, Intl.NumberFormat>()
function usageFormat(lang: Lang, kind: 'tokens' | 'usd'): Intl.NumberFormat {
  let fmt = usageFormats.get(lang + kind)
  if (!fmt) {
    fmt = new Intl.NumberFormat(
      lang === 'zh-CN' ? lang : lang === 'es' ? 'es-ES' : 'en-US',
      kind === 'usd' ? { style: 'currency', currency: 'USD' } : { notation: 'compact', maximumFractionDigits: 1 },
    )
    usageFormats.set(lang + kind, fmt)
  }
  return fmt
}

/** A count of tokens for the UI: "950", "12.3K" / "12,3 mil", "1.2M" / "1,2 M". */
export function formatAgentTokens(tokens: number, lang: Lang): string {
  return usageFormat(lang, 'tokens').format(tokens)
}

/**
 * An estimated cost for the UI, with its sign: "≈ $3.40" / "≈ 3,40 US$", "< $0.01"
 * under a cent, "≥ …" when some model of it has no price (`partial`). Null
 * without one, or when all that is known is "at least less than a cent".
 */
export function formatAgentUsd(usd: number | null, lang: Lang, partial = false): string | null {
  if (usd === null) return null
  const fmt = usageFormat(lang, 'usd')
  if (usd < 0.01) return partial ? null : `< ${fmt.format(0.01)}`
  return `${partial ? '≥' : '≈'} ${fmt.format(usd)}`
}

// The facts of a report ─ what its header says, ready to show.

export interface AgentFacts {
  machine: string | null
  agent: string | null
  /** The model `noteflow run --model` launched the agent with (the block's optional `model`). */
  model: string | null
  /** The effort `noteflow run --effort` launched it with (the optional `effort`): one of the known levels, else null. */
  effort: AgentEffort | null
  /** Epoch ms, null when the header has no valid date. */
  startedAt: number | null
  finishedAt: number | null
  /** finished − started; while the agent is live, now − started. Null without a start. */
  durationMs: number | null
  branch: string | null
  commits: number | null
  filesChanged: number | null
}

function metaDate(value: string | undefined): number | null {
  const at = Date.parse(value || '')
  return Number.isFinite(at) ? at : null
}

function metaCount(value: string | undefined): number | null {
  return value !== undefined && /^\d+$/.test(value.trim()) ? Number(value.trim()) : null
}

export function agentFacts(meta: Readonly<Record<string, string>>, displayState: string, nowMs: number): AgentFacts {
  const startedAt = metaDate(meta.startedAt)
  const finishedAt = metaDate(meta.finishedAt)
  const end = finishedAt ?? (agentIsLive(displayState) ? nowMs : null)
  const effort = meta.effort?.trim()
  return {
    machine: meta.machine?.trim() || null,
    agent: meta.agent?.trim() || null,
    model: meta.model?.trim() || null,
    effort: isAgentEffort(effort) ? effort : null,
    startedAt,
    finishedAt,
    durationMs: startedAt !== null && end !== null && end >= startedAt ? end - startedAt : null,
    branch: meta.gitBranch?.trim() || null,
    commits: metaCount(meta.gitCommits),
    filesChanged: metaCount(meta.gitFilesChanged),
  }
}

// The files a task changed ─ the block's optional `gitFiles` line, written by
// `task finish` in the same git repo: 'M 24 7 src/a.ts; A 38 0 tests/a.test.ts;
// A - - logo.png' (status, lines added and removed — `-` for a binary file —,
// the path with '%', ';', control characters, U+2028/9 and edge white space as the
// %XX of their UTF-8 bytes). At most
// 50 files are recorded; gitFilesChanged keeps the whole count.

export interface AgentChangedFile {
  /** A(dded), M(odified) or D(eleted). */
  status: 'A' | 'M' | 'D'
  path: string
  /** Lines added / removed; null for a binary file. */
  added: number | null
  deleted: number | null
}

export interface AgentChangedFiles {
  files: AgentChangedFile[]
  /** All the files the task changed (gitFilesChanged, never fewer than those listed). */
  total: number
  /** Lines added / removed over the text files listed; null when not every file is listed. */
  added: number | null
  deleted: number | null
}

const AGENT_GIT_FILE_RE = /^([AMD]) (\d{1,9}|-) (\d{1,9}|-) (.+)$/

/**
 * The files of a block's `gitFiles`, with the totals the report shows — or
 * null with none. Tolerant: an entry that does not read is skipped. The files
 * are read by the same rule as the CLI's (parseAgentGitFiles).
 */
export function agentChangedFiles(meta: Readonly<Record<string, string>> | null | undefined): AgentChangedFiles | null {
  const value = meta?.gitFiles
  if (typeof value !== 'string') return null
  const files: AgentChangedFile[] = []
  for (const raw of value.split(';')) {
    const m = AGENT_GIT_FILE_RE.exec(raw.trim())
    if (!m || (m[2] === '-') !== (m[3] === '-')) continue
    // A run of %XX is UTF-8 bytes (decodeAgentGitPath in the CLI); one that is not stays as is.
    const path = m[4].replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
      try { return decodeURIComponent(run) } catch { return run }
    })
    files.push({
      status: m[1] as AgentChangedFile['status'],
      path,
      added: m[2] === '-' ? null : Number(m[2]),
      deleted: m[3] === '-' ? null : Number(m[3]),
    })
  }
  if (files.length === 0) return null
  const total = Math.max(metaCount(meta?.gitFilesChanged) ?? 0, files.length)
  const complete = total === files.length
  const sum = (key: 'added' | 'deleted') => files.reduce((n, f) => n + (f[key] ?? 0), 0)
  return { files, total, added: complete ? sum('added') : null, deleted: complete ? sum('deleted') : null }
}

/**
 * How each path of a list is shown in a narrow column: up to two segments as
 * is; deeper, its first folder and its name with an ellipsis between
 * ('src/…/view.ts'). Paths that would read the same keep their parent folder
 * too ('src/…/agents/index.ts'), and if even that collides, the whole path.
 */
export function agentShortPaths(paths: readonly string[]): string[] {
  const shorten = (p: string, keep: number) => {
    const parts = p.split('/')
    return parts.length <= keep + 1 ? p : `${parts[0]}/…/${parts.slice(-keep).join('/')}`
  }
  const clashes = (shown: string[]) => {
    const seen = new Map<string, number>()
    for (const s of shown) seen.set(s, (seen.get(s) ?? 0) + 1)
    return (i: number) => (seen.get(shown[i]) ?? 0) > 1
  }
  let shown = paths.map((p) => shorten(p, 1))
  const once = clashes(shown)
  shown = shown.map((s, i) => (once(i) ? shorten(paths[i], 2) : s))
  const twice = clashes(shown)
  return shown.map((s, i) => (twice(i) ? paths[i] : s))
}

/**
 * One event of the report's timeline. Only what the block says — no event or
 * hour is made up: `at` is null when the block has no time for it (a progress
 * line that is not in `progressLog`: written by a CLI before 2.32.0, which kept
 * the text, not when it came).
 */
export interface AgentThreadEvent {
  kind: 'started' | 'progress' | 'question' | 'failed' | 'finished' | 'interrupted' | 'noSignal'
  /** Epoch ms, or null: no time to show. */
  at: number | null
  /** progress / question / fail reason, as the agent wrote it. */
  text: string | null
  /** Where the task is now: its dot takes the state's colour. At most one. */
  now: boolean
}

export interface AgentThread {
  events: AgentThreadEvent[]
  /** The facts no event carries, for the one-line strip under the timeline. */
  leftover: { branch: string | null; commits: number | null; filesChanged: number | null }
}

/**
 * The report's timeline for a task in `displayState`: started (with its
 * branch), everything the agent reported in this attempt — each report of
 * `progressLog`, at its time — while it works or once it is through with it
 * (not queued again, nor in a state this version does not know: that is an
 * earlier attempt's), what it is doing now if the log does not say it (a CLI
 * before 2.32.0: without a time, only while it is live), its question (waiting:
 * at `askedAt`, the time of its `task ask`; none from a CLI before 2.32.0), why
 * it failed, finished (with commits and files), interrupted, no signal. There
 * is no "queued at" event: the block has no time for that (`createdAt` is when
 * the CLI first wrote the block, often at the start). Log entries from before
 * `startedAt` are an earlier attempt's (an older CLI's claim does not clear the
 * key): left out. A report is "now" only while the agent runs.
 */
export function agentThread(meta: Readonly<Record<string, string>>, displayState: string, facts: AgentFacts): AgentThread {
  const events: AgentThreadEvent[] = []
  const text = (v: string | undefined) => v?.trim() || null
  const since = (ms: number) => facts.startedAt === null || ms >= facts.startedAt
  if (facts.startedAt !== null) events.push({ kind: 'started', at: facts.startedAt, text: null, now: false })
  let lastSaid: string | null = null
  if (AGENT_THREAD_HISTORY_STATES.includes(displayState)) {
    for (const entry of agentProgressLog(meta)) {
      const at = Date.parse(entry.at)
      if (!since(at) || !entry.text) continue
      events.push({ kind: 'progress', at, text: entry.text, now: false })
      lastSaid = entry.text
    }
  }
  // The log says what the agent is doing, unless its line is another one (a report of a CLI
  // before 2.32.0, which does not log): then that line, with no time. Told apart as the CLI
  // clips the line it logs — never by lastSignal, which the heartbeat of a run moves on.
  const progress = text(meta.progress)
  if (agentIsLive(displayState) && progress && agentProgressLogText(progress) !== lastSaid) {
    events.push({ kind: 'progress', at: null, text: progress, now: false })
  }
  if (displayState === 'waiting') {
    const asked = Date.parse(meta.askedAt ?? '')
    events.push({ kind: 'question', at: Number.isFinite(asked) && since(asked) ? asked : null, text: text(meta.question), now: false })
  }
  if (displayState === 'failed') events.push({ kind: 'failed', at: facts.finishedAt, text: text(meta.failReason), now: false })
  if ((displayState === 'done' || displayState === 'review') && facts.finishedAt !== null) {
    events.push({ kind: 'finished', at: facts.finishedAt, text: null, now: false })
  }
  if (displayState === 'interrupted') events.push({ kind: 'interrupted', at: facts.finishedAt, text: null, now: false })
  if (displayState === AGENT_NO_SIGNAL) events.push({ kind: 'noSignal', at: null, text: null, now: false })
  const last = events[events.length - 1]
  // The start, or a report, is "now" only while the agent runs (with nothing newer to say).
  if (last && ((last.kind !== 'started' && last.kind !== 'progress') || displayState === 'running')) last.now = true
  const started = events.some((e) => e.kind === 'started')
  const finished = events.some((e) => e.kind === 'finished')
  return {
    events,
    leftover: {
      branch: started ? null : facts.branch,
      commits: finished ? null : facts.commits,
      filesChanged: finished ? null : facts.filesChanged,
    },
  }
}

/** More reports (and a question) than this in a timeline → the earlier ones fold. */
export const AGENT_THREAD_FOLD_AFTER = 8
/** …and these many, the latest, stay in sight. */
export const AGENT_THREAD_FOLD_KEEP = 5

export interface AgentThreadFold {
  /** Whether there is a fold to open or close; without one, everything is in `before`. */
  foldable: boolean
  /** What comes before the reports and questions (the start). */
  before: AgentThreadEvent[]
  /** How many of them the fold hides (0 when open). */
  hidden: number
  /** What follows the fold, and where it starts in `events` (for stable keys). */
  after: AgentThreadEvent[]
  afterFrom: number
}

/**
 * A timeline with its earlier reports and questions folded (unless `open`):
 * `before`, then the place of the fold (its button stays there, open or
 * closed), then `after` (the latest reports and questions — all of them when
 * open — and every event that follows). Folds only above
 * AGENT_THREAD_FOLD_AFTER of them, keeping the last AGENT_THREAD_FOLD_KEEP.
 */
export function foldAgentThread(events: readonly AgentThreadEvent[], open: boolean): AgentThreadFold {
  const said = (e: AgentThreadEvent) => e.kind === 'progress' || e.kind === 'question'
  const count = events.filter(said).length
  if (count <= AGENT_THREAD_FOLD_AFTER) return { foldable: false, before: [...events], hidden: 0, after: [], afterFrom: events.length }
  // They come one after the other, right after the start (agentThread).
  const first = events.findIndex(said)
  const hidden = open ? 0 : count - AGENT_THREAD_FOLD_KEEP
  return { foldable: true, before: events.slice(0, first), hidden, after: events.slice(first + hidden), afterFrom: first + hidden }
}

/** Is there anything in `facts` worth a grid? */
export function agentFactsEmpty(facts: AgentFacts): boolean {
  return Object.values(facts).every((v) => v === null)
}

/** A duration in the two largest units that matter: '<1m', '12m', '2h 05m', '3d 4h'. Language-neutral. */
export function formatAgentDuration(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60000)
  if (minutes < 1) return '<1m'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`
  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}

// Maintenance ─ the note's side of the discard by age.

/**
 * id → the state on the task's LINE, over every section of a note. An id on
 * several lines (a sync merge can leave that) keeps a state that is NOT
 * finished if any line has one: the careful reading for a discard.
 */
export function agentLineStates(sections: ReadonlyArray<{ content?: string | null }> | null | undefined): Map<string, string> {
  const states = new Map<string, string>()
  for (const s of sections || []) {
    const content = s.content || ''
    if (!content.includes('🤖')) continue
    for (const task of agentTaskLines(content)) {
      if (!task.marker) continue
      const known = states.get(task.marker.id)
      if (known === undefined || AGENT_FINISHED_STATES.includes(known)) states.set(task.marker.id, task.marker.state)
    }
  }
  return states
}

/**
 * Of the ids main reports as discardable by age (`agent-tasks:read`, judged by
 * the BLOCK's state), the ones this window may really discard: the task's line
 * is in the note and says done / failed too. A task reopened on its line is
 * kept; an id that is on no task line is left to the orphan rule (a week's
 * grace: the line may be in content this window does not hold).
 */
export function confirmedAgentDiscards(
  discardable: readonly string[],
  sections: ReadonlyArray<{ content?: string | null }> | null | undefined,
): string[] {
  if (discardable.length === 0) return []
  const lineStates = agentLineStates(sections)
  return discardable.filter((id) => AGENT_FINISHED_STATES.includes(lineStates.get(id) ?? ''))
}

/**
 * `sections` with the markers of `ids` removed from their task lines — the
 * same array when no line carried any of them (nothing to write).
 */
export function withoutAgentMarkers<T extends { content: string }>(sections: T[], ids: readonly string[]): T[] {
  let changed = false
  const next = sections.map((s) => {
    if (!s.content.includes('🤖')) return s
    let content = s.content
    for (const id of ids) content = setAgentMarkerInContent(content, id, null)
    if (content === s.content) return s
    changed = true
    return { ...s, content }
  })
  return changed ? next : sections
}

/** Does any section of the note mention an agent task? (The cheap test that decides whether a note's reports are loaded at all.) */
export function noteHasAgentMarkers(sections: ReadonlyArray<{ content?: string | null }> | null | undefined): boolean {
  for (const s of sections || []) {
    if ((s.content || '').includes('🤖') && agentIdsIn([s]).size > 0) return true
  }
  return false
}

/** Do these blocks hold a task whose state to show depends on the clock — 'no signal', or 'accepted' that expires? (Only then the minute timer runs.) */
export function hasLiveAgentBlocks(blocks: readonly AgentBlock[]): boolean {
  return blocks.some((b) => AGENT_LIVE_STATES.includes(b.meta.state ?? '')
    || (b.meta.state === 'queued' && parseAgentAccepted(b.meta.accepted) !== null))
}

/**
 * Of the other tasks an accepted one was taken with (`ids`, its acceptance's),
 * the text of one its agent is on right now — running, with a signal — when it
 * is known ("Now on …"); null otherwise. Nothing says the accepted one waits
 * for it: in parallel they all go at once.
 */
export function agentAcceptedNowOn(
  ids: readonly string[],
  ownId: string,
  metaOf: (id: string) => Readonly<Record<string, string>> | null | undefined,
  staleMinutes: number,
  nowMs: number,
): string | null {
  for (const id of ids) {
    const meta = id === ownId ? null : metaOf(id)
    if (!meta || agentDisplayState(meta.state ?? '', meta.lastSignal, staleMinutes, nowMs) !== 'running') continue
    const title = meta.title?.trim()
    if (title) return title
  }
  return null
}

/**
 * Should the maintenance of a note (orphans + discard by age) run now? Not
 * while one is running, not while the note has an edit waiting on its debounce
 * (its content is not what the store holds), and — unless `force`d, when the
 * note is opened — not more often than `minIntervalMs`: a refresh caused by
 * our own write (agent-tasks:changed) must not start another round.
 */
export function agentMaintenanceDue(s: {
  running: boolean
  pendingEdits: boolean
  lastRunAt: number | undefined
  nowMs: number
  minIntervalMs: number
  force: boolean
}): boolean {
  if (s.running || s.pendingEdits) return false
  if (s.force || s.lastRunAt === undefined) return true
  return s.nowMs - s.lastRunAt >= s.minIntervalMs
}
