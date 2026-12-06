import { useEffect, useMemo, useState } from 'react'
import type { GpuStatus } from '../../types'
import { combineGpuSignals, type BrainGpu, type WebglProbe } from '../../lib/gpuRenderer'

/**
 * A throwaway WebGL context: can one be made, and on which renderer. Released right away —
 * otherwise it lives in the GPU process until GC (this runs on every open of the brain view and
 * again whenever main reports a GPU change).
 */
function probeWebGL(): WebglProbe {
  let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null
  try {
    const c = document.createElement('canvas')
    gl = c.getContext('webgl2') || c.getContext('webgl')
    if (!gl) return { webgl: false, renderer: null }
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null
    return { webgl: true, renderer: typeof renderer === 'string' ? renderer : null }
  } catch {
    return { webgl: !!gl, renderer: null }
  } finally {
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

/**
 * Whether the brain can afford its 3D right now (lib/gpuRenderer.ts): probed on mount, and probed
 * again whenever main reports a GPU change (a crash, the fallback to SwiftShader) — never fixed for
 * the session. `ready` once main's status is in (or there is no bridge), so a notice doesn't
 * flicker between its variants.
 */
export function useGpuAcceleration(): BrainGpu & { ready: boolean } {
  const [main, setMain] = useState<GpuStatus | null>(null)
  const [probe, setProbe] = useState(probeWebGL)
  const bridged = typeof window.noteflow?.getGpuStatus === 'function'

  useEffect(() => {
    const api = window.noteflow
    if (typeof api?.getGpuStatus !== 'function') return
    let alive = true
    api.getGpuStatus().then((s) => { if (alive) setMain(s) }).catch(() => {})
    const off = api.onGpuStatusChanged((s) => {
      if (!alive) return
      setMain(s)
      setProbe(probeWebGL())
    })
    return () => { alive = false; off() }
  }, [])

  return useMemo(() => ({ ...combineGpuSignals(main, probe), ready: main !== null || !bridged }), [main, probe, bridged])
}
