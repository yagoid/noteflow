import { useEffect, useRef, type RefObject } from 'react'
import {
  SYN_DIM,
  arcEdge,
  arcOffset,
  arcScale,
  arcSlack,
  cutPath,
  pointAt,
  synapseJitter,
  synapsePath,
  type SynPoint,
  type SynTangent,
} from '../../../lib/agentsSynapse'
import type { BrainNodeScreen } from '../brainSceneHandle'
import { useAgentsScene } from './sceneContext'

// The synapses of the agents view (SPEC § 9) and the arc of its cards (§ 5), in
// one requestAnimationFrame loop that never re-renders React. A 2D canvas over
// the brain (above the view's veil, under its columns) draws, in the brain's
// own line language (angular polylines with a dot on each vertex, a fixed
// jitter per line, an additive glow in dark themes, every line at 72 %):
//   - each project's node in the brain → its ganglion (the group's colour;
//     brighter for the focused one, fainter when the node faces away);
//   - the brain's core → each project an agent works on (cyan, impulses);
//   - each section of the focused ganglion → each of its tasks, as its state
//     says (dotted grey not handed over, dashed queued, a still, faint cyan
//     accepted by an agent, cyan with impulses running, a beating amber with
//     impulses back when it needs you, purple to review, red cut at 70 % with a ring when failed — orange when
//     interrupted —, a still muted grey with no signal (not running), a faint
//     green done), and → its "+ task" (dotted grey; dashed amber while a task
//     is being written there);
//   - the chosen card → the detail (grey).
// A new section → task line grows from the section (0.5 s; 45 ms apart when the
// project changes). With the detail open the lines step back; pointing at a
// section steps the other sections' lines back (their cards carry `is-dim`).
// With the detail open (not narrow) the brain's lines fade out: the brain is
// blurred and still behind the veil, a line into it reads as noise. Narrow:
// only the brain's lines, to the ganglia strip. The same with the 2D brain
// (BrainCanvas fills the same handle; a node panned out of the brain's room
// reads as facing away).
//
// The same loop moves each card along the arc (`translate`, and `--dx` on it /
// `--dxm` on the column, which the dotted lead of the state label reads so the
// labels line up) — an arc flattened to the room the column leaves right of
// its cards (arcScale), so a tall column does not push them out of it. The
// DOM is read only when something changed — a scroll, a resize, a mutation
// of the view, a transition or animation running (for its length), and once every 30 frames as a safety net —; between those the
// rects are the last ones. The brain's nodes are projected every frame (they
// turn round). Nothing is drawn while nothing moves (reduced motion, a still scene).
// A frame where something moved (the brain — which itself draws at ~30 fps
// under this view —, the DOM) is drawn at once, so the lines stay on the
// nodes; the lines' own animation (impulses, growing, beating) only at ~30 fps
// (with a task's detail open, once its lines have stepped back, at the rhythm
// of the running glyph's spinner: one frame per step of its `steps()`).
// The loop stops while the window is hidden.

/** What the loop needs of each project, by its note id. */
export interface SynapseProject {
  running: boolean
  waiting: boolean
}

export interface SynapseInfo {
  projects: ReadonlyMap<string, SynapseProject>
  focusedNoteId: string | null
  narrow: boolean
}

/** How long a change keeps the loop reading the DOM every frame (the view's transitions are ≤ 0.6 s). */
const LIVE_MS = 700
/** The safety net: a full read every this many frames anyway. */
const SAFETY_FRAMES = 30
/** The lines' own animation draws at ~30 fps: a little under 1000 / 30 ms, so rAF jitter does not skip a third frame at 60 Hz. */
const ANIM_MIN_GAP_MS = 29
/**
 * …and with a task's detail open (once the lines have stepped back), one frame per step of the
 * running glyph's spinner (`.agent-g-spin`, 0.9 s / 22 steps in agentTasks.css, ~24 fps): the
 * impulses then move like the spinner beside them. On a clock, not a gap, so a 60 Hz display shows
 * the same ~24 changes a second the CSS `steps()` does (a gap would round down to 20).
 */
