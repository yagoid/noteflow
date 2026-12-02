// @vitest-environment happy-dom
// "Pair a device" (Settings → AI, AgentRemoteRows.tsx): once the code is shown it is never
// shown again — so neither Escape nor a press outside may close the dialog, nor Settings
// under it (Settings closes on a window Escape; after a press outside the focus is on <body>).
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { PairDeviceDialog } from '../../src/components/Settings/AgentRemoteRows'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const CODE = `nfrun1.a1b2c3d4e5.0badc0de.${'0123456789abcdef'.repeat(4)}.UEM`

let root: Root | null = null
let host: HTMLElement | null = null
let settingsEscapes = 0
const settingsListener = (e: KeyboardEvent) => { if (e.key === 'Escape') settingsEscapes++ }

beforeEach(() => {
  settingsEscapes = 0
  // Settings' own Escape: a bubble listener on window (SettingsModal).
  window.addEventListener('keydown', settingsListener)
  ;(window as unknown as { noteflow: unknown }).noteflow = {
    agentRemotePair: async () => ({ code: CODE }),
    agentRemoteGet: async () => ({ enabled: true, hostId: 'a1b2c3d4e5', name: 'pc', permissions: 'edits', pairs: [], hosts: {} }),
    agentRemoteHosts: async () => [],
    onAgentRemoteChanged: () => () => {},
  }
})

afterEach(() => {
  window.removeEventListener('keydown', settingsListener)
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function escapeOn(target: EventTarget) {
  act(() => { target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })
}

async function openWithCode(onClose: () => void) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root!.render(createElement(PairDeviceDialog, { onClose })))
  const create = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Create pairing code')) as HTMLButtonElement
  await act(async () => { create.click() })
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  expect(document.body.textContent).toContain(CODE)
}

describe('PairDeviceDialog', () => {
  it('with the code shown: Escape (focus inside or on <body>) and a press outside close nothing', async () => {
    const onClose = vi.fn()
    await openWithCode(onClose)
    const backdrop = document.querySelector('[data-pair-backdrop]') as HTMLElement
    // A press outside keeps the focus in the dialog, and closes nothing.
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    act(() => { backdrop.dispatchEvent(down) })
    expect(down.defaultPrevented).toBe(true)
    act(() => backdrop.click())
    ;(document.activeElement as HTMLElement | null)?.blur()
    escapeOn(document.body)
    escapeOn(document.querySelector('[role="dialog"]')!)
    expect(onClose).not.toHaveBeenCalled()
    expect(settingsEscapes).toBe(0)
    expect(document.body.textContent).toContain(CODE)
    // Done closes it.
    act(() => ([...document.querySelectorAll('button')].find((b) => b.textContent === 'Done') as HTMLButtonElement).click())
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('before the code: Escape closes the dialog alone, never Settings under it', () => {
    const onClose = vi.fn()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    act(() => root!.render(createElement(PairDeviceDialog, { onClose })))
    escapeOn(document.body)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(settingsEscapes).toBe(0)
  })
})
