import fs from 'fs'
import path from 'path'
import { describe, it, expect } from 'vitest'

// .noteflow is NoteFlow's own format, so on every platform the app is its handler; the types
// of others (.md / .txt) are only offered (.agents/context/release/builder.md).
const read = (p: string) => fs.readFileSync(path.resolve(__dirname, '../..', p), 'utf-8')
const build = JSON.parse(read('package.json')).build

describe('file associations', () => {
  it('NSIS: default handler of .noteflow only, and the uninstall takes it back', () => {
    const nsh = read('build/nsis-include.nsh')
    const defaults = [...nsh.matchAll(/WriteRegStr SHELL_CONTEXT "Software\\Classes\\(\.\w+)" "" "([^"]+)"/g)].map((m) => [m[1], m[2]])
    expect(defaults).toEqual([['.noteflow', 'NoteFlow.noteflow']])
    expect(nsh).toContain('WriteRegStr SHELL_CONTEXT "Software\\Classes\\NoteFlow.noteflow\\shell\\open\\command"')
    expect(nsh).toMatch(/\$\{if\} \$0 == "NoteFlow\.noteflow"\s+DeleteRegValue SHELL_CONTEXT "Software\\Classes\\\.noteflow" ""/)
    expect(nsh).toContain('DeleteRegKey SHELL_CONTEXT "Software\\Classes\\NoteFlow.noteflow"')
  })

  it('Store, macOS and Linux declare it; nothing reaches NSIS through fileAssociations', () => {
    expect(read('build/appx-extensions.xml')).toContain('<uap:FileType>.noteflow</uap:FileType>')
    const ranks = Object.fromEntries(build.mac.fileAssociations.map((a: { ext: string | string[]; rank: string }) => [String(a.ext), a.rank]))
    expect(ranks).toEqual({ 'md,markdown': 'Alternate', txt: 'Alternate', noteflow: 'Owner' })
    expect(build.linux.fileAssociations).toEqual([expect.objectContaining({ ext: 'noteflow', mimeType: 'application/x-noteflow' })])
    expect(read('build/linux-postinstall.sh')).toContain('update-mime-database')
    expect(build.fileAssociations ?? build.win.fileAssociations).toBeUndefined()
  })
})
