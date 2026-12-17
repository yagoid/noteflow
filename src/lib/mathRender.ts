// TeX → HTML with KaTeX, loaded the first time a formula shows. What nothing here
// does: throw, fetch anything, or run what a formula says (`trust: false`).
// Decisions: `.agents/context/editor/math.md` § "Pintado".

type Katex = typeof import('./mathKatex').default

let katex: Katex | null = null
let loading: Promise<boolean> | null = null

/** Loads KaTeX once. False: it couldn't be (the formulas keep showing their source). */
export function loadKatex(): Promise<boolean> {
  loading ??= import('./mathKatex').then(
    (m) => { katex = m.default; return true },
    (err) => { console.error('[math] KaTeX not loaded:', err); loading = null; return false },
  )
  return loading
}

/** Longer than any real formula: KaTeX would hold the window for a while. */
export const MAX_TEX_LENGTH = 10_000

/** `error`: KaTeX's message, in English; null for a formula over MAX_TEX_LENGTH (the UI says it). */
export type RenderedMath = { html: string; error: null } | { html: null; error: string | null }

// The same formula is painted again on every keystroke of the chat's streaming, every
// hover of a preview, every editor opened: bounded by entries and by the size of the HTML.
const CACHE_ENTRIES = 600
const CACHE_CHARS = 6_000_000
const cache = new Map<string, RenderedMath>()
let cacheChars = 0
const sizeOf = (r: RenderedMath) => (r.html ?? r.error ?? '').length

function remember(key: string, result: RenderedMath): void {
  cache.set(key, result)
  cacheChars += sizeOf(result)
  for (const [oldest, value] of cache) {
    if (cache.size <= CACHE_ENTRIES && cacheChars <= CACHE_CHARS) break
    cache.delete(oldest)
    cacheChars -= sizeOf(value)
  }
}

/** The formula as HTML, or why it can't be. Null while KaTeX isn't loaded (loadKatex). */
export function renderMath(tex: string, display: boolean): RenderedMath | null {
  if (!katex) return null
  const key = (display ? 'D' : 'I') + tex
  const hit = cache.get(key)
  if (hit) {
    // Most recently used last.
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  let result: RenderedMath
  if (tex.length > MAX_TEX_LENGTH) {
    result = { html: null, error: null }
  } else {
    try {
      result = {
        html: katex.renderToString(tex, {
          displayMode: display,
          throwOnError: true,
          strict: 'ignore',
          trust: false,
          maxSize: 50,
          maxExpand: 1000,
          // KaTeX writes the formula's own definitions here: a new one each time, or a
          // `\gdef` would change the formulas rendered after it.
          macros: {},
        }),
        error: null,
      }
    } catch (err) {
      // A ParseError (which underlines the place with combining characters), or a stack
      // overflow on absurd nesting.
      const message = err instanceof Error ? err.message : String(err)
      result = { html: null, error: message.replace(/^KaTeX parse error:\s*/, '').replace(/\u0332/g, '') }
    }
  }
  remember(key, result)
  return result
}
