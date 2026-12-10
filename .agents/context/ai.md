# NoteFlow — "El Cerebro" (índice semántico, vista cerebro, LLM/chat, segundo cerebro)

## Índice semántico local — "El Cerebro" Fases 1-2 (`electron/ai/`, `src/components/Brain/`)
Subsistema de IA **100% local/offline** que indexa cada **sección** de cada nota como un
**embedding** (vector). El índice es un **artefacto derivado y reconstruible** desde los `.md` (si
se borra, se regenera). Plan maestro "El Cerebro": Fase 1 (índice + panel "Related notes", hecha)
→ **Fase 2 (vista cerebro/grafo, hecha)** → **Fase 3 (panel IA: chat RAG + segundo cerebro, hecha)**
→ **Fase 4 (nube/monetización — ver
`.agents/context/monetization.md`)**. **Principio: un índice, tres
consumidores** (related ✅, grafo ✅, chat ✅).

- **3 procesos:** renderer (`aiStore` + `AiPanel/RelatedView`) → main (`aiIndex`, lifecycle +
  debounce + progreso) → **`utilityProcess`** (`aiWorker`, no bloquea el main).
- **Worker (`aiWorker.ts`):** embeddings con **Transformers.js** (`@huggingface/transformers`,
  runtime `onnxruntime-node` nativo, cuantización q8→fp32 fallback) + índice **SQLite**
  (`better-sqlite3`) con vectores (`sqlite-vec`, tabla `vec0`) y texto (`FTS5`). **Las notas
  cifradas se omiten** (no entra texto plano al índice).
- **Secciones ocultas a la IA (`NoteSection.aiHidden`):** flag por sección (frontmatter, como
  `isRawMode`; persistido por los tres espejos de formato — `noteUtils.ts`, `noteFormat.ts`,
  `cli/noteflow.js`). Cuando `aiHidden: true` la sección queda **fuera de TODAS las superficies de
  IA**: no se indexa (`aiWorker` la filtra en `reindexNote`/`reindexAll`; al ocultar una ya indexada
  el cleanup de `reindexNote` la borra del índice), no entra al RAG del chat (`buildChatContext` en
  `main.ts` filtra `aiHidden` — defensa en profundidad ante el fallback de vecinos) y las tools no la
  exponen (`get_note`/`list_notes` en `llm/tools.ts` la omiten). Como el modelo no ve su `section_id`,
  tampoco puede editarla. UI: toggle "Hide from AI"/"Show to AI" en (1) el menú ⋯ del editor (sección
  activa) y (2) el `NoteContextMenu` compartido (click derecho sobre un tag de sección en el sidebar,
  en la vista de contenido, sobre las tarjetas de la note overview y sobre los tabs del editor). Indicador `EyeOff` en la pestaña del
  editor, en los tags del sidebar y como badge en las tarjetas de la note overview.
- **DB:** `userData/ai-index/index.db` (en dev `userData` = `.electron-dev/`). **Fuera del dir de
  notas** → NO se sincroniza a GitHub. Tablas: `notes`, `chunks`, `vec_chunks` (vec0),
  `fts_chunks` (FTS5), `meta` (modelId/dim/schemaVersion). Dimensión **dinámica** (detectada del
  modelo); cambiar `settings.ai.modelId` o el schema dispara **reindex automático**.
- **Modelo por defecto:** `Xenova/paraphrase-multilingual-mpnet-base-v2` (768-d), elegido por
  benchmark sobre las notas reales (ES+EN+código). Se descarga en el primer uso a
  `userData/ai-models`. Alternativa rápida: `paraphrase-multilingual-MiniLM-L12-v2` (384-d).
- **Indexado incremental:** enganchado a `fs:write-note` (`aiIndex.scheduleIndex(dirPath)`,
  debounce 2.5s, una vez por nota) y `fs:delete-note` (`removeFromIndex(dirPath)`). El worker
  **lee la carpeta de la nota desde disco** (`noteFormat.parseNoteDir`); `notes.file_path` en la
  DB guarda el path del DIRECTORIO. Hash por sección para no re-embeber lo que no cambió.
  `stripNoise` colapsa las escenas de los dibujos a su marcador de texto, quita imágenes base64 y trunca a ~2000 chars antes de embeber (crítico: 157s→6.7s).
  Las notas que llegan por **pull** (GitHub/Cloud) también pasan por `scheduleIndex` vía
  `indexPulledNotes` en `main.ts`.
