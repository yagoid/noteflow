"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_LLM_CONFIG = exports.decryptSecret = exports.encryptSecret = exports.PRESETS = exports.isSubscription = void 0;
exports.withoutRetiredPresets = withoutRetiredPresets;
exports.withAssistantDisabled = withAssistantDisabled;
exports.acceptsBaseUrl = acceptsBaseUrl;
exports.connectionErrorMessage = connectionErrorMessage;
exports.resolveConfig = resolveConfig;
exports.providerCapabilities = providerCapabilities;
exports.toPublic = toPublic;
exports.isKnownPreset = isKnownPreset;
exports.asActivePreset = asActivePreset;
exports.toPublicFor = toPublicFor;
exports.withPresetFields = withPresetFields;
exports.notConfiguredMessage = notConfiguredMessage;
exports.getProvider = getProvider;
const presets_1 = require("./presets");
const chatgpt_1 = require("./chatgpt");
const claudePlan_1 = require("./claudePlan");
const subscriptionSessions_1 = require("./subscriptionSessions");
const copilot_1 = require("./copilot");
const secret_1 = require("./secret");
const anthropic_1 = require("./anthropic");
const openaiCompatible_1 = require("./openaiCompatible");
const i18n_1 = require("../../i18n");
const connectionErrors_1 = require("./connectionErrors");
var presets_2 = require("./presets");
Object.defineProperty(exports, "isSubscription", { enumerable: true, get: function () { return presets_2.isSubscription; } });
Object.defineProperty(exports, "PRESETS", { enumerable: true, get: function () { return presets_2.PRESETS; } });
var secret_2 = require("./secret");
Object.defineProperty(exports, "encryptSecret", { enumerable: true, get: function () { return secret_2.encryptSecret; } });
Object.defineProperty(exports, "decryptSecret", { enumerable: true, get: function () { return secret_2.decryptSecret; } });
exports.DEFAULT_LLM_CONFIG = { active: 'anthropic', byPreset: {} };
/** Preset of the retired NoteFlow AI plan (managed LLM). It may still be stored in
 *  settings.aiLlm of a former subscriber: withoutRetiredPresets migrates it on read. */
const RETIRED_MANAGED_PRESET = 'noteflow';
/**
 * settings.aiLlm without what the retired managed plan left behind: an `active` that is
 * still `noteflow` goes back to the provider the user had before it (lastByoProvider, if
 * it is still a known preset) or to the default, and the plan's own leftovers
 * (lastByoProvider, byPreset.noteflow) are dropped. Every other preset's key, model and
 * URL is kept as it is, and so is `disabled`. Returns the SAME object when there is
 * nothing to migrate, so the caller can tell whether to persist.
 */
function withoutRetiredPresets(cfg) {
    const leftover = cfg.active === RETIRED_MANAGED_PRESET || cfg.lastByoProvider !== undefined ||
        Object.prototype.hasOwnProperty.call(cfg.byPreset ?? {}, RETIRED_MANAGED_PRESET);
    if (!leftover)
        return cfg;
    const last = cfg.lastByoProvider;
    const fallback = last && presets_1.PRESETS.some((p) => p.id === last) ? last : exports.DEFAULT_LLM_CONFIG.active;
    const byPreset = { ...(cfg.byPreset ?? {}) };
    delete byPreset[RETIRED_MANAGED_PRESET];
    const out = {
        ...cfg,
        active: cfg.active === RETIRED_MANAGED_PRESET ? fallback : cfg.active,
        byPreset,
    };
    delete out.lastByoProvider;
    return out;
}
/**
 * Turns the assistant off or back on. Everything else is kept as it is — the active provider
 * and each preset's key/model/URL — so turning it back on restores the assistant exactly as
 * it was. `false` drops the field instead of storing it.
 */
function withAssistantDisabled(cfg, disabled) {
    const out = { ...cfg };
    if (disabled)
        out.disabled = true;
    else
        delete out.disabled;
    return out;
}
function effectiveModel(cfg) {
    const preset = (0, presets_1.presetOf)(cfg.active);
    const ps = cfg.byPreset[preset.id] ?? {};
    // The model is free-form (the user may type any id their provider serves): the stored
    // value is honoured as-is, else the preset's first suggestion.
    return ps.model?.trim() || preset.suggestedModels[0] || '';
}
/**
 * Whether a custom base URL may be stored/used for `presetId`. Presets with
 * `editableBaseUrl: false` are pinned to their built-in endpoint (Anthropic's SDK and the
 * subscription providers, which never talk to a user-supplied host).
 */
function acceptsBaseUrl(presetId) {
    return (0, presets_1.presetOf)(presetId).editableBaseUrl;
}
/** The endpoint requests actually go to. A non-editable preset ALWAYS resolves to its own
 *  baseUrl, whatever settings.json says (it may have been written by an older build or by hand). */
function effectiveBaseUrl(cfg) {
    const preset = (0, presets_1.presetOf)(cfg.active);
    if (!preset.editableBaseUrl)
        return preset.baseUrl;
    const ps = cfg.byPreset[preset.id] ?? {};
    return ps.baseUrl?.trim() || preset.baseUrl;
}
/** `raw` (an error of a request to `cfg`'s active provider) reworded when its server couldn't be
 *  reached — instead of Node's bare `fetch failed` (see connectionErrors.ts). */
