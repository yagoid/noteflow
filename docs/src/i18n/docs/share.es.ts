// Copia en español de /share, la página que abre un enlace para invitar a una nota compartida. Debe
// satisfacer la forma de share.en.ts (ahí está lo que la página no puede saber y no debe decir).
// Etiquetas de la app: src/i18n/es/shared.ts y sidebar.ts.
import type { ShareContent } from './share.en';

export const shareEs: ShareContent = {
  meta: { open: 'Invitación a una nota compartida — NoteFlow', early: 'Las notas compartidas aún no han salido — NoteFlow' },
  langSwitch: { label: 'English', aria: 'View in English' },
  copy: {
    label: 'Copiar enlace',
    done: 'Copiado. Pégalo en NoteFlow.',
    failed: 'El navegador no nos ha dejado copiarlo. Copia la dirección de esta página, entera.',
  },
  openApp: {
    label: 'Abrir en NoteFlow',
    unopened: '¿No se ha abierto? Copia el enlace y pégalo en NoteFlow. Tienes los pasos justo debajo.',
  },
  noScript: 'Copia la dirección de esta página de la barra del navegador, entera: la invitación es lo que va detrás de <code>#</code>.',

  open: {
    description: 'Te invitan a una nota compartida. Se abre en NoteFlow, una app de notas gratuita para Windows y Linux.',
    title: 'Te invitan a una nota compartida',
    titleNoScript: 'Abrir una nota compartida',
    lede: 'La lees, y la editas si te dejan, en <strong>NoteFlow</strong>, una app de notas gratuita para Windows y Linux. En el navegador no se abre.',
    steps: [
      'Abre NoteFlow en tu ordenador. ¿No lo tienes? <a href="%DOWNLOAD_URL%">Descárgalo</a>, es gratis.',
      'Haz <strong>clic derecho</strong> en el botón <kbd>+</kbd> y elige <strong>Abrir nota compartida…</strong>',
      'Pega el enlace. Antes de unirte verás quién te invita y a qué nota.',
    ],
    facts: [
      '<strong>Unirte es gratis.</strong> Solo necesitas una cuenta de NoteFlow, que se crea con tu correo, y que te invite alguien con NoteFlow Cloud. El plan solo le hace falta a quien invita: tú no pagas nada.',
      '¿No ves <strong>Abrir nota compartida…</strong>? Actualiza NoteFlow.',
      '¿Estás en el móvil? En la app de Android, <strong>Abrir nota compartida…</strong> está en el menú <kbd>⋯</kbd> de debajo de la lista de notas.',
      'El enlace caduca 7 días después de crearse. Quien lo tenga puede unirse, así que no lo reenvíes.',
    ],
    more: '<a href="%MORE_URL%">Cómo funcionan las notas compartidas</a>',
  },

  early: {
    description: 'Este enlace invita a una nota compartida, algo que NoteFlow todavía está probando.',
    title: 'Las notas compartidas aún no han salido',
    titleNoScript: 'Las notas compartidas aún no han salido',
    lede: 'Este enlace es de una nota compartida de <strong>NoteFlow</strong>, una app de notas para Windows y Linux. Todavía las estamos probando con unas pocas personas, y la versión que se puede descargar hoy no las abre.',
    testers: '¿Las estás probando?',
    steps: [
      'Abre NoteFlow y haz <strong>clic derecho</strong> en el botón <kbd>+</kbd>.',
      'Elige <strong>Abrir nota compartida…</strong> y pega el enlace.',
    ],
    facts: [
      '<strong>Unirte es gratis.</strong> Solo necesitas una cuenta de NoteFlow, que se crea con tu correo, y que te invite alguien con NoteFlow Cloud. El plan solo le hace falta a quien invita: tú no pagas nada.',
      'En la app de Android, <strong>Abrir nota compartida…</strong> está en el menú <kbd>⋯</kbd> de debajo de la lista de notas.',
      'Si esa opción no está, tu NoteFlow no puede abrir el enlace, y actualizarlo de momento no sirve.',
      'Los enlaces caducan a los 7 días: cuando salgan las notas compartidas te hará falta uno nuevo.',
    ],
    more: '<a href="%HOME_URL%">Qué es NoteFlow</a>',
  },

  none: {
    title: 'Este enlace no trae ninguna invitación',
    text: 'Una invitación termina en <code>#</code> y un código largo, y esta dirección no lo tiene. Lo más probable es que se cortara al copiarla: vuelve al mensaje y cópiala entera, o pide que te la envíen otra vez.',
  },
  broken: {
    title: 'Esta invitación está incompleta',
    text: 'El código que va detrás de <code>#</code> no es correcto: le falta una parte o le sobra algo. Vuelve al mensaje y copia el enlace entero, o pide uno nuevo.',
  },
  home: '<a href="%HOME_URL%">Qué es NoteFlow</a>',
  privacy: 'Esta página no envía ni guarda la invitación, y no puede ver la nota. <a href="%PRIVACY_URL%">Privacidad</a>',
};
