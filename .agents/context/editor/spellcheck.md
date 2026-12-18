# Editor: corrector ortográfico

- [Por qué la palabra y las sugerencias vienen de main](#por-qué-la-palabra-y-las-sugerencias-vienen-de-main)
- [Dónde no se subraya](#dónde-no-se-subraya)
- [Ajustes y diccionarios](#ajustes-y-diccionarios)
- [Aspecto](#aspecto)

El corrector es el de Chromium (en Windows y macOS, el del sistema; en Linux, Hunspell), sin motor
propio. Main lo enciende y elige los diccionarios (`electron/spellcheck.ts` y su bloque en
`electron/main.ts`); el editor decide dónde no mira (`components/Editor/SpellcheckScope.ts`,
`lib/spellcheckScope.ts`, `lib/spellcheckLanguage.ts`); el menú de botón derecho ofrece las sugerencias
(`components/TextContextMenu.tsx`, ver `.agents/context/editor/editing.md` § "Menú de texto (botón
derecho)") y, en una tabla, el menú de la celda. Los dos preguntan a main con `lib/spellingClick.ts`.

## Por qué la palabra y las sugerencias vienen de main

`webFrame.isWordMisspelled` y `getWordSuggestions` contestan siempre `false` y `[]` con el corrector del
sistema (Windows, macOS): Chromium lo consulta desde el proceso browser y el renderer no lo ve. La
palabra bajo el clic y sus sugerencias solo llegan en el evento `context-menu` del `webContents`, que main
reenvía a la página (`spellcheck:context`, también sin palabra, para que nadie espere en balde).

Ese evento **solo existe si la página no cancela el `contextmenu` del DOM**. Por eso el menú de texto no
hace `preventDefault` sobre una superficie editable (el editor y los campos, salvo contraseñas) y espera
la respuesta de main un máximo de 150 ms antes de abrirse. Electron no pinta ningún menú propio, así que
no aparece nada extra. El botón derecho sobre una palabra marcada ya la selecciona (lo hace Chromium).

- **Una sola sugerencia, la más probable** (`bestSuggestion` en `lib/textContextMenu.ts`). El orden del
  sistema no sirve: con es+en, «escrtio» trae «secretion» antes que «escrito». Gana la de menor distancia
  Damerau-Levenshtein sin mayúsculas, donde una tilde cuesta poco y partir la palabra con un espacio más
  que una tecla errada (si no, «tanbien» daría «tan bien»); en empate, la de longitud igual a la palabra
  (una transposición antes que una letra de menos: «hosue» → «house», no «hose») y luego el orden del
  sistema. Se escribe con las mayúsculas de la palabra (Escrtio → Escrito).

- **Cada respuesta con su clic:** con main ocupado, la respuesta de un clic anterior puede llegar durante
  la espera del siguiente, y aplicar su sugerencia cambiaría otra palabra. El menú solo acepta la
  respuesta cuyo punto (`params.x/y`, que el preload pasa a píxeles CSS) es el de su clic, salvo con la
  tecla de menú, y solo si la palabra es la seleccionada o la que hay bajo el punto (`spellingFits`).
  Otra pulsación, un scroll de lo pulsado, un resize o perder el foco anulan la espera (`askSpelling`).

- **Aplicar una sugerencia:** en el editor, una transacción de ProseMirror sobre el rango de la palabra
  (`misspellingRange`: la selección si la contiene; si no, la aparición más cercana al punto del clic),
  con sus marcas y deshacible con Ctrl+Z. En un campo, `webContents.replaceMisspelling`, que exige que la
  selección siga siendo la palabra (con el caret dentro no hace nada).
- **Ignorar corrección** quita la marca de esa palabra en todas las ventanas y para siempre: por debajo
  la añade al diccionario personal del corrector (`spellcheck:add-word`).
- **Tablas:** un solo menú, el de la celda (`TableContextMenu.tsx`), con la sugerencia e «Ignorar
  corrección» delante. Se queda el clic con `claimContextMenu` en vez de `preventDefault`, para que main
  conteste sin que se abra además el de texto, y no mueve el cursor hasta tener la respuesta: Chromium
  solo da la palabra mientras la selección que ha hecho sobre ella siga ahí. Dentro de una selección de
  celdas sí cancela el clic: el menú actúa sobre las celdas y no ofrece correcciones.
- **La cabecera de una tabla no se subraya:** se pinta en mayúsculas (`text-transform`), Chromium
  corrige el texto ya transformado y salta las palabras en mayúsculas. Sin marca no hay sugerencia.

## Dónde no se subraya

El editor tiene `spellcheck="true"` y pone `spellcheck="false"` con decoraciones, sin tocar el esquema
(`schemaExtensions` lo comparten los tests de round-trip): bloques de código, código en línea, enlaces,
URLs y correos sueltos, texto tachado, las tareas hechas (con sus subtareas, que también salen
tachadas), las palabras con pinta de nombre o código y los bloques escritos en un idioma sin
diccionario. Chromium respeta el atributo en un `<span>` dentro del contenido editable y quita o vuelve
a poner las marcas al cambiarlo. El «Modo texto» (textarea) sigue sin corrector: es markdown tal cual.

**Nombres y código** (`nameLikeRanges` en `lib/spellcheckScope.ts`): rutas y dominios sueltos
(`r/unixporn`, `daily.dev`), palabras con dígitos, guion bajo o una mayúscula interna (GitHub, iPhone,
MCP) y una palabra Capitalizada que no abre frase (tras inicio de bloque, `.`, `!`, `?`, `:`, `¿`, `¡` o
un nodo en línea sí abre). Motivo: las notas de desarrolladores mezclan productos y términos en inglés
que ningún diccionario tiene, y llenaban de marcas una lista normal. La primera palabra de una frase
y las minúsculas se siguen corrigiendo, así que una falta en una palabra Capitalizada a media frase no
se ve: se aceptó. En un bloque cuyo idioma dominante es el alemán no se aplica la regla de la Capitalizada
(allí todo sustantivo la lleva).

**Lista integrada** (`lib/spellcheckAllowlist.ts`, por categorías): vocabulario que un desarrollador
escribe a diario y que un diccionario puede no aceptar: nombres y términos que ninguno tiene (la app,
plataformas, herramientas, anglicismos conjugados como «commitear») y palabras técnicas inglesas
(prompt, skill, workflow), que solo cubre un diccionario de inglés activo: no una lista elegida sin él,
ni macOS, que corrige cada texto en el idioma que detecta. No se marca nunca, en cualquier posición, grafía y plural
simple, y no toca el diccionario personal del usuario. Criterio para ampliarla: nada que pueda ser una
falta de una palabra común (`debian` sería «debían» sin tilde); lo que se escribe con mayúsculas (iOS,
Vue) ya lo cubre su grafía.

**Heurística de idioma** (`lib/spellcheckLanguage.ts`): cuenta las palabras más frecuentes de 17 idiomas
y la escritura de los no latinos. Un bloque se deja sin corregir solo si su idioma dominante es claro y
no lo cubre ningún diccionario activo (por código base: `es-419` cubre `es`). Un bloque de menos de 5
palabras o dudoso hereda el veredicto de la sección entera; en la duda, se corrige. En macOS no se
aplica: el sistema detecta el idioma de cada texto. Motivo: con diccionarios es+en, un párrafo en alemán
salía entero en rojo, y el usuario pidió expresamente no llenar de rojo las notas en otro idioma.

Las decoraciones se calculan también con el corrector apagado: cambiarlas al apagar o encender hacía
que Chromium corrigiera bloques antes de recibir su propio interruptor.

## Ajustes y diccionarios

`settings.json` → `spellcheck: { enabled?, languages? }`, **por equipo** (los diccionarios dependen del
sistema). Ausente = activado y automático. Se cambia en Ajustes → Editor; main aplica y difunde
`spellcheck:changed` a todas las ventanas.

- **Automático:** idioma de la interfaz (`en-US`/`es-ES`) + `app.getPreferredSystemLanguages()`, casados
  con `session.availableSpellCheckerLanguages` (código exacto, si no el idioma base), y siempre un inglés
  (`en-US` si no vino ya otro, en el último puesto si la lista está llena): NoteFlow es para
  desarrolladores y su vocabulario técnico es inglés. Una lista elegida a mano no lo añade. Se recalcula
  al cambiar el idioma de la app. Tope propio de 5 diccionarios. Si no casa ninguno, cuenta como en uso lo
  que ya tiene la sesión: Ajustes debe mostrar con qué corrige Chromium, que no se queda sin diccionario.
- `setSpellCheckerLanguages` es no-op en macOS (sin selector allí) y solo se llama con el corrector
  encendido y si la lista cambia.
- **Volver a corregir lo ya escrito:** Chromium no revisa el texto existente al encender el corrector ni
  al cambiar de diccionarios. El editor alterna el `spellcheck` de su raíz 500 ms después del aviso de
  main (antes, el interruptor de Chromium aún no ha llegado a la página).

## Aspecto

La marca es un punteado del `--red` del tema con transparencia (`::spelling-error` en `index.css`, en el
editor y los campos), en lugar de la onda nativa, que el usuario encontraba demasiado llamativa. Basta
con la regla en la raíz del editor: comprobado en Electron 35 que párrafos, negrita, cursiva,
encabezados e ítems de lista toman el punteado de la raíz, sin la onda nativa encima.

Tests: `tests/electron/spellcheck.test.ts`, `tests/lib/spellcheckLanguage.test.ts`,
`tests/lib/spellcheckScope.test.ts`,
`tests/lib/textContextMenu.test.ts`, `tests/components/textContextMenu.test.ts`,
`tests/components/tableContextMenu.test.ts`. El subrayado y el
evento `context-menu` real no tienen test automático: se prueban con la app.
