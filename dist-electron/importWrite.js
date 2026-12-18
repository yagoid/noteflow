"use strict";
// Writing one imported note folder (`notes:write-imported`). Only fs, so it can be unit-tested
// (tests/electron/importFile.test.ts).
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.writeImportedFolder = writeImportedFolder;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
/**
 * Writes the files of an imported note into `<notesDir>/<dir>`. Without `overwrite` (nobody chose
 * to replace anything) an existing folder is never touched and the result is false: the folder is
 * created by the same call that finds out, so whatever the app knows of the disk (a note not
 * loaded yet, another spelling of the name) can't make it write over a note.
 */
function writeImportedFolder(notesDir, dir, files, opts) {
    // Node would create "note-b." next to note-b, where the rest of Windows sees a single folder.
    if (/[. ]$/.test(dir))
        throw new Error('Invalid note directory');
    const dirPath = path_1.default.join(notesDir, dir);
    if (opts.overwrite) {
        fs_1.default.mkdirSync(dirPath, { recursive: true });
    }
    else {
        fs_1.default.mkdirSync(notesDir, { recursive: true });
        try {
            fs_1.default.mkdirSync(dirPath);
        }
        catch (err) {
            if (err.code === 'EEXIST')
                return false;
            throw err;
        }
    }
    opts.onWrite(dir);
    try {
        for (const [file, content] of files) {
            opts.onWrite(`${dir}/${file}`);
            fs_1.default.writeFileSync(path_1.default.join(dirPath, file), content, 'utf-8');
        }
    }
    catch (err) {
        // Ours and half-written: left there, it would be a broken note and refuse every retry.
        if (!opts.overwrite)
            fs_1.default.rmSync(dirPath, { recursive: true, force: true });
        throw err;
    }
    return true;
}
