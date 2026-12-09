// MODEL of the phone WITH THE NEW ENGINE — today's noteflow-mobile, which ported
// it in ca61aa9 (2026-12-02): what the report to that repo asked for
// (docs-ai/auditoria-sync/partes/movil.md § 6). The default phone of a scenario
// (Mobile, mobile.ts, is the old engine, legacy). Not its code, nor a port of
// the desktop's: an independent, small implementation of the design, so that
// the invariants of the whole system can be measured with a phone in it. (Its
// section merge IS the phone's: mergeDifferential.test.ts checks they agree.)
//
//   - a base per file (version + CONTENT, both backends), moved only when this
//     disk holds that version or a descendant of it;
//   - every write conditional on the base, deletions too; a whole note is
//     deleted all or nothing (an edit made elsewhere beats it);
//   - every upload is noted down BEFORE it leaves and forgotten when it is
//     answered (persistent): a version of the remote found there is its own;
//   - a file both sides changed is merged with electron/sectionMerge.ts /
//     mergeAgentDoc / mergeAnchors; no copy of the note (but for an encrypted
//     one both sides changed, and a plain section edited after the encryption);
//   - a listing that says something odd (a version already left behind, a file
//     gone) is checked against the file itself.
import { NetFault, type ArmOptions, type NetResponse, type Op, type Proc, type World } from './world'
import { OWNER, REPO, gitBlobSha } from './github'
import type { Backend, Sim } from './sim'
import type { Phone } from './mobile'
import type { CloudRow } from './cloud'
import {
  buildFileUpsertRow, decryptFileRow, hashForBase, mergeAgentDoc, mergeAnchors, mergeSectionText, relistAnchorSections,
} from '../../../electron/cloudSyncLogic'
import { unwrapKey, generateNoteKey, derivePathKeyHmac } from '../../../electron/cloudCrypto'
import { editAnchor, listedFiles } from './anchor'

/** `content` null: gone on the remote at that version. */
interface Version {
  ver: string
  content: string | null
}

const BASE = `/repos/${OWNER}/${REPO}`
const enc = (rel: string) => rel.split('/').map(encodeURIComponent).join('/')
const dirOf = (rel: string) => rel.split('/')[0]
const nameOf = (rel: string) => rel.slice(rel.indexOf('/') + 1)
const isAnchor = (rel: string) => rel.endsWith('/note.md')
/** A note.md without its stamps: what a user changed of it. */
const meaning = (rel: string, text: string | null | undefined) => (text && isAnchor(rel) ? text.replace(/^(\s*)updated:.*$/gm, '') : text ?? null)

export class MobileNew implements Phone {
  readonly proc: Proc
  readonly world: World
  readonly backend: Backend
  conflictCopies = 0
  // All of this persists.
  files = new Map<string, string>()
  private base = new Map<string, Version>()
  /** Contents on their way (or lost on it) per file. */
  private sent = new Map<string, Set<string>>()
  private superseded = new Map<string, Set<string>>()
  private deletes = new Set<string>()
  private dirDeletes = new Set<string>()
  private pullSeq = 0
  private pullDue = false
  /** In memory: when a save's debounce started. */
  private armed = new Map<string, number>()

  constructor(private readonly sim: Sim, readonly name = 'M') {
    this.world = sim.world
    this.backend = sim.backend
    this.proc = this.world.newProc('mobile', name, {}, this.world.root, 0)
  }

  // ── The device ──────────────────────────────────────────────────────────────

  setSkew(ms: number): void {
    this.proc.skewMs = ms
  }

  restart(): void {
    this.armed.clear()
  }

  readFile(rel: string): string | null {
    return this.files.get(rel) ?? null
  }

  private nowIso(): string {
    return new Date(this.world.now + this.proc.skewMs).toISOString()
  }

  save(dir: string, sections: Record<string, string>): boolean {
    const anchor = this.files.get(`${dir}/note.md`)
    if (anchor === undefined) return false
    const changed = Object.entries(sections).filter(([f, c]) => this.files.get(`${dir}/${f}`) !== c)
    this.write(dir, { ...Object.fromEntries(changed), 'note.md': anchor.replace(/^updated:.*$/m, `updated: "${this.nowIso()}"`) })
    return true
  }

