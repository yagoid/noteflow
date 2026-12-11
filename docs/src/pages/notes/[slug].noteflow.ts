// "Open in NoteFlow": the post as a .noteflow export (/noteflow/notes/<slug>.noteflow), the file
// the app's Settings → Data → Import notes → NoteFlow file reads. One per post, shared by both
// interface languages.
import type { APIRoute } from 'astro';
import { getPosts, noteflowExport, type Post } from '../../notes/load';

export function getStaticPaths() {
  return getPosts().map((post) => ({ params: { slug: post.slug }, props: { post } }));
}

export const GET: APIRoute = ({ props }) =>
  new Response(noteflowExport((props as { post: Post }).post), {
    headers: { 'Content-Type': 'application/octet-stream' },
  });
