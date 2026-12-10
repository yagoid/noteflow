# Con la ficha abierta, el cerebro se desenfoca con filter, no con backdrop-filter

Fecha: 2026-12-04 · Ámbito: `src/components/Brain/BrainView.tsx` (`AGENTS_BRAIN_VEILED`), `src/components/Brain/agents/agentsView.css`

## Decisión

En la vista de agentes, con la ficha abierta, el velo (`.av-veil`) solo pone el tinte. El desenfoque y la
desaturación son un `filter: blur() saturate()` sobre el envoltorio del cerebro en `BrainView`, y el cerebro
se queda quieto (ritmo `still`). Tarjetas, ganglios y ficha pierden su `backdrop-filter` mientras tanto
(salvo en estrecho, que no tiene velo).

## Motivo

Rendimiento con el mismo aspecto. Bajo el velo solo está el cerebro, y un `filter` sobre un canvas quieto se
cachea, mientras que un `backdrop-filter` se recalcula en cada fotograma en que algo cambia en pantalla (un
glifo de una tarea en curso). El desenfoque funde los bordes del canvas con el fondo del contenedor, que es
del mismo color con el que se borra el canvas, así que no se nota. Medido en la app compilada en Windows,
con una tarea en curso: el proceso GPU en reposo bajó de ~27 % a ~9 % de CPU.

## Descartado

- `backdrop-filter` en el velo: el coste por fotograma de § "Motivo".
