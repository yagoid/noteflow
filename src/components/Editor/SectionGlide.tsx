import { PureComponent, createRef } from 'react'
import { Selection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { prefersReducedMotion } from '../../lib/flip'

// Switching section within a note, as the published notes do it (docs/src/notes/post.ts,
// `showTop` under the site's `scroll-behavior: smooth`): the new section shows at once at the
// scroll the previous one had (clamped to its own height), then scrolls smoothly up to the top.
// It is the browser's own smooth scroll, so there is no transform over the sticky pieces, and
// a switch halfway goes on from where it was. The browser only drops it when something else
// scrolls, so a click or a key in the text stops it here, or the caret would be left behind.

/** What scrolls a section's text: the rich editor's scroller, or the text mode textarea. */
const SCROLLER = '.editor-scroll, textarea'

/**
 * A TipTap React node view (task, board, drawing…) React hasn't filled yet. That happens a task
 * after the editor mounts: until then the text is short and the scroll would be clamped to 0.
 */
const UNRENDERED_NODE_VIEW = '.react-renderer:empty'
/** A node view that draws nothing must not hold the glide. */
const MAX_WAIT_FRAMES = 10

/** Scrollers on their way up. */
const gliding = new WeakSet<HTMLElement>()

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'AltGraph', 'Meta'])

/** Calls `onTake` when the user clicks or types inside `el`. Returns the removal. */
function onUserTakesOver(el: HTMLElement, onTake: () => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    // Ctrl held from the Ctrl+Tab that switched section keeps repeating here.
    if (!MODIFIER_KEYS.has(e.key) && !e.defaultPrevented) onTake()
  }
  // Capture: before the editor acts on them. `beforeinput`: text that comes without a key (IME, emoji panel).
  el.addEventListener('pointerdown', onTake, true)
  el.addEventListener('keydown', onKey, true)
  el.addEventListener('beforeinput', onTake, true)
  return () => {
    el.removeEventListener('pointerdown', onTake, true)
    el.removeEventListener('keydown', onKey, true)
    el.removeEventListener('beforeinput', onTake, true)
  }
}

interface Glide {
  /** Its start while it waits for its first frame: the new scroller isn't there yet, if another switch asks. */
  waitingFrom: number | null
  /** Ends it, leaving no listener behind. The scroll itself goes on, unless `stopScroll`. */
  end: (stopScroll?: boolean) => void
}

/** Takes `el` from the scroll `from` to the top, once its text has its height. */
function startGlide(el: HTMLElement, from: number): Glide {
  let frame = 0
  let frames = 0
  let start = 0
  let placing = false

  const onScrollEnd = () => {
    // Placing it at `start` fires a `scrollend` of its own, with the way up still to come.
    if (placing && el.scrollTop === start) placing = false
    else glide.end()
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
    const before = el.scrollTop
    el.scrollTop = from
    start = el.scrollTop
    if (start <= 0) {
      glide.end()
      return
    }
    placing = start !== before
    gliding.add(el)
    el.addEventListener('scrollend', onScrollEnd)
    el.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const stopWatching = onUserTakesOver(el, () => glide.end(true))

  const glide: Glide = {
    waitingFrom: from,
    end: (stopScroll = false) => {
      cancelAnimationFrame(frame)
      glide.waitingFrom = null
      el.style.opacity = ''
      stopWatching()
      el.removeEventListener('scrollend', onScrollEnd)
      if (gliding.delete(el) && stopScroll) el.scrollTo({ top: el.scrollTop, behavior: 'instant' })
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
