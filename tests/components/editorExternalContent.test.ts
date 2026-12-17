// @vitest-environment happy-dom
// External content reaching a section that is being edited, on the REAL editors (NoteEditor
// and StickyApp, Markdown and text mode, TipTap) over the real notes store and its write
// queue (tests/helpers/liveNote.ts): an agent's or the CLI's write, another window's, before
// and after the debounced save, with a save in flight or queued. One merge for all of it
// (electron/sectionMerge.ts), the caret where it was, undo as ever, and nothing the app
// writes ever takes another process's text off the disk.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act } from 'react'
import { load, save } from '../helpers/editorPipeline'
import { decryptSections } from '../../src/lib/cryptoUtils'
import { useNotesStore } from '../../src/stores/notesStore'
import { insertFormula } from '../../src/components/Editor/MathEditing'
import { openLiveNote, type LiveNote, type Pane } from '../helpers/liveNote'

const R = '🤖'
const MODES = ['rich', 'raw', 'sticky', 'stickyRaw'] as const
type Mode = (typeof MODES)[number]
const isRaw = (mode: string) => /raw/i.test(mode)
const marks = (t: string) => t.split('\n').filter((l) => /^>\s*⚠/u.test(l)).length
const ids = (t: string) => [...t.matchAll(/🤖([a-z0-9]{5}):/gu)].map((m) => m[1])
const text = (...lines: string[]) => lines.join('\n')

let live: LiveNote
let error: ReturnType<typeof vi.spyOn>

async function open(mode: string, content: string): Promise<Pane> {
  live = await openLiveNote([{ id: 'a', name: 'Today', content, ...(isRaw(mode) ? { isRawMode: true } : {}) }, { id: 'b', name: 'Later', content: 'rice' }])
  return mode.startsWith('sticky') ? live.sticky('a') : live.pane('a')
}

/** Types `add` right after `after` (its first occurrence), in either kind of editor. */
async function type(pane: Pane, after: string, add: string): Promise<void> {
  if (pane.host.querySelector('.ProseMirror')) return pane.type(after, add)
  const value = pane.textarea().value
  const at = value.indexOf(after) + after.length
  if (at < after.length) throw new Error(`"${after}" is not in the text`)
  return pane.input(value.slice(0, at) + add + value.slice(at), at + add.length)
}

async function tickTask(pane: Pane, task: string): Promise<void> {
  if (pane.host.querySelector('.ProseMirror')) return pane.tick(task)
  return pane.input(pane.textarea().value.replace(`- [ ] ${task}`, `- [x] ${task}`))
}

/** The text right before the caret. */
function beforeCaret(pane: Pane, length: number): string {
  if (!pane.host.querySelector('.ProseMirror')) {
    const area = pane.textarea()
    return area.value.slice(Math.max(0, area.selectionStart - length), area.selectionStart)
  }
  const { state } = pane.editor()
  return state.doc.textBetween(Math.max(0, state.selection.from - length), state.selection.from, '\n')
}

beforeEach(() => {
  vi.useFakeTimers()
  // TipTap mounts its React node views with flushSync from the effect that applies the content.
  error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
})

