// Pure, runtime-agnostic logic for the NoteFlow AI proxy (managed LLM plan).
// Deliberately uses ONLY standard Web/JS APIs — no Deno.* — so it runs
// unchanged in the Edge Function (Deno) and under vitest on Node. Covered by
// tests/supabase/ai-proxy.test.ts (and ai-autocomplete.test.ts for the inline
// autocomplete section at the end). Same philosophy as billing-webhook/logic.ts.

// ── Model catalog ─────────────────────────────────────────────────────────────
// The catalog of the managed plan (which models it serves, their list price,
// their reasoning effort, which accept images, which one is recommended, and
// which retired ids map to a successor) lives in the public.ai_models table
// (migrations 0012 + 0013) — adding a model is inserting a row: no redeploy, no
// app release. index.ts reads it with a short in-memory cache (catalogFromRows
// turns the enabled rows into a ModelCatalog, aliasEdgesFromRows collects the
// `replaced_by` edges) and falls back to FALLBACK_MODEL_CATALOG /
// FALLBACK_MODEL_ALIASES when the table is unreachable or has no usable row.
// The catalog drives everything model-related: the allowlist of
// POST /chat/completions (plus the alias rewrite), the prices the reservation
// is estimated with, the reasoning effort injected upstream, and GET /models,
// whose body (modelsListBody) is what the desktop client caches as ITS catalog.

/** Reasoning effort levels the proxy may inject (the ai_models CHECK constraint). */
export const REASONING_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high'] as const
export type ReasoningEffort = (typeof REASONING_EFFORTS)[number]

/** One model of the managed plan's catalog. */
export interface CatalogModel {
  /** OpenRouter model id. */
  id: string
  /** Native vision support (the client gates image attachments on it). */
  images: boolean
  /**
   * OpenRouter LIST price in USD per 1M input / output tokens. Only used to
   * ESTIMATE a request (the reservation) and as the fallback cost when the
   * upstream reports tokens but no `usage.cost`; the real charge is
   * OpenRouter's `usage.cost` (which already includes reasoning tokens, cache
   * discounts and peak-hour surcharges).
   */
  priceInUsd: number
  priceOutUsd: number
  /**
   * Reasoning effort the proxy INJECTS upstream (`reasoning: { effort }`) —
   * server-controlled only, the client's own `reasoning` is always dropped.
   * Null = send nothing (the model's default).
   */
  reasoningEffort: ReasoningEffort | null
  /** Highlighted in the client's picker; the reference model of cost_index. */
  recommended: boolean
}

/** Ordered catalog — the first entry is the client's default model. */
export type ModelCatalog = readonly CatalogModel[]

/** Retired model id → successor id (`replaced_by` edges, or resolved aliases). */
export type ModelAliases = Readonly<Record<string, string>>

/**
 * BACKUP catalog, used only when public.ai_models cannot be read or has no
 * enabled usable row. Mirrors the catalog the migrations leave in the table
 * (0013 seed + the data-only 0019: same ids, order, prices, efforts, vision
 * and recommended flags) and the client's own fallback
 * (NOTEFLOW_AI_MODELS + NOTEFLOW_AI_MODEL_META in electron/ai/llm/presets.ts)
 * — tests/supabase/ai-catalog-mirror.test.ts pins the three together. It is a
 * safety net, NOT where the catalog is managed: new models go into the table.
 * All curated models MUST support tool calling (the NoteFlow chat is agentic).
 * Prices: OpenRouter list prices (USD / 1M tokens) on 2026-10-24 (gpt-6.x:
 * 2026-12-02).
 */
export const FALLBACK_MODEL_CATALOG: ModelCatalog = [
  // Recommended default. Weekday peak hours bill ×2 — usage.cost reflects it.
  { id: 'deepseek/deepseek-v4.1-flash-1017', images: true, priceInUsd: 0.15, priceOutUsd: 0.6, reasoningEffort: null, recommended: true },
  { id: 'openai/gpt-6-luna', images: true, priceInUsd: 0.1, priceOutUsd: 0.5, reasoningEffort: null, recommended: false },
  { id: 'anthropic/claude-haiku-5.5', images: true, priceInUsd: 0.1, priceOutUsd: 0.5, reasoningEffort: null, recommended: false },
  { id: 'xiaomi/mimo-v2.6-pro', images: true, priceInUsd: 0.435, priceOutUsd: 0.87, reasoningEffort: null, recommended: false },
  // The smartest — and by far the priciest — model: spends the allowance fastest.
  { id: 'openai/gpt-6.2-sol', images: true, priceInUsd: 2, priceOutUsd: 10, reasoningEffort: 'low', recommended: false },
]

/**
 * BACKUP alias edges (retired id → successor), mirroring the `replaced_by`
 * updates of migrations 0013 and 0019, already resolved to a served model
 * (grok/kimi → gpt-5.6-sol → gpt-6.2-sol is stored as a single hop). They
 * keep internal/QA builds of main from before the DB catalog (b74fad0) working — they ship a hardcoded catalog
 * (deepseek-v4-pro as their default) and know nothing about the table — and
 * cover cached client catalogs: requests for retired ids are rewritten to the
 * successor instead of failing with 400 model_not_allowed. (No public release
 * ever shipped the managed plan before the DB catalog.)
 */
export const FALLBACK_MODEL_ALIASES: ModelAliases = {
  'deepseek/deepseek-v4-pro': 'deepseek/deepseek-v4.1-flash-1017',
  'deepseek/deepseek-v4-flash': 'deepseek/deepseek-v4.1-flash-1017',
  'xiaomi/mimo-v2.5-pro': 'xiaomi/mimo-v2.6-pro',
  'anthropic/claude-haiku-4.5': 'anthropic/claude-haiku-5.5',
  'x-ai/grok-4.5': 'openai/gpt-6.2-sol',
  'moonshotai/kimi-k3': 'openai/gpt-6.2-sol',
  'openai/gpt-5.6-luna': 'openai/gpt-6-luna',
  'openai/gpt-5.6-sol': 'openai/gpt-6.2-sol',
}

/** Ids of the backup catalog, in order. */
export const DEFAULT_ALLOWED_MODELS: readonly string[] = FALLBACK_MODEL_CATALOG.map((m) => m.id)

/** Non-negative finite number from a JSON number or a numeric string (PostgREST
 *  serializes `numeric` as a JSON number, but a string must not break us). */
function nonNegativeNumber(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
  return Number.isFinite(n) && n >= 0 ? n : null
}

function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return typeof value === 'string' && (REASONING_EFFORTS as readonly string[]).includes(value)
}

/**
 * public.ai_models rows → catalog: only rows with `enabled = true`, ordered by
 * sort_order (then id, for a deterministic order on ties). Defensive: a row
 * with a missing/blank id, a missing / negative / non-numeric price (an
 * enabled model without a price cannot be estimated — SQL allows the null, the
 * proxy does not serve it), a non-boolean `images` or an unknown
 * `reasoning_effort` is SKIPPED (one bad row must not take the whole catalog
 * down), and a repeated id keeps its first occurrence. `recommended` is true
 * only when the column is exactly `true`. Null when nothing usable is left
 * (not an array, empty table, everything disabled) — the caller then serves
 * FALLBACK_MODEL_CATALOG.
 */
export function catalogFromRows(rows: unknown): ModelCatalog | null {
  if (!Array.isArray(rows)) return null
  const picked: Array<CatalogModel & { sortOrder: number }> = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) continue
    const r = row as Record<string, unknown>
    if (r.enabled !== true) continue
    const id = typeof r.id === 'string' ? r.id.trim() : ''
    const priceInUsd = nonNegativeNumber(r.price_in_usd)
    const priceOutUsd = nonNegativeNumber(r.price_out_usd)
    const effort = r.reasoning_effort ?? null
    if (!id || seen.has(id) || priceInUsd === null || priceOutUsd === null) continue
    if (typeof r.images !== 'boolean' || (effort !== null && !isReasoningEffort(effort))) continue
    seen.add(id)
    const sortOrder = typeof r.sort_order === 'number' && Number.isFinite(r.sort_order) ? r.sort_order : 0
    picked.push({
      id,
      images: r.images,
      priceInUsd,
      priceOutUsd,
      reasoningEffort: effort,
      recommended: r.recommended === true,
      sortOrder,
    })
  }
  if (picked.length === 0) return null
  picked.sort((a, b) => a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return picked.map(({ sortOrder: _sortOrder, ...model }) => model)
}

