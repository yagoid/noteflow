"use strict";
// The merge of a section (and of agent.md) two devices changed — pure text in,
// text out. NO IMPORTS: this file is the only source. The app's main process
// imports it, cli/noteflow.js carries it transpiled
// (scripts/gen-cli-section-merge.cjs; tests/cli/sectionMergeGenerated.test.ts
// fails when that copy is stale) and the phone validates its port against
// tests/sync/vectors/section-merge.json.
//
// Model: a section is a flat sequence of BLOCKS — a list item with its
// continuation lines, a loose line, a heading, a table, a code fence, a drawing,
// an existing ⚠️ block (opaque) — separated by blank lines, which belong to the
// place between two blocks and not to any of them. Each block of the base is
// found in both sides (its 🤖 id, its text, or a clear edit of it) and then:
//   - membership: added on a side → stays; deleted on one → goes, unless the
//     other side changed it (an edit beats a deletion);
//   - attributes: indentation, bullet, box, marker and text of an item are five
//     three-way merges, so ticking a task and editing it never clash;
//   - order: three-way for each PAIR of blocks.
// Only the same text written differently on both sides is a conflict: that block
// alone goes between ⚠️ markers, with the 🤖 id on its first version.
//
// What the result promises (checked in tests/sync/sectionMerge*.test.ts):
//   - no text of either side is lost (there is a net behind the algorithm too);
//   - the same result with the sides swapped, but for the labels;
//   - merging the result again with either side gives the result.
Object.defineProperty(exports, "__esModule", { value: true });
exports.AGENT_DOC_KEYS = exports.DEFAULT_SECTION_CONFLICT_LABELS = void 0;
exports.mergeSectionText = mergeSectionText;
exports.agentClaimToken = agentClaimToken;
exports.agentClaimId = agentClaimId;
exports.mergeAgentDoc = mergeAgentDoc;
/** Fallback when the caller passes no labels (tests, before main injects them): device-neutral. */
exports.DEFAULT_SECTION_CONFLICT_LABELS = {
    local: '⚠️ Sync conflict — version from the merging device:',
    remote: '⚠️ Sync conflict — version already synced:',
    end: '⚠️ End of sync conflict',
};
/** Lines WITHOUT their terminators (LF or CRLF), its line ending and whether it ends with one. */
function splitLines(source) {
    const bom = source.startsWith('\uFEFF');
    const text = bom ? source.slice(1) : source;
    if (text === '')
        return { bom, lines: [], eol: null, finalNewline: false };
    const eol = text.includes('\r\n') ? '\r\n' : text.includes('\n') ? '\n' : null;
    const lines = text.split(/\r?\n/);
    const finalNewline = lines[lines.length - 1] === '';
    if (finalNewline)
        lines.pop();
    return { bom, lines, eol, finalNewline };
}
const isBlank = (line) => line.trim() === '';
function sameLines(a, b) {
    return a.length === b.length && a.every((l, i) => l === b[i]);
}
/** Three-way pick of one value; `tie` when both sides changed it differently (or the base is unknown: undefined). */
function three(b, l, r, tie) {
    if (l === r)
        return l;
    if (b !== undefined && l === b)
        return r;
    if (b !== undefined && r === b)
        return l;
    return tie(l, r);
}
const smaller = (a, b) => (a <= b ? a : b);
// ── Diff ─────────────────────────────────────────────────────────────────────
/** Above this many differing entries the middle of a diff is not aligned (bounded time and memory). */
const MAX_EDIT_DISTANCE = 1000;
/** Myers diff of the middle (no common prefix / suffix): matched index pairs, ascending. */
function myersMatches(a, b) {
    const n = a.length;
    const m = b.length;
    if (n === 0 || m === 0)
        return [];
    const max = n + m;
    const off = max + 1;
    const v = new Int32Array(2 * max + 3);
    const trace = [];
    let found = -1;
    for (let d = 0; d <= max && found < 0; d++) {
        if (d > MAX_EDIT_DISTANCE)
            return [];
        // State before step d, window k ∈ [-d-1, d+1] (what the backtrack reads).
        trace.push(v.slice(off - d - 1, off + d + 2));
        for (let k = -d; k <= d; k += 2) {
            let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
            let y = x - k;
            while (x < n && y < m && a[x] === b[y]) {
                x++;
                y++;
            }
            v[off + k] = x;
            if (x >= n && y >= m) {
                found = d;
                break;
            }
        }
    }
    const out = [];
    let x = n;
    let y = m;
    for (let d = found; d >= 0; d--) {
        const w = trace[d];
        const at = (k) => w[k + d + 1];
        const k = x - y;
        const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
        const prevX = at(prevK);
        const prevY = prevX - prevK;
        while (x > prevX && y > prevY) {
            out.push([x - 1, y - 1]);
            x--;
            y--;
        }
        x = prevX;
        y = prevY;
    }
    return out.reverse();
}
/** Entries of a diff (both sides) above which it is worth looking at what they share first. */
const LONG_DIFF = 400;
/** Longest-common-subsequence matches of two arrays (index pairs, ascending). */
function lcs(a, b) {
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start])
        start++;
    let endA = a.length;
    let endB = b.length;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
        endA--;
        endB--;
    }
    const out = [];
    for (let i = 0; i < start; i++)
        out.push([i, i]);
    // In a long one, what only one of them has is left out first: it is in no match, and it is what costs.
    const all = endA - start + endB - start <= LONG_DIFF;
    const common = (t, from, to, other) => Array.from({ length: to - from }, (_, i) => from + i).filter((i) => all || other.has(t[i]));
    const ia = common(a, start, endA, new Set(all ? [] : b.slice(start, endB)));
    const ib = common(b, start, endB, new Set(all ? [] : a.slice(start, endA)));
    for (const [i, j] of myersMatches(ia.map((i) => a[i]), ib.map((j) => b[j])))
        out.push([ia[i], ib[j]]);
    for (let i = 0; i < a.length - endA; i++)
        out.push([endA + i, endB + i]);
    return out;
}
// ── Words, and how many may be compared ──────────────────────────────────────
// State of the merge in course (it is synchronous; every entry point resets it).
/** The label lines this merge writes (a caller's own texts are labels too). */
let ownLabels = new Set();
let ownEnd = '';
/** Word → number, for this merge. */
const vocabulary = new Map();
const isNumberWord = [];
let tally = new Int32Array(1024);
const lineWordCache = new Map();
/** Words still to be compared in this pass: past it nothing is alike any more (the same for both orders of the sides). */
let budget = 0;
const PASS_BUDGET = 15000000;
function resetMerge(labels) {
    ownLabels = new Set(labels);
    ownEnd = labels[2] ?? '';
    vocabulary.clear();
    isNumberWord.length = 0;
    lineWordCache.clear();
    budget = PASS_BUDGET;
}
function wordIds(text) {
    const words = text.match(/[\p{L}\p{N}_]+/gu) ?? text.match(/\S+/g) ?? [];
    const out = new Int32Array(words.length);
    words.forEach((w, i) => {
        let id = vocabulary.get(w);
        if (id === undefined) {
            id = vocabulary.size;
            vocabulary.set(w, id);
            isNumberWord.push(/^\d+$/.test(w));
            if (id >= tally.length) {
                const bigger = new Int32Array(tally.length * 2);
                bigger.set(tally);
                tally = bigger;
            }
        }
        out[i] = id;
    });
    return out;
}
function lineWords(line) {
    let w = lineWordCache.get(line);
    if (!w) {
        w = wordIds(line);
        lineWordCache.set(line, w);
    }
    return w;
}
const UNLIKE = { dice: 0, contained: false, sameNumbers: true };
function compareWords(a, b) {
    const total = a.length + b.length;
    // Too different in length to be alike whatever they say.
    if (a.length === 0 || b.length === 0 || 10 * Math.min(a.length, b.length) < total)
        return UNLIKE;
    budget -= total;
    if (budget < 0)
        return UNLIKE;
    let common = 0;
    let sameNumbers = true;
    for (let i = 0; i < a.length; i++)
        tally[a[i]]++;
    for (let i = 0; i < b.length; i++) {
        const w = b[i];
        if (tally[w] > 0) {
            tally[w]--;
            common++;
        }
        else if (isNumberWord[w])
            sameNumbers = false;
    }
    for (let i = 0; i < a.length; i++) {
        const w = a[i];
        if (tally[w] > 0 && isNumberWord[w])
            sameNumbers = false;
        tally[w] = 0;
    }
    return { dice: (2 * common) / total, contained: common === Math.min(a.length, b.length), sameNumbers };
}
const lineLikeness = (a, b, least = 0.5) => {
    const { dice } = compareWords(lineWords(a), lineWords(b));
    return dice >= least ? dice : 0;
};
/**
 * For each base line, the line of each side it became (-1 = gone), in order: the
 * same lines; between them the ones alike enough — to the base line, or to what
 * the other side made of it —; what is left, one by one. A line new on both sides
 * became of one base line on both, or of none.
 */
function alignLines(base, x, y) {
    const to = [new Int32Array(base.length).fill(-1), new Int32Array(base.length).fill(-1)];
    const texts = [x, y];
    const same = [lcs(base, x), lcs(base, y)];
    for (const i of [0, 1])
        for (const [b, s] of same[i])
            to[i][b] = s;
    const tie = [new Map(), new Map()];
    const old = [new Set(same[0].map(([, s]) => s)), new Set(same[1].map(([, s]) => s))];
    for (const [s, t] of lcs(x, y)) {
        if (old[0].has(s) || old[1].has(t))
            continue;
        tie[0].set(s, t);
        tie[1].set(t, s);
    }
    /** Is there room for line s of a side at base line b (lines never cross)? */
    const room = (i, b, s) => {
        for (let k = b - 1; k >= 0; k--)
            if (to[i][k] >= 0) {
                if (to[i][k] >= s)
                    return false;
                break;
            }
        for (let k = b + 1; k < base.length; k++)
            if (to[i][k] >= 0) {
                if (to[i][k] <= s)
                    return false;
                break;
            }
        return true;
    };
    const fits = (i, b, s) => {
        const o = i === 0 ? 1 : 0;
        const t = tie[i].get(s);
        return t === undefined || (to[o][b] < 0 ? room(o, b, t) : to[o][b] === t);
    };
    const set = (i, b, s) => {
        if (to[i][b] >= 0 || !room(i, b, s) || !fits(i, b, s))
            return;
        to[i][b] = s;
        const t = tie[i].get(s);
        if (t !== undefined)
            to[i === 0 ? 1 : 0][b] = t;
    };
    const holes = (i) => {
        const out = [];
        let b0 = 0;
        let s0 = 0;
        for (let b = 0; b <= base.length; b++) {
            const s1 = b < base.length ? to[i][b] : texts[i].length;
            if (s1 < 0)
                continue;
            if (b > b0 && s1 > s0)
                out.push({ bs: range(b0, b), ss: range(s0, s1) });
            b0 = b + 1;
            s0 = s1 + 1;
        }
        return out;
    };
    const both = (fn) => {
        for (const i of [0, 1])
            for (const h of holes(i))
                fn(i, h);
    };
    const align = (i, h, sim) => {
        const size = { a: (b) => lineWords(base[b]).length, b: (s) => lineWords(texts[i][s]).length };
        for (const [b, s] of alignHole(h.bs, h.ss, (b, s) => (fits(i, b, s) ? sim(b, s) : 0), size))
            set(i, b, s);
    };
    both((i, h) => align(i, h, (b, s) => lineLikeness(base[b], texts[i][s])));
    both((i, h) => { if (h.bs.length === h.ss.length)
        h.bs.forEach((b, k) => set(i, b, h.ss[k])); });
    both((i, h) => {
        const o = i === 0 ? 1 : 0;
        align(i, h, (b, s) => (to[o][b] >= 0 ? lineLikeness(texts[o][to[o][b]], texts[i][s]) : 0));
    });
    // What has anything in common, then what is left as it comes.
    both((i, h) => align(i, h, (b, s) => lineLikeness(base[b], texts[i][s], 0.01)));
    both((i, h) => {
        let k = 0;
        for (const s of h.ss) {
            while (k < h.bs.length && to[i][h.bs[k]] >= 0)
                k++;
            if (k < h.bs.length && fits(i, h.bs[k], s))
                set(i, h.bs[k++], s);
        }
    });
    return to;
}
const range = (from, to) => Array.from({ length: Math.max(0, to - from) }, (_, k) => from + k);
/**
 * Three-way merge of plain lines (code, the lines inside one item),
 * line by line: contiguous changes do not clash. `mergeLine` settles one line
 * both sides changed; null = it can't, and the merge fails (null). An edited line
 * beats its deletion. What both inserted in one place is kept in an order
 * that does not depend on which side is which.
 */
