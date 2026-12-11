import { useMemo } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { useT } from '../../i18n/useT'
import { plural, tf } from '../../i18n/format'
import { markdownTextStats, rawPreviewText, sectionPreviewHtml } from '../../lib/noteOverviewGrid'
import { linkedPreviewOptions, sectionShowsRaw } from '../../lib/linkedNotes'
import { sectionEditedDate } from '../../lib/dateUtils'
import { formatNoteDate } from '../Sidebar/rowText'
import { useCurrentDay } from '../useCurrentDay'
import type { Note, NoteSection } from '../../types'

/** Markdown rendered into the excerpt at most (chars): only ~3 lines show. */
const EXCERPT_MAX_CHARS = 1200

// The static task items of the excerpt lose their data-type: they live inside the live
// editor's DOM, where `li[data-type="taskItem"]` means a task of the document
// (TaskRowHover marks the row under the pointer). Only tags start with `<li ` (text is
// &<>-escaped), so a section's own text can't be rewritten.
const STATIC_TASK_RE = /<li data-checked="(true|false)" data-type="taskItem"/g

interface SectionRelationCardProps {
  /** The target note and section; null when the section no longer exists. */
  note: Note | null
  section: NoteSection | null
  /** Name stored in the link (shown when the section is gone). */
  storedName: string
  /** The target is a section of the note this editor shows: no note in the path. */
  sameNote: boolean
}

/**
 * Body of a section link shown as a card (SectionRelationView): a progress bar of the
 * target's tasks, the path "Note › Section" with its percentage, an excerpt of its content
 * fading out and its stats; "Open" on hover. The colour (--rel-color) is set by the caller.
 */
export function SectionRelationCard({ note, section, storedName, sameNote }: SectionRelationCardProps) {
  const t = useT()
  const today = useCurrentDay()
  const content = section?.content ?? ''
  const raw = !!note && !!section && sectionShowsRaw(note, section)
  const linkedId = note?.linked ? note.id : undefined

  const stats = useMemo(() => markdownTextStats(content), [content])
  // The same object while the content doesn't change: React rewrites innerHTML whenever the
  // dangerouslySetInnerHTML object is new, and ProseMirror re-renders this view when a click
  // selects the node (on mouseup) — the pressed element would be gone before `click` fires.
  const excerpt = useMemo(
    () => ({
      __html: section && content.trim() && !raw
        ? sectionPreviewHtml(content, EXCERPT_MAX_CHARS, linkedPreviewOptions(linkedId)).replace(STATIC_TASK_RE, '<li data-checked="$1"')
        : '',
    }),
    [section, content, raw, linkedId],
  )

  const pct = stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : null
  const statLabel = !content.trim()
    ? t.overview.emptyStat
    : stats.total > 0
      ? tf(t.overview.tasksProgress, { done: stats.done, total: stats.total })
      : plural(t.overview.wordsPlural, stats.words)
  const edited = note && section ? sectionEditedDate(section, note) : null
  const showNote = !!note && !sameNote

  return (
    <span className="section-relation-card-inner" style={{ '--rel-pct': `${section ? pct ?? 100 : 0}%` } as React.CSSProperties}>
      <span className="section-relation-card-bar"><i /></span>
      <span className="section-relation-card-head">
        {showNote && (
          <>
            <span className="section-relation-card-note">{note.title || t.common.untitled}</span>
            <span className="section-relation-card-sep" aria-hidden>›</span>
          </>
        )}
        <span className="section-relation-card-name">{section?.name ?? storedName}</span>
        {section && pct !== null && <span className="section-relation-card-pct">{pct}%</span>}
      </span>
      {section ? (
        <>
          <span className="section-relation-card-body" aria-hidden>
            {raw
              ? <span className="section-relation-card-raw">{rawPreviewText(content, EXCERPT_MAX_CHARS)}</span>
              : <span className="section-relation-card-xl" dangerouslySetInnerHTML={excerpt} />}
          </span>
          <span className="section-relation-card-foot">
            <span className="section-relation-card-stat">
              {statLabel}
              {edited && <>{' · '}{tf(t.contentView.editedAt, { date: formatNoteDate(edited.toISOString(), t, today) })}</>}
            </span>
            <span className="section-relation-card-open">
              <ArrowUpRight aria-hidden />
              {t.editor.sectionLink.open}
            </span>
          </span>
        </>
      ) : (
        <span className="section-relation-card-gone">{t.editor.sectionLink.gone}</span>
      )}
    </span>
  )
}