/**
 * public.ai_models rows → raw alias edges (`id` → `replaced_by`), from ANY row
 * (enabled or not) with a non-blank `replaced_by` different from its own id.
 * Malformed rows are skipped; a repeated id keeps its first edge. The edges
 * are resolved against the served catalog by resolveModelAliases.
 */
export function aliasEdgesFromRows(rows: unknown): Record<string, string> {
  const edges: Record<string, string> = {}
  if (!Array.isArray(rows)) return edges
  for (const row of rows) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) continue
    const r = row as Record<string, unknown>
    const id = typeof r.id === 'string' ? r.id.trim() : ''
    const to = typeof r.replaced_by === 'string' ? r.replaced_by.trim() : ''
    // '__proto__' would hit the prototype setter of the plain object.
    if (!id || !to || id === to || id === '__proto__' || Object.prototype.hasOwnProperty.call(edges, id)) continue
    edges[id] = to
  }
  return edges
}

/** Longest replaced_by chain followed (A → B → C …) before giving up. */
export const MAX_ALIAS_HOPS = 4

/**
 * Resolves raw alias edges to models the proxy actually SERVES: each retired
 * id follows its `replaced_by` chain (at most MAX_ALIAS_HOPS hops, cycles
 * detected) until it lands on an id of `catalog`. An id that is itself served
 * needs no alias and is skipped; a chain that never reaches a served model
 * (successor disabled too, restricted by AI_ALLOWED_MODELS, a cycle, too long)
 * yields no alias — that id then gets the usual 400 model_not_allowed.
 */
export function resolveModelAliases(edges: ModelAliases, catalog: ModelCatalog): Record<string, string> {
  const served = new Set(catalog.map((m) => m.id))
  const out: Record<string, string> = {}
  for (const from of Object.keys(edges)) {
    if (served.has(from)) continue
    const visited = new Set<string>([from])
    let current = from
    for (let hop = 0; hop < MAX_ALIAS_HOPS; hop++) {
      const next = Object.prototype.hasOwnProperty.call(edges, current) ? edges[current] : undefined
      if (!next || visited.has(next)) break
      if (served.has(next)) {
        out[from] = next
        break
      }
      visited.add(next)
      current = next
    }
  }
  return out
}

/**
 * The model a chat request will really run: the requested id when the catalog
 * serves it, else its resolved alias (a retired id with a served successor),
 * else null (→ 400 model_not_allowed). The result is used for EVERYTHING
 * downstream: the upstream body, the reservation and the usage row.
 */
export function resolveRequestedModel(model: unknown, catalog: ModelCatalog, aliases: ModelAliases): CatalogModel | null {
  if (typeof model !== 'string') return null
  const direct = catalog.find((m) => m.id === model)
  if (direct) return direct
  const successor = Object.prototype.hasOwnProperty.call(aliases, model) ? aliases[model] : undefined
  return successor ? (catalog.find((m) => m.id === successor) ?? null) : null
}

/**
 * Parses the AI_ALLOWED_MODELS env value ("a/b,c/d" → list). Null when the env
 * is missing/empty/whitespace-only, i.e. "no override".
 */
export function parseAllowedModelsOverride(raw: string | undefined | null): string[] | null {
  const models = (raw ?? '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean)
  return models.length > 0 ? models : null
}

export interface ServedCatalog {
  /** What the proxy serves: allowlist, prices / efforts and GET /models. */
  catalog: ModelCatalog
  /** The override was set but matched no catalog model, so it was ignored. */
  overrideIgnored: boolean
}

/**
 * Applies the AI_ALLOWED_MODELS emergency override to the catalog. The override
 * can only RESTRICT: the served catalog is the catalog's models whose id is in
 * the override, in CATALOG order and with CATALOG metadata. Ids absent from the
 * catalog are ignored — an env var cannot add a model, because it would have no
 * price to estimate its reservation with nor vision flag. If the
 * override matches NO catalog model (typo, or ids that only exist in a table the
 * proxy could not read) it is ignored altogether (overrideIgnored — the caller
 * logs it): serving nothing would take the whole plan down. With the table in
 * place the normal way to retire a model is `enabled = false`; the env remains
 * as a lever that needs no database access.
 */
export function applyAllowedModelsOverride(catalog: ModelCatalog, raw: string | undefined | null): ServedCatalog {
  const override = parseAllowedModelsOverride(raw)
  if (!override) return { catalog, overrideIgnored: false }
  const wanted = new Set(override)
  const served = catalog.filter((m) => wanted.has(m.id))
  return served.length > 0 ? { catalog: served, overrideIgnored: false } : { catalog, overrideIgnored: true }
}

/** Ids of a catalog, in order — the allowlist of POST /chat/completions. */
export function catalogModelIds(catalog: ModelCatalog): string[] {
  return catalog.map((m) => m.id)
}

// ── Monthly quota = real cost in USD (migration 0013) ─────────────────────────
// The monthly quota is a budget of REAL upstream cost per user: every request
// is charged what OpenRouter billed for it (`usage.cost`, which already
// includes reasoning tokens and cache discounts), so a pricey model simply
// spends the budget faster — no per-model multiplier to keep in sync with
// prices. The budget never reaches the client in USD: GET /usage and the
// X-NoteFlow-Tokens-* headers report it in LEGACY_USAGE_UNITS (see
// legacyUsageUnits).

/** Default monthly budget per user, in USD of real upstream cost. */
export const DEFAULT_MONTHLY_BUDGET_USD = 2

/**
 * Parses the AI_MONTHLY_BUDGET_USD env value. Anything that is not a positive
 * finite number (decimals allowed: "2.5") falls back to
 * DEFAULT_MONTHLY_BUDGET_USD — an operator typo must not turn the quota off or
 * into NaN-land.
 */
export function parseMonthlyBudgetUsd(raw: string | undefined | null): number {
  if (raw === null || raw === undefined || raw.trim() === '') return DEFAULT_MONTHLY_BUDGET_USD
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MONTHLY_BUDGET_USD
}

/**
 * Scale of the usage numbers the proxy reports. Internal/QA builds of main
 * from before the DB catalog (b74fad0) show GET /usage as "X / 3M tokens", so
 * the proxy keeps that shape — {used, limit} numbers with limit = 3,000,000 —
 * but `used` is the SHARE of the USD budget spent, scaled to those units: the
 * percentage (and the progress bar) stays exact, and the proxy API never
 * reports USD. (Users CAN read their own usage_events rows, cost_usd /
 * quota_usd included, through the 0003 RLS policy — the USD are not secret,
 * the app just never shows them.)
 */
export const LEGACY_USAGE_UNITS = 3_000_000

/** {used, limit} in LEGACY_USAGE_UNITS for a USD spend against a USD budget. */
export function legacyUsageUnits(usedUsd: number, limitUsd: number): { used: number; limit: number } {
  const used = Number.isFinite(usedUsd) && usedUsd > 0 ? usedUsd : 0
  if (!(Number.isFinite(limitUsd) && limitUsd > 0)) return { used: 0, limit: LEGACY_USAGE_UNITS }
  return { used: Math.round((used / limitUsd) * LEGACY_USAGE_UNITS), limit: LEGACY_USAGE_UNITS }
}

/**
 * Catalog entry used to PRICE a request. Requests only get here for served
 * models (resolveRequestedModel), so the lookup always hits; the defensive
 * fallback for an unknown id is the priciest model of the catalog, never a
 * free ride.
 */
function pricingFor(model: string, catalog: ModelCatalog): Pick<CatalogModel, 'priceInUsd' | 'priceOutUsd'> {
  const found = catalog.find((m) => m.id === model)
  if (found) return found
  let priceInUsd = 0
  let priceOutUsd = 0
  for (const m of catalog) {
    priceInUsd = Math.max(priceInUsd, m.priceInUsd)
    priceOutUsd = Math.max(priceOutUsd, m.priceOutUsd)
  }
  return { priceInUsd, priceOutUsd }
}

/**
 * USD a settled request is charged against the quota: OpenRouter's reported
 * cost (`usage.cost` / generation total_cost) when present — it is the real
 * bill, reasoning and caching included — else the real token counts at the
 * catalog's list prices. Defensive: malformed token sides count as 0.
 */
export function computeCostUsd(usage: TokenUsage, model: string, catalog: ModelCatalog = FALLBACK_MODEL_CATALOG): number {
  if (usage.cost !== null && Number.isFinite(usage.cost) && usage.cost >= 0) return usage.cost
  const tokensIn = Number.isFinite(usage.tokensIn) && usage.tokensIn > 0 ? usage.tokensIn : 0
  const tokensOut = Number.isFinite(usage.tokensOut) && usage.tokensOut > 0 ? usage.tokensOut : 0
  const { priceInUsd, priceOutUsd } = pricingFor(model, catalog)
  return (tokensIn * priceInUsd + tokensOut * priceOutUsd) / 1_000_000
}

/** Positive integer from an env string, else the fallback (shared by the env parsers). */
function parsePositiveInt(raw: string | undefined | null, fallback: number): number {
  const n = Number(raw)
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) return fallback
  return n
}

