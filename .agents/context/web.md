# Web de NoteFlow (sitio Astro en `docs/`)

- [Mapa del sitio](#mapa-del-sitio)
- [Páginas legales](#páginas-legales)
- [Arquitectura](#arquitectura)
- [Fondo "cerebro tech" (`public/brain/`)](#fondo-cerebro-tech-publicbrain)
- [Notas publicadas](#notas-publicadas)
- [Notas compartidas](#notas-compartidas)
- [Permiso para una app de IA](#permiso-para-una-app-de-ia)
- [Reglas y gotchas](#reglas-y-gotchas)
- [Checklist al cerrar una feature de la app](#checklist-al-cerrar-una-feature-de-la-app)
- [Añadir una página de docs nueva (patrón)](#añadir-una-página-de-docs-nueva-patrón)

Sitio de marketing + documentación pública. **Proyecto Astro independiente** dentro del repo
(`docs/package.json` propio); las rutas de este fichero son relativas a `docs/`. URL:
https://yagoidz.dev/noteflow/. Lo despliega el workflow `pages.yml` en cada push a `main` que toque
`docs/**`, `cli/noteflow.js` (la página `/cli` imprime su versión) o el propio `pages.yml`; publica
`docs/dist`, la carpeta no se sirve en crudo. `yagoid.github.io/noteflow` redirige ahí: la app, el README y
los correos de Supabase aún enlazan esa dirección, así que la redirección no se puede perder.

Qué contenido publica cada página y de qué fuente de verdad bebe, para actualizarla cuando cambie la
app: `.agents/context/web/inventory.md`.

```bash
cd docs
npm run dev          # http://localhost:4321/noteflow/
npm run build        # → docs/dist/
npm run check        # astro check (0 errores es lo esperado)
npm run brain        # regenera la lógica del cerebro 3D desde la app (§ "Fondo cerebro tech")
npm run brain:check  # falla si esa lógica está desfasada respecto a la app
npm run notes        # regenera la copia del renderer Markdown de la app (§ "Notas publicadas")
npm run notes:check  # falla si esa copia está desfasada respecto a la app
npm run publish-note -- "<título>" …   # publica o republica una nota (inventario § "/notes")
```

## Mapa del sitio

Cada página EN tiene su espejo ES bajo `/es/` con el **mismo slug** (salvo las notas publicadas, donde
cada idioma tiene su slug). Componentes en
`src/components/docs/<X>Page.astro` (la landing, en `src/components/Home.astro`); prosa en
`src/i18n/docs/<página>.{en,es}.ts` (la landing, en `src/i18n/{en,es}.ts`).

| Ruta | Qué es | Notas |
|---|---|---|
| `/` | Landing one-pager | `Home.astro` + `AgentsSection.astro` + `FaqSection.astro` |
| `/cli` | Doc completa del CLI | datos estructurales en `src/data/cli.ts` |
| `/ai` | Internals de la IA | |
| `/features` | Detalles de producto | |
| `/agents` | Página SEO «Notes app for AI agents» | |
| `/claude` | Ayuda del conector para Claude: conectar, ejemplos, problemas | fuera del rail |
| `/sticky-notes-linux` | Página SEO «Sticky notes for Linux» | fuera del rail |
| `/pricing` | Precios: gratis y NoteFlow Cloud | |
| `/privacy`, `/terms`, `/delete-account` | Texto legal | § "Páginas legales" |
| `/legal-notice` | Aviso legal LSSI-CE art. 10 | gateada por los datos del titular |
| `/share` | Adonde lleva un enlace para invitar a una nota compartida | § "Notas compartidas"; sin `Base` |
| `/notes/<slug>`, `/es/notes/<slug>` | Notas publicadas, con el aspecto del editor | § "Notas publicadas"; un slug por idioma; `/notes` abre la más reciente de su idioma |

Extras servidos desde `public/`: `cli.html` (redirect legacy → `/cli`), `mobile-privacy-policy.html`
(redirect → `/privacy/#android`), `screenshots/`, `video/` (demo general), `mosaic/` (clips del mosaico
de la landing), `clips/` (clips de `/features`), `brain/*.js`.

## Páginas legales

Van **fuera del rail**: solo se enlazan desde los footers (landing y footer slim de `DocsShell.astro`);
`/delete-account` ni eso (la enlazan `/privacy#deletion` y la Play Console, que la exige como URL
registrada). Comparten renderer (`LegalPage.astro`) y la forma `LegalContent` de
`src/i18n/docs/legal.ts` (aquí el ES se tipa contra la interfaz, no contra `typeof xEn`). Placeholders
que `LegalPage.astro` rellena con URLs del locale: `%PRIVACY_URL%`, `%TERMS_URL%`, `%LEGAL_NOTICE_URL%`,
`%DELETE_ACCOUNT_URL%`.

Enlaces desde fuera que **no se deben romper**:

- La app enlaza `/{es/}privacy` y `/{es/}terms` desde la línea de aceptación del sign-in
  (`src/components/Settings/AccountPanel.tsx` del repo, URLs absolutas) y `/privacy#feedback` desde el
  formulario de feedback de Ajustes → About (`FeedbackSection.tsx`). Esas URLs no se mueven.
- Ids de `/privacy` que no se renombran: `feedback` (escritorio), `deletion` (desde `/delete-account`) y
  `android` (destino de `mobile-privacy-policy.html`, la URL antigua de la ficha de Play). La política
  única cubre escritorio y app de Android.

**Ruta de borrado de cuenta.** La ruta dentro de la app que citan `/privacy#deletion` y `/delete-account`
debe coincidir con las etiquetas de `src/i18n/{en,es}/settings.ts` del repo (`settings.nav.account` +
`settings.account.deleteAccount`) y, para el móvil, con `noteflow-mobile/src/i18n/{en,es}/settings.ts`.
**Desfase abierto:** en el escritorio la sección se llama **Account / Cuenta** y se paga desde el detalle
de cada plan ("Continue to payment"), pero la parte de escritorio de `/delete-account`
(`src/i18n/docs/delete-account.{en,es}.ts`) y `/pricing` (`pricing.{en,es}.ts`) aún dicen "Settings →
Subscription" y "→ Subscribe". Se corrige con el próximo release de escritorio, sin esperar al móvil; lo
que la web atribuye al móvil sigue la etiqueta del móvil ("Subscription / Suscripción"). Lo que dicen
que se borra o se conserva sigue a `supabase/functions/delete-account` (ver
`.agents/context/monetization/account.md` § "Borrado de cuenta").

**`/legal-notice` está gateada por los datos del titular.** Nombre, NIF y domicilio viven una sola vez en
`src/i18n/docs/legal-notice.owner.ts` (`OWNER`). Mientras alguno esté vacío o contenga `[[`/`]]`,
`legalNoticeReady` es `false`: las rutas `src/pages/{,es/}legal-notice/[...path].astro` (rest route para
poder devolver `[]` en `getStaticPaths`) no generan la página, los footers ocultan el enlace y el build
emite un `console.warn`. No se lanza un Error a propósito: `pages.yml` despliega en cada push y un build
roto bloquearía toda la web. La misma condición decide el párrafo del responsable del tratamiento en la
sección 1 de `/privacy`: con datos nombra al titular y enlaza al aviso legal; sin ellos dice solo "el
desarrollador independiente que opera NoteFlow" + email, sin enlace (nunca hay enlaces rotos).

## Arquitectura

- **`src/layouts/Base.astro`:** head único (SEO con props `title/description/image/jsonLd/noindex` y
  `path` para los hreflang; `jsonLd` acepta un objeto o un array), fuentes, anti-flash de tema
  (`localStorage['noteflow:web-theme']` + `data-theme` en `<html>`), carga del cerebro, GA gateado por
  consentimiento (gotcha 8). **Tema sin preferencia guardada** (prop `defaultTheme`): oscuro en el sitio y
  claro en las notas publicadas y sus redirecciones, para que quien recibe el enlace de un post lo lea en
  claro; la preferencia guardada es una sola y manda en todo el sitio. **Cambio de tema:** un listener de clic en fase de captura repite el clic de
  cualquier `[data-theme-toggle]` dentro de `document.startViewTransition` (fundido de toda la página,
  canvases incluidos, sin parpadeo del cerebro); sin la API, transición CSS de colores; nada con
  `prefers-reduced-motion`. Un toggle nuevo solo tiene que llevar `data-theme-toggle`.
- **`src/layouts/DocsShell.astro`:** shell de las páginas de docs y las legales: fondo `<nf-netbg>`, rail,
  switch de idioma (→ espejo de la misma página) y de tema, header, grid contenido + TOC con scroll-spy,
  footer slim, copy-to-clipboard. Las páginas "off-rail" (legales, `/claude`, `/sticky-notes-linux`) no marcan
  ninguna rayita. Un clic en el TOC fija el resaltado en su destino hasta que acaba el scroll suave
  (`scrollend`), para que dos secciones en la misma franja no se lo quiten.
- **Rail** (`src/components/Rail.astro`, CSS en `brain-site.css` § Rail; mismo markup en la landing y en
  docs). Diseño «C · Trazos», elegido por el usuario entre varios prototipos: una regla vertical de
  rayitas sin cromo de barra; cada sección/página es una rayita y la actual se alarga en el color de su
  sección. **Invariante:** el `<nav>` es `pointer-events: none` y nada del rail con `pointer-events:
  auto` pasa de x = 80 px salvo las etiquetas visibles; así el contenido junto al rail sigue siendo
  clicable. No ensanchar la franja de hover: se tragaba los clics del contenido. La columna de escritorio
  mide 80 px (`[data-root] { padding-left: 80px }`). Motivo: con menos, las etiquetas pisarían el copy.
- **Estilos:** `src/styles/brain-site.css` = tokens del design system "The Brain" (dark en `:root`, light
  en `[data-theme="light"]`) + `src/styles/docs.css` = layout de las páginas de docs. Los estilos propios
  de cada página van en su componente (`<style is:global>`, patrón de `Home.astro`).
- **i18n:** `src/i18n/{en,es}.ts` (landing) y `src/i18n/docs/<página>.{en,es}.ts` (docs). El `.en.ts`
  define la forma (`type X = typeof xEn`) y el `.es.ts` la satisface, así TypeScript fuerza el sync de
  claves (las legales usan `LegalContent`). Getter por página en `src/i18n/docs/<página>.ts`.
- **Componentes de docs** (`src/components/docs/`): `Term.astro` (marco terminal), `StickyMock.astro`,
  `FeatureClip.astro` (clip en bucle, carga perezosa con IntersectionObserver, botón pausa/play por WCAG
  2.2.2, sin autoplay con `prefers-reduced-motion`) y las `XPage.astro`. Wrappers finos en
  `src/pages/{x,es/x}.astro`.
- **Legacy muerto (no usar, no imitar):** `src/components/{Nav,ChatMock,BrainGlyph,Pillar,Terminal,
  ScreenshotFrame}.astro`, `src/components/ThemeToggle.tsx`, `src/styles/{tokens,global}.css` y los
  ficheros de la raíz de `docs/` (`index.html`, `style.css`, `main.js`, `cli.html`,
  `mobile-privacy-policy.html`, `sitemap.xml`, `robots.txt`): no se publican (solo se despliega
  `docs/dist`). Valen el sitemap que genera `@astrojs/sitemap` (`sitemap-index.xml`, con hreflang) y
  `public/robots.txt`.

## Fondo "cerebro tech" (`public/brain/`)

Web components vanilla: `<nf-netbg>` (malla 2D de fondo) y `<noteflow-brain>` (el **cerebro 3D de la
app**, solo en la home: hero, panel `#brain` y pie `#get`). `nf-load.js` carga three **r128** (build
global por unpkg) + el postprocesado y, en orden, `nf-mesh.js` → `nf-graph.js` → `nf-brain.js`. Lo que se
ve lo pintan solo esos `.js` servidos; nada de `src/brain/` se importa desde una página. Atributos,
métodos y evento de `<noteflow-brain>`: cabecera de `public/brain/nf-brain.js`.

- **Generado, no editar a mano:** `nf-mesh.js` y `nf-graph.js`. Los produce `npm run brain`
  (`scripts/build-brain.mjs`): copia los módulos puros de la app (`src/components/Brain/{brainMesh,
  assignVertices,brainData,brainBuffers,brainLook,brainShaders}.ts` del repo) a `src/brain/` reescribiendo
  solo sus imports relativos (`toWebCopy` en `scripts/brain-sync.mjs`, que rechaza imports de paquetes,
  `import()` y `require()`), y empaqueta `src/brain/nf-{mesh,graph}.entry.ts` con esbuild (IIFE, sin
  minificar: la malla es coma flotante cuya huella fijan los tests de la app).
- **Tres guardas contra divergir:** `npm run brain:check`; `pages.yml` lo ejecuta antes del build (no
  publica un cerebro desfasado); y el test de la app `tests/components/brainWebSync.test.ts` compara las
  copias con la app con el mismo `toWebCopy`, así que `npm test` del repo falla al cambiar un módulo del
  cerebro con el aviso "run `npm --prefix docs run brain`" (los bundles los cubre `brain:check`).
- **esbuild fijado** como devDependency exacta, para que la salida no dependa de la versión que arrastren
  astro/vite. Al subirlo, regenerar.
- **Propio de la web, a mano** (`src/brain/`, tipado por `astro check`): `graph.ts` (tipos, espejo de los
  de `useBrainGraph.ts` de la app), `sampleGraph.ts` (grafo de ejemplo, un color de grupo por token
  `--brain-*`; **sus ids de nota los cita el mock de chat de `Home.astro`** (`cites`, `NAV_BRAIN`): no
  renombrarlos), `palette.ts` y las dos entradas `nf-*.entry.ts`.
- **`nf-brain.js` es un port a mano** de `BrainScene.tsx` de la app contra r128. Diferencias obligadas
  por r128: el blend del bloom se apaga con `materialCopy.visible = false` (en 0.169 es
  `blendMaterial`); sin `outputColorSpace` ni destino half-float (r128 ya es lineal y su composer es de 8
  bits, que es lo que emula la app); sin `forceSinglePass`; el auto-giro de OrbitControls se escala por
  `dt` (r128 gira un ángulo fijo por `update()`); en WebGL1 el `textureLod` del GRADE pasa a `texture2D`.
  **Si cambia `BrainScene.tsx`, portarlo aquí a mano; si cambian los módulos puros, `npm run brain`.** En
  ambos casos, subir los `?v=` de `nf-load.js` (gotcha 7).
- Malla, grafo colocado, fibras y detección de WebGL por software se calculan una vez por página y los
  comparten las tres instancias. Cada instancia tiene un solo renderer en toda su vida (el cambio de tema
  reconstruye la escena, no el contexto).

## Notas publicadas

`/notes/<slug>` y `/es/notes/<slug>`: una nota de NoteFlow como página de lectura (solo se pueden marcar sus casillas) dentro de la ventana
de la app a pantalla completa (`src/layouts/NoteShell.astro` sobre `Base`, sin rail ni `DocsShell`). Cada
interfaz muestra cada post en su idioma (§ "Dos idiomas, una dirección por idioma"). `/notes` y
`/es/notes` redirigen a la más reciente de su lista (noindex, fuera del sitemap). Enlace en los pies
(landing y docs), sin rayita en el rail. Cómo publicar, republicar o traducir:
`.agents/context/web/inventory.md` § "`/notes`".

**Para qué sirve:** blog personal del propietario y recursos que se comparten con un enlace (guías,
planes); cada post es además escaparate de la app (botón de descarga y tarjeta final con camino «con
NoteFlow» y «sin instalar nada»). Al publicar un post nuevo, adapta la tarjeta a lo que el lector haría
con él (`--cta-*`). Decisión, motivo y descartes: `.agents/decisions/web-published-notes.md`.

- **Contenido:** `src/content/notes/<slug>/` = copia de la carpeta v2 de la nota (la escribe
  `scripts/publish-note.mjs`) + `publish.json`. Lo lee `src/notes/load.ts` en el build con `fs`; la ruta
  llega como `__NOTES_DIR__` (`vite.define` de `astro.config.mjs`) porque en un chunk empaquetado
  `import.meta.url` ya no es el fuente. `src/content.config.ts` declara `notes` con un loader vacío: sin
  él Astro genera una colección de esos `.md` y avisa de que está obsoleto. La variable de entorno
  `NOTES_CONTENT_DIR` apunta el build a otra carpeta de posts (posts de prueba, con `--outDir` para no
  pisar `dist`).
- **Renderer copiado de la app:** `src/notes/lib/` es `src/lib/markdownHtml.ts` del repo y sus módulos
  puros (`markdownInline`, `kanban`, `tableWidth`, `drawing/drawingBlock`, `agentTasks`), más los del
  sidebar (`sectionMap`, `sectionLine`, `sectionPeek`, `flip`, `sidebarGuides`), copiados por
  `npm run notes` (`scripts/notes-sync.mjs`, con el mismo `rewriteCopy` de `scripts/web-copy.mjs` que el
  cerebro: rechaza paquetes, `import()` y `require()`). `htmlFromMarkdown` corre en Node sin DOM; solo
  `htmlToMarkdown` usa `DOMParser` y la web no lo llama. **Tres guardas:** `notes:check`, el paso de
  `pages.yml` y el test del repo `tests/components/notesWebSync.test.ts`. `pages.yml` no se dispara con
  cambios en `src/lib/`: quien avisa de una copia desfasada es `npm test` del repo. Un import relativo
  nuevo en esos módulos se añade a `IMPORTS` de `notes-sync.mjs` (el error lo dice).
- **CSS del editor, copiado a mano y sin guarda:** `src/styles/notes-editor.css` es un subconjunto de
  `src/index.css` del repo (prosa, listas, tareas en el layout estático de `.note-preview`, tablas,
  relaciones, kanban estático, riel de progreso de las checklists) y `src/notes/theme.ts` copia los valores de `noteflow-dark` y
  `noteflow-light` de `src/lib/themes.ts`. Comprobarlo sería caro: si cambia el aspecto del editor o esos
  temas, portarlo aquí. Las variables de la app (`--accent`, `--text`…) viven solo en `.nfn`, porque la
  web usa algunos de esos nombres con otros valores. Fuentes como en la app por defecto: Inter en el texto
  y en el marco (la fuente del editor, `DEFAULT_FONT`, y la del tema NoteFlow Dark); JetBrains Mono en el
  código, el prompt de la tarjeta y lo que la app pinta en mono.
- **Todas las secciones van en el HTML** (Google las indexa); el script muestra una según el hash y, sin
  JS, se ven seguidas y las pestañas son anclas (`html.nfn-js` marca que hay JS). Anclas públicas:
  `#<sección>` y `#<sección>--<encabezado>`, slugs del nombre (un slug nunca lleva `--`). Renombrar una
  sección o un encabezado cambia su ancla y rompe los enlaces ya compartidos. Las anclas de una
  traducción son las de sus nombres traducidos.
- **«Descargar esta nota» (en la tarjeta final; junto al título solo va «Markdown») baja `/notes/<slug>.noteflow`**, no un `.zip`: es la exportación v2 de la app
  (`{ version: 2, app, notes: [{ dir, files }] }`) y la lee Ajustes → Datos → Importar notas → Archivo
  NoteFlow con sus secciones. Motivo: el importador «Carpeta Markdown» haría una nota de cada sección. Ese
  importador solo escribe texto, así que las imágenes relativas van como data URI (en la página también).
- **Lo que no es interactivo:** las relaciones a secciones publicadas pasan a enlaces y las
  demás a texto; un dibujo (Excalidraw o Mermaid) es un aviso «ábrela en NoteFlow» (Mermaid conserva su
  código plegado); el kanban, columnas estáticas que se desplazan (sus casillas siguen `disabled`).
- **Casillas marcables (`src/notes/checklists.ts`):** el loader las escribe `disabled` (sin JS no se
  tocan) y el script las activa. Lo marcado vive solo en el `localStorage` del lector, una clave por post y
  sección y solo mientras difiere de lo publicado; la clave lleva una firma de las tareas (textos y estado
  publicado) y se descarta si se republica con otras. El `.md` y el `.noteflow` no cambian. Marcar una
  tarea marca sus subtareas y desmarcarla no las toca, como en la app. «Restablecer casillas» sale en la
  línea de fecha y grupo solo cuando algo difiere, y vuelve todo el post a lo publicado.
- **Riel de progreso:** el de la app (`TaskProgress.ts`): mismo DOM y CSS, en cada checklist hija directa
  de la sección con ≥ 2 tareas. Sus números y textos son `src/notes/taskProgress.ts`, un **port a mano**
  (el módulo de la app recibe un documento ProseMirror y no se puede copiar); el test del repo
  `notesWebSync.test.ts` comprueba que responde igual. La CI solo instala las dependencias de la raíz: el
  TS de `docs/` que importe un test no puede tirar de los paquetes del sitio, y `vitest.config.ts` lo
  transpila sin leer `docs/tsconfig.json` (hereda de `astro`). El hueco se mide desde `.nfn-main`: en móvil y en
  anchos donde no cabe se oculta, igual que en la app.
- **Sidebar como la app:** cabeceras de grupo `.sbg-*` (pegajosas en el scroller `.nfn-side-in`, con el
  título de la nota abierta junto al nombre si el grupo está plegado), plegado con la animación de
  `.sbg-body` y el cursor de la guía (`src/notes/groupGuides.ts`, geometría de `sidebarGuides`). Cada nota
  es el ítem de la app (`NoteRow` + `NoteSectionMap`, CSS `.nsm-*` portado): la abierta con sus celdas en
  dos filas y «+N» (`src/notes/sidebarMap.ts`); las demás, con la línea y el despliegue a la derecha
  (`src/notes/sidebarRows.ts`). El motor del despliegue (`sectionPeekEngine.ts`), el movimiento al
  cambiar de nota (`noteSwitch.ts`, de `NoteSectionFlip.tsx`) y el peek de grupo (`groupPeek.ts`) son
  **ports a mano**; el test del repo compara sus tiempos y las funciones puras del peek de grupo.
- **Navegación sin recarga entre posts** (`src/notes/shell.ts`): un clic izquierdo sin modificadores en
  un enlace a otro post del mismo idioma de interfaz (filas, segmentos, celdas, peek de grupo, búsqueda,
  enlaces de la prosa) descarga su página y trae su `<head>`, el contenido de `.nfn-main`, el JSON
  `[data-nfn-i18n]`, el enlace de idioma y **solo las dos filas que cambian**; el sidebar no se
  sustituye y conserva su scroll y su estado. Cualquier sorpresa (red, estado HTTP, marcado de otro build:
  se comprueba todo antes de tocar nada) cae a una carga normal. Invariantes:
  - Lo que vive dentro de `.nfn-main` se inicia por post en `src/notes/post.ts` y se destruye al salir;
    lo que no (sidebar, buscador, tema, listeners de ventana) se inicia una vez. Un listener nuevo va
    con lo que vive lo mismo que él: si no, queda atado a elementos que ya no existen o se duplica.
  - Medir, mutar (incluido el tope de 2 filas, síncrono) y animar van en la misma tarea, sin pintar en
    medio, como `FlipScope`/`RowShiftFlip`. Las celdas de un despliegue **encima de la línea** se miden en
    el clic (en captura: el propio clic lo cierra).
  - Atrás/adelante repiten el cambio; el scroll de cada entrada va en `history.state` (`nfnY`) y desde el
    primer cambio `scrollRestoration` es `manual`. Los `replaceState` del post conservan `history.state`.
  - **GA no necesita nada:** la medición mejorada de GA4 cuenta los cambios de historial como páginas
    vistas. No añadir un `page_view` a mano (contaría doble).
- **Estado local del lector (`localStorage`):** los grupos plegados (por nombre) y el sidebar oculto en
  escritorio se aplican con scripts en línea antes del primer pintado, sin animación.
- **Peek de grupo plegado:** el de la app sin carpetas, sin menú contextual y **sin despliegue de
  secciones dentro** (las filas solo muestran su línea; un segmento abre su sección).
- **Ocultar el sidebar (solo > 860 px):** botón junto al buscador y `Ctrl/Cmd+'` (detección de tecla de
  `App.tsx`); la columna pasa a 0 en 220 ms con el contenido a su ancho y recortado. En móvil sigue el
  panel deslizante.
- **Lo que la web añade al ítem:** el despliegue de la app no se alcanza con teclado; aquí va justo
  después de la fila en el DOM, así que el foco de teclado en la fila lo abre, Tab entra en sus celdas y
  Escape vuelve a la fila. En táctil no hay despliegue ni peek de grupo, y tocar la fila abre la nota (los
  segmentos no capturan el toque). Sin JS, la fila es un enlace y el despliegue no existe.
- **La nota en Markdown para agentes:** `/notes/<slug>.md` (uno por carpeta de post, como el `.noteflow`;
  siempre bajo `/notes/`, también el de un post en español) es la nota
  entera en un fichero: cabecera en el idioma del post (título, URL de su página, fechas y una nota para
  agentes: es una copia, sin NoteFlow se guarda como copia local y lo que diga de las tareas de NoteFlow o
  del CLI no aplica) y las secciones en orden separadas por `---`; una sección que no empieza por
  encabezado lleva `# <nombre>`. La página lo enlaza («Markdown», junto al título), lo declara
  con `<link rel="alternate" type="text/markdown">` (prop `alternates` de `Base`) y en el JSON-LD
  (`encoding`). El `Content-Type` del endpoint solo vale en `astro dev`: el build escribe un fichero y
  GitHub Pages sirve `.md` como `text/markdown; charset=utf-8` por la extensión (`astro preview`, sin
  charset). Es la URL que reciben los agentes: no renombrar el slug de un post publicado.
- **Tarjeta final** (después de la sección activa, la misma en todas), en el idioma del post, con dos
  pestañas (tabs WAI: flechas, Inicio y Fin; sin JS se ven seguidas con su rótulo): «Con NoteFlow»
  (por defecto: «Descargar NoteFlow» → `#get` de la landing del idioma de la interfaz, «Descargar esta
  nota» y el prompt del post si lo tiene) y «Sin instalar nada» (un prompt que pasa la URL del `.md` al
  agente, con «Copiar prompt» como acción principal, y una invitación pequeña a la app). Un post puede
  cambiar título, texto y los dos prompts (`cta` de `publish.json`; `{url}` en `webPrompt`).

### Dos idiomas, una dirección por idioma

Un post puede tener traducción: otra carpeta de post, con su slug, su `lang`, su `group`, su `cta` y su
propio `id` de nota, que nombra al original en `publish.json` (`translationOf`). Original y traducción
comparten ids y ficheros de sección en el mismo orden; los nombres de sección se traducen. Decisión y
motivo: `.agents/decisions/web-published-notes.md`.

- **Una sola regla de emparejado:** `scripts/note-translations.mjs`, que usan el build
  (`src/notes/load.ts`), el sitemap (`astro.config.mjs`) y `publish-note`. Si cambia, cambia para los
  tres; el test del repo `tests/components/notesWebTranslations.test.ts` la cubre.
- **Qué lista cada interfaz:** cada post una vez, en su idioma si tiene esa versión y, si no, en la
  única que hay (`getPosts(lang)`). De esa lista salen el sidebar, los grupos, el peek de grupo, la
  búsqueda (un `search.json` por interfaz), `/notes` y la navegación sin recarga. `getAllPosts()` es solo
  para lo que va por carpeta: el `.md` y el `.noteflow`.
- **Página real y redirección:** un post con traducción solo tiene página bajo la interfaz de su idioma.
  Su slug bajo la otra (`/notes/<slug español>/`, `/es/notes/<slug inglés>/`) es una redirección estática
  (`src/components/NoteRedirect.astro`) a ese mismo post en su idioma, con el hash, `noindex` y fuera del
  sitemap. Motivo: los enlaces ya compartidos sin `/es/` siguen abriendo lo que se compartió. Un post
  sin traducción tiene página real en las dos interfaces.
- **Cambio de idioma:** lleva al mismo post en la otra interfaz y a la sección equivalente, emparejada
  por id; los encabezados no se emparejan (su ancla es su texto) y una sección sin pareja abre el inicio.
- **Relaciones entre posts:** nombran un id de nota y cada versión tiene el suyo. Nombre la versión que
  nombre, el enlace va a la que muestra la interfaz, así que una traducción puede conservar los ids del
  original en sus enlaces.
- **Nada de esto rompe el build:** un `translationOf` que no se sostiene (post inexistente, mismo
  idioma, original ya traducido) se ignora y los dos posts quedan sueltos; secciones que no coinciden y
  posts sin traducción solo avisan (`[notes] …` en la salida del build). Motivo: el mismo de
  `/legal-notice`, un build roto bloquea toda la web.
- **SEO:** cada versión declara a la otra en sus `hreflang` (prop `localePaths` de `Base`, porque el
  espejo tiene otro slug), en el sitemap (`serialize`) y en el JSON-LD.
- **El estado local del lector no pasa de un idioma a otro:** las casillas van por slug y los grupos
  plegados por nombre de grupo.

## Notas compartidas

**Interruptor propio de la web:** `OPEN` en `src/lib/sharedNotes.ts`, cerrado. Es aparte del de la app y del servidor porque
fusionar en `main` despliega la web. Cerrado, solo se publica `/share`, que dice que aún no han salido. Vista previa abierta:
`WEB_SHARED_NOTES=1 npm run build`. No se abre hasta que haya una app publicada con la función.

**`/share` no usa `Base.astro`.** El enlace es `/share#<token>` y el token es la invitación.
`Base` carga Analytics y three.js desde unpkg: cualquier script de la página puede leer la dirección entera.

- Todo va en línea y su CSP solo admite su script (por hash) y el icono: sin conexiones ni terceros, y por eso con
  fuentes del sistema. El script es `src/share/page.js`; Astro lo inserta tal cual, y el hash se calcula en el build con LF.
- El token se lee de `location.hash` al copiar y no pasa por el DOM, el almacenamiento ni la consola. `referrer: no-referrer`
  también hace que `navigation.entries()` oculte esta dirección a la página siguiente, que sí lleva Analytics.
- `noindex` y fuera del sitemap. No `Disallow` en `robots.txt`: impediría leer el `noindex`.
- En Android, «Abrir en NoteFlow» navega a `intent://share#<token>#Intent;…`: Android corta por el último `#` y la app recibe
  `noteflow://share#<token>`. Lleva el paquete fijado para que otra app con ese esquema no se quede el token, y se construye al pulsar.
- No sabe el título ni quién invita. La forma del token es la de `readInvite()` de la app; si cambia allí, cambia aquí.
- El menú de «+» se abre con **clic derecho**: el clic normal crea una nota. Los textos lo dicen así.
- Los enlaces llevan siempre a la versión inglesa; «Español» conserva la invitación.

## Permiso para una app de IA

`/oauth/consent` es el paso de permiso del servidor OAuth de Supabase Auth: allí se configura su dirección, así que la
ruta no se mueve. Se configura con la barra final (`/oauth/consent/`), para que el hosting no redirija con la petición
en la dirección. Con `?authorization_id=` responde a una petición; sin él, enseña las apps conectadas para quitarlas,
y la propia página remite a esa dirección.

- **Encender el conector exige antes `/privacy` y `/terms` aprobadas por el propietario y publicadas:** con él, las
  notas sí pasan por el servidor de NoteFlow. Publicar esta página sin encenderlo no conecta nada.
- **Mismo aislamiento que `/share`** (sin `Base.astro`, sin terceros, script en línea por hash, `noindex`, fuera del
  sitemap), más `connect-src` a Supabase. Metida en un marco no enseña nada: `frame-ancestors` no vale en un `<meta>`.
- **Se decide por la dirección de vuelta, no por el cliente.** Cualquiera puede registrar un cliente llamado «Claude»:
  el nombre sale de la lista `APPS` (`src/oauth/logic.js`) y ni el nombre ni el logo que manda el cliente se enseñan. La
  excepción es la lista de apps conectadas, donde Supabase solo da ese nombre y la página lo avisa. Añadir una app exige
  su dirección documentada. Antes de navegar se comprueba que la respuesta va a la dirección enseñada.
- **Primero se comprueba para qué servidor es la petición** (RPC `oauth_authorization_resource`), y solo se sigue si es
  `/functions/v1/mcp`. Cualquier servidor MCP puede usar nuestro inicio de sesión: la dirección de vuelta sería la de
  Claude, y Claude le daría a él el token. Va antes de cargar la petición, porque cargarla puede aprobarla. Sin una
  respuesta clara no se sigue. Tampoco se puede rechazar en ese punto (habría que cargarla): caduca sola.
- **Leer o también editar lo elige el usuario aquí,** porque el permiso de Supabase no distingue: la elección se guarda aparte,
  con la RPC `set_connector_permission`. «Solo leer» viene marcado y también se guarda, por si esa app podía editar de antes.
  Primero se guarda y solo con un `true` literal se aprueba; al revés, un fallo dejaría en vigor la elección anterior.
- **En la lista de apps, qué puede hacer cada una llega después y puede faltar** (`connector_permissions`; sin fila, solo lee).
  Desconectar no puede depender de esa consulta, y ante una respuesta rara no se dice nada antes que un «Solo leer» falso.
- **La sesión solo vive en memoria** y se cierra en el servidor al responder o al salir. No crea cuentas. Por eso cambiar de
  idioma no sale de la página: el cuerpo en el otro idioma viene en un `<template>` y el script los intercambia sin repetir
  ninguna petición. Un estado visible nuevo hay que llevarlo también al otro cuerpo (`changeLanguage` en `src/oauth/page.js`).
- **Al cargar la petición, Supabase la ata a la cuenta** que inició sesión: otra cuenta ya no puede responderla. Por eso
  no se ofrece cambiar de cuenta en ese paso, sino rechazar y empezar de nuevo.
- **Si la cuenta ya había dado permiso a ese cliente**, Supabase lo aprueba al cargarla y devuelve la dirección con el
  código. La página pide un clic antes de ir, para que un enlace ajeno no conecte nada en silencio. Ahí no se puede elegir otra
  vez: sigue lo elegido entonces, y cambiarlo exige desconectar la app y volver a conectarla.
- `src/oauth/script.ts` une `logic.js` y `page.js` en un solo script: ninguno puede importar nada más. Las constantes de
  Supabase se repiten ahí porque `pages.yml` no se lanza al cambiar `electron/`; `tests/docs/oauthConsent.test.ts` vigila
  que coincidan con `electron/cloudConfig.ts`.

## Reglas y gotchas

1. **Base path `/noteflow`:** todo enlace o asset interno pasa por `href()`/`asset()` (`src/lib/url.ts`)
   o `getRelativeLocaleUrl` de `astro:i18n`. Nunca `href="/..."` a pelo.
2. **hreflang:** las páginas no-home deben pasar `path` a `Base` (vía `DocsShell` ya se hace) para que
   `/cli` ↔ `/es/cli` se declaren alternates mutuos. Si el espejo tiene otro slug (un post con
   traducción), además `localePaths`.
3. **`redirects` de Astro no aplica el `base` al destino** (y genera un *directorio* `x.html/`). Los
   redirects legacy son meta-refresh manuales en `public/cli.html` y `public/mobile-privacy-policy.html`
   con la URL fija: actualizarlos si se pasa a dominio propio.
4. **Dark/light:** todo color nuevo sale de las variables de `brain-site.css` (probar ambos temas).
   Animaciones siempre con `prefers-reduced-motion` respetado.
5. **UI de la web bilingüe completa:** cada string visible vive en el dict EN y el ES. Excepción
   deliberada: los **prompts literales** de `/ai` van en inglés en ambos idiomas (viven una vez en
   `ai.en.ts`; `ai.es.ts` los importa): son los prompts reales del código. **El ES se escribe como habla
   y busca la gente** (SEO): sin anglicismos que tengan palabra española de uso común («notas adhesivas»,
   «modo oscuro», «desde la terminal», «barra lateral», «al pasar el ratón», «en directo», «etiquetas»,
   «herramientas», «sincronización», «iniciar sesión», «por defecto», «opciones» para los *flags* en
   prosa). Al nombrar una acción o un panel de la app, su etiqueta real de `src/i18n/es/` del repo. Se
   mantienen los términos de desarrollador (Markdown, CLI, RAG, embeddings, prompt, API, kanban,
   frontmatter, commit/push/pull, repo, token…) y todo lo literal (código, comandos, `<kbd>`, mensajes
   del CLI, nombres de producto, anclas).
6. El sitio se publica solo al empujar a `main`; no publicar a medias (rail y footers enlazan entre sí
   todas las páginas).
7. **Cerebros three.js: coste, pausa y móvil** (requisito: no consumir más que el cerebro anterior).
   - Solo dibuja con el host en pantalla (IntersectionObserver) y la pestaña visible; la entrada desde el
     núcleo arranca la primera vez que cada instancia entra en pantalla, no al montarse. Cero asignaciones
     por fotograma. Lo que la página cambie con la instancia parada se recoge en el primer fotograma al
     volver.
   - `(pointer: coarse)` → pixelRatio ≤ 1,5 y sin UnrealBloom (`bloom` puede ser `null`).
   - `prefers-reduced-motion` → como en la app (sin auto-giro, impulsos, ondas ni entrada) y render bajo
     demanda: 0 rAF en reposo.
   - **Sin GPU** (WebGL por software, o un contexto con `failIfMajorPerformanceCaveat` que falla donde uno
     normal funciona; ahí cada fotograma cuesta cientos de ms) → modo `still`: los ambientales dibujan un
     único fotograma e ignoran `setHighlight`/`setThinking`/`setScroll`. Sin WebGL, el elemento se queda
     vacío.
   - **Scroll táctil:** los contenedores ambient llevan `pointer-events:none`. El interactivo lleva
     `touch-action:pan-y`, pero un gesto que empieza sobre el panel lo gira y no desplaza la página: las
     OrbitControls de r128 registran `touchstart` con `passive: false` y hacen `preventDefault()` (igual
     con la rueda: hace zoom).
   - Tras tocar `nf-mesh.js`/`nf-graph.js`/`nf-brain.js`, **subir el `?v=` de las tres entradas en
     `nf-load.js`** (cache-buster compartido). `nf-netbg.js` y `nf-load.js` van en `Base.astro` sin `?v=`
     y dependen del TTL HTTP normal.
8. **Consentimiento de cookies (GDPR/AEPD, opt-in por bloqueo):** GA **no** se carga hasta aceptar. No es
   Consent Mode v2: es bloqueo puro previo al consentimiento. Estado en
   `localStorage['noteflow:cookie-consent']` = `'granted' | 'denied'` (ausente = sin decidir). Todo vive en
   `Base.astro`: un script del `<head>` define `window.nfLoadGA()` (idempotente), carga GA si `'granted'`
   o marca `<html data-cookie-consent="pending">` (decidido en el head: sin parpadeo del banner). Botones
   Aceptar/Rechazar de **igual prominencia** (requisito AEPD); textos en `src/i18n/consent.ts`. Retirar el
   consentimiento: enlace "Cookies" en los footers con `data-cookie-settings`, que resetea el estado y
   reabre el banner en cualquier página.

## Checklist al cerrar una feature de la app

1. ¿Es visible para el usuario? → skill `noteflow-features` **y** revisar si toca alguna sección de
   `/features` o algún clip del mosaico de la landing (`#what`).
2. ¿Toca el CLI? → `noteflow help` (`cmdHelp`) con el detalle; `cli/noteflow-cli/SKILL.md` solo si
   cambia algo que el CLI no avisa (y con la misma versión que `CLI_VERSION`, regla de `AGENTS.md`);
   **y** `/cli` (`src/data/cli.ts` + prosa; la versión sale sola de `CLI_VERSION`).
3. ¿Toca IA (presets, tools, umbrales, prompts, cuestionario)? → `/ai`.
4. ¿Atajos o temas nuevos? → `/features#shortcuts` / `#personalize`.
5. ¿Toca las tareas con agentes (estados y sus palabras, marcador `🤖`, claves de `agent.md`)? → landing
   `#agents` (`AgentsSection.astro` + `t.agents`), `/features#agent-tasks` y `/agents`.
6. ¿Cambia la ruta por defecto de las notas, qué incluye cada instalador (CLI, Store), los planes, la
   licencia, las plataformas o los agentes de *Run*? → la FAQ de la landing (`t.faq`).
7. Verificar: `cd docs && npm run build` y revisar la página en dark y light, en EN y ES.

Qué fichero de la web toca cada cosa: `.agents/context/web/inventory.md`.

## Añadir una página de docs nueva (patrón)

1. Dicts `src/i18n/docs/x.{en,es}.ts` + getter `x.ts` (forma = `typeof xEn`).
2. Componente `src/components/docs/<X>Page.astro` sobre `DocsShell` (elegir `accent`, definir `toc`).
3. Wrappers `src/pages/<x>.astro` + `src/pages/es/<x>.astro`.
4. Rayita en el rail (`railPages` de `DocsShell.astro`) y footer + labels en `common.{en,es}.ts`, y añadir
   la clave al union `DocsPage` de `DocsShell.astro`. Las páginas fuera del rail (legales, `/claude`, páginas SEO
   como `/sticky-notes-linux`) están en `DocsPage` y en el footer (`guidePages` para las que no son legales) pero no en
   `railPages`.
5. Enlace desde la home si procede (footer/CTA, **sin `data-nav`**: el script de sinapsis de la home solo
   conoce sus secciones).
