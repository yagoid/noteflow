"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.TOOLS = exports.DESTRUCTIVE_TOOLS = exports.DRAWING_HOWTO = void 0;
exports.extractTags = extractTags;
exports.restoreStrippedImages = restoreStrippedImages;
exports.withSectionEdit = withSectionEdit;
exports.describeTarget = describeTarget;
exports.describeAction = describeAction;
exports.executeTool = executeTool;
// Agentic tools — the catalog the chat model can call, plus a provider-neutral executor.
// Runs in the MAIN process. The executor is decoupled from main.ts via an injected ToolContext
// so it can be unit-tested and never reaches into Electron globals directly.
const node_crypto_1 = require("node:crypto");
const noteFormat = __importStar(require("../../noteFormat"));
const drawingText_1 = require("../../drawingText");
const i18n_1 = require("../../i18n");
/**
 * How the model colours a drawing (part of DRAWING_HOWTO). Only syntax that survives the conversion
 * to Excalidraw, checked per diagram type (`.agents/context/ai/editor-chat.md` § "Dibujos y la IA"): themes, hex
 * in `box`/`rect` and `linkStyle` are dropped by it, `style` on a subgraph loses the label colour
 * and a classDiagram ignores a classDef written before its `cssClass`. These don't even parse, and
 * the whole drawing fails: a classDef in a sequenceDiagram, a generic (`List~T~`) in a `style` line,
 * a space after the comma of `class A,B` in a flowchart. Light fills with dark text: a dark theme
 * inverts the preview, so the same pair reads well in both.
 */
const DRAWING_COLORS = 'Always give a diagram colour, with meaning: group the nodes by role, use 2 to 4 colours, the same one for ' +
    'the same role. In flowchart, stateDiagram and erDiagram declare classes inside the Mermaid source, ' +
    'each on its own line: `classDef info fill:#a5d8ff,stroke:#1971c2,color:#1e1e1e`, and likewise ' +
    '`ok` (#b2f2bb, #2f9e44), `warn` (#ffec99, #f08c00), `danger` (#ffc9c9, #e03131), `alt` (#d0bfff, #6741d9) ' +
    'and `muted` (#e9ecef, #868e96), always with `color:#1e1e1e` — light fills with dark text are readable in ' +
    'both the light and the dark theme. Apply them after the nodes with `class A,B info` (no space after the ' +
    'comma); a flowchart subgraph takes `class` too, never `style`, in a colour its nodes do not use. ' +
    'In classDiagram use no classDef: end with one `style A fill:#a5d8ff,stroke:#1971c2,color:#1e1e1e` ' +
    'line per class, with the bare class name (`style List …` for `List~T~`: a generic there breaks the drawing). ' +
    'In sequenceDiagram use neither classDef nor style: wrap the participant declarations in ' +
    '`box rgb(165,216,255) Title` … `end` (rgb() only, a hex value is ignored). Never use `%%{init}%%` themes ' +
    'or `linkStyle` in these types: they are ignored. When you rewrite a diagram that already has colours, keep them.';
/**
 * How the model writes a drawing (tool descriptions + the chat's system prompt). Only the
 * Mermaid variant: a scene is made by hand in the app's canvas, and the model never sees its JSON.
 */
exports.DRAWING_HOWTO = 'To add a diagram or drawing to a note, write a drawing block in the section markdown: a line ' +
    '`<!-- drawing -->`, then a ```mermaid code fence with the Mermaid source, then a line `<!-- /drawing -->` ' +
    '— each on its own line, starting at column 0 (never indented, never inside a list or a quote), with a ' +
    'blank line before and after the block. The app draws it; flowchart, sequenceDiagram, classDiagram, ' +
    'erDiagram and stateDiagram stay editable as shapes, other Mermaid types are shown as a picture. ' +
    DRAWING_COLORS + ' You may ' +
    'rewrite a Mermaid drawing block freely. A drawing the user edited by hand is shown to you as a ' +
    '`[drawing #n: …]` line instead: you cannot change nor delete it — keep that line where the drawing should ' +
    'stay (if you leave it out, the app keeps the drawing at the end of the section).';
// ── ID helper (mirrors src/lib/noteUtils.ts so ids match the renderer). The dir name of a new
// note comes from noteFormat.noteDirname — the one slug rule shared with the renderer and the CLI.
const ID_ALPHABET = 'useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict';
function makeId(size = 8) {
    const bytes = (0, node_crypto_1.randomBytes)(size);
    let id = '';
    for (let i = 0; i < size; i++)
        id += ID_ALPHABET[bytes[i] & 63];
    return id;
}
function defaultNoteTitle() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
/** Hashtags in `content` — mirror of extractTags in src/lib/noteUtils.ts (tags are derived data). */
function extractTags(content) {
    const matches = (0, drawingText_1.stripDrawings)(content).match(/#([a-zA-Z][a-zA-Z0-9_-]*)/g);
    if (!matches)
        return [];
    return [...new Set(matches.map((m) => m.slice(1).toLowerCase()))];
}
/** A pasted image as the editor stores it: `![alt](data:…)`. Group 1 = the data URI. */
const MD_IMAGE_DATA_URI_RE = /!\[[^\]\n]*\]\((data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+)\)/gi;
const DATA_URI_RE = /data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi;
/** What the model reads of a section: scene drawings as `[drawing #n: …]` markers
 *  (drawingText.ts), pasted images as `[image]`. */
