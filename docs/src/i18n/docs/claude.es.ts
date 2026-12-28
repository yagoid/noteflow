// Textos en español de la página /claude — cómo conectar NoteFlow a Claude. La forma la define claude.en.ts (ahí está
// con qué textos tiene que coincidir). Botones y opciones, con las palabras de oauth-consent.es.ts.
import type { ClaudeContent } from './claude.en';

export const claudeEs: ClaudeContent = {
  meta: {
    title: 'Conectar NoteFlow a Claude — NoteFlow',
    description:
      'Cómo conectar tus notas de NoteFlow Cloud a Claude: qué necesitas, los pasos, qué puede y qué no puede hacer Claude, ejemplos y solución de problemas.',
  },

  hero: {
    kicker: 'NoteFlow · Claude',
    h1: 'NoteFlow<br />en Claude.',
    tagline: 'Conecta tus notas de NoteFlow Cloud a Claude para que pueda leerlas y, si le dejas, editarlas.',
  },

  toc: [
    { id: 'what', label: 'Para qué sirve' },
    { id: 'connect', label: 'Conectar' },
    { id: 'examples', label: 'Ejemplos' },
    { id: 'can-do', label: 'Qué puede hacer' },
    { id: 'data', label: 'Tus datos' },
    { id: 'disconnect', label: 'Cambiar o desconectar' },
    { id: 'problems', label: 'Problemas' },
  ],

  what: {
    title: 'Para qué sirve',
    intro: 'El conector de NoteFlow deja que Claude use las notas que tienes en NoteFlow Cloud. Tú se lo pides en una conversación, y Claude busca la nota, la lee o escribe en ella. Es opcional, y tú eliges si Claude puede solo leer o también editar.',
    needsTitle: 'Qué necesitas',
    needs: [
      'Una cuenta de NoteFlow con el <a href="%PRICING_URL%">plan Cloud</a> activo.',
      'El cifrado <strong>Estándar</strong>. Con el cifrado <strong>Privado</strong> no funciona, porque NoteFlow no puede leer tus notas.',
      'Tus notas sincronizadas con NoteFlow Cloud. Claude no ve las que están solo en tu dispositivo.',
      'Una cuenta de Claude.',
    ],
  },

  connect: {
    title: 'Conectar',
    manualTitle: 'Si no lo encuentras',
    manual: 'También puedes añadirlo a mano: en <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener">claude.ai/customize/connectors</a>, añade un conector personalizado y pega esta dirección. El plan gratuito de Claude admite un único conector personalizado.',
    addressTitle: 'dirección del conector',
    addressNote: '<strong>Esta es la única dirección oficial.</strong> No añadas otra en nombre de NoteFlow: quien esté detrás podría acceder a tus notas.',
    steps: [
      'Abre <a href="https://claude.ai/directory/connectors/noteflow" target="_blank" rel="noopener">NoteFlow en el directorio de Claude</a>, o búscalo allí por su nombre.',
      'Añádelo y pulsa <strong>Conectar</strong>. Se abre la página de NoteFlow.',
      'Escribe el email de tu cuenta de NoteFlow y, después, el código que te enviamos.',
      'Elige <strong>Solo leer</strong> o <strong>Leer y editar</strong>.',
      'Pulsa <strong>Permitir</strong>. Vuelves a Claude, con NoteFlow conectado.',
    ],
    after: 'Después funciona también en las apps de Claude para móvil y escritorio.',
  },

  examples: {
    title: 'Ejemplos',
    intro: 'Escribe a Claude como siempre. Si no usa tus notas, nombra NoteFlow.',
    items: [
      {
        title: 'Buscar algo',
        prompt: 'Busca en mis notas de NoteFlow lo que escribí sobre el viaje a Oporto.',
        result: 'Claude busca en tus notas, lee las que coinciden y te contesta con lo que dicen. Basta con <strong>Solo leer</strong>.',
      },
      {
        title: 'Guardar algo en una nota nueva',
        prompt: 'Hazme un plan de comidas para esta semana y guárdalo en NoteFlow, en una nota nueva llamada «Menú semanal».',
        result: 'Claude escribe el plan y crea la nota. Necesita <strong>Leer y editar</strong>.',
      },
      {
        title: 'Poner al día una lista',
        prompt: 'En mi lista de la compra de NoteFlow, añade «Comprar leche» y marca «Pan».',
        result: 'Claude busca la lista, añade una tarea y marca la otra. Necesita <strong>Leer y editar</strong>.',
      },
    ],
  },

  canDo: {
    title: 'Qué puede hacer y qué no',
    readTitle: 'Con «Solo leer»',
    read: [
      'Ver la lista de tus notas.',
      'Buscar en ellas, también en las archivadas. Encuentra las que tienen todas las palabras, no ideas parecidas.',
      'Leer notas enteras o solo una sección.',
    ],
    editTitle: 'Con «Leer y editar», además',
    edit: [
      'Crear notas y añadir secciones.',
      'Añadir texto o tareas a una sección.',
      'Sustituir un texto por otro.',
      'Marcar y desmarcar tareas.',
    ],
    cannotTitle: 'Lo que no puede hacer',
    cannot: [
      'Borrar notas ni secciones.',
      'Añadir imágenes.',
      'Asignar tareas a agentes.',
    ],
    unseenTitle: 'Lo que no ve',
    unseen: [
      'Las secciones con «Ocultar de la IA».',
      'El contenido de las notas cifradas.',
      'Las imágenes.',
      'Las notas compartidas.',
    ],
  },

  data: {
    title: 'Qué pasa con tus datos',
    paragraphs: [
      'Cuando Claude pide algo, <strong>el servidor de NoteFlow descifra</strong> las notas necesarias para responder y envía el resultado a <strong>Anthropic</strong>, la empresa de Claude. Anthropic recibe también la dirección de correo de tu cuenta de NoteFlow. A partir de ahí se aplican las condiciones de Anthropic. Los detalles están en nuestra <a href="%PRIVACY_URL%">política de privacidad</a>.',
      'Claude puede equivocarse al editar, así que revisa sus cambios. Durante un máximo de 30 días puedes volver a una versión anterior, desde el historial de versiones de la app de NoteFlow.',
    ],
  },

  disconnect: {
    title: 'Cambiar lo que puede hacer o desconectarlo',
    paragraphs: [
      'Abre <a href="%APPS_URL%">la página de apps de IA conectadas</a> e inicia sesión con tu cuenta de NoteFlow. Ahí ves qué puede hacer cada app y puedes desconectarla.',
      'Para cambiar entre <strong>Solo leer</strong> y <strong>Leer y editar</strong>, desconecta Claude en esa página y vuelve a conectar NoteFlow desde Claude.',
      'Al desconectarlo, Claude ya no puede leer ni editar tus notas, pero puede conservar lo que ya leyó.',
    ],
  },

  problems: {
    title: 'Si algo no funciona',
    items: [
      {
        title: 'El código no llega',
        html: 'Mira en la carpeta de spam. Comprueba que has escrito el email de tu cuenta de NoteFlow: en la app, está en Ajustes → Cuenta.',
      },
      {
        title: 'No tienes el plan Cloud',
        html: 'El conector solo funciona con el plan Cloud activo. Mira <a href="%PRICING_URL%">qué incluye</a>.',
      },
      {
        title: 'Usas el cifrado Privado',
        html: 'El conector no funciona con el cifrado Privado, porque NoteFlow no puede leer tus notas. Necesita el cifrado Estándar.',
      },
      {
        title: 'No aparecen tus notas',
        html: 'Comprueba que están sincronizadas con NoteFlow Cloud y que conectaste Claude con la misma cuenta de NoteFlow que usas en la app. Si solo faltan algunas, mira <a href="#can-do">lo que Claude no ve</a>.',
      },
      {
        title: 'Claude no puede editar',
        html: 'Seguramente elegiste «Solo leer». <a href="#disconnect">Desconéctalo y vuelve a conectarlo</a>, y elige «Leer y editar».',
      },
      {
        title: 'Ya lo habías añadido a mano',
        html: 'Sigue funcionando, no tienes que hacer nada. Si lo añades también desde el directorio, puede salirte dos veces: quita en Claude el que añadiste a mano.',
      },
    ],
    support: '¿Sigue sin funcionar? Cuéntanoslo en <a href="%ISSUES_URL%" target="_blank" rel="noopener">GitHub</a>. Lo que escribas ahí lo puede leer cualquiera: no incluyas notas privadas ni códigos.',
  },
};
