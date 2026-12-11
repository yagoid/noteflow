"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.listChatGptAccounts = listChatGptAccounts;
exports.hasChatGptSession = hasChatGptSession;
exports.signInChatGpt = signInChatGpt;
exports.cancelChatGptSignIn = cancelChatGptSignIn;
exports.signOutChatGpt = signOutChatGpt;
exports.chatGptAccountSignal = chatGptAccountSignal;
exports.getChatGptAccess = getChatGptAccess;
const electron_1 = require("electron");
const node_crypto_1 = require("node:crypto");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const chatgptOAuth_1 = require("./chatgptOAuth");
const chatgptMessages_1 = require("./chatgptMessages");
const registryPath = () => node_path_1.default.join(electron_1.app.getPath('userData'), 'chatgpt-accounts.json');
function readAccounts(lang) {
    try {
        const accounts = JSON.parse(node_fs_1.default.readFileSync(registryPath(), 'utf8'));
        if (!accounts.hostId || !Array.isArray(accounts.accounts))
            throw new Error();
        return accounts;
    }
    catch (e) {
        if (e.code === 'ENOENT')
            return { hostId: 'urn:uuid:' + (0, node_crypto_1.randomUUID)(), accounts: [] };
        throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).store);
    }
}
function saveAccounts(registry) {
    const file = registryPath();
    const temporary = file + '.' + (0, node_crypto_1.randomUUID)();
    try {
        node_fs_1.default.writeFileSync(temporary, JSON.stringify(registry), { mode: 0o600, flag: 'wx' });
        node_fs_1.default.renameSync(temporary, file);
    }
    finally {
        node_fs_1.default.rmSync(temporary, { force: true });
    }
}
function requireKeychain(lang) {
    if (!electron_1.safeStorage.isEncryptionAvailable() ||
        (process.platform === 'linux' && electron_1.safeStorage.getSelectedStorageBackend() === 'basic_text')) {
        throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).keyring);
    }
}
function seal(tokens, lang) {
    requireKeychain(lang);
    return electron_1.safeStorage.encryptString(JSON.stringify(tokens)).toString('base64');
}
function unseal(account, lang) {
    requireKeychain(lang);
    if (!account.secret)
        throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).signIn);
    try {
        return JSON.parse(electron_1.safeStorage.decryptString(Buffer.from(account.secret, 'base64')));
    }
    catch {
        throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).keyring);
    }
}
function listChatGptAccounts() {
    const registry = readAccounts('en');
    return registry.accounts.map(a => ({
        id: a.id, label: (a.email || 'ChatGPT') + ' · ' + a.id.slice(-8),
        active: a.id === registry.active, connected: Boolean(a.secret && a.enabled),
    }));
}
function hasChatGptSession() {
    try {
        return listChatGptAccounts().some(a => a.active && a.connected);
    }
    catch {
        return false;
    }
}
let changing = null;
let signingIn;
let generation = new AbortController();
const renewing = new Map();
const unusableRefreshCodes = new Set([
    'invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired',
    'refresh_token_invalidated', 'refresh_token_reused',
]);
function invalidateRequests() {
    generation.abort();
    generation = new AbortController();
}
async function signInChatGpt(lang = 'en', registrationId) {
    if (changing)
        throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).busy);
    changing = 'signIn';
    const cancel = new AbortController();
    signingIn = cancel;
    try {
        requireKeychain(lang);
        const registry = readAccounts(lang);
        const id = registrationId === undefined ? registry.active : registrationId;
        const previous = registry.accounts.find(a => a.id === id);
        if (id && !previous)
            throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).identity);
        saveAccounts(registry); // The host ID must survive a declined/interrupted first registration.
        const hint = previous && { ...previous, idToken: previous.secret ? unseal(previous, lang).idToken : undefined,
            plan: previous.secret ? previous.enabled : undefined };
        const result = await (0, chatgptOAuth_1.authorizeChatGpt)(registry.hostId, hint, url => electron_1.shell.openExternal(url), lang, cancel.signal);
        if (cancel.signal.aborted) {
            // Cancelled after OpenAI had already issued the tokens: drop them instead of saving the account.
            // Revoke only a brand-new registration: on a re-authorization the grant may be the one behind
            // the saved secret, and revoking it could disconnect the account the user meant to keep.
            if (!readAccounts(lang).accounts.find(a => a.id === result.id)?.secret) {
                void (0, chatgptOAuth_1.revokeChatGptTokens)(result.id, result.tokens.refresh);
            }
            throw cancel.signal.reason;
        }
        // Merge with a refresh of the current/other accounts while the browser was open.
        const current = readAccounts(lang);
        const matching = current.accounts.find(a => a.id === result.id);
        if (matching && matching.subject !== result.subject)
            throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).identity);
        const account = { id: result.id, subject: result.subject, email: result.email,
            enabled: result.tokens.plan, secret: seal(result.tokens, lang) };
        current.accounts = [...current.accounts.filter(a => a.id !== account.id), account];
        // A denied plan cannot supersede the user's previously working account.
        if (account.enabled || !current.active)
            current.active = account.id;
        saveAccounts(current);
        if (current.active === account.id)
            invalidateRequests();
        if (!account.enabled)
            throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).denied);
    }
    finally {
        changing = null;
        if (signingIn === cancel)
            signingIn = undefined;
    }
}
/** Settings → AI "Cancel" while the browser sign-in is open. Without it the sign-in (and the
 *  account lock) waits for the callback until the 5-minute timeout. True when it aborted one: that
 *  sign-in then always rejects (nothing awaits between its last abort check and saving). False once
 *  the sign-in finished, e.g. while main lists the new account's models. */
