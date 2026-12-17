# Tareas con agentes: producto y experiencia de usuario

Qué ve y hace el usuario con las tareas con agentes, y las decisiones de diseño con su motivo. Es la
referencia de producto de la función (la skill `noteflow-features` apunta aquí). Cómo está hecho:
formato en `.agents/context/agent-tasks/format.md`, interfaz del editor en
`.agents/context/agent-tasks/ui.md`, enviar en `.agents/context/agent-tasks/send.md`, *Run* en
`.agents/context/agent-tasks/run.md`, otro equipo en `.agents/context/agent-tasks/remote.md`, vista de
agentes en `.agents/context/agent-tasks/agents-view.md`.

- [Qué es y cómo se activa](#qué-es-y-cómo-se-activa)
- [Ajustes → Agent tasks](#ajustes--agent-tasks)
- [El estado de cada tarea](#el-estado-de-cada-tarea)
- [Informe](#informe)
- [Marcar a mano y deshacer](#marcar-a-mano-y-deshacer)
- [Opciones de la función](#opciones-de-la-función)
- [Dónde no aplica](#dónde-no-aplica)
- [Enviar las tareas a un agente](#enviar-las-tareas-a-un-agente)
- [Run: lanzar el agente desde la app](#run-lanzar-el-agente-desde-la-app)
- [Run en otro equipo](#run-en-otro-equipo)
- [Vista de agentes (modo «Agents» del cerebro)](#vista-de-agentes-modo-agents-del-cerebro)

## Qué es y cómo se activa

Una tarea de una checklist se puede **encargar a un agente de IA externo** (Claude Code, Codex… con el CLI
`noteflow`, en esta máquina o en otra con sync) y seguir desde la nota cómo va. Todo lo que hace el agente
se escribe en la línea de la tarea, así que se ve en cualquier dispositivo.

- **Apagada por defecto**; se activa en **Ajustes → Agent tasks** y no necesita que el asistente de IA de la
  app esté configurado. Apagada y sin tareas encargadas en las notas, la app no cambia.
- **El interruptor se sincroniza** entre dispositivos (GitHub o Cloud, también con el móvil); las opciones
  (*Run with*, modelo, carpeta de cada nota, *Other computers*…) son de cada equipo.
- Si una tarea llega **ya encargada** desde otro dispositivo y aquí la función está apagada, su estado se ve
  y abre el informe; lo que no aparece es el icono para encargar tareas nuevas.
- El agente escribe su informe, su progreso y sus preguntas **en el idioma de la app**, aunque las
  instrucciones del CLI vayan en inglés.

## Ajustes → Agent tasks

Mismo esquema que Ajustes → Sync: una tarjeta de estado arriba y, con la función activa, tres listas.

- **Tarjeta de estado:** el interruptor, el título y una etiqueta (*Ready*; *Run unavailable* en ámbar con
  un agente de terminal en la versión de Microsoft Store o en Windows sin Node.js; *Off*), una línea gris
  que dice qué abre *Run* y que se configura en cada equipo (o el motivo si no está disponible) y, activa,
  **Open agents view**.
- **El esquema** dentro de la tarjeta cuenta el recorrido de una tarea: *Your task* → *Run* → el agente
  (terminal o app, modelo, esfuerzo) → *in parallel* / *one after another* → *When finished*, con una rama
  a *Other computers*. Cada nodo es un botón que lleva a su lista. Si *Run* no está disponible, su conector
  sale discontinuo en ámbar con el motivo corto. Apagada la función, el esquema sale atenuado y sirve de
  explicación, con una línea de lo que trae activarla.
- **Listas** (*Run*, *When finished*, *Other computers*), con borde y sin iconos: cada fila con su título,
  **una línea gris que dice lo que hace el valor elegido** (cambia con la elección) y el control a la
  derecha; notas y avisos dentro de la fila. Sin pie: se apaga con el interruptor.
  - *Run*: *Run with*, *Model*, *Effort*, *Several tasks*.
  - *When finished*: *The task*, *Git commit*, *Reports*.
  - *Other computers*: § "Run en otro equipo".

## El estado de cada tarea

Un único control por tarea, en uno de dos sitios. Motivo: los estados que se entienden sin palabras no
necesitan etiqueta; los demás se leen junto a la fecha.

### En la casilla

- **En curso**: el borde de la caja "corre", en cian.
- **Hecha** con la casilla marcada: tick con una chispa en la esquina, en azul (una casilla marcada a mano
  es verde).
- Sin marcar, los que piden atención se dibujan además en la casilla, en el color de su etiqueta: **para
  revisar** y **fallida** con un punto en la esquina, **te necesita** con la caja que brilla y el punto
  latiendo, **interrumpida** con barras de pausa, **sin señal** con un borde punteado que se desvanece.
- El clic en una casilla dibujada **abre el informe** y no la marca ni desmarca; se cierran desde el
  informe con *Mark as done*.
- **En cola**: borde discontinuo con una chispa en la esquina; un clic la saca de la cola, sin marcarla.
- **Aceptada** (*Accepted*): sigue en cola, pero un agente la tiene junto con otras y aún no la ha empezado.
  El mismo dibujo con el borde **continuo** y quieto, en el cian de *En curso*: el trazo dice el compromiso.
  Su clic abre el informe: no se la quita al agente.

### A la derecha del texto

- En una tarea sin encargar, un **icono de robot** en cian que aparece con la franja de la fila (como el de
  la fecha). Un clic la deja **Queued**, sin menú intermedio. Su tarjeta de ayuda dice *Hand to <agente de
  Run with>* (o *Hand to an agent* con un comando o enlace propio) y explica que se empieza con ▶ Run junto
  al título o copiando el prompt; donde *Run* no está disponible solo habla de copiar el prompt.
- El resto de estados, una **etiqueta pequeña** con su glifo y su nombre, sin borde y con un fondo tenue de
  su color. Clic en *Queued* la quita de la cola; en cualquier otra, abre el informe.
- Con el editor estrecho (sticky, panel dividido, ventana pequeña) la etiqueta se queda en el glifo; el
  nombre sigue en su tooltip.
- Las tarjetas kanban muestran el estado igual.

### Estados

**Queued**, **Running** (el anillo gira), **Needs you** (el agente ha hecho una pregunta; el punto late),
**To review**, **Done**, **Failed**, **Interrupted** y **No signal** (estaba en curso y lleva demasiado sin
dar noticias). Cada uno con su color del tema y su glifo, un anillo que se va llenando. Cambian solos
mientras el agente trabaja. Las animaciones se apagan con "reducir movimiento" del sistema.

## Informe

Una ficha pequeña anclada a la casilla o a la etiqueta, que crece con el contenido.

- **Arriba**, el estado (glifo, nombre y `máquina · duración`) y el texto de la tarea. Mientras el agente
  trabaja, una barra fina con el porcentaje que estima que lleva.
- **Tokens gastados y coste estimado** (`1,2 M tokens · ≈ 3,40 US$`) en todos los estados menos *Queued*,
  si se conocen; el tooltip los desglosa por modelo. Es una estimación a precio oficial de API: con una
  suscripción no se paga aparte. Con qué agente, modelo y esfuerzo se hizo solo sale cuando ya no trabaja,
  detrás del importe.
- **Línea de tiempo** con lo que consta: cuándo empezó (y en qué rama), cada aviso del agente con su hora
  (los antiguos se pliegan en *Show N earlier updates*), su **pregunta** si te necesita (se le responde
  **en su terminal** o en Claude Desktop, no en la app), por qué falló, cuándo terminó (con commits y
  ficheros) o que lleva sin señal.
- **El informe que escribió**, con formato y plegado (*Read the full report*). Puede traer **capturas y
  dibujos** (Excalidraw o Mermaid) que el agente adjuntó; un clic o Enter los abre en grande sobre la
  ventana, con su pie, y cualquier clic o `Esc` lo cierra sin cerrar el informe.
- **Ficheros que cambió** (*Changes*), si cerró en el repo git de la tarea: una fila por fichero con su ruta
  acortada y sus líneas `+24 −7`; más de seis se pliegan. Igual en la ficha de la vista de agentes y en
  `noteflow task show`.
- **Pie:** *Copy id* y *Discard* como iconos a la izquierda; a la derecha la acción que el estado espera,
  resaltada (**Mark as done** en *To review*, **Back to the queue** en fallida / interrumpida / sin señal,
  **Open in Claude** mientras un agente de Claude Desktop la tiene) y las demás al lado o como iconos.
  **Discard** retira la tarea de los agentes y borra su informe (la tarea se queda en la nota); si el agente
  puede seguir trabajando, pregunta antes. En una tarea **hecha y marcada** ofrece **Reopen** (desmarca la
  casilla, ya que esa casilla abre el informe).
- Los tiradores laterales ajustan el ancho (también con flechas o Inicio/Fin con el foco); al volver a
  abrirla recupera el ancho inicial. `Esc` o un clic fuera la cierran.
- Junto a la ✕, un icono de robot cierra el informe y abre la ficha de la tarea en la vista de agentes.
- **Una tarea aceptada** dice en qué equipo, desde cuándo y, si se sabe, qué hace ahora su agente (*Now on
  “…”*; nunca que espera por esa tarea: en paralelo no se sabe). Sin *Run*, *Copy prompt* ni *Mark as done*;
  con *Open in Claude* si la conversación está en este equipo, y *Back to the queue* para quitársela.
- **Una tarea devuelta a la cola** enseña solo que está en cola: nada del intento anterior, que el siguiente
  agente sustituye al empezar.

### Open in Claude

Si el agente trabaja (o trabajó) en **Claude Desktop** en **este** equipo, el informe ofrece abrir su
conversación allí: acción principal mientras la tiene (en curso, *te necesita*, sin señal) y secundaria
después (para releerla). No en *Queued* ni para una tarea que corrió en otro equipo (la cabecera dice en
cuál). Si Claude Desktop no se abre, el informe lo dice. Con un agente en terminal no hay equivalente.

## Marcar a mano y deshacer

Marcar a mano la casilla de una tarea encargada depende de su estado:

- **Queued**: hace lo mismo que su etiqueta: sale de la cola y **no** se marca. Un segundo clic, ya sin
  encargo, la marca. Al marcar el padre, una subtarea en cola sí sale de la cola y queda marcada.
- **No signal**: queda marcada y pasa a **Done**, conservando el informe.
- **Running**: un agente sigue con ella, así que la casilla abre el informe y no marca nada.
- **Needs you**, **To review**, **Failed** o **Interrupted**: la casilla, con el borde del color de su
  etiqueta, abre el mismo informe sin marcar nada (también con `Espacio`). Para cerrarla, **Mark as done**.
- **Al marcar el padre**, sus subtareas *To review*, *Failed* o *Interrupted* pasan a **Done**.
- En un tablero, **soltar una tarjeta en la columna de hechas es marcarla**: una *To review*, *Failed* o
  *Interrupted* pasa a **Done** (gesto deliberado de cerrarla); una *Running* o *Needs you* no se deja soltar
  ahí.
- Una tarea ya marcada no se puede encargar. Si desmarcas a mano una tarea **Done**, su informe ofrece
  **Back to the queue**.

**Deshacer deja la nota y los informes de acuerdo:** estado y casilla cambian juntos y un `Ctrl+Z` (o
`Ctrl+Y`) tras cualquier acción de una tarea con agente devuelve también su informe al estado de la línea.
Tras **Discard** (o quitar de la cola), `Ctrl+Z` devuelve la tarea **con su informe** mientras NoteFlow siga
abierto. Rehacer vuelve a quitar la tarea; su informe, ya sin tarea en la nota, se borra a los 7 días.

## Opciones de la función

En las listas del panel, solo con la función activa.

- **When finished → The task**: que el agente la marque al terminar (*Check it off*) o la deje **para
  revisar** (*Leave for review*, por defecto).
- **Several tasks**: cómo hace un agente varias tareas enviadas juntas: **una detrás de otra** o **en
  paralelo** (por defecto), un subagente por tarea a la vez. Tareas que tocan los mismos ficheros o dependen
  entre sí van al mismo subagente; un agente sin subagentes las hace en serie; las preguntas de los
  subagentes llegan por el agente principal. Solo cambia algo con 2 o más tareas.
- **Reports**: días tras los que se borra el informe de una tarea terminada (`0` = nunca; 30 por defecto).
- **Git commit**: si el agente trabaja en un repositorio git, si hace **commit** al terminar (*Commit*) o
  deja los cambios sin commitear para revisarlos (*Leave uncommitted*, por defecto); fuera de git no se le
  dice nada. Con *Commit* y varias tareas en paralelo, los subagentes no commitean (comparten la carpeta y a
  menudo los ficheros): commitea el agente principal al acabar todos, solo los ficheros de esas tareas, un
  commit por tarea si se pueden separar.

## Dónde no aplica

- **Notas vinculadas** (Markdown plano).
- **Notas cifradas**, aunque estén desbloqueadas: no aparecen el icono para encargar ni *Copy prompt* (el
  agente no podría leerla); los estados de tareas ya encargadas sí se ven. Al poner contraseña a una nota con
  tareas encargadas, el diálogo avisa de que **sus informes se borran para siempre** y exige marcar una
  casilla. Después, esas tareas enseñan el estado que llevan escrito (sin deducir *Sin señal*) y su informe
  explica que las notas cifradas no guardan informes.

## Enviar las tareas a un agente

Enviar = **copiar un prompt** y pegarlo en el agente. El prompt va en el idioma de la app, es corto y dice
qué tareas hacer, en qué nota y sección y cómo informar con el CLI; el detalle de cada tarea se lo da el CLI.
Antes de copiar, la app guarda la nota (el encargo ya está en disco cuando pegas). Su primera línea nombra
cada tarea por su texto abreviado y su id, para que la app de IA titule la sesión con algo reconocible. Tras
copiar, el botón lo confirma un momento. Tres sitios, solo en el editor principal de una nota normal (no en
Modo texto, notas vinculadas, cifradas ni stickies):

### Barra de cola

A la derecha del título de la nota, si la sección abierta tiene alguna tarea encargada en cualquier estado.

- Cuenta las tareas con un **glifo y un número por estado**, en su color (en curso, te necesita, aceptada,
  en cola, sin señal y, detrás, para revisar, fallida, interrumpida y hecha); cuenta lo mismo que su lista.
- **Pulsar los recuentos** abre la lista de las tareas con agente de la sección, agrupadas: *Needs you*
  primero (con la pregunta), *Running* (con el porcentaje o el tiempo que lleva y lo que hace), *No signal*,
  *Accepted* (con el equipo que la tiene), *Queued* (con su puesto en la cola) y luego *To review*, *Failed* (con el motivo), *Interrupted* y, al
  final y atenuadas, las *Done*. Pulsar una fila lleva a la tarea y abre su informe; una en cola solo se
  señala. Ni *Run* ni *Queue all* cuentan con las aceptadas; si solo hay aceptadas, no hay *Run*.
  - Al final de *To review*, **Mark all N as done**; al final de *Done*, **Clear N done tasks** borra esas
    líneas con sus informes tras preguntar en el sitio (una hecha con subtareas abiertas se queda). Las dos
    se deshacen con un `Ctrl+Z` y valen para tarjetas kanban; no salen en solo lectura.
- Tras los recuentos, el botón partido **▶ Run | ▾** (las tareas en cola, en orden; el ▾ abre los ajustes
  de *Run* y, al final, **Copy prompt** de esas mismas tareas). A la vista no hay botón de copiar ni atajo a
  la vista de agentes. Donde *Run* no está disponible no hay ▾: el prompt se copia desde la vista de agentes,
  el informe o la gota de selección (o la píldora, en una ventana estrecha).
- Con alguna ya en cola sale **Queue all N open tasks**: pone en cola de una vez las tareas abiertas de la
  sección (sin agente, sin marcar y con texto; las más externas con sus subtareas), en un paso que deshace
  un `Ctrl+Z`. Las que ya tienen estado se re-encolan una a una.
- En ventanas estrechas se pliega a una píldora (glifo + número + un punto si alguna te necesita) que abre
  lo mismo en un popover; con 2 o más en cola, el popover deja elegir *Several tasks*.
- Al bajar por la nota el título se va, pero la barra no: sube un poco y flota arriba a la derecha como una
  píldora con fondo, en la línea de la barra de formato.

### Al seleccionar texto

Junto a la selección aparece una **gota** con un glifo; al pasar el ratón se abre con **Copy prompt** y
**▶ Send to <tu agente>** (al soltar el ratón; no mientras se arrastra ni al escribir).

- Si la selección toca tareas sin marcar, **se ponen en cola** (todas a la vez, un `Ctrl+Z` lo deshace) y el
  prompt las nombra; el resto del texto va como **contexto adicional**. Una tarea con subtareas cuenta como
  una. No se incluyen las hechas ni las que un agente tiene en curso.
- Si no toca ninguna tarea, copia **solo el texto** con su procedencia y no cambia la nota.

### Copy prompt en el informe

En una tarea fallida, interrumpida, sin señal…: la devuelve a la cola y copia su prompt. Es la vía con
teclado (la gota solo se alcanza con el ratón). Una tarea **para revisar** no ofrece *Copy prompt*, *Run* ni
*Run on <equipo>* en ningún sitio: lo que espera es que la leas y la marques hecha o la devuelvas a la cola.

## Run: lanzar el agente desde la app

Junto a cada *Copy prompt* (gota de selección, informe) y en la barra de cola está **Run**, la acción principal;
envía exactamente lo mismo que copiaría.

- **Con qué** (*Run with*, en Ajustes y como primera fila del ▾ de *Run*): en una **terminal** (Claude Code
  por defecto, Codex CLI, Gemini CLI, OpenCode o un *Custom command* con `{prompt}` / `{promptFile}`) o en una
  **app de escritorio** (Claude Desktop, Codex app, OpenCode app 2.4+ o un *Custom link* con `{prompt}` /
  `{folder}`). Cada opción se entiende sin su grupo («Codex CLI» / «Codex app»). En el ▾ solo salen las
  opciones con las que *Run* sigue disponible en este equipo. El comando o enlace propio solo se escribe en
  Ajustes; si se elige sin haberlo escrito, una línea lo recuerda.
- **Modelo** (con Claude Code, Codex o Gemini CLI en terminal): uno por agente; vacío = el del agente. Campo
  de texto que admite cualquier nombre; para Claude Code sugiere los alias *latest* (`opus`, `sonnet`,
  `haiku`, siempre el más nuevo) y versiones fijas (guardan el id completo). Un nombre con espacios u otros
  caracteres raros no se guarda. No aparece con una app, un *Custom command* (el modelo va en el comando) ni
  OpenCode (su sesión no admite elegir modelo al lanzarla).
- **Esfuerzo** (solo Claude Code en terminal): *Default*, *Low*, *Medium*, *High*, *Extra high* o *Max* (más
  es más lento y gasta más del plan). En el ▾, una escala de barras.
- **Comando o enlace propio: confirmación del sistema.** La primera vez que se ejecuta, y cada vez que
  cambia, un diálogo del sistema enseña el comando o enlace exacto (*Cancelar* por defecto). Con un enlace
  web avisa de que el prompt, contenido de tus notas, viaja en la dirección hasta ese servidor. Los agentes
  de la lista no piden nada.
- **Antes de tocar la nota, comprueba que se puede ejecutar** (carpeta, confirmación, agente instalado): si
  no, lo dice y las tareas se quedan como estaban. Si el fallo llega después de encolarlas, el aviso dice
  que quedan en cola.
- **Carpeta del proyecto:** una por nota, solo en este equipo. La primera vez se abre el selector; se ve y
  cambia en el ▾ de *Run*; si ya no existe, vuelve a pedirla. No puede ser una carpeta de red con un agente
  de terminal en Windows.
- **Terminal:** se abre una ventana en esa carpeta con el agente ya trabajando; el CLI reclama las tareas,
  mantiene la señal y, al salir el agente, pregunta qué pasó con las que no cerró. La ventana se queda
  abierta para leer el resumen. **En Windows hace falta Node.js 18+**: sin él, *Run* no aparece con un
  agente de terminal y Ajustes lo explica (instalar Node, elegir una app o usar *Copy prompt*).
- **App de escritorio:** se abre en esa carpeta con el prompt **ya escrito**; hay que pulsar Enter allí. Si
  el prompt es demasiado largo para un enlace, se copia al portapapeles. El seguimiento depende de que el
  agente ejecute los comandos del prompt.
- El agente usa el `noteflow` de su `PATH` (2.18 o posterior) para informar; la terminal ejecuta el CLI que
  trae la app.
- En la versión de **Microsoft Store**, *Run* solo existe con una app de escritorio elegida (no puede abrir
  una terminal con el CLI).

## Run en otro equipo

Pedir desde un dispositivo que **otro PC con NoteFlow abierto** ejecute tareas, sin nadie delante.

### En el PC que ejecuta

Ajustes → Agent tasks → *Other computers*, solo donde *Run* en terminal es posible.

- *Requests from other devices* (apagado por defecto). Encendido, filas propias: el nombre del equipo,
  **Agent**, *Permissions* (*Everything*, por defecto: los agentes ejecutan comandos sin preguntar; *Edits
  only*: Claude pregunta lo demás en la app de Claude y los otros agentes no pueden ejecutar comandos),
  *Paired devices* con *Remove* y **Pair a device**.
- **Agent**: *Same as Run with* (por defecto; con una app de escritorio elegida, el CLI de su agente, porque
  una app necesita a alguien delante, y una nota lo dice) o uno de los agentes de terminal que pueden
  correr sin nadie delante (nunca un comando o enlace propio ni una app). Sirve para que las peticiones usen
  otro agente que el *Run* de este PC. Un aviso dice si no se ejecutarán y por qué.
- **Pair a device** pide una etiqueta y enseña **una sola vez** un QR y el código `nfrun1.…`; al cerrarlo
  no se puede volver a ver (se empareja otro). Con el código a la vista, ni `Esc` ni un clic fuera cierran
  el modal ni Ajustes: solo *Done*.
- Activar el interruptor, elegir *Everything* y emparejar piden confirmación en una **ventanita propia de la
  app** (modal, con los colores del tema; *Cancel* con el foco; la acción en amarillo de aviso cuando es
  dejar que los agentes ejecuten comandos sin preguntar). Activarlo con *Everything* es una sola pregunta
  que avisa también de eso.
- Solo se ejecutan las notas con **carpeta de proyecto en ese PC**. Con Claude Code la sesión aparece en la
  app de Claude (Remote Control) y desde ahí se le contesta. El PC tiene que estar encendido con NoteFlow
  abierto.
- Sin nadie delante, el agente arranca en su modo no interactivo y lo que quede abierto al acabar queda
  *Interrupted* (no hay preguntas finales).
- Si alguien cambia el texto de la tarea, el título de la nota o el nombre de la sección después de pedirla,
  esa tarea no se ejecuta.

### En el dispositivo que pide

- *Computers you can run on* (también en la versión de Microsoft Store): *Add a computer* pide pegar el
  código (no el de este mismo equipo); *Remove* lo olvida. En el CLI: `noteflow devices pair <código>` y
  `noteflow task request <id> --on "<equipo>"`.
- **Run on <equipo>** en el menú del informe, en el ▾ de la barra de cola y en la vista de agentes: deja las
  tareas en cola y firma la petición. Empieza cuando ese PC sincroniza (GitHub, como mucho ~1 min; Cloud,
  al momento).
- **Pedir la cola** manda solo las tareas en cola **aún no pedidas**: hasta que ese PC la reclama, la tarea
  sigue *Queued*, y pedirla otra vez la ejecutaría dos veces. Con todas pedidas, el botón dice *Requested
  on <equipo>* y no se puede pulsar; para volver a pedir una, desde su informe o su ficha. Una rechazada se
  puede pedir otra vez.
- **En la línea:** pedida, la etiqueta dice *Requested on <equipo>* y abre el informe (no la saca de la
  cola). Rechazada, dice *Didn't run on <equipo>* en rojo y la casilla se dibuja como la de una fallida; el
  informe da el motivo (sin carpeta allí, agente no instalado, petición de más de un día…) y la tarea sigue
  en cola. Se actualiza en vivo.

## Vista de agentes (modo «Agents» del cerebro)

Solo con la función activa. La vista cerebro tiene dos modos: **Agents** (se abre en él la primera vez) y
el cerebro de siempre; se cambia con **«View only the brain»** y con el botón **«Agents»**, y el modo se
recuerda en este equipo. Sirve para gestionar las tareas **sin ir a la nota**: todo se escribe en las mismas
líneas de la nota.

### Proyectos y secciones

- **Proyecto** = una nota con alguna tarea encargada o con carpeta de proyecto en este equipo. **«+
  Project»** ofrece **«New note»** (crea la nota con secciones *Tasks* y *Notes* y abre el alta de su
  primera tarea) o **«Existing note…»** (elegir una nota y luego su carpeta; si cancelas, no se añade). Las
  notas cifradas, vinculadas o archivadas no aparecen.
- **Secciones:** solo las que tienen al menos una tarea encargada (en cualquier estado); dentro, las tareas
  sin encargar salen como «Not handed over» y se pueden encolar. Para trabajar en otra sección, **«+ task in
  another section»** la muestra temporalmente (si te vas sin encargar nada en ella, vuelve a ocultarse). Un
  proyecto que solo tiene carpeta ofrece un «+ task in <sección>» por sección.

### Cómo se ve

El cerebro queda detrás, apagado, desplazado y **girando como siempre** (arrastrarlo lo para); el chat se
pliega. En 2D se encaja en el hueco libre, se ve entero y los proyectos destacan con un aro de su color;
se mueve y hace zoom como en Cerebro, y la tecla `0` (o «ver todo») lo vuelve a encajar.
Encima, de izquierda a derecha:

- **Ganglios** (los proyectos) con la pestaña del color de su grupo y lo más urgente. Pulsar uno lo enfoca y
  se abre en sus secciones; pasar el ratón por una sección atenúa las tareas de las demás.
- **Las tareas del proyecto**, por secciones y en el orden de la nota (no se recolocan al cambiar de
  estado). Arriba, el nombre, su carpeta y **▶ Run N** (la cola de ese proyecto; la ▾ ejecuta la de todos,
  tiene los ajustes de ejecución y copia el prompt). Cada tarea es una tarjeta con su casilla de estado, el
  título, la fecha o el %, la pregunta o el motivo del fallo, sus botones y, a la derecha, el estado en
  palabras. Se reordenan arrastrando ⋮⋮ o con **Alt+↑/↓** (también a otra sección), y *Run* sigue ese
  orden. «+ task in <sección>» y la tecla **/** crean tareas: Intro a la cola, Ctrl/⌘+Intro a la cola y a
  ejecutar, Mayús+Intro otra línea (la primera línea es el título; el resto, el encargo). La tarea nueva va
  al final de la sección, pero **encima de las tachadas** con que acabe su última lista (donde la deja el
  editor con «Move checked items to the bottom»), activado o no ese ajuste.
- **La ficha** de la tarea elegida: título y encargo editables, proyecto y sección (cambiarlos la
  **mueve**, con sus subtareas), su pregunta o fallo, la línea de tiempo, el informe y la acción que toca. Se
  cierra con su ✕, pulsando otra vez la tarjeta o con un clic en el fondo (arrastrar para girar el cerebro no
  la cierra); Escape no la cierra. Abierta, el cerebro se desenfoca detrás y deja de girar. Una tarea
  solo cambia de proyecto si ningún agente ha trabajado en ella ni en sus subtareas. Si la tarea cambió en la
  nota mientras la mirabas, la acción no se hace y un aviso pide comprobarla.
- **Las tarjetas de un kanban** salen en su sección pero **no se mueven desde aquí**: se mueven en su
  tablero.
- Abajo a la izquierda, **quién trabaja ahora** (un carril por tarea en curso). Una tarea **sin señal** no
  cuenta como en curso: se ve aparte y su ficha explica que puede haberse parado y ofrece volver a la cola.
- **Run en otro equipo:** la ▾ de *Run* tiene una fila **Run on <equipo>** por equipo emparejado con las
  tareas aún no pedidas. El proyecto **recuerda ese equipo** en este PC (*Runs on <equipo>* bajo su nombre,
  y el *Run* de la cabecera se lo vuelve a pedir); pulsar esa línea o *Only <proyecto>* lo devuelve a este
  equipo. En la ficha, un icono de pantalla lo pide para esa tarea.

### Otros comportamientos

- **Las hechas están ocultas por defecto**; el interruptor «N done» las muestra (se recuerda en este equipo).
- **Las líneas (sinapsis)** unen cada nota con su ganglio, el centro del cerebro con los proyectos donde
  trabaja un agente y cada sección con sus tareas. El trazo dice el estado: punteada sin encargar,
  discontinua en cola, cian continua y quieta si está aceptada, cian con impulsos en curso, gris quieta sin señal, ámbar que late si te necesita,
  morada para revisar, roja cortada si falló, verde tenue hecha. En 2D no hay líneas desde el cerebro.
- **Movimiento:** nada aparece de golpe; con «reducir movimiento», todo quieto.
- **Ventana estrecha:** el cerebro pasa a una franja arriba y lo demás va en una columna, sin el panel de
  quién trabaja ni las etiquetas de estado.
- **Botón *brain* de la barra de título:** mientras algún agente trabaja y el cerebro está cerrado, su borde
  hace una animación de «cargando» y el tooltip dice cuántas hay en curso. Con la vista en modo Agents, el
  botón dice **«agents»**; dejar el ratón encima muestra la lista de tareas encargadas de todos los
  proyectos, y pulsar una abre su ficha.
- **Ir desde la nota:** el icono de robot del informe abre la ficha de esa tarea (aunque esté hecha). Solo en
  la ventana principal.
- **Deshacer:** lo que se hace en esta vista no se deshace con Ctrl+Z (se escribe como un cambio de la
  nota).
