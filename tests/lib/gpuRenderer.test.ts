import { describe, it, expect } from 'vitest'
import { combineGpuSignals, isSoftwareRendererName } from '../../src/lib/gpuRenderer'

// Renderer names as WEBGL_debug_renderer_info reports them.
const AMD = 'ANGLE (AMD, AMD Radeon RX 7600 XT (0x00007480) Direct3D11 vs_5_0 ps_5_0, D3D11)'
const SWIFTSHADER = 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'

describe('isSoftwareRendererName', () => {
  it('spots the software renderers, whatever the case', () => {
    expect(isSoftwareRendererName(SWIFTSHADER)).toBe(true)
    expect(isSoftwareRendererName('ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(true)
    expect(isSoftwareRendererName('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe(true)
    expect(isSoftwareRendererName('Mesa softpipe')).toBe(true)
    expect(isSoftwareRendererName('swiftshader')).toBe(true)
  })

  it('leaves real GPUs and unknown names alone', () => {
    expect(isSoftwareRendererName(AMD)).toBe(false)
    expect(isSoftwareRendererName('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)')).toBe(false)
    expect(isSoftwareRendererName('Mesa Intel(R) UHD Graphics 620 (KBL GT2)')).toBe(false)
    expect(isSoftwareRendererName(null)).toBe(false)
    expect(isSoftwareRendererName('')).toBe(false)
  })
})

describe('combineGpuSignals', () => {
  const hw = { accel: 'hardware' as const, lost: false, crashed: false }

  it('hardware on both sides: 3D is fine', () => {
    expect(combineGpuSignals(hw, { webgl: true, renderer: AMD })).toEqual({ webgl: true, software: false, lost: false })
  })

  it('a SwiftShader renderer is software even when main reads hardware (--use-angle=swiftshader)', () => {
    expect(combineGpuSignals(hw, { webgl: true, renderer: SWIFTSHADER })).toEqual({ webgl: true, software: true, lost: false })
  })

  it('main reading software is enough, even without the renderer name', () => {
    const sw = { accel: 'software' as const, lost: false, crashed: false }
    expect(combineGpuSignals(sw, { webgl: true, renderer: null })).toEqual({ webgl: true, software: true, lost: false })
  })

  it('without main (no bridge yet) the renderer name decides', () => {
    expect(combineGpuSignals(null, { webgl: true, renderer: SWIFTSHADER })).toEqual({ webgl: true, software: true, lost: false })
    expect(combineGpuSignals(null, { webgl: true, renderer: AMD })).toEqual({ webgl: true, software: false, lost: false })
  })

  it('lost when main says so', () => {
    const lost = { accel: 'software' as const, lost: true, crashed: true }
    expect(combineGpuSignals(lost, { webgl: true, renderer: SWIFTSHADER }).lost).toBe(true)
  })

  it('a GPU crash that left the page without WebGL, or on SwiftShader, counts as lost', () => {
    const crashed = { accel: 'hardware' as const, lost: false, crashed: true }
    expect(combineGpuSignals(crashed, { webgl: false, renderer: null })).toEqual({ webgl: false, software: false, lost: true })
    expect(combineGpuSignals(crashed, { webgl: true, renderer: SWIFTSHADER }).lost).toBe(true)
    // …but not when WebGL is back on the GPU.
    expect(combineGpuSignals(crashed, { webgl: true, renderer: AMD }).lost).toBe(false)
  })

  it('no WebGL from the start is not lost', () => {
    expect(combineGpuSignals(hw, { webgl: false, renderer: null }).lost).toBe(false)
  })
})