// ── Bounded cost: clamps, reservation and concurrency ─────────────────────────
// The quota used to be checked (`used >= limit`) and metered only AFTER the
// stream ended, so (a) hundreds of parallel requests with a huge max_tokens all
// passed the check before any of them was metered, and (b) a request that
// outlived the Edge wall clock was killed before its final `usage` chunk and
// was never metered at all. Now every request first RESERVES an estimate of its
// cost (RPC reserve_ai_cost, migration 0013 — the USD successor of 0009's
// reserve_ai_usage, same per-user advisory lock, so parallel requests serialize
// on the check), the reservation is settled to the real cost when it arrives,
// and a reservation that never settles keeps its estimate charged. Everything
// below bounds that estimate.

/**
 * Hard cap on output tokens per request. Forced on EVERY upstream request
 * (buildUpstreamBody): without an explicit max_tokens OpenRouter lets the model
 * run to its own maximum (hundreds of thousands of tokens on the curated
 * models), which would make both the bill and the reservation unbounded. The
 * client sends 4096 by default (6144 for the profile generator), well inside.
 */
export const MAX_OUTPUT_TOKENS = 8192

/**
 * Clamps the client's max_tokens to an integer in [1, MAX_OUTPUT_TOKENS].
 * Missing / non-numeric / non-finite / < 1 values are INVALID and become the
 * cap itself — never "unset", which would hand the limit back to OpenRouter.
 */
export function clampMaxTokens(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return MAX_OUTPUT_TOKENS
  const n = Math.floor(raw)
  if (n < 1) return MAX_OUTPUT_TOKENS
  return Math.min(n, MAX_OUTPUT_TOKENS)
}

/**
 * Max request body the proxy accepts (bytes, enforced while streaming the body
 * in — Content-Length can lie or be absent). 8 MiB, deliberately above the
 * ~4 MB first floated: images travel as base64 data URLs (+33%), the desktop
 * client accepts image attachments up to 10 MB each and RE-SENDS the images of
 * the whole conversation on every turn, so 4 MB would already reject a single
 * typical phone photo (3-5 MB JPEG → 4-7 MB of base64). The cap protects the
 * isolate's memory and bounds abuse; it is NOT the cost control (the
 * reservation is — and images are reserved at a flat rate, see
 * IMAGE_PART_TOKENS, so a big body does not inflate the reservation).
 */
export const MAX_BODY_BYTES = 8 * 1024 * 1024

/**
 * Flat input-token estimate per `image_url` part. Providers bill images by
 * resolution, not by payload size, and downscale big ones: ~1,600 tokens is
 * Anthropic's ceiling (images are resized to ≤1.15 MP ≈ 1,568 tokens) and
 * above OpenAI's high-detail cost for a 1024×1024 image (765). Counting the
 * base64 length instead would reserve ~500k tokens for a 2 MB screenshot and,
 * if usage never arrived, overcharge the user by that much.
 */
export const IMAGE_PART_TOKENS = 1_600

/** Default cap on simultaneous in-flight (pending) requests per user. */
export const DEFAULT_MAX_INFLIGHT = 3

/**
 * Parses the optional AI_MAX_INFLIGHT env: anything that is not a positive
 * integer falls back to DEFAULT_MAX_INFLIGHT.
 */
export function parseMaxInflight(raw: string | undefined | null): number {
  return parsePositiveInt(raw, DEFAULT_MAX_INFLIGHT)
}

/**
 * Minutes after which a still-pending reservation stops counting as
 * "in flight" for the concurrency cap (its estimate stays charged against the
 * quota forever — "the reservation stands"). Must be longer than the Edge wall
 * clock (150 s free / 400 s paid plans) so a live request is never treated as
 * stale; short enough that a few killed isolates do not lock the user out for
 * long. Passed to reserve_ai_cost as p_stale_minutes.
 */
export const RESERVATION_STALE_MINUTES = 10

/**
 * Estimated INPUT tokens of a request (pass the body produced by
 * buildUpstreamBody): UTF-8 bytes of the serialized body / 4 (the usual
 * ~4 bytes/token rule of thumb; tool schemas and the system prompt are part
 * of the body and are billed as input too), except that every `image_url`
 * part of messages[].content counts IMAGE_PART_TOKENS instead of its base64
 * length.
 */
export function estimateInputTokens(upstreamBody: Record<string, unknown>): number {
  let images = 0
  const messages = Array.isArray(upstreamBody.messages)
    ? upstreamBody.messages.map((msg: unknown) => {
        if (msg === null || typeof msg !== 'object') return msg
        const content = (msg as Record<string, unknown>).content
        if (!Array.isArray(content)) return msg
        return {
          ...(msg as Record<string, unknown>),
          content: content.map((part: unknown) => {
            if (part !== null && typeof part === 'object' && (part as Record<string, unknown>).type === 'image_url') {
              images++
              return { type: 'image_url' }
            }
            return part
          }),
        }
      })
    : upstreamBody.messages
  const bytes = new TextEncoder().encode(JSON.stringify({ ...upstreamBody, messages })).length
  return Math.ceil(bytes / 4) + images * IMAGE_PART_TOKENS
}

/**
 * USD to RESERVE before forwarding a request (pass the body produced by
 * buildUpstreamBody, so max_tokens is already clamped):
 *   (estimateInputTokens × price_in + clamped max_tokens × price_out) / 1e6
 * with the list prices of `model` in `catalog` (the one being served — the
 * backup catalog when omitted). The output side is the worst case the request
 * can bill (reasoning tokens count as output and are bounded by max_tokens
 * too). Deliberately an upper-ish bound: it is what the user is charged if
 * the real cost never arrives. It can still fall SHORT of the real bill when
 * a provider surcharges above the list price (DeepSeek's weekday peak hours,
 * long-context tiers) or bytes/4 underestimates the input — the settlement
 * then charges the real cost.
 */
export function estimateReservationUsd(
  upstreamBody: Record<string, unknown>,
  model: string,
  catalog: ModelCatalog = FALLBACK_MODEL_CATALOG
): number {
  const { priceInUsd, priceOutUsd } = pricingFor(model, catalog)
  const input = estimateInputTokens(upstreamBody)
  const output = clampMaxTokens(upstreamBody.max_tokens)
  return (input * priceInUsd + output * priceOutUsd) / 1_000_000
}

