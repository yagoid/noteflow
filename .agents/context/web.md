# Web de NoteFlow (sitio Astro en `docs/`)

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

## Inventario de contenido ↔ fuente de verdad (LO IMPORTANTE)

Cuando cambie algo en la app, este mapa dice qué tocar en la web. Editar siempre el par
`.en.ts` + `.es.ts` (el tipo obliga).

### Landing `/` (`src/i18n/{en,es}.ts`)
Secciones en orden: hero → `#what` (qué es + mosaico de clips) → `#brain` (chat mock) → `#agents`
(tareas con agentes, ver abajo) → `#faq` (preguntas frecuentes, ver abajo) → `#get` (botones de descarga,
ver "Descargas del landing" abajo). CTAs a
`/cli` y `/features` (bajo el mosaico), `/ai` (en `#brain`) y `/agents` (en `#agents`) + footer (columna Docs: CLI, AI, Features, AI agents, Pricing),
que enlaza también a `/pricing`, `/privacy` y `/terms` **sin `data-nav`** — el script de sinapsis de la
home no los conoce. Rail (ver "Rail" en Arquitectura): home · `what` · brain · agents (tono cyan) ·
download (scroll-spy `SPY` + `NAV_BRAIN`/`NAV_COLORS` del script de `Home.astro` con las mismas claves
`data-nav`). `#faq` **no tiene rayita** a propósito: `SPY` lista los ids explícitamente, así que mientras se
lee la FAQ sigue marcado `agents` y sus rayitas menores avanzan por el tramo agents+faq hasta que `#get`
toma el relevo. Hasta el 2026-12-06 la cuarta sección era `#profile` (mockup del perfil del segundo
cerebro, tono orange); se sustituyó por `#agents` y el perfil solo queda documentado en `/ai#profile`. El scroll-spy marca `is-current`
(+ `aria-current="location"`) en la sección cuyo top cruzó el 40 % superior del viewport e `is-past` en
las anteriores, y hace de **progreso de scroll**: las 3 rayitas menores de cada tramo (`data-seg`) se
encienden en `--detail` (`is-lit`) de forma continua —0, 1, 2 o 3 según el avance dentro de la sección
actual; las de tramos ya pasados, todas—. Actualizar al cambiar UX visible o al hacer release con
features nuevas destacables.

**Palabra rotatoria del hero.** El titular es `hero.titleLead` + salto de línea + un final que alterna
entre las entradas de `hero.titleWords` (`{ pre, word }` en `en.ts`/`es.ts`: ES «cerebro» ↔ «agentes»;
EN «a brain» ↔ «agents» — `pre` es la parte recta previa a la palabra en cursiva, p. ej. el artículo).
El HTML servido solo lleva la primera (frase base; SEO y sin JS) y el `<h1>` tiene `aria-label` con esa
frase (la parte animada va `aria-hidden`). El script «hero word» de `Home.astro` cambia cada ~3 s con
un efecto de descodificado de 650 ms (glifos aleatorios que se resuelven de izquierda a derecha; los
pendientes en `--detail`). Sin salto de layout: `.nf-hero-swap` es un `inline-grid` con todas las
palabras ocultas en la misma celda (ancho = la más larga) y el texto visible en una capa absoluta.
Solo corre con el titular en pantalla y la pestaña visible (un único timer/rAF); con
`prefers-reduced-motion` no hay rotación ni scramble (se queda en la primera, o vuelve a ella; la
preferencia se sigue en caliente en los dos sentidos).

**`#what` — "What is NoteFlow" + mosaico** (antes eran dos secciones, `#notes` con un mock de notas
interactivo y `#themes` con el vídeo; se fusionaron y el mock se eliminó. `#notes`/`#themes` siguen como
anclas vacías dentro de `#what` para no romper enlaces viejos). Kicker + `h2` + párrafo (`t.intro`) + línea «Best for / Recomendado para» (`intro.bestForLabel` +
`intro.bestFor`, frase del usuario: documentación y progreso de proyectos en tiempo real) y un
**escenario + tablero**: un escenario grande reproduce **un** clip casi a su resolución nativa, recto y
"elevado" (sombra profunda, z-index por encima), y los 10 clips (el activo incluido) quedan pinchados
alrededor como **miniaturas-póster** con giros/offsets de pinboard y chip colgando; las miniaturas son el
selector y el orden de la rotación. Es la estrella visual (marketing reutiliza los mismos clips).
(Hasta 2026-11 era un pinboard de 9 vídeos a la vez en un grid de 12 columnas que los pintaba a 30-50 %
de su tamaño → texto de la app ilegible; por eso el rediseño.)
- **Material** (manifiesto `mosaicClips` en el frontmatter de `Home.astro`: id, carpeta, cómo varía, lado,
  giro/offset y tono). Cada clip es `<base>.{webm,mp4,webp}` (webp = póster) y varía de una de tres formas:
  `theme` = toma dark y light (`<id>-{dark,light}.*`), `single` = una toma para ambos temas, `lang` = una
  toma por idioma de la página (`<id>.{en,es}.*`, igual en claro y oscuro). Orden (= orden DOM y de
  rotación): `demo` (`public/video/demo-{dark,light}.*`, 1280×820, ~33 s, theme) · `agent-tasks`
  (`public/mosaic/agent-tasks.{en,es}.*`, 960×600, ~27 s, lang; termina en la vista de agentes del cerebro) · `sections-tab` 720×540 · `temp-note`
  720×540 · `mobile` (`public/mosaic/mobile.*`, 960×600, 10 s, single: la app de Android en tres móviles,
  el central recorriendo las pestañas de una nota demo) · `kanban` 800×500 · `agents` (`public/mosaic/agents.{en,es}.*`, 960×600, ~9,5 s, lang) ·
  `sticky` 576×720 · `section-preview` 800×500 (todos theme salvo los indicados) · `themes` 720×720 (single: ya va cambiando de tema). Lados: los 5 primeros a la izquierda y los 5
  últimos a la derecha. `agent-tasks`, `agents` y `mobile` son copias de los clips del tour
  "What's new" (`src/assets/whats-new/<id>.<lang>.webm` y `mobile.webm`; el webm se copia tal cual, el mp4
  es H.264 CRF 26 yuv420p + faststart y el póster webp sale del fotograma de 12,5 s y 9 s respectivamente
  —el de `mobile`, de `mobile.png` del tour—, generados con ffmpeg): si se regraban allí, recopiarlos. Copy por clip en `t.intro.clips[id]`: `caption` (chip mono
  corto de la miniatura y del escenario — en miniaturas de ~120-140 px parte en dos líneas) y `label`
  (aria-label de la miniatura y del vídeo del escenario). El chip de `themes` cita el nº de temas
  (**14**, igual que `/features#personalize`). Si cambia la UI que enseña un clip, regrabarlo (dark y
  light, o por idioma) y revisar su caption/label. El clip `brain-orbit` (grafo 3D del Cerebro) se sacó del mosaico
  y se borraron sus ficheros de `public/mosaic/` (el script de captura aún sabe grabarlo, ver
  `release.md`). `slash-snippets` (menú `/` + fragmentos) también se sacó (2026-11-24): su hueco lo ocupa
  `agents`; sus ficheros también se borraron (el script de captura aún sabe grabarlo).
