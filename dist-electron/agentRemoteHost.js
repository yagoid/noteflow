"use strict";
// Agent tasks — "Run on another computer", the HOST's round: look at the
// agent.md of every note for requests meant for this computer, refuse the ones
// that cannot run (writing the code in the block) and launch the others —
// `noteflow run <ids> --unattended …` in a terminal, with no dialog (nobody is
// at the keyboard) — and the REQUESTER's side of this app (requestRemoteRun:
// sign a request for a paired computer). The rules are agentRemote.ts (pure);
// the disk, the lock, the settings and the launch are INJECTED (main.ts
// supplies the real ones; tests/electron/agentRemote.test.ts an in-memory
// disk and tests/cli/agentRemote.test.ts a temp notes dir, the launch faked).
// Main never touches note.md or a section here: only agent.md, under the CLI's
// lock of the note folder. Docs: .agents/context/patterns.md "Tareas con
// agentes: ejecutar desde otro dispositivo".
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.runRemoteRound = runRemoteRound;
exports.parseAgentRemoteRequest = parseAgentRemoteRequest;
exports.requestRemoteRun = requestRemoteRun;
exports.setAgentRemoteHost = setAgentRemoteHost;
exports.pairAgentRemoteDevice = pairAgentRemoteDevice;
const agentRemote = __importStar(require("./agentRemote"));
const agentRun_1 = require("./agentRun");
const agentTasks_1 = require("./agentTasks");
/** Writes the host's verdicts on some blocks of a note, under its lock, on what agent.md holds NOW. */
async function writeVerdicts(deps, dir, hostId, changes) {
    if (changes.length === 0)
        return [];
    return deps.withLock(dir, () => {
        const text = deps.readAgentText(dir);
        if (text === null)
            return [];
        const blocks = (0, agentTasks_1.parseAgentDoc)(text);
        const before = new Map(blocks.map((b) => [b.id, `${b.meta.runOn}|${b.meta.runSig ?? ''}`]));
        const res = agentRemote.applyRemoteVerdicts(blocks, hostId, changes, new Date(deps.now()).toISOString());
        if (res.changed > 0)
            deps.writeBlocks(dir, res.blocks);
        // The ids whose request was the one judged (and is now gone).
        return changes.filter((c) => before.get(c.id) === `${hostId}|${c.sig ?? ''}`).map((c) => c.id);
    });
}
/**
 * One round of the host. Nothing at all with the host switched off
 * (`remote.enabled`), without a host id, or in a build that cannot open a
 * terminal with the CLI: no request is refused then, it just waits. Otherwise,
 * per note with requests for this host:
 *   1. agentRemote.judgeRemoteRequests → the refusals are written (code +
 *      date, request removed; the task stays queued);
 *   2. the accepted ones — in the order of their lines, one `noteflow run` per
 *      note — are prepared (Node, the script, a dry run of that very run):
 *      a failure refuses them all with its code;
 *   3. their signatures are remembered as run (`consumed`), the requests are
 *      removed from agent.md, and the terminal opens. One that does not open
 *      is refused as `launch_failed`.
 */
