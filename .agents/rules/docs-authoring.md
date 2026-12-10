---
paths:
  - "AGENTS.md"
  - "CLAUDE.md"
  - ".agents/**/*.md"
  - "cli/noteflow-cli/SKILL.md"
---

# Guía de autoría de la documentación para agentes

Vale para `AGENTS.md`, todo `.agents/` y `cli/noteflow-cli/SKILL.md`. Lo mecánico lo comprueba
`npm run check:docs` (también dentro de `npm test` y en la CI); cada error dice cómo arreglarlo.

## Qué se documenta

- **Sí:** invariantes, trampas y decisiones con su motivo que no se deducen del código ni de git, y los
  procedimientos que se repiten.
- **No:** lo que se lee en el código (firmas, píxeles, clases, tablas que lo reproducen), cómo se llegó a la
  solución (va al mensaje de commit), el estado del trabajo («sin push», «pendiente de probar») ni volcados
  de código o de logs.
- **Redacción:** frase llana con su motivo y su alcance. «Nunca» y «siempre» solo para invariantes reales.
  Un término por concepto. En español.

## Dónde va cada cosa

- Regla que aplica a casi cualquier tarea → `AGENTS.md`, en una línea con su disparador.
- Detalle de un área → `.agents/context/<tema>.md`, con una fila en el mapa de `AGENTS.md`.
- Procedimiento de varios pasos → su propio documento o skill; en `AGENTS.md`, solo el disparador.
- Producto y UX → skill `noteflow-features`. Uso del CLI → `cli/noteflow-cli/SKILL.md`.
- Algo que debe cumplirse siempre → un test, un script o la CI; la prosa solo nombra el comando.
- Roles (`.agents/roles/`) → solo alcance, herramientas, verificación y formato de salida.
- Preferencias personales y estado efímero → la memoria del usuario, no el repo.

## Presupuestos

- `AGENTS.md` ≤ 200 líneas y ≤ 24.000 bytes; cada documento de contexto ≤ 500 líneas y ≤ 50 KB; cada
  `SKILL.md` ≤ 500 líneas; cada rol ≤ 150 líneas; esta guía ≤ 60.
- Más de 100 líneas → índice al principio (enlaces `[…](#ancla)` a sus secciones). Encabezados que
  empiezan en `#` y no se saltan niveles.
- `scripts/docs-exceptions.json` lista los ficheros que hoy superan el presupuesto. Uno listado no puede
  crecer y la lista no admite entradas nuevas: para añadir texto a uno, retira antes lo obsoleto o parte el
  fichero. Al bajar un fichero de tamaño, baja su techo; al cumplir el presupuesto, quita su entrada.

## Partir un fichero que se llena

Un tema por fichero. Mueve la sección entera a `.agents/context/<tema>.md` (con índice si pasa de 100
líneas), deja en el original una línea que apunte al nuevo, añade la fila al mapa de `AGENTS.md` y corrige
las referencias «§» que el validador marque como colgantes.

## Retirar lo obsoleto

En el mismo commit que el código: lo que el cambio deja falso se corrige o se borra ahí. Lo superado se
borra; no se conserva como «antes…». Las referencias se escriben `fichero.md` § "Encabezado".

## Mantenimiento

- Una regla nueva entra a la segunda vez que se repite un error, y solo tras descartar que pueda ser una
  comprobación automática.
- Tras cada cambio de modelo, revisa las reglas escritas para el anterior (énfasis, cautelas, recetas
  detalladas) y retira las que ya no hagan falta.
