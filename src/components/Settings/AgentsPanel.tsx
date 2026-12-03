import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useAgentTasksStore } from '../../stores/agentTasksStore'
import { useAgentRemoteStore } from '../../stores/agentRemoteStore'
import { getWindowRole } from '../../stores/notesStore'
import { useT } from '../../i18n/useT'
import { plural, tf } from '../../i18n/format'
import {
  AGENT_MODEL_CHOICES,
  AGENT_RUN_APP_CHOICES,
  AGENT_RUN_TERMINAL_CHOICES,
  agentEffortPatch,
  agentEffortPreset,
  agentModelPreset,
  agentModelShown,
  agentRunChoice,
  agentRunChoicePatch,
} from '../../lib/agentRun'
import { AGENT_EFFORT_LEVELS, isAgentEffort, type AgentEffortPreset, type AgentModelPreset } from '../../lib/agentTasks'
import { openAgentsView } from '../Brain/agents/openInAgentsView'
import { useAgentModelDraft } from '../Editor/useAgentModelDraft'
import { PRIMARY_BUTTON } from './planOffersShared'
import { SettingsListSection, SettingsRow, SettingsSegmented, SettingsToggle, StatusBadge } from './ui'
import { AGENT_FIELD, AgentNote } from './agentRows'
import { AgentRemoteHostRows, AgentRemoteRequesterRow } from './AgentRemoteRows'
import { AgentsMap, type AgentsMapTarget } from './AgentsMap'

/**
 * Settings → Agent tasks (checklist tasks handed to external AI agents), as the prototype
 * "A2 · Circuit + lists" chosen on 2026-12-03 — the shape of Settings → Sync's overview:
 *   - a status card: the feature's switch (local, per device, off by default, independent of
 *     the app's own AI), its title and a badge (Ready / Run unavailable / Off), one line of
 *     facts, "Open agents view" while it is on, and the diagram of what Run does (AgentsMap,
 *     whose nodes go to their list);
 *   - while it is on, the options in three lists without icons — Run, When finished, Other
 *     computers —, each row with a line that says what the chosen value does;
 *   - while it is off, only a line under the card with what turning it on brings. Nothing of
 *     the feature shows in the app then (a task that already carries a marker, arrived by sync,
 *     still shows its state).
 * The CLI reads "when finished" and "git commit" from the same settings ("several tasks"
 * reaches `noteflow run` as its --parallel flag, "model" as its --model, "effort" as its --effort).
 */
