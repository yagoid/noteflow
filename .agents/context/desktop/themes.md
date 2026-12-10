# Temas

- [Sistema de temas](#sistema-de-temas)
- [Colores del editor (overrides sobre el tema)](#colores-del-editor-overrides-sobre-el-tema)
- [Color de grupos y secciones (paleta del tema + color libre)](#color-de-grupos-y-secciones-paleta-del-tema--color-libre)
- [UI text size (zoom global nativo)](#ui-text-size-zoom-global-nativo)

## Sistema de temas

Cada tema de `src/lib/themes.ts` es un conjunto de CSS vars con su `colorScheme`; el default es
`noteflow-dark`. NoteFlow Dark y NoteFlow Light espejan los colores de la landing (`docs/src/styles/
brain-site.css`, no el `tokens.css` sin usar) y usan Space Grotesk. El tema elegido se sincroniza en
`ui-settings.json`; `settings.json` → `theme` es un dual-write legacy que se lee síncrono al arrancar
(`settings:get-theme`) para no parpadear.

### Paleta de Tailwind redefinida

`tailwind.config.js` redefine `red`, `cyan`, `purple` (y `accent*`, `text*`, `surface*`, `border`) como un
color plano ligado a la CSS var del tema. Al ser un string sustituye a la paleta de tonos: `text-red-400`,
`bg-red-500/10`, `border-red-500/30` y demás variantes numeradas de esas claves no generan CSS (el texto
hereda color y el borde se queda gris). Lo correcto es `text-red`, `bg-red/10`, `border-red/50`, que además
siguen al tema. Las paletas que el config no toca (`green-400`, `amber-500`…) funcionan. Quedan usos
antiguos de `red-400`/`red-500` que son no-ops: al tocar un componente, mígralos.

### Tonos de estado en temas claros

`applyTheme` pone `data-color-scheme="dark|light"` en `<html>`. Un bloque al final de `src/index.css`
(`:root[data-color-scheme='light'] …`) remapea las clases de paleta fija pensadas para fondo oscuro
(`text-yellow-*`, `text-amber-*`, `text-green-400`, `fill-*`, fondos y bordes tintados de estado) a tonos
legibles sobre claro. Si usas una clase nueva de esas paletas en texto, añádela al bloque o usa un token del
tema (`accent-2`/`accent-3`).

`animate-shake` (config de Tailwind) es el gesto para un input que rechaza un valor; úsalo con
`motion-safe:`.

## Colores del editor (overrides sobre el tema)

Ajustes → Apariencia permite repintar 6 colores del editor por encima del tema (`editorColors` en
`src/stores/themeStore.ts`, `EditorColorKey`): encabezados H1–H3, cursiva, código inline y `codeAccent`, que
por nombre histórico pinta el borde izquierdo de `blockquote` (etiqueta «Quote»).

- Cada override es un triplete `"r g b"`, el centinela `'text'` o `null` (seguir al tema). Se aplica con
  `setProperty`/`removeProperty` sobre `document.documentElement` y el CSS usa el fallback nativo
  (`rgb(var(--code-inline, var(--red)))`), así que sin override el color sigue al tema al cambiarlo.
- Se sincroniza en `ui-settings.json` (`editorColors`, `electron/uiSettings.ts`) y se dual-escribe en
  `localStorage` `noteflow-heading-overrides` (fuente legacy y semilla de migración). El nombre de la clave
  viene de cuando solo había encabezados y se mantiene porque el parser tolera claves ausentes. La clave se
  borra cuando los 6 vuelven a `null`.

### Color "texto" adaptativo

El primer swatch del acento y de cada color del editor es el color de texto del tema (`--text`), para que un
color elegido en un tema claro no desaparezca en uno oscuro. Se guarda como `THEME_TEXT_COLOR = 'text'`
(`src/lib/colorUtils.ts`, espejo en `electron/uiSettings.ts`, cuyo `sanitizeUiSettings` lo acepta en
`accent` y `editorColors.*`) y `themeStore` lo resuelve al triplete del tema activo al aplicar
(`resolveThemeColor`; `setTheme` vuelve a aplicar en cada cambio).

Decisión: resolver a triplete y no poner `var(--text)` en la var, para que `--accent` y `--heading-*` sean
siempre un `"r g b"` real. Hay consumidores que los leen con `getComputedStyle` y parsean canales
(`brainColors`, `resolveSectionInk` de mapa y overview, el `<input type="color">` vía `rgbTripleToHex`). Con
acento = texto, los rellenos sólidos de acento siguen legibles porque su tinta no es fija
(`--ng-accent-ink` se calcula con `resolveSectionInk('--accent')`).

### Compatibilidad de 'text' entre versiones

- **Móvil:** el espejo `noteflow-mobile/src/core/uiSettings.ts` lo acepta. Un móvil anterior lo ignora
  (sigue al tema) y lo borra del fichero en su siguiente escritura de apariencia.
- **Escritorio anterior:** también lo descarta y peor: su `ui-settings:set` fusiona el patch sobre el
  fichero ya saneado, así que cualquier escritura (tema, tamaño de fuente…) reescribe el fichero sin `'text'`.
- **Semilla legacy que lo pisa:** con la clave ausente por lo anterior, un equipo que aún tenga un acento
  antiguo en `localStorage` (`noteflow-accent-override`) hará el seed de `initTheme` con ese triplete y
  sobrescribirá `'text'` en todos los dispositivos vía sync.
- **Downgrade:** el dual-write deja `'text'` en `localStorage`; una versión anterior que vea la clave ausente
  en el fichero cae a ese valor y aplica `--accent: text`, que no es un color válido (no lo re-siembra: su
  seed exige triplete).

### Paleta de presets

`ACCENT_PRESETS`, compartida por acento y colores del editor: tonos de saturación y luminosidad media
elegidos para dar al menos 3:1 de contraste contra `--bg-1` y `--bg-editor` de todos los temas, claros y
oscuros, porque el mismo color se usa en ambos. Un preset nuevo debe cumplirlo.

## Color de grupos y secciones (paleta del tema + color libre)

Un `GroupColor` (`src/types/index.ts`) es una de las CSS vars de `TAG_COLOR_VARS` (`src/lib/tagColors.ts`) o
un hex libre `'#rrggbb'` en minúsculas. Los pickers muestran los presets, *auto* (solo secciones) y un swatch
de color libre (`src/components/CustomColorSwatch.tsx`).

- **Pintar:** nunca interpolar `rgb(var(${color}))`, un hex rompe esa forma. Usar `colorChannels(color)`:
  `rgb(${colorChannels(c)})` o `rgb(${colorChannels(c)} / 0.2)`. En el canvas del cerebro, `readColor()`
  (`src/components/Brain/brainColors.ts`) parsea el hex directamente (`getComputedStyle` de una var no
  resuelve un hex). Conversiones hex ↔ triplete en `src/lib/colorUtils.ts`.
- **Validación en tres sitios:** `normalizeGroupColor()` en `src/lib/tagColors.ts`, con espejos en
  `electron/main.ts` (`sanitizeSectionColors`, para `section-colors.json`) y en `electron/ai/llm/tools.ts`
  (`create_group` del agente). `groups.json` no se valida en main.
- **Debounce del swatch libre (~250 ms, con flush en blur y desmontaje):** React mapea el `onChange` del
  `<input type="color">` al evento `input`, que salta en cada fotograma del arrastre, y cada commit escribe a
  disco y programa un push de sync.
- **Compatibilidad aceptada:** las versiones antiguas y NoteFlow Mobile validan contra las vars y descartan
  un hex: allí esos grupos y secciones salen con el color automático. El formato de los ficheros no cambia.

## UI text size (zoom global nativo)

Ajustes → Apariencia; pasos en `UI_SCALES`, por dispositivo en `localStorage` `noteflow-ui-scale`. Escala la
UI con el zoom nativo de Chromium: `applyUiScale` (`themeStore`) → `window.noteflow.setUiZoom(factor)` →
`webFrame.setZoomFactor` en `electron/preload.ts` (sin IPC).

- Se aplica en cada carga desde `initTheme()` (`src/main.tsx`, todas las ventanas) y siempre, también con
  1.0, para que no gane un zoom que Chromium haya persistido para el origen en `userData`. Por eso `main.ts`
  no resetea el zoom en `did-finish-load`: llega después de `initTheme()` y deshacía la escala.
- `webFrame.setZoomFactor` es por ventana y no persiste (medido en Electron 35): cambiar la escala afecta a
  la ventana principal y las sticky y ventanas de sección abiertas la recogen al recargarse.
- Un solo espacio de coordenadas: rects, `clientX/Y`, `innerWidth/innerHeight` y `style.left/top` están en
  los mismos px CSS. Los popups `fixed` y los arrastres usan los rects tal cual, sin dividir por un factor.
  Lo que va a main en coordenadas de pantalla se convierte en `preload` o lo resuelve main en DIP (stickies,
  ventanas de sección).
- No reintroducir CSS `zoom` en el root; el `zoom` local de `.note-preview` y las previews de sección no
  tiene el problema y se mantiene. Decisión: `.agents/decisions/desktop-native-ui-zoom.md`.
