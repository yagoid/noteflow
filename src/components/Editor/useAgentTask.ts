import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { Editor } from '@tiptap/core'
import {
  AGENT_ACCEPTED,
  AGENT_LIVE_STATES,
  agentAcceptance,
  agentAcceptedSessionHere,
  agentIdsIn,
  agentTaskLines,
  newAgentTaskId,
  type AgentAccepted,
} from '../../lib/agentTasks'
import { agentIdsInDoc } from '../../lib/agentTaskNodes'
import { buildAgentPrompt } from '../../lib/agentPrompt'
import { agentTaskTextsOfDoc } from '../../lib/agentSend'
import { agentNamedKey, agentRunAgentKey, agentRunErrorKey, agentRunFailureOutcome, agentRunVisible, type AgentRunOutcome } from '../../lib/agentRun'
import { agentAcceptedNowOn, agentCheckByLine, agentCheckEffect, noteHasAgentMarkers, resolveAgentDisplayState, type AgentCheckEffect, formatAgentDuration, type AgentCheckRule, type AgentTone } from '../../lib/agentTaskUi'
import { agentDirKey, useAgentTasksStore } from '../../stores/agentTasksStore'
import { agentRemoteNames, useAgentRemoteStore } from '../../stores/agentRemoteStore'
import { useLanguageStore } from '../../stores/languageStore'
import { settleNoteWrites, useNotesStore } from '../../stores/notesStore'
import type { Messages } from '../../i18n'
import type { AgentRemoteHostView, AgentRemoteRequestCode } from '../../types'
import { agentRemoteRunPlan, agentRemoteSentPending, agentRemoteStatus, type AgentRemoteRunPlan, type AgentRemoteStatus } from '../../lib/agentRemote'
import { plural, tf } from '../../i18n/format'
import { formatDate } from '../../i18n/formatDate'
import { isSameDay } from 'date-fns'

// Agent tasks in the editor: what the task item NodeView, the kanban board and
// the editor shell share. The components are AgentTaskChip.tsx (the chip) and
// AgentReportPopover.tsx (the report menu); the rules, lib/agentTaskUi.ts.

/** Name of the task item extension: its storage carries the note the editor shows (`noteId`). */
const TASK_ITEM_STORAGE = 'taskItem'

interface AgentStorage {
  noteId?: string | null
  sectionId?: string | null
  /** The note is encrypted (even unlocked): nothing of it can be handed to an agent. */
  encrypted?: boolean
  /** The task views of this editor that follow `encrypted` (useAgentSendAllowed). */
  listeners?: Set<() => void>
}

function agentStorage(editor: Editor): AgentStorage | undefined {
  return (editor.storage as Record<string, AgentStorage | undefined>)[TASK_ITEM_STORAGE]
}

/**
 * Tells the editor's task items and boards which note — and section of it —
 * they belong to, and whether that note is encrypted (Editor.tsx, like the
 * drawing node's target). The editor resolves the note ONCE; its tasks read it
 * from here instead of searching the notes store each.
 */
export function setAgentNoteId(editor: Editor, noteId: string | null, sectionId: string | null = null, encrypted = false): void {
  const storage = agentStorage(editor)
  if (!storage) return
  storage.noteId = noteId
  storage.sectionId = noteId ? sectionId : null
  const next = noteId ? encrypted : false
  if ((storage.encrypted ?? false) === next) return
  storage.encrypted = next
  storage.listeners?.forEach((listener) => listener())
}

/** The note this editor shows, null when it was never told (an editor outside a note). */
export function agentNoteId(editor: Editor): string | null {
  return agentStorage(editor)?.noteId ?? null
}

/**
 * Keeps the reports of the note an editor shows loaded and live
 * (agentTasksStore.watch) — only for a regular, unencrypted note that carries
 * some 🤖 marker or with the feature on. With the feature off and no marker
 * anywhere in the note, this does nothing beyond reading the setting once.
 */
export function useAgentTasksWatch(noteId: string | undefined, plain: boolean): void {
  const ensureLoaded = useAgentTasksStore((s) => s.ensureLoaded)
  const watch = useAgentTasksStore((s) => s.watch)
  const enabled = useAgentTasksStore((s) => s.settings.enabled)
  const dirPath = useNotesStore((s) => {
    const note = !plain && noteId ? s.notes.find((n) => n.id === noteId) : undefined
    return note && !note.linked && !note.encryption ? note.filePath : null
  })
  // The selector only hands over the note's `sections` array (the same object
  // until the note itself is written): its text is scanned when THAT changes,
  // not on every change of the notes store.
  const sections = useNotesStore((s) => (!plain && noteId ? s.notes.find((n) => n.id === noteId)?.sections : undefined))
  const hasMarkers = useMemo(() => noteHasAgentMarkers(sections), [sections])

  useEffect(() => { void ensureLoaded() }, [ensureLoaded])

  useEffect(() => {
    if (!noteId || !dirPath || !(enabled || hasMarkers)) return
    return watch(dirPath, noteId)
  }, [noteId, dirPath, enabled, hasMarkers, watch])
}

