# Principios

Qué funciona mejor, con su motivo y su respaldo. Las etiquetas [M], [P], [O] e [I] se explican en Cómo usar. Vigente a 2026-12-10.

## La idea en cuatro frases

Un fichero de instrucciones no sube de forma medible el éxito de un agente y sí encarece cada tarea, salvo cuando aporta lo que el agente no puede deducir del repositorio. Lo que mejor funciona es un índice corto siempre cargado que enruta hacia ficheros pequeños. Lo que deba cumplirse siempre va en una comprobación automática, no en prosa. Y una instrucción desfasada hace más daño que una ausente, porque se obedece igual.

## Contenido

1. **En el fichero siempre cargado, solo lo que no se deduce del código**: comandos exactos de verificación, trampas, decisiones que no están en el repo y lo que ya se ha corregido dos veces. Sin árbol de directorios, lista de dependencias ni resumen de arquitectura. Prueba para cada línea: si la quito, ¿el agente se equivocaría? [M][P]
   - Motivo: en 438 tareas, los ficheros de contexto no cambiaron el éxito de forma significativa y subieron el coste un 20–23 %. Los resúmenes del repositorio no redujeron los pasos para llegar al código correcto.
2. **Lo desfasado se obedece.** Quitar una instrucción falsa vale más que añadir una buena. [M]
   - Motivo: un comando caducado se ejecutó en 78 de 80 pruebas, y en 732 trayectorias ningún agente corrigió el fichero.
3. **Cada regla en un solo sitio**, y punteros en el resto. Las copias son puntos de desfase. [P][I]
4. **Las reglas que acotan el trabajo ayudan; las que lo amplían cuestan.** «No refactorices código no relacionado» ayuda; «lee todos los tests» o «maneja casos límite» encarece sin mejorar. [M, frágil]
5. **No esperes que todas las reglas se cumplan a la vez.** La proporción de respuestas que cumplen todas las reglas cae con su número (a cero hacia las 80 en una medición). Pocas reglas, y las críticas, automatizadas. [M, prepublicación]

## Estructura y carga

6. **El fichero raíz es un índice con disparadores** hacia ficheros hoja, a un solo salto: «al editar bajo tal carpeta, lee tal fichero». [M, de proveedor][P]
   - Motivo: un índice comprimido de 8 KB siempre cargado llegó al 100 % en una evaluación; la misma documentación como skill se quedó en el 53 %, porque el agente no la invocó en el 56 % de los casos.
7. **Tres formas de carga, tres fiabilidades.** Un puntero en prosa solo se sigue si el modelo decide abrir el fichero. Una regla por ruta o un fichero anidado se carga sola al tocar ficheros que coinciden. Una importación con arroba se carga entera siempre y no ahorra nada. [P]
8. **Documentos a demanda pequeños**: un tema por fichero, legible en una sola lectura, con índice inicial si pasa de 100 líneas y encabezados reales (no viñetas en negrita), para que una búsqueda lleve a «lee este fichero entero». [P para los límites][I para el objetivo]
9. **Skills para los procedimientos**: cuerpo corto, una descripción que diga cuándo usarla, detalle en ficheros de referencia a un solo nivel. Deja además el disparador en el fichero raíz, porque la activación espontánea falla en torno a la mitad de las veces. [P][M, blog]
10. **Cuatro clases de contenido, cuatro destinos.** Invariantes y trampas: cortos, en el raíz o en una regla por ruta. Espejo del código: se recorta o se genera. Historia y decisiones: registros breves, uno por decisión, o el mensaje de commit. Procedimientos: skills. [I]

## Redacción

11. **Frase llana con su motivo y su alcance.** Sin mayúsculas ni «IMPORTANTE»: los modelos actuales sobreaplican la regla. «Nunca» solo para invariantes reales, porque se lee como absoluto. [P, sin medición independiente]
12. **Un término por concepto**, y el idioma de salida como regla explícita aparte. [P]
13. **Comandos exactos en bloque de código; rutas como punteros**, no fragmentos de código pegados, que caducan. [P][O]
14. **El formato importa poco.** Markdown con encabezados y viñetas cortas es lo documentado; ninguna comparación reciente le encontró ventaja fiable. [P][M]