  write(dir: string, files: Record<string, string>, deletes: string[] = []): void {
    for (const f of deletes) {
      const rel = `${dir}/${f}`
      if (!this.files.delete(rel)) continue
      this.armed.delete(rel)
      if (this.known(rel)) this.deletes.add(rel)
    }
    for (const [f, content] of Object.entries(files)) {
      const rel = `${dir}/${f}`
      this.files.set(rel, content)
      this.deletes.delete(rel)
      this.armed.set(rel, this.world.now)
    }
  }

  removeNote(dir: string): void {
    for (const rel of this.ours(dir)) {
      this.files.delete(rel)
      this.armed.delete(rel)
    }
    for (const rel of [...this.deletes]) if (dirOf(rel) === dir) this.deletes.delete(rel)
    if ([...this.base.keys(), ...this.sent.keys()].some((rel) => dirOf(rel) === dir && this.known(rel))) this.dirDeletes.add(dir)
  }

  /** May the remote hold it? */
  private known(rel: string): boolean {
    return (this.base.get(rel)?.content ?? null) !== null || (this.sent.get(rel)?.size ?? 0) > 0
  }

  private ours(dir: string): string[] {
    return [...this.files.keys()].filter((rel) => dirOf(rel) === dir)
  }

  private dirty(): string[] {
    return [...this.files.keys()].filter((rel) => this.base.get(rel)?.content !== this.files.get(rel))
  }

  pending(): boolean {
    return this.pullDue || this.deletes.size > 0 || this.dirDeletes.size > 0 || this.dirty().length > 0
  }

  journalText(): string {
    return [...this.dirty(), ...[...this.deletes].map((r) => `delete ${r}`), ...[...this.dirDeletes].map((d) => `delete ${d}/`)].join(', ')
  }

  hasDuePushes(): boolean {
    return [...this.armed.values()].some((at) => at + 5000 <= this.world.now)
  }

  firePushes(arm: ArmOptions = {}, dueOnly = false): Promise<Op> {
    const now = this.world.now
    const pick = new Set([...this.armed].filter(([, at]) => !dueOnly || at + 5000 <= now).map(([rel]) => rel))
    return this.run(() => this.quietly(() => this.push((rel) => pick.has(rel))), arm)
  }

  sync(arm: ArmOptions = {}): Promise<Op> {
    return this.run(async () => {
      for (let i = 0; i < 3; i++) {
        await this.quietly(() => this.push(() => true))
        await this.quietly(() => (this.backend === 'github' ? this.pullGithub() : this.pullCloud()))
        if (!this.pending()) break
      }
    }, arm)
  }

  private run(fn: () => Promise<void>, arm: ArmOptions): Promise<Op> {
    this.world.arm(this.proc, arm)
    return this.world.exec(this.proc, fn)
  }

  /** A request that failed on the wire ends the operation; the next sync goes on. */
  private async quietly(fn: () => Promise<void>): Promise<void> {
    try {
      await fn()
    } catch (e) {
      if (!(e instanceof NetFault)) throw e
      this.pullDue = true
    }
  }

  private async req(method: string, path: string, body?: unknown): Promise<NetResponse> {
    const res = await this.world.request(this.proc, this.backend, method, path, body)
    if (res.status >= 500) throw new NetFault('lost')
    return res
  }

  // ── Bases ───────────────────────────────────────────────────────────────────

  private setBase(rel: string, v: Version): void {
    const old = this.base.get(rel)
    if (old && old.ver !== v.ver && old.ver !== '') this.superseded.set(rel, (this.superseded.get(rel) ?? new Set()).add(old.ver))
    this.superseded.get(rel)?.delete(v.ver)
    this.base.set(rel, v)
  }

  private isSent(rel: string, content: string | null): boolean {
    return content !== null && (this.sent.get(rel)?.has(content) ?? false)
  }

  // ── Push ────────────────────────────────────────────────────────────────────

  private async push(pick: (rel: string) => boolean): Promise<void> {
    for (const dir of [...this.dirDeletes]) await this.pushDirDelete(dir)
    const rels = this.dirty().filter(pick)
    for (const dir of new Set([...rels, ...this.deletes].map(dirOf))) {
      let clean = true
      for (const rel of [...this.deletes].filter((r) => dirOf(r) === dir && !this.encryptedHereOnly(dir))) if (!(await this.pushDelete(rel))) clean = false
      for (const rel of rels.filter((r) => dirOf(r) === dir && !isAnchor(r))) if (!(await this.pushFile(rel))) clean = false
      // note.md last, and never one that lists a section that did not go up.
      const anchor = `${dir}/note.md`
      if (clean && rels.includes(anchor)) await this.pushFile(anchor)
    }
  }

