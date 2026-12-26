// Entry point for the /oauth/consent page dictionary (mirrors src/i18n/docs/share.ts).
import { oauthConsentEn } from './oauth-consent.en';
import { oauthConsentEs } from './oauth-consent.es';
import type { Lang } from '../types';

export function getOauthConsentContent(lang: Lang) {
  return lang === 'es' ? oauthConsentEs : oauthConsentEn;
}