## Cumplimiento y mantenimiento

15. **Lo que debe cumplirse siempre va en una comprobación**: test, linter, CI o hook, con un mensaje de error que diga cómo arreglarlo. La prosa orienta, no garantiza. [P][M, exploratorio]
16. **Documentar incluye podar.** Mandato recomendado: «documenta solo invariantes, trampas y decisiones que no se ven en el código, y retira lo que el cambio deja obsoleto». Si documentar es obligatorio y podar opcional, los ficheros solo crecen. [M][I]
17. **Una regla nueva entra a la segunda repetición de un error**, con su motivo, y solo tras descartar que pueda ser una comprobación. Tras cada cambio de modelo se revisan las reglas escritas para el anterior. [P][M]
18. **Los documentos viajan en el mismo commit que el código.** Así las referencias se mantienen. [M]
19. **La obediencia decae a lo largo de una sesión larga**, no con el tamaño del fichero. Tareas acotadas y sesiones nuevas para trabajo nuevo. [M]

## Varios agentes

20. **Un solo escritor por zona de código.** Los subagentes encajan en trabajo de lectura en paralelo (búsqueda, exploración, revisión). Escritores en paralelo sobre código acoplado chocan. Delegar la misma tarea no mejora la respuesta: aporta paralelismo, contexto limpio o una mirada independiente, y cuesta muchos más tokens. [P][O][M, de proveedor]
21. **Revisor de contexto limpio: el rol recomendado en cuanto hay subagentes.** Se lanza según el riesgo, para que compare el cambio con lo pedido e informe solo de lo que afecta a la corrección, sin estilo. Riesgos conocidos: el revisor que se convence de aprobar y el que siempre encuentra algo. [P][M, interno de proveedor]
   - Motivo: es el único rol con mejora medida (medición interna de proveedor, no estudio independiente). De añadir más roles (orquestador aparte, tester que escribe tests) no hay ninguna medición; un tester que escribe tests es además un segundo escritor (principio 20). [M, interno de proveedor][I]
   - Opcional: un ejecutor barato de solo lectura (modelo pequeño que ejecuta la suite y devuelve solo lo que falla) ahorra contexto al hilo principal. No sustituye al revisor. [I]
22. **El encargo es el único contexto de tarea del subagente**: objetivo, alcance, qué está descartado y qué devolver. El retorno trae evidencia (comando ejecutado y su salida), no un «todo en verde». [P]
23. **Los roles contienen solo lo propio**: alcance, herramientas, verificación y formato de retorno. No repiten el fichero raíz. [P][I]
   - El alcance de un rol es prosa mientras el rol tenga una shell: «solo lectura» o «no edita» solo se garantiza con un hook que deniegue lo demás (principio 15). Es opcional: compensa cuando los agentes trabajan con poca supervisión o comparten árbol de trabajo. [P][A]
24. **Sesiones en paralelo: un worktree por escritor.** Compartir un árbol de trabajo solo es seguro repartiendo la propiedad de los ficheros, y sus reglas son convención propia. [P]
25. **Una fuente canónica para varias herramientas**: AGENTS.md como canónico; CLAUDE.md con una línea que lo importe; roles y skills en una carpeta neutra, con enlaces o envoltorios por herramienta y una comprobación de que no divergen. En Windows, mejor importar o generar que enlazar. [P]

## Memoria

26. **Solo lo que no se deriva del código ni del historial de git**, con un índice corto. Lo que sirve a todo el equipo (trampas de entorno) va versionado en el repositorio, porque la memoria no llega a los subagentes ni a otras herramientas. [P]

## Qué va en cada capa

