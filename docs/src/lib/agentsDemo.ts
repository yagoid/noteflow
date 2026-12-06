// Landing "#agents" section (AgentsSection.astro): the looping demo of six fictional agent tasks
// of a note, shown as its Markdown files on disk and as the cards NoteFlow draws from them.
// Shared by the server render (initial state, in the HTML) and the client script (the loop), so
// both produce the same markup. The format it imitates is the real one (.agents/context/
// note-format.md § "Tareas para agentes"): a ` 🤖<id>:<state>` marker at the end of the task line
// and one `<!-- task:<id> -->` block per task in the note's `agent.md`. The data is fictional.
import type { Content } from '../i18n/en';

export type AgentState = 'open' | 'queued' | 'running' | 'waiting' | 'review' | 'done';
export type AgentsCopy = Content['agents'];

export interface DemoTask {
  /** Marker id (5 chars, as the format's); null = a task not handed to an agent yet. */
  id: string | null;
  /** Section (= file of the note) the task line lives in. */
  sec: 'Web' | 'Docs';
  title: string;
  state: AgentState;
  /** Progress while running (0-100), null otherwise. */
  pct: number | null;
  /** What the agent is doing / its question / its outcome (card subtitle). */
  sub: string;
  /** The report, once there is one (body of its agent.md block). */
  say: string;
}
export type DemoPatch = Partial<Pick<DemoTask, 'state' | 'pct' | 'sub' | 'say'>>;
/** One beat of the loop: [task index, change], in ascending index order. */
export type DemoStep = [number, DemoPatch][];

export interface DemoData {
  tasks: DemoTask[];
  steps: DemoStep[];
  words: Record<AgentState, string>;
  reportHeading: string;
}

/** Clock of the first beat (10:31) and minutes per beat: they feed `lastSignal`. */
export const DEMO_CLOCK0 = 31;
export const DEMO_CLOCK_STEP = 3;
/** Task whose agent.md block shows before anything changes (the running one). */
export const DEMO_FIRST = 1;

/** Structure of the demo (states, progress) + the copy of the page's language. */
export function buildDemo(c: AgentsCopy): DemoData {
  const p = c.progress;
  const tasks: DemoTask[] = [
    { id: 'h1r4c', sec: 'Web', title: c.tasks.links.title, state: 'done', pct: null, sub: '', say: '' },
    { id: 'k2f8a', sec: 'Web', title: c.tasks.notes.title, state: 'running', pct: 35, sub: c.tasks.notes.sub, say: '' },
    { id: 'p7d2m', sec: 'Web', title: c.tasks.dark.title, state: 'waiting', pct: null, sub: c.tasks.dark.sub, say: '' },
    { id: 'v9c3e', sec: 'Web', title: c.tasks.videos.title, state: 'review', pct: null, sub: c.tasks.videos.sub, say: '' },
    { id: 'w5n0q', sec: 'Docs', title: c.tasks.translate.title, state: 'queued', pct: null, sub: '', say: '' },
    { id: null, sec: 'Docs', title: c.tasks.review.title, state: 'open', pct: null, sub: '', say: '' },
  ];
  const steps: DemoStep[] = [
    [[1, { pct: 60, sub: p.notesDrafting }]],
    [[1, { pct: 85, sub: p.notesLinks }], [2, { state: 'running', pct: 15, sub: p.darkSystem }]],
    [[1, { state: 'review', pct: null, sub: p.notesReady, say: c.reports.notes }], [4, { state: 'running', pct: 10, sub: p.translateExtract }]],
    [[2, { pct: 55, sub: p.darkVars }], [3, { state: 'done', sub: p.videosDone, say: c.reports.videos }]],
    [[2, { pct: 80, sub: p.darkContrast }], [4, { pct: 45, sub: p.translateInstall }]],
    [], // a beat of rest before the loop starts over
  ];
  return { tasks, steps, words: c.states, reportHeading: c.reportHeading };
}

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

const hhmm = (m: number) => `10:${String(m).padStart(2, '0')}`;

// ── state glyphs: the checkbox of the app's agent view (AgentGlyphs.tsx) ──
const spark = (x: number, y: number, r: number) => {
  const a = +(r * 0.3).toFixed(2), b = +(r * 0.7).toFixed(2);
  return `M${x} ${y - r}l${a} ${b} ${b} ${a} -${b} ${a} -${a} ${b} -${a} -${b} -${b} -${a} ${b} -${a}z`;
};
const RECT = 'x=".75" y=".75" width="12.5" height="12.5" rx="2.25"';
export function box(s: AgentState, size = 14): string {
  const dot = (pulse: boolean) =>
    `<circle cx="12.95" cy="1.05" r="2.6" fill="currentColor" style="stroke:var(--bg)" stroke-width="1.4"${pulse ? ' class="nf-ag-pulse"' : ''}/>`;
  const body = {
    open: `<rect ${RECT} opacity=".7"/>`,
    queued: `<rect ${RECT} stroke-dasharray="2.2 2.2"/><path d="${spark(12.8, 1.2, 4)}" fill="currentColor" stroke="none"/>`,
    running: `<rect ${RECT} opacity=".35"/><rect ${RECT} pathLength="40" stroke-dasharray="9 31" stroke-width="1.5" class="nf-ag-march"/>`,
    waiting: `<rect ${RECT}/>${dot(true)}`,
    review: `<rect ${RECT}/>${dot(false)}`,
    done: `<rect ${RECT} fill="currentColor" opacity=".55"/><path d="M3.8 7.2l2.2 2.2 4.3-4.7" style="stroke:var(--bg)" stroke-width="1.6"/>`,
  }[s];
  return `<svg class="nf-ag-g" width="${size}" height="${size}" viewBox="0 0 14 14" aria-hidden="true">${body}</svg>`;
}

/** ` 🤖<id>:<state>` at the end of the task line (none while not handed over). */
export const markerHtml = (t: DemoTask) =>
  t.id && t.state !== 'open' ? ` <span class="nf-ag-mk">🤖${t.id}:${t.state}</span>` : '';
export const checkChar = (t: DemoTask) => (t.state === 'done' ? 'x' : ' ');

/** A task line of a section file. `n` = line number in that file. */
export const fileLineHtml = (t: DemoTask, i: number, n: number) =>
  `<span class="nf-ag-ln s-${t.state}" data-i="${i}" data-n="${n}">- [<span data-f="x">${checkChar(t)}</span>] ` +
  `<span class="nf-ag-tx">${esc(t.title)}</span><span data-f="mk">${markerHtml(t)}</span></span>`;

/** Plain (non-task) line of a file. */
export const textLineHtml = (text: string, n: number) => `<span class="nf-ag-ln is-dim" data-n="${n}">${esc(text)}</span>`;

/** The task's block in agent.md (header keys in the format's order, then its report). */
export function agentMdHtml(t: DemoTask, clock: number, reportHeading: string): string {
  const id = t.id ?? '';
  const lines = [
    `&lt;!-- task:${id} --&gt;`,
    `title: ${esc(t.title)}`,
    `section: ${t.sec}`,
    `state: <span class="s-${t.state} nf-ag-tone">${t.state}</span>`,
    `lastSignal: 2026-12-05T${hhmm(clock)}:00.000Z`,
    'agent: claude',
    '---',
    esc(reportHeading),
    esc(t.say || t.sub || '…'),
    `&lt;!-- /task:${id} --&gt;`,
  ];
  return lines
    .map((l, k) => `<span class="nf-ag-ln${k === 0 || k === lines.length - 1 ? ' is-dim' : ''}" data-n="${k + 1}">${l}</span>`)
    .join('');
}
