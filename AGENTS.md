# NoteFlow

App de escritorio de notas rápidas (Electron 35 + React 19 + TypeScript) para Windows/Linux/macOS.
Repo: https://github.com/yagoid/noteflow · rama `main`.

Este fichero es el **índice siempre cargado**: reglas, zonas con regla propia, mapa, stack, comandos y
flujo de trabajo. El detalle vive en ficheros hoja que caben en una lectura; el mapa dice cuál abrir.

## Reglas

- **Textos de UI = i18n en `src/i18n/`** (EN/ES, configurable en Ajustes → General). Al añadir o editar
  cualquier label, botón, placeholder, tooltip, aria-label o mensaje de UI: la clave va en `en/` (la
  fuente de verdad) y su traducción en `es/`, y se consume con `useT()`. El contenido del usuario y las
  respuestas del LLM van en el idioma del usuario. Detalle en `.agents/rules/i18n.md`.
- **GitHub y NoteFlow Cloud, a la par:** si cambias la sincronización de uno de los dos, valora si el otro
  necesita el mismo cambio y, si lo necesita, hazlo también (en la app y en el CLI). Lo que es distinto a
  propósito está en `.agents/context/sync.md`. Di el resultado de esa valoración en la respuesta final.
- **UI con diseño visible nuevo:** diseña con los principios de la skill `noteflow-features`
  § «Diseñar UI nueva» (lo documentado describe, no es plantilla). Prototipos con variantes solo si el
  usuario los pide.
- **Árbol compartido:** el checkout principal suele tener a la vez cambios sin commitear de otras sesiones.
  No uses git que descarte o mueva trabajo (`checkout`/`restore`/`reset`/`stash`/`clean`) sobre ficheros
  que no son tuyos, no te atribuyas todo el `git diff` y commitea solo tus ficheros (nada de `git add -A`).
  Motivo: un `git checkout HEAD -- <fichero>` ya borró la documentación en curso de otro agente.
- **Antes de ejecutar tests, el CLI o la app**, mira las trampas de `.agents/context/environment.md`: el
  CLI escribe en la cuenta real de NoteFlow Cloud y Vitest falla entero con la unidad en minúscula.
- **Antes de dar una tarea por terminada, lee `.agents/context/closing.md`** y cierra con sus tres pasos,
  una línea de la respuesta por paso: documentación, paridad GitHub/Cloud y pendiente para móvil. Si el
  cambio tiene sentido en móvil, el ítem se apunta con el CLI como dice ese documento (o se da el comando
  exacto si no se puede ejecutar). Motivo: es lo único que el código no recuerda por sí mismo.
- **Versión de la app: pregunta siempre antes de subirla.** No toques la `version` de `package.json` ni lo
  que la acompaña (lock, README, `PKGBUILD`) sin el sí del usuario en el chat, aunque una tarea, una nota o
  el checklist de release lo pidan. Una diapositiva del tour con `since` de la próxima versión no lo implica.
  Motivo: el número decide qué es un release, y eso lo decide el propietario.
- Los **mensajes de commit van en inglés**; la documentación, en español.

## Zonas con regla propia

Cada zona tiene una regla corta en `.agents/rules/`. Claude Code la carga sola al leer o editar un fichero
de la zona; con otra herramienta, léela al empezar a trabajar en ella. La columna de la derecha es su
resumen, no la sustituye.

| Al leer o editar… | Regla | En una línea |
|---|---|---|
| `electron/` | `.agents/rules/electron.md` | Tras tocarlo, `npm run build` y commitea `dist-electron/` (versionado; `npm run check:dist-electron` lo comprueba). Canal IPC nuevo en tres puntos: `electron/main.ts`, `electron/preload.ts` y `src/types/index.ts` |
| `cli/` | `.agents/rules/cli.md` | Si tocas `cli/noteflow.js` o `cli/noteflow-cli/SKILL.md`, sube juntos `CLI_VERSION`, la cabecera `// v` y el `version:` de la skill (`npm test` lo comprueba). El CLI escribe en la cuenta real de Cloud |
| El formato de nota: `src/lib/noteUtils.ts`, `electron/noteFormat.ts`, `cli/noteflow.js` | `.agents/rules/note-format.md` | Todo cambio del formato va a los tres espejos a la vez; ninguno conserva claves que no conoce |
| `src/i18n/`, `electron/i18n.ts` | `.agents/rules/i18n.md` | `en/` define `Messages`; `es/` es espejo completo; el main tiene su propio espejo |
| `AGENTS.md`, `.agents/`, las skills | `.agents/rules/docs-authoring.md` | Qué se documenta, dónde va y presupuestos; `npm run check:docs` lo comprueba |