- **Notas vinculadas (archivo de texto externo —Markdown o texto plano—, ver `.agents/context/notes/linked.md` § "Notas vinculadas"):** no son carpetas del dir
  de notas, así que el worker las recibe **como datos** (`DataNote` en `protocol.ts`): `index-note-data`
  (vía `aiIndex.scheduleIndexData(key, read)`, mismo debounce/staleness/dormancia que `scheduleIndex`) y el
  campo `extra` de `reindex-all` (`aiIndex.init({ extraNotes })` → `linkedNotes.aiNotes()`). Clave en el
  índice (`file_path`) = `linked://<id>`; `removeFromIndex(key)` al desvincular. Una sola sección (`body`);
  respeta `aiHidden` (del registro local). Las reindexa `linkedNotes.ts` al escribir, al detectar un cambio
  externo y al cambiar el título-alias o `aiHidden`. Las de **texto plano** (`.json`, `.yaml`, código, logs)
  se indexan igual (por defecto, a propósito: un config o un script del proyecto es contexto útil); si meten
  ruido, "Hide from AI" las saca. Como cualquier vinculada, máx. 2 MB (más grande = `tooLarge`, sin contenido
  nuevo que indexar). Las **temporales** (abiertas desde el sistema con "Abrir con NoteFlow" y no mantenidas,
  `transient` en el registro) **no se indexan**: `aiNote` devuelve `null` y `aiNotes()` las omite, no se avisa
  de sus cambios y al descartarlas no se llama a `removeFromIndex` (nunca entraron); al pasar a permanentes
  ("Keep in NoteFlow" o al organizarlas) se indexan. Las tools del agente sí las ven.
- **Índice desactualizado (punto ámbar del botón "Reindex" en la vista cerebro):** la verdad vive en
  **main** — `aiIndex` + `electron/ai/indexStaleness.ts` (lógica pura, con tests). Un dir de nota
  entra en pendientes al escribirse (`scheduleIndex`, **antes** del debounce) y solo sale cuando el
  worker confirma: `index-note`/`remove-note` OK, o `reindex-all` (corte por timestamp — lo editado
  *durante* el rebuild sigue pendiente). Se persiste en `userData/ai-index/pending.json` porque
  `scheduleIndex` **descarta** el trabajo con el worker dormido (idle-stop 90s) y esas ediciones
  quedan sin indexar también entre sesiones. Los cambios no atribuibles a un dir (borrados/metadata
  de un pull, reactivar la IA sin reindex) usan el flag `unknownAt`, que solo limpia un reindex
  completo. Main lo publica por `ai:index-stale` (+ `ai:get-stale` al montar) y `aiStore` solo lo
  refleja. **Nunca derivarlo de `ai:index-state === 'idle'`:** el worker emite `idle` también al
  arrancar, al descargar el modelo por inactividad y en el `catch` de errores — por eso la marca
  antes casi nunca se veía.
- **related (por sección activa):** centroides por sección → **centrado por la media global**
  (corrige anisotropía) → coseno → de otras notas la mejor por nota, hermanas de la misma nota
  individuales → umbral + top-k. **search:** híbrido vector+FTS5 con fusión RRF (para Fase 3).
- **graph (Fase 2, `ai:graph` → `SqliteIndex.contentEdges`):** **centroide por nota** del
  `chunkCache` → centrado por media global + normalización → coseno todas-las-parejas → umbral
  (`0.05`) + poda top-`maxPerNote` (mutual top-k) → `GraphEdge[]` nota-a-nota. Es la **capa de
  contenido** del grafo; la **estructura** (grupo→carpeta→nota) la arma el renderer con
  `useSidebarGroups`. Consumido por `aiStore.fetchGraphEdges` → `useBrainGraph`.
