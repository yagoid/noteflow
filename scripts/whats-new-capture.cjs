// ─────────────────────────────────────────────────────────────────────────────
// whats-new-capture.cjs — records the looping clips of the "What's new" tour from
// the real app (Electron driven by Playwright) and encodes them with ffmpeg.
//
// Usage:
//   node scripts/whats-new-capture.cjs [--app <dir>] [--only id,id] [--lang en|es|all]
//                                      [--out <dir>] [--frames <dir>] [--scale <n>]
//
//   --app     app dir to launch (needs a built dist/ + dist-electron/). Default: repo root.
//             Tip: point it at a clean worktree of HEAD (npm run build there) so a dirty
//             tree or a parallel build never ends up in the clips.
//   --only    comma-separated clip ids (default: all). Ids: sections, kanban, links-palette,
//             quick-capture, windows, brain, ai, agents, sync, section-map, snippets, agent-tasks,
//             linked-files, drawings, more; floating-sidebar is web-only (no longer in the tour):
//             only with --only, and with --out pointing outside src/assets (else the app bundles it again).
//   --lang    en | es | all (default: all).
//   --out     output dir (default: src/assets/whats-new). Writes <id>.<lang>.webm + .png poster.
//   --frames  keep the raw captured frames + sample PNGs here (debug); default: temp dir, deleted.
//   --scale   device scale factor used while recording (default 1.5 → crisp downscale to 960 px).
//
// Effects / safety:
//   - Every run uses a THROWAWAY Electron profile (--user-data-dir) and a throwaway notes dir
//     (NOTEFLOW_NOTES_DIR) under the OS temp dir, both deleted at the end. Demo notes are seeded
//     by writing v2 note folders directly — never through the NoteFlow CLI (NOTEFLOW_NOTES_DIR does
//     NOT isolate the CLI's NoteFlow Cloud session: it would push to the real account).
//   - No GitHub / Cloud connection is made. The AI clip talks to a local OpenAI-compatible mock
//     (127.0.0.1, random port) configured in the temp profile with a fake API key.
//   - Only the Electron processes launched here are closed; an installed NoteFlow keeps running.
//   - Windows open on screen while recording (occlusion detection is disabled so a covered window
//     still paints). Do not use the mouse/keyboard on them meanwhile.
//   - Capture = CDP Page.startScreencast (jpeg q92, every frame, timestamped) → ffmpeg concat with
//     the real frame durations → 30 fps CFR, scaled to 960×600 (16:10), VP9 (crf 32, per clip), no audio,
//     fade in/out so the loop restarts cleanly. Takes play back ~1.15–1.4× faster than real time.
//     Except "agent-tasks", whose last step turns the 3D brain: the app is recorded from the main
//     process (startFrameRecording, ~30 frames/s) and mounted as constant-rate numbered sequences
//     at 24 fps (writeSequence), the opening of its agents view cut out and crossfaded.
//     A fake cursor and keystroke pills are injected into the page ONLY during the capture
//     (nothing in src/). "windows" records the main window and the sticky separately and composes
//     them over a desktop-like backdrop. "agents" does the same with a fake AI-agent terminal (a
//     plain HTML page in an extra window of the launched Electron) and the app: the `noteflow add`
//     it shows is SIMULATED — the script writes the exact files that command would write (with the
//     CLI's own note.md serializer) into the temp notes dir, and the app picks them up through its
//     notes-dir watcher. The real CLI never runs. "agent-tasks" composes the app with the same fake
//     terminal: the app's Run is intercepted in main (no real terminal, no approval dialog) and
//     opens it, and the `noteflow run` / `noteflow task …` writes the agent makes are SIMULATED the
//     same way (simulateCliTaskWrite, with the CLI's own agent.md and note.md functions). "brain" dismisses the "Enable local AI" prompt as it
//     mounts (no embeddings in the temp profile), sets up OpenAI with a fake key ON SCREEN while
//     main's fetch sends api.openai.com to the local mock, and fakes the chat's retrieved sources so
//     the notes it "used" light up. "more" is a montage with hard cuts.
//   Shared machinery (launch, overlay, actor, recorder, ffmpeg helpers) lives in lib/capture-kit.cjs
//   and the demo notebook in lib/demo-notes.cjs (also used by demo-capture.cjs).
//   Requires: playwright (devDependency) and ffmpeg in the PATH. The output is a set of real
//   screenshots of the UI: re-record after visible UI changes and review the clips by eye.
// ─────────────────────────────────────────────────────────────────────────────
const HELP_LINES = 54

const fs = require('fs')
const os = require('os')
const path = require('path')
const {
  sleep, rand, startMockLlm, launchElectron, setMainBounds, closeApp, injectOverlay, actor, startRecording, startFrameRecording,
  writeConcat, writeSequence, ffmpeg,
  probeDuration, sampleFrames, focusEditorEnd, focusLastTask, configureMockLlm, reloadMain,
  makeMask, makeShadow, clipTime,
} = require('./lib/capture-kit.cjs')
const { ID, demoContent, seedNotes } = require('./lib/demo-notes.cjs')

const REPO = path.resolve(__dirname, '..')
const CLIP_IDS = ['sections', 'kanban', 'links-palette', 'quick-capture', 'windows', 'brain', 'ai', 'agents', 'sync',
  'section-map', 'floating-sidebar', 'snippets', 'agent-tasks', 'linked-files', 'drawings', 'more']
const OUT_W = 960
const OUT_H = 600 // every clip is 16:10 so the tour modal never jumps

// ── CLI args ────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const o = { app: REPO, only: null, lang: 'all', out: path.join(REPO, 'src', 'assets', 'whats-new'), frames: null, scale: 1.5 }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => argv[++i]
    if (a === '--app') o.app = path.resolve(next())
    else if (a === '--only') o.only = next().split(',').map((s) => s.trim()).filter(Boolean)
    else if (a === '--lang') o.lang = next()
    else if (a === '--out') o.out = path.resolve(next())
    else if (a === '--frames') o.frames = path.resolve(next())
    else if (a === '--scale') o.scale = Number(next())
    else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(0, HELP_LINES).join('\n')); process.exit(0) }
    else throw new Error(`Unknown argument: ${a}`)
  }
  if (o.only) for (const id of o.only) if (!CLIP_IDS.includes(id)) throw new Error(`Unknown clip id: ${id}`)
  if (!['en', 'es', 'all'].includes(o.lang)) throw new Error('--lang must be en, es or all')
  return o
}

// Plus the release recaps (whatsNewSlides.ts, `release: true`): chips only, no clip to record.
const WHATS_NEW_SEEN = [...CLIP_IDS, 'release-2-3-0']

function seedProfile(profileDir, lang, extra = {}) {
  const settings = {
    language: lang,
    whatsNewSeen: WHATS_NEW_SEEN,
    openAtLogin: false,
    uiState: { activeNoteId: ID.launch, activeSectionId: 'sroadm', sidebarMode: 'pinned', ...(extra.uiState || {}) },
    ...extra.settings,
  }
  fs.writeFileSync(path.join(profileDir, 'settings.json'), JSON.stringify(settings, null, 2))
}

// afterSeed(notesDir): runs once the demo notebook is on disk, before launch (e.g. agent.md blocks).
async function launchApp(opts, lang, { settings = {}, uiState = {}, extraSections = {}, tweak = null, files = {}, size = { width: 960, height: 600 }, full = false, afterSeed = null } = {}) {
  const ctx = await launchElectron({
    appDir: opts.app, scale: opts.scale, size, tmpPrefix: 'nf-whatsnew-',
    seed: ({ notes, profile }) => {
      seedNotes(notes, lang, extraSections, tweak, { full })
      for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(notes, name), content)
      if (afterSeed) afterSeed(notes)
      seedProfile(profile, lang, { settings, uiState })
    },
  })
  return { ...ctx, lang }
}

// crop: CSS-px rect in the window ({x,y,w,h}); it is grown to 16:10 around its center.
function cropFilter(crop, cssW, cssH, pxW, pxH) {
  const k = pxW / cssW
  let { x, y, w, h } = crop || { x: 0, y: 0, w: cssW, h: cssH }
  const target = OUT_W / OUT_H
  if (w / h > target) { const nh = w / target; y -= (nh - h) / 2; h = nh } else { const nw = h * target; x -= (nw - w) / 2; w = nw }
  x = Math.max(0, Math.min(cssW - w, x)); y = Math.max(0, Math.min(cssH - h, y))
  w = Math.min(w, cssW); h = Math.min(h, cssH)
  const r = (v) => Math.floor((v * k) / 2) * 2
  const cw = Math.min(r(w), pxW - (pxW % 2)), ch = Math.min(r(h), pxH - (pxH % 2))
  return `crop=${cw}:${ch}:${Math.min(r(x), pxW - cw)}:${Math.min(r(y), pxH - ch)},scale=${OUT_W}:${OUT_H}:flags=lanczos`
}

// Encodes a concat list (or a ready filter graph input) into the final webm + poster.
function encodeClip({ listPath, frameW, frameH }, crop, outBase, { posterAt, fadeIn = 0.25, fadeOut = 0.45, cssW, cssH, crf } = {}) {
  const tmp = outBase + '.tmp.mkv'
  const vf = [cropFilter(crop, cssW, cssH, frameW, frameH), 'fps=30', 'format=yuv420p'].join(',')
  ffmpeg(['-f', 'concat', '-safe', '0', '-i', listPath, '-vf', vf, '-c:v', 'ffv1', '-an', tmp])
  finishClip(tmp, outBase, { posterAt, fadeIn, fadeOut, crf })
}

// crf: VP9 quality (default 32); a busy clip (the brain's wireframe) raises it to stay in budget.
function finishClip(srcLossless, outBase, { posterAt, fadeIn = 0.25, fadeOut = 0.45, crf = 32 } = {}) {
  const dur = probeDuration(srcLossless)
  const fades = [fadeIn ? `fade=t=in:st=0:d=${fadeIn}` : null, fadeOut ? `fade=t=out:st=${(dur - fadeOut).toFixed(3)}:d=${fadeOut}` : null].filter(Boolean).join(',') || 'null'
  ffmpeg(['-i', srcLossless, '-vf', `${fades},format=yuv420p`, '-c:v', 'libvpx-vp9', '-crf', String(crf), '-b:v', '0', '-row-mt', '1',
    '-deadline', 'good', '-cpu-used', '1', '-pix_fmt', 'yuv420p', '-an', outBase + '.webm'])
  // Default poster: the settled end state, just before the fade-out starts.
  const at = posterAt != null ? Math.min(posterAt, dur - 0.1) : Math.max(0, dur - fadeOut - 0.08)
  // 256-colour palette PNG: ~half the size of a truecolour one, indistinguishable at poster use.
  ffmpeg(['-ss', at.toFixed(3), '-i', srcLossless, '-frames:v', '1', '-vf',
    'split[a][b];[a]palettegen=max_colors=256:stats_mode=single[p];[b][p]paletteuse=dither=sierra2_4a',
    '-compression_level', '9', outBase + '.png'])
  fs.rmSync(srcLossless, { force: true })
}

