# Cerebro en 2D (sin aceleración gráfica)

- [Cerebro sin aceleración gráfica (2D temporal)](#cerebro-sin-aceleración-gráfica-2d-temporal)
  - [Detección: dos señales](#detección-dos-señales) · [Qué hace la UI](#qué-hace-la-ui) ·
    [Reiniciar](#reiniciar) · [Cómo probarlo](#cómo-probarlo)
- [El cerebro 2D: «Constelación» (`BrainCanvas.tsx`)](#el-cerebro-2d-constelación-braincanvastsx)
  - [Disposición precalculada](#disposición-precalculada) · [Dos capas de dibujo](#dos-capas-de-dibujo) ·
    [Cámara, hover y herramientas](#cámara-hover-y-herramientas) · [Modo Agentes](#modo-agentes)

## Cerebro sin aceleración gráfica (2D temporal)

Trampa vista en Windows (AMD RX 7600 XT): el proceso GPU de Chromium murió a mitad de sesión y
Chromium lo relanzó con `--use-angle=swiftshader-webgl` (WebGL por software) hasta reiniciar la app. El
cerebro 3D iba a ~2 fps y el proceso GPU quemaba ~6 núcleos.

### Detección: dos señales

Basta con que una diga «software».

- **Main** (`electron/gpuStatus.ts`, puro y testeado): `app.getGPUFeatureStatus()` reevaluado en
  `gpu-info-update` y en `child-process-gone` con `type === 'GPU'` (`clean-exit` no cuenta como
  caída). **Decide solo `webgl`**: hardware = cualquier `enabled*` (incluido `enabled_readback`);
  software = `unavailable_*` / `disabled_*`. `gpu_compositing` solo se loguea: con
  `--disable-gpu-compositing` da `disabled_software` y WebGL sí va por la GPU, así que exigirlo daba un
  falso positivo.
- Trampa: **antes del primer `gpu-info-update` todo sale `disabled_*` aunque haya GPU**, por eso el
  estado es `unknown` hasta entonces. En una caída, la instantánea de `child-process-gone` aún puede
  leer `enabled_readback`; el `gpu-info-update` de ~100 ms después ya da `unavailable_software`.
- `GpuStatus = { accel, lost, crashed }`; `lost` = software ahora tras haber tenido hardware en la
  sesión o tras una caída (reiniciar suele arreglarlo); software desde el arranque sin caídas no es
  `lost`. IPC `gpu:get-status` + evento `gpu:status-changed` (solo si cambia).
- **Renderer** (`src/lib/gpuRenderer.ts`, puro; sondeo en `Brain/useGpuAcceleration.ts`): un contexto
  WebGL de usar y tirar lee `UNMASKED_RENDERER_WEBGL`; «software» si contiene SwiftShader, Microsoft
  Basic Render, llvmpipe o softpipe. Hace falta porque Chromium no siempre lo dice: con
  `--use-angle=swiftshader` `getGPUFeatureStatus` da `webgl: enabled`. El contexto se libera siempre
  (`WEBGL_lose_context` en `finally`). Se sondea al abrir el cerebro y con cada `gpu:status-changed`.
  Tras una caída Chromium puede negar WebGL a la página: con `crashed`, eso también cuenta como `lost`.

### Qué hace la UI

- `use3D = webgl && prefer3D && !gpu.software`. **No se toca `prefer3D` ni ningún ajuste guardado**
  (`noteflow:brain-force-2d` / `-3d-chosen`): el 2D es solo mientras falte la GPU y vuelve al 3D solo
  cuando la señal cambia o tras reiniciar. Mientras va por software no sale el diálogo de gama baja que
  ofrece pasar a 3D.
- `GpuFallbackNotice` aparece con 3D preferido y 2D mostrado, y solo con el estado de main ya leído
  (para que no parpadee entre variantes). Va bajo la capa de la vista de agentes y se oculta con la
  ficha de una tarea abierta. Variante `lost` promete que reiniciar suele arreglarlo; la otra no promete
  nada. Una acción «Restart NoteFlow» y descartar por sesión y por variante (descartar «unavailable» no
  oculta un «lost» posterior). En Ajustes → Apariencia la pista de 2D/3D lo refleja.

### Reiniciar

`app:relaunch`: `relaunchAfterQuit(restartArgv(process.argv, defaultApp))` + `app.quit()`. Reutiliza
el relanzamiento tras salir (`.agents/context/desktop/windows.md` § "Lanzamiento durante la salida").
`restartArgv` (`electron/relaunchArgs.ts`) conserva los switches y, en dev, la ruta de la app, y quita
los archivos de «Abrir con NoteFlow». `app.quit()` dispara `before-quit` → `isQuitting`, así que las
ventanas se cierran de verdad en vez de ir a la bandeja.

### Cómo probarlo

1. `npm run build`.
2. Arrancar con `NOTEFLOW_NATIVE=1` (carga `dist/`), un `--user-data-dir` y un `NOTEFLOW_NOTES_DIR`
   temporales y `--use-angle=swiftshader-webgl` → cerebro en 2D con el aviso «unavailable»; sin el
   flag → 3D.
3. Pérdida en sesión: con el 3D abierto, abrir 3–4 veces una ventana oculta en `chrome://gpucrash`
   desde main → pasa a 2D con el aviso «lost».

## El cerebro 2D: «Constelación» (`BrainCanvas.tsx`)

Piezas: `useForceLayout.ts` (disposición, pura salvo el hook), `brainCanvasDraw.ts` (dibujo, puro sobre
un `CanvasRenderingContext2D`) y `BrainCanvas.tsx` (cámara, bucle, entrada, handle). Tests en
`tests/components/brainConstellation.test.ts`. Se diseñó para ir sin GPU: todo el diseño evita trabajo
por fotograma.

### Disposición precalculada

- `buildConstellation` corre d3-force **antes de pintar**, con la simulación parada y `tick()` a mano
  hasta reposo; no se simula nada mientras se mira. Cada grupo se ancla en una elipse, el grupo del
  perfil IA (`centered`) en el centro y las notas sueltas en un hueco propio.
- **Las secciones no se simulan** (son tantas como las notas y el coste crece con los nodos): se
  colocan después en abanico alrededor de su nota. Con ~420 notas + secciones tarda ~0,5 s en Node y
  bloquea el hilo al abrir: candidato a Worker si molesta.
- `useConstellationLayout`: mismo grafo (`graphKey`: ids de nodos y aristas) ⇒ **mismas posiciones**,
  solo se refrescan los datos. Grafo distinto ⇒ **solo se mueve lo nuevo** (y lo que cambió de grupo
  o de padre): el resto va fijado (`fx`/`fy`) en un asentado corto y cada grupo conserva su ancla
  previa, porque el anillo y el orden por tamaño cambian con el recuento. Un grupo nuevo, o las
  primeras sueltas (también las de un grupo borrado), van al mayor hueco angular entre las anclas en
  uso: su hueco recalculado puede caer encima de un grupo existente. Quitar nodos o aristas no mueve
  nada, y una arista nueva entre nodos que ya estaban (de contenido o una relación) tampoco. El polvo
  se siembra por id de nodo para que no cambie el de los demás. La cámara solo se reencaja si el usuario no la
  había movido.
- `useBrainGraph.ts` aporta dos campos que solo usa el 2D: `updated` y `textLength` (palabras ≈
  caracteres/6 para el polvo y el tamaño de la nota).

### Dos capas de dibujo

- La fija (`drawStatic`) se pinta en un canvas fuera de pantalla **solo cuando algo cambia** (cámara,
  hover, datos, tema, tamaño, transición); la animada (`drawAnimated`) se compone encima a ~30 fps.
- Sin ambiente con `prefers-reduced-motion` ni con `pace = 'still'`; el bucle se **para** sin nada que
  animar, con la ventana oculta (`onWindowVisibility`) o la pestaña oculta.
- Sin `shadowBlur`, gradientes ni `backdrop-filter` (se recalcularía con cada fotograma de la capa
  animada y aquí no hay GPU). El polvo va en lotes por grupo y opacidad (un `fillStyle` por lote).
  Medido con ~850 nodos: redibujo fijo ~2 ms con GPU.

### Cámara, hover y herramientas

- Se encaja sola al abrir, al redimensionar y al cambiar de modo, dejando sitio para las llamadas de
  los grupos (`CALLOUT_PX`). Pan y zoom en los dos modos; «ver todo» con el botón o la tecla `0`.
- El hover interpola cada nodo hacia su objetivo desde el valor que tenga, así saltar de un nodo a otro
  no da saltos; en reposo no cuesta nada. El tooltip es DOM y no re-renderiza React. Las notas citadas
  por el chat y los proyectos con un agente trabajando (`highlightedNoteIds`) nunca se apagan.
- Herramientas solo en modo Cerebro: leyenda, buscador (`/`) y zoom. Clic en grupo = su vista de
  contenido; en carpeta = acerca la vista; en nota o sección = ficha (`onNodeActivate`). No se
  arrastran nodos.
- Etiquetas en `'JetBrains Mono'`; colores de las variables CSS del tema (`readBrainPalette`), que se
  releen al cambiar tema, acento o fuente.

### Modo Agentes

- `BrainView` le pasa el mismo `handleRef` que al 3D, el `pace` y los proyectos. Se encaja en el hueco
  libre de la izquierda (el `--av-wl` de `agentsView.css`, recalculado igual que en
  `GpuFallbackNotice`) y por encima del dock de la consola, más cerca que en Cerebro (`AGENTS_ZOOM`).
- Los proyectos destacan **por añadidura** (aro de su color y etiqueta en negrita), no apagando el
  resto; la capa entera baja a `AGENTS_BRAIN_OPACITY`, como el 3D.
- Un modelo nuevo con el mismo grafo no reencaja ni quita el hover: `layoutChanged` se calcula en un
  `useLayoutEffect`, para que ningún fotograma lea la disposición nueva con los arrays de la anterior.
- El handle proyecta con la cámara **actual** (avanza la transición si hay una); `front: false` fuera
  del hueco. `fireWave` = dos anillos en el color del grupo.
