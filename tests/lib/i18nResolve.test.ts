import { describe, it, expect, afterEach, vi } from 'vitest'
import { resolveLang, getMessages } from '../../src/i18n'
import { resolveLang as resolveMain, getTrayMessages } from '../../electron/i18n'
import { formatDateToken } from '../../src/lib/snippets'
import { getDateLocale } from '../../src/i18n/dateLocale'
import { format } from 'date-fns'

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubLocale(language: string) {
  vi.stubGlobal('navigator', { language })
}

describe('resolveLang', () => {
  it('returns an explicit language as-is (ignores navigator)', () => {
    stubLocale('fr-FR')
    expect(resolveLang('en')).toBe('en')
    expect(resolveLang('es')).toBe('es')
  })

  it("resolves 'system' from navigator locale", () => {
    stubLocale('es-ES')
    expect(resolveLang('system')).toBe('es')
    stubLocale('es-MX')
    expect(resolveLang('system')).toBe('es')
    stubLocale('en-US')
    expect(resolveLang('system')).toBe('en')
  })

  it("falls back to English for unsupported locales", () => {
    stubLocale('fr-FR')
    expect(resolveLang('system')).toBe('en')
    stubLocale('de')
    expect(resolveLang('system')).toBe('en')
  })

  it("defaults to English when navigator is unavailable", () => {
    vi.stubGlobal('navigator', undefined)
    expect(resolveLang('system')).toBe('en')
  })
})

describe('getMessages', () => {
  it('returns the matching message tree', () => {
    expect(getMessages('es').settings.nav.general).toBe('General')
    expect(getMessages('en').settings.nav.appearance).toBe('Appearance')
    expect(getMessages('es').settings.nav.appearance).toBe('Apariencia')
  })
})

describe('Simplified Chinese', () => {
  it.each([
    ['zh-CN', 'zh-CN'], ['zh-SG', 'zh-CN'], ['zh-Hans', 'zh-CN'], ['zh_Hans_CN', 'zh-CN'],
    ['zh-TW', 'en'], ['zh-HK', 'en'], ['zh-Hant-CN', 'en'], ['es-MX', 'es'], ['fr', 'en'],
  ])('resolves %s consistently across processes', (locale, expected) => {
    stubLocale(locale)
    expect(resolveLang('system')).toBe(expected)
    expect(resolveMain(undefined, () => locale)).toBe(expected)
  })

  it('honours the explicit selection for notes, stickies and tray menus', () => {
    stubLocale('en-US')
    const lang = resolveLang('zh-CN')
    expect(getMessages(lang).settings.nav.general).toBe('常规')
    expect(getMessages(lang).sticky.fold).toBe('折叠便签')
    expect(getTrayMessages(resolveMain('zh-CN', () => 'en-US')).newNote).toBe('新建笔记')
  })

  it('renders Chinese dates in the UI and in snippets', () => {
    const date = new Date(2026, 10, 7)
    expect(format(date, getMessages('zh-CN').editor.task.dueFullFormat, { locale: getDateLocale('zh-CN') })).toBe('2026年11月7日 星期六')
    expect(formatDateToken(date, 'YYYY年M月D日 dddd', 'zh-CN')).toBe('2026年11月7日 星期六')
  })
})