// ── Per-language strings: demo text typed in the takes + UI labels used as selectors ──
const TEXT = {
  en: {
    // "sections": two sections added with the + of the tab bar (name, then its lines).
    newSections: [{ name: 'Checklist', lines: ['- Book the venue', 'Send invites'] }, { name: 'Ideas', lines: ['Rooftop dinner after the talks'] }],
    sprint: '## Sprint 14\n\nGoal: ship **wave 1** to the design partners.',
    cards: ['Record the demo video', 'Write the release notes'],
    syncWith: 'Sync with ', linkQuery: 'endp', paletteQuery: 'lisb',
    quick: 'Call Ana about the demo — Thursday 4pm',
    stickyLine: 'Book the photographer',
    hiringExtra: [['Offers', '- Ana — offer sent, answer by Friday'], ['Onboarding', '- [ ] Laptop + accounts\n- [ ] First-week buddy']],
    snippets: [
      { name: 'Journal entry', content: '## {date:dddd, MMMM D}\n\n' },
      { name: 'Meeting', content: '## Meeting — {date:DD-MM-YYYY}\n\n**Attendees:** \n\n- [ ] ' },
      { name: 'Signature', content: '— Alex, {date:DD-MM-YYYY}' },
    ],
    journalLine: 'Long run by the river, then wrote the launch FAQ.',
    template: { name: 'Weekly 1:1', sections: [['Agenda', '- Wins since last week\n- Blockers\n- Career'], ['Notes', ''], ['Action items', '- [ ] ']] },
    question: 'Summarize the launch plan',
    apiKey: 'sk-proj-7Hq2xV9m',
    answer: 'The **Q4 launch** ships in three waves, two weeks apart:\n\n1. **Wave 1** — private beta with 50 design partners\n2. **Wave 2** — waitlist + pricing page go live\n3. **Wave 3** — public launch with the press kit\n\nLock down the API *Endpoints* and the design-system *Components* first.',
    // "agents": the fake agent terminal (its CLI output stays in English, like the real CLI).
    agent: {
      window: 'AI agent — ~/projects', thinking: 'Thinking…', noteQuery: 'launch',
      request: 'Note in my launch plan that we need to book the photographer for Thursday',
      status: "I'll add it as a task in your launch note.",
      task: '- [ ] Book the photographer — Thursday',
      done: 'Done: “Book the photographer — Thursday” is now in Product launch → Tasks.',
    },
    ui: {
      openBrain: 'Open brain view', openChat: 'Open AI chat', settings: 'Settings', sync: 'Sync', github: 'GitHub Sync', cloud: 'NoteFlow Cloud',
      enableAi: 'Enable local AI', cancel: 'Cancel', addCard: 'Add card', done: 'Done', expiry: 'Change when this note is deleted',
      hours8: 'Delete in 8 hours from now', connectGh: 'Connect with GitHub',
      sectionOptions: 'Section options', encrypt: 'Encrypt note', templates: 'Templates', newNote: 'New note', appearance: 'Appearance',
      moreOptions: 'More options', sectionsAsRow: 'As row', newTempNote: 'New temporary note (24h)', addSection: 'Add section (Ctrl+T)',
      yourKey: 'Your API key', chatTab: 'Chat', save: 'Save',
      insertSnippet: 'Insert snippet: ', chooseSnippet: 'Choose a snippet',
      newNoteBtn: 'New note (Ctrl+N)', seeCloud: 'See NoteFlow Cloud', syncOptions: 'Sync options', openAgents: 'Open agents view',
    },
    // "agent-tasks": a launch checklist, two of its tasks handed to an agent (generic, unnamed).
    // The CLI's own output stays in English; the agent talks in the clip's language.
    agentTasks: {
      note: 'Website launch', sections: ['Tasks', 'Notes'],
      tasks: [
        'Fix the broken links on the pricing page',
        'Write the release notes from the changelog',
        'Add dark mode to the docs site',
        'Review the homepage copy with Ana',
        'Approve the launch budget',
      ],
      notes: 'Launch day: **Tuesday**, 10:00. Ana owns the announcement.',
      steps: ['Hand a task to your agent', 'It works in its terminal', 'Follow it live in your note', 'See all your agents in the brain'],
      window: 'AI agent — ~/projects/website', thinking: 'Thinking…',
      say: ['Starting with the pricing page.', 'Found 3 broken links: fixed and checked again.', 'Now the release notes.'],
      progress: ['Checking the 14 links on /pricing', 'Reading the changelog since v2.2'],
      // Other projects of the agents view (tasks already handed over, on demo notes; AGENT_TASKS.others).
      others: {
        paging: 'Add cursor pagination to GET /v1/projects', pagingAsk: 'Default page size: 50 or 100?',
        openapi: 'Write the OpenAPI spec for /v1/projects',
        openapiReport: 'The spec is in `openapi/projects.yaml`: 4 operations, with their schemas and examples.',
        table: 'Build the data table component', tableReport: 'Sorting, the sticky header and pagination are in, with 18 new tests.',
        contrast: 'Check colour contrast in dark mode',
        tokens: 'Move Modal and Toast to the new tokens',
      },
      report: 'Fixed the 3 broken links on the pricing page:\n\n- **Docs** pointed to `/docs/start`, now `/docs/getting-started`\n- **Contact sales** used an old form URL\n- The FAQ anchor had a typo\n\nVerified with the link checker: all 14 links on /pricing now load.',
    },
    // "drawings": two boxes and an arrow on the canvas; a Mermaid diagram already in another section.
    draw: {
      boxes: ['Idea', 'Launch'],
      section: 'Architecture',
      mermaidIntro: 'Written by the AI from the API notes:',
      mermaid: 'flowchart LR\n  A[Web app] --> B[API]\n  B --> C[(Postgres)]\n  B --> D[Job queue]',
    },
    // "linked-files": an existing README linked from the + menu, edited, then changed outside.
    linked: {
      menu: 'Link file…', confirm: 'Link',
      readme: '# Acme API\n\nREST API for the Acme dashboard.\n\n## Setup\n\n1. `npm install`\n2. `npm run dev`\n',
      newStep: 'Copy .env.example to .env', newStepNeedle: '.env.example',
      external: '\n## License\n\nMIT\n', externalNeedle: 'License',
    },
  },
  es: {
    newSections: [{ name: 'Pendientes', lines: ['- Reservar sala', 'Enviar invitaciones'] }, { name: 'Ideas', lines: ['Cena en la azotea después de las charlas'] }],
    sprint: '## Sprint 14\n\nObjetivo: entregar la **oleada 1** a los clientes piloto.',
    cards: ['Grabar el vídeo de demo', 'Escribir las notas de versión'],
    syncWith: 'Coordinar con ', linkQuery: 'endp', paletteQuery: 'lisb',
    quick: 'Llamar a Ana por la demo — jueves 16:00',
    stickyLine: 'Reservar el fotógrafo',
    hiringExtra: [['Ofertas', '- Ana — oferta enviada, responde el viernes'], ['Onboarding', '- [ ] Portátil + cuentas\n- [ ] Compañero de la primera semana']],
    snippets: [
      { name: 'Entrada de diario', content: '## {date:dddd, D [de] MMMM}\n\n' },
      { name: 'Reunión', content: '## Reunión — {date:DD-MM-YYYY}\n\n**Asistentes:** \n\n- [ ] ' },
      { name: 'Firma', content: '— Alex, {date:DD-MM-YYYY}' },
    ],
    journalLine: 'Carrera larga junto al río y después la FAQ del lanzamiento.',
    template: { name: '1:1 semanal', sections: [['Agenda', '- Logros desde la última semana\n- Bloqueos\n- Carrera'], ['Notas', ''], ['Acciones', '- [ ] ']] },
    question: 'Resume el plan de lanzamiento',
    apiKey: 'sk-proj-7Hq2xV9m',
    answer: 'El **lanzamiento del Q4** sale en tres oleadas, cada dos semanas:\n\n1. **Oleada 1** — beta privada con 50 clientes piloto\n2. **Oleada 2** — lista de espera + página de precios\n3. **Oleada 3** — lanzamiento público con kit de prensa\n\nCierra primero los *Endpoints* de la API y los *Componentes* del sistema de diseño.',
    agent: {
      window: 'Agente IA — ~/proyectos', thinking: 'Pensando…', noteQuery: 'lanzamiento',
      request: 'Apunta en el plan de lanzamiento que hay que reservar al fotógrafo para el jueves',
      status: 'Lo añado como tarea en tu nota de lanzamiento.',
      task: '- [ ] Reservar el fotógrafo — jueves',
      done: 'Hecho: «Reservar el fotógrafo — jueves» ya está en Lanzamiento del producto → Tareas.',
    },
    ui: {
      openBrain: 'Abrir la vista cerebro', openChat: 'Abrir el chat con IA', settings: 'Ajustes', sync: 'Sincronización', github: 'GitHub Sync', cloud: 'NoteFlow Cloud',
      enableAi: 'Activar la IA local', cancel: 'Cancelar', addCard: 'Añadir tarjeta', done: 'Hecho', expiry: 'Cambiar cuándo se elimina esta nota',
      hours8: 'Eliminar dentro de 8 horas', connectGh: 'Conectar con GitHub',
      sectionOptions: 'Opciones de sección', encrypt: 'Cifrar nota', templates: 'Plantillas', newNote: 'Nueva nota', appearance: 'Apariencia',
      moreOptions: 'Más opciones', sectionsAsRow: 'En fila', newTempNote: 'Nueva nota temporal (24h)', addSection: 'Añadir sección (Ctrl+T)',
      yourKey: 'Tu clave API', chatTab: 'Chat', save: 'Guardar',
      insertSnippet: 'Insertar fragmento: ', chooseSnippet: 'Elegir un fragmento',
      newNoteBtn: 'Nueva nota (Ctrl+N)', seeCloud: 'Ver NoteFlow Cloud', syncOptions: 'Opciones de sincronización', openAgents: 'Abrir la vista de agentes',
    },
    agentTasks: {
      note: 'Lanzamiento web', sections: ['Tareas', 'Notas'],
      tasks: [
        'Arreglar los enlaces rotos de la página de precios',
        'Escribir las notas de versión a partir del changelog',
        'Añadir el modo oscuro a la web de documentación',
        'Revisar con Ana el texto de la portada',
        'Aprobar el presupuesto del lanzamiento',
      ],
      notes: 'Día del lanzamiento: **martes**, 10:00. Ana se encarga del anuncio.',
      steps: ['Encarga una tarea a tu agente', 'Trabaja en su terminal', 'Síguelo en vivo en tu nota', 'Todos tus agentes, en el cerebro'],
      window: 'Agente IA — ~/proyectos/web', thinking: 'Pensando…',
      say: ['Empiezo por la página de precios.', 'Había 3 enlaces rotos: corregidos y comprobados de nuevo.', 'Ahora las notas de versión.'],
      progress: ['Revisando los 14 enlaces de /pricing', 'Leyendo el changelog desde la v2.2'],
      others: {
        paging: 'Añadir paginación por cursor a GET /v1/projects', pagingAsk: '¿Tamaño de página por defecto: 50 o 100?',
        openapi: 'Escribir la especificación OpenAPI de /v1/projects',
        openapiReport: 'La especificación está en `openapi/projects.yaml`: 4 operaciones, con sus esquemas y ejemplos.',
        table: 'Construir el componente de tabla de datos', tableReport: 'Ordenación, cabecera fija y paginación hechas, con 18 tests nuevos.',
        contrast: 'Revisar el contraste de color en modo oscuro',
        tokens: 'Pasar Modal y Toast a los nuevos tokens',
      },
      report: 'Corregidos los 3 enlaces rotos de la página de precios:\n\n- **Docs** apuntaba a `/docs/start`, ahora a `/docs/getting-started`\n- **Contactar con ventas** usaba la URL de un formulario antiguo\n- El ancla de la FAQ tenía una errata\n\nComprobado con el verificador de enlaces: los 14 enlaces de /pricing ya cargan.',
    },
    draw: {
      boxes: ['Idea', 'Lanzamiento'],
      section: 'Arquitectura',
      mermaidIntro: 'Escrito por la IA a partir de las notas de la API:',
      mermaid: 'flowchart LR\n  A[App web] --> B[API]\n  B --> C[(Postgres)]\n  B --> D[Cola de trabajos]',
    },
    linked: {
      menu: 'Vincular archivo…', confirm: 'Vincular',
      readme: '# Acme API\n\nAPI REST del panel de Acme.\n\n## Instalación\n\n1. `npm install`\n2. `npm run dev`\n',
      newStep: 'Copia .env.example a .env', newStepNeedle: '.env.example',
      external: '\n## Licencia\n\nMIT\n', externalNeedle: 'Licencia',
    },
  },
}

// "agents" clip: layout on the composed desktop (CSS px, 16:10). The terminal opens centred alone,
// then slides to the top-left while the app comes in from the right, over its lower-right part.
const AGENTS = {
  canvas: { w: 1104, h: 690 },
  term: { w: 680, h: 420 },
  app: { w: 800, h: 500 },
  enterMs: 700, // wall-clock ms of the app's entrance (the slide itself runs on the encoded timeline)
}
AGENTS.termFrom = { x: (AGENTS.canvas.w - AGENTS.term.w) / 2, y: (AGENTS.canvas.h - AGENTS.term.h) / 2 }
AGENTS.termTo = { x: 34, y: 34 }
AGENTS.appTo = { x: AGENTS.canvas.w - 34 - AGENTS.app.w, y: AGENTS.canvas.h - 34 - AGENTS.app.h }
AGENTS.appFrom = { x: AGENTS.appTo.x + 150, y: AGENTS.appTo.y + 24 }

// "agent-tasks" clip: the app sits on the desktop the whole take; at Run the terminal comes in over
// its lower-right part (under the task list, which stays in view) and leaves before the report.
const AGENT_TASKS = {
  canvas: { w: 1040, h: 650 },
  app: { x: 40, y: 28, w: 900, h: 540 },
  term: { x: 436, y: 318, w: 570, h: 300 }, // clear of the end of the longest task (ES)
  enter: { dx: 46, dy: 34, ms: 650 }, // the terminal slides in from this offset…
  leave: { dx: 70, dy: 50, ms: 550 }, // …and out to this one (wall-clock ms; eased on the encoded timeline)
  // The demo note + its sections (ids stable for the take).
  note: { id: 'nwebsit1', tasks: 'swtask', notes: 'swnote' },
  // What the agent's machine stamps in the report (never this computer's real hostname / paths).
  machine: 'alex-laptop', cwd: 'C:\\Users\\alex\\projects\\website', branch: 'fix/pricing-links',
  // The clip squeezes the agent's minutes into seconds: the start is stamped this much earlier.
  startedAgoMs: 6 * 60000,
  // `task report --percent` of the first and the second task.
  percent: [40, 25],
  // Step 4, the agents view of the brain: tasks already handed over on two other demo notes (their
  // line's marker + their agent.md block, seedOtherAgentTasks), so its other projects have something
  // to show. `text` = key in TEXT[lang].agentTasks.others; minutes = how long ago it started / last
  // signalled / finished.
  others: [
    { noteId: ID.api, sectionId: 'sendpt', tasks: [
      { id: 'pg7q2', text: 'paging', state: 'waiting', started: 26, signal: 3, ask: 'pagingAsk' },
      { id: 'oa3k8', text: 'openapi', state: 'done', checked: true, started: 52, finished: 31, report: 'openapiReport' },
    ] },
    { noteId: ID.design, sectionId: 'scompo', tasks: [
      { id: 'dt5n1', text: 'table', state: 'review', started: 48, finished: 12, report: 'tableReport' },
      { id: 'cc9w4', text: 'contrast', state: 'queued' },
      { id: 'tk2h6', text: 'tokens', state: 'done', checked: true, started: 95, finished: 70 },
    ] },
  ],
  // The window grows to the whole canvas for it (during the cut): at 900×540 its three columns, the
  // console and the brain overlapped. Same CSS-px scale in the clip as the windowed part.
  view: { w: 1040, h: 650 },
  // Its look: the done tasks shown (their tick is what step 3 ends on) and no local-AI prompt.
  viewStorage: { 'noteflow:brain-view-mode': 'agents', 'noteflow:agents-show-done': '1', 'noteflow:brain-local-ai-prompt-seen': '1' },
}

// Takes are played back a bit faster than real time: snappier loops, typing still looks human.
const DEFAULT_SPEED = 1.15

