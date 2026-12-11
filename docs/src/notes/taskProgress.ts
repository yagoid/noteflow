// The checklist progress rail of the app (src/lib/taskProgress.ts), the numbers and labels only:
// what a published note's checklists show in their left margin (./checklists.ts paints it,
// styles/notes-editor.css § Checklist progress rail styles it). Not a generated copy like ./lib/:
// the app's module takes a ProseMirror document, which the web doesn't have, so the counting lives
// in ./checklists.ts over the DOM. The app's test tests/components/notesWebSync.test.ts checks these
// against the app's module; change both together.

/** A rail only makes sense from this many tasks on. */
export const TASK_PROGRESS_MIN_TASKS = 2

/** Gap (px) between the rail block and the list's left edge (the app's room for the ⋮⋮ handle). */
export const TASK_PROGRESS_OFFSET = 24
/** Width (px) reserved for the rail block (rail + its label to the left). */
export const TASK_PROGRESS_WIDTH = 44
/** Breathing room (px) kept between the rail block and the content's edge. */
export const TASK_PROGRESS_MARGIN = 10
/** Smallest left gutter (px) that holds the rail: 24 + 44 + 10 = 78. */
export const TASK_PROGRESS_MIN_GUTTER = TASK_PROGRESS_OFFSET + TASK_PROGRESS_WIDTH + TASK_PROGRESS_MARGIN

/** Whether a left gutter of `gutterPx` (list edge → content edge) holds the rail. */
export function fitsTaskProgressRail(gutterPx: number): boolean {
  return gutterPx >= TASK_PROGRESS_MIN_GUTTER
}

/** Width (px) the rail's tooltip may take: it grows leftwards, in the margin, never over the text. */
export function taskProgressTipRoom(fromEditorEdgePx: number): number {
  return Math.max(0, Math.floor(fromEditorEdgePx - TASK_PROGRESS_OFFSET - TASK_PROGRESS_MARGIN))
}

/** Share of done tasks, 0–1. */
export function taskProgressFraction(done: number, total: number): number {
  return total > 0 ? Math.min(1, Math.max(0, done / total)) : 0
}

/** The rail's small label: "3/8", or "✓" once every task is done. */
export function taskProgressLabel(done: number, total: number): string {
  return total > 0 && done >= total ? '✓' : `${done}/${total}`
}

/** Rounded percentage shown in the tooltip. */
export function taskProgressPercent(done: number, total: number): number {
  return Math.round(taskProgressFraction(done, total) * 100)
}

/** The rail bounces when a list goes to 100 % — not when it's mounted already complete. */
export function taskProgressShouldPop(previous: number | undefined, next: number): boolean {
  return previous !== undefined && previous < 1 && next >= 1
}

/** Splits a tooltip template around its `{progress}` placeholder (the part shown in bold). */
export function splitProgressTemplate(template: string): [string, string] {
  const at = template.indexOf('{progress}')
  if (at < 0) return [template, '']
  return [template.slice(0, at), template.slice(at + '{progress}'.length)]
}
