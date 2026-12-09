// MODEL of the OLD phone engine (noteflow-mobile before ca61aa9, 2026-12-02) —
// not its code. LEGACY: today's phone has the desktop's engine and is modelled by
// MobileNew (mobileNew.ts), the default of a scenario; this one runs only where a
// test asks for `phone: 'old'` (a phone not updated yet, a legacy write order).
// It follows the "model client" written down by the audit of that repo
// (docs-ai/auditoria-sync/partes/movil.md § 7), reduced to what a scenario exercises:
//
//   edit     note.md is ALWAYS rewritten (updated = now, the phone's clock) and
//            the WHOLE section is rewritten; one journaled, debounced push per
//            file written (note.md first);
//   push     conditional: GitHub = GET sha, PUT only if the remote still is the
//            base (else the op turns stale and a pull is due); Cloud = the v2
//            RPC with the base seq (null = stale). One retry on 409/422 (GitHub)
//            or on a network error (Cloud). A request whose answer was lost is
//            remembered IN MEMORY only (gone on restart);
//   pull     GitHub: NO line merge — the remote folder wins and, when a locally
//            changed file differs from it, the local folder goes to a conflict
//            copy of the whole note (same text, same agent markers), uploaded as
//            a new note. Cloud: three-way per file; a section both sides changed
//            is merged with mergeSectionText and re-uploaded on the remote seq.
//
// Simplifications (they make the model MORE benign than the phone, never less):
// a pull first lets the armed pushes fire (as if the 5 s debounce had elapsed);
// note.md conflicts on GitHub take the remote anchor; no encrypted notes, no editor-side
// merge3. Deletions: conditional on GitHub (a change there wins), unconditional
// tombstones on Cloud.
//
// The Cloud section merge is the line merge the desktop had before
// electron/sectionMerge.ts (lib/legacyLineMerge.ts): the phone's copy was measured
// identical on 30.000 seeded inputs (movil.md § 3.2) before the phone ported sectionMerge.
// `merge` can be replaced (e.g. by the new one) through the options.
import { NetFault, type ArmOptions, type NetResponse, type Op, type Proc, type World } from './world'
import { OWNER, REPO, gitBlobSha } from './github'
import type { Backend, Sim } from './sim'
import { buildFileUpsertRow, decryptFileRow, hashForBase, mergeAnchors } from '../../../electron/cloudSyncLogic'
import { legacyLineMerge } from '../lib/legacyLineMerge'
import { unwrapKey, generateNoteKey, derivePathKeyHmac } from '../../../electron/cloudCrypto'
import type { CloudRow } from './cloud'

/** What a scenario needs of a phone (MobileNew: today's, the default; Mobile here: the old engine). */
export interface Phone {
  readonly proc: Proc
  readonly files: Map<string, string>
  conflictCopies: number
  setSkew(ms: number): void
  restart(): void
  readFile(rel: string): string | null
  save(dir: string, sections: Record<string, string>): boolean
  write(dir: string, files: Record<string, string>, deletes?: string[]): void
  removeNote(dir: string): void
  pending(): boolean
  journalText(): string
  firePushes(arm?: ArmOptions, dueOnly?: boolean): Promise<Op>
  hasDuePushes(): boolean
  sync(arm?: ArmOptions): Promise<Op>
}

type MergeFn = (base: string | null, local: string, remote: string, labels: { local: string; remote: string; end: string }) => { content: string; conflicts: number }

export interface MobileOptions {
  merge?: MergeFn
}

interface JournalOp {
  content: string
  stale: boolean
  armed: boolean
  armedAt?: number
}

const BASE = `/repos/${OWNER}/${REPO}`
const enc = (rel: string) => rel.split('/').map(encodeURIComponent).join('/')
const dirOf = (rel: string) => rel.split('/')[0]
const anchorless = (rel: string, content: string) => (rel.endsWith('/note.md') ? content.replace(/^updated:.*$/m, '') : content)