## Documentación para agentes

- Documenta solo invariantes, trampas y decisiones que no se ven en el código, y retira lo que el cambio
  deja obsoleto en el mismo commit. Guía de autoría, presupuestos y dónde va cada cosa:
  `.agents/rules/docs-authoring.md`. `npm run check:docs` (también dentro de `npm test` y en la CI)
  valida tamaños, índices, rutas, referencias «§», el mapa y las rutas a `.agents/` citadas en el código.
- Las decisiones con su motivo y lo descartado están en `.agents/decisions/`, un fichero por decisión,
  enlazado desde el documento de su área.
- Revisión periódica (contrastar con el código, podar, revisar reglas tras un cambio de modelo, repetir
  los escenarios de prueba): skill `noteflow-docs-review`.
- La fuente canónica es `.agents/`; `.claude/` la enlaza con enlaces simbólicos y `.codex/agents/` la
  envuelve. No compruebes los enlaces de forma preventiva: si uno falla, usa la ruta de `.agents/`, avisa y
  repara ese enlace.

## Mapa del proyecto

Un fichero por tema; todos caben en una lectura. Abre el de la fila cuya condición se cumpla.

| Cuándo | Abre |
|---|---|
| Antes de ejecutar tests, el CLI, la app o git en un árbol compartido | `.agents/context/environment.md` (letra de unidad, CRLF, lint rojo de base, Cloud real, `npm run dev`, junctions) |
| Al terminar una tarea, antes de responder | `.agents/context/closing.md` (documentación, paridad, pendiente para móvil) |
| Al ubicar un fichero o dato, tocar IPC, `settings.json` o `ui-settings.json` | `.agents/context/architecture.md` (repo, ficheros con dueño o espejo, canales IPC, almacenamiento y ajustes) |
| Al tocar el formato en disco, la migración v1→v2 o el cifrado de notas | `.agents/context/note-format.md` (carpeta por nota, frontmatter, escapes, ancho de columna de tablas) |
| Al editar bajo `src/components/Editor/` o `src/lib/markdown*.ts` | `.agents/context/editor/markdown.md` (round-trip md↔html, kanban, espejo móvil) · `.agents/context/editor/tables.md` · `.agents/context/editor/math.md` (fórmulas `$`, `$$`) · `.agents/context/editor/tasks.md` (mover tareas, menú de tarea, progreso) · `.agents/context/editor/sections.md` (mapa, pestañas, índice flotante, deshacer, restaurar, relaciones) · `.agents/context/editor/editing.md` (menú de texto, imágenes, caret, dividers, foco, autocierre, fragmentos, búsqueda) · `.agents/context/editor/drawing.md` (Excalidraw y su formato) · `.agents/context/editor/spellcheck.md` (corrector ortográfico: sugerencias, idiomas, ajustes) |
| Al tocar las tareas con agentes (🤖, `agent.md`, Run, `noteflow task`/`run`) | Carpeta dueña `.agents/context/agent-tasks/`: `.agents/context/agent-tasks/product.md` (UX) · `.agents/context/agent-tasks/format.md` (disco y ajustes) · `.agents/context/agent-tasks/ui.md` (editor) · `.agents/context/agent-tasks/send.md` · `.agents/context/agent-tasks/run.md` · `.agents/context/agent-tasks/remote.md` (otro equipo) · `.agents/context/agent-tasks/agents-view.md` (vista del cerebro) · `.agents/context/agent-tasks/sync.md` · `.agents/context/agent-tasks/cli-task.md` · `.agents/context/agent-tasks/cli-run.md` |
| Al tocar la sincronización de cualquier backend, en la app o en el CLI | `.agents/context/sync.md` (modelo común, lo distinto a propósito, fusión por ítems) · `.agents/context/sync/provider.md` (`SyncProvider`, estado) · `.agents/context/sync/edge-cases.md` (catch-up en vivo, solo-locales) · `.agents/context/sync/origin.md` (origen del dir de notas) · `.agents/context/sync/limits.md` (huecos y arnés de pruebas) · `.agents/context/sync/cli-github.md` |
| Al tocar GitHub Sync (`electron/githubSync.ts`, `githubContents.ts`) | `.agents/context/sync/github.md` · `.agents/context/sync/github-conditional.md` (subida condicionada, conflictos) · `.agents/context/sync/github-mirror.md` |
| Al tocar NoteFlow Cloud (`electron/cloud*.ts`, `supabase/`) | `.agents/context/cloud/overview.md` (modos, claves, modelo de datos) · `.agents/context/cloud/engine.md` (subidas, borrados, ciclo) · `.agents/context/cloud/pull.md` (pull, fusión, conflictos) · `.agents/context/cloud/settings.md` · `.agents/context/cloud/versions.md` · `.agents/context/cloud/cli.md` |
| Al tocar la cuenta, suscripciones, pagos o el proxy LLM | `.agents/context/monetization.md` (visión, backend, fases) · `.agents/context/monetization/account.md` · `.agents/context/monetization/plans.md` · `.agents/context/monetization/managed-ai.md` |
| Al editar bajo `cli/` | `.agents/context/cli/core.md` (escrituras, resolución de notas, comandos, versionado) · `.agents/context/cli/auth-install.md` (logins, conexión desde la app, skill instalada) |
| Al tocar la IA (`electron/ai/`, `src/components/Brain/`, `AiPanel/`) | `.agents/context/ai.md` (índice semántico, vista cerebro) · `.agents/context/ai/llm-chat.md` (chat agéntico, tools, perfil) · `.agents/context/ai/editor-chat.md` · `.agents/context/ai/autocomplete.md` · `.agents/context/ai/brain-2d.md` |
| Al tocar la barra lateral o las vistas de contenido | `.agents/context/views/sidebar.md` · `.agents/context/views/sidebar-note-item.md` · `.agents/context/views/content-view.md` · `.agents/context/views/note-overview.md` (y previsualización al hover) |
| Al tocar notas vinculadas o importadores | `.agents/context/notes/linked.md` · `.agents/context/notes/import.md` |
| Al tocar ventanas, sticky, paneles, navegación, `fs.watch`, alarmas, auto-update, Ajustes, tour o temas | `.agents/context/desktop/windows.md` · `.agents/context/desktop/navigation.md` · `.agents/context/desktop/platform.md` · `.agents/context/desktop/settings-tour.md` · `.agents/context/desktop/themes.md` |
| Al hacer un release o tocar build, CI o electron-builder | `.agents/context/release.md` (checklist, workflows, Store) · `.agents/context/release/builder.md` · `.agents/context/release/capture.md` (test del updater, capturas) |
| Al tocar `docs/` o algo de la app que la web documenta | `.agents/context/web.md` (sitio Astro, reglas) · `.agents/context/web/inventory.md` (página → fuente de verdad) |
| Al discutir o diseñar funcionalidades, cualquier UI visible o la app desde el usuario | skill `noteflow-features` |

