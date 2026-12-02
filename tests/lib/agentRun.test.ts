// "Run" of the agent tasks, the renderer's pure rules (src/lib/agentRun.ts):
// when the button shows, which agent it names, the selector of Settings → AI,
// the message of each failure code and the folder path cut in the middle.
import { describe, it, expect } from 'vitest'
import {
  AGENT_MODEL_CHOICES,
  AGENT_RUN_APP_CHOICES,
  AGENT_RUN_TERMINAL_CHOICES,
  abbreviatePathMiddle,
  agentEffortPatch,
  agentEffortPreset,
  agentModelChoice,
  agentModelInput,
  agentModelPreset,
  agentModelShown,
  agentNamedKey,
  agentRanWith,
  agentRunAgentKey,
  agentRunChoice,
  agentRunChoicePatch,
  agentRunChoicesAvailable,
  agentRunErrorKey,
  agentRunFailureOutcome,
  agentRunTemplateMissing,
  agentRunVisible,
  withTasksQueued,
} from '../../src/lib/agentRun'
import { patchAgentTaskSettings, sanitizeAgentTaskSettings } from '../../src/lib/agentTasks'
import { getMessages } from '../../src/i18n'

describe('agentRunVisible', () => {
  it('in a terminal only where the build can open one with the CLI (not the Microsoft Store build, not before main answers)', () => {
    const terminal = { launch: 'terminal', agent: 'claude' } as const
    expect(agentRunVisible(terminal, true)).toBe(true)
    expect(agentRunVisible(terminal, false)).toBe(false)
    expect(agentRunVisible(terminal, null)).toBe(false)
  })

  it('in a terminal only with something to run the CLI there (Windows without Node.js 18+: not offered); unknown yet counts as yes', () => {
    const terminal = { launch: 'terminal', agent: 'claude' } as const
    expect(agentRunVisible(terminal, true, true)).toBe(true)
    expect(agentRunVisible(terminal, true, null)).toBe(true)
    expect(agentRunVisible(terminal, true, false)).toBe(false)
    expect(agentRunVisible(terminal, false, true)).toBe(false)
    expect(agentRunVisible(terminal, null, true)).toBe(false)
    // A desktop app needs no Node.
    expect(agentRunVisible({ launch: 'claude-desktop', agent: 'claude' }, true, false)).toBe(true)
  })

  it('a desktop app is a link: always', () => {
    for (const launch of ['claude-desktop', 'codex-app', 'opencode-app', 'custom-url'] as const) {
      expect(agentRunVisible({ launch, agent: 'claude' }, false)).toBe(true)
      expect(agentRunVisible({ launch, agent: 'claude' }, null)).toBe(true)
    }
  })
})

describe('agentNamedKey (the agent a task is handed to, in its hint)', () => {
  it('names the agent Run launches with', () => {
    expect(agentNamedKey({ launch: 'terminal', agent: 'claude' })).toBe('claude')
    expect(agentNamedKey({ launch: 'terminal', agent: 'codex' })).toBe('codex')
    expect(agentNamedKey({ launch: 'claude-desktop', agent: 'codex' })).toBe('claudeDesktop')
    expect(agentNamedKey({ launch: 'codex-app', agent: 'claude' })).toBe('codexApp')
    expect(agentNamedKey({ launch: 'opencode-app', agent: 'claude' })).toBe('opencodeApp')
  })

  it('a custom command or link has no name of its own: null', () => {
    expect(agentNamedKey({ launch: 'terminal', agent: 'custom' })).toBeNull()
    expect(agentNamedKey({ launch: 'custom-url', agent: 'claude' })).toBeNull()
  })

  it('every named key has a name in both languages, and the hint texts keep their placeholders', () => {
    for (const lang of ['en', 'es'] as const) {
      const s = getMessages(lang).editor.agentTask
      for (const agent of ['claude', 'codex', 'gemini', 'opencode'] as const) {
        const key = agentNamedKey({ launch: 'terminal', agent })
        expect(key && s.run.agents[key]).toBeTruthy()
      }
      expect(s.queueTo).toContain('{agent}')
      expect(s.queueHintRun).toContain('{run}')
      expect(s.queueHintCopy).not.toContain('{run}')
    }
  })
})

