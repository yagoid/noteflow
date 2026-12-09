// ─────────────────────────────────────────────────────────────────────────────
// whats-new-mobile-clip.cjs — renders the looping clip of the `mobile` slide of the
// "What's new" tour (NoteFlow for Android) from real screenshots of the Android app.
//
// Usage (an Electron main script, not plain node):
//   unset ELECTRON_RUN_AS_NODE; npx electron scripts/whats-new-mobile-clip.cjs \
//     [--mobile <dir>] [--out <dir>] [--frames <dir>]
//
//   --mobile  checkout of the mobile repo (yagoid/noteflow-mobile). Default: ../noteflow-mobile
//             next to this repo. Reads its store-assets/play/raw/*.png (1080×2400 captures).
//   --out     output dir (default: src/assets/whats-new). Writes mobile.webm + mobile.png poster
//             (neutral: no language suffix; the captures are in English).
//   --frames  keep the rendered frames here (debug); default: temp dir, deleted at the end.
//
// How: a small HTML scene (three phones on a dark backdrop: the centre one swipes through the
// four tabs of a demo note, the side ones float slightly turned) is rendered in a hidden
// offscreen BrowserWindow, frame by frame, with the animation driven by an explicit time t (no
// CSS animations, no real-time clock): fully deterministic. Each frame is captured at 2× and the
// numbered PNG sequence becomes a 30 fps, 960×600 VP9 clip with ffmpeg (in the PATH). The loop is
// seamless (every motion has the clip's period), so there is no fade in/out. Only the webm and the
// poster land in the repo: the screenshots stay in the mobile repo.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('fs')
const os = require('os')
const path = require('path')
const { pathToFileURL } = require('url')
const { spawnSync } = require('child_process')
const { app, BrowserWindow } = require('electron')

const ROOT = path.resolve(__dirname, '..')
const W = 960
const H = 600
const SCALE = 2
const FPS = 30
const DURATION = 10 // seconds; every motion in the scene repeats with this period

function parseArgs(argv) {
  const o = { mobile: path.resolve(ROOT, '..', 'noteflow-mobile'), out: path.join(ROOT, 'src', 'assets', 'whats-new'), frames: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => {
      const v = argv[++i]
      if (v === undefined) throw new Error(`Missing value for ${a}`)
      return v
    }
    if (a === '--mobile') o.mobile = path.resolve(next())
    else if (a === '--out') o.out = path.resolve(next())
    else if (a === '--frames') o.frames = path.resolve(next())
    else throw new Error(`Unknown argument: ${a}`)
  }
  return o
}

