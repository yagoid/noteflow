# Cerebro en 2D (sin aceleración gráfica)

## Cerebro sin aceleración gráfica (2D temporal)
**Problema (visto en v2.3.0, Windows, AMD RX 7600 XT):** el proceso GPU de Chromium murió a mitad de
sesión; Chromium lo relanzó con `--use-angle=swiftshader-webgl` (WebGL **por software**) y ahí se queda
hasta reiniciar la app. El cerebro 3D (three.js + bloom) iba a ~2 fps y el proceso GPU quemaba ~6 núcleos.

**Detección, dos señales combinadas** (basta con que una diga «software»):
- **Main** (`electron/gpuStatus.ts`, puro y testeado; `main.ts` lo alimenta): `app.getGPUFeatureStatus()`
  reevaluado en `app.on('gpu-info-update')` y en `app.on('child-process-gone')` con `type === 'GPU'` (se
  loguea `[GPU] Process gone: <reason> <exitCode>`; `clean-exit` no cuenta como caída). **Decide solo
  `webgl`**: «hardware» = cualquier `enabled*` (incluido `enabled_readback`); software = `unavailable_*` /
  `disabled_*`. `gpu_compositing` solo se loguea: con `--disable-gpu-compositing` da `webgl
  enabled_readback` + `gpu_compositing disabled_software` y WebGL **sí** va por la GPU (renderizador AMD
  real), así que exigir compositing por GPU daba un falso positivo. Valores **medidos** (Electron 35,
  Windows): con GPU, `enabled`/`enabled`; con `--disable-gpu`, `--use-angle=swiftshader-webgl` o tras ~3
  caídas seguidas del GPU (`chrome://gpucrash`), `webgl unavailable_software` (más tarde `disabled_off`) y
  `gpu_compositing disabled_software`; en una caída la instantánea de `child-process-gone` aún puede leer
  `enabled_readback`, pero el `gpu-info-update` de ~100 ms después ya da `unavailable_software`. **Antes
  del primer `gpu-info-update` todo sale `disabled_*` aunque haya GPU**: por eso
  el estado es `unknown` hasta entonces. `GpuStatus = { accel, lost, crashed }`; `lost` = software ahora
  tras haber tenido hardware en la sesión **o** tras una caída del GPU (reiniciar suele arreglarlo);
  software desde el arranque sin caídas no es `lost`. IPC `gpu:get-status` + evento `gpu:status-changed`
  (solo si cambia).
- **Renderer** (`src/lib/gpuRenderer.ts`, puro y testeado; sondeo en `Brain/useGpuAcceleration.ts`): un
  contexto WebGL de usar y tirar lee `WEBGL_debug_renderer_info` → `UNMASKED_RENDERER_WEBGL`; «software» si
  contiene SwiftShader / Microsoft Basic Render / llvmpipe / softpipe. Hace falta porque Chromium **no
  siempre lo dice**: con `--use-angle=swiftshader` `getGPUFeatureStatus` da `webgl: enabled` y el
  renderizador es SwiftShader. El contexto se libera siempre (`WEBGL_lose_context`, en `finally`). El
  sondeo se hace al montar la vista (cada vez que se abre el cerebro) y **otra vez con cada
  `gpu:status-changed`**: ya no es fijo por sesión. Tras una caída Chromium puede negar WebGL a la página
  (sin contexto): con `crashed`, eso también cuenta como `lost`.

**Qué hace la UI:** `use3D = webgl && prefer3D && !gpu.software`. **No se toca `prefer3D` ni ningún
ajuste guardado** (`noteflow:brain-force-2d` / `-3d-chosen`): el 2D es solo mientras falte la GPU; si la
señal cambia (o tras reiniciar) vuelve al 3D solo. Mientras es por software tampoco sale el diálogo de gama
baja que ofrece pasar a 3D. Con 3D preferido y 2D mostrado (y el estado de main ya leído, para que no
parpadee entre variantes), `GpuFallbackNotice`: arriba a la izquierda bajo la línea de cabecera — en
Cerebro bajo el título; en Agentes bajo la cabecera de la vista y dentro de la columna del cerebro (ancho
`min(300px, --av-wl − 36px)`, recalculado con el mismo `clamp` porque la variable vive dentro de la vista);
en estrecho dentro de la franja. Va **bajo** la capa de la vista de agentes (z 4 < 5, que deja pasar los
clics donde no hay piezas), así el desplegable de tareas de la cabecera lo tapa; se oculta con la ficha de
una tarea abierta (las columnas se desplazan a la izquierda). Diseño: texto sobre un velo del fondo del
cerebro con un filete ámbar (`--accent-3`) a la izquierda, sin caja; título «Brain shown in 2D», motivo en
`--text-muted` (variante `lost`: «Restarting NoteFlow usually brings it back»; si no, no promete nada:
«The brain returns to 3D once it is»), una sola acción «Restart NoteFlow» y descartar como icono ✕
(descartado para la sesión, por variante: descartar «unavailable» no oculta un «lost» posterior). En
Ajustes → Apariencia, bajo 2D/3D, la pista pasa a «Shown in 2D for now…» en ámbar en ese mismo caso.

