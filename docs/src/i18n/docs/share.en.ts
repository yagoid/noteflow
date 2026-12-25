// English copy for /share, the page an invite link of a shared note opens (source of truth for the
// shape: `ShareContent = typeof shareEn`, see share.es.ts). The reader may not know NoteFlow. The
// page can't know the note's title nor who invites: never write as if it did. App labels:
// src/i18n/en/shared.ts and sidebar.ts of the app. %DOWNLOAD_URL%, %HOME_URL%, %MORE_URL% and
// %PRIVACY_URL% are filled in SharePage.astro.
export const shareEn = {
  meta: { open: 'Invitation to a shared note — NoteFlow', early: 'Shared notes aren’t out yet — NoteFlow' },
  langSwitch: { label: 'Español', aria: 'Ver en español' },
  copy: {
    label: 'Copy link',
    done: 'Copied. Paste it in NoteFlow.',
    failed: 'The browser didn’t let us copy it. Copy this page’s address instead, all of it.',
  },
  // Only on Android. `unopened` shows when the page is still in view two seconds after pressing it.
  openApp: {
    label: 'Open in NoteFlow',
    unopened: 'Didn’t it open? Copy the link and paste it in NoteFlow. The steps are just below.',
  },
  // Without JavaScript the page can't tell whether there is an invitation, nor copy it.
  noScript: 'Copy this page’s address from the browser bar, all of it: the invitation is what comes after the <code>#</code>.',

  // The switch is on (src/lib/sharedNotes.ts).
  open: {
    description: 'Someone invites you to a shared note. You open it in NoteFlow, a free notes app for Windows and Linux.',
    title: 'You’re invited to a shared note',
    titleNoScript: 'Open a shared note',
    lede: 'You read it, and edit it if they let you, in <strong>NoteFlow</strong>, a free notes app for Windows and Linux. It doesn’t open in the browser.',
    steps: [
      'Open NoteFlow on your computer. Don’t have it? <a href="%DOWNLOAD_URL%">Download it</a>, it’s free.',
      '<strong>Right-click</strong> the <kbd>+</kbd> button and choose <strong>Open shared note…</strong>',
      'Paste the link. You’ll see who invites you and to which note before you join.',
    ],
    facts: [
      '<strong>Joining is free.</strong> All you need is a NoteFlow account, which you create with your email, and an invitation from someone with NoteFlow Cloud. They’re the only one who needs the plan: you don’t pay anything.',
      'Don’t see <strong>Open shared note…</strong>? Update NoteFlow.',
      'On your phone? In the Android app, <strong>Open shared note…</strong> is in the <kbd>⋯</kbd> menu below the list of notes.',
      'The link expires 7 days after it was created. Whoever has it can join, so don’t pass it on.',
    ],
    more: '<a href="%MORE_URL%">How shared notes work</a>',
  },

  // The switch is off: only the accounts testing the feature can use a link.
  early: {
    description: 'This link is an invitation to a shared note, something NoteFlow is still testing.',
    title: 'Shared notes aren’t out yet',
    titleNoScript: 'Shared notes aren’t out yet',
    lede: 'This link is for a shared note in <strong>NoteFlow</strong>, a notes app for Windows and Linux. We’re still testing them with a few people, and the version you can download today can’t open them.',
    testers: 'Are you testing them?',
    steps: [
      'Open NoteFlow and <strong>right-click</strong> the <kbd>+</kbd> button.',
      'Choose <strong>Open shared note…</strong> and paste the link.',
    ],
    facts: [
      '<strong>Joining is free.</strong> All you need is a NoteFlow account, which you create with your email, and an invitation from someone with NoteFlow Cloud. They’re the only one who needs the plan: you don’t pay anything.',
      'In the Android app, <strong>Open shared note…</strong> is in the <kbd>⋯</kbd> menu below the list of notes.',
      'If that option isn’t there, your NoteFlow can’t open the link, and updating it won’t help for now.',
      'Links expire after 7 days: you’ll need a new one when shared notes are out.',
    ],
    more: '<a href="%HOME_URL%">What NoteFlow is</a>',
  },

  none: {
    title: 'There’s no invitation in this link',
    text: 'An invitation ends in <code>#</code> and a long code, and this address has none. It was probably cut when it was copied: go back to the message and copy it whole, or ask for it again.',
  },
  broken: {
    title: 'This invitation is incomplete',
    text: 'The code after the <code>#</code> isn’t right: part of it is missing, or something was added. Go back to the message and copy the whole link, or ask for a new one.',
  },
  home: '<a href="%HOME_URL%">What NoteFlow is</a>',
  privacy: 'This page doesn’t send or save the invitation, and it can’t see the note. <a href="%PRIVACY_URL%">Privacy</a>',
};

export type ShareContent = typeof shareEn;
