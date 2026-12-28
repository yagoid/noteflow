# Web: inventario de contenido ↔ fuente de verdad

- [Landing `/`](#landing-)
- [`/cli`](#cli)
- [`/ai`](#ai)
- [`/features`](#features)
- [`/agents`](#agents)
- [`/claude`](#claude)
- [`/sticky-notes-linux`](#sticky-notes-linux)
- [`/pricing`](#pricing)
- [`/notes`](#notes)
- [Textos legales y licencia](#textos-legales-y-licencia)

Cuando cambie algo en la app, este mapa dice qué tocar en la web: página → fuente de verdad → qué vigilar.
Las rutas son relativas a `docs/` salvo las del repo (`cli/`, `electron/`, `src/lib/` de la app,
`.agents/`). Editar siempre el par `.en.ts` + `.es.ts` (el tipo obliga). Arquitectura, reglas y checklist
de cierre: `.agents/context/web.md`.

## Landing `/`

Copy en `src/i18n/{en,es}.ts` (`t.*`); componente `src/components/Home.astro`. Actualizar al cambiar UX
visible o al hacer release con features destacables.

### Estructura y rail

- Orden: hero → `#what` (qué es + mosaico) → `#brain` (chat mock) → `#agents` → `#faq` → `#get`
  (descargas). CTAs a `/notes` (tras «Recomendado para», `t.intro.bestForCta`), `/cli` y `/features` (bajo el
  mosaico), `/ai` (en `#brain`), `/agents` (en `#agents`).
- Footer (columna Docs: CLI, AI, Features, AI agents, Pricing, NoteFlow in Claude, Sticky notes for
  Linux, Notes) +
  `/privacy` y `/terms`, todos **sin `data-nav`**: el script de sinapsis de la home no los conoce.
- Rail: home · `what` · brain · agents · download (`SPY` + `NAV_BRAIN`/`NAV_COLORS` del script de
  `Home.astro`, con las mismas claves `data-nav`). `#faq` **no tiene rayita a propósito**: mientras se lee
  sigue marcada `agents` y sus rayitas menores avanzan por el tramo agents+faq hasta `#get`.
- `#notes` y `#themes` siguen como anclas vacías dentro de `#what` para no romper enlaces viejos.

### Palabra rotatoria del hero

El titular es `hero.titleLead` + un final que alterna entre `hero.titleWords` (`{ pre, word }`). El HTML
servido solo lleva la primera (frase base, para SEO y sin JS) y el `<h1>` tiene `aria-label` con esa
frase; la parte animada va `aria-hidden`. Sin salto de layout (todas las palabras ocupan la misma celda) y
sin rotación con `prefers-reduced-motion`.

### `#what`: mosaico de clips

Un escenario reproduce **un** clip casi a su resolución nativa y los demás quedan alrededor como
miniaturas-póster que hacen de selector y de orden de rotación. Manifiesto `mosaicClips` en el frontmatter
de `Home.astro`; copy por clip en `t.intro.clips[id]` (`caption` corto + `label` = aria-label). Cada clip
es `<base>.{webm,mp4,webp}` (webp = póster) y varía por tema (`<id>-{dark,light}.*`), por idioma
(`<id>.{en,es}.*`) o es único.

| Clip | Ficheros | De dónde sale |
|---|---|---|
| `demo` | `public/video/demo-{dark,light}.*` | `scripts/demo-capture.cjs` del repo |
| `sections-tab`, `temp-note`, `kanban`, `sticky`, `section-preview`, `themes` | `public/mosaic/<id>-{dark,light}.*` (`themes.*` único) | `scripts/mosaic-capture.cjs` |
| `agent-tasks`, `agents` | `public/mosaic/<id>.{en,es}.*` | copias de los clips del tour (`src/assets/whats-new/<id>.<lang>.webm` del repo) |
| `mobile` | `public/mosaic/mobile.*` | copia de `src/assets/whats-new/mobile.{webm,png}` del repo |

- Las copias del tour **no se actualizan solas**: si se regraban allí, recopiarlas (webm tal cual; mp4
  H.264 CRF 26 yuv420p + faststart; póster webp de un fotograma de la toma, con ffmpeg).
- Si cambia la UI que enseña un clip, regrabarlo (dark y light, o por idioma) y revisar su caption/label.
- El chip de `themes` cita el número de temas (**14**, igual que `/features#personalize`).
- Controlador (bloque "mosaic" del script de `Home.astro`): **un solo `<video>`** (el escenario); las
  miniaturas llevan sus fuentes en `data-*` y los pósters van como fondos CSS, así solo se descarga el del
  tema actual. Botón Pause/Play clips (WCAG 2.2.2). Con `prefers-reduced-motion`: sin autoplay, sin
  rotación ni animaciones.

### `#agents`: tareas con agentes

`src/components/AgentsSection.astro`; copy en `t.agents`; bucle en `src/lib/agentsDemo.ts`. Izquierda, los
archivos de una nota de ejemplo tal cual en disco; derecha, las tarjetas que dibuja NoteFlow; una
animación de seis tareas ficticias cambia de estado sola (solo en pantalla, pestaña visible, sin
`prefers-reduced-motion`; se para con el ratón encima). El HTML servido trae el estado inicial completo.

- **El `h2`, el párrafo y la línea del CLI (`t.agents.cli`) son el único texto rastreable** (lo demás es
  animación): dicen qué hace, nombran los agentes de *Run* y enseñan `noteflow task start/finish <id>`.
  No sustituirlos por un lema sin contenido.
- Agentes nombrados = `AGENT_RUN_PRESET_NAMES` (`src/lib/agentTasks.ts` de la app).
- Marcador ` 🤖<id>:<estado>`, claves de `agent.md` (orden de `AGENT_META_KEYS`) y rutas v2
  `<slug>-<id>/<sectionId>.md` imitan el formato real (`.agents/context/agent-tasks/format.md`); los
  literales **no se traducen**.
- Estados en palabras = `src/i18n/{en,es}/brain.ts` → `agents.states` de la app (→ `t.agents.states`);
  glifos = `AgentGlyphs.tsx` de la app.
- Si cambian los estados, el formato del marcador o las claves de `agent.md`, revisar esta sección.

### `#faq`: preguntas frecuentes

`src/components/FaqSection.astro`; copy en `t.faq` (6 `items` `{ q, a }`). Desplegables nativos
`<details>`: las respuestas siguen en el HTML servido (Google indexa el contenido plegado).

- **Una sola copia del texto:** `a` es el HTML visible y `Home.astro` deriva de él el texto plano del
  JSON-LD `FAQPage`. No escribir el plano a mano. El enlace `{pricing}` lo sustituye `Home.astro` por la
  URL de `/pricing` del idioma.
- La transición de apertura va dentro de `@supports (interpolate-size: allow-keywords)` a secas: el
  autoprefixer del build no entiende `selector()` en un `@supports` y rompe el build.
- Cada respuesta repite hechos de otra fuente de verdad; **si cambian, tocar la FAQ (EN y ES)**:

| Pregunta | Fuente de verdad |
|---|---|
| Does it work offline? | qué necesita red: sync, chat con proveedor en la nube, descarga única del modelo del índice; con Ollama sin red (`.agents/context/ai.md`) |
| Where are my notes stored? | `defaultNotesDir` en `electron/syncOrigin.ts` |
| Can Claude Code or Codex read them? | `AGENT_RUN_PRESET_NAMES`; CLI en instalador de Windows y `.deb`, Node ≥ 18 = `install` de `src/i18n/docs/cli.{en,es}.ts`; Store sin CLI = `download.winStoreNote` |
| Is it free? | licencia (§ "Textos legales y licencia") y planes = `/pricing` |
| Does it run on Linux? And on macOS? | artefactos publicados (`.agents/context/release.md` § "Artefactos"); macOS sin soporte oficial |
| Is there a mobile app? | Android en Google Play (`com.yagoidz.noteflow`), sync con el mismo repo o cuenta de Cloud; iOS aún no (`CLAUDE.md` y `docs/project/{sync,release}.md` de `noteflow-mobile`). Si sale la de iPhone, cambiarla |

### Descargas (`#get` y botón del hero)

- Dos botones de descarga (Windows y Linux) del **mismo peso a propósito**: los dos son descargas.
- **Nada se hornea en build time:** la web solo se redespliega con cambios en `docs/**`, así que una
  versión o URL horneada mentiría en cuanto salga un release. El HTML de partida apunta a la **página**
  `https://github.com/yagoid/noteflow/releases/latest`; el script `data-dl` de `Home.astro` pide la API
  de GitHub y mete el `browser_download_url` del asset que casa `/-Setup\.exe$/` o `/_amd64\.deb$/`.
  Asset ausente o API caída → el botón se queda en `/releases/latest` y no sale rótulo de versión.
  Decisión: `.agents/decisions/web-download-links.md`.
- El botón del hero rotula según el SO del visitante y enlaza a `#get`, no al binario: allí están la
  versión, la Store y el aviso de SmartScreen.
- Nota de la Store (`download.winStoreNote`): ofrece la Microsoft Store como opción (el instalador de
  GitHub sigue siendo el recomendado) con lo que gana (sin aviso de SmartScreen) y lo que pierde: **sin
  CLI ni abrir al iniciar sesión** (`.agents/context/release.md` § "Microsoft Store (MSIX/APPX)"). El
  README dice lo mismo. Si la Store gana esas dos cosas, actualizar la nota.
- Nota de SmartScreen (`download.winNote`): el instalador de Windows **no está firmado**. Cuando haya
  firma de código, esta nota se borra.

## `/cli`

Fuente de verdad: **`noteflow help` (`cmdHelp` en `cli/noteflow.js`) y el código del CLI**, no la skill
`cli/noteflow-cli/SKILL.md` (es la guía para agentes, no una referencia). Al revisar la página, contrastar
con `noteflow help`.

- Tabla de comandos, flags y ejemplos: `src/data/cli.ts` (estructural, `desc: {en,es}` inline por fila;
  un `#cmd-<id>` por fila). Tabla de flags globales `globalFlags` (la mantiene la web). Prosa
  (instalación, formato v2, avisos, troubleshooting, `#agent-tasks`): `src/i18n/docs/cli.{en,es}.ts`.
- **La versión publicada no se escribe a mano:** el dict lleva `%CLI_VERSION%` y `getCliContent`
  (`src/i18n/docs/cli.ts`) lo sustituye en build por `CLI_VERSION` de `cli/noteflow.js`
  (`src/lib/cliVersion.ts`; si no lo encuentra, el build falla). Por eso `pages.yml` también se dispara
  con cambios en `cli/noteflow.js`. El comentario de cabecera de `src/data/cli.ts` dice a mano hasta qué
  versión cubre la tabla.
- **Hueco abierto:** la tabla cubre hasta la 2.26.0 (y `progressLog` de 2.32.0); faltan comandos de
  2.27–2.29 (`task request`, `devices`…), y lo de 2.8–2.16 no se revisó a fondo (p. ej. el `updated` por
  sección).
- **No se publican** (están en la ayuda del CLI): el protocolo para agentes de la skill, el detalle del
  sync de `agent.md`, el lock entre procesos, los ids repetidos tras una fusión, la ruta `.cmd`/`.bat` de
  Windows de `run`.
- **Si cambia el CLI:** reflejar comandos y flags nuevos en `src/data/cli.ts` y la prosa afectada.
  `#agent-tasks` enlaza a `/agents` y `/features#agent-tasks` con `%AGENTS_URL%` y `%FEATURES_URL%`
  (los rellena `CliPage.astro`).

## `/ai`

Fuente de verdad: **el código de `electron/ai/` y `electron/main.ts`** (y `.agents/context/ai.md`). Los
umbrales y prompts están publicados **literalmente**: cualquier cambio de esos valores en el código
desactualiza la web. Los prompts viven en `ai.en.ts` como constantes exportadas, copiados byte a byte.

| Sección | Documenta | Sincronizar si cambia |
|---|---|---|
| `#providers` | las fuentes de IA (tu suscripción, clave API, modelo local; ninguna de pago en NoteFlow), transportes, conexiones, adjuntos | `electron/ai/llm/presets.ts` |
| `#embeddings` | modelo, motor, almacenamiento, troceado, debounce, cifradas fuera | `electron/ai/aiWorker.ts`, `electron/ai/aiIndex.ts` |
| `#relations` | normalización, umbrales de relacionadas y del grafo | `aiWorker.ts` (`relatedBySection`, `contentEdges`) |
| `#rag` | búsqueda híbrida, top-k, tamaño de bloque, **system prompt del chat literal** | `electron/main.ts` (`CHAT_SYSTEM_BASE`, `buildChatContext`) |
| `#profile` | cuestionario, Big Five, **prompt del profiler literal** | `src/components/AiPanel/profileQuestions.ts`, `main.ts` (`ai:profile-generate`) |
| `#agent` | tabla de tools, destructivas con confirmación, máximo de pasos | `electron/ai/llm/tools.ts` (`TOOLS`, `DESTRUCTIVE_TOOLS`), `MAX_AGENT_STEPS` |
| `#privacy` | `aiHidden` fuera de índice/RAG/tools; doble interruptor | `aiWorker.ts`, `tools.ts`, `buildChatContext` |

## `/features`

Fuente de verdad: **skill `noteflow-features`** (y el código que cita); las tareas con agentes, en
`.agents/context/agent-tasks/product.md`. Cada sección es un bloque visual:
lede de 1-2 frases + clip y/o mock HTML/CSS + *facts* de una línea (objetivo ≤ ~90 palabras visibles por
bloque; el detalle vive en la app). Si la app cambia, corregir el *fact*, no volver a añadir prosa.
Piezas de composición reutilizables en `FeaturesPage.astro`.

| Sección | Sincronizar si cambia |
|---|---|
| `#organize` | `.agents/skills/noteflow-features/references/interface.md` § "Grupos y carpetas" y § "Item de nota del sidebar"; `.agents/skills/noteflow-features/references/notes.md` § "Secciones dentro de una nota" y § "Previsualización de sección al hover" |
| `#templates` | `.agents/skills/noteflow-features/references/desktop.md` § "Plantillas de nota"; rutas de UI con las etiquetas de la app |
| `#sticky` | `.agents/skills/noteflow-features/references/desktop.md` § "Ventana sticky" + `StickyMock.astro` |
| `#links` | `.agents/skills/noteflow-features/references/editor.md` § "Relacionar secciones" y § "Tablero kanban dentro de la nota" + `src/lib/sectionRelations.ts` + `src/lib/kanban.ts` de la app |
| `#snippets` | `.agents/skills/noteflow-features/references/editor.md` § "Fragmentos (Snippets)" + `src/lib/snippets.ts` de la app |
| `#shortcuts` | `src/components/Settings/ShortcutsPanel.tsx` de la app (datos en `features.{en,es}.ts` como `combos`) |
| `#views` | `.agents/skills/noteflow-features/references/views.md`; `.agents/skills/noteflow-features/references/interface.md` § "Sidebar fijado / flotante" |
| `#temp` | `.agents/skills/noteflow-features/references/notes.md` § "Notas temporales" |
| `#history` | `.agents/skills/noteflow-features/references/sync-account.md` § "Historial de versiones de una sección" + `src/i18n/{en,es}/versionHistory.ts` de la app + `.agents/context/cloud/versions.md` § "Límites, acceso y purga" (retención de 30 días) |
| `#agent-tasks` | `.agents/context/agent-tasks/product.md` + `src/i18n/{en,es}/editor.ts` (`agentTask`) y `settings.ts` (`agents`) de la app; la nota de límites va **a la par** con `/agents#limits` |
| `#encryption` | `.agents/skills/noteflow-features/references/desktop.md` § "Encriptación de notas" / `src/lib/noteUtils.ts` de la app (AES-256-GCM + PBKDF2, sin backdoor, CLI e índice no las leen) |
| `#ai-hidden` | `.agents/skills/noteflow-features/references/notes.md` § "Ocultar a la IA"; va en pareja con `#encryption` (`.nf-feat-pair`) |
| `#personalize` | `src/lib/themes.ts` de la app: **los swatches llevan colores literales** (14 temas) |

**Clips de `/features`:** `public/clips/<id>.<lang>.{webm,webp}` (960×600, en bucle, sin audio, tema
oscuro). Son copias de los clips del tour que graba `scripts/whats-new-capture.cjs`
(`.agents/context/release/capture.md`); solo se copian los que usa alguna página. `themes` es un recorte
del tramo de Apariencia del clip `more` del tour; `section-map` y `floating-sidebar` ya no están en el
tour y se graban aparte con `--only <id> --out <dir>`. Para refrescar uno: copiar el `.webm` de `src/assets/whats-new/` del repo y
convertir su `.png` a `.webp` (`ffmpeg -i x.png -c:v libwebp -quality 82 x.webp`). Si cambia la UI que
enseña un clip, regrabarlo y revisar su `clipLabel`. **Desfase abierto:** `brain`, `quick-capture` y
`section-map` se regrabaron (`section-map`, antes de salir del tour) con otro guion y las copias de la web siguen siendo las anteriores.

Mocks animados (`StickyMock`, el candado de `#encryption`) solo animan una vez o por interacción; nada en
bucle infinito, y con reduced-motion o sin JS quedan en estado estático.

## `/agents`

Página de hueco SEO: responde la búsqueda «notes app for AI agents» / «app de notas para agentes de IA»
(en el `<title>` y el H1). Corta: **no es un volcado de `/features#agent-tasks`**; el detalle se queda allí
y en `/cli#agent-tasks`, a los que enlaza. Fuente de verdad: `.agents/context/agent-tasks/product.md` y las
etiquetas de la app. Reutiliza el clip `agent-tasks` del mosaico (`FeatureClip` con
`dir="mosaic"`): si se regraba, vale para las dos.

| Sección | Sincronizar si cambia |
|---|---|
| `#what` | `.agents/context/agent-tasks/format.md` (marcador, claves de `agent.md` en el orden de `AGENT_META_KEYS`; literales sin traducir) |
| `#send` | `src/i18n/{en,es}/editor.ts` (`agentTask`), `settings.ts` (`agents`), `brain.ts` (`agents.states`) de la app |
| `#agents` | `AGENT_RUN_TERMINAL_CHOICES` / `AGENT_RUN_APP_CHOICES` (`src/lib/agentRun.ts`), `AGENT_MODEL_PRESETS` (`src/lib/agentTasks.ts`), nombres de `settings.agents.runChoices` |
| `#cli` | `noteflow help task` + `install` de `cli.{en,es}.ts` (CLI ≥ 2.18, Node ≥ 18) |
| `#limits` | igual que la nota de límites de `/features#agent-tasks` (cambiar las dos a la vez) |

No cuenta «Run en otro equipo» (pedir a otro PC emparejado que ejecute la tarea), igual que `/features`:
cuando esa función salga en un release, valorar una línea en `#agents` o `#limits`.

## `/claude`

Ayuda del conector para Claude (copy en `src/i18n/docs/claude.{en,es}.ts`). La exige el directorio de conectores
de Claude: propósito, conexión, al menos tres ejemplos y solución de problemas; no quitar ninguna de esas partes
ni mover la ruta. Se conecta desde la ficha (`claude.ai/directory/connectors/noteflow`); la dirección queda como alternativa. Fuera del rail: se enlaza desde los pies y desde
`/ai#providers`.

| Sección | Sincronizar si cambia |
|---|---|
| `#what` | requisitos: plan y modo de cifrado (`/privacy`, sección 4) y el límite de conectores del plan gratuito de Claude |
| `#connect` | la dirección sale de `SUPABASE_URL` (`src/oauth/logic.js`), no se escribe a mano; pasos y botones = `src/i18n/docs/oauth-consent.{en,es}.ts` |
| `#examples`, `#can-do` | las herramientas del conector |
| `#data`, `#disconnect` | `/privacy` (sección 4), `/terms` y `oauth-consent.{en,es}.ts`: si cambia uno, cambian todos |

## `/sticky-notes-linux`

Segunda página de hueco SEO: «sticky notes for Linux» / «notas adhesivas para Linux». Corta; el detalle
de la ventana se queda en `/features#sticky`. Fuera del rail: se enlaza solo desde los pies (`guidePages`
de `DocsShell.astro`) y la columna Docs de la landing. Reutiliza `clips/windows` y `StickyMock`. Las
páginas de hueco van **una cada vez y solo si la anterior funciona**.

| Sección | Sincronizar si cambia |
|---|---|
| `#what` | `.agents/skills/noteflow-features/references/desktop.md` § "Ventana sticky"; ruta por defecto de las notas (igual que la FAQ) |
| `#use` | `src/i18n/{en,es}/{noteMenu,sticky,settings}.ts` de la app |
| `#wayland` | `needsSystemDrag` (`electron/main.ts`), `.agents/context/desktop/windows.md` § "Ventanas sticky (fold/unfold + shape)" |
| `#install` | artefactos (`.agents/context/release.md` § "Artefactos"), README, FAQ de la landing |
| `#limits` | README (PKGBUILD roto: Arch → AppImage), `.agents/skills/noteflow-features/references/desktop.md` § "Ventana sticky" |

## `/pricing`

Fuente de verdad: **`.agents/context/monetization.md`** (§ "Visión de producto" y § "Precios"). Mensaje central: todo lo
esencial es gratis y lo seguirá siendo, la IA incluida; el único plan de pago, NoteFlow Cloud, compra
comodidad, no capacidad. La página publica las cifras de precio (con IVA incluido: lo dicen la nota bajo
las tarjetas, `#cloud` y la sección 3 de `/terms`) y van también al JSON-LD (`offers`, una por tarjeta:
Gratis a 0 y Cloud); el checkout de Lemon Squeezy muestra el precio final.

| Sección | Sincronizar si cambia |
|---|---|
| `#free` | `.agents/context/monetization.md` § "Visión de producto" |
| `#plans` | `.agents/context/monetization.md` § "Precios" y `src/lib/subscriptionPlans.ts` de la app |
| `#ai` | no hay plan de IA: dice que el chat va con el proveedor del usuario (suscripción de ChatGPT, Claude o Copilot, clave API u Ollama), directo del dispositivo. Igual que `/ai#providers` y la etiqueta «Your subscription» de `src/i18n/{en,es}/aiPanel.ts` de la app |
| `#cloud` | `.agents/context/cloud/versions.md` § "Límites, acceso y purga" (historial de 30 días) y `.agents/context/cloud/overview.md` § "Modos de cifrado" (cifrado dual) |
| `#compare` | Gratis frente a Cloud: `#cloud` y `.agents/context/monetization.md` § "Visión de producto" |

La ruta de alta en la app que cita la página está desfasada: ver `.agents/context/web.md` § "Páginas
legales" (ruta de borrado de cuenta).

## `/notes`

Notas de NoteFlow publicadas como posts (arquitectura en `.agents/context/web.md` § "Notas publicadas").
Cada post es una carpeta `src/content/notes/<slug>/` que se commitea; `pages.yml` la publica con el push.
Cada versión de idioma es una carpeta distinta, con su slug.

- **Publicar:** `npm run publish-note -- "<título>" --group "<grupo>" --slug <slug> --lang es
  --description "…"` (desde `docs/`). Resuelve la nota con `noteflow path` (solo lectura: el CLI escribe
  en la cuenta real de Cloud; sin shell, y en Windows ejecutando con Node el `noteflow.js` del CLI) o con
  `--dir <carpeta>`; rechaza las cifradas; copia `note.md` y las secciones listadas (nunca `agent.md` ni
  el historial), quita los marcadores 🤖 y las claves que solo valen en las notas del autor (`group`,
  `folder`, `favorited`…); enseña las secciones, avisa de enlaces a secciones no publicadas y pide
  confirmación (`--yes` la salta). `--hide "<sección>"` deja una fuera (ni se copia) y queda en
  `hiddenSections`; `--show "<sección>"` la devuelve. De la carpeta solo copia, además, los ficheros de
  imagen que enlazan las secciones.
- **Republicar:** el mismo comando, sin más opciones: reemplaza la copia y conserva de `publish.json` la
  fecha y lo que no cambien las opciones. Cambiar el slug exige despublicar antes.
- **Despublicar:** borrar la carpeta del post (y la de su traducción, o quitarle `translationOf`).
- **Traducir un post:** la traducción no es una nota de NoteFlow: es una carpeta de post que se escribe
  y se mantiene a mano en el repo. Copia de la carpeta del original con el texto traducido y, propio de
  ella: slug en su idioma, `lang`, `group` y `cta` traducidos, `description`, un `id` nuevo en `note.md`,
  título y nombres de sección traducidos, y `"translationOf": "<slug del original>"` en `publish.json`.
  Se conservan los ids de sección, sus nombres de fichero y su orden: por ellos se emparejan el cambio
  de idioma y los enlaces entre posts. Qué página sale de cada carpeta: `.agents/context/web.md`
  § "Dos idiomas, una dirección por idioma".
- **Republicar un post traducido:** `publish-note` avisa de que tiene traducción y de si sus secciones
  ya no coinciden; la traducción se actualiza a mano en el mismo commit. `translationOf` se conserva al
  republicar y `--translation-of <slug>` lo fija (vacío, lo quita). `npm run build` repite los avisos
  (`[notes] …`).
- **Tarjeta final:** `--cta-title`, `--cta-text` y `--cta-prompt` (en el idioma del post; un valor vacío
  quita el campo) sustituyen el texto por defecto de `src/i18n/docs/notes.{en,es}.ts` y añaden el paso 3
  de «Con NoteFlow» con el prompt copiable. `--cta-web-prompt` cambia el prompt de «Sin instalar nada»;
  `{url}` se sustituye por la URL absoluta de `/notes/<slug>.md` (el script avisa si falta). Para una
  tarjeta sin párrafo, `"text": ""` a mano en `publish.json` (el flag vacío vuelve al texto por defecto).
  El texto no debe decir que hace falta la app: la pestaña «Sin instalar nada» comparte la tarjeta.
  «Contexto para agentes — Plan» lleva los dos propios.
- **Markdown para agentes:** `/notes/<slug>.md` se genera solo con cada build, uno por carpeta (la
  traducción tiene el suyo); su cabecera sale de `markdown` en `notes.{en,es}.ts` (idioma del post).
- **Barra lateral:** grupos por `group` de `publish.json`, ordenados por su post más reciente; dentro, por
  `date` (primera publicación). El color de grupo y de sección sale de su nombre, como en la app sin color
  propio.

| Pieza | Sincronizar si cambia |
|---|---|
| Ruta de importación de la tarjeta (`stepNote`) | `src/i18n/{en,es}/settings.ts` (`nav.data`, `data.importNotes`) y `exportImport.ts` (`sources.noteflow.label`) de la app |
| Línea del CLI de la tarjeta (`cli`) | qué instalador trae el CLI y su Node mínimo (igual que la FAQ de la landing) |
| Formato del `.noteflow` | `notes:export` / `notes:parse-import-file` de `electron/main.ts` |
| Requisito de «Sin instalar nada» (`webNeeds`) y nota para agentes del `.md` | qué agentes leen páginas web; lo que cuenta la propia nota de las tareas y del CLI |
| Aspecto del editor | `.agents/context/web.md` § "Notas publicadas" (CSS copiado a mano) |
| Textos del riel de progreso y del sidebar (`checklist.progress*`, `sidebar.moreSections`, `lessSections`, `sectionsSummary`, `groupPeek*`) | `editor.task.progress*` y `sidebar.moreSections`/`showAllSections`/`showLessSections`/`sectionsSummary`/`peekLabel`/`peekSearchPlaceholder`/`peekNoMatches` de `src/i18n/{en,es}/` de la app |
| Ítem de nota del sidebar (CSS `.nsm-*` y `.nfn-row-*` de `NoteShell.astro`, `src/notes/sidebarRows.ts`) | `NoteRow` de `Sidebar.tsx`, `NoteSectionMap.tsx` y § Sidebar note row de `src/index.css` |
| Grupos y su cursor, peek de grupo, cambio de nota, ocultar (CSS `.nfn-g*`, `.nfn-cur`, `.nfn-gpeek`; `src/notes/groupGuides.ts`, `groupPeek.ts`, `noteSwitch.ts`, `shell.ts`) | bloque `.sbg-*` de `src/index.css`, `GroupGuides.tsx`, `GroupPeek.tsx`, `NoteSectionFlip.tsx`, el botón junto al buscador de `Sidebar.tsx`, `DOCK_TRANSITION_MS` de `SidebarShell.tsx` y el atajo `Ctrl+'` de `App.tsx` |

## Textos legales y licencia

`/privacy`, `/terms`, `/legal-notice` y `/delete-account`: el EN es la fuente y el ES una traducción
fiel. **Los cambios de redacción legal son deliberados: no "mejorar" el texto de pasada.** Los hechos que
citan deben seguir siendo ciertos; **si cambia un proveedor, la cuota, el flujo de pagos o la
arquitectura E2EE, revisar ambos textos y actualizar la fecha "Last updated"**:

- proveedores (Supabase, Lemon Squeezy como MoR);
- la IA de las apps no pasa por servidores de NoteFlow: va del dispositivo al proveedor que conecta el usuario
  (sección 4 de `/privacy` y sección 6 de `/terms`, que también lleva el aviso sobre lo que genera la IA);
- permisos y funciones de la app de Android (`noteflow-mobile/app.json`);
- qué borra el borrado de cuenta y los plazos (inmediato en las apps, 30 días por email, logs ≤ 90 días;
  `supabase/functions/delete-account`);
- E2EE de Cloud sin reset de passphrase; edad mínima 14; licencia; email de contacto.

**Licencia:** el `LICENSE` del repo es **GPL-3.0-or-later**. README, `package.json`, `/legal-notice` y
`/terms` la citan; si vuelve a cambiar, revisar esos textos y su fecha.