/** Whether the "hand to an agent" affordance shows on tasks without a marker: the feature's switch. */
export function useAgentTasksEnabled(): boolean {
  return useAgentTasksStore((s) => s.settings.enabled)
}

/**
 * Can the tasks of this editor's note be handed to an agent from here — the
 * hover-only "hand over" icon and "Copy prompt" of the report menu? The
 * feature's switch, and never in an ENCRYPTED note: the CLI an agent works
 * with cannot read it, so the task could never be started. (The chips of
 * tasks that already carry a marker show either way.) Whether the note is
 * encrypted is resolved once per EDITOR (Editor.tsx → setAgentNoteId) and read
 * here from the editor's storage: a task never searches the notes store, and
 * does not re-render when some other note changes.
 */
export function useAgentSendAllowed(editor: Editor): boolean {
  const enabled = useAgentTasksEnabled()
  const encrypted = useAgentEditorEncrypted(editor)
  return enabled && !encrypted
}

/**
 * Is the note this editor shows encrypted (even unlocked)? Read from the
 * editor's storage (setAgentNoteId), so a task re-renders only when THAT
 * changes. An encrypted note keeps no agent reports (main deletes its
 * agent.md): its tasks show the state on their line as it is — no "no
 * signal" deduced from a block that can never be there — and the report says
 * why it is empty.
 */
export function useAgentEditorEncrypted(editor: Editor): boolean {
  const subscribe = useCallback((onChange: () => void) => {
    const storage = agentStorage(editor)
    if (!storage) return () => undefined
    const listeners = (storage.listeners ??= new Set())
    listeners.add(onChange)
    return () => { listeners.delete(onChange) }
  }, [editor])
  return useSyncExternalStore(subscribe, () => agentStorage(editor)?.encrypted === true)
}

/**
 * Is the note `noteId` encrypted? One lookup per editor (Editor.tsx hands the
 * answer to setAgentNoteId) — with the feature off too: the tasks of an
 * encrypted note that already carry a marker still show (useAgentEditorEncrypted).
 */
export function useAgentNoteEncrypted(noteId: string | undefined, plain: boolean): boolean {
  return useNotesStore((s) => (!plain && noteId ? !!s.notes.find((n) => n.id === noteId)?.encryption : false))
}

/** The same, read now (before the editor's first render). */
export function agentNoteEncryptedNow(noteId: string | null | undefined): boolean {
  return noteId ? !!useNotesStore.getState().notes.find((n) => n.id === noteId)?.encryption : false
}

/**
 * The state to SHOW for a task's marker (null without one): the line's, or
 * 'no-signal' for a running / waiting task whose block has been silent for too
 * long — or has no block here once the note's reports are loaded —, or
 * 'accepted' for a queued, unticked one an agent has taken (agentAcceptance).
 * In an ENCRYPTED note (`encrypted`), always the line's: it keeps no blocks, so
 * a missing one says nothing about the agent.
 */
export function useAgentDisplayState(
  agentId: string | null | undefined,
  agentState: string | null | undefined,
  encrypted = false,
  checked = false,
): string | null {
  const id = agentId ?? ''
  const live = !encrypted && !!id && !!agentState && AGENT_LIVE_STATES.includes(agentState)
  // Only a live task depends on the block and on the clock: the rest never re-render with them.
  const lastSignal = useAgentTasksStore((s) => (live ? s.byId[id]?.meta.lastSignal ?? null : null))
  const hasBlock = useAgentTasksStore((s) => (live ? s.byId[id] !== undefined : false))
  // A boolean: a queued task re-renders only when it starts or stops being accepted.
  const accepted = useAgentTasksStore((s) => !encrypted && !checked && !!id && agentState === 'queued' && acceptanceIn(s, id) !== null)
  const staleMinutes = useAgentTasksStore((s) => s.settings.staleMinutes)
  const now = useAgentTasksStore((s) => (live ? s.now : 0))
  const settled = useAgentTasksStore((s) => (live ? s.pendingLoads === 0 && Object.keys(s.byDir).length > 0 : true))
  if (!agentId || !agentState) return null
  if (encrypted) return agentState
  return resolveAgentDisplayState(agentState, { hasBlock, lastSignal, settled, staleMinutes, nowMs: now, accepted })
}

type AgentTasksSnapshot = ReturnType<typeof useAgentTasksStore.getState>

/**
 * agentAcceptance of task `id` with the blocks this window holds. The other
 * tasks of its group may be in a note nobody watches here: then only the time
 * it was taken counts.
 */
function acceptanceIn(s: AgentTasksSnapshot, id: string): AgentAccepted | null {
  return agentAcceptance(s.byId[id]?.meta, (mate) => s.byId[mate]?.meta, s.settings.staleMinutes, s.now)
}