// "sections": a note exactly as the app creates it (createEmptyNote): today's date as its title
// and a single empty section named "Note" (defaultSections, not localized).
const FRESH_NOTE = { id: 'nfresh01', sectionId: 'snote1' }
function freshNote() {
  const d = new Date()
  const title = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
  return { id: FRESH_NOTE.id, title, daysAgo: 0, sections: [{ id: FRESH_NOTE.sectionId, name: 'Note', content: '' }] }
}

// "brain": the notes the chat "used" for its answer (lit up in the brain, see fakeChatSources).
const BRAIN_SOURCES = [ID.launch, ID.api, ID.design, ID.okrs]

// "brain": the provider is set up on screen (OpenAI + a fake key) while the main process sends
// every OpenAI request to the local mock — nothing leaves the machine. Patched in main's global
// fetch, which the OpenAI-compatible client uses.
async function routeOpenAiToMock(app, port) {
  await app.evaluate((_, mock) => {
    const orig = globalThis.fetch
    globalThis.fetch = (url, init) => orig(String(url).replace(/^https:\/\/api\.openai\.com\/v1/, mock), init)
  }, `http://127.0.0.1:${port}/v1`)
}

// No local AI index in the throwaway profile, so the chat retrieves no sources: as the first
// streamed delta of each answer reaches the renderer, send it the notes it "used" (the same
// ai:chat-sources event main sends after retrieval) so they light up in the brain.
async function fakeChatSources(app, sources) {
  await app.evaluate(({ BrowserWindow }, sources) => {
    const proto = Object.getPrototypeOf(BrowserWindow.getAllWindows()[0].webContents)
    const send = proto.send
    const seen = new Set()
    proto.send = function (channel, payload, ...rest) {
      if (channel === 'ai:chat-delta' && payload && !seen.has(payload.requestId)) {
        seen.add(payload.requestId)
        send.call(this, 'ai:chat-sources', { requestId: payload.requestId, sources })
      }
      return send.call(this, channel, payload, ...rest)
    }
  }, sources)
}

