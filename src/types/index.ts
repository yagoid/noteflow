import type { AgentBlock, AgentRunPreset, AgentTaskSettings } from '../lib/agentTasks'

export type { AgentBlock, AgentTaskSettings }

/** Result of `agentTasksRead`: a note's agent.md (lib/agentTasks.ts). */
/** Why a "Run" of agent tasks did not start. Mirror of AgentRunErrorCode in electron/agentRun.ts. */
export type AgentRunErrorCode =
  | 'invalid_request' | 'canceled' | 'disabled' | 'unc_folder' | 'not_available' | 'cli_missing' | 'node_not_found' | 'no_folder' | 'unsafe_path' | 'no_terminal' | 'invalid_url' | 'open_failed'
  | 'agent_missing' | 'url_missing'
  // From the CLI's `noteflow run --dry-run --json`
  | 'agent_not_found' | 'agent_invalid' | 'no_queued_tasks' | 'task_not_found' | 'note_not_found' | 'section_not_found'
  | 'file_unreadable' | 'file_empty' | 'failed'

/** `agent`: the agent the CLI looked for (agent_not_found). `detail`: the CLI's own English error line. */
export interface AgentRunFailure {
  ok: false
  code: AgentRunErrorCode
  agent?: string
  detail?: string
}

/** The project folder of a note, or the user closed the dialog. */
export type AgentFolderResult = { folder: string } | { canceled: true }
export type AgentTerminalResult = { ok: true } | AgentRunFailure
/** Can a run start for the note? `canceled` (a failure code) = the user closed a native dialog. */
export type AgentPreflightResult = { ok: true; folder: string } | AgentRunFailure
/** `promptCopied`: the prompt did not fit in the link — it is on the clipboard, to paste in the app. */
export type AgentAppResult =
  | { ok: true; app: 'claude-desktop' | 'codex-app' | 'opencode-app' | 'custom-url'; promptCopied: boolean }
  | AgentRunFailure

/** What remote requests run with on a host (agentTasks.remote.agent). Mirror of AgentRemoteAgent in electron/agentRemote.ts. */
export type AgentRemoteAgent = 'same' | 'claude' | 'codex' | 'gemini' | 'opencode'

/** 'agent-remote:get' — this computer as a HOST of runs other devices ask for (no secret). Mirror of
 *  AgentRemoteView in electron/agentRemote.ts; `hosts`: hostId → name of every host this computer
 *  knows (its own and the paired ones), for the reports. */
export interface AgentRemoteInfo {
  enabled: boolean
  hostId: string
  name: string
  permissions: 'edits' | 'all'
  /** The agent remote requests run with: 'same' = that of "Run with". Mirror of AgentRemoteAgent. */
  agent: AgentRemoteAgent
  pairs: Array<{ id: string; label: string; createdAt: string }>
  /** What remote requests run with here (agentRemoteRunner): the agent chosen or, with 'same', that of
   *  "Run with" — a desktop app → its agent's CLI in a terminal, a custom link → null — and whether it
   *  can run with nobody at the keyboard with `permissions` (`issue`: why not). Mirror of AgentRemoteRunner. */
  runner: {
    agent: AgentRunPreset | null
    fromApp: boolean
    supported: boolean
    issue: 'custom_url' | 'custom_command' | 'needs_all' | null
  }
  /** The agent 'same' stands for (that of "Run with"; null for a custom link). */
  runWith: AgentRunPreset | null
  hosts: Record<string, string>
}
/** A computer this one may ask to run tasks (settings.json → remoteHosts, without its secret). */
export interface AgentRemoteHostView {
  hostId: string
  name: string
  pairedAt: string
}
/** Why a request to run on another computer was not written. Mirror of electron/agentRemoteHost.ts. */
export type AgentRemoteRequestCode = 'invalid_request' | 'disabled' | 'not_paired' | 'own_computer' | 'task_not_found' | 'not_queued' | 'busy' | 'failed'

export interface AgentTasksRead {
  blocks: AgentBlock[]
  /** Ids of the finished (done / failed — by the task's line on disk, else by the block's
   *  state) blocks older than `agentTasks.discardAfterDays`. Check the task's line in memory
   *  before acting on one. */
  discardable: string[]
  /** This machine's name, as the CLI writes it in a block's `machine`: the report offers
   *  "Open in Claude" only for a task started here. Absent from an older main. */
  host?: string
}

// A single section inside a note (user-defined, ordered)
export interface NoteSection {
  id: string       // nanoid — stable key for React
  name: string     // display label, user-editable
  content: string  // markdown body
  isRawMode?: boolean
  aiHidden?: boolean  // when true, the AI never sees this section (index, chat, tools)
  created?: string    // ISO 8601 — set when the section is created; absent on older sections (UI falls back to note.created)
  updated?: string    // ISO 8601 — last change of THIS section's content or name; absent on older sections (UI falls back to note.updated)
}

// Legacy fixed type kept only for default section creation
export type NoteType = 'note' | 'task' | 'question'

export interface NoteEncryption {
  alg: 'aes-256-gcm+pbkdf2'
  salt: string        // base64url — PBKDF2 salt (length = saltBytes used at encrypt time)
  iv: string          // base64url, 12 bytes — AES-GCM nonce
  ciphertext: string  // base64url — ciphertext + 16-byte GCM tag
  iterations?: number               // PBKDF2 rounds; omitted when default (310_000)
  hashAlg?: 'SHA-256' | 'SHA-512'  // PBKDF2 hash; omitted when default ('SHA-256')
}

// ── Groups ────────────────────────────────────────────────────────────────────

// The theme palette: same CSS var names as TAG_COLOR_VARS in tagColors.ts
export type ThemeColorVar =
  '--accent' | '--accent-2' | '--red' | '--cyan' |
  '--purple' | '--text' | '--orange' | '--pink'

// A free colour chosen by the user, normalized to lowercase '#rrggbb'
export type CustomColor = `#${string}`

// Colour of a group or of a section tag: a theme var or a free hex
export type GroupColor = ThemeColorVar | CustomColor

export interface NoteGroup {
  id: string        // nanoid(8)
  name: string      // user-visible label
  color: GroupColor // theme CSS var or '#rrggbb' → rgb(colorChannels(color)) — see lib/tagColors.ts
  order: number     // sort order ascending
  archived?: boolean // present iff group is archived (hidden unless "Show archived")
}

// A reusable note template (predefined title + sections). Stored in templates.json (synced).
export interface NoteTemplate {
  id: string               // nanoid(8)
  name: string             // template display label (shown in Settings)
  title: string            // default title for notes created from it
  sections: NoteSection[]  // section name + content; ids regenerated on instantiation
  createdAt: string        // ISO timestamp
}

// A reusable editor snippet inserted from the toolbar ("Snippets" button). Stored in
// snippets.json (synced) as a plain array in display order — mergeable by id like
// templates.json. Variables in `content` ({date:FORMAT}…) expand on insert (lib/snippets.ts).
export interface Snippet {
  id: string          // nanoid(8)
  name: string        // label in the toolbar dropdown / modal list
  content: string     // markdown with date/time variables
  createdAt: string   // ISO timestamp
  isDefault?: true    // the toolbar's main-click snippet (fallback: the first one)
}

// A subfolder inside a group (single nesting level: group → folder → note)
export interface NoteFolder {
  id: string        // nanoid(8)
  name: string      // user-visible label
  groupId: string   // parent NoteGroup id
  order: number     // sort order ascending within the group
  /** Key from the curated folder icon set (`FOLDER_ICONS` in lib/folderIcons.ts). Absent =
   *  the default folder glyph; an unknown key (newer client) falls back to it too. */
  icon?: string
}

export interface NoteMeta {
  id: string
  title: string
  tags: string[]
  created: string
  updated: string
  archived: boolean
  favorited: boolean
  group?: string       // groupId — undefined = ungrouped
  folder?: string      // folderId — undefined = at group root (requires group)
  encryption?: NoteEncryption  // present iff note is encrypted
  expiresAt?: string   // ISO timestamp — present only on temporary notes
  localOnly?: boolean  // never synced (GitHub/Cloud) — only the first-run welcome note; see electron/localOnlyNotes.ts
}

export interface Note extends NoteMeta {
  sections: NoteSection[]  // ordered, user-defined content areas
  raw: string              // content of note.md (frontmatter anchor) — '' for linked notes
  filePath: string         // absolute path of the note DIRECTORY — of the FILE for linked notes
  /** Present iff this is a linked note (an external text file edited in place — lib/linkedNotes.ts). */
  linked?: LinkedNoteState
}

// ── Linked notes (external text files edited in place) ───────────────────────
// Mirror of electron/linkedNotes.ts. A linked note has exactly ONE section (id 'body': the
// file body, a Markdown file's frontmatter hidden); its metadata lives in
// userData/linked-notes.json, never in the file nor in the notes dir (no sync, export or CLI).
// A file that isn't .md/.markdown is plain text: always in text mode (isRawMode), no tags,
// no images (lib/linkedNotes.ts isPlainTextLinked).

