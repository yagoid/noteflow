# Sync, NoteFlow Cloud, GitHub y cuenta

- [Settings → Sync: elegir backend y vista general](#settings--sync-elegir-backend-y-vista-general)
- [NoteFlow Cloud (Settings → Sync)](#noteflow-cloud-settings--sync)
- [Historial de versiones de una sección (NoteFlow Cloud)](#historial-de-versiones-de-una-sección-noteflow-cloud)
- [GitHub Sync](#github-sync)
- [Cuenta NoteFlow (Settings → Account)](#cuenta-noteflow-settings--account)
- [Exportar / Importar notas](#exportar--importar-notas)

## Settings → Sync: elegir backend y vista general

**NoteFlow Cloud** y **GitHub Sync** son **mutuamente excluyentes**: solo un backend puede estar
activo a la vez.
- **Si aún no sincronizas nada**, la página es una **elección**: arriba "Only on this device — your
  notes are not syncing yet", y las dos opciones como **dos tarjetas iguales**, ninguna preseleccionada:
  para quién es cada una, tres ventajas, una etiqueta de precio discreta (Cloud "€3.99/month", GitHub
  "Free") y su botón ("See NoteFlow Cloud" / "Connect with GitHub"). Las ventajas se leen en paralelo,
  fila a fila: Cloud = sync automática · cifrada (Standard o Private E2EE) · "30-day history of every
  section, restorable in the app"; GitHub = repositorio privado tuyo · "Checks for changes every 15 seconds while you use it" · "Version
  history kept by Git" (los commits en bruto, en GitHub). Debajo, "Already have NoteFlow
  Cloud? Sign in". Al elegir, se abre ese panel con un enlace "← Sync options" para volver.
- **Si ya usas uno** (Cloud activado, o GitHub conectado), la página es su **vista general** (sin
  selector de backend: cambiarlo casi nunca se hace). De arriba abajo, cabe sin scroll en la ventana
  de Ajustes en el caso habitual:
  1. **Tarjeta de estado**: icono + nombre del proveedor y un **badge con el estado real** (Synced,
     Syncing, Uploading, Not uploaded, Locked, Error…, como el botón ☁ de la titlebar; Cloud sin
     claves aún: "Setup needed"), una línea de datos — Cloud: "Last sync 2 min ago · Real time
     connected · No pending changes" (o "N pending changes"); GitHub: `owner/repo` ↗ (abre el repo en el
     navegador) · "every 15 s" (la cadencia vigente) · "Last sync 3 min ago" — y el botón primario **Sync now**.
  2. Dentro de la tarjeta, un **mapa de sync solo informativo** (no se pulsa): Este equipo (con su SO)
     → el proveedor (resaltado; con Cloud el enlace lleva el chip "🔒 encrypted", con GitHub la cadencia vigente,
     "every 15 s" con la app enfocada / "every 5 min" sin foco) → Otros dispositivos ("in real time" con Cloud) y el CLI noteflow ("connected" / "not
     connected", atenuado si no). Debajo de Este equipo, en discontinuo, el backend que no está en uso:
     GitHub "paused · manual mirror" (solo si está conectado) o NoteFlow Cloud "not active". Los
     enlaces se ven discontinuos si el proveedor está bloqueado o con error.
  3. Si Cloud necesita algo (crear las claves, desbloquear con la passphrase), aparece **justo debajo
     de la tarjeta**. Ahí sale también, lo primero, el aviso ámbar **"Paused — the notes on this device
     came from … Nothing syncs with … until you choose how to continue."** con el botón **Choose…**
     cuando las notas vienen de otro repo o de otra cuenta (ver "GitHub Sync" → "Conectar a otro
     repositorio"): el badge de la tarjeta dice entonces **Action needed**, **Sync now** queda
     deshabilitado y el mapa pinta los enlaces discontinuos.
  4. **"Security and data"** (Cloud) / **"Repository and data"** (GitHub), una lista de filas:
     - Cloud: **Standard encryption** / **Private encryption (E2EE)** con su botón "Switch to private
       mode" / "Switch to standard mode" (el formulario se abre en la propia fila; en privado también
       **Lock**), **Version history** ("30 days per section, restorable from each section's menu",
       badge "Included") y **noteflow CLI**.
     - GitHub: **Your repository** ("In your GitHub account — NoteFlow's servers keep no copy" → "Open
       on GitHub"), **History in Git** ("Every change uploaded from here is a commit" → "View commits",
       abre los commits del repo) y **noteflow CLI**.
     - En ambos, justo antes de **noteflow CLI**: **Local copies** → "Open local copies", solo si
       existe alguna copia de "Use only the notes from …" (sin backend activo, la misma opción sale al
       pie del selector o del detalle). Y **noteflow CLI** deshabilita "Connect the CLI too" (con
       "Available once you choose what to do with the notes on this device." debajo) mientras haya que
       elegir.
  5. **"Other providers"**: con Cloud activo y GitHub conectado, **GitHub Sync "Paused"**
     ("owner/repo · settings kept") con **Mirror to GitHub** (pide confirmación) y **Disconnect**; con
     Cloud activo y sin GitHub, **GitHub Sync "Not connected"** ("Your notes in a repository of your
     GitHub account. To use it, turn off NoteFlow Cloud.") → **View GitHub Sync** abre su detalle sin
     apagar Cloud, para curiosear: qué ofrece (los puntos de la tarjeta del selector) y el aviso
     "NoteFlow Cloud is in use" (para cambiar, apaga Cloud primero al pie de la vista general; no borra
     nada). No hay botón de conectar mientras Cloud está activo; si Cloud se apaga, ese detalle pasa a
     ser el formulario de conexión normal. Con GitHub activo, **NoteFlow Cloud "Inactive"**
     ("Encrypted, with 30-day history. Turning it on pauses GitHub Sync.") → **See NoteFlow Cloud** abre
     el detalle de Cloud (plan, inicio de sesión, Enable) con "← Sync options" para volver.
  6. **Pie**: "Turning it off deletes nothing: your notes stay on this device." (con GitHub conectado:
     "…stay here and GitHub Sync resumes.") + **Turn off NoteFlow Cloud** en rojo; con GitHub,
     "Disconnecting deletes nothing: your notes stay here and in the repository." + **Disconnect
     GitHub**. Es cierto: apagar Cloud no borra notas locales ni las de la nube, y desconectar GitHub
     no toca las notas ni el repo. Al apagar Cloud te quedas en su detalle (para volver a activarlo);
     al desconectar GitHub, en su formulario de conexión.

**noteflow CLI — "Connect the CLI too".** La fila **noteflow CLI** de la lista de la vista general da
al CLI `noteflow` su propio acceso al backend activo, para que lo que se escribe desde la terminal o por
agentes de IA también se sincronice. En reposo es compacta (badge **Connected** / **Not connected**,
una línea y el botón); el flujo se despliega en la misma fila:
- **Cloud:** el botón envía un código al email de la cuenta de la app; aparece un campo inline para
  el código ("Connect CLI", "Send a new code", Cancel; código inválido/caducado se muestra inline). El
  CLI inicia **su propia** sesión (la app sigue con la suya) y no hace pull. Si la cuenta usa cifrado
  privado (E2EE), un aviso ámbar explica que el CLI solo sincroniza con la passphrase (prompt en cada
  ejecución o `NOTEFLOW_CLOUD_PASSPHRASE`).
- **GitHub:** sin código; antes de copiar el token, un diálogo avisa de que el CLI lo guarda en
  base64, sin el cifrado del llavero del sistema ("Copy token").
- **Conectado:** "Connected with email" / "Connected with owner/repo" + **Disconnect CLI**, que solo
  quita lo del CLI (nunca la conexión de la app). Si el CLI ya estaba conectado desde la terminal,
  sale igual como conectado. En la versión de la Microsoft Store (sin CLI) la fila solo lo explica.
  Detalle técnico en `.agents/context/cli/core.md` § CLI.

## NoteFlow Cloud (Settings → Sync)

> **Fusión por secciones y copias de conflicto:** si editas una nota **en la app con NoteFlow Cloud
> activado** sin conexión (o antes del primer sync del arranque) y mientras tanto otro dispositivo
> cambia **otras secciones** de esa nota, al reconectar se **combinan**: te quedas con tus secciones
> y con las suyas, sin copia; también las secciones nuevas que añadió cada uno. Si los dos tocasteis
> los datos de la nota (lo normal en cuanto cambian etiquetas, que salen del contenido), el título, el
> grupo/carpeta y los nombres de sección los decide el otro dispositivo; las etiquetas se suman, y una
> sección **oculta a la IA** o una nota **favorita** en cualquiera de los dos lados sigue oculta/favorita.
> Si los dos cambiasteis **la misma sección**, se **fusiona ítem a ítem** dentro de la nota (sin
> nota aparte): lo que cada uno añadió o cambió en ítems distintos se combina (p. ej. una tarea
> añadida al final aquí y otra allí → quedan las dos; una tarea marcada aquí y editada allí → una,
> marcada y con el texto nuevo; filas de una tabla, elementos de un dibujo). Si uno borró algo que el
> otro editó, **gana la edición**. Solo si escribisteis **el mismo texto** de forma distinta, ese ítem
> guarda **las dos versiones** entre marcas legibles (`> ⚠️ Sync conflict
> (2026-11-06 09:38) — version from <nombre del equipo que fusionó>:` / `> ⚠️ Sync conflict — version
> already synced:` / `> ⚠️ End of sync conflict`, en español si la app está en español; nombran al
> equipo y la hora, no "este dispositivo", porque el texto se sincroniza a todos) y la tarjeta del botón de sync lo avisa
> ("look for the ⚠️ markers"): te quedas con la buena y borras las marcas. Si un dispositivo no
> conoce la versión anterior de la sección (notas sincronizadas antes de esta versión), la fusión
> es una unión: no se pierde nada, pero algo que el otro borró puede volver. Una nota
> **cifrada** no se puede combinar: gana la del servidor y tu versión entera va a una copia de
> conflicto "<título> (conflict copy AAAA-MM-DD HH:mm)" (sigue cifrada con la misma contraseña). Eso es
> cuando tu versión ya estaba guardada antes de que llegara la otra; si la otra llega mientras escribes
> en la nota desbloqueada, tu siguiente guardado se monta encima de ella (su título, grupo, favorito y
> secciones se conservan; una sección cambiada en los dos lados se combina ítem a ítem), sin copia. Si
> los dos escribisteis lo mismo de forma distinta, quedan las dos versiones entre marcas ⚠️ ("version that
> was being edited" / "version already saved"), sin el aviso de la tarjeta de sync: revisa esa sección. Lo
> mismo pasa en cualquier nota si escribes mientras el CLI o un agente cambian esa misma sección. Si en el otro
> dispositivo le cambiaron la contraseña, tu guardado no se escribe encima: la nota se vuelve a bloquear
> (pide la contraseña nueva) y lo que escribiste en ese último segundo se pierde. Si la borran (la nota o una sección) en otro dispositivo mientras
> tú la editabas, tu versión se conserva y sigue visible en la nota. Si **cifras** aquí una nota que otro
> dispositivo estaba editando, la nota queda cifrada y lo que escribieron allí se guarda en una nota aparte
> **sin cifrar** ("<título> (unencrypted copy …)"), con su propio aviso en la tarjeta — también si allí cambiaron la nota misma
> (renombrar, borrar o crear una sección): gana el cifrado, y una sección creada allí va igualmente a la copia sin
> cifrar (con su nombre, cuando se conoce). Al revés, si otro dispositivo cifra la nota mientras tú escribes en ella, lo que aún no habías subido va a una copia
> de conflicto (en claro) y la nota queda cifrada; nunca quedan secciones en claro junto a la nota cifrada. La copia se sube como cualquier nota y se avisa en la
> tarjeta del botón de sync del titlebar. El primer sync tras actualizar la app relee toda la nube una
> vez para aplicar ya esta regla a todas las notas (también a ediciones offline hechas antes de ese
> primer sync). **El CLI con Cloud hace lo mismo** (`noteflow pull`/`push` y la subida tras cada
> comando): fusiona por secciones, sus subidas llevan la versión sobre la que se editó, la primera
> ejecución tras actualizarlo relee la nube una vez, y fusiona igual las secciones que cambiaron los
> dos (si quedan marcas imprime `Merged with conflicts: "<título>" — both versions kept, look for the
> ⚠️ markers`). Con el rediseño del sync (CLI 2.27.0) la app y el CLI del mismo equipo comparten lo que saben de
> la nube, así que lo que sube uno no le parece al otro un cambio de otro dispositivo, y un comando del CLI
> sube solo lo que escribió. **No cubre:** notas que ese
> cliente aún no tiene sincronizadas con la regla nueva (sin base: rigen las reglas de antes); un
> `noteflow touch` del CLI hecho antes de esa primera relectura (no sabe qué secciones cambiaste, así
> que una sección que el otro dispositivo tocó puede quedar con marcas de conflicto de más); y un `noteflow cloud pull`
> sobre una edición offline de la app en una nota que el CLI aún no tiene sincronizada con la regla
> nueva. El GitHub Sync tiene su propia
> versión (ver "GitHub Sync" → "Si otro dispositivo cambió la nota"). Puede salir una
> copia de más (otro cliente que formatee distinto el YAML, notas cifradas, un `note.md` con YAML que
> el CLI no sabe leer) y la copia conserva favorito/caducidad/alarmas (pueden sonar dos veces).

Nube de notas **cifrada** de pago (suscripción) con **dos modos de cifrado a elegir** (modelo
Obsidian Sync).

Los dos modos (se eligen al configurar, con dos cards):
- **Standard (managed, DEFAULT y recomendado):** el usuario no guarda NINGÚN secreto — la clave
  la custodia NoteFlow en el servidor y el desbloqueo es automático con la sesión iniciada
  (nunca se le pide nada). Copy honesto en la card: las notas van cifradas en tránsito y en
  reposo, pero NoteFlow técnicamente podría acceder a ellas.
- **Private (E2EE estricto, opt-in):** passphrase + recovery code; ni NoteFlow puede leer las
  notas. Perderlos ambos = notas irrecuperables (aviso explícito).

Flujo del panel según estado:
- **Sin sesión:** el **detalle del plan**: "What's included" (cifrado, sync automático, Estándar o
  Privado E2EE, historial de versiones de cada sección —30 días, restaurar con un clic—, sin repo; y
  "si cancelas, tus notas siguen en tu equipo") y una **caja de plan** con
  el precio mensual y debajo el anual ("or €39.99/year · save 16%"; el periodo se elige en la página
  de pago), y el **inicio de sesión ahí mismo**
  (correo → código), que sirve igual para suscribirte que para entrar si ya pagas. El Bundle va como
  una línea al pie ("Also interested in AI? NoteFlow Bundle brings Cloud and AI together for
  €7.99/month" → "Choose the Bundle").
- **Sin claves (`no-keys`):** con la entitlement `cloud`, elección de modo con dos cards (Standard
  preseleccionada); sin ella, en su lugar sale el bloque de planes (ver "Gating por suscripción").
  Standard = un click ("Enable") y directo a desbloqueado. Private = crear **passphrase**
  (input + confirmación, mínimo 8 caracteres) → se muestra el **recovery code UNA sola vez** en
  un bloque ámbar destacado (copiable, con aviso rojo: perder passphrase + recovery = notas
  irrecuperables, NoteFlow no puede resetearlas) → botón "I have saved my recovery code" para
  continuar. El código no vuelve a mostrarse jamás.
  **Cloud ya habilitado pero sin claves aún:** estado nuevo del primer uso cuando Cloud se activa solo
  (al iniciar sesión o al suscribirte con el plan Cloud): el panel muestra estas mismas cards de modo
  (onboarding), Cloud ya cuenta como backend activo y **GitHub Sync ya está en pausa**; la sync con la
  nube arranca en cuanto configuras las claves.
- **Bloqueado (`locked`):** en modo managed el panel se desbloquea solo (spinner "unlocking…",
  reintento silencioso cada 10 s — típico de un arranque offline); en modo private, un único
  input acepta **passphrase o recovery code** → "Unlock".
- **Desbloqueado y activo:** la vista general (arriba): cambios sin subir en la línea de datos de la
  tarjeta (entonces el resultado no dice "Already up to date"), **Sync now** (ciclo completo: pull +
  reintento de lo pendiente de subir; resultado tipo GitHub), **Lock** en la fila de cifrado (solo en
  modo private — en managed se re-desbloquearía solo) y **Turn off NoteFlow Cloud** en el pie.
  **Desbloqueado sin activar:** el detalle, con "Sync disabled" + badge del modo, **Enable sync** (o
  el bloque de planes) y Lock. En managed,
  botón **"Switch to private mode"**: upgrade a E2EE (pide passphrase, muestra el
  recovery code una vez y borra la copia del servidor), con aviso de que las notas ya
  sincronizadas pudieron ser técnicamente accesibles hasta ese momento. En private, botón
  **"Switch to standard mode"**: downgrade a managed con confirmación explícita y un aviso
  ámbar con las dos advertencias (NoteFlow pasa a custodiar la clave y técnicamente podría leer las notas, incluidas las
  ya subidas; la passphrase y el recovery code actuales dejan de funcionar — el desbloqueo pasa
  a ser automático con la sesión). Nunca silencioso; requiere estar desbloqueado (sin pedir
  ningún secreto).
- **Gating por suscripción:** exigen la entitlement `cloud` **crear las claves** (la elección de
  modo del estado `no-keys` — configurar una nube que no podrías activar no lleva a ninguna parte)
  y el botón **Enable sync**. En ambos casos, en su lugar, el **mismo detalle del plan** que sin
  sesión, con **"Continue to payment"** en la caja (abre el checkout de Lemon Squeezy en el navegador;
  el plan se activa solo tras pagar); delante de Enable, además, "requires subscription". Si ya pagas
  AI, la caja es la **mejora a Bundle** ("+€2.00/month", "Switch to Bundle" → confirmación con el
  prorrateo), nunca Cloud suelto. El panel Cloud no tiene párrafo de introducción propio. **Unlock, Sync now,
  Disable y Lock no se bloquean por suscripción** (la nube solo rechaza escrituras), pero cuando la app
  confirma que la suscripción caducó **desactiva Cloud sola** (ver `.agents/skills/noteflow-features/references/brain-ai.md` § "Panel de IA", "Se activa solo
  lo que tienes pagado"): tus notas siguen en local y los cambios sin subir se quedan pendientes para
  cuando vuelvas a suscribirte. Mientras Cloud siga activo y la nube rechace las subidas por falta de
  suscripción, "Sync now" baja lo que haya pero **muestra el error de suscripción** en vez de dar todo
  por bueno.
- Antes de activar con GitHub Sync conectado, aviso ámbar: "GitHub Sync quedará en pausa" (solo
  cuando activar Cloud está realmente al alcance, es decir con la entitlement `cloud`). Este aviso es
  del **Enable manual**: la **auto-activación** (al iniciar sesión o al suscribirte con el plan Cloud)
  pausa GitHub Sync **sin aviso previo**.

Detalle técnico (jerarquía de claves, modos managed/e2ee, motor de sync):
`.agents/context/cloud/overview.md` § 4.

---

## Historial de versiones de una sección (NoteFlow Cloud)

Con NoteFlow Cloud, cada sección guarda **versiones anteriores durante 30 días**, sin que el usuario
haga nada: el servidor guarda como mucho una cada 10 minutos mientras se edita, y **siempre** una justo
antes de borrar la sección, de un recorte grande (vaciarla o quitarle más de la mitad, y al menos
1 KB: un recorte menor cuenta como una edición normal) y de una
restauración. Vale para lo que se edita desde cualquier sitio (app, CLI, móvil). Es la ventaja de
Cloud frente al GitHub Sync gratuito: historial **por sección, dentro de la app y restaurable**, en
vez de commits en bruto en GitHub.

- **Dónde se abre:** **"Version history"** en el `⋯` del editor (sección activa) y en el menú del
  click derecho de la pestaña de una sección. Solo en la ventana principal, y no en notas con
  contraseña, solo locales ni vinculadas, ni en ventanas sticky o de sección.
- **Qué muestra:** un modal con dos columnas.
  - **Izquierda — línea de tiempo** agrupada por días ("Today", "Yesterday", "Wed, Nov 12"): arriba
    **"Current version"** (lo que tiene ahora la sección) y debajo cada versión con **dos horas**,
    "11:25 → 16:13" (cuándo se escribió ese texto → cuándo se sustituyó y se guardó la copia; la
    segunda más tenue y con fecha corta si cae otro día, "18:02 → Nov 16, 09:00"; tooltip "Written
    11:25, replaced 16:13"), su tamaño y, si no fue una edición normal, una etiqueta: "Before a big
    cut", "Before it was deleted" o "Saved before a restore". Los días agrupan por la hora de
    escritura. Flechas ↑/↓ para moverse; Esc cierra.
  - **Derecha — la versión elegida** ("Written Nov 16, 11:25 · replaced Nov 16, 16:13"), con un
    conmutador **Changes | Preview**:
    *Changes* = diff por líneas contra el texto actual ("Only in this version" / "Added since", las
    líneas iguales plegadas en "N unchanged lines"; con demasiados cambios muestra la versión tal cual);
    *Preview* = la versión tal como era (renderizada, o monoespaciada en Modo texto). Avisos si la
    versión es idéntica a la actual ("Restoring it would change nothing") o está vacía.
  - **Pie:** "30 days of history · encrypted like your notes" y los botones **Copy**, **Restore as
    new section** y **Restore this version**.
- **Restaurar ("Restore this version"):** antes de sustituir nada, guarda el texto actual en el
  historial ("Saving the current text…"), así que restaurar nunca pierde lo que había. Luego la
  sección cambia de golpe, como **un solo paso de Ctrl+Z** (se deshace con un Ctrl+Z), y se sincroniza
  como cualquier edición. Aviso breve en el editor: "Restored the version from Nov 15, 13:50".
  - Si el texto actual **no se pudo guardar** antes (sync de Cloud desactivado en este equipo, cambios
    aún sin subir, sin conexión, sin suscripción, claves bloqueadas…), no sustituye en silencio: diálogo
    "The current text couldn't be saved to the history" con el motivo, que recomienda **Restore as new
    section** (conserva los dos textos) u ofrece **Replace anyway**.
- **"Restore as new section":** crea una sección nueva justo detrás de la original, en el mismo modo
  (texto/markdown), llamada "<Nombre> (version from Nov 15, 13:50)"; la original no se toca.
- **Estados sin Cloud utilizable:** sin cuenta o sin plan Cloud, el panel **explica la función** ("Go
  back to any earlier version" — 30 días de historial por sección, cifrado) con el botón **"View
  NoteFlow Cloud"** (Ajustes → Sync, en el detalle de Cloud). Otros estados: aún sin versiones ("No
  earlier versions yet — they're saved on their own while you edit with NoteFlow Cloud"), claves de
  Cloud bloqueadas ("Open Sync settings"), sin conexión (Retry), plan sin verificar, nota sin historial
  (solo local / con contraseña) y versión caducada (más de 30 días: la lista se refresca).
- **Límites:** 30 días, hasta 100 versiones / 20 MB por sección. Renombrar la nota deja de mostrar el
  historial anterior a ese cambio de nombre. Desde la terminal: `noteflow history` (ver la skill
  `noteflow-cli`).

Detalle técnico: `.agents/context/cloud/overview.md` § 4 "Historial de versiones" y
`.agents/context/editor/sections.md` § "Historial de versiones: restaurar una sección".

---

## GitHub Sync

Settings → Sync ("Connect with GitHub" en la elección inicial; conectado, su vista general — ver
"Settings → Sync: elegir backend y vista general").

### Conectar
1. Introduce el nombre del repositorio privado donde se guardarán las notas.
2. **Device Flow OAuth** — aparece un código de verificación.
3. El usuario visita `github.com/login/device`, introduce el código y autoriza.
4. La app detecta la autorización y conecta.

### Comportamiento tras conectar
- **Al arrancar**: pull automático (solo sobreescribe si el remoto es más nuevo).
- **En segundo plano**: busca cambios en GitHub cada **15 s** mientras la app tiene el foco (y al
  volver a ella), cada **5 min** si no. La comprobación es barata (solo pregunta si la rama se movió);
  el pull completo solo corre si hubo cambios, o como mínimo cada 5 min.
- **Al guardar**: push automático con debounce (~5s). El icono ☁ indica cuándo está subiendo.
- **Al borrar**: el archivo se elimina también del repo remoto.
- **Si otro dispositivo cambió la nota** en GitHub desde la última vez que este la sincronizó (y
  aquí también se editó), el push **no la pisa**: la app hace un sync enseguida y **fusiona** las dos
  versiones como NoteFlow Cloud — por secciones y, dentro de una sección que cambiasteis los dos, ítem a
  ítem (las dos versiones entre marcas ⚠️ solo si escribisteis distinto el mismo texto, con el aviso
  ámbar de la tarjeta del botón de sync) — y sube el resultado. Solo si no se puede fusionar (nota
  cifrada, `note.md` ilegible) se queda con la versión de GitHub y guarda la tuya como nota nueva
  "<título> (conflict copy AAAA-MM-DD HH:mm)". Una sección que se borró en GitHub mientras la editabas
  aquí **ya no va a una copia**: se queda en la nota con tu texto (gana la edición, como en Cloud). Lo
  mismo si borras una nota (o una sección) que cambió en GitHub: no se borra allí y vuelve en el
  siguiente sync. Si solo cambió el otro lado, todo
  sigue como siempre. Con NoteFlow Cloud activado GitHub es un espejo y no hace esto. El CLI
  (`noteflow push` y el push de cada comando) tampoco pisa y **fusiona igual** (con marcas imprime
  `Merged with conflicts: "…"`); solo lo que no se puede fusionar acaba en copia de conflicto
  (`Conflict: local changes kept as "…"`).
- Se sincronizan notas + `groups.json`, `folders.json`, `section-colors.json`, `note-order.json`,
  `templates.json`, `snippets.json` (fragmentos del toolbar), `ui-settings.json` (apariencia y ajustes
  del editor).
- **Conectar a un repo que ya tiene sus grupos/carpetas** (usado antes por otro dispositivo, o tras
  perder el estado de sync): los grupos, carpetas, plantillas y fragmentos de este dispositivo **se
  unen** con los del repo (si coinciden en id, gana la versión del repo) y la unión se sube — no se
  pierde nada. La apariencia, los colores de sección y el orden de notas toman los del repo. En ambos
  casos la versión local que se reemplazó se guarda antes en `<userData>/github-metadata-backups/<fecha>/`
  (sin aviso en la UI). Ya sincronizado, un cambio en el repo gana como siempre. El CLI hace lo mismo
  en el `pull` (tras `noteflow login`) pero solo con **grupos y carpetas** (por GitHub no sincroniza
  plantillas ni fragmentos), con la copia en `<dir de ajustes del CLI>/github-metadata-backups/`, y
  avisa de que un `noteflow push` suba la unión.
- El repositorio se crea como **privado** automáticamente si no existe.

### Conectar a otro repositorio (las notas vienen de otro sitio)
La app recuerda de qué repo vienen las notas de este dispositivo (el "origen", local, en `settings.json`;
desconectar no lo olvida). Si conectas un repo **distinto** y hay notas que se sincronizarían (la nota
de bienvenida, solo-local, no cuenta), **no sube ni baja nada** y abre un diálogo "Your notes came from
somewhere else" con el repo anterior → el nuevo y tres opciones, **ninguna preseleccionada** (se elige
una y luego "Continue"):
- **Merge both** — lo de siempre: tus notas suben al repo nuevo y bajan las suyas.
- **Use only the notes from <repo>** — tus notas se **mueven a una copia en este ordenador** (nada se
  borra ni se sube; con sus grupos, carpetas, orden, colores de sección, plantillas y fragmentos; la
  apariencia se queda) y se bajan las del repo nuevo. Las copias se abren desde Ajustes → Sync → fila
  **"Local copies"** → **"Open local copies"** (aparece cuando existe alguna; sin backend activo, al pie
  del selector o del detalle). Si no se pueden mover (p. ej. un programa tiene
  bloqueada la carpeta), no se baja nada, tus notas quedan intactas y el diálogo muestra el error.
- **Cancel** — desconecta el repo nuevo; todo queda como estaba.
"Decide later" (o Escape) solo cierra el diálogo: mientras tanto el sync está **en pausa** (botón de la
titlebar en ámbar; en Ajustes → Sync la tarjeta de estado dice "Action needed", "Sync now" queda
deshabilitado y bajo la tarjeta hay un aviso con "Choose…" para reabrirlo; sobrevive a reiniciar la app). Reconectar al **mismo** repo (aunque lo hayas renombrado) o conectar un repo cuando no hay notas
sincronizables no pregunta. La primera conexión (sin origen guardado) tampoco. Con NoteFlow Cloud
activado GitHub nunca pregunta (el dueño de las notas es la cuenta de Cloud). También lo detecta al
arrancar si el CLI dejó la app conectada a otro repo. Aún no se puede restaurar una copia desde la app.

**Lo mismo con NoteFlow Cloud (cambiar de cuenta).** La app recuerda también con qué **cuenta** de
NoteFlow se sincronizaron las notas de este dispositivo. Si inicias sesión con **otra** cuenta y Cloud se
activa (solo, porque la cuenta lo tiene pagado, o a mano) habiendo notas que se sincronizarían, **no sube
ni baja nada** y abre el mismo diálogo (cuenta anterior → cuenta actual, por email):
- **Merge both** — tus notas suben a la cuenta actual y bajan las suyas.
- **Use only the notes from <email>** — tus notas pasan a la copia local (Ajustes → Sync → "Local
  copies" → "Open local copies") y se bajan las de la cuenta. Si GitHub Sync estaba conectado, **se desconecta**
  (el diálogo lo avisa): su repo tenía las notas que acabas de apartar.
- **Cancel** — "Turn off NoteFlow Cloud on this device": apaga Cloud, sigues con la sesión iniciada y tus
  notas quedan como estaban. No vuelve a preguntar hasta que enciendas Cloud tú (o vuelvas a iniciar
  sesión).
Mientras está pendiente: botón de la titlebar en ámbar ("Action needed"); en Ajustes → Sync la tarjeta
de estado de la vista general dice "Action needed" con el aviso y "Choose…" debajo, "Sync now" queda
deshabilitado, "Mirror to GitHub" (fila "GitHub Sync · Paused") también, con el mismo aviso como
tooltip ("Paused — the notes on this device came from … Nothing syncs with … until you choose how to
continue."), y "Connect the CLI too" (fila "noteflow CLI") queda deshabilitado con la explicación debajo
(en GitHub igual mientras su elección está pendiente). Volver a entrar con la **misma** cuenta no
pregunta.

**Cruce entre los dos.** "Use only the notes from …" de un backend sustituye las notas, así que el otro
deja de reconocerlas: tras usar solo las del repo de GitHub, encender Cloud con tu cuenta de siempre
**pregunta** si hay notas (sin notas, se re-adopta solo); y al revés, tras usar solo las de la cuenta de
Cloud, reconectar el mismo repo pregunta. El diálogo dice entonces que tus notas "now come from" la otra
sincronización.

**Un origen por carpeta de notas.** El origen guardado es el de la carpeta de notas normal; si arrancas
con otra carpeta (`NOTEFLOW_NOTES_DIR`), allí no se pregunta ni se guarda nada, y al volver a la carpeta
normal se pregunta si toca.

### Panel de sync
- Vista general: estado real, repo vinculado (↗), cadencia y última sync, mapa informativo.
- "Sync now" para sync manual (primero reintenta las subidas/borrados pendientes del journal, luego
  pull; deshabilitado mientras haya que elegir qué hacer con las notas de otro repo) · "Disconnect
  GitHub" en el pie para desconectar.
- **"Mirror to GitHub" / "Espejar en GitHub"** — botón de la fila "GitHub Sync · Paused" de la vista
  general de Cloud, así que **solo con NoteFlow Cloud activado** (es entonces cuando GitHub queda en pausa como espejo de solo
  escritura y el repo se va quedando obsoleto: no le llegan los borrados ni las notas que Cloud
  trae de otros dispositivos). Pide confirmación y deja el repo como **copia exacta** de lo que hay
  en este dispositivo: sube lo que falte o difiera y **borra del repo** lo que ya no exista aquí
  (nunca toca el README ni ficheros ajenos al formato). Las notas locales no se modifican. Al
  terminar informa de cuántos ficheros subió y borró.

### Privacidad
- El repo se crea **privado** si no existía (uno que ya existía conserva su visibilidad, por eso la
  app no lo llama "privado"). Token cifrado con el SO (`safeStorage`), nunca sale de la máquina.
- Sin servidor intermedio — comunicación directa con la API de GitHub. Sin telemetría.

---

## Cuenta NoteFlow (Settings → Account)

El apartado de Ajustes se llama **"Account"/"Cuenta"** (id interno `'account'`; hasta 2026-11 se llamaba
"Subscription"/"Suscripción"). Empieza por **tu plan**, no por precios:
- **"Your plan: Free"** con badge **Current plan** y lo que incluye gratis: notas ilimitadas en tu
  equipo, sync con GitHub, el Cerebro y notas relacionadas con IA local, chat con tu propia clave u
  Ollama; sin sesión, además, **"You don't need an account for any of this."**
- Debajo, **"Optional upgrades"** como **filas compactas** (no tarjetas grandes): NoteFlow Cloud
  (€3.99/month), NoteFlow AI (€5.99/month) y NoteFlow Bundle (€7.99/month, "saves €1.99/month vs.
  buying them separately"), cada una con su precio pequeño y **"View"**, que lleva a su detalle: Cloud
  y Bundle → Ajustes → Sync con el detalle de Cloud abierto (el Bundle ya elegido); AI → Ajustes → IA
  con el detalle de NoteFlow AI. Cifras de `src/lib/subscriptionPlans.ts` (`.agents/context/monetization.md`
  § visión), en el formato del idioma. Todo lo gratuito sigue funcionando sin cuenta.
- **Sin sesión**, al pie: "Already have a subscription?" + el inicio de sesión (el mismo que en los
  detalles de los planes).
- **Si ya pagas un plan** (Cloud o AI): "Your plan: NoteFlow Cloud" con badge **Active** y "Manage
  subscription", y **ninguna tarjeta de precio**. En su lugar, una fila plegada **"Add NoteFlow AI to
  your plan"** (o Cloud) con chevron; al abrirla: una frase de valor, "Your subscription becomes the
  Bundle (Cloud + AI): you never pay for two subscriptions", el diferencial (**"+€4.00/month"** desde
  Cloud, "+€2.00/month" desde AI, y el anual), "€7.99/month in total · you only pay the prorated part
  of the current period" y **"Switch to Bundle"** (la confirmación de abajo) o **"Not now"** (la
  pliega). Si tu suscripción no se puede cambiar desde la app (p. ej. una regalada), la fila ofrece el
  otro producto como suscripción aparte.
- **Con los dos** (Bundle): "Your plan: NoteFlow Bundle" y nada que vender.

- **Sign-in sin contraseña:** email → "Send code" → código de acceso por email (8 dígitos) → "Verify &
  sign in" (misma UX de código que el Device Flow de GitHub). "Use a different email" vuelve atrás.
- **Código incorrecto:** el error NO sale en la caja roja de arriba, sale **pegado al input**
  (icono ⚠ + "That code doesn't match, or it has expired…"), el input se pone con borde rojo y da
  un **shake** corto, y su contenido queda **seleccionado** para reteclear directo; el error se
  borra en cuanto escribes. Junto a "Verify & sign in" hay **"Resend code"** (con cuenta atrás de
  60 s tras cada envío) para pedir otro código sin volver al paso del email — al llegar el nuevo,
  línea "New code sent — check your inbox.". Los mensajes de error vienen **traducidos** (el
  proceso main manda un código de error, no texto en inglés).
- **Con sesión:** muestra el email, la tarjeta "Your plan" (con **"Manage subscription"** si aplica,
  ver abajo), las mejoras que tocan, botón "Refresh" (relee las suscripciones), "Sign out" y, separado
  al final, **"Delete account"**.
- **"Manage subscription" / "Gestionar suscripción":** solo si la cuenta tiene (o tuvo) una
  suscripción pagada con Lemon Squeezy — en cualquier estado (activa, cancelada, con pago fallido o
  expirada: sigue habiendo facturas); las suscripciones regaladas a mano (comps) no lo ven, y tampoco
  sale mientras el plan está "Couldn't check". Debajo, el hint "Cancel, change plan, update your payment
  method or download invoices. Opens in your browser.". Al pulsarlo (spinner mientras tanto) abre en el
  navegador el **portal de cliente de Lemon Squeezy** ya identificado; si la app no consigue ese enlace
  (servidor sin desplegar, sin red, LS caído…) abre la página de facturación genérica de la store y
  avisa en una línea: "…sign in there with the email you used to subscribe." Es la única vía en la app
  para cancelar o cambiar de plan (antes solo por los correos de LS).
- **Plan aún sin comprobar:** si la app no ha podido consultar tu plan todavía (arranque sin red,
  servidor caído) y no tiene uno guardado de la última vez, la tarjeta "Your plan" y los detalles de
  IA y Cloud muestran **"Couldn't verify your plan yet — Retry"** en vez de cualquier precio, mejora o
  "requiere suscripción" (nunca te ofrece pagar algo que quizá ya pagas). La
  app reintenta sola (cada vez más espaciado, al volver de suspensión y al recuperar la red);
  mientras, NoteFlow AI se deja usar (el servidor decide). La última respuesta buena se recuerda,
  así que tras reiniciar el plan se ve al momento.
- **Llavero bloqueado:** si el sistema no deja descifrar la sesión guardada (Linux antes de
  desbloquear el llavero, Keychain denegado en macOS), **no** se cierra sesión: aviso ámbar
  "Couldn't unlock your saved session — your system keychain may be locked…" con Refresh para
  reintentar o Sign out. Se recupera sola en cuanto el llavero se desbloquea.
- **Sign out** cierra solo la sesión de este equipo (otros dispositivos y el CLI siguen dentro).
- **"Delete account" / "Eliminar cuenta"** (solo con sesión): botón rojo con el hint "Permanently
  deletes your NoteFlow account and your NoteFlow Cloud data, and cancels any active subscription.
  Notes on this computer are kept.". Pide confirmación en un modal ("Delete your NoteFlow
  account?" → "Delete permanently"); mientras borra, spinner "Deleting account…" y el resto de
  botones bloqueados. Si va bien, se cierra la sesión, **NoteFlow Cloud se desactiva** en este
  ordenador (las notas locales no se tocan) y queda un aviso verde "Your NoteFlow account has been
  deleted. Notes on this computer were kept." sobre el formulario de inicio de sesión. Los fallos
  salen bajo el botón y la sesión sigue como estaba: sesión no válida ("Sign out, sign in again and
  retry"), suscripción que no se pudo cancelar ("…so nothing was deleted"), o error genérico/de red
  (reintentar). Mismo comportamiento que la app de Android.
- **Pasarse al Bundle teniendo ya AI o Cloud:** si pagas **una** de las dos con una suscripción de
  Lemon Squeezy, "Switch to Bundle" no abre checkout, sino una **confirmación dentro de la app**
  ("Upgrade to NoteFlow Bundle?") que explica que es un **cambio de plan de tu suscripción actual, no
  una segunda**, y que se **prorratea** (se abona lo no usado del periodo actual y se cobra ya solo la
  diferencia a la tarjeta guardada; desde la próxima renovación, precio del Bundle con el mismo ciclo
  mensual/anual; la fecha de renovación no cambia). "Confirm upgrade" lo aplica y el Bundle se activa
  en unos segundos. No aparece con una comp, con las dos suscripciones sueltas ni con el plan sin
  verificar. Igual en los detalles de IA y de Cloud. Tras pagar AI, **el proveedor NoteFlow AI se activa
  solo** en Settings → AI.
- **Builds sin backend configurado** (`cloudConfig.ts` vacío — no es el caso de las builds
  actuales): el panel solo muestra "NoteFlow account services aren't available in this build yet."
- Privacidad: la sesión (refresh token cifrado con `safeStorage`) vive en el proceso main y nunca
  llega al renderer; detalle técnico en `.agents/context/monetization.md`.

---

## Exportar / Importar notas

Settings → Data → Export / Import.

**Exportar**:
- `.noteflow` (JSON con todas las notas).
- También `.md` / `.txt` (una nota → archivo; varias → carpeta destino).

**Importar**: la pestaña Import abre primero un **selector de origen con tutorial in-app** (textos
i18n EN/ES) — cada fuente explica dónde está su botón de exportar y en qué formato:
- **NoteFlow file** → `.noteflow` / `.json`, o `.md` / `.txt` sueltos.
- **Markdown folder** → elige una carpeta de `.md`/`.txt` (p.ej. un vault de Obsidian); las
  **subcarpetas se mapean a grupos/folders**, y se conservan frontmatter YAML y `#tags`.
- **Notion** → export **HTML** (`.zip`) con *Include subpages* + *Create folders for subpages*.
- **Google Keep** → export de **Google Takeout** (`.zip`).
- **OneNote** → páginas o secciones exportadas desde **OneNote de escritorio para Windows** como
  «Single File Web Page (*.mht)» (Archivo → Exportar). Se eligen **uno o varios `.mht`** («Select .mht
  files») o **una carpeta** que los contenga («Choose folder», segundo botón del pie); una sección
  → grupo con sus páginas como notas. El tutorial avisa de que OneNote para web y para Mac no exportan
  a `.mht`. Las imágenes entran incrustadas y las etiquetas «Tareas pendientes» se convierten en tareas
  cuando se reconocen.

Tras elegir, muestra la misma **preview** con resolución de conflictos (los imports externos llevan
ids/dirs frescos → sin conflicto, y muestran el grupo/folder destino):
- **Skip** → mantiene la versión existente.
- **Overwrite** → reemplaza con la importada.
- **Keep both** → renombra y guarda ambas.

Detalles de los imports externos: el contenido entra en **modo markdown** (no en modo texto); las notas **sin
contenido se omiten** (las filas de BD / páginas título-solo de Notion no ensucian); subcarpetas →
grupos (1er nivel) + folders (anidados, aplanados a 2 niveles); imágenes y `.csv` de Notion no se
importan (v1); las de OneNote sí (incrustadas, con tope de tamaño). Implementación en `.agents/context/patterns.md` (importadores + IPC).

---
