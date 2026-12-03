import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, QrCode, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import { useT } from '../../i18n/useT'
import { tf } from '../../i18n/format'
import { formatDate } from '../../i18n/formatDate'
import { OWN_KEYS_PROPS } from '../../lib/keyScope'
import { useAgentRemoteStore } from '../../stores/agentRemoteStore'
import { useAgentTasksStore } from '../../stores/agentTasksStore'
import type { AgentRemoteAgent } from '../../types'
import { AGENT_FIELD as FIELD, AgentNote } from './agentRows'
import { TONE_TEXT } from './statusTone'
import { SettingsRow, SettingsSegmented, SettingsToggle, StatusBadge, settingsButtonClass } from './ui'

// Settings → Agent tasks → the "Other computers" list, "Run on another computer" (electron/agentRemote.ts).
// Rows of a SettingsListSection (text only, no icons — AgentsPanel.tsx):
//   - AgentRemoteHostRows: this computer as a HOST — other devices ask it to run tasks and it
//     opens them in a terminal here, with nobody at the keyboard. Only where Run in a terminal
//     is possible (not the Microsoft Store build). While its switch is on, its options follow
//     as rows of the same list. Its pairs' secrets never reach the page: the code of a new pair is
//     shown once, in PairDeviceDialog, and then it is gone. Its Agent select
//     chooses what requests run with: "Same as Run with (<what that runs>)" — the default — or a
//     terminal agent that runs unattended. Under it, main's runner says, in the warning colour,
//     why they won't run, or — "Same as" a desktop app — that its agent's CLI runs instead.
//   - AgentRemoteRequesterRow: the computers this one can ask (settings.json → remoteHosts,
//     the list the CLI's `devices pair` writes too). Asking launches nothing here: it is shown
//     wherever the agent-tasks feature is on, the Store build included.
// Turning the host on, choosing Everything and pairing are confirmed by main in its own window.

/** The agents remote requests can run with: "Run with"'s, or a terminal agent that runs unattended (never a command, a link or an app). */
const REMOTE_AGENTS: readonly AgentRemoteAgent[] = ['same', 'claude', 'codex', 'gemini', 'opencode']

const SMALL_BUTTON = `flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono flex-shrink-0 ${settingsButtonClass}`
/** A quiet text action at the end of a list item ("Remove"). */
const ITEM_ACTION = 'text-[11px] font-mono text-text-muted hover:text-text underline-offset-2 hover:underline flex-shrink-0'

