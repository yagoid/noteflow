// The two app themes the published notes (/notes) wear: NoteFlow Dark and NoteFlow Light, the
// values of `noteflow-dark` / `noteflow-light` in the app's src/lib/themes.ts (copied by hand:
// if those change, change them here). They are applied under the web's own data-theme, scoped to
// the note window (.nfn) so they never leak into the rest of the site (the web uses some of the
// same variable names with other values, e.g. --accent).

type Triple = string

const VARS = ['--bg-0', '--bg-1', '--bg-2', '--bg-3', '--border', '--text', '--text-muted', '--accent', '--accent-2',
  '--accent-3', '--red', '--cyan', '--purple', '--bg-editor', '--orange', '--pink'] as const
type Palette = Record<(typeof VARS)[number], Triple>

const DARK: Palette = {
  '--bg-0': '12 12 17', '--bg-1': '16 16 23', '--bg-2': '21 21 28', '--bg-3': '27 27 35',
  '--border': '45 44 52', '--text': '236 234 224', '--text-muted': '166 163 154',
  '--accent': '245 166 35', '--accent-2': '96 166 150', '--accent-3': '240 160 48',
  '--red': '244 71 71', '--cyan': '79 195 247', '--purple': '197 134 192',
  '--bg-editor': '20 20 27', '--orange': '255 130 40', '--pink': '255 80 160',
}

const LIGHT: Palette = {
  '--bg-0': '231 223 204', '--bg-1': '239 232 216', '--bg-2': '245 239 224', '--bg-3': '235 227 208',
  '--border': '205 192 168', '--text': '42 38 32', '--text-muted': '108 102 86',
  '--accent': '184 117 20', '--accent-2': '58 130 116', '--accent-3': '240 160 48',
  '--red': '188 72 60', '--cyan': '40 138 150', '--purple': '108 86 180',
  '--bg-editor': '247 242 230', '--orange': '168 110 40', '--pink': '168 78 124',
}

/** The colours a section or a group can take: TAG_COLOR_VARS of the app's src/lib/tagColors.ts. */
export const TAG_COLORS = ['--accent', '--accent-2', '--red', '--cyan', '--purple', '--text', '--orange', '--pink'] as const
export type TagColor = (typeof TAG_COLORS)[number]

/** Colour of a section / group name without an override: colorVar() of src/lib/tagColors.ts. */
export function colorOf(name: string): TagColor {
  let h = 0
  for (let i = 0; i < name.length; i++) h = ((h * 31) + name.charCodeAt(i)) >>> 0
  return TAG_COLORS[h % TAG_COLORS.length]
}

const rgb = (t: Triple) => t.split(' ').map(Number)
const luminance = (t: Triple) => {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
  const [r, g, b] = rgb(t)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}
const contrast = (a: Triple, b: Triple) => {
  const [la, lb] = [luminance(a), luminance(b)]
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** Ink on a solid tag colour: --bg-0 or --text, whichever contrasts more (resolveSectionInk of the app). */
function inkOn(p: Palette, color: TagColor): string {
  return contrast(p[color], p['--text']) > contrast(p[color], p['--bg-0']) ? 'rgb(var(--text))' : 'rgb(var(--bg-0))'
}

function block(p: Palette): string {
  const vars = VARS.map((v) => `${v}: ${p[v]};`).join(' ')
  const inks = TAG_COLORS.map((c) => `--ink${c.slice(1)}: ${inkOn(p, c)};`).join(' ')
  return `${vars} ${inks}`
}

/** CSS of both palettes, keyed on the web's data-theme (dark is the default). */
export function themeCss(): string {
  return `.nfn { color-scheme: dark; ${block(DARK)} }\n` +
    `[data-theme="light"] .nfn { color-scheme: light; ${block(LIGHT)} }`
}
