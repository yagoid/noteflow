// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import { schemaExtensions } from '../../src/components/Editor/editorExtensions'
import { htmlFromMarkdown } from '../../src/lib/markdownHtml'
import { DOMParser } from '@tiptap/pm/model'
import { blockSpellchecked, coveredLanguages, langStatsOf, langVerdict } from '../../src/lib/spellcheckLanguage'
import { spellcheckSkips } from '../../src/lib/spellcheckScope'

const ES_EN = coveredLanguages(['es-ES', 'en-US'])
const ES = coveredLanguages(['es-ES'])
const verdict = (text: string, covered = ES_EN) => langVerdict(langStatsOf(text), covered)

describe('langVerdict', () => {
  it('tells a text in a language without a dictionary', () => {
    expect(verdict('Das ist ein kurzer Text, und die Katze schläft auf dem Sofa.')).toBe('uncovered')
    expect(verdict('Le chat dort sur le canapé et il ne veut pas se lever.')).toBe('uncovered')
    expect(verdict('O sistema não funciona quando a internet está lenta e os dados não chegam.')).toBe('uncovered')
    expect(verdict('This is a test of the system and it should work.', ES)).toBe('uncovered')
    expect(verdict('Это очень длинный текст на русском языке без словаря.')).toBe('uncovered')
  })

  it('checks a text in a covered language', () => {
    expect(verdict('El sistema no funciona cuando la conexión es lenta y los datos no llegan.')).toBe('covered')
    expect(verdict('This is a test of the system and it should work.')).toBe('covered')
    expect(verdict('Это очень длинный текст на русском языке.', coveredLanguages(['ru']))).toBe('covered')
  })

  it('is unsure about short or unclear text', () => {
    expect(verdict('Danke schön')).toBe('unknown')
    expect(verdict('Deploy pipeline staging production rollback')).toBe('unknown')
  })

  it('does not take a covered close language for an uncovered one', () => {
    // Catalan and Spanish share most frequent words: a Spanish text stays checked.
    expect(verdict('El sistema no funciona cuando la conexión es lenta y los datos no llegan.', ES)).toBe('covered')
  })
})

describe('blockSpellchecked', () => {
  it('follows the block when it is clear, else its section; in doubt it checks', () => {
    expect(blockSpellchecked('uncovered', 'covered')).toBe(false)
    expect(blockSpellchecked('covered', 'uncovered')).toBe(true)
    expect(blockSpellchecked('unknown', 'uncovered')).toBe(false)
    expect(blockSpellchecked('unknown', 'unknown')).toBe(true)
  })
})

describe('coveredLanguages', () => {
  it('reduces dictionaries to their languages', () => {
    expect([...coveredLanguages(['es-419', 'en-GB', 'sh'])]).toEqual(['es', 'en', 'sh', 'sr', 'hr', 'bs'])
  })
})

describe('spellcheckSkips', () => {
  const schema = getSchema(schemaExtensions())
  const docOf = (md: string) => {
    const el = document.createElement('div')
    el.innerHTML = htmlFromMarkdown(md)
    return DOMParser.fromSchema(schema).parse(el)
  }
  const skipped = (md: string, covered: ReadonlySet<string> | null = ES_EN) => {
    const doc = docOf(md)
    return spellcheckSkips(doc, covered).map((s) => (s.block ? `[${doc.nodeAt(s.from)?.type.name}]` : doc.textBetween(s.from, s.to)))
  }

  it('skips code, links, URLs and addresses', () => {
    expect(skipped('Mira `npm run dev` en [la guía](https://x.test) o https://noteflow.dev, y escribe a ana@x.test.\n\n```\ncodigo\n```'))
      .toEqual(['npm run dev', 'la guía', 'https://noteflow.dev,', 'ana@x.test', '[codeBlock]'])
  })

  it('skips a paragraph in a language without a dictionary, and short ones in such a section', () => {
    const md = '# Notizen\n\nDas ist ein kurzer Text, und die Katze schläft auf dem Sofa.\n\nDanke schön'
    expect(skipped(md)).toEqual(['[heading]', '[paragraph]', '[paragraph]'])
    // In a section that mixes it with a covered language, only the clear paragraph goes.
    const mixed = `${md}\n\nEl sistema no funciona cuando la conexión es lenta y los datos no llegan a tiempo.`
    expect(skipped(mixed)).toEqual(['[paragraph]'])
    // The system detects the language (macOS) or the dictionaries aren't known: only code and links.
    expect(skipped(md, null)).toEqual([])
  })

  it('checks short blocks of a section in a covered language', () => {
    expect(skipped('# Notas\n\nHola\n\nEl sistema no funciona cuando la conexión es lenta y los datos no llegan.')).toEqual([])
  })
})
