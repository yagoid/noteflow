"use strict";
// The in-app confirmation window (confirmWindow.ts) — its PURE half: the colours it
// takes from the app's theme (checked, so a page cannot make its text unreadable) and
// the HTML it shows. No electron here: covered by tests/electron/confirmWindowLook.test.ts.
//
// The page has no script at all (CSP `default-src 'none'`, styles inline only): the
// texts are baked in, escaped, and the two buttons are wired by the window's own
// preload (confirmPreload.ts), which runs in an isolated world.
Object.defineProperty(exports, "__esModule", { value: true });
exports.CONFIRM_IDS = exports.CONFIRM_FALLBACK_LOOK = void 0;
exports.parseTriplet = parseTriplet;
exports.contrastRatio = contrastRatio;
exports.sanitizeConfirmLook = sanitizeConfirmLook;
exports.tripletHex = tripletHex;
exports.escapeHtml = escapeHtml;
exports.confirmWindowHtml = confirmWindowHtml;
// Mirrors of NoteFlow Dark / NoteFlow Light (src/lib/themes.ts: --bg-1, --border, --text,
// --text-muted): what the window falls back to when the theme can't be read
// or doesn't read well.
exports.CONFIRM_FALLBACK_LOOK = {
    dark: { scheme: 'dark', bg: '16 16 23', line: '45 44 52', ink: '236 234 224', dim: '166 163 154' },
    light: { scheme: 'light', bg: '239 232 216', line: '205 192 168', ink: '42 38 32', dim: '108 102 86' },
};
// The warning colour: Tailwind's yellow as the app's status tones use it (yellow-500 fill
// on dark; yellow-700 on light, the same remap index.css does for light themes).
const WARN = {
    dark: { fill: '234 179 8', on: '28 22 4', text: '250 204 21' },
    light: { fill: '161 98 7', on: '255 255 255', text: '161 98 7' },
};
const TRIPLET = /^(\d{1,3}) (\d{1,3}) (\d{1,3})$/;
/** "r g b" (each 0–255) → [r, g, b], or null. */
function parseTriplet(value) {
    const m = typeof value === 'string' ? TRIPLET.exec(value.trim()) : null;
    if (!m)
        return null;
    const rgb = [Number(m[1]), Number(m[2]), Number(m[3])];
    return rgb.every((c) => c <= 255) ? rgb : null;
}
function luminance([r, g, b]) {
    const lin = (c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
/** WCAG contrast ratio of two colours (1–21). */
function contrastRatio(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}
/**
 * The colours read from the asking window's theme → the look, or the fallback for its
 * scheme (else `fallbackScheme`) when any of them is not a triplet or the text would not
 * read well: text ≥ 4.5:1 and muted text ≥ 3:1 over the background, the border ≥ 1.1:1.
 */
function sanitizeConfirmLook(raw, fallbackScheme) {
    const r = (raw && typeof raw === 'object' ? raw : {});
    const scheme = r.scheme === 'light' || r.scheme === 'dark' ? r.scheme : fallbackScheme;
    const fallback = exports.CONFIRM_FALLBACK_LOOK[scheme];
    const bg = parseTriplet(r.bg);
    const line = parseTriplet(r.line);
    const ink = parseTriplet(r.ink);
    const dim = parseTriplet(r.dim);
    if (!bg || !line || !ink || !dim)
        return fallback;
    if (contrastRatio(ink, bg) < 4.5 || contrastRatio(dim, bg) < 3 || contrastRatio(line, bg) < 1.1)
        return fallback;
    // The scheme has to agree with the background, or the warning colour would not read.
    if ((luminance(bg) > 0.4) !== (scheme === 'light'))
        return fallback;
    const join = (c) => c.join(' ');
    return {
        scheme,
        bg: join(bg),
        line: join(line),
        ink: join(ink),
        dim: join(dim),
    };
}
/** A triplet as #rrggbb (the window's backgroundColor). */
function tripletHex(triplet) {
    const rgb = parseTriplet(triplet) ?? [0, 0, 0];
    return `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}
/** Text for an HTML text node or attribute value. */
function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
/** The ids the preload wires: the box it measures and the two buttons. */
exports.CONFIRM_IDS = { box: 'box', cancel: 'cancel', confirm: 'confirm' };
/**
 * The window's whole document. Layout: the title (with a small warning mark in 'warn'),
 * the detail in muted text, the note (if any) behind a warning rule, and the two buttons
 * at the bottom right — Cancel neutral (it has the focus), the confirm one filled: in the
 * text colour normally, in the warning colour with 'warn'.
 */
function confirmWindowHtml(content, look) {
    const warn = WARN[look.scheme];
    const e = escapeHtml;
    const mark = content.tone === 'warn'
        ? '<svg class="mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>'
        : '';
    const paragraphs = content.detail.filter((p) => p.trim()).map((p) => `<p>${e(p)}</p>`).join('');
    const note = content.note && content.note.trim() ? `<p class="note">${e(content.note)}</p>` : '';
    return `<!doctype html>
<html lang="${e(content.lang || 'en')}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${e(content.title)}</title>
<style>
:root {
  --bg: ${look.bg}; --line: ${look.line}; --ink: ${look.ink}; --dim: ${look.dim};
  --warn: ${warn.fill}; --on-warn: ${warn.on}; --warn-text: ${warn.text};
  color-scheme: ${look.scheme};
}
* { box-sizing: border-box; margin: 0; }
html { height: 100%; background: rgb(var(--bg)); box-shadow: inset 0 0 0 1px rgb(var(--line)); overflow: hidden; }
body {
  font: 13px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, Ubuntu, "Helvetica Neue", sans-serif;
  color: rgb(var(--ink)); -webkit-font-smoothing: antialiased; user-select: none; cursor: default;
  -webkit-app-region: drag;
}
main { padding: 20px 22px 18px; }
.head { display: flex; align-items: flex-start; gap: 9px; }
.mark { flex: none; width: 16px; height: 16px; margin-top: 2px; fill: none; stroke: rgb(var(--warn-text)); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
h1 { font-size: 14.5px; line-height: 1.4; font-weight: 600; letter-spacing: -0.005em; }
.detail { margin-top: 8px; display: flex; flex-direction: column; gap: 8px; }
.detail p { font-size: 12.5px; line-height: 1.55; color: rgb(var(--dim)); }
.detail p.note { color: rgb(var(--ink)); padding-left: 10px; box-shadow: inset 2px 0 0 rgb(var(--warn-text)); }
.actions { margin-top: 18px; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
button {
  -webkit-app-region: no-drag; font: inherit; font-size: 12.5px; font-weight: 500; line-height: 1;
  height: 30px; padding: 0 14px; border-radius: 6px; cursor: pointer; border: 1px solid transparent;
}
#${exports.CONFIRM_IDS.cancel} { background: transparent; color: rgb(var(--ink)); border-color: rgb(var(--line)); }
#${exports.CONFIRM_IDS.cancel}:hover { background: rgb(var(--ink) / 0.07); }
#${exports.CONFIRM_IDS.confirm} { background: rgb(var(--ink)); color: rgb(var(--bg)); }
#${exports.CONFIRM_IDS.confirm}:hover { background: rgb(var(--ink) / 0.86); }
.warn #${exports.CONFIRM_IDS.confirm} { background: rgb(var(--warn)); color: rgb(var(--on-warn)); }
.warn #${exports.CONFIRM_IDS.confirm}:hover { background: rgb(var(--warn) / 0.86); }
button:focus { outline: none; }
/* A neutral ring: Cancel has the focus when it opens, and must not look like the action. */
button:focus-visible, button.is-focused { outline: 2px solid rgb(var(--ink) / 0.5); outline-offset: 2px; }
button:disabled { opacity: 0.6; cursor: default; }
@media (prefers-reduced-motion: no-preference) {
  main { animation: in 140ms ease-out both; }
  @keyframes in { from { opacity: 0; transform: translateY(3px); } }
}
</style>
</head>
<body>
<main id="${exports.CONFIRM_IDS.box}" class="${content.tone === 'warn' ? 'warn' : ''}" role="alertdialog" aria-modal="true" aria-labelledby="t" aria-describedby="d">
  <div class="head">${mark}<h1 id="t">${e(content.title)}</h1></div>
  <div class="detail" id="d">${paragraphs}${note}</div>
  <div class="actions">
    <button type="button" id="${exports.CONFIRM_IDS.cancel}">${e(content.cancel)}</button>
    <button type="button" id="${exports.CONFIRM_IDS.confirm}">${e(content.confirm)}</button>
  </div>
</main>
</body>
</html>`;
}