function cancelChatGptSignIn(lang = 'en') {
    if (!signingIn || signingIn.signal.aborted)
        return false;
    signingIn.abort(new Error((0, chatgptMessages_1.chatGptMessages)(lang).cancelled));
    return true;
}
async function signOutChatGpt(lang = 'en') {
    if (changing)
        throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).busy);
    changing = 'signOut';
    try {
        invalidateRequests();
        const id = readAccounts(lang).active;
        if (!id)
            return;
        // A refresh already sent to OpenAI may have rotated the credential. Revoke its replacement.
        await renewing.get(id)?.catch(() => undefined);
        const registry = readAccounts(lang);
        const account = registry.accounts.find(a => a.id === id);
        if (!account?.secret)
            return;
        let confirmed = false;
        try {
            confirmed = await (0, chatgptOAuth_1.revokeChatGptTokens)(id, unseal(account, lang).refresh);
        }
        catch { /* A locked keychain also prevents remote revocation. Still sign out locally. */ }
        finally {
            delete account.secret;
            account.enabled = false;
            saveAccounts(registry);
            invalidateRequests();
        }
        if (!confirmed)
            throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).remoteLogout);
    }
    finally {
        changing = null;
    }
}
async function renew(account, tokens, lang) {
    // Only update the exact token set we started with: reauthorization can finish while this is in flight.
    const update = (replacement) => {
        const registry = readAccounts(lang);
        const current = registry.accounts.find(a => a.id === account.id);
        if (!current || current.secret !== account.secret)
            throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).signIn);
        current.secret = replacement ? seal(replacement, lang) : undefined;
        current.enabled = replacement?.plan ?? false;
        saveAccounts(registry);
    };
    try {
        const next = await (0, chatgptOAuth_1.renewChatGptTokens)(account.id, tokens, lang);
        update(next);
        if (!next.plan)
            throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).denied);
        return next.access;
    }
    catch (e) {
        if (e instanceof chatgptMessages_1.ChatGptHttpError && unusableRefreshCodes.has(e.code)) {
            update();
            throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).signIn);
        }
        throw e;
    }
}
// Each provider binds its entire agent loop to one account generation. Switching accounts
// or signing out also cancels already-open streams, including their pending tool actions.
function chatGptAccountSignal() { return generation.signal; }
async function getChatGptAccess(lang, session) {
    session.throwIfAborted();
    const registry = readAccounts(lang);
    const account = registry.accounts.find(a => a.id === registry.active);
    if (!account?.secret || !account.enabled || changing === 'signOut')
        throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).signIn);
    const tokens = unseal(account, lang);
    if (tokens.expiresAt > Date.now() + 60000)
        return tokens.access;
    let inFlight = renewing.get(account.id);
    if (!inFlight) {
        inFlight = renew(account, tokens, lang).finally(() => renewing.delete(account.id));
        renewing.set(account.id, inFlight);
    }
    const access = await inFlight;
    session.throwIfAborted();
    return access;
}