function ffmpeg(args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr || r.error}`)
}

// Centre phone: the four tabs of the demo note "Atlas 2.0 Launch", in tab-bar order.
const CENTER = ['overview', 'kanban', 'tasks', 'table']
const LEFT = 'drawer'
const RIGHT = 'brain-focus'

function sceneHtml(shots) {
  const src = (name) => pathToFileURL(shots[name]).href
  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: #09090d; }
  .stage { position: absolute; inset: 0; overflow: hidden; perspective: 1500px; perspective-origin: 50% 40%;
    background: radial-gradient(120% 90% at 50% 0%, #121019 0%, #09090d 60%); }
  .glow { position: absolute; left: 50%; top: 52%; width: 760px; height: 560px; margin: -280px 0 0 -380px; border-radius: 50%;
    background: radial-gradient(closest-side, rgba(139, 92, 246, 0.30), rgba(139, 92, 246, 0.10) 55%, rgba(139, 92, 246, 0) 100%); }
  .glow2 { position: absolute; left: 50%; top: 30%; width: 980px; height: 420px; margin: -210px 0 0 -490px; border-radius: 50%;
    background: radial-gradient(closest-side, rgba(34, 211, 238, 0.07), rgba(34, 211, 238, 0) 100%); }
  .phone { position: absolute; border-radius: 36px; padding: 5px; background: linear-gradient(160deg, #2a2833, #15141b 40%, #1c1b23);
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.09), inset 0 0 0 1px rgba(255, 255, 255, 0.06), 0 40px 80px -20px rgba(0, 0, 0, 0.85), 0 18px 40px rgba(0, 0, 0, 0.45);
    transform-style: preserve-3d; will-change: transform; }
  .screen { position: relative; width: 100%; height: 100%; border-radius: 31px; overflow: hidden; background: #000; }
  .screen img { position: absolute; left: 0; width: 100%; display: block; }
  .cam { position: absolute; top: 7px; left: 50%; width: 9px; height: 9px; margin-left: -4.5px; border-radius: 50%; background: #050507;
    box-shadow: 0 0 0 1.5px #16151c; z-index: 5; }
  .shade { position: absolute; inset: 0; border-radius: 31px; pointer-events: none; z-index: 6; }
  .side .shade { background: linear-gradient(90deg, rgba(9, 9, 13, 0.30), rgba(9, 9, 13, 0.42)); }
  .side.right .shade { background: linear-gradient(270deg, rgba(9, 9, 13, 0.30), rgba(9, 9, 13, 0.42)); }
  .sheen { position: absolute; inset: 0; border-radius: 31px; pointer-events: none; z-index: 7;
    background: linear-gradient(125deg, rgba(255, 255, 255, 0.07) 0%, rgba(255, 255, 255, 0) 32%); }
  .hdr, .body { position: absolute; left: 0; right: 0; overflow: hidden; }
  .hdr { top: 0; z-index: 2; }
  .hdr img { top: 0; }
  .body { bottom: 0; }
  .panel { position: absolute; inset: 0; overflow: hidden; will-change: transform; }
  .touch { position: absolute; width: 34px; height: 34px; margin: -17px 0 0 -17px; border-radius: 50%; z-index: 8;
    background: radial-gradient(circle, rgba(255, 255, 255, 0.34), rgba(255, 255, 255, 0.16) 60%, rgba(255, 255, 255, 0) 72%);
    box-shadow: 0 0 0 1.5px rgba(255, 255, 255, 0.35); opacity: 0; }
  .floor { position: absolute; left: 0; right: 0; bottom: 0; height: 110px; z-index: 20;
    background: linear-gradient(180deg, rgba(9, 9, 13, 0), rgba(9, 9, 13, 0.92) 80%, #09090d); }
</style></head><body>
<div class="stage">
  <div class="glow2"></div>
  <div class="glow" id="glow"></div>
  <div class="phone side left" id="left"><div class="screen"><img src="${src(LEFT)}"><div class="cam"></div><div class="shade"></div><div class="sheen"></div></div></div>
  <div class="phone side right" id="right"><div class="screen"><img src="${src(RIGHT)}"><div class="cam"></div><div class="shade"></div><div class="sheen"></div></div></div>
  <div class="phone" id="center"><div class="screen" id="cscreen">
    <div class="hdr" id="hdr">${CENTER.map((n) => `<img src="${src(n)}">`).join('')}</div>
    <div class="body" id="body">${CENTER.map((n) => `<div class="panel"><img src="${src(n)}"></div>`).join('')}</div>
    <div class="touch" id="touch"></div>
    <div class="cam"></div><div class="sheen"></div>
  </div></div>
  <div class="floor"></div>
</div>
<script>
  const T = ${DURATION}
  const N = ${CENTER.length}
  const SLOT = T / N          // each tab is on screen for SLOT seconds…
  const MOVE = 0.7            // …the last MOVE of them swiping to the next one
  const RAW_W = 1080, RAW_H = 2400
  const HEADER_RAW = 344      // status bar + title + tab bar of the captures (stays put; only the tab highlight changes)

  // Layout (CSS px of the 960×600 stage).
  const C = { w: 300, top: 34 }
  const S = { w: 244, top: 104, dx: 300, rot: 24 }
  const phoneH = (w) => Math.round((w - 10) * RAW_H / RAW_W) + 10

  const $ = (id) => document.getElementById(id)
  const center = $('center'), left = $('left'), right = $('right')
  const sw = C.w - 10, sh = phoneH(C.w) - 10, k = sw / RAW_W, hdrH = HEADER_RAW * k
  Object.assign(center.style, { width: C.w + 'px', height: phoneH(C.w) + 'px', left: (${W} - C.w) / 2 + 'px', top: C.top + 'px' })
  for (const [el, sign] of [[left, -1], [right, 1]]) {
    Object.assign(el.style, { width: S.w + 'px', height: phoneH(S.w) + 'px', left: (${W} / 2 + sign * S.dx - S.w / 2) + 'px', top: S.top + 'px' })
  }
  $('hdr').style.height = hdrH + 'px'
  $('body').style.top = hdrH + 'px'
  for (const img of $('body').querySelectorAll('img')) img.style.top = -hdrH + 'px'
  const hdrs = [...$('hdr').children], panels = [...$('body').children], touch = $('touch')

  const ease = (x) => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
  const clamp01 = (x) => Math.min(1, Math.max(0, x))
  const TAU = Math.PI * 2

  window.render = (t) => {
    t = ((t % T) + T) % T
    const slot = Math.floor(t / SLOT), local = t - slot * SLOT
    const from = slot, to = (slot + 1) % N
    const p = ease(clamp01((local - (SLOT - MOVE)) / MOVE))
    // Swipe left between neighbouring tabs; from the last tab back to the first, the first comes
    // back in from the left (a tap on its tab).
    const wrap = to === 0
    const dir = wrap ? -1 : 1
    panels.forEach((el, i) => {
      let x = null
      if (i === from) x = -p * dir * sw
      else if (i === to && p > 0) x = (1 - p) * dir * sw
      el.style.visibility = x === null ? 'hidden' : 'visible'
      if (x !== null) el.style.transform = 'translate3d(' + x.toFixed(2) + 'px,0,0)'
    })
    // Tab bar: only the highlighted tab changes (its width too, so a long crossfade would ghost the
    // labels): a quick switch halfway through the swipe.
    const hp = clamp01((p - 0.42) / 0.16)
    hdrs.forEach((el, i) => { el.style.opacity = i === from ? 1 : i === to ? hp : 0 })
    hdrs.forEach((el, i) => { el.style.zIndex = i === to ? 2 : 1 })

    // Touch hint: a fingertip that drags with the swipe, or taps the first tab for the wrap. Its
    // fade-out runs past the end of the move (into the next slot, or past t = T for the wrap), so
    // it follows the NEAREST end of a move, not the current slot.
    const end = Math.round(t / SLOT)         // index of the nearest slot boundary (N ≡ 0)
    const g = t - end * SLOT + MOVE          // time relative to the start of that move
    const tapWrap = end % N === 0
    const tp = ease(clamp01(g / MOVE))
    if (g > -0.28 && g < MOVE + 0.22) {
      let x, y, o, s = 1
      if (!tapWrap) {
        x = sw * (0.78 - 0.5 * tp); y = hdrH + (sh - hdrH) * 0.42
        o = g < 0 ? clamp01((g + 0.28) / 0.28) : g > MOVE ? clamp01(1 - (g - MOVE) / 0.22) : 1
        s = g < 0 ? 0.85 + 0.15 * clamp01((g + 0.28) / 0.28) : 1
      } else {
        x = sw * (38 / 270); y = sw * (64 / 270)
        o = g < 0 ? clamp01((g + 0.28) / 0.28) : clamp01(1 - g / (MOVE + 0.22)) ** 2
        s = g < 0 ? 0.8 + 0.2 * clamp01((g + 0.28) / 0.28) : 1 + 0.5 * clamp01(g / (MOVE + 0.22))
      }
      touch.style.opacity = (o * 0.75).toFixed(3)
      touch.style.left = x.toFixed(2) + 'px'
      touch.style.top = y.toFixed(2) + 'px'
      touch.style.transform = 'scale(' + s.toFixed(3) + ')'
    } else touch.style.opacity = 0

    // Idle motion: everything repeats with period T, so the loop has no seam.
    const a = TAU * t / T
    center.style.transform = 'translate3d(0,' + (3 * Math.sin(a)).toFixed(2) + 'px,0)'
    left.style.transform = 'translate3d(0,' + (7 * Math.sin(a + 1.9)).toFixed(2) + 'px,0) rotateY(' + (S.rot + 2 * Math.sin(a + 0.6)).toFixed(2) + 'deg)'
    right.style.transform = 'translate3d(0,' + (7 * Math.sin(a + 4.1)).toFixed(2) + 'px,0) rotateY(' + (-S.rot + 2 * Math.sin(a + 3.6)).toFixed(2) + 'deg)'
    $('glow').style.transform = 'scale(' + (1 + 0.05 * Math.sin(2 * a)).toFixed(4) + ')'
    return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  }
  window.ready = Promise.all([...document.images].map((i) => i.decode()))
</script></body></html>`
}

