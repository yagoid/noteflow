// Pure sanitize/merge logic for ui-settings.json — the root-level file of the
// notes dir that syncs appearance (theme, app font, accent, editor colours) and
// editor settings (font size/family, readable width, floating TOC, move checked tasks to the
// bottom, checklist progress rail, what a sidebar click opens on a multi-section note) and the
// agent-tasks switch across devices. Lives in
// electron/ but imports nothing from Electron (same pure-module pattern as
// syncState.ts / cloudSyncLogic.ts). Covered by tests/electron/uiSettings.test.ts.
//
// MIRRORED in noteflow-mobile (src/core/uiSettings.ts). Its sanitizer also drops
// unknown keys and the mobile re-sanitizes the file before every write, so a
// field added here and not ported there is erased whenever the phone saves its
// appearance (e.g. an accent change). Port every new field to the mirror.
//
// Tri-state semantics for override keys (appFont, accent, editorColors.*):
//   - key ABSENT   → never written on any device; readers fall back to their
//     legacy local sources (localStorage / settings.json) and may seed the file.
//   - key === null → the user explicitly cleared the override ("follow the
//     theme"); readers must NOT fall back to legacy values. Nulls are therefore
//     kept in the stored JSON on purpose.
//   - key === "r g b" / string → the override value. For `accent` and
//     `editorColors.*` that is an "r g b" triplet or THEME_TEXT_COLOR ("text"):
//     "follow the active theme's --text" — the renderer (themeStore) resolves it
//     to the theme's triple on every theme change. PENDING in the mobile mirror:
//     its sanitizer still only accepts triplets, so the phone ignores "text"
//     (follows the theme) and drops it from the file on its next write.
// `theme`, `lastDarkThemeId` / `lastLightThemeId`, the `editor` fields and `agentTasks.enabled` always
// hold concrete values, so null is not accepted for them (invalid values are
// silently dropped, like sanitizeSectionColors does).
//
// `lastDarkThemeId` / `lastLightThemeId`: the last theme of each kind the user
// had, for the sidebar footer's quick Light / Dark switch (src/lib/themeMemory.ts).
// Shape-validated only, like `theme`; the renderer drops ids that aren't a theme
// of that kind. Older desktops and the mobile mirror (PENDING) don't know them:
// their sanitizer drops them when rebuilding the file, so they erase them on their
// next ui-settings write of any kind (font size, showToc…), and the file is
// last-write-wins as a whole on GitHub and Cloud. The desktop then falls back to
// its in-memory memory or NoteFlow Dark / Light, with no errors.
//
// `agentTasks.enabled`: the switch of Settings → Agent tasks (the whole feature
// on/off), synced so every device of the user shows the same. ONLY `enabled`
// lives here: the rest of `agentTasks` (onFinish, launch, agent, folders,
// approved, remote…) stays per machine in settings.json. Tri-state, but without
// null:
//   - key ABSENT → never written on any device: readers fall back to their legacy
//     local value (settings.json `agentTasks.enabled`); the desktop seeds the
//     file with it once per boot, only when that local value is `true`
//     (planAgentTasksEnabledSeed — absent and false read the same, and seeding
//     false could beat a `true` another device is seeding at the same time).
//   - `true` / `false` → the synced value; it wins over the local one either way
//     (effectiveAgentTasksEnabled).
// Main keeps settings.json `agentTasks.enabled` in step with the synced value
// whenever the file holds one (planAgentTasksLocalCopy: at boot and on every
// change of the file), so the fallback is never older than what this disk last
// had synced — e.g. after a client that does not know the key drops it.
// The mobile mirror is getting this same field (same contract, ported in
// parallel); until it ships there, a phone that saves its appearance drops it
// like any unknown key (see above) and the desktops fall back to their local value.
//
// `ui-settings:set` receives a PARTIAL patch that main merges over what is on
// disk (shallow per top-level key; per-key for editorColors/editor/agentTasks),
// so the renderer stores that own different slices (themeStore → appearance,
// editorSettingsStore → editor) and main (→ agentTasks) never clobber each other.

export type UiEditorColorKey = 'h1' | 'h2' | 'h3' | 'italic' | 'inlineCode' | 'codeAccent'

export const UI_EDITOR_COLOR_KEYS: readonly UiEditorColorKey[] = [
  'h1',
  'h2',
  'h3',
  'italic',
  'inlineCode',
  'codeAccent',
]

