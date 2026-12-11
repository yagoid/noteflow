// Text helpers shared by the sidebar note rows (Sidebar.tsx) and the collapsed-group
// peek (GroupPeek.tsx), so both show dates and search highlights the same way.
import { isSameDay, subDays } from 'date-fns'
import { escapeRegExp } from '../../lib/searchUtils'
import { formatDate, formatDateStyle } from '../../i18n/formatDate'
import { tf } from '../../i18n/format'
import type { Messages } from '../../i18n'

/**
 * Relative note date: time today, "Yesterday", else month + day. `today` is any time of the
 * current day; components pass `useCurrentDay()` so the label changes at midnight.
 */
export function formatNoteDate(iso: string, t: Messages, today: number): string {
  const d = new Date(iso)
  if (isSameDay(d, today)) return formatDate(d, 'HH:mm')
  if (isSameDay(d, subDays(today, 1))) return t.sidebar.yesterday
  return formatDateStyle(d, 'dayMonth')
}

/** Tooltip for a note that auto-deletes: "expires in …". */
export function formatExpiry(iso: string, t: Messages): string {
  const diffMs = new Date(iso).getTime() - Date.now()
  if (diffMs <= 0) return t.sidebar.expiringSoon
  const diffH = Math.floor(diffMs / (1000 * 60 * 60))
  if (diffH < 1) return tf(t.sidebar.expiresInMinutes, { m: Math.ceil(diffMs / (1000 * 60)) })
  if (diffH < 24) return tf(t.sidebar.expiresInHours, { h: diffH })
  return tf(t.sidebar.expiresInDays, { d: Math.floor(diffH / 24) })
}

/** `text` with every case-insensitive occurrence of `query` wrapped in a <mark>. */
export function renderHighlightedText(text: string, query: string) {
  const trimmed = query.trim()
  if (!trimmed) return text
  const matcher = new RegExp(`(${escapeRegExp(trimmed)})`, 'ig')
  const parts = text.split(matcher)
  if (parts.length <= 1) return text

  return parts.map((part, index) => (
    index % 2 === 1
      ? (
        <mark key={`${part}-${index}`} className="bg-text/15 text-text rounded px-[1px]">
          {part}
        </mark>
      )
      : <span key={`${part}-${index}`}>{part}</span>
  ))
}
