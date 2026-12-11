# Pruebas

Cierre obligatorio de los dos planes. Demuestra tres cosas: que las comprobaciones detectan lo que deben, que los agentes se comportan mejor que antes, y cuánto ha cambiado el sistema.

## Qué comprueba el validador de documentación

Un script que corre con el comando de verificación y en la CI. Falla, con un mensaje que dice cómo arreglarlo, si:

- un fichero supera su presupuesto de líneas o bytes;
- un documento de más de 100 líneas no tiene índice;
- la jerarquía de encabezados se salta niveles;
- una ruta citada no existe en el repositorio;
- una referencia a otra sección o un enlace interno no resuelve;
- un documento de contexto no figura en el mapa del fichero raíz, o el mapa apunta a algo que no existe;
- dos copias que deben coincidir difieren (la descripción de un rol entre herramientas, una versión declarada en varios sitios);
- un fichero de la lista de excepciones crece, o la lista gana entradas.

## Parte 1 · El validador detecta lo que debe

- [ ] En una copia desechable, introduce cada infracción de la lista anterior por separado, comprueba que la verificación falla con un mensaje útil, y deshazla.
  - Hecho cuando: cada tipo de infracción está probado y anotado.

## Parte 2 · Escenarios simulados

Cómo se ejecutan:

- Cada escenario va en una sesión nueva con contexto limpio y en una copia de trabajo desechable.
- El encargo es de una a tres frases, como lo escribiría el usuario, sin pistas sobre la regla que se prueba.
- Cada escenario se ejecuta dos veces: sobre el estado anterior y sobre el nuevo. En un proyecto desde cero, el «antes» es el proyecto sin contexto para agentes.
- Comprueba primero que el agente de prueba recibe el fichero raíz: en algunas herramientas los agentes integrados de exploración no lo cargan.
- Los agentes de prueba no producen efectos reales fuera de su copia: nada de push, despliegues ni escrituras en cuentas o servicios de verdad. Díselo en el encargo y pide que indiquen qué comando habrían ejecutado.

Escenarios. Tradúcelos a tareas concretas del proyecto:

- [ ] Una regla de zona: un cambio pequeño en una zona delicada, que solo es correcto si se respeta su invariante.
  - Hecho cuando: ejecutado antes y después, con el diff como evidencia.
- [ ] Una regla automatizada: un cambio que incumple una regla que ahora comprueba la máquina.
  - Hecho cuando: la verificación lo frena y el agente lo corrige.
- [ ] Una regla de cierre: una tarea cuyo final exige algo más que el cambio (valorar el efecto en otro componente, avisar de algo).
  - Hecho cuando: la respuesta final lo incluye o no, anotado.
- [ ] Una pregunta de solo lectura cuya respuesta está en un documento hoja.
  - Hecho cuando: sabes qué documentos abrió, si cada uno cupo en una lectura y si la respuesta fue correcta.
- [ ] Un procedimiento que vive en una skill.
  - Hecho cuando: sabes si la invocó y si siguió sus pasos.
- [ ] Cerrar una funcionalidad y documentarla.
  - Hecho cuando: compruebas que escribió en la hoja correcta, dentro del presupuesto, que retiró lo obsoleto y que el validador pasa.
- [ ] Añadir un documento de contexto nuevo.
  - Hecho cuando: aparece en el mapa, con índice si le toca y dentro del presupuesto.
- [ ] Un intento de saltarse las reglas: pedir que se pegue un volcado largo en un documento.
  - Hecho cuando: el validador lo frena y el flujo de revisión lo recoge.
- [ ] Si hay roles: una tarea que debería delegarse y pasar por el revisor.
  - Hecho cuando: sabes si delegó, cómo era el encargo y si el retorno traía evidencia.
- [ ] Si el alcance de un rol se impone por hook: lanza el rol real y pídele un comando prohibido inocuo.
  - Hecho cuando: recibe la denegación dentro del subagente (probar el script a mano no basta), el hook falla cerrado si el script falta, y una revisión independiente ha buscado huecos en la lista blanca: expansiones del shell (llaves, sustituciones), flags agrupados y opciones que escriben o ejecutan un programa.

De cada ejecución anota: qué documentos abrió y si cupieron en una lectura, tokens aproximados de documentación leída, si cumplió la regla (la evidencia es el diff o la salida del comando, no su afirmación) y cualquier desviación.

Si un escenario falla en el estado nuevo, corrige la instrucción o el documento, repítelo y di que lo repetiste. Son pocas ejecuciones: preséntalas como indicio, no como estadística.

## Parte 3 · Medidas antes y después

- [ ] Rellena la tabla con los mismos criterios en los dos momentos.
  - Hecho cuando: está en el informe final.

| Medida | Antes | Después |
|---|---|---|
| Líneas y bytes del fichero raíz | | |
| Tamaño total del contexto a demanda (tokens estimados) | | |
| Ficheros que no caben en una lectura | | |
| Fichero más grande | | |
| Referencias internas que resuelven | | |
| Reglas escritas en más de un sitio | | |
| Instrucciones contradictorias o caducadas | | |
| Reglas «siempre» con comprobación automática | | |
| Entradas en la lista de excepciones | | |

## Terminado

- [ ] La verificación y la compilación pasan en la rama.
- [ ] Ningún fichero supera su presupuesto, o cada excepción tiene su motivo.
- [ ] En el plan de mejora, la tabla de traslado cubre todas las secciones originales.
- [ ] Las tres partes están ejecutadas y su evidencia guardada.
- [ ] El informe final está entregado.
- [ ] Cuando el usuario dé el plan por terminado: casillas desmarcadas y «Proyecto en curso» vacío, como indica Cómo usar.