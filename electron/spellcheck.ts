// Spell check — which dictionaries Chromium's checker uses on this computer.
//
// Pure helpers, no Electron imports, so they can be unit-tested. main.ts reads
// settings.json → `spellcheck` ({ enabled?, languages? }: per device, because the
// dictionaries a system offers differ) and applies the result to the default session.
// Absent = on, automatic: the app's language plus the system's, and always English (notes
// for developers mix in its technical words), each matched against the session's
// `availableSpellCheckerLanguages`. Context:
// `.agents/context/editor/spellcheck.md`.

export interface SpellcheckSettings {
  enabled: boolean
  /** The user's own choice; null = automatic. */
  languages: string[] | null
}

/** What the renderer gets (`spellcheck:get`, `spellcheck:changed`). */
export interface SpellcheckStatus extends SpellcheckSettings {
  /** The dictionaries in use (empty where the system detects the language). */
  effective: string[]
  /** Every dictionary this computer offers (empty on macOS). */
  available: string[]
  /** macOS: the system picks the language of each text; there is no list to set. */
  systemDetects: boolean
}

/** Our own cap: every extra dictionary is one more for each word, and accepts more of them. */
export const MAX_SPELLCHECK_LANGUAGES = 5

const LANG_CODE_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/

/** What the app's UI language asks for (a region the dictionaries always have). */
const UI_DICTIONARY: Record<string, string> = { en: 'en-US', es: 'es-ES' }

export function readSpellcheckSettings(raw: unknown): SpellcheckSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { enabled?: unknown; languages?: unknown }
  const languages = Array.isArray(r.languages)
    ? Array.from(new Set(r.languages.filter((l): l is string => typeof l === 'string' && LANG_CODE_RE.test(l))))
      .slice(0, MAX_SPELLCHECK_LANGUAGES)
    : []
  return { enabled: r.enabled !== false, languages: languages.length > 0 ? languages : null }
}

/**
 * The stored form of a change from the renderer, over what was stored. `languages`:
 * null = back to automatic; an empty list counts as that too.
 */
export function patchSpellcheckSettings(
  stored: unknown,
  patch: { enabled?: unknown; languages?: unknown },
): { enabled?: boolean; languages?: string[] } {
  const current = readSpellcheckSettings(stored)
  const enabled = typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled
  const languages = patch.languages === undefined
    ? current.languages
    : readSpellcheckSettings({ languages: patch.languages }).languages
  return { ...(enabled ? {} : { enabled: false }), ...(languages ? { languages } : {}) }
}

const base = (code: string) => code.toLowerCase().split('-')[0]

/**
 * The available dictionary for a language code: the same code, else one of the same
 * language (the bare one first: `es` before `es-419`), else null.
 */
export function matchSpellcheckLanguage(code: string, available: readonly string[]): string | null {
  const wanted = code.trim().replace(/_/g, '-').toLowerCase()
  if (!wanted) return null
  const exact = available.find((a) => a.toLowerCase() === wanted)
  if (exact) return exact
  const lang = base(wanted)
  return available.find((a) => a.toLowerCase() === lang)
    ?? available.find((a) => base(a) === lang)
    ?? null
}

/** Automatic adds it when no English comes from the app or the system. */
const AUTO_ENGLISH = 'en-US'

/**
 * The dictionaries to use: the chosen ones as they are, or (automatic) the UI language,
 * then the system's preferred languages, then English if none of those is (a developer's
 * notes are full of English words). Only available codes, no duplicates, at most the cap:
 * English takes the last place if the list is full. If none matches, the ones the session
 * already has (`current`): nothing is set then, and what Settings shows must be what
 * Chromium checks with.
 */
export function effectiveSpellcheckLanguages(opts: {
  chosen: string[] | null
  uiLang: string
  systemLanguages: readonly string[]
  available: readonly string[]
  current?: readonly string[]
}): string[] {
  const wanted = opts.chosen ?? [UI_DICTIONARY[opts.uiLang] ?? opts.uiLang, ...opts.systemLanguages]
  const out: string[] = []
  for (const code of wanted) {
    const match = matchSpellcheckLanguage(code, opts.available)
    if (match && !out.includes(match)) out.push(match)
    if (out.length >= MAX_SPELLCHECK_LANGUAGES) break
  }
  if (!opts.chosen && !out.some((code) => base(code) === 'en')) {
    const english = matchSpellcheckLanguage(AUTO_ENGLISH, opts.available)
    if (english) out.splice(MAX_SPELLCHECK_LANGUAGES - 1, Infinity, english)
  }
  return out.length > 0 ? out : (opts.current ?? []).slice(0, MAX_SPELLCHECK_LANGUAGES)
}

/** A word to add to the custom dictionary: one token, no spaces, of a sane length. */
export function dictionaryWord(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const word = raw.trim()
  return word.length > 0 && word.length <= 64 && !/\s/.test(word) ? word : null
}
