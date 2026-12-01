// Mutants of the CLI: one mechanism taken out each, written next to the harness's
// temp files. mechanismMutants.test.ts runs a scenario of each against its mutant:
// the scenario must catch it (a mechanism no test notices can go without anybody
// seeing). Each mutant is an exact text of cli/noteflow.js: when that text changes,
// building the mutant throws — update the anchor together with the mechanism.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const NL = String.fromCharCode(10)

export const MUTANTS: Record<string, { what: string; from: string; to: string; also?: Array<{ from: string; to: string }> }> = {
  // A finish whose report is lost (the oracle must still look at it when another step overtook the finish).
  lostReport: {
    what: 'every finish loses its report',
    from: `  block.body = report${NL}  delete block.meta.run${NL}  return onFinish`,
    to: `  block.body = '(lost)'${NL}  delete block.meta.run${NL}  return onFinish`,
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
    from: '  return (block && agentClaimId(k => block.meta[k])) || undefined',
    to: '  return (block && block.meta.startedAt) || undefined',
  },
  // A start that claims the task (its line running) with no block of its own and ends with an error after its upload: a
  // task left running with no agent (oracleFixes: R1 must not take it for a start refused on a task already running).
  claimWithoutStampThenFail: {
    what: 'a start claims the task with no machine nor startedAt in its block, then exits 1',
    from: 'Object.assign(block.meta, { startedAt: nowIso, lastSignal: nowIso, machine, cwd, claim: agentClaimToken(stamp.claim, nowIso, machine) }, opts.gitStart || agentGitStart(cwd))',
    to: 'Object.assign(block.meta, { lastSignal: nowIso, cwd, claim: agentClaimToken(stamp.claim, nowIso, machine) }, opts.gitStart || agentGitStart(cwd))',
    also: [{
      from: '  try { await syncAgentClaim(pushes, claim, taken) } catch (e) { failure = e } finally {',
      to: "  try { await syncAgentClaim(pushes, claim, taken); failure = new Error('mutant: start fails after its upload') } catch (e) { failure = e } finally {",
    }],
  },
  // The CLI's merge of a section unticks item k11 (loses a box another device ticked): oracleFixes, an O2 command that failed.
  untickK11: {
    what: 'the merge of a section unticks item k11',
    from: 'function mergeSectionText(base, local, remote, labels = DEFAULT_SECTION_CONFLICT_LABELS) {',
    to: "function mergeSectionText(base, local, remote, labels = DEFAULT_SECTION_CONFLICT_LABELS) { const __r = __realMerge(base, local, remote, labels); __r.content = __r.content.split('- [x] item k11').join('- [ ] item k11'); return __r }" + NL + 'function __realMerge(base, local, remote, labels = DEFAULT_SECTION_CONFLICT_LABELS) {',
  },
  // The CLI's merge of a section takes the «queued» marker off item k12 (loses a task another device handed to an
  // agent): oracleFixes, a line left unsure by a failed held command and written again afterwards.
  unqueueK12: {
    what: 'the merge of a section takes the queued marker off item k12',
    from: 'function mergeSectionText(base, local, remote, labels = DEFAULT_SECTION_CONFLICT_LABELS) {',
    to: "function mergeSectionText(base, local, remote, labels = DEFAULT_SECTION_CONFLICT_LABELS) { const __r = __realMerge(base, local, remote, labels); __r.content = __r.content.split(String.fromCharCode(10)).map((l) => l.includes('item k12') ? l.replace(/ \u{1F916}[a-z0-9]{5}:queued/u, '') : l).join(String.fromCharCode(10)); return __r }" + NL + 'function __realMerge(base, local, remote, labels = DEFAULT_SECTION_CONFLICT_LABELS) {',
  },
}

/** Writes the mutant `name` of the CLI and returns its path. */
export function writeMutant(name: string): string {
  const m = MUTANTS[name]
  const src = fs.readFileSync(path.join(__dirname, '../../../cli/noteflow.js'), 'utf-8').replace(/\r\n/g, NL)
  let out = src
  for (const r of [{ from: m.from, to: m.to }, ...(m.also ?? [])]) {
    const at = out.split(r.from).length - 1
    if (at !== 1) throw new Error(`mutant ${name}: its anchor is in cli/noteflow.js ${at} times (update it with the mechanism)`)
    out = out.replace(r.from, () => r.to)
  }
  const dir = path.join(os.tmpdir(), 'noteflow-sync-harness', 'mutants')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${name}.js`)
  fs.writeFileSync(file, out)
  return file
}