  /** An encrypted note.md goes first: its plain sections go once it is there. */
  private encryptedHereOnly(dir: string): boolean {
    const rel = `${dir}/note.md`
    return /^encryption:/m.test(this.files.get(rel) ?? '') && !/^encryption:/m.test(this.base.get(rel)?.content ?? '')
  }

  private async pushFile(rel: string): Promise<boolean> {
    const content = this.files.get(rel)
    if (content === undefined) return true
    this.armed.delete(rel)
    const base = this.base.get(rel)
    if (base?.content === content) return true
    const sent = this.sent.get(rel) ?? new Set<string>()
    const doubted = sent.has(content)
    this.sent.set(rel, sent.add(content))
    let ver: string | null = null
    if (this.backend === 'github') {
      const sha = base && base.content !== null ? base.ver : undefined
      const res = await this.req('PUT', `${BASE}/contents/${enc(rel)}`, { message: 'mobile', content: Buffer.from(content).toString('base64'), ...(sha ? { sha } : {}) })
      if (res.status < 300) ver = gitBlobSha(content)
    } else {
      const res = await this.upsertRow(rel, content, base ? Number(base.ver) : 0)
      if (res.status === 200 && res.json !== null) ver = String(res.json)
    }
    if (ver === null) {
      // Refused: it did not arrive (an earlier, lost copy of it may have).
      if (!doubted) sent.delete(content)
      this.pullDue = true
      return false
    }
    this.setBase(rel, { ver, content })
    this.sent.delete(rel)
    return true
  }

  private async upsertRow(rel: string, content: string, seq: number): Promise<NetResponse> {
    const { dek } = this.sim.cloud
    const keys = this.sim.noteKeys
    const dir = dirOf(rel)
    if (!keys.has(dir)) keys.set(dir, generateNoteKey())
    const anchor = this.files.get(`${dir}/note.md`) ?? ''
    const updatedAt = /^updated:\s*['"]?([^'"\n]+)['"]?/m.exec(anchor)?.[1] ?? this.nowIso()
    const row = await this.world.track(() => buildFileUpsertRow(dek, keys.get(dir) as Uint8Array, rel, content, updatedAt))
    return this.req('POST', '/rest/v1/rpc/cloud_upsert_file_v2', {
      p_path_key: row.path_key, p_path_ct: row.path_ct, p_content_ct: row.content_ct, p_key_ct: row.key_ct,
      p_updated_at: updatedAt, p_base_seq: seq, p_anchor_key: null,
    })
  }

  /** Deletes one file at the version given. false: it is another one there. */
  private async deleteAt(rel: string, ver: string): Promise<boolean> {
    if (this.backend === 'github') {
      const res = await this.req('DELETE', `${BASE}/contents/${enc(rel)}`, { message: 'mobile', sha: ver })
      return res.status === 200 || res.status === 404
    }
    const key = await this.world.track(() => derivePathKeyHmac(this.sim.cloud.dek, rel))
    const res = await this.req('PATCH', `/rest/v1/files?path_key=eq.${key}&seq=eq.${ver}`, { deleted: true, content_ct: '', updated_at: this.nowIso() })
    if (Array.isArray(res.json) && res.json.length > 0) return true
    const now = (await this.cloudRows([rel])).get(rel)
    return now === undefined || now.content === null
  }

  private async pushDelete(rel: string): Promise<boolean> {
    const base = this.base.get(rel)
    if (base && base.content !== null && (await this.deleteAt(rel, base.ver))) {
      this.forget(rel)
      return true
    }
    if (!base || base.content === null) {
      const now = await this.remoteVersion(rel)
      if (now.content === null || (this.isSent(rel, now.content) && (await this.deleteAt(rel, now.ver)))) {
        this.forget(rel)
        return true
      }
    }
    // Edited there meanwhile: the edit wins, the pull brings the section back.
    this.pullDue = true
    return false
  }

  /** Gone on both sides. */
  private forget(rel: string): void {
    this.deletes.delete(rel)
    this.sent.delete(rel)
    const base = this.base.get(rel)
    if (base) this.superseded.set(rel, (this.superseded.get(rel) ?? new Set()).add(base.ver))
    this.base.delete(rel)
  }