export class Mobile implements Phone {
  readonly proc: Proc
  readonly world: World
  readonly backend: Backend
  /** The phone's disk. */
  files = new Map<string, string>()
  journal = new Map<string, JournalOp>()
  /** GitHub: blob sha per path. */
  shas = new Map<string, string>()
  /** Cloud: seq + content of the last reconciled version per path. */
  bases = new Map<string, { seq: number; content: string }>()
  pullSeq = 0
  /** Requests whose answer never came (memory only). */
  private doubtful = new Map<string, Array<{ id: string; base: string | number | undefined }>>()
  pullDue = false
  /** Journaled remote deletions, and the notes deleted whole. */
  private deletes = new Set<string>()
  private goneDirs = new Set<string>()
  conflictCopies = 0
  conflictMerges = 0
  private readonly merge: MergeFn

  constructor(private readonly sim: Sim, readonly name = 'M', opts: MobileOptions = {}) {
    this.world = sim.world
    this.backend = sim.backend
    this.proc = this.world.newProc('mobile', name, {}, this.world.root, 0)
    this.merge = opts.merge ?? legacyLineMerge
  }

  setSkew(ms: number): void {
    this.proc.skewMs = ms
  }

  /** The app is killed and reopened: armed timers and the memory of doubtful requests are gone. */
  restart(): void {
    this.doubtful.clear()
    for (const op of this.journal.values()) op.armed = false
  }

  readFile(rel: string): string | null {
    return this.files.get(rel) ?? null
  }

  /** A save of the editor. Synchronous. */
  save(dir: string, sections: Record<string, string>): boolean {
    const anchorRel = `${dir}/note.md`
    const anchor = this.files.get(anchorRel)
    if (anchor === undefined) return false
    const now = new Date(this.world.now + this.proc.skewMs).toISOString()
    const writes: Array<[string, string]> = [[anchorRel, anchor.replace(/^updated:.*$/m, `updated: "${now}"`)]]
    for (const [f, content] of Object.entries(sections)) if (this.files.get(`${dir}/${f}`) !== content) writes.push([`${dir}/${f}`, content])
    for (const [rel, content] of writes) {
      this.files.set(rel, content)
      this.journal.set(rel, { content, stale: false, armed: true, armedAt: this.world.now })
    }
    return true
  }

  /** Any note write: whole files, and files that go. */
  write(dir: string, files: Record<string, string>, deletes: string[] = []): void {
    for (const f of deletes) {
      const rel = `${dir}/${f}`
      if (!this.files.delete(rel)) continue
      this.journal.delete(rel)
      this.deletes.add(rel)
    }
    for (const [f, content] of Object.entries(files).sort(([a], [b]) => Number(b === 'note.md') - Number(a === 'note.md'))) {
      const rel = `${dir}/${f}`
      this.files.set(rel, content)
      this.deletes.delete(rel)
      this.journal.set(rel, { content, stale: false, armed: true, armedAt: this.world.now })
    }
  }

  removeNote(dir: string): void {
    for (const rel of [...this.files.keys()]) {
      if (dirOf(rel) !== dir) continue
      this.files.delete(rel)
      this.journal.delete(rel)
      this.deletes.add(rel)
    }
    this.goneDirs.add(dir)
  }

  pending(): boolean {
    return this.journal.size > 0 || this.pullDue || this.deletes.size > 0
  }

  journalText(): string {
    return [...this.journal.keys(), ...[...this.deletes].map((rel) => `delete ${rel}`)].join(', ')
  }

  private run(fn: () => Promise<void>, arm: ArmOptions): Promise<Op> {
    this.world.arm(this.proc, arm)
    return this.world.exec(this.proc, fn)
  }

  private req(method: string, path: string, body?: unknown): Promise<NetResponse> {
    return this.world.request(this.proc, this.backend, method, path, body)
  }

  /** The debounce elapsed: every armed push goes out, note.md first (dueOnly: those armed 5 s ago or more). */
  firePushes(arm: ArmOptions = {}, dueOnly = false): Promise<Op> {
    const now = this.world.now
    return this.run(() => this.pushAll((op) => op.armed && (!dueOnly || (op.armedAt ?? 0) + 5000 <= now)), arm)
  }

  hasDuePushes(): boolean {
    return [...this.journal.values()].some((op) => op.armed && (op.armedAt ?? 0) + 5000 <= this.world.now)
  }

