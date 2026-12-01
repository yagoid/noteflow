import { isSubscription } from './presets'

/** An account change retires every turn bound to the previous session, including turns
 * still gathering context or waiting for the user's permission to run a NoteFlow tool. */
export class SubscriptionSessions {
  private sessions = new Map<string, AbortController>()
  private revisions = new Map<string, number>()

  revision(preset: string) { return this.revisions.get(preset) ?? 0 }

  signal(preset: string, cancel?: AbortSignal): AbortSignal | undefined {
    if (!isSubscription(preset)) return cancel
    let session = this.sessions.get(preset)
    if (!session) {
      session = new AbortController()
      this.sessions.set(preset, session)
    }
    return cancel ? AbortSignal.any([cancel, session.signal]) : session.signal
  }

  beginChange(preset: string): boolean {
    const signal = this.signal(preset)
    if (!signal || signal.aborted) return false
    this.sessions.get(preset)!.abort()
    return true
  }

  endChange(preset: string): void {
    this.sessions.delete(preset)
    this.revisions.set(preset, this.revision(preset) + 1)
  }
}

export const subscriptionSessions = new SubscriptionSessions()
