# How to use this note

One note per project and one section per kind of thing. Whatever comes up while you work (a task, a bug, an idea, a command that was hard to find) goes into its section right away, without sorting it. Sorting comes later, in the review.

The example is the website of La Brasa, a made-up restaurant: menu, reservations and the site in two languages. Just swap the content for your own project's and keep the sections.

## Map of the note

| Section | What goes in it | When to look at it |
|---|---|---|
| To do | What needs doing, in three blocks: Now, Later and Someday | At the start of every work session |
| Bugs | What needs fixing, grouped by area, one line per bug | Before publishing anything new |
| Improvements | New features and tweaks that aren't urgent; the big ones, on a board | In the weekly review |
| Commands | What you never remember: start, build, test, deploy | Whenever you're in doubt |
| Documentation | Decisions with their reasons, links and where everything lives | When coming back to the project after a while |
| Log | One dated line for each thing done or decided | In the weekly review and when reporting progress |

## Rules

- **One line per item, starting with a verb.** "Add the dessert menu", not "Desserts". If it doesn't fit on one line, it's two tasks or it needs a subtask.
- **Write it down now, sort it later.** New items go at the end of their section. Stopping work to decide where something goes costs more than moving it afterwards.
- **Urgent things go at the top of Now.** If everything is urgent, nothing is: Now shouldn't go beyond five or six lines.
- **A bug is a task.** "Fix the phone field, which runs off the screen": what needs doing and what looks wrong, on the same line. If it isn't obvious how to see it, add a line below with the steps; a bug without steps gets investigated from scratch again.
- **Tick when done; delete in the review.** The ticked checkbox gives a sense of progress during the week. In the review, what's done moves to the Log as one line and is deleted from its section.
- **Commands exactly as you type them.** In a code block, ready to copy, with a line above saying what they're for.
- **No secrets in the note.** No passwords or API keys: only where they're stored.

## The weekly review

Ten minutes, once a week:

1. To do: what's done goes to the Log; what no longer makes sense goes out; move what's due from Later to Now.
2. Bugs: the fixed ones go to the Log; the ones that no longer happen go out.
3. Improvements: whatever you decide to do moves to To do; on the board, move each card to its column. An idea that hasn't moved in a month gets deleted or moves to Someday.
4. Log: one line with the most important thing of the week.

## With AI agents

The sections work just as well as context for an agent: Commands tells it how to start and test the project, Documentation gives it the decisions, and Bugs the steps to reproduce a bug. In NoteFlow, any task in To do or Bugs can be sent to an agent from its checkbox, and its status shows on the line itself.
