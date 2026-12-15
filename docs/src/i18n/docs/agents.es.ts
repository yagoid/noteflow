// Copy en español de la página /agents — debe satisfacer la forma de agents.en.ts.
// Las etiquetas de la app salen de src/i18n/es/ (editor.ts → agentTask, settings.ts → agents,
// brain.ts → agents.states). Los marcadores 🤖 y las claves de agent.md son literales del
// formato: no se traducen.
import type { AgentsContent } from './agents.en';

export const agentsEs: AgentsContent = {
  meta: {
    title: 'App de notas para agentes de IA — NoteFlow',
    description:
      'NoteFlow es una app de notas para agentes de IA: encarga una tarea de tu checklist a Claude Code o Codex y sigue su progreso en tu nota. Todo en Markdown.',
  },

  hero: {
    kicker: 'NoteFlow · Agentes de IA',
    h1: 'Una app de notas<br />para tus agentes de IA.',
    tagline: 'Encarga una tarea de tu checklist a Claude Code, Codex u otro agente, y mira cómo se hace en tu propia nota.',
  },

  toc: [
    { id: 'what', label: 'Qué es' },
    { id: 'send', label: 'Encargar una tarea' },
    { id: 'agents', label: 'Qué agentes' },
    { id: 'cli', label: 'El CLI' },
    { id: 'limits', label: 'Lo que no hace' },
  ],

  what: {
    title: 'Tu checklist, en manos de un agente',
    intro: [
      'En NoteFlow, cualquier tarea de una checklist de tu nota se le puede encargar a un agente de IA como <strong>Claude Code</strong> o <strong>Codex</strong>. El agente la empieza, informa de cómo va y la entrega escribiendo en tu propia nota, y NoteFlow enseña cada paso en directo, en la propia tarea.',
      'No hay ningún servicio por medio: todo son <strong>archivos Markdown</strong>. La tarea sigue siendo una línea <code>- [ ]</code> normal con un marcador al final que guarda su estado, y el progreso y el informe final del agente van a <code>agent.md</code>, un archivo de la carpeta de la nota. Cualquier editor los abre; NoteFlow los convierte en algo que se lee de un vistazo.',
    ],
    clip: {
      label: 'Dos tareas de una checklist encargadas a un agente de IA: trabaja en su terminal, la nota muestra su progreso en directo, la tarea terminada abre su informe y el cerebro reúne a todos tus agentes de un vistazo',
      caption: 'dos tareas · un agente · en directo',
      play: 'Reproducir clip',
      pause: 'Pausar clip',
    },
    filesTitle: 'Tareas.md · agent.md',
    fileLines: [
      '- [x] Arreglar la redirección del login 🤖k3f9a:done',
      '- [ ] Añadir tests del importador 🤖m2p7x:running',
      '- [ ] Actualizar el changelog 🤖q8d1w:queued',
      '',
      '<!-- task:k3f9a -->',
      'title: Arreglar la redirección del login',
      'section: Tareas',
      'state: done',
      'agent: claude',
      '---',
      '## Informe',
      'La redirección conserva la página de la que venías.',
      '<!-- /task:k3f9a -->',
    ],
    filesCaption: 'El archivo de la sección y, debajo, su bloque en agent.md',
    more: 'Todas las opciones, con detalle: <a href="%FEATURES_URL%">Funciones → Tareas con agentes</a>.',
  },

  send: {
    title: 'Cómo encargar una tarea desde una lista',
    steps: [
      {
        title: 'Actívalo',
        html: '<strong>Ajustes → Tareas con agentes → Activar las tareas con agentes.</strong> Viene apagado, y el interruptor se sincroniza entre tus dispositivos.',
      },
      {
        title: 'Pon la tarea en cola',
        html: 'Pasa el ratón por una tarea y haz clic en el robot, <strong>Encargar a un agente</strong>; otro clic la quita. O selecciona un trozo de texto y usa <strong>Enviar a un agente</strong>: las tareas de la selección se ponen en cola y el resto viaja como contexto.',
      },
      {
        title: 'Envíala',
        html: 'Una barra junto al título cuenta las tareas con agentes y ofrece <strong>Ejecutar</strong>. Ejecutar abre tu agente en la carpeta del proyecto de la nota (la primera vez te pide esa carpeta y la recuerda en este equipo). <strong>Copiar prompt</strong> (en el informe de una tarea, sobre una selección o en la vista de agentes) es el mismo encargo como texto, para pegarlo en cualquier agente. Varias tareas van <strong>Una detrás de otra</strong> o <strong>En paralelo</strong>, con un subagente cada una.',
      },
      {
        title: 'Síguela',
        html: 'La tarea enseña su estado a medida que cambia. Haz clic en él para ver el informe: una línea de tiempo de lo que hizo el agente, su pregunta si te necesita y lo que escribió al terminar.',
      },
      {
        title: 'Al terminar',
        html: 'En <strong>Ajustes → Tareas con agentes → Al terminar</strong>, elige <strong>Marcarla sola</strong> o <strong>Dejar para revisar</strong>.',
      },
    ],
    statesAria: 'Los estados de una tarea con agente, en orden',
    states: [
      { state: 'queued', label: 'En cola' },
      { state: 'running', label: 'En curso' },
      { state: 'waiting', label: 'Te necesita' },
      { state: 'review', label: 'Para revisar' },
      { state: 'done', label: 'Hecha' },
    ],
    statesNote: '<strong>Aceptada</strong> es una tarea en cola que un agente ha cogido junto con otras y aún no ha empezado: Ejecutar no la toca. <strong>Te necesita</strong> quiere decir que el agente te ha preguntado algo. <strong>Falló</strong> y <strong>Sin señal</strong> (hace rato que no se sabe nada del agente) avisan cuando algo se tuerce.',
  },

  agents: {
    title: 'Qué agentes funcionan',
    intro: 'Ejecutar abre lo que elijas en <strong>Ajustes → Tareas con agentes → Ejecutar con</strong>:',
    colKind: 'Ejecutar con',
    colAgents: 'Agentes',
    rows: [
      {
        kind: 'Terminal',
        sub: 'en la carpeta del proyecto de la nota',
        agents: 'Claude Code · Codex CLI · Gemini CLI · OpenCode · un comando personalizado',
      },
      {
        kind: 'App de escritorio',
        sub: 'se abre con el prompt escrito: pulsa Intro allí',
        agents: 'Claude Desktop · App de Codex · App de OpenCode · un enlace personalizado',
      },
    ],
    after: '<strong>Copiar prompt</strong> sirve con cualquier agente que pueda ejecutar el CLI de noteflow, en este equipo o en otro. En una terminal, Claude Code, Codex y Gemini CLI pueden arrancar con el modelo que elijas, y Claude Code con el esfuerzo que elijas.',
  },

  cli: {
    title: 'El agente informa con el CLI',
    intro: [
      'El agente no necesita ningún complemento. Usa el CLI <code>noteflow</code>, que lee y escribe los mismos archivos que la app; el prompt le dice qué tarea empezar, y <code>task start</code> le da el encargo y las reglas con el id ya puesto.',
    ],
    termTitle: 'lo que ejecuta el agente',
    termLines: [
      '$ noteflow task start k3f9a',
      '$ noteflow task report k3f9a "reproduciendo el fallo" --percent 20',
      '$ noteflow task ask k3f9a "¿Mantengo el formato antiguo de la URL?"',
      '$ noteflow task finish k3f9a --file informe.md',
      '# o, si no se puede hacer:',
      '$ noteflow task fail k3f9a "el servidor de pruebas no responde"',
    ],
    commands: [
      { cmd: 'task start', html: 'la tarea pasa a <strong>En curso</strong>' },
      { cmd: 'task report', html: 'una línea de progreso, y un porcentaje si lo da' },
      { cmd: 'task ask', html: '<strong>Te necesita</strong>, con la pregunta' },
      { cmd: 'task finish', html: '<strong>Para revisar</strong> o <strong>Hecha</strong>, con su informe' },
      { cmd: 'task fail', html: '<strong>Falló</strong>, con el motivo' },
    ],
    req: 'Necesita el <strong>CLI 2.18 o posterior</strong> y <strong>Node.js 18 o posterior</strong>. El CLI viene con el instalador de Windows y con el <code>.deb</code>. Todos los comandos: <a href="%CLI_URL%">CLI → Tareas con agentes</a>.',
  },

  limits: {
    title: 'Lo que no hace',
    items: [
      'No funciona en <strong>notas cifradas</strong> (un agente no podría leerlas) ni en <strong>archivos vinculados</strong>.',
      'No trae un agente propio: Ejecutar lanza el que ya usas, con tu cuenta de ese agente.',
      'La versión de <strong>Microsoft Store</strong> no puede abrir una terminal: ahí Ejecutar solo funciona con una app de escritorio, y Copiar prompt siempre. Tampoco trae el CLI; para usarlo con agentes, instala NoteFlow desde GitHub.',
      'En <strong>Windows</strong>, ejecutar un agente en una terminal necesita Node.js 18 o posterior instalado. Una app de escritorio, no.',
      'Un <strong>comando o enlace personalizado</strong> te pide confirmación la primera vez, y de nuevo cada vez que lo cambias.',
      'Un agente en <strong>otro equipo</strong> necesita allí el CLI, con la sincronización activa (GitHub o NoteFlow Cloud), para que la tarea y su informe viajen entre los dos.',
    ],
  },
};
