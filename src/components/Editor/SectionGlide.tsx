import { PureComponent, createRef } from 'react'
import { Selection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { prefersReducedMotion } from '../../lib/flip'

// Switching section within a note, as the published notes do it (docs/src/notes/post.ts,
// `showTop`): the new section shows at once at the scroll the previous one had (clamped to its
// own height), then scrolls up to the top. It moves the real scroll, so there is no transform
// over the sticky pieces, and a switch halfway goes on from where it was. Driven by hand, not by
// the browser's smooth scroll: that one takes up to 700 ms and its duration can't be set. The
// user scrolling, clicking or typing in the text stops it, and so does any other scroll.

/** What scrolls a section's text: the rich editor's scroller, or the text mode textarea. */
const SCROLLER = '.editor-scroll, textarea'

/**
 * A TipTap React node view (task, board, drawing…) React hasn't filled yet. That happens a task
 * after the editor mounts: until then the text is short and the scroll would be clamped to 0.
 */
const UNRENDERED_NODE_VIEW = '.react-renderer:empty'
/** A node view that draws nothing must not hold the glide. */
const MAX_WAIT_FRAMES = 10

/** How long the way up takes: a bit more with the distance, never long enough to wait for it. */
const MIN_MS = 120
const MAX_MS = 220
const MS_PER_PX = 0.1
/** What a step counts at most, however long the frame: see `step`. */
const MAX_STEP_MS = 34
const FIRST_STEP_MS = 16
/** Fast at once, slowing down into the top. */
const easeOut = (p: number) => 1 - (1 - p) ** 3

/** Scrollers on their way up. */
const gliding = new WeakSet<HTMLElement>()

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'AltGraph', 'Meta'])

/** Calls `onTake` when the user clicks, types or turns the wheel inside `el`. Returns the removal. */
function onUserTakesOver(el: HTMLElement, onTake: () => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    // Ctrl held from the Ctrl+Tab that switched section keeps repeating here.
    if (!MODIFIER_KEYS.has(e.key) && !e.defaultPrevented) onTake()
  }
  const onWheel = (e: WheelEvent) => {
    // Ctrl + wheel zooms.
    if (e.deltaY && !e.ctrlKey) onTake()
  }
  // Capture: before the editor acts on them. `beforeinput`: text that comes without a key (IME, emoji panel).
  el.addEventListener('pointerdown', onTake, true)
  el.addEventListener('keydown', onKey, true)
  el.addEventListener('beforeinput', onTake, true)
  el.addEventListener('wheel', onWheel, { capture: true, passive: true })
  return () => {
    el.removeEventListener('pointerdown', onTake, true)
    el.removeEventListener('keydown', onKey, true)
    el.removeEventListener('beforeinput', onTake, true)
    el.removeEventListener('wheel', onWheel, true)
  }
}

interface Glide {
  /** Its start while it waits for its first frame: the new scroller isn't there yet, if another switch asks. */
  waitingFrom: number | null
  /** Ends it where it is, leaving no listener or frame behind. */
  end: () => void
}

/** Takes `el` from the scroll `from` to the top, once its text has its height. */
function startGlide(el: HTMLElement, from: number): Glide {
  let frame = 0
  let frames = 0
  /** Where the last step left the scroll, as the browser rounded it. */
  let at = 0

  const climb = (start: number) => {
    const ms = Math.min(MAX_MS, MIN_MS + start * MS_PER_PX)
    let last = 0
    let elapsed = 0
    const step = (now: number) => {
      // Something else scrolled it (the search, the index, the scrollbar): it is theirs now.
      // Not when it is the text that got shorter, which only clamps it.
      const clamped = el.scrollTop < at && el.scrollTop >= el.scrollHeight - el.clientHeight - 1
      if (Math.abs(el.scrollTop - at) > 1 && !clamped) {
        glide.end()
        return
      }
      // Counted from the first step, and a slow frame (a long text being painted) only counts
      // as a short one: or the way up would be skipped instead of seen.
      elapsed += last ? Math.min(now - last, MAX_STEP_MS) : FIRST_STEP_MS
      last = now
      const p = Math.min(1, elapsed / ms)
      el.scrollTop = start * (1 - easeOut(p))
      at = el.scrollTop
      if (p < 1) frame = requestAnimationFrame(step)
      else glide.end()
    }
    frame = requestAnimationFrame(step)
  }

  // From a frame callback, so it is placed before that frame is painted.
  const run = () => {
    if (el.querySelector(UNRENDERED_NODE_VIEW) && frames++ < MAX_WAIT_FRAMES) {
      // Or the title would flash at the top before the glide. Not `visibility`: it can't be focused.
      el.style.opacity = '0'
      frame = requestAnimationFrame(run)
      return
    }
    glide.waitingFrom = null
    el.style.opacity = ''
    el.scrollTop = from
    at = el.scrollTop
    if (at <= 0) {
      glide.end()
      return
    }
    gliding.add(el)
    // An image loading above would move the scroll, and that would pass for someone else's.
    el.style.overflowAnchor = 'none'
    climb(at)
  }
  const stopWatching = onUserTakesOver(el, () => glide.end())

  const glide: Glide = {
    waitingFrom: from,
    end: () => {
      cancelAnimationFrame(frame)
      glide.waitingFrom = null
      el.style.opacity = ''
      el.style.overflowAnchor = ''
      stopWatching()
      gliding.delete(el)
    },
  }
  frame = requestAnimationFrame(run)
  return glide
}

/**
 * ProseMirror's `handleScrollToSelection`: the new editor's autofocus puts the caret at the
 * start and scrolls to it at once, which would cut the glide that is already going there.
 */
export function leaveScrollToGlide(view: EditorView): boolean {
  const scroller = view.dom.closest<HTMLElement>('.editor-scroll')
  return !!scroller && gliding.has(scroller) && view.state.selection.eq(Selection.atStart(view.state.doc))
}

interface SectionGlideProps {
  noteId: string
  sectionId: string | null
}

/**
 * Goes in the box that holds the section's editor or textarea, AFTER them: its update then runs
 * with the new one mounted. Draws only a hidden mark, to find that box. A class for
 * getSnapshotBeforeUpdate (see Sidebar/NoteSectionFlip.tsx): the editor is keyed by section, so
 * its scroll has to be read before React removes it.
 */
export class SectionGlide extends PureComponent<SectionGlideProps> {
  private mark = createRef<HTMLSpanElement>()
  private glide: Glide | null = null

  private scroller(): HTMLElement | null {
    return this.mark.current?.parentElement?.querySelector<HTMLElement>(SCROLLER) ?? null
  }

  getSnapshotBeforeUpdate(prev: SectionGlideProps): number | null {
    const { noteId, sectionId } = this.props
    if (prev.noteId !== noteId || !prev.sectionId || !sectionId || prev.sectionId === sectionId) return null
    return this.glide?.waitingFrom ?? this.scroller()?.scrollTop ?? null
  }

  componentDidUpdate(prev: SectionGlideProps, _state: unknown, from: number | null): void {
    if (prev.noteId !== this.props.noteId || prev.sectionId !== this.props.sectionId) {
      // It was for the section just left (perhaps of another note).
      this.glide?.end()
      this.glide = null
    }
    const el = from ? this.scroller() : null
    if (!from || !el) return
    // The textarea is the same one across sections: it would stay scrolled.
    if (prefersReducedMotion()) el.scrollTop = 0
    else this.glide = startGlide(el, from)
  }

  componentWillUnmount(): void {
    this.glide?.end()
  }

  render() {
    return <span ref={this.mark} hidden />
  }
}
