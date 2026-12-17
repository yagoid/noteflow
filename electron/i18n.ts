// Main-process i18n. `electron/` compiles separately to `dist-electron/` and must
// not import from `src/`, so this is a small self-contained mirror of the string
// tree. It covers every user-facing string the main process shows natively: the
// tray menu + tooltips, OS notifications, and native file-dialog titles. All of
// these are resolved at call-time from the persisted `language` setting (see
// `mainMessages()` in main.ts) so they follow the same live-switch behaviour as
// the renderer. Alarm notifications carry only user content (note title + task
// text), so there is nothing to translate there. The sync engine also takes the
// label of the conflict copies it creates from here (injected by main.ts).

export type Lang = 'en' | 'es' | 'zh-CN'
export type LanguageSetting = Lang | 'system'

export interface TrayMessages {
  tooltip: string
  tooltipShortcutUnavailable: string
  open: string
  newNote: string
  openNotesFolder: string
  quit: string
}

export interface NotificationMessages {
  updateDownloadedTitle: string
  updateDownloadedBody: string
}

export interface DialogMessages {
  chooseNotesFolder: string
  exportNote: string
  chooseDestinationFolder: string
  exportNotes: string
  importNotes: string
  chooseMarkdownFolder: string
  importNotion: string
  importGoogleKeep: string
  importOneNote: string
  importOneNoteFolder: string
  addFilesToProfile: string
  attachFilesToChat: string
  // Linked notes (external text files): pick files to link / the new location of one, and
  // the picker's filters.
  linkFiles: string
  relocateLinkedFile: string
  linkFilterAllFiles: string
  linkFilterMarkdown: string
  // Agent tasks → Run: the project folder of a note (where the agent works).
  chooseAgentFolder: string
  // Agent tasks → Run: the native approval of a CUSTOM command / link (shown with its exact
  // text as the first paragraph of the detail; Cancel is the default button).
  agentApproveCommand: string
  agentApproveCommandDetail: string
  agentApproveCommandConfirm: string
  agentApproveUrl: string
  agentApproveUrlDetail: string
  // Added for an http(s) link.
  agentApproveUrlWeb: string
  agentApproveUrlConfirm: string
  agentApproveCancel: string
  // "Run on another computer" (agentRemote.ts): what lets another device launch agents on this
  // computer with nobody at the keyboard is confirmed in main's own window (confirmWindow.ts;
  // Cancel has the focus). `agentRemoteEnableAllNote`: added when switching on with 'all' (the
  // default of a new host), so switching on says what 'all' means too.
  agentRemoteEnable: string
  agentRemoteEnableDetail: string
  agentRemoteEnableAllNote: string
  agentRemoteEnableConfirm: string
  agentRemoteAll: string
  agentRemoteAllDetail: string
  agentRemoteAllConfirm: string
  agentRemotePair: string
  agentRemotePairDetail: string
  agentRemotePairConfirm: string
}

export interface ChatErrorMessages {
  quotaExceeded: string
  // NoteFlow AI proxy answered 401 (session token rejected) / 403 (no active plan).
  managedSignInAgain: string
  managedSubscriptionInactive: string
  // No access token for the managed preset (account.getAccessTokenResult): why.
  managedNoSession: string
  managedOffline: string
  managedKeychainLocked: string
  managedServiceUnavailable: string
  // The user turned the assistant off (Settings → AI → "Off"): chat and profile refuse to run.
  assistantOff: string
}

// "Couldn't connect" of a BYO / local LLM server (Test, Load list, chat): `{url}` = its base URL.
// `local` for an address on this computer (Ollama, LM Studio…), `remote` for the rest.
export interface LlmConnectionMessages {
  local: string
  remote: string
}

type Plural = { one: string; other: string }

// What the chat agent's tool calls show in the chat activity rows and the confirmation card
// (electron/ai/llm/tools.ts). Only these UI labels: what the tools answer to the model stays
// in English. `{title}` = note title, `{name}` = section/group/folder name, `{count}` = number.
export interface ChatToolMessages {
  untitled: string
  someNote: string
  someGroup: string
  someFolder: string
  running: {
    listNotes: string
    readNote: string
    listGroups: string
    searchFor: string
    searchNotes: string
    createNoteNamed: string
    createNote: string
    updateNote: string
    addSectionNamed: string
    addSection: string
    editSection: string
    renameSection: string
    createGroupNamed: string
    createGroup: string
    createFolderNamed: string
    createFolder: string
    renameGroup: string
    renameFolder: string
    deleteNote: string
    deleteSection: string
    deleteGroup: string
    deleteFolder: string
  }
  done: {
    listedNotes: Plural
    listedGroups: Plural
    readNote: string
    searchUnavailable: string
    noMatches: string
    foundMatches: Plural
    createdNote: string
    updatedNote: string
    addedSection: string
    updatedSection: string
    renamedSection: string
    createdGroup: string
    createdFolder: string
    renamedGroup: string
    renamedFolder: string
    unlinkedNote: string
    deletedNote: string
    deletedSection: string
    deletedGroup: string
    deletedFolder: string
    cancelled: string
  }
  failed: {
    noteNotFound: string
    sectionNotFound: string
    groupNotFound: string
    folderNotFound: string
    encrypted: string
    linkedStructure: string
    hiddenFromAi: string
    linkedWrite: string
    unknownTool: string
    toolFailed: string
  }
  // Confirmation card of a destructive tool: what it will affect.
  target: {
    linkedNote: string
    note: string
    unknownNote: string
    section: string
    sectionGone: string
    group: string
    groupGone: string
    folder: string
    folderGone: string
  }
}