- **Layout** (CSS en `<style is:global>` de `Home.astro`, `.nf-mosaic`/`.nf-stage*`/`.nf-thumb*`):
  escritorio = grid `miniaturas | escenario | miniaturas` (columnas laterales `clamp(118px, 9.7vw, 140px)`,
  5 miniaturas a cada lado repartidas con `space-around` sobre la altura del escenario; hasta 2026-12 eran
  4 + 5 y los lados se intercalaban). El escenario tiene marco fijo `aspect-ratio: 1280/820` (~890 px de ancho a
  1440 px → demo al 70 %, el resto ≥ 80 % de su resolución) para que no salte el layout: vídeo en
  `object-fit: contain` sobre el póster del mismo clip (nítido, `.nf-stage-still`) y, detrás, el póster
  desenfocado y atenuado (`.nf-stage-backdrop`), así los 1:1 / 4:5 no dejan bandas. Pósters como
  **fondos CSS** (`--poster-dark`/`--poster-light` inline + regla `[data-theme='light']`): solo se descarga
  el del tema actual y el cambio de tema no necesita script. Miniaturas 16:10 recortadas desde arriba.
  ≤1179px: escenario a todo el ancho y miniaturas debajo en filas centradas de 5 + 5 (`.nf-thumbs-col` pasa
  a `display: contents`); ≤639px: sin giros, el escenario sangra hasta 8 px del borde y las miniaturas son
  una **tira con scroll horizontal propio** (también sangrada; la página no hace scroll lateral) con el
  caption como pie. La "soltura" va en `--r --dx --dy` inline × `--k` (1 / .6 / 0).
- **Controlador** (script de `Home.astro`, bloque "mosaic"): **un solo `<video>`** (el escenario); las
  miniaturas no tienen vídeo y llevan sus fuentes en `data-{dark,light}-{webm,mp4,poster}` (las lang/single
  repiten el mismo fichero). Los `<source>` salen vacíos: un IntersectionObserver sobre el escenario
  (rootMargin 120px) los asigna al acercarse y reproduce solo en pantalla. El activo va **sin `loop`**: al
  `ended` pasa al siguiente (circular). Clic / Enter / Espacio en una miniatura → pasa a principal al
  instante (y reanuda si estaba en pausa); con `(hover: hover)` también un hover de ~300 ms; flechas mueven
  el foco entre miniaturas. Miniatura activa: `aria-pressed`, se endereza/sube, anillo en su tono y
  **barra de progreso** del clip (rAF); las demás se atenúan (solo con `data-ready`, o sea con JS). Al
  cambiar, el escenario "sube" desde el rect de la miniatura (FLIP con Web Animations, 460 ms,
  `cubic-bezier(.2,.7,.2,1)`; fundido+escala si la miniatura no está visible). En la tira de móvil la
  rotación hace scroll de la tira (no de la página) para mostrar la activa. Cambio de tema: recarga la
  toma del otro tema conservando `currentTime` (las lang/single no se recargan). **Pause/Play clips**
  (WCAG 2.2.2) para reproducción y rotación; en pausa aparece además un botón play centrado en el
  escenario. Con `prefers-reduced-motion`: sin autoplay, sin rotación, sin hover-select y sin FLIP — elegir
  una miniatura la reproduce una vez y al terminar se queda parada.
- **Reveal**: `data-reveal` en el escenario y en cada miniatura + `data-reveal-delay` (ms) escalona su
  entrada (la animación va en el `<button>`; giros y FLIP van en hijos, no chocan). La red de
  seguridad de 2,6 s del script solo revela lo que ya está en (o por encima de) la pantalla — revelarlo
  todo hacía que las entradas de más abajo se reprodujeran fuera de vista.

**`#agents` — tareas con agentes** (`src/components/AgentsSection.astro`, montado desde `Home.astro`;
copy en `t.agents` de `en.ts`/`es.ts`; estructura del bucle en `src/lib/agentsDemo.ts`). Variante
**«B · Doble cara»** del prototipo https://claude.ai/artifact/GA8wv8564WX7257LfigaV2, elegida por el
usuario el 2026-12-06 (las variantes A, C y D se descartaron). Argumento: «todo son archivos Markdown»
hecho imagen. Kicker (raya cian) + `h2` + párrafo + línea del CLI (`t.agents.cli`, clase `.nf-ag-cli`) y,
debajo, dos columnas. **El `h2`, el párrafo y la línea del CLI son el único texto rastreable de la sección** (la
demo es animación): dicen qué hace («Tus agentes de IA pueden leer y escribir tus notas»), nombran los agentes
de *Run* (Claude Code, Codex, Gemini CLI, OpenCode: si cambia la lista de `AGENT_RUN_PRESET_NAMES`, cambiarlos)
y enseñan `noteflow task start/finish <id>`. No sustituirlos por un lema sin contenido:
- **Izquierda, los archivos de una nota de ejemplo tal cual en disco** (mono, número de línea en el
  margen, sangría colgante): las secciones Web (4 tareas) y Docs (1 línea de texto + 2 tareas) con su
  marcador ` 🤖<id>:<estado>` al final de la línea, y debajo `agent.md` con el bloque
  (`<!-- task:id -->`, `title`, `section`, `state`, `lastSignal`, `agent`, `---`, `## Report`/`## Informe`,
  texto, cierre) de la última tarea que cambió. Imita el formato real (`note-format.md` § «Tareas para
  agentes»: marcador, claves de cabecera en el orden de `AGENT_META_KEYS`); los marcadores y las claves
  son literales y **no se traducen**. Las rutas también imitan el formato v2: la cabecera de cada fichero
  dice el nombre de la sección y su ruta real `<slug>-<id>/<sectionId>.md` (`website-launch-K3fQ9xLp/4T8mQd.md`;
  `t.agents.noteFolder`), no `Web.md` como el prototipo (el párrafo invita a abrir los archivos).
- **Derecha, las tarjetas que dibuja NoteFlow**, agrupadas por sección: casilla con el glifo del estado
  (los de `AgentGlyphs.tsx` de la app), título, estado en palabras (las de la app:
  `src/i18n/{en,es}/brain.ts` → `agents.states`; si cambian allí, cambiar `t.agents.states`), subtítulo
  (lo que hace / la pregunta en ámbar `--detail`) y barra de progreso si está en curso.
- **Sinapsis** (SVG absoluto sobre la rejilla) de cada línea de tarea a su tarjeta: punteada sin encargar,
  discontinua en cola, flujo animado en curso, ámbar latiendo si te necesita, tenue si hecha. Se miden
  del layout: tras cada paso, con ResizeObserver y tras `document.fonts.ready`.
- Colores solo en lo vivo: en curso `--cyan`, te necesita `--detail`, para revisar `--purple` (en claro
  `--brain-cyan`/`--brain-purple`, porque los suaves no contrastan sobre el pergamino); «glass» de las
  tarjetas = `--card` al 80 % (variables `--ag-*` de la sección, sin tokens nuevos en `brain-site.css`).
- Debajo, el párrafo «And it's all Markdown files / Y todo son archivos Markdown» (icono M↓) y un CTA
  fantasma a `/agents` (base-aware y por idioma; hasta el 2026-12-07 iba a `/cli#agent-tasks`).
