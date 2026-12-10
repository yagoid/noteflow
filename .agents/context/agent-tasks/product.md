# Tareas con agentes: producto y experiencia de usuario

## Tareas con agentes (encargar una tarea a un agente de IA)
Una tarea de una checklist se puede **encargar a un agente de IA externo** (Claude Code, Codex… con el
CLI `noteflow`, en esta máquina o en otra con sync) y seguir desde la nota cómo va. **Apagado por
defecto**: se activa en **Ajustes → Agent tasks** (la primera del grupo *Your notes*, encima de *Data*) y no necesita que el
asistente de la app esté configurado. **El interruptor se sincroniza** entre tus dispositivos (con GitHub o
NoteFlow Cloud, también con el móvil): activarlo en uno lo activa en los demás; las opciones (*Run with*,
modelo, carpeta de cada nota, *Other computers*…) siguen siendo de cada equipo. Apagado, y sin tareas encargadas en las notas, la app no cambia.
- **El panel de Ajustes → Agent tasks** (2026-12-03, prototipo «A2 · Circuito + listas»; mismo esquema que
  Ajustes → Sync):
  - **Tarjeta de estado** arriba: el **interruptor** de la función, el título y una etiqueta — *Ready* (verde:
    activa y *Run* se puede usar), *Run unavailable* (ámbar: agente de terminal en la versión de Microsoft
    Store o en Windows sin Node.js) u *Off* —, una línea gris (*Run opens Claude Code in a terminal · set
    up on each device* —lo que abre *Run* se configura en cada equipo—, «…with the prompt written» con una app; el motivo si *Run* no está disponible; apagada,
    qué hace la función) y, activa, **Open agents view** (abre el cerebro en modo *Agents* y cierra Ajustes).
    Dentro, un **esquema**: *Your task* (en cola, en la nota) —▶ *Run*→ el agente (resaltado; debajo
    *Terminal*/*App* · el modelo si no es el por defecto · el esfuerzo) —*in parallel* / *one after
    another*→ *When finished* (*To review*/*Checked off* · *commit*/*no commit*, con el glifo de para
    revisar o hecha), y una rama discontinua a *Other computers* (*receives from N devices*, con *· without
    asking* en ámbar con *Everything*; *asks <equipos>*; o *none*, atenuado). El conector de *Run* lleva un
    punto que lo recorre cuando está listo; si *Run* no está disponible se pinta discontinuo en ámbar con el
    motivo corto (*⚠ needs Node.js*). **Cada nodo es un botón** que lleva a su lista con un destello breve.
    En ancho estrecho el esquema se apila. Apagada la función, todo el esquema sale atenuado y sirve de
    explicación; debajo, una línea con lo que trae activarla y «The switch syncs across your devices». Sin listas.
  - **Activa, tres listas con borde y sin iconos** (*Run* —a su derecha, el agente—, *When finished*,
    *Other computers*): cada fila con su título, **una línea gris que dice lo que hace el valor elegido**
    (cambia con la elección) y el control a la derecha; las notas y avisos van debajo, dentro de la fila.
    *Run*: *Run with* (con los avisos y, si se eligen, los campos del comando o enlace propios), *Model*,
    *Effort* y *Several tasks*. *When finished*: *The task*, *Git commit* y *Reports* (días; 0 = *never*).
    *Other computers*: ver «Run en otro equipo», abajo. Sin pie: se apaga con el interruptor de la tarjeta.
- **El estado de cada tarea se ve en uno de dos sitios:**
  - **En la propia casilla**, los dos que se entienden sin palabras: **en curso** (el borde de la caja
    "corre", en cian) y **hecha** con la casilla marcada (tick con una chispa en la esquina). Un clic en
    esa casilla **abre el informe** y no la marca ni desmarca. Sin marcar, los estados que piden atención
    también se dibujan en la casilla, en su color y junto a su etiqueta: **para revisar** y **fallida**
    con un punto en la esquina, **te necesita** con la caja que brilla y el punto latiendo,
    **interrumpida** con barras de pausa dentro, **sin señal** con un borde punteado que se desvanece. Su
    clic también abre el informe (se cierran desde él, con *Mark as done*). **En cola** (borde
    discontinuo con una chispa naranja en la esquina) un clic la saca de la cola, sin marcarla.
  - **A la derecha del texto**, junto a la fecha: en una tarea sin encargar, un **icono de robot** de
    17 px que aparece con la **franja de la fila** (igual que el de la fecha, ver «Tareas con deadline»),
    siempre **azul (cian)**, más intenso al apuntarlo o con el foco del teclado (clic → la tarea queda
    **Queued**, en cola, sin menú intermedio). Su **tarjeta de ayuda** dice *Hand to Claude Code* (el
    agente de Ajustes → Agent tasks → Run with; *Hand to an agent* con un comando o enlace propio)
    y «It goes into the queue. Start it with ▶ Run next to the title, or copy the prompt.»; donde Run no
    está disponible (sin Node en Windows con un agente de terminal, versión de Microsoft Store) solo
    habla de copiar el prompt desde la barra junto al título. El resto de
    estados, una **etiqueta pequeña** con su glifo y su nombre, sin borde y con un fondo tenue de su color.
    Clic en *Queued* la **quita de la cola**; en cualquier otra, abre el **informe**. Con el editor
    estrecho (una sticky, un panel dividido, una ventana pequeña: 600 px o menos) la etiqueta se queda
    solo en el glifo de color; el nombre sigue en su tooltip.
- **Estados** (cada uno con su color del tema y su glifo, un anillo que se va llenando): **Queued** (en
  cola), **Running** (en curso, el anillo gira), **Needs you** (te necesita: el agente ha hecho una
  pregunta; el punto late), **To review** (para revisar), **Done** (hecha), **Failed** (fallida),
  **Interrupted** (interrumpida) y **No signal** (sin señal: estaba en curso y lleva demasiado sin dar
  noticias). Cambian solos mientras el agente trabaja. Las animaciones se apagan con "reducir movimiento"
  del sistema.
- **Informe** (una ficha que abre a 360 px, anclada a la casilla o a la etiqueta): arriba el estado (glifo, nombre
  y `máquina · duración`) y el texto de la tarea; mientras el agente trabaja, a la derecha del
  estado, una **barra fina con el porcentaje** que el agente estima que lleva (`task report --percent`;
  en el color del estado). Bajo esos datos, **los tokens gastados y su coste estimado**
  (`1,2 M tokens · ≈ 3,40 US$`), en todos los estados menos *Queued* si se conocen: los miden solos los
  comandos del agente (Claude Code o Codex, CLI 2.26+) y el tooltip los desglosa por modelo. Es una
  estimación a precio oficial de API: con una suscripción no se paga aparte. Con qué agente y modelo se
  hizo solo sale cuando ya no trabaja (para revisar, hecha, fallida, interrumpida), detrás del importe
  (`… · ≈ 0,84 US$ · claude (Opus 5.5 · esfuerzo alto)`), o solo en esa línea si no hay gasto. Debajo una **línea de tiempo** con lo que
  consta: cuándo empezó (y en qué rama), **cada aviso que fue dando el agente con su hora** (qué estaba
  haciendo en cada paso; también con la tarea ya terminada; si son muchos, los anteriores se pliegan en
  *Show N earlier updates*), su **pregunta** si te necesita (se le
  responde **en su terminal** —o en Claude Desktop—, no en la app), por qué falló, cuándo terminó (con commits y ficheros) o
  que lleva sin señal. Luego el **informe que escribió**, con formato, plegado: *Read the full report* lo
  despliega. Si la tarea era de diseño o había algo difícil de explicar, el informe puede traer
  **capturas y dibujos** (Excalidraw o Mermaid, dibujados como en una nota) que el agente adjuntó al
  cerrarla. Un clic (o Enter) en uno lo abre **en grande** sobre toda la ventana, con el pie que le puso
  el agente; cualquier clic o `Esc` lo cierra y el informe sigue abierto. Igual en la ficha de la vista
  de agentes. Después del informe (una tarea puede tocar decenas de ficheros), si el agente cerró en el repo
  git de la tarea, los **ficheros que cambió** (*Changes*): una fila por fichero con su ruta (acortada,
  `src/…/view.ts`; la completa en el tooltip) y sus líneas `+24 −7` en verde y rojo, con los totales junto
  al rótulo; más de seis se pliegan a cinco con *Show all N files*. Igual en la ficha de la vista de
  agentes y en `noteflow task show`. Pie: *Copy id* y *Discard* como iconos a la izquierda; a la derecha la acción que el estado
  espera, resaltada (**Mark as done** en *To review*, **Back to the queue** en fallida / interrumpida /
  sin señal, **Open in Claude** —abajo— mientras un agente de Claude Desktop la tiene), y las demás al
  lado o como iconos con tooltip. **Discard** retira la tarea de los agentes y
  borra su informe (la tarea se queda en la nota — si el agente puede seguir trabajando, pregunta antes).
  En una tarea **hecha y marcada** ofrece **Reopen** (desmarca la casilla, ya que esa casilla abre el
  informe). Arrastra cualquiera de los tiradores laterales para ajustar el ancho. Con el foco en un
  tirador, usa las flechas izquierda/derecha o Inicio/Fin. `Esc` o un clic fuera cierran la ficha. Al
  volver a abrirla recupera el ancho inicial. Junto a la ✕, un **icono de robot** (*View this task in the
  agents view*) cierra el informe y abre la ficha de la tarea en la vista de agentes del cerebro.
- **Open in Claude**: si el agente trabaja (o trabajó) en **Claude Desktop** en **este** equipo, el
  informe ofrece abrir su conversación allí — la acción principal mientras la tiene (en curso, *te
  necesita*: se le contesta allí, sin señal) y la secundaria después (para revisar, fallida, interrumpida,
  hecha: para releerla). No en *Queued* ni para una tarea que corrió en otro equipo (la cabecera dice en
  cuál). Si Claude Desktop no se abre, el informe lo dice. Lo guarda el `noteflow task start` del agente
  (CLI 2.21+); con un agente en terminal no hay equivalente.
- **Marcar a mano la casilla** de una tarea encargada depende de su estado (2026-11-22):
  - **Queued**: hace lo mismo que su etiqueta *Queued*: sale de la cola (pierde el encargo) y **no** se
    marca (2026-11-23). Un segundo clic, ya sin encargo, la marca como siempre. Al marcar el padre, una
    subtarea en cola sí sale de la cola y queda marcada.
  - **No signal**: queda marcada y pasa a **Done**, conservando el informe; desde ahí su casilla abre el
    informe y ofrece **Reopen**.
  - **Running**: un agente sigue con ella, así que la casilla **abre el informe y no marca nada**.
  - **Needs you**, **To review**, **Failed** o **Interrupted** (2026-11-23): la casilla lleva el borde
    **del color de su etiqueta** (naranja, morado, rojo…; la misma caja, solo cambia el color) y hace
    **lo mismo que la etiqueta**: un clic (o `Espacio` con el foco en ella) **abre el mismo informe**, sin
    marcar nada. Para cerrarla, **Mark as done** en el informe.
  - Igual en las tarjetas kanban. Al **marcar el padre**, sus subtareas *To review*, *Failed* o
    *Interrupted* pasan a **Done** (marcadas). En un tablero, **soltar una tarjeta en la columna de
    hechas es marcarla**: una *To review*, *Failed* o *Interrupted* pasa a **Done** (es un gesto
    deliberado de cerrarla), y una *Running* o *Needs you* no se deja soltar ahí (vuelve a su columna).
  Una tarea ya marcada no se puede encargar. Si desmarcas a mano una tarea **Done**, su informe ofrece
  **Back to the queue**. Estado y casilla cambian juntos: un `Ctrl+Z` deshace los dos.
- **Deshacer deja la nota y los informes de acuerdo:** un `Ctrl+Z` (o `Ctrl+Y`) tras cualquier
  acción de una tarea con agente (*Mark as done*, *Back to the queue*, *Copy prompt*, marcar la casilla,
  quitar de la cola…) devuelve también su informe al estado de la línea. Tras **Discard** (o quitar de la
  cola), `Ctrl+Z` devuelve la tarea **con su informe**: nunca se pierde un informe por deshacer (mientras
  NoteFlow siga abierto). Rehacer (`Ctrl+Y`) vuelve a quitar la tarea de los agentes; su informe, ya sin
  tarea en la nota, se borra como el de cualquier tarea borrada (a los 7 días).
- Las **tarjetas kanban** muestran el estado igual: en su casilla (en curso / hecha) o como etiqueta.
- Opciones (en las listas del panel, solo con la función activada; ver «El panel» arriba): **When finished** — que el agente marque
  la tarea al terminar (*Check it off*) o la deje **para revisar** (*Leave for review*, por defecto) —, **Several
  tasks** — cómo hace un agente varias tareas enviadas juntas: **una detrás de otra** en su sesión o
  **en paralelo** (por defecto), lanzando un subagente por tarea a la vez (tareas que tocan los mismos ficheros
  o dependen entre sí van al mismo subagente; un agente sin subagentes las hace en serie; las preguntas de
  los subagentes te llegan por el agente principal) — y **Reports** — días tras los que se borra el
  informe de una tarea terminada (`0` = nunca; 30 por defecto). *Several tasks* solo cambia algo con 2 o
  más tareas: afecta al prompt copiado y a *Run*. **Git commit** — si el agente trabaja en una carpeta que
  es un repositorio git, si debe **hacer commit** de sus cambios al terminar (*Commit*) o dejarlos sin
  commitear para que los revises (*Leave uncommitted*, por defecto); fuera de git no se le dice nada.
  Con *Commit* y varias tareas **en paralelo**, los subagentes no commitean (comparten la carpeta y a
  menudo los mismos ficheros): commitea el agente principal al acabar todos, solo los ficheros de esas
  tareas, un commit por tarea si se pueden separar o uno común si no.
  Además, el agente escribe su informe, su progreso y sus preguntas **en el idioma de la app**, aunque
  las instrucciones del CLI vayan en inglés.
- Si una tarea llega **ya encargada** desde otro dispositivo y aquí la función está apagada, su estado se
  ve igualmente y abre el informe; lo que no aparece es el icono para encargar tareas nuevas.
- **No aplica** a notas vinculadas (Markdown plano) ni a **notas cifradas** (en una nota cifrada, aunque
  esté desbloqueada, no aparece el icono para encargar ni *Copy prompt*: el agente no podría leerla; los
  chips de tareas ya encargadas sí se ven): al poner contraseña a una
  nota con tareas encargadas, el diálogo avisa de que **sus informes se borran para siempre** y exige
  marcar una casilla para continuar. Después, esas tareas enseñan el estado que llevan escrito (sin
  deducir *Sin señal*) y su informe explica que las notas cifradas no guardan informes.
- **Una tarea devuelta a la cola** enseña en su informe solo que está en cola: nada del intento anterior
  (hora de inicio, motivo del fallo, informe), que el siguiente agente sustituye al empezar.
- **Enviar las tareas a un agente = copiar un prompt** y pegarlo en el agente (Claude Code, Codex…). El
  prompt va en el idioma de la app, es corto y le dice qué tareas hacer, en qué nota y sección, y cómo
  informar con el CLI (`noteflow task start … --on-finish …`, `report`, `ask`, `finish`, `fail`); el detalle
  de cada tarea se lo da el propio CLI. Antes de copiar, la app guarda la nota (el encargo ya está en
  disco cuando pegas). Tres sitios, solo en el editor principal de una nota normal (no en modo texto,
  notas vinculadas, cifradas ni stickies):
  - **Barra de cola**, a la derecha del título de la nota: aparece si la sección abierta tiene alguna
    tarea encargada a un agente, en **cualquier estado** (2026-11-23), y las cuenta con un **glifo y un
    número por estado**, con su color (en curso, te necesita —en amarillo—, en cola, sin señal y, detrás,
    para revisar, fallida, interrumpida y hecha; el nombre en el tooltip). Cuenta lo mismo que muestra su
    lista: no las hechas que desmarcaste a mano ni las fallidas/interrumpidas que marcaste. **Pulsar los recuentos** abre la **lista
    de las tareas con agente de la sección**, agrupadas: *Needs you* primero (con la pregunta del agente
    debajo), *Running* (con una barra fina y el **porcentaje** que lleva cada una —o el tiempo que lleva, si
    el agente no da porcentaje— y lo que está haciendo), *No signal* (cuánto lleva callada), *Queued* (con su
    puesto en la cola, `#1`, `#2`…) y después las que esperan que las mires: *To review*, *Failed* (con el
    motivo), *Interrupted*; al final, atenuadas, las ya hechas de la sección (*Done*, con hace cuánto
    terminaron). Pulsar una fila (o ↑/↓ + Enter) lleva a esa tarea en la nota y abre su informe;
    una en cola solo se señala (su chip la sacaría de la cola). Al final de *To review*, **Mark all N as
    done** las marca todas como hechas (lo mismo que *Mark as done* en cada informe) y pasan a *Done*; al
    final de *Done*, **Clear N done tasks** borra de la nota esas líneas con sus informes, tras preguntar
    en el sitio (una hecha con subtareas aún abiertas se queda, y se avisa). Las dos se deshacen con un
    solo `Ctrl+Z` y valen también para tarjetas kanban; no salen en solo lectura. Tras los recuentos, un
    **icono de robot** abre la nota en la **vista de agentes** del cerebro. Después, **Copy prompt** como icono, que
    copia el prompt de las que están **en cola**, en orden, y el botón **▶ Run | ▾** (el ▾ abre los
    ajustes de *Run* —con qué app se ejecuta, la carpeta del proyecto…— y *Copy prompt*). Con **alguna ya en cola**, delante de *Copy prompt* sale
    **Queue all N open tasks** (icono de lista con +): pone en cola de una vez las tareas abiertas de la
    sección —sin agente, sin marcar y con texto; las más externas, con sus subtareas; tarjetas kanban
    incluidas—, en un solo paso que deshace un `Ctrl+Z`; las que ya tienen un estado (fallida, a
    revisar…) se siguen re-encolando una a una. En ventanas estrechas se pliega a una píldora (glifo + número
    + un punto amarillo si alguna te necesita) que abre lo mismo en un popover (y sus recuentos, la lista). Con **2 o más en cola**,
    ese popover también deja elegir **Several tasks**: *One after another* / *In parallel* (por defecto *In parallel*; el mismo
    ajuste de Ajustes, cambiado ahí mismo; la explicación de cada opción, en su tooltip).
  - **Al seleccionar texto** aparece junto a la selección (a la derecha de su última línea si hay sitio;
    si no, encima) una **gota** redonda con un glifo (un tick
    discontinuo con chispa); al pasar el ratón se abre hacia la derecha con **Copy prompt** y **▶ Send to
    <tu agente>** (al soltar el ratón; no mientras se arrastra ni al escribir). Si la selección toca tareas sin marcar, **se ponen
    en cola** (todas a la vez: un `Ctrl+Z` lo deshace) y el prompt las nombra; el resto del texto
    seleccionado va como **contexto adicional**. Una tarea con subtareas cuenta como una (sus líneas
    indentadas son su detalle). No se incluyen las ya hechas ni las que un agente tiene en curso. Si no
    toca ninguna tarea, copia **solo el texto** con su procedencia y no cambia la nota.
  - **Copy prompt en el informe** de una tarea (fallida, interrumpida, sin señal…): la
    devuelve a la cola y copia su prompt (el tooltip lo avisa). Es la vía con teclado: la píldora de
    selección solo se alcanza con el ratón. Una tarea **para revisar** no ofrece *Copy prompt*, *Run* ni
    *Run on <equipo>* (en ningún sitio: informe, ficha de la vista de agentes, selección): lo que espera es
    que la leas y la marques hecha o la devuelvas a la cola (*Back to the queue*); desde la cola ya se puede
    volver a mandar.
  Tras copiar, el propio botón lo confirma un momento (*Prompt copied*). La primera línea del prompt
  nombra cada tarea por su texto abreviado y su id (*Haz esta tarea de NoteFlow: «Arregla el login»
  (k3f9a)*): así la app de IA titula la sesión con algo reconocible.
- **Run: lanzar el agente desde la app.** Junto a cada *Copy prompt* (barra de cola, píldora de selección,
  informe) está **Run**, la acción principal; envía exactamente lo mismo que copiaría.
  - **Con qué** se elige en Ajustes → Agent tasks → **Run with**: en una **terminal** (Claude Code —
    por defecto—, Codex CLI, Gemini CLI, OpenCode o un *Custom command* con `{prompt}` / `{promptFile}`) o
    en una **app de escritorio** (Claude Desktop, Codex app, OpenCode app —2.4 o posterior— o un *Custom link* con `{prompt}` / `{folder}`).
    Cada opción se entiende sin su grupo (el desplegable cerrado no lo enseña): «Codex CLI» / «Codex app».
    También se cambia en el menú del **▾** de *Run* (y en el popover de la píldora plegada): es su
    primera fila, *Run with*, un desplegable con los mismos dos grupos. Ahí solo salen las opciones con
    las que *Run* sigue disponible en este equipo (sin el grupo *Terminal* en la versión de la Microsoft
    Store o en Windows sin Node.js con el modo terminal elegido; si *Run* está en una app, en Windows
    sin Node el grupo sí sale, porque Node solo se comprueba en modo terminal, y elegirlo hace que
    *Run* y el ▾ desaparezcan). Las filas de modelo y esfuerzo aparecen o desaparecen según lo
    elegido. El comando o enlace personalizado solo se escribe en Ajustes: si se elige sin haberlo
    escrito, una línea naranja bajo el desplegable lo recuerda.
  - **Modelo** (*Model*, debajo de *Run with*): con Claude Code, Codex o Gemini CLI en terminal, el
    modelo con el que arranca ese agente — uno por agente, vacío = el que el agente use por defecto
    (*Agent's default*). Es un campo de texto que admite cualquier nombre que conozca el agente; para
    Claude Code sugiere, por este orden, **Opus (latest)**, **Sonnet (latest)** y **Haiku (latest)** (los
    alias `opus` / `sonnet` / `haiku`: siempre el más nuevo de cada familia) y las versiones fijas
    **Opus 5.5**, **Sonnet 5.5**, **Haiku 5.5** y **Fable 5.2** (guardan el id completo,
    `claude-opus-5-5`…, y no cambian aunque salgan otras). Un nombre con espacios u otros caracteres raros
    se queda en el campo con un aviso y no se guarda. No aparece con una app de escritorio, un *Custom
    command* (el modelo va en el propio comando) ni OpenCode (su sesión no admite elegir modelo al
    lanzarla). También se cambia en el menú del **▾** de *Run* (y en el popover de la píldora plegada):
    *Model · <agente>*, el campo y, debajo, los modelos como palabras de un clic en dos líneas — *Default*
    (lo vacía) con los «latest», y debajo las versiones fijas; un modelo escrito a mano se ve en el campo
    sin marcar ninguna. El informe de la tarea, ya terminada, lo muestra con el agente detrás de lo
    gastado: `… tokens · ≈ … · claude (Opus 5.5)` (un alias, tal cual: `claude (opus)`).
  - **Esfuerzo** (*Effort*, debajo de *Model*; solo con **Claude Code** en terminal): cuánto piensa antes
    de actuar — *Default* (el suyo), *Low*, *Medium*, *High*, *Extra high* o *Max* (más es más lento y
    gasta más del plan). En Ajustes es un desplegable; en el menú del **▾** de *Run*, una escala de cinco
    barras que suben (rellenas hasta el nivel elegido, con su nombre en la línea del rótulo) más
    *Default*; se guarda al clic. El informe lo añade al modelo: `claude (Opus 5.5 · high effort)`.
  - **Comando o enlace personalizado: confirmación del sistema.** La primera vez que se ejecuta —y cada
    vez que cambia— NoteFlow enseña en un diálogo del sistema el comando o enlace exacto y pide
    confirmarlo (*Cancelar* por defecto). Con un enlace web (http/https) avisa de que el texto del
    prompt, que es contenido de tus notas, viaja en la dirección hasta ese servidor (también lo dice
    Ajustes bajo el campo). Los agentes de la lista no piden nada.
  - **Antes de tocar la nota, comprueba que se puede ejecutar** (carpeta, confirmación, agente
    instalado): si no, lo dice y las tareas se quedan como estaban. Si el fallo llega después de
    encolarlas (no se pudo abrir la terminal), el aviso dice que quedan en cola.
  - **Carpeta del proyecto**: cada nota tiene la suya, guardada solo en este equipo. No puede ser una
    carpeta de red (`\\servidor\recurso`) con un agente de terminal en Windows. La primera vez que
    pulsas Run en una nota se abre el selector de carpetas (si cancelas, no pasa nada). Se ve y se cambia
    o quita en el menú del **▾** de *Run* en la barra de cola (o en el popover de su píldora plegada). Si la carpeta guardada ya no existe, vuelve a pedirla.
  - **Terminal**: se abre una ventana de terminal en esa carpeta (Windows Terminal o `cmd`; Terminal.app
    en macOS; la terminal del sistema en Linux) con el agente ya trabajando; el CLI lleva el seguimiento
    (reclama las tareas, mantiene la señal, y al salir el agente pregunta qué pasó con las que no cerró).
    La ventana se queda abierta para leer el resumen. Antes de abrirla la app comprueba que se puede: si
    el agente no está instalado, o no hay tareas en cola, lo dice sin abrir nada.
    **En Windows hace falta Node.js 18 o posterior instalado** (la terminal ejecuta el CLI con él): sin
    Node, Run no aparece con un agente de terminal y Ajustes → Agent tasks lo explica bajo *Run with* (instalar
    Node y reiniciar NoteFlow, elegir una app de escritorio o usar *Copy prompt*).
  - **App de escritorio**: se abre la app en esa carpeta con el prompt **ya escrito**; hay que pulsar
    Enter allí. Si el prompt es demasiado largo para un enlace, se copia al portapapeles y el aviso dice
    que lo pegues. Aquí el seguimiento depende de que el agente ejecute los comandos del prompt.
  - El agente usa el CLI `noteflow` que tenga en su `PATH` (versión 2.18 o posterior) para informar; el
    CLI que lanza la terminal es el que trae la app (con un modelo elegido, `noteflow run --model`, v2.20;
    con un esfuerzo, `--effort`, v2.23).
  - Si no se puede abrir una terminal, el aviso remite a *Copy prompt*, que sigue al lado. En la versión
    de **Microsoft Store** Run solo existe con una app de escritorio elegida (no puede abrir una terminal
    con el CLI).
- **Run en otro equipo** (2026-12-02): pedir desde un dispositivo que **otro PC con NoteFlow abierto** ejecute
  tareas, sin nadie delante de ese PC (detalle técnico: `patterns.md` § "Tareas con agentes: ejecutar desde
  otro dispositivo").
  - **En el PC que ejecuta** (Ajustes → Agent tasks, lista *Other computers*, solo donde Run en terminal es
    posible): *Requests from other devices* (apagado por defecto; encendido lleva la etiqueta *On*). Encendido,
    filas propias en la misma lista: el nombre del equipo, **Agent** (con qué
    agente se ejecutan, ver abajo), *Permissions* —
    *Everything* (por defecto en un equipo nuevo: los agentes ejecutan comandos sin preguntar) o *Edits
    only* (Claude pregunta lo demás en la app de Claude; los otros agentes no pueden ejecutar comandos)—, *Paired devices* con *Remove* y
    **Pair a device**: un modal pide la etiqueta del dispositivo (por defecto *Phone*) y enseña **una sola
    vez** un QR y el código `nfrun1.…` con *Copy*; al cerrarlo no hay forma de volver a verlo (se empareja
    otro). Solo se ejecutan las notas que tienen **carpeta de proyecto en ese PC**; con Claude Code la
    sesión aparece en la **app de Claude** (Remote Control) y desde ahí se le contesta. El PC tiene que estar
    encendido, con NoteFlow abierto. **Agent** es un desplegable: *Same as Run with (<agente>)* —por
    defecto: el de *Run with*, siempre en una terminal; con una app de escritorio elegida, el CLI de su
    agente (Claude Desktop → Claude Code, la app de Codex → Codex CLI, la de OpenCode → OpenCode), porque
    una app necesita a alguien delante, y así lo dice una nota bajo la fila (*Runs them with OpenCode in a
    terminal: a desktop app needs someone at the keyboard*)— o uno de los agentes de terminal que pueden
    ejecutarse sin nadie delante: Claude Code, Codex CLI, Gemini CLI u OpenCode (nunca un comando o enlace
    propio ni una app). Sirve para que las peticiones usen otro agente que el botón Run de este PC. Cambiarlo
    no pide confirmación. Bajo la fila, en amarillo, si no se ejecutarán y por qué (enlace o comando propio
    en *Run with* con *Same as Run with*, u OpenCode con *Edits only*). Activar el interruptor, elegir *Everything* y crear un emparejamiento
    piden antes confirmación en una **ventanita propia de la app** (no del sistema ni dentro de Ajustes:
    la abre el proceso principal, modal, con los colores del tema; título, el detalle en gris y dos botones
    —*Cancel* neutro y con el foco, la acción en relleno sólido, en amarillo de aviso cuando es dejar que
    los agentes ejecuten comandos sin preguntar—; `Esc` o cerrarla = cancelar). Activarlo con *Everything*
    es **una sola** pregunta que avisa también de eso (con un filete amarillo); con el código a la vista,
    el modal solo se cierra con *Done*. Si alguien cambia el texto de la tarea, el título de la nota o el
    nombre de la sección después de pedirla, esa tarea no se ejecuta (queda *Failed* con el motivo).
  - **En el dispositivo que pide**: *Computers you can run on* (en Ajustes, también en la versión de
    Microsoft Store) — *Add a computer* pide pegar el código (no admite el de este mismo equipo); *Remove* lo
    olvida. Luego, **Run on
    <equipo>** en el menú del informe de una tarea y en el **▾** de la barra de cola (o el popover de su
    píldora) — y en la **vista de agentes** del cerebro: en la ▾ de *Run* del proyecto y en el pie de la
    ficha de una tarea (ver «Vista de agentes») —: deja las tareas en cola y firma la petición; el botón dice *Requested on <equipo>*. Empieza
    cuando ese PC sincroniza (con GitHub, como mucho ~1 min; con Cloud, al momento). En el CLI: `noteflow
    devices pair <código>` y `noteflow task request <id> --on "<equipo>"`. **Pedir la cola** (la barra de
    cola, la ▾ y el *Run* de la cabecera de la vista de agentes) manda solo las tareas en cola **aún no
    pedidas**: hasta que ese PC la reclama la tarea sigue *Queued*, y pedirla otra vez la ejecutaría dos
    veces. Con todas pedidas, el botón dice *Requested on <equipo>* (o *Requested*, pedidas a varios) y no se
    puede pulsar; para volver a pedir una, desde su informe o su ficha. Una rechazada se puede pedir otra vez.
  - **En la línea de la tarea**: pedida, el chip dice *Requested on <equipo>* (tooltip con la hora) en vez de
    *Queued*, y pulsarlo abre el informe (no la saca de la cola). Rechazada, el chip dice *Didn't run on
    <equipo>* en rojo y la casilla se dibuja como la de una tarea fallida; los dos abren el informe. En la
    lista del contador de la barra de cola, una línea bajo la tarea lo dice también. Se actualiza en vivo.
  - **El informe** de la tarea en cola dice *Requested on <equipo> · <hora>* o, en naranja, *<equipo>
    couldn't run it: <motivo>* (sin carpeta allí, agente no instalado, petición de más de un día…); la tarea
    sigue en cola.
  - Con el código de emparejar a la vista, ni `Esc` ni un clic fuera cierran el modal ni Ajustes: solo *Done*.
  - Sin nadie delante, el agente arranca en su modo no interactivo y, al acabar, lo que quedó abierto queda
    *Interrupted* (no hay preguntas finales).
- **Vista de agentes en el cerebro:** todas las tareas con agentes de todas las notas, por proyecto, con
  su estado, su ficha y *Run*, sin abrir la nota — ver «La Vista Cerebro» § «Vista de agentes».

## Vista de agentes (modo «Agents» del cerebro)

Solo con **Agent tasks** activado (Ajustes → Agent tasks). Entonces la vista cerebro tiene dos modos: **Agents**
(se abre en él la primera vez) y el cerebro de siempre. Se cambia con **«View only the brain»** (en la
cabecera de la vista de agentes) y con el botón **«Agents»** (arriba a la derecha, junto a *Relate notes*, el interruptor de la IA local); el
modo se recuerda en este equipo. Es para gestionar las tareas con agentes **sin ir a la nota**: todo lo que
se hace aquí se escribe en las mismas líneas de la nota (y lo ve el editor).

- **Qué es un proyecto:** una nota con alguna tarea encargada a un agente, o con carpeta de proyecto para
  *Run* en este equipo. **«+ Project»** se abre en dos caminos: **«New note»** (escribes el nombre; crea la
  nota con las secciones *Tasks* y *Notes* y abre el alta de su primera tarea; su carpeta se elige después,
  arriba de sus tareas) y **«Existing note…»** (buscas entre tus notas que aún no son proyecto y, al elegir
  una, se abre el selector de carpeta del sistema para indicar dónde está el proyecto en este equipo: al
  guardarla pasa a ser proyecto y se enfoca; si cancelas, no se añade). Sin ningún proyecto, la vista lo
  explica y ofrece «+ Project». Las notas cifradas, vinculadas o archivadas no aparecen.
- **Qué secciones salen:** solo las que tienen **al menos una tarea encargada a un agente** (en cualquier
  estado, también hecha); dentro de ellas, las tareas sin encargar salen como «Not handed over» y se pueden
  encolar. Una sección con checklists normales y ninguna para agentes no sale ni cuenta. Para trabajar en
  una de esas, el ganglio enfocado acaba en **«+ task in another section»**: abre la lista de esas
  secciones y elegir una la muestra con sus tareas y el campo de tarea nueva abierto; si te vas a otro
  proyecto (o sales) sin encargar nada en ella, vuelve a ocultarse. Un proyecto que solo tiene carpeta
  muestra en su columna «No tasks for agents here yet» y un «+ task in <sección>» por cada sección.
- **Cómo se ve:** el cerebro queda detrás, un poco apagado y desplazado a la izquierda, **girando como
  siempre** (arrastrarlo lo para); el chat de la izquierda se pliega mientras tanto. **En 2D** se encaja en el
  hueco libre de la izquierda (en estrecho, en la franja de arriba), se ve entero, como en Cerebro (un poco
  apagado en conjunto), y los proyectos destacan encima con un aro de su color (más marcado en el enfocado)
  y su nombre en negrita; pasar el ratón por un nodo funciona igual que en Cerebro; se puede mover y hacer zoom igual que en Cerebro, y tras
  moverlo aparece un botón «ver todo» (o tecla `0`) que lo vuelve a encajar. Las sinapsis salen de sus
  nodos igual que en 3D. Encima, de izquierda a derecha:
  - **Ganglios** (los proyectos), cada uno con un borde fino (se ve que se pulsan), la pestaña del color
    de su grupo y lo más urgente (te necesita, fallida, en curso…). Pulsar uno lo enfoca (con un aro de su
    color): se abre en sus **secciones**; pasar el ratón por una sección atenúa las tareas de las demás y
    pulsarla abre una tarea nueva ahí.
  - **Las tareas del proyecto**, por secciones y en el orden de la nota (no se recolocan al cambiar de
    estado). Arriba, el nombre, su **carpeta** (pulsarla la cambia) y **▶ Run N** (ejecuta la cola de ese
    proyecto; la ▾ ejecuta la de todos y tiene los ajustes de ejecución; en ella, la fila «Only
    <proyecto>» acaba en un icono de **copiar el prompt** de esas mismas tareas, que pasa a ✓ al copiar).
    Cada tarea es una tarjeta con su
    casilla de estado (pulsarla la pone o quita de la cola), el título, «Today»/«Overdue» o el %, la
    pregunta del agente o el motivo del fallo, y sus botones (encolar, ejecutar solo esta, responder,
    marcar hecha, reintentar). A la derecha, el **estado en palabras**, todas alineadas. Las tarjetas siguen
    un **arco** suave. Se reordenan arrastrando el asa ⋮⋮ o con **Alt+↑/↓** (también a otra sección); *Run*
    sigue ese orden. «+ task in <sección>» y la tecla **/** (el campo de abajo a la izquierda) crean tareas:
    Intro a la cola, Ctrl/⌘+Intro a la cola y a ejecutar, Mayús+Intro otra línea (la primera línea es el
    título; el resto, el encargo).
  - **La ficha** de la tarea elegida (pulsar una tarjeta): título y encargo editables, proyecto y sección
    (cambiarlos la **mueve**, con sus subtareas), qué hace, su pregunta o por qué falló, la línea de
    tiempo, el informe y la acción que toca. Es la columna más ancha, para leer bien el informe. Se cierra
    con su ✕, pulsando otra vez la tarjeta o **haciendo clic en el fondo** (el cerebro o el hueco entre
    columnas; arrastrar para girar el cerebro no la cierra, y con un menú abierto el clic solo cierra el
    menú); Escape no la cierra. Al abrirla el cerebro se desenfoca detrás y deja de girar (vuelve a girar al
    cerrarla). Una tarea solo cambia de **proyecto** si ningún agente ha
    trabajado en ella ni en sus subtareas (su informe se queda con la nota). Si la tarea cambió en la nota
    mientras la mirabas (otra ventana o el CLI metió otra con el mismo título), la acción no se hace y un
    aviso pide comprobarla.
  - **Run en otro equipo** (con equipos emparejados en Ajustes → Agent tasks): la ▾ de *Run* del proyecto
    tiene una fila **Run on <equipo>** por equipo, con el número de tareas en cola del proyecto que aún no
    están pedidas (pide esas, en el orden de *Run*; la nota bajo la cabecera dice *Requested on <equipo>* o
    por qué no; con todas pedidas, la fila dice *Requested on <equipo>* y no se puede pulsar). El
    proyecto **recuerda ese equipo** (en este PC): bajo su nombre, en vez de la carpeta, pone *Runs on
    <equipo>* y el *Run* de la cabecera (con icono de pantalla) se lo vuelve a pedir; pulsar esa línea, o
    ejecutar con *Only <proyecto>* de la ▾, lo devuelve a este equipo. En
    la ficha, un icono de pantalla en el pie lo pide para esa tarea (con un solo equipo, directamente; con
    varios, el pie pregunta en cuál); si no estaba en cola, antes vuelve a la cola. Pedida, la tarjeta dice
    bajo el título *Requested on <equipo> · <hora>*; si ese equipo no pudo, lo dice en rojo con el motivo,
    su casilla se dibuja como la de una fallida y pulsarla abre la ficha, que lo explica (*Didn't run on
    <equipo>* y el motivo). Sigue en cola: se puede volver a pedir o ejecutar aquí.
  - **Las tarjetas de un kanban** salen en su sección como las demás, pero **no se mueven desde aquí**
    (sin asa ni Alt+↑/↓, nada se suelta entre ellas, y en la ficha sección y proyecto están deshabilitados):
    se mueven en su tablero, en la nota.
  - Abajo a la izquierda, **quién trabaja ahora** (un carril por tarea en curso, de cualquier proyecto).
    Una tarea **sin señal** (el agente lleva rato sin decir nada) **no cuenta como en curso**: no sale aquí,
    no enciende su nota en el cerebro ni suma en el botón *brain*; se ve aparte (anillo punteado gris) y su
    ficha explica que puede haberse parado y ofrece volver a la cola.
- **Las hechas están ocultas por defecto**; el interruptor «N done» de la cabecera las muestra u oculta, y
  la elección se recuerda entre reinicios (en este equipo).
- **Las líneas (sinapsis):** unen cada nota del cerebro con su ganglio, el centro del cerebro con los
  proyectos donde trabaja un agente, y cada sección con sus tareas; la línea dice el estado (punteada sin
  encargar, discontinua en cola, cian con impulsos en curso, gris quieta sin señal, ámbar que late si te
  necesita, morada para revisar, roja cortada si falló, verde tenue hecha). En el cerebro 2D no hay líneas desde el cerebro.
- **Movimiento:** nada aparece de golpe — las tarjetas entran escalonadas, se deslizan al reordenarse, la
  casilla da un salto y la tarjeta un destello al cambiar de estado (sin moverse de sitio), las líneas
  nuevas crecen desde su sección, y el cerebro hace una onda en la nota al encolar, ejecutar o terminar
  una tarea. Con «reducir movimiento» del sistema, todo quieto.
- **Ventana estrecha:** el cerebro pasa a una franja arriba y debajo va todo en una columna: la cabecera,
  los proyectos en una tira que se desplaza de lado, la ficha y las tareas como filas. Sin el panel de
  quién trabaja ni las etiquetas de estado.
- **Botón *brain* de la barra de título:** mientras algún agente trabaja (en cualquier nota) y el cerebro está cerrado, su borde
  hace una animación de «cargando» y el tooltip dice cuántas tareas hay en curso (sin las que ya se sabe
  que están sin señal: las de notas abiertas o, con la vista abierta, de sus proyectos). Mientras la vista
  cerebro abre en su modo **Agentes**, el botón dice adónde lleva: un robot y **«agents»** («agentes» en
  español), con el tooltip *Open/Close agents view*; con «View only the brain» vuelve a ser «brain».
  Con la vista abierta el botón va en un **gris discreto** (no en el color de acento). Con el editor en
  pantalla y el botón en «agents», **dejar el ratón encima** muestra la lista de las tareas encargadas de
  todos los proyectos, agrupadas por estado (la misma que la píldora de la cabecera de la vista, con el
  aspecto de la lista de la sección del editor); pulsar una abre la vista de agentes con su ficha. Se va
  al apartar el ratón, con `Esc` o al pulsar fuera; sin nada encargado no aparece.
- **Ir desde la nota:** junto a los recuentos de la **barra de cola** hay un icono de robot que abre la
  nota en esta vista, con su proyecto enfocado (en la píldora estrecha, una fila *Open in agents view* bajo
  los recuentos), y el **informe** de una tarea tiene el mismo icono junto a su ✕, que lo cierra y abre la
  **ficha de esa tarea** aquí (aunque esté hecha y las hechas estén ocultas). Solo en la ventana principal
  (las stickies y las ventanas de sección no tienen vista cerebro) y para notas que la vista puede mostrar.
- **Deshacer:** lo que se hace en esta vista no se deshace con Ctrl+Z (se escribe como un cambio de la
  nota).

---
