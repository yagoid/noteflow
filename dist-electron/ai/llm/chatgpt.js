"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ChatGptProvider = exports.signOutChatGpt = exports.signInChatGpt = exports.listChatGptAccounts = exports.hasChatGptSession = exports.cancelChatGptSignIn = void 0;
const chatgptAccounts_1 = require("./chatgptAccounts");
const chatgptMessages_1 = require("./chatgptMessages");
const chatgptOAuth_1 = require("./chatgptOAuth");
var chatgptAccounts_2 = require("./chatgptAccounts");
Object.defineProperty(exports, "cancelChatGptSignIn", { enumerable: true, get: function () { return chatgptAccounts_2.cancelChatGptSignIn; } });
Object.defineProperty(exports, "hasChatGptSession", { enumerable: true, get: function () { return chatgptAccounts_2.hasChatGptSession; } });
Object.defineProperty(exports, "listChatGptAccounts", { enumerable: true, get: function () { return chatgptAccounts_2.listChatGptAccounts; } });
Object.defineProperty(exports, "signInChatGpt", { enumerable: true, get: function () { return chatgptAccounts_2.signInChatGpt; } });
Object.defineProperty(exports, "signOutChatGpt", { enumerable: true, get: function () { return chatgptAccounts_2.signOutChatGpt; } });
const toolNamespace = 'noteflow';
function inputItems(messages, lang) {
    const items = [];
    for (const msg of messages) {
        if (msg.role === 'user') {
            if (msg.attachments?.length)
                throw new Error((0, chatgptMessages_1.chatGptMessages)(lang).textOnly);
            items.push({ role: 'user', content: msg.content });
        }
        else if (msg.role === 'tool') {
            for (const result of msg.results) {
                items.push({ type: 'function_call_output', call_id: result.toolCallId, output: result.content });
            }
        }
        else if (msg.reasoningDetails?.length) {
            // The exact previous turn, including encrypted reasoning and namespaced tool calls.
            // HTTP requests are stateless; the IDs alone cannot recover the preceding conversation.
            items.push(...msg.reasoningDetails);
        }
        else {
            if (msg.content)
                items.push({ role: 'assistant', content: msg.content });
            for (const call of msg.toolCalls ?? []) {
                items.push({ type: 'function_call', namespace: toolNamespace, name: call.name,
                    call_id: call.id, arguments: JSON.stringify(call.input) });
            }
        }
    }
    return items;
}
function completedTools(items, opts, lang) {
    const calls = [];
    const ids = new Set();
    for (const item of items) {
        if (item.type !== 'function_call')
            continue;
        const invalid = () => new Error((0, chatgptMessages_1.chatGptMessages)(lang).tools);
        if (item.namespace !== toolNamespace || typeof item.name !== 'string' ||
            !opts.tools?.some(t => t.name === item.name) || typeof item.arguments !== 'string' ||
            typeof item.call_id !== 'string' || !item.call_id || ids.has(item.call_id))
            throw invalid();
        let input;
        try {
            input = JSON.parse(item.arguments);
        }
        catch {
            throw invalid();
        }
        if (!input || typeof input !== 'object' || Array.isArray(input))
            throw invalid();
        ids.add(item.call_id);
        calls.push({ id: item.call_id, name: item.name, input: input });
    }
    return calls;
}
async function consumeTurn(res, opts, onDelta, lang) {
    const m = (0, chatgptMessages_1.chatGptMessages)(lang);
    if (!res.body)
        throw new Error(m.stream);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let text = '';
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done)
                throw new Error(m.stream);
            buffer += decoder.decode(value, { stream: true });
            // Match the complete SSE record; CRLF and even its two bytes may cross network chunks.
            let end;
            while ((end = /\r?\n\r?\n/.exec(buffer))) {
                const record = buffer.slice(0, end.index);
                buffer = buffer.slice(end.index + end[0].length);
                const data = record.split(/\r?\n/).filter(line => line.startsWith('data:'))
                    .map(line => line.slice(5).trimStart()).join('\n');
                if (!data)
                    continue;
                if (data === '[DONE]')
                    throw new Error(m.stream);
                const event = JSON.parse(data);
                switch (event.type) {
                    case 'response.output_text.delta':
                    case 'response.refusal.delta':
                        if (typeof event.delta === 'string') {
                            text += event.delta;
                            onDelta(event.delta);
                        }
                        break;
                    case 'response.completed': {
                        const output = event.response?.output;
                        if (!Array.isArray(output))
                            throw new Error(m.stream);
                        const toolCalls = completedTools(output, opts, lang);
                        if (!toolCalls.length)
                            return { text, toolCalls };
                        // created_by is server provenance, valid only on output. Keep the signed
                        // contents and item order, but send only the item types this adapter uses.
                        const history = output.filter(i => ['message', 'reasoning', 'function_call'].includes(i.type))
                            .map(i => {
                            const item = { ...i };
                            delete item.created_by;
                            return item;
                        });
                        return { text, toolCalls, reasoningDetails: history };
                    }
                    case 'response.failed':
                    case 'error':
                        throw new chatgptMessages_1.ChatGptHttpError(lang, 0, event.response?.error?.code ?? event.code ?? '');
                    case 'response.incomplete':
                        throw new Error(m.stream);
                }
            }
        }
    }
    finally {
        await reader.cancel().catch(() => undefined);
    }
}
class ChatGptProvider {
    constructor(model, lang = 'en') {
        this.model = model;
        this.lang = lang;
        this.session = (0, chatgptAccounts_1.chatGptAccountSignal)();
    }
    async chat(opts, onDelta) {
        if (opts.attachments?.length)
            throw new Error((0, chatgptMessages_1.chatGptMessages)(this.lang).textOnly);
        const system = [opts.system, ...opts.messages.filter(m => m.role === 'system').map(m => m.content)]
            .filter(Boolean).join('\n\n');
        const messages = opts.messages.flatMap((m) => m.role === 'system' ? [] : [{ role: m.role, content: m.content }]);
        await this.streamTurn({ system, messages, signal: opts.signal }, onDelta);
    }
    async streamTurn(opts, onDelta) {
        const input = inputItems(opts.messages, this.lang);
        const token = await (0, chatgptAccounts_1.getChatGptAccess)(this.lang, this.session);
        // Omit unsupported parameters (including max_output_tokens and previous_response_id).
        // https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations
        const res = await fetch(chatgptOAuth_1.chatGptApi + '/responses', {
            method: 'POST', redirect: 'error', signal: opts.signal ? AbortSignal.any([opts.signal, this.session]) : this.session,
            headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
            body: JSON.stringify({
                model: this.model || (await this.listModels())[0], store: false, stream: true, input,
                instructions: opts.system || undefined, include: ['reasoning.encrypted_content'],
                tools: opts.tools?.length ? [{
                        type: 'namespace', name: toolNamespace, description: 'Actions on notes in NoteFlow.',
                        tools: opts.tools.map(t => ({ type: 'function', name: t.name, description: t.description,
                            parameters: t.inputSchema, strict: false })),
                    }] : undefined,
            }),
        });
        await (0, chatgptMessages_1.assertChatGptResponse)(res, this.lang);
        return consumeTurn(res, opts, onDelta, this.lang);
    }
    async listModels() {
        const token = await (0, chatgptAccounts_1.getChatGptAccess)(this.lang, this.session);
        const res = await fetch(chatgptOAuth_1.chatGptApi + '/models', { headers: { authorization: 'Bearer ' + token },
            redirect: 'error', signal: AbortSignal.any([this.session, AbortSignal.timeout(20000)]) });
        await (0, chatgptMessages_1.assertChatGptResponse)(res, this.lang);
        const body = await res.json();
        const models = (body.models ?? []).filter(m => m.visibility === 'list' && typeof m.slug === 'string' && m.slug)
            .map(m => m.slug);
        if (!models.length)
            throw new Error((0, chatgptMessages_1.chatGptMessages)(this.lang).models);
        return models;
    }
    async test() {
        try {
            await this.listModels();
            return { ok: true };
        }
        catch (e) {
            return { ok: false, error: e.message };
        }
    }
}
exports.ChatGptProvider = ChatGptProvider;