async function runRemoteRound(deps) {
    const result = { launched: [], rejected: [] };
    const stored = deps.readAgentTasks();
    const remote = agentRemote.sanitizeAgentRemote(stored, deps.hostname);
    if (!remote.enabled || !remote.hostId || !deps.terminalAvailable)
        return result;
    const settings = (0, agentTasks_1.sanitizeAgentTaskSettings)(stored);
    // The agent chosen for remote runs or, with 'same', that of "Run with" — a desktop app → its agent's
    // CLI (nobody would press the app's button); a custom link → none. Its --agent, model and effort come
    // from the same choice (agentRemoteRunArgs), and so does the dry run of `prepare` (it runs those very arguments).
    const agentSupported = agentRemote.agentRemoteRunner(settings, remote).supported;
    const nowMs = deps.now();
    for (const dir of deps.agentNoteDirs()) {
        const text = deps.readAgentText(dir);
        if (text === null || !text.includes(`runOn: ${remote.hostId}`))
            continue;
        const blocks = (0, agentTasks_1.parseAgentDoc)(text);
        if (!blocks.some((b) => b.meta.runOn === remote.hostId))
            continue;
        const note = deps.readNote(dir);
        if (!note)
            continue;
        const verdicts = agentRemote.judgeRemoteRequests({ dir, noteId: note.id, title: note.title, encrypted: note.encrypted, linked: deps.isLinkedNote(note.id), sections: note.sections, blocks }, {
            remote,
            featureOn: settings.enabled,
            folderOk: (noteId) => {
                const folder = (0, agentRun_1.agentFolderOf)(stored, noteId);
                return folder !== '' && deps.isDirectory(folder);
            },
            agentSupported,
            nowMs,
        });
        const refuse = async (items, code) => {
            const done = await writeVerdicts(deps, dir, remote.hostId, items.map((v) => ({ id: v.id, sig: v.sig, rejected: code })));
            for (const id of done)
                result.rejected.push({ dir, id, code });
        };
        for (const v of verdicts)
            if (v.kind === 'reject')
                await refuse([v], v.code);
        const accepted = agentRemote.acceptedInLineOrder(verdicts);
        if (accepted.length === 0)
            continue;
        const ids = accepted.map((a) => a.id);
        // The digest verified for each: the run checks it again when it claims the task (--expect).
        const digests = Object.fromEntries(accepted.map((a) => [a.id, a.digest]));
        const folder = (0, agentRun_1.agentFolderOf)(stored, note.id);
        const args = agentRemote.agentRemoteRunArgs({ ids, digests, settings, remote });
        const prepared = await deps.prepare({ noteId: note.id, dir, folder, args });
        if (!prepared.ok) {
            await refuse(accepted, prepared.code);
            continue;
        }
        // Remembered as run BEFORE the request goes: a sync that brings it back never runs it twice.
        deps.updateAgentTasks((now) => agentRemote.withAgentRemoteConsumed(now, accepted.map((a) => a.sig), deps.hostname));
        const cleared = await writeVerdicts(deps, dir, remote.hostId, accepted.map((a) => ({ id: a.id, sig: a.sig, rejected: null })));
        const go = accepted.filter((a) => cleared.includes(a.id));
        if (go.length === 0)
            continue;
        const goIds = go.map((a) => a.id);
        let goArgs = args;
        let launch = prepared;
        if (goIds.length !== ids.length) {
            // A request changed while this one was judged (it waits for the next round): the run without it.
            goArgs = agentRemote.agentRemoteRunArgs({ ids: goIds, digests, settings, remote });
            launch = await deps.prepare({ noteId: note.id, dir, folder, args: goArgs });
        }
        const started = launch.ok ? await launch.start() : false;
        if (started) {
            result.launched.push({ dir, noteId: note.id, ids: goIds, args: goArgs });
        }
        else {
            // The request is gone already: the refusal is written on its own.
            const at = new Date(deps.now()).toISOString();
            await deps.withLock(dir, () => {
                const now = deps.readAgentText(dir);
                if (now === null)
                    return;
                const fresh = (0, agentTasks_1.parseAgentDoc)(now);
                let changed = false;
                for (const b of fresh) {
                    if (!goIds.includes(b.id) || b.meta.runOn)
                        continue;
                    agentRemote.clearAgentRequest(b.meta, { code: 'launch_failed', at, by: remote.hostId });
                    changed = true;
                }
                if (changed)
                    deps.writeBlocks(dir, fresh);
            });
            for (const id of goIds)
                result.rejected.push({ dir, id, code: 'launch_failed' });
        }
    }
    return result;
}
/** The payload of 'agent-remote:request', validated — null when it is not one. */
function parseAgentRemoteRequest(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        return null;
    const r = raw;
    if (typeof r.noteId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(r.noteId))
        return null;
    if (typeof r.hostId !== 'string' || !agentRemote.AGENT_REMOTE_HOST_ID_RE.test(r.hostId))
        return null;
    if (!Array.isArray(r.ids) || r.ids.length === 0 || r.ids.length > 100)
        return null;
    const ids = [];
    for (const id of r.ids) {
        if (typeof id !== 'string' || !/^[a-z0-9]{5}$/.test(id))
            return null;
        if (!ids.includes(id))
            ids.push(id);
    }
    return { noteId: r.noteId, ids, hostId: r.hostId };
}
/**
 * 'agent-remote:request': signs a request for tasks `ids` of note `noteId` on
 * host `hostId` and writes it in agent.md — what `noteflow task request` does.
 * The page sends ids and names a paired host; the secret and the signature
 * never leave main. The tasks must be on disk already queued and unchecked
 * (the page queued them in the editor and waited for the write: main never
 * writes a section); a task without a block gets one (title, section, state).
 * The feature must be on and the note neither encrypted nor linked. Never this
 * computer's own host id ('own_computer'): asking itself would launch an agent
 * here that nobody approved.
 */
