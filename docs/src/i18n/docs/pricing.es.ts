// Copy en español de la página /pricing — debe satisfacer la forma de pricing.en.ts.
// Los datos (planes, estado de Cloud) salen de `.agents/context/monetization.md` —
// incluidas las cifras de precio de `plans` y los bullets de cloud: mantenerlas en sync
// con `.agents/context/monetization.md` § "Precios" y § "Visión de producto", y con las
// variantes de Lemon Squeezy. El checkout sigue mostrando el precio final. No hay plan
// de IA: la sección `ai` solo cuenta que la IA es gratis con el proveedor del usuario.
import type { PricingContent } from './pricing.en';

export const pricingEs: PricingContent = {
  meta: {
    title: 'Precios de NoteFlow — gratis para siempre, IA incluida, y NoteFlow Cloud opcional',
    description:
      'NoteFlow es gratis y todo lo esencial lo seguirá siendo, la IA incluida, con el proveedor que ya tienes: tu suscripción de ChatGPT, Claude o GitHub Copilot, tu propia clave API u Ollama. El único plan de pago es NoteFlow Cloud (nube cifrada gestionada), por pura comodidad: la sincronización con GitHub sigue siendo gratis.',
  },

  hero: {
    kicker: 'NoteFlow · Precios',
    h1: 'Gratis.<br />Siempre.',
    tagline:
      'Todo lo esencial es gratis y lo seguirá siendo, la IA incluida. El único plan de pago compra comodidad, no capacidad: puedes sincronizar gratis con tu propio repositorio de GitHub.',
  },

  toc: [
    { id: 'free', label: 'Gratis para siempre' },
    { id: 'plans', label: 'Planes y precios' },
    { id: 'ai', label: 'IA' },
    { id: 'cloud', label: 'NoteFlow Cloud' },
    { id: 'compare', label: 'Gratis vs Cloud' },
  ],

  free: {
    title: 'Todo lo esencial es gratis',
    intro: [
      'NoteFlow es local-first: tus notas son archivos <code>.md</code> planos en tu máquina, y todo el producto funciona sin cuenta, sin servidor y sin suscripción. Es la app completa — no un tier de prueba.',
    ],
    cards: [
      {
        title: 'Editor y organización',
        html: 'El editor markdown, grupos → carpetas → notas → secciones, plantillas, sticky notes, vistas y atajos — todo.',
      },
      {
        title: 'El Cerebro',
        html: 'El índice semántico, el grafo de notas y las secciones relacionadas funcionan <strong>100% en local</strong>: los embeddings se calculan en tu máquina, sin nube de por medio.',
      },
      {
        title: 'Chat y agente de IA',
        html: 'Inicia sesión con tu suscripción de <strong>ChatGPT</strong>, <strong>Claude</strong> o <strong>GitHub Copilot</strong>: el consumo cuenta para el plan de tu proveedor. También puedes usar tu propia clave API o ejecutar Ollama en local. <a href="%AI_PROVIDERS_URL%">Ver proveedores compatibles</a>.',
      },
      {
        title: 'Cifrado',
        html: 'Cifrado AES-256-GCM por nota con tu contraseña. Sin puerta trasera y sin plan de por medio.',
      },
      {
        title: 'GitHub Sync',
        html: 'Sincroniza entre dispositivos con tu propio repo privado de GitHub. Gratis, autogestionado, tuyo.',
      },
      {
        title: 'CLI',
        html: 'El CLI companion lee y edita las mismas notas desde tu terminal — y desde tus agentes de código.',
      },
    ],
    keep: {
      title: 'El plan suma, nunca sustituye',
      html: 'NoteFlow Cloud es una <strong>alternativa gestionada</strong> a GitHub Sync para quien no quiere montarse nada. Las vías gratuitas — GitHub Sync y el proveedor de IA que elijas — siguen siendo de primera y funcionan exactamente igual que hoy.',
    },
  },

  plans: {
    title: 'Planes y precios',
    intro: [
      'Hay un solo plan de pago, NoteFlow Cloud, y se contrata <strong>desde la propia app</strong>: Settings → Subscription, con pago mensual o anual. El checkout se abre en tu navegador y el pago lo procesa <strong>Lemon Squeezy</strong>, nuestro merchant of record.',
    ],
    perMonth: '/mes',
    perYear: '/año',
    cards: [
      {
        name: 'Gratis',
        subtitle: 'La app entera, IA incluida — sin cuenta',
        monthly: '€0',
        yearly: '€0',
      },
      {
        name: 'NoteFlow Cloud',
        subtitle: 'Nube cifrada gestionada',
        monthly: '€3.99',
        yearly: '€39.99',
      },
    ],
    note: 'Precios con IVA incluido. El precio final se muestra siempre en el checkout. El pago anual sale más barato que 12 meses al precio mensual.',
  },

  ai: {
    badge: 'Gratis',
    title: 'IA — gratis con el proveedor que ya tienes',
    intro: [
      'NoteFlow no tiene plan de IA. El chat y el agente funcionan con un proveedor que eliges en Ajustes → IA, igual en la app gratuita que con NoteFlow Cloud:',
    ],
    bullets: [
      '<strong>La vía fácil:</strong> en <strong>Tu suscripción</strong>, inicia sesión con tu plan de <strong>ChatGPT</strong>, <strong>Claude</strong> o <strong>GitHub Copilot</strong>. Sin clave API que crear; el consumo cuenta para ese plan.',
      'O pega tu propia clave API — Anthropic, OpenAI, DeepSeek, OpenRouter y más — y pagas al proveedor directamente, a sus precios.',
      'O ejecuta un modelo en local con <strong>Ollama</strong>: sin clave, sin cuenta, y nada sale nunca de tu máquina.',
      'Las peticiones van <strong>directas de tu dispositivo al proveedor que elegiste</strong>, nunca por los servidores de NoteFlow. El índice semántico se queda en tu máquina, y las secciones marcadas con <em>Ocultar de la IA</em> y las notas cifradas nunca se envían. <a href="%AI_PRIVACY_URL%">Lo que la IA nunca ve</a>. Si conectas NoteFlow Cloud a una app de IA como Claude, nuestro servidor sí descifra y envía lo que esa app pide.',
    ],
  },

  cloud: {
    badge: 'Ya disponible',
    title: 'NoteFlow Cloud — nube de notas cifrada',
    intro: [
      '<strong>NoteFlow Cloud</strong> es la sincronización gestionada: sync automática y sin manos entre dispositivos, sin la fricción de push/pull de un flujo basado en git.',
      'Tus notas van <strong>cifradas en tránsito y en reposo</strong>, y tú eliges el modelo de confianza: modo <strong>gestionado</strong> (el de por defecto — nada que recordar, inicias sesión y sincroniza solo) o <strong>cifrado de extremo a extremo privado</strong> (opt-in, se desbloquea con una passphrase más un código de recuperación, donde ni siquiera el operador puede leer tus notas).',
    ],
    bullets: [
      'Sync automática entre dispositivos — sin pushes manuales, sin esperar a un flujo de git.',
      'Dos modos de cifrado: gestionado por defecto (cero secretos que guardar) u opt-in a E2EE estricto donde las claves nunca salen de tus dispositivos.',
      '<strong>Historial de versiones de cada sección</strong>, dentro de la app: las versiones anteriores de los últimos 30 días se guardan solas, cifradas como tus notas. Compara una con el texto actual y restáurala con un clic — antes se guarda tu texto actual en el historial.',
      'Suscripción mensual o anual — <strong>€3.99/mes o €39.99/año</strong>, IVA incluido, contratada desde la propia app (Settings → Subscription).',
      'Cloud se activa solo en cuanto se completa el pago, y cada vez que inicias sesión con una cuenta que lo tiene — la primera vez solo eliges el modo de cifrado.',
      'Para quien no quiere crear y mantener un repo de GitHub solo para sincronizar notas.',
    ],
    alt: {
      title: 'GitHub Sync sigue siendo gratis',
      html: 'El <strong>GitHub Sync</strong> actual contra tu propio repo privado sigue funcionando y sigue siendo gratis — Cloud es una alternativa más cómoda por encima, no un sustituto.',
    },
  },

  compare: {
    title: 'Gratis vs NoteFlow Cloud',
    intro: [
      'El plan solo cambia cómo se sincronizan tus notas. Todo lo demás es igual en los dos, y cambiar nunca está bloqueado.',
    ],
    cols: {
      capability: 'Capacidad',
      free: 'Gratis',
      cloud: 'NoteFlow Cloud',
    },
    rows: [
      {
        capability: 'Sincronización de notas',
        free: '<strong>GitHub Sync</strong> con tu propio repo privado',
        cloud: 'Sincronización automática y cifrada (gestionada por defecto, o E2EE opt-in)',
      },
      {
        capability: 'Configuración y mantenimiento',
        free: 'Conectar tu cuenta de GitHub y un repo privado',
        cloud: 'Ninguno — te suscribes desde la app y se activa solo',
      },
      {
        capability: 'Historial de versiones',
        free: 'El historial de Git de tu repo, consultado en GitHub',
        cloud: 'Por sección, dentro de la app — 30 días, comparar y restaurar con un clic',
      },
      {
        capability: 'Chat y agente de IA',
        free: 'Gratis con tu propio proveedor — tu suscripción de ChatGPT, Claude o Copilot, una clave API u Ollama',
        cloud: 'Igual — el plan no incluye ni cambia la IA',
      },
      {
        capability: 'Todo lo demás',
        free: 'Editor, el Cerebro, cifrado, notas adhesivas, CLI',
        cloud: 'Igual',
      },
    ],
  },
};
