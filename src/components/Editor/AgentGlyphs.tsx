import type { AgentBoxGlyph, AgentTone } from '../../lib/agentTaskUi'
import './agentTasks.css'

// The drawn glyphs of agent tasks (agentTasks.css styles them):
//   - AgentStateGlyph ("orbit"): one ring per state that fills as the task
//     goes — the text chip, the report's head and the queue bar's counts;
//   - AgentTaskBoxGlyph: a task's own checkbox drawn with its state — running
//     (its border runs), done (the tick with a spark), accepted (a solid
//     border with the queue's spark), or a state that asks for a look (a dot
//     on the corner, the pause bars) — AgentTaskBox;
// The stroke of the ones that wait says how far an agent has committed: dashed
// = queued, solid and still = accepted, moving = running.
//   - AgentHandOverGlyph: the dashed tick with a spark, "hand it to an agent"
//     — the pill over a text selection.
// All of them draw in `currentColor` on a 16-unit grid; the state's colour
// comes from the CSS (`.agent-tone--<tone>`). Their animations stop with
// prefers-reduced-motion.

/** A four-point spark centred on (x, y) with radius r, filled. */
function sparkPath(x: number, y: number, r: number): string {
  const a = +(r * 0.3).toFixed(3)
  const b = +(r * 0.7).toFixed(3)
  return `M${x} ${y - r}l${a} ${b} ${b} ${a} -${b} ${a} -${a} ${b} -${a} -${b} -${b} -${a} ${b} -${a}z`
}

const R = 5.75

function orbit(tone: AgentTone) {
  switch (tone) {
    case 'queued':
      return (
        <>
          <circle cx="8" cy="8" r={R} strokeDasharray="2.2 1.9" />
          <path d="M5.6 8.2l1.6 1.6 3.2-3.5" />
        </>
      )
    case 'accepted':
      return (
        <>
          <circle cx="8" cy="8" r={R} />
          <path d="M5.6 8.2l1.6 1.6 3.2-3.5" />
        </>
      )
    case 'running':
      return (
        <>
          <circle cx="8" cy="8" r={R} opacity=".22" />
          <g className="agent-g-spin"><path d="M8 2.25a5.75 5.75 0 0 1 5.75 5.75" /></g>
        </>
      )
    case 'waiting':
      return (
        <>
          <circle cx="8" cy="8" r={R} />
          <circle cx="8" cy="8" r="2.3" fill="currentColor" stroke="none" className="agent-g-pulse" />
        </>
      )
    case 'review':
      return (
        <>
          <circle cx="8" cy="8" r={R} />
          <path d="M8 8V4.1A3.9 3.9 0 1 1 4.1 8z" fill="currentColor" stroke="none" />
        </>
      )
    case 'done':
      return (
        <>
          <circle cx="8" cy="8" r="6.6" fill="currentColor" stroke="none" />
          <path d="M5.2 8.2l1.9 1.9 3.7-4" className="agent-g-cut" strokeWidth="1.7" />
        </>
      )
    case 'failed':
      return (
        <>
          <circle cx="8" cy="8" r={R} />
          <path d="M6.1 6.1l3.8 3.8M9.9 6.1l-3.8 3.8" />
        </>
      )
    case 'interrupted':
      return (
        <>
          <circle cx="8" cy="8" r={R} />
          <path d="M6.7 5.9v4.2M9.3 5.9v4.2" />
        </>
      )
    case 'no-signal':
      return (
        <g className="agent-g-fade">
          <circle cx="8" cy="8" r={R} strokeDasharray=".1 2.7" strokeWidth="1.9" />
        </g>
      )
    default:
      // A state this version has no name for: an empty, dotted ring.
      return <circle cx="8" cy="8" r={R} strokeDasharray="1.4 2" opacity=".7" />
  }
}

