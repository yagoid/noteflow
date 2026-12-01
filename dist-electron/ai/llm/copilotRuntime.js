"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.copilotRuntimePath = copilotRuntimePath;
exports.copilotClientOptions = copilotClientOptions;
exports.listCopilotModels = listCopilotModels;
exports.copilotSessionOptions = copilotSessionOptions;
exports.runCopilotTurn = runCopilotTurn;
const promises_1 = require("node:fs/promises");
const node_os_1 = require("node:os");
const node_path_1 = __importDefault(require("node:path"));
const copilotMessages_1 = require("./copilotMessages");
// electron-builder unpacks the platform payload. A child process cannot execute an
// app.asar virtual path, so select its physical sibling in the packaged app.
function copilotRuntimePath(sdkEntry) {
    const marker = node_path_1.default.sep + 'app.asar' + node_path_1.default.sep;
    const index = sdkEntry.lastIndexOf(marker);
    if (index < 0)
        return undefined; // Let the SDK select and validate its development runtime.
    const platform = process.platform + '-' + process.arch;
    return node_path_1.default.join(sdkEntry.slice(0, index), 'app.asar.unpacked', 'node_modules', '@microsoft', 'copilot-sdk-' + platform, 'prebuilds', platform, process.platform === 'win32' ? 'copilot-runtime.exe' : 'copilot-runtime');
}
function copilotClientOptions(token, dir) {
    // The SDK starts an isolated worker with the explicit OAuth grant. Do not inherit
    // GH_TOKEN, NODE_OPTIONS, custom provider URLs, plugins or tracing exporters.
    const env = {};
    for (const key of ['SystemRoot', 'WINDIR', 'PATH', 'LANG', 'LC_ALL', 'TMP', 'TEMP', 'TMPDIR']) {
        if (process.env[key])
            env[key] = process.env[key];
    }
    env.HOME = dir;
    env.USERPROFILE = dir;
    env.XDG_CONFIG_HOME = dir;
    env.APPDATA = dir;
    env.LOCALAPPDATA = dir;
    return {
        mode: 'empty',
        runtime: { kind: 'spawned-stdio', path: copilotRuntimePath(require.resolve('@microsoft/copilot-sdk')),
            baseDirectory: dir, workingDirectory: dir, env },
        github: { token, useLoggedInUser: false },
        observability: { logLevel: 'none' },
    };
}
async function withClient(token, lang, signal, run) {
    signal?.throwIfAborted();
    const messages = (0, copilotMessages_1.copilotMessages)(lang);
    const directory = await (0, promises_1.mkdtemp)(node_path_1.default.join((0, node_os_1.tmpdir)(), 'noteflow-copilot-'));
    let client;
    let started = false;
    const timeout = AbortSignal.timeout(180000);
    const lifetime = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const stop = () => { void client?.forceStop().catch(() => { }); };
    lifetime.addEventListener('abort', stop, { once: true });
    try {
        const sdk = await Promise.resolve().then(() => __importStar(require('@microsoft/copilot-sdk')));
        client = new sdk.CopilotClient(copilotClientOptions(token, directory));
        lifetime.throwIfAborted();
        await client.start();
        lifetime.throwIfAborted();
        started = true;
        const result = await run(client, directory);
        lifetime.throwIfAborted();
        return result;
    }
    catch (error) {
        signal?.throwIfAborted();
        // Raw SDK startup/request diagnostics may include request bodies or environment
        // values. Only translated, credential-free messages cross the IPC boundary.
        if (timeout.aborted)
            throw new Error(messages.timeout);
        if (!started)
            throw new Error(messages.runtime);
        const detail = error instanceof Error ? error.message : '';
        if (/\b401\b|unauthenticated|bad credentials/i.test(detail))
            throw new Error(messages.unauthorized);
        if (/\b429\b|quota.exceeded|rate.limit/i.test(detail))
            throw new Error(messages.quota);
        throw new Error(messages.request);
    }
    finally {
        lifetime.removeEventListener('abort', stop);
        await client?.forceStop().catch(() => { });
        await (0, promises_1.rm)(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
}
async function listCopilotModels(token, lang, signal) {
    const models = await withClient(token, lang, signal, async (client) => (await client.listModels())
        .filter(model => model.policy?.state !== 'disabled').map(model => model.id));
    if (!models.length)
        throw new Error((0, copilotMessages_1.copilotMessages)(lang).models);
    return [...new Set(['auto', ...models])];
}
function copilotSessionOptions(model, system, schemas, directory) {
    return {
        clientName: 'NoteFlow', model, workingDirectory: directory, configDirectory: directory,
        systemMessage: { mode: 'replace', content: (system ? system + '\n\n' : '') +
                'The input is the ordered JSON transcript from NoteFlow with user, assistant, and tool roles. Continue it as the assistant.' },
        tools: {
            // Runtime executors stay disabled. External declarations have no handler. NoteFlow
            // captures the requested calls and runs them under its normal confirmation rules.
            availableTools: schemas.map(tool => 'custom:' + tool.name),
            excludedTools: ['builtin:*', 'mcp:*'],
            definitions: schemas.map(tool => ({
                name: tool.name, description: tool.description, parameters: tool.inputSchema, defer: 'never',
            })),
        },
        permissions: { onRequest: () => ({ kind: 'reject' }) },
        enableConfigDiscovery: false,
        hooks: { enableHostHooks: false, enableRepositoryHooks: false },
        extensions: { enabled: false },
        state: { infiniteSessions: { enabled: false } },
        events: { streaming: true, includeSubAgentStreamingEvents: false },
    };
}
function runCopilotTurn(token, lang, model, opts, onDelta) {
    if (opts.messages.some(m => m.role === 'user' && m.attachments?.length)) {
        throw new Error((0, copilotMessages_1.copilotMessages)(lang).attachment);
    }
    const schemas = opts.tools ?? [];
    return withClient(token, lang, opts.signal, async (client, directory) => {
        const session = await client.createSession(copilotSessionOptions(model, opts.system, schemas, directory));
        opts.signal?.throwIfAborted();
        let text = '';
        let finishToolTurn;
        const toolTurn = new Promise(resolve => { finishToolTurn = resolve; });
        session.on('assistant.message_delta', event => {
            if (event.agentId || opts.signal?.aborted)
                return;
            text += event.data.deltaContent;
            onDelta(event.data.deltaContent);
        });
        session.on('assistant.message', event => {
            if (event.agentId || !event.data.toolRequests?.length)
                return;
            const toolCalls = event.data.toolRequests.flatMap(call => {
                const args = call.arguments ?? {};
                if (!schemas.some(s => s.name === call.name) || typeof args !== 'object' || Array.isArray(args))
                    return [];
                return [{ id: call.toolCallId, name: call.name, input: args }];
            });
            if (!text && event.data.content) {
                text = event.data.content;
                onDelta(text);
            }
            finishToolTurn({ text, toolCalls });
        });
        // The engine waits for external tool results. Stopping this one-shot runtime
        // hands control back to NoteFlow, including its confirmation and deletion UI.
        const completed = session.sendAndWait(JSON.stringify(opts.messages), 180000).then(event => {
            if (!text && event?.data.content) {
                text = event.data.content;
                onDelta(text);
            }
            return { text, toolCalls: [] };
        });
        return Promise.race([toolTurn, completed]);
    });
}