function mergeLines(base, l, r, mergeLine) {
    const [tl, tr] = alignLines(base, l, r);
    // A line one side moved and the other edited would be there twice, in two versions.
    if (movedAndEdited(base, l, tl, r, tr) || movedAndEdited(base, r, tr, l, tl))
        return null;
    const out = [];
    let b0 = 0;
    let l0 = 0;
    let r0 = 0;
    /** Lines of a side between two lines both have: the new ones and the edited ones the other side deleted. */
    const own = (side, to, from, end, b1) => {
        const baseOf = new Map();
        for (let b = b0; b < b1; b++)
            if (to[b] >= 0)
                baseOf.set(to[b], b);
        const run = [];
        for (let k = from; k < end; k++) {
            const b = baseOf.get(k);
            if (b === undefined || base[b] !== side[k])
                run.push(side[k]);
        }
        return run;
    };
    for (let b = 0; b <= base.length; b++) {
        const last = b === base.length;
        if (!last && (tl[b] < 0 || tr[b] < 0))
            continue;
        const l1 = last ? l.length : tl[b];
        const r1 = last ? r.length : tr[b];
        const x = own(l, tl, l0, l1, b);
        const y = own(r, tr, r0, r1, b);
        let i = 0;
        let j = 0;
        for (const [p, q] of [...lcs(x, y), [x.length, y.length]]) {
            const [mx, my] = [x.slice(i, p), y.slice(j, q)];
            if (mx.join('\n') <= my.join('\n'))
                out.push(...mx, ...my);
            else
                out.push(...my, ...mx);
            if (p < x.length)
                out.push(x[p]);
            i = p + 1;
            j = q + 1;
        }
        if (last)
            break;
        const [lb, ll, lr] = [base[b], l[l1], r[r1]];
        const line = ll === lr || lr === lb ? ll : ll === lb ? lr : mergeLine(lb, ll, lr);
        if (line === null)
            return null;
        out.push(line);
        b0 = b + 1;
        l0 = l1 + 1;
        r0 = r1 + 1;
    }
    return out;
}
const noLine = () => null;
/** Lines of a side no base line became, by text. */
function newLines(side, to) {
    const matched = new Set(to);
    return new Set(side.filter((_, k) => !matched.has(k)));
}
function movedAndEdited(base, side, to, other, otherTo) {
    let fresh = null;
    for (let b = 0; b < base.length; b++) {
        if (to[b] >= 0 || otherTo[b] < 0 || other[otherTo[b]] === base[b] || base[b].trim().length < 3)
            continue;
        fresh ?? (fresh = newLines(side, to));
        if (fresh.has(base[b]))
            return true;
    }
    return false;
}
const ITEM_RE = /^([ \t]*)([-*+]|(\d+)\.)(?=[ \t]|$)(.*)$/;
const BOX_RE = /^([ \t]\[)([ xX])(\])(?= |$)/;
const MARKER_RE = /(^|[ \t])\u{1F916}([a-z0-9]{5}):([A-Za-z][A-Za-z0-9_-]*)(?=[ \t]|$)/u;
const FENCE_RE = /^[ \t]*(`{3,}|~{3,})(.*)$/;
const HEAD_RE = /^#{1,6}[ \t]/;
const MARK_RE = /^[ \t]*<!--/;
const TABLE_RE = /^[ \t]*\|/;
// The lines of a ⚠️ block, as every client has written them (electron/i18n.ts,
// cli/noteflow.js and the phone, English and Spanish, since 5228a83) — and only
// those: any other `> ⚠️ …` is a quote of the user. Text after the label is a note
// someone wrote on it.
const WHEN = '(?: \\(\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d\\))?';
const VERSION_RE = new RegExp(`^>[ \\t]*\u26A0\uFE0F? (?:Sync conflict${WHEN} \u2014 (?:version already synced|this device[\u2019']s version|version from [^:]+)` +
    `|Conflicto de sincronizaci\u00F3n${WHEN} \u2014 (?:versi\u00F3n ya sincronizada|versi\u00F3n de [^:]+)):(.*)$`);
const END_RE = /^>[ \t]*\u26A0\uFE0F? (?:End of sync conflict|Fin del conflicto de sincronizaci\u00F3n)(?![\p{L}\p{N}_])(.*)$/u;
function labelOf(line) {
    if (line[0] !== '>')
        return null;
    if (ownLabels.has(line))
        return { end: line === ownEnd, note: '' };
    const v = VERSION_RE.exec(line);
    if (v)
        return { end: false, note: v[1].trim() };
    const e = END_RE.exec(line);
    return e ? { end: true, note: e[1].trim() } : null;
}
const isLabel = (line) => labelOf(line) !== null;
const markerId = (b) => b.marker.slice(0, 5);
// What the app keeps apart from a task's text (src/lib/markdownInline.ts), written in this order before the 🤖 marker.
const NOTES = [
    ['due', /(^|[ \t])(\u{1F4C5}\d{4}-\d{2}-\d{2})(?=[ \t]|$)/u],
    ['alarm', /(^|[ \t])(\u23F0\d{2}:\d{2})(?=[ \t]|$)/u],
    ['rank', /(^|[ \t])(\u{1F53A}(?:low|medium|high))(?=[ \t]|$)/u],
];
function parseHead(line) {
    const m = ITEM_RE.exec(line);
    const ordered = m[3] !== undefined;
    let rest = m[4];
    let box = '';
    const bm = ordered ? null : BOX_RE.exec(rest);
    if (bm) {
        box = bm[2] === ' ' ? ' ' : 'x';
        rest = rest.slice(bm[0].length);
    }
    const mk = MARKER_RE.exec(rest);
    const head = {
        indent: m[1],
        bullet: ordered ? 'ol' : m[2],
        ord: m[3] ?? '',
        box,
        marker: mk ? `${mk[2]}:${mk[3]}` : '',
        due: '',
        alarm: '',
        rank: '',
        body: mk ? withoutMarker(rest) : rest,
    };
    if (box) {
        for (const [name, re] of NOTES) {
            const note = re.exec(head.body);
            if (!note)
                continue;
            head[name] = note[2];
            head.body = trimEnd(head.body.replace(re, ''));
        }
    }
    return head;
}
/** Text without its first marker (and the blanks around it at either end), as `task dismiss` leaves it. */
function withoutMarker(text) {
    return trimEnd(text.replace(MARKER_RE, ''));
}
/** An item's first line with these attributes; what already is so stays as written. */
function dress(line, want) {
    const p = parseHead(line);
    const m = ITEM_RE.exec(line);
    const bullet = p.bullet === want.bullet && (want.bullet !== 'ol' || p.ord === want.ord) ? m[2] : want.bullet === 'ol' ? `${want.ord}.` : want.bullet;
    let rest = m[4];
    let open = '';
    if (p.box) {
        open = BOX_RE.exec(rest)[0];
        rest = rest.slice(open.length);
    }
    if (p.box !== want.box)
        open = want.box ? ` [${want.box}]` : '';
    const adds = NOTES.some(([name]) => !p[name] && want[name]);
    if (adds) {
        // A new annotation: all of them at the end, in order, and the marker last.
        rest = [trimEnd(p.body), ...NOTES.map(([name]) => want[name]), want.marker ? `\u{1F916}${want.marker}` : ''].filter((v, i) => i === 0 || v !== '').join(' ');
        return want.indent + bullet + open + rest;
    }
    for (const [name, re] of NOTES) {
        if (p[name] !== want[name])
            rest = want[name] ? rest.replace(re, (_m, sp) => `${sp}${want[name]}`) : trimEnd(rest.replace(re, ''));
    }
    if (p.marker !== want.marker) {
        if (p.marker && want.marker) {
            rest = rest.replace(MARKER_RE, (_m, sp) => `${sp}\u{1F916}${want.marker}`);
        }
        else if (p.marker) {
            rest = withoutMarker(rest);
        }
        else {
            rest = `${trimEnd(rest)} \u{1F916}${want.marker}`;
        }
    }
    return want.indent + bullet + open + rest;
}
/** A head line with every attribute neutral: what two versions of a text are compared by. */
const PLAIN = { indent: '', bullet: '-', ord: '', box: '', marker: '', due: '', alarm: '', rank: '' };
/** Text without the blanks at its end (no regular expression: those are quadratic on a long run of blanks). */
function trimEnd(s) {
    let n = s.length;
    while (n > 0 && (s[n - 1] === ' ' || s[n - 1] === '\t'))
        n--;
    return n === s.length ? s : s.slice(0, n);
}
/** A one-line HTML comment at column 0: its name (`kanban`, `/drawing`…) and what follows it. */
function commentOf(line) {
    if (!line.startsWith('<!--'))
        return null;
    const t = trimEnd(line);
    if (t.length < 7 || !t.endsWith('-->'))
        return null;
    const inner = t.slice(4, -3).trim();
    const m = /^\/?[\w-]+/.exec(inner);
    if (!m || inner.includes('-->'))
        return null;
    const rest = inner.slice(m[0].length);
    return rest === '' || rest[0] === ' ' || rest[0] === '\t' ? { name: m[0], rest: rest.trim() } : null;
}
function makeItem(lines) {
    const p = parseHead(lines[0]);
    const key = [p.body.trim(), ...lines.slice(1).map(trimEnd)].join('\n');
    return { kind: 'item', lines, key, id: `item\n${key}`, level: p.indent.length, indent: p.indent, bullet: p.bullet, ord: p.ord, box: p.box, marker: p.marker, due: p.due, alarm: p.alarm, rank: p.rank };
}
function plain(kind, lines) {
    const key = kind === 'conflict' ? conflictKey(lines) : lines.map(trimEnd).join('\n');
    return { kind, lines, key, id: `${kind}\n${key}`, level: -1, indent: '', bullet: '', ord: '', box: '', marker: '', due: '', alarm: '', rank: '' };
}
/** A ⚠️ block without the device and the time of its labels (they change from one merge to another). */
function conflictKey(lines) {
    return lines.map((l) => {
        const label = labelOf(l);
        return label ? `> ${label.note}` : trimEnd(l);
    }).join('\n');
}
/** Can `line` carry on the text of the list item right above it? (agentTaskContinues; a heading, a table and a quote stay on their own.) */
function continues(line) {
    if (isBlank(line) || ITEM_RE.test(line) || MARK_RE.test(line) || HEAD_RE.test(line) || TABLE_RE.test(line) || /^[ \t]*>/.test(line))
        return false;
    return !opensFence(line);
}
function opensFence(line) {
    const f = FENCE_RE.exec(line);
    return !!f && !(f[1][0] === '`' && f[2].includes('`'));
}
/** Index after the line that closes the fence opened at `i`, or -1. */
function fenceEnd(lines, i) {
    const f = FENCE_RE.exec(lines[i]);
    for (let j = i + 1; j < lines.length; j++) {
        const c = FENCE_RE.exec(lines[j]);
        if (c && c[1][0] === f[1][0] && c[1].length >= f[1].length && !c[2].trim())
            return j + 1;
    }
    return -1;
}
/** Index after the drawing block opened at `i` (its markers around one closed fence), or -1. */
function drawingEnd(lines, i) {
    let j = i + 1;
    while (j < lines.length && isBlank(lines[j]))
        j++;
    if (j >= lines.length || !opensFence(lines[j]))
        return -1;
    j = fenceEnd(lines, j);
    if (j < 0)
        return -1;
    while (j < lines.length && isBlank(lines[j]))
        j++;
    const close = j < lines.length ? commentOf(lines[j]) : null;
    return close && close.name === '/drawing' && close.rest === '' ? j + 1 : -1;
}
/** The label lines of a text, in order. */
function labelsOf(lines) {
    const out = [];
    lines.forEach((l, i) => {
        const label = labelOf(l);
        if (label)
            out.push({ i, end: label.end });
    });
    return out;
}
/** How many labels a ⚠️ block may have (nested ones included): bounds the search for its end. */
const MAX_LABELS = 600;
/**
 * Line index after the ⚠️ block whose first label is labels[k], or -1 (a label on
 * its own). Every block has two version labels and one end: the block closes
 * where those counts balance — so a block an older client nested inside another
 * one is part of it, whichever version label comes first.
 */
function conflictEnd(labels, k) {
    let open = 0;
    let ends = 0;
    for (let j = k; j < labels.length && j < k + MAX_LABELS; j++) {
        if (!labels[j].end) {
            open++;
            continue;
        }
        ends++;
        if (open === 2 * ends)
            return labels[j].i + 1;
        if (open < 2 * ends)
            return -1;
    }
    return -1;
}
/** `fences`: code fences are blocks (false when some text leaves one open — see mergeTexts). */
function tokenize(lines, fences) {
    const labels = labelsOf(lines);
    let nextLabel = 0;
    const blocks = [];
    const gaps = [];
    let gap = [];
    const push = (b) => {
        blocks.push(b);
        gaps.push(gap);
        gap = [];
    };
    const n = lines.length;
    let i = 0;
    while (i < n) {
        const line = lines[i];
        if (isBlank(line)) {
            gap.push(line);
            i++;
            continue;
        }
        while (nextLabel < labels.length && labels[nextLabel].i < i)
            nextLabel++;
        if (nextLabel < labels.length && labels[nextLabel].i === i) {
            const end = conflictEnd(labels, nextLabel);
            if (end > 0)
                push(plain('conflict', lines.slice(i, end)));
            else
                push(plain('warn', [line]));
            i = end > 0 ? end : i + 1;
            continue;
        }
        if (fences && commentOf(line)?.name === 'drawing') {
            const end = drawingEnd(lines, i);
            if (end > 0) {
                push(plain('drawing', lines.slice(i, end)));
                i = end;
                continue;
            }
        }
        if (fences && opensFence(line)) {
            const end = fenceEnd(lines, i);
            if (end > 0) {
                push(plain('fence', lines.slice(i, end)));
                i = end;
                continue;
            }
        }
        if (ITEM_RE.test(line)) {
            let j = i + 1;
            while (j < n && continues(lines[j]))
                j++;
            push(makeItem(lines.slice(i, j)));
            i = j;
            continue;
        }
        if (TABLE_RE.test(line)) {
            let j = i + 1;
            while (j < n && TABLE_RE.test(lines[j]))
                j++;
            push(plain('table', lines.slice(i, j)));
            i = j;
            continue;
        }
        push(plain(HEAD_RE.test(line) ? 'head' : MARK_RE.test(line) ? 'mark' : 'line', [line]));
        i++;
    }
    gaps.push(gap);
    return { blocks, gaps };
}
/** Does the text leave a code fence open? (Then no text of the merge gets fence blocks: one would swallow the rest of the section.) */
function leavesFenceOpen(lines) {
    for (let i = 0; i < lines.length; i++) {
        if (!opensFence(lines[i]))
            continue;
        const end = fenceEnd(lines, i);
        if (end < 0)
            return true;
        i = end - 1;
    }
    return false;
}
const keyOf = (b) => b.id;
/** Texts and agent ids of the lines inside a ⚠️ block (any depth). */
function insideOf(b) {
    if (b.inside)
        return b.inside;
    const body = b.lines.filter((l) => !isLabel(l));
    const doc = tokenize(body, !leavesFenceOpen(body));
    const inside = { keys: new Set(), ids: new Set() };
    for (const x of doc.blocks) {
        inside.keys.add(keyOf(x));
        if (x.marker)
            inside.ids.add(markerId(x));
    }
    b.inside = inside;
    return inside;
}
/** Blocks by text and by 🤖 id, to find the ones a ⚠️ block holds. */
class Held {
    constructor() {
        this.at = new Map();
    }
    add(b, i) {
        const put = (k) => {
            const list = this.at.get(k);
            if (list)
                list.push(i);
            else
                this.at.set(k, [i]);
        };
        put(keyOf(b));
        if (b.marker)
            put(`id ${markerId(b)}`);
    }
    /** Those `c` holds, in order. */
    all(c) {
        const inside = insideOf(c);
        const out = new Set();
        for (const k of inside.keys)
            for (const i of this.at.get(k) ?? [])
                out.add(i);
        for (const id of inside.ids)
            for (const i of this.at.get(`id ${id}`) ?? [])
                out.add(i);
        return [...out].sort((p, q) => p - q);
    }
    first(c, ok) {
        return this.all(c).find(ok) ?? -1;
    }
}
/** The two versions of a plain (not nested) ⚠️ block, without the blank lines around them; null for any other. */
function versionsOf(b) {
    const at = [];
    b.lines.forEach((l, i) => { if (isLabel(l))
        at.push(i); });
    if (at.length !== 3 || at[0] !== 0 || at[2] !== b.lines.length - 1)
        return null;
    const part = (from, to) => {
        const p = b.lines.slice(from + 1, to);
        while (p.length && isBlank(p[0]))
            p.shift();
        while (p.length && isBlank(p[p.length - 1]))
            p.pop();
        return p;
    };
    return { labels: at.map((i) => b.lines[i]), parts: [part(at[0], at[1]), part(at[1], at[2])] };
}
// ── Likeness ─────────────────────────────────────────────────────────────────
/** Anywhere in the section: almost the same text. */
const NEAR = 0.75;
/** …when the numbers in it differ ("PR 12" / "PR 14"). */
const NEAR_OTHER_NUMBERS = 0.85;
/** In the same place, between the same neighbours. */
const IN_PLACE = 0.65;
function wordsOf(b) {
    return (b.words ?? (b.words = wordIds(b.key)));
}
/** The words of an item's first line. */
function headWordsOf(b) {
    return (b.headWords ?? (b.headWords = b.kind === 'item' && b.lines.length > 1 ? wordIds(headOf(b)) : wordsOf(b)));
}
/** Two blocks, by their words: whole, or by their first line (an item is its first line; the lines under it come and go). */
function compareBlocks(a, b) {
    const whole = compareWords(wordsOf(a), wordsOf(b));
    if (a.kind !== 'item' || (a.lines.length === 1 && b.lines.length === 1))
        return whole;
    const head = compareWords(headWordsOf(a), headWordsOf(b));
    return head.dice > whole.dice ? head : whole;
}
/** Can one be the other, edited? (Comments and ⚠️ are only told by their whole text.) */
const comparable = (a, b) => a.kind === b.kind && a.kind !== 'conflict' && a.kind !== 'warn' && a.kind !== 'mark' && !apart(a, b);
/** What a task carries besides its text: date, time, importance and agent task. */
const notesOf = (b) => [b.due, b.alarm, b.rank, markerId(b)];
const NOTHING = notesOf({ due: '', alarm: '', rank: '', marker: '' }).join(' ');
/**
 * Two tasks of which the text is not enough to tell them, that carry something
 * different (one that only carries more may be the same one): never one and the same.
 */
function apart(a, b) {
    if (a.kind !== 'item' || b.kind !== 'item')
        return false;
    // (Two new texts may both be what their sides made of one task of the base.)
    if (a.twin !== 'several' && b.twin !== 'several' && !(a.twin === 'new' && b.twin === 'new'))
        return false;
    if (a.marker && markerId(a) === markerId(b))
        return false;
    let more = 0;
    for (const k of ['due', 'alarm', 'rank', 'marker']) {
        if (a[k] === b[k])
            continue;
        if (a[k] !== '' && b[k] !== '')
            return true;
        more |= a[k] !== '' ? 1 : 2;
    }
    return more === 3;
}
/**
 * The annotations of a task (date, time, importance) are attributes of it only
 * when its text says which task it is: there once at most in each text. When it
 * is there twice somewhere, or both sides wrote it anew (or nobody knows: no
 * base), two dates are two tasks.
 */
function markTwins(B, X, Y) {
    const count = (blocks) => {
        const c = new Map();
        for (const b of blocks)
            if (b.kind === 'item')
                c.set(headOf(b), (c.get(headOf(b)) ?? 0) + 1);
        return c;
    };
    const [cb, cx, cy] = [count(B ?? []), count(X), count(Y)];
    const n = (c, text) => c.get(text) ?? 0;
    for (const blocks of [B ?? [], X, Y]) {
        for (const b of blocks) {
            if (b.kind !== 'item')
                continue;
            const text = headOf(b);
            const several = n(cb, text) > 1 || n(cx, text) > 1 || n(cy, text) > 1;
            b.twin = several ? 'several' : n(cb, text) === 0 && n(cx, text) > 0 && n(cy, text) > 0 ? 'new' : '';
        }
    }
}
/** Who a block is: its kind and text, and the annotations when they are part of it. */
const tokenOf = (b) => (b.twin && notesOf(b).join(' ') !== NOTHING ? `${b.id}\n${notesOf(b).join(' ')}` : b.id);
/** Likeness of two versions wherever they are: 0 unless they are almost the same text. */
function nearness(a, b) {
    const { dice, sameNumbers } = compareBlocks(a, b);
    return dice >= (sameNumbers ? NEAR : NEAR_OTHER_NUMBERS) ? dice : 0;
}
/**
 * Likeness of two versions that stand in the same place: 0 when they are not
 * clearly one edited text. `other`: what the other side made of `a`.
 */
function likeness(a, b, other) {
    const { dice, contained, sameNumbers } = compareBlocks(a, b);
    let s = sameNumbers || dice >= NEAR ? dice : 0;
    // Another box or another agent task besides: some words in common are not enough (a box must never go to another line).
    const odd = a.kind === 'item' && ((a.box !== b.box && b.box !== other?.box) || (markerId(a) !== markerId(b) && (!other || markerId(other) !== markerId(b))));
    if (s < NEAR && odd)
        s = 0;
    if (s < IN_PLACE && sameNumbers) {
        if (contained)
            s = IN_PLACE;
        else {
            // A typo: nearly all the characters, at either end.
            const x = a.key;
            const y = b.key;
            const max = Math.max(x.length, y.length);
            const min = Math.min(x.length, y.length);
            if (min >= 4 && min >= 0.75 * max && budget > 0) {
                let p = 0;
                while (p < min && x[p] === y[p])
                    p++;
                let q = 0;
                while (q < min - p && x[x.length - 1 - q] === y[y.length - 1 - q])
                    q++;
                budget -= p + q;
                if (p + q >= 0.75 * max)
                    s = IN_PLACE;
            }
            // The same word, typed further.
            if (min >= 3 && !odd && (x.startsWith(y) || y.startsWith(x)) && !/\d$/.test(min === x.length ? x : y))
                s = IN_PLACE;
        }
    }
    // An item rewritten that keeps a continuation line of its own.
    if (s < IN_PLACE && a.lines.length > 1 && b.lines.length > 1 && a.lines.length * b.lines.length <= 400) {
        if (a.lines.slice(1).some((l) => l.trim().length >= 8 && b.lines.indexOf(l, 1) > 0))
            s = IN_PLACE;
    }
    return s >= IN_PLACE ? s : 0;
}
// ── Identity: which block of a side is which block of the base ───────────────
/** Positions of the longest increasing subsequence of `seq`. */
function longestRun(seq) {
    const tails = [];
    const prev = new Array(seq.length).fill(-1);
    for (let i = 0; i < seq.length; i++) {
        let lo = 0;
        let hi = tails.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (seq[tails[mid]] < seq[i])
                lo = mid + 1;
            else
                hi = mid;
        }
        if (lo > 0)
            prev[i] = tails[lo - 1];
        tails[lo] = i;
    }
    const keep = new Set();
    for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i])
        keep.add(i);
    return keep;
}
/** Length of the longest increasing subsequence that ends at each position. */
function runRanks(seq) {
    const tails = [];
    return seq.map((v) => {
        let lo = 0;
        let hi = tails.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (tails[mid] < v)
                lo = mid + 1;
            else
                hi = mid;
        }
        tails[lo] = v;
        return lo + 1;
    });
}
/** Positions that are in SOME longest increasing subsequence: the others moved, whichever way it is read. */
function inSomeRun(seq) {
    const n = seq.length;
    const up = runRanks(seq);
    const down = runRanks([...seq].reverse().map((v) => -v)).reverse();
    const best = up.reduce((p, q) => Math.max(p, q), 0);
    const out = new Set();
    for (let i = 0; i < n; i++)
        if (up[i] + down[i] - 1 === best)
            out.add(i);
    return out;
}
function idCounts(blocks) {
    const c = new Map();
    for (const b of blocks)
        if (b.marker)
            c.set(markerId(b), (c.get(markerId(b)) ?? 0) + 1);
    return c;
}
const pairUp = (m, s, b) => {
    m.toBase[s] = b;
    m.toSide[b] = s;
};
/** Of several with one text, how many are looked at for each one. */
const MAX_ALIKE = 40;
/** Exact identities: what stayed in order (by 🤖 id or text), then the id, the lines and the text anywhere. */
function matchExact(base, side) {
    const m = { toBase: new Int32Array(side.length).fill(-1), toSide: new Int32Array(base.length).fill(-1) };
    const cb = idCounts(base);
    const cs = idCounts(side);
    const sure = (b) => b.marker !== '' && cb.get(markerId(b)) === 1 && cs.get(markerId(b)) === 1;
    const tok = (b) => (sure(b) ? `id ${markerId(b)}` : tokenOf(b));
    // Of tasks with one text, only those that are not in two places.
    const placeB = placesOf(base, null);
    let placeS = placesOf(side, m);
    const elsewhere = (b, s) => {
        const p = placeB[b];
        const q = placeS[s];
        const differ = (i, k) => (i < 0 || m.toSide[i] >= 0) && k !== -1 && i !== k;
        return differ(p.parent, q.parent) || differ(p.head, q.head);
    };
    const twins = base.some((b) => b.twin === 'several');
    // Tasks with one text and not one box: the box tells them apart as well.
    const boxes = new Map();
    for (const b of base)
        if (b.twin === 'several')
            boxes.set(tokenOf(b), (boxes.get(tokenOf(b)) ?? b.box) === b.box ? b.box : 'both');
    const mixed = (b) => boxes.get(tokenOf(b)) === 'both';
    /** What is in the same order on both sides: blocks of which the text tells which they are, or (`several`) those of one text, each in its place. */
    const align = (of, several) => {
        const tb = base.map((b, i) => (m.toSide[i] >= 0 ? `#${i}` : of(b)));
        const ts = side.map((b, i) => (m.toBase[i] >= 0 ? `#${m.toBase[i]}` : of(b)));
        for (const [b, s] of lcs(tb, ts)) {
            if (m.toSide[b] >= 0 || m.toBase[s] >= 0 || (base[b].twin === 'several') !== several)
                continue;
            if (!several || (!apart(base[b], side[s]) && !elsewhere(b, s)))
                pairUp(m, s, b);
        }
    };
    align(tok, false);
    const by = (of, ok = () => true) => {
        const free = new Map();
        base.forEach((b, i) => {
            if (m.toSide[i] >= 0)
                return;
            const k = of(b, placeB[i]);
            if (k === null)
                return;
            const list = free.get(k);
            if (list)
                list.push(i);
            else
                free.set(k, [i]);
        });
        if (free.size === 0)
            return;
        side.forEach((b, s) => {
            if (m.toBase[s] >= 0)
                return;
            const k = of(b, placeS[s]);
            const list = k === null ? undefined : free.get(k);
            if (!list)
                return;
            for (let n = 0; n < list.length && n < MAX_ALIKE; n++) {
                if (apart(base[list[n]], b) || !ok(list[n], s))
                    continue;
                pairUp(m, s, list.splice(n, 1)[0]);
                break;
            }
        });
    };
    by((b) => (sure(b) ? markerId(b) : null));
    // An empty item is only the same one in its place.
    const texted = (b) => b.key !== '' && b.kind !== 'mark' && b.twin !== 'several' && !sure(b);
    by((b) => (texted(b) ? `${b.kind}\n${b.lines.join('\n')}` : null));
    by((b) => (texted(b) ? tokenOf(b) : null));
    // The first line of an item is the item: the lines under it may have come or gone.
    by((b) => (b.kind === 'item' && b.twin !== 'several' && !sure(b) && headOf(b) ? headKeyOf(b) : null));
    if (twins) {
        const twin = (b) => b.twin === 'several' && !sure(b) && headOf(b) !== '';
        placeS = placesOf(side, m);
        if (base.some(mixed))
            align((b) => (mixed(b) && !sure(b) ? `${tokenOf(b)}\n[${b.box}]` : tok(b)), true);
        align(tok, true);
        // Under the same item and heading; then, where one of them is not in both.
        for (const here of [true, false]) {
            placeS = placesOf(side, m);
            const at = (p) => (here && p ? `${p.head} ${p.parent}\n` : '');
            const ok = (b, s) => here || !elsewhere(b, s);
            by((b, p) => (twin(b) ? `${at(p)}${headKeyOf(b)}\n[${b.box}]` : null), ok);
            by((b, p) => (twin(b) ? at(p) + headKeyOf(b) : null), ok);
            // One that only got or lost an annotation.
            by((b, p) => (twin(b) ? at(p) + headOf(b) : null), ok);
        }
    }
    matchBoards(base, side, m);
    return m;
}
/** 1 opens a kanban board, -1 closes one, 0 anything else. */
function boardMark(b) {
    const c = b.kind === 'mark' ? commentOf(b.lines[0]) : null;
    return c?.name === 'kanban' ? 1 : c?.name === '/kanban' ? -1 : 0;
}
/** The kanban boards of a text: the positions of their two markers. */
function boardsOf(blocks) {
    const out = [];
    let open = -1;
    blocks.forEach((b, i) => {
        const mark = boardMark(b);
        if (mark > 0)
            open = i;
        else if (open >= 0 && mark < 0) {
            out.push([open, i]);
            open = -1;
        }
    });
    return out;
}
/** Every board has the same two markers: which board is which goes by what is inside, and both markers go together. */
function matchBoards(base, side, m) {
    const bb = boardsOf(base);
    const bs = boardsOf(side);
    if (bb.length === 0 || bs.length === 0)
        return;
    const pairs = [];
    bs.forEach(([so, sc], s) => bb.forEach(([bo, bc], b) => {
        let n = 0;
        for (let k = so + 1; k < sc; k++)
            if (m.toBase[k] > bo && m.toBase[k] < bc)
                n++;
        // Nothing in common inside: as their markers were matched, if they were.
        const marked = m.toBase[so] === bo ? 0.5 : 0;
        if (n + marked > 0)
            pairs.push({ b, s, n: n + marked });
    }));
    pairs.sort((p, q) => q.n - p.n || p.b - q.b || p.s - q.s);
    const drop = (s) => {
        if (m.toBase[s] >= 0)
            m.toSide[m.toBase[s]] = -1;
        m.toBase[s] = -1;
    };
    for (const [so, sc] of bs) {
        drop(so);
        drop(sc);
    }
    const usedB = new Set();
    const usedS = new Set();
    for (const p of pairs) {
        if (usedB.has(p.b) || usedS.has(p.s))
            continue;
        usedB.add(p.b);
        usedS.add(p.s);
        for (const k of [0, 1]) {
            const old = m.toSide[bb[p.b][k]];
            if (old >= 0)
                m.toBase[old] = -1;
            pairUp(m, bs[p.s][k], bb[p.b][k]);
        }
    }
}
/** An item by its first line (the others come and go); anything else, whole. */
const headKeyOf = (b) => (b.kind !== 'item' ? b.id : b.twin && notesOf(b).join(' ') !== NOTHING ? `item\n${headOf(b)}\n${notesOf(b).join(' ')}` : `item\n${headOf(b)}`);
const headOf = (b) => (b.lines.length > 1 ? b.key.split('\n', 1)[0] : b.key);
function placesOf(blocks, m) {
    const out = [];
    let head = '';
    let headAt = -2;
    const open = [];
    blocks.forEach((b, i) => {
        if (b.kind === 'head' || b.kind === 'mark') {
            head = b.key;
            headAt = m ? m.toBase[i] : i;
        }
        if (b.kind !== 'item')
            open.length = 0;
        while (open.length && blocks[open[open.length - 1]].level >= b.level)
            open.pop();
        const parent = open.length ? open[open.length - 1] : -1;
        out.push({ key: b.kind === 'item' ? `${head}\n${parent >= 0 ? blocks[parent].key : ''}` : head, head: headAt, parent: parent < 0 ? -2 : m ? m.toBase[parent] : parent, parentKey: parent >= 0 ? blocks[parent].key : '' });
        if (b.kind === 'item')
            open.push(i);
    });
    return out;
}
/** The item block `i` hangs from and the heading above it (-2 = none). */
function under(blocks, i) {
    let k = i - 1;
    while (k >= 0 && blocks[k].kind === 'item' && blocks[k].level >= blocks[i].level)
        k--;
    const parent = blocks[i].kind === 'item' && k >= 0 && blocks[k].kind === 'item' ? k : -2;
    while (k >= 0 && blocks[k].kind !== 'head' && blocks[k].kind !== 'mark')
        k--;
    return { parent, head: k >= 0 ? k : -2 };
}
/** Is `s`, of a text that is there several times, in another place than `b`? */
function movedTwin(B, b, S, s, m) {
    if ((B[b].twin !== 'several' && S[s].twin !== 'several') || headOf(B[b]) !== headOf(S[s]))
        return false;
    if (B[b].marker && markerId(B[b]) === markerId(S[s]))
        return false;
    const [p, q] = [under(B, b), under(S, s)];
    const differ = (i, k) => {
        const to = k < 0 ? k : m.toBase[k];
        return to !== i && (i < 0 || m.toSide[i] >= 0) && to !== -1;
    };
    return differ(p.parent, q.parent) || differ(p.head, q.head);
}
/** Two new blocks under two headings, or two items: two blocks (but for one agent task, which is one wherever it is). `beside`: next to the same block on both sides. */
function farApart(p, q, a, b, inBoth, beside) {
    if ((a.marker && markerId(a) === markerId(b)) || a.kind === 'conflict')
        return false;
    // One that is in both texts (or none at all) is another than whatever the other block is under; of two new ones, two texts are two.
    const known = (i) => i === -2 || (i >= 0 && inBoth(i));
    const parents = () => {
        const [i, k] = [p.parent, q.parent];
        if (i === -1 && k === -1)
            return p.parentKey !== q.parentKey && !extendedBy(p.parentKey, q.parentKey) && !extendedBy(q.parentKey, p.parentKey);
        return i !== k && (known(i) ? known(k) || k === -1 : known(k) && i === -1);
    };
    return parents() || (!beside && p.head !== q.head && known(p.head) && known(q.head));
}
function holesOf(base, side, m, freeB, freeS) {
    const matched = [];
    for (let s = 0; s < side.length; s++)
        if (m.toBase[s] >= 0)
            matched.push([s, m.toBase[s]]);
    const keep = longestRun(matched.map(([, b]) => b));
    const stay = matched.filter((_, i) => keep.has(i));
    const holes = [];
    let s0 = 0;
    let b0 = 0;
    for (const [s1, b1] of [...stay, [side.length, base.length]]) {
        const hole = { bs: [], ss: [] };
        for (let b = b0; b < b1; b++)
            if (freeB(b))
                hole.bs.push(b);
        for (let s = s0; s < s1; s++)
            if (freeS(s))
                hole.ss.push(s);
        if (hole.bs.length && hole.ss.length)
            holes.push(hole);
        s0 = s1 + 1;
        b0 = b1 + 1;
    }
    return holes;
}
const MAX_CELLS = 250000;
/** Pairs of alike blocks (sim > 0), the best ones first. Every pair when there are few; else the ones that share an uncommon word. */
function nearPairs(a, freeA, b, freeB) {
    const out = [];
    const consider = (i, j) => {
        const x = a[i];
        const y = b[j];
        if (!comparable(x, y))
            return;
        const sim = nearness(x, y);
        if (sim > 0)
            out.push({ a: i, b: j, sim });
    };
    if (freeA.length * freeB.length <= 4000) {
        for (const i of freeA)
            for (const j of freeB)
                consider(i, j);
    }
    else {
        const COMMON = 12;
        const at = new Map();
        for (const j of freeB) {
            for (const w of new Set(wordsOf(b[j]))) {
                const list = at.get(w);
                if (list)
                    list.push(j);
                else
                    at.set(w, [j]);
            }
        }
        for (const i of freeA) {
            const seen = new Set();
            for (const w of new Set(wordsOf(a[i]))) {
                const list = at.get(w);
                if (list && list.length <= COMMON)
                    for (const j of list)
                        seen.add(j);
            }
            for (const j of seen)
                consider(i, j);
        }
    }
    return out.sort((x, y) => y.sim - x.sim || x.a - y.a || x.b - y.b);
}
/** In one hole: the best pairing IN ORDER of the blocks alike enough (as a diff aligns lines). */
function alignHole(as, bs, sim, size) {
    const n = as.length;
    const m = bs.length;
    if (n * m > MAX_CELLS)
        return [];
    // More words than may still be compared: nothing is aligned (never half of it).
    let words = 0;
    for (const i of as)
        words += m * size.a(i);
    for (const j of bs)
        words += n * size.b(j);
    if (words > budget)
        return [];
    const w = m + 1;
    const s = new Float64Array(n * m);
    const score = new Float64Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
            const v = sim(as[i], bs[j]);
            s[i * m + j] = v;
            score[i * w + j] = Math.max(score[(i + 1) * w + j], score[i * w + j + 1], v > 0 ? v + score[(i + 1) * w + j + 1] : 0);
        }
    }
    const out = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
        const v = s[i * m + j];
        if (v > 0 && score[i * w + j] === v + score[(i + 1) * w + j + 1]) {
            out.push([as[i], bs[j]]);
            i++;
            j++;
        }
        else if (score[i * w + j] === score[(i + 1) * w + j])
            i++;
        else
            j++;
    }
    return out;
}
const sizesOf = (A, B) => ({ a: (i) => wordsOf(A[i]).length, b: (j) => wordsOf(B[j]).length });
/** A block with nothing but text: replaced in its place it is the same block (there is no box nor marker to hand to another line). */
const isText = (b) => b.kind !== 'item' && b.kind !== 'conflict' && b.kind !== 'warn';
function tagOf(b) {
    if (b.kind === 'mark')
        return `mark ${/^[ \t]*<!--[ \t]*(\/?[\w-]*)/.exec(b.lines[0])[1]}`;
    if (b.kind === 'head')
        return `head ${/^#+/.exec(b.lines[0])[0]}`;
    if (b.kind === 'fence' || b.kind === 'drawing')
        return `${b.kind} ${(b.lines.find(opensFence) ?? '').trim()}`;
    return b.kind;
}
/** What is left of one hole, text only: paired in order, kind by kind, between the pairs already made. */
function pairText(as, bs, A, B, paired) {
    const out = [];
    let i = 0;
    let j = 0;
    for (const [x, y] of [...paired, [Infinity, Infinity]]) {
        const ra = [];
        const rb = [];
        while (i < as.length && as[i] < x)
            ra.push(as[i++]);
        while (j < bs.length && bs[j] < y)
            rb.push(bs[j++]);
        if (i < as.length && as[i] === x)
            i++;
        if (j < bs.length && bs[j] === y)
            j++;
        let k = 0;
        for (const a of ra) {
            if (!isText(A[a]))
                continue;
            for (let q = k; q < rb.length; q++) {
                if (tagOf(A[a]) !== tagOf(B[rb[q]]))
                    continue;
                out.push([a, rb[q]]);
                k = q + 1;
                break;
            }
        }
    }
    return out;
}
function identify(B, L, R) {
    if (!B)
        return identifyTwo(L, R);
    const ml = matchExact(B, L);
    const mr = matchExact(B, R);
    // Of several with one text, one taken for a task of the base that got an annotation — and the other side has that very one besides the base's: a new one.
    for (const [m, S, o, O] of [[ml, L, mr, R], [mr, R, ml, L]]) {
        const fresh = new Set();
        O.forEach((x, i) => { if (x.twin === 'several' && o.toBase[i] < 0)
            fresh.add(tokenOf(x)); });
        if (fresh.size === 0)
            continue;
        S.forEach((x, s) => {
            const b = m.toBase[s];
            if (b < 0 || x.twin !== 'several' || tokenOf(x) === tokenOf(B[b]) || !fresh.has(tokenOf(x)) || o.toSide[b] < 0 || tokenOf(O[o.toSide[b]]) === tokenOf(x))
                return;
            m.toBase[s] = -1;
            m.toSide[b] = -1;
        });
    }
    // The same new block on both sides (one took it from the other, or both wrote it).
    const tieL = new Int32Array(L.length).fill(-1);
    const tieR = new Int32Array(R.length).fill(-1);
    const tie = (l, r) => {
        tieL[l] = r;
        tieR[r] = l;
    };
    {
        const placeL = placesOf(L, ml);
        const placeR = placesOf(R, mr);
        const [il, ir] = [idCounts(L), idCounts(R)];
        const tok = (b) => (b.marker && il.get(markerId(b)) === 1 && ir.get(markerId(b)) === 1 ? `id ${markerId(b)}` : tokenOf(b));
        // (Next to the same block on both sides it is one, wherever that block went.)
        const inBoth = (b) => ml.toSide[b] >= 0 && mr.toSide[b] >= 0;
        const beside = (l, r) => [-1, 1].some((d) => L[l + d] && R[r + d] && (tieL[l + d] === r + d || (ml.toBase[l + d] >= 0 && ml.toBase[l + d] === mr.toBase[r + d])));
        const same = (l, r) => ml.toBase[l] < 0 && mr.toBase[r] < 0 && tieL[l] < 0 && tieR[r] < 0 && !apart(L[l], R[r]) && !farApart(placeL[l], placeR[r], L[l], R[r], inBoth, beside(l, r));
        const tl = L.map((b, i) => (ml.toBase[i] >= 0 ? `#${ml.toBase[i]}` : tok(b)));
        const tr = R.map((b, i) => (mr.toBase[i] >= 0 ? `#${mr.toBase[i]}` : tok(b)));
        for (const [l, r] of lcs(tl, tr))
            if (same(l, r))
                tie(l, r);
        if (L.some((b) => b.kind === 'item' && b.lines.length > 1) || R.some((b) => b.kind === 'item' && b.lines.length > 1)) {
            const hl = L.map((b, i) => (ml.toBase[i] >= 0 ? `#${ml.toBase[i]}` : tieL[i] >= 0 ? `=${i}` : headKeyOf(b)));
            const hr = R.map((b, i) => (mr.toBase[i] >= 0 ? `#${mr.toBase[i]}` : tieR[i] >= 0 ? `=${tieR[i]}` : headKeyOf(b)));
            for (const [l, r] of lcs(hl, hr))
                if (same(l, r) && headOf(L[l]) !== '')
                    tie(l, r);
        }
        tieLeftovers(L, R, placeL, placeR, (l) => ml.toBase[l] < 0 && tieL[l] < 0, (r) => mr.toBase[r] < 0 && tieR[r] < 0, same, tie);
    }
    /** Base blocks a ⚠️ block of a side holds: nothing else there is one of them. */
    const held = { L: new Set(), R: new Set() };
    // A ⚠️ block that replaced a base block (a merge kept both versions there) IS that block on its side;
    // one with a block the other side added, the same.
    const bind = (side, last = false) => {
        const [S, m, O, o] = side === 'L' ? [L, ml, R, mr] : [R, mr, L, ml];
        const [tieS, tieO] = side === 'L' ? [tieL, tieR] : [tieR, tieL];
        const open = (c, s) => c.kind === 'conflict' && m.toBase[s] < 0 && tieS[s] < 0;
        if (!S.some((c) => c.kind === 'conflict'))
            return;
        // Text or agent id → the base blocks this side no longer has (as they are in the base or on the other side).
        const gone = new Held();
        for (let b = 0; b < B.length; b++) {
            if (m.toSide[b] >= 0 || B[b].kind === 'conflict')
                continue;
            gone.add(B[b], b);
            if (o.toSide[b] >= 0)
                gone.add(O[o.toSide[b]], b);
        }
        const added = new Held();
        if (last)
            O.forEach((x, t) => { if (o.toBase[t] < 0 && tieO[t] < 0 && x.kind !== 'conflict')
                added.add(x, t); });
        S.forEach((c, s) => {
            if (c.kind === 'conflict')
                for (const x of gone.all(c))
                    held[side].add(x);
            if (!open(c, s))
                return;
            const b = gone.first(c, (x) => m.toSide[x] < 0);
            if (b >= 0) {
                pairUp(m, s, b);
                return;
            }
            const t = last ? added.first(c, (x) => tieO[x] < 0) : -1;
            if (t >= 0 && side === 'L')
                tie(s, t);
            else if (t >= 0)
                tie(t, s);
        });
    };
    // A base block one side has, edited, and the other side has no more — but there is exactly that edited text: it took the edit.
    const takenEdits = () => {
        for (const [m, S, o, O] of [[ml, L, mr, R], [mr, R, ml, L]]) {
            for (const of of [tokenOf, headKeyOf]) {
                const byKey = new Map();
                S.forEach((b, i) => {
                    if (m.toBase[i] >= 0)
                        return;
                    const k = of(b);
                    const list = byKey.get(k);
                    if (list)
                        list.push(i);
                    else
                        byKey.set(k, [i]);
                });
                if (byKey.size === 0)
                    continue;
                for (let b = 0; b < B.length; b++) {
                    if (o.toSide[b] < 0 || m.toSide[b] >= 0)
                        continue;
                    const ob = O[o.toSide[b]];
                    if (of(ob) === of(B[b]) || ob.key === '')
                        continue;
                    const list = byKey.get(of(ob));
                    const at = list ? list.slice(0, MAX_ALIKE).findIndex((i) => !apart(B[b], S[i]) && !movedTwin(B, b, S, i, m)) : -1;
                    if (list && at >= 0)
                        pairUp(m, list.splice(at, 1)[0], b);
                }
            }
        }
    };
    takenEdits();
    matchMarked(B, L, ml, R);
    matchMarked(B, R, mr, L);
    bind('L');
    bind('R');
    // Edited blocks.
    const pair = (side, s, b) => {
        const m = side === 'L' ? ml : mr;
        const o = side === 'L' ? mr : ml;
        if (m.toSide[b] >= 0 || m.toBase[s] >= 0 || held[side].has(b) || movedTwin(B, b, side === 'L' ? L : R, s, m))
            return false;
        const t = side === 'L' ? tieL[s] : tieR[s];
        if (t >= 0) {
            // The same new text on both sides: an edit of this block on both, or of none.
            if (o.toSide[b] >= 0 || o.toBase[t] >= 0)
                return false;
            pairUp(o, t, b);
        }
        pairUp(m, s, b);
        return true;
    };
    const free = (m) => {
        const bs = [];
        const ss = [];
        for (let i = 0; i < B.length; i++)
            if (m.toSide[i] < 0)
                bs.push(i);
        for (let i = 0; i < m.toBase.length; i++)
            if (m.toBase[i] < 0)
                ss.push(i);
        return { bs, ss };
    };
    {
        const fl = free(ml);
        const fr = free(mr);
        const near = [
            ...nearPairs(B, fl.bs, L, fl.ss).map((p) => ({ ...p, side: 'L' })),
            ...nearPairs(B, fr.bs, R, fr.ss).map((p) => ({ ...p, side: 'R' })),
        ].sort((x, y) => y.sim - x.sim || x.a - y.a || (keyOf((x.side === 'L' ? L : R)[x.b]) <= keyOf((y.side === 'L' ? L : R)[y.b]) ? -1 : 1));
        for (const p of near)
            pair(p.side, p.b, p.a);
    }
    for (const [side, m, S] of [['L', ml, L], ['R', mr, R]]) {
        const fs = free(m);
        for (const s of fs.ss) {
            const child = s + 1 < S.length ? m.toBase[s + 1] : -1;
            if (child > 0 && keepsChild(B, child - 1, S, s, m))
                pair(side, s, child - 1);
        }
    }
    // (A side with a ⚠️ block last: what it replaced there is known once the other side is.)
    const sides = [['L', ml, L, mr, R], ['R', mr, R, ml, L]];
    for (const [side, m, S, o, O] of L.some((b, i) => b.kind === 'conflict' && ml.toBase[i] < 0) ? [sides[1], sides[0]] : sides) {
        bind(side);
        const lines = new Set(S.flatMap((b) => b.lines));
        for (const hole of holesOf(B, S, m, (b) => m.toSide[b] < 0 && !held[side].has(b), (s) => m.toBase[s] < 0)) {
            const sim = (b, s) => (comparable(B[b], S[s]) ? likeness(B[b], S[s], o.toSide[b] >= 0 ? O[o.toSide[b]] : undefined) : 0);
            const alike = alignHole(hole.bs, hole.ss, sim, sizesOf(B, S));
            for (const [b, s] of alike)
                pair(side, s, b);
            // (A loose line still there as it was — now under an item, say — was not replaced.)
            for (const [b, s] of pairText(hole.bs, hole.ss, B, S, alike))
                if (B[b].lines.length > 1 || !lines.has(B[b].lines[0]))
                    pair(side, s, b);
        }
    }
    // Edited where the OTHER side has it (one of them moved it): almost what it is there, or in place between what both have.
    for (const [side, m, S, o, O] of [['L', ml, L, mr, R], ['R', mr, R, ml, L]]) {
        const across = { toBase: new Int32Array(S.length).fill(-1), toSide: new Int32Array(O.length).fill(-1) };
        for (let s = 0; s < S.length; s++) {
            const t = m.toBase[s] >= 0 ? o.toSide[m.toBase[s]] : side === 'L' ? tieL[s] : tieR[s];
            if (t >= 0)
                pairUp(across, s, t);
        }
        const open = (t) => o.toBase[t] >= 0 && m.toSide[o.toBase[t]] < 0;
        const openT = range(0, O.length).filter(open);
        if (openT.length === 0)
            continue;
        for (const p of nearPairs(O, openT, S, range(0, S.length).filter((s) => m.toBase[s] < 0 && across.toBase[s] < 0)))
            pair(side, p.b, o.toBase[p.a]);
        for (const hole of holesOf(O, S, across, open, (s) => m.toBase[s] < 0 && across.toBase[s] < 0)) {
            for (const [t, s] of alignHole(hole.bs, hole.ss, (t, s) => (comparable(O[t], S[s]) ? Math.min(likeness(B[o.toBase[t]], S[s], O[t]), likeness(O[t], S[s])) : 0), sizesOf(O, S)))
                pair(side, s, o.toBase[t]);
        }
    }
    takenEdits();
    settleTwins(B, L, R, ml, mr);
    settleTwins(B, R, L, mr, ml);
    keepTwins(B, L, R, ml, mr);
    bind('L', true);
    bind('R', true);
    ownBoards(B, L, ml, R, mr, tieL, tieR);
    ownBoards(B, R, mr, L, ml, tieR, tieL);
    // One task of the base that each side made another one of — a new agent task on each side, or (its text
    // does not tell) another date —: two tasks. The base's is the one that carries what reads first.
    const sig = (x) => notesOf(x).join(' ');
    const byWhole = new Map();
    /** A new line of `S` (not `not`) that is what block `t` of the other side is, in the same place. */
    const own = (S, m, not, O, o, t) => {
        const x = O[t];
        let by = byWhole.get(S);
        if (!by) {
            by = new Map();
            for (let i = 0; i < S.length; i++) {
                if (S[i].kind !== 'item')
                    continue;
                const k = `${headOf(S[i])}\n${sig(S[i])}`;
                const list = by.get(k);
                if (list)
                    list.push(i);
                else
                    by.set(k, [i]);
            }
            byWhole.set(S, by);
        }
        return by.get(`${headOf(x)}\n${sig(x)}`)?.find((i) => {
            if (i === not || m.toBase[i] >= 0)
                return false;
            if (x.marker)
                return true;
            const at = (k, of) => (k < 0 ? k : of.toBase[k]);
            const [p, q] = [under(S, i), under(O, t)];
            const same = (a, b) => a === -1 || b === -1 || a === b;
            return same(at(p.parent, m), at(q.parent, o)) && same(at(p.head, m), at(q.head, o));
        }) ?? -1;
    };
    for (let b = 0; b < B.length; b++) {
        const [l, r] = [ml.toSide[b], mr.toSide[b]];
        if (l < 0 || r < 0 || !(newIds(B[b], L[l], R[r]) || (B[b].twin === 'several' && apart(L[l], R[r]))))
            continue;
        const [m, S, s, o, O, t] = sig(L[l]) <= sig(R[r]) ? [mr, R, r, ml, L, l] : [ml, L, l, mr, R, r];
        const [tieS, tieO] = m === ml ? [tieL, tieR] : [tieR, tieL];
        const loose = (i) => {
            if (tieS[i] >= 0)
                tieO[tieS[i]] = -1;
            tieS[i] = -1;
        };
        m.toBase[s] = -1;
        m.toSide[b] = -1;
        // Where the other side has one of them as a line of its own, that is it.
        const mine = own(S, m, s, O, o, t);
        if (mine >= 0) {
            loose(mine);
            pairUp(m, mine, b);
        }
        loose(s);
        const theirs = own(O, o, t, S, m, s);
        if (theirs >= 0) {
            if (tieO[theirs] >= 0)
                tieS[tieO[theirs]] = -1;
            tieS[s] = theirs;
            tieO[theirs] = s;
        }
    }
    const elems = [];
    const ofL = new Int32Array(L.length);
    const ofR = new Int32Array(R.length);
    const add = (e) => {
        if (e.l >= 0)
            ofL[e.l] = elems.length;
        if (e.r >= 0)
            ofR[e.r] = elems.length;
        elems.push(e);
    };
    for (let b = 0; b < B.length; b++)
        if (ml.toSide[b] >= 0 || mr.toSide[b] >= 0)
            add({ b, l: ml.toSide[b], r: mr.toSide[b] });
    for (let l = 0; l < L.length; l++)
        if (ml.toBase[l] < 0)
            add({ b: -1, l, r: tieL[l] >= 0 && mr.toBase[tieL[l]] < 0 ? tieL[l] : -1 });
    for (let r = 0; r < R.length; r++)
        if (mr.toBase[r] < 0 && !(tieR[r] >= 0 && ml.toBase[tieR[r]] < 0))
            add({ b: -1, l: -1, r });
    return { elems, ofL, ofR };
}
/** A board with nothing of the one its markers were taken for, which the other side deleted or has besides this one: a new one. */
function ownBoards(B, S, m, O, o, tieS, tieO) {
    const boards = boardsOf(B);
    if (boards.length === 0)
        return;
    for (const [so, sc] of boardsOf(S)) {
        const at = boards.find(([bo, bc]) => m.toBase[so] === bo && m.toBase[sc] === bc);
        if (!at || at[1] - at[0] < 2 || sc - so < 2)
            continue;
        const inside = range(so + 1, sc);
        if (inside.some((s) => m.toBase[s] > at[0] && m.toBase[s] < at[1]))
            continue;
        const theirs = boardsOf(O).find(([oo, oc]) => o.toBase[oo] < 0 && o.toBase[oc] < 0 && tieO[oo] < 0 && tieO[oc] < 0 && inside.some((s) => tieS[s] > oo && tieS[s] < oc));
        if (!theirs && (o.toSide[at[0]] >= 0 || o.toSide[at[1]] >= 0))
            continue;
        for (const [k, s] of [so, sc].entries()) {
            m.toSide[m.toBase[s]] = -1;
            m.toBase[s] = -1;
            if (!theirs)
                continue;
            tieS[s] = theirs[k];
            tieO[theirs[k]] = s;
        }
    }
}
/** Not two agent tasks. */
const oneTask = (a, b) => !a.marker || !b.marker || markerId(a) === markerId(b);
/** Did both sides put an agent task of their own on `b`? */
function newIds(b, l, r) {
    if (!l.marker || !r.marker || markerId(l) === markerId(r))
        return false;
    return l.kind === 'item' && r.kind === 'item' && l.marker !== b.marker && r.marker !== b.marker;
}
/** ⚠️ blocks retouched inside: those that still share a version's text, or most of their words. */
function matchMarked(B, S, m, O) {
    if (!S.some((c, s) => c.kind === 'conflict' && m.toBase[s] < 0))
        return;
    B.forEach((b, i) => {
        if (b.kind !== 'conflict' || m.toSide[i] >= 0)
            return;
        const inside = insideOf(b);
        const alike = range(0, S.length).filter((k) => S[k].kind === 'conflict' && m.toBase[k] < 0 &&
            ([...insideOf(S[k]).keys].some((key) => inside.keys.has(key)) || compareBlocks(b, S[k]).dice >= IN_PLACE));
        // Rather the one the other side has too (both kept, an earlier merge).
        const s = alike.find((k) => O.some((c) => c.id === S[k].id)) ?? alike[0] ?? -1;
        if (s >= 0)
            pairUp(m, s, i);
    });
}
/** Rewritten, but what hangs from it is the same: `b` and `s` are followed by the same deeper item. */
function keepsChild(B, b, S, s, m) {
    if (B[b].kind !== 'item' || b + 1 >= B.length || s + 1 >= S.length)
        return false;
    return S[s].kind === 'item' && S[s].level === B[b].level && m.toBase[s + 1] === b + 1 && B[b + 1].level > B[b].level && S[s + 1].level > S[s].level;
}
/** New blocks of both sides with one 🤖 id, or one text in the same place (or too particular to be two). */
function tieLeftovers(L, R, placeL, placeR, freeL, freeR, same, tie) {
    const byId = new Map();
    L.forEach((b, i) => { if (b.marker && !byId.has(markerId(b)))
        byId.set(markerId(b), i); });
    R.forEach((b, i) => {
        const l = b.marker ? byId.get(markerId(b)) : undefined;
        if (l !== undefined && same(l, i))
            tie(l, i);
    });
    const byKey = new Map();
    const add = (k, i) => {
        const list = byKey.get(k);
        if (list)
            list.push(i);
        else
            byKey.set(k, [i]);
    };
    L.forEach((b, i) => {
        if (b.key === '' || b.kind === 'mark' || !freeL(i))
            return;
        add(tokenOf(b), i);
        if (b.twin === 'new')
            add(`any ${b.id}`, i);
    });
    // The same annotations first; then, of one text, one that has none.
    for (const of of [tokenOf, (b) => (b.twin === 'new' ? `any ${b.id}` : '')]) {
        for (const particular of [false, true]) {
            R.forEach((b, r) => {
                const list = byKey.get(of(b));
                if (!list)
                    return;
                if (!freeR(r))
                    return;
                const l = list.slice(0, MAX_ALIKE).find((x) => same(x, r) && (particular ? b.kind !== 'line' && b.kind !== 'head' && (wordsOf(b).length >= 4 || b.key.length >= 24) || b.kind === 'conflict' : placeL[x].key === placeR[r].key));
                if (l === undefined)
                    return;
                tie(l, r);
                for (const k of [tokenOf(L[l]), `any ${L[l].id}`]) {
                    const rest = byKey.get(k);
                    const at = rest ? rest.indexOf(l) : -1;
                    if (rest && at >= 0)
                        rest.splice(at, 1);
                }
            });
        }
    }
}
/**
 * Several base blocks with one text and a side that deleted some: WHICH ones
 * cannot be told from the text, so they are those the other side left alone —
 * and, when both deleted some, the same ones.
 */