/** What the report says of an accepted task (null in any other state): which agent has it, and since when. */
export interface AgentAcceptedView {
  accepted: AgentAccepted
  /** "<machine> · 5m ago", '' with neither. */
  who: string
  /** The text of the task its agent is on now, when it is known. */
  nowOn: string | null
  /** The Claude Desktop conversation that took it can be opened on this computer. */
  sessionHere: boolean
}

/** AgentAcceptedView of a task whose state SHOWN is `display`: the report's and the agents view's detail. */
export function useAgentAccepted(t: Messages, agentId: string | null | undefined, display: string | null | undefined): AgentAcceptedView | null {
  const active = !!agentId && display === AGENT_ACCEPTED
  const byId = useAgentTasksStore((s) => (active ? s.byId : null))
  const now = useAgentTasksStore((s) => (active ? s.now : 0))
  const staleMinutes = useAgentTasksStore((s) => s.settings.staleMinutes)
  const host = useAgentTasksStore((s) => (active ? s.host : null))
  return useMemo(() => {
    if (!active || !agentId || !byId) return null
    const metaOf = (id: string) => byId[id]?.meta
    const accepted = agentAcceptance(metaOf(agentId), metaOf, staleMinutes, now)
    if (!accepted) return null
    return {
      accepted,
      who: agentAcceptedWho(t, accepted.machine, Math.max(0, now - Date.parse(accepted.at))),
      nowOn: agentAcceptedNowOn(accepted.ids, agentId, metaOf, staleMinutes, now),
      sessionHere: agentAcceptedSessionHere(accepted, host) !== null,
    }
  }, [active, agentId, byId, now, staleMinutes, host, t])
}

/** Who has an accepted task, and since when: "<machine> · 5m ago" (either can be missing). */
export function agentAcceptedWho(t: Messages, machine: string | null, ms: number | null): string {
  return [machine, ms === null ? null : tf(t.editor.agentTask.acceptedAgo, { time: formatAgentDuration(ms) })].filter(Boolean).join(' · ')
}

/** The report's text for an accepted task: an agent has it — and what that agent is on, when it is known. */
export function agentAcceptedText(t: Messages, nowOn: string | null): string {
  const s = t.editor.agentTask
  return nowOn ? `${s.emptyAccepted} ${tf(s.acceptedNowOn, { title: nowOn })}` : s.emptyAccepted
}

/**
 * The same state to show, read from the store NOW (no subscription): for the
 * code that decides on a click, and for the queue bar, which follows the store
 * by itself. For an UNTICKED task: a ticked one is never accepted, and its
 * callers do not ask about it.
 */
export function agentDisplayStateNow(agentId: string, agentState: string): string {
  const s = useAgentTasksStore.getState()
  const block = s.byId[agentId]
  return resolveAgentDisplayState(agentState, {
    hasBlock: block !== undefined,
    lastSignal: block?.meta.lastSignal,
    settled: s.pendingLoads === 0 && Object.keys(s.byDir).length > 0,
    staleMinutes: s.settings.staleMinutes,
    nowMs: s.now,
    accepted: agentState === 'queued' && acceptanceIn(s, agentId) !== null,
  })
}

/** What ticking the box of the task with this marker does NOW (agentCheckEffect of the state shown: a silent running task is "no signal"). */
export function agentCheckEffectNow(agentId: string | null | undefined, agentState: string | null | undefined): AgentCheckEffect {
  return agentId && agentState ? agentCheckEffect(agentDisplayStateNow(agentId, agentState)) : 'keep'
}

/**
 * The rule of the box for the tasks of THIS editor, read when it is applied:
 * agentCheckEffectNow — or, in an ENCRYPTED note, the state on the line as it
 * is (agentCheckByLine): that is the state its chip, box and report show
 * (useAgentDisplayState with `encrypted`), so ticking never closes a task
 * whose own box refuses to tick, depending on the reports of other notes.
 */
export function agentCheckRuleOf(editor: Editor): AgentCheckRule {
  return (agentId, agentState) => (agentStorage(editor)?.encrypted === true ? agentCheckByLine(agentId, agentState) : agentCheckEffectNow(agentId, agentState))
}

/** The chip's text for a tone. */
export function agentStateLabel(t: Messages, tone: AgentTone): string {
  const s = t.editor.agentTask.states
  return tone === 'no-signal' ? s.noSignal : s[tone]
}

/**
 * A fresh id for a task of this editor's document, made HERE — no round trip
 * to main, which would read and parse every note of the notes dir on each
 * click. Guarantee: different from every id this window knows —
 *   - the document itself (its last edits may not be saved yet), task items
 *     and kanban cards;
 *   - the markers of every note the notes store holds (all the readable notes
 *     of the notes dir; a section without a 🤖 is skipped unread);
 *   - the blocks of the reports loaded in this window.
 * NOT checked: the markers inside encrypted notes that are locked (nobody can
 * read them — the CLI does not count them either) and the blocks of an
 * agent.md of a note that is not open and whose line is gone (an orphan on its
 * way out). An id is 5 of 36 characters, so one drawn at random matches a
 * given unknown id once in 60 million; the CLI reports an id it finds twice.
 */
