import { describe, expect, it } from 'vitest'
import {
  MAX_SPELLCHECK_LANGUAGES, dictionaryWord, effectiveSpellcheckLanguages, matchSpellcheckLanguage,
  patchSpellcheckSettings, readSpellcheckSettings,
} from '../../electron/spellcheck'

// What Electron 35 lists on Windows (session.availableSpellCheckerLanguages), in part.
const AVAILABLE = ['de', 'de-DE', 'en', 'en-AU', 'en-GB', 'en-US', 'es', 'es-419', 'es-ES', 'es-MX', 'fr', 'fr-FR', 'nb', 'nl', 'pt-BR', 'pt-PT']

describe('readSpellcheckSettings', () => {
  it('is on and automatic when absent or garbage', () => {
    expect(readSpellcheckSettings(undefined)).toEqual({ enabled: true, languages: null })
    expect(readSpellcheckSettings({ enabled: 'no', languages: 'es' })).toEqual({ enabled: true, languages: null })
    expect(readSpellcheckSettings({ languages: [] })).toEqual({ enabled: true, languages: null })
  })

  it('keeps valid codes, once, up to the cap', () => {
    const many = ['es-ES', 'es-ES', 'EN', 'en-US', '../x', 3, 'de', 'fr', 'nl', 'pt-BR', 'it']
    expect(readSpellcheckSettings({ enabled: false, languages: many })).toEqual({
      enabled: false, languages: ['es-ES', 'en-US', 'de', 'fr', 'nl'],
    })
  })
})

describe('patchSpellcheckSettings', () => {
  it('stores only what departs from the defaults', () => {
    expect(patchSpellcheckSettings(undefined, { enabled: true })).toEqual({})
    expect(patchSpellcheckSettings(undefined, { enabled: false })).toEqual({ enabled: false })
    expect(patchSpellcheckSettings({ enabled: false }, { languages: ['de'] })).toEqual({ enabled: false, languages: ['de'] })
  })

  it('goes back to automatic with null or an empty list', () => {
    expect(patchSpellcheckSettings({ languages: ['de'] }, { languages: null })).toEqual({})
    expect(patchSpellcheckSettings({ languages: ['de'] }, { languages: [] })).toEqual({})
    expect(patchSpellcheckSettings({ languages: ['de'] }, { enabled: true })).toEqual({ languages: ['de'] })
  })
})

describe('matchSpellcheckLanguage', () => {
  it('takes the same code, else the bare language, else one of its regions', () => {
    expect(matchSpellcheckLanguage('es-ES', AVAILABLE)).toBe('es-ES')
    expect(matchSpellcheckLanguage('en_us', AVAILABLE)).toBe('en-US')
    expect(matchSpellcheckLanguage('es-CO', AVAILABLE)).toBe('es')
    expect(matchSpellcheckLanguage('pt', AVAILABLE)).toBe('pt-BR')
    expect(matchSpellcheckLanguage('ja-JP', AVAILABLE)).toBeNull()
    expect(matchSpellcheckLanguage('', AVAILABLE)).toBeNull()
  })
})

describe('effectiveSpellcheckLanguages', () => {
  it('automatic: the app language first, then the system ones, without repeats', () => {
    expect(effectiveSpellcheckLanguages({ chosen: null, uiLang: 'en', systemLanguages: ['de-AT', 'es-MX', 'ja'], available: AVAILABLE }))
      .toEqual(['en-US', 'de', 'es-MX'])
  })

  it('automatic: always English, once, last, within the cap', () => {
    expect(effectiveSpellcheckLanguages({ chosen: null, uiLang: 'es', systemLanguages: ['es-ES'], available: AVAILABLE }))
      .toEqual(['es-ES', 'en-US'])
    // An English already there (the system's) is enough.
    expect(effectiveSpellcheckLanguages({ chosen: null, uiLang: 'es', systemLanguages: ['en-GB'], available: AVAILABLE }))
      .toEqual(['es-ES', 'en-GB'])
    // A full list gives English its last place.
    expect(effectiveSpellcheckLanguages({ chosen: null, uiLang: 'es', systemLanguages: ['de', 'fr', 'nl', 'pt-BR', 'nb'], available: AVAILABLE }))
      .toEqual(['es-ES', 'de', 'fr', 'nl', 'en-US'])
    // Without an English dictionary on this computer, nothing to add.
    expect(effectiveSpellcheckLanguages({ chosen: null, uiLang: 'es', systemLanguages: [], available: ['es-ES', 'de'] }))
      .toEqual(['es-ES'])
  })

  it('chosen: as it is (no English added), only what this computer has, up to the cap', () => {
    expect(effectiveSpellcheckLanguages({ chosen: ['fr-FR', 'xx', 'nl'], uiLang: 'es', systemLanguages: ['es-ES'], available: AVAILABLE }))
      .toEqual(['fr-FR', 'nl'])
    expect(effectiveSpellcheckLanguages({ chosen: ['es-ES'], uiLang: 'es', systemLanguages: ['es-ES'], available: AVAILABLE }))
      .toEqual(['es-ES'])
    const all = effectiveSpellcheckLanguages({ chosen: null, uiLang: 'en', systemLanguages: AVAILABLE, available: AVAILABLE })
    expect(all).toHaveLength(MAX_SPELLCHECK_LANGUAGES)
  })

  it("keeps the session's dictionaries when none matches, so Settings shows what is checked", () => {
    expect(effectiveSpellcheckLanguages({ chosen: ['ja'], uiLang: 'en', systemLanguages: [], available: AVAILABLE, current: ['es-ES'] }))
      .toEqual(['es-ES'])
    expect(effectiveSpellcheckLanguages({ chosen: null, uiLang: 'xx', systemLanguages: [], available: [] })).toEqual([])
  })
})

describe('dictionaryWord', () => {
  it('takes one word of sane length', () => {
    expect(dictionaryWord(' NoteFlow ')).toBe('NoteFlow')
    expect(dictionaryWord('two words')).toBeNull()
    expect(dictionaryWord('')).toBeNull()
    expect(dictionaryWord('x'.repeat(65))).toBeNull()
    expect(dictionaryWord(7)).toBeNull()
  })
})
