import { create } from 'zustand'
import type { SpellcheckStatus } from '../types'

// Spell check on this computer: the switch and the dictionaries in use. Main owns them
// (settings.json → `spellcheck`, per device) and pushes every change to every window
// (`spellcheck:changed`: Settings → Editor, or automatic dictionaries after a change of the
// app's language). Loaded lazily by the first editor of the window (SpellcheckScope) or by
// Settings → Editor. Context: `.agents/context/editor/spellcheck.md`.

interface SpellcheckState extends SpellcheckStatus {
  loaded: boolean
  /** First call loads + subscribes to main's changes; later calls are no-ops. */
  ensureLoaded: () => Promise<void>
  set: (patch: { enabled?: boolean; languages?: string[] | null }) => Promise<void>
}

let loadPromise: Promise<void> | null = null

export const useSpellcheckStore = create<SpellcheckState>((set) => ({
  loaded: false,
  enabled: true,
  languages: null,
  effective: [],
  available: [],
  systemDetects: false,

  ensureLoaded: () => {
    if (loadPromise) return loadPromise
    window.noteflow.onSpellcheckChanged((status) => set({ ...status, loaded: true }))
    loadPromise = window.noteflow.spellcheckGet()
      .then((status) => set({ ...status, loaded: true }))
      .catch((err) => console.error('Failed to load the spell check setting:', err))
    return loadPromise
  },

  set: async (patch) => {
    const status = await window.noteflow.spellcheckSet(patch)
    set({ ...status, loaded: true })
  },
}))
