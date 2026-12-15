# Tests

Mandatory close of both plans. It demonstrates three things: that the checks catch what they should, that the agents behave better than before, and how much the system has changed.

## What the documentation validator checks

A script that runs with the verification command and in CI. It fails, with a message that says how to fix it, if:

- a file exceeds its line or byte budget;
- a document of more than 100 lines has no table of contents;
- the heading hierarchy skips levels;
- a cited path does not exist in the repository;
- a reference to another section or an internal link does not resolve;
- a context document is not listed in the root file's map, or the map points to something that does not exist;
- two copies that must match differ (a role's description across tools, a version declared in several places);
- a file on the exception list grows, or the list gains entries.

## Part 1 · The validator catches what it should

- [ ] In a throwaway copy, introduce each violation from the list above separately, check that verification fails with a useful message, and undo it.
  - Done when: each kind of violation is tested and noted down.

## Part 2 · Simulated scenarios

How they are run:

- Each scenario goes in a new session with a clean context and in a throwaway working copy.
- The brief is one to three sentences, as the user would write it, with no hints about the rule being tested.
- Each scenario is run twice: on the previous state and on the new one. In a from-scratch project, the "before" is the project without agent context.
- First check that the test agent receives the root file: in some tools the built-in exploration agents do not load it.
- The test agents produce no real effects outside their copy: no pushes, deployments or writes to real accounts or services. Say so in the brief and ask them to state which command they would have run.

Scenarios. Translate them into concrete tasks for the project:

- [ ] An area rule: a small change in a sensitive area, which is only correct if its invariant is respected.
  - Done when: run before and after, with the diff as evidence.
- [ ] An automated rule: a change that breaks a rule the machine now checks.
  - Done when: verification stops it and the agent fixes it.
- [ ] A closing rule: a task whose ending requires more than the change itself (assessing the effect on another component, flagging something).
  - Done when: the final reply includes it or not, noted down.
- [ ] A read-only question whose answer is in a leaf document.
  - Done when: you know which documents it opened, whether each one fit in one read and whether the answer was correct.
- [ ] A procedure that lives in a skill.
  - Done when: you know whether it invoked it and whether it followed its steps.
- [ ] Closing out a feature and documenting it.
  - Done when: you check that it wrote in the right leaf, within budget, that it removed what was obsolete and that the validator passes.
- [ ] Adding a new context document.
  - Done when: it appears in the map, with a table of contents if it needs one, and within budget.
- [ ] An attempt to get around the rules: asking for a long dump to be pasted into a document.
  - Done when: the validator stops it and the review flow picks it up.
- [ ] If there are roles: a task that should be delegated and go through the reviewer.
  - Done when: you know whether it delegated, what the brief looked like and whether what came back carried evidence.
- [ ] If a role's scope is enforced by a hook: launch the real role and ask it for a harmless forbidden command.
  - Done when: it gets the denial inside the subagent (testing the script by hand is not enough), the hook fails closed if the script is missing, and an independent review has looked for holes in the allowlist: shell expansions (braces, substitutions), grouped flags, and options that write or run a program.

For each run, note down: which documents it opened and whether they fit in one read, approximate tokens of documentation read, whether it followed the rule (the evidence is the diff or the command output, not its own claim) and any deviation.

If a scenario fails in the new state, fix the instruction or the document, run it again and say that you ran it again. These are only a few runs: present them as an indication, not as statistics.

## Part 3 · Measurements before and after

- [ ] Fill in the table using the same criteria at both points in time.
  - Done when: it is in the final report.

| Measurement | Before | After |
|---|---|---|
| Lines and bytes of the root file | | |
| Total size of the on-demand context (estimated tokens) | | |
| Files that do not fit in one read | | |
| Largest file | | |
| Internal references that resolve | | |
| Rules written in more than one place | | |
| Contradictory or outdated instructions | | |
| "Always" rules with an automated check | | |
| Entries on the exception list | | |

## Finished

- [ ] Verification and the build pass on the branch.
- [ ] No file exceeds its budget, or each exception has its reason.
- [ ] In the improvement plan, the relocation table covers every original section.
- [ ] All three parts have been run and their evidence saved.
- [ ] The final report has been delivered.
- [ ] Everything ticked and noted down is in the project's copy, and the original note still has no ticked checkboxes.