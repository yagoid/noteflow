import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Plus, QrCode, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import { useT } from '../../i18n/useT'
import { tf } from '../../i18n/format'
import { formatDate } from '../../i18n/formatDate'
import { OWN_KEYS_PROPS } from '../../lib/keyScope'
import { useAgentRemoteStore } from '../../stores/agentRemoteStore'
import { useAgentTasksStore } from '../../stores/agentTasksStore'
import { NESTED_ROW, NotesRow } from './notesRows'
import { TONE_TEXT } from './statusTone'
import { SettingsSegmented, SettingsToggle, settingsButtonClass } from './ui'

// Settings → AI → Agent tasks, "Run on another computer" (electron/agentRemote.ts):
//   - AgentRemoteHostRows: this computer as a HOST — other devices ask it to run tasks and it
//     opens them in a terminal here, with nobody at the keyboard. Only where Run in a terminal
//     is possible (not the Microsoft Store build). Its pairs' secrets never reach the page: the
//     code of a new pair is shown once, in PairDeviceDialog, and then it is gone.
//   - AgentRemoteRequesterRows: the computers this one can ask (settings.json → remoteHosts,
//     the list the CLI's `devices pair` writes too). Asking launches nothing here: it is shown
//     wherever the agent-tasks feature is on, the Store build included.

const SMALL_BUTTON = `flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono flex-shrink-0 ${settingsButtonClass}`
const FIELD = 'bg-surface-2 border border-border rounded-lg px-2 py-1 text-[11px] font-mono text-text outline-none focus:border-text/30 transition-colors'
/** A quiet text action at the end of a list item ("Remove"). */
const ITEM_ACTION = 'text-[11px] font-mono text-text-muted hover:text-text underline-offset-2 hover:underline flex-shrink-0'