- **Bucle:** seis tareas **ficticias** (nota «Website launch / Lanzamiento web») cambian de estado solas,
  un paso cada 2,8 s (6 pasos, el último de reposo, y vuelta a empezar). Cuando cambia un estado cambian a
  la vez el marcador de la línea (con un destello) y la tarjeta, y se reescribe el bloque de `agent.md`.
  El HTML servido ya trae el **estado inicial completo** (el script solo lo anima; sin JS no hay
  sinapsis). Solo corre con la sección en pantalla (IntersectionObserver), la pestaña visible y sin
  `prefers-reduced-motion` (entonces se queda en el estado inicial, también si la preferencia cambia en
  caliente); además se detiene mientras el ratón está sobre la composición, para poder leerla. No tiene
  botón de pausa (el prototipo aprobado no lo lleva).
- **Ancho** (container query sobre `.nf-ag-body`): ≤760 px de contenedor = una columna, archivos arriba y
  tarjetas debajo, sin sinapsis ni `agent.md`; ≤480 px, el estado en palabras baja bajo el título.
- Si cambian los estados, el formato del marcador o las claves de `agent.md`, revisar esta sección.

**`#faq` — preguntas frecuentes** (`src/components/FaqSection.astro`, montado desde `Home.astro` entre
`#agents` y `#get`; copy en `t.faq` de `en.ts`/`es.ts`: `kicker`, `h2` y 6 `items` `{ q, a }`). Kicker (raya
`--orange`) + `h2` y una **lista de desplegables nativos** (`<details class="nf-qa-item">`, todos cerrados al
cargar) en una sola columna de máx. 860 px alineada con el `h2` (dos columnas se descompensaban al abrir una),
filas separadas por la raya `--line`, sin tarjetas ni color de marca. Toda la fila (`<summary>`, sin marcador
por defecto) es la zona clicable: la pregunta va como `<h3>` dentro del `summary` y a la derecha un `+` de
trazo fino (`.nf-qa-mark`, `aria-hidden`) que gira a `×` al abrir; hover = pregunta y marca a `--ink-strong`;
`:focus-visible` con el contorno `--detail` de la web. Apertura suave solo donde hay `interpolate-size` +
`::details-content` (transición de `block-size`/`opacity`/`content-visibility`, dentro de
`@supports (interpolate-size: allow-keywords)` a secas: el autoprefixer del build no entiende `selector()` en
un `@supports` y rompe el build; un navegador sin `::details-content` descarta esas reglas solo); en el resto abre al instante, y con `prefers-reduced-motion` sin transición. Sin JS: abrir y
cerrar es del navegador. **No afecta al SEO:** las respuestas siguen en el HTML servido (Google indexa el
contenido plegado de `<details>` y la búsqueda en página lo abre), y el JSON-LD sale del mismo texto (abajo).
Cada fila lleva `data-reveal` escalonado (`i × 60` ms). `<code>` con el estilo de `.nf-ag-cli code`.
**Una sola copia del texto:** `a` es el HTML visible (`<code>` y enlaces: en «Is it free?», un
`<a href="{pricing}">` que `Home.astro` sustituye por la URL de `/pricing` del idioma; en «Is there a mobile
app?», el enlace externo a Google Play con `target="_blank" rel="noopener"`); `Home.astro` deriva de
él (quitando etiquetas) el texto plano del JSON-LD **`FAQPage`** (`inLanguage` = idioma, un `Question` con
`acceptedAnswer` por par), que va junto al `SoftwareApplication` en el array `jsonLd`. Así lo declarado y lo
visible no se desincronizan — no escribir el plano a mano. Cada respuesta repite hechos que tienen su fuente
de verdad en otro sitio; **si cambian, tocar la FAQ (EN y ES)**:
- «Does it work offline?» — qué necesita red: sync (GitHub/Cloud), chat con proveedor en la nube y la
  descarga única del modelo del índice semántico; con Ollama el chat va sin red (`ai.md`).
- «Where are my notes stored?» — ruta por defecto: `defaultNotesDir` en `electron/syncOrigin.ts`
  (`~/noteflow-notes` en Windows, `~/.local/share/noteflow-notes` en Linux); configurable en Ajustes.
- «Can Claude Code or Codex read them?» — agentes nombrados = `AGENT_RUN_PRESET_NAMES`
  (`src/lib/agentTasks.ts`, igual que `#agents`); CLI incluido en instalador de Windows y `.deb`, Node ≥ 18 =
  `install` en `src/i18n/docs/cli.{en,es}.ts`; la Store sin CLI = `download.winStoreNote`.
- «Is it free?» — licencia (GPL-3.0, ver «Licencia» abajo) y los planes de pago = `/pricing`
  (`src/i18n/docs/pricing.*` / `monetization.md`).
- «Does it run on Linux? And on macOS?» — artefactos publicados (`.deb` + AppImage, instalador de Windows +
  Store; `release.md`) y macOS sin soporte oficial.
- «Is there a mobile app?» — Android en Google Play (`com.yagoidz.noteflow`), sync con el mismo repo de
  GitHub o la misma cuenta de NoteFlow Cloud; iOS aún no (sin fecha). Fuente: `CLAUDE.md` y
  `docs/project/{sync,release}.md` de `noteflow-mobile`. Si sale la versión de iPhone, cambiar la respuesta.

**Botón de descarga del hero** (`data-hero-dl`): rótulo según el SO del visitante ("Download for Windows" /
"… for Linux", reutiliza `download.windows`/`download.linux` por `data-label-*`). Lo pone un `<script is:inline>`
pegado al botón, antes del primer pintado (sin salto de texto ni de ancho). Sin JS, en macOS, móvil o un SO sin
build queda `hero.download` ("Download for Windows & Linux"). Enlaza a `#get`, no al binario: allí están la
versión, la Store y el aviso de SmartScreen.

**Descargas del landing (`#get`)** — fila flex con los **dos botones de descarga** (Windows `nf-lift`
primario + Linux `nf-ghost` con `dlGhost`, 14px), con su `data-dl` (`win`/`linux`) → rótulo de
versión → nota de la Store (`download.winStoreNote`) → nota de SmartScreen. (El antiguo disclaimer de
privacidad «Your notes stay on your machine…» se quitó el 2026-11-23 a petición del usuario.)

- **Microsoft Store, como opción** (desde el 12-nov-2026; lo decidió Yago): el botón de Windows
  sigue descargando el instalador de GitHub, que es el recomendado. La nota bajo los botones
  (`download.winStoreNote`) ofrece la Store (https://apps.microsoft.com/detail/9NLP519T4X5F, ficha
  «NoteFlow - Quick Notes»; abre con el logo de Microsoft —los cuatro cuadrados oficiales— en SVG inline,
decorativo, en `Home.astro`) con lo que gana (sin aviso de SmartScreen) y lo que pierde: **no trae el
  CLI ni puede abrirse al iniciar sesión** (ver `release.md` § Microsoft Store). El README hace lo
  mismo. Si la versión de la Store gana esas dos cosas, se actualiza la nota. Los dos botones pesan **igual** a propósito: los dos
son descargas, ninguno debe leerse como la opción menor. **Nada se hornea en build time** y no hay dependencia del `package.json` raíz: la web solo se redespliega con
cambios en `docs/**`, así que cualquier versión/URL horneada mentiría en cuanto salga un release.

- **HTML de partida**: los dos botones de descarga apuntan a `https://github.com/yagoid/noteflow/releases/latest`
  — la **página** del último release, con `target="_blank"`. Es a propósito: los assets **llevan la
  versión en el nombre**, así que **no existe URL estable a un binario concreto** (no hay
  `releases/latest/download/…`). Alguien intentará "arreglarlo" fijando una URL de asset: se
  quedaría desfasada. `/releases/latest` nunca caduca ni da 404, y es lo que ve quien no tiene JS.
