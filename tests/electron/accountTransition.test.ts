import { describe, it, expect } from 'vitest'
import {
  planAccountTransition,
  parseAccountRestore,
  clearRestoreSurface,
  stepEntitlementBaseline,
  planEntitlementSurfaces,
  NO_ENTITLEMENT_BASELINE,
  type EntitlementBaseline,
  type AccountLocalState,
  type AccountObservation,
  type AccountRestoreRecord,
} from '../../electron/accountTransition'

const SIGNED_OUT = { signedIn: false, identity: null }
const SIGNED_IN = { signedIn: true, identity: 'user@example.com' }
const NO_OP = { disableCloud: false, resetKeys: false, enableCloud: false }

function observation(patch: Partial<AccountObservation> = {}): AccountObservation {
  return {
    signedIn: true,
    identity: 'user@example.com',
    entitlements: { cloud: true },
    entitlementsKnown: true,
    ...patch,
  }
}

function local(patch: Partial<AccountLocalState> = {}): AccountLocalState {
  return {
    cloudEnabled: false,
    restore: null,
    ...patch,
  }
}

function record(patch: Partial<AccountRestoreRecord> = {}): AccountRestoreRecord {
  return { identity: 'user@example.com', cloudEnabled: true, ...patch }
}

describe('planAccountTransition — sign-out', () => {
  it('tears Cloud down and remembers it was on', () => {
    const plan = planAccountTransition(
      SIGNED_IN,
      observation({ signedIn: false, identity: null, entitlements: { cloud: false }, entitlementsKnown: false }),
      local({ cloudEnabled: true })
    )
    expect(plan).toEqual({
      disableCloud: true,
      resetKeys: true,
      enableCloud: false,
      restore: { identity: 'user@example.com', cloudEnabled: true },
    })
  })

  it('always drops the DEK, even with nothing enabled', () => {
    const plan = planAccountTransition(
      SIGNED_IN,
      observation({ signedIn: false, identity: null, entitlementsKnown: false }),
      local()
    )
    expect(plan.resetKeys).toBe(true)
    expect(plan.disableCloud).toBe(false)
    expect(plan.restore).toEqual({ identity: 'user@example.com', cloudEnabled: false })
  })

  it('with no known identity clears the record instead of writing an unmatchable one', () => {
    const plan = planAccountTransition(
      { signedIn: true, identity: null },
      observation({ signedIn: false, identity: null, entitlementsKnown: false }),
      local({ cloudEnabled: true })
    )
    expect(plan.restore).toBeNull()
    expect(plan.resetKeys).toBe(true)
    expect(plan.disableCloud).toBe(true)
  })
})

describe('planAccountTransition — sign-in activates what is paid', () => {
  it('first sign-in with Cloud switches Cloud on', () => {
    const plan = planAccountTransition(SIGNED_OUT, observation(), local())
    expect(plan).toEqual({ ...NO_OP, enableCloud: true, restore: null })
  })

  it('first sign-in with no subscription switches nothing on', () => {
    const plan = planAccountTransition(SIGNED_OUT, observation({ entitlements: { cloud: false } }), local())
    expect(plan).toEqual({ ...NO_OP, restore: null })
  })

  it('does not re-enable what is already on (idempotent)', () => {
    const plan = planAccountTransition(SIGNED_OUT, observation(), local({ cloudEnabled: true }))
    expect(plan.enableCloud).toBe(false)
  })

  it('supersedes a same-account record that had Cloud off', () => {
    const plan = planAccountTransition(SIGNED_OUT, observation(), local({ restore: record({ cloudEnabled: false }) }))
    expect(plan.enableCloud).toBe(true)
    expect(plan.restore).toBeNull()
  })

  it('another account signing in ignores the old record and gets what IT pays for', () => {
    const plan = planAccountTransition(
      SIGNED_OUT,
      observation({ identity: 'other@example.com', entitlements: { cloud: true } }),
      local({ restore: record({ cloudEnabled: false }) })
    )
    expect(plan.enableCloud).toBe(true)
    expect(plan.restore).toBeNull()
  })

  it('entitlements still unknown at sign-in: persists a pending record, then activates when they land', () => {
    const atSignIn = planAccountTransition(
      SIGNED_OUT,
      observation({ entitlements: { cloud: false }, entitlementsKnown: false }),
      local({ restore: record({ identity: 'old@example.com', cloudEnabled: false }) })
    )
    expect(atSignIn).toEqual({ ...NO_OP, restore: { identity: 'user@example.com', cloudEnabled: true } })
    // Next status change: still unknown → keep waiting, record untouched.
    const waiting = planAccountTransition(
      SIGNED_IN,
      observation({ entitlements: { cloud: false }, entitlementsKnown: false }),
      local({ restore: atSignIn.restore as AccountRestoreRecord })
    )
    expect(waiting.restore).toBeUndefined()
    expect(waiting.enableCloud).toBe(false)
    // The entitlements land: Cloud on, record consumed.
    const landed = planAccountTransition(SIGNED_IN, observation(), local({ restore: atSignIn.restore as AccountRestoreRecord }))
    expect(landed.enableCloud).toBe(true)
    expect(landed.restore).toBeNull()
  })

  it('a sign-in without a known identity does nothing and drops any stale record', () => {
    expect(planAccountTransition(SIGNED_OUT, observation({ identity: null }), local({ restore: record() }))).toEqual({
      ...NO_OP,
      restore: null,
    })
    const plan = planAccountTransition(SIGNED_OUT, observation({ identity: null }), local())
    expect(plan.enableCloud).toBe(false)
    expect(plan.restore).toBeUndefined()
  })

  it('a session restored at boot (previous already signed in) is NOT a sign-in: nothing is switched on', () => {
    const plan = planAccountTransition(SIGNED_IN, observation(), local())
    expect(plan).toEqual(NO_OP)
    expect(plan.restore).toBeUndefined()
  })
})

