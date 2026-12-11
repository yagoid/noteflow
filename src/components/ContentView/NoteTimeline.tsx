import { memo, useMemo } from 'react'
import type { CSSProperties, DragEvent, KeyboardEvent, MouseEvent, Ref } from 'react'
import { Archive, Check, Lock } from 'lucide-react'
import { SectionCell } from '../Sidebar/SectionCell'
import { FolderIcon } from '../Sidebar/NoteFolderHeader'
import { useSectionInk } from '../Sidebar/useSectionInk'
import { formatNoteDate, renderHighlightedText } from '../Sidebar/rowText'
import { useCurrentDay } from '../useCurrentDay'
import { colorChannels, resolveGroupColor, type TagColorMap } from '../../lib/tagColors'
import { sectionLineWeights } from '../../lib/sectionLine'
import { sectionSearchMatch, type ParsedQuery } from '../../lib/searchUtils'
import { markdownTextStats } from '../../lib/noteOverviewGrid'
import type { ContentSort, DateBlock, NoteListHeading, NoteListSection, RouteMode } from '../../lib/contentView'
import type { DropPosition } from '../../lib/sidebarGroups'
import { useT } from '../../i18n/useT'
import { formatDate, formatDateStyle } from '../../i18n/formatDate'
import type { Messages } from '../../i18n'
import type { GroupColor, Note } from '../../types'

/** A listed note with what its row prints, precomputed by the view (primitives only). */
export interface TimelineEntry {
  note: Note
  /**
   * Edit time and how the row prints it (formatted in the row, so it follows the UI language):
   * by its date block, or `relative` = the sidebar item's date (`formatNoteDate`).
   */
  time: number
  timeKind: TimeKind
  groupName: string | null
  /** `colorChannels` of the note's group (null: ungrouped). */
  groupChannels: string | null
  folderName: string | null
  /** The folder's icon key (`NoteFolder.icon`; undefined: default glyph). */
  folderIcon: string | undefined
}

export type TimeKind = 'time' | 'weekday' | 'date' | 'relative'

/** Stable callbacks shared by every row (the view forwards them to its live handlers). */
export interface TimelineHandlers {
  rowClick: (e: MouseEvent, noteId: string) => void
  cellClick: (e: MouseEvent, noteId: string, sectionId: string) => void
  toggleCheck: (e: MouseEvent, noteId: string) => void
  open: (noteId: string) => void
  contextMenu: (e: MouseEvent, noteId: string, sectionId: string | null) => void
  dragStart: (e: DragEvent, noteId: string) => void
  dragEnd: () => void
  /** A row under a dragged note: reordering within its context ("In order"). */
  dragOver: (e: DragEvent<HTMLElement>, noteId: string) => void
  dragLeave: (e: DragEvent<HTMLElement>, noteId: string) => void
  drop: (e: DragEvent<HTMLElement>, noteId: string) => void
}

/** Where a reordered note would land: the row and the side of it. */
export interface TimelineDropMark {
  noteId: string
  position: DropPosition
}

interface NoteTimelineProps {
  listRef: Ref<HTMLDivElement>
  /**
   * Empty space above the first block (0 px at rest): room for the view to keep a clicked
   * row under the pointer while the one above folds up and the list can't scroll up.
   */
  anchorGapRef: Ref<HTMLDivElement>
  sections: NoteListSection<TimelineEntry>[]
  sort: ContentSort
  selectedNoteId: string | null
  selectedSectionId: string | null
  checkedIds: ReadonlySet<string>
  draggingIds: ReadonlySet<string>
  dropMark: TimelineDropMark | null
  parsed: ParsedQuery
  highlight: string
  sectionTagColors: TagColorMap
  handlers: TimelineHandlers
  emptyLabel: string | null
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void
}

// Today / yesterday: the time; this week: the weekday; earlier: the date.
const TIME_FORMATS = { time: 'HH:mm', weekday: 'EEE' } as const

const blockLabel = (block: DateBlock, t: Messages): string => ({
  today: t.contentView.blockToday,
  yesterday: t.contentView.blockYesterday,
  week: t.contentView.blockWeek,
  month: t.contentView.blockMonth,
  older: t.contentView.blockOlder,
})[block]

const headingLabel = (heading: NoteListHeading, t: Messages): string => {
  if (heading.kind === 'date') return blockLabel(heading.block, t)
  if (heading.kind === 'group') return heading.group.name
  if (heading.kind === 'folder') return heading.folder.name
  return t.contentView.ungrouped
}

/** A section's sticky header: label + count (a group: its tab first; a folder: its icon). */
function SectionHeading({ heading, count, sub = false }: { heading: NoteListHeading; count: number; sub?: boolean }) {
  const t = useT()
  const Tag = sub ? 'h4' : 'h3'
  return (
    <Tag
      className={[
        'cv-bh',
        (heading.kind === 'group' || heading.kind === 'folder') && 'has-icon',
        heading.kind === 'group' && 'is-group',
        sub && 'is-sub',
      ].filter(Boolean).join(' ')}
      aria-hidden
    >
      {heading.kind === 'group' && (
        <i className="sbg-tab" style={{ '--g': colorChannels(heading.group.color) } as CSSProperties} />
      )}
      {heading.kind === 'folder' && <FolderIcon icon={heading.folder.icon} />}
      <b className="cv-bh-name">{headingLabel(heading, t)}</b>
      {heading.kind === 'group' && heading.group.archived && <Archive size={11} className="cv-arch" />}
      <span>{count}</span>
    </Tag>
  )
}

