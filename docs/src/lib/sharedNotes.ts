// The web's own switch for shared notes. Closed, the site says nothing of them except /share, the
// page an invite link opens, which then says they are not out yet. Merging to main deploys the
// site, so the switch is separate from the app's and the server's. What has to be true before
// opening it: `.agents/context/web.md` § "Notas compartidas".
const OPEN = false;

/** WEB_SHARED_NOTES=1 previews the open site in a local build; the deploy workflow never sets it. */
export const sharedNotesOpen: boolean = OPEN || process.env.WEB_SHARED_NOTES === '1';

/** getStaticPaths of the gated route files (src/pages/{,es/}shared-notes/[...path].astro). */
export function sharedNotesPaths() {
  return sharedNotesOpen ? [{ params: { path: undefined } }] : [];
}
