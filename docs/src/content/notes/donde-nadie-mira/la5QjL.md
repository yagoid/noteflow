# Donde nadie mira

Una skill para que un agente de IA piense distinto al resto: que entienda un sistema por dentro mejor que quienes lo usan a diario y encuentre, con las reglas que existen, la oportunidad que nadie con el mismo objetivo ha visto.

## Qué es

Un fichero de instrucciones (un `SKILL.md`) que el agente carga cuando le pides algo así. No le da datos ni herramientas: le cambia la forma de mirar. En vez de resumir lo que ya cuenta todo el mundo, va a las normas, a la documentación, al código y al historial de cambios del propio sistema, comprueba lo que puede por sí mismo y vuelve con lo que ha encontrado y con las pruebas.

El sistema puede ser cualquier cosa con reglas y lógica propia: una plataforma, una API, un código, un mercado, una norma, una organización, un problema técnico atascado.

El texto entero está en la sección La skill. De dónde viene y con qué lo contrasté, en De dónde sale.

## Cuándo usarla

- Cuando la respuesta obvia ya la ha probado todo el mundo, o no basta.
- Cuando necesitas saber cómo funciona algo por dentro antes de decidir.
- Cuando un problema lleva tiempo atascado y las soluciones de siempre no sirven.
- Cuando buscas un hueco, una ventaja o un ángulo que otros no hayan visto.

No es para tareas corrientes. Si lo que necesitas es que el agente haga algo que ya sabes cómo se hace, no te hace falta.

## Cómo instalarla

1. Copia el bloque de la sección La skill.
2. Guárdalo en un fichero llamado `SKILL.md` dentro de una carpeta `donde-nadie-mira`:
   - En Claude Code, para todos tus proyectos: `~/.claude/skills/donde-nadie-mira/SKILL.md`.
   - En Claude Code, para un solo proyecto: la misma ruta sin `~/`, dentro de la carpeta del proyecto.
   - En otro agente que use skills: la carpeta de skills que indique su documentación.
3. Abre una sesión nueva para que el agente la vea.

Si tu agente no usa skills, pega el texto como primer mensaje y escribe debajo el sistema y el objetivo.

También puedes pedirle al agente que la instale él: el prompt está en la tarjeta del final de esta página.

## Cómo pedírselo

Dile el sistema y lo que quieres conseguir. Cuanto más concreto sea el objetivo, mejor.

- «Usa donde-nadie-mira con la tienda de extensiones de VS Code. Quiero que mi extensión llegue a gente que hoy no la encuentra.»
- «Llevamos un mes con esta cola de trabajos atascada. Métete en cómo decide el planificador qué ejecuta y busca lo que no hemos mirado.»
- «Estudia las bases de esta convocatoria de ayudas y dime por dónde encaja un proyecto como el nuestro.»

En Claude Code también vale `/donde-nadie-mira` seguido del encargo.

## Qué esperar

Un informe con tres partes:

1. Cómo funciona el sistema por dentro, en lo que importa para tu objetivo, con la fuente de cada afirmación.
2. Las oportunidades, de la más a la menos prometedora. De cada una: el mecanismo, por qué casi nadie la aprovecha, qué ganarías, cómo probarla en una semana y con poco coste, quién tendría que hacerlo, el riesgo y cómo saber si ha funcionado.
3. Lo que parecía una oportunidad y no lo es, con el motivo.

Tarda más que una búsqueda normal, porque lee fuentes largas y comprueba cosas. Y a veces la respuesta es que no hay nada: la skill le pide al agente que lo diga antes que inventarse una joya.

## Límites

- El agente solo investiga y propone. No envía, publica, registra ni contacta nada ni a nadie. Actuar lo decides tú.
- Lo que encuentre puede durar poco: las reglas cambian. Lee la fecha de cada fuente y prueba pronto.