export function AgentRemoteHostRows() {
  const t = useT()
  const a = t.settings.ai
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

  const commitName = () => {
    if (nameDraft === null) return
    const next = nameDraft.trim()
    setNameDraft(null)
    if (next !== info?.name) void setHost({ name: next })
  }

  return (
    <>
      <NotesRow nested label={a.agentRemote} description={a.agentRemoteHint}>
        <SettingsToggle
          on={on}
          disabled={!loaded}
          title={on ? a.agentRemoteDisable : a.agentRemoteEnable}
          onToggle={() => void setHost({ enabled: !on })}
        />
      </NotesRow>

      {on && info && (
        <>
          <NotesRow nested label={a.agentRemoteName} description={a.agentRemoteNameHint}>
            <input
              type="text"
              spellCheck={false}
              maxLength={40}
              aria-label={a.agentRemoteName}
              value={nameDraft ?? info.name}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
              className={`w-[150px] ${FIELD}`}
            />
          </NotesRow>

          <NotesRow nested label={a.agentRemotePermissions} description={info.permissions === 'all' ? a.agentRemoteAllHint : a.agentRemoteEditsHint}>
            <SettingsSegmented
              label={a.agentRemotePermissions}
              options={[
                { value: 'edits', label: a.agentRemoteEdits },
                { value: 'all', label: a.agentRemoteAll },
              ]}
              value={info.permissions}
              onChange={(permissions) => void setHost({ permissions })}
            />
          </NotesRow>

          <div className={`grid items-start ${NESTED_ROW}`}>
            <span className="text-xs font-mono font-medium text-text pt-0.5">{a.agentRemotePaired}</span>
            <div className="min-w-0 col-span-2 flex flex-col gap-1.5">
              {info.pairs.length === 0 ? (
                <p className="text-[11px] font-mono text-text-muted leading-relaxed">{a.agentRemotePairedNone}</p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {info.pairs.map((p) => (
                    <li key={p.id} className="flex items-baseline gap-2 min-w-0">
                      <span className="min-w-0 truncate text-[11px] font-mono text-text">{p.label}</span>
                      {p.createdAt && (
                        <span className="text-[11px] font-mono text-text-muted/80 flex-shrink-0">
                          {tf(a.agentRemotePairedOn, { date: formatDate(Date.parse(p.createdAt), t.editor.agentTask.dayFormat) })}
                        </span>
                      )}
                      <span className="flex-1" />
                      <button type="button" className={ITEM_ACTION} title={tf(a.agentRemoteRemoveHint, { device: p.label })} onClick={() => void unpair(p.id)}>
                        {a.agentRemoteRemove}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div>
                <button type="button" className={SMALL_BUTTON} onClick={() => setPairing(true)}>
                  <QrCode size={11} aria-hidden />
                  {a.agentRemotePair}
                </button>
              </div>
              <p className="text-[11px] font-mono text-text-muted/80 leading-relaxed">{a.agentRemoteNote}</p>
            </div>
          </div>
        </>
      )}

      {pairing && <PairDeviceDialog onClose={() => setPairing(false)} />}
    </>
  )
}

export function AgentRemoteRequesterRows() {
  const t = useT()
  const a = t.settings.ai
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
    <div className={`grid items-start ${NESTED_ROW}`}>
      <span className="text-xs font-mono font-medium text-text pt-0.5">{a.agentRemoteHosts}</span>
      <div className="min-w-0 col-span-2 flex flex-col gap-1.5">
        <p className="text-[11px] font-mono text-text-muted leading-relaxed">{a.agentRemoteHostsHint}</p>
        {hosts.length === 0 ? (
          <p className="text-[11px] font-mono text-text-muted/80">{a.agentRemoteHostsNone}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {hosts.map((h) => (
              <li key={h.hostId} className="flex items-baseline gap-2 min-w-0">
                <span className="min-w-0 truncate text-[11px] font-mono text-text">{h.name}</span>
                <span className="text-[11px] font-mono text-text-muted/60 flex-shrink-0">{h.hostId.slice(0, 6)}</span>
                <span className="flex-1" />
                <button type="button" className={ITEM_ACTION} title={tf(a.agentRemoteHostRemoveHint, { host: h.name })} onClick={() => void removeHost(h.hostId)}>
                  {a.agentRemoteRemove}
                </button>
              </li>
            ))}
          </ul>
        )}
        {draft === null ? (
          <div>
            <button type="button" className={SMALL_BUTTON} onClick={() => { setDraft(''); setInvalid(null) }}>
              <Plus size={11} aria-hidden />
              {a.agentRemoteAddHost}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <p className="text-[11px] font-mono text-text-muted leading-relaxed">{a.agentRemoteAddHostHint}</p>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                spellCheck={false}
                autoComplete="off"
                autoFocus
                maxLength={400}
                aria-label={a.agentRemoteAddHost}
                aria-invalid={invalid !== null}
                placeholder={a.agentRemoteAddHostPlaceholder}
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
                {a.agentRemoteAddHostAdd}
              </button>
              <button type="button" className={SMALL_BUTTON} aria-label={t.common.cancel} title={t.common.cancel} onClick={() => setDraft(null)}>
                <X size={11} aria-hidden />
              </button>
            </div>
            {invalid && (
              <p className={`text-[11px] font-mono leading-relaxed ${TONE_TEXT.warn}`} role="status">
                {invalid === 'own_computer' ? a.agentRemoteAddHostOwn : a.agentRemoteAddHostInvalid}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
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
 * once it is shown, only Done (or the ×). Main asks for a native confirmation before it makes the code.
 *
 * Escape is taken on the WINDOW, in the capture phase, while the dialog is open: wherever the
 * focus is — on <body> after a press outside — it never reaches Settings' own Escape (which
 * would close Settings and this dialog with it, the code lost). A press outside keeps the focus
 * in the dialog.
 */
export function PairDeviceDialog({ onClose }: { onClose: () => void }) {
  const t = useT()
  const a = t.settings.ai
  const pair = useAgentRemoteStore((s) => s.pair)
  const [label, setLabel] = useState(a.agentRemotePairLabelDefault)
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
        aria-label={a.agentRemotePair}
        className="w-[340px] bg-surface-1 border border-border rounded-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        {...OWN_KEYS_PROPS}
      >
        <div className="flex items-center gap-2.5 px-4 pt-4 pb-3 border-b border-border">
          <span className="text-sm font-mono font-semibold text-text flex-1">{a.agentRemotePair}</span>
          <button type="button" className="text-text-muted hover:text-text" aria-label={t.common.close} title={t.common.close} onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        {code === null ? (
          <div className="px-4 py-3 flex flex-col gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-mono font-medium text-text">{a.agentRemotePairLabel}</span>
              <input
                type="text"
                spellCheck={false}
                maxLength={40}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void create() }}
                className={FIELD}
              />
              <span className="text-[11px] font-mono text-text-muted leading-relaxed">{a.agentRemotePairLabelHint}</span>
            </label>
            {failed && <p className={`text-[11px] font-mono ${TONE_TEXT.warn}`} role="status">{a.agentRemotePairFailed}</p>}
            <div className="flex justify-end pt-1">
              <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => void create()}>
                <QrCode size={11} aria-hidden />
                {a.agentRemotePairCreate}
              </button>
            </div>
          </div>
        ) : (
          <div className="px-4 py-3 flex flex-col gap-2.5">
            <p className="text-[11px] font-mono text-text-muted leading-relaxed">{a.agentRemotePairScan}</p>
            {qr && (
              // Black on white whatever the theme: a scanner needs the contrast (and the quiet zone).
              <svg
                viewBox={`-4 -4 ${qr.size + 8} ${qr.size + 8}`}
                className="self-center w-48 h-48 rounded-md"
                shapeRendering="crispEdges"
                role="img"
                aria-label={a.agentRemotePairCode}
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
                <span aria-live="polite">{copied ? a.agentRemotePairCopied : a.agentRemotePairCopy}</span>
              </button>
            </div>
            <p className="text-[11px] font-mono text-text-muted/80 leading-relaxed">{a.agentRemotePairOnce}</p>
            <div className="flex justify-end">
              <button type="button" className={SMALL_BUTTON} onClick={onClose}>{a.agentRemotePairDone}</button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