export interface SyncMessages {
  // Suffix of the title of a conflict copy made by the NoteFlow Cloud pull:
  // '<title> (<conflictCopy> YYYY-MM-DD HH:mm)'.
  conflictCopy: string
  // The same for an edit of another device to a note encrypted here: it is kept
  // as a note of its own, which is NOT encrypted.
  unencryptedCopy: string
  // Marker lines around a conflict block the pull (NoteFlow Cloud or GitHub)
  // writes INTO a section both devices changed on the same lines (rendered as
  // `> <text>`). The merged text syncs to every device, so they never say
  // "this device": opening = `{time}` of the merge + `{device}` (hostname of
  // the merging computer) whose lines follow; separator = the version already
  // synced (the remote) follows; closing.
  conflictMarkers: { local: string; remote: string; end: string }
}

export interface Messages {
  subscription: Record<'pending' | 'invalid' | 'noModels' | 'connect' | 'changed', string>
  claudePlan: Record<'install' | 'session' | 'changed' | 'cancelled' | 'timeout' | 'reply' | 'failure' | 'textOnly', string>
  tray: TrayMessages
  notifications: NotificationMessages
  dialogs: DialogMessages
  chatErrors: ChatErrorMessages
  llmConnection: LlmConnectionMessages
  chatTools: ChatToolMessages
  sync: SyncMessages
}