/**
 * Column 2 of the content view: the place's notes in sections with a sticky header — by
 * date (newest first, in date blocks) or in order, as the sidebar lists them (groups /
 * folders; see `buildNoteList`). Each row shows the time, the title, the route (minus what
 * the place and the headers say) and the decorative section line; only the selected note
 * unfolds, its sections one under another (`SectionStack`). Styles: `.cv-*`.
 */
export function NoteTimeline({
  listRef, anchorGapRef, sections, sort, selectedNoteId, selectedSectionId, checkedIds, draggingIds, dropMark, parsed, highlight,
  sectionTagColors, handlers, emptyLabel, onKeyDown,
}: NoteTimelineProps) {
  const t = useT()
  const selectionActive = checkedIds.size > 0
  const renderRow = (entry: TimelineEntry, route: RouteMode) => {
    const selected = entry.note.id === selectedNoteId
    return (
      <TimelineRow
        key={entry.note.id}
        note={entry.note}
        time={entry.time}
        timeKind={entry.timeKind}
        groupName={entry.groupName}
        groupChannels={entry.groupChannels}
        folderName={entry.folderName}
        folderIcon={entry.folderIcon}
        route={route}
        selected={selected}
        activeSectionId={selected ? selectedSectionId : null}
        checked={checkedIds.has(entry.note.id)}
        dragging={draggingIds.has(entry.note.id)}
        dropPosition={dropMark?.noteId === entry.note.id ? dropMark.position : null}
        parsed={parsed}
        highlight={highlight}
        sectionTagColors={sectionTagColors}
        handlers={handlers}
      />
    )
  }
  return (
    <div
      ref={listRef}
      className={`cv-list cv-col${sort === 'sidebar' ? ' is-sort-sidebar' : ''}${selectionActive ? ' is-selecting' : ''}`}
      tabIndex={0}
      role="listbox"
      aria-label={t.contentView.listLabel}
      aria-multiselectable="true"
      onKeyDown={onKeyDown}
    >
      <div ref={anchorGapRef} className="cv-anchor-gap" aria-hidden />
      {emptyLabel ? (
        <p className="cv-empty">{emptyLabel}</p>
      ) : (
        sections.map(({ key, heading, items, folders, count, route }) => (
          <section
            key={key}
            className="cv-block"
            role="group"
            aria-label={heading ? headingLabel(heading, t) : undefined}
          >
            {heading && <SectionHeading heading={heading} count={count} />}
            {items.map((entry) => renderRow(entry, route))}
            {folders.map(({ folder, items: folderItems }) => (
              <section key={folder.id} className="cv-sub" role="group" aria-label={folder.name}>
                <SectionHeading heading={{ kind: 'folder', folder }} count={folderItems.length} sub />
                {folderItems.map((entry) => renderRow(entry, 'none'))}
              </section>
            ))}
          </section>
        ))
      )}
    </div>
  )
}

// Flattened entry: the view rebuilds its entries whenever the list changes, so the row
// compares the note and primitives, never the entry object.
interface TimelineRowProps extends TimelineEntry {
  route: RouteMode
  /** The selected note (with the preview open): highlighted and unfolded, its section solid. */
  selected: boolean
  /** Only on the selected row (null elsewhere), so a section change re-renders that row alone. */
  activeSectionId: string | null
  checked: boolean
  dragging: boolean
  /** Insertion line of a reorder drop on this row (null: none). */
  dropPosition: DropPosition | null
  parsed: ParsedQuery
  highlight: string
  sectionTagColors: TagColorMap
  handlers: TimelineHandlers
}

