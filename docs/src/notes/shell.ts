// Client side of a published note's page (NoteShell.astro). Two lifetimes:
//
// - **The shell**, once per page load: theme, toast, the sidebar (mobile sliding panel, hiding it
//   on desktop, search, group fold and cursor, note rows and their peeks, the group peek) and the
//   window listeners. The sidebar is never replaced: it keeps its scroll and its state.
// - **The post** (./post.ts): what's inside .nfn-main, destroyed and built again when another post
//   opens.
//
// Opening another post of the same interface language doesn't reload the page (soft navigation):
// a plain left click on a link to /…/notes/<slug>/ (sidebar rows, line segments, peek cells, the
// group peek, search hits, links in the prose) fetches that page, takes its <head> parts, its
// .nfn-main and the two sidebar rows that change (the note that opens, the one that closes) and
// pushes the URL; back and forward replay it. A link to a slug this interface only redirects (a
// translated note's other version) is not a post page: it takes the normal load, and its redirect. The swap measures, mutates and plays the app's motion
// in one task with no paint in between (./noteSwitch.ts). Anything unexpected (network, status,
// markup from another build) falls back to a normal page load. Without JS the links just load.

import { initSidebarMap, type SidebarMap, type SidebarMapLabels } from './sidebarMap'
import { disposeSidebarRow, initSidebarRow, initSidebarRows, type SidebarRowOptions } from './sidebarRows'
import { dismissSectionPeeks } from './sectionPeekEngine'
import { initGroupGuides } from './groupGuides'
import { initGroupPeek, type GroupPeekLabels } from './groupPeek'
import { initPost, type PostLabels } from './post'
import { captureNoteSwitch, capturePeekHandover, playNoteSwitch } from './noteSwitch'
import { loadPost, postSlugOf, swapHead } from './softNav'

type Client = SidebarMapLabels & GroupPeekLabels & PostLabels & {
  copySection: string
  copyPrompt: string
  noResults: string
  openSidebar: string
  closeSidebar: string
  toc: string
  searchHref: string
  postsBase: string
  /** Anchor of each section of the open post → its match in the post the language switch opens. */
  langSections: Record<string, string>
}

/** '1' while the reader keeps the sidebar hidden (desktop). The inline script in NoteShell.astro reads it. */
const SIDEBAR_HIDDEN_KEY = 'noteflow:web-notes-sidebar-hidden'

const readClient = (doc: Document) => JSON.parse(doc.querySelector('[data-nfn-i18n]')?.textContent || '{}') as Client
const pathKey = (p: string) => p.replace(/\/+$/, '')
const rowOf = (scope: ParentNode, slug: string) =>
  scope.querySelector<HTMLElement>(`#nfn-side [data-note-row][data-slug="${CSS.escape(slug)}"]`)
const groupNames = (doc: Document) =>
  Array.from(doc.querySelectorAll<HTMLElement>('#nfn-side .nfn-group'), (g) => g.dataset.group ?? '').join('\n')

