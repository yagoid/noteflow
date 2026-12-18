# Release: configuración de electron-builder

- [Config electron-builder (en `package.json`)](#config-electron-builder-en-packagejson)
- [Asociaciones de archivo ("Abrir con NoteFlow")](#asociaciones-de-archivo-abrir-con-noteflow)
- [Icono en la barra de tareas y accesos directos (Windows, NSIS)](#icono-en-la-barra-de-tareas-y-accesos-directos-windows-nsis)

## Config electron-builder (en `package.json`)

La configuración vive en la clave `build` de `package.json` (léela allí; no se copia aquí). Lo que no se
deduce de ella:

- **Nombres de artefacto** (`artifactName` de `win`, `mac`, `appx`; el AppImage y el `.deb` usan el
  nombre por defecto): son un contrato con el updater de las versiones ya instaladas, que pide el asset
  por nombre (`electron/updateAsset.ts`). Cambiar uno rompe la actualización de esa plataforma; lista
  exacta en `.agents/context/release.md` § "Checklist completo (en orden)", paso 9.
- **`asarUnpack`:** los binarios nativos (`better-sqlite3`, `onnxruntime-node`, `sqlite-vec`, `sharp`,
  el SDK de Copilot…) no pueden ir dentro del `.asar`. El `postinstall` (`electron-builder
  install-app-deps`) los recompila al ABI de Electron tras cada install. Índice semántico en
  `.agents/context/ai.md` § "Dependencias nativas".
- **`files` = `dist/**` + `dist-electron/**`:** `public/` **no** va en el ASAR. Cualquier recurso que
  main lea empaquetado debe salir de `dist/` (Vite copia ahí `public/`); ver § "Icono en la barra de
  tareas y accesos directos (Windows, NSIS)".
- **`extraResources`:** el CLI (`noteflow.js`, `noteflow.cmd`, el shim `noteflow.ps1` y la skill
  `cli/noteflow-cli`) viaja en `resources/cli`, fuera del ASAR, para que el instalador lo ponga en el PATH.
- **Linux, `desktop.entry`:** con electron-builder 26+ las props del `.desktop` van dentro de
  `desktop.entry`, no directamente en `desktop`. Ponerlas fuera ya rompió un release.
- **`pacman`:** la config existe pero está **inactiva** (`pacman` no está en `linux.target`); ver
  `.agents/context/release.md` § "Artefactos".
- **`appx`:** identidad de la Store; ver `.agents/context/release.md` § "Microsoft Store (MSIX/APPX)".

## Asociaciones de archivo ("Abrir con NoteFlow")

NoteFlow se registra para abrir **`.md`, `.markdown` y `.txt`** y **nunca se pone como predeterminada por
sí sola**: solo aparece en "Abrir con…" y en la lista de apps predeterminadas; el usuario decide. La
excepción es **`.noteflow`**, su propio formato de exportación: ahí sí es la app predeterminada, para que el
doble clic lo importe (`.agents/context/notes/import.md` § "Abrir un .noteflow desde el sistema"). Lo que
recibe la app (argv / `second-instance` / `open-file`) y las notas temporales:
`.agents/context/notes/linked.md` § "Abrir desde el sistema (notas temporales)". Comportamiento por target (comprobado en
`node_modules/app-builder-lib` 26.8.1):

- **NSIS (Windows): a mano en `build/nsis-include.nsh`, no con `build.fileAssociations`.**
  `noteflowRegisterFileTypes` (en `customInstall`, HKCU en la instalación por usuario) crea los ProgIDs
  `NoteFlow.md`/`NoteFlow.txt`, añade `OpenWithProgids` en cada extensión, `Applications\NoteFlow.exe` y
  `Capabilities` + `RegisteredApplications` (Configuración → Aplicaciones predeterminadas), y avisa con
  `SHChangeNotify(SHCNE_ASSOCCHANGED)`. **Nunca** escribe el valor por defecto de `Software\Classes\.<ext>`,
  salvo el de `.noteflow` (que al desinstalar solo borra si sigue siendo suyo).
  `noteflowUnregisterFileTypes` (en `customUnInstall`) borra exactamente eso y nada de otras apps, **salvo
  en una actualización** (`${isUpdated}`). Motivo: que un `UserChoice` hacia `NoteFlow.md` no se quede un
  instante sin ProgID. Las claves `.<ext>\OpenWithProgids` vacías se quedan (como hace VS Code).
  Decisión: `.agents/decisions/release-nsis-file-associations.md`.
- **appx (Microsoft Store): `appx.customExtensionsPath` → `build/appx-extensions.xml`**, un
  `uap:FileTypeAssociation` (`noteflow-text`). Un paquete MSIX nunca puede hacerse predeterminado; el
  archivo llega como argumento de línea de comandos.
- **macOS: `mac.fileAssociations`** → `CFBundleDocumentTypes`, rol **Editor** y `LSHandlerRank`
  **Alternate** (el `Default` de electron-builder podría reclamar el tipo); `.noteflow`, **Owner**. Icono = el de la app. Los
  archivos llegan por `open-file`.
- **Linux (deb; también el `.desktop` de la AppImage): `linux.mimeTypes`** → `MimeType=` del `.desktop`
  (`Exec=… %U`: puede pasar URIs `file://`, que `electron/openWithArgs.ts` convierte). No se usa
  `fileAssociations` con `mimeType` porque generaría un XML de shared-mime-info que redefiniría esos tipos
  estándar; `.noteflow` (`application/x-noteflow`) sí va por ahí, porque es un tipo nuevo que necesita ese
  XML. `build/linux-postinstall.sh` / `linux-postremove.sh` (sustituyen al after-install de
  electron-builder) ejecutan `update-mime-database` y `update-desktop-database` si existen. En Linux no hay "solo en Abrir con"
  garantizado: si la distro no fija un predeterminado para `text/plain` o `text/markdown`
  (`mimeapps.list` / `defaults.list`), GNOME o KDE pueden elegir cualquier `.desktop` que declare el tipo,
  NoteFlow incluido. En las distros habituales ya hay uno.
- **AppImage:** el mismo `.desktop` (si una herramienta de integración lo instala). Un archivo abierto
  justo mientras la app se cierra se pierde: su relanzamiento (`relaunchAppImageAfterExit`) no lleva
  argumentos.

**Sin probar en una instalación real:** "Abrir con" del Explorador y Configuración → Aplicaciones
predeterminadas tras instalar el NSIS, y el doble clic en un `.noteflow` en cada plataforma; abrir un archivo con el appx instalado; macOS (`open-file`,
Info.plist) y deb (`MimeType`, `update-desktop-database`). Lo comprobado: el instalador y el appx se
generan y validan, el script del instalador escribe lo descrito y el flujo de la app (argv, `second-instance`
con ruta absoluta y relativa) funciona con Playwright. Probarlo en el siguiente release de cada plataforma.

## Icono en la barra de tareas y accesos directos (Windows, NSIS)

El icono del botón de la barra de tareas sale de **la propia ventana** (`icon:` de cada `BrowserWindow`,
`getIconPath()` en `electron/main.ts` → `dist/icon.ico` empaquetado, `public/icon.ico` en dev). Si la
ventana no tiene icono propio, Windows dibuja el que la shell tiene **cacheado para el acceso directo del
menú Inicio con nuestro AppUserModelID** (`dev.noteflow.notes`, `.agents/context/desktop/windows.md`
§ "Single instance y activación de la ventana"), no el del exe. Por eso `getIconPath()` nunca debe apuntar
a `public/` en la app empaquetada: con una ruta inexistente todas las ventanas se quedan sin icono propio
(`WM_GETICON` = 0) y el botón muestra una página en blanco en cuanto esa caché se estropea.

- **Las actualizaciones no reescriben los accesos directos:** electron-builder los conserva
  (`$keepShortcuts` = `true` en `installSection.nsh`), así que el `.lnk` del menú Inicio sigue describiendo
  el exe de la **primera** instalación. La shell indexa su icono con una clave sacada de esos datos
  congelados, y si esa entrada queda en blanco (p. ej. al refrescarse mientras `NoteFlow.exe` no existe:
  la versión vieja se desinstala antes de copiar la nueva) se queda así; ni `SHCNE_UPDATEITEM` sobre el
  `.lnk` o el exe ni `SHCNE_ASSOCCHANGED` la sueltan. Por eso `customInstall` (`noteflowRefreshShortcut`
  en `build/nsis-include.nsh`) **reescribe** en cada actualización los accesos directos del menú Inicio y
  del escritorio **que sigan existiendo** (mismo destino, icono, descripción y AUMID): con el exe nuevo ya
  en su sitio, la clave cambia y el icono se vuelve a extraer. Efecto aceptado: se pierden los retoques
  manuales de esos `.lnk` (tecla de acceso, "ejecutar como administrador"…). Los anclados a la barra de
  tareas (`User Pinned\TaskBar`) son copias del usuario y no se tocan.
- **Arreglar a mano una máquina afectada:** borrar y volver a crear el acceso directo del menú Inicio
  (reinstalar lo hace), o reconstruir la caché de iconos (`ie4uinit.exe -show`).
- **Sin probar:** un ciclo real de actualización NSIS con la reescritura (la macro se probó sobre una copia
  de un `.lnk` afectado).
