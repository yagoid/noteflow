# Sync, NoteFlow Cloud, GitHub y cuenta

- [Settings → Sync: elegir backend y vista general](#settings--sync-elegir-backend-y-vista-general)
- [Fusión y copias de conflicto](#fusión-y-copias-de-conflicto)
- [NoteFlow Cloud (Settings → Sync)](#noteflow-cloud-settings--sync)
- [Historial de versiones de una sección (NoteFlow Cloud)](#historial-de-versiones-de-una-sección-noteflow-cloud)
- [GitHub Sync](#github-sync)
- [Cuenta NoteFlow (Settings → Account)](#cuenta-noteflow-settings--account)
- [Exportar / Importar notas](#exportar--importar-notas)

Detalle técnico: `.agents/context/sync.md`, `.agents/context/sync/`, `.agents/context/cloud/` y
`.agents/context/monetization.md`. Precios: `src/lib/subscriptionPlans.ts`, en el formato del idioma.

## Settings → Sync: elegir backend y vista general

**NoteFlow Cloud** y **GitHub Sync** son **mutuamente excluyentes**: solo un backend activo a la vez.

### Sin sync: la elección

La página es una elección: arriba «Only on this device — your notes are not syncing yet» y las dos
opciones como **dos tarjetas iguales, ninguna preseleccionada**: para quién es cada una, tres ventajas
que se leen en paralelo fila a fila (Cloud: sync automática, cifrada, historial de 30 días por sección
restaurable en la app; GitHub: repositorio privado propio, comprobación cada 15 s mientras se usa,
historial de versiones en Git), una etiqueta de precio discreta y su botón. Debajo, «Already have
NoteFlow Cloud? Sign in». Al elegir se abre ese panel con «← Sync options» para volver.

### Con un backend: la vista general

Sin selector de backend (cambiarlo casi nunca se hace). En el caso habitual cabe sin scroll:

1. **Tarjeta de estado:** proveedor y un **badge con el estado real**, el mismo que el botón ☁ de la
   titlebar (Cloud sin claves: «Setup needed»); una línea de datos (Cloud: última sync, tiempo real
   conectado, cambios pendientes; GitHub: `owner/repo` ↗, cadencia vigente, última sync) y **Sync
   now**.
2. Dentro, un **mapa de sync solo informativo**: este equipo → el proveedor → otros dispositivos y el
   CLI (conectado o no). El backend que no está en uso sale en discontinuo; los enlaces se ven
   discontinuos si el proveedor está bloqueado o con error.
3. Lo que Cloud necesite (crear claves, desbloquear) aparece **justo debajo de la tarjeta**. Ahí va
   también, lo primero, el aviso ámbar «Paused — the notes on this device came from …» con
   **Choose…** cuando las notas vienen de otro repo u otra cuenta (§ "Conectar a otro repositorio
   (las notas vienen de otro sitio)"): el badge dice **Action needed** y Sync now queda deshabilitado.
4. **Security and data** (Cloud) / **Repository and data** (GitHub): Cloud, cifrado estándar o
   privado con su botón para cambiar de modo (en privado, también **Lock**) y el historial de
   versiones; GitHub, el repositorio («NoteFlow's servers keep no copy») y el historial en Git (abre
   los commits). En ambos, **Local copies** (solo si existe alguna copia de «Use only the notes from
   …») y **noteflow CLI**.
5. **Other providers:** con Cloud activo y GitHub conectado, GitHub Sync «Paused» con **Mirror to
   GitHub** y **Disconnect**; con Cloud activo sin GitHub, «Not connected» con **View GitHub Sync**,
   que solo enseña lo que ofrece y que para cambiar hay que apagar Cloud (no hay botón de conectar
   mientras Cloud esté activo). Con GitHub activo, NoteFlow Cloud «Inactive» con **See NoteFlow
   Cloud**.
6. **Pie:** «Turning it off deletes nothing…» + **Turn off NoteFlow Cloud**, o «Disconnecting deletes
   nothing…» + **Disconnect GitHub**. Es cierto: apagar Cloud no borra notas locales ni de la nube, y
   desconectar GitHub no toca las notas ni el repo.

### noteflow CLI — "Connect the CLI too"

La fila **noteflow CLI** da al CLI su propio acceso al backend activo, para que lo que se escribe desde
la terminal o por agentes también se sincronice. Compacta en reposo; el flujo se despliega en la fila.

- **Cloud:** envía un código al email de la cuenta y pide el código en línea. El CLI inicia **su
  propia** sesión (la app sigue con la suya) y no hace pull. Con cifrado privado, un aviso explica que
  el CLI necesita la passphrase (prompt o `NOTEFLOW_CLOUD_PASSPHRASE`).
- **GitHub:** sin código; antes de copiar el token, un diálogo avisa de que el CLI lo guarda en base64,
  sin el cifrado del llavero del sistema.
- **Conectado:** «Connected with …» + **Disconnect CLI**, que solo quita lo del CLI, nunca la conexión
  de la app. Si el CLI ya estaba conectado desde la terminal, sale como conectado.
- Deshabilitado mientras haya que elegir qué hacer con notas de otro origen. En la versión de la
  Microsoft Store (sin CLI) la fila solo lo explica. Detalle: `.agents/context/cli/core.md`.

## Fusión y copias de conflicto

Vale para NoteFlow Cloud, para GitHub Sync (salvo como espejo de Cloud) y para el CLI con cualquiera
de los dos. Modelo técnico: `.agents/context/sync.md`.

- **Secciones distintas:** si dos dispositivos cambian secciones distintas de una nota (uno sin
  conexión, por ejemplo), al sincronizar **se combinan**, sin copia; también las secciones nuevas de
  cada uno. En los datos de la nota, título, grupo/carpeta y nombres de sección los decide el otro
  dispositivo; las etiquetas se suman, y una sección oculta a la IA o una nota favorita en cualquiera de
  los lados sigue así.
- **La misma sección:** se **fusiona ítem a ítem** dentro de la nota: lo añadido o cambiado en ítems
  distintos se combina (una tarea añadida en cada lado → quedan las dos; marcada aquí y editada allí →
  una, marcada y con el texto nuevo; filas de tabla, elementos de un dibujo).
- **La edición gana al borrado:** si uno borró algo (un ítem, una sección, la nota) que el otro editó,
  la versión editada se conserva y sigue visible.
- **El mismo texto escrito distinto:** ese ítem guarda **las dos versiones** entre marcas legibles
  (`> ⚠️ Sync conflict (<fecha>) — version from <equipo>:` … `> ⚠️ End of sync conflict`, en el
  idioma de la app). Nombran al equipo y la hora, no «este dispositivo», porque el texto se sincroniza
  a todos. La tarjeta del botón de sync lo avisa («look for the ⚠️ markers»); el usuario se queda con
  la buena y borra las marcas. El CLI imprime `Merged with conflicts: "<título>"`.
- **Mientras escribes:** si llega otra versión con la nota abierta, el siguiente guardado se monta
  encima (secciones cambiadas en los dos lados se combinan ítem a ítem), sin copia; el texto escrito
  distinto queda entre marcas («version that was being edited» / «version already saved») sin aviso
  en la tarjeta. Igual si escribes mientras el CLI o un agente cambian esa sección.
- **Notas cifradas:** no se pueden combinar. Si tu versión ya estaba guardada, gana la del servidor y
  la tuya va entera a una **copia de conflicto** «<título> (conflict copy AAAA-MM-DD HH:mm)», cifrada
  con la misma contraseña. Si en el otro dispositivo cambiaron la contraseña, tu guardado no se
  escribe encima: la nota se vuelve a bloquear y lo escrito en ese último segundo se pierde.
- **Cifrar gana:** si cifras una nota que otro dispositivo editaba, lo que escribieron allí va a una
  nota aparte **sin cifrar** «<título> (unencrypted copy …)», con su aviso (también si allí
  renombraron, borraron o crearon una sección). Al revés, si otro dispositivo la cifra mientras
  escribes, lo no subido va a una copia de conflicto en claro. Nunca quedan secciones en claro junto a
  la nota cifrada. Decisión: `.agents/decisions/sync-encryption-wins.md`.
- Las copias se suben como cualquier nota y se avisan en la tarjeta del botón de sync. Puede salir una
  copia de más (otro cliente que formatee distinto el YAML, un `note.md` ilegible) y conserva
  favorito, caducidad y alarmas (pueden sonar dos veces).
- La app y el CLI del mismo equipo comparten lo que saben de la nube: lo que sube uno no le parece al
  otro un cambio de otro dispositivo, y un comando del CLI sube solo lo que escribió. Huecos que
  quedan y casos límite: `.agents/context/sync/limits.md` y `.agents/context/sync/edge-cases.md`.

## NoteFlow Cloud (Settings → Sync)

Nube de notas **cifrada** de pago con dos modos de cifrado a elegir (como Obsidian Sync). Detalle
técnico: `.agents/context/cloud/overview.md` § "Modos de cifrado".

### Modos de cifrado

- **Standard (managed, por defecto y recomendado):** el usuario no guarda ningún secreto; la clave la
  custodia NoteFlow y el desbloqueo es automático con la sesión. El texto de la tarjeta es honesto:
  cifradas en tránsito y en reposo, pero NoteFlow técnicamente podría acceder a ellas.
- **Private (E2EE estricto, opt-in):** passphrase + recovery code; ni NoteFlow puede leer las notas.
  Perder los dos = notas irrecuperables, con aviso explícito.

### Flujo del panel según estado

- **Sin sesión:** el **detalle del plan** (*What's included* y una caja con precio mensual y anual; el
  periodo se elige en la página de pago) y el inicio de sesión ahí mismo (correo → código), que vale
  igual para suscribirse que para entrar si ya paga. El Bundle, una línea al pie.
- **Sin claves:** con la entitlement `cloud`, elección de modo con dos tarjetas (Standard
  preseleccionada); sin ella, el detalle del plan. Standard = un clic (*Enable*). Private = crear
  passphrase (con confirmación) → el **recovery code se muestra una sola vez**, copiable y con el
  aviso de que perder los dos es perder las notas → «I have saved my recovery code».
- **Cloud ya habilitado sin claves:** cuando Cloud se activa solo (al iniciar sesión o suscribirse),
  el panel muestra esas tarjetas como onboarding; Cloud ya cuenta como backend activo y **GitHub Sync
  ya está en pausa**. La sync arranca al configurar las claves.
- **Bloqueado:** en managed se desbloquea solo (reintento silencioso, típico de un arranque offline);
  en private, un campo acepta **passphrase o recovery code**.
- **Desbloqueado y activo:** la vista general. **Sync now** = pull + reintento de lo pendiente;
  **Lock** solo en private (en managed se re-desbloquearía solo).
- **Cambiar de modo:** a privado pide passphrase, muestra el recovery code una vez y borra la copia
  del servidor, avisando de que lo ya sincronizado pudo ser accesible hasta entonces. A estándar pide
  confirmación explícita con las dos advertencias (NoteFlow pasa a custodiar la clave y podría leer
  las notas, incluidas las ya subidas; la passphrase y el recovery code dejan de funcionar). Nunca es
  silencioso y requiere estar desbloqueado.
- Antes de activar a mano con GitHub Sync conectado, aviso «GitHub Sync quedará en pausa». La
  **auto-activación** (al iniciar sesión o suscribirse con el plan Cloud) lo pausa sin aviso.

### Gating por suscripción

- Exigen la entitlement `cloud` **crear las claves** (configurar una nube que no se podría activar no
  lleva a ninguna parte) y **Enable sync**. En su lugar sale el detalle del plan con **Continue to
  payment** (checkout de Lemon Squeezy en el navegador). Si ya paga AI, la caja es la **mejora a
  Bundle**, nunca Cloud suelto.
- **Unlock, Sync now, Disable y Lock no se bloquean** (la nube solo rechaza escrituras). Cuando la app
  confirma que la suscripción caducó, desactiva Cloud sola (`.agents/skills/noteflow-features/references/brain-ai.md` § "Se activa solo lo que
  tienes pagado"); los cambios sin subir quedan pendientes. Mientras Cloud siga activo y la nube
  rechace subidas, Sync now baja lo que haya pero **muestra el error de suscripción**.

## Historial de versiones de una sección (NoteFlow Cloud)

Con Cloud, cada sección guarda **versiones anteriores durante 30 días** sin que el usuario haga nada:
como mucho una cada 10 minutos mientras se edita, y **siempre** una justo antes de borrar la sección,
de un recorte grande (vaciarla o quitarle más de la mitad, con un mínimo de tamaño) y de una
restauración. Vale para lo editado desde la app, el CLI o el móvil. Es la ventaja de Cloud frente a
GitHub: historial **por sección, dentro de la app y restaurable**, en vez de commits en bruto.

- **Dónde se abre:** *Version history* en el `⋯` del editor y en el clic derecho de la pestaña de una
  sección. Solo en la ventana principal; no en notas con contraseña, solo locales ni vinculadas, ni en
  sticky o ventanas de sección.
- **Línea de tiempo** (izquierda), agrupada por días: arriba «Current version» y debajo cada versión
  con **dos horas**, cuándo se escribió ese texto → cuándo se sustituyó (tooltip «Written …, replaced
  …»), su tamaño y, si no fue una edición normal, una etiqueta (*Before a big cut*, *Before it was
  deleted*, *Saved before a restore*). ↑/↓ para moverse; Esc cierra.
- **Versión elegida** (derecha), con **Changes** (diff por líneas contra el texto actual, las líneas
  iguales plegadas) o **Preview** (renderizada, o monoespaciada en modo texto). Avisa si es idéntica a
  la actual o está vacía. Pie: **Copy**, **Restore as new section** y **Restore this version**.
- **Restore this version:** antes guarda el texto actual en el historial, así que restaurar nunca
  pierde lo que había; luego la sección cambia como **un solo paso de Ctrl+Z** y se sincroniza como
  cualquier edición. Si el texto actual **no se pudo guardar** (sync desactivado, cambios sin subir,
  sin conexión, sin suscripción, claves bloqueadas…), no sustituye en silencio: explica el motivo,
  recomienda *Restore as new section* y ofrece *Replace anyway*.
- **Restore as new section:** crea una sección nueva justo detrás, en el mismo modo, llamada «<Nombre>
  (version from <fecha>)»; la original no se toca.
- **Sin Cloud utilizable**, el panel **explica la función** con *View NoteFlow Cloud*. Otros estados:
  aún sin versiones, claves bloqueadas, sin conexión (Retry), plan sin verificar, nota sin historial y
  versión caducada.
- **Límites:** 30 días y un tope de versiones y de tamaño por sección. Renombrar la nota deja de
  mostrar el historial anterior al cambio de nombre. Desde la terminal: `noteflow history`.

Detalle técnico: `.agents/context/cloud/versions.md` § "Historial de versiones" y
`.agents/context/editor/sections.md` § "Historial de versiones: restaurar una sección".

## GitHub Sync

Settings → Sync («Connect with GitHub» en la elección inicial). Detalle técnico:
`.agents/context/sync/github.md` y `.agents/context/sync/origin.md`.

### Conectar

1. Introducir el nombre del repositorio donde se guardarán las notas; si no existe, se crea **privado**.
2. **Device Flow OAuth:** aparece un código de verificación.
3. El usuario visita `github.com/login/device`, introduce el código y autoriza.
4. La app detecta la autorización y conecta.

### Comportamiento tras conectar

- **Al arrancar**, pull automático.
- **En segundo plano**, busca cambios cada **15 s** con la app enfocada (y al volver a ella) y cada
  **5 min** sin foco. La comprobación es barata (solo pregunta si la rama se movió); el pull completo
  corre si hubo cambios o, como mínimo, cada 5 min.
- **Al guardar**, push automático con debounce; el icono ☁ indica cuándo sube. **Al borrar**, el
  archivo se elimina también del repo.
- **Si otro dispositivo cambió la nota** desde la última sync (y aquí también se editó), el push **no
  la pisa**: sincroniza y fusiona como en § "Fusión y copias de conflicto", y sube el resultado. Solo
  lo que no se puede fusionar (nota cifrada, `note.md` ilegible) acaba en copia de conflicto. Borrar
  aquí una nota o sección que cambió en GitHub no la borra allí: vuelve en la siguiente sync. Con
  NoteFlow Cloud activado GitHub es un espejo y no hace esto. El CLI (`noteflow push`) tampoco pisa.
- Se sincronizan las notas y los metadatos del dir de notas (grupos, carpetas, colores de sección,
  orden, plantillas, fragmentos y `ui-settings.json`).
- **Conectar a un repo que ya tiene sus grupos y carpetas:** los grupos, carpetas, plantillas y
  fragmentos locales **se unen** con los del repo (con el mismo id gana el repo) y la unión se sube; no
  se pierde nada. Apariencia, colores de sección y orden toman los del repo. La versión local
  reemplazada se guarda antes en `<userData>/github-metadata-backups/` (sin aviso en la UI). El CLI
  hace lo mismo en el `pull`, pero solo con grupos y carpetas.

### Conectar a otro repositorio (las notas vienen de otro sitio)

La app recuerda de qué repo vienen las notas de este dispositivo (el «origen», local; desconectar no
lo olvida). Si se conecta un repo **distinto** y hay notas que se sincronizarían (la nota de
bienvenida no cuenta), **no sube ni baja nada** y abre «Your notes came from somewhere else» con tres
opciones, **ninguna preseleccionada**:

- **Merge both:** las notas suben al repo nuevo y bajan las suyas.
- **Use only the notes from <repo>:** las notas se **mueven a una copia en este ordenador** (nada se
  borra ni se sube; con sus metadatos, salvo la apariencia) y se bajan las del repo. Las copias se
  abren desde Ajustes → Sync → *Local copies*. Si no se pueden mover (p. ej. un programa bloquea la
  carpeta), no se baja nada y el diálogo muestra el error. Aún no se puede restaurar una copia desde la
  app.
- **Cancel:** desconecta el repo nuevo; todo queda como estaba.

*Decide later* (o Escape) solo cierra el diálogo: el sync queda **en pausa** (botón de la titlebar en
ámbar, «Action needed» en Ajustes → Sync con *Choose…* para reabrirlo) y sobrevive a reiniciar.
Reconectar al **mismo** repo (aunque se haya renombrado), conectar sin notas sincronizables o la
primera conexión no preguntan. Con NoteFlow Cloud activado GitHub nunca pregunta (el dueño de las
notas es la cuenta de Cloud). También se detecta al arrancar si el CLI dejó la app conectada a otro
repo.

### Cambiar de cuenta de NoteFlow Cloud

La app recuerda también con qué **cuenta** se sincronizaron las notas. Si se inicia sesión con
**otra** y Cloud se activa (solo o a mano) habiendo notas sincronizables, **no sube ni baja nada** y
abre el mismo diálogo, por email:

- **Merge both** y **Use only the notes from <email>**, como con GitHub. Con la segunda, si GitHub Sync
  estaba conectado **se desconecta** (el diálogo lo avisa): su repo tenía las notas apartadas.
- **Cancel** = «Turn off NoteFlow Cloud on this device»: apaga Cloud, la sesión sigue iniciada y no
  vuelve a preguntar hasta encender Cloud a mano o volver a iniciar sesión.
- Mientras está pendiente quedan deshabilitados Sync now, *Mirror to GitHub* y *Connect the CLI too*,
  con el aviso de pausa. Volver a entrar con la **misma** cuenta no pregunta.

### Cruce entre los dos backends

«Use only the notes from …» de un backend sustituye las notas, así que el otro deja de reconocerlas:
tras usar solo las del repo, encender Cloud con la cuenta de siempre **pregunta** si hay notas (sin
notas, se re-adopta solo), y al revés. El diálogo dice entonces que las notas «now come from» la otra
sincronización.

### Un origen por carpeta de notas

El origen guardado es el de la carpeta de notas normal; con otra carpeta (`NOTEFLOW_NOTES_DIR`) no se
pregunta ni se guarda nada, y al volver a la normal se pregunta si toca.

### Panel de sync

- Vista general: estado real, repo (↗), cadencia, última sync y mapa informativo.
- **Sync now:** primero reintenta las subidas y borrados pendientes, luego pull.
- **Mirror to GitHub:** solo con NoteFlow Cloud activado, cuando GitHub queda en pausa y el repo se
  va quedando obsoleto (no le llegan los borrados ni lo que Cloud trae de otros dispositivos). Pide
  confirmación y deja el repo como **copia exacta** de este dispositivo: sube lo que falte o difiera y
  **borra del repo** lo que ya no exista aquí (nunca el README ni ficheros ajenos al formato). Las
  notas locales no se modifican; al terminar dice cuántos ficheros subió y borró.

### Privacidad

- El repo se crea privado si no existía; uno que ya existía conserva su visibilidad, por eso la app
  no lo llama «privado». El token se cifra con el SO (`safeStorage`) y no sale de la máquina.
- Sin servidor intermedio: comunicación directa con la API de GitHub. Sin telemetría.

## Cuenta NoteFlow (Settings → Account)

El apartado empieza por **el plan del usuario**, no por precios. Detalle técnico:
`.agents/context/monetization/account.md`.

### Tu plan y mejoras

- **«Your plan: Free»** con lo que incluye gratis (notas ilimitadas, sync con GitHub, el Cerebro y
  notas relacionadas con IA local, chat con clave propia u Ollama); sin sesión, además, «You don't
  need an account for any of this.». Todo lo gratuito funciona sin cuenta.
- Debajo, **Optional upgrades** como filas compactas (Cloud, AI y Bundle, con lo que ahorra el Bundle),
  cada una con su precio y **View**, que lleva a su detalle en Ajustes → Sync o Ajustes → IA.
- **Si ya paga un plan**, «Your plan: <plan>» con badge Active y ninguna tarjeta de precio: en su lugar
  una fila plegada «Add NoteFlow AI to your plan» (o Cloud) que explica que la suscripción **pasa a
  ser el Bundle** («you never pay for two subscriptions»), con el diferencial, el total, que solo se
  paga la parte prorrateada, **Switch to Bundle** y **Not now**. Si la suscripción no se puede cambiar
  desde la app (p. ej. una regalada), ofrece el otro producto como suscripción aparte.
- **Con el Bundle**, nada que vender.

### Iniciar sesión

- Sin contraseña: email → *Send code* → código por email → *Verify & sign in* (misma UX de código que
  el Device Flow de GitHub). *Use a different email* vuelve atrás. Sin sesión, el formulario va al pie.
- **Código incorrecto:** el error sale **pegado al campo** (no en la caja de arriba), con borde rojo y
  un shake corto, y el contenido queda **seleccionado** para reteclear; se borra al escribir.
  **Resend code** (con cuenta atrás) pide otro sin volver al paso del email.
- Los errores vienen traducidos: el proceso main manda un código de error, no texto en inglés.

### Con sesión

- Email, la tarjeta del plan, las mejoras que tocan, **Refresh** (relee las suscripciones), **Sign
  out** (solo este equipo; otros dispositivos y el CLI siguen dentro) y, aparte, **Delete account**.
- **Manage subscription:** solo si la cuenta tiene o tuvo una suscripción pagada con Lemon Squeezy, en
  cualquier estado (sigue habiendo facturas); no con suscripciones regaladas ni con el plan sin
  comprobar. Abre el **portal de cliente de Lemon Squeezy** ya identificado; si no consigue el enlace,
  abre la página de facturación genérica y avisa de que hay que entrar con el email de la
  suscripción. Es la única vía en la app para cancelar o cambiar de plan.
- **Delete account:** confirmación en un modal; borra la cuenta y los datos de NoteFlow Cloud y
  cancela la suscripción, pero **las notas de este ordenador se conservan**. Si va bien, cierra la
  sesión y desactiva Cloud en este equipo. Si falla (sesión no válida, suscripción que no se pudo
  cancelar, red), la sesión sigue como estaba y no se borra nada. Mismo comportamiento que la app de
  Android.

### Pasarse al Bundle

Con **una** de las dos pagada con Lemon Squeezy, *Switch to Bundle* no abre checkout sino una
**confirmación en la app** que explica que es un **cambio de plan de la suscripción actual, no una
segunda**, y que se **prorratea** (se abona lo no usado y se cobra ya solo la diferencia; desde la
renovación, precio del Bundle con el mismo ciclo; la fecha de renovación no cambia). No aparece con
una suscripción regalada, con las dos sueltas ni con el plan sin verificar. Igual en los detalles de IA
y de Cloud. Tras pagar AI, el proveedor NoteFlow AI se activa solo.

### Plan sin comprobar y llavero bloqueado

- **Plan sin comprobar** (arranque sin red, servidor caído) y sin uno guardado de antes: la tarjeta y
  los detalles de IA y Cloud muestran «Couldn't verify your plan yet — Retry» en vez de cualquier
  precio o mejora. Motivo: nunca ofrecer pagar algo que quizá ya se paga. Reintenta solo (cada vez
  más espaciado, al volver de suspensión y al recuperar la red); mientras, NoteFlow AI se deja usar
  (decide el servidor). La última respuesta buena se recuerda entre arranques.
- **Llavero bloqueado** (Linux antes de desbloquear el llavero, Keychain denegado en macOS): **no** se
  cierra sesión; un aviso ofrece Refresh o Sign out, y se recupera solo al desbloquear el llavero.
- Builds sin backend configurado (`cloudConfig.ts` vacío): el panel solo dice que los servicios de
  cuenta no están disponibles.
- La sesión (refresh token cifrado con `safeStorage`) vive en el proceso main y nunca llega al
  renderer.

## Exportar / Importar notas

Settings → Data → Export / Import. Implementación: `.agents/context/notes/import.md`.

- **Exportar:** `.noteflow` (JSON con todas las notas) o `.md` / `.txt` (una nota → archivo; varias →
  carpeta).
- **Importar** abre primero un **selector de origen con tutorial** que explica, para cada fuente, dónde
  está su botón de exportar y en qué formato:
  - **NoteFlow file:** `.noteflow` / `.json`, o `.md` / `.txt` sueltos.
  - **Markdown folder:** una carpeta de `.md`/`.txt` (p. ej. un vault de Obsidian); las subcarpetas
    pasan a grupos (primer nivel) y carpetas (aplanadas a 2 niveles); se conservan frontmatter y
    `#tags`.
  - **Notion:** export HTML (`.zip`) con *Include subpages* + *Create folders for subpages*.
  - **Google Keep:** export de Google Takeout (`.zip`).
  - **OneNote:** `.mht` exportados desde OneNote de escritorio para Windows (uno o varios, o una
    carpeta); una sección → grupo con sus páginas como notas. OneNote para web y Mac no exportan a
    `.mht` (el tutorial lo avisa). Las imágenes entran incrustadas y las etiquetas «Tareas pendientes»
    pasan a tareas cuando se reconocen.
- Después, la **preview** con resolución de conflictos: **Skip**, **Overwrite** o **Keep both**. Los
  imports externos llevan ids nuevos (sin conflicto) y muestran el grupo o carpeta de destino.
- **Doble clic en un `.noteflow`** (o "Abrir con NoteFlow"; es la app predeterminada de esa extensión): si
  trae una nota nueva, se importa sin preguntar y queda abierta; si ya está igual, se abre la que hay; con
  varias notas o un conflicto aparece la preview. Un archivo dañado da un aviso y no importa nada.
- Los imports externos entran en **modo markdown**; las notas **sin contenido se omiten** (las filas
  de base de datos o páginas solo con título de Notion no ensucian); las imágenes y `.csv` de Notion no
  se importan.