/** True when a Content-Length header already announces a body above the cap. */
export function isDeclaredBodyTooLarge(contentLength: string | null | undefined, maxBytes: number): boolean {
  if (contentLength === null || contentLength === undefined || contentLength.trim() === '') return false
  const n = Number(contentLength)
  return Number.isFinite(n) && n > maxBytes
}

export type CappedBodyResult = { ok: true; text: string } | { ok: false; reason: 'too_large' }

/**
 * Reads a request body stream with a running byte counter and gives up (and
 * cancels the stream) as soon as it exceeds maxBytes — the guard that does not
 * trust Content-Length. A null body reads as ''. Read errors propagate (the
 * caller answers 400).
 */
export async function readBodyWithLimit(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number
): Promise<CappedBodyResult> {
  if (!body) return { ok: true, text: '' }
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      return { ok: false, reason: 'too_large' }
    }
    chunks.push(value)
  }
  const all = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    all.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, text: new TextDecoder().decode(all) }
}

export type ReserveResult =
  | { ok: true; used: number; id: number }
  | { ok: false; reason: 'quota' | 'concurrency'; used: number }

/**
 * Validates the jsonb returned by the reserve_ai_cost RPC
 * ({ok, reason, used, id}; `used` = USD spent this month, pending reservations
 * included — same shape as 0009's reserve_ai_usage). Null when malformed — the
 * caller treats that as an RPC failure (500), never as a granted reservation.
 */
export function parseReserveResult(payload: unknown): ReserveResult | null {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null
  const p = payload as Record<string, unknown>
  const used = typeof p.used === 'number' && Number.isFinite(p.used) && p.used >= 0 ? p.used : 0
  if (p.ok === true) {
    return typeof p.id === 'number' && Number.isInteger(p.id) ? { ok: true, used, id: p.id } : null
  }
  if (p.ok === false && (p.reason === 'quota' || p.reason === 'concurrency')) {
    return { ok: false, reason: p.reason, used }
  }
  return null
}

export function isModelAllowed(model: unknown, allowed: string[]): boolean {
  return typeof model === 'string' && allowed.includes(model)
}

/**
 * True when the user's subscription rows grant the managed AI plan: some row
 * with product 'ai' or 'bundle' and status 'active'. Same rule as
 * computeEntitlements in electron/entitlements.ts — keep both in sync.
 * Defensive: malformed rows never throw, they just grant nothing.
 */
export function hasAiEntitlement(rows: unknown): boolean {
  if (!Array.isArray(rows)) return false
  return rows.some(
    (row) =>
      row !== null &&
      typeof row === 'object' &&
      (row as Record<string, unknown>).status === 'active' &&
      ((row as Record<string, unknown>).product === 'ai' ||
        (row as Record<string, unknown>).product === 'bundle')
  )
}

export interface QuotaState {
  exceeded: boolean
  /** Budget still available this month (never negative). */
  remaining: number
}

/**
 * used = budget already consumed this month (USD, from get_month_cost; pending
 * reservations included); estimate = what the new request would reserve
 * (estimateReservationUsd; 0 = "is anything left at all?"). Same rule that
 * reserve_ai_cost (migration 0013) applies server-side, with NO tolerance:
 * exceeded when `used >= limit` OR `used + estimate > limit` — a request is
 * only admitted when its whole estimate fits in what is left, so the budget
 * can only be overshot by an estimate that falls short of the real bill.
 */
export function computeQuota(used: number, limit: number, estimate = 0): QuotaState {
  const safeUsed = Number.isFinite(used) && used > 0 ? used : 0
  const safeEstimate = Number.isFinite(estimate) && estimate > 0 ? estimate : 0
  return {
    exceeded: safeUsed >= limit || safeUsed + safeEstimate > limit,
    remaining: Math.max(0, limit - safeUsed),
  }
}

/** OpenAI-compatible error body, so any OpenAI client surfaces it nicely. */
export function openAiErrorBody(
  message: string,
  type: string,
  code: string
): { error: { message: string; type: string; code: string } } {
  return { error: { message, type, code } }
}

/** One entry of GET /models: the OpenAI model object plus NoteFlow's metadata. */
export interface ModelsListEntry {
  id: string
  object: 'model'
  /** Native vision support — the client gates image attachments on it. */
  images: boolean
  /** Highlighted in the client's picker. */
  recommended: boolean
  /**
   * How many times faster than the reference model (the recommended one) a
   * typical message spends the monthly allowance — an integer ≥ 1 (see
   * costIndexFor). The client shows "(≈N× quota)" from 2 up. Prices never
   * leave the server.
   */
  cost_index: number
}

/**
 * Cost of a "typical" agentic message at list prices, per 1M tokens: the
 * chat re-sends the whole conversation + tool schemas every step and writes a
 * comparatively short answer, so the mix is ~90% input / 10% output.
 */
function typicalMessageCost(m: Pick<CatalogModel, 'priceInUsd' | 'priceOutUsd'>): number {
  return 0.9 * m.priceInUsd + 0.1 * m.priceOutUsd
}

/**
 * cost_index of every model of `catalog`, by id: its typical message cost
 * relative to the REFERENCE model — the first `recommended` one, else the
 * first of the catalog — rounded to an integer, minimum 1 (so models cheaper
 * than the reference read as 1, not 0). With a free reference (cost 0) every
 * index is 1: there is nothing to compare against.
 */
export function costIndexes(catalog: ModelCatalog): Record<string, number> {
  const out: Record<string, number> = {}
  const reference = catalog.find((m) => m.recommended) ?? catalog[0]
  const refCost = reference ? typicalMessageCost(reference) : 0
  for (const m of catalog) {
    out[m.id] = refCost > 0 ? Math.max(1, Math.round(typicalMessageCost(m) / refCost)) : 1
  }
  return out
}

/**
 * GET /models response: OpenAI list format (any OpenAI client still reads the
 * ids), with each entry carrying the catalog metadata the client needs
 * (vision, recommended, relative cost — never the USD prices). The desktop
 * client validates this body and caches it as the managed plan's catalog
 * (electron/ai/llm/managedCatalog.ts sanitizeManagedCatalog) — keep the field
 * names in sync with it.
 */
export function modelsListBody(catalog: ModelCatalog): { object: 'list'; data: ModelsListEntry[] } {
  const indexes = costIndexes(catalog)
  return {
    object: 'list',
    data: catalog.map((m) => ({
      id: m.id,
      object: 'model' as const,
      images: m.images,
      recommended: m.recommended,
      cost_index: indexes[m.id],
    })),
  }
}

/**
 * The ONLY top-level fields forwarded to OpenRouter (an allowlist — it used to
 * be a denylist of known-dangerous fields, which silently let every new
 * OpenRouter extension through). The real client (electron/ai/llm/
 * openaiCompatible.ts streamTurn) sends model, messages, stream, max_tokens,
 * tools and tool_choice; the rest are harmless standard OpenAI sampling/format
 * knobs. Everything else is dropped, in particular:
 *   - models + route: alternate-model fallback routing — a permitted `model`
 *     plus `models: [<expensive ids>]` can force execution of models OUTSIDE
 *     the allowlist (whose prices the reservation knows nothing about).
 *   - provider / preset: provider routing preferences and saved presets.
 *   - plugins / web_search_options: extra-cost features (web search) billed on
 *     top of tokens to the operator's key.
 *   - reasoning: the client's reasoning effort/budget is dropped — the proxy
 *     injects the catalog's own `reasoning_effort` instead (server-controlled).
 *   - n: several completions per request (n× the cost of one).
 *   - transforms, stream_options: OpenRouter/OpenAI knobs the proxy owns
 *     (usage accounting is forced below).
 * max_tokens is listed but never copied verbatim: it is always clamped.
 */
