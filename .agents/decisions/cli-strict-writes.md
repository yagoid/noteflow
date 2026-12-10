# Un fallo silencioso del CLI se convierte en error antes de escribir, no en un aviso de la skill

Fecha: 2026-11 · Ámbito: `cli/noteflow.js`

## Decisión

Cuando un comando del CLI «sale bien» (exit 0) con un resultado equivocado, se arregla en el CLI: error
con exit 1 antes de escribir nada, con un mensaje que diga cómo corregirlo (`Did you mean`, la lista de
candidatos, `{ error, code }` con `--json`). Ejemplos: secciones y notas por nombre exacto en los comandos
que escriben, flags que el comando no lee, owner de `login` distinto de la cuenta, grupo inexistente,
varias fuentes de contenido, entrada en UTF-16 sin BOM.

## Motivo

Las pruebas con un modelo pequeño siguiendo la skill destaparon casos con exit 0 y resultado equivocado
(`set <nota> EN` sobrescribió `Comentario`; `delete X --yes --dry-run` borró de verdad; un `login` con
otra cuenta creó un repo nuevo). Un agente no lee avisos enterrados en un fichero largo, pero sí corrige
un error que le dice qué hacer.

## Descartado

- Documentar el riesgo en `cli/noteflow-cli/SKILL.md`: los modelos pequeños olvidan reglas enterradas, y
  la skill solo debe recoger lo que el CLI no puede avisar por sí solo.
- Adivinar el candidato más probable (coincidencia laxa al escribir): un acierto parcial destruye datos.
