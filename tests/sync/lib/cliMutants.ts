// Mutants of the CLI: one mechanism taken out each, written next to the harness's
// temp files. mechanismMutants.test.ts runs a scenario of each against its mutant:
// the scenario must catch it (a mechanism no test notices can go without anybody
// seeing). Each mutant is an exact text of cli/noteflow.js: when that text changes,
// building the mutant throws — update the anchor together with the mechanism.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const NL = String.fromCharCode(10)

export const MUTANTS: Record<string, { what: string; from: string; to: string }> = {
  // A finish whose report is lost (the oracle must still look at it when another step overtook the finish).
  lostReport: {
    what: 'every finish loses its report',
    from: `  block.body = report${NL}  delete block.meta.run${NL}  return onFinish`,
    to: `  block.body = '(lost)'${NL}  delete block.meta.run${NL}  return onFinish`,
  },
  // A claim whose redo is refused counts as done once it was up (a user put the task back, another machine took it).
  claimDoneWhole: {
    what: 'a claim refused there counts as done once it was up',
    from: "if (plan.rejected && !claimFirst && again.size > 0 && Object.keys(w.files).every(",
    to: "if (plan.rejected && again.size > 0 && Object.keys(w.files).every(",
  },
  // A claim's line goes up before its block (no identity there while its block is on its way).
  lineBeforeBlock: {
    what: "a claim's line goes up before its block",
    from: '  const stateFirst = claimFirst',
    to: '  const stateFirst = false',
  },
  // A claim whose state on the remote is not read (claimStateThere) sets its agent to work all the same.
  unconfirmedClaim: {
    what: 'a claim the remote did not get sets its agent to work',
    from: "const state = rejected ? 'rejected' : w.claim ? w.claim.state : 'confirmed'",
    to: "const state = rejected ? 'rejected' : 'confirmed'",
  },
  // A command whose redo is refused counts as done once some of it is up, not only when all of it is (M8).
  doneWholeWithoutAllUp: {
    what: 'a command refused there counts as done with only some of it up',
    from: 'if (plan.rejected && !claimFirst && again.size > 0 && Object.keys(w.files).every(f => f === NOTE_MD || landed.has(f) || again.has(f) || upHere.has(f))) {',
    to: 'if (plan.rejected && !claimFirst && again.size > 0) {',
  },
  // A claim told by its startedAt alone (no token, no machine): two claims at the same time are one.
  claimByStartedAt: {
    what: 'a claim is told by its startedAt alone',
    from: "  return `${block.meta.claim || block.meta.startedAt}@${block.meta.machine || ''}`",
    to: '  return `${block.meta.startedAt}`',
  },
}

/** Writes the mutant `name` of the CLI and returns its path. */
export function writeMutant(name: string): string {
  const m = MUTANTS[name]
  const src = fs.readFileSync(path.join(__dirname, '../../../cli/noteflow.js'), 'utf-8').replace(/\r\n/g, NL)
  const at = src.split(m.from).length - 1
  if (at !== 1) throw new Error(`mutant ${name}: its anchor is in cli/noteflow.js ${at} times (update it with the mechanism)`)
  const dir = path.join(os.tmpdir(), 'noteflow-sync-harness', 'mutants')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${name}.js`)
  fs.writeFileSync(file, src.replace(m.from, m.to))
  return file
}