- **Cliente** (script `data-dl` de `Home.astro`, al cargar): pide
  `api.github.com/repos/yagoid/noteflow/releases/latest` (ya excluye prereleases) y, por cada
  botón, mete el `browser_download_url` **que devuelve la API** para el asset que casa
  `/-Setup\.exe$/` o `/_amd64\.deb$/` sobre `assets[].name` (el `$` excluye los `.blockmap`). Los
  nombres **no se reconstruyen por patrón** → cambiar los `artifactName` no rompe la web. Al pasar a
  binario directo se le quita el `target` (una descarga no abre pestaña en blanco). Asset ausente →
  ese botón se queda en `/releases/latest`, que es un fallback correcto.
- **Rótulo de versión** (`[data-dl-version-row]` / `[data-dl-version]`): sale con
  `visibility:hidden` (hueco reservado, sin salto de layout) y solo aparece cuando el script resuelve
  el `tag_name`. Fallo/403/JSON raro → silencioso: sin rótulo y con los `href` a `/releases/latest`.
- **Nota de SmartScreen** (`download.winNote`, caja tras la nota de la Store): el instalador de Windows **no
  está firmado** (no hay certificado de code signing), así que la primera ejecución dispara el aviso de
  SmartScreen. Una sola frase: qué es, que **no** habla de la app (código abierto) y los clics para
  seguir. Va teñida con el ámbar `--detail` (borde 26%, fondo 6%, icono de escudo) para que lea como
  warning **sin** competir con los botones ni con la nota de la Store. Cuando haya firma de
  código, esta nota **se borra**.