/** The "orbit" glyph of a state, in the state's colour. */
export function AgentStateGlyph({ tone, size = 16, className }: { tone: AgentTone; size?: number; className?: string }) {
  return (
    <svg
      className={`agent-g agent-tone--${tone}${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden
    >
      {orbit(tone)}
    </svg>
  )
}

// The checkbox drawn by hand: same box as the editor's CSS checkbox (14 px,
// 1.5 px border, radius 3) on a 14-unit grid, so it lines up with its neighbours.
const BOX = { x: 0.75, y: 0.75, width: 12.5, height: 12.5, rx: 2.25 }

/** The states drawn in the task's own checkbox: agentBoxGlyph (running, done) + agentBoxTint (accepted, and the ones that ask for a look). */
export type AgentBoxDrawing = AgentBoxGlyph | 'accepted' | 'waiting' | 'review' | 'failed' | 'interrupted' | 'no-signal'
/**
 * Every box the agents view of the brain draws (one per task, whatever its
 * state): the editor's drawings, plus the two the editor leaves to its own CSS
 * checkbox — a plain box (no agent has it) and a queued one (dashed, a spark on
 * its corner).
 */
export type AgentBoxKind = AgentBoxDrawing | 'open' | 'queued'

/** A dot on the box's top-right corner (waiting, review, failed): a ring of the page's colour lifts it off the border. */
function cornerDot(pulse = false, small = false) {
  return <circle cx="12.95" cy="1.05" r={small ? 2.1 : 2.6} fill="currentColor" className={`agent-box-g-dot${pulse ? ' agent-box-g-pulse' : ''}`} />
}

/**
 * A task's checkbox drawn with its agent state: accepted (the queue's box with
 * its border solid), running (the border runs), done (tick + spark),
 * waiting (the box glows, its corner dot pulses), to review / failed (a dot on the corner), interrupted (pause bars in the box),
 * no signal (a dotted border that fades, as its orbit glyph).
 * Strokes thinner than the 1.5 of the CSS box: a centred SVG stroke in a
 * bright colour reads heavier.
 */
export function AgentTaskBoxGlyph({ kind, size = 14 }: { kind: AgentBoxKind; size?: number }) {
  // Drawn smaller (the agents view, 12 px): the corner's dot and spark shrink with the box.
  const small = size <= 12
  const spark = sparkPath(12.8, 1.2, small ? 3.2 : 4)
  const body = (() => {
    switch (kind) {
      case 'open':
        return <rect {...BOX} strokeWidth="1.2" opacity=".7" />
      case 'queued':
        return (
          <>
            <rect {...BOX} strokeWidth="1.2" strokeDasharray="2.2 2.2" />
            <path d={spark} stroke="none" className="agent-box-g-spark agent-box-g-spark--queued" />
          </>
        )
      case 'accepted':
        return (
          <>
            <rect {...BOX} strokeWidth="1.2" opacity=".75" />
            <path d={spark} fill="currentColor" stroke="none" className="agent-box-g-spark" />
          </>
        )
      case 'running':
        return (
          <>
            <rect {...BOX} opacity=".35" strokeWidth="1.1" />
            <rect {...BOX} pathLength={40} strokeDasharray="9 31" strokeWidth="1.4" className="agent-g-march" />
          </>
        )
      case 'done':
        return (
          <>
            <rect {...BOX} className="agent-box-g-fill" strokeWidth="1.1" />
            <path d="M4.2 7.2l1.9 1.9 3.7-4" strokeWidth="1.1" />
            <path d={spark} fill="currentColor" stroke="none" className="agent-box-g-spark" />
          </>
        )
      case 'waiting':
        return (
          <g className="agent-box-g-glow">
            <rect {...BOX} strokeWidth="1.3" />
            {cornerDot(true, small)}
          </g>
        )
      case 'interrupted':
        return (
          <>
            <rect {...BOX} strokeWidth="1.1" />
            <path d="M5.6 4.6v4.8M8.4 4.6v4.8" strokeWidth="1.3" />
          </>
        )
      case 'no-signal':
        return (
          <g className="agent-g-fade">
            <rect {...BOX} strokeDasharray=".1 3.195" strokeDashoffset="-1.6" strokeWidth="1.9" />
          </g>
        )
      default:
        // review, failed
        return (
          <>
            <rect {...BOX} strokeWidth="1.1" />
            {cornerDot(false, small)}
          </>
        )
    }
  })()
  return (
    <svg className={`agent-box-g agent-tone--${kind}`} width={size} height={size} viewBox="0 0 14 14" aria-hidden>
      {body}
    </svg>
  )
}

/** The spark on the corner of a queued task's (dashed) plain box: agentTasks.css places it. */
export function AgentQueuedSpark() {
  return (
    <svg className="agent-box-queued-spark" width="10" height="10" viewBox="0 0 10 10" aria-hidden>
      <path d={sparkPath(5, 5, 4)} />
    </svg>
  )
}

/** "Hand it to an agent": a dashed tick with a spark. */
export function AgentHandOverGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg className="agent-g" width={size} height={size} viewBox="0 0 16 16" aria-hidden>
      <path d="M2.8 8.6l3.1 3.1L12.6 4.4" strokeDasharray="1.5 2.1" />
      <path d={sparkPath(13.6, 2.4, 1.9)} fill="currentColor" stroke="none" />
    </svg>
  )
}
