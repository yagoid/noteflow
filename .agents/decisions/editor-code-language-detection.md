# El lenguaje de un bloque de código sin lenguaje se detecta solo para pintarlo

Fecha: 2026-11-22 · Ámbito: `src/lib/codeLanguage.ts`

## Decisión

Un bloque sin lenguaje se resalta con `detectCodeLanguage(texto)`, un detector heurístico propio y
conservador (puntuación ≥2 y ventaja ≥1 sobre el segundo; empate → texto plano). El resultado no se
escribe en el nodo ni en la nota: el fence sigue sin lenguaje en disco. «Plain text» explícito se guarda
como `plaintext` y apaga la detección.

## Motivo

Escribir el lenguaje detectado modificaría notas viejas al abrirlas y generaría churn de sync sin que
el usuario haya editado nada. El `highlightAuto` de lowlight da en fragmentos cortos una relevancia
mínima y ruidosa (prosa → CSS, R o C#; JS → SCSS); el detector propio prefiere no resaltar a resaltar
mal, y los tests incluyen texto que debe quedar plano.

## Descartado

- `highlightAuto` de lowlight: falsos positivos en fragmentos cortos y en prosa.
- Guardar el lenguaje detectado en el fence: churn de sync y cambio de notas no editadas.
