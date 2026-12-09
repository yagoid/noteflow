// The AI side panel shown inside the Brain view (chat, related notes, provider
// config and the "second brain" profile wizard). Distinct from `settings.ai`,
// which is the Appearance→AI settings panel. Brand/product names (Anthropic,
// OpenAI, Ollama, Claude, Notion, GitHub…) and model ids stay literal.
export const aiPanel = {
  tabs: {
    chat: 'Chat',
    related: 'Related',
    profile: 'Profile',
  },
  providerTooltip: 'AI provider',
  collapse: 'Collapse AI panel',
  remove: 'Remove',

  chat: {
    // Present-continuous labels shown while a tool runs (keyed by tool name).
    running: {
      list_notes: 'Listing notes…',
      get_note: 'Reading note…',
      list_groups: 'Listing groups…',
      search_notes: 'Searching notes…',
      create_note: 'Creating note…',
      update_note: 'Updating note…',
      add_section: 'Adding section…',
      update_section: 'Updating section…',
      rename_section: 'Renaming section…',
      create_group: 'Creating group…',
      create_folder: 'Creating folder…',
      rename_group: 'Renaming group…',
      rename_folder: 'Renaming folder…',
      delete_note: 'Deleting note…',
      delete_section: 'Deleting section…',
      delete_group: 'Deleting group…',
      delete_folder: 'Deleting folder…',
    },
    confirm: {
      delete_note: 'Delete this note permanently?',
      delete_section: 'Delete this section?',
      delete_group: 'Delete this group? Its notes are kept but ungrouped.',
      delete_folder: 'Delete this folder? Its notes keep their group.',
      fallback: 'Confirm this action?',
    },
    confirmBtn: 'Confirm',
    thinking: 'Thinking…',
    // Screen-reader text for the pulsing dots shown while the reply streams in.
    responding: 'Writing a reply…',

    // Composer attachment tooltip. `list` is a comma-joined subset of fileTypes.
    attachHint: 'Attach files — {list}',
    attachHintBasic: 'Attach text & code files',
    messagePlaceholder: 'Type a message…',
    stop: 'Stop',
    send: 'Send',

    // Not-configured empty state.
    notConfigured: 'Choose NoteFlow AI, your subscription, an API key or a local model to chat with your notes.',
    configureProvider: 'Configure provider',

    // Top bar + history.
    historyTooltip: 'Chat history',
    newChat: 'New chat',
    modelSelectTitle: 'Model used for the next question',
    // Tooltip/aria-label of the red "x{mult}" badge next to the model picker (NoteFlow AI only),
    // shown when the selected model spends the allowance at least twice as fast as the
    // recommended one ({mult} = rounded relative cost of a typical message, e.g. 29).
    modelCostBadgeTitle: 'This model uses {mult}× more of your quota than the recommended one',
    noModel: '(no model)',
    loadModelsTitle: 'Load models from provider',
    noSavedChats: 'No saved chats yet.',
    deleteChat: 'Delete chat',
    emptyHint: "Ask about your notes. I'll light up the ones I use in the brain.",
    // Same empty state in the editor's chat sidebar / detached chat window (no brain there).
    emptyHintCompact: 'Ask about this note or your notes, or ask me to edit it.',

    // Undo of a note edit made by the agent (button on its activity row).
    undo: 'Undo',
    undoHint: 'Revert only what this edit changed',
    undoWhileStreaming: 'Available when the reply finishes',
    undone: 'Undone',
    undoModified: 'The part the AI edited changed afterwards. Undo anyway?',
    undoAnyway: 'Undo anyway',
    undoHintCreated: 'Delete the note the AI created',
    undoModifiedCreated: 'The note changed after the AI created it. Undo anyway? The whole note will be deleted.',
    undoConflict: "Can't undo: the note, or the section this edit changed, was deleted afterwards.",
    undoEncryption: "Can't undo: the note was encrypted or decrypted after this edit.",
    // {error}: raw error text from main.
    undoFailed: "Couldn't undo: {error}",

    // Starter chips for the empty chat. `note`/`section` interpolate the quoted
    // name via {name}; when clicked, the chip text is sent to the chat as-is.
    suggestions: {
      generic: ['Summarize recent notes', 'What am I working on?', 'Find a topic'],
      note: ['Summarize {name}', 'Reorganize {name}', 'Improve {name}', 'Find notes like {name}', "What's in {name}?", 'Turn {name} into tasks'],
      section: ['Expand the {name} section', 'Clean up {name}'],
    },
  },

  // Chat sidebar floating over the editor (button on the note title row) and its detached window.
  sidebar: {
    title: 'Ask your notes',
    open: 'Open AI chat',
    close: 'Close AI chat',
    // Editor tab while the chat is replying with the panel folded.
    openReplying: 'Open AI chat (replying…)',
    // Editor button while the chat lives in its own window.
    showWindow: 'Show the chat window',
    resize: 'Drag to resize',
    moreOptions: 'More options',
    history: 'History',
    detach: 'Open in a separate window',
    detachBusy: 'Wait until the reply finishes',
    notConfigured: 'Use NoteFlow AI or connect your own provider to chat about your notes.',
    openAiSettings: 'Open AI settings',
  },

  // Context bar above the sidebar composer: what the chat sees besides your profile.
  context: {
    label: 'Context:',
    none: 'none',
    // Buttons for what the editor shows now; {name} = section name / note title.
    section: 'Section: {name}',
    note: 'Note: {name}',
    allNotes: 'All notes',
    addSection: 'Share the current section with the chat',
    removeSection: 'Stop sharing the current section',
    addNote: 'Share the whole current note with the chat',
    removeNote: 'Stop sharing the current note',
    allNotesOn: 'Also search all your notes (semantic search) for every question',
    allNotesOff: 'Stop searching all your notes',
    noNote: 'Open a note to share it',
    noSection: 'This note has no sections',
    encrypted: "Encrypted notes can't be shared with the AI",
    aiHidden: 'This section is hidden from the AI',
    removeItem: 'Remove from context',
    // Chip of a section added earlier: "Note › Section".
    sectionChip: '{note} › {section}',
  },

  // Detached chat window (title bar) + the placeholder left in the brain's chat tab.
  window: {
    returnToMain: 'Back to the main window',
    pin: 'Keep on top',
    unpin: 'Stop keeping on top',
    detachedHint: 'The chat is open in a separate window.',
    showWindow: 'Show window',
    bringBack: 'Bring it here',
  },

  // File-type fragments shared by the chat composer + profile file picker.
  fileTypes: {
    pdf: 'PDF',
    images: 'images',
    textCode: 'text & code',
  },

  related: {
    enablePrompt: 'Enable local AI (in the brain) to see content-related notes.',
    intro: 'Notes and sections that the local AI finds most similar in content to the one you pick below — surfacing connections across your notes.',
    from: 'From',
    selectNote: 'Select a note',
    searchNotes: 'Search notes…',
    noNotes: 'No notes',
    indexing: 'Indexing…',
    finding: 'Finding related notes…',
    none: 'No related notes found.',
    untitledSection: 'Untitled section',
    thisNote: '↻ this note',
  },

  provider: {
    // Settings → AI "Assistant" section (also the brain panel's settings tab): one bordered
    // list with four sources (NoteFlow AI, API key, subscription, local model) plus "Off". The
    // picked row unfolds into a label + control form; the source in use carries the "In use" pill.
    assistantTitle: 'Assistant (AI chat)',
    // Summary on the right of the section title: the model that answers, or not set up.
    summaryReady: 'Answers with {model}',
    // Set up (key + model) but it has not answered yet: no Test passed, no chat reply (lib/llmVerified.ts).
    summaryUntested: '{model} · not tested yet',
    summaryNotSetUp: 'Not set up',
    // Green pill on the source in use (only when it is known to answer).
    inUse: 'In use · {provider}',
    // Neutral pill on the source in use while it has not answered yet, and its tooltip.
    inUseUntested: 'Not tested · {provider}',
    inUseUntestedHint: "The chat uses it, but it hasn't answered yet. Press Test to check it.",
    // Footer of a picked source that is not the one in use, next to the "Use …" button.
    chatUses: 'The chat now uses {provider}.',
    chatHasNoModel: "The chat doesn't have a model yet.",
    useProvider: 'Use {provider}',
    // Provider names that are words, not brands (by preset id; the rest show main's label as is).
    presetNames: {
      custom: 'Custom (OpenAI-compatible)',
    },
    // Instead of chatUses while the picked source can't answer yet (its "Use …" button is disabled).
    needsKeyAndModel: 'Add an API key and choose a model to use {provider}.',
    needsKey: 'Add an API key to use {provider}.',
    needsModel: 'Choose a model to use {provider}.',
    // Back link from the NoteFlow AI plan detail to the sources.
    backToOptions: 'AI options',
    noteflowCard: {
      subtitle: 'Managed plan — chat with your notes without any API key.',
      // Monthly consumption line under the progress bar. The allowance is measured by
      // the real cost of each request, so only a percentage is shown ({percent}: 0-100).
      usage: '{percent}% of this month’s AI allowance used',
      viewPlan: 'View plan',
    },
    subscription: {
      title: 'Your subscription', subtitle: 'Use your ChatGPT, Claude or GitHub Copilot plan.',
      account: 'ChatGPT account', addAccount: 'Add another account', continueChatGpt: 'Continue with ChatGPT',
      chatGptHint: 'Authorize an eligible ChatGPT Plus or Pro plan in your browser. Text requests count toward the plan you choose.',
      chatGptLinked: 'Your ChatGPT account is connected. Using this source counts toward your ChatGPT plan.',
      usage: 'Manage usage in ChatGPT', usingChatGpt: 'Using ChatGPT plan ↗',
      welcome: 'ChatGPT is ready. Choose a model and select Use ChatGPT to start using your plan in NoteFlow.',
      gotIt: 'Got it',
      claudeHint: 'Install the current native Claude Code CLI. In a terminal, sign in with your Claude plan using',
      copilotHint: 'Authorize your GitHub account with Copilot access in the browser using a device code.',
      continueGitHub: 'Continue with GitHub', providerLinked: 'Connected. Text requests count toward your plan with this provider.',
      linkSession: 'Connect signed-in account', disconnect: 'Disconnect from NoteFlow', working: 'Updating connection…',
    },
    keyCard: {
      title: 'Your API key',
      subtitle: 'Anthropic, OpenAI, OpenRouter, DeepSeek… — you pay your provider directly.',
    },
    localCard: {
      title: 'Local model',
      subtitle: 'Runs on your computer with Ollama — private, no account.',
    },
    // Last row: the assistant turned off (settings.aiLlm.disabled). Hides the chat, the profile
    // questionnaire and the buttons that open them; every provider keeps its settings.
    offCard: {
      title: 'Off',
      subtitle: 'No AI assistant: hides the chat and every button that opens it.',
    },
    // Pill on the "Off" row while the assistant is off (in place of "In use").
    offBadge: 'Assistant off',
    // Section summary while the assistant is off.
    summaryOff: 'Off',
    // Form of the "Off" row while the assistant is on, next to the "Turn off" button.
    offHint: 'Hides the AI chat, the profile questionnaire and the buttons that open them. Related notes and local AI keep working, and every provider keeps its settings.',
    turnOff: 'Turn off',
    // Form of the "Off" row while the assistant is off ("Use {provider}" turns it back on).
    offActiveHint: 'The assistant is off. Every provider keeps its settings: choose one and use it to turn the assistant back on.',
    // Footer of a source while the assistant is off, next to its "Use …" button.
    assistantIsOff: 'The assistant is off.',
    // Labels of the form rows.
    quota: 'Quota',
    plan: 'Plan',
    provider: 'Provider',
    server: 'Server',
    url: 'URL',
    apiKey: 'API key',
    model: 'Model',
    connection: 'Connection',
    hintAnthropic: 'Claude via the official API.',
    hintOpenAiCompat: 'OpenAI-compatible endpoint.',
    keySaved: 'Saved',
    changeKey: 'Change',
    // Model picker (a dropdown). Chips on each option: the recommended model, and how many
    // times faster than it a model spends the monthly allowance ({mult}, shown from 2).
    modelRecommended: 'Recommended',
    modelQuotaChip: '≈{mult}× quota',
    chooseModel: 'Choose a model',
    noModels: 'No models listed yet.',
    otherModel: 'Type another model…',
    loadList: 'Load list',
    // "Load list" for a local server (Ollama / custom): asks it which models it has.
    detect: 'Detect',
    test: 'Test',
    testOk: '✓ Responds',
    error: 'Error',
  },

  profile: {
    createTitle: 'Create your profile',
    createIntro: "Tap what fits, add a few tags — that's all it takes. The AI fills in the rest and writes an editable profile note in your language, used as context for better answers.",
    addMore: 'Add more — optional',
    files: 'Files',
    addFiles: 'Add files',
    // `types` is the caps-based file list; e.g. "PDF, images, text & code files".
    filesHint: 'The AI reads them directly. Supported here: {types}.',
    links: 'Links',
    linksPlaceholder: 'LinkedIn, portfolio, GitHub, X…',
    notNow: 'Not now',
    generate: 'Generate profile',
    generating: 'Generating…',
    generateError: 'Could not generate the profile',
    // Accepted-files hint fragments (assembled with fileTypes).
    acceptFiles: '{types} files',
    acceptFilesBasic: 'text & code files',

    createdTitle: 'Profile created',
    createdIntro: 'The AI keeps your profile note as context for better answers. Edit it like any other note, or start over to rebuild it from scratch.',
    yourNote: 'Your profile note',
    noteDeleted: 'The profile note was deleted. Start over to create a new one.',
    startOver: 'Start over',
  },

  // The "second brain" profile wizard schema (labels/hints/options). Field ids and
  // types live in code; only display strings come from here. Brand names in the
  // option lists (Notion, Figma, Python…) stay literal by design.
  profileForm: {
    professional: {
      title: 'Professional',
      description: 'Work, studies and what you spend your focus on.',
      about: {
        label: 'What do you do?',
        hint: 'Work, studies, or how you spend most of your time. A line is enough.',
        placeholder: 'e.g. I study architecture / I run a small bakery / Backend dev at a startup',
      },
      tools: {
        label: 'Tools & apps you use often',
        hint: 'Optional — anything from Notion to a programming language.',
        placeholder: 'Type a tool and press Enter',
        options: ['Notion', 'Excel', 'Figma', 'Obsidian', 'Photoshop', 'VS Code', 'Python', 'TypeScript'],
      },
      goals: {
        label: 'What are you focused on?',
        options: ['Learn something new', 'Build a habit', 'Get organized', 'Ship a project', 'Find a job', 'Improve my health', 'Personal growth', 'Earn more'],
      },
    },
    personal: {
      title: 'Personal',
      description: 'A few favourites — no need to overthink, just what comes to mind.',
      name: {
        label: 'Your name',
        placeholder: 'Optional — how should the AI address you?',
      },
      interests: {
        label: 'Interests & passions',
        placeholder: 'Type anything you love and press Enter',
        options: ['Reading', 'Music', 'Gaming', 'Sports', 'Cooking', 'Travel', 'Art', 'Science', 'Technology', 'Photography', 'Writing', 'Nature'],
      },
      music: {
        label: 'Songs or artists you keep coming back to',
        hint: 'A few is plenty — taste says more than you’d think.',
        placeholder: 'Type a song or artist and press Enter',
      },
      screen: {
        label: 'Favourite films or series',
        hint: 'The ones you’d rewatch any day.',
        placeholder: 'Type a film or series and press Enter',
      },
      books: {
        label: 'Books that stuck with you',
        hint: 'Optional.',
        placeholder: 'Type a book and press Enter',
      },
      dreamTrip: {
        label: 'A place you’d love to go',
        hint: 'Optional — a dream trip or a spot you keep thinking about.',
        placeholder: 'e.g. road-tripping Iceland / a quiet cabin in the mountains',
      },
    },
    style: {
      title: 'Your style',
      description: 'Quick taps — there are no right answers, just go with your gut.',
      personality: {
        label: 'How would you describe yourself?',
        options: ['Curious', 'Analytical', 'Creative', 'Organized', 'Spontaneous', 'Introverted', 'Extroverted', 'Detail-oriented', 'Big-picture', 'Pragmatic', 'Ambitious', 'Easy-going'],
      },
      q_weekend: {
        label: 'Your ideal weekend is…',
        options: ['Planned in advance', 'Decided in the moment'],
      },
      q_recharge: {
        label: 'You recharge by…',
        options: ['Time on your own', 'Being around people'],
      },
      q_drawn: {
        label: 'You’re more drawn to…',
        options: ['A bold new idea', 'A proven, reliable method'],
      },
      q_space: {
        label: 'Your space tends to be…',
        options: ['Minimal and tidy', 'Full of things you love'],
      },
      q_decide: {
        label: 'When you decide, you trust…',
        options: ['The logic and facts', 'Your gut and the people involved'],
      },
      q_trip: {
        label: 'A trip you’d choose…',
        options: ['A packed itinerary', 'Wandering with no plan'],
      },
    },
    assistant: {
      title: 'Working with the AI',
      description: 'How you’d like the assistant to show up for you.',
      communication: {
        label: 'How should the AI talk to you?',
        options: ['Concise & direct', 'Detailed & thorough', 'Casual & friendly', 'Formal', 'Encouraging', 'Challenge my ideas', 'Step by step', 'Use examples'],
      },
      extra: {
        label: 'Anything else',
        placeholder: 'Optional — anything else that would help the AI understand you',
      },
    },
  },
}