  private async pushDirDelete(dir: string): Promise<void> {
    const there = await this.remoteDir(dir)
    for (const [rel, v] of there) {
      const base = this.base.get(rel)
      if (base?.ver === v.ver || (base && base.content !== null && base.content === v.content) || this.isSent(rel, v.content)) continue
      this.cancelDirDelete(dir) // an edit this phone never saw
      return
    }
    const gone: Array<[string, string]> = []
    for (const [rel, v] of [...there].sort(([a], [b]) => Number(isAnchor(b)) - Number(isAnchor(a)))) {
      if (await this.deleteAt(rel, v.ver)) {
        gone.push([rel, v.content as string])
        continue
      }
      // Written between the check and the delete: what went is put back.
      for (const [r, content] of gone) {
        this.files.set(r, content)
        this.base.delete(r)
      }
      this.cancelDirDelete(dir)
      return
    }
    this.dirDeletes.delete(dir)
    for (const rel of [...new Set([...this.base.keys(), ...this.sent.keys()])]) if (dirOf(rel) === dir) this.forget(rel)
  }

  /** The note comes back whole: its bases say nothing any more. */
  private cancelDirDelete(dir: string): void {
    this.dirDeletes.delete(dir)
    for (const rel of [...this.base.keys()]) if (dirOf(rel) === dir && !this.files.has(rel)) this.base.delete(rel)
    this.rescan.add(dir)
    this.pullDue = true
  }

  /** Cloud: notes whose rows must be read again, whatever their seq. */
  private rescan = new Set<string>()

  // ── Reading the remote ──────────────────────────────────────────────────────

  private async remoteVersion(rel: string): Promise<Version> {
    if (this.backend === 'cloud') return (await this.cloudRows([rel])).get(rel) ?? { ver: '0', content: null }
    const res = await this.req('GET', `${BASE}/contents/${enc(rel)}`)
    if (res.status !== 200) return { ver: '', content: null }
    const j = res.json as { sha: string; content: string }
    return { ver: j.sha, content: Buffer.from(j.content, 'base64').toString('utf-8') }
  }

  private async remoteDir(dir: string): Promise<Map<string, Version>> {
    const out = new Map<string, Version>()
    if (this.backend === 'cloud') {
      for (const [rel, v] of await this.cloudRows(null)) if (dirOf(rel) === dir && v.content !== null) out.set(rel, v)
      return out
    }
    for (const e of await this.tree()) {
      if (dirOf(e.path) !== dir) continue
      const v = this.superseded.get(e.path)?.has(e.sha) ? await this.remoteVersion(e.path) : { ver: e.sha, content: await this.blob(e.sha) }
      if (v.content !== null) out.set(e.path, v)
    }
    return out
  }

  private async tree(): Promise<Array<{ path: string; sha: string }>> {
    const res = await this.req('GET', `${BASE}/git/trees/main?recursive=1`)
    if (res.status !== 200) throw new NetFault('cut')
    return (res.json as { tree: Array<{ path: string; sha: string }> }).tree.filter((e) => e.path.includes('/') && e.path.endsWith('.md'))
  }

  private async blob(sha: string): Promise<string> {
    const res = await this.req('GET', `${BASE}/git/blobs/${sha}`)
    if (res.status !== 200) throw new NetFault('cut')
    return Buffer.from((res.json as { content: string }).content, 'base64').toString('utf-8')
  }

  /** Rows of these files (null: every one). */
  private async cloudRows(rels: string[] | null): Promise<Map<string, Version>> {
    const { dek } = this.sim.cloud
    let query = '/rest/v1/files?select=*&order=seq.asc'
    if (rels) query += `&path_key=in.(${(await Promise.all(rels.map((r) => this.world.track(() => derivePathKeyHmac(dek, r))))).join(',')})`
    const res = await this.req('GET', query)
    if (res.status !== 200) throw new NetFault('cut')
    return this.decrypt(res.json as CloudRow[])
  }

  private async decrypt(rows: CloudRow[]): Promise<Map<string, Version>> {
    const { dek } = this.sim.cloud
    const out = new Map<string, Version>()
    for (const row of rows) {
      const { relPath, content } = await this.world.track(() => decryptFileRow(dek, row))
      if (!relPath.includes('/')) continue
      if (!this.sim.noteKeys.has(dirOf(relPath))) this.sim.noteKeys.set(dirOf(relPath), await this.world.track(() => unwrapKey(row.key_ct, dek)))
      out.set(relPath, { ver: String(row.seq), content: row.deleted ? null : content })
    }
    return out
  }

  // ── Pull ────────────────────────────────────────────────────────────────────

