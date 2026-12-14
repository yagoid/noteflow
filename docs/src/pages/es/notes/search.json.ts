// Índice de búsqueda de las notas publicadas con la interfaz en español
// (/noteflow/es/notes/search.json); el de la interfaz en inglés es src/pages/notes/search.json.ts.
import type { APIRoute } from 'astro';
import { searchIndex } from '../../../notes/load';

export const GET: APIRoute = () =>
  new Response(searchIndex('es'), { headers: { 'Content-Type': 'application/json' } });
