import fs from 'fs'
import path from 'path'
import { describe, it, expect } from 'vitest'
import { UPDATED_FLAG } from '../../electron/relaunchArgs'
import { launchFilePaths } from '../../electron/openWithArgs'

// Windows: the installer starts NoteFlow itself from customInstall (build/nsis-include.nsh)
// instead of relying only on electron-builder's StartApp, whose hand-off to Explorer can be
// lost — after an in-app update and after a manual or first install alike. Contract between
// that NSIS file and main.ts. The flag matrix (updated / silent / force-run) was checked by
// running a test installer built with makensis; scripts/update-e2e.cjs covers the update on a
// real install.
describe('NSIS start after install ↔ main.ts', () => {
  const nsh = fs.readFileSync(path.resolve(__dirname, '../../build/nsis-include.nsh'), 'utf-8')
  const macro = (name: string) => {
    const m = nsh.match(new RegExp(`!macro ${name}\\b([\\s\\S]*?)!macroend`))
    if (!m) throw new Error(`macro ${name} not found in build/nsis-include.nsh`)
    return m[1]
  }
  // Statements only: the comment lines (`;`) explain, they don't run.
  const code = (body: string) => body.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith(';'))

  it('runs with StartApp\'s condition (one-click + runAfterFinish) on any install, never elevated', () => {
    const lines = code(macro('noteflowStartAfterInstall'))
    // Not silent, or --force-run (installSection.nsh, RUN_AFTER_FINISH) — not only on an update.
    expect(lines[0]).toBe('${ifNot} ${Silent}')
    expect(lines[1]).toBe('${orIf} ${isForceRun}')
    const admin = lines.findIndex((l) => l.includes('IsUserAnAdmin'))
    expect(admin).toBeGreaterThan(1)
    expect(lines[admin + 1]).toBe('${if} $0 == 0')
    // Every Exec sits behind the elevation check.
    const execs = lines.flatMap((l, i) => (l.startsWith('Exec ') ? [i] : []))
    expect(execs.length).toBeGreaterThan(0)
    execs.forEach((i) => expect(i).toBeGreaterThan(admin + 1))
  })

  it('passes the flag main.ts looks for only on an update, and no args otherwise (like StartApp)', () => {
    const lines = code(macro('noteflowStartAfterInstall'))
    const updated = lines.indexOf('${if} ${isUpdated}')
    expect(updated).toBeGreaterThan(-1)
    expect(lines[updated + 1]).toBe(`Exec '"$appExe" ${UPDATED_FLAG}'`)
    expect(lines[updated + 2]).toBe('${else}')
    expect(lines[updated + 3]).toBe(`Exec '"$appExe"'`)
    expect(lines.filter((l) => l.startsWith('Exec '))).toHaveLength(2)
  })

  it('gives the started app the CLI entry customInstall writes to the user PATH, before any Exec', () => {
    // The Exec'd app inherits the installer's environment, from before customInstall wrote
    // resources\cli to the user PATH — the agent task terminals need `noteflow` on it.
    const lines = code(macro('noteflowStartAfterInstall'))
    const add = lines.indexOf('!insertmacro noteflowAddCliToOwnPath')
    const admin = lines.findIndex((l) => l.includes('IsUserAnAdmin'))
    const firstExec = lines.findIndex((l) => l.startsWith('Exec '))
    expect(add).toBeGreaterThan(admin)
    expect(add).toBeLessThan(firstExec)

    const install = code(macro('customInstall'))
    const userPathEntry = install.find((l) => l.startsWith('StrCpy $1 ') && l.includes('resources\\cli'))
    const add2 = code(macro('noteflowAddCliToOwnPath'))
    expect(userPathEntry).toBe('StrCpy $1 "$INSTDIR\\resources\\cli"')
    expect(add2).toContain('StrCpy $2 "$INSTDIR\\resources\\cli"')
    // Only this process's PATH, never the registry; and skipped rather than truncated when the
    // result wouldn't fit in an NSIS string.
    expect(add2.some((l) => l.includes('kernel32::SetEnvironmentVariable(t "PATH"'))).toBe(true)
    expect(add2.some((l) => /WriteReg|DeleteReg/.test(l))).toBe(false)
    expect(add2).toContain('${if} $3 < ${NSIS_MAX_STRLEN}')
  })

  it('runs as the last step of customInstall (after shortcuts, PATH and file types)', () => {
    const lines = code(macro('customInstall'))
    expect(lines[lines.length - 1]).toBe('!insertmacro noteflowStartAfterInstall')
  })

  it('the flag electron-builder\'s StartApp passes is the same one', () => {
    expect(UPDATED_FLAG).toBe('--updated')
  })

  it('the relaunched instance does not take the flag for a file to open', () => {
    const opts = { cwd: 'C:\\Users\\u', isFile: () => true, defaultApp: false, platform: 'win32' }
    expect(launchFilePaths(['C:\\Users\\u\\AppData\\Local\\Programs\\noteflow\\NoteFlow.exe', UPDATED_FLAG], opts)).toEqual([])
  })
})