// Each clip: { launch: launchApp options (or T => options), run(ctx, actor, T) → { rec, cuts?, posterAt? } }
const CLIPS = {
  // A brand-new note with only its default "Note" section: the + of the tab bar adds a section
  // (name it → write in it), then a second one the same way.
  sections: {
    launch: {
      size: { width: 800, height: 500 },
      uiState: { activeNoteId: FRESH_NOTE.id, activeSectionId: FRESH_NOTE.sectionId, sidebarMode: 'floating' },
      tweak: (content) => { content.notes.push(freshNote()) },
    },
    async run({ page }, a, T) {
      await a.show(520, 330)
      const rec = await startRecording(page)
      await sleep(550)
      for (const sec of T.newSections) {
        await a.click(page.locator('.section-map-add').first(), { after: 450 })
        await a.type(sec.name, { min: 35, max: 75 })
        await sleep(200)
        await a.press('Enter')
        await sleep(300)
        await a.move(520, 330, 500)
        for (const [i, line] of sec.lines.entries()) {
          if (i) await page.keyboard.press('Enter')
          await a.type(line, { min: 25, max: 55 })
        }
        await sleep(650)
      }
      await sleep(700)
      return { rec: await rec.stop() }
    },
  },

  // /kanban → board → two cards → drag one to Done.
  kanban: {
    speed: 1.35,
    launch: (T) => ({
      size: { width: 900, height: 563 },
      uiState: { activeNoteId: ID.launch, activeSectionId: 'ssprnt', sidebarMode: 'floating' },
      extraSections: { [ID.launch]: [{ id: 'ssprnt', name: 'Sprint', content: T.sprint }] },
    }),
    async run({ page }, a, T) {
      await focusEditorEnd(page)
      await page.keyboard.press('Enter')
      await a.show(560, 380)
      const rec = await startRecording(page)
      await sleep(250)
      await a.type('/kanban', { min: 50, max: 85 })
      await sleep(380)
      await a.press('Enter', '↵')
      await sleep(550)
      await a.click(page.getByText(T.ui.addCard, { exact: true }).first(), { after: 150 })
      await a.type(T.cards[0], { min: 22, max: 48 })
      await page.keyboard.press('Enter')
      await sleep(150)
      await page.keyboard.press('Escape')
      await sleep(300)
      const card = page.getByText(T.cards[0], { exact: true }).first()
      const hb = await page.getByText(T.ui.done, { exact: true }).first().boundingBox()
      await a.drag(card, hb.x + 60, hb.y + 40, { ms: 1000 })
      await sleep(350)
      await a.move(hb.x - 220, hb.y + 190, 600)
      await sleep(750)
      return { rec: await rec.stop() }
    },
  },

  // "/" → Link section → pick → pill; then Ctrl+P → jump to another note.
  'links-palette': {
    launch: { size: { width: 800, height: 500 }, uiState: { activeNoteId: ID.review, activeSectionId: 'snextw', sidebarMode: 'floating' } },
    async run({ page }, a, T) {
      await focusEditorEnd(page)
      await page.keyboard.press('Enter')
      await a.show(520, 330)
      const rec = await startRecording(page)
      await sleep(350)
      await a.type(T.syncWith, { min: 30, max: 70 })
      await page.keyboard.type('/')
      await sleep(550)
      await a.press('Enter', '↵')
      await sleep(500)
      await a.type(T.linkQuery, { min: 80, max: 120 })
      await sleep(450)
      await a.press('Enter', '↵')
      await sleep(650)
      const posterTs = Date.now() / 1000
      await sleep(350)
      await a.keys('Control+P')
      await sleep(500)
      await a.type(T.paletteQuery, { min: 80, max: 120 })
      await sleep(550)
      await a.press('Enter', '↵')
      await sleep(1100)
      return { rec: await rec.stop(), posterTs }
    },
  },

  // The sidebar's "New temporary note" button → a quick line → change when it is deleted.
  'quick-capture': {
    launch: { size: { width: 900, height: 563 }, uiState: { activeNoteId: ID.launch, activeSectionId: 'sroadm', sidebarMode: 'pinned', collapsedFolderIds: [ID.fProduct] } },
    async run({ page }, a, T) {
      await a.show(520, 330)
      const rec = await startRecording(page)
      await sleep(350)
      await a.click(page.locator(`button[aria-label="${T.ui.newTempNote}"]`).first(), { after: 600 })
      // The new note's editor autofocuses as it mounts; make sure the caret is in the body
      // (not the title) before typing, whatever the mount timing was.
      await page.waitForFunction(() => {
        const el = [...document.querySelectorAll('.ProseMirror')].find((e) => e.editor)
        return el && el.editor.isEmpty
      }, null, { timeout: 5000 })
      await focusEditorEnd(page)
      await a.type(T.quick, { min: 22, max: 48 })
      await sleep(250)
      await a.click(page.locator(`button[aria-label="${T.ui.expiry}"]`).first())
      await sleep(400)
      await a.click(page.locator(`button[aria-label="${T.ui.hours8}"]`).first(), { after: 300 })
      await a.move(620, 360, 500)
      await sleep(900)
      return { rec: await rec.stop() }
    },
  },

  // Ctrl+S pops the section out as a floating sticky; typing there updates the main window.
  windows: {
    launch: { size: { width: 800, height: 500 }, uiState: { activeNoteId: ID.launch, activeSectionId: 'stasks', sidebarMode: 'floating' } },
    composite: true,
    async run(ctx, a, T) {
      const { page, app } = ctx
      await a.show(600, 330)
      const rec = await startRecording(page)
      await sleep(500)
      await a.move(520, 300)
      const winP = app.waitForEvent('window')
      await a.keys('Control+S')
      const sticky = await winP
      await sticky.waitForLoadState('domcontentloaded')
      await sticky.waitForSelector('.ProseMirror')
      await injectOverlay(sticky)
      const srec = await startRecording(sticky)
      const sb = await app.evaluate(({ BrowserWindow }) => {
        const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('#sticky'))
        return w.getContentBounds()
      })
      const layout = windowsLayout(ctx.size, sb)
      await sleep(600)
      // Hand the cursor over to the sticky at the same on-canvas spot.
      const target = { x: 255, y: 215 }
      const viaMain = { x: target.x + layout.sticky.x - layout.main.x, y: target.y + layout.sticky.y - layout.main.y }
      await a.move(viaMain.x, viaMain.y, 700)
      await a.hide()
      const s = actor(sticky)
      await s.show(target.x, target.y)
      await focusLastTask(sticky)
      await sticky.keyboard.press('Enter')
      await s.type(T.stickyLine, { min: 35, max: 75 })
      await sleep(1300)
      const mainRec = await rec.stop()
      const stickyRec = await srec.stop()
      return { rec: mainRec, sticky: stickyRec, layout }
    },
  },

  // Brain view (the fuller notebook): open it and orbit it; then, in its AI panel, set up a
  // provider (your own API key → OpenAI + a fake key) and ask — the answer streams in while the
  // notes it used light up in the brain. Talks to the local mock (routeOpenAiToMock).
  brain: {
    speed: 1.3,
    crf: 43,
    launch: { size: { width: 1040, height: 650 }, full: true, uiState: { activeNoteId: ID.launch, activeSectionId: 'sroadm', sidebarMode: 'floating' } },
    llm: 'byo',
    async run(ctx, a, T) {
      const { app, page, lang } = ctx
      await routeOpenAiToMock(app, ctx.llmPort)
      const notes = demoContent(lang, { full: true }).notes
      await fakeChatSources(app, BRAIN_SOURCES.map((id) => {
        const n = notes.find((x) => x.id === id)
        return { noteId: id, sectionId: n.sections[0].id, title: n.title }
      }))
      // The "Enable local AI" prompt (no embeddings in this throwaway profile) is dismissed
      // the instant it mounts — the clip shows the brain as it looks once AI is set up.
      await page.evaluate(([title, cancel]) => {
        const mo = new MutationObserver(() => {
          for (const h of document.querySelectorAll('h2')) {
            if (h.textContent.trim() !== title) continue
            const btn = [...h.closest('div.rounded-lg').querySelectorAll('button')].find((b) => b.textContent.trim() === cancel)
            if (btn) btn.click()
          }
        })
        mo.observe(document.body, { childList: true, subtree: true })
      }, [T.ui.enableAi, T.ui.cancel])
      await a.show(620, 320)
      const rec = await startRecording(page)
      await sleep(250)
      await a.click(page.locator(`button[title="${T.ui.openBrain}"]`).first(), { after: 1300 })
      const cb = await page.evaluate(() => {
        const c = [...document.querySelectorAll('canvas')].sort((x, y) => y.width - x.width)[0]
        const r = c.getBoundingClientRect()
        return { x: r.x, y: r.y, w: r.width, h: r.height }
      })
      const cx = cb.x + cb.w * 0.5, cy = cb.y + cb.h * 0.45
      // A small turn only: the brain reads best from the side.
      await a.dragFrom(cx - 30, cy + 20, cx + 30, cy + 26, { ms: 800, after: 450 })
      // Provider: your own API key → OpenAI → paste the key → Save.
      await a.click(page.getByText(T.ui.yourKey, { exact: true }).first(), { after: 450 })
      const select = page.locator('select').last()
      await a.moveTo(select, { fx: 0.4 })
      await sleep(140)
      await page.evaluate(() => window.__nfo.pulse())
      await select.selectOption('openai')
      await sleep(450)
      // The key field sits below the panel's fold once Base URL shows up: scroll it into view.
      const keyInput = page.locator('input[type="password"]').first()
      await keyInput.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' }))
      await sleep(650)
      await a.click(keyInput, { fx: 0.3, after: 150 })
      await a.type(T.apiKey, { min: 14, max: 30 })
      await sleep(200)
      await a.click(page.getByRole('button', { name: T.ui.save, exact: true }).first(), { after: 900 })
      // Ask (the tabs scrolled up with the panel: bring them back first).
      const chatTab = page.getByRole('button', { name: T.ui.chatTab, exact: true }).first()
      await chatTab.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
      await sleep(600)
      await a.click(chatTab, { after: 450 })
      await a.click(page.locator('textarea').last(), { fx: 0.3, after: 120 })
      await a.type(T.question, { min: 22, max: 48 })
      await sleep(180)
      await a.press('Enter', '↵')
      const tail = T.answer.replace(/[*_`#]/g, '').slice(-14)
      await page.waitForFunction((tail) => document.body.innerText.includes(tail), tail, { timeout: 20000 }).catch(() => {})
      await a.move(cx + 60, cy + 120, 800)
      await sleep(1600)
      return { rec: await rec.stop() }
    },
  },

  // Chat sidebar in the editor, answered by the local mock (streaming).
  ai: {
    speed: 1.3,
    launch: { size: { width: 960, height: 600 }, uiState: { activeNoteId: ID.launch, activeSectionId: 'sroadm', sidebarMode: 'floating' } },
    llm: true,
    async run(ctx, a, T) {
      const { page } = ctx
      await reloadMain(ctx)
      await injectOverlay(page)
      await a.show(560, 360)
      const rec = await startRecording(page)
      await sleep(400)
      await a.click(page.locator(`button[aria-label="${T.ui.openChat}"], button[title="${T.ui.openChat}"]`).first(), { after: 450 })
      await a.click(page.locator('textarea').last(), { after: 120 })
      await a.type(T.question, { min: 22, max: 48 })
      await sleep(180)
      await a.press('Enter', '↵')
      // Wait for the streamed answer to reach its last line, then hold on it.
      const tail = T.answer.replace(/[*_`#]/g, '').slice(-14)
      await page.waitForFunction((tail) => document.body.innerText.includes(tail), tail, { timeout: 20000 }).catch(() => {})
      await sleep(700)
      await a.move(430, 420, 700)
      await sleep(900)
      return { rec: await rec.stop() }
    },
  },

  // An AI agent in a terminal gets a plain-language request and runs the NoteFlow CLI; then the
  // app slides in and the new task shows up in it live. Composed over a backdrop (see encodeAgents).
  // The `noteflow add` is SIMULATED: simulateCliAdd() writes what the CLI would write.
  agents: {
    speed: 1.2,
    composite: 'agents',
    launch: {
      size: { width: AGENTS.app.w, height: AGENTS.app.h },
      uiState: { activeNoteId: ID.launch, activeSectionId: 'stasks', sidebarMode: 'floating' },
      // Tasks ends on its task list (no trailing "Hiring: …" line), so the appended task joins it.
      tweak: ({ notes }) => {
        const sec = notes.find((n) => n.id === ID.launch).sections.find((s) => s.id === 'stasks')
        sec.content = sec.content.split('\n').filter((l) => l.startsWith('- [')).join('\n')
      },
    },
    async run(ctx, a, T) {
      const { app, page, notes } = ctx
      const A = T.agent
      const note = readCliNote(notes, ID.launch)
      const sec = note.sections.find((s) => s.id === 'stasks')
      const taskText = A.task.replace(/^- \[ \] /, '')
      const q = (s) => `"${s}"`
      const cmdSections = `noteflow sections ${q(A.noteQuery)}`
      const cmdAdd = `noteflow add ${q(A.task)} --title ${q(note.title)} --section ${q(sec.name)}`
      const term = await openFakeTerminal(app, A.window, AGENTS.term)
      await highlightNewTask(page, taskText)
      // No blinking text caret in the app: the agent writes, not the user.
      await page.evaluate(() => document.activeElement?.blur())
      const appRec = await startRecording(page)
      const rec = await startRecording(term)
      await sleep(650)
      // Typed through the page API: Playwright inserts non-ASCII characters (á, ó…) without a keydown.
      for (const ch of A.request) {
        await term.evaluate((c) => window.T.key(c), ch)
        await sleep(rand(16, 38) + (ch === ' ' ? rand(10, 50) : 0))
      }
      await sleep(380)
      await term.evaluate(() => window.T.submit())
      await term.evaluate((t) => window.T.think(t), A.thinking)
      await sleep(900)
      await term.evaluate((t) => window.T.say(t), A.status)
      await sleep(320)
      let call = await term.evaluate((c) => window.T.tool(c), cmdSections)
      await sleep(700)
      await term.evaluate(([i, out]) => window.T.toolDone(i, out), [call, cliSectionsOutput(note)])
      await sleep(550)
      call = await term.evaluate((c) => window.T.tool(c), cmdAdd)
      await sleep(250)
      // NoteFlow slides in while the command "runs"; the write lands once it has settled.
      const enterTs = Date.now() / 1000
      await sleep(AGENTS.enterMs + 380)
      const res = simulateCliAdd(notes, ID.launch, sec.name, A.task)
      await page.waitForFunction((needle) => [...document.querySelectorAll('li[data-type="taskItem"]')]
        .some((li) => li.textContent.includes(needle)), taskText, { timeout: 8000 })
      await sleep(150)
      await term.evaluate(([i, out]) => window.T.toolDone(i, out), [call, [`Added to "${res.title}" → "${res.section}" (+${A.task.length} chars)`]])
      await sleep(450)
      await term.evaluate((t) => window.T.say(t, true), A.done)
      await sleep(1900)
      const termRec = await rec.stop()
      return { rec: termRec, app: await appRec.stop(), enterTs }
    },
  },

  // Montage, hard cuts between shots: encrypt a note · new note from a template · themes.
  more: {
    speed: 1.4,
    launch: (T) => ({
      size: { width: 800, height: 500 },
      uiState: { activeNoteId: ID.ideas, activeSectionId: 'sinbox', sidebarMode: 'floating' },
      files: {
        'templates.json': JSON.stringify([{
          id: 'tpl1on1x', name: T.template.name, title: T.template.name, createdAt: new Date().toISOString(),
          sections: T.template.sections.map(([name, content], i) => ({ id: `tpls0${i}`, name, content, isRawMode: false })),
        }], null, 2),
      },
    }),
    async run({ page }, a, T) {
      const now = () => Date.now() / 1000
      const cuts = []
      await a.show(520, 300)
      const rec = await startRecording(page)
      await sleep(200)
      // 1 · Encrypt the open note.
      // The note's ⋯ menu (the section map's chevrons share the title, so skip them).
      await a.click(page.locator(`button[title="${T.ui.sectionOptions}"]:not(.section-map-chevron)`).first(), { after: 300 })
      await a.click(page.getByText(T.ui.encrypt, { exact: true }).first(), { after: 300 })
      const pw = page.locator('input[type="password"]')
      await a.click(pw.nth(0), { after: 80, fx: 0.8 })
      await a.type('hunter2!', { min: 25, max: 45 })
      await page.keyboard.press('Tab')
      await a.type('hunter2!', { min: 18, max: 35 })
      await sleep(150)
      await a.press('Enter', '↵')
      await sleep(1100)
      // 2 · New note from a template (opening Settings → Templates is cut).
      let c0 = now()
      await page.locator(`button[title="${T.ui.settings}"]`).first().click()
      await page.getByText(T.ui.templates, { exact: true }).first().click()
      await sleep(450)
      const newBtn = page.getByText(T.ui.newNote, { exact: true }).first()
      const nb = await newBtn.boundingBox()
      await a.show(nb.x - 60, nb.y + 70)
      await sleep(80)
      cuts.push([c0, now()])
      await sleep(250)
      await a.click(newBtn, { after: 1100 })
      // 3 · Themes, live (opening Settings → Appearance is cut).
      c0 = now()
      await page.locator(`button[title="${T.ui.settings}"]`).first().click()
      await page.getByText(T.ui.appearance, { exact: true }).first().click()
      await sleep(450)
      const theme = (name) => page.locator('button', { hasText: name }).first()
      const tb = await theme('Midnight Blue').boundingBox()
      await a.show(tb.x + tb.width / 2 - 40, tb.y + tb.height + 60)
      await sleep(80)
      cuts.push([c0, now()])
      await sleep(250)
      await a.click(theme('Midnight Blue'), { after: 400 })
      const posterTs = Date.now() / 1000
      await sleep(300)
      await a.click(theme('Arctic Day'), { after: 500 })
      await a.click(theme('NoteFlow Light'), { after: 500 })
      await a.click(theme('NoteFlow Dark'), { after: 650 })
      return { rec: await rec.stop(), cuts, posterTs }
    },
  },

  // Settings → Sync: the two choices (nothing connected) → NoteFlow Cloud's details → back →
  // GitHub Sync.
  sync: {
    speed: 1.25,
    launch: { size: { width: 880, height: 550 }, uiState: { activeNoteId: ID.launch, activeSectionId: 'sroadm', sidebarMode: 'floating' } },
    async run({ page }, a, T) {
      await a.show(560, 330)
      const rec = await startRecording(page)
      await sleep(200)
      await a.click(page.locator(`button[title="${T.ui.settings}"]`).first(), { after: 350 })
      await a.click(page.getByText(T.ui.sync, { exact: true }).first(), { after: 900 })
      await a.moveTo(page.getByText(T.ui.cloud, { exact: true }).first(), { ms: 600 })
      await sleep(500)
      await a.click(page.getByText(T.ui.seeCloud, { exact: true }).first(), { after: 1000 })
      await a.move(400, 300, 700)
      await sleep(900)
      await a.click(page.getByText(T.ui.syncOptions, { exact: true }).first(), { after: 700 })
      await a.moveTo(page.getByText(T.ui.github, { exact: true }).first(), { ms: 600 })
      await sleep(500)
      await a.moveTo(page.getByText(T.ui.connectGh, { exact: true }).first(), { ms: 500 })
      await sleep(1100)
      return { rec: await rec.stop() }
    },
  },

  // An existing README (in a throwaway "projects/acme-api" folder) linked from the big +'s context
  // menu — the native file picker is stubbed in main to return it — then edited in place (the
  // write lands in the file), then changed on disk from outside: the note reloads live.
  'linked-files': {
    speed: 1.2,
    launch: { size: { width: 900, height: 563 }, uiState: { activeNoteId: ID.launch, activeSectionId: 'sroadm', sidebarMode: 'pinned', collapsedFolderIds: [ID.fProduct] } },
    async run({ app, page, tmpRoot }, a, T) {
      const L = T.linked
      const proj = path.join(tmpRoot, 'projects', 'acme-api')
      fs.mkdirSync(proj, { recursive: true })
      const file = path.join(proj, 'README.md')
      fs.writeFileSync(file, L.readme)
      await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }) }, file)
      await a.show(560, 330)
      const rec = await startRecording(page)
      await sleep(300)
      await a.click(page.locator(`button[aria-label^="${T.ui.newNoteBtn}"]`).first(), { button: 'right', after: 550 })
      await a.click(page.getByText(L.menu, { exact: true }).first(), { after: 900 })
      // The dialog's button sits over a section-link pill of the note underneath: a real click
      // there would leave the pointer on it as the dialog closes and pop its hover preview over the
      // README. So the fake cursor clicks while the real pointer is parked elsewhere.
      const confirm = page.getByRole('button', { name: L.confirm, exact: true }).first()
      await a.moveTo(confirm)
      await sleep(140)
      await page.mouse.move(600, 470)
      await page.evaluate(() => window.__nfo.pulse())
      await confirm.evaluate((b) => b.click())
      await sleep(300)
      await a.move(600, 470, 380)
      await sleep(700)
      // Edit it: a new step at the end of the Setup list, saved straight into the file.
      await focusEditorEnd(page)
      await a.move(560, 400, 600)
      await page.keyboard.press('Enter')
      // The list ends in inline code (`npm run dev`): don't carry that mark into the new step.
      await page.evaluate(() => {
        const ed = [...document.querySelectorAll('.ProseMirror')].find((e) => e.editor).editor
        ed.view.dispatch(ed.state.tr.setStoredMarks([]))
      })
      await a.type(L.newStep, { min: 25, max: 55 })
      const waitFile = async (needle) => {
        for (let i = 0; i < 60 && !fs.readFileSync(file, 'utf8').includes(needle); i++) await sleep(100)
      }
      await waitFile(L.newStepNeedle)
      await sleep(900)
      // Someone else edits the file (another editor, a git pull): the note picks it up live.
      fs.appendFileSync(file, L.external)
      await page.waitForFunction((n) => document.body.innerText.includes(n), L.externalNeedle, { timeout: 8000 })
      await sleep(1600)
      return { rec: await rec.stop() }
    },
  },

  // Agent tasks, end to end. 1 · two tasks of a launch checklist are handed to an agent (robot icon
  // → Queued) and Run is pressed; 2 · a (fake, generic) agent terminal opens over the app and works
  // through them with the noteflow CLI; 3 · the note follows it live — running box, then the tick,
  // then the next task — and the done task's box opens its report; 4 · the title bar's "agents"
  // button opens the agents view of the brain (the opening is cut out, the window fills the canvas):
  // every project with its agents (two more demo notes with tasks already handed over,
  // AGENT_TASKS.others), the launch note's tasks — one done, one running — and one more is queued
  // from there. Numbered captions name each step.
  // Run is intercepted in main (interceptAgentRun): no real terminal, no approval dialog, nothing
  // runs. Every write of `noteflow run` / `noteflow task …` is SIMULATED (simulateCliTaskWrite) and
  // the take waits for the app to pick each one up through its watcher.
  'agent-tasks': {
    speed: 1.25,
    composite: 'agent-tasks',
    crf: 40, // the turning brain of step 4 is costly to encode
    launch: (T) => ({
      size: { width: AGENT_TASKS.app.w, height: AGENT_TASKS.app.h },
      uiState: { activeNoteId: AGENT_TASKS.note.id, activeSectionId: AGENT_TASKS.note.tasks, sidebarMode: 'floating' },
      // Custom command: nothing on screen names a real product (its name in the CLI is "agent").
      settings: { agentTasks: { enabled: true, onFinish: 'check', launch: 'terminal', agent: 'custom', agentCommand: 'agent {prompt}' } },
      tweak: (content) => {
        const A = T.agentTasks
        content.notes.push({
          id: AGENT_TASKS.note.id, title: A.note, group: ID.gWork, folder: ID.fProduct, daysAgo: 0,
          sections: [
            { id: AGENT_TASKS.note.tasks, name: A.sections[0], content: A.tasks.map((t) => `- [ ] ${t}`).join('\n') },
            { id: AGENT_TASKS.note.notes, name: A.sections[1], content: A.notes },
          ],
        })
        addOtherAgentTaskLines(content, T)
      },
      afterSeed: (notesDir) => seedOtherAgentTasks(notesDir, T),
    }),
    async run(ctx, a, T) {
      const { app, page, notes } = ctx
      const A = T.agentTasks
      const noteId = AGENT_TASKS.note.id
      await interceptAgentRun(app)
      // The agents view's look (AGENT_TASKS.viewStorage) is read from localStorage as it loads.
      await page.evaluate((kv) => { for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v) }, AGENT_TASKS.viewStorage)
      // The agent-tasks store asks main whether Run is possible as it loads: reload so it asks the
      // intercepted handler (and the stores above read their storage again).
      await reloadMain(ctx)
      await injectOverlay(page)
      await injectStepCaptions(page)
      await keepClosedSidebarInert(page)
      const term = await openFakeTerminal(app, A.window, AGENT_TASKS.term, { font: 13 })
      const row = (i) => page.locator('li[data-type="taskItem"]').nth(i)
      const waitBox = (i, kind) => row(i).locator(`.agent-box--${kind}`).first().waitFor({ timeout: 10000 })
      const say = (text) => term.evaluate((t) => window.T.say(t), text)
      const tool = (cmd) => term.evaluate((c) => window.T.tool(c), cmd)
      const toolDone = (call, lines) => term.evaluate(([i, out]) => window.T.toolDone(i, out), [call, lines])
      const step = (n, where) => page.evaluate(([n, text, where]) => window.__nfStep(n, text, where), [n, A.steps[n - 1], where])

      await a.show(470, 430)
      // The app from the main process (all its frames: the brain of step 4 turns), the terminal by CDP.
      const appRec = await startFrameRecording(app, ctx.rawDir)
      const termRec = await startRecording(term)
      await sleep(350)
      // 1 · Hand two tasks to the agent: the robot icon shows on hover; a click queues the task.
      await step(1)
      await sleep(700)
      for (const i of [0, 1]) {
        await a.moveTo(row(i), { fx: 0.32, ms: 650 })
        await sleep(380)
        await a.click(row(i).locator('.agent-task-trigger').first(), { ms: 700, after: 750 })
      }
      // Run (next to the queue's count, right of the title).
      await a.click(page.locator('.agent-queue-btn--run').first(), { ms: 750, after: 0 })
      const req = await waitAgentRun(app)
      const [first, second] = req.ids
      const inTs = Date.now() / 1000
      await sleep(250)
      await a.hide()
      // The real pointer leaves the Run button (no hover state left on it under the terminal).
      await page.mouse.move(470, 470)
      // 2 · The terminal: `noteflow run` claims the batch (first task running, the other queued) and
      // launches the agent with its prompt.
      await step(2)
      await term.evaluate((l) => window.T.note(l), `  Launching agent on 2 tasks (${req.ids.join(' ')})…`)
      const startedAt = new Date(Date.now() - AGENT_TASKS.startedAgoMs).toISOString()
      simulateCliTaskWrite(notes, noteId, (w) => {
        for (const id of req.ids) Object.assign(w.block(id).meta, { onFinish: 'check', batch: req.ids.join(',') })
        w.setState(second, 'queued')
        w.setState(first, 'running')
        Object.assign(w.block(first).meta, {
          startedAt, lastSignal: startedAt, machine: AGENT_TASKS.machine, cwd: AGENT_TASKS.cwd,
          gitBranch: AGENT_TASKS.branch, gitStartHead: '4f9c2d1e8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d', agent: 'agent', run: '9e2f4a6c8b0d1e3f',
        })
      })
      await waitBox(0, 'running')
      await sleep(500)
      const prompt = cliFormat().buildRunPrompt({
        lang: ctx.lang, ids: req.ids, noteTitle: A.note, sectionName: A.sections[0], briefing: '',
      }).split('\n').slice(0, 2).join('\n')
      await term.evaluate((p) => window.T.key(p), prompt)
      await sleep(450)
      await term.evaluate(() => window.T.submit())
      await term.evaluate((t) => window.T.think(t), A.thinking)
      await sleep(650)
      await say(A.say[0])
      await sleep(250)
      // `task start` inside its own run only prints the briefing again (it writes nothing).
      let call = await tool(`noteflow task start ${first}`)
      await sleep(550)
      await toolDone(call, briefingLines(first, A.note, A.sections[0], A.tasks[0]))
      await sleep(450)
      call = await tool(`noteflow task report ${first} "${A.progress[0]}" --percent ${AGENT_TASKS.percent[0]}`)
      await sleep(300)
      simulateCliTaskWrite(notes, noteId, (w) => {
        const block = w.setState(first, 'running')
        block.meta.progress = A.progress[0]
        block.meta.percent = String(AGENT_TASKS.percent[0])
        block.meta.lastSignal = w.nowIso
        delete block.meta.question
      })
      await toolDone(call, [`Reported ${first}: ${AGENT_TASKS.percent[0]}% · ${A.progress[0]}`])
      // 3 · …while the note follows it.
      await step(3)
      await sleep(900)
      await say(A.say[1])
      await sleep(300)
      call = await tool(`noteflow task finish ${first} --file report.md`)
      await sleep(500)
      simulateCliTaskWrite(notes, noteId, (w) => {
        const block = w.setState(first, 'done', { checked: true })
        Object.assign(block.meta, {
          onFinish: 'check', finishedAt: w.nowIso, lastSignal: w.nowIso,
          gitEndHead: 'b81e7c40d2f95a3e6c1b8d7f0a2e4c6b9d1f3a5e', gitCommits: '1', gitFilesChanged: '2',
        })
        delete block.meta.question
        delete block.meta.failReason
        delete block.meta.run
        block.body = A.report
      })
      await waitBox(0, 'done')
      await toolDone(call, [`Finished ${first}: done — checked off, report saved`, `Next: noteflow task start ${second}`])
      await sleep(900)
      await say(A.say[2])
      await sleep(200)
      call = await tool(`noteflow task start ${second}`)
      await sleep(450)
      simulateCliTaskWrite(notes, noteId, (w) => {
        const block = w.setState(second, 'running')
        for (const key of ['finishedAt', 'progress', 'percent', 'question', 'failReason', 'gitBranch', 'gitStartHead', 'gitEndHead', 'gitCommits', 'gitFilesChanged', 'agent', 'run']) {
          delete block.meta[key]
        }
        Object.assign(block.meta, {
          startedAt: w.nowIso, lastSignal: w.nowIso, machine: AGENT_TASKS.machine, cwd: AGENT_TASKS.cwd,
          gitBranch: AGENT_TASKS.branch, gitStartHead: 'b81e7c40d2f95a3e6c1b8d7f0a2e4c6b9d1f3a5e', agent: 'agent', run: '9e2f4a6c8b0d1e3f',
        })
      })
      await waitBox(1, 'running')
      await toolDone(call, briefingLines(second, A.note, A.sections[0], A.tasks[1]))
      await sleep(400)
      call = await tool(`noteflow task report ${second} "${A.progress[1]}" --percent ${AGENT_TASKS.percent[1]}`)
      await sleep(300)
      simulateCliTaskWrite(notes, noteId, (w) => {
        const block = w.setState(second, 'running')
        block.meta.progress = A.progress[1]
        block.meta.percent = String(AGENT_TASKS.percent[1])
        block.meta.lastSignal = w.nowIso
      })
      await toolDone(call, [`Reported ${second}: ${AGENT_TASKS.percent[1]}% · ${A.progress[1]}`])
      await sleep(1300)
      // The terminal steps aside; back in the note, the done task's box opens the agent's report.
      const outTs = Date.now() / 1000
      await sleep(AGENT_TASKS.leave.ms + 150)
      const termTake = await termRec.stop()
      const box = row(0).locator('.agent-box').first()
      const bb = await box.boundingBox()
      await a.show(bb.x + 170, bb.y + 230)
      await sleep(250)
      await a.click(box, { ms: 750, after: 0 })
      await page.locator('[role="dialog"]').first().waitFor({ timeout: 5000 })
      // The report opens over the caption's corner: the caption bows out.
      await page.evaluate(() => window.__nfStep(0))
      await sleep(300)
      await a.move(bb.x + 420, bb.y + 140, 700)
      await sleep(2300)
      // 4 · The agents view of the brain, from the title bar's button (the brain view's mode is
      // Agents, so it says "agents"). Its opening is cut out — the clip crossfades into the view
      // already open (encodeAgentTasks): no transition frames, no sidebar sweeping across.
      // (Located while it still has its tooltip: while its list of tasks shows, it has none.)
      const viewBtn = page.locator(`button[title^="${T.ui.openAgents}"]`).first()
      await a.moveTo(viewBtn, { ms: 950 })
      // Resting on it shows the handed-over tasks of every project (AgentsHoverList) — a glimpse.
      await page.locator('.agents-hover').first().waitFor({ timeout: 3000 })
      await sleep(1300)
      await page.evaluate(() => window.__nfo.pulse())
      const cutFrom = Date.now() / 1000
      const at = await page.evaluate(() => window.__nfo.pos())
      await page.mouse.click(at.x, at.y)
      // Meanwhile the window grows to the whole canvas (AGENT_TASKS.view) and the cursor waits in an
      // empty spot of the view (over the button, its hover would open the list of tasks).
      await setMainBounds(app, { x: 60, y: 60, width: AGENT_TASKS.view.w, height: AGENT_TASKS.view.h })
      await page.locator('.av-card').first().waitFor({ timeout: 15000 })
      const rest = { x: AGENT_TASKS.view.w * 0.55, y: AGENT_TASKS.view.h * 0.3 }
      await page.mouse.move(rest.x, rest.y)
      await a.show(rest.x, rest.y)
      // Let the brain's first frames, the synapses' growth and the cards' entrance settle.
      await sleep(2200)
      const cutTo = Date.now() / 1000
      // It opens on the first project (by title); the take goes to the launch note's.
      await sleep(500)
      await step(4, 'center')
      await sleep(1100)
      await a.click(page.locator('.av-chip-h', { hasText: A.note }).first(), { ms: 900, after: 1300 })
      // Hand one more of its tasks over from here: its box queues it (the brain answers with a ripple).
      const card = (text) => page.locator('.av-card', { hasText: text }).first()
      await a.click(card(A.tasks[2]).locator('.av-port'), { ms: 850, after: 700 })
      // The pointer steps off the card into the empty band between the column's header and its first
      // section (its hover actions fade) and the view plays on a moment.
      const box2 = await card(A.tasks[2]).boundingBox()
      const head = await page.locator('.av-colhead').first().boundingBox()
      const sec = await page.locator('.av-gh').first().boundingBox()
      await a.move(box2.x + box2.width * 0.62, (head.y + head.height + sec.y) / 2, 900)
      const posterTs = Date.now() / 1000
      await sleep(1400)
      return { rec: await appRec.stop(), term: termTake, inTs, outTs, cut: [cutFrom, cutTo], posterTs }
    },
  },

  // /draw → the canvas: two boxes with a label each, joined by an arrow → Done: the drawing sits in
  // the note. Then a Mermaid diagram already in another section (as the AI or the CLI writes them)
  // shows drawn too.
  drawings: {
    speed: 1.3,
    launch: (T) => ({
      size: { width: 900, height: 563 },
      uiState: { activeNoteId: ID.launch, activeSectionId: 'sroadm', sidebarMode: 'floating' },
      extraSections: {
        [ID.launch]: [{
          id: 'sarchi', name: T.draw.section,
          content: `${T.draw.mermaidIntro}\n\n<!-- drawing -->\n\`\`\`mermaid\n${T.draw.mermaid}\n\`\`\`\n<!-- /drawing -->`,
        }],
      },
    }),
    async run({ page }, a, T) {
      const D = T.draw
      await keepClosedSidebarInert(page)
      // Caret on a fresh paragraph at the end of the Roadmap.
      await focusEditorEnd(page)
      await page.keyboard.press('Enter')
      await a.show(520, 330)
      const rec = await startRecording(page)
      await sleep(350)
      await a.type('/draw', { min: 55, max: 90 })
      await sleep(400)
      await a.press('Enter', '↵')
      await page.locator('[data-drawing-ready="true"]').first().waitFor({ timeout: 15000 })
      await sleep(500)
      const tool = (name) => page.locator(`[data-testid="toolbar-${name}"]`).first()
      // A labelled box: pick the rectangle, drag it out, double-click inside to write its label.
      const box = async (x, y, w, h, label) => {
        await a.click(tool('rectangle'), { ms: 600, after: 200 })
        await a.dragFrom(x, y, x + w, y + h, { ms: 650, after: 250 })
        await a.move(x + w / 2, y + h / 2, 350)
        await sleep(120)
        await page.evaluate(() => window.__nfo.pulse())
        await page.mouse.dblclick(x + w / 2, y + h / 2)
        await sleep(250)
        await a.type(label, { min: 55, max: 95 })
        await sleep(200)
        await page.keyboard.press('Escape')
        await sleep(300)
      }
      const right = D.boxes[1].length > 7 ? 190 : 140
      await box(230, 240, 140, 56, D.boxes[0])
      await box(520, 240, right, 56, D.boxes[1])
      // The arrow from the first box to the second (it binds to both).
      await a.click(tool('arrow'), { ms: 600, after: 200 })
      await a.dragFrom(376, 268, 514, 268, { ms: 650, after: 250 })
      await page.keyboard.press('Escape')
      await a.move(450, 400, 500)
      await sleep(500)
      await a.click(page.locator('[data-drawing-done]').first(), { ms: 700, after: 0 })
      await page.locator('.drawing-node svg').first().waitFor({ timeout: 10000 })
      await sleep(500)
      await a.move(860, 330, 600)
      const posterTs = Date.now() / 1000
      await sleep(1000)
      // A Mermaid diagram (written by the AI or the CLI) is drawn too.
      await a.click(page.locator('.section-map-tab', { hasText: D.section }).first(), { ms: 750, after: 0 })
      await page.getByText(D.mermaidIntro).first().waitFor({ timeout: 10000 })
      await page.locator('.drawing-node svg').first().waitFor({ timeout: 10000 })
      await sleep(400)
      // Rest in the margin, clear of the card's Edit button and its resize handle.
      await a.move(848, 330, 700)
      await sleep(1500)
      return { rec: await rec.stop(), posterTs }
    },
  },

  // Rest on the folded line under a note → its section map unfolds → click a cell → the note
  // opens there (its map stays open in the row); then the sidebar's ⋯ menu switches the style
  // to "As row" for real, and every note shows its sections.
  'section-map': {
    speed: 1.2,
    launch: (T) => ({
      size: { width: 900, height: 563 },
      // Product folder collapsed: a tidier list (Product launch still shows in Favorites).
      uiState: { activeNoteId: ID.launch, activeSectionId: 'sroadm', sidebarMode: 'pinned', collapsedFolderIds: [ID.fProduct] },
      // Hiring (near the top of the list) with four sections: a map worth unfolding.
      extraSections: { [ID.hiring]: T.hiringExtra.map(([name, content], i) => ({ id: `shirx${i}`, name, content })) },
    }),
    async run({ page, lang }, a, T) {
      const { S } = demoContent(lang)
      await a.show(620, 330)
      const rec = await startRecording(page)
      await sleep(350)
      const p = await a.moveTo(page.locator(`button[data-note-id="${ID.hiring}"] .nsm-line`).first(), { fx: 0.35 })
      await page.locator('.nsm-peek .nsm-cell').first().waitFor({ timeout: 3000 })
      await sleep(800)
      // Browse the unfolded cells a little before picking one.
      await a.move(p.x + 40, p.y, 350)
      await sleep(300)
      await a.click(page.locator('.nsm-peek .nsm-cell', { hasText: S.loop }).first(), { after: 900 })
      await a.move(620, 300, 700)
      await sleep(900)
      // The ⋯ menu at the bottom of the sidebar → Sections → As row: every note shows its row.
      await a.click(page.locator(`button[aria-label="${T.ui.moreOptions}"]`).last(), { after: 550 })
      await a.click(page.locator('[role="menu"] [role="menuitemradio"]', { hasText: T.ui.sectionsAsRow }).first(), { after: 900 })
      await a.move(150, 250, 900)
      await sleep(500)
      await a.move(170, 330, 700)
      await sleep(1100)
      return { rec: await rec.stop() }
    },
  },

  // Ctrl+' folds the sidebar into the minimap → the left edge brings it back as a panel →
  // resting on a collapsed group peeks at its notes.
  // Web-only (docs/public/clips): no longer a tour slide, so it is not recorded by default.
  'floating-sidebar': {
    webOnly: true,
    speed: 1.2,
    launch: { size: { width: 900, height: 563 }, uiState: { activeNoteId: ID.launch, activeSectionId: 'sroadm', sidebarMode: 'pinned', collapsedGroupIds: [ID.gWork, ID.gLearn] } },
    async run({ app, page, size, lang }, a) {
      const work = demoContent(lang).groups.find((g) => g.id === ID.gWork).name
      // The group peek only opens in a focused window.
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus())
      await focusEditorEnd(page)
      await a.show(600, 300)
      const rec = await startRecording(page)
      await sleep(500)
      await a.keys("Control+'", null, 1100)
      await sleep(1300)
      // Left edge → the floating panel slides in.
      await a.move(11, size.height * 0.45, 800)
      await sleep(900)
      const header = page.locator('.sbg-ghb').filter({ has: page.locator('.sbg-gname', { hasText: work }) }).first()
      await a.moveTo(header, { fx: 0.72, ms: 700 })
      await page.locator('[data-peek-index]').first().waitFor({ timeout: 3000 })
      await sleep(900)
      // On the title, not on the row's section line (that would unfold its map over the list).
      await a.moveTo(page.locator('[data-peek-index="1"]').first(), { fx: 0.55, fy: 0.25, ms: 650 })
      await sleep(1300)
      return { rec: await rec.stop() }
    },
  },

  // The stamp button drops the default snippet (today's date) at the caret; its arrow lists the rest.
  snippets: {
    speed: 1.25,
    launch: (T) => ({
      size: { width: 800, height: 500 },
      uiState: { activeNoteId: ID.habits, activeSectionId: 'shabit', sidebarMode: 'floating' },
      files: {
        'snippets.json': JSON.stringify(T.snippets.map((sn, i) => ({
          id: `snipdem${i}`, name: sn.name, content: sn.content, createdAt: new Date().toISOString(), ...(i === 0 ? { isDefault: true } : {}),
        })), null, 2),
      },
    }),
    async run({ page }, a, T) {
      // Caret on a fresh paragraph below the task list.
      await focusLastTask(page)
      await page.keyboard.press('Enter')
      await page.keyboard.press('Enter')
      await a.show(520, 330)
      const rec = await startRecording(page)
      await sleep(350)
      await a.click(page.locator(`button[aria-label^="${T.ui.insertSnippet}"]`).first(), { after: 450 })
      await a.type(T.journalLine, { min: 22, max: 48 })
      await sleep(450)
      await a.click(page.locator(`button[aria-label="${T.ui.chooseSnippet}"]`).first(), { after: 450 })
      await a.moveTo(page.locator('[role="menu"] [role="menuitem"]').nth(1), { fx: 0.35, ms: 600 })
      await sleep(1300)
      return { rec: await rec.stop() }
    },
  },
}