// 'checking' = not read yet since startup (shown from the cache, read-only, until main's async read lands).
export type LinkedFileStatus = 'ok' | 'missing' | 'readonly' | 'error' | 'checking'
// writeFailed = the renderer's: a write failed for another reason (the note keeps its unwritten content).
// binary = the file has NUL bytes (not a text file); loneCr = a plain-text file with old Mac
// line breaks (a lone \r), read-only so the textarea never rewrites them.
export type LinkedErrorCode = 'tooLarge' | 'invalidUtf8' | 'binary' | 'loneCr' | 'unreadable' | 'writeFailed'
// invalidPath = not an absolute file path; notGranted = not chosen by the user (picker / OS drop);
// binary / invalidUtf8 = not a (UTF-8) text file.
export type LinkError = 'invalidPath' | 'notGranted' | 'binary' | 'invalidUtf8' | 'notFound' | 'notAFile' | 'insideNotesDir' | 'alreadyLinked'

/** Why a file opened from the OS couldn't be: linked, or (a .noteflow export) read / imported. */
export type OpenFileError = LinkError | 'unreadable' | 'invalidExport' | 'importFailed'

export interface LinkedNoteWire {
  id: string
  path: string
  title: string
  group?: string
  folder?: string
  favorited: boolean
  archived: boolean
  isRawMode: boolean
  aiHidden: boolean
  created: string
  updated: string
  sectionName: string
  status: LinkedFileStatus
  error?: LinkedErrorCode
  body: string
  hash: string | null
  /** Edits not written to the file yet, kept in userData across restarts (see LinkedNoteState). */
  draft?: { body: string; baseHash: string | null }
  /** Opened from the OS ("Open with NoteFlow") and not kept yet. Only when true. */
  transient?: boolean
}

export interface LinkedNoteState {
  path: string
  status: LinkedFileStatus
  error?: LinkedErrorCode
  /** Hash of the file version the note's content is based on (null: not read from disk). */
  baseHash: string | null
  /** Exact body of that version (what is on disk, frontmatter excluded). */
  diskBody: string
  /** The section content that corresponds to that version ("clean" = content === this). */
  syncedContent: string
  /** The file changed outside while the note had edits of its own: nothing is written until resolved. */
  conflict?: { diskBody: string; diskHash: string }
  /**
   * Opened from the OS ("Open with NoteFlow") and not kept yet: unlinked by itself when closed
   * (lib/linkedNotes.ts transientNotesToDiscard) and at the next startup, unless it has unsaved
   * changes. Rename / group / favorite / archive / manual order or "Keep in NoteFlow" keep it.
   */
  transient?: boolean
}

export type LinkedWriteResult =
  | { ok: true; hash: string; body: string }
  | { ok: false; reason: 'conflict'; disk: { body: string; hash: string } }
  | { ok: false; reason: 'missing' | 'readonly' | 'notLinked' | 'error'; error?: string }

export type LinkedMetaPatch = Partial<{
  title: string; group: string; folder: string; favorited: boolean; archived: boolean; isRawMode: boolean; aiHidden: boolean
}>

// On-disk folder record as returned by fs:read-all-notes / fs:read-note-dir
export interface NoteDirRecord {
  dir: string     // directory name ('<slug>-<id>')
  path: string    // absolute path of the note directory
  noteMd: string  // content of note.md
  sections: { file: string; content: string }[]  // sibling section files
}

// Multi-file write of a note directory (computed by buildNoteWritePayload)
export interface NoteWritePayload {
  dir: string                     // directory name (single path segment)
  files: Record<string, string>   // relative filename → content (includes note.md)
  deleteFiles: string[]           // relative filenames to remove (dropped sections)
  // Conditional write: main refuses it ({ ok: false, changed: true }) when note.md on disk
  // is no longer this one. Encrypted notes — see notesStore.writeEncryptedUpdate.
  expectNoteMd?: string
  // Conditional write of a plain note: file → the text the store copy believes is on disk
  // (note.md + every file written/deleted; '' = new). Any other text on disk → refused
  // ({ ok: false, changed: true }, plus gone: true when the folder has no note.md at all)
  // — see notesStore.writePlainUpdate.
  expectFiles?: Record<string, string>
}

// ── Export / Import ───────────────────────────────────────────────────────────

// v2: a note travels as its folder bundle (note.md + section files)
export interface NoteflowExportEntry {
  dir: string
  files: Record<string, string>
}

/** A note to write on import. `overwrite`: the user chose to replace the one that is here. */
export interface ImportWriteEntry extends NoteflowExportEntry {
  overwrite?: boolean
}

export interface NoteflowExportFile {
  version: 2
  exported: string   // ISO 8601
  app: 'noteflow'
  notes: NoteflowExportEntry[]
}

// Plain single-file export entry (.md / .txt formats)
export interface PlainExportEntry {
  filename: string
  content: string
}

export type ImportConflictStrategy = 'skip' | 'overwrite' | 'keep-both'

export interface ImportPreviewEntry {
  dir: string
  files: Record<string, string>
  parsedTitle: string
  parsedId: string
  conflict: 'none' | 'id' | 'dir'
  strategy: ImportConflictStrategy
  relPath?: string[]   // source folder segments (external imports) → group/folder
}

// Importing from other note apps. The main process emits this normalized
// intermediate; the renderer converts it to v2 bundles (see ExportImportModal).
export type ImportSource = 'md-folder' | 'notion' | 'keep' | 'onenote'

export interface ExternalNote {
  title: string
  format: 'html' | 'md'
  body: string
  tags?: string[]
  created?: string
  archived?: boolean
  favorited?: boolean
  relPath: string[]
}

// ── AI / Semantic index ───────────────────────────────────────────────────────

export interface AiSettings {
  enabled: boolean
  modelId: string
  lastIndexedModelId?: string | null
  chunking: 'section'
}

/** Inline AI autocomplete: the local switch + whether the account's NoteFlow AI plan is usable. */
export interface AiAutocompleteStatus {
  enabled: boolean
  available: boolean
}

/** Spell check on this computer (electron/spellcheck.ts; settings.json → `spellcheck`). */
export interface SpellcheckStatus {
  enabled: boolean
  /** The user's own dictionaries; null = automatic (the app's language and the system's). */
  languages: string[] | null
  /** The dictionaries in use (empty on macOS). */
  effective: string[]
  /** Every dictionary this computer offers (empty on macOS). */
  available: string[]
  /** macOS: the system picks the language of each text by itself. */
  systemDetects: boolean
}

/** The misspelled word under a right click (empty: none) and the checker's suggestions. */
export interface SpellcheckContext {
  word: string
  suggestions: string[]
  /** Where that right click was (clientX / clientY): an answer is paired with its own click. */
  x: number
  y: number
}

/**
 * Answer to one autocomplete request. Failures are silent by design (no suggestion shows):
 * `retryAt` (epoch ms, Infinity = not in this session) tells the editor to stop asking until
 * then — quota spent, no plan, a proxy without the route, or transient trouble.
 */
export type AiCompleteResult =
  | { ok: true; text: string }
  | { ok: false; reason: 'disabled' | 'unavailable' | 'aborted' | 'error'; retryAt?: number }

/** Monthly consumption of the NoteFlow AI plan (abstract units: only used/limit matters). */
export interface AiUsage {
  used: number
  limit: number
  /** The part inline autocomplete may spend. Absent = the proxy doesn't report it. */
  autocomplete?: { used: number; limit: number }
}

// A note surfaced as semantically related to the active section (powers the panel)
export interface RelatedNote {
  noteId: string
  title: string
  sectionId: string    // matching section in the related note (click navigates here)
  sectionName: string  // its tab label
  score: number
  snippet: string
}

// A single chunk-level hit from a semantic/hybrid search
export interface SemanticHit {
  noteId: string
  sectionId: string
  score: number
  snippet: string
}

// A content (semantic) edge between two notes — powers the brain graph's content layer
export interface GraphEdge {
  a: string   // noteId
  b: string   // noteId
  score: number
}

export type IndexState = 'idle' | 'indexing' | 'downloading-model'

export interface IndexProgress {
  done: number
  total: number
  phase: string
}

// Whether the index is behind the notes — owned by main (see aiIndex.ts), not derived from
// IndexState: 'idle' also fires on worker boot and model unload, which index nothing.
export interface IndexStaleInfo {
  stale: boolean
  count: number
}

// ── AI / LLM provider (chat + second brain) ─────────────────────────────────────

// A provider preset (catalog entry) — the renderer renders the picker from these
export interface LlmPreset {
  id: string
  label: string
  impl: 'anthropic' | 'openai' | 'chatgpt' | 'claude-plan' | 'copilot'
  baseUrl: string
  needsKey: boolean
  editableBaseUrl: boolean
  suggestedModels: string[]
  images?: boolean // per-preset default for native image (vision) support; see providerCapabilities
  // Per-model metadata, only on the managed `noteflow` preset: costIndex (how many
  // times faster than the recommended model a typical message spends the monthly
  // allowance — integer >= 1), native vision support and the recommended flag.
  // MIRROR: ManagedModelMeta in electron/ai/llm/presets.ts.
  // Its mere presence also marks the preset as serving a CURATED catalog: the model
  // is picked from suggestedModels (read-only field, no free text) and main refuses
  // to store anything else — see electron/ai/llm/presets.ts and acceptsModel().
  // For `noteflow`, suggestedModels/modelMeta are the catalog main downloaded from the
  // proxy (or its backup constants) — see electron/ai/llm/managedCatalog.ts.
  modelMeta?: Record<string, { costIndex: number; images: boolean; recommended?: boolean }>
}

