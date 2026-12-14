# Research

**Latest research incorporated: 2026-12-10.** When you log a new one, update this date and the one in the How to use section.

This note summarises a state of the art that changes with every version of the models and of the tools. That is why it is updated with its own recent research, not with whatever the agent remembers.

## When to research

- More than 60 days have passed since the date above.
- A new version has come out of the model or tool the plan is going to be applied with.
- The user asks for it.
- A step of the plan fails because a mechanism no longer works as described.

## Protocol

1. **Research separately.** Do it in a session or with a subagent that does not start from this note's conclusions: a researcher who is handed a hypothesis tends to return it confirmed. Give it the questions below, not the answers.
2. **Also look for whatever contradicts the note.** Replications, refutations and withdrawn recommendations are worth as much as what is new.
3. **Go to the primary source** (official documentation, the paper, the repository) and note its date. A figure seen only in a search summary is marked as such or not used.
4. **Label each finding** with [M], [P] or [O], and state its limits (models tested, sample size, who measures it).
5. **Decide what changes:**
   - A hard limit or a tool mechanism that has changed in its documentation: update Principles directly.
   - A measured result that reinforces or qualifies a principle: adjust its text and its label.
   - A result that contradicts a principle: do not delete it silently. Move it to "No evidence, or disputed" with both positions and tell the user.
   - A new opinion with no measurement: it goes in the log, not in Principles.
   - A change to the steps of the plans: only if it follows from a change in Principles.
6. **Always log it**, even if there is nothing new ("no changes"), and update both dates. That way the date says when someone last looked.
7. **Tell the user what changed** in the note and why, in your reply.

## What to ask

- Are there new studies on whether context files improve the success, cost or adherence of coding agents? Any replication or refutation of the ones already cited?
- Have the read, truncation and loading limits of the tools in use changed? Are there new mechanisms for path-based loading, memory, hooks or skills?
- What do providers recommend today for writing instructions for their latest models? Have they withdrawn any advice?
- Are there new measurements on skill activation and on whether "when touching X, read Y" pointers are followed?
- Is there new evidence on subagents, reviewers and parallel sessions in coding work?
- Has any of the gaps below been filled?

## Gaps to watch

- Language of the instruction files: Spanish versus English.
- Effect of an on-demand document's size on the outcome.
- How often a pointer with a trigger is followed.
- Decision records in one file per decision versus a single file.
- Effect of emphasis and absolutes, measured independently.
- Rules for several independent sessions on the same working tree.
- A common standard across tools for role files.
- Studies outside Python and TypeScript, and with more models.

## Starting sources

Provider documentation:
- Claude Code, best practices: https://code.claude.com/docs/en/best-practices
- Claude Code, memory and instructions: https://code.claude.com/docs/en/memory
- Claude Code, tools reference: https://code.claude.com/docs/en/tools-reference
- Claude Code, skills: https://code.claude.com/docs/en/skills
- Claude Code, subagents: https://code.claude.com/docs/en/sub-agents
- Claude Code, worktrees: https://code.claude.com/docs/en/worktrees
- Claude prompting guide: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
- Skill authoring guide: https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices
- Agent Skills specification: https://agentskills.io/specification
- Codex, AGENTS.md: https://learn.chatgpt.com/docs/agent-configuration/agents-md
- OpenAI, Harness engineering: https://openai.com/index/harness-engineering/

Studies and evaluations:
- ETH Zurich, evaluation of context files: https://arxiv.org/html/2602.11988
- Vercel, index in AGENTS.md versus skills: https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals
- Adherence by size, position and session progress: https://arxiv.org/abs/2605.10039
- Stale instructions in context files: https://arxiv.org/html/2611.09802
- References and rules in context files over time: https://arxiv.org/abs/2611.29916
- Rules that outlive the failure that motivated them: https://arxiv.org/abs/2610.32578
- Joint compliance with rules and format: https://huggingface.co/papers/2607.19257
- Rules that narrow versus rules that widen: https://arxiv.org/html/2604.11088
- What real context files contain: https://arxiv.org/html/2511.12884v1

Multiple agents:
- Anthropic, multi-agent research system: https://www.anthropic.com/engineering/multi-agent-research-system
- Anthropic, code review: https://claude.com/blog/code-review
- Cognition, multiple agents: https://cognition.com/blog/multi-agents-working

## Log

| Date | What was researched | What changed in the note |
|---|---|---|
| 2026-12-10 | Initial research along five lines (provider guides, empirical evidence, wording, context architecture, multiple agents), cross-checked against the audit of a real project (NoteFlow). | Note created. |
| 2026-12-11 | No new research. Experience of applying it in NoteFlow: reviewer and suite runner restricted by an allowlist hook. | Principle 21: the reviewer becomes the recommended role. Optional step to enforce the scope of roles with a hook (Principles, From scratch, Improving what exists) and its test (Tests). |