// Where the main window and the sticky sit on the composed "desktop" (CSS px).
function windowsLayout(size, sticky) {
  const main = { x: 0, y: 0, w: size.width, h: size.height }
  const st = { x: size.width - 205, y: size.height - 265, w: sticky.width, h: sticky.height }
  const pad = 34
  let minX = Math.min(main.x, st.x) - pad, minY = Math.min(main.y, st.y) - pad
  let w = Math.max(main.x + main.w, st.x + st.w) + pad - minX
  let h = Math.max(main.y + main.h, st.y + st.h) + pad - minY
  const target = OUT_W / OUT_H
  if (w / h > target) { const nh = w / target; minY -= (nh - h) / 2; h = nh } else { const nw = h * target; minX -= (nw - w) / 2; w = nw }
  const off = (r) => ({ ...r, x: r.x - minX, y: r.y - minY })
  return { canvas: { w, h }, main: off(main), sticky: off(st) }
}

function makeBackdrop(file, w, h) {
  // Soft "desktop": deep indigo → slate diagonal with a faint warm glow top-left.
  const g = (a, b) => `(${a})*(1-(X/W+Y/H)/2)+(${b})*((X/W+Y/H)/2)`
  const glow = `exp(-(pow(X-W*0.22\\,2)+pow(Y-H*0.18\\,2))/(2*pow(W*0.33\\,2)))`
  ffmpeg(['-f', 'lavfi', '-i', `color=c=black:s=${w}x${h}`, '-frames:v', '1', '-vf',
    `format=gbrp,geq=r='${g(38, 16)}+46*${glow}':g='${g(32, 20)}+26*${glow}':b='${g(74, 38)}+30*${glow}'`, file])
}