// What attachments the active provider can ingest natively (no local processing)
export interface ProviderCapabilities {
  images: boolean
  pdf: boolean
}

// Renderer-safe view of the ACTIVE preset's config — never carries the API key
export interface LlmConfigPublic {
  subscriptionLinked?: boolean
  subscriptionRevision?: number
  active: string       // active preset id
  model: string
  baseUrl: string
  hasKey: boolean
  configured: boolean
  capabilities: ProviderCapabilities
  // Last BYO provider active before NoteFlow AI (known presets only) — what the
  // "Your provider" card preselects while the managed plan is active.
  lastByoProvider?: string
  // The user turned the assistant off (Settings → AI → "Off"): chat, profile and their buttons
  // are hidden; `active` and every preset's config are kept. Independent of `configured`.
  disabled?: boolean
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
  attachmentIds?: string[]
}

// A file attached to a chat message — metadata only; the bytes stay in the main process
export interface ChatAttachment {
  id: string
  name: string
  kind: 'pdf' | 'image' | 'text'
  sizeBytes: number
}

// A tool action the agent performed (or requested) during a chat turn
export interface ChatToolActivity {
  toolCallId: string
  name: string
  status: 'running' | 'done' | 'error' | 'cancelled'
  summary?: string
  runningLabel?: string // present-tense "what it's doing" label, shown while status === 'running'
  // Undo of a note edit made by this tool: 'available' while main still holds its snapshot
  // (this app session only — main strips it from sessions loaded after a restart), 'done' once undone.
  undo?: 'available' | 'done'
}

// ── Chat context (editor sidebar / detached chat window) ──────────────────────
// What the user shares with the chat on top of the profile: explicit notes/sections and/or
// semantic search over all notes. Without a context payload `ai:chat` keeps the brain chat's
// behaviour (RAG over every note).
export type ChatContextItem =
  | { kind: 'section'; noteId: string; sectionId: string }
  | { kind: 'note'; noteId: string }

export interface ChatContextState {
  allNotes: boolean
  items: ChatContextItem[]
}

export interface ChatContextPayload extends ChatContextState {
  // The note/section open in the editor right now, so "this note" resolves even when it isn't in context.
  openNote?: { noteId: string; sectionId?: string }
}

// The note/section open in the main window's active pane, as the context bar needs it.
export interface ChatEditorTarget {
  noteId: string
  noteTitle: string
  sectionId?: string
  sectionName?: string
  encrypted: boolean
  sectionAiHidden: boolean
}

// The conversation moving between the main window and the detached chat window.
export interface ChatHandoff {
  messages: ChatSession['messages']
  activeSessionId: string | null
  draft: string
  context: ChatContextState
  contextPinned: boolean
  suggestions: string[]
  pendingAttachments: ChatAttachment[]
  // When it was taken (ISO). Absent on a frozen local copy. See lib/chatHandoff.reconcileHandoff.
  takenAt?: string
}

export type ChatUndoResult =
  | { ok: true }
  // conflict: the note or one of its sections was deleted after the edit; encryption: it was
  // encrypted/decrypted after the edit. Neither can be forced.
  | { ok: false; reason: 'modified' | 'unavailable' | 'conflict' | 'encryption' | 'error'; error?: string }

// Requests from the detached chat window that the main window carries out.
export type ChatWindowCommand =
  | { type: 'open-note'; noteId: string; sectionId?: string }
  | { type: 'open-ai-settings' }

// A destructive tool call awaiting the user's confirmation
export interface ChatPendingConfirm {
  requestId: string
  toolCallId: string
  name: string
  input: unknown
  /** Human-readable description of the affected target (e.g. note title), resolved in main. */
  target?: string
}

// A saved chat session (persisted locally in userData/ai-chats.json)
export interface ChatSession {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  messages: Array<{ id: string; role: 'user' | 'assistant'; content: string; error?: boolean; errorText?: string; actions?: ChatToolActivity[]; attachments?: ChatAttachment[] }>
}

// A note cited as a source for a chat answer (powers citations + brain illumination)
export interface ChatSource {
  noteId: string
  sectionId: string
  title: string
}

// Profile note generated by the LLM from the onboarding questionnaire
export interface GeneratedProfile {
  title: string
  sections: Array<{ name: string; content: string }>
}

// ── NoteFlow account (Supabase Auth + entitlements) ─────────────────────────────

// Which paid products the signed-in user has active (derived in main from the
// subscriptions rows; a 'bundle' subscription grants both).
export interface AccountEntitlements {
  ai: boolean
  cloud: boolean
}

// Why an account operation failed, in a form the UI can localize (the raw
// `error` string that comes with it is English, for logs/fallback).
// MIRROR of AccountErrorCode in electron/account.ts — the renderer can't import
// from electron/. Every code has a message under `settings.account.errors`.
export type AccountErrorCode =
  | 'notConfigured'
  | 'invalidEmail'
  | 'emptyCode'
  | 'invalidCode'
  | 'rateLimited'
  | 'network'
  | 'unexpectedResponse'
  | 'sendFailed'
  | 'verifyFailed'
  | 'notSignedIn'
  | 'refreshFailed'
  | 'sessionLocked'
  | 'checkoutUnavailable'
  | 'checkoutInvalidUrl'
  | 'billingPortalUnavailable'
  | 'planChangeUnavailable'
  | 'planChangeNotEligible'
  | 'planChangeSubscriptionInactive'
  | 'sessionExpired'
  | 'deleteBillingFailed'
  | 'deleteFailed'

// Result of any account IPC call (mirror of AccountOpResult in electron/account.ts).
export interface AccountOpResult {
  ok: boolean
  error?: string             // English fallback, shown when there is no errorCode
  errorCode?: AccountErrorCode
}

// Result of account:delete (mirror of DeleteAccountResult in electron/account.ts).
export interface DeleteAccountResult extends AccountOpResult {
  // ok without a confirmed deletion: the retry found the session gone (most
  // likely an earlier attempt deleted the account but its answer was lost).
  accountGone?: boolean
  // ok, deleted, but a different session took over meanwhile: leave its view alone.
  staleSession?: boolean
}

// In-app feedback (Settings → About → "Send feedback"); mirrors
// electron/feedbackLogic.ts. Main validates the payload and adds diagnostics.
export type FeedbackKind = 'bug' | 'suggestion' | 'other'

export interface FeedbackPayload {
  kind: FeedbackKind
  message: string
  contact?: string           // optional email so the developer can reply
  includeDiagnostics: boolean
}

// 'invalid' = payload rejected by main's validation; 'network' = unreachable /
// timeout; 'server' = the backend refused or failed the insert.
export type FeedbackSendResult = { ok: true } | { ok: false; reason: 'invalid' | 'network' | 'server' }

// Settings → Sync → "Connect the CLI too" — mirror of electron/cliConnectLogic.ts.
// What the bundled CLI has (read from ITS settings, never its tokens).
export interface CliConnectStatus {
  available: boolean   // the bundled CLI script was found
  cloud: { connected: boolean; email?: string }
  // canDisconnect: false when the CLI reads the app's own githubSync token
  // (Windows, token stored without safeStorage) — only the app's Disconnect can remove it.
  github: { connected: boolean; owner?: string; repo?: string; canDisconnect: boolean }
}

export type CliConnectError =
  | 'cliMissing' | 'notSignedIn' | 'notConnected' | 'noRepo' | 'mismatch'
  | 'invalidCode' | 'rateLimited' | 'network' | 'failed'
  | 'originChoicePending' // the backend's origin choice is pending: the app syncs nothing with it yet

// detail = the CLI's own error line (English, shown verbatim like GitHub API errors).
export type CliConnectResult =
  | { ok: true; status: CliConnectStatus }
  | { ok: false; error: CliConnectError; detail?: string }

// Renderer-safe view of the account session — never carries tokens.
export interface AccountStatus {
  configured: boolean   // false while the build has no Supabase project configured
  signedIn: boolean
  email?: string
  entitlements: AccountEntitlements
  // False until entitlements were fetched (or restored from main's on-disk cache)
  // for this session. While false `entitlements` is a placeholder meaning UNKNOWN:
  // never show Subscribe cards nor treat the user as not entitled on it.
  entitlementsKnown: boolean
  entitlementsFetchedAt?: string  // ISO — last successful entitlements fetch (or the cached one)
  // Session on disk but its refresh token can't be decrypted right now (system
  // keychain locked). Still signedIn; main retries on its own.
  sessionLocked: boolean
  aiCheckoutConfigured: boolean   // true when the build ships a NoteFlow AI checkout URL
  cloudCheckoutConfigured: boolean  // same, for the NoteFlow Cloud product
  bundleCheckoutConfigured: boolean  // same, for the NoteFlow Bundle (AI + Cloud) product
  // Has (or had) a Lemon Squeezy subscription — gates "Manage subscription".
  // False while entitlements are unknown and for comps (provider 'manual').
  hasBillingSubscription: boolean
  // Exactly one of AI / Cloud, from exactly one active Lemon Squeezy subscription:
  // the Bundle is then offered as a PLAN CHANGE (accountUpgradeToBundle), not as a
  // second checkout. False while entitlements are unknown.
  bundleUpgradeAvailable: boolean
}

