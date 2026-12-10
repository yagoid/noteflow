# Alarmas, auto-update y macOS

- [Motor de alarmas y notas temporales (en main)](#motor-de-alarmas-y-notas-temporales-en-main)
- [Auto-update in-app](#auto-update-in-app)
- [Soporte macOS (Apple Silicon) — añadido sin Mac para probar](#soporte-macos-apple-silicon--añadido-sin-mac-para-probar)

## Motor de alarmas y notas temporales (en main)
`setInterval` cada 60s ejecuta `checkAlarms()` + `maybeCheckExpiredNotes({kind:'timer'})` (este
último también una vez al arrancar):
- **Alarmas:** el renderer recolecta deadlines/alarmas de los task items (`alarmUtils.ts`:
  `TASK_ALARM_RE` sobre el markdown de cada sección; línea de tarea con o sin indentación —
  subtareas y tarjetas kanban incluidas —, `📅` seguido de `⏰` en la misma línea, también `[x]`;
  ventana −24h…+7d) y las envía con `alarms:schedule`; el main dispara `Notification` nativa cuando vence (incluye las ya
  vencidas/perdidas al registrar).
- **Notas temporales:** `checkExpiredNotes()` lee cada `note.md` del **disco local** y, si casa
  `/^expiresAt:/m` con fecha vencida, borra la carpeta y llama a `scheduleDeleteDir` del backend de
  sync activo — borrado remoto **incondicional** (no compara `updated` y, a diferencia de los
  pushes, no espera al primer pull).
- **⚠️ Cuándo se ejecuta — gate por pull (`electron/tempNoteExpiry.ts`, puro y testeado):**
  `maybeCheckExpiredNotes(trigger)` decide con `shouldRunExpiryCheck(trigger, {backend, connected})`
  del `getActiveSyncProvider()`. `connected` = `isConnected()` del provider, **salvo Cloud, que cuenta
  como conectado siempre que esté habilitado** (aunque aún no haya sesión: si no, el timer caducaría
  y journalaría un borrado remoto en esa ventana):
  - **Sin sync conectado:** como siempre — al arrancar y cada 60s (trigger `timer`).
  - **Con sync conectado (GitHub o Cloud):** el timer **no** la ejecuta nunca (ni al arrancar ni tras
    despertar). Solo corre **justo después de un pull completo del backend activo**: sin `errors` **y**
    sin `incomplete` (campo opcional de `SyncPullResult`, hoy solo lo pone GitHub cuando el listado
    del tree viene **truncado** o falla el GET de un `note.md` que sí está en el tree — `getRemoteFile`
    se traga los errores y devuelve `null`; antes ese dir se saltaba en silencio y el pull salía
    "limpio". Va aparte de `errors` porque estos se muestran tal cual en Settings → Sync y un GET
    transitorio no es accionable) — trigger `pull`, emitido por `expireNotesAfterPull()` desde `broadcastPullResult(result,
    backend)` (autosync GitHub, ciclo Cloud, pull inicial de arranque de ambos, pull tras managed
    unlock, enable de Cloud) y desde `githubManualPull`/`cloudManualPull`. Corre **después** de que
    `pullNotes` haya escrito las carpetas, así que si otro dispositivo la hizo permanente, el
    `note.md` ya no tiene `expiresAt` y no se toca.
  - **Por qué:** un dispositivo con la copia temporal obsoleta (p. ej. la hicieron permanente en otro
    mientras este dormía, o hace 3 min y aún no ha tocado el pull de 5 min) la borraría en local **y**
    en remoto, y el resto la perdería en su siguiente pull. Un pull completo ha reconciliado **cada**
    carpeta de nota del remoto (las que se salta es porque su `note.md` no cambió desde la última
    reconciliación — sha cache en GitHub, cursor en Cloud — o tienen un borrado pendiente), y con LWW
    por carpeta la copia local queda al menos tan nueva como la remota: un `expiresAt` que siga en
    disco es uno con el que el remoto coincide. Cubre arranque, resume y equipos encendidos sin
    estado extra ni `powerMonitor`. **Cloud:** una fila que no descifra, o cuya carpeta falla al
    aplicarse, entra en el **retry set** (`cloudSync.pullRetry`) y cada pull la vuelve a pedir: o
    se aplica o vuelve a fallar (y ese pull sale con errores), así que no hay pulls "limpios" sin
    haberla aplicado. Excepción residual: una fila que no descifra se abandona tras 5 intentos (y
    las de ruta insegura nunca se reintentan) — ver `.agents/context/sync/provider.md` § Cloud Sync.
  - **Contrapartidas (intencionadas):** con sync conectado una temporal se borra **hasta un intervalo
    de pull tarde** (~5 min). Si los pulls **fallan o salen incompletos** (offline, claves de Cloud
    bloqueadas en e2ee, Cloud habilitado sin sesión, un error persistente en cualquier carpeta, un
    repo tan grande que GitHub trunca el tree) las temporales **no caducan** hasta un pull completo;
    no hay fallback que borre igualmente. Un pull **manual de GitHub con Cloud activo** no cuenta (no
    dice nada de lo que tiene Cloud). El pull interno del Device Flow (`githubSync.ts`) no dispara la
    comprobación; la hace el siguiente tick del autosync.
  - **Riesgo residual:** hacerla permanente en A segundos antes del vencimiento (antes de que el push
    debounced de A llegue al remoto y B haga pull) aún puede perderla; y si B editó su copia temporal
    después que A, gana B por LWW (con `expiresAt`). No se guarda el `scheduleDeleteDir` contra el
    remoto: la interfaz `SyncProvider` no expone leer un `note.md` remoto y, con el gate, sería
    redundante salvo en esa ventana de segundos.
- **Hacer permanente** (`notesStore.makeNotePermanent`, mini menú junto a `Deletes …` del editor —
  `src/components/Editor/TempNoteExpiryMenu.tsx`): saca `expiresAt` del
  objeto por desestructuración (no `= undefined`, para que ningún spread posterior lo resucite) y
  reescribe solo `note.md` con `updated` nuevo (gana el conflicto por carpeta en el pull de los
  demás). Al no haber línea `expiresAt:`, el main ya no la toca; grafo/related/link picker/chat la
  incluyen al siguiente render (filtran en vivo, nada lo cachea).
- **Reprogramar** (`notesStore.setNoteExpiry(id, hours)`, mismo mini menú, opciones
  `TEMP_NOTE_EXPIRY_HOURS` = 1/8/12/24/48 h de `src/lib/dateUtils.ts`): fija
  `expiresAt = hoursFromNow(hours)` con el mismo patrón (cola de escritura, solo `note.md`, `updated`
  nuevo). No-op si la nota no es temporal (nunca convierte una normal en temporal). La granularidad
  real del borrado es la del chequeo del main: ≤60s sin sync, hasta un intervalo de pull (~5 min) con
  sync. Mismo riesgo residual que hacerla permanente: alargarla en A justo antes de que
  venza la copia de B, antes de que el push de A llegue, puede perderse frente al pull de B.

## Auto-update in-app
> **Versión Microsoft Store:** todo esto está apagado (`IS_STORE_BUILD`): `app:check-update` → `{hasUpdate:false}`,
> `app:download-and-install` se niega y Ajustes → Acerca de solo dice que la Store la actualiza. Ver
> `release.md` § Microsoft Store.

`app:check-update` consulta la última release (API GitHub, endpoint `/releases/latest` → **ignora
prereleases**; compara con `latest !== current`, así que cualquier versión local distinta dispara
el update — útil para probar el flujo bajando a una versión inferior a la publicada). **Un chequeo
fallido no es "al día":** sin red, timeout, status no-2xx (p. ej. el 403 del rate limit), cuerpo
ilegible o sin `tag_name` → `{hasUpdate: false, error: true}` (`buildUpdateCheckResult` /
`UPDATE_CHECK_FAILED`, puros en `updateAsset.ts` y testeados); Ajustes → Acerca de muestra
"Couldn't check for updates" + pista de conexión con el botón aún clicable para reintentar (antes
mostraba "Up to date"), y la titlebar simplemente no ofrece update. La elección
del artefacto es lógica pura en **`electron/updateAsset.ts`** (`pickUpdateTarget`, test en
`tests/electron/updateAsset.test.ts`); `main.ts` solo sondea el entorno. Los nombres deben casar
**exactamente** con los publicados (un nombre mal es un 404 y el bug viaja en la versión VIEJA, así que
solo se arregla un release después): Windows `NoteFlow-${latest}-Setup.exe`, macOS
`NoteFlow-${latest}-arm64.dmg` (solo Apple Silicon), y en Linux, por orden:
1. Corre desde **su propio** AppImage (`isRunningFromOwnAppImage`: `$APPIMAGE` y `$APPDIR` definidos
   **y** `process.execPath` dentro de `$APPDIR`, comparado por segmentos de ruta) →
   `NoteFlow-${latest}.AppImage` (**sin** `-x86_64`). Gana sobre Debian: un AppImage en Ubuntu se
   actualiza a sí mismo. `$APPIMAGE` solo **no basta**: el runtime lo exporta a todos los hijos, así
   que un NoteFlow `.deb` lanzado desde otro AppImage (terminal, launcher) lo hereda.
2. **Debian-based** (`/etc/debian_version`) → `noteflow_${latest}_amd64.deb`. **No** se usa
   `/usr/bin/dpkg` como señal: en Arch puede estar instalado desde AUR y un `dpkg -i` ahí se salta pacman.
3. Resto (Arch, Fedora, build desde fuentes…) → **URL de la página de releases**
   (`RELEASES_PAGE_URL`). No hay paquete pacman/rpm publicado. Esa URL **no pasa la allowlist** a
   propósito: `downloadAndInstall` devuelve `{ success: false }` y el renderer (TitleBar/AboutPanel) cae
   a `openUrl(downloadUrl)` → se abre en el navegador, sin toast de error.
`app:download-and-install` descarga el artefacto con una **allowlist estricta de hosts**
(github.com + objects/release-assets de githubusercontent.com) y de ruta+extensión
(`isAllowedUpdateAssetPath`: la ruta debe **empezar** por `/yagoid/noteflow/releases/` y acabar en
`.exe`, `.deb`, `.appimage` o `.dmg`, todo **case-insensitive**), emite `update:download-progress` durante la descarga y
`update:installing` al terminarla (la UI muestra un spinner "Installing…" en el botón del
TitleBar), y luego instala **sin depender de popups del SO**:
- **Windows:** `spawn(setup, ['--updated','--force-run'], {detached:true}).unref()` + `app.quit()`
  (tras ~1s). **No usa `/S`**: así la **ventana de progreso nativa de NSIS sí se ve**. El flag
  `--updated` activa el `isUpdated` del macro `_CHECK_APP_RUNNING` de electron-builder, que **se
  salta el popup "cierra la aplicación"** y cierra la instancia él solo (el `MessageBox` solo
  aparece en instalación no-update); al ser instalación **per-user** no hay UAC. **Clave:** el
  `app.quit()` explícito es imprescindible porque el cierre de ventana hace hide-to-tray (no sale) —
  sin él, el instalador tendría que force-killear la app tras un retry. Decisión de diseño: se eligió
  `--updated` (con barra de progreso) sobre `/S` (totalmente silencioso) para dar feedback visual de
  la instalación.
  **Relanzamiento — lo hace el instalador de la versión NUEVA**, no el código de la vieja. El de
  electron-builder (`StartApp`, `installSection.nsh`; corre por ser one-click no silencioso, o por
  `--force-run` si fuera `/S`) **no arranca la app él mismo**: pasa el acceso directo del menú Inicio a
  Explorer (`StdUtils::ExecShellAsUser` → `IShellDispatch2`, con `ShellExecute` de reserva y un posible
  timeout) y sale sin esperar. Ese traspaso se perdía a veces (2.2.0 → 2.3.0 en el equipo del
  propietario; en su portátil del trabajo, en todas): "se cierra, se instala y no vuelve a abrirse",
  intermitente y según la máquina, y el E2E no lo veía (ver `.agents/context/release/capture.md` § "Test E2E del updater"). No
  se pudo reproducir aquí con una instalación real; la causa exacta dentro de Explorer/StdUtils no está
  confirmada. Arreglo (2026-12): `customInstall` (`build/nsis-include.nsh`, `noteflowStartAfterInstall`,
  lo último) arranca él mismo la app con `Exec` (un `CreateProcess` que ocurre antes de que el instalador
  pueda salir), con **la misma condición que `StartApp`** en nuestra config (one-click con `runAfterFinish`
  por defecto → `RUN_AFTER_FINISH`: no silencioso, o `--force-run`) y **nunca si el instalador está
  elevado** (`IsUserAnAdmin`: per-machine; la app correría como administrador — ahí queda solo `StartApp`,
  que la arranca como usuario normal). No depende de `isUpdated`: cubre también la **instalación a mano**
  (doble clic en un `.exe` nuevo con la app cerrada) y la **primera instalación**, donde el traspaso de
  `StartApp` se pierde igual. Mismos argumentos que `StartApp`: `"$appExe" --updated` solo si `isUpdated`;
  si no, `"$appExe"` sin argumentos. Tabla comprobada con un instalador de prueba de `makensis` sobre la
  macro real: sin opciones → arranca sin args; `--updated` y `--updated --force-run` → con `--updated`;
  `/S` y `/S --updated` → no arranca; `/S --force-run` → sin args; `/S --updated --force-run` → con
  `--updated`. `StartApp` sigue corriendo: de los dos arranques, el que llegue segundo pierde el
  single-instance lock y solo trae la ventana al frente (`second-instance` → `revealMainWindow()` →
  rebote de `showWindow()`, o al estar lista si aún no hay ventana); no está garantizado cuál, casi
  siempre gana el nuestro, que sale antes.
  **Entorno:** el arrancado por `Exec` hereda el del proceso instalador **tal como era al abrirse**, no el
  de Explorer refrescado por el `WM_SETTINGCHANGE` de `customInstall` (ese lo tendría el de `StartApp`). De
  dónde viene depende de quién abrió el instalador: en una actualización in-app, la **app vieja** (su
  entorno de cuando ELLA arrancó: p. ej. el `PATH` sin un CLI instalado después, como `claude`, que importa
  a las tareas con agentes, o un `NOTEFLOW_NOTES_DIR` con el que se lanzara); en una instalación a mano,
  quien lo abriera (el navegador que lo descargó, Explorer…). La app conserva ese entorno hasta su
  siguiente reinicio, y le faltaría la entrada `$INSTDIR\resources\cli` que `customInstall` acaba de
  escribir en el `PATH` de usuario: en la primera sesión tras una instalación limpia, los terminales de
  las tareas con agentes (`agentRunIo.ts`, que hacen spawn con el entorno de la app) no encontrarían
  `noteflow task report/finish`, y la carencia se arrastraría en las actualizaciones in-app. Por eso,
  justo antes del `Exec`, `noteflowAddCliToOwnPath` añade esa entrada al `PATH` **del propio proceso
  instalador** (`SetEnvironmentVariable`; nunca al registro) si no está ya (sin distinguir mayúsculas,
  con o sin `\` final). Las cadenas de NSIS caben en `NSIS_MAX_STRLEN` (8192 con el makensis de
  electron-builder, nulo incluido) y `ReadEnvStr` cortaría un `PATH` más largo: se pide antes la
  longitud real y, si el resultado no cabe, el `PATH` se deja como está en vez de truncarlo. Comprobado
  con el instalador de prueba (hijo con un `.exe` que vuelca su `PATH`): sin la entrada → la añade al
  final una vez; ya presente (misma grafía, otra capitalización con `\` final, o primera) → `PATH`
  idéntico; `PATH` sin definir → solo la entrada; `PATH` de 8151 caracteres (el resultado ocupa justo
  8192 con el nulo) → la añade; de 8152 o 9000 → idéntico, sin truncar. El resto del entorno sigue
  siendo el heredado. (En el E2E, el relanzado usa así el dir de notas temporal con el perfil real:
  riesgo en `.agents/context/release/capture.md` § "Test E2E del updater".)
  **Primer plano:** la app arrancada con `--updated` (`UPDATED_FLAG` en `relaunchArgs.ts`) muestra la
  ventana con el rebote de `showWindow()` (always-on-top), porque nadie la ha pulsado y Windows puede
  negarle el primer plano y dejarla detrás. Sin `--updated` (instalación a mano) solo hace el `show()`
  normal de `createWindow()`: el instalador, que el usuario acaba de abrir, está en primer plano y su hijo
  hereda el permiso; y si además llega el arranque de `StartApp`, su `second-instance` aplica el rebote.
  **Despliegue:** como lo ejecuta el instalador nuevo, ya ayuda al instalar o actualizar **a** la primera
  versión que lo lleve (la siguiente a la 2.3.0; p. ej. la actualización in-app de 2.3.0 a esa). Contrato
  NSIS ↔ `main.ts` en `tests/electron/nsisRelaunch.test.ts`.
- **Linux deb:** `pkexec dpkg -i` (el diálogo de PolicyKit pidiendo root es esperado e inevitable:
  instalar a nivel de sistema requiere elevación), con fallback a `shell.openPath` si `pkexec` no
  está; al instalar hace `app.relaunch()` + `app.quit()`. (La rama pacman se eliminó: nunca se ha
  publicado un `.pkg.tar.zst`.) Cualquier otra extensión en Linux → `shell.openPath`.
- **AppImage:** reemplazo en sitio — copia al dir de `$APPIMAGE`, `chmod +x`, **rename atómico**
  sobre el original (no sobreescribe el inodo en uso → no corrompe el proceso vivo) + relanzamiento
  con un **`/bin/sh` desacoplado** (`relaunchAppImageAfterExit` en `main.ts`) + `quit()`. Solo si
  `isRunningFromOwnAppImage` (misma guarda que el check): si no — dev, `.deb` lanzado desde otro
  AppImage con `$APPIMAGE` heredado, empaquetado raro — cae a `shell.openPath` en vez de renombrar
  NoteFlow encima del fichero de otra app.
  **Por qué no `app.relaunch({execPath})`:** en Linux Electron relanza mediante un helper que es
  `/proc/self/exe`, es decir, el binario **dentro del montaje FUSE del AppImage viejo**
  (`/tmp/.mount_XXX`); al salir la app el runtime del AppImage desmonta eso y el helper muere antes de
  arrancar el nuevo (visto en CI, ubuntu-latest con FUSE: nunca relanzaba). Con
  `APPIMAGE_EXTRACT_AND_RUN=1` el dir extraído sobrevive y sí funcionaba, por eso no se vio en WSL. El
  `sh` vive fuera del montaje: espera (`kill -0` cada 0,2 s, tope ~30 s por si el pid se atasca o se
  reutiliza) a que el pid del main haya muerto —para que la nueva instancia no pierda
  `requestSingleInstanceLock()` contra la moribunda— y hace `exec` del AppImage nuevo, sin args. El pid y
  la ruta van como `$1`/`$2` (nunca interpolados en el script). Entorno: se quitan
  `APPIMAGE`/`APPDIR`/`ARGV0`/`OWD` y, en cualquier variable `:`-separada, las entradas bajo el `$APPDIR`
  viejo (`PATH`, `LD_LIBRARY_PATH`, `XDG_DATA_DIRS`, `GSETTINGS_SCHEMA_DIR`…; si queda vacía se
  elimina); el resto intacto (`NOTEFLOW_NOTES_DIR`…). El cwd del helper sale del montaje si estaba
  dentro (→ home). Constructores puros y testeados en `updateAsset.ts` (`appImageRelaunchSpawnArgs`,
  `sanitizeAppImageEnv`, `appImageRelaunchCwd`). Si el `spawn` falla (síncrono o evento `error`) se
  recurre a `app.relaunch({execPath})` y se loguea.
- **macOS:** la build **no está notarizada**, así que no se usa Squirrel.Mac. Se hace
  `shell.openPath(dest)` para **abrir el `.dmg` en Finder** + una `Notification` "Drag NoteFlow to
  Applications"; el usuario arrastra a Applications y relanza a mano (la app NO sale). Reemplazo
  automático descartado por no poder probarse a ciegas.

> **Test E2E:** `scripts/update-e2e.cjs` (+ workflow `update-e2e.yml`) prueba el botón de update de
> punta a punta en Windows/AppImage/.deb sobre builds empaquetadas reales, con un feed de release
> falso que intercepta este `https.get` y este `net.fetch` (comentario de acoplamiento en `main.ts`).
> Uso, escenarios y tabla KNOWN BROKEN: `.agents/context/release/capture.md` § "Test E2E del updater". El contrato
> nombres-de-asset ↔ config de electron-builder también está en `tests/electron/updateAsset.test.ts`.
> **Verificado en runtime (2026-10-25, en local):** Windows 2.0.0→2.1.0 y 2.1.0→2.1.0-e2e.1, y
> AppImage (WSL, **extraído** con `APPIMAGE_EXTRACT_AND_RUN=1`) 2.1.0→2.1.0-e2e.1, en verde; AppImage
> desde 2.0.0 = KNOWN BROKEN, como se esperaba. **En CI** (run 40220133234, AppImage montado con FUSE)
> el escenario B del AppImage **falló**: el fichero se reemplazó bien (sha256 del target) pero NoteFlow
> no se relanzaba (el `app.relaunch` de entonces; ver el bullet AppImage arriba). Corregido con el
> helper `/bin/sh`, **confirmado en CI** (run 40223589595, 2026-10-25: Windows, AppImage montado y
> `.deb` en verde en ambos escenarios; AppImage desde 2.0.0 = KNOWN BROKEN). (Ninguna
> versión publicada lleva el reemplazo en sitio con el relanzamiento roto: la última, v2.0.0, ya es
> KNOWN BROKEN en AppImage por otro motivo.)
> El `.deb` (`app.relaunch()` sin `execPath`, binario en `/opt`) **sí relanzó** en esa ejecución de CI. macOS (dmg en Apple Silicon
> real) sigue **sin probar en runtime** (sin Mac) — ver el bloque de soporte macOS más abajo.

> **v2.0.0 y anteriores** construían mal la URL en AppImage (`-x86_64`) y en Arch (`.pkg.tar.zst`
> inexistente): esos usuarios tienen que actualizar a mano una vez; el updater corregido solo ayuda
> a partir del siguiente salto. Ver "Puntos conocidos para las notas de release" en `release.md`.

`NOTEFLOW_NATIVE=1` (lo setea el wrapper
del PKGBUILD) hace que la app trate la instalación nativa de Arch como `isPackaged` para rutas de
iconos y modo no-dev. El `PKGBUILD` está **roto/no soportado** ahora mismo (ver `release.md`).

## Soporte macOS (Apple Silicon) — añadido sin Mac para probar
Decisiones (tomadas por no disponer de Mac → mínima superficie de riesgo): **sin firmar/notarizar**
(firma ad-hoc vía `CSC_IDENTITY_AUTO_DISCOVERY=false` en CI), **solo arm64** (un `.dmg`), **update =
abrir el dmg en Finder** (no reemplazo automático). Qué cambió y qué NO:
- **NO cambió:** `app.getPath('userData')` (Keychain/Application Support ya correctos), `safeStorage`
  (Keychain con fallback), `fs.watch` recursivo (rama no-Linux), atajos globales/tray (`CommandOrControl`),
  `app.on('activate')→showWindow` (ya existía → reabrir desde el Dock funciona), notes dir (se mantiene
  `~/noteflow-notes` por **paridad con el CLI**), barra de título (`frame:false` → los semáforos nativos
  quedan ocultos y se usan los controles propios de la derecha, sin solapamiento).
- **Sí cambió:** bloque `mac` en electron-builder + `public/icon.icns`; ramas `darwin` en `app:check-update`
  y `app:download-and-install` (`main.ts`); `.dmg` en la allowlist de update; matrix `macos-15` + globs en
  el workflow; `preload.ts` expone `platform` y el renderer muestra `⌘`/`⌃` vía `src/lib/platform.ts`
  (`modKey`/`controlKey`/`keyLabel`); fix `Editor.tsx` Ctrl+Shift+B → acepta `metaKey`.
- **El único punto sin verificar es el runtime en un Mac real** (Gatekeeper + carga de módulos nativos
  desde `app.asar.unpacked` dentro del `.app` + arranque del worker de IA). Recomendado: publicar primero
  un tag prerelease (`-mac.1`) y que alguien lo pruebe antes del estable.