// Composes the main window + the sticky (each recorded on its own, real timings) over a backdrop.
function encodeWindows(result, work, outBase, scale) {
  const { rec, sticky, layout } = result
  const speed = result.speed || 1
  const mainList = writeConcat(rec, path.join(work, 'main'), { speed })
  const stickyList = writeConcat(sticky, path.join(work, 'sticky'), { from: rec.t0, to: rec.t1, speed })
  const px = (v) => Math.round((v * scale) / 2) * 2
  const CW = px(layout.canvas.w), CH = px(layout.canvas.h)
  const M = layout.main, S = layout.sticky
  const mw = mainList.frameW, mh = mainList.frameH, sw = stickyList.frameW, sh = stickyList.frameH
  const sm = px(28)
  const bg = path.join(work, 'bg.png'); makeBackdrop(bg, CW, CH)
  const mMask = path.join(work, 'mmask.png'); makeMask(mMask, mw, mh, px(9))
  const sMask = path.join(work, 'smask.png'); makeMask(sMask, sw, sh, px(9))
  const mSh = path.join(work, 'mshadow.png'); makeShadow(mSh, mw, mh, sm, 150)
  const sSh = path.join(work, 'sshadow.png'); makeShadow(sSh, sw, sh, sm, 170)
  const appear = (Math.max(0, sticky.frames[0].ts - rec.t0) / speed).toFixed(3)
  const fc = [
    '[1:v]fps=30,format=rgba[mv]', '[2:v]format=gray[mm]', '[mv][mm]alphamerge[main]',
    '[3:v]fps=30,format=rgba[sv]', '[4:v]format=gray[smk]', `[sv][smk]alphamerge,fade=t=in:st=${appear}:d=0.22:alpha=1[st]`,
    `[6:v]format=rgba,fade=t=in:st=${appear}:d=0.22:alpha=1[ssh]`,
    `[0:v][5:v]overlay=${px(M.x) - sm}:${px(M.y) - sm + px(10)}[b1]`,
    `[b1][main]overlay=${px(M.x)}:${px(M.y)}:shortest=1[b2]`,
    `[b2][ssh]overlay=${px(S.x) - sm}:${px(S.y) - sm + px(12)}[b3]`,
    `[b3][st]overlay=${px(S.x)}:${px(S.y)}[b4]`,
    `[b4]scale=${OUT_W}:${OUT_H}:flags=lanczos,format=yuv420p[out]`,
  ].join(';')
  const tmp = outBase + '.tmp.mkv'
  ffmpeg(['-loop', '1', '-framerate', '30', '-i', bg,
    '-f', 'concat', '-safe', '0', '-i', mainList.listPath, '-loop', '1', '-framerate', '30', '-i', mMask,
    '-f', 'concat', '-safe', '0', '-i', stickyList.listPath, '-loop', '1', '-framerate', '30', '-i', sMask,
    '-loop', '1', '-framerate', '30', '-i', mSh, '-loop', '1', '-framerate', '30', '-i', sSh,
    '-filter_complex', fc, '-map', '[out]', '-t', mainList.duration.toFixed(3), '-c:v', 'ffv1', '-an', tmp])
  return tmp
}

// ── "agents": fake agent terminal + simulated `noteflow add` + composition ──
// The CLI's own note.md parser/serializer (pure functions; requiring the CLI runs nothing and
// opens no Cloud/GitHub session — it only runs commands when executed as a script).
const cliFormat = () => require('../cli/noteflow.js')

function noteDirById(notesDir, noteId) {
  const dir = fs.readdirSync(notesDir).find((d) => d === noteId || d.endsWith(`-${noteId}`))
  if (!dir) throw new Error(`note ${noteId} not found in ${notesDir}`)
  return path.join(notesDir, dir)
}

// Reads a note folder the way the CLI's readNoteFolder does (section content as on disk).
function readCliNote(notesDir, noteId) {
  const { splitFrontmatter, parseNoteYaml } = cliFormat()
  const dir = noteDirById(notesDir, noteId)
  const note = parseNoteYaml(splitFrontmatter(fs.readFileSync(path.join(dir, 'note.md'), 'utf8')).frontmatter)
  for (const s of note.sections) {
    s.content = fs.readFileSync(path.join(dir, path.basename(s.file || `${s.id}.md`)), 'utf8').replace(/\r\n/g, '\n')
  }
  return { ...note, dir }
}

// What `noteflow sections "<q>"` prints (cmdSections), without its blank first/last lines.
function cliSectionsOutput(note) {
  const lines = (c) => (c ? c.split('\n').length : 0)
  return [`Sections of "${note.title}":`, ...note.sections.map((s) =>
    `  ${s.name}  (${lines(s.content)} lines${s.isRawMode ? ', text' : ', markdown'}${s.aiHidden ? ', hidden from AI' : ''})`)]
}

// The exact file change of `noteflow add "<text>" --title <note> --section <existing section>`
// (cmdAdd → writeNoteFolder): append to the section, then rewrite note.md (fresh `updated`) and
// every section file. Done here, in the throwaway notes dir — NEVER by running the CLI, whose
// NoteFlow Cloud session NOTEFLOW_NOTES_DIR does not isolate.
function simulateCliAdd(notesDir, noteId, sectionName, text) {
  const note = readCliNote(notesDir, noteId)
  const sec = note.sections.find((s) => s.name.toLowerCase() === sectionName.toLowerCase())
  const base = (sec.content || '').replace(/\n$/, '')
  sec.content = base ? base + '\n' + text : text
  fs.writeFileSync(path.join(note.dir, 'note.md'), cliFormat().serializeNoteMd(note), 'utf-8')
  for (const s of note.sections) fs.writeFileSync(path.join(note.dir, `${s.id}.md`), s.content || '', 'utf-8')
  return { title: note.title, section: sec.name }
}

// Briefly lights up the task the agent adds, as soon as the app renders it (capture-only overlay).
async function highlightNewTask(page, needle) {
  await page.evaluate((needle) => {
    const style = document.createElement('style')
    style.textContent = `.__nf_hl{position:fixed;pointer-events:none;z-index:2147483646;border-radius:7px;
      background:rgb(var(--accent) / .2);box-shadow:0 0 0 1.5px rgb(var(--accent) / .55);animation:__nfhl 2.4s ease-out forwards}
      @keyframes __nfhl{0%{opacity:0;transform:scale(.97)}14%{opacity:1;transform:none}100%{opacity:.6}}`
    document.head.appendChild(style)
    const find = () => [...document.querySelectorAll('li[data-type="taskItem"]')].find((li) => li.textContent.includes(needle))
    const mo = new MutationObserver(() => {
      const li = find()
      if (!li) return
      mo.disconnect()
      requestAnimationFrame(() => {
        const r = li.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(li.querySelector('p') || li)
        const right = Math.max(r.left + 80, range.getBoundingClientRect().right)
        const d = document.createElement('div')
        d.className = '__nf_hl'
        d.style.cssText = `left:${r.left - 8}px;top:${r.top - 3}px;width:${right - r.left + 22}px;height:${r.height + 6}px`
        document.body.appendChild(d)
      })
    })
    mo.observe(document.body, { childList: true, subtree: true, characterData: true })
  }, needle)
}

// The fake terminal: an extra frameless window of the launched app (terminalHtml), shown without
// stealing focus. `box` = its content size ({ w, h }).
async function openFakeTerminal(app, title, box, opts = {}) {
  const winP = app.waitForEvent('window')
  await app.evaluate(({ BrowserWindow }, b) => {
    const w = new BrowserWindow({ ...b, useContentSize: true, frame: false, show: false, resizable: false, backgroundColor: '#0d1117' })
    w.loadURL('about:blank')
    w.showInactive()
  }, { x: 140, y: 90, width: box.w, height: box.h })
  const term = await winP
  await term.waitForLoadState('domcontentloaded')
  await term.setContent(terminalHtml(title, opts))
  await term.evaluate(() => document.fonts.ready)
  return term
}