// ── NoteFlow Cloud (E2EE sync) ───────────────────────────────────────────────

// Renderer-safe view of the cloud sync engine — never carries key material.
export interface CloudSyncStatus {
  configured: boolean   // false while the build has no Supabase project configured
  enabled: boolean
  signedIn: boolean
  /** 'no-keys' = the account has no cloud keys yet (setup needed); 'locked' = keys exist (or unknown) but the DEK is not in memory. */
  keysState: 'unlocked' | 'locked' | 'no-keys'
  /**
   * Encryption mode of the account's keys: 'managed' (standard — server-held
   * key, silent unlock, the default) | 'e2ee' (private — passphrase + recovery
   * code) | null (no keys, or unknown yet — e.g. a locked pre-dual-mode device).
   */
  keysMode: 'managed' | 'e2ee' | null
  lastSync?: string
  error?: string
  initialPullStatus: 'pending' | 'ok' | 'failed'
  /** Local changes the server does not have yet (entries of main's Cloud journal: failed/offline pushes, pending deletions, uploads in flight). */
  pendingChanges: number
  /** True while the main process holds a live Realtime subscription (shown in the titlebar sync card; no event on change). */
  realtimeConnected: boolean
  /** Conflict copies the Cloud pull made this session, until dismissed — mirror of ConflictCopiesNotice in electron/conflictCopy.ts. */
  conflictCopies?: ConflictCopiesNotice
  /** Edits of another device to a note encrypted here, kept as notes that are NOT encrypted (same dismissal). */
  unencryptedCopies?: ConflictCopiesNotice
  /** Notes the Cloud pull merged WITH conflict blocks (both versions kept in the note, between ⚠️ markers), until dismissed. */
  conflictMerges?: ConflictCopiesNotice
  /**
   * Present while the origin choice is pending: the notes on this device came
   * from another NoteFlow account (or, `stale`, from GitHub — `staleFrom`) —
   * nothing syncs until the user chooses. Mirror of CloudOriginChoice in electron/cloudSync.ts.
   */
  originChoice?: {
    previous: { userId: string; email?: string }
    next: { userId: string; email?: string }
    stale?: true
    staleFrom?: { owner: string; repo: string }
    githubConnected?: true
  }
}

// Per-section version history of NoteFlow Cloud — mirror of
// electron/cloudVersionsLogic.ts. Restoring a version is a normal edit made by
// the renderer (the server keeps the replaced content as one more version).
// 'manual' = kept by cloud_snapshot_file before a restore; an unknown server reason arrives as 'edit'.
export type CloudVersionReason = 'edit' | 'delete' | 'shrink' | 'manual'
export interface CloudVersionMeta {
  id: number         // file_versions id
  seq: number        // seq of the replaced row (ordering)
  editedAt: string   // ISO — when that content was written (updated_at)
  savedAt: string    // ISO — when it was replaced (created_at)
  size: number       // ESTIMATED plaintext bytes (from the sealed blob length)
  reason: CloudVersionReason
}
export type CloudVersionsErrorCode =
  | 'not-signed-in'    // no account session
  | 'locked'           // Cloud keys not unlocked (no DEK in memory; includes no-keys)
  | 'session-locked'   // the system keychain won't release the saved session
  | 'unreachable'      // offline / timeout / account service unreachable
  | 'unavailable'      // server without the history migration, or build without Cloud configured
  | 'not-found'        // (get) the version no longer exists (pruned / out of retention)
  | 'unsupported-note' // local-only note, or password-protected (encryption block in note.md)
  | 'invalid-path'     // malformed input (incl. version id), path outside the notes dir, missing note or unsafe section file
  | 'decrypt-failed'   // could not decrypt, or the row's path_key is not the requested file's
  | 'unknown'
export interface CloudVersionTarget { notePath: string; sectionId: string } // notePath = Note.filePath (ABSOLUTE note folder)
export type CloudVersionsListResult = { ok: true; versions: CloudVersionMeta[] } | { ok: false; errorCode: CloudVersionsErrorCode }
export type CloudVersionGetResult =
  | { ok: true; version: { id: number; seq: number; editedAt: string; reason: CloudVersionReason; content: string } }
  | { ok: false; errorCode: CloudVersionsErrorCode }
// Snapshot of the CURRENT content before a restore (cloud:versions-snapshot).
export type CloudVersionsSnapshotErrorCode =
  | Exclude<CloudVersionsErrorCode, 'not-found' | 'decrypt-failed'>
  | 'sync-off'         // Cloud sync off (or GitHub active): the server may not hold this device's text
  | 'sync-pending'     // the latest local text isn't on the server and couldn't be uploaded now
  | 'no-subscription'  // the server refused it: no active Cloud subscription
export type CloudVersionsSnapshotResult = { ok: true } | { ok: false; errorCode: CloudVersionsSnapshotErrorCode }

/**
 * Local edits that lost against a remote version this device never saw and
 * were kept as new notes ("conflict copies") by the pull of either backend
 * (NoteFlow Cloud or GitHub) — session-only, in main.
 * `titles` = the copies' titles (latest 10); `at` = time of the latest copy.
 */
export interface ConflictCopiesNotice {
  count: number
  titles: string[]
  at: string
}

// One bar of the sync card's activity chart — mirror of SyncHistoryEntry in
// electron/syncHistory.ts. Operations within the same minute are folded into
// one entry (files summed, ok = none of them failed).
export interface SyncHistoryEntry {
  at: string
  files: number
  ok: boolean
}

/** The user's answer when the notes dir came from another remote (merge / use only the remote's notes / cancel). */
export type OriginChoiceAction = 'merge' | 'replace' | 'cancel'

// Backend-tagged snapshot of the LIVE sync provider (see electron/syncProvider.ts):
// Cloud wins when enabled, else GitHub, else 'none'. Drives the titlebar sync
// button (and its hover status card) so it routes to whichever backend is
// active. Never carries key material.
export interface ActiveSyncStatus {
  backend: 'github' | 'cloud' | 'none'
  active: boolean
  lastSync?: string
  error?: string
  initialPullStatus: 'pending' | 'ok' | 'failed'
  /** Uploads + deletions in flight (main's pendingPushFiles + pendingRemoteDeletes; debounced edits not counted yet). */
  pendingUploads: number
  /**
   * Local changes the live backend does not have yet (entries of its journal:
   * failed/offline pushes, pending deletions, uploads in flight — not the
   * files still inside the push debounce).
   * Survives a failed push, unlike `pendingUploads` — the UI must not read
   * "synced" while it is > 0. 0 when 'none'.
   */
  pendingChanges: number
  /** Cadence of the backend's periodic auto-sync loop (absent when 'none'). */
  autoSyncIntervalMs?: number
  /** This session's sync activity of the live backend, oldest first (in-memory in main; absent when 'none'). */
  history?: SyncHistoryEntry[]
  /** Files the live backend moved today (local day) this session — running total kept in main, not a sum of `history`. */
  filesToday?: number
  /** Conflict copies the live backend's pulls made this session, until dismissed. */
  conflictCopies?: ConflictCopiesNotice
  /** Edits of another device to a note encrypted here, kept as notes that are NOT encrypted (same dismissal). */
  unencryptedCopies?: ConflictCopiesNotice
  /** Notes the live backend's pulls merged WITH conflict blocks (either backend), until dismissed with `conflictCopies`. */
  conflictMerges?: ConflictCopiesNotice
  /**
   * The notes dir came from another remote of the live backend and holds notes:
   * nothing syncs until the user chooses (OriginChoiceDialog). Labels — GitHub:
   * 'owner/repo'; Cloud: the account email. '' = unknown (shown as a generic
   * text). `stale`: the notes came from the other backend (`previous` names it).
   * `disconnectsGithub` (Cloud): 'replace' disconnects GitHub Sync. `key`: opaque id
   * of the choice — sent back with the answer (main refuses a choice that changed).
   */
  originChoice?: { previous: string; next: string; key: string; stale?: true; disconnectsGithub?: true }
  github?: { owner?: string; repo?: string }
  cloud?: {
    keysState: CloudSyncStatus['keysState']
    keysMode: CloudSyncStatus['keysMode']
    realtimeConnected: boolean
  }
}