export const UPSTREAM_ALLOWED_FIELDS: readonly string[] = [
  'model',
  'messages',
  'stream',
  'max_tokens',
  'tools',
  'tool_choice',
  'temperature',
  'top_p',
  'stop',
  'seed',
  'response_format',
  'parallel_tool_calls',
]

/**
 * Prepares the body forwarded to OpenRouter: ONLY the allowlisted fields above
 * (cost control), max_tokens ALWAYS set to clampMaxTokens(client value), plus
 * `usage: { include: true }` — an OpenRouter extension that appends the token
 * `usage` block (with the request's `cost`) to the last SSE chunk (and to
 * non-stream responses), so the proxy can meter without re-tokenizing
 * anything. With `model` (the catalog entry resolveRequestedModel picked) the
 * body's `model` becomes that id — a retired alias is rewritten to its
 * successor — and, when the entry has a reasoningEffort, `reasoning: { effort }`
 * is injected (the only way reasoning reaches the upstream). The client object
 * is never mutated. `messages` travel verbatim, so the `reasoning_details` the
 * client re-sends on assistant tool-call turns reach OpenRouter intact.
 */
export function buildUpstreamBody(
  clientBody: Record<string, unknown>,
  model?: Pick<CatalogModel, 'id' | 'reasoningEffort'>
): Record<string, unknown> {
  const body: Record<string, unknown> = {}
  for (const field of UPSTREAM_ALLOWED_FIELDS) {
    if (field === 'max_tokens') body.max_tokens = clampMaxTokens(clientBody.max_tokens)
    else if (Object.prototype.hasOwnProperty.call(clientBody, field)) body[field] = clientBody[field]
  }
  if (model) {
    body.model = model.id
    if (model.reasoningEffort) body.reasoning = { effort: model.reasoningEffort }
  }
  body.usage = { include: true }
  return body
}