- **Vista cerebro (`src/components/Brain/`):** modo full-screen conmutable (botón "Cerebro" en el
  TitleBar → `notesStore.brainViewOpen`, espejo de `contentPlace`; sustituye el editor en `App.tsx`,
  `setActiveNote` lo cierra). **`BrainView` elige el render** con `useGpuAcceleration()`: 3D si se prefiere
  (`prefer3D`) y hay WebGL **por hardware**; con WebGL por software (SwiftShader tras perder la GPU, o sin
  GPU) muestra 2D **sin tocar la preferencia** y un aviso con «Restart NoteFlow» — detalle en
  `.agents/context/ai/brain-2d.md` § «Cerebro sin aceleración gráfica (2D temporal)»:
  - **`BrainScene.tsx` (3D, POR DEFECTO — Fase 2.5):** cerebro inmersivo con **three.js**
    (`WebGLRenderer` + `EffectComposer`/`UnrealBloomPass` + `OrbitControls`). Aspecto "Corriente
    afinada · Bandas" (aprobado en prototipo, 2026-11): **solo alambre y puntos** sobre la malla fija
    de `brainMesh.ts`, con cada nodo del grafo fijado a un vértice (`assignVertices.ts`). Detalle
    abajo en § "Malla y asignación" y § "Render 3D". Click en nota/sección → tarjeta de vista previa
    anclada (`onNodeActivate` → `BrainNodePreview`, que abre la nota desde ahí); click en grupo → su
    vista (`onOpenGroup`); click en carpeta → la selecciona (foco); hover de nota/sección → barrido de
    sus relaciones de contenido. Forzar 2D: `localStorage 'noteflow:brain-force-2d'`. En equipos de pocos recursos
    el cerebro arranca por defecto en 2D y muestra un popup una-vez ofreciendo cambiar a 3D; la
    elección explícita del usuario (o el legacy force-2D) se marca con `localStorage
    'noteflow:brain-3d-chosen'` y ya no vuelve a nudgear.
    Tanto en Cerebro como en Tareas con agentes, el diálogo de la **IA local** se abre solo al
    pulsar «Relacionar notas» en la cabecera. Desde ahí se puede activar o desactivar el índice local.
    La detección de gama baja (`isLowEndDevice` en `brainSettingsStore.ts`) usa **hardware real** del
    proceso Electron: el preload expone `window.noteflow.hardware`, leído de forma **síncrona** en
    carga del preload vía `ipcRenderer.sendSync('app:get-hardware')` (el handler en `main.ts` calcula
    `os.cpus()` + `os.totalmem()`). Debe venir del proceso principal porque el preload corre
    **sandboxed** (default de Electron 35) y ahí `node:os` no existe. La lógica pura vive en `src/lib/hardware.ts`
    (`isLowEndHardware`, testeada en `tests/lib/hardware.test.ts`) y combina **señales duras** con
    **señales débiles**: son duras (marcan gama baja por sí solas) RAM ≤ 4,5 GiB y ≤ 4 núcleos lógicos;
    son débiles el clock base < 2,0 GHz (parseado del modelo `@ x.xxGHz`; NO se usa `cpus().speed`
    porque en Linux reporta la frecuencia actual fluctuante, no el clock base) y que el modelo sea un
    chip ULV de portátil (sufijo Intel U/Y o AMD serie U). Las débiles solo cuentan dentro del **gate
    de máquina modesta** (≤ 8 núcleos lógicos **y** ≤ 8,5 GiB de RAM): así se sigue cazando el portátil
    ULV tipo i5-8250U (8 hilos, ~7,7 GiB) que la vieja heurística `navigator` (`hardwareConcurrency`/
    `deviceMemory`) no detectaba, pero **sin** marcar como gama baja a portátiles modernos que mueven
    el 3D de sobra (un Ryzen 7 7840U con 16 hilos/16 GiB, o un i7-1355U anunciado como "@ 1.70GHz" que
    turbea muy por encima). Si no hay `window.noteflow.hardware` (contexto sin bridge/tests), cae al
    fallback `navigator` anterior.
  - **`BrainCanvas.tsx` (2D: elegido, sin WebGL o con WebGL por software):** «Constelación»: `<canvas>` 2D
    propio con la disposición d3-force **precalculada** (`useForceLayout.ts`, quieta al abrir), dibujo en dos
    capas (`brainCanvasDraw.ts`), pan/zoom/hover con transición, leyenda, buscador y zoom; en modo Agentes
    rellena el mismo `brainSceneHandle` que el 3D (sinapsis y ondas). Detalle en `patterns.md` § «El cerebro
    2D: Constelación».
  - **Modo Agentes** (solo con las tareas con agentes activadas): la vista cerebro tiene dos modos,
    Agentes y Cerebro (`brainSettingsStore.viewMode`). En Agentes, la **vista de agentes**
    (`components/Brain/agents/`) se dibuja encima del cerebro: el panel de IA se pliega, el cerebro se
    desplaza a la izquierda (sigue girando como siempre) y baja al 78 %, y unas sinapsis unen los nodos de
    las notas-proyecto con sus tareas. La escena 3D expone para ello `brainSceneHandle.ts` (proyectar un
    nodo o el núcleo, desplazar la vista, onda) sin re-render de React.
    Detalle: `.agents/context/agent-tasks/agents-view.md` § «Tareas con agentes: la vista de agentes del cerebro».
  Ambos comparten el modelo (`useBrainGraph.ts`) con dos capas de aristas: estructura sólida (color de
  grupo) + contenido tenue (resaltada al seleccionar/hover, con toggle). Excluye notas
  archivadas/cifradas/temporales. Dos campos del nodo son solo para el 3D: **`centered`** en el nodo
  del grupo del perfil de IA (nombre = `AI_GROUP_NAME` de `src/lib/aiGroup.ts`, comparado con
  `isAiGroupName`: trim + sin distinguir mayúsculas) y **`groupId`** (`g:<id>`) en carpetas, notas y
  secciones que cuelgan de un grupo (las notas sueltas no lo llevan). Test:
  `tests/components/useBrainGraph.test.ts`. Smoke headless: `scripts/ai-graph-smoke.cjs`.
  - **Malla y asignación (lógica pura, sin three):**
    - **`brainMesh.ts` — forma FIJA, sin parámetros.** Es un port exacto del prototipo aprobado
      (mismos vértices, aristas y caras, en el mismo orden): **4499 vértices · 11684 aristas · 5644
      caras** (2562 de superficie cerebral, 1665 interiores, 200 de cerebelo, 72 de tronco). El cerebro
      se **levanta a partir de perfiles medidos** (curvas `TOP`/`BOT`/`MED`/`WID`, `inside()` +
      `solveRadius()` sobre una icosfera de 4 subdivisiones); los **giros son geometría**: el campo
      `gyri()` separa giro/surco, los vértices se deslizan hasta la frontera y se desplazan
      radialmente. Cada arista lleva un peso `edgeW` (contorno de giro 1 · dentro de giro 0.3 · dentro
      de surco 0.045 · ×0.6 por debajo · **0 = costura oculta** entre cerebro/cerebelo/tronco: se
      enruta por ella pero no se dibuja) y cada vértice un `vertW`. `cortex` marca los 1315 vértices
      donde puede vivir una nota (sobre un giro, ni por debajo ni en la fisura); `kind` = 0 cerebro ·
      1 cerebelo · 2 tronco; `surface` = 0 en el entramado interior; `center` = núcleo `[0, 0.42, 0]`;
      `boundCenter`/`boundRadius` = esfera envolvente de la superficie cerebral. **No cambiar el orden
      de las operaciones en coma flotante ni el de inserción de vértices/aristas**: los tests fijan la
      huella del prototipo (`tests/helpers/brainMeshRef.ts`, `tests/components/brainMesh.test.ts`).
    - **Singleton de sesión:** `getBrainMesh()` construye una vez y la reutiliza en cada apertura del
      cerebro (medido: ≈65-70 ms la primera llamada en frío, ≈40 ms con el JIT caliente, tanto en
      Node 24 como con el V8 de Electron 35); ya no depende de cuántas notas hay (se fueron
      `adaptiveDetail`, `BrainShapeParams` y el panel de escultura). `buildBrainMesh()` es el
      constructor puro (tests/bench). El módulo no importa three.
    - **Rutas (A\* sobre el entramado):** `pathBetween` (longitud euclídea; estructura),
      `pathThroughInterior` (penaliza la capa exterior) y `routeContentEdges(pairs)` (lote con
      congestión: cada ruta encarece las aristas que usa, así las siguientes se abren en paralelo).
      El estado de búsqueda vive en arrays compartidos con sello de generación (una ruta no reserva
      nada); las cachés por par están acotadas y `routeContentEdges` recuerda el último lote (mismos
      pares en el mismo orden → mismas rutas sin recalcular). Los arrays de ruta devueltos son
      compartidos: no mutarlos. Coste real: **≈0,3 ms por arista de contenido** (el A\* con peso de
      interior + congestión explora ~la mitad del entramado), es decir ~0,5 s para ~1800 relaciones.
    - **Isla suelta:** la malla aprobada tiene **7 vértices interiores** (polo occipital) conectados
      solo entre sí; `pathBetween` hacia ellos devuelve `null` (los llamadores ya caen a la recta
      `[a, b]`). `assignVertices` nunca coloca nodos ahí.
    - **`assignVertices.ts` — "corteza primero":** los grupos se siembran por muestreo del punto más
      lejano sobre toda la corteza (el primero, frontal-lateral); cada carpeta coge un parche propio
      junto a su grupo; las notas se agrupan alrededor de su padre sin ocupar vértices adyacentes
      mientras haya sitio; las sueltas rellenan huecos (punto más lejano) y las sueltas favoritas van
      al cerebelo; el grupo `centered` (perfil de IA) va al vértice interior más cercano al núcleo y
      sus notas se quedan dentro; cada sección cuelga de un vecino libre de su nota. Mientras hay
      sitio en la corteza el resultado es idéntico al del prototipo; **si se llena** (más nodos que
      los 1315 vértices de corteza: el prototipo los descartaba) los nodos se desbordan al resto del
      cerebro en vez de desaparecer, y el primer grupo nunca cae sobre un vértice ya ocupado.
      **Compacidad (desviación deliberada del prototipo, que dispersaba los grupos grandes):** el
      hueco de una nota se busca recorriendo solo la **superficie** del cerebro (sin atajar por el
      entramado interior), el hueco "espaciado" vale dentro de `min(AIR_REACH = 0.45, territorio)`
      —territorio = mitad de la distancia al grupo más cercano— y, agotado, la nota toma el giro libre
      más cercano aunque toque a una hermana; sin giros libres en el territorio, el hueco de
      superficie más cercano (surco/fisura/cara inferior). Con ≤ ~10 notas por ancla (lo que se vio
      en el prototipo) el resultado sigue siendo idéntico al suyo. Medido: 40 notas por grupo → máx.
      0,41 de su padre (antes 1,97; el cerebro mide 2,3). Tests: `tests/components/assignVertices.test.ts`.
  - **Render 3D (`BrainScene.tsx` + `brainLook.ts`, `brainShaders.ts`, `brainData.ts`, `brainBuffers.ts`):**
    - **Módulos:** `brainLook.ts` = TODOS los números del aspecto (`BRAIN_LOOK`) + presupuestos
      (`BRAIN_BUDGET`); no hay presets ni sliders. `brainShaders.ts` = GLSL (líneas, puntos, nodos,
      grade). `brainData.ts` (puro, sin three, testeado) = datos derivados del grafo: nodos colocados,
      rutas de estructura con arco acumulado y `count` (troncos), dendritas, segmentos de sinapsis sin
      duplicar, `edgePaths`, `fibre()` (Catmull-Rom centrípeto), `focusMask`, `outwardFaces`.
      `brainBuffers.ts` (puro, testeado) = empaquetado por segmento (44 B; 36 B sin arco).
    - **Canal de color = el del prototipo (three r128 sin gestión de color), a propósito:** los
      triples sRGB del tema entran tal cual (`setRGB` sin espacio de color), `outputColorSpace =
      LinearSRGBColorSpace`, composer con destino de **8 bits** (`UnsignedByteType`). Así los valores
      de `BRAIN_LOOK` son los aprobados 1:1 (calibrado con capturas lado a lado: luminancia media
      30,9 vs 31,0, p99 120,3 vs 120,5). **No reintroducir `SRGBColorSpace` ni el destino half-float
      por defecto**: cambian el aspecto y el bloom.
    - **Oclusión real:** las caras de la malla se dibujan primero como **piel invisible** que solo
      escribe profundidad (`outwardFaces`: cerebelo y tronco vienen enrollados hacia dentro y se
      voltean; el tronco, tubo abierto, va en ambos sentidos). Alambre, puntos, rutas y nodos se
      dibujan dos veces desde la misma geometría: visible (`LessEqualDepth`) y **oculto**
      (`GreaterDepth`, mucho más tenue: cara trasera + relleno interior). Sinapsis, impulsos, halos
      y barridos ignoran la profundidad.
    - **Capas (orden fijo, tabla `ORDER`; three no desempata por orden de creación):** constelación
      lejana + motas (fondo), suelo (solo oscuro), alambre ±oculto (quads instanciados con grosor y
      suavizado; peso `edgeW`), puntos ±ocultos (`vertW`), sinapsis en reposo (contenido +
      relaciones de usuario en una malla; `uShowContent` apaga las de contenido), chispas
      ambientales, rutas + dendritas ±ocultas (una llamada por pase; troncos más gruesos cerca del
      grupo), impulsos, halo de nodos, barridos de hover/pensando, nodos ±ocultos y marcador del nodo
      enfocado. Post: `RenderPass` → `UnrealBloomPass` (solo temas
      oscuros) → `GRADE` (viñeta + grano; además **suma ahí el bloom** —el dibujo de mezcla del pase
      se oculta con `blendMaterial.visible = false`— y la **luz interior**, que ya no es un sprite).
      Temas claros: sin bloom, sin luz interior ni suelo, mezcla normal.
    - **Movimiento (todo por uniforms; el bucle solo escribe las 6 chispas):** entrada desde el
      núcleo (una vez por montaje), impulsos por las ramas y en las sinapsis, 4 ranuras de onda
      (`uWaves`: foco, ambientales, **latido cada 6,5 s**, "pensando", cascada desde las notas
      citadas), foco que atenúa lo no relacionado, barridos de hover/`thinking` como fibras suaves.
    - **Cámara:** tres cuartos lateral, posición `(3.16, 1.01, 1.03)`, objetivo `(0, 0.3, 0)`
      (órbita y zoom sobre el centro del cerebro); `fitCamera` aleja en ventanas estrechas.
      **Etiquetas** HTML atenuadas por profundidad y sin solaparse; niveles por zoom (grupos siempre,
      carpetas < 2,8, notas < 2,2, secciones solo enfocadas). Contrato con `scripts/lib/capture-kit.cjs`
      (`probeBrainNode`): la etiqueta enfocada lleva en línea `opacity: 1` + `font-weight: 400` y el
      canvas `cursor: pointer`.
    - **Adaptaciones fuera del prototipo** (casos que su grafo de ejemplo no tenía): impulsos solo
      en las 160 relaciones más fuertes y fibras ×3 (el prototipo: todas, ×6); en **tema claro** las
      sinapsis en reposo bajan de opacidad con la densidad (`syn.lightRef`/`lightMin`) y las
      rutas/dendritas neutras (`--text`) usan un gris (`color.lightNeutral`) en vez de negro.
    - **Rendimiento (requisito: no consumir más que el cerebro anterior).** Sin MSAA
      (`antialias: false`), destino de 8 bits, cero asignaciones por fotograma, picking como mucho una
      vez por fotograma, etiquetas que solo tocan el DOM si cambian, malla cacheada, `rebuildData`
      solo si cambia el modelo. **Pausa:** el bucle se detiene con la ventana minimizada u oculta en
      la bandeja mediante el evento IPC **`window:visibility`** (`onWindowVisibility` del preload) —
      `document.hidden` NO sirve porque la ventana principal tiene `backgroundThrottling: false`—.
      Con **`prefers-reduced-motion`**: sin auto-rotación, impulsos, ondas (ni ambientales, ni de
      "pensando", ni la cascada de citadas), latido, chispas ni entrada; las notas citadas llevan una
      señal estática; y **render bajo demanda** (0 fotogramas en reposo, también con notas citadas).
      **Ritmo (`pace`, `BrainScenePace` en `brainSceneHandle.ts`)**, decidido por `BrainView` y leído
      por el bucle a través de `renderRef` (cambiarlo no recrea la escena ni el contexto WebGL; el
      cambio se aplica en el siguiente paso del bucle, con `needsRender`):
      `'full'` (modo Cerebro: cada fotograma, pixel ratio `min(devicePixelRatio, 2)`); `'calm'` (modo
      Agentes sin ficha: mismo dibujo a **~30 fps** —se salta el paso entero si no han pasado 29 ms; la
      animación va por tiempo, así que solo baja la frecuencia; la amortiguación de los controles, que
      es por llamada y no por segundo, se compensa con `1 − (1 − damping)^(dt·60)` para que la inercia
      de un arrastre dure lo mismo— y **pixel ratio 1**); `'still'` (modo
      Agentes con la ficha de una tarea abierta, el cerebro tras el velo: **render bajo demanda** como con
      movimiento reducido —solo si algo cambia: cámara movida por el usuario y su amortiguación (evento
      `change` de los controles), tamaño, datos, hover, foco, barridos de "pensando", ondas, entrada— sin
      autorrotación mientras dura —vuelve al salir, salvo con movimiento reducido o tras un arrastre:
      `rotateWanted`/`syncRotate`— ni ondas ambientales, latido ni chispas; pixel ratio 1 también, para
      que abrir y cerrar la ficha no realoque los destinos). Motivo (perfilado 2026-12-04): bajo la vista
      de agentes el proceso GPU estaba en ~28 % de CPU y el renderer en ~11 % de forma continua, porque
      las tarjetas usan `backdrop-filter: blur` y el desenfoque se recalcula en cada fotograma que el
      cerebro cambia. El pixel ratio pasa por el mismo camino que un cambio de tamaño (`applySize`:
      `setPixelRatio` del renderer y del composer, `uPx`/`uRes`/`uScale`, `sizePost`). El redibujado
      síncrono del `ResizeObserver` (evita el parpadeo al redimensionar) fuerza el paso aunque el ritmo
      sea `calm` (`step(true)`); en `still` dibuja por `needsRender`. Las sinapsis de la vista
      (`AgentSynapses`) siguen al cerebro al momento y limitan su propia animación a ~30 fps (~24 con
      la ficha abierta, al paso del glifo de «En curso») (`.agents/context/agent-tasks/agents-view.md` § Sinapsis). Con la ficha abierta el desenfoque del cerebro tras
      el velo es un `filter` sobre su envoltorio en `BrainView`, no un `backdrop-filter` (`patterns.md`
      § vista de agentes, «Sin `backdrop-filter` con la ficha abierta»).
      Marcas `performance.measure`: `brain:mesh`, `brain:data`, `brain:scene`.
      **Contexto WebGL al desmontar:** el cleanup de la escena (cerrar el cerebro, cambiar de tema,
      pasar a 2D) hace `renderer.dispose()` **y después** `renderer.forceContextLoss()`, lo último
      antes de quitar el canvas. `dispose()` solo no suelta el contexto: sus búferes se quedan en el
      proceso GPU de Chromium (~100 MB por apertura, medido; en gráficas integradas es RAM). La sonda
      de `detectWebGL()` también pierde su contexto en cuanto comprueba el soporte. No hay listeners
      propios de `webglcontextlost` (el de three lo quita `dispose()`), así que la pérdida forzada no
      dispara ninguna UI de error. El espejo web (`nf-brain.js`) ya lo hacía igual.
    - **Sin aceleración por GPU (WebGL por software, SwiftShader/llvmpipe) este render es ~4× más
      lento que el anterior** (medido a 1028×866: ≈280 ms por fotograma frente a 66): el coste son los
      quads instanciados de las líneas (alambre visible + oculto ≈140 ms, impulsos ≈55, sinapsis ≈25),
      que un rasterizador por software paga por segmento. `detectWebGL()` no distingue ese caso y la
      heurística de gama baja es por CPU/RAM, no por GPU.
    - **Depuración/medida:** `localStorage['noteflow:brain-debug'] = '1'` expone `window.__nfBrain`
      (cámara, controles, renderer, composer, uniforms, `data()`, `setTime`, `setHover`, `setRotate`,
      `fireWave`, `replay`, `info()`); sin la clave no se expone ni se ejecuta nada.
    - **Espejo web (`docs/`, ya con este cerebro):** la lógica pura (malla, asignación,
      `brainData`, `brainBuffers`, `brainLook`, `brainShaders`) se **genera** desde estos módulos con
      `npm run brain` en `docs/` (copia + bundle; si quedó desfasada lo detectan `npm test` —
      `tests/components/brainWebSync.test.ts`— y `npm run brain:check`, que corre en `pages.yml`) y la
      escena es un **port a mano** de `BrainScene.tsx` a three r128 (`docs/public/brain/nf-brain.js`).
      Al cambiar estos módulos: `npm run brain`; al cambiar `BrainScene.tsx`: portarlo a mano. Detalle
      en `web.md`, viñeta «Fondo "cerebro tech"». La web sí distingue el WebGL sin GPU (pinta un fotograma
      fijo). El clip `brain-orbit` ya no está en el mosaico de la landing (se sacó y se borraron sus
      ficheros), así que no hay que regrabarlo.
