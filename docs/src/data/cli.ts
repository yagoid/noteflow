// Structural reference data for the /cli page — NoteFlow CLI v2.34.0: the v2.7.0 reference plus `history` (v2.13.0), `origin` / `--merge` (v2.14.0),
// `sections --json` / same-titled notes addressed by folder name (v2.15.0) and the agent tasks group — `task …` (v2.17.0) and `run` (v2.18.x; `--parallel` v2.19.0, `--model` v2.20.0; `task start` records a Claude Desktop session, v2.21.0; `task report --percent`, v2.22.0; `run --effort`, v2.23.0; repeatable `--tag`, `group create --color` validated (name or hex), v2.24.2; `--on-finish` defaults to `review`, v2.25.0; the task commands record tokens and estimated cost (`usage`), v2.26.0; `report` keeps a timed history, `progressLog`, v2.32.0; `task accept`, v2.34.0).
// Language-neutral fields (usage, flags, examples, colour tokens) live here once;
// the short bilingual descriptions are inline per row (the table is ~30 rows with
// 80% identical structure — two mirror files would drift apart).
// Long-form prose for the page sections lives in src/i18n/docs/cli.{en,es}.ts.

export interface L10n {
  en: string;
  es: string;
}

export interface CliFlag {
  flag: string;
  desc: L10n;
}

export interface CliCommand {
  id: string;
  usage: string;
  desc: L10n;
  flags?: CliFlag[];
  example?: string[];
  /** brain-site.css rgb-triple token used to tint the usage cell (inherited from the group). */
  tok: string;
}

export interface CliGroup {
  id: string;
  label: L10n;
  tok: string;
  commands: CliCommand[];
}

const g = (tok: string, cmds: Omit<CliCommand, 'tok'>[]): CliCommand[] =>
  cmds.map((c) => ({ ...c, tok }));

