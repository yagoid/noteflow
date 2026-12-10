# El historial de deshacer de una sección se guarda como JSON sin esquema y se reproduce al remontar

Fecha: 2026-11 · Ámbito: `src/lib/editorHistory.ts`, `src/components/Editor/undoHistory.ts`

## Decisión

Al desmontar un editor en modo markdown se guarda un snapshot JSON: el doc final, el doc anterior al nivel
de undo más antiguo (`base`) y los pasos de cada nivel de undo y redo. Al montar se reproduce sobre `base`
con el esquema nuevo (un estado con solo el plugin de history, cada nivel con `closeHistory`), se
reproducen y deshacen los redo, se exige que el doc resultante sea exactamente el del snapshot y se hace
`reconfigure` con los plugins del editor nuevo. El campo de history se conserva porque su `PluginKey` es de
módulo; el resto de plugins se inicializa limpio.

## Motivo

Cada instancia TipTap crea su propio `Schema` y ProseMirror compara tipos de nodo y marca por identidad:
`doc.eq` entre esquemas siempre es falso y los pasos del historial viejo meterían nodos del esquema viejo.
Además el esquema retiene el editor destruido.

## Descartado

- Guardar el `EditorState`: esquemas incompatibles y fuga del editor destruido.
- Un historial global: Ctrl+Z saltaría entre secciones.
