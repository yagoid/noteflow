# Temas

## Temas

14 temas en `src/lib/themes.ts` (cada uno = set de CSS vars). Default: `noteflow-dark`.
Los temas de marca **NoteFlow Dark** (default) y **NoteFlow Light** espejan los colores de la
landing real ("The Brain" design system, `docs/src/styles/brain-site.css` — NO el `tokens.css`
sin usar): superficies casi negras cálidas (`#0c0c11`) / pergamino (`#E7DFCC`), tinta blanco-cálida
(`#ECEAE0`) y el acento ámbar firma `--detail` (`#f5a623`, hover/realces de la web) + teal/verde/
púrpura/cyan/rosa/rojo de la web. Ambos usan la fuente Space Grotesk. Resto —
Dark: Tokyo Night, Midnight Blue, Carbon, VS Code Dark, Dracula, True Godot, GruvBox Dark,
Obsidian, Emerald Forest, Synthwave. Light: Arctic Day, Parchment. El tema se persiste en
`settings.json` (`theme`) y se lee de forma síncrona al arrancar (`settings:get-theme`); usuarios
existentes conservan el suyo, los nuevos arrancan en `noteflow-dark`.

**⚠️ Gotcha de la paleta Tailwind:** `tailwind.config.js` **redefine** las claves `red`, `cyan`,
`purple` (y `accent*`, `text*`, `surface*`, `border`) como color plano ligado a la CSS var del tema.
Al ser un string, la clave **sustituye** a la paleta por tonos de Tailwind → **`text-red-400`,
`bg-red-500/10`, `border-red-500/30` y demás variantes numeradas de `red`/`cyan`/`purple` NO generan
CSS** (clases muertas: el texto hereda color y el `border` se queda con el gris por defecto). Lo
correcto es `text-red` / `bg-red/10` / `border-red/50` (opacidad con `/`), que además sigue al tema
activo. Las paletas que el config **no** toca (`green-400`, `amber-500`…) sí funcionan. Hay usos
antiguos de `red-400`/`red-500` por el código que son no-ops — al tocar un componente, migrarlos.

**Tonos de estado en temas claros (`data-color-scheme`):** `applyTheme` (themeStore) pone
`data-color-scheme="dark|light"` en `<html>` (del `colorScheme` del tema). Al final de
`src/index.css` hay un bloque `:root[data-color-scheme='light'] …` que remapea las clases de paleta
fija pensadas para fondo oscuro (`text-yellow-400/500`, `text-amber-100…400`, `text-green-400`,
`text-emerald-400`, `fill-green/amber-400`, conservando el alfa `/80`, `/90`) a los tonos 700/800, y da
algo más de cuerpo a los fondos/bordes tintados de estado (`bg-yellow-500/10`, `border-green-500/30`…).
Así los badges "Activo"/"En pausa", avisos y candados se leen en Arctic Day/Parchment/NoteFlow Light
sin ramificar en cada componente. **Si usas una clase nueva de esas paletas en texto, añádela al
bloque** (o usa un token del tema: `accent-2`/`accent-3`).

Animaciones propias del config: `animate-shake` (nudge horizontal de 0,28 s para un input que acaba
de rechazar un valor, p. ej. el código de sign-in de `SignInInline` (Ajustes → Cuenta y detalle de los planes); úsalo con `motion-safe:`).

### Colores del editor (overrides sobre el tema)

Además del acento y la fuente de la app, Ajustes → Apariencia permite repintar **6 colores del
editor** por encima del tema activo (`editorColors` en `src/stores/themeStore.ts`):

| Key (`EditorColorKey`) | CSS var | Fallback del tema | Qué pinta |
|---|---|---|---|
| `h1` / `h2` / `h3` | `--heading-1/2/3` | `--accent` / `--cyan` / `--text` | Encabezados |
| `italic` | `--em-color` | `--purple` | Cursiva (`em`) |
| `inlineCode` | `--code-inline` | `--red` | Código inline (`code`, no el `pre code`) |
| `codeAccent` | `--code-accent` | `--accent` | Borde izquierdo de `blockquote` (label "Quote"; el nombre es histórico: antes también pintaba el borde izquierdo del `pre`, que ya no lo tiene) |

