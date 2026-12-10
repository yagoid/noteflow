# El cuestionario del perfil pregunta de forma indirecta en vez de pedir que el usuario se describa

Fecha: 2026-06 · Ámbito: `src/components/AiPanel/profileQuestions.ts`

## Decisión

El cuestionario del segundo cerebro saca la mayor parte de la señal de favoritos de baja fricción
(canciones, películas, libros, un viaje soñado) y de preguntas binarias «esto o lo otro» diseñadas
sobre el Big Five; la IA deduce rasgos como pistas probabilísticas. Se conservan unos chips directos
de autodescripción (enfoque híbrido). El perfil generado describe al usuario en rasgos abstractos y
deja los favoritos literales en una sección final que la IA no debe sacar a colación.

## Motivo

Escribir la propia personalidad cansa y sesga: la gente se describe como cree que es o como quiere
que la vean. El cuestionario es para cualquier persona, no solo perfiles técnicos, y debe pedir el
mínimo esfuerzo. Citar los gustos literales en conversaciones que no vienen a cuento («como te gusta
tal película…») resulta artificial.

## Descartado

- Pedir una autodescripción en texto libre: mucho esfuerzo y señal sesgada.
- Solo preguntas indirectas: algunos datos (a qué se dedica, cómo quiere que le hable la IA) son más
  fiables preguntados de frente.
