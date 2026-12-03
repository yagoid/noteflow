import { useEffect, useId, useState } from 'react'
import { useAgentTasksStore } from '../../stores/agentTasksStore'
import { useT } from '../../i18n/useT'
import { tf } from '../../i18n/format'
import {
  AGENT_MODEL_CHOICES,
  AGENT_RUN_APP_CHOICES,
  AGENT_RUN_TERMINAL_CHOICES,
  agentEffortPatch,
  agentEffortPreset,
  agentModelPreset,
  agentRunChoice,
  agentRunChoicePatch,
} from '../../lib/agentRun'
import { AGENT_EFFORT_LEVELS, isAgentEffort, type AgentEffortPreset, type AgentModelPreset } from '../../lib/agentTasks'
import { useAgentModelDraft } from '../Editor/useAgentModelDraft'
import { SettingsSegmented, SettingsToggle } from './ui'
import { AGENT_FIELD, AgentNote, AgentSettingRow, AgentSettingsGroup } from './agentRows'
import { AgentRemoteHostRows, AgentRemoteRequesterRows } from './AgentRemoteRows'

/**
 * Settings → Agent tasks (checklist tasks handed to external AI agents). On top, what the
 * feature is and its switch: local, per device, off by default, and independent of the app's
 * own AI. While it is off nothing of the feature shows in the app (a task that already carries
 * a marker, arrived by sync, still shows its state) and this panel shows only that switch and
 * what it brings. While it is on, its options in three groups — how tasks run, what happens
 * when an agent finishes, other computers. The CLI reads "when finished" and "git commit" from
 * the same settings ("several tasks" reaches `noteflow run` as its --parallel flag, "model" as
 * its --model, "effort" as its --effort).
 */
export function AgentsPanel() {
  const t = useT()
  const a = t.settings.agents
  const loaded = useAgentTasksStore((s) => s.settingsLoaded)
  const enabled = useAgentTasksStore((s) => s.settings.enabled)
  const ensureLoaded = useAgentTasksStore((s) => s.ensureLoaded)
  const setSettings = useAgentTasksStore((s) => s.setSettings)

  useEffect(() => { void ensureLoaded() }, [ensureLoaded])

  return (
    <div className="settings-rows space-y-6">
      <section className="flex items-start justify-between gap-4">
        <div className="min-w-0 max-w-[560px]">
          <p className="text-xs font-mono text-text leading-relaxed">{a.intro}</p>
          <p className="mt-1 text-[11px] font-mono text-text-muted">{a.scope}</p>
          {loaded && !enabled && (
            <p className="mt-3 text-[11px] font-mono text-text-muted leading-relaxed">{a.whatTurnsOn}</p>
          )}
        </div>
        <SettingsToggle
          on={enabled}
          disabled={!loaded}
          title={enabled ? a.disable : a.enable}
          onToggle={() => void setSettings({ enabled: !enabled })}
        />
      </section>

      {loaded && enabled && (
        <>
          <AgentSettingsGroup title={a.groupRun}>
            <RunRows />
          </AgentSettingsGroup>

          <AgentSettingsGroup title={a.groupFinish}>
            <FinishRows />
          </AgentSettingsGroup>

          {/* "Run on another computer": this computer as a host, and the computers it can ask. */}
          <AgentSettingsGroup title={a.groupRemote} hint={a.groupRemoteHint}>
            <AgentRemoteHostRows />
            <AgentRemoteRequesterRows />
          </AgentSettingsGroup>
        </>
      )}
    </div>
  )
}

const SELECT = `${AGENT_FIELD} max-w-[190px]`

/**
 * "How tasks run": what the Run button next to the tasks launches — an agent CLI in a terminal
 * (through `noteflow run`, which reads `agent` / `agentCommand` from the same settings) or a
 * desktop app through a link —, the model and effort it starts with, and how it does several
 * tasks. The custom command and the custom link are plain text fields, written on blur / Enter;
 * the link is checked by main (the same check it makes before opening it).
 */
