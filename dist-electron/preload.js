"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
function pillSizeToDip({ width, height, slot }) {
    const zoom = electron_1.webFrame.getZoomFactor();
    return { width: Math.ceil(width * zoom), height: Math.round(height * zoom), slot: Math.round(slot * zoom) };
}
const api = {
    // Identification
    windowId: () => electron_1.ipcRenderer.sendSync('window:get-id'),
    // Platform — lets the renderer adapt shortcut labels (⌘ vs Ctrl), etc.
    platform: process.platform,
    // Real hardware info from the Node side (os module). Read synchronously from the
    // main process at preload load so the renderer can access it without async IPC: the
    // Brain store needs it at import time to decide 2D vs 3D. It must come from main
    // because the preload runs sandboxed (Electron 35 default) and node:os is not
    // available there. The browser's navigator.hardwareConcurrency (logical threads)
    // and navigator.deviceMemory (coarse, power-of-two, capped ~8) are too blunt to spot
    // low-power laptop chips; os.cpus() exposes the CPU model (with base clock) and
    // os.totalmem() the real RAM.
    hardware: electron_1.ipcRenderer.sendSync('app:get-hardware'),
    // Name of the user's home folder (basename of ~), static: read once here so the sidebar
    // footer's identity line needs no IPC round-trip.
    systemUserName: electron_1.ipcRenderer.sendSync('app:get-user-name'),
    // GPU acceleration as main sees it (electron/gpuStatus.ts): the brain shows its 2D view while
    // WebGL runs in software. The event fires only when it changes (a GPU crash, the fallback).
    getGpuStatus: () => electron_1.ipcRenderer.invoke('gpu:get-status'),
    onGpuStatusChanged: (callback) => {
        const wrapper = (_event, status) => callback(status);
        electron_1.ipcRenderer.on('gpu:status-changed', wrapper);
        return () => electron_1.ipcRenderer.removeListener('gpu:status-changed', wrapper);
    },
    // Quit for real and start NoteFlow again (e.g. to get the GPU back).
    relaunchApp: () => electron_1.ipcRenderer.invoke('app:relaunch'),
    // File system (folder-per-note: one dir per note, one .md per section)
    readAllNotes: () => electron_1.ipcRenderer.invoke('fs:read-all-notes'),
    readNoteDir: (dir) => electron_1.ipcRenderer.invoke('fs:read-note-dir', dir),
    writeNote: (payload) => electron_1.ipcRenderer.invoke('fs:write-note', payload),
    deleteNote: (dir) => electron_1.ipcRenderer.invoke('fs:delete-note', dir),
    getNotesDir: () => electron_1.ipcRenderer.invoke('fs:notes-dir'),
    openNotesFolder: () => electron_1.ipcRenderer.invoke('app:open-notes-folder'),
    chooseNotesDir: () => electron_1.ipcRenderer.invoke('app:choose-notes-dir'),
    // Linked notes (external text files edited in place — electron/linkedNotes.ts). Main only
    // writes to files in its registry (by id); paths are validated there.
    linkedList: () => electron_1.ipcRenderer.invoke('linked:list'),
    linkedGet: (idOrPath) => electron_1.ipcRenderer.invoke('linked:get', idOrPath),
    linkedPickFiles: (opts) => electron_1.ipcRenderer.invoke('linked:pick-files', opts),
    linkedLink: (paths) => electron_1.ipcRenderer.invoke('linked:link', paths),
    linkedRelocate: (id, newPath) => electron_1.ipcRenderer.invoke('linked:relocate', id, newPath),
    linkedUnlink: (id) => electron_1.ipcRenderer.invoke('linked:unlink', id),
    linkedUpdateMeta: (id, patch) => electron_1.ipcRenderer.invoke('linked:update-meta', id, patch),
    linkedWrite: (id, body, baseHash) => electron_1.ipcRenderer.invoke('linked:write', id, body, baseHash),
    linkedSaveAsset: (id, name, mime, data) => electron_1.ipcRenderer.invoke('linked:save-asset', id, name, mime, data),
    linkedShowInFolder: (id) => electron_1.ipcRenderer.invoke('linked:show-in-folder', id),
    linkedRecheck: () => electron_1.ipcRenderer.invoke('linked:recheck'),
    // A relative image of a linked note as a data URI (copying it into a regular note), or null.
    linkedAssetDataUri: (id, src) => electron_1.ipcRenderer.invoke('linked:asset-data-uri', id, src),
    // Unwritten edits kept in userData across restarts (null = in sync again).
    linkedSetDraft: (id, draft) => electron_1.ipcRenderer.invoke('linked:set-draft', id, draft),
    // "Open with NoteFlow": files main linked from the OS (as transient notes) for the main window
    // to open, and .noteflow exports it read for the window to import — taken once —, keeping a transient note, and discarding one the window closed (main
    // refuses if it has unwritten edits or a sticky / section window shows it).
    linkedTakeOpenRequests: () => electron_1.ipcRenderer.invoke('linked:take-open-requests'),
    linkedKeep: (id) => electron_1.ipcRenderer.invoke('linked:keep', id),
    linkedDiscardTransient: (id) => electron_1.ipcRenderer.invoke('linked:discard-transient', id),
    onLinkedOpenRequested: (cb) => {
        const wrapper = () => cb();
        electron_1.ipcRenderer.on('linked:open-requested', wrapper);
        return () => electron_1.ipcRenderer.removeListener('linked:open-requested', wrapper);
    },
    onLinkedTransientReleased: (cb) => {
        const wrapper = (_event, noteId) => { if (typeof noteId === 'string')
            cb(noteId); };
        electron_1.ipcRenderer.on('linked:transient-released', wrapper);
        return () => electron_1.ipcRenderer.removeListener('linked:transient-released', wrapper);
    },
    // Absolute path of a File dropped from the OS (File.path is gone since Electron 32).
    getPathForFile: (file) => {
        try {
            return electron_1.webUtils.getPathForFile(file);
        }
        catch {
            return '';
        }
    },
    // Settings
    getTheme: () => electron_1.ipcRenderer.sendSync('settings:get-theme'),
    setTheme: (id) => electron_1.ipcRenderer.send('settings:set-theme', id),
    // "UI text size": native Chromium zoom for this window (see
    // `.agents/context/desktop/themes.md` § "UI text size (zoom global nativo)"). It is per window and not
    // persisted, so the renderer re-applies it on every load (themeStore.initTheme), which
    // also overrides any stale host-level zoom Chromium may have persisted.
    setUiZoom: (factor) => {
        if (Number.isFinite(factor) && factor > 0)
            electron_1.webFrame.setZoomFactor(factor);
    },
    getUiZoom: () => electron_1.webFrame.getZoomFactor(),
    // Synced UI settings (ui-settings.json). Sync read on purpose: initTheme()
    // needs it before the first paint to avoid a theme flash.
    getUiSettings: () => electron_1.ipcRenderer.sendSync('ui-settings:get'),
    // Partial patch — main merges it over what is on disk (see ui-settings:set).
    setUiSettings: (patch) => electron_1.ipcRenderer.invoke('ui-settings:set', patch),
    getLanguage: () => electron_1.ipcRenderer.sendSync('settings:get-language'),
    setLanguage: (setting) => electron_1.ipcRenderer.send('settings:set-language', setting),
    onLanguageChanged: (callback) => {
        const wrapper = (_event, setting) => callback(setting);
        electron_1.ipcRenderer.on('language-changed', wrapper);
        return () => electron_1.ipcRenderer.removeListener('language-changed', wrapper);
    },
    getLoginItem: () => electron_1.ipcRenderer.invoke('app:get-login-item'),
    setLoginItem: (enabled) => electron_1.ipcRenderer.invoke('app:set-login-item', enabled),
    getSkillSync: () => electron_1.ipcRenderer.invoke('app:get-skill-sync'),
    setSkillSync: (enabled) => electron_1.ipcRenderer.invoke('app:set-skill-sync', enabled),
    getStartupStickies: () => electron_1.ipcRenderer.invoke('settings:get-startup-stickies'),
    setStartupStickies: (stickies) => electron_1.ipcRenderer.invoke('settings:set-startup-stickies', stickies),
    // "What's new" tour: slide ids already shown on this device (settings.json →
    // whatsNewSeen) + whether the startup popup is disabled (NOTEFLOW_DISABLE_WHATS_NEW=1).
    getWhatsNewSeen: () => electron_1.ipcRenderer.invoke('whats-new:get-seen'),
    // Union with the stored list; resolves to the updated list.
    markWhatsNewSeen: (ids) => electron_1.ipcRenderer.invoke('whats-new:mark-seen', ids),
    getUiState: () => electron_1.ipcRenderer.invoke('settings:get-ui-state'),
    setUiState: (patch) => electron_1.ipcRenderer.invoke('settings:set-ui-state', patch),
    getGroups: () => electron_1.ipcRenderer.invoke('groups:get'),
    setGroups: (groups) => electron_1.ipcRenderer.invoke('groups:set', groups),
    getFolders: () => electron_1.ipcRenderer.invoke('folders:get'),
    setFolders: (folders) => electron_1.ipcRenderer.invoke('folders:set', folders),
    getSectionTagColors: () => electron_1.ipcRenderer.invoke('section-colors:get'),
    setSectionTagColors: (colors) => electron_1.ipcRenderer.invoke('section-colors:set', colors),
    getNoteOrder: () => electron_1.ipcRenderer.invoke('note-order:get'),
    setNoteOrder: (order) => electron_1.ipcRenderer.invoke('note-order:set', order),
    onGroupsUpdated: (callback) => {
        const wrapper = () => callback();
        electron_1.ipcRenderer.on('groups-updated', wrapper);
        return () => electron_1.ipcRenderer.removeListener('groups-updated', wrapper);
    },
    getTemplates: () => electron_1.ipcRenderer.invoke('templates:get'),
    setTemplates: (templates) => electron_1.ipcRenderer.invoke('templates:set', templates),
    getSnippets: () => electron_1.ipcRenderer.invoke('snippets:get'),
    setSnippets: (snippets) => electron_1.ipcRenderer.invoke('snippets:set', snippets),
    onSnippetsUpdated: (callback) => {
        const wrapper = () => callback();
        electron_1.ipcRenderer.on('snippets-updated', wrapper);
        return () => electron_1.ipcRenderer.removeListener('snippets-updated', wrapper);
    },
    // Window controls
    openSticky: (noteId, sectionId) => electron_1.ipcRenderer.send('window:open-sticky', noteId, sectionId),
    // Editor-only window for one section (focuses an existing window already on it).
    // `nearCursor`: opened where the pointer is (a note dropped outside the window).
    openSectionWindow: (noteId, sectionId, opts) => electron_1.ipcRenderer.send('window:open-section-window', noteId, sectionId, opts?.nearCursor === true),
    // A section window reports the section it's on, so re-opening it focuses this window.
    setSectionWindowTarget: (noteId, sectionId) => electron_1.ipcRenderer.send('window:section-window-target', noteId, sectionId),
    // Cut / copy / paste where the focus is, as the keyboard shortcut does.
    editCommand: (command) => electron_1.ipcRenderer.send('edit:command', command),
    // Client (CSS) coordinates of the image; main's are unzoomed.
    copyImageAt: (x, y) => electron_1.ipcRenderer.send('edit:copy-image-at', x * electron_1.webFrame.getZoomFactor(), y * electron_1.webFrame.getZoomFactor()),
    // Spell check (Chromium's checker; switch and dictionaries in settings.json, per device).
    spellcheckGet: () => electron_1.ipcRenderer.invoke('spellcheck:get'),
    spellcheckSet: (patch) => electron_1.ipcRenderer.invoke('spellcheck:set', patch),
    onSpellcheckChanged: (cb) => {
        const wrapper = (_event, status) => cb(status);
        electron_1.ipcRenderer.on('spellcheck:changed', wrapper);
        return () => electron_1.ipcRenderer.removeListener('spellcheck:changed', wrapper);
    },
    // Main's answer to each right click the page didn't cancel: the misspelled word there, if any.
    // x / y: where the click was, in the page's CSS pixels (main's are zoomed), to pair it with its click.
    onSpellcheckContext: (cb) => {
        const wrapper = (_event, s) => {
            const zoom = electron_1.webFrame.getZoomFactor();
            cb({ word: s.word, suggestions: s.suggestions, x: s.x / zoom, y: s.y / zoom });
        };
        electron_1.ipcRenderer.on('spellcheck:context', wrapper);
        return () => electron_1.ipcRenderer.removeListener('spellcheck:context', wrapper);
    },
    spellcheckAddWord: (word) => electron_1.ipcRenderer.send('spellcheck:add-word', word),
    // Replaces the misspelled word at the focused field's selection.
    spellcheckReplace: (text) => electron_1.ipcRenderer.send('spellcheck:replace', text),
    minimize: () => electron_1.ipcRenderer.send('window:minimize'),
    maximize: () => electron_1.ipcRenderer.send('window:maximize'),
    close: () => electron_1.ipcRenderer.send('window:close'),
    setSize: (w, h, minW, minH) => electron_1.ipcRenderer.send('window:set-size', w, h, minW, minH),
    setAlwaysOnTop: (flag) => electron_1.ipcRenderer.send('window:set-always-on-top', flag),
    // Sticky windows. Pill sizes are CSS px here, DIPs in main (the UI text size is a zoom).
    foldToCorner: (size) => electron_1.ipcRenderer.send('window:fold-to-corner', pillSizeToDip(size)),
    unfold: () => electron_1.ipcRenderer.send('window:unfold'),
    stickyPillSize: (size, ready) => electron_1.ipcRenderer.send('window:sticky-pill-size', pillSizeToDip(size), ready),
    stickyPillExpand: (expanded) => electron_1.ipcRenderer.send('window:sticky-pill-expand', expanded),
    onStickyPillLayout: (callback) => {
        const wrapper = (_event, layout) => callback(layout);
        electron_1.ipcRenderer.on('sticky-pill-layout', wrapper);
        return () => electron_1.ipcRenderer.removeListener('sticky-pill-layout', wrapper);
    },
    onStickyPillLeft: (callback) => {
        const wrapper = () => callback();
        electron_1.ipcRenderer.on('sticky-pill-left', wrapper);
        return () => electron_1.ipcRenderer.removeListener('sticky-pill-left', wrapper);
    },
    stickyDrag: (dragging, point) => electron_1.ipcRenderer.send('window:sticky-drag', dragging, point),
    stickyBackground: (color) => electron_1.ipcRenderer.send('window:sticky-background', color),
    stickyOpacity: (opacity) => electron_1.ipcRenderer.send('window:sticky-opacity', opacity),
    // Updates
    getAppVersion: () => electron_1.ipcRenderer.invoke('app:get-version'),
    // 'store' = Microsoft Store package (updates and login item belong to Windows).
    getDistribution: () => electron_1.ipcRenderer.invoke('app:get-distribution'),
    // error: the check itself failed (offline/timeout/bad answer) — not "up to date".
    checkUpdate: () => electron_1.ipcRenderer.invoke('app:check-update'),
    openUrl: (url) => electron_1.ipcRenderer.invoke('app:open-url', url),
    downloadAndInstall: (url) => electron_1.ipcRenderer.invoke('app:download-and-install', url),
    // In-app feedback (Settings → About). Main validates the payload and adds the
    // diagnostics itself (only when includeDiagnostics is true); no account needed.
    sendFeedback: (payload) => electron_1.ipcRenderer.invoke('feedback:send', payload),
    onUpdateProgress: (callback) => {
        const wrapper = (_event, percent) => callback(percent);
        electron_1.ipcRenderer.on('update:download-progress', wrapper);
        return () => electron_1.ipcRenderer.removeListener('update:download-progress', wrapper);
    },
    onUpdateInstalling: (callback) => {
        const wrapper = () => callback();
        electron_1.ipcRenderer.on('update:installing', wrapper);
        return () => electron_1.ipcRenderer.removeListener('update:installing', wrapper);
    },
    // Export / Import — .noteflow entries are v2 folder bundles { dir, files };
    // .md/.txt exports remain plain { filename, content } files.
    exportNotes: (entries, format, hint) => electron_1.ipcRenderer.invoke('notes:export', entries, format, hint),
    parseImportFile: () => electron_1.ipcRenderer.invoke('notes:parse-import-file'),
    parseExternalImport: (source, opts) => electron_1.ipcRenderer.invoke('notes:parse-external-import', source, opts),
    writeImportedNotes: (entries) => electron_1.ipcRenderer.invoke('notes:write-imported', entries),
    // GitHub Sync
    getSyncStatus: () => electron_1.ipcRenderer.invoke('sync:get-status'),
    // Clears the session notice of conflict copies made by the pull of either
    // backend, and of their merges with conflict markers (titlebar sync status card).
    dismissConflictCopies: () => electron_1.ipcRenderer.invoke('sync:dismiss-conflict-copies'),
    // Backend-tagged status of the LIVE sync provider (Cloud when enabled, else
    // GitHub, else 'none') — drives the titlebar sync button and its status card.
    getActiveSyncStatus: () => electron_1.ipcRenderer.invoke('sync:get-active-status'),
    initiateGitHubAuth: (repo) => electron_1.ipcRenderer.invoke('sync:initiate', repo),
    cancelGitHubAuth: () => electron_1.ipcRenderer.invoke('sync:cancel-auth'),
    disconnectGitHub: () => electron_1.ipcRenderer.invoke('sync:disconnect'),
    // The notes dir came from another remote than the connected repo: the user's
    // choice (merge / use only the repo's notes — local ones moved to a local
    // archive, never deleted / cancel = disconnect).
    // `key` = ActiveSyncStatus.originChoice.key of the choice on screen: main answers
    // 'not-pending' if the pending choice is no longer that one.
    resolveGithubOrigin: (choice, key) => electron_1.ipcRenderer.invoke('sync:resolve-origin', choice, 'github', key),
    // Same for NoteFlow Cloud (the notes came from another account): merge / use
    // only the account's notes (local ones archived; GitHub Sync disconnected if
    // connected) / cancel = Cloud sync off (still signed in, notes untouched).
    resolveCloudOrigin: (choice, key) => electron_1.ipcRenderer.invoke('sync:resolve-origin', choice, 'cloud', key),
    // Local archives of notes set aside by "use only the remote's notes" (userData/notes-archive).
    getNotesArchiveStatus: () => electron_1.ipcRenderer.invoke('sync:archives-status'),
    openNotesArchive: () => electron_1.ipcRenderer.invoke('sync:open-archives'),
    // Manual GitHub pull. Refused with error: 'cloud-enabled' while NoteFlow
    // Cloud owns the sync loop (nothing is pulled then).
    pullNotes: () => electron_1.ipcRenderer.invoke('sync:pull'),
    // Mirror local → repo (only available while NoteFlow Cloud is enabled; main
    // rejects it otherwise with error: 'cloud-required', and with
    // 'cloud-initial-pull-pending' until this device's Cloud initial pull is done).
    mirrorToGitHub: () => electron_1.ipcRenderer.invoke('sync:mirror-to-github'),
    // Manual sync routed to the LIVE backend (Cloud when enabled, else GitHub):
    // drains the backend's journal of pending uploads/deletions too, not just a pull.
    pullActiveNotes: () => electron_1.ipcRenderer.invoke('sync:pull-active'),
    // Settings → Sync → "Connect the CLI too" (electron/cliConnect.ts). Cloud:
    // the CLI's own login with an emailed code (to the app account's email);
    // GitHub: a copy of the app's token. Main picks the email/token.
    cliConnectGetStatus: () => electron_1.ipcRenderer.invoke('cli-connect:get-status'),
    cliConnectCloudSendCode: () => electron_1.ipcRenderer.invoke('cli-connect:cloud-send-code'),
    cliConnectCloudVerify: (code) => electron_1.ipcRenderer.invoke('cli-connect:cloud-verify', code),
    cliConnectCloudDisconnect: () => electron_1.ipcRenderer.invoke('cli-connect:cloud-disconnect'),
    cliConnectGithubConnect: () => electron_1.ipcRenderer.invoke('cli-connect:github-connect'),
    cliConnectGithubDisconnect: () => electron_1.ipcRenderer.invoke('cli-connect:github-disconnect'),
    onSyncAuthComplete: (cb) => {
        const wrapper = (_event, result) => cb(result);
        electron_1.ipcRenderer.on('sync-auth-complete', wrapper);
        return () => electron_1.ipcRenderer.removeListener('sync-auth-complete', wrapper);
    },
    onSyncPushState: (cb) => {
        const wrapper = (_event, state) => cb(state);
        electron_1.ipcRenderer.on('sync:push-state', wrapper);
        return () => electron_1.ipcRenderer.removeListener('sync:push-state', wrapper);
    },
    onSyncStatusChanged: (cb) => {
        const wrapper = () => cb();
        electron_1.ipcRenderer.on('sync:status-changed', wrapper);
        return () => electron_1.ipcRenderer.removeListener('sync:status-changed', wrapper);
    },
    // NoteFlow account (Supabase Auth + entitlements) — public status only,
    // tokens never cross this bridge.
    getAccountStatus: () => electron_1.ipcRenderer.invoke('account:get-status'),
    // Failures carry a machine-readable `errorCode` (see AccountErrorCode in
    // electron/account.ts) so the renderer can localize them; `error` is the
    // English fallback.
    accountRequestOtp: (email) => electron_1.ipcRenderer.invoke('account:request-otp', email),
    accountVerifyOtp: (email, code) => electron_1.ipcRenderer.invoke('account:verify-otp', email, code),
    accountSignOut: () => electron_1.ipcRenderer.invoke('account:sign-out'),
    // Permanently deletes the account server-side (Edge Function delete-account);
    // on success main signs out locally and switches NoteFlow Cloud off. Local
    // notes are never touched.
    accountDelete: () => electron_1.ipcRenderer.invoke('account:delete'),
    accountRefreshEntitlements: () => electron_1.ipcRenderer.invoke('account:refresh-entitlements'),
    // Opens the subscription checkout in the browser; the URL (with the user id)
    // is built in main so the id never crosses the bridge.
    accountOpenCheckout: (product) => electron_1.ipcRenderer.invoke('account:open-checkout', product),
    // Opens the Lemon Squeezy customer portal: the user's pre-signed link, or the
    // store's generic portal as fallback (`via` says which).
    accountOpenBillingPortal: () => electron_1.ipcRenderer.invoke('account:open-billing-portal'),
    // Upgrades the current AI / Cloud subscription to the Bundle (plan change of
    // the same Lemon Squeezy subscription, prorated — never a second one).
    accountUpgradeToBundle: () => electron_1.ipcRenderer.invoke('account:upgrade-to-bundle'),
    onAccountStatusChanged: (cb) => {
        const wrapper = (_event, status) => cb(status);
        electron_1.ipcRenderer.on('account:status-changed', wrapper);
        return () => electron_1.ipcRenderer.removeListener('account:status-changed', wrapper);
    },
    // NoteFlow Cloud (encrypted sync) — public status only; key material NEVER
    // crosses this bridge. The recovery code returned by cloudSetup /
    // cloudUpgradeE2ee is shown once and never persisted anywhere.
    getCloudStatus: () => electron_1.ipcRenderer.invoke('cloud:get-status'),
    cloudSetup: (passphrase) => electron_1.ipcRenderer.invoke('cloud:setup', passphrase),
    // Managed (standard) mode setup — no passphrase, no recovery code.
    cloudSetupManaged: () => electron_1.ipcRenderer.invoke('cloud:setup-managed'),
    // Managed → e2ee upgrade; returns the new recovery code ONCE.
    cloudUpgradeE2ee: (passphrase) => electron_1.ipcRenderer.invoke('cloud:upgrade-e2ee', passphrase),
    // e2ee → managed downgrade (explicit, UI-confirmed; passphrase + recovery
    // code stop working). Requires the keys to be unlocked.
    cloudDowngradeManaged: () => electron_1.ipcRenderer.invoke('cloud:downgrade-managed'),
    cloudUnlock: (secret) => electron_1.ipcRenderer.invoke('cloud:unlock', secret),
    // Silent managed unlock retry (the panel polls it while "Unlocking…" shows).
    cloudAutoUnlock: () => electron_1.ipcRenderer.invoke('cloud:auto-unlock'),
    // Best-effort re-read of the account's encryption mode (another device may
    // have switched it); main broadcasts cloud:status-changed when it changed.
    cloudRefreshKeysMode: () => electron_1.ipcRenderer.invoke('cloud:refresh-keys-mode'),
    cloudLock: () => electron_1.ipcRenderer.invoke('cloud:lock'),
    cloudEnable: () => electron_1.ipcRenderer.invoke('cloud:enable'),
    cloudDisable: () => electron_1.ipcRenderer.invoke('cloud:disable'),
    // Manual Cloud sync ("Sync now"): a full cycle — pull, then journal drain.
    cloudPull: () => electron_1.ipcRenderer.invoke('cloud:pull'),
    // Per-section version history (metadata + decrypted text — never keys nor
    // path_keys). Restoring = a normal edit from the renderer, after a snapshot.
    cloudListVersions: (target) => electron_1.ipcRenderer.invoke('cloud:versions-list', target),
    cloudGetVersion: (target, id) => electron_1.ipcRenderer.invoke('cloud:versions-get', target, id),
    // Before a restore: keeps the section's current content as one more version.
    cloudSnapshotVersion: (target) => electron_1.ipcRenderer.invoke('cloud:versions-snapshot', target),
    onCloudStatusChanged: (cb) => {
        const wrapper = (_event, status) => cb(status);
        electron_1.ipcRenderer.on('cloud:status-changed', wrapper);
        return () => electron_1.ipcRenderer.removeListener('cloud:status-changed', wrapper);
    },
    // Alarms
    scheduleAlarms: (alarms) => electron_1.ipcRenderer.send('alarms:schedule', alarms),
    // AI / Semantic index
    getAiSettings: () => electron_1.ipcRenderer.invoke('ai:get-settings'),
    setAiSettings: (patch) => electron_1.ipcRenderer.invoke('ai:set-settings', patch),
    aiRelated: (noteId, sectionId, k) => electron_1.ipcRenderer.invoke('ai:related', noteId, sectionId, k),
    aiSearch: (query, k) => electron_1.ipcRenderer.invoke('ai:search', query, k),
    aiGraph: () => electron_1.ipcRenderer.invoke('ai:graph'),
    aiReindexAll: () => electron_1.ipcRenderer.invoke('ai:reindex-all'),
    onAiReindexProgress: (cb) => {
        const wrapper = (_event, progress) => cb(progress);
        electron_1.ipcRenderer.on('ai:reindex-progress', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:reindex-progress', wrapper);
    },
    onAiIndexState: (cb) => {
        const wrapper = (_event, state) => cb(state);
        electron_1.ipcRenderer.on('ai:index-state', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:index-state', wrapper);
    },
    aiGetStale: () => electron_1.ipcRenderer.invoke('ai:get-stale'),
    onAiIndexStale: (cb) => {
        const wrapper = (_event, info) => cb(info);
        electron_1.ipcRenderer.on('ai:index-stale', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:index-stale', wrapper);
    },
    // AI / LLM provider (chat + second brain)
    // `preset` (optional, on these four): work on that preset's own config instead of the active
    // one — Settings → AI edits a source before activating it. Never switches the provider.
    aiLlmGetConfig: (preset) => electron_1.ipcRenderer.invoke('ai:llm-get-config', preset),
    aiLlmPresets: () => electron_1.ipcRenderer.invoke('ai:llm-presets'),
    aiChatGptAccounts: () => electron_1.ipcRenderer.invoke('ai:chatgpt-accounts'),
    aiLlmLinkSubscription: (id, connect, registration) => electron_1.ipcRenderer.invoke('ai:llm-link-subscription', id, connect, registration),
    aiLlmCancelSubscriptionLink: (id) => electron_1.ipcRenderer.invoke('ai:llm-cancel-subscription-link', id),
    // NoteFlow AI's model catalog changed (downloaded from the proxy) → re-pull the presets.
    onAiLlmPresetsChanged: (cb) => {
        const wrapper = () => cb();
        electron_1.ipcRenderer.on('ai:llm-presets-changed', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:llm-presets-changed', wrapper);
    },
    aiLlmSetConfig: (patch) => electron_1.ipcRenderer.invoke('ai:llm-set-config', patch),
    aiLlmListModels: (preset) => electron_1.ipcRenderer.invoke('ai:llm-list-models', preset),
    aiLlmTest: (preset) => electron_1.ipcRenderer.invoke('ai:llm-test', preset),
    // NoteFlow AI managed plan: monthly consumption (abstract units: only used/limit matters).
    // Null on any failure — the UI just hides the usage bar. `autocomplete` = the share inline
    // autocomplete may spend (absent with a proxy that doesn't report it yet).
    aiLlmUsage: () => electron_1.ipcRenderer.invoke('ai:llm-usage'),
    aiChatsLoad: () => electron_1.ipcRenderer.invoke('ai:chats-load'),
    aiChatsSave: (sessions) => electron_1.ipcRenderer.invoke('ai:chats-save', sessions),
    // Per-device activity log (userData/activity-log.json): ids of the notes the user
    // edited each local day, for the activity chart in Settings → General
    recordActivityEdit: (noteId) => electron_1.ipcRenderer.send('activity:record-edit', noteId),
    getActivityLog: () => electron_1.ipcRenderer.invoke('activity:get-log'),
    // `context` only from the editor sidebar / chat window (omitted = brain chat, RAG over every note)
    aiChat: (requestId, messages, context) => electron_1.ipcRenderer.invoke('ai:chat', context === undefined ? { requestId, messages } : { requestId, messages, context }),
    aiChatUndo: (toolCallId, force) => electron_1.ipcRenderer.invoke('ai:chat-undo', toolCallId, force === true),
    // Main asks the main window to write its pending editor saves before a chat turn reads notes
    onAiFlushEdits: (cb) => {
        const wrapper = (_event, token) => cb(token);
        electron_1.ipcRenderer.on('ai:flush-edits', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:flush-edits', wrapper);
    },
    aiFlushEditsDone: (token) => electron_1.ipcRenderer.send('ai:flush-edits-done', token),
    // Detached chat window (the conversation moves between the main window and it)
    aiChatWindowOpen: (handoff) => electron_1.ipcRenderer.invoke('ai:chat-window-open', handoff),
    aiChatWindowIsOpen: () => electron_1.ipcRenderer.invoke('ai:chat-window-is-open'),
    aiChatWindowFocus: () => electron_1.ipcRenderer.send('ai:chat-window-focus'),
    aiChatWindowRecall: () => electron_1.ipcRenderer.send('ai:chat-window-recall'),
    aiChatWindowSetEditorTarget: (target) => electron_1.ipcRenderer.send('ai:chat-window-editor-target', target),
    onAiChatWindowReturned: (cb) => {
        const wrapper = (_event, handoff) => cb(handoff);
        electron_1.ipcRenderer.on('ai:chat-window-returned', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:chat-window-returned', wrapper);
    },
    onAiChatWindowCommand: (cb) => {
        const wrapper = (_event, cmd) => cb(cmd);
        electron_1.ipcRenderer.on('ai:chat-window-command', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:chat-window-command', wrapper);
    },
    aiChatWindowGetState: () => electron_1.ipcRenderer.invoke('ai:chat-window-get-state'),
    onAiChatWindowEditorTarget: (cb) => {
        const wrapper = (_event, target) => cb(target);
        electron_1.ipcRenderer.on('ai:chat-window-editor-target', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:chat-window-editor-target', wrapper);
    },
    onAiChatWindowRequestClose: (cb) => {
        const wrapper = () => cb();
        electron_1.ipcRenderer.on('ai:chat-window-request-close', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:chat-window-request-close', wrapper);
    },
    aiChatWindowCommand: (cmd) => electron_1.ipcRenderer.send('ai:chat-window-command', cmd),
    aiChatWindowReturn: (handoff) => electron_1.ipcRenderer.send('ai:chat-window-return', handoff),
    aiChatWindowAsk: (prompt) => electron_1.ipcRenderer.send('ai:chat-window-ask', prompt),
    onAiChatWindowAsk: (cb) => {
        const wrapper = (_event, prompt) => cb(prompt);
        electron_1.ipcRenderer.on('ai:chat-window-ask', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:chat-window-ask', wrapper);
    },
    aiChatPickFiles: () => electron_1.ipcRenderer.invoke('ai:chat-pick-files'),
    aiChatRemoveFile: (id) => electron_1.ipcRenderer.invoke('ai:chat-remove-file', id),
    aiChatCancel: (requestId) => electron_1.ipcRenderer.send('ai:chat-cancel', requestId),
    // Inline AI autocomplete (ghost text, src/components/Editor/AiGhostText.ts). The switch is a
    // local setting; `available` = the account has a usable NoteFlow AI plan.
    aiAutocompleteGet: () => electron_1.ipcRenderer.invoke('ai:autocomplete-get'),
    aiAutocompleteSet: (enabled) => electron_1.ipcRenderer.invoke('ai:autocomplete-set', enabled),
    onAiAutocompleteChanged: (cb) => {
        const wrapper = (_event, status) => cb(status);
        electron_1.ipcRenderer.on('ai:autocomplete-changed', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:autocomplete-changed', wrapper);
    },
    // One suggestion: the text so far arrives by onAiCompletePartial, the final one as the result.
    aiComplete: (req) => electron_1.ipcRenderer.invoke('ai:complete', req),
    onAiCompletePartial: (cb) => {
        const wrapper = (_event, p) => cb(p);
        electron_1.ipcRenderer.on('ai:complete-partial', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:complete-partial', wrapper);
    },
    aiCompleteCancel: (requestId) => electron_1.ipcRenderer.send('ai:complete-cancel', requestId),
    aiChatConfirm: (toolCallId, approved) => electron_1.ipcRenderer.send('ai:chat-confirm', { toolCallId, approved }),
    onAiChatToolCall: (cb) => {
        const wrapper = (_event, p) => cb(p);
        electron_1.ipcRenderer.on('ai:chat-tool-call', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:chat-tool-call', wrapper);
    },
    onAiChatToolResult: (cb) => {
        const wrapper = (_event, p) => cb(p);
        electron_1.ipcRenderer.on('ai:chat-tool-result', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:chat-tool-result', wrapper);
    },
    onAiChatConfirmRequest: (cb) => {
        const wrapper = (_event, p) => cb(p);
        electron_1.ipcRenderer.on('ai:chat-confirm-request', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:chat-confirm-request', wrapper);
    },
    onAiChatDelta: (cb) => {
        const wrapper = (_event, p) => cb(p);
        electron_1.ipcRenderer.on('ai:chat-delta', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:chat-delta', wrapper);
    },
    onAiChatSources: (cb) => {
        const wrapper = (_event, p) => cb(p);
        electron_1.ipcRenderer.on('ai:chat-sources', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:chat-sources', wrapper);
    },
    onAiChatDone: (cb) => {
        const wrapper = (_event, p) => cb(p);
        electron_1.ipcRenderer.on('ai:chat-done', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:chat-done', wrapper);
    },
    onAiChatError: (cb) => {
        const wrapper = (_event, p) => cb(p);
        electron_1.ipcRenderer.on('ai:chat-error', wrapper);
        return () => electron_1.ipcRenderer.removeListener('ai:chat-error', wrapper);
    },
    aiProfilePickFiles: () => electron_1.ipcRenderer.invoke('ai:profile-pick-files'),
    aiProfileRemoveFile: (id) => electron_1.ipcRenderer.invoke('ai:profile-remove-file', id),
    aiProfileGenerate: (req) => electron_1.ipcRenderer.invoke('ai:profile-generate', req),
    aiProfileGetStatus: () => electron_1.ipcRenderer.invoke('ai:profile-get-status'),
    aiProfileSetCompleted: (noteId) => electron_1.ipcRenderer.invoke('ai:profile-set-completed', noteId),
    // Events from main → renderer
    onNewNote: (cb) => {
        electron_1.ipcRenderer.on('new-note', cb);
        return () => electron_1.ipcRenderer.removeListener('new-note', cb);
    },
    // Agent tasks (a note folder's reserved agent.md — electron/agentTasks.ts).
    agentTasksRead: (dirOrPath) => electron_1.ipcRenderer.invoke('agent-tasks:read', dirOrPath),
    // Opens the Claude Desktop session of task `id` (main reads it from agent.md and builds the link).
    agentTasksOpenSession: (dirOrPath, id) => electron_1.ipcRenderer.invoke('agent-tasks:open-session', dirOrPath, id),
    agentTasksDismiss: (dirOrPath, id) => electron_1.ipcRenderer.invoke('agent-tasks:dismiss', dirOrPath, id),
    agentTasksMaintain: (dirOrPath, liveIds) => electron_1.ipcRenderer.invoke('agent-tasks:maintain', dirOrPath, liveIds),
    agentTasksReconcile: (dirOrPath, id, release) => electron_1.ipcRenderer.invoke('agent-tasks:reconcile', dirOrPath, id, release),
    agentTasksNewId: (alsoTaken) => electron_1.ipcRenderer.invoke('agent-tasks:new-id', alsoTaken),
    agentTasksGetSettings: () => electron_1.ipcRenderer.invoke('agent-tasks:get-settings'),
    agentTasksSetSettings: (patch) => electron_1.ipcRenderer.invoke('agent-tasks:set-settings', patch),
    // Agent tasks → "Run" (electron/agentRunIo.ts). The page passes a note id, task ids and
    // text — never a command, a path or a link. A custom command / link of the settings only
    // runs after main's own native approval dialog; a folder is only set by main's folder dialog.
    agentRunInfo: () => electron_1.ipcRenderer.invoke('agent-run:info'),
    agentRunGetFolder: (noteId) => electron_1.ipcRenderer.invoke('agent-run:get-folder', noteId),
    agentRunListFolders: () => electron_1.ipcRenderer.invoke('agent-run:list-folders'),
    agentRunPreflight: (noteId) => electron_1.ipcRenderer.invoke('agent-run:preflight', noteId),
    agentRunPickFolder: (noteId) => electron_1.ipcRenderer.invoke('agent-run:pick-folder', noteId),
    agentRunClearFolder: (noteId) => electron_1.ipcRenderer.invoke('agent-run:clear-folder', noteId),
    agentRunCheckUrl: (template) => electron_1.ipcRenderer.invoke('agent-run:check-url', template),
    agentRunTerminal: (request) => electron_1.ipcRenderer.invoke('agent-run:terminal', request),
    agentRunOpenApp: (request) => electron_1.ipcRenderer.invoke('agent-run:open-app', request),
    // Agent tasks → "Run on another computer" (electron/agentRemote.ts). No secret ever reaches the
    // page: the host's pairing code is answered once by 'agent-remote:pair'; a request is signed in main.
    agentRemoteGet: () => electron_1.ipcRenderer.invoke('agent-remote:get'),
    agentRemoteSet: (patch) => electron_1.ipcRenderer.invoke('agent-remote:set', patch),
    agentRemotePair: (label) => electron_1.ipcRenderer.invoke('agent-remote:pair', label),
    agentRemoteUnpair: (pairId) => electron_1.ipcRenderer.invoke('agent-remote:unpair', pairId),
    agentRemoteHosts: () => electron_1.ipcRenderer.invoke('agent-remote:hosts'),
    agentRemoteAddHost: (code) => electron_1.ipcRenderer.invoke('agent-remote:add-host', code),
    agentRemoteRemoveHost: (hostId) => electron_1.ipcRenderer.invoke('agent-remote:remove-host', hostId),
    agentRemoteRequest: (request) => electron_1.ipcRenderer.invoke('agent-remote:request', request),
    onAgentRemoteChanged: (cb) => {
        const listener = () => cb();
        electron_1.ipcRenderer.on('agent-remote:changed', listener);
        return () => electron_1.ipcRenderer.removeListener('agent-remote:changed', listener);
    },
    // agent.md of the note folder `dirPath` changed on disk (the CLI, a pull, this app).
    onAgentTasksChanged: (cb) => {
        const listener = (_, dirPath) => cb(dirPath);
        electron_1.ipcRenderer.on('agent-tasks:changed', listener);
        return () => electron_1.ipcRenderer.removeListener('agent-tasks:changed', listener);
    },
    // The `agentTasks` settings changed (Settings → Agent tasks, from any window).
    onAgentTasksSettingsChanged: (cb) => {
        const listener = (_, settings) => cb(settings);
        electron_1.ipcRenderer.on('agent-tasks:settings-changed', listener);
        return () => electron_1.ipcRenderer.removeListener('agent-tasks:settings-changed', listener);
    },
    onNotesUpdated: (cb) => {
        const wrapper = (_event, path, senderId) => cb(path, senderId);
        electron_1.ipcRenderer.on('notes-updated', wrapper);
        return () => electron_1.ipcRenderer.removeListener('notes-updated', wrapper);
    },
    // Main moved these notes to the local archive ("use only the notes from …"): the window
    // drops them from memory. Sent right before the path-less `notes-updated` of the archive.
    onNotesArchived: (cb) => {
        const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
        const wrapper = (_event, payload) => cb({ noteIds: strings(payload?.noteIds), dirs: strings(payload?.dirs) });
        electron_1.ipcRenderer.on('notes-archived', wrapper);
        return () => electron_1.ipcRenderer.removeListener('notes-archived', wrapper);
    },
    // Whether the main window can be seen (shown and not minimised). The page cannot tell by itself:
    // that window runs with backgroundThrottling off, so `document.hidden` never changes. Only the
    // main window emits it.
    onWindowVisibility: (callback) => {
        const wrapper = (_event, visible) => callback(visible === true);
        electron_1.ipcRenderer.on('window:visibility', wrapper);
        return () => electron_1.ipcRenderer.removeListener('window:visibility', wrapper);
    },
};
electron_1.contextBridge.exposeInMainWorld('noteflow', api);
const dropTarget = globalThis;
dropTarget.addEventListener('drop', (e) => {
    if (!e.isTrusted || !e.dataTransfer)
        return;
    const paths = [];
    for (const file of Array.from(e.dataTransfer.files)) {
        try {
            const p = electron_1.webUtils.getPathForFile(file);
            if (p)
                paths.push(p);
        }
        catch { /* not a file from disk */ }
    }
    if (paths.length > 0)
        electron_1.ipcRenderer.send('linked:grant-drop', paths);
}, true);
