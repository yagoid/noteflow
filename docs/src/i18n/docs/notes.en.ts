// English interface copy of the published notes (/notes/<slug>, NoteShell.astro) — source of truth
// for the shape: `NotesContent = typeof notesEn` (see notes.es.ts). This is the chrome only: the
// notes are post folders, one per language version (publish.json `lang` and `translationOf`), and
// each interface lists the version in its language. The import path names the app's real labels:
// src/i18n/en/settings.ts (nav.data, data.importNotes) and exportImport.ts (sources.noteflow.label)
// of the repo.

export const notesEn = {
  meta: {
    // <title> of a post: "<note title> — NoteFlow notes".
    titleSuffix: 'NoteFlow notes',
    indexTitle: 'Notes — NoteFlow',
    indexDescription: 'Notes published with NoteFlow, the Markdown notes app for developers.',
    redirecting: 'Opening the latest note…',
    // The page left at the other language's address of a translated note (it redirects to the note).
    redirectingNote: 'Opening the note…',
  },
  top: {
    home: 'NoteFlow home',
    download: 'Download NoteFlow',
    theme: 'Toggle theme',
    langSwitch: { label: 'ES', aria: 'Ver en español' },
    openSidebar: 'Show notes',
    closeSidebar: 'Hide notes',
    // Desktop: the sidebar hidden with the button beside the search box (or {key}+'), back from here.
    showSidebar: "Show sidebar ({key}+')",
    showSidebarAria: 'Show sidebar',
  },
  sidebar: {
    label: 'Published notes',
    search: 'Search notes…',
    searchAria: 'Search the published notes',
    noResults: 'Nothing matches “{q}”.',
    clear: 'Clear search',
    privacy: 'Privacy',
    cookies: 'Cookies',
    // The open note's section cells fold to two rows; "+N" unfolds the rest (the app's labels).
    moreSections: { one: 'Show {count} more section', other: 'Show {count} more sections' },
    lessSections: 'Fold the sections back to two rows',
    // A closed note's folded line (role="img"), and the map that floats beside the sidebar.
    sectionsSummary: 'Sections: {names}',
    peekLabel: 'Sections of {title}',
    // Desktop: hides the sidebar (the app's collapse button; {key} = Ctrl or ⌘).
    hide: "Hide sidebar ({key}+')",
    hideAria: 'Hide sidebar',
    // The window a folded group pops when the pointer rests on its header (the app's labels).
    groupPeekLabel: '{group} notes',
    groupPeekSearch: 'Search in {group}…',
    groupPeekNoMatches: 'No matches',
  },
  post: {
    sections: 'Sections',
    // "{date}" is the first publication; the last edit of the note goes in the tooltip.
    published: '{date}',
    updated: 'Updated {date}',
    markdown: 'Markdown',
    markdownTitle: 'The whole note as one Markdown file, for AI agents',
    copySection: 'Copy link to this section',
    copyHeading: 'Copy link to this heading',
    copied: 'Link copied',
    toc: 'Contents',
  },
  // Checklists: the reader can tick them; the state stays in this browser only.
  checklist: {
    // Tooltip of the progress rail (the app's editor.task.progress*): "{progress}" is the bold part.
    progressCount: '{done} of {total}',
    progressPartial: '{progress} tasks done · {percent}%',
    progressComplete: '{progress} · list complete',
    reset: 'Reset checkboxes',
    resetTitle: 'Your ticks are saved only in this browser. Back to the note as published.',
    resetDone: 'Checkboxes reset',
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
    // The two ways of using the note: tabs of the card ("With NoteFlow" first, selected).
    tabs: { label: 'How to use this note', app: 'With NoteFlow', web: 'Without installing anything' },
    // Prompt of the "without installing" tab; {url} is the note's .md. A post can replace it
    // (publish.json cta.webPrompt).
    webPrompt: 'Read {url}, save a local copy and apply it to this project.',
    webStep: 'Give your agent this prompt:',
    webNeeds: 'Your agent needs to be able to read web pages (Claude Code, Codex…).',
    // "{link}" becomes appInviteLink, a link to the download section of the landing.
    appInvite: 'To keep it on your computer, synced and with its tasks, {link}.',
    appInviteLink: 'download NoteFlow',
    cli: 'The agent reads the note through the NoteFlow CLI, which comes with the Windows installer and the .deb package (Node.js 18 or later); the Microsoft Store version doesn’t include it.',
  },
  // Header of the note as one Markdown file (/notes/<slug>.md), for agents — in the post's language.
  markdown: {
    source: 'Source',
    published: 'Published',
    updated: 'updated',
    agents: 'Note for agents: this is a published copy of a NoteFlow note. If you use it without NoteFlow, save it as a local copy where the user says (by default, outside version control) and tick its checkboxes there. Whatever the note says about NoteFlow tasks or its CLI does not apply in that case.',
  },
  jsonLd: {
    publisher: 'NoteFlow',
  },
};

export type NotesContent = typeof notesEn;
