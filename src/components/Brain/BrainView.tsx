import { Fragment, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Bot, Brain, Loader2, PanelLeftOpen, RefreshCw, Sparkles, X } from 'lucide-react'
import { useAiStore } from '../../stores/aiStore'
import { useAiChatStore } from '../../stores/aiChatStore'
import { useNotesStore } from '../../stores/notesStore'
import { useBrainSettingsStore } from '../../stores/brainSettingsStore'
import { groupPlace } from '../../lib/contentView'
import { useT } from '../../i18n/useT'
import { plural, tf } from '../../i18n/format'
import { useBrainGraph } from './useBrainGraph'
import { BrainCanvas } from './BrainCanvas'
import { AiPanel } from '../AiPanel/AiPanel'
import { BrainNodePreview, type PinnedPreview } from './BrainNodePreview'
import type { BrainSceneHandle, BrainScenePace } from './brainSceneHandle'
import { AgentsView } from './agents/AgentsView'
import { useAgentProjects, useAgentTasksOn } from './agents/useAgentsViewData'
import { useAgentsViewStore } from '../../stores/agentsViewStore'
import { findAgentViewTask } from '../../lib/agentsView'
import { AGENTS_BAND_PX, AGENTS_NARROW_PX } from './agents/layout'
import { useGpuAcceleration } from './useGpuAcceleration'
import { GpuFallbackNotice } from './GpuFallbackNotice'

// Three.js (and the whole 3D scene) only enters its own chunk when the brain opens.
const BrainScene = lazy(() => import('./BrainScene'))

const SPLIT_KEY = 'noteflow:brain-split-width' // left (AI panel) width as a %

// The agents view (Agents mode): the brain's centre moves to ~24 % of the width and a bit up
// (the columns of the view take the rest); it keeps turning round as in the Brain mode (it holds
// still while a task's detail is open: see scenePace).
const AGENTS_VIEW_OFFSET = { x: 0.262, y: 0.05 }
// Narrow (SPEC § 2): the brain lives in a band on top, centred and a touch up.
const AGENTS_NARROW_OFFSET = { x: 0, y: -0.04 }
const CENTRED = { x: 0, y: 0 }
// …and steps back a little: the tasks lead (SPEC § 3), in 0.6 s. With a task's detail open the
// view's own veil (darker) takes over and the brain is drawn whole under it…
const AGENTS_BRAIN_OPACITY = 0.78
// …blurred and desaturated by this filter on its wrapper (the veil, agentsView.css → .av-veil, only darkens it).
const AGENTS_BRAIN_VEILED = 'blur(9px) saturate(0.45)'

// Wraps each `term` found in `text` with the accent-emphasis span, so dialog bodies
// stay whole, translatable strings while still highlighting a couple of key phrases.
function highlightTerms(text: string, terms: string[]): ReactNode {
  let parts: ReactNode[] = [text]
  terms.forEach((term, ti) => {
    parts = parts.flatMap((part, pi) => {
      if (typeof part !== 'string') return [part]
      const out: ReactNode[] = []
      part.split(term).forEach((seg, i) => {
        if (i > 0) out.push(<span key={`t${ti}-${pi}-${i}`} className="text-text">{term}</span>)
        if (seg) out.push(seg)
      })
      return out
    })
  })
  return parts.map((p, i) => <Fragment key={i}>{p}</Fragment>)
}

