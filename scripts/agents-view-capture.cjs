// ─────────────────────────────────────────────────────────────────────────────
// agents-view-capture.cjs — records a ~10 s clip of the agents view of the brain: the view is
// open over the turning brain with four projects full of agent tasks (running with their
// percent, to review, queued, waiting, failed, not handed over); the pointer rests on a running
// task, opens the detail of one to review and scrolls its report (results table, a diagram, the
// files it changed). For the website / social posts: one take per theme, made from the real app.
// Outside the repo (like mosaic-capture.cjs --marketing): nothing in docs/ uses it yet. Its
// projects and helpers are exported for demo-capture.cjs, whose take ends on this view.
//
// Usage:
//   node scripts/agents-view-capture.cjs [--app <dir>] [--theme dark|light|all] [--out <dir>]
//                                        [--scale <dpr>] [--explore] [--frames <dir>] [--no-gif]
//
//   --app      app dir to launch (needs a built dist/ + dist-electron/). Default: repo root.
//   --theme    dark (NoteFlow Dark) | light (NoteFlow Light) | all (default).
//   --out      where agents-view-<theme>.{mp4,webm,webp,gif} go. Default: <OS temp>/noteflow-agents-view.
//   --scale    device pixel ratio of the capture (default 1.5; the output is scaled to OUT).
//   --explore  no recording: seed, open the view, save screenshots (+ the detail's) to --out.
//   --frames   keep the raw frames + intermediates here (debug); default: temp, deleted.
//
// Effects / safety (same rules as demo-capture.cjs / whats-new-capture.cjs):
//   - Throwaway Electron profile + notes dir under the OS temp dir, deleted at the end. The demo
//     notebook and the project notes are written as v2 folders, and their agent.md with the CLI's
//     own serializer — never through the NoteFlow CLI (its NoteFlow Cloud session is not isolated
//     by NOTEFLOW_NOTES_DIR). No GitHub / Cloud connection; nothing runs an agent.
//   - Everything on screen is made up: projects, tasks, reports, machine name ("alex-pc"). The
//     agent's name is left out (no product named on screen).
//   - Capture = the main window's frames from the main process (beginFrameSubscription: the brain
//     turns all along) → 30 fps sequence → H.264 / VP9, the end crossfaded into the first frame.
//   - Every step is wall-clock: on a busy machine the take plays in slow motion. The script warns
//     when the take ran long or below 24 frames/s; record it again with the machine idle.
//   Requires: playwright (devDependency) and ffmpeg in the PATH. Review the result by eye.
// ─────────────────────────────────────────────────────────────────────────────
const HELP_LINES = 32

const fs = require('fs')
const os = require('os')
const path = require('path')
const {
  REPO, sleep, launchElectron, closeApp, injectOverlay, actor, startFrameRecording, writeSequence,
  ffmpeg, probeDuration, reloadMain,
} = require('./lib/capture-kit.cjs')
const { ID, seedNotes } = require('./lib/demo-notes.cjs')

const SIZE = { width: 1488, height: 992 } // CSS px of the window (3:2, like a laptop screen)
const OUT_W = 1488
const OUT_H = 992
const FPS = 30
const SPEED = 1
const MACHINE = 'alex-pc'

const THEMES = {
  dark: { id: 'noteflow-dark', name: 'dark', ink: '255,255,255' },
  light: { id: 'noteflow-light', name: 'light', ink: '22,34,58' },
}

function parseArgs(argv) {
  const o = { app: REPO, theme: 'all', out: path.join(os.tmpdir(), 'noteflow-agents-view'), scale: 1.5, explore: false, frames: null, gif: true }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => argv[++i]
    if (a === '--app') o.app = path.resolve(next())
    else if (a === '--theme') o.theme = next()
    else if (a === '--out') o.out = path.resolve(next())
    else if (a === '--scale') o.scale = Number(next())
    else if (a === '--explore') o.explore = true
    else if (a === '--frames') o.frames = path.resolve(next())
    else if (a === '--no-gif') o.gif = false
    else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(0, HELP_LINES).join('\n')); process.exit(0) }
    else throw new Error(`Unknown argument: ${a}`)
  }
  if (!['dark', 'light', 'all'].includes(o.theme)) throw new Error('--theme must be dark, light or all')
  return o
}

