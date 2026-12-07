// Entry point for the /agents page dictionary (mirrors src/i18n/docs/cli.ts).
import { agentsEn } from './agents.en';
import { agentsEs } from './agents.es';
import type { Lang } from '../types';

export type { AgentsContent } from './agents.en';

export function getAgentsContent(lang: Lang) {
  return lang === 'es' ? agentsEs : agentsEn;
}
