import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// Plain JS on purpose: the website's build, its sitemap and publish-note share it.
import { pairTranslations, postRefsOnDisk } from '../../docs/scripts/note-translations.mjs'

// The website's published notes (docs/, /notes/<slug>) exist in two languages: a translation is a
// post folder of its own whose publish.json names its original (`translationOf`). This rule decides
// which page is real and which one redirects, so a link that does not hold must leave both posts
// on their own with a warning, never break the build (pages.yml deploys on every push).

const es = (slug: string, extra: object = {}) => ({ slug, lang: 'es', ...extra })
const en = (slug: string, extra: object = {}) => ({ slug, lang: 'en', ...extra })

describe('translations of the published notes (docs/scripts/note-translations.mjs)', () => {
  it('pairs a translation with its original, in both directions', () => {
    const { twins, warnings } = pairTranslations([
      es('contexto', { sections: ['a', 'b'] }),
      en('context', { translationOf: 'contexto', sections: ['a', 'b'] }),
      es('sola', { sections: ['x'] }),
    ])
    expect(Object.fromEntries(twins)).toEqual({ contexto: 'context', context: 'contexto' })
    expect(warnings).toEqual([])
  })

  it('keeps the pair and warns when the sections are not the same ids in the same order', () => {
    for (const sections of [['b', 'a'], ['a'], ['a', 'b', 'c']]) {
      const { twins, warnings } = pairTranslations([
        es('contexto', { sections: ['a', 'b'] }),
        en('context', { translationOf: 'contexto', sections }),
      ])
      expect(twins.get('context')).toBe('contexto')
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toMatch(/same section ids/)
    }
  })

  it('does not compare sections it was not given (the sitemap reads publish.json alone)', () => {
    const { twins, warnings } = pairTranslations([es('contexto'), en('context', { translationOf: 'contexto' })])
    expect(twins.size).toBe(2)
    expect(warnings).toEqual([])
  })

  it('drops with a warning a link that cannot hold, leaving both posts on their own', () => {
    const cases: [object[], RegExp][] = [
      [[en('context', { translationOf: 'gone' })], /no post has that slug/],
      [[es('contexto'), es('otra', { translationOf: 'contexto' })], /both posts are in "es"/],
      [[en('context', { translationOf: 'context' })], /cannot translate itself/],
      [[es('a', { translationOf: 'b' }), en('b', { translationOf: 'a' })], /is a translation itself/],
    ]
    for (const [posts, why] of cases) {
      const { twins, warnings } = pairTranslations(posts as Parameters<typeof pairTranslations>[0])
      expect(twins.size).toBe(0)
      expect(warnings.length).toBeGreaterThan(0)
      expect(warnings[0]).toMatch(why)
    }
  })

  it('gives a post one translation at most: a second one is dropped, whatever the order on disk', () => {
    const posts = [es('contexto'), en('zz-second', { translationOf: 'contexto' }), en('context', { translationOf: 'contexto' })]
    for (const list of [posts, [...posts].reverse()]) {
      const { twins, warnings } = pairTranslations(list)
      expect(Object.fromEntries(twins)).toEqual({ contexto: 'context', context: 'contexto' })
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toMatch(/"zz-second".*already has the translation "context"/)
    }
  })

  it('reads the post folders of a directory: publish.json next to a note.md', () => {
    const dir = mkdtempSync(join(tmpdir(), 'noteflow-web-notes-'))
    try {
      const folder = (name: string, publish: string | null, note = true) => {
        mkdirSync(join(dir, name))
        if (publish !== null) writeFileSync(join(dir, name, 'publish.json'), publish)
        if (note) writeFileSync(join(dir, name, 'note.md'), '---\nid: x\n---\n')
      }
      folder('contexto', JSON.stringify({ slug: 'contexto', lang: 'es' }))
      folder('context', JSON.stringify({ slug: 'context', lang: 'en', translationOf: 'contexto' }))
      folder('half-written', '{ "slug": "half')
      folder('no-note', JSON.stringify({ slug: 'no-note', lang: 'en' }), false)
      folder('no-publish', null)
      const refs = postRefsOnDisk(dir).sort((a, b) => a.slug.localeCompare(b.slug))
      expect(refs).toEqual([{ slug: 'context', lang: 'en', translationOf: 'contexto' }, { slug: 'contexto', lang: 'es' }])
      expect(postRefsOnDisk(join(dir, 'missing'))).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
