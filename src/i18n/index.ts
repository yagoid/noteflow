import { en, type Messages } from './en'
import { zhCN } from './zh-CN'
import { es } from './es'
import type { Lang, LanguageSetting } from './types'

export type { Lang, LanguageSetting } from './types'
export type { Messages } from './en'
// `en` is re-exported as the reference message tree (used as the default dict
// before the store initialises).
export { en }
export { tf, plural } from './format'

/** Returns the message tree for a resolved language. */
export function getMessages(lang: Lang): Messages {
  return lang === 'zh-CN' ? zhCN : lang === 'es' ? es : en
}

/**
 * Resolves a user setting to a concrete language. For 'system' we read the
 * browser locale (Electron mirrors the OS locale into `navigator.language`) and
 * fall back to English for unsupported locales.
 */
export function resolveLang(setting: LanguageSetting): Lang {
  if (setting === 'en' || setting === 'es' || setting === 'zh-CN') return setting
  const locale = typeof navigator !== 'undefined' ? navigator.language : ''
  // An explicit script takes precedence over the region (e.g. zh-Hant-CN).
  const [language, variant] = (locale || '').toLowerCase().split(/[-_]/)
  if (language === 'zh' && ['cn', 'sg', 'hans'].includes(variant)) return 'zh-CN'
  return language === 'es' ? 'es' : 'en'
}