  /** A sync cycle: armed pushes, then (GitHub) drain → pull, or (Cloud) pull → drain. */
  sync(arm: ArmOptions = {}): Promise<Op> {
    return this.run(async () => {
      await this.pushAll((op) => op.armed)
      await this.pushDeletes()
      if (this.backend === 'github') {
        await this.pushAll((op) => !op.stale)
        await this.pullGithub()
      } else {
        await this.pullCloud()
        await this.pushAll((op) => !op.stale)
      }
    }, arm)
  }

  private async pushAll(pick: (op: JournalOp) => boolean): Promise<void> {
    const rels = [...this.journal.keys()].filter((rel) => pick(this.journal.get(rel) as JournalOp))
    rels.sort((a, b) => Number(b.endsWith('/note.md')) - Number(a.endsWith('/note.md')))
    for (const rel of rels) {
      const op = this.journal.get(rel)
      if (!op) continue
      op.armed = false
      try {
        if (this.backend === 'github') await this.pushGithub(rel, op, true)
        else await this.pushCloud(rel, op)
      } catch (e) {
        if (!(e instanceof NetFault)) throw e
      }
    }
  }

  private async pushDeletes(): Promise<void> {
    for (const dir of new Set([...this.deletes].map(dirOf))) {
      const rels = [...this.deletes].filter((rel) => dirOf(rel) === dir)
      try {
        if (this.backend === 'cloud') {
          for (const rel of rels) {
            const key = await this.world.track(() => derivePathKeyHmac(this.sim.cloud.dek, rel))
            const res = await this.req('PATCH', `/rest/v1/files?path_key=eq.${key}`, { deleted: true, content_ct: '', updated_at: new Date(this.world.now + this.proc.skewMs).toISOString() })
            if (res.status >= 300) continue
            this.deletes.delete(rel)
            this.bases.delete(rel)
          }
          continue
        }
        let changed = false
        const shas = new Map<string, string>()
        for (const rel of rels) {
          const got = await this.req('GET', `${BASE}/contents/${enc(rel)}`)
          if (got.status >= 500) throw new NetFault('cut')
          const sha = got.status === 200 ? (got.json as { sha: string }).sha : null
          if (sha === null) continue
          shas.set(rel, sha)
          if (this.shas.get(rel) !== undefined && this.shas.get(rel) !== sha) changed = true
        }
        for (const rel of rels) {
          const sha = shas.get(rel)
          if (!changed && sha !== undefined) {
            const res = await this.req('DELETE', `${BASE}/contents/${enc(rel)}`, { message: 'mobile', sha })
            if (res.status === 409) changed = true
            else if (res.status !== 200 && res.status !== 404) continue
          }
          this.deletes.delete(rel)
          this.shas.delete(rel)
        }
        if (changed) this.pullDue = true // the remote edit wins: the pull brings it back
      } catch (e) {
        if (!(e instanceof NetFault)) throw e
      }
    }
    for (const dir of [...this.goneDirs]) if (![...this.deletes].some((rel) => dirOf(rel) === dir)) this.goneDirs.delete(dir)
  }

  // ── GitHub ──────────────────────────────────────────────────────────────────

  private async pushGithub(rel: string, op: JournalOp, retry: boolean): Promise<void> {
    if (this.files.get(rel) !== op.content) return // superseded
    const got = await this.req('GET', `${BASE}/contents/${enc(rel)}`)
    const remote = got.status === 200 ? (got.json as { sha: string }).sha : null
    const mine = gitBlobSha(op.content)
    if (remote === mine) {
      this.shas.set(rel, mine)
      this.journal.delete(rel)
      return
    }
    const doubt = (this.doubtful.get(rel) ?? []).find((d) => d.id === remote && d.base === this.shas.get(rel))
    if (doubt && remote) this.shas.set(rel, remote)
    const base = this.shas.get(rel)
    if (base !== undefined && remote !== null && remote !== base) {
      op.stale = true
      this.pullDue = true
      return
    }
    let res: NetResponse
    try {
      res = await this.req('PUT', `${BASE}/contents/${enc(rel)}`, { message: 'mobile', content: Buffer.from(op.content).toString('base64'), ...(remote ? { sha: remote } : {}) })
    } catch (e) {
      this.doubt(rel, mine, base)
      throw e
    }
    if (res.status === 409 || res.status === 422) {
      if (retry) await this.pushGithub(rel, op, false)
      return
    }
    if (res.status >= 500) {
      this.doubt(rel, mine, base)
      return
    }
    if (res.status >= 300) return
    this.shas.set(rel, mine)
    if (this.journal.get(rel) === op) this.journal.delete(rel)
  }

