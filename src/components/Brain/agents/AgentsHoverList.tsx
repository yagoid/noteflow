import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../../../i18n/useT'
import { OWN_KEYS_PROPS } from '../../../lib/keyScope'
import { agentViewListGroups } from '../../../lib/agentsView'
import { followTaskMenu, taskMenuPosition, type TaskMenuSide } from '../../Editor/taskBadge'
import { AgentsTaskGroups } from './AgentsTaskGroups'
import { stepAgentsListRows } from './agentsListKeys'
import { openInAgentsView } from './openInAgentsView'
import { useAgentProjects, useAgentReportsWatch } from './useAgentsViewData'
import '../../Editor/agentTasks.css'

// The list the title bar's agents button shows on hover (TitleBar.tsx), with
// the editor on screen: every handed-over task of every project grouped by
// state — the same list as the agents view's pill (AgentsTaskGroups), on the
// surface of the editor's list of the section's tasks (.agent-tasklist). A row
// opens the agents view on its project with the task's detail open
// (openInAgentsView). Mounted only while shown: it reads the projects and
// follows their reports (useAgentReportsWatch, passive: no forced maintenance;
// the store keeps them a minute after it closes, so hovering again reads
// nothing again) only then. Nothing to list: it
// says so (onEmpty) and shows nothing. It never takes the focus (a hover must
// not pull it out of the note); its rows take it on a press, the arrows then
// move between them.

export function AgentsHoverList({ anchorRef, onEnter, onLeave, onClose, onEmpty }: {
  /** The button it hangs from (right-aligned under it). */
  anchorRef: RefObject<HTMLElement | null>
  /** The pointer came into the list (the button's close timer stops). */
  onEnter: () => void
  /** The pointer left the list. */
  onLeave: () => void
  /** Escape, a press outside, the window resized or left: close now. */
  onClose: () => void
  /** Nothing to list. */
  onEmpty: () => void
}) {
  const s = useT().brain.agents
  const projects = useAgentProjects(true)
  useAgentReportsWatch(projects)
  const groups = agentViewListGroups(projects)
  const empty = groups.length === 0
  const popRef = useRef<HTMLDivElement>(null)

  useEffect(() => { if (empty) onEmpty() }, [empty, onEmpty])

  // Placed under the button, as the editor's list under its counts; closed by Escape, a press
  // outside it and its button, the window changing size or losing the focus.
  useLayoutEffect(() => {
    const el = popRef.current
    const anchor = anchorRef.current
    if (empty || !el || !anchor) return
    let side: TaskMenuSide | null = null
    const place = () => {
      const rect = anchor.getBoundingClientRect()
      const size = { width: el.offsetWidth, height: el.offsetHeight }
      const viewport = { width: window.innerWidth, height: window.innerHeight }
      const placed = taskMenuPosition(rect, size, viewport)
      const { top, left } = side ? followTaskMenu({ left: placed.left, side }, rect, size, viewport) : placed
      side ??= placed.side
      el.style.top = `${top}px`
      el.style.left = `${left}px`
    }
    place()
    const resized = new ResizeObserver(place)
    resized.observe(el)
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (el.contains(target) || anchor.contains(target)) return
      onClose()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('resize', onClose)
    window.addEventListener('blur', onClose)
    return () => {
      resized.disconnect()
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('blur', onClose)
    }
  }, [empty, anchorRef, onClose])

  if (empty) return null
  return createPortal(
    <div
      ref={popRef}
      className="agent-tasklist agents-hover"
      role="dialog"
      aria-label={s.listLabel}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onKeyDown={stepAgentsListRows}
      {...OWN_KEYS_PROPS}
    >
      <div className="agent-tasklist-scroll">
        <AgentsTaskGroups
          groups={groups}
          onPick={({ task }) => {
            onClose()
            openInAgentsView({ noteId: task.noteId, taskKey: task.key })
          }}
        />
      </div>
    </div>,
    document.body,
  )
}
