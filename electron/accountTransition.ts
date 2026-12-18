// Pure decision logic for what the app does with the PAID subsystem (NoteFlow
// Cloud, the only paid product) when the account session appears or disappears.
// Lives in electron/ (not src/lib/) for the same reason as entitlements.ts:
// tsconfig.electron.json (rootDir: 'electron') cannot import renderer code, and
// only the main process owns this state. Covered by
// tests/electron/accountTransition.test.ts; main.ts applies the returned plan.
//
// Principle: signed out, the app falls back to its free/local state — the paid
// bits are an OFFER, never a broken possession — but NOTHING is destroyed:
// neither notes nor configuration. So on sign-out we turn Cloud sync OFF (which
// releases the mutual exclusion and lets GitHub Sync resume), we DROP the DEK
// (this machine must no longer be able to decrypt the user's notes, and a second
// account signing in here must never inherit the first one's key). What was on is
// remembered — WITHOUT any secret — in a small `accountRestore` record.
//
// Signing IN (the real signed-out → signed-in edge in this process) switches
// Cloud on when the account has the 'cloud' entitlement (a historical 'bundle'
// row grants it too — entitlements.ts). That covers a first sign-in and a new
// device, and supersedes any record a previous session left behind (same account
// or another). A session restored from disk at boot is NOT a sign-in, so a user
// who turned Cloud off is not overruled on every launch.
//
// While signed in, buying the plan is the other activation point: a REAL
// false→true flip of the entitlement for the same identity (stepEntitlementBaseline)
// switches Cloud on. The opposite is symmetrical but stricter: once the app
// CONFIRMS that the entitlement is gone (a fresh server answer, never the
// unknown placeholder nor the on-disk cache), Cloud is switched off exactly as on
// sign-out — journal kept, GitHub Sync resumes (planEntitlementSurfaces).

import { Entitlements } from './entitlements'

/**
 * Pending activation of Cloud, persisted in settings.json → `accountRestore`.
 * Written on sign-out (whether that session had Cloud on) and on sign-in while
 * the entitlements are still unknown ("switch it on if it turns out to be
 * paid"). NEVER carries tokens or secrets: an email (the identity it applies
 * to) and a boolean. Records written while NoteFlow AI existed also carry
 * `aiManaged`, which is ignored.
 */
export interface AccountRestoreRecord {
  identity: string
  cloudEnabled: boolean
}

/** The pieces of the public account status this decision depends on. */
export interface AccountObservation {
  signedIn: boolean
  /** Email of the session (null while signed out). */
  identity: string | null
  entitlements: Entitlements
  /**
   * True once entitlements have been fetched from the server for this session
   * (or restored from account.ts's on-disk cache for the same user — the public
   * AccountStatus.entitlementsKnown). Without a cache they arrive ASYNC
   * (initAccount defers the refresh 5 s and retries with backoff; verifyOtp
   * brings them inline), so a pending activation must not be evaluated against
   * the NO_ENTITLEMENTS placeholder — it waits (persisted as the record), and the
   * record is re-evaluated on every status change while the identity keeps
   * matching.
   */
  entitlementsKnown: boolean
}

/** Local (app-side) state the plan reads and may change. */
export interface AccountLocalState {
  cloudEnabled: boolean
  restore: AccountRestoreRecord | null
}

export interface AccountTransitionPlan {
  disableCloud: boolean
  /**
   * Wipe the whole key session: the DEK + its safeStorage cache AND the learned
   * state (remoteKeysKnown, the persisted keysMode) — see
   * cloudKeys.resetCloudKeysSession. All of it is scoped to the account that is
   * leaving; inheriting any of it poisons the next account on this machine.
   */
  resetKeys: boolean
  enableCloud: boolean
  /** undefined = leave the record as it is; null = delete it; a record = persist it. */
  restore?: AccountRestoreRecord | null
}

const NO_OP: AccountTransitionPlan = {
  disableCloud: false,
  resetKeys: false,
  enableCloud: false,
}

