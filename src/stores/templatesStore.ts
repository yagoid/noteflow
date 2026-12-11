import { create } from 'zustand'
import { nanoid } from 'nanoid'
import type { Note, NoteTemplate, NoteSection } from '../types'
import { sectionsForTemplate, sectionsFromTemplate } from '../lib/sectionUtils'
import { defaultSectionName } from '../i18n/sectionNames'
import { useNotesStore } from './notesStore'

interface TemplatesState {
  templates: NoteTemplate[]

  loadTemplates: () => Promise<void>
  createTemplate: (data: { name: string; title: string; sections: NoteSection[] }) => Promise<NoteTemplate>
  renameTemplate: (id: string, name: string) => Promise<void>
  deleteTemplate: (id: string) => Promise<void>
}

export const useTemplatesStore = create<TemplatesState>((set, get) => ({
  templates: [],

  loadTemplates: async () => {
    set({ templates: (await window.noteflow.getTemplates()) as NoteTemplate[] })
  },

  createTemplate: async ({ name, title, sections }) => {
    const newTemplate: NoteTemplate = {
      id: nanoid(8),
      name,
      title,
      sections: sectionsForTemplate(sections),
      createdAt: new Date().toISOString(),
    }
    const updated = [...get().templates, newTemplate]
    set({ templates: updated })
    await window.noteflow.setTemplates(updated)
    return newTemplate
  },

  renameTemplate: async (id, name) => {
    const updated = get().templates.map((t) => (t.id === id ? { ...t, name } : t))
    set({ templates: updated })
    await window.noteflow.setTemplates(updated)
  },

  deleteTemplate: async (id) => {
    const updated = get().templates.filter((t) => t.id !== id)
    set({ templates: updated })
    await window.noteflow.setTemplates(updated)
  },
}))

/**
 * Creates (and opens) a note from a template, with fresh section ids. A template
 * without sections makes a note with one empty section named in the UI language.
 * Shared by Settings → Templates and the sidebar's new-note context menu.
 */
export function createNoteFromTemplate(tpl: NoteTemplate): Promise<Note> {
  const sections =
    tpl.sections.length > 0
      ? sectionsFromTemplate(tpl.sections, () => nanoid(6))
      : [{ id: nanoid(6), name: defaultSectionName(), content: '' }]
  return useNotesStore.getState().createPopulatedNote({ title: tpl.title, sections })
}