  private doubt(rel: string, id: string, base: string | number | undefined): void {
    const list = this.doubtful.get(rel) ?? []
    list.push({ id, base })
    this.doubtful.set(rel, list.slice(-8))
  }

  private async pullGithub(): Promise<void> {
    const res = await this.req('GET', `${BASE}/git/trees/main?recursive=1`)
    if (res.status !== 200) return
    const tree = (res.json as { tree: Array<{ path: string; sha: string }> }).tree.filter((e) => e.path.includes('/') && e.path.endsWith('.md'))
    const dirs = new Map<string, Array<{ path: string; sha: string }>>()
    for (const e of tree) dirs.set(dirOf(e.path), [...(dirs.get(dirOf(e.path)) ?? []), e])
    // Notes gone there: they go here too, unless something of them was changed here.
    for (const dir of new Set([...this.files.keys()].map(dirOf))) {
      if (dirs.has(dir)) continue
      const rels = [...this.files.keys()].filter((rel) => dirOf(rel) === dir)
      if (rels.some((rel) => this.journal.has(rel) || this.shas.get(rel) !== gitBlobSha(this.files.get(rel) as string))) {
        for (const rel of rels) {
          this.shas.delete(rel)
          this.journal.set(rel, { content: this.files.get(rel) as string, stale: false, armed: false })
        }
        continue
      }
      for (const rel of rels) {
        this.files.delete(rel)
        this.shas.delete(rel)
      }
    }
    for (const [dir, entries] of dirs) {
      if (this.goneDirs.has(dir)) continue
      const staleOp = [...this.journal].some(([rel, op]) => dirOf(rel) === dir && op.stale)
      if (!staleOp && entries.every((e) => this.shas.get(e.path) === e.sha)) continue
      const remote = new Map<string, string>()
      for (const e of entries) {
        const local = this.files.get(e.path)
        if (local !== undefined && gitBlobSha(local) === e.sha) {
          remote.set(e.path, local)
          continue
        }
        const got = await this.req('GET', `${BASE}/contents/${enc(e.path)}`)
        if (got.status !== 200) return
        remote.set(e.path, Buffer.from((got.json as { content: string }).content, 'base64').toString('utf-8'))
      }
      const localRels = [...this.files.keys()].filter((rel) => dirOf(rel) === dir)
      const changed = localRels.filter((rel) => this.shas.get(rel) !== undefined && gitBlobSha(this.files.get(rel) as string) !== this.shas.get(rel))
      const conflict = staleOp || changed.some((rel) => {
        const r = remote.get(rel)
        return r !== undefined && gitBlobSha(r) !== this.shas.get(rel) && r !== this.files.get(rel)
      })
      if (conflict) {
        const differs = changed.some((rel) => anchorless(rel, this.files.get(rel) as string) !== anchorless(rel, remote.get(rel) ?? ''))
        if (differs) this.conflictCopy(dir, localRels)
      } else if (changed.length > 0 && localRels.length > 0) {
        // Local changes on files the remote did not move: they stay and go up with their own push.
        for (const [rel, content] of remote) {
          if (changed.includes(rel) || this.deletes.has(rel)) continue
          this.files.set(rel, content)
          this.shas.set(rel, gitBlobSha(content))
        }
        continue
      }
      for (const rel of localRels) if (!remote.has(rel)) this.files.delete(rel)
      for (const [rel, content] of remote) {
        if (this.deletes.has(rel) && !conflict) continue
        this.deletes.delete(rel)
        this.files.set(rel, content)
        this.shas.set(rel, gitBlobSha(content))
      }
      for (const rel of [...this.journal.keys()]) if (dirOf(rel) === dir) this.journal.delete(rel)
    }
    this.pullDue = false
  }