export function initNoteShell() {
  const found = document.querySelector<HTMLElement>('[data-nfn]')
  if (!found) return
  const root: HTMLElement = found
  const docEl = document.documentElement
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const desktop = window.matchMedia('(min-width: 861px)')
  const main = root.querySelector('.nfn-main') as HTMLElement
  const side = root.querySelector('#nfn-side') as HTMLElement
  let i18n = readClient(document)

  // ── theme toggle (same storage and attribute as the rest of the site) ──
  const THEME_KEY = 'noteflow:web-theme'
  const themeIcons = Array.from(document.querySelectorAll('.nf-theme-icon'))
  const syncThemeIcon = () => {
    const dark = docEl.getAttribute('data-theme') !== 'light'
    themeIcons.forEach((el) => (el.textContent = dark ? '☀' : '☾'))
  }
  syncThemeIcon()
  document.querySelectorAll('[data-theme-toggle]').forEach((b) =>
    b.addEventListener('click', () => {
      const next = docEl.getAttribute('data-theme') === 'light' ? 'dark' : 'light'
      docEl.setAttribute('data-theme', next)
      try { localStorage.setItem(THEME_KEY, next) } catch { /* private mode */ }
      syncThemeIcon()
    }),
  )

  // ── toast + clipboard ──
  const toast = root.querySelector('[data-toast]') as HTMLElement
  let toastTimer = 0
  const say = (msg: string) => {
    toast.textContent = msg
    toast.classList.add('is-on')
    window.clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => toast.classList.remove('is-on'), 1600)
  }
  const copy = async (text: string, msg: string) => {
    try { await navigator.clipboard.writeText(text); say(msg) } catch { /* clipboard unavailable */ }
  }

  // ── sidebar as a sliding panel (narrow screens) ──
  const sideBtn = root.querySelector('[data-side-toggle]') as HTMLButtonElement
  const setSide = (open: boolean) => {
    root.classList.toggle('is-side-open', open)
    sideBtn.setAttribute('aria-expanded', String(open))
    sideBtn.setAttribute('aria-label', open ? i18n.closeSidebar : i18n.openSidebar)
    if (open) (side.querySelector('input') as HTMLInputElement | null)?.focus({ preventScroll: true })
  }
  const closeSide = () => { if (root.classList.contains('is-side-open')) setSide(false) }
  sideBtn.addEventListener('click', () => setSide(!root.classList.contains('is-side-open')))
  root.querySelector('[data-side-scrim]')?.addEventListener('click', () => setSide(false))
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && root.classList.contains('is-side-open')) { setSide(false); sideBtn.focus() }
  })

  // ── language switch: the same post in the other interface, on the section being read ──
  const langLink = root.querySelector<HTMLAnchorElement>('.nfn-lang')
  const syncLangLink = (section: string) => {
    if (!langLink) return
    const match = i18n.langSections?.[section]
    langLink.setAttribute('href', (langLink.getAttribute('href') ?? '').replace(/#.*$/, '') + (match ? `#${match}` : ''))
  }

  // ── the open post (its controller is replaced on every soft navigation) ──
  let sideMap: SidebarMap | null = null
  const postDeps = () => ({
    root, main, labels: i18n, reduceMotion, say, copy,
    onSectionChange: (section: string) => { sideMap?.refresh(); groupPeek.refreshMaps(); syncLangLink(section) },
  })

  // ── groups: fold (remembered), the open note's cursor, the peek of a collapsed group ──
  const guides = initGroupGuides(side, root)
  const groupPeek = initGroupPeek({
    root,
    sidebar: side,
    labels: i18n,
    reduceMotion,
    navigate: (url) => go(new URL(url, location.href), { fromGroupPeek: true }),
    openFirstSection: () => {
      const first = post.firstSection()
      if (first) post.openSection(first)
    },
  })

  // ── note rows: the closed ones (line + peek), the open one's cells with their two-row cap ──
  const rowOptions: SidebarRowOptions = {
    surface: side,
    reduceMotion,
    navigate: (url) => go(new URL(url, location.href), {}),
  }
  initSidebarRows(side, rowOptions)
  const openMap = (row: ParentNode) => {
    const cells = row.querySelector<HTMLElement>('[data-cells]')
    return cells ? initSidebarMap(cells, i18n, reduceMotion) : null
  }
  sideMap = openMap(side)

  let post = initPost(postDeps())

  // Same-post links: a tab or an open note's cell shows its section; the open note's row, the first.
  root.addEventListener('click', (e) => {
    const t = e.target as Element
    const a = t.closest<HTMLAnchorElement>('a[data-tab]')
    if (a) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return
      e.preventDefault()
      post.openSection(a.getAttribute('data-tab') as string)
      closeSide()
      return
    }
    if (!t.closest('[data-current-row]') || t.closest('.nsm-cell')) return
    const first = post.firstSection()
    if (!first) return
    post.openSection(first)
    closeSide()
  })

  // ── hide the sidebar (desktop; the app's PanelLeftClose and Ctrl/Cmd+') ──
  const hideBtn = root.querySelector('[data-side-hide]') as HTMLButtonElement
  const showBtn = root.querySelector('[data-side-show]') as HTMLButtonElement
  if (/Mac|iPhone|iPad|iPod/.test(navigator.userAgent)) {
    for (const b of [hideBtn, showBtn]) b.title = b.title.replace('Ctrl', '⌘')
  }
  const setHidden = (hidden: boolean) => {
    if (docEl.classList.contains('nfn-side-hidden') === hidden) return
    const active = document.activeElement
    const focusInSide = !!active && side.contains(active)
    const focusOnShow = active === showBtn
    dismissSectionPeeks()
    groupPeek.close()
    docEl.classList.toggle('nfn-side-hidden', hidden)
    try {
      if (hidden) localStorage.setItem(SIDEBAR_HIDDEN_KEY, '1')
      else localStorage.removeItem(SIDEBAR_HIDDEN_KEY)
    } catch { /* private mode: it just isn't remembered */ }
    if (hidden && focusInSide) showBtn.focus()
    if (!hidden && focusOnShow) hideBtn.focus()
  }
  hideBtn.addEventListener('click', () => setHidden(true))
  showBtn.addEventListener('click', () => setHidden(false))
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || !desktop.matches) return
    // As the app (App.tsx): Spanish keyboards have ' on the key next to 0 (code 'Minus'), which
    // US/UK keyboards use for '-': decided by e.key, the physical key only when it has no character.
    const minusKeyWithoutChar = e.code === 'Minus' && e.key.length !== 1
    if (!(e.key === "'" || e.key === '´' || e.code === 'Quote' || minusKeyWithoutChar)) return
    e.preventDefault()
    setHidden(!docEl.classList.contains('nfn-side-hidden'))
  })

  // ── search (index built at compile time, one per interface: …/notes/search.json) ──
  type Entry = { p: string; t: string; s: string; n: string; x: string }
  const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const searchBox = root.querySelector('[data-search]') as HTMLElement
  const input = searchBox.querySelector('input') as HTMLInputElement
  const results = root.querySelector('[data-results]') as HTMLElement
  const groupsNav = root.querySelector('[data-groups]') as HTMLElement
  searchBox.hidden = false
  let index: (Entry & { ft: string; fn: string; fx: string })[] | null = null
  let loading: Promise<void> | null = null
  const load = () => loading ??= fetch(i18n.searchHref).then((r) => r.json()).then((rows: Entry[]) => {
    index = rows.map((r) => ({ ...r, ft: fold(r.t), fn: fold(r.n), fx: fold(r.x) }))
  }).catch(() => { loading = null })
  // A slice of the section's text around the first hit, with every hit marked.
  const snippet = (text: string, folded: string, words: string[]) => {
    const at = Math.min(...words.map((w) => folded.indexOf(w)).filter((i) => i >= 0))
    const start = Math.max(0, at - 40)
    const end = Math.min(text.length, at + 90)
    const part = text.slice(start, end)
    const fpart = folded.slice(start, end)
    let html = ''
    let i = 0
    while (i < part.length) {
      const w = words.find((x) => x && fpart.startsWith(x, i))
      if (w) { html += `<mark>${esc(part.slice(i, i + w.length))}</mark>`; i += w.length } else { html += esc(part[i]); i++ }
    }
    return (start > 0 ? '…' : '') + html + (end < text.length ? '…' : '')
  }
  const render = () => {
    const q = input.value.trim()
    const words = fold(q).split(/\s+/).filter(Boolean)
    const searching = words.length > 0
    results.hidden = !searching
    groupsNav.hidden = searching
    if (!searching || !index) { results.innerHTML = ''; return }
    const hits = index
      .filter((r) => words.every((w) => r.ft.includes(w) || r.fn.includes(w) || r.fx.includes(w)))
      .map((r) => ({ r, score: words.reduce((n, w) => n + (r.ft.includes(w) ? 4 : 0) + (r.fn.includes(w) ? 2 : 0), 0) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 24)
    results.innerHTML = hits.length
      ? hits.map(({ r }) => {
        const textHit = words.some((w) => r.fx.includes(w))
        return `<a class="nfn-hit" href="${esc(i18n.postsBase + r.p + '/#' + r.s)}" data-hit-post="${esc(r.p)}" data-hit-section="${esc(r.s)}">` +
          `<span class="nfn-hit-title">${esc(r.n)}<span> · ${esc(r.t)}</span></span>` +
          (textHit ? `<span class="nfn-hit-text">${snippet(r.x, r.fx, words)}</span>` : '') + '</a>'
      }).join('')
      : `<p class="nfn-noresults">${esc(i18n.noResults.replace('{q}', q))}</p>`
  }
  input.addEventListener('focus', () => { load()?.then(render) })
  input.addEventListener('input', () => { if (index) render(); else load()?.then(render) })
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && input.value) { e.stopPropagation(); input.value = ''; render() } })
  // A hit in this same note: switch tab (a hit in another one is a soft navigation).
  results.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('.nfn-hit')
    if (!a || pathKey(a.pathname) !== pathKey(location.pathname)) return
    e.preventDefault()
    post.openSection(a.dataset.hitSection as string)
    closeSide()
  })

  // ── soft navigation between posts ──
  let currentPath = pathKey(location.pathname)
  let seq = 0
  let navigated = false
  const fallback = (url: URL, push: boolean) => { if (push) location.assign(url.href); else location.reload() }

  interface GoOptions {
    push?: boolean
    handover?: ReturnType<typeof capturePeekHandover>
    fromGroupPeek?: boolean
    restoreY?: number | null
  }

  async function go(target: URL, opts: GoOptions) {
    const url = new URL(target.href)
    url.pathname = url.pathname.replace(/\/?$/, '/')
    const push = opts.push ?? true
    const my = ++seq
    groupPeek.navigated(!!opts.fromGroupPeek)
    let html: string
    try { html = await loadPost(url.pathname) } catch { if (my === seq) fallback(url, push); return }
    if (my !== seq) return
    try {
      swap(new DOMParser().parseFromString(html, 'text/html'), url, push, opts)
    } catch {
      fallback(url, push)
    }
  }

  function swap(doc: Document, url: URL, push: boolean, opts: GoOptions) {
    // Everything is checked before anything changes: a half-swapped page is never left behind.
    const next = readClient(doc)
    const nextMain = doc.querySelector('.nfn-main')
    const oldSlug = i18n.post
    const newSlug = next.post
    const oldOpen = rowOf(document, oldSlug)
    const oldClosed = newSlug ? rowOf(document, newSlug) : null
    const nextOpen = newSlug ? rowOf(doc, newSlug) : null
    const nextClosed = rowOf(doc, oldSlug)
    if (!nextMain || !newSlug || newSlug === oldSlug || !oldOpen || !oldClosed || !nextClosed
      || !nextOpen?.querySelector('[data-cells]') || groupNames(doc) !== groupNames(document)) {
      throw new Error(`notes: unexpected markup at ${url.pathname}`)
    }

    // First: where things are now (and the peek cells measured on the click).
    const leavingY = window.scrollY
    dismissSectionPeeks()
    const snap = reduceMotion.matches ? null : captureNoteSwitch(side, oldClosed, oldOpen, opts.handover ?? null)
    const active = document.activeElement
    // The mobile panel closes below: focus left in it (a search hit, a row) is lost as well.
    const leaving = root.classList.contains('is-side-open') ? [main, oldOpen, oldClosed, side] : [main, oldOpen, oldClosed]
    const focusLost = !!active && leaving.some((el) => el.contains(active))

    // Mutate: the two rows, the groups' "open here" mark, <head>, the post.
    disposeSidebarRow(oldClosed)
    sideMap?.destroy()
    post.destroy()
    const opened = document.adoptNode(nextOpen)
    const closed = document.adoptNode(nextClosed)
    oldOpen.replaceWith(closed)
    oldClosed.replaceWith(opened)
    side.querySelectorAll<HTMLElement>('.nfn-group').forEach((g) => {
      const twin = doc.querySelector<HTMLElement>(`#nfn-side .nfn-group[data-group="${CSS.escape(g.dataset.group ?? '')}"]`)
      if (!twin) return
      g.classList.toggle('has-open', twin.classList.contains('has-open'))
      const act = g.querySelector('.nfn-gact')
      if (act) act.textContent = twin.querySelector('.nfn-gact')?.textContent ?? ''
    })
    swapHead(doc)
    // The new post's start() below puts its section on the link (syncLangLink).
    const nextLang = doc.querySelector('.nfn-lang')?.getAttribute('href')
    if (langLink && nextLang) langLink.setAttribute('href', nextLang)
    const json = document.querySelector('[data-nfn-i18n]')
    if (json) json.textContent = doc.querySelector('[data-nfn-i18n]')?.textContent ?? ''
    i18n = next
    nextMain.querySelectorAll('script').forEach((s) => s.remove())
    // Copied out first: adopting a node takes it out of the live childNodes.
    main.replaceChildren(...Array.from(nextMain.childNodes).map((n) => document.adoptNode(n)))

    if (push) {
      history.replaceState({ ...history.state, nfnY: leavingY }, '')
      history.pushState({ nfnY: 0 }, '', url.href)
    }
    // From the first soft navigation on, this page restores the scroll of its own entries.
    if (!navigated) { navigated = true; history.scrollRestoration = 'manual' }
    currentPath = pathKey(url.pathname)

    initSidebarRow(closed, rowOptions)
    sideMap = openMap(opened)
    post = initPost(postDeps())
    window.scrollTo({ top: 0, behavior: 'instant' })
    // The section of the URL, its index, and the open map's two-row cap (synchronous).
    post.start()
    if (opts.restoreY != null) window.scrollTo({ top: opts.restoreY, behavior: 'instant' })
    closeSide()

    // Play: cells, rows and cursor (with reduced motion, none of it moves).
    if (snap) playNoteSwitch(snap, opened, closed, new Map([[oldOpen, closed], [oldClosed, opened]]))
    guides.glide()
    groupPeek.refresh()
    if (focusLost || !document.activeElement || document.activeElement === document.body) {
      main.querySelector<HTMLElement>('.nfn-title')?.focus({ preventScroll: true })
    }
  }

  // The entry's scroll, in history.state (debounced on scroll; flushed before a link is followed).
  let saveTimer = 0
  const saveScroll = () => {
    window.clearTimeout(saveTimer)
    saveTimer = 0
    history.replaceState({ ...history.state, nfnY: window.scrollY }, '')
  }

  // A plain left click on a link to another post of this language. Capture phase: a peek's cells
  // must be measured before the peek's own click handler closes it.
  document.addEventListener('click', (e) => {
    // Any link may add an entry (a #… one in the prose too): its Back must find this scroll.
    if (navigated && saveTimer) saveScroll()
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
    const t = e.target instanceof Element ? e.target : null
    // Line segments (data-href) navigate from their own handlers.
    if (!t || t.closest('[data-href]')) return
    const a = t.closest<HTMLAnchorElement>('a[href]')
    if (!a || !root.contains(a) || a.hasAttribute('download') || (a.target && a.target !== '_self')) return
    const url = new URL(a.href)
    const slug = postSlugOf(url, i18n.postsBase)
    if (!slug || slug === i18n.post) return
    e.preventDefault()
    go(url, { handover: capturePeekHandover(a), fromGroupPeek: groupPeek.contains(a) })
  }, true)

  window.addEventListener('popstate', (e) => {
    const y = (e.state as { nfnY?: unknown } | null)?.nfnY
    const restoreY = typeof y === 'number' ? y : null
    if (pathKey(location.pathname) === currentPath) {
      // Same post (a #… entry): scrollRestoration is manual by now, so put its scroll back; the
      // hashchange that follows shows the section as before.
      if (navigated && restoreY != null) window.scrollTo({ top: restoreY, behavior: 'instant' })
      return
    }
    const url = new URL(location.href)
    if (!postSlugOf(url, i18n.postsBase)) { location.reload(); return }
    go(url, { push: false, restoreY })
  })
  // A hash change within the post (not the one a back / forward to another post brings along).
  window.addEventListener('hashchange', () => { if (pathKey(location.pathname) === currentPath) post.fromHash(true) })

  // Scroll: the index's spy, once per frame; after a soft navigation, the entry's scroll too.
  let frame = 0
  window.addEventListener('scroll', () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; post.spy() })
    if (!navigated) return
    window.clearTimeout(saveTimer)
    saveTimer = window.setTimeout(saveScroll, 200)
  }, { passive: true })

  // ── start: the section and heading of the URL, its index ──
  post.start()
}
