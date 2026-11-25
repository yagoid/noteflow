// Simulated GitHub (REST v3, the endpoints the app, the CLI and the phone use).
//
// What it keeps of the real service:
//   - contents API: GET answers the blob sha; PUT needs the current sha (409
//     "is at X but expected Y" on an old one, 422 when it is missing), one
//     commit per PUT / DELETE;
//   - git objects are immutable: every blob the repo ever held stays readable
//     by sha (git/blobs), which is what a three-way merge asks for its base;
//   - git/trees?recursive=1 lists the head; git/ref/heads/<branch> answers the
//     head commit with an ETag and 304 to If-None-Match;
//   - commits?path= answers the last commit of a path with the server's date;
//   - LAGGING reads: a read can be served from the commit before the last one
//     (the request's decision 'stale'), as GitHub's listings do right after a
//     write. Writes always see the head.
// What it does not: rate limits, trees over the truncation limit, files over
// 1 MB, branches, auth errors, secondary indexes other than the ones above.
import { createHash } from 'node:crypto'
import type { NetRequest, NetResponse } from './world'

export const OWNER = 'me'
export const REPO = 'notes'
const BASE = `/repos/${OWNER}/${REPO}`

export function gitBlobSha(content: string): string {
  const body = Buffer.from(content, 'utf-8')
  return createHash('sha1').update(`blob ${body.length}\0`, 'utf-8').update(body).digest('hex')
}

interface Commit {
  n: number
  path: string
  date: string
  files: Map<string, string>
}

export class FakeGithub {
  files = new Map<string, string>()
  blobs = new Map<string, string>()
  /** Oldest first; commit 0 is the empty repo. */
  commits: Commit[] = [{ n: 0, path: '', date: new Date(0).toISOString(), files: new Map() }]
  /** Every mutation that reached the repo: `PUT path` / `DELETE path`. */
  mutations: string[] = []

  constructor(private readonly clock: () => number) {
    this.seed('.noteflow-format', '2\n')
  }

  /** Writes a file as "somebody else's commit" (also the harness' own setup). */
  seed(rel: string, content: string): void {
    this.files.set(rel, content)
    this.blobs.set(gitBlobSha(content), content)
    this.commit(rel)
  }

  remove(rel: string): void {
    this.files.delete(rel)
    this.commit(rel)
  }

  private commit(rel: string): void {
    this.commits.push({ n: this.commits.length, path: rel, date: new Date(this.clock()).toISOString(), files: new Map(this.files) })
  }

  private headSha(): string {
    return createHash('sha1').update(`commit ${this.commits.length - 1}`).digest('hex')
  }

  handle(req: NetRequest, stale: boolean): NetResponse {
    const res = this.answer(req, stale)
    return { ...res, headers: { date: new Date(this.clock()).toUTCString(), ...(res.headers ?? {}) } }
  }

  private answer(req: NetRequest, stale: boolean): NetResponse {
    const u = new URL(req.path, 'https://api.github.com')
    const p = u.pathname
    const method = req.method
    const body = req.body as Record<string, unknown> | undefined
    // A lagging read sees the repo one commit back.
    const view = stale && this.commits.length > 1 ? this.commits[this.commits.length - 2].files : this.files
    if (method === 'GET' && p === BASE) return ok({ id: 7, default_branch: 'main', private: true })
    if (method === 'GET' && p === '/user') return ok({ login: OWNER })
    if (method === 'GET' && p === `${BASE}/git/ref/heads/main`) {
      const sha = this.headSha()
      const etag = `"${sha}"`
      const seen = req.headers?.['If-None-Match'] ?? req.headers?.['if-none-match']
      if (seen === etag) return { status: 304, json: null, headers: { etag } }
      return { status: 200, json: { object: { sha } }, headers: { etag } }
    }
    if (method === 'GET' && p.startsWith(`${BASE}/git/trees/`)) {
      return ok({ sha: this.headSha(), truncated: false, tree: [...view].map(([path, c]) => ({ path, type: 'blob', sha: gitBlobSha(c), size: Buffer.byteLength(c) })) })
    }
    if (method === 'GET' && p.startsWith(`${BASE}/git/blobs/`)) {
      const sha = p.slice(`${BASE}/git/blobs/`.length)
      const c = this.blobs.get(sha)
      if (c === undefined) return notFound()
      return ok({ sha, size: Buffer.byteLength(c), encoding: 'base64', content: Buffer.from(c).toString('base64') })
    }
    if (method === 'GET' && p === `${BASE}/commits`) {
      const rel = u.searchParams.get('path')
      const last = [...this.commits].reverse().find((c) => c.path === rel)
      return ok(last ? [{ sha: `c${last.n}`, commit: { committer: { date: last.date } } }] : [])
    }
    const prefix = `${BASE}/contents/`
    if (!p.startsWith(prefix)) return notFound(`unexpected ${method} ${p}`)
    const rel = p.slice(prefix.length).split('/').map(decodeURIComponent).join('/')
    if (method === 'GET') {
      const c = view.get(rel)
      if (c === undefined) return notFound()
      return ok({ sha: gitBlobSha(c), size: Buffer.byteLength(c), encoding: 'base64', content: Buffer.from(c).toString('base64') })
    }
    const current = this.files.get(rel)
    const curSha = current === undefined ? undefined : gitBlobSha(current)
    if (method === 'PUT') {
      const sha = body?.sha as string | undefined
      if (current !== undefined && !sha) return { status: 422, json: { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' } }
      if (current !== undefined && sha !== curSha) return { status: 409, json: { message: `${rel} does not match ${String(sha)}` } }
      if (current === undefined && sha) return { status: 409, json: { message: `${rel} does not match ${sha}` } }
      const content = Buffer.from(String(body?.content ?? ''), 'base64').toString('utf-8')
      this.files.set(rel, content)
      this.blobs.set(gitBlobSha(content), content)
      this.commit(rel)
      this.mutations.push(`PUT ${rel}`)
      return { status: current === undefined ? 201 : 200, json: { content: { sha: gitBlobSha(content) }, commit: { sha: this.headSha() } } }
    }
    if (method === 'DELETE') {
      if (current === undefined) return notFound()
      if (body?.sha !== curSha) return { status: 409, json: { message: `${rel} does not match ${String(body?.sha)}` } }
      this.files.delete(rel)
      this.commit(rel)
      this.mutations.push(`DELETE ${rel}`)
      return ok({ commit: { sha: this.headSha() } })
    }
    return notFound(`unexpected ${method} ${p}`)
  }
}

const ok = (json: unknown): NetResponse => ({ status: 200, json })
const notFound = (message = 'Not Found'): NetResponse => ({ status: 404, json: { message } })
