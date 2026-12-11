# Desde cero

Plan para un proyecto que no tiene contexto para agentes, o solo un fichero generado que nadie ha revisado. Lee antes Cómo usar y Principios.

**Proyecto en curso:** —

El orden importa: las comprobaciones van antes que la prosa, porque cada regla que pasa a ser un test es una línea que no hay que escribir ni mantener. Empieza pequeño; las fases 3 y 4 solo se hacen si el proyecto las necesita.

## Fase 0 · Preparar

- [ ] Averigua qué herramientas de agente se usan en el proyecto y comprueba en su documentación vigente los límites y mecanismos de la sección Principios que vayas a usar.
  - Hecho cuando: tienes la lista de herramientas y cada límite confirmado o corregido.
- [ ] Recorre el proyecto y anota solo lo que un agente no podría deducir: comandos exactos de compilación, tests y lint; pasos manuales obligatorios; trampas de entorno; convenciones que se apartan de lo habitual; zonas donde un error pierde datos o rompe a los usuarios.
  - Hecho cuando: la lista es corta y de cada entrada puedes decir qué error evitaría.
- [ ] Pregunta al propietario lo que no está en el repositorio: idioma de la documentación y de las respuestas, política de commits y de push, qué necesita su aprobación, qué zonas considera delicadas y si trabajarán varios agentes a la vez.
  - Hecho cuando: cada respuesta está anotada para llevarla al fichero raíz.

## Fase 1 · Comprobaciones antes que prosa

- [ ] Asegura que existe un único comando de verificación (tests, más lint y compilación si existen) y que la CI lo ejecuta.
  - Hecho cuando: el comando pasa en local y hay un workflow que lo corre en cada cambio.
- [ ] Recorre la lista de la fase 0 y convierte en comprobación cada regla que una máquina pueda verificar (un test, una regla de lint, un paso de CI). El mensaje de error dice cómo arreglarlo.
  - Hecho cuando: esas reglas necesitan como mucho una línea en el fichero raíz con el comando.

## Fase 2 · Fichero raíz

- [ ] Escribe AGENTS.md con: qué es el proyecto en dos líneas; comandos exactos; las reglas no derivables, cada una con su motivo; las zonas delicadas; la política de commits y cuándo preguntar; y el mapa de documentos, aunque esté vacío.
  - Hecho cuando: no pasa de 200 líneas (en un proyecto nuevo lo normal son 30 a 80) y cada línea supera la prueba «si la quito, ¿el agente se equivocaría?».
- [ ] Revísalo contra los principios de redacción: sin árbol de directorios, sin lista de dependencias, sin resumen de arquitectura, sin mayúsculas de énfasis, y «nunca» solo en invariantes reales.
  - Hecho cuando: no queda ninguna de esas cosas.
- [ ] Si se usa Claude Code, crea CLAUDE.md con una sola línea que importe AGENTS.md.
  - Hecho cuando: una sesión nueva de cada herramienta carga las mismas instrucciones.

## Fase 3 · Contexto a demanda (solo si hace falta)

- [ ] Crea un documento hoja por cada subsistema que tenga conocimiento que no se ve en el código: invariantes, trampas, formatos de datos, decisiones con su motivo. Un tema por fichero. No crees documentos vacíos por completar la estructura.
  - Hecho cuando: cada hoja cabe en su presupuesto y no repite lo que el código ya dice.
- [ ] Añade cada hoja al mapa del fichero raíz con un disparador observable («al editar bajo tal carpeta…», «al tocar el formato de…»).
  - Hecho cuando: ninguna hoja queda fuera del mapa y ninguna entrada del mapa apunta a algo que no existe.
- [ ] Para las zonas delicadas, pon sus invariantes en reglas por ruta (o en ficheros anidados, según la herramienta) para que se carguen solas al tocarlas.
  - Hecho cuando: al editar un fichero de la zona, la regla aparece sin que nadie la pida. Compruébalo.
