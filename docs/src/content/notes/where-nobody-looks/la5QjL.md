# Where nobody looks

A skill that makes an AI agent think differently from the rest: understand a system from the inside better than the people who use it every day and find, with the rules that exist, the opportunity nobody with the same goal has seen.

## What it is

An instruction file (a `SKILL.md`) the agent loads when you ask for something like this. It gives it no data and no tools: it changes how it looks. Instead of summarizing what everyone already says, it goes to the system's own rules, documentation, code and changelog, checks what it can by itself and comes back with what it found and the evidence.

The system can be anything with rules and a logic of its own: a platform, an API, a codebase, a market, a regulation, an organization, a stuck technical problem.

The full text is in the section The skill. Where it comes from and what I checked it against, in Where it comes from.

## When to use it

- When the obvious answer has already been tried by everyone, or is not enough.
- When you need to know how something works inside before deciding.
- When a problem has been stuck for a while and the usual solutions do not work.
- When you are looking for a gap, an edge or an angle others have not seen.

It is not for everyday tasks. If you need the agent to do something you already know how to do, you do not need it.

## How to install it

1. Copy the block in the section The skill.
2. Save it in a file called `SKILL.md` inside a folder named `where-nobody-looks`:
   - In Claude Code, for all your projects: `~/.claude/skills/where-nobody-looks/SKILL.md`.
   - In Claude Code, for a single project: the same path without `~/`, inside the project folder.
   - In another agent that uses skills: the skills folder its documentation names.
3. Open a new session so the agent sees it.

If your agent does not use skills, paste the text as your first message and write the system and the goal below it.

You can also ask the agent to install it: the prompt is in the card at the end of this page.

## How to ask for it

Tell it the system and what you want to achieve. The more specific the goal, the better.

- "Use where-nobody-looks on the VS Code extension marketplace. I want my extension to reach people who cannot find it today."
- "We have had this job queue stuck for a month. Go into how the scheduler decides what to run and look for what we have not looked at."
- "Study the terms of this grant call and tell me where a project like ours fits."

In Claude Code, `/where-nobody-looks` followed by the job also works.

## What to expect

A report in three parts:

1. How the system works inside, in what matters for your goal, with the source of each claim.
2. The opportunities, from most to least promising. For each one: the mechanism, why almost nobody takes advantage of it, what you would gain, how to test it in a week and at low cost, who would have to do it, the risk and how to know whether it worked.
3. What looked like an opportunity and is not, with the reason.

It takes longer than a normal search, because it reads long sources and checks things. And sometimes the answer is that there is nothing: the skill asks the agent to say so rather than invent a gem.

## Limits

- The agent only investigates and proposes. It does not send, publish, register or contact anything or anyone. Acting is your decision.
- What it finds may not last: rules change. Read the date of each source and test soon.
