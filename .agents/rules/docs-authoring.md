---
paths:
  - "AGENTS.md"
  - "CLAUDE.md"
  - ".agents/**/*.md"
  - "cli/noteflow-cli/SKILL.md"
---

# Guía de autoría de la documentación para agentes

Vale para `AGENTS.md`, todo `.agents/` y `cli/noteflow-cli/SKILL.md`. Lo mecánico lo comprueba
`npm run check:docs` (también en `npm test` y en la CI), incluidas las rutas a `.agents/` citadas en
comentarios del código; cada error dice cómo arreglarlo.

## Qué se documenta

- **Sí:** invariantes, trampas y decisiones con su motivo que no se deducen del código ni de git, y los
  procedimientos que se repiten.
- **No:** lo que se lee en el código (pasos de una función, firmas, píxeles, clases, tablas que lo
  reproducen), historia (versiones o fechas como marca, «antes…», cómo se encontró un bug: va al commit),
  estado del trabajo («sin push», «pendiente de probar») ni volcados de código o de logs.
- **Redacción:** frase llana con su motivo y su alcance. «Nunca» y «siempre» solo para invariantes reales.
  Un término por concepto. En español.

## Dónde va cada cosa

- Regla para casi cualquier tarea → `AGENTS.md`, en una línea con su disparador.
- Regla de una zona de código → `.agents/rules/<zona>.md` con `paths:` (prefijos que existan), enlazada
  desde `.claude/rules/` y citada en la tabla de zonas de `AGENTS.md`.
- Detalle de un área → un fichero hoja `.agents/context/<área>/<tema>.md` (o de primer nivel), un tema
  por fichero, con su entrada en el mapa de `AGENTS.md`.
- Decisión con alternativas descartadas → `.agents/decisions/<área>-<slug>.md` (`## Decisión`,
  `## Motivo`, opcional `## Descartado`), enlazada desde su fichero hoja, nunca desde el mapa. Si basta
  una frase, «Motivo: …» junto al invariante.
- Procedimiento de varios pasos → su documento o skill; en `AGENTS.md`, solo el disparador.
- Producto y UX → skill `noteflow-features`: `SKILL.md` con lo esencial y el detalle en `references/*.md`,
  un solo nivel, cada una enlazada desde `SKILL.md`. Uso del CLI → `cli/noteflow-cli/SKILL.md`.
- Lo que debe cumplirse siempre → un test, un script o la CI; la prosa solo nombra el comando.
- Roles → solo alcance, herramientas, verificación y salida. Lo personal o efímero → la memoria.

## Presupuestos y forma

- `AGENTS.md` ≤ 200 líneas y 24.000 bytes; fichero hoja y referencia ≤ 500 líneas y 50 KB; `SKILL.md`
  ≤ 500 líneas y 22.000 bytes (la del CLI, 40.000: se copia entera); decisión ≤ 40 líneas y 4.000 bytes;
  rol ≤ 150 líneas; regla ≤ 60. No hay excepciones.
- Más de 100 líneas → índice en las primeras 40 (`[…](#ancla)`). Encabezados desde `#`, sin saltos; un
  subtema que se cita es un encabezado, no una viñeta en negrita.
- Referencias: `` `ruta/completa.md` § "Encabezado" `` (desde el código, la ruta desde la raíz). «§» solo
  apunta a encabezados. Nada de «abajo» ni «la sección siguiente».

## Partir un fichero que se llena

Al acercarse al presupuesto, poda primero; si sigue sin caber, mueve un tema entero a un fichero hermano
del mismo área (con índice si pasa de 100 líneas), añádelo al mapa y corrige las «§» y los comentarios
de código que el validador marque. Retira en el mismo commit lo que el cambio deja falso.

## Mantenimiento

Una regla nueva entra a la segunda vez que se repite un error y solo si no puede ser una comprobación. La
revisión periódica (y tras cada cambio de modelo) sigue la skill `noteflow-docs-review`.
