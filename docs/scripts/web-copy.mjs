// How the web makes a copy of one of the app's pure modules (shared by brain-sync.mjs and
// notes-sync.mjs, and through them by the app's tests that check the copies are current).
//
// A copy is the app's module with a "GENERATED" header and its relative imports pointed at the
// web-side names; nothing else changes. A module that imports a package, imports dynamically or
// requires anything is refused: the copies must stay pure, self-contained TypeScript.

/** CRLF → LF (a checkout with core.autocrlf must not count as a difference). */
export const lf = (s) => s.replace(/\r\n/g, '\n')

/**
 * The web copy of the app module `from` whose source is `src`.
 * `imports` maps each relative import the module may have to its web-side specifier;
 * `header` is prepended as is; `where` names the mapping table in the error messages.
 */
export function rewriteCopy(from, src, { imports, header, where }) {
  const body = lf(src)
  if (/\bimport\s*\(/.test(body) || /\brequire\s*\(/.test(body)) {
    throw new Error(`${from}: dynamic import() or require() — the copies must stay pure`)
  }
  const rewritten = body.replace(/(\bfrom\s+)(['"])([^'"]+)\2/g, (_match, kw, quote, spec) => {
    if (!spec.startsWith('.')) throw new Error(`${from}: unexpected package import '${spec}' (the copies must stay pure)`)
    const mapped = imports[spec]
    if (!mapped) throw new Error(`${from}: no web mapping for import '${spec}' (add it to ${where})`)
    return `${kw}${quote}${mapped}${quote}`
  })
  // a side-effect import (`import './x'`) has no `from`: refuse it too
  if (/^\s*import\s+['"]/m.test(rewritten)) throw new Error(`${from}: side-effect import — the copies must stay pure`)
  return header + rewritten
}
