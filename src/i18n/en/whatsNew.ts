// "What's new" tour (src/components/WhatsNew/) + Settings → Tutorial. English is the
// source of truth; es/whatsNew.ts mirrors it key-for-key.
//
// Slide bodies name shortcuts through `{placeholders}` that match the `keys` ids of
// each slide in whatsNewSlides.ts: the component fills them with the platform's
// labels (Ctrl on Windows/Linux, ⌘ / ⌃ on macOS), so never write a literal "Ctrl+…".
export const whatsNew = {
  // Modal header: first run vs. after an update.
  titleDiscover: 'Discover NoteFlow',
  titleNew: 'New in NoteFlow v{version}',
  titleNewNoVersion: 'New in NoteFlow',
  dialogLabel: "What's new in NoteFlow",
  // "3 / 9"
  counter: '{current} / {total}',
  back: 'Back',
  next: 'Next',
  skip: 'Skip',
  startWriting: 'Start writing',
  close: 'Close the tour',
  progressLabel: 'Tour slides',
  goToSlide: 'Go to slide {n}: {title}',
  keysLabel: 'Shortcuts',
  keyboardHint: '← → to move · Esc to close',

  slides: {
    sections: {
      title: 'Notes that grow sideways',
      body: 'Every note holds tabbed sections: one project, many pages. Click + in the tab bar (or {newSection}) to add one, name it and start writing; {nextSection} jumps between them.',
    },
    kanban: {
      title: 'A kanban board, right in your note',
      body: "Type /kanban and drag cards between columns. Underneath it's plain markdown, so it syncs everywhere.",
    },
    'links-palette': {
      title: 'Link anything, jump anywhere',
      body: 'Type / → Link section to connect ideas across notes. {palette} opens the command palette to reach any note or action.',
    },
    'quick-capture': {
      title: 'Capture in a second',
      body: 'Need a scratchpad? The timer button in the sidebar ({tempNote}) opens a temporary note: jot it down and it deletes itself after 24 h. Change when from its date, or make it permanent. And {showApp} brings NoteFlow up from anywhere.',
    },
    windows: {
      title: 'Sticky notes and floating windows',
      body: 'Pin a section on top of everything with {sticky}, or pop it out into its own window to work side by side.',
    },
    brain: {
      title: 'Meet the Brain',
      body: 'Every note is a node and every link a connection, computed on your device. In its AI panel, pick a provider (your API key, a local model or NoteFlow AI) and ask: the notes it uses light up.',
    },
    ai: {
      title: 'AI that knows your notes',
      body: 'Chat with your notes, let the agent organize them and grow your second brain. Bring your own API key or use NoteFlow AI.',
    },
    agents: {
      title: 'Your AI agents take notes too',
      body: 'Claude Code, Codex or any script can read and write your notes through the noteflow CLI. Just ask in plain words: the changes show up live in the app.',
    },
    sync: {
      title: 'Your notes, on every device',
      body: 'Sync privately to your own GitHub repo, or turn on NoteFlow Cloud with optional end-to-end encryption.',
    },
    'section-map': {
      title: 'Every section at a glance',
      body: 'Under each note in the sidebar, a thin line maps its sections: rest the mouse on it to unfold them, click one to jump straight there. Prefer the always-visible row? Switch it from the ⋯ menu at the bottom of the sidebar → Sections.',
    },
    snippets: {
      title: 'Snippets, one click away',
      body: "The stamp button in the toolbar drops your default snippet at the cursor, today's date included. Its arrow lists the rest and lets you build your own.",
    },
    'agent-tasks': {
      title: 'Hand tasks to your AI agent',
      body: 'Turn a task of your checklist into a job for your coding agent (Claude Code, Codex…). Click the robot icon next to it and press Run: the agent works in its terminal while the note shows its progress live, ticks the task off when it finishes and keeps its report one click away. The agents button in the title bar gathers them all over the brain: every project, what each agent is doing and what needs you.',
    },
    'linked-files': {
      title: 'Edit any text file in place',
      body: "Link a Markdown or text file (a project's README, a .txt, a config) by right-clicking the big + or dropping it on the window, or open it from your system (\"Open with\" → NoteFlow). You edit the original: changes land in its project and Git history, and edits made elsewhere show up here. Linked files stay local.",
    },
    drawings: {
      title: 'Draw inside your notes',
      body: 'Type /draw to open a canvas and sketch with shapes, arrows and text; press Done and the drawing sits in the note, stored as plain text that syncs like everything else. Diagrams written as Mermaid — by you, the AI or the CLI — are drawn too, and you can keep editing them by hand.',
    },
    mobile: {
      title: 'NoteFlow in your pocket',
      body: 'The NoteFlow app for Android is out on Google Play. Connect it to the same GitHub repo or NoteFlow Cloud account and your notes sync both ways, just like on your computer. An iPhone version will come later.',
    },
    // Release recap: the smaller changes of v2.3.0 as chips (see `extras`). Only
    // shown to users updating from an older version.
    'release-2-3-0': {
      title: 'Also new in v2.3',
      body: 'Smaller improvements that came with this version. Click one to see what it does and where to find it.',
    },
    // Release recap of v2.4.0 (same rules as the one above).
    'release-2-4-0': {
      title: 'Also new in v2.4',
      body: 'More that came with this version. Click one to see what it does and where to find it.',
    },
    more: {
      title: 'And much more',
      body: 'Small things that make a big difference. You will run into them as you go.',
    },
  },

  // Chips of the "And much more" slide and of the release recaps. Placeholders
  // (EXTRAS_KEYS in whatsNewSlides.ts): `{split}` = the Ctrl/⌘+Click label,
  // `{nav}` = the back / forward keys (Alt+←/→, ⌘[ / ⌘] on macOS).
  extras: {
    encrypted: 'Encrypted notes',
    templates: 'Templates',
    themes: 'Themes & accents',
    alarms: 'Tasks with alarms',
    split: 'Split view ({split})',
    cli: 'CLI for your terminal & agents',
    import: 'Import from Notion, Keep & OneNote',
    // release-2-3-0
    tables: 'Spreadsheet-style tables',
    versionHistory: 'Section version history',
    autocomplete: 'AI autocomplete (beta)',
    navHistory: 'Back & forward ({nav})',
    dragOut: 'Drag a note out to a window',
    taskDrag: 'Drag tasks to reorder',
    checkedToBottom: 'Done tasks drop to the bottom',
    taskProgress: 'Checklist progress',
    // release-2-4-0
    agentsView: 'Agents view over the brain',
    remoteRun: 'Run tasks on another computer',
    aiSubscription: 'Chat with your ChatGPT, Claude or Copilot plan',
    aiOff: 'Turn the AI assistant off',
    brain2d: 'Constellation, the new 2D brain',
    oneNote: 'Import from OneNote',
    textMenu: 'Right-click menu for text',
    drawingImages: 'Paste images into drawings',
  },

  // What each chip of `extras` unfolds when clicked: what it does and where to find
  // it, in one or two short sentences. Same placeholders as above.
  extrasInfo: {
    encrypted: "Open a note's ⋯ menu → Encrypt note and choose a password. Right-click it in the sidebar to unlock it or lock it again.",
    templates: "Turn any note into a template from its ⋯ menu → Save as template. Start new notes from it in Settings → Templates.",
    themes: 'Pick one of 14 light and dark themes in Settings → Appearance, and fine-tune the accent colour, font and editor colours there.',
    alarms: "Hover a task and click its calendar icon to set a deadline and an alarm time. You'll get a system notification right on time.",
    split: '{split} a note in the sidebar (or right-click it → Open alongside) to open it next to the current one.',
    cli: 'The noteflow command that ships with the app reads and writes your notes from any terminal. AI agents such as Claude Code or Codex get its skill too (Settings → AI → CLI skill).',
    import: 'Go to Settings → Data → Import notes and choose Notion, Google Keep or OneNote: it shows you how to export your notes from there.',
    tables: "Insert one with /table. Hover a cell for its row and column handles (menus, drag to move), drag a column's right edge to resize it, select cells to see their sum, and copy or paste to and from Excel or Sheets.",
    versionHistory: "With NoteFlow Cloud, each section keeps its earlier versions for 30 days. Open the section's ⋯ menu in the editor (or right-click its tab) → Version history to compare, preview and restore one.",
    autocomplete: 'With a NoteFlow AI plan, turn it on in Settings → AI → Autocomplete. As you write, a short continuation shows up in grey: Tab accepts it, Esc dismisses it.',
    navHistory: "Your mouse's side buttons or {nav} step back and forward through the notes and views you visited, like in a browser.",
    dragOut: 'Drag a note from the sidebar or the content view and drop it outside the NoteFlow window: it opens in a window of its own, right where you let go.',
    taskDrag: 'Hover a task and grab the ⋮⋮ handle on its left to drag it, subtasks included, anywhere in the list.',
    checkedToBottom: 'Turn on Settings → Editor → Move checked items to the bottom: ticking a task slides it to the end of its list, and unticking it brings it back above the done ones.',
    taskProgress: 'With the Readable width, every checklist of two or more tasks gets a thin rail in its left margin that fills up as you tick them off. Switch it off in Settings → Editor → Checklist progress.',
    agentsView: "With agent tasks on, the agents button in the title bar opens the agents view over the brain: every project, its queued tasks and what each agent is doing, ready to run from there.",
    remoteRun: 'On the computer that should run them, turn on Settings → Agent tasks → Requests from other devices and press Pair a device; paste that code on this one under Add a computer. The ▾ next to Run then offers Run on that computer: the task starts there when it syncs, so keep NoteFlow open on it.',
    aiSubscription: 'In Settings → AI → Assistant, choose Your subscription: connect an eligible ChatGPT Plus or Pro plan or GitHub Copilot in your browser, or your Claude plan through the Claude Code CLI. The chat then counts toward that plan, with no API key.',
    aiOff: "Settings → AI → Assistant → Off hides the AI chat and every button that opens it. Related notes keep working, and each provider keeps its settings for when you turn it back on.",
    brain2d: 'The 2D brain is now a calm map: your groups around your AI profile, a legend that lights a group up, search (/) and zoom. It uses less of your computer than 3D: pick it in Settings → Appearance → Brain view.',
    oneNote: 'In OneNote for Windows, go to File → Export and save a page or section as Single File Web Page (.mht). Then Settings → Data → Import notes → OneNote: a section becomes a group and its pages become notes.',
    textMenu: 'Right-click text anywhere (a note, a table cell, a field) to cut, copy, paste or copy it all. On a link it adds Copy link address, and on a picture, Copy image.',
    drawingImages: 'Copy a picture and paste it into an open drawing (/draw): it lands on the canvas, where you move and resize it like any other shape.',
  },

  // The "agent-tasks" slide asks right there whether to turn the feature on (a big
  // switch under its text; the same synced setting as Settings → Agent tasks).
  agentTasksAsk: {
    question: 'Do you use coding agents like Claude Code or Codex?',
    off: 'Turn on agent tasks',
    on: 'Agent tasks are on',
    hintOff: 'It syncs across your devices. You can change it later in Settings → Agent tasks.',
    hintOn: 'Look for the robot next to any task of a checklist.',
  },

  // Links out of the app under a slide's text (`link` in whatsNewSlides.ts): the label of
  // the button that opens it in the browser.
  links: {
    googlePlay: 'Get it on Google Play',
  },

  // Settings → Tutorial.
  settings: {
    playTour: 'Play full tour',
    playTourHint: 'A quick, visual walk through what NoteFlow can do.',
    slidesTitle: 'Slides',
    // Cards of the release recaps ("Also new in v2.3"), under the slides.
    releasesTitle: 'Release notes',
    newBadge: 'New',
    openSlide: 'Open "{title}"',
    sinceVersion: 'v{version}',
  },
}
