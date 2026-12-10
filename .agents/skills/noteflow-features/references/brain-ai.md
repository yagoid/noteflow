# El Cerebro: notas relacionadas, vista cerebro y panel de IA

- [Local AI — "Related notes" (Fase 1 de "El Cerebro")](#local-ai--related-notes-fase-1-de-el-cerebro)
- [La Vista Cerebro (Fase 2 de "El Cerebro")](#la-vista-cerebro-fase-2-de-el-cerebro)
- [Panel de IA — chat + segundo cerebro (Fase 3 de "El Cerebro")](#panel-de-ia--chat--segundo-cerebro-fase-3-de-el-cerebro)

## Local AI — "Related notes" (Fase 1 de "El Cerebro")

Primera pieza del plan "El Cerebro" (segundo cerebro consultable). Un **índice semántico local**
indexa cada **sección** de cada nota como un embedding y muestra, para la **sección activa**, las
secciones más afines de otras notas (y hermanas de la misma nota) en un panel **"Related notes"**
al pie del editor. **100% local y offline** — nada sale de la máquina; el índice es un artefacto
derivado reconstruible desde los `.md`.

- **Activación:** la IA local está desactivada por defecto (`settings.ai.enabled`) y el cerebro
  muestra la estructura de las notas. Desde la primera visita a Cerebro o Tareas con agentes,
  el botón **«Relacionar notas»** de la cabecera abre el diálogo cuando lo pulsas. Si confirmas
  la activación, se descarga el modelo y puedes seguir el progreso de la indexación. También
  puedes activar la IA local desde Ajustes → IA.
- **Panel Related:** al cambiar de sección/nota, el panel actualiza las relacionadas; click en un
  resultado navega a esa sección. Las notas **cifradas se omiten** (no entran al índice).
- **Reindexar:** botón "Reindex" en Settings → AI (junto al toggle "Local AI", muestra progreso); el índice también
  se mantiene al día solo al guardar (incremental, debounce).
- Roadmap: este índice alimenta la **vista cerebro** (Fase 2 ✅) y el **chat RAG** (Fase 3 ✅, ver
  "Panel de IA" más abajo). Un índice, tres consumidores. Detalle técnico en `.agents/context/ai.md`.

---

## La Vista Cerebro (Fase 2 de "El Cerebro")

Modo visual conmutable: el **botón "Cerebro"** (icono de cerebro) en el TitleBar abre la vista. Desde
la Fase 3 la ventana se **parte en dos mitades redimensionables**: a la izquierda el **panel de IA**
(sustituye al sidebar, que se oculta) y a la derecha el **grafo** del cerebro; el divisor central se
arrastra y su posición se recuerda. Volver = botón Cerebro otra vez, tecla de cierre, o click en
cualquier nota. Es **aditivo** — la lista de siempre sigue siendo el modo principal.

- **Nodos:** grupos, carpetas y notas. Cada grupo es una región con **su color**; carpetas y notas
  heredan el color de su grupo (las notas sueltas son neutras). No aparecen notas archivadas,
  cifradas ni temporales.
- **Dos capas de conexiones:**
  - **Estructura** (líneas sólidas): la jerarquía `grupo → carpeta → nota` que tú creas.
  - **Contenido** (líneas tenues): notas que **hablan de lo mismo** según la IA, aunque estén en
    grupos distintos. Salen del índice semántico (necesita la IA activada).
- **Aspecto 3D (por defecto):** un **cerebro humano de alambre y puntos** —silueta lateral
  reconocible, circunvoluciones en relieve (bandas con el contorno brillante y surcos vacíos),
  cerebelo y tronco— que deja ver su interior tenue. Las **notas viven en la corteza** agrupadas
  alrededor de su grupo (cada carpeta con su parche), las relaciones viajan por dentro, las **notas
  sueltas favoritas** van al cerebelo y el **perfil de IA** ("IA Generated") ocupa el núcleo. Está
  vivo: se "enciende" desde el núcleo al abrir, **impulsos** recorren las ramas de cada grupo y las
  relaciones se disparan solas, hay **ondas** al tocar una nota y cuando la IA responde, y un
  **latido** suave desde el núcleo. Con "reducir movimiento" del sistema queda quieto en reposo
  (solo se mueve lo que responde a tus acciones: girar, pasar el ratón, la IA escribiendo); con la
  ventana minimizada u oculta en la bandeja deja de dibujar.
- **Interacción (3D):** **arrastrar gira** el cerebro alrededor de su centro (deja de rotar solo al
  primer toque) y la **rueda hace zoom** sobre ese mismo centro. Los nombres aparecen por niveles al
  acercarse: grupos siempre, luego carpetas, luego notas; nunca se solapan y los de la cara de atrás
  salen atenuados.
- **Aspecto 2D** («Constelación», sin WebGL, en equipos modestos o elegido en Ajustes → Apariencia): un
  mapa plano con aire de instrumento. Cada grupo es una **constelación** alrededor del centro (el perfil de
  IA en el centro, marcado con una cruz; las notas sueltas en su propio hueco), con anillos punteados
  concéntricos y un **polvo de puntos** de su color, más denso donde **más hay escrito**. Las notas son
  puntos pequeños (un poco mayores cuanto más texto), grupos y carpetas anillos huecos; **anillo ámbar** =
  editada en las últimas 24 h (y emite una onda suave), **punto rosa** = favorita. Los nombres van en mono
  con su **antigüedad delante** («now», «3h», «2d»; en ámbar si es de hoy) y no se pisan; cada grupo lleva
  una **llamada** con su nombre, su número de notas y su última edición («Work 16 · 1h»). Arriba a la
  derecha, una lectura: zoom, notas · relaciones, última edición. Un arco punteado recorre despacio el anillo
  exterior. La disposición **está quieta**: se calcula antes de pintar y no se mueve al abrir ni al cambiar
  una nota (solo se recoloca lo nuevo).
  - **Se encaja sola** al abrir y al redimensionar. Arrastrar el fondo mueve, la rueda hace zoom; **«ver
    todo»** (botón o tecla `0`) vuelve a encajarla. Abajo a la izquierda, la **clave** («3h = edited today ·
    ● favorite · dust = how much is written»), la **leyenda** de grupos con su recuento (pasar por encima
    resalta el grupo; clic acerca la vista a él) y el **buscador** (tecla `/`; resalta las coincidencias, Enter
    las encaja y, si es una sola nota, abre su ficha); abajo a la derecha, + / − / ver todo.
  - **Al pasar por una nota** el resto se apaga en ~0,2 s (sin cortes al saltar de una a otra), la nota crece
    un poco con un anillo fino, sus relaciones se dibujan enteras en el color de su grupo y los nombres de
    sus vecinas se destacan; un tooltip dice título y «grupo · hace cuánto». Clic en nota o sección → su
    ficha; clic en un grupo → su vista de contenido; clic en una carpeta → acerca la vista a ella.
- **Sin aceleración gráfica, 2D temporal:** si la GPU no está disponible o se pierde a mitad de sesión
  (Chromium pasa a WebGL por software y el 3D iría a tirones quemando CPU), el cerebro se muestra en 2D
  **sin cambiar tu ajuste de 3D**: en cuanto vuelve la aceleración (normalmente al reiniciar) vuelve al 3D
  solo. Arriba a la izquierda (en Cerebro y en Agentes, sin tapar la cabecera ni las tarjetas) un aviso
  discreto con filete ámbar lo explica —«Brain shown in 2D»; si se perdió en la sesión, que reiniciar suele
  recuperarla— con el botón **Restart NoteFlow** y una ✕ que lo descarta para la sesión. En Ajustes →
  Apariencia, bajo 2D/3D, se avisa de que ahora se muestra en 2D. Mientras tanto no sale el diálogo de
  equipos modestos que ofrece el 3D.
  **Hover/seleccionar** una nota **resalta sus conexiones de
  contenido** y atenúa el resto. **Click en un nodo de nota/sección** ancla junto a él una
  **ventanita de previsualización clicable** (la misma tarjeta apaisada que la
  [previsualización al hover](#previsualización-de-sección-al-hover), del mismo tamaño; su borde se
  marca al pasar el ratón); al **pulsar dentro de la ventanita** se navega a esa sección en el editor. Se cierra con click fuera o `Esc`.
  Click en un grupo abre la vista de contenido en ese grupo. Los nombres de las notas aparecen al acercar el zoom.
- **Capa de contenido:** se ve con la IA local activada (botón **«Relate notes»** de la cabecera, que abre
  el diálogo para activarla o desactivarla); sin ella, solo la estructura y las relaciones que tú enlazas.
- **Sin IA:** el cerebro funciona igualmente mostrando solo la estructura + el CTA de activación.
- **Iluminación por chat:** cuando el chat responde, las notas que usó **se encienden** en el grafo
  (anillos que se expanden y una onda desde cada nota en 3D / glow en 2D) — no se llenan de
  etiquetas, solo brillan. Mientras la IA escribe, varias notas "barren" sus relaciones a la vez.

## Panel de IA — chat + segundo cerebro (Fase 3 de "El Cerebro")

La mitad izquierda de la vista cerebro. Su UI sigue el idioma de la app (EN/ES). Pestañas:

- **Chat:** conversación con un LLM que responde **usando tus notas como contexto** (RAG). Streaming
  token a token, botón de **parar**, y **citas** clicables debajo de la respuesta (abren la nota en su
  sección) que además **iluminan** esas notas en el cerebro. Arriba: **historial** de chats (crear,
  abrir, borrar — se guardan localmente), botón **nuevo chat**, y un **selector de modelo** para elegir
  con qué modelo se hace la siguiente pregunta (con NoteFlow AI, si el modelo elegido gasta la cuota al
  menos el doble de rápido que el recomendado, un pequeño badge rojo **"x14"** a su izquierda lo avisa;
  tooltip "This model uses 14× more of your quota than the recommended one"; también en el panel lateral).
  Si no hay proveedor configurado, muestra un CTA a Ajustes.
  - **¿Ha terminado?** Mientras la IA trabaja siempre hay una señal al pie del chat: **"Thinking…"**
    cuando piensa sin escribir (al empezar, entre acciones o si se queda >~1 s callada a mitad de
    respuesta), **tres puntitos pulsando** mientras escribe, o la propia fila de la acción en curso /
    la tarjeta de confirmación. Cuando no queda ninguna señal, la respuesta ha terminado.
  - **Adjuntar archivos (📎):** junto al campo de escribir hay un botón de clip para mandar **imágenes,
    PDFs y .txt/.md** con tu pregunta — lo que el **modelo activo** admita (Anthropic: PDF+imágenes+texto;
    OpenAI-compatibles: imágenes+texto; .txt/.md siempre). En **NoteFlow AI** la visión va por modelo
    (la marca el catálogo del servidor); hoy todos los modelos curados aceptan imágenes, incluido el
    recomendado que viene elegido por defecto. Los archivos elegidos aparecen como **chips
    removibles** sobre el campo y quedan pegados al mensaje al enviarlo; puedes mandar solo adjuntos sin
    texto. La IA **lee los documentos directamente** (la app no extrae texto): el .txt/.md se incrusta en
    el mensaje y el PDF/imagen va nativo al proveedor. Los adjuntos siguen disponibles para **preguntas de
    seguimiento** en la misma conversación. (Privacidad: los bytes nunca salen del proceso principal.)
  - **Modo agente (acciones):** además de responder, el chat puede **actuar sobre la app**: crear,
    editar, organizar (mover a grupo/carpeta, renombrar, fijar/archivar) y borrar notas, secciones,
    grupos y carpetas. No hay interruptor — **las acciones están siempre disponibles** y el modelo
    decide actuar solo cuando se lo pides; si solo preguntas, solo responde. Cada acción se muestra
    **inline** en la respuesta (⟳ en curso → ✓ hecho / ✗ error) con un resumen ("Created note…",
    "Moved to group…"), y los cambios aparecen al instante en el sidebar/editor sin recargar. Las
    **acciones destructivas** (borrar nota/sección/grupo/carpeta) **piden confirmación**: aparece una
    tarjeta **Confirm / Cancel** y nada se borra hasta que confirmas. Las notas **cifradas** se pueden
    listar pero el agente no lee ni edita su contenido. (Implementación: tool-calling nativo, no el CLI.)
  - **Si algo falla a media respuesta** (p. ej. se agota la cuota mensual del plan NoteFlow AI
    mientras el modelo escribe o encadena acciones), **el texto ya escrito se conserva** y el error
    aparece justo debajo en una **fila roja** ⚠ con el motivo. Nunca se corta la respuesta en seco
    sin explicación.
  - **Deshacer lo que hizo la IA:** cada edición de una nota (crear nota, editar/renombrar/añadir
    sección, cambiar título o grupo…) muestra un botón **Deshacer** en su fila; al pulsarlo se
    revierte **solo lo que cambió esa edición** (si la IA creó la nota, se borra): lo que tú editaste
    después en otras secciones o en la nota se conserva. Solo pregunta antes si tú (u otra edición
    posterior) volviste a tocar justo lo que cambió la IA ("Lo que editó la IA cambió después").
    No se puede deshacer si la nota o la sección que cambió la IA se borraron después, ni si la nota se cifró o
    descifró después (lo avisa). Los borrados no tienen Deshacer: ya piden confirmación. Solo dura
    mientras la app está abierta (tras reiniciar, el botón desaparece).
- **Related:** las "Related notes" por sección (lo que antes estaba al pie del cerebro), eligiendo
  cualquier nota/sección como origen. Necesita la IA local (embeddings) activada.
- **Profile:** cuestionario del **segundo cerebro** — **no aparece solo**: al entrar al cerebro
  siempre aterrizas en el chat (o en el proveedor, si aún no configuraste ninguno) y el cuestionario
  se abre cuando pulsas la pestaña **Profile** (o desde la paleta / Ajustes → IA, botón "Redo questionnaire"). Pensado para
  **cualquier persona** (no solo
  perfiles técnicos) y para **mínimo esfuerzo**, organizado en **secciones**: *Professional* (a qué
  te dedicas, herramientas, en qué te enfocas), *Personal*, *Your style* y *Working with the AI*
  (**cómo quieres que te hable la IA** — el chip que más ajusta sus respuestas). **Filosofía:
  preguntar de forma indirecta en vez de pedirte que te auto-analices** (escribir tu personalidad
  cansa y sesga). Así, la mayor parte de la señal sale de **favoritos de baja fricción** (canciones/
  artistas, películas/series, libros, un viaje soñado) y de **binarias tipo "esto o lo otro"**
  (¿fin de semana planeado o improvisado?, ¿recargas a solas o con gente?…) diseñadas sobre el
  **Big Five**: la IA deduce rasgos a partir de lo que esas preferencias *representan*, como
  **pistas probabilísticas** (no verdades absolutas). Se mantienen también unos chips directos de
  auto-descripción (enfoque híbrido). Además puedes **adjuntar archivos** (un CV en PDF, imágenes,
  .txt/.md — lo que el proveedor activo sepa leer de forma nativa; Anthropic admite PDF e imágenes,
  los OpenAI-compatibles solo imágenes) y **pegar enlaces** (LinkedIn, portfolio, GitHub, web…),
  cuyo contenido la app descarga y resume. Al pulsar **Generate profile**, la IA no solo reformatea:
  **infiere, abstrae y organiza** todo (respuestas + documentos + enlaces) en una nota de perfil en
  markdown, en tu idioma, editable como cualquier nota. **Discreción:** el perfil describe quién
  eres en **rasgos abstractos**, no por los títulos exactos que diste; los favoritos literales
  quedan en una sección final de baja relevancia y la IA tiene **prohibido sacarlos a colación** en
  conversaciones que no vienen a cuento (te recomienda directo, sin "como te gusta tal película…").
  La app nunca procesa los documentos: se los pasa directamente al modelo.
- **⚙ Settings (proveedor):** sección **Assistant (AI chat)** con un resumen a la derecha del título: "Answers
  with <modelo>" solo si el proveedor activo **ha respondido** (una prueba "Test" correcta o una respuesta
  del chat; la app nunca gasta tu clave en una comprobación propia); configurado (clave + modelo) pero sin
  respuesta todavía, **"<modelo> · not tested yet"**; sin configurar (p. ej. recién instalada: Anthropic
  elegido **sin clave**), **"Not set up"**. Una prueba fallida o cambiar la clave lo devuelve a «sin
  probar» (cambiar modelo o URL también: es otra configuración). NoteFlow AI no necesita prueba: sin
  clave tuya que pueda fallar, basta con el plan. Debajo, **una lista con borde y cuatro filas con radio** —
  **NoteFlow AI** (etiqueta "€5.99/month"; "In your plan" si lo tienes; "Add to your plan" si pagas
  Cloud), **Your API key** ("Free" — pagas a tu proveedor), **Your subscription** y **Local model** ("Free", Ollama) —; la del
  proveedor en uso lleva la pastilla verde **"In use · <proveedor>"** (solo si de verdad ha respondido;
  hasta entonces, una neutra **"Not tested · <proveedor>"** con la pista de pulsar Test). La
  fila elegida (al abrir: la que está en uso, o NoteFlow AI si no hay nada configurado) se despliega
  con un **formulario de etiquetas a la izquierda** (Model, Connection, etc.). **Todos los campos se
  ven y se guardan antes de activar** la fuente: si la elegida no es la que usa el chat, un pie
  discontinuo dice "The chat now uses X." con el botón **"Use <proveedor>"**; si ese proveedor aún no
  puede responder, el pie dice qué falta ("Add an API key and choose a model to use OpenAI.", "Choose a
  model to use Ollama."…) y el botón queda deshabilitado. En el panel del Cerebro,
  estrecho, las etiquetas van encima de cada control.
  - **Model:** un desplegable con una fila por modelo (radio, nombre, chip "Recommended" y chip
    "≈N× quota" amarillo, rojo desde ≈10×). **Connection:** botón "Test" con el resultado al lado
    ("✓ Responds" o el error).
  - **NoteFlow AI (suscripción):** plan gestionado — sin API key ni Base URL (usa tu cuenta NoteFlow).
    Filas **Quota** (barra de consumo mensual en porcentaje, "N% of this month’s AI allowance used":
    la asignación se mide por el coste real de cada petición, así que los modelos caros la gastan
    antes; a la derecha, "Resets on <fecha>": el 1 del mes siguiente, porque el proxy mide el mes
    natural en UTC — en hora local, al oeste de UTC es la tarde anterior), **Model** (solo los modelos curados: sin texto libre — hoy ≈2× y ≈14× en los chips, según el catálogo vivo) y
    **Connection**. La lista de modelos la sirve el servidor: los modelos nuevos **aparecen solos** (sin
    actualizar la app), se recuerda entre arranques y offline, y tu modelo elegido no cambia (salvo si se retira: entonces
    pasa al primero del catálogo). **Sin el
    plan** (sin sesión o sin suscripción), la fila muestra **Plan** con el precio y "View plan", que abre
    el **detalle del plan** en lugar de la lista (enlace "← AI options"): a la
    izquierda **"What's included"** (sin Ollama ni API keys, modelos eficientes con tools e imágenes,
    asignación mensual con consumo visible, catálogo siempre al día, y "si cancelas, vuelves a tu
    propia clave o a un modelo local"); a la derecha **una caja de plan** con el precio mensual y
    debajo el anual con su ahorro ("or €49.99/year · save 30%"; mensual o anual se elige en la página
    de pago, y la caja lo dice), y la acción: **sin
    sesión, el inicio de sesión ahí mismo** (correo → código; también para quien ya paga); con sesión,
    **"Continue to payment"** (abre el checkout de Lemon Squeezy en el navegador). Nota "VAT included ·
    you pay on a secure page (Lemon Squeezy) · cancel anytime". El **Bundle** es solo una línea al pie
    ("Want your notes synced too? NoteFlow Bundle brings AI and Cloud together for €7.99/month" →
    "Choose the Bundle"). **Si ya pagas Cloud**, la caja es la **mejora a Bundle** (no te vende la IA
    suelta: Cloud + AI sueltas costarían más que el Bundle): "Your subscription becomes the Bundle…", el
    diferencial **"+€4.00/month"** (y "+€40.00/year si pagas anual"), el total y "Switch to Bundle" →
    confirmación con el prorrateo (ver Ajustes → Cuenta). Con el plan sin verificar, "Couldn't verify
    your plan yet — Retry" en vez de cualquier oferta. Los precios salen en el formato del idioma
    ("€5.99" en inglés, "5,99 €" en español). Vale igual en Ajustes → IA y en el **panel de IA del
    Cerebro**.
    **Se activa solo lo que tienes pagado** (NoteFlow AI con el plan AI, NoteFlow Cloud con el plan
    Cloud, ambos con el Bundle) en dos momentos: **al iniciar sesión** (primer login, dispositivo nuevo
    o vuelta a tu cuenta) y **al suscribirte con la sesión ya abierta** (pagar → Refresh en
    Ajustes → Cuenta). Una sesión que se **restaura al arrancar la app no cuenta como login**: si
    apagaste Cloud o elegiste tu propio proveedor, no se te vuelve a cambiar en cada arranque. Al revés,
    cuando la app **confirma** con el servidor que una suscripción ya no está activa (p. ej. Refresh en
    Ajustes → Cuenta, o el primer chequeo tras abrir la app si caducó con ella cerrada), **apaga
    sola** lo que pagaba, igual que al cerrar sesión: NoteFlow Cloud se desactiva (los cambios pendientes
    de subir no se pierden y GitHub Sync se reanuda si lo tenías conectado) y el asistente vuelve a tu
    último proveedor propio. Si no se pudo verificar el plan (sin red), no se apaga nada. Volver a
    suscribirte con la app abierta lo reactiva solo.
  - **Your subscription / Tu suscripción:** permite usar una cuenta de ChatGPT, Claude o GitHub Copilot.
    ChatGPT abre el consentimiento en el navegador y muestra los modelos de la cuenta. Claude requiere
    el CLI nativo de Claude Code y una sesión iniciada con `claude auth login`. Copilot se autoriza
    en el navegador mediante un código de dispositivo. Tras conectar, elige modelo y pulsa **Usar**.
    La cuota del proveedor cubre el chat y la generación del perfil al solicitarla. Estas conexiones
    admiten texto y las acciones habituales sobre las notas. **Desconectar de NoteFlow** desvincula
    el proveedor en este equipo.
  - **Your API key / Local model (gratis):** "Your API key" lista en **Provider** los proveedores con
    clave (Anthropic/Claude, OpenAI, DeepSeek, MiniMax, Moonshot, OpenRouter, OpenCode Zen) y "Local
    model" en **Server** los que no la necesitan (**Ollama** preseleccionado, o Custom
    OpenAI-compatible). Pegas tu **API key** si hace falta (guardada se ve enmascarada con ✓ y
    "Change"/"Remove"), ajustas la URL, eliges el modelo (o "Type another model…"; "Load list" /
    "Detect" lo pide al proveedor) y pruebas la conexión. **Cada proveedor recuerda su propia
    key/modelo/URL** — cambiar de proveedor no las mezcla, y editar uno que no está en uso no toca el
    que usa el chat. Las claves se guardan cifradas y nunca salen de tu máquina.
  - **Off / Desactivado (ocultar la IA):** quinta y última fila (icono de apagado). Al elegirla, un pie
    discontinuo explica qué se oculta y ofrece **"Turn off"**. Con el asistente apagado desaparecen
    **el botón del chat del editor** (y su panel flotante; si el chat estaba en una ventana aparte, se
    cierra y la conversación vuelve a la principal), **las pestañas Chat y Profile del panel de IA del
    Cerebro** (quedan solo **Related** y el ⚙ de ajustes), **los comandos de la paleta** *Chat with AI*,
    *Ask AI a question…* y *AI profile*, y la fila **Profile** ("Redo questionnaire") de Ajustes → IA.
    **No se pierde nada:** el proveedor en uso y la clave/modelo/URL de cada uno se conservan; la fila
    Off lleva la pastilla neutra **"Assistant off"**, el resumen de la sección dice **"Off"** y su pie
    ofrece **"Use <proveedor>"** para volver a encenderlo con el de antes (también vale el "Use …" de
    cualquier otra fila). Siguen como estaban: la **IA local** (Related, conexiones del cerebro), el
    **autocompletado** (tiene su propio interruptor y no usa este proveedor), las **tareas con agentes**
    y el historial de chats guardado. Es un ajuste **de este dispositivo** (no se sincroniza). Iniciar
    sesión o suscribirte a NoteFlow AI **no** lo vuelve a encender.

> **Dos interruptores independientes:** la **IA local** (embeddings, se activa en el cerebro) da
> contexto RAG y conexiones de contenido; el **proveedor LLM** (Ajustes) da el chat. El chat funciona
> sin la IA local, pero entonces responde **sin contexto de tus notas**. Elegir **Off** como proveedor
> oculta el chat sin tocar la IA local.

### Chat en el editor (sidebar flotante)

El mismo chat, **sin salir del editor**: una **lengüeta** fina pegada al borde derecho del editor (por
donde sale el panel), a la altura de la **fila del título**, en la misma línea que los botones de la
barra de tareas con agentes (con el editor dividido, solo en el panel de la derecha; también en la
vista bloqueada de una nota cifrada). Es la variante «A · Pestaña» del prototipo del 2026-12-09, que el
usuario ajustó ese mismo día tras probarla (lengüeta en la fila del título y panel colgando bajo la
cabecera): el gesto explica lo que hace.
- **En reposo:** 14 × 32 px, esquinas izquierdas redondeadas y las derechas rectas, borde fino salvo
  por la derecha, fondo `surface-3` y una **estrella de cuatro puntas** de 10 px en gris. Casi
  invisible: no compite con el título.
- **Al pasar el ratón o con foco de teclado** crece hacia la izquierda 8 px (de 14 a 22 px en reposo) y
  la estrella pasa al color del texto. La zona clicable es algo mayor que lo que se ve.
- **Desplegado:** la lengüeta sigue en la cabecera, algo más ancha (20 px), con el fondo del panel y la
  estrella **rellena en el color de acento**. Pulsarla pliega el panel.
- **Respondiendo con el panel plegado:** un filete vertical **en el color de acento** dentro de la
  lengüeta, junto a su borde izquierdo, que late; la estrella en acento. Fijo, sin latir, con movimiento
  reducido.
- **Chat en una ventana aparte:** 20 px de ancho y una flechita ↗ en vez de la estrella; la trae al
  frente.

Abre un **panel flotante** que entra deslizándose desde el borde derecho (y sale igual al plegarlo)
sobre la parte derecha del editor, sin empujar el texto, con ancho ajustable arrastrando su borde
izquierdo. Cuelga **justo debajo de la cabecera** de la nota, así que no tapa el título, la fecha, la
barra de agentes ni la lengüeta.
**Solo se pliega con la lengüeta** y arranca plegado cada vez que abres la app. Es **la misma
conversación e historial** que el chat del cerebro, y se mantiene tal cual al cambiar de nota.
Cabecera sin título visible (solo el icono ✦), selector de modelo y tres botones de
icono a la vista: **Historial**, **Nuevo chat** y **Abrir en una ventana aparte**. A diferencia del
cerebro, este chat (el panel y su ventana aparte) **no muestra preguntas sugeridas** (ni al empezar ni
tras cada respuesta). Sin IA configurada, ofrece ir a **Ajustes → IA**.

- **Contexto (barra sobre el campo de escribir):** decides qué ve la IA además de tu perfil. Tres
  botones: **Sección: …** (la sección abierta), **Nota: …** (la nota entera abierta) y **Todas las
  notas** (búsqueda semántica en todas). Es **acumulable**: lo que añadas se queda como chip con ✕ al
  cambiar de nota, y los botones pasan a ofrecer la nota/sección nueva; puedes dejarlo sin nada. Un
  chat nuevo empieza con **la sección abierta**. Las notas cifradas y las secciones ocultas a la IA no
  se pueden añadir. Aunque el contexto sea reducido, la IA sabe qué nota tienes abierta y puede
  **editarla directamente** ("reescribe esta sección", "añade un resumen"): los cambios aparecen en vivo
  en el editor y cada uno se puede **deshacer**.
- **Ventana aparte:** el botón *Abrir en una ventana aparte* de la cabecera (deshabilitado mientras
  responde) mueve la conversación a una ventana propia
  (con barra de título, ⋯ con *Volver a la ventana principal* / Nuevo chat / Historial, una
  **chincheta** para mantenerla siempre encima y cerrar). Recuerda su tamaño y posición. Mientras está
  fuera, la lengüeta del editor (con ↗) la trae al frente y el chat del cerebro muestra "El chat está en una
  ventana aparte" (*Mostrar ventana* / *Traer aquí*); "Ask AI" de la paleta pregunta en esa ventana.
  Al cerrarla, la conversación vuelve al panel del editor.

---
