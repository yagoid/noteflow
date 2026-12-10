# NoteFlow

App de escritorio de notas rápidas (Electron 35 + React 19 + TypeScript) para Windows/Linux/macOS.
Repo: https://github.com/yagoid/noteflow · rama `main`.

Este fichero es el **índice siempre cargado**: reglas, mapa, stack, comandos y flujo de trabajo. El detalle
vive en `.agents/context/*.md` y se lee a demanda, por el tema que toques (mapa más abajo).

## Reglas

- **Textos de UI = i18n en `src/i18n/`** (EN/ES, configurable en Ajustes → General). El **inglés es la
  fuente de verdad** (`src/i18n/en/`, define el tipo `Messages`); el español (`src/i18n/es/`) es un espejo
  que TypeScript obliga a mantener completo. Al añadir/editar cualquier label, botón, placeholder, tooltip,
  aria-label o mensaje de UI: añade la clave en `en/` y su traducción en `es/`, y consúmela con `useT()`
  (o `tf()`/`plural()` para variables). El proceso main tiene su propio espejo en `electron/i18n.ts`. El
  contenido del usuario y las respuestas del LLM van en el idioma del usuario.
- **Tras tocar `electron/`:** `npm run build` y commitea `dist-electron/` (está versionado y es lo que se
  empaqueta). `npm run check:dist-electron` comprueba que está al día.
- **Canal IPC nuevo:** en los tres puntos, `electron/main.ts`, `electron/preload.ts` y `src/types/index.ts`
  (el renderer no usa Node: todo pasa por `window.noteflow.*`).
- **Formato de nota:** cualquier cambio va a sus tres espejos, `src/lib/noteUtils.ts`,
  `electron/noteFormat.ts` y `cli/noteflow.js` (detalle en `.agents/context/note-format.md`).
- **GitHub y NoteFlow Cloud, a la par:** si cambias la sincronización de uno de los dos, valora si el otro
  necesita el mismo cambio y, si lo necesita, hazlo también (en la app y en el CLI). Di el resultado de esa
  valoración en la respuesta final.
- **CLI y su skill llevan la misma versión:** si tocas `cli/noteflow.js` o `cli/noteflow-cli/SKILL.md`,
  sube juntos `CLI_VERSION`, la cabecera `// v` y el `version:` del frontmatter de la skill; `npm test` lo
  comprueba. Es independiente de la versión del escritorio.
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
- Los **mensajes de commit van en inglés**; la documentación, en español.

## Documentación para agentes

- Documenta solo invariantes, trampas y decisiones que no se ven en el código, y retira lo que el cambio
  deja obsoleto. Guía de autoría, presupuestos y dónde va cada cosa: `.agents/rules/docs-authoring.md`.
  `npm run check:docs` (también dentro de `npm test` y en la CI) valida tamaños, rutas, referencias y mapa.
- La fuente canónica es `.agents/`; `.claude/` la enlaza con enlaces simbólicos y `.codex/agents/` la
  envuelve. No compruebes los enlaces de forma preventiva: si uno falla, usa la ruta de `.agents/`, avisa y
  repara ese enlace.

## Mapa del proyecto (abre el fichero del tema que toques)

| Tema | Fichero | Cuándo abrirlo |
|---|---|---|
| Estructura de dirs · Arquitectura IPC (handlers/eventos) · modelo de almacenamiento: notas y ajustes sincronizables en el dir de notas, ajustes locales en `settings.json` del `userData` | `.agents/context/architecture.md` | Tocar/añadir IPC, ubicar un archivo o dato |
| Formato v2 (carpeta por nota) · migración v1→v2 · cifrado · ancho de columna de tablas (guiones del separador) · tareas para agentes (marcador 🤖 en la línea, fichero reservado `agent.md`) | `.agents/context/note-format.md` | Tocar el formato de nota (3 espejos), migración, cifrado, cómo se guarda una tabla o las tareas para agentes |
| Sync (GitHub y lo común con NoteFlow Cloud): base única por disco compartida por la app y el CLI · fusión por ítems · la edición gana al borrado · coordinación app ↔ CLI · GitHub (push/pull, cola de mutaciones, invariantes) · arnés de pruebas | `.agents/context/sync.md` | Tocar la sincronización (de cualquier backend, en la app o en el CLI) |
| "El Cerebro": índice semántico · vista cerebro · LLM/chat agéntico · segundo cerebro · secciones ocultas a la IA | `.agents/context/ai.md` | Tocar embeddings, grafo, chat, tools del agente o perfil |
| Patrones y decisiones (perf sidebar/búsqueda, imports, overviews, hover, relaciones, editor/markdown, sticky, alarmas, auto-update, macOS, CLI, temas, historial atrás/adelante, bloque de dibujo con Excalidraw, interfaz de las tareas con agentes, ejecutarlas desde otro dispositivo y su vista en el cerebro, cerebro en 2D sin aceleración gráfica) | `.agents/context/patterns.md` | Entender una decisión de diseño o tocar uno de esos subsistemas |
| Release · electron-builder · CI/CD · artefactos · tareas frecuentes | `.agents/context/release.md` | Hacer un release, tocar build/CI o tareas de mantenimiento |
| Web pública (Astro en `docs/`): landing + páginas `/cli` `/ai` `/features` · inventario contenido↔fuente de verdad · estética "The Brain" · i18n EN/ES | `.agents/context/web.md` | Tocar la web, o al cambiar app/CLI/IA algo que la web documenta |
| Monetización (Fase 4; 4.0 cuenta+entitlements implementada en cliente): cuenta NoteFlow · IA gestionada (proxy) · nube E2EE · pagos MoR · Supabase | `.agents/context/monetization.md` | Trabajar en suscripciones, cuenta, proxy LLM o NoteFlow Cloud |
| Trampas del entorno de desarrollo: letra de unidad con Vitest, CRLF, lint rojo de base, CLI contra la cuenta real de Cloud, `npm run dev`, worktrees con `node_modules` enlazado | `.agents/context/environment.md` | Antes de ejecutar tests, el CLI, la app o git en un árbol que no es solo tuyo |
| Cierre de un desarrollo: documentación, paridad GitHub/Cloud dicha en la respuesta, pendiente para móvil con el CLI | `.agents/context/closing.md` | Al terminar una tarea, antes de responder al usuario |
| Funcionalidades · UI · UX · atajos (producto/usuario) · proceso y principios para diseñar UI nueva | skill `noteflow-features` | Discutir/diseñar features, diseñar cualquier UI visible o entender la app desde el usuario |

> Skills hermanas: `noteflow-features` (producto/UX), `noteflow-cli` (CLI companion), `noteflow-mobile`
> (app móvil React Native). Detalle de repo/licencia en `.agents/context/architecture.md`.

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

Las **preguntas, exploración o lectura pura** y las **tareas operativas/git** (commit, push, releases,
correr scripts) se hacen directas, **sin** lanzar agentes. No se documenta el trabajo en ficheros:
cada agente resume en su respuesta.
