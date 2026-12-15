// Writing one imported note folder (`notes:write-imported`). Only fs, so it can be unit-tested
// (tests/electron/importFile.test.ts).

import fs from 'fs'
import path from 'path'

/**
 * Writes the files of an imported note into `<notesDir>/<dir>`. Without `overwrite` (nobody chose
 * to replace anything) an existing folder is never touched and the result is false: the folder is
 * created by the same call that finds out, so whatever the app knows of the disk (a note not
 * loaded yet, another spelling of the name) can't make it write over a note.
 */
export function writeImportedFolder(
  notesDir: string,
  dir: string,
  files: ReadonlyArray<readonly [file: string, content: string]>,
  opts: { overwrite: boolean; onWrite: (relPath: string) => void },
): boolean {
  // Node would create "note-b." next to note-b, where the rest of Windows sees a single folder.
  if (/[. ]$/.test(dir)) throw new Error('Invalid note directory')
  const dirPath = path.join(notesDir, dir)
  if (opts.overwrite) {
    fs.mkdirSync(dirPath, { recursive: true })
  } else {
    fs.mkdirSync(notesDir, { recursive: true })
    try {
      fs.mkdirSync(dirPath)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') return false
      throw err
    }
  }
  opts.onWrite(dir)
  try {
    for (const [file, content] of files) {
      opts.onWrite(`${dir}/${file}`)
      fs.writeFileSync(path.join(dirPath, file), content, 'utf-8')
    }
  } catch (err) {
    // Ours and half-written: left there, it would be a broken note and refuse every retry.
    if (!opts.overwrite) fs.rmSync(dirPath, { recursive: true, force: true })
    throw err
  }
  return true
}
