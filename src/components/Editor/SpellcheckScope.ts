import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { coveredLanguages } from '../../lib/spellcheckLanguage'
import { spellcheckSkips } from '../../lib/spellcheckScope'
import { useSpellcheckStore } from '../../stores/spellcheckStore'

// Spell check in the note editor (the editor root has spellcheck="true"; Chromium underlines
// nothing while the switch of Settings → Editor is off). This leaves out code, links, URLs and
// e-mail addresses, struck-through text and done tasks, name-like words and the built-in word
// list, and the blocks written in a language the dictionaries don't cover (lib/spellcheckScope.ts), with `spellcheck="false"` decorations: the schema — shared with the
// md↔html round-trip tests — stays as it is. Context: `.agents/context/editor/spellcheck.md`.

const spellcheckKey = new PluginKey<DecorationSet>('spellcheckScope')
const OFF = { spellcheck: 'false' }
/** After a change of the switch or the dictionaries, when to have the text checked again. */
const RECHECK_DELAY_MS = 500

function decorationsFor(doc: PMNode): DecorationSet {
  // Also while the switch is off: Chromium marks nothing then, and switching it on or off
  // changes no attribute that the checker could race against.
  const { loaded, systemDetects, effective } = useSpellcheckStore.getState()
  const covered = loaded && !systemDetects && effective.length > 0 ? coveredLanguages(effective) : null
  const decorations = spellcheckSkips(doc, covered).map((s) => (s.block
    ? Decoration.node(s.from, s.to, OFF)
    : Decoration.inline(s.from, s.to, OFF)))
  return DecorationSet.create(doc, decorations)
}

export const SpellcheckScope = Extension.create({
  name: 'spellcheckScope',

  // Load the switch and the dictionaries (and follow their changes) with the first editor of the window.
  onCreate() {
    void useSpellcheckStore.getState().ensureLoaded()
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: spellcheckKey,
        state: {
          init: (_config, state) => decorationsFor(state.doc),
          apply: (tr, value, _old, state) => (tr.docChanged || tr.getMeta(spellcheckKey) ? decorationsFor(state.doc) : value),
        },
        props: {
          decorations: (state) => spellcheckKey.getState(state),
        },
        view(editorView) {
          // Switched on / off or other dictionaries (Settings → Editor, any window): recompute.
          let recheck: ReturnType<typeof setTimeout> | undefined
          const off = useSpellcheckStore.subscribe((s, prev) => {
            if (s.enabled === prev.enabled && s.effective === prev.effective && s.loaded === prev.loaded) return
            if (editorView.isDestroyed) return
            editorView.dispatch(editorView.state.tr.setMeta(spellcheckKey, true))
            // Chromium checks the text already there again only when its `spellcheck` flips:
            // switched back on it would show no marks, with other dictionaries the old ones.
            // Later than main's message: the checker's own switch reaches the page on its own.
            if (!prev.loaded || !s.enabled) return
            clearTimeout(recheck)
            recheck = setTimeout(() => {
              const { dom } = editorView
              if (editorView.isDestroyed) return
              dom.setAttribute('spellcheck', 'false')
              requestAnimationFrame(() => { if (!editorView.isDestroyed) dom.setAttribute('spellcheck', 'true') })
            }, RECHECK_DELAY_MS)
          })
          return {
            destroy: () => {
              clearTimeout(recheck)
              off()
            },
          }
        },
      }),
    ]
  },
})
