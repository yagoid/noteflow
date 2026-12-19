# NoteFlow — Release, build y CI/CD

- [Proceso de release](#proceso-de-release)
- [Web pública (GitHub Pages)](#web-pública-github-pages)
- [Tareas frecuentes](#tareas-frecuentes)

Ficheros hermanos: test E2E del updater y scripts de captura en `.agents/context/release/capture.md`;
configuración de electron-builder, asociaciones de archivo e icono en `.agents/context/release/builder.md`.

## Proceso de release

### Checklist completo (en orden)

Un release es **todo o nada**: el updater in-app de las versiones ya instaladas lee
`/releases/latest` y construye la URL del asset por **nombre de fichero**, así que un nombre mal o un
release publicado antes de tiempo rompe la actualización de todos los usuarios de esa plataforma.

0. **Preflight** (comandos en § "Comprobaciones previas y recetas"): árbol limpio y `main` igual que
   `origin/main`; ningún draft viejo en `gh release list`; saber **qué cambió en `.github/` desde el
   último tag** (lo que cambió corre por primera vez en este release: tratarlo como no probado hasta
   ver el draft); tour, CLI y skill coherentes con la versión.

   **Modelos registrados a mano, al día.** Hay listas de modelos escritas en el código que nada
   actualiza solo; lo que se publique las congela hasta la versión siguiente:
   - **Tareas con agentes, modelos elegibles** (fila "Model" de Ajustes → Agent tasks y el ▾ de Run):
     `AGENT_MODEL_CHOICES` en `src/lib/agentRun.ts`. Solo Claude Code tiene lista (Codex y Gemini CLI
     van vacíos a propósito: el nombre se escribe a mano). Los alias `opus`/`sonnet`/`haiku` los
     resuelve Claude Code al más nuevo y **no** se tocan; las entradas de versión fija se revisan contra
     la doc de modelos de Claude Code (`code.claude.com/docs/en/model-config`): añadir las nuevas, quitar
     las retiradas. El `name` es también lo que muestra el informe de la tarea (`agentModelShown`).
     `tests/lib/agentRun.test.ts` fija la lista exacta: actualizarlo a la vez.
   - **Tareas con agentes, precios del gasto** (lo que `task report/finish` apunta como `usd=`):
     `AGENT_CLAUDE_PRICES` y `AGENT_OPENAI_PRICES` en `cli/noteflow.js` (cabecera "Official API
     prices… read on <fecha>"). Un modelo que no esté ahí se registra sin `usd`. Si se tocan: subir
     `CLI_VERSION` y la skill a la vez (regla de `AGENTS.md`) y actualizar la fecha de la cabecera.
1. **Servidor (Supabase) antes que el cliente:** todo lo que la versión nueva llama tiene que estar
   desplegado **antes** de publicar. Se comprueba contra el proyecto real, no contra la memoria ni la doc:
   - **Migraciones:** `supabase migration list`, cada fila con `local` y `remote`. Si falta alguna,
     `supabase db push`. Ejemplo de fallo: la app/CLI que pide `files.seq` (cursor del pull de Cloud)
     necesita la `0008`; sin ella el pull de Cloud responde 400 (error visible, sin pérdida de datos).
     Ver `supabase/README.md` § 7.
   - **Edge Functions:** `supabase functions list` frente a las carpetas de `supabase/functions/`. Una
     función que está en el repo y no en la lista es un botón de la app que fallará (ya pasó con una
     marcada "deploy pendiente del operador"). Mirar también que la fecha de despliegue de cada una no
     sea anterior a su último commit (`git log -1 -- supabase/functions/<nombre>`).
   - **Secretos:** `supabase secrets list` (solo nombres) frente a los `Deno.env.get(...)` de las
     funciones nuevas.
   - Buscar además `pendiente del operador` en `.agents/context/` y `supabase/README.md`.

   - **Pendiente del operador, una sola vez: retirada de NoteFlow AI y del Bundle**
     (`.agents/decisions/monetization-ai-retired.md`; pasos de producción en `supabase/README.md` § 6).
     Borrar este punto cuando esté todo hecho. El orden importa, porque las versiones ya instaladas
     (escritorio y móvil) siguen ofreciendo el plan y llamando a `ai-proxy`:
     - **Antes del tag:** el propietario cancela su suscripción de AI desde "Manage subscription"
       (Ajustes → Cuenta), que lleva al portal de Lemon Squeezy.
     - **Web:** la web retirada sale al empujar `main`. Si se empuja antes del paso 12, la web dirá que
       no hay plan de IA mientras la versión publicada aún lo vende; mejor que coincidan.
     - **Notas de release (paso 11):** NoteFlow AI y el Bundle desaparecen; la IA va con la suscripción
       de ChatGPT, Claude o Copilot, una API key propia o un modelo local; quien tenía NoteFlow AI pasa
       solo a su último proveedor propio; el autocompletado del editor queda desactivado por ahora.
     - **Al publicar (paso 12):** archivar en Lemon Squeezy los productos AI y Bundle. Antes no, porque
       la versión publicada aún enseña su checkout.
     - **Después de publicar escritorio y móvil sin NoteFlow AI:** `supabase functions delete ai-proxy`
       y `billing-change-plan`, quitar sus secretos y revocar la key de OpenRouter. Antes no: el chat
       gestionado de las versiones instaladas fallaría.

   Desplegar funciones o tocar secretos de cobro es decisión del propietario: avisar y
   esperar su OK. Lo que se despliegue sin probar de punta a punta **no se anuncia** en las notas y se
   deja escrito como "sin probar" en `.agents/context/monetization.md` § "Roadmap y huecos abiertos".
2. **Bump de versión**, solo tras preguntar al usuario y recibir su sí (regla de `AGENTS.md`), aunque
   la tarea ya lo pida (actualiza `package.json` **y** `package-lock.json`, sin commit ni tag):
   ```bash
   npm version X.Y.Z --no-git-tag-version
   ```
   (`npm pkg set version=...` solo toca `package.json` y deja el lock desfasado.)
3. **README:** bumpear la versión en las líneas del AppImage (`wget …/NoteFlow-X.Y.Z.AppImage`,
   `chmod +x …`, `./NoteFlow-X.Y.Z.AppImage`, sección Arch). Llevan el número en el nombre del fichero y
   `releases/latest/download/<nombre>` exige el nombre exacto (404 si no casa).
4. **PKGBUILD:** bumpear `pkgver` **a mano** (no se sincroniza solo). El PKGBUILD está roto y sin
   soporte (§ "Artefactos"); el bump se mantiene para no desincronizarlo.
   **Tour "What's new":** si la versión trae features visibles, añadir sus diapositivas al tour
   (`src/components/WhatsNew/whatsNewSlides.ts`, antes de `more`, con `since` = X.Y.Z) + su copy en los tres idiomas
   + sus clips `src/assets/whats-new/<id>.<lang>.webm`; quien actualice verá solo esas. Lo que no tenga
   diapositiva propia va en la **diapositiva de versión** `release-X-Y-Z` (`release: true`, chips con qué
   hace y dónde está, comprobado en el código), detrás de las de esa versión; añadir su id a
   `WHATS_NEW_SEEN` de `scripts/whats-new-capture.cjs` (ver `.agents/context/desktop/settings-tour.md`
   § «Tour What's new»).
5. **Compilar y verificar:**
   ```bash
   npm run build      # type-check + recompila dist-electron/
   npm test           # batería Vitest (también en ci.yml)
   npm run lint       # no en la CI; no añadir errores nuevos
   ```
   `npm run lint` **sale siempre con error** (hay errores heredados), así que su exit code no dice nada:
   comparar por fichero y regla contra el tag anterior (receta en § "Comprobaciones previas y recetas").
   Tras el build, `git status` no debe mostrar cambios en `dist-electron/` más allá del bump: si los hay,
   lo commiteado estaba desfasado. Commitear **todo `dist-electron/`** si cambió (no solo
   `main.js`/`preload.js`: también los módulos puros, `ai/`, `importers/`…). La CI **recompila
   `electron/` desde fuentes** (`npm run dist` ejecuta `npm run build`), así que el instalador nunca usa
   el `dist-electron/` commiteado; lo versionado sirve al checkout y a quien arranca sin compilar.
   **Trampa en Windows (`core.autocrlf=true`):** `dist-electron/**` es `-text` (`.gitattributes`) y tsc
   copia los CRLF del `.ts` del checkout dentro de los template literals. Si `dist-electron/githubSync.js`
   sale modificado sin haber tocado `electron/githubSync.ts`, son esos CRLF en `README_CONTENT`: **no
   commitearlo** (dejarlo igual que en HEAD).
6. **Docs:** `.agents/context/` (y la skill `noteflow-features`) al día si procede; `docs/` y
   `README.md` si el cambio es visible. Commits en inglés.
7. **Commit local + tag, y empujar SOLO el tag** (el tag es lo único que dispara `release.yml`, y lleva
   consigo el commit):
   ```bash
   git add package.json package-lock.json README.md PKGBUILD   # + lo que toque; nunca `-A` a ciegas
   git commit -m "chore: release vX.Y.Z"
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```
   `main` se empuja **al publicar** (paso 12), no antes. Motivo: el README de `main` ya nombra
   `NoteFlow-X.Y.Z.AppImage` y `releases/latest/download/<nombre>` da 404 hasta que la versión está
   publicada; así, si entre el tag y la publicación pasan horas, el README público sigue siendo válido, y
   si la CI obliga a cambiar algo se recrea el tag (§ "Re-crear un tag si falla el release") sin que
   `main` vea el intento fallido.
8. **Lanzar ya el E2E del updater y esperar a la CI.** Son independientes (el E2E construye su candidata
   desde el checkout del tag, no usa los assets del draft), así que se lanzan en paralelo al empujar el tag:
   ```bash
   gh workflow run update-e2e.yml --ref vX.Y.Z -f version=X.Y.Z
   gh run list --limit 5
   gh run watch <id-de-Build-and-Release> --exit-status --interval 30
   ```
   El job `release` crea el release como **draft**, invisible para `/releases/latest`: ningún cliente lo
   ve todavía. Tiempos de referencia: builds ~5 min cada uno, pero el runner de **macOS arm64 puede pasar
   ~10 min en cola**: un run de 15–20 min no es un cuelgue (mirar los pasos del job). E2E: ~8 min.
   Al terminar, revisar:
   - **Avisos** (`gh run view <id>` → ANNOTATIONS): ahí GitHub anuncia con antelación la retirada de
     runners y acciones.
   - **Imágenes de runner** frente a las del release anterior (receta en § "Comprobaciones previas y
     recetas"). `ubuntu-latest` y `windows-latest` cambian solos: si la imagen de Linux es nueva,
     comprobar en el log que los módulos nativos siguen bajándose precompilados (`@electron/rebuild …
     buildFromSource=false` y `better-sqlite3` preparado en menos de un segundo). Compilados en el runner
     dependerían de su glibc y podrían no arrancar en distros más viejas, y el E2E no lo vería porque
     corre en la misma imagen.
9. **Verificar los assets del draft** (`gh release view vX.Y.Z --json isDraft,assets`). Deben estar
   exactamente: `NoteFlow-X.Y.Z-Setup.exe` (+ `.blockmap`, `latest.yml`), `NoteFlow-X.Y.Z-arm64.dmg`
   (+ `.blockmap`, `latest-mac.yml`), `noteflow_X.Y.Z_amd64.deb`, `NoteFlow-X.Y.Z.AppImage` (**sin**
   `-x86_64`) y `latest-linux.yml`: nueve, ni uno más. Son los nombres que espera
   `electron/updateAsset.ts`. Y `isDraft: true`.
10. **Resultado del E2E del updater** (lanzado en el paso 8; detalle en
    `.agents/context/release/capture.md` § "Test E2E del updater"; también se puede correr
    `scripts/update-e2e.cjs` en local). Verde no basta: bajar los artefactos (`gh run download <id> -D
    <dir>`) y leer los seis `result.json`: `outcome: pass` (o KNOWN BROKEN esperado) en Windows, AppImage
    y `.deb`, escenario A (publicada anterior → candidata, con `oldVersion` = la publicada) y B (candidata
    → siguiente). No hace falta publicar nada: el feed de la release es falso.
11. **Escribir las notas a mano**: `generate_release_notes: true` deja el body **vacío** en la práctica.
    Misma estructura que las anteriores (`gh release view v<anterior> --json body --jq .body`); contenido
    sacado del copy del tour (`src/i18n/en/whatsNew.ts`: diapositivas con `since` = X.Y.Z y los chips de
    `release-X-Y-Z`) y de los `feat` del periodo (`git log --format=%s v<anterior>..vX.Y.Z`); rango de
    versiones del CLI (`CLI_VERSION` del tag anterior → el actual); tabla de descargas y enlace de
    comparación con los números nuevos. Incluir lo que aplique de § "Puntos conocidos para las notas de
    release". **No anunciar nada que no se haya probado.** Subirlas al draft y **que el propietario las
    lea antes de publicar**:
    ```bash
    gh release edit vX.Y.Z --notes-file notes.md
    ```
12. **Publicar, solo con el OK explícito del propietario** (desde aquí `/releases/latest` lo devuelve y
    los clientes lo ofrecen; no hay vuelta atrás limpia):
    ```bash
    git push origin main
    gh release edit vX.Y.Z --draft=false
    ```
    Y comprobar el GitHub real, que es justo lo que el E2E no cubre: `/releases/latest` devuelve `vX.Y.Z`
    y cada nombre de asset responde por `releases/latest/download/<nombre>` (receta en § "Comprobaciones
    previas y recetas").
13. **Prueba manual tras publicar, en una instalación real de la versión anterior:** el aviso de update
    aparece en la titlebar, descarga, instala **y la app se vuelve a abrir sola con la versión nueva**.
    No darla por hecha porque el E2E pasara: ya hubo un release con el relanzamiento en `pass` en las tres
    plataformas del E2E que en una instalación real se cerró, se instaló y no se reabrió (causas en
    `.agents/context/release/capture.md` § "Test E2E del updater"). En Windows, comprobar también la
    **instalación a mano**: con NoteFlow cerrado, doble clic en el `Setup .exe` nuevo → al terminar la app
    se abre sola (`StartApp` y `noteflowStartAfterInstall`, `.agents/context/desktop/platform.md`
    § "Auto-update in-app").
14. **Lo que queda fuera de la CI:** el `.dmg` solo se sabe que compila (nadie lo arranca; macOS está
    fuera del E2E) y el paquete de Microsoft Store se genera y sube a mano desde el tag (§ "Microsoft
    Store (MSIX/APPX)"). Decirlo al cerrar.

### Comprobaciones previas y recetas

La terminal del propietario es **PowerShell 5 en Windows**. Tres tropiezos: `2>&1` sobre un ejecutable
nativo pinta un `NativeCommandError` rojo aunque el comando haya ido bien (mirar la salida, no el color);
`--jq` de `gh` con interpolación `"\(.a) \(.b)"` no sobrevive al entrecomillado (construir un objeto
`{a,b}`); y `Set-Content -Encoding utf8NoBOM` no existe (editar con la herramienta de edición).

```powershell
# Preflight
git fetch origin --tags; git status -sb          # limpio y sin "ahead/behind"
gh release list --limit 5                        # ningún draft colgado
git log --oneline v<anterior>..HEAD -- .github   # qué de la CI corre por primera vez
gh run list --limit 10                           # últimos runs en verde

# Servidor
supabase migration list
supabase functions list                          # frente a: ls supabase/functions
supabase secrets list                            # solo nombres

# Tour, CLI y skill
#   whatsNewSlides.ts: diapositivas con since 'X.Y.Z' + release-X-Y-Z
#   src/assets/whats-new/: <id>.en.webm y <id>.es.webm (+ .png) por cada id
#   scripts/whats-new-capture.cjs: WHATS_NEW_SEEN incluye 'release-X-Y-Z'
#   cli/noteflow.js (cabecera `// v` y CLI_VERSION) = `version:` de cli/noteflow-cli/SKILL.md

# Modelos registrados a mano
#   src/lib/agentRun.ts: AGENT_MODEL_CHOICES.claude (versiones fijas) + tests/lib/agentRun.test.ts
#   cli/noteflow.js: AGENT_CLAUDE_PRICES / AGENT_OPENAI_PRICES (y su fecha "read on")

# Lint contra el tag anterior (worktree temporal que reutiliza node_modules con un junction)
$wt = "$env:TEMP\opencode\nf-prev"
git worktree add --detach $wt v<anterior>
cmd /c mklink /J "$wt\node_modules" "$PWD\node_modules"
npx eslint . -f json -o "$env:TEMP\opencode\lint-head.json"
Push-Location $wt; npx eslint . -f json -o "$env:TEMP\opencode\lint-prev.json"; Pop-Location
#   …comparar los pares fichero|regla con severity 2: los de HEAD deben ser un subconjunto…
cmd /c rmdir "$wt\node_modules"                  # ANTES de borrar el worktree: quita solo el junction
git worktree remove --force $wt

# Imágenes de runner de un run (comparar con el run del release anterior)
gh run view <id> --log | Select-String "Image: "

# Tras publicar
gh api repos/yagoid/noteflow/releases/latest --jq .tag_name
curl.exe -s -L -o NUL -r 0-0 -w "%{http_code}" https://github.com/yagoid/noteflow/releases/latest/download/<nombre>   # 206
```

### Criterios de trabajo (para quien lleve el release, persona o agente)

- **Comprobar, no suponer.** Cada casilla del checklist se cierra con un comando y su salida, no con
  "debería estar". Lo que no se pudo comprobar (el `.dmg`, un flujo de cobro real, una auditoría de docs
  que no dio tiempo) se dice tal cual al propietario.
- **Todo es reversible hasta `--draft=false`.** Bump, commit, tag y draft se pueden rehacer; publicar no.
  Por eso lo único que exige un "sí" explícito del propietario es el paso 12 (y cualquier despliegue de
  servidor del paso 1).
- **Un bloqueante de servidor no frena la CI.** Se puede taggear y verificar el draft mientras el
  propietario decide; lo que frena es publicar.
- **Los datos del propietario mandan sobre la doc.** Si dice "el borrador que hay en GitHub" y no hay
  ninguno, se comprueba (`gh release list`) y se le cuenta la diferencia.
- **Identidad git:** si la máquina no tiene config global, `git config user.email "<tu-email>"` y
  `git config user.name "<tu-usuario>"` antes del commit.
- Al empujar a `main` puede salir `Bypassed rule violations for refs/heads/main: Changes must be made
  through a pull request`: es una protección de rama que el propietario puede saltarse; el push se
  completa igualmente.

### Puntos conocidos para las notas de release

Revisar en cada release cuáles siguen aplicando y copiarlos a las notas:

- **CLI en Windows / PowerShell:** el instalador incluye `resources\cli\noteflow.ps1` (shim PowerShell:
  argv multilínea/Unicode, stdin y salida UTF-8) junto a `noteflow.cmd`, y PowerShell **prefiere el
  `.ps1`**. Con la `ExecutionPolicy` por defecto de Windows cliente (`Restricted`) falla con "running
  scripts is disabled on this system". Solución: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`,
  o invocar `noteflow.cmd`. cmd.exe y Git Bash no se ven afectados.
- **Quien siga en v2.0.0 con AppImage o en Arch debe actualizar a mano** (bajar el AppImage nuevo de la
  página de releases). El updater de v2.0.0 elige por distro, no por "corre desde un AppImage": en Arch
  pide un `.pkg.tar.zst` que nunca se ha publicado (404 → abre el navegador en esa URL); en otras distros
  no Debian construye `NoteFlow-X.Y.Z-x86_64.AppImage` (el publicado no lleva `-x86_64`) → 404; y un
  AppImage en una distro Debian instala el `.deb` con `pkexec dpkg -i` en vez de reemplazarse. El updater
  corregido (`electron/updateAsset.ts`) reemplaza el AppImage en sitio y, en Arch y distros sin `.deb`,
  abre la página de releases. `.deb`, Windows y macOS no se ven afectados.

### Subir código SIN hacer release

El release solo se dispara con tags `v*`: un push a `main` sin tag **nunca** crea release. Para publicar
código (features, fixes, docs) sin versión instalable nueva, basta con commitear y empujar, **sin crear
ni empujar ningún tag**:

```bash
npm run build                              # 1. solo si se tocó electron/ (recompila dist-electron/)
git add <tus ficheros> dist-electron/      # 2. solo lo tuyo (regla de AGENTS.md); dist-electron/ si cambió
git commit -m "feat/fix: description"      # 3. mensaje en inglés
git push origin main                       # 4. push, sin tag
```

Si el push incluye cambios en `docs/**`, `cli/noteflow.js` o el propio `pages.yml`, el workflow
`pages.yml` redespliega la web. No es un release de la app; es inofensivo y no requiere acción.

### Qué hace el workflow (`.github/workflows/release.yml`)

Se dispara con tags `v*`. **No corre tests ni lint** (solo `npm ci` + `npm run dist`): eso se hace en
local antes de taggear. Dos jobs:

1. **build** (matrix `windows-latest` + `ubuntu-latest` + `macos-15` arm64): `npm ci` → deriva y valida
   la versión del tag (`APP_VERSION`) → `npm pkg set version=...` y comprueba que coincide (red de
   seguridad; el bump real es el paso 2) → `npm run dist` con `CSC_IDENTITY_AUTO_DISCOVERY=false` (en
   macOS fuerza firma **ad-hoc** sin Developer ID, necesaria para arrancar en Apple Silicon; inofensivo
   en win/linux) → sube `release-win`, `release-linux`, `release-mac`.
   **Retirada de un runner de macOS:** el job de mac acaba *cancelled* sin arrancar ("The configuration
   '…' is not supported") y el job `release`, que necesita los tres, no corre. Subir la etiqueta (ver
   `actions/runner-images`) y recrear el tag.
2. **release** (ubuntu, tras build): descarga los tres artefactos y crea el GitHub Release como
   **draft**, con `generate_release_notes: true` (el body sale vacío: las notas se escriben a mano).
   Publica `*.exe`, `*.exe.blockmap`, `latest.yml`; `*.deb`, `*.AppImage`, `latest-linux.yml` (no hay
   `.pkg.tar.zst`); `*.dmg`, `*.dmg.blockmap`, `latest-mac.yml`.
   `prerelease: contains(github.ref_name, '-')`: un tag con sufijo (`vX.Y.Z-mac.1`) sale como
   **prerelease** y el updater in-app (`/releases/latest`) lo ignora; sirve para probar macOS sin
   empujarlo a los usuarios. También sale como draft: publicarlo igual, con `--draft=false`.

Decisión: `.agents/decisions/release-draft-first.md`.

Los `.blockmap` / `latest*.yml` son metadatos del canal de updates de electron-builder; el auto-update
in-app descarga el instalador por su cuenta, pero se siguen publicando.

Los workflows usan majors de acciones que corren en Node 24 y compilan con `node-version: 24`. Motivo:
`@electron/rebuild` 4 (en el `postinstall` de `npm ci`) pide Node ≥ 22.12, y 24 es la versión local de
desarrollo. Antes de taggear, mirar los avisos de deprecación del último run (`gh run view <id>`).

### Artefactos

- **Windows:** `NoteFlow-X.Y.Z-Setup.exe` (NSIS); añade `resources\cli` al PATH del usuario
  (`noteflow.cmd` + `noteflow.ps1`; ver § "Puntos conocidos para las notas de release").
- **Linux (Debian/Ubuntu/Mint):** `noteflow_X.Y.Z_amd64.deb`: setuid del sandbox + symlink `noteflow`
  en `/usr/local/bin`.
- **Linux (universal, y la opción recomendada para Arch/CachyOS/Manjaro):** `NoteFlow-X.Y.Z.AppImage`
  (**sin** `-x86_64`); funciona en cualquier distro y se actualiza en sitio desde la app.
- **Linux (Arch):** **no** se publica prebuilt (`linux.target = ["deb","appimage"]`, sin `pacman`). El
  `PKGBUILD` de la raíz está **roto y sin soporte**: su `package()` no copia `node_modules` (la app
  instalada falla en `require('js-yaml')`), depende del `electron` del sistema (no de Electron 35) y no
  recompila los módulos nativos (`better-sqlite3`, `onnxruntime-node`, `sqlite-vec`) contra ese ABI.
  Arreglarlo exige probarlo en un Arch real; mientras, Arch → AppImage (el README lo dice así).
- **macOS (Apple Silicon):** `NoteFlow-X.Y.Z-arm64.dmg`, **sin firmar ni notarizar** (firma ad-hoc).
  Gatekeeper avisa en el primer arranque; el usuario hace right-click → Open o
  `xattr -dr com.apple.quarantine /Applications/NoteFlow.app`. Solo arm64. El CLI viaja en
  `NoteFlow.app/Contents/Resources/cli/noteflow.js` pero **no se enlaza al PATH** (el dmg no tiene hooks
  de instalación): symlink manual documentado en el README. Icono `public/icon.icns`, generado por
  `scripts/gen-icons.cjs`; regenerar si cambia `public/icon.png`.
- Salida local: `release/`.

### Microsoft Store (MSIX/APPX)

Ficha **NoteFlow - Quick Notes** (Store ID `9NLP519T4X5F`, https://apps.microsoft.com/detail/9NLP519T4X5F).
No va en `release.yml`: se genera **a mano** desde el tag ya publicado y se sube en Partner Center
(Paquetes → nuevo envío). La Store lo firma: no hace falta certificado.

```bash
git checkout vX.Y.Z    # solo tags que ya traen build.appx y dist:store (no v2.1.0 ni anteriores)
npm run dist:store     # = npm run build + electron-builder --win appx --x64 --publish never
# → release/NoteFlow-X.Y.Z-Store.appx (no se instala en local: va sin firmar)
```

- **Identidad** (`build.appx` en `package.json`): `identityName`, `publisher` y `publisherDisplayName`
  salen de Partner Center → Identidad del producto; si no casan exactamente, la Store rechaza el paquete.
  `displayName` = el nombre reservado (**NoteFlow - Quick Notes**; "NoteFlow" a secas estaba cogido).
- **Versión:** `X.Y.Z.0`. Cada envío debe llevar una versión mayor que el anterior.
- **Logos:** `build/appx/`, generados con `node scripts/gen-appx-assets.cjs` desde `public/icon.png`.
  Regenerar si cambia el icono.
- **Qué cambia dentro del paquete** (`process.windowsStore`, `IS_STORE_BUILD` en `electron/main.ts`):
  - **Updater apagado:** `app:check-update` → `{hasUpdate:false}`, `app:download-and-install` se niega;
    Ajustes → Acerca de dice que la Store la mantiene al día.
  - **Abrir al iniciar sesión, no disponible:** la clave `Run` de HKCU queda en el registro virtual del
    paquete y Windows no la lee. `app:get-login-item` devuelve siempre `false` y `app:set-login-item` se
    niega sin tocar `settings.json`; Ajustes → Inicio lo explica. **Hueco abierto:** electron-builder 26
    sabe declarar la extensión `windows.startupTask` con `build.appx.addAutoLaunchExtension: true` (ver
    `getExtensions` en `node_modules/app-builder-lib/out/targets/AppxTarget.js`; el `TaskId` sale fijo
    como `SlackStartup`). Falta activarla/desactivarla desde la app con la API WinRT `StartupTask` (p. ej.
    `electron-winstore-auto-launch`) y detectar ese arranque de otra forma: la startupTask no pasa
    argumentos, así que `--noteflow-startup` no llega.
  - **Sin CLI** (`cliConnect.cliAvailable()` → false). En Windows el CLI solo llega con el instalador
    NSIS (`build/nsis-include.nsh` mete `resources\cli` en el `PATH` de usuario; `cli/install-cli.sh` es
    solo Linux/macOS y el CLI no se publica en npm), y un MSIX no puede tocar el `PATH`. Consecuencias:
    Ajustes → Sincronización sustituye "Conectar también el CLI" por una explicación aunque
    `settings.json` traiga un `cliAccount` heredado (`githubConnect`/`githubDisconnect` se niegan con
    `cliMissing`); `syncSkillToAgentDirs()` no hace nada (ni instala ni borra la skill en los dirs de
    agentes: podría ser de una instalación directa) y `app:set-skill-sync` se niega sin tocar
    `settings.json`; Ajustes → General muestra una explicación en lugar del toggle. Para usar el CLI hay
    que instalar NoteFlow desde GitHub.
- **Instalación directa + Store a la vez: desaconsejado.** Ambas usan `%APPDATA%\NoteFlow`. MSIX deja a
  la app de la Store **modificar** los ficheros que ya existían ahí (si `settings.json` ya existía, se
  comparte), pero manda los ficheros **nuevos** (incluido el temporal de cualquier escritura atómica
  temp+rename, cuyo resultado acaba entonces en la copia) a una copia privada del paquete
  (`%LOCALAPPDATA%\Packages\<familia>\LocalCache\Roaming\…`) que solo ve la app de la Store. Ajustes y
  cachés de una y otra pueden bifurcarse sin aviso: recomendar tener solo una. Las notas
  (`~/noteflow-notes`, fuera de `AppData`) no se virtualizan y las ven ambas.

### Convención de versiones

`vX.Y.Z` estable. Patch = bugfixes; Minor = features; Major = cambios de arquitectura.

## Web pública (GitHub Pages)

`docs/` es un **proyecto Astro independiente** que despliega el workflow `pages.yml` en cada push a
`main` que toque `docs/**`, `cli/noteflow.js` o el propio `pages.yml` (publica `docs/dist`; la carpeta no
se sirve en crudo). URL: https://yagoid.github.io/noteflow/. Todo lo demás está en
`.agents/context/web.md` y `.agents/context/web/inventory.md`: abrirlos antes de tocar la web o al cerrar
una feature que la web documente.

## Tareas frecuentes

### Estado de un workflow / release

```bash
gh run list --limit 5
gh run view <run-id> --log-failed
gh release list
gh release view vX.Y.Z
```

### Re-crear un tag si falla el release

Si el workflow llegó a crear el draft, borrarlo antes (`gh release delete vX.Y.Z`) para no acabar con un
draft duplicado al relanzar.

```bash
git tag -d vX.Y.Z
git push origin :refs/tags/vX.Y.Z
git tag vX.Y.Z
git push origin vX.Y.Z
```

### Añadir un canal IPC nuevo (checklist)

1. `electron/main.ts` → `ipcMain.handle/on`.
2. `electron/preload.ts` → método en `api` + tipo.
3. `src/types/index.ts` → firma en `window.noteflow`.
4. `npm run build` (recompila `dist-electron/`) e incluirlo en el commit.

### Tras una feature importante

Actualizar el `.agents/context/*.md` que toque y la skill `noteflow-features` (UX/atajos). Si toca el CLI,
también `cli/noteflow-cli/SKILL.md`. Si es visible, revisar `docs/` y el `README.md`. El cierre completo
está en `.agents/context/closing.md`.
