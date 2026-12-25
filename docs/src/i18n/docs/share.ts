// Entry point for the /share page dictionary (mirrors src/i18n/docs/pricing.ts).
import { shareEn } from './share.en';
import { shareEs } from './share.es';
import type { Lang } from '../types';

export function getShareContent(lang: Lang) {
  return lang === 'es' ? shareEs : shareEn;
}
