// Top window bar (TitleBar) + the crash fallback bar (ErrorBoundary): window
// controls, brain toggle, update button, and the sync button + its hover status
// card (SyncStatusButton — routed to whichever backend is live: GitHub Sync or
// NoteFlow Cloud).
export const titleBar = {
  // Window controls (shared with the error fallback).
  settings: 'Settings',
  minimize: 'Minimize',
  maximize: 'Maximize',
  close: 'Close (hides to tray)',
  closeShort: 'Close',

  // Brain toggle.
  openBrain: 'Open brain view',
  closeBrain: 'Close brain view',
  // The same button when the brain view opens on its agents view (agent tasks on, Agents mode):
  // its words (lowercase, like the literal "brain" it replaces) and its tooltips.
  agentsLabel: 'agents',
  openAgents: 'Open agents view',
  closeAgents: 'Close agents view',
  // The same button while some agent task is running, in any note ({count} = how many): its border runs.
  agentsRunning: { one: '{count} agent task running', other: '{count} agent tasks running' },

  // Update button.
  installing: 'Installing… NoteFlow will restart',
  downloading: 'Downloading... {progress}',
  updateAvailable: 'Update available: v{version}',

  // Sync button: aria-label summary + the hover status card (SyncStatusCard).
  // The button routes to whichever provider is active (GitHub or NoteFlow Cloud).
  sync: {
    ariaLabel: '{backend} sync — {status}',
    // Same, plus what a click does (the card no longer shows it).
    ariaLabelWithHint: '{backend} sync — {status}. {hint}',
    backendGithub: 'GitHub',
    backendCloud: 'NoteFlow Cloud',
    // Status pill.
    statusSynced: 'Synced',
    statusUploading: 'Uploading',
    statusSyncing: 'Syncing',
    statusError: 'Error',
    statusLocked: 'Locked',
    statusBlocked: 'Blocked',
    statusPending: 'Pending',
    // Local changes the backend doesn't have yet (e.g. pushes that failed offline).
    statusUnsynced: 'Not uploaded',
    // The notes dir came from another remote: nothing syncs until the user chooses.
    statusChoice: 'Action needed',
    // Data rows.
    lastSync: 'Last sync',
    never: 'Never',
    justNow: 'just now',
    minutesAgo: '{count} min ago',
    hoursAgo: '{count} h ago',
    daysAgo: { one: '{count} day ago', other: '{count} days ago' },
    pendingUploads: 'Pending uploads',
    pendingNone: 'None',
    files: { one: '{count} file', other: '{count} files' },
    // Activity chart (this session's syncs, newest on the right).
    chartLabel: 'Sync activity',
    barTitle: '{time} · {files}',
    barTitleFailed: '{time} · {files} · failed',
    noActivity: 'No activity yet',
    lastSyncs: { one: 'last sync', other: 'last {count} syncs' },
    filesToday: { one: '{count} file today', other: '{count} files today' },
    // Blocked first pull (shown above the error message, if any).
    blockedNotice: 'Changes won’t upload until a sync succeeds.',
    // 'choice' state: card notice + its button (opens OriginChoiceDialog).
    choiceNotice: 'Sync is paused: the notes on this device came from {previous}, not {next}. Choose how to continue.',
    choiceAction: 'Choose…',
    // 'unsynced' state: some local changes haven't reached the backend yet.
    unsyncedNotice: 'Some local changes haven’t been uploaded yet. Click to sync now, or they’ll go up on the next automatic sync.',
    // The pull (NoteFlow Cloud or GitHub) kept local edits that conflicted with
    // changes from another device as new notes (conflict copies): card notice
    // (+ the copies' titles), the button's aria-label addition, the "+N more"
    // line and the dismiss action.
    conflictCopiesNotice: {
      one: 'Your edits to {count} note conflicted with changes made on another device and were kept as a conflict copy:',
      other: 'Your edits to {count} notes conflicted with changes made on another device and were kept as conflict copies:',
    },
    conflictCopiesAria: { one: '{count} conflict copy created', other: '{count} conflict copies created' },
    // A note was encrypted here while another device edited it: that edit is kept
    // as a note of its own, which is NOT encrypted.
    unencryptedCopiesNotice: {
      one: '{count} edit made on another device to a note you encrypted here was kept as a separate note. That copy is NOT encrypted:',
      other: '{count} edits made on another device to notes you encrypted here were kept as separate notes. Those copies are NOT encrypted:',
    },
    unencryptedCopiesAria: { one: '{count} unencrypted copy created', other: '{count} unencrypted copies created' },
    conflictCopiesMore: '+{count} more',
    conflictCopiesDismiss: 'Dismiss',
    // The pull (NoteFlow Cloud or GitHub) merged a note both devices changed on the same
    // lines: both versions stay in the note between ⚠️ markers (no copy). Card
    // notice (+ the notes' titles) and the button's aria-label addition; it
    // shares "+N more" and the dismiss action with the conflict copies.
    conflictMergesNotice: {
      one: '{count} note was changed on the same lines here and on another device. Both versions were kept in the note — look for the ⚠️ markers:',
      other: '{count} notes were changed on the same lines here and on another device. Both versions were kept in each note — look for the ⚠️ markers:',
    },
    conflictMergesAria: { one: '{count} note merged with conflicts', other: '{count} notes merged with conflicts' },
    // Footer icons (tooltips).
    encryptionTooltip: 'Encryption: {mode}',
    encryptionStandard: 'Standard',
    encryptionPrivate: 'Private (E2EE)',
    realtimeTooltip: 'Real-time: {state}',
    realtimeConnected: 'Connected',
    realtimeDisconnected: 'Disconnected',
    autoSyncEvery: 'Auto-sync every {minutes} min',
    autoSyncEverySeconds: 'Auto-sync every {seconds} s',
    openSettings: 'Sync settings',
    // What a click on the titlebar button does (in its aria-label).
    clickToSync: 'Click to sync now',
    clickToRetry: 'Click to retry',
    unlockHint: 'Unlock in Settings → Sync',
    choiceHint: 'Click to choose what to do with your notes',
  },

  // Crash fallback (ErrorBoundary).
  errorTitle: 'Something went wrong',
  errorBody: 'An unexpected error broke this view. Your notes are safe on disk. Try reloading the window.',
  reload: 'Reload',
}
