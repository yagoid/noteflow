import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useT } from '../../i18n/useT'
import { settingsButtonClass } from '../Settings/ui'
import { FIELD_INPUT } from './ui'

export const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage'
type ChatGptAccount = Awaited<ReturnType<typeof window.noteflow.aiChatGptAccounts>>[number]

export function SubscriptionConnection({ id, linked, revision, onChanged }: {
  id: string; linked: boolean; revision?: number; onChanged: (models: string[]) => Promise<void>
}) {
  const t = useT()
  const s = t.aiPanel.provider.subscription
  const [accounts, setAccounts] = useState<ChatGptAccount[]>([])
  const [selection, select] = useState('')
  const [busy, setBusy] = useState(false)
  // A sign-in that waits for the user in the browser (ChatGPT) or on GitHub (Copilot) can be
  // cancelled; 'sent' once pressed. Main marks the result `cancelled` only if it really aborted it.
  const [cancel, setCancel] = useState<'off' | 'ready' | 'sent'>('off')
  const [error, setError] = useState('')
  const [welcome, showWelcome] = useState(false)
  const isChatGpt = id === 'chatgpt'
  const active = accounts.find(a => a.active)
  useEffect(() => {
    if (!isChatGpt) return
    let cancelled = false
    void window.noteflow.aiChatGptAccounts().then(list => {
      if (cancelled) return
      setAccounts(list)
      select(list.find(a => a.active)?.id ?? '')
    }).catch(() => { if (!cancelled) setError(t.aiPanel.provider.error) })
    return () => { cancelled = true }
  }, [isChatGpt, linked, revision, t.aiPanel.provider.error])

  const update = async (connect: boolean) => {
    setBusy(true)
    setError('')
    setCancel(connect && (isChatGpt || id === 'copilot') ? 'ready' : 'off')
    try {
      const res = await window.noteflow.aiLlmLinkSubscription(id, connect, isChatGpt ? selection || null : undefined)
      if (!res.ok && !res.cancelled) setError(res.error || t.aiPanel.provider.error)
      if (isChatGpt) {
        const list = await window.noteflow.aiChatGptAccounts()
        setAccounts(list)
        select(list.find(a => a.active)?.id ?? '')
        if (connect && res.ok) {
          try {
            if (!localStorage.getItem('noteflow.chatgpt.welcomeSeen')) {
              showWelcome(true)
              localStorage.setItem('noteflow.chatgpt.welcomeSeen', '1')
            }
          } catch { showWelcome(true) }
        } else showWelcome(false)
      }
      await onChanged(res.models ?? [])
    } catch { setError(t.aiPanel.provider.error) }
    finally {
      setBusy(false)
      setCancel('off')
    }
  }
  const cancelSignIn = () => {
    setCancel('sent')
    // Too late (the sign-in already finished): hide Cancel and let the connection end as it will.
    void window.noteflow.aiLlmCancelSubscriptionLink(id)
      .then(aborted => { if (!aborted) setCancel('off') }, () => setCancel('off'))
  }
  const connect = !linked || (isChatGpt && selection !== active?.id)
  return (
    <div className="flex flex-col items-start gap-1.5 text-[11px] leading-relaxed text-text-muted">
      {isChatGpt ? (
        <>
          {accounts.length > 0 && <select aria-label={s.account} value={selection} disabled={busy}
            className={`${FIELD_INPUT} py-1.5 text-[12px] max-w-full`} onChange={e => select(e.target.value)}>
            {accounts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
            <option value="">{s.addAccount}</option>
          </select>}
          <span>{linked ? s.chatGptLinked : s.chatGptHint} {linked &&
            <button type="button" className="underline hover:text-text" onClick={() => void window.noteflow.openUrl(CHATGPT_USAGE_URL)}>{s.usage}</button>}
          </span>
        </>
      ) : linked ? <span>{s.providerLinked}</span> : id === 'copilot' ? <span>{s.copilotHint}</span> : (
        <p>{s.claudeHint}{' '}
          <code className="select-all text-text">claude auth login</code>
        </p>
      )}
      <div className="flex items-center gap-2">
        <button type="button" disabled={busy} onClick={() => void update(connect)}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md ${settingsButtonClass}`}>
          {busy && <Loader2 size={12} className="animate-spin" />}
          {busy ? s.working : connect ? isChatGpt ? s.continueChatGpt : id === 'copilot' ? s.continueGitHub : s.linkSession : s.disconnect}
        </button>
        {busy && cancel !== 'off' && <button type="button" disabled={cancel === 'sent'} onClick={cancelSignIn}
          className="px-1 py-1 hover:text-text disabled:opacity-40 disabled:cursor-not-allowed">
          {t.common.cancel}
        </button>}
      </div>
      {error && <span role="alert" className="text-red break-words">{error}</span>}
      {welcome && linked && <div role="status" className="flex flex-col items-start gap-1">
        <p className="text-text">{s.welcome}</p>
        <button type="button" className="underline hover:text-text" onClick={() => showWelcome(false)}>{s.gotIt}</button>
      </div>}
    </div>
  )
}
