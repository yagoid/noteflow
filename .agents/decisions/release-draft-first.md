# El release se crea como draft y se publica a mano

Fecha: 2026-11 · Ámbito: `.github/workflows/release.yml`

## Decisión

El job `release` crea el GitHub Release con `draft: true`. Se publica a mano (`gh release edit vX.Y.Z
--draft=false`) tras verificar los nueve assets, pasar el E2E del updater, escribir las notas y tener el OK
del propietario. `main` se empuja en ese mismo momento, no al taggear.

## Motivo

El updater in-app de las versiones instaladas lee `/releases/latest` y pide el asset por nombre. Un release
publicado en cuanto se crea es visible para los clientes mientras sus assets aún se suben (404 al
descargar) y sin notas. Los drafts son invisibles para `/releases/latest`, así que todo hasta
`--draft=false` se puede rehacer sin que ningún usuario lo vea.

## Descartado

- `draft: false` (publicar al crear): expone a los clientes un release a medio subir.
- Empujar `main` junto con el tag: el README de `main` nombra el AppImage nuevo, cuya URL
  `releases/latest/download/<nombre>` da 404 hasta publicar.
