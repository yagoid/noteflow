// English copy for the /agents docs page — "Notes app for AI agents" (source of truth for the
// shape: `AgentsContent = typeof agentsEn`, see agents.es.ts). A short page that answers one
// question; the full detail lives in /features#agent-tasks and /cli#agent-tasks.
// UI names come from the app: src/i18n/en/editor.ts (agentTask), settings.ts (agents) and
// brain.ts (agents.states). Agents of Run with = AGENT_RUN_TERMINAL_CHOICES / AGENT_RUN_APP_CHOICES
// (src/lib/agentRun.ts). The 🤖 markers and the agent.md keys are file-format literals: never
// translated. Strings with inline HTML are rendered with `set:html` in AgentsPage.astro;
// %FEATURES_URL% and %CLI_URL% are filled in there.

export const agentsEn = {
  meta: {
    title: 'Notes app for AI agents — NoteFlow',
    description:
      'NoteFlow is a notes app for AI agents: hand a checklist task to Claude Code or Codex, watch its progress live in your note and read its report. All Markdown.',
  },

  hero: {
    kicker: 'NoteFlow · AI agents',
    h1: 'A notes app<br />for your AI agents.',
    tagline: 'Hand a task from your checklist to Claude Code, Codex or another agent, and watch it get done in your own note.',
  },

  toc: [
    { id: 'what', label: 'What it is' },
    { id: 'send', label: 'Send a task' },
    { id: 'agents', label: 'Which agents' },
    { id: 'cli', label: 'The CLI' },
    { id: 'limits', label: 'What it doesn’t do' },
  ],

  what: {
    title: 'Your checklist, worked by an agent',
    intro: [
      'In NoteFlow, any task in a checklist of your note can be handed to an AI agent such as <strong>Claude Code</strong> or <strong>Codex</strong>. The agent starts it, reports how it is going and hands it in by writing into your own note — and NoteFlow shows every step live, on the task itself.',
      'There is no service in between: it is all <strong>Markdown files</strong>. The task stays a normal <code>- [ ]</code> line with a marker at the end that holds its state, and the agent’s progress and final report go to <code>agent.md</code>, a file in the note’s folder. Any editor can open them; NoteFlow turns them into something you read at a glance.',
    ],
    // The agent-tasks clip of the landing's mosaic (public/mosaic/agent-tasks.<lang>.webm).
    clip: {
      label: 'Handing two tasks of a checklist to an AI agent: it works in its terminal, the note shows its progress live, the finished task opens its report and the brain shows all your agents at a glance',
      caption: 'two tasks · one agent · live',
      play: 'Play clip',
      pause: 'Pause clip',
    },
    filesTitle: 'Tasks.md · agent.md',
    // Literal file content (the report heading is free text the agent writes).
    fileLines: [
      '- [x] Fix the login redirect 🤖k3f9a:done',
      '- [ ] Add tests for the importer 🤖m2p7x:running',
      '- [ ] Update the changelog 🤖q8d1w:queued',
      '',
      '<!-- task:k3f9a -->',
      'title: Fix the login redirect',
      'section: Tasks',
      'state: done',
      'agent: claude',
      '---',
      '## Report',
      'The redirect keeps the page you came from.',
      '<!-- /task:k3f9a -->',
    ],
    filesCaption: 'The section file, then its block in agent.md',
    more: 'Every option, in detail: <a href="%FEATURES_URL%">Features → Agent tasks</a>.',
  },

  send: {
    title: 'How to send a task from a list',
    steps: [
      {
        title: 'Turn it on',
        html: '<strong>Settings → Agent tasks → Enable agent tasks.</strong> It is off by default, and the switch syncs across your devices.',
      },
      {
        title: 'Queue the task',
        html: 'Hover a task and click the robot, <strong>Hand to an agent</strong>; another click takes it back. Or select some text and use <strong>Send to an agent</strong>: the tasks in the selection are queued and the rest travels as context.',
      },
      {
        title: 'Send it',
        html: 'A bar next to the title counts the agent tasks and offers <strong>Run</strong>. Run opens your agent in the note’s project folder (the first time, it asks for that folder and remembers it on this computer). <strong>Copy prompt</strong> (in a task’s report, on a selection or in the agents view) is the same hand-over as text, to paste into any agent. Several tasks go <strong>One after another</strong> or <strong>In parallel</strong>, one subagent each.',
      },
      {
        title: 'Follow it',
        html: 'The task shows its state as it changes. Click it for the report: a timeline of what the agent did, its question if it needs you, and what it wrote at the end.',
      },
      {
        title: 'When finished',
        html: 'In <strong>Settings → Agent tasks → When finished</strong>, choose <strong>Check it off</strong> or <strong>Leave for review</strong>.',
      },
    ],
    // The states, in the app's words (src/i18n/en/brain.ts → agents.states).
    statesAria: 'The states of an agent task, in order',
    states: [
      { state: 'queued', label: 'Queued' },
      { state: 'running', label: 'Running' },
      { state: 'waiting', label: 'Needs you' },
      { state: 'review', label: 'To review' },
      { state: 'done', label: 'Done' },
    ],
    statesNote: '<strong>Accepted</strong> is a queued task an agent has taken with others and not started yet: Run leaves it alone. <strong>Needs you</strong> means the agent asked you something. <strong>Failed</strong> and <strong>No signal</strong> (nothing heard from the agent for a while) say when it went wrong.',
  },

  agents: {
    title: 'Which agents work',
    intro: 'Run opens what you choose in <strong>Settings → Agent tasks → Run with</strong>:',
    colKind: 'Run with',
    colAgents: 'Agents',
    rows: [
      {
        kind: 'Terminal',
        sub: 'in the note’s project folder',
        agents: 'Claude Code · Codex CLI · Gemini CLI · OpenCode · a custom command',
      },
      {
        kind: 'Desktop app',
        sub: 'opens with the prompt written: press Enter there',
        agents: 'Claude Desktop · Codex app · OpenCode app · a custom link',
      },
    ],
    after: '<strong>Copy prompt</strong> works with any agent that can run the noteflow CLI, on this computer or another one. In a terminal, Claude Code, Codex and Gemini CLI can start with the model you choose, and Claude Code with the effort you choose.',
  },

  cli: {
    title: 'The agent reports through the CLI',
    intro: [
      'The agent needs no plugin. It uses the <code>noteflow</code> CLI, which reads and writes the same files as the app; the prompt tells it which task to start, and <code>task start</code> gives it the brief and the rules with the id filled in.',
    ],
    termTitle: 'what the agent runs',
    termLines: [
      '$ noteflow task start k3f9a',
      '$ noteflow task report k3f9a "reproducing the bug" --percent 20',
      '$ noteflow task ask k3f9a "Keep the old URL format?"',
      '$ noteflow task finish k3f9a --file report.md',
      '# or, if it cannot be done:',
      '$ noteflow task fail k3f9a "the staging server is down"',
    ],
    // One line per command: what the task shows afterwards.
    commands: [
      { cmd: 'task start', html: 'the task is <strong>Running</strong>' },
      { cmd: 'task report', html: 'a progress line, and a percentage if it gives one' },
      { cmd: 'task ask', html: '<strong>Needs you</strong>, with the question' },
      { cmd: 'task finish', html: '<strong>To review</strong> or <strong>Done</strong>, with its report' },
      { cmd: 'task fail', html: '<strong>Failed</strong>, with the reason' },
    ],
    req: 'It needs <strong>CLI 2.18 or later</strong> and <strong>Node.js 18 or later</strong>. The CLI comes with the Windows installer and the <code>.deb</code>. All the commands: <a href="%CLI_URL%">CLI → Agent tasks</a>.',
  },

  limits: {
    title: 'What it doesn’t do',
    items: [
      'It doesn’t work in <strong>encrypted notes</strong> (an agent couldn’t read them) or in <strong>linked files</strong>.',
      'It brings no agent of its own: Run launches the one you already use, with your account for it.',
      'The <strong>Microsoft Store</strong> version can’t open a terminal: there, Run only works with a desktop app, and Copy prompt always does. It doesn’t include the CLI either; to use it with agents, install NoteFlow from GitHub.',
      'On <strong>Windows</strong>, running an agent in a terminal needs Node.js 18 or later installed. A desktop app doesn’t.',
      'A <strong>custom command or link</strong> asks you to confirm it the first time, and again whenever it changes.',
      'An agent on <strong>another computer</strong> needs the CLI there, with sync on (GitHub or NoteFlow Cloud), so the task and its report travel between the two.',
    ],
  },
};

export type AgentsContent = typeof agentsEn;
