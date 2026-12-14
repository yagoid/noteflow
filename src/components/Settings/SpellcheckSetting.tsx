import { useEffect, useMemo } from 'react'
import { X } from 'lucide-react'
import { tf } from '../../i18n/format'
import { useT } from '../../i18n/useT'
import { MAX_SPELLCHECK_LANGUAGES } from '../../lib/spellcheckLanguage'
import { useLanguageStore } from '../../stores/languageStore'
import { useSpellcheckStore } from '../../stores/spellcheckStore'
import { SettingsSegmented, SettingsToggle } from './ui'

/**
 * Settings → Editor: the spell checker's switch and its dictionaries (this computer only:
 * settings.json → `spellcheck`). Automatic lists the dictionaries in use; Choose lets the
 * user name them. On macOS the system detects the language, so there is nothing to choose.
 */
export function SpellcheckSetting() {
  const t = useT()
  const s = t.settings.editor
  const lang = useLanguageStore((st) => st.lang)
  const { loaded, enabled, languages, effective, available, systemDetects, ensureLoaded, set } = useSpellcheckStore()
  useEffect(() => { void ensureLoaded() }, [ensureLoaded])

  const nameOf = useMemo(() => {
    let names: Intl.DisplayNames | null = null
    try { names = new Intl.DisplayNames([lang], { type: 'language' }) } catch { /* the code is shown */ }
    return (code: string) => {
      try { return names?.of(code) ?? code } catch { return code }
    }
  }, [lang])
  const addable = useMemo(
    () => available
      .filter((code) => !languages?.includes(code))
      .map((code) => ({ code, name: nameOf(code) }))
      .sort((a, b) => a.name.localeCompare(b.name, lang)),
    [available, languages, nameOf, lang],
  )

  const choose = (mode: 'auto' | 'choose') => {
    if (mode === 'auto') return void set({ languages: null })
    const start = effective.length > 0 ? effective : [available.find((c) => c === 'en-US') ?? available[0]].filter(Boolean)
    void set({ languages: start })
  }

  return (
    <section>
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono font-medium text-text">{s.spellcheck}</p>
          <p className="text-[11px] font-mono text-text-muted mt-1">{s.spellcheckHint}</p>
        </div>
        <SettingsToggle on={enabled} title={s.spellcheck} disabled={!loaded} onToggle={() => void set({ enabled: !enabled })} />
      </div>
      {loaded && enabled && (systemDetects ? (
        <p className="mt-3 text-[11px] font-mono text-text-muted">{s.spellcheckSystemDetects}</p>
      ) : (
        <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between gap-4">
            <p className="text-[11px] font-mono text-text">{s.spellcheckDictionaries}</p>
            <SettingsSegmented
              label={s.spellcheckDictionaries}
              options={[{ value: 'auto', label: s.spellcheckAuto }, { value: 'choose', label: s.spellcheckChoose }] as const}
              value={languages ? 'choose' : 'auto'}
              onChange={choose}
            />
          </div>
          {languages ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-mono">
              {languages.map((code) => (
                <span key={code} className="inline-flex items-center gap-1 text-text">
                  {nameOf(code)}
                  <button
                    type="button"
                    aria-label={tf(s.spellcheckRemove, { name: nameOf(code) })}
                    title={tf(s.spellcheckRemove, { name: nameOf(code) })}
                    disabled={languages.length === 1}
                    onClick={() => void set({ languages: languages.filter((c) => c !== code) })}
                    className="p-0.5 rounded text-text-muted hover:text-text disabled:opacity-30 disabled:pointer-events-none transition-colors"
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
              {languages.length < MAX_SPELLCHECK_LANGUAGES ? (
                <select
                  aria-label={s.spellcheckAdd}
                  value=""
                  onChange={(e) => { if (e.target.value) void set({ languages: [...languages, e.target.value] }) }}
                  className="bg-transparent border-solid border border-border rounded-md px-1.5 py-0.5 text-[11px] font-mono text-text-muted hover:text-text outline-none focus:border-accent/50 transition-colors"
                >
                  <option value="" disabled>{s.spellcheckAdd}</option>
                  {addable.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
                </select>
              ) : (
                <span className="text-text-muted">{tf(s.spellcheckMax, { n: MAX_SPELLCHECK_LANGUAGES })}</span>
              )}
            </div>
          ) : (
            <p className="text-[11px] font-mono text-text-muted">
              {effective.length > 0
                ? <><span className="text-text">{effective.map(nameOf).join(' · ')}</span> — {s.spellcheckAutoHint}</>
                : s.spellcheckNone}
            </p>
          )}
        </div>
      ))}
    </section>
  )
}
