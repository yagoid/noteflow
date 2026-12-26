// Script of /oauth/consent, inlined by ConsentPage.astro. The session lives in `session` and nowhere
// else: never in storage, the DOM, the console nor an address. What comes from outside is written
// with textContent. Rules: `.agents/context/web.md` § "Permiso para una app de IA".
import {
  SUPABASE_URL, SUPABASE_ANON_KEY, checkedReturn, readAuthorization, readEditors, readFailure, readGrants, readRequest, readResource,
  readResourceFailure, readSaved, readSession, readSignInFailure,
} from './logic.js';

const root = document.documentElement;
try {
  const theme = localStorage.getItem('noteflow:web-theme');
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
} catch { /* private mode */ }

const request = readRequest(location.search);
// Inside a frame nothing shows, so nobody can be led to press «Allow» without knowing
// (`frame-ancestors` doesn't work in a <meta>).
const framed = window.top !== window.self;
root.dataset.mode = request.state === 'none' ? 'apps' : 'request';
// Set before the first paint: the page's CSS shows only the section of this state.
root.dataset.state = framed ? 'framed' : request.state === 'broken' ? 'broken' : 'email';

let session = null; // { token, email }
let email = '';
let shownUri = null; // the address the person saw before answering
let returnUrl = null;
let busy = false;

async function call(path, { method = 'GET', body, token, keepalive = false } = {}) {
  const headers = { apikey: SUPABASE_ANON_KEY };
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 20000);
  try {
    const res = await fetch(`${SUPABASE_URL}${path}`, {
      method, headers, keepalive, signal: abort.signal,
      body: body && JSON.stringify(body),
      cache: 'no-store', credentials: 'omit', redirect: 'error',
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* empty, or not from Supabase */ }
    return { ok: res.ok, status: res.status, body: json };
  } finally {
    clearTimeout(timer);
  }
}

// Closes on the server the session this page opened; the one of the app is another and stays.
function endSession() {
  if (!session) return;
  const { token } = session;
  session = null;
  call('/auth/v1/logout?scope=local', { method: 'POST', token, keepalive: true }).catch(() => { /* it expires by itself */ });
}

if (!framed) {
  window.addEventListener('pagehide', endSession);
  // Back from the browser's cache, with its session already closed.
  window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
  document.addEventListener('DOMContentLoaded', start);
}

