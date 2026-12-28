// Entry point for the /claude page dictionary (mirrors src/i18n/docs/ai.ts).
import { claudeEn } from './claude.en';
import { claudeEs } from './claude.es';
import type { Lang } from '../types';

export type { ClaudeContent } from './claude.en';

export function getClaudeContent(lang: Lang) {
  return lang === 'es' ? claudeEs : claudeEn;
}
