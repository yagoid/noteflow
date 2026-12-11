import { Node, mergeAttributes } from '@tiptap/core'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { SectionRelationView } from './SectionRelationView'
import { stepOffSelectedAtom } from './selectedAtom'
import { isRelationCard } from '../../lib/sectionRelations'

// Inline atom node for a section→section relation. It serializes to a span the
// markdown layer (markdownHtml.ts) reads/writes as `[Name](noteflow://noteId/sectionId)`,
// so the relation is plain text in the section's .md (single source of truth):
// it round-trips, syncs and the brain graph derives edges from it.
// `view` is the link's Markdown title: '' = inline link, 'card' = card
// (lib/sectionRelations.ts isRelationCard); any other title is kept and shown inline.
export interface SectionRelationAttrs {
  noteId: string
  sectionId: string
  sectionName: string
  view?: string
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    sectionRelation: {
      insertSectionRelation: (attrs: SectionRelationAttrs) => ReturnType
    }
  }
}

export const SectionRelation = Node.create({
  name: 'sectionRelation',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      noteId: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-note-id') ?? '',
        renderHTML: (attrs) => ({ 'data-note-id': attrs.noteId }),
      },
      sectionId: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-section-id') ?? '',
        renderHTML: (attrs) => ({ 'data-section-id': attrs.sectionId }),
      },
      sectionName: {
        default: '',
        // The visible label is the span's text content.
        parseHTML: (el) => el.textContent ?? '',
        renderHTML: () => ({}),
      },
      view: {
        default: '',
        // Runs of spaces come as &nbsp; (markdownInline.ts): back to spaces, as the serializer writes them.
        parseHTML: (el) => (el.getAttribute('data-view') ?? '').replace(/\u00A0/g, ' '),
        renderHTML: (attrs) => (attrs.view ? { 'data-view': attrs.view } : {}),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-type="section-relation"]' }]
  },

  renderHTML({ HTMLAttributes, node }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { 'data-type': 'section-relation' }),
      node.attrs.sectionName || 'Section',
    ]
  },

  addNodeView() {
    // data-view on the outer element too: a card is laid out as a block (index.css).
    return ReactNodeViewRenderer(SectionRelationView, {
      as: 'span',
      attrs: ({ node }) => ({ 'data-view': isRelationCard(node.attrs.view) ? 'card' : 'inline' }),
    })
  },

  addCommands() {
    return {
      insertSectionRelation:
        (attrs) =>
        ({ chain }) =>
          chain()
            // A node-selected drawing or divider is never replaced: the link goes to a paragraph below it.
            .command(({ tr }) => { stepOffSelectedAtom(tr); return true })
            .insertContent({ type: this.name, attrs })
            // A trailing space so the caret leaves the atom and typing continues normally.
            .insertContent(' ')
            .run(),
    }
  },
})
