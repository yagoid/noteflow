"use strict";
// Geometry of the folded sticky ("pill") and of the region a sticky window is clipped to.
//
// Pure helpers, no Electron imports (same pattern as stickyBounds.ts) so they can be
// unit-tested (tests/electron/stickyPill.test.ts). All sizes are DIPs: the renderer
// measures the title in CSS px and preload scales it by the window's zoom factor.
//
// A pill has two widths: at rest (the title) and expanded (one `slot` wider, the room of
// its buttons). What is remembered, stacked and anchored is always the REST rect, the part
// on screen when nobody is pointing at it. The window is larger than that: it also holds the
// slot(s), so expanding never moves or resizes it (only its clip region / CSS change), and
// on Windows a hidden margin (PillFrame).
Object.defineProperty(exports, "__esModule", { value: true });
exports.PILL_STACK_GAP = exports.PILL_STACK_TOP = exports.PILL_STACK_MARGIN = exports.DEFAULT_PILL_SIZE = exports.PILL_RADII = void 0;
exports.sanitizePillSize = sanitizePillSize;
exports.samePillSize = samePillSize;
exports.displayForRect = displayForRect;
exports.pillSide = pillSide;
exports.anchoredRest = anchoredRest;
exports.clampRest = clampRest;
exports.resizedRest = resizedRest;
exports.restoredPillRest = restoredPillRest;
exports.stackedPillRest = stackedPillRest;
exports.pillFrame = pillFrame;
exports.pillOffset = pillOffset;
exports.pillWindowRect = pillWindowRect;
exports.pillRestFromWindow = pillRestFromWindow;
exports.pillClip = pillClip;
exports.isOutsidePill = isOutsidePill;
exports.logicalBounds = logicalBounds;
exports.lerpRect = lerpRect;
exports.lerpClip = lerpClip;
exports.roundedRegion = roundedRegion;
// Same corners as the CSS ones of `.sticky-pill-surface`: the top-right one is nearly
// square, with the curve of the others the clip would eat the section's triangle.
exports.PILL_RADII = { tl: 6, tr: 2, br: 6, bl: 6 };
// Used only if a pill has to be shown before its renderer has measured the title.
exports.DEFAULT_PILL_SIZE = { width: 120, height: 31, slot: 46 };
// Default stack: top-right corner of the work area.
exports.PILL_STACK_MARGIN = 8;
exports.PILL_STACK_TOP = 40;
exports.PILL_STACK_GAP = 3;
/** A size sent by a renderer, rounded and bounded, or null for junk. */
function sanitizePillSize(raw) {
    if (!raw || typeof raw !== 'object')
        return null;
    const r = raw;
    const nums = [r.width, r.height, r.slot];
    if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n)))
        return null;
    const [width, height, slot] = nums.map(Math.round);
    if (width < 1 || height < 1 || slot < 0 || width > 2000 || height > 500 || slot > 1000)
        return null;
    return { width, height, slot };
}
function samePillSize(a, b) {
    return a.width === b.width && a.height === b.height && a.slot === b.slot;
}
function overlapArea(a, b) {
    const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? w * h : 0;
}
/** The display showing most of `rect` (the closest one if none shows it). */
function displayForRect(rect, displays) {
    let best = null;
    let bestArea = -1;
    let bestDistance = Infinity;
    const cx = rect.x + rect.width / 2;
    const cy = rect.y + rect.height / 2;
    for (const d of displays) {
        const area = overlapArea(rect, d);
        const dx = Math.max(d.x - cx, 0, cx - (d.x + d.width));
        const dy = Math.max(d.y - cy, 0, cy - (d.y + d.height));
        const distance = dx * dx + dy * dy;
        if (area > bestArea || (area === bestArea && distance < bestDistance)) {
            best = d;
            bestArea = area;
            bestDistance = distance;
        }
    }
    return best;
}
/** The edge a pill holds on to: the right one if its centre is on the right half of its display. */
function pillSide(rest, displays) {
    const display = displayForRect(rest, displays);
    if (!display)
        return 'right';
    return rest.x + rest.width / 2 >= display.x + display.width / 2 ? 'right' : 'left';
}
/** `rest` with another size, keeping its top and its anchored edge where they are. */
function anchoredRest(rest, size, side) {
    return {
        x: side === 'right' ? rest.x + rest.width - size.width : rest.x,
        y: rest.y,
        width: size.width,
        height: size.height,
    };
}
/** `rest` moved to lie entirely inside `display` (its left / top edge if it doesn't fit). */
function clampRest(rest, display) {
    if (!display)
        return rest;
    const x = Math.max(display.x, Math.min(rest.x, display.x + display.width - rest.width));
    const y = Math.max(display.y, Math.min(rest.y, display.y + display.height - rest.height));
    return x === rest.x && y === rest.y ? rest : { ...rest, x, y };
}
/**
 * `rest` with another size, anchored as a pill of its side, and inside the display it is on:
 * one that stuck out of an edge could end up entirely outside when it gets narrower.
 */
