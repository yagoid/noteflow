// Helpers of the soft navigation between published notes (./shell.ts drives it): which URLs are
// another post, fetching a post's page, and carrying its <head> over (title, description, canonical,
// Open Graph / Twitter, hreflang alternates, the .md alternate, JSON-LD). Analytics needs nothing:
// GA4's enhanced measurement counts history changes (pushState / popstate) as page views.

/** The slug of a post page under `postsBase` (/…/notes/, the page's interface language), or null. */
export function postSlugOf(url: URL, postsBase: string): string | null {
  if (url.origin !== location.origin || !url.pathname.startsWith(postsBase)) return null
  // `<slug>` or `<slug>/`: not the .md, the .noteflow or search.json next to them.
  const m = /^([^/.]+)\/?$/.exec(url.pathname.slice(postsBase.length))
  if (!m) return null
  try { return decodeURIComponent(m[1]) } catch { return null }
}

const pages = new Map<string, Promise<string>>()

/** The HTML of a post page (kept for the session: back and forward don't fetch again). */
export function loadPost(path: string): Promise<string> {
  let page = pages.get(path)
  if (!page) {
    page = fetch(path, { credentials: 'same-origin' }).then((r) => {
      if (!r.ok) throw new Error(`${r.status} ${path}`)
      return r.text()
    })
    page.catch(() => pages.delete(path))
    pages.set(path, page)
  }
  return page
}

const HEAD = [
  'meta[name="description"]',
  'meta[property="og:title"]',
  'meta[property="og:description"]',
  'meta[property="og:url"]',
  'meta[name="twitter:title"]',
  'meta[name="twitter:description"]',
  'link[rel="canonical"]',
  'link[rel="alternate"][hreflang="en"]',
  'link[rel="alternate"][hreflang="es"]',
  'link[rel="alternate"][hreflang="x-default"]',
  'link[rel="alternate"][type="text/markdown"]',
]

/** Takes the post-specific parts of `doc`'s <head> into the page's. */
export function swapHead(doc: Document): void {
  document.title = doc.title
  for (const sel of HEAD) {
    const cur = document.head.querySelector(sel)
    const next = doc.head.querySelector(sel)
    if (!cur || !next) continue
    for (const attr of ['content', 'href']) {
      const v = next.getAttribute(attr)
      if (v !== null) cur.setAttribute(attr, v)
    }
  }
  const ld = 'script[type="application/ld+json"]'
  const cur = document.head.querySelector(ld)
  const next = doc.head.querySelector(ld)
  if (cur && next) cur.textContent = next.textContent
}
