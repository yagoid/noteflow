// Entry point for the /checkout-complete page dictionary (mirrors src/i18n/docs/pricing.ts).
import { checkoutCompleteEn } from './checkout-complete.en';
import { checkoutCompleteEs } from './checkout-complete.es';
import type { Lang } from '../types';

export type { CheckoutCompleteContent } from './checkout-complete.en';

export function getCheckoutCompleteContent(lang: Lang) {
  return lang === 'es' ? checkoutCompleteEs : checkoutCompleteEn;
}
