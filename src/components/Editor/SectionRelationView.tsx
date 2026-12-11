import { useState } from 'react'
import { NodeViewWrapper } from '@tiptap/react'
import type { NodeViewProps } from '@tiptap/react'
import { getHTMLFromFragment } from '@tiptap/core'
import { Fragment } from '@tiptap/pm/model'
import { ArrowUpRight } from 'lucide-react'
import { useT } from '../../i18n/useT'
import { useNotesStore } from '../../stores/notesStore'
import { useSectionTagColorsStore } from '../../stores/sectionTagColorsStore'
import { useSectionHoverPreview } from '../../components/SectionPreview/hoverPreviewContext'
import { getTagColor } from '../../lib/tagColors'
import { htmlToMarkdown } from '../../lib/markdownHtml'
import { RELATION_CARD_VIEW, isRelationCard } from '../../lib/sectionRelations'
import { agentNoteId } from './useAgentTask'
import { SectionRelationCard } from './SectionRelationCard'
import { SectionRelationMenu, type SectionRelationMenuAction } from './SectionRelationMenu'

// A section link, inline (the default: underlined text with a small arrow) or as a card
// (SectionRelationCard: the target's progress, path and an excerpt), per the node's
// `view`. Resolves the target's live name and colour (its tab's) from the stores, so
// renames reflect; a link whose section no longer exists is drawn broken and goes
// nowhere. Click navigates; the inline link shows the standard hover preview (the card
// already is one). Right click opens SectionRelationMenu.
export function SectionRelationView({ node, editor, getPos, updateAttributes }: NodeViewProps) {
  const t = useT()
  const noteId: string = node.attrs.noteId
  const sectionId: string = node.attrs.sectionId
  const storedName: string = node.attrs.sectionName || t.editor.sectionFallback
  const card = isRelationCard(node.attrs.view)

  const navigateToSection = useNotesStore((s) => s.navigateToSection)
  const note = useNotesStore((s) => s.notes.find((n) => n.id === noteId) ?? null)
  const section = note?.sections.find((sec) => sec.id === sectionId) ?? null
  const sectionTagColors = useSectionTagColorsStore((s) => s.sectionTagColors)
  const { previewProps } = useSectionHoverPreview()
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)

  const broken = section === null
  const label = section?.name ?? storedName
  const style = section ? ({ '--rel-color': getTagColor(section.name, sectionTagColors).color } as React.CSSProperties) : undefined

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (broken) return
    navigateToSection(noteId, sectionId)
  }

  // A right press neither selects the link's word nor moves the caret (its menu acts on the link).
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 2) e.preventDefault()
  }

  const handleContextMenu = (e: React.MouseEvent) => {
    // preventDefault also keeps the text menu (TextContextMenu) closed.
    e.preventDefault()
    e.stopPropagation()
    setMenu({ x: e.clientX, y: e.clientY })
  }

  /** The link as the section's markdown writes it (the same serializer as saving). */
  const linkMarkdown = () => {
    const paragraph = editor.schema.nodes.paragraph.create(null, node)
    return htmlToMarkdown(getHTMLFromFragment(Fragment.from(paragraph), editor.schema)).trim()
  }

  const runAction = (action: SectionRelationMenuAction) => {
    setMenu(null)
    if (action === 'open') {
      if (!broken) navigateToSection(noteId, sectionId)
    } else if (action === 'inline' || action === 'card') {
      // A step of the editor's history like any other edit, saved like one.
      if (card !== (action === 'card')) updateAttributes({ view: action === 'card' ? RELATION_CARD_VIEW : '' })
    } else if (action === 'copy') {
      void navigator.clipboard.writeText(linkMarkdown()).catch(() => undefined)
    } else {
      // The link becomes its name, as plain text with the marks it had (nothing if it has none:
      // a text node can't be empty).
      const pos = getPos()
      if (typeof pos !== 'number') return
      const text = label || storedName
      editor.chain().focus().command(({ tr }) => {
        if (text) tr.replaceWith(pos, pos + node.nodeSize, editor.schema.text(text, node.marks))
        else tr.delete(pos, pos + node.nodeSize)
        return true
      }).run()
    }
  }

  // Hover preview only for an existing target shown inline.
  const hover = broken || card ? {} : previewProps(noteId, sectionId, { placement: 'cursor-below' })
  const sameNote = noteId === agentNoteId(editor)

  return (
    <NodeViewWrapper as="span" className={card ? 'section-relation-wrapper is-card' : 'section-relation-wrapper'}>
      {card ? (
        <span
          contentEditable={false}
          onClick={handleClick}
          onMouseDown={handleMouseDown}
          onContextMenu={handleContextMenu}
          data-broken={broken ? 'true' : undefined}
          className="section-relation-card"
          style={style}
        >
          <SectionRelationCard note={note} section={section} storedName={storedName} sameNote={sameNote} />
        </span>
      ) : (
        <span
          {...hover}
          contentEditable={false}
          onClick={handleClick}
          onMouseDown={handleMouseDown}
          onContextMenu={handleContextMenu}
          data-broken={broken ? 'true' : undefined}
          className="section-relation-link"
          style={style}
          title={broken ? t.editor.sectionLink.notFound : undefined}
        >
          {label}
          <ArrowUpRight className="section-relation-arrow" aria-hidden />
        </span>
      )}
      {menu && (
        <SectionRelationMenu
          x={menu.x}
          y={menu.y}
          card={card}
          canOpen={!broken}
          editable={editor.isEditable}
          onAction={runAction}
          onClose={() => setMenu(null)}
        />
      )}
    </NodeViewWrapper>
  )
}