const DETAIL_ANIM_STEP_MS = 900 / 22
const GROW_S = 0.5
const GROW_STAGGER_S = 0.045
/** Past this many, the lines of a project just focused grow together (a long column does not keep them waiting). */
const GROW_STAGGER_MAX = 16

interface Rect { left: number; top: number; right: number; bottom: number }

interface Chip {
  noteId: string
  left: number
  top: number
  width: number
  height: number
  focused: boolean
  rgb: string
}

interface Port {
  key: string
  section: string
  /** The task's view state; 'add' the "+ task", 'adding' its open field. */
  state: string
  x: number
  y: number
  right: number
  top: number
  fade: number
  dim: boolean
  selected: boolean
}

interface Dash { dash?: number[]; cut?: boolean; flow?: boolean; n?: number; ph?: number; rev?: boolean }

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/** Theme colours the lines use (their CSS variables). */
const VARS = ['--text', '--text-muted', '--cyan', '--accent', '--accent-2', '--accent-3', '--purple', '--red', '--orange'] as const
type VarName = (typeof VARS)[number]

/** "r g b" channels (a theme variable's value) → a canvas colour, darkened a touch on light themes (as the prototype). */
function channelsToRgb(raw: string, dark: boolean): string {
  const parts = raw.trim().split(/[\s,/]+/).map(Number).filter((n) => Number.isFinite(n))
  if (parts.length < 3) return 'rgb(128,128,128)'
  const m = dark ? 1 : 0.72
  return `rgb(${(parts[0] * m) | 0},${(parts[1] * m) | 0},${(parts[2] * m) | 0})`
}

