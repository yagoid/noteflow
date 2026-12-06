import { describe, it, expect } from 'vitest'
import { restartArgv, secondInstanceRelaunchArgs, STARTUP_FLAG } from '../../electron/relaunchArgs'

// "Restart NoteFlow" from inside the app: our own argv, without the files it was launched with.
describe('restartArgv', () => {
  it('keeps the executable and the switches, drops the files (packaged)', () => {
    expect(
      restartArgv(['C:\\Program Files\\NoteFlow\\NoteFlow.exe', 'C:\\notes\\todo.md', '--use-angle=swiftshader-webgl', STARTUP_FLAG], false),
    ).toEqual(['C:\\Program Files\\NoteFlow\\NoteFlow.exe', '--use-angle=swiftshader-webgl', STARTUP_FLAG])
  })

  it('keeps the app path in dev (default app), wherever it sits', () => {
    expect(restartArgv(['electron.exe', '.', '--user-data-dir=.electron-dev', 'notes.md'], true))
      .toEqual(['electron.exe', '.', '--user-data-dir=.electron-dev'])
    expect(restartArgv(['electron.exe', '--user-data-dir=.electron-dev', '.', 'notes.md'], true))
      .toEqual(['electron.exe', '--user-data-dir=.electron-dev', '.'])
  })

  it('then secondInstanceRelaunchArgs drops the executable and the startup flag', () => {
    expect(secondInstanceRelaunchArgs(restartArgv(['NoteFlow.exe', STARTUP_FLAG, 'a.md'], false))).toEqual([])
  })
})

// A launch that arrived while quitting is relaunched after exit with these args.
describe('secondInstanceRelaunchArgs', () => {
  it('drops the executable (relaunch uses process.execPath)', () => {
    expect(secondInstanceRelaunchArgs(['C:\\Program Files\\NoteFlow\\NoteFlow.exe'])).toEqual([])
    expect(secondInstanceRelaunchArgs([])).toEqual([])
  })

  it('drops the startup flag: the user clicked the icon and wants the window', () => {
    expect(secondInstanceRelaunchArgs(['/usr/bin/noteflow', STARTUP_FLAG])).toEqual([])
  })

  it('drops the switches Chromium injects, with or without a value', () => {
    expect(
      secondInstanceRelaunchArgs([
        'NoteFlow.exe',
        '--allow-file-access-from-files',
        '--original-process-start-time=13385470123456789',
        '--original-process-start-time',
      ]),
    ).toEqual([])
  })

  it('keeps every other arg in order (dev: app path and user data dir)', () => {
    // Real argv seen in 'second-instance' on Windows: Chromium moves switches before the
    // positional app path and adds --allow-file-access-from-files.
    expect(
      secondInstanceRelaunchArgs([
        'C:\\repo\\node_modules\\electron\\dist\\electron.exe',
        '--user-data-dir=.electron-dev',
        '--allow-file-access-from-files',
        '.',
      ]),
    ).toEqual(['--user-data-dir=.electron-dev', '.'])
  })

  it('does not drop switches that merely share a prefix', () => {
    expect(
      secondInstanceRelaunchArgs(['x', '--allow-file-access-from-files-extra', '--noteflow-startup-x']),
    ).toEqual(['--allow-file-access-from-files-extra', '--noteflow-startup-x'])
  })
})
