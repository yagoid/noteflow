import { useId, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { FolderOpen, X } from 'lucide-react'
import { useT } from '../../i18n/useT'
import { tf } from '../../i18n/format'
import {
  AGENT_MODEL_CHOICES,
  abbreviatePathMiddle,
  agentEffortPatch,
  agentModelInput,
  agentRunChoice,
  agentRunChoicePatch,
  agentRunChoicesAvailable,
  agentRunTemplateMissing,
  type AgentModelChoice,
} from '../../lib/agentRun'
import {
  AGENT_EFFORT_LEVELS,
  type AgentBatchMode,
  type AgentEffort,
  type AgentEffortPreset,
  type AgentModelPreset,
} from '../../lib/agentTasks'
import { useAgentTasksStore } from '../../stores/agentTasksStore'
import { useAgentModelDraft } from './useAgentModelDraft'
import './agentTasks.css'

// The settings rows of "Run" (agentTasks.css styles them): what Run opens, how
// several tasks are done, the model and the effort the agent starts with, the
// note's project folder — each the same setting as in Settings → AI, changed
// from here too. The ▾ of the queue bar's Run (AgentQueueBar.tsx) shows them,
// and so does the Run ▾ of the agents view of the brain (components/Brain/agents/),
// which adds "When finished", "Git" and "Reports" (AgentChoiceRow, AgentDiscardRow).

/** The project folder of the editor's note, for "Run": where it is, and how to change or remove it. */
export function AgentFolderRow({ noteId }: { noteId: string }) {
  const t = useT()
  const s = t.editor.agentTask.run
  const state = useAgentTasksStore((st) => st.folders[noteId])
  const pickFolder = useAgentTasksStore((st) => st.pickFolder)
  const clearFolder = useAgentTasksStore((st) => st.clearFolder)
  const folder = state?.folder ?? null
  const missing = !!folder && state?.exists === false
  const report = (err: unknown) => console.error('Failed to change the project folder:', err)
  return (
    <div className="agent-folder" title={s.folderHint}>
      <span className="agent-folder-label">{s.folder}</span>
      <div className="agent-folder-row">
        <FolderOpen size={12} className="agent-folder-icon" aria-hidden />
        {folder ? (
          <span className={`agent-folder-path${missing ? ' is-missing' : ''}`} title={missing ? `${s.folderMissing}: ${folder}` : folder}>
            {abbreviatePathMiddle(folder)}
          </span>
        ) : (
          <span className="agent-folder-path is-empty">{s.noFolder}</span>
        )}
        <button type="button" className="agent-folder-btn" onClick={() => { void pickFolder(noteId).catch(report) }}>
          {folder ? s.changeFolder : s.chooseFolder}
        </button>
        {folder && (
          <button
            type="button"
            className="agent-folder-btn agent-folder-btn--icon"
            title={s.removeFolder}
            aria-label={s.removeFolder}
            onClick={() => { void clearFolder(noteId).catch(report) }}
          >
            <X size={12} aria-hidden />
          </button>
        )}
      </div>
      {missing && <span className="agent-folder-warning" role="status">{s.folderMissing}</span>}
    </div>
  )
}

/**
 * First of the settings rows: what "Run" opens. It is the setting of Settings
 * → AI → Agent tasks → Run with (launch + agent), changed from here too — a
 * native select with its two groups and its names. It only offers what keeps
 * Run offered on this computer (agentRunChoicesAvailable: no terminal in the
 * Microsoft Store build or on Windows without Node.js), so a change does not
 * hide the ▾ it was made from — except on Windows without Node.js while Run is
 * set to an app: main only checks Node.js with a terminal chosen, so the
 * terminal group shows and choosing it hides Run (the ▾ closes). The model and effort rows follow it by
 * themselves. A custom command or link is only written in Settings: with none
 * yet, a line under it says so (Run would fail).
 */
export function AgentRunWithRow() {
  const t = useT()
  const s = t.editor.agentTask.run
  const a = t.settings.ai
  const launch = useAgentTasksStore((st) => st.settings.launch)
  const agent = useAgentTasksStore((st) => st.settings.agent)
  const missing = useAgentTasksStore((st) => agentRunTemplateMissing(st.settings))
  const terminal = useAgentTasksStore((st) => st.runTerminal)
  const node = useAgentTasksStore((st) => st.runNode)
  const setSettings = useAgentTasksStore((st) => st.setSettings)
  const selectId = useId()
  const current = agentRunChoice({ launch, agent })
  const choices = agentRunChoicesAvailable(current, terminal, node)
  const choose = (value: string) => {
    const patch = agentRunChoicePatch(value)
    if (!patch || value === current) return
    void setSettings(patch).catch((err) => console.error('Failed to change what Run opens:', err))
  }
  return (
    <div className="agent-runwith">
      <label className="agent-runwith-label" htmlFor={selectId} title={s.runWithHint}>{s.runWith}</label>
      <select
        id={selectId}
        className="agent-runwith-select"
        title={s.runWithHint}
        value={current}
        onChange={(e) => choose(e.target.value)}
      >
        {choices.terminal.length > 0 && (
          <optgroup label={a.agentRunGroupTerminal}>
            {choices.terminal.map((c) => <option key={c} value={c}>{a.agentRunChoices[c]}</option>)}
          </optgroup>
        )}
        <optgroup label={a.agentRunGroupApp}>
          {choices.app.map((c) => <option key={c} value={c}>{a.agentRunChoices[c]}</option>)}
        </optgroup>
      </select>
      {missing && (
        <span className="agent-runwith-warning" role="status">{missing === 'url' ? s.runWithNoUrl : s.runWithNoCommand}</span>
      )}
    </div>
  )
}

const BATCH_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])