function stripBase64(text) {
    return (0, drawingText_1.collapseDrawings)(text, 'marker').replace(DATA_URI_RE, '[image]');
}
/**
 * The model only ever sees images as `[image]` (stripBase64), so a section it rewrites with
 * update_section comes back with `![alt]([image])` where the original had the data URI. Put the
 * original images back, matched BY POSITION (n-th placeholder ← n-th image of the original): if
 * the model reorders or drops images, the wrong one may land in a slot. Placeholders beyond the
 * original's image count are removed (they would only be broken images).
 *
 * Scene drawings come back BY NUMBER: the model saw each one as a `[drawing #n: …]` line,
 * and that marker — wherever the model put it — becomes the original block again
 * (restoreCollapsedDrawings). Unlike an image, a scene the model left out is NOT removed:
 * it can't recreate one, so it is kept at the end of the section. Mermaid source drawings
 * are text the model reads and may rewrite freely.
 */
function restoreStrippedImages(original, next) {
    // The images the model saw as `![alt]([image])`: the markdown images of the text with
    // its scenes collapsed. A data URI anywhere else is not one of them — a picture stored
    // inside a scene comes back with its drawing, and the `dataURL` of an INVALID drawing
    // block (shown as text) must not take the slot of the next image.
    const uris = Array.from((0, drawingText_1.collapseDrawings)(original, 'marker').matchAll(MD_IMAGE_DATA_URI_RE), (m) => m[1]);
    let i = 0;
    const withImages = next.replace(/!\[([^\]]*)\]\(\[image\]\)/g, (_m, alt) => (i < uris.length ? `![${alt}](${uris[i++]})` : ''));
    return (0, drawingText_1.restoreCollapsedDrawings)(original, withImages);
}
const DEFAULT_GROUP_COLOR = '#64748b';
const THEME_COLOR_VARS = new Set([
    '--accent', '--accent-2', '--red', '--cyan', '--purple', '--text', '--orange', '--pink',
]);
/**
 * A group colour is either a theme var or a free '#rrggbb' (mirror of normalizeGroupColor()
 * in src/lib/tagColors.ts). Anything else the model invents falls back to the default.
 */
