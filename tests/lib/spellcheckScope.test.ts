// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import { DOMParser } from '@tiptap/pm/model'
import { schemaExtensions } from '../../src/components/Editor/editorExtensions'
import { htmlFromMarkdown } from '../../src/lib/markdownHtml'
import { coveredLanguages } from '../../src/lib/spellcheckLanguage'
import { nameLikeRanges, spellcheckSkips } from '../../src/lib/spellcheckScope'
import { SPELLCHECK_ALLOWLIST, allowlisted } from '../../src/lib/spellcheckAllowlist'

const names = (text: string, capitalNames = true) => nameLikeRanges(text, capitalNames).map(([from, to]) => text.slice(from, to))

describe('nameLikeRanges', () => {
  it('skips inner capitals, all-caps words, digits and underscores', () => {
    expect(names('PowerToys Command Palette')).toEqual(['PowerToys', 'Command', 'Palette'])
    expect(names('YouTube (vídeos del grafo de Obsidian)')).toEqual(['YouTube', 'Obsidian'])
    expect(names('Galería de servidores MCP de VS Code (registro MCP de GitHub)'))
      .toEqual(['MCP', 'VS', 'Code', 'MCP', 'GitHub'])
    expect(names('el iPhone, la v2 y mi_variable')).toEqual(['iPhone', 'v2', 'mi_variable'])
  })

  it('skips paths and bare domains whole', () => {
    expect(names('r/unixporn')).toEqual(['r/unixporn'])
    expect(names('daily.dev (Squads)')).toEqual(['daily.dev', 'Squads'])
    expect(names('draculatheme.com y los ports de Catppuccin')).toEqual(['draculatheme.com', 'Catppuccin'])
    expect(names('instala desde skills.sh.')).toEqual(['skills.sh'])
    expect(names('entre a/b y 1/2')).toEqual(['a/b'])
  })

  it('skips a capitalized word only where no sentence starts', () => {
    expect(names('Omarchy Store')).toEqual(['Store'])
    expect(names('Marketplace de plugins de Claude Code')).toEqual(['plugins', 'Claude', 'Code'])
    expect(names('Omarchy (app del día y de la semana)')).toEqual([])
    // Unless the allowlist has it.
    expect(names('Flathub (app del día) y Bluesky (feeds)')).toEqual(['Flathub', 'Bluesky'])
    expect(names('Hacker News (second-chance pool)')).toEqual(['News'])
    expect(names('Comunidad de midudev')).toEqual([])
    // After a full stop, a colon, ¿ ¡, an opening quote or an inline node, a sentence starts.
    expect(names('Lo dije. Luego: Nada. ¿Seguro? «Claro» ¡Vale!')).toEqual([])
    expect(names('fin￼Otra frase')).toEqual([])
    expect(names('dijo — Pedro')).toEqual(['Pedro'])
  })

  it('leaves capitalized words to the checker in German, where every noun has one', () => {
    expect(names('Das ist ein Text, und die Katze schläft auf dem Sofa.', false)).toEqual([])
    expect(names('Die Katze nutzt GitHub', false)).toEqual(['GitHub'])
  })

  it('still checks lower-case words and the first one of a sentence', () => {
    expect(names('Lo he escrtio tanbien así. Escrtio mal')).toEqual([])
  })

  it('never marks the allowlisted words, in any case or place, plurals too', () => {
    expect(names('Noteflow es una aplicación de notas')).toEqual(['Noteflow'])
    expect(names('uso noteflow y NOTEFLOW con NoteFlow; dibujo en excalidraw')).toEqual(['noteflow', 'NOTEFLOW', 'NoteFlow', 'excalidraw'])
    expect(names('Skills y una skill con su prompt. Prompts en github y GitHub')).toEqual(['Skills', 'skill', 'prompt', 'Prompts', 'github', 'GitHub'])
    expect(names('Hay que commitear lo hardcodeado y los fixes')).toEqual(['commitear', 'hardcodeado', 'fixes'])
    expect(names('He escrtio tanbien')).toEqual([])
  })
})

describe('spellcheckSkips: names, struck text and done tasks', () => {
  const schema = getSchema(schemaExtensions())
  const skipped = (md: string, dictionaries = ['es-ES', 'en-US']) => {
    const el = document.createElement('div')
    el.innerHTML = htmlFromMarkdown(md)
    const doc = DOMParser.fromSchema(schema).parse(el)
    return spellcheckSkips(doc, coveredLanguages(dictionaries))
      .map((s) => (s.block ? `[${doc.nodeAt(s.from)?.type.name}] ${doc.nodeAt(s.from)?.textContent}` : doc.textBetween(s.from, s.to)))
  }

  it('skips the text of a done task, its nested tasks too, and struck text', () => {
    const md = '- [x] Omarchy hecha\n  - [ ] subtarea anidada\n- [ ] pendiente escrtio\n\nTexto ~~tachado escrtio~~ y normal'
    expect(skipped(md)).toEqual(['[paragraph] Omarchy hecha', '[paragraph] subtarea anidada', 'tachado escrtio'])
  })

  it('skips names by the block: not the capitalized nouns of a German one', () => {
    expect(skipped('Mira los ports de Catppuccin en GitHub.\n\nDas ist ein Text, und die Katze schläft auf dem Sofa.', ['es-ES', 'de-DE']))
      .toEqual(['Catppuccin', 'GitHub'])
  })
})

describe('spellcheck allowlist', () => {
  it('holds lower-case single words', () => {
    for (const w of SPELLCHECK_ALLOWLIST) expect(w).toMatch(/^[a-z]+$/)
    expect(SPELLCHECK_ALLOWLIST.size).toBeGreaterThan(150)
  })

  it('keeps out what could be a slip of a common word', () => {
    for (const w of ['debian', 'vue', 'deno', 'ios', 'toml', 'ide', 'cli', 'escrtio', 'tanbien']) expect(allowlisted(w)).toBe(false)
    expect(allowlisted('Repos')).toBe(true)
    expect(allowlisted('Logueada')).toBe(true)
  })
})
