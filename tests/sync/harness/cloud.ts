// Simulated NoteFlow Cloud (Supabase: PostgREST over the `files` table).
//
// What it keeps of the real service (supabase/migrations 0004, 0008, 0014):
//   - one row per file, keyed by `path_key`; path, content and key encrypted
//     by the client (the server never sees a plaintext);
//   - `seq`: one monotonic counter per user, bumped by EVERY write of a row
//     (insert, update, tombstone). Writes of a user are serialized by an
//     advisory lock, so seq order = commit order: a pull by `seq > cursor`
//     cannot miss a row;
//   - `cloud_upsert_file_v2`: with `p_base_seq` the row must still be at that
//     seq (or not exist) → else `null` ("stale"); without it, the 0011 rule
//     (rejected when the row or its anchor holds a strictly newer updated_at);
//   - plain upsert (`POST files?on_conflict=…`, merge-duplicates): no condition;
//   - tombstones: `PATCH files?path_key=…` with `deleted: true` (optionally
//     `&seq=eq.N`), a row that stays and gets a new seq;
//   - listings: `seq=gt.N`, `path_key=eq.|in.(…)`, `deleted=eq.false`,
//     `order=seq.asc`, `limit`.
// What it does not: RLS, quotas, file_versions (history), the 0011 RPC (404:
// clients only fall back to it on a server without 0014), and Realtime as a
// socket — a "realtime event" is the scenario running a sync tick of a device
// right after another one wrote.
import type { NetRequest, NetResponse } from './world'

export interface CloudRow {
  path_key: string
  path_ct: string
  content_ct: string
  key_ct: string
  updated_at: string
  deleted: boolean
  seq: number
}

export class FakeCloud {
  rows = new Map<string, CloudRow>()
  seq = 0
  /** Every version a row has held, oldest first. */
  history: CloudRow[] = []
  /** Every write that reached the table: `<kind> <path_key> seq <n>`. */
  mutations: string[] = []

  constructor(readonly dek: Uint8Array) {}

  private write(row: Omit<CloudRow, 'seq'>, kind: string): number {
    const seq = ++this.seq
    this.rows.set(row.path_key, { ...row, seq })
    this.history.push({ ...row, seq })
    this.mutations.push(`${kind} ${row.path_key.slice(0, 8)} seq ${seq}`)
    return seq
  }

  /** A row written from outside any device (the harness' setup). */
  seed(row: Omit<CloudRow, 'seq' | 'deleted'>): number {
    return this.write({ ...row, deleted: false }, 'seed')
  }

  handle(req: NetRequest): NetResponse {
    const u = new URL(req.path, 'https://x.supabase.co')
    const p = u.pathname
    const method = req.method
    // The CLI's session and keys.
    if (p === '/auth/v1/token') return ok({ access_token: 'at', refresh_token: 'rt2', expires_in: 3600 })
    if (p === '/rest/v1/user_keys') return ok([{ mode: 'managed' }])
    if (p === '/functions/v1/cloud-keys/unlock') return ok({ dek: Buffer.from(this.dek).toString('base64url') })

    if (p === '/rest/v1/rpc/cloud_upsert_file_v2' && method === 'POST') {
      const b = req.body as { p_path_key: string; p_path_ct: string; p_content_ct: string; p_key_ct: string; p_updated_at: string; p_base_seq?: number | null; p_anchor_key?: string | null }
      const current = this.rows.get(b.p_path_key)
      if (b.p_base_seq !== null && b.p_base_seq !== undefined) {
        if (current && current.seq !== b.p_base_seq) return ok(null)
      } else {
        const newest = [current, b.p_anchor_key ? this.rows.get(b.p_anchor_key) : undefined]
          .filter((r): r is CloudRow => !!r)
          .map((r) => Date.parse(r.updated_at))
        if (newest.some((ms) => ms > Date.parse(b.p_updated_at))) return ok(null)
      }
      return ok(this.write({
        path_key: b.p_path_key, path_ct: b.p_path_ct, content_ct: b.p_content_ct, key_ct: b.p_key_ct,
        updated_at: new Date(b.p_updated_at).toISOString(), deleted: false,
      }, 'v2'))
    }
    if (p.startsWith('/rest/v1/rpc/')) return { status: 404, json: { code: 'PGRST202', message: `no function ${p}` } }
    if (p !== '/rest/v1/files') return { status: 404, json: { message: `unexpected ${method} ${p}` } }

    const keys = pathKeysOf(u)
    const seqEq = u.searchParams.get('seq')?.startsWith('eq.') ? Number(u.searchParams.get('seq')!.slice(3)) : null
    if (method === 'POST') {
      const list = (Array.isArray(req.body) ? req.body : [req.body]) as Array<Record<string, unknown>>
      for (const raw of list) {
        const { user_id: _user, seq: _seq, ...row } = raw
        void _user
        void _seq
        this.write({ deleted: false, ...(row as Omit<CloudRow, 'seq' | 'deleted'>) }, 'plain')
      }
      return { status: 201, json: null }
    }
    if (method === 'PATCH' || method === 'DELETE') {
      const changed: Array<{ path_key: string }> = []
      for (const key of keys ?? []) {
        const row = this.rows.get(key)
        if (!row || (seqEq !== null && row.seq !== seqEq)) continue
        if (method === 'DELETE') {
          this.rows.delete(key)
          this.mutations.push(`delete ${key.slice(0, 8)}`)
        } else {
          const { seq: _s, ...rest } = row
          void _s
          this.write({ ...rest, ...(req.body as Partial<CloudRow>) }, 'patch')
        }
        changed.push({ path_key: key })
      }
      return ok(changed)
    }
    if (method === 'GET') {
      let out = [...this.rows.values()]
      if (keys) out = out.filter((r) => keys.includes(r.path_key))
      const seqFilter = u.searchParams.get('seq')
      if (seqFilter?.startsWith('gt.')) out = out.filter((r) => r.seq > Number(seqFilter.slice(3)))
      if (seqEq !== null) out = out.filter((r) => r.seq === seqEq)
      if (u.searchParams.get('deleted') === 'eq.false') out = out.filter((r) => !r.deleted)
      out.sort((a, b) => a.seq - b.seq)
      const limit = Number(u.searchParams.get('limit') || 0)
      if (limit > 0) out = out.slice(0, limit)
      return ok(out.map((r) => ({ ...r })))
    }
    return { status: 404, json: { message: `unexpected ${method} ${p}` } }
  }
}

function pathKeysOf(u: URL): string[] | null {
  const v = u.searchParams.get('path_key')
  if (!v) return null
  if (v.startsWith('eq.')) return [v.slice(3)]
  if (v.startsWith('in.(')) return v.slice(4, -1).split(',').map((k) => k.replace(/^"|"$/g, ''))
  return []
}

const ok = (json: unknown): NetResponse => ({ status: 200, json })