const en: Messages = {
  subscription: { pending: 'A connection change is already in progress.', invalid: 'Invalid subscription connection.', noModels: 'Your ChatGPT account has no available models.', connect: 'Connect your subscription and choose a model in Settings → AI.', changed: 'The connected account has changed. Check the selected account and try again.' },
  claudePlan: {
    install: 'Install the current native Claude Code CLI, then sign in with claude auth login.',
    changed: 'The signed-in Claude account has changed. Disconnect and reconnect Claude in NoteFlow to use this account.',
    session: 'Sign in with your Claude plan using claude auth login. Update Claude Code if already signed in.',
    cancelled: 'Claude request cancelled.', timeout: 'Claude Code took too long to respond.',
    reply: 'Claude Code returned an incomplete or invalid response. Please retry.',
    failure: 'Claude Code could not complete the request. Check your connection, plan usage and selected model.',
    textOnly: 'The Claude subscription connection accepts text. Remove image and PDF attachments.',
  },
  tray: {
    tooltip: 'NoteFlow — quick notes',
    tooltipShortcutUnavailable: 'NoteFlow — shortcut unavailable (Ctrl+Shift+Space)',
    open: 'Open NoteFlow',
    newNote: 'New Note',
    openNotesFolder: 'Open notes folder',
    quit: 'Quit',
  },
  notifications: {
    updateDownloadedTitle: 'Update downloaded',
    updateDownloadedBody: 'Drag NoteFlow to your Applications folder to finish updating, then reopen it.',
  },
  dialogs: {
    chooseNotesFolder: 'Choose notes folder',
    exportNote: 'Export note',
    chooseDestinationFolder: 'Choose destination folder',
    exportNotes: 'Export notes',
    importNotes: 'Import notes',
    chooseMarkdownFolder: 'Choose a folder of Markdown notes',
    importNotion: 'Import Notion export',
    importGoogleKeep: 'Import Google Keep export',
    importOneNote: 'Import OneNote pages (.mht)',
    importOneNoteFolder: 'Choose a folder of OneNote .mht files',
    addFilesToProfile: 'Add files to your profile',
    attachFilesToChat: 'Attach files to the chat',
    linkFiles: 'Link files',
    relocateLinkedFile: 'Locate the linked file',
    linkFilterAllFiles: 'All files',
    linkFilterMarkdown: 'Markdown',
    chooseAgentFolder: 'Choose the project folder for this note',
    agentApproveCommand: 'Run this command with your tasks?',
    agentApproveCommandDetail:
      'NoteFlow will run this command in a terminal, in the project folder of the note, and hand it your tasks. Only continue if you wrote this command yourself in Settings → Agent tasks. You will be asked again if it changes.',
    agentApproveCommandConfirm: 'Run this command with your tasks',
    agentApproveUrl: 'Open this link with your tasks?',
    agentApproveUrlDetail:
      'NoteFlow will open this link with the prompt (your tasks and the text you selected) and the project folder of the note filled in. Only continue if you wrote this link yourself in Settings → Agent tasks. You will be asked again if it changes.',
    agentApproveUrlWeb: 'This is a web link: the text of the prompt — content of your notes — travels in the address to that server.',
    agentApproveUrlConfirm: 'Open this link with your tasks',
    agentApproveCancel: 'Cancel',
    agentRemoteEnable: 'Let your other devices run agents on this computer?',
    agentRemoteEnableDetail:
      'Devices you pair with this computer will be able to start an AI agent here, in a terminal, on the tasks they ask for — with nobody at the keyboard. Only notes with a project folder on this computer run. Only continue if you switched this on yourself.',
    agentRemoteEnableAllNote:
      'Permissions are set to Everything: agents will run commands in the project folder without asking anyone first. You can change it to Edits only right after.',
    agentRemoteEnableConfirm: 'Allow requests from other devices',
    agentRemoteAll: 'Let agents run commands without asking?',
    agentRemoteAllDetail:
      'When another device asks this computer to run tasks, the agent will run commands in the project folder without asking anyone first. Only continue if you chose this yourself.',
    agentRemoteAllConfirm: 'Run commands without asking',
    agentRemotePair: 'Pair a new device with this computer?',
    agentRemotePairDetail:
      'NoteFlow will create a pairing code. Whoever has it can ask this computer to run agents on your tasks. Only continue if you are pairing a device of yours.',
    agentRemotePairConfirm: 'Create pairing code',
  },
  chatErrors: {
    quotaExceeded: "This month's NoteFlow AI allowance is used up, or what's left isn't enough for this request — try a cheaper model. It resets on the 1st of next month.",
    managedSignInAgain: 'Your NoteFlow session has expired. Sign in again from Settings → Account.',
    managedSubscriptionInactive: "NoteFlow AI needs an active subscription and yours isn't active. Check your plan in Settings → Account.",
    managedNoSession: 'NoteFlow AI needs your NoteFlow account. Sign in from Settings → Account and try again.',
    managedOffline: "Couldn't reach NoteFlow AI. Check your internet connection and try again.",
    managedKeychainLocked: "Couldn't unlock your saved NoteFlow session — your system keychain may be locked. Unlock it and try again.",
    managedServiceUnavailable: 'The NoteFlow account service is temporarily unavailable. Please try again in a moment.',
    assistantOff: 'The AI assistant is turned off. Turn it back on in Settings → AI.',
  },
  llmConnection: {
    local: "Couldn't connect to {url}. Check that the server is running (for Ollama, open the app or run ollama serve) and that the address is right.",
    remote: "Couldn't connect to {url}. Check your internet connection and the server address.",
  },
  chatTools: {
    untitled: 'Untitled',
    someNote: 'note',
    someGroup: 'group',
    someFolder: 'folder',
    running: {
      listNotes: 'Listing notes…',
      readNote: 'Reading "{title}"…',
      listGroups: 'Listing groups…',
      searchFor: 'Searching for "{query}"…',
      searchNotes: 'Searching notes…',
      createNoteNamed: 'Creating note "{title}"…',
      createNote: 'Creating note…',
      updateNote: 'Updating "{title}"…',
      addSectionNamed: 'Adding section "{name}"…',
      addSection: 'Adding section…',
      editSection: 'Editing section of "{title}"…',
      renameSection: 'Renaming section of "{title}"…',
      createGroupNamed: 'Creating group "{name}"…',
      createGroup: 'Creating group…',
      createFolderNamed: 'Creating folder "{name}"…',
      createFolder: 'Creating folder…',
      renameGroup: 'Renaming group "{name}"…',
      renameFolder: 'Renaming folder "{name}"…',
      deleteNote: 'Deleting "{title}"…',
      deleteSection: 'Deleting section of "{title}"…',
      deleteGroup: 'Deleting group "{name}"…',
      deleteFolder: 'Deleting folder "{name}"…',
    },
    done: {
      listedNotes: { one: 'Listed 1 note', other: 'Listed {count} notes' },
      listedGroups: { one: 'Listed 1 group', other: 'Listed {count} groups' },
      readNote: 'Read "{title}"',
      searchUnavailable: 'Search unavailable',
      noMatches: 'No matches',
      foundMatches: { one: 'Found 1 match', other: 'Found {count} matches' },
      createdNote: 'Created note "{title}"',
      updatedNote: 'Updated "{title}"',
      addedSection: 'Added section "{name}"',
      updatedSection: 'Updated section',
      renamedSection: 'Renamed section',
      createdGroup: 'Created group "{name}"',
      createdFolder: 'Created folder "{name}"',
      renamedGroup: 'Renamed group',
      renamedFolder: 'Renamed folder',
      unlinkedNote: 'Unlinked "{title}"',
      deletedNote: 'Deleted note "{title}"',
      deletedSection: 'Deleted section',
      deletedGroup: 'Deleted group',
      deletedFolder: 'Deleted folder',
      cancelled: 'Cancelled',
    },
    failed: {
      noteNotFound: 'Note not found',
      sectionNotFound: 'Section not found in "{title}"',
      groupNotFound: 'Group not found',
      folderNotFound: 'Folder not found',
      encrypted: "Can't edit an encrypted note",
      linkedStructure: 'A linked note only lets its content be edited',
      hiddenFromAi: 'This note is hidden from the AI',
      linkedWrite: "Couldn't write the linked file: {error}",
      unknownTool: 'Unknown tool: {name}',
      toolFailed: 'Failed: {error}',
    },
    target: {
      linkedNote: 'linked note "{title}" (it is only unlinked from NoteFlow — the file is not deleted)',
      note: 'note "{title}"',
      unknownNote: 'an unknown note (id {id} not found — it may already be gone)',
      section: 'section "{name}" in note "{title}"',
      sectionGone: 'a section that no longer exists',
      group: 'group "{name}" (its notes are kept, just ungrouped)',
      groupGone: 'a group that no longer exists',
      folder: 'folder "{name}" (its notes keep their group)',
      folderGone: 'a folder that no longer exists',
    },
  },
  sync: {
    conflictCopy: 'conflict copy',
    unencryptedCopy: 'unencrypted copy',
    conflictMarkers: {
      local: '⚠️ Sync conflict ({time}) — version from {device}:',
      remote: '⚠️ Sync conflict — version already synced:',
      end: '⚠️ End of sync conflict',
    },
  },
}

