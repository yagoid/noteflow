"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CopilotProvider = void 0;
exports.hasCopilotSession = hasCopilotSession;
exports.limitedCopilotGrant = limitedCopilotGrant;
exports.signInCopilot = signInCopilot;
exports.cancelCopilotSignIn = cancelCopilotSignIn;
exports.signOutCopilot = signOutCopilot;
const electron_1 = require("electron");
const node_crypto_1 = require("node:crypto");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const promises_1 = require("node:timers/promises");
const githubClientId_1 = require("../../githubClientId");
const copilotMessages_1 = require("./copilotMessages");
const copilotRuntime_1 = require("./copilotRuntime");
const sessionPath = () => node_path_1.default.join(electron_1.app.getPath('userData'), 'copilot-session.enc');
let signingIn;
let connection = new AbortController();
function requireKeychain(lang) {
    if (!electron_1.safeStorage.isEncryptionAvailable() ||
        (process.platform === 'linux' && electron_1.safeStorage.getSelectedStorageBackend() === 'basic_text')) {
        throw new Error((0, copilotMessages_1.copilotMessages)(lang).keyring);
    }
}
function hasCopilotSession() {
    return node_fs_1.default.existsSync(sessionPath());
}
function sessionToken(lang) {
    if (!hasCopilotSession())
        throw new Error((0, copilotMessages_1.copilotMessages)(lang).signIn);
    requireKeychain(lang);
    try {
        return electron_1.safeStorage.decryptString(node_fs_1.default.readFileSync(sessionPath()));
    }
    catch {
        throw new Error((0, copilotMessages_1.copilotMessages)(lang).keyring);
    }
}
function saveToken(token, lang) {
    requireKeychain(lang);
    const file = sessionPath();
    const tempFile = file + '.' + (0, node_crypto_1.randomUUID)();
    try {
        node_fs_1.default.writeFileSync(tempFile, electron_1.safeStorage.encryptString(token), { mode: 0o600, flag: 'wx' });
        node_fs_1.default.renameSync(tempFile, file);
    }
    finally {
        node_fs_1.default.rmSync(tempFile, { force: true });
    }
}
async function deviceRequest(endpoint, body, signal, lang) {
    try {
        const res = await fetch('https://github.com/login/' + endpoint, {
            method: 'POST', redirect: 'error', headers: { Accept: 'application/json' },
            body: new URLSearchParams({ client_id: githubClientId_1.GITHUB_CLIENT_ID, ...body }),
            signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
        });
        if (res.ok)
            return await res.json();
    }
    catch {
        signal.throwIfAborted();
    }
    throw new Error((0, copilotMessages_1.copilotMessages)(lang).auth);
}
// Explicit scope is important: an omitted scope can reuse the application's previous
// grants. Check what GitHub actually issued before saving or giving anything to the SDK.
function limitedCopilotGrant(result) {
    return result.token_type?.toLowerCase() === 'bearer' && result.scope === 'read:user' &&
        typeof result.access_token === 'string' && result.access_token.startsWith('gho_');
}
async function signInCopilot(lang = 'en') {
    requireKeychain(lang);
    const m = (0, copilotMessages_1.copilotMessages)(lang);
    if (signingIn)
        signingIn.abort(new Error(m.cancelled));
    const controller = new AbortController();
    signingIn = controller;
    try {
        const device = await deviceRequest('device/code', { scope: 'read:user' }, controller.signal, lang);
        if (device.verification_uri !== 'https://github.com/login/device' || !device.device_code ||
            !device.user_code || !device.expires_in)
            throw new Error(m.auth);
        const expires = AbortSignal.timeout(Math.min(device.expires_in, 900) * 1000);
        const signal = AbortSignal.any([controller.signal, expires]);
        const choice = await electron_1.dialog.showMessageBox({
            type: 'info', title: m.title, message: m.code, detail: device.user_code,
            buttons: [m.open, m.cancel], defaultId: 0, cancelId: 1, signal,
        });
        if (choice.response !== 0 || signal.aborted)
            throw new Error(expires.aborted ? m.expired : m.cancelled);
        electron_1.clipboard.writeText(device.user_code);
        await electron_1.shell.openExternal('https://github.com/login/device');
        let interval = Math.max(5, device.interval ?? 5);
        try {
            for (;;) {
                await (0, promises_1.setTimeout)(interval * 1000, undefined, { signal });
                const result = await deviceRequest('oauth/access_token', {
                    device_code: device.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
                }, signal, lang);
                if (result.error === 'authorization_pending')
                    continue;
                if (result.error === 'slow_down') {
                    interval += 5;
                    continue;
                }
                if (result.error === 'expired_token')
                    throw new Error(m.expired);
                if (result.error === 'access_denied')
                    throw new Error(m.cancelled);
                if (!result.access_token)
                    throw new Error(m.auth);
                if (!limitedCopilotGrant(result))
                    throw new Error(m.scope);
                // Verify entitlement before replacing a working local connection.
                await (0, copilotRuntime_1.listCopilotModels)(result.access_token, lang, signal);
                signal.throwIfAborted();
                saveToken(result.access_token, lang);
                connection.abort();
                connection = new AbortController();
                return;
            }
        }
        catch (error) {
            if (expires.aborted)
                throw new Error(m.expired);
            controller.signal.throwIfAborted();
            throw error;
        }
    }
    finally {
        if (signingIn === controller)
            signingIn = undefined;
    }
}
/** Settings → AI "Cancel" while GitHub waits for the device code (polling lasts up to 15 min).
 *  True when it aborted a sign-in, which then always rejects. */
function cancelCopilotSignIn(lang = 'en') {
    if (!signingIn || signingIn.signal.aborted)
        return false;
    signingIn.abort(new Error((0, copilotMessages_1.copilotMessages)(lang).cancelled));
    return true;
}
function signOutCopilot() {
    signingIn?.abort();
    node_fs_1.default.rmSync(sessionPath(), { force: true });
    connection.abort();
    connection = new AbortController();
}
class CopilotProvider {
    constructor(model, lang = 'en') {
        this.model = model;
        this.lang = lang;
    }
    async chat(opts, onDelta) {
        if (opts.attachments?.length)
            throw new Error((0, copilotMessages_1.copilotMessages)(this.lang).attachment);
        const system = [opts.system, ...opts.messages.filter(m => m.role === 'system').map(m => m.content)]
            .filter(Boolean).join('\n\n');
        const messages = opts.messages.flatMap(m => m.role === 'system' ? [] : [{ role: m.role, content: m.content }]);
        await this.streamTurn({ messages, system, signal: opts.signal, maxTokens: opts.maxTokens }, onDelta);
    }
    streamTurn(opts, onDelta) {
        const signal = opts.signal ? AbortSignal.any([opts.signal, connection.signal]) : connection.signal;
        return (0, copilotRuntime_1.runCopilotTurn)(sessionToken(this.lang), this.lang, this.model, { ...opts, signal }, onDelta);
    }
    listModels() { return (0, copilotRuntime_1.listCopilotModels)(sessionToken(this.lang), this.lang, connection.signal); }
    async test() {
        try {
            await this.listModels();
            return { ok: true };
        }
        catch (e) {
            return { ok: false, error: e instanceof Error ? e.message : (0, copilotMessages_1.copilotMessages)(this.lang).request };
        }
    }
}
exports.CopilotProvider = CopilotProvider;
