"use strict";
// Drawing blocks as TEXT in the main process and the AI worker: what a model and the
// semantic index see of a drawing, and how a section a model rewrote gets its drawings back.
//
// A drawing block is plain markdown in a section (format: src/lib/drawing/drawingBlock.ts,
// `.agents/context/editor/drawing.md`): two comment markers around one code fence — `mermaid`
// (the source, text) or `excalidraw` (the scene: one JSON object per line). A scene must
// never reach a model nor an embedding as JSON: it is collapsed to one numbered line,
// `[drawing #n: label · label ; A → B]`.
//
// ⚠ MIRROR of src/lib/drawing/drawingCollapse.ts (+ the parts of drawingBlock.ts it needs:
// block matching, scene validity, drawingText). electron/ can't import from src/, so the
// logic is repeated here, self-contained. tests/lib/drawingCollapse.test.ts runs both on
// random documents and fails on any difference: change them together.
Object.defineProperty(exports, "__esModule", { value: true });
exports.collapseDrawings = collapseDrawings;
exports.stripDrawings = stripDrawings;
exports.restoreCollapsedDrawings = restoreCollapsedDrawings;
const OPEN_HINT_RE = /^<!--[ \t]*drawing/m;
const DRAWING_OPEN_RE = /^<!--[ \t]*drawing(?:[ \t]+(.*?))?[ \t]*-->[ \t]*$/;
const DRAWING_CLOSE_RE = /^<!--[ \t]*\/drawing[ \t]*-->[ \t]*$/;
const DRAWING_FENCE_RE = /^(`{3,})(mermaid|excalidraw)[ \t]*$/;
const BACKTICK_LINE_RE = /^(`{3,})[ \t]*$/;
const CONFLICT_MARKER_RE = /^>[ \t]*⚠/;
const FENCE_OPEN_RE = /^```/;
const FENCE_CLOSE_RE = /^```[ \t]*$/;
const SCENE_VERSION = 2;
const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isElement = (v) => isRecord(v) && typeof v.id === 'string' && v.id !== '' && typeof v.type === 'string' && v.type !== '';
const isDataUrl = (v) => typeof v === 'string' && v.startsWith('data:');
const isLaterVersion = (version) => typeof version === 'number' && version > SCENE_VERSION;
function parseJsonObject(text) {
    try {
        const v = JSON.parse(text);
        return isRecord(v) ? v : null;
    }
    catch {
        return null;
    }
}
function elementsOfDocument(doc) {
    if (doc.type !== 'excalidraw' || !Array.isArray(doc.elements) || isLaterVersion(doc.version))
        return null;
    const ids = new Set();
    const elements = [];
    for (const el of doc.elements) {
        if (!isElement(el) || ids.has(el.id))
            return null;
        ids.add(el.id);
        elements.push(el);
    }
    if (doc.files !== undefined && doc.files !== null) {
        if (!isRecord(doc.files))
            return null;
        for (const file of Object.values(doc.files)) {
            if (!isRecord(file) || !isDataUrl(file.dataURL) || typeof file.mimeType !== 'string')
                return null;
        }
    }
    return elements;
}
/** The elements of a scene body, or null when it isn't a valid scene (parseSceneBody). */
function sceneElements(body) {
    const lines = body.filter((l) => l.trim() !== '');
    if (lines.length === 0)
        return null;
    const header = parseJsonObject(lines[0]);
    if (!header) {
        const doc = parseJsonObject(body.join('\n'));
        return doc ? elementsOfDocument(doc) : null;
    }
    if (header.type !== 'excalidraw' || isLaterVersion(header.version))
        return null;
    if (header.appState !== undefined && !isRecord(header.appState))
        return null;
    if (Array.isArray(header.elements))
        return lines.length === 1 ? elementsOfDocument(header) : null;
    const elements = [];
    const ids = new Set();
    const files = new Set();
    for (const line of lines.slice(1)) {
        const obj = parseJsonObject(line);
        if (!obj)
            return null;
        if (isElement(obj)) {
            if (ids.has(obj.id))
                return null;
            ids.add(obj.id);
            elements.push(obj);
            continue;
        }
        const file = obj.file;
        if (Object.keys(obj).length !== 1 || !isRecord(file))
            return null;
        if (typeof file.id !== 'string' || !file.id || !isDataUrl(file.dataURL) || typeof file.mimeType !== 'string')
            return null;
        if (files.has(file.id))
            return null;
        files.add(file.id);
    }
    return elements;
}
function matchDrawingBlock(lines, start) {
    const open = lines[start]?.match(DRAWING_OPEN_RE);
    if (!open || (open[1] ?? '').includes('-->'))
        return null;
    let i = start + 1;
    while (i < lines.length && lines[i].trim() === '')
        i++;
    const fence = lines[i]?.match(DRAWING_FENCE_RE);
    if (!fence)
        return null;
    const bodyStart = i + 1;
    let bodyEnd = -1;
    for (let j = bodyStart; j < lines.length; j++) {
        const m = lines[j].match(BACKTICK_LINE_RE);
        if (m && m[1].length >= fence[1].length) {
            bodyEnd = j;
            break;
        }
    }
    if (bodyEnd === -1)
        return null;
    let end = bodyEnd + 1;
    while (end < lines.length && lines[end].trim() === '')
        end++;
    if (end >= lines.length || !DRAWING_CLOSE_RE.test(lines[end]))
        return null;
    const body = lines.slice(bodyStart, bodyEnd);
    if (fence[2] === 'mermaid') {
        return body.some((l) => CONFLICT_MARKER_RE.test(l)) ? null : { kind: 'mermaid', elements: [], end };
    }
    const elements = sceneElements(body);
    return elements ? { kind: 'excalidraw', elements, end } : null;
}
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
/** Labels and connections of a scene, one per line (drawingText of drawingBlock.ts). */
function sceneText(elements) {
    const live = elements.filter((el) => el.isDeleted !== true);
    const str = (v) => (typeof v === 'string' ? v : '');
    const textOf = (el) => oneLine(str(el.originalText) || str(el.text));
    const labelOf = new Map();
    for (const el of live) {
        const container = str(el.containerId);
        if (el.type === 'text' && container && textOf(el) && !labelOf.has(container))
            labelOf.set(container, textOf(el));
    }
    const nameOf = (id) => {
        if (typeof id !== 'string')
            return '';
        const el = live.find((e) => e.id === id);
        if (!el)
            return '';
        return el.type === 'text' ? textOf(el) : labelOf.get(el.id) ?? '';
    };
    const boundId = (binding) => (isRecord(binding) ? binding.elementId : undefined);
    const labels = [];
    const links = [];
    for (const el of live) {
        if (el.type === 'text') {
            if (textOf(el))
                labels.push(textOf(el));
            continue;
        }
        if (el.type !== 'arrow' && el.type !== 'line')
            continue;
        const from = nameOf(boundId(el.startBinding));
        const to = nameOf(boundId(el.endBinding));
        if (!from || !to)
            continue;
        const start = el.startArrowhead != null;
        const end = el.endArrowhead != null;
        const label = labelOf.get(el.id);
        const link = start && end ? `${from} ↔ ${to}` : end ? `${from} → ${to}` : start ? `${to} → ${from}` : `${from} — ${to}`;
        links.push(label ? `${link}: ${label}` : link);
    }
    return [...labels, ...links];
}
function sceneSummary(elements) {
    const parts = sceneText(elements).filter(Boolean);
    const links = parts.filter((p) => / (?:→|↔|—) /.test(p));
    const labels = parts.filter((p) => !links.includes(p));
    return [labels.join(' · '), links.join(' ; ')].filter(Boolean).join(' ; ');
}
function mapDrawingBlocks(md, replace) {
    if (!OPEN_HINT_RE.test(md))
        return md;
    const raw = md.split('\n');
    const lines = raw.map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
    const eol = raw.length > 1 && raw[0].endsWith('\r') ? '\r' : '';
    const out = [];
    let inFence = false;
    let count = 0;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (inFence) {
            if (FENCE_CLOSE_RE.test(line))
                inFence = false;
            out.push(raw[i]);
            continue;
        }
        const match = line.startsWith('<!--') ? matchDrawingBlock(lines, i) : null;
        if (match) {
            const replaced = replace(match, ++count, lines.slice(i, match.end + 1));
            if (replaced)
                for (const l of replaced)
                    out.push(l + eol);
            else
                for (let k = i; k <= match.end; k++)
                    out.push(raw[k]);
            if (match.end === lines.length - 1 && out.length > 0 && eol)
                out[out.length - 1] = out[out.length - 1].slice(0, -1);
            i = match.end;
            continue;
        }
        if (FENCE_OPEN_RE.test(line))
            inFence = true;
        out.push(raw[i]);
    }
    return out.join('\n');
}
// The marker as a model may write it back: any case, loose spacing (`[Drawing #1]`,
// `[drawing  #2]`, `[drawing#2]`), with or without the summary, brackets escaped or not.
// Groups: 1 / 3 = the spaces around it, 2 = the number.
const MARKER_RE = /([ \t]*)\\?\[\s*drawing\s*#\s*(\d+)\s*(?::[^\]\n]*)?\\?\]([ \t]*)/gi;
/**
 * The number each scene of `md` goes by in the marker view, in order: 1, 2, 3… SKIPPING
 * every number a marker-looking text of the section itself already uses ("see
 * [Drawing #1] of the spec" → the first scene is #2). A marker and a text of the user are
 * then never the same thing: the view of a section goes back to that section exactly, and
 * a text the user wrote is never taken for a drawing. Collapse and restore both number
 * from the same section, so they agree.
 */
function sceneNumbering(md) {
    const taken = new Set();
    const text = mapDrawingBlocks(md, (block) => (block.kind === 'excalidraw' ? [] : null));
    for (const m of text.matchAll(MARKER_RE))
        taken.add(Number(m[2]));
    let n = 0;
    return () => {
        do
            n++;
        while (taken.has(n));
        return n;
    };
}
/**
 * The markdown with its SCENE blocks collapsed (Mermaid source blocks are text: they stay):
 * 'text' = one line with what the drawing says; 'marker' = the numbered `[drawing #n: …]`
 * line a model sees (restoreCollapsedDrawings puts the block back; numbers: sceneNumbering).
 */
function collapseDrawings(md, mode) {
    const number = mode === 'marker' ? sceneNumbering(md) : null;
    return mapDrawingBlocks(md, (block) => {
        if (block.kind !== 'excalidraw')
            return null;
        const summary = sceneSummary(block.elements);
        if (number) {
            const n = number();
            // (Brackets of a label become parentheses: the marker must stay one `[…]`.)
            const safe = summary.replace(/\[/g, '(').replace(/\]/g, ')');
            return [safe ? `[drawing #${n}: ${safe}]` : `[drawing #${n}]`];
        }
        return summary ? [summary] : [];
    });
}
/** The markdown without any drawing block (tags: nothing inside a drawing is a `#tag`). */
function stripDrawings(md) {
    return mapDrawingBlocks(md, () => []);
}
// What is left of a line once its markers are out is dropped when it is only a quote,
// heading or list prefix (the model put the marker in a line of its own kind).
const LINE_PREFIX_RE = /^[ \t>]*(?:#{1,6}[ \t]*|(?:[-*+]|\d+\.)(?:[ \t]+(?:\[[ x]\][ \t]*)?)?)?/;
// Structures a block can't be dropped into: a table row, a kanban board.
const TABLE_ROW_RE = /^[ \t]*\|/;
const BOARD_OPEN_RE = /^<!--[ \t]*kanban(?:[ \t][^\n]*)?-->[ \t]*$/;
const BOARD_CLOSE_RE = /^<!--[ \t]*\/kanban[ \t]*-->[ \t]*$/;
/**
 * What a marker leaves in its line once taken out: one space where it sat between two
 * words, nothing at the end of the line, and at its start only the indentation the line
 * had (`before`, there). Only the marker's own gap is touched — the rest of the line
 * (inline code, aligned text) keeps its spacing.
 */
function markerGap(before, after, atStart, atEnd) {
    if (atEnd)
        return '';
    if (atStart)
        return before;
    return before && after ? ' ' : before + after;
}
/**
 * Undo collapseDrawings(…, 'marker') on a text a model rewrote. The model can't recreate a
 * scene, so a scene is never lost here:
 *   - a `[drawing #n…]` marker — alone on its line or anywhere in one (a list item, a
 *     quote, a heading, mid-sentence) — becomes the n-th scene block of `original` again,
 *     as a block of its own at that place (the rest of the line stays above it);
 *   - inside a table row or a kanban board the block would break the structure: it goes
 *     right AFTER the table / board;
 *   - a scene whose marker the model left out (or only wrote inside a code fence) is kept:
 *     appended at the end of the section — after closing a fence the model left open, so
 *     the drawing isn't swallowed by the code. Deleting a drawing is the user's job;
 *   - only markers of scenes `original` really has are touched: a number with no scene is
 *     the user's own text and stays — and a number the user already wrote in `original`
 *     ("see [Drawing #1] of the spec") is never the number of a scene (sceneNumbering); a
 *     second marker of the same scene is dropped; a text whose original had no scene is
 *     returned as it is.
 * Line endings follow `next`.
 */
function restoreCollapsedDrawings(original, next) {
    // By the number the collapse gave each one (insertion order = document order).
    const scenes = new Map();
    const number = sceneNumbering(original);
    mapDrawingBlocks(original, (block, _n, lines) => {
        if (block.kind === 'excalidraw')
            scenes.set(number(), lines);
        return null;
    });
    if (scenes.size === 0)
        return next;
    const eol = next.includes('\r\n') ? '\r' : '';
    const used = new Set();
    const out = [];
    let blankDue = false;
    const push = (raw) => {
        if (blankDue && raw.trim() !== '')
            out.push(eol);
        blankDue = false;
        out.push(raw);
    };
    const pushScene = (n) => {
        if (used.has(n))
            return;
        if (out.length > 0 && out[out.length - 1].trim() !== '')
            out.push(eol);
        for (const line of scenes.get(n))
            out.push(line + eol);
        blankDue = true;
        used.add(n);
    };
    // Scenes whose marker sat in a table row / a board: placed once that structure ends.
    let deferred = [];
    const flush = () => {
        for (const n of deferred)
            pushScene(n);
        deferred = [];
    };
    let inFence = false;
    let inBoard = false;
    for (const raw of next.split('\n')) {
        const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
        if (inFence) {
            if (FENCE_CLOSE_RE.test(line))
                inFence = false;
            push(raw);
            continue;
        }
        const isRow = TABLE_ROW_RE.test(line);
        if (deferred.length > 0 && !inBoard && !isRow)
            flush();
        if (FENCE_OPEN_RE.test(line)) {
            inFence = true;
            push(raw);
            continue;
        }
        if (!inBoard && BOARD_OPEN_RE.test(line))
            inBoard = true;
        const found = [];
        const rest = line.replace(MARKER_RE, (marker, before, digits, after, offset) => {
            const n = Number(digits);
            if (!scenes.has(n))
                return marker;
            if (!used.has(n) && !found.includes(n) && !deferred.includes(n))
                found.push(n);
            return markerGap(before, after, line.slice(0, offset).trim() === '', line.slice(offset + marker.length).trim() === '');
        });
        if (rest === line) {
            push(raw);
        }
        else if (isRow || inBoard) {
            push(rest + eol);
            deferred.push(...found);
        }
        else {
            if (rest.replace(LINE_PREFIX_RE, '').trim() !== '')
                push(rest + eol);
            for (const n of found)
                pushScene(n);
        }
        if (inBoard && BOARD_CLOSE_RE.test(line)) {
            inBoard = false;
            flush();
        }
    }
    flush();
    let closed = !inFence;
    for (const n of scenes.keys()) {
        if (used.has(n))
            continue;
        // At the end of the text, after one blank line (not glued to its last line) — and
        // outside a code fence the model never closed.
        while (out.length > 0 && out[out.length - 1].trim() === '')
            out.pop();
        if (!closed) {
            out.push('```' + eol);
            closed = true;
        }
        pushScene(n);
    }
    if (out.length > 0 && out[out.length - 1].endsWith('\r'))
        out[out.length - 1] = out[out.length - 1].slice(0, -1);
    return out.join('\n');
}
