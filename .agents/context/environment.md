# Trampas del entorno de desarrollo

Lo que hace fallar comandos en la máquina de desarrollo (Windows) sin que el código tenga la culpa.
Léelo antes de ejecutar tests, el CLI, la app o git sobre un árbol que no es solo tuyo.

## Tests y lint

- **Letra de unidad en minúscula.** Vitest falla en todos los suites («Vitest failed to find the current
  suite») si el directorio de trabajo empieza por `c:\` en vez de `C:\`: duplica módulos al resolver rutas.
  Ejecuta desde una ruta con mayúscula (`Set-Location C:\…` en PowerShell, o
  `cmd /d /c "cd /d C:\… && npm test"`). Si todo falla de golpe, sospecha de esto antes que de tu cambio.
- **CRLF en lo que git extrae.** `core.autocrlf=true`: lo que sale de un checkout, merge o worktree nuevo
  queda en CRLF y lo recién escrito por un agente en LF. Un test que lee ficheros del repo como texto parte
  con `/\r?\n/` o normaliza antes; si no, pasa en una rama y falla tras fusionar. Tras fusionar ramas de
  sesiones, pasa `npm test` en `main` aunque cada rama estuviera en verde. Para una copia byte a byte de
  un fichero commiteado usa `git show <commit>:<ruta>`, no `git archive` ni el checkout.
- **`dist-electron/` y los fines de línea.** Si los fuentes de `electron/` están en CRLF en disco (un
  worktree recién creado), `npm run build` reescribe en `dist-electron/` los template literals de varias
  líneas con CRLF (`welcomeNote.js`, `confirmWindow*.js`). Es un cambio solo de fin de línea: no lo
  commitees. `npm run check:dist-electron` compara ignorando el CR.
- **Lint rojo de base.** `npm run lint` falla en `main` con errores que no son de ninguna tarea en curso
  (reglas nuevas de `react-hooks`, unos 28 errores a 2026-11-10). Lo que se pide es no añadir errores en
  los ficheros tocados. `eslint.config.mjs` ignora `.claude/`: si el recuento sube a cientos, mira si se
  perdió ese ignore (lintaría las copias del repo en `.claude/worktrees/`).
- **Tests de concurrencia de `tests/sync/`.** Con la máquina cargada (varios `npm test` o sesiones a la vez)
  `cliWrites`, `cliWritesConcurrent`, `sharedBasesCases` y `sharedBasesOldVersions` fallan por timeout o
  por carrera. Si solo fallan esos, repítelos solos (`npx vitest run tests/sync`) antes de sospechar de tu
  cambio. La CI los corre en un paso aparte con menos workers.
- **`npm test` desde una sesión de `noteflow run`.** El agente hereda `NOTEFLOW_RUN_*`, y los CLI que
  lanzan los tests de `tests/cli/` y `tests/sync/` los leen: más de cien fallan con «Nobody is at the
  keyboard in this run» o con `exit 1`. Quita esas variables antes de lanzar la suite (`env -u
  NOTEFLOW_RUN_TASKS -u NOTEFLOW_RUN_ID -u NOTEFLOW_RUN_EXPECT -u NOTEFLOW_RUN_AGENT …` en Git Bash).

## CLI y servicios reales

- **El CLI está conectado a la cuenta real de NoteFlow Cloud.** `NOTEFLOW_NOTES_DIR` solo cambia el
  directorio de notas, no la sesión de Cloud: un comando que escribe (`add`, `set`, `touch`, `delete`,
  `push`) sincroniza contra producción. Para probarlos, apunta también `APPDATA` (el userData) a un
  directorio temporal y comprueba con `noteflow status --json` que no hay sesión.
- **GitHub Sync:** el nombre de repo por defecto en Ajustes → Sync (`noteflow-notes`) es el repo real del
  propietario. En pruebas usa un repo desechable.
- **App en pruebas:** aísla `APPDATA` además de `--user-data-dir`; lo que lance la app (Run, el CLI)
  hereda la sesión del `settings.json` de `%APPDATA%\noteflow\`.

## Procesos y worktrees

- **`npm run dev` en segundo plano:** `concurrently` necesita doble Ctrl+C. Si lo lanzas tú, páralo tú al
  acabar (y comprueba que el puerto 5173 queda libre); no lo relances «para dejarlo como estaba».
- **Worktree con `node_modules` enlazado:** si enlazas `node_modules` del checkout principal con un
  junction, quítalo (`cmd /c rmdir node_modules`) **antes** de `git worktree remove`; si no, se borra el
  `node_modules` real.
- **GPU caída a software:** si el cerebro va a pocos fps con la CPU alta, mira si el proceso
  `--type=gpu-process` lleva `--use-angle=swiftshader-webgl`. Chromium no vuelve a hardware sin reiniciar
  la app, y la app no lo detecta.

## Capturas y vídeo para publicar

- El pie de la barra lateral (`SidebarIdentity`) muestra el nombre de usuario del sistema. En material
  público usa `sidebarMode: 'floating'` y no grabes la transición de abrir o cerrar la vista cerebro.
- El demuxer `concat` de ffmpeg con `duration` por fichero cuantiza a 1/25 s (lo usa `writeConcat` de
  `scripts/lib/capture-kit.cjs`): a 60 fps salen fotogramas repetidos. Usa una secuencia numerada
  (`-framerate 60 -i %05d.jpg`) y mide la fluidez con `tblend=difference` + `signalstats`, no con
  `mpdecimate`.
