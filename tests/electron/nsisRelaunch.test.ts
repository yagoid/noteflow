import fs from 'fs'
import path from 'path'
import { describe, it, expect } from 'vitest'
import { UPDATED_FLAG } from '../../electron/relaunchArgs'
import { launchFilePaths } from '../../electron/openWithArgs'

// Windows in-app update: the installer of the NEW version starts NoteFlow itself from
// customInstall (build/nsis-include.nsh) instead of relying only on electron-builder's
// StartApp, whose hand-off to Explorer can be lost. Contract between that NSIS file and
// main.ts. The flag matrix (updated / silent / force-run) was checked by running a test
// installer built with makensis; scripts/update-e2e.cjs covers it on a real install.
describe('NSIS relaunch after an in-app update ↔ main.ts', () => {
  const nsh = fs.readFileSync(path.resolve(__dirname, '../../build/nsis-include.nsh'), 'utf-8')
  const macro = (name: string) => {
    const m = nsh.match(new RegExp(`!macro ${name}\\b([\\s\\S]*?)!macroend`))
    if (!m) throw new Error(`macro ${name} not found in build/nsis-include.nsh`)
    return m[1]
  }
  // Statements only: the comment lines (`;`) explain, they don't run.
  const code = (body: string) => body.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith(';'))

  it('starts the installed exe with the flag main.ts looks for, unelevated, on an update that runs after finish', () => {
    const lines = code(macro('noteflowRelaunchAfterUpdate'))
    expect(lines).toContain(`Exec '"$appExe" ${UPDATED_FLAG}'`)
    expect(lines[0]).toBe('${if} ${isUpdated}')
    expect(lines).toContain('${ifNot} ${Silent}')
    expect(lines).toContain('${orIf} ${isForceRun}')
    expect(lines.some((l) => l.includes('IsUserAnAdmin'))).toBe(true)
  })

  it('runs as the last step of customInstall (after shortcuts, PATH and file types)', () => {
    const lines = code(macro('customInstall'))
    expect(lines[lines.length - 1]).toBe('!insertmacro noteflowRelaunchAfterUpdate')
  })

  it('the flag electron-builder\'s StartApp passes is the same one', () => {
    expect(UPDATED_FLAG).toBe('--updated')
  })

  it('the relaunched instance does not take the flag for a file to open', () => {
    const opts = { cwd: 'C:\\Users\\u', isFile: () => true, defaultApp: false, platform: 'win32' }
    expect(launchFilePaths(['C:\\Users\\u\\AppData\\Local\\Programs\\noteflow\\NoteFlow.exe', UPDATED_FLAG], opts)).toEqual([])
  })
})
