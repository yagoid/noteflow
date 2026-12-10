# Los botones de descarga de la web no llevan una URL de asset fija

Fecha: 2026-11 · Ámbito: `docs/src/components/Home.astro`

## Decisión

El HTML servido apunta los botones de descarga a la página `releases/latest` de GitHub. Al cargar, un
script pide `api.github.com/repos/yagoid/noteflow/releases/latest` y sustituye cada `href` por el
`browser_download_url` que devuelve la API para el asset que casa `/-Setup\.exe$/` o `/_amd64\.deb$/`.
Si la API falla o falta el asset, el botón se queda en la página del release.

## Motivo

Los assets llevan la versión en el nombre, así que no existe una URL estable a un binario concreto. La web
solo se redespliega con cambios en `docs/**`: una versión o URL horneada en build time mentiría en cuanto
salga un release. `/releases/latest` nunca caduca ni da 404 y es lo que ve quien no tiene JS. Los nombres
no se reconstruyen por patrón, así que cambiar los `artifactName` no rompe la web.

## Descartado

- Fijar `releases/latest/download/<nombre>`: el nombre cambia con cada versión y quedaría desfasado.
- Leer la versión del `package.json` raíz en build: la web no se redespliega al publicar un release.