export function AgentRemoteHostRows() {
  const t = useT()
  const a = t.settings.agents
  const terminal = useAgentTasksStore((s) => s.runTerminal)
  const loaded = useAgentRemoteStore((s) => s.loaded)
  const info = useAgentRemoteStore((s) => s.info)
  const ensureLoaded = useAgentRemoteStore((s) => s.ensureLoaded)
  const setHost = useAgentRemoteStore((s) => s.setHost)
  const unpair = useAgentRemoteStore((s) => s.unpair)
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const [pairing, setPairing] = useState(false)

  useEffect(() => { void ensureLoaded() }, [ensureLoaded])

  if (terminal !== true) return null
  const on = info?.enabled === true
  // What requests run with (main decides it: the agent chosen, or "Run with" — a desktop app → its agent's CLI).
  const runner = info?.runner
  // The select already names the agent: a note only says why it is not the app of "Run with".
  const runnerNote = runner?.supported && runner.fromApp && runner.agent
    ? tf(a.remoteRunsWithApp, { agent: a.runChoices[`terminal:${runner.agent}`] })
    : undefined
  const runnerWarning = !runner || runner.supported ? undefined
    : runner.issue === 'custom_url' ? a.remoteCannotRunUrl
    : runner.issue === 'needs_all' ? a.remoteCannotRunEdits
    : a.remoteCannotRunCommand
  // What "Same as Run with" stands for: its agent (a desktop app → its agent's CLI), or the custom link.
  const sameAs = info ? (info.runWith ? a.runChoices[`terminal:${info.runWith}`] : a.runChoices['custom-url']) : ''

  const commitName = () => {
    if (nameDraft === null) return
    const next = nameDraft.trim()
    setNameDraft(null)
    if (next !== info?.name) void setHost({ name: next })
  }

  return (
    <>
      <SettingsRow
        title={a.remote}
        badge={on ? <StatusBadge tone="ok" dot>{a.remoteOn}</StatusBadge> : undefined}
        description={on ? a.remoteDescOn : a.remoteHint}
        action={
          <SettingsToggle
            on={on}
            disabled={!loaded}
            title={on ? a.remoteDisable : a.remoteEnable}
            onToggle={() => void setHost({ enabled: !on })}
          />
        }
      />

      {on && info && (
        <>
          <SettingsRow
            title={a.remoteName}
            description={a.remoteNameHint}
            action={
              <input
                type="text"
                spellCheck={false}
                maxLength={40}
                aria-label={a.remoteName}
                value={nameDraft ?? info.name}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={commitName}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
                className={`w-[150px] ${FIELD}`}
              />
            }
          />

          <SettingsRow
            title={a.remoteAgent}
            description={a.remoteAgentHint}
            action={
              <select
                aria-label={a.remoteAgent}
                value={info.agent}
                onChange={(e) => {
                  const agent = REMOTE_AGENTS.find((v) => v === e.target.value)
                  if (agent) void setHost({ agent })
                }}
                className={`max-w-[260px] ${FIELD}`}
              >
                {REMOTE_AGENTS.map((v) => (
                  <option key={v} value={v}>
                    {v === 'same' ? tf(a.remoteAgentSame, { agent: sameAs }) : a.runChoices[`terminal:${v}`]}
                  </option>
                ))}
              </select>
            }
          >
            {(runnerWarning || runnerNote) && (
              <>
                {runnerWarning && <AgentNote warn>{runnerWarning}</AgentNote>}
                {runnerNote && <AgentNote>{runnerNote}</AgentNote>}
              </>
            )}
          </SettingsRow>

          <SettingsRow
            title={a.remotePermissions}
            // The chosen option's description; Everything's in the warning colour (nobody is asked).
            description={info.permissions === 'all' ? <span className={TONE_TEXT.warn}>{a.remoteAllHint}</span> : a.remoteEditsHint}
            action={
              <SettingsSegmented
                label={a.remotePermissions}
                options={[
                  { value: 'edits', label: a.remoteEdits },
                  { value: 'all', label: a.remoteAll },
                ]}
                value={info.permissions}
                onChange={(permissions) => void setHost({ permissions })}
              />
            }
          />

          <SettingsRow
            title={a.remotePaired}
            description={
              info.pairs.length === 0 ? (
                a.remotePairedNone
              ) : (
                <ul className="mt-0.5 flex flex-col gap-0.5">
                  {info.pairs.map((p) => (
                    <li key={p.id} className="flex items-baseline gap-2 min-w-0">
                      <span className="min-w-0 truncate text-text">{p.label}</span>
                      {p.createdAt && (
                        <span className="flex-shrink-0">
                          {tf(a.remotePairedOn, { date: formatDate(Date.parse(p.createdAt), t.editor.agentTask.dayFormat) })}
                        </span>
                      )}
                      <button type="button" className={ITEM_ACTION} title={tf(a.remoteRemoveHint, { device: p.label })} onClick={() => void unpair(p.id)}>
                        {a.remoteRemove}
                      </button>
                    </li>
                  ))}
                </ul>
              )
            }
            action={
              <button type="button" className={SMALL_BUTTON} onClick={() => setPairing(true)}>
                {a.remotePair}
              </button>
            }
          />
        </>
      )}

      {pairing && <PairDeviceDialog onClose={() => setPairing(false)} />}
    </>
  )
}

