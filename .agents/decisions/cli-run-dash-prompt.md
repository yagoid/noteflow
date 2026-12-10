# Un prompt de `noteflow run` que empieza por guion se protege con una línea neutra, no con `--`

Fecha: 2026-11-20 · Ámbito: `cli/noteflow.js`

## Decisión

Si el primer carácter no blanco del prompt es `-`, `dashSafePrompt` antepone una línea neutra («Your
instructions follow.» / «Estas son tus instrucciones.») y una línea en blanco. Una sola regla para todos
los agentes; es la única excepción al verbatim de `--prompt-file`.

## Motivo

El prompt llega como posicional (`claude`, `codex`) o como valor de un flag (`gemini -i`, `opencode
--prompt`), y un texto que empieza por `-` podría leerse como una opción. La línea neutra no depende de
ningún parser.

## Descartado

- Pasar `--` antes del prompt: no se pudo verificar para los cuatro sin lanzarlos. La referencia de
  `claude` no documenta `--` y no es de código abierto; `codex` usa `clap` (lo admite de serie, pero ni su
  referencia ni su `cli.rs` lo dicen); de `gemini` y `opencode` no consta que acepten un valor de flag que
  empiece por `-`.