/** Emails are compared case-insensitively (GoTrue normalizes, we don't rely on it). */
function sameIdentity(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

/** Runtime-safe read of settings.accountRestore (hand-editable JSON on disk). */
export function parseAccountRestore(raw: unknown): AccountRestoreRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.identity !== 'string' || !o.identity) return null
  return {
    identity: o.identity,
    cloudEnabled: o.cloudEnabled === true,
  }
}

/**
 * A pending record is re-evaluated on every status change (entitlements arrive
 * async), which means it could otherwise sit there for boots on end and one day
 * overrule the user: if the entitlements fetch fails (verifyOtp's is
 * best-effort; until one succeeds they stay unknown), a user who signs
 * in and DELIBERATELY leaves Cloud off would see it flipped back on behind
 * their back by a later refreshEntitlements.
 *
 * So an explicit user action on Cloud (enable/disable), while signed in, WINS:
 * it drops the pending activation. Signed out, the record is untouched — it
 * exists exactly to describe the state of the session that left.
 *
 * Returns undefined when nothing changes, or null to delete the record.
 */
export function clearRestoreSurface(
  record: AccountRestoreRecord | null,
  signedIn: boolean
): null | undefined {
  if (!record || !signedIn || !record.cloudEnabled) return undefined
  return null
}

/**
 * Decides what to do given the PREVIOUS observation of the account, the CURRENT
 * one and the local state. Idempotent by construction: it only acts on the real
 * signed-in→signed-out edge, on the real signed-out→signed-in edge, or while a
 * pending record matches the signed-in identity — every other status change
 * (an entitlements refresh on a stable session, say) is a no-op, so it can
 * safely run on every `account:status-changed`.
 *
 * On sign-in the effective record is "Cloud requested" for the new identity (it
 * replaces any older record); from there the usual rules apply: wait for the
 * entitlements, then switch Cloud on if its entitlement is alive and it is not
 * already on, and consume the record.
 */
export function planAccountTransition(
  previous: { signedIn: boolean; identity: string | null },
  current: AccountObservation,
  local: AccountLocalState
): AccountTransitionPlan {
  // ── Sign-out (explicit, or a revoked refresh token clearing the session) ────
  if (previous.signedIn && !current.signedIn) {
    return {
      disableCloud: local.cloudEnabled,
      // Always: "signed out" must mean "this machine can no longer decrypt my
      // notes" — and it stops a different account from inheriting the key state.
      resetKeys: true,
      enableCloud: false,
      // With no known identity there is nothing to match on the way back in —
      // drop any stale record instead of writing an unmatchable one.
      restore: previous.identity
        ? { identity: previous.identity, cloudEnabled: local.cloudEnabled }
        : null,
    }
  }

  // ── Signed out (steady state) ───────────────────────────────────────────────
  // A pending record simply waits here for the next sign-in.
  if (!current.signedIn) return NO_OP

  // ── Sign-in (real edge in this process — never a session restored at boot) ─
  // Switch Cloud on if the account pays for it. This supersedes any older record:
  // the same account's sign-out snapshot (a fresh sign-in is the moment to turn
  // the paid features on, whatever was on before) or another account's (which
  // must never leak into this one).
  const signingIn = !previous.signedIn
  let record: AccountRestoreRecord | null
  if (signingIn) {
    // No identity to tie the pending activation to: nothing to do, and no
    // stale record left behind.
    if (!current.identity) return local.restore ? { ...NO_OP, restore: null } : NO_OP
    record = { identity: current.identity, cloudEnabled: true }
  } else {
    // ── Signed in (stable): consume a pending record, if any ──────────────────
    record = local.restore
    if (!record) return NO_OP

    // A different account: clean slate — a new user must not inherit what the
    // previous one had switched on.
    if (!sameIdentity(record.identity, current.identity)) return { ...NO_OP, restore: null }

    // Nothing left to switch on (decided by hand meanwhile, or the record asks
    // for nothing) — done.
    if (!record.cloudEnabled) return { ...NO_OP, restore: null }
  }

  // Entitlements not fetched yet: keep the record and wait for the next status
  // change — evaluating against the placeholder would silently drop it. On the
  // sign-in edge the record is new, so it has to be persisted now.
  if (!current.entitlementsKnown) return signingIn ? { ...NO_OP, restore: record } : NO_OP

  return {
    disableCloud: false,
    resetKeys: false,
    // Switched on only if its entitlement is alive (and it is not already on);
    // without it the feature is simply offered by the UI.
    enableCloud: record.cloudEnabled && current.entitlements.cloud && !local.cloudEnabled,
    restore: null, // consumed
  }
}

