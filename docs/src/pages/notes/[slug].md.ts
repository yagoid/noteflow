// A post as one Markdown file (/noteflow/notes/<slug>.md), for AI agents that read the web: an agent
// can follow the note without NoteFlow, keeping a local copy and ticking its checkboxes there.
// One per post, shared by both interface languages; the header is in the post's language.
// The Content-Type below only applies in `astro dev`: the build writes a plain file and GitHub
// Pages serves it by extension (.md → text/markdown; charset=utf-8).
import type { APIRoute } from 'astro';
import { getNotesContent } from '../../i18n/docs/notes';
import { getPosts, postMarkdown, type Post } from '../../notes/load';

export function getStaticPaths() {
  return getPosts().map((post) => ({ params: { slug: post.slug }, props: { post } }));
}

export const GET: APIRoute = ({ props, site }) => {
  const post = (props as { post: Post }).post;
  return new Response(postMarkdown(post, site, getNotesContent(post.lang).markdown), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
