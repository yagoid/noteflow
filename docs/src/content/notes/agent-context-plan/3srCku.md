# Principles

What works best, with its reason and its backing. The labels [M], [P], [O] and [I] are explained in How to use. Current as of 2026-12-10.

## The idea in four sentences

An instruction file does not measurably raise an agent's success rate and does make every task more expensive, except when it provides what the agent cannot deduce from the repository. What works best is a short, always-loaded index that routes to small files. Whatever must always hold goes in an automated check, not in prose. And a stale instruction does more harm than a missing one, because it is obeyed all the same.

## Content

1. **In the always-loaded file, only what cannot be deduced from the code**: exact verification commands, gotchas, decisions that are not in the repo, and whatever has already been corrected twice. No directory tree, dependency list or architecture summary. Test for each line: if I remove it, would the agent get it wrong? [M][P]
   - Reason: across 438 tasks, context files did not change success significantly and raised cost by 20–23%. Repository summaries did not reduce the steps needed to reach the right code.
2. **Stale instructions get obeyed.** Removing a false instruction is worth more than adding a good one. [M]
   - Reason: an outdated command was run in 78 of 80 trials, and in 732 trajectories no agent corrected the file.
3. **Each rule in one place only**, and pointers everywhere else. Copies are points of drift. [P][I]
4. **Rules that narrow the work help; rules that widen it cost.** "Do not refactor unrelated code" helps; "read all the tests" or "handle edge cases" raises cost without improving anything. [M, fragile]
5. **Do not expect every rule to be followed at once.** The share of responses that follow every rule falls as the number of rules grows (to zero at around 80 in one measurement). Few rules, and the critical ones automated. [M, preprint]

## Structure and loading

6. **The root file is an index with triggers** pointing to leaf files, one hop away: "when editing under such-and-such folder, read such-and-such file". [M, provider][P]
   - Reason: an always-loaded, compressed 8 KB index reached 100% in one evaluation; the same documentation as a skill stayed at 53%, because the agent did not invoke it in 56% of cases.
7. **Three ways of loading, three levels of reliability.** A pointer in prose is only followed if the model decides to open the file. A path-scoped rule or a nested file loads by itself when matching files are touched. An at-sign import is always loaded in full and saves nothing. [P]
8. **Small on-demand documents**: one topic per file, readable in a single read, with a table of contents at the top if it goes past 100 lines, and real headings (not bold bullets), so that a search leads to "read this whole file". [P for the limits][I for the target]
9. **Skills for procedures**: a short body, a description that says when to use it, detail in reference files one level deep. Leave the trigger in the root file as well, because spontaneous activation fails around half the time. [P][M, blog]
10. **Four kinds of content, four destinations.** Invariants and gotchas: short, in the root file or in a path-scoped rule. Mirror of the code: trimmed or generated. History and decisions: short records, one per decision, or the commit message. Procedures: skills. [I]

## Wording

11. **A plain sentence with its reason and its scope.** No capitals and no "IMPORTANT": current models over-apply the rule. "Never" only for real invariants, because it is read as absolute. [P, no independent measurement]
12. **One term per concept**, and the output language as a separate, explicit rule. [P]
13. **Exact commands in a code block; paths as pointers**, not pasted code snippets, which go stale. [P][O]
14. **Format matters little.** Markdown with headings and short bullets is what is documented; no recent comparison found it to have a reliable advantage. [P][M]

## Compliance and maintenance

15. **Whatever must always hold goes in a check**: a test, linter, CI or hook, with an error message that says how to fix it. Prose guides; it does not guarantee. [P][M, exploratory]
16. **Documenting includes pruning.** Recommended mandate: "document only invariants, gotchas and decisions that cannot be seen in the code, and remove whatever the change makes obsolete". If documenting is mandatory and pruning optional, the files only grow. [M][I]
17. **A new rule goes in the second time a mistake happens**, with its reason, and only after ruling out that it could be a check. After every model change, the rules written for the previous one are reviewed. [P][M]
18. **Documents travel in the same commit as the code.** That way the references stay valid. [M]
19. **Obedience decays over the course of a long session**, not with the size of the file. Bounded tasks, and new sessions for new work. [M]

## Multiple agents

