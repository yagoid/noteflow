// Search index of the published notes, English interface (/noteflow/notes/search.json): one row
// per section with its plain text, fetched by the sidebar search of NoteShell.astro the first time
// it gets focus. One index per interface, each over its own list (src/notes/load.ts searchIndex);
// the Spanish one is src/pages/es/notes/search.json.ts.
import type { APIRoute } from 'astro';
import { searchIndex } from '../../notes/load';

export const GET: APIRoute = () =>
  new Response(searchIndex('en'), { headers: { 'Content-Type': 'application/json' } });