export interface TokenUsage {
  tokensIn: number
  tokensOut: number
  /**
   * What OpenRouter billed for the request (usage.cost / generation
   * total_cost, in credits ≈ USD) — stored in usage_events.cost_usd and, via
   * computeCostUsd, charged against the monthly quota (quota_usd). Null when
   * the upstream did not report it.
   */
  cost: number | null
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function nonNegativeOrNull(value: unknown): number | null {
  const n = finiteNumber(value)
  return n !== null && n >= 0 ? n : null
}

/**
 * Extracts the usage block from a parsed OpenAI-compatible response/chunk
 * ({ usage: { prompt_tokens, completion_tokens, cost? } }). Returns null when
 * absent or malformed (no usable token count).
 */
export function extractUsageFromJson(payload: unknown): TokenUsage | null {
  if (payload === null || typeof payload !== 'object') return null
  const usage = (payload as Record<string, unknown>).usage
  if (usage === null || typeof usage !== 'object') return null
  const u = usage as Record<string, unknown>
  const tokensIn = finiteNumber(u.prompt_tokens)
  const tokensOut = finiteNumber(u.completion_tokens)
  if (tokensIn === null && tokensOut === null) return null
  return { tokensIn: tokensIn ?? 0, tokensOut: tokensOut ?? 0, cost: nonNegativeOrNull(u.cost) }
}

/** Top-level `id` of a response/chunk — OpenRouter's generation id ("gen-…"). */
export function extractGenerationId(payload: unknown): string | null {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null
  const id = (payload as Record<string, unknown>).id
  return typeof id === 'string' && id.trim() !== '' ? id : null
}

/**
 * Parses OpenRouter's `GET /api/v1/generation?id=<id>` response
 * ({ data: { native_tokens_prompt, native_tokens_completion, tokens_prompt,
 * tokens_completion, total_cost, … } }) into a TokenUsage. Native counts (the
 * provider's own tokenizer — what OpenRouter's inline usage reports too) win
 * over the normalized ones. Null when there is no usable token count.
 */
export function parseGenerationStats(payload: unknown): TokenUsage | null {
  if (payload === null || typeof payload !== 'object') return null
  const data = (payload as Record<string, unknown>).data
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return null
  const d = data as Record<string, unknown>
  const tokensIn = finiteNumber(d.native_tokens_prompt) ?? finiteNumber(d.tokens_prompt)
  const tokensOut = finiteNumber(d.native_tokens_completion) ?? finiteNumber(d.tokens_completion)
  if (tokensIn === null && tokensOut === null) return null
  return { tokensIn: tokensIn ?? 0, tokensOut: tokensOut ?? 0, cost: nonNegativeOrNull(d.total_cost) }
}

export interface SseScanResult {
  /** The LAST usage block seen (OpenRouter puts it in the final chunk). */
  usage: TokenUsage | null
  /** Generation id (top-level `id` of the chunks) — for the /generation fallback. */
  generationId: string | null
}

export interface SseUsageScanner {
  /** Feed decoded stream text (any chunking — lines may split across pushes). */
  push(text: string): void
  /** Flush the tail and return what was found. */
  end(): SseScanResult
}

/** Data lines JSON.parse'd just to find the generation id before giving up. */
const GENERATION_ID_PARSE_ATTEMPTS = 3

/**
 * Incremental scanner for the teed SSE stream. Cheap on purpose (it sees every
 * token of every answer): it only JSON.parse's
 *   - `data:` lines whose raw text contains `"usage"` (the usage chunk; a
 *     literal "usage" inside generated text is JSON-escaped as \"usage\" and
 *     does not match), and
 *   - the first few data lines until the generation id (top-level `id`, same
 *     on every chunk) is known.
 * O(line) memory — the proxy never buffers the whole response. Keepalives /
 * comments / partial frames / [DONE] are ignored.
 */
export function createSseUsageScanner(): SseUsageScanner {
  let buf = ''
  let usage: TokenUsage | null = null
  let generationId: string | null = null
  let idAttempts = 0

  const scanLine = (line: string): void => {
    if (!line.startsWith('data:')) return
    const data = line.slice(5).trim()
    if (!data || data === '[DONE]') return
    const hasUsage = data.includes('"usage"')
    const wantId = generationId === null && idAttempts < GENERATION_ID_PARSE_ATTEMPTS
    if (!hasUsage && !wantId) return
    if (wantId) idAttempts++
    let parsed: unknown
    try {
      parsed = JSON.parse(data)
    } catch {
      return // comment/keepalive/partial frame — ignore
    }
    if (generationId === null) generationId = extractGenerationId(parsed)
    if (hasUsage) {
      const found = extractUsageFromJson(parsed)
      if (found) usage = found
    }
  }

  return {
    push(text: string): void {
      buf += text
      let nl: number
      while ((nl = buf.indexOf('\n')) >= 0) {
        scanLine(buf.slice(0, nl).trim())
        buf = buf.slice(nl + 1)
      }
    },
    end(): SseScanResult {
      const tail = buf.trim()
      buf = ''
      if (tail) scanLine(tail)
      return { usage, generationId }
    },
  }
}

// ── Upstream error mapping ────────────────────────────────────────────────────

const GENERIC_UPSTREAM_MESSAGE = "NoteFlow AI's model provider returned an error. Try again later."

/** Context-window overflow, as phrased by the various providers behind OpenRouter. */
const CONTEXT_LENGTH_RE =
  /context_length|context length|context window|maximum context|prompt is too long|too many tokens|reduce the length/

/** Size/resolution wording that, next to "image", means "your image is too big". */
const IMAGE_SIZE_RE =
  /too large|too big|exceed|max(imum)? (file )?size|size limit|\d+(\.\d+)? ?mb\b|bytes|dimension|resolution|pixels/

/**
 * "This model does not take images at all". Deliberately NOT a bare `image`
 * match: a vision model complaining about one image (size, format…) must not
 * be reported as "this model does not accept image input".
 */
const IMAGE_UNSUPPORTED_RE =
  /image_url|unknown variant|vision|multimodal|image (input|content|modality)|support[a-z]* (for )?images?\b|images? (are|is) not (supported|allowed)/

export interface MappedUpstreamError {
  status: number
  body: { error: { message: string; type: string; code: string } }
  /** Upstream 402: the OPERATOR's OpenRouter account is out of credit — log loudly. */
  outOfCredit: boolean
}

function badRequest(message: string, code: string): MappedUpstreamError {
  return { status: 400, body: openAiErrorBody(message, 'invalid_request_error', code), outOfCredit: false }
}

/**
 * Maps a non-OK OpenRouter response to what the proxy returns. Upstream bodies
 * are NEVER relayed verbatim (they can carry provider names, account/credit
 * details or internal ids); the caller logs the raw detail server-side and the
 * client only sees one of these OpenAI-shaped errors (4xx only — checked in
 * this order):
 *   - context-length errors → 400 `context_length_exceeded` (first: such a
 *     message may also mention images/tokens/limits);
 *   - "image" + size wording (e.g. "image exceeds 5 MB maximum") → 400
 *     `image_too_large`;
 *   - the model does not take images (image_url / "unknown variant" —
 *     DeepSeek's serde error for an image part — / vision / multimodal / "does
 *     not support image input"…) → 400 `image_input_unsupported`.
 *   Both image messages keep the literal `image_url` and the status 400 on
 *   purpose: electron/main.ts friendlyChatError matches on them (when the user
 *   sent images) to show its localized "this model can't read images" hint.
 *   - anything else (5xx, 429, other 4xx) → 502 `upstream_error`, generic.
 * 402 (operator out of OpenRouter credit) is the generic 502 too — it is not
 * the user's fault and they cannot fix it — but flagged so the caller logs a
 * distinct, greppable line.
 */
export function mapUpstreamError(status: number, bodyText: string): MappedUpstreamError {
  const generic: MappedUpstreamError = {
    status: 502,
    body: openAiErrorBody(GENERIC_UPSTREAM_MESSAGE, 'server_error', 'upstream_error'),
    outOfCredit: status === 402,
  }
  if (status === 402 || status < 400 || status >= 500) return generic
  const low = bodyText.toLowerCase()
  if (CONTEXT_LENGTH_RE.test(low)) {
    return badRequest(
      "The conversation is too long for this model's context window. Start a new chat or remove attachments.",
      'context_length_exceeded'
    )
  }
  if (low.includes('image') && IMAGE_SIZE_RE.test(low)) {
    return badRequest('An attached image is too large for this model (image_url).', 'image_too_large')
  }
  if (IMAGE_UNSUPPORTED_RE.test(low)) {
    return badRequest('This model does not accept image input (image_url).', 'image_input_unsupported')
  }
  return generic
}

// ── Inline autocomplete (POST /autocomplete, migration 0018) ──────────────────
// Ghost-text suggestions in the editor. The client only sends the text around
// the cursor ({ before, after }) and, optionally, what the note is about
// ({ title, section, sections } — names only, sanitized and capped here); the
// SERVER builds the whole upstream request
// (system prompt, model, max_tokens, temperature, streaming, usage accounting,
// reasoning off) — nothing of that can be chosen by the client. Metering is
// different from the chat on purpose: a suggestion costs ~$0.0001, so there is
// NO reservation row (no usage_events row at all — one row per suggestion would
// eat the database); the spend is added to one AGGREGATED row per user and day
// (public.ai_autocomplete_daily) and it counts inside the monthly budget.
// Autocomplete may spend at most a SHARE of that budget (a ceiling, not a
// reserve: the chat can still use 100 % of it).

/** Model used when AI_AUTOCOMPLETE_MODEL is not set. */
export const DEFAULT_AUTOCOMPLETE_MODEL = 'anthropic/claude-haiku-5.5'

/** Parses the AI_AUTOCOMPLETE_MODEL env value: a blank / missing value → the default. */
export function parseAutocompleteModel(raw: string | undefined | null): string {
  const model = (raw ?? '').trim()
  return model || DEFAULT_AUTOCOMPLETE_MODEL
}

/** Default share of the monthly budget autocomplete may spend. */
export const DEFAULT_AUTOCOMPLETE_SHARE = 0.3

/** A usable share: a finite number in (0, 1]. */
function isValidShare(share: number): boolean {
  return Number.isFinite(share) && share > 0 && share <= 1
}

/**
 * Parses the AI_AUTOCOMPLETE_SHARE env value: a number in (0, 1] ("0.3" = 30 %
 * of the monthly budget). Anything else (blank, non-numeric, ≤ 0, > 1) falls
 * back to DEFAULT_AUTOCOMPLETE_SHARE — a typo must neither turn the ceiling
 * off nor block autocomplete for everyone.
 */
export function parseAutocompleteShare(raw: string | undefined | null): number {
  if (raw === null || raw === undefined || raw.trim() === '') return DEFAULT_AUTOCOMPLETE_SHARE
  const n = Number(raw)
  return isValidShare(n) ? n : DEFAULT_AUTOCOMPLETE_SHARE
}

/**
 * Output cap of a suggestion. The prompt asks for the rest of the current sentence, so the
 * reply's own length decides what it costs; the cap only stops a runaway one. It is kept
 * above the client's word cap (AUTOCOMPLETE_MAX_WORDS = 40 in electron/ai/autocomplete.ts:
 * ~60 tokens of Spanish plus the marker), so a long sentence is not cut by the tokens first.
 * Reaching it costs 96 × $0.50 / 1M ≈ $0.00005 of output, next to ~$0.00011 of input.
 */
export const AUTOCOMPLETE_MAX_TOKENS = 96
export const AUTOCOMPLETE_TEMPERATURE = 0.2
/** Text kept BEFORE the cursor: its last N UTF-16 code units. */
export const AUTOCOMPLETE_MAX_BEFORE_CHARS = 2_000
/** Text kept AFTER the cursor: its first N UTF-16 code units. */
export const AUTOCOMPLETE_MAX_AFTER_CHARS = 300
/** Caps of the optional <about> block (UTF-16 code units, after sanitizing). */
export const AUTOCOMPLETE_MAX_TITLE_CHARS = 200
export const AUTOCOMPLETE_MAX_SECTION_CHARS = 120
/** Names of the OTHER sections of the note: at most this many… */
export const AUTOCOMPLETE_MAX_SECTIONS = 30
/** …of at most this many characters each. */
export const AUTOCOMPLETE_MAX_SECTION_NAME_CHARS = 80
/**
 * Max body of POST /autocomplete (bytes). The context is trimmed server-side
 * anyway, so this only bounds what the isolate reads: 32 KiB is still about
 * twice the trimmed context plus the capped <about> names (~5.1k characters in
 * all) for 3-byte scripts. A client
 * that sends the whole note gets 413 — it must trim before sending.
 */
export const AUTOCOMPLETE_MAX_BODY_BYTES = 32 * 1024

/** Marks the caret inside the user message. */
export const AUTOCOMPLETE_CURSOR_MARK = '<CURSOR/>'

/**
 * Marker protocol: the model never sends a reliable leading space, so the reply
 * must START with one character the CLIENT interprets and strips (cleanSuggestion
 * in electron/ai/autocomplete.ts): "+" = glued to the half-typed word, "_" = a
 * new word. The five examples are part of what makes the model comply.
 *
 * The user message (buildAutocompleteUserMessage) carries the note in <note>
 * and the line being written again in <line>: that repetition is what keeps the
 * model on the half-typed word and on the line's language in mixed-language notes.
 * When the client says what the note is about, an <about> block goes first
 * (title, section being written, names of the other sections): it is what lets
 * the model resolve references to the title or to another section.
 */
export const AUTOCOMPLETE_SYSTEM_PROMPT = [
  'You are an inline autocomplete engine inside a note-taking app.',
  'You get the note so far in <note> (the cursor is at <CURSOR/>) and, repeated in <line>, the line being written up to the cursor. Continue that line.',
  '<about>, when present, gives the title of the note, the section being written and the names of its other sections: use it to understand what the note is about and what is being referred to.',
  'Your reply MUST start with one marker character: "+" if <line> stops in the middle of a word and you are finishing that word (your text is glued to it with no space), or "_" if you start a new word. After "_" the first thing you write is always a whole new word, never the rest of the previous one.',
  'After the marker write ONLY the continuation: the rest of the current sentence or list item, and stop where it ends. Never start a new sentence after it.',
  'Write in the language of <line>, in its tone, whatever the language of the rest of the note.',
  'Answer immediately, without thinking it through.',
  'Never repeat text that is already written (not even the last word), never explain or comment on the text, never use quotes or markdown fences.',
  'Do not run into the text after the cursor.',
  'Examples (<line> → reply):',
  '"We should probably resched" → "+ule the meeting for next week"',
  '"We should probably" → "_reschedule the meeting for next week"',
  '"Hay que comprar toma" → "+tes y cebollas para la cena"',
  '"Hay que comprar" → "_tomates y cebollas para la cena"',
  '"No pude ir porque" → "_estaba enfermo ese día"',
].join('\n')

/**
 * The user message of a suggestion (pass the trimmed context):
 * `<note>\n${before}<CURSOR/>${after}\n</note>\n<line>${line}</line>`, where
 * `line` is `before` from its last line break to its end (the whole of `before`
 * when it has none, empty when `before` ends in a line break).
 *
 * With `about` (pass it sanitized) this goes first, only the lines that have a
 * value: `<about>\nTitle: …\nSection: …\nOther sections: a, b, c\n</about>\n`.
 * Without it (or with nothing in it) the message is exactly the one above.
 */
export function buildAutocompleteUserMessage(before: string, after: string, about?: AutocompleteAbout | null): string {
  const line = before.slice(before.lastIndexOf('\n') + 1)
  const message = `<note>\n${before}${AUTOCOMPLETE_CURSOR_MARK}${after}\n</note>\n<line>${line}</line>`
  const lines: string[] = []
  if (about?.title) lines.push(`Title: ${about.title}`)
  if (about?.section) lines.push(`Section: ${about.section}`)
  if (about && about.sections.length > 0) lines.push(`Other sections: ${about.sections.join(', ')}`)
  return lines.length > 0 ? `<about>\n${lines.join('\n')}\n</about>\n${message}` : message
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff

/** What the note is about, ALREADY SANITIZED (sanitizeAutocompleteAbout). '' / [] = not given. */
export interface AutocompleteAbout {
  title: string
  /** Name of the section being written. */
  section: string
  /** Names of the OTHER sections of the note. */
  sections: string[]
}

/**
 * One name of the <about> block: a single line (line breaks, tabs and any other
 * control or blank run → one space), without "<" / ">" (a name must not be
 * able to close or open the tags of the message), without Unicode format
 * characters (\p{Cf}: zero-width, bidi marks — invisible, and able to reorder
 * or disguise what follows) nor lone surrogates (a client that cut a pair in
 * half), trimmed and cut to `max` UTF-16 code units (never half a surrogate
 * pair). Not a string → ''.
 */
function sanitizeAboutName(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  // With the `u` flag a surrogate range only matches LONE halves: whole pairs are one code point.
  let text = value.replace(/[<>\p{Cf}\uD800-\uDFFF]/gu, '').replace(/[\s\p{Cc}]+/gu, ' ').trim()
  if (text.length > max) {
    text = text.slice(0, max)
    if (isHighSurrogate(text.charCodeAt(text.length - 1))) text = text.slice(0, -1)
    text = text.trimEnd()
  }
  return text
}

/**
 * Sanitizes the optional `title` / `section` / `sections` of the body. A value
 * of the wrong type is IGNORED (never a 400: the block is a hint, and an older
 * client sends none of it). `sections` keeps its first AUTOCOMPLETE_MAX_SECTIONS
 * usable names: non-strings, blanks, duplicates and the section being written
 * itself are dropped. Null when nothing is left.
 */
export function sanitizeAutocompleteAbout(title: unknown, section: unknown, sections: unknown): AutocompleteAbout | null {
  const about: AutocompleteAbout = {
    title: sanitizeAboutName(title, AUTOCOMPLETE_MAX_TITLE_CHARS),
    section: sanitizeAboutName(section, AUTOCOMPLETE_MAX_SECTION_CHARS),
    sections: [],
  }
  if (Array.isArray(sections)) {
    // The section being written may be longer than a name of the list: compare it cut alike.
    const current = sanitizeAboutName(section, AUTOCOMPLETE_MAX_SECTION_NAME_CHARS)
    const seen = new Set<string>(current ? [current] : [])
    for (const item of sections) {
      if (about.sections.length >= AUTOCOMPLETE_MAX_SECTIONS) break
      const name = sanitizeAboutName(item, AUTOCOMPLETE_MAX_SECTION_NAME_CHARS)
      if (!name || seen.has(name)) continue
      seen.add(name)
      about.sections.push(name)
    }
  }
  return about.title || about.section || about.sections.length > 0 ? about : null
}

/**
 * Server-side trim of the context: the LAST AUTOCOMPLETE_MAX_BEFORE_CHARS of
 * `before` and the FIRST AUTOCOMPLETE_MAX_AFTER_CHARS of `after` — what bounds
 * the input cost of a suggestion whatever the client sends. A cut never leaves
 * half a surrogate pair (the orphan half is dropped).
 */
export function trimAutocompleteContext(before: string, after: string): { before: string; after: string } {
  let b = before.length > AUTOCOMPLETE_MAX_BEFORE_CHARS ? before.slice(-AUTOCOMPLETE_MAX_BEFORE_CHARS) : before
  if (b !== before && isLowSurrogate(b.charCodeAt(0))) b = b.slice(1)
  let a = after.length > AUTOCOMPLETE_MAX_AFTER_CHARS ? after.slice(0, AUTOCOMPLETE_MAX_AFTER_CHARS) : after
  if (a !== after && isHighSurrogate(a.charCodeAt(a.length - 1))) a = a.slice(0, -1)
  return { before: b, after: a }
}

export type AutocompleteRequest =
  | { ok: true; before: string; after: string; about?: AutocompleteAbout }
  | { ok: false }

/**
 * Validates the raw body of POST /autocomplete — `{ "before": string,
 * "after"?: string, "title"?: string, "section"?: string, "sections"?:
 * string[] }` — and returns the context ALREADY TRIMMED. Not ok (→ 400
 * invalid_request) when the body is not a JSON object, `before` is not a
 * string or is blank (nothing to continue), or `after` is present and is not a
 * string (null counts as absent). `title` / `section` / `sections` (what the
 * note is about) are optional and never make the request invalid: they come
 * back sanitized in `about`, which is ABSENT when nothing usable was sent (an
 * older client). Every other field is ignored: the client chooses nothing
 * about the upstream request.
 */
export function parseAutocompleteRequest(rawBody: string): AutocompleteRequest {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody)
  } catch {
    return { ok: false }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false }
  const { before, after, title, section, sections } = parsed as Record<string, unknown>
  if (typeof before !== 'string' || before.trim() === '') return { ok: false }
  if (after !== undefined && after !== null && typeof after !== 'string') return { ok: false }
  const about = sanitizeAutocompleteAbout(title, section, sections)
  return {
    ok: true,
    ...trimAutocompleteContext(before, typeof after === 'string' ? after : ''),
    ...(about ? { about } : {}),
  }
}

