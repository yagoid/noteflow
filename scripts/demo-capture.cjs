// ─────────────────────────────────────────────────────────────────────────────
// demo-capture.cjs — records the showcase video of the landing page (and the README GIF) from
// the real app, driven by a fixed script over the demo notebook. Machinery: lib/capture-kit.cjs.
//
// Usage:
//   node scripts/demo-capture.cjs [--app <dir>] [--theme dark|light|all] [--video-out <dir>]
//                                 [--shots-out <dir>] [--marketing <dir>] [--samples <dir>]
//                                 [--frames <dir>] [--no-gif] [--explore <dir>]
//
//   --app        app dir to launch (needs a built dist/ + dist-electron/). Default: repo root.
//   --theme      dark (NoteFlow Dark) | light (NoteFlow Light) | all (default).
//   --video-out  default docs/public/video → demo-<theme>.mp4 + demo-<theme>.webm + the poster
//                demo-<theme>.webp (first frame).
//   --shots-out  default docs/public/screenshots → demo-dark.gif (README, dark take only).
//   --marketing  also write a high-quality demo-<theme>.mp4 (1280 wide, H.264 crf 17) here.
//   --samples    write 8 sample PNGs per theme here (visual review).
//   --frames     keep the raw captured frames + intermediates here (debug); default: temp, deleted.
//   --no-gif     skip the README GIF.
//   --explore    no recording: seed, then save screenshots of the first frame and the agents view here.
//
// The take (~33 s, UI in English) runs over the fuller demo notebook (~50 notes, many links), its
// Work notes rewritten for developers (a release, bug triage, tech debt) + the agents-view clip's
// projects with their agent tasks: the note's section map → switch section and add a task → "/"
// inserts a custom snippet → sidebar: a note's folded map unfolds and resting on a cell shows the
// landscape section preview → resting on a collapsed group peeks at its notes → a folder gets a
// custom icon from its context menu → Ctrl+S pops the section out as a sticky (composited over the
// main window) and its title dropdown switches section → the brain view opens on its agents view:
// another project, a running task, and the report of one to review. The end crossfades into the
// first frame so the loop restarts cleanly. The GIF is a ~13 s montage of the liveliest parts.
//
// Effects / safety (same rules as whats-new-capture.cjs):
//   - Throwaway Electron profile + notes dir under the OS temp dir, deleted at the end. Demo notes
//     (and the projects' agent.md, with the CLI's own serializer) are written as v2 folders
//     directly — never through the NoteFlow CLI (it would push to the real NoteFlow Cloud
//     account). No GitHub / Cloud connection, no AI; nothing runs an agent.
//   - Only the Electron processes launched here are closed. Windows open on screen while
//     recording: do not use the mouse/keyboard on them meanwhile.
//   - Capture = CDP screencast at DPR 1.5 → 1280×820, 30 fps. webm = VP9, mp4 = H.264 (faststart),
//     posters = webp, GIF = 760 px wide with its own palette (≤ ~5 MB).
//   Requires: playwright (devDependency) and ffmpeg in the PATH. Review the result by eye.
//   The short feature clips of the landing mosaic are recorded by mosaic-capture.cjs.
// ─────────────────────────────────────────────────────────────────────────────
const HELP_LINES = 41

const fs = require('fs')
const os = require('os')
const path = require('path')
const {
  REPO, sleep, launchElectron, closeApp, injectOverlay, actor, startRecording, writeConcat,
  ffmpeg, probeDuration, sampleFrames, focusEditorEnd, reloadMain, makeMask, makeShadow, clipTime,
} = require('./lib/capture-kit.cjs')
const { ID, demoContent, seedNotes } = require('./lib/demo-notes.cjs')
const { PROJECTS, SELECTED, addProjectNotes, writeAgentDocs, fakeProjectFolders, detailScroller, scrollDetail } = require('./agents-view-capture.cjs')

const SIZE = { width: 1120, height: 717 } // CSS px of the window (≈ the 1280×820 frame, scaled)
const OUT_W = 1280
const OUT_H = 820
const SPEED = 1.2 // playback speed-up of the take
const STICKY = { x: 735, y: 236, width: 345, height: 330 } // sticky bounds, relative to the main window

const THEMES = {
  dark: { id: 'noteflow-dark', video: 'demo-dark', gif: 'demo-dark.gif', ink: '255,255,255' },
  light: { id: 'noteflow-light', video: 'demo-light', gif: null, ink: '22,34,58' },
}