afterEach(async () => {
  await live.unmount()
  error.mockRestore()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const TASKS = text('- [ ] alpha first', `- [ ] beta second ${R}k3f9a:queued`, '- [ ] gamma third')

describe.each(MODES)('%s', (mode: Mode) => {
  // `at`: when the agent writes after the keystroke. 0–200 ms: the window hears of it before
  // the save (merged in the editor); 380 ms: the save is refused by main first (rebased).
  for (const at of [0, 100, 380]) {
    it(`ticking a task while its agent changes its state (${at} ms later): one line, both, no marks`, async () => {
      const pane = await open(mode, TASKS)
      await tickTask(pane, 'beta second')
      await live.tick(at)
      live.external('a', (c) => c.replace('k3f9a:queued', 'k3f9a:running'))
      await live.settle()
      const expected = text('- [ ] alpha first', `- [x] beta second ${R}k3f9a:running`, '- [ ] gamma third')
      // (The note editor moves a checked task to the end of its list: same lines.)
      expect(live.content().split('\n').sort()).toEqual(expected.split('\n').sort())
      expect(pane.text()).toBe(live.content())
      expect(live.stored()).toBe(live.content())
    })

    it(`editing a task's text while its agent changes its state (${at} ms later): one line, both, no marks`, async () => {
      const pane = await open(mode, TASKS)
      await type(pane, 'beta second', ' retouched')
      await live.tick(at)
      live.external('a', (c) => c.replace('k3f9a:queued', 'k3f9a:review'))
      await live.settle()
      expect(live.content()).toBe(text('- [ ] alpha first', `- [ ] beta second retouched ${R}k3f9a:review`, '- [ ] gamma third'))
      expect(pane.text()).toBe(live.content())
    })

    it(`the same words written differently on both sides (${at} ms later): one ⚠️ block, nothing lost, the caret in its line`, async () => {
      const pane = await open(mode, 'intro\n\nfoo line\n\nend')
      await type(pane, 'foo line', ' mine')
      await live.tick(at)
      live.external('a', (c) => c.replace('foo line', 'foo line theirs'))
      await live.tick(700)
      expect(beforeCaret(pane, 13)).toBe('foo line mine')
      // Typing goes on in the user's own version.
      await type(pane, 'foo line mine', '!')
      await live.settle()
      expect(marks(live.content())).toBe(3)
      expect(live.content()).toContain('foo line theirs')
      expect(live.content()).toContain('foo line mine!')
      expect(live.content().match(/foo line/g)).toHaveLength(2)
      expect(pane.text()).toBe(live.content())
    })
  }

  it('typing letter by letter while contents keep arriving on the same line: one block, not several nor nested', async () => {
    const pane = await open(mode, 'intro\n\nfoo line\n\nend')
    let mine = 'foo line'
    for (let i = 0; i < 24; i++) {
      await type(pane, mine, 'abcdefghijklmnopqrstuvwxyz'[i])
      mine += 'abcdefghijklmnopqrstuvwxyz'[i]
      if (i === 4) live.external('a', (c) => c.replace(/^foo line.*$/m, 'foo line T4'))
      if (i === 9 || i === 13 || i === 20) live.external('a', (c) => c.replace(/T\d+/, `T${i}`))
      await live.tick(i % 5 === 0 ? 450 : 90)
      expect(marks(pane.text()) % 3).toBe(0)
      expect(marks(pane.text())).toBeLessThanOrEqual(3)
      expect(beforeCaret(pane, mine.length)).toBe(mine)
    }
    await live.settle()
    expect(marks(live.content())).toBe(3)
    expect(live.content().split('\n').filter((l) => l.startsWith('foo line'))).toEqual(expect.arrayContaining([mine, 'foo line T20']))
    expect(live.content().match(/^foo line/gm)).toHaveLength(2)
    expect(pane.text()).toBe(live.content())
  })

  it('contents arriving on other lines while typing: no block, the caret does not move', async () => {
    const pane = await open(mode, text(TASKS, '', 'prose here', '', 'end'))
    let mine = 'prose here'
    for (let i = 0; i < 12; i++) {
      await type(pane, mine, 'z')
      mine += 'z'
      if (i % 3 === 1) live.external('a', (c) => `- [ ] task ${i} of the agent\n${c}`)
      if (i === 5) live.external('a', (c) => c.replace('k3f9a:queued', 'k3f9a:running'))
      await live.tick(130)
      expect(beforeCaret(pane, mine.length)).toBe(mine)
    }
    await live.settle()
    expect(marks(live.content())).toBe(0)
    expect(live.content()).toContain(mine)
    expect(live.content()).toContain('k3f9a:running')
    expect(live.content().match(/of the agent/g)).toHaveLength(4)
    expect(pane.text()).toBe(live.content())
  })

  it('a write queued behind a slow one never puts the old text over what arrived meanwhile', async () => {
    const dropped: string[] = []
    const pane = await open(mode, text(TASKS, '', 'prose here'))
    live.onWrite = (before, after) => { if (before.includes('running') && !after.includes('running')) dropped.push(after) }
    live.writeMs = 900
    await type(pane, 'prose here', ' one')
    await live.tick(650) // the first save is on its way
    await type(pane, 'prose here one', ' two')
    await live.tick(650) // the second one waits behind it
    live.external('a', (c) => c.replace('k3f9a:queued', 'k3f9a:running'))
    await live.settle()
    await live.settle()
    expect(dropped).toEqual([])
    expect(live.content()).toContain('k3f9a:running')
    expect(live.content()).toContain('prose here one two')
    expect(pane.text()).toBe(live.content())
  })

  it('closed (or another section shown) with that save still queued: the same', async () => {
    const pane = await open(mode, text(TASKS, '', 'prose here'))
    live.writeMs = 900
    await type(pane, 'prose here', ' one')
    await live.tick(650)
    await type(pane, 'prose here one', ' two')
    await live.tick(650)
    live.external('a', (c) => c.replace('k3f9a:queued', 'k3f9a:running'))
    await pane.close()
    await live.settle()
    await live.settle()
    expect(live.content()).toContain('k3f9a:running')
    expect(live.content()).toContain('prose here one two')
  })

  it('a marker set and taken back, exactly as it was: the editor follows, its next save does not bring it back', async () => {
    const pane = await open(mode, text('- [ ] alpha first', '- [ ] beta second', '', 'prose here'))
    await type(pane, 'prose here', '!')
    await live.settle()
    const before = live.content()
    live.external('a', (c) => c.replace('beta second', `beta second ${R}k3f9a:queued`))
    await live.settle()
    expect(pane.text()).toContain('k3f9a')
    live.external('a', () => before)
    await live.settle()
    expect(pane.text()).toBe(before)
    await type(pane, 'prose here!', '!')
    await live.settle()
    expect(live.content()).toBe(before.replace('here!', 'here!!'))
  })
})

describe.each(MODES)('%s: the section goes away', (mode: Mode) => {
  it('deleted by another process with an edit waiting on its debounce: the edit brings it back', async () => {
    const pane = await open(mode, 'prose here')
    await type(pane, 'prose here', ' and more')
    live.externalSections((list) => list.filter((x) => x.id !== 'a'))
    await live.settle()
    expect(live.content('a')).toBe('prose here and more')
    expect(live.content('b')).toBe('rice')
  })

  it('deleted by another process with something typed and taken back: it stays deleted', async () => {
    const pane = await open(mode, '* prose here')
    await type(pane, 'prose here', 'x')
    if (isRaw(mode)) await pane.input('* prose here')
    else await act(async () => { pane.editor().commands.undo() })
    live.externalSections((list) => list.filter((x) => x.id !== 'a'))
    await live.settle()
    expect(live.storedIds()).toEqual(['b'])
    expect(Object.keys(live.disk).sort()).toEqual(['b.md', 'note.md'])
  })
})

describe('text mode, another section shown', () => {
  it('the save of the section left behind still merges with what reached it meanwhile', async () => {
    const pane = await open('raw', 'prose here\n\nend')
    await type(pane, 'prose here', ' mine')
    await act(async () => { window.dispatchEvent(new CustomEvent('noteflow:request-section', { detail: { noteId: 'n1', sectionId: 'b' } })) })
    live.external('a', (c) => `${c}\n\nfrom the agent`)
    await live.settle()
    expect(live.content('a')).toBe('prose here mine\n\nend\n\nfrom the agent')
  })

  it('a section deleted here with an edit waiting stays deleted', async () => {
    const pane = await open('raw', 'prose here')
    await type(pane, 'prose here', ' mine')
    await act(async () => { await useNotesStore.getState().mutateSections('n1', (list) => list.filter((x) => x.id !== 'a')) })
    await live.settle()
    expect(live.storedIds()).toEqual(['b'])
  })
})

describe('encrypting with an edit waiting on its debounce', () => {
  it.each(['rich', 'raw'] as const)('%s: it goes into the ciphertext', async (mode) => {
    const pane = await open(mode, 'prose here')
    await type(pane, 'prose here', ' typed last')
    vi.useRealTimers() // PBKDF2 runs outside the timers
    await act(async () => { await useNotesStore.getState().encryptNote('n1', 'pw', { iterations: 100_000 }) })
    const note = useNotesStore.getState().notes[0]
    const inside = await decryptSections(note.encryption!, 'pw')
    expect(inside.find((x) => x.id === 'a')?.content).toBe('prose here typed last')
    vi.useFakeTimers()
  })
})

describe('split panes on one section', () => {
  for (const mode of ['rich', 'raw'] as const) {
    it(`${mode}: both type, an agent writes: everything, everywhere, once`, async () => {
      const one = await open(mode, text(TASKS, '', 'first paragraph', '', 'second paragraph'))
      const two = await live.pane('a')
      await type(one, 'first paragraph', ' A')
      await type(two, 'second paragraph', ' B')
      live.external('a', (c) => c.replace('k3f9a:queued', 'k3f9a:review'))
      await live.tick(200)
      await type(one, 'first paragraph A', 'a')
      await type(two, 'second paragraph B', 'b')
      await live.settle()
      const expected = text(TASKS.replace('queued', 'review'), '', 'first paragraph Aa', '', 'second paragraph Bb')
      expect(live.content()).toBe(expected)
      expect([one.text(), two.text()]).toEqual([expected, expected])
    })
  }
})

describe('undo', () => {
  it('Markdown mode: Ctrl+Z takes back what was typed, never what arrived', async () => {
    const pane = await open('rich', text(TASKS, '', 'prose here'))
    await type(pane, 'prose here', ' typed')
    live.external('a', (c) => c.replace('k3f9a:queued', 'k3f9a:running'))
    await live.settle()
    expect(live.content()).toContain('prose here typed')
    await act(async () => { pane.editor().commands.undo() })
    await live.settle()
    expect(live.content()).toBe(text(TASKS.replace('queued', 'running'), '', 'prose here'))
    await act(async () => { pane.editor().commands.redo() })
    await live.settle()
    expect(live.content()).toContain('prose here typed')
  })

  it('nothing is written back for content that only arrived', async () => {
    const pane = await open('rich', '* star item\n* another one')
    live.external('a', (c) => `${c}\n* from the agent`)
    await live.settle()
    expect(pane.text()).toContain('from the agent')
    expect(live.writes).toHaveLength(0) // not even in the editor's own Markdown
  })
})

describe('the field of a formula, open', () => {
  const field = () => document.querySelector<HTMLTextAreaElement>('.math-popover textarea')
  const write = (tex: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), tex)
    field()!.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const key = (name: string) => act(async () => { field()!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })) })
  /** A formula inserted right after `after`, or alone in a new item below it. */
  async function insert(pane: Pane, after: string, newItem = false): Promise<void> {
    await pane.type(after, '')
    await act(async () => {
      if (newItem) pane.editor().commands.splitListItem('listItem')
      insertFormula(pane.editor())
    })
    expect(field()!.value).toBe('')
  }

  // In a text, and alone in an item: without its formula, that one isn't in the markdown.
  for (const [before, after, want] of [['a: b', 'a:', 'a:$x$ b'], ['- uno\n- dos', 'uno', '- uno\n- $x$\n- dos']]) {
    it(`still empty, what arrives waits for it: ${JSON.stringify(before)}`, async () => {
      const pane = await open('rich', `top\n\n${before}`)
      await insert(pane, after, after === 'uno')
      const input = field()
      await live.tick(500)
      live.external('a', (c) => c.replace('top', 'top!'))
      await live.tick(2000)
      expect(field()).toBe(input)
      await write('x')
      await live.settle()
      expect(field()).toBe(input)
      expect(live.content()).toBe(`top!\n\n${want}`)
      expect(pane.text()).toBe(live.content())
    })
  }

  it('left empty, what arrived goes in', async () => {
    const pane = await open('rich', 'top\n\na b')
    await insert(pane, 'a')
    live.external('a', (c) => c.replace('top', 'top!'))
    await live.tick(1000)
    expect(pane.text()).toBe('top\n\na b')
    await key('Escape')
    await live.settle()
    expect(live.content()).toBe('top!\n\na b')
    expect(pane.text()).toBe(live.content())
  })

  it('half typed while contents keep arriving: what is typed goes on, and everything is there', async () => {
    const pane = await open('rich', 'top\n\na: b\n\nend')
    await insert(pane, 'a:')
    const tex = 'x \\frac{1}{2} \\ '
    for (let i = 1; i <= tex.length; i++) {
      await write(tex.slice(0, i))
      if (i % 4 === 0) live.external('a', (c) => c.replace(/^top.*$/m, `top ${i}`).replace(/^end.*$/m, `end ${i}`))
      await live.tick(i % 3 === 0 ? 450 : 90)
      expect(field()!.value).toBe(tex.slice(0, i))
    }
    await write(`${tex}y`)
    await live.settle()
    expect(live.content()).toBe(`top 16\n\na:$${tex}y$ b\n\nend 16`)
    expect(pane.text()).toBe(live.content())
  })

  it('its line deleted there: closes, and nothing is written over what came', async () => {
    const pane = await open('rich', '- $a$\n- $b$')
    await act(async () => {
      const e = pane.editor()
      e.commands.setNodeSelection(3)
      e.view.someProp('handleKeyDown', (f) => f(e.view, new KeyboardEvent('keydown', { key: 'Enter' })))
    })
    expect(field()!.value).toBe('a')
    live.external('a', () => '- $b$')
    await live.settle()
    expect(field()).toBeNull()
    expect(live.content()).toBe('- $b$')
    expect(pane.text()).toBe('- $b$')
  })
})

