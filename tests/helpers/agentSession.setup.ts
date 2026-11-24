// The tests may run inside an agent's session (Claude Code, Codex): the CLI's
// `noteflow task report / finish…` would then read that session's records to
// measure the task's usage. No test inherits one; the ones about it set their own.
delete process.env.CLAUDE_CODE_SESSION_ID
delete process.env.CODEX_THREAD_ID
