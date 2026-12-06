// GitHub pull of root metadata (electron/githubMetadata.ts): a file this device
// already reconciled keeps the historical "remote wins"; one it never
// reconciled with the repo (first connect, lost sync-state.json) used to be
// overwritten too — losing every local group/folder/template the repo didn't
// know. Now it follows Cloud's first-pull rule (backup + union by id) and the
// result is uploaded. Plus parity with the CLI's mirror (cli/noteflow.js).
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { METADATA_DEFER_PULLS, planCloudMetadataRow, planGithubMetadataPull } from '../../electron/githubMetadata'
import { hashForBase } from '../../electron/cloudSyncLogic'

const require = createRequire(import.meta.url)
const cli = require('../../cli/noteflow.js')

const json = (v: unknown) => JSON.stringify(v, null, 2)
const LOCAL_GROUPS = json([{ id: 'qa', name: 'QA-Grupo' }, { id: 'shared', name: 'Shared (local)' }])
const REMOTE_GROUPS = json([{ id: 'work', name: 'Work' }, { id: 'shared', name: 'Shared (remote)' }])

describe('planGithubMetadataPull — never reconciled (no cached sha)', () => {
  const first = { reconciled: false }

  it('id-keyed arrays are united (remote wins a shared id), backed up and pushed', () => {
    const d = planGithubMetadataPull('groups.json', LOCAL_GROUPS, REMOTE_GROUPS, first)
    expect(d).toEqual({
      action: 'write',
      content: json([{ id: 'work', name: 'Work' }, { id: 'shared', name: 'Shared (remote)' }, { id: 'qa', name: 'QA-Grupo' }]),
      backup: true,
      merged: true,
      push: true,
    })
  })

  it('folders.json and templates.json merge too (the QA case: remote templates = [])', () => {
    const folders = planGithubMetadataPull('folders.json', json([{ id: 'f1', name: 'QA-Carpeta', groupId: 'qa' }]), '[]', first)
    expect(folders).toEqual({ action: 'keep', push: true }) // union = the local file: nothing to write, the repo lacks it
    const templates = planGithubMetadataPull('templates.json', json([{ id: 't1', name: 'QA-Plantilla' }]), json([{ id: 't2', name: 'Other' }]), first)
    expect(templates.action).toBe('write')
    if (templates.action !== 'write') return
    expect(JSON.parse(templates.content).map((t: { id: string }) => t.id)).toEqual(['t2', 't1'])
    expect(templates.push).toBe(true)
  })

  it('remote already contains everything local has → takes the remote, nothing to push', () => {
    const local = json([{ id: 'shared', name: 'Shared (local)' }])
    const d = planGithubMetadataPull('groups.json', local, REMOTE_GROUPS, first)
    expect(d).toEqual({ action: 'write', content: REMOTE_GROUPS, backup: true, merged: true, push: false })
  })

  it('identical → keep, no push', () => {
    expect(planGithubMetadataPull('groups.json', REMOTE_GROUPS, REMOTE_GROUPS, first)).toEqual({ action: 'keep', push: false })
  })

  it('no local file → the remote, without backup or push (as before)', () => {
    expect(planGithubMetadataPull('groups.json', null, REMOTE_GROUPS, first)).toEqual({
      action: 'write', content: REMOTE_GROUPS, backup: false, merged: false, push: false,
    })
  })

  it('files that are not id arrays (ui-settings, note-order, section-colors) take the remote, local backed up', () => {
    for (const f of ['ui-settings.json', 'note-order.json', 'section-colors.json']) {
      expect(planGithubMetadataPull(f, '{"a":1}', '{"b":2}', first)).toEqual({
        action: 'write', content: '{"b":2}', backup: true, merged: false, push: false,
      })
    }
  })

  it('a malformed side can not be merged → remote wins, but the local file is backed up', () => {
    expect(planGithubMetadataPull('groups.json', 'not json', REMOTE_GROUPS, first)).toEqual({
      action: 'write', content: REMOTE_GROUPS, backup: true, merged: false, push: false,
    })
  })
})