// ── The projects (notes with agent tasks) ────────────────────────────────────
// Task: { t: first line (the title), brief?: continuation lines, id?, state?, checked?, meta?, report? }
// meta: minutes ago for started / finished / signal; percent / progress / question / failReason;
// branch / commits / files (gitFiles entries) for a finished one.
const P = { atlas: 'natlas01', desk: 'nlumend1', mobile: 'nlumenm1', folio: 'nportf01' }
const SELECTED = 'Speed up the landing\'s first load'

const REPORT_SPEED = `## First load: 2.8 s → 1.1 s

### What I did
- **Deferred the three demo videos.** The poster shows at once; each video loads when it scrolls into view (\`preload="none"\` + an \`IntersectionObserver\`).
- **Split the bundle.** The FAQ, the pricing toggle and the changelog load on demand: JS on first load went from **412 KB to 168 KB**.
- **Self-hosted the two fonts** with \`font-display: swap\` and preloaded the one above the fold.
- **Inlined the critical CSS** (6 KB); the rest loads without blocking the first paint.

### Result
| Mobile, median of 5 runs | Before | After |
|---|---|---|
| Largest contentful paint | 2.8 s | **1.1 s** |
| Total blocking time | 340 ms | **40 ms** |
| Lighthouse performance | 71 | **98** |

### How the page loads now
<!-- drawing -->
\`\`\`mermaid
flowchart LR
  A[HTML + critical CSS] --> B[Hero + poster]
  B --> C{In view?}
  C -->|yes| D[Demo video]
  C -->|later| E[FAQ · pricing]
\`\`\`
<!-- /drawing -->

Nothing changes on screen: checked in light and dark, on desktop and on a phone. Ready to merge.`

const FILES_SPEED = [
  'M 48 21 web/index.html', 'A 64 0 web/src/lazyVideos.ts', 'M 36 12 web/src/main.ts', 'M 18 30 web/src/styles/base.css',
  'A 22 0 web/src/styles/critical.css', 'M 9 4 web/src/pricing.ts', 'M 7 3 web/src/faq.ts', 'A - - web/public/fonts/inter-var.woff2',
  'M 12 2 web/vite.config.ts', 'A 41 0 web/tests/lazyVideos.test.ts', 'M 6 1 web/README.md',
]

