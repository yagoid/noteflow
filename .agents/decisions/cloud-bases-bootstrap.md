# El bootstrap de bases de Cloud se hace una vez, con una bandera y un registro de carpetas fallidas

Fecha: 2026-11 · Ámbito: `electron/cloudSyncLogic.ts` (`needsBasesBootstrap`, `synthesizeBootstrapBases`, `nextBootstrapPending`), espejo en `cli/noteflow.js`

## Decisión

Un dispositivo con estado previo y sin `basesBootstrapped` hace un pull completo desde `seq` 0 con lápidas
y pasa toda carpeta local por la rama de tres vías con bases sintetizadas. La bandera se escribe en el
mismo patch que avanza `pullSeq`. Las carpetas que fallan guardan el contexto de la siembra en
`basesBootstrapPending` y se reconcilian con él cuando vuelven.

## Motivo

Sin bases, un dispositivo recién actualizado que editara offline una nota repetiría la pérdida que la
fusión en tres vías corrige (la regla por carpeta pisaba las secciones que editó otro dispositivo). Las
bases supuestas de una carpeta que falla nunca se guardan: sin el registro, su reintento volvería a la
regla de fechas.

Para una fila ya vista (el remoto no cambió desde el último pull) la edición offline se conserva y se sube
sin copia: copiar ahí revertiría la nota en el caso más común, editar offline sin que nadie más la toque.

## Descartado

- Condicionar el bootstrap a «`bases` vacío»: un bootstrap abortado deja bases parciales persistidas y no
  se reintentaría nunca.
- No poner la bandera mientras falle alguna carpeta: un error de disco permanente haría una reconciliación
  completa en cada pull para siempre.
