import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MutableRefObject } from 'react'
import { Maximize, Minus, Plus, Search } from 'lucide-react'
import { useThemeStore } from '../../stores/themeStore'
import { useT } from '../../i18n/useT'
import { plural, tf } from '../../i18n/format'
import { isCustomColor } from '../../lib/tagColors'
import { readBrainPalette } from './brainColors'
import { useConstellationLayout, boxOf, type Box, type ConstellationLayout, type LayoutNode } from './useForceLayout'
import {
  ageAgo, ageStamp, drawAnimated, drawStatic, drawnRadius, hoursSince, WAVE_MS,
  type Cam, type CanvasPalette, type CanvasWords, type DrawState, type Emphasis, type Recent, type Wave,
} from './brainCanvasDraw'
import type { BrainGraphModel } from './useBrainGraph'
import type { BrainNodeScreen, BrainSceneHandle, BrainScenePace } from './brainSceneHandle'

/**
 * Where the 2D brain is shown: the Brain mode (the whole area), the agents view (framed in the
 * free room left of its columns) or the agents view's narrow layout (the band on top).
 */
export type BrainCanvasView = 'brain' | 'agents' | 'agents-narrow'

interface Props {
  model: BrainGraphModel
  showContentEdges: boolean
  onOpenGroup: (groupId: string) => void
  highlightedNoteIds?: Set<string>   // notes cited by the latest chat answer / projects an agent works on — kept "lit"
  // Clicking a note/section node reports it (with the click position) so a pinned
  // preview card can open next to it.
  onNodeActivate: (noteId: string, sectionId: string | undefined, clientX: number, clientY: number) => void
  /** Filled with the 2D brain's handle while mounted (brainSceneHandle.ts): the agents view's synapses and waves. */
  handleRef?: MutableRefObject<BrainSceneHandle | null>
  view?: BrainCanvasView
  pace?: BrainScenePace
  /** Agents mode: the projects' note ids, and the focused one. */
  agentProjects?: ReadonlySet<string>
  focusedProject?: string | null
}

const MIN_K = 0.2
const MAX_K = 8
/** Camera moves (fit, a group, the search) ease in this long; the hover's fade in this. */
const TWEEN_MS = 520
const FADE_MS = 200
/** The animated layer's rhythm (~30 fps). */
const ANIM_GAP_MS = 33
const MONO = "'JetBrains Mono', ui-monospace, monospace"
/** How far a group's callout reaches past its box, roughly (screen px): kept inside the frame. */
const CALLOUT_PX = 120
/** In the agents view, how much closer than a strict fit of the nodes the brain starts. */
const AGENTS_ZOOM = 1.25

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const cssColor = (c: string) => (isCustomColor(c) ? c : `rgb(var(${c}))`)

/** Is the user typing somewhere? Then `0` and `/` are characters. */
function typingIn(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !(el instanceof HTMLElement)) return false
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)
}

/** The width of the agents view's brain column: its `--av-wl` (agentsView.css), computed the same way. */
const agentsWl = (W: number) => clamp(W - 882, W * 0.22, W * 0.35)

/** The room the brain is framed in, per view (CSS px of the canvas). */
function viewRect(view: BrainCanvasView, W: number, H: number) {
  if (view === 'agents-narrow') return { x: 0, y: 36, w: W, h: Math.max(40, H - 44) }
  if (view === 'agents') return { x: 10, y: 56, w: Math.max(40, agentsWl(W) - 20), h: Math.max(40, H - 76) }
  return { x: 0, y: 44, w: W, h: Math.max(40, H - 84) }
}

/**
 * The camera that frames `b` in `R`, `pad` px in from its edges (`padX` at the sides: the groups'
 * callouts reach out of their boxes by a fixed amount of screen px, past the bounds of the nodes).
 */
function fitCam(b: Box, R: { x: number; y: number; w: number; h: number }, pad: number, maxK = 2.6, padX = pad): Cam {
  const w = Math.max(1, b.x1 - b.x0), h = Math.max(1, b.y1 - b.y0)
  const k = clamp(Math.min(Math.max(20, R.w - 2 * padX) / w, Math.max(20, R.h - 2 * pad) / h, maxK), MIN_K, MAX_K)
  return { k, x: R.x + R.w / 2 - ((b.x0 + b.x1) / 2) * k, y: R.y + R.h / 2 - ((b.y0 + b.y1) / 2) * k }
}