Mecánica (la misma para los 6): el override se guarda como triplete `"r g b"`, como el centinela
`'text'` (ver abajo) o `null` = seguir el tema; se aplica con `setProperty`/`removeProperty` sobre
`document.documentElement` y el CSS usa el fallback nativo (`color: rgb(var(--code-inline, var(--red)))`
en `src/index.css`), así que sin override el color sigue vivo al cambiar de tema. Persistencia: se
sincroniza en **`ui-settings.json`** (`editorColors`, ver `electron/uiSettings.ts`) y además se
*dual-escribe* en `localStorage` bajo la clave **`noteflow-heading-overrides`** (fuente legacy y semilla
de migración) — nombre heredado de cuando solo había H1/H2/H3: se mantiene (en vez de migrar a otra
clave) porque el parser tolera claves ausentes → `null`. La clave se borra cuando los 6 vuelven a `null`.

**Color "texto" adaptativo (centinela `'text'`).** El primer swatch de la fila de acento y de cada fila
de colores del editor es el **color del texto del tema** (`--text`: claro en temas oscuros, oscuro en
claros), para que un color elegido en un tema claro no desaparezca al pasar a uno oscuro. Se guarda
como la cadena **`THEME_TEXT_COLOR = 'text'`** (`src/lib/colorUtils.ts`; espejo en
`electron/uiSettings.ts`, cuyo `sanitizeUiSettings` la acepta en `accent` y `editorColors.*` junto a los
tripletes) y `themeStore` la **resuelve al triplete `--text` del tema activo** al aplicar
(`resolveThemeColor`): `applyTheme` para `--accent` y `applyEditorColors(overrides, theme)` para los 6,
que `setTheme` vuelve a llamar en cada cambio de tema. Decisión: resolver a triplete (y no poner
`var(--text)` en la var) para que `--accent`/`--heading-*` sigan siendo SIEMPRE un `"r g b"` real — hay
consumidores que los leen por `getComputedStyle` y parsean canales (vista cerebro `brainColors`,
`resolveSectionInk` de mapa/overview, el `<input type="color">` vía `rgbTripleToHex`). El panel
(`AppearancePanel`) resuelve igual para swatches, preview y selector libre; el swatch se pinta con
`rgb(var(--text))` y su check con `rgb(var(--bg-1))` (contrasta en ambos casos). Con acento = texto
(blanco en temas oscuros) los rellenos sólidos de acento siguen legibles porque su tinta no es fija:
`--ng-accent-ink` (casillas del overview) se calcula con `resolveSectionInk('--accent')` y el resto usa
`text-surface-0` o son indicadores sin texto encima.

**Compatibilidad de `'text'` (ver `ui-settings.json` en `architecture.md`):**
- **Móvil:** el espejo `noteflow-mobile/src/core/uiSettings.ts` lo acepta desde `09b9e28` (2026-11-14,
  prueba cerrada 5). Un móvil anterior solo acepta tripletes → ignora `'text'` (sigue al tema) y lo
  borra del fichero en su siguiente escritura de apariencia.
- **Escritorio anterior a este cambio:** también lo descarta, y es peor que el móvil: su handler
  `ui-settings:set` hace `mergeUiSettings(readUiSettingsFile(), patch)` sobre el fichero **ya saneado**,
  así que **cualquier** escritura (cambiar tema, tamaño de fuente del editor…) reescribe el fichero sin
  `'text'`.
- **Seed legacy que lo pisa:** cuando la clave `accent` (o `editorColors.*`) queda AUSENTE por lo
  anterior, un equipo que aún tenga un acento antiguo en `localStorage` (`noteflow-accent-override`)
  hará el seed de migración de `initTheme` con ese triplete y **sobrescribirá `'text'` en todos los
  dispositivos** vía sync.
- **Downgrade:** el dual-write deja `'text'` en `localStorage`; una versión anterior que vea la clave
  ausente en el fichero cae a ese valor legacy y aplica `--accent: text` (o `--heading-*: text`), que
  no es un color válido → `rgb(var(--accent))` deja de pintar. (No lo re-siembra: su seed exige
  triplete.)

**Paleta de presets** (`ACCENT_PRESETS`, compartida por acento y colores del editor): 9 tonos de
saturación/luminosidad media — azul, teal, salvia, ocre, terracota, rosa, malva, violeta y gris
pizarra al final — elegidos para dar **≥ 3:1 de contraste contra `--bg-1` y `--bg-editor` de los 14
temas** (claros y oscuros), porque el mismo color se usa en ambos.

### Color de grupos y secciones (paleta del tema + color libre)

Un color de grupo/sección (`GroupColor` en `src/types/index.ts`) es **una de las 8 CSS vars del tema**
(`ThemeColorVar` = `TAG_COLOR_VARS` en `src/lib/tagColors.ts`) **o un hex libre** `CustomColor`
(`'#rrggbb'` en minúsculas). Los pickers (menú contextual de sección —tag o tab del editor—, menú
del grupo en el sidebar y del menú de nota) muestran los 8 presets + el botón *auto*
(solo secciones) + un **swatch de color libre** (`src/components/CustomColorSwatch.tsx`), mismo patrón
que Ajustes → Apariencia: círculo con degradado cónico y un `<input type="color">` transparente encima
que abre el selector del SO.

