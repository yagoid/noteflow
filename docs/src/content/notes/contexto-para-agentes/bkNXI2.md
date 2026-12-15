# Cómo usar esta nota

**Última investigación incorporada: 2026-12-10** (detalle y registro en la sección Investigación).

## Qué es

Un plan reutilizable para montar o mejorar, en cualquier proyecto de software, el sistema de ficheros que da instrucciones y contexto a los agentes de IA: el fichero raíz (AGENTS.md, CLAUDE.md), los documentos a demanda, las skills, los roles de subagentes, la memoria y las comprobaciones automáticas que lo sostienen.

Vale para proyectos con un agente o con varios. El núcleo es neutro; lo específico de Claude Code y de Codex va señalado, porque es lo que antes caduca.

**Esta nota es una plantilla: no se trabaja sobre ella.** Para cada proyecto se crea un duplicado, y las casillas, las anotaciones y las tablas se rellenan ahí. Así el original está siempre limpio, no hay que vaciar nada al acabar y puedes llevar varios proyectos a la vez.

## Crear la copia del proyecto

- **En la app:** clic derecho sobre la nota, «Duplicar nota», y ponle de título «Contexto para agentes — » y el nombre del proyecto.
- **Un agente, con el CLI de NoteFlow:** no hay un comando para duplicar. Crea la copia sección a sección, en el mismo orden y con los mismos nombres: `noteflow path` da el fichero de cada sección del original y `noteflow add --file <fichero> --title "<título de la copia>" --section "<sección>" --create` la escribe en la copia.
- **Sin NoteFlow:** la copia es el fichero que guardes en local, con el nombre del proyecto.

## Mapa de la nota

| Sección | Para qué | Cuándo leerla |
|---|---|---|
| Cómo usar | Elegir ruta, interpretar el plan, reglas de trabajo | Siempre, primero |
| Principios | Qué funciona y por qué, límites de cada herramienta, presupuestos | Siempre, antes de ejecutar un plan |
| Desde cero | Plan por fases para un proyecto sin contexto para agentes | Si eliges esa ruta |
| Mejorar lo existente | Auditoría y plan por bloques para un proyecto que ya tiene ficheros | Si eliges esa ruta |
| Pruebas | Validador, escenarios simulados y medidas | Al terminar cualquiera de los dos planes |
| Investigación | Protocolo para buscar novedades, fuentes y registro | Si la fecha de arriba es antigua, o al actualizar la nota |

## Si eres un agente y te piden aplicar esta nota

1. Lee esta sección y Principios enteras.
2. Mira la fecha de la última investigación. Si han pasado más de 60 días, o desde entonces ha salido una versión nueva del modelo o de la herramienta con la que trabajas, sigue antes el protocolo de la sección Investigación. Los límites y las recomendaciones de los proveedores cambian con cada versión, y una instrucción desfasada se obedece igual que una correcta.
3. Elige la ruta:
   - El proyecto no tiene fichero raíz ni documentación para agentes, o solo uno generado automáticamente que nadie ha revisado: Desde cero.
   - Ya tiene ficheros de instrucciones en uso: Mejorar lo existente.
   - Si dudas: Mejorar lo existente, que empieza midiendo.
4. Busca la copia de este proyecto («Contexto para agentes — » y su nombre). Si ya existe, sigue en ella por donde quedó. Si no, créala como indica «Crear la copia del proyecto». Si ya estás leyendo la copia, sigue aquí mismo.
5. Comprueba que estás en la copia y escribe el nombre del proyecto en la línea «Proyecto en curso» de la sección elegida. Desde aquí, todo lo que marques o anotes va en la copia; en el original no se marca ninguna casilla.
6. Ejecuta los pasos en orden. Marca cada casilla solo cuando se cumpla su «Hecho cuando». Si un paso no aplica al proyecto, márcalo y añade debajo una línea «No aplica: motivo».
7. Termina con la sección Pruebas de la copia. Un plan sin pruebas no está terminado.
8. Entrega el informe final (abajo).
9. Al terminar no hay que desmarcar ni vaciar nada: la copia queda como registro de lo que se hizo en ese proyecto. El usuario decide si la conserva, la archiva o la borra.

## Cómo interpretar el plan

**Etiquetas de respaldo.** Cada principio lleva una:
- **[M]** medido: estudio o evaluación con cifras. Casi todos son prepublicaciones o evaluaciones de un proveedor.
- **[P]** documentación de proveedor: lo que la herramienta dice de sí misma.
- **[O]** opinión de practicantes.
- **[I]** inferencia de quien escribió la nota.

Si dos indicaciones chocan, pesa más la mejor respaldada. Y lo que compruebes hoy en la documentación de la herramienta gana a lo que esta nota diga de esa herramienta.

**Límites y presupuestos no son lo mismo.** Un límite duro lo impone la herramienta (corta, trunca o rechaza). Un presupuesto es un objetivo recomendado que deja margen. Los dos están en Principios.

**Adapta al tamaño del proyecto.** Un proyecto pequeño puede necesitar solo un fichero raíz de 40 líneas y un comando de verificación. No crees documentos, skills ni roles vacíos para completar la estructura: cada fichero cuesta contexto y mantenimiento.

**El plan dice qué conseguir, no cómo llamarlo.** Los nombres de carpetas y scripts son orientativos. Respeta las convenciones que el proyecto ya tenga.

**Las casillas son tareas de NoteFlow.** El usuario puede encargarte una concreta desde la app, en la copia del proyecto. Si una línea lleva un marcador de tarea de agente, su estado se cambia solo con los comandos de tareas del CLI, no a mano.

## Reglas de trabajo

- Trabaja en una rama propia (y en un worktree propio si hay otros agentes activos). No hagas push ni fusiones sin que el usuario lo pida.
- Antes de apoyarte en un mecanismo de una herramienta (reglas por ruta, hooks, límites), compruébalo en su documentación vigente.
- Podar no es borrar a ciegas: lo que se deduce del código se recorta; los invariantes, las trampas y las decisiones cuyo motivo no está en el código se conservan. Ante la duda, conserva.
- No borres nada que no esté en git (por ejemplo, entradas de memoria) sin copiarlo antes a un sitio seguro.
- No cambies permisos, reglas de denegación ni configuración de seguridad por tu cuenta: déjalos propuestos en el informe.
- Las decisiones del propietario (idioma, política de commits, qué se versiona) se preguntan al empezar. Las dudas menores se deciden, se anotan y se sigue.

## Informe final

En la respuesta al usuario, sin crear ficheros extra:

1. Qué se hizo, qué no y por qué, paso a paso o bloque a bloque.
2. Medidas antes y después.
3. Resultado de las pruebas, incluidas las que fallaron o hubo que repetir.
4. Decisiones que tomaste por tu cuenta.
5. Lo que queda para el propietario.

## Mantener esta nota

- Las mejoras del plan van en el original, no en las copias: así las heredan los proyectos siguientes. Si hay que actualizar la investigación, hazlo antes de crear la copia.
- La investigación nueva se registra en la sección Investigación y actualiza la fecha de arriba. Un cambio de redacción sin investigación no la toca.
- Cada sección debe caber en una lectura: si alguna pasa de unas 200 líneas, pártela o pódala.
- Si la experiencia en un proyecto contradice un paso, corrige el paso y anota el motivo en el registro de Investigación.