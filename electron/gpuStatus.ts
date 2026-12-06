// GPU acceleration as Chromium reports it (app.getGPUFeatureStatus), for the brain view: its 3D
// scene on a software WebGL (SwiftShader) crawls at ~2 fps while the GPU process burns several
// cores, so the renderer shows the 2D brain meanwhile (BrainView + useGpuAcceleration).
//
// Pure logic, no Electron imports (same pattern as relaunchArgs.ts) so it can be unit-tested.
// main.ts feeds it on 'gpu-info-update' and on 'child-process-gone' of the GPU process.
//
// What Chromium reports (Electron 35, Windows, measured):
// - Until the first 'gpu-info-update' (the GPU process has not reported yet) every feature reads
//   'disabled_*', even on a good GPU: meaningless → 'unknown'.
// - Hardware: webgl 'enabled', gpu_compositing 'enabled'.
// - `--disable-gpu`, `--use-angle=swiftshader-webgl`, or the GPU process crashed again and again
//   (Chromium falls back to SwiftShader and stays there until the app restarts): webgl
//   'unavailable_software' (later 'disabled_off'), gpu_compositing 'disabled_software'. WebGL
//   still works then — in software. After a crash the snapshot at 'child-process-gone' may still
//   read 'enabled_readback'; the 'gpu-info-update' ~100 ms later already reads 'unavailable_software'.
// - `--disable-gpu-compositing`: webgl 'enabled_readback', gpu_compositing 'disabled_software',
//   and WebGL DOES run on the GPU (the renderer is the real one): hardware. So only `webgl`
//   decides; gpu_compositing is just logged.
// - `--use-angle=swiftshader` reads webgl 'enabled' although WebGL runs on SwiftShader: the
//   renderer checks the WebGL renderer's name too (src/lib/gpuRenderer.ts).

export type GpuAccel = 'unknown' | 'hardware' | 'software'

export interface GpuStatus {
  /** 'unknown' until the GPU process first reports. */
  accel: GpuAccel
  /** Software now, after hardware earlier this session or a GPU process crash: a restart usually brings it back. */
  lost: boolean
  /** The GPU process died (not a clean exit) this session. */
  crashed: boolean
}

/** The two features that matter (both as named in getGPUFeatureStatus). */
export interface GpuFeatureStatus {
  webgl?: string
  gpu_compositing?: string
}

/**
 * Hardware when WebGL runs on the GPU: any 'enabled*' value of `webgl` ('enabled', 'enabled_on',
 * 'enabled_force', 'enabled_readback' — WebGL on the GPU read back to a software compositor).
 * 'unavailable_software', 'disabled_software' and the other 'disabled_*' / 'unavailable_*' are
 * software. gpu_compositing does not decide (see the header).
 */
export function gpuAccelFromFeatureStatus(status: GpuFeatureStatus | undefined): 'hardware' | 'software' {
  return (status?.webgl ?? '').startsWith('enabled') ? 'hardware' : 'software'
}

export interface GpuTracker {
  /** 'gpu-info-update': the feature status is meaningful from the first one on. */
  infoUpdate(featureStatus: GpuFeatureStatus): GpuStatus
  /** 'child-process-gone' of the GPU process (reason other than 'clean-exit'). */
  gpuGone(featureStatus: GpuFeatureStatus): GpuStatus
  status(): GpuStatus
}

export function createGpuTracker(): GpuTracker {
  let accel: GpuAccel = 'unknown'
  let everHardware = false
  let crashed = false

  const snapshot = (): GpuStatus => ({ accel, lost: accel === 'software' && (everHardware || crashed), crashed })
  const apply = (featureStatus: GpuFeatureStatus) => {
    accel = gpuAccelFromFeatureStatus(featureStatus)
    if (accel === 'hardware') everHardware = true
  }

  return {
    infoUpdate(featureStatus) {
      apply(featureStatus)
      return snapshot()
    },
    gpuGone(featureStatus) {
      crashed = true
      // Before the first report the status still reads all-disabled: wait for that report.
      if (accel !== 'unknown') apply(featureStatus)
      return snapshot()
    },
    status: snapshot,
  }
}

/** Same status (nothing to tell the windows). */
export function sameGpuStatus(a: GpuStatus, b: GpuStatus): boolean {
  return a.accel === b.accel && a.lost === b.lost && a.crashed === b.crashed
}
