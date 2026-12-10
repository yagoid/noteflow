# El tamaño de texto de la UI usa el zoom nativo de Chromium, no CSS `zoom` en el root

Fecha: 2026-10-13 · Ámbito: `src/stores/themeStore.ts` (`applyUiScale`), `electron/preload.ts`

## Decisión

«UI text size» escala la interfaz con `webFrame.setZoomFactor` desde el preload, aplicado en cada carga de
cada ventana, también con factor 1.0.

## Motivo

Con el zoom nativo todo el DOM vive en un solo espacio de coordenadas: rects, coordenadas del ratón y
posiciones de los popups `fixed` coinciden sin compensar por ningún factor.

## Descartado

- CSS `zoom` en `<html>`: en el Chromium de Electron 35 la app se maquetaba a zoom × alto de ventana (a
  1.1–1.25 el fondo del editor quedaba bajo el borde; a 0.9 sobraba una franja), y el `scrollRectIntoView`
  de ProseMirror y el `scrollIntoView` nativo desplazaban ancestros `overflow: hidden` (la UI entera subía,
  la barra de título desaparecía, el caret quedaba pegado al borde y la búsqueda caía fuera de pantalla).
  Además rects y coordenadas del ratón vivían en espacios distintos según la versión de Chromium, lo que
  obligaba a compensar en cada popup.
