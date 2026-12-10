# El nombre de la carpeta de una nota se congela al crearla

Fecha: 2026-06 · Ámbito: `src/lib/noteUtils.ts`

## Decisión

La carpeta `<slug>-<id>/` se nombra con el título al crear la nota (`noteDirname`) y no se renombra
nunca: ni al cambiar el título ni al cambiar la regla del slug. La identidad de la nota es el `id`.

## Motivo

Nada depende de que el slug coincida con el título: la identidad es el `id`. En cambio, el sync (GitHub
y Cloud) y el CLI direccionan los ficheros por ruta, así que renombrar una carpeta equivale a borrar una
nota y crear otra en cada dispositivo. Por eso, cuando el slug pasó a transliterar acentos (`reunión` →
`reunion`, antes `reunin`), las carpetas existentes se quedaron como estaban, sin migración.

## Descartado

- Renombrar la carpeta al cambiar el título: rompe el sync por ruta y las rutas que el usuario o un
  agente ya tienen (`noteflow path`).
- Migrar los slugs antiguos a la regla nueva: mismo problema, sin beneficio (nada depende de que el slug
  coincida con el título).