export function AgentSynapses({ viewRef, info }: { viewRef: RefObject<HTMLDivElement | null>; info: SynapseInfo }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scene = useAgentsScene()
  const infoRef = useRef(info)
  useEffect(() => { infoRef.current = info })

  useEffect(() => {
    const view = viewRef.current
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!view || !canvas || !ctx) return

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    let reduced = motionQuery.matches
    let raf = 0
    let pageVisible = !document.hidden
    let windowVisible = true
    let dirty = true
    let liveUntil = 0
    let frameNo = 0
    let animated = true

    // ── colours ──
    let colorsStale = true
    let dark = true
    const color = {} as Record<VarName, string>
    const chipColors = new Map<string, { style: string; rgb: string }>()
    const readColors = () => {
      const root = document.documentElement
      dark = root.getAttribute('data-color-scheme') !== 'light'
      const cs = getComputedStyle(root)
      for (const v of VARS) color[v] = channelsToRgb(cs.getPropertyValue(v), dark)
      chipColors.clear()
      colorsStale = false
    }
    /** A ganglion's group colour: its `--gc`, resolved (a theme variable or a custom colour's channels). */
    const chipColor = (chip: HTMLElement, noteId: string): string => {
      const style = chip.getAttribute('style') ?? ''
      const known = chipColors.get(noteId)
      if (known && known.style === style) return known.rgb
      const rgb = channelsToRgb(getComputedStyle(chip).getPropertyValue('--gc'), dark)
      chipColors.set(noteId, { style, rgb })
      return rgb
    }

    // ── what was last read of the DOM (view coordinates) ──
    let W = 0, H = 0, dpr = 1
    let brainEl: HTMLElement | null = null
    let brainX = 0, brainY = 0
    let chips: Chip[] = []
    let sections: Array<{ id: string; x: number; y: number }> = []
    let ports: Port[] = []
    let gangClip: Rect | null = null
    let layoutClip: Rect | null = null
    let detail: { x: number; y: number } | null = null
    let hasSel = false
    let hasDetail = false
    const dxOf = new WeakMap<Element, number>()
    const dxmOf = new WeakMap<Element, number>()

    const measure = () => {
      const vr = view.getBoundingClientRect()
      const vx = vr.left, vy = vr.top
      const rel = (r: DOMRect): Rect => ({ left: r.left - vx, top: r.top - vy, right: r.right - vx, bottom: r.bottom - vy })
      const nd = Math.min(window.devicePixelRatio || 1, 2)
      if (vr.width !== W || vr.height !== H || nd !== dpr) {
        W = vr.width; H = vr.height; dpr = nd
        canvas.width = Math.max(1, Math.round(W * dpr))
        canvas.height = Math.max(1, Math.round(H * dpr))
      }
      const narrow = infoRef.current.narrow

      const handle = scene.current
      brainEl = handle ? handle.element() : null
      if (brainEl) {
        const br = brainEl.getBoundingClientRect()
        brainX = br.left - vx
        brainY = br.top - vy
      }
      const gang = view.querySelector<HTMLElement>('.av-gang')
      gangClip = gang ? rel(gang.getBoundingClientRect()) : null
      const layout = view.querySelector<HTMLElement>('.av-layout')
      layoutClip = narrow && layout ? rel(layout.getBoundingClientRect()) : null

      chips = []
      for (const chip of view.querySelectorAll<HTMLElement>('.av-chip[data-project]')) {
        const noteId = chip.dataset.project as string
        const r = (chip.querySelector('.av-chip-h') ?? chip).getBoundingClientRect()
        chips.push({ noteId, left: r.left - vx, top: r.top - vy, width: r.width, height: r.height, focused: chip.classList.contains('is-focused'), rgb: chipColor(chip, noteId) })
      }

      sections = []
      if (!narrow) {
        for (const sec of view.querySelectorAll<HTMLElement>('.av-chip.is-focused .av-sec[data-section]')) {
          const r = sec.getBoundingClientRect()
          sections.push({ id: sec.dataset.section as string, x: r.right - vx + 8, y: r.top + r.height / 2 - vy })
        }
      }

      ports = []
      hasDetail = view.classList.contains('has-detail')
      const fan = view.querySelector<HTMLElement>('.av-fan')
      hasSel = !!fan?.classList.contains('has-sel')
      const writes: Array<[HTMLElement, number]> = []
      let dxm = 0
      if (fan) {
        const fr = fan.getBoundingClientRect()
        const edge = arcEdge(fr.height)
        const mid = fr.top + fr.height / 2
        // The arc only as far as the column leaves room right of a card: in a tall window (a
        // maximised one, with the detail open) the whole arc would push the cards out of the
        // column, which cuts them off.
        const slack = arcSlack(fr.height)
        const cardEl = fan.querySelector<HTMLElement>('.av-card[data-key], .av-addf')
        const scale = cardEl ? arcScale(slack, fan.clientWidth - (parseFloat(getComputedStyle(fan).paddingLeft) || 0) - cardEl.offsetWidth) : 1
        dxm = narrow ? 0 : Math.round(slack * scale)
        // The cards and their "+ task" (the ports of the lines), and with them the section names and
        // their "N done", all on the arc.
        for (const el of fan.querySelectorAll<HTMLElement>('.av-card[data-key], .av-addt, .av-addf, .av-gh, .av-more')) {
          const card = el.classList.contains('av-card')
          const field = !card && el.classList.contains('av-addf')
          const port = card || field || el.classList.contains('av-addt')
          const r = el.getBoundingClientRect()
          const was = dxOf.get(el) ?? 0
          // The port: the box of a card (16 px down), the middle of a "+ task" (or of a name).
          const py = r.top + (card || field ? 16 : r.height / 2)
          const dx = narrow ? 0 : Math.round(arcOffset(py - mid, edge) * scale)
          if (dx !== was) writes.push([el, dx])
          if (!port) continue
          const section = card || field ? el.dataset.section : el.closest<HTMLElement>('.av-grp')?.dataset.section
          if (!section) continue
          ports.push({
            key: card ? `c:${el.dataset.key}` : `${field ? 'f' : 'a'}:${section}`,
            section,
            state: card ? el.dataset.state ?? 'open' : field ? 'adding' : 'add',
            x: r.left - was + dx - vx - (card || field ? 0 : 2),
            y: py - vy,
            right: r.right - was + dx - vx,
            top: r.top - vy,
            // The column's ends fade out: so do the lines to what is there.
            fade: narrow ? 1 : clamp01((py - fr.top - 14) / 34) * clamp01((fr.bottom - 14 - py) / 34),
            dim: el.classList.contains('is-dim'),
            selected: el.classList.contains('is-sel'),
          })
        }
      }
      const det = view.querySelector<HTMLElement>('.av-detail.is-open')
      if (det && hasDetail) {
        const r = det.getBoundingClientRect()
        detail = { x: r.left - vx, y: r.top - vy }
      } else detail = null

      // Writes after every read: one layout per frame at most.
      for (const [el, dx] of writes) {
        dxOf.set(el, dx)
        el.style.translate = dx ? `${dx}px 0` : ''
        el.style.setProperty('--dx', `${dx}px`)
      }
      if (fan && dxmOf.get(fan) !== dxm) {
        dxmOf.set(fan, dxm)
        fan.style.setProperty('--dxm', `${dxm}px`)
      }
    }

    // ── drawing (the prototype's syn / node, on the cached geometry) ──
    const jitters = new Map<string, number[]>()
    const jitterOf = (key: string) => {
      let j = jitters.get(key)
      if (!j) { j = synapseJitter(key); jitters.set(key, j) }
      return j
    }
    // A line whose ends did not move keeps its polyline.
    const paths = new Map<string, { ax: number; ay: number; bx: number; by: number; pts: SynPoint[] }>()
    const pathOf = (key: string, a: SynPoint, b: SynPoint, ta: SynTangent, tb: SynTangent): SynPoint[] => {
      const c = paths.get(key)
      if (c && Math.abs(c.ax - a[0]) < 0.25 && Math.abs(c.ay - a[1]) < 0.25 && Math.abs(c.bx - b[0]) < 0.25 && Math.abs(c.by - b[1]) < 0.25) return c.pts
      const pts = synapsePath(a, b, jitterOf(key), ta, tb)
      paths.set(key, { ax: a[0], ay: a[1], bx: b[0], by: b[1], pts })
      return pts
    }

    const polyline = (pts: readonly SynPoint[], end: number) => {
      ctx.beginPath()
      ctx.moveTo(pts[0][0], pts[0][1])
      for (let i = 1; i <= end; i++) ctx.lineTo(pts[i][0], pts[i][1])
    }
    const dot = (p: SynPoint, rgb: string, r: number, a: number) => {
      if (a <= 0.01) return
      ctx.globalAlpha = clamp01(a)
      ctx.fillStyle = rgb
      ctx.beginPath()
      ctx.arc(p[0], p[1], r, 0, Math.PI * 2)
      ctx.fill()
    }
    const ring = (p: SynPoint, rgb: string, r: number, a: number, width: number) => {
      if (a <= 0.01) return
      ctx.globalAlpha = clamp01(a)
      ctx.strokeStyle = rgb
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.arc(p[0], p[1], r, 0, Math.PI * 2)
      ctx.stroke()
    }
    const syn = (pts: readonly SynPoint[], rgb: string, alpha: number, t: number, o: Dash = {}) => {
      alpha *= SYN_DIM
      if (alpha <= 0.01 || pts.length < 2) return
      const end = o.cut ? Math.max(1, Math.floor((pts.length - 1) * 0.7)) : pts.length - 1
      ctx.strokeStyle = rgb
      ctx.setLineDash(o.dash ?? [])
      if (dark && alpha > 0.3) {
        ctx.globalCompositeOperation = 'lighter'
        ctx.globalAlpha = clamp01(alpha * 0.1)
        ctx.lineWidth = 4
        polyline(pts, end)
        ctx.stroke()
        ctx.globalCompositeOperation = 'source-over'
      }
      ctx.globalAlpha = clamp01(alpha)
      ctx.lineWidth = 1
      polyline(pts, end)
      ctx.stroke()
      ctx.setLineDash([])
      if (!o.dash && end > 1) {
        ctx.globalAlpha = clamp01(alpha * 0.9)
        ctx.fillStyle = dark ? color['--text'] : rgb
        ctx.beginPath()
        for (let i = 1; i < end; i++) {
          ctx.moveTo(pts[i][0] + 1.05, pts[i][1])
          ctx.arc(pts[i][0], pts[i][1], 1.05, 0, Math.PI * 2)
        }
        ctx.fill()
      }
      if (o.cut) ring(pts[end], rgb, 2.6, alpha, 1)
      if (o.flow && !reduced) {
        animated = true
        const n = o.n ?? 1
        for (let k = 0; k < n; k++) {
          const u = (t * 0.33 * (o.rev ? -1 : 1) + k / n + (o.ph ?? 0)) % 1
          const h = (u + 1) % 1
          for (let s = 0; s < 5; s++) {
            if (h - s * 0.022 < 0) continue
            const q = pointAt(pts, h - s * 0.022 * (o.rev ? -1 : 1))
            dot(q, rgb, 2.1 - s * 0.33, (1 - s * 0.2) * Math.sin(Math.PI * h))
          }
        }
      }
    }

    // ── the frame ──
    let detA = 0
    const born = new Map<string, number>()
    let fresh = true
    let lastFocus: string | null | undefined
    const nodeOut: BrainNodeScreen = { x: 0, y: 0, front: false }
    const coreOut: BrainNodeScreen = { x: 0, y: 0, front: false }
    let lastSum = NaN
    let lastDrawMs = -Infinity
    let lastDrawStep = -1

    const inClip = (p: SynPoint, narrow: boolean): boolean => {
      if (gangClip && (p[0] < gangClip.left - 8 || p[0] > gangClip.right + 8 || p[1] < gangClip.top - 8 || p[1] > gangClip.bottom + 8)) return false
      if (narrow && layoutClip && (p[1] < layoutClip.top || p[1] > layoutClip.bottom)) return false
      return true
    }

    const draw = (t: number) => {
      const info = infoRef.current
      const narrow = info.narrow
      animated = false
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.globalAlpha = 1
      ctx.clearRect(0, 0, W, H)

      const target = hasDetail ? 1 : 0
      if (reduced || Math.abs(target - detA) < 0.005) detA = target
      else { detA += (target - detA) * 0.14; animated = true }

      if (info.focusedNoteId !== lastFocus) {
        lastFocus = info.focusedNoteId
        born.clear()
        paths.clear()
        fresh = true
      }

      // The brain → the ganglia, and the core → the projects an agent works on. With the
      // detail open the brain is blurred and still behind the veil (not in narrow): its
      // lines fade out with it, impulses and rings too.
      const handle = scene.current
      const brainA = narrow ? 1 : 1 - detA
      if (handle && brainEl && brainA > 0.01) {
        const c = handle.projectCore(coreOut)
        const core: SynPoint | null = c ? [c.x + brainX, c.y + brainY] : null
        let anyRunning = false
        for (const chip of chips) {
          const p = info.projects.get(chip.noteId)
          if (!p) continue
          const q = handle.projectNote(chip.noteId, nodeOut)
          if (!q) continue
          const a: SynPoint = [q.x + brainX, q.y + brainY]
          const front = q.front
          const b: SynPoint = narrow ? [chip.left + chip.width / 2, chip.top - 2] : [chip.left - 2, chip.top + chip.height / 2]
          // A ganglion scrolled out of its column (or under the brain's band) has no line.
          if (!inClip(b, narrow)) continue
          const f = chip.focused
          const live = p.running
          const ph = (jitterOf(`N${chip.noteId}`)[0] + 1) / 2
          if (live) anyRunning = true
          if (live && core) syn(pathOf(`L${chip.noteId}`, core, a, 'h', 'h'), color['--cyan'], 0.55 * (1 - detA * 0.7) * brainA, t, { flow: true, ph })
          const alpha = (f ? 0.85 : 0.38) * (front ? 1 : 0.55) * (1 - detA * (f ? 0.35 : 0.7)) * brainA
          const tan: SynTangent = narrow ? 'v' : 'h'
          syn(pathOf(`N${chip.noteId}`, a, b, tan, tan), live ? color['--cyan'] : chip.rgb, alpha, t, { flow: live, n: 2, ph })
          dot(a, chip.rgb, f ? 3.6 : 2.6, brainA)
          if (p.waiting) {
            const g = reduced ? 0.5 : (t * 0.7) % 1
            if (!reduced) animated = true
            ring(a, color['--accent-3'], 4 + g * 12, 0.85 * (1 - g) * brainA, 1.2)
          }
          dot(b, chip.rgb, f ? 2.6 : 2, (f ? 1 : 0.7) * brainA)
        }
        if (core && anyRunning) {
          dot(core, color['--cyan'], 3.4, brainA)
          const g = reduced ? 0.4 : (t * 0.6) % 1
          if (!reduced) animated = true
          ring(core, color['--cyan'], 4 + g * 14, 0.6 * (1 - g) * brainA, 1)
        }
      }

      // The focused project: each section → its tasks and its "+ task" (not in narrow).
      if (!narrow) {
        const focusRgb = chips.find((c) => c.focused)?.rgb ?? color['--text-muted']
        for (const sec of sections) {
          const a: SynPoint = [sec.x, sec.y]
          if (!inClip(a, narrow)) continue
          let used = false
          ports.forEach((q, qi) => {
            if (q.section !== sec.id) return
            used = true
            const dim = q.fade * (q.dim ? 0.25 : 1) * (hasSel && !q.selected ? 0.45 : 1)
            if (dim <= 0.01) return
            let pts = pathOf(`T${q.key}`, a, [q.x, q.y], 'h', 'h')
            let b0 = born.get(q.key)
            if (b0 === undefined) { b0 = t + (fresh ? Math.min(qi, GROW_STAGGER_MAX) * GROW_STAGGER_S : 0); born.set(q.key, b0) }
            const g = reduced ? 1 : Math.min(1, (t - b0) / GROW_S)
            if (g < 1) {
              animated = true
              if (g <= 0) return
              pts = cutPath(pts, 1 - Math.pow(1 - g, 3))
              if (pts.length < 2) return
            }
            switch (q.state) {
              case 'add': syn(pts, color['--text-muted'], 0.3 * dim, t, { dash: [1, 4] }); break
              case 'adding': syn(pts, color['--accent'], 0.8 * dim, t, { dash: [4, 4] }); break
              case 'queued': syn(pts, focusRgb, 0.6 * dim, t, { dash: [4, 4] }); break
              // An agent has it and has not started: running's colour, solid and still.
              case 'accepted': syn(pts, color['--cyan'], 0.45 * dim, t); break
              case 'running': syn(pts, color['--cyan'], 0.95 * dim, t, { flow: true, ph: q.y * 0.01 }); break
              // Not running (nothing heard for a while): still, in the muted grey of its box.
              case 'no-signal': syn(pts, color['--text-muted'], 0.45 * dim, t); break
              case 'waiting':
                if (!reduced) animated = true
                syn(pts, color['--accent-3'], (reduced ? 0.9 : 0.6 + 0.35 * Math.sin(t * 3.2)) * dim, t, { flow: true, rev: true, ph: 0.3 })
                break
              case 'failed': syn(pts, color['--red'], 0.8 * dim, t, { cut: true }); break
              case 'interrupted': syn(pts, color['--orange'], 0.8 * dim, t, { cut: true }); break
              case 'review': syn(pts, color['--purple'], 0.8 * dim, t); break
              case 'done': syn(pts, color['--accent-2'], 0.35 * dim, t); break
              default: syn(pts, color['--text-muted'], 0.42 * dim, t, { dash: [1, 4] })
            }
          })
          if (used) dot(a, color['--text'], 1.8, 0.8)
        }
        if (ports.length > 0) fresh = false

        // The chosen card → its detail.
        const sel = ports.find((q) => q.selected)
        if (detA > 0.03 && sel && detail) {
          const a: SynPoint = [sel.right + 2, sel.top + 16]
          const b: SynPoint = [detail.x - 2, detail.y + 26]
          syn(pathOf('D', a, b, 'h', 'h'), color['--text'], 0.5 * detA, t)
          dot(a, color['--text'], 2, 0.8 * detA)
          dot(b, color['--text'], 2.4, 0.8 * detA)
        }
      }
      ctx.globalAlpha = 1
    }

    /** Where the brain's nodes are now, summed: did the scene move since the last frame? */
    const brainSum = (): number => {
      const handle = scene.current
      if (!handle) return 0
      let sum = 0
      const c = handle.projectCore(coreOut)
      if (c) sum += c.x + c.y * 3
      for (const chip of chips) {
        const q = handle.projectNote(chip.noteId, nodeOut)
        if (q) sum += q.x * 1.7 + q.y * 2.3
      }
      return sum
    }

    const frame = (ms: number) => {
      raf = 0
      try {
        const handle = scene.current
        const el = handle ? handle.element() : null
        let changed = colorsStale
        if (colorsStale) readColors()
        frameNo++
        if (dirty || ms < liveUntil || frameNo % SAFETY_FRAMES === 0 || el !== brainEl) {
          dirty = false
          measure()
          changed = true
        }
        const sum = brainSum()
        if (Math.abs(sum - lastSum) > 0.05 || Number.isNaN(lastSum) !== Number.isNaN(sum)) changed = true
        lastSum = sum
        const step = Math.floor(ms / DETAIL_ANIM_STEP_MS)
        const due = hasDetail && detA === 1 ? step !== lastDrawStep : ms - lastDrawMs >= ANIM_MIN_GAP_MS
        if (changed || (animated && due)) {
          lastDrawMs = ms
          lastDrawStep = step
          draw(ms / 1000)
        }
      } finally {
        sync()
      }
    }

    function sync() {
      const run = pageVisible && windowVisible
      if (run && !raf) raf = requestAnimationFrame(frame)
      else if (!run && raf) { cancelAnimationFrame(raf); raf = 0 }
    }

    // ── what makes the loop read the DOM again ──
    const markDirty = () => { dirty = true }
    const markLive = () => {
      dirty = true
      liveUntil = performance.now() + LIVE_MS
    }
    const ro = new ResizeObserver(markLive)
    ro.observe(view)
    const mo = new MutationObserver(markLive)
    // (Not `style`: the loop writes the arc there itself.)
    mo.observe(view, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] })
    const themeMo = new MutationObserver(() => { colorsStale = true; markDirty() })
    themeMo.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-color-scheme', 'data-theme'] })
    const liveEvents = ['transitionrun', 'transitionend', 'animationstart', 'animationend'] as const
    for (const name of liveEvents) view.addEventListener(name, markLive)
    view.addEventListener('scroll', markDirty, true)
    const onMotion = () => { reduced = motionQuery.matches; markDirty() }
    motionQuery.addEventListener('change', onMotion)
    const onPage = () => { pageVisible = !document.hidden; markDirty(); sync() }
    document.addEventListener('visibilitychange', onPage)
    const offWindow = window.noteflow?.onWindowVisibility?.((visible) => {
      windowVisible = visible
      markDirty()
      sync()
    })
    sync()

    return () => {
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      pageVisible = false
      ro.disconnect()
      mo.disconnect()
      themeMo.disconnect()
      for (const name of liveEvents) view.removeEventListener(name, markLive)
      view.removeEventListener('scroll', markDirty, true)
      motionQuery.removeEventListener('change', onMotion)
      document.removeEventListener('visibilitychange', onPage)
      offWindow?.()
    }
  }, [scene, viewRef])

  return <canvas ref={canvasRef} className="av-syn" aria-hidden />
}