export function newAgentTaskIdFor(editor: Editor, alsoTaken?: Iterable<string>): string {
  // Ids handed out for the same edit, not in the document yet (several tasks queued at once).
  return newAgentTaskIdInWindow([...agentIdsInDoc(editor.state.doc), ...(alsoTaken ?? [])])
}

/**
 * The same guarantee without an editor (the agents view of the brain writes
 * the lines through the notes store): different from `alsoTaken`, from the
 * markers of every note the notes store holds and from the blocks loaded here.
 */
export function newAgentTaskIdInWindow(alsoTaken?: Iterable<string>): string {
  const taken = new Set<string>(alsoTaken ?? [])
  for (const note of useNotesStore.getState().notes) {
    for (const section of note.sections) {
      if (section.content.includes('🤖')) for (const id of agentIdsIn([section])) taken.add(id)
    }
  }
  for (const id of Object.keys(useAgentTasksStore.getState().byId)) taken.add(id)
  const bytes = new Uint8Array(1)
  return newAgentTaskId(taken, () => crypto.getRandomValues(bytes)[0])
}

/** After the app changed the state of a task's line: its block takes that state once the edit is saved (agentTasksStore.reconcileTask). */
export function reconcileAgentReport(editor: Editor, id: string): void {
  const noteId = agentNoteId(editor)
  if (!noteId) return
  void useAgentTasksStore.getState().reconcileTask(noteId, id).catch((err) => {
    console.error('Failed to update the agent report:', err)
  })
}

/** "Back to the queue" of an accepted task: its line already says queued, only the mark of its block goes (agentTasksStore.releaseTask). */
export function releaseAgentReport(editor: Editor, id: string): void {
  const noteId = agentNoteId(editor)
  if (!noteId) return
  void useAgentTasksStore.getState().releaseTask(noteId, id).catch((err) => {
    console.error('Failed to update the agent report:', err)
  })
}

/** Removes the report of a task of this editor's note, once its marker is gone from the note (agentTasksStore.dismissTask). */
export function dismissAgentReport(editor: Editor, id: string): void {
  const noteId = agentNoteId(editor)
  if (!noteId) return
  void useAgentTasksStore.getState().dismissTask(noteId, id).catch((err) => {
    console.error('Failed to discard the agent report:', err)
  })
}

/**
 * The prompt that hands `taskIds` (in order) — and / or `contextText` — to an
 * agent, for the note and section this editor shows, in the app's language
 * and with the "when finished", "several tasks" and "git commit" of the settings
 * (lib/agentPrompt.ts).
 */
export function agentPromptFor(editor: Editor, taskIds: readonly string[], contextText?: string | null): string {
  const storage = agentStorage(editor)
  // The tasks' text from the document: a task just queued may not be in the notes store yet.
  const texts = agentTaskTextsOfDoc(editor.state.doc, taskIds)
  return agentPromptForNote(storage?.noteId ?? null, storage?.sectionId ?? null, taskIds, contextText, texts)
}

/**
 * The same prompt for note `noteId`, without an editor (the agents view of the
 * brain): the section is `sectionId` when given; otherwise — an editor that
 * was not told (a sticky window), or tasks of several sections — the one whose
 * text carries the first task. The prompt names each task by its text
 * (`taskTexts`; without them, read from the note's sections).
 */
export function agentPromptForNote(
  noteId: string | null,
  sectionId: string | null,
  taskIds: readonly string[],
  contextText?: string | null,
  taskTexts?: Readonly<Record<string, string>>,
): string {
  const note = noteId ? useNotesStore.getState().notes.find((n) => n.id === noteId) : undefined
  const marker = taskIds.length > 0 ? `\u{1F916}${taskIds[0]}:` : null
  const section = note?.sections.find((s) => s.id === sectionId)
    ?? (marker ? note?.sections.find((s) => s.content.includes(marker)) : undefined)
    ?? note?.sections[0]
  const { lang, dict } = useLanguageStore.getState()
  return buildAgentPrompt({
    noteTitle: note?.title.trim() || dict.common.untitled,
    sectionName: section?.name ?? '',
    taskIds,
    taskTexts: taskTexts ?? agentTaskTextsOfSections(note?.sections ?? [], taskIds),
    contextText,
    onFinish: useAgentTasksStore.getState().settings.onFinish,
    batchMode: useAgentTasksStore.getState().settings.batchMode,
    commit: useAgentTasksStore.getState().settings.commit,
    lang,
    randomByte: () => crypto.getRandomValues(new Uint8Array(1))[0],
  })
}

/** The text of the tasks `ids` in these sections' markdown (id → text; the first line that carries each). */
function agentTaskTextsOfSections(sections: ReadonlyArray<{ content: string }>, ids: readonly string[]): Record<string, string> {
  const texts: Record<string, string> = {}
  const wanted = new Set(ids)
  for (const section of wanted.size > 0 ? sections : []) {
    for (const task of section.content.includes('🤖') ? agentTaskLines(section.content) : []) {
      const id = task.marker?.id
      if (id && wanted.has(id) && !Object.hasOwn(texts, id)) texts[id] = task.text
    }
  }
  return texts
}

