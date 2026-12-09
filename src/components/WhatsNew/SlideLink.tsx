import { ArrowUpRight } from 'lucide-react'
import { useT } from '../../i18n/useT'
import type { SlideLinkRef } from './whatsNewSlides'

// A link out of the app under a slide's text (`link` in whatsNewSlides.ts), e.g. the
// Google Play page of the mobile app. It is secondary to the tour's Next button, so no
// box and no fill: one line of text in the slide colour (colour = "this does
// something") with the host it goes to beside it, muted, so it is clear it leaves the
// app. A <button>, not an <a>: the tour's Tab trap and its Enter rule (Enter on a
// focused button other than the main one acts natively) cover buttons, and the URL
// opens through app:open-url (shell.openExternal in main, https only).
// Visual language: index.css § "What's new" tour.

export function SlideLink({ link }: { link: SlideLinkRef }) {
  const t = useT()
  const label = t.whatsNew.links[link.id]
  const host = new URL(link.url).hostname

  return (
    <div className="wn-link-row font-mono">
      <button
        type="button"
        className="wn-link"
        onClick={() => { void window.noteflow.openUrl(link.url) }}
        title={link.url}
      >
        <span className="wn-link-label">{label}</span>
        <ArrowUpRight size={14} className="wn-link-arrow" aria-hidden />
      </button>
      <span className="wn-link-host" aria-hidden>{host}</span>
    </div>
  )
}
