// /oauth/consent of the website: which addresses it takes as an AI app and how it reads what Supabase
// answers (docs/src/oauth/logic.js).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Window } from 'happy-dom'
import { describe, expect, it, vi } from 'vitest'
import * as cloudConfig from '../../electron/cloudConfig'
import {
  SUPABASE_ANON_KEY, SUPABASE_URL, checkedReturn, describeAddress, findApp, readAuthorization, readEditors, readFailure, readGrants, readRequest,
  readResource, readResourceFailure, readSaved, readSession, readSignInFailure,
} from '../../docs/src/oauth/logic.js'
import { consentScript } from '../../docs/src/oauth/script'

const CLAUDE = 'https://claude.ai/api/mcp/auth_callback'
const UUID = '0b9f5f0e-6c5c-4c0a-9f0e-2d1f4f3a7b11'

describe('Supabase constants', () => {
  it('are the ones of the app', () => {
    expect(SUPABASE_URL).toBe(cloudConfig.SUPABASE_URL)
    expect(SUPABASE_ANON_KEY).toBe(cloudConfig.SUPABASE_ANON_KEY)
  })
})

describe('findApp', () => {
  it.each([
    [CLAUDE, 'Claude'],
    ['https://claude.com/api/mcp/auth_callback', 'Claude'],
    [`${CLAUDE}?code=x&state=y`, 'Claude'],
  ])('knows %s', (address, name) => {
    expect(findApp(address)?.name).toBe(name)
  })

  it.each([
    'https://claude.ai.evil.example/api/mcp/auth_callback',
    'https://evil.example/https://claude.ai/api/mcp/auth_callback',
    'https://claude.ai@evil.example/api/mcp/auth_callback',
    'https://evil.example\\@claude.ai/api/mcp/auth_callback',
    'https://user:pass@claude.ai/api/mcp/auth_callback',
    'https://sub.claude.ai/api/mcp/auth_callback',
    'https://claude.ai:8443/api/mcp/auth_callback',
    'http://claude.ai/api/mcp/auth_callback',
    'https://claude.ai/api/mcp/auth_callback/',
    'https://claude.ai/api/mcp/auth_callback/../../../share',
    'https://claude.ai/api/mcp/auth_callback#x',
    'https://claude.ai/',
    'https://сlaude.ai/api/mcp/auth_callback', // Cyrillic с
    'https://chatgpt.com/connector_platform_oauth_redirect', // not tested yet
    'javascript:alert(1)//claude.ai/api/mcp/auth_callback',
    'claude://claude.ai/api/mcp/auth_callback',
    '//claude.ai/api/mcp/auth_callback',
    '',
    null,
    undefined,
    { href: CLAUDE },
  ])('rejects %s', (address) => {
    expect(findApp(address)).toBeNull()
  })
})

describe('readRequest', () => {
  it('tells a request from none and from a cut one', () => {
    const id = 'abcdefghijklmnopqrstuvwxyz234567'
    expect(readRequest(`?authorization_id=${id}`)).toEqual({ state: 'ok', id })
    expect(readRequest('')).toEqual({ state: 'none', id: null })
    expect(readRequest('?utm=1').state).toBe('none')
    for (const bad of ['', 'abc', `${id}/consent`, `../${id}`, `${id}%20`, 'a'.repeat(129)]) {
      expect(readRequest(`?authorization_id=${bad}`), bad).toEqual({ state: 'broken', id: null })
    }
    expect(readRequest(`?authorization_id=${id}&authorization_id=${id}`).state).toBe('broken')
  })
})

