// @vitest-environment happy-dom
// The diagram of Settings → Agent tasks (AgentsMap.tsx): on, its nodes are buttons that go to
// their list; off, it is one dimmed image whose nodes go nowhere; with Run unavailable here,
// the Run connector carries the reason instead of "Run".
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { AgentsMap, type AgentsMapProps } from '../../src/components/Settings/AgentsMap'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let host: HTMLElement | null = null
// The diagram stacks below 540 px (it measures its own width): happy-dom lays nothing out.
let width = 800
const clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')

beforeEach(() => {
  width = 800
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width })
})

afterEach(() => {
  if (clientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientWidth)
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function render(props: Partial<AgentsMapProps> = {}) {
  const onJump = vi.fn()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => {
    root!.render(createElement(AgentsMap, {
      on: true,
      blocked: null,
      agent: 'Claude Code',
      inTerminal: true,
      agentDetail: 'Terminal · Opus 5.5 · high',
      parallel: true,
      finishDetail: 'To review · no commit',
      checkOff: false,
      remoteActive: false,
      remoteHost: false,
      remoteDetail: 'none',
      remoteUnattended: false,
      onJump,
      ...props,
    }))
  })
  return { el: host, onJump }
}

describe('AgentsMap', () => {
  it('on: four nodes, each a button that goes to its list', () => {
    const { el, onJump } = render()
    const buttons = [...el.querySelectorAll('button')]
    expect(buttons).toHaveLength(4)
    expect(el.querySelector('[role="group"]')).not.toBeNull()
    buttons.forEach((b) => act(() => b.click()))
    expect(onJump.mock.calls.map((c) => c[0])).toEqual(['run', 'run', 'finish', 'remote'])
    expect(buttons[1].getAttribute('aria-label')).toContain('Claude Code')
    expect(el.textContent).toContain('Run')
    expect(el.querySelector('.agents-map-live')).not.toBeNull()
  })

  it('off: a dimmed image, nothing to press, no running dot', () => {
    const { el } = render({ on: false })
    expect(el.querySelectorAll('button')).toHaveLength(0)
    expect(el.querySelector('[role="img"]')?.getAttribute('aria-label')).toContain('Claude Code')
    expect(el.querySelector('.agents-map-live')).toBeNull()
  })

  it('Run unavailable: the reason on its connector, no running dot', () => {
    const { el } = render({ blocked: 'needs Node.js' })
    expect(el.textContent).toContain('needs Node.js')
    expect(el.querySelector('.agents-map-live')).toBeNull()
  })

  it('narrow: stacked, without the running dot', () => {
    width = 400
    const { el } = render()
    expect(el.querySelector('.flex-col.items-stretch')).not.toBeNull()
    expect(el.querySelector('.agents-map-live')).toBeNull()
  })

  it('a host that lets agents run anything says so', () => {
    const { el } = render({ remoteActive: true, remoteHost: true, remoteDetail: 'receives from 2 devices', remoteUnattended: true })
    expect(el.textContent).toContain('receives from 2 devices · without asking')
  })
})