export function AgentRemoteRequesterRow() {
  const t = useT()
  const a = t.settings.agents
  const hosts = useAgentRemoteStore((s) => s.hosts)
  const ensureLoaded = useAgentRemoteStore((s) => s.ensureLoaded)
  const addHost = useAgentRemoteStore((s) => s.addHost)
  const removeHost = useAgentRemoteStore((s) => s.removeHost)
  // The code being pasted: null while the field is closed.
  const [draft, setDraft] = useState<string | null>(null)
  // Why the code pasted was not taken.
  const [invalid, setInvalid] = useState<'invalid_code' | 'own_computer' | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => { void ensureLoaded() }, [ensureLoaded])

  const add = async () => {
    if (draft === null || !draft.trim() || busy) return
    setBusy(true)
    try {
      const refused = await addHost(draft.trim())
      setInvalid(refused)
      if (!refused) setDraft(null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsRow
      title={a.remoteHosts}
      description={
        hosts.length === 0 ? (
          a.remoteHostsNone
        ) : (
          <>
            <ul className="mt-0.5 flex flex-col gap-0.5">
              {hosts.map((h) => (
                <li key={h.hostId} className="flex items-baseline gap-2 min-w-0">
                  <span className="min-w-0 truncate text-text">{h.name}</span>
                  <span className="text-text-muted/60 flex-shrink-0">{h.hostId.slice(0, 6)}</span>
                  <button type="button" className={ITEM_ACTION} title={tf(a.remoteHostRemoveHint, { host: h.name })} onClick={() => void removeHost(h.hostId)}>
                    {a.remoteRemove}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-0.5">{a.remoteHostsHint}</p>
          </>
        )
      }
      action={
        draft === null ? (
          <button type="button" className={SMALL_BUTTON} onClick={() => { setDraft(''); setInvalid(null) }}>
            {a.remoteAddHost}
          </button>
        ) : undefined
      }
    >
      {draft !== null && (
        <div className="flex flex-col gap-1.5">
          <p className="text-[11px] font-mono text-text-muted leading-relaxed">{a.remoteAddHostHint}</p>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              spellCheck={false}
              autoComplete="off"
              autoFocus
              maxLength={400}
              aria-label={a.remoteAddHost}
              aria-invalid={invalid !== null}
              placeholder={a.remoteAddHostPlaceholder}
              value={draft}
              onChange={(e) => { setDraft(e.target.value); setInvalid(null) }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void add()
                if (e.key === 'Escape') { e.stopPropagation(); setDraft(null) }
              }}
              {...OWN_KEYS_PROPS}
              className={`min-w-0 flex-1 ${FIELD} ${invalid ? 'border-yellow-400/70' : ''}`}
            />
            <button type="button" className={SMALL_BUTTON} disabled={busy || !draft.trim()} onClick={() => void add()}>
              {a.remoteAddHostAdd}
            </button>
            <button type="button" className={SMALL_BUTTON} aria-label={t.common.cancel} title={t.common.cancel} onClick={() => setDraft(null)}>
              <X size={11} aria-hidden />
            </button>
          </div>
          {invalid && (
            <p className={`text-[11px] font-mono leading-relaxed ${TONE_TEXT.warn}`} role="status">
              {invalid === 'own_computer' ? a.remoteAddHostOwn : a.remoteAddHostInvalid}
            </p>
          )}
        </div>
      )}
    </SettingsRow>
  )
}

/** The QR of `text` as one SVG path (one 1×1 square per dark module). */
function qrPath(text: string): { size: number; d: string } {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' })
  const { size } = qr.modules
  let d = ''
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) if (qr.modules.get(row, col)) d += `M${col} ${row}h1v1h-1z`
  }
  return { size, d }
}

/**
 * "Pair a device": a name for it (default "Phone"), then its pairing code — as a QR to scan
 * and as text to copy. Shown ONCE: closing the dialog forgets it (main never gives it again;
 * pairing again makes a new one). Before the code is shown, Escape or a press outside close it;
 * once it is shown, only Done (or the ×). Main asks for confirmation in its own window before it makes the code.
 *
 * Escape is taken on the WINDOW, in the capture phase, while the dialog is open: wherever the
 * focus is — on <body> after a press outside — it never reaches Settings' own Escape (which
 * would close Settings and this dialog with it, the code lost). A press outside keeps the focus
 * in the dialog.
 */
export function PairDeviceDialog({ onClose }: { onClose: () => void }) {
  const t = useT()
  const a = t.settings.agents
  const pair = useAgentRemoteStore((s) => s.pair)
  const [label, setLabel] = useState(a.remotePairLabelDefault)
  const [code, setCode] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  const qr = useMemo(() => (code ? qrPath(code) : null), [code])

  useEffect(() => { dialogRef.current?.querySelector<HTMLElement>('input, button')?.focus() }, [code])
  useEffect(() => {
    if (!copied) return
    const id = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(id)
  }, [copied])

  const create = async () => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      // null: the user said no in main's own dialog — nothing was made, the dialog stays as it was.
      const made = await pair(label.trim())
      if (made) setCode(made)
    } catch (err) {
      console.error('Failed to pair a device:', err)
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const shown = code !== null
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose })
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      // Once the code is shown only Done closes it: it is never shown again.
      if (!shown) onCloseRef.current()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [shown])

  return createPortal(
    // A press outside closes it only before the code is shown: once it is, only Done — the code is never shown again.
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm"
      data-pair-backdrop=""
      // The focus stays in the dialog (a press here would leave it on <body>).
      onMouseDown={(e) => { if (e.target === e.currentTarget) e.preventDefault() }}
      onClick={code === null ? onClose : undefined}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={a.remotePair}
        className="w-[340px] bg-surface-1 border border-border rounded-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        {...OWN_KEYS_PROPS}
      >
        <div className="flex items-center gap-2.5 px-4 pt-4 pb-3 border-b border-border">
          <span className="text-sm font-mono font-semibold text-text flex-1">{a.remotePair}</span>
          <button type="button" className="text-text-muted hover:text-text" aria-label={t.common.close} title={t.common.close} onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        {code === null ? (
          <div className="px-4 py-3 flex flex-col gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-mono font-medium text-text">{a.remotePairLabel}</span>
              <input
                type="text"
                spellCheck={false}
                maxLength={40}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void create() }}
                className={FIELD}
              />
              <span className="text-[11px] font-mono text-text-muted leading-relaxed">{a.remotePairLabelHint}</span>
            </label>
            {failed && <p className={`text-[11px] font-mono ${TONE_TEXT.warn}`} role="status">{a.remotePairFailed}</p>}
            <div className="flex justify-end pt-1">
              <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => void create()}>
                <QrCode size={11} aria-hidden />
                {a.remotePairCreate}
              </button>
            </div>
          </div>
        ) : (
          <div className="px-4 py-3 flex flex-col gap-2.5">
            <p className="text-[11px] font-mono text-text-muted leading-relaxed">{a.remotePairScan}</p>
            {qr && (
              // Black on white whatever the theme: a scanner needs the contrast (and the quiet zone).
              <svg
                viewBox={`-4 -4 ${qr.size + 8} ${qr.size + 8}`}
                className="self-center w-48 h-48 rounded-md"
                shapeRendering="crispEdges"
                role="img"
                aria-label={a.remotePairCode}
              >
                <rect x={-4} y={-4} width={qr.size + 8} height={qr.size + 8} fill="#ffffff" />
                <path d={qr.d} fill="#000000" />
              </svg>
            )}
            <div className="flex items-start gap-1.5">
              <code className="min-w-0 flex-1 break-all select-all text-[10px] font-mono text-text bg-surface-2 border border-border rounded-md px-2 py-1.5">
                {code}
              </code>
              <button
                type="button"
                className={SMALL_BUTTON}
                onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true), () => undefined)}
              >
                {copied ? <Check size={11} aria-hidden /> : <Copy size={11} aria-hidden />}
                <span aria-live="polite">{copied ? a.remotePairCopied : a.remotePairCopy}</span>
              </button>
            </div>
            <p className="text-[11px] font-mono text-text-muted/80 leading-relaxed">{a.remotePairOnce}</p>
            <div className="flex justify-end">
              <button type="button" className={SMALL_BUTTON} onClick={onClose}>{a.remotePairDone}</button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
