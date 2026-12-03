import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AlertTriangle, AppWindow, Play, Share2, Smartphone, Terminal } from 'lucide-react'
import { tf } from '../../i18n/format'
import { useT } from '../../i18n/useT'
import { AgentStateGlyph } from '../Editor/AgentGlyphs'
import { TONE_TEXT } from './statusTone'

/** The lists of Settings → Agent tasks a node of the diagram goes to. */
export type AgentsMapTarget = 'run' | 'finish' | 'remote'

export interface AgentsMapProps {
  /** The feature is on: off, the whole diagram is dimmed and explains it (its nodes go nowhere). */
  on: boolean
  /** Why Run can't be used on this computer with what is chosen (short, the Run connector's chip); null when it can. */
  blocked: string | null
  /** What Run opens (Claude Code, Codex app…). */
  agent: string
  /** It opens in a terminal or as a desktop app. */
  inTerminal: boolean
  /** The agent node's second line: "Terminal · Opus 5.5 · high", "App". */
  agentDetail: string
  parallel: boolean
  /** The "When finished" node's second line: "To review · no commit". */
  finishDetail: string
  /** The task is checked off when it finishes (its glyph: done; else to review). */
  checkOff: boolean
  /** Other computers: this one runs their requests, or can ask some (the node is lit). */
  remoteActive: boolean
  /** This computer runs requests from other devices (its icon: a phone). */
  remoteHost: boolean
  /** The "Other computers" node's second line ("receives from 2 devices", "asks Laptop", "none"). */
  remoteDetail: string
  /** Requests run with "Everything": "· without asking" in the warning colour after remoteDetail. */
  remoteUnattended: boolean
  onJump: (target: AgentsMapTarget) => void
}

// Dotted grid behind the nodes, from the theme's ink so it works on all themes (as SyncMap).
const BACKDROP_STYLE: CSSProperties = {
  backgroundImage: 'radial-gradient(rgb(var(--text) / 0.07) 1px, transparent 1px)',
  backgroundSize: '16px 16px',
}

// Below this width (px) the row of nodes doesn't fit (132 + 170 + 132 + two 24 px connectors + padding): it stacks.
const STACK_BELOW = 540

/** The diagram is narrower than STACK_BELOW. */
function useStacked() {
  const ref = useRef<HTMLDivElement>(null)
  const [stacked, setStacked] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setStacked(el.clientWidth < STACK_BELOW)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, stacked }
}

/**
 * The diagram of Settings → Agent tasks' status card (prototype "A2 · Circuit + lists",
 * chosen 2026-12-03): your task —▶ Run→ the agent Run opens —in parallel→ when finished,
 * and under it a branch to the other computers. Each node is a button that goes to its
 * list (onJump). The Run connector is solid in the accent colour with a dot running along
 * it while Run is ready; dashed in the warning colour, with the reason as its chip, when Run
 * can't be used here; dashed grey with the feature off — then the whole diagram is dimmed
 * and its nodes are plain (it only explains the feature). In a narrow panel it stacks.
 */
export function AgentsMap(props: AgentsMapProps) {
  const t = useT()
  const m = t.settings.agents.map
  const runLabel = t.editor.agentTask.run.label
  const { on, blocked, agent, inTerminal, agentDetail, parallel, finishDetail, checkOff } = props
  const { remoteActive, remoteHost, remoteDetail, remoteUnattended, onJump } = props
  const { ref, stacked } = useStacked()
  const ready = on && !blocked
  const finishWord = (checkOff ? m.checkedOff : m.toReview).toLowerCase()
  const summary = tf(m.summary, { agent, finish: finishWord })
  const jump = (target: AgentsMapTarget) => (on ? () => onJump(target) : undefined)
  const remoteSub = remoteUnattended ? `${remoteDetail} · ${m.withoutAsking}` : remoteDetail

  return (
    <div
      ref={ref}
      // Off it is only an illustration: one image described in words. On, a group of buttons.
      role={on ? 'group' : 'img'}
      aria-label={summary}
      className={`rounded-[10px] border border-solid border-border bg-surface-1/50 px-[18px] pt-[22px] pb-[18px] font-mono transition-opacity ${
        on ? '' : 'opacity-[0.55] select-none'
      }`}
      style={BACKDROP_STYLE}
    >
      <div className={`flex ${stacked ? 'flex-col items-stretch' : 'items-center'}`}>
        <MapNode
          stacked={stacked}
          icon={<AgentStateGlyph tone="queued" size={15} />}
          title={m.task}
          sub={m.taskSub}
          aria={m.taskAria}
          onClick={jump('run')}
        />
        <Connector
          stacked={stacked}
          line={!on ? 'off' : blocked ? 'warn' : 'on'}
          live={ready}
          chip={
            blocked ? (
              <span className={`flex items-center gap-1 ${TONE_TEXT.warn}`}>
                <AlertTriangle size={10} aria-hidden />
                {blocked}
              </span>
            ) : (
              <>
                <Play size={9} aria-hidden />
                {runLabel}
              </>
            )
          }
        />
        <MapNode
          stacked={stacked}
          variant={blocked && on ? 'blocked' : 'provider'}
          icon={inTerminal ? <Terminal size={17} /> : <AppWindow size={17} />}
          title={agent}
          sub={agentDetail}
          aria={tf(m.providerAria, { agent, detail: agentDetail })}
          onClick={jump('run')}
        />
        <Connector stacked={stacked} line={ready ? 'on' : 'off'} chip={parallel ? m.parallel : m.sequential} />
        <MapNode
          stacked={stacked}
          icon={<AgentStateGlyph tone={checkOff ? 'done' : 'review'} size={15} />}
          title={t.settings.agents.groupFinish}
          sub={finishDetail}
          aria={tf(m.finishAria, { detail: finishDetail })}
          onClick={jump('finish')}
        />
      </div>

      {/* ── The branch down to the other computers ── */}
      <div className="flex flex-col items-center">
        <div
          aria-hidden
          className={`h-4 border-l border-solid ${on && remoteActive ? 'border-accent/60' : 'border-dashed border-text-muted/50'}`}
        />
        <MapNode
          stacked={stacked}
          fit
          variant={remoteActive ? 'normal' : 'dim'}
          icon={remoteHost ? <Smartphone size={14} /> : <Share2 size={14} />}
          title={t.settings.agents.groupRemote}
          sub={
            remoteUnattended ? (
              <>
                {remoteDetail} · <span className={TONE_TEXT.warn}>{m.withoutAsking}</span>
              </>
            ) : (
              remoteDetail
            )
          }
          aria={tf(m.remoteAria, { detail: remoteSub })}
          onClick={jump('remote')}
        />
      </div>
    </div>
  )
}

