import { useSyncExternalStore } from 'react'

/**
 * Shared "what day is it" clock for the labels that depend on the calendar day ("HH:mm" today,
 * "Yesterday", the content view's date blocks). Memoized rows don't re-render on their own when
 * the date changes, so they read the day from here: the value is a timestamp that only changes
 * when the local calendar day does (at most a minute late), and every subscriber re-renders then.
 *
 * One interval for the whole window, alive while someone subscribes. Focus and visibilitychange
 * also re-check, so a window that slept or sat hidden through midnight is right as soon as it's
 * back (a hidden page's timers are throttled; after a suspend they fire late).
 */
const CHECK_MS = 60_000

let current = Date.now()
const listeners = new Set<() => void>()
let timer: number | null = null

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()

function check() {
  const now = Date.now()
  if (sameDay(now, current)) return
  current = now
  listeners.forEach((listener) => listener())
}

export function subscribeCurrentDay(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) {
    timer = window.setInterval(check, CHECK_MS)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    if (timer !== null) window.clearInterval(timer)
    timer = null
    window.removeEventListener('focus', check)
    document.removeEventListener('visibilitychange', check)
  }
}

/** A timestamp within the current local day; stable until the day changes. */
export function getCurrentDay(): number {
  // Nobody listening means no interval ran: catch up here (there is no one to notify).
  if (listeners.size === 0 && !sameDay(Date.now(), current)) current = Date.now()
  return current
}

/** `getCurrentDay()`, re-rendering the caller when the local calendar day changes. */
export function useCurrentDay(): number {
  return useSyncExternalStore(subscribeCurrentDay, getCurrentDay)
}