/** One option of a choice row: its value, its words and what it means (the tooltip). */
export interface AgentChoiceOption<V extends string> {
  value: V
  label: string
  hint?: string
}

/**
 * A setting with two (or a few) options, as a quiet label over a track whose
 * chosen option is lifted: "Several tasks" here and, in the agents view of the
 * brain, "When finished" and "Git" too — the same settings as Settings → AI.
 * Radios; the arrows move between them (and choose).
 */
export function AgentChoiceRow<V extends string>({ label, hint, options, value, onChange }: {
  label: string
  hint?: string
  options: readonly AgentChoiceOption<V>[]
  value: V
  onChange: (value: V) => void
}) {
  const choose = (next: V) => { if (next !== value) onChange(next) }
  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (!BATCH_KEYS.has(e.key)) return
    e.preventDefault()
    const at = options.findIndex((o) => o.value === value)
    const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1
    const next = options[(Math.max(0, at) + step + options.length) % options.length].value
    choose(next)
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-mode="${next}"]`)?.focus()
  }
  return (
    <div className="agent-batch">
      <span className="agent-batch-label" title={hint}>{label}</span>
      <div className="agent-batch-switch" role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            tabIndex={value === o.value ? 0 : -1}
            data-mode={o.value}
            className={`agent-batch-option${value === o.value ? ' is-on' : ''}`}
            title={o.hint}
            onClick={() => choose(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * With 2+ queued tasks: how the agent does them — one after another in its
 * session, or one subagent per task at the same time. It is the setting of
 * Settings → AI → Agent tasks → Several tasks (agentTasks.batchMode), changed
 * from here too: it decides the prompt that is copied and what Run sends.
 */
export function AgentBatchRow() {
  const t = useT()
  const s = t.editor.agentTask.run
  const mode = useAgentTasksStore((st) => st.settings.batchMode)
  const setSettings = useAgentTasksStore((st) => st.setSettings)
  return (
    <AgentChoiceRow<AgentBatchMode>
      label={s.batch}
      hint={s.batchHint}
      options={[
        { value: 'sequential', label: s.batchSequential, hint: s.batchSequentialHint },
        { value: 'parallel', label: s.batchParallel, hint: s.batchParallelHint },
      ]}
      value={mode}
      onChange={(batchMode) => {
        void setSettings({ batchMode }).catch((err) => console.error('Failed to change how several tasks are run:', err))
      }}
    />
  )
}

/**
 * Run in a terminal with an agent that takes a model: which one it starts with.
 * It is the setting of Settings → AI → Agent tasks → Model (agentTasks.models,
 * this agent's), changed from here too. A field — any name the agent knows —
 * written on blur / Enter — and when the menu closes with it typed (a press on
 * Run, Escape: useAgentModelDraft); under it, the agent's documented models
 * (AGENT_MODEL_CHOICES) as one-click words, in two lines: "Default" (which
 * empties it) and the aliases that follow the newest model, then the fixed
 * versions. The stored model marks its word; any other text marks none. A
 * name `--model` would refuse stays in the field with a warning and is never
 * written.
 */
export function AgentModelRow({ agent }: { agent: AgentModelPreset }) {
  const t = useT()
  const s = t.editor.agentTask.run
  const { value, invalid, setDraft, commit, save } = useAgentModelDraft(agent)
  const inputId = useId()
  const name = s.agents[agent]
  const choices = AGENT_MODEL_CHOICES[agent]
  const chosen = invalid ? null : agentModelInput(value)
  const pick = (id: string, label: ReactNode, hint: string | undefined, aria?: string) => {
    const on = chosen === id
    return (
      <button
        key={id || 'default'}
        type="button"
        className={`agent-model-pick${on ? ' is-on' : ''}`}
        aria-pressed={on}
        aria-label={aria}
        title={hint}
        onClick={() => save(id)}
      >
        {label}
      </button>
    )
  }
  const choice = (c: AgentModelChoice) => c.latest
    ? pick(
      c.id,
      <>{c.name}<span className="agent-model-pick-tag">{s.modelLatestTag}</span></>,
      tf(s.modelLatestHint, { name: c.name, agent: name }),
      tf(s.modelLatest, { name: c.name }),
    )
    : pick(c.id, c.name, `${c.id} · ${s.modelFixedHint}`)
  const fixed = choices.filter((c) => !c.latest)
  return (
    <div className="agent-model">
      <label className="agent-model-label" htmlFor={inputId} title={tf(s.modelHint, { agent: name })}>
        {s.model}
        <span className="agent-model-agent"> · {name}</span>
      </label>
      <input
        id={inputId}
        type="text"
        className="agent-model-input"
        spellCheck={false}
        autoComplete="off"
        maxLength={100}
        aria-invalid={invalid}
        placeholder={s.modelPlaceholder}
        value={value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
        }}
      />
      {invalid && <span className="agent-model-warning" role="status">{s.modelInvalid}</span>}
      {choices.length > 0 && (
        <div className="agent-model-picks">
          <div className="agent-model-pick-line" role="group" aria-label={s.model}>
            {pick('', s.modelDefault, undefined)}
            {choices.filter((c) => c.latest).map(choice)}
          </div>
          {fixed.length > 0 && (
            <div className="agent-model-pick-line" role="group" aria-label={s.modelFixed}>
              {fixed.map(choice)}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** "Default" and the levels, lowest first: the radios of the effort row. */
const EFFORT_OPTIONS: readonly (AgentEffort | null)[] = [null, ...AGENT_EFFORT_LEVELS]

/**
 * Run in a terminal with Claude Code: how hard it thinks (its `--effort`). It
 * is the setting of Settings → AI → Agent tasks → Effort (agentTasks.efforts),
 * changed from here too — written on the click, nothing to type. The levels
 * are ordinal, so they read as a scale: "Default", then five bars that rise,
 * filled up to the chosen one; the level's name is said on the line above
 * (and, while the pointer or the focus is on a bar, the one it would choose).
 * Six radios; the arrows move between them.
 */
export function AgentEffortRow({ agent }: { agent: AgentEffortPreset }) {
  const t = useT()
  const s = t.editor.agentTask.run
  const stored = useAgentTasksStore((st) => st.settings.efforts[agent] ?? null)
  const setSettings = useAgentTasksStore((st) => st.setSettings)
  // The option under the pointer / the focus: the line above names it.
  const [preview, setPreview] = useState<AgentEffort | null | undefined>(undefined)
  const shown = preview === undefined ? stored : preview
  const rank = (level: AgentEffort | null) => (level === null ? 0 : AGENT_EFFORT_LEVELS.indexOf(level) + 1)
  const optionLabel = (level: AgentEffort | null) => (level === null ? s.effortDefault : s.effortLevels[level])
  const choose = (level: AgentEffort | null) => {
    if (level === stored) return
    void setSettings(agentEffortPatch(agent, level)).catch((err) => console.error('Failed to change the agent effort:', err))
  }
  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (!BATCH_KEYS.has(e.key)) return
    e.preventDefault()
    const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1
    const at = Math.min(EFFORT_OPTIONS.length - 1, Math.max(0, EFFORT_OPTIONS.indexOf(stored) + step))
    const next = EFFORT_OPTIONS[at]
    choose(next)
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-effort="${next ?? 'default'}"]`)?.focus()
  }
  return (
    <div className="agent-effort">
      <div className="agent-effort-head" title={tf(s.effortHint, { agent: s.agents[agent] })}>
        <span className="agent-model-label">
          {s.effort}
          <span className="agent-model-agent"> · {s.agents[agent]}</span>
        </span>
        <span className={`agent-effort-value${shown === null ? ' is-default' : ''}`} aria-hidden>{optionLabel(shown)}</span>
      </div>
      <div
        className="agent-effort-scale"
        role="radiogroup"
        aria-label={s.effort}
        onKeyDown={onKeyDown}
        onMouseLeave={() => setPreview(undefined)}
      >
        {EFFORT_OPTIONS.map((level) => {
          const on = level === stored
          const filled = level !== null && stored !== null && rank(level) <= rank(stored)
          const previewed = level !== null && preview !== undefined && preview !== null && rank(level) <= rank(preview)
          return (
            <button
              key={level ?? 'default'}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={optionLabel(level)}
              tabIndex={on ? 0 : -1}
              data-effort={level ?? 'default'}
              className={level === null
                ? `agent-model-pick agent-effort-default${on ? ' is-on' : ''}`
                : `agent-effort-step${filled ? ' is-filled' : ''}${previewed ? ' is-preview' : ''}`}
              title={level === null ? undefined : optionLabel(level)}
              onClick={() => choose(level)}
              onMouseEnter={() => setPreview(level)}
              onFocus={() => setPreview(level)}
              onBlur={() => setPreview(undefined)}
            >
              {level === null ? s.effortDefault : <span className="agent-effort-bar" style={{ height: `${4 + rank(level) * 3}px` }} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/**
 * How many days the reports of finished tasks are kept (agentTasks.discardAfterDays;
 * 0 = never): the setting of Settings → AI → Agent tasks → Discard reports, changed
 * from here too. A number field written on blur / Enter.
 */
export function AgentDiscardRow() {
  const t = useT()
  const a = t.settings.ai
  const days = useAgentTasksStore((st) => st.settings.discardAfterDays)
  const setSettings = useAgentTasksStore((st) => st.setSettings)
  const [draft, setDraft] = useState<string | null>(null)
  const inputId = useId()
  const commit = () => {
    if (draft === null) return
    const next = Math.min(3650, Math.max(0, Math.round(Number(draft))))
    setDraft(null)
    if (draft.trim() !== '' && Number.isFinite(next) && next !== days) {
      void setSettings({ discardAfterDays: next }).catch((err) => console.error('Failed to change when reports are discarded:', err))
    }
  }
  const shown = draft ?? String(days)
  return (
    <div className="agent-batch agent-discard">
      <label className="agent-batch-label" htmlFor={inputId} title={a.agentDiscardHint}>{a.agentDiscard}</label>
      <span className="agent-discard-field">
        <input
          id={inputId}
          type="number"
          min={0}
          max={3650}
          step={1}
          inputMode="numeric"
          className="agent-model-input agent-discard-input"
          value={shown}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
        />
        <span className="agent-discard-unit">{shown.trim() === '0' ? a.agentDiscardNever : a.agentDiscardDays}</span>
      </span>
    </div>
  )
}
