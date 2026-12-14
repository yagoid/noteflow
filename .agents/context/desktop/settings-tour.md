# Ventana de Ajustes y tour «What's new»

- [Ventana de Ajustes unificada](#ventana-de-ajustes-unificada)
- [Tour "What's new" / tutorial](#tour-whats-new--tutorial)
- [Añadir diapositivas en un release](#añadir-diapositivas-en-un-release)

## Ventana de Ajustes unificada

`src/components/Settings/`. El ⚙ del `TitleBar` abre `SettingsModal`, un overlay dentro de la ventana (no
un BrowserWindow): navegación a la izquierda y un panel por sección (un `.tsx` por panel, cada uno con su
estado). El orden de la navegación y sus grupos es el array `NAV` de `SettingsModal.tsx`; las etiquetas salen
del diccionario i18n por id.

### Sección por defecto

`general`. El valor vive en dos sitios que deben ir a la par: la prop `initialSection` de `SettingsModal` y
el `useState<SettingsSection>` del `TitleBar`, que es quien abre Ajustes.

### Abrir Ajustes desde otra superficie

El `CommandPalette` y cualquier superficie sin navegación propia disparan eventos de `window`
(`noteflow:open-shortcuts`, `-startup`, `-github-sync`, `check-for-update`, `-export`, `-import`,
`noteflow:open-account`) y el `TitleBar` los traduce a abrir Ajustes en la sección correcta (export/import
abren `ExportImportModal` directamente). Dentro de Ajustes, los paneles navegan con `SettingsNavigate`
(`section` + un `SettingsIntent` opcional, p. ej. `{ offer: 'cloud' }`; ver
`.agents/context/monetization/plans.md` § "Bloque de planes").

### Lenguaje visual compartido

`src/components/Settings/ui.tsx` es la fuente única del estilo de los paneles; úsalo en cualquier panel
nuevo en vez de repetir clases a mano (así se había perdido la jerarquía).

- `<SectionTitle>` para cada subsección: caja de frase, sin icono y sin línea debajo.
- Divisores = `.settings-rows` (`src/index.css`): la regla es `section + section`, así que cada bloque debe
  ser un `<section>` hijo directo del contenedor. Un `<div>`, un `<section>` dentro de otro wrapper o un
  hermano que no sea `<section>` en medio cortan el divisor. `section.settings-row-break` da un corte mayor.
- `settingsButtonClass` = botón secundario (el default); no incluye tamaño ni padding, pero todos los
  botones de acción de Ajustes van a `rounded-lg`. Primarios y destructivos conservan su color a propósito.
  `settingsRaisedButtonClass` para botones sobre una tarjeta `surface-2`.
- `<SettingsSegmented>` para elegir una de pocas opciones a la vista (`role="radiogroup"`); para listas
  largas, `<select>`.
- Toggles, swatches y tarjetas seleccionables tienen su propio lenguaje. Todo en tokens del tema, nunca
  colores fijos: se rompería en alguno de los temas.

## Tour "What's new" / tutorial

`src/components/WhatsNew/`. Popup de diapositivas (clip en bucle de la app dentro de un marco de ventana +
título + texto + chips de atajos) que sale solo en la ventana principal tras arrancar si hay diapositivas
que este dispositivo no ha visto.

### Datos

`whatsNewSlides.ts` → `WHATS_NEW_SLIDES`; su orden es el de presentación. Cada entrada: `id`, `since`
(versión que la añadió), icono, `accent` (una CSS var del tema, para que se vea en todos), `i18nKey`, `keys`
(`{id, combo}`, tokens que `keyLabel` resuelve por plataforma) y, en `more` y las diapositivas de versión,
`extras`. El texto vive en el namespace i18n `whatsNew` (`slides.<id>.{title,body}`); los `{placeholders}`
del cuerpo son los `keys[].id` de la diapositiva y se pintan como `<kbd>`. Nunca escribir «Ctrl+…» literal
en el copy (lo comprueba `tests/lib/whatsNew.test.ts` en EN y ES).

### Lógica pura y persistencia

`src/lib/whatsNew.ts` (+ `tests/lib/whatsNew.test.ts`): saneo y unión de ids vistos, qué presentar,
navegación y resolución del media. Main tiene su copia del saneo en `electron/whatsNewSeen.ts` (el rootDir
separa `electron/` de `src/`; el test compara ambas). Persistencia en `settings.json` → `whatsNewSeen`,
local por dispositivo: cada máquina ve su tour. IPC `whats-new:get-seen` → `{seen, disabled}` y
`whats-new:mark-seen(ids)`. Estado en `src/stores/whatsNewStore.ts`.

### Qué se presenta

`planStartupTour`: nada visto → todas menos las de versión, en modo `discover`; algo visto → solo las no
vistas, en modo `new` (cabecera con la versión de la app). Ids guardados que ya no existen cuentan como
«ha visto algo». Sin pendientes no sale.

### Diapositivas de versión

Lo que una versión trae sin vídeo propio va en una diapositiva por versión, id `release-X-Y-Z`
(`since: 'X.Y.Z'`, `release: true`), con la rejilla de chips desplegables de `more`. Va después de la última
diapositiva de su versión y antes de `more`.

- En modo `new` sale como cualquier pendiente.
- En `discover` (instalación nueva) no se muestra («también nuevo en la v2.3» no dice nada a quien no usó la
  anterior), pero `planStartupTour` la devuelve en `skippedIds` y se marca vista al abrir, para que no salga
  sola después. Si no queda nada que enseñar, no se abre.
- A mano (`planFullTour`): excluidas del tour completo; abrir su tarjeta abre un tour solo con ella.
- Un chip va en una sola diapositiva (lo comprueba el test). Cada `extrasInfo` dice qué hace y dónde está de
  verdad (ruta de Ajustes, botón, si es solo Cloud o NoteFlow AI, si es beta): compruébalo en el código.

### Marcado como visto

Cada diapositiva se marca en cuanto se muestra (un cierre o un fallo a mitad conserva el progreso) y al
cerrar o saltar un tour de arranque se marca todo el lote. Abierto a mano (Ajustes → Tutorial o la paleta)
solo marca lo que se ha visto de verdad.

### Disparo

`WhatsNewHost.tsx`, montado en `MainApp` fuera de la rama sticky (nunca en sticky, ventana de sección ni
chat). Tras el primer `loadNotes()` + 700 ms; si la ventana arrancó oculta espera a `visibilitychange`; si
hay otro modal abierto (overlay `fixed inset-0` con `bg-black/…`, o la paleta) reintenta cada segundo y se
rinde en ese arranque a los 2 min. Un modal nuevo debe seguir ese patrón de fondo para que el tour lo respete.

Kill switch: `NOTEFLOW_DISABLE_WHATS_NEW=1` (leído en main) apaga solo el popup de arranque; lo usa
`scripts/update-e2e.cjs`, cuyo perfil limpio taparía si no el botón de update.

### Capa, teclado y foco

`.wn-root` va por encima de Ajustes, porque se abre desde ahí y Ajustes sigue debajo. Mientras está abierto
ninguna tecla llega a lo de detrás: un `keydown` en captura de `window` hace `stopImmediatePropagation()` de
todas (sin eso, `Delete` con el foco en un botón del tour abría el «borrar nota» del editor detrás). Los
listeners de captura registrados antes (aceleradores de `App.tsx`, Ctrl+Tab de `NoteEditor`) corren igual y
se apartan porque el root lleva `data-own-keys`, así que el foco tiene que quedarse dentro del diálogo.

Trampa: Chromium manda el foco a `<body>` sin `focusin` cuando el elemento enfocado se vuelve `disabled` o se
desmonta, y en `<body>` esos aceleradores actúan (Ctrl+W abría «borrar sección» detrás). Por eso:

- El diálogo tiene `tabIndex={-1}`; «Atrás» en la primera diapositiva usa `aria-disabled`, nunca `disabled`
  (lo mismo cualquier control del tour que se deshabilite, como el interruptor de `ask`).
- Antes de cambiar de diapositiva, si el foco está en un control que va a desaparecer pasa al botón
  principal; un `useLayoutEffect` reenfoca el principal si el foco no está en un control vivo.
- Tab hace de trap (salta los `aria-disabled`), un `focusin` fuera devuelve el foco y el backdrop hace
  `preventDefault` en `mousedown`.
- Enter y Espacio sobre cualquier botón que no sea el principal lo pulsan (cortar la propagación no anula la
  acción por defecto).
- Cada apertura lleva un `seq` (key del modal y guarda de `closeTour(seq)`): el timer del fade de cierre
  nunca cierra un tour abierto después.

### Media

`src/assets/whats-new/<id>[.<lang>].webm` (VP9, en bucle, sin audio) y póster opcional `.png`. Resolución:
`<id>.<lang>` (idioma de la UI) → `<id>` neutro → fallback animado en CSS. Se cargan con un
`import.meta.glob` eager `?url` (`whatsNewMedia.ts`): un fichero que falte no rompe el build, simplemente no
está en el mapa; un `<video>` que falla también cae al fallback. La CSP de `index.html` lleva
`media-src 'self' data:` (los clips pequeños se inlinean como `data:`).

- **Chips de `extras`** (`ExtrasGrid`, `SlideVisual.tsx`): botones desplegables en acordeón exclusivo. Los
  `{placeholders}` de `whatsNew.extrasInfo.<id>` y de la etiqueta solo pueden ser los de `EXTRAS_KEYS`
  (`whatsNewSlides.ts`), que se resuelven por plataforma; para otro atajo, añádelo ahí. El panel desplegado
  se mantiene a la vista sin pasar nunca del chip abierto (en un marco bajo, llevar el panel entero a la vista
  sacaba el propio chip por arriba).
- **Captura de clips:** `scripts/whats-new-capture.cjs` desde la app real
  (`.agents/context/release/capture.md` § "Clips del tour What's new"); el de `mobile` compone capturas de la
  app Android (`scripts/whats-new-mobile-clip.cjs`). Los de `agents` y `agent-tasks` usan un terminal falso
  con un agente genérico (sin nombre ni estética de ningún producto real); las escrituras del CLI se simulan
  con las funciones del propio CLI importado como módulo. El CLI real nunca se ejecuta durante la captura:
  `NOTEFLOW_NOTES_DIR` no aísla su sesión de Cloud.

### Preguntas y enlaces en la diapositiva

- `ask` (`AskSwitch.tsx`): un interruptor grande para activar la feature ahí mismo. Hoy solo `agent-tasks`,
  que maneja el mismo ajuste sincronizado que Ajustes → Agent tasks (`agentTasksStore.settings.enabled`) y
  muestra su estado real. Para otra pregunta: un valor nuevo de `ask` y su rama en `AskSwitch`.
- `link` (`SlideLink.tsx`, `{id, url}`): abre una URL con `window.noteflow.openUrl` (solo exige `https:`,
  sin lista de hosts). Hoy solo `mobile`. Es un `<button>`, no `<a>`, para que lo cubran el Tab-trap y la
  regla de Enter. Etiqueta en `whatsNew.links.<id>` (el test exige que exista y que la URL sea https).

### Animación y movimiento reducido

Clases `.wn-*` en `src/index.css`. Con `prefers-reduced-motion` todo queda en fades de opacidad, los bucles
se paran y el clip no se reproduce: póster fijo o fallback estático (`SlideClip`), también en las miniaturas
de Ajustes → Tutorial. La diapositiva vive en una celda de grid de altura definida y la columna de texto hace
scroll si no cabe, en vez de montarse sobre el footer.

### Ajustes → Tutorial

`Settings/TutorialPanel.tsx`: «Play full tour» y una tarjeta por diapositiva; las de versión van aparte en
«Release notes». El póster de la miniatura es un `<img>` encima del `<video>` (`ThumbClip`), no el atributo
`poster`: Chromium solo pinta `poster` hasta la primera reproducción y tras un hover la tarjeta quedaba en el
fotograma 0, que es negro. Con póster, el `<video>` no se monta hasta el primer hover o foco: un vídeo por
tarjeta a la vez pesaba al abrir el panel.

### Rendimiento con composición por software

Invariante: los bucles infinitos solo animan `transform` sobre capas que se pintan una vez; nada de filtros
ni repintados por fotograma.

- La aurora del tour (`.wn-blob`) es un `radial-gradient` que dibuja la elipse ya difuminada, no un
  `filter: blur` (eso era un blur de ~1 MP en cada fotograma). La caja mide el doble que la elipse.
- En el banner de Ajustes → Tutorial las elipses son demasiado planas para un gradiente: conserva el blur,
  pero en un `::before` estático dentro del elemento que se mueve. No poner el `filter` en el contenedor.
- La luz del marco (`.wn-frame-glow::before`) se pinta una vez y rota con `transform` (animar el ángulo con
  `@property` repinta cada fotograma). El cuadrado mide el 125 % del ancho, más que la diagonal de un marco
  3:2: si cambia la proporción, revisarlo.
- Los keyframes de entrada acaban en `filter: none`, no `blur(0)`: con `fill-mode: both` un filtro aplicado
  deja modal y media en una pasada offscreen permanente.
- La diapositiva saliente se remonta, así que pinta el póster (`SlideClip still`) en vez de un `<video>`
  nuevo desde el fotograma 0.
- `.settings-content` lleva fondo opaco: en pantallas de DPI estándar Chromium solo compone el scroll de un
  contenedor opaco; sin él repinta en cada fotograma de scroll.
- Coste que queda sin tratar: los `backdrop-filter` a pantalla completa (`.wn-backdrop`, el overlay de
  Ajustes y del resto de modales).

## Añadir diapositivas en un release

1. Entrada nueva en `WHATS_NEW_SLIDES` antes de `more` (que cierra el tour completo) con `since` = la versión
   del release. Eso no sube la versión de la app: se pregunta antes (regla de `AGENTS.md`).
2. Su copy en `src/i18n/en/whatsNew.ts` y `src/i18n/es/whatsNew.ts` (`slides.<id>`), con `{placeholders}` =
   sus `keys`.
3. El clip `src/assets/whats-new/<id>.en.webm` / `<id>.es.webm` (o `<id>.webm` si no hay texto de UI
   visible), grabado con `scripts/whats-new-capture.cjs`: su receta en `CLIPS` y su id en `CLIP_IDS`, que ya
   entra en `WHATS_NEW_SEEN` (detalle en `.agents/context/release/capture.md` § "Clips del tour What's new").
4. Lo que no tiene vídeo: una diapositiva `release-X-Y-Z` (§ "Diapositivas de versión") con un chip por
   novedad en `whatsNew.extras`/`extrasInfo`, y su id en `WHATS_NEW_SEEN` del script de captura (no en
   `CLIP_IDS`: no tiene clip). Igual para una diapositiva con clip que no sale de la app de escritorio.

Los usuarios que ya vieron el resto reciben solo las nuevas en el siguiente arranque. Nunca renombrar ni
reutilizar un id (lo guarda `whatsNewSeen` y lo usa el script de captura); para retirar una diapositiva,
quitarla del array (su id guardado es inocuo),
borrar su copy y sus clips de `src/assets/whats-new/` (se empaquetan aunque nadie los use) y, si la web
usa el clip, marcar su toma `webOnly` en el script de captura.