function connectionErrorMessage(cfg, raw, messages) {
    const preset = (0, presets_1.presetOf)(cfg.active);
    return (0, connectionErrors_1.friendlyConnectionError)(raw, { presetId: preset.id, impl: preset.impl, baseUrl: effectiveBaseUrl(cfg) }, messages);
}
/** Decrypt the active preset's key and fill defaults — in-memory only, never persisted. */
function resolveConfig(cfg) {
    const preset = (0, presets_1.presetOf)(cfg.active);
    const ps = cfg.byPreset[preset.id] ?? {};
    return {
        impl: preset.impl,
        ...(preset.id === 'claude-plan' ? { claudeAccount: ps.claudeAccount } : {}),
        model: effectiveModel(cfg),
        baseUrl: effectiveBaseUrl(cfg),
        apiKey: !(0, presets_1.isSubscription)(preset.id) && ps.encryptedApiKey ? (0, secret_1.decryptSecret)(ps.encryptedApiKey) : '',
    };
}
/** Native attachment support per preset (the app never extracts text itself). */
function providerCapabilities(preset) {
    // PDF is only reliable on Anthropic (native document blocks). Images (vision) are model-dependent,
    // so each preset declares a default via `images`: text-only providers (DeepSeek, MiniMax, Moonshot's
    // suggested models) set it to false; vision-capable/flexible ones default to true.
    return { images: preset.images ?? true, pdf: preset.impl === 'anthropic' };
}
/** Renderer-safe projection of the ACTIVE preset: no key, plus a `configured` flag the UI gates on. */
function toPublic(cfg) {
    const preset = (0, presets_1.presetOf)(cfg.active);
    const ps = cfg.byPreset[preset.id] ?? {};
    const model = effectiveModel(cfg);
    const hasKey = !!ps.encryptedApiKey;
    const subscriptionLinked = preset.id === 'chatgpt' ? (0, chatgpt_1.hasChatGptSession)()
        : preset.id === 'copilot' ? (0, copilot_1.hasCopilotSession)() : Boolean(ps.claudeAccount);
    let configured = (!preset.needsKey || hasKey) && !!model;
    if ((0, presets_1.isSubscription)(preset.id))
        configured = configured && subscriptionLinked;
    return {
        active: preset.id,
        model,
        baseUrl: effectiveBaseUrl(cfg),
        hasKey,
        configured,
        ...((0, presets_1.isSubscription)(preset.id) ? { subscriptionLinked, subscriptionRevision: subscriptionSessions_1.subscriptionSessions.revision(preset.id) } : {}),
        capabilities: providerCapabilities(preset),
        ...(cfg.disabled ? { disabled: true } : {}),
    };
}
// ── Editing a preset that is NOT the active one ──────────────────────────────
// Settings → AI shows every source's fields (key, URL, model, test) before the user
// activates it. The store is already per preset (cfg.byPreset[id]), so the IPC handlers
// take an optional `preset` id and work on THAT preset's own state — never on `active`.
/** Whether a renderer-supplied id names a known preset. Unknown ids are rejected, not
 *  mapped through presetOf's Anthropic fallback (that would edit the wrong provider). */
function isKnownPreset(id) {
    return typeof id === 'string' && presets_1.PRESETS.some((p) => p.id === id);
}
/** The config seen as if `presetId` were active — an in-memory copy for resolving/listing/
 *  testing that preset. Never persist it: it would switch the provider in use. */
function asActivePreset(cfg, presetId) {
    return { ...cfg, active: presetId };
}
/** toPublic for any preset. For the active one it IS toPublic; for another one it is that
 *  preset's own view (`active` = that preset's id) WITHOUT `disabled`, which only describes
 *  the active configuration. */
function toPublicFor(cfg, presetId) {
    if (presetId === cfg.active)
        return toPublic(cfg);
    const view = toPublic(asActivePreset(cfg, presetId));
    delete view.disabled;
    return view;
}
/**
 * Applies field edits to ONE preset's own state (byPreset[presetId]) and returns the new
 * config. Never touches `active`. A base URL is only stored for presets that allow editing
 * it (acceptsBaseUrl).
 */
function withPresetFields(cfg, presetId, patch) {
    const ps = { ...(cfg.byPreset[presetId] ?? {}) };
    if (patch.model !== undefined)
        ps.model = patch.model;
    if (patch.baseUrl !== undefined) {
        if (acceptsBaseUrl(presetId))
            ps.baseUrl = patch.baseUrl;
        else
            console.warn(`[LLM] ignored a baseUrl for preset "${presetId}" (its endpoint is fixed)`);
    }
    if (patch.clearKey)
        ps.encryptedApiKey = undefined;
    else if (!(0, presets_1.isSubscription)(presetId) && typeof patch.apiKey === 'string' && patch.apiKey.length > 0)
        ps.encryptedApiKey = (0, secret_1.encryptSecret)(patch.apiKey);
    return { ...cfg, byPreset: { ...cfg.byPreset, [presetId]: ps } };
}
/** User-facing reason why toPublic().configured is false. */
function notConfiguredMessage(cfg, lang = 'en') {
    if ((0, presets_1.isSubscription)(cfg.active))
        return (0, i18n_1.getMessages)(lang).subscription.connect;
    return 'No LLM provider configured';
}
function getProvider(resolved, lang = 'en') {
    if (resolved.impl === 'chatgpt')
        return new chatgpt_1.ChatGptProvider(resolved.model, lang);
    if (resolved.impl === 'claude-plan')
        return new claudePlan_1.ClaudePlanProvider(resolved.model, lang, resolved.claudeAccount);
    if (resolved.impl === 'copilot')
        return new copilot_1.CopilotProvider(resolved.model, lang);
    if (resolved.impl === 'anthropic')
        return new anthropic_1.AnthropicProvider(resolved);
    return new openaiCompatible_1.OpenAiCompatibleProvider(resolved);
}
