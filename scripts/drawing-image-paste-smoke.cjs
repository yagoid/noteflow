// Run after npm run build. A real Excalidraw canvas receives a clipboard PNG in a
// throwaway Electron profile. The system clipboard and the user's notes are untouched.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { expect } = require('playwright/test')
const { REPO, launchElectron, closeApp } = require('./lib/capture-kit.cjs')
const { ID, seedNotes } = require('./lib/demo-notes.cjs')

// The same unique colour must be painted by the editor both before and after reload.
function canvasHasImage([red, green, blue]) {
  for (const canvas of document.querySelectorAll('.excalidraw canvas')) {
    if (!canvas.width || !canvas.height) continue
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    for (let i = 0; i < pixels.length; i += 16) {
      if (pixels[i] === red && pixels[i + 1] === green && pixels[i + 2] === blue) return true
    }
  }
  return false
}

async function pastePng(colour) {
  const sample = document.createElement('canvas')
  sample.width = 64
  sample.height = 32
  const ink = sample.getContext('2d')
  ink.fillStyle = colour
  ink.fillRect(0, 0, 64, 32)
  const png = await new Promise((resolve) => sample.toBlob(resolve, 'image/png'))
  const data = new DataTransfer()
  data.items.add(new File([png], 'screenshot.png', { type: 'image/png' }))
  document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
}

async function main() {
  const section = {
    id: 'spaste', name: 'Image paste', content: [
      '<!-- drawing -->', '```excalidraw', '{"type":"excalidraw","version":2}',
      '{"id":"box","type":"rectangle","x":0,"y":0,"width":120,"height":60}',
      '```', '<!-- /drawing -->',
    ].join('\n'),
  }
  const ctx = await launchElectron({
    appDir: REPO, scale: 1, size: { width: 1080, height: 800 }, tmpPrefix: 'nf-drawing-paste-',
    seed({ notes, profile }) {
      seedNotes(notes, 'en', { [ID.launch]: [section] })
      fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
        language: 'en', theme: 'noteflow-light', openAtLogin: false,
        uiState: { activeNoteId: ID.launch, activeSectionId: section.id },
      }))
    },
  })
  try {
    const { page } = ctx
    const edit = page.locator('.drawing-edit')
    const ready = page.locator('[data-drawing-ready="true"]')
    await edit.click()
    await ready.waitFor()
    // Hover puts the intended insertion point on the canvas. Paste is the first edit.
    const canvas = ready.locator('canvas.excalidraw__canvas.interactive')
    await canvas.hover()
    await page.evaluate(pastePng, '#f22aba')
    await page.waitForFunction(canvasHasImage, [242, 42, 186])
    await page.locator('[data-drawing-done]').click()
    const picture = page.locator('.drawing-preview svg image')
    await picture.waitFor({ state: 'attached' })
    assert.doesNotMatch(await edit.getAttribute('title'), /Mermaid/)
    const folder = fs.readdirSync(ctx.notes).find((name) => name.endsWith(ID.launch))
    const stored = path.join(ctx.notes, folder, section.id + '.md')
    await expect.poll(() => fs.readFileSync(stored, 'utf8')).toContain('data:image/png;base64,')
    const readRecords = () => fs.readFileSync(stored, 'utf8').split(/\r?\n/).filter((line) => line.startsWith('{')).map(JSON.parse)
    const records = readRecords()
    assert.ok(records.some((el) => el.id === 'box'))
    assert.equal(records.find((el) => el.type === 'image').fileId, records.find((row) => row.file).file.id)
    await page.reload()
    await picture.waitFor({ state: 'attached' })
    await edit.click()
    await ready.waitFor()
    await page.waitForFunction(canvasHasImage, [242, 42, 186])
    // Close with one completed edit and another paste still reading. Only the completed
    // image should join the rectangle and the original PNG on disk.
    await canvas.hover({ position: { x: 320, y: 280 } })
    await page.evaluate(pastePng, '#2afa44')
    await page.waitForFunction(canvasHasImage, [42, 250, 68])
    await canvas.hover()
    await page.evaluate(() => { crypto.subtle.digest = () => new Promise(() => {}) })
    await page.evaluate(pastePng, '#abcdef')
    const done = page.locator('[data-drawing-done]')
    await expect(done).toBeDisabled()
    await page.keyboard.press('Control+Shift+Enter')
    await expect(done).toBeVisible()
    await page.evaluate(() => window.dispatchEvent(new Event('beforeunload')))
    await expect.poll(() => readRecords().filter((row) => row.file).length).toBe(2)
    const saved = readRecords()
    assert.ok(saved.some((el) => el.id === 'box'))
    const images = saved.filter((el) => el.type === 'image')
    assert.equal(images.length, 2)
    for (const image of images) assert.ok(saved.some((row) => row.file?.id === image.fileId))
    console.log('PNG pasted, saved, previewed and reopened. Closing mid-paste kept completed edits.')
  } finally {
    await closeApp(ctx)
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1 })