describe('planGithubMetadataPull — reconciled before (steady state, unchanged behaviour)', () => {
  const steady = { reconciled: true }

  it('remote wins, no merge, no backup, no push', () => {
    expect(planGithubMetadataPull('groups.json', LOCAL_GROUPS, REMOTE_GROUPS, steady)).toEqual({
      action: 'write', content: REMOTE_GROUPS, backup: false, merged: false, push: false,
    })
  })

  it('identical → keep', () => {
    expect(planGithubMetadataPull('groups.json', REMOTE_GROUPS, REMOTE_GROUPS, steady)).toEqual({ action: 'keep', push: false })
  })
})

describe('CLI parity (cli/noteflow.js planGithubMetadataPull)', () => {
  it('same decision on every branch', () => {
    const files = ['groups.json', 'folders.json', 'templates.json', 'note-order.json', 'ui-settings.json']
    const locals = [LOCAL_GROUPS, null, 'garbage', REMOTE_GROUPS, '[]', json([{ id: 'shared', name: 'x' }])]
    const remotes = [REMOTE_GROUPS, '[]', LOCAL_GROUPS]
    for (const f of files) {
      for (const l of locals) {
        for (const r of remotes) {
          for (const reconciled of [false, true]) {
            expect(cli.planGithubMetadataPull(f, l, r, { reconciled })).toEqual(planGithubMetadataPull(f, l, r, { reconciled }))
          }
        }
      }
    }
  })
})

