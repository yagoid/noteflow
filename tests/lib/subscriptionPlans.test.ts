import { describe, it, expect } from 'vitest'
import {
  SUBSCRIPTION_PRICES,
  activePlan,
  formatPrice,
  hasKnownEntitlement,
  isPlanOffered,
  isPlanUnknown,
  productOffer,
  yearlySavingsPercent,
  type PlanAccountView,
} from '../../src/lib/subscriptionPlans'

function account(patch: Partial<PlanAccountView> = {}): PlanAccountView {
  return { signedIn: true, entitlements: { cloud: false }, entitlementsKnown: true, ...patch }
}

describe('products on sale', () => {
  it('NoteFlow Cloud is the only paid product (the AI and Bundle plans were retired)', () => {
    expect(Object.keys(SUBSCRIPTION_PRICES)).toEqual(['cloud'])
  })
})

describe('isPlanUnknown', () => {
  it('is true only for a signed-in session whose plan was never fetched', () => {
    expect(isPlanUnknown(account({ entitlementsKnown: false }))).toBe(true)
    expect(isPlanUnknown(account())).toBe(false)
    expect(isPlanUnknown(account({ signedIn: false, entitlementsKnown: false }))).toBe(false)
  })
})

describe('isPlanOffered — never offer a plan on an unknown', () => {
  it('signed out: offered (it routes to sign-in)', () => {
    expect(isPlanOffered(account({ signedIn: false, entitlementsKnown: false }), 'cloud')).toBe(true)
  })

  it('signed in + unknown: not offered (double-billing risk)', () => {
    expect(isPlanOffered(account({ entitlementsKnown: false }), 'cloud')).toBe(false)
  })

  it('signed in + known: only when it is missing', () => {
    expect(isPlanOffered(account(), 'cloud')).toBe(true)
    expect(isPlanOffered(account({ entitlements: { cloud: true } }), 'cloud')).toBe(false)
  })
})

describe('productOffer — one answer for every paid surface', () => {
  it('unknown plan → unknown (no offer at all)', () => {
    expect(productOffer(account({ entitlementsKnown: false }), 'cloud')).toBe('unknown')
  })

  it('owned → owned', () => {
    expect(productOffer(account({ entitlements: { cloud: true } }), 'cloud')).toBe('owned')
  })

  it('signed out or known not to own it → checkout', () => {
    expect(productOffer(account({ signedIn: false, entitlementsKnown: false }), 'cloud')).toBe('checkout')
    expect(productOffer(account(), 'cloud')).toBe('checkout')
  })
})

describe('price helpers', () => {
  // Intl inserts a no-break space between the amount and the € sign in Spanish.
  const normalize = (s: string) => s.replace(/\s/g, ' ')

  it('formats EUR per UI language', () => {
    expect(formatPrice(3.99, 'en')).toBe('€3.99')
    expect(normalize(formatPrice(3.99, 'es'))).toBe('3,99 €')
    expect(normalize(formatPrice(4, 'es'))).toBe('4,00 €')
  })

  it('computes the yearly saving, floored', () => {
    expect(yearlySavingsPercent('cloud')).toBe(16)
  })
})

describe('hasKnownEntitlement', () => {
  it('needs a session and KNOWN entitlements', () => {
    expect(hasKnownEntitlement(account({ entitlements: { cloud: true } }), 'cloud')).toBe(true)
    expect(hasKnownEntitlement(account({ entitlements: { cloud: true }, entitlementsKnown: false }), 'cloud')).toBe(false)
    expect(hasKnownEntitlement(account({ entitlements: { cloud: true }, signedIn: false }), 'cloud')).toBe(false)
    expect(hasKnownEntitlement(account(), 'cloud')).toBe(false)
  })
})

describe('activePlan', () => {
  it('names Cloud when entitled, nothing otherwise', () => {
    expect(activePlan(account({ entitlements: { cloud: true } }))).toBe('cloud')
    expect(activePlan(account())).toBeNull()
  })

  it('unknown or signed out is not a plan', () => {
    expect(activePlan(account({ entitlements: { cloud: true }, entitlementsKnown: false }))).toBeNull()
    expect(activePlan(account({ entitlements: { cloud: true }, signedIn: false }))).toBeNull()
  })
})