describe('what the editor does not touch', () => {
  it('an id on two lines (left by an older client) is shown as it came: no marker dropped, nothing written back', async () => {
    const pane = await open('rich', TASKS)
    const twice = text(TASKS, `- [ ] beta again ${R}k3f9a:running`)
    live.external('a', () => twice)
    await live.settle()
    expect(pane.text()).toBe(twice)
    expect(live.writes).toHaveLength(0)
    // …nor by an edit elsewhere in the section.
    await type(pane, 'gamma third', '!')
    await live.settle()
    expect(live.content()).toBe(twice.replace('gamma third', 'gamma third!'))
  })

  it.each(['raw', 'stickyRaw'])('%s: content arriving during an IME composition waits for its end, and is merged then', async (mode) => {
    const pane = await open(mode, 'prose here\n\nend')
    const fire = (name: string) => act(async () => { pane.textarea().dispatchEvent(new Event(name, { bubbles: true })) })
    await fire('compositionstart')
    await type(pane, 'prose here', ' é')
    live.external('a', (c) => `${c}\n\nfrom the agent`)
    await live.tick(300)
    expect(pane.text()).toBe('prose here é\n\nend')
    await fire('compositionend')
    await live.settle()
    expect(live.content()).toBe('prose here é\n\nend\n\nfrom the agent')
    expect(pane.text()).toBe(live.content())
  })
})

