import { describe, it, expect } from 'vitest'
import { computeEntitlements, hasBillingSubscription, type SubscriptionRow } from '../../electron/entitlements'

function row(product: string, status: string): SubscriptionRow {
  return { product, status, renews_at: null }
}

describe('computeEntitlements', () => {
  it('grants nothing for no rows', () => {
    expect(computeEntitlements([])).toEqual({ cloud: false })
    expect(computeEntitlements(null)).toEqual({ cloud: false })
    expect(computeEntitlements(undefined)).toEqual({ cloud: false })
  })

  it('an active cloud row grants Cloud', () => {
    expect(computeEntitlements([row('cloud', 'active')])).toEqual({ cloud: true })
  })

  it('a historical bundle row keeps granting Cloud', () => {
    expect(computeEntitlements([row('bundle', 'active')])).toEqual({ cloud: true })
  })

  it('a row of the retired AI plan grants nothing', () => {
    expect(computeEntitlements([row('ai', 'active')])).toEqual({ cloud: false })
    expect(computeEntitlements([row('ai', 'active'), row('cloud', 'active')])).toEqual({ cloud: true })
  })

  it('non-active statuses grant nothing', () => {
    expect(computeEntitlements([row('cloud', 'past_due')])).toEqual({ cloud: false })
    expect(computeEntitlements([row('cloud', 'canceled')])).toEqual({ cloud: false })
    expect(computeEntitlements([row('bundle', 'expired')])).toEqual({ cloud: false })
  })

  it('an expired row does not mask an active one', () => {
    expect(computeEntitlements([row('cloud', 'expired'), row('cloud', 'active')])).toEqual({ cloud: true })
  })

  it('ignores unknown products and malformed rows', () => {
    expect(
      computeEntitlements([
        row('something-else', 'active'),
        null as unknown as SubscriptionRow,
        row('cloud', 'active'),
      ])
    ).toEqual({ cloud: true })
  })
})

describe('hasBillingSubscription — gates "Manage subscription"', () => {
  const billed = (status: string, provider: string | null | undefined): SubscriptionRow => ({
    product: 'cloud',
    status,
    renews_at: null,
    provider,
  })

  it('true for a Lemon Squeezy row in any status', () => {
    for (const status of ['active', 'past_due', 'canceled', 'expired']) {
      expect(hasBillingSubscription([billed(status, 'lemonsqueezy')]), status).toBe(true)
    }
  })

  it('false for comps (provider manual), unknown providers and no rows', () => {
    expect(hasBillingSubscription([billed('active', 'manual')])).toBe(false)
    expect(hasBillingSubscription([billed('active', null), billed('active', undefined)])).toBe(false)
    expect(hasBillingSubscription([])).toBe(false)
    expect(hasBillingSubscription(null)).toBe(false)
    expect(hasBillingSubscription([null as unknown as SubscriptionRow])).toBe(false)
  })

  it('a comp next to a Lemon Squeezy row still counts the latter', () => {
    expect(hasBillingSubscription([billed('active', 'manual'), billed('expired', 'lemonsqueezy')])).toBe(true)
  })
})