function parseArgs(argv) {
  const o = {
    app: REPO, theme: 'all', videoOut: path.join(REPO, 'docs', 'public', 'video'),
    shotsOut: path.join(REPO, 'docs', 'public', 'screenshots'), marketing: null, samples: null, frames: null, gif: true, scale: 1.5,
    explore: null,
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => argv[++i]
    if (a === '--app') o.app = path.resolve(next())
    else if (a === '--theme') o.theme = next()
    else if (a === '--video-out') o.videoOut = path.resolve(next())
    else if (a === '--shots-out') o.shotsOut = path.resolve(next())
    else if (a === '--marketing') o.marketing = path.resolve(next())
    else if (a === '--samples') o.samples = path.resolve(next())
    else if (a === '--frames') o.frames = path.resolve(next())
    else if (a === '--no-gif') o.gif = false
    else if (a === '--explore') o.explore = path.resolve(next())
    else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(0, HELP_LINES).join('\n')); process.exit(0) }
    else throw new Error(`Unknown argument: ${a}`)
  }
  if (!['dark', 'light', 'all'].includes(o.theme)) throw new Error('--theme must be dark, light or all')
  return o
}

// ── Demo notebook (English, for developers) ──────────────────────────────────
const rel = (name, noteId, secId) => `[${name}](noteflow://${noteId}/${secId})`

// The Work notes on screen, rewritten for developers: { noteId: { title, sections: { secId: [name,
// content] }, extra: [section…] } }. Ids stay, so the links of the rest of the notebook still land.
const DEV = {
  [ID.launch]: {
    title: 'Lumen v2.0 release',
    sections: {
      sroadm: ['Release plan', [
        '## v2.0 release plan',
        '',
        'Ship **v2.0** in three steps, one a week, behind the `v2` flag:',
        '',
        '- **RC 1** — internal dogfooding, crash reports on',
        '- **RC 2** — beta channel, auto-update from v1.9',
        '- **GA** — stable channel + changelog',
        '',
        `Blocked by ${rel('Endpoints', ID.api, 'sendpt')} and ${rel('Components', ID.design, 'scompo')}.`,
      ].join('\n')],
      stasks: ['Tasks', [
        '- [x] Freeze the public API',
        '- [x] Upgrade to Electron 35',
        '- [ ] Write the migration guide',
        '- [ ] Sign the Windows and macOS builds',
        '- [ ] Smoke-test auto-update from v1.9',
        '',
        `Open bugs: ${rel('Triage', ID.hiring, 'scandi')}`,
      ].join('\n')],
      smeetn: ['Changelog', [
        '### Added',
        '- Offline mode for the sync engine',
        '- `Ctrl+K` command palette',
        '',
        '### Fixed',
        '- Memory leak in the file watcher',
        '- Crash when a note is renamed while syncing',
      ].join('\n')],
    },
    extra: [
      { id: 'sfaqxx', name: 'Migration guide', content: '- Config moves from `lumen.json` to `lumen.config.ts`\n- `sync.interval` is now in **seconds**\n- Run `lumen migrate` once; it backs up the old config' },
      { id: 'spress', name: 'Known issues', content: '- [ ] Tray icon blurry on 150% scaling\n- [x] Slow first sync with 10k+ notes' },
    ],
  },
  [ID.hiring]: {
    title: 'Bug triage',
    sections: {
      scandi: ['Triage', `- **#482** — import stuck at 90%\n- **#487** — wrong contrast in dark tables\n- **#491** — watcher misses renames on network drives\n\nRules: ${rel('Severity', ID.hiring, 'sloopx')}`],
      sloopx: ['Severity', '1. **P0** — data loss: fix now\n2. **P1** — broken flow: this sprint\n3. **P2** — has a workaround\n4. **P3** — polish'],
    },
    extra: [
      { id: 'shirx0', name: 'Repro steps', content: '1. Open a vault with 10k notes\n2. Rename a folder from the file manager\n3. The sidebar still shows the old name' },
      { id: 'shirx1', name: 'Flaky tests', content: '- [ ] `sync.e2e` times out on Windows CI\n- [x] `watcher.test` races on macOS' },
    ],
  },
  [ID.okrs]: {
    title: 'Engineering OKRs',
    sections: {
      sq4gol: ['Q4 goals', `- Ship v2.0 (${rel('Release plan', ID.launch, 'sroadm')})\n- p95 sync under **300 ms**\n- Zero flaky tests`],
      smetri: ['Metrics', '- Crash-free sessions: **99.6%**\n- p95 sync: **420 ms**\n- CI time: **11 min**'],
    },
  },
  [ID.research]: {
    title: 'Tech debt',
    sections: {
      sinter: ['Hot spots', '- `SyncEngine` — 1,400 lines, no tests around conflicts\n- The settings store still uses callbacks\n- Two date libraries in the bundle'],
      sinsig: ['Plan', `- One refactor per sprint, behind tests first\n- Feeds into ${rel('Release plan', ID.launch, 'sroadm')}`],
    },
  },
}