export function BrainView({ onClose }: { onClose: () => void }) {
  const t = useT()
  const enabled = useAiStore((s) => s.enabled)
  const indexState = useAiStore((s) => s.indexState)
  const stale = useAiStore((s) => s.stale)
  const progress = useAiStore((s) => s.progress)
  const fetchGraphEdges = useAiStore((s) => s.fetchGraphEdges)
  const setEnabled = useAiStore((s) => s.setEnabled)
  const reindexAll = useAiStore((s) => s.reindexAll)

  const activeSources = useAiChatStore((s) => s.activeSources)
  const streaming = useAiChatStore((s) => s.streaming)

  // Agent tasks on (Settings → Agent tasks): the brain view has two modes, Agents (the agents view over
  // the brain) and Brain (as always), remembered on this machine. Off, it is only the brain.
  const agentTasksOn = useAgentTasksOn()
  const viewMode = useBrainSettingsStore((s) => s.viewMode)
  const setViewMode = useBrainSettingsStore((s) => s.setViewMode)
  const agentsActive = agentTasksOn && viewMode === 'agents'
  const projects = useAgentProjects(agentsActive)
  const agentSelected = useAgentsViewStore((s) => s.selected)
  const agentDetailOpen = agentsActive && findAgentViewTask(projects, agentSelected) !== null
  const sceneHandleRef = useRef<BrainSceneHandle | null>(null)
  // Under the agents view the 3D brain draws at ~30 fps and pixel ratio 1 (the view's cards blur
  // it, recomputed on every frame it changes); with a task's detail open, behind the veil, only
  // when something changes (brainSceneHandle.ts → BrainScenePace).
  const scenePace: BrainScenePace = !agentsActive ? 'full' : agentDetailOpen ? 'still' : 'calm'
  // The 2D brain marks the projects itself (rings, labels; the rest stepped back): their note ids
  // and the focused one (the store's, else the first — as the view shows it).
  const projectIdsKey = agentsActive ? projects.map((p) => p.noteId).join('\n') : ''
  const agentProjectIds = useMemo(() => new Set(projectIdsKey ? projectIdsKey.split('\n') : []), [projectIdsKey])
  const agentsFocusedNoteId = useAgentsViewStore((s) => s.focusedNoteId)
  const agentsFocusedId = agentsActive
    ? (projects.find((p) => p.noteId === agentsFocusedNoteId) ?? projects[0])?.noteId ?? null
    : null

  // The notes the chat's last answer cites stay lit — and, in Agents mode, the projects an agent
  // works on (the same effect).
  const runningKey = agentsActive ? projects.filter((p) => p.counts.running > 0).map((p) => p.noteId).join('\n') : ''
  const highlightedNoteIds = useMemo(() => {
    const ids = new Set(activeSources.map((s) => s.noteId))
    for (const id of runningKey ? runningKey.split('\n') : []) ids.add(id)
    return ids
  }, [activeSources, runningKey])

  const setActiveNote = useNotesStore((s) => s.setActiveNote)
  const setOpenNoteIds = useNotesStore((s) => s.setOpenNoteIds)
  const setContentView = useNotesStore((s) => s.setContentView)

  // Clicking a note/section node pins a preview card next to it; clicking the card
  // navigates to that section. (Canvas nodes are drawn, not DOM, so the handlers
  // report the click position back to us.)
  const [pinned, setPinned] = useState<PinnedPreview | null>(null)
  const projectIdsRef = useRef<ReadonlySet<string>>(new Set())
  projectIdsRef.current = new Set(projects.map((p) => p.noteId))
  const agentsActiveRef = useRef(agentsActive)
  agentsActiveRef.current = agentsActive
  const onNodeActivate = useCallback(
    (noteId: string, sectionId: string | undefined, x: number, y: number) => {
      // In Agents mode a project's node focuses the project; any other note pins its preview.
      if (agentsActiveRef.current && projectIdsRef.current.has(noteId)) {
        useAgentsViewStore.getState().focusProject(noteId)
        return
      }
      setPinned({ noteId, sectionId, x, y })
    },
    [],
  )

  const model = useBrainGraph()
  const [enabling, setEnabling] = useState(false)
  const [enableError, setEnableError] = useState<string | null>(null)
  const [showDialog, setShowDialog] = useState(false)
  // WebGL and GPU acceleration are probed on open and again whenever main reports a GPU change
  // (useGpuAcceleration); the 3D/2D preference is live (Settings → Appearance). On a software WebGL
  // (the GPU lost mid-session, or none) the brain shows 2D WITHOUT touching the preference: once
  // acceleration is back (a restart) it is 3D again on its own.
  const gpu = useGpuAcceleration()
  const webglSupported = gpu.webgl
  const prefer3D = useBrainSettingsStore((s) => s.prefer3D)
  const lowEnd = useBrainSettingsStore((s) => s.lowEnd)
  const showLowEndPrompt = useBrainSettingsStore((s) => s.showLowEndPrompt)
  const setPrefer3D = useBrainSettingsStore((s) => s.setPrefer3D)
  const dismissLowEndPrompt = useBrainSettingsStore((s) => s.dismissLowEndPrompt)
  const use3D = webglSupported && prefer3D && !gpu.software
  // 3D chosen, 2D shown for lack of acceleration: say why (and offer a restart).
  const showGpuNotice = prefer3D && !use3D && gpu.ready
  // Offer 3D once on weak machines (where we defaulted to 2D). Requires hardware WebGL —
  // no point offering 3D it can't render, or would render in software. The Local AI dialog
  // takes priority, so this only shows after that one is closed.
  const showLowEndDialog = lowEnd && showLowEndPrompt && gpu.ready && webglSupported && !gpu.software && !showDialog

  // The AI panel can be collapsed to give the brain the full width (combined with
  // hiding the notes sidebar this yields a fullscreen brain). Resets on each entry.
  const [aiCollapsed, setAiCollapsed] = useState(false)
  // In Agents mode the AI panel is folded away (the view takes the width); back in Brain mode it
  // is as it was.
  const panelCollapsed = aiCollapsed || agentsActive

  // ── Resizable split (AI panel | brain) ──
  const containerRef = useRef<HTMLDivElement>(null)
  const [splitPct, setSplitPct] = useState(() => {
    const saved = Number(localStorage.getItem(SPLIT_KEY))
    return saved >= 25 && saved <= 75 ? saved : 42
  })
  const [dragging, setDragging] = useState(false)
  // Track the container's pixel width so the AI panel can animate its collapse with a
  // fixed-width inner (like the sidebar) instead of squishing its content.
  const [containerWidth, setContainerWidth] = useState(0)
  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el) return
    setContainerWidth(el.getBoundingClientRect().width)
    const ro = new ResizeObserver((entries) => setContainerWidth(entries[0].contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const panelPx = Math.round((containerWidth * splitPct) / 100)
  // Under AGENTS_NARROW_PX the agents view goes narrow (one column under a band of brain). In Agents
  // mode the brain has the whole width (the AI panel is folded): the container's, not the brain area's
  // — that one still grows while the panel folds, and would flash the narrow layout on the way.
  const agentsNarrow = agentsActive && containerWidth > 0 && containerWidth < AGENTS_NARROW_PX
  useEffect(() => {
    if (!dragging) return
    const onMove = (e: MouseEvent) => {
      const rect = containerRef.current?.getBoundingClientRect()
      if (!rect) return
      const pct = Math.max(25, Math.min(75, ((e.clientX - rect.left) / rect.width) * 100))
      setSplitPct(pct)
    }
    const onUp = () => { setDragging(false); localStorage.setItem(SPLIT_KEY, String(Math.round(splitPct))) }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp) }
  }, [dragging, splitPct])

  useEffect(() => {
    if (enabled) void fetchGraphEdges()
  }, [enabled, fetchGraphEdges])

  // Navigate to a clicked note's section (mirrors the old behaviour): stash the target so the editor
  // — which mounts once the brain view closes — opens on the right section, and re-assert it on the
  // next macrotask for StrictMode's double mount.
  const openNote = useCallback((noteId: string, sectionId?: string) => {
    if (sectionId) useNotesStore.setState({ pendingInitialSectionId: sectionId })
    setOpenNoteIds([noteId])
    setActiveNote(noteId) // also closes the brain view
    if (sectionId) {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('noteflow:request-section', { detail: { noteId, sectionId } }))
      }, 0)
    }
  }, [setOpenNoteIds, setActiveNote])

  const openGroup = useCallback((groupId: string) => setContentView(groupPlace(groupId)), [setContentView])

  const enableAi = async () => {
    setEnabling(true)
    setEnableError(null)
    try {
      await setEnabled(true)
      setShowDialog(false)
    } catch (err) {
      setEnableError(String((err as Error)?.message ?? err))
    } finally {
      setEnabling(false)
    }
  }

  const disableAi = () => {
    setEnabled(false)
    setShowDialog(false)
  }

  const indexing = indexState !== 'idle'
  const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : null

  return (
    <div ref={containerRef} className="absolute inset-0 overflow-hidden flex" style={{ background: 'rgb(var(--bg-editor))' }}>
      {/* ── Left: AI panel (animated collapse, mirrors the sidebar) ──── */}
      <div
        style={{ width: panelCollapsed ? 0 : panelPx, transition: dragging ? 'none' : 'width 220ms ease' }}
        className="flex-shrink-0 h-full overflow-hidden"
      >
        <div style={{ width: panelPx, height: '100%' }}>
          <AiPanel onOpenNote={openNote} onCollapse={() => setAiCollapsed(true)} />
        </div>
      </div>

      {/* Divider — only while the panel is open */}
      {!panelCollapsed && (
        <div
          onMouseDown={() => setDragging(true)}
          className="w-1 flex-shrink-0 cursor-col-resize hover:bg-text/30 active:bg-text/50 transition-colors z-10"
          title={t.brain.dragResize}
        />
      )}

      {/* Re-open the collapsed AI panel — discreet slim bar (not in Agents mode: there is no panel there) */}
      {aiCollapsed && !agentsActive && (
        <button
          onClick={() => setAiCollapsed(false)}
          title={t.brain.showAiPanel}
          className="flex-shrink-0 flex items-center justify-center w-6 h-full
                     text-text-muted/40 hover:text-text-muted hover:bg-surface-2
                     border-r border-border transition-colors"
        >
          <PanelLeftOpen size={14} />
        </button>
      )}

      {/* ── Right: brain canvas ────────────────────────────────────── */}
      <div className="flex-1 relative min-h-0 min-w-0 overflow-hidden">
        {/* The brain; in Agents mode a step back (SPEC § 3) — in narrow, a band on top. */}
        <div
          className="absolute inset-0"
          style={{
            opacity: agentsActive && !agentDetailOpen ? AGENTS_BRAIN_OPACITY : 1,
            // With a task's detail open the agents view's veil darkens the brain, and the brain itself
            // is blurred and desaturated here (a filter on a still canvas is cached; the same as a
            // backdrop-filter on the veil, which is computed again on every frame something changes).
            // Its edges fade into the container's background, the brain's own (--bg-editor). Narrow
            // has no veil (the brain is a band above the view).
            filter: agentDetailOpen && !agentsNarrow ? AGENTS_BRAIN_VEILED : 'none',
            transition: 'opacity 0.6s cubic-bezier(0.2, 0.8, 0.2, 1), filter 0.6s cubic-bezier(0.2, 0.8, 0.2, 1)',
            ...(agentsNarrow ? { bottom: 'auto', height: AGENTS_BAND_PX } : null),
          }}
        >
        {use3D ? (
          <Suspense
            fallback={
              <div className="absolute inset-0 flex items-center justify-center">
                <Loader2 size={20} className="animate-spin text-text-muted/60" />
              </div>
            }
          >
            <BrainScene
              model={model}
              showContentEdges={enabled}
              onOpenNote={openNote}
              onOpenGroup={openGroup}
              highlightedNoteIds={highlightedNoteIds}
              thinking={streaming}
              onNodeActivate={onNodeActivate}
              handleRef={sceneHandleRef}
              viewOffset={agentsNarrow ? AGENTS_NARROW_OFFSET : agentsActive ? AGENTS_VIEW_OFFSET : CENTRED}
              pace={scenePace}
            />
          </Suspense>
        ) : (
          <BrainCanvas
            model={model}
            showContentEdges={enabled}
            onOpenGroup={openGroup}
            highlightedNoteIds={highlightedNoteIds}
            onNodeActivate={onNodeActivate}
            handleRef={sceneHandleRef}
            view={agentsNarrow ? 'agents-narrow' : agentsActive ? 'agents' : 'brain'}
            pace={scenePace}
            agentProjects={agentProjectIds}
            focusedProject={agentsFocusedId}
          />
        )}
        </div>

        {agentsActive && (
          <AgentsView projects={projects} scene={sceneHandleRef} narrow={agentsNarrow} onBrainOnly={() => setViewMode('brain')} onOpenNote={openNote} />
        )}

        {/* Not over a task's detail: the columns slide left under where it sits. */}
        {showGpuNotice && !agentDetailOpen && (
          <GpuFallbackNotice lost={gpu.lost} agents={agentsActive} narrow={agentsNarrow} />
        )}

        {pinned && (
          <BrainNodePreview
            pinned={pinned}
            onOpen={(noteId, sectionId) => { setPinned(null); openNote(noteId, sectionId) }}
            onDismiss={() => setPinned(null)}
          />
        )}

        {/* Header — over a fade of the scene's own background: zoomed in, the nodes and their
            glow reach the top edge and would otherwise sit right behind the title and buttons. */}
        {/* (In Agents mode: above the view, whose header takes the top left — no fade there, it would veil it.) */}
        <div
          className={`absolute top-0 left-0 right-0 flex items-center justify-between px-4 pt-2.5 pb-5 pointer-events-none${agentsActive ? ' z-10' : ''}`}
          style={agentsActive ? undefined : { background: 'linear-gradient(to bottom, rgb(var(--bg-editor)) 0%, rgb(var(--bg-editor) / 0.9) 55%, rgb(var(--bg-editor) / 0) 100%)' }}
        >
          <div className={`flex items-center gap-2 text-text/80${agentsActive ? ' invisible' : ''}`}>
            <Brain size={15} />
            <span className="text-xs font-mono tracking-wide">{t.brain.title}</span>
            <span className="text-[11px] font-mono text-text-muted/60">{plural(t.brain.nodesCount, model.nodes.length)}</span>
          </div>
          <div className="flex items-center gap-1.5 pointer-events-auto">
            {agentTasksOn && !agentsActive && (
              <button
                onClick={() => setViewMode('agents')}
                title={t.brain.agents.openHint}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-mono border border-border text-text-muted hover:text-text transition-colors"
              >
                <Bot size={12} />
                <span>{t.brain.agents.open}</span>
              </button>
            )}
            <button
              onClick={() => setShowDialog(true)}
              disabled={enabling}
              title={enabled ? t.brain.localAiEnabled : t.brain.localAiDisabled}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-mono border transition-colors disabled:opacity-60 ${
                enabled || enabling ? 'border-text/30 text-text bg-surface-2' : 'border-border text-text-muted hover:text-text'
              }`}
            >
              {enabling ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
              <span>{t.brain.localAi}</span>
              <span className={`flex-shrink-0 w-1.5 h-1.5 rounded-full transition-colors ${enabled ? 'bg-emerald-400' : 'bg-text-muted/40'}`} />
            </button>
            {enabled && (
              <button
                onClick={() => reindexAll()}
                disabled={indexing}
                title={indexing ? t.brain.indexingInProgress : stale ? t.brain.reindexStale : t.brain.reindexAll}
                className="relative flex items-center justify-center w-7 h-7 rounded text-text-muted hover:text-text hover:bg-surface-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCw size={12} className={indexing ? 'animate-spin' : ''} />
                {/* Stale dot: notes changed but the index hasn't caught up yet. */}
                {stale && !indexing && (
                  <span className="pointer-events-none absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-400" />
                )}
              </button>
            )}
            <button
              onClick={onClose}
              title={t.brain.close}
              className="flex items-center justify-center w-7 h-7 rounded text-text-muted hover:text-text hover:bg-surface-2 transition-colors"
            >
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Empty state */}
        {model.nodes.length === 0 && !indexing && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <p className="text-xs font-mono text-text-muted/70">{t.brain.emptyNotes}</p>
          </div>
        )}

        {/* Download / indexing progress pill */}
        {(enabling || indexing) && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-1 border border-border shadow-lg">
            <Loader2 size={12} className="animate-spin text-text" />
            <span className="text-[11px] font-mono text-text-muted">
              {indexState === 'downloading-model'
                ? (pct != null ? tf(t.brain.downloadingModelPct, { pct }) : t.brain.downloadingModel)
                : indexState === 'indexing'
                  ? (pct != null ? tf(t.brain.indexingPct, { pct }) : t.brain.indexing)
                  : t.brain.starting}
            </span>
          </div>
        )}

        {/* Activate / deactivate dialog — always shown via the Local AI button */}
        {showDialog && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/30 backdrop-blur-[1px]">
            <div className="w-[380px] max-w-[85%] rounded-lg border border-border bg-surface-1 p-5 shadow-2xl">
              <div className="flex items-center gap-2 mb-2 text-text">
                <Sparkles size={16} />
                <h2 className="text-sm font-mono font-bold tracking-wide">{enabled ? t.brain.disableTitle : t.brain.enableTitle}</h2>
              </div>
              <p className="text-[12px] leading-relaxed text-text-muted font-mono mb-4">
                {highlightTerms(enabled ? t.brain.disableBody : t.brain.enableBody, [t.brain.contentConnections])}
              </p>
              {enableError && (
                <div className="mb-4 rounded border border-red/40 bg-red/10 px-3 py-2">
                  <p className="text-[10px] font-mono font-bold text-red mb-1">{t.brain.activationFailed}</p>
                  <pre className="text-[10px] font-mono text-red/90 whitespace-pre-wrap break-words max-h-32 overflow-y-auto">{enableError}</pre>
                </div>
              )}
              <div className="flex gap-2">
                <button
                  onClick={() => setShowDialog(false)}
                  className="flex-1 flex items-center justify-center px-3 py-2 rounded border border-border text-text-muted text-xs font-mono hover:text-text hover:border-text/30 transition-colors"
                >
                  {t.common.cancel}
                </button>
                {enabled ? (
                  <button
                    onClick={disableAi}
                    className="flex-1 flex items-center justify-center px-3 py-2 rounded bg-text text-surface-0 text-xs font-mono font-bold hover:opacity-90 transition-opacity"
                  >
                    {t.brain.disableTitle}
                  </button>
                ) : (
                  <button
                    onClick={enableAi}
                    disabled={enabling}
                    className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded bg-text text-surface-0 text-xs font-mono font-bold hover:opacity-90 transition-opacity disabled:opacity-60"
                  >
                    {enabling ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                    {enabling ? t.brain.enabling : t.brain.enableTitle}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* One-time nudge on low-powered devices: we defaulted to 2D, offer 3D */}
        {showLowEndDialog && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/30 backdrop-blur-[1px]">
            <div className="w-[380px] max-w-[85%] rounded-lg border border-border bg-surface-1 p-5 shadow-2xl">
              <div className="flex items-center gap-2 mb-2 text-text">
                <Brain size={16} />
                <h2 className="text-sm font-mono font-bold tracking-wide">{t.brain.lowEndTitle}</h2>
              </div>
              <p className="text-[12px] leading-relaxed text-text-muted font-mono mb-4">
                {highlightTerms(t.brain.lowEndBody, [t.brain.view2d, t.brain.view3d])}
              </p>
              <div className="flex gap-2">
                <button
                  onClick={dismissLowEndPrompt}
                  className="flex-1 flex items-center justify-center px-3 py-2 rounded border border-border text-text-muted text-xs font-mono hover:text-text hover:border-text/30 transition-colors"
                >
                  {t.brain.keep2d}
                </button>
                <button
                  onClick={() => setPrefer3D(true)}
                  className="flex-1 flex items-center justify-center px-3 py-2 rounded bg-text text-surface-0 text-xs font-mono font-bold hover:opacity-90 transition-opacity"
                >
                  {t.brain.use3d}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