// Memoized: with hundreds of notes, a selection change only re-renders the rows it touches.
const TimelineRow = memo(function TimelineRow({
  note, time, timeKind, groupName, groupChannels, folderName, folderIcon, route, selected, activeSectionId, checked, dragging,
  dropPosition, parsed, highlight, sectionTagColors, handlers,
}: TimelineRowProps) {
  const t = useT()
  const today = useCurrentDay()
  const sections = note.sections
  const colors = useMemo(
    () => sections.map((s) => resolveGroupColor(s.name, sectionTagColors)),
    [sections, sectionTagColors],
  )
  const weights = useMemo(() => sectionLineWeights(sections.map((s) => s.content.length)), [sections])

  const className = [
    'cv-row',
    selected && 'is-sel',
    checked && 'is-checked',
    dragging && 'is-dragging',
    dropPosition && `is-drop-${dropPosition}`,
    note.archived && 'is-archived',
  ].filter(Boolean).join(' ')

  let routeNode = null
  if (route === 'full') {
    routeNode = (
      <span className="cv-route">
        <i
          className="sbg-tab is-small"
          style={{ '--g': groupChannels ?? 'var(--text-muted)' } as CSSProperties}
          aria-hidden
        />
        <span>{groupName ?? t.contentView.ungrouped}</span>
        {folderName && <><span className="cv-sl">/</span><span>{folderName}</span></>}
      </span>
    )
  } else if (route === 'folder') {
    routeNode = (
      <span className="cv-route">
        {folderName ? <><FolderIcon icon={folderIcon} /><span>{folderName}</span></> : <span>{t.contentView.inGroup}</span>}
      </span>
    )
  }

  return (
    <div
      data-cv-row={note.id}
      role="option"
      aria-selected={selected || checked}
      className={className}
      style={{ '--g': groupChannels ?? 'var(--text-muted)' } as CSSProperties}
      draggable
      onDragStart={(e) => handlers.dragStart(e, note.id)}
      onDragEnd={handlers.dragEnd}
      onDragOver={(e) => handlers.dragOver(e, note.id)}
      onDragLeave={(e) => handlers.dragLeave(e, note.id)}
      onDrop={(e) => handlers.drop(e, note.id)}
      onClick={(e) => handlers.rowClick(e, note.id)}
      onDoubleClick={() => handlers.open(note.id)}
      onContextMenu={(e) => handlers.contextMenu(e, note.id, null)}
    >
      <span className="cv-time">
        <span className="cv-time-label">
          {timeKind === 'relative'
            ? formatNoteDate(note.updated, t, today)
            : timeKind === 'date' ? formatDateStyle(time, 'dayMonth') : formatDate(time, TIME_FORMATS[timeKind])}
        </span>
        <span
          role="checkbox"
          aria-checked={checked}
          aria-label={t.contentView.selectNote}
          title={t.contentView.selectNote}
          className="cv-tick"
          onClick={(e) => handlers.toggleCheck(e, note.id)}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Check size={11} strokeWidth={3.2} />
        </span>
      </span>
      <div className="cv-main">
        <span className="cv-title">
          {note.encryption && <Lock size={10} className="cv-lock text-amber-400" aria-label={t.contentView.encrypted} />}
          {note.archived && <Archive size={11} className="cv-arch" aria-label={t.contentView.archivedNote} />}
          <span className="cv-title-text">{renderHighlightedText(note.title || t.common.untitled, highlight)}</span>
          {/* On the title's line, after it: it only takes the room the title leaves (the title
              never gets covered; the line shrinks and hides first). */}
          {sections.length > 0 && (
            <span className="cv-line" aria-hidden>
              <span className="nsm-spine" style={{ '--nsm-n': sections.length } as CSSProperties}>
                {sections.map((s, i) => (
                  <span
                    key={s.id}
                    className={`nsm-seg${s.aiHidden ? ' is-ai-hidden' : ''}`}
                    style={{ '--w': weights[i], '--c': colorChannels(colors[i]) } as CSSProperties}
                  />
                ))}
              </span>
            </span>
          )}
        </span>
        {routeNode}
      </div>
      {selected && sections.length > 0 && (
        <SectionStack
          note={note}
          colors={colors}
          activeSectionId={activeSectionId}
          parsed={parsed}
          highlight={highlight}
          handlers={handlers}
        />
      )}
    </div>
  )
})

interface SectionStackProps {
  note: Note
  /** Resolved colour of each section (the row's, shared with its line). */
  colors: GroupColor[]
  activeSectionId: string | null
  parsed: ParsedQuery
  highlight: string
  handlers: TimelineHandlers
}

/**
 * The selected note unfolded: its sections one under another under the title, each a cell
 * with its word count; the chosen one solid in its colour. With a search, the matching cells
 * are tinted and the rest dimmed. Only mounted on the selected row, so the search match and
 * the counts are worked out for that note alone.
 */
function SectionStack({ note, colors, activeSectionId, parsed, highlight, handlers }: SectionStackProps) {
  const sections = note.sections
  // Cheap: the note's cached search index.
  const match = useMemo(() => sectionSearchMatch(note, parsed), [note, parsed])
  const matched = useMemo(() => new Set(match?.matched ?? []), [match])
  const words = useMemo(() => sections.map((s) => markdownTextStats(s.content).words), [sections])
  const activeIndex = activeSectionId ? sections.findIndex((s) => s.id === activeSectionId) : -1
  const ink = useSectionInk(activeIndex === -1 ? null : colors[activeIndex], !!sections[activeIndex]?.aiHidden)
  return (
    <div className="cv-secs">
      {sections.map((s, i) => (
        <SectionCell
          key={s.id}
          noteId={note.id}
          section={s}
          color={colors[i]}
          active={i === activeIndex}
          ink={ink}
          match={match ? (matched.has(i) ? 'match' : 'dim') : null}
          highlight={highlight}
          focusable={false}
          trailing={<span className="cv-sec-n" aria-hidden>{words[i]}</span>}
          onClick={(e, sectionId) => handlers.cellClick(e, note.id, sectionId)}
          onContextMenu={(e, sectionId) => handlers.contextMenu(e, note.id, sectionId)}
        />
      ))}
    </div>
  )
}
