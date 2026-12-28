// English copy for the /claude docs page — how to connect NoteFlow to Claude (source of truth for the shape:
// `ClaudeContent = typeof claudeEn`, see claude.es.ts). It is the help page of the connector for AI apps: what it
// says about permissions and data has to match /privacy (section 4), /terms and oauth-consent.en.ts, in the same words.
// Strings with inline HTML are rendered with `set:html` in ClaudePage.astro, which fills %PRIVACY_URL%, %APPS_URL%,
// %PRICING_URL% and %ISSUES_URL%. The connector's address is not written here: ClaudePage.astro has it.
export const claudeEn = {
  meta: {
    title: 'Connect NoteFlow to Claude — NoteFlow',
    description:
      'How to connect your NoteFlow Cloud notes to Claude: what you need, the steps, what Claude can and can’t do, examples and fixes for common problems.',
  },

  hero: {
    kicker: 'NoteFlow · Claude',
    h1: 'NoteFlow<br />in Claude.',
    tagline: 'Connect your NoteFlow Cloud notes to Claude, so it can read them and, if you allow it, edit them.',
  },

  toc: [
    { id: 'what', label: 'What it’s for' },
    { id: 'connect', label: 'Connect' },
    { id: 'examples', label: 'Examples' },
    { id: 'can-do', label: 'What it can do' },
    { id: 'data', label: 'Your data' },
    { id: 'disconnect', label: 'Change or disconnect' },
    { id: 'problems', label: 'Problems' },
  ],

  what: {
    title: 'What it’s for',
    intro: 'NoteFlow’s connector lets Claude use the notes you keep in NoteFlow Cloud. You ask in a conversation, and Claude finds the note, reads it or writes in it. It’s optional, and you choose whether Claude can only read or also edit.',
    needsTitle: 'What you need',
    needs: [
      'A NoteFlow account with an active <a href="%PRICING_URL%">Cloud plan</a>.',
      '<strong>Standard</strong> encryption. With <strong>Private</strong> encryption it doesn’t work, because NoteFlow can’t read your notes.',
      'Your notes synced with NoteFlow Cloud. Claude doesn’t see the ones that are only on your device.',
      'A Claude account.',
    ],
  },

  connect: {
    title: 'Connect',
    manualTitle: 'If you can’t find it',
    manual: 'You can also add it by hand: in <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener">claude.ai/customize/connectors</a>, add a custom connector and paste this address. Claude’s free plan allows only one custom connector.',
    addressTitle: 'connector address',
    addressNote: '<strong>This is the only official address.</strong> Don’t add a different one in NoteFlow’s name: whoever is behind it could get access to your notes.',
    steps: [
      'Open <a href="https://claude.ai/directory/connectors/noteflow" target="_blank" rel="noopener">NoteFlow in Claude’s directory</a>, or search for it there by name.',
      'Add it and select <strong>Connect</strong>. NoteFlow’s page opens.',
      'Type your NoteFlow account’s email, then the code we send you.',
      'Choose <strong>Read only</strong> or <strong>Read and edit</strong>.',
      'Select <strong>Allow</strong>. You go back to Claude, with NoteFlow connected.',
    ],
    after: 'After that, it also works in Claude’s mobile and desktop apps.',
  },

  examples: {
    title: 'Examples',
    intro: 'Write to Claude as you normally would. If it doesn’t use your notes, mention NoteFlow.',
    items: [
      {
        title: 'Find something',
        prompt: 'Look in my NoteFlow notes for what I wrote about the trip to Porto.',
        result: 'Claude searches your notes, reads the ones that match and answers with what they say. <strong>Read only</strong> is enough.',
      },
      {
        title: 'Save something in a new note',
        prompt: 'Make me a meal plan for this week and save it in NoteFlow, in a new note called “Weekly menu”.',
        result: 'Claude writes the plan and creates the note. It needs <strong>Read and edit</strong>.',
      },
      {
        title: 'Update a list',
        prompt: 'In my NoteFlow shopping list, add “Buy milk” and tick “Bread”.',
        result: 'Claude finds the list, adds one task and ticks the other. It needs <strong>Read and edit</strong>.',
      },
    ],
  },

  canDo: {
    title: 'What it can and can’t do',
    readTitle: 'With “Read only”',
    read: [
      'See the list of your notes.',
      'Search them, archived ones included. It finds the ones with every word, not similar ideas.',
      'Read whole notes or just one section.',
    ],
    editTitle: 'With “Read and edit”, also',
    edit: [
      'Create notes and add sections.',
      'Add text or tasks to a section.',
      'Replace one piece of text with another.',
      'Tick and untick tasks.',
    ],
    cannotTitle: 'What it can’t do',
    cannot: [
      'Delete notes or sections.',
      'Add images.',
      'Hand tasks to agents.',
    ],
    unseenTitle: 'What it doesn’t see',
    unseen: [
      'Sections marked “Hide from AI”.',
      'The content of encrypted notes.',
      'Images.',
      'Shared notes.',
    ],
  },

  data: {
    title: 'What happens to your data',
    paragraphs: [
      'When Claude asks for something, <strong>NoteFlow’s server decrypts</strong> the notes needed to answer and sends the result to <strong>Anthropic</strong>, the company behind Claude. Anthropic also receives the email address of your NoteFlow account. From there on, Anthropic’s terms apply. The details are in our <a href="%PRIVACY_URL%">privacy policy</a>.',
      'Claude can make mistakes when it edits, so review its changes. For up to 30 days you can go back to an earlier version, from the version history in the NoteFlow app.',
    ],
  },

  disconnect: {
    title: 'Change what it can do, or disconnect it',
    paragraphs: [
      'Open <a href="%APPS_URL%">the page of connected AI apps</a> and sign in with your NoteFlow account. There you see what each app can do, and you can disconnect it.',
      'To switch between <strong>Read only</strong> and <strong>Read and edit</strong>, disconnect Claude on that page and connect NoteFlow again from Claude.',
      'Once disconnected, Claude can no longer read or edit your notes, but it can keep what it already read.',
    ],
  },

  problems: {
    title: 'If something doesn’t work',
    items: [
      {
        title: 'The code doesn’t arrive',
        html: 'Look in your spam folder. Check that you typed the email of your NoteFlow account: in the app, it’s in Settings → Account.',
      },
      {
        title: 'You don’t have the Cloud plan',
        html: 'The connector only works with an active Cloud plan. See <a href="%PRICING_URL%">what it includes</a>.',
      },
      {
        title: 'You use Private encryption',
        html: 'The connector doesn’t work with Private encryption, because NoteFlow can’t read your notes. It needs Standard encryption.',
      },
      {
        title: 'Your notes don’t show up',
        html: 'Check that they’re synced with NoteFlow Cloud, and that you connected Claude with the same NoteFlow account you use in the app. If only some are missing, look at <a href="#can-do">what Claude doesn’t see</a>.',
      },
      {
        title: 'Claude can’t edit',
        html: 'You probably chose “Read only”. <a href="#disconnect">Disconnect it and connect again</a>, and choose “Read and edit”.',
      },
      {
        title: 'You had already added it by hand',
        html: 'It still works, and you don’t have to do anything. If you also add it from the directory, it may show up twice: remove the one you added by hand in Claude.',
      },
    ],
    support: 'Still not working? Tell us on <a href="%ISSUES_URL%" target="_blank" rel="noopener">GitHub</a>. Anyone can read what you post there, so don’t include private notes or codes.',
  },
};

export type ClaudeContent = typeof claudeEn;
