import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwind from '@astrojs/tailwind';
import sitemap from '@astrojs/sitemap';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pairTranslations, postRefsOnDisk } from './scripts/note-translations.mjs';

const SITE = 'https://yagoidz.dev';
const BASE = '/noteflow';
// NOTES_CONTENT_DIR builds against another folder of posts (fixtures, a draft) without touching the content.
const NOTES_DIR = process.env.NOTES_CONTENT_DIR
  ? resolve(process.env.NOTES_CONTENT_DIR)
  : fileURLToPath(new URL('./src/content/notes', import.meta.url));

// Published notes with a translation (src/notes/load.ts pairs them with the same rule): each
// version has its page under its own language, with its own slug, and the other interface's
// address of that slug is a redirect (NoteRedirect.astro). The sitemap leaves the redirects out
// and declares each pair as alternates, which @astrojs/sitemap only finds for equal paths.
const withSlash = (url) => url.replace(/\/?$/, '/');
const notePage = (lang, slug) => `${SITE}${BASE}${lang === 'es' ? '/es' : ''}/notes/${slug}/`;
const noteRefs = postRefsOnDisk(NOTES_DIR);
const noteTwins = pairTranslations(noteRefs).twins;
const noteRedirects = new Set();
const noteAlternates = new Map();
for (const post of noteRefs) {
  const twin = noteTwins.get(post.slug);
  if (!twin) continue;
  const other = post.lang === 'es' ? 'en' : 'es';
  noteRedirects.add(notePage(other, post.slug));
  noteAlternates.set(notePage(post.lang, post.slug), [
    { lang: post.lang, url: notePage(post.lang, post.slug) },
    { lang: other, url: notePage(other, twin) },
  ]);
}

// NoteFlow marketing site. Served from GitHub Pages under a project subpath,
// so `base` must stay in sync with the repo name. The custom domain belongs to the
// user site, and GitHub redirects yagoid.github.io/noteflow to it.
export default defineConfig({
  site: SITE,
  base: BASE,
  trailingSlash: 'ignore',
  // NOTE: the legacy /cli.html → /cli redirect lives in public/cli.html (hand-written
  // meta refresh). Astro's `redirects` option can't be used here: it does not prefix
  // the destination with `base` (it emits url=/cli, a 404 on GitHub Pages) and it
  // generates a cli.html/ *directory* instead of a cli.html file.
  // English is the default locale (no URL prefix, served at /noteflow/); Spanish
  // lives under /noteflow/es/. Manual EN/ES switcher — no browser autodetection.
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'es'],
    routing: { prefixDefaultLocale: false },
  },
  // The published notes (/notes) are read from disk at build time (src/notes/load.ts). The
  // folder is resolved here, where import.meta.url is this file, not a bundled chunk.
  vite: {
    define: { __NOTES_DIR__: JSON.stringify(NOTES_DIR) },
  },
  integrations: [
    react(),
    // We manage our own design tokens in src/styles, so skip Tailwind's base reset injection.
    tailwind({ applyBaseStyles: false }),
    sitemap({
      i18n: { defaultLocale: 'en', locales: { en: 'en', es: 'es' } },
      // /notes and /es/notes only redirect to the newest note (noindex); so does, to its own
      // language, the other interface's address of a translated note. /share is where invite links lead,
      // /oauth/consent where Supabase sends whoever connects an AI app, and /checkout-complete where
      // Stripe Checkout lands after paying (noindex too).
      filter: (page) =>
        !/\/(notes|share|oauth\/consent|checkout-complete)\/$/.test(page) && !noteRedirects.has(withSlash(page)),
      serialize: (item) => {
        const links = noteAlternates.get(withSlash(item.url));
        return links ? { ...item, links } : item;
      },
    }),
  ],
});
