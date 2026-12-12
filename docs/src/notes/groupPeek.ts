// Peek of a collapsed group: a port of the app's src/components/Sidebar/GroupPeek.tsx (and of the
// pure helpers of src/lib/groupPeek.ts it needs; that module imports the app's search, so it can't
// be a generated copy — the repo test compares these). Resting the pointer 400 ms on a collapsed
// group's header pops, right of the sidebar, a small window with the group's notes and a search
// box that takes the focus. Same rules as the app:
//
// - Typing or ↑/↓ in the search box anchors it (only an explicit close ends it). Leaving header +
//   panel closes it after 250 ms. Any key before it opens cancels the pending open; after a click
//   on the header it doesn't reopen until the pointer leaves that header.
// - Closes on a pointer down outside, Escape (focus goes back where it was), a scroll inside the
//   sidebar, window blur or resize, a drag, and a navigation started anywhere else.
// - A click on one of its notes navigates and leaves it up (the pointer is on it: the reader may
//   open another one); Enter opens the selected note and closes it.
//
// The web has no folders, no context menus and no section peek inside this panel (the app opens
// one beside it; here the rows only show their folded line). Touch never opens it.

import { initSidebarMap, type SidebarMap, type SidebarMapLabels } from './sidebarMap'

/** Hover time on a collapsed group's header before the peek opens (≈ the section preview's). */
const OPEN_DELAY = 400
/** Grace period to cross the gap between header and peek before it closes. */
const CLOSE_DELAY = 250
const PEEK_WIDTH = 248
/** List height cap ≈ five notes (the app's 'map' style); it scrolls past that. */
const LIST_MAX = 200

/** Gap (px) between the sidebar's right edge and the peek. */
export const GROUP_PEEK_GAP = 6
/** Minimum distance (px) kept from the viewport edges. */
export const GROUP_PEEK_MARGIN = 8

/**
 * Where the peek goes: just right of the sidebar, its top level with the group header; pulled
 * back inside the viewport when it would overflow (groupPeekPosition of the app).
 */
export function groupPeekPosition(
  anchor: { top: number; sidebarRight: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
): { left: number; top: number } {
  let left = anchor.sidebarRight + GROUP_PEEK_GAP
  if (left + size.width + GROUP_PEEK_MARGIN > viewport.width) left = viewport.width - size.width - GROUP_PEEK_MARGIN
  left = Math.max(GROUP_PEEK_MARGIN, left)
  let top = anchor.top
  if (top + size.height + GROUP_PEEK_MARGIN > viewport.height) top = viewport.height - size.height - GROUP_PEEK_MARGIN
  top = Math.max(GROUP_PEEK_MARGIN, top)
  return { left: Math.round(left), top: Math.round(top) }
}

/** Next keyboard selection (↑/↓), wrapping around the ends. -1 when the list is empty. */
export function moveGroupPeekSelection(index: number, delta: 1 | -1, length: number): number {
  if (length <= 0) return -1
  if (index < 0) return delta === 1 ? 0 : length - 1
  return (index + delta + length) % length
}

export interface GroupPeekLabels extends SidebarMapLabels {
  groupPeekLabel: string
  groupPeekSearch: string
  groupPeekNoMatches: string
}

export interface GroupPeekOptions {
  /** .nfn: the panel goes in it (theme variables, the shell's delegated clicks). */
  root: HTMLElement
  sidebar: HTMLElement
  labels: GroupPeekLabels
  reduceMotion: MediaQueryList
  /** Opens another post (soft navigation) from the peek: the peek stays up. */
  navigate: (url: string) => void
  /** Enter on the open note's row: its first section. */
  openFirstSection: () => void
}

type CloseReason = 'leave' | 'escape' | 'outside' | 'navigate' | 'dismiss'

interface Entry { src: HTMLElement; find: string; current: boolean; href: string }

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const fill = (s: string, vars: Record<string, string>) => s.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m)