function settleTwins(B, A, O, ma, mo) {
    const groups = new Map();
    B.forEach((b, i) => {
        const list = groups.get(tokenOf(b));
        if (list)
            list.push(i);
        else
            groups.set(tokenOf(b), [i]);
    });
    for (const g of groups.values()) {
        if (g.length < 2 || g.length > 200)
            continue;
        for (const d of g) {
            if (ma.toSide[d] >= 0 || mo.toSide[d] < 0)
                continue;
            const edited = changed(O[mo.toSide[d]], B[d]);
            const k = g.find((x) => {
                const a = ma.toSide[x];
                const o = mo.toSide[x];
                if (a < 0 || !sameLines(B[x].lines, B[d].lines))
                    return false;
                if (under(B, x).parent !== under(B, d).parent || under(B, x).head !== under(B, d).head)
                    return false;
                const alone = o < 0 || (edited && !changed(O[o], B[x]));
                return alone && (!changed(A[a], B[x]) || (edited && sameLines(A[a].lines, O[mo.toSide[d]].lines)));
            });
            if (k === undefined)
                continue;
            const a = ma.toSide[k];
            ma.toSide[k] = -1;
            pairUp(ma, a, d);
        }
    }
}
/**
 * Of several with one text in one place, each side deleted another one: as many
 * as both have stay (told by their box alone, all of them would go). Of two, the
 * one that stays is ticked if either was.
 */
