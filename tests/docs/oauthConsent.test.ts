// /oauth/consent of the website: which addresses it takes as an AI app and how it reads what Supabase
// answers (docs/src/oauth/logic.js).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as cloudConfig from '../../electron/cloudConfig'
import {
  SUPABASE_ANON_KEY, SUPABASE_URL, checkedReturn, describeAddress, findApp, readAuthorization, readFailure, readGrants, readRequest,
  readResource, readResourceFailure, readSession, readSignInFailure,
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