function resizedRest(rest, size, side, displays) {
    return clampRest(anchoredRest(rest, size, side), displayForRect(rest, displays));
}
/**
 * Where a remembered pill goes now: same place, today's size. Its stored size may be any
 * (another title then, or a pill of an older version, which was 220 px wide or resized).
 */
function restoredPillRest(remembered, size, displays) {
    return resizedRest(remembered, size, pillSide(remembered, displays), displays);
}
/**
 * The next free spot of the default stack: right-aligned column at the top-right of the
 * work area, below the lowest pill already in it. `others` = rest rects of the folded pills;
 * the column is told by their RIGHT edge (their widths differ).
 */
function stackedPillRest(workArea, size, others) {
    const right = workArea.x + workArea.width - exports.PILL_STACK_MARGIN;
    let y = workArea.y + exports.PILL_STACK_TOP;
    for (const o of others) {
        const onWorkArea = o.y < workArea.y + workArea.height && o.y + o.height > workArea.y;
        if (onWorkArea && Math.abs(o.x + o.width - right) < 20)
            y = Math.max(y, o.y + o.height + exports.PILL_STACK_GAP);
    }
    return { x: right - size.width, y, width: size.width, height: size.height };
}
/**
 * The window around a pill, per platform.
 *
 * `bothSlots`: a pill dragged across the middle of the screen changes side without moving its
 * window (no jump). Not on Linux, where a window manager can refuse a window partly off-screen
 * (the pill sits 8px from the edge) and the room is dead to clicks if the shape isn't honoured.
 *
 * `margin`: on Windows the inner 5px of a window are its resize border, which takes hover and
 * clicks, and there is no turning it off (`setResizable` brings the system frame back, see
 * `.agents/context/desktop/windows.md` § "Bordes de redimensionar y `setResizable` (Windows)"):
 * they are left out of the visible region. The window also can't be shorter than 39px
 * there: with a small UI text size, the rows below the pill are more than these 6.
 */