// Synced appearance + editor settings — ui-settings.json at the root of the
// notes dir (pushed/pulled by both sync backends like section-colors.json).
// Mirror of UiSettings in electron/uiSettings.ts. Tri-state override keys
// (appFont / accent / editorColors.*): ABSENT = never written (readers fall
// back to legacy local sources), null = explicitly cleared ("follow theme"),
// string = the override (accent / editorColors.*: an "r g b" triplet or the
// THEME_TEXT_COLOR sentinel "text" of src/lib/colorUtils.ts, which follows the
// theme's --text). `ui-settings:set` takes a PARTIAL patch merged in main.
export interface UiSettings {
  theme?: string
  /** Last dark / light theme the user had (quick Light / Dark switch, src/lib/themeMemory.ts). */
  lastDarkThemeId?: string
  lastLightThemeId?: string
  appFont?: string | null
  accent?: string | null
  editorColors?: Partial<Record<'h1' | 'h2' | 'h3' | 'italic' | 'inlineCode' | 'codeAccent', string | null>>
  editor?: {
    fontSize?: number
    fontFamily?: 'inter' | 'mono'
    readableWidth?: boolean
    showToc?: boolean
    moveCheckedToBottom?: boolean
    showTaskProgress?: boolean
    /** Sidebar click on a multi-section note: editor (absent) or note overview. */
    noteClickOpens?: 'editor' | 'overview'
  }
  /**
   * Synced switch of Settings → Agent tasks (absent = never written: settings.json's).
   * Main owns it: the renderer reads and sets it through agentTasksGetSettings / agentTasksSetSettings.
   */
  agentTasks?: {
    enabled?: boolean
  }
}

/**
 * Payload of main's `notes-archived` broadcast: the notes "use only the notes from …" moved
 * out of the notes dir into the local archive (`.agents/context/sync/origin.md` § "Las notas
 * archivadas salen de la memoria de cada ventana").
 */
export interface NotesArchivedEvent {
  /** Ids of the archived notes (one may be missing when its note.md could not be read). */
  noteIds: string[]
  /** Their folder names inside the notes dir. */
  dirs: string[]
}

/**
 * GPU acceleration as main sees it (`gpu:get-status` / `gpu:status-changed`, electron/gpuStatus.ts).
 * The brain shows its 2D view while it is 'software' (see useGpuAcceleration).
 */
export interface GpuStatus {
  /** 'unknown' until the GPU process first reports. */
  accel: 'unknown' | 'hardware' | 'software'
  /** Software now, after hardware earlier this session or a GPU process crash: a restart usually brings it back. */
  lost: boolean
  /** The GPU process died this session. */
  crashed: boolean
}