describe('the "Run with" selector', () => {
  it('every choice round-trips through the settings, and has a name in both languages', () => {
    for (const choice of [...AGENT_RUN_TERMINAL_CHOICES, ...AGENT_RUN_APP_CHOICES]) {
      const patch = agentRunChoicePatch(choice)
      expect(patch, choice).not.toBeNull()
      const settings = sanitizeAgentTaskSettings({ launch: 'codex-app', agent: 'gemini', ...patch })
      expect(agentRunChoice(settings)).toBe(choice)
      for (const lang of ['en', 'es'] as const) {
        expect(getMessages(lang).settings.ai.agentRunChoices[choice], `${lang} ${choice}`).toBeTruthy()
        expect(getMessages(lang).editor.agentTask.run.agents[agentRunAgentKey(settings)], `${lang} ${choice}`).toBeTruthy()
      }
    }
  })

  it('choosing a desktop app keeps the terminal agent for later; a value that is no choice changes nothing', () => {
    expect(agentRunChoicePatch('claude-desktop')).toEqual({ launch: 'claude-desktop' })
    expect(agentRunChoicePatch('terminal:opencode')).toEqual({ launch: 'terminal', agent: 'opencode' })
    for (const junk of ['', 'terminal', 'terminal:', 'terminal:rm -rf', 'powershell', 'constructor']) expect(agentRunChoicePatch(junk)).toBeNull()
  })

  it('names the agent the button launches', () => {
    expect(agentRunAgentKey({ launch: 'terminal', agent: 'gemini' })).toBe('gemini')
    expect(agentRunAgentKey({ launch: 'terminal', agent: 'custom' })).toBe('custom')
    expect(agentRunAgentKey({ launch: 'claude-desktop', agent: 'gemini' })).toBe('claudeDesktop')
    expect(agentRunAgentKey({ launch: 'codex-app', agent: 'claude' })).toBe('codexApp')
    expect(agentRunAgentKey({ launch: 'opencode-app', agent: 'claude' })).toBe('opencodeApp')
    expect(agentRunAgentKey({ launch: 'custom-url', agent: 'claude' })).toBe('customUrl')
  })

  it('the Run menu only offers what keeps Run offered: no terminal where none can be run, but never without the current value', () => {
    const all = { terminal: [...AGENT_RUN_TERMINAL_CHOICES], app: [...AGENT_RUN_APP_CHOICES] }
    expect(agentRunChoicesAvailable('claude-desktop', true, true)).toEqual(all)
    expect(agentRunChoicesAvailable('terminal:codex', true, null)).toEqual(all)
    // The Microsoft Store build, main not answered yet, Windows without Node.js 18+.
    for (const [terminal, node] of [[false, true], [null, true], [true, false]] as const) {
      expect(agentRunChoicesAvailable('codex-app', terminal, node)).toEqual({ terminal: [], app: all.app })
      expect(agentRunChoicesAvailable('terminal:gemini', terminal, node)).toEqual({ terminal: ['terminal:gemini'], app: all.app })
    }
  })

  it('a custom command or link with nothing written for it says which is missing', () => {
    const base = { agent: 'claude', agentCommand: '', agentUrl: '' } as const
    expect(agentRunTemplateMissing({ ...base, launch: 'terminal', agent: 'custom' })).toBe('command')
    expect(agentRunTemplateMissing({ ...base, launch: 'terminal', agent: 'custom', agentCommand: '  ' })).toBe('command')
    expect(agentRunTemplateMissing({ ...base, launch: 'terminal', agent: 'custom', agentCommand: 'my-agent {prompt}' })).toBeNull()
    expect(agentRunTemplateMissing({ ...base, launch: 'custom-url' })).toBe('url')
    expect(agentRunTemplateMissing({ ...base, launch: 'custom-url', agentUrl: 'myagent://new?prompt={prompt}' })).toBeNull()
    // A preset or a named app needs no template.
    expect(agentRunTemplateMissing({ ...base, launch: 'terminal' })).toBeNull()
    expect(agentRunTemplateMissing({ ...base, launch: 'claude-desktop' })).toBeNull()
  })
})

