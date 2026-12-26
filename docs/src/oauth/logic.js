// What /oauth/consent decides, apart from the page so it can be tested (tests/docs/oauthConsent.test.ts).
// script.ts pastes this file and page.js into one inline script: keep it free of imports.

// The public constants of electron/cloudConfig.ts of the app; a test keeps them equal.
export const SUPABASE_URL = 'https://bolnhekicavuzscdjoty.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_1Ifj7iwZ7w_Xx5B2aLcDfQ_4AbBeFFx';

// The only addresses a permission can be sent to. Anyone can register a client called «Claude», so
// the page trusts the address and takes the name from here, never from the client.
// Claude: claude.com/docs/connectors/building/authentication. Before adding an app it has to pass the test of
// supabase/README.md § 11 (it must refuse a server that announces our address as its own).
export const APPS = [
  { name: 'Claude', company: 'Anthropic', hosts: ['claude.ai', 'claude.com'], path: /^\/api\/mcp\/auth_callback$/ },
];

function parseUrl(text) {
  if (typeof text !== 'string') return null;
  try { return new URL(text); } catch { return null; }
}

/** The app an address belongs to, or null. The query is not looked at: the answers carry the code there. */
export function findApp(address) {
  const url = parseUrl(address);
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return null;
  return APPS.find((app) => app.hosts.includes(url.hostname) && app.path.test(url.pathname)) ?? null;
}

/** What the page's own address asks for: a request to answer, nothing (the list of apps) or a cut id. */
export function readRequest(search) {
  const ids = new URLSearchParams(search).getAll('authorization_id');
  if (ids.length === 0) return { state: 'none', id: null };
  const valid = ids.length === 1 && /^[A-Za-z0-9_-]{16,128}$/.test(ids[0]);
  return valid ? { state: 'ok', id: ids[0] } : { state: 'broken', id: null };
}

// The server the permission is for: NoteFlow's own connector (supabase/functions/mcp).
const CONNECTOR = new URL('/functions/v1/mcp', SUPABASE_URL);

/**
 * What oauth_authorization_resource() says a request is for. Any MCP server can send people to this
 * sign-in, and Claude would hand it the token: only a request for our own connector goes on. The
 * other server is named; null (expired, unknown or without a server) and the rest are not.
 */
export function readResource(resource) {
  const url = parseUrl(resource);
  if (!url) return { state: 'notOurs' };
  if (url.origin !== CONNECTOR.origin) return { state: 'otherServer', host: describeAddress(resource) };
  const exact = !/[?#]/.test(resource) && !url.username && !url.password;
  return { state: exact && url.pathname.replace(/\/$/, '') === CONNECTOR.pathname ? 'ours' : 'notOurs' };
}

/** Why that question went unanswered. A 403 or a 404 there says nothing of the session. */
export function readResourceFailure(status) {
  return status === 429 ? 'rate' : status === 401 ? 'session' : 'failed';
}

/**
 * What came of saving whether the app may edit (set_connector_permission). Only a literal `true` lets the
 * page approve: Supabase's own permission says nothing of editing, so approving without it would
 * leave in force whatever was chosen before.
 */
export function readSaved({ ok, status, body }) {
  if (!ok) return readResourceFailure(status);
  return body === true ? 'saved' : body === false ? 'expired' : 'failed';
}

/** Where to say an unknown address leads: its host, or its scheme if it opens an app of the device. */
export function describeAddress(address) {
  const url = parseUrl(address);
  if (!url) return '?';
  return (url.protocol === 'https:' ? url.host : `${url.protocol}//${url.host}`).slice(0, 120);
}

/**
 * The 200 of GET /oauth/authorizations/<id>. It comes in two shapes: the details of the request, or
 * only `redirect_url`, with the code already in it, when this account had allowed that client before.
 */
export function readAuthorization(body) {
  if (typeof body?.redirect_url === 'string') {
    const app = findApp(body.redirect_url);
    return app ? { state: 'again', app, url: new URL(body.redirect_url).href } : { state: 'stopped' };
  }
  if (typeof body?.redirect_uri !== 'string') return { state: 'failed' };
  const app = findApp(body.redirect_uri);
  if (!app || new URL(body.redirect_uri).search) {
    return { state: 'stranger', host: describeAddress(body.redirect_uri) };
  }
  return { state: 'consent', app, redirectUri: body.redirect_uri };
}

/** The address to go to after answering, or null if it isn't the one the page showed. */
export function checkedReturn(redirectUrl, shownUri) {
  const url = parseUrl(redirectUrl);
  const shown = parseUrl(shownUri);
  if (!url || !shown || !findApp(redirectUrl)) return null;
  return url.origin === shown.origin && url.pathname === shown.pathname ? url.href : null;
}

/** Why Supabase refused something about a request or a connected app. */
export function readFailure(status, body) {
  const code = body?.error_code;
  if (status === 429) return 'rate';
  if (status === 401 || status === 403) return 'session';
  if (code === 'oauth_authorization_not_found') return 'expired';
  // Answered already. The same code covers other mistakes, so the message decides.
  if (code === 'validation_failed' && /^authorization request/i.test(String(body?.msg))) return 'expired';
  if (code === 'oauth_consent_not_found') return 'gone';
  return 'failed';
}

/** Why a code wasn't sent ('otp') or wasn't accepted ('verify'). Same reading as electron/account.ts. */
export function readSignInFailure(step, status, body) {
  const code = body?.error_code;
  if (status === 429) return 'rate';
  if (step === 'verify') {
    return code === 'otp_expired' || /expired|invalid/i.test(String(body?.msg)) ? 'badCode' : 'failed';
  }
  if (code === 'otp_disabled' || code === 'signup_disabled' || code === 'user_not_found') return 'noAccount';
  if (code === 'email_address_invalid' || code === 'validation_failed') return 'badEmail';
  return 'failed';
}

export function readSession(body) {
  const token = body?.access_token;
  const email = body?.user?.email;
  return typeof token === 'string' && token && typeof email === 'string' && email ? { token, email } : null;
}

/** GET /user/oauth/grants. The names are the ones each app gave itself; null if it isn't a list. */
export function readGrants(body) {
  if (!Array.isArray(body)) return null;
  return body.flatMap((grant) => {
    const id = grant?.client?.id;
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return [];
    const name = String(grant.client.name ?? '').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, 60);
    const since = new Date(grant.granted_at);
    return [{ id, name, since: Number.isNaN(since.getTime()) ? null : since }];
  });
}

/**
 * The connected apps that may edit, from the rows of connector_permissions: an app without a row only
 * reads. Null if any of it isn't understood, because then «read only» could be false.
 */
export function readEditors(body) {
  if (!Array.isArray(body)) return null;
  if (!body.every((row) => typeof row?.client_id === 'string' && typeof row.can_edit === 'boolean')) return null;
  return new Set(body.filter((row) => row.can_edit).map((row) => row.client_id.toLowerCase()));
}