Reglas al pintar: **nunca** interpolar `rgb(var(${color}))` — un hex rompería esa forma. Usar
`colorChannels(color)` (devuelve `var(--accent)` o `"122 162 247"`), que funciona igual con y sin
alpha: `rgb(${colorChannels(c)})`, `rgb(${colorChannels(c)} / 0.2)`. Para el canvas/three de la vista
cerebro, `readColor()` en `src/components/Brain/brainColors.ts` parsea el hex directamente (el
`getComputedStyle` de una var no resolvería un hex y caería al gris). Las conversiones hex ↔ triplete
`"r g b"` viven en `src/lib/colorUtils.ts` (compartidas con `AppearancePanel`).

Validación: `normalizeGroupColor()` (var conocida, o hex normalizado a minúsculas, `#rgb` expandido, o
`null`) en `src/lib/tagColors.ts`, con **espejos** en `electron/main.ts` (`sanitizeSectionColors`, para
`section-colors.json`) y en `electron/ai/llm/tools.ts` (`create_group` del agente, que ya generaba
colores hex). `groups.json` no se valida en main: el color llega tal cual desde el renderer.

El swatch libre **debounce ~250 ms** la persistencia (con flush en `blur`/desmontaje) porque React mapea
el `onChange` del `<input type="color">` al evento `input`, que dispara en cada frame del arrastre y
cada commit escribe a disco + programa un push de sync.

**Compatibilidad:** un hex en `section-colors.json`/`groups.json` es descartado por versiones antiguas
de la app y por NoteFlow Mobile (validan contra las 8 vars) → esas notas/grupos se ven con el color
automático allí. Aceptado a propósito; el formato de los ficheros no cambia.

### UI text size (zoom global nativo)

El "UI text size" (Settings → Appearance; pasos en `UI_SCALES`, persistido por dispositivo en
`localStorage` `noteflow-ui-scale`) escala toda la UI con el **zoom nativo de Chromium**:
`applyUiScale` (`src/stores/themeStore.ts`) llama a `window.noteflow.setUiZoom(factor)` →
`webFrame.setZoomFactor` en `electron/preload.ts` (funciona con el preload en sandbox; no hay IPC).
- Se aplica en **cada carga** desde `initTheme()` (`src/main.tsx`, común a todas las ventanas:
  principal, sticky, sección) y **siempre**, también con 1.0, para que un zoom que Chromium haya
  persistido en `userData` para el origen (versiones antiguas fijaban `zoomFactor: scaleFactor`) no
  gane. Por eso `main.ts` **ya no** resetea el zoom en `did-finish-load`: ese evento llega *después*
  de `initTheme()` y deshacía la escala del usuario.
- `webFrame.setZoomFactor` es **por ventana** y no persiste (medido en Electron 35: otras ventanas del
  mismo origen no lo heredan y una recarga vuelve a 1.0). Cambiar la escala en Ajustes solo afecta a la
  ventana principal; las sticky/ventanas de sección abiertas la recogen al recargarse (igual que con el
  antiguo CSS `zoom`).
- **Un solo espacio de coordenadas:** con zoom nativo `getBoundingClientRect()`, `clientX/Y`,
  `window.innerWidth/innerHeight` y `style.left/top` están en los mismos px CSS. Los popups `fixed`
  (`SlashCommands`, `taskBadge.popoverPosition`, `KanbanMenu`, dropdown de `CodeBlockWithCopy`) y los
  arrastres (kanban, tabs) usan los rects tal cual, sin dividir por ningún factor.
- **Por qué no CSS `zoom` en `<html>`** (lo que se hacía antes): en el Chromium de Electron 35 la app
  se maqueta a zoom × alto de ventana (a 1.1–1.25 el fondo del editor quedaba 80–200 px bajo el borde;
  a 0.9 sobraba una franja vacía), y el `scrollRectIntoView` de ProseMirror / `scrollIntoView` nativo
  acababan desplazando ancestros `overflow: hidden` (toda la UI subía, la barra de título
  desaparecía, el caret quedaba pegado al borde y la búsqueda caía fuera de pantalla). Además rects y
  coords de ratón vivían en espacios distintos según la versión de Chromium, lo que obligaba a
  compensar con un factor en cada popup. No reintroducir `zoom` en el root; el `zoom` local de
  `.note-preview`/previews de sección no tiene ese problema y se mantiene.
