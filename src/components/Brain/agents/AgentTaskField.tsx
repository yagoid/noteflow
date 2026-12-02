import { forwardRef, useState } from 'react'
import { useT } from '../../../i18n/useT'
import { tf } from '../../../i18n/format'
import { OWN_KEYS_PROPS } from '../../../lib/keyScope'
import { RUN_MOD } from './useAddAgentTask'

// Writing a new task (SPEC § 7 "Alta de tarea"), the same in the prompt, in the
// in-place "+ task in <section>" and from the + of a section of the ganglion:
// Enter puts it in the queue at the end of the section, Ctrl/⌘+Enter puts it
// there and runs it, Shift+Enter is a new line — the first line is the title,
// the rest its brief. The field grows with the text (CSS `field-sizing`) up to
// about eight lines. What it writes is the caller's (useAddAgentTask).

interface AgentTaskFieldProps {
  className?: string
  placeholder: string
  ariaLabel: string
  /** Writes the task; resolves to whether it was written (the field empties then and stays for the next one). */
  onSubmit: (text: string, run: boolean) => Promise<boolean>
  /** Escape, or the field left empty: the in-place field closes. */
  onDone?: () => void
}

/** The text field of a new task: its keys (Enter, Ctrl/⌘+Enter, Shift+Enter, Escape) and its value. */
export const AgentTaskField = forwardRef<HTMLTextAreaElement, AgentTaskFieldProps>(function AgentTaskField(
  { className, placeholder, ariaLabel, onSubmit, onDone },
  ref,
) {
  const t = useT()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (run: boolean) => {
    if (busy || !value.trim()) return
    setBusy(true)
    try {
      if (await onSubmit(value, run)) setValue('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <textarea
      ref={ref}
      className={className}
      rows={1}
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      title={tf(t.brain.agents.add.keysHint, { mod: RUN_MOD })}
      aria-busy={busy || undefined}
      spellCheck
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        // Its keys are its own: nothing of the view (`/`, Alt+arrows) nor of the brain acts on them.
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          onDone?.()
          return
        }
        if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
        e.preventDefault()
        void submit(e.ctrlKey || e.metaKey)
      }}
      onBlur={() => { if (!value.trim()) onDone?.() }}
      {...OWN_KEYS_PROPS}
    />
  )
})
