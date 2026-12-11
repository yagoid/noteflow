// Published notes (/notes/<slug>): read at build time from docs/src/content/notes/<slug>/, the
// copies of v2 note folders written by scripts/publish-note.mjs (note.md + one .md per section +
// publish.json, the web-only metadata). Each section goes through the app's own renderer
// (./lib/markdownHtml.ts, synced by scripts/notes-sync.mjs), so the page shows the HTML the editor
// loads; this module only adds what the page needs: ids on headings, disabled checkboxes (the
// client script enables them: ./checklists.ts), links between published sections, a placeholder for
// drawings and images inlined from the folder.

import fs from 'node:fs'
import path from 'node:path'
import yaml from 'js-yaml'
import { getRelativeLocaleUrl } from 'astro:i18n'
import { href } from '../lib/url'
import { htmlFromMarkdown } from './lib/markdownHtml'
import { colorOf, type TagColor } from './theme'
import type { Lang } from '../i18n'

declare const __NOTES_DIR__: string

/** publish.json `cta`: the post's own card text (in its language) and the prompt of step 3. */
export interface PostCta {
  title?: string
  text?: string
  prompt?: string
  /** Prompt of the "without installing anything" tab; `{url}` = the note's .md. */
  webPrompt?: string
}

/** publish.json */
interface PublishMeta {
  slug: string
  group: string
  lang: Lang
  description: string
  date: string
  hiddenSections?: string[]
  cta?: PostCta
}

export interface Heading {
  level: 1 | 2 | 3
  text: string
  id: string
  /** Indent step relative to the section's shallowest heading (buildTocItems of the app). */
  depth: number
}

export interface PostSection {
  id: string
  name: string
  /** Anchor of the section: /notes/<slug>#<slug> opens its tab. Unique in the post. */
  slug: string
  color: TagColor
  /** Renderer output with heading ids; relations and drawings are resolved per page (sectionHtml). */
  html: string
  headings: Heading[]
  /** Plain text, for the search index. */
  text: string
  size: number
  /** Its file in the folder (key of `bundle.files`, the Markdown with images inlined). */
  file: string
}

export interface Post {
  slug: string
  noteId: string
  title: string
  group: string
  groupColor: TagColor
  /** Language of the content (the interface follows the page's locale). */
  lang: Lang
  description: string
  /** First publication, YYYY-MM-DD (publish.json). */
  date: string
  /** note.md `updated` (ISO), the note's last edit. */
  updated: string
  created: string
  cta?: PostCta
  sections: PostSection[]
  /** The note as a .noteflow export ({ dir, files }), for "Download note". */
  bundle: { dir: string; files: Record<string, string> }
}

export interface PostGroup {
  name: string
  color: TagColor
  posts: Post[]
}

const MIME: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.avif': 'image/avif',
}

const lf = (s: string) => s.replace(/\r\n/g, '\n')
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? '' : String(v))

/** Lowercase words joined by '-', accents transliterated (the folder-name rule of the app). */
export function slugify(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

const decode = (s: string) => s
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&')
export const plainText = (html: string) => decode(html.replace(/<br\s*\/?>/g, ' ').replace(/<\/(p|li|h\d|td|th|div|pre)>/g, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function frontmatter(raw: string): Record<string, unknown> {
  const m = /^\uFEFF?---\n([\s\S]*?)\n---\s*$/.exec(lf(raw))
  return m ? ((yaml.load(m[1]) as Record<string, unknown>) ?? {}) : {}
}

/** A relative image of the folder → data URI (src is decoded, as imageSrc receives it). */
function inlineImage(postDir: string, src: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('/') || src.startsWith('#')) return src
  const abs = path.resolve(postDir, src)
  if (!abs.startsWith(path.resolve(postDir) + path.sep) || !fs.existsSync(abs)) return src
  const mime = MIME[path.extname(abs).toLowerCase()]
  return mime ? `data:${mime};base64,${fs.readFileSync(abs).toString('base64')}` : src
}

/**
 * Links whose target is not http(s), mailto, an anchor or a relative path (javascript:, data:,
 * file:, noteflow:…) lose their href: the text stays, nothing runs or opens. The scheme is read
 * after decoding entities and dropping control characters and spaces, as a browser would.
 */
function safeLinks(html: string): string {
  return html.replace(/<a href="([^"]*)">/g, (m, raw: string) => {
    const target = [...decode(raw)].filter((ch) => ch.charCodeAt(0) > 0x20 && ch.charCodeAt(0) !== 0x7f).join('')
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(target)?.[1].toLowerCase()
    return !scheme || scheme === 'http' || scheme === 'https' || scheme === 'mailto' ? m : '<a>'
  })
}

