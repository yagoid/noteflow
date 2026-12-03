import { useT } from '../../../i18n/useT'
import type { AgentViewListRow, agentViewListGroups } from '../../../lib/agentsView'
import { AgentStateGlyph } from '../../Editor/AgentGlyphs'
import { AgentTaskListRow } from '../../Editor/AgentTaskList'
import { agentStateLabel } from '../../Editor/useAgentTask'
import './agentsView.css'

// The list of every handed-over task of every project (lib/agentsView.ts →
// agentViewListGroups), grouped by state — the rows of the editor's list
// (AgentTaskList) with the project under each one. Two surfaces hold it: the
// pill of the agents view's header (AgentsHeader.tsx) and the hover over the
// title bar's agents button (AgentsHoverList.tsx); each decides what a row does.

/**
 * The groups and their rows. The caller wraps them (its surface, its keys:
 * stepAgentsListRows in agentsListKeys.ts) and says what a press on a row does.
 */
export function AgentsTaskGroups({ groups, onPick }: {
  groups: ReturnType<typeof agentViewListGroups>
  onPick: (row: AgentViewListRow) => void
}) {
  const t = useT()
  return (
    <>
      {groups.map((group) => (
        <div key={group.state} className={`agent-tasklist-group agent-tone--${group.state}`} role="group" aria-label={agentStateLabel(t, group.state)}>
          <div className="agent-tasklist-head av-tlist-head">
            <span className="av-tlist-head-name">
              <AgentStateGlyph tone={group.state} size={13} />
              {agentStateLabel(t, group.state)}
            </span>
            <span className="agent-tasklist-count">{group.rows.length}</span>
          </div>
          <ul className="agent-tasklist-rows">
            {group.rows.map((row) => (
              <AgentTaskListRow
                key={`${row.task.noteId}:${row.task.key}`}
                row={{ task: { id: row.task.id as string, text: row.task.title }, display: group.state, queuePosition: row.queuePosition }}
                aside={row.project.title.trim() || t.common.untitled}
                onPick={() => onPick(row)}
              />
            ))}
          </ul>
        </div>
      ))}
    </>
  )
}