function start() {
  const $ = (selector) => document.querySelector(selector);
  const section = () => $(`[data-when='${root.dataset.state}']`);
  const messages = JSON.parse($('[data-messages]').dataset.messages);
  const choice = $('#oc-choice');

  function say(message, isError = false) {
    const line = section().querySelector('[data-say]');
    if (!line) return;
    line.textContent = message ? messages[message] : '';
    line.dataset.kind = isError ? 'error' : '';
  }
  function write(name, text) {
    for (const el of document.querySelectorAll(`[data-text='${name}']`)) el.textContent = text;
  }
  function show(state) {
    say('');
    root.dataset.state = state;
    say('');
    window.scrollTo(0, 0);
    (section().querySelector('[data-focus]') ?? section().querySelector('h1')).focus();
  }
  function refuse(message, input) {
    say(message, true);
    if (!input) return;
    input.setAttribute('aria-invalid', 'true');
    input.focus();
    input.select();
  }
  // One thing at a time: a second press while the first is on its way does nothing.
  async function run(message, task) {
    if (busy) return;
    busy = true;
    root.dataset.busy = '';
    choice.disabled = true;
    say(message);
    try {
      await task();
    } catch {
      refuse('network');
    } finally {
      busy = false;
      delete root.dataset.busy;
      choice.disabled = false;
    }
  }

  const emailInput = $('#oc-email');
  const codeInput = $('#oc-code');
  for (const input of [emailInput, codeInput]) {
    input.addEventListener('input', () => input.removeAttribute('aria-invalid'));
  }

  function takeEmail() {
    email = emailInput.value.trim();
    write('email', email);
    if (/^\S+@\S+$/.test(email)) return true;
    refuse('badEmail', emailInput);
    return false;
  }
  function sendCode(next) {
    return run('sending', async () => {
      const res = await call('/auth/v1/otp', { method: 'POST', body: { email, create_user: false } });
      if (res.ok) return next();
      const why = readSignInFailure('otp', res.status, res.body);
      refuse(why, section().contains(emailInput) && why !== 'rate' && why !== 'failed' ? emailInput : null);
    });
  }
  function askCode() {
    codeInput.value = '';
    codeInput.removeAttribute('aria-invalid');
    show('code');
  }

  function signIn() {
    // The length isn't fixed: it is a setting of the server.
    const token = codeInput.value.replace(/[\s-]/g, '');
    if (!token) return refuse('emptyCode', codeInput);
    return run('checking', async () => {
      const res = await call('/auth/v1/verify', { method: 'POST', body: { type: 'email', email, token } });
      if (!res.ok) {
        const why = readSignInFailure('verify', res.status, res.body);
        return refuse(why, why === 'badCode' ? codeInput : null);
      }
      session = readSession(res.body);
      if (!session) return refuse('failed');
      codeInput.value = '';
      write('email', session.email);
      await load();
    });
  }

  // From here on there is a session, and the code is spent: a failure offers to try again
  // without asking for another one.
  async function load() {
    let res;
    try {
      // Before loading the request, never after: loading it may already approve it (an app allowed before).
      if (request.id && !(await isForConnector())) return;
      const path = request.id ? `/auth/v1/oauth/authorizations/${encodeURIComponent(request.id)}` : '/auth/v1/user/oauth/grants';
      res = await call(path, { token: session.token });
    } catch {
      return show('failed');
    }
    if (!res.ok) return failed(readFailure(res.status, res.body), 'failed');
    if (request.id) openRequest(readAuthorization(res.body));
    else openApps(readGrants(res.body));
  }
  // Without a clear yes the request isn't loaded, and it expires by itself.
  async function isForConnector() {
    const res = await call('/rest/v1/rpc/oauth_authorization_resource', {
      method: 'POST', body: { p_authorization_id: request.id }, token: session.token,
    });
    if (!res.ok) {
      failed(readResourceFailure(res.status), 'failed');
      return false;
    }
    const answer = readResource(res.body);
    if (answer.state === 'ours') return true;
    if (answer.host) write('host', answer.host);
    endSession();
    show(answer.state);
    return false;
  }
  function failed(why, state) {
    if (why === 'expired') { endSession(); return show('expired'); }
    if (why === 'session') { session = null; show('email'); return refuse('signInAgain'); }
    if (root.dataset.state !== state) show(state);
    refuse(why === 'rate' ? 'rate' : 'failed');
  }

  function openRequest(answer) {
    if (answer.app) {
      write('app', answer.app.name);
      write('company', answer.app.company);
    }
    if (answer.host) write('host', answer.host);
    shownUri = answer.redirectUri ?? null;
    returnUrl = answer.url ?? null;
    if (answer.state === 'stopped') endSession();
    // Browsers bring back what was marked before a reload.
    $('#oc-read').checked = true;
    show(answer.state);
  }
  function reply(action) {
    const canEdit = $('#oc-edit').checked;
    return run('answering', async () => {
      // Saved before approving, and also when it only reads: this app may have been allowed to edit before.
      if (action === 'approve') {
        const saved = readSaved(await call('/rest/v1/rpc/set_connector_permission', {
          method: 'POST', body: { p_authorization_id: request.id, p_can_edit: canEdit }, token: session.token,
        }));
        if (saved !== 'saved') return failed(saved, 'consent');
      }
      const res = await call(`/auth/v1/oauth/authorizations/${encodeURIComponent(request.id)}/consent`, {
        method: 'POST', body: { action }, token: session.token,
      });
      if (!res.ok) return failed(readFailure(res.status, res.body), root.dataset.state);
      endSession();
      // An address outside the list gets no visit, not even to hear the no.
      if (!shownUri) return show('rejected');
      returnUrl = checkedReturn(res.body?.redirect_url, shownUri);
      if (!returnUrl) return show('stopped');
      leave();
    });
  }
  function leave() {
    endSession();
    if (root.dataset.state !== 'leaving') show('leaving');
    // `replace`: going back would open a request that is already answered.
    location.replace(returnUrl);
  }

  function openApps(grants) {
    if (!grants) return show('failed');
    const list = $('[data-apps]');
    const dates = new Intl.DateTimeFormat(root.lang, { dateStyle: 'medium' });
    const access = new Map();
    list.replaceChildren(...grants.map(({ id, name, since }) => {
      const item = $('#oc-app').content.cloneNode(true).firstElementChild;
      const label = item.querySelector('[data-name]');
      if (name) label.textContent = name;
      label.id = `app-${id}`;
      const button = item.querySelector('button');
      button.id = `disconnect-${id}`;
      button.setAttribute('aria-labelledby', `${button.id} ${label.id}`);
      button.addEventListener('click', () => disconnect(id, item));
      if (since) item.querySelector('[data-since]').textContent = dates.format(since);
      else item.querySelector('[data-date]').remove();
      access.set(id.toLowerCase(), item.querySelector('[data-access]'));
      return item;
    }));
    $('[data-listed]').hidden = grants.length === 0;
    $('[data-empty]').hidden = grants.length > 0;
    show('apps');
    if (grants.length) showAccess(access);
  }
  // Written when it arrives, if it does: the list and its buttons never wait for it.
  async function showAccess(access) {
    try {
      const res = await call('/rest/v1/connector_permissions?select=client_id,can_edit', { token: session.token });
      const editors = res.ok ? readEditors(res.body) : null;
      if (!editors) return;
      for (const [id, el] of access) {
        el.textContent = editors.has(id) ? messages.canEdit : messages.readOnly;
        el.hidden = false;
      }
    } catch { /* the list stays without it */ }
  }
  function disconnect(id, item) {
    return run('disconnecting', async () => {
      const res = await call(`/auth/v1/user/oauth/grants?client_id=${encodeURIComponent(id)}`, { method: 'DELETE', token: session.token });
      const why = res.ok ? 'gone' : readFailure(res.status, res.body);
      if (why !== 'gone') return failed(why, 'apps');
      item.remove();
      const left = $('[data-apps]').children.length;
      $('[data-listed]').hidden = left === 0;
      $('[data-empty]').hidden = left > 0;
      say('disconnected');
      section().querySelector('h1').focus();
    });
  }

  $('[data-form=email]').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!busy && takeEmail()) sendCode(askCode);
  });
  $('[data-form=code]').addEventListener('submit', (e) => { e.preventDefault(); signIn(); });
  const actions = {
    // Phones may drop the page while its owner is reading the email.
    haveCode: () => { if (!busy && takeEmail()) askCode(); },
    resend: () => sendCode(() => say('resent')),
    otherEmail: () => { if (!busy) show('email'); },
    retry: () => run('checking', load),
    approve: () => reply('approve'),
    deny: () => reply('deny'),
    go: leave,
  };
  document.addEventListener('click', (e) => {
    const button = e.target.closest('[data-do]');
    if (button) actions[button.dataset.do]();
  });

  // The other language keeps the request.
  if (request.id) $('[data-lang]').search = new URLSearchParams({ authorization_id: request.id });
}