| Qué | Dónde | Cómo se carga |
|---|---|---|
| Reglas no derivables e índice | Fichero raíz | Siempre |
| Invariantes de una zona | Regla por ruta o fichero anidado | Al tocar ficheros de la zona |
| Conocimiento de un subsistema | Documento hoja | Puntero con disparador |
| Procedimiento repetible | Skill | Disparador y descripción |
| Regla sin excepción | Test, linter, CI o hook | Siempre, sin depender del modelo |
| Decisión con su motivo | Registro breve, uno por decisión | A demanda |
| Papel de un subagente | Fichero de rol | Al delegar |
| Trampas de entorno | Documento versionado | Puntero |
| Preferencias de una persona | Memoria | Automática, solo en su herramienta |

## Límites duros por herramienta

Compruébalos en la documentación vigente antes de usarlos.

| Herramienta | Límite | Qué ocurre |
|---|---|---|
| Claude Code | 25.000 tokens por lectura | Devuelve solo la primera parte |
| Claude Code | Fichero de más de 256 KB | Rechaza leerlo entero |
| Claude Code | 40.000 caracteres por fichero cargado a demanda (regla por ruta o fichero anidado, ventana de 200K) | Trunca |
| Claude Code | Índice de memoria: 200 líneas o 25 KB | Descarta el resto |
| Claude Code | Skills tras compactar | Conserva los primeros 5.000 tokens de cada una |
| Claude Code | Importaciones | Hasta 4 saltos |
| Codex | 32 KiB entre todos los AGENTS.md de la cadena | Deja de añadir |
| Antigravity | 24.000 bytes por fichero de reglas | Trunca |

Particularidades a tener en cuenta:
- Claude Code lee AGENTS.md por sí solo únicamente si no hay un CLAUDE.md en la ruta; con los dos, CLAUDE.md debe importarlo.
- En Claude Code, los subagentes personalizados reciben el fichero raíz; los integrados de exploración y planificación no. Ninguno ve la conversación, las skills ya invocadas ni la memoria.
- Las reglas por ruta no sobreviven a una compactación hasta que se vuelve a tocar un fichero coincidente.
- En Claude Code, los hooks declarados en el frontmatter de un rol solo se ejecutan si la carpeta está aceptada como de confianza; otras herramientas no los ejecutan.
- Codex no entiende reglas por ruta, y un rol suyo no puede imponer un entorno de solo lectura: ahí la garantía es la CI.

## Presupuestos recomendados

| Fichero | Presupuesto |
|---|---|
| Fichero raíz | ≤ 200 líneas y ≤ 24.000 bytes (cumple todos los límites conocidos) |
| Documento hoja | ≤ 500 líneas y ≤ 50 KB; índice si pasa de 100 líneas |
| Cuerpo de una skill | ≤ 500 líneas y unos 5.000 tokens |
| Guía de autoría | ≤ 60 líneas |
| Fichero de rol | ≤ 100 líneas [I] |
| Índice de memoria | < 200 líneas y < 25 KB |

Tokens estimados: caracteres entre cuatro. El español en prosa gasta algo más.

## Sin evidencia o en disputa

- **Idioma de los ficheros.** No hay ningún estudio que compare español e inglés en instrucciones para agentes de código. Recomendación [I]: el idioma en que el equipo los mantiene mejor, porque el desfase sí tiene daño medido.
- **Si un fichero largo empeora la obediencia.** Los proveedores dicen que sí; el único estudio factorial no detectó efecto del tamaño ni de la posición. El coste en tokens sí está medido.
- **Mapa del proyecto en el raíz.** Un árbol descriptivo, no; un índice de enrutado, sí. [I]
- **Generar el fichero raíz automáticamente.** La medición lo desaconseja; un proveedor propone empezar así y recortar.
- **Partir documentos grandes.** Se apoya en límites de lectura documentados; nadie ha medido que mejore el resultado.
- **Efecto de las mayúsculas y del énfasis.** Lo desaconsejan los proveedores; no hay medición independiente.
- **Alcance de los estudios.** Casi todos son sobre Python o TypeScript, con pocos modelos, y miden éxito en tests, no adherencia a convenciones.