/** Ids on the headings (`<section>--<heading>`), and the outline for the floating index. */
function withHeadingIds(html: string, sectionSlug: string): { html: string; headings: Heading[] } {
  const used = new Set<string>()
  const raw: Omit<Heading, 'depth'>[] = []
  const out = html.replace(/<h([1-3])>([\s\S]*?)<\/h\1>/g, (_m, level: string, inner: string) => {
    const text = plainText(inner)
    const base = `${sectionSlug}--${slugify(text) || 'h'}`
    let id = base
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`
    used.add(id)
    if (text) raw.push({ level: Number(level) as 1 | 2 | 3, text, id })
    return `<h${level} id="${id}">${inner}</h${level}>`
  })
  const min = Math.min(...raw.map((h) => h.level))
  return { html: out, headings: raw.map((h) => ({ ...h, depth: h.level - min })) }
}

/** Folder name of a note: noteDirname of the app (slug of the title, 40 chars, then the id). */
function noteDirname(id: string, title: string): string {
  const slug = title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 40)
  return slug ? `${slug}-${id}` : id
}

function readPost(postDir: string): Post | null {
  let meta: PublishMeta
  let noteMd: string
  try {
    meta = JSON.parse(fs.readFileSync(path.join(postDir, 'publish.json'), 'utf8'))
    noteMd = fs.readFileSync(path.join(postDir, 'note.md'), 'utf8')
  } catch {
    return null
  }
  const fm = frontmatter(noteMd)
  const hidden = new Set(meta.hiddenSections ?? [])
  const usedSlugs = new Set<string>()
  const sections: PostSection[] = []
  const files: Record<string, string> = { 'note.md': lf(noteMd) }
  const entries = Array.isArray(fm.sections) ? (fm.sections as Record<string, unknown>[]) : []
  for (const s of entries) {
    const id = String(s.id)
    const file = String(s.file)
    if (hidden.has(id) || !fs.existsSync(path.join(postDir, file))) continue
    const md = lf(fs.readFileSync(path.join(postDir, file), 'utf8'))
    const name = String(s.name ?? '').trim() || id
    let slug = slugify(name) || id.toLowerCase()
    for (let n = 2; usedSlugs.has(slug); n++) slug = `${slugify(name) || id.toLowerCase()}-${n}`
    usedSlugs.add(slug)
    const rendered = withHeadingIds(safeLinks(htmlFromMarkdown(md, { imageSrc: (src) => inlineImage(postDir, src) })), slug)
    // The export carries the images inside the markdown (the importer only writes text files).
    files[file] = md.replace(/(!\[[^\]]*\]\()([^)\s]+)(\))/g, (_m, a: string, src: string, b: string) => {
      let decoded = src
      try { decoded = decodeURI(src) } catch { /* keep */ }
      return a + inlineImage(postDir, decoded) + b
    })
    sections.push({
      id, name, slug, color: colorOf(name),
      html: rendered.html.replace(/<input type="checkbox"/g, '<input type="checkbox" disabled'),
      headings: rendered.headings,
      text: plainText(rendered.html),
      size: md.length,
      file,
    })
  }
  if (!sections.length) return null
  const noteId = String(fm.id ?? meta.slug)
  const title = String(fm.title ?? meta.slug)
  return {
    slug: meta.slug,
    noteId,
    title,
    group: meta.group,
    groupColor: colorOf(meta.group),
    lang: meta.lang === 'es' ? 'es' : 'en',
    description: meta.description,
    date: meta.date,
    updated: iso(fm.updated) || meta.date,
    created: iso(fm.created) || meta.date,
    cta: meta.cta,
    sections,
    bundle: { dir: noteDirname(noteId, title), files },
  }
}

let cache: Post[] | null = null

/** Every published post, newest first (publication date, then last edit). */
export function getPosts(): Post[] {
  if (cache && !import.meta.env.DEV) return cache
  const dir = __NOTES_DIR__
  const posts = fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => readPost(path.join(dir, e.name)))
      .filter((p): p is Post => p !== null)
    : []
  posts.sort((a, b) => b.date.localeCompare(a.date) || b.updated.localeCompare(a.updated) || a.title.localeCompare(b.title))
  cache = posts
  return posts
}

/** The sidebar: groups ordered by their newest post, posts newest first inside each. */
export function getGroups(): PostGroup[] {
  const groups = new Map<string, PostGroup>()
  for (const post of getPosts()) {
    const g = groups.get(post.group) ?? { name: post.group, color: post.groupColor, posts: [] }
    g.posts.push(post)
    groups.set(post.group, g)
  }
  return [...groups.values()]
}

/** A post's page, with the trailing slash GitHub Pages serves it at (no redirect). */
export const postUrl = (lang: Lang, slug: string, hash = '') =>
  getRelativeLocaleUrl(lang, `/notes/${slug}`).replace(/\/?$/, '/') + (hash ? `#${hash}` : '')

export interface DrawingLabels {
  title: string
  hint: string
  source: string
}

/**
 * A section's HTML for a page in `lang`: links to published sections become links (in this
 * post: its anchor; in another: that post's page in the same locale), the rest stay text; a
 * drawing becomes a placeholder (the web has no drawing view), Mermaid keeping its source folded.
 */
export function sectionHtml(post: Post, section: PostSection, lang: Lang, labels: DrawingLabels): string {
  const posts = getPosts()
  return section.html
    .replace(
      /<span data-type="section-relation" data-note-id="([^"]*)" data-section-id="([^"]*)"(?: data-view="[^"]*")?>([\s\S]*?)<\/span>/g,
      (_m, noteId: string, sectionId: string, label: string) => {
        const target = decode(noteId) === post.noteId ? post : posts.find((p) => p.noteId === decode(noteId))
        const sec = target?.sections.find((s) => s.id === decode(sectionId))
        if (!target || !sec) return `<span class="nfn-rel-off">${label}</span>`
        const url = target === post ? `#${sec.slug}` : postUrl(lang, target.slug, sec.slug)
        return `<a class="nfn-rel" href="${url}" data-type="section-relation"${target === post ? ` data-tab="${sec.slug}"` : ''}>${label}</a>`
      },
    )
    .replace(
      /<div data-type="drawing" data-kind="([^"]*)" data-attrs="[^"]*" data-body="([^"]*)">[\s\S]*?<\/pre><\/div>/g,
      (_m, kind: string, body: string) => {
        const name = kind === 'mermaid' ? 'Mermaid' : 'Excalidraw'
        const source = kind === 'mermaid'
          ? `<details class="nfn-drawing-src"><summary>${escapeHtml(labels.source)}</summary><pre><code>${escapeHtml(decode(body.replace(/&#10;/g, '\n').replace(/&#9;/g, '\t')))}</code></pre></details>`
          : ''
        return `<div class="nfn-drawing" data-kind="${kind}"><div class="nfn-drawing-card">` +
          '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="M2 2l7.586 7.586"/><circle cx="11" cy="11" r="2"/></svg>' +
          `<div><strong>${escapeHtml(labels.title)}</strong> <span class="nfn-drawing-kind">${name}</span>` +
          `<p>${escapeHtml(labels.hint)}</p></div></div>${source}</div>`
      },
    )
}

