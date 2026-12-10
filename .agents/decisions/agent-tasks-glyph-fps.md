# Las animaciones de los glifos de agente van escalonadas a pocos fotogramas por segundo

Fecha: 2026-12-04 · Ámbito: `src/components/Editor/agentTasks.css`, `src/index.css` (`.titlebar-brain-busy`)

## Decisión

Las animaciones de los glifos de estado usan `steps()`: las lentas (latido, desvanecido, brillo) a ~12
fps, las de *en curso* (giro del anillo, borde que recorre la caja) a ~24 fps, y el trazo del botón de la
barra de título a ~15 fps. La curva pasa a lineal escalonada.

## Motivo

Cada cambio de un glifo es un fotograma que la GPU vuelve a componer, y bajo el cristal desenfocado de la
vista de agentes cada uno recalcula el desenfoque: con una tarea en curso se midió ~27 % de CPU del proceso
GPU. En un glifo de 11–20 px el escalonado se lee igual.

## Descartado

- Animación continua: el coste de GPU medido.
- 12 fps también para el giro: salta ~33° por fotograma y se ve a tirones. A 24 fps el motor 3D queda
  igual y la CPU del proceso GPU sube unos 6 puntos con la ficha abierta.
