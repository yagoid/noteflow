// English copy for the marketing landing (default locale). This object is the
// source of truth for the content shape: `Content = typeof en`. Every field the
// page renders lives here; `es.ts` must satisfy the same type (no missing keys).
// Strings that carry inline HTML (<strong>, <em>, <code>, <span>, <br>) are kept
// as raw strings and rendered with `set:html` in Home.astro.

export const en = {
  // Document <title> + meta description (passed to Base.astro).
  meta: {
    title: 'NoteFlow - Developer notes, Markdown & Agents',
    description:
      'A dark-first desktop notebook for technical people. Plain markdown on your disk, a 3D neural graph of your notes, agentic AI chat, a headless CLI, and sync your way — a private GitHub repo or managed cloud. Free and open-source, for Windows & Linux.',
  },
  jsonLdDescription:
    'A local-first second brain for technical people: markdown notes, a 3D neural graph, agentic AI chat, a headless CLI, and sync your way — a private GitHub repo or managed cloud.',

  // Vertical neuron rail (left navigation).
  rail: {
    label: 'Page sections',
    home: 'home',
    brain: 'The Brain',
    what: 'What is it',
    agents: 'Agents',
    download: 'Download',
    toggleTheme: 'Toggle theme',
  },

  // Language switcher: describes the link shown ON this (English) page.
  langSwitch: { label: 'ES', aria: 'Ver en español' },

  hero: {
    kicker: 'NoteFlow · The Brain',
    // Headline: `titleLead`, a line break, then a rotating ending. The served HTML carries the
    // first entry; the hero script alternates the rest (decode effect). `pre` is the upright
    // part before the italic `word` (the article, when the phrase needs one); the full stop is
    // added by the markup.
    titleLead: 'Notes with',
    titleWords: [
      { pre: 'a ', word: 'brain' },
      { pre: '', word: 'agents' },
    ],
    // Accessible name of the h1: the whole headline, every rotating ending included (the
    // animated part is aria-hidden, so this is all a screen reader gets).
    titleLabel: 'Notes with a brain and agents.',
    // One-line answer to "what is this?", right under the headline (keep it plain: it is the
    // first sentence a visitor and a search engine read).
    tagline: 'A notes app for Windows and Linux. Markdown on your disk, optional AI and a CLI your agents can use.',
    // Without JS, on macOS and on phones; on Windows/Linux the label is download.windows / .linux.
    download: 'Download for Windows & Linux',
    cta: 'Explore the brain ↓',
  },

  // "What is NoteFlow": intro copy + the clip mosaic (a big stage playing one clip, the rest
  // pinned around it as selectable thumbnails). Structural data of each clip (files, order,
  // layout) lives in Home.astro; only the copy is here. `clips` is keyed by clip id.
  intro: {
    kicker: 'What is NoteFlow',
    h2: 'Quick notes. Zero friction.',
    p: `A dark-first desktop notebook for technical people. It lives in your system tray, writes plain Markdown to your own disk and stays out of the way until you need it. The brain is optional — the speed isn't.`,
    // What the app is recommended for (the user's own words), under the intro paragraph.
    bestForLabel: 'Best for',
    bestFor: 'Documentation and tracking project progress in real time.',
    // Link after bestFor → the published notes (/notes, the blog view with the editor's look).
    bestForCta: 'See it in real notes →',
    mosaicAria: 'NoteFlow in short clips',
    toggleTheme: 'Switch theme',
    // Global pause/play for the stage and its auto-rotation (WCAG 2.2.2).
    pauseClips: 'Pause clips',
    playClips: 'Play clips',
    // Contextual CTAs under the mosaic → /cli and /features.
    cliCta: 'CLI reference →',
    featuresCta: 'Every detail →',
    // caption = mono chip on the thumbnail and the stage · label = aria-label describing what
    // the clip shows (thumbnail button + stage video).
    clips: {
      demo: { caption: 'Tour · the whole app', label: 'A tour of the NoteFlow desktop app' },
      'agent-tasks': { caption: 'Agent tasks', label: 'Handing two tasks of a checklist to an AI agent: it works in its terminal, the note shows its progress live, the finished task opens its report and the brain shows all your agents at a glance' },
      agents: { caption: 'AI agent · CLI', label: 'Your AI agent writes to your notes: from a terminal it runs noteflow sections and noteflow add, and the task appears live in NoteFlow' },
      'sections-tab': { caption: 'Ctrl+Tab · sections', label: "Ctrl+Tab cycling through a note's sections" },
      'temp-note': { caption: 'Ctrl+Shift+N · temp note', label: 'Ctrl+Shift+N opens a temporary note that cleans itself up after 24 hours' },
      kanban: { caption: '/kanban · drag a card', label: 'A kanban board inside a note, with a card dragged to another column' },
      sticky: { caption: 'Sticky · sections', label: 'A floating sticky note switching section from its title' },
      'section-preview': { caption: 'Hover · section preview', label: "Hovering a note's section map shows a preview of that section" },
      mobile: { caption: 'Android app', label: 'The NoteFlow Android app: a phone in the middle goes through the tabs of a note — overview, kanban, tasks and a table — with the sidebar and the brain on the phones beside it' },
      themes: { caption: '14 themes', label: 'Switching through several NoteFlow themes' },
    },
  },

  brain: {
    kicker: 'The Brain · Local AI',
    h2: `Every note becomes <em style="font-style:italic;">a neuron.</em>`,
    p: `A semantic index turns your notes into a living graph. Structure you built is wired in solid lines; relationships the AI found light up as synapses through the core. Ask a question and the notes it used <span style="color:var(--ink-strong);">glow</span>.`,
    chatHeader: 'Chat — grounded in your notes',
    chatHint: 'Ask a question below.<br />Watch the brain light up the notes it reads from.',
    tryAsking: 'Try asking',
    hoverHint: 'drag · scroll to zoom · hover a note',
    contentOn: 'Content layer · on',
    contentOff: 'Content layer · off',
    cards: [
      { tag: '01 / GRAPH', title: 'Two layers of connections', p: 'Solid lines are the hierarchy you built. Faint synapses are what the AI noticed — even across different groups.' },
      { tag: '02 / CHAT', title: 'Chat with your notes', p: 'RAG answers stream with clickable citations — and the agent can create, move and organize notes for you.' },
      { tag: '03 / PRIVATE', title: '100% local & yours', p: 'The semantic index never leaves your machine. The AI is free: sign in with ChatGPT, Claude or Copilot, bring your own key, or run Ollama.' },
    ],
    // Contextual CTA → the /ai docs page (the technical deep dive).
    aiCta: 'How the AI works →',
  },

  // "#agents": agent tasks, shown as the note's Markdown files on disk (left) and the cards
  // NoteFlow draws from them (right), with six fictional tasks changing state in a loop
  // (AgentsSection.astro; structure of the loop in src/lib/agentsDemo.ts). The `🤖id:state`
  // markers and the agent.md keys are literals of the file format: never translated.
  agents: {
    kicker: 'Agents · Agent tasks',
    // h2 + p + cli are the section's crawlable text (the demo below is animation): keep them
    // plain and specific — what it does, which agents, how.
    h2: `Your AI agents can <em style="font-style:italic;">read and write your notes.</em>`,
    p: `Hand a task from your checklist to Claude Code, Codex, Gemini CLI or OpenCode. The agent starts it, reports back and delivers it by writing into your own note; NoteFlow turns that into a view you can read at a glance.`,
    cli: `It all goes through the NoteFlow CLI: the agent runs <code>noteflow task start 3fk9q</code> to pick up the task and <code>noteflow task finish 3fk9q</code> to hand it in, and everything stays in Markdown files next to your note.`,
    // Folder of the example note (file headers) and the hint next to agent.md.
    noteFolder: 'website-launch-K3fQ9xLp/',
    agentMdHint: 'one block per task',
    // First line of the Docs section file (plain text, not a task).
    docsIntro: 'Getting-started guide and reference.',
    // Heading of the report in the agent.md block (free Markdown the agent writes).
    reportHeading: '## Report',
    // The state of a task in words — the same as the app (src/i18n/en/brain.ts → agents.states).
    states: {
      open: 'Not handed over',
      queued: 'Queued',
      running: 'Running',
      waiting: 'Needs you',
      review: 'To review',
      done: 'Done',
    },
    // The six example tasks and their subtitle at the start of the loop.
    tasks: {
      links: { title: 'Fix the broken links on /pricing' },
      notes: { title: 'Write the release notes from the changelog', sub: 'Grouping changes by topic' },
      dark: { title: 'Add dark mode to the docs', sub: 'Follow the system preference or add a toggle?' },
      videos: { title: 'Compress the homepage videos', sub: '62% smaller; check the quality of the second clip' },
      translate: { title: 'Translate the getting-started guide into Spanish' },
      review: { title: 'Go over the homepage copy with Ana' },
    },
    // What the agents report as the loop advances (card subtitle + agent.md).
    progress: {
      notesDrafting: 'Drafting the notes',
      notesLinks: 'Checking the links in the changelog',
      notesReady: '14 changes in 4 topics, ready to review',
      darkSystem: 'Following the system preference',
      darkVars: 'Adding the color variables',
      darkContrast: 'Checking the contrast',
      videosDone: 'Videos compressed: 62% smaller',
      translateExtract: 'Extracting the strings',
      translateInstall: 'Translating the “Install” section',
    },
    // Reports left in agent.md when a task is handed in.
    reports: {
      notes: 'Release notes ready: 14 changes grouped into 4 topics. Check the tone of the “Performance” part.',
      videos: 'Homepage videos compressed: from 14.2 to 5.4 MB (−62%). Quality checked by you.',
    },
    markdown: `<b>And it's all Markdown files.</b> The task is a <code>- [ ]</code> line in your note, its state a marker at the end of that line, and the agent's report an <code>agent.md</code> next to the note. No database, no server: open and edit it in any editor.`,
    // Contextual CTA → /agents (the page on handing tasks to AI agents).
    cta: 'How agent tasks work →',
    aria: {
      demo: 'Example: six tasks of a note handed to AI agents, as Markdown files on disk and as the view NoteFlow draws from them',
      files: 'The note’s files on disk',
      view: 'The tasks in NoteFlow',
    },
  },

  // "#faq": short questions and answers, all visible (FaqSection.astro). Each `a` is the visible
  // answer (inline HTML: <code>, and `{pricing}` = the locale's /pricing URL, filled in by
  // Home.astro); the FAQPage JSON-LD derives its plain text from it, so there is no second copy.
  // Facts with a source of truth elsewhere (see `.agents/context/web/inventory.md` § "`#faq`:
  // preguntas frecuentes"): default notes
  // dir, CLI availability, paid plans, agent names.
  faq: {
    kicker: 'FAQ',
    h2: 'Short answers.',
    items: [
      {
        q: 'Does it work offline?',
        a: 'Yes. Your notes are files on your disk, so writing, searching and organizing need no connection. You only need internet for the optional extras: syncing with GitHub or NoteFlow Cloud, chatting with a cloud AI provider, and the one-time download of the semantic index model. With Ollama, even the chat runs offline.',
      },
      {
        q: 'Where are my notes stored?',
        a: 'In a folder on your disk, as plain Markdown files: <code>~/noteflow-notes</code> on Windows and <code>~/.local/share/noteflow-notes</code> on Linux (you can change it in Settings). No database and no account needed, so any editor can open them. They only leave your computer if you turn on sync — to a private GitHub repo of your own or to NoteFlow Cloud, encrypted.',
      },
      {
        q: 'Can Claude Code or Codex read them?',
        a: "Yes, through the NoteFlow CLI: any agent that uses a terminal — Claude Code, Codex, Gemini CLI, OpenCode — can read, create and edit your notes and take on tasks from your checklists. The CLI comes with the Windows installer and the <code>.deb</code> package and needs Node.js 18 or later; the Microsoft Store version doesn't include it.",
      },
      {
        q: 'Is it free?',
        a: 'Yes, and open source (GPL-3.0). Everything essential is free: notes, the brain, the CLI, agent tasks and sync with your own GitHub. The AI is free too: sign in with your ChatGPT, Claude or GitHub Copilot subscription, use your own API key or run Ollama. The only <a href="{pricing}">paid plan</a>, NoteFlow Cloud, is for convenience: you can sync for free with your own GitHub repo.',
      },
      {
        q: 'Does it run on Linux? And on macOS?',
        a: "On Linux, yes: there's a <code>.deb</code> package and an AppImage. On Windows, an installer or the Microsoft Store. macOS isn't officially supported yet.",
      },
      {
        q: 'Is there a mobile app?',
        a: `Yes, for Android: <a href="https://play.google.com/store/apps/details?id=com.yagoidz.noteflow" target="_blank" rel="noopener">NoteFlow on Google Play</a>. It syncs with the same GitHub repo or the same NoteFlow Cloud account as the desktop app, so the same notes are on your phone and your computer. There's no iPhone version yet; it will come later.`,
      },
    ],
  },

  download: {
    kicker: 'Free · Open · Private',
    h2: `Give your notes <em style="font-style:italic;">a brain.</em>`,
    windows: 'Download for Windows',
    linux: 'Download for Linux',
    // Under the buttons: the Microsoft Store as an alternative to the installer, with what it
    // gains (no SmartScreen warning) and what it loses (no CLI, can't open at login).
    winStoreNote: `Prefer the Microsoft Store? <a href="https://apps.microsoft.com/detail/9NLP519T4X5F" target="_blank" rel="noopener" style="color:var(--ink);text-decoration:underline;text-underline-offset:3px;">Get it there</a>: it installs without the Windows warning, but it doesn't include the CLI and can't open by itself when Windows starts.`,
    // Version label under the buttons, followed by the tag (e.g. "v2.0.0"). Hidden until the
    // client script reads the tag from the GitHub API — no version is known at build time.
    versionLabel: 'Latest release',
    // Footnote to the Windows button: unsigned installers trip SmartScreen on first run.
    // Kept to one line — what the warning is, what it is *not*, and the clicks to get past it.
    winNote: `Windows may warn about the installer: it isn't code-signed yet, not unsafe — the source is open on GitHub. Click <strong style="font-weight:500;color:var(--detail);">More info → Run anyway</strong>.`,
    footer: {
      brand: 'NoteFlow',
      tagline: 'Streamline the experience.',
      // Column headings of the grouped footer.
      groups: {
        docs: 'Docs',
        project: 'Project',
        legal: 'Legal',
      },
      // Links to the long-form docs pages (/cli, /ai, /features, /agents, /pricing).
      cliDocs: 'CLI docs',
      aiDocs: 'How the AI works',
      featuresDocs: 'Features',
      agentsDocs: 'AI agents',
      claudeDocs: 'NoteFlow in Claude',
      stickyLinuxDocs: 'Sticky notes for Linux',
      // Published notes (/notes opens the newest one).
      notesDocs: 'Notes',
      pricingDocs: 'Pricing',
      source: 'Source',
      // Legal pages (/privacy, /terms, /legal-notice).
      privacy: 'Privacy',
      terms: 'Terms',
      legalNotice: 'Legal notice',
      // Reopens the cookie consent banner (data-cookie-settings, handled in Base.astro).
      cookies: 'Cookies',
      copyright: '© 2026 · Technical notes app',
    },
  },

  // Chat demo presets. Read by the client script via a JSON <script> tag.
  // `cites` are note ids (structural — never translated); q/a/citeLabels are copy.
  chatPresets: [
    {
      q: 'How do RAG and agents connect in my notes?',
      a: 'Your “RAG architectures” note links tightly to “Agentic loops” — retrieval feeds the agent’s context, and both point back to your “LLM evaluation” work. The thread even reaches your “Blog: second brain” draft.',
      cites: ['rag', 'agents', 'eval', 'blog-brain'],
      citeLabels: ['RAG architectures', 'Agentic loops', 'LLM evaluation'],
    },
    {
      q: 'Summarize what I know about the frontend.',
      a: 'Two notes carry it: “React patterns” (hooks, performance, state) and “CSS architecture”. They’re strongly related — your performance notes lean on the same structure ideas as your CSS layering.',
      cites: ['react-patterns', 'css-arch'],
      citeLabels: ['React patterns', 'CSS architecture'],
    },
    {
      q: 'Organize my AI notes into a group.',
      a: 'Done. I gathered your four loose AI notes — “RAG architectures”, “Agentic loops”, “Embeddings” and “LLM evaluation” — into a new “Research” group, and linked the two that kept referencing each other. Your brain just grew a cluster.',
      cites: ['rag', 'agents', 'embeddings', 'eval'],
      citeLabels: ['RAG architectures', 'Agentic loops', 'Embeddings', 'LLM evaluation'],
    },
  ],
};

export type Content = typeof en;