async function requestRemoteRun(deps, raw) {
    const req = parseAgentRemoteRequest(raw);
    if (!req)
        return { ok: false, code: 'invalid_request' };
    const settings = deps.readSettings();
    if (!(0, agentTasks_1.sanitizeAgentTaskSettings)(settings.agentTasks).enabled || deps.isLinkedNote(req.noteId))
        return { ok: false, code: 'disabled' };
    const host = agentRemote.sanitizeRemoteHosts(settings.remoteHosts).find((h) => h.hostId === req.hostId);
    if (!host)
        return { ok: false, code: 'not_paired' };
    const own = agentRemote.sanitizeAgentRemote(settings.agentTasks, '').hostId;
    if (own && host.hostId === own)
        return { ok: false, code: 'own_computer' };
    const dir = deps.noteDirOf(req.noteId);
    if (!dir)
        return { ok: false, code: 'task_not_found' };
    try {
        return await deps.withLock(dir, () => {
            const note = deps.readNote(dir);
            // The folder found by its name must be the note asked for (its frontmatter's id is what is signed).
            if (!note || note.id !== req.noteId)
                return { ok: false, code: 'task_not_found' };
            if (note.encrypted)
                return { ok: false, code: 'disabled' };
            const lines = new Map();
            for (const s of note.sections) {
                const content = String(s.content ?? '');
                for (const t of content.includes('🤖') ? (0, agentTasks_1.agentTaskLines)(content) : []) {
                    if (t.marker && !lines.has(t.marker.id))
                        lines.set(t.marker.id, { content, index: t.index, state: t.marker.state, checked: t.checked, text: t.text, section: String(s.name ?? '') });
                }
            }
            for (const id of req.ids) {
                const line = lines.get(id);
                if (!line)
                    return { ok: false, code: 'task_not_found' };
                if (line.state !== 'queued' || line.checked)
                    return { ok: false, code: 'not_queued' };
            }
            const nowIso = new Date(deps.now()).toISOString();
            const text = deps.readAgentText(dir);
            const blocks = text === null ? [] : (0, agentTasks_1.parseAgentDoc)(text);
            for (const id of req.ids) {
                const line = lines.get(id);
                let block = blocks.find((b) => b.id === id);
                if (!block) {
                    block = { id, meta: { title: line.text, section: line.section, state: 'queued', createdAt: nowIso }, body: '' };
                    blocks.push(block);
                }
                agentRemote.setAgentRequest(block.meta, agentRemote.signAgentRequest({
                    host, noteId: note.id, noteTitle: note.title, sectionName: line.section, taskId: id, content: line.content, index: line.index, runAt: nowIso,
                }));
            }
            deps.writeBlocks(dir, blocks);
            return { ok: true, host: host.name };
        });
    }
    catch (err) {
        return { ok: false, code: err instanceof Error && /being written by another process/.test(err.message) ? 'busy' : 'failed' };
    }
}
/**
 * 'agent-remote:set': `enabled` / `name` / `permissions` / `agent`; switching on and
 * choosing 'all' ask first — once: switching on with 'all' (already kept, or in the same
 * patch) is one 'enableAll' question. The agent asks nothing: it is one of the terminal
 * agents "Run with" can choose already (agentRemote.AGENT_REMOTE_AGENTS), never a command or a link.
 */
async function setAgentRemoteHost(deps, patch) {
    const p = patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {};
    const now = agentRemote.sanitizeAgentRemote(deps.readAgentTasks(), deps.hostname);
    const permissions = p.permissions === 'edits' || p.permissions === 'all' ? p.permissions : now.permissions;
    if (p.enabled === true && !now.enabled) {
        if (!(await deps.confirm(permissions === 'all' ? 'enableAll' : 'enable')))
            return { canceled: true };
    }
    else if (permissions === 'all' && now.permissions !== 'all' && !(await deps.confirm('all'))) {
        return { canceled: true };
    }
    deps.updateAgentTasks((stored) => agentRemote.patchAgentRemote(agentRemote.ensureAgentRemoteHost(stored, deps.hostname, deps.newHostId).next, p, deps.hostname));
    return { canceled: false };
}
/** 'agent-remote:pair': asks first; then a new pair (its secret from `random`) and its code, answered once. */
async function pairAgentRemoteDevice(deps, label, random) {
    if (!(await deps.confirm('pair')))
        return { canceled: true };
    let code = '';
    deps.updateAgentTasks((stored) => {
        const res = agentRemote.addAgentRemotePair(agentRemote.ensureAgentRemoteHost(stored, deps.hostname, deps.newHostId).next, {
            label: typeof label === 'string' ? label : '', pairId: random.pairId(), secret: random.secret(), nowIso: random.nowIso(), hostname: deps.hostname,
        });
        code = res.code;
        return res.next;
    });
    return { code };
}
