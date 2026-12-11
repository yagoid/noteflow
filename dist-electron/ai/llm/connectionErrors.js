"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isUnreachableError = isUnreachableError;
exports.isLocalAddress = isLocalAddress;
exports.friendlyConnectionError = friendlyConnectionError;
// "Couldn't connect" of an LLM server, said in words instead of the raw `fetch failed` that
// Node's fetch throws when nothing answers (Ollama closed, wrong address, offline). Pure: main
// passes the preset, its address and the strings in the app language.
const i18n_1 = require("../../i18n");
// Only the WHOLE message, in the shapes Node writes them: Node fetch (undici) says `fetch failed`
// (its cause, when it survives, `connect ECONNREFUSED …` / `getaddrinfo ENOTFOUND …`), the
// Anthropic SDK `Connection error.` / `Request timed out.`. A code inside a server's answer
// (`HTTP 500 … — {"error":"… ECONNREFUSED …"}`, `Stream error — …`) is NOT this: that server
// did answer (e.g. a local LiteLLM whose upstream is down), so its own words stay.
const UNREACHABLE = [
    /^(TypeError: )?fetch failed$/i,
    /^Connection error\.?$/i,
    /^Request timed out\.?$/i,
    /^(connect|getaddrinfo|read|write) (ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|EHOSTUNREACH|ENETUNREACH)\b/,
    /^(UND_ERR_CONNECT_TIMEOUT|Connect Timeout Error)\b/,
];
function isUnreachableError(raw) {
    const text = raw.trim();
    return UNREACHABLE.some((re) => re.test(text));
}
/** An address on this computer or the local network (Ollama, LM Studio…): loopback, private
 *  IPv4/IPv6, `*.local`, or a single-label name (`http://ollama:11434` in Docker, a LAN host). */
function isLocalAddress(baseUrl) {
    let host;
    try {
        host = new URL(baseUrl).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    }
    catch {
        return false;
    }
    if (host.includes(':'))
        return host === '::1' || /^(fe[89ab]|f[cd])[0-9a-f]*:/.test(host);
    return host === '0.0.0.0' || host.endsWith('.local') || !host.includes('.') ||
        /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}
/**
 * The message to show for a failed request to the provider: `raw` unless the server couldn't be
 * reached. NoteFlow AI has its own offline message; the subscriptions (ChatGPT, Claude, Copilot)
 * already word their errors, so only the key-based and local servers are reworded here.
 */
function friendlyConnectionError(raw, target, messages) {
    if (!isUnreachableError(raw))
        return raw;
    if (target.presetId === 'noteflow')
        return messages.managedOffline;
    if (target.impl !== 'openai' && target.impl !== 'anthropic')
        return raw;
    const url = target.baseUrl || (target.impl === 'anthropic' ? 'https://api.anthropic.com' : '');
    if (!url)
        return raw;
    return (0, i18n_1.tf)(isLocalAddress(url) ? messages.llmConnection.local : messages.llmConnection.remote, { url });
}