// "Run" ─ launch an agent on the tasks (lib/agentRun.ts; main: electron/agentRunIo.ts).

/** Is "Run" offered next to "Copy prompt"? (Not in a terminal where this build cannot open one with the CLI, nor on Windows without Node.js.) */
export function useAgentRunVisible(): boolean {
  const launch = useAgentTasksStore((s) => s.settings.launch)
  const agent = useAgentTasksStore((s) => s.settings.agent)
  const terminal = useAgentTasksStore((s) => s.runTerminal)
  const node = useAgentTasksStore((s) => s.runNode)
  return agentRunVisible({ launch, agent }, terminal, node)
}

/** The name of the agent "Run" launches with the current settings ("Claude Code", "Claude Desktop"…). */
export function agentRunAgentName(t: Messages): string {
  return t.editor.agentTask.run.agents[agentRunAgentKey(useAgentTasksStore.getState().settings)]
}

/**
 * The name of the agent a task is handed to, as chosen in Settings → Agent tasks → Run with
 * ("Claude Code", "Claude Desktop"…); null for a custom command or link, and while `active` is false
 * (then nothing is read: a task that shows no hint does not follow the setting).
 */
export function useAgentHandName(t: Messages, active: boolean): string | null {
  const key = useAgentTasksStore((s) => (active ? agentNamedKey(s.settings) : null))
  return key ? t.editor.agentTask.run.agents[key] : null
}

/** The tooltip of a "Run" button: what it opens, with which agent. */
export function agentRunHint(t: Messages): string {
  const { launch } = useAgentTasksStore.getState().settings
  const run = t.editor.agentTask.run
  return tf(launch === 'terminal' ? run.hintTerminal : run.hintApp, { agent: agentRunAgentName(t) })
}

/** How long a run waits for the note to be written: the CLI reads the tasks from disk. */
const RUN_SETTLE_MS = 10_000
/** Set once the "press Enter in the app" hint has been shown after opening a desktop app. */
const ENTER_HINT_SEEN_KEY = 'noteflow.agentRun.enterHintSeen'

/**
 * The first step of every "Run", BEFORE any task is queued or moved: main
 * checks everything that can be known already ('agent-run:preflight') — the
 * feature on, the note's project folder (asked for with the native dialog when
 * it has none or it is gone), a custom command / link approved by the user in
 * main's own dialog, and, for a terminal, the agent installed.
 * Null = go ahead. Otherwise what to report, and NOTHING else may happen:
 * `canceled` when the user closed a dialog, an error with its code when the
 * run cannot start.
 * It first waits for the settings being written: a model typed in the Run menu
 * is saved as that menu closes — the press on Run closes it — and main reads
 * the run's settings from settings.json.
 */
export async function prepareAgentRun(editor: Editor): Promise<AgentRunOutcome | null> {
  return prepareAgentRunFor(agentNoteId(editor))
}

/** prepareAgentRun for note `noteId`, without an editor (the agents view of the brain). */
export async function prepareAgentRunFor(noteId: string | null): Promise<AgentRunOutcome | null> {
  if (!noteId) return { kind: 'error', code: 'invalid_request' }
  await useAgentTasksStore.getState().settingsSettled()
  try {
    const res = await window.noteflow.agentRunPreflight(noteId)
    if (res.ok) {
      useAgentTasksStore.getState().setFolder(noteId, res.folder)
      return null
    }
    if (res.code !== 'canceled') console.warn('The agent cannot be run:', res.code, res.detail ?? '')
    if (res.code === 'disabled') await useAgentTasksStore.getState().reloadSettings()
    return agentRunFailureOutcome(res)
  } catch (err) {
    console.error('Failed to prepare the run:', err)
    return { kind: 'error', code: 'failed' }
  }
}

/**
 * Launches the agent of the settings on `taskIds` (in order) — and / or on
 * `contextText` — in the note's project folder (prepareAgentRun first).
 *   - Terminal: main validates the run with the CLI and opens a terminal on
 *     `noteflow run`. With tasks it gets the ids and the context; without, the
 *     text-only prompt.
 *   - Desktop app: main opens its link with the SAME prompt "Copy prompt" gives.
 * With tasks the note is written first (the CLI and the agent read them from
 * disk). Never throws: a failure is an outcome with its code.
 */
export async function runAgentTasks(editor: Editor, taskIds: readonly string[], contextText?: string | null): Promise<AgentRunOutcome> {
  const storage = agentStorage(editor)
  return runAgentTasksFor(storage?.noteId ?? null, storage?.sectionId ?? null, taskIds, contextText)
}

/**
 * runAgentTasks for note `noteId`, without an editor (the agents view of the
 * brain). `sectionId`: the section the prompt of a desktop app names (null:
 * the one that holds the first task).
 */
