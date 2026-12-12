// Checklists of a published note: the reader can tick them, and each top-level checklist gets the
// app's progress rail in its left margin (src/components/Editor/TaskProgress.ts: same DOM, same
// numbers from ./taskProgress.ts, the CSS in styles/notes-editor.css).
//
// The ticks never reach the note (its .md and .noteflow keep the published state): they live in
// this browser's localStorage, one key per post and section, and only while they differ from the
// published state. A key carries a signature of the section's tasks (texts + published states);
// when the post is republished with other tasks it no longer matches and is dropped. Without JS
// the checkboxes stay disabled (the loader writes them so). Kanban cards keep theirs disabled:
// their state is their column.
//
// As in the app (lib/listItemMove.ts checkSubtasks), ticking a task ticks its subtasks and
// unticking one leaves them alone.

import {
  TASK_PROGRESS_MIN_TASKS,
  fitsTaskProgressRail,
  splitProgressTemplate,
  taskProgressFraction,
  taskProgressLabel,
  taskProgressPercent,
  taskProgressShouldPop,
  taskProgressTipRoom,
} from './taskProgress'

export interface ChecklistLabels {
  progressCount: string
  progressPartial: string
  progressComplete: string
}

interface Options {
  post: string
  sections: HTMLElement[]
  /** The pane the reading column is centred in: the rail's gutter is measured from its left edge. */
  pane: HTMLElement
  labels: ChecklistLabels
  /** Called whenever "is anything ticked differently from the published note?" may have changed. */
  onDirtyChange: (dirty: boolean) => void
}

const ITEM = 'li[data-type="taskItem"]'
const BOX = `${ITEM} > label > input[type="checkbox"]`
const KEY_PREFIX = 'noteflow:note-checks:'

const fill = (s: string, vars: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m))

/** djb2, enough to tell a republished section's tasks from the stored ones. */
function hash(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

const itemOf = (box: HTMLInputElement) => box.closest<HTMLElement>(ITEM)
const textOf = (box: HTMLInputElement) => itemOf(box)?.querySelector(':scope > p')?.textContent?.trim() ?? ''
const bits = (boxes: HTMLInputElement[], pick: (b: HTMLInputElement) => boolean) => boxes.map((b) => (pick(b) ? '1' : '0')).join('')

function read(key: string): { sig: string; on: string } | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const v = JSON.parse(raw) as { sig?: unknown; on?: unknown }
    return typeof v.sig === 'string' && typeof v.on === 'string' ? { sig: v.sig, on: v.on } : null
  } catch { return null }
}
function write(key: string, value: { sig: string; on: string } | null) {
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value))
    else localStorage.removeItem(key)
  } catch { /* private mode, storage full or blocked: the ticks just don't survive a reload */ }
}

/** The rail block of a checklist (createRail in TaskProgress.ts). */
function createRail(): HTMLElement {
  const el = document.createElement('div')
  el.className = 'task-progress'
  el.setAttribute('aria-hidden', 'true')
  el.innerHTML =
    '<div class="task-progress-rail"><div class="task-progress-fill"></div><div class="task-progress-cap"></div></div>' +
    '<span class="task-progress-tag"></span>' +
    '<span class="task-progress-tip"></span>'
  el.addEventListener('animationend', () => el.classList.remove('is-pop'))
  return el
}

