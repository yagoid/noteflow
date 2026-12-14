# Release: test del updater y capturas

- [Test E2E del updater (`scripts/update-e2e.cjs`)](#test-e2e-del-updater-scriptsupdate-e2ecjs)
- [Clips del tour What's new (`scripts/whats-new-capture.cjs`)](#clips-del-tour-whats-new-scriptswhats-new-capturecjs)
- [Vídeo de la landing + GIF del README (`scripts/demo-capture.cjs`)](#vídeo-de-la-landing--gif-del-readme-scriptsdemo-capturecjs)
- [Clips del mosaico de la landing (`scripts/mosaic-capture.cjs`)](#clips-del-mosaico-de-la-landing-scriptsmosaic-capturecjs)
- [Clip de la vista de agentes (`scripts/agents-view-capture.cjs`)](#clip-de-la-vista-de-agentes-scriptsagents-view-capturecjs)

## Test E2E del updater (`scripts/update-e2e.cjs`)

Prueba el **botón de update de la titlebar** de punta a punta sobre builds empaquetadas reales (Windows
NSIS, Linux AppImage y `.deb`; macOS fuera de alcance). Una ejecución = un escenario: prepara una build
VIEJA (`--from`), la lanza aislada con Playwright `_electron` (`--user-data-dir` y `NOTEFLOW_NOTES_DIR`
temporales, `NOTEFLOW_DISABLE_WHATS_NEW=1` para que el tour no tape el botón), parchea su main para
servir un **feed falso** de GitHub (`/releases/latest` → el target; la descarga → el fichero de `--to`
**solo si el nombre casa exactamente**, si no 404), pulsa el botón y deja que el **código de la versión
vieja** descargue, instale y relance. Después relanza la app instalada y exige `app.getVersion() ===
target` y ningún botón de update. Capturas, log, `result.json` y URLs interceptadas van a `--out`.
Exit: 0 PASS (o KNOWN BROKEN esperado), 1 FAIL, 2 ERROR del harness o del entorno (no es veredicto).

**Qué prueba:** que la versión vieja pide el nombre de asset que genera electron-builder (un nombre mal =
404 → FAIL, nunca enmascarado), que lo instala por su ruta real (NSIS `--updated --force-run`, rename
atómico del AppImage, `pkexec dpkg -i`) y que la nueva queda viva 5 s después de salir el instalador. Los
fallbacks `shell.openExternal`/`openPath` se neutralizan y cuentan como fallo.

**Qué no prueba:** el GitHub real (`/releases/latest`, redirects de descarga), que cubren los pasos 12–13
de `.agents/context/release.md` § "Checklist completo (en orden)". Y un `pass` del relanzamiento en
Windows **no garantiza** el de una instalación real: el relanzamiento de electron-builder (`StartApp`)
se delega en Explorer y el instalador sale sin esperar, así que perderlo es intermitente y depende de la
máquina; además la app vieja corre con un `--user-data-dir` aislado, así que el relanzado nunca compite
por el single-instance lock con ella. Por eso el instalador arranca él mismo la versión nueva
(`noteflowStartAfterInstall`; detalle en `.agents/context/desktop/platform.md` § "Auto-update in-app") y
el paso 13 del checklist sigue siendo una prueba a mano.

### Escenarios y uso

- **Escenario A** (release anterior → candidata): `--from release:latest --to release`.
- **Escenario B** (candidata → siguiente; prueba que lo publicado sabrá actualizarse luego): reempaquetar
  la build ya compilada con otra versión, **sin recompilar**, y usarla de target:
  ```bash
  node scripts/update-e2e.cjs --package X.Y.Z-next --no-rebuild   # → release-e2e-next/ (gitignored)
  node scripts/update-e2e.cjs --kind win --from release --to release-e2e-next
  ```
  (`--kind linux-appimage|linux-deb|linux` para Linux.)

En local (`--help` para todas las opciones; `--dry-run` resuelve artefactos y versiones sin instalar):

```bash
npm run build    # luego la candidata, con una versión distinta de la publicada:
npx electron-builder --win nsis --x64 --publish never -c.extraMetadata.version=X.Y.Z            # Windows
npx electron-builder --linux deb AppImage --x64 --publish never -c.extraMetadata.version=X.Y.Z  # Linux
node scripts/update-e2e.cjs --kind win --from release:latest --to release
xvfb-run -a node scripts/update-e2e.cjs --kind linux-appimage --from release:latest --to release
xvfb-run -a node scripts/update-e2e.cjs --kind linux-deb --from release:latest --to release
```

Para probar **el binario exacto del draft**: `gh release download vX.Y.Z -D <dir>` y `--to <dir>`.

### Efectos secundarios en Windows

Mata todos los `NoteFlow.exe`, instala **encima de la instalación per-user real**
(`%LOCALAPPDATA%\Programs\noteflow`) y el relanzamiento arranca NoteFlow con el **perfil real** unos 5 s,
hasta que el harness lo mata. Si NoteFlow no estaba instalado, lo desinstala al final
(`--keep-installed` para no hacerlo); si estaba, queda la versión target.

**Riesgo para la sync de la cuenta real.** El `--user-data-dir` aislado es un argumento y no llega al
relanzamiento, pero el entorno sí: la instancia que arranca `customInstall` (casi siempre la que gana el
lock) hereda el `NOTEFLOW_NOTES_DIR` **temporal** del harness. Resultado: el **perfil real** (GitHub/Cloud
conectados) apuntando a un dir de notas temporal, que la puerta de origen deja pasar
(`.agents/context/sync/origin.md`). Esos segundos **sincroniza la cuenta real**: pull de las notas a
`%TEMP%`, un almacén nuevo en `%APPDATA%\noteflow\sync-bases`, `lastSync`/journal en el `settings.json`
real y, con "Run en otro equipo" activo, podría recoger tareas. La app no ofrece una vía limpia para
aislarlo (no lee el user-data-dir ni un "sin sync" del entorno, y Electron resuelve `appData` con la API
de carpetas de Windows, no con `APPDATA`), y no se añade una solo para el E2E. **En local, lanzar el E2E
de Windows con la cuenta de pruebas (`docs-ai/cuenta-pruebas.md`, fuera de git) o con la sync
desconectada**; el harness avisa (`WARN`) si ve GitHub o Cloud conectados. En CI (runner limpio) no aplica.

### Linux: `.deb` y AppImage

- **`.deb`** necesita Debian/Ubuntu y **sudo no interactivo** (`sudo -n true`; la app corre desacoplada
  del tty, así que un `sudo -v` cacheado no suele bastar): el `pkexec` de la app se redirige a `sudo -n`
  con un shim en el `PATH` del proceso lanzado.
- **AppImage** trabaja sobre una copia temporal; su shim de `pkexec` **siempre falla** (si la versión
  vieja intenta `dpkg -i` en vez de reemplazarse, es FAIL). Sin FUSE usa `APPIMAGE_EXTRACT_AND_RUN=1`
  (`--appimage-mode`) y aborta con exit 2 si la app no ve `APPIMAGE`/`APPDIR` (lo que exige
  `isRunningFromOwnAppImage`).
- **Montado (FUSE) ≠ extraído:** el relanzamiento del AppImage solo se prueba de verdad montado (como lo
  ejecutan los usuarios y como corre en CI, con `libfuse2`). Un `app.relaunch({execPath})` relanza bien
  extraído pero no montado; por eso la app relanza con un `/bin/sh` desacoplado
  (`.agents/context/desktop/platform.md` § "Auto-update in-app"). En Linux "relanzado" = un proceso nuevo
  de la app (no `sh`/`sudo`/`pkexec`, mirado por `/proc/<pid>/exe`) que sigue vivo 5 s después;
  `waitForLinuxRelaunch` descarta las shells.

**KNOWN BROKEN** (tabla `KNOWN_BROKEN` del script; nada más se admite): `2.0.0 → linux-appimage` (ver
`.agents/context/release.md` § "Puntos conocidos para las notas de release"). Si una entrada empieza a
pasar, el script avisa para quitarla.

### En CI

`.github/workflows/update-e2e.yml` (`workflow_dispatch` con inputs `from`, por defecto `release:latest`,
y `version` de la candidata, por defecto `<package.json>-e2e.1`; también `workflow_call`). Matrix `win` /
`linux-appimage` / `linux-deb`: candidata a `release/`, siguiente (`<version>-next`, o `.next` si ya lleva
sufijo) a `release-e2e-next/`, escenarios A y B (Linux bajo `xvfb-run`) y sube `update-e2e-out/` como
artefacto. **No** está enganchado a `release.yml`: lanzarlo a mano al empujar el tag (`gh workflow run
update-e2e.yml --ref vX.Y.Z -f version=X.Y.Z`). Construye la candidata desde el checkout con el mismo
`electron-builder` que la release; no reusa los assets del draft.

## Clips del tour What's new (`scripts/whats-new-capture.cjs`)

Graba desde la app real (Playwright `_electron` + ffmpeg) los clips en bucle del tour →
`src/assets/whats-new/<id>.<lang>.webm` + póster `<id>.<lang>.png` (ids y tomas en el propio script;
idiomas `en`/`es`). Regenerarlos cuando cambie de forma visible la UI que aparece en ellos:

```bash
# --app = carpeta con dist/ + dist-electron/ compilados (mejor un worktree limpio de HEAD con
# `npm run build`, para no grabar un árbol a medias). Por defecto: la raíz del repo.
node scripts/whats-new-capture.cjs --app <dir> [--only brain,ai] [--lang en|es|all] [--out <dir>] [--frames <dir>]
```

- Requiere `playwright` (devDependency) y `ffmpeg` en el PATH. Abre ventanas reales en pantalla (~30 s
  por clip): no usar ratón ni teclado sobre ellas mientras graba. Revisar los clips a ojo (`--frames
  <dir>` guarda los frames y 4 PNG de muestra por clip).
- Todo lo de `src/assets/whats-new/` se empaqueta en la app. `section-map` y `floating-sidebar` ya no son
  diapositivas: su toma (`webOnly`) solo sirve a la web (`docs/public/clips`) y se pide con `--only <id>
  --out <dir fuera de src/assets>`.

### Reglas de seguridad y privacidad (valen para todos los scripts de captura)

- Perfil (`--user-data-dir`) y dir de notas (`NOTEFLOW_NOTES_DIR`) **siempre temporales**, con
  `NOTEFLOW_DISABLE_WHATS_NEW=1` y `whatsNewSeen` sembrado. Solo se cierran los Electron que lanza el script.
- Las notas demo se siembran **escribiendo carpetas v2 directamente, nunca con el CLI**:
  `NOTEFLOW_NOTES_DIR` no aísla la sesión de NoteFlow Cloud del CLI y empujaría a la cuenta real. No se
  conecta GitHub ni Cloud; la IA habla con un mock OpenAI-compatible local (127.0.0.1, clave falsa).
- Nada del equipo en pantalla: en Windows la kit apunta `USERPROFILE` a una carpeta `alex` del temporal
  (el pie del sidebar muestra "alex"); los bloques de agente llevan máquina y rutas de demo; las carpetas
  de proyecto las contesta un handler de captura en main; ningún producto real nombrado en las tomas de
  agentes (comando personalizado `agent {prompt}`).

### Maquinaria compartida y trampas

- `scripts/lib/capture-kit.cjs` (lanzar Electron sobre dirs temporales, mock LLM, cursor falso y
  pastillas de teclas, grabadores, ffmpeg, máscaras/sombras) y `scripts/lib/demo-notes.cjs` (cuaderno demo
  EN/ES con ids estables) los usan este script, los de la landing y el de la vista de agentes. Tras un
  cambio en la kit, probar `whats-new-capture.cjs --only sections --lang en --out <dir temporal>` (sin
  pisar `src/assets/`).
- **Dos grabadores:** CDP `Page.startScreencast` a DPR 1.5 (no `recordVideo`, que sale borroso) para lo
  normal; `startFrameRecording` (`webContents.beginFrameSubscription` desde main, ~30 fps a disco) cuando
  hay movimiento continuo, porque el screencast de CDP da 6–11 fps con el cerebro girando. Ese movimiento
  se monta con `writeSequence` (secuencia numerada a ritmo fijo), no con la lista concat (`writeConcat`
  redondea a 1/25 s y el cerebro da tirones).
- `focusEditorEnd`/`focusLastTask` esperan a que el editor tenga el foco de verdad (TipTap lo aplica en un
  `requestAnimationFrame`); sin esa espera la primera tecla cae en otro sitio (el título de una nota nueva).
- Playwright inserta los caracteres no ASCII sin `keydown`: el terminal falso teclea con `window.T.key`.
- **Escrituras del CLI simuladas:** `simulateCliAdd` y `simulateCliTaskWrite` reproducen lo que escriben
  `cmdAdd` y `applyAgentWrite` del CLI usando sus propias funciones (`serializeNoteMd`,
  `withAgentMarker`, `serializeAgentDoc`…, importadas de `cli/noteflow.js` como módulo). Si cambia cómo
  escribe el CLI una tarea o una línea, revisarlas. La toma **espera** a que la app pinte cada cambio (su
  `fs.watch`): si un cambio rompe el watcher, la grabación falla en vez de salir sin el cambio.
- **Run interceptado:** en `agent-tasks` se sustituyen en main los handlers `agent-run:*` (ni terminal
  real, ni diálogo de aprobación, ni CLI).
- **Paneles invisibles:** con el sidebar flotante cerrado, los segmentos de la línea de secciones
  (`.nsm-line .nsm-seg`) siguen recibiendo el puntero y abren el panel en mitad de la toma.
  `keepClosedSidebarInert` los apaga en `agent-tasks` y `drawings`; es un bug de la app, no de la toma:
  quitarlo cuando se arregle.
- El cuaderno demo tiene una versión **completa** opt-in (`seedNotes(..., { full: true })`, ~50 notas con
  enlaces entre ellas y más grupos) para que el cerebro salga lleno. El grupo Work conserva sus filas. El
  tour solo la usa en `brain`; sin la opción, el cuaderno es el de 14 notas.

### Presupuesto

≤ ~700 KB por clip y ≤ ~8 MB el directorio. Hoy ya está **por encima** (~11,4 MB con los pósters): antes
de añadir otro clip, recortar duración, `crf` (por clip) o los pósters.

### `mobile` va aparte (`scripts/whats-new-mobile-clip.cjs`)

No graba la app de escritorio: compone una escena de tres móviles a partir de capturas reales de la app de
Android del repo móvil (`store-assets/play/raw/*.png`). Las capturas **no** se copian a este repo; solo
salen `src/assets/whats-new/mobile.webm` + `mobile.png` (neutros: las capturas están en inglés). Bucle de
10 s sin costura (todo movimiento con periodo 10 s; póster = fotograma 0). Regenerarlo si cambian esas
capturas (~1,5 min, sin ventanas en pantalla):

```bash
unset ELECTRON_RUN_AS_NODE; npx electron scripts/whats-new-mobile-clip.cjs [--mobile <checkout de noteflow-mobile>] [--out <dir>] [--frames <dir>]
# por defecto --mobile ../noteflow-mobile y --out src/assets/whats-new
```

## Vídeo de la landing + GIF del README (`scripts/demo-capture.cjs`)

Graba con un guion fijo (~35 s) sobre el cuaderno demo **completo** (UI en inglés) el vídeo del escaparate
de la landing y el GIF del README, uno por tema (**NoteFlow Dark** / **NoteFlow Light**):
`docs/public/video/demo-{dark,light}.{mp4,webm,webp}` (webp = póster, primer fotograma) + (solo oscuro)
`docs/public/screenshots/demo-dark.gif`. Con `--marketing <dir>` escribe además un mp4 de alta calidad
para el equipo de marketing (fuera del repo). Regenerarlo cuando la UI que sale cambie de forma visible.
Para rehacer solo el GIF, `--theme dark --video-out <dir temporal>` (no pisa el vídeo de la landing).

```bash
node scripts/demo-capture.cjs --app <dir> [--theme dark|light|all] [--video-out <dir>] [--shots-out <dir>]
                              [--marketing <dir>] [--samples <dir>] [--frames <dir>] [--no-gif] [--explore <dir>]
```

- Mismas reglas de seguridad (§ "Reglas de seguridad y privacidad (valen para todos los scripts de
  captura)"). Sin IA: el cerebro acaba en su **vista de agentes** (la del clip de
  `scripts/agents-view-capture.cjs`, de quien importa los proyectos, su `agent.md` y el handler de
  carpetas), no en el chat.
- Público desarrollador: las notas de Work que salen en pantalla se reescriben en el propio script
  (`DEV`, mismos ids para que los enlaces del resto del cuaderno sigan llegando), sin tocar
  `scripts/lib/demo-notes.cjs`, que comparten los demás clips. Los proyectos de Work van a la carpeta
  Engineering, plegada, para que los grupos plegados sigan a la vista sin scroll.
- Imprime dónde empieza cada parte (`marks:`). Con la máquina cargada la toma se alarga (≥ 45 s en vez de
  ~35): repetirla con la máquina libre. `--explore <dir>` no graba: deja capturas del primer fotograma y
  de la vista de agentes.
- El final funde con el primer fotograma, que es también el póster: póster → vídeo → bucle sin saltos.
- El webm lleva **techo de bitrate**: sin él, el cerebro girando detrás de la vista se come el fichero.
- GIF del README: tope **≤ ~5 MB**; si crece, bajar `fps`/ancho en `encodeGif` o acortar los rangos.
- Revisar a ojo (`--samples <dir>`). Los nombres de los ficheros los fijan `docs/src/components/Home.astro`
  y `README.md`: si cambian allí, cambiar `THEMES` en el script.

## Clips del mosaico de la landing (`scripts/mosaic-capture.cjs`)

Clips cortos (4–8 s, sin audio, UI en inglés, solo datos demo) de una función cada uno, para el mosaico de
la landing y las redes del equipo de marketing; cada uno en **NoteFlow Dark** y **NoteFlow Light** (salvo
`themes`). La web programa contra estos ids y proporciones: **no renombrar**.

| id | aspecto | tamaño web |
|---|---|---|
| `brain-orbit` | 1:1 | 720×720 |
| `sections-tab` | 4:3 | 720×540 |
| `temp-note` | 4:3 | 720×540 |
| `kanban` | 16:10 | 800×500 |
| `slash-snippets` | 4:5 | 576×720 |
| `sticky` | 4:5 | 576×720 |
| `section-preview` | 16:10 | 800×500 |
| `themes` | 1:1 | 720×720 |

`brain-orbit` y `slash-snippets` ya no están en el mosaico de la web (sus ficheros se borraron de
`docs/public/mosaic/`), pero el script aún sabe grabarlos. Qué clips usa hoy la web:
`.agents/context/web/inventory.md` § "Landing".

```bash
node scripts/mosaic-capture.cjs --app <dir> [--only id,id] [--theme dark|light|all] [--out <dir>]
                                [--marketing <dir>] [--samples <dir>] [--frames <dir>]
```

- Salida web en `docs/public/mosaic/`: `<id>-{dark,light}.{webm,mp4,webp}` (`themes.{webm,mp4,webp}`);
  el webp es el póster. Presupuesto: **≤ ~600 KB por webm** y **≤ ~10 MB** el directorio.
  `--marketing <dir>` añade un mp4 de alta calidad por clip, fuera del repo (el repo `noteflow-growth` no
  se toca desde aquí).
- Captura a un DPR por clip para que el recorte sea ≥ 2× el tamaño web. El cerebro se pinta a DPR ≤ 2
  (`BrainScene` lo capa). Las ventanas respetan el mínimo de la principal (700×500).
- **Bucle sin saltos:** o la toma acaba como empieza, o los últimos 0,3–0,8 s se funden con los primeros
  (`loopCrossfade` de la kit).
- `temp-note` pega con un `ClipboardEvent` sintético (no toca el portapapeles del sistema). `themes`
  cambia de tema por la vía de sincronización de apariencia (escribe `ui-settings.json` y manda
  `notes-updated`).
- Revisar a ojo con `--samples <dir>`. Mismas reglas de seguridad que los demás.

## Clip de la vista de agentes (`scripts/agents-view-capture.cjs`)

Clip de ~10 s (UI en inglés, sin audio) para redes y marketing, uno por tema: la vista de agentes sobre el
cerebro con cuatro proyectos inventados y tareas en todos los estados, abriendo el detalle de una. Hoy no
lo usa la web: sale **fuera del repo** (`--out`, por defecto `<temp>/noteflow-agents-view`).

```bash
node scripts/agents-view-capture.cjs --app <dir> [--theme dark|light|all] [--out <dir>] [--scale <dpr>]
                                     [--explore] [--frames <dir>] [--no-gif]
```

- Siembra el cuaderno completo + las notas de proyecto con su `agent.md` escrito con el serializador del
  CLI (`serializeAgentDoc`). Máquina `alex-pc`; sin nombre de agente en pantalla (comando `custom`).
- Graba desde main (`startFrameRecording`) y todo es tiempo real: con la máquina cargada la toma sale a
  cámara lenta y a tirones. El script lo avisa (toma de más de 11,5 s o menos de 24 fps): repetirla con la
  máquina libre.
- `--explore` no graba: siembra, abre la vista y deja capturas PNG en `--out` para revisar el contenido.
