// Entry point for the /sticky-notes-linux page dictionary (mirrors src/i18n/docs/agents.ts).
import { stickyLinuxEn } from './sticky-linux.en';
import { stickyLinuxEs } from './sticky-linux.es';
import type { Lang } from '../types';

export type { StickyLinuxContent } from './sticky-linux.en';

export function getStickyLinuxContent(lang: Lang) {
  return lang === 'es' ? stickyLinuxEs : stickyLinuxEn;
}