// `: Messages` forces key parity with English at compile time.
const es: Messages = {
  subscription: { pending: 'Ya hay un cambio de conexión en curso.', invalid: 'Conexión de suscripción no válida.', noModels: 'Tu cuenta de ChatGPT no tiene modelos disponibles.', connect: 'Conecta tu suscripción y elige un modelo en Ajustes → IA.', changed: 'La cuenta conectada ha cambiado. Revisa la cuenta elegida y vuelve a intentarlo.' },
  claudePlan: {
    install: 'Instala la versión actual del CLI nativo de Claude Code e inicia sesión con claude auth login.',
    changed: 'La cuenta de Claude ha cambiado. Para usar esta cuenta, desconecta Claude en NoteFlow y vuelve a conectarlo.',
    session: 'Inicia sesión con tu plan de Claude mediante claude auth login. Si ya lo hiciste, actualiza Claude Code.',
    cancelled: 'Petición a Claude cancelada.', timeout: 'Claude Code tardó demasiado en responder.',
    reply: 'Claude Code devolvió una respuesta incompleta o inválida. Inténtalo otra vez.',
    failure: 'Claude Code no pudo completar la petición. Comprueba la conexión, el consumo del plan y el modelo elegido.',
    textOnly: 'La conexión por suscripción de Claude admite texto. Quita las imágenes y los PDF adjuntos.',
  },
  tray: {
    tooltip: 'NoteFlow — notas rápidas',
    tooltipShortcutUnavailable: 'NoteFlow — atajo no disponible (Ctrl+Shift+Space)',
    open: 'Abrir NoteFlow',
    newNote: 'Nueva nota',
    openNotesFolder: 'Abrir carpeta de notas',
    quit: 'Salir',
  },
  notifications: {
    updateDownloadedTitle: 'Actualización descargada',
    updateDownloadedBody: 'Arrastra NoteFlow a tu carpeta de Aplicaciones para terminar de actualizar y vuelve a abrirlo.',
  },
  dialogs: {
    chooseNotesFolder: 'Elegir carpeta de notas',
    exportNote: 'Exportar nota',
    chooseDestinationFolder: 'Elegir carpeta de destino',
    exportNotes: 'Exportar notas',
    importNotes: 'Importar notas',
    chooseMarkdownFolder: 'Elegir una carpeta de notas Markdown',
    importNotion: 'Importar exportación de Notion',
    importGoogleKeep: 'Importar exportación de Google Keep',
    importOneNote: 'Importar páginas de OneNote (.mht)',
    importOneNoteFolder: 'Elegir una carpeta con archivos .mht de OneNote',
    addFilesToProfile: 'Añadir archivos a tu perfil',
    attachFilesToChat: 'Adjuntar archivos al chat',
    linkFiles: 'Vincular archivos',
    relocateLinkedFile: 'Localizar el archivo vinculado',
    linkFilterAllFiles: 'Todos los archivos',
    linkFilterMarkdown: 'Markdown',
    chooseAgentFolder: 'Elige la carpeta del proyecto de esta nota',
    agentApproveCommand: '¿Ejecutar este comando con tus tareas?',
    agentApproveCommandDetail:
      'NoteFlow ejecutará este comando en una terminal, en la carpeta del proyecto de la nota, y le pasará tus tareas. Continúa solo si este comando lo escribiste tú en Ajustes → Tareas con agentes. Se te volverá a preguntar si cambia.',
    agentApproveCommandConfirm: 'Ejecutar este comando con tus tareas',
    agentApproveUrl: '¿Abrir este enlace con tus tareas?',
    agentApproveUrlDetail:
      'NoteFlow abrirá este enlace con el prompt (tus tareas y el texto que hayas seleccionado) y la carpeta del proyecto de la nota ya rellenados. Continúa solo si este enlace lo escribiste tú en Ajustes → Tareas con agentes. Se te volverá a preguntar si cambia.',
    agentApproveUrlWeb: 'Es un enlace web: el texto del prompt —contenido de tus notas— viaja en la dirección hasta ese servidor.',
    agentApproveUrlConfirm: 'Abrir este enlace con tus tareas',
    agentApproveCancel: 'Cancelar',
    agentRemoteEnable: '¿Permitir que tus otros dispositivos ejecuten agentes en este equipo?',
    agentRemoteEnableDetail:
      'Los dispositivos que emparejes con este equipo podrán arrancar aquí un agente de IA, en una terminal, con las tareas que pidan, sin nadie delante. Solo se ejecutan las notas con carpeta de proyecto en este equipo. Continúa solo si lo has activado tú.',
    agentRemoteEnableAllNote:
      'Los permisos están en Todo: los agentes ejecutarán comandos en la carpeta del proyecto sin preguntar antes a nadie. Puedes cambiarlo a Solo ediciones justo después.',
    agentRemoteEnableConfirm: 'Permitir peticiones de otros dispositivos',
    agentRemoteAll: '¿Dejar que los agentes ejecuten comandos sin preguntar?',
    agentRemoteAllDetail:
      'Cuando otro dispositivo pida a este equipo que ejecute tareas, el agente ejecutará comandos en la carpeta del proyecto sin preguntar antes a nadie. Continúa solo si lo has elegido tú.',
    agentRemoteAllConfirm: 'Ejecutar comandos sin preguntar',
    agentRemotePair: '¿Emparejar un dispositivo nuevo con este equipo?',
    agentRemotePairDetail:
      'NoteFlow creará un código de emparejamiento. Quien lo tenga podrá pedir a este equipo que ejecute agentes con tus tareas. Continúa solo si estás emparejando un dispositivo tuyo.',
    agentRemotePairConfirm: 'Crear código de emparejamiento',
  },
  chatErrors: {
    quotaExceeded: 'La asignación de NoteFlow AI de este mes se ha agotado, o lo que queda no basta para esta petición — prueba con un modelo más barato. Se renueva el día 1 del mes que viene.',
    managedSignInAgain: 'Tu sesión de NoteFlow ha caducado. Vuelve a iniciar sesión en Ajustes → Cuenta.',
    managedSubscriptionInactive: 'NoteFlow AI necesita una suscripción activa y la tuya no lo está. Revisa tu plan en Ajustes → Cuenta.',
    managedNoSession: 'NoteFlow AI necesita tu cuenta de NoteFlow. Inicia sesión en Ajustes → Cuenta e inténtalo de nuevo.',
    managedOffline: 'No se pudo conectar con NoteFlow AI. Comprueba tu conexión a internet e inténtalo de nuevo.',
    managedKeychainLocked: 'No se pudo desbloquear tu sesión de NoteFlow guardada — puede que el llavero del sistema esté bloqueado. Desbloquéalo e inténtalo de nuevo.',
    managedServiceUnavailable: 'El servicio de cuentas de NoteFlow no está disponible en este momento. Inténtalo de nuevo en un momento.',
    assistantOff: 'El asistente de IA está desactivado. Vuelve a activarlo en Ajustes → IA.',
  },
  llmConnection: {
    local: 'No se pudo conectar con {url}. Comprueba que el servidor está en marcha (con Ollama, abre la app o ejecuta ollama serve) y que la dirección es correcta.',
    remote: 'No se pudo conectar con {url}. Comprueba tu conexión a internet y la dirección del servidor.',
  },
  chatTools: {
    untitled: 'Sin título',
    someNote: 'nota',
    someGroup: 'grupo',
    someFolder: 'carpeta',
    running: {
      listNotes: 'Listando notas…',
      readNote: 'Leyendo «{title}»…',
      listGroups: 'Listando grupos…',
      searchFor: 'Buscando «{query}»…',
      searchNotes: 'Buscando notas…',
      createNoteNamed: 'Creando la nota «{title}»…',
      createNote: 'Creando nota…',
      updateNote: 'Actualizando «{title}»…',
      addSectionNamed: 'Añadiendo la sección «{name}»…',
      addSection: 'Añadiendo sección…',
      editSection: 'Editando una sección de «{title}»…',
      renameSection: 'Renombrando una sección de «{title}»…',
      createGroupNamed: 'Creando el grupo «{name}»…',
      createGroup: 'Creando grupo…',
      createFolderNamed: 'Creando la carpeta «{name}»…',
      createFolder: 'Creando carpeta…',
      renameGroup: 'Renombrando el grupo «{name}»…',
      renameFolder: 'Renombrando la carpeta «{name}»…',
      deleteNote: 'Borrando «{title}»…',
      deleteSection: 'Borrando una sección de «{title}»…',
      deleteGroup: 'Borrando el grupo «{name}»…',
      deleteFolder: 'Borrando la carpeta «{name}»…',
    },
    done: {
      listedNotes: { one: '1 nota listada', other: '{count} notas listadas' },
      listedGroups: { one: '1 grupo listado', other: '{count} grupos listados' },
      readNote: 'Leída «{title}»',
      searchUnavailable: 'Búsqueda no disponible',
      noMatches: 'Sin resultados',
      foundMatches: { one: '1 resultado', other: '{count} resultados' },
      createdNote: 'Nota «{title}» creada',
      updatedNote: '«{title}» actualizada',
      addedSection: 'Sección «{name}» añadida',
      updatedSection: 'Sección actualizada',
      renamedSection: 'Sección renombrada',
      createdGroup: 'Grupo «{name}» creado',
      createdFolder: 'Carpeta «{name}» creada',
      renamedGroup: 'Grupo renombrado',
      renamedFolder: 'Carpeta renombrada',
      unlinkedNote: '«{title}» desvinculada',
      deletedNote: 'Nota «{title}» borrada',
      deletedSection: 'Sección borrada',
      deletedGroup: 'Grupo borrado',
      deletedFolder: 'Carpeta borrada',
      cancelled: 'Cancelado',
    },
    failed: {
      noteNotFound: 'Nota no encontrada',
      sectionNotFound: 'Sección no encontrada en «{title}»',
      groupNotFound: 'Grupo no encontrado',
      folderNotFound: 'Carpeta no encontrada',
      encrypted: 'No se puede editar una nota cifrada',
      linkedStructure: 'De una nota vinculada solo se puede editar el contenido',
      hiddenFromAi: 'Esta nota está oculta para la IA',
      linkedWrite: 'No se pudo escribir el archivo vinculado: {error}',
      unknownTool: 'Herramienta desconocida: {name}',
      toolFailed: 'Error: {error}',
    },
    target: {
      linkedNote: 'la nota vinculada «{title}» (solo se desvincula de NoteFlow: el archivo no se borra)',
      note: 'la nota «{title}»',
      unknownNote: 'una nota desconocida (no hay ninguna con id {id}: puede que ya no exista)',
      section: 'la sección «{name}» de la nota «{title}»',
      sectionGone: 'una sección que ya no existe',
      group: 'el grupo «{name}» (sus notas se conservan, sin grupo)',
      groupGone: 'un grupo que ya no existe',
      folder: 'la carpeta «{name}» (sus notas mantienen su grupo)',
      folderGone: 'una carpeta que ya no existe',
    },
  },
  sync: {
    conflictCopy: 'copia en conflicto',
    unencryptedCopy: 'copia sin cifrar',
    conflictMarkers: {
      local: '⚠️ Conflicto de sincronización ({time}) — versión de {device}:',
      remote: '⚠️ Conflicto de sincronización — versión ya sincronizada:',
      end: '⚠️ Fin del conflicto de sincronización',
    },
  },
}