// ── "agent-tasks": Run intercepted + simulated `noteflow run` / `noteflow task …` writes ──
// Main's Run handlers are swapped for stubs: Run is offered (as with Node.js installed), the note
// has a project folder, and a launch only records the request — no terminal, no CLI, no native
// approval dialog. The take opens its fake terminal when the request arrives.
async function interceptAgentRun(app) {
  await app.evaluate(({ ipcMain }, folder) => {
    globalThis.__nfRunRequests = []
    for (const ch of ['agent-run:info', 'agent-run:get-folder', 'agent-run:preflight', 'agent-run:terminal']) ipcMain.removeHandler(ch)
    ipcMain.handle('agent-run:info', () => ({ terminal: true, node: true }))
    ipcMain.handle('agent-run:get-folder', () => ({ folder, exists: true }))
    ipcMain.handle('agent-run:preflight', () => ({ ok: true, folder }))
    ipcMain.handle('agent-run:terminal', (_event, req) => { globalThis.__nfRunRequests.push(req); return { ok: true } })
  }, AGENT_TASKS.cwd)
}

/** The first Run request that reached main ({ noteId, ids, context }). */
async function waitAgentRun(app) {
  for (let i = 0; i < 150; i++) {
    const req = await app.evaluate(() => globalThis.__nfRunRequests[0] || null)
    if (req) return req
    await sleep(40)
  }
  throw new Error('Run never reached main')
}

// The first lines `noteflow task start <id>` prints (agentBriefing); the agent's UI folds the rest.
function briefingLines(id, note, section, task) {
  return [`TASK ${id}`, `Note: ${note}`, `Section: ${section}`, `Task: ${task}`, '… +14 lines']
}

// The exact file change of a task command (agentTransaction → applyAgentWrite of the CLI): the
// edited task lines of each section file, agent.md (reconcileAgentBlocks — the block follows its
// line — then serializeAgentDoc) and note.md with a fresh `updated` (and the edited sections'). The
// CLI's own functions, on the throwaway notes dir — NEVER the CLI itself (its NoteFlow Cloud
// session is not isolated by NOTEFLOW_NOTES_DIR). `work(w)` makes the change: w.setState(id, state,
// { checked }) (setAgentTaskState: the line's marker / box + the block's state) and w.block(id).
function simulateCliTaskWrite(notesDir, noteId, work) {
  const cli = cliFormat()
  const note = readCliNote(notesDir, noteId)
  const agentFile = path.join(note.dir, cli.AGENT_MD)
  const blocks = fs.existsSync(agentFile) ? cli.parseAgentDoc(fs.readFileSync(agentFile, 'utf8')) : []
  const nowMs = Date.now()
  const nowIso = new Date(nowMs).toISOString()
  const edited = new Set()
  const w = {
    nowIso,
    block(id) {
      let b = blocks.find((x) => x.id === id)
      if (!b) { b = { id, meta: { createdAt: nowIso }, body: '' }; blocks.push(b) }
      return b
    },
    setState(id, state, { checked } = {}) {
      for (const sec of note.sections) {
        const t = cli.agentTaskLines(sec.content).find((x) => x.marker && x.marker.id === id)
        if (!t) continue
        let line = cli.withAgentMarker(t.line, id, state)
        if (checked !== undefined) line = cli.withAgentTaskChecked(line, checked)
        if (line !== t.line) {
          const lines = sec.content.split('\n')
          lines[t.index] = line
          sec.content = lines.join('\n')
          edited.add(sec)
        }
        const b = w.block(id)
        if (!b.meta.title) b.meta.title = t.text
        if (!b.meta.section) b.meta.section = sec.name
        b.meta.state = state
        return b
      }
      throw new Error(`task ${id} is not in the note`)
    },
  }
  work(w)
  for (const sec of edited) sec.updated = nowIso
  for (const sec of edited) fs.writeFileSync(path.join(note.dir, `${sec.id}.md`), sec.content, 'utf-8')
  const doc = cli.serializeAgentDoc(cli.reconcileAgentBlocks(blocks, note.sections, nowMs))
  if (doc) fs.writeFileSync(agentFile, doc, 'utf-8')
  else fs.rmSync(agentFile, { force: true })
  fs.writeFileSync(path.join(note.dir, 'note.md'), cli.serializeNoteMd(note), 'utf-8')
}

// The task lines of AGENT_TASKS.others, appended to their demo sections (tweak, before seeding).
function addOtherAgentTaskLines(content, T) {
  const O = T.agentTasks.others
  for (const project of AGENT_TASKS.others) {
    const sec = content.notes.find((n) => n.id === project.noteId).sections.find((s) => s.id === project.sectionId)
    const lines = project.tasks.map((t) => `- [${t.checked ? 'x' : ' '}] ${O[t.text]} 🤖${t.id}:${t.state}`)
    sec.content = `${sec.content.replace(/\n+$/, '')}\n\n${lines.join('\n')}`
  }
}

// …and their agent.md blocks, written the CLI's way (simulateCliTaskWrite) in the seeded notes dir.
function seedOtherAgentTasks(notesDir, T) {
  const O = T.agentTasks.others
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString()
  for (const project of AGENT_TASKS.others) {
    simulateCliTaskWrite(notesDir, project.noteId, (w) => {
      for (const t of project.tasks) {
        const block = w.setState(t.id, t.state)
        Object.assign(block.meta, { createdAt: ago((t.started || 5) + 20), onFinish: t.state === 'review' ? 'review' : 'check' })
        if (!t.started) continue
        Object.assign(block.meta, {
          startedAt: ago(t.started), lastSignal: ago(t.signal ?? t.finished ?? t.started),
          machine: AGENT_TASKS.machine, agent: 'agent', cwd: AGENT_TASKS.cwd.replace(/website$/, 'acme'),
        })
        if (t.finished) block.meta.finishedAt = ago(t.finished)
        if (t.ask) block.meta.question = O[t.ask]
        if (t.report) block.body = O[t.report]
      }
    })
  }
}

// The closed floating sidebar is invisible and `pointer-events: none`, but the segments of its notes'
// section lines set `pointer-events: auto` (index.css `.nsm-line .nsm-seg`), so a pointer passing
// over one where the panel would be pops it open over the take. Capture-only style that keeps them
// inert while the panel is closed (no effect once it is open).
async function keepClosedSidebarInert(page) {
  await page.addStyleTag({ content: 'aside[style*="pointer-events: none"] .nsm-seg{pointer-events:none!important}' })
}

// Numbered step captions (capture-only overlay, bottom-left of the window): a small mono pill in the
// theme's colours, faded in / swapped / out by `window.__nfStep(n, text)` (n = 0 hides it).
async function injectStepCaptions(page) {
  await page.evaluate(() => {
    if (window.__nfStep) return
    const style = document.createElement('style')
    style.textContent = `#__nf_step{position:fixed;left:30px;bottom:22px;z-index:2147483646;pointer-events:none;display:flex;align-items:center;gap:8px;
      padding:7px 13px 7px 11px;border-radius:8px;font:500 13px/1.2 var(--app-font-family,'JetBrains Mono',monospace);letter-spacing:-.01em;
      color:rgb(var(--text));background:rgb(var(--bg-2) / .96);border:1px solid rgb(var(--border));box-shadow:0 8px 24px rgba(0,0,0,.35);
      opacity:0;transform:translateY(6px);transition:opacity .3s ease,transform .3s ease}
      #__nf_step.on{opacity:1;transform:none}
      #__nf_step.mid{left:50%;transform:translate(-50%,6px)}#__nf_step.mid.on{transform:translate(-50%,0)}
      #__nf_step b{color:rgb(var(--accent));font-weight:700}
      #__nf_step i{font-style:normal;color:rgb(var(--text-muted))}`
    document.head.appendChild(style)
    const el = document.createElement('div')
    el.id = '__nf_step'
    document.body.appendChild(el)
    let timer = 0
    const show = (n, text, where) => {
      const mid = where === 'center'
      if (el.classList.contains('mid') !== mid) {
        // Moved while hidden, without a transition (it would slide across as it fades in).
        el.style.transition = 'none'
        el.classList.toggle('mid', mid)
        void el.offsetWidth
        el.style.transition = ''
      }
      el.replaceChildren()
      const num = document.createElement('b'); num.textContent = String(n)
      const dot = document.createElement('i'); dot.textContent = '·'
      el.append(num, dot, document.createTextNode(text))
      el.classList.add('on')
    }
    // where: 'center' = bottom-centre (over the agents view, whose console sits bottom-left).
    window.__nfStep = (n, text, where) => {
      clearTimeout(timer)
      if (!n) { el.classList.remove('on'); return }
      if (!el.classList.contains('on')) { show(n, text, where); return }
      el.classList.remove('on')
      timer = setTimeout(() => show(n, text, where), 300)
    }
  })
}

