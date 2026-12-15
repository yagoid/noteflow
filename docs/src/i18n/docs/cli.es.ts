// Copy en español de la página /cli — debe satisfacer la forma de cli.en.ts.
// Sin anglicismos que tengan palabra española de uso común (headless → «desde la
// terminal» / «sin interfaz gráfica», sync → «sincronización»…): la gente busca como
// habla. Se mantienen los términos de desarrollador (CLI, script, prompt, pull/push…)
// y todo lo literal (comandos, flags dentro de <code>, mensajes del CLI).
import type { CliContent } from './cli.en';

export const cliEs: CliContent = {
  meta: {
    title: 'NoteFlow CLI — notas desde la terminal, para ti y tus agentes de IA',
    description:
      'Referencia completa del CLI de NoteFlow v%CLI_VERSION%: crea, lee, edita y organiza notas markdown desde cualquier terminal, sincroniza con GitHub o NoteFlow Cloud, encarga tareas de tus listas a agentes de IA e intégralo en scripts. Un único script Node.js, cero dependencias.',
  },

  hero: {
    kicker: 'NoteFlow · Referencia del CLI',
    h1: 'Tus notas,<br />desde la terminal.',
    tagline:
      'Todo el cuaderno desde cualquier terminal — un único script Node.js, cero dependencias, los mismos archivos que la app de escritorio.',
    termTitle: 'pi@homelab: ~',
    termLines: [
      '~ $ noteflow --help',
      'NoteFlow CLI — notas rápidas desde tu terminal',
      '',
      'uso: noteflow <comando> [opciones]',
      '',
      '  add · new · list · get · read · set · path · touch',
      '  sections · section · move · groups · folders',
      '  login · cloud · push · pull · history · task · run',
      '  migrate · self-update · status',
      '',
      '~ $ noteflow add "Funciona."',
      '✓ Añadido a "07-07-2026" · Note',
    ],
  },

  toc: [
    { id: 'install', label: 'Instalación' },
    { id: 'notes-dir', label: 'Directorio de notas' },
    { id: 'format', label: 'Formato de nota' },
    { id: 'commands', label: 'Comandos' },
    { id: 'flags', label: 'Opciones y colores' },
    { id: 'agents', label: 'Para agentes de IA' },
    { id: 'agent-tasks', label: 'Tareas con agentes' },
    { id: 'caveats', label: 'Avisos' },
    { id: 'troubleshooting', label: 'Problemas comunes' },
  ],

  install: {
    title: 'Un script, cero dependencias',
    intro: [
      'El CLI de NoteFlow es un único script Node.js independiente — <code>cli/noteflow.js</code>, sin paquetes npm. Lee y escribe los <strong>mismos archivos que la app de escritorio</strong>: mismo directorio de notas, mismo formato, sin ningún servicio en segundo plano de por medio. Por eso va perfecto en servidores, Raspberry Pi y cualquier máquina sin pantalla.',
    ],
    headlessH3: 'Linux / Raspberry Pi (sin interfaz gráfica)',
    headlessTermTitle: 'instalación',
    installCmd: 'curl -fsSL https://raw.githubusercontent.com/yagoid/noteflow/main/cli/install-cli.sh | sudo bash',
    desktopH3: 'Linux con escritorio / Windows',
    desktopP:
      'Nada que hacer — el CLI se instala automáticamente con los instaladores <code>.deb</code> y <code>.exe</code> de NoteFlow.',
    reqP: 'Único requisito: <strong>Node.js ≥ 18</strong>. El script instala también la skill del CLI para agentes de IA en <code>~/.claude/skills</code> y <code>~/.agents/skills</code>. Para actualizar más adelante, vuelve a ejecutarlo o usa <code>noteflow self-update</code> (actualiza también la skill instalada).',
  },

  notesDir: {
    title: 'Dónde viven tus notas',
    intro: [
      'El CLI opera directamente sobre el directorio de notas de NoteFlow — archivos planos en tu disco, sin base de datos:',
    ],
    colPlatform: 'Plataforma',
    colPath: 'Ruta',
    rows: [
      { platform: 'Linux', path: '~/.local/share/noteflow-notes/' },
      { platform: 'Windows / macOS', path: '~/noteflow-notes/' },
    ],
    envP:
      'La variable de entorno <code>NOTEFLOW_NOTES_DIR</code> apunta el CLI a otro directorio — útil para scripts y para hacer pruebas en un directorio aparte.',
  },

  format: {
    title: 'Formato de nota (v2 — carpeta por nota)',
    intro: [
      'Cada nota es un <strong>directorio</strong> <code>&lt;slug&gt;-&lt;id&gt;/</code> con un <code>note.md</code> (solo frontmatter: metadatos + índice de secciones) y <strong>un archivo <code>.md</code> por sección</strong> (markdown puro):',
    ],
    termTitle: 'noteflow-notes/',
    treeLines: [
      'proyecto-alpha-abc12345/',
      '  note.md       ← ancla de metadatos + índice de secciones',
      '  sec001.md     ← cuerpo de la sección "Note"',
      '  sec002.md     ← cuerpo de la sección "Tasks"',
    ],
    bullets: [
      'El contenido de cada sección vive en su propio <code>&lt;sectionId&gt;.md</code> — sin frontmatter, solo markdown.',
      'El campo <code>updated:</code> de <code>note.md</code> es la marca de tiempo canónica de sincronización de toda la nota.',
      '<code>isRawMode: true</code> significa modo texto (la app muestra el contenido tal cual, sin renderizar); <code>false</code>, modo markdown (la app lo renderiza). En ambos casos el fichero de la sección guarda markdown plano.',
      'Las notas con bloque <code>encryption:</code> en <code>note.md</code> están cifradas (la carpeta solo contiene <code>note.md</code>) — el CLI no las lista, ni las lee ni las escribe: nombrar una es un error (exit 1, «is password-protected»).',
      'Un marcador <code>.noteflow-format</code> (con contenido <code>2</code>) en la raíz del directorio señala el formato v2.',
      'Una nota con tareas encargadas a un agente de IA contiene además <code>agent.md</code>: un fichero reservado — no es una sección — con su progreso y sus informes. Se sincroniza con la nota y nunca se edita a mano (ver <a href="#agent-tasks">tareas con agentes</a>).',
    ],
    migrateP:
      '¿Vienes del formato plano v1? Un único <code>noteflow migrate</code> lo convierte todo — mira la <a href="#commands">tabla de comandos</a>.',
  },

  commands: {
    title: 'Referencia de comandos',
    intro: [
      'Todo se direcciona <strong>por nombre</strong>: título de nota + nombre de sección — nunca tocas ids. Los títulos pueden ser parciales (si coinciden varias, el CLI las lista y pide precisión), y los nombres de sección duplicados se apuntan con un sufijo que empieza en 1, tipo <code>"Tasks#2"</code>. Entrecomilla los nombres con espacios.',
      'Los títulos no son únicos: si varias notas tienen el mismo título, el CLI nunca elige una — las lista con su nombre de carpeta (<code>&lt;slug&gt;-&lt;id&gt;</code>, el <code>dirname</code> de <code>list --json</code>), y ese nombre de carpeta vale en cualquier sitio donde va un título. Un título que no coincide con nada falla con una sugerencia <code>Did you mean "…"?</code>.',
    ],
    colCommand: 'Comando',
    colDesc: 'Qué hace',
    flagsLabel: 'Opciones',
    exampleLabel: 'Ejemplo',
  },

  flags: {
    title: 'Opciones globales, colores y variables de entorno',
    intro: ['Algunas opciones se repiten entre comandos con el mismo significado en todos. Una opción que el comando no admite es un error (exit 1, no hace nada), nunca se ignora en silencio:'],
    colFlag: 'Opción',
    colApplies: 'Aplica a',
    colDesc: 'Descripción',
    colorsH3: 'Colores de grupo',
    colorsP:
      'La paleta que acepta <code>group create --color</code> — los mismos tokens de color que usa la app de escritorio para los puntos de grupo y los acentos de nota:',
    envH3: 'Variables de entorno',
    envRows: [
      {
        name: 'NOTEFLOW_NOTES_DIR',
        desc: 'Redirige el directorio de notas (scripts / pruebas).',
      },
      {
        name: 'NOTEFLOW_NO_APP_CHECK',
        desc: 'Ponla a <code>1</code> para silenciar el aviso por stderr al mutar grupos/carpetas con la app de escritorio abierta (solo sale cuando el CLI trabaja en el directorio de notas por defecto, el que usa la app).',
      },
      {
        name: 'NOTEFLOW_CLOUD_PASSPHRASE',
        desc: 'Frase de contraseña (o código de recuperación) para cuentas de NoteFlow Cloud en modo privado (cifrado de extremo a extremo): así no se pide por teclado en servidores y cron. Nunca se guarda en disco.',
      },
    ],
    colEnv: 'Variable',
    colEnvDesc: 'Efecto',
  },

  agents: {
    title: 'Una herramienta pensada para agentes de IA',
    intro: [
      'El CLI está pensado a propósito para agentes: los comandos de lectura (<code>list</code>, <code>get</code>, <code>read</code>, <code>path</code>, <code>status</code>…) aceptan <code>--json</code> para dar una salida que un programa puede leer, los resultados van a <strong>stdout</strong> y los errores a <strong>stderr</strong>, y el código de salida es <code>0</code> en éxito y <code>1</code> en error. Como todo se direcciona por título de nota y nombre de sección, un agente nunca necesita rastrear ids.',
      'Dos convenciones importan: <code>read</code> vs <code>get</code> — <code>get</code> es para humanos (indenta y decora) mientras <code>read</code> emite el contenido tal cual, así que los agentes deben usar siempre <code>read</code>. Y <code>set</code> vs <code>add</code> — <code>set</code> <strong>reemplaza</strong> una sección, <code>add</code> <strong>añade al final</strong>. Un nombre de sección explícito debe coincidir <strong>exactamente</strong> con uno existente: uno desconocido falla con un “Did you mean” y la lista de secciones — también en JSON con <code>--json</code> — para que el agente reintente con el nombre correcto; <code>--create</code> es para secciones nuevas de verdad.',
      'Para <strong>ediciones parciales de una sección grande</strong> hay un atajo: el CLI no tiene buscar y reemplazar, así que <code>read</code> + <code>set</code> obliga a sacar la sección entera y volver a escribirla. Si tu agente ya tiene herramientas de edición de ficheros, pídele a <code>path</code> el <code>.md</code> de la sección, edítalo in situ y cierra con <code>touch</code> — que actualiza <code>updated:</code> y hace el push.',
    ],
    flowH3: 'Flujo típico de un agente',
    flowTermTitle: 'sesión de agente',
    flowLines: [
      '# 1 · descubrir notas y nombres de sección',
      '$ noteflow list --json',
      '# 2 · leer una sección concreta, tal cual (apta para pipes)',
      '$ noteflow read "Proyecto Alpha" "Tasks"',
      '# 3 · sobrescribirla — o añadir al final con `add`',
      '$ noteflow set "Proyecto Alpha" "Tasks" --text "- [x] deploy"',
      '# 3b · …o editar el fichero de la sección in situ con tus herramientas',
      '$ noteflow path "Proyecto Alpha" "Tasks"',
      '$ noteflow touch "Proyecto Alpha"',
      '# 4 · sincronizar',
      '$ noteflow push',
    ],
    skillH3: 'Instala la skill',
    skillP:
      '¿Usas Claude Code u otro agente compatible con skills? La skill del CLI de NoteFlow le da a tu agente la referencia completa de comandos, trampas incluidas. La app de escritorio y el script de instalación ya la dejan en los directorios de skills de tus agentes; para añadirla a mano:',
    skillTermTitle: 'skills',
    skillCmd: 'npx skills add yagoid/noteflow/cli/noteflow-cli',
  },

  agentTasks: {
    title: 'Encarga una tarea a un agente',
    intro: [
      'Una tarea de una checklist (<code>- [ ] …</code>) se puede encargar a un agente de IA externo — Claude Code, Codex, cualquiera que pueda ejecutar un comando. El flujo tiene tres partes: <strong>tú apuntas la tarea</strong> (el icono de robot en la app de escritorio, o <code>task queue</code>); <strong>el agente la empieza, informa y la cierra</strong> con los comandos <code>task</code>; y <strong>el informe queda en la nota</strong>, junto a la tarea, en todos los dispositivos que sincronizas.',
      'El estado de una tarea es un marcador al final de su propia línea — <code>🤖k3f9a:running</code> — y su progreso y el informe final viven en <code>agent.md</code>, un fichero reservado de la carpeta de la nota. Ninguno de los dos se edita a mano: cada cambio de estado es uno de los <a href="#cmd-task-start">comandos task</a>. <code>task start</code> imprime el encargo y las reglas con el id ya puesto, así que el agente no necesita nada más que el CLI. Desde la app: <a href="%AGENTS_URL%">cómo encargar una tarea a un agente de IA</a>, y todas las opciones en <a href="%FEATURES_URL%">Funcionalidades → Tareas con agentes</a>.',
    ],
    flowH3: 'El flujo, de principio a fin',
    flowTermTitle: 'tareas con agentes',
    flowLines: [
      '# 1 · apuntar una tarea — el icono de robot en la app, o:',
      '$ noteflow task queue "Proyecto Alpha" Tasks --match "redirección del login"',
      '# 2a · lanzar un agente sobre las tareas en cola, desde la carpeta del proyecto…',
      '$ noteflow run "Proyecto Alpha" Tasks',
      '# 2b · …o un agente que ya está en marcha reclama una él mismo',
      '$ noteflow task start k3f9a',
      '# 3 · el agente informa mientras trabaja y cierra con un informe',
      '$ noteflow task report k3f9a "reproduciendo el bug" --percent 20',
      '$ noteflow task finish k3f9a --file informe.md',
      '# 4 · el informe queda con la tarea — en la app, o:',
      '$ noteflow task show k3f9a',
    ],
    notes: [
      '<strong>Otra máquina.</strong> Con la sincronización activa, <code>task start</code>, <code>task next</code> y <code>run</code> hacen antes el pull, así que una tarea apuntada en otro dispositivo ya está ahí. La máquina del agente necesita el CLI (2.18 o posterior) con su propia sesión de sincronización — <code>noteflow login</code> o <code>noteflow cloud login</code>.',
      '<strong>Aceptada.</strong> Cuando un agente coge varias tareas, las que no ha empezado aparecen como <code>accepted</code>: siguen en cola, pero <code>task next</code> y <code>run "&lt;nota&gt;"</code> las pasan por alto mientras ese agente dé señales.',
      '<strong>Sin señal.</strong> Una tarea en curso o esperando respuesta sin ningún <code>task report</code> durante más de 90 minutos (<code>agentTasks.staleMinutes</code>) aparece como <code>no-signal</code>; un nuevo <code>task start</code> puede tomarla.',
      '<strong>Lo que ha gastado.</strong> El agente no hace nada para ello: <code>report</code>, <code>ask</code>, <code>finish</code> y <code>fail</code> registran además los tokens que ha gastado la tarea y su coste estimado a precio oficial de API. Se leen de los registros locales de sesión de Claude Code o Codex, y solo se guardan los recuentos.',
      '<strong>Al terminar.</strong> <code>--on-finish check</code> marca la tarea; <code>review</code> la deja para que la revises tú.',
      '<strong>Las notas cifradas</strong> quedan fuera: el CLI nunca las lee.',
    ],
  },

  caveats: {
    title: 'Avisos que conviene conocer',
    items: [
      {
        title: 'App de escritorio v2.1.0 o anterior abierta ⇒ los cambios de grupos/carpetas pueden perderse',
        html:
          'Hasta la v2.1.0, la app mantiene <code>groups.json</code> / <code>folders.json</code> en memoria y <strong>los reescribe en sus propios ciclos</strong> (guardados y la sincronización automática cada 5 minutos), pisando los grupos y carpetas creados desde el CLI mientras corre; las versiones posteriores recargan los cambios del CLI. Los cambios a nivel de nota — contenido, secciones, favorito, archivo — sobreviven siempre: viven en la carpeta de cada nota. El CLI <strong>avisa por stderr</strong> si detecta NoteFlow en ejecución al mutar grupos/carpetas (siléncialo con <code>NOTEFLOW_NO_APP_CHECK=1</code>). Con una versión antigua o desconocida de la app, ciérrala primero — o haz esos cambios de grupos/carpetas desde la propia app.',
      },
      {
        title: 'PowerShell: --text multilínea puede truncarse en silencio',
        html:
          'En Windows/PowerShell, un <code>--text</code> con saltos de línea puede <strong>truncarse a la primera línea</strong> sin avisar. Para cualquier cosa más allá de una línea usa <code>--file &lt;ruta&gt;</code> (la vía más fiable) o <code>--stdin</code>. Regla práctica: contenido no trivial → <code>--file</code>.',
      },
      {
        title: 'BOM en --stdin',
        html:
          'PowerShell antepone un BOM a pipes y here-strings; el CLI lo limpia automáticamente, así que el contenido llega limpio.',
      },
    ],
  },

  troubleshooting: {
    title: 'Problemas comunes',
    items: [
      {
        q: '«noteflow: command not found»',
        a:
          'El script de instalación deja el CLI en <code>/usr/local/bin/noteflow</code> — comprueba que está en tu <code>PATH</code>. En escritorio viene con los instaladores <code>.deb</code> / <code>.exe</code>; abre una terminal nueva tras instalar.',
      },
      {
        q: 'Tengo la sesión iniciada en la app, pero el CLI me pide iniciar sesión',
        a:
          'Es lo esperado: el CLI <strong>no puede descifrar</strong> los tokens que la app de escritorio guarda con <code>safeStorage</code> de Electron, y las sesiones tampoco pueden compartirse (rotan en cada uso). Mantiene sus propias credenciales — ejecuta <code>noteflow login</code> (GitHub) o <code>noteflow cloud login</code> (NoteFlow Cloud) una vez.',
      },
      {
        q: 'Una nota no aparece en list / read',
        a:
          'Las notas cifradas (bloque <code>encryption:</code> en <code>note.md</code>) <strong>quedan fuera de todos los comandos</strong>, por diseño: <code>list</code> no las enseña y nombrar una (<code>read</code>, <code>add --title</code>…) falla con exit 1 y «is password-protected» — <code>add --create</code> tampoco crea otra nota con su título. Descífrala en la app de escritorio si necesitas acceder desde el CLI.',
      },
      {
        q: 'Mis grupos o carpetas creados desde el CLI desaparecieron / pull no cambió nada',
        a:
          'Dos reglas de la sincronización: la sincronización automática de la app de escritorio v2.1.0 o anterior reescribe <code>groups.json</code> / <code>folders.json</code> mientras corre (mira los <a href="#caveats">avisos</a>), y, con GitHub, <code>pull</code> se salta una nota que solo cambió aquí (sube con <code>push</code>) y fusiona una que cambió en los dos lados — luego <code>push</code> sube el resultado. Con esas versiones, cierra la app para cambios estructurales, y consulta la última sincronización con <code>noteflow status</code>.',
      },
    ],
  },
};