export interface UiSettings {
  /** Theme id (validated by shape only — main knows nothing of the theme catalog). */
  theme?: string
  /** Last dark / light theme id the user had (shape only, like `theme`). */
  lastDarkThemeId?: string
  lastLightThemeId?: string
  /** APP_FONTS key override, or null to follow the theme's own font. */
  appFont?: string | null
  /** Accent as an "r g b" triplet or THEME_TEXT_COLOR, or null to follow the theme. */
  accent?: string | null
  /** Per-element editor colour overrides ("r g b" triplets or THEME_TEXT_COLOR, null = follow theme). */
  editorColors?: Partial<Record<UiEditorColorKey, string | null>>
  editor?: {
    /** Editor font size in px, integer clamped to 10–24. */
    fontSize?: number
    fontFamily?: 'inter' | 'mono'
    readableWidth?: boolean
    /** Floating table of contents in the note editor (absent = shown). */
    showToc?: boolean
    /** Checking a task moves it to the bottom of its list (absent = off). */
    moveCheckedToBottom?: boolean
    /** Progress rail in the left margin of each checklist, Readable width only (absent = shown). */
    showTaskProgress?: boolean
    /**
     * What a click on a note in the sidebar opens when the note has more than one
     * section: its editor or the note overview (absent = 'editor').
     */
    noteClickOpens?: 'editor' | 'overview'
  }
  /** Synced part of the agent-tasks settings (the rest is per machine, in settings.json). */
  agentTasks?: {
    /** The feature switch (absent = never written: fall back to settings.json). */
    enabled?: boolean
  }
}

const RGB_TRIPLET = /^\d{1,3} \d{1,3} \d{1,3}$/

/**
 * Colour sentinel: "follow the active theme's text colour" (mirror of THEME_TEXT_COLOR in
 * src/lib/colorUtils.ts — main can't import from src/).
 */
export const THEME_TEXT_COLOR = 'text'

export const UI_FONT_SIZE_MIN = 10
export const UI_FONT_SIZE_MAX = 24

function isShortString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 64
}

function isTriplet(value: unknown): value is string {
  return typeof value === 'string' && RGB_TRIPLET.test(value)
}

/** A storable colour override (accent / editorColors.*): a triplet or the theme-text sentinel. */
function isColor(value: unknown): value is string {
  return value === THEME_TEXT_COLOR || isTriplet(value)
}

function clampFontSize(value: number): number {
  return Math.min(UI_FONT_SIZE_MAX, Math.max(UI_FONT_SIZE_MIN, Math.round(value)))
}

/**
 * Validates an unknown payload (file contents or IPC patch) into a UiSettings
 * object. Invalid values and unknown keys are silently dropped; explicit nulls
 * on override keys survive (see tri-state semantics above). Never throws.
 */
export function sanitizeUiSettings(raw: unknown): UiSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const input = raw as Record<string, unknown>
  const out: UiSettings = {}

  if (isShortString(input.theme)) out.theme = input.theme
  if (isShortString(input.lastDarkThemeId)) out.lastDarkThemeId = input.lastDarkThemeId
  if (isShortString(input.lastLightThemeId)) out.lastLightThemeId = input.lastLightThemeId

  if (input.appFont === null) out.appFont = null
  else if (isShortString(input.appFont)) out.appFont = input.appFont

  if (input.accent === null) out.accent = null
  else if (isColor(input.accent)) out.accent = input.accent

  const colors = input.editorColors
  if (colors && typeof colors === 'object' && !Array.isArray(colors)) {
    const cleaned: Partial<Record<UiEditorColorKey, string | null>> = {}
    let hasAny = false
    for (const key of UI_EDITOR_COLOR_KEYS) {
      const value = (colors as Record<string, unknown>)[key]
      if (value === null) {
        cleaned[key] = null
        hasAny = true
      } else if (isColor(value)) {
        cleaned[key] = value
        hasAny = true
      }
    }
    if (hasAny) out.editorColors = cleaned
  }

  const editor = input.editor
  if (editor && typeof editor === 'object' && !Array.isArray(editor)) {
    const ed = editor as Record<string, unknown>
    const cleaned: NonNullable<UiSettings['editor']> = {}
    let hasAny = false
    if (typeof ed.fontSize === 'number' && Number.isFinite(ed.fontSize)) {
      cleaned.fontSize = clampFontSize(ed.fontSize)
      hasAny = true
    }
    if (ed.fontFamily === 'inter' || ed.fontFamily === 'mono') {
      cleaned.fontFamily = ed.fontFamily
      hasAny = true
    }
    if (typeof ed.readableWidth === 'boolean') {
      cleaned.readableWidth = ed.readableWidth
      hasAny = true
    }
    if (typeof ed.showToc === 'boolean') {
      cleaned.showToc = ed.showToc
      hasAny = true
    }
    if (typeof ed.moveCheckedToBottom === 'boolean') {
      cleaned.moveCheckedToBottom = ed.moveCheckedToBottom
      hasAny = true
    }
    if (typeof ed.showTaskProgress === 'boolean') {
      cleaned.showTaskProgress = ed.showTaskProgress
      hasAny = true
    }
    if (ed.noteClickOpens === 'editor' || ed.noteClickOpens === 'overview') {
      cleaned.noteClickOpens = ed.noteClickOpens
      hasAny = true
    }
    if (hasAny) out.editor = cleaned
  }

  const agent = input.agentTasks
  if (agent && typeof agent === 'object' && !Array.isArray(agent)) {
    const enabled = (agent as Record<string, unknown>).enabled
    if (typeof enabled === 'boolean') out.agentTasks = { enabled }
  }

  return out
}

