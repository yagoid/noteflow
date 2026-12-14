// Spell check: is a block of text written in a language the active dictionaries don't
// cover? Then the editor turns the checker off for it (components/Editor/SpellcheckScope.ts),
// or a German paragraph checked against Spanish and English would be all red. Pure.
//
// A rough guess by the most frequent words of each language, plus the script for the
// non-Latin ones. Conservative on purpose: only a clear verdict turns the checker off;
// in doubt the text is checked. Context: `.agents/context/editor/spellcheck.md`.

/** Dictionaries at most (the same cap as electron/spellcheck.ts, which main enforces). */
export const MAX_SPELLCHECK_LANGUAGES = 5

/** Very frequent words (articles, prepositions, pronouns…) of each language. */
const STOPWORDS: Record<string, string> = {
  en: 'the and of to is in that it for with was on are this be as have not you at but from they by or an which will would there their what we has can if my your been were about should could just also a i',
  es: 'el la los las de del que y en un una es por con para se no lo al como más pero sus su le ya este esta son también muy hay sin sobre todo cuando donde porque entre hasta desde ser está fue a o',
  fr: 'le la les de des du et est un une en que qui pour dans pas ne sur au aux avec ce cette il elle nous vous sont par plus mais ou être été très je on sa son ses leur comme tout',
  de: 'der die das und ist nicht ein eine einen dem den des zu mit sich auf für von auch es im ich sie wir aber wie wird werden oder noch bei nach war hat haben sind kann nur über wenn dass aus diese man',
  it: 'il lo la gli le di del della che e è un una per con non sono si nel nella da al alla anche come più ma questo questa ci ha ho essere molto perché quando tutto dei degli',
  pt: 'o a os as de do da dos das que e é um uma em no na nos nas para com não por se ao mais mas como foi são seu sua também isso este esta muito você ele ela quando onde já há',
  nl: 'de het een en van is dat op te in zijn niet met voor die er aan ook als maar om bij of door naar wordt worden nog dit wat kan heeft hebben we ik je zo uit dan',
  ca: 'el la els les de del i que en un una és per amb no es al als com més però aquest aquesta són també molt hi ha va seu seva quan on perquè tot fer sense sobre això',
  pl: 'i w na z nie się to jest że do o jak ale co tak po za od dla czy już przez jego jej są być był była może tylko oraz które który która ze we tym tego',
  cs: 'a je se na v že to s z do o jako ale by jsem jsou není pro tak už jak tento které který která byl bylo při také nebo',
  sv: 'och att det som en är av för på med till den har inte om ett var jag de så men vi kan från sig ska eller när man också alla hade efter vid mycket där',
  da: 'og at det som en er af for på med til den har ikke om et var jeg de så men vi kan fra sig skal eller når man også alle havde efter ved meget der hvor blev',
  nb: 'og at det som en er av for på med til den har ikke om et var jeg de så men vi kan fra seg skal eller når man også alle hadde etter ved mye der hvor ble',
  fi: 'ja on ei se että oli hän mutta kun niin kuin myös tai ovat olla sen tämä mitä vain jos minä me he ne nyt sitten voi ole kanssa jo vielä siitä mikä',
  ro: 'și de la în cu pe nu este sunt că din pentru care mai sau un o ce ca au fost iar dar se să lui ale acest această foarte',
  tr: 've bir bu da de için ile çok ne gibi daha ama var yok olarak olan değil ben sen biz o mi mı en kadar sonra şey her ya veya',
  hu: 'a az és hogy nem is egy van meg de ez el csak már ki mint még volt vagy ha sem azt ami aki kell lesz nagyon',
}

const LANGS = Object.keys(STOPWORDS)
const WORD_LANGS = new Map<string, number[]>()
LANGS.forEach((lang, i) => {
  for (const word of STOPWORDS[lang].split(' ')) {
    const langs = WORD_LANGS.get(word) ?? []
    if (!langs.includes(i)) langs.push(i)
    WORD_LANGS.set(word, langs)
  }
})