function keepTwins(B, X, Y, mx, my) {
    const groups = new Map();
    B.forEach((b, i) => {
        if (b.twin !== 'several')
            return;
        const at = under(B, i);
        const k = `${at.head} ${at.parent}\n${headKeyOf(b)}`;
        const list = groups.get(k);
        if (list)
            list.push(i);
        else
            groups.set(k, [i]);
    });
    for (const g of groups.values()) {
        const left = (m, o, S) => g.filter((b) => m.toSide[b] >= 0 && o.toSide[b] < 0 && !changed(S[m.toSide[b]], B[b]));
        const [gx, gy] = [left(mx, my, X), left(my, mx, Y)];
        for (let i = 0; i < Math.min(gx.length, gy.length); i++) {
            const toX = B[gx[i]].box !== 'x';
            const [m, from, to] = toX ? [my, gy[i], gx[i]] : [mx, gx[i], gy[i]];
            const s = m.toSide[from];
            m.toSide[from] = -1;
            pairUp(m, s, to);
        }
    }
}
/** No base: the blocks both sides have are the common ground, everything else is new. */
function identifyTwo(L, R) {
    const m = matchExact(L, R); // toBase: R → L
    // What a ⚠️ block of the other side already holds is that block (the first one) or needs no other.
    const heldL = new Set();
    const heldR = new Set();
    for (const [C, O, freeC, freeO, join, held] of [
        [L, R, (i) => m.toSide[i] < 0, (i) => m.toBase[i] < 0, (c, o) => pairUp(m, o, c), heldR],
        [R, L, (i) => m.toBase[i] < 0, (i) => m.toSide[i] < 0, (c, o) => pairUp(m, c, o), heldL],
    ]) {
        if (!C.some((c, i) => c.kind === 'conflict' && freeC(i)))
            continue;
        const theirs = new Held();
        O.forEach((x, k) => { if (x.kind !== 'conflict' && freeO(k))
            theirs.add(x, k); });
        C.forEach((c, i) => {
            if (c.kind !== 'conflict' || !freeC(i))
                return;
            for (const k of theirs.all(c)) {
                if (!freeO(k))
                    continue;
                if (freeC(i))
                    join(i, k);
                else
                    held.add(k);
            }
        });
    }
    const freeL = (l) => m.toSide[l] < 0 && !heldL.has(l);
    const freeR = (r) => m.toBase[r] < 0 && !heldR.has(r);
    const free = (S, ok) => S.map((_, i) => i).filter(ok);
    for (const p of nearPairs(L, free(L, freeL), R, free(R, freeR)))
        if (freeL(p.a) && freeR(p.b) && oneTask(L[p.a], R[p.b]))
            pairUp(m, p.b, p.a);
    for (const hole of holesOf(L, R, m, freeL, freeR)) {
        const sim = (l, r) => (comparable(L[l], R[r]) && oneTask(L[l], R[r]) ? likeness(L[l], R[r]) : 0);
        const alike = alignHole(hole.bs, hole.ss, sim, sizesOf(L, R));
        for (const [l, r] of alike)
            pairUp(m, r, l);
        for (const [l, r] of pairText(hole.bs, hole.ss, L, R, alike))
            if (freeL(l) && freeR(r))
                pairUp(m, r, l);
    }
    const elems = [];
    const ofL = new Int32Array(L.length);
    const ofR = new Int32Array(R.length);
    for (let l = 0; l < L.length; l++) {
        ofL[l] = elems.length;
        const r = m.toSide[l];
        if (r >= 0)
            ofR[r] = elems.length;
        elems.push({ b: -1, l, r });
    }
    for (let r = 0; r < R.length; r++) {
        if (m.toBase[r] >= 0)
            continue;
        ofR[r] = elems.length;
        elems.push({ b: -1, l: -1, r });
    }
    return { elems, ofL, ofR };
}
// ── Versions of one block ────────────────────────────────────────────────────
const STATE_RANK = new Map([
    ['queued', 0], ['running', 1], ['waiting', 2], ['interrupted', 3], ['review', 4], ['failed', 5], ['done', 6],
]);
/**
 * The one of two marker states to keep when both sides changed it: the one
 * further along (queued → running → waiting → interrupted → review → failed →
 * done). A state this version does not know comes from a newer client: never
 * overwritten.
 */
function furtherState(a, b) {
    const ra = STATE_RANK.get(a) ?? Infinity;
    const rb = STATE_RANK.get(b) ?? Infinity;
    if (ra !== rb)
        return ra > rb ? a : b;
    return smaller(a, b);
}
/** Two markers: one beats none; one id keeps the state further along; of two ids, the smaller. */
function tieMarker(l, r) {
    if (!l || !r)
        return l || r;
    if (l.slice(0, 5) !== r.slice(0, 5))
        return smaller(l, r);
    return `${l.slice(0, 5)}:${furtherState(l.slice(6), r.slice(6))}`;
}
const RANKS = ['\u{1F53A}high', '\u{1F53A}medium', '\u{1F53A}low'];
/** Two annotations: one beats none; the sooner date and time, the higher importance. */
const tieNote = (l, r) => {
    if (!l || !r)
        return l || r;
    const [pl, pr] = [RANKS.indexOf(l), RANKS.indexOf(r)];
    return pl >= 0 && pr >= 0 ? (pl <= pr ? l : r) : smaller(l, r);
};
const tieBox = (l, r) => (l === 'x' || r === 'x' ? 'x' : l || r);
/**
 * Did `a` change what `b` (its base) says — so that deleting it elsewhere does not
 * take it away? Its text, its box or its marker; not the indentation, the bullet,
 * the number nor a marker dropped (`task dismiss`).
 */
function changed(a, b) {
    return a.key !== b.key || a.box !== b.box || ['marker', 'due', 'alarm', 'rank'].some((k) => a[k] !== b[k] && a[k] !== '');
}
function absorb(ctx, lines) {
    for (const line of lines)
        for (const t of textsOf(line))
            ctx.absorbed.add(t);
}
/** The attributes of two versions of one task are in the one it ends up with. */
function absorbAttrs(ctx, x, y) {
    for (const v of [x, y])
        for (const t of textsOf(v.lines[0]).slice(1))
            ctx.absorbed.add(t);
}
function conflictBlock(ctx, v) {
    ctx.conflicts++;
    const x = [ctx.labels[0], '', ...v.x, ''];
    const y = [ctx.labels[1], '', ...v.y, ''];
    const first = v.x.join('\n') <= v.y.join('\n') ? [x, y] : [y, x];
    return plain('conflict', [...first[0], ...first[1], ctx.labels[2]]);
}
const NL = '\n';
/**
 * Of two texts, the one that is the other plus something (words added in one
 * place, or the last word typed further): it holds everything the other says, so
 * it is not a conflict — someone kept typing on a version already synced. Not when
 * the shorter one took out of the base (`b`; undefined = unknown) something that
 * the longer one has: that deletion would be undone. Null when neither is.
 */
function longerText(b, x, y) {
    const more = extendedBy(x, y) ? 'y' : extendedBy(y, x) ? 'x' : null;
    if (more === null || b === undefined)
        return more;
    const [short, long] = more === 'x' ? [y, x] : [x, y];
    if (b === short || extendedBy(b, short))
        return more;
    const wordsOf = (t) => t.split(/\s+/).filter((w) => w !== '');
    const [inBase, inShort] = [wordsOf(b), wordsOf(short)];
    if (long.startsWith(short) && /^\S/.test(long.slice(short.length)))
        return wordsWithin(b, short) ? more : null;
    const took = without(inBase, inShort);
    return without(wordsOf(long), inShort).some((w) => took.includes(w)) ? null : more;
}
/** The words of `a` that are not in `b`, each as many times as it has more of it. */
function without(a, b) {
    const left = new Map();
    for (const w of b)
        left.set(w, (left.get(w) ?? 0) + 1);
    return a.filter((w) => {
        const n = left.get(w) ?? 0;
        if (n > 0)
            left.set(w, n - 1);
        return n === 0;
    });
}
/** Are the words of `a` in `b`, in order? */
function wordsWithin(a, b) {
    const wb = b.split(/\s+/);
    let j = 0;
    for (const w of a.split(/\s+/)) {
        while (j < wb.length && wb[j] !== w)
            j++;
        if (j++ >= wb.length)
            return false;
    }
    return true;
}
/** Is `b` the text `a` plus something in one place? */
function extendedBy(a, b) {
    if (a === '' || b.length <= a.length)
        return false;
    if (b.startsWith(a) && /\p{L}$/u.test(a) && /^\p{L}/u.test(b.slice(a.length)))
        return true;
    const [wa, wb] = [a.split(/(\s+)/), b.split(/(\s+)/)];
    let p = 0;
    while (p < wa.length && wa[p] === wb[p])
        p++;
    let q = 0;
    while (q < wa.length - p && wa[wa.length - 1 - q] === wb[wb.length - 1 - q])
        q++;
    return p + q >= wa.length;
}
/** One block from its versions: base (undefined = unknown), side X, side Y. */
function mergeVersions(ctx, b, x, y) {
    if (sameLines(x.lines, y.lines))
        return [x];
    if (b && sameLines(x.lines, b.lines))
        return [y];
    if (b && sameLines(y.lines, b.lines))
        return [x];
    if (x.kind === 'conflict' || y.kind === 'conflict') {
        if (x.kind === 'conflict' && y.kind === 'conflict')
            return mergeConflicts(b, x, y);
        return x.kind === 'conflict' ? mergeIntoConflict(b, x, y) : mergeIntoConflict(b, y, x);
    }
    if (x.kind === 'item' && y.kind === 'item')
        return [mergeItems(ctx, b, x, y)];
    if (x.key === y.key)
        return [x.lines.join('\n') <= y.lines.join('\n') ? x : y];
    const merged = b ? mergeBody(ctx, b, x, y) : null;
    if (merged && merged.length > 0)
        return [plain(x.kind, merged)];
    const more = x.kind === 'line' || x.kind === 'head' ? longerText(b?.key, x.key, y.key) : null;
    if (more !== null) {
        absorb(ctx, more === 'x' ? y.lines : x.lines);
        return [more === 'x' ? x : y];
    }
    if (x.kind === 'line' || x.kind === 'head')
        return [{ prose: { x: x.lines, y: y.lines } }];
    return [conflictBlock(ctx, { x: x.lines, y: y.lines })];
}
function mergeItems(ctx, b, x, y) {
    const indent = three(b?.indent, x.indent, y.indent, (p, q) => (p.length <= q.length ? p : q));
    const bullet = three(b?.bullet, x.bullet, y.bullet, smaller);
    let ord = three(b?.ord, x.ord, y.ord, (p, q) => (Number(p) <= Number(q) ? p || q : q || p));
    if (bullet === 'ol' && !ord)
        ord = x.ord || y.ord;
    const box = three(b?.box, x.box, y.box, tieBox);
    const marker = three(b?.marker, x.marker, y.marker, tieMarker);
    const note = (k) => three(b?.[k], x[k], y[k], tieNote);
    const want = { indent, bullet, ord: bullet === 'ol' ? ord : '', box: bullet === 'ol' ? '' : box, marker, due: note('due'), alarm: note('alarm'), rank: note('rank') };
    const dressed = (lines) => [dress(lines[0], want), ...lines.slice(1)];
    const raw = (v) => [dress(v.lines[0], PLAIN), ...v.lines.slice(1)];
    const rx = raw(x);
    const ry = raw(y);
    const rb = b && b.kind === 'item' ? raw(b) : undefined;
    let text = null;
    // Of one task, both dates (or ids) are in what it ends up with.
    absorbAttrs(ctx, x, y);
    if (x.key === y.key)
        text = rb && sameLines(rx, rb) ? y.lines : rb && sameLines(ry, rb) ? x.lines : rx.join('\n') <= ry.join('\n') ? x.lines : y.lines;
    else if (b && x.key === b.key)
        text = y.lines;
    else if (b && y.key === b.key)
        text = x.lines;
    if (text)
        return makeItem(dressed(text));
    if (rb && (rx.length > 1 || ry.length > 1 || rb.length > 1)) {
        // Several lines: the first one and the others may have been edited apart.
        const lines = mergeLines(rb, rx, ry, noLine);
        if (lines && lines.length > 0 && (lines[0] === rx[0] || lines[0] === ry[0]) && lines.slice(1).every((l) => !ITEM_RE.test(l)))
            return makeItem(dressed(lines));
    }
    const more = longerText(rb?.join(NL), rx.join(NL), ry.join(NL));
    if (more !== null) {
        absorb(ctx, more === 'x' ? y.lines : x.lines);
        return makeItem(dressed(more === 'x' ? x.lines : y.lines));
    }
    // Both rewrote the text: both versions, the agent id on the first one only.
    const firstIsX = rx.join('\n') <= ry.join('\n');
    // Each with its own annotations (those it did not touch, as the other one has them).
    const own = (v, o) => Object.fromEntries(['due', 'alarm', 'rank'].map((k) => [k, b && v[k] === b[k] ? o[k] : v[k] || o[k]]));
    const version = (v, o, m) => [dress(v.lines[0], { ...want, ...own(v, o), marker: m }), ...v.lines.slice(1)];
    const vx = version(x, y, firstIsX ? marker : '');
    const vy = version(y, x, firstIsX ? '' : marker);
    ctx.conflicts++;
    const px = [ctx.labels[0], '', ...vx, ''];
    const py = [ctx.labels[1], '', ...vy, ''];
    return plain('conflict', [...(firstIsX ? [...px, ...py] : [...py, ...px]), ctx.labels[2]]);
}
/** The cells of a table row, as written. */
const cellsOf = (row) => row.split(/(?<!\\)\|/);
function mergeRow(ctx, b, x, y) {
    const [cb, cx, cy] = [cellsOf(b), cellsOf(x), cellsOf(y)];
    if (cb.length !== cx.length || cb.length !== cy.length)
        return null;
    // A side that kept nothing of the row replaced it: no cell of the other one goes into another row.
    const filled = cb.some((c) => c.trim() !== '');
    const kept = (c, d) => c.some((v, i) => v.trim() !== '' && (v.trim() === cb[i].trim() || v.trim() === d[i].trim()));
    if (filled && !(kept(cx, cy) && kept(cy, cx)))
        return null;
    const out = [];
    for (let i = 0; i < cb.length; i++) {
        const [tb, tx, ty] = [cb[i].trim(), cx[i].trim(), cy[i].trim()];
        if (tx === ty)
            out.push(smaller(cx[i], cy[i]));
        else if (tx === tb)
            out.push(cy[i]);
        else if (ty === tb)
            out.push(cx[i]);
        else {
            const more = longerText(tb, tx, ty);
            if (more === null)
                return null;
            ctx.absorbed.add(`|${more === 'x' ? ty : tx}`);
            out.push(more === 'x' ? cx[i] : cy[i]);
        }
    }
    return out.join('|');
}
/** The cells of a row without its outer bars, trimmed. */
function valuesOf(row) {
    const c = cellsOf(row).map((v) => v.trim());
    if (c.length > 1 && c[0] === '')
        c.shift();
    if (c.length > 1 && c[c.length - 1] === '')
        c.pop();
    return c;
}
const isRule = (row) => valuesOf(row).every((c) => /^:?-+:?$/.test(c));
/**
 * A table three ways: rows by their text, a row both edited cell by cell. When
 * one side added, deleted or moved columns, the other one's rows are first read
 * in those columns, by their header — a value never goes to another column;
 * when that cannot be told (both changed the columns, two with one name, a value
 * in a deleted column), null.
 */