export function AgentsPanel({ onClose }: { onClose: () => void }) {
  const t = useT()
  const a = t.settings.agents
  const m = a.map
  const loaded = useAgentTasksStore((s) => s.settingsLoaded)
  const settings = useAgentTasksStore((s) => s.settings)
  const terminal = useAgentTasksStore((s) => s.runTerminal)
  const node = useAgentTasksStore((s) => s.runNode)
  const ensureLoaded = useAgentTasksStore((s) => s.ensureLoaded)
  const setSettings = useAgentTasksStore((s) => s.setSettings)
  const remoteInfo = useAgentRemoteStore((s) => s.info)
  const remoteHosts = useAgentRemoteStore((s) => s.hosts)
  const ensureRemoteLoaded = useAgentRemoteStore((s) => s.ensureLoaded)
  const runRef = useRef<HTMLDivElement>(null)
  const finishRef = useRef<HTMLDivElement>(null)
  const remoteRef = useRef<HTMLDivElement>(null)

  const on = loaded && settings.enabled
  useEffect(() => { void ensureLoaded() }, [ensureLoaded])
  useEffect(() => { if (on) void ensureRemoteLoaded() }, [on, ensureRemoteLoaded])

  // What Run opens, and why it can't be used on this computer with that (the notes under Run with say it too).
  const inTerminal = settings.launch === 'terminal'
  const blocked: 'store' | 'node' | null = !inTerminal ? null
    : terminal === false ? 'store'
    : terminal === true && node === false ? 'node'
    : null
  const agent = a.runChoices[agentRunChoice(settings)]

  const badge = !loaded ? null
    : !on ? <StatusBadge tone="neutral" dot>{a.badgeOff}</StatusBadge>
    : blocked ? <StatusBadge tone="warn" dot>{a.badgeUnavailable}</StatusBadge>
    : <StatusBadge tone="ok" dot>{a.badgeReady}</StatusBadge>
  const facts = !loaded ? t.common.loading
    : !on ? a.intro
    : [
      blocked === 'store' ? a.factsStore
        : blocked === 'node' ? a.factsNoNode
        : tf(inTerminal ? a.factsTerminal : a.factsApp, { agent }),
      a.thisDeviceOnly,
    ].join(' · ')

  // The diagram's lines: the agent's (kind · model · effort), when finished, other computers.
  const modelAgent = agentModelPreset(settings)
  const model = modelAgent ? settings.models[modelAgent] : undefined
  const effortAgent = agentEffortPreset(settings)
  const effort = effortAgent ? settings.efforts[effortAgent] : undefined
  const agentDetail = [
    inTerminal ? m.terminal : m.app,
    modelAgent && model ? agentModelShown(modelAgent, model) : null,
    effort ? t.editor.agentTask.run.effortLevels[effort].toLowerCase() : null,
  ].filter(Boolean).join(' · ')
  const finishDetail = `${settings.onFinish === 'check' ? m.checkedOff : m.toReview} · ${settings.commit ? m.commit : m.noCommit}`
  // This computer runs requests only where Run in a terminal is possible (AgentRemoteHostRows).
  const hosting = on && terminal === true && remoteInfo?.enabled === true
  const asking = on && remoteHosts.length > 0
  const remoteDetail = hosting ? plural(m.receives, remoteInfo?.pairs.length ?? 0)
    : asking ? tf(m.asks, { hosts: remoteHosts.map((h) => h.name).join(', ') })
    : m.none

  const jump = (target: AgentsMapTarget) => {
    const el = (target === 'run' ? runRef : target === 'finish' ? finishRef : remoteRef).current
    if (!el) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
    // A brief tint of the list (none with reduced motion: agents-flash, index.css), restarted on each jump.
    el.classList.remove('agents-flash')
    void el.offsetWidth
    el.classList.add('agents-flash')
  }

  const openView = () => {
    openAgentsView()
    onClose()
  }

  return (
    <div className="flex flex-col gap-5">
      {/* ── Status card + diagram ── */}
      <section className="flex flex-col gap-3 p-4 rounded-xl border border-solid border-border bg-surface-0">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
          <SettingsToggle
            on={on}
            disabled={!loaded}
            title={on ? a.disable : a.enable}
            onToggle={() => void setSettings({ enabled: !on })}
          />
          <div className="flex-1 min-w-[200px] flex flex-col gap-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[13px] font-mono font-semibold text-text truncate">{t.settings.nav.agents}</span>
              {badge}
            </div>
            <div className="text-[11px] font-mono text-text-muted leading-normal">{facts}</div>
          </div>
          {/* The agents view lives in the main window's brain view. */}
          {on && getWindowRole() === 'main' && (
            <button type="button" onClick={openView} className={`${PRIMARY_BUTTON} flex-shrink-0 whitespace-nowrap`}>
              {a.openView}
            </button>
          )}
        </div>

        <AgentsMap
          on={on}
          blocked={on && blocked ? (blocked === 'node' ? m.needsNode : m.noTerminal) : null}
          agent={agent}
          inTerminal={inTerminal}
          agentDetail={agentDetail}
          parallel={settings.batchMode === 'parallel'}
          finishDetail={finishDetail}
          checkOff={settings.onFinish === 'check'}
          remoteActive={hosting || asking}
          remoteHost={hosting}
          remoteDetail={remoteDetail}
          remoteUnattended={hosting && remoteInfo?.permissions === 'all'}
          onJump={jump}
        />
      </section>

      {loaded && !on && (
        <p className="px-0.5 max-w-[560px] text-[11px] font-mono text-text-muted leading-relaxed">
          {a.whatTurnsOn} {a.scope}
        </p>
      )}

      {on && (
        <>
          <JumpTarget targetRef={runRef}>
            <SettingsListSection title={a.groupRun} summary={agent}>
              <RunRows />
            </SettingsListSection>
          </JumpTarget>

          <JumpTarget targetRef={finishRef}>
            <SettingsListSection title={a.groupFinish}>
              <FinishRows />
            </SettingsListSection>
          </JumpTarget>

          {/* "Run on another computer": this computer as a host, and the computers it can ask. */}
          <JumpTarget targetRef={remoteRef}>
            <SettingsListSection title={a.groupRemote}>
              <AgentRemoteHostRows />
              <AgentRemoteRequesterRow />
            </SettingsListSection>
          </JumpTarget>
        </>
      )}
    </div>
  )
}

