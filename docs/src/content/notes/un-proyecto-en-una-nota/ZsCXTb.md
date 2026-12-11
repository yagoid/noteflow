# Comandos

## Desarrollo

Arrancar la web en local (se abre en http://localhost:4321):

```bash
npm run dev
```

Compilar y ver el resultado tal como se publicará:

```bash
npm run build && npm run preview
```

## Comprobaciones

Pasar los tests y el linter antes de subir cambios:

```bash
npm test && npm run lint
```

Comprobar que no hay enlaces rotos en la web compilada:

```bash
npx linkinator dist --recurse
```

## Imágenes

Convertir a WebP las fotos nuevas que manda el restaurante:

```bash
npx sharp-cli -i fotos/*.jpg -o public/img/ -f webp -q 80
```

## Publicar

Desplegar a producción desde la rama principal:

```bash
git push origin main
```

Desplegar una vista previa sin tocar producción:

```bash
npx netlify deploy --dir=dist
```
