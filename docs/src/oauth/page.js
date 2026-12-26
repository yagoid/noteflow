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
let apps = null; // the connected apps still listed
let editors = null; // which of them may edit, once it is known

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
  // The page brings its body in both languages: the one shown and, out of the document, the other.
  // Elements are looked up when used, because changing language replaces them all.
  let body = $('.oc');
  let otherBody = $('#oc-other').content.firstElementChild;
  let messages = JSON.parse(body.dataset.messages);
  const texts = new Map();
  let said = ['', false];

  function say(message, isError = false) {
    said = [message, isError];
    const line = section().querySelector('[data-say]');
    if (!line) return;
    line.textContent = message ? messages[message] : '';
    line.dataset.kind = isError ? 'error' : '';
  }
  function write(name, text) {
    texts.set(name, text);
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
    $('#oc-choice').disabled = true;
    say(message);
    try {
      await task();
    } catch {
      refuse('network');
    } finally {
      busy = false;
      delete root.dataset.busy;
      $('#oc-choice').disabled = false;
    }
  }

  document.addEventListener('input', (e) => e.target.removeAttribute('aria-invalid'));

  function takeEmail() {
    const input = $('#oc-email');
    email = input.value.trim();
    write('email', email);
    if (/^\S+@\S+$/.test(email)) return true;
    refuse('badEmail', input);
    return false;
  }
  function sendCode(next) {
    return run('sending', async () => {
      const res = await call('/auth/v1/otp', { method: 'POST', body: { email, create_user: false } });
      if (res.ok) return next();
      const why = readSignInFailure('otp', res.status, res.body);
      refuse(why, why !== 'rate' && why !== 'failed' ? section().querySelector('#oc-email') : null);
    });
  }
  function askCode() {
    const input = $('#oc-code');
    input.value = '';
    input.removeAttribute('aria-invalid');
    show('code');
  }

  function signIn() {
    const input = $('#oc-code');
    // The length isn't fixed: it is a setting of the server.
    const token = input.value.replace(/[\s-]/g, '');
    if (!token) return refuse('emptyCode', input);
    return run('checking', async () => {
      const res = await call('/auth/v1/verify', { method: 'POST', body: { type: 'email', email, token } });
      if (!res.ok) {
        const why = readSignInFailure('verify', res.status, res.body);
        return refuse(why, why === 'badCode' ? input : null);
      }
      session = readSession(res.body);
      if (!session) return refuse('failed');
      input.value = '';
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
    apps = grants;
    editors = null;
    listApps();
    show('apps');
    if (apps.length) loadAccess();
  }
  function listApps() {
    const dates = new Intl.DateTimeFormat(root.lang, { dateStyle: 'medium' });
    $('[data-apps]').replaceChildren(...apps.map(({ id, name, since }) => {
      const item = $('#oc-app').content.cloneNode(true).firstElementChild;
      const label = item.querySelector('[data-name]');
      if (name) label.textContent = name;
      label.id = `app-${id}`;
      const button = item.querySelector('button');
      button.id = `disconnect-${id}`;
      button.setAttribute('aria-labelledby', `${button.id} ${label.id}`);
      button.addEventListener('click', () => disconnect(id));
      if (since) item.querySelector('[data-since]').textContent = dates.format(since);
      else item.querySelector('[data-date]').remove();
      item.querySelector('[data-access]').dataset.access = id.toLowerCase();
      return item;
    }));
    $('[data-listed]').hidden = apps.length === 0;
    $('[data-empty]').hidden = apps.length > 0;
    writeAccess();
  }
  function writeAccess() {
    if (!editors) return;
    for (const el of document.querySelectorAll('[data-apps] [data-access]')) {
      el.textContent = editors.has(el.dataset.access) ? messages.canEdit : messages.readOnly;
      el.hidden = false;
    }
  }
  // Written when it arrives, if it does: the list and its buttons never wait for it.
  async function loadAccess() {
    const { token } = session;
    try {
      const res = await call('/rest/v1/connector_permissions?select=client_id,can_edit', { token });
      // Late, it could be about the account of a session that is over.
      if (!res.ok || session?.token !== token) return;
      editors = readEditors(res.body);
      writeAccess();
    } catch { /* the list stays without it */ }
  }
  function disconnect(id) {
    return run('disconnecting', async () => {
      const res = await call(`/auth/v1/user/oauth/grants?client_id=${encodeURIComponent(id)}`, { method: 'DELETE', token: session.token });
      const why = res.ok ? 'gone' : readFailure(res.status, res.body);
      if (why !== 'gone') return failed(why, 'apps');
      apps = apps.filter((app) => app.id !== id);
      listApps();
      say('disconnected');
      section().querySelector('h1').focus();
    });
  }

  // Without leaving the page, because that would close the session, and without asking Supabase
  // for anything again, because loading the request may approve it.
  function changeLanguage(address) {
    for (const input of body.querySelectorAll('input')) {
      const twin = otherBody.querySelector(`#${input.id}`);
      twin.value = input.value;
      twin.checked = input.checked;
      if (input.hasAttribute('aria-invalid')) twin.setAttribute('aria-invalid', 'true');
      else twin.removeAttribute('aria-invalid');
    }
    body.replaceWith(otherBody);
    [body, otherBody] = [otherBody, body];
    messages = JSON.parse(body.dataset.messages);
    root.lang = body.lang;
    document.title = body.dataset.title;
    $('meta[name=description]').content = body.dataset.description;
    for (const [name, text] of texts) write(name, text);
    if (apps) listApps();
    say(...said);
    keepRequest();
    $('[data-lang]').focus({ preventScroll: true });
    // So a reload keeps the language, and going back still leaves the page.
    history.replaceState(null, '', address);
  }
  // The address in the other language, for a reload or a new tab, has the same request.
  function keepRequest() {
    if (request.id) $('[data-lang]').search = new URLSearchParams({ authorization_id: request.id });
  }
  keepRequest();

  document.addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) return;
    if (e.target.dataset.form === 'code') signIn();
    else if (takeEmail()) sendCode(askCode);
  });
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
    if (button) return actions[button.dataset.do]();
    const link = e.target.closest('[data-lang]');
    // With a key held it opens elsewhere, and this page stays as it is.
    if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (!busy) changeLanguage(link.href);
  });
}