const zhCN: Messages = {
  subscription: { pending: '正在更改连接，请稍候。', invalid: '订阅连接无效。', noModels: '你的 ChatGPT 账号没有可用模型。', connect: '请在「设置 → AI」中连接订阅并选择模型。', changed: '已连接的账号发生变化，请检查所选账号后重试。' },
  claudePlan: {
    install: '安装最新版原生 Claude Code CLI，然后运行 claude auth login 登录。',
    changed: '已登录的 Claude 账号发生变化。请在 NoteFlow 中断开并重新连接 Claude，以使用此账号。',
    session: '请运行 claude auth login 登录 Claude 订阅账号。若已登录，请更新 Claude Code。',
    cancelled: '已取消 Claude 请求。', timeout: 'Claude Code 响应超时。',
    reply: 'Claude Code 返回的响应不完整或无效，请重试。',
    failure: 'Claude Code 无法完成请求，请检查网络连接、订阅用量和所选模型。',
    textOnly: 'Claude 订阅连接仅接受文本，请移除图片和 PDF 附件。',
  },
  tray: {
    tooltip: 'NoteFlow — 快速笔记',
    tooltipShortcutUnavailable: 'NoteFlow — 快捷键不可用 (Ctrl+Shift+Space)',
    open: '打开 NoteFlow',
    newNote: '新建笔记',
    openNotesFolder: '打开笔记文件夹',
    quit: '退出',
  },
  notifications: {
    updateDownloadedTitle: '更新已下载',
    updateDownloadedBody: '将 NoteFlow 拖入「应用程序」文件夹完成更新，然后重新打开。',
  },
  dialogs: {
    chooseNotesFolder: '选择笔记文件夹',
    exportNote: '导出笔记',
    chooseDestinationFolder: '选择目标文件夹',
    exportNotes: '导出笔记',
    importNotes: '导入笔记',
    chooseMarkdownFolder: '选择 Markdown 笔记文件夹',
    importNotion: '导入 Notion 导出文件',
    importGoogleKeep: '导入 Google Keep 导出文件',
    importOneNote: '导入 OneNote 页面 (.mht)',
    importOneNoteFolder: '选择包含 OneNote .mht 文件的文件夹',
    addFilesToProfile: '为个人资料添加文件',
    attachFilesToChat: '为聊天添加附件',
    linkFiles: '链接文件',
    relocateLinkedFile: '定位链接文件',
    linkFilterAllFiles: '所有文件',
    linkFilterMarkdown: 'Markdown',
    chooseAgentFolder: '为此笔记选择项目文件夹',
    agentApproveCommand: '使用此命令运行你的任务？',
    agentApproveCommandDetail:
      'NoteFlow 将在笔记的项目文件夹中打开终端，运行此命令并将任务交给它。仅在你本人于「设置 → 智能体任务」中填写了此命令时才继续。命令更改后会再次询问。',
    agentApproveCommandConfirm: '使用此命令运行任务',
    agentApproveUrl: '使用此链接打开你的任务？',
    agentApproveUrlDetail:
      'NoteFlow 会填入提示词（任务和你选中的文本）及笔记的项目文件夹并打开此链接。仅在你本人于「设置 → 智能体任务」中填写了此链接时才继续。链接更改后会再次询问。',
    agentApproveUrlWeb: '这是网页链接，含有笔记内容的提示词会随网址发送到目标服务器。',
    agentApproveUrlConfirm: '使用此链接打开任务',
    agentApproveCancel: '取消',
    agentRemoteEnable: '允许其他设备在本机运行智能体？',
    agentRemoteEnableDetail:
      '与本机配对的设备将能在无人值守的情况下启动本机终端中的 AI 智能体，运行它们请求的任务。仅限在本机设有项目文件夹的笔记。请确认是你本人开启了此功能后再继续。',
    agentRemoteEnableAllNote:
      '当前为全部权限，智能体无需询问即可在项目文件夹中运行命令。稍后可立即改为「仅编辑」。',
    agentRemoteEnableConfirm: '允许来自其他设备的请求',
    agentRemoteAll: '允许智能体无需询问即可运行命令？',
    agentRemoteAllDetail:
      '其他设备请求本机运行任务时，智能体无需询问即可在项目文件夹中运行命令。请确认是你本人选择了此选项后再继续。',
    agentRemoteAllConfirm: '无需询问即可运行命令',
    agentRemotePair: '将新设备与本机配对？',
    agentRemotePairDetail:
      'NoteFlow 将生成配对码。任何持有码的人都能请求本机运行智能体处理你的任务。仅在配对自己的设备时才继续。',
    agentRemotePairConfirm: '生成配对码',
  },
  chatErrors: {
    quotaExceeded: '本月 NoteFlow AI 额度已用完或不足以完成本次请求，请尝试费用更低的模型。额度将在下月 1 日重置。',
    managedSignInAgain: 'NoteFlow 会话已过期，请在「设置 → 账号」中重新登录。',
    managedSubscriptionInactive: 'NoteFlow AI 需要有效订阅。你的订阅尚未生效或已失效，请在「设置 → 账号」中检查方案。',
    managedNoSession: 'NoteFlow AI 需要 NoteFlow 账号。请在「设置 → 账号」中登录后重试。',
    managedOffline: '无法连接 NoteFlow AI，请检查网络连接后重试。',
    managedKeychainLocked: '无法解锁已保存的 NoteFlow 会话，系统钥匙串可能已锁定。请解锁后重试。',
    managedServiceUnavailable: 'NoteFlow 账号服务暂不可用，请稍后重试。',
    assistantOff: 'AI 助手已关闭。可在「设置 → AI」中重新开启。',
  },
  llmConnection: {
    local: '无法连接 {url}。请检查服务器是否运行（使用 Ollama 时，请打开应用或运行 ollama serve），并确认地址正确。',
    remote: '无法连接 {url}。请检查网络连接和服务器地址。',
  },
  chatTools: {
    untitled: '未命名',
    someNote: '笔记',
    someGroup: '分组',
    someFolder: '文件夹',
    running: {
      listNotes: '正在获取笔记列表…',
      readNote: '正在读取「{title}」…',
      listGroups: '正在获取分组列表…',
      searchFor: '正在搜索「{query}」…',
      searchNotes: '正在搜索笔记…',
      createNoteNamed: '正在创建笔记「{title}」…',
      createNote: '正在创建笔记…',
      updateNote: '正在更新「{title}」…',
      addSectionNamed: '正在添加分区「{name}」…',
      addSection: '正在添加分区…',
      editSection: '正在编辑「{title}」的分区…',
      renameSection: '正在重命名「{title}」的分区…',
      createGroupNamed: '正在创建分组「{name}」…',
      createGroup: '正在创建分组…',
      createFolderNamed: '正在创建文件夹「{name}」…',
      createFolder: '正在创建文件夹…',
      renameGroup: '正在重命名分组「{name}」…',
      renameFolder: '正在重命名文件夹「{name}」…',
      deleteNote: '正在删除「{title}」…',
      deleteSection: '正在删除「{title}」的分区…',
      deleteGroup: '正在删除分组「{name}」…',
      deleteFolder: '正在删除文件夹「{name}」…',
    },
    done: {
      listedNotes: { one: '已列出 1 篇笔记', other: '已列出 {count} 篇笔记' },
      listedGroups: { one: '已列出 1 个分组', other: '已列出 {count} 个分组' },
      readNote: '已读取「{title}」',
      searchUnavailable: '搜索不可用',
      noMatches: '无匹配项',
      foundMatches: { one: '找到 1 个匹配项', other: '找到 {count} 个匹配项' },
      createdNote: '已创建笔记「{title}」',
      updatedNote: '已更新「{title}」',
      addedSection: '已添加分区「{name}」',
      updatedSection: '已更新分区',
      renamedSection: '已重命名分区',
      createdGroup: '已创建分组「{name}」',
      createdFolder: '已创建文件夹「{name}」',
      renamedGroup: '已重命名分组',
      renamedFolder: '已重命名文件夹',
      unlinkedNote: '已解除「{title}」的链接',
      deletedNote: '已删除笔记「{title}」',
      deletedSection: '已删除分区',
      deletedGroup: '已删除分组',
      deletedFolder: '已删除文件夹',
      cancelled: '已取消',
    },
    failed: {
      noteNotFound: '找不到笔记',
      sectionNotFound: '在「{title}」中找不到分区',
      groupNotFound: '找不到分组',
      folderNotFound: '找不到文件夹',
      encrypted: '无法编辑加密笔记',
      linkedStructure: '链接笔记仅允许编辑正文',
      hiddenFromAi: '此笔记对 AI 隐藏',
      linkedWrite: '无法写入链接文件：{error}',
      unknownTool: '未知工具：{name}',
      toolFailed: '失败：{error}',
    },
    target: {
      linkedNote: '链接笔记「{title}」（仅从 NoteFlow 解除链接，不删除文件）',
      note: '笔记「{title}」',
      unknownNote: '未知笔记（未找到 ID {id}，可能已删除）',
      section: '笔记「{title}」中的分区「{name}」',
      sectionGone: '已不存在的分区',
      group: '分组「{name}」（保留其中的笔记并移至未分组）',
      groupGone: '已不存在的分组',
      folder: '文件夹「{name}」（其中的笔记仍属于原分组）',
      folderGone: '已不存在的文件夹',
    },
  },
  sync: {
    conflictCopy: '冲突副本',
    unencryptedCopy: '未加密副本',
    conflictMarkers: {
      local: '⚠️ 同步冲突（{time}），来自 {device} 的版本：',
      remote: '⚠️ 同步冲突，已同步的版本：',
      end: '⚠️ 同步冲突结束',
    },
  },
}

