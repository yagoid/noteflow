"use strict";
// NoteFlow export files (.noteflow / .json): reading one into v2 folder bundles. Shared by the
// manual import (Settings → Data, `notes:parse-import-file`) and by a .noteflow opened from the
// OS ("Open with NoteFlow", main.ts processOpenFiles), so both accept and refuse the same files.
//
// Pure (no Electron, no fs) so it can be unit-tested (tests/electron/importFile.test.ts).
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isNoteflowExportPath = isNoteflowExportPath;
exports.parseNoteflowExport = parseNoteflowExport;
const path_1 = __importDefault(require("path"));
const js_yaml_1 = __importDefault(require("js-yaml"));
const noteFormat = __importStar(require("./noteFormat"));
/**
 * Whether a file the OS opens is imported instead of linked. Only our own extension: a .json
 * may be anything (and an export saved as .json is still imported from Settings → Data).
 */
function isNoteflowExportPath(filePath) {
    return path_1.default.extname(filePath).toLowerCase() === '.noteflow';
}
// Characters no file name can have on Windows (`:` would even write to a stream of another file).
// eslint-disable-next-line no-control-regex
const UNSAFE_NAME = /[<>:"/\\|?*\x00-\x1f]/;
/**
 * The folder name an entry is written to, as main and the disk will have it ("x/note-b", "note-b/"
 * and "note-b." are all note-b), so the conflict check compares what is really written. Null if
 * it can't be the folder of a note.
 */
function noteDirName(raw) {
    const name = (raw.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '').trim().replace(/[. ]+$/, '');
    return !name || name.startsWith('.') || name.length > 160 || UNSAFE_NAME.test(name) ? null : name;
}
/** Whether these are the .md files of one note folder: plain names, no two the same file on any disk. */
function areNoteFiles(names) {
    const keys = names.map((n) => n.normalize('NFC').toLowerCase());
    return new Set(keys).size === keys.length
        && names.every((n) => n === n.trim() && n.length <= 160 && !UNSAFE_NAME.test(n))
        && keys.every((k) => k.endsWith('.md') && k !== noteFormat.AGENT_MD);
}
function isDate(v) {
    return v instanceof Date ? !isNaN(v.getTime()) : typeof v === 'string' && !isNaN(Date.parse(v));
}
function isObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
}
/**
 * note.md with metadata the app can use. An export is imported without anybody looking at it, and
 * a tag that isn't text or a date that isn't one breaks the search or the palette for every note.
 * Returned verbatim when there is nothing to repair; null if it has no readable metadata.
 */
function repairNoteMd(raw, fallbackDate) {
    const { frontmatter, body } = noteFormat.splitFrontmatter(raw);
    let data;
    try {
        data = js_yaml_1.default.load(frontmatter);
    }
    catch {
        return null;
    }
    if (!isObject(data))
        return null;
    let repaired = false;
    const set = (target, key, value) => {
        repaired = true;
        if (value === undefined)
            delete target[key];
        else
            target[key] = value;
    };
    if (typeof data.id !== 'string' || !data.id)
        set(data, 'id', typeof data.id === 'number' ? String(data.id) : noteFormat.newNoteId());
    if (data.title != null && typeof data.title !== 'string')
        set(data, 'title', isObject(data.title) || Array.isArray(data.title) ? undefined : String(data.title));
    if (Array.isArray(data.tags) && data.tags.some((tag) => typeof tag !== 'string')) {
        set(data, 'tags', data.tags.filter((tag) => ['string', 'number', 'boolean'].includes(typeof tag)).map(String));
    }
    for (const key of ['created', 'updated'])
        if (data[key] != null && !isDate(data[key]))
            set(data, key, fallbackDate);
    if (data.expiresAt != null && !isDate(data.expiresAt))
        set(data, 'expiresAt', undefined);
    if (Array.isArray(data.sections)) {
        if (!data.sections.every(isObject))
            set(data, 'sections', data.sections.filter(isObject));
        for (const section of data.sections) {
            for (const key of ['created', 'updated'])
                if (section[key] != null && !isDate(section[key]))
                    set(section, key, undefined);
        }
    }
    return repaired ? `---\n${js_yaml_1.default.dump(data, { lineWidth: -1, quotingType: '"' })}---\n${body}` : raw;
}
/** An entry of the export as a bundle that can be written as is; null if it isn't a note. */
function readBundle(entry, fallbackDate) {
    if (!isObject(entry) || typeof entry.dir !== 'string' || !isObject(entry.files))
        return null;
    const dir = noteDirName(entry.dir);
    const files = entry.files;
    if (!dir || !areNoteFiles(Object.keys(files)) || !Object.values(files).every((content) => typeof content === 'string'))
        return null;
    const noteMd = files[noteFormat.NOTE_MD];
    const repaired = typeof noteMd === 'string' ? repairNoteMd(noteMd, fallbackDate) : null;
    return repaired === null ? null : { dir, files: { ...files, [noteFormat.NOTE_MD]: repaired } };
}
/**
 * The content of a NoteFlow export as v2 bundles (a v1 export is converted). Entries that
 * aren't a note are left out; a file with nothing but those is refused.
 */
function parseNoteflowExport(raw) {
    try {
        const parsed = JSON.parse(raw);
        if (parsed?.app !== 'noteflow' || !Array.isArray(parsed.notes)) {
            return { ok: false, error: 'Invalid .noteflow file format' };
        }
        const exported = typeof parsed.exported === 'string' && isDate(parsed.exported) ? parsed.exported : '';
        let entries;
        if (parsed.version === 2) {
            entries = parsed.notes;
        }
        else if (parsed.version === 1) {
            // Old export: each entry is one flat .md with inline sections — convert
            // to a v2 folder bundle so the rest of the pipeline only sees v2.
            entries = [];
            for (const entry of parsed.notes) {
                if (typeof entry?.filename !== 'string' || typeof entry?.content !== 'string')
                    continue;
                const note = noteFormat.parseLegacyNoteRaw(entry.content);
                const { files } = noteFormat.serializeNoteFolder(note, { preserveUpdated: true });
                entries.push({ dir: entry.filename.replace(/\.md$/i, ''), files });
            }
        }
        else {
            return { ok: false, error: 'Unsupported .noteflow version' };
        }
        const fallbackDate = exported || new Date().toISOString();
        const notes = entries.map((e) => readBundle(e, fallbackDate)).filter((b) => b !== null);
        if (notes.length === 0 && parsed.notes.length > 0)
            return { ok: false, error: 'Invalid .noteflow file format' };
        return { ok: true, file: { version: 2, exported, app: 'noteflow', notes } };
    }
    catch (err) {
        return { ok: false, error: String(err) };
    }
}
