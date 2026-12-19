// Subscription plan prices and visibility rules shown in the UI (Settings → Account and
// Settings → Sync → NoteFlow Cloud). NoteFlow Cloud is the only paid product.
//
// DISPLAY-ONLY prices: the authoritative figure is always the one shown at the Lemon
// Squeezy checkout — these numbers exist so the app can advertise the price before
// opening the browser. Keep them in sync with the LS product variants (and with the
// /pricing page of the website). They are plain EUR amounts; formatPrice() renders
// them for the UI language (en → "€3.99", es → "3,99 €").

import type { Lang } from '../i18n/types'

/** The paid products on sale. Only NoteFlow Cloud: the NoteFlow AI and Bundle plans were retired. */
export type SubscriptionProduct = 'cloud'
export type BillingPeriod = 'monthly' | 'yearly'

export const SUBSCRIPTION_PRICES: Record<SubscriptionProduct, Record<BillingPeriod, number>> = {
  cloud: { monthly: 3.99, yearly: 39.99 },
}

const formatters = new Map<Lang, Intl.NumberFormat>()

/** A EUR amount in the UI language's convention: en → "€3.99", es → "3,99 €". */
export function formatPrice(amount: number, lang: Lang): string {
  let fmt = formatters.get(lang)
  if (!fmt) {
    fmt = new Intl.NumberFormat(lang === 'zh-CN' ? lang : lang === 'es' ? 'es-ES' : 'en-IE', { style: 'currency', currency: 'EUR' })
    formatters.set(lang, fmt)
  }
  return fmt.format(amount)
}

/** Whole percentage saved by paying yearly instead of 12 monthly payments (floored: never overstated). */
export function yearlySavingsPercent(product: SubscriptionProduct): number {
  const { monthly, yearly } = SUBSCRIPTION_PRICES[product]
  return Math.floor((1 - yearly / (monthly * 12)) * 100)
}

/** The bits of the public AccountStatus the plan-visibility rules look at. */
export interface PlanAccountView {
  signedIn: boolean
  entitlements: { cloud: boolean }
  /** False = entitlements never fetched for this session: UNKNOWN, not "not entitled". */
  entitlementsKnown: boolean
}

/**
 * Signed in but the plan was never fetched (offline boot, keychain locked…).
 * Every paid surface then shows a neutral "couldn't verify your plan — Retry"
 * state: NEITHER the Subscribe offers (double-billing risk for a paying user)
 * NOR the "not subscribed" / Enable-gated one.
 */
export function isPlanUnknown(account: PlanAccountView): boolean {
  return account.signedIn && !account.entitlementsKnown
}

/** Known to own the product's entitlement (unknown counts as NOT known-owned). */
export function hasKnownEntitlement(account: PlanAccountView, product: SubscriptionProduct): boolean {
  return account.signedIn && account.entitlementsKnown && account.entitlements[product]
}

/**
 * Is `product` offered as a CHECKOUT (a new subscription)? Signed out: always (the
 * offer routes to sign-in first). Signed in: only once the entitlements are KNOWN
 * and that one is missing — never on an unknown plan (it may already be paid).
 */
export function isPlanOffered(account: PlanAccountView, product: SubscriptionProduct): boolean {
  if (!account.signedIn) return true
  if (!account.entitlementsKnown) return false
  return !account.entitlements[product]
}

/**
 * How the product can be obtained by this account — the single source every paid
 * surface reads so they can never disagree:
 * - 'unknown': signed in, plan never fetched → PlanUnknownNotice, no offer at all;
 * - 'owned': already entitled → nothing to sell;
 * - 'checkout': a new subscription (signed out, or known not to own it).
 */
export type ProductOffer = 'unknown' | 'owned' | 'checkout'

export function productOffer(account: PlanAccountView, product: SubscriptionProduct): ProductOffer {
  if (isPlanUnknown(account)) return 'unknown'
  if (hasKnownEntitlement(account, product)) return 'owned'
  return 'checkout'
}

/**
 * The plan to NAME for a session (sidebar footer, Settings → Account): 'cloud' when
 * entitled, else null (signed out, free / lapsed, or entitlements still unknown —
 * unknown is not shown as a plan).
 */
export function activePlan(account: PlanAccountView): SubscriptionProduct | null {
  if (!account.signedIn || !account.entitlementsKnown) return null
  return account.entitlements.cloud ? 'cloud' : null
}
