import { describe, expect, it } from 'vitest'
import fs from 'fs'
import path from 'path'
import {
  CONFIRM_FALLBACK_LOOK,
  CONFIRM_IDS,
  confirmWindowHtml,
  contrastRatio,
  escapeHtml,
  parseTriplet,
  sanitizeConfirmLook,
  tripletHex,
  type ConfirmContent,
} from '../../electron/confirmWindowLook'

// The in-app confirmation window of main (electron/confirmWindow.ts): its colours and its page.

const DARK = { scheme: 'dark', bg: '16 16 23', line: '45 44 52', ink: '236 234 224', dim: '166 163 154' }
const LIGHT = { scheme: 'light', bg: '239 232 216', line: '205 192 168', ink: '42 38 32', dim: '108 102 86' }

const content: ConfirmContent = {
  title: 'Let agents run commands without asking?',
  detail: ['First paragraph.', '  ', 'Second <b>paragraph</b>.'],
  confirm: 'Run commands without asking',
  cancel: 'Cancel',
  tone: 'warn',
  lang: 'es',
}

describe('confirm window: the colours it takes from the theme', () => {
  it('parses "r g b" triplets only', () => {
    expect(parseTriplet('16 16 23')).toEqual([16, 16, 23])
    expect(parseTriplet(' 0 0 0 ')).toEqual([0, 0, 0])
    for (const bad of ['256 0 0', '#101017', 'rgb(1,2,3)', '1 2', '', null, 12, '1 2 3; color: red']) expect(parseTriplet(bad)).toBeNull()
  })

  it('takes a theme that reads well, as it is', () => {
    expect(sanitizeConfirmLook(DARK, 'light')).toEqual(DARK)
    expect(sanitizeConfirmLook(LIGHT, 'dark')).toEqual(LIGHT)
  })

  it('falls back to NoteFlow Dark / Light when a colour is missing, malformed or does not read', () => {
    expect(sanitizeConfirmLook(null, 'dark')).toEqual(CONFIRM_FALLBACK_LOOK.dark)
    expect(sanitizeConfirmLook(undefined, 'light')).toEqual(CONFIRM_FALLBACK_LOOK.light)
    expect(sanitizeConfirmLook({ ...DARK, ink: 'red' }, 'light')).toEqual(CONFIRM_FALLBACK_LOOK.dark)
    // Text the colour of the background: a page cannot hide the warning.
    expect(sanitizeConfirmLook({ ...DARK, ink: DARK.bg }, 'dark')).toEqual(CONFIRM_FALLBACK_LOOK.dark)
    expect(sanitizeConfirmLook({ ...DARK, dim: '30 30 38' }, 'dark')).toEqual(CONFIRM_FALLBACK_LOOK.dark)
    // A scheme that does not match the background.
    expect(sanitizeConfirmLook({ ...LIGHT, scheme: 'dark' }, 'dark')).toEqual(CONFIRM_FALLBACK_LOOK.dark)
    // No scheme: the one given.
    expect(sanitizeConfirmLook({ ...DARK, scheme: undefined }, 'dark')).toEqual(DARK)
  })

  it('the fallbacks read well', () => {
    for (const look of Object.values(CONFIRM_FALLBACK_LOOK)) {
      expect(contrastRatio(parseTriplet(look.ink)!, parseTriplet(look.bg)!)).toBeGreaterThanOrEqual(4.5)
      expect(sanitizeConfirmLook(look, look.scheme)).toEqual(look)
    }
    expect(tripletHex('16 16 23')).toBe('#101017')
  })
})

describe('confirm window: its page', () => {
  const html = confirmWindowHtml(content, DARK as never)

  it('has no script and a CSP that allows none', () => {
    expect(html).not.toMatch(/<script/i)
    expect(html).not.toMatch(/\son[a-z]+=/i)
    expect(html).toContain(`content="default-src 'none'; style-src 'unsafe-inline'"`)
  })

  it('escapes every text, drops blank paragraphs, and carries the ids the preload wires', () => {
    expect(html).toContain('<p>Second &lt;b&gt;paragraph&lt;/b&gt;.</p>')
    expect(html.match(/<p>/g)).toHaveLength(2)
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
    for (const id of Object.values(CONFIRM_IDS)) expect(html).toContain(`id="${id}"`)
    expect(html).toContain('<html lang="es">')
    // Cancel first (the order the focus moves in), confirm last.
    expect(html.indexOf(`id="${CONFIRM_IDS.cancel}"`)).toBeLessThan(html.indexOf(`id="${CONFIRM_IDS.confirm}"`))
  })

  it("'warn' marks the title and the confirm button; a note goes behind the warning rule", () => {
    expect(html).toContain('class="warn"')
    expect(html).toContain('class="mark"')
    const plain = confirmWindowHtml({ ...content, tone: 'default', note: 'Commands run without asking.' }, DARK as never)
    expect(plain).not.toContain('class="mark"')
    expect(plain).toContain('<p class="note">Commands run without asking.</p>')
  })

  it('the preload only wires those ids and exposes nothing to the page', () => {
    const preload = fs.readFileSync(path.join(__dirname, '../../electron/confirmPreload.ts'), 'utf-8')
    expect(preload).not.toMatch(/contextBridge\.|exposeInMainWorld/)
    for (const id of Object.values(CONFIRM_IDS)) expect(preload).toContain(`getElementById('${id}')`)
  })

  it('main takes the answer only from that window, sandboxed and isolated', () => {
    const main = fs.readFileSync(path.join(__dirname, '../../electron/confirmWindow.ts'), 'utf-8')
    expect(main).toMatch(/event\.sender\.id === active\.win\.webContents\.id && event\.senderFrame === event\.sender\.mainFrame/)
    expect(main.match(/!fromActive\(event\)/g)).toHaveLength(2)
    // A yes too soon is answered, so the preload gives the buttons back.
    expect(main).toMatch(/event\.sender\.send\('confirm-window:not-armed'\)/)
    const preload = fs.readFileSync(path.join(__dirname, '../../electron/confirmPreload.ts'), 'utf-8')
    expect(preload).toMatch(/ipcRenderer\.on\('confirm-window:not-armed'[\s\S]*answered = false/)
    expect(main).toMatch(/sandbox: true/)
    expect(main).toMatch(/contextIsolation: true/)
    expect(main).toMatch(/nodeIntegration: false/)
  })
})