// Extend window with our electron bridge
declare global {
  interface Window {
    noteflow: {
      platform: string
      // Real hardware info from the Node side (see preload). Optional so contexts
      // or tests without the bridge still type-check.
      hardware?: {
        logicalCores: number
        cpuModel: string
        cpuSpeedMHz: number
        totalMemGiB: number
      }
      // Name of the user's home folder (basename of ~), read once by the preload.
      // Optional like `hardware`.
      systemUserName?: string
      getGpuStatus: () => Promise<GpuStatus>
      /** Fires only when the status changes (a GPU process crash, the fallback to software). */
      onGpuStatusChanged: (callback: (status: GpuStatus) => void) => () => void
      /** Quits for real (not to the tray) and starts NoteFlow again. */
      relaunchApp: () => Promise<void>
      readAllNotes: () => Promise<NoteDirRecord[]>
      readNoteDir: (dir: string) => Promise<NoteDirRecord | null>
      writeNote: (payload: NoteWritePayload) => Promise<{ ok: boolean; error?: string; changed?: boolean; gone?: boolean }>
      deleteNote: (dir: string) => Promise<{ ok: boolean; error?: string }>
      getNotesDir: () => Promise<string>
      openNotesFolder: () => Promise<void>
      chooseNotesDir: () => Promise<string | null>
      // Linked notes (external text files edited in place). Main writes only registered files.
      linkedList: () => Promise<LinkedNoteWire[]>
      linkedGet: (idOrPath: string) => Promise<LinkedNoteWire | null>
      /** `markdown`: the Markdown filter first (locating a linked .md); else "All files" first. */
      linkedPickFiles: (opts: { multi: boolean; markdown?: boolean }) => Promise<string[]>
      linkedLink: (paths: string[]) => Promise<{ linked: LinkedNoteWire[]; existing: LinkedNoteWire[]; errors: Array<{ path: string; error: LinkError }> }>
      linkedRelocate: (id: string, newPath: string) => Promise<{ ok: true; note: LinkedNoteWire } | { ok: false; error: LinkError | 'notLinked' }>
      linkedUnlink: (id: string) => Promise<{ ok: boolean }>
      linkedUpdateMeta: (id: string, patch: LinkedMetaPatch) => Promise<LinkedNoteWire | null>
      linkedWrite: (id: string, body: string, baseHash: string | null) => Promise<LinkedWriteResult>
      linkedSaveAsset: (id: string, name: string, mime: string, data: Uint8Array) => Promise<{ ok: true; relPath: string } | { ok: false; error: string }>
      linkedShowInFolder: (id: string) => Promise<{ ok: boolean }>
      linkedRecheck: () => Promise<void>
      linkedAssetDataUri: (id: string, src: string) => Promise<string | null>
      linkedSetDraft: (id: string, draft: { body: string; baseHash: string | null } | null) => Promise<void>
      /** "Open with NoteFlow": note ids main linked from the OS for the main window to open (taken once), .noteflow exports to import + errors. */
      linkedTakeOpenRequests: () => Promise<{ ids: string[]; imports: Array<{ path: string; file: NoteflowExportFile }>; errors: Array<{ path: string; error: OpenFileError }> }>
      /** "Keep in NoteFlow": a transient linked note becomes permanent. */
      linkedKeep: (id: string) => Promise<LinkedNoteWire | null>
      /** The main window closed a transient linked note: main unlinks it unless it has unwritten edits or another window shows it. */
      linkedDiscardTransient: (id: string) => Promise<{ discarded: boolean }>
      /** Main linked files opened from the OS: take them (linkedTakeOpenRequests). Main window only. */
      onLinkedOpenRequested: (cb: () => void) => () => void
      /** A sticky / section window that showed this transient note closed (or left it). Main window only. */
      onLinkedTransientReleased: (cb: (noteId: string) => void) => () => void
      /** Absolute path of a File dropped from the OS (webUtils.getPathForFile); '' if unknown. */
      getPathForFile: (file: File) => string
      /** Cut / copy / paste in the focused editor or field, as Ctrl+X / C / V do. */
      editCommand: (command: 'cut' | 'copy' | 'paste') => void
      /** Copy the image at that point of the page (clientX / clientY). */
      copyImageAt: (x: number, y: number) => void
      spellcheckGet: () => Promise<SpellcheckStatus>
      /** `languages`: null = back to automatic. Broadcast to every window as spellcheck:changed. */
      spellcheckSet: (patch: { enabled?: boolean; languages?: string[] | null }) => Promise<SpellcheckStatus>
      onSpellcheckChanged: (cb: (status: SpellcheckStatus) => void) => () => void
      /** Main's answer to each right click the page didn't cancel (TextContextMenu.tsx). */
      onSpellcheckContext: (cb: (spelling: SpellcheckContext) => void) => () => void
      spellcheckAddWord: (word: string) => void
      /** Replaces the misspelled word at the focused text field's selection. */
      spellcheckReplace: (text: string) => void
      minimize: () => void
      maximize: () => void
      close: () => void
      setSize: (width: number, height: number, minWidth: number, minHeight: number) => void
      setAlwaysOnTop: (flag: boolean) => void
      /** Folds this sticky into its pill. Sizes in CSS px (see electron/stickyPill.ts PillSize). */
      foldToCorner: (size: { width: number; height: number; slot: number }) => void
      unfold: () => void
      /** The folded pill measured its title. `ready`: the note's, not a placeholder (a startup
       *  sticky that opens folded isn't shown before). */
      stickyPillSize: (size: { width: number; height: number; slot: number }, ready: boolean) => void
      /** The pill wants to show its buttons (hover / keyboard focus). */
      stickyPillExpand: (expanded: boolean) => void
      /** Which edge the pill is anchored to, and whether its fold animation is over. */
      onStickyPillLayout: (cb: (layout: { side: 'left' | 'right'; settled: boolean }) => void) => () => void
      /** Windows: the cursor is off the expanded pill (its own leave event can be lost). Repeats. */
      onStickyPillLeft: (cb: () => void) => () => void
      /** The user started / stopped dragging this sticky: while on, main moves it with the cursor,
       *  or with `point` (screen DIPs; touch and pen), sent again with each move. */
      stickyDrag: (dragging: boolean, point?: { x: number; y: number }) => void
      /** Colour ('#rrggbb') of this sticky's window under the page (Windows only). */
      stickyBackground: (color: string) => void
      /** Fades the window's opacity (no-op on Linux: CSS there). */
      stickyOpacity: (opacity: number) => void
      openSticky: (noteId: string, sectionId: string) => void
      /** Editor-only window for a note, on `sectionId`. `nearCursor`: opened at the pointer (note dragged out of the window). */
      openSectionWindow: (noteId: string, sectionId: string, opts?: { nearCursor?: boolean }) => void
      setSectionWindowTarget: (noteId: string, sectionId: string) => void
      onNewNote: (cb: () => void) => () => void
      onNotesUpdated: (cb: (filePath?: string, senderId?: number) => void) => () => void
      // Agent tasks — a note folder's reserved agent.md (lib/agentTasks.ts). `dirOrPath`: the
      // note's folder name or its absolute path (note.filePath).
      /** The blocks of the note's agent.md ([] without one, or for an encrypted note) and the
       *  ids of the finished ones older than `agentTasks.discardAfterDays`. */
      agentTasksRead: (dirOrPath: string) => Promise<AgentTasksRead>
      /** Removes one block (and the file with its last one). Remove the 🤖 marker from the
       *  task's line FIRST: this never touches a section. */
      agentTasksDismiss: (dirOrPath: string, id: string) => Promise<{ ok: boolean; removed: boolean; busy?: boolean; error?: string }>
      /** Orphan bookkeeping of the note's blocks (sections read from disk + `liveIds`). */
      agentTasksMaintain: (dirOrPath: string, liveIds?: string[]) => Promise<{ ok: boolean; changed: boolean; blocks: AgentBlock[]; busy?: boolean; error?: string }>
      /** Makes the block of task `id` mirror the state its LINE has on disk (call it after the
       *  line's change is saved). Sets `finishedAt` on a block that becomes done / failed.
       *  `release`: the user put an accepted task back in the queue — its line already says so,
       *  and main drops the block's `accepted` mark. */
      agentTasksReconcile: (dirOrPath: string, id: string, release?: boolean) => Promise<{ ok: boolean; changed: boolean; busy?: boolean; error?: string }>
      /** Opens the Claude Desktop session task `id` was started from (or accepted from): main reads its block's
       *  `desktopSession` (`accepted`) from disk, checks it and that the task ran on this machine, and builds
       *  the `claude://` link itself. 'open_failed': the OS has nothing to open it with. */
      agentTasksOpenSession: (dirOrPath: string, id: string) => Promise<{ ok: true } | { ok: false; code: 'no_session' | 'open_failed' }>
      /** A fresh task id, unique across the notes dir (+ `alsoTaken`). Reads every note on disk:
       *  the editor makes its ids in the renderer instead (useAgentTask.ts → newAgentTaskIdFor). */
      agentTasksNewId: (alsoTaken?: string[]) => Promise<string>
      agentTasksGetSettings: () => Promise<AgentTaskSettings>
      agentTasksSetSettings: (patch: Partial<AgentTaskSettings>) => Promise<AgentTaskSettings>
      // Agent tasks → "Run": launch an agent on tasks of a note. The page only passes a note
      // id, task ids and text; main reads the agent, the folder and the link from settings.json, and
      // a custom command / link only runs once the user approved its exact text in a native dialog.
      // The writes above (dismiss / maintain / reconcile) answer `busy: true` when an agent's
      // CLI held the note's lock: nothing was written, try again.
      /** `terminal`: this build can open a terminal with the bundled CLI (false in the Microsoft Store build).
       *  `node`: there is something to run the CLI with in that terminal — on Windows a Node.js 18+ of
       *  PATH (the app's binary gets no console there); always true on macOS / Linux. */
      agentRunInfo: () => Promise<{ terminal: boolean; node: boolean }>
      /** The note's project folder on this machine (null without one) and whether it still exists. */
      agentRunGetFolder: (noteId: string) => Promise<{ folder: string | null; exists: boolean }>
      /** Every note with a project folder on this machine, at once (read only): note id → folder and whether it still exists. */
      agentRunListFolders: () => Promise<Record<string, { folder: string; exists: boolean }>>
      /** BEFORE queueing or moving any task: everything a run needs that can be known already —
       *  the feature on, the note not encrypted, its folder (asked for with the native dialog when
       *  it has none), a custom command / link approved (main's native dialog) and, for a
       *  terminal, the agent installed. Code `canceled` = the user closed a dialog. */
      agentRunPreflight: (noteId: string) => Promise<AgentPreflightResult>
      /** Always asks (to change it). */
      agentRunPickFolder: (noteId: string) => Promise<AgentFolderResult>
      agentRunClearFolder: (noteId: string) => Promise<void>
      /** May this custom link template (Settings → Agent tasks) be opened? Main's own check. */
      agentRunCheckUrl: (template: string) => Promise<boolean>
      /** Validates the run with the CLI and opens a terminal on it. Tasks (`ids`, + `context`) or,
       *  without tasks, the whole `prompt`. */
      agentRunTerminal: (request: { noteId: string; ids: string[]; context?: string | null; prompt?: string | null }) => Promise<AgentTerminalResult>
      /** Opens the desktop agent app of the settings on the note's folder, with `prompt` filled in. */
      agentRunOpenApp: (request: { noteId: string; prompt: string }) => Promise<AgentAppResult>
      // Agent tasks → "Run on another computer". HOST: requests signed by a paired device arrive in
      // agent.md and main launches `noteflow run --unattended`. REQUESTER: remoteHosts.
      agentRemoteGet: () => Promise<AgentRemoteInfo>
      agentRemoteSet: (patch: { enabled?: boolean; name?: string; permissions?: 'edits' | 'all'; agent?: AgentRemoteAgent }) => Promise<AgentRemoteInfo>
      /** A new pair for a device, after main's confirmation (its own window): its code (with the secret) is
       *  answered once and never again; `canceled` = the user said no there (nothing changed). */
      agentRemotePair: (label: string) => Promise<{ code: string } | { canceled: true }>
      agentRemoteUnpair: (pairId: string) => Promise<void>
      agentRemoteHosts: () => Promise<AgentRemoteHostView[]>
      /** Pairs this computer with a host from its `nfrun1.…` code (checked in main). */
      agentRemoteAddHost: (code: string) => Promise<{ ok: true; host: AgentRemoteHostView } | { ok: false; code: 'invalid_code' | 'own_computer' }>
      agentRemoteRemoveHost: (hostId: string) => Promise<void>
      /** Asks host `hostId` to run tasks `ids` (already queued and saved): main signs and writes agent.md. */
      agentRemoteRequest: (request: { noteId: string; ids: string[]; hostId: string }) => Promise<{ ok: true; host: string } | { ok: false; code: AgentRemoteRequestCode }>
      /** The host's settings or the paired hosts changed (any window). */
      onAgentRemoteChanged: (cb: () => void) => () => void
      /** agent.md of the note folder `dirPath` (absolute) changed on disk. */
      onAgentTasksChanged: (cb: (dirPath: string) => void) => () => void
      /** The `agentTasks` settings changed (Settings → Agent tasks, from any window). */
      onAgentTasksSettingsChanged: (cb: (settings: AgentTaskSettings) => void) => () => void
      /**
       * Main moved these notes to the local archive ("use only the notes from …"): drop them
       * from memory (notesStore.removeArchivedNotes) — never a delete. Arrives right before the
       * archive's path-less `notes-updated`.
       */
      onNotesArchived: (cb: (event: NotesArchivedEvent) => void) => () => void
      /** Main window shown / hidden / minimised / restored. `document.hidden` can't tell (backgroundThrottling is off). */
      onWindowVisibility: (cb: (visible: boolean) => void) => () => void
      windowId: () => number
      getTheme: () => string | null
      setTheme: (id: string) => void
      // Native page zoom for the "UI text size" setting (webFrame.setZoomFactor).
      setUiZoom: (factor: number) => void
      getUiZoom: () => number
      getUiSettings: () => UiSettings
      setUiSettings: (patch: UiSettings) => Promise<void>
      getLanguage: () => 'en' | 'es' | 'system'
      setLanguage: (setting: 'en' | 'es' | 'system') => void
      onLanguageChanged: (cb: (setting: 'en' | 'es' | 'system') => void) => () => void
      getLoginItem: () => Promise<{ openAtLogin: boolean }>
      setLoginItem: (enabled: boolean) => Promise<void>
      getSkillSync: () => Promise<{ enabled: boolean }>
      setSkillSync: (enabled: boolean) => Promise<{ ok: boolean; error?: string }>
      getStartupStickies: () => Promise<Array<{ noteId: string; sectionId: string }>>
      setStartupStickies: (stickies: Array<{ noteId: string; sectionId: string }>) => Promise<void>
      /** "What's new" tour: slide ids already shown on this device + startup popup kill switch (env). */
      getWhatsNewSeen: () => Promise<{ seen: string[]; disabled: boolean }>
      /** Union with the stored seen list (settings.json → whatsNewSeen); resolves to the updated list. */
      markWhatsNewSeen: (ids: string[]) => Promise<string[]>
      getUiState: () => Promise<{ activeNoteId?: string; activeSectionId?: string; collapsedGroupIds?: string[]; collapsedFolderIds?: string[]; sidebarMode?: 'pinned' | 'floating' }>
      setUiState: (patch: { activeNoteId?: string; activeSectionId?: string; collapsedGroupIds?: string[]; collapsedFolderIds?: string[]; sidebarMode?: 'pinned' | 'floating' }) => Promise<void>
      getGroups: () => Promise<NoteGroup[]>
      setGroups: (groups: NoteGroup[]) => Promise<void>
      getFolders: () => Promise<NoteFolder[]>
      setFolders: (folders: NoteFolder[]) => Promise<void>
      getSectionTagColors: () => Promise<Record<string, GroupColor>>
      setSectionTagColors: (colors: Record<string, GroupColor>) => Promise<void>
      getNoteOrder: () => Promise<Record<string, string[]>>
      setNoteOrder: (order: Record<string, string[]>) => Promise<void>
      /** groups.json / folders.json / note-order.json changed outside the app (e.g. the CLI) — reload the groups store. */
      onGroupsUpdated: (callback: () => void) => () => void
      getTemplates: () => Promise<NoteTemplate[]>
      setTemplates: (templates: NoteTemplate[]) => Promise<void>
      /** Editor snippets (snippets.json in the notes dir, synced); sanitized by main on read and write. */
      getSnippets: () => Promise<Snippet[]>
      setSnippets: (snippets: Snippet[]) => Promise<void>
      /** Another window saved snippets.json (pulls arrive as a path-less `notes-updated`). */
      onSnippetsUpdated: (callback: () => void) => () => void
      getAppVersion: () => Promise<string>
      /** 'store' = Microsoft Store package: updates and open-at-login belong to Windows. */
      getDistribution: () => Promise<'store' | 'direct'>
      /** `error`: the check failed (offline/timeout/bad answer) — it does NOT mean "up to date". */
      checkUpdate: () => Promise<{ hasUpdate: boolean; latestVersion?: string; downloadUrl?: string; error?: true }>
      openUrl: (url: string) => Promise<void>
      downloadAndInstall: (url: string) => Promise<{ success: boolean; error?: string }>
      /** In-app feedback → public.feedback (Supabase). Works signed out (sent anonymously). */
      sendFeedback: (payload: FeedbackPayload) => Promise<FeedbackSendResult>
      onUpdateProgress: (callback: (percent: number) => void) => () => void
      onUpdateInstalling: (callback: () => void) => () => void
      exportNotes: (entries: NoteflowExportEntry[] | PlainExportEntry[], format: string, hint?: string) => Promise<{ ok: boolean; filePath?: string; error?: string; canceled?: boolean }>
      parseImportFile: () => Promise<{ ok: boolean; file?: NoteflowExportFile; error?: string; canceled?: boolean }>
      /** OneNote: `opts.folder` picks a folder (searched recursively) instead of .mht files. */
      parseExternalImport: (source: ImportSource, opts?: { folder?: boolean }) => Promise<{ ok: boolean; source?: ImportSource; notes?: ExternalNote[]; error?: string; canceled?: boolean }>
      /** `existing`: entries not written because their folder is already there and `overwrite` was not set. */
      writeImportedNotes: (entries: ImportWriteEntry[]) => Promise<{ written: string[]; existing: string[]; errors: string[] }>
      // GitHub Sync
      getSyncStatus: () => Promise<{ enabled: boolean; connected: boolean; owner?: string; repo?: string; lastSync?: string; error?: string; initialPullStatus: 'pending' | 'ok' | 'failed'; conflictCopies?: ConflictCopiesNotice; unencryptedCopies?: ConflictCopiesNotice; conflictMerges?: ConflictCopiesNotice; originChoice?: { previous: { owner: string; repo: string }; next: { owner: string; repo: string }; stale?: true; staleFrom?: { email?: string } } }>
      // Backend-tagged status of the live sync provider — drives the titlebar sync button.
      getActiveSyncStatus: () => Promise<ActiveSyncStatus>
      // Clears the session notice of conflict copies made by either backend's pull (titlebar sync card).
      dismissConflictCopies: () => Promise<{ ok: boolean }>
      initiateGitHubAuth: (repo: string) => Promise<{ ok: boolean; userCode?: string; verificationUri?: string; error?: string }>
      cancelGitHubAuth: () => Promise<{ ok: boolean }>
      disconnectGitHub: () => Promise<{ ok: boolean }>
      // The notes dir came from another remote than the connected repo: merge / replace
      // (local notes moved to a local archive, never deleted) / cancel (= disconnect).
      // error 'archive-failed' (+ detail): nothing was pulled, the choice stays pending.
      // key = originChoice.key of the choice on screen ('not-pending' if it changed meanwhile).
      resolveGithubOrigin: (choice: OriginChoiceAction, key?: string) => Promise<{ ok: boolean; error?: string; detail?: string }>
      // Same for NoteFlow Cloud (notes from another account): cancel = Cloud sync off (still signed in).
      resolveCloudOrigin: (choice: OriginChoiceAction, key?: string) => Promise<{ ok: boolean; error?: string; detail?: string }>
      // Local archives of notes set aside by "use only the remote's notes" (userData/notes-archive).
      getNotesArchiveStatus: () => Promise<{ hasArchives: boolean }>
      openNotesArchive: () => Promise<{ ok: boolean }>
      // Manual GitHub pull — refused with error 'cloud-enabled' while NoteFlow Cloud is enabled.
      pullNotes: () => Promise<{
        pulled: number
        deleted: number
        errors: string[]
        updatedFiles: string[]
        hadDeletions: boolean
        hadMetadataChanges: boolean
        error?: 'cloud-enabled' | 'origin-choice-pending'
      }>
      // Mirror local → repo: leaves the repo as an exact copy of the local state
      // (uploads what differs, deletes what is gone). Only while Cloud is enabled.
      mirrorToGitHub: () => Promise<{
        ok: boolean
        pushed: number
        deleted: number
        skipped: number
        // errors: raw GitHub API failures (verbatim) · warnings: our own codes, localized here
        errors: string[]
        warnings: Array<'deletions-skipped-unreadable'>
        error?: 'cloud-required' | 'cloud-initial-pull-pending' | 'not-connected' | 'in-progress' | 'token' | 'origin-choice-pending'
      }>
      // Settings → Sync → "Connect the CLI too" — the CLI gets its own access
      // to the backend the app uses (main picks the email / token).
      cliConnectGetStatus: () => Promise<CliConnectStatus>
      cliConnectCloudSendCode: () => Promise<CliConnectResult>
      cliConnectCloudVerify: (code: string) => Promise<CliConnectResult>
      cliConnectCloudDisconnect: () => Promise<CliConnectResult>
      cliConnectGithubConnect: () => Promise<CliConnectResult>
      cliConnectGithubDisconnect: () => Promise<CliConnectResult>
      // Manual sync routed to the live backend (Cloud when enabled, else GitHub):
      // pull + drain of the backend's journal of pending uploads/deletions.
      pullActiveNotes: () => Promise<{
        pulled: number
        deleted: number
        errors: string[]
        updatedFiles: string[]
        hadDeletions: boolean
        hadMetadataChanges: boolean
        error?: 'origin-choice-pending'
      }>
      onSyncAuthComplete: (cb: (result: { ok: boolean; owner?: string; repo?: string; error?: string; pendingOriginChoice?: boolean }) => void) => () => void
      onSyncPushState: (cb: (state: 'pushing' | 'idle') => void) => () => void
      onSyncStatusChanged: (cb: () => void) => () => void
      // NoteFlow account (Supabase Auth + entitlements)
      getAccountStatus: () => Promise<AccountStatus>
      accountRequestOtp: (email: string) => Promise<AccountOpResult>
      accountVerifyOtp: (email: string, code: string) => Promise<AccountOpResult>
      accountSignOut: () => Promise<AccountOpResult>
      // Permanently deletes the account (Edge Function delete-account); on success
      // main signs out locally and switches NoteFlow Cloud off — local notes stay.
      accountDelete: () => Promise<DeleteAccountResult>
      accountRefreshEntitlements: () => Promise<AccountOpResult & { entitlements: AccountEntitlements }>
      accountOpenCheckout: (product: 'ai' | 'cloud' | 'bundle') => Promise<AccountOpResult>
      // Lemon Squeezy customer portal; `via` = which portal was opened
      // ('storePortal' = generic store page, the user signs in there by email).
      accountOpenBillingPortal: () => Promise<AccountOpResult & { via?: 'customerPortal' | 'storePortal' }>
      // Upgrades the current AI / Cloud subscription to the Bundle (plan change of
      // the same Lemon Squeezy subscription, prorated) — never a second checkout.
      accountUpgradeToBundle: () => Promise<AccountOpResult>
      onAccountStatusChanged: (cb: (status: AccountStatus) => void) => () => void
      // NoteFlow Cloud (encrypted sync) — keys never cross this bridge
      getCloudStatus: () => Promise<CloudSyncStatus>
      cloudSetup: (passphrase: string) => Promise<{ ok: boolean; recoveryCode?: string; error?: string }>
      cloudSetupManaged: () => Promise<{ ok: boolean; error?: string }>
      // errorCode 'already-e2ee': another device already switched to private mode (no recovery code issued).
      cloudUpgradeE2ee: (passphrase: string) => Promise<{ ok: boolean; recoveryCode?: string; error?: string; errorCode?: 'already-e2ee' }>
      cloudDowngradeManaged: () => Promise<{ ok: boolean; error?: string }>
      cloudUnlock: (secret: string) => Promise<{ ok: boolean; error?: string }>
      cloudAutoUnlock: () => Promise<{ ok: boolean }>
      // Re-reads the account's encryption mode (switched from another device?) — called when the Cloud panel opens.
      cloudRefreshKeysMode: () => Promise<{ changed: boolean }>
      cloudLock: () => Promise<{ ok: boolean }>
      cloudEnable: () => Promise<{ ok: boolean; error?: string }>
      cloudDisable: () => Promise<{ ok: boolean }>
      // Manual Cloud sync ("Sync now"): a full cycle — pull, then journal drain.
      // error 'origin-choice-pending': nothing synced, the origin choice comes first.
      cloudPull: () => Promise<{
        pulled: number
        deleted: number
        errors: string[]
        updatedFiles: string[]
        hadDeletions: boolean
        hadMetadataChanges: boolean
        error?: 'origin-choice-pending'
      }>
      // Per-section version history. Restoring = a normal edit from the renderer (after a snapshot).
      cloudListVersions: (target: CloudVersionTarget) => Promise<CloudVersionsListResult>
      cloudGetVersion: (target: CloudVersionTarget, id: number) => Promise<CloudVersionGetResult>
      // Before a restore: keeps the section's current content as one more version.
      cloudSnapshotVersion: (target: CloudVersionTarget) => Promise<CloudVersionsSnapshotResult>
      onCloudStatusChanged: (cb: (status: CloudSyncStatus) => void) => () => void
      scheduleAlarms: (alarms: Array<{ noteTitle: string; taskText: string; alarmAt: string }>) => void
      // AI / Semantic index
      getAiSettings: () => Promise<AiSettings>
      setAiSettings: (patch: Partial<AiSettings>) => Promise<AiSettings>
      aiRelated: (noteId: string, sectionId: string, k?: number) => Promise<RelatedNote[]>
      aiSearch: (query: string, k?: number) => Promise<SemanticHit[]>
      aiGraph: () => Promise<GraphEdge[]>
      aiReindexAll: () => Promise<{ ok: boolean }>
      onAiReindexProgress: (cb: (progress: IndexProgress) => void) => () => void
      onAiIndexState: (cb: (state: IndexState) => void) => () => void
      aiGetStale: () => Promise<IndexStaleInfo>
      onAiIndexStale: (cb: (info: IndexStaleInfo) => void) => () => void
      // AI / LLM provider (chat + second brain)
      // `preset` (optional on get/set/list/test): that preset's OWN config instead of the active
      // one (its `active` field is then that preset's id, without lastByoProvider). With `preset`,
      // set-config only edits fields — it never switches the active provider.
      aiLlmGetConfig: (preset?: string) => Promise<LlmConfigPublic>
      aiLlmPresets: () => Promise<LlmPreset[]>
      aiChatGptAccounts: () => Promise<{ id: string; label: string; active: boolean; connected: boolean }[]>
      aiLlmLinkSubscription: (id: string, connect: boolean, registration?: string | null) => Promise<{ ok: boolean; error?: string; models?: string[]; cancelled?: boolean }>
      /** True when it aborted the sign-in in flight; false once it finished (too late to cancel). */
      aiLlmCancelSubscriptionLink: (id: string) => Promise<boolean>
      // Fired when NoteFlow AI's model catalog (the managed preset's suggestedModels/modelMeta)
      // changes after main downloads it from the proxy — re-pull aiLlmPresets/aiLlmGetConfig
      onAiLlmPresetsChanged: (cb: () => void) => () => void
      aiLlmSetConfig: (patch: { active?: string; model?: string; baseUrl?: string; apiKey?: string; clearKey?: boolean; preset?: string; disabled?: boolean }) => Promise<LlmConfigPublic>
      aiLlmListModels: (preset?: string) => Promise<{ ok: boolean; models: string[]; error?: string }>
      aiLlmTest: (preset?: string) => Promise<{ ok: boolean; error?: string }>
      // NoteFlow AI managed plan: monthly consumption (null on any failure). Abstract units —
      // only used/limit (the share of the monthly allowance spent) is meaningful.
      // `autocomplete`: the share inline autocomplete may spend (absent = the proxy doesn't say).
      aiLlmUsage: () => Promise<AiUsage | null>
      aiChatsLoad: () => Promise<ChatSession[]>
      aiChatsSave: (sessions: ChatSession[]) => Promise<{ ok: boolean; error?: string }>
      // Per-device activity log (userData/activity-log.json, local, not synced): local day
      // key (YYYY-MM-DD) → ids of the notes the user edited that day. Ids only, no content.
      recordActivityEdit: (noteId: string) => void
      getActivityLog: () => Promise<{ days: Record<string, string[]> }>
      // `context` (editor sidebar / chat window): explicit notes/sections + RAG only when allNotes.
      // Omitted = the brain chat's behaviour (RAG over every note).
      aiChat: (requestId: string, messages: ChatMessage[], context?: ChatContextPayload) => Promise<void>
      // Undo a note edit made by a chat tool (snapshot kept in main for this app session).
      // force: restore even if the note changed after the AI's edit (the UI asked the user first).
      aiChatUndo: (toolCallId: string, force?: boolean) => Promise<ChatUndoResult>
      // Main window → asks main for its pending editor saves to be written (before a chat turn reads the note).
      onAiFlushEdits: (cb: (token: string) => void) => () => void
      aiFlushEditsDone: (token: string) => void
      // Detached chat window. Main window side: open (moves the conversation), focus, recall,
      // report the open note/section, and get the conversation back.
      aiChatWindowOpen: (handoff: ChatHandoff) => Promise<{ ok: boolean }>
      aiChatWindowIsOpen: () => Promise<boolean>
      aiChatWindowFocus: () => void
      aiChatWindowRecall: () => void
      aiChatWindowSetEditorTarget: (target: ChatEditorTarget | null) => void
      onAiChatWindowReturned: (cb: (handoff: ChatHandoff | null) => void) => () => void
      onAiChatWindowCommand: (cb: (cmd: ChatWindowCommand) => void) => () => void
      // Chat window side: take the conversation, follow the main window's open note/section,
      // send commands to the main window and hand the conversation back on close.
      aiChatWindowGetState: () => Promise<{ handoff: ChatHandoff | null; editorTarget: ChatEditorTarget | null }>
      onAiChatWindowEditorTarget: (cb: (target: ChatEditorTarget | null) => void) => () => void
      onAiChatWindowRequestClose: (cb: () => void) => () => void
      aiChatWindowCommand: (cmd: ChatWindowCommand) => void
      aiChatWindowReturn: (handoff: ChatHandoff | null) => void
      // Main window: "Ask AI" (command palette) while the chat is detached → new chat in that window.
      aiChatWindowAsk: (prompt: string) => void
      onAiChatWindowAsk: (cb: (prompt: string) => void) => () => void
      aiChatPickFiles: () => Promise<{ ok: boolean; canceled?: boolean; files?: ChatAttachment[]; errors?: string[] }>
      aiChatRemoveFile: (id: string) => Promise<{ ok: boolean }>
      aiChatCancel: (requestId: string) => void
      // Inline AI autocomplete (ghost text in the editor — components/Editor/AiGhostText.ts).
      // The switch is a LOCAL setting (settings.json → aiAutocomplete); main also pushes the
      // status when the account's plan changes.
      aiAutocompleteGet: () => Promise<AiAutocompleteStatus>
      aiAutocompleteSet: (enabled: boolean) => Promise<AiAutocompleteStatus>
      onAiAutocompleteChanged: (cb: (status: AiAutocompleteStatus) => void) => () => void
      // One suggestion for the text around the caret (the server picks prompt and model).
      // The text so far arrives by onAiCompletePartial; the result carries the final one.
      // `title` / `section` / `sections`: what the note is about (lib/aiAutocomplete.ts →
      // autocompleteNoteContext; never the name of a section hidden from the AI).
      aiComplete: (req: {
        requestId: string; before: string; after: string
        title?: string; section?: string; sections?: string[]
      }) => Promise<AiCompleteResult>
      onAiCompletePartial: (cb: (p: { requestId: string; text: string }) => void) => () => void
      aiCompleteCancel: (requestId: string) => void
      aiChatConfirm: (toolCallId: string, approved: boolean) => void
      onAiChatToolCall: (cb: (p: { requestId: string; toolCallId: string; name: string; input: unknown; label: string }) => void) => () => void
      onAiChatToolResult: (cb: (p: { requestId: string; toolCallId: string; status: ChatToolActivity['status']; summary: string; undoable?: boolean }) => void) => () => void
      onAiChatConfirmRequest: (cb: (p: ChatPendingConfirm) => void) => () => void
      onAiChatDelta: (cb: (p: { requestId: string; delta: string }) => void) => () => void
      onAiChatSources: (cb: (p: { requestId: string; sources: ChatSource[] }) => void) => () => void
      onAiChatDone: (cb: (p: { requestId: string; aborted?: boolean }) => void) => () => void
      onAiChatError: (cb: (p: { requestId: string; error: string }) => void) => () => void
      aiProfilePickFiles: () => Promise<{ ok: boolean; canceled?: boolean; files?: Array<{ id: string; name: string; kind: 'pdf' | 'image' | 'text'; sizeBytes: number }>; errors?: string[] }>
      aiProfileRemoveFile: (id: string) => Promise<{ ok: boolean }>
      aiProfileGenerate: (req: { fields: Array<{ label: string; value: string; section?: string }>; fileIds: string[]; urls: string[]; locale?: string }) => Promise<{ ok: boolean; error?: string } & Partial<GeneratedProfile>>
      aiProfileGetStatus: () => Promise<{ completedAt: string | null; noteId: string | null }>
      aiProfileSetCompleted: (noteId?: string) => Promise<{ ok: boolean }>
    }
  }
}