const NODE_VARIANT = {
  normal: 'w-[132px] px-2.5 py-[7px] border-border bg-surface-1 text-text',
  provider: 'w-[170px] px-[11px] py-[9px] border-accent bg-surface-1 ring-[3px] ring-accent/15 text-text',
  blocked: 'w-[170px] px-[11px] py-[9px] border-yellow-400/70 bg-surface-1 text-text',
  dim: 'w-[132px] px-2.5 py-[7px] border-dashed border-border bg-surface-0 text-text-muted',
} as const

/** A node: an icon, a bold title and a muted line. A button while it goes somewhere (onClick), a plain box otherwise. */
function MapNode({
  icon,
  title,
  sub,
  aria,
  onClick,
  stacked,
  variant = 'normal',
  fit = false,
}: {
  icon: ReactNode
  title: string
  sub: ReactNode
  aria: string
  onClick?: () => void
  stacked: boolean
  variant?: keyof typeof NODE_VARIANT
  /** Grow to its content (from min 170 px) instead of the variant's width. */
  fit?: boolean
}) {
  const width = stacked ? '!w-full' : fit ? '!w-auto min-w-[170px] max-w-full' : ''
  const className = `flex flex-shrink-0 items-center gap-2 min-w-0 rounded-[9px] border border-solid text-left leading-tight ${NODE_VARIANT[variant]} ${width} ${
    onClick ? 'cursor-pointer hover:border-text/35 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent/70 focus-visible:outline-offset-1' : ''
  }`
  const body = (
    <>
      <span className="flex flex-shrink-0" aria-hidden>{icon}</span>
      <span className="min-w-0 flex flex-col">
        <span className="text-[11px] font-semibold truncate">{title}</span>
        <span className="mt-0.5 text-[9.5px] text-text-muted truncate">{sub}</span>
      </span>
    </>
  )
  return onClick ? (
    <button type="button" className={className} aria-label={aria} title={aria} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={className} aria-hidden>
      {body}
    </div>
  )
}

const LINE = {
  on: 'border-solid border-accent/60',
  warn: 'border-dashed border-yellow-400/80',
  off: 'border-dashed border-text-muted/45',
} as const

/** A connector between two nodes with its chip in the middle; `live`: the dot that runs along it. */
function Connector({ stacked, line, chip, live = false }: { stacked: boolean; line: keyof typeof LINE; chip: ReactNode; live?: boolean }) {
  return (
    <div
      aria-hidden
      className={`relative ${LINE[line]} ${stacked ? 'self-center h-[30px] w-0 border-l' : 'flex-1 min-w-[24px] h-0.5 border-t'}`}
    >
      <span
        className={`absolute z-10 flex items-center gap-1 px-[7px] py-px rounded-full border border-solid border-border bg-surface-0 text-[9.5px] text-text/80 whitespace-nowrap ${
          stacked ? 'top-1/2 left-3 -translate-y-1/2' : 'left-1/2 top-0 -translate-x-1/2 -translate-y-[55%]'
        }`}
      >
        {chip}
      </span>
      {live && !stacked && <span className="agents-map-live" />}
    </div>
  )
}
