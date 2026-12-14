// What belongs to the post on screen (everything inside .nfn-main): its sections shown one at a
// time as tabs, the floating index of the active section and its scroll spy, the copy-link buttons
// of the tabs and headings, the closing card's tabs and prompts, the tickable checklists and their
// reset. The soft navigation between posts (./shell.ts) destroys it and builds it again on the new
// post's markup; what outlives a post (sidebar, search, theme, toast, window listeners) is the
// shell's. Listeners go on elements of the post, which leave with it, or are removed in destroy().

import { initChecklists, type ChecklistLabels } from './checklists'

export interface PostLabels {
  post: string
  copied: string
  copyHeading: string
  copiedPrompt: string
  checklist: ChecklistLabels & { resetDone: string }
}

export interface PostDeps {
  root: HTMLElement
  /** .nfn-main: it stays across posts, its content is the post's. */
  main: HTMLElement
  labels: PostLabels
  reduceMotion: MediaQueryList
  say: (msg: string) => void
  copy: (text: string, msg: string) => void
  /** The open section changed (its anchor): the sidebar's open map must keep its cell visible. */
  onSectionChange: (section: string) => void
}

export type PostController = ReturnType<typeof initPost>

const DASH = [16, 11, 7]

export function initPost({ root, main, labels, reduceMotion, say, copy, onSectionChange }: PostDeps) {
  const sections = Array.from(main.querySelectorAll<HTMLElement>('.nfn-section'))
  const tabsBar = main.querySelector('.nfn-tabs') as HTMLElement
  const topBar = root.querySelector('.nfn-top') as HTMLElement
  const tocEl = main.querySelector('[data-toc]') as HTMLElement
  const LINK_ICON = (main.querySelector('.nfn-tab-copy') as HTMLElement | null)?.innerHTML ?? ''
  const pageUrl = (hash: string) => `${location.origin}${location.pathname}${hash ? `#${hash}` : ''}`

  // ── sections as tabs ──
  const stickyOffset = () => topBar.offsetHeight + tabsBar.offsetHeight + 12
  const scrollToEl = (el: Element) => {
    const y = el.getBoundingClientRect().top + window.scrollY - stickyOffset()
    window.scrollTo({ top: Math.max(0, y), behavior: reduceMotion.matches ? 'auto' : 'smooth' })
  }
  let active = sections.find((s) => s.classList.contains('is-active'))?.id ?? sections[0]?.id
  const activate = (slug: string) => {
    if (!sections.some((s) => s.id === slug)) return false
    const changed = slug !== active
    active = slug
    sections.forEach((s) => s.classList.toggle('is-active', s.id === slug))
    main.querySelectorAll('[data-tab-cell]').forEach((c) => c.classList.toggle('is-active', c.getAttribute('data-tab-cell') === slug))
    // The tabs and the open note's cells (sidebar, group peek): every same-post section link.
    root.querySelectorAll<HTMLAnchorElement>('a[data-tab]').forEach((a) => {
      if (a.getAttribute('data-tab') === slug) a.setAttribute('aria-current', 'true')
      else a.removeAttribute('aria-current')
    })
    if (changed) {
      buildToc()
      onSectionChange(slug)
      checklists.refresh()
    }
    return true
  }
  // Back to the top of the note when a tab changes and the reader had scrolled past it.
  const showTop = () => {
    const head = main.querySelector('.nfn-head') as HTMLElement
    if (head.getBoundingClientRect().top < topBar.offsetHeight + tabsBar.offsetHeight) {
      window.scrollTo({ top: head.getBoundingClientRect().top + window.scrollY - topBar.offsetHeight - tabsBar.offsetHeight - 4, behavior: 'auto' })
    }
  }
  const fromHash = (smooth: boolean) => {
    let hash = ''
    try { hash = decodeURIComponent(location.hash.slice(1)) } catch { /* malformed hash */ }
    if (!hash) return
    const [slug] = hash.split('--')
    if (!activate(slug)) return
    const target = hash.includes('--') ? document.getElementById(hash) : null
    if (target) {
      if (smooth) scrollToEl(target)
      else window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY - stickyOffset(), behavior: 'instant' })
    } else showTop()
  }
  /** A section of this post, from a link (tab, open note's cell, search hit…): shown, URL updated. */
  const openSection = (slug: string) => {
    history.replaceState(history.state, '', `#${slug}`)
    activate(slug)
    showTop()
  }

  // ── copy links: the active tab, each heading, the prompt of the closing card ──
  main.querySelectorAll<HTMLButtonElement>('[data-copy-section]').forEach((b) =>
    b.addEventListener('click', () => copy(pageUrl(b.dataset.copySection as string), labels.copied)))
  main.querySelectorAll<HTMLButtonElement>('[data-copy-text]').forEach((b) =>
    b.addEventListener('click', () => copy(b.dataset.copyText as string, labels.copiedPrompt)))
  main.querySelectorAll<HTMLElement>('.nfn-section :is(h1, h2, h3)[id]').forEach((h) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'nfn-hcopy'
    b.setAttribute('aria-label', labels.copyHeading)
    b.title = labels.copyHeading
    b.innerHTML = LINK_ICON
    b.addEventListener('click', () => {
      history.replaceState(history.state, '', `#${h.id}`)
      copy(pageUrl(h.id), labels.copied)
    })
    h.appendChild(b)
  })

  // ── floating index of the active section (EditorToc of the app) ──
  function buildToc() {
    const section = sections.find((s) => s.id === active)
    if (!tocEl || !section) return
    const heads = Array.from(section.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id]'))
      .filter((h) => !h.closest('blockquote') && (h.textContent || '').trim())
    const dashes = tocEl.querySelector('.nfn-toc-dashes') as HTMLElement
    const panel = tocEl.querySelector('.nfn-toc-panel') as HTMLElement
    tocEl.hidden = heads.length < 2
    if (tocEl.hidden) return
    const levels = heads.map((h) => Number(h.tagName[1]))
    const min = Math.min(...levels)
    dashes.innerHTML = heads.map((_, i) => `<span style="width:${DASH[Math.min(levels[i] - min, 2)]}px"></span>`).join('')
    dashes.style.gap = heads.length > 20 ? '4px' : '7px'
    panel.innerHTML = ''
    heads.forEach((h, i) => {
      const a = document.createElement('a')
      a.href = `#${h.id}`
      a.textContent = (h.firstChild?.textContent ?? h.textContent ?? '').trim() || (h.textContent || '').trim()
      a.title = a.textContent
      a.dataset.level = String(levels[i])
      a.style.paddingLeft = `${8 + (levels[i] - min) * 14}px`
      panel.appendChild(a)
    })
    spy()
  }
  let hoverTimer = 0
  const setOpen = (open: boolean, delay: number) => {
    window.clearTimeout(hoverTimer)
    hoverTimer = window.setTimeout(() => {
      tocEl.classList.toggle('is-open', open)
      tocEl.querySelector('.nfn-toc-dashes')?.setAttribute('aria-expanded', String(open))
    }, delay)
  }
  tocEl.addEventListener('mouseenter', () => setOpen(true, 90))
  tocEl.addEventListener('mouseleave', () => setOpen(false, 160))
  tocEl.addEventListener('focusin', () => setOpen(true, 0))
  tocEl.addEventListener('focusout', (e) => { if (!tocEl.contains(e.relatedTarget as Node | null)) setOpen(false, 0) })
  tocEl.addEventListener('keydown', (e) => { if (e.key === 'Escape') { (document.activeElement as HTMLElement | null)?.blur(); setOpen(false, 0) } })
  tocEl.querySelector('.nfn-toc-dashes')?.addEventListener('click', () => setOpen(!tocEl.classList.contains('is-open'), 0))
  tocEl.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('.nfn-toc-panel a')
    if (!a) return
    e.preventDefault()
    const id = (a.getAttribute('href') || '').slice(1)
    history.replaceState(history.state, '', `#${id}`)
    const target = document.getElementById(id)
    if (target) scrollToEl(target)
  })
  /** Marks the heading being read (the shell calls it on scroll, once per frame). */
  function spy() {
    const section = sections.find((s) => s.id === active)
    if (!section || tocEl.hidden) return
    const heads = Array.from(section.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id]')).filter((h) => !h.closest('blockquote'))
    const limit = stickyOffset() + 48
    const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
    let current = -1
    if (atBottom) {
      for (let i = heads.length - 1; i >= 0; i--) if (heads[i].getBoundingClientRect().top < window.innerHeight) { current = i; break }
    } else {
      heads.forEach((h, i) => { if (h.getBoundingClientRect().top <= limit) current = i })
    }
    tocEl.querySelectorAll('.nfn-toc-dashes span').forEach((d, i) => d.classList.toggle('is-active', i === current))
    tocEl.querySelectorAll('.nfn-toc-panel a').forEach((a, i) => {
      if (i === current) a.setAttribute('aria-current', 'location')
      else a.removeAttribute('aria-current')
    })
  }

  // ── checklists: tickable, saved in this browser; the reset shows only when something differs ──
  const resetWrap = main.querySelector('[data-checks-reset-wrap]') as HTMLElement
  const checklists = initChecklists({
    post: labels.post,
    sections,
    pane: main,
    labels: labels.checklist,
    onDirtyChange: (dirty) => { resetWrap.hidden = !dirty },
  })
  main.querySelector('[data-checks-reset]')?.addEventListener('click', () => {
    checklists.reset()
    say(labels.checklist.resetDone)
    ;(main.querySelector('.nfn-title') as HTMLElement).focus({ preventScroll: true })
  })

  // ── closing card: tabs (arrows, Home and End move between them, as in the WAI tabs pattern) ──
  const ctaTabs = Array.from(main.querySelectorAll<HTMLButtonElement>('[data-cta-tab]'))
  const selectCta = (tab: HTMLButtonElement, focus: boolean) => {
    ctaTabs.forEach((t) => {
      const on = t === tab
      t.setAttribute('aria-selected', String(on))
      t.tabIndex = on ? 0 : -1
      document.getElementById(t.getAttribute('aria-controls') as string)?.classList.toggle('is-active', on)
    })
    if (focus) tab.focus()
  }
  ctaTabs.forEach((tab, i) => {
    tab.addEventListener('click', () => selectCta(tab, false))
    tab.addEventListener('keydown', (e) => {
      const n = ctaTabs.length
      const to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n
        : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
      if (to < 0) return
      e.preventDefault()
      selectCta(ctaTabs[to], true)
    })
  })

  return {
    activate,
    openSection,
    fromHash,
    showTop,
    spy,
    firstSection: () => sections[0]?.id,
    /** The section and heading of the URL, its index; the sidebar's open map with its cap. */
    start: () => {
      fromHash(false)
      activate(active)
      buildToc()
      onSectionChange(active ?? '')
      checklists.refresh()
    },
    destroy: () => {
      window.clearTimeout(hoverTimer)
      checklists.destroy()
    },
  }
}