export async function runAgentTasksFor(
  noteId: string | null,
  sectionId: string | null,
  taskIds: readonly string[],
  contextText?: string | null,
): Promise<AgentRunOutcome> {
  if (!noteId) return { kind: 'error', code: 'invalid_request' }
  const { launch } = useAgentTasksStore.getState().settings
  try {
    if (taskIds.length > 0) {
      await Promise.race([
        settleNoteWrites(noteId).catch((err) => { console.error('Failed to save the note before running the agent:', err) }),
        new Promise((resolve) => setTimeout(resolve, RUN_SETTLE_MS)),
      ])
    }
    const failed = (res: { code: string; agent?: string; detail?: string }): AgentRunOutcome => {
      if (res.code !== 'canceled') console.warn('Could not run the agent:', res.code, res.detail ?? '')
      if (res.code === 'disabled') void useAgentTasksStore.getState().reloadSettings()
      return agentRunFailureOutcome(res)
    }
    if (launch === 'terminal') {
      const res = await window.noteflow.agentRunTerminal(taskIds.length > 0
        ? { noteId, ids: [...taskIds], context: contextText ?? null }
        : { noteId, ids: [], prompt: agentPromptForNote(noteId, sectionId, [], contextText) })
      return res.ok ? { kind: 'terminal' } : failed(res)
    }
    const res = await window.noteflow.agentRunOpenApp({ noteId, prompt: agentPromptForNote(noteId, sectionId, taskIds, contextText) })
    return res.ok ? { kind: 'app', promptCopied: res.promptCopied } : failed(res)
  } catch (err) {
    console.error('Failed to run the agent:', err)
    return { kind: 'error', code: 'failed' }
  }
}

/**
 * What to tell the user after a run, null when there is nothing to say (the
 * folder dialog was cancelled). `ok` reads as done; `warn` is a failure — or
 * a prompt that had to be copied instead of sent. The first time a desktop app
 * opens, the text adds that the prompt is waiting there for Enter.
 */
/** `inBar`: said by the queue bar, whose "Copy prompt" hangs from Run — the errors that leave this
 *  computer without Run point to the agents view instead (run.errorsInBar). */
export function agentRunFeedback(t: Messages, outcome: AgentRunOutcome, { inBar = false }: { inBar?: boolean } = {}): { text: string; tone: 'ok' | 'warn' } | null {
  const run = t.editor.agentTask.run
  const agent = agentRunAgentName(t)
  if (outcome.kind === 'canceled') return null
  if (outcome.kind === 'terminal') return { text: run.openingTerminal, tone: 'ok' }
  if (outcome.kind === 'app') {
    if (outcome.promptCopied) return { text: tf(run.promptCopiedPaste, { agent }), tone: 'warn' }
    let first = false
    try {
      first = localStorage.getItem(ENTER_HINT_SEEN_KEY) === null
      if (first) localStorage.setItem(ENTER_HINT_SEEN_KEY, '1')
    } catch {
      first = false // no storage: the tooltip of the button says it anyway
    }
    return { text: tf(first ? run.openedAppFirst : run.openedApp, { agent }), tone: 'ok' }
  }
  // "Not found": the agent the CLI looked for, by its name when it is one of ours.
  const agents = run.agents as Record<string, string | undefined>
  const missing = outcome.agent ? agents[outcome.agent] ?? outcome.agent : agent
  const key = agentRunErrorKey(outcome.code)
  const barText = inBar ? (run.errorsInBar as Partial<Record<string, string>>)[key] : undefined
  const text = tf(barText ?? run.errors[key], { agent: missing })
  // The launch failed after this click had queued tasks: they stay queued — say so.
  return { text: outcome.queued ? `${text}. ${run.tasksStayQueued}` : text, tone: 'warn' }
}

/** How long a copy waits for the note to be written before going ahead anyway. */
const COPY_SETTLE_MS = 3000

/**
 * Copies the prompt of agentPromptFor. With tasks, the note is WRITTEN first
 * (the editor's pending edit is flushed and its writes awaited —
 * settleNoteWrites): the marker of a task queued a moment ago is on disk by
 * the time the user pastes the prompt. Bounded: a stuck write does not keep
 * the copy from happening. False when there is nothing to copy or the
 * clipboard refuses.
 */
export async function copyAgentPrompt(editor: Editor, taskIds: readonly string[], contextText?: string | null): Promise<boolean> {
  const storage = agentStorage(editor)
  return copyAgentPromptFor(storage?.noteId ?? null, storage?.sectionId ?? null, taskIds, contextText)
}

