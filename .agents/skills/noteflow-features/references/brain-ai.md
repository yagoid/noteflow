# El Cerebro: notas relacionadas, vista cerebro y panel de IA

- [Local AI — "Related notes" (Fase 1 de "El Cerebro")](#local-ai--related-notes-fase-1-de-el-cerebro)
- [La Vista Cerebro (Fase 2 de "El Cerebro")](#la-vista-cerebro-fase-2-de-el-cerebro)
- [Panel de IA — chat + segundo cerebro (Fase 3 de "El Cerebro")](#panel-de-ia--chat--segundo-cerebro-fase-3-de-el-cerebro)

Detalle técnico: `.agents/context/ai.md` y `.agents/context/ai/`.

## Local AI — "Related notes" (Fase 1 de "El Cerebro")

Un **índice semántico local** guarda cada **sección** de cada nota como un embedding y, para una
sección dada, encuentra las más afines de otras notas (y hermanas de la misma nota). **100 % local y
offline**: nada sale de la máquina y el índice es un derivado reconstruible desde los `.md`. Un índice,
tres consumidores: la pestaña **Related** del panel de IA (y el comando *Find related notes* de la
paleta), las conexiones de contenido del cerebro y el contexto del chat.

- **Activación:** desactivada por defecto; el cerebro muestra entonces solo la estructura. El botón
  **«Relate notes»** de la cabecera de Cerebro y de Tareas con agentes abre el diálogo para activarla
  (descarga el modelo y muestra el progreso de indexación); también desde Ajustes → IA.
- Las notas **cifradas se omiten**: no entran al índice.
- **Reindex** en Ajustes → IA, junto al interruptor «Local AI», con progreso; además el índice se
  actualiza solo al guardar (incremental, con debounce).

## La Vista Cerebro (Fase 2 de "El Cerebro")

El botón **Cerebro** del TitleBar abre la vista: la ventana se parte en dos mitades redimensionables,
el **panel de IA** a la izquierda (sustituye al sidebar) y el **grafo** a la derecha; la posición del
divisor se recuerda. Se vuelve con el botón Cerebro, la tecla de cierre o un clic en una nota. Es
**aditivo**: la lista de siempre sigue siendo el modo principal.

La vista de agentes (modo «Agents» del cerebro) está en `.agents/context/agent-tasks/product.md`
§ "Vista de agentes".

### Nodos y conexiones

- **Nodos:** grupos, carpetas y notas. Cada grupo es una región con su color; carpetas y notas
  heredan el de su grupo (las sueltas son neutras). No aparecen notas archivadas, cifradas ni
  temporales.
- **Estructura** (líneas sólidas): la jerarquía `grupo → carpeta → nota` que crea el usuario.
- **Contenido** (líneas tenues): notas que hablan de lo mismo según la IA local, aunque estén en
  grupos distintos. Sin IA local el cerebro funciona igual con la estructura, las relaciones que
  enlaza el usuario y la invitación a activarla.

### Aspecto 3D (por defecto)

Un **cerebro humano de alambre y puntos** (silueta lateral reconocible, circunvoluciones, cerebelo y
tronco) que deja ver su interior. Las notas viven en la corteza agrupadas por grupo y carpeta, las
relaciones viajan por dentro, las notas sueltas favoritas van al cerebelo y el **perfil de IA** ocupa
el núcleo. Está vivo: se enciende desde el núcleo al abrir, hay impulsos por las ramas, ondas al tocar
una nota o cuando responde la IA y un latido suave.

- Con «reducir movimiento» del sistema queda quieto en reposo (solo se mueve lo que responde a una
  acción); minimizado u oculto en la bandeja deja de dibujar.
- **Arrastrar gira** alrededor del centro (deja de rotar solo al primer toque) y la **rueda hace
  zoom**. Los nombres aparecen por niveles al acercarse (grupos, carpetas, notas), nunca se solapan y
  los de la cara de atrás salen atenuados.

### Aspecto 2D («Constelación»)

Sin WebGL, para equipos modestos o elegido en Ajustes → Apariencia. Un mapa plano con aire de
instrumento: cada grupo es una **constelación** alrededor del centro (el perfil de IA en el centro;
las notas sueltas en su hueco), con un polvo de puntos de su color más denso donde **más hay
escrito**. Las notas son puntos (mayores cuanto más texto); **anillo ámbar** = editada en las últimas
24 h, **punto rosa** = favorita. Los nombres llevan su antigüedad delante («3h», «2d») y no se pisan;
cada grupo lleva una llamada con nombre, número de notas y última edición.

- La disposición **está quieta**: se calcula antes de pintar y no se mueve al abrir ni al cambiar una
  nota (solo se recoloca lo nuevo).
- Se encaja sola al abrir y al redimensionar. Arrastrar el fondo mueve, la rueda hace zoom; **ver
  todo** (botón o tecla `0`) vuelve a encajarla. Abajo, la clave de símbolos, la leyenda de grupos
  (pasar por encima resalta el grupo; clic acerca la vista) y el **buscador** (tecla `/`; resalta las
  coincidencias, Enter las encaja y, si es una sola nota, abre su ficha).
- Al pasar por una nota el resto se apaga, sus relaciones se dibujan enteras y los nombres de sus
  vecinas se destacan; el tooltip dice título y «grupo · hace cuánto». Clic en un grupo → su vista de
  contenido; clic en una carpeta → acerca la vista.

Implementación: `.agents/context/ai/brain-2d.md`.

### Sin aceleración gráfica (2D temporal)

Si la GPU no está disponible o se pierde a mitad de sesión (Chromium pasa a WebGL por software y el 3D
iría a tirones quemando CPU), el cerebro se muestra en 2D **sin cambiar el ajuste de 3D**: cuando
vuelve la aceleración (normalmente al reiniciar) vuelve al 3D solo. Un aviso discreto arriba a la
izquierda (en Cerebro y Agentes) lo explica, con **Restart NoteFlow** y una ✕ que lo descarta para la
sesión; Ajustes → Apariencia también lo indica. Mientras tanto no sale el diálogo de equipos modestos
que ofrece el 3D.

### Pasar por una nota y hacer clic

Pasar el ratón o seleccionar una nota **resalta sus conexiones de contenido** y atenúa el resto. Un
**clic en una nota o sección** ancla junto a ella una ventanita de previsualización clicable (la misma
tarjeta que la [previsualización al hover](notes.md#previsualización-de-sección-al-hover)); pulsar
dentro navega a esa sección en el editor; se cierra con clic fuera o `Esc`.

### Iluminación por chat

Cuando el chat responde, las notas que usó **se encienden** en el grafo (anillos y una onda en 3D, un
brillo en 2D), sin llenarse de etiquetas. Mientras la IA escribe, varias notas barren sus relaciones a
la vez.

## Panel de IA — chat + segundo cerebro (Fase 3 de "El Cerebro")

La mitad izquierda de la vista cerebro, con pestañas **Chat**, **Related**, **Profile** y ⚙ ajustes del
proveedor. Detalle técnico: `.agents/context/ai/llm-chat.md`.

> **Dos interruptores independientes:** la **IA local** (embeddings) da el contexto RAG y las
> conexiones de contenido; el **proveedor LLM** (Ajustes) da el chat. El chat funciona sin la IA
> local, pero entonces responde sin contexto de las notas. Elegir **Off** como proveedor oculta el
> chat sin tocar la IA local.

### Chat

Responde **usando las notas como contexto** (RAG): streaming, botón de parar y **citas** clicables bajo
la respuesta (abren la nota en su sección e iluminan esas notas en el cerebro). Arriba: historial de
chats (local), nuevo chat y **selector de modelo** para la siguiente pregunta. Con NoteFlow AI, un
modelo que gasta la cuota al menos el doble de rápido que el recomendado lleva un badge rojo con el
multiplicador («x14»). Sin proveedor configurado, invita a ir a Ajustes.

- **¿Ha terminado?** Mientras la IA trabaja siempre hay una señal al pie: «Thinking…» cuando piensa
  sin escribir (también si se queda ~1 s callada a mitad), tres puntos mientras escribe, o la fila de
  la acción en curso o la tarjeta de confirmación. Sin señal, la respuesta ha terminado.
- **Adjuntar archivos (📎):** imágenes, PDF y .txt/.md, según lo que admita el **modelo activo**
  (.txt/.md siempre; en NoteFlow AI la visión la marca el catálogo del servidor). Salen como chips
  removibles sobre el campo; se puede enviar solo adjuntos. La app no extrae texto: el .txt/.md se
  incrusta y el PDF o la imagen van nativos al proveedor, desde el proceso principal. Siguen
  disponibles para las preguntas de seguimiento.
- **Acciones sobre la app:** el chat puede crear, editar, organizar y borrar notas, secciones, grupos
  y carpetas. No hay interruptor: el modelo actúa solo cuando se le pide. Cada acción se muestra
  inline (en curso → hecho / error) y los cambios aparecen al instante. Las **acciones destructivas
  piden confirmación** (tarjeta Confirm / Cancel). Las notas cifradas se listan, pero el agente no lee
  ni edita su contenido. Es tool-calling nativo, no el CLI.
- **Si algo falla a media respuesta** (p. ej. se agota la cuota mensual), el texto ya escrito se
  conserva y el error sale debajo en una fila roja con el motivo; nunca se corta en seco.
- **Deshacer lo que hizo la IA:** cada edición de una nota muestra **Deshacer** en su fila y revierte
  solo lo que cambió esa edición (si creó la nota, la borra); lo editado después en otras partes se
  conserva. Pregunta antes solo si alguien volvió a tocar justo lo que cambió la IA. No se puede si la
  nota o la sección se borraron después, ni si la nota se cifró o descifró (lo avisa). Los borrados no
  tienen Deshacer (ya piden confirmación). Dura mientras la app está abierta.

### Related

Las notas relacionadas por sección, eligiendo cualquier nota o sección como origen. Necesita la IA
local activada.

### Profile: el segundo cerebro

Cuestionario para generar la **nota de perfil** que la IA usa como contexto. **No aparece solo**: al
entrar al cerebro se aterriza en el chat (o en el proveedor si no hay ninguno) y se abre desde la
pestaña Profile, la paleta o Ajustes → IA (*Redo questionnaire*).

- Pensado para **cualquier persona** y mínimo esfuerzo, en secciones: *Professional*, *Personal*,
  *Your style* y *Working with the AI* (cómo quiere que le hable la IA: el chip que más ajusta las
  respuestas).
- **Pregunta de forma indirecta** (favoritos de baja fricción y binarias «esto o lo otro» diseñadas
  sobre el Big Five) en vez de pedir que el usuario se autoanalice; la IA deduce rasgos como pistas
  probabilísticas. Se mantienen unos chips directos de autodescripción.
  Decisión: `.agents/decisions/product-profile-indirect-questions.md`.
- Admite **adjuntos** (un CV en PDF, imágenes, .txt/.md, según el proveedor) y **enlaces** (LinkedIn,
  portfolio, GitHub…), cuyo contenido la app descarga y resume. La app nunca procesa los documentos:
  van directos al modelo.
- **Generate profile** infiere, abstrae y organiza todo en una nota de perfil en markdown, en el idioma
  del usuario, editable como cualquier nota.
- **Discreción:** el perfil describe al usuario en rasgos abstractos; los favoritos literales quedan en
  una sección final de baja relevancia y la IA no debe sacarlos a colación cuando no vienen a cuento.

### Ajustes del proveedor (⚙)

Igual en Ajustes → IA y en el panel del Cerebro (estrecho: etiquetas encima de cada control).

- **Resumen junto al título:** «Answers with <modelo>» solo si el proveedor activo **ha respondido**
  (un Test correcto o una respuesta del chat); configurado sin respuesta, «<modelo> · not tested yet»;
  sin configurar, «Not set up». Una prueba fallida o cambiar clave, modelo o URL lo devuelve a «sin
  probar». Motivo: la app nunca gasta la clave del usuario en una comprobación propia. NoteFlow AI no
  necesita prueba: basta con el plan.
- **Cinco filas con radio:** **NoteFlow AI**, **Your API key**, **Your subscription**, **Local model**
  y **Off**. La del proveedor en uso lleva la pastilla «In use · <proveedor>» (solo si ha respondido;
  si no, «Not tested · <proveedor>»). La fila elegida se despliega con su formulario.
- **Todos los campos se ven y se guardan antes de activar** la fuente: si la elegida no es la que usa
  el chat, un pie dice «The chat now uses X.» con **Use <proveedor>**; si aún no puede responder, el
  pie dice qué falta y el botón queda deshabilitado.
- **Model:** desplegable con chip «Recommended» y chip «≈N× quota» (rojo desde ≈10×). **Connection:**
  botón Test con el resultado al lado.

### NoteFlow AI (plan gestionado)

- Sin API key ni Base URL: usa la cuenta NoteFlow. **Quota** muestra el porcentaje gastado de la
  asignación mensual, que se mide por el **coste real** de cada petición (los modelos caros la gastan
  antes), y «Resets on <fecha>»: el día 1, porque el proxy mide el mes natural en UTC.
- **Model** ofrece solo los modelos curados que sirve el servidor: los nuevos aparecen sin actualizar
  la app, la lista se recuerda offline y el modelo elegido no cambia salvo que se retire (entonces pasa
  al primero del catálogo).
- **Sin el plan**, la fila muestra **Plan** con el precio y *View plan*, que abre el **detalle del
  plan** (*What's included* y una caja con el precio mensual y el anual; el periodo se elige en la
  página de pago). Sin sesión, el inicio de sesión (correo → código) está ahí mismo; con sesión,
  **Continue to payment** abre el checkout de Lemon Squeezy en el navegador. El Bundle es solo una
  línea al pie.
- **Si ya paga Cloud**, la caja es la **mejora a Bundle** con el diferencial y *Switch to Bundle* →
  confirmación con prorrateo (`.agents/skills/noteflow-features/references/sync-account.md`
  § "Pasarse al Bundle"). Motivo: no
  se vende la IA suelta a quien tiene Cloud porque las dos sueltas costarían más que el Bundle.
- Con el plan sin verificar, «Couldn't verify your plan yet — Retry» en lugar de cualquier oferta.
  Precios en el formato del idioma; cifras en `src/lib/subscriptionPlans.ts`.

### Se activa solo lo que tienes pagado

- NoteFlow AI con el plan AI, NoteFlow Cloud con el plan Cloud, ambos con el Bundle, en dos momentos:
  **al iniciar sesión** (primer login, dispositivo nuevo o vuelta a la cuenta) y **al suscribirse con
  la sesión abierta** (pagar → Refresh en Ajustes → Cuenta).
- Una sesión **restaurada al arrancar no cuenta como login**: si el usuario apagó Cloud o eligió su
  propio proveedor, no se le cambia en cada arranque.
- Cuando la app **confirma** con el servidor que una suscripción ya no está activa, apaga sola lo que
  pagaba, igual que al cerrar sesión: Cloud se desactiva (los cambios pendientes no se pierden y GitHub
  Sync se reanuda si estaba conectado) y el asistente vuelve al último proveedor propio. Sin poder
  verificar (sin red), no se apaga nada. Volver a suscribirse con la app abierta lo reactiva.

### Your subscription, Your API key y Local model

- **Your subscription:** usar una cuenta de ChatGPT, Claude o GitHub Copilot. ChatGPT abre el
  consentimiento en el navegador; Claude requiere el CLI de Claude Code con sesión iniciada
  (`claude auth login`); Copilot se autoriza con un código de dispositivo. Mientras ChatGPT o Copilot
  esperan al navegador, **Cancel** junto al botón ocupado aborta el intento sin mostrar error. Tras conectar, se elige
  modelo y **Use**. La cuota del proveedor cubre el chat y el perfil; admiten texto y las acciones
  sobre las notas. *Disconnect from NoteFlow* desvincula el proveedor en este equipo.
- **Your API key** (proveedores con clave: Anthropic, OpenAI, DeepSeek, MiniMax, Moonshot, OpenRouter,
  OpenCode Zen) y **Local model** (Ollama preseleccionado, o Custom OpenAI-compatible): clave
  (guardada, se ve enmascarada), URL, modelo (de la lista que da el proveedor o escrito a mano) y Test.
- **Cada proveedor recuerda su propia clave, modelo y URL**: cambiar de proveedor no las mezcla, y
  editar uno que no está en uso no toca el del chat. Las claves se guardan cifradas y no salen de la
  máquina.

### Off (ocultar la IA)

- Al elegir la fila Off, un pie explica qué se oculta y ofrece **Turn off**. Desaparecen la lengüeta
  del chat del editor (y su panel; si el chat estaba en una ventana aparte, se cierra y la
  conversación vuelve a la principal), las pestañas Chat y Profile del panel del Cerebro (quedan
  Related y ⚙), los comandos de IA de la paleta y la fila Profile de Ajustes → IA.
- **No se pierde nada:** el proveedor en uso y los ajustes de cada uno se conservan; la fila Off dice
  «Assistant off» y su pie ofrece **Use <proveedor>** para volver al de antes.
- Siguen igual la IA local (Related, conexiones del cerebro), el **autocompletado** (tiene su propio
  interruptor y no usa este proveedor), las tareas con agentes y el historial de chats.
- Es un ajuste **de este dispositivo** (no se sincroniza). Iniciar sesión o suscribirse a NoteFlow AI
  no lo vuelve a encender.

### Chat en el editor (sidebar flotante)

El mismo chat **sin salir del editor**. Se abre con una **lengüeta** fina pegada al borde derecho del
editor, a la altura de la fila del título y en la misma línea que la barra de tareas con agentes (con
el editor dividido, solo en el panel derecho; también en la vista bloqueada de una nota cifrada). No se
va con el título al hacer scroll: se queda en la esquina, y el panel con ella. El gesto explica lo que hace: el panel sale por donde está la lengüeta. Implementación:
`.agents/context/ai/editor-chat.md`.

- **Estados de la lengüeta:** en reposo es casi invisible (una estrella de cuatro puntas en gris, sin
  competir con el título); al pasar el ratón o con foco crece hacia la izquierda; desplegado, la
  estrella va rellena en acento y pulsarla pliega el panel; respondiendo con el panel plegado, un
  filete de acento late dentro (fijo con movimiento reducido); con el chat en una ventana aparte,
  muestra una flecha ↗ y la trae al frente.
- **Panel flotante:** entra deslizándose desde el borde derecho sobre el editor, sin empujar el texto,
  con ancho ajustable. Cuelga **justo debajo de la cabecera** de la nota: no tapa título, fecha, barra
  de agentes ni lengüeta. **Solo se pliega con la lengüeta** y arranca plegado al abrir la app.
- Es **la misma conversación e historial** que el chat del cerebro y se mantiene al cambiar de nota.
  Cabecera con selector de modelo, Historial, Nuevo chat y Abrir en una ventana aparte. A diferencia
  del cerebro, **no muestra preguntas sugeridas**. Sin IA configurada, ofrece ir a Ajustes → IA.
- **Contexto (barra sobre el campo):** qué ve la IA además del perfil: **Sección**, **Nota** o
  **Todas las notas** (búsqueda semántica). Es acumulable: lo añadido queda como chip con ✕ al cambiar
  de nota; se puede dejar vacío. Un chat nuevo empieza con la sección abierta. No se pueden añadir
  notas cifradas ni secciones ocultas a la IA. Aunque el contexto sea reducido, la IA sabe qué nota
  está abierta y puede **editarla directamente**, con los cambios en vivo y Deshacer.
- **Ventana aparte:** *Abrir en una ventana aparte* (deshabilitado mientras responde) mueve la
  conversación a una ventana propia con ⋯ (*Volver a la ventana principal*, Nuevo chat, Historial),
  chincheta para mantenerla encima y cerrar; recuerda tamaño y posición. Mientras está fuera, el chat
  del cerebro muestra «El chat está en una ventana aparte» (*Mostrar ventana* / *Traer aquí*) y *Ask
  AI* de la paleta pregunta en esa ventana. Al cerrarla, la conversación vuelve al panel del editor.
