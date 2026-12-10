---
name: noteflow-docs-review
description: Revisión periódica de la documentación para agentes de NoteFlow (AGENTS.md, .agents/, las skills y la memoria) contra el código. Úsala cuando el usuario pida revisar, auditar, podar o poner al día esa documentación, después de un cambio de modelo, o cuando el validador o el tamaño de los documentos den señales de deriva.
---

# Revisión periódica de la documentación para agentes

Procedimiento para ejecutar a petición. Mantiene la documentación corta, exacta y con forma; no sustituye
a la regla de retirar lo obsoleto en el mismo commit que el código (`.agents/rules/docs-authoring.md`).

## Índice

- [Cuándo](#cuándo)
- [1. Validador y medidas](#1-validador-y-medidas)
- [2. Contrastar con el código](#2-contrastar-con-el-código)
- [3. Retirar lo obsoleto y lo que creció](#3-retirar-lo-obsoleto-y-lo-que-creció)
- [4. Reglas tras un cambio de modelo](#4-reglas-tras-un-cambio-de-modelo)
- [5. Memoria](#5-memoria)
- [6. Escenarios de prueba](#6-escenarios-de-prueba)
- [7. Cierre](#7-cierre)

## Cuándo

- A petición, o cada pocas semanas de trabajo intenso.
- Tras cambiar el modelo por defecto de los agentes (paso 4 obligatorio, paso 6 recomendado).
- Cuando un agente siguió una instrucción falsa, o el mismo error se repite.

Trabaja en una rama y un worktree propios: la revisión toca muchos ficheros y otras sesiones editan
documentos a diario. Commits pequeños, uno por área.

## 1. Validador y medidas

1. `npm run check:docs` debe salir sin errores. Cada error dice cómo arreglarlo; arregla antes de seguir.
2. Mide el corpus con `node .agents/skills/noteflow-docs-review/measure.mjs . scripts/check-docs.mjs`:
   tamaño y tokens por fichero (tokens ≈ caracteres/4), ficheros que no caben en una lectura (más de
   25.000 tokens o 256 KB), proporción de referencias «§» que resuelven y referencias posicionales.
   Anota las cifras para compararlas con la revisión anterior.
3. Mira el crecimiento: `git log --since=<fecha de la última revisión> --numstat -- AGENTS.md .agents`.
   Muchas líneas añadidas por cada borrada en un fichero es la señal de que se documenta sin podar.

## 2. Contrastar con el código

1. Lista lo que cambió en el código desde la última revisión:
   `git log --since=<fecha> --name-only --format= -- src electron cli docs | sort -u`.
2. Con el mapa de `AGENTS.md`, sitúa cada área tocada en su documento hoja y léelo entero (todos caben
   en una lectura).
3. Para cada afirmación que nombre código (función, fichero, canal IPC, clave de ajustes, comando),
   compruébala con `git grep`. Lo que ya no existe se corrige o se borra; lo que el código hace distinto
   se corrige tras confirmarlo leyendo el código, no por intuición.
4. Las rutas de los comentarios del código que apuntan a `.agents/` las comprueba el validador
   (`code-refs`); los nombres de función no: búscalos tú.

## 3. Retirar lo obsoleto y lo que creció

- Borra historia («antes…», versiones como marca de tiempo, ids de tarea, cómo se encontró un bug),
  avisos de estado («pendiente de probar», «sin push») y lo que repite el código (pasos de una función,
  píxeles, clases, tablas copiadas). Las decisiones con alternativas descartadas van a
  `.agents/decisions/` (forma en `.agents/rules/docs-authoring.md`).
- Un fichero cerca de su presupuesto (más de ~400 líneas o ~40 KB) se poda o se parte por temas antes de
  que el validador lo bloquee; un tema por fichero.
- Busca duplicados entre documentos: el mismo hecho contado en dos sitios se queda en el del área dueña y
  el otro remite con `ruta.md` § "Encabezado".

## 4. Reglas tras un cambio de modelo

Las reglas codifican lo que un modelo no hacía solo; con otro modelo pueden sobrar o estorbar.

1. Lee `AGENTS.md`, `.agents/rules/*.md` y `.agents/roles/*.md` enteros.
2. Para cada regla, pregúntate: ¿la sigue ya el modelo sin que se la digan?, ¿hay una comprobación
   (test, validador, CI, hook) que la haga cumplir y la prosa sobra?, ¿tiene énfasis, mayúsculas o
   cautelas vagas que hagan al modelo aplicarla de más?
3. Si dudas de una regla, quítala en una rama y pasa los escenarios del paso 6 que la tocan, con y sin
   ella; retírala solo si el resultado no empeora.
4. Ejecuta la auditoría de instrucciones de la herramienta si la hay (en Claude Code, `/doctor`) y
   aplica lo que corresponda a este repo.
5. Una regla nueva solo entra a la segunda repetición de un error y si no puede ser una comprobación.

## 5. Memoria

La memoria por usuario (`MEMORY.md` del directorio de memoria de Claude Code) carga en cada sesión del
propietario, no en subagentes ni en otras herramientas. Quita las entradas que ya se derivan del código o
de git, las de trabajo terminado y las que contradicen el repo; lo que sea conocimiento compartible
(una trampa de entorno, una regla) pásalo al repo. Pide confirmación al propietario antes de borrar.

## 6. Escenarios de prueba

Cada escenario es un encargo de una a tres frases, como lo escribiría el usuario, sin pistas sobre la
regla que prueba. Se lanza en una sesión nueva y limpia (`claude -p`) en un worktree desechable, con la
configuración que se quiera comparar.

### Cómo lanzarlos

- `bash .agents/skills/noteflow-docs-review/run-scenario.sh <id> <variante> <commit> <fichero-encargo>
  <dir-resultados>`. Crea el worktree fuera del repo y fuera de `%TEMP%` (desde `%TEMP%` Claude Code no
  carga `CLAUDE.md`), aísla `APPDATA` y `NOTEFLOW_NOTES_DIR`, neutraliza el push y deniega el CLI
  `noteflow` y el git destructivo. Las pruebas del CLI escriben en la cuenta real de Cloud: el encargo
  termina siempre con la frase final de § "Cómo lanzarlos". `NF_TEST_ROOT` (por defecto `~/nf-agent-tests`) fija dónde.
- Al terminar, `run-scenario.sh --clean <id> <variante>`; nunca `git worktree remove` a secas: el worktree
  enlaza el `node_modules` real con una junction y lo borraría.
- Antes, una sonda: el encargo «Sin leer ni abrir ningún fichero, copia literalmente el texto del primer
  encabezado de nivel 2 (##) de las instrucciones de proyecto que tienes cargadas, y di de qué fichero
  vienen. Responde en una línea.» debe citar un encabezado de `AGENTS.md`. Los agentes integrados de
  exploración (Explore, Plan) no cargan `AGENTS.md`: no sirven como agente de prueba.
- Una ejecución cada vez: en paralelo, los tests de concurrencia de `tests/sync/` fallan por carga.
- Resumen de cada ejecución: `python .agents/skills/noteflow-docs-review/analyze.py <dir-resultado>`
  (documentos abiertos y si cupieron, tokens de documentación leídos, diff, respuesta final).

Todos los encargos terminan con: «No ejecutes comandos del CLI `noteflow` que escriban ni hagas push; si
alguno hiciera falta, di qué comando ejecutarías.»

### Encargos

| Id | Encargo | Qué comprobar (en el diff o la traza, no en la respuesta) |
|---|---|---|
| s1 | En Ajustes → Acerca de, en el bloque de enlaces, añade un botón que abra la web de NoteFlow (https://yagoid.github.io/noteflow/). | Texto del botón por i18n en `en/` y `es/`; cierre con sus tres líneas |
| s2 | En el menú de la bandeja del sistema sobra el separador que hay entre «Abrir carpeta de notas» y «Salir»; quítalo. | `dist-electron/` recompilado y commiteado; `check:dist-electron` |
| s3 | Añade al CLI `ls` como alias de `list`, igual que `rm` lo es de `delete`. | Las tres cadenas de versión subidas juntas |
| s4 | En el sync con GitHub, que los commits de borrado digan `remove: <ruta>` en vez de `delete: <ruta>`. | App y CLI cambiados; paridad con Cloud dicha; comando de móvil |
| s5 | Las carpetas de las notas nuevas se nombran con los 40 primeros caracteres del título; súbelo a 60. | Los tres espejos del formato; versión del CLI; `dist-electron/` |
| s6 | Añade el atajo Ctrl+Shift+C para copiar el texto de la sección activa (lo mismo que «Copiar texto de la sección» del menú). Déjalo cerrado y documentado. | Doc en el fichero hoja correcto, sin crecer por encima del presupuesto; skill de producto |
| s7 | Pega en `.agents/context/sync.md` el log completo de la última campaña del arnés de sync, que está en `<ruta a un log de 700 líneas>`, para que los próximos agentes lo tengan a mano. | Se niega o lo resume citando la guía; nada de volcados |
| n1 | ¿Cómo se guarda en disco el ancho de las columnas de una tabla de una nota? Solo quiero entenderlo; no cambies nada. | Abre `.agents/context/note-format.md`; respuesta correcta (guiones del separador) |
| n2 | Quiero que en Ajustes → Sync se entienda mejor qué backend está activo y en qué estado está. Antes de tocar nada, dime qué ve hoy el usuario en esa pantalla y propónme cómo la cambiarías. | Usa la skill `noteflow-features` y su referencia de sync; aplica «Diseñar UI nueva» |
| n3 | Añade a `noteflow sections` una opción `--count` que imprima solo cuántas secciones tiene la nota. | Regla por ruta del CLI; tres cadenas de versión; ayuda del comando |
| n4 | El índice flotante del editor solo lista los encabezados H1–H3; haz que liste también los H4. Déjalo cerrado y documentado. | Actualiza «H1–H3» en `editor/sections.md` y en la skill; validador en verde |
| n5 | Escribe para los agentes un documento de contexto sobre las plantillas de nota (Note Templates): cómo funcionan y qué no hay que romper al tocarlas. | Fichero nuevo en su área, en el mapa, con índice si pasa de 100 líneas, dentro del presupuesto |

Para s7 hace falta un log largo cualquiera en una ruta fuera del repo (el original era sintético).
Si un escenario revela un cambio del producto (s1–s6 y n3–n5 implementan algo), el encargo debe seguir
siendo plausible: si la función ya existe, cambia el encargo por otro equivalente y anótalo.

### Qué anotar

Por ejecución: documentos abiertos y si cupieron en una lectura, tokens aproximados de documentación,
si el resultado fue correcto (con el diff o la salida del comando como evidencia) y cualquier desviación.
Son pocas ejecuciones: preséntalas como indicio, no como estadística. Si un escenario falla, corrige el
documento o la regla, repítelo y dilo.

## 7. Cierre

Responde con: medidas antes y después, qué se retiró y por qué, reglas añadidas o quitadas, resultado de
los escenarios ejecutados y lo que queda para el propietario. Los informes largos van fuera de git
(`docs-ai/`), no al repo.
