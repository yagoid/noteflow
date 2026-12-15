// The Brain view chrome (header, indexing pills, the enable/disable and low-power
// dialogs). Dialog bodies are full sentences; the words to emphasize are separate
// keys that appear verbatim inside the body and get wrapped at render time (see
// `highlightTerms` in BrainView), so translations stay whole and grammatical.
export const brain = {
  title: 'Brain',
  nodesCount: { one: '{count} node', other: '{count} nodes' },
  dragResize: 'Drag to resize',
  showAiPanel: 'Show AI panel',

  localAi: 'Relate notes',
  localAiEnabled: 'Local AI on: relating your notes by content',
  localAiDisabled: 'Local AI off: turn it on to relate your notes by content',
  indexingInProgress: 'Indexing in progress…',
  reindexStale: 'Notes changed — reindex to update results',
  reindexAll: 'Reindex all notes',
  close: 'Close brain view',
  emptyNotes: 'No notes to display yet.',

  // Progress pill.
  downloadingModelPct: 'Downloading model {pct}%',
  downloadingModel: 'Downloading model…',
  indexingPct: 'Indexing {pct}%',
  indexing: 'Indexing…',
  starting: 'Starting…',

  // Enable / disable dialog.
  disableTitle: 'Disable local AI',
  enableTitle: 'Enable local AI',
  enabling: 'Enabling…',
  contentConnections: 'content connections',
  disableBody: 'Local AI is on. Disabling hides content connections in Brain and stops giving the chat context from your notes. Your existing index is kept, so you can re-enable it later without re-downloading or re-indexing.',
  enableBody: 'Brain already shows your notes and groups structure. Enable local AI (100% offline) to also reveal content connections and give the chat context from your notes. On first use, a small model is downloaded and your notes are indexed — the app may use more CPU for a while.',
  activationFailed: 'Activation failed',

  // Low-powered device dialog.
  lowEndTitle: 'Low-powered device detected',
  view2d: '2D view',
  view3d: '3D view',
  lowEndBody: 'This machine looks low on resources, so Brain is showing the lighter 2D view, which uses less CPU and GPU. You can switch to the 3D view for a more immersive brain — it looks nicer but is heavier on your hardware.',
  keep2d: 'Keep 2D',
  use3d: 'Use 3D',

  // Notice while the brain shows 2D because graphics acceleration is gone (the 3D setting is kept):
  // "lost" when it worked earlier this session (a restart usually brings it back), "unavailable"
  // otherwise (no promise that a restart helps).
  gpu: {
    title: 'Brain shown in 2D',
    lost: 'Graphics acceleration stopped working, and 3D would be too slow without it. Restarting NoteFlow usually brings it back.',
    unavailable: "Graphics acceleration isn't available, and 3D would be too slow without it. The brain returns to 3D once it is.",
    restart: 'Restart NoteFlow',
    restarting: 'Restarting…',
    dismiss: 'Dismiss',
  },

  // The 2D brain (BrainCanvas): its tools (legend, search, zoom), the key under them, the readout
  // top right, the tooltip and the age before each note's name (now / 3h / 2d / 3 mo).
  canvas: {
    label: 'Graph of your notes',
    search: 'Search the brain',
    searchHint: 'Search the brain (/)',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    fit: 'Fit it all (0)',
    fitBrain: 'Fit the brain back (0)',
    ungrouped: 'Ungrouped',
    legendHint: 'Point to light the group up; click to bring it into view',
    keyToday: '= edited today',
    keyFavorite: 'favorite',
    keyDust: 'dust = how much is written',
    hudZoom: 'zoom {k}×',
    hudNotes: { one: '{count} note', other: '{count} notes' },
    hudRelations: { one: '{count} relation', other: '{count} relations' },
    hudLastEdit: 'last edit {when}',
    groupNotes: { one: '{count} note', other: '{count} notes' },
    age: { now: 'now', hours: '{n}h', days: '{n}d', months: '{n} mo' },
    ago: {
      minutes: 'a few minutes ago',
      hours: '{n} h ago',
      yesterday: 'yesterday',
      days: '{n} days ago',
      months: '{n} months ago',
    },
  },

  // The agents view over the brain (components/Brain/agents/), only with agent tasks on
  // (Settings → Agent tasks): the projects (notes with agent tasks or a project folder), their
  // sections and tasks, and Run. The brain view has two modes: Agents and Brain.
  agents: {
    title: 'Agents',
    // The brain mode's button that brings the view back, and the view's own way out.
    open: 'Agents',
    openHint: 'Show the agent tasks over the brain',
    brainOnly: 'View only the brain',
    brainOnlyHint: 'Back to the brain as always: centred, without the tasks',
    // The pill of counts in the header and the list it opens (every handed-over task, by state).
    pillHint: 'See every handed-over task, of every project',
    noTasks: 'No tasks',
    listLabel: 'Handed-over tasks',
    listEmpty: 'No tasks handed over.',
    // The header's toggle of the done tasks ({count} = how many).
    done: { one: '{count} done', other: '{count} done' },
    showDone: 'Show the done tasks',
    hideDone: 'Hide the done tasks',
    // The column of projects (ganglia).
    projects: 'Projects',
    // A section of the focused project: its number of tasks not done, said whole.
    sectionOpen: { one: '{count} task not done', other: '{count} tasks not done' },
    // The view without any project: what a project is, and "+ Project" under it.
    emptyTitle: 'No projects yet',
    empty: 'A project is a note whose tasks you hand to agents. A note becomes one as soon as one of its tasks goes to an agent, or once you choose a project folder for Run on it. Start one here, with a new note or one you already have:',
    // The task column of a project without tasks for agents yet (only a folder, or just made).
    noSections: 'No tasks for agents here yet. Choose the section of the first one:',
    // …and one whose tasks are all done, while the done ones are hidden.
    onlyDone: 'Every task of this project is done.',
    // The header of the task column: the project's folder (where Run works) and Run.
    chooseFolder: 'Choose a project folder…',
    folderHint: 'Where the agent works. Only on this computer. Click to change it',
    folderMissing: 'Run needs a project folder',
    folderGone: 'This folder no longer exists. Click to choose another one',
    runProjectHint: { one: 'Runs the queued task of {project}', other: 'Runs the {count} queued tasks of {project}' },
    runNothing: 'Nothing queued in this project',
    // The ▾ of Run: what it runs, then the settings.
    runOnly: 'Only {project}',
    runAll: 'All projects',
    // The copy icon at the end of the "Only {project}" row: the same tasks, as a prompt to paste in an agent.
    copyOnly: { one: 'Copy the prompt of the queued task of {project}, to paste it in your agent', other: 'Copy the prompt of the {count} queued tasks of {project}, to paste it in your agent' },
    // "Run on {host}" rows of the ▾ (editor.agentTask.remote.runOn), one per paired computer: their tooltip.
    runOnHint: { one: 'Asks {host} to run the queued task of {project}, in a terminal there. It starts when {host} syncs', other: 'Asks {host} to run the {count} queued tasks of {project}, in a terminal there. It starts when {host} syncs' },
    // Under the project's name, instead of its folder, while it was last run on a paired computer: Run asks it again.
    runsOn: 'Runs on {host}',
    runsOnHint: 'Run asks {host} again, as last time. Click to run this project on this computer',
    // The state of a task in words, right of its card.
    states: {
      open: 'Not handed over',
      queued: 'Queued',
      accepted: 'Accepted',
      running: 'Running',
      waiting: 'Needs you',
      review: 'To review',
      failed: 'Failed',
      interrupted: 'Interrupted',
      noSignal: 'No signal',
      done: 'Done',
      unknown: 'Agent',
    },
    // The actions of a card (icons: these are their tooltips).
    queue: 'Put it in the queue',
    unqueue: 'Take it out of the queue',
    runThis: 'Run only this one',
    reply: 'Reply in its terminal',
    retry: 'Back to the queue',
    markDone: 'Mark as done',
    select: 'Open the task',
    // Right of a card's title: its deadline, only when it asks for something.
    today: 'Today',
    overdue: 'Overdue',
    importanceHigh: 'High importance',
    // The handle left of a card: drag it to reorder; Alt+↑/↓ on a card does the same.
    grip: 'Drag to reorder (or Alt+↑/↓)',

    // Column 3: the detail of the chosen task. Only its ✕ (or a press on its card) closes it.
    detail: {
      label: 'Task detail',
      close: 'Close the detail',
      titleLabel: 'Task title',
      // "· 12m so far" while an agent works uses editor.agentTask.elapsed; once it is over:
      ago: '{time} ago',
      // The project and the section, as two quiet menus: choosing another one MOVES the task.
      project: 'Project',
      section: 'Section',
      moveHint: 'Moves the task, with its subtasks and its brief',
      // A task an agent has worked on (or one of its subtasks) keeps its report with its note: it moves inside it only.
      stays: 'An agent has worked on this task or one of its subtasks: its report stays with this note, so it can only change section',
      // The same menu for a task (or one of its subtasks) an agent has taken and not started.
      staysAccepted: 'An agent has this task or one of its subtasks, so it can only change section',
      // A kanban card is not moved from here (neither menu): it moves in its board, in the note.
      kanbanStays: 'A kanban card moves in its board: open the note to move it',
      // An action of the detail on a task without a marker whose line changed under it (another window, the CLI).
      changed: 'This task changed in the note (another one with the same title?). Check it is the one you want and try again.',
      subtasks: { one: '{count} subtask', other: '{count} subtasks' },
      // By state, under the line of facts.
      question: 'Its question',
      failed: 'Why it failed',
      noReason: 'It did not say why.',
      queuedRun: 'In the queue. {agent} does it when you press Run.',
      queuedCopy: 'In the queue. Copy its prompt to hand it to an agent.',
      open: 'Not handed over. Put it in the queue for an agent to take it.',
      // The brief: the lines under the task's first one, what the agent reads with it.
      brief: 'Brief',
      editBrief: 'Edit the brief',
      briefEmpty: 'Add the context the agent needs…',
      briefKanban: 'A kanban card is one line: it has no brief.',
      timeline: 'Timeline',
      report: 'Report',
      // The foot: three icons and the action the state waits for.
      viewInNote: 'View it in the note',
      runNow: 'Run now',
      working: 'Working · {agent}',
      workingAnyone: 'An agent is working on it',
      // The foot's "Run on another computer" icon with two or more paired computers (one: editor.agentTask.remote.runOn)…
      runElsewhere: 'Run on another computer',
      // …the foot then asks which one…
      runOnPick: 'Run it on another computer:',
      // …and, for a task that is not queued, its tooltip adds:
      requeueFirst: 'Puts it back in the queue first',
    },

    // Adding a task: "+ task in <section>" under each section, the + of a section of the ganglion,
    // and the prompt. Enter queues it; Ctrl/⌘+Enter queues and runs it; Shift+Enter adds a line —
    // the first line is the title, the rest the brief.
    add: {
      button: '+ task in {section}',
      sectionHint: 'New task in {section}',
      placeholder: 'New task in {section}',
      keysHint: 'Enter: to the queue · {mod}+Enter: to the queue and run · Shift+Enter: another line. The first line is the title; the rest, the brief',
      keyQueue: 'queue',
      keyRun: 'run',
      keyLine: 'line',
      failed: 'The task could not be written. Is the note locked?',
      // Last in the focused ganglion: the sections of the note not shown (no task for agents in them).
      other: '+ task in another section',
      first: '+ task in a section',
      otherHint: 'Sections of this note without tasks for agents',
    },
    // "+ Project" under the ganglia: a new note, or one you already have, a project from now on.
    newProject: {
      button: 'Project',
      hint: 'Make a new note a project, or one you already have',
      // The two ways, once "+ Project" is pressed.
      newNote: 'New note',
      newNoteHint: 'With the sections Tasks and Notes',
      existing: 'Existing note…',
      existingHint: 'Then choose its project folder',
      placeholder: 'Project name',
      // Under the name of the new note: where its folder is chosen.
      folderLater: 'Choose its project folder afterwards, at the top of its tasks.',
      search: 'Search notes',
      noMatches: 'No note to add',
      // While the system's folder dialog is open, and when it was closed without a folder.
      picking: 'Choose the project folder of {note}…',
      noFolder: 'No folder chosen: {note} was not added.',
      tasks: 'Tasks',
      notes: 'Notes',
      failed: 'The note could not be created',
    },
    // Bottom left: who is working now, then the prompt.
    console: {
      label: 'Who is working',
      idle: 'No agent working',
      agentWorks: { one: '{agent} works on {count} task', other: '{agent} works on {count} tasks' },
      working: { one: '{count} task running', other: '{count} tasks running' },
      open: 'Open this task',
    },
    prompt: {
      placeholder: 'Hand a task to an agent',
      label: 'New task. The first line is the title; the rest, the brief',
      // "in [Project ▾] / [Section ▾]": where the task goes.
      in: 'in',
    },
  },
}