/** `text` with every hit of `words` marked (folded per character, so the indices line up). */
function highlight(el: HTMLElement, text: string, words: string[]) {
  const chars = Array.from(text)
  const folded = chars.map(fold)
  if (!words.length || folded.some((c) => c.length !== 1)) { el.textContent = text; return }
  const flat = folded.join('')
  const marks = new Array<boolean>(chars.length).fill(false)
  for (const w of words) {
    for (let at = flat.indexOf(w); at >= 0; at = flat.indexOf(w, at + 1)) marks.fill(true, at, at + w.length)
  }
  el.replaceChildren()
  let i = 0
  while (i < chars.length) {
    let j = i
    while (j < chars.length && marks[j] === marks[i]) j++
    const part = chars.slice(i, j).join('')
    if (marks[i]) {
      const m = document.createElement('mark')
      m.textContent = part
      el.appendChild(m)
    } else el.appendChild(document.createTextNode(part))
    i = j
  }
}

export function initGroupPeek({ root, sidebar, labels, reduceMotion, navigate, openFirstSection }: GroupPeekOptions) {
  const groups = Array.from(sidebar.querySelectorAll<HTMLElement>('.nfn-group'))

  let openGroup: HTMLElement | null = null
  let panel: HTMLElement | null = null
  let openTimer = 0
  let closeTimer = 0
  /** Header under the pointer. */
  let hover: { group: HTMLElement; header: HTMLElement } | null = null
  /** Group whose header must not reopen the peek until the pointer leaves it (after a close / click). */
  let suppress: HTMLElement | null = null
  /** The reader typed (or used the arrows) in the search box: only an explicit close ends it. */
  let anchored = false
  /** Element that had focus before the peek took it — given back on close. */
  let prevFocus: HTMLElement | null = null
  // What the open panel shows.
  let entries: Entry[] = []
  let filtered: Entry[] = []
  let query = ''
  let selected = 0
  let maps: SidebarMap[] = []

  const clearOpenTimer = () => { window.clearTimeout(openTimer); openTimer = 0 }
  const clearCloseTimer = () => { window.clearTimeout(closeTimer); closeTimer = 0 }
  const restoreFocus = (prev: HTMLElement | null) => { if (prev?.isConnected) prev.focus({ preventScroll: true }) }

  const dropPanel = () => {
    maps.forEach((m) => m.destroy())
    maps = []
    panel?.remove()
    panel = null
    openGroup = null
  }

  const close = (reason: CloseReason) => {
    clearCloseTimer()
    if (!panel) return
    // Pointer still on a header (Escape, window blur…): don't re-pop until it leaves. A 'leave'
    // close keeps a pending open of the header now hovered (moving to the next collapsed group).
    if (reason !== 'leave') {
      clearOpenTimer()
      if (hover) suppress = hover.group
    }
    const active = document.activeElement
    const hadFocus = active instanceof HTMLElement && panel.contains(active)
    const prev = prevFocus
    prevFocus = null
    anchored = false
    if (hadFocus) active.blur()
    dropPanel()
    if (!hadFocus || reason === 'navigate') return
    if (reason === 'outside') {
      // Let the click land first; only give focus back if it didn't take it.
      window.setTimeout(() => {
        const now = document.activeElement
        if (!now || now === document.body) restoreFocus(prev)
      }, 0)
      return
    }
    restoreFocus(prev)
  }

  const scheduleClose = () => {
    clearCloseTimer()
    closeTimer = window.setTimeout(() => { closeTimer = 0; close('leave') }, CLOSE_DELAY)
  }

  /** The group's notes, read from its sidebar rows (the source of truth after a navigation too). */
  const readEntries = (group: HTMLElement): Entry[] =>
    Array.from(group.querySelectorAll<HTMLElement>('[data-note-row]')).map((src) => ({
      src,
      find: fold(src.dataset.find ?? ''),
      current: src.classList.contains('is-current'),
      href: src.querySelector<HTMLAnchorElement>(':scope > a.nfn-row-btn')?.href ?? '',
    }))

  /** One note of the peek: a smaller sidebar row (title + date; its folded line, or its open map). */
  const buildRow = (entry: Entry, index: number, words: string[]) => {
    const li = document.createElement('li')
    li.setAttribute('data-note-row', '')
    const row = document.createElement(entry.current ? 'div' : 'a')
    row.className = 'nfn-pk-row'
    row.dataset.peekIndex = String(index)
    const head = entry.src.querySelector('.nfn-row-head')?.cloneNode(true) as HTMLElement | undefined
    if (head) {
      const title = head.querySelector<HTMLElement>('.nfn-row-title')
      if (title) highlight(title, title.textContent ?? '', words)
      row.appendChild(head)
    }
    if (entry.current) {
      // The open note: its cells (same-post links, the shell handles them), capped at two rows.
      row.classList.add('is-active')
      row.setAttribute('data-current-row', '')
      const nsm = document.createElement('div')
      nsm.className = 'nsm nsm-compact'
      const map = document.createElement('div')
      map.className = 'nsm-map'
      entry.src.querySelectorAll<HTMLAnchorElement>('[data-cells] > a.nsm-cell').forEach((c) => {
        const cell = c.cloneNode(true) as HTMLAnchorElement
        cell.removeAttribute('data-flip')
        cell.hidden = false
        map.appendChild(cell)
      })
      nsm.appendChild(map)
      row.appendChild(nsm)
      li.appendChild(row)
      return { li, map }
    }
    ;(row as HTMLAnchorElement).href = entry.href
    const nsm = document.createElement('span')
    nsm.className = 'nsm nsm-compact'
    const line = entry.src.querySelector('.nsm-line')?.cloneNode(true) as HTMLElement | undefined
    if (line) {
      line.classList.remove('is-covered')
      line.querySelector('.nsm-spine')?.classList.remove('has-lit')
      line.querySelectorAll<HTMLElement>('.nsm-seg').forEach((seg) => {
        seg.classList.remove('is-lit')
        seg.removeAttribute('data-flip')
      })
      nsm.appendChild(line)
    }
    row.appendChild(nsm)
    li.appendChild(row)
    return { li, map: null }
  }

  const render = () => {
    if (!panel) return
    const words = fold(query.trim()).split(/\s+/).filter(Boolean)
    filtered = words.length ? entries.filter((e) => words.every((w) => e.find.includes(w))) : entries
    const sel = filtered.length === 0 ? -1 : Math.min(selected, filtered.length - 1)
    const count = panel.querySelector('.nfn-gpeek-count') as HTMLElement
    count.textContent = filtered.length === entries.length ? String(entries.length) : `${filtered.length}/${entries.length}`
    const list = panel.querySelector('.nfn-gpeek-list ul') as HTMLElement
    maps.forEach((m) => m.destroy())
    maps = []
    if (!filtered.length) {
      const li = document.createElement('li')
      li.className = 'nfn-gpeek-none'
      li.textContent = labels.groupPeekNoMatches
      list.replaceChildren(li)
      return
    }
    const built = filtered.map((e, i) => buildRow(e, i, words))
    list.replaceChildren(...built.map((b) => b.li))
    built.forEach((b) => { if (b.map) { const m = initSidebarMap(b.map, labels, reduceMotion); maps.push(m); m.refresh() } })
    paintSelection(sel)
  }

  const paintSelection = (sel: number) => {
    if (!panel) return
    const list = panel.querySelector('.nfn-gpeek-list ul') as HTMLElement
    list.querySelectorAll<HTMLElement>('.nfn-pk-row').forEach((r) => r.classList.toggle('is-selected', Number(r.dataset.peekIndex) === sel))
    // Keep the keyboard selection in view (only the list scrolls — no ancestors).
    const row = list.querySelector<HTMLElement>(`[data-peek-index="${sel}"]`)?.parentElement
    if (!row) return
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop - 4
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight + 4
    }
  }

  const openEntry = (entry: Entry) => {
    if (entry.current) {
      openFirstSection()
      close('navigate')
      return
    }
    const url = entry.href
    close('navigate')
    navigate(url)
  }

  const buildPanel = (group: HTMLElement) => {
    const name = group.dataset.group ?? ''
    const el = document.createElement('div')
    el.className = 'nfn-gpeek'
    el.setAttribute('role', 'dialog')
    el.setAttribute('aria-label', fill(labels.groupPeekLabel, { group: name }))
    el.style.width = `${PEEK_WIDTH}px`
    el.style.setProperty('--g', getComputedStyle(group).getPropertyValue('--g').trim())
    const head = document.createElement('div')
    head.className = 'nfn-gpeek-head'
    const tab = document.createElement('span')
    tab.className = 'nfn-gtab is-folded'
    tab.setAttribute('aria-hidden', 'true')
    const title = document.createElement('span')
    title.className = 'nfn-gpeek-name'
    title.textContent = name
    const count = document.createElement('span')
    count.className = 'nfn-gpeek-count'
    head.append(tab, title, count)
    const search = document.createElement('div')
    search.className = 'nfn-gpeek-search'
    const icon = sidebar.querySelector('.nfn-search-icon')?.cloneNode(true) as HTMLElement | undefined
    if (icon) search.appendChild(icon)
    const input = document.createElement('input')
    input.type = 'text'
    input.spellcheck = false
    input.autocomplete = 'off'
    input.placeholder = fill(labels.groupPeekSearch, { group: name })
    input.setAttribute('aria-label', input.placeholder)
    search.appendChild(input)
    const listWrap = document.createElement('div')
    listWrap.className = 'nfn-gpeek-list'
    const list = document.createElement('ul')
    list.style.maxHeight = `${LIST_MAX}px`
    listWrap.appendChild(list)
    el.append(head, search, listWrap)

    el.addEventListener('mouseenter', clearCloseTimer)
    el.addEventListener('mouseleave', () => { if (!anchored) scheduleClose() })
    // Escape from anywhere in the peek (search box, a Tab-focused row or cell…).
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      close('escape')
    })
    input.addEventListener('input', () => {
      query = input.value
      selected = 0
      anchored = true
      clearCloseTimer()
      render()
    })
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        anchored = true
        clearCloseTimer()
        const sel = filtered.length === 0 ? -1 : Math.min(selected, filtered.length - 1)
        selected = moveGroupPeekSelection(sel, e.key === 'ArrowDown' ? 1 : -1, filtered.length)
        paintSelection(selected)
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        const entry = filtered[Math.min(selected, filtered.length - 1)]
        if (entry) openEntry(entry)
      }
    })
    // A segment of a folded line opens its section (the row's link would open the first one).
    el.addEventListener('click', (e) => {
      const seg = (e.target as Element).closest<HTMLElement>('[data-href]')
      if (!seg?.dataset.href || e.button !== 0) return
      e.preventDefault()
      if (e.ctrlKey || e.metaKey || e.shiftKey) window.open(seg.dataset.href, '_blank', 'noopener')
      else navigate(seg.dataset.href)
    })
    return { el, input }
  }

  const openPeek = (group: HTMLElement, header: HTMLElement) => {
    if (!header.isConnected || !group.classList.contains('is-collapsed')) return
    const next = readEntries(group)
    if (!next.length) return
    const sidebarBox = sidebar.getBoundingClientRect()
    if (sidebarBox.width === 0) return
    // Switching groups keeps the focus that was there before the first peek.
    if (!panel) {
      const active = document.activeElement
      prevFocus = active instanceof HTMLElement && active !== document.body ? active : null
    } else {
      if (panel.contains(document.activeElement)) (document.activeElement as HTMLElement).blur()
      dropPanel()
    }
    clearCloseTimer()
    anchored = false
    entries = next
    query = ''
    selected = 0
    const { el, input } = buildPanel(group)
    panel = el
    openGroup = group
    // Measured once, unfiltered (the tallest it gets), hidden until placed: no first-frame flash.
    el.style.visibility = 'hidden'
    root.appendChild(el)
    render()
    const pos = groupPeekPosition(
      { top: header.getBoundingClientRect().top, sidebarRight: sidebarBox.right },
      { width: el.offsetWidth, height: el.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    )
    el.style.left = `${pos.left}px`
    el.style.top = `${pos.top}px`
    el.style.visibility = ''
    input.focus({ preventScroll: true })
  }

  const headerHover = (group: HTMLElement, header: HTMLElement) => {
    const prevHover = hover
    hover = { group, header }
    if (prevHover?.group !== group) clearOpenTimer()
    if (suppress === group) return
    if (openGroup === group) { clearCloseTimer(); return }
    // Typing in a peek pins it: other headers don't take over.
    if (openGroup && anchored) return
    if (openTimer || !group.classList.contains('is-collapsed')) return
    openTimer = window.setTimeout(() => {
      openTimer = 0
      if (hover?.group === group) openPeek(group, hover.header)
    }, OPEN_DELAY)
  }
  const headerLeave = () => {
    hover = null
    suppress = null
    clearOpenTimer()
    if (openGroup && !anchored) scheduleClose()
  }

  groups.forEach((group) => {
    const header = group.querySelector<HTMLElement>('[data-group-toggle]')
    if (!header) return
    const onHover = (e: PointerEvent) => { if (e.pointerType !== 'touch') headerHover(group, header) }
    header.addEventListener('pointerenter', onHover)
    header.addEventListener('pointermove', onHover)
    header.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') headerLeave() })
  })

  // ── global dismissals ──
  window.addEventListener('pointerdown', (e) => {
    clearOpenTimer()
    // A click on the hovered header (e.g. to expand it) mustn't re-pop the peek.
    if (hover) suppress = hover.group
    if (!panel) return
    if (e.target instanceof Node && panel.contains(e.target)) return
    close('outside')
  }, true)
  // Typing elsewhere with the pointer resting on a header: don't pop the peek and steal the focus.
  window.addEventListener('keydown', clearOpenTimer, true)
  window.addEventListener('scroll', (e) => {
    if (panel && e.target instanceof Node && sidebar.contains(e.target)) close('dismiss')
  }, true)
  window.addEventListener('dragstart', () => close('dismiss'), true)
  window.addEventListener('blur', () => { clearOpenTimer(); close('dismiss') })
  window.addEventListener('resize', () => close('dismiss'))

  return {
    contains: (node: Node) => !!panel?.contains(node),
    /** A navigation to another post starts: from the peek it stays up, from anywhere else it closes. */
    navigated: (fromPeek: boolean) => {
      if (!panel) return
      if (!fromPeek) { close('navigate'); return }
      // Typing had pinned it: from now on, leaving closes it.
      anchored = false
      // The focus held before the peek belonged to the post that was open then: don't give it back.
      prevFocus = null
    },
    /** The open post changed (rows swapped in the sidebar): the panel shows the new open note. */
    refresh: () => {
      if (!panel || !openGroup) return
      // The rows are rebuilt: a row that had the focus (the one just clicked) hands it to its twin.
      const focused = document.activeElement instanceof HTMLElement && panel.contains(document.activeElement)
        ? document.activeElement.closest<HTMLElement>('.nfn-pk-row')?.dataset.peekIndex
        : undefined
      entries = readEntries(openGroup)
      render()
      if (focused === undefined) return
      panel.querySelector<HTMLElement>(`.nfn-pk-row[data-peek-index="${focused}"]`)?.focus({ preventScroll: true })
      // That row is now the open note's (not focusable): the focus stays in the peek, on its search box.
      if (!panel.contains(document.activeElement)) panel.querySelector<HTMLElement>('.nfn-gpeek-search input')?.focus({ preventScroll: true })
    },
    close: () => close('dismiss'),
    /** The open section changed: the open note's map keeps its cell visible. */
    refreshMaps: () => maps.forEach((m) => m.refresh()),
  }
}

export type GroupPeek = ReturnType<typeof initGroupPeek>