function pillFrame(platform) {
    return { bothSlots: platform !== 'linux', margin: platform === 'win32' ? 6 : 0 };
}
/** Where the rest rect starts inside the window. */
function pillOffset(size, side, frame) {
    return { x: frame.margin + (frame.bothSlots || side === 'right' ? size.slot : 0), y: frame.margin };
}
function pillWindowRect(rest, size, side, frame) {
    const offset = pillOffset(size, side, frame);
    return {
        x: rest.x - offset.x,
        y: rest.y - offset.y,
        width: size.width + size.slot * (frame.bothSlots ? 2 : 1) + frame.margin * 2,
        height: size.height + frame.margin * 2,
    };
}
/** Inverse of `pillWindowRect`: the rest rect of a pill whose window is at `origin`. */
function pillRestFromWindow(origin, size, side, frame) {
    const offset = pillOffset(size, side, frame);
    return { x: origin.x + offset.x, y: origin.y + offset.y, width: size.width, height: size.height };
}
/** The visible part of a pill: `reveal` 0 = at rest … 1 = expanded, growing away from its side. */
function pillClip(size, side, frame, reveal) {
    const extra = Math.round(size.slot * Math.min(1, Math.max(0, reveal)));
    const offset = pillOffset(size, side, frame);
    return {
        x: side === 'right' ? offset.x - extra : offset.x,
        y: offset.y,
        width: size.width + extra,
        height: size.height,
        radii: exports.PILL_RADII,
    };
}
// Slack of isOutsidePill: at a fractional scale the cursor and the window round differently.
const OUTSIDE_TOLERANCE = 1;
/** Whether `point` (screen DIPs) is off the expanded pill whose window is at `origin`. */
function isOutsidePill(point, origin, size, side, frame) {
    const clip = pillClip(size, side, frame, 1);
    const x = point.x - origin.x - clip.x;
    const y = point.y - origin.y - clip.y;
    const t = OUTSIDE_TOLERANCE;
    return x < -t || y < -t || x >= clip.width + t || y >= clip.height + t;
}
/**
 * The bounds of a window in the DIPs it was given, undoing the rounding of the OS. At a
 * fractional scale `getBounds()` doesn't give back what `setBounds()` got (DIP → px → DIP),
 * so feeding one into the other makes the window creep and grow. `set` = what it was given,
 * `reported` = what it said right after, `now` = what it says: whatever hasn't changed since
 * is still what it was given.
 */
function logicalBounds(now, last) {
    if (!last)
        return now;
    const { set, reported } = last;
    const moved = now.x !== reported.x || now.y !== reported.y;
    const resized = now.width !== reported.width || now.height !== reported.height;
    return {
        x: moved ? now.x : set.x,
        y: moved ? now.y : set.y,
        width: resized ? now.width : set.width,
        height: resized ? now.height : set.height,
    };
}
const lerp = (a, b, t) => Math.round(a + (b - a) * t);
function lerpRect(a, b, t) {
    return {
        x: lerp(a.x, b.x, t),
        y: lerp(a.y, b.y, t),
        width: lerp(a.width, b.width, t),
        height: lerp(a.height, b.height, t),
    };
}
function lerpClip(a, b, t) {
    return {
        ...lerpRect(a, b, t),
        radii: {
            tl: lerp(a.radii.tl, b.radii.tl, t),
            tr: lerp(a.radii.tr, b.radii.tr, t),
            br: lerp(a.radii.br, b.radii.br, t),
            bl: lerp(a.radii.bl, b.radii.bl, t),
        },
    };
}
// How much a corner of radius `r` cuts off a row whose distance to its edge is `row` px.
function cornerInset(r, row) {
    if (row >= r)
        return 0;
    const d = r - row - 0.5;
    return Math.max(0, r - Math.round(Math.sqrt(Math.max(0, r * r - d * d))));
}
/**
 * A rounded rectangle as a list of horizontal strips for `win.setShape()`, with a radius per
 * corner. Equal consecutive rows are merged into one rect.
 */
function roundedRegion(clip) {
    const { x, width, height } = clip;
    if (width <= 0 || height <= 0)
        return [];
    const max = Math.min(Math.floor(width / 2), Math.floor(height / 2));
    const tl = Math.min(clip.radii.tl, max);
    const tr = Math.min(clip.radii.tr, max);
    const br = Math.min(clip.radii.br, max);
    const bl = Math.min(clip.radii.bl, max);
    const rects = [];
    for (let y = 0; y < height; y++) {
        const left = Math.max(cornerInset(tl, y), cornerInset(bl, height - 1 - y));
        const right = Math.max(cornerInset(tr, y), cornerInset(br, height - 1 - y));
        const row = { x: x + left, y: clip.y + y, width: width - left - right, height: 1 };
        const last = rects[rects.length - 1];
        if (last && last.x === row.x && last.width === row.width)
            last.height++;
        else
            rects.push(row);
    }
    return rects;
}