// A neutral, generic AI-agent chat in a terminal (no real product's name or look). `window.T`
// drives it: note → key → submit → think → say → tool → toolDone. The log scrolls to its last line.
function terminalHtml(title, { font = 14 } = {}) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;height:100%;overflow:hidden;background:#0d1117;color-scheme:dark}
  body{display:flex;flex-direction:column;font:${font}px/1.6 'Cascadia Mono','Cascadia Code',Consolas,'DejaVu Sans Mono',monospace;color:#c9d1d9}
  .bar{flex:none;height:34px;display:flex;align-items:center;padding:0 14px;background:#161b22;border-bottom:1px solid #21262d;
    font:500 12.5px 'Segoe UI',system-ui,sans-serif;color:#8b949e}
  .dots{display:flex;gap:7px;width:60px}.dots i{width:11px;height:11px;border-radius:50%;background:#30363d}
  .bar b{flex:1;text-align:center;font-weight:500}.bar s{width:60px}
  #log{flex:1;min-height:0;overflow:hidden;padding:16px 22px 12px}
  .l{white-space:pre-wrap;padding-left:var(--i,2ch);text-indent:calc(-1 * var(--i,2ch))}
  .gap{margin-top:9px}
  .pr{color:#56d4a8;font-weight:700}.req{color:#f0f3f6}
  .dim{color:#6e7681}.ag{color:#d2a8ff}.ok{color:#56d4a8}
  .tk{color:#79c0ff}.st{color:#e3b26b}.fl{color:#8b949e}.cmd{color:#f0f3f6}
  .out{white-space:pre;color:#8b949e;margin-left:4ch;padding-left:1.4ch;border-left:1px solid #30363d}
  .caret{display:inline-block;width:.6em;height:1.15em;vertical-align:-.2em;background:#c9d1d9;margin-left:1px;animation:bl 1.05s steps(1) infinite}
  @keyframes bl{50%{opacity:0}}
  </style></head><body><div class="bar"><span class="dots"><i></i><i></i><i></i></span><b>${esc(title)}</b><s></s></div>
  <div id="log"></div><script>
  const log = document.getElementById('log')
  const SPIN = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e }
  const caret = () => el('span', 'caret')
  // Keeps the last line in view once the log outgrows the window.
  const follow = () => log.scrollTo({ top: log.scrollHeight, behavior: 'smooth' })
  const spinner = (node) => { let i = 0; const h = setInterval(() => { node.textContent = SPIN[i++ % SPIN.length] }, 80); return () => clearInterval(h) }
  let input = null, thinking = null
  function prompt(gap) {
    const line = el('div', 'l' + (gap ? ' gap' : '')); line.append(el('span', 'pr', '❯ '))
    input = el('span', 'req'); line.append(input, caret()); log.append(line)
  }
  prompt(false)
  const calls = []
  // Command line with light syntax colours: noteflow · subcommand · "strings" · --flags.
  function command(cmd) {
    const f = document.createDocumentFragment()
    cmd.match(/"[^"]*"|\\S+|\\s+/g).forEach((t, i) => {
      const cls = /^\\s/.test(t) ? null : i === 0 ? 'tk' : t.startsWith('"') ? 'st' : t.startsWith('--') ? 'fl' : 'cmd'
      f.append(cls ? el('span', cls, t) : document.createTextNode(t))
    })
    return f
  }
  window.T = {
    // A line printed before the agent starts (the CLI that launched it), above its prompt.
    note(text) { log.insertBefore(el('div', 'l dim', text), input.parentElement); follow() },
    key(ch) { input.textContent += ch },
    submit() { input.parentElement.querySelector('.caret').remove() },
    think(text) {
      const line = el('div', 'l gap dim'); const s = el('span', 'ag', SPIN[0]); line.append(s, ' ' + text)
      log.append(line); thinking = { line, stop: spinner(s) }; follow()
    },
    // Agent message, streamed word by word. last = then show a fresh prompt.
    say(text, last) {
      if (thinking) { thinking.stop(); thinking.line.remove(); thinking = null }
      const line = el('div', 'l gap'); line.append(el('span', last ? 'ok' : 'ag', last ? '✓ ' : '● '))
      const body = el('span'); line.append(body); log.append(line); follow()
      const words = text.match(/\\S+\\s*/g)
      return new Promise((done) => {
        let i = 0
        const tick = () => { body.textContent += words[i++]; follow(); if (i < words.length) setTimeout(tick, 34); else { if (last) { prompt(true); follow() } done() } }
        tick()
      })
    },
    tool(cmd) {
      const line = el('div', 'l gap'); line.style.setProperty('--i', '4ch')
      const s = el('span', 'ag', SPIN[0]); line.append(s, el('span', 'dim', ' $ '), command(cmd))
      log.append(line); follow(); calls.push({ s, stop: spinner(s) }); return calls.length - 1
    },
    toolDone(i, lines) {
      const c = calls[i]; c.stop(); c.s.textContent = '✓'; c.s.className = 'ok'
      const out = el('div', 'out', lines.join('\\n')); log.append(out); follow()
    },
  }
  </script></body></html>`
}

// Terminal (master take) + the app, over the backdrop: the terminal opens centred alone; at the
// app's entrance it slides top-left while the app fades and slides in from the right.
function encodeAgents(result, work, outBase, scale) {
  const { rec, app, enterTs } = result
  const speed = result.speed || 1
  const termList = writeConcat(rec, path.join(work, 'term'), { speed })
  const appList = writeConcat(app, path.join(work, 'app'), { from: rec.t0, to: rec.t1, speed })
  const px = (v) => Math.round((v * scale) / 2) * 2
  const L = AGENTS
  const CW = px(L.canvas.w), CH = px(L.canvas.h)
  const tw = termList.frameW, th = termList.frameH, aw = appList.frameW, ah = appList.frameH
  const sm = px(28)
  const bg = path.join(work, 'bg.png'); makeBackdrop(bg, CW, CH)
  const tMask = path.join(work, 'tmask.png'); makeMask(tMask, tw, th, px(10))
  const aMask = path.join(work, 'amask.png'); makeMask(aMask, aw, ah, px(9))
  const tSh = path.join(work, 'tshadow.png'); makeShadow(tSh, tw, th, sm, 160)
  const aSh = path.join(work, 'ashadow.png'); makeShadow(aSh, aw, ah, sm, 170)
  const at = Math.max(0, (enterTs - rec.t0) / speed)
  const dur = L.enterMs / 1000 / speed
  // Ease-out cubic between two CSS-px positions, from the app's entrance on (ffmpeg expr, per frame).
  const ease = `(1-pow(1-clip((t-${at.toFixed(3)})/${dur.toFixed(3)},0,1),3))`
  const pos = (from, to, off = 0) => `'${px(from) + off}+(${px(to) - px(from)})*${ease}'`
  const fadeIn = `fade=t=in:st=${at.toFixed(3)}:d=${(0.3 / speed).toFixed(3)}:alpha=1`
  const fc = [
    '[1:v]fps=30,format=rgba[tv]', '[2:v]format=gray[tm]', '[tv][tm]alphamerge[term]',
    '[3:v]fps=30,format=rgba[av]', '[4:v]format=gray[am]', `[av][am]alphamerge,${fadeIn}[app]`,
    `[6:v]format=rgba,${fadeIn}[ash]`,
    `[0:v][5:v]overlay=x=${pos(L.termFrom.x, L.termTo.x, -sm)}:y=${pos(L.termFrom.y, L.termTo.y, -sm + px(10))}[b1]`,
    `[b1][term]overlay=x=${pos(L.termFrom.x, L.termTo.x)}:y=${pos(L.termFrom.y, L.termTo.y)}[b2]`,
    `[b2][ash]overlay=x=${pos(L.appFrom.x, L.appTo.x, -sm)}:y=${pos(L.appFrom.y, L.appTo.y, -sm + px(12))}[b3]`,
    `[b3][app]overlay=x=${pos(L.appFrom.x, L.appTo.x)}:y=${pos(L.appFrom.y, L.appTo.y)}[b4]`,
    `[b4]scale=${OUT_W}:${OUT_H}:flags=lanczos,format=yuv420p[out]`,
  ].join(';')
  const tmp = outBase + '.tmp.mkv'
  ffmpeg(['-loop', '1', '-framerate', '30', '-i', bg,
    '-f', 'concat', '-safe', '0', '-i', termList.listPath, '-loop', '1', '-framerate', '30', '-i', tMask,
    '-f', 'concat', '-safe', '0', '-i', appList.listPath, '-loop', '1', '-framerate', '30', '-i', aMask,
    '-loop', '1', '-framerate', '30', '-i', tSh, '-loop', '1', '-framerate', '30', '-i', aSh,
    '-filter_complex', fc, '-map', '[out]', '-t', termList.duration.toFixed(3), '-c:v', 'ffv1', '-an', tmp])
  return tmp
}

// The app (master take, still on the backdrop) + the terminal, which slides and fades in over the
// app's lower-right part when Run reaches main (inTs) and leaves the same way (outTs). `cut` =
// [from, to] wall-clock span left out (the agents view opening, while the window grows to the whole
// canvas): the windowed take crossfades into the full-canvas one after it (CUT_FADE s of the clip).
// Frames go in as constant-rate numbered sequences (writeSequence), not the concat list, whose
// 1/25 s rounding made the turning brain judder: the app's frames come at ~30 a second
// (startFrameRecording) and the take plays 1.25× faster, so 24 fps gives every frame a new picture.
// Returns the lossless file + the poster's time in the clip.
const SEQ_FPS = 24
const CUT_FADE = 0.35
function encodeAgentTasks(result, work, outBase, scale) {
  const { rec, term, inTs, outTs, cut, posterTs } = result
  const speed = result.speed || 1
  const appA = writeSequence(rec, path.join(work, 'app'), { to: cut ? cut[0] : rec.t1, speed, fps: SEQ_FPS })
  const appB = cut ? writeSequence(rec, path.join(work, 'app2'), { from: cut[1], speed, fps: SEQ_FPS }) : null
  const termSeq = writeSequence(term, path.join(work, 'term'), { from: rec.t0, to: cut ? cut[0] : rec.t1, speed, fps: SEQ_FPS })
  const duration = appA.duration + (appB ? appB.duration - CUT_FADE : 0)
  const px = (v) => Math.round((v * scale) / 2) * 2
  const L = AGENT_TASKS
  const CW = px(L.canvas.w), CH = px(L.canvas.h)
  const aw = appA.frameW, ah = appA.frameH, tw = termSeq.frameW, th = termSeq.frameH
  const sm = px(28)
  const bg = path.join(work, 'bg.png'); makeBackdrop(bg, CW, CH)
  const aMask = path.join(work, 'amask.png'); makeMask(aMask, aw, ah, px(9))
  const tMask = path.join(work, 'tmask.png'); makeMask(tMask, tw, th, px(10))
  const aSh = path.join(work, 'ashadow.png'); makeShadow(aSh, aw, ah, sm, 150)
  const tSh = path.join(work, 'tshadow.png'); makeShadow(tSh, tw, th, sm, 175)
  const tIn = Math.max(0, (inTs - rec.t0) / speed), dIn = L.enter.ms / 1000 / speed
  const tOut = Math.max(0, (outTs - rec.t0) / speed), dOut = L.leave.ms / 1000 / speed
  // Ease-out cubic in, ease-in quad out (ffmpeg expressions of t, evaluated per frame).
  const easeIn = `(1-pow(1-clip((t-${tIn.toFixed(3)})/${dIn.toFixed(3)},0,1),3))`
  const easeOut = `pow(clip((t-${tOut.toFixed(3)})/${dOut.toFixed(3)},0,1),2)`
  const pos = (base, inOff, outOff, off = 0) => `'${px(base) + off}+${px(inOff)}*(1-${easeIn})+${px(outOff)}*${easeOut}'`
  const fades = `fade=t=in:st=${tIn.toFixed(3)}:d=${(0.32 / speed).toFixed(3)}:alpha=1,fade=t=out:st=${(tOut + dOut * 0.25).toFixed(3)}:d=${(dOut * 0.75).toFixed(3)}:alpha=1`
  const fc = [
    '[1:v]format=rgba[av]', '[2:v]format=gray[am]', '[av][am]alphamerge[app]',
    '[3:v]format=rgba[tv]', '[4:v]format=gray[tm]', `[tv][tm]alphamerge,${fades}[term]`,
    `[6:v]format=rgba,${fades}[tsh]`,
    `[0:v][5:v]overlay=${px(L.app.x) - sm}:${px(L.app.y) - sm + px(10)}[b1]`,
    `[b1][app]overlay=${px(L.app.x)}:${px(L.app.y)}:shortest=1[b2]`,
    // The terminal's take ends at the cut, long after it left: past its end it stays out (eof pass).
    `[b2][tsh]overlay=x=${pos(L.term.x, L.enter.dx, L.leave.dx, -sm)}:y=${pos(L.term.y, L.enter.dy, L.leave.dy, -sm + px(12))}:eof_action=pass[b3]`,
    `[b3][term]overlay=x=${pos(L.term.x, L.enter.dx, L.leave.dx)}:y=${pos(L.term.y, L.enter.dy, L.leave.dy)}:eof_action=pass,`
      + `scale=${OUT_W}:${OUT_H}:flags=lanczos,format=yuv420p[out]`,
  ].join(';')
  const still = (file) => ['-loop', '1', '-framerate', String(SEQ_FPS), '-i', file]
  const seq = (sq) => ['-framerate', String(SEQ_FPS), '-i', sq.pattern]
  const tmp = outBase + '.tmp.mkv'
  // Two passes: the windowed composite, then the crossfade into the full-canvas take (one graph with
  // both once deadlocked ffmpeg for good).
  const windowed = appB ? path.join(work, 'windowed.mkv') : tmp
  ffmpeg([...still(bg), ...seq(appA), ...still(aMask), ...seq(termSeq), ...still(tMask), ...still(aSh), ...still(tSh),
    '-filter_complex', fc, '-map', '[out]', '-t', appA.duration.toFixed(3), '-r', String(SEQ_FPS), '-c:v', 'ffv1', '-an', windowed])
  if (appB) {
    ffmpeg(['-i', windowed, ...seq(appB), '-filter_complex',
      `[0:v]settb=1/${SEQ_FPS},format=yuv420p[a];[1:v]scale=${OUT_W}:${OUT_H}:flags=lanczos,settb=1/${SEQ_FPS},format=yuv420p[b];`
      + `[a][b]xfade=transition=fade:duration=${CUT_FADE}:offset=${(appA.duration - CUT_FADE).toFixed(3)}[out]`,
      '-map', '[out]', '-t', duration.toFixed(3), '-r', String(SEQ_FPS), '-c:v', 'ffv1', '-an', tmp])
  }
  // The poster's wall-clock instant → the clip (after the cut and its crossfade).
  let posterAt
  if (posterTs) {
    posterAt = cut && posterTs >= cut[1]
      ? appA.duration - CUT_FADE + (posterTs - cut[1]) / speed
      : (posterTs - rec.t0) / speed
  }
  return { tmp, posterAt }
}

// ── Runner ──────────────────────────────────────────────────────────────────
async function recordClip(opts, id, lang, work) {
  const clip = CLIPS[id]
  const T = TEXT[lang]
  const launchOpts = typeof clip.launch === 'function' ? clip.launch(T) : clip.launch
  const server = clip.llm ? await startMockLlm(() => T.answer) : null
  const ctx = await launchApp(opts, lang, launchOpts)
  // Frames recorded from the main process (startFrameRecording) go here: they outlive closeApp.
  ctx.rawDir = path.join(work, `${id}.${lang}.raw`)
  let result
  try {
    // llm: 'byo' = the take sets the provider up on screen; the mock only answers.
    if (server) ctx.llmPort = server.address().port
    if (server && clip.llm !== 'byo') await configureMockLlm(ctx, ctx.llmPort)
    await injectOverlay(ctx.page)
    result = await clip.run(ctx, actor(ctx.page), T)
  } finally {
    await closeApp(ctx)
    if (server) server.close()
  }
  const outBase = path.join(opts.out, `${id}.${lang}`)
  const clipWork = path.join(work, `${id}.${lang}`)
  fs.rmSync(clipWork, { recursive: true, force: true })
  const speed = clip.speed ?? DEFAULT_SPEED
  // A clip may pin its poster to a wall-clock moment of the take (posterTs).
  if (result.posterTs) result.posterAt = clipTime(result.posterTs, result.rec.t0, result.cuts || [], speed)
  try {
    if (clip.composite) {
      const encode = { agents: encodeAgents, 'agent-tasks': encodeAgentTasks }[clip.composite] || encodeWindows
      // An encoder returns the lossless file, or { tmp, posterAt } when it places the poster itself.
      const out = encode({ ...result, speed }, clipWork, outBase, opts.scale)
      const { tmp, posterAt = result.posterAt } = typeof out === 'string' ? { tmp: out } : out
      finishClip(tmp, outBase, { posterAt, crf: clip.crf })
    } else {
      const list = writeConcat(result.rec, clipWork, { cuts: result.cuts || [], speed })
      encodeClip(list, result.crop || null, outBase, { posterAt: result.posterAt, cssW: ctx.size.width, cssH: ctx.size.height, crf: clip.crf })
    }
  } finally {
    fs.rmSync(outBase + '.tmp.mkv', { force: true })
  }
  return outBase
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const ids = opts.only || CLIP_IDS.filter((id) => CLIPS[id] && !CLIPS[id].webOnly)
  const langs = opts.lang === 'all' ? ['en', 'es'] : [opts.lang]
  for (const id of ids) if (!CLIPS[id]) throw new Error(`Clip "${id}" is not implemented`)
  if (!fs.existsSync(path.join(opts.app, 'dist', 'index.html')) || !fs.existsSync(path.join(opts.app, 'dist-electron', 'main.js'))) {
    throw new Error(`${opts.app} has no built dist/ + dist-electron/ (run npm run build there)`)
  }
  fs.mkdirSync(opts.out, { recursive: true })
  const work = opts.frames || fs.mkdtempSync(path.join(os.tmpdir(), 'nf-whatsnew-frames-'))
  const failed = []
  for (const lang of langs) {
    for (const id of ids) {
      process.stdout.write(`- ${id}.${lang} ... `)
      try {
        const base = await recordClip(opts, id, lang, work)
        const kb = (fs.statSync(base + '.webm').size / 1024).toFixed(0)
        console.log(`${probeDuration(base + '.webm').toFixed(1)}s, ${kb} KB`)
        if (opts.frames) sampleFrames(base + '.webm', path.join(opts.frames, 'samples'))
      } catch (err) {
        failed.push(`${id}.${lang}`)
        console.log('FAILED')
        console.error(err)
      }
    }
  }
  if (!opts.frames) fs.rmSync(work, { recursive: true, force: true })
  if (failed.length) { console.error(`Failed: ${failed.join(', ')}`); process.exit(1) }
}

if (require.main === module) {
  main().catch((err) => { console.error(err); process.exit(1) })
}

module.exports = { parseArgs, demoContent, seedNotes, launchApp, closeApp, injectOverlay, actor, startRecording, writeConcat, CLIPS, TEXT, ID }
