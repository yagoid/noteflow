# «El Cerebro»: índice semántico local y vista cerebro

- [Ficheros del área (LLM, chat, autocompletado, cerebro 2D)](#ficheros-del-área-llm-chat-autocompletado-cerebro-2d)
- [Índice semántico local](#índice-semántico-local)
- [Vista cerebro](#vista-cerebro)
- [Render 3D (`BrainScene.tsx`)](#render-3d-brainscenetsx)

## Ficheros del área (LLM, chat, autocompletado, cerebro 2D)

Principio: un índice, tres consumidores (notas relacionadas, grafo del cerebro y contexto del chat).
Este fichero cubre el índice y la vista cerebro en 3D; el resto vive en:

- `.agents/context/ai/llm-chat.md`: proveedores LLM, chat agéntico y sus tools, segundo cerebro.
- `.agents/context/ai/editor-chat.md`: chat en el editor (sidebar, contexto, dibujos, deshacer,
  ventana despegada).
- `.agents/context/ai/autocomplete.md`: autocompletado con IA (texto fantasma), inactivo a la espera de proveedor.
- `.agents/context/ai/brain-2d.md`: cerebro sin aceleración gráfica y el render 2D.

## Índice semántico local

Indexa cada sección de cada nota como un embedding, 100 % local y sin red salvo la primera descarga
del modelo. El índice es un artefacto derivado: si se borra, se reconstruye desde las notas.

### Procesos y almacenamiento

- Tres procesos: renderer (`aiStore`) → main (`electron/ai/aiIndex.ts`: ciclo de vida, debounce,
  progreso) → `utilityProcess` (`electron/ai/aiWorker.ts`), para que embeber no bloquee el main.
- El worker usa Transformers.js con `onnxruntime-node` (cuantización q8 con respaldo fp32) y SQLite
  (`better-sqlite3`) con `sqlite-vec` para vectores y FTS5 para texto.
- La base está en `userData/ai-index/index.db`, **fuera del dir de notas**: no se sincroniza. La
  dimensión se detecta del modelo; cambiar `settings.ai.modelId` o el esquema reindexa todo solo.
- El modelo se descarga en el primer uso a `userData/ai-models`.

### Modelo de embeddings

Por defecto `Xenova/paraphrase-multilingual-mpnet-base-v2` (768-d), elegido por benchmark sobre notas
reales en ES, EN y código. Alternativa rápida: `paraphrase-multilingual-MiniLM-L12-v2` (384-d).
Decisión: `.agents/decisions/ai-embedding-model.md`.

### Qué no ve la IA

- **Notas cifradas:** no entran al índice; ningún texto plano suyo llega a la base.
- **Secciones ocultas a la IA (`NoteSection.aiHidden`):** flag por sección en el frontmatter,
  persistido por los tres espejos del formato (`src/lib/noteUtils.ts`, `electron/noteFormat.ts`,
  `cli/noteflow.js`). Una sección oculta queda fuera de **todas** las superficies de IA: no se indexa
  (`aiWorker` la filtra; al ocultar una ya indexada, `reindexNote` la borra), no entra al contexto del
  chat (`buildChatContext` en `electron/main.ts` la filtra también, como defensa ante el respaldo de
  vecinos del RAG), las tools no la exponen (`get_note`/`list_notes` en `electron/ai/llm/tools.ts`)
  y el autocompletado no manda ni su contenido ni su nombre. Como el modelo no ve su `section_id`,
  tampoco puede editarla. Cualquier superficie nueva de IA debe respetar el flag.
- **Ruido:** `stripNoise` colapsa cada dibujo a su marcador de texto, quita imágenes base64 y trunca a
  ~2000 caracteres antes de embeber. Motivo: sin eso, indexar pasaba de 6,7 s a 157 s. El marcador de
  dibujo: `.agents/context/ai/editor-chat.md` § "Dibujos y la IA".

### Indexado incremental

- `fs:write-note` llama a `aiIndex.scheduleIndex(dirPath)` (debounce 2,5 s, una vez por nota) y
  `fs:delete-note` a `removeFromIndex(dirPath)`. Las notas que llegan por pull (GitHub o Cloud)
  pasan por `indexPulledNotes` en `electron/main.ts`. Un camino de escritura nuevo que no pase por
  ahí deja el índice atrasado.
- El worker lee la carpeta de la nota desde disco (`noteFormat.parseNoteDir`); `notes.file_path`
  guarda la ruta del **directorio**. Un hash por sección evita re-embeber lo que no cambió.

### Notas vinculadas en el índice

Las notas vinculadas (`.agents/context/notes/linked.md`) no son carpetas del dir de notas, así que el
worker las recibe como datos (`DataNote` en `electron/ai/protocol.ts`): `index-note-data` vía
`aiIndex.scheduleIndexData` y el campo `extra` de `reindex-all` (`linkedNotes.aiNotes()`). Clave en
el índice: `linked://<id>`, una sola sección (`body`), respetan `aiHidden` del registro local.

- Las de texto plano (`.json`, `.yaml`, código, logs) se indexan igual, a propósito: un config o un
  script del proyecto es contexto útil; si meten ruido, «Hide from AI» las saca.
- Las **temporales** (abiertas con «Abrir con NoteFlow» y no mantenidas, `transient`) no se indexan:
  `aiNote` devuelve `null`, y al descartarlas no se llama a `removeFromIndex` porque nunca entraron.
  Al pasar a permanentes se indexan. Las tools del agente sí las ven.

### Índice desactualizado

El punto ámbar del botón «Reindex» de la vista cerebro se calcula en **main** (`aiIndex` +
`electron/ai/indexStaleness.ts`, puro y testeado); `aiStore` solo lo refleja (`ai:index-stale`,
`ai:get-stale` al montar).

- Un dir entra en pendientes al escribirse (en `scheduleIndex`, antes del debounce) y solo sale
  cuando el worker confirma `index-note`/`remove-note`, o con un `reindex-all` (corte por marca de
  tiempo: lo editado durante el rebuild sigue pendiente).
- Se persiste en `userData/ai-index/pending.json` porque `scheduleIndex` **descarta** el trabajo
  cuando el worker está dormido (parada por inactividad a los 90 s): esas ediciones quedan sin indexar
  también entre sesiones.
- Lo no atribuible a un dir (borrados o metadatos de un pull, reactivar la IA sin reindexar) usa el
  flag `unknownAt`, que solo limpia un reindex completo.
- Trampa: nunca derivarlo de `ai:index-state === 'idle'`. El worker emite `idle` también al
  arrancar, al descargar el modelo por inactividad y en el `catch` de errores.

### Consultas: related, search y graph

- **related** (por sección activa): centroides por sección, centrados por la media global (corrige
  la anisotropía del modelo), coseno; de otras notas la mejor sección por nota, las hermanas de la
  misma nota individuales; umbral + top-k.
- **search:** híbrido vector + FTS5 con fusión RRF (lo usa el RAG del chat).
- **graph** (`ai:graph` → `SqliteIndex.contentEdges`): centroide por nota, centrado y normalizado,
  coseno todas las parejas, umbral `0.05` y poda mutual top-k. Es la capa de contenido del grafo; la
  estructura (grupo → carpeta → nota) la arma el renderer.

### Activación

`settings.ai.enabled`, apagado por defecto. La activación principal es el aviso dentro de la vista
cerebro (con la IA apagada el cerebro muestra solo estructura; activarla descarga el modelo y
reindexa con progreso); también en Ajustes → IA → «Your notes and AI». El worker arranca diferido
~4 s tras el boot (`primeSettings`). En Cerebro y en Tareas con agentes, el diálogo de la IA local
solo se abre al pulsar «Relacionar notas».

### Dependencias nativas

`better-sqlite3`, `onnxruntime-node` y `sqlite-vec` son binarios nativos: `package.json` lleva
`"postinstall": "electron-builder install-app-deps"` (recompila para el ABI de Electron tras cada
`npm install`) y las tres en `build.asarUnpack`. Si el worker sale con «exited before init
(code 1)»: `npx @electron/rebuild -f -o better-sqlite3`. `three` y `d3-force` son JS puro y no
tocan nada de eso.

### Scripts de prueba

En `scripts/`: `ai-smoke.cjs` (related y search, e2e headless), `ai-graph-smoke.cjs` (clusters del
grafo), `ai-inspect.cjs` (inspecciona la base real) y `ai-bench.cjs` (benchmark de modelos →
`scripts/bench-out/REPORT.md`). Se ejecutan con
`unset ELECTRON_RUN_AS_NODE; npx electron scripts/ai-smoke.cjs`.

## Vista cerebro

Modo a pantalla completa de `src/components/Brain/` (botón «Cerebro» del TitleBar →
`notesStore.brainViewOpen`; sustituye el editor y `setActiveNote` lo cierra). Clic en nota o sección →
tarjeta de vista previa anclada (`BrainNodePreview`, que abre la nota); en grupo → su vista de
contenido; en carpeta → foco en ella.

### Elección del render

`BrainView` elige con `useGpuAcceleration()`: 3D (`BrainScene.tsx`) si se prefiere (`prefer3D`) y hay
WebGL por hardware; 2D (`BrainCanvas.tsx`) si se eligió o si WebGL va por software, sin tocar la
preferencia. Detalle del 2D y de la detección de GPU: `.agents/context/ai/brain-2d.md`.

- Forzar 2D: `localStorage['noteflow:brain-force-2d']`.
- En equipos de gama baja el cerebro arranca en 2D y ofrece una vez pasar a 3D; la elección
  explícita se marca con `localStorage['noteflow:brain-3d-chosen']` y ya no se vuelve a ofrecer.

### Detección de gama baja

`isLowEndDevice` (`src/stores/brainSettingsStore.ts`) usa el hardware real del proceso Electron: el
preload lee `window.noteflow.hardware` de forma síncrona con `ipcRenderer.sendSync('app:get-hardware')`
(el handler de `electron/main.ts` lee `os.cpus()` y `os.totalmem()`). Tiene que venir de main porque
el preload corre sandboxed (default de Electron 35) y ahí `node:os` no existe.

La lógica pura es `isLowEndHardware` (`src/lib/hardware.ts`, con tests):

- Señales duras (bastan solas): RAM ≤ 4,5 GiB o ≤ 4 núcleos lógicos.
- Señales débiles, que solo cuentan en una máquina modesta (≤ 8 núcleos lógicos y ≤ 8,5 GiB): clock
  base < 2,0 GHz parseado del modelo (`@ x.xxGHz`) o chip ULV de portátil (Intel U/Y, AMD serie U).
  No se usa `cpus().speed` porque en Linux da la frecuencia actual, no la base.
- Motivo del gate: cazar un i5-8250U (8 hilos, ~7,7 GiB) sin marcar portátiles modernos que mueven el
  3D de sobra (Ryzen 7 7840U, o un i7-1355U anunciado a 1,70 GHz que turbea muy por encima).
- Sin `window.noteflow.hardware` (tests, contexto sin bridge) cae a `navigator.hardwareConcurrency` /
  `deviceMemory`.

### Modelo del grafo

`useBrainGraph.ts` (test: `tests/components/useBrainGraph.test.ts`) es común al 3D y al 2D: dos capas
de aristas, estructura (color del grupo) y contenido (tenue, resaltada al seleccionar o al pasar por
encima, con toggle). Excluye notas archivadas, cifradas y temporales. Dos campos solo los usa el 3D:
`centered`, en el nodo del grupo del perfil de IA (nombre comparado con `isAiGroupName` de
`src/lib/aiGroup.ts`: trim y sin distinguir mayúsculas), y `groupId` (`g:<id>`) en lo que cuelga de un
grupo. Smoke headless: `scripts/ai-graph-smoke.cjs`.

### Modo Agentes

Con las tareas con agentes activadas, la vista tiene dos modos (`brainSettingsStore.viewMode`). En
Agentes la vista de agentes se dibuja encima del cerebro, que se desplaza a la izquierda; la escena
expone `brainSceneHandle.ts` (proyectar un nodo, desplazar la vista, onda) sin re-render de React, y
el 2D rellena el mismo handle. Detalle: `.agents/context/agent-tasks/agents-view.md`.

## Render 3D (`BrainScene.tsx`)

three.js con `EffectComposer`, `UnrealBloomPass` y `OrbitControls`. Aspecto aprobado en prototipo: solo
alambre y puntos sobre una malla fija, con cada nodo del grafo fijado a un vértice. Los números del
aspecto y los presupuestos viven en `brainLook.ts`; `brainData.ts` y `brainBuffers.ts` son puros y
testeados.

### Malla (`brainMesh.ts`)

- Forma fija y sin parámetros: port exacto del prototipo aprobado (mismos vértices, aristas y caras,
  en el mismo orden). **No cambiar el orden de las operaciones en coma flotante ni el de inserción de
  vértices y aristas:** los tests fijan la huella del prototipo (`tests/helpers/brainMeshRef.ts`,
  `tests/components/brainMesh.test.ts`). El módulo no importa three.
- `getBrainMesh()` la construye una vez por sesión (≈65–70 ms en frío) y la reutiliza en cada
  apertura; no depende de cuántas notas hay.
- Rutas A\* (`pathBetween`, `pathThroughInterior`, `routeContentEdges` con congestión). Los arrays de
  ruta devueltos son compartidos: no mutarlos. Coste ≈0,3 ms por arista de contenido (~0,5 s para
  ~1800 relaciones); `routeContentEdges` recuerda el último lote.
- La malla tiene una isla de 7 vértices interiores (polo occipital) conectados solo entre sí:
  `pathBetween` hacia ellos devuelve `null` (los llamadores caen a la recta) y `assignVertices` nunca
  coloca nodos ahí.

### Asignación de vértices (`assignVertices.ts`)

«Corteza primero»: grupos sembrados por punto más lejano sobre la corteza, carpetas en un parche junto
a su grupo, notas alrededor de su padre, sueltas en los huecos (las favoritas al cerebelo), el grupo
`centered` junto al núcleo y cada sección en un vecino libre de su nota. Si la corteza se llena, los
nodos desbordan al resto del cerebro en vez de desaparecer (el prototipo los descartaba).

Desviación deliberada del prototipo, que dispersaba los grupos grandes: el hueco de una nota se busca
solo por la superficie, dentro de `min(AIR_REACH, territorio)` (territorio = mitad de la distancia al
grupo más cercano) y, agotado, en el giro libre más cercano aunque toque a una hermana. Con ≤ ~10
notas por ancla el resultado es idéntico al del prototipo. Tests: `tests/components/assignVertices.test.ts`.

### Color, oclusión y capas

- **Canal de color del prototipo (three r128 sin gestión de color), a propósito:** los sRGB del tema
  entran tal cual (`setRGB` sin espacio), `outputColorSpace = LinearSRGBColorSpace` y el composer
  con destino de 8 bits (`UnsignedByteType`). Así los valores de `BRAIN_LOOK` son los aprobados 1:1
  (calibrado con capturas lado a lado). No reintroducir `SRGBColorSpace` ni el destino half-float:
  cambian el aspecto y el bloom.
- **Oclusión:** las caras de la malla se dibujan primero como piel invisible que solo escribe
  profundidad (`outwardFaces`: cerebelo y tronco vienen enrollados hacia dentro y se voltean). Lo
  demás se dibuja dos veces: visible y oculto (`GreaterDepth`, más tenue).
- **Orden de capas fijo** (tabla `ORDER`): three no desempata por orden de creación. El bloom se suma
  en el pase `GRADE` (el dibujo de mezcla del bloom se oculta con `blendMaterial.visible = false`).
  Temas claros: sin bloom, sin luz interior ni suelo.
- Adaptaciones que el grafo de ejemplo del prototipo no tenía: impulsos solo en las 160 relaciones más
  fuertes; en tema claro las sinapsis bajan de opacidad con la densidad y las rutas neutras usan un
  gris en vez de negro.
- Contrato con `scripts/lib/capture-kit.cjs` (`probeBrainNode`): la etiqueta enfocada lleva en línea
  `opacity: 1` y `font-weight: 400`, y el canvas `cursor: pointer`.

### Rendimiento y ritmo

Requisito: no consumir más que el cerebro anterior. Sin MSAA, destino de 8 bits, cero asignaciones por
fotograma, picking como mucho una vez por fotograma, `rebuildData` solo si cambia el modelo.

- **Pausa:** el bucle se detiene con la ventana minimizada u oculta en la bandeja mediante el evento
  IPC `window:visibility` (`onWindowVisibility` del preload). `document.hidden` no sirve porque la
  ventana principal tiene `backgroundThrottling: false`.
- **`prefers-reduced-motion`:** sin rotación, impulsos, ondas, latido, chispas ni entrada, y render
  bajo demanda (0 fotogramas en reposo).
- **Ritmo (`pace`, `BrainScenePace` en `brainSceneHandle.ts`)**, decidido por `BrainView` y leído por
  el bucle vía `renderRef` (cambiarlo no recrea la escena ni el contexto WebGL):
  - `full` (modo Cerebro): cada fotograma, pixel ratio `min(devicePixelRatio, 2)`.
  - `calm` (Agentes sin ficha): ~30 fps y pixel ratio 1. La amortiguación de `OrbitControls` es por
    llamada, no por segundo, así que se compensa con `1 − (1 − damping)^(dt·60)` para que la inercia
    de un arrastre dure lo mismo.
  - `still` (Agentes con la ficha de una tarea abierta): render bajo demanda, sin autorrotación ni
    ambiente; pixel ratio 1 para que abrir y cerrar la ficha no realoque los destinos.
  - Motivo: bajo la vista de agentes el proceso GPU estaba en ~28 % de CPU de forma continua, porque
    las tarjetas usan `backdrop-filter: blur` y el desenfoque se recalcula en cada fotograma que el
    cerebro cambia. Con la ficha abierta, el desenfoque del cerebro es un `filter` sobre su envoltorio
    en `BrainView`, no un `backdrop-filter`.
  - El redibujado síncrono del `ResizeObserver` (evita el parpadeo al redimensionar) fuerza el paso
    aunque el ritmo sea `calm` (`step(true)`).
- **Contexto WebGL al desmontar:** el cleanup hace `renderer.dispose()` y **después**
  `renderer.forceContextLoss()`. `dispose()` solo no suelta el contexto: sus búferes se quedan en el
  proceso GPU de Chromium (~100 MB por apertura, medido). La sonda de `detectWebGL()` también pierde
  su contexto al terminar. No hay listeners propios de `webglcontextlost`, así que la pérdida forzada
  no dispara UI de error.
- **Sin GPU** (WebGL por software) este render es ~4× más lento que el anterior (≈280 ms por
  fotograma): el coste son los quads instanciados de las líneas, que el rasterizador por software paga
  por segmento. Por eso se pasa a 2D: `.agents/context/ai/brain-2d.md`.
- Marcas `performance.measure`: `brain:mesh`, `brain:data`, `brain:scene`. Depuración:
  `localStorage['noteflow:brain-debug'] = '1'` expone `window.__nfBrain`; sin la clave no se ejecuta
  nada.

### Espejo web

La web (`docs/`) usa el mismo cerebro. La lógica pura (malla, asignación, `brainData`, `brainBuffers`,
`brainLook`, `brainShaders`) se **genera** con `npm run brain` en `docs/`; si queda desfasada lo
detectan `tests/components/brainWebSync.test.ts` y `npm run brain:check` (en `pages.yml`). La escena
es un port a mano de `BrainScene.tsx` a three r128 (`docs/public/brain/nf-brain.js`).

- Al cambiar los módulos puros: `npm run brain` en `docs/`.
- Al cambiar `BrainScene.tsx`: portar el cambio a mano a `nf-brain.js`.
- Detalle de la web: `.agents/context/web.md` (fondo «cerebro tech»).