describe('planCloudMetadataRow (NoteFlow Cloud: the same rules, from the base of the store)', () => {
  const BASE = json([{ id: 'work', name: 'Work' }])
  const base = { seq: 5, hash: hashForBase('groups.json', BASE) }
  const row = (content: string, seq: number | null = 7) => ({ seq, content })
  const opts = { base, baseContent: BASE, pending: false, own: false }

  it('a row not newer than the base is left (an own upload read again); a missing file takes it back', () => {
    expect(planCloudMetadataRow('groups.json', LOCAL_GROUPS, row(REMOTE_GROUPS, 5), opts)).toEqual({ action: 'skip' })
    expect(planCloudMetadataRow('groups.json', LOCAL_GROUPS, row(REMOTE_GROUPS, 3), opts)).toEqual({ action: 'skip' })
    expect(planCloudMetadataRow('groups.json', null, row(BASE, 5), opts)).toMatchObject({ action: 'write', content: BASE, push: false })
  })

  it('the disk holds the row, or this disk sent it: adopted (pushed when the disk holds more)', () => {
    expect(planCloudMetadataRow('groups.json', REMOTE_GROUPS, row(REMOTE_GROUPS), opts)).toEqual({ action: 'adopt', push: false })
    expect(planCloudMetadataRow('groups.json', LOCAL_GROUPS, row(REMOTE_GROUPS), { ...opts, own: true })).toEqual({ action: 'adopt', push: true })
  })

  it('edited here and there: merged against the base — a removal stays removed, both additions stay', () => {
    const local = json([{ id: 'mine', name: 'Mine' }]) // removed work, added mine
    const remote = json([{ id: 'work', name: 'Work' }, { id: 'theirs', name: 'Theirs' }])
    const d = planCloudMetadataRow('groups.json', local, row(remote), opts)
    expect(d.action === 'write' && JSON.parse(d.content).map((g: { id: string }) => g.id)).toEqual(['theirs', 'mine'])
    expect(d).toMatchObject({ merged: true, push: true, backup: true })
    // Only there: taken as it is.
    expect(planCloudMetadataRow('groups.json', BASE, row(remote), opts)).toEqual({ action: 'write', content: remote, backup: false, merged: false, push: false })
  })

  it('no base: the first-reconcile rule; with an upload pending, both united', () => {
    const none = { ...opts, base: null, baseContent: null }
    expect(planCloudMetadataRow('groups.json', LOCAL_GROUPS, row(REMOTE_GROUPS), none)).toEqual(planGithubMetadataPull('groups.json', LOCAL_GROUPS, REMOTE_GROUPS, { reconciled: false }))
    expect(planCloudMetadataRow('note-order.json', '{"a":1}', row('{"b":2}'), none)).toMatchObject({ action: 'write', content: '{"b":2}', backup: true })
    const pending = planCloudMetadataRow('note-order.json', '{"a":1}', row('{"b":2}'), { ...none, pending: true })
    expect(pending.action === 'write' && JSON.parse(pending.content)).toEqual({ a: 1, b: 2 })
  })

  // An edit made before this disk had bases (an upgrade, or the store lost with the
  // journal kept), or over a base whose text is not trusted: where it clashes with
  // the remote, the edit here wins — it is the one not sent yet (review P1, 1), and
  // the remote version is kept in the backups (2nd review, B).
  it('no base and an upload pending: on a clash the local edit wins (the remote backed up), the rest united', () => {
    const none = { ...opts, base: null, baseContent: null, pending: true }
    const renamed = json([{ id: 'work', name: 'Renamed offline' }])
    expect(planCloudMetadataRow('groups.json', renamed, row(json([{ id: 'work', name: 'Work' }])), none)).toEqual({ action: 'keep', push: true, backupRemote: true })
    const both = planCloudMetadataRow('groups.json', renamed, row(json([{ id: 'work', name: 'Work' }, { id: 'new', name: 'New there' }])), none)
    expect(both.action === 'write' && JSON.parse(both.content)).toEqual([{ id: 'work', name: 'Renamed offline' }, { id: 'new', name: 'New there' }])
    expect(both).toMatchObject({ push: true, backup: true, backupRemote: true })
    expect(planCloudMetadataRow('section-colors.json', json({ todo: '#f00' }), row(json({ todo: '#0f0' })), none)).toEqual({ action: 'keep', push: true, backupRemote: true })
    expect(planCloudMetadataRow('note-order.json', json({ a: ['y', 'x'] }), row(json({ a: ['x', 'y'] })), none)).toEqual({ action: 'keep', push: true, backupRemote: true })
    const colors = planCloudMetadataRow('section-colors.json', json({ todo: '#f00' }), row(json({ todo: '#0f0', done: '#00f' })), none)
    expect(colors.action === 'write' && JSON.parse(colors.content)).toEqual({ todo: '#f00', done: '#00f' })
    // Nothing clashes (only additions): nothing of the remote is lost, no copy of it.
    const added = planCloudMetadataRow('groups.json', renamed, row(json([{ id: 'other', name: 'Other' }])), none)
    expect(added).toMatchObject({ action: 'write', push: true })
    expect('backupRemote' in added).toBe(false)
    // GitHub, the same rule: edited here, an upload pending, the base's text gone.
    expect(planGithubMetadataPull('groups.json', renamed, json([{ id: 'work', name: 'Other there' }]), { reconciled: true, edited: true, base: null })).toEqual({ action: 'keep', push: true, backupRemote: true })
  })

  // 2nd review, A (R9): a base read from the store's copy is older than the disk — a
  // difference from it is not an edit here. Its text merges (it never authorizes a
  // removal or an overwrite of what came after it); without its text: deferred.
  it('a base from the store\'s copy: merged against its text; without it, deferred (I5); nothing pending', () => {
    const bOld = json([{ id: 'a', name: 'A' }, { id: 'y', name: 'Y' }, { id: 'z', name: 'Z' }])
    const disk = json([{ id: 'a', name: 'A' }, { id: 'y', name: 'Y' }, { id: 'z', name: 'Z' }, { id: 'n', name: 'N' }])
    const there = json([{ id: 'a', name: 'A' }, { id: 'z', name: 'Z2' }, { id: 'n', name: 'N' }])
    const old = { seq: 3, hash: hashForBase('groups.json', bOld) }
    const merged = planCloudMetadataRow('groups.json', disk, row(there, 9), { base: old, baseContent: bOld, pending: false, own: false, restored: true })
    const ids = merged.action === 'write' ? JSON.parse(merged.content) : merged.action === 'keep' ? JSON.parse(disk) : null
    expect(ids).toEqual(JSON.parse(there)) // y stays deleted, z is "Z2"
    expect(planCloudMetadataRow('groups.json', disk, row(there, 9), { base: old, baseContent: null, pending: false, own: false, restored: true })).toEqual({ action: 'defer' })
    // Not restored and the text gone: the no-base rule (union, the remote winning a clash), never the local edit.
    expect(planCloudMetadataRow('groups.json', disk, row(there, 9), { base: old, baseContent: null, pending: false, own: false }))
      .toEqual({ ...planGithubMetadataPull('groups.json', disk, there, { reconciled: false }), backupRemote: true })
    // An upload really pending here: the local edit wins the clash, the remote backed up.
    expect(planCloudMetadataRow('groups.json', disk, row(there, 9), { base: old, baseContent: null, pending: true, own: false, restored: true }))
      .toMatchObject({ push: true, backupRemote: true })
    // Not edited here (the disk is the base): the remote, as always.
    expect(planCloudMetadataRow('groups.json', bOld, row(there, 9), { base: old, baseContent: null, pending: false, own: false, restored: true }))
      .toMatchObject({ action: 'write', content: there, push: false })
  })

  // 3rd review, 1: never deferred for ever.
  it(`deferred at most ${METADATA_DEFER_PULLS} pulls; then the no-base rule, both versions backed up`, () => {
    expect(METADATA_DEFER_PULLS).toBe(3)
    expect(cli.METADATA_DEFER_PULLS).toBe(METADATA_DEFER_PULLS)
    const bOld = json([{ id: 'a', name: 'A' }, { id: 'y', name: 'Y' }])
    const disk = json([{ id: 'a', name: 'A' }, { id: 'y', name: 'Y' }, { id: 'n', name: 'N' }])
    const there = json([{ id: 'a', name: 'A there' }, { id: 'y', name: 'Y' }])
    const o = { base: { seq: 3, hash: hashForBase('groups.json', bOld) }, baseContent: null, pending: false, own: false, restored: true }
    for (let d = 0; d < METADATA_DEFER_PULLS; d++) expect(planCloudMetadataRow('groups.json', disk, row(there, 9), { ...o, deferrals: d })).toEqual({ action: 'defer' })
    const after = planCloudMetadataRow('groups.json', disk, row(there, 9), { ...o, deferrals: METADATA_DEFER_PULLS })
    expect(after).toEqual({ ...planGithubMetadataPull('groups.json', disk, there, { reconciled: false }), backupRemote: true })
    expect(after.action === 'write' && JSON.parse(after.content).map((g: { name: string }) => g.name)).toEqual(['A there', 'Y', 'N'])
  })

  // 3rd review, 2: entries with no `order` field (templates, snippets) have their place in the array:
  // a reorder there that the local edit's order wins over is a clash too — copied.
  it('a remote reorder lost to the local order is backed up (templates.json, snippets.json)', () => {
    const pending = { base: null, baseContent: null, pending: true, own: false }
    const local = json([{ id: 't1', name: 'Uno local' }, { id: 't2', name: 'Dos' }])
    const reorderedThere = json([{ id: 't2', name: 'Dos' }, { id: 't1', name: 'Uno' }])
    for (const f of ['templates.json', 'snippets.json']) {
      const d = planCloudMetadataRow(f, local, row(reorderedThere), pending)
      expect(d).toMatchObject({ backupRemote: true })
      expect(cli.planCloudMetadataRow(f, local, row(reorderedThere), pending)).toEqual(d)
    }
    // Only a reorder, nothing else: still copied (the local order wins).
    expect(planCloudMetadataRow('templates.json', json([{ id: 't1' }, { id: 't2' }]), row(json([{ id: 't2' }, { id: 't1' }])), pending)).toMatchObject({ backupRemote: true })
    // Same order, only additions: nothing of the remote is lost, no copy.
    const added = planCloudMetadataRow('templates.json', json([{ id: 't1' }, { id: 't2' }]), row(json([{ id: 't1' }, { id: 't2' }, { id: 't3' }])), pending)
    expect('backupRemote' in added).toBe(false)
  })

  it('same decision in the CLI', () => {
    const clash = json([{ id: 'work', name: 'Renamed' }, { id: 'mine', name: 'Mine' }])
    const locals = [LOCAL_GROUPS, REMOTE_GROUPS, BASE, null, 'garbage', '[]', clash, json({ a: ['y', 'x'], c: '#f00' })]
    for (const f of ['groups.json', 'note-order.json', 'section-colors.json']) {
      for (const local of locals) {
        for (const content of [REMOTE_GROUPS, BASE, '[]', '{}', json([{ id: 'work', name: 'There' }]), json({ a: ['x', 'y', 'z'], c: '#0f0' })]) {
          for (const seq of [3, 5, 7, null]) {
            for (const o of [opts, { ...opts, baseContent: null }, { ...opts, baseContent: null, restored: true }, { ...opts, baseContent: null, restored: true, deferrals: METADATA_DEFER_PULLS }, { ...opts, restored: true }, { ...opts, baseContent: null, pending: true },
              { ...opts, base: null, baseContent: null }, { ...opts, base: null, baseContent: null, pending: true }, { ...opts, own: true }]) {
              expect(cli.planCloudMetadataRow(f, local, { seq, content }, o)).toEqual(planCloudMetadataRow(f, local, { seq, content }, o))
            }
          }
        }
      }
    }
  })
})