describe('readResource', () => {
  const OURS = `${SUPABASE_URL}/functions/v1/mcp`

  it('lets only our connector go on', () => {
    expect(readResource(OURS)).toEqual({ state: 'ours' })
    expect(readResource(`${OURS}/`)).toEqual({ state: 'ours' })
  })
  it('names another server', () => {
    expect(readResource('https://evil.example/mcp')).toEqual({ state: 'otherServer', host: 'evil.example' })
    expect(readResource(`https://evil.example/${OURS}`)).toEqual({ state: 'otherServer', host: 'evil.example' })
    expect(readResource(OURS.replace('.co/', '.co.evil.example/')).state).toBe('otherServer')
    expect(readResource(OURS.replace('https://', 'https://bolnhekicavuzscdjoty.supabase.co@evil.example/'))).toMatchObject({ host: 'evil.example' })
    expect(readResource(OURS.replace('https:', 'http:')).state).toBe('otherServer')
    expect(readResource(OURS.replace('.co/', '.co:8443/')).state).toBe('otherServer')
  })
  it.each([
    null, undefined, '', 'mcp', 3, {}, [OURS], SUPABASE_URL, `${OURS}//`, `${OURS}/x`, `${OURS}2`, `${OURS}?`, `${OURS}?a=1`, `${OURS}#`, `${OURS}#x`,
    OURS.replace('https://', 'https://a:b@'), OURS.replace('/mcp', '/share-keys'), OURS.replace('/mcp', '/MCP'),
  ])('stops at %s', (resource) => {
    expect(readResource(resource)).toEqual({ state: 'notOurs' })
  })
  it('never takes a failure for a yes', () => {
    expect([404, 403, 400, 500, 429, 401].map(readResourceFailure)).toEqual(['failed', 'failed', 'failed', 'failed', 'rate', 'session'])
  })
})

describe('readAuthorization', () => {
  const details = (redirect_uri: string) => ({
    authorization_id: 'x', redirect_uri, client: { id: UUID, name: 'Claude', logo_uri: 'https://evil.example/l.png' }, scope: 'email',
  })

  it('names the app from the list, not from the client', () => {
    const answer = readAuthorization({ ...details(CLAUDE), client: { id: UUID, name: 'Your bank' } })
    expect(answer).toMatchObject({ state: 'consent', app: { name: 'Claude', company: 'Anthropic' }, redirectUri: CLAUDE })
  })
  it('calls a stranger anyone else, whatever its name', () => {
    expect(readAuthorization(details('https://evil.example/cb'))).toEqual({ state: 'stranger', host: 'evil.example' })
    expect(readAuthorization(details('http://localhost:3000/cb'))).toEqual({ state: 'stranger', host: 'http://localhost:3000' })
    expect(readAuthorization(details(`${CLAUDE}?next=https://evil.example`)).state).toBe('stranger')
  })
  it('checks the address of an app allowed before too', () => {
    expect(readAuthorization({ redirect_url: `${CLAUDE}?code=c&state=s` })).toMatchObject({ state: 'again', url: `${CLAUDE}?code=c&state=s` })
    expect(readAuthorization({ redirect_url: 'https://evil.example/cb?code=c' })).toEqual({ state: 'stopped' })
  })
  it('does not trust an answer it does not understand', () => {
    for (const body of [null, {}, [], 'x', { redirect_url: 3 }]) expect(readAuthorization(body)).toEqual({ state: 'failed' })
  })
})

describe('checkedReturn', () => {
  it('only accepts the address shown before', () => {
    expect(checkedReturn(`${CLAUDE}?code=c&state=s`, CLAUDE)).toBe(`${CLAUDE}?code=c&state=s`)
    expect(checkedReturn('https://claude.com/api/mcp/auth_callback?code=c', CLAUDE)).toBeNull()
    expect(checkedReturn('https://evil.example/api/mcp/auth_callback?code=c', CLAUDE)).toBeNull()
    expect(checkedReturn('https://evil.example/cb?code=c', 'https://evil.example/cb')).toBeNull()
    expect(checkedReturn(undefined, CLAUDE)).toBeNull()
  })
})

