import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { nanoid } from 'nanoid'
import { FilePlus2, FileSearch, Plus, Search } from 'lucide-react'
import { useT } from '../../../i18n/useT'
import { tf } from '../../../i18n/format'
import { OWN_KEYS_PROPS } from '../../../lib/keyScope'
import { normalize } from '../../../lib/searchUtils'
import { agentViewNoteEligible, type AgentViewProject } from '../../../lib/agentsView'
import { useAgentTasksStore } from '../../../stores/agentTasksStore'
import { useAgentsViewStore } from '../../../stores/agentsViewStore'
import { useNotesStore } from '../../../stores/notesStore'
import { projectColorStyle, useProjectColor } from './projectColor'
import { useAgentsScene } from './sceneContext'

// "+ Project", last of the ganglia (and in the view's empty state). Pressed, it
// opens in place — the column of ganglia scrolls, a floating menu would be cut
// by it — on the two ways to a project:
//   - "New note": a field for its name; the note is made with the sections
//     Tasks and Notes, a project of the view from then on (pinned for the
//     session), and takes the focus with its new task field open. Its project
//     folder is chosen afterwards, at the top of its tasks (said under the field).
//   - "Existing note…": a search over the notes that are not projects yet (the
//     ones the view can show: not encrypted, linked nor archived), the most
//     recent first. Choosing one opens Run's own folder dialog: the folder saved
//     makes it a project (a note with a folder is one), focused at once; the
//     dialog closed without a folder adds nothing.
// Escape steps back (a field → the two ways → the button); a press outside closes it.

/** How long the brain's graph takes to have the new note's node before its ripple. */
const NEW_NODE_WAVE_MS = 700
/** The notes listed at most: the search narrows them. */
const MAX_MATCHES = 8

type Step = 'closed' | 'choose' | 'new' | 'existing'

export function NewProject({ projects }: { projects: readonly AgentViewProject[] }) {
  const t = useT()
  const s = t.brain.agents.newProject
  const [step, setStep] = useState<Step>('closed')
  const boxRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const close = () => setStep('closed')

  // A press outside closes it (Escape is the fields' own: one step back each time).
  const open = step !== 'closed'
  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setStep('closed')
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [open])
  // Closed from the keyboard (Escape), the focus goes back to the button.
  const wasOpen = useRef(false)
  const boxFocused = useRef(false)
  useEffect(() => {
    if (!open && wasOpen.current && boxFocused.current) buttonRef.current?.focus({ preventScroll: true })
    wasOpen.current = open
    boxFocused.current = false
  }, [open])

  if (step === 'closed') {
    return (
      <button
        ref={buttonRef}
        type="button"
        className="av-newp"
        data-flip="newp"
        title={s.hint}
        aria-haspopup="menu"
        aria-expanded={false}
        onClick={() => setStep('choose')}
      >
        <Plus size={13} aria-hidden />
        {s.button}
      </button>
    )
  }
  return (
    <div
      ref={boxRef}
      className="av-newp-box"
      data-flip="newp"
      data-av-popover=""
      onKeyDown={(e) => { if (e.key === 'Escape') boxFocused.current = true }}
    >
      {step === 'choose' && <Choose onPick={setStep} onClose={close} />}
      {step === 'new' && <NewNote onBack={() => setStep('choose')} onDone={close} />}
      {step === 'existing' && <ExistingNote projects={projects} onBack={() => setStep('choose')} onDone={close} />}
    </div>
  )
}

/** The two ways: arrows between them, Enter takes one, Escape closes. */
function Choose({ onPick, onClose }: { onPick: (step: Step) => void; onClose: () => void }) {
  const t = useT()
  const s = t.brain.agents.newProject
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
  }
  return (
    <div className="av-newp-ways" role="menu" aria-label={s.hint} onKeyDown={onKeyDown} {...OWN_KEYS_PROPS}>
      <div className="av-newp-head"><Plus size={13} aria-hidden />{s.button}</div>
      <button type="button" role="menuitem" className="av-newp-way" autoFocus onClick={() => onPick('new')}>
        <FilePlus2 size={14} aria-hidden />
        <span><b>{s.newNote}</b><small>{s.newNoteHint}</small></span>
      </button>
      <button type="button" role="menuitem" className="av-newp-way" onClick={() => onPick('existing')}>
        <FileSearch size={14} aria-hidden />
        <span><b>{s.existing}</b><small>{s.existingHint}</small></span>
      </button>
    </div>
  )
}

