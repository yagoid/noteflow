# CLI and skill

NoteFlow comes with a zero-dependency CLI that reads and writes the same notes as the app: over SSH, on a server, in a cron job or from a script.

```bash
noteflow add "check tomorrow's deploy"   # to today's note
noteflow read "My project" Commands      # one section, as is
noteflow list                            # every note
```

## The skill for agents

With the skill, any coding agent knows how to use NoteFlow: read a project's context, write down what it did or create new notes.

```bash
npx skills add yagoid/noteflow/cli/noteflow-cli
```

It's what makes agent tasks work with any agent: the agent reports its progress and hands in its report with the CLI itself.