  private async pullGithub(): Promise<void> {
    const tree = new Map((await this.tree()).map((e) => [e.path, e.sha]))
    const changes = new Map<string, Version>()
    for (const rel of new Set([...tree.keys(), ...[...this.base].filter(([, v]) => v.content !== null).map(([rel]) => rel)])) {
      const sha = tree.get(rel)
      const base = this.base.get(rel)
      if (sha !== undefined && base?.ver === sha && base.content !== null) continue
      // A listing may lag: what it says of a file that is gone, or of a version left behind, is checked.
      const odd = sha === undefined || this.superseded.get(rel)?.has(sha)
      const v = odd ? await this.remoteVersion(rel) : { ver: sha, content: await this.blob(sha) }
      if (base && v.ver === base.ver) continue
      changes.set(rel, v)
    }
    for (const dir of new Set([...changes.keys()].map(dirOf))) this.apply(dir, new Map([...changes].filter(([rel]) => dirOf(rel) === dir)))
    this.rescan.clear()
    this.pullDue = false
  }

  private async pullCloud(): Promise<void> {
    const res = await this.req('GET', `/rest/v1/files?select=*&order=seq.asc&seq=gt.${this.pullSeq}`)
    if (res.status !== 200) return
    const rows = res.json as CloudRow[]
    const changes = await this.decrypt(rows)
    const again = new Set(this.rescan)
    // A note that came back: the sections that did not move are not among the rows.
    for (const [rel, v] of changes) if (isAnchor(rel) && v.content !== null && !this.files.has(rel)) again.add(dirOf(rel))
    if (again.size > 0) for (const [rel, v] of await this.cloudRows(null)) if (again.has(dirOf(rel))) changes.set(rel, v)
    for (const [rel, v] of [...changes]) {
      const base = this.base.get(rel)
      if (base && Number(v.ver) <= Number(base.ver)) changes.delete(rel)
    }
    for (const dir of new Set([...changes.keys()].map(dirOf))) this.apply(dir, new Map([...changes].filter(([rel]) => dirOf(rel) === dir)))
    for (const row of rows) this.pullSeq = Math.max(this.pullSeq, row.seq)
    this.rescan.clear()
    this.pullDue = false
  }

  /** What changed of a note on the remote meets what this phone holds of it. Synchronous. */
  private apply(dir: string, changes: Map<string, Version>): void {
    const anchorRel = `${dir}/note.md`
    if (this.dirDeletes.has(dir)) {
      const edited = [...changes].some(([rel, v]) => v.content !== null && !this.isSent(rel, v.content) && meaning(rel, v.content) !== meaning(rel, this.base.get(rel)?.content))
      if (!edited) {
        for (const [rel, v] of changes) this.setBase(rel, v)
        return
      }
      for (const [rel, v] of this.base) if (dirOf(rel) === dir && v.content !== null && !this.files.has(rel)) this.files.set(rel, v.content)
      this.dirDeletes.delete(dir)
    }
    const changedHere = (rel: string) => meaning(rel, this.files.get(rel)) !== meaning(rel, this.base.get(rel)?.content)
    const anchorChange = changes.get(anchorRel)
    if (anchorChange && anchorChange.content === null) {
      const keep = this.ours(dir).some(changedHere)
      for (const rel of this.ours(dir)) {
        const v = changes.get(rel)
        if (keep) {
          if (v && v.content === null) this.setBase(rel, v) // edited here: the note goes up again
        } else {
          this.files.delete(rel)
          this.armed.delete(rel)
          this.base.delete(rel)
        }
      }
      if (!keep) {
        for (const [rel, v] of changes) if (v.content === null) this.setBase(rel, v)
        for (const rel of [...this.deletes]) if (dirOf(rel) === dir) this.deletes.delete(rel)
        return
      }
    } else if (!this.files.has(anchorRel) && !anchorChange) {
      return // pieces of a note that is being deleted, or on its way: its note.md decides
    }

    const kept = new Set<string>()
    const restored = new Set<string>()
    const knownSections = new Set([...this.base.keys()].filter((rel) => dirOf(rel) === dir && !isAnchor(rel)).map(nameOf))
    for (const [rel, v] of changes) {
      if (isAnchor(rel)) continue
      const base = this.base.get(rel)
      const local = this.files.get(rel) ?? null
      if (this.isSent(rel, v.content) && local !== v.content && (local !== null || this.deletes.has(rel))) {
        this.setBase(rel, v) // its own upload, whose answer was lost
        continue
      }
      this.setBase(rel, v)
      if (local === v.content) this.deletes.delete(rel)
      else if (local === null) {
        // Deleted here (and changed there: the edit wins), or new.
        if (this.deletes.delete(rel)) restored.add(nameOf(rel))
        this.files.set(rel, v.content as string)
      } else if (local === (base?.content ?? null)) {
        if (v.content === null) this.files.delete(rel)
        else this.files.set(rel, v.content)
        this.armed.delete(rel)
      } else if (v.content === null) kept.add(nameOf(rel)) // edited here: it goes up again
      else {
        const merged = nameOf(rel) === 'agent.md'
          ? mergeAgentDoc(base?.content ?? null, local, v.content)
          : mergeSectionText(base?.content ?? null, local, v.content, this.labels())
        this.files.set(rel, merged.content)
        kept.add(nameOf(rel))
      }
    }
    for (const rel of this.ours(dir)) if (!isAnchor(rel) && nameOf(rel) !== 'agent.md' && this.base.get(rel)?.content !== this.files.get(rel)) kept.add(nameOf(rel))
    kept.delete('agent.md')

    const local = this.files.get(anchorRel)
    const base = this.base.get(anchorRel)
    if (anchorChange && anchorChange.content !== null) {
      const remote = anchorChange.content
      this.setBase(anchorRel, anchorChange)
      if (local === undefined || local === remote) this.files.set(anchorRel, remote)
      else if (!this.isSent(anchorRel, remote)) {
        const baseText = base?.content ?? null
        const merged = mergeAnchors({
          local, remote,
          baseHash: baseText === null ? 'unknown' : hashForBase(anchorRel, baseText), baseContent: baseText,
          sectionFilesOnDisk: new Set(this.ours(dir).filter((r) => !isAnchor(r)).map(nameOf)),
          knownSectionFiles: knownSections,
          folderKeepsLocalChanges: kept.size > 0 || local !== baseText,
          keptLocalSectionFiles: kept,
          restoredRemoteSectionFiles: restored,
          nowIso: this.nowIso(),
        })
        if (merged.source === 'whole') this.copy(dir, this.ours(dir))
        this.files.set(anchorRel, merged.content)
      }
    } else if (local !== undefined && restored.size > 0 && base?.content) {
      this.files.set(anchorRel, relistAnchorSections(local, base.content, restored, this.nowIso()) ?? local)
    }
    this.dropPlainOfEncrypted(dir)
  }