### `/cli` — fuente de verdad: **`noteflow help` (`cmdHelp` en `cli/noteflow.js`) + el propio código del CLI**
La **referencia completa** de comandos y flags es la ayuda del CLI (`noteflow help <comando>`) y,
en la web, `docs/src/data/cli.ts`; la skill `cli/noteflow-cli/SKILL.md` **ya no es una referencia**
sino la **guía para agentes** (solo lo que el CLI no avisa por sí solo: fallos silenciosos, modelo
mental, chuleta de una línea por comando, checklist y protocolos de sync). Al revisar la página,
contrasta con `noteflow help` y el código, no con la skill.
La cabecera (`data/cli.ts`) y la meta description (`cli.{en,es}.ts`) dicen CLI **v2.26.0** desde el
2026-11-24 — la web **no** recoge aún lo de 2.27–2.29 (`task request`, `devices`…); de 2.30.0 (2026-12-03)
sí tiene ya la fila de flag `task start --parallel` y una frase sobre el commit en la de `run --parallel`,
sin subir el número por ese hueco intermedio (tokens y coste que registran los comandos `task`: nota en `#agent-tasks` y `usage` en los campos `--json` de
`task list` y `task show`). Antes **v2.25.0** desde el
2026-11-23 (`--on-finish` sin flag ni ajuste cae en `review`, antes `check`: fila del flag en `task start`).
Antes **v2.24.2** desde el 2026-11-22 (`--tag` repetible en las filas `add`/`list` y `group create --color` validado —nombre exacto o
hex, si no error— en su fila). Antes **v2.23.0** desde el
2026-11-21 (`run --effort`: fila de flag y ejemplo con `--model claude-opus-5-5 --effort high` en la fila
`run`, y la de `--model` nombra un id completo; antes 2.22.0 ese mismo día con `task report --percent`: fila de flag en `task report`, `percent` en los campos `--json`
de `task list` y `task show`, y el ejemplo con `--percent 20` en la fila y en el bloque de
`#agent-tasks`; antes 2.21.0 ese mismo día con `task start` grabando la sesión de Claude Desktop: una
frase en la descripción de la fila `task start`, sin flags nuevos; antes 2.20.0 ese mismo día con `run --model`: fila de flag y ejemplo en la fila `run`; antes 2.19.0 ese mismo día con `run --parallel`, igual; 2.18.2 también
ese día y 2.18.1 el 2026-11-20 — el paso a 2.18.2 solo cambió el número: la fusión de la línea de tarea y la cura de subidas de
`task` no añaden comandos ni flags) (antes v2.7.0; la página **no tiene badge visible** de versión: el número solo sale en la meta
description y en el comentario de cabecera de `data/cli.ts`). La base es la referencia de
v2.7.0: las filas de `push` y `cloud pull` (fusión por líneas en vez de copia de conflicto; copia solo
en notas cifradas), las de `add`/`set`/`new`/`section add`, `login`/`cloud login` (flags en dos pasos
`--no-wait`/`--finish` y `--send-code`/`--code`), `status`/`cloud status` (campo `desktopApp`) y la
tabla de flags globales (`globalFlags`; la mantiene la web, la skill ya no tiene tabla de flags).
Además refleja **`history`** (v2.13.0, añadido el 2026-11-15 en el grupo NoteFlow Cloud, con sus
flags `--show`/`--restore`/`--force`/`--dry-run`/`--json` y las filas de `--json`, `--section`,
`--dry-run` y `--force` de `globalFlags`) y **`origin`** (v2.14.0, 2026-11-16: fila nueva en el grupo
"GitHub sync" — cubre los dos backends —, `--merge` en las filas de `login`/`cloud login` y en
`globalFlags`, `origin merge` en `--no-pull`, campo `origin` en el JSON de `status`/`cloud status`) y
**v2.15.0** (2026-11-17: `--json` en la fila `sections` y en `globalFlags`, aviso de título duplicado en
`new`/`rename`, párrafo de la intro de comandos sobre títulos repetidos → nombre de carpeta y `Did you
mean`, y la nota de `NOTEFLOW_NO_APP_CHECK`) y las **tareas con agentes** (v2.17.0-2.18.1, 2026-11-20,
ver el punto de abajo). ⚠️ El número de versión se subió a 2.18.1 al documentar las tareas con agentes,
pero **el resto de la página sigue sin revisarse a fondo contra 2.8-2.16** (p. ej. el `updated` por
sección de v2.16.0): solo se añadió lo listado aquí.
**No** se reflejan en la web: el protocolo para agentes de la skill (checklist inicial, "Sincroniza
y verifica", "ofrécete a activar el sync") — la web solo enlaza a la skill. Anclas: `#install` `#notes-dir` `#format` `#commands` `#flags`
`#agents` `#agent-tasks` `#caveats` `#troubleshooting` (y un `#cmd-<id>` por fila de la tabla de comandos).
- Tabla de comandos/flags/ejemplos (51 comandos en 7 grupos, incluidos el grupo **NoteFlow Cloud**
  `cloud login/logout/setup/push/pull/status` + `history` y el grupo **Agent tasks / Tareas con agentes**,
  token `red`): **`src/data/cli.ts`** (estructural, con `desc: {en,es}` inline por fila).
- **Tareas con agentes** (fuente: `noteflow help task` y `noteflow help run`; decisiones en `patterns.md`
  § CLI "Tareas para agentes" y "`noteflow run`"): (1) grupo de `data/cli.ts` con 11 filas — `task
  queue|next|start|report|ask|finish|fail|list|show|dismiss` y `run`, con sus flags (`--match`, `--any`,
  `--on-finish`, `--agent`, `--force`, `--no-pull`, `--file`/`--stdin`/`--summary`, `--state`,
  `--context-file`, `--prompt-file`, `--parallel`, `--model`, `--dry-run`, `--json`); (2) filas de `globalFlags` ampliadas
  (`--json`, `--section`, `--dry-run`, `--force`, `--no-pull`); (3) sección de prosa `#agent-tasks`
  (`cli.{en,es}.ts` → `agentTasks`: intro con el flujo apuntar → el agente empieza, informa y cierra → el
  informe queda en la nota, terminal con el flujo y 4 notas: otra máquina + CLI ≥ 2.18 con su login de
  sync, sin señal a los 90 min (`agentTasks.staleMinutes`), `--on-finish`, notas cifradas fuera), que
  enlaza a `/agents` y a `/features#agent-tasks` con los placeholders `%AGENTS_URL%` y `%FEATURES_URL%` (los
  rellena `CliPage.astro`);
  (4) un bullet de `#format` sobre el fichero reservado `agent.md`; (5) `task · run` (e `history`) en la
  lista de comandos del terminal del hero. **No** se publican el detalle del sync de `agent.md`, el lock
  entre procesos, los ids repetidos tras una fusión ni la ruta `.cmd`/`.bat` de Windows de `run`: están en
  la ayuda del CLI.
- Prosa (instalación, formato v2, avisos PowerShell/app-abierta, troubleshooting): `cli.{en,es}.ts`.
- **Si cambia el CLI** (`cli/noteflow.js` + su `noteflow help`): reflejar comandos/flags nuevos en
  `data/cli.ts` y la prosa afectada. La versión del CLI que cita la página (meta description del dict,
  `cli.{en,es}.ts` → `meta.description`, que acaba también en og/twitter y el JSON-LD) **no se escribe a
  mano**: el dict lleva `%CLI_VERSION%` y `getCliContent` (`i18n/docs/cli.ts`) lo sustituye en build por
  `CLI_VERSION` de `cli/noteflow.js`, leído con `?raw` en `src/lib/cliVersion.ts` (si no lo encuentra, el
  build falla). Por eso `pages.yml` también se dispara con cambios en `cli/noteflow.js`. El comentario de
  cabecera de `data/cli.ts` dice hasta qué versión cubre la tabla de comandos (a mano, no se publica); el
  hero no tiene badge de versión.

### `/ai` — fuente de verdad: **el código de `electron/ai/` + `electron/main.ts`** (y `.agents/context/ai.md`)
Anclas: `#providers` `#embeddings` `#relations` `#rag` `#profile` `#agent` `#privacy`.

| Sección | Documenta | Sincronizar si cambia |
|---|---|---|
| `#providers` | Las cuatro fuentes de IA (gestionada, clave API, suscripción externa y modelo local), sus transportes, conexiones y adjuntos compatibles | `electron/ai/llm/presets.ts` |
| `#embeddings` | Modelo mpnet 768-d, Transformers.js+onnx, SQLite/sqlite-vec/FTS5, por sección, 2000 chars, debounce 2.5s, cifradas fuera | `electron/ai/aiWorker.ts`, `aiIndex.ts` |
| `#relations` | Anti-anisotropía + coseno; related minScore 0.03; grafo centroide 0.05 + top-6 mutual | `aiWorker.ts` (`relatedBySection`, `contentEdges`) |
| `#rag` | Búsqueda híbrida RRF k=60, top-6 hits + 3 vecinos, bloques 1500 chars, **system prompt del chat VERBATIM** | `electron/main.ts` (`CHAT_SYSTEM_BASE`, `buildChatContext`) |
| `#profile` | Cuestionario 4 secciones, Big Five/OCEAN, **prompt del profiler VERBATIM** | `src/components/AiPanel/profileQuestions.ts`, `main.ts` (`ai:profile-generate`) |
| `#agent` | Tabla de las 17 tools, 4 destructivas con confirmación, máx 12 pasos, no usa el CLI | `electron/ai/llm/tools.ts` (`TOOLS`, `DESTRUCTIVE_TOOLS`), `MAX_AGENT_STEPS` |
| `#privacy` | `aiHidden` fuera de índice/RAG/tools; doble interruptor embeddings vs LLM | `aiWorker.ts`, `tools.ts`, `buildChatContext` |

Los umbrales y prompts están publicados **literalmente** — cualquier cambio en esos valores del
código desactualiza la web. Los prompts se compararon byte a byte al publicarlos; mantener esa
fidelidad (viven en `ai.en.ts` como constantes exportadas).

### `/features` — fuente de verdad: **skill `noteflow-features`** (y el código que ella cita)
Anclas: `#organize` `#templates` `#sticky` `#links` `#snippets` `#shortcuts` `#views` `#temp`
`#history` `#agent-tasks` `#encryption` `#ai-hidden` `#personalize`.

Todas las secciones siguen el **patrón de bloque visual** (ver "Clips de /features" abajo): lede de 1-2
frases + clip y/o mock HTML/CSS + 3-4 *facts* de una línea. Los hechos están condensados de la skill; si la
app cambia, corregir el *fact* (no volver a añadir prosa).

| Sección | Composición · documenta | Sincronizar si cambia |
|---|---|---|
| `#organize` | Clip `section-map` a ancho completo + split facts \| mock de la jerarquía (guías, línea plegada y mapa abierto; hover = mapa flotante). Lede: una nota = un tema, secciones = facetas (enlace a `/ai#embeddings`); facts: grupos con color · atajos del mapa de secciones · sidebar plegado + preview al hover · 27 iconos de carpeta y peek de grupo plegado | skill (Grupos/Carpetas, Item de nota del sidebar, Secciones, Previsualización al hover) |
| `#templates` | Sin clip. Mini-flujo de 2 tarjetas con la ruta de UI en chips (`⋯ → Save as template` → `Settings → Templates → New note`; en ES con las etiquetas de la app en español) + nota de una línea: `templates.json` sincronizado | skill (Plantillas) |
| `#sticky` | Split clip `windows` \| `StickyMock` interactivo (plegable a píldora, `⌄` decorativo del selector de sección) + 4 facts en 2 columnas: píldora / en vivo / desplegable de secciones / stickies al arrancar (Settings → Startup). Ctrl+S / Ctrl+G en el lede | skill (Ventana sticky) + `StickyMock.astro` |
| `#links` | Split (mock de pills: viva, rota y forma raw `[Name](noteflow://…)` + 3 facts) \| clip `links-palette`; debajo, fila mini con clip `kanban` pequeño + 2 líneas sobre `/kanban` | skill + `src/lib/sectionRelations.ts` + `src/lib/kanban.ts` |
| `#snippets` | Split clip `snippets` \| (mock fuente→insertado, fecha de ejemplo fija + 4 facts: botón partido · menú `/` (`/snippet`, ES `/fragmento`) · variables · `snippets.json`) | skill (Fragmentos) + `src/lib/snippets.ts` |
| `#shortcuts` | Tarjetas por grupo (App / Secciones / Sticky / Editor) en 2 columnas CSS, `dl` teclas \| acción (en <480px la acción va debajo). Datos en `features.{en,es}.ts` como `combos`; si todas las alternativas comparten modificadores se pintan una vez (`Ctrl + Z / Y`). Nota de macOS en una línea | `src/components/Settings/ShortcutsPanel.tsx` |
| `#views` | 3 tarjetas de una línea (vista de nota / de contenido / cerebro) + dúo de clips `brain` y `floating-sidebar` + nota de una línea del sidebar flotante (Ctrl+' → minimapa → panel al acercar el ratón) | skill (Vista de contenido, Vista de nota, Sidebar fijado / flotante) |
| `#temp` | Split 3 facts \| clip `quick-capture` (Ctrl+Shift+N → nota temporal, menú *Delete in* → 8 h): Ctrl+Shift+N / botón reloj · borrado también del remoto de sync · chevron de *Deletes …* (1-48 h o permanente) | skill (Notas temporales) |
| `#history` | Sin clip (no hay grabación del panel). Lede + mini-flujo de **3** tarjetas apiladas (`.nf-flow.is-stacked`: con tres pasos el par lado a lado no cabe junto al TOC): `⋯ → Version history` (también el menú del tab) · `Changes · Preview` · `Restore this version` (antes guarda el texto actual; Ctrl+Z; o como sección nueva), con las etiquetas de la app en ES. Nota de una línea: función de NoteFlow Cloud (enlace a `/pricing#cloud`), cifrado, cualquier dispositivo, y `noteflow history` (enlace a `/cli#commands`) | skill (Historial de versiones) + `src/i18n/{en,es}/versionHistory.ts` (etiquetas) + monetization.md § 4 (30 días) |
| `#agent-tasks` | Sin clip (la grabación de la feature es el clip `agent-tasks` del mosaico de la landing, que también usa `/agents`; `agents` enseña el CLI escribiendo en una nota, no esto). Lede + split: mini-flujo de **3** tarjetas apiladas (`Settings → Agent tasks` · `Run` (+ *Copy prompt*) · `Queued → Running → Done`, con las etiquetas de la app en ES) \| mock **estático** de una checklist (`.nf-agent`: barra junto al título con el recuento + *Run* / *Copy prompt* y un chip por tarea — hecha `--accent-2`, en curso `--cyan`, te necesita `--orange`, en cola neutro —, colores como `src/components/Editor/agentTasks.css`). 6 facts en 2 columnas (barra junto al título —con varias tareas en serie o en paralelo, un subagente cada una— · seleccionar y enviar · *Run with*: terminal —Claude Code, Codex, Gemini CLI, OpenCode, comando propio— o app de escritorio —Claude Desktop, Codex, OpenCode, enlace propio— · *When finished* · sin señal · el informe) + nota de **límites**: no en notas cifradas ni archivos vinculados; la versión de Microsoft Store no abre terminal (Run solo con app de escritorio; Copy prompt siempre); comando/enlace personalizado pide confirmación la primera vez y al cambiar; el agente informa con el CLI ≥ 2.18 (enlace a `/cli#agent-tasks` vía `%CLI_URL%`) y en otra máquina lo necesita con sync. Supera el objetivo de ~90 palabras por bloque a propósito (los límites deben decirse) | skill (Tareas con agentes) + `src/i18n/{en,es}/editor.ts` (`agentTask`: estados, *Run*, *Copy prompt*) y `settings.ts` (objeto `agents`: `runWith`, `runChoices`, `batch*`, `onFinish*`: etiquetas y lista de agentes) |
| `#encryption` | Sin clip. Mock interactivo: nota cuyas líneas se barren a pseudo-cifrado (base64 determinista, decorativo) con botón candado; se bloquea sola una vez al entrar en vista (con reduced-motion/sin JS ya sale bloqueada). Facts: AES-256-GCM + PBKDF2 310k · sin backdoor · CLI e índice de IA no las leen | skill / `noteUtils` |
| `#ai-hidden` | Sin clip. Mock estático: 3 celdas de sección con tallo hacia una caja "índice · chat · grafo · tools"; la oculta (EyeOff, borde discontinuo) queda cortada con ×. 3 facts (superficies de IA · solo afecta a la IA · enlace a `/ai#privacy`). Va **en pareja con `#encryption`** (`.nf-feat-pair`: dos columnas por container query ≥760px, apiladas si no; ambos `section id` se conservan) | skill |
| `#personalize` | Swatches de los **14 temas (11 dark + 3 light)** con valores reales + split 3 facts (ajustes de Apariencia · ancho legible · índice flotante del editor) \| clip `themes` (Ajustes → Apariencia cambiando de tema en vivo) | `src/lib/themes.ts` (¡los swatches llevan colores literales!) |

**Clips de /features.** Toda la página sigue el patrón de bloque visual: kicker + `h2` + **lede** de 1-2
frases (`.nf-feat-lede`) + visual (**clip** y/o **mock** HTML/CSS) + **facts** (`.nf-feat-facts`: título en
negrita + una línea, ≤ ~15 palabras; `.is-2` = dos columnas). Objetivo ≤ ~90 palabras visibles por bloque;
el detalle vive en la app. Piezas de composición en `FeaturesPage.astro` (reutilizables, solo tokens de
`brain-site.css`): `.nf-feat-split` (2 columnas desde 760px; `.is-media-first`/`.is-media-last` = el clip
ocupa la columna ancha a izquierda/derecha — siempre va primero en el DOM para quedar arriba en móvil;
`.is-center` alinea al centro), `.nf-feat-stack` (mock + facts en una columna), `.nf-feat-mini` (clip
pequeño + 2 líneas), `.nf-feat-duo` (2 clips lado a lado), `.nf-feat-note` (aside de una línea con borde
de acento), `.nf-flow` (pasos con chips de ruta de UI; dentro de un `.nf-feat-split` pierde su margen superior), `.nf-feat-pair` (dos secciones en columnas por
container query). La composición alterna (ancho completo / clip izquierda / clip derecha / tarjetas) para
que la página no sea monótona. Todo grid lleva `minmax(0, 1fr)` para no desbordar a 375px.
- **Material**: `public/clips/<id>.<lang>.webm` (960×600, VP9, 5-9 s, bucle, sin audio, tema oscuro de
  la app, cursor falso) + póster `<id>.<lang>.webp` (primer frame). Los graba
  `scripts/whats-new-capture.cjs` (los mismos del tour "What's new"). ids usados aquí: `section-map`,
  `windows`, `links-palette`, `kanban`, `snippets`, `brain`, `floating-sidebar`, `quick-capture` y
  `themes` (este último es el tramo de Ajustes → Apariencia del clip `more` del tour, recortado desde
  5,2 s, 3,7 s). `more` (montaje cifrar + plantilla + tema que abre con el diálogo de cifrado, fuera de
  lugar en `#personalize`) **no se usa en la web y se borró de `public/clips`** (tampoco `sections`, `ai` ni `sync`: solo se copian
  los clips que usa alguna página). `floating-sidebar` ya no está en el tour ni en `src/assets/whats-new/`:
  se graba aparte con `--only floating-sidebar --out <dir>` (ver `release.md`). Los clips `brain`,
  `quick-capture` y `section-map` del tour se regrabaron en nov. 2026 con otro guion (el cerebro con el
  panel de IA, el botón de nota temporal, el menú ⋯): las copias de la web siguen siendo las anteriores.
  Para refrescar uno: copiar el `.webm` de `src/assets/whats-new/` y
  convertir su `.png` a `.webp` (`ffmpeg -i x.png -c:v libwebp -quality 82 x.webp`). Idiomas `en`/`es` (siempre el de la página). Si cambia
  la UI que enseña un clip, hay que regrabarlo (y su póster) y revisar su `clipLabel`.
- **`FeatureClip.astro`** (props `id`, `dir?` = carpeta de `public/` —`clips` por defecto; `/agents` usa
  `mosaic` para reutilizar `agent-tasks`, que también es 960×600 y por idioma—, `lang`, `label` = aria-label i18n que describe lo que pasa en el
  clip, `caption?` mono corto, `playLabel`, `pauseLabel`; labels en `features.{en,es}.ts` → `clip` y los
  `clipLabel`/`clipCaption` de cada bloque): marco tipo ventana (tokens, vale en dark y light) con
  `<video muted loop playsinline preload="none">` y la fuente en `data-src`. Un único script con
  IntersectionObserver (rootMargin 200px) asigna `src` al acercarse (carga perezosa real), reproduce y
  pausa al salir. Botón pausa/play (WCAG 2.2.2) que el script revela (sin JS solo se ve el póster);
  pausado a mano no se reanuda al volver a verlo. Con `prefers-reduced-motion` no hay autoplay: póster +
  play centrado.
- **Mocks animados**: `StickyMock` (demo de plegado una vez) y el candado de `#encryption` (se bloquea una
  vez) solo animan una vez o por interacción — nada en
  bucle infinito; con reduced-motion o sin JS, estado estático.
- **Scroll-spy del TOC** (`DocsShell.astro`, todas las páginas de docs): un clic en el TOC fija el
  resaltado en su destino hasta que termina el scroll suave (`scrollend`, con timeout de respaldo), para
  que dos secciones en la misma franja (el par `#encryption`/`#ai-hidden`) no se lo quiten. Al hacer
  scroll a mano con el par a la vista, gana la última en el DOM (`#ai-hidden`).

### `/agents` — «Notes app for AI agents»: fuente de verdad **la skill `noteflow-features` (Tareas con agentes) y las etiquetas de la app**
Página **de hueco SEO** (2026-12-07): responde una sola pregunta, la búsqueda «notes app for AI agents» /
«app de notas para agentes de IA», que va delante en el `<title>` (EN «Notes app for AI agents — NoteFlow»,
ES «App de notas para agentes de IA — NoteFlow») y en el H1 («A notes app / for your AI agents.» · «Una app
de notas / para tus agentes de IA.»). Corta (~700 palabras): **no es un volcado de `/features#agent-tasks`**;
el detalle se queda allí y en `/cli#agent-tasks`, y esta página enlaza a los dos. Accent **`accent-2`**
(verde: el «hecha» de la app; los otros cuatro accents ya los usan las demás páginas del rail). JSON-LD
`TechArticle` como `/cli` y `/ai`. Anclas: `#what` `#send` `#agents` `#cli` `#limits`. Enlazada desde el CTA
de `#agents` de la landing, el footer de la landing (columna Docs) y el de DocsShell, el rail de docs y el
párrafo de intro de `/cli#agent-tasks` (placeholder `%AGENTS_URL%` que rellena `CliPage.astro`).

| Sección | Documenta | Sincronizar si cambia |
|---|---|---|
| `#what` | Qué es (encargar una tarea de la checklist; el agente empieza, informa y entrega escribiendo en la nota) + que todo es Markdown (línea `- [ ]`, marcador `🤖id:estado`, `agent.md`). Clip `agent-tasks` del mosaico (`FeatureClip` con `dir="mosaic"`) + terminal con los archivos (tres líneas con marcador y un bloque de `agent.md` en el orden de `AGENT_META_KEYS`; literales sin traducir salvo el texto de las tareas y el informe) | `note-format.md` § «Tareas para agentes» (marcador, claves); clip = el del mosaico (si se regraba, vale para las dos) |
| `#send` | 5 pasos con las etiquetas de la app: *Enable agent tasks*; el robot *Hand to an agent* / *Send to an agent* sobre una selección; la barra junto al título con *Run* / *Copy prompt* (la carpeta del proyecto se pide la primera vez), *One after another* / *In parallel*; el informe; *When finished* → *Check it off* / *Leave for review*. Fila de estados (Queued → Running → Needs you → To review → Done, con el punto de color de cada uno) + Failed / No signal | `src/i18n/{en,es}/editor.ts` (`agentTask`: `queue`, `selection.label`, `run.label`, `copyPrompt`), `settings.ts` (`agents`: `enable`, `batch*`, `onFinish*`), `brain.ts` (`agents.states`) |
| `#agents` | Tabla *Run with*: Terminal (Claude Code, Codex CLI, Gemini CLI, OpenCode, comando propio) / Desktop app (Claude Desktop, Codex app, OpenCode app, enlace propio), nombres de `settings.agents.runChoices`; *Copy prompt* con cualquier agente que ejecute el CLI; modelo (Claude Code, Codex, Gemini CLI) y esfuerzo (Claude Code) | `AGENT_RUN_TERMINAL_CHOICES` / `AGENT_RUN_APP_CHOICES` (`src/lib/agentRun.ts`), `AGENT_MODEL_PRESETS` (`src/lib/agentTasks.ts`) |
| `#cli` | El agente informa con el CLI: terminal con `task start/report/ask/finish/fail`, qué deja cada uno en la tarea, requisitos CLI ≥ 2.18 y Node.js ≥ 18, CLI incluido en el instalador de Windows y el `.deb`; enlace a `/cli#agent-tasks` | `noteflow help task` + `install` de `cli.{en,es}.ts` |
| `#limits` | No en notas cifradas ni archivos vinculados; no trae agente propio; Store sin terminal (Run solo con app; Copy prompt siempre) y sin CLI («instala desde GitHub», como `settings.sync.cli.storeUnavailable`); Windows + terminal necesita Node.js ≥ 18; comando/enlace propio pide confirmación la primera vez y al cambiar; otro equipo = CLI allí con sync (GitHub o Cloud) | igual que la nota de límites de `/features#agent-tasks` (cambiar las dos a la vez) |

No cuenta (a propósito, como `/features`) «Run en otro equipo» (pedir a otro PC emparejado que ejecute la
tarea): cuando esa función salga en un release, valorar una línea en `#agents` o `#limits`.

### `/sticky-notes-linux` — «Sticky notes for Linux»: fuente de verdad **la skill `noteflow-features` (Ventana sticky, Startup settings, System tray), `electron/main.ts` y los artefactos de release**
Segunda página **de hueco SEO** (2026-12-09), tras `/agents`: responde la búsqueda «sticky notes for Linux» /
«notas adhesivas para Linux» (`<title>` y H1 con esas palabras delante). Corta; el detalle de la ventana se
queda en `/features#sticky`, a la que enlaza. **Fuera del rail** (como las legales): el rail mantiene sus
cinco rayitas; se enlaza solo desde los pies (lista `guidePages` de `DocsShell.astro`, clave
`footer.stickyLinux` de `common.{en,es}.ts`) y la columna Docs del pie de la landing
(`t.download.footer.stickyLinuxDocs`). Accent **`orange`** (el de `/features`: es una subpágina de su
`#sticky`). JSON-LD `TechArticle` con `operatingSystem: 'Linux'`. Dicts `sticky-linux.{en,es}.ts`,
componente `StickyLinuxPage.astro`. Reutiliza el clip `clips/windows` y `StickyMock` de `/features#sticky`.
Anclas: `#what` `#use` `#wayland` `#install` `#limits`. Las páginas de hueco van **una cada vez y solo si
la anterior funciona** (la siguiente candidata: «Google Keep en el escritorio»).

| Sección | Documenta | Sincronizar si cambia |
|---|---|---|
| `#what` | La sticky es la misma nota (mismo archivo en `~/.local/share/noteflow-notes`, en directo con la ventana principal, legible por el CLI) + clip `windows` \| `StickyMock` | skill (Ventana sticky); ruta por defecto (igual que la FAQ) |
| `#use` | 4 pasos con las etiquetas de la app: `Ctrl+S`/`Ctrl+G`/*Open as Sticky Note*; plegar a píldora (se recuerda dónde), chincheta *Always on top*; cambiar de sección; *Settings → Startup* (*Launch on system startup* + *Open as sticky at startup*), vuelve plegada si se dejó plegada | `src/i18n/{en,es}/{noteMenu,sticky,settings}.ts` |
| `#wayland` | Funciona en Wayland (GNOME, KDE) y X11; por defecto va por XWayland (comprobado por el usuario en Wayland, 2026-12-09). Wayland nativo forzado (`--ozone-platform=wayland` / `ELECTRON_OZONE_PLATFORM_HINT`): arrastre del sistema en la cabecera, botones siempre visibles, la píldora no se arrastra | `needsSystemDrag` (`electron/main.ts`), `patterns.md` § sticky |
| `#install` | `.deb` (Debian/Ubuntu/Mint, incluye el CLI, se actualiza desde la app) y AppImage (resto de distros, se actualiza en su sitio), x86_64; terminal genérico con comodines; enlace a `/#get` y a `/cli#install`; sync GitHub/Cloud | `release.md` (artefactos), README, FAQ de la landing |
| `#limits` | Sin Snap/Flatpak/ARM; Arch → AppImage (el `PKGBUILD` no funciona); bandeja en GNOME sin AppIndicator; cifradas en solo lectura y no al arrancar | README (PKGBUILD), skill |

### `/pricing` — fuente de verdad: **`.agents/context/monetization.md`** (§§ visión / 3 / 4)
Anclas: `#free` `#plans` `#ai` `#cloud` `#compare` `#privacy`. Accent **pink**. Mensaje central:
todo lo esencial es gratis y lo seguirá siendo; los planes compran comodidad, no capacidad (ambas
capacidades se autogestionan gratis: IA con Ollama/key propia, nube con GitHub Sync). Desde
2026-07 la página **SÍ publica las cifras de precio** (fuente de verdad: monetization.md § visión
"Precios"; el checkout de Lemon Squeezy sigue mostrando el precio final autoritativo).

| Sección | Documenta | Sincronizar si cambia |
|---|---|---|
| `#free` | Lo gratis (editor, Cerebro local, IA con key propia/Ollama, cifrado, GitHub Sync, CLI) + callout "los planes suman, no sustituyen" | monetization.md § visión |
| `#plans` | Grid de 3 cards de precio: AI €5.99/mes · €49.99/año, Cloud €3.99/mes · €39.99/año, Bundle €7.99/mes · €79.99/año (badge "Best value") + alta desde la app + MoR Lemon Squeezy; **precios con IVA incluido** (tax-inclusive pricing activado en Lemon Squeezy; LSSI art. 10.1.f — lo dicen la nota bajo las cards, los bullets de `#ai`/`#cloud` y la sección 3 de `/terms`); las cifras van también al JSON-LD (`offers`, con `valueAddedTaxIncluded: true`) | monetization.md § visión "Precios" (y `src/lib/subscriptionPlans.ts`) |
| `#ai` | Plan NoteFlow AI: **modelos curados literales** en dos bloques — "del día a día" (deepseek-v4.1-flash-1017 —recomendado—, gpt-6-luna, claude-haiku-5.5, mimo-v2.6-pro) y "avanzado" (gpt-6.2-sol, que gasta la asignación ~14× más rápido) —, **asignación mensual medida por el coste real de cada petición** (sin cifra de tokens ni multiplicadores: no publicar el presupuesto en USD), mensual/anual con **€5.99/mes o €49.99/año** en el bullet, alta vía Settings → Subscription → Subscribe (checkout Lemon Squeezy) | monetization.md § 3 "Cuota por coste" (catálogo vivo = tabla `ai_models`, catálogo actual = 0013 + los cambios de `supabase/migrations/0019_ai_models_gpt6.sql` — añadir una fila NO actualiza la web: revisar esta lista a mano; el "≈14×" sale del `cost_index` de GET /models) + § visión "Precios" |
| `#cloud` | Plan NoteFlow Cloud marcado **"Available now"**: sync automática, cifrado **dual** (managed por defecto + E2EE opt-in), **historial de versiones de cada sección** (30 días, comparar y restaurar en la app; guarda antes el texto actual), bullet con **€3.99/mes o €39.99/año**; se activa sola al pagar y al iniciar sesión con el plan (igual que NoteFlow AI en `#ai`); GitHub Sync sigue gratis | monetization.md § 4 (badge activo, no `--soon`; + § visión "Precios" |
| `#compare` | Tabla gestionado vs autogestionado (IA, setup, sync, **historial de versiones** —Cloud: por sección, en la app, 30 días, restaurable; GitHub Sync: el historial de Git del repo, en GitHub—, "todo lo demás gratis") | monetization.md §§ 3-4 (y § visión, "Ventajas de Cloud") |
| `#privacy` | RAG local, al proxy viaja lo mismo que con key propia, `aiHidden`/cifradas nunca salen, IA gestionada ≠ nube de notas | monetization.md § 3 "Privacidad" + `/ai#privacy` |

### `/privacy`, `/terms` y `/legal-notice` — texto legal canónico (el EN es la fuente; el ES es traducción fiel)
Los hechos que citan (Supabase/Lemon Squeezy/OpenRouter como proveedores, permisos y funciones de la
app de Android (`noteflow-mobile/app.json`), qué borra el borrado de cuenta y los plazos (inmediato en
las apps, 30 días por email, logs ≤ 90 días), Lemon Squeezy como MoR,
asignación mensual de IA medida por el coste de cómputo de cada petición (sin cifra publicada), datos de medición por petición de la IA gestionada (`/privacy`: usuario, modelo, tokens, coste según OpenRouter, id de generación y fecha — espejo de las columnas de `usage_events`), E2EE de Cloud sin reset de passphrase, edad mínima 14, licencia del código,
contacto yago.igle@gmail.com, fecha "Last updated") deben seguir siendo ciertos: **si cambia un proveedor, la cuota, el flujo de
pagos o la arquitectura E2EE, hay que revisar ambos textos y actualizar la fecha**. Cambios de
redacción legal son deliberados — no "mejorar" el texto de pasada. La app enlaza a estas páginas
desde el sign-in (AccountPanel), así que las URLs `/{es/}privacy` y `/{es/}terms` no deben moverse.

**Licencia:** el `LICENSE` del repo es **GPL-3.0-or-later** desde el commit `71a0995` (antes
FSL-1.1). README, `package.json`, `/legal-notice` y `/terms` (meta, summary y §1, corregidos el
2026-10-19; antes decían "source-available"/FSL-1.1) citan la GPL. Si la licencia vuelve a cambiar,
revisar esos textos y su fecha.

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
