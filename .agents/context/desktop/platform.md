# Alarmas, auto-update y macOS

- [Motor de alarmas y notas temporales (en main)](#motor-de-alarmas-y-notas-temporales-en-main)
- [Auto-update in-app](#auto-update-in-app)
- [Soporte macOS (Apple Silicon)](#soporte-macos-apple-silicon)

## Motor de alarmas y notas temporales (en main)

Un `setInterval` de 60 s en main ejecuta `checkAlarms()` y `maybeCheckExpiredNotes({kind:'timer'})` (este
también al arrancar).

### Alarmas

El renderer recolecta deadlines y alarmas de las líneas de tarea (`src/lib/alarmUtils.ts`, `TASK_ALARM_RE`:
con o sin indentación, subtareas y tarjetas kanban incluidas, `📅` seguido de `⏰` en la misma línea,
también `[x]`; ventana de −24 h a +7 d) y las manda con `alarms:schedule`. Main dispara una `Notification`
nativa al vencer, también las ya vencidas al registrar.

### Notas temporales

`checkExpiredNotes()` lee cada `note.md` del disco local y, si casa `/^expiresAt:/m` con fecha vencida,
borra la carpeta y llama a `scheduleDeleteDir` del backend de sync activo: borrado remoto incondicional (no
compara `updated` ni espera al primer pull).

### Cuándo caducan: solo tras un pull completo

`electron/tempNoteExpiry.ts` (pura, testeada): `maybeCheckExpiredNotes(trigger)` decide con
`shouldRunExpiryCheck(trigger, {backend, connected})` del proveedor activo. `connected` = `isConnected()`,
salvo Cloud, que cuenta como conectado siempre que esté habilitado (aunque no haya sesión).

- **Sin sync conectado:** al arrancar y cada 60 s.
- **Con sync conectado (GitHub o Cloud):** el timer no la ejecuta nunca. Solo corre justo después de un pull
  completo del backend activo, sin `errors` y sin `incomplete` (hoy solo GitHub lo pone: listado del tree
  truncado o GET fallido de un `note.md` que sí está en el tree; va aparte de `errors` porque estos se
  muestran en Ajustes → Sync y un GET transitorio no es accionable). Lo emite `expireNotesAfterPull()` desde
  `broadcastPullResult` y desde los pulls manuales, después de que `pullNotes` haya escrito las carpetas.
- **Cloud:** una fila que no descifra o cuya carpeta falla entra en el retry set (`cloudSync.pullRetry`) y
  cada pull la vuelve a pedir, así que no hay pulls «limpios» sin haberla aplicado. Excepción: se abandona
  tras 5 intentos si no descifra o tras 50 si falla al aplicarse (las de ruta insegura no se reintentan);
  ver `.agents/context/cloud/pull.md` § "Reintentos del pull".
- **Contrapartidas aceptadas:** con sync una temporal se borra hasta un intervalo de pull tarde (~5 min). Si
  los pulls fallan o salen incompletos (offline, claves de Cloud bloqueadas, Cloud sin sesión, un error
  persistente, un tree truncado) las temporales no caducan; no hay fallback. Un pull manual de GitHub con
  Cloud activo no cuenta. El pull interno del Device Flow no dispara la comprobación.
- **Riesgo residual:** hacerla permanente (o alargarla) en A segundos antes del vencimiento, antes de que el
  push de A llegue y B haga pull, aún puede perderla; y si B editó su copia temporal después que A, gana B.

Decisión: `.agents/decisions/desktop-temp-expiry-after-pull.md`.

### Hacer permanente y reprogramar

Mini menú junto a «Deletes …» del editor (`src/components/Editor/TempNoteExpiryMenu.tsx`).
`notesStore.makeNotePermanent` saca `expiresAt` por desestructuración (no `= undefined`, para que ningún
spread posterior lo resucite) y reescribe solo `note.md` con `updated` nuevo, para ganar en la fusión por
carpeta de los demás. `setNoteExpiry(id, hours)` (`TEMP_NOTE_EXPIRY_HOURS` en `src/lib/dateUtils.ts`) usa el
mismo patrón y es no-op si la nota no es temporal (nunca convierte una normal en temporal). Grafo, related,
link picker y chat filtran en vivo, nada lo cachea.

## Auto-update in-app

En la build de Microsoft Store todo esto está apagado (`IS_STORE_BUILD`): `app:check-update` devuelve
`{hasUpdate:false}`, `app:download-and-install` se niega y Ajustes → Acerca de dice que la Store la
actualiza (`.agents/context/release.md` § "Microsoft Store").

### Comprobación

`app:check-update` consulta `/releases/latest` de GitHub (ignora prereleases) y compara con
`latest !== current`: cualquier versión local distinta ofrece update, lo que sirve para probar el flujo
instalando una inferior. Un chequeo fallido no es «al día»: sin red, timeout, no-2xx (el 403 del rate
limit), cuerpo ilegible o sin `tag_name` → `{hasUpdate: false, error: true}` (`buildUpdateCheckResult`);
Acerca de muestra el error con el botón para reintentar y la barra de título no ofrece nada.

### Elección del artefacto

`pickUpdateTarget` en `electron/updateAsset.ts` (testeada; `main.ts` solo sondea el entorno). Los nombres
deben casar exactamente con los publicados: un nombre mal es un 404 y el fallo viaja en la versión vieja, así
que solo se arregla un release después. Windows `NoteFlow-${v}-Setup.exe`; macOS `NoteFlow-${v}-arm64.dmg`;
Linux, por orden:

1. Corre desde su propio AppImage (`isRunningFromOwnAppImage`: `$APPIMAGE` y `$APPDIR` definidos y
   `process.execPath` dentro de `$APPDIR`) → `NoteFlow-${v}.AppImage` (sin `-x86_64`). Gana sobre Debian.
   `$APPIMAGE` solo no basta: el runtime lo exporta a los hijos y un `.deb` lanzado desde otro AppImage lo
   hereda.
2. Debian (`/etc/debian_version`) → `noteflow_${v}_amd64.deb`. No se usa `/usr/bin/dpkg` como señal: en Arch
   puede venir de AUR y un `dpkg -i` se saltaría pacman.
3. Resto → `RELEASES_PAGE_URL`. A propósito no pasa la allowlist: `downloadAndInstall` devuelve
   `{ success: false }` y el renderer abre la URL en el navegador, sin toast de error.

### Descarga

`app:download-and-install` descarga con allowlist estricta de hosts (github.com y los de release-assets de
githubusercontent.com) y de ruta (`isAllowedUpdateAssetPath`: empieza por `/yagoid/noteflow/releases/` y
acaba en `.exe`, `.deb`, `.appimage` o `.dmg`, sin distinguir mayúsculas). Emite `update:download-progress`
y `update:installing`, y luego instala sin depender de popups del SO.

### Instalación en Windows

`spawn(setup, ['--updated','--force-run'], {detached:true}).unref()` + `app.quit()`.

- Sin `/S`, para que se vea la ventana de progreso de NSIS (decisión: feedback visual frente a una
  instalación totalmente silenciosa). `--updated` activa el `isUpdated` de `_CHECK_APP_RUNNING` de
  electron-builder, que se salta el popup «cierra la aplicación» y cierra la instancia él solo. Per-user: sin
  UAC.
- El `app.quit()` explícito es imprescindible: cerrar la ventana solo la oculta en la bandeja.
- **Relanzamiento:** lo hace el instalador de la versión nueva. El `StartApp` de electron-builder pasa el
  acceso directo a Explorer y sale sin esperar, y ese traspaso se perdía a veces según la máquina («se
  cierra, se instala y no vuelve»). `customInstall` (`build/nsis-include.nsh`, `noteflowStartAfterInstall`)
  arranca la app él mismo con `Exec`, con la misma condición que `StartApp` (no silencioso, o
  `--force-run`), nunca si el instalador está elevado (la app correría como administrador) y con
  `--updated` solo si `isUpdated`. Cubre también la instalación a mano y la primera instalación. El arranque
  que llegue segundo pierde el lock y solo trae la ventana al frente. Contrato NSIS ↔ `main.ts` en
  `tests/electron/nsisRelaunch.test.ts`. Decisión: `.agents/decisions/desktop-nsis-start-after-install.md`.
- **Entorno del arrancado por `Exec`:** hereda el del instalador tal como se abrió (en una actualización
  in-app, el de la app vieja), no el de Explorer refrescado. Le faltaría la entrada `$INSTDIR\resources\cli`
  que `customInstall` acaba de añadir al `PATH` de usuario, y los terminales de las tareas con agentes
  (`agentRunIo.ts`) no encontrarían `noteflow`. Por eso `noteflowAddCliToOwnPath` la añade al `PATH` del
  propio proceso instalador (nunca al registro) si no está ya (sin distinguir mayúsculas ni `\` final).
  `ReadEnvStr` cortaría un `PATH` más largo que `NSIS_MAX_STRLEN` (8192 con el nulo): se mide antes y, si no
  cabe, el `PATH` se deja como está en vez de truncarlo.
- **Primer plano:** arrancada con `--updated` (`UPDATED_FLAG`, `relaunchArgs.ts`) muestra la ventana con el
  rebote de `showWindow()`, porque nadie la ha pulsado y Windows puede dejarla detrás. Sin `--updated`
  (instalación a mano) basta el `show()` normal: el instalador estaba en primer plano y su hijo hereda el
  permiso.

### Instalación en Linux

- **`.deb`:** `pkexec dpkg -i` (el diálogo de PolicyKit es inevitable), con `shell.openPath` si no hay
  `pkexec`; después `app.relaunch()` + `app.quit()`. Cualquier otra extensión → `shell.openPath`.
- **AppImage:** copia junto a `$APPIMAGE`, `chmod +x` y rename atómico sobre el original (no sobrescribe el
  inodo en uso), relanzamiento con un `/bin/sh` desacoplado (`relaunchAppImageAfterExit`) y `quit()`. Solo
  si `isRunningFromOwnAppImage`; si no, `shell.openPath` en vez de renombrar NoteFlow encima del fichero de
  otra app.
- **Por qué no `app.relaunch({execPath})` en AppImage:** en Linux su helper es `/proc/self/exe`, dentro del
  montaje FUSE del AppImage viejo, que se desmonta al salir y el helper muere sin arrancar el nuevo (con
  `APPIMAGE_EXTRACT_AND_RUN=1` sí funciona, por eso no se ve en WSL). El `sh` vive fuera del montaje, espera
  a que muera el pid del main (para no perder el single-instance lock; con tope por si el pid se reutiliza) y
  hace `exec` del AppImage nuevo sin args. Pid y ruta van como `$1`/`$2`, nunca interpolados. Del entorno se
  quitan `APPIMAGE`/`APPDIR`/`ARGV0`/`OWD` y las entradas bajo el `$APPDIR` viejo de las variables
  `:`-separadas; el cwd sale del montaje. Constructores puros en `updateAsset.ts`
  (`appImageRelaunchSpawnArgs`, `sanitizeAppImageEnv`, `appImageRelaunchCwd`). Si el `spawn` falla se
  recurre a `app.relaunch({execPath})`.

### Instalación en macOS

La build no está notarizada, así que no se usa Squirrel.Mac: `shell.openPath(dest)` abre el `.dmg` en Finder
con una `Notification` «Drag NoteFlow to Applications»; el usuario arrastra y relanza a mano (la app no
sale). Ver § "Soporte macOS (Apple Silicon)".

### Test E2E y versiones conocidas

- `scripts/update-e2e.cjs` (+ workflow `update-e2e.yml`) prueba el botón de update de punta a punta en
  Windows, AppImage y `.deb` sobre builds empaquetadas, con un feed falso que intercepta el `https.get` y el
  `net.fetch` de `main.ts` (comentario de acoplamiento allí). Uso y tabla KNOWN BROKEN:
  `.agents/context/release/capture.md` § "Test E2E del updater". El contrato nombres de asset ↔ config de
  electron-builder está también en `tests/electron/updateAsset.test.ts`.
- macOS (dmg en Apple Silicon real) sigue sin probar en runtime.
- v2.0.0 y anteriores construían mal la URL en AppImage y Arch: esos usuarios actualizan a mano una vez
  (`.agents/context/release.md` § "Puntos conocidos para las notas de release").

### Instalación nativa de Arch

`NOTEFLOW_NATIVE=1` (lo pone el wrapper del `PKGBUILD`) hace que la app trate la instalación como
`isPackaged` para rutas de iconos y modo no-dev. El `PKGBUILD` está roto y sin soporte
(`.agents/context/release.md` § "Artefactos").

## Soporte macOS (Apple Silicon)

Añadido sin Mac para probar, con la mínima superficie de riesgo: sin firmar ni notarizar (firma ad-hoc con
`CSC_IDENTITY_AUTO_DISCOVERY=false` en CI), solo arm64 y update = abrir el dmg. Decisión:
`.agents/decisions/desktop-macos-minimal.md`.

- **Funciona sin cambios:** `userData`, `safeStorage` (Keychain), `fs.watch` recursivo, atajos y bandeja
  (`CommandOrControl`), `activate` → `showWindow` (reabrir desde el Dock), dir de notas `~/noteflow-notes`
  (paridad con el CLI) y la barra de título (`frame: false` oculta los semáforos; se usan los controles
  propios).
- **Específico de macOS:** bloque `mac` de electron-builder + `public/icon.icns`; ramas `darwin` en
  `app:check-update` y `app:download-and-install`; `.dmg` en la allowlist; `macos-15` en la matrix del
  workflow; `preload.ts` expone `platform` y el renderer pinta `⌘`/`⌃` con `src/lib/platform.ts`
  (`keyLabel`). Los atajos del renderer deben aceptar `metaKey` además de `ctrlKey`.
- **Hueco real:** el runtime en un Mac (Gatekeeper, carga de módulos nativos desde `app.asar.unpacked`,
  arranque del worker de IA) no está verificado. Recomendado: publicar antes un tag prerelease (`-mac.1`) y
  que alguien lo pruebe.
