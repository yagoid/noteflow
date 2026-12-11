# Investigación

**Última investigación incorporada: 2026-12-10.** Al registrar una nueva, actualiza esta fecha y la de la sección Cómo usar.

Esta nota resume un estado del arte que cambia con cada versión de los modelos y de las herramientas. Por eso se actualiza con investigación propia y reciente, no con lo que el agente recuerde.

## Cuándo investigar

- Han pasado más de 60 días desde la fecha de arriba.
- Ha salido una versión nueva del modelo o de la herramienta con la que se va a aplicar el plan.
- El usuario lo pide.
- Un paso del plan falla porque un mecanismo ya no funciona como se describe.

## Protocolo

1. **Investiga por separado.** Hazlo en una sesión o con un subagente que no parta de las conclusiones de esta nota: un investigador al que se le da una hipótesis tiende a devolverla confirmada. Pásale las preguntas de abajo, no las respuestas.
2. **Busca también lo que contradiga la nota.** Réplicas, refutaciones y recomendaciones retiradas valen tanto como las novedades.
3. **Ve a la fuente primaria** (documentación oficial, el artículo, el repositorio) y anota su fecha. Una cifra vista solo en un resumen de búsqueda se marca como tal o no se usa.
4. **Etiqueta cada hallazgo** con [M], [P] u [O], y di sus límites (modelos probados, tamaño de la muestra, quién lo mide).
5. **Decide qué cambia:**
   - Un límite duro o un mecanismo de una herramienta que ha cambiado en su documentación: actualiza Principios directamente.
   - Un resultado medido que refuerza o matiza un principio: ajusta su texto y su etiqueta.
   - Un resultado que contradice un principio: no lo borres en silencio. Muévelo a «Sin evidencia o en disputa» con las dos posturas y avisa al usuario.
   - Una opinión nueva sin medición: va al registro, no a Principios.
   - Un cambio en los pasos de los planes: solo si se sigue de un cambio en Principios.
6. **Registra siempre**, también si no hay novedades («sin cambios»), y actualiza las dos fechas. Así la fecha dice cuándo se miró por última vez.
7. **Di al usuario qué cambió** en la nota y por qué, en tu respuesta.

## Qué preguntar

- ¿Hay estudios nuevos sobre si los ficheros de contexto mejoran el éxito, el coste o la adherencia de los agentes de código? ¿Alguna réplica o refutación de los ya citados?
- ¿Han cambiado los límites de lectura, truncado y carga de las herramientas que se usan? ¿Hay mecanismos nuevos de carga por ruta, memoria, hooks o skills?
- ¿Qué recomiendan hoy los proveedores para escribir instrucciones a sus modelos más recientes? ¿Han retirado algún consejo?
- ¿Hay mediciones nuevas sobre la activación de skills y sobre si los punteros «al tocar X, lee Y» se siguen?
- ¿Hay evidencia nueva sobre subagentes, revisores y sesiones en paralelo en trabajo de código?
- ¿Se ha cubierto alguno de los huecos de abajo?

## Huecos que vigilar

- Idioma de los ficheros de instrucciones: español frente a inglés.
- Efecto del tamaño de un documento a demanda sobre el resultado.
- Con qué frecuencia se sigue un puntero con disparador.
- Registro de decisiones en un fichero por decisión frente a uno único.
- Efecto del énfasis y de los absolutos, medido de forma independiente.
- Reglas para varias sesiones independientes sobre un mismo árbol de trabajo.
- Estándar común entre herramientas para los ficheros de rol.
- Estudios fuera de Python y TypeScript, y con más modelos.

## Fuentes de partida

Documentación de proveedores:
- Claude Code, buenas prácticas: https://code.claude.com/docs/en/best-practices
- Claude Code, memoria e instrucciones: https://code.claude.com/docs/en/memory
- Claude Code, referencia de herramientas: https://code.claude.com/docs/en/tools-reference
- Claude Code, skills: https://code.claude.com/docs/en/skills
- Claude Code, subagentes: https://code.claude.com/docs/en/sub-agents
- Claude Code, worktrees: https://code.claude.com/docs/en/worktrees
- Guía de prompting de Claude: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
- Guía de autoría de skills: https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices
- Especificación de Agent Skills: https://agentskills.io/specification
- Codex, AGENTS.md: https://learn.chatgpt.com/docs/agent-configuration/agents-md
- OpenAI, Harness engineering: https://openai.com/index/harness-engineering/

Estudios y evaluaciones:
- ETH Zúrich, evaluación de ficheros de contexto: https://arxiv.org/html/2602.11988
- Vercel, índice en AGENTS.md frente a skills: https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals
- Adherencia según tamaño, posición y avance de la sesión: https://arxiv.org/abs/2605.10039
- Instrucciones desfasadas en ficheros de contexto: https://arxiv.org/html/2611.09802
- Referencias y reglas en ficheros de contexto a lo largo del tiempo: https://arxiv.org/abs/2611.29916
- Reglas que sobreviven al fallo que las motivó: https://arxiv.org/abs/2610.32578
- Cumplimiento conjunto de reglas y formato: https://huggingface.co/papers/2607.19257
- Reglas que acotan frente a reglas que amplían: https://arxiv.org/html/2604.11088
- Qué contienen los ficheros de contexto reales: https://arxiv.org/html/2511.12884v1

Varios agentes:
- Anthropic, sistema multiagente de investigación: https://www.anthropic.com/engineering/multi-agent-research-system
- Anthropic, revisión de código: https://claude.com/blog/code-review
- Cognition, agentes múltiples: https://cognition.com/blog/multi-agents-working

## Registro

| Fecha | Qué se investigó | Qué cambió en la nota |
|---|---|---|
| 2026-12-10 | Investigación inicial en cinco líneas (guías de proveedores, evidencia empírica, redacción, arquitectura del contexto, varios agentes), contrastada con la auditoría de un proyecto real (NoteFlow). | Creación de la nota. |
| 2026-12-11 | Sin investigación nueva. Experiencia de aplicarlo en NoteFlow: revisor y ejecutor de la suite limitados por un hook de lista blanca. | Principio 21: el revisor pasa a rol recomendado. Paso opcional para imponer por hook el alcance de los roles (Principios, Desde cero, Mejorar lo existente) y su prueba (Pruebas). |