export const cliGroups: CliGroup[] = [
  {
    id: 'notes',
    label: { en: 'Notes', es: 'Notas' },
    tok: 'cyan',
    commands: g('cyan', [
      {
        id: 'add',
        usage: 'noteflow add <text> [options]',
        desc: {
          en: 'Append text to today’s daily note (title <code>DD-MM-YYYY</code>, created if it doesn’t exist) — or to any note via <code>--title</code>, which must exist unless you pass <code>--create</code>. The text is appended to the end of the section, separated by a newline.',
          es: 'Añade texto a la nota diaria de hoy (título <code>DD-MM-YYYY</code>, se crea si no existe) — o a cualquier nota con <code>--title</code>, que debe existir salvo que pases <code>--create</code>. El texto se añade al final de la sección, separado por un salto de línea.',
        },
        flags: [
          { flag: '--title <title>', desc: { en: 'Write into the note with that title instead of today’s. The exact title wins; a partial one works if it matches a single note — several matches are an error that lists them.', es: 'Escribe en la nota con ese título en vez de la del día. El título exacto gana; uno parcial vale si solo coincide con una nota — con varias es un error que las lista.' } },
          { flag: '--section <name>', desc: { en: 'Target section/tab, matched by its <strong>exact</strong> name (case-insensitive) — never a partial match. An unknown name is an error that suggests similar sections and lists the existing ones (also as JSON with <code>--json</code>), so a typo never creates a stray section. Without it: the note’s only section if it has one; else the one named <code>Note</code> or <code>Nota</code> (what the app in Spanish names the first section); <code>Note</code> is created only when there is neither.', es: 'Sección/pestaña destino, por su nombre <strong>exacto</strong> (sin distinguir mayúsculas) — nunca por coincidencia parcial. Un nombre que no existe es un error que sugiere las secciones parecidas y lista las existentes (también en JSON con <code>--json</code>), así una errata nunca crea una sección basura. Sin él: la única sección de la nota si solo tiene una; si no, la llamada <code>Note</code> o <code>Nota</code> (como llama la app en español a la primera sección); solo crea <code>Note</code> si no hay ninguna de las dos.' } },
          { flag: '--create', desc: { en: 'Create whatever is missing: the <code>--title</code> note and/or the <code>--section</code>.', es: 'Crea lo que falte: la nota de <code>--title</code> y/o la sección de <code>--section</code>.' } },
          { flag: '--tag <tag>', desc: { en: 'Add this tag to the note (if it doesn’t have it yet). Repeat it for several.', es: 'Añade esta etiqueta a la nota (si no la tiene ya). Repítelo para varias.' } },
          { flag: '--group <name>', desc: { en: 'Assign the note to a group (an existing note moves to it, to the group root unless <code>--folder</code>). An unknown group is an error — nothing is written.', es: 'Asigna la nota a un grupo (una nota existente se mueve a él, a su raíz salvo <code>--folder</code>). Un grupo que no existe es un error — no se escribe nada.' } },
          { flag: '--folder <name>', desc: { en: 'Place the note in a folder of that group (requires <code>--group</code>; an unknown folder is an error).', es: 'Coloca la nota en una carpeta de ese grupo (requiere <code>--group</code>; una carpeta que no existe es un error).' } },
          { flag: '--raw', desc: { en: 'Create a new section in text mode, shown as-is (default: markdown mode, rendered; <code>--markdown</code>/<code>--rich</code> say so explicitly).', es: 'Crea la sección nueva en modo texto, tal cual (por defecto: modo markdown, renderizado; <code>--markdown</code>/<code>--rich</code> lo explicitan).' } },
        ],
        example: ['$ noteflow add "Fix: CORS on /api/notes"', '$ noteflow add "Check server logs" --section Tasks --create --tag urgent'],
      },
      {
        id: 'new',
        usage: 'noteflow new <title> [options]',
        desc: {
          en: 'Create an empty note. A title another note already has is allowed (titles aren’t unique) with a notice on stderr — from then on, tell them apart by folder name.',
          es: 'Crea una nota vacía. Un título que ya tiene otra nota está permitido (los títulos no son únicos) con un aviso por stderr — a partir de ahí, distínguelas por nombre de carpeta.',
        },
        flags: [
          { flag: '--section <name>', desc: { en: 'Name of the first section. Default: <code>Note</code>.', es: 'Nombre de la primera sección. Por defecto: <code>Note</code>.' } },
          { flag: '--group <name>', desc: { en: 'Assign to a group.', es: 'Asignar a un grupo.' } },
          { flag: '--folder <name>', desc: { en: 'Place in a folder of that group (requires <code>--group</code>).', es: 'Colocar en una carpeta de ese grupo (requiere <code>--group</code>).' } },
          { flag: '--raw', desc: { en: 'First section in text mode (default: markdown mode).', es: 'Primera sección en modo texto (por defecto: modo markdown).' } },
          { flag: '--json', desc: { en: 'Print <code>{ id, title, dirname }</code> as JSON.', es: 'Devuelve <code>{ id, title, dirname }</code> en JSON.' } },
        ],
        example: ['$ noteflow new "Sprint 14" --group backend --section Planning'],
      },
      {
        id: 'list',
        usage: 'noteflow list [options]',
        desc: {
          en: 'List notes sorted by <code>updated</code> desc. Archived notes are excluded by default.',
          es: 'Lista las notas ordenadas por <code>updated</code>, de la más reciente a la más antigua. Excluye las archivadas por defecto.',
        },
        flags: [
          { flag: '--tag <tag>', desc: { en: 'Filter by tag. Repeated: notes with all of them.', es: 'Filtrar por etiqueta. Repetido: las notas que las tienen todas.' } },
          { flag: '--group <name>', desc: { en: 'Filter by group.', es: 'Filtrar por grupo.' } },
          { flag: '--folder <name>', desc: { en: 'Filter by folder (disambiguate with <code>--group</code> if the name repeats).', es: 'Filtrar por carpeta (desambigua con <code>--group</code> si el nombre se repite).' } },
          { flag: '--archived', desc: { en: 'Include archived notes.', es: 'Incluir notas archivadas.' } },
          { flag: '--json', desc: { en: 'JSON array with full metadata per note (id, title, tags, group, folder, dates, sections…).', es: 'Array JSON con los metadatos completos de cada nota (id, title, tags, group, folder, fechas, sections…).' } },
        ],
        example: ['$ noteflow list --tag urgent --json'],
      },
      {
        id: 'get',
        usage: 'noteflow get <title> [options]',
        desc: {
          en: 'Pretty-print a note for humans (indented, decorated). The title can be partial — on multiple matches it lists them and asks for more precision. For piping or agents, use <code>read</code> instead.',
          es: 'Muestra una nota formateada para humanos (indentada, decorada). El título puede ser parcial — si coinciden varias, muestra la lista y pide más precisión. Para pipes o agentes, usa <code>read</code>.',
        },
        flags: [
          { flag: '--section <name>', desc: { en: 'Show only that section.', es: 'Mostrar solo esa sección.' } },
          { flag: '--json', desc: { en: 'Full JSON with every section and its content.', es: 'JSON completo con todas las secciones y su contenido.' } },
        ],
      },
      {
        id: 'read',
        usage: 'noteflow read <title> [section]',
        desc: {
          en: 'Print content <strong>verbatim</strong> to stdout — no indentation, no decoration. The recommended way to read a section for pipes and agents. Duplicate section names are addressed with a 1-based suffix, e.g. <code>"Tasks#2"</code>.',
          es: 'Imprime el contenido <strong>tal cual</strong> en stdout — sin indentar ni decorar. La forma recomendada de leer una sección para pipes y agentes. Los nombres de sección duplicados se indican con un sufijo que empieza en 1, p. ej. <code>"Tasks#2"</code>.',
        },
        flags: [
          { flag: '--section <name>', desc: { en: 'Flag form of the positional section (handy with multi-word titles).', es: 'La sección posicional, en forma de opción (útil con títulos de varias palabras).' } },
          { flag: '--json', desc: { en: 'JSON with every section (or just one if targeted).', es: 'JSON con todas las secciones (o solo una si se indica).' } },
        ],
        example: ['$ noteflow read "Project Alpha" Tasks', '$ noteflow read "Project Alpha" --json | jq \'.sections[].name\''],
      },
      {
        id: 'set',
        usage: 'noteflow set <title> <section> [source] [--create] [--raw]',
        desc: {
          en: '<strong>Replace</strong> a section’s content — the complement of <code>add</code>, which only appends. The recommended way to edit a section. The section is matched by its <strong>exact</strong> name (case-insensitive) — never partially, so <code>EN</code> can’t overwrite <code>Comentario</code>; with no exact match it fails, suggesting similar names and listing the existing ones (<code>--create</code> creates it instead). On ambiguous duplicate names without a <code>#n</code> suffix, it fails instead of guessing.',
          es: '<strong>Reemplaza</strong> el contenido de una sección — el complemento de <code>add</code>, que solo añade al final. La forma recomendada de editar una sección. La sección se busca por su nombre <strong>exacto</strong> (sin distinguir mayúsculas) — nunca parcial, así <code>EN</code> no puede pisar <code>Comentario</code>; sin coincidencia exacta falla, sugiriendo los nombres parecidos y listando los existentes (<code>--create</code> la crea en su lugar). Ante nombres duplicados ambiguos sin sufijo <code>#n</code>, falla en vez de adivinar.',
        },
        flags: [
          { flag: '--text "<content>"', desc: { en: 'Inline text. Pick one source: two of them (<code>--text</code>, <code>--file</code>, <code>--stdin</code>) are an error (exit 1, nothing written).', es: 'El texto, en el propio comando. Elige una sola fuente: dos (<code>--text</code>, <code>--file</code>, <code>--stdin</code>) son un error (exit 1, no se escribe nada).' } },
          { flag: '--file <path>', desc: { en: 'Read the content from a file — the most reliable route on Windows/PowerShell. UTF-8, or UTF-16 with a BOM (what PowerShell 5.1’s <code>&gt;</code> writes).', es: 'Lee el contenido de un archivo — la vía más fiable en Windows/PowerShell. UTF-8, o UTF-16 con BOM (lo que escribe el <code>&gt;</code> de PowerShell 5.1).' } },
          { flag: '--stdin', desc: { en: 'Read from stdin, waiting as long as it takes. With no source given and a stdin that is not a terminal, stdin is read too, but only if something arrives within 2 s — else exit 1, nothing written (an agent’s open, silent stdin no longer hangs the command).', es: 'Lee de stdin, esperando lo que haga falta. Sin fuente y con un stdin que no es terminal, también se lee, pero solo si llega algo en 2 s — si no, exit 1 sin escribir nada (el stdin abierto y mudo de un agente ya no cuelga el comando).' } },
          { flag: '--create', desc: { en: 'Create the section if it doesn’t exist.', es: 'Crea la sección si no existe.' } },
          { flag: '--raw', desc: { en: 'If the section is created, create it in text mode (default: markdown mode).', es: 'Si crea la sección, la crea en modo texto (por defecto: modo markdown).' } },
        ],
        example: ['$ noteflow set "Project Alpha" Tasks --text "- [ ] deploy"', '$ cat todo.md | noteflow set "Project Alpha" Tasks --stdin'],
      },
      {
        id: 'path',
        usage: 'noteflow path <title> [section]',
        desc: {
          en: 'Print <strong>absolute paths</strong> verbatim: the section’s <code>.md</code> file, or the note’s directory when no section is given. Lets an agent or editor change a section <strong>in place</strong> — no <code>read</code>/<code>set</code> round-trip. Follow every edit with <code>touch</code>.',
          es: 'Imprime <strong>rutas absolutas</strong> tal cual: el <code>.md</code> de la sección, o el directorio de la nota si no se indica sección. Permite a un agente o editor cambiar una sección <strong>in situ</strong> — sin la ida y vuelta de <code>read</code>/<code>set</code>. Cierra cada edición con <code>touch</code>.',
        },
        flags: [
          { flag: '--section <name>', desc: { en: 'Flag form of the positional section (handy with multi-word titles).', es: 'La sección posicional, en forma de opción (útil con títulos de varias palabras).' } },
          { flag: '--json', desc: { en: '<code>{ id, title, dir, noteFile, sections[] }</code> — or <code>{ id, title, dir, section, file, isRawMode }</code> when a section is given.', es: '<code>{ id, title, dir, noteFile, sections[] }</code> — o <code>{ id, title, dir, section, file, isRawMode }</code> si se indica sección.' } },
        ],
        example: ['$ noteflow path "Project Alpha" Tasks', '$ noteflow path "Project Alpha" --json | jq -r \'.sections[].file\''],
      },
      {
        id: 'touch',
        usage: 'noteflow touch <title>',
        desc: {
          en: 'Bump the note’s <code>updated:</code> timestamp and push it to the active sync backend — the counterpart of <code>path</code>, <strong>required after editing a section’s <code>.md</code> by hand</strong> (a raw file edit syncs nothing on its own). The note is re-read from disk first, so your edits are what travels.',
          es: 'Actualiza el <code>updated:</code> de la nota y la sube a la sincronización activa — el complemento de <code>path</code>, <strong>obligatorio tras editar el <code>.md</code> de una sección a mano</strong> (editar el fichero no sincroniza nada por sí solo). La nota se relee de disco primero, así que viaja lo que editaste.',
        },
        example: ['$ noteflow touch "Project Alpha"'],
      },
      {
        id: 'delete',
        usage: 'noteflow delete <title> [--yes]',
        desc: {
          en: 'Delete a note (alias: <code>rm</code>). Asks for confirmation unless <code>--yes</code>. With sync active it also removes it from the GitHub repo.',
          es: 'Elimina una nota (alias: <code>rm</code>). Pide confirmación salvo con <code>--yes</code>. Con la sincronización activa también la elimina del repositorio de GitHub.',
        },
      },
      {
        id: 'rename',
        usage: 'noteflow rename <current-title> <new-title>',
        desc: {
          en: 'Update the note’s <code>title</code> field. The folder name on disk doesn’t change (it contains the id). Renaming onto a title another note already has works, with a notice on stderr.',
          es: 'Actualiza el campo <code>title</code> de la nota. El nombre de la carpeta en disco no cambia (contiene el id). Renombrar a un título que ya tiene otra nota funciona, con un aviso por stderr.',
        },
      },
      {
        id: 'favorite',
        usage: 'noteflow favorite <title>',
        desc: {
          en: 'Toggle the <code>favorited</code> flag (alias: <code>pin</code>). The desktop app shows favorites at the top of the list.',
          es: 'Alterna el campo <code>favorited</code> (alias: <code>pin</code>). La app de escritorio muestra las favoritas arriba de la lista.',
        },
      },
      {
        id: 'archive',
        usage: 'noteflow archive <title>',
        desc: {
          en: 'Toggle the <code>archived</code> state. Archived notes don’t show in <code>list</code> unless <code>--archived</code>.',
          es: 'Alterna el estado <code>archived</code>. Las archivadas no aparecen en <code>list</code> salvo con <code>--archived</code>.',
        },
      },
    ]),
  },
  {
    id: 'sections',
    label: { en: 'Sections', es: 'Secciones' },
    tok: 'purple',
    commands: g('purple', [
      {
        id: 'sections',
        usage: 'noteflow sections <title> [--json]',
        desc: {
          en: 'List a note’s sections with name, line count and mode (text/markdown). <code>section list</code> is an alias — the same command.',
          es: 'Lista las secciones de una nota con nombre, número de líneas y modo (texto/markdown). <code>section list</code> es un alias — el mismo comando.',
        },
        flags: [
          { flag: '--json', desc: { en: 'JSON array, one object per section: <code>{ id, name, lines, mode, isRawMode, aiHidden }</code> (<code>mode</code> is <code>"markdown"</code> or <code>"text"</code>).', es: 'Array JSON, un objeto por sección: <code>{ id, name, lines, mode, isRawMode, aiHidden }</code> (<code>mode</code> es <code>"markdown"</code> o <code>"text"</code>).' } },
        ],
        example: ['$ noteflow sections "Project Alpha" --json | jq -r \'.[].name\''],
      },
      {
        id: 'section-add',
        usage: 'noteflow section add <title> <name> [--raw]',
        desc: {
          en: 'Create an empty section (markdown mode by default; <code>--raw</code> for text mode). Sections are managed by name — no ids needed.',
          es: 'Crea una sección vacía (modo markdown por defecto; <code>--raw</code> para modo texto). Las secciones se gestionan por nombre — sin ids.',
        },
        example: ['$ noteflow section add "Project Alpha" "Meeting Notes"'],
      },
      {
        id: 'section-rename',
        usage: 'noteflow section rename <title> <old> <new>',
        desc: {
          en: 'Rename a section (the file on disk doesn’t change — it’s addressed by id). Exact name only: with no exact match it fails and suggests similar ones.',
          es: 'Renombra una sección (el archivo en disco no cambia — va por id). Solo nombre exacto: sin coincidencia exacta falla y sugiere los parecidos.',
        },
      },
      {
        id: 'section-delete',
        usage: 'noteflow section delete <title> <name> [--yes]',
        desc: {
          en: 'Delete a section (confirmation unless <code>--yes</code>). <strong>Refuses to delete the last one.</strong> Exact name only — never a partial match. Disambiguate duplicates with <code>"Tasks#2"</code>.',
          es: 'Borra una sección (confirmación salvo <code>--yes</code>). <strong>Rechaza borrar la última.</strong> Solo nombre exacto — nunca por coincidencia parcial. Desambigua duplicados con <code>"Tasks#2"</code>.',
        },
      },
    ]),
  },
  {
    id: 'organize',
    label: { en: 'Organization', es: 'Organización' },
    tok: 'orange',
    commands: g('orange', [
      {
        id: 'move',
        usage: 'noteflow move <title> --group <g> [--folder <f>]',
        desc: {
          en: 'Move a note between groups and folders — the CLI equivalent of the app’s drag-and-drop. <code>--group</code> alone moves it to the group root (clearing the folder); <code>--ungroup</code> takes it out of both.',
          es: 'Mueve una nota entre grupos y carpetas — el equivalente en el CLI de arrastrar y soltar en la app. <code>--group</code> a secas la lleva a la raíz del grupo (limpia la carpeta); <code>--ungroup</code> la saca de ambos.',
        },
        example: ['$ noteflow move "Sprint 14" --group backend --folder Planning', '$ noteflow move "Sprint 14" --ungroup'],
      },
      {
        id: 'groups',
        usage: 'noteflow groups [--json]',
        desc: { en: 'List groups.', es: 'Lista los grupos.' },
      },
      {
        id: 'group-create',
        usage: 'noteflow group create <name> [--color <color>]',
        desc: {
          en: 'Create a group. Colors: <code>accent</code> (default), <code>accent-2</code>, <code>red</code>, <code>cyan</code>, <code>purple</code>, <code>text</code>, <code>orange</code>, <code>pink</code> — or a hex like <code>#3b82f6</code>. Any other value is an error (nothing is created).',
          es: 'Crea un grupo. Colores: <code>accent</code> (por defecto), <code>accent-2</code>, <code>red</code>, <code>cyan</code>, <code>purple</code>, <code>text</code>, <code>orange</code>, <code>pink</code> — o un hex como <code>#3b82f6</code>. Cualquier otro valor es un error (no se crea nada).',
        },
        example: ['$ noteflow group create backend --color cyan'],
      },
      {
        id: 'group-delete',
        usage: 'noteflow group delete <name> [--yes]',
        desc: {
          en: 'Delete a group. Its notes are left ungrouped (not deleted). <strong>Its folders are deleted too</strong> — folders only exist inside a group.',
          es: 'Elimina un grupo. Sus notas quedan sin grupo (no se borran). <strong>Sus carpetas también se borran</strong> — las carpetas solo existen dentro de un grupo.',
        },
      },
      {
        id: 'folders',
        usage: 'noteflow folders [--group <g>] [--json]',
        desc: {
          en: 'List folders — all of them grouped by group, or only one group’s with <code>--group</code>.',
          es: 'Lista las carpetas — todas agrupadas por grupo, o solo las de uno con <code>--group</code>.',
        },
      },
      {
        id: 'folder-create',
        usage: 'noteflow folder create <name> --group <g>',
        desc: {
          en: 'Create a folder. <code>--group</code> is <strong>required</strong> — a folder can’t exist outside a group.',
          es: 'Crea una carpeta. <code>--group</code> es <strong>obligatorio</strong> — una carpeta no existe fuera de un grupo.',
        },
        example: ['$ noteflow folder create Planning --group backend'],
      },
      {
        id: 'folder-rename',
        usage: 'noteflow folder rename <name> <new-name> [--group <g>]',
        desc: {
          en: 'Rename a folder. Use <code>--group</code> to disambiguate if the name repeats across groups.',
          es: 'Renombra una carpeta. Usa <code>--group</code> para desambiguar si el nombre se repite entre grupos.',
        },
      },
      {
        id: 'folder-delete',
        usage: 'noteflow folder delete <name> [--group <g>] [--yes]',
        desc: {
          en: 'Delete a folder. Its notes <strong>fall to the group root</strong> (they keep the group, lose the folder) — nothing is deleted.',
          es: 'Elimina una carpeta. Sus notas <strong>caen a la raíz del grupo</strong> (conservan el grupo, pierden la carpeta) — no se borra ninguna.',
        },
      },
    ]),
  },
  {
    id: 'sync',
    label: { en: 'GitHub sync', es: 'Sincronización con GitHub' },
    tok: 'accent-2',
    commands: g('accent-2', [
      {
        id: 'login',
        usage: 'noteflow login [repo-name] [--no-pull] [--merge] [--no-wait | --finish]',
        desc: {
          en: 'Connect to GitHub via Device Flow OAuth — it prints a code and a URL to authorize from any browser (perfect for headless boxes). Default repo: <code>noteflow-notes</code> — a bare name is a repo of whichever account you authorize with (created if missing); to connect an <strong>existing</strong> repo pass <code>owner/repo</code>, and authorizing with another account then fails without creating or saving anything. Once connected it <strong>pulls the repo’s notes automatically</strong> (local notes that are newer are kept), so a fresh machine is ready right away; <code>--no-pull</code> connects only. Skipped while NoteFlow Cloud is the active backend. The CLI keeps its own token, separate from the desktop app’s. For AI agents and scripts it also runs in two steps that never block: <code>--no-wait</code> prints the URL and code (<code>--json</code>: <code>{ verificationUri, userCode, expiresAt, repo }</code>) and exits; once you authorize, <code>--finish</code> completes the same login. Connecting <strong>another</strong> repo while notes synced with the previous one are on disk saves the connection but pulls nothing (sync waits — see <code>origin</code>); <code>--merge</code> merges them into the new repo right away.',
          es: 'Conecta con GitHub vía Device Flow OAuth — muestra un código y una URL para autorizar desde cualquier navegador (ideal en máquinas sin interfaz gráfica). Repo por defecto: <code>noteflow-notes</code> — un nombre a secas es un repo de la cuenta con la que autorices (se crea si falta); para conectar un repo <strong>existente</strong> pasa <code>owner/repo</code>, y autorizar con otra cuenta falla entonces sin crear ni guardar nada. Al conectar <strong>baja automáticamente las notas del repo</strong> (se conservan las locales más recientes), así una máquina nueva queda lista al momento; <code>--no-pull</code> solo conecta. Se omite mientras NoteFlow Cloud es el backend activo. El CLI guarda su propio token, separado del de la app de escritorio. Para agentes de IA y scripts también va en dos pasos que nunca bloquean: <code>--no-wait</code> muestra la URL y el código (<code>--json</code>: <code>{ verificationUri, userCode, expiresAt, repo }</code>) y sale; cuando autorizas, <code>--finish</code> completa el mismo inicio de sesión. Conectar <strong>otro</strong> repo con notas sincronizadas con el anterior en disco guarda la conexión pero no baja nada (la sincronización espera — ver <code>origin</code>); <code>--merge</code> las fusiona con el repo nuevo directamente.',
        },
        example: ['$ noteflow login --no-wait --json', '$ noteflow login --finish'],
      },
      {
        id: 'logout',
        usage: 'noteflow logout',
        desc: { en: 'Disconnect from GitHub.', es: 'Desconecta de GitHub.' },
      },
      {
        id: 'push',
        usage: 'noteflow push',
        desc: {
          en: 'Upload every note to the repo. A note that changed on GitHub since your last pull is never overwritten: it is merged <strong>item by item</strong> with the GitHub version and the result uploaded, no copy. Only if both sides wrote the same item differently are both versions kept in the note between ⚠️ markers (<code>Merged with conflicts: "…"</code>). Encrypted notes still keep yours as a conflict copy. A section you deleted here since your last sync is deleted on GitHub too, unless it changed there since (then the edit wins and it comes back).',
          es: 'Sube todas las notas al repositorio. Una nota que cambió en GitHub desde tu último pull nunca se pisa: se fusiona <strong>ítem a ítem</strong> con la versión de GitHub y se sube el resultado, sin copia. Solo si los dos lados escribieron distinto el mismo ítem se guardan las dos versiones en la nota entre marcas ⚠️ (<code>Merged with conflicts: "…"</code>). Las notas cifradas siguen guardando la tuya como copia en conflicto. Una sección que borraste aquí desde tu última sincronización se borra también en GitHub, salvo que allí cambiara desde entonces (entonces gana la edición y vuelve).',
        },
      },
      {
        id: 'pull',
        usage: 'noteflow pull',
        desc: {
          en: 'Download notes from the repo (alias: <code>update</code>). Decided file by file against your last sync: what changed only on GitHub comes down, a note that changed on both sides is merged item by item like on <code>push</code> (then run <code>push</code> to upload the result), and one that changed only here is skipped until you push. A note never synced with this repo is only overwritten when the remote <code>updated</code> timestamp is newer.',
          es: 'Baja las notas del repo (alias: <code>update</code>). Decide fichero a fichero frente a tu última sincronización: lo que cambió solo en GitHub baja, una nota que cambió en los dos lados se fusiona ítem a ítem como en <code>push</code> (luego haz <code>push</code> para subir el resultado) y una que solo cambió aquí se salta hasta que hagas push. Una nota que nunca se sincronizó con este repo solo se sobreescribe cuando el <code>updated</code> remoto es más reciente.',
        },
      },
      {
        id: 'origin',
        usage: 'noteflow origin [--json] | origin merge [--no-pull]',
        desc: {
          en: 'The CLI remembers which GitHub repo (by its id, so a renamed repo is the same one) and which NoteFlow Cloud account the notes folder was synced with — shared with the desktop app. After switching to <strong>another</strong> repo or account with synced notes on disk it never mixes them on its own: <code>push</code>/<code>pull</code> exit 1, edits stay local (<code>Not synced to …</code>) until you choose. <code>origin</code> shows the state of both backends (<code>--json</code> for agents); <code>origin merge</code> keeps the local notes, syncs them with the new remote and pulls it (<code>--no-pull</code> skips the pull; then <code>push</code> uploads what it lacks). To cancel, <code>logout</code> / <code>cloud logout</code>; to keep only the remote’s notes, use the desktop app (it moves the local ones to a local copy first).',
          es: 'El CLI recuerda con qué repo de GitHub (por su id, así que un repo renombrado es el mismo) y con qué cuenta de NoteFlow Cloud se sincronizó la carpeta de notas — compartido con la app de escritorio. Al cambiar a <strong>otro</strong> repo o cuenta con notas sincronizadas en disco nunca las mezcla por su cuenta: <code>push</code>/<code>pull</code> salen con exit 1 y las ediciones se quedan en local (<code>Not synced to …</code>) hasta que eliges. <code>origin</code> muestra el estado de los dos backends (<code>--json</code> para agentes); <code>origin merge</code> conserva las notas locales, las sincroniza con el remoto nuevo y baja sus notas (<code>--no-pull</code> omite el pull; luego <code>push</code> sube lo que le falte). Para cancelar, <code>logout</code> / <code>cloud logout</code>; para quedarte solo con las notas del remoto, usa la app de escritorio (antes aparta las locales en una copia).',
        },
        example: ['$ noteflow origin --json', '$ noteflow origin merge'],
      },
    ]),
  },
  {
    id: 'cloud',
    label: { en: 'NoteFlow Cloud', es: 'NoteFlow Cloud' },
    tok: 'accent',
    commands: g('accent', [
      {
        id: 'cloud-login',
        usage: 'noteflow cloud login [email] [--no-pull] [--merge] [--send-code | --code <code>]',
        desc: {
          en: 'Sign in to your NoteFlow account with a one-time code sent to your email. The CLI keeps its own session, separate from the desktop app’s. With standard (managed) keys it then pulls your notes automatically (<code>--no-pull</code> skips it); with private (e2ee) keys, run <code>noteflow pull</code> afterwards. While signed in with Cloud enabled, <code>push</code>, <code>pull</code>, <code>status</code> and the automatic after-command sync use NoteFlow Cloud <strong>instead of</strong> GitHub. Without a terminal (AI agents, scripts) sign in in two steps, no prompts: <code>&lt;email&gt; --send-code</code> emails the code and exits, then <code>&lt;email&gt; --code &lt;code&gt;</code> verifies it (a wrong or expired code can be retried without a new email). Signing in to <strong>another</strong> account while notes synced with the previous one are on disk signs in but syncs nothing until you choose (see <code>origin</code>); <code>--merge</code> merges them right away.',
          es: 'Inicia sesión en tu cuenta NoteFlow con un código de acceso que recibes por correo. El CLI guarda su propia sesión, separada de la de la app de escritorio. Con claves estándar (managed) baja después tus notas automáticamente (<code>--no-pull</code> lo omite); con claves privadas (e2ee), ejecuta <code>noteflow pull</code> a continuación. Con sesión y Cloud habilitado, <code>push</code>, <code>pull</code>, <code>status</code> y la sincronización automática tras cada comando usan NoteFlow Cloud <strong>en vez de</strong> GitHub. Sin terminal (agentes de IA, scripts) se entra en dos pasos, sin preguntas interactivas: <code>&lt;email&gt; --send-code</code> envía el código y sale, y <code>&lt;email&gt; --code &lt;código&gt;</code> lo verifica (un código erróneo o caducado se puede reintentar sin pedir otro correo). Entrar con <strong>otra</strong> cuenta con notas sincronizadas con la anterior en disco inicia sesión pero no sincroniza nada hasta que eliges (ver <code>origin</code>); <code>--merge</code> las fusiona directamente.',
        },
        example: [
          '$ noteflow cloud login me@example.com',
          '$ noteflow cloud login me@example.com --send-code',
          '$ noteflow cloud login me@example.com --code 12345678',
        ],
      },
      {
        id: 'cloud-logout',
        usage: 'noteflow cloud logout',
        desc: {
          en: 'Sign out. Keeps your local notes and the sync cursor — signing back in with the same account resumes incrementally (another account starts with a full pull).',
          es: 'Cierra la sesión. Conserva las notas locales y el cursor de sincronización — volver a entrar con la misma cuenta retoma de forma incremental (otra cuenta empieza con un pull completo).',
        },
      },
      {
        id: 'cloud-setup',
        usage: 'noteflow cloud setup',
        desc: {
          en: 'Create the account’s encryption keys in <strong>standard (managed)</strong> mode — nothing to remember. The <strong>private (e2ee)</strong> mode is set up in the desktop app (it shows the one-time recovery code); the CLI then asks for your passphrase or recovery code on each run, or reads <code>NOTEFLOW_CLOUD_PASSPHRASE</code> for servers and cron. Keys are never stored on disk.',
          es: 'Crea las claves de cifrado de la cuenta en modo <strong>estándar (managed)</strong> — nada que recordar. El modo <strong>privado (e2ee)</strong> se configura en la app de escritorio (muestra el código de recuperación de un solo uso); el CLI pide entonces la frase de contraseña o el código de recuperación en cada ejecución, o lee <code>NOTEFLOW_CLOUD_PASSPHRASE</code> para servidores y cron. Las claves nunca se guardan en disco.',
        },
      },
      {
        id: 'cloud-push',
        usage: 'noteflow cloud push',
        desc: {
          en: 'Encrypt (AES-256-GCM, client-side) and upload what changed since the last sync — pending uploads and every file that differs from the version last synced — plus the metadata files; it prints how many were unchanged. Each upload carries the server version it was made on, so a file someone changed meanwhile is not overwritten (<code>not uploaded: a newer version is on NoteFlow Cloud</code> — run <code>noteflow pull</code>, then <code>noteflow push</code>). The first push runs an automatic initial pull to reconcile with the remote. Uploading requires an active NoteFlow Cloud subscription.',
          es: 'Cifra (AES-256-GCM, en el cliente) y sube lo que cambió desde la última sincronización — las subidas pendientes y cada fichero que difiere de la versión sincronizada — más los metadatos; indica cuántos no cambiaron. Cada subida lleva la versión del servidor sobre la que se hizo, así que un fichero que otro cambió entretanto no se pisa (<code>not uploaded: a newer version is on NoteFlow Cloud</code> — ejecuta <code>noteflow pull</code> y luego <code>noteflow push</code>). El primer push ejecuta un pull inicial automático de reconciliación. Subir requiere una suscripción NoteFlow Cloud activa.',
        },
      },
      {
        id: 'cloud-pull',
        usage: 'noteflow cloud pull',
        desc: {
          en: 'Download and decrypt remote changes (incremental), merged <strong>section by section</strong>: a section you edited here and another edited elsewhere are both kept, no copy. If both sides changed the same section, it is merged <strong>item by item</strong> inside the note; only if they wrote the same item differently are both versions kept between ⚠️ markers (<code>Merged with conflicts: "…"</code>). Encrypted notes still get a conflict copy (<code>Conflict: local changes kept as "…"</code>). The local changes it merged are uploaded right away, and it says how many files went up (<code>Uploaded N files with pending local changes</code>). Remote deletions only apply when the local copy hasn’t changed since the last sync. Notes this CLI hasn’t synced with the per-file rule yet still follow the note’s <code>updated</code> timestamp; the first run after updating the CLI re-reads the cloud once to cover them.',
          es: 'Baja y descifra los cambios remotos (incremental), combinados <strong>sección a sección</strong>: una sección que editaste aquí y otra editada en otro sitio se conservan las dos, sin copia. Si los dos lados cambiaron la misma sección, se fusiona <strong>ítem a ítem</strong> dentro de la nota; solo si escribieron distinto el mismo ítem se guardan las dos versiones entre marcas ⚠️ (<code>Merged with conflicts: "…"</code>). Las notas cifradas siguen creando una copia en conflicto (<code>Conflict: local changes kept as "…"</code>). Los cambios locales que fusiona se suben en el momento, y dice cuántos ficheros subió (<code>Uploaded N files with pending local changes</code>). Los borrados remotos solo se aplican si la copia local no cambió desde la última sincronización. Las notas que este CLI aún no ha sincronizado con la regla por fichero siguen el <code>updated</code> de la nota; la primera ejecución tras actualizar el CLI relee la nube una vez para cubrirlas.',
        },
      },
      {
        id: 'cloud-status',
        usage: 'noteflow cloud status [--json]',
        desc: {
          en: 'Account email, keys mode (standard/private), sync state and cursor. JSON shape: <code>{ notesDir, noteCount, cloud: { email, enabled, keysMode, lastSync, pullSeq, pullCursor, origin } | null, githubConfigured, desktopApp }</code> (<code>desktopApp</code>, <code>origin</code>: see <code>status</code>).',
          es: 'Correo de la cuenta, modo de claves (estándar/privado), estado de la sincronización y cursor. JSON: <code>{ notesDir, noteCount, cloud: { email, enabled, keysMode, lastSync, pullSeq, pullCursor, origin } | null, githubConfigured, desktopApp }</code> (<code>desktopApp</code>, <code>origin</code>: ver <code>status</code>).',
        },
      },
      {
        id: 'history',
        usage: 'noteflow history <title> [section] [--show <n> | --restore <n> [--force] [--dry-run]] [--json]',
        desc: {
          en: 'Earlier versions of one section, kept by NoteFlow Cloud (needs <code>noteflow cloud login</code>). Without flags it lists them newest first: number (1 = most recent), when that content was written, its size and why it was kept when it isn’t a plain edit (<code>before delete</code>, <code>before a large shrink</code>, <code>saved before a restore</code>). The section goes by its <strong>exact</strong> name and can be left out when the note has only one. Cloud keeps at most one version every 10 minutes per section while you edit — always one before a delete, a large shrink or a restore — for 30 days (up to 100 versions / 20 MB per section). Password-protected and local-only notes have no history.',
          es: 'Versiones anteriores de una sección, guardadas por NoteFlow Cloud (requiere <code>noteflow cloud login</code>). Sin opciones las lista de la más reciente a la más antigua: número (1 = la más reciente), cuándo se escribió ese contenido, su tamaño y, si no es una edición normal, por qué se guardó (<code>before delete</code>, <code>before a large shrink</code>, <code>saved before a restore</code>). La sección va por su nombre <strong>exacto</strong> y se puede omitir si la nota solo tiene una. Cloud guarda como mucho una versión cada 10 minutos por sección mientras editas —siempre una antes de un borrado, de un recorte grande o de una restauración— durante 30 días (hasta 100 versiones / 20 MB por sección). Las notas con contraseña y las solo locales no tienen historial.',
        },
        flags: [
          { flag: '--show <n>', desc: { en: 'Print version <code>n</code> raw to stdout, like <code>read</code>. Changes nothing.', es: 'Imprime la versión <code>n</code> tal cual en stdout, como <code>read</code>. No cambia nada.' } },
          { flag: '--restore <n>', desc: { en: 'Replace the section with version <code>n</code>. The current content is saved to the history first (uploaded first if Cloud doesn’t have it yet); then the restore is a normal edit that bumps <code>updated:</code> and syncs, so it can be undone the same way. If that save fails (offline, a newer version on Cloud — run <code>noteflow pull</code> —, no subscription…) <strong>nothing</strong> is restored and the error says why. Numbers shift when Cloud saves a new version: check the list or <code>--show</code> right before.', es: 'Sustituye la sección por la versión <code>n</code>. Antes guarda el contenido actual en el historial (si Cloud aún no lo tiene, lo sube primero); después la restauración es una edición normal que actualiza <code>updated:</code> y sincroniza, así que se deshace igual. Si no puede guardarlo (sin conexión, una versión más nueva en Cloud —ejecuta <code>noteflow pull</code>—, sin suscripción…) <strong>no</strong> restaura nada y el error dice por qué. Los números se desplazan cuando Cloud guarda una versión nueva: comprueba la lista o <code>--show</code> justo antes.' } },
          { flag: '--force', desc: { en: 'With <code>--restore</code>: restore even if the current content could not be saved to the history (it may be lost).', es: 'Con <code>--restore</code>: restaura aunque el contenido actual no se haya podido guardar en el historial (puede perderse).' } },
          { flag: '--dry-run', desc: { en: 'With <code>--restore</code>: check the version without writing, uploading or saving anything.', es: 'Con <code>--restore</code>: comprueba la versión sin escribir, subir ni guardar nada.' } },
          { flag: '--json', desc: { en: 'List: <code>{ note, section, versions: [{ index, id, seq, updatedAt, createdAt, size, reason, deleted }] }</code>. <code>--show</code>: <code>{ note, section, index, id, updatedAt, reason, content }</code>. <code>--restore</code> adds <code>restored</code>, <code>unchanged</code> and <code>snapshot</code> (<code>true</code> = saved first, <code>false</code> = not saved, restored with <code>--force</code>, <code>"skipped"</code> = nothing to save).', es: 'Lista: <code>{ note, section, versions: [{ index, id, seq, updatedAt, createdAt, size, reason, deleted }] }</code>. <code>--show</code>: <code>{ note, section, index, id, updatedAt, reason, content }</code>. <code>--restore</code> añade <code>restored</code>, <code>unchanged</code> y <code>snapshot</code> (<code>true</code> = guardado antes, <code>false</code> = no guardado, restaurado con <code>--force</code>, <code>"skipped"</code> = nada que guardar).' } },
        ],
        example: [
          '$ noteflow history "Project Alpha" Tasks',
          '$ noteflow history "Project Alpha" Tasks --show 2',
          '$ noteflow history "Project Alpha" Tasks --restore 2',
        ],
      },
    ]),
  },
  {
    id: 'agent-tasks',
    label: { en: 'Agent tasks', es: 'Tareas con agentes' },
    tok: 'red',
    commands: g('red', [
      {
        id: 'task-queue',
        usage: 'noteflow task queue <note> <section> --match "<text>" [--json]',
        desc: {
          en: 'Hand a task over from the terminal: marks the <strong>one</strong> unchecked, unmarked task of the section whose text contains <code>--match</code> as <code>queued</code> and prints its new id. None or several matches → exit 1 with the candidates. In the desktop app this is the robot icon next to a task.',
          es: 'Apunta una tarea desde la terminal: marca como <code>queued</code> la <strong>única</strong> tarea sin marcar y sin marcador de la sección cuyo texto contiene <code>--match</code> e imprime su id nuevo. Ninguna o varias coincidencias → exit 1 con las candidatas. En la app de escritorio es el icono de robot junto a la tarea.',
        },
        example: ['$ noteflow task queue "Project Alpha" Tasks --match "login redirect"'],
      },
      {
        id: 'task-next',
        usage: 'noteflow task next <note> [<section>] [--any] [--no-pull] [--json]',
        desc: {
          en: 'The first queued task in document order, <strong>without starting it</strong>; the ones an agent has accepted are skipped. Nothing queued is not an error (exit 0). With sync on it pulls first, like <code>task start</code>.',
          es: 'La primera tarea en cola en orden de documento, <strong>sin empezarla</strong>; las que un agente ha aceptado se saltan. Que no haya ninguna no es un error (exit 0). Con sync hace antes el pull, como <code>task start</code>.',
        },
        flags: [
          { flag: '--any', desc: { en: 'None queued → the first unchecked task gets an id.', es: 'Si no hay ninguna en cola, la primera tarea sin marcar recibe un id.' } },
          { flag: '--no-pull', desc: { en: 'Skip the pull.', es: 'Omite el pull.' } },
        ],
      },
      {
        id: 'task-accept',
        usage: 'noteflow task accept <id> [<id>…] [--no-pull]',
        desc: {
          en: 'Says in the note that an agent has all these tasks, <strong>without starting any</strong>: they stay <code>queued</code> and show as <code>accepted</code>, so nobody hands them to another agent meanwhile. An agent runs it once before launching one subagent per task. The mark fades after <code>agentTasks.staleMinutes</code> with no sign of any of them. Tasks in progress, done or not found are skipped, saying so; exit 1 only when none is left accepted or in progress. With sync on it pulls first, like <code>task start</code>.',
          es: 'Dice en la nota que un agente tiene todas estas tareas, <strong>sin empezar ninguna</strong>: siguen <code>queued</code> y se ven como <code>accepted</code>, para que nadie se las encargue a otro mientras tanto. Un agente lo ejecuta una vez antes de lanzar un subagente por tarea. La marca caduca tras <code>agentTasks.staleMinutes</code> sin noticias de ninguna. Las que están en curso, hechas o no se encuentran se saltan, diciéndolo; exit 1 solo si no queda ninguna aceptada ni en curso. Con sync hace antes el pull, como <code>task start</code>.',
        },
        example: ['$ noteflow task accept k3f9a a81zq zz001'],
      },
      {
        id: 'task-start',
        usage: 'noteflow task start <id> [<id>…] [--on-finish check|review] [--agent <name>] [--force] [--no-pull] [--parallel]',
        desc: {
          en: 'Claims the task (<code>running</code>) and prints its <strong>briefing</strong>: note, section, the task text, the lines indented under it (they belong to it) and the rules, with the id filled in — the agent doesn’t need to know the protocol beforehand. Several ids become a batch: only the <strong>first</strong> starts, the others stay queued, as <code>accepted</code>, and each <code>finish</code> / <code>fail</code> prints which one is next. Starts from queued, interrupted, failed, review and no-signal. Records the machine, the agent, the working directory and, in a git repo, the branch and HEAD — and, run by an agent in <strong>Claude Desktop</strong>, its session, so the app’s report can open that conversation. With sync on it <strong>pulls first by itself</strong>, so a task handed over on another device is there (a pull that fails is one warning line and it goes on with the local notes).',
          es: 'Reclama la tarea (<code>running</code>) e imprime su <strong>encargo</strong>: nota, sección, el texto de la tarea, las líneas indentadas bajo ella (son parte de ella) y las reglas, con el id ya puesto — el agente no necesita conocer el protocolo de antemano. Varios ids forman una tanda: solo empieza la <strong>primera</strong>, las demás siguen en cola, como <code>accepted</code>, y cada <code>finish</code> / <code>fail</code> dice cuál es la siguiente. Empieza desde queued, interrupted, failed, review y sin señal. Registra la máquina, el agente, el directorio de trabajo y, en un repo git, la rama y el HEAD — y, si lo ejecuta un agente en <strong>Claude Desktop</strong>, su sesión, para que el informe de la app abra esa conversación. Con sync <strong>hace antes el pull por su cuenta</strong>, así que una tarea apuntada en otro dispositivo ya está ahí (un pull que falla es una línea de aviso y sigue con las notas locales).',
        },
        flags: [
          { flag: '--on-finish check|review', desc: { en: 'What <code>finish</code> does: <code>check</code> → done and the box is checked; <code>review</code> → left for the user to check. Without the flag: <code>agentTasks.onFinish</code> of <code>settings.json</code>, then <code>review</code>. A batch keeps the one it was started with.', es: 'Qué hace <code>finish</code>: <code>check</code> → hecha y con la casilla marcada; <code>review</code> → queda para que la revise el usuario. Sin la opción: <code>agentTasks.onFinish</code> de <code>settings.json</code> y, si no, <code>review</code>. Una tanda conserva el de su inicio.' } },
          { flag: '--agent <name>', desc: { en: 'Name of the agent, recorded with the task.', es: 'Nombre del agente, que se registra con la tarea.' } },
          { flag: '--force', desc: { en: 'Take over a task that is running / waiting with a recent signal (without it: exit 1 saying who holds it).', es: 'Toma una tarea que está en curso / esperando con señal reciente (sin él: exit 1 diciendo quién la tiene).' } },
          { flag: '--no-pull', desc: { en: 'Skip the pull.', es: 'Omite el pull.' } },
          { flag: '--parallel', desc: { en: 'One id only: the task is one of several done <strong>at the same time</strong>, one subagent per task. No batch is recorded and, with <code>agentTasks.commit</code> on, the briefing tells the subagent <strong>not to commit</strong> (the subagents share one working tree): the main agent commits once they are all done. The app’s <em>In parallel</em> prompt adds it when commits are on; inside <code>run --parallel</code> a lone <code>task start &lt;id&gt;</code> knows it without the flag.', es: 'Un solo id: la tarea es una de varias que se hacen <strong>a la vez</strong>, un subagente por tarea. No se graba tanda y, con <code>agentTasks.commit</code> activo, el encargo le dice al subagente que <strong>no commitee</strong> (los subagentes comparten el mismo árbol de trabajo): commitea el agente principal cuando acaban todos. El prompt <em>En paralelo</em> de la app lo añade con el commit activo; dentro de <code>run --parallel</code> un <code>task start &lt;id&gt;</code> suelto lo sabe sin el flag.' } },
        ],
        example: ['$ noteflow task start k3f9a a81zq --agent claude-code'],
      },
      {
        id: 'task-report',
        usage: 'noteflow task report <id> "<what you are doing>" [--percent <0-100>]',
        desc: {
          en: 'One line of progress (it replaces the previous one as what the agent is doing, and each one is kept with its time in the task’s timeline) — and the signal that the agent is alive. Brings a waiting task back to running.',
          es: 'Una línea de progreso (sustituye a la anterior como lo que hace el agente, y cada una queda con su hora en la línea de tiempo de la tarea) — y la señal de que el agente sigue vivo. Devuelve a «en curso» una tarea que esperaba respuesta.',
        },
        flags: [
          { flag: '--percent <0-100>', desc: { en: 'The agent’s estimate of how much of the whole task is done (<code>40</code> or <code>40%</code>; any other value → exit 1, nothing changes). The app shows it as a bar in the task’s report while the agent works. The text or <code>--percent</code> may go alone: the other keeps its last value.', es: 'La estimación del agente de cuánto lleva de la tarea entera (<code>40</code> o <code>40%</code>; otro valor → exit 1, no cambia nada). La app la enseña como una barra en el informe de la tarea mientras el agente trabaja. El texto o <code>--percent</code> pueden ir solos: el otro conserva su último valor.' } },
        ],
        example: ['$ noteflow task report k3f9a "reproducing the bug" --percent 20'],
      },
      {
        id: 'task-ask',
        usage: 'noteflow task ask <id> "<question>"',
        desc: {
          en: 'Sets the task to <code>waiting</code> and stores the question, which the app shows on the task. The agent asks the user in its own terminal and, once answered, goes on with <code>task report</code>.',
          es: 'Deja la tarea en <code>waiting</code> y guarda la pregunta, que la app enseña en la tarea. El agente pregunta al usuario en su propia terminal y, con la respuesta, sigue con <code>task report</code>.',
        },
      },
      {
        id: 'task-finish',
        usage: 'noteflow task finish <id> (--file <path> | --stdin | --summary "<text>")',
        desc: {
          en: 'Closes the task <strong>with a report</strong> (what was done, what changed, how to verify it): without one, or with an empty one, exit 1 and nothing changes. With on-finish <code>check</code> the task is done and its box checked; with <code>review</code> it is left for the user. Also records the commits and files changed since <code>start</code> when run in the same git repo. The report may show pictures: <code>![what it shows](shot.png)</code> and, on a line of its own, <code>![](flow.mmd)</code> (Mermaid) or <code>![](sketch.excalidraw)</code> point at local files (relative to the report file) that are embedded for the app to show, 1&nbsp;MB in all at most. Prints <code>Next: noteflow task start &lt;id&gt;</code> or <code>Queue complete</code>.',
          es: 'Cierra la tarea <strong>con un informe</strong> (qué se hizo, qué cambió, cómo verificarlo): sin informe, o con uno vacío, exit 1 y no cambia nada. Con on-finish <code>check</code> la tarea queda hecha y con la casilla marcada; con <code>review</code>, para que la revise el usuario. Registra además los commits y ficheros cambiados desde <code>start</code> si se ejecuta en el mismo repo git. El informe puede llevar imágenes: <code>![qué se ve](captura.png)</code> y, en su propia línea, <code>![](flujo.mmd)</code> (Mermaid) o <code>![](boceto.excalidraw)</code> apuntan a ficheros locales (relativos al del informe) que se incrustan para que la app los enseñe, 1&nbsp;MB entre todos como mucho. Imprime <code>Next: noteflow task start &lt;id&gt;</code> o <code>Queue complete</code>.',
        },
        flags: [
          { flag: '--file <path>', desc: { en: 'Read the report from a file.', es: 'Lee el informe de un fichero.' } },
          { flag: '--stdin', desc: { en: 'Read the report from stdin (only when asked: a pipe alone is not read).', es: 'Lee el informe de stdin (solo si se pide: un pipe por sí solo no se lee).' } },
          { flag: '--summary "<text>"', desc: { en: 'A one-line report.', es: 'Un informe de una línea.' } },
        ],
        example: ['$ noteflow task finish k3f9a --file report.md'],
      },
      {
        id: 'task-fail',
        usage: 'noteflow task fail <id> "<reason>"',
        desc: {
          en: 'Marks the task <code>failed</code>, with the reason. Prints the same <code>Next:</code> line as <code>finish</code>.',
          es: 'Marca la tarea como <code>failed</code>, con el motivo. Imprime la misma línea <code>Next:</code> que <code>finish</code>.',
        },
      },
      {
        id: 'task-list',
        usage: 'noteflow task list [--title <note>] [--section <s>] [--state <state>] [--json]',
        desc: {
          en: 'Every task with a marker and its state: <code>queued</code>, <code>running</code>, <code>waiting</code> (a question for the user), <code>review</code>, <code>done</code>, <code>failed</code> or <code>interrupted</code>. It also says <code>no-signal</code>: running / waiting with no <code>report</code> for more than <code>agentTasks.staleMinutes</code> (<code>settings.json</code>, default 90); and <code>accepted</code>: a queued task an agent has and has not started — both shown, never written.',
          es: 'Todas las tareas con marcador y su estado: <code>queued</code>, <code>running</code>, <code>waiting</code> (una pregunta para el usuario), <code>review</code>, <code>done</code>, <code>failed</code> o <code>interrupted</code>. También dice <code>no-signal</code>: en curso / esperando sin ningún <code>report</code> desde hace más de <code>agentTasks.staleMinutes</code> (<code>settings.json</code>, 90 por defecto); y <code>accepted</code>: una tarea en cola que un agente tiene y no ha empezado — las dos se muestran, nunca se escriben.',
        },
        flags: [
          { flag: '--json', desc: { en: 'One object per task: <code>id, state, markerState, checked, note, dirname, section, text, lastSignal, machine, agent, progress, percent, question</code> (and <code>usage</code> and <code>accepted</code> when known).', es: 'Un objeto por tarea: <code>id, state, markerState, checked, note, dirname, section, text, lastSignal, machine, agent, progress, percent, question</code> (y <code>usage</code> y <code>accepted</code> si se conocen).' } },
        ],
        example: ['$ noteflow task list --state queued --json'],
      },
      {
        id: 'task-show',
        usage: 'noteflow task show <id> [--json]',
        desc: {
          en: 'A task’s metadata, what the agent reported while it worked (each report, with its time) and its report (<code>--json</code> adds <code>percent</code>, <code>usage</code> when it is known, <code>progressLog</code>, <code>meta</code> and <code>report</code>).',
          es: 'Los metadatos de una tarea, lo que el agente fue informando (cada aviso, con su hora) y su informe (<code>--json</code> añade <code>percent</code>, <code>usage</code> si se conoce, <code>progressLog</code>, <code>meta</code> y <code>report</code>).',
        },
      },
      {
        id: 'task-dismiss',
        usage: 'noteflow task dismiss <id>',
        desc: {
          en: 'Removes the marker and the report; the checkbox is not touched.',
          es: 'Quita el marcador y el informe; la casilla no se toca.',
        },
      },
      {
        id: 'run',
        usage: 'noteflow run <id> [<id>…] | "<note>" ["<section>"] | --prompt-file <path>   [options]',
        desc: {
          en: 'Launches an AI agent on tasks. <strong>Run it yourself, inside the project folder</strong> the agent must work in (the app’s Run button opens a terminal there and runs it for you) — it is not a command for an agent to run on itself. The tasks are the ids given, in that order, or a note’s (and section’s) queued unchecked tasks in document order, without the accepted ones (none → exit 1). It pulls (with sync on), claims the batch like <code>task start</code>, builds the prompt in English or Spanish per the app’s language, and launches the agent as an interactive session in this terminal with the prompt as its first message. While the agent runs it keeps the tasks’ “alive” signal fresh; when the agent exits, for each task still open it asks <code>[d]one / [i]nterrupted / [f]ailed</code> (without a terminal → interrupted). Exit code: the agent’s. The agent’s command must be installed: not found in <code>PATH</code> → exit 1, nothing claimed.',
          es: 'Lanza un agente de IA sobre unas tareas. <strong>Ejecútalo tú, dentro de la carpeta del proyecto</strong> en la que debe trabajar el agente (el botón Ejecutar de la app abre una terminal ahí y lo ejecuta por ti) — no es un comando para que un agente se lance a sí mismo. Las tareas son los ids indicados, en ese orden, o las tareas en cola sin marcar de una nota (y sección) en orden de documento, menos las aceptadas (ninguna → exit 1). Hace el pull (con sync), reclama la tanda como <code>task start</code>, construye el prompt en inglés o español según el idioma de la app y lanza el agente como sesión interactiva en esta terminal con el prompt como primer mensaje. Mientras el agente trabaja mantiene fresca la señal de «vivo» de las tareas; cuando el agente sale, por cada tarea aún abierta pregunta <code>[d]one / [i]nterrupted / [f]ailed</code> (sin terminal → interrupted). Código de salida: el del agente. El comando del agente debe estar instalado: si no está en el <code>PATH</code> → exit 1, sin reclamar nada.',
        },
        flags: [
          { flag: '--agent <name|command>', desc: { en: '<code>claude</code> (default), <code>codex</code>, <code>gemini</code>, <code>opencode</code> — or any command: <code>"my-agent"</code> (the prompt is its only argument) or a template, <code>"my-agent --msg {prompt}"</code>. Placeholders: <code>{prompt}</code> and <code>{promptFile}</code> (path of a temp file holding it). <code>custom</code> = the template in <code>agentTasks.agentCommand</code>. Without the flag: <code>agentTasks.agent</code> of <code>settings.json</code>.', es: '<code>claude</code> (por defecto), <code>codex</code>, <code>gemini</code>, <code>opencode</code> — o cualquier comando: <code>"mi-agente"</code> (el prompt es su único argumento) o una plantilla, <code>"mi-agente --msg {prompt}"</code>. Marcadores: <code>{prompt}</code> y <code>{promptFile}</code> (ruta de un fichero temporal que lo contiene). <code>custom</code> = la plantilla de <code>agentTasks.agentCommand</code>. Sin la opción: <code>agentTasks.agent</code> de <code>settings.json</code>.' } },
          { flag: '--context-file <path>', desc: { en: 'Extra context for the tasks (UTF-8), added last as quoted reference material. Needs tasks; cannot be combined with <code>--prompt-file</code>.', es: 'Contexto adicional para las tareas (UTF-8), añadido al final como material de referencia citado. Requiere tareas; no se combina con <code>--prompt-file</code>.' } },
          { flag: '--prompt-file <path>', desc: { en: 'Your own prompt (UTF-8). With tasks: the file as it is, followed by the “already started” notice and the briefing — no rules are added. Without tasks: the file and nothing else, and <strong>nothing is tracked</strong> (no claim, no signal, no questions at the end).', es: 'Tu propio prompt (UTF-8). Con tareas: el fichero tal cual, seguido del aviso de «ya empezada» y el encargo — no se añaden reglas. Sin tareas: el fichero y nada más, y <strong>no se hace seguimiento</strong> (ni reclamación, ni señal, ni preguntas al final).' } },
          { flag: '--on-finish check|review', desc: { en: 'Like <code>task start</code> (tasks only).', es: 'Como en <code>task start</code> (solo con tareas).' } },
          { flag: '--parallel', desc: { en: 'Several tasks <strong>at the same time</strong>: the prompt tells the agent to accept them all and launch one subagent per task, each starting its own with <code>task start &lt;id&gt;</code> (tasks that touch the same files, or depend on each other, in one subagent; an agent without subagents does them one after another). No batch is recorded; every task keeps the run’s signal and is asked about at the end. With <code>agentTasks.commit</code> on, the subagents do not commit: the main agent commits the tasks’ files once they are all done. Ignored with one task; an error without tasks. The app passes it when Settings → Agent tasks → <em>Several tasks</em> is <em>In parallel</em>.', es: 'Varias tareas <strong>a la vez</strong>: el prompt le dice al agente que las acepte todas y lance un subagente por tarea, y cada uno empieza la suya con <code>task start &lt;id&gt;</code> (las que tocan los mismos ficheros, o dependen entre sí, en un mismo subagente; un agente sin subagentes las hace una detrás de otra). No se graba tanda; todas mantienen la señal del run y se pregunta por ellas al final. Con <code>agentTasks.commit</code> activo, los subagentes no commitean: el agente principal commitea los ficheros de las tareas cuando acaban todos. Con una sola tarea se ignora; sin tareas es un error. La app lo pasa cuando Ajustes → Tareas con agentes → <em>Varias tareas</em> está en <em>En paralelo</em>.' } },
          { flag: '--model <name>', desc: { en: 'The model the agent starts with, for a preset: <code>claude</code>, <code>codex</code> and <code>gemini</code> get it as their own <code>--model</code> (Claude Code takes aliases such as <code>opus</code>, <code>sonnet</code> or <code>haiku</code> — always the newest of the family — or a full name such as <code>claude-opus-5-5</code>). One word: letters, digits and <code>. _ - : / @ [ ]</code>. Not with <code>opencode</code> (its session takes no model flag) nor with a command of your own (put the model in its arguments). The task records it next to the agent. The app passes it from Settings → Agent tasks → <em>Model</em>.', es: 'El modelo con el que arranca el agente, para un agente predefinido: <code>claude</code>, <code>codex</code> y <code>gemini</code> lo reciben como su propio <code>--model</code> (Claude Code admite alias como <code>opus</code>, <code>sonnet</code> o <code>haiku</code> — siempre el más nuevo de la familia — o un nombre completo como <code>claude-opus-5-5</code>). Una palabra: letras, números y <code>. _ - : / @ [ ]</code>. No con <code>opencode</code> (su sesión no admite una opción de modelo) ni con un comando propio (pon el modelo en sus argumentos). La tarea lo guarda junto al agente. La app lo pasa desde Ajustes → Tareas con agentes → <em>Modelo</em>.' } },
          { flag: '--effort <level>', desc: { en: 'How hard Claude Code thinks: <code>low</code>, <code>medium</code>, <code>high</code>, <code>xhigh</code> or <code>max</code>, passed as its own <code>--effort</code> (after the model). Only with the <code>claude</code> preset: any other agent, or a command of your own, is an error. The task records it next to the model. The app passes it from Settings → Agent tasks → <em>Effort</em>.', es: 'Cuánto piensa Claude Code: <code>low</code>, <code>medium</code>, <code>high</code>, <code>xhigh</code> o <code>max</code>, que recibe como su propio <code>--effort</code> (detrás del modelo). Solo con el agente predefinido <code>claude</code>: con cualquier otro agente, o un comando propio, es un error. La tarea lo guarda junto al modelo. La app lo pasa desde Ajustes → Tareas con agentes → <em>Esfuerzo</em>.' } },
          { flag: '--no-pull', desc: { en: 'Skip the pull.', es: 'Omite el pull.' } },
          { flag: '--dry-run', desc: { en: 'Resolve the tasks, the agent and the prompt and print them — nothing is claimed, pulled or launched. Fails (exit 1) like the real run would.', es: 'Resuelve las tareas, el agente y el prompt y los imprime — no reclama, no hace pull ni lanza nada. Falla (exit 1) igual que la ejecución real.' } },
          { flag: '--json', desc: { en: 'With <code>--dry-run</code> only: the resolved run as JSON (tasks, agent, prompt…). Errors: <code>{ error, code }</code>.', es: 'Solo con <code>--dry-run</code>: la ejecución resuelta en JSON (tareas, agente, prompt…). Errores: <code>{ error, code }</code>.' } },
        ],
        example: [
          '$ noteflow run k3f9a a81zq',
          '$ noteflow run k3f9a a81zq p2x7m --parallel',
          '$ noteflow run "Project Alpha" Tasks --agent codex',
          '$ noteflow run k3f9a --model sonnet',
          '$ noteflow run k3f9a --model claude-opus-5-5 --effort high',
          '$ noteflow run k3f9a --context-file notes.txt',
          '$ noteflow run k3f9a --dry-run',
        ],
      },
    ]),
  },
  {
    id: 'maintenance',
    label: { en: 'Maintenance', es: 'Mantenimiento' },
    tok: 'pink',
    commands: g('pink', [
      {
        id: 'migrate',
        usage: 'noteflow migrate',
        desc: {
          en: 'One-time migration from the flat v1 layout (<code>&lt;slug&gt;-&lt;id&gt;.md</code>) to the v2 folder-per-note format. Writes the <code>.noteflow-format</code> marker and, with an accessible sync token, pushes the new layout and removes the flat files from the remote. Idempotent — the desktop app runs the same local migration on startup.',
          es: 'Migración única del formato plano v1 (<code>&lt;slug&gt;-&lt;id&gt;.md</code>) al formato v2 de carpeta por nota. Escribe el marcador <code>.noteflow-format</code> y, con un token de sincronización accesible, sube la nueva estructura y borra los archivos planos del remoto. Idempotente — la app de escritorio ejecuta la misma migración local al arrancar.',
        },
      },
      {
        id: 'self-update',
        usage: 'noteflow self-update',
        desc: {
          en: 'Download the latest <code>cli/noteflow.js</code> from GitHub and replace the current script. Also refreshes the AI agent skill (<code>noteflow-cli/SKILL.md</code>) wherever it is already installed — it never adds it anywhere new. Uses the public repo — no sync login needed. Handy on a headless RPi with no installer.',
          es: 'Descarga el último <code>cli/noteflow.js</code> de GitHub y reemplaza el script actual. Actualiza también la skill para agentes de IA (<code>noteflow-cli/SKILL.md</code>) donde ya esté instalada — nunca la añade en sitios nuevos. Usa el repo público — no requiere iniciar sesión para sincronizar. Útil en una Raspberry Pi sin interfaz gráfica ni instalador.',
        },
      },
      {
        id: 'status',
        usage: 'noteflow status [--json]',
        desc: {
          en: 'Show note count, notes directory, groups, GitHub state and last sync. JSON shape: <code>{ notesDir, noteCount, github: { owner, repo, lastSync, tokenAccessible, origin }, groups, desktopApp }</code>; <code>origin.pending: true</code> means sync waits for a choice after switching repo or account, and <code>origin.resolve</code> lists the options (see <code>origin</code>). <code>desktopApp</code> tells an agent what the desktop app uses so it can offer the same backend: <code>{ cloudSignedIn, cloudSyncEnabled, cloudEmail?, github: { owner, repo } | null }</code>, or <code>null</code> if the app’s settings aren’t found (the app’s sessions and tokens are never shared).',
          es: 'Muestra número de notas, directorio, grupos, estado de GitHub y última sincronización. JSON: <code>{ notesDir, noteCount, github: { owner, repo, lastSync, tokenAccessible, origin }, groups, desktopApp }</code>; <code>origin.pending: true</code> indica que la sincronización espera una elección tras cambiar de repo o cuenta, y <code>origin.resolve</code> lista las opciones (ver <code>origin</code>). <code>desktopApp</code> le dice a un agente qué usa la app de escritorio para proponer el mismo backend: <code>{ cloudSignedIn, cloudSyncEnabled, cloudEmail?, github: { owner, repo } | null }</code>, o <code>null</code> si no se encuentran los ajustes de la app (sus sesiones y tokens nunca se comparten).',
        },
      },
      {
        id: 'help',
        usage: 'noteflow help [command]',
        desc: {
          en: 'General help, or detailed help for one command (<code>help new</code>, <code>help folder</code>…).',
          es: 'Ayuda general, o detallada de un comando (<code>help new</code>, <code>help folder</code>…).',
        },
      },
    ]),
  },
];