20. **One writer per area of code.** Subagents fit parallel read work (search, exploration, review). Parallel writers on coupled code collide. Delegating the same task does not improve the answer: it brings parallelism, a clean context or an independent look, and it costs many more tokens. [P][O][M, provider]
21. **Clean-context reviewer: the recommended role as soon as there are subagents.** It is launched according to risk, to compare the change with what was asked and report only what affects correctness, not style. Known risks: the reviewer that talks itself into approving, and the one that always finds something. [P][M, provider-internal]
   - Reason: it is the only role with a measured improvement (a provider's internal measurement, not an independent study). For adding more roles (a separate orchestrator, a tester that writes tests) there is no measurement at all; a tester that writes tests is also a second writer (principle 20). [M, provider-internal][I]
   - Optional: a cheap read-only runner (a small model that runs the suite and returns only what fails) saves context for the main thread. It does not replace the reviewer. [I]
22. **The brief is the subagent's only task context**: goal, scope, what has been ruled out and what to return. What comes back carries evidence (the command run and its output), not an "all green". [P]
23. **Roles contain only what is their own**: scope, tools, verification and return format. They do not repeat the root file. [P][I]
   - A role's scope is just prose as long as the role has a shell: "read-only" or "does not edit" is only guaranteed by a hook that denies everything else (principle 15). It is optional: it pays off when agents work with little supervision or share a working tree. [P][A]
24. **Parallel sessions: one worktree per writer.** Sharing a working tree is only safe by dividing up ownership of the files, and the rules for it are a convention of your own. [P]
25. **One canonical source for several tools**: AGENTS.md as the canonical file; CLAUDE.md with one line that imports it; roles and skills in a neutral folder, with per-tool links or wrappers and a check that they do not diverge. On Windows, importing or generating is better than linking. [P]

## Memory

26. **Only what cannot be derived from the code or the git history**, with a short index. Whatever is useful to the whole team (environment gotchas) goes versioned in the repository, because memory does not reach subagents or other tools. [P]

## What goes in each layer

| What | Where | How it is loaded |
|---|---|---|
| Non-derivable rules and index | Root file | Always |
| An area's invariants | Path-scoped rule or nested file | When files in the area are touched |
| Knowledge of a subsystem | Leaf document | Pointer with a trigger |
| Repeatable procedure | Skill | Trigger and description |
| Rule with no exceptions | Test, linter, CI or hook | Always, without depending on the model |
| Decision with its reason | Short record, one per decision | On demand |
| A subagent's role | Role file | When delegating |
| Environment gotchas | Versioned document | Pointer |
| One person's preferences | Memory | Automatic, only in their tool |

## Hard limits by tool

Check them in the current documentation before using them.

| Tool | Limit | What happens |
|---|---|---|
| Claude Code | 25,000 tokens per read | Returns only the first part |
| Claude Code | File larger than 256 KB | Refuses to read it whole |
| Claude Code | 40,000 characters per file loaded on demand (path-scoped rule or nested file, 200K window) | Truncates |
| Claude Code | Memory index: 200 lines or 25 KB | Drops the rest |
| Claude Code | Skills after compaction | Keeps the first 5,000 tokens of each |
| Claude Code | Imports | Up to 4 hops |
| Codex | 32 KiB across all the AGENTS.md files in the chain | Stops adding |
| Antigravity | 24,000 bytes per rules file | Truncates |

Quirks to keep in mind:
- Claude Code reads AGENTS.md on its own only if there is no CLAUDE.md in the path; with both, CLAUDE.md must import it.
- In Claude Code, custom subagents receive the root file; the built-in exploration and planning ones do not. None of them sees the conversation, the skills already invoked, or memory.
- Path-scoped rules do not survive a compaction until a matching file is touched again.
- In Claude Code, hooks declared in a role's frontmatter only run if the folder has been accepted as trusted; other tools do not run them.
- Codex does not understand path-scoped rules, and a Codex role cannot impose a read-only environment: there the guarantee is CI.

## Recommended budgets

| File | Budget |
|---|---|
| Root file | ≤ 200 lines and ≤ 24,000 bytes (meets every known limit) |
| Leaf document | ≤ 500 lines and ≤ 50 KB; table of contents if it goes past 100 lines |
| Skill body | ≤ 500 lines and about 5,000 tokens |
| Authoring guide | ≤ 60 lines |
| Role file | ≤ 100 lines [I] |
| Memory index | < 200 lines and < 25 KB |

Estimated tokens: characters divided by four. Spanish prose uses somewhat more.

## No evidence, or disputed

- **Language of the files.** There is no study comparing Spanish and English in instructions for coding agents. Recommendation [I]: the language the team maintains them best in, because drift does have measured harm.
- **Whether a long file worsens obedience.** Providers say it does; the only factorial study detected no effect of size or position. The token cost is measured.
- **Project map in the root file.** A descriptive tree, no; a routing index, yes. [I]
- **Generating the root file automatically.** The measurement advises against it; one provider suggests starting that way and trimming.
- **Splitting large documents.** It rests on documented read limits; nobody has measured that it improves the outcome.
- **Effect of capitals and emphasis.** Providers advise against them; there is no independent measurement.
- **Scope of the studies.** Almost all are on Python or TypeScript, with few models, and they measure success on tests, not adherence to conventions.