const PROJECTS = [
  {
    id: P.atlas, title: 'Atlas API', group: ID.gBusiness, daysAgo: 2,
    sections: [
      { id: 'saendp', name: 'Endpoints', tasks: [
        { t: 'Rate-limit the public endpoints per API key, with a clear 429 and a Retry-After header', id: 'ar7k2', state: 'waiting',
          meta: { started: 34, signal: 6, percent: 40, question: 'Limit per key: 600 or 1,000 requests a minute? The free plan could get half.' } },
        { t: 'Move the webhooks worker to the new job queue and drain the old one', id: 'aw3m9', state: 'failed',
          meta: { started: 58, finished: 41, failReason: 'Staging refused the migration: the worker role has no permission on the jobs table.' } },
        { t: 'Cursor pagination for GET /v1/invoices, keeping the offset for old clients', id: 'ap5q1', state: 'review',
          meta: { started: 140, finished: 96, branch: 'feat/invoices-cursor', commits: 2, files: ['M 84 22 src/routes/invoices.ts', 'A 57 0 src/lib/cursor.ts', 'A 73 0 tests/invoices.test.ts'] },
          report: '## Cursor pagination is in\n\n- `GET /v1/invoices?cursor=…&limit=50`, ordered by `created_at, id`.\n- The old `offset` still works and answers with a `Deprecation` header.\n- 9 new tests; the whole suite passes.' },
        { t: 'Write the OpenAPI spec for /v1/customers, with examples for every error', id: 'ao8d4', state: 'review',
          meta: { started: 210, finished: 172, branch: 'docs/customers-openapi', commits: 1, files: ['A 412 0 openapi/customers.yaml'] },
          report: '## Spec ready\n\n`openapi/customers.yaml`: 6 operations, their schemas and an example for each error (400, 401, 404, 409, 429).' },
        { t: 'Add request ids to every log line and return them in the X-Request-Id header', id: 'ai2n6', state: 'done', checked: true, meta: { started: 400, finished: 380 } },
        { t: 'Drop the v0 endpoints, unused for 90 days', checked: true },
      ] },
    ],
  },
  {
    id: P.desk, title: 'Lumen Desktop', group: ID.gWork, daysAgo: 0,
    sections: [
      { id: 'sdimpr', name: 'Improvements', tasks: [
        { t: 'Cut the time the app and its sticky notes take to open at login: measure first, then lazy-load what is not on screen' },
        { t: 'Rethink checklist reminders: snooze from the notification, repeat weekly and a morning digest' },
        { t: 'Edit text in place in the last column of the All content view, as the editor does', id: 'dk3m9', state: 'review',
          meta: { started: 175, finished: 128, branch: 'feat/content-inline-edit', commits: 2, files: ['M 96 31 src/components/Content/ContentColumn.tsx', 'M 22 4 src/stores/contentStore.ts', 'A 88 0 tests/contentEdit.test.ts'] },
          report: '## Inline editing in the last column\n\n- A click on the text turns it into the editor; Escape or a click outside saves it.\n- Undo works across the switch.\n- 11 new tests.' },
        { t: 'Settings → AI: an Off option that hides the assistant, its buttons and its shortcuts everywhere' },
        { t: 'In the task detail, list the files the agent changed with the lines added and removed', id: 'dq7x2', state: 'queued' },
        { t: 'Remember the width of the side panel per window', id: 'dd1a1', state: 'done', checked: true, meta: { started: 900, finished: 870 } },
        { t: 'Paste images from the clipboard into a section', checked: true },
        { t: 'Ctrl+K opens the command palette from any view', checked: true },
      ] },
      { id: 'sdbugs', name: 'Bugs', tasks: [
        { t: 'Running tasks jump to the top of the list on every progress report, so the order keeps changing', id: 'dr4t8', state: 'running',
          meta: { started: 23, signal: 1, percent: 85, progress: 'Waiting for the test suite (2 failures, checking them)' } },
        { t: 'Moving a project to another folder loses its running agent until the app restarts', id: 'dw2c6', state: 'running',
          meta: { started: 31, signal: 2, percent: 70, progress: 'Fix in; running lint, build and tests' } },
        { t: 'The sticky note forgets its size after sleep', id: 'db5h3', state: 'done', checked: true, meta: { started: 1300, finished: 1270 } },
        { t: 'Dates in the timeline ignore the 12-hour clock setting', checked: true },
        { t: 'Search misses accented words', checked: true },
      ] },
      { id: 'sdwebs', name: 'Website', tasks: [
        { t: 'Gap pages, one at a time and only if the previous one works: 1) «Notes for developers» 2) «Offline notes» 3) «Markdown notes»', id: 'dg6p2', state: 'review',
          meta: { started: 260, finished: 215, branch: 'web/gap-pages', commits: 1, files: ['A 186 0 web/developers.html', 'M 4 0 web/sitemap.xml'] },
          report: '## «Notes for developers» is live in preview\n\nThe page, its sitemap entry and the links from the home page. The next one waits until this one gets traffic.' },
        { t: 'CLI version on its page: the docs say v2.4.0 while npm already has 2.4.1. Read it from the package', id: 'dv9c5', state: 'review',
          meta: { started: 300, finished: 288, branch: 'web/cli-version', commits: 1, files: ['M 8 3 web/cli.html', 'M 12 1 web/build/version.ts'] },
          report: '## The version comes from the package now\n\nThe build reads it from `cli/package.json`, so the page cannot fall behind again.' },
        { t: 'Speed up the landing\'s first load: it takes 2.8 s on a mid-range phone. Keep the demo videos, just load them later', brief: ['Measure with Lighthouse (mobile, 5 runs) before and after.', 'Do not change how the page looks.'],
          id: 'dl3f7', state: 'review',
          meta: { started: 113, finished: 92, branch: 'perf/first-load', commits: 3, files: FILES_SPEED },
          report: REPORT_SPEED },
        { t: 'Developers section: tips, tutorials and examples for the CLI and the agent tasks' },
        { t: 'Install guide page: simple steps and download links for every platform' },
        { t: 'Open Graph images for every page', checked: true },
        { t: 'Changelog page generated from the releases', checked: true },
      ] },
    ],
  },
  {
    id: P.mobile, title: 'Lumen Mobile', group: ID.gWork, daysAgo: 1,
    sections: [
      { id: 'smnext', name: 'Next release', tasks: [
        { t: 'Offline queue: retry the failed uploads when the connection comes back', id: 'mo4u8', state: 'running',
          meta: { started: 18, signal: 1, percent: 45, progress: 'Retry with backoff done; now the tests for airplane mode' } },
        { t: 'Share sheet: save a link with its title and a screenshot', id: 'ms2l5', state: 'review',
          meta: { started: 190, finished: 150, branch: 'feat/share-sheet', commits: 2, files: ['A 140 0 src/share/ShareSheet.tsx', 'M 12 2 app.json'] },
          report: '## Share sheet ready\n\nTested on Android 13 and 15: links, text and images.' },
        { t: 'Home screen widget with the three next tasks', id: 'mw7r1', state: 'review',
          meta: { started: 330, finished: 270, branch: 'feat/widget', commits: 3, files: ['A 210 0 android/widget/TasksWidget.kt', 'M 18 0 app.json'] },
          report: '## Widget\n\nShows the next three tasks and opens the note on a tap.' },
        { t: 'Biometric lock for encrypted notes', id: 'mb3k9', state: 'review',
          meta: { started: 420, finished: 380, branch: 'feat/biometric', commits: 1, files: ['M 64 10 src/security/lock.ts'] },
          report: '## Biometric lock\n\nFingerprint or face; falls back to the password.' },
        { t: 'Haptics on swipe actions', id: 'mh6t2', state: 'review',
          meta: { started: 500, finished: 488, branch: 'feat/haptics', commits: 1, files: ['M 14 2 src/components/SwipeRow.tsx'] },
          report: '## Haptics\n\nA light tap when a swipe action triggers.' },
        { t: 'Dark splash screen on Android 12+' },
        { t: 'Larger tap targets in the editor toolbar' },
        { t: 'Fix the keyboard covering the last line', id: 'mk1e4', state: 'done', checked: true, meta: { started: 1500, finished: 1480 } },
        { t: 'Pull to refresh in the notes list', checked: true },
      ] },
    ],
  },
  {
    id: P.folio, title: 'Portfolio', group: ID.gPersonal, daysAgo: 6,
    sections: [
      { id: 'spsite', name: 'Site', tasks: [
        { t: 'Case study for the Lumen redesign, with before and after screenshots' },
        { t: 'Move the blog to Markdown files', id: 'pm2b6', state: 'done', checked: true, meta: { started: 2900, finished: 2870 } },
        { t: 'Contact form with spam protection', checked: true },
      ] },
    ],
  },
]

