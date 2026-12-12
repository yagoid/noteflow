// The sidebar's groups, as the app's "index with guides" (src/components/Sidebar/GroupGuides.tsx,
// the `.sbg-*` CSS, numbers from ./lib/sidebarGuides.ts, a copy of the app's module):
//
// - **Fold:** a header folds its group; `[data-anim]` keeps the body clipped while it moves. The
//   folded groups are remembered in localStorage by name (the app persists them too); an inline
//   script right after the groups (NoteShell.astro) applies them before the first paint, with no
//   animation.
// - **Cursor:** one `.nfn-cur` per group body marks the open note on the guide. It glides only
//   when the open note changes (`glide`); resizes re-place it at once, measured through the
//   offsetTop chain because the rows may be mid-FLIP (transformed). The note opening in another
//   group: the old cursor fades out and the new one appears in place and fades in.

import {
  GUIDE_CURSOR_MS,
  SIDEBAR_FOLD_SETTLE_MS,
  guideCursorBox,
  offsetTopWithin,
} from './lib/sidebarGuides'

/** Names of the folded groups (JSON array). The inline script in NoteShell.astro reads it too. */
export const COLLAPSED_GROUPS_KEY = 'noteflow:web-notes-collapsed'

const px = (n: number) => `${n}px`

export function initGroupGuides(sidebar: HTMLElement, root: HTMLElement) {
  const groups = Array.from(sidebar.querySelectorAll<HTMLElement>('.nfn-group'))
  /** Until then, re-placements keep the cursor's transition (it's still gliding). */
  let glideUntil = 0
  const foldTimers = new Map<HTMLElement, number>()

  const save = () => {
    const names = groups.filter((g) => g.classList.contains('is-collapsed')).map((g) => g.dataset.group ?? '')
    try {
      if (names.length) localStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify(names))
      else localStorage.removeItem(COLLAPSED_GROUPS_KEY)
    } catch { /* private mode: the fold just isn't remembered */ }
  }

  groups.forEach((group) => {
    const button = group.querySelector<HTMLButtonElement>('[data-group-toggle]')
    button?.addEventListener('click', () => {
      const open = group.classList.contains('is-collapsed')
      button.setAttribute('aria-expanded', String(open))
      window.clearTimeout(foldTimers.get(group))
      group.dataset.anim = ''
      group.classList.toggle('is-collapsed', !open)
      foldTimers.set(group, window.setTimeout(() => {
        delete group.dataset.anim
        foldTimers.delete(group)
      }, SIDEBAR_FOLD_SETTLE_MS))
      save()
    })
  })

  // ── cursor ──
  const bodies = groups.map((g) => g.querySelector<HTMLElement>('.nfn-gclip')).filter((b): b is HTMLElement => !!b)
  const cursors = new Map<HTMLElement, HTMLElement>()
  bodies.forEach((body) => {
    const cur = document.createElement('i')
    cur.className = 'nfn-cur is-off is-init'
    cur.setAttribute('aria-hidden', 'true')
    body.prepend(cur)
    cursors.set(body, cur)
  })

  const place = (body: HTMLElement, instant: boolean) => {
    const cur = cursors.get(body)
    if (!cur) return
    const row = body.querySelector<HTMLElement>('[data-note-row].is-current')
    const top = row ? offsetTopWithin(row, body) : null
    if (!row || top == null) {
      cur.classList.add('is-off')
      return
    }
    const box = guideCursorBox(top, row.offsetHeight, false)
    const wasOff = cur.classList.contains('is-off')
    const s = cur.style
    if (!wasOff && s.top === px(box.top) && s.height === px(box.height) && s.left === px(box.left)) return
    // Appearing or re-placed by a resize: jump there (no glide) and just fade in.
    const jump = instant || wasOff
    if (jump) cur.classList.add('is-track')
    s.top = px(box.top)
    s.height = px(box.height)
    s.left = px(box.left)
    if (jump) {
      void cur.offsetWidth
      cur.classList.remove('is-track')
    }
    cur.classList.remove('is-off')
  }
  const placeAll = (instant: boolean) => bodies.forEach((b) => place(b, instant))

  // First placement: no glide and no fade (the mark is simply there, as the no-JS one).
  placeAll(true)
  void root.offsetWidth
  cursors.forEach((cur) => cur.classList.remove('is-init'))
  root.dataset.guided = ''

  // The open map reflowing, "+N" unfolding, the sidebar's width: re-place, once per frame.
  let frame = 0
  const observer = new ResizeObserver(() => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      placeAll(performance.now() >= glideUntil)
    })
  })
  bodies.forEach((b) => {
    const list = b.querySelector('.nfn-glist')
    if (list) observer.observe(list)
  })

  return {
    /** The open note changed (its row is already in place): the cursor glides to it. */
    glide: () => {
      glideUntil = performance.now() + GUIDE_CURSOR_MS
      placeAll(false)
    },
  }
}