describe('planAccountTransition — pending record on a stable session', () => {
  it('switches Cloud on when the identity matches and the entitlement is alive', () => {
    const plan = planAccountTransition(SIGNED_IN, observation(), local({ restore: record() }))
    expect(plan).toEqual({ ...NO_OP, enableCloud: true, restore: null })
  })

  it('is case-insensitive on the email', () => {
    const plan = planAccountTransition(
      { signedIn: true, identity: 'User@Example.com' },
      observation({ identity: 'User@Example.com' }),
      local({ restore: record() })
    )
    expect(plan.enableCloud).toBe(true)
  })

  it('switches on nothing when the subscription lapsed, but still consumes the record', () => {
    const plan = planAccountTransition(SIGNED_IN, observation({ entitlements: { cloud: false } }), local({ restore: record() }))
    expect(plan.enableCloud).toBe(false)
    expect(plan.restore).toBeNull()
  })

  it('waits for the entitlements to land instead of dropping the record', () => {
    const plan = planAccountTransition(
      SIGNED_IN,
      observation({ entitlements: { cloud: false }, entitlementsKnown: false }),
      local({ restore: record() })
    )
    expect(plan).toEqual(NO_OP)
    expect(plan.restore).toBeUndefined() // record untouched — re-evaluated on the next status change
  })

  it('a record of a different account is dropped, nothing is applied', () => {
    const plan = planAccountTransition(SIGNED_IN, observation(), local({ restore: record({ identity: 'other@example.com' }) }))
    expect(plan.enableCloud).toBe(false)
    expect(plan.restore).toBeNull()
  })

  it('does not re-enable what is already on (idempotent)', () => {
    const plan = planAccountTransition(SIGNED_IN, observation(), local({ cloudEnabled: true, restore: record() }))
    expect(plan.enableCloud).toBe(false)
    expect(plan.restore).toBeNull()
  })

  it('drops a record that asks for nothing', () => {
    const plan = planAccountTransition(
      SIGNED_IN,
      observation({ entitlementsKnown: false }),
      local({ restore: record({ cloudEnabled: false }) })
    )
    expect(plan.restore).toBeNull()
    expect(plan.enableCloud).toBe(false)
  })
})

describe('planAccountTransition — irrelevant status changes', () => {
  it('an entitlements refresh with no pending record does nothing', () => {
    const plan = planAccountTransition(SIGNED_IN, observation(), local({ cloudEnabled: true }))
    expect(plan).toEqual(NO_OP)
    expect(plan.restore).toBeUndefined()
  })

  it('losing the entitlement while signed in is not this plan’s job (see planEntitlementSurfaces)', () => {
    const plan = planAccountTransition(SIGNED_IN, observation({ entitlements: { cloud: false } }), local({ cloudEnabled: true }))
    expect(plan.disableCloud).toBe(false)
    expect(plan.resetKeys).toBe(false)
  })

  it('a status change while signed out keeps the pending record waiting', () => {
    const plan = planAccountTransition(
      SIGNED_OUT,
      observation({ signedIn: false, identity: null, entitlementsKnown: false }),
      local({ restore: record() })
    )
    expect(plan).toEqual(NO_OP)
    expect(plan.restore).toBeUndefined()
  })
})