function taskLines(task) {
  const marker = task.id ? ` 🤖${task.id}:${task.state}` : ''
  return [`- [${task.checked ? 'x' : ' '}] ${task.t}${marker}`, ...(task.brief || [])]
}

function addProjectNotes(content) {
  for (const p of PROJECTS) {
    content.notes.push({
      id: p.id, title: p.title, group: p.group, daysAgo: p.daysAgo,
      sections: p.sections.map((s) => ({ id: s.id, name: s.name, content: s.tasks.map((t) => taskLines(t).join('\n')).join('\n') })),
    })
  }
}

// agent.md of each project: one block per task with a marker, written with the CLI's serializer
// (the same keys, order and format `noteflow task …` writes).
function writeAgentDocs(notesDir) {
  const cli = require('../cli/noteflow.js')
  const now = Date.now()
  const ago = (min) => new Date(now - min * 60000).toISOString()
  for (const p of PROJECTS) {
    const dir = fs.readdirSync(notesDir).find((d) => d.endsWith(`-${p.id}`))
    const blocks = []
    for (const s of p.sections) {
      for (const t of s.tasks) {
        if (!t.id) continue
        const m = t.meta || {}
        const meta = { title: t.t, section: s.name, state: t.state, createdAt: ago((m.started || 60) + 15), onFinish: 'review' }
        if (m.started) {
          Object.assign(meta, {
            startedAt: ago(m.started), lastSignal: ago(m.signal ?? m.finished ?? m.started), machine: MACHINE,
            cwd: `D:\\dev\\${p.title.toLowerCase().replace(/\s+/g, '-')}`,
          })
        }
        if (m.finished) meta.finishedAt = ago(m.finished)
        if (m.progress) meta.progress = m.progress
        if (m.question) meta.question = m.question
        if (m.failReason) meta.failReason = m.failReason
        if (m.branch) {
          Object.assign(meta, { gitBranch: m.branch, gitCommits: String(m.commits), gitFilesChanged: String(m.files.length), gitFiles: m.files.join('; ') })
        }
        if (m.percent !== undefined) meta.percent = String(m.percent)
        blocks.push({ id: t.id, meta, body: t.report || '' })
      }
    }
    fs.writeFileSync(path.join(notesDir, dir, cli.AGENT_MD || 'agent.md'), cli.serializeAgentDoc(blocks), 'utf-8')
  }
}

