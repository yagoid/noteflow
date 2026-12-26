// Copia en español de /oauth/consent, donde alguien deja que una app de IA lea sus notas, o también las edite. Debe
// satisfacer la forma de oauth-consent.en.ts (ahí está qué se rellena y qué no se puede decir).
// Etiquetas de la app: src/i18n/es/.
import type { OauthConsentContent } from './oauth-consent.en';

export const oauthConsentEs: OauthConsentContent = {
  meta: { title: 'Conectar una app de IA — NoteFlow', description: 'Decide si una app de IA puede leer tus notas de NoteFlow Cloud, o también editarlas.' },
  langSwitch: { label: 'English', aria: 'View in English' },

  email: {
    title: 'Una app de IA quiere usar tus notas',
    lede: 'Inicia sesión en NoteFlow para ver qué app es y elegir qué podrá hacer. Al iniciar sesión todavía no le das permiso.',
    appsTitle: 'Apps de IA conectadas a tus notas',
    appsLede: 'Inicia sesión en NoteFlow para ver qué apps pueden usar tus notas y desconectar las que ya no quieras.',
    label: 'El email de tu cuenta',
    send: 'Envíame un código',
    haveCode: 'Ya tengo un código',
    lost: '¿Te ha traído aquí Claude u otra app de IA? Su petición no ha llegado. Vuelve a la app y conecta NoteFlow otra vez.',
  },
  code: {
    title: 'Mira tu correo',
    lede: 'Escribe el código que enviamos a <strong>%EMAIL%</strong>.',
    label: 'Código',
    submit: 'Continuar',
    resend: 'Enviar otro código',
    otherEmail: 'Usar otro email',
  },

  consent: {
    title: '¿Dejas que %APP% use tus notas?',
    account: 'Cuenta de NoteFlow: <strong>%EMAIL%</strong>',
    choice: '¿Qué podrá hacer?',
    read: {
      title: 'Solo leer',
      text: 'Ver la lista de tus notas de NoteFlow Cloud (título, etiquetas, fechas, grupo y carpeta), leerlas y buscar en ellas.',
    },
    edit: {
      title: 'Leer y editar',
      text: 'También crear notas y secciones, añadir texto y tareas, cambiar o quitar texto y marcar tareas. Durante 30 días puedes volver a una versión anterior, desde el historial de versiones de la app.',
    },
    never: '<strong>En ningún caso podrá</strong> borrar notas, ni ver o cambiar las notas compartidas, lo que hay dentro de tus notas cifradas o las secciones con «Ocultar de la IA».',
    path: 'Lo que lea pasa por el servidor de NoteFlow, que lo descifra, y llega a <strong>%COMPANY%</strong>, la empresa de %APP%. También le llega el email de esta cuenta. A partir de ahí se aplican las condiciones de %COMPANY%.',
    plan: 'Necesitas el plan Cloud con cifrado <strong>Estándar</strong>. Con el cifrado <strong>Privado</strong> no funciona, porque NoteFlow no puede leer tus notas.',
    remove: 'Puedes desconectarla cuando quieras en <a href="%APPS_URL%" target="_blank" rel="noopener">%APPS_ADDRESS%</a>.',
    warning: 'Permítelo solo si acabas de conectar NoteFlow desde %APP%. Si alguien te ha enviado este enlace, no lo hagas.',
    allow: 'Permitir',
    deny: 'No permitir',
    otherAccount: '¿No es tu cuenta? Elige «No permitir» y vuelve a conectar desde %APP%.',
  },
  again: {
    title: '%APP% ya tiene tu permiso',
    lede: 'Se lo diste antes, con la cuenta <strong>%EMAIL%</strong>, y sigue valiendo lo que elegiste entonces: solo leer, o leer y editar. Continúa para terminar de conectarla.',
    warning: 'Continúa solo si acabas de conectar NoteFlow desde %APP%. Si alguien te ha enviado este enlace, cierra esta página.',
    go: 'Continuar a %APP%',
    remove: '¿Quieres cambiar lo que puede hacer? Desconéctala en <a href="%APPS_URL%" target="_blank" rel="noopener">%APPS_ADDRESS%</a> y vuelve a conectar NoteFlow desde %APP%. Si ya no quieres que use tus notas, basta con desconectarla.',
  },
  leaving: { title: 'Volviendo a %APP%', lede: 'Si no se abre sola, usa el botón.', go: 'Abrir %APP%' },

  stranger: {
    title: 'Esta app no se puede conectar',
    lede: 'El permiso iría a <strong>%HOST%</strong>, y esa no es la dirección de ninguna app de IA que funcione con NoteFlow. De momento son %KNOWN_APPS%.',
    warning: 'Puede que use el nombre de una que conoces: eso lo puede hacer cualquiera.',
    deny: 'Rechazar la petición',
  },
  otherServer: {
    title: 'Otro servidor pide tus notas',
    lede: 'Esta petición no es del conector de NoteFlow. Viene de <strong>%HOST%</strong>, que recibiría el permiso para usar tus notas.',
    warning: 'La hemos parado y no se ha compartido nada. En tu app de IA, quita el conector que te ha traído aquí.',
  },
  notOurs: {
    title: 'Esta petición no vale',
    lede: 'No es para el conector de NoteFlow, o ha caducado. No hemos dado ningún permiso. Vuelve a la app de IA y conecta NoteFlow otra vez.',
  },
  rejected: { title: 'Petición rechazada', lede: 'No le hemos dado ningún permiso a esa app. Ya puedes cerrar esta página.' },
  expired: {
    title: 'Esta petición ya no vale',
    lede: 'Ha caducado o ya se respondió. Una petición dura solo unos minutos: vuelve a la app de IA y conecta NoteFlow otra vez.',
  },
  broken: {
    title: 'Esta dirección no está completa',
    lede: 'A la petición le falta una parte o ha cambiado. Vuelve a la app de IA y conecta NoteFlow otra vez.',
  },
  stopped: {
    title: 'Hemos parado aquí',
    lede: 'El permiso iba a salir hacia una dirección que no esperábamos, así que no lo hemos enviado. Mira tus apps conectadas y desconecta las que no reconozcas.',
    link: 'Ver las apps conectadas',
  },
  failed: { title: 'NoteFlow no responde', lede: 'Has iniciado sesión, pero no hemos podido cargar lo demás. Comprueba tu conexión y vuelve a intentarlo.', retry: 'Volver a intentarlo' },

  apps: {
    title: 'Apps de IA conectadas a tus notas',
    since: 'Desde el',
    noName: 'App sin nombre',
    disconnect: 'Desconectar',
    notes: 'El nombre que ves lo elige cada app. Al desconectarla ya no puede leer ni editar tus notas, pero puede conservar lo que ya leyó. Para cambiar lo que puede hacer, desconéctala y vuelve a conectar NoteFlow desde la app.',
    empty: 'Ninguna app puede leer ni editar tus notas.',
  },

  noScript: { title: 'Esta página necesita JavaScript', lede: 'Sin él no puedes iniciar sesión ni responder a la petición. Actívalo en el navegador y recarga la página.' },

  messages: {
    sending: 'Enviando el código…',
    resent: 'Te hemos enviado otro código. El anterior ya no sirve.',
    checking: 'Comprobando…',
    answering: 'Enviando tu respuesta…',
    disconnecting: 'Desconectando…',
    disconnected: 'Desconectada.',
    badEmail: 'Ese email no es correcto. Revísalo.',
    noAccount: 'No hay ninguna cuenta de NoteFlow con ese email. En la app, el tuyo está en Ajustes → Cuenta.',
    emptyCode: 'Escribe el código del correo.',
    badCode: 'Ese código no es correcto o ha caducado. Revísalo o pide otro.',
    rate: 'Demasiados intentos. Espera un minuto y vuelve a probar.',
    signInAgain: 'Tu sesión ha terminado. Inicia sesión otra vez.',
    network: 'No hemos podido conectar. Comprueba tu conexión y vuelve a intentarlo.',
    failed: 'NoteFlow no ha podido hacerlo. Vuelve a probar en un momento.',
  },
  privacy: 'Esta página no guarda tu sesión: termina cuando sales. <a href="%PRIVACY_URL%" target="_blank" rel="noopener">Privacidad</a>',
};