describe('clearRestoreSurface — an explicit user action overrules the pending record', () => {
  it('drops a pending Cloud activation', () => {
    expect(clearRestoreSurface(record(), true)).toBeNull()
  })

  it('does nothing while signed out, or with no record / nothing pending', () => {
    expect(clearRestoreSurface(record(), false)).toBeUndefined()
    expect(clearRestoreSurface(null, true)).toBeUndefined()
    expect(clearRestoreSurface(record({ cloudEnabled: false }), true)).toBeUndefined()
  })

  it('a later entitlements refresh cannot re-enable what the user just turned off', () => {
    // Signed in offline (entitlements unknown) → pending record persisted…
    const pending = planAccountTransition(
      SIGNED_OUT,
      observation({ entitlementsKnown: false, entitlements: { cloud: false } }),
      local()
    ).restore as AccountRestoreRecord
    expect(pending).toEqual(record())
    // …user explicitly disables Cloud (IPC cloud:disable) …
    expect(clearRestoreSurface(pending, true)).toBeNull()
    // …and with no record left, the entitlements landing switch nothing on.
    const plan = planAccountTransition(SIGNED_IN, observation(), local())
    expect(plan.enableCloud).toBe(false)
  })
})

describe('parseAccountRestore', () => {
  it('accepts a well-formed record', () => {
    expect(parseAccountRestore({ identity: 'a@b.c', cloudEnabled: true })).toEqual({ identity: 'a@b.c', cloudEnabled: true })
  })

  it('ignores the aiManaged half of a record written while NoteFlow AI existed', () => {
    expect(parseAccountRestore({ identity: 'a@b.c', cloudEnabled: false, aiManaged: true })).toEqual({
      identity: 'a@b.c',
      cloudEnabled: false,
    })
  })

  it('coerces a missing/garbage flag to false', () => {
    expect(parseAccountRestore({ identity: 'a@b.c', cloudEnabled: 'yes' })).toEqual({ identity: 'a@b.c', cloudEnabled: false })
  })

  it('rejects anything without an identity', () => {
    expect(parseAccountRestore(null)).toBeNull()
    expect(parseAccountRestore(undefined)).toBeNull()
    expect(parseAccountRestore('nope')).toBeNull()
    expect(parseAccountRestore({ cloudEnabled: true })).toBeNull()
    expect(parseAccountRestore({ identity: '' })).toBeNull()
  })
})

describe('stepEntitlementBaseline — auto-activation on subscribe', () => {
  const ME = 'user@example.com'
  interface Obs { identity: string | null; cloud?: boolean; fresh: boolean }
  /** Feeds a sequence of observations and returns the activateCloud flag of each step. */
  function run(observations: Obs[], start: EntitlementBaseline = NO_ENTITLEMENT_BASELINE): boolean[] {
    let state = start
    return observations.map((obs) => {
      const step = stepEntitlementBaseline(state, {
        identity: obs.identity,
        entitlements: { cloud: obs.cloud ?? false },
        fresh: obs.fresh,
      })
      state = step.next
      return step.activateCloud
    })
  }

  it('fires on a fresh false → true for the same identity', () => {
    expect(run([
      { identity: ME, cloud: false, fresh: true },
      { identity: ME, cloud: true, fresh: true },
    ])).toEqual([false, true])
  })

  it('never fires on the first observation of an identity (boot of a subscribed user)', () => {
    expect(run([{ identity: ME, cloud: true, fresh: true }])).toEqual([false])
  })

  it('unknown → true is NOT a transition', () => {
    expect(run([
      { identity: ME, fresh: false }, // placeholder: never fetched
      { identity: ME, cloud: true, fresh: true },
    ])).toEqual([false, false])
  })

  it('a cached false (not fetched this run) is not a baseline either', () => {
    expect(run([
      { identity: ME, fresh: false }, // restored from settings.json
      { identity: ME, cloud: true, fresh: true }, // subscribed while the app was closed
    ])).toEqual([false, false])
  })

  it('an unknown observation in between does not erase a known false', () => {
    expect(run([
      { identity: ME, cloud: false, fresh: true },
      { identity: ME, cloud: false, fresh: false },
      { identity: ME, cloud: true, fresh: true },
    ])).toEqual([false, false, true])
  })

  it('fires only once', () => {
    expect(run([
      { identity: ME, cloud: false, fresh: true },
      { identity: ME, cloud: true, fresh: true },
      { identity: ME, cloud: true, fresh: true },
    ])).toEqual([false, true, false])
  })

  it('an identity change re-establishes the baseline instead of firing', () => {
    expect(run([
      { identity: 'a@example.com', fresh: true },
      { identity: null, fresh: false },
      { identity: 'b@example.com', cloud: true, fresh: true },
    ])).toEqual([false, false, false])
  })

  it('signing out and back in as the same user does not carry the old false over', () => {
    expect(run([
      { identity: ME, fresh: true },
      { identity: null, fresh: false },
      { identity: ME, cloud: true, fresh: true },
    ])).toEqual([false, false, false])
  })

  it('losing the entitlement activates nothing (and a later re-subscribe fires again)', () => {
    expect(run([
      { identity: ME, cloud: true, fresh: true },
      { identity: ME, cloud: false, fresh: true }, // lapsed
      { identity: ME, cloud: true, fresh: true }, // re-subscribed
    ])).toEqual([false, false, true])
  })
})