> Skills hermanas: `noteflow-features` (producto/UX), `noteflow-cli` (uso del CLI), `noteflow-mobile`
> (app móvil React Native), `noteflow-docs-review` (revisión de esta documentación).

## Stack tecnológico

| Capa | Tecnología |
|---|---|
| Framework desktop | Electron 35 |
| UI | React 19 + TypeScript |
| Build | Vite 7 + tsc + electron-builder 26 |
| Editor de texto | TipTap 2 (Lowlight para highlight de código, tablas) |
| Estado | Zustand 5 |
| Estilos | Tailwind CSS 3 (sistema de temas por CSS vars) |
| Parsing | js-yaml (frontmatter), nanoid (ids), date-fns (fechas) |
| Iconos | lucide-react |
| Almacenamiento | Archivos `.md` en el dir de notas (ver `.agents/context/architecture.md`) |
| Formato de notas | YAML frontmatter + cuerpo Markdown |

## Comandos de desarrollo

```bash
npm run dev            # Vite + Electron en paralelo (usa .electron-dev como user-data-dir)
npm run build          # tsc -b && vite build && tsc -p tsconfig.electron.json
npm run build:electron # solo compila electron/ → dist-electron/
npm run dist           # build + electron-builder (genera instaladores en release/)
npm run lint           # eslint (main tiene errores de base: no añadas nuevos en tus ficheros)
npm test               # vitest run — tests de lógica pura (tests/) y validador de la documentación
npm run test:watch     # vitest en modo watch
npm run check:docs     # validador de la documentación para agentes (solo)
npm run check:dist-electron   # dist-electron/ coincide con lo que compila electron/
npm run test:sync:long -- --seeds N --from S --jobs 8   # campaña larga del arnés de sync (fuzz)
```

