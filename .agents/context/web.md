# Web de NoteFlow (sitio Astro en `docs/`)

- [Mapa del sitio (18-20 páginas, EN + espejo ES bajo /es/ con el MISMO slug)](#mapa-del-sitio-18-20-páginas-en--espejo-es-bajo-es-con-el-mismo-slug)
- [Arquitectura (lo VIVO)](#arquitectura-lo-vivo)
- [Reglas y gotchas](#reglas-y-gotchas)
- [Checklist al cerrar una feature de la app](#checklist-al-cerrar-una-feature-de-la-app)
- [Añadir una página de docs nueva (patrón)](#añadir-una-página-de-docs-nueva-patrón)

Sitio de marketing + documentación pública. **Proyecto Astro independiente** dentro del repo
(`docs/package.json` propio). URL: https://yagoid.github.io/noteflow/ · deploy automático con el
workflow `pages.yml` en cada push a `main` que toque `docs/**` o el propio `pages.yml` (publica
`docs/dist`, la carpeta no se sirve en crudo).

**Objetivo de este fichero:** que un agente sepa **qué contenido hay publicado en la web y de qué
fuente de verdad bebe cada sección**, para actualizarla cuando cambie la app (o corregir
información errónea/desactualizada) sin tener que re-explorar el sitio.

```bash
cd docs
npm run dev      # http://localhost:4321/noteflow/
npm run build    # → docs/dist/ (18 páginas; 20 cuando /legal-notice tiene los datos del titular)
npm run check    # astro check (0 errores es lo esperado)
npm run brain    # regenera la lógica del cerebro 3D desde la app (ver "Fondo cerebro tech")
npm run brain:check  # falla si esa lógica está desfasada respecto a la app
```

## Mapa del sitio (18-20 páginas, EN + espejo ES bajo /es/ con el MISMO slug)

| Ruta | Qué es | Componente | Prosa i18n |
|---|---|---|---|
| `/` | Landing one-pager (hero, `#what` = qué es + mosaico de clips, brain, `#agents` = tareas con agentes, `#faq` = preguntas frecuentes, download) | `src/components/Home.astro` (+ `AgentsSection.astro`, `FaqSection.astro`) | `src/i18n/en.ts` + `es.ts` |
| `/cli` | Doc completa del CLI | `src/components/docs/CliPage.astro` | `src/i18n/docs/cli.{en,es}.ts` + datos en `src/data/cli.ts` |
| `/ai` | Internals de la IA (proveedores, embeddings, RAG, perfil, agente) | `src/components/docs/AiPage.astro` | `src/i18n/docs/ai.{en,es}.ts` |
| `/features` | Detalles de producto (jerarquía, stickies, atajos, vistas, cifrado…) | `src/components/docs/FeaturesPage.astro` | `src/i18n/docs/features.{en,es}.ts` |
| `/agents` | «Notes app for AI agents / App de notas para agentes de IA»: página corta de SEO que responde una sola pregunta (qué es, cómo se encarga una tarea, qué agentes, el CLI, lo que no hace) y remite a `/features#agent-tasks` y `/cli#agent-tasks` para el detalle | `src/components/docs/AgentsPage.astro` | `src/i18n/docs/agents.{en,es}.ts` |
| `/pricing` | Precios: todo lo esencial gratis + planes gestionados opcionales (NoteFlow AI / NoteFlow Cloud) | `src/components/docs/PricingPage.astro` | `src/i18n/docs/pricing.{en,es}.ts` |
| `/privacy` | Política de privacidad (texto legal canónico, EN fuente) — cubre **escritorio y app de Android** desde 2026-11-12 | `src/components/docs/PrivacyPage.astro` → `LegalPage.astro` | `src/i18n/docs/privacy.{en,es}.ts` |
| `/delete-account` | Cómo eliminar la cuenta (app de Android, app de escritorio o email), qué se borra y qué se conserva — **página exigida por Google Play** (URL registrada en la Play Console) | `src/components/docs/DeleteAccountPage.astro` → `LegalPage.astro` | `src/i18n/docs/delete-account.{en,es}.ts` |
| `/terms` | Términos del servicio (cuenta + planes de pago; la app se rige por su licencia GPL-3.0-or-later) | `src/components/docs/TermsPage.astro` → `LegalPage.astro` | `src/i18n/docs/terms.{en,es}.ts` |
| `/legal-notice` (ES: `/es/legal-notice`) | Aviso legal LSSI-CE art. 10 (titular persona física autónoma, objeto, PI, responsabilidad, ley aplicable) — **gateada**, ver abajo | `src/components/docs/LegalNoticePage.astro` → `LegalPage.astro` | `src/i18n/docs/legal-notice.{en,es}.ts` + datos del titular en `legal-notice.owner.ts` |

Las páginas legales van **fuera del rail**: solo se enlazan desde los footers
(`/delete-account` ni eso: la enlazan `/privacy#deletion` y la Play Console)
(landing y footer slim de DocsShell) y /privacy y /terms también desde la línea de aceptación del
sign-in de la app (`src/components/Settings/AccountPanel.tsx` → URLs absolutas
`…/noteflow[/es]/{terms,privacy}`); /privacy además desde la nota de privacidad del formulario de
feedback de Ajustes → About (`FeedbackSection.tsx` → `…/privacy#feedback`: no renombrar el id
`feedback` de esa sección).
Comparten renderer (`LegalPage.astro`: callout de resumen + secciones numeradas con bloques
`p`/`ul`/`ol`/`table`; las celdas de tabla son texto escapado, el resto `set:html`), forma común
`LegalContent` en `src/i18n/docs/legal.ts` (aquí el ES se tipa contra la interfaz, no contra
`typeof xEn`) y accent **cyan**. Placeholders que `LegalPage.astro` rellena con URLs base-aware
del locale: `%PRIVACY_URL%`, `%TERMS_URL%`, `%LEGAL_NOTICE_URL%` y `%DELETE_ACCOUNT_URL%`.
`public/mobile-privacy-policy.html` (la antigua política aparte de la app móvil, URL que tenía la ficha
de Play) es desde 2026-11-12 solo un **meta-refresh** a `/privacy/#android` (patrón de `cli.html`): la
política única cubre la app de Android (sección 3, `#android`: almacenamiento local, cámara/fotos, recordatorios
con notificaciones locales, widgets, backup de Android, tabla de permisos; sección 9, `#feedback`, incluye las
**denuncias de respuestas de IA** del móvil; sección 14, `#deletion`). **Ids enlazados desde fuera, no
renombrar:** `feedback` (escritorio), `deletion` (desde `/delete-account`), `android` (redirect legacy).
La ruta dentro de la app que citan `/privacy#deletion` y `/delete-account` (**Settings → Subscription →
Delete account** / **Ajustes → Suscripción → Eliminar cuenta**) debe
coincidir con las etiquetas de `noteflow-mobile/src/i18n/{en,es}/settings.ts` y de este repo
(`src/i18n/{en,es}/settings.ts`: `settings.nav.account` + `settings.account.deleteAccount`). ⚠️ **Desfase
pendiente (2026-11-15):** en el escritorio la sección pasó a llamarse **Account / Cuenta** (rediseño de
planes). La parte de **escritorio** de la web se actualiza **con el próximo release de escritorio**, sin
depender del móvil: la sección desktop de `/delete-account` (`docs/src/i18n/docs/delete-account.{en,es}.ts`)
y `/pricing` (`pricing.{en,es}.ts`, que dicen "Settings → Subscription" y "→ Subscribe"; en la app ahora
se paga desde el detalle de cada plan, "Continue to payment"). Lo que la web atribuye al móvil (y
`privacy`, si nombra la ruta de ambos) sigue a la etiqueta del móvil, que aún dice "Subscription /
Suscripción". Y lo que dicen que se
borra/conserva, con
`supabase/functions/delete-account` (ver `monetization.md`).

**`/legal-notice` está gateada por los datos del titular.** Nombre, NIF y domicilio viven UNA sola
vez en `src/i18n/docs/legal-notice.owner.ts` (`OWNER`, compartido por EN y ES). Mientras alguno
esté vacío (tras `trim`) o contenga `[[` o `]]` en cualquier posición (placeholder o resto de uno),
`legalNoticeReady` es `false`: las rutas
`src/pages/{,es/}legal-notice/[...path].astro` (rest route para poder devolver `[]` en
`getStaticPaths` vía `legalNoticePaths()`) **no generan la página**, los footers (Home + DocsShell)
**ocultan el enlace** y el build emite un `console.warn`. No se lanza un Error a propósito: `pages.yml`
despliega en cada push a `main` que toque `docs/**` y un build roto bloquearía toda la web.
La misma condición decide el párrafo del **responsable del tratamiento** en la sección 1 de `/privacy`
(`privacy.{en,es}.ts`): con datos, nombra al titular (`ownerNameHtml`, escapado para `set:html`) y
enlaza al aviso legal vía `%LEGAL_NOTICE_URL%`; con placeholders, dice solo "el desarrollador
independiente que opera NoteFlow" + email, sin enlace (nunca hay enlaces rotos).

Extras servidos: `public/cli.html` (meta-refresh legacy → `/cli`, ver gotchas),
`public/mobile-privacy-policy.html`, `public/screenshots/`, `public/video/` (demo general, primer clip del mosaico de la landing),
`public/mosaic/` (clips del mosaico de la landing, ver "Landing" abajo), `public/clips/` (clips cortos de
`/features`, ver abajo), `public/brain/*.js`.

## Arquitectura (lo VIVO)

- **`src/layouts/Base.astro`** — head único: SEO (props `title/description/image/jsonLd/noindex` y
  **`path`** para los hreflang; `jsonLd` acepta un objeto o un array y se pinta en un único
  `<script type="application/ld+json">` — la home pasa `[SoftwareApplication, FAQPage]`), fuentes (Inter cuerpo + JetBrains Mono técnico), anti-flash de tema
  (`localStorage['noteflow:web-theme']` + `data-theme` en `<html>`), carga de los web components del
  cerebro, GA **gateado por consentimiento** + banner de cookies (ver gotcha 8).
  **Transición del cambio de tema:** los toggles reales son los `[data-theme-toggle]` de `Home.astro`
  y `DocsShell.astro` (cambian `data-theme` en el clic, síncrono). Un listener de clic en **fase de
  captura** en `window` (script inline del head de `Base.astro`) se adelanta, para el evento y lo
  repite (`btn.click()`) dentro de `document.startViewTransition`: fundido de toda la página de
  450 ms (clase `nf-theme-vt` solo mientras dura), canvases incluidos — la reconstrucción del cerebro
  (`_rebuildAll` en un rAF) ocurre antes de capturar el estado nuevo, con la foto vieja en pantalla,
  así que no parpadea. Sin la API: clase `nf-theme-fade` ~420 ms con transición CSS de colores. Solo
  al hacer clic (nunca en la carga) y nada con `prefers-reduced-motion` (cambio instantáneo). Los
  toggles no necesitan saber nada de esto: un toggle nuevo solo tiene que llevar `data-theme-toggle`.
- **`src/layouts/DocsShell.astro`** — shell de las 5 páginas de docs y las legales: `<nf-netbg>`
  de fondo, rail izquierdo (ver "Rail" abajo; variante docs: inicio arriba; CLI cyan / AI purple /
  Features orange / Agents accent-2 (verde) / Pricing pink, todas las etiquetas visibles y la página actual con
  `aria-current="page"`; en `/privacy`/`/terms`/`/legal-notice` ninguna está activa — páginas
  "off-rail"; switch de idioma → espejo de la MISMA página + toggle de tema), header de página, grid contenido +
  TOC lateral con scroll-spy (en <1100px pasa a chips horizontales), footer slim (incluye Privacy,
  Terms, Legal notice si `legalNoticeReady`, y Cookies), copy-to-clipboard.
  Props: `lang, page, title, description, kicker, h1, tagline, toc, accent`.
- **Rail** (`src/components/Rail.astro`, CSS en `brain-site.css` § Rail; lo usan `Home.astro` y
  `DocsShell.astro` con el mismo markup). Diseño **«C · Trazos»**, elegido por el usuario el
  2026-11-27 (prototipo: https://claude.ai/artifact/DyAWUnj6keXGGHmtAWpSDm); sustituye al rail de
  somas/círculos sobre un axón. Sin cromo de barra (ni borde, ni fondo, ni blur): una regla vertical
  de rayitas centrada en vertical, a 22 px del borde. Cada sección/página es una rayita
  (`.nf-tick`, 14×1.5 px, `--ink-faint`) y entre cada dos hay 3 menores (`.nf-tick-minor`, 6×1 px,
  `--line-2`). La actual (`.is-current` en la landing, `[aria-current]` en docs) mide 32×2 px en el
  `--brain-*` saturado de su sección (`--cb`; inicio = `--ink-strong`) con glow, y su etiqueta queda
  visible; hover de una fila = 22 px en el tono suave (`--c`). Etiquetas en JetBrains Mono 11.5 px
  sin mayúsculas forzadas: ocultas salvo la actual, salen todas con `:hover`/`:focus-within` sobre
  la regla; en docs (`data-labels`) siempre. La de inicio dice solo «inicio»/«home» (el
  `aria-label` del enlace sí dice «NoteFlow · inicio»). Abajo, alineados con la regla, idioma y tema
  como texto mono plano (`.nf-rail-btn`; el de tema lleva `data-theme-toggle` + `.nf-theme-icon`).
  - **Anchos:** escritorio = columna de 80 px y `[data-root] { padding-left: 80px }` (se probó
    bajarlo a ~56 px y se descartó: las etiquetas llegan a x≈132-140 px y pisarían el copy, que con
    80 px empieza en 124-144 px); ≤879 px = columna de **30 px** (regla a 10 px; rayita 10 px, actual
    18 px, menores 5 px), sin etiquetas, `padding-left: 30px`, y los dos controles apilados con área
    táctil de 36×36 px (la de las rayitas se amplía con un `::before`).
  - **Puntero:** el `<nav>` es `pointer-events: none`. Reciben puntero las rayitas, los controles,
    una franja de hover a lo largo de la regla (`.nf-ticks::before`, 62 px fijos: mantiene
    `.nf-ticks:hover` entre filas) y el puente de cada fila (`.nf-tick::before`, del borde hasta
    donde empieza su etiqueta, ≤ 66 px). **Invariante: nada del rail con `pointer-events: auto`
    pasa de x = 80 px salvo las etiquetas visibles** (van en `position: absolute` a la derecha de
    la rayita y solo toman puntero cuando se ven); así el contenido junto al rail sigue siendo
    clicable. No ensanchar la franja con el hover: se tragaba los clics del contenido.
  - El `<nav>` lleva `aria-label` (`rail.label` en los dicts de landing y de docs).
  - Transiciones anuladas con `prefers-reduced-motion`. En 880-1099 px la activa de docs se queda en
    22 px para no tocar el copy.
- **Estilos**: `src/styles/brain-site.css` = tokens del design system "The Brain" (`--bg --card
  --ink* --line* --detail --accent --purple --orange --cyan --pink --red --brain-*`; dark en
  `:root`, light en `[data-theme="light"]`) + `src/styles/docs.css` = layout/tablas/terminal/TOC de
  las páginas de docs. Los estilos propios de cada página van inline + `<style is:global>` en su
  componente (patrón Home.astro).
- **Fondo "cerebro tech"**: web components vanilla en `public/brain/` — `<nf-netbg>` (malla 2D
  canvas de fondo, reacciona a `data-theme`) y `<noteflow-brain>` (el **cerebro 3D de la app**, el
  aprobado "Corriente afinada · Bandas", solo en la home: hero, panel de `#brain` y pie `#get`).
  `nf-load.js` carga three **r128** (build global por unpkg) + los `examples/js` de postprocesado y,
  en orden, `nf-mesh.js` → `nf-graph.js` → `nf-brain.js`. Lo que se VE lo pintan solo esos `.js`
  servidos; nada de `src/brain/` se importa desde una página.
  - **Generado — no editar a mano:** `nf-mesh.js` (`window.NF.mesh`: la malla fija) y `nf-graph.js`
    (`NF.graph`: grafo de ejemplo, `assignVertices`, `buildBrainData`, buffers de segmentos, paleta;
    `NF.look`: `BRAIN_LOOK`/`BRAIN_BUDGET`/tamaños de nodo y el GLSL). Los produce **`npm run brain`**
    (`docs/scripts/build-brain.mjs`) en dos pasos: (1) copia los módulos puros de la app
    `src/components/Brain/{brainMesh,assignVertices,brainData,brainBuffers,brainLook,brainShaders}.ts`
    a `docs/src/brain/{mesh,assign,data,buffers,look,shaders}.ts` reescribiendo solo sus imports
    relativos (cabecera "GENERATED"); (2) empaqueta `docs/src/brain/nf-{mesh,graph}.entry.ts` con
    esbuild (IIFE, ES2020, sin minificar: nada se rebaja, la malla es coma flotante cuya huella fijan
    los tests de la app). La transformación de las copias vive en `docs/scripts/brain-sync.mjs`
    (`toWebCopy`: acepta comillas simples o dobles y rechaza imports de paquetes, `import()` y
    `require()`). **Tres guardas contra divergir:** `npm run brain:check` (falla si copias o bundles no
    están al día); el workflow `pages.yml` lo ejecuta antes del build (no publica un cerebro
    desfasado); y el test de la app `tests/components/brainWebSync.test.ts` compara las copias con
    `src/components/Brain/` usando ese mismo `toWebCopy`, así que **`npm test` falla al cambiar un
    módulo del cerebro de la app** con el aviso "run `npm --prefix docs run brain`" (el test no cubre
    los bundles: eso lo hace `brain:check`). esbuild va fijado como devDependency exacta (`0.27.7`)
    para que la salida no dependa de la versión que arrastren astro/vite; al subirlo, regenerar. Paridad verificada: la malla de
    `nf-mesh.js` da la misma huella SHA-1 que `tests/helpers/brainMeshRef.ts` y la asignación /
    `buildBrainData` de `nf-graph.js` coinciden con las de la app sobre el mismo modelo.
  - **Propio de la web, a mano** (en `docs/src/brain/`, tipado por `astro check`): `graph.ts` (tipos
    del modelo, espejo de los de `useBrainGraph.ts`: incluye `centered`, `groupId`, `relationEdges`),
    `sampleGraph.ts` (`buildSampleGraph()`: grupos con sus notas primero y luego carpetas, como el
    sidebar; el grupo "IA Generated" lleva `centered` y va al núcleo. 89 nodos: 8 grupos —IA
    Generated (`--text`), Engineering (`--accent`), Research (`--purple`), Product (`--accent-2`),
    Writing (`--orange`), Design (`--pink`), Learning (`--cyan`), Personal (`--red`): un color de
    grupo por cada token `--brain-*`—, 7 carpetas, 46 notas (6 sueltas, 3 favoritas → cerebelo) y
    28 secciones; 62 relaciones de contenido (9 salen del perfil del núcleo) y 5 de usuario. Se
    amplió desde 35 nodos para que haya más zonas de color en la corteza. **Sus
    ids de nota los cita el mock de chat de `Home.astro`** —`cites`, `NAV_BRAIN`—: no renombrarlos),
    `palette.ts` (fondo `--brain-bg`, tinta `--brain-text` y `--accent`/`--purple`/… remapeados a sus
    `--brain-*` saturados; la escena les aplica después el tratamiento de la app, `BRAIN_LOOK.color`:
    desaturación, oscurecido en claro…) y las dos entradas `nf-*.entry.ts`.
  - **A mano:** `nf-brain.js` = port de `BrainScene.tsx` de la app contra r128 (mismos shaders, capas
    y orden, piel de profundidad + pases visible/oculto, bloom solo en oscuro sumado en el GRADE, luz
    interior, suelo, constelación, motas, entrada desde el núcleo, impulsos, ondas/latido, foco,
    barridos de hover/"pensando", cascada de citadas, etiquetas por zoom sin solaparse). Diferencias
    obligadas por r128: el blend propio del bloom se apaga con `materialCopy.visible = false` (en
    0.169 es `blendMaterial`); sin `outputColorSpace` ni destino half-float (r128 ya es lineal y su
    composer es de 8 bits, que es lo que emula la app); sin `forceSinglePass` (no existe); el
    auto-giro de OrbitControls se escala por `dt` (r128 gira un ángulo fijo por `update()`); en
    WebGL1 el `textureLod` del GRADE pasa a `texture2D`. **Si cambia `BrainScene.tsx` hay que portarlo
    aquí a mano; si cambian los módulos puros, `npm run brain`.** En ambos casos, subir los `?v=`
    de `nf-load.js` (gotcha 7).
  - **Contrato de `<noteflow-brain>`:** atributos `data-controls` (arrastre, zoom, hover y clic),
    `data-labels`, `data-transparent` (lienzo con alfa: sin fondo, sin suelo, sin viñeta ni grano;
    el GRADE no toca el alfa y en oscuro bloom/luz interior se suman sobre la página),
    `data-content-edges`, `data-cam` (distancia al objetivo a lo largo de la dirección de tres
    cuartos de `BRAIN_LOOK.camera`; por defecto la de la app, ≈ 3,4), `data-target-y` (desplaza el
    objetivo —y la cámara— en vertical respecto al de la app), `data-shift-x` (desplaza la imagen,
    fracción del ancho, con view offset; se atenúa en cajas más estrechas que el `fitAspect` de la
    app, p. ej. un móvil en vertical), `data-rotate-speed`. Métodos: `setHighlight(Set<noteId>)`
    (citadas; se compara por identidad), `setThinking(bool)`, `setContentEdges(bool)`,
    `setScroll(0..1)` (el hero acerca la cámara hasta un 45 % de su distancia), `resetView()`,
    `_rebuildAll()` (cambio de `data-theme`: conserva renderer y vista, no repite la entrada). Evento
    `nodeactivate` (`{ id, info: { kind, label, refId, noteId, sectionId, groupId }, clientX, clientY }`);
    el clic además fija/quita el foco del nodo (útil en táctil). `_info()` = estado para verificar
    (modo `motion`/`reduced`/`still`, fotogramas dibujados, cámara…), sin coste si no se llama.
  - **Encuadres actuales (`Home.astro`):** hero `data-cam="2.0" data-shift-x="0.1" data-target-y="0"`
    (grande, a la derecha tras el titular; opacidad .82, .72 en oscuro por `brain-site.css`); panel
    `#brain` `data-cam="3.4"` (entero, como en la app, a opacidad completa); pie `#get`
    `data-transparent data-cam="4.0" data-target-y="-0.4"` (ambiental, opacidad .6; centrado tras el
    titular y los botones, no a todo el ancho).
  - **Una vez por página y compartido** por las tres instancias: malla, grafo colocado
    (`buildBrainData`), fibras de los impulsos y la detección de WebGL por software. Cada instancia
    tiene un solo renderer en toda su vida (el cambio de tema reconstruye la escena, no el contexto).
- **i18n**: `src/i18n/{en,es}.ts` (landing) y
  `src/i18n/docs/{common,cli,ai,features,agents,pricing,privacy,terms,legal-notice}.{en,es}.ts` (docs). Patrón: el
  `.en.ts` define la forma (`type X = typeof xEn`) y el `.es.ts` la satisface → TypeScript fuerza
  el sync de claves (las legales usan la interfaz compartida `LegalContent` de `legal.ts` en su
  lugar, porque las páginas legales comparten renderer). Getters en
  `index.ts`/`common.ts`/`cli.ts`/`ai.ts`/`features.ts`/`agents.ts`/`pricing.ts`/`privacy.ts`/`terms.ts`/`legal-notice.ts`.
- **Componentes de docs**: `src/components/docs/` — `Term.astro` (marco terminal con typing),
  `StickyMock.astro` (sticky note en HTML/CSS con plegado a píldora), `FeatureClip.astro` (clip de la app
  en bucle, ver "Clips de /features") y las `XPage.astro`.
  Wrappers finos en `src/pages/{x,es/x}.astro`.
- **LEGACY MUERTO (no usar, no imitar)**: `src/components/{Nav,ChatMock,BrainGlyph,Pillar,
  Terminal,ScreenshotFrame}.astro`, `ThemeToggle.tsx`, `src/styles/{tokens,global}.css`,
  y los HTML de la raíz `docs/` (`index.html`, `style.css`, `main.js` — no se sirven). También
  `docs/sitemap.xml` y `docs/robots.txt` de la raíz (lista manual de 2026-04 con `cli.html`): no se
  publican (solo se despliega `docs/dist`). Los que valen son el sitemap que genera `@astrojs/sitemap`
  (`dist/sitemap-index.xml` → `sitemap-0.xml`, con todas las páginas y sus hreflang EN/ES, sin lista a
  mano) y `public/robots.txt`, que apunta a `sitemap-index.xml`.

## Reglas y gotchas

1. **Base path `/noteflow`**: TODO enlace/asset interno pasa por `href()`/`asset()`
   (`src/lib/url.ts`) o `getRelativeLocaleUrl` de `astro:i18n`. Nunca `href="/..."` a pelo.
2. **hreflang**: las páginas no-home deben pasar `path` a `Base` (vía DocsShell ya se hace) para que
   `/cli` ↔ `/es/cli` se declaren alternates mutuos.
3. **`redirects` de Astro NO aplica el `base` al destino** (y genera un *directorio* `x.html/`).
   El redirect legacy `/cli.html → /cli` es un meta-refresh manual en `docs/public/cli.html` con la
   URL hardcodeada — actualizarlo si se pasa a dominio propio.
4. **Dark/light**: todo color nuevo debe salir de las variables de `brain-site.css` (probar ambos
   temas). Animaciones siempre con `prefers-reduced-motion` respetado.
5. **UI de la web bilingüe completa**: cada string visible vive en el dict EN y el ES. Excepción
   deliberada: los **prompts literales** de `/ai` van verbatim en inglés en ambos idiomas (viven una
   sola vez en `ai.en.ts`; `ai.es.ts` los importa) — son los prompts reales del código y no se traducen.
   **El ES se escribe como habla (y busca) la gente** (SEO): nada de anglicismos que tengan palabra
   española de uso común — «notas adhesivas» (no *sticky notes*), «modo oscuro», «desde la terminal» /
   «sin interfaz gráfica» (no *headless*), «barra lateral», «al pasar el ratón», «en directo», «claves»,
   «etiquetas», «herramientas» (las *tools* del agente), «sincronización», «iniciar sesión», «por
   defecto», «opciones» (los *flags* del CLI en prosa). Al nombrar una acción o un panel de la app, su
   etiqueta real de `src/i18n/es/` (p. ej. «Abrir como nota flotante», «Ocultar de la IA», la pestaña
   «Perfil»). Se mantienen los términos de desarrollador (Markdown, CLI, RAG, embeddings, prompt,
   script, API, endpoint, pipeline, kanban, frontmatter, commit/push/pull, repo, token, checklist) y
   todo lo literal (código, comandos, `<kbd>`, mensajes del CLI, nombres de producto, anclas).
6. El sitio se publica solo al pushear a `main`; no publicar a medias (el rail/footer de docs enlaza
   entre sí las cinco páginas de docs y las legales).
7. **Cerebros three.js: coste, pausa y móvil** (requisito: no consumir más que el cerebro anterior;
   medido con Playwright sin vsync en una GPU real, el hero da los mismos fotogramas por segundo o
   algo más que el anterior). `nf-brain.js` solo dibuja con el host en pantalla (IntersectionObserver)
   y la pestaña visible (`visibilitychange`); el reloj de animación avanza solo con el bucle (al
   volver no salta) y la **entrada desde el núcleo arranca la primera vez que cada instancia entra en
   pantalla**, no al montarse. Cero asignaciones por fotograma (como la app).
   - **`(pointer: coarse)`** → tier *lowPower*: pixelRatio ≤ 1,5 y **sin** UnrealBloom (`bloom` puede
     ser `null`; el composer y el GRADE se mantienen).
   - **`prefers-reduced-motion`** → como en la app (sin auto-giro, impulsos, ondas, latido, chispas
     ni entrada; citadas con señal estática) y **render bajo demanda: 0 rAF en reposo**; el
     interactivo redibuja al arrastrar/zoom/hover y mientras el chat "piensa".
   - **Sin GPU** (WebGL por software: renderer SwiftShader/llvmpipe/softpipe/"Basic Render", o un
     contexto con `failIfMajorPerformanceCaveat` que falla donde uno normal funciona; detectado una
     vez por página; ahí la escena cuesta cientos de ms por fotograma) → modo `still`: lo de
     reducido + foco y barrido de hover instantáneos, sin barridos de "pensando" y sin amortiguación
     del arrastre; los ambientales dibujan **un único fotograma** e ignoran `setHighlight`,
     `setThinking` y `setScroll`.
   - Lo que la página cambie con la instancia parada (fuera de pantalla, pestaña oculta) —citadas,
     "pensando", capa de contenido— se recoge en el primer fotograma al volver (al reanudar siempre se
     pide un fotograma, que decide si dibuja); un "pensando" a medias sigue donde se quedó. Tras
     desconectar el elemento, `resetView()` y los setters no tocan nada (flag `disposed`) y el hook
     de depuración `_info` queda a `null`.
   - Sin WebGL en absoluto, el elemento se queda vacío (se ve la página). Los contenedores ambient
     (sin `data-controls`) llevan `pointer-events:none`, así que el scroll táctil pasa a través. El
     interactivo lleva `touch-action:pan-y`, pero **eso no salva el scroll táctil sobre el panel**: las
     OrbitControls de r128 registran `touchstart` con `passive: false` y hacen `preventDefault()`, así
     que un gesto que empieza sobre el panel lo gira y no desplaza la página (igual que el cerebro
     anterior; con la rueda del ratón pasa lo mismo: hace zoom). El arrastre captura el puntero
     (`setPointerCapture`): soltar fuera del canvas también lo termina.
   - Tras tocar `nf-mesh.js`/`nf-graph.js`/`nf-brain.js` (los tres módulos que carga `nf-load.js`),
     **subir el `?v=` de las tres entradas en `nf-load.js`** (cache-buster compartido). `nf-netbg.js`
     y el propio `nf-load.js` van directos en `Base.astro` sin `?v=` — dependen del TTL HTTP normal.
8. **Consentimiento de cookies (GDPR/AEPD, opt-in por bloqueo)**: GA **no** se carga hasta aceptar.
   Estado en `localStorage['noteflow:cookie-consent']` = `'granted' | 'denied'` (ausente = sin decidir).
   Todo vive en `Base.astro`: un `<script is:inline>` en el `<head>` define `window.nfLoadGA()` (inyecta
   el `gtag` con `createElement`, idempotente) y en el boot carga GA si `'granted'` o marca
   `<html data-cookie-consent="pending">` si está sin decidir (anti-flash, decidido en el head → sin
   FOUC). El banner (fijo abajo, `role="dialog"`, botones Accept/Reject de **igual prominencia** por
   requisito AEPD, solo vars de `brain-site.css`) se revela por CSS con ese atributo; sus textos están
   en `src/i18n/consent.ts` (EN fuente + ES espejo, seleccionado por `lang`). Aceptar → `nfLoadGA()` en
   caliente; Rechazar → nada. **Retirar el consentimiento**: enlace "Cookies" en los footers (landing
   `Home.astro` + slim de `DocsShell.astro`, label en los dicts de footer `en/es` y `common.{en,es}`)
   con `data-cookie-settings`; el handler de `Base.astro` resetea el estado y reabre el banner en
   cualquier página. NO es Consent Mode v2 — es bloqueo puro previo al consentimiento.

## Checklist al cerrar una feature de la app

1. ¿Es visible para el usuario? → skill `noteflow-features` (ya obligatorio) **y** revisar si toca
   alguna sección de `/features` o algún clip del mosaico de la landing (`#what`).
2. ¿Toca el CLI? → `noteflow help` (`cmdHelp`) con el detalle, la SKILL.md del CLI solo si cambia algo que el CLI no avisa (y siempre con la **misma versión** que `CLI_VERSION`, ver `patterns.md`) **y** `/cli` (`data/cli.ts` + prosa; la versión sale sola de `CLI_VERSION`).
3. ¿Toca IA (presets, tools, umbrales, prompts, cuestionario)? → `/ai` (tabla de arriba).
4. ¿Atajos o temas nuevos? → `/features#shortcuts` / `#personalize`.
5. ¿Toca las tareas con agentes (estados y sus palabras, marcador `🤖`, claves de `agent.md`)? → landing
   `#agents` (`AgentsSection.astro` + `t.agents`), `/features#agent-tasks` y `/agents` (`agents.{en,es}.ts`).
6. ¿Cambia la ruta por defecto de las notas, qué incluye cada instalador (CLI, Store), los planes, la
   licencia, las plataformas o los agentes de *Run*? → la FAQ de la landing (`t.faq`, ver `#faq`).
7. Verificar: `cd docs && npm run build` + revisar la página en dark y light y en EN y ES.

## Añadir una página de docs nueva (patrón)

1. Dicts `src/i18n/docs/x.{en,es}.ts` + getter `x.ts` (forma = `typeof xEn`).
2. Componente `src/components/docs/<X>Page.astro` sobre `DocsShell` (elegir `accent`, definir `toc`).
3. Wrappers `src/pages/<x>.astro` + `src/pages/es/<x>.astro`.
4. Rayita en el rail (`railPages`) y footer de `DocsShell.astro` + labels en `common.{en,es}.ts` — y añadir la
   clave al union `DocsPage` de `DocsShell.astro`. (Las páginas legales son la excepción: están en
   `DocsPage` y en el footer pero no en `railPages`.)
5. Enlace desde la home si procede (footer/CTA, **sin `data-nav`** para no tocar el script de sinapsis).
