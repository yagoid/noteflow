// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentDay, subscribeCurrentDay } from '../../src/components/useCurrentDay'
import { formatNoteDate } from '../../src/components/Sidebar/rowText'
import { en } from '../../src/i18n/en'

// Local times: the clock compares calendar days in the machine's zone.
const at = (y: number, m: number, d: number, h: number, min = 0) => new Date(y, m - 1, d, h, min).getTime()

describe('useCurrentDay clock', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('notifies subscribers once when midnight passes, not on every tick', () => {
    vi.setSystemTime(at(2026, 12, 10, 23, 58))
    const before = getCurrentDay()
    const listener = vi.fn()
    const unsubscribe = subscribeCurrentDay(listener)

    vi.advanceTimersByTime(60_000) // 23:59
    expect(listener).not.toHaveBeenCalled()
    expect(getCurrentDay()).toBe(before)

    vi.advanceTimersByTime(60_000) // 00:00 next day
    expect(listener).toHaveBeenCalledTimes(1)
    expect(new Date(getCurrentDay()).getDate()).toBe(11)

    vi.advanceTimersByTime(5 * 60_000)
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it('re-checks on focus (a window back from sleep or hidden through midnight)', () => {
    vi.setSystemTime(at(2026, 12, 11, 22, 0))
    const listener = vi.fn()
    const unsubscribe = subscribeCurrentDay(listener)
    getCurrentDay()

    vi.setSystemTime(at(2026, 12, 12, 8, 0)) // the clock jumped without the interval firing
    window.dispatchEvent(new Event('focus'))
    expect(listener).toHaveBeenCalledTimes(1)
    expect(new Date(getCurrentDay()).getDate()).toBe(12)
    unsubscribe()
  })

  it('catches up when read with nobody subscribed', () => {
    vi.setSystemTime(at(2026, 12, 13, 12, 0))
    expect(new Date(getCurrentDay()).getDate()).toBe(13)
  })
})

describe('formatNoteDate', () => {
  it('labels against the given day, not the moment it is called', () => {
    const edited = new Date(at(2026, 12, 10, 21, 30)).toISOString()
    expect(formatNoteDate(edited, en, at(2026, 12, 10, 23, 0))).toBe('21:30')
    expect(formatNoteDate(edited, en, at(2026, 12, 11, 0, 1))).toBe(en.sidebar.yesterday)
  })
})