/** Absolute URL of a post's page in `lang` (site + base of astro.config.mjs). */
export const postAbsUrl = (site: URL | undefined, lang: Lang, slug: string) => new URL(postUrl(lang, slug), site).href

/** Absolute URL of a post as one Markdown file (/notes/<slug>.md, one per post). */
export const postMdUrl = (site: URL | undefined, slug: string) => new URL(href(`/notes/${slug}.md`), site).href

export interface MarkdownLabels {
  source: string
  published: string
  updated: string
  agents: string
}

/**
 * The whole post as one Markdown file, for agents: a header (title, source, dates, a note on how
 * to use it without NoteFlow) and the sections in order, separated by `---`. A section that does
 * not start with a heading gets `# <its name>`, so every one can be told apart.
 */
export function postMarkdown(post: Post, site: URL | undefined, labels: MarkdownLabels): string {
  const updated = post.updated.slice(0, 10)
  const header = [
    `# ${post.title}`,
    '',
    `> ${labels.source}: ${postAbsUrl(site, post.lang, post.slug)}`,
    `> ${labels.published}: ${post.date}${updated > post.date ? ` · ${labels.updated}: ${updated}` : ''}`,
    '>',
    `> ${labels.agents}`,
  ].join('\n')
  const bodies = post.sections.map((s) => {
    const md = (post.bundle.files[s.file] ?? '').trim()
    const first = md.split('\n').find((l) => l.trim()) ?? ''
    return /^#{1,3}\s/.test(first) ? md : `# ${s.name}\n\n${md}`
  })
  return [header, ...bodies].join('\n\n---\n\n') + '\n'
}

/** The .noteflow export of a post: what Settings → Data → Import notes → NoteFlow file reads. */
export function noteflowExport(post: Post): string {
  return JSON.stringify({ version: 2, exported: `${post.date}T00:00:00.000Z`, app: 'noteflow', notes: [post.bundle] }, null, 2)
}