// Global flags table (#flags section). `applies` is language-neutral.
export interface GlobalFlag {
  flag: string;
  applies: string;
  desc: L10n;
}

export const globalFlags: GlobalFlag[] = [
  {
    flag: '--json',
    applies: 'list · get · read · path · sections · new · add · set · delete · history · groups · folders · group create · folder create · status · cloud status · origin · login --no-wait · task list · task show · task next · task queue · run --dry-run',
    desc: { en: 'Machine-readable JSON output on stdout (info lines go to stderr).', es: 'Salida en JSON, para programas, por stdout (las líneas informativas van a stderr).' },
  },
  {
    flag: '--yes',
    applies: 'delete · group delete · folder delete · section delete',
    desc: { en: 'Skip the interactive confirmation.', es: 'Salta la confirmación interactiva.' },
  },
  {
    flag: '--archived',
    applies: 'list',
    desc: { en: 'Include archived notes.', es: 'Incluye notas archivadas.' },
  },
  {
    flag: '--section <name>',
    applies: 'read · path · get · add · set · history · task list',
    desc: { en: 'Target a section by name.', es: 'Apunta a una sección por nombre.' },
  },
  {
    flag: '--group <name>',
    applies: 'add · new · move · list · folders · folder *',
    desc: { en: 'Target / filter by a group.', es: 'Apunta a / filtra por un grupo.' },
  },
  {
    flag: '--folder <name>',
    applies: 'add · new · move · list',
    desc: { en: 'Target / filter by a folder (requires a group).', es: 'Apunta a / filtra por una carpeta (requiere grupo).' },
  },
  {
    flag: '--ungroup',
    applies: 'move',
    desc: { en: 'Take the note out of its group and folder.', es: 'Saca la nota del grupo y la carpeta.' },
  },
  {
    flag: '--text / --file / --stdin',
    applies: 'add · set',
    desc: { en: 'Source of the content to write — one only: two of them are an error (exit 1, nothing written).', es: 'Fuente del contenido a escribir — una sola: dos son un error (exit 1, no se escribe nada).' },
  },
  {
    flag: '--create',
    applies: 'add · set',
    desc: { en: 'Create a missing section (and, in <code>add</code>, a missing <code>--title</code> note) instead of failing.', es: 'Crea la sección que falte (y, en <code>add</code>, la nota de <code>--title</code>) en vez de fallar.' },
  },
  {
    flag: '--dry-run',
    applies: 'add · set · history --restore · run',
    desc: { en: 'Resolve the target without writing or syncing anything — fails exactly like the real run would. In <code>run</code>: nothing is claimed, pulled or launched.', es: 'Resuelve el destino sin escribir ni sincronizar — falla igual que lo haría la ejecución real. En <code>run</code>: no reclama, no hace pull ni lanza nada.' },
  },
  {
    flag: '--raw',
    applies: 'add · set · new · section add',
    desc: { en: 'Create the new section in text mode (default: markdown mode; <code>--markdown</code>/<code>--rich</code> are accepted aliases of the default).', es: 'Sección nueva en modo texto (por defecto: modo markdown; <code>--markdown</code>/<code>--rich</code> se aceptan como alias del modo por defecto).' },
  },
  {
    flag: '--force',
    applies: 'pull · history --restore · task start',
    desc: { en: '<code>pull</code> (GitHub only): take GitHub’s version of every note, even over local changes not pushed yet. <code>history --restore</code>: restore even if the current content could not be saved to the history first. <code>task start</code>: take over a task another agent holds with a recent signal.', es: '<code>pull</code> (solo GitHub): toma la versión de GitHub de cada nota, aunque pise cambios locales sin subir. <code>history --restore</code>: restaura aunque el contenido actual no se haya podido guardar antes en el historial. <code>task start</code>: toma una tarea que otro agente tiene con señal reciente.' },
  },
  {
    flag: '--no-pull',
    applies: 'login · cloud login · origin merge · task start · task accept · task next · run',
    desc: { en: 'Connect without the initial pull. In <code>task start</code> / <code>task accept</code> / <code>task next</code> / <code>run</code>: skip the pull they do first.', es: 'Conecta sin el pull inicial. En <code>task start</code> / <code>task accept</code> / <code>task next</code> / <code>run</code>: omite el pull que hacen antes.' },
  },
  {
    flag: '--merge',
    applies: 'login · cloud login',
    desc: { en: 'If the notes here were synced with another repo/account, merge them into the new one instead of waiting for <code>noteflow origin merge</code>.', es: 'Si las notas de aquí se sincronizaron con otro repo/cuenta, fusionarlas con el nuevo en vez de esperar a <code>noteflow origin merge</code>.' },
  },
  {
    flag: '--no-wait / --finish',
    applies: 'login',
    desc: { en: 'GitHub sign-in in two steps that never block: print the code and exit, then finish once authorized.', es: 'Inicio de sesión en GitHub en dos pasos que nunca bloquean: muestra el código y sale; luego termina una vez autorizado.' },
  },
  {
    flag: '--send-code / --code <code>',
    applies: 'cloud login <email>',
    desc: { en: 'NoteFlow Cloud sign-in in two steps, no prompts: email the code, then verify it.', es: 'Inicio de sesión en NoteFlow Cloud en dos pasos, sin preguntas interactivas: envía el código y luego lo verifica.' },
  },
];

// Group colours accepted by `group create --color` (brain-site.css rgb-triple tokens).
export const groupColors = ['accent', 'accent-2', 'red', 'cyan', 'purple', 'text', 'orange', 'pink'];
