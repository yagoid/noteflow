# El despliegue del mapa de una nota cerrada flota a la derecha de la barra lateral

Fecha: 2026-11-18 · Ámbito: `src/components/Sidebar/NoteSectionMap.tsx`, `src/components/Sidebar/sectionPeekEngine.ts`, `src/lib/sectionPeek.ts`

## Decisión

Con el puntero quieto 300 ms sobre la fila de una nota cerrada con 2+ secciones, el mapa con nombres
flota junto al borde derecho de la superficie de la lista (sidebar o peek de grupo), con la línea de la
fila aún visible. Solo si a la derecha no hay sitio (poco espacio libre, o menos que el ancho que
tendría encima de la línea) cae al diseño de reserva, encima de la línea. Un motor único con
triángulo de paso decide qué fila abre.

## Motivo

Encima de la línea el despliegue tapaba la nota de debajo y la propia línea de la fila que lo había
abierto. A la derecha no tapa la lista, pero al mover el ratón en diagonal hacia él se cruzan otras
filas: el triángulo de paso (menu-aim) evita que lo roben, y eso exige ver todas las filas a la vez,
de ahí el motor en un módulo en vez de temporizadores por fila.

## Descartado

- Despliegue encima de la línea como diseño principal: tapaba la nota de debajo. Se conserva solo
  como reserva sin sitio.
- Temporizadores por fila: no pueden decidir entre filas (paso rápido, triángulo).
- Despliegue con una sola sección: la línea ya lo dice todo.
