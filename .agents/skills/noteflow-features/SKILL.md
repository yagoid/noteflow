---
name: noteflow-features
description: Funcionalidades, diseño de UI y experiencia de usuario de NoteFlow. Úsala cuando el usuario quiera discutir, mejorar o diseñar features de la app, entender cómo funciona desde la perspectiva del usuario, o planear nuevas capacidades de producto.
---

# NoteFlow — Funcionalidades y Diseño

> **Mantenimiento:** esta skill sigue `.agents/rules/docs-authoring.md`. Aquí va el producto y la UX
> (comportamiento visible, reglas de UX y decisiones de diseño con su motivo); el detalle técnico va a
> `.agents/context/` y el uso del CLI a `cli/noteflow-cli/SKILL.md`. Al cambiar una feature, corrige o
> borra en el mismo commit lo que el cambio deja falso aquí. La fuente de verdad de los atajos es
> `src/components/Settings/ShortcutsPanel.tsx`.
>
> **Teclas en macOS:** los atajos se documentan con `Ctrl` (Windows/Linux); en macOS `Ctrl` = **⌘
> (Cmd)** — los handlers aceptan `ctrlKey||metaKey`. Excepción: navegar secciones usa el **Control
> literal (⌃)** porque `Cmd+Tab` es el conmutador del sistema. El renderer resuelve las etiquetas con
> `src/lib/platform.ts` (`modKey`/`controlKey`/`keyLabel`, leyendo `window.noteflow.platform`).
>
> **Idioma de la UI:** la app soporta **idioma de interfaz configurable** (inglés, español y chino simplificado) desde
> **Ajustes → General**, con opción **System** (sigue el idioma del sistema operativo) y **cambio en
> caliente** (sin reiniciar; incluye el menú del tray y diálogos nativos). Persiste en `settings.json`.
> El inglés es la fuente de verdad de las traducciones (`src/i18n/`). El contenido del usuario y las
> respuestas del LLM van en el idioma del usuario, con independencia del idioma de la interfaz.

