// The sync engines keep the bases of a notes dir in the CLI's settings dir
// (electron/diskBases.ts): no test may reach the real one of this computer, nor
// see what an earlier test left there. A test that needs its own sets APPDATA /
// XDG_CONFIG_HOME itself (in its beforeEach, which runs after this one).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach } from 'vitest'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'noteflow-test-config-'))
let n = 0
const fresh = () => {
  const dir = path.join(root, String(n++))
  process.env.APPDATA = dir
  process.env.XDG_CONFIG_HOME = dir
}
fresh()
beforeEach(fresh)

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 })
})
