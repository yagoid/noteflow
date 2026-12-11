// The managed NoteFlow AI catalog lives in the Supabase table public.ai_models and
// reaches the client through the proxy's GET /models (cached by the app). Three
// BACKUP copies of it remain, for when that chain is not available:
//   - seed:   the catalog INSERT + retirement UPDATE of the catalog migrations
//             (CATALOG_MIGRATIONS, applied in order: what the database holds after them);
//   - proxy:  FALLBACK_MODEL_CATALOG + FALLBACK_MODEL_ALIASES (ai-proxy/logic.ts) —
//             table unreadable/empty;
//   - client: NOTEFLOW_AI_MODELS + NOTEFLOW_AI_MODEL_META (electron/ai/llm/presets.ts)
//             — no catalog downloaded yet.
// They can't import each other (Deno / Electron / SQL), so this file pins them
// together: if the backups disagree, a fallback would advertise a cost or a vision
// flag the server does not apply. A new data-only catalog migration goes into
// CATALOG_MIGRATIONS and the two code backups follow it.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { NOTEFLOW_AI_MODELS, NOTEFLOW_AI_MODEL_META } from '../../electron/ai/llm/presets'
import {
  FALLBACK_MODEL_CATALOG,
  FALLBACK_MODEL_ALIASES,
  modelsListBody,
  resolveModelAliases,
} from '../../supabase/functions/ai-proxy/logic'

const CATALOG_MIGRATIONS = ['0013_ai_cost_quota.sql', '0019_ai_models_gpt6.sql'].map((f) =>
  readFileSync(join(__dirname, '../../supabase/migrations', f), 'utf-8')
)

interface SeedRow {
  id: string
  quotaMultiplier: number
  images: boolean
  enabled: boolean
  sortOrder: number
  priceInUsd: number
  priceOutUsd: number
  reasoningEffort: string | null
  recommended: boolean
}

/** Parses the catalog INSERT of one migration (empty when it has none). */
function insertedRows(sql: string): SeedRow[] {
  const start = sql.indexOf('insert into public.ai_models')
  if (start < 0) return []
  const insert = sql.slice(start, sql.indexOf('on conflict', start))
  return [
    ...insert.matchAll(
      /\(\s*'([^']+)'\s*,\s*([\d.]+)\s*,\s*(true|false)\s*,\s*(true|false)\s*,\s*(-?\d+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*(null|'[a-z]+')\s*,\s*(true|false)\s*\)/g
    ),
  ].map((m) => ({
    id: m[1],
    quotaMultiplier: Number(m[2]),
    images: m[3] === 'true',
    enabled: m[4] === 'true',
    sortOrder: Number(m[5]),
    priceInUsd: Number(m[6]),
    priceOutUsd: Number(m[7]),
    reasoningEffort: m[8] === 'null' ? null : m[8].slice(1, -1),
    recommended: m[9] === 'true',
  }))
}

