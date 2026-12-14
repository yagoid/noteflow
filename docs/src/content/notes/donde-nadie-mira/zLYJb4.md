# De dónde sale

## Un prompt para buscar huecos

Esta skill empezó siendo un prompt. Lo escribí para mandar agentes a estudiar plataformas una por una y buscar por dónde podía llegar mi aplicación a la gente adecuada. Les pedía que no me trajeran lo que ya cuenta cualquier blog, sino que entendieran la plataforma mejor que quien la usa a diario y encontraran lo que nadie había visto.

Con el uso me di cuenta de que lo valioso no era lo que decía de las plataformas. Era la forma de mirar. Esa forma de mirar sirve igual para una API, para un reglamento o para un problema que lleva un mes atascado.

Así que le quité todo lo que hablaba de mi caso y dejé la manera de pensar. Las frases son casi las mismas del prompt original.

## Con qué lo contrasté

Antes de publicarla busqué qué métodos tienen algo detrás, para reforzar el texto con lo que está respaldado y no solo con lo que a mí me había funcionado. Esto es lo que añadí y de dónde viene:

- **Comprobar es contrastar con el sistema, no releer lo que has pensado.** Dos trabajos encuentran que un modelo que se critica a sí mismo no mejora, y a veces empeora; con una comprobación externa sí mejora. [Stechly, Valmeekam y Kambhampati](https://arxiv.org/abs/2402.08115) · [Huang y otros](https://arxiv.org/abs/2310.01798)
- **Buscar lo que tumbaría la idea.** Los modelos tienden a proponer pruebas que confirman su hipótesis. Pedirles contraejemplos sube el acierto del 42 % al 56 % de media en la tarea que midieron. [Failing to Falsify](https://arxiv.org/abs/2604.02485)
- **Escribir primero lo que haría cualquiera y dejarlo fuera.** Las ideas de un modelo se parecen mucho entre sí, y la forma de pedirlas cambia cuánto se parecen. [Meincke, Mollick y Terwiesch](https://arxiv.org/abs/2402.01727) · [Si, Yang y Hashimoto](https://arxiv.org/abs/2409.04109)
- **Ordenar por lo comprobado, no por lo bien que suena.** El segundo de esos trabajos encuentra también que los modelos fallan al evaluar sus propias ideas.
- **Ir a la fuente y no contar dos veces la misma.** El equipo de Anthropic cuenta que sus agentes de investigación preferían páginas hechas para posicionar en buscadores antes que fuentes con autoridad, y que les sirvió empezar ancho y estrechar después. [How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
- **Preguntarse qué dio por supuesto quien escribió la regla.** Es lo que Bruce Schneier llama mentalidad de seguridad: pensar en cómo se puede hacer que algo falle. [The Security Mindset](https://www.schneier.com/blog/archives/2008/03/the_security_mi_1.html)
- **Mirar lo tedioso.** Paul Graham lo llama *schlep blindness*: no vemos las ideas que traen trabajo pesado, y por eso están libres. [Schlep Blindness](https://www.paulgraham.com/schlep.html)
- **Decir cuánto durará la ventana.** Todo canal se gasta con el uso. [The Law of Shitty Clickthroughs](https://andrewchen.com/the-law-of-shitty-clickthroughs/), de Andrew Chen.

Lo que no encontré: nadie independiente que haya medido un prompt como este y pueda decir cuánto mejora. Lo que hay mide piezas sueltas, casi siempre en tareas de laboratorio. Tómalo como lo que es: un texto que a mí me funciona, reforzado con lo que hay publicado.

## Los ejemplos

El de Hawkers estaba en el prompt original y lo cuento como lo conozco.

El de Brawn GP lo añadí para que la skill no pareciera cosa de marketing. En 2009 tres equipos, Brawn entre ellos, montaron un doble difusor que sus rivales consideraban ilegal. El tribunal de apelación de la FIA rechazó las protestas, Brawn ganó los dos títulos y a principios de 2010 los equipos acordaron prohibirlo desde 2011 ([Autosport](https://www.autosport.com/f1/news/double-diffusers-banned-from-2011-4434892/4434892/)). Me gusta porque enseña las dos cosas a la vez: que leer la regla tal como está escrita puede valer un campeonato, y que la ventana se cierra.

## Si la mejoras

Cámbiala. Si en tu campo hay un ejemplo mejor, ponlo. Y si la pruebas y encuentra algo, o no encuentra nada, me interesa saberlo.