const TEXT = {
  snippets: [
    { name: 'Daily standup', content: '### Standup — {date:dddd, MMMM D}\n\n- **Yesterday:** fixed the watcher leak\n- **Today:** release checklist\n- **Blockers:** flaky CI on Windows' },
    { name: 'Bug report', content: '## Bug — {date:DD-MM-YYYY}\n\n**Steps:**\n1. \n\n**Expected:** \n**Actual:** ' },
    { name: 'PR description', content: '## What\n\n## Why\n\n## How to test\n- [ ] ' },
  ],
  newTask: 'Tag v2.0.0-rc.1',
  snippetQuery: 'stand',
  ui: {
    openAgents: 'Open agents view', closeAgents: 'Close agents view', changeIcon: 'Change icon', iconPick: 'Projects', switchSection: 'Switch section',
  },
  // The cells the take rests on / picks.
  tasksTab: 'Tasks', previewCell: 'Severity', stickyHover: 'Migration guide', stickyPick: 'Release plan',
  project: 'Lumen Desktop', runningCard: 'Running tasks jump',
}

const PROJECT_IDS = new Set(PROJECTS.map((p) => p.id))

function seed(theme) {
  return ({ notes, profile }) => {
    // The fuller notebook: a busy brain. Its extra notes sit in the collapsed groups/folders below.
    seedNotes(notes, 'en', {}, (c) => {
      // No favourites: the sidebar shows the groups (and the collapsed ones) without scrolling.
      for (const n of c.notes) delete n.favorited
      for (const n of c.notes) {
        const dev = DEV[n.id]
        if (!dev) continue
        n.title = dev.title
        for (const s of n.sections) if (dev.sections[s.id]) [s.name, s.content] = dev.sections[s.id]
        if (dev.extra) n.sections.push(...dev.extra)
      }
      addProjectNotes(c)
      // The Work projects go in the collapsed Engineering folder, so the Work group keeps its rows
      // and the collapsed groups stay on screen without scrolling.
      for (const n of c.notes) if (PROJECT_IDS.has(n.id) && n.group === ID.gWork) n.folder = ID.fEng
    }, { full: true })
    writeAgentDocs(notes)
    fs.writeFileSync(path.join(notes, 'snippets.json'), JSON.stringify(TEXT.snippets.map((sn, i) => ({
      id: `snipdem${i}`, name: sn.name, content: sn.content, createdAt: new Date().toISOString(), ...(i === 0 ? { isDefault: true } : {}),
    })), null, 2))
    fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
      language: 'en', theme: theme.id, openAtLogin: false,
      // A custom command: nothing on screen names a real agent product.
      agentTasks: { enabled: true, onFinish: 'review', launch: 'terminal', agent: 'custom', agentCommand: 'agent {prompt}' },
      uiState: {
        activeNoteId: ID.launch, activeSectionId: 'sroadm', sidebarMode: 'pinned',
        collapsedGroupIds: [ID.gPersonal, ID.gLearn, ID.gBusiness], collapsedFolderIds: [ID.fEng],
      },
    }, null, 2))
  }
}