/** copyAgentPrompt for note `noteId`, without an editor (the agents view of the brain). */
export async function copyAgentPromptFor(
  noteId: string | null,
  sectionId: string | null,
  taskIds: readonly string[],
  contextText?: string | null,
): Promise<boolean> {
  // Started first: settleNoteWrites flushes the editor's pending edit into the notes store right away,
  // so the prompt below reads the text of a task queued a moment ago (it names the tasks by it).
  const settled = taskIds.length > 0 && noteId
    ? Promise.race([
      settleNoteWrites(noteId).catch((err) => { console.error('Failed to save the note before copying the prompt:', err) }),
      new Promise((resolve) => setTimeout(resolve, COPY_SETTLE_MS)),
    ])
    : null
  const prompt = agentPromptForNote(noteId, sectionId, taskIds, contextText)
  if (!prompt) return false
  if (settled) await settled
  try {
    await navigator.clipboard.writeText(prompt)
    return true
  } catch (err) {
    console.error('Failed to copy the agent prompt:', err)
    return false
  }
}

// "Run on another computer" ─ ask a paired computer to run tasks (main signs; lib/agentRemote.ts).

export type AgentRemoteOutcome = { ok: true; host: string } | { ok: false; code: AgentRemoteRequestCode }

/**
 * The computers this one can ask to run tasks (Settings → Agent tasks → Computers you can
 * run on), loaded on first use; [] while the feature is off (then nothing is read).
 */
export function useAgentRemoteHosts(): AgentRemoteHostView[] {
  const enabled = useAgentTasksStore((s) => s.settings.enabled)
  const hosts = useAgentRemoteStore((s) => s.hosts)
  const ensureLoaded = useAgentRemoteStore((s) => s.ensureLoaded)
  useEffect(() => { if (enabled) void ensureLoaded() }, [enabled, ensureLoaded])
  return enabled ? hosts : EMPTY_HOSTS
}
const EMPTY_HOSTS: AgentRemoteHostView[] = []

/** hostId → name of every host this computer knows (its own and the paired ones), for the reports. */
export function useAgentRemoteNames(active: boolean): Record<string, string> {
  const info = useAgentRemoteStore((s) => s.info)
  const hosts = useAgentRemoteStore((s) => s.hosts)
  const ensureLoaded = useAgentRemoteStore((s) => s.ensureLoaded)
  useEffect(() => { if (active) void ensureLoaded() }, [active, ensureLoaded])
  return useMemo(() => agentRemoteNames({ info, hosts }), [info, hosts])
}

const NO_SENT: ReadonlyMap<string, string> = new Map()

/** useAgentRemoteRunPlan: the plan, whether it can be trusted yet, and how to record a request just sent. */
export interface AgentRemoteRunPlanState extends AgentRemoteRunPlan {
  /**
   * The note's agent.md has been read here (or the note keeps none: encrypted, linked): before
   * that a pending request can't be seen, so "Run on <computer>" waits.
   */
  ready: boolean
  /** Records `ids` as just requested of `host` (its name), until agent.md shows them requested. */
  markSent: (ids: readonly string[], host: string) => void
}

/**
 * What a "Run on <computer>" of several queued tasks `queued` of note `noteId` sends
 * (lib/agentRemote.ts → agentRemoteRunPlan): the queued tasks without a pending request —
 * read from the blocks the store keeps (they follow agent.md live) or just sent from this
 * control (`markSent`, forgotten once agent.md shows them: agentRemoteSentPending). Only
 * follows the store while `active` (paired computers and something queued).
 */
export function useAgentRemoteRunPlan(noteId: string | null | undefined, queued: readonly string[], active: boolean): AgentRemoteRunPlanState {
  const byId = useAgentTasksStore((s) => (active ? s.byId : null))
  // '' = the note keeps no agent.md (nothing to wait for); null = no such note.
  const dirKey = useNotesStore((s) => {
    const note = active && noteId ? s.notes.find((n) => n.id === noteId) : undefined
    return note ? (note.encryption || note.linked ? '' : agentDirKey(note.filePath)) : null
  })
  const read = useAgentTasksStore((s) => (dirKey ? s.byDir[dirKey] !== undefined : dirKey === ''))
  const names = useAgentRemoteNames(active)
  const [sent, setSent] = useState<ReadonlyMap<string, string>>(NO_SENT)
  const queuedKey = queued.join('\n')
  const ids = useMemo(() => (queuedKey ? queuedKey.split('\n') : []), [queuedKey])
  // Forgets what agent.md now shows requested, or what left the queue: adjusted while rendering.
  const kept = sent.size > 0 ? agentRemoteSentPending(sent, ids, (id) => byId?.[id]?.meta, names) : sent
  if (kept !== sent) setSent(kept)
  const plan = useMemo(() => agentRemoteRunPlan(ids, (id) => byId?.[id]?.meta, names, kept), [ids, byId, names, kept])
  const markSent = useCallback((ids: readonly string[], host: string) => {
    if (ids.length === 0) return
    setSent((prev) => {
      const next = new Map(prev)
      for (const id of ids) next.set(id, host)
      return next
    })
  }, [])
  return { ...plan, ready: read, markSent }
}

/**
 * The words of a "Run on <computer>" of several queued tasks once every one of them is already
 * requested (agentRemoteRunPlan): "Requested on <host>" — or "Requested", asked of several — and
 * its tooltip. Null while some can still be sent (or nothing is requested).
 */
