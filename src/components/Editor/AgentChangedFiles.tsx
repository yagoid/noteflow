import { useMemo, useState } from 'react'
import { useT } from '../../i18n/useT'
import { plural, tf } from '../../i18n/format'
import { agentChangedFiles, agentShortPaths } from '../../lib/agentTaskUi'
import './agentTasks.css'

// The files an agent task changed, listed after its report: one row per file
// — the path, shortened to its first folder and its name when deep
// ('src/…/view.ts'; the whole path in the tooltip) — and its lines, "+24 −7",
// with the totals next to the label. From the block's `gitFiles`, which
// `noteflow task finish` records when it runs in the task's git repo
// (lib/agentTaskUi.ts → agentChangedFiles). Nothing without it, nor while the
// block has no `finishedAt` (a task running again).
// Shown by the editor's report (AgentReportPopover) and the agents view's
// detail (AgentTaskDetail), each with its own label style.

/** Rows shown before "Show all N files"; a list only one longer is not folded. */
const FOLDED_ROWS = 5

interface AgentChangedFilesProps {
  /** The task's block header (none while queued: nothing of an earlier attempt shows). */
  meta: Readonly<Record<string, string>> | null | undefined
  /** The label's look, the one of the surface it sits in. */
  labelClassName?: string
}

export function AgentChangedFiles({ meta, labelClassName = 'agent-files-label' }: AgentChangedFilesProps) {
  const t = useT()
  const s = t.editor.agentTask.changes
  // Only once the task is over: `gitFiles` belongs to a finish, and a CLI before
  // 2.28 does not clear it when it claims the task again (`finishedAt` it does).
  const changes = useMemo(() => (meta?.finishedAt?.trim() ? agentChangedFiles(meta) : null), [meta])
  const shown = useMemo(() => (changes ? agentShortPaths(changes.files.map((f) => f.path)) : []), [changes])
  const [open, setOpen] = useState(false)
  if (!changes) return null

  const folds = changes.files.length > FOLDED_ROWS + 1
  const rows = folds && !open ? changes.files.slice(0, FOLDED_ROWS) : changes.files
  const notListed = changes.total - changes.files.length
  const statusWord = { A: s.added, M: s.modified, D: s.deleted }
  const lines = (added: number, deleted: number) => (
    <span className="agent-files-lines" title={tf(s.lines, { added, deleted })}>
      <span className={added > 0 ? 'is-added' : undefined} aria-hidden>+{added}</span>
      <span className={deleted > 0 ? 'is-deleted' : undefined} aria-hidden>−{deleted}</span>
      <span className="sr-only">{tf(s.lines, { added, deleted })}</span>
    </span>
  )

  return (
    <section className="agent-files" aria-label={s.label}>
      <div className="agent-files-head">
        <span className={labelClassName}>{s.label}</span>
        {changes.added !== null && changes.deleted !== null && lines(changes.added, changes.deleted)}
      </div>
      <ul className="agent-files-list">
        {rows.map((f, i) => (
          <li key={f.path} className={`agent-files-row${f.status === 'D' ? ' is-gone' : ''}`} title={`${statusWord[f.status]} · ${f.path}`}>
            <span className="agent-files-path">
              <span className="sr-only">{statusWord[f.status]}: </span>
              {shown[i]}
            </span>
            {f.added === null || f.deleted === null
              ? <span className="agent-files-lines agent-files-bin">{s.binary}</span>
              : lines(f.added, f.deleted)}
          </li>
        ))}
      </ul>
      {folds && (
        <button type="button" className="agent-files-more" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? s.showFewer : tf(s.showAll, { count: changes.total })}
        </button>
      )}
      {notListed > 0 && (!folds || open) && <p className="agent-files-unlisted">{plural(s.notListed, notListed)}</p>}
    </section>
  )
}
