"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.chatGptApi = void 0;
exports.renewChatGptTokens = renewChatGptTokens;
exports.revokeChatGptTokens = revokeChatGptTokens;
exports.authorizeChatGpt = authorizeChatGpt;
const node_crypto_1 = require("node:crypto");
const node_http_1 = require("node:http");
const chatgptMessages_1 = require("./chatgptMessages");
// OpenAI public native-client protocol, including discovery metadata.
// https://developers.openai.com/siwc/token-sharing-open-source/sign-in
const issuer = 'https://auth.openai.com';
exports.chatGptApi = 'https://api.openai.com/v1';
const resourceScope = 'chatgpt.tokens.use.direct';
const scope = 'openid profile email offline_access resource.invoke ' + resourceScope;
const callbackPath = '/auth/callback';
async function exchange(params, lang) {
    const res = await fetch(issuer + '/api/accounts/oauth/token', {
        method: 'POST', body: new URLSearchParams({ ...params, resource: exports.chatGptApi }),
        signal: AbortSignal.timeout(20000), redirect: 'error',
    });
    await (0, chatgptMessages_1.assertChatGptResponse)(res, lang);
    const token = await res.json();
    if (typeof token.access_token !== 'string' || !token.access_token ||
        typeof token.refresh_token !== 'string' || !token.refresh_token ||
        !Number.isFinite(token.expires_in) || token.expires_in <= 0 ||
        token.token_type?.toLowerCase() !== 'bearer')
        throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).identity);
    return token;
}
function tokensFrom(token, idToken, previousPlan = false) {
    return {
        access: token.access_token, refresh: token.refresh_token, idToken,
        expiresAt: Date.now() + token.expires_in * 1000,
        plan: typeof token.scope === 'string' ? token.scope.split(/\s+/).includes(resourceScope) : previousPlan,
    };
}
async function renewChatGptTokens(clientId, previous, lang) {
    const token = await exchange({ grant_type: 'refresh_token', client_id: clientId, refresh_token: previous.refresh }, lang);
    // Keep the ID token verified at interactive sign-in, used only as a later account hint.
    return tokensFrom(token, previous.idToken, previous.plan);
}
async function revokeChatGptTokens(clientId, refresh) {
    // Endpoint published in https://auth.openai.com/.well-known/openid-configuration.
    const revoke = () => fetch(issuer + '/api/accounts/oauth/revoke', {
        method: 'POST', body: new URLSearchParams({ token: refresh, token_type_hint: 'refresh_token', client_id: clientId }),
        signal: AbortSignal.timeout(8000), redirect: 'error',
    }).catch(() => undefined);
    const first = await revoke();
    if (first && first.status < 500)
        return first.status === 200;
    await new Promise(resolve => setTimeout(resolve, 500));
    return (await revoke())?.status === 200;
}
async function verifyIdentity(token, clientId, nonce, lang) {
    const invalid = () => new Error((0, chatgptMessages_1.chatGptMessages)(lang).identity);
    const parts = token.split('.');
    if (parts.length !== 3)
        throw invalid();
    const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    const header = decode(parts[0]);
    if (header.alg !== 'RS256' || typeof header.kid !== 'string')
        throw invalid();
    const res = await fetch(issuer + '/.well-known/jwks.json', { signal: AbortSignal.timeout(15000), redirect: 'error' });
    await (0, chatgptMessages_1.assertChatGptResponse)(res, lang);
    const { keys } = await res.json();
    const key = keys.find(k => k.kid === header.kid && k.kty === 'RSA' &&
        (!k.alg || k.alg === 'RS256') && (!k.use || k.use === 'sig'));
    if (!key || !(0, node_crypto_1.verify)('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), (0, node_crypto_1.createPublicKey)({ key, format: 'jwk' }), Buffer.from(parts[2], 'base64url')))
        throw invalid();
    const p = decode(parts[1]);
    const now = Math.floor(Date.now() / 1000);
    const audiences = Array.isArray(p.aud) ? p.aud : [p.aud];
    if (p.iss !== issuer || !audiences.includes(clientId) ||
        ((audiences.length > 1 || p.azp !== undefined) && p.azp !== clientId) ||
        !Number.isFinite(p.exp) || p.exp <= now || (p.nbf !== undefined && (!Number.isFinite(p.nbf) || p.nbf > now + 60)) ||
        p.nonce !== nonce || typeof p.sub !== 'string' || !p.sub)
        throw invalid();
    return { subject: p.sub, email: typeof p.email === 'string' ? p.email : '' };
}
async function authorizeChatGpt(hostId, previous, openBrowser, lang, cancel) {
    const m = (0, chatgptMessages_1.chatGptMessages)(lang);
    const state = (0, node_crypto_1.randomBytes)(32).toString('base64url');
    const nonce = (0, node_crypto_1.randomBytes)(32).toString('base64url');
    const verifier = (0, node_crypto_1.randomBytes)(48).toString('base64url');
    const controller = new AbortController();
    const server = (0, node_http_1.createServer)();
    server.requestTimeout = 10000;
    const timeout = setTimeout(() => controller.abort(new Error(m.timeout)), 5 * 60 * 1000);
    // The user cancels from Settings while the browser is still open: stop waiting for the callback.
    const onCancel = () => controller.abort(cancel?.reason);
    cancel?.addEventListener('abort', onCancel, { once: true });
    try {
        cancel?.throwIfAborted();
        await new Promise((resolve, reject) => {
            server.once('error', reject);
            server.listen(0, '127.0.0.1', resolve);
        });
        // Cancelled while listening: don't open the browser. No await from here to the Promise.all below.
        controller.signal.throwIfAborted();
        const origin = 'http://127.0.0.1:' + server.address().port;
        const redirect = origin + callbackPath;
        const url = new URL(issuer + '/api/accounts/authorize');
        url.search = new URLSearchParams({
            client_id: previous?.id || 'dynamic_agent_client',
            ext_agent_host_id: hostId, scope, resource: exports.chatGptApi, response_type: 'code',
            redirect_uri: redirect, state, nonce, code_challenge_method: 'S256',
            code_challenge: (0, node_crypto_1.createHash)('sha256').update(verifier).digest('base64url'),
        }).toString();
        if (!previous)
            url.searchParams.set('agent_name_hint', 'NoteFlow');
        if (previous?.idToken)
            url.searchParams.set('id_token_hint', previous.idToken);
        if (previous?.email)
            url.searchParams.set('login_hint', previous.email);
        if (previous?.plan === false)
            url.searchParams.set('prompt', 'consent');
        const completed = new Promise((resolve, reject) => {
            controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
            server.on('request', (req, res) => {
                let callback;
                try {
                    callback = new URL(req.url ?? '', origin);
                }
                catch { /* malformed callback */ }
                if (req.method !== 'GET' || req.headers.host !== new URL(origin).host ||
                    callback?.origin !== origin || callback.pathname !== callbackPath || callback.searchParams.get('state') !== state) {
                    res.writeHead(400).end();
                    return;
                }
                res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
                    'Referrer-Policy': 'no-referrer', Connection: 'close' }).end(m.browser);
                resolve(callback.searchParams);
            });
        });
        const [, callback] = await Promise.all([openBrowser(url.toString()), completed]);
        if (callback.has('error'))
            throw new Error(m.denied);
        const code = callback.get('code');
        const clientId = callback.get('client_id') ?? previous?.id;
        if (!code || !clientId || clientId === 'dynamic_agent_client' || (previous && clientId !== previous.id))
            throw new Error(m.identity);
        const token = await exchange({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: redirect }, lang);
        if (!token.id_token)
            throw new Error(m.identity);
        const identity = await verifyIdentity(token.id_token, clientId, nonce, lang);
        if (previous && identity.subject !== previous.subject)
            throw new Error(m.identity);
        return { id: clientId, ...identity, tokens: tokensFrom(token, token.id_token) };
    }
    finally {
        clearTimeout(timeout);
        cancel?.removeEventListener('abort', onCancel);
        server.close();
        server.closeAllConnections();
    }
}