function seed(theme) {
  return ({ notes, profile }) => {
    seedNotes(notes, 'en', {}, (c) => {
      for (const n of c.notes) delete n.favorited
      addProjectNotes(c)
    }, { full: true })
    writeAgentDocs(notes)
    fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
      language: 'en', theme: theme.id, openAtLogin: false,
      // A custom command: nothing on screen names a real agent product.
      agentTasks: { enabled: true, onFinish: 'review', launch: 'terminal', agent: 'custom', agentCommand: 'agent {prompt}' },
      uiState: { activeNoteId: P.desk, activeSectionId: 'sdwebs', sidebarMode: 'floating' },
    }, null, 2))
  }
}

// ── Opening the view (before the take) ───────────────────────────────────────
// Each project's folder on "this machine", as the app asks main for them: made-up paths
// (D:\dev\…): a real folder would show the temp dir, with the real user name in it. Capture-only
// handlers in main, like the agent-tasks clip's interceptAgentRun.
async function fakeProjectFolders(app) {
  const folders = Object.fromEntries(PROJECTS.map((p) => [p.id, `D:\\dev\\${p.title.toLowerCase().replace(/\s+/g, '-')}`]))
  await app.evaluate(({ ipcMain }, folders) => {
    ipcMain.removeHandler('agent-run:list-folders')
    ipcMain.handle('agent-run:list-folders', () => Object.fromEntries(Object.entries(folders).map(([id, folder]) => [id, { folder, exists: true }])))
    ipcMain.removeHandler('agent-run:get-folder')
    ipcMain.handle('agent-run:get-folder', (_e, id) => (folders[id] ? { folder: folders[id], exists: true } : { folder: null, exists: false }))
  }, folders)
}

async function openView(ctx) {
  const { page } = ctx
  await fakeProjectFolders(ctx.app)
  await page.evaluate(() => {
    localStorage.setItem('noteflow:brain-view-mode', 'agents')
    localStorage.setItem('noteflow:agents-show-done', '0')
  })
  await reloadMain(ctx)
  await page.locator('button[title^="Open agents view"]').first().click()
  await page.locator('.av-card').first().waitFor({ timeout: 20000 })
  await sleep(1500)
  // The view opens on the first project by title; the take is on Lumen Desktop.
  await page.locator('.av-chip-h', { hasText: 'Lumen Desktop' }).first().click()
  await sleep(1200)
  await page.evaluate(() => document.activeElement?.blur())
  await page.mouse.move(SIZE.width * 0.42, SIZE.height * 0.16)
  // Let the brain, the synapses and the cards settle.
  await sleep(3500)
}

