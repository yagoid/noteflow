import type { CSSProperties } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { useAiChatStore } from '../../stores/aiChatStore'
import { useT } from '../../i18n/useT'
import { AI_CHAT_ANCHOR_ATTR, aiChatAnchorRef } from './aiChatAnchor'
import './aiChatTab.css'

/** The tab's four-pointed star (curved points). Outlined at rest, filled while the panel is open. */
function AiChatStar({ filled = false }: { filled?: boolean }) {
  return (
    <svg
      width={10}
      height={10}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={2}
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 3C12.6 8.4 15.6 11.4 21 12C15.6 12.6 12.6 15.6 12 21C11.4 15.6 8.4 12.6 3 12C8.4 11.4 11.4 8.4 12 3Z" />
    </svg>
  )
}

/**
 * Chat tab on the right edge of the note header (rightmost pane only), level with the title row:
 * a thin tab flush with the edge the chat panel slides out of. Opens/folds the floating chat
 * sidebar — the only way to fold it — or, while the chat lives in its own window, brings that
 * window to the front. Looks in aiChatTab.css.
 *
 * The outer element is the sidebar's position anchor (`aiChatAnchor`): `className` stretches it over
 * its header's full height (see NoteEditor; over a Markdown note, the title band's), so the sidebar
 * hangs right below the header. The tab
 * sits at its top, centered on the title row.
 */
export function AiChatButton({ className = '', style }: { className?: string; style?: CSSProperties }) {
  const t = useT()
  const open = useAiChatStore((s) => s.sidebarOpen)
  const detached = useAiChatStore((s) => s.detached)
  const replying = useAiChatStore((s) => s.streaming && !s.sidebarOpen && !s.detached)
  const shownOpen = open && !detached
  const label = detached
    ? t.aiPanel.sidebar.showWindow
    : open ? t.aiPanel.sidebar.close : replying ? t.aiPanel.sidebar.openReplying : t.aiPanel.sidebar.open
  const variant = detached ? ' ai-chat-tab--detached' : shownOpen ? ' ai-chat-tab--open' : replying ? ' ai-chat-tab--replying' : ''
  return (
    <div
      ref={aiChatAnchorRef}
      {...{ [AI_CHAT_ANCHOR_ATTR]: '' }}
      className={`ai-chat-anchor ${className}`}
      style={style}
    >
      <button
        onClick={() => {
          if (detached) window.noteflow.aiChatWindowFocus()
          else useAiChatStore.getState().setSidebarOpen(!open)
        }}
        title={label}
        aria-label={label}
        aria-pressed={open || detached}
        className={`ai-chat-tab${variant}`}
      >
        {replying && <span className="ai-chat-tab-pulse" aria-hidden />}
        {detached ? <ArrowUpRight size={11} strokeWidth={2} aria-hidden /> : <AiChatStar filled={shownOpen} />}
      </button>
    </div>
  )
}
