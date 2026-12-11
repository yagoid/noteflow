# Documentación

## Decisiones

| Decisión | Motivo | Fecha |
|---|---|---|
| Web estática con Astro | Carga rápida y sin servidor que mantener; el restaurante solo cambia la carta | 2026-11-04 |
| Reservas por correo, sin sistema de reservas | Menos de veinte reservas por semana; un sistema de pago no compensa todavía | 2026-11-06 |
| Carta en un fichero JSON | El restaurante la cambia cada temporada y así se edita sin tocar el diseño | 2026-11-12 |
| Fotos en WebP | La galería pesaba 9 MB en JPG; en WebP, 2 MB | 2026-11-20 |

## Dónde vive cada cosa

| Qué | Dónde |
|---|---|
| Código | Repositorio privado en GitHub, rama main |
| Despliegue | Netlify: cada push a main publica la web |
| Dominio | En el registrador, renovación automática en marzo |
| Correo de reservas | La cuenta del restaurante; las reservas llegan con el asunto «Reserva web» |
| Claves y contraseñas | En el gestor de contraseñas, carpeta «La Brasa». Nunca en esta nota |

## Para volver al proyecto

1. Leer Pendiente y el final del Registro.
2. Arrancar la web con el primer comando de Comandos.
3. Revisar Errores antes de tocar nada.
