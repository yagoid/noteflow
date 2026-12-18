import { useState, type ReactNode } from 'react'
import { AlertCircle, Check, ExternalLink, HelpCircle, Loader, RefreshCw } from 'lucide-react'
import type { AccountStatus } from '../../types'
import {
  SUBSCRIPTION_PRICES,
  productOffer,
  yearlySavingsPercent,
  type SubscriptionProduct,
} from '../../lib/subscriptionPlans'
import { useT } from '../../i18n/useT'
import { tf } from '../../i18n/format'
import { PlanCardBackdrop } from './PlanCardBackdrop'
import { SignInInline } from './SignInInline'
import { PLAN_NAMES, PRIMARY_BUTTON, isCheckoutConfigured, usePrice } from './planOffersShared'

// How the paid plan (NoteFlow Cloud) is offered, shared by every surface that can end
// in a purchase — Settings → Account and Settings → Sync → NoteFlow Cloud — so prices,
// visibility rules and copy can't drift between them. Product principle: value first, ONE price after it, the free
// routes at the same level, and never a price in front of someone who already pays
// unless they asked (see `.agents/context/monetization/plans.md` § "Bloque de planes").
// Visibility rules: src/lib/subscriptionPlans.ts (productOffer & co.); shared
// non-component helpers (names, price formatting, tags): ./planOffersShared.ts.

/** The tag itself (also used for "Free"). */
export function PlanTag({ children }: { children: ReactNode }) {
  return (
    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md border border-solid border-border text-text-muted whitespace-nowrap normal-case">
      {children}
    </span>
  )
}

/**
 * Neutral state for a signed-in account whose plan was never fetched (offline
 * boot, keychain locked…): instead of an offer or a "not subscribed" gate, say we
 * couldn't check yet and offer a Retry. Main also retries on its own (backoff,
 * resume, back online) and the status broadcast replaces this block as soon as the
 * plan is known.
 */
export function PlanUnknownNotice() {
  const t = useT()
  const [checking, setChecking] = useState(false)

  async function retry() {
    setChecking(true)
    try {
      await window.noteflow.accountRefreshEntitlements()
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-text-muted normal-case leading-relaxed">
      {checking ? <Loader size={12} className="animate-spin shrink-0" /> : <HelpCircle size={12} className="shrink-0" />}
      <span>{checking ? t.settings.account.planChecking : t.settings.account.planUnknown}</span>
      {!checking && (
        <button
          type="button"
          onClick={retry}
          className="inline-flex items-center gap-1 text-text-muted hover:text-text underline underline-offset-2 transition-colors"
        >
          <RefreshCw size={10} />
          {t.settings.account.planRetry}
        </button>
      )}
    </div>
  )
}

function BenefitList({ items, muted }: { items: readonly string[]; muted?: string }) {
  return (
    <ul className="space-y-1">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-2 text-[11px] font-mono text-text-muted leading-relaxed">
          <Check size={11} className="mt-[3px] shrink-0 text-accent" />
          <span>{item}</span>
        </li>
      ))}
      {muted && (
        <li className="flex items-start gap-2 text-[11px] font-mono text-text-muted/70 leading-relaxed">
          <Check size={11} className="mt-[3px] shrink-0 text-text-muted/60" />
          <span>{muted}</span>
        </li>
      )}
    </ul>
  )
}

/**
 * Detail of the paid plan (NoteFlow Cloud in Settings → Sync): what it includes first,
 * then ONE plan box — the monthly price with the yearly one (and its saving) under it,
 * the inline sign-in (no trip to another section) or the checkout button. No in-app
 * period switch: the Lemon Squeezy checkout has its own Monthly / Yearly selector and
 * the app can't preselect it, so the box says so. The two columns grow from a
 * flex-basis (not a min-width): where the surface is narrow they wrap into one column
 * and can still shrink to fit, with no overflow, without depending on the viewport.
 */