// The element of the detail that scrolls.
async function detailScroller(page) {
  return page.evaluate(() => {
    const root = document.querySelector('.av-detail.is-open')
    if (!root) return null
    const all = [root, ...root.querySelectorAll('*')]
    const el = all.find((e) => e.scrollHeight > e.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(e).overflowY))
    if (!el) return null
    el.setAttribute('data-capture-scroll', '1')
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height, max: el.scrollHeight - el.clientHeight }
  })
}

// Smooth scroll of the detail to `to` px over `ms` (eased), as a trackpad would.
async function scrollDetail(page, to, ms) {
  await page.evaluate(([to, ms]) => new Promise((resolve) => {
    const el = document.querySelector('[data-capture-scroll]')
    const from = el.scrollTop
    const t0 = performance.now()
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / ms)
      el.scrollTop = from + (to - from) * ease(k)
      if (k < 1) requestAnimationFrame(tick)
      else resolve()
    }
    requestAnimationFrame(tick)
  }), [to, ms])
}

async function explore(ctx, out, themeKey) {
  const { page } = ctx
  await page.screenshot({ path: path.join(out, `explore-${themeKey}-1-view.png`) })
  const card = page.locator('.av-card', { hasText: SELECTED }).first()
  await card.click()
  await sleep(1800)
  await page.screenshot({ path: path.join(out, `explore-${themeKey}-2-detail.png`) })
  const sc = await detailScroller(page)
  console.log('detail scroller:', sc)
  if (sc) {
    await scrollDetail(page, Math.min(sc.max, 420), 400)
    await sleep(900)
    await page.screenshot({ path: path.join(out, `explore-${themeKey}-3-scrolled.png`) })
    await scrollDetail(page, sc.max, 400)
    await sleep(900)
    await page.screenshot({ path: path.join(out, `explore-${themeKey}-4-end.png`) })
  }
}

// ── The take ─────────────────────────────────────────────────────────────────
async function take(ctx, theme, rawDir) {
  const { app, page } = ctx
  const a = actor(page)
  const marks = {}
  const mark = (name) => { marks[name] = Date.now() / 1000 }
  const card = (text) => page.locator('.av-card', { hasText: text }).first()

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus())
  const start = { x: SIZE.width * 0.42, y: SIZE.height * 0.16 }
  const rec = await startFrameRecording(app, rawDir)
  // First frame without the cursor: it is the poster and where the loop lands.
  await sleep(300)
  await a.show(start.x, start.y)
  await sleep(500)

  // Over a running task (its percent and what the agent is doing right now)…
  await a.moveTo(card('Running tasks jump'), { fx: 0.55, fy: 0.45, ms: 850 })
  await sleep(650)
  // …down to the website's tasks to review, and open one.
  mark('open')
  await a.click(card(SELECTED), { fx: 0.45, fy: 0.45, ms: 800, after: 0 })
  await page.locator('.av-detail.is-open').waitFor({ timeout: 5000 })
  // Off the card into the detail (a quiet spot right of the text), while it slides in.
  await sleep(250)
  const sc = await detailScroller(page)
  if (!sc) throw new Error('the detail does not scroll')
  await a.move(sc.x + sc.w * 0.88, sc.y + sc.h * 0.42, 750)
  await sleep(1100)
  mark('report')
  // Through the report (what it did, the results table, the diagram) down to the files it changed.
  await scrollDetail(page, sc.max, 1500)
  mark('end')
  await sleep(1700)
  const out = await rec.stop()
  // Every step is wall-clock: on a busy machine the take plays in slow motion (and choppy).
  const took = out.t1 - out.t0
  const frames = out.frames.length / took
  console.log(`  take: ${took.toFixed(1)} s, ${frames.toFixed(0)} frames/s`)
  if (took > 11.5 || frames < 24) console.warn('  WARNING: the take ran slow (busy machine?); record it again when the machine is idle')
  return { rec: out, marks }
}