- [¿Qué es NoteFlow?](#qué-es-noteflow)
- [Diseñar UI nueva: proceso y principios](#diseñar-ui-nueva-proceso-y-principios)
- [Referencias](#referencias)

## ¿Qué es NoteFlow?

App de escritorio de notas rápidas para Windows/Linux/macOS, orientada a developers. Dark-first, sin
fricciones, accesible desde el system tray en cualquier momento con `Ctrl+Shift+Space`. Notas en
archivos `.md` locales, con sync privado opcional a GitHub y un CLI companion para headless/IA.

---

## Diseñar UI nueva: proceso y principios

Léelo **antes** de diseñar o implementar cualquier pieza visible (un chip, un menú, una barra, un
panel). El resto de esta skill y de `.agents/context/` **describe lo que ya existe**: sirve
para saber cómo funciona una pieza, **no es una plantilla visual** para la siguiente. Copiar el aspecto
del componente de al lado es justo lo que ha llevado a que todo lo nuevo saliera igual.

### Proceso

**Por defecto, diseña tú y bien.** Sin que el usuario pida prototipos, una pieza visible nueva se
diseña directamente aplicando § "Principios": no se le pregunta ni se le hacen variantes.
Diseñar directamente no es copiar el componente de al lado: piensa la pieza para lo que tiene que
comunicar.

**Prototipos solo cuando el usuario los pida.** Entonces:

1. **Un HTML autocontenido con varias variantes** (3–4 por pieza, de verdad distintas entre sí, no
   matices de la misma idea), cada una con letra o nombre corto (`A · Trazo`, `R1 · Ficha`…). Incluye
   la pieza **actual** al lado para comparar, si existe.
2. **En contexto:** sobre una maqueta de la nota/panel real, con los colores de los temas de la app
   (al menos NoteFlow Dark y NoteFlow Light, con conmutador), con datos realistas, en ancho estrecho
   además del normal, y con los estados que importan (vacío, largo, error, el que pide atención).
3. **Publícalo** (artifact) y deja que el usuario elija por pieza («B + Taco + R1», mezclas o
   «ninguna»). No implementes hasta que elija.
4. **Implementa la variante elegida** tal como se eligió y apunta la elección en la doc del área
   (su fichero de `.agents/context/`). Si al implementarla algo no encaja, pregunta; no vuelvas al
   estilo de antes.

### Principios

- **Jerarquía primero.** Decide qué es lo único que hay que ver de un vistazo —lo vivo, lo que pide
  algo— y dale el tamaño, el color o la posición destacada. Todo lo demás baja de peso: más pequeño,
  `--text-muted`, en una línea. Si todo pesa igual, nada destaca.
- **Quita texto cuando el icono basta.** Un estado, una acción conocida o un recuento se entienden con
  glifo (+ número); el nombre va al `title` y al `aria-label`. Se escribe solo lo que hay que **leer**:
  una pregunta, un motivo de fallo, un resultado.
- **El color es una señal, no decoración.** Neutro por defecto; color solo cuando algo pide atención o
  acción (hoy, vencida, te necesita, falló). Ni «un color por estado» porque sí ni todo en color de
  marca: si todo tiene color, el aviso ya no se ve.
- **Una sola acción principal** por superficie, resaltada. Las de poco peso (copiar id, descartar,
  copiar) van como iconos con tooltip; si la principal tiene variantes, un **botón partido**, no una
  fila de botones iguales.
- **No lo metas todo en cajas.** Separa con espacio, alineación y tipografía antes que con bordes,
  fondos tintados o tarjetas dentro de tarjetas. Para marcar algo (una cita, una pregunta) basta un
  filete lateral o el color del texto.
- **Datos en línea, no en rejilla.** Los metadatos van en una línea con separadores
  (`Claude Code · Portátil · 12 min`); una rejilla etiqueta/valor solo cuando de verdad se comparan
  muchos valores.
- **Lo largo, plegado.** Vista previa corta con fundido y «ver más» en vez de una ventana grande con
  scroll. Ventanas y popovers **pequeños**, que crezcan con el contenido.
- **No copies la superficie de otro componente por defecto.** Reutiliza la **mecánica** (posición,
  foco, `Esc`, clic fuera, `OWN_KEYS_PROPS`…), que es lo que tiene que ser igual; el **aspecto** se
  decide para la pieza. Que dos piezas se parezcan tiene que ser una decisión, no la inercia de
  heredar la clase de al lado.
- **Movimiento con propósito** (algo que está vivo, algo que acaba de cambiar), siempre apagado con
  `prefers-reduced-motion`.

### Tics que no hay que repetir

Salvo que la variante elegida los pida: pastillas tintadas con borde a juego (`bg-x/10` +
`border-x/30`) para todo; kickers o rótulos de sección en VERSALITAS con tracking; cajas de aviso
tintadas dentro de un popover; rejillas etiqueta/valor; pie con una fila de botones de texto del mismo
peso; icono + palabra donde el icono basta; emoji como icono (📅 ⏰); popovers anchos con scroll
interno. El primer diseño de las tareas con agentes los juntaba casi todos; lo sustituyó el de
§ "El listón: el rediseño de las tareas con agentes".

### El listón: el rediseño de las tareas con agentes

Prototipo: <https://claude.ai/artifact/5WufZUyN7gnxEuJaTsKDwz>. Lo que eligió el usuario ilustra los
principios (es un ejemplo del nivel, no una receta que copiar en otras features):

- **Glifos de estado solo icono y color**, sin texto ni pastilla; el nombre en el tooltip.
- **Fecha límite en texto, sin pastilla**: gris si queda lejos, color solo si urge (hoy, vencida).
- **Q1 · Recuento** (barra de cola): glifo + número por estado, acciones secundarias como icono y un
  solo botón principal partido.
- **R1 · Ficha** (informe): ventana de 360 px al abrir; lo vivo arriba con el glifo grande; los datos en
  una línea; el informe plegado con «ver más»; acciones de poco peso como iconos y una sola principal.

---

## Referencias

Cada fichero describe un área de la app desde el usuario; ábrelo cuando la tarea toque esa área.

- [references/interface.md](references/interface.md): estructura de la ventana, sidebar (fijado/flotante,
  item de nota, footer), barra de título y botón de sync, ventana de Ajustes, grupos y carpetas, búsqueda
  y paleta, menús contextuales, temas y tags.
- [references/notes.md](references/notes.md): crear y organizar notas, notas temporales, notas
  vinculadas, atrás/adelante, split, ventana de sección, secciones de una nota y su previsualización al
  hover.
- [references/views.md](references/views.md): vista de contenido (todo el contenido y cada grupo) y
  vista de nota.
- [references/editor.md](references/editor.md): modos y formatos del editor, listas, autocompletado,
  tareas con fecha/alarma/importancia, relaciones entre secciones, kanban, fragmentos, ancho, índice y
  progreso de checklists.
- [references/tables-drawing.md](references/tables-drawing.md): tablas y dibujo (Excalidraw/Mermaid)
  dentro de la nota.
- [references/brain-ai.md](references/brain-ai.md): IA local (Related notes), vista cerebro, panel de IA,
  chat y segundo cerebro.
- [references/sync-account.md](references/sync-account.md): Ajustes → Sync, NoteFlow Cloud, historial de
  versiones, GitHub Sync, cuenta NoteFlow y exportar/importar.
- [references/desktop.md](references/desktop.md): cifrado, ventana sticky, tray, plantillas, arranque,
  tour "What's new", nota de bienvenida, auto-actualización, CLI, atajos completos y almacenamiento.
- Tareas con agentes (producto y UX: encargar tareas a un agente, estados, vista de agentes):
  `.agents/context/agent-tasks/product.md`.
