# Sync: huecos conocidos y arnés de pruebas

Lo que el modelo común del sync (`.agents/context/sync.md`) aún no cubre, lo que se decidió no arreglar y
cómo se prueba. Vale para GitHub y NoteFlow Cloud, app y CLI, salvo donde se dice. Antes de dar por
arreglado o por nuevo un fallo de sync, mira aquí si ya está fijado.

- [Lo que queda sin cubrir](#lo-que-queda-sin-cubrir)
- [Pruebas: el arnés de sync](#pruebas-el-arnés-de-sync-testssync)
- [Límites conocidos](#límites-conocidos)

## Lo que queda sin cubrir

- **Casos fijados abiertos** (`tests/sync/fullCases.test.ts`, `KNOWN`): `table-two-way-without-a-base`
  (Cloud: tabla sin base entera a un bloque ⚠️), `ask-half-up-then-finished-elsewhere` (un `ask` cuya línea
  subió y cuyo bloque espera, con la tarea cerrada en otra máquina: error sin poder deshacer la línea) y
  `fail-held-while-this-computer-dismisses` («Synced» de más).
- `restore()` del CLI (reponer una nota borrada en el remoto) sube sin `sent`: a lo sumo un bloque ⚠️ de más.
- El coste de mover una base (reescribe el `state.json` entero).
- Metadatos: entre una escritura del CLI y la recarga del renderer quedan ~150 ms + IPC en los que una
  acción de grupos de la app parte del array viejo; el pull de metadatos de GitHub de la app escribe sin
  lock ni atomicidad; `writeRootMetadata` escribe sin lock si sigue ocupado a los 10 s.
- Un CLI anterior a 2.27.0 que reclame una tarea cuyo bloque ya lleva `claim` deja una identidad mezclada
  (`.agents/context/agent-tasks/format.md` § "`claim`"); con CLIs viejos no hay dos agentes, pero esa
  identidad no sirve.
- Casos sin estado o compartidos aplazados por decisión del usuario: configuración de solo lectura,
  contenedor sin estado, dir de notas en red, dos usuarios del sistema sobre el mismo dir.
- **El móvil** (`yagoid/noteflow-mobile`) tiene el motor nuevo desde `ca61aa9`: fusión por ítems
  (`sectionMerge`/`anchorMerge` literales; su `mergeDifferential.test.ts` comprueba que su
  `mergeSectionText` da lo mismo que la de la app) en Cloud y GitHub; en GitHub fusiona fichero a fichero en
  vez de la copia de nota entera (con base por sha; sin base, copia solo si la fusión perdería un campo
  local); `note.md` campo a campo; `keepAliveSections` y marcas `revived` persistidas; subidas retenidas;
  borra la sección antes que el `note.md` que la quita; no borra ni resube secciones en claro junto a un
  cifrado hecho en otro dispositivo; y alinea `agent.md` tras cada fusión (paso 3b). Las bases compartidas
  por disco no le aplican (no tiene un CLI al lado). Móviles anteriores a `ca61aa9` siguen con el motor
  viejo (fusión por líneas, copia de nota entera en GitHub, `note.md` antes que el borrado del fichero).
- No probado: la app Electron real con procesos reales del CLI y el lock ocupado (los tests lo simulan en
  el mismo proceso), ni una prueba real de este modelo completo con la cuenta de pruebas.

## Pruebas: el arnés de sync (`tests/sync/`)

- **Qué es:** procesos simulados con su disco, reloj y red (compuertas y fallos por petición, cortes de
  disco), GitHub y Cloud simulados, un PC = el motor real de la app + el CLI real por `main()` sobre el
  mismo disco, y dos modelos del móvil: `MobileNew` (`harness/mobileNew.ts`, el móvil de hoy, con el motor
  del escritorio; **por defecto**) y `Mobile` (`harness/mobile.ts`, el motor viejo, solo donde un test pide
  `phone: 'old'` para reproducir un móvil sin actualizar y su orden de escrituras). Las firmas de marcas o
  copias de conflicto que deja el móvil acaban en `phone-new` o `phone-old`.
- **Oráculo:** tras cada secuencia comprueba que nada que nadie borró a propósito se pierde, que no hay
  resurrecciones, duplicados, secciones sin listar, «Synced» falsos ni pendientes en reposo, y que GitHub y
  Cloud acaban igual.
- **`MobileNew` es un modelo propio y pequeño del diseño, no el código del móvil**, y se queda corto
  respecto a lo portado: no tiene `keepAliveSections` ni marcas `revived`, ni el paso 3b
  (`agentDocWithLineStates`). Una firma `phone-new` en torno a borrados de sección o a `agent.md` puede ser
  un límite del modelo; antes de darla por fallo del móvil real, contrástala con su código.
- **Corto** (con `npm test`): casos fijos (`cases.test.ts`, `fullCases.test.ts` con su `KNOWN`: al
  arreglarse uno su test falla hasta poner `[]`), semillas fijadas, procesos reales del CLI
  (`cliProcesses.test.ts`, contra un servidor local), coste del pull (`pullCost.test.ts`), almacén de bases
  (`baseStore.test.ts`, `sharedBases*.test.ts`, también con estados reales de versiones anteriores).
- **Largo:** `npm run test:sync:long -- --seeds N --from S --jobs 8 [--gen classic|full]
  [--phone new|old|mix|none] [--strict]` (`scripts/sync-fuzz.cjs`; informe en el temporal; `--phone` por
  defecto `new`, `mix` = viejo y nuevo a medias por semilla). `--strict` falla también con una diferencia
  entre GitHub y Cloud.

## Límites conocidos

Lo que la auditoría del sync midió y **decidió no arreglar**. Criterio: se arregla lo real que es viable
que ocurra en el uso normal (1–2 PCs, agentes con el CLI en el mismo PC, móvil, GitHub o Cloud); lo que
queda necesita coincidencias de milisegundos, perder el estado de sync o choques concurrentes poco
frecuentes. Cada caso está fijado como test en `tests/sync/clasif-c{1,2,3}.test.ts` con su firma: si un
cambio lo arregla, el test lo dice.

### Pueden perder un cambio o duplicar una línea (viabilidad baja)

- **Fusión sin base tras perder el estado de sync (Cloud).** Se funde a dos vías y la copia vieja local de
  líneas que solo cambió otro dispositivo puede ganar: marcadores, casillas, orden, tablas o un claim de
  agente. GitHub recupera la base del blob y lo hace mejor. Los dos conservan el texto.
- **Mover una línea en un lado y escribir en ella en el otro.** Quedan dos copias sin marcas (el
  «duplicado silencioso» del emparejado por posición).
- **Editar una línea que en el remoto ya está dentro de un bloque ⚠️.** Puede quedar un bloque dentro de
  otro.
- **Un `task dismiss` retenido mientras otro dispositivo termina y reempieza otra tarea de la sección
  (GitHub).** La app sube luego la tarea en `review` encima del claim nuevo.
- **Renombrar un grupo justo entre que `noteflow pull` escribe `groups.json` y guarda sus bases.** El nombre
  nuevo queda solo en la copia de seguridad.

### Estructura a medias (viabilidad baja; el texto se conserva)

- **Un borrado de nota que pierde contra una edición** puede dejar a medias el cambio de estructura propio:
  una sección listada sin fichero, o un fichero sin listar.
- **Un comando del CLI en vuelo mientras el mismo PC borra la nota o la sección.** Puede quedar media nota.
- **El borrado de nota del CLI de Cloud** no repone las secciones si `note.md` vuelve a mitad (la app y el
  CLI de GitHub sí).
- **GitHub: la nota borrada vuelve** en casos de borrado a medias por la red, dos escrituras del CLI a la
  vez o un listado atrasado. También si un `note.md` que solo cambió de fecha compite con el borrado (Cloud
  lo hace bien).

### Cifrado

- **La estructura cede ante el cifrado** (`.agents/context/sync.md` § "La edición gana al borrado", regla 7).
  Un renombre o un cambio de orden hecho en otro dispositivo mientras se cifra se pierde sin aviso. Las
  secciones en claro editadas o creadas durante el cruce van a una «copia sin cifrar», con el nombre de la
  sección si quien cifra la leyó antes de subir el cifrado; si no, «Note».
- **Quien cifra lee las secciones nuevas de allí antes de subir el cifrado.** En dos casos, si otro
  dispositivo borra esa sección justo después de llegar el cifrado, su texto puede perderse (viabilidad
  baja):
  - **Falla esa lectura por red.** El cifrado sube igual y la sección solo se recupera en el pull
    siguiente. En GitHub, `getRemoteFile` se traga el error; en Cloud, la lectura devuelve `[]`.
  - **Se pierde la respuesta de la subida cifrada.** Lo leído se descarta.
- **GitHub: `noteflow push` deshace un cifrado de la app que aún no ha subido** si el `note.md` remoto
  cambió, aunque solo sea el título. Escribe en disco la versión en claro y manda el cifrado a una copia de
  conflicto. El guardián de `noteflow pull` no cubre `push`. Cloud no lo hace. No se pierde texto, pero la
  nota queda en claro hasta que se vuelve a cifrar. Viabilidad media-baja: hace falta un `noteflow push`
  justo en la ventana entre cifrar y subir.
- **Móvil sin actualizar:** si el cifrado le llega antes que su propio `note.md`, un móvil anterior a
  `ca61aa9` puede borrar del remoto una sección suya ya subida antes de que quien cifra la recupere.

### Tareas de agentes y mensajes del CLI (cosmético o de contabilidad)

- **`report` y `ask` concurrentes en el mismo PC sobre la misma tarea:** uno de los dos puede pisar al otro.
- **Un `task start` rechazado** sobre una línea que ya estaba `running` sin bloque.
- **El CLI dice «Synced» en casos en los que lo suyo llega más tarde** con la subida de la app, o en los que
  la sección se borró mientras el comando esperaba.
- **Un `section delete` rechazado** deja un pendiente rancio que se limpia con `pull`+`push`.
- **CLI de Cloud:** tras un borrado de nota rechazado, vuelve a subir ficheros sin cambios (versiones de
  más).
- **Lo que la app deja pendiente** solo lo termina `noteflow push`. Una nota con un borrado pendiente de la
  app queda oculta en el CLI hasta abrir la app.

### Móvil

Los fallos que solo daba el motor viejo del móvil quedan para móviles anteriores a `ca61aa9`
(§ "Lo que queda sin cubrir"). El arnés modela por defecto el móvil de hoy (`MobileNew`), con los límites
de § "Pruebas: el arnés de sync".

### Medida

Campaña de 10.000 semillas, generador `full`: violan algún invariante el 0,7–1,4 % de las secuencias según
backend y móvil; la mayoría son choques reales en los que el sistema conserva los dos lados, pero el
oráculo exige más. Lo que solo convergía con `pull`+`push` manual quedó en 19–43 secuencias por variante.
No todas las firmas están clasificadas. Para medirlo de nuevo: `npm run test:sync:long -- --gen full
--phone none|new` (§ "Pruebas: el arnés de sync").