// ── The take ─────────────────────────────────────────────────────────────────
async function take(ctx, theme) {
  const { app, page } = ctx
  const a = actor(page)
  const now = () => Date.now() / 1000
  const marks = {}
  const mark = (name) => { marks[name] = now() }
  const cuts = []
  const groupName = (id) => demoContent('en').groups.find((g) => g.id === id).name
  const folderName = (id) => demoContent('en').folders.find((f) => f.id === id).name

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus())
  const rec = await startRecording(page)
  // The cursor fades in after the first frame: that frame is the poster and where the loop lands.
  await sleep(300)
  await a.show(760, 470)
  await sleep(500)

  // 1 · The note's section map: open another section and add a task.
  mark('tabs')
  await a.click(page.locator('.section-map-tab', { hasText: TEXT.tasksTab }).first(), { fx: 0.4, after: 500 })
  await a.click(page.locator('.ProseMirror li[data-type="taskItem"] p').last(), { fx: 0.97, after: 120 })
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await a.type(TEXT.newTask, { min: 28, max: 60 })
  await sleep(450)

  // 2 · "/" lists the custom snippets too.
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await sleep(150)
  await a.type('/', { min: 10, max: 20 })
  await sleep(750)
  await a.type(TEXT.snippetQuery, { min: 70, max: 110 })
  await sleep(550)
  await a.press('Enter', '↵')
  await sleep(1000)

  // 3 · Sidebar: a note's folded map unfolds; resting on a cell shows the section preview.
  mark('map')
  const line = await a.moveTo(page.locator(`button[data-note-id="${ID.hiring}"] .nsm-line`).first(), { fx: 0.3, ms: 850 })
  await page.locator('.nsm-peek .nsm-cell').first().waitFor({ timeout: 4000 })
  await sleep(600)
  await a.move(line.x + 40, line.y + 2, 300)
  await a.moveTo(page.locator('.nsm-peek .nsm-cell', { hasText: TEXT.previewCell }).first(), { fx: 0.45, ms: 450 })
  await page.locator('.section-hover-card').first().waitFor({ timeout: 4000 })
  await sleep(1500)

  // Resting on a collapsed group peeks at its notes.
  const learning = page.locator('.sbg-ghb').filter({ has: page.locator('.sbg-gname', { hasText: groupName(ID.gLearn) }) }).first()
  await a.moveTo(learning, { fx: 0.7, ms: 800 })
  await page.locator('[data-peek-index]').first().waitFor({ timeout: 4000 })
  await sleep(700)
  await a.moveTo(page.locator('[data-peek-index="2"]').first(), { fx: 0.5, fy: 0.3, ms: 550 })
  await sleep(700)
  mark('peekEnd')

  // A folder gets a custom icon from its context menu.
  const folder = page.locator('.sbg-fh', { hasText: folderName(ID.fProduct) }).first()
  await a.click(folder, { fx: 0.3, button: 'right', after: 420 })
  await a.click(page.getByText(TEXT.ui.changeIcon, { exact: true }).first(), { fx: 0.3, after: 380 })
  await a.click(page.locator(`button[aria-label="${TEXT.ui.iconPick}"]`).first(), { after: 300 })
  await a.move(560, 520, 650)
  await sleep(500)

  // 4 · Ctrl+S pops the section out as a sticky; its title dropdown switches section.
  await focusEditorEnd(page)
  const winP = app.waitForEvent('window')
  await a.keys('Control+S')
  const sticky = await winP
  await sticky.waitForLoadState('domcontentloaded')
  await sticky.waitForSelector('.ProseMirror')
  const layout = await app.evaluate(({ BrowserWindow }, S) => {
    const all = BrowserWindow.getAllWindows()
    const main = all.find((w) => !w.webContents.getURL().includes('#'))
    const st = all.find((w) => w.webContents.getURL().includes('#sticky'))
    const m = main.getContentBounds()
    st.setBounds({ x: m.x + S.x, y: m.y + S.y, width: S.width, height: S.height })
    return { main: m, sticky: st.getContentBounds() }
  }, STICKY)
  await sleep(250)
  await injectOverlay(sticky, { ink: theme.ink })
  const srec = await startRecording(sticky)
  await sleep(700)
  const s = actor(sticky)
  const trigger = sticky.locator(`button[title="${TEXT.ui.switchSection}"]`).first()
  const tb = await trigger.boundingBox()
  const off = { x: layout.sticky.x - layout.main.x, y: layout.sticky.y - layout.main.y }
  const target = { x: tb.x + tb.width * 0.4, y: tb.y + tb.height / 2 }
  // Hand the cursor over to the sticky at the same on-screen spot.
  await a.move(target.x + off.x, target.y + off.y, 800)
  await a.hide()
  await s.show(target.x, target.y)
  mark('sticky')
  await s.click(trigger, { fx: 0.4, ms: 120, after: 650 })
  await s.moveTo(sticky.locator('[role="menuitemradio"]', { hasText: TEXT.stickyHover }).first(), { fx: 0.35, ms: 450 })
  await sleep(250)
  await s.click(sticky.locator('[role="menuitemradio"]', { hasText: TEXT.stickyPick }).first(), { fx: 0.35, ms: 450, after: 300 })
  await s.move(target.x + 30, target.y + 150, 600)
  mark('stickyDone')
  await sleep(900)
  // Hidden step (cut): close the sticky, back to the main window.
  const c0 = now()
  const stickyEnd = c0
  const stickyRec = await srec.stop()
  await app.evaluate(({ BrowserWindow }) => {
    const st = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#sticky'))
    if (st) st.close()
    BrowserWindow.getAllWindows()[0].focus()
  })
  await sleep(400)
  await a.show(target.x + off.x + 30, target.y + off.y + 150)
  await sleep(100)
  cuts.push([c0, now()])

  // 5 · The brain view opens on its agents view: another project, a running task (its percent and
  // what the agent is doing now) and the report of a task to review, down to the files it changed.
  await sleep(200)
  mark('agents')
  await a.click(page.locator(`button[title^="${TEXT.ui.openAgents}"]`).first(), { after: 0 })
  await page.locator('.av-card').first().waitFor({ timeout: 10000 })
  await sleep(1300)
  await a.click(page.locator('.av-chip-h', { hasText: TEXT.project }).first(), { fx: 0.4, ms: 750, after: 900 })
  const card = (text) => page.locator('.av-card', { hasText: text }).first()
  await a.moveTo(card(TEXT.runningCard), { fx: 0.55, fy: 0.45, ms: 750 })
  await sleep(900)
  // The task to review sits lower in the column: scroll it into view, as a trackpad would.
  for (let i = 0; i < 12; i++) {
    const b = await card(SELECTED).boundingBox()
    if (b && b.y + b.height < SIZE.height - 60) break
    await page.mouse.wheel(0, 90)
    await sleep(90)
  }
  await sleep(400)
  mark('open')
  await a.click(card(SELECTED), { fx: 0.45, fy: 0.45, ms: 750, after: 0 })
  await page.locator('.av-detail.is-open').waitFor({ timeout: 5000 })
  await sleep(250)
  const sc = await detailScroller(page)
  if (!sc) throw new Error('the task detail does not scroll')
  await a.move(sc.x + sc.w * 0.88, sc.y + sc.h * 0.42, 700)
  await sleep(1000)
  await scrollDetail(page, sc.max, 1600)
  mark('agentsEnd')
  await sleep(1500)
  return { rec: await rec.stop(), sticky: stickyRec, stickyEnd, layout, cuts, marks }
}