/**
 * The WHOLE upstream request of a suggestion (pass the trimmed context and, if
 * any, the sanitized `about` of parseAutocompleteRequest). Fixed
 * by the server: system prompt, model, max_tokens, temperature, streaming,
 * `usage: { include: true }` (the final SSE chunk carries the tokens and their
 * cost) and reasoning turned OFF — `reasoning: { effort: 'none' }`, OpenRouter's
 * unified switch (the same field the proxy injects for the chat). Without it
 * the model sometimes "thinks", spends its tokens on reasoning and returns
 * an empty suggestion.
 */
export function buildAutocompleteBody(
  before: string,
  after: string,
  model: string,
  about?: AutocompleteAbout | null
): Record<string, unknown> {
  return {
    model,
    messages: [
      { role: 'system', content: AUTOCOMPLETE_SYSTEM_PROMPT },
      { role: 'user', content: buildAutocompleteUserMessage(before, after, about) },
    ],
    stream: true,
    max_tokens: AUTOCOMPLETE_MAX_TOKENS,
    temperature: AUTOCOMPLETE_TEMPERATURE,
    reasoning: { effort: 'none' },
    usage: { include: true },
  }
}

export type AutocompleteQuotaDecision = 'ok' | 'quota' | 'autocomplete_quota'

/**
 * May this user get a suggestion? (all amounts in USD of the current month)
 *   - 'quota'              the WHOLE monthly budget is spent (`used >= limit`;
 *                          `used` = chat + pending reservations + autocomplete)
 *                          → 429 monthly_quota_exceeded;
 *   - 'autocomplete_quota' autocomplete alone reached its ceiling
 *                          (`autocompleteUsed >= limit × share`) → 429
 *                          autocomplete_quota_exceeded;
 *   - 'ok'                 otherwise.
 * No estimate is added (unlike computeQuota): a suggestion costs ~$0.0001, so
 * the possible overshoot is the handful of requests in flight when the ceiling
 * is reached. Malformed amounts count as 0; a malformed share as the default.
 */