## Flujo para editar código

Para cualquier tarea que **edite código** del proyecto, el hilo principal delega en el subagente
**`implementer`**, que hace el cambio completo y se autoverifica (verificación en su rol,
`.agents/roles/implementer.md`).

**Excepción — retoques mínimos:** los cambios muy pequeños y triviales (ajustar uno o dos valores de
CSS, un padding, un color, un typo, el texto de una clave i18n) los hace el hilo principal **directamente**,
sin lanzar el `implementer`. Si toca algo más que un valor puntual o hay lógica de por medio, se delega.

El subagente **`reviewer`** (revisa el `git diff` contra las convenciones y emite veredicto) **no es
obligatorio en todo cambio**: se lanza según el riesgo de la tarea.

**Lanzar `reviewer` si se cumple cualquiera de estas:**

- Toca una **zona delicada**: `electron/` (IPC, main), formato de nota / migración / cifrado (los 3
  espejos), sync con GitHub, IA (embeddings, grafo, chat, tools del agente), monetización (cuenta,
  entitlements, proxy LLM, nube), o build/release/CI.
- Es un cambio **amplio o estructural**: varios módulos, refactor transversal, nueva feature, nuevo
  canal IPC, cambio de esquema de datos o de ajustes.
- Puede **romper o perder datos del usuario**, o cambia comportamiento ya documentado.
- La **autoverificación no quedó limpia o no es concluyente**, o el implementer reporta dudas, riesgos
  o desviaciones de lo pedido.
- El usuario lo **pide explícitamente**.

**Se puede cerrar sin `reviewer`** cuando el cambio es pequeño, local y de bajo riesgo, y la
autoverificación quedó en verde: claves i18n y copy, estilos/CSS, ajustes visuales en un componente
aislado, typos, cambios solo en `docs/`, README o `.agents/`. En ese caso el hilo principal **lee el
`git diff` él mismo** antes de dar la tarea por buena. **En la duda, lanzar `reviewer`.**

Si el reviewer responde `CHANGES_REQUESTED`, aplicar/relanzar hasta que quede limpio.

El subagente **`tester`** (modelo pequeño) ejecuta la suite y devuelve solo lo que falla. Es opcional:
úsalo cuando el hilo principal necesite pasar `npm test` o el lint y no quiera la salida en su contexto
(tras fusionar ramas, antes de un commit, al repetir una verificación). No sustituye la autoverificación
del `implementer` ni al `reviewer`.

**Alcance impuesto por hook (Claude Code):** `scripts/agent-bash-guard.mjs` deniega al `reviewer` y al
`tester` todo comando que no sea de lectura o de verificación, y cualquier edición; solo el `implementer`
y el hilo principal editan. La lista de comandos se cambia en ese script (con su test), no en la prosa
del rol. Otras herramientas no ejecutan el hook: ahí el alcance lo sostiene el texto del rol.

Las **preguntas, exploración o lectura pura** y las **tareas operativas/git** (commit, push, releases,
correr scripts) se hacen directas, **sin** lanzar agentes. No se documenta el trabajo en ficheros:
cada agente resume en su respuesta.