  /** A note encrypted elsewhere keeps no plain section: one edited here goes to a note of its own. */
  private dropPlainOfEncrypted(dir: string): void {
    if (!/^encryption:/m.test(this.files.get(`${dir}/note.md`) ?? '')) return
    const plain = this.ours(dir).filter((rel) => !isAnchor(rel))
    const edited = plain.filter((rel) => nameOf(rel) !== 'agent.md' && this.base.get(rel)?.content !== this.files.get(rel))
    if (edited.length > 0) this.copy(dir, edited)
    for (const rel of plain) {
      this.files.delete(rel)
      this.armed.delete(rel)
      if (this.known(rel)) this.deletes.add(rel)
    }
  }

  private copy(dir: string, rels: string[]): void {
    const id = `cn${String(++this.conflictCopies).padStart(6, '0')}`
    const copyDir = `${dir.replace(/-[a-z0-9]{8}$/, '')}-copy-${id}`
    const anchor = this.files.get(`${dir}/note.md`) ?? ''
    for (const rel of rels) if (!isAnchor(rel) && nameOf(rel) !== 'agent.md') this.files.set(`${copyDir}/${nameOf(rel)}`, this.files.get(rel) as string)
    const listed = listedFiles(anchor)
    this.files.set(`${copyDir}/note.md`, editAnchor(anchor, (a) => {
      a.id = id
      a.title = `${a.title ?? ''} (copy)`
      if (listed === null && rels.some((r) => !isAnchor(r))) delete a.encryption
      if (!a.encryption) a.sections = rels.filter((r) => !isAnchor(r) && nameOf(r) !== 'agent.md').map((r) => ({ id: nameOf(r).replace(/\.md$/, ''), name: nameOf(r).replace(/\.md$/, ''), file: nameOf(r) }))
    }))
  }

  private labels() {
    const stamp = this.nowIso().slice(0, 16).replace('T', ' ')
    return {
      local: `⚠️ Sync conflict (${stamp}) — version from Phone:`,
      remote: '⚠️ Sync conflict — version already synced:',
      end: '⚠️ End of sync conflict',
    }
  }
}