export function decideAutocompleteQuota(
  used: number,
  autocompleteUsed: number,
  limitUsd: number,
  share: number
): AutocompleteQuotaDecision {
  const safeUsed = Number.isFinite(used) && used > 0 ? used : 0
  const safeAuto = Number.isFinite(autocompleteUsed) && autocompleteUsed > 0 ? autocompleteUsed : 0
  const safeShare = isValidShare(share) ? share : DEFAULT_AUTOCOMPLETE_SHARE
  if (safeUsed >= limitUsd) return 'quota'
  if (safeAuto >= limitUsd * safeShare) return 'autocomplete_quota'
  return 'ok'
}

export interface AutocompleteBudget {
  /** USD spent this month in total (chat, pending reservations and autocomplete). */
  used: number
  /** USD spent this month by autocomplete alone (already inside `used`). */
  autocompleteUsed: number
}

/**
 * Validates the jsonb returned by the get_autocomplete_budget RPC
 * (`{ used, autocomplete_used }`, numbers — a numeric string is accepted).
 * Null when malformed: the caller treats it as an RPC failure, never as "no
 * spend".
 */
export function parseAutocompleteBudget(payload: unknown): AutocompleteBudget | null {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null
  const p = payload as Record<string, unknown>
  const used = nonNegativeNumber(p.used)
  const autocompleteUsed = nonNegativeNumber(p.autocomplete_used)
  return used === null || autocompleteUsed === null ? null : { used, autocompleteUsed }
}

/**
 * The `autocomplete` block of GET /usage, in the SAME legacy units as the
 * top-level {used, limit}: `limit` = the share of LEGACY_USAGE_UNITS (900,000
 * at 30 %), `used` = the autocomplete spend scaled exactly like the total
 * (spend / monthly budget × LEGACY_USAGE_UNITS) — so used / limit is the
 * fraction of the autocomplete ceiling spent, and `used` is directly
 * comparable with the top-level `used` (it is a part of it).
 */
export function autocompleteUsageUnits(
  autocompleteUsedUsd: number,
  limitUsd: number,
  share: number
): { used: number; limit: number } {
  return {
    used: legacyUsageUnits(autocompleteUsedUsd, limitUsd).used,
    limit: Math.round((isValidShare(share) ? share : DEFAULT_AUTOCOMPLETE_SHARE) * LEGACY_USAGE_UNITS),
  }
}

/** List price of a model, USD per 1M input / output tokens. */
export interface ModelPrice {
  priceInUsd: number
  priceOutUsd: number
}

/**
 * public.ai_models rows → list prices by id, from ANY row with both prices —
 * enabled or not: the autocomplete model does not have to be offered in the
 * chat catalog to be priced. Malformed rows are skipped; a repeated id keeps
 * its first occurrence.
 */
export function modelPricesFromRows(rows: unknown): Record<string, ModelPrice> {
  const prices: Record<string, ModelPrice> = {}
  if (!Array.isArray(rows)) return prices
  for (const row of rows) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) continue
    const r = row as Record<string, unknown>
    const id = typeof r.id === 'string' ? r.id.trim() : ''
    const priceInUsd = nonNegativeNumber(r.price_in_usd)
    const priceOutUsd = nonNegativeNumber(r.price_out_usd)
    // '__proto__' would hit the prototype setter of the plain object.
    if (!id || id === '__proto__' || priceInUsd === null || priceOutUsd === null) continue
    if (Object.prototype.hasOwnProperty.call(prices, id)) continue
    prices[id] = { priceInUsd, priceOutUsd }
  }
  return prices
}

/** Same map, from a catalog (the backup one, when the table cannot be read). */
export function modelPricesFromCatalog(catalog: ModelCatalog): Record<string, ModelPrice> {
  const prices: Record<string, ModelPrice> = {}
  for (const m of catalog) {
    if (m.id !== '__proto__' && !Object.prototype.hasOwnProperty.call(prices, m.id)) {
      prices[m.id] = { priceInUsd: m.priceInUsd, priceOutUsd: m.priceOutUsd }
    }
  }
  return prices
}

/**
 * Last-resort price of a suggestion, used only when BOTH fail: OpenRouter did
 * not report `usage.cost` and the autocomplete model has no priced row in
 * public.ai_models. It is the list price of DEFAULT_AUTOCOMPLETE_MODEL
 * (anthropic/claude-haiku-5.5: $0.10 in / $0.50 out per 1M tokens, 2026-10-24).
 * If AI_AUTOCOMPLETE_MODEL points at a pricier model, give it a row in
 * ai_models (it may stay `enabled = false`) so this is never what prices it.
 */
export const AUTOCOMPLETE_FALLBACK_PRICE: ModelPrice = { priceInUsd: 0.1, priceOutUsd: 0.5 }

/** List price of the autocomplete model: its ai_models row, else AUTOCOMPLETE_FALLBACK_PRICE. */
export function autocompletePricing(model: string, prices: Readonly<Record<string, ModelPrice>>): ModelPrice {
  return Object.prototype.hasOwnProperty.call(prices, model) ? prices[model] : AUTOCOMPLETE_FALLBACK_PRICE
}

export interface AutocompleteCharge {
  tokensIn: number
  tokensOut: number
  costUsd: number
}

/**
 * What a served suggestion adds to the user's daily row. With a usage block:
 * its tokens, and OpenRouter's `usage.cost` (else those tokens × the list
 * price). WITHOUT one (stream cut, usage chunk lost) the request most likely
 * billed anyway, so it is ESTIMATED: input ≈ bytes of the upstream body / 4,
 * output = the whole AUTOCOMPLETE_MAX_TOKENS, at the list price. Token counts
 * are non-negative integers.
 */
export function autocompleteCharge(
  usage: TokenUsage | null,
  upstreamBody: Record<string, unknown>,
  price: ModelPrice
): AutocompleteCharge {
  const whole = (n: number) => (Number.isFinite(n) && n > 0 ? Math.round(n) : 0)
  const tokensIn = usage ? whole(usage.tokensIn) : estimateInputTokens(upstreamBody)
  const tokensOut = usage ? whole(usage.tokensOut) : AUTOCOMPLETE_MAX_TOKENS
  const reported = usage && usage.cost !== null && Number.isFinite(usage.cost) && usage.cost >= 0 ? usage.cost : null
  return {
    tokensIn,
    tokensOut,
    costUsd: reported ?? (tokensIn * price.priceInUsd + tokensOut * price.priceOutUsd) / 1_000_000,
  }
}