// Seeded interleavings of typing, agent writes and time. Long campaigns: SYNC_EDITOR_FUZZ
// (number of seeds) and SYNC_EDITOR_SEED.
describe('interleavings', () => {
  const seeds = Number(process.env.SYNC_EDITOR_FUZZ ?? 6)
  const first = Number(process.env.SYNC_EDITOR_SEED ?? 1)
  const names = ['alpha', 'beta', 'gamma', 'delta', 'Some', 'Other']
  const full: Record<string, string> = {
    alpha: 'alpha first task here', beta: 'beta second task', gamma: 'gamma third task', delta: 'delta fourth task',
    Some: 'Some prose paragraph', Other: 'Other closing words',
  }
  const base = text(
    `- [ ] ${full.alpha}`, `- [ ] ${full.beta} ${R}bbbbb:queued`, `- [ ] ${full.gamma}`, `- [ ] ${full.delta} ${R}ddddd:queued`,
    '', full.Some, '', full.Other, '', 'Last line of the other pane',
  )

  async function run(seed: number, mode: string): Promise<string[]> {
    let s = (seed * 7919 + mode.length * 31 + mode.charCodeAt(0)) >>> 0
    const rand = (n: number) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return Math.floor((s / 4294967296) * n) }
    const pane = await open(mode, base)
    const other = mode.startsWith('split') ? await live.pane('a') : null
    live.writeMs = [0, 0, 30, 300][rand(4)]
    const fail = new Set<string>()
    const external: string[] = []
    const typed: string[] = []
    live.onWrite = (before, after) => {
      for (const t of external) if (before.includes(t) && !after.includes(t)) fail.add(`a write of the app took "${t}" off the disk`)
    }
    const mine: Record<string, string> = {}
    let otherText = 'Last line of the other pane'
    const [byUser, byAgent] = [new Set<string>(), new Set<string>()]
    const lines = [names[rand(names.length)], names[rand(names.length)]]
    let n = 0
    for (let step = 8 + rand(16); step > 0; step--) {
      const op = rand(10)
      if (op === 0 && other) {
        const t = ` p${n++}q`
        await type(other, otherText, t)
        otherText += t
        typed.push(t)
      } else if (op < 5) {
        const name = lines[rand(2)]
        const t = mine[name] === undefined || rand(4) === 0 ? ` u${n++}x` : 'z'
        await type(pane, full[name] + (mine[name] ?? ''), t)
        mine[name] = (mine[name] ?? '') + t
        if (t !== 'z') typed.push(t)
        byUser.add(name)
      } else if (op < 8) {
        const kind = rand(3)
        if (kind === 0) {
          const [id, state] = [rand(2) ? 'bbbbb' : 'ddddd', ['running', 'review', 'done'][rand(3)]]
          live.external('a', (c) => c.replace(new RegExp(`${R}${id}:\\w+`, 'u'), `${R}${id}:${state}`))
        } else {
          const name = names[rand(names.length)]
          const t = kind === 1 ? ` e${n++}y` : `agent line ${n++};`
          external.push(t)
          if (kind === 1) byAgent.add(name)
          live.external('a', (c) => {
            const ls = c.split('\n')
            const at = kind === 1 ? ls.findIndex((l) => l.includes(full[name])) : 0
            if (kind === 1) ls[at] = ls[at].includes(R) ? ls[at].replace(` ${R}`, `${t} ${R}`) : ls[at] + t
            else ls.splice(at, 0, `- [ ] ${t}`)
            return ls.join('\n')
          })
        }
      } else await live.tick([20, 60, 160, 250, 420, 700][rand(6)])
      if (rand(2)) await live.tick(15)
    }
    await live.settle()
    const disk = live.content()
    const both = [...byUser].filter((name) => byAgent.has(name)).length
    // (An editor shows what arrives without writing it back in its own Markdown.)
    const shown = (p: Pane) => p.text() === disk || (!isRaw(mode) && p.text() === save(load(disk)))
    if (!shown(pane)) fail.add('the editor does not show what is on disk')
    if (other && !shown(other)) fail.add('the other pane does not show what is on disk')
    if (live.stored() !== disk) fail.add('the store does not hold what is on disk')
    for (const t of [...typed, ...external]) if (!disk.includes(t)) fail.add(`lost "${t}"`)
    if (ids(disk).sort().join() !== 'bbbbb,ddddd') fail.add(`ids ${ids(disk).join()}`)
    if (marks(disk) % 3 !== 0 || marks(disk) / 3 > both) fail.add(`${marks(disk)} marker lines for ${both} lines both wrote`)
    for (const name of names) {
      const count = disk.split('\n').filter((l) => l.includes(full[name])).length
      if (count < 1 || count > (byUser.has(name) && byAgent.has(name) && marks(disk) > 0 ? 2 : 1)) fail.add(`"${name}" ×${count}`)
    }
    return [...fail]
  }

  it.each([...MODES, 'split', 'splitRaw'])('%s', async (mode) => {
    const failures: string[] = []
    for (let seed = first; seed < first + seeds; seed++) {
      for (const f of await run(seed, mode)) failures.push(`seed ${seed}: ${f}`)
      if (seed < first + seeds - 1) await live.unmount()
    }
    expect(failures).toEqual([])
  }, 60_000 + seeds * 4_000)
})