function RunRows() {
  const t = useT()
  const a = t.settings.agents
  const settings = useAgentTasksStore((s) => s.settings)
  const setSettings = useAgentTasksStore((s) => s.setSettings)
  const terminal = useAgentTasksStore((s) => s.runTerminal)
  const node = useAgentTasksStore((s) => s.runNode)
  const [commandDraft, setCommandDraft] = useState<string | null>(null)
  const [urlDraft, setUrlDraft] = useState<string | null>(null)
  // What main said about a link (the one it was asked about): a link not checked yet shows no warning.
  const [urlCheck, setUrlCheck] = useState<{ url: string; ok: boolean } | null>(null)

  const url = settings.agentUrl
  useEffect(() => {
    if (settings.launch !== 'custom-url' || !url) return
    let cancelled = false
    void window.noteflow.agentRunCheckUrl(url).then((ok) => { if (!cancelled) setUrlCheck({ url, ok }) }, () => undefined)
    return () => { cancelled = true }
  }, [settings.launch, url])
  const urlValid = !url || urlCheck?.url !== url || urlCheck.ok
  // The model: only for a terminal agent that takes one (not a desktop app, a custom command or OpenCode).
  const modelAgent = agentModelPreset(settings)
  // The effort: only Claude Code in a terminal.
  const effortAgent = agentEffortPreset(settings)
  const inTerminal = settings.launch === 'terminal'

  const commit = (key: 'agentCommand' | 'agentUrl', draft: string | null, clear: () => void) => {
    if (draft === null) return
    clear()
    if (draft.trim() !== settings[key]) void setSettings({ [key]: draft.trim() })
  }

  return (
    <>
      <AgentSettingRow
        label={a.runWith}
        hint={a.runWithHint}
        control={
          <select
            aria-label={a.runWith}
            value={agentRunChoice(settings)}
            onChange={(e) => {
              const patch = agentRunChoicePatch(e.target.value)
              if (patch) void setSettings(patch)
            }}
            className={SELECT}
          >
            <optgroup label={a.runGroupTerminal}>
              {AGENT_RUN_TERMINAL_CHOICES.map((c) => <option key={c} value={c}>{a.runChoices[c]}</option>)}
            </optgroup>
            <optgroup label={a.runGroupApp}>
              {AGENT_RUN_APP_CHOICES.map((c) => <option key={c} value={c}>{a.runChoices[c]}</option>)}
            </optgroup>
          </select>
        }
      >
        {/* Why Run is not offered with this choice on this computer, or what it needs. */}
        {inTerminal && terminal === false && <AgentNote warn>{a.runStore}</AgentNote>}
        {inTerminal && terminal === true && node === false && <AgentNote warn>{a.runNoNode}</AgentNote>}
        {settings.launch === 'opencode-app' && <AgentNote>{a.runOpenCodeApp}</AgentNote>}
      </AgentSettingRow>

      {inTerminal && settings.agent === 'custom' && (
        <AgentSettingRow label={a.runCommand} hint={a.runCommandHint}>
          <input
            type="text"
            spellCheck={false}
            maxLength={2000}
            aria-label={a.runCommand}
            placeholder={a.runCommandPlaceholder}
            value={commandDraft ?? settings.agentCommand}
            onChange={(e) => setCommandDraft(e.target.value)}
            onBlur={() => commit('agentCommand', commandDraft, () => setCommandDraft(null))}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
            className={`w-full ${AGENT_FIELD}`}
          />
          <AgentNote>{a.runApprovalNote}</AgentNote>
        </AgentSettingRow>
      )}

      {settings.launch === 'custom-url' && (
        <AgentSettingRow label={a.runUrl} hint={a.runUrlHint} warning={urlValid ? undefined : a.runUrlInvalid}>
          <input
            type="text"
            spellCheck={false}
            maxLength={2000}
            aria-label={a.runUrl}
            aria-invalid={!urlValid}
            placeholder={a.runUrlPlaceholder}
            value={urlDraft ?? settings.agentUrl}
            onChange={(e) => setUrlDraft(e.target.value)}
            onBlur={() => commit('agentUrl', urlDraft, () => setUrlDraft(null))}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
            className={`w-full ${AGENT_FIELD} ${urlValid ? '' : 'border-yellow-400/70'}`}
          />
          <AgentNote>{a.runUrlPrivacy}</AgentNote>
          <AgentNote>{a.runApprovalNote}</AgentNote>
        </AgentSettingRow>
      )}

      {modelAgent && <ModelRow key={modelAgent} agent={modelAgent} />}
      {effortAgent && <EffortRow agent={effortAgent} />}

      <AgentSettingRow
        label={a.batch}
        hint={a.batchHint}
        control={
          <SettingsSegmented
            label={a.batch}
            options={[
              { value: 'sequential', label: a.batchSequential },
              { value: 'parallel', label: a.batchParallel },
            ]}
            value={settings.batchMode}
            onChange={(batchMode) => void setSettings({ batchMode })}
          />
        }
      />
    </>
  )
}

/**
 * "Model": the model the chosen terminal agent starts with (agentTasks.models, one per agent —
 * `noteflow run --model`). A text field with the agent's documented models as suggestions
 * (AGENT_MODEL_CHOICES: the id, with its readable name — "Opus (latest)", "Opus 5.5");
 * empty = the agent's own default. Written on blur / Enter, and when Settings closes with it
 * typed (useAgentModelDraft); a name `--model` would refuse is kept as a draft with a warning,
 * never written.
 */
