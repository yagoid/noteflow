// What the brain (the 3D BrainScene or the 2D BrainCanvas) lets the views drawn
// over it do, without re-rendering React: read where a note's node (or the core)
// is on screen every frame, move the centre of the view and fire a ripple on a
// note. BrainView hands a ref to whichever is shown, which fills it while it is
// mounted (null otherwise: a theme change rebuilds the 3D scene). The 2D brain
// frames itself in the room the agents view leaves (its `view` prop), so its
// setViewOffset does nothing; its nodes face the camera unless they are out of
// that room (`front: false`).
// Used by the agents view (components/Brain/agents/).

/**
 * How hard the scene works, decided by BrainView (BrainScene's `pace`; a change
 * keeps the scene and its WebGL context):
 *   - 'full': the Brain mode — every frame, at the device's pixel ratio.
 *   - 'calm': the agents view over it — the same picture at ~30 fps, at pixel ratio 1.
 *   - 'still': a task's detail open (the brain behind the view's veil) — drawn only
 *     when something changes or the user moves it, as with reduced motion; no
 *     auto-rotation while it lasts.
 */
export type BrainScenePace = 'full' | 'calm' | 'still'

/** A note's node on screen: CSS px from the scene element's top-left corner, and whether it faces the camera. */
export interface BrainNodeScreen {
  x: number
  y: number
  front: boolean
}

export interface BrainSceneHandle {
  /** The element the scene draws in: the projections are relative to its box. */
  element(): HTMLElement
  /**
   * Where the node of note `noteId` is on screen now (the last frame's camera),
   * null when the note has no node or nothing was drawn yet. Writes into `out`
   * when given: a caller that asks every frame allocates nothing.
   */
  projectNote(noteId: string, out?: BrainNodeScreen): BrainNodeScreen | null
  /** The brain's core on screen (where its heartbeat starts: the AI profile group, or the mesh's centre), as projectNote. */
  projectCore(out?: BrainNodeScreen): BrainNodeScreen | null
  /**
   * Moves the centre of the view by these fractions of the scene's width and
   * height (0, 0 = centred; 0.26, 0 puts the brain's centre at ~24 % of the
   * width). The camera does not move: its view window does (setViewOffset). Eased,
   * at once with reduced motion; kept across resizes.
   */
  setViewOffset(x: number, y: number): void
  /** A ripple from the node of note `noteId` (nothing with reduced motion). */
  fireWave(noteId: string): void
}
