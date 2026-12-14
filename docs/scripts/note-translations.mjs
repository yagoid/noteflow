// Which published notes are the two language versions of one post. One rule, shared by the build
// (src/notes/load.ts: pages, redirects, lists), the sitemap (astro.config.mjs) and publish-note.mjs,
// so the three agree on what is a pair. The repo's tests/components/notesWebTranslations.test.ts covers it.
//
// Each version is its own post folder (own slug, lang, group, cta and note id). The translation
// names its original in publish.json: "translationOf": "<slug of the original>". Both keep the same
// section ids in the same order (the section names are translated). The site has two languages, so
// a post has one translation at most.
//
// A link that cannot be honoured is dropped with a warning, never an error: pages.yml deploys on
// every push and a broken build would block the whole site. Both posts then stay on their own,
// each shown in both interfaces as a post without translation.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * @typedef {object} PostRef
 * @property {string} slug
 * @property {string} lang
 * @property {string} [translationOf] Slug of the post this one translates.
 * @property {string[]} [sections] Ids of its published sections, in order (left out: not compared).
 */

/**
 * @param {PostRef[]} posts
 * @returns {{ twins: Map<string, string>, warnings: string[] }} `twins`: slug → slug of its other
 *   language version, in both directions.
 */
export function pairTranslations(posts) {
  const bySlug = new Map(posts.map((p) => [p.slug, p]))
  /** @type {Map<string, string>} */
  const twins = new Map()
  /** @type {string[]} */
  const warnings = []
  const translations = posts.filter((p) => p.translationOf).sort((a, b) => a.slug.localeCompare(b.slug))
  for (const post of translations) {
    const original = bySlug.get(/** @type {string} */ (post.translationOf))
    const drop = (/** @type {string} */ why) => warnings.push(`"${post.slug}": translationOf "${post.translationOf}" ignored, ${why}`)
    if (!original) { drop('no post has that slug'); continue }
    if (original === post) { drop('a post cannot translate itself'); continue }
    if (original.lang === post.lang) { drop(`both posts are in "${post.lang}"`); continue }
    if (original.translationOf) { drop(`"${original.slug}" is a translation itself (point at the original)`); continue }
    if (twins.has(original.slug)) { drop(`"${original.slug}" already has the translation "${twins.get(original.slug)}"`); continue }
    twins.set(post.slug, original.slug)
    twins.set(original.slug, post.slug)
    if (post.sections && original.sections && post.sections.join('\n') !== original.sections.join('\n')) {
      warnings.push(`"${post.slug}" and "${original.slug}" do not have the same section ids in the same order: the language switch and the links from other posts open the top of the note for a section without a match`)
    }
  }
  return { twins, warnings }
}

/**
 * The post folders of `dir` as refs, from publish.json alone (no section ids): what the sitemap
 * needs to know which pages are redirects. A folder without publish.json or note.md is not a post.
 * @param {string} dir
 * @returns {PostRef[]}
 */
export function postRefsOnDisk(dir) {
  if (!existsSync(dir)) return []
  /** @type {PostRef[]} */
  const refs = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !existsSync(join(dir, entry.name, 'note.md'))) continue
    try {
      const meta = JSON.parse(readFileSync(join(dir, entry.name, 'publish.json'), 'utf8'))
      if (typeof meta?.slug !== 'string') continue
      refs.push({
        slug: meta.slug,
        lang: meta.lang === 'es' ? 'es' : 'en',
        ...(typeof meta.translationOf === 'string' && meta.translationOf ? { translationOf: meta.translationOf } : {}),
      })
    } catch { /* not a post */ }
  }
  return refs
}