describe('planEntitlementSurfaces — on with a subscribe, off with a confirmed lapse', () => {
  const ME = 'user@example.com'
  interface Obs { identity: string | null; cloud?: boolean; fresh: boolean }
  type Plan = Omit<ReturnType<typeof planEntitlementSurfaces>, 'next'>
  /**
   * Feeds a sequence of observations, applying each plan to the local state the
   * way main.ts does, and returns the plans (without the baseline).
   */
  function run(observations: Obs[], cloudEnabled = false, baseline: EntitlementBaseline = NO_ENTITLEMENT_BASELINE): Plan[] {
    let state = baseline
    let enabled = cloudEnabled
    return observations.map((obs) => {
      const { next, ...plan } = planEntitlementSurfaces(
        state,
        { identity: obs.identity, entitlements: { cloud: obs.cloud ?? false }, fresh: obs.fresh },
        { cloudEnabled: enabled }
      )
      state = next
      if (plan.enableCloud) enabled = true
      if (plan.disableCloud) enabled = false
      return plan
    })
  }
  const NOTHING: Plan = { enableCloud: false, disableCloud: false }
  const OFF: Plan = { enableCloud: false, disableCloud: true }
  const ON: Plan = { enableCloud: true, disableCloud: false }

  it('a fresh "no entitlement" while Cloud is on switches it off (Refresh after a lapse)', () => {
    expect(run([
      { identity: ME, cloud: true, fresh: true },
      { identity: ME, cloud: false, fresh: true },
    ], true)).toEqual([NOTHING, OFF])
  })

  it('lapsed while the app was closed: the first fresh fetch after boot switches off', () => {
    expect(run([
      { identity: ME, cloud: true, fresh: false }, // restored from the on-disk cache
      { identity: ME, cloud: false, fresh: true },
    ], true)).toEqual([NOTHING, OFF])
  })

  it('also when that first fresh fetch is the very first observation of the identity', () => {
    expect(run([{ identity: ME, cloud: false, fresh: true }], true)).toEqual([OFF])
  })

  it('unknown or cached entitlements never switch anything off', () => {
    expect(run([
      { identity: ME, fresh: false }, // placeholder: never fetched
      { identity: ME, cloud: false, fresh: false }, // cached false
    ], true)).toEqual([NOTHING, NOTHING])
  })

  it('already off: nothing to do (idempotent on every later status change)', () => {
    expect(run([
      { identity: ME, cloud: false, fresh: true },
      { identity: ME, cloud: false, fresh: true },
    ])).toEqual([NOTHING, NOTHING])
    expect(run([
      { identity: ME, cloud: false, fresh: true },
      { identity: ME, cloud: false, fresh: true },
    ], true)).toEqual([OFF, NOTHING])
  })

  it('signed out: nothing (the sign-out teardown belongs to planAccountTransition)', () => {
    expect(run([{ identity: null, fresh: false }], true)).toEqual([NOTHING])
  })

  it('a false → true for the same identity still switches on; lapse → re-subscribe round-trips', () => {
    expect(run([
      { identity: ME, cloud: true, fresh: true },
      { identity: ME, cloud: false, fresh: true }, // lapsed → off
      { identity: ME, cloud: true, fresh: true }, // re-subscribed → on
    ], true)).toEqual([NOTHING, OFF, ON])
  })

  it('a subscribed user booting with Cloud deliberately off is not switched on', () => {
    expect(run([{ identity: ME, cloud: true, fresh: true }])).toEqual([NOTHING])
  })

  it('an identity change re-arms the baseline: B already subscribed is not "activated", B without plan is switched off', () => {
    // A (no plan) → sign-out → B with Cloud: the baseline is B's own, no activation.
    expect(run([
      { identity: 'a@example.com', fresh: true },
      { identity: null, fresh: false },
      { identity: 'b@example.com', cloud: true, fresh: true },
    ])).toEqual([NOTHING, NOTHING, NOTHING])
    // A (Cloud on) → B without a plan whose first fresh answer says so: off.
    expect(run([
      { identity: 'a@example.com', cloud: true, fresh: true },
      { identity: 'b@example.com', cloud: false, fresh: true },
    ], true)).toEqual([NOTHING, OFF])
  })
})
