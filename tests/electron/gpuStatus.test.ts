import { describe, it, expect } from 'vitest'
import { createGpuTracker, gpuAccelFromFeatureStatus, sameGpuStatus } from '../../electron/gpuStatus'

// Values measured with Electron 35 on Windows (see the header of electron/gpuStatus.ts).
const HARDWARE = { webgl: 'enabled', gpu_compositing: 'enabled' }
const SOFTWARE = { webgl: 'unavailable_software', gpu_compositing: 'disabled_software' }
const BEFORE_FIRST_REPORT = { webgl: 'disabled_off', gpu_compositing: 'disabled_software' }

describe('gpuAccelFromFeatureStatus', () => {
  it('is hardware whenever WebGL runs on the GPU, whatever the compositing', () => {
    expect(gpuAccelFromFeatureStatus(HARDWARE)).toBe('hardware')
    expect(gpuAccelFromFeatureStatus({ webgl: 'enabled_force', gpu_compositing: 'enabled_on' })).toBe('hardware')
    // --disable-gpu-compositing: WebGL still on the GPU (the renderer is the real one).
    expect(gpuAccelFromFeatureStatus({ webgl: 'enabled_readback', gpu_compositing: 'disabled_software' })).toBe('hardware')
    expect(gpuAccelFromFeatureStatus({ webgl: 'enabled', gpu_compositing: 'disabled_software' })).toBe('hardware')
  })

  it('is software for the SwiftShader fallback and --disable-gpu', () => {
    expect(gpuAccelFromFeatureStatus(SOFTWARE)).toBe('software')
    expect(gpuAccelFromFeatureStatus({ webgl: 'disabled_off', gpu_compositing: 'disabled_software' })).toBe('software')
    expect(gpuAccelFromFeatureStatus({ webgl: 'disabled_software', gpu_compositing: 'disabled_software' })).toBe('software')
    expect(gpuAccelFromFeatureStatus({ webgl: 'unavailable_off', gpu_compositing: 'enabled' })).toBe('software')
    expect(gpuAccelFromFeatureStatus({})).toBe('software')
    expect(gpuAccelFromFeatureStatus(undefined)).toBe('software')
  })
})

describe('createGpuTracker', () => {
  it('is unknown until the GPU process first reports', () => {
    expect(createGpuTracker().status()).toEqual({ accel: 'unknown', lost: false, crashed: false })
  })

  it('hardware from the start stays hardware', () => {
    const tr = createGpuTracker()
    expect(tr.infoUpdate(HARDWARE)).toEqual({ accel: 'hardware', lost: false, crashed: false })
  })

  it('no GPU from the start is software but not lost (a restart would not help)', () => {
    const tr = createGpuTracker()
    expect(tr.infoUpdate(SOFTWARE)).toEqual({ accel: 'software', lost: false, crashed: false })
  })

  it('hardware, then software after GPU crashes, is lost', () => {
    const tr = createGpuTracker()
    tr.infoUpdate(HARDWARE)
    // A crash Chromium recovers from on the GPU: still hardware, but it crashed.
    expect(tr.gpuGone(HARDWARE)).toEqual({ accel: 'hardware', lost: false, crashed: true })
    // The snapshot at 'child-process-gone' may still read readback (WebGL on the GPU)…
    expect(tr.gpuGone({ webgl: 'enabled_readback', gpu_compositing: 'disabled_software' })).toEqual({ accel: 'hardware', lost: false, crashed: true })
    // …the next report, ~100 ms later, reads the SwiftShader fallback: lost.
    expect(tr.infoUpdate(SOFTWARE)).toEqual({ accel: 'software', lost: true, crashed: true })
  })

  it('software after hardware without a reported crash is still lost', () => {
    const tr = createGpuTracker()
    tr.infoUpdate(HARDWARE)
    expect(tr.infoUpdate(SOFTWARE).lost).toBe(true)
  })

  it('a GPU crash before the first report waits for that report (the status is meaningless then)', () => {
    const tr = createGpuTracker()
    expect(tr.gpuGone(BEFORE_FIRST_REPORT)).toEqual({ accel: 'unknown', lost: false, crashed: true })
    // Crashed at startup and fell back to software: lost, a restart may bring the GPU back.
    expect(tr.infoUpdate(SOFTWARE)).toEqual({ accel: 'software', lost: true, crashed: true })
  })

  it('back on hardware is no longer lost', () => {
    const tr = createGpuTracker()
    tr.infoUpdate(HARDWARE)
    tr.infoUpdate(SOFTWARE)
    expect(tr.infoUpdate(HARDWARE)).toEqual({ accel: 'hardware', lost: false, crashed: false })
  })
})

describe('sameGpuStatus', () => {
  it('compares every field', () => {
    const a = { accel: 'software' as const, lost: true, crashed: true }
    expect(sameGpuStatus(a, { ...a })).toBe(true)
    expect(sameGpuStatus(a, { ...a, lost: false })).toBe(false)
    expect(sameGpuStatus(a, { ...a, crashed: false })).toBe(false)
    expect(sameGpuStatus(a, { ...a, accel: 'hardware' })).toBe(false)
  })
})
