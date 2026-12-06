// Is the brain's 3D affordable right now? Pure logic (tested in tests/lib/gpuRenderer.test.ts);
// the WebGL probe and the IPC live in components/Brain/useGpuAcceleration.ts.
//
// Two signals, combined: main's view of Chromium's GPU status (electron/gpuStatus.ts — it can
// miss SwiftShader, e.g. `--use-angle=swiftshader` reads webgl 'enabled') and the name of the
// renderer a WebGL context actually got (WEBGL_debug_renderer_info). Either one saying
// "software" is enough: three.js + bloom on a software WebGL runs at ~2 fps and burns the CPU.
import type { GpuStatus } from '../types'

/** What a throwaway WebGL context reported. `renderer` is null when the name can't be read. */
export interface WebglProbe {
  webgl: boolean
  renderer: string | null
}

export interface BrainGpu {
  /** A WebGL context can be created (on the GPU or not). */
  webgl: boolean
  /** WebGL runs in software (or there is no acceleration): the brain stays in 2D meanwhile. */
  software: boolean
  /** Acceleration was there this session (or the GPU process crashed) and is gone: a restart usually brings it back. */
  lost: boolean
}

// SwiftShader (Chromium's own, the fallback after GPU crashes), Windows' Basic Render Driver
// (no GPU driver), Mesa's llvmpipe / softpipe (Linux without a GPU).
const SOFTWARE_RENDERER = /swiftshader|microsoft basic render|llvmpipe|softpipe/i

export function isSoftwareRendererName(name: string | null | undefined): boolean {
  return !!name && SOFTWARE_RENDERER.test(name)
}

export function combineGpuSignals(main: GpuStatus | null, probe: WebglProbe): BrainGpu {
  const software = main?.accel === 'software' || (probe.webgl && isSoftwareRendererName(probe.renderer))
  // After a GPU crash Chromium may also refuse WebGL to the page altogether (no context at all).
  const lost = !!main && (main.lost || (main.crashed && (software || !probe.webgl)))
  return { webgl: probe.webgl, software, lost }
}