describe('the model rows', () => {
  it('only for a terminal agent that takes a model', () => {
    expect(agentModelPreset({ launch: 'terminal', agent: 'claude' })).toBe('claude')
    expect(agentModelPreset({ launch: 'terminal', agent: 'codex' })).toBe('codex')
    expect(agentModelPreset({ launch: 'terminal', agent: 'gemini' })).toBe('gemini')
    expect(agentModelPreset({ launch: 'terminal', agent: 'opencode' })).toBeNull()
    expect(agentModelPreset({ launch: 'terminal', agent: 'custom' })).toBeNull()
    for (const launch of ['claude-desktop', 'codex-app', 'custom-url'] as const) expect(agentModelPreset({ launch, agent: 'claude' })).toBeNull()
  })

  it('a typed name: trimmed, empty = the default, null when --model would refuse it', () => {
    expect(agentModelInput(' opus ')).toBe('opus')
    expect(agentModelInput('  ')).toBe('')
    expect(agentModelInput('anthropic/claude-sonnet-4@2025')).toBe('anthropic/claude-sonnet-4@2025')
    for (const bad of ['two words', '-m', '"x"', 'a%b', 'x'.repeat(101)]) expect(agentModelInput(bad), bad).toBeNull()
    // Every offered model is a name the settings keep.
    for (const [agent, choices] of Object.entries(AGENT_MODEL_CHOICES)) {
      for (const { id } of choices) expect(sanitizeAgentTaskSettings({ models: { [agent]: id } }).models).toEqual({ [agent]: id })
    }
  })

  it('the offered models of Claude Code: the aliases (latest) first, then the fixed versions', () => {
    expect(AGENT_MODEL_CHOICES.claude.map((c) => [c.id, c.name, c.latest === true])).toEqual([
      ['opus', 'Opus', true],
      ['sonnet', 'Sonnet', true],
      ['haiku', 'Haiku', true],
      ['claude-opus-5-5', 'Opus 5.5', false],
      ['claude-sonnet-5-5', 'Sonnet 5.5', false],
      ['claude-haiku-5-5', 'Haiku 5.5', false],
      ['claude-fable-5-2', 'Fable 5.2', false],
    ])
    expect(new Set(AGENT_MODEL_CHOICES.claude.map((c) => c.id)).size).toBe(AGENT_MODEL_CHOICES.claude.length)
    expect(AGENT_MODEL_CHOICES.codex).toEqual([])
    expect(AGENT_MODEL_CHOICES.gemini).toEqual([])
  })

  it('which offered model a stored one is — exactly its id, for its own agent', () => {
    expect(agentModelChoice('claude', 'opus')).toMatchObject({ name: 'Opus', latest: true })
    expect(agentModelChoice('claude', 'claude-opus-5-5')).toMatchObject({ name: 'Opus 5.5' })
    for (const other of ['', 'Opus', 'claude-opus-5-5 ', 'claude-opus-4-8', 'sonnet[1m]']) expect(agentModelChoice('claude', other), other).toBeNull()
    expect(agentModelChoice('codex', 'opus')).toBeNull()
    expect(agentModelChoice(null, 'opus')).toBeNull()
    expect(agentModelChoice('claude', null)).toBeNull()
  })

  it('the report: a fixed version by its name, an alias or any other text as stored', () => {
    expect(agentModelShown('claude', 'claude-sonnet-5-5')).toBe('Sonnet 5.5')
    expect(agentModelShown('claude', 'opus')).toBe('opus')
    expect(agentModelShown('claude', 'my-model')).toBe('my-model')
    expect(agentModelShown('gemini', 'claude-opus-5-5')).toBe('claude-opus-5-5')
    expect(agentRanWith('claude', 'claude-opus-5-5', 'high effort')).toBe('claude (Opus 5.5 · high effort)')
    expect(agentRanWith('claude', 'opus', null)).toBe('claude (opus)')
    expect(agentRanWith('claude', null, 'max effort')).toBe('claude (max effort)')
    expect(agentRanWith('claude', null, null)).toBe('claude')
    expect(agentRanWith(null, 'opus', null)).toBe('opus')
    expect(agentRanWith(null, null, null)).toBeNull()
  })
})