/** What the engine (the effect below) exposes to the component's other effects and the tools. */
interface Engine {
  dirty: () => void
  retarget: () => void
  fit: (anim: boolean) => void
  fitIds: (ids: ReadonlySet<string>, maxK: number) => void
  zoomBy: (f: number) => void
  setLegendHover: (group: number | null) => void
  /** Where a node is on screen now (CSS px of the canvas), or null. */
  screenOf: (id: string) => { x: number; y: number } | null
  /** A new layout: `sameGraph` = the same nodes and edges (`key`), only their data changed. */
  layoutChanged: (sameGraph: boolean) => void
}

export function BrainCanvas({
  model, showContentEdges, onOpenGroup, highlightedNoteIds, onNodeActivate, handleRef,
  view = 'brain', pace = 'full', agentProjects, focusedProject = null,
}: Props) {
  const t = useT()
  const c = t.brain.canvas
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const engineRef = useRef<Engine | null>(null)
  const [width, setWidth] = useState(0)
  const [query, setQuery] = useState('')
  // The user moved the camera since the last fit: the agents view shows its "fit the brain back".
  const [camMoved, setCamMoved] = useState(false)
  // Agents: where that button goes (its top, CSS px), at the bottom of the brain's free room, above
  // the dock — the GPU notice takes the top of that room.
  const [fitBackTop, setFitBackTop] = useState<number | null>(null)

  const activeThemeId = useThemeStore((s) => s.activeThemeId)
  const accentOverride = useThemeStore((s) => s.accentOverride)
  const fontOverride = useThemeStore((s) => s.fontOverride)
  // The theme's colours and fonts, re-read when the theme (or its accent / font) changes.
  const look = useMemo(() => {
    const p = readBrainPalette()
    const root = document.documentElement
    const pal: CanvasPalette = {
      bg: p.bg, text: p.text, muted: p.textMuted, accent: p.color('--accent'), pink: p.color('--pink'),
      dark: root.getAttribute('data-color-scheme') !== 'light', color: p.color,
    }
    const sans = getComputedStyle(root).getPropertyValue('--app-font-family').trim() || "'Inter', system-ui, sans-serif"
    return { pal, sans }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeThemeId, accentOverride, fontOverride])

  const layout = useConstellationLayout(model)

  const words = useMemo<CanvasWords>(() => ({
    age: c.age, ago: c.ago,
    hud: (k, notes, relations, lastH) => {
      const lines = [tf(c.hudZoom, { k: k.toFixed(2) }), `${plural(c.hudNotes, notes)} · ${plural(c.hudRelations, relations)}`]
      if (Number.isFinite(lastH)) lines.push(tf(c.hudLastEdit, { when: ageAgo(lastH, c) }))
      return lines
    },
    groupLine: (notes, lastH) => Number.isFinite(lastH) ? `${notes} · ${ageStamp(lastH, c)}` : String(notes),
  }), [c])

  // The search: notes, sections and folders whose name contains the query (accents and case aside).
  const matches = useMemo<Set<string> | null>(() => {
    const q = norm(query.trim())
    if (!q || view !== 'brain') return null
    const m = new Set<string>()
    for (const n of layout.nodes) {
      if (n.kind === 'group' || !norm(n.node.label).includes(q)) continue
      m.add(n.id)
      if (n.kind === 'section' && n.node.noteId) m.add(`n:${n.node.noteId}`)
    }
    return m
  }, [query, layout, view])
  const hits = matches ? [...matches].filter((id) => id.startsWith('n:')).length : 0

  const lit = useMemo(() => new Set([...(highlightedNoteIds ?? [])].map((id) => `n:${id}`)), [highlightedNoteIds])
  const projects = useMemo(() => new Set([...(agentProjects ?? [])].map((id) => `n:${id}`)), [agentProjects])

  // What the loop reads (without restarting).
  const live = {
    layout, model, look, words, view, pace, lit, projects, matches, showContentEdges,
    focusedProject: focusedProject ? `n:${focusedProject}` : null,
    onNodeActivate, onOpenGroup, ungrouped: c.ungrouped, groupNotes: c.groupNotes,
  }
  const liveRef = useRef(live)
  liveRef.current = live

  // ── The engine: camera, the two layers, the hover's fade, input, the handle ──
  useEffect(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!container || !canvas || !ctx) return
    const off = document.createElement('canvas')
    const octx = off.getContext('2d')
    const mctx = document.createElement('canvas').getContext('2d')
    if (!octx || !mctx) return

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    let reduced = motionQuery.matches
    let W = 0, H = 0
    let dpr = Math.min(window.devicePixelRatio || 1, 2)
    let raf = 0
    let needs = true
    let lastAnim = 0
    let pageVisible = !document.hidden
    let windowVisible = true
    let recent: Recent[] = []
    let waves: Wave[] = []

    // Text widths, cached (cleared with the fonts or the theme).
    const widths = new Map<string, number>()
    let widthsFor = liveRef.current.look
    const measure = (f: string, text: string) => {
      if (widthsFor !== liveRef.current.look) { widths.clear(); widthsFor = liveRef.current.look }
      const key = f + '|' + text
      let w = widths.get(key)
      if (w === undefined) { mctx.font = f; w = mctx.measureText(text).width; widths.set(key, w) }
      return w
    }

    // ── camera ──
    const cam: Cam = { x: 0, y: 0, k: 1 }
    let tween: { f: Cam; t: Cam; t0: number } | null = null
    let moved = false
    const markMoved = (v: boolean) => {
      if (v && liveRef.current.view === 'agents') {
        // Above the dock (its height varies: read now), never into the top of the room (GPU notice).
        const R = viewRect('agents', W, H)
        const dock = container.parentElement?.parentElement?.querySelector<HTMLElement>('.agents-view:not(.has-detail) .av-dock')
        const bottom = dock && dock.offsetHeight > 0
          ? dock.getBoundingClientRect().top - container.getBoundingClientRect().top - 10
          : R.y + R.h
        setFitBackTop(Math.round(Math.max(R.y + 150, bottom - 32)))
      }
      if (moved !== v) { moved = v; setCamMoved(v) }
    }
    const stepTween = (now: number) => {
      if (!tween) return false
      const p = Math.min(1, (now - tween.t0) / TWEEN_MS), e = 1 - Math.pow(1 - p, 3)
      const { f, t: to } = tween
      const R = viewRect(liveRef.current.view, W, H), cx = R.x + R.w / 2, cy = R.y + R.h / 2
      // Zoom on a log scale, about the centre of the view (as the prototype).
      const wfx = (cx - f.x) / f.k, wfy = (cy - f.y) / f.k, wtx = (cx - to.x) / to.k, wty = (cy - to.y) / to.k
      const k = f.k * Math.pow(to.k / f.k, e)
      cam.k = k
      cam.x = cx - (wfx + (wtx - wfx) * e) * k
      cam.y = cy - (wfy + (wty - wfy) * e) * k
      if (p >= 1) { Object.assign(cam, to); tween = null }
      return true
    }
    const setCam = (to: Cam, anim: boolean) => {
      if (!anim || reduced) {
        if (tween && !reduced) tween.t = to // a resize mid-move: the move ends on the new fit
        else { Object.assign(cam, to); tween = null }
      } else tween = { f: { ...cam }, t: to, t0: performance.now() }
      dirty()
    }
    // The room to frame the brain in: the view's, and in the agents view above its dock (the running
    // tasks and the prompt, bottom left over the brain's column), whose height varies.
    const frameRect = () => {
      const v = liveRef.current.view
      const R = viewRect(v, W, H)
      if (v !== 'agents') return R
      const dock = container.parentElement?.parentElement?.querySelector<HTMLElement>('.agents-view:not(.has-detail) .av-dock')
      if (!dock || dock.offsetHeight === 0) return R
      const top = dock.getBoundingClientRect().top - container.getBoundingClientRect().top - 12
      return top - R.y > 160 ? { ...R, h: Math.min(R.h, top - R.y) } : R
    }
    const fit = (anim: boolean) => {
      const v = liveRef.current.view
      const pad = v === 'brain' ? 30 : 12
      // In the agents view the brain's column is narrow: reserving the groups' callouts on both sides
      // left it tiny. There it frames the nodes closer and a bit larger than a strict fit, then moves
      // right so the left groups' callouts stay on screen (the right ones may run under the cards).
      const R = frameRect(), b = liveRef.current.layout.bounds
      const c = fitCam(b, R, pad, 2.6, v === 'brain' ? pad + CALLOUT_PX : pad + 64)
      if (v === 'agents' || v === 'agents-narrow') {
        const k = clamp(c.k * AGENTS_ZOOM, MIN_K, MAX_K), cx = R.x + R.w / 2, cy = R.y + R.h / 2
        c.x = cx - ((cx - c.x) / c.k) * k; c.y = cy - ((cy - c.y) / c.k) * k; c.k = k
        if (v === 'agents') c.x = Math.max(c.x, R.x + pad + CALLOUT_PX - b.x0 * k)
      }
      setCam(c, anim)
      markMoved(false)
    }
    const fitIds = (ids: ReadonlySet<string>, maxK: number) => {
      const L = liveRef.current.layout
      const pts = L.nodes.filter((n) => ids.has(n.id))
      if (!pts.length) return
      setCam(fitCam(boxOf(pts, 30), frameRect(), 30, maxK), true)
      markMoved(true)
    }
    const zoomAt = (sx: number, sy: number, f: number, anim: boolean) => {
      const k = clamp(cam.k * f, MIN_K, MAX_K), wx = (sx - cam.x) / cam.k, wy = (sy - cam.y) / cam.k
      setCam({ k, x: sx - wx * k, y: sy - wy * k }, anim)
      markMoved(true)
    }

    // ── emphasis: targets and the eased values ──
    let adj = new Map<string, Set<string>>()
    let kids = new Map<string, string[]>()
    let parent = new Map<string, string>()
    let adjFor: { layout: ConstellationLayout; content: boolean } | null = null
    const ensureAdj = () => {
      const { layout: L, model: m, showContentEdges: content } = liveRef.current
      if (adjFor && adjFor.layout === L && adjFor.content === content) return
      adj = new Map(); kids = new Map(); parent = new Map()
      const add = (a: string, b: string) => {
        ;(adj.get(a) ?? adj.set(a, new Set()).get(a)!).add(b)
        ;(adj.get(b) ?? adj.set(b, new Set()).get(b)!).add(a)
      }
      if (content) for (const e of m.contentEdges) add(e.source, e.target)
      for (const e of m.relationEdges) add(e.source, e.target)
      for (const e of m.structureEdges) {
        add(e.source, e.target)
        ;(kids.get(e.source) ?? kids.set(e.source, []).get(e.source)!).push(e.target)
        parent.set(e.target, e.source)
      }
      adjFor = { layout: L, content }
    }
    let hover: LayoutNode | null = null
    let legend: number | null = null // group index; groups.length = the ungrouped
    const focusSet = (): ReadonlySet<string> | null => {
      const s = liveRef.current
      if (s.matches) return s.matches
      if (legend !== null) return legend < s.layout.groups.length ? s.layout.groups[legend].members : s.layout.loose.members
      if (!hover) return null
      ensureAdj()
      if (hover.kind === 'group') return s.layout.groups[hover.group]?.members ?? null
      const set = new Set<string>([hover.id])
      if (hover.kind === 'folder') {
        for (const k of kids.get(hover.id) ?? []) set.add(k)
        const p = parent.get(hover.id)
        if (p) set.add(p)
        return set
      }
      for (const x of adj.get(hover.id) ?? []) set.add(x)
      if (hover.kind === 'section' && hover.node.noteId) set.add(`n:${hover.node.noteId}`)
      return set
    }

    let n0 = 0, g0 = 0
    type Channel = 'on' | 'strong' | 'hover' | 'groupOn'
    const CHANNELS: Channel[] = ['on', 'strong', 'hover', 'groupOn']
    // Per channel: [current, from, to].
    let arrays: Record<Channel, [Float32Array, Float32Array, Float32Array]> | null = null
    const focus = { cur: 0, from: 0, to: 0 }
    let fadeT0 = -Infinity
    const em = (): Emphasis => ({ on: arrays!.on[0], strong: arrays!.strong[0], hover: arrays!.hover[0], groupOn: arrays!.groupOn[0], focus: focus.cur })
    const stepFade = (now: number) => {
      if (!arrays) return false
      const p = reduced ? 1 : clamp((now - fadeT0) / FADE_MS, 0, 1)
      const e = 1 - Math.pow(1 - p, 3)
      for (const key of CHANNELS) {
        const [cur, from, to] = arrays[key]
        for (let i = 0; i < cur.length; i++) cur[i] = from[i] + (to[i] - from[i]) * e
      }
      focus.cur = focus.from + (focus.to - focus.from) * e
      return p < 1
    }
    const retarget = (instant = false) => {
      const s = liveRef.current, L = s.layout
      const fresh = !arrays || n0 !== L.nodes.length || g0 !== L.groups.length + 1
      if (fresh) {
        n0 = L.nodes.length; g0 = L.groups.length + 1
        const mk = (n: number): [Float32Array, Float32Array, Float32Array] => [new Float32Array(n), new Float32Array(n), new Float32Array(n)]
        arrays = { on: mk(n0), strong: mk(n0), hover: mk(n0), groupOn: mk(g0) }
      } else {
        stepFade(performance.now())
      }
      const F = focusSet()
      for (const key of CHANNELS) arrays![key][1].set(arrays![key][0])
      const [, , on] = arrays!.on, [, , strong] = arrays!.strong, [, , hv] = arrays!.hover, [, , gOn] = arrays!.groupOn
      L.nodes.forEach((n, i) => {
        on[i] = !F || F.has(n.id) || s.lit.has(n.id) ? 1 : 0
        strong[i] = F && F.has(n.id) ? 1 : 0
        hv[i] = hover && hover.id === n.id ? 1 : 0
      })
      L.groups.forEach((g, i) => { gOn[i] = !F || F.has(g.id) ? 1 : 0 })
      gOn[L.groups.length] = 1
      focus.from = focus.cur
      focus.to = F ? 1 : 0
      fadeT0 = fresh || instant ? -Infinity : performance.now()
      stepFade(fadeT0 === -Infinity ? 0 : performance.now())
      dirty()
    }

    // ── drawing ──
    const drawState = (): DrawState => {
      const s = liveRef.current
      return {
        layout: s.layout, model: s.model, W, H, cam, pal: s.look.pal, sans: s.look.sans, mono: MONO,
        em: em(), agents: s.view !== 'brain', projects: s.projects, focusedProject: s.focusedProject,
        lit: s.lit, matches: s.matches, showContent: s.showContentEdges, showHud: s.view === 'brain',
        now: Date.now(), words: s.words, measure,
      }
    }
    const sizeTo = (cv: HTMLCanvasElement) => {
      const w = Math.max(1, Math.round(W * dpr)), h = Math.max(1, Math.round(H * dpr))
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h }
    }
    let state: DrawState | null = null
    const renderStatic = () => {
      sizeTo(off)
      octx.setTransform(dpr, 0, 0, dpr, 0, 0)
      octx.clearRect(0, 0, W, H)
      state = drawState()
      recent = drawStatic(octx, state)
    }
    const ambient = () => !reduced && liveRef.current.pace !== 'still'
    const compose = (now: number) => {
      sizeTo(canvas)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(off, 0, 0)
      if (state && (ambient() || waves.length)) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        drawAnimated(ctx, state, recent, waves, now, ambient())
      }
    }
    const frame = (now: number) => {
      raf = 0
      if (W <= 0 || H <= 0 || !arrays) return
      let busy = false
      if (stepTween(performance.now())) { needs = true; busy = true }
      if (fadeT0 > -Infinity && stepFade(performance.now())) { needs = true; busy = true }
      if (waves.length) waves = waves.filter((w) => now - w.t0 < WAVE_MS + 300)
      const anim = ambient() || waves.length > 0
      if (needs) { needs = false; renderStatic(); compose(now); lastAnim = now }
      else if (anim && now - lastAnim >= ANIM_GAP_MS) { compose(now); lastAnim = now }
      if (busy || anim || needs) kick()
    }
    function kick() {
      if (!raf && pageVisible && windowVisible) raf = requestAnimationFrame(frame)
    }
    function dirty() { needs = true; kick() }

    // ── size ──
    const applySize = () => {
      const w = container.clientWidth, h = container.clientHeight
      if (w === W && h === H) return false
      W = w; H = h
      setWidth(w)
      return true
    }
    applySize()
    retarget(true)
    fit(false)
    const ro = new ResizeObserver(() => {
      if (!applySize()) return
      fit(false)
      // Draw now, in this frame: a cleared canvas would otherwise blink on every frame of a resize.
      if (W > 0 && H > 0 && arrays) { needs = false; renderStatic(); compose(performance.now()) }
    })
    ro.observe(container)

    // ── the tooltip ──
    const showTip = (n: LayoutNode | null, sx: number, sy: number) => {
      const tip = tipRef.current
      if (!tip) return
      if (!n) { tip.style.display = 'none'; return }
      const s = liveRef.current, L = s.layout
      const group = n.group >= 0 ? L.groups[n.group] : null
      let where = ''
      if (n.kind === 'group') where = plural(s.groupNotes, group?.notes ?? 0)
      else if (n.kind === 'folder') where = group?.node.label ?? ''
      else if (n.kind === 'section') where = L.byId.get(`n:${n.node.noteId}`)?.node.label ?? ''
      else {
        const h = hoursSince(Date.now(), n.node.updated)
        where = [group?.node.label ?? s.ungrouped, Number.isFinite(h) ? ageAgo(h, s.words) : ''].filter(Boolean).join(' · ')
      }
      const [title, small] = tip.children as unknown as [HTMLElement, HTMLElement]
      title.textContent = n.node.label
      small.textContent = where
      small.style.display = where ? '' : 'none'
      tip.style.display = 'block'
      const w = tip.offsetWidth
      // Above the pointer: the node's own label sits under it.
      tip.style.left = `${clamp(sx + 14, 8, W - w - 8)}px`
      tip.style.top = `${clamp(sy - 40, 8, H - 34)}px`
    }

    // ── input ──
    const xy = (e: PointerEvent | WheelEvent): [number, number] => {
      const r = canvas.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top]
    }
    const hit = (sx: number, sy: number): LayoutNode | null => {
      const L = liveRef.current.layout
      let best: LayoutNode | null = null, bd = Infinity
      for (const n of L.nodes) {
        if (n.kind === 'section' && cam.k <= 1.1) continue
        const px = n.x * cam.k + cam.x, py = n.y * cam.k + cam.y
        const r = Math.max(drawnRadius(n, cam.k), 5) + 4, d = (sx - px) ** 2 + (sy - py) ** 2
        if (d <= r * r && d < bd) { bd = d; best = n }
      }
      return best
    }
    const setHover = (n: LayoutNode | null) => {
      if (n === hover) return
      hover = n
      retarget()
    }
    let down: { sx: number; sy: number; ox: number; oy: number; hit: LayoutNode | null; moved: boolean } | null = null
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return
      const [sx, sy] = xy(e)
      canvas.setPointerCapture(e.pointerId)
      down = { sx, sy, ox: cam.x, oy: cam.y, hit: hit(sx, sy), moved: false }
    }
    const onMove = (e: PointerEvent) => {
      const [sx, sy] = xy(e)
      if (down) {
        if (!down.moved && Math.hypot(sx - down.sx, sy - down.sy) > 3) {
          down.moved = true
          tween = null
          canvas.style.cursor = 'grabbing'
          showTip(null, 0, 0)
          setHover(null)
        }
        if (down.moved) {
          cam.x = down.ox + sx - down.sx
          cam.y = down.oy + sy - down.sy
          markMoved(true)
          dirty()
        }
        return
      }
      const n = hit(sx, sy)
      setHover(n)
      canvas.style.cursor = n ? 'pointer' : 'grab'
      showTip(n, sx, sy)
    }
    const onUp = (e: PointerEvent) => {
      const d = down
      down = null
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
      canvas.style.cursor = 'grab'
      if (!d || d.moved || !d.hit) return
      const n = d.hit, s = liveRef.current
      if ((n.kind === 'note' || n.kind === 'section') && n.node.noteId) {
        showTip(null, 0, 0)
        s.onNodeActivate(n.node.noteId, n.node.sectionId, e.clientX, e.clientY)
      } else if (n.kind === 'group') {
        s.onOpenGroup(n.node.refId)
      } else if (n.kind === 'folder') {
        ensureAdj()
        const p = parent.get(n.id)
        fitIds(new Set([n.id, ...(kids.get(n.id) ?? []), ...(p ? [p] : [])]), 3)
      }
    }
    const onCancel = () => { down = null; canvas.style.cursor = 'grab' }
    const onLeave = () => { if (!down) { setHover(null); showTip(null, 0, 0) } }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const [sx, sy] = xy(e)
      tween = null
      zoomAt(sx, sy, Math.exp(-e.deltaY * 0.0015), false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      if (typingIn(e.target) || typingIn(document.activeElement)) return
      if (e.key === '0') { e.preventDefault(); fit(true) }
      else if (e.key === '/' && liveRef.current.view === 'brain' && searchRef.current) { e.preventDefault(); searchRef.current.focus() }
    }
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onCancel)
    canvas.addEventListener('pointerleave', onLeave)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('keydown', onKey)

    // ── what restarts or stops the loop ──
    const onPage = () => { pageVisible = !document.hidden; if (pageVisible) dirty() }
    document.addEventListener('visibilitychange', onPage)
    const offWindow = window.noteflow?.onWindowVisibility?.((visible) => { windowVisible = visible; if (visible) dirty() })
    const onMotion = () => { reduced = motionQuery.matches; dirty() }
    motionQuery.addEventListener('change', onMotion)
    const onFonts = () => { widths.clear(); dirty() }
    document.fonts?.ready.then(onFonts).catch(() => {})
    document.fonts?.addEventListener?.('loadingdone', onFonts)
    const onDpr = () => { const d = Math.min(window.devicePixelRatio || 1, 2); if (d !== dpr) { dpr = d; dirty() } }
    window.addEventListener('resize', onDpr)

    // ── the handle (brainSceneHandle.ts): the agents view's synapses and waves ──
    const front = (x: number, y: number) => {
      if (x < 0 || y < 0 || x > W || y > H) return false
      return liveRef.current.view !== 'agents' || x <= agentsWl(W)
    }
    const project = (x: number, y: number, out?: BrainNodeScreen): BrainNodeScreen | null => {
      if (W <= 0 || H <= 0) return null
      stepTween(performance.now())
      const r = out ?? { x: 0, y: 0, front: true }
      r.x = x * cam.k + cam.x
      r.y = y * cam.k + cam.y
      r.front = front(r.x, r.y)
      return r
    }
    const handle: BrainSceneHandle = {
      element: () => container,
      projectNote: (noteId, out) => {
        const n = liveRef.current.layout.byId.get(`n:${noteId}`)
        return n ? project(n.x, n.y, out) : null
      },
      projectCore: (out) => {
        const core = liveRef.current.layout.core
        return project(core.x, core.y, out)
      },
      // The 2D brain frames itself in the room the view leaves (its `view` prop); there is no view
      // window to move.
      setViewOffset: () => {},
      fireWave: (noteId) => {
        if (reduced || !liveRef.current.layout.byId.has(`n:${noteId}`)) return
        waves.push({ id: `n:${noteId}`, t0: performance.now() })
        kick()
      },
    }
    const hRef = handleRef
    if (hRef) hRef.current = handle

    engineRef.current = {
      dirty,
      retarget: () => retarget(),
      fit,
      fitIds,
      zoomBy: (f) => { const R = viewRect(liveRef.current.view, W, H); zoomAt(R.x + R.w / 2, R.y + R.h / 2, f, true) },
      setLegendHover: (g) => { if (g !== legend) { legend = g; retarget() } },
      screenOf: (id) => {
        const n = liveRef.current.layout.byId.get(id)
        if (!n) return null
        stepTween(performance.now())
        return { x: n.x * cam.k + cam.x, y: n.y * cam.k + cam.y }
      },
      layoutChanged: (sameGraph) => {
        adjFor = null
        if (sameGraph) {
          // Same nodes, new data (a save, a sync, an agent's report): the hover stays (the node, by
          // id, in the new layout), the emphasis is recomputed, the camera is left where it is.
          hover = hover ? liveRef.current.layout.byId.get(hover.id) ?? null : null
          if (!hover) showTip(null, 0, 0)
          retarget(true)
          dirty()
          return
        }
        hover = null
        showTip(null, 0, 0)
        retarget(true)
        if (!moved) fit(true)
      },
    }
    kick()

    return () => {
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      pageVisible = false
      ro.disconnect()
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onCancel)
      canvas.removeEventListener('pointerleave', onLeave)
      canvas.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onDpr)
      document.removeEventListener('visibilitychange', onPage)
      document.fonts?.removeEventListener?.('loadingdone', onFonts)
      motionQuery.removeEventListener('change', onMotion)
      offWindow?.()
      if (hRef && hRef.current === handle) hRef.current = null
      engineRef.current = null
    }
  // The engine reads everything through liveRef; it lives as long as the canvas.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A new layout: emphasis rebuilt and, for another graph, the view framed again (unless the user
  // moved it). Before paint: a frame between the commit and an effect would read the new layout
  // with the emphasis arrays of the previous one (by index).
  const prevLayout = useRef(layout)
  useLayoutEffect(() => {
    if (prevLayout.current === layout) return
    const sameGraph = prevLayout.current.key === layout.key
    prevLayout.current = layout
    engineRef.current?.layoutChanged(sameGraph)
  }, [layout])
  // The view changes (Brain ↔ Agents, narrow): framed again, eased.
  const firstView = useRef(true)
  useEffect(() => {
    if (firstView.current) { firstView.current = false; return }
    engineRef.current?.retarget()
    engineRef.current?.fit(true)
    setQuery('')
  }, [view])
  // What changes the emphasis, or only the picture.
  useEffect(() => { engineRef.current?.retarget() }, [matches, lit, projects, showContentEdges])
  useEffect(() => { engineRef.current?.dirty() }, [look, words, focusedProject, pace, model])

  const onSearchKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') { setQuery(''); e.currentTarget.blur(); return }
    if (e.key !== 'Enter' || !matches?.size) return
    engineRef.current?.fitIds(matches, 2.4)
    const notes = [...matches].filter((id) => id.startsWith('n:'))
    if (notes.length !== 1) return
    const id = notes[0]
    const open = () => {
      const p = engineRef.current?.screenOf(id), rect = canvasRef.current?.getBoundingClientRect()
      const n = layout.byId.get(id)
      if (p && rect && n?.node.noteId) onNodeActivate(n.node.noteId, n.node.sectionId, rect.left + p.x, rect.top + p.y)
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) open()
    else window.setTimeout(open, TWEEN_MS + 20)
  }

  const brainMode = view === 'brain'
  const roomy = width >= 640
  const legendRows = [
    ...layout.groups.map((g, i) => ({ key: g.id, index: i, label: g.node.label, color: g.node.colorVar, count: g.notes, members: g.members })),
    ...(layout.loose.notes > 0 ? [{ key: 'loose', index: layout.groups.length, label: c.ungrouped, color: '--text-muted', count: layout.loose.notes, members: layout.loose.members }] : []),
  ]
  const toolBox = 'rounded-lg bg-surface-2/90 shadow-[inset_0_0_0_1px_rgb(var(--text)/0.1)]'
  const toolBtn = 'w-8 h-8 grid place-items-center text-text-muted hover:text-text hover:bg-text/[0.07] transition-colors'
  // Agents: only "fit the brain back", once the user moved it — at the right edge of the brain's
  // column, at the bottom of its free room (above the dock; the GPU notice is at the top). Narrow:
  // the band's bottom right corner (the notice is top left).
  const fitBackStyle: CSSProperties = view === 'agents-narrow'
    ? { right: 12, bottom: 10 }
    : { top: fitBackTop ?? 200, left: 'calc(clamp(22%, 100% - 882px, 35%) - 44px)' }

  return (
    <div ref={containerRef} className="absolute inset-0">
      <canvas
        ref={canvasRef}
        className="w-full h-full block"
        style={{ touchAction: 'none', cursor: 'grab' }}
        role="img"
        aria-label={c.label}
      />
      <div
        ref={tipRef}
        className="absolute z-[7] pointer-events-none px-2 py-1 rounded-md bg-surface-3/95 shadow-[inset_0_0_0_1px_rgb(var(--text)/0.1)] text-[12px] text-text whitespace-nowrap"
        style={{ display: 'none' }}
      >
        <span />
        <small className="ml-1.5 text-[11px] text-text-muted" />
      </div>

      {brainMode && (
        <div className="absolute z-[3] left-4 right-4 bottom-3.5 flex items-end justify-between gap-3 pointer-events-none">
          <div className="flex flex-col items-start gap-2 pointer-events-auto min-w-0">
            {roomy && (
              <div className="text-[11.5px] text-text-muted px-2 py-1 rounded-md bg-[rgb(var(--bg-editor)/0.75)]">
                <span className="text-accent">{ageStamp(3, c)}</span> {c.keyToday} · <span style={{ color: 'rgb(var(--pink))' }}>●</span> {c.keyFavorite} · {c.keyDust}
              </div>
            )}
            {roomy && legendRows.length > 0 && (
              <div className="grid gap-px" title={c.legendHint}>
                {legendRows.map((g) => (
                  <button
                    key={g.key}
                    onMouseEnter={() => engineRef.current?.setLegendHover(g.index)}
                    onMouseLeave={() => engineRef.current?.setLegendHover(null)}
                    onFocus={() => engineRef.current?.setLegendHover(g.index)}
                    onBlur={() => engineRef.current?.setLegendHover(null)}
                    onClick={() => engineRef.current?.fitIds(g.members, 3)}
                    className="flex items-center gap-2 pl-1 pr-2 py-[3px] rounded-[5px] text-[12px] text-left text-text-muted hover:text-text hover:bg-text/[0.06] transition-colors"
                  >
                    <i className="w-2 h-2 rounded-full flex-none" style={{ background: cssColor(g.color) }} />
                    <span className="truncate max-w-[180px]">{g.label}</span>
                    <span className="tabular-nums opacity-65 ml-0.5">{g.count}</span>
                  </button>
                ))}
              </div>
            )}
            <label className={`flex items-center gap-[7px] w-[230px] max-w-full px-2.5 py-1.5 text-text-muted ${toolBox}`} title={c.searchHint}>
              <Search size={14} className="flex-none" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onSearchKey}
                placeholder={c.search}
                aria-label={c.search}
                autoComplete="off"
                spellCheck={false}
                className="flex-1 min-w-0 bg-transparent outline-none text-[13px] text-text placeholder:text-text-muted/80"
              />
              {matches && <span className="font-mono text-[11px] whitespace-nowrap">{hits}</span>}
              <kbd className="font-mono text-[10.5px] opacity-60">/</kbd>
            </label>
          </div>
          <div className={`flex flex-col overflow-hidden pointer-events-auto ${toolBox}`}>
            <button className={toolBtn} title={c.zoomIn} aria-label={c.zoomIn} onClick={() => engineRef.current?.zoomBy(1.5)}><Plus size={14} /></button>
            <button className={`${toolBtn} border-t border-text/[0.07]`} title={c.zoomOut} aria-label={c.zoomOut} onClick={() => engineRef.current?.zoomBy(1 / 1.5)}><Minus size={14} /></button>
            <button className={`${toolBtn} border-t border-text/[0.07]`} title={c.fit} aria-label={c.fit} onClick={() => engineRef.current?.fit(true)}><Maximize size={14} /></button>
          </div>
        </div>
      )}

      {!brainMode && camMoved && (
        <button
          className={`absolute z-[3] ${toolBtn} ${toolBox}`}
          style={fitBackStyle}
          title={c.fitBrain}
          aria-label={c.fitBrain}
          onClick={() => engineRef.current?.fit(true)}
        >
          <Maximize size={14} />
        </button>
      )}
    </div>
  )
}