**Reiniciar** (`app:relaunch`): `relaunchAfterQuit(restartArgv(process.argv, defaultApp))` + `app.quit()`.
Reutiliza el relanzamiento tras salir de `.agents/context/desktop/windows.md` § Single instance (uno por salida, AppImage con su helper);
`restartArgv` (`relaunchArgs.ts`) conserva los switches y, en dev, la ruta de la app, y quita los archivos
de «Abrir con NoteFlow» del arranque. `app.quit()` dispara `before-quit` → `isQuitting`, así que las
ventanas se cierran de verdad en vez de ir a la bandeja. Probado con el build: el proceso sale y se
relanza con los mismos switches.

**Cómo probarlo:** `npm run build` y arrancar con `NOTEFLOW_NATIVE=1` (carga `dist/`), un `--user-data-dir`
y `NOTEFLOW_NOTES_DIR` temporales y `--use-angle=swiftshader-webgl` → cerebro en 2D con el aviso
«unavailable»; sin el flag → 3D. Pérdida en sesión: con el 3D abierto, abrir 3–4 veces una ventana oculta
en `chrome://gpucrash` desde main → pasa a 2D con el aviso «lost».

## El cerebro 2D: «Constelación» (`BrainCanvas.tsx`)
Rediseño de 2026-12-09 a partir del prototipo elegido («A · Constelación», estilo «Tech · ronda 2», con el
hover algo mejorado; la «ronda 3» —retícula, ficha dibujada, pulsos por las relaciones— se descartó por
excesiva). Piezas: `useForceLayout.ts` (disposición, pura salvo el hook), `brainCanvasDraw.ts` (dibujo,
puro sobre un `CanvasRenderingContext2D`), `BrainCanvas.tsx` (cámara, bucle, entrada, herramientas,
handle). Tests en `tests/components/brainConstellation.test.ts`.

- **Disposición precalculada, no viva.** `buildConstellation` corre d3-force **antes de pintar** (simulación
  parada, `tick()` a mano hasta reposo: 320 ticks, 240 con más de 250 nodos simulados, con `alphaDecay`
  ajustado para acabar en ~0,001) y no se simula nada mientras se mira. Cada grupo se ancla en una elipse
  (`ring = 9·√N + 55`, x×1,45, y×0,78), el grupo del perfil IA (`centered`) en el centro —es el «núcleo»,
  con su cruz— y las notas sueltas en un hueco propio; `forceX/forceY` hacia el ancla. **Las secciones no
  se simulan** (son tantas como las notas y el coste crece con los nodos): se colocan después en abanico
  alrededor de su nota, hacia fuera de su padre; una relación a una sección tira de su nota. Con ~420
  notas + secciones tarda ~0,5 s en Node (bloquea el hilo al abrir: candidato a Worker si molesta).
  `useConstellationLayout` guarda la anterior como estado derivado: mismo grafo (`graphKey`: ids de nodos
  y aristas) ⇒ **mismas posiciones**, solo se refrescan los datos (`refreshConstellation`); grafo distinto
  ⇒ se parte de las posiciones previas (lo nuevo junto a su padre) y se asienta poco (alpha 0,3, 40 % de
  ticks). La cámara solo se reencaja tras eso si el usuario no la había movido.
- **Datos nuevos del modelo** (`useBrainGraph.ts`, opcionales; el 3D los ignora): `updated` (ms; la de la
  sección o la de su nota) y `textLength` (caracteres). Palabras ≈ caracteres/6 para el polvo y el tamaño
  de la nota. Recuentos y última edición por grupo se calculan en la disposición.
- **Dos capas.** La fija (`drawStatic`) se pinta en un canvas fuera de pantalla **solo cuando algo cambia**
  (cámara, hover, datos, tema, tamaño, transición en curso); la animada (`drawAnimated`: un arco punteado
  que recorre despacio el anillo exterior, una onda en las notas editadas hoy y las ondas de `fireWave`) se
  compone encima a ~30 fps. Sin ritmo ambiente con `prefers-reduced-motion` ni con `pace = 'still'` (la
  ficha de una tarea abierta); el bucle se **para** sin nada que animar, con la ventana oculta
  (`onWindowVisibility`) o la pestaña oculta. Sin `shadowBlur` ni gradientes; el polvo va en lotes por grupo
  y nivel de opacidad (un `fillStyle` por lote, un `rect` por grano). Medido con ~850 nodos: redibujo fijo
  ~2 ms (con GPU; sin ella será más, pero solo al cambiar algo).