function normalizeGroupColor(value) {
    const v = value.trim();
    if (THEME_COLOR_VARS.has(v))
        return v;
    if (/^#[0-9a-f]{6}$/i.test(v))
        return v.toLowerCase();
    const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
    if (short)
        return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase();
    return DEFAULT_GROUP_COLOR;
}
// Tools that mutate irreversibly — gated behind an in-chat confirmation.
exports.DESTRUCTIVE_TOOLS = new Set(['delete_note', 'delete_section', 'delete_group', 'delete_folder']);
// ── Catalog ─────────────────────────────────────────────────────────────────────
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const str = (description) => ({ type: 'string', description });
const bool = (description) => ({ type: 'boolean', description });
exports.TOOLS = [
    {
        name: 'list_notes',
        description: "List the user's notes (id, title, tags, group/folder, section names). Use this to find note ids before editing or deleting. Encrypted notes appear but their content is not readable.",
        inputSchema: obj({
            query: str('Optional case-insensitive substring to match against title or tags.'),
            group_id: str('Optional group id to filter by.'),
            include_archived: bool('Include archived notes (default false).'),
        }),
    },
    {
        name: 'get_note',
        description: 'Read one note in full, including each section id, name and content. Use before editing a section.',
        inputSchema: obj({ note_id: str('The note id.') }, ['note_id']),
    },
    {
        name: 'list_groups',
        description: 'List all groups and folders (with ids) so you can place or move notes correctly.',
        inputSchema: obj({}),
    },
    {
        name: 'search_notes',
        description: 'Semantic search over the notes. Returns the most relevant notes/sections for a natural-language query. Only works when the local AI index is enabled.',
        inputSchema: obj({ query: str('Natural-language search query.'), k: { type: 'number', description: 'Max results (default 6).' } }, ['query']),
    },
    {
        name: 'create_note',
        description: 'Create a new note. Optionally place it in a group/folder and pre-fill sections.',
        inputSchema: obj({
            title: str('Note title. Defaults to today\'s date if omitted.'),
            group_id: str('Optional group id to place the note in.'),
            folder_id: str('Optional folder id (its group must be the same as group_id).'),
            sections: {
                type: 'array',
                description: 'Sections to create. If omitted, a single empty "Note" section is created.',
                items: obj({ name: str('Section name.'), content: str('Markdown content.'), raw: bool('Text mode: the section shows its content as plain text, exactly as written, without rendering markdown. Default false = markdown mode (content is rendered). Only set true if the user explicitly wants plain/unrendered text.') }, ['name']),
            },
        }),
    },
    {
        name: 'update_note',
        description: 'Update a note\'s metadata: title, favorite/archive flags, or move it to a group/folder. Pass an empty string for group_id/folder_id to remove that placement.',
        inputSchema: obj({
            note_id: str('The note id.'),
            title: str('New title.'),
            group_id: str('Group id, or "" to ungroup.'),
            folder_id: str('Folder id, or "" to remove from folder.'),
            favorited: bool('Pin/unpin the note.'),
            archived: bool('Archive/unarchive the note.'),
        }, ['note_id']),
    },
    {
        name: 'add_section',
        description: 'Append a new section to an existing note. ' + exports.DRAWING_HOWTO,
        inputSchema: obj({ note_id: str('The note id.'), name: str('Section name.'), content: str('Markdown content.'), raw: bool('Text mode: the section shows its content as plain text, exactly as written, without rendering markdown. Default false = markdown mode (content is rendered). Only set true if the user explicitly wants plain/unrendered text.') }, ['note_id', 'name']),
    },
    {
        name: 'update_section',
        description: "Replace a section's content. Read the note first to get the section id. Keep every `[image]` and `[drawing #n: …]` line you were shown exactly where it should stay: the app puts the picture / drawing back from it (you cannot change nor delete a drawing shown that way: one whose line you leave out is kept at the end of the section).",
        inputSchema: obj({ note_id: str('The note id.'), section_id: str('The section id.'), content: str('New Markdown content.') }, ['note_id', 'section_id', 'content']),
    },
    {
        name: 'rename_section',
        description: 'Rename a section.',
        inputSchema: obj({ note_id: str('The note id.'), section_id: str('The section id.'), name: str('New section name.') }, ['note_id', 'section_id', 'name']),
    },
    {
        name: 'create_group',
        description: 'Create a new group.',
        inputSchema: obj({ name: str('Group name.'), color: str('Optional hex color, e.g. #3b82f6.') }, ['name']),
    },
    {
        name: 'create_folder',
        description: 'Create a folder inside a group.',
        inputSchema: obj({ group_id: str('The parent group id.'), name: str('Folder name.') }, ['group_id', 'name']),
    },
    {
        name: 'rename_group',
        description: 'Rename a group.',
        inputSchema: obj({ group_id: str('The group id.'), name: str('New name.') }, ['group_id', 'name']),
    },
    {
        name: 'rename_folder',
        description: 'Rename a folder.',
        inputSchema: obj({ folder_id: str('The folder id.'), name: str('New name.') }, ['folder_id', 'name']),
    },
    {
        name: 'delete_note',
        description: 'Permanently delete a note and all its sections.',
        inputSchema: obj({ note_id: str('The note id.') }, ['note_id']),
    },
    {
        name: 'delete_section',
        description: 'Delete one section from a note.',
        inputSchema: obj({ note_id: str('The note id.'), section_id: str('The section id.') }, ['note_id', 'section_id']),
    },
    {
        name: 'delete_group',
        description: 'Delete a group and its folders. Notes in the group are kept but ungrouped.',
        inputSchema: obj({ group_id: str('The group id.') }, ['group_id']),
    },
    {
        name: 'delete_folder',
        description: 'Delete a folder. Notes in it keep their group but lose the folder.',
        inputSchema: obj({ folder_id: str('The folder id.') }, ['folder_id']),
    },
];
const asStr = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const asBool = (v) => (typeof v === 'boolean' ? v : undefined);
/** Find the on-disk directory name for a note id (dir name is frozen at creation). */
function findNoteDir(ctx, noteId) {
    return noteFormat.listNoteDirs(ctx.notesDir).find((d) => d.endsWith('-' + noteId) || d === noteId) ?? null;
}
/** A linked note (external text file) id — mirror of LINKED_ID_PREFIX in electron/linkedNotesLogic.ts. */
const isLinkedId = (id) => id.startsWith('lnk:');
/** A note by id: a folder of the notes dir, or a linked note (`linked: true`, `dir` = ''). */
function loadNote(ctx, noteId) {
    if (isLinkedId(noteId)) {
        const note = ctx.linked?.get(noteId) ?? null;
        return note ? { dir: '', note, linked: true } : null;
    }
    const dir = findNoteDir(ctx, noteId);
    if (!dir)
        return null;
    const note = noteFormat.parseNoteDir(`${ctx.notesDir}/${dir}`);
    return note ? { dir, note } : null;
}
/** A linked note whose file isn't Markdown (its single section is named after the file). */
function isPlainTextLinked(note) {
    return !/\.(md|markdown)$/i.test(note.sections[0]?.name ?? '');
}
/** Every note: the notes-dir folders, then the linked notes (`dir` = '' for those). */
function allNotes(ctx) {
    const out = [];
    for (const dir of noteFormat.listNoteDirs(ctx.notesDir)) {
        const note = noteFormat.parseNoteDir(`${ctx.notesDir}/${dir}`);
        if (note)
            out.push({ dir, note });
    }
    for (const note of ctx.linked?.list() ?? [])
        out.push({ dir: '', note, linked: true });
    return out;
}
const LINKED_STRUCTURE_ERROR = 'This is a linked note (an external file): it has exactly one section (the file) — sections cannot be added, deleted or renamed. Edit its content with update_section instead.';
/**
 * `section` with `edit` applied; its `updated` becomes now only when the content or the name
 * really changes (an identical rewrite keeps the stamp — same rule as the renderer's
 * stampSectionEdits, see `.agents/context/note-format.md` § "`updated` por sección").
 */
function withSectionEdit(section, edit) {
    const next = { ...section, ...edit };
    return next.name !== section.name || next.content !== section.content
        ? { ...next, updated: new Date().toISOString() }
        : next;
}
/** Re-serialize a (mutated) note and write it, deleting any section files that no longer exist. */
async function writeNoteRecord(ctx, dir, before, after) {
    const beforeFiles = new Set(before.sections.map((s) => `${s.id}.md`));
    const { files, sectionFiles } = noteFormat.serializeNoteFolder(after);
    for (const f of sectionFiles)
        beforeFiles.delete(f);
    await ctx.writeNote({ dir, files, deleteFiles: [...beforeFiles] });
    ctx.onNoteEdited?.(after.id);
}
/** The chat's labels for this tool context, in the app language. */
const msgs = (ctx) => (0, i18n_1.getMessages)(ctx.lang ?? 'en').chatTools;
/** `summary` = the localized label of the chat row; `content` = what the model reads (English). */
function ok(summary, content) {
    return { summary, content };
}
/** `message` goes to the model; `summary` is its short localized form for the chat row. */
function fail(message, summary) {
    return { summary, content: message, isError: true };
}
/** Compact id↔title listing of the current notes, embedded in "not found" errors so the model can
 *  self-correct in the same step instead of reusing a stale/mistyped id. */
function listNotesBrief(ctx, cap = 40) {
    const rows = [];
    for (const { note } of allNotes(ctx)) {
        rows.push(`- ${note.title || 'Untitled'} [id=${note.id}]`);
        if (rows.length >= cap)
            break;
    }
    return rows.join('\n');
}
/** Self-correcting error for a missing note id. Note ids are stable on disk; a miss means the id is
 *  stale or garbled, so we hand back the live id↔title list rather than a dead end. */
function noteNotFound(ctx, id) {
    const listing = listNotesBrief(ctx);
    return fail(`No note with id "${id}". Note ids are stable and never change, so this id is stale or mistyped — ` +
        `do not retry it verbatim. ` +
        (listing ? `Use the correct id from the current notes below:\n${listing}` : 'There are currently no notes.'), msgs(ctx).failed.noteNotFound);
}
/** Self-correcting error for a missing section id — lists the note's real section ids. */
function sectionNotFound(ctx, note, sid) {
    const secs = note.sections.map((s) => `${s.name} [section_id=${s.id}]`).join(', ');
    const m = msgs(ctx);
    return fail(`No section "${sid}" in note "${note.title || 'Untitled'}". Its sections are: ${secs || '(none)'}.`, (0, i18n_1.tf)(m.failed.sectionNotFound, { title: note.title || m.untitled }));
}
/** Human-readable description of what a destructive tool call will affect, resolved from the live
 *  store — for the in-chat confirmation prompt, so the user sees the actual target (a title) rather
 *  than an opaque id and can catch a wrong-target deletion before approving it. */
function describeTarget(name, rawInput, ctx) {
    const input = (rawInput && typeof rawInput === 'object' ? rawInput : {});
    const m = msgs(ctx).target;
    const untitled = msgs(ctx).untitled;
    switch (name) {
        case 'delete_note': {
            const found = loadNote(ctx, asStr(input.note_id));
            if (found?.linked)
                return (0, i18n_1.tf)(m.linkedNote, { title: found.note.title || untitled });
            return found
                ? (0, i18n_1.tf)(m.note, { title: found.note.title || untitled })
                : (0, i18n_1.tf)(m.unknownNote, { id: asStr(input.note_id) });
        }
        case 'delete_section': {
            const found = loadNote(ctx, asStr(input.note_id));
            const sec = found?.note.sections.find((s) => s.id === asStr(input.section_id));
            return found && sec
                ? (0, i18n_1.tf)(m.section, { name: sec.name, title: found.note.title || untitled })
                : m.sectionGone;
        }
        case 'delete_group': {
            const g = ctx.readGroups().find((x) => x.id === asStr(input.group_id));
            return g ? (0, i18n_1.tf)(m.group, { name: g.name }) : m.groupGone;
        }
        case 'delete_folder': {
            const f = ctx.readFolders().find((x) => x.id === asStr(input.folder_id));
            return f ? (0, i18n_1.tf)(m.folder, { name: f.name }) : m.folderGone;
        }
        default:
            return name;
    }
}
/** Present-tense, human label for a tool call WHILE it runs — surfaced in the chat's live activity
 *  row so the user sees not just "an agent ran" but WHAT it's doing and on which note/group. Resolves
 *  ids→titles from the live store; falls back to a generic verb when the target can't be named. */
function describeAction(name, rawInput, ctx) {
    const input = (rawInput && typeof rawInput === 'object' ? rawInput : {});
    const all = msgs(ctx);
    const m = all.running;
    const title = () => ({ title: loadNote(ctx, asStr(input.note_id))?.note.title?.trim() || all.someNote });
    const group = () => ({ name: ctx.readGroups().find((g) => g.id === asStr(input.group_id))?.name?.trim() || all.someGroup });
    const folder = () => ({ name: ctx.readFolders().find((f) => f.id === asStr(input.folder_id))?.name?.trim() || all.someFolder });
    // `named` when the call names what it creates/searches, `plain` otherwise.
    const optional = (value, key, named, plain) => {
        const v = asStr(value).trim();
        return v ? (0, i18n_1.tf)(named, { [key]: v }) : plain;
    };
    switch (name) {
        case 'list_notes': return m.listNotes;
        case 'get_note': return (0, i18n_1.tf)(m.readNote, title());
        case 'list_groups': return m.listGroups;
        case 'search_notes': return optional(input.query, 'query', m.searchFor, m.searchNotes);
        case 'create_note': return optional(input.title, 'title', m.createNoteNamed, m.createNote);
        case 'update_note': return (0, i18n_1.tf)(m.updateNote, title());
        case 'add_section': return optional(input.name, 'name', m.addSectionNamed, m.addSection);
        case 'update_section': return (0, i18n_1.tf)(m.editSection, title());
        case 'rename_section': return (0, i18n_1.tf)(m.renameSection, title());
        case 'create_group': return optional(input.name, 'name', m.createGroupNamed, m.createGroup);
        case 'create_folder': return optional(input.name, 'name', m.createFolderNamed, m.createFolder);
        case 'rename_group': return (0, i18n_1.tf)(m.renameGroup, group());
        case 'rename_folder': return (0, i18n_1.tf)(m.renameFolder, folder());
        case 'delete_note': return (0, i18n_1.tf)(m.deleteNote, title());
        case 'delete_section': return (0, i18n_1.tf)(m.deleteSection, title());
        case 'delete_group': return (0, i18n_1.tf)(m.deleteGroup, group());
        case 'delete_folder': return (0, i18n_1.tf)(m.deleteFolder, folder());
        default: return name;
    }
}
async function executeTool(name, rawInput, ctx) {
    const input = (rawInput && typeof rawInput === 'object' ? rawInput : {});
    const m = msgs(ctx);
    const untitled = (title) => title || m.untitled;
    try {
        switch (name) {
            case 'list_notes': {
                const q = asStr(input.query).toLowerCase().trim();
                const groupFilter = asStr(input.group_id).trim();
                const includeArchived = asBool(input.include_archived) ?? false;
                const rows = [];
                for (const { note, linked } of allNotes(ctx)) {
                    if (note.archived && !includeArchived)
                        continue;
                    if (groupFilter && note.group !== groupFilter)
                        continue;
                    if (q && !note.title.toLowerCase().includes(q) && !note.tags.some((t) => t.includes(q)))
                        continue;
                    const secs = note.encryption ? '(encrypted)' : note.sections.filter((s) => !s.aiHidden).map((s) => `${s.name}#${s.id}`).join(', ');
                    const place = [note.group ? `group=${note.group}` : '', note.folder ? `folder=${note.folder}` : ''].filter(Boolean).join(' ');
                    rows.push(`- ${note.title || 'Untitled'} [id=${note.id}]${linked ? ` (linked ${isPlainTextLinked(note) ? 'plain-text' : 'Markdown'} file, single section)` : ''}${place ? ` ${place}` : ''} :: ${secs}`);
                    if (rows.length >= 60)
                        break;
                }
                return ok((0, i18n_1.plural)(m.done.listedNotes, rows.length), rows.length ? rows.join('\n') : 'No notes found.');
            }
            case 'get_note': {
                const found = loadNote(ctx, asStr(input.note_id));
                if (!found)
                    return noteNotFound(ctx, asStr(input.note_id));
                const { note, linked } = found;
                if (note.encryption)
                    return ok((0, i18n_1.tf)(m.done.readNote, { title: untitled(note.title) }), `Note "${note.title}" is encrypted; its content is not readable.`);
                if (linked && note.sections.every((s) => s.aiHidden))
                    return ok((0, i18n_1.tf)(m.done.readNote, { title: untitled(note.title) }), `Note "${note.title}" is hidden from the AI.`);
                const body = note.sections
                    .filter((s) => !s.aiHidden) // sections hidden from the AI are never exposed to the model
                    .map((s) => {
                    const text = stripBase64(s.content);
                    // Say so when cut: update_section replaces the whole section, so rewriting from a
                    // silently truncated read would drop the tail.
                    const body = text.length > 6000 ? `${text.slice(0, 6000)}\n[…truncated — do not rewrite this whole section with update_section]` : text;
                    return `## ${s.name} [section_id=${s.id}]\n${body}`;
                })
                    .join('\n\n');
                const linkedNote = !linked
                    ? ''
                    : isPlainTextLinked(note)
                        ? `\n(Linked note: an external plain-text file (${note.sections[0]?.name ?? ''}), NOT Markdown, with a single section. Edit it with update_section, keeping the file's exact format (no Markdown); sections cannot be added, deleted or renamed.)`
                        : '\n(Linked note: an external Markdown file with a single section. Edit it with update_section; sections cannot be added, deleted or renamed.)';
                return ok((0, i18n_1.tf)(m.done.readNote, { title: untitled(note.title) }), `# ${note.title} [id=${note.id}]${linkedNote}\n${body}`);
            }
            case 'list_groups': {
                const groups = ctx.readGroups();
                const folders = ctx.readFolders();
                const lines = groups.map((g) => {
                    const subs = folders.filter((f) => f.groupId === g.id).map((f) => `${f.name}#${f.id}`).join(', ');
                    return `- ${g.name} [id=${g.id}]${g.archived ? ' (archived)' : ''}${subs ? ` folders: ${subs}` : ''}`;
                });
                return ok((0, i18n_1.plural)(m.done.listedGroups, groups.length), lines.length ? lines.join('\n') : 'No groups yet.');
            }
            case 'search_notes': {
                if (!ctx.search)
                    return ok(m.done.searchUnavailable, 'Semantic search is unavailable (the local AI index is off).');
                const k = typeof input.k === 'number' ? input.k : 6;
                const hits = await ctx.search(asStr(input.query), k);
                if (!hits.length)
                    return ok(m.done.noMatches, 'No relevant notes found.');
                const lines = hits.map((h) => {
                    const found = loadNote(ctx, h.noteId);
                    const title = found?.note.title || 'Untitled';
                    return `- ${title} [id=${h.noteId}] :: ${stripBase64(h.snippet).slice(0, 200)}`;
                });
                return ok((0, i18n_1.plural)(m.done.foundMatches, hits.length), lines.join('\n'));
            }
            case 'create_note': {
                const title = asStr(input.title).trim() || defaultNoteTitle();
                const groupId = asStr(input.group_id).trim();
                let folderId = asStr(input.folder_id).trim();
                if (folderId && !ctx.readFolders().some((f) => f.id === folderId))
                    folderId = '';
                const rawSections = Array.isArray(input.sections) ? input.sections : [];
                const now = new Date().toISOString();
                const sections = rawSections.length
                    ? rawSections.map((s) => ({ id: makeId(6), name: asStr(s.name).trim() || 'Note', content: asStr(s.content), isRawMode: asBool(s.raw) ?? false, created: now, updated: now }))
                    : [{ id: makeId(6), name: 'Note', content: '', isRawMode: false, created: now, updated: now }];
                const id = makeId(8);
                const note = {
                    id, title, tags: extractTags(sections.map((s) => s.content).join('\n')),
                    created: now, updated: now,
                    ...(groupId ? { group: groupId } : {}), ...(folderId ? { folder: folderId } : {}),
                    sections,
                };
                const dir = noteFormat.noteDirname(id, title);
                const { files } = noteFormat.serializeNoteFolder(note);
                await ctx.writeNote({ dir, files });
                return { ...ok((0, i18n_1.tf)(m.done.createdNote, { title }), `Created note "${title}" with id ${id} and ${sections.length} section(s).`), noteId: id };
            }
            case 'update_note': {
                const found = loadNote(ctx, asStr(input.note_id));
                if (!found)
                    return noteNotFound(ctx, asStr(input.note_id));
                const { dir, note } = found;
                const after = { ...note, sections: [...note.sections] };
                if (typeof input.title === 'string' && input.title.trim())
                    after.title = input.title.trim();
                const fav = asBool(input.favorited);
                if (fav !== undefined)
                    after.favorited = fav;
                const arc = asBool(input.archived);
                if (arc !== undefined)
                    after.archived = arc;
                if (typeof input.group_id === 'string')
                    after.group = input.group_id.trim() || undefined;
                if (typeof input.folder_id === 'string')
                    after.folder = input.folder_id.trim() || undefined;
                if (!after.group)
                    after.folder = undefined; // a folder requires a group
                if (found.linked) {
                    // Local metadata only: the title is an alias, the file is never renamed.
                    ctx.linked?.updateMeta(note.id, {
                        title: after.title, group: after.group ?? '', folder: after.folder ?? '',
                        favorited: !!after.favorited, archived: !!after.archived,
                    });
                    ctx.onNoteEdited?.(note.id);
                    return ok((0, i18n_1.tf)(m.done.updatedNote, { title: untitled(after.title) }), `Updated "${after.title}"`);
                }
                await writeNoteRecord(ctx, dir, note, after);
                return ok((0, i18n_1.tf)(m.done.updatedNote, { title: untitled(after.title) }), `Updated "${after.title}"`);
            }
            case 'add_section': {
                const found = loadNote(ctx, asStr(input.note_id));
                if (!found)
                    return noteNotFound(ctx, asStr(input.note_id));
                if (found.linked)
                    return fail(LINKED_STRUCTURE_ERROR, m.failed.linkedStructure);
                if (found.note.encryption)
                    return fail('Cannot edit an encrypted note.', m.failed.encrypted);
                const sid = makeId(6);
                const now = new Date().toISOString();
                const after = {
                    ...found.note,
                    sections: [...found.note.sections, { id: sid, name: asStr(input.name).trim() || 'Section', content: asStr(input.content), isRawMode: asBool(input.raw) ?? false, created: now, updated: now }],
                };
                await writeNoteRecord(ctx, found.dir, found.note, after);
                return ok((0, i18n_1.tf)(m.done.addedSection, { name: asStr(input.name) }), `Added section "${asStr(input.name)}" (id ${sid}).`);
            }
            case 'update_section':
            case 'rename_section': {
                const found = loadNote(ctx, asStr(input.note_id));
                if (!found)
                    return noteNotFound(ctx, asStr(input.note_id));
                if (found.note.encryption)
                    return fail('Cannot edit an encrypted note.', m.failed.encrypted);
                const sid = asStr(input.section_id);
                if (!found.note.sections.some((s) => s.id === sid))
                    return sectionNotFound(ctx, found.note, sid);
                if (found.linked) {
                    if (name === 'rename_section')
                        return fail(LINKED_STRUCTURE_ERROR, m.failed.linkedStructure);
                    const section = found.note.sections.find((s) => s.id === sid);
                    if (section.aiHidden)
                        return fail('This note is hidden from the AI; it cannot be edited by the assistant.', m.failed.hiddenFromAi);
                    const res = await ctx.linked.writeBody(found.note.id, restoreStrippedImages(section.content, asStr(input.content)));
                    if (!res.ok)
                        return fail(`Could not write the linked file: ${res.error}. Nothing was changed.`, (0, i18n_1.tf)(m.failed.linkedWrite, { error: res.error }));
                    ctx.onNoteEdited?.(found.note.id);
                    return ok(m.done.updatedSection, 'Updated section');
                }
                const after = {
                    ...found.note,
                    sections: found.note.sections.map((s) => s.id !== sid ? s
                        : withSectionEdit(s, name === 'rename_section'
                            ? { name: asStr(input.name).trim() || s.name }
                            : { content: restoreStrippedImages(s.content, asStr(input.content)) })),
                };
                await writeNoteRecord(ctx, found.dir, found.note, after);
                return name === 'rename_section'
                    ? ok(m.done.renamedSection, 'Renamed section')
                    : ok(m.done.updatedSection, 'Updated section');
            }
            case 'create_group': {
                const groups = ctx.readGroups();
                const id = makeId(8);
                groups.push({ id, name: asStr(input.name).trim() || 'Group', color: normalizeGroupColor(asStr(input.color)), order: groups.length });
                await ctx.writeGroups(groups);
                return ok((0, i18n_1.tf)(m.done.createdGroup, { name: asStr(input.name) }), `Created group "${asStr(input.name)}" with id ${id}.`);
            }
            case 'create_folder': {
                const groupId = asStr(input.group_id);
                if (!ctx.readGroups().some((g) => g.id === groupId))
                    return fail(`No group with id ${groupId}`, m.failed.groupNotFound);
                const folders = ctx.readFolders();
                const id = makeId(8);
                folders.push({ id, name: asStr(input.name).trim() || 'Folder', groupId, order: folders.filter((f) => f.groupId === groupId).length });
                await ctx.writeFolders(folders);
                return ok((0, i18n_1.tf)(m.done.createdFolder, { name: asStr(input.name) }), `Created folder "${asStr(input.name)}" with id ${id}.`);
            }
            case 'rename_group': {
                const id = asStr(input.group_id);
                const groups = ctx.readGroups();
                if (!groups.some((g) => g.id === id))
                    return fail(`No group with id ${id}`, m.failed.groupNotFound);
                await ctx.writeGroups(groups.map((g) => g.id === id ? { ...g, name: asStr(input.name).trim() || g.name } : g));
                return ok(m.done.renamedGroup, 'Renamed group');
            }
            case 'rename_folder': {
                const id = asStr(input.folder_id);
                const folders = ctx.readFolders();
                if (!folders.some((f) => f.id === id))
                    return fail(`No folder with id ${id}`, m.failed.folderNotFound);
                await ctx.writeFolders(folders.map((f) => f.id === id ? { ...f, name: asStr(input.name).trim() || f.name } : f));
                return ok(m.done.renamedFolder, 'Renamed folder');
            }
            case 'delete_note': {
                if (isLinkedId(asStr(input.note_id))) {
                    // A linked note is only unlinked: its file is never deleted.
                    const found = loadNote(ctx, asStr(input.note_id));
                    if (!found)
                        return noteNotFound(ctx, asStr(input.note_id));
                    ctx.linked?.unlink(found.note.id);
                    return ok((0, i18n_1.tf)(m.done.unlinkedNote, { title: untitled(found.note.title) }), `Unlinked the linked note "${found.note.title}" from NoteFlow. Its file was NOT deleted.`);
                }
                const dir = findNoteDir(ctx, asStr(input.note_id));
                if (!dir)
                    return noteNotFound(ctx, asStr(input.note_id));
                // Resolve the title before deleting so the summary names what was removed (catches wrong-target deletes).
                const title = noteFormat.parseNoteDir(`${ctx.notesDir}/${dir}`)?.title || asStr(input.note_id);
                ctx.deleteNoteDir(dir);
                return ok((0, i18n_1.tf)(m.done.deletedNote, { title }), `Deleted note "${title}"`);
            }
            case 'delete_section': {
                const found = loadNote(ctx, asStr(input.note_id));
                if (!found)
                    return noteNotFound(ctx, asStr(input.note_id));
                if (found.linked)
                    return fail(LINKED_STRUCTURE_ERROR, m.failed.linkedStructure);
                if (found.note.encryption)
                    return fail('Cannot edit an encrypted note.', m.failed.encrypted);
                const sid = asStr(input.section_id);
                if (!found.note.sections.some((s) => s.id === sid))
                    return sectionNotFound(ctx, found.note, sid);
                const after = { ...found.note, sections: found.note.sections.filter((s) => s.id !== sid) };
                await writeNoteRecord(ctx, found.dir, found.note, after);
                return ok(m.done.deletedSection, 'Deleted section');
            }
            case 'delete_group': {
                const id = asStr(input.group_id);
                const groups = ctx.readGroups();
                if (!groups.some((g) => g.id === id))
                    return fail(`No group with id ${id}`, m.failed.groupNotFound);
                // ungroup every note that lived in this group (keep the note, drop group+folder)
                for (const { dir, note, linked } of allNotes(ctx)) {
                    if (note.group !== id)
                        continue;
                    if (linked)
                        ctx.linked?.updateMeta(note.id, { group: '', folder: '' });
                    else
                        await writeNoteRecord(ctx, dir, note, { ...note, group: undefined, folder: undefined });
                }
                await ctx.writeGroups(groups.filter((g) => g.id !== id));
                await ctx.writeFolders(ctx.readFolders().filter((f) => f.groupId !== id));
                return ok(m.done.deletedGroup, 'Deleted group');
            }
            case 'delete_folder': {
                const id = asStr(input.folder_id);
                const folders = ctx.readFolders();
                if (!folders.some((f) => f.id === id))
                    return fail(`No folder with id ${id}`, m.failed.folderNotFound);
                for (const { dir, note, linked } of allNotes(ctx)) {
                    if (note.folder !== id)
                        continue;
                    if (linked)
                        ctx.linked?.updateMeta(note.id, { folder: '' });
                    else
                        await writeNoteRecord(ctx, dir, note, { ...note, folder: undefined });
                }
                await ctx.writeFolders(folders.filter((f) => f.id !== id));
                return ok(m.done.deletedFolder, 'Deleted folder');
            }
            default:
                return fail(`Unknown tool: ${name}`, (0, i18n_1.tf)(m.failed.unknownTool, { name }));
        }
    }
    catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return fail(`Tool ${name} failed: ${error}`, (0, i18n_1.tf)(m.failed.toolFailed, { error }));
    }
}