/**
 * Resolves a persisted setting to a concrete language. For 'system' we read the
 * OS locale lazily via `getLocale` (Electron's `app.getLocale()` is only
 * reliable after `whenReady`, so the caller passes it as a thunk).
 */
export function resolveLang(setting: LanguageSetting | undefined, getLocale: () => string): Lang {
  if (setting === 'en' || setting === 'es' || setting === 'zh-CN') return setting
  const locale = getLocale()
  // An explicit script takes precedence over the region (e.g. zh-Hant-CN).
  const [language, variant] = (locale || '').toLowerCase().split(/[-_]/)
  if (language === 'zh' && ['cn', 'sg', 'hans'].includes(variant)) return 'zh-CN'
  return language === 'es' ? 'es' : 'en'
}

export function getMessages(lang: Lang): Messages {
  return lang === 'zh-CN' ? zhCN : lang === 'es' ? es : en
}

/** Fills `{key}` placeholders (same contract as the renderer's `tf` in src/i18n/format.ts). */
export function tf(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match,
  )
}

/** Picks the singular/plural form by `count` (English and Spanish share the 1/other rule). */
export function plural(p: { one: string; other: string }, count: number): string {
  return tf(count === 1 ? p.one : p.other, { count })
}

export function getTrayMessages(lang: Lang): TrayMessages {
  return getMessages(lang).tray
}
