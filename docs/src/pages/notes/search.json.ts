// Search index of the published notes (/noteflow/notes/search.json): one row per section with its
// plain text, fetched by the sidebar search of NoteShell.astro the first time it gets focus.
import type { APIRoute } from 'astro';
import { getPosts } from '../../notes/load';

export const GET: APIRoute = () =>
  new Response(JSON.stringify(getPosts().flatMap((post) =>
    post.sections.map((s) => ({ p: post.slug, t: post.title, s: s.slug, n: s.name, x: s.text })))), {
    headers: { 'Content-Type': 'application/json' },
  });
