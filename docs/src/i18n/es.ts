// Spanish copy for the marketing landing (/noteflow/es/). Must satisfy the exact
// same shape as en.ts (`Content = typeof en`) so no key is ever left untranslated.
// Technical terms and proper nouns (NoteFlow, RAG, CLI, GitHub, Markdown, theme
// names, model vendors…) are intentionally kept in their original form. Everyday
// anglicisms that have a natural Spanish word (dark-first, headless, sticky, hover,
// streaming…) are NOT: people search the way they talk (SEO).
import type { Content } from './en';

export const es: Content = {
  meta: {
    title: 'NoteFlow - Notas para desarrolladores, Markdown y agentes',
    description:
      'Un cuaderno de escritorio para personas técnicas, con modo oscuro de serie. Markdown plano en tu disco, un grafo neuronal 3D de tus notas, chat con IA agéntica, un CLI para usarlo desde la terminal y sincronización a tu manera: un repositorio privado de GitHub o la nube gestionada. Gratis y de código abierto, para Windows y Linux.',
  },
  jsonLdDescription:
    'Un segundo cerebro que vive en tu equipo, para personas técnicas: notas en Markdown, un grafo neuronal 3D, chat con IA agéntica, un CLI para la terminal y sincronización a tu manera: un repositorio privado de GitHub o la nube gestionada.',

  rail: {
    label: 'Secciones de la página',
    home: 'inicio',
    brain: 'El Cerebro',
    what: 'Qué es',
    agents: 'Agentes',
    download: 'Descargar',
    toggleTheme: 'Cambiar tema',
  },

  langSwitch: { label: 'EN', aria: 'View in English' },

  hero: {
    kicker: 'NoteFlow · El Cerebro',
    titleLead: 'Notas con',
    titleWords: [
      { pre: '', word: 'cerebro' },
      { pre: '', word: 'agentes' },
    ],
    titleLabel: 'Notas con cerebro y agentes.',
    tagline: 'App de notas para Windows y Linux. Markdown en tu disco, IA opcional y un CLI que tus agentes pueden usar.',
    download: 'Descargar para Windows y Linux',
    cta: 'Explora el cerebro ↓',
  },

  intro: {
    kicker: 'Qué es NoteFlow',
    h2: 'Notas rápidas. Cero fricción.',
    p: 'Un cuaderno de escritorio para personas técnicas, con modo oscuro de serie. Vive en la bandeja del sistema, escribe Markdown plano en tu propio disco y no estorba hasta que lo necesitas. El cerebro es opcional; la velocidad, no.',
    bestForLabel: 'Recomendado para',
    bestFor: 'Documentación y progreso de proyectos en tiempo real.',
    bestForCta: 'Míralo en notas reales →',
    mosaicAria: 'NoteFlow en clips cortos',
    toggleTheme: 'Cambia de tema',
    pauseClips: 'Pausar clips',
    playClips: 'Reproducir clips',
    cliCta: 'Referencia del CLI →',
    featuresCta: 'Cada detalle →',
    clips: {
      demo: { caption: 'Recorrido · toda la app', label: 'Un recorrido por la app de escritorio NoteFlow' },
      'agent-tasks': { caption: 'Tareas con agentes', label: 'Dos tareas de una checklist encargadas a un agente de IA: trabaja en su terminal, la nota muestra su progreso en vivo, la tarea terminada abre su informe y el cerebro reúne a todos tus agentes de un vistazo' },
      agents: { caption: 'Agente IA · CLI', label: 'Tu agente de IA escribe en tus notas: desde una terminal ejecuta noteflow sections y noteflow add, y la tarea aparece en vivo en NoteFlow' },
      'sections-tab': { caption: 'Ctrl+Tab · secciones', label: 'Ctrl+Tab recorriendo las secciones de una nota' },
      'temp-note': { caption: 'Ctrl+Shift+N · nota temporal', label: 'Ctrl+Shift+N abre una nota temporal que se borra sola a las 24 horas' },
      kanban: { caption: '/kanban · arrastra', label: 'Un tablero kanban dentro de una nota, con una tarjeta arrastrada a otra columna' },
      sticky: { caption: 'Nota adhesiva · secciones', label: 'Una nota adhesiva flotante cambiando de sección desde su título' },
      'section-preview': { caption: 'Al pasar el ratón · vista previa', label: 'Al pasar el ratón por el mapa de secciones de una nota se previsualiza esa sección' },
      mobile: { caption: 'App para Android', label: 'La app de NoteFlow para Android: un móvil en el centro recorre las pestañas de una nota —vista general, kanban, tareas y una tabla— con la barra lateral y el cerebro en los móviles de los lados' },
      themes: { caption: '14 temas', label: 'Cambiando entre varios temas de NoteFlow' },
    },
  },

  brain: {
    kicker: 'El Cerebro · IA local',
    h2: `Cada nota se convierte en <em style="font-style:italic;">una neurona.</em>`,
    p: `Un índice semántico convierte tus notas en un grafo vivo. La estructura que construiste se cablea con líneas sólidas; las relaciones que encontró la IA se encienden como sinapsis a través del núcleo. Haz una pregunta y las notas que usó <span style="color:var(--ink-strong);">brillan</span>.`,
    chatHeader: 'Chat — anclado en tus notas',
    chatHint: 'Haz una pregunta abajo.<br />Mira cómo el cerebro ilumina las notas de las que lee.',
    tryAsking: 'Prueba a preguntar',
    hoverHint: 'arrastra · rueda para acercar · señala una nota',
    contentOn: 'Capa de contenido · activada',
    contentOff: 'Capa de contenido · desactivada',
    cards: [
      { tag: '01 / GRAFO', title: 'Dos capas de conexiones', p: 'Las líneas sólidas son la jerarquía que construiste. Las sinapsis tenues son lo que notó la IA — incluso entre grupos distintos.' },
      { tag: '02 / CHAT', title: 'Chatea con tus notas', p: 'Las respuestas RAG se escriben en directo, con citas clicables, y el agente puede crear, mover y organizar notas por ti.' },
      { tag: '03 / PRIVADO', title: '100% local y tuyo', p: 'El índice semántico nunca sale de tu máquina. La IA es gratis: inicia sesión con ChatGPT, Claude o Copilot, usa tu propia clave o ejecuta Ollama.' },
    ],
    aiCta: 'Cómo funciona la IA →',
  },

  agents: {
    kicker: 'Agentes · Tareas con agentes',
    h2: `Tus agentes de IA pueden <em style="font-style:italic;">leer y escribir tus notas.</em>`,
    p: `Encarga una tarea de tu checklist a Claude Code, Codex, Gemini CLI u OpenCode. El agente la empieza, informa y la entrega escribiendo en tu propia nota; NoteFlow lo convierte en una vista que se lee de un vistazo.`,
    cli: `Todo pasa por el CLI de NoteFlow: el agente ejecuta <code>noteflow task start 3fk9q</code> para recoger la tarea y <code>noteflow task finish 3fk9q</code> para entregarla, y todo queda en ficheros Markdown junto a tu nota.`,
    noteFolder: 'lanzamiento-web-K3fQ9xLp/',
    agentMdHint: 'un bloque por tarea',
    docsIntro: 'Guía de inicio y referencia.',
    reportHeading: '## Informe',
    states: {
      open: 'Sin encargar',
      queued: 'En cola',
      running: 'En curso',
      waiting: 'Te necesita',
      review: 'Para revisar',
      done: 'Hecha',
    },
    tasks: {
      links: { title: 'Arreglar los enlaces rotos de /pricing' },
      notes: { title: 'Escribir las notas de versión a partir del changelog', sub: 'Agrupando cambios por tema' },
      dark: { title: 'Añadir el modo oscuro a la documentación', sub: '¿Sigo la preferencia del sistema o añado un conmutador?' },
      videos: { title: 'Comprimir los vídeos de la portada', sub: '−62 % de peso; revisa la calidad del segundo clip' },
      translate: { title: 'Traducir la guía de inicio al inglés' },
      review: { title: 'Revisar con Ana el texto de la portada' },
    },
    progress: {
      notesDrafting: 'Redactando las notas',
      notesLinks: 'Comprobando los enlaces del changelog',
      notesReady: '14 cambios en 4 temas, listos para revisar',
      darkSystem: 'Sigo la preferencia del sistema',
      darkVars: 'Añadiendo las variables de color',
      darkContrast: 'Comprobando el contraste',
      videosDone: 'Vídeos comprimidos: −62 % de peso',
      translateExtract: 'Extrayendo los textos',
      translateInstall: 'Traduciendo la sección «Instalar»',
    },
    reports: {
      notes: 'Notas de versión listas: 14 cambios agrupados en 4 temas. Revisa el tono del apartado «Rendimiento».',
      videos: 'Vídeos de la portada comprimidos: de 14,2 a 5,4 MB (−62 %). Calidad revisada por ti.',
    },
    markdown: `<b>Y todo son archivos Markdown.</b> La tarea es una línea <code>- [ ]</code> de tu nota, su estado un marcador al final de esa línea y el informe del agente un <code>agent.md</code> junto a la nota. Sin base de datos ni servidor: lo puedes abrir y editar con cualquier editor.`,
    cta: 'Cómo funcionan las tareas con agentes →',
    aria: {
      demo: 'Ejemplo: seis tareas de una nota encargadas a agentes de IA, como archivos Markdown en disco y como la vista que NoteFlow dibuja con ellos',
      files: 'Los archivos de la nota en disco',
      view: 'Las tareas en NoteFlow',
    },
  },

  faq: {
    kicker: 'Preguntas frecuentes',
    h2: 'Respuestas cortas.',
    items: [
      {
        q: '¿Funciona sin internet?',
        a: 'Sí. Tus notas son archivos en tu disco, así que escribir, buscar y organizar no necesitan conexión. Internet solo hace falta para lo opcional: sincronizar con GitHub o NoteFlow Cloud, chatear con un proveedor de IA en la nube y descargar una vez el modelo del índice semántico. Con Ollama, hasta el chat funciona sin conexión.',
      },
      {
        q: '¿Dónde se guardan mis notas?',
        a: 'En una carpeta de tu disco, como archivos Markdown normales: <code>~/noteflow-notes</code> en Windows y <code>~/.local/share/noteflow-notes</code> en Linux (puedes cambiarla en Ajustes). Sin base de datos ni cuenta obligatoria: cualquier editor puede abrirlas. Solo salen de tu equipo si activas la sincronización, con un repositorio privado tuyo de GitHub o con NoteFlow Cloud, cifradas.',
      },
      {
        q: '¿Pueden leerlas Claude Code o Codex?',
        a: 'Sí, con el CLI de NoteFlow: cualquier agente que use la terminal —Claude Code, Codex, Gemini CLI, OpenCode— puede leer, crear y editar tus notas y encargarse de tareas de tus checklists. El CLI viene con el instalador de Windows y el paquete <code>.deb</code> y necesita Node.js 18 o superior; la versión de la Microsoft Store no lo trae.',
      },
      {
        q: '¿Es gratis?',
        a: 'Sí, y de código abierto (GPL-3.0). Todo lo esencial es gratis: las notas, el cerebro, el CLI, las tareas con agentes y la sincronización con tu propio GitHub. La IA también es gratis: inicia sesión con tu suscripción de ChatGPT, Claude o GitHub Copilot, usa tu propia clave API o ejecuta Ollama. El único <a href="{pricing}">plan de pago</a>, NoteFlow Cloud, es solo comodidad: puedes sincronizar gratis con tu propio repositorio de GitHub.',
      },
      {
        q: '¿Funciona en Linux? ¿Y en macOS?',
        a: 'En Linux sí: hay paquete <code>.deb</code> y AppImage. En Windows, instalador o Microsoft Store. macOS aún no tiene soporte oficial.',
      },
      {
        q: '¿Hay app para el móvil?',
        a: `Sí, para Android: <a href="https://play.google.com/store/apps/details?id=com.yagoidz.noteflow" target="_blank" rel="noopener">NoteFlow en Google Play</a>. Se sincroniza con el mismo repositorio de GitHub o la misma cuenta de NoteFlow Cloud que la app de escritorio, así que tienes las mismas notas en el móvil y en el ordenador. Para iPhone aún no hay versión; llegará más adelante.`,
      },
    ],
  },

  download: {
    kicker: 'Gratis · Abierto · Privado',
    h2: `Dale un <em style="font-style:italic;">cerebro</em> a tus notas.`,
    windows: 'Descargar para Windows',
    linux: 'Descargar para Linux',
    winStoreNote: `¿Prefieres la Microsoft Store? <a href="https://apps.microsoft.com/detail/9NLP519T4X5F" target="_blank" rel="noopener" style="color:var(--ink);text-decoration:underline;text-underline-offset:3px;">Instálala desde allí</a>: Windows no muestra el aviso, pero esa versión no trae el CLI y no puede abrirse sola al iniciar Windows.`,
    versionLabel: 'Última versión',
    winNote: `Windows puede avisar del instalador: aún no está firmado, no es inseguro — el código es abierto y está en GitHub. Pulsa <strong style="font-weight:500;color:var(--detail);">Más información → Ejecutar de todas formas</strong>.`,
    footer: {
      brand: 'NoteFlow',
      tagline: 'Agiliza la experiencia.',
      groups: {
        docs: 'Documentación',
        project: 'Proyecto',
        legal: 'Legal',
      },
      cliDocs: 'Documentación del CLI',
      aiDocs: 'Cómo funciona la IA',
      featuresDocs: 'Funcionalidades',
      agentsDocs: 'Agentes de IA',
      claudeDocs: 'NoteFlow en Claude',
      stickyLinuxDocs: 'Notas adhesivas para Linux',
      notesDocs: 'Notas',
      pricingDocs: 'Precios',
      source: 'Código',
      privacy: 'Privacidad',
      terms: 'Términos',
      legalNotice: 'Aviso legal',
      cookies: 'Cookies',
      copyright: '© 2026 · App de notas técnicas',
    },
  },

  chatPresets: [
    {
      q: '¿Cómo se conectan RAG y los agentes en mis notas?',
      a: 'Tu nota de “Arquitecturas RAG” enlaza estrechamente con “Bucles agénticos” — la recuperación alimenta el contexto del agente, y ambas remiten a tu trabajo de “Evaluación de LLMs”. El hilo llega incluso a tu borrador “Blog: segundo cerebro”.',
      cites: ['rag', 'agents', 'eval', 'blog-brain'],
      citeLabels: ['Arquitecturas RAG', 'Bucles agénticos', 'Evaluación de LLMs'],
    },
    {
      q: 'Resume lo que sé sobre el frontend.',
      a: 'Lo llevan dos notas: “Patrones de React” (hooks, rendimiento, estado) y “Arquitectura CSS”. Están muy relacionadas — tus notas de rendimiento se apoyan en las mismas ideas de estructura que tu capa de CSS.',
      cites: ['react-patterns', 'css-arch'],
      citeLabels: ['Patrones de React', 'Arquitectura CSS'],
    },
    {
      q: 'Organiza mis notas de IA en un grupo.',
      a: 'Hecho. Reuní tus cuatro notas sueltas de IA — “Arquitecturas RAG”, “Bucles agénticos”, “Embeddings” y “Evaluación de LLMs” — en un nuevo grupo “Investigación”, y enlacé las dos que no paraban de citarse entre sí. Tu cerebro acaba de ganar un nuevo núcleo.',
      cites: ['rag', 'agents', 'embeddings', 'eval'],
      citeLabels: ['Arquitecturas RAG', 'Bucles agénticos', 'Embeddings', 'Evaluación de LLMs'],
    },
  ],
};