/** The name of the new note; Enter makes it. */
function NewNote({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const t = useT()
  const s = t.brain.agents.newProject
  const pinProject = useAgentsViewStore((st) => st.pinProject)
  const focusProject = useAgentsViewStore((st) => st.focusProject)
  const setAdding = useAgentsViewStore((st) => st.setAdding)
  const setNotice = useAgentsViewStore((st) => st.setNotice)
  const scene = useAgentsScene()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  const create = async () => {
    const title = name.replace(/\s+/g, ' ').trim()
    if (!title || busy) return
    setBusy(true)
    try {
      const note = await useNotesStore.getState().createPopulatedNote({
        title,
        sections: [
          { id: nanoid(6), name: s.tasks, content: '' },
          { id: nanoid(6), name: s.notes, content: '' },
        ],
        activate: false,
      })
      pinProject(note.id)
      focusProject(note.id)
      setAdding({ noteId: note.id, sectionId: note.sections[0].id })
      onDone()
      setTimeout(() => scene.current?.fireWave(note.id), NEW_NODE_WAVE_MS)
    } catch (err) {
      console.error('Agents view: failed to create the project note:', err)
      setNotice({ text: s.failed, tone: 'warn' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="av-newp-form"
      onSubmit={(e) => {
        e.preventDefault()
        void create()
      }}
    >
      <label className="av-newp-field">
        <FilePlus2 size={13} aria-hidden />
        <input
          className="av-newp-in"
          value={name}
          placeholder={s.placeholder}
          aria-label={s.placeholder}
          autoComplete="off"
          autoFocus
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Escape') {
              e.preventDefault()
              onBack()
            }
          }}
          {...OWN_KEYS_PROPS}
        />
      </label>
      <p className="av-newp-note">{s.folderLater}</p>
    </form>
  )
}

/**
 * The search over the notes that can become a project. The field keeps the
 * focus; ↑/↓ move the active row, Enter takes it.
 */
function ExistingNote({ projects, onBack, onDone }: { projects: readonly AgentViewProject[]; onBack: () => void; onDone: () => void }) {
  const t = useT()
  const s = t.brain.agents.newProject
  const notes = useNotesStore((st) => st.notes)
  const pickFolder = useAgentTasksStore((st) => st.pickFolder)
  const focusProject = useAgentsViewStore((st) => st.focusProject)
  const scene = useAgentsScene()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [picking, setPicking] = useState<string | null>(null)
  const [missed, setMissed] = useState<string | null>(null)

  // The notes the view can show that are not projects yet, the most recently edited first.
  const candidates = useMemo(() => {
    const taken = new Set(projects.map((p) => p.noteId))
    return notes
      .filter((n) => agentViewNoteEligible(n) && !taken.has(n.id))
      .sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')))
  }, [notes, projects])
  const matches = useMemo(() => {
    const q = normalize(query.trim())
    return (q ? candidates.filter((n) => normalize(n.title).includes(q)) : candidates).slice(0, MAX_MATCHES)
  }, [candidates, query])
  const at = Math.min(active, Math.max(0, matches.length - 1))

  const choose = async (noteId: string, title: string) => {
    if (picking) return
    setPicking(title)
    setMissed(null)
    try {
      await pickFolder(noteId)
      if (useAgentTasksStore.getState().folders[noteId]?.folder) {
        focusProject(noteId)
        onDone()
        scene.current?.fireWave(noteId)
        return
      }
      setMissed(title)
    } catch (err) {
      console.error('Agents view: failed to choose the project folder:', err)
      setMissed(title)
    } finally {
      setPicking(null)
    }
  }

  const name = (title: string) => title.trim() || t.common.untitled
  return (
    <div className="av-newp-form">
      <label className="av-newp-field">
        <Search size={13} aria-hidden />
        <input
          className="av-newp-in"
          value={query}
          placeholder={s.search}
          aria-label={s.search}
          aria-controls="av-newp-list"
          aria-activedescendant={matches[at] ? `av-newp-o-${matches[at].id}` : undefined}
          autoComplete="off"
          autoFocus
          disabled={picking !== null}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
          }}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Escape') {
              e.preventDefault()
              onBack()
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (matches.length > 0) setActive((at + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length)
            } else if (e.key === 'Enter') {
              e.preventDefault()
              const note = matches[at]
              if (note) void choose(note.id, name(note.title))
            }
          }}
          {...OWN_KEYS_PROPS}
        />
      </label>
      {picking !== null ? (
        <p className="av-newp-note" role="status">{tf(s.picking, { note: picking })}</p>
      ) : (
        <>
          {missed !== null && <p className="av-newp-note is-warn" role="status">{tf(s.noFolder, { note: missed })}</p>}
          <ul id="av-newp-list" className="av-newp-list" role="listbox" aria-label={s.search}>
            {matches.length === 0 && <li className="av-newp-none">{s.noMatches}</li>}
            {matches.map((note, i) => (
              <NoteOption
                key={note.id}
                id={`av-newp-o-${note.id}`}
                title={name(note.title)}
                group={note.group}
                active={i === at}
                onHover={() => setActive(i)}
                onPick={() => { void choose(note.id, name(note.title)) }}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function NoteOption({ id, title, group, active, onHover, onPick }: {
  id: string
  title: string
  group: string | undefined
  active: boolean
  onHover: () => void
  onPick: () => void
}) {
  const color = useProjectColor(group)
  return (
    <li
      id={id}
      role="option"
      aria-selected={active}
      className={`av-newp-opt${active ? ' is-active' : ''}`}
      style={projectColorStyle(color)}
      title={title}
      onMouseEnter={onHover}
      // The field keeps the focus (its arrows go on working).
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPick}
    >
      <span className="av-tab" aria-hidden />
      <span className="av-newp-opt-t">{title}</span>
    </li>
  )
}
