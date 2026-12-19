---
paths:
  - "electron/**"
  - "dist-electron/**"
---

# Proceso main de Electron (`electron/`)

Se carga al leer o editar bajo `electron/`. Codex y otras herramientas sin reglas por ruta llegan aquí
desde la tabla de zonas de `AGENTS.md`.

## Al terminar un cambio

- `dist-electron/` está versionado y es lo que se empaqueta: tras tocar `electron/`, ejecuta
  `npm run build` (o `npm run build:electron`) y commitea `dist-electron/` en el mismo commit.
  `npm run check:dist-electron` comprueba que coincide con lo que compila `electron/`.
- Si `npm run build` cambia en `dist-electron/` solo fines de línea (pasa en un worktree recién creado:
  los template literals de varias líneas salen en CRLF), no lo commitees; ver
  `.agents/context/environment.md` § "Tests y lint".

## Contratos

- El renderer no usa Node: todo pasa por `window.noteflow.*`. Un canal IPC nuevo va en tres puntos a la
  vez: `electron/main.ts` (`ipcMain.handle`/`on`), `electron/preload.ts` y su tipo en
  `src/types/index.ts`. Convenciones en `.agents/context/architecture.md` § "Arquitectura IPC (Electron)".
- Los textos que muestra el main (bandeja, diálogos nativos, menús) salen de `electron/i18n.ts`, espejo
  del renderer: una clave nueva va en inglés, en español y en chino simplificado.
- El formato de nota en disco tiene tres espejos (`electron/noteFormat.ts`, `src/lib/noteUtils.ts`,
  `cli/noteflow.js`): ver `.agents/rules/note-format.md`.
- La sincronización (`githubSync.ts`, `cloudSync*.ts`, `syncProvider.ts`, `sectionMerge.ts`) puede perder
  datos del usuario: lee antes `.agents/context/sync.md` y, si cambias un backend, valora el otro (regla
  de paridad de `AGENTS.md`).

## Invariantes que el compilador no ve

- Lo que llega del renderer no es de fiar: los canales sensibles reciben ids, no rutas, comandos ni
  secretos; el main los lee de `settings.json` o del disco y construye él las URLs. Los secretos (la DEK
  de Cloud, los tokens de la cuenta, la API key del LLM) viven en el main y nunca cruzan al renderer.
- Ninguna ventana muestra contenido remoto (`electron/navigationGuard.ts`): abrir ventanas se deniega y
  solo `https:` sale al navegador del sistema. No añadas `'unsafe-eval'` a la CSP (Excalidraw no lo
  necesita).
- `applyNoteWrite` comprueba lo esperado (`expectNoteMd`/`expectFiles`) y escribe en el mismo tramo
  síncrono, sin `await` entre medias: es lo que impide que un pull se cuele entre las dos cosas.
- `sendSync` solo para lo que hace falta antes del primer pintado: bloquea el renderer.
- Todo lo que escribe `settings.json` pasa por `electron/settingsFile.ts` (escritura atómica, y nunca un
  `{}` de sustitución cuando el fichero existe pero no se pudo leer).
- `sectionMerge`, `anchorMerge`, `metadataMerge` y `baseStore` son puros y sin imports porque se copian
  dentro de `cli/noteflow.js` con `scripts/gen-cli-section-merge.cjs`: edítalos aquí y regenera (su
  `--check` y un test fallan si la copia no coincide).
- Un campo nuevo de `ui-settings.json` (`electron/uiSettings.ts`) va también al saneador de la app
  móvil, que descarta las claves que no conoce.

## Dónde leer más

El mapa de `AGENTS.md` dice qué documento cubre cada subsistema del main (ventanas, alarmas, auto-update,
IA, Cloud, tareas con agentes).
