# Editor: corrector ortográfico

El corrector es el de Chromium (en Windows y macOS, el del sistema; en Linux, Hunspell), sin motor
propio. Main lo enciende y elige los diccionarios (`electron/spellcheck.ts` y su bloque en
`electron/main.ts`); el editor decide dónde no mira (`components/Editor/SpellcheckScope.ts`,
`lib/spellcheckScope.ts`, `lib/spellcheckLanguage.ts`); el menú de botón derecho ofrece las sugerencias
(`components/TextContextMenu.tsx`, ver `.agents/context/editor/editing.md` § "Menú de texto (botón
derecho)").

## Por qué la palabra y las sugerencias vienen de main

`webFrame.isWordMisspelled` y `getWordSuggestions` contestan siempre `false` y `[]` con el corrector del
sistema (Windows, macOS): Chromium lo consulta desde el proceso browser y el renderer no lo ve. La
palabra bajo el clic y sus sugerencias solo llegan en el evento `context-menu` del `webContents`, que main
reenvía a la página (`spellcheck:context`, también sin palabra, para que nadie espere en balde).

Ese evento **solo existe si la página no cancela el `contextmenu` del DOM**. Por eso el menú de texto no
hace `preventDefault` sobre una superficie editable (el editor y los campos, salvo contraseñas) y espera
la respuesta de main un máximo de 150 ms antes de abrirse. Electron no pinta ningún menú propio, así que
no aparece nada extra. El botón derecho sobre una palabra marcada ya la selecciona (lo hace Chromium).

- **Cada respuesta con su clic:** con main ocupado, la respuesta de un clic anterior puede llegar durante
  la espera del siguiente, y aplicar su sugerencia cambiaría otra palabra. El menú solo acepta la
  respuesta cuyo punto (`params.x/y`, que el preload pasa a píxeles CSS) es el de su clic, salvo con la
  tecla de menú, y solo si la palabra es la seleccionada o la que hay bajo el punto (`spellingFits`).

- **Aplicar una sugerencia:** en el editor, una transacción de ProseMirror sobre el rango de la palabra
  (`misspellingRange`: la selección si la contiene; si no, la aparición más cercana al punto del clic),
  con sus marcas y deshacible con Ctrl+Z. En un campo, `webContents.replaceMisspelling`, que exige que la
  selección siga siendo la palabra (con el caret dentro no hace nada).
- **Añadir al diccionario** quita la marca de esa palabra en todas las ventanas.
- **Tablas:** el menú de la celda cancela el `contextmenu`, así que dentro de una celda no hay
  sugerencias (la palabra se subraya igual).

## Dónde no se subraya

El editor tiene `spellcheck="true"` y pone `spellcheck="false"` con decoraciones, sin tocar el esquema
(`schemaExtensions` lo comparten los tests de round-trip): bloques de código, código en línea, enlaces,
URLs y correos sueltos, y los bloques escritos en un idioma sin diccionario. Chromium respeta el atributo
en un `<span>` dentro del contenido editable y quita o vuelve a poner las marcas al cambiarlo. El «Modo
texto» (textarea) sigue sin corrector: es markdown tal cual.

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
  con `session.availableSpellCheckerLanguages` (código exacto, si no el idioma base). Se recalcula al
  cambiar el idioma de la app. Tope propio de 5 diccionarios. Si no casa ninguno, cuenta como en uso lo
  que ya tiene la sesión: Ajustes debe mostrar con qué corrige Chromium, que no se queda sin diccionario.
- `setSpellCheckerLanguages` es no-op en macOS (sin selector allí) y solo se llama con el corrector
  encendido y si la lista cambia.
- **Volver a corregir lo ya escrito:** Chromium no revisa el texto existente al encender el corrector ni
  al cambiar de diccionarios. El editor alterna el `spellcheck` de su raíz 500 ms después del aviso de
  main (antes, el interruptor de Chromium aún no ha llegado a la página).

Tests: `tests/electron/spellcheck.test.ts`, `tests/lib/spellcheckLanguage.test.ts`,
`tests/lib/textContextMenu.test.ts`, `tests/components/textContextMenu.test.ts`. El subrayado y el
evento `context-menu` real no tienen test automático: se prueban con la app.