function mergeTable(ctx, b, x, y) {
    const whole = (t) => t.length >= 2 && isRule(t[1]);
    if (!whole(b) || !whole(x) || !whole(y)) {
        const width = valuesOf(b[0]).length;
        return [...b, ...x, ...y].every((row) => valuesOf(row).length === width) ? mergeRows(ctx, b, x, y, false) : null;
    }
    const [hb, hx, hy] = [b, x, y].map((t) => valuesOf(t[0]));
    /** The same columns in the same places (some may have another name). */
    const inPlace = (h, g) => h.length === g.length && g.every((name, i) => h.indexOf(name) < 0 || h[i] === name);
    /** The values under a column. */
    const under = (t, i) => new Set(t.slice(2).map((r) => valuesOf(r)[i] ?? '').filter((v) => v !== ''));
    const shared = (p, q) => [...p].filter((v) => q.has(v)).length;
    const [px, py] = [inPlace(hb, hx), inPlace(hb, hy)];
    // Columns without a name, or two with the same: only their values tell that they changed places.
    const unnamed = (h) => h.includes('') || new Set(h).size < h.length;
    if (unnamed(hb) || unnamed(hx) || unnamed(hy)) {
        if (!px || !py)
            return null;
        const values = hb.map((_, i) => under(b, i));
        for (const t of [x, y]) {
            for (let i = 0; i < hb.length; i++) {
                const now = under(t, i);
                const own = shared(now, values[i]);
                // (With another name on a side, a column none of whose values is left may be any.)
                const lost = own === 0 && now.size > 0 && values[i].size > 0 && (!sameLines(hx, hb) || !sameLines(hy, hb));
                if (lost || values.some((v, k) => k !== i && shared(now, v) > own))
                    return null;
            }
        }
    }
    // Another name and other values: another column, not the same one renamed.
    const inBase = new Set(b.map((r) => valuesOf(r).join(' | ')));
    const replaced = (t, k, was, u, other) => {
        const now = under(t, k);
        // No rows to tell: the same column, unless the other side brings rows to put under it.
        if (t.length <= 2)
            return other === null ? u.length > 2 : u.slice(2).some((r) => !inBase.has(valuesOf(r).join(' | ')));
        if (was.size === 0)
            return false;
        if (now.size === 0)
            return other === null || other.size > 0;
        return shared(now, was) + (other ? shared(now, other) : 0) === 0;
    };
    for (const [t, h, same, u, g, also] of [[x, hx, px, y, hy, py], [y, hy, py, x, hx, px]]) {
        for (let i = 0; same && i < hb.length; i++) {
            if (h[i] === hb[i] || (also && h[i] === g[i]))
                continue;
            if (replaced(t, i, under(b, i), u, also ? under(u, i) : null))
                return null;
        }
    }
    if (px && py)
        return mergeRows(ctx, b, x, y, true);
    const both = !px && !py;
    // Both: the same columns, one of them with another name at most on each side.
    if (both && (!inPlace(hx, hy) || hx.some((name, i) => name !== hy[i] && hb.includes(name) === hb.includes(hy[i]))))
        return null;
    // `s` changed the columns; `o` did not (or the same way: `both`).
    const [side, hs, o, ho] = px ? [y, hy, x, hx] : [x, hx, y, hy];
    if ([hb, hs, ho].some((h) => new Set(h).size < h.length || h.includes('')))
        return null;
    // Each column of `side`: its place in the base, by its name there or the one the other side gave it.
    const from = hs.map((name, k) => {
        const i = hb.indexOf(name);
        if (i >= 0)
            return i;
        return both ? hb.indexOf(ho[k]) : ho.findIndex((n, q) => n === name && hb[q] !== n);
    });
    if (both) {
        for (let k = 0; k < from.length; k++) {
            if (hx[k] === hy[k] || from[k] < 0)
                continue;
            const was = under(b, from[k]);
            if (replaced(x, k, was, y, under(y, k)) || replaced(y, k, was, x, under(x, k)))
                return null;
        }
    }
    const gone = hb.map((_, i) => i).filter((i) => !from.includes(i));
    // Columns gone and columns new at once: they may be one, renamed.
    if (gone.length > 0 && from.includes(-1))
        return null;
    const row = (cells) => `| ${cells.join(' | ')} |`;
    const ragged = (t, n) => t.some((r) => valuesOf(r).length !== n);
    if (ragged(b, hb.length) || ragged(o, ho.length) || ragged(side, hs.length))
        return null;
    if (!both) {
        const baseRows = new Set(b.map((r) => row(valuesOf(r))));
        const [, to] = alignLines(b, b, o);
        const rowBefore = new Map();
        to.forEach((k, i) => { if (k >= 0)
            rowBefore.set(k, i); });
        for (let k = 2; k < o.length; k++) {
            const cells = valuesOf(o[k]);
            if (baseRows.has(row(cells)))
                continue;
            const was = rowBefore.has(k) ? valuesOf(b[rowBefore.get(k)]) : null;
            if (gone.some((i) => cells[i] !== '' && cells[i] !== was?.[i]))
                return null;
        }
        // Names that changed places and whose values did not follow: renames, then.
        if (gone.length === 0 && !from.includes(-1)) {
            const known = (i) => new Set([...under(b, i), ...under(o, i)]);
            let byName = 0;
            let byPlace = 0;
            from.forEach((i, k) => {
                const values = under(side, k);
                byName += shared(values, known(i));
                byPlace += shared(values, known(k));
            });
            if (byPlace >= byName && (byName > 0 || byPlace > 0))
                return null;
        }
    }
    const project = (t) => t.map((r, k) => {
        const cells = valuesOf(r);
        return row(from.map((i) => (i >= 0 ? cells[i] : k === 1 ? '---' : '')));
    });
    const ns = side.map((r) => row(valuesOf(r)));
    const out = mergeRows(ctx, project(b), ns, both ? o.map((r) => row(valuesOf(r))) : project(o), true);
    if (!out)
        return null;
    // A row of the side that changed the columns, as it wrote it.
    const written = new Map(ns.map((r, k) => [r, side[k]]));
    return out.map((r) => written.get(r) ?? r);
}
/**
 * The rows of three tables with the same columns, found wherever they are (the
 * same row anywhere; else as the lines of a text); null when a cell clashes.
 * `headed`: the first two rows are the header and its rule, and stay on top.
 */
