// Entry point for the published notes' interface dictionary (mirrors src/i18n/docs/cli.ts).
import { notesEn } from './notes.en';
import { notesEs } from './notes.es';
import type { Lang } from '../types';

export type { NotesContent } from './notes.en';

export function getNotesContent(lang: Lang) {
  return lang === 'es' ? notesEs : notesEn;
}