- **Cámara.** Se encaja sola al abrir, al redimensionar y al cambiar de modo (transición de zoom en escala
  logarítmica, 520 ms; al instante con movimiento reducido). El encuadre deja sitio a los lados para las
  llamadas de los grupos (`CALLOUT_PX`, que sobresalen de sus nodos un ancho fijo en pantalla). Pan
  arrastrando el fondo y zoom con la rueda **en los dos modos**; «ver todo» con el botón o la tecla `0`.
- **Hover.** Cada nodo interpola hacia su objetivo (encendido, en foco, señalado; y cada grupo) en 200 ms
  ease-out desde el valor que tenga en ese momento, así que saltar de un nodo a otro no da saltos; mientras
  dura se redibuja la capa fija, en reposo no cuesta nada; con movimiento reducido, al instante. El nodo
  señalado crece un 35 % y gana un anillo fino; sus relaciones se dibujan enteras en el color de su grupo
  y sus vecinas (contenido, relaciones y estructura) quedan en foco con el nombre destacado. Tooltip DOM
  (no re-renderiza React): título + «grupo · hace cuánto», encima del puntero para no tapar el nombre.
  Las notas citadas por el chat y los proyectos con un agente trabajando (`highlightedNoteIds`) nunca se
  apagan: halo y anillo.
- **Herramientas (solo modo Cerebro):** clave, leyenda (hover = resalta el grupo; clic = acerca la vista),
  buscador (`/`; Enter encaja las coincidencias y, si es una sola nota, abre su ficha) y + / − / ver todo.
  Sin `backdrop-filter` (se recalcularía con cada fotograma de la capa animada y aquí no hay GPU). Clic en
  grupo = su vista de contenido (como siempre); clic en carpeta = acerca la vista; clic en nota/sección =
  ficha (`onNodeActivate`). Ya no se arrastran nodos.
- **Agentes (`view` = `agents` / `agents-narrow`).** `BrainView` le pasa el mismo `handleRef` que al 3D, el
  `pace` y los proyectos (ids y el enfocado). Se encaja en el hueco libre de la izquierda —el `--av-wl` de
  `agentsView.css`, recalculado igual que en `GpuFallbackNotice`— y por encima del dock de la consola (lee
  su `top` al encajar), o en la franja de arriba en estrecho. Ahí el encaje va más cerca que en Cerebro
  (`AGENTS_ZOOM`, sin reservar las etiquetas de grupo a la derecha, que pueden pasar bajo las tarjetas; solo
  se corre a la derecha lo justo para que quepan las de la izquierda): encajado estricto quedaba muy lejos. Todo se dibuja con su intensidad normal (la capa
  entera baja a `AGENTS_BRAIN_OPACITY` en el contenedor de `BrainView`, como el 3D): los proyectos
  destacan **por añadidura** —aro de su color (más marcado en el enfocado o el señalado) y etiqueta en
  negrita con prioridad en la colocación—, no apagando el resto; el hover funciona como en Cerebro. Sin
  leyenda, buscador ni lectura. Pan y zoom también aquí (la capa de
  la vista deja pasar el puntero donde no hay piezas; columnas y tarjetas conservan su rueda); tras mover
  la cámara aparece un único botón «ver todo» abajo a la derecha del hueco, sobre el dock (arriba va el aviso
  de `GpuFallbackNotice`; en estrecho, abajo a la derecha de la franja). Un modelo nuevo con el mismo grafo
  (`key`) no reencaja ni quita el hover: solo recalcula el énfasis (`layoutChanged` desde un
  `useLayoutEffect`, para que ningún fotograma lea la disposición nueva con los arrays de la anterior). El handle proyecta con la cámara **actual** (avanza la transición si hay una) y
  `AgentSynapses` ya redibuja cuando cambia lo proyectado, también con `pace = 'still'`; `front: false`
  fuera del hueco (la línea se atenúa como la de un nodo de espaldas en 3D). `fireWave` = dos anillos que
  se expanden en 1,6 s en el color del grupo.
- **Fuentes y colores:** etiquetas en `'JetBrains Mono'` (la mono de la vista de agentes, `--av-mono`);
  colores de los CSS vars del tema (`readBrainPalette` + `--accent`/`--pink`), `data-color-scheme` para
  oscuro/claro; se releen al cambiar tema, acento o fuente.