function ModelRow({ agent }: { agent: AgentModelPreset }) {
  const t = useT()
  const a = t.settings.agents
  const { value, invalid, setDraft, commit } = useAgentModelDraft(agent)
  const listId = useId()
  const run = t.editor.agentTask.run
  const suggestions = AGENT_MODEL_CHOICES[agent]
  return (
    <AgentSettingRow
      label={a.model}
      hint={tf(a.modelHint, { agent: a.runChoices[`terminal:${agent}`] })}
      warning={invalid ? a.modelInvalid : undefined}
      control={
        <>
          <input
            type="text"
            spellCheck={false}
            autoComplete="off"
            maxLength={100}
            aria-label={a.model}
            aria-invalid={invalid}
            placeholder={a.modelPlaceholder}
            list={suggestions.length > 0 ? listId : undefined}
            value={value}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
            className={`w-[150px] ${AGENT_FIELD} ${invalid ? 'border-yellow-400/70' : ''}`}
          />
          {suggestions.length > 0 && (
            <datalist id={listId}>
              {suggestions.map((c) => <option key={c.id} value={c.id} label={c.latest ? tf(run.modelLatest, { name: c.name }) : c.name} />)}
            </datalist>
          )}
        </>
      }
    />
  )
}

/**
 * "Effort": how hard Claude Code thinks when Run starts it (agentTasks.efforts — `noteflow run
 * --effort`). A closed list, so a select: the agent's default, then the levels lowest first.
 * Written on change.
 */
function EffortRow({ agent }: { agent: AgentEffortPreset }) {
  const t = useT()
  const a = t.settings.agents
  const run = t.editor.agentTask.run
  const stored = useAgentTasksStore((s) => s.settings.efforts[agent] ?? '')
  const setSettings = useAgentTasksStore((s) => s.setSettings)
  return (
    <AgentSettingRow
      label={a.effort}
      hint={tf(a.effortHint, { agent: a.runChoices[`terminal:${agent}`] })}
      control={
        <select
          aria-label={a.effort}
          value={stored}
          onChange={(e) => {
            const value = e.target.value
            void setSettings(agentEffortPatch(agent, isAgentEffort(value) ? value : null))
          }}
          className={SELECT}
        >
          <option value="">{run.effortDefault}</option>
          {AGENT_EFFORT_LEVELS.map((level) => <option key={level} value={level}>{run.effortLevels[level]}</option>)}
        </select>
      }
    />
  )
}

/** "When an agent finishes": the task (checked off or left for review), git, and its report. */
function FinishRows() {
  const t = useT()
  const a = t.settings.agents
  const settings = useAgentTasksStore((s) => s.settings)
  const setSettings = useAgentTasksStore((s) => s.setSettings)
  // The days field keeps a draft while it has the focus: written on blur / Enter.
  const [daysDraft, setDaysDraft] = useState<string | null>(null)

  const commitDays = () => {
    if (daysDraft === null) return
    const days = Math.min(3650, Math.max(0, Math.round(Number(daysDraft))))
    setDaysDraft(null)
    if (daysDraft.trim() !== '' && Number.isFinite(days) && days !== settings.discardAfterDays) {
      void setSettings({ discardAfterDays: days })
    }
  }
  const days = daysDraft ?? String(settings.discardAfterDays)

  return (
    <>
      <AgentSettingRow
        label={a.onFinishTask}
        hint={a.onFinishTaskHint}
        control={
          <SettingsSegmented
            label={a.onFinish}
            options={[
              { value: 'review', label: a.onFinishReview },
              { value: 'check', label: a.onFinishCheck },
            ]}
            value={settings.onFinish}
            onChange={(onFinish) => void setSettings({ onFinish })}
          />
        }
      />

      <AgentSettingRow
        label={a.commit}
        hint={a.commitHint}
        control={
          <SettingsSegmented
            label={a.commit}
            options={[
              { value: 'no', label: a.commitNo },
              { value: 'yes', label: a.commitYes },
            ]}
            value={settings.commit ? 'yes' : 'no'}
            onChange={(v) => void setSettings({ commit: v === 'yes' })}
          />
        }
      />

      <AgentSettingRow
        label={a.discard}
        hint={a.discardHint}
        control={
          <label className="flex items-center gap-2 text-[11px] font-mono text-text-muted">
            <input
              type="number"
              min={0}
              max={3650}
              step={1}
              inputMode="numeric"
              aria-label={a.discard}
              value={days}
              onChange={(e) => setDaysDraft(e.target.value)}
              onBlur={commitDays}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
              className={`w-16 text-right tabular-nums ${AGENT_FIELD}`}
            />
            <span className="w-10">{days.trim() === '0' ? a.discardNever : a.discardDays}</span>
          </label>
        }
      />
    </>
  )
}
