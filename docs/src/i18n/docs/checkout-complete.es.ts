// Textos en español de la página /checkout-complete (adonde Stripe Checkout manda al comprador
// tras pagar). La forma la define checkout-complete.en.ts. Las etiquetas de la app que cita
// (Ajustes → Cuenta, Actualizar, Gestionar suscripción) son las de src/i18n/es/settings.ts de
// este repo.
import type { CheckoutCompleteContent } from './checkout-complete.en';

export const checkoutCompleteEs: CheckoutCompleteContent = {
  meta: {
    title: 'Pago recibido — NoteFlow Cloud',
    description:
      'Tu pago de NoteFlow Cloud se ha completado. Vuelve a NoteFlow: Cloud se activa solo en unos segundos.',
  },

  hero: {
    kicker: 'NoteFlow Cloud · Pago',
    h1: 'Pago<br />recibido.',
    tagline: 'Gracias por suscribirte a NoteFlow Cloud. Puedes cerrar esta pestaña y volver a NoteFlow.',
  },

  next: {
    title: 'De vuelta en NoteFlow',
    html: 'NoteFlow Cloud <strong>se activa solo en unos segundos</strong>, sin nada que copiar ni activar. La primera vez, la app te pide que elijas cómo se cifran tus notas.',
  },

  items: [
    '¿Aún no está activo? En NoteFlow, ve a <strong>Ajustes → Cuenta</strong> y pulsa <strong>Actualizar</strong>.',
    'El <strong>recibo</strong> te llega por correo de <strong>Link</strong>, el checkout de Stripe, que procesa el pago. En el extracto de tu tarjeta, el cargo aparece como <code>LINK.COM* NOTEFLOW</code>.',
    'Para cancelar, cambiar de tarjeta o descargar facturas, abre <strong>Ajustes → Cuenta → Gestionar suscripción</strong> en la app.',
  ],

  help: '¿Algún problema con el pago? Contacta con el soporte de Link desde el correo de tu recibo, o escríbenos a <strong>yago.igle@gmail.com</strong>. Planes y precios: <a href="%PRICING_URL%">precios</a>.',
};
