// Live catch-up of note files changed on disk by another process while the app
// runs (electron/liveCatchUpLogic.ts): which watcher events count, which files
// of a folder go up.
import { describe, it, expect } from 'vitest'
import {
  LIVE_CATCH_UP_MAX_RETRIES,
  canRetryLiveCatchUp,
  cliLeftoversToTakeOver,
  githubLiveCatchUpGate,
  liveCatchUpTarget,
  selectLiveCatchUpFiles,
} from '../../electron/liveCatchUpLogic'
import { hashForBase } from '../../electron/cloudSyncLogic'
import { gitBlobSha } from '../../electron/mirrorPlan'

describe('liveCatchUpTarget', () => {
  it('takes the .md files directly inside a note folder', () => {
    expect(liveCatchUpTarget('my-note-abc/note.md')).toEqual({ dir: 'my-note-abc', file: 'note.md' })
    expect(liveCatchUpTarget('my-note-abc/s1.md')).toEqual({ dir: 'my-note-abc', file: 's1.md' })
    expect(liveCatchUpTarget('my-note-abc/agent.md')).toEqual({ dir: 'my-note-abc', file: 'agent.md' })
  })

  it('ignores root files, the folder itself, temp files and deeper paths', () => {
    for (const rel of [
      'groups.json',
      'README.md',
      'my-note-abc',
      'my-note-abc/.agent.md.123.ab12.tmp',
      'my-note-abc/.hidden.md',
      'my-note-abc/image.png',
      'my-note-abc/sub/x.md',
      '.noteflow-format',
      'folder.with.dot/x.md',
    ]) {
      expect(liveCatchUpTarget(rel)).toBeNull()
    }
  })
})

describe('selectLiveCatchUpFiles', () => {
  const dir = 'n-1'
  const files = [
    { relPath: `${dir}/note.md`, content: 'anchor v2' },
    { relPath: `${dir}/s1.md`, content: '- [ ] task 🤖abc:running' },
    { relPath: `${dir}/s2.md`, content: 'untouched' },
    { relPath: `${dir}/agent.md`, content: '## abc\nreport' },
  ]
  // Cloud-style bases: hashForBase of the content this device last reconciled.
  const bases: Record<string, string> = {
    [`${dir}/note.md`]: hashForBase(`${dir}/note.md`, 'anchor v2'), // same as disk
    [`${dir}/s1.md`]: hashForBase(`${dir}/s1.md`, '- [ ] task 🤖abc:queued'), // differs
    [`${dir}/s2.md`]: hashForBase(`${dir}/s2.md`, 'older'), // differs, but not seen changing
  }
  const matchesBase = (rel: string, content: string) => (bases[rel] ? hashForBase(rel, content) === bases[rel] : null)

  it('uploads a seen file that differs from its base, and a seen base-less one (new agent.md)', () => {
    const changed = new Set(files.map((f) => f.relPath).filter((r) => r !== `${dir}/s2.md`))
    expect(selectLiveCatchUpFiles(files, changed, matchesBase)).toEqual([`${dir}/s1.md`, `${dir}/agent.md`])
  })

  it('never takes a file the watcher did not see change, whatever its base', () => {
    expect(selectLiveCatchUpFiles(files, new Set([`${dir}/note.md`]), matchesBase)).toEqual([])
    expect(selectLiveCatchUpFiles(files, new Set(), matchesBase)).toEqual([])
  })

  it('skips a seen file identical to its base (a pull echo, or already synced)', () => {
    expect(selectLiveCatchUpFiles(files, new Set([`${dir}/note.md`]), matchesBase)).toEqual([])
  })

  it('works with GitHub-style bases (blob shas)', () => {
    const shas: Record<string, string> = { [`${dir}/s1.md`]: gitBlobSha('- [ ] task 🤖abc:running') }
    const gh = (rel: string, content: string) => (shas[rel] ? gitBlobSha(content) === shas[rel] : null)
    const changed = new Set([`${dir}/s1.md`, `${dir}/agent.md`])
    expect(selectLiveCatchUpFiles(files, changed, gh)).toEqual([`${dir}/agent.md`])
  })
})

describe('githubLiveCatchUpGate', () => {
  it('waits for the first pull instead of dropping the change (an agent.md-only change would never go up)', () => {
    expect(githubLiveCatchUpGate('pending')).toBe('retry')
  })

  it('opens once the first pull landed, and stops polling when it failed', () => {
    expect(githubLiveCatchUpGate('ok')).toBe('open')
    expect(githubLiveCatchUpGate('failed')).toBe('skip')
  })
})

describe('canRetryLiveCatchUp', () => {
  it('re-arms a put-off pass a bounded number of times', () => {
    expect(canRetryLiveCatchUp(1)).toBe(true)
    expect(canRetryLiveCatchUp(LIVE_CATCH_UP_MAX_RETRIES)).toBe(true)
    expect(canRetryLiveCatchUp(LIVE_CATCH_UP_MAX_RETRIES + 1)).toBe(false)
  })
})

describe('cliLeftoversToTakeOver', () => {
  const disk: Record<string, string> = {
    'plan-a/s1.md': 'edited by the CLI',
    'plan-a/agent.md': 'a report',
    'plan-a/note.md': 'anchor with new stamps',
    'plan-a/s2.md': 'as synced',
    'busy-b/s1.md': 'being sent',
    'mine-c/s1.md': 'the app has it',
  }
  const io = (over: Partial<Parameters<typeof cliLeftoversToTakeOver>[1]> = {}): Parameters<typeof cliLeftoversToTakeOver>[1] => ({
    sending: (dir) => dir === 'busy-b',
    skip: (relPath) => relPath === 'mine-c/s1.md',
    read: (relPath) => disk[relPath] ?? null,
    matchesBase: (relPath) => (relPath === 'plan-a/s2.md' ? true : relPath === 'plan-a/agent.md' ? null : false),
    taken: new Map(),
    ...over,
  })
  const all = ['plan-a/s1.md', 'plan-a/agent.md', 'plan-a/note.md', 'plan-a/s2.md', 'busy-b/s1.md', 'mine-c/s1.md', 'plan-a/gone.md', 'groups.json']

  it('takes the note files that differ from their base (or have none), with their text', () => {
    expect(cliLeftoversToTakeOver(all, io())).toEqual([
      { relPath: 'plan-a/s1.md', content: 'edited by the CLI' },
      { relPath: 'plan-a/agent.md', content: 'a report' },
      { relPath: 'plan-a/note.md', content: 'anchor with new stamps' },
    ])
  })

  it('leaves a note a live command is sending, what the app sends itself, what is gone, what is at its base and the root JSONs', () => {
    const picked = cliLeftoversToTakeOver(all, io()).map((f) => f.relPath)
    for (const rel of ['busy-b/s1.md', 'mine-c/s1.md', 'plan-a/gone.md', 'plan-a/s2.md', 'groups.json']) expect(picked).not.toContain(rel)
  })

  it('does not take the same text twice (a Cloud note.md whose base cannot tell its stamps), but takes a newer one', () => {
    const taken = new Map([['plan-a/note.md', 'anchor with new stamps']])
    expect(cliLeftoversToTakeOver(['plan-a/note.md'], io({ taken }))).toEqual([])
    expect(cliLeftoversToTakeOver(['plan-a/note.md'], io({ taken: new Map([['plan-a/note.md', 'an older anchor']]) }))).toHaveLength(1)
  })
})