/** Parses the retirement UPDATE of one migration into retired id → successor. */
function retiredEdges(sql: string): Record<string, string> {
  const start = sql.indexOf('update public.ai_models')
  if (start < 0) return {}
  const update = sql.slice(start, sql.indexOf(') as v(id, successor)', start))
  return Object.fromEntries([...update.matchAll(/\(\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g)].map((m) => [m[1], m[2]]))
}

/** The table after every catalog migration: upserts, then retirements (enabled = false + replaced_by). */
function seedTable() {
  const rows = new Map<string, SeedRow>()
  const edges: Record<string, string> = {}
  for (const sql of CATALOG_MIGRATIONS) {
    for (const row of insertedRows(sql)) rows.set(row.id, row)
    for (const [id, successor] of Object.entries(retiredEdges(sql))) {
      const row = rows.get(id)
      if (row) row.enabled = false
      edges[id] = successor
    }
  }
  return { rows: [...rows.values()], edges }
}

/** Enabled rows of the seeded table, in sort_order (what the proxy serves). */
function seedCatalog() {
  return seedTable()
    .rows.filter((r) => r.enabled)
    .sort((a, b) => a.sortOrder - b.sortOrder)
}

describe('managed AI catalog — backup copies (client ↔ proxy ↔ seed)', () => {
  it('client list and proxy backup are identical, order included', () => {
    // Order matters: suggestedModels[0] is the de-facto default model of the preset.
    expect(NOTEFLOW_AI_MODELS).toEqual(FALLBACK_MODEL_CATALOG.map((m) => m.id))
  })

  it('has no duplicate ids', () => {
    expect(new Set(NOTEFLOW_AI_MODELS).size).toBe(NOTEFLOW_AI_MODELS.length)
  })

  it('the client meta describes exactly the catalog — no missing, no leftovers', () => {
    expect(Object.keys(NOTEFLOW_AI_MODEL_META).sort()).toEqual([...NOTEFLOW_AI_MODELS].sort())
  })

  it('the client meta is what the proxy serves for its backup catalog (cost_index, vision, recommended)', () => {
    // What the picker advertises is what GET /models would say for the same catalog.
    for (const entry of modelsListBody(FALLBACK_MODEL_CATALOG).data) {
      expect(NOTEFLOW_AI_MODEL_META[entry.id]).toEqual({
        costIndex: entry.cost_index,
        images: entry.images,
        recommended: entry.recommended,
      })
    }
  })

  it('the migrated table serves the same catalog: ids, order, prices, effort, vision, recommended', () => {
    const seed = seedCatalog()
    expect(seed.length).toBe(FALLBACK_MODEL_CATALOG.length)
    // quota_multiplier is obsolete for the new proxy but an OLD function (rollback)
    // still weights with it: it is seeded with a realistic value — the cost_index the
    // new proxy computes (0013 rounded gpt-5.6-sol up to 30).
    expect(Object.fromEntries(seed.map((r) => [r.id, r.quotaMultiplier]))).toEqual({
      'deepseek/deepseek-v4.1-flash-1017': 1,
      'openai/gpt-6-luna': 1,
      'anthropic/claude-haiku-5.5': 1,
      'xiaomi/mimo-v2.6-pro': 2,
      'openai/gpt-6.2-sol': 14,
    })
    const indexes = Object.fromEntries(modelsListBody(FALLBACK_MODEL_CATALOG).data.map((e) => [e.id, e.cost_index]))
    for (const r of seed) expect(r.quotaMultiplier).toBeGreaterThanOrEqual(indexes[r.id])
    expect(new Set(seed.map((r) => r.sortOrder)).size).toBe(seed.length) // no ties to break by id
    expect(
      seed.map(({ id, images, priceInUsd, priceOutUsd, reasoningEffort, recommended }) => ({
        id,
        images,
        priceInUsd,
        priceOutUsd,
        reasoningEffort,
        recommended,
      }))
    ).toEqual([...FALLBACK_MODEL_CATALOG])
  })

  it('the migrations retire the same models to the same (resolved) successors as the proxy backup aliases', () => {
    // The table keeps the raw chain (grok → gpt-5.6-sol → gpt-6.2-sol); the backup
    // stores it already resolved to a served model.
    expect(resolveModelAliases(seedTable().edges, FALLBACK_MODEL_CATALOG)).toEqual({ ...FALLBACK_MODEL_ALIASES })
    // Every successor is a model the backup catalog serves (no dangling alias).
    expect(resolveModelAliases(FALLBACK_MODEL_ALIASES, FALLBACK_MODEL_CATALOG)).toEqual({ ...FALLBACK_MODEL_ALIASES })
    // …and no retired id is still in the catalog.
    for (const retired of Object.keys(FALLBACK_MODEL_ALIASES)) expect(NOTEFLOW_AI_MODELS).not.toContain(retired)
  })

  it('every cost index is a positive integer and the first model is the recommended one', () => {
    for (const meta of Object.values(NOTEFLOW_AI_MODEL_META)) {
      expect(Number.isInteger(meta.costIndex)).toBe(true)
      expect(meta.costIndex).toBeGreaterThanOrEqual(1)
    }
    expect(NOTEFLOW_AI_MODEL_META[NOTEFLOW_AI_MODELS[0]].recommended).toBe(true)
  })
})