// ── Encoding ─────────────────────────────────────────────────────────────────
// Main window frames (+ the sticky composited over it at its real offset) → lossless 1280×820.
function encodeMaster(result, work, scale) {
  const { rec, sticky, stickyEnd, layout, cuts } = result
  const main = writeConcat(rec, path.join(work, 'main'), { cuts, speed: SPEED })
  const master = path.join(work, 'master.mkv')
  if (!sticky || !sticky.frames.length) {
    ffmpeg(['-f', 'concat', '-safe', '0', '-i', main.listPath, '-vf', `fps=30,scale=${OUT_W}:${OUT_H}:flags=lanczos,format=yuv444p`,
      '-c:v', 'ffv1', '-an', master])
    return master
  }
  const st = writeConcat(sticky, path.join(work, 'sticky'), { from: rec.t0, to: stickyEnd, cuts, speed: SPEED })
  const px = (v) => Math.round(v * scale)
  const sm = px(26)
  const sMask = path.join(work, 'smask.png'); makeMask(sMask, st.frameW, st.frameH, px(8))
  const sSh = path.join(work, 'sshadow.png'); makeShadow(sSh, st.frameW, st.frameH, sm, 165)
  const x = px(layout.sticky.x - layout.main.x), y = px(layout.sticky.y - layout.main.y)
  const appear = clipTime(sticky.frames[0].ts, rec.t0, cuts, SPEED).toFixed(3)
  const gone = clipTime(stickyEnd, rec.t0, cuts, SPEED).toFixed(3)
  const on = `enable='between(t,${appear},${gone})'`
  const fc = [
    '[0:v]fps=30,format=rgba[m]',
    `[1:v]fps=30,format=rgba[sv]`, '[2:v]format=gray[sk]', `[sv][sk]alphamerge,fade=t=in:st=${appear}:d=0.2:alpha=1[st]`,
    `[3:v]format=rgba,fade=t=in:st=${appear}:d=0.2:alpha=1[sh]`,
    `[m][sh]overlay=${x - sm}:${y - sm + px(10)}:${on}[b1]`,
    `[b1][st]overlay=${x}:${y}:eof_action=pass:${on}[b2]`,
    `[b2]scale=${OUT_W}:${OUT_H}:flags=lanczos,format=yuv444p[out]`,
  ].join(';')
  ffmpeg(['-f', 'concat', '-safe', '0', '-i', main.listPath, '-f', 'concat', '-safe', '0', '-i', st.listPath,
    '-loop', '1', '-framerate', '30', '-i', sMask, '-loop', '1', '-framerate', '30', '-i', sSh,
    '-filter_complex', fc, '-map', '[out]', '-t', main.duration.toFixed(3), '-c:v', 'ffv1', '-an', master])
  return master
}

