# El CLI guarda sus tokens en base64 y los protege con el permiso 0600 de settings.json

Fecha: 2026-10-11 · Ámbito: `cli/noteflow.js`

## Decisión

La app cifra sus secretos con `safeStorage`. El CLI, un proceso Node sin `safeStorage`, guarda su token
de GitHub (`githubSync.encryptedToken` o la copia `cliGithubToken`) y su refresh token de Cloud
(`cliAccount.refreshToken`) solo en base64. Lo que los protege es el permiso del fichero: en Linux y
macOS el CLI deja `settings.json` en `0600` al arrancar cualquier comando (`restrictSettingsPerms()`) y
en cada escritura (tmp creado ya en `0600`).

## Motivo

El modelo de amenaza es el de `gh` o `~/.ssh`: proteger frente a otros usuarios locales, no frente a
procesos del mismo usuario.

## Descartado

- Cifrar como la app con `safeStorage`: es de Electron y el CLI es un proceso Node independiente (también
  en instalaciones headless con `cli/install-cli.sh`), sin acceso a él.
