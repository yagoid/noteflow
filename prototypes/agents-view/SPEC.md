# Vista de Agentes — especificación de traspaso

Este documento describe **qué hay que construir** en la app real a partir del prototipo
(`index.html`, en esta carpeta). El prototipo es la referencia visual y de comportamiento; este
texto dice qué es decisión cerrada, qué es simulación y qué queda por decidir.

Ábrelo al lado mientras implementas: `prototypes/agents-view/index.html` (sin servidor).

> **Estado:** diseño aprobado por el usuario por iteraciones. Primera versión (v6) el 2026-11-27;
> **revisión v7 el 2026-12-01** (más orden y legibilidad: ganglios, tarjetas, cabecera de la columna,
> ficha y consola nuevas, orden fijo de las tareas, estado con palabras, columnas repartidas, ancho
> estrecho). No hay nada implementado en `src/` ni en `electron/`. El código del prototipo **no se
> reutiliza** salvo lo indicado en § 11.
>
> En esa revisión se exploraron cuatro direcciones alternativas; quedó a la vista la **variante A · Eje**
> (`variante-a.html`: una sola columna recta de filas en lugar de tarjetas en arco). **No se eligió**, pero
> se guarda como opción: la
> elegida es la de `index.html`, que tomó de A los ganglios, el contenido de las filas, la ficha, la
> cabecera de la columna, la consola y el ancho estrecho, pero conserva las tarjetas y el arco.

---

## 1. Qué es

Una vista dentro de la **vista cerebro** para gestionar las tareas con agentes sin ir a la nota:
verlas, crearlas, editarlas, encolarlas, ordenarlas, ejecutarlas, leer su informe y configurar cómo se
ejecutan.

- **No guarda nada propio.** Lee y escribe las mismas líneas de checklist con marcador `🤖<id>:<estado>`
  y los mismos informes (`agent.md`) que ya usa el editor. Ver `.agents/context/note-format.md`
  § «Tareas para agentes» y `.agents/context/patterns.md` § «Tareas con agentes».
- **El wireframe del cerebro no se toca.** La vista se dibuja encima.
- **El panel de IA de la izquierda (chat, ajustes) se da por plegado/inexistente.** Su integración
  futura está fuera de alcance.

### Modelo de datos

| En la vista | En disco |
|---|---|
| Proyecto | Una nota normal con `project: true` en el frontmatter (**campo nuevo**) |
| Sección | Una sección de esa nota |
| Tarea | Una línea `- [ ]` de esa sección |
| Orden de las tareas | El orden de las líneas en la sección (reordenar = mover la línea, § 5) |
| Título de la tarea | Primera línea de la tarea |
| Descripción («Encargo») | Líneas de continuación de la tarea (ya soportadas: `agentTaskLines`) |
| Estado | El marcador `🤖<id>:<estado>` de la línea |
| Carpeta de trabajo | La carpeta por nota que ya guarda Run (local, por equipo) |

Estados que muestra la vista: `open` (sin marcador, «sin encargar»), `queued`, `running`, `waiting`,
`review`, `failed`, `done`. El prototipo **no** contempla `interrupted` ni `no-signal`: hay que
añadirlos siguiendo el mismo patrón (ver § 12).

---

## 2. Composición

Tres columnas flotando sobre el cerebro, más dos piezas fijas.

