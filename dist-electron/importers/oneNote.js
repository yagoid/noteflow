"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_FILE_BYTES = exports.MAX_PAGE_IMAGE_BYTES = exports.MAX_IMAGE_BYTES = void 0;
exports.parseContentType = parseContentType;
exports.decodeQuotedPrintable = decodeQuotedPrintable;
exports.parseMhtml = parseMhtml;
exports.decodePartText = decodePartText;
exports.parseDateLine = parseDateLine;
exports.parseTimeLine = parseTimeLine;
exports.extractCreated = extractCreated;
exports.extractPages = extractPages;
exports.pageSegments = pageSegments;
exports.parseOneNote = parseOneNote;
/**
 * OneNote importer — reads "Single File Web Page (*.mht)" exports from OneNote
 * for Windows (File → Export → Page / Section). An .mht is a MIME
 * `multipart/related` archive (RFC 2557): the HTML plus the images it references
 * (or, with no images, a bare text/html entity). We parse it here without
 * dependencies, split the HTML into pages (a section holds all of its pages in
 * one HTML) and emit one
 * `ExternalNote` (format 'html') per page; the renderer normalizes OneNote's
 * markup and converts it to markdown (src/lib/oneNoteHtml.ts).
 *
 * Input: one or more .mht/.mhtml files, or a folder searched recursively.
 * Structure: subfolders of a chosen folder → `relPath`; a file holding several
 * pages (a section export) adds its file name as the last `relPath` segment, so
 * a section becomes a group (or a folder inside its parent folder's group). A
 * single-page file adds nothing.
 *
 * Images are embedded as `data:` URIs (the same thing a pasted image becomes in
 * a section), resolved from `cid:` / `Content-Location`; anything over the size
 * caps below, or not a raster type, is left unresolved and dropped by the renderer.
 * The To Do tag icon is recognized by its bytes and handed over as
 * `<img data-onenote-todo="checked|unchecked">` (its alt can't tell them apart).
 */
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const crypto_1 = require("crypto");
const index_1 = require("./index");
const MHT_EXTS = new Set(['.mht', '.mhtml']);
const SKIP_DIRS = new Set(['.git', 'node_modules']);
/** Raw bytes; an image over this is not embedded. */
exports.MAX_IMAGE_BYTES = 2 * 1024 * 1024;
/** Raw bytes of embedded images per page; past it, the rest are not embedded. */
exports.MAX_PAGE_IMAGE_BYTES = 5 * 1024 * 1024;
/** An .mht over this is skipped (not read into memory). */
exports.MAX_FILE_BYTES = 100 * 1024 * 1024;
const EMBEDDABLE_IMAGES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp', 'image/bmp']);
/** `type/subtype; a=b; c="d"` → { type, params } (param names lower-cased). */
function parseContentType(value) {
    const params = {};
    if (!value)
        return { type: 'text/plain', params };
    const semi = value.indexOf(';');
    const type = (semi === -1 ? value : value.slice(0, semi)).trim().toLowerCase() || 'text/plain';
    const re = /;\s*([^=\s;]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;\s]*))/g;
    let m;
    while ((m = re.exec(value)) !== null) {
        params[m[1].toLowerCase()] = m[2] !== undefined ? m[2].replace(/\\(.)/g, '$1') : m[3];
    }
    return { type, params };
}
/** Splits a header block (latin1 string) into lower-cased name → value. */
function parseHeaders(block) {
    const out = {};
    const unfolded = block.replace(/\r?\n[ \t]+/g, ' ');
    for (const line of unfolded.split(/\r?\n/)) {
        const colon = line.indexOf(':');
        if (colon <= 0)
            continue;
        const name = line.slice(0, colon).trim().toLowerCase();
        if (!(name in out))
            out[name] = line.slice(colon + 1).trim();
    }
    return out;
}
/** Quoted-printable (latin1 string in) → bytes. Soft line breaks removed. */
function decodeQuotedPrintable(s) {
    const noSoft = s.replace(/=[ \t]*\r?\n/g, '');
    const bytes = [];
    for (let i = 0; i < noSoft.length; i++) {
        const c = noSoft.charCodeAt(i);
        if (c === 0x3d /* = */ && /^[0-9A-Fa-f]{2}$/.test(noSoft.slice(i + 1, i + 3))) {
            bytes.push(parseInt(noSoft.slice(i + 1, i + 3), 16));
            i += 2;
        }
        else {
            bytes.push(c & 0xff);
        }
    }
    return Buffer.from(bytes);
}
function decodeTransfer(body, encoding) {
    const enc = (encoding ?? '').trim().toLowerCase();
    if (enc === 'quoted-printable')
        return decodeQuotedPrintable(body);
    if (enc === 'base64')
        return Buffer.from(body.replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
    return Buffer.from(body, 'latin1'); // 7bit / 8bit / binary
}
/** Splits `text` (headers + blank line + body) into its two halves. */
function splitEntity(text) {
    const m = /\r?\n\r?\n/.exec(text);
    if (!m)
        return { head: text, body: '' };
    // A part that starts with a blank line has no headers.
    if (m.index === 0)
        return { head: '', body: text.slice(m[0].length) };
    return { head: text.slice(0, m.index), body: text.slice(m.index + m[0].length) };
}
/** The body parts between `--boundary` delimiter lines (preamble/epilogue dropped). */
function splitMultipart(body, boundary) {
    const delim = `--${boundary}`;
    const starts = [];
    let idx = body.indexOf(delim);
    while (idx !== -1) {
        if (idx === 0 || body[idx - 1] === '\n') {
            starts.push({ at: idx, close: body.startsWith('--', idx + delim.length) });
        }
        idx = body.indexOf(delim, idx + delim.length);
    }
    const parts = [];
    for (let i = 0; i < starts.length; i++) {
        if (starts[i].close)
            break;
        const lineEnd = body.indexOf('\n', starts[i].at);
        if (lineEnd === -1)
            break;
        const from = lineEnd + 1;
        let to = i + 1 < starts.length ? starts[i + 1].at : body.length;
        // The CRLF before the next delimiter belongs to the delimiter.
        if (body[to - 1] === '\n')
            to--;
        if (body[to - 1] === '\r')
            to--;
        parts.push(body.slice(from, Math.max(from, to)));
    }
    return parts;
}
function parseEntity(text, out, depth) {
    const { head, body } = splitEntity(text);
    const headers = parseHeaders(head);
    const { type, params } = parseContentType(headers['content-type']);
    if (type.startsWith('multipart/') && params.boundary && depth < 8) {
        for (const sub of splitMultipart(body, params.boundary))
            parseEntity(sub, out, depth + 1);
        return;
    }
    out.push({ headers, type, params, data: decodeTransfer(body, headers['content-transfer-encoding']) });
}
/** Parses an MHTML archive into its leaf parts (nested multiparts flattened). */
function parseMhtml(buf) {
    const out = [];
    parseEntity(buf.toString('latin1'), out, 0);
    return out;
}
/** The `start` parameter of the top-level multipart/related (its root part's Content-ID), if any. */
function rootStartId(buf) {
    const { head } = splitEntity(buf.toString('latin1', 0, Math.min(buf.length, 16384)));
    const { params } = parseContentType(parseHeaders(head)['content-type']);
    return params.start ? stripAngles(params.start) : null;
}
function stripAngles(id) {
    return id.trim().replace(/^</, '').replace(/>$/, '');
}
// ── Text decoding ───────────────────────────────────────────────────────────
function decodeWith(data, label) {
    try {
        return new TextDecoder(label.trim().toLowerCase()).decode(data);
    }
    catch {
        return null; // unknown label
    }
}
/**
 * Bytes → string. Order: BOM, then the part's `charset`, then a `<meta charset>`
 * / `http-equiv` in the first bytes, then UTF-8.
 */
function decodePartText(part) {
    const d = part.data;
    if (d[0] === 0xef && d[1] === 0xbb && d[2] === 0xbf)
        return new TextDecoder('utf-8').decode(d.subarray(3));
    if (d[0] === 0xff && d[1] === 0xfe)
        return new TextDecoder('utf-16le').decode(d.subarray(2));
    if (d[0] === 0xfe && d[1] === 0xff)
        return decodeWith(d.subarray(2), 'utf-16be') ?? d.toString('latin1');
    const labels = [];
    if (part.params.charset)
        labels.push(part.params.charset);
    const sniff = d.toString('latin1', 0, Math.min(d.length, 4096));
    const meta = sniff.match(/<meta\b[^<>]*?charset\s*=\s*["']?\s*([\w.:-]+)/i);
    if (meta)
        labels.push(meta[1]);
    for (const label of labels) {
        const text = decodeWith(d, label);
        if (text !== null)
            return text;
    }
    return new TextDecoder('utf-8').decode(d);
}
// ── Locations / images ──────────────────────────────────────────────────────
const FALLBACK_BASE = 'mht://archive/';
/** Canonical key for a URL reference: resolved, fragment-less, %-decoded, lower-cased. */
function locKey(ref, base) {
    const raw = (0, index_1.decodeHtmlEntities)(ref.trim());
    if (!raw)
        return null;
    let href;
    try {
        href = new URL(raw, base ?? FALLBACK_BASE).href;
    }
    catch {
        return null;
    }
    href = href.replace(/#.*$/, '');
    try {
        href = decodeURI(href);
    }
    catch { /* keep encoded */ }
    return href.replace(/\\/g, '/').toLowerCase();
}
function partLocation(part, base) {
    const loc = part.headers['content-location'];
    return loc ? locKey(loc, base) : null;
}
function buildArchive(parts, root) {
    let base = null;
    const rootLoc = root?.headers['content-location'];
    if (rootLoc) {
        try {
            base = new URL((0, index_1.decodeHtmlEntities)(rootLoc)).href;
        }
        catch {
            base = null;
        }
    }
    const byLocation = new Map();
    const byCid = new Map();
    for (const p of parts) {
        const key = partLocation(p, base);
        if (key && !byLocation.has(key))
            byLocation.set(key, p);
        const cid = p.headers['content-id'];
        if (cid)
            byCid.set(stripAngles(cid).toLowerCase(), p);
    }
    return { parts, base, byLocation, byCid };
}
function findPart(archive, ref, base) {
    const r = (0, index_1.decodeHtmlEntities)(ref.trim());
    if (/^cid:/i.test(r))
        return archive.byCid.get(stripAngles(r.slice(4)).toLowerCase());
    const key = locKey(r, base);
    return key ? archive.byLocation.get(key) : undefined;
}
/** The base URL an HTML part resolves its relative references against. */
function htmlBase(part, archive) {
    const loc = part.headers['content-location'];
    if (loc) {
        try {
            return new URL((0, index_1.decodeHtmlEntities)(loc), archive.base ?? FALLBACK_BASE).href;
        }
        catch { /* fall through */ }
    }
    return archive.base;
}
/**
 * The To Do tag icons OneNote (15 / Microsoft 365, Windows) writes into an .mht,
 * by the first 16 hex of their sha256 → ticked or not. Other tag icons (Important,
 * Question…) are small images the renderer drops.
 */
const TODO_ICONS = {
    '67ce47b3065fb082': false,
    '2947f804d6bbaf37': true,
};
function todoIconState(part) {
    if (part.data.length > 4096)
        return null;
    const hash = (0, crypto_1.createHash)('sha256').update(part.data).digest('hex').slice(0, 16);
    return hash in TODO_ICONS ? TODO_ICONS[hash] : null;
}
/**
 * Rewrites every `<img src>` that points at an image part of the archive to a
 * `data:` URI (within the size caps). Unresolved sources are left as they are
 * (the renderer keeps http(s) images and drops the rest).
 */
function embedImages(html, archive, base) {
    let budget = exports.MAX_PAGE_IMAGE_BYTES;
    const cache = new Map();
    return html.replace(/<img\b[^<>]*>/gi, (tag) => {
        const m = tag.match(/(\bsrc\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        if (!m)
            return tag;
        const src = m[2] ?? m[3] ?? m[4] ?? '';
        const part = findPart(archive, src, base);
        if (!part)
            return tag;
        // The To Do tag: same alt (the tag's localized, user-editable name) whether
        // ticked or not — only the icon tells them apart.
        const todo = todoIconState(part);
        if (todo !== null) {
            const marked = `data-onenote-todo="${todo ? 'checked' : 'unchecked'}"`;
            return tag.replace(m[0], () => marked);
        }
        let uri = cache.get(part);
        if (uri === undefined) {
            uri = null;
            const type = part.type === 'image/jpg' ? 'image/jpeg' : part.type;
            if (EMBEDDABLE_IMAGES.has(part.type) && part.data.length <= exports.MAX_IMAGE_BYTES && part.data.length <= budget) {
                budget -= part.data.length;
                uri = `data:${type};base64,${part.data.toString('base64')}`;
            }
            cache.set(part, uri);
        }
        if (!uri)
            return tag;
        const embedded = `${m[1]}"${uri}"`;
        return tag.replace(m[0], () => embedded);
    });
}
function extractTitle(html) {
    const t = html.match(/<title\b[^<>]*>((?:(?!<title\b)[\s\S])*?)<\/title>/i);
    return t ? textOf(t[1]) : '';
}
/** The last match of the global regex re in s, searching from index from (null if none). */
function lastMatch(s, re, from = 0) {
    re.lastIndex = from;
    let last = null;
    for (let m = re.exec(s); m; m = re.exec(s))
        last = m;
    return last;
}
// All HTML scanning in this file must stay linear: the input is a user's file and
// this runs synchronously in the main process. A lazy [\s\S]*? that may cross the
// next opening tag, or [^>]* that may run to the end, turns quadratic on unclosed
// tags (100k <p> → seconds). Hence [^<>]* in tags and (?:(?!<tag\b)[\s\S])*?
// in contents, or indexOf-style scans.
function extractBody(html) {
    const open = /<body\b[^<>]*>/i.exec(html);
    if (open) {
        const from = open.index + open[0].length;
        const close = lastMatch(html, /<\/body\s*>/gi, from);
        return html.slice(from, close ? close.index : html.length).trim();
    }
    const head = /<head\b/i.exec(html);
    const headClose = /<\/head\s*>/gi;
    if (head)
        headClose.lastIndex = head.index;
    const headEnd = head ? headClose.exec(html) : null;
    return (head && headEnd ? html.slice(0, head.index) + html.slice(headEnd.index + headEnd[0].length) : html).trim();
}
const textOf = (html) => (0, index_1.decodeHtmlEntities)(html.replace(/<!--(?:(?!<!--)[\s\S])*?-->/g, '').replace(/<[^<>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const MONTHS = {};
[
    ['january', 'jan', 'enero', 'ene', 'janvier', 'janv', 'januar', 'jän', 'janeiro', 'gennaio', 'genn', 'gen'],
    ['february', 'feb', 'febrero', 'février', 'févr', 'fevrier', 'februar', 'fevereiro', 'fev', 'febbraio'],
    ['march', 'mar', 'marzo', 'mars', 'märz', 'marz', 'março', 'marco'],
    ['april', 'apr', 'abril', 'abr', 'avril', 'avr', 'aprile'],
    ['may', 'mayo', 'may', 'mai', 'maio', 'maggio', 'magg', 'mag'],
    ['june', 'jun', 'junio', 'juin', 'juni', 'junho', 'giugno', 'giu'],
    ['july', 'jul', 'julio', 'juillet', 'juil', 'juli', 'julho', 'luglio', 'lug'],
    ['august', 'aug', 'agosto', 'ago', 'août', 'aout'],
    ['september', 'sep', 'sept', 'septiembre', 'setiembre', 'set', 'septembre', 'setembro', 'settembre', 'sett'],
    ['october', 'oct', 'octubre', 'octobre', 'oktober', 'okt', 'outubro', 'out', 'ottobre', 'ott'],
    ['november', 'nov', 'noviembre', 'novembre', 'novembro'],
    ['december', 'dec', 'diciembre', 'dic', 'décembre', 'decembre', 'dezember', 'dez', 'dezembro', 'dicembre'],
].forEach((names, i) => { for (const n of names)
    MONTHS[n] = i; });
function validYmd(y, mo, d) {
    return y >= 1990 && y <= 2100 && mo >= 0 && mo <= 11 && d >= 1 && d <= 31;
}
/** A date line under a OneNote page title (long form, a few languages, or ISO) → [y, monthIndex, d]. */
function parseDateLine(line) {
    const s = line.toLowerCase().replace(/[,.]/g, ' ').replace(/\s+/g, ' ').trim();
    if (s.length > 60)
        return null;
    let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) {
        const r = [+m[1], +m[2] - 1, +m[3]];
        return validYmd(...r) ? r : null;
    }
    // "1 de enero de 2024", "1 janvier 2024", "1 januar 2024"
    m = s.match(/(?:^|\s)(\d{1,2})\s+(?:de\s+)?([\p{L}]+)\s+(?:de\s+|del\s+)?(\d{4})(?:\s|$)/u);
    if (m && m[2] in MONTHS) {
        const r = [+m[3], MONTHS[m[2]], +m[1]];
        return validYmd(...r) ? r : null;
    }
    // "january 1 2024" (commas already stripped)
    m = s.match(/(?:^|\s)([\p{L}]+)\s+(\d{1,2})\s+(\d{4})(?:\s|$)/u);
    if (m && m[1] in MONTHS) {
        const r = [+m[3], MONTHS[m[1]], +m[2]];
        return validYmd(...r) ? r : null;
    }
    return null;
}
/** "10:05 AM", "22:15", "9.30 p. m." → [hours, minutes]. */
function parseTimeLine(line) {
    const s = line.toLowerCase().replace(/\s+/g, ' ').trim();
    const m = s.match(/^(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?$/);
    if (!m)
        return null;
    let h = +m[1];
    const min = +m[2];
    if (m[3]) {
        if (h < 1 || h > 12)
            return null;
        const pm = m[3].startsWith('p');
        if (h === 12)
            h = pm ? 12 : 0;
        else if (pm)
            h += 12;
    }
    if (h > 23 || min > 59)
        return null;
    return [h, min];
}
/**
 * OneNote writes the page's creation date (and time) in the first paragraphs
 * after the title. Parsed only when it reads unambiguously (local time).
 */
function extractCreated(bodyHtml, title) {
    const lines = [];
    const re = /<p\b[^<>]*>((?:(?!<p\b)[\s\S])*?)<\/p>/gi;
    let m;
    while ((m = re.exec(bodyHtml)) !== null && lines.length < 4) {
        const text = textOf(m[1]);
        if (text)
            lines.push(text);
    }
    let i = lines.length && title && lines[0] === title ? 1 : 0;
    // The title may be missing from <title>; skip one leading non-date line at most.
    if (i === 0 && lines.length > 1 && !parseDateLine(lines[0]))
        i = 1;
    const date = lines[i] ? parseDateLine(lines[i]) : null;
    if (!date)
        return undefined;
    // The time is on the next line, or on the same one after the date.
    const time = (lines[i + 1] ? parseTimeLine(lines[i + 1]) : null)
        ?? parseTimeLine(lines[i].replace(/^.*?\d{4}\S*\s*/, ''));
    const d = new Date(date[0], date[1], date[2], time?.[0] ?? 0, time?.[1] ?? 0);
    return isNaN(d.getTime()) ? undefined : d.toISOString();
}
const isHtmlPart = (p) => p.type === 'text/html' || p.type === 'application/xhtml+xml';
/** Every href/src in an HTML string. */
function refsOf(html) {
    const out = [];
    const re = /\b(?:href|src)\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)'|([^\s<>]+))/gi;
    let m;
    while ((m = re.exec(html)) !== null)
        out.push(m[1] ?? m[2] ?? m[3] ?? '');
    return out;
}
/**
 * Splits an MHTML archive into OneNote pages. OneNote 15 / Microsoft 365 writes a
 * section as a single HTML part with every page in it (see pageSegments); a file
 * without images is not even multipart (a bare text/html entity). As a fallback
 * for other exporters, several HTML parts are read as one page source each,
 * skipping frameset parts and a navigation/index part (mostly links to the other
 * pages), in the index's order when there is one.
 */
function extractPages(buf, fallbackTitle) {
    const parts = parseMhtml(buf);
    const htmlParts = parts.filter(isHtmlPart);
    if (htmlParts.length === 0)
        return [];
    const startId = rootStartId(buf);
    const root = (startId && htmlParts.find((p) => stripAngles(p.headers['content-id'] ?? '').toLowerCase() === startId.toLowerCase()))
        || htmlParts[0];
    const archive = buildArchive(parts, root);
    const texts = new Map(htmlParts.map((p) => [p, decodePartText(p)]));
    let pages = [root];
    const navTitles = new Map();
    if (htmlParts.length > 1) {
        const candidates = htmlParts.filter((p) => !/<frameset\b/i.test(texts.get(p)));
        const navs = [];
        let order = [];
        for (const p of candidates) {
            const html = texts.get(p);
            const base = htmlBase(p, archive);
            const linked = refsOf(html)
                .map((r) => findPart(archive, r, base))
                .filter((t) => !!t && t !== p && candidates.includes(t));
            if (linked.length === 0)
                continue;
            const nonLinkText = textOf(extractBody(html).replace(/<a\b(?:(?!<a\b)[\s\S])*?<\/a>/gi, ' '));
            if (nonLinkText.length >= 200)
                continue;
            navs.push(p);
            if (order.length === 0) {
                order = [...new Set(linked)];
                const re = /<a\b[^<>]*?\bhref\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)'|([^\s<>]+))[^<>]*>((?:(?!<a\b)[\s\S])*?)<\/a>/gi;
                let m;
                while ((m = re.exec(html)) !== null) {
                    const target = findPart(archive, m[1] ?? m[2] ?? m[3] ?? '', base);
                    const label = textOf(m[4]);
                    if (target && label && !navTitles.has(target))
                        navTitles.set(target, label);
                }
            }
        }
        const rest = candidates.filter((p) => !navs.includes(p));
        pages = rest.length ? [...order.filter((p) => rest.includes(p)), ...rest.filter((p) => !order.includes(p))] : candidates;
        if (pages.length === 0)
            pages = [root];
    }
    // OneNote 15 / Microsoft 365 writes a whole section as ONE HTML part, a page
    // per top-level `<div style='…border-width:100%'>`; split those.
    const raw = [];
    for (const p of pages) {
        const html = texts.get(p);
        const segs = pageSegments(extractBody(html));
        for (const segment of segs)
            raw.push({ html, segment, segments: segs.length, part: p });
    }
    return raw.map(({ html, segment, segments, part }, i) => {
        const title = pageTitle(segment)
            || (segments === 1 ? extractTitle(html) || navTitles.get(part) : '')
            || firstContentLine(segment)
            || (raw.length > 1 ? `${fallbackTitle} (${i + 1})` : fallbackTitle);
        const body = embedImages(segment, archive, htmlBase(part, archive));
        return { title, body, created: extractCreated(body, title) };
    });
}
const PAGE_DIV = /border-width\s*:\s*100%/i;
/**
 * The OneNote pages in a <body>: its top-level `<div>`s whose style carries
 * `border-width:100%` (the page wrapper OneNote writes). Anything else at the top
 * level — the blank paragraphs between pages, the trailing "Created with OneNote"
 * box (localized) — is dropped. No such div → the whole body is one page.
 */
function pageSegments(body) {
    const out = [];
    const re = /<(\/?)div\b[^<>]*>/gi;
    let depth = 0;
    let start = -1;
    let open = '';
    let m;
    while ((m = re.exec(body)) !== null) {
        if (!m[1]) {
            if (depth === 0) {
                start = m.index;
                open = m[0];
            }
            depth++;
        }
        else if (depth > 0) {
            depth--;
            if (depth === 0 && PAGE_DIV.test(open))
                out.push(body.slice(start, m.index + m[0].length));
        }
    }
    return out.length ? out : [body];
}
/** A page's title: the first paragraph of its wrapper (`&nbsp;` on an untitled page → ''). */
function pageTitle(segment) {
    if (!PAGE_DIV.test(segment.slice(0, segment.indexOf('>') + 1)))
        return '';
    const m = segment.match(/<p\b[^<>]*>((?:(?!<p\b)[\s\S])*?)<\/p>/i);
    return m ? textOf(m[1]) : '';
}
/** First line of written content (not the title or date/time), ≤ 80 chars — titles an untitled page. */
function firstContentLine(segment) {
    const re = /<(p|h[1-6]|li)\b[^<>]*>((?:(?!<(?:p|h[1-6]|li)\b)[\s\S])*?)<\/\1>/gi;
    let m;
    let n = 0;
    while ((m = re.exec(segment)) !== null) {
        const text = textOf(m[2]);
        if (n++ === 0 && PAGE_DIV.test(segment.slice(0, segment.indexOf('>') + 1)))
            continue; // the (empty) title slot
        if (!text || parseDateLine(text) || parseTimeLine(text))
            continue;
        return text.length > 80 ? `${text.slice(0, 79).trimEnd()}…` : text;
    }
    return '';
}
/** Pages of one .mht file → ExternalNotes (`relPath` + the file name when it holds several pages). */
function notesFromFile(filePath, relPath) {
    if (fs_1.default.statSync(filePath).size > exports.MAX_FILE_BYTES)
        return [];
    const base = path_1.default.basename(filePath, path_1.default.extname(filePath));
    const pages = extractPages(fs_1.default.readFileSync(filePath), base);
    const rel = pages.length > 1 ? [...relPath, base] : relPath;
    return pages.map((p) => ({ title: p.title, format: 'html', body: p.body, created: p.created, relPath: rel }));
}
function parseOneNote(srcPaths) {
    const notes = [];
    const tryFile = (filePath, relPath) => {
        try {
            notes.push(...notesFromFile(filePath, relPath));
        }
        catch {
            /* unreadable or malformed file: skip it, keep the rest */
        }
    };
    const walk = (dir, relPath, depth) => {
        if (depth > 12)
            return;
        let entries;
        try {
            entries = fs_1.default.readdirSync(dir, { withFileTypes: true });
        }
        catch {
            return;
        }
        entries.sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of entries) {
            const full = path_1.default.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.'))
                    continue;
                walk(full, [...relPath, entry.name], depth + 1);
            }
            else if (MHT_EXTS.has(path_1.default.extname(entry.name).toLowerCase())) {
                tryFile(full, relPath);
            }
        }
    };
    for (const p of srcPaths) {
        let stat;
        try {
            stat = fs_1.default.statSync(p);
        }
        catch {
            continue;
        }
        if (stat.isDirectory())
            walk(p, [], 0);
        else
            tryFile(p, []);
    }
    return notes;
}
