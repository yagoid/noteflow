# From scratch

Plan for a project that has no agent context, or only a generated file that nobody has reviewed. Read How to use and Principles first.

**Current project:** —

The order matters: checks come before prose, because every rule that becomes a test is a line nobody has to write or maintain. Start small; phases 3 and 4 are only done if the project needs them.

## Phase 0 · Prepare

- [ ] Find out which agent tools are used in the project and check, in their current documentation, the limits and mechanisms from the Principles section that you are going to use.
  - Done when: you have the list of tools and each limit confirmed or corrected.
- [ ] Go through the project and note down only what an agent could not deduce: exact build, test and lint commands; mandatory manual steps; environment gotchas; conventions that depart from the usual; areas where a mistake loses data or breaks things for users.
  - Done when: the list is short and for each entry you can say which mistake it would prevent.
- [ ] Ask the owner what is not in the repository: the language of the documentation and of the replies, the commit and push policy, what needs their approval, which areas they consider sensitive, and whether several agents will work at the same time.
  - Done when: each answer is noted down, ready to go into the root file.

## Phase 1 · Checks before prose

- [ ] Make sure there is a single verification command (tests, plus lint and build if they exist) and that CI runs it.
  - Done when: the command passes locally and there is a workflow that runs it on every change.
- [ ] Go through the list from phase 0 and turn into a check every rule a machine can verify (a test, a lint rule, a CI step). The error message says how to fix it.
  - Done when: those rules need at most one line in the root file with the command.

## Phase 2 · Root file

- [ ] Write AGENTS.md with: what the project is in two lines; exact commands; the non-derivable rules, each with its reason; the sensitive areas; the commit policy and when to ask; and the document map, even if it is empty.
  - Done when: it is no longer than 200 lines (in a new project 30 to 80 is normal) and every line passes the test "if I remove it, would the agent get it wrong?".
- [ ] Review it against the wording principles: no directory tree, no dependency list, no architecture summary, no capitals for emphasis, and "never" only for real invariants.
  - Done when: none of those things remain.
- [ ] If Claude Code is used, create CLAUDE.md with a single line that imports AGENTS.md.
  - Done when: a new session in each tool loads the same instructions.

## Phase 3 · On-demand context (only if needed)

- [ ] Create a leaf document for each subsystem that has knowledge that cannot be seen in the code: invariants, gotchas, data formats, decisions with their reason. One topic per file. Do not create empty documents just to complete the structure.
  - Done when: each leaf fits within its budget and does not repeat what the code already says.
- [ ] Add each leaf to the root file's map with an observable trigger ("when editing under such-and-such folder…", "when touching the format of…").
  - Done when: no leaf is left out of the map and no map entry points to something that does not exist.
- [ ] For the sensitive areas, put their invariants in path-scoped rules (or in nested files, depending on the tool) so that they load by themselves when those areas are touched.
  - Done when: on editing a file in the area, the rule shows up without anyone asking for it. Check it.
- [ ] Turn each repeatable procedure (publishing a release, migrating data, closing out a feature) into a skill with a description that says when to use it, and leave its trigger in the root file.
  - Done when: each skill fits within its budget and the root file says when to invoke it.
- [ ] Decide where design decisions are recorded: a short record, one per decision, with date and reason. History is not mixed with the description of the current state.
  - Done when: the place exists and is in the map.

## Phase 4 · Roles (only if several agents are working)

- [ ] Decide whether subagents are needed. They are worth it for parallel reading and for an independent review; not for splitting up the writing of coupled code.
  - Done when: there is a decision noted down, even if it is "no".
- [ ] Define the roles in a canonical folder. The reviewer is the recommended role (principle 21), with read-only tools; an implementer if the workflow uses one; at most, a cheap suite runner. Do not add more roles without a repeated failure that calls for it. Each role states only its scope, its tools, how it verifies and what it returns.
  - Done when: no role repeats rules from the root file and each one fits within its budget.
- [ ] Write in the root file when the reviewer is launched (according to risk: sensitive areas, broad changes, inconclusive verification) and what a brief contains: goal, scope, what has been ruled out and what to return, with evidence.
  - Done when: a new agent would know when to delegate and how to write the brief.
- [ ] Settle how parallel sessions coexist: one worktree per writer, or a shared tree with the files divided up, no destructive git and no claiming other people's changes as your own.
  - Done when: the rule is in the root file, not in one person's memory.
- [ ] Wire the roles into each tool from the canonical source (link, import or wrapper) and add a check that they do not diverge.
  - Done when: changing the canonical role changes what each tool receives, or the check fails.
- [ ] Optional, with the owner's approval: enforce the scope of the read-only roles (reviewer, suite runner) with a hook. An allowlist of read and verification commands; everything else and any edit is denied, and the hook fails closed if the script is missing. The list lives in the script, with its test, not in the role's prose.
  - Done when: the real agent gets the denial when it tries a forbidden command (see Tests), or there is a decision noted down not to do it.

## Phase 5 · Making it maintain itself

- [ ] Create the documentation validator described in Tests and hook it into the verification command and CI.
  - Done when: a violation introduced on purpose makes verification fail.
- [ ] Write the authoring guide (60 lines at most): what gets documented and what does not, where each kind of content goes, budgets, how to split a file that fills up, how to remove what is obsolete, and when a new rule goes in. Load it by path on the documentation files and link it from the root file.
  - Done when: an agent editing documentation receives it without asking for it.
- [ ] Put the documentation mandate in the root file or in the roles: only invariants, gotchas and decisions that cannot be seen in the code, and remove whatever the change makes obsolete.
  - Done when: no instruction requires documenting without also requiring pruning.
- [ ] Settle the memory policy: only what cannot be derived from the code or from git; whatever can be shared goes in the repository.
  - Done when: it is written in the authoring guide.

## Phase 6 · Test

- [ ] Run the whole Tests section.
  - Done when: its checkboxes are ticked and the final report includes the results.