// The loop: the last 0.5 s crossfade into the first frame, so the restart is seamless.
function encodeLoop(master, work) {
  const first = path.join(work, 'first.png')
  ffmpeg(['-i', master, '-frames:v', '1', first])
  const dur = probeDuration(master)
  const looped = path.join(work, 'looped.mkv')
  ffmpeg(['-i', master, '-loop', '1', '-framerate', '30', '-t', '0.6', '-i', first, '-filter_complex',
    `[0:v]settb=1/30[m];[1:v]format=yuv444p,fps=30,settb=1/30[f];[m][f]xfade=transition=fade:duration=0.5:offset=${(dur - 0.5).toFixed(3)},format=yuv444p[out]`,
    '-map', '[out]', '-c:v', 'ffv1', '-an', looped])
  return looped
}

// Constant quality with a bitrate ceiling: the zoomed, turning brain (thousands of moving
// wireframe lines) would otherwise eat most of the file in a couple of seconds.
function encodeVideos(looped, base) {
  ffmpeg(['-i', looped, '-vf', 'format=yuv420p', '-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '1400k', '-row-mt', '1',
    '-deadline', 'good', '-cpu-used', '1', '-an', base + '.webm'])
  ffmpeg(['-i', looped, '-vf', 'format=yuv420p', '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '22', '-tune', 'animation',
    '-maxrate', '1800k', '-bufsize', '3600k', '-profile:v', 'high', '-movflags', '+faststart', '-an', base + '.mp4'])
}

// The poster is the first frame (no cursor yet), so poster → video → loop is seamless.
function encodePoster(master, at, file) {
  ffmpeg(['-ss', at.toFixed(3), '-i', master, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '85', file])
}

// Marketing master: same take, higher quality (H.264 crf 17, 1280 wide).
function encodeMarketing(looped, file) {
  ffmpeg(['-i', looped, '-vf', 'format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-profile:v', 'high',
    '-movflags', '+faststart', '-an', file])
}

// README GIF: hard-cut montage of [from, to] ranges (seconds in the master), own palette.
function encodeGif(master, ranges, file, { width = 760, fps = 12 } = {}) {
  const parts = ranges.map(([s, e], i) => `[0:v]trim=start=${s.toFixed(3)}:end=${e.toFixed(3)},setpts=PTS-STARTPTS[p${i}]`)
  const fc = [
    ...parts,
    `${ranges.map((_, i) => `[p${i}]`).join('')}concat=n=${ranges.length}:v=1:a=0,fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b]`,
    '[a]palettegen=max_colors=192:stats_mode=diff[p]',
    '[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle[out]',
  ].join(';')
  ffmpeg(['-i', master, '-filter_complex', fc, '-map', '[out]', '-loop', '0', file])
}

// ── Runner ───────────────────────────────────────────────────────────────────
// Before the take: the projects' folders, the brain view in its agents mode, warmed up once.
async function prepare(ctx) {
  const { page } = ctx
  await fakeProjectFolders(ctx.app)
  await page.evaluate(() => {
    localStorage.setItem('noteflow:brain-view-mode', 'agents')
    localStorage.setItem('noteflow:agents-show-done', '0')
  })
  await reloadMain(ctx)
  // Warm the view once (graph + scene + cards) so it opens at full speed during the take.
  await page.locator(`button[title^="${TEXT.ui.openAgents}"]`).first().click()
  await page.locator('.av-card').first().waitFor({ timeout: 20000 })
  await sleep(3000)
  await page.locator(`button[title^="${TEXT.ui.closeAgents}"]`).first().click()
  // No focus ring left on the titlebar's brain button / pointer over it in the first frame.
  await page.evaluate(() => document.activeElement?.blur())
  await page.mouse.move(760, 470)
  await sleep(800)
}

// --explore: screenshots of the first frame and of the agents view, to review the content.
async function explore(ctx, out, themeKey) {
  const { page } = ctx
  const shot = (name) => page.screenshot({ path: path.join(out, `explore-${themeKey}-${name}.png`) })
  await shot('1-start')
  await page.locator(`button[title^="${TEXT.ui.openAgents}"]`).first().click()
  await page.locator('.av-card').first().waitFor({ timeout: 10000 })
  await sleep(1500)
  await shot('2-agents')
  await page.locator('.av-chip-h', { hasText: TEXT.project }).first().click()
  await sleep(1200)
  await shot('3-project')
  await page.locator('.av-card', { hasText: SELECTED }).first().click()
  await sleep(1800)
  await shot('4-detail')
}

async function recordTheme(opts, themeKey, work) {
  const theme = THEMES[themeKey]
  const ctx = await launchElectron({ appDir: opts.app, scale: opts.scale, size: SIZE, seed: seed(theme), tmpPrefix: 'nf-demo-' })
  let result
  try {
    await prepare(ctx)
    if (opts.explore) { await explore(ctx, opts.explore, themeKey); return [] }
    await injectOverlay(ctx.page, { ink: theme.ink })
    result = await take(ctx, theme)
  } finally {
    await closeApp(ctx)
  }
  const dir = path.join(work, themeKey)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  const t = (name) => clipTime(result.marks[name], result.rec.t0, result.cuts, SPEED)
  // Where each part starts in the video: on a busy machine every step is slower and the take long.
  console.log(`  marks: ${Object.keys(result.marks).map((k) => `${k} ${t(k).toFixed(1)}s`).join(', ')}`)
  const master = encodeMaster(result, dir, opts.scale)
  const looped = encodeLoop(master, dir)
  const base = path.join(opts.videoOut, theme.video)
  encodeVideos(looped, base)
  encodePoster(master, 0, base + '.webp')
  const out = [base + '.webm', base + '.mp4', base + '.webp']
  if (opts.marketing) {
    const mk = path.join(opts.marketing, theme.video + '.mp4')
    encodeMarketing(looped, mk)
    out.push(mk)
  }
  if (opts.gif && theme.gif) {
    const gif = path.join(opts.shotsOut, theme.gif)
    // Section map → folded map + preview + group peek → sticky dropdown → a task's report in the agents view.
    encodeGif(master, [[t('tabs'), t('tabs') + 1.6], [t('map') + 0.2, t('peekEnd') - 0.4], [t('sticky'), t('stickyDone')], [t('open') - 0.3, t('agentsEnd') + 0.5]], gif)
    out.push(gif)
  }
  if (opts.samples) sampleFrames(base + '.webm', opts.samples, 8)
  return out
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (!fs.existsSync(path.join(opts.app, 'dist', 'index.html')) || !fs.existsSync(path.join(opts.app, 'dist-electron', 'main.js'))) {
    throw new Error(`${opts.app} has no built dist/ + dist-electron/ (run npm run build there)`)
  }
  for (const d of [opts.videoOut, opts.shotsOut, opts.marketing, opts.explore]) if (d) fs.mkdirSync(d, { recursive: true })
  const work = opts.frames || fs.mkdtempSync(path.join(os.tmpdir(), 'nf-demo-frames-'))
  const themes = opts.theme === 'all' ? ['dark', 'light'] : [opts.theme]
  try {
    for (const key of themes) {
      console.log(`- ${key} …`)
      for (const file of await recordTheme(opts, key, work)) {
        const kb = (fs.statSync(file).size / 1024).toFixed(0)
        const dur = file.endsWith('.webp') ? '' : `${probeDuration(file).toFixed(1)}s, `
        console.log(`  ${path.relative(REPO, file)}: ${dur}${kb} KB`)
      }
    }
  } finally {
    if (!opts.frames) fs.rmSync(work, { recursive: true, force: true })
  }
}

if (require.main === module) {
  main().catch((err) => { console.error(err); process.exit(1) })
}