export function PlanDetail({ product, account }: { product: SubscriptionProduct; account: AccountStatus }) {
  const t = useT()
  const price = usePrice()
  const [busy, setBusy] = useState(false)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [checkoutOpened, setCheckoutOpened] = useState(false)

  const offer = productOffer(account, product)

  // Opens the Lemon Squeezy checkout of the product in the browser (main
  // tags it with the user id). One checkout URL per product: the payment page has
  // its own Monthly / Yearly selector (monthly preselected) — see
  // `.agents/context/monetization.md` § "Precios".
  async function openCheckout() {
    setBusy(true)
    setCheckoutError(null)
    try {
      const result = await window.noteflow.accountOpenCheckout(product)
      if (result.ok) setCheckoutOpened(true)
      else {
        setCheckoutError(
          (result.errorCode && t.settings.account.errors[result.errorCode]) ||
            result.error ||
            t.settings.account.couldNotOpenCheckout,
        )
      }
    } finally {
      setBusy(false)
    }
  }

  const prices = SUBSCRIPTION_PRICES[product]
  let box: ReactNode
  if (!account.configured) {
    box = <p className="text-[11px] font-mono text-text-muted leading-relaxed">{t.settings.account.notAvailable}</p>
  } else if (offer === 'unknown') {
    // Never an offer on an unknown plan: it may already be paid (double billing).
    box = <PlanUnknownNotice />
  } else if (offer === 'owned') {
    box = (
      <span className="flex items-center gap-1.5 text-xs font-mono text-accent">
        <Check size={12} /> {t.settings.plans.inYourPlan}
      </span>
    )
  } else {
    const canCheckout = account.signedIn && isCheckoutConfigured(account, product)
    box = (
      // `border-solid` is explicit: the global `button { border: none }` reset aside,
      // the backdrop canvas sits under the content.
      <div className="relative overflow-hidden rounded-lg border border-solid border-border bg-surface-0 px-3.5 py-3">
        <PlanCardBackdrop />
        <div className="relative space-y-3">
          <div className="flex flex-col">
            <span className="text-sm font-mono font-semibold text-text">{PLAN_NAMES[product]}</span>
          </div>

          <div className="space-y-0.5">
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-mono font-semibold text-text tracking-tight leading-none">
                {price(prices.monthly)}
              </span>
              <span className="text-[11px] font-mono text-text-muted">{t.settings.plans.monthSuffix}</span>
            </div>
            <p className="text-[11px] font-mono text-text-muted/70">
              {tf(t.settings.plans.yearlyAlternative, {
                price: price(prices.yearly),
                percent: yearlySavingsPercent(product),
              })}
            </p>
          </div>

          {!account.signedIn ? (
            <div className="space-y-2">
              <p className="text-[11px] font-mono text-text-muted leading-relaxed">{t.settings.plans.signInToSubscribe}</p>
              <SignInInline primary />
            </div>
          ) : canCheckout ? (
            <div className="space-y-1.5">
              <button type="button" onClick={openCheckout} disabled={busy} className={PRIMARY_BUTTON}>
                {busy ? <Loader size={11} className="animate-spin" /> : <ExternalLink size={11} />}
                {t.settings.plans.continueToPayment}
              </button>
              {checkoutError && (
                <p role="alert" className="flex items-start gap-1.5 text-[11px] font-mono text-red leading-relaxed">
                  <AlertCircle size={12} className="shrink-0 mt-[1px]" />
                  <span>{checkoutError}</span>
                </p>
              )}
              {checkoutOpened && (
                <p role="status" className="text-[11px] font-mono text-text-muted leading-relaxed">
                  {t.settings.plans.checkoutOpened}
                </p>
              )}
            </div>
          ) : (
            <p className="text-[11px] font-mono text-text-muted/60">{t.settings.account.comingSoon}</p>
          )}

          <div className="space-y-0.5 text-[10px] font-mono text-text-muted/60 leading-relaxed">
            <p>{t.settings.plans.periodAtCheckout}</p>
            <p>{t.settings.plans.paymentNote}</p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-wrap gap-x-6 gap-y-4 normal-case">
      {/* Value first: what the plan adds over the free route. */}
      <div className="flex-1 basis-[220px] min-w-0 space-y-2">
        <p className="text-[11px] font-mono font-semibold text-text-muted">{t.settings.planBenefits.title}</p>
        <BenefitList items={t.settings.planBenefits[product]} muted={t.settings.planBenefits.keepOnCancel[product]} />
      </div>

      <div className="flex-1 basis-[250px] min-w-0">{box}</div>
    </div>
  )
}