  /** The whole local note, cloned under a new id and title, queued for upload as a new note. */
  private conflictCopy(dir: string, rels: string[]): void {
    const n = ++this.conflictCopies
    const copyDir = `${dir.replace(/-[a-z0-9]{8}$/, '')}-conflict-copy-cc${String(n).padStart(6, '0')}`
    for (const rel of rels) {
      let content = this.files.get(rel) as string
      if (rel.endsWith('/note.md')) {
        content = content.replace(/^id:.*$/m, `id: cc${String(n).padStart(6, '0')}`).replace(/^title:\s*(.*)$/m, (_m, t: string) => `title: ${t.replace(/^(['"]?)(.*)\1$/, '$2')} (conflict copy)`)
      }
      const copyRel = `${copyDir}/${rel.slice(dir.length + 1)}`
      this.files.set(copyRel, content)
      this.journal.set(copyRel, { content, stale: false, armed: false })
    }
  }

  // ── Cloud ───────────────────────────────────────────────────────────────────

  private async noteKey(dir: string): Promise<Uint8Array> {
    const keys = this.sim.noteKeys
    if (!keys.has(dir)) keys.set(dir, generateNoteKey())
    return keys.get(dir) as Uint8Array
  }

  private async pushCloud(rel: string, op: JournalOp): Promise<void> {
    const dir = dirOf(rel)
    const anchor = this.files.get(`${dir}/note.md`) ?? ''
    const updatedAt = /^updated:\s*['"]?([^'"\n]+)['"]?/m.exec(anchor)?.[1] ?? new Date(this.world.now).toISOString()
    const { dek } = this.sim.cloud
    const row = await this.world.track(async () => buildFileUpsertRow(dek, await this.noteKey(dir), rel, op.content, updatedAt))
    const anchorKey = rel.endsWith('/note.md') ? null : await this.world.track(() => derivePathKeyHmac(dek, `${dir}/note.md`))
    const base = this.bases.get(rel)
    const body = {
      p_path_key: row.path_key, p_path_ct: row.path_ct, p_content_ct: row.content_ct, p_key_ct: row.key_ct,
      p_updated_at: updatedAt, p_base_seq: base ? base.seq : null, p_anchor_key: anchorKey,
    }
    let res: NetResponse | null = null
    for (let attempt = 0; attempt < 2 && !res; attempt++) {
      try {
        const r = await this.req('POST', '/rest/v1/rpc/cloud_upsert_file_v2', body)
        if (r.status < 500) res = r
      } catch (e) {
        if (!(e instanceof NetFault)) throw e
      }
    }
    if (!res) {
      this.doubt(rel, `${hashForBase(rel, op.content)}|${updatedAt}`, base?.seq)
      return
    }
    if (res.status !== 200) return
    if (res.json === null) {
      op.stale = true
      this.pullDue = true
      return
    }
    this.bases.set(rel, { seq: Number(res.json), content: op.content })
    if (this.journal.get(rel) === op) this.journal.delete(rel)
  }

  /** A deletion made elsewhere: applied, unless the file (any of the note, for a note.md) has a change of its own. */
  private async pullTombstone(row: CloudRow): Promise<void> {
    const { dek } = this.sim.cloud
    const { relPath: rel } = await this.world.track(() => decryptFileRow(dek, row))
    if (!rel.includes('/') || (this.bases.get(rel)?.seq ?? 0) >= row.seq) return
    this.deletes.delete(rel)
    const anchor = rel.endsWith('/note.md')
    const mine = anchor ? [...this.files.keys()].filter((r) => dirOf(r) === dirOf(rel)) : this.files.has(rel) ? [rel] : []
    const keep = mine.some((r) => this.journal.has(r) || this.bases.get(r)?.content !== this.files.get(r))
    if (!keep) {
      for (const r of mine) {
        this.files.delete(r)
        this.bases.delete(r)
      }
      return
    }
    for (const r of mine) {
      if (r === rel) this.bases.set(r, { seq: row.seq, content: '' })
      this.journal.set(r, { content: this.files.get(r) as string, stale: false, armed: false })
    }
  }