describe('the effort', () => {
  it('only for Claude Code in a terminal', () => {
    expect(agentEffortPreset({ launch: 'terminal', agent: 'claude' })).toBe('claude')
    for (const agent of ['codex', 'gemini', 'opencode', 'custom'] as const) expect(agentEffortPreset({ launch: 'terminal', agent }), agent).toBeNull()
    for (const launch of ['claude-desktop', 'codex-app', 'custom-url'] as const) expect(agentEffortPreset({ launch, agent: 'claude' })).toBeNull()
  })

  it('the patch sets a level, or takes the agent back to its default', () => {
    const high = patchAgentTaskSettings({}, agentEffortPatch('claude', 'high'))
    expect(high.efforts).toEqual({ claude: 'high' })
    expect(patchAgentTaskSettings(high, agentEffortPatch('claude', null)).efforts).toEqual({})
  })
})

describe('agentRunErrorKey', () => {
  it('one message per code — the CLI\'s and main\'s', () => {
    expect(agentRunErrorKey('agent_not_found')).toBe('agentNotFound')
    expect(agentRunErrorKey('agent_invalid')).toBe('agentInvalid')
    expect(agentRunErrorKey('agent_missing')).toBe('agentMissing')
    expect(agentRunErrorKey('url_missing')).toBe('urlMissing')
    expect(agentRunErrorKey('no_queued_tasks')).toBe('noQueuedTasks')
    expect(agentRunErrorKey('task_not_found')).toBe('taskNotFound')
    expect(agentRunErrorKey('note_not_found')).toBe('taskNotFound')
    expect(agentRunErrorKey('section_not_found')).toBe('taskNotFound')
    expect(agentRunErrorKey('file_unreadable')).toBe('fileUnreadable')
    expect(agentRunErrorKey('file_empty')).toBe('fileUnreadable')
    expect(agentRunErrorKey('no_terminal')).toBe('noTerminal')
    expect(agentRunErrorKey('no_folder')).toBe('noFolder')
    expect(agentRunErrorKey('unc_folder')).toBe('uncFolder')
    expect(agentRunErrorKey('disabled')).toBe('disabled')
    expect(agentRunErrorKey('not_available')).toBe('notAvailable')
    expect(agentRunErrorKey('cli_missing')).toBe('cliMissing')
    expect(agentRunErrorKey('node_not_found')).toBe('nodeNotFound')
    expect(agentRunErrorKey('unsafe_path')).toBe('unsafePath')
    expect(agentRunErrorKey('invalid_url')).toBe('invalidUrl')
    expect(agentRunErrorKey('open_failed')).toBe('openFailed')
  })

  it('anything else — a newer CLI\'s code, a bad request, nothing — is the generic failure', () => {
    for (const code of ['failed', 'invalid_request', 'from_the_future', 'toString', '__proto__', '', null, undefined]) {
      expect(agentRunErrorKey(code)).toBe('failed')
    }
  })

  it('every key has its text in English and Spanish; "not found" names the agent, "no terminal" offers Copy prompt', () => {
    const codes = ['agent_not_found', 'agent_invalid', 'agent_missing', 'url_missing', 'no_queued_tasks', 'task_not_found', 'file_unreadable', 'no_terminal', 'no_folder', 'unc_folder', 'disabled',
      'not_available', 'cli_missing', 'node_not_found', 'unsafe_path', 'invalid_url', 'open_failed', 'whatever']
    for (const lang of ['en', 'es'] as const) {
      const run = getMessages(lang).editor.agentTask.run
      for (const code of codes) expect(run.errors[agentRunErrorKey(code)], `${lang} ${code}`).toBeTruthy()
      expect(run.errors.agentNotFound).toContain('{agent}')
      expect(run.errors.noTerminal).toContain(getMessages(lang).editor.agentTask.copyPrompt)
      // No Node.js: says what is needed and offers the same way out as "no terminal".
      expect(run.errors.nodeNotFound).toContain('Node.js 18')
      expect(run.errors.nodeNotFound).toContain(getMessages(lang).editor.agentTask.copyPrompt)
      expect(getMessages(lang).settings.ai.agentRunNoNode).toContain('Node.js 18')
    }
    expect(getMessages('es').editor.agentTask.run.errors.nodeNotFound).toMatch(/^Ejecutar en una terminal necesita Node\.js 18 o posterior instalado en este equipo/)
    expect(getMessages('es').editor.agentTask.run.errors.agentNotFound).toBe('No se encuentra {agent} en este equipo')
  })
})