export function initChecklists({ post, sections, pane, labels, onDirtyChange }: Options) {
  type Section = { el: HTMLElement; key: string; sig: string; boxes: HTMLInputElement[]; rails: { list: HTMLElement; rail: HTMLElement }[] }
  const all: Section[] = []
  let fits = false
  let room: number | null = null

  const paintTip = (rail: HTMLElement, done: number, total: number) => {
    const template = done >= total ? labels.progressComplete : labels.progressPartial
    const text = fill(template, { percent: taskProgressPercent(done, total) })
    const bold = fill(labels.progressCount, { done, total })
    const tip = rail.querySelector<HTMLElement>(':scope > .task-progress-tip')
    if (!tip) return
    const [before, after] = splitProgressTemplate(text)
    const b = document.createElement('b')
    b.textContent = bold
    tip.replaceChildren(before, b, after)
  }

  /** paint() of TaskProgress.ts: counts the list's tasks (subtasks included) and moves the fill. */
  const paint = (list: HTMLElement, rail: HTMLElement, animate: boolean) => {
    const boxes = Array.from(list.querySelectorAll<HTMLInputElement>(BOX))
    const total = boxes.length
    const done = boxes.filter((b) => b.checked).length
    const p = taskProgressFraction(done, total)
    const previous = rail.dataset.p === undefined ? undefined : Number(rail.dataset.p)
    rail.style.setProperty('--h', `${p * 100}%`)
    rail.classList.toggle('is-done', p >= 1)
    rail.classList.toggle('is-fit', fits)
    if (room === null) rail.style.removeProperty('--task-progress-room')
    else rail.style.setProperty('--task-progress-room', `${room}px`)
    const tag = rail.querySelector<HTMLElement>(':scope > .task-progress-tag')
    const label = taskProgressLabel(done, total)
    if (tag && tag.textContent !== label) tag.textContent = label
    paintTip(rail, done, total)
    if (animate && taskProgressShouldPop(previous, p)) {
      rail.classList.remove('is-pop')
      void rail.offsetWidth
      rail.classList.add('is-pop')
    }
    rail.dataset.p = String(p)
  }

  const setBox = (box: HTMLInputElement, on: boolean) => {
    box.checked = on
    const item = itemOf(box)
    if (item) item.dataset.checked = String(on)
  }

  const isDirty = () => all.some((s) => s.boxes.some((b) => b.checked !== b.defaultChecked))
  const save = (s: Section) => {
    const changed = s.boxes.some((b) => b.checked !== b.defaultChecked)
    write(s.key, changed ? { sig: s.sig, on: bits(s.boxes, (b) => b.checked) } : null)
  }

  sections.forEach((el) => {
    const boxes = Array.from(el.querySelectorAll<HTMLInputElement>(BOX)).filter((b) => !b.closest('[data-kanban-column]'))
    const key = `${KEY_PREFIX}${post}:${el.id}`
    const sig = hash(boxes.map((b) => `${b.defaultChecked ? 1 : 0}${textOf(b)}`).join('\n'))
    boxes.forEach((box, i) => {
      box.disabled = false
      box.autocomplete = 'off'
      // The task's text names its checkbox.
      const text = itemOf(box)?.querySelector<HTMLElement>(':scope > p')
      if (text) {
        text.id ||= `nfn-task-${el.id}-${i}`
        box.setAttribute('aria-labelledby', text.id)
      }
    })
    const stored = read(key)
    if (stored && stored.sig === sig && stored.on.length === boxes.length) {
      boxes.forEach((b, i) => setBox(b, stored.on[i] === '1'))
    } else {
      if (stored) write(key, null)
      boxes.forEach((b) => setBox(b, b.defaultChecked))
    }
    // Rails: every checklist that is a direct child of the section (the app's top-level lists).
    const rails = Array.from(el.querySelectorAll<HTMLElement>(':scope > ul[data-type="taskList"]'))
      .filter((list) => list.querySelectorAll(ITEM).length >= TASK_PROGRESS_MIN_TASKS)
      .map((list) => {
        const rail = createRail()
        list.classList.add('has-task-progress')
        list.prepend(rail)
        paint(list, rail, false)
        return { list, rail }
      })
    const section: Section = { el, key, sig, boxes, rails }
    all.push(section)

    el.addEventListener('change', (e) => {
      const box = e.target as HTMLInputElement
      if (!boxes.includes(box)) return
      setBox(box, box.checked)
      if (box.checked) {
        itemOf(box)?.querySelectorAll<HTMLInputElement>(BOX).forEach((sub) => {
          if (sub !== box && boxes.includes(sub)) setBox(sub, true)
        })
      }
      rails.forEach(({ list, rail }) => { if (list.contains(box)) paint(list, rail, true) })
      save(section)
      onDirtyChange(isDirty())
    })
  })

  /**
   * Whether the left gutter holds the rails (measure() of TaskProgress.ts): one measurement for
   * the visible section, whose lists share the reading column; hidden sections measure nothing.
   */
  const measure = () => {
    const list = all.flatMap((s) => s.rails).find(({ list }) => list.getClientRects().length > 0)?.list
    if (!list) return
    const gutter = list.getBoundingClientRect().left - pane.getBoundingClientRect().left
    const nextFits = fitsTaskProgressRail(gutter)
    const nextRoom = taskProgressTipRoom(gutter)
    if (nextFits === fits && nextRoom === room) return
    fits = nextFits
    room = nextRoom
    all.forEach((s) => s.rails.forEach(({ rail }) => {
      rail.classList.toggle('is-fit', fits)
      rail.style.setProperty('--task-progress-room', `${room}px`)
    }))
  }
  let frame = 0
  const observer = new ResizeObserver(() => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; measure() })
  })
  observer.observe(pane)
  measure()
  onDirtyChange(isDirty())

  return {
    /** The visible section changed: its lists may be the first ones laid out. */
    refresh: measure,
    /** Back to the published state, every section of the post. */
    reset: () => {
      all.forEach((s) => {
        s.boxes.forEach((b) => setBox(b, b.defaultChecked))
        s.rails.forEach(({ list, rail }) => paint(list, rail, true))
        write(s.key, null)
      })
      onDirtyChange(false)
    },
    /** The post leaves the page (soft navigation): the pane stays, so stop watching it. */
    destroy: () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    },
  }
}