  private async pullCloud(): Promise<void> {
    const res = await this.req('GET', `/rest/v1/files?select=*&order=seq.asc&seq=gt.${this.pullSeq}&limit=1000`)
    if (res.status !== 200) return
    const rows = res.json as CloudRow[]
    const { dek } = this.sim.cloud
    for (const row of rows) {
      if (row.deleted) {
        await this.pullTombstone(row)
        continue
      }
      const { relPath: rel, content: remote } = await this.world.track(() => decryptFileRow(dek, row))
      if (!rel.includes('/')) continue
      if (!this.sim.noteKeys.has(dirOf(rel))) this.sim.noteKeys.set(dirOf(rel), await this.world.track(() => unwrapKey(row.key_ct, dek)))
      if (this.deletes.has(rel)) continue // its own deletion (unconditional) is on its way
      const base = this.bases.get(rel)
      const local = this.files.get(rel)
      const op = this.journal.get(rel)
      if (base && base.seq === row.seq) continue
      const same = (a: string, b: string) => hashForBase(rel, a) === hashForBase(rel, b)
      const settle = () => {
        if (op && this.journal.get(rel) === op && same(op.content, remote)) this.journal.delete(rel)
        else if (op) op.stale = false
      }
      if (local === undefined || (base && same(local, base.content)) || same(local, remote)) {
        // Only the remote changed (or both hold the same text): take it.
        if (local === undefined || !same(local, remote) || rel.endsWith('/note.md')) this.files.set(rel, remote)
        this.bases.set(rel, { seq: row.seq, content: remote })
        // Nothing of this device's own is left to send for this file.
        if (op && this.journal.get(rel) === op) this.journal.delete(rel)
        continue
      }
      const echo = (this.doubtful.get(rel) ?? []).some((d) => d.id === `${hashForBase(rel, remote)}|${new Date(row.updated_at).toISOString()}` || d.id.startsWith(`${hashForBase(rel, remote)}|`))
      if (echo) {
        // Its own doubtful upload: the row becomes the base, the newer local text goes up on top.
        this.bases.set(rel, { seq: row.seq, content: remote })
        settle()
        continue
      }
      if (rel.endsWith('/note.md')) {
        // mergeAnchors as the phone has it: the remote's fields and the sections only this device lists.
        const merged = mergeAnchors({
          local, remote, baseHash: base ? hashForBase(rel, base.content) : 'unknown', baseContent: null,
          sectionFilesOnDisk: new Set([...this.files.keys()].filter((r) => dirOf(r) === dirOf(rel) && r !== rel).map((r) => r.slice(rel.indexOf('/') + 1))),
          knownSectionFiles: new Set([...this.bases.keys()].filter((r) => dirOf(r) === dirOf(rel) && r !== rel).map((r) => r.slice(rel.indexOf('/') + 1))),
          folderKeepsLocalChanges: false, keptLocalSectionFiles: new Set(), nowIso: new Date(this.world.now + this.proc.skewMs).toISOString(),
        })
        this.files.set(rel, merged.content)
        this.bases.set(rel, { seq: row.seq, content: remote })
        if (merged.content === remote) this.journal.delete(rel)
        else this.journal.set(rel, { content: merged.content, stale: false, armed: false })
        continue
      }
      const stamp = new Date(this.world.now + this.proc.skewMs).toISOString().slice(0, 16).replace('T', ' ')
      const merged = this.merge(base ? base.content : null, local, remote, {
        local: `⚠️ Sync conflict (${stamp}) — version from Phone:`,
        remote: '⚠️ Sync conflict — version already synced:',
        end: '⚠️ End of sync conflict',
      })
      if (merged.conflicts > 0) this.conflictMerges++
      this.files.set(rel, merged.content)
      this.bases.set(rel, { seq: row.seq, content: remote })
      if (merged.content === remote) this.journal.delete(rel)
      else this.journal.set(rel, { content: merged.content, stale: false, armed: false })
    }
    for (const row of rows) this.pullSeq = Math.max(this.pullSeq, row.seq)
    this.pullDue = false
  }
}