async function main() {
  // Electron puts its own flags before ours; ours start after the script path.
  const argv = process.argv.slice(process.argv.findIndex((a) => a.endsWith('whats-new-mobile-clip.cjs')) + 1)
  const opts = parseArgs(argv)
  const rawDir = path.join(opts.mobile, 'store-assets', 'play', 'raw')
  const shots = {}
  for (const name of [...CENTER, LEFT, RIGHT]) {
    const file = path.join(rawDir, name + '.png')
    if (!fs.existsSync(file)) throw new Error(`Missing screenshot: ${file} (pass --mobile <noteflow-mobile checkout>)`)
    shots[name] = file
  }

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nf-mobile-clip-'))
  const framesDir = opts.frames || path.join(work, 'frames')
  fs.mkdirSync(framesDir, { recursive: true })
  const htmlPath = path.join(work, 'scene.html')
  fs.writeFileSync(htmlPath, sceneHtml(shots))

  const win = new BrowserWindow({
    width: W * SCALE, height: H * SCALE, show: false, frame: false, useContentSize: true,
    webPreferences: { offscreen: true, backgroundThrottling: false },
  })
  const wc = win.webContents
  await win.loadFile(htmlPath)
  wc.setZoomFactor(SCALE)
  await wc.executeJavaScript('window.ready.then(() => true)')

  const total = DURATION * FPS
  for (let f = 0; f < total; f++) {
    await wc.executeJavaScript(`window.render(${f / FPS})`)
    const img = await wc.capturePage()
    const size = img.getSize()
    if (size.width !== W * SCALE || size.height !== H * SCALE) throw new Error(`Unexpected frame size ${size.width}×${size.height}`)
    fs.writeFileSync(path.join(framesDir, String(f).padStart(4, '0') + '.png'), img.toPNG())
  }
  win.destroy()

  // Numbered constant-rate sequence (not a concat list with durations, which quantises timing).
  fs.mkdirSync(opts.out, { recursive: true })
  const seq = ['-framerate', String(FPS), '-i', path.join(framesDir, '%04d.png')]
  const scale = `scale=${W}:${H}:flags=lanczos`
  ffmpeg([...seq, '-vf', `${scale},format=yuv420p`, '-c:v', 'libvpx-vp9', '-crf', '34', '-b:v', '0', '-row-mt', '1',
    '-deadline', 'good', '-cpu-used', '1', '-pix_fmt', 'yuv420p', '-an', path.join(opts.out, 'mobile.webm')])
  // Poster = frame 0, which is also where the loop restarts. 256-colour palette like the other posters.
  ffmpeg(['-i', path.join(framesDir, '0000.png'), '-frames:v', '1', '-vf',
    `${scale},split[a][b];[a]palettegen=max_colors=256:stats_mode=single[p];[b][p]paletteuse=dither=sierra2_4a`,
    '-compression_level', '9', path.join(opts.out, 'mobile.png')])

  fs.rmSync(work, { recursive: true, force: true })
  for (const f of ['mobile.webm', 'mobile.png']) {
    console.log(`${path.join(opts.out, f)}  ${(fs.statSync(path.join(opts.out, f)).size / 1024).toFixed(0)} KB`)
  }
}

app.whenReady().then(main).then(() => app.quit(), (err) => {
  console.error(err && err.stack ? err.stack : err)
  app.exit(1)
})