/** Non-Latin scripts and the languages written in them (Han and kana aren't checked at all). */
const SCRIPTS: [RegExp, string[]][] = [
  [/\p{Script=Cyrillic}/u, ['ru', 'uk', 'bg', 'sr', 'mk', 'be', 'tg']],
  [/\p{Script=Greek}/u, ['el']],
  [/\p{Script=Arabic}/u, ['ar', 'fa', 'ur']],
  [/\p{Script=Hebrew}/u, ['he']],
  [/\p{Script=Hangul}/u, ['ko']],
  [/\p{Script=Devanagari}/u, ['hi', 'mr', 'ne']],
  [/\p{Script=Tamil}/u, ['ta']],
  [/\p{Script=Armenian}/u, ['hy']],
  [/\p{Script=Thai}/u, ['th']],
]
const WORD_RE = /[\p{L}\p{M}]+/gu

/** What a block says about its language: counts that add up across blocks. */
export interface LangStats {
  /** Words (runs of letters). */
  words: number
  /** Words that are frequent words of each language (index of LANGS). */
  hits: number[]
  /** Words written in each non-Latin script (index of SCRIPTS). */
  scripts: number[]
}

export const emptyLangStats = (): LangStats => ({
  words: 0, hits: new Array(LANGS.length).fill(0), scripts: new Array(SCRIPTS.length).fill(0),
})

export function langStatsOf(text: string): LangStats {
  const stats = emptyLangStats()
  for (const [word] of text.toLowerCase().matchAll(WORD_RE)) {
    stats.words++
    const langs = WORD_LANGS.get(word)
    if (langs) for (const i of langs) stats.hits[i]++
    else if (!/^[a-zà-ɏ]/.test(word)) {
      const script = SCRIPTS.findIndex(([re]) => re.test(word[0]))
      if (script >= 0) stats.scripts[script]++
    }
  }
  return stats
}

export function addLangStats(into: LangStats, add: LangStats): LangStats {
  into.words += add.words
  add.hits.forEach((n, i) => { into.hits[i] += n })
  add.scripts.forEach((n, i) => { into.scripts[i] += n })
  return into
}

/** The language with the most frequent words in the text, if one leads (ties: null). */
export function dominantLanguage(stats: LangStats): string | null {
  const top = Math.max(...stats.hits)
  if (top === 0 || stats.hits.filter((n) => n === top).length > 1) return null
  return LANGS[stats.hits.indexOf(top)]
}

/** Base language codes the dictionaries cover (`es-419` → `es`; `sh` covers its family). */
export function coveredLanguages(dictionaries: readonly string[]): Set<string> {
  const out = new Set<string>()
  for (const code of dictionaries) {
    const lang = code.toLowerCase().split('-')[0]
    out.add(lang)
    if (lang === 'sh') ['sr', 'hr', 'bs'].forEach((l) => out.add(l))
    if (lang === 'nb' || lang === 'nn' || lang === 'no') ['nb', 'nn', 'no'].forEach((l) => out.add(l))
  }
  return out
}

/** Fewer words than this: the block alone says nothing (it follows its section). */
export const MIN_WORDS = 5
/** Frequent words of the dominant language needed, at least. */
const MIN_HITS = 3
/** …and how many more than the best covered language they must be. */
const DOMINANCE = 2
/** …and the share of the text they must be. */
const MIN_SHARE = 0.15

export type LangVerdict = 'covered' | 'uncovered' | 'unknown'

/** Is this text clearly in a language the dictionaries cover, clearly not, or unclear? */
export function langVerdict(stats: LangStats, covered: ReadonlySet<string>): LangVerdict {
  if (stats.words < MIN_WORDS) return 'unknown'
  // A text mostly in another script: its languages are the script's.
  const script = stats.scripts.reduce((best, n, i) => (n > (stats.scripts[best] ?? 0) ? i : best), 0)
  if (stats.scripts[script] * 2 > stats.words) {
    return SCRIPTS[script][1].some((l) => covered.has(l)) ? 'covered' : 'uncovered'
  }
  let bestCovered = 0
  let bestUncovered = 0
  stats.hits.forEach((n, i) => {
    if (covered.has(LANGS[i])) bestCovered = Math.max(bestCovered, n)
    else bestUncovered = Math.max(bestUncovered, n)
  })
  if (bestUncovered >= MIN_HITS && bestUncovered >= DOMINANCE * bestCovered && bestUncovered >= MIN_SHARE * stats.words) {
    return 'uncovered'
  }
  return bestCovered >= 2 && bestCovered >= bestUncovered ? 'covered' : 'unknown'
}

/** Does the checker look at a block? Its own clear verdict, else its section's; in doubt, yes. */
export function blockSpellchecked(own: LangVerdict, section: LangVerdict): boolean {
  return own === 'unknown' ? section !== 'uncovered' : own !== 'uncovered'
}