export function agentRemoteAllRequested(t: Messages, plan: AgentRemoteRunPlan): { text: string; hint: string } | null {
  if (plan.runnable.length > 0 || plan.requested === 0) return null
  const r = t.editor.agentTask.remote
  return {
    text: plan.requestedHost !== null ? plural(r.allRequested, plan.requested, { host: plan.requestedHost }) : r.allRequestedSeveral,
    hint: plural(r.allRequestedHint, plan.requested),
  }
}

/**
 * Asks computer `hostId` to run tasks `taskIds` of the editor's note. The tasks must already be
 * queued in the editor (the caller puts them back in the queue first, as Run does): the note is
 * WRITTEN first — main signs the request over the task lines it reads from disk — and then main
 * writes the request in agent.md. Never throws.
 */
export async function requestAgentTasks(editor: Editor, taskIds: readonly string[], hostId: string): Promise<AgentRemoteOutcome> {
  return requestAgentTasksFor(agentNoteId(editor), taskIds, hostId)
}

/** requestAgentTasks for note `noteId`, without an editor. */
export async function requestAgentTasksFor(noteId: string | null, taskIds: readonly string[], hostId: string): Promise<AgentRemoteOutcome> {
  if (!noteId || taskIds.length === 0) return { ok: false, code: 'invalid_request' }
  try {
    await Promise.race([
      settleNoteWrites(noteId).catch((err) => { console.error('Failed to save the note before asking another computer:', err) }),
      new Promise((resolve) => setTimeout(resolve, RUN_SETTLE_MS)),
    ])
    const res = await useAgentRemoteStore.getState().request(noteId, taskIds, hostId)
    if (!res.ok) console.warn('Could not ask the other computer:', res.code)
    return res
  } catch (err) {
    console.error('Failed to ask the other computer:', err)
    return { ok: false, code: 'failed' }
  }
}

/** What to tell the user after asking: "Requested on <host>", or why not. */
export function agentRemoteFeedback(t: Messages, outcome: AgentRemoteOutcome): { text: string; tone: 'ok' | 'warn' } {
  const r = t.editor.agentTask.remote
  if (outcome.ok) return { text: tf(r.requested, { host: outcome.host }), tone: 'ok' }
  return { text: r.errors[outcome.code] ?? r.errors.failed, tone: 'warn' }
}

/**
 * What became of a request to run task `agentId` on another computer, for its chip, its box and
 * the queue bar's list: pending or refused (agentRemoteStatus) — only while the state SHOWN is
 * `queued`, read from the block the store keeps (it follows agent.md live). Null otherwise; the
 * names of the hosts are only read (and loaded) for a task that has one.
 */
export function useAgentRemoteMark(agentId: string | null | undefined, displayState: string | null | undefined): AgentRemoteStatus | null {
  const meta = useAgentTasksStore((s) => (agentId ? s.byId[agentId]?.meta : undefined))
  const active = displayState === 'queued' && !!meta && !!(meta.runOn || meta.runRejected)
  const info = useAgentRemoteStore((s) => (active ? s.info : null))
  const hosts = useAgentRemoteStore((s) => (active ? s.hosts : EMPTY_HOSTS))
  const ensureLoaded = useAgentRemoteStore((s) => s.ensureLoaded)
  useEffect(() => { if (active) void ensureLoaded() }, [active, ensureLoaded])
  return useMemo(
    () => (active ? agentRemoteStatus(meta, true, agentRemoteNames({ info, hosts })) : null),
    [active, meta, info, hosts],
  )
}

/** The chip's words for a request (agentRemoteStatus): "Requested on <host>" / "Didn't run on <host>". */
export function agentRemoteChipLabel(t: Messages, remote: AgentRemoteStatus): string {
  const r = t.editor.agentTask.remote
  return tf(remote.kind === 'requested' ? r.chipRequested : r.chipRejected, { host: remote.host })
}

/** A request in one sentence: "Requested on <host> · <when>", or "<host> couldn't run it: <reason>". */
export function agentRemoteLine(t: Messages, remote: AgentRemoteStatus, nowMs: number): string {
  const r = t.editor.agentTask.remote
  const s = t.editor.agentTask
  return remote.kind === 'rejected'
    ? tf(r.rejected, { host: remote.host, reason: r.reasons[remote.code] })
    : remote.at !== null
      ? tf(r.requestedAt, { host: remote.host, when: formatDate(remote.at, isSameDay(remote.at, nowMs) ? s.timeFormat : s.dayFormat) })
      : tf(r.requested, { host: remote.host })
}

/** What the chip / box of a task with a request says in full (its tooltip): when it was asked, or why it was refused. */
export function agentRemoteTitle(t: Messages, remote: AgentRemoteStatus, nowMs: number): string {
  return tf(t.editor.agentTask.openReport, { state: agentRemoteLine(t, remote, nowMs) })
}