// ── Encoding ─────────────────────────────────────────────────────────────────
function encode(result, work, base, { gif }) {
  const seq = writeSequence(result.rec, path.join(work, 'seq'), { speed: SPEED, fps: FPS })
  const master = path.join(work, 'master.mkv')
  ffmpeg(['-framerate', String(FPS), '-i', seq.pattern, '-vf', `scale=${OUT_W}:${OUT_H}:flags=lanczos,format=yuv444p`, '-c:v', 'ffv1', '-an', master])
  // The loop: the last 0.6 s crossfade into the first frame (no cursor, detail closed).
  const first = path.join(work, 'first.png')
  ffmpeg(['-i', master, '-frames:v', '1', first])
  const dur = probeDuration(master)
  const looped = path.join(work, 'looped.mkv')
  ffmpeg(['-i', master, '-loop', '1', '-framerate', String(FPS), '-t', '0.8', '-i', first, '-filter_complex',
    `[0:v]settb=1/${FPS}[m];[1:v]format=yuv444p,fps=${FPS},settb=1/${FPS}[f];[m][f]xfade=transition=fade:duration=0.6:offset=${(dur - 0.6).toFixed(3)},format=yuv444p[out]`,
    '-map', '[out]', '-c:v', 'ffv1', '-an', looped])
  const out = []
  // Web / social: H.264 high quality, faststart.
  ffmpeg(['-i', looped, '-vf', 'format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-profile:v', 'high',
    '-movflags', '+faststart', '-an', base + '.mp4'])
  out.push(base + '.mp4')
  ffmpeg(['-i', looped, '-vf', 'format=yuv420p', '-c:v', 'libvpx-vp9', '-crf', '30', '-b:v', '0', '-row-mt', '1',
    '-deadline', 'good', '-cpu-used', '1', '-an', base + '.webm'])
  out.push(base + '.webm')
  ffmpeg(['-i', master, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '88', base + '.webp'])
  out.push(base + '.webp')
  if (gif) {
    ffmpeg(['-i', looped, '-filter_complex',
      // The brain turns all along: every frame changes, so the GIF stays small only this way (~7 MB).
      'fps=10,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle[out]',
      '-map', '[out]', '-loop', '0', base + '.gif'])
    out.push(base + '.gif')
  }
  return out
}

// ── Runner ───────────────────────────────────────────────────────────────────
async function runTheme(opts, themeKey, work) {
  const theme = THEMES[themeKey]
  const ctx = await launchElectron({ appDir: opts.app, scale: opts.scale, size: SIZE, seed: seed(theme), tmpPrefix: 'nf-agentsview-' })
  let result
  try {
    await openView(ctx)
    if (opts.explore) { await explore(ctx, opts.out, themeKey); return [] }
    await injectOverlay(ctx.page, { ink: theme.ink })
    result = await take(ctx, theme, path.join(work, themeKey, 'raw'))
  } finally {
    await closeApp(ctx)
  }
  const dir = path.join(work, themeKey)
  return encode(result, dir, path.join(opts.out, `agents-view-${theme.name}`), opts)
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (!fs.existsSync(path.join(opts.app, 'dist', 'index.html')) || !fs.existsSync(path.join(opts.app, 'dist-electron', 'main.js'))) {
    throw new Error(`${opts.app} has no built dist/ + dist-electron/ (run npm run build there)`)
  }
  fs.mkdirSync(opts.out, { recursive: true })
  const work = opts.frames || fs.mkdtempSync(path.join(os.tmpdir(), 'nf-agentsview-frames-'))
  const themes = opts.theme === 'all' ? ['dark', 'light'] : [opts.theme]
  try {
    for (const key of themes) {
      console.log(`- ${key} …`)
      for (const file of await runTheme(opts, key, work)) {
        const kb = (fs.statSync(file).size / 1024).toFixed(0)
        const dur = file.endsWith('.webp') ? '' : `${probeDuration(file).toFixed(1)}s, `
        console.log(`  ${file}: ${dur}${kb} KB`)
      }
    }
  } finally {
    if (!opts.frames) fs.rmSync(work, { recursive: true, force: true })
  }
}

if (require.main === module) {
  main().catch((err) => { console.error(err); process.exit(1) })
}

// demo-capture.cjs ends its take on this view, with these same projects.
module.exports = { PROJECTS, SELECTED, addProjectNotes, writeAgentDocs, fakeProjectFolders, detailScroller, scrollDetail }
