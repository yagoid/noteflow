"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.gpuAccelFromFeatureStatus = gpuAccelFromFeatureStatus;
exports.createGpuTracker = createGpuTracker;
exports.sameGpuStatus = sameGpuStatus;
/**
 * Hardware when WebGL runs on the GPU: any 'enabled*' value of `webgl` ('enabled', 'enabled_on',
 * 'enabled_force', 'enabled_readback' — WebGL on the GPU read back to a software compositor).
 * 'unavailable_software', 'disabled_software' and the other 'disabled_*' / 'unavailable_*' are
 * software. gpu_compositing does not decide (see the header).
 */
function gpuAccelFromFeatureStatus(status) {
    return (status?.webgl ?? '').startsWith('enabled') ? 'hardware' : 'software';
}
function createGpuTracker() {
    let accel = 'unknown';
    let everHardware = false;
    let crashed = false;
    const snapshot = () => ({ accel, lost: accel === 'software' && (everHardware || crashed), crashed });
    const apply = (featureStatus) => {
        accel = gpuAccelFromFeatureStatus(featureStatus);
        if (accel === 'hardware')
            everHardware = true;
    };
    return {
        infoUpdate(featureStatus) {
            apply(featureStatus);
            return snapshot();
        },
        gpuGone(featureStatus) {
            crashed = true;
            // Before the first report the status still reads all-disabled: wait for that report.
            if (accel !== 'unknown')
                apply(featureStatus);
            return snapshot();
        },
        status: snapshot,
    };
}
/** Same status (nothing to tell the windows). */
function sameGpuStatus(a, b) {
    return a.accel === b.accel && a.lost === b.lost && a.crashed === b.crashed;
}