function mergeRows(ctx, b, x, y, headed) {
    const key = (r) => valuesOf(r).join(' | ');
    const kb = b.map(key);
    const sides = [x, y];
    const ks = [x.map(key), y.map(key)];
    const to = [new Int32Array(b.length).fill(-1), new Int32Array(b.length).fill(-1)];
    const from = [new Int32Array(x.length).fill(-1), new Int32Array(y.length).fill(-1)];
    const match = (i, r, k) => {
        if (to[i][r] >= 0 || from[i][k] >= 0)
            return;
        to[i][r] = k;
        from[i][k] = r;
    };
    for (const i of [0, 1]) {
        if (headed)
            for (const r of [0, 1])
                match(i, r, r);
        for (const [r, k] of lcs(kb, ks[i]))
            match(i, r, k);
        const free = new Map();
        ks[i].forEach((t, k) => { if (from[i][k] < 0)
            free.set(t, [...(free.get(t) ?? []), k]); });
        kb.forEach((t, r) => {
            const k = to[i][r] < 0 ? free.get(t)?.shift() : undefined;
            if (k !== undefined)
                match(i, r, k);
        });
    }
    // The rows that keep most of their cells, wherever they are; what one side made of a row and the other one has.
    const cells = { b: b.map(valuesOf), s: [x.map(valuesOf), y.map(valuesOf)] };
    for (const i of [0, 1]) {
        const pairs = [];
        const freeB = range(0, b.length).filter((r) => to[i][r] < 0);
        const freeS = range(0, sides[i].length).filter((k) => from[i][k] < 0);
        if (freeB.length * freeS.length > 40000)
            continue;
        for (const r of freeB) {
            for (const k of freeS) {
                const [cb, cs] = [cells.b[r], cells.s[i][k]];
                let n = 0;
                for (let c = 0; c < cb.length; c++)
                    if (cb[c] !== '' && cb[c] === cs[c])
                        n++;
                if (n > 0 && 2 * n >= cb.filter((v) => v !== '').length)
                    pairs.push({ r, k, n });
            }
        }
        pairs.sort((p, q) => q.n - p.n || Math.abs(p.r - p.k) - Math.abs(q.r - q.k) || p.r - q.r || p.k - q.k);
        for (const q of pairs)
            match(i, q.r, q.k);
    }
    for (const i of [0, 1]) {
        const o = i === 0 ? 1 : 0;
        for (let r = 0; r < b.length; r++) {
            if (to[i][r] >= 0 || to[o][r] < 0)
                continue;
            const text = ks[o][to[o][r]];
            const k = ks[i].findIndex((t, q) => t === text && from[i][q] < 0);
            if (k >= 0)
                match(i, r, k);
        }
    }
    // The rows some side edited or dropped, as lines.
    const rest = range(0, b.length).filter((r) => to[0][r] < 0 || to[1][r] < 0);
    const restOf = (i) => range(0, sides[i].length).filter((k) => from[i][k] < 0 || rest.includes(from[i][k]));
    const left = [restOf(0), restOf(1)];
    const lines = alignLines(rest.map((r) => kb[r]), left[0].map((k) => ks[0][k]), left[1].map((k) => ks[1][k]));
    for (const i of [0, 1]) {
        const o = i === 0 ? 1 : 0;
        lines[i].forEach((n, n2) => {
            if (n < 0)
                return;
            const [r, k] = [rest[n2], left[i][n]];
            // A row both sides have and the base does not: an edit of `r` for both of them or for none.
            const twin = from[i][k] < 0 ? ks[o].findIndex((t, q) => t === ks[i][k] && from[o][q] < 0) : -1;
            if (twin >= 0 && to[o][r] >= 0)
                return;
            match(i, r, k);
            if (twin >= 0)
                match(o, r, twin);
        });
    }
    const result = [];
    const pos = [];
    const of = [new Int32Array(x.length).fill(-1), new Int32Array(y.length).fill(-1)];
    const add = (line, r, k, q) => {
        if (k >= 0)
            of[0][k] = result.length;
        if (q >= 0)
            of[1][q] = result.length;
        result.push(line);
        pos.push(r);
    };
    for (let r = 0; r < b.length; r++) {
        const [k, q] = [to[0][r], to[1][r]];
        if (k >= 0 && q >= 0) {
            const [tx, ty] = [ks[0][k], ks[1][q]];
            const line = tx === ty ? smaller(x[k], y[q]) : tx === kb[r] ? y[q] : ty === kb[r] ? x[k] : mergeRow(ctx, b[r], x[k], y[q]);
            if (line === null)
                return null;
            add(line, r, k, q);
        }
        else if (k >= 0 && ks[0][k] !== kb[r])
            add(x[k], r, k, -1);
        else if (q >= 0 && ks[1][q] !== kb[r])
            add(y[q], r, -1, q);
    }
    const fresh = new Map();
    ks[1].forEach((t, q) => { if (from[1][q] < 0)
        fresh.set(t, [...(fresh.get(t) ?? []), q]); });
    ks[0].forEach((t, k) => {
        if (from[0][k] >= 0)
            return;
        const q = fresh.get(t)?.shift() ?? -1;
        add(q >= 0 ? smaller(x[k], y[q]) : x[k], -1, k, q);
    });
    for (const qs of fresh.values())
        for (const q of qs)
            add(y[q], -1, -1, q);
    const order = mergeOrder({
        hasBase: true,
        whole: null,
        seqX: [...of[0]].filter((e) => e >= 0),
        seqY: [...of[1]].filter((e) => e >= 0),
        basePos: (e) => pos[e],
        level: () => -1,
        text: (e) => result[e],
    });
    if (headed && (order.length < 2 || pos[order[0]] !== 0 || pos[order[1]] !== 1))
        return null;
    return order.map((e) => result[e]);
}
/** A table, a code block, a drawing or a comment both sides changed: its lines, or null when they clash. */
function mergeBody(ctx, b, x, y) {
    if (b.kind !== x.kind)
        return null;
    if (x.kind === 'table')
        return mergeTable(ctx, b.lines, x.lines, y.lines);
    if (x.kind === 'fence') {
        const out = mergeLines(b.lines, x.lines, y.lines, noLine);
        return out && out.length > 0 && opensFence(out[0]) && fenceEnd(out, 0) === out.length ? out : null;
    }
    if (x.kind === 'mark') {
        const line = mergeAttrs(b.lines[0], x.lines[0], y.lines[0]);
        return line === null ? null : [line];
    }
    if (x.kind === 'drawing')
        return mergeDrawing(b.lines, x.lines, y.lines);
    return null;
}
/** `<!-- name key="value" … -->`: three-way per attribute (the smaller value when both changed it). Null for any other comment. */
function mergeAttrs(b, x, y) {
    if (trimEnd(x) === trimEnd(y) || trimEnd(y) === trimEnd(b))
        return x;
    if (trimEnd(x) === trimEnd(b))
        return y;
    const parse = (line) => {
        const c = commentOf(line);
        if (!c || (c.name !== 'kanban' && c.name !== 'drawing'))
            return null;
        const attrs = new Map();
        const one = /[ \t]*([\w-]+)="([^"]*)"/y;
        while (one.lastIndex < c.rest.length) {
            const a = one.exec(c.rest);
            if (!a)
                return null;
            attrs.set(a[1], a[2]);
        }
        return { name: c.name, attrs };
    };
    const [pb, px, py] = [parse(b), parse(x), parse(y)];
    if (!pb || !px || !py || px.name !== py.name)
        return null;
    const out = [];
    const names = [...new Set([...pb.attrs.keys(), ...[...px.attrs.keys(), ...py.attrs.keys()].sort()])];
    for (const k of names) {
        const v = three(pb.attrs.get(k) ?? '\0', px.attrs.get(k) ?? '\0', py.attrs.get(k) ?? '\0', (p, q) => (p === '\0' ? q : q === '\0' ? p : smaller(p, q)));
        if (v !== '\0')
            out.push(` ${k}="${v}"`);
    }
    return `<!-- ${px.name}${out.join('')} -->`;
}
/** A drawing: its attributes; a scene, element by element (by `id`); a source, line by line. Null when they clash. */
function mergeDrawing(b, x, y) {
    const parse = (lines) => {
        const open = lines.findIndex((l, i) => i > 0 && opensFence(l));
        const end = fenceEnd(lines, open);
        return { mark: lines[0], fence: lines[open], body: lines.slice(open + 1, end - 1), close: lines[end - 1], last: lines[lines.length - 1] };
    };
    const [pb, px, py] = [parse(b), parse(x), parse(y)];
    const mark = mergeAttrs(pb.mark, px.mark, py.mark);
    if (mark === null || px.fence.trim() !== py.fence.trim() || pb.fence.trim() !== px.fence.trim())
        return null;
    let body = null;
    if (/excalidraw/.test(px.fence))
        body = mergeScene(pb.body, px.body, py.body);
    else
        body = mergeLines(pb.body, px.body, py.body, noLine);
    if (body === null)
        return null;
    const out = [mark, smaller(px.fence, py.fence), ...body, smaller(px.close, py.close), smaller(px.last, py.last)];
    return drawingEnd(out, 0) === out.length ? out : null;
}
function mergeScene(b, x, y) {
    const parse = (lines) => {
        const at = new Map();
        for (const line of lines) {
            if (isBlank(line))
                continue;
            const m = /^\{"(?:(type)":"excalidraw"|(file)":\{"id":"([^"]+)"|id":"([^"]+)")/.exec(line);
            if (!m)
                return null;
            const id = m[1] ? 'head' : m[2] ? `file ${m[3]}` : `el ${m[4]}`;
            if (at.has(id))
                return null;
            at.set(id, line);
        }
        return at;
    };
    const [pb, px, py] = [parse(b), parse(x), parse(y)];
    if (!pb || !px || !py)
        return null;
    const merged = new Map();
    for (const id of new Set([...px.keys(), ...py.keys()])) {
        const [lb, lx, ly] = [pb.get(id), px.get(id), py.get(id)];
        if (lx !== undefined && ly !== undefined) {
            const line = three(lb ?? '\0', lx, ly, () => null);
            if (line === null)
                return null;
            merged.set(id, line);
        }
        else {
            const line = (lx ?? ly);
            if (lb === undefined || lb !== line)
                merged.set(id, line);
        }
    }
    // What an element of the result needs stays: the image file it shows, the container its text is in.
    const pending = [...merged.values()];
    while (pending.length > 0) {
        const line = pending.pop();
        for (const [kind, re] of [['file', /"fileId":"([^"]+)"/], ['el', /"containerId":"([^"]+)"/]]) {
            const m = line.startsWith('{"id"') ? re.exec(line) : null;
            const id = m ? `${kind} ${m[1]}` : '';
            const need = m && !merged.has(id) ? px.get(id) ?? py.get(id) : undefined;
            if (need === undefined)
                continue;
            merged.set(id, need);
            pending.push(need);
        }
    }
    const ids = [...pb.keys(), ...[...px.keys(), ...py.keys()].filter((id) => !pb.has(id))];
    const num = new Map([...new Set(ids)].map((id, i) => [id, i]));
    const seq = (p) => [...p.keys()].filter((id) => merged.has(id)).map((id) => num.get(id));
    const name = [...num.keys()];
    const basePos = new Map([...pb.keys()].map((id, i) => [num.get(id), i]));
    const order = mergeOrder({
        hasBase: true,
        whole: null,
        seqX: seq(px),
        seqY: seq(py),
        basePos: (e) => basePos.get(e) ?? -1,
        level: () => -1,
        text: (e) => merged.get(name[e]),
    });
    const out = order.map((e) => merged.get(name[e]));
    const rank = (line) => (line.startsWith('{"type"') ? 0 : line.startsWith('{"file"') ? 2 : 1);
    return out.map((line, i) => ({ line, i })).sort((p, q) => rank(p.line) - rank(q.line) || p.i - q.i).map((p) => p.line);
}
/** Two ⚠️ blocks for one place: the same versions → one block; changed apart inside → merged; else both, never one inside the other. */
function mergeConflicts(b, x, y) {
    if (x.key === y.key)
        return [x.lines.join('\n') <= y.lines.join('\n') ? x : y];
    const vx = versionsOf(x);
    const vy = versionsOf(y);
    const vb = b && b.kind === 'conflict' ? versionsOf(b) : null;
    if (vx && vy && vb) {
        const parts = [];
        for (const k of [0, 1]) {
            const ctx = { labels: ['', '', ''], conflicts: 0, absorbed: new Set() };
            const merged = mergeTexts(ctx, vb.parts[k], vx.parts[k], vy.parts[k]);
            if (ctx.conflicts > 0)
                break;
            parts.push(merged);
        }
        const noteOf = (line) => labelOf(line)?.note ?? '';
        const label = (k) => three(vb.labels[k], vx.labels[k], vy.labels[k], (p, q) => (noteOf(p) === noteOf(q) ? smaller(p, q) : noteOf(p) === noteOf(vb.labels[k]) ? q : p));
        // Two notes on one label: both blocks (below), so that neither is lost.
        const clash = [0, 1, 2].some((k) => noteOf(vx.labels[k]) !== noteOf(vy.labels[k]) && noteOf(vx.labels[k]) !== noteOf(vb.labels[k]) && noteOf(vy.labels[k]) !== noteOf(vb.labels[k]));
        if (parts.length === 2 && !clash) {
            return [plain('conflict', [label(0), '', ...parts[0], '', label(1), '', ...parts[1], '', label(2)])];
        }
    }
    return x.lines.join('\n') <= y.lines.join('\n') ? [x, y] : [y, x];
}
/**
 * One side has the block between ⚠️ markers (`c`), the other one as a block
 * (`o`). What `o` says is in there already → the block, with the box and the
 * state `o` has now; `o` is a later edit of the version in there → that version
 * is replaced; anything else → the block and, after it, `o` (without the 🤖 id
 * the block already carries).
 */
function mergeIntoConflict(b, c, o) {
    const inside = insideOf(c);
    const base = b && b.kind !== 'conflict' ? b : undefined;
    const target = inside.keys.has(keyOf(o)) ? keyOf(o) : base && inside.keys.has(keyOf(base)) ? keyOf(base) : null;
    if (target === null) {
        if (o.marker && inside.ids.has(markerId(o)))
            return [withStateInside(c, base, o), makeItem([dress(o.lines[0], { ...o, marker: '' }), ...o.lines.slice(1)])];
        return [c, o];
    }
    if (o.kind !== 'item') {
        if (target === keyOf(o))
            return [c];
        // Loose text: the version in there is replaced line for line.
        const at = c.lines.findIndex((l) => trimEnd(l) === trimEnd(base.lines[0]));
        if (at < 0 || base.lines.length !== 1)
            return [c, o];
        return [plain('conflict', [...c.lines.slice(0, at), ...o.lines, ...c.lines.slice(at + 1)])];
    }
    let done = false;
    const lines = [];
    for (let i = 0; i < c.lines.length;) {
        let j = i + 1;
        if (!ITEM_RE.test(c.lines[i])) {
            lines.push(c.lines[i]);
            i = j;
            continue;
        }
        while (j < c.lines.length && continues(c.lines[j]))
            j++;
        const item = makeItem(c.lines.slice(i, j));
        i = j;
        if (done || keyOf(item) !== target) {
            lines.push(...item.lines);
            continue;
        }
        done = true;
        const box = three(base?.box, item.box, o.box, tieBox);
        const note = (k) => three(base?.[k], item[k], o[k], tieNote);
        lines.push(dress(o.lines[0], { ...item, box, marker: item.marker, due: note('due'), alarm: note('alarm'), rank: note('rank') }), ...o.lines.slice(1));
    }
    return [withStateInside(plain('conflict', lines), base, o)];
}
/** A ⚠️ block whose 🤖 id of `o` (if it is in there) has the state `o` gives it. */
function withStateInside(c, base, o) {
    if (!o.marker)
        return c;
    const lines = c.lines.map((line) => {
        if (!ITEM_RE.test(line))
            return line;
        const p = parseHead(line);
        if (!p.marker || p.marker.slice(0, 5) !== markerId(o))
            return line;
        return dress(line, { ...p, marker: three(base?.marker || undefined, p.marker, o.marker, tieMarker) });
    });
    return plain('conflict', lines);
}
/** Above this many blocks out of order, one side's order is taken as it is. */
const MAX_REORDERED = 1500;
/**
 * The order of the result. The elements of both sides, pair by pair: where the
 * sides agree, that; where they do not, the one that changed it since the base
 * (a pair has two orders, so exactly one did). When those pairs make a cycle —
 * both sides moved blocks across each other — the blocks in it take the order
 * of ONE of the sides. What only one side has goes where that side put it.
 */
function mergeOrder(o) {
    const inY = new Set(o.seqY);
    const isCore = (e) => !o.hasBase || o.basePos(e) >= 0;
    const cx = o.seqX.filter((e) => inY.has(e) && isCore(e));
    const inCore = new Set(cx);
    const cy = o.seqY.filter((e) => inCore.has(e));
    const core = orderCore(o, cx, cy);
    if (core.length === o.seqX.length && core.length === o.seqY.length)
        return core;
    return insertOwn(o, core);
}
function orderCore(o, cx, cy, depth = 0) {
    let a = 0;
    while (a < cx.length && cx[a] === cy[a])
        a++;
    if (a === cx.length)
        return [...cx];
    let z = cx.length;
    while (z > a && cx[z - 1] === cy[z - 1])
        z--;
    const mid = cx.slice(a, z);
    const midY = cy.slice(a, z);
    return [...cx.slice(0, a), ...orderWindow(o, mid, midY, depth), ...cx.slice(z)];
}
function orderWindow(o, cx, cy, depth = 0) {
    if (sameOrder(cx, cy))
        return [...cx];
    if (!o.hasBase || cx.length > MAX_REORDERED)
        return oneOrder(o, cx, cy);
    const groups = orderPairs(o, cx, cy);
    if (groups.every((g) => g.length === 1))
        return groups.map((g) => g[0]);
    // Some pairs make a cycle. The first of these readings that is final (ordering it again with either side gives it):
    // what each side moved, as moves; each cycle in the order of one side; everything in the order of one side.
    if (cx.length <= MAX_MOVES && depth < MAX_DEPTH && !o.whole) {
        const perCycle = [];
        for (const group of groups) {
            const set = new Set(group);
            perCycle.push(...(group.length === 1 ? group : oneOrder(o, cx.filter((e) => set.has(e)), cy.filter((e) => set.has(e)))));
        }
        for (const g of [readMoves(o, cx, cy), perCycle]) {
            if (!g)
                continue;
            if (sameOrder(g, cx) || sameOrder(g, cy))
                return g;
            if (sameOrder(orderCore(o, g, cy, depth + 1), g) && sameOrder(orderCore(o, cx, g, depth + 1), g))
                return g;
        }
    }
    return oneOrder(o, cx, cy);
}
/**
 * The elements as ordered groups: one element where the pairs give an order, a
 * cycle otherwise. A pair the sides have in different orders takes the one that
 * is not the base's.
 */
function orderPairs(o, cx, cy) {
    const n = cx.length;
    // Only one side reordered: its order.
    const inBaseOrder = (seq) => seq.every((e, i) => i === 0 || o.basePos(seq[i - 1]) < o.basePos(e));
    if (inBaseOrder(cx))
        return cy.map((e) => [e]);
    if (inBaseOrder(cy))
        return cx.map((e) => [e]);
    const posY = new Map(cy.map((e, i) => [e, i]));
    const bp = cx.map(o.basePos);
    const py = cx.map((e) => posY.get(e));
    const wins = new Int32Array(n);
    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++)
            wins[py[i] < py[j] || bp[i] > bp[j] ? i : j]++;
    }
    const byWins = cx.map((_, i) => i).sort((i, j) => wins[j] - wins[i] || i - j);
    // The top k beat all the rest when their wins add up to it.
    const out = [];
    let sum = 0;
    let start = 0;
    for (let k = 1; k <= n; k++) {
        sum += wins[byWins[k - 1]];
        if (sum !== (k * (k - 1)) / 2 + k * (n - k))
            continue;
        out.push(byWins.slice(start, k).map((i) => cx[i]));
        start = k;
    }
    return out;
}
/** One of two orders, whole: the side's that holds everything, else the one whose first different block reads smaller. */
function oneOrder(o, cx, cy) {
    if (o.whole)
        return o.whole === 'x' ? [...cx] : [...cy];
    for (let i = 0; i < cx.length; i++) {
        if (cx[i] === cy[i])
            continue;
        const [tx, ty] = [o.text(cx[i]), o.text(cy[i])];
        if (tx !== ty)
            return tx < ty ? [...cx] : [...cy];
    }
    return [...cx];
}
/** Above this many blocks out of order, moves are not read (quadratic, several times). */
const MAX_MOVES = 120;
/** How far the check that an order is final goes. */
const MAX_DEPTH = 3;
const sameOrder = (a, b) => a.length === b.length && a.every((e, i) => e === b[i]);
/**
 * Blocks the sides moved across each other, as moves: the blocks each side moved
 * (the fewest that explain its order) follow the block they follow there, the
 * rest keeps the base order.
 */
function readMoves(o, cx, cy) {
    const read = (p, q) => {
        const movedP = movedIn(o, p, movedIn(o, q, new Set()));
        const movedQ = movedIn(o, q, movedP);
        const skeleton = [...p].filter((e) => !movedP.has(e) && !movedQ.has(e)).sort((e, f) => o.basePos(e) - o.basePos(f));
        const after = new Map(); // moved → the element it follows (-1 = the start)
        for (const [seq, moved] of [[q, movedQ], [p, movedP]]) {
            seq.forEach((e, i) => {
                if (!moved.has(e))
                    return;
                const at = i > 0 ? seq[i - 1] : -1;
                const was = after.get(e);
                if (was !== undefined && was !== at) {
                    const t = (f) => (f < 0 ? '' : o.text(f));
                    after.set(e, t(was) > t(at) ? was : at);
                }
                else
                    after.set(e, at);
            });
        }
        const kids = new Map();
        for (const [e, at] of after) {
            const list = kids.get(at);
            if (list)
                list.push(e);
            else
                kids.set(at, [e]);
        }
        const out = [];
        const seen = new Set();
        const emit = (e) => {
            if (e >= 0) {
                if (seen.has(e))
                    return;
                seen.add(e);
                out.push(e);
            }
            for (const k of (kids.get(e) ?? []).sort((f, g) => (o.text(f) <= o.text(g) ? -1 : 1)))
                emit(k);
        };
        emit(-1);
        for (const e of skeleton)
            emit(e);
        return out.length === p.length ? out : null;
    };
    const a = read(cx, cy);
    const b = read(cy, cx);
    if (!a || !b)
        return a ?? b;
    return oneOrder(o, a, b);
}
/** Of a side's order, the fewest elements that moved; among those readings, the one that keeps most of `prefer` in place. */
function movedIn(o, seq, prefer) {
    const n = seq.length;
    const score = new Array(n).fill(0);
    const prev = new Array(n).fill(-1);
    let best = -1;
    for (let i = 0; i < n; i++) {
        const own = n + 1 + (prefer.has(seq[i]) ? 1 : 0);
        score[i] = own;
        for (let j = 0; j < i; j++) {
            if (o.basePos(seq[j]) < o.basePos(seq[i]) && score[j] + own > score[i]) {
                score[i] = score[j] + own;
                prev[i] = j;
            }
        }
        if (best < 0 || score[i] > score[best])
            best = i;
    }
    const keep = new Set();
    for (let i = best; i >= 0; i = prev[i])
        keep.add(seq[i]);
    return new Set(seq.filter((e) => !keep.has(e)));
}
/**
 * `core` (the base's blocks both sides keep, in order) with the rest: what a side
 * added goes after the block it follows there — or before the next one, when
 * that is the one that stayed put — and, of the two sides' runs in one place,
 * what hangs from a list item first, so that nothing ends up under another item.
 */
function insertOwn(o, core) {
    const pos = new Map(core.map((e, i) => [e, i]));
    const board = o.board ?? (() => 0);
    // For each place of the core inside a board, the place right after it (-1 = it is not inside one).
    const closedAt = new Array(core.length + 1).fill(-1);
    let close = -1;
    for (let k = core.length - 1; k >= 0; k--) {
        if (board(core[k]) < 0)
            close = k + 1;
        else if (board(core[k]) > 0)
            close = -1;
        closedAt[k] = close;
    }
    // runs[k][side]: what goes between core elements k-1 and k, [0] after the first, [1] before the second.
    const runs = Array.from({ length: core.length + 1 }, () => [[[], []], [[], []]]);
    const slotOf = [new Map(), new Map()];
    for (const [side, seq] of [[0, o.seqX], [1, o.seqY]]) {
        const put = (slot, before, elems) => {
            runs[slot][side][before].push(...elems);
            for (const e of elems)
                slotOf[side].set(e, slot);
        };
        // Is a place of this side inside a board?
        let inBoard = 0;
        const boardAt = seq.map((e) => { const was = inBoard; inBoard = Math.max(0, inBoard + board(e)); return was > 0; });
        const own = seq.filter((e) => pos.has(e));
        const stay = inSomeRun(own.map((e) => pos.get(e)));
        const stays = new Set(own.filter((_, i) => stay.has(i)));
        let prev = -1;
        for (let i = 0; i < seq.length;) {
            if (pos.has(seq[i])) {
                prev = seq[i++];
                continue;
            }
            let j = i;
            while (j < seq.length && !pos.has(seq[j]))
                j++;
            const chain = seq.slice(i, j);
            const outside = !boardAt[i] && chain.every((e) => board(e) === 0);
            i = j;
            const next = j < seq.length ? seq[j] : -1;
            const pp = prev < 0 ? -1 : pos.get(prev);
            const np = next < 0 ? core.length : pos.get(next);
            if (np === pp + 1) {
                put(pp + 1, 0, chain);
                continue;
            }
            // What hangs from the item before goes with it.
            let k = 0;
            if (prev >= 0 && o.level(prev) >= 0)
                while (k < chain.length && o.level(chain[k]) > 0)
                    k++;
            put(pp + 1, 0, chain.slice(0, k));
            const rest = chain.slice(k);
            if (rest.length === 0)
                continue;
            const last = rest[rest.length - 1];
            const parentOfNext = next >= 0 && o.level(last) >= 0 && o.level(next) > o.level(last);
            const prevStays = prev < 0 || stays.has(prev);
            const nextStays = next < 0 || stays.has(next);
            if (o.hasBase && (parentOfNext || (!prevStays && nextStays)))
                put(np, 1, rest);
            else {
                // Past what the other side put under the item before: it must not end up under this one.
                const level = Math.max(0, o.level(rest[0]));
                let slot = pp + 1;
                while (slot < core.length && o.level(core[slot]) > level)
                    slot++;
                put(outside && closedAt[slot] >= 0 ? closedAt[slot] : slot, 0, rest);
            }
        }
    }
    // New on both sides, in two places: where the side that holds everything has it, else the later one.
    for (const [e, sx] of slotOf[0]) {
        const sy = slotOf[1].get(e);
        if (sy === undefined || sx === sy)
            continue;
        const side = o.whole ? (o.whole === 'x' ? 1 : 0) : sx < sy ? 0 : 1;
        for (const run of runs[side === 0 ? sx : sy][side]) {
            const at = run.indexOf(e);
            if (at >= 0)
                run.splice(at, 1);
        }
    }
    const out = [];
    for (let k = 0; k <= core.length; k++) {
        const [x, y] = runs[k];
        const ax = [...x[0], ...x[1]];
        const ay = [...y[0], ...y[1]];
        if (ax.length === 0 || ay.length === 0)
            out.push(...ax, ...ay);
        else if (ax.some((e) => ay.includes(e)))
            joinCommon(o, out, ax, ay);
        else
            for (const i of [0, 1])
                out.push(...joinRuns(o, out, x[i], y[i]));
        if (k < core.length)
            out.push(core[k]);
    }
    return out;
}
/** Two runs in one place that share elements: the shared ones hold the order, the rest goes around them. */
function joinCommon(o, out, x, y) {
    const common = x.filter((e) => y.includes(e));
    const t = (s) => s.map(o.text).join('\n');
    if (!sameOrder(common, y.filter((e) => x.includes(e)))) {
        const [one, two] = t(x) <= t(y) ? [x, y] : [y, x];
        out.push(...one, ...two.filter((e) => !one.includes(e)));
        return;
    }
    let i = 0;
    let j = 0;
    for (const e of [...common, -1]) {
        const ei = e < 0 ? x.length : x.indexOf(e);
        const ej = e < 0 ? y.length : y.indexOf(e);
        out.push(...joinRuns(o, out, x.slice(i, ei), y.slice(j, ej)));
        if (e >= 0)
            out.push(e);
        i = ei + 1;
        j = ej + 1;
    }
}
/** Two runs in one place: level by level of the items above, the deeper first. */
function joinRuns(o, above, x, y) {
    if (x.length === 0 || y.length === 0)
        return [...x, ...y];
    const levels = [];
    let limit = Infinity;
    for (let i = above.length - 1; i >= 0 && limit > 0; i--) {
        const lv = o.level(above[i]);
        if (lv < 0)
            break;
        if (lv < limit) {
            levels.push(lv);
            limit = lv;
        }
    }
    const out = [];
    const restX = [...x];
    const restY = [...y];
    const emit = (a, b) => {
        const t = (s) => s.map(o.text).join('\n');
        if (t(a) <= t(b))
            out.push(...a, ...b);
        else
            out.push(...b, ...a);
    };
    for (const lv of levels) {
        const take = (rest) => {
            let k = 0;
            while (k < rest.length && o.level(rest[k]) > lv)
                k++;
            return rest.splice(0, k);
        };
        emit(take(restX), take(restY));
    }
    emit(restX, restY);
    return out;
}
function read(cache, text) {
    let r = cache.get(text);
    if (!r) {
        const split = splitLines(text);
        r = { ...split, open: split.lines.length > 0 && leavesFenceOpen(split.lines), docs: [] };
        cache.set(text, r);
    }
    return r;
}
/** Paragraphs at most in a run read as one split or joined. */
const MAX_RUN = 8;
/** A document with the blocks [from, to) as one loose text, the blank lines between them included. */
function joined(doc, from, to) {
    if (to - from < 2)
        return doc;
    const lines = [];
    for (let i = from; i < to; i++)
        lines.push(...(i > from ? doc.gaps[i] : []), ...doc.blocks[i].lines);
    return {
        blocks: [...doc.blocks.slice(0, from), plain('line', lines), ...doc.blocks.slice(to)],
        gaps: [...doc.gaps.slice(0, from + 1), ...doc.gaps.slice(to)],
    };
}
/**
 * A side that split a paragraph in several, or joined several in one, while the
 * other one edited it: both are read as ONE text on the three sides (so it is the
 * same edit or a conflict — never a sentence left over in its old version).
 */
function regroup(B, X, Y) {
    let docs = [B, X, Y];
    for (let round = 0; round < 4; round++) {
        const next = regroupOne(docs);
        if (!next)
            break;
        docs = next;
    }
    return docs;
}
function regroupOne([B, X, Y]) {
    const keys = (d) => d.blocks.map(keyOf);
    for (const [S, O, swap] of [[X, Y, false], [Y, X, true]]) {
        const same = [...lcs(keys(B), keys(S)), [B.blocks.length, S.blocks.length]];
        const other = new Map(lcs(keys(B), keys(O)));
        let b0 = 0;
        let s0 = 0;
        for (const [b1, s1] of same) {
            const [nb, ns] = [b1 - b0, s1 - s0];
            const [from, sFrom] = [b0, s0];
            b0 = b1 + 1;
            s0 = s1 + 1;
            if (nb === ns || (nb !== 1 && ns !== 1) || nb < 1 || ns < 1 || nb > MAX_RUN || ns > MAX_RUN)
                continue;
            const run = (d, i, j) => d.blocks.slice(i, j);
            const [rb, rs] = [run(B, from, b1), run(S, sFrom, s1)];
            if ([...rb, ...rs].some((b) => b.kind !== 'line'))
                continue;
            const words = (bs) => lineWords(bs.map((b) => b.key).join(' '));
            const [wb, ws] = [words(rb), words(rs)];
            if (Math.min(wb.length, ws.length) < 3 || compareWords(wb, ws).dice < 0.8)
                continue;
            // The same stretch of the other side, between what it has from before and after.
            const oFrom = from === 0 ? 0 : (other.get(from - 1) ?? -2) + 1;
            const oTo = b1 === B.blocks.length ? O.blocks.length : other.get(b1) ?? -1;
            if (oFrom < 0 || oTo <= oFrom || oTo - oFrom > MAX_RUN)
                continue;
            const ro = run(O, oFrom, oTo);
            if (ro.some((b) => b.kind !== 'line') || (ro.length === rb.length && ro.every((b, i) => b.key === rb[i].key)))
                continue;
            if (ro.length === 1 && rs.length === 1 && rb.length === 1)
                continue;
            const [db, ds, dO] = [joined(B, from, b1), joined(S, sFrom, s1), joined(O, oFrom, oTo)];
            if (db === B && ds === S && dO === O)
                continue;
            return swap ? [db, dO, ds] : [db, ds, dO];
        }
    }
    return null;
}
/** The lines of the merge of three texts (base null = unknown). */
function mergeTexts(ctx, base, x, y) {
    if (sameLines(x, y))
        return [...x];
    if (base && sameLines(base, x))
        return [...y];
    if (base && sameLines(base, y))
        return [...x];
    const fences = !leavesFenceOpen(x) && !leavesFenceOpen(y) && !(base && leavesFenceOpen(base));
    const B = base ? tokenize(base, fences) : null;
    const X = tokenize(x, fences);
    const Y = tokenize(y, fences);
    return mergeDocs(ctx, B, X, Y);
}
function mergeDocs(ctx, B, X, Y) {
    markTwins(B ? B.blocks : null, X.blocks, Y.blocks);
    const { elems, ofL, ofR } = identify(B ? B.blocks : null, X.blocks, Y.blocks);
    const result = elems.map((e) => {
        const b = B && e.b >= 0 ? B.blocks[e.b] : undefined;
        const x = e.l >= 0 ? X.blocks[e.l] : undefined;
        const y = e.r >= 0 ? Y.blocks[e.r] : undefined;
        if (x && y)
            return mergeVersions(ctx, b, x, y);
        const only = (x ?? y);
        return b && !changed(only, b) ? null : [only];
    });
    dropHeld(elems, result, X.blocks, Y.blocks, ofL, ofR);
    // What a kept block hangs from is kept with it: an item never ends up under another one.
    // (And what a side put one under, when the other side left that one where it was and its parent there is not in the result either.)
    const [px, py, pb] = parentsOf(elems, B ? B.blocks : [], X.blocks, Y.blocks, ofL, ofR);
    for (const [blocks, of, other, mine, theirs] of [[X.blocks, ofL, 'r', px, py], [Y.blocks, ofR, 'l', py, px]]) {
        for (let i = 0; i < blocks.length; i++) {
            const e = of[i];
            if (blocks[i].level <= 0 || result[e] === null)
                continue;
            const was = pb.get(e);
            if (elems[e][other] >= 0 && (elems[e].b < 0 || mine.get(e) === was || theirs.get(e) !== was || (was !== undefined && result[was] !== null)))
                continue;
            let lv = blocks[i].level;
            for (let k = i - 1; k >= 0 && lv > 0; k--) {
                if (blocks[k].level < 0)
                    break;
                if (blocks[k].level >= lv)
                    continue;
                lv = blocks[k].level;
                if (result[of[k]] === null)
                    result[of[k]] = [blocks[k]];
            }
        }
    }
    const textCache = new Map();
    const text = (e) => {
        let t = textCache.get(e);
        if (t === undefined) {
            t = result[e]
                .map((v) => ('prose' in v ? [v.prose.x.join('\n'), v.prose.y.join('\n')].sort().join('\n') : v.kind === 'item' ? v.key : v.lines.join('\n')))
                .join('\n')
                .split('\n')
                .filter((l) => !isBlank(l) && !isLabel(l))
                .join('\n');
            textCache.set(e, t);
        }
        return t;
    };
    const blockOf = (e) => (elems[e].l >= 0 ? X.blocks[elems[e].l] : Y.blocks[elems[e].r]);
    const stands = standIns(B ? B.blocks : [], X.blocks, Y.blocks, elems, ofL, ofR, result);
    const seqOf = (of, stand) => [...of].map((e) => stand.get(e) ?? e).filter((e) => result[e] !== null);
    const order = underTheirOwn(elems, result, B ? B.blocks : [], X.blocks, Y.blocks, ofL, ofR, mergeOrder({
        hasBase: B !== null,
        whole: whichHolds(elems, result, X.blocks, ofL, Y.blocks, ofR),
        seqX: seqOf(ofL, stands.x),
        seqY: seqOf(ofR, stands.y),
        basePos: (e) => stands.place.get(e) ?? elems[e].b,
        level: (e) => blockOf(e).level,
        board: (e) => boardMark(blockOf(e)),
        text,
    }));
    renumber(elems, result, order, B ? B.blocks : null, X.blocks, Y.blocks);
    return render(ctx, elems, result, order, B, X, Y);
}
/** The item each one hangs from (elements), on each side and in the base. */
function parentsOf(elems, B, X, Y, ofX, ofY) {
    const parents = (S, of) => {
        const out = new Map();
        const open = [];
        S.forEach((b, i) => {
            if (b.kind !== 'item')
                open.length = 0;
            while (open.length && S[open[open.length - 1]].level >= b.level)
                open.pop();
            if (b.kind !== 'item')
                return;
            if (open.length)
                out.set(of[i], of[open[open.length - 1]]);
            open.push(i);
        });
        return out;
    };
    const ofB = new Int32Array(B.length).fill(-1);
    elems.forEach((e, i) => { if (e.b >= 0)
        ofB[e.b] = i; });
    return [parents(X, ofX), parents(Y, ofY), parents(B, ofB)];
}
/**
 * An item new on one side (or on both, in one place) hangs from the item it was
 * written under, when that one is in the result: what it stood next to may have
 * gone to another one. One that hangs from nothing, from the item the side that
 * moved it put it under, or as it is on the side that has it under none.
 */
function underTheirOwn(elems, result, B, X, Y, ofX, ofY, order) {
    const item = (e) => {
        const v = result[e];
        return v && v.length === 1 && !('prose' in v[0]) && v[0].kind === 'item' ? v[0] : null;
    };
    if (!order.some((e) => (item(e)?.level ?? 0) > 0))
        return order;
    const [px, py, pb] = parentsOf(elems, B, X, Y, ofX, ofY);
    let out = order;
    // What each one hangs from now; only the ones that hang from another are looked at.
    const hangs = new Map();
    const above = [];
    for (const e of order) {
        const b = item(e);
        if (!b)
            above.length = 0;
        while (above.length && item(above[above.length - 1]).level >= (b?.level ?? -1))
            above.pop();
        if (b && above.length)
            hangs.set(e, above[above.length - 1]);
        if (b)
            above.push(e);
    }
    for (const e of order) {
        const own = item(e);
        if (!own || own.level <= 0)
            continue;
        const [inX, inY] = [px.get(e), py.get(e)];
        const there = (n) => n !== undefined && result[n] !== null;
        let want = elems[e].l < 0 ? inY : elems[e].r < 0 || inX === inY || inY === pb.get(e) ? inX : inX === pb.get(e) ? inY : undefined;
        // Where the other side left it, when what one put it under is gone.
        if (elems[e].l >= 0 && elems[e].r >= 0 && want !== undefined && !there(want) && !hangs.has(e))
            want = want === inX ? inY : inX;
        const top = want === undefined ? null : item(want);
        if (want === undefined || hangs.get(e) === want || !top || top.level >= own.level)
            continue;
        const at = out.indexOf(e);
        let k = at - 1;
        while (k >= 0 && (item(out[k])?.level ?? -1) >= own.level)
            k--;
        if ((k >= 0 && out[k] === want) || !out.includes(want))
            continue;
        let end = at + 1;
        while (end < out.length && (item(out[end])?.level ?? -1) > own.level)
            end++;
        const moved = out.slice(at, end);
        const rest = [...out.slice(0, at), ...out.slice(end)];
        if (moved.includes(want))
            continue;
        // After the one it was written after, if that is there; else first.
        const [S, of, s] = elems[e].l >= 0 && inX === want ? [X, ofX, elems[e].l] : [Y, ofY, elems[e].r];
        const w = rest.indexOf(want);
        let last = w + 1;
        while (last < rest.length && (item(rest[last])?.level ?? -1) > top.level)
            last++;
        let to = w + 1;
        for (let i = s - 1; i >= 0 && of[i] !== want; i--) {
            const n = rest.indexOf(of[i]);
            if (n <= w || n >= last)
                continue;
            to = n + 1;
            while (to < last && (item(rest[to])?.level ?? -1) > own.level)
                to++;
            break;
        }
        if (S[s].kind === 'item')
            out = [...rest.slice(0, to), ...moved, ...rest.slice(to)];
    }
    let top = -1;
    out.forEach((e, i) => {
        const b = item(e);
        // (Under a ⚠️ block, its parent may be in there.)
        const v = i > 0 ? result[out[i - 1]] : [];
        const marked = v.some((x) => 'prose' in x || x.kind === 'conflict');
        const flat = [X[elems[e].l], Y[elems[e].r]].some((x) => x?.kind === 'item' && x.level === 0);
        if (b && b.level > 0 && top < 0 && !marked && flat)
            result[e] = [makeItem([dress(b.lines[0], { ...parseHead(b.lines[0]), indent: '' }), ...b.lines.slice(1)])];
        const now = item(e);
        top = now ? (top < 0 ? now.level : Math.min(top, now.level)) : marked ? top : -1;
        if (now && now.level === 0)
            top = 0;
    });
    return out;
}
/** The same block, its number in a list aside. */
function sameBlock(a, b) {
    if (a.kind !== 'item' || b.kind !== 'item')
        return sameLines(a.lines, b.lines);
    return a.key === b.key && a.box === b.box && a.marker === b.marker && a.due === b.due && a.alarm === b.alarm && a.rank === b.rank && a.indent === b.indent && a.bullet === b.bullet;
}
/** Does a side have every block of the result, as it is there, and nothing else? */
function holdsAll(elems, result, S, of, side) {
    if (of.some((e) => result[e] === null))
        return false;
    return elems.every((e, i) => {
        const v = result[i];
        if (v === null)
            return true;
        return e[side] >= 0 && v.length === 1 && !('prose' in v[0]) && sameBlock(v[0], S[e[side]]);
    });
}
/** The side (if it is one alone) that has the whole result. */
function whichHolds(elems, result, X, ofX, Y, ofY) {
    const [x, y] = [holdsAll(elems, result, X, ofX, 'l'), holdsAll(elems, result, Y, ofY, 'r')];
    return x === y ? null : x ? 'x' : 'y';
}
/**
 * A line a side wrote in the very place of a base block it no longer has takes
 * that block's PLACE (nothing else of it): where the other side moved the block,
 * the line goes. `place`: element → base position; `x` / `y`: in the sequence of
 * that side, the base block's element reads as the line's.
 */
function standIns(B, X, Y, elems, ofL, ofR, result) {
    const out = { place: new Map(), x: new Map(), y: new Map() };
    if (B.length === 0)
        return out;
    const elemOfBase = new Int32Array(B.length).fill(-1);
    elems.forEach((e, i) => { if (e.b >= 0)
        elemOfBase[e.b] = i; });
    const taken = new Set();
    for (const [S, of, other, theirs] of [[X, ofL, 'r', out.y], [Y, ofR, 'l', out.x]]) {
        const m = { toBase: new Int32Array(S.length), toSide: new Int32Array(B.length).fill(-1) };
        for (let s = 0; s < S.length; s++) {
            m.toBase[s] = elems[of[s]].b;
            if (m.toBase[s] >= 0)
                m.toSide[m.toBase[s]] = s;
        }
        const matched = [];
        for (let s = 0; s < S.length; s++)
            if (m.toBase[s] >= 0)
                matched.push([s, m.toBase[s]]);
        // Only on a side that moved nothing: else it cannot be told what stands where.
        if (matched.some(([, b], i) => i > 0 && matched[i - 1][1] > b))
            continue;
        const bounds = [[-1, -1], ...matched, [S.length, B.length]];
        for (let k = 1; k < bounds.length; k++) {
            // One block on each side, alone between two that are in both.
            const [s, b] = [bounds[k][0] - 1, bounds[k][1] - 1];
            if (bounds[k - 1][0] !== s - 1 || bounds[k - 1][1] !== b - 1 || m.toBase[s] >= 0 || m.toSide[b] >= 0)
                continue;
            const e = of[s];
            const gone = elemOfBase[b];
            if (S[s].kind !== B[b].kind || S[s].level !== B[b].level || taken.has(b))
                continue;
            // A side that has both the block and the line did not see one replace the other.
            if (result[e] === null || (gone >= 0 && (result[gone] !== null || (elems[e][other] >= 0 && elems[gone][other] >= 0))))
                continue;
            taken.add(b);
            // Two places for one line: it has none.
            out.place.set(e, out.place.has(e) ? -1 : b);
            if (gone >= 0 && elems[e][other] < 0)
                theirs.set(gone, e);
        }
    }
    return out;
}
/** Blocks of one side whose text the other side holds inside a ⚠️ block: they are there already. */
function dropHeld(elems, result, X, Y, ofX, ofY) {
    for (const [S, O, ofO, mine, other] of [[X, Y, ofY, 'l', 'r'], [Y, X, ofX, 'r', 'l']]) {
        const keysIn = (blocks) => new Set(blocks.filter((c) => c.kind === 'conflict').flatMap((c) => [...insideOf(c).keys]));
        // As they are in the result: merging two versions of a block may take a line out of it.
        const held = keysIn([...ofO].flatMap((e, i) => (O[i].kind !== 'conflict' ? [] : (result[e] ?? []).filter((v) => !('prose' in v)))));
        if (held.size === 0)
            continue;
        const mineInside = keysIn(S);
        elems.forEach((e, i) => {
            if (result[i] === null || e[mine] < 0 || e[other] >= 0)
                return;
            const b = S[e[mine]];
            if (b.kind === 'conflict' || b.key === '')
                return;
            if (held.has(keyOf(b)) && !mineInside.has(keyOf(b)))
                result[i] = null;
        });
    }
}
/** The numbers of an ordered list, when both sides keep it numbered in a row. */
function renumber(elems, result, order, B, X, Y) {
    const item = (e) => {
        const v = result[e];
        if (v.length !== 1 || 'prose' in v[0] || v[0].kind !== 'item')
            return null;
        return v[0];
    };
    /** The items of the list around block i of a side: same indentation, only deeper items in between. */
    const inARow = (S, i) => {
        for (const dir of [-1, 1]) {
            for (let k = i + dir; k >= 0 && k < S.length; k += dir) {
                if (S[k].kind !== 'item' || S[k].level < S[i].level)
                    break;
                if (S[k].level > S[i].level)
                    continue;
                if (S[k].bullet !== 'ol')
                    break;
                if (Number(S[k].ord) !== Number(S[i].ord) + dir || /^0\d/.test(S[k].ord))
                    return false;
                break;
            }
        }
        return !/^0\d/.test(S[i].ord);
    };
    /** The number the list around block i of a side starts with. */
    const startOf = (S, i) => {
        let start = Number(S[i].ord);
        for (let k = i - 1; k >= 0 && S[k].kind === 'item' && S[k].level >= S[i].level; k--) {
            if (S[k].level > S[i].level)
                continue;
            if (S[k].bullet !== 'ol')
                break;
            start = Number(S[k].ord);
        }
        return start;
    };
    for (let i = 0; i < order.length;) {
        const first = item(order[i]);
        if (!first || first.bullet !== 'ol') {
            i++;
            continue;
        }
        const run = [];
        let j = i;
        for (; j < order.length; j++) {
            const b = item(order[j]);
            if (!b || b.level < first.level)
                break;
            if (b.level > first.level)
                continue;
            if (b.bullet !== 'ol')
                break;
            run.push(order[j]);
        }
        // The numbers are the user's (2023., 2024.…) unless they only count: from 1, or from where all three texts start.
        const starts = run.flatMap((e) => [...(elems[e].l >= 0 ? [startOf(X, elems[e].l)] : []), ...(elems[e].r >= 0 ? [startOf(Y, elems[e].r)] : [])]);
        const before = B ? run.flatMap((e) => (elems[e].b >= 0 && B[elems[e].b].bullet === 'ol' ? [startOf(B, elems[e].b)] : [])) : [];
        const counted = starts.every((n) => n === starts[0]) && (starts[0] === 1 || before.every((n) => n === starts[0]));
        const sequential = counted && run.every((e) => {
            const { l, r } = elems[e];
            return (l < 0 || (X[l].bullet === 'ol' && inARow(X, l))) && (r < 0 || (Y[r].bullet === 'ol' && inARow(Y, r)));
        });
        if (sequential) {
            const start = starts[0];
            run.forEach((e, k) => {
                const b = item(e);
                const ord = String(start + k);
                if (b.ord !== ord)
                    result[e] = [makeItem([dress(b.lines[0], { ...b, ord }), ...b.lines.slice(1)])];
            });
        }
        i = Math.max(j, i + 1);
    }
}
/** The blocks in order, with the blank lines between them and the conflicts written. */
function render(ctx, elems, result, order, B, X, Y) {
    const START = -1;
    const END = -2;
    /** The blank lines between two elements on a side when they are next to each other there, else null. */
    const between = (doc, at, u, v) => {
        const i = u === START ? -1 : at(u);
        const j = v === END ? doc.blocks.length : at(v);
        if ((u !== START && i < 0) || (v !== END && j < 0))
            return null;
        return j === i + 1 ? doc.gaps[j] : null;
    };
    const atX = (e) => elems[e].l;
    const atY = (e) => elems[e].r;
    const atB = (e) => elems[e].b;
    const same = (p, q) => sameLines(p, q);
    const longer = (p, q) => (p.length !== q.length ? (p.length > q.length ? p : q) : p.join('\n') <= q.join('\n') ? p : q);
    const gapOf = (u, v) => {
        const gx = between(X, atX, u, v);
        const gy = between(Y, atY, u, v);
        if (gx && gy) {
            if (same(gx, gy))
                return gx;
            const gb = B ? between(B, atB, u, v) : null;
            if (gb && same(gx, gb))
                return gy;
            if (gb && same(gy, gb))
                return gx;
            return longer(gx, gy);
        }
        if (gx || gy)
            return (gx ?? gy);
        // Not neighbours on either side.
        if (u === START || v === END) {
            const [bx, by] = u === START ? [X.gaps[0], Y.gaps[0]] : [X.gaps[X.gaps.length - 1], Y.gaps[Y.gaps.length - 1]];
            const bb = B ? (u === START ? B.gaps[0] : B.gaps[B.gaps.length - 1]) : undefined;
            if (same(bx, by) || (bb && same(by, bb)))
                return bx;
            if (bb && same(bx, bb))
                return by;
            return longer(bx, by);
        }
        const all = [];
        for (const [doc, at] of [[X, atX], [Y, atY]]) {
            if (at(u) >= 0)
                all.push(doc.gaps[at(u) + 1]);
            if (at(v) >= 0)
                all.push(doc.gaps[at(v)]);
        }
        const items = kindOf(u) === 'item' && kindOf(v) === 'item';
        let best = all[0];
        for (const g of all) {
            if (items ? g.length < best.length : g.length > best.length)
                best = g;
        }
        if (best.length === 0 && !items && kindOf(u) !== 'mark' && kindOf(v) !== 'mark' && kindOf(u) !== 'head')
            return [''];
        return best;
    };
    const blockOf = (e) => (elems[e].l >= 0 ? X.blocks[elems[e].l] : Y.blocks[elems[e].r]);
    const kindOf = (e) => (e < 0 ? 'mark' : blockOf(e).kind);
    // Flat list of what is written, with the gap before each.
    const out = [];
    let prev = START;
    for (const e of order) {
        ;
        result[e].forEach((v, k) => out.push({ v, gap: k === 0 ? gapOf(prev, e) : [''] }));
        prev = e;
    }
    const tail = gapOf(prev, END);
    const lines = [];
    let last = null;
    const write = (b, gap) => {
        let g = gap;
        if (last && g.length === 0) {
            const tight = last.kind === 'conflict' || b.kind === 'conflict' || (last.kind === 'table' && b.kind === 'table') ||
                // Right under an item a loose line would read as the item's own text.
                (last.kind === 'item' && b.kind !== 'item' && continues(b.lines[0]));
            if (tight)
                g = [''];
        }
        lines.push(...g, ...b.lines);
        last = b;
    };
    for (let i = 0; i < out.length; i++) {
        const { v, gap } = out[i];
        if (!('prose' in v)) {
            write(v, gap);
            continue;
        }
        // Contiguous texts in conflict are one block.
        const x = [...v.prose.x];
        const y = [...v.prose.y];
        while (i + 1 < out.length && 'prose' in out[i + 1].v) {
            const next = out[++i];
            x.push(...next.gap, ...next.v.prose.x);
            y.push(...next.gap, ...next.v.prose.y);
        }
        write(conflictBlock(ctx, { x, y }), gap);
    }
    lines.push(...tail);
    return lines;
}
// ── Nets ─────────────────────────────────────────────────────────────────────
/** Agent ids on more lines than either side had: the first line keeps the id (with the state further along), the rest lose the marker. */
function singleIds(out, x, y) {
    const idsOf = (lines) => {
        const c = new Map();
        lines.forEach((line, i) => {
            if (!line.includes('\u{1F916}') || !ITEM_RE.test(line))
                return;
            const { marker } = parseHead(line);
            if (!marker)
                return;
            const list = c.get(marker.slice(0, 5));
            if (list)
                list.push(i);
            else
                c.set(marker.slice(0, 5), [i]);
        });
        return c;
    };
    const co = idsOf(out);
    if ([...co.values()].every((l) => l.length === 1))
        return out;
    const cx = idsOf(x);
    const cy = idsOf(y);
    const lines = [...out];
    for (const [id, at] of co) {
        const allowed = Math.max(1, cx.get(id)?.length ?? 0, cy.get(id)?.length ?? 0);
        if (at.length <= allowed)
            continue;
        const marker = at.map((i) => parseHead(out[i]).marker).reduce(tieMarker);
        at.forEach((i, k) => { lines[i] = dress(out[i], { ...parseHead(out[i]), marker: k === 0 ? marker : k < allowed ? parseHead(out[i]).marker : '' }); });
    }
    return lines;
}
/**
 * A line under an item the result has more times than any of the texts, and the
 * base has: it was under one item, and each side put another item above it (or
 * edited the one it was under). Once is enough.
 */
function onceUnder(out, base, x, y) {
    const count = (lines) => {
        const c = new Map();
        for (const l of lines)
            c.set(l, (c.get(l) ?? 0) + 1);
        return c;
    };
    const co = count(out);
    const [cb, cx, cy] = [base, x, y].map(count);
    const extra = new Map();
    for (const [line, n] of co) {
        const most = Math.max(cb.get(line) ?? 0, cx.get(line) ?? 0, cy.get(line) ?? 0);
        if (n > most && cb.has(line) && continues(line) && line.trim().length >= 3)
            extra.set(line, n - most);
    }
    if (extra.size === 0)
        return out;
    const drop = new Set();
    let under = false;
    let fence = false;
    let marked = 0;
    out.forEach((line, i) => {
        const label = labelOf(line);
        if (label)
            marked += label.end ? -2 : 1;
        if (opensFence(line) || (fence && FENCE_RE.test(line)))
            fence = !fence;
        if (ITEM_RE.test(line))
            under = true;
        else if (!continues(line))
            under = false;
        else if (under && !fence && marked <= 0 && (extra.get(line) ?? 0) > 0 && out.indexOf(line) < i) {
            extra.set(line, extra.get(line) - 1);
            drop.add(i);
        }
    });
    return drop.size === 0 ? out : out.filter((_, i) => !drop.has(i));
}
/** What a line says: without indentation, bullet, number, box, marker, blanks; of a task, that with its annotations as well, and its agent task. */
function textsOf(line) {
    if (!ITEM_RE.test(line))
        return [line.trim()];
    const h = parseHead(line);
    const out = [h.body.trim()];
    if (h.due || h.alarm || h.rank)
        out.push(`${out[0]}\n${h.due} ${h.alarm} ${h.rank}`);
    if (h.marker)
        out.push(`id ${h.marker.slice(0, 5)}`);
    return out;
}
/**
 * Does `out` miss a text that had to survive: one a side wrote, or one the three
 * texts have once, or an item one of them wrote more times than it is there? Of a
 * table, its cells; of a label, the note on it; not the markers of a board or a
 * drawing (their attributes merge) nor the fences of a block. `absorbed`: texts
 * that are within a longer one, and what two versions of one task said.
 */
function losesText(base, x, y, out, absorbed) {
    const items = new Set();
    const count = (lines) => {
        const c = new Map();
        const add = (t) => c.set(t, (c.get(t) ?? 0) + 1);
        for (const line of lines) {
            if (isBlank(line) || FENCE_RE.test(line))
                continue;
            const label = labelOf(line);
            const comment = label ? null : commentOf(line);
            if (label) {
                if (label.note)
                    add(label.note);
            }
            else if (TABLE_RE.test(line)) {
                for (const v of valuesOf(line))
                    if (v !== '' && !/^:?-+:?$/.test(v))
                        add(`|${v}`);
            }
            else if (!comment || !/^\/?(?:kanban|drawing)$/.test(comment.name)) {
                const texts = textsOf(line);
                texts.forEach(add);
                if (ITEM_RE.test(line))
                    for (const t of texts)
                        items.add(t);
            }
        }
        return c;
    };
    const co = count(out);
    const cb = count(base ?? []);
    const cx = count(x);
    const cy = count(y);
    const there = (t, n) => absorbed.has(t) || (co.get(t) ?? 0) >= (items.has(t) && !t.startsWith('id ') ? n : 1);
    for (const [t, n] of cx)
        if (!cb.has(t) ? !there(t, n) : n === 1 && cb.get(t) === 1 && cy.get(t) === 1 && !there(t, 1))
            return true;
    for (const [t, n] of cy)
        if (!cb.has(t) && !there(t, n))
            return true;
    return false;
}
/** Are the lines of `a` all in `b`, in order, each item under the same item and heading? */
function onlyAdds(a, b) {
    const within = (p, q) => {
        let i = 0;
        for (const line of q)
            if (i < p.length && p[i] === line)
                i++;
        return i === p.length;
    };
    return within(a, b) && within(placedLines(a), placedLines(b));
}
/** Every line; an item with the heading above it and the item it hangs from. */
function placedLines(lines) {
    let head = '';
    const open = [];
    return lines.map((line) => {
        if (HEAD_RE.test(line)) {
            head = line;
            open.length = 0;
        }
        if (!ITEM_RE.test(line))
            return line;
        const level = parseHead(line).indent.length;
        while (open.length && open[open.length - 1].level >= level)
            open.pop();
        const parent = open.length ? open[open.length - 1].line : '';
        open.push({ level, line });
        return `${line}\n${head}\n${parent}`;
    });
}
/** The last resort: what the sides do not share at either end, whole, between markers. */
function coarse(ctx, x, y) {
    let p = 0;
    while (p < x.length && p < y.length && x[p] === y[p])
        p++;
    let q = 0;
    while (q < x.length - p && q < y.length - p && x[x.length - 1 - q] === y[y.length - 1 - q])
        q++;
    const block = conflictBlock(ctx, { x: x.slice(p, x.length - q), y: y.slice(p, y.length - q) });
    return [...x.slice(0, p), ...(p > 0 ? [''] : []), ...block.lines, ...(q > 0 ? [''] : []), ...x.slice(x.length - q)];
}
/** One pass: the merge of two sides in canonical order (the result does not depend on which is which). */
function mergeOnce(cache, base, a, b, labels, net) {
    if (a === b)
        return { text: a, conflicts: 0 };
    if (base !== null && base === a)
        return { text: b, conflicts: 0 };
    if (base !== null && base === b)
        return { text: a, conflicts: 0 };
    const swap = a > b;
    const x = read(cache, swap ? b : a);
    const y = read(cache, swap ? a : b);
    const o = base === null ? null : read(cache, base);
    const ls = [swap ? labels.b : labels.a, swap ? labels.a : labels.b, labels.end];
    let ctx = { labels: ls, conflicts: 0, absorbed: new Set() };
    let lines;
    budget = PASS_BUDGET;
    if (sameLines(x.lines, y.lines) || (o && sameLines(o.lines, y.lines)))
        lines = [...x.lines];
    else if (o && sameLines(o.lines, x.lines))
        lines = [...y.lines];
    // One side took the other's additions in and added its own (a line typed right under an item reads as the item's text).
    else if (o && onlyAdds(o.lines, y.lines) && onlyAdds(y.lines, x.lines))
        lines = [...x.lines];
    else if (o && onlyAdds(o.lines, x.lines) && onlyAdds(x.lines, y.lines))
        lines = [...y.lines];
    else if (Math.max(x.lines.length, y.lines.length, o ? o.lines.length : 0) > MAX_LINES)
        lines = coarse(ctx, x.lines, y.lines);
    else {
        const fences = !x.open && !y.open && !(o && o.open);
        const doc = (r) => { var _a, _b; return ((_a = r.docs)[_b = fences ? 1 : 0] ?? (_a[_b] = tokenize(r.lines, fences))); };
        const [db, dx, dy] = o ? regroup(doc(o), doc(x), doc(y)) : [null, doc(x), doc(y)];
        lines = mergeDocs(ctx, db, dx, dy);
    }
    if (net && losesText(o ? o.lines : null, x.lines, y.lines, lines, ctx.absorbed)) {
        ctx = { labels: ls, conflicts: 0, absorbed: new Set() };
        lines = coarse(ctx, x.lines, y.lines);
    }
    if (o)
        lines = onceUnder(lines, o.lines, x.lines, y.lines);
    lines = singleIds(lines, x.lines, y.lines);
    const finalNewline = o && x.finalNewline === o.finalNewline ? y.finalNewline : o && y.finalNewline === o.finalNewline ? x.finalNewline : x.finalNewline || y.finalNewline;
    const eols = [x.eol, y.eol].filter((e) => e !== null);
    const eol = eols.length > 0 && eols.every((e) => e === '\r\n') ? '\r\n' : '\n';
    return { text: (x.bom && y.bom ? '\uFEFF' : '') + (lines.length === 0 ? '' : lines.join(eol) + (finalNewline ? eol : '')), conflicts: ctx.conflicts };
}
/** Sections with more lines than this are not merged: both versions, between markers. */
const MAX_LINES = 40000;
/** With more conflicts than this the merge is done once (no check that the result is final). */
const MAX_CHECKED_CONFLICTS = 200;
/**
 * Merge of a section file two devices changed since `base` (null = its content
 * is unknown: then nothing tells a deletion from an addition, so nothing is
 * deleted, and two versions of one text are a conflict). A side that did not
 * change gives exactly the other one. Otherwise lines compare without their
 * terminators and the result is CRLF only when both sides are.
 *
 * `local`: the merging device's version; `remote`: the one already synced. They
 * only name the two halves of a conflict block, which reads:
 *   > <labels.local>
 *   (the merging device's lines)
 *   > <labels.remote>
 *   (the lines of the version already synced)
 *   > <labels.end>
 * with the halves in an order of their own (the same on every device), so either
 * label may come first.
 */
function mergeSectionText(base, local, remote, labels = exports.DEFAULT_SECTION_CONFLICT_LABELS) {
    const ls = { a: `> ${labels.local}`, b: `> ${labels.remote}`, end: `> ${labels.end}` };
    resetMerge([ls.a, ls.b, ls.end]);
    const cache = new Map();
    const first = mergeOnce(cache, base, local, remote, ls, true);
    if (first.text === local || first.text === remote || first.conflicts > MAX_CHECKED_CONFLICTS)
        return { content: first.text, conflicts: first.conflicts };
    // The result must be final: merged again with either side it stays as it is.
    // When it does not — blocks moved across each other in ways no order explains —
    // the results of merging it again are tried (the same lines, in another order).
    const bag = (text) => splitLines(text).lines.sort().join('\n');
    const lines = bag(first.text);
    const seen = new Set([first.text]);
    let queue = [first];
    for (let step = 0; step < 6 && queue.length > 0; step++) {
        const m = queue.shift();
        if (m.text === local || m.text === remote)
            return { content: m.text, conflicts: m.conflicts };
        const again = [mergeOnce(cache, base, m.text, remote, ls, false), mergeOnce(cache, base, local, m.text, ls, false)];
        if (again.every((n) => n.text === m.text))
            return { content: m.text, conflicts: m.conflicts };
        const fresh = again.filter((n) => !seen.has(n.text) && bag(n.text) === lines).map((n) => ({ text: n.text, conflicts: m.conflicts }));
        for (const n of fresh)
            seen.add(n.text);
        queue = [...queue, ...fresh.sort((p, q) => (p.text <= q.text ? -1 : 1))];
    }
    return { content: first.text, conflicts: first.conflicts };
}
// ── agent.md ─────────────────────────────────────────────────────────────────
// The reserved agent-task file of a note (agentTasks.ts): one block per task id,
// `key: value` lines, '---' and a body. Merged by what it is — block by block and
// key by key —, never as text: two blocks share most of their lines, and nobody
// would resolve a ⚠️ mark in a file nobody sees.
/** The order keys are written in: AGENT_META_KEYS of agentTasks.ts (pinned by tests/electron/mergeAgentDoc.test.ts). */
exports.AGENT_DOC_KEYS = [
    'title', 'section', 'state', 'createdAt', 'startedAt', 'finishedAt', 'lastSignal', 'machine', 'agent', 'cwd',
    'onFinish', 'batch', 'progress', 'question', 'failReason',
    'gitBranch', 'gitStartHead', 'gitEndHead', 'gitCommits', 'gitFilesChanged', 'orphanedAt',
];
const LATEST_KEYS = new Set(['startedAt', 'finishedAt', 'lastSignal', 'orphanedAt']);
const TASK_OPEN_RE = /^<!-- task:([a-z0-9]{5}) -->[ \t]*$/;
const TASK_CLOSE_RE = /^<!-- \/task:([a-z0-9]{5}) -->[ \t]*$/;
const META_RE = /^([A-Za-z][A-Za-z0-9]*):[ \t]?(.*)$/;
/** Same reading as parseAgentDoc, but for a repeated id: its blocks are joined. */
function readTaskDoc(text) {
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
    const blocks = [];
    const loose = [];
    for (let i = 0; i < lines.length;) {
        const open = TASK_OPEN_RE.exec(lines[i]);
        if (!open) {
            if (!isBlank(lines[i]) && !isLabel(lines[i]))
                loose.push(trimEnd(lines[i]));
            i++;
            continue;
        }
        i++;
        const inner = [];
        while (i < lines.length && !TASK_OPEN_RE.test(lines[i])) {
            const close = TASK_CLOSE_RE.exec(lines[i]);
            if (close && close[1] === open[1]) {
                i++;
                break;
            }
            inner.push(lines[i++]);
        }
        const sep = inner.indexOf('---');
        const meta = new Map();
        const odd = [];
        for (const line of sep < 0 ? inner : inner.slice(0, sep)) {
            const m = META_RE.exec(line);
            if (m)
                meta.set(m[1], m[2].trim());
            else if (!isBlank(line) && !isLabel(line))
                odd.push(trimEnd(line));
        }
        const body = sep < 0 ? [] : inner.slice(sep + 1);
        while (body.length && isBlank(body[0]))
            body.shift();
        while (body.length && isBlank(body[body.length - 1]))
            body.pop();
        if (body.length)
            body[body.length - 1] = body[body.length - 1].trimEnd();
        for (const [k, v] of meta)
            if (v === '')
                meta.delete(k);
        const twin = blocks.find((b) => b.id === open[1]);
        if (!twin)
            blocks.push({ id: open[1], meta, odd, body });
        else {
            for (const [k, v] of meta)
                if (!twin.meta.has(k))
                    twin.meta.set(k, v);
            twin.odd = unionLines(twin.odd, odd);
            twin.body = unionLines(twin.body, body);
        }
    }
    return { blocks, loose };
}
function writeTaskDoc(blocks, loose = []) {
    const parts = blocks.map((b) => [
        `<!-- task:${b.id} -->`,
        ...[...exports.AGENT_DOC_KEYS.filter((k) => b.meta.has(k)), ...[...b.meta.keys()].filter((k) => !exports.AGENT_DOC_KEYS.includes(k))].map((k) => `${k}: ${b.meta.get(k)}`),
        ...b.odd,
        '---',
        ...b.body.map((line) => (TASK_OPEN_RE.test(line) || TASK_CLOSE_RE.test(line) ? `\\${line}` : line)),
        `<!-- /task:${b.id} -->`,
    ].join('\n'));
    if (loose.length)
        parts.unshift(loose.join('\n'));
    return parts.length ? `${parts.join('\n\n')}\n` : '';
}
/** Every line of both: the common ones once, the rest in an order that does not depend on the sides. */
function unionLines(x, y) {
    const out = [];
    let i = 0;
    let j = 0;
    for (const [p, q] of [...lcs(x, y), [x.length, y.length]]) {
        const [mx, my] = [x.slice(i, p), y.slice(j, q)];
        if (mx.join('\n') <= my.join('\n'))
            out.push(...mx, ...my);
        else
            out.push(...my, ...mx);
        if (p < x.length)
            out.push(x[p]);
        i = p + 1;
        j = q + 1;
    }
    return out;
}
const signalOf = (b) => b.meta.get('lastSignal') ?? '';
/** The keys that say who claimed a task and how it runs: of one claim, never a mix of two. */
const CLAIM_KEYS = new Set([
    'startedAt', 'machine', 'cwd', 'claim', 'agent', 'model', 'effort', 'run', 'desktopSession', 'gitBranch', 'gitStartHead',
]);
/** FNV-1a of a text, 8 hex digits: the check of a claim token. */
function claimCheck(text) {
    let h = 0x811c9dc5;
    for (const ch of text) {
        h ^= ch.codePointAt(0);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
}
/**
 * The `claim` token of an agent-task claim: a random part and a check of it with the claim's
 * `startedAt` and `machine`. A client that does not know the key (an older CLI, the phone) and
 * claims the task again rewrites those two and keeps the key: the check no longer fits, and the
 * token is not taken for this claim's (agentClaimId).
 */
function agentClaimToken(random, startedAt, machine) {
    return `${random}.${claimCheck(`${random}|${startedAt}|${machine}`)}`;
}
/**
 * Who claimed a task, from the keys of its block (`get`): its token and its machine. A token whose
 * check does not fit its startedAt and machine is another claim's, left behind: the block is told
 * then as one of an older client, by its startedAt and machine (as a block with no token).
 * '' = nobody's (no startedAt). The same in the app, the CLI (claimIdOf) and the merge.
 */
function agentClaimId(get) {
    const startedAt = get('startedAt');
    if (!startedAt)
        return '';
    const machine = get('machine') ?? '';
    const token = get('claim') ?? '';
    const dot = token.lastIndexOf('.');
    const fits = token !== '' && (dot < 0 || claimCheck(`${token.slice(0, dot)}|${startedAt}|${machine}`) === token.slice(dot + 1));
    return `${fits ? token : startedAt}@${machine}`;
}
/** Who claimed a task (agentClaimId). */
const claimOf = (t) => agentClaimId((k) => t.meta.get(k));
/** Of two claims, the one that stands: the later start, then the larger token — the same on every device. */
const claimRank = (t) => `${t.meta.get('startedAt') ?? ''}\u0000${t.meta.get('claim') ?? ''}\u0000${t.meta.get('machine') ?? ''}`;
function mergeTask(b, x, y) {
    const meta = new Map();
    const later = signalOf(x) === signalOf(y) ? null : signalOf(x) > signalOf(y) ? 'x' : 'y';
    // Two claims of the task since the base (two machines started it at once): one of them
    // stands whole — the other one's machine finds it is not its own and does not work on it.
    const [cx, cy] = [claimOf(x), claimOf(y)];
    const cb = b ? claimOf(b) : undefined;
    const rival = cx && cy && cx !== cy && cx !== cb && cy !== cb ? (claimRank(x) >= claimRank(y) ? x : y) : null;
    // Keys this version does not know follow the known ones in an order of their own (not the sides').
    for (const k of [...new Set([...x.meta.keys(), ...y.meta.keys()])].sort()) {
        const [vx, vy] = [x.meta.get(k) ?? '', y.meta.get(k) ?? ''];
        if (rival && CLAIM_KEYS.has(k)) {
            const v = rival.meta.get(k) ?? '';
            if (v !== '')
                meta.set(k, v);
            continue;
        }
        // A signal only moves forward, whatever the clock of a device says.
        const value = k === 'lastSignal' ? (vx > vy ? vx : vy) : three(b ? b.meta.get(k) ?? '' : undefined, vx, vy, () => {
            if (!b && (!vx || !vy))
                return vx || vy;
            if (vx && vy) {
                if (LATEST_KEYS.has(k))
                    return vx > vy ? vx : vy;
                if (k === 'createdAt')
                    return smaller(vx, vy);
                if (k === 'state')
                    return furtherState(vx, vy);
            }
            // Both changed it: what the side heard from last says.
            return later === 'x' ? vx : later === 'y' ? vy : vx > vy ? vx : vy;
        });
        if (value !== '')
            meta.set(k, value);
    }
    return { id: x.id, meta, odd: mergeText(b?.odd, x.odd, y.odd), body: mergeText(b?.body, x.body, y.body) };
}
/** Lines three ways, every line of both when they clash (or the base is unknown). */
function mergeText(b, x, y) {
    if (sameLines(x, y) || (b && sameLines(y, b)))
        return [...x];
    if (b && sameLines(x, b))
        return [...y];
    return (b ? mergeLines(b, x, y, noLine) : null) ?? unionLines(x, y);
}
/** Did a side change a block since the base? (`orphanedAt` is bookkeeping any device does.) */
function taskChanged(b, s) {
    if (!sameLines(b.body, s.body) || !sameLines(b.odd, s.odd))
        return true;
    for (const k of new Set([...b.meta.keys(), ...s.meta.keys()])) {
        if (k !== 'orphanedAt' && b.meta.get(k) !== s.meta.get(k))
            return true;
    }
    return false;
}
function sameTaskDoc(a, b) {
    const sorted = (d) => writeTaskDoc(d.blocks.map((t) => ({ ...t, meta: new Map([...t.meta].sort(([p], [q]) => (p < q ? -1 : 1))) })), d.loose);
    return sorted(a) === sorted(b);
}
/**
 * Merge of an agent.md two devices changed since `base` (null = unknown). Block
 * by block (task id): one only a side has stays, unless it was in the base and
 * the other side deleted it without this one changing it; one both have merges
 * key by key — of two changes of one key, the later time, the state further
 * along, else what the side with the later `lastSignal` says — and its body by
 * lines, every line of both. Never ⚠️ marks. Anything else in the file (no
 * reader looks at it) is kept, apart from the blocks.
 */
function mergeAgentDoc(base, local, remote) {
    resetMerge([]);
    if (local === remote || (base !== null && base === remote))
        return { content: local, conflicts: 0 };
    if (base !== null && base === local)
        return { content: remote, conflicts: 0 };
    const [a, z] = local <= remote ? [local, remote] : [remote, local];
    const x = readTaskDoc(a);
    const y = readTaskDoc(z);
    const o = base === null ? null : readTaskDoc(base);
    const ids = [...new Set([...(o ? o.blocks : []), ...x.blocks, ...y.blocks].map((b) => b.id))];
    const at = (d, id) => d?.blocks.find((b) => b.id === id);
    const merged = new Map();
    for (const id of ids) {
        const [b, bx, by] = [at(o, id), at(x, id), at(y, id)];
        if (bx && by)
            merged.set(id, mergeTask(b, bx, by));
        else if (bx || by) {
            const only = (bx ?? by);
            if (!b || taskChanged(b, only))
                merged.set(id, only);
        }
    }
    const seq = (d) => d.blocks.filter((b) => merged.has(b.id)).map((b) => ids.indexOf(b.id));
    const order = mergeOrder({
        hasBase: o !== null,
        whole: null,
        seqX: seq(x),
        seqY: seq(y),
        basePos: (e) => (o ? o.blocks.findIndex((b) => b.id === ids[e]) : -1),
        level: () => -1,
        text: (e) => `${merged.get(ids[e])?.meta.get('createdAt') ?? ''} ${ids[e]}`,
    });
    const doc = { blocks: order.map((e) => merged.get(ids[e])), loose: mergeText(o?.loose, x.loose, y.loose) };
    // Nothing but another way of writing one side: that side, as it is.
    if (sameTaskDoc(doc, x))
        return { content: a, conflicts: 0 };
    if (sameTaskDoc(doc, y))
        return { content: z, conflicts: 0 };
    return { content: writeTaskDoc(doc.blocks, doc.loose), conflicts: 0 };
}