describe('outcomes', () => {
  it('"canceled" from main (a native dialog closed) is not an error; anything else is, with its code', () => {
    expect(agentRunFailureOutcome({ code: 'canceled' })).toEqual({ kind: 'canceled' })
    expect(agentRunFailureOutcome({ code: 'agent_not_found', agent: 'codex' })).toEqual({ kind: 'error', code: 'agent_not_found', agent: 'codex' })
  })

  it('only an error says that the tasks this click queued stay queued — and only if it queued any', () => {
    const error = { kind: 'error', code: 'no_terminal' } as const
    expect(withTasksQueued(error, true)).toEqual({ ...error, queued: true })
    expect(withTasksQueued(error, false)).toBe(error)
    expect(withTasksQueued({ kind: 'terminal' }, true)).toEqual({ kind: 'terminal' })
    expect(withTasksQueued({ kind: 'canceled' }, true)).toEqual({ kind: 'canceled' })
  })
})

describe('abbreviatePathMiddle', () => {
  it('a path that fits is left alone', () => {
    expect(abbreviatePathMiddle('C:\\dev\\app')).toBe('C:\\dev\\app')
    expect(abbreviatePathMiddle('/home/ana/app', 13)).toBe('/home/ana/app')
  })

  it('keeps where it starts and as many of its LAST folders as fit', () => {
    expect(abbreviatePathMiddle('C:\\Users\\yago\\Documents\\projects\\notas_windows\\noteflow', 40)).toBe('C:\\…\\projects\\notas_windows\\noteflow')
    expect(abbreviatePathMiddle('/home/ana/code/clients/acme/website-relaunch', 34)).toBe('/home/…/acme/website-relaunch')
    expect(abbreviatePathMiddle('C:\\Users\\yago\\Documents\\projects\\notas_windows\\noteflow', 16)).toBe('C:\\…\\noteflow')
  })

  it('never longer than asked, whatever the path', () => {
    const paths = [
      'C:\\Users\\yago\\Documents\\projects\\notas_windows\\noteflow',
      '/home/ana/code/clients/acme/website-relaunch',
      `C:\\${'a-very-long-single-folder-name'.repeat(4)}`,
      `/${'x'.repeat(200)}/y`,
      'relative/path/that/is/quite/long/indeed/for/a/row',
    ]
    for (const p of paths) {
      for (const max of [12, 20, 34, 40]) {
        const short = abbreviatePathMiddle(p, max)
        expect(short.length, `${p} @${max}`).toBeLessThanOrEqual(max)
        if (p.length > max) expect(short).toContain('…')
      }
    }
  })
})