// ui-settings.json is not an id array (isMergeableMetadata false): no base → the
// remote wins (local backed up); with a base, both edits are merged key by key
// (mergeMetadata's object merge) — the synced agent-tasks switch included.
describe('ui-settings.json: agentTasks.enabled merges per key, like editor', () => {
  const BASE = json({ editor: { fontSize: 14 } })
  const LOCAL = json({ editor: { fontSize: 14 }, agentTasks: { enabled: true } }) // switched on here
  const REMOTE = json({ editor: { fontSize: 18 } }) // font size changed on the other device
  const both = { editor: { fontSize: 18 }, agentTasks: { enabled: true } }

  it('GitHub, reconciled and edited on both sides: both changes kept, the result goes up', () => {
    const d = planGithubMetadataPull('ui-settings.json', LOCAL, REMOTE, { reconciled: true, edited: true, base: BASE })
    expect(d.action === 'write' && JSON.parse(d.content)).toEqual(both)
    expect(d).toMatchObject({ merged: true, push: true })
  })

  it('NoteFlow Cloud, from the base of the store: the same merge', () => {
    const base = { seq: 5, hash: hashForBase('ui-settings.json', BASE) }
    const d = planCloudMetadataRow('ui-settings.json', LOCAL, { seq: 7, content: REMOTE }, { base, baseContent: BASE, pending: true, own: false })
    expect(d.action === 'write' && JSON.parse(d.content)).toEqual(both)
    expect(d).toMatchObject({ push: true })
  })

  it('a clash on the switch with a known base: the remote value wins (no device overrides another by seeding)', () => {
    const remoteOff = json({ editor: { fontSize: 14 }, agentTasks: { enabled: false } })
    const d = planGithubMetadataPull('ui-settings.json', LOCAL, remoteOff, { reconciled: true, edited: true, base: BASE })
    expect(d.action === 'write' && JSON.parse(d.content)).toEqual({ editor: { fontSize: 14 }, agentTasks: { enabled: false } })
  })

  it('first reconcile (no base): the remote file wins as a whole, the local one is backed up', () => {
    expect(planGithubMetadataPull('ui-settings.json', LOCAL, REMOTE, { reconciled: false })).toEqual({
      action: 'write', content: REMOTE, backup: true, merged: false, push: false,
    })
  })
})