/** Where a node of the diagram scrolls to (and tints for a moment). */
function JumpTarget({ targetRef, children }: { targetRef: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  return (
    <div ref={targetRef} className="scroll-mt-3 rounded-[10px]" onAnimationEnd={(e) => { if (e.target === e.currentTarget) e.currentTarget.classList.remove('agents-flash') }}>
      {children}
    </div>
  )
}

const SELECT = `${AGENT_FIELD} max-w-[190px]`

/**
 * The "Run" list: what the Run button next to the tasks launches — an agent CLI in a terminal
 * (through `noteflow run`, which reads `agent` / `agentCommand` from the same settings) or a
 * desktop app through a link —, the model and effort it starts with, and how it does several
 * tasks. Under Run with: why Run can't be used here (Store build, no Node.js), what OpenCode's
 * app needs, and the custom command / link fields — plain text, written on blur / Enter; the
 * link is checked by main (the same check it makes before opening it).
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

  const customCommand = inTerminal && settings.agent === 'custom'
  const customUrl = settings.launch === 'custom-url'
  const storeBlocked = inTerminal && terminal === false
  const nodeBlocked = inTerminal && terminal === true && node === false
  const openCodeApp = settings.launch === 'opencode-app'

  return (
    <>
      <SettingsRow
        title={a.runWith}
        description={inTerminal ? a.runWithTerminal : a.runWithApp}
        action={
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
        {(storeBlocked || nodeBlocked || openCodeApp || customCommand || customUrl) && (
          <>
            {/* Why Run is not offered with this choice on this computer, or what it needs. */}
            {storeBlocked && <AgentNote warn>{a.runStore}</AgentNote>}
            {nodeBlocked && <AgentNote warn>{a.runNoNode}</AgentNote>}
            {openCodeApp && <AgentNote>{a.runOpenCodeApp}</AgentNote>}

            {customCommand && (
              <>
                <AgentNote>{a.runCommandHint}</AgentNote>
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
              </>
            )}

            {customUrl && (
              <>
                <AgentNote>{a.runUrlHint}</AgentNote>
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
                {!urlValid && <AgentNote warn>{a.runUrlInvalid}</AgentNote>}
                <AgentNote>{a.runUrlPrivacy}</AgentNote>
                <AgentNote>{a.runApprovalNote}</AgentNote>
              </>
            )}
          </>
        )}
      </SettingsRow>

      {modelAgent && <ModelRow key={modelAgent} agent={modelAgent} />}
      {effortAgent && <EffortRow agent={effortAgent} />}

      <SettingsRow
        title={a.batch}
        description={settings.batchMode === 'parallel' ? a.batchParallelDesc : a.batchSequentialDesc}
        action={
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
 * never written. The row's line says the model stored.
 */
function ModelRow({ agent }: { agent: AgentModelPreset }) {
  const t = useT()
  const a = t.settings.agents
  const { value, invalid, setDraft, commit } = useAgentModelDraft(agent)
  const stored = useAgentTasksStore((s) => s.settings.models[agent] ?? '')
  const listId = useId()
  const run = t.editor.agentTask.run
  const suggestions = AGENT_MODEL_CHOICES[agent]
  const name = a.runChoices[`terminal:${agent}`]
  return (
    <SettingsRow
      title={a.model}
      description={stored ? tf(a.modelChosen, { agent: name, model: agentModelShown(agent, stored) }) : tf(a.modelDefault, { agent: name })}
      action={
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
    >
      {invalid && <AgentNote warn>{a.modelInvalid}</AgentNote>}
    </SettingsRow>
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
    <SettingsRow
      title={a.effort}
      description={stored
        ? tf(a.effortChosen, { level: run.effortLevels[stored] })
        : tf(a.effortDefault, { agent: a.runChoices[`terminal:${agent}`] })}
      action={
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

/** The "When finished" list: the task (checked off or left for review), git, and its report. */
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
      <SettingsRow
        title={a.onFinishTask}
        description={settings.onFinish === 'check' ? a.onFinishCheckDesc : a.onFinishReviewDesc}
        action={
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

      <SettingsRow
        title={a.commit}
        description={settings.commit ? a.commitYesDesc : a.commitNoDesc}
        action={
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

      <SettingsRow
        title={a.reports}
        description={settings.discardAfterDays === 0 ? a.reportsNever : plural(a.reportsDesc, settings.discardAfterDays)}
        action={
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