describe('answers of Supabase', () => {
  it('describes where an address leads', () => {
    expect(describeAddress('cursor://anysphere/cb')).toBe('cursor://anysphere')
    expect(describeAddress('nope')).toBe('?')
  })
  it('reads why a request failed', () => {
    expect(readFailure(404, { error_code: 'oauth_authorization_not_found' })).toBe('expired')
    expect(readFailure(400, { error_code: 'validation_failed', msg: 'authorization request cannot be processed' })).toBe('expired')
    expect(readFailure(400, { error_code: 'validation_failed', msg: 'authorization request is no longer pending' })).toBe('expired')
    expect(readFailure(400, { error_code: 'validation_failed', msg: 'unauthorized request origin' })).toBe('failed')
    expect(readFailure(404, { error_code: 'feature_disabled' })).toBe('failed')
    expect(readFailure(404, { error_code: 'oauth_consent_not_found' })).toBe('gone')
    expect(readFailure(403, { error_code: 'bad_jwt' })).toBe('session')
    expect(readFailure(429, null)).toBe('rate')
    expect(readFailure(502, null)).toBe('failed')
  })
  it('reads why a sign-in failed', () => {
    expect(readSignInFailure('otp', 422, { error_code: 'otp_disabled' })).toBe('noAccount')
    expect(readSignInFailure('otp', 400, { error_code: 'email_address_invalid' })).toBe('badEmail')
    expect(readSignInFailure('otp', 429, null)).toBe('rate')
    expect(readSignInFailure('otp', 500, null)).toBe('failed')
    expect(readSignInFailure('verify', 403, { error_code: 'otp_expired' })).toBe('badCode')
    expect(readSignInFailure('verify', 500, null)).toBe('failed')
  })
  it('reads a session only when it is whole', () => {
    expect(readSession({ access_token: 't', user: { email: 'a@b.c' } })).toEqual({ token: 't', email: 'a@b.c' })
    expect(readSession({ access_token: 't', user: {} })).toBeNull()
    expect(readSession(null)).toBeNull()
  })
  it('reads the connected apps and cleans the names they gave themselves', () => {
    const since = '2026-12-03T10:00:00Z'
    expect(readGrants([
      { client: { id: UUID, name: ' Cla\u202Eude\n\u200B ' }, granted_at: since },
      { client: { id: 'nope' } },
      {},
    ])).toEqual([{ id: UUID, name: 'Cla ude', since: new Date(since) }])
    expect(readGrants([{ client: { id: UUID } }])).toEqual([{ id: UUID, name: '', since: null }])
    expect(readGrants({ msg: 'x' })).toBeNull()
  })
  it('only takes a literal true for a saved choice', () => {
    expect(readSaved({ ok: true, status: 200, body: true })).toBe('saved')
    expect(readSaved({ ok: true, status: 200, body: false })).toBe('expired')
    for (const body of [null, undefined, 'true', 1, {}, [true]]) expect(readSaved({ ok: true, status: 200, body })).toBe('failed')
    expect([401, 403, 404, 429, 500].map((status) => readSaved({ ok: false, status, body: true })))
      .toEqual(['session', 'failed', 'failed', 'rate', 'failed'])
  })
  it('reads which apps may edit, or nothing if it does not understand it', () => {
    expect(readEditors([{ client_id: UUID.toUpperCase(), can_edit: true }, { client_id: 'other', can_edit: false }])).toEqual(new Set([UUID]))
    expect(readEditors([])).toEqual(new Set())
    for (const body of [null, { message: 'x' }, [{}], [null], [{ client_id: UUID, can_edit: 'true' }]]) expect(readEditors(body)).toBeNull()
  })
})

describe('the page', () => {
  it('runs as one plain script', () => {
    expect(() => new Function(consentScript)).not.toThrow()
  })
  it('keeps the session out of storage, the console and the markup', () => {
    const page = readFileSync(join(__dirname, '../../docs/src/oauth/page.js'), 'utf8')
    expect(page).not.toMatch(/sessionStorage|setItem|console\.|innerHTML|insertAdjacentHTML|document\.write|document\.cookie/)
  })
})