// ── Auto-activation on subscribe (while signed in) ───────────────────────────

/**
 * Per-identity memory of the 'cloud' entitlement for the auto-activation on
 * subscribe. A null value = no FRESH observation yet for this identity.
 */
export interface EntitlementBaseline {
  identity: string | null
  cloud: boolean | null
}

export const NO_ENTITLEMENT_BASELINE: EntitlementBaseline = { identity: null, cloud: null }

/**
 * Steps the baseline with a new observation and says whether to auto-activate
 * Cloud. Only a REAL false→true flip seen for the SAME identity triggers it (the
 * user subscribes while the app runs and hits Refresh):
 *  - an identity change (boot, sign-in, account switch, sign-out) only
 *    establishes a fresh baseline — a naive false→true on the first read would
 *    force-switch an already-subscribed user on every launch, even one who
 *    deliberately kept Cloud off. Activation on sign-in is
 *    planAccountTransition's job;
 *  - `fresh` must be false for anything not fetched in THIS run (unknown, or
 *    the on-disk cache): it never sets nor moves the baseline, so unknown→true
 *    and cached-false→true are NOT transitions.
 * It never asks to switch anything OFF — that is planEntitlementSurfaces' job,
 * which composes this step with the confirmed-loss rule.
 */
export function stepEntitlementBaseline(
  prev: EntitlementBaseline,
  obs: { identity: string | null; entitlements: Entitlements; fresh: boolean }
): { next: EntitlementBaseline; activateCloud: boolean } {
  if (obs.identity !== prev.identity) {
    const seeded = obs.identity !== null && obs.fresh
    return {
      next: { identity: obs.identity, cloud: seeded ? obs.entitlements.cloud : null },
      activateCloud: false,
    }
  }
  if (obs.identity === null || !obs.fresh) return { next: prev, activateCloud: false }
  return {
    next: { identity: obs.identity, cloud: obs.entitlements.cloud },
    activateCloud: prev.cloud === false && obs.entitlements.cloud,
  }
}

// ── Entitlement changes while signed in: switch on what is bought, off what lapsed ──

export interface EntitlementSurfacesPlan {
  next: EntitlementBaseline
  enableCloud: boolean
  disableCloud: boolean
}

/**
 * What an account status change means for Cloud WHILE SIGNED IN (sign-in /
 * sign-out edges are planAccountTransition's): steps the baseline
 * (stepEntitlementBaseline — a real false→true for the same identity switches
 * Cloud on) and applies the confirmed-loss rule:
 *
 *  - a FRESH observation (fetched from the server in this run) that says the
 *    'cloud' entitlement is missing while Cloud is on switches it OFF, like a
 *    sign-out does. It is a state check, not an edge, so it also covers a
 *    subscription that lapsed while the app was closed (boot with Cloud on,
 *    first fetch says false) — and is idempotent (already off → nothing).
 *  - unknown entitlements and the on-disk cache are NEVER enough to switch
 *    anything off: a failed fetch or a stale cache must not tear down a paid
 *    feature. (A failed fetch keeps the last known answer — account.ts never
 *    turns a failure into "no entitlements".)
 *
 * The two directions never collide: switching on needs the entitlement true,
 * switching off needs it false, in the same observation.
 */
export function planEntitlementSurfaces(
  prev: EntitlementBaseline,
  obs: { identity: string | null; entitlements: Entitlements; fresh: boolean },
  local: { cloudEnabled: boolean }
): EntitlementSurfacesPlan {
  const step = stepEntitlementBaseline(prev, obs)
  const confirmed = obs.identity !== null && obs.fresh
  return {
    next: step.next,
    enableCloud: step.activateCloud && !local.cloudEnabled,
    disableCloud: confirmed && !obs.entitlements.cloud && local.cloudEnabled,
  }
}