- **Activación:** flag `settings.ai.enabled` (default `false`). **UI principal de activación: el
  overlay/CTA dentro de la vista cerebro** (con IA off el cerebro muestra solo estructura; activar
  desde ahí descarga el modelo + reindexa con barra de progreso). También hay toggle + "Reindex"
  en **Settings → AI**, sección "Your notes and AI" (`Settings/AiPanel.tsx`, bajo el proveedor LLM). Arranque del worker diferido ~4s tras el boot
  (`primeSettings`).
- **Deps nativas (IMPRESCINDIBLE):** `better-sqlite3` + `onnxruntime-node` + `sqlite-vec` son
  binarios nativos. `package.json` lleva **`"postinstall": "electron-builder install-app-deps"`**
  (recompila para el ABI de Electron tras cada `npm install`) y entradas en **`build.asarUnpack`**.
  Si el worker sale con "exited before init (code 1)": `npx @electron/rebuild -f -o better-sqlite3`.
- **Deps de la Fase 2:** `three` (+ `@types/three`) para el render 3D por defecto (`BrainScene`,
  lazy-loaded → chunk propio) y `d3-force` (+ `@types/d3-force`) para el fallback 2D. Ambas JS puro,
  sin binario nativo (no tocan `asarUnpack` ni el `postinstall`).
- **Scripts (`scripts/`):** `ai-smoke.cjs` (test e2e headless related/search), `ai-graph-smoke.cjs`
  (test del grafo: clusters por contenido), `ai-inspect.cjs` (inspecciona la DB real), `ai-bench.cjs`
  (benchmark de modelos → `scripts/bench-out/REPORT.md`), `format-migration-smoke.cjs` (migración
  v1→v2 + round-trip del formato; corre con `node`, sin Electron). Los de IA se ejecutan con
  `unset ELECTRON_RUN_AS_NODE; npx electron scripts/ai-smoke.cjs`.
- **Pendiente:** probar el **build empaquetado** (`npm run dist`) en Win/Linux — validar que
  `asarUnpack` y la descarga del modelo funcionan en el instalado (NO verificado aún). Fase 2:
  **detalle progresivo** (expandir secciones como sub-nodos al seleccionar/zoom) está **diferido**
  (los labels de notas ya aparecen al hacer zoom).