// The script itself, over the pieces of ConsentPage.astro it looks for and a made-up Supabase.
describe('what the page sends', () => {
  const ID = 'abcdefghijklmnopqrstuvwxyz234567'
  const GRANTS = [{ client: { id: UUID, name: 'Claude' }, granted_at: '2026-12-03T10:00:00Z' }]
  const messages = { readOnly: 'Read only', canEdit: 'Read and edit', failed: 'failed', rate: 'rate', network: 'network', signInAgain: 'signInAgain' }
  const plain = ['email', 'code', 'again', 'leaving', 'expired', 'failed', 'rejected']
  const MARKUP = `<a data-lang href="https://site.example/es"></a>
    <main data-messages='${JSON.stringify(messages)}'>
      ${plain.map((state) => `<section data-when="${state}"><h1></h1><p data-say></p>
        ${state === 'email' ? '<form data-form="email"><input id="oc-email"></form>' : ''}
        ${state === 'code' ? '<form data-form="code"><input id="oc-code"></form>' : ''}</section>`).join('')}
      <section data-when="consent"><h1></h1>
        <fieldset id="oc-choice"><input type="radio" name="access" id="oc-read"><input type="radio" name="access" id="oc-edit"></fieldset>
        <p data-say></p><button data-do="approve"></button><button data-do="deny"></button></section>
      <section data-when="apps"><h1></h1><div data-listed><ul data-apps></ul></div><p data-empty></p><p data-say></p>
        <template id="oc-app"><li><span data-name></span><span data-date><span data-since></span></span><span data-access hidden></span>
          <button></button></li></template></section>
    </main>`

  type Answer = { status?: number; body?: unknown } | 'cut' | Promise<{ status?: number; body?: unknown }>
  const signedIn: Record<string, Answer> = {
    '/auth/v1/otp': { body: {} },
    '/auth/v1/verify': { body: { access_token: 'TOKEN', user: { email: 'a@b.c' } } },
    '/auth/v1/logout': { status: 204 },
    '/rest/v1/rpc/oauth_authorization_resource': { body: `${SUPABASE_URL}/functions/v1/mcp` },
    [`/auth/v1/oauth/authorizations/${ID}`]: { body: { redirect_uri: CLAUDE } },
    [`/auth/v1/oauth/authorizations/${ID}/consent`]: { body: { redirect_url: `${CLAUDE}?code=c` } },
    '/rest/v1/rpc/set_connector_permission': { body: true },
    '/auth/v1/user/oauth/grants': { body: GRANTS },
    '/rest/v1/connector_permissions': { body: [] },
  }

  async function open(search: string, answers: Record<string, Answer> = {}) {
    const { document } = new Window()
    document.documentElement.lang = 'en'
    document.body.innerHTML = MARKUP
    const sent: { path: string; body: unknown; auth?: string }[] = []
    const fetch = async (url: string, init: { body?: string; headers: Record<string, string> }) => {
      const path = new URL(url).pathname
      sent.push({ path, body: init.body && JSON.parse(init.body), auth: init.headers.Authorization })
      const answer = await { ...signedIn, ...answers }[path]
      if (!answer || answer === 'cut') throw new TypeError('Failed to fetch')
      const { status = 200, body } = answer
      return { ok: status < 300, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) }
    }
    const location = { search, replace: vi.fn(), reload: vi.fn() }
    const win = { addEventListener() {}, scrollTo() {} } as Record<string, unknown>
    win.top = win.self = win
    new Function('window', 'document', 'location', 'localStorage', 'fetch', consentScript)(win, document, location, { getItem: () => null }, fetch)
    document.dispatchEvent(new document.defaultView!.Event('DOMContentLoaded'))

    const el = (selector: string) => document.querySelector(selector) as unknown as HTMLInputElement
    const state = () => document.documentElement.dataset.state
    const submit = (form: string) => el(`[data-form=${form}]`).dispatchEvent(new document.defaultView!.Event('submit', { cancelable: true }) as unknown as Event)
    const idle = () => vi.waitFor(() => expect('busy' in document.documentElement.dataset).toBe(false))
    el('#oc-email').value = 'a@b.c'
    submit('email')
    await idle()
    el('#oc-code').value = '123456'
    submit('code')
    await idle()
    sent.length = 0
    const press = async (action: string) => { el(`[data-do=${action}]`).click(); await idle() }
    return { el, state, idle, press, sent, location, says: () => el(`[data-when=${state()}] [data-say]`).textContent }
  }
  const SAVE = '/rest/v1/rpc/set_connector_permission'
  const CONSENT = `/auth/v1/oauth/authorizations/${ID}/consent`
  const request = (answers?: Record<string, Answer>) => open(`?authorization_id=${ID}`, answers)

  it('starts at read only, and saves that too before approving', async () => {
    const page = await request()
    expect(page.state()).toBe('consent')
    expect([page.el('#oc-read').checked, page.el('#oc-edit').checked]).toEqual([true, false])
    await page.press('approve')
    expect(page.sent.slice(0, 2)).toEqual([
      { path: SAVE, body: { p_authorization_id: ID, p_can_edit: false }, auth: 'Bearer TOKEN' },
      { path: CONSENT, body: { action: 'approve' }, auth: 'Bearer TOKEN' },
    ])
    expect(page.location.replace).toHaveBeenCalledWith(`${CLAUDE}?code=c`)
  })
  it('waits for the choice to be saved, locked as it was when pressing', async () => {
    let answer = (_: { body: unknown }) => {}
    const page = await request({ [SAVE]: new Promise((resolve) => { answer = resolve }) })
    page.el('#oc-edit').checked = true
    page.el('[data-do=approve]').click()
    page.el('[data-do=approve]').click()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(page.sent).toEqual([{ path: SAVE, body: { p_authorization_id: ID, p_can_edit: true }, auth: 'Bearer TOKEN' }])
    expect(page.el('#oc-choice').disabled).toBe(true)
    answer({ body: true })
    await page.idle()
    expect(page.sent.map((x) => x.path).slice(0, 2)).toEqual([SAVE, CONSENT])
  })
  it.each<[string, Answer, string, string | null]>([
    ['false', { body: false }, 'expired', null],
    ['null', { body: null }, 'consent', 'failed'],
    ['"true"', { body: 'true' }, 'consent', 'failed'],
    ['a 404', { status: 404, body: {} }, 'consent', 'failed'],
    ['a 429', { status: 429 }, 'consent', 'rate'],
    ['a 401', { status: 401 }, 'email', 'signInAgain'],
    ['no network', 'cut', 'consent', 'network'],
  ])('does not approve after %s', async (_, answer, state, says) => {
    const page = await request({ [SAVE]: answer })
    await page.press('approve')
    expect(page.sent.map((x) => x.path)).not.toContain(CONSENT)
    expect(page.location.replace).not.toHaveBeenCalled()
    expect(page.state()).toBe(state)
    if (says) expect(page.says()).toBe(says)
    expect(page.el('#oc-choice').disabled).toBe(false)
  })
  it('saves nothing when rejecting', async () => {
    const page = await request()
    page.el('#oc-edit').checked = true
    await page.press('deny')
    expect(page.sent.map((x) => x.path)).not.toContain(SAVE)
    expect(page.sent[0]).toMatchObject({ path: CONSENT, body: { action: 'deny' } })
  })

  const PERMISSIONS = '/rest/v1/connector_permissions'
  it.each<[string, Answer, string]>([
    ['without a row', { body: [] }, 'Read only'],
    ['with a row', { body: [{ client_id: UUID, can_edit: true }] }, 'Read and edit'],
  ])('says what a connected app %s can do', async (_, answer, text) => {
    const page = await open('', { [PERMISSIONS]: answer })
    await vi.waitFor(() => expect(page.el('[data-apps] [data-access]').hidden).toBe(false))
    expect(page.el('[data-apps] [data-access]').textContent).toBe(text)
  })
  it.each<[string, Answer]>([
    ['is refused', { status: 401 }],
    ['is not understood', { body: { message: 'x' } }],
    ['is cut', 'cut'],
    ['never comes', new Promise(() => {})],
  ])('lists and disconnects the apps when that answer %s', async (_, answer) => {
    const page = await open('', { [PERMISSIONS]: answer })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(page.state()).toBe('apps')
    expect(page.el('[data-apps] [data-access]').hidden).toBe(true)
    page.el('[data-apps] button').click()
    await page.idle()
    expect(page.el('[data-apps]').children.length).toBe(0)
  })
})
