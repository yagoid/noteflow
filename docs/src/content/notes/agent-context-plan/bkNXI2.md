# How to use this note

**Latest research incorporated: 2026-12-10** (details and log in the Research section).

## What it is

A reusable plan for setting up or improving, in any software project, the system of files that gives AI agents their instructions and context: the root file (AGENTS.md, CLAUDE.md), on-demand documents, skills, subagent roles, memory, and the automated checks that hold it up.

It works for projects with one agent or with several. The core is neutral; whatever is specific to Claude Code and Codex is marked as such, because that is what goes out of date first.

## Map of the note

| Section | What it is for | When to read it |
|---|---|---|
| How to use | Choosing a route, reading the plan, working rules | Always, first |
| Principles | What works and why, each tool's limits, budgets | Always, before running a plan |
| From scratch | Phased plan for a project with no agent context | If you choose that route |
| Improving what exists | Audit and block-by-block plan for a project that already has files | If you choose that route |
| Tests | Validator, simulated scenarios and measurements | When you finish either plan |
| Research | Protocol for finding what is new, sources and log | If the date above is old, or when updating the note |

## If you are an agent and you are asked to apply this note

1. Read this section and Principles in full.
2. Check the date of the latest research. If more than 60 days have passed, or a new version of the model or tool you are working with has come out since then, follow the protocol in the Research section first. Providers' limits and recommendations change with every version, and a stale instruction is obeyed just like a correct one.
3. Choose the route:
   - The project has no root file or agent documentation, or only an automatically generated one that nobody has reviewed: From scratch.
   - It already has instruction files in use: Improving what exists.
   - If in doubt: Improving what exists, which starts by measuring.
4. Open the chosen section and look at the "Current project" line. If it names another project, or there are ticked checkboxes that are not yours, ask the user before touching anything: the note holds the state of only one project at a time.
5. Write the project's name in "Current project".
6. Run the steps in order. Tick each checkbox only when its "Done when" is met. If a step does not apply to the project, tick it and add a line "Not applicable: reason" underneath.
7. Finish with the Tests section. A plan without tests is not finished.
8. Deliver the final report (below).
9. When the user declares the plan completely finished, untick every checkbox in the route you used and in Tests, delete the "Not applicable" lines and leave "Current project" empty. That leaves the note ready for the next project.

## How to read the plan

**Backing labels.** Each principle carries one:
- **[M]** measured: a study or evaluation with figures. Almost all are preprints or a provider's own evaluations.
- **[P]** provider documentation: what the tool says about itself.
- **[O]** practitioners' opinion.
- **[I]** inference by whoever wrote the note.

If two pieces of guidance conflict, the better-backed one carries more weight. And whatever you check today in the tool's documentation beats what this note says about that tool.

**Limits and budgets are not the same thing.** A hard limit is imposed by the tool (it cuts off, truncates or refuses). A budget is a recommended target that leaves headroom. Both are in Principles.

**Adapt to the size of the project.** A small project may need only a 40-line root file and a verification command. Do not create empty documents, skills or roles to complete the structure: every file costs context and maintenance.

**The plan says what to achieve, not what to call it.** The folder and script names are only a guide. Respect the conventions the project already has.

**The checkboxes are NoteFlow tasks.** The user can hand you a specific one from the app. If a line carries an agent task marker, its state is changed only with the CLI's task commands, not by hand.

## Working rules

- Work on a branch of your own (and in a worktree of your own if other agents are active). Do not push or merge unless the user asks.
- Before relying on a tool's mechanism (path-scoped rules, hooks, limits), check it in its current documentation.
- Pruning is not blind deletion: what can be deduced from the code is trimmed; invariants, gotchas and decisions whose reason is not in the code are kept. When in doubt, keep.
- Do not delete anything that is not in git (memory entries, for example) without first copying it somewhere safe.
- Do not change permissions, deny rules or security configuration on your own: leave them as proposals in the report.
- The owner's decisions (language, commit policy, what gets versioned) are asked at the start. Minor doubts are decided, noted down, and the work goes on.

## Final report

In your reply to the user, without creating extra files:

1. What was done, what was not and why, step by step or block by block.
2. Measurements before and after.
3. Test results, including the ones that failed or had to be repeated.
4. Decisions you made on your own.
5. What is left for the owner.

## Maintaining this note

- New research is logged in the Research section and updates the date above. A wording change without research does not touch it.
- Each section must fit in one read: if one goes past about 200 lines, split it or prune it.
- If experience on a project contradicts a step, fix the step and note the reason in the Research log.