- [ ] Convierte cada procedimiento repetible (publicar una versión, migrar datos, cerrar una funcionalidad) en una skill con una descripción que diga cuándo usarla, y deja su disparador en el fichero raíz.
  - Hecho cuando: cada skill cabe en su presupuesto y el raíz dice cuándo invocarla.
- [ ] Decide dónde se anotan las decisiones de diseño: un registro breve, uno por decisión, con fecha y motivo. La historia no se mezcla con la descripción del estado actual.
  - Hecho cuando: el sitio existe y está en el mapa.

## Fase 4 · Roles (solo si trabajan varios agentes)

- [ ] Decide si hacen falta subagentes. Merecen la pena para lectura en paralelo y para una revisión independiente; no para repartir la escritura de código acoplado.
  - Hecho cuando: hay una decisión anotada, también si es «no».
- [ ] Define los roles en una carpeta canónica. El revisor es el rol recomendado (principio 21), con herramientas de solo lectura; un implementador si el flujo lo usa; como mucho, un ejecutor barato de la suite. No añadas más roles sin un fallo repetido que lo pida. Cada rol dice solo su alcance, sus herramientas, cómo verifica y qué devuelve.
  - Hecho cuando: ningún rol repite reglas del fichero raíz y cada uno cabe en su presupuesto.
- [ ] Escribe en el fichero raíz cuándo se lanza el revisor (según el riesgo: zonas delicadas, cambios amplios, verificación no concluyente) y qué lleva un encargo: objetivo, alcance, qué está descartado y qué devolver con evidencia.
  - Hecho cuando: un agente nuevo sabría cuándo delegar y cómo redactar el encargo.
- [ ] Fija cómo conviven las sesiones en paralelo: un worktree por escritor, o un árbol compartido con reparto de ficheros, sin git destructivo y sin atribuirse cambios ajenos.
  - Hecho cuando: la regla está en el fichero raíz, no en la memoria de una persona.
- [ ] Cablea los roles en cada herramienta desde la fuente canónica (enlace, importación o envoltorio) y añade una comprobación de que no divergen.
  - Hecho cuando: cambiar el rol canónico cambia lo que recibe cada herramienta, o la comprobación falla.
- [ ] Opcional, con el visto bueno del propietario: impón por hook el alcance de los roles de solo lectura (revisor, ejecutor de la suite). Lista blanca de comandos de lectura y verificación; se deniega todo lo demás y cualquier edición, y el hook falla cerrado si falta el script. La lista vive en el script, con su test, no en la prosa del rol.
  - Hecho cuando: el agente real recibe la denegación al intentar un comando prohibido (ver Pruebas), o hay una decisión anotada de no hacerlo.

## Fase 5 · Que se mantenga solo

- [ ] Crea el validador de documentación descrito en Pruebas y engánchalo al comando de verificación y a la CI.
  - Hecho cuando: una infracción introducida a propósito hace fallar la verificación.
- [ ] Escribe la guía de autoría (60 líneas como mucho): qué se documenta y qué no, dónde va cada tipo de contenido, presupuestos, cómo partir un fichero que se llena, cómo retirar lo obsoleto y cuándo entra una regla nueva. Cárgala por ruta sobre los ficheros de documentación y enlázala desde el raíz.
  - Hecho cuando: un agente que edita documentación la recibe sin pedirla.
- [ ] Pon el mandato de documentar en el fichero raíz o en los roles: solo invariantes, trampas y decisiones que no se ven en el código, y retirar lo que el cambio deja obsoleto.
  - Hecho cuando: ninguna instrucción obliga a documentar sin obligar también a podar.
- [ ] Fija la política de memoria: solo lo que no se deriva del código ni de git; lo compartible va al repositorio.
  - Hecho cuando: está escrita en la guía de autoría.

## Fase 6 · Probar

- [ ] Ejecuta la sección Pruebas completa.
  - Hecho cuando: sus casillas están marcadas y el informe final incluye los resultados.