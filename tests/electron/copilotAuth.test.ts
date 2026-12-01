import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { hasCopilotSession, signInCopilot, signOutCopilot } from '../../electron/ai/llm/copilot'

const mocks = vi.hoisted(() => ({
  getPath: vi.fn(), encrypt: vi.fn(), dialog: vi.fn(), clipboard: vi.fn(), open: vi.fn(), models: vi.fn(),
}))
vi.mock('electron', () => ({
  app: { getPath: mocks.getPath },
  safeStorage: {
    isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'gnome_libsecret', encryptString: mocks.encrypt,
  },
  dialog: { showMessageBox: mocks.dialog }, clipboard: { writeText: mocks.clipboard }, shell: { openExternal: mocks.open },
}))
vi.mock('node:timers/promises', () => ({ setTimeout: () => Promise.resolve() }))
vi.mock('../../electron/ai/llm/copilotRuntime', () => ({ listCopilotModels: mocks.models }))

let dir: string
const post = vi.fn()
beforeEach(() => {
  vi.resetAllMocks()
  dir = fs.mkdtempSync(path.join(tmpdir(), 'noteflow-copilot-auth-test-'))
  mocks.getPath.mockReturnValue(dir)
  mocks.encrypt.mockReturnValue(Buffer.from('ciphertext'))
  mocks.dialog.mockResolvedValue({ response: 0 })
  mocks.models.mockResolvedValue(['auto', 'model'])
  vi.stubGlobal('fetch', post)
  post.mockResolvedValueOnce(Response.json({
    user_code: 'EXAM-PLE', device_code: 'secret-code', verification_uri: 'https://github.com/login/device', expires_in: 60,
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  fs.rmSync(dir, { recursive: true, force: true })
})

it('authorizes with an explicit scope, polls, validates entitlement and stores only ciphertext', async () => {
  post.mockResolvedValueOnce(Response.json({ error: 'slow_down' }))
  post.mockResolvedValueOnce(Response.json({ error: 'authorization_pending' }))
  post.mockResolvedValueOnce(Response.json({ token_type: 'bearer', scope: 'read:user', access_token: 'gho_synthetic' }))
  await signInCopilot('es')
  expect(post.mock.calls[0][1].body.get('scope')).toBe('read:user')
  expect(mocks.dialog.mock.calls[0][0].detail).toBe('EXAM-PLE')
  expect(mocks.open).toHaveBeenCalledWith('https://github.com/login/device')
  expect(mocks.models).toHaveBeenCalledWith('gho_synthetic', 'es', expect.any(AbortSignal))
  expect(hasCopilotSession()).toBe(true)
  expect(fs.readFileSync(path.join(dir, 'copilot-session.enc'), 'utf8')).toBe('ciphertext')
  signOutCopilot()
  expect(hasCopilotSession()).toBe(false)
  expect(post).toHaveBeenCalledTimes(4) // local disconnect does not revoke Sync's authorization
})

it('discards a token carrying previous repository permissions before accessing the runtime', async () => {
  post.mockResolvedValueOnce(Response.json({ token_type: 'bearer', scope: 'read:user,repo', access_token: 'gho_synthetic' }))
  await expect(signInCopilot('es')).rejects.toThrow('permisos adicionales')
  expect(mocks.models).not.toHaveBeenCalled()
  expect(mocks.encrypt).not.toHaveBeenCalled()
  expect(hasCopilotSession()).toBe(false)
})

it('preserves the prior connection when the user cancels', async () => {
  fs.writeFileSync(path.join(dir, 'copilot-session.enc'), 'old-ciphertext')
  mocks.dialog.mockResolvedValueOnce({ response: 1 })
  await expect(signInCopilot()).rejects.toThrow('cancelled')
  expect(mocks.open).not.toHaveBeenCalled()
  expect(hasCopilotSession()).toBe(true)
  expect(fs.readFileSync(path.join(dir, 'copilot-session.enc'), 'utf8')).toBe('old-ciphertext')
})

it('checks Copilot access before replacing a stored connection', async () => {
  fs.writeFileSync(path.join(dir, 'copilot-session.enc'), 'old-ciphertext')
  post.mockResolvedValueOnce(Response.json({ token_type: 'bearer', scope: 'read:user', access_token: 'gho_synthetic' }))
  mocks.models.mockRejectedValue(new Error('No subscription'))
  await expect(signInCopilot()).rejects.toThrow('No subscription')
  expect(mocks.encrypt).not.toHaveBeenCalled()
  expect(fs.readFileSync(path.join(dir, 'copilot-session.enc'), 'utf8')).toBe('old-ciphertext')
})