/**
 * Merges a raw partial patch (sanitized first) over the current settings.
 * Top-level keys absent from the patch stay untouched; `editorColors`,
 * `editor` and `agentTasks` merge per key so different stores can update their own slice.
 */
export function mergeUiSettings(current: UiSettings, patch: unknown): UiSettings {
  const clean = sanitizeUiSettings(patch)
  const merged: UiSettings = { ...current }

  if ('theme' in clean) merged.theme = clean.theme
  if ('lastDarkThemeId' in clean) merged.lastDarkThemeId = clean.lastDarkThemeId
  if ('lastLightThemeId' in clean) merged.lastLightThemeId = clean.lastLightThemeId
  if ('appFont' in clean) merged.appFont = clean.appFont
  if ('accent' in clean) merged.accent = clean.accent
  if (clean.editorColors) {
    merged.editorColors = { ...current.editorColors, ...clean.editorColors }
  }
  if (clean.editor) {
    merged.editor = { ...current.editor, ...clean.editor }
  }
  if (clean.agentTasks) {
    merged.agentTasks = { ...current.agentTasks, ...clean.agentTasks }
  }

  return merged
}

function plainRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

/**
 * The agent-tasks switch as it is: the synced `agentTasks.enabled` of
 * ui-settings.json when it holds a boolean, else the legacy local one
 * (settings.json `agentTasks.enabled === true`).
 */
export function effectiveAgentTasksEnabled(ui: UiSettings, localAgentTasks: unknown): boolean {
  const synced = ui.agentTasks?.enabled
  return typeof synced === 'boolean' ? synced : plainRecord(localAgentTasks).enabled === true
}

/**
 * settings.json `agentTasks` as every reader in main must see it: the stored
 * object (every other key kept) with `enabled` = effectiveAgentTasksEnabled.
 * A read-only view — never written back as the stored object.
 */
export function effectiveAgentTasksStored(ui: UiSettings, localAgentTasks: unknown): Record<string, unknown> {
  return { ...plainRecord(localAgentTasks), enabled: effectiveAgentTasksEnabled(ui, localAgentTasks) }
}

/**
 * The value to write into settings.json `agentTasks.enabled` (the local copy),
 * or null to leave it: the synced boolean when the file holds one and the copy
 * says otherwise. With no synced value the copy is the source: never touched.
 */
export function planAgentTasksLocalCopy(ui: UiSettings, localAgentTasks: unknown): boolean | null {
  const synced = ui.agentTasks?.enabled
  if (typeof synced !== 'boolean') return null
  return plainRecord(localAgentTasks).enabled === synced ? null : synced
}

/**
 * The patch that seeds ui-settings.json with the local switch, or null: only
 * when the file has no synced value yet AND the local one is on. A synced
 * boolean is never overwritten; a local off is not written (it reads the same
 * as absent, and could beat a `true` another device seeds meanwhile).
 */
export function planAgentTasksEnabledSeed(ui: UiSettings, localAgentTasks: unknown): UiSettings | null {
  if (typeof ui.agentTasks?.enabled === 'boolean') return null
  return plainRecord(localAgentTasks).enabled === true ? { agentTasks: { enabled: true } } : null
}