```
┌ cabecera (arriba izq.) ───────────────────────────────────────────────────────────────┐
│ Agentes  [◉1 ◔3 ◌4 ◐2 ⊗1 ▾]  [☑ 2 hechas]  [👁 Ver solo el cerebro]                     │
│                                                                                       │
│                     ┌ col. 1 ─────────┐  ┌ col. 2 ───────────────────┐  ┌ col. 3 ─────┐ │
│      CEREBRO        │ ganglios        │  │ ◥ NoteFlow Desktop [▶Run▾]│  │ ficha de la │ │
│   (fondo entero,    │ (proyectos)     │  │   ~/dev/noteflow          │  │ tarea       │ │
│    algo atenuado    │ · el enfocado   │──│ Sección A                 │──│ elegida     │ │
│    sin ficha)       │   abierto en    │  │  [tarea           Hoy] ·· En curso         │ │
│                     │   secciones     │  │  [tarea            ] ·· En cola│           │ │
│ ┌ consola ───────┐  │ · + Proyecto    │  │  + tarea en A             │  │ (solo si hay│ │
│ │ quién trabaja  │  └─────────────────┘  └───────────────────────────┘  │  una)       │ │
│ │ prompt         │                                                      └─────────────┘ │
│ └────────────────┘                                                                    │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

Medidas del prototipo (escenario de ~1320 × 720):

| Pieza | Valor |
|---|---|
| Cerebro | centro al ~24 % del ancho; ocupa todo el fondo. Sin ficha abierta, al **78 %** de opacidad (§ 3) |
| Columnas 1+2 (`.work`) | empiezan al **35 %** del ancho, o más a la izquierda (hasta el **22 %**) cuando hace falta para que la col. 2 conserve ~560 px: `clamp(22%, 100% − 850px, 35%)` |
| Columna 1 (ganglios) | **218 px**; separación con la col. 2: 44 px |
| Columna 2 | relleno izquierdo de 32 px (hueco para el asa de arrastre y la casilla a caballo del borde) |
| Tarjeta de tarea | `min(332px, 100% − 64px)`; con las etiquetas de estado visibles, `min(332px, 100% − 160px)` |
| Columna 3 (ficha) | ver «Con la ficha abierta» |
| Consola (abajo izq.) | `min(400px, inicio de .work − 34px)`, nunca menos de 200 px |

Las columnas **tapan parte del cerebro a propósito** (decisión del usuario): el cerebro se puede
girar, y «Ver solo el cerebro» lo devuelve a la vista cerebro de siempre.

### Con la ficha abierta: tres columnas repartidas

Ganglios, tarjetas y ficha se reparten el ancho con **cuatro huecos iguales** (borde izquierdo, entre
columnas y borde derecho). Las tres columnas encogen a la vez al estrechar la ventana, cada una hasta
un mínimo, y los huecos nunca bajan de 22 px:

```
--gw: clamp(176px, 17cqw, 218px)    /* ganglios */
--cw: clamp(260px, 28cqw, 375px)    /* tarjetas, arco incluido */
--dw: clamp(300px, 33cqw, 448px)    /* ficha */
--g:  max(22px, (100cqw − gw − cw − dw + 18px) / 4)
```

Los huecos se miden desde las tarjetas que se ven (se descuenta el relleno de la columna y la holgura
del arco). Medido en el prototipo: 77/80/89/77 px a 1318 px de escenario, 62/62/77/62 a 1051 px,
33/41/48/33 a 851 px (no salen idénticos porque el arco hace variar el borde derecho de las tarjetas).
La ficha va de 52 px a 16 px en vertical.

### Ancho estrecho (< 820 px de contenedor)

Se ordena como la variante A, en una sola columna:

1. El cerebro en una franja de **250 px** arriba. Al abrir una ficha **no** se desenfoca.
2. La cabecera de la vista (§ 3), que puede partirse en dos líneas.
3. Los ganglios en una **tira que se desplaza de lado**: mínimo 150 px cada uno, 200 px el enfocado,
   que sigue abierto en sus secciones.
4. La ficha, si hay una abierta, a todo el ancho.
5. La columna de tareas como **un solo panel** (fondo de cristal, borde fino, radio 14 px): arriba su
   cabecera (§ 5) y debajo las secciones separadas por un filete. Cada tarea es una **fila**, no una
   tarjeta: sin caja ni arco, casilla en línea (22 px), título y a la derecha «Hoy» / «Vencida» / %, y
   debajo la pregunta o el motivo. Fondo al pasar el ratón; la elegida, fondo y aro ámbar. El asa de
   arrastre sigue.

En estrecho **no** hay consola, ni etiquetas de estado a la derecha, ni sinapsis de sección a tarea;
solo los nervios del cerebro a los ganglios y las del núcleo.

---

## 3. Cabecera

- **Título** «Agentes».
- **Pastilla de recuentos**: un glifo de anillo + número por estado con tareas (te necesita, en curso,
  en cola, para revisar, fallida; no las hechas) y una flecha. **Al pulsarla abre la lista de tareas**:
  todas las tareas encargadas de todos los proyectos, agrupadas por estado con su cabecera, cada fila
  con el título y el nombre del proyecto. Pulsar una fila enfoca su proyecto, selecciona la tarea y
  abre su ficha. Mismo patrón que `AgentTaskList` del editor.
- **«N hechas»**: interruptor con la casilla verde marcada. Muestra u oculta las tareas hechas de toda
  la vista. No aparece si no hay ninguna. El «N hechas» al pie de cada sección hace lo mismo.
- **«Ver solo el cerebro» / «Volver a las tareas»**: vuelve a la **vista cerebro de siempre**: el
  cerebro centrado (sin el desplazamiento de la cámara) y a plena opacidad, sin columnas, sin consola y
  sin sinapsis. «Volver a las tareas» lo deja todo como estaba. **En la app** esto es salir de la vista
  de agentes a la vista cerebro normal; queda por decidir si es un botón de esta vista o el mismo
  conmutador que la abre (§ 12).

Los controles llevan **texto**: el usuario rechazó la versión solo con iconos por poco usable.

**El cerebro, algo atenuado.** Sin ficha abierta, el cerebro va al **78 %** de opacidad (transición de
0,6 s) para que manden las tareas sin que se note mucho; el usuario rechazó un 42 % por excesivo. Con
la ficha abierta, el velo de siempre (§ 6). Con «Ver solo el cerebro», al 100 %.

---

## 4. Columna 1 — ganglios (proyectos)

Un chip por nota-proyecto, en columna centrada verticalmente, 3 px entre chips (diseño tomado de la
variante A).

- **Plegado**: fila de 34 px con fondo de cristal translúcido (más opaco al pasar el ratón): la
  **pestaña** (cuadrado de 11 px con la esquina doblada del color del grupo), el **nombre** (13 px) y
  **una sola señal**: lo más urgente del proyecto con su número —anillo de estado de 12 px + cifra—,
  hasta dos señales, en este orden de prioridad: te necesita, fallida, en curso, para revisar, en cola.
  Sustituye al antiguo «un punto por tarea».
- **Enfocado** (uno solo): fondo de cristal, aro fino y resplandor del color del grupo, nombre en 600, y
  se abre mostrando sus **secciones** colgadas de una **guía vertical del color del grupo** (el motivo
  del índice con guías de la barra lateral): una fila de 26 px por sección con su nombre y el nº de
  tareas no hechas; al pasar el ratón el número se cambia por un **«+»**, y **pulsar la sección abre el
  alta de tarea en esa sección**.
- La **carpeta de trabajo ya no está en el ganglio**: va en la cabecera de la columna 2 (§ 5).
- **Pasar el ratón por una sección** atenúa las tareas (y sinapsis) que no son suyas.
- Pulsar un chip plegado lo enfoca. Cambiar de foco **no** cierra la ficha.
- **«+ Proyecto»** al final (32 px, aro fino, icono + texto): se convierte en un campo; `Intro` crea la
  nota con `project: true` y las secciones «Tareas» y «Notas», la enfoca y abre el alta de tarea. `Esc`
  o salir vacío cancela.

El color es el del **grupo** de la nota, igual que en el cerebro.

---

## 5. Columna 2 — tareas del proyecto enfocado

### Cabecera de la columna

Tomada de la variante A y puesta donde antes estaba el Run, con el mismo ancho que las tarjetas:

- A la izquierda, el **nombre del proyecto** en grande (15 px, 600, con su pestaña) y debajo su
  **carpeta de trabajo** (icono + ruta, monoespaciada, 11 px). En ámbar y con «Elegir carpeta de
  trabajo…» si falta; pulsarla la cambia (en la app: el selector de carpetas que ya usa Run).
- A la derecha, el botón partido **«▶ Run N ▾»** (ámbar, el estilo primario de la app). Ejecuta **solo
  la cola del proyecto enfocado**; desactivado si no hay nada en cola.
- La **▾** abre, justo debajo, dos filas —**«Solo <proyecto> · N»** y **«Todos los proyectos · N»**— y
  después los ajustes de ejecución (§ 8). Es **el único Run** de la vista: el «Run all» naranja de la
  consola se quitó.

La cabecera va siempre bajo la fila de la cabecera de la vista (38 px más abajo que en v6), para no
pisarla cuando la columna se desplaza a la izquierda.

### Organización

- **Por secciones**: un grupo por sección, con su nombre encima en un **blanco casi pleno** (88 % del
  color del texto; antes gris), el nº de tareas no hechas en gris y un filete que se desvanece.
- **Orden fijo**: dentro de cada sección las tareas van **en el orden de la nota** (el de alta; las
  nuevas, al final). **No se recolocan al cambiar de estado.** (En v6 iban juntas por estado; el
  usuario lo rechazó.)
- Al pie de cada sección: «N hechas» (si las hay y están ocultas) y **«+ tarea en <sección>»**.
- Las hechas, al mostrarlas, aparecen **en su sitio**, no al final.
- La columna hace scroll propio con los extremos desvanecidos. La tarea elegida se desplaza a la vista.

> Se probó agrupar por estado con títulos y el usuario lo descartó. No reintroducirlo.

### Reordenar

Como una tarea en una nota:

- Al pasar el ratón por una tarjeta aparece a su izquierda el **asa ⋮⋮** (13 × 20 px, a la izquierda
  de la casilla, en el relleno de la columna). Se arrastra desde el asa, no desde el texto.
- Mientras se arrastra: una **copia** de la tarjeta sigue al puntero, la original queda al 32 %, y una
  **línea ámbar** (2 px, con un punto en su origen) marca dónde caerá. Se puede soltar en **otra sección
  del mismo proyecto**. Cerca de los bordes, la columna hace scroll sola. `Esc` cancela.
- Con el teclado: **`Alt+↑` / `Alt+↓`** sobre una tarea la sube o la baja; al pasar del borde salta a
  la sección vecina (al final de la de arriba / al principio de la de abajo).
- **Run sigue ese orden**, así que «una tras otra» ejecuta en el orden que eligió el usuario.
- En disco: mover la línea (con sus subtareas y continuaciones) dentro de la sección o a otra, como el
  arrastre de tareas del editor. Un `Ctrl+Z` debería deshacerlo (§ 12).

### Arco

En ancho normal las tarjetas se desplazan en horizontal siguiendo un arco: las del centro vertical de
la columna, hasta ~35–43 px más a la derecha que las de los extremos (radio 1500 px). Es un `translate`
por tarjeta recalculado al hacer scroll. No hay arco en estrecho.

### Tarjeta de tarea

La caja de v6 se mantiene; su **contenido** sigue las filas de la variante A.

- **Casilla de estado** a caballo del borde izquierdo: es el dibujo **`AgentTaskBoxGlyph`** del editor
  (`src/components/Editor/AgentGlyphs.tsx`), no un icono nuevo, a **12 px** sobre un hueco de 16 px
  (en v6, 14 sobre 20: pesaba demasiado). El punto y la chispa de la esquina encogen con ella.

  | Estado | Casilla | Color |
  |---|---|---|
  | sin encargar | casilla lisa | `--text-muted` |
  | en cola | borde discontinuo + chispa en la esquina | gris; chispa `--accent` |
  | en curso | el borde «corre» | `--cyan` |
  | te necesita | brilla, punto de la esquina latiendo | `--accent-3` |
  | para revisar | punto en la esquina | `--purple` |
  | fallida | punto en la esquina | `--red` |
  | hecha | rellena + tick + chispa | `--accent-2` (verde) |

  **Ojo:** en el editor lo hecho por un agente va en cian. Aquí el usuario lo quiere **en verde**.
- **Primera línea**: el **título** (hasta 2 líneas; delante, un punto rojo de 6 px si la importancia es
  alta) y, **en la misma línea a la derecha**, el porcentaje si está en curso (cian) o, si no, la fecha
  **solo si es hoy («Hoy», ámbar) o vencida («Vencida», rojo)**.
- **Segunda línea**, solo si hay algo que **leer**, 11,5 px, una línea con «…»:
  - te necesita: **la pregunta del agente**, en ámbar (ya no pone «Te necesita»);
  - fallida: **el motivo**, en rojo (ya no pone «Falló»);
  - en curso: qué está haciendo, en gris.
- Sin icono de «tiene descripción» (se quitó).
- **Barra de progreso** fina en el borde inferior, solo en curso.
- **Botones de acción** a la derecha, solo icono con tooltip:

  | Estado | Botones | Visibles |
  |---|---|---|
  | sin encargar | `+` poner en cola | al pasar el ratón |
  | en cola | `–` quitar de la cola, `▶` ejecutar solo esta | **siempre** |
  | te necesita | terminal: responder | siempre |
  | para revisar | `✓` marcar como hecha | siempre |
  | fallida | reintentar (vuelve a la cola) | al pasar el ratón |
  | en curso, hecha | ninguno | — |

- **Pulsar la casilla**: sin encargar → en cola; en cola → sin encargar; cualquier otro estado →
  selecciona la tarea.
- **Pulsar el cuerpo**: selecciona la tarea y abre la ficha (pulsar otra vez la cierra). **Doble clic**:
  abre la ficha con el título listo para editar.
- **Superficie**: fondo `--card` (más claro que los paneles en oscuro) y filete fino. Borde cian en
  curso, ámbar si te necesita. **Sin encargar**: sin fondo y con borde discontinuo. **Hecha**: como en
  A, **sin fondo de tarjeta** (filete casi invisible), título en gris y **tachado**. Elegida: borde
  ámbar con resplandor y fondo opaco.

**No van en la tarjeta** (el usuario los quitó): equipo y tiempo, número de orden en la cola, nombre de
la sección, icono de descripción.

### El estado con palabras

Con la **ficha cerrada**, a la derecha de cada tarjeta (fuera de ella) va el **nombre de su estado**:
Sin encargar, En cola, En curso, Te necesita, Para revisar, Falló, Hecha. Motivo: la casilla sola obliga
a saberse los estados de memoria.

- 11,5 px, 500, en el color del estado (gris para sin encargar y en cola; verde suave para hecha, en 400).
- **Todas alineadas en la misma vertical** aunque las tarjetas sigan el arco: un **trazo punteado**
  sale de la tarjeta y se alarga lo que haga falta (12 px + la diferencia de arco de esa tarjeta).
- Siguen a la tarjeta al hacer scroll, al arrastrarla y cuando cambia de estado.
- Se ocultan con la ficha abierta (no hay sitio y la ficha ya dice el estado), en estrecho, y si la
  columna mide menos de 400 px. Cuando se muestran, las tarjetas ceden hasta 96 px de ancho para que
  la etiqueta quepa siempre.

---

## 6. Columna 3 — ficha de la tarea

Se abre al elegir **cualquier** tarea, sea cual sea su estado. Entra deslizándose desde la derecha;
las columnas 1 y 2 se recolocan para repartirse el ancho (§ 2) y vuelven al cerrarla.

**Solo se cierra con su `✕` o pulsando de nuevo la tarjeta elegida.** No la cierran `Esc`, cambiar de
proyecto, descartar la tarea, crear un proyecto ni pulsar en el cerebro: la ficha sigue mostrando la
misma tarea aunque su proyecto ya no sea el enfocado.

El contenido es el de la **ficha de la variante A**, todo a la vista y sin plegar; la ficha hace scroll
por dentro y el pie se queda fijo:

1. **Cabecera**: la casilla del estado (15 px), su nombre en su color, desde cuándo (`· 12 min`,
   `· hace 1 h`…) y `✕` a la derecha.
2. **Título editable** en su sitio (17 px, 600): parece texto; al pasar el ratón se marca y al enfocarlo
   se ve el aro ámbar. Lo que se escribe **cambia la tarjeta al momento**. `Intro` termina.
3. **Proyecto / Sección**, cada uno un **desplegable discreto** (parece texto): cambiarlo **mueve la
   tarea** (a la primera sección del otro proyecto, o a la sección elegida).
4. **Datos en una línea**: importancia (punto + texto), fecha (con icono; color solo si es hoy o
   vencida), nº de subtareas, `agente · equipo`.
5. Según el estado:
   - en curso: qué hace + porcentaje + barra;
   - te necesita: **«Su pregunta»** con un filete ámbar a la izquierda + «Se le contesta en su terminal.»;
   - fallida: **«Por qué falló»** con un filete rojo;
   - en cola / sin encargar: una línea gris que lo explica.
6. **Encargo**: la descripción renderizada (párrafos, listas, código en línea). **Pulsarla (o el lápiz)
   la convierte en un campo de texto**; al salir se guarda. Sin descripción: «Añade el contexto que
   necesita el agente…» en cursiva gris.
7. **Línea de tiempo**: hora + hecho: cuándo empezó y en qué rama; después, según el estado, qué hace
   ahora, que preguntó, que falló o cuándo terminó con nº de ficheros.
8. Para revisar / hecha: **Informe** completo y **Cambios** (ficheros con `+N −M`).
9. **Pie fijo**: «ver en la nota», «copiar prompt» y «descartar» como **iconos** con tooltip, y **una**
   acción principal (en curso no hay: «Trabajando · <agente>» en gris):

   | Estado | Acción principal |
   |---|---|
   | sin encargar | Poner en cola |
   | en cola | ▶ Ejecutar ahora |
   | te necesita | Abrir su terminal |
   | para revisar | Marcar como hecha |
   | fallida | Volver a la cola |
   | hecha | Reabrir |

Borde **gris**. Una sinapsis gris une la tarjeta elegida con la ficha.

### Con la ficha abierta

- **El cerebro pasa a segundo plano**: un velo lo desenfoca (9 px), lo desatura (0,45) y lo oscurece
  (fondo `--bg-editor` al 58 %), con transición de 0,6 s. Las rutas que salen del cerebro bajan de
  intensidad a la vez. (En estrecho no hay velo.)
- **Tarjetas y ganglios pasan a fondo opaco.**
- **Las tareas no elegidas bajan al 50 % de opacidad** (y sus sinapsis al 45 %); la elegida se queda a
  opacidad completa, con su borde ámbar.
- **La consola y el prompt se ocultan.**

---

## 7. Consola (abajo a la izquierda) y prompt

### Consola

Como en la variante A, solo **quién trabaja ahora**:

- Cabecera: anillo «en curso» + «**<Agente>** trabaja en N tareas», o «Ningún agente trabajando».
- Un **carril por tarea en curso** (de cualquier proyecto): título, porcentaje en cian y una barra fina.
  Pulsarlo lleva a esa tarea.
- **Ya no lleva** el «Run all» naranja ni la línea de resumen de los ajustes: los dos están en la ▾ del
  Run de la columna (§ 5).

### Prompt

Debajo de la consola. Campo «Encarga una tarea a un agente» que crece con el texto (hasta ~8 líneas,
luego scroll). Debajo, el destino explícito y editable: `en [Proyecto ▾] / [Sección ▾]`. Cambiar el
proyecto cambia el foco. La tecla `/` lo enfoca desde cualquier sitio.

### Alta de tarea (igual en el prompt, en «+ tarea en <sección>» y en el + de una sección del ganglio)

- `Intro` → la crea **en cola**, al final de la sección.
- `Ctrl/⌘ + Intro` → la crea y **la ejecuta**.
- `Mayús + Intro` → salto de línea. **La primera línea es el título; el resto, la descripción.**
- El alta en sitio se queda abierta para encadenar varias; se cierra con `Esc` o al salir vacía.
- Una tarea creada aquí nace siempre en cola (esta vista es para tareas de agentes).

---

## 8. Ajustes de ejecución

Un popover pequeño que abre la ▾ del Run de la columna, bajo las dos filas «Solo <proyecto>» / «Todos
los proyectos». **Son los ajustes que ya existen** en Ajustes → AI → Agent tasks y en el menú ▾ de Run
del editor; aquí solo cambia dónde se ven.

| Fila | Control | Ajuste existente |
|---|---|---|
| Agente | desplegable con dos grupos: Terminal / App de escritorio | Run with |
| Modelo | segmentado (solo con agentes de terminal que lo admiten) | Model |
| Esfuerzo | escala de 5 barras + «Por defecto» (solo Claude Code) | Effort |
| Varias tareas | En paralelo / Una tras otra | Several tasks |
| Al terminar | Dejar para revisar / Marcarla hecha | When finished |
| Git | Sin commit / Hacer commit | Git commit |
| Informes | días hasta borrarlos (0 = nunca) | Discard reports |
| Carpeta | la del proyecto enfocado | carpeta por nota |

Reutilizar la lógica y las restricciones reales (sin Node en Windows, Microsoft Store, comando o
enlace personalizado con confirmación del sistema…): ver `patterns.md` § «Tareas con agentes:
ejecutar».

---

## 9. Sinapsis (las líneas)

Se dibujan en un canvas 2D por encima del cerebro y por debajo de las tarjetas, **en el lenguaje del
wireframe**: polilíneas angulares con un punto en cada vértice, no curvas suaves. El usuario eligió el
trazo angular frente al curvo.

**Intensidad**: todas van al **72 %** de la opacidad que tenían en v6 (un factor común sobre cada
línea): se siguen leyendo, pero pesan menos que las tarjetas.

**Geometría**: una Bézier cúbica de tangentes horizontales, muestreada cada ~36 px (entre 3 y 13
tramos), con cada vértice desplazado en perpendicular una cantidad aleatoria fija por línea (hasta
`min(7 px, 3,5 % de la longitud)`, cero en los extremos). Puntos de 1 px de radio en los vértices. En
oscuro, una pasada ancha (4 px, 10 % de opacidad, modo aditivo) bajo la línea de 1 px da el resplandor.

**Qué líneas hay**:

| De → a | Aspecto |
|---|---|
| Nodo de la nota en el cerebro → su ganglio | color del grupo; más intensa en el enfocado; atenuada si el nodo está en la cara de atrás |
| Núcleo del cerebro → nota con agentes trabajando | cian con impulsos (es «el líder») |
| Sección del ganglio → cada tarea suya | según el estado de la tarea (abajo). **No en estrecho.** |
| Sección → «+ tarea» | punteada gris; ámbar discontinua mientras se escribe |
| Tarjeta elegida → ficha | gris |

**El estado va en la sinapsis**:

| Estado | Línea |
|---|---|
| sin encargar | punteada, gris |
| en cola | discontinua, color del grupo |
| en curso | cian, continua, con impulsos hacia la tarea |
| te necesita | ámbar, la opacidad late, impulsos hacia el ganglio |
| para revisar | morada, continua |
| fallida | roja, **cortada** al 70 % con un anillo en el corte |
| hecha | verde, tenue |

**El cerebro reacciona** con sus efectos reales: una onda (`fireWave`) en la nota al crear una tarea,
al ejecutar y al terminar; y las notas con agentes en curso quedan encendidas (`highlightedNoteIds`,
el mismo efecto que las citas del chat).

---

## 10. Animaciones

Requisito del usuario: **nada se redibuja de golpe**; cada elemento se anima por separado.

| Qué | Cómo |
|---|---|
| Curva común | `cubic-bezier(.2,.8,.2,1)` |
| Abrir/cerrar la ficha | 0,46 s: la ficha entra (28 px + opacidad) y las columnas 1–2 se recolocan |
| Velo y atenuación del cerebro | 0,6 s |
| Tarjeta que cambia de sitio (al reordenar) | se desliza a su nueva posición (FLIP), 0,38 s |
| Tarjeta nueva | aparece subiendo 6 px, 0,32 s, escalonadas 38 ms al cambiar de proyecto |
| Cambio de estado | la casilla «salta» (escala 1,7 → 1, 0,46 s) y la tarjeta da un destello del color nuevo (0,7 s); **no cambia de sitio** |
| Etiqueta de estado | aparece y desaparece con un fundido de 0,25 s |
| Sinapsis nueva | crece desde la sección, 0,5 s, escalonadas 45 ms |
| Progreso | la barra avanza con transición de 0,6 s; el número se actualiza en el sitio |
| Cerebro | balanceo lento de ±0,2 rad; se detiene cuando el usuario lo arrastra |

Todo se apaga con `prefers-reduced-motion`.

En React esto sale de forma natural con claves estables por tarea; el parcheador de DOM del prototipo
(`morph` / `kids`) existe solo porque el prototipo no usa React.

---

## 11. Qué es real y qué es simulación en el prototipo

**Real**: el cerebro. `brain.js` es `BrainScene` empaquetado tal cual (ver `build.mjs`).

**Simulado** (no copiar):

- Los proyectos, tareas, informes, ramas, tiempos («12 min», «hace 8 min»), la lista de cambios y los
  nombres de equipo son datos de ejemplo escritos a mano.
- El progreso es un temporizador que suma porcentaje y acaba en «para revisar».
- «Run» solo cambia el estado; no lanza nada. «Abrir su terminal» y «Copiar prompt» no hacen nada real.
- «Elegir carpeta» inventa una ruta.
- La lista de modelos es de ejemplo.
- Editar, mover y reordenar cambian los datos del prototipo en memoria; no hay deshacer.

**Aprovechable casi tal cual** (portar a TypeScript):

- `path()`, `syn()`, `cut()`, `at()`, `node()`: el dibujo de sinapsis de § 9.
- El cálculo del arco de las tarjetas y el de la alineación de las etiquetas de estado (`--dx` por
  tarjeta, `--dxm` en la columna).
- Los valores de este documento.

---

## 12. Trabajo necesario en la app, y lo que queda abierto

### Hay que construir

1. **`project: true` en el frontmatter.** Toca el formato de nota y sus **tres espejos**, el CLI
   (subir `CLI_VERSION` y la skill a la vez) y el móvil. Zona delicada: requiere `reviewer`.
2. **Proyección de nodos a pantalla.** El prototipo usa el handle de depuración de `BrainScene`
   (`window.__nfBrain`, forzado en `build.mjs`). Hace falta una API propia en `SceneApi` que dé la
   posición en pantalla de un nodo y si mira a la cámara, además de `fireWave` y el control de la
   cámara (desplazar el centro con `setViewOffset`, parar la autorrotación).
3. **La vista** como componentes React, con el estado en Zustand y todos los textos en i18n
   (`src/i18n/en/` como fuente y `es/` como espejo). Los textos del prototipo están en español solo
   por comodidad.
4. **Conectarla a lo que ya existe**: lectura y escritura de tareas, cola, Run, informes y ajustes.
   Nada de esto se reimplementa.
5. **Editar y mover desde la ficha**: escribir el título y el encargo en la línea de la tarea y sus
   continuaciones, y mover la línea entera (con subtareas) a otra sección o a otra nota-proyecto.
6. **Reordenar**: mover la línea dentro de la nota (mismo mecanismo que el arrastre de tareas del
   editor, con sus subtareas) y que Run respete ese orden.
7. **Entrada a la vista.** No está diseñado cómo se llega a ella desde la vista cerebro actual.
8. **Documentar** al cerrar: `patterns.md`, la skill `noteflow-features` y, si procede, la web.

### Decidido en la revisión v7 (antes estaba abierto)

- **Orden de la cola** con «una tras otra»: es el orden de las tareas, que ahora el usuario controla
  arrastrando o con `Alt+↑/↓`.
- **Editar una tarea** desde la vista: sí, en la ficha (título, encargo, proyecto y sección).

### Sin decidir

- **«Ver solo el cerebro» en la app**: si es un botón de esta vista o el mismo conmutador que la abre.
- **Pose del cerebro.** Con la pose por defecto varias notas-proyecto caen en la cara de atrás y su
  línea sale atenuada. Opciones: otra pose fija, o girar hacia el proyecto al enfocarlo.
- **`interrupted` y `no-signal`**: sin diseño en esta vista (casilla, etiqueta y sinapsis).
- **Deshacer.** El editor deshace cada acción de agente con `Ctrl+Z` y mantiene los informes
  coherentes. Esta vista no define su deshacer (tampoco para editar, mover ni reordenar).
- **Reordenar entre proyectos** arrastrando: no está; mover a otro proyecto se hace desde la ficha.
- **Muchos proyectos o muchas tareas** (10+ proyectos, 20+ tareas): no probado.
- **Notas cifradas, vinculadas y la opción de Agent tasks apagada**: aplican las reglas del editor,
  pero la vista no tiene diseñados esos estados ni el estado vacío (sin proyectos).

### No verificado

- **Rendimiento y fluidez con GPU.** Todo se revisó en un navegador con WebGL por software. El
  prototipo mide posiciones del DOM en cada fotograma (sinapsis, arco y etiquetas); con un vault real
  hay que medirlo.
- **Tema claro**: no se revisó en la revisión v7.
- **Ventanas de menos de ~900 px en ancho normal**: las etiquetas de estado se ocultan por falta de
  sitio; no se ha decidido nada mejor.
- **Teclado y lectores de pantalla**: hay foco visible, `aria-*` básicos y `Alt+↑/↓`, sin revisión de
  accesibilidad.
