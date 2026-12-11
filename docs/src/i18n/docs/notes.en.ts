// English interface copy of the published notes (/notes/<slug>, NoteShell.astro) — source of truth
// for the shape: `NotesContent = typeof notesEn` (see notes.es.ts). The notes themselves are not
// translated: each post is in its own language (publish.json `lang`); only this chrome follows the
// page's locale. The import path names the app's real labels: src/i18n/en/settings.ts (nav.data,
// data.importNotes) and exportImport.ts (sources.noteflow.label) of the repo.

export const notesEn = {
  meta: {
    // <title> of a post: "<note title> — NoteFlow notes".
    titleSuffix: 'NoteFlow notes',
    indexTitle: 'Notes — NoteFlow',
    indexDescription: 'Notes published with NoteFlow, the Markdown notes app for developers.',
    redirecting: 'Opening the latest note…',
  },
  top: {
    home: 'NoteFlow home',
    download: 'Download NoteFlow',
    theme: 'Toggle theme',
    langSwitch: { label: 'ES', aria: 'Ver en español' },
    openSidebar: 'Show notes',
    closeSidebar: 'Hide notes',
  },
  sidebar: {
    label: 'Published notes',
    search: 'Search notes…',
    searchAria: 'Search the published notes',
    noResults: 'Nothing matches “{q}”.',
    clear: 'Clear search',
    privacy: 'Privacy',
    cookies: 'Cookies',
  },
  post: {
    sections: 'Sections',
    // "{date}" is the first publication; the last edit of the note goes in the tooltip.
    published: '{date}',
    updated: 'Updated {date}',
    openInApp: 'Open in NoteFlow',
    openInAppTitle: 'Download this note (.noteflow) and import it in NoteFlow',
    copySection: 'Copy link to this section',
    copyHeading: 'Copy link to this heading',
    copied: 'Link copied',
    toc: 'Contents',
  },
  drawing: {
    title: 'Drawing',
    hint: 'Open the note in NoteFlow to see it.',
    source: 'Mermaid source',
  },
  // Call to action at the end of every post, written in the POST's language (it is part of the
  // article; the download link still goes to the landing of the page's locale). A post can
  // replace title/text and add a prompt for step 3 (publish.json `cta`, in the post's language).
  cta: {
    title: 'Want this note on your own computer?',
    text: 'NoteFlow keeps it as Markdown files on your disk: tick its tasks, add your own sections and read it from the CLI.',
    primary: 'Download NoteFlow',
    secondary: 'Download this note',
    stepNote: 'Import it in NoteFlow: Settings → Data → Import notes → NoteFlow file.',
    stepPrompt: 'To use it, just tell an agent something like:',
    // Around the prompt of step 3.
    quotes: { open: '“', close: '”' },
    copy: 'Copy prompt',
    copied: 'Copied',
    cli: 'The agent reads the note through the NoteFlow CLI, which comes with the Windows installer and the .deb package (Node.js 18 or later); the Microsoft Store version doesn’t include it.',
  },
  jsonLd: {
    publisher: 'NoteFlow',
  },
};

export type NotesContent = typeof notesEn;
