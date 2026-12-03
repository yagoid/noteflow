"use strict";
// "Are you sure?" in a small window of the app's own design, instead of the OS's
// message box — for what a page must NOT be able to confirm alone (it is not a modal
// inside the page: the page that asks never sees it, draws it, presses it or skips it).
//
//   - A window of its own, made by main: modal over the window that asked, sandboxed,
//     context-isolated, no Node, no DevTools, and its document is a local `data:` page
//     with NO script (CSP `default-src 'none'`; confirmWindowLook.ts builds it, texts
//     escaped). Its preload (confirmPreload.ts) exposes nothing: it wires the two buttons.
//   - The answer is only taken from THAT window's webContents (`event.sender`, its main
//     frame), and a yes only once the window has been on screen for CONFIRM_ARM_MS (a click
//     meant for the page behind can't land on it): an earlier one is answered
//     'confirm-window:not-armed' and the buttons work again. Cancel has the focus (Enter = Cancel); Escape, closing
//     the window, hiding / closing the window that asked = Cancel.
//   - One at a time: asking while one is open focuses it and answers no.
//   - Colours: the asking window's theme (its CSS vars, read and checked by
//     sanitizeConfirmLook — a page can't make the text unreadable), else NoteFlow Dark /
//     Light after the OS's scheme.
// Used by the confirmations of "Run on another computer" (main.ts confirmAgentRemote).
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.confirmInAppWindow = confirmInAppWindow;
const electron_1 = require("electron");
const path_1 = __importDefault(require("path"));
const confirmWindowLook_1 = require("./confirmWindowLook");
const WIDTH = 420;
const MIN_HEIGHT = 120;
const MAX_HEIGHT = 640;
/** A yes that arrives sooner than this after the window is shown is ignored. */
const CONFIRM_ARM_MS = 300;
/** Shown anyway (at its first size) if its preload never reports the content's height. */
const SHOW_FALLBACK_MS = 1500;
/** How long the asking page may take to give its colours. */
const LOOK_TIMEOUT_MS = 500;
let active = null;
/** Set while a window is being prepared (its colours read): a second ask is refused meanwhile. */
let opening = false;
let wired = false;
/** Is this message from the open window — its webContents, and its main frame? */
function fromActive(event) {
    return !!active && event.sender.id === active.win.webContents.id && event.senderFrame === event.sender.mainFrame;
}
function wireIpc() {
    if (wired)
        return;
    wired = true;
    electron_1.ipcMain.on('confirm-window:ready', (event, height) => {
        if (!active || !fromActive(event))
            return;
        active.show(typeof height === 'number' && Number.isFinite(height) ? height : undefined);
    });
    electron_1.ipcMain.on('confirm-window:answer', (event, yes) => {
        if (!active || !fromActive(event))
            return;
        // Too soon: not taken — the preload gets its buttons back (the window stays, asking).
        if (yes === true && (!active.shownAt || Date.now() - active.shownAt < CONFIRM_ARM_MS)) {
            event.sender.send('confirm-window:not-armed');
            return;
        }
        active.settle(yes === true);
    });
}
/** The colours of the asking window's theme (its CSS vars), checked; the fallback otherwise. */
async function readLook(parent) {
    const fallbackScheme = electron_1.nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
    if (!parent || parent.isDestroyed() || parent.webContents.isDestroyed())
        return confirmWindowLook_1.CONFIRM_FALLBACK_LOOK[fallbackScheme];
    const script = `(() => {
    const root = document.documentElement
    const s = getComputedStyle(root)
    const v = (name) => s.getPropertyValue(name).trim()
    return { scheme: root.getAttribute('data-color-scheme'), bg: v('--bg-1'), line: v('--border'), ink: v('--text'), dim: v('--text-muted') }
  })()`;
    let timer;
    try {
        const raw = await Promise.race([
            parent.webContents.executeJavaScript(script, false),
            new Promise((resolve) => { timer = setTimeout(() => resolve(null), LOOK_TIMEOUT_MS); }),
        ]);
        return (0, confirmWindowLook_1.sanitizeConfirmLook)(raw, fallbackScheme);
    }
    catch {
        return confirmWindowLook_1.CONFIRM_FALLBACK_LOOK[fallbackScheme];
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}
/** Over the middle of `parent` (a little above), inside its screen; centred on the screen without one. */
function place(win, parent) {
    // macOS shows a modal child as a sheet of its parent: the system places it.
    if (process.platform === 'darwin' && parent)
        return;
    if (!parent || parent.isDestroyed() || !parent.isVisible()) {
        win.center();
        return;
    }
    const p = parent.getBounds();
    const [w, h] = win.getSize();
    const area = electron_1.screen.getDisplayMatching(p).workArea;
    const x = Math.round(p.x + (p.width - w) / 2);
    const y = Math.round(p.y + (p.height - h) * 0.4);
    win.setPosition(Math.max(area.x, Math.min(x, area.x + area.width - w)), Math.max(area.y, Math.min(y, area.y + area.height - h)));
}
/**
 * Asks `content` in the app's own confirmation window, modal over `parent` → true only
 * when the user pressed the confirm button. Cancel, Escape, closing it, or another one
 * already open → false.
 */
async function confirmInAppWindow(parent, content) {
    if (active || opening) {
        if (active && !active.win.isDestroyed())
            active.win.focus();
        return false;
    }
    opening = true;
    let look;
    try {
        wireIpc();
        look = await readLook(parent);
    }
    finally {
        opening = false;
    }
    const owner = parent && !parent.isDestroyed() ? parent : null;
    return new Promise((resolve) => {
        const win = new electron_1.BrowserWindow({
            ...(owner ? { parent: owner, modal: true } : {}),
            width: WIDTH,
            height: 220,
            useContentSize: true,
            show: false,
            frame: false,
            resizable: false,
            minimizable: false,
            maximizable: false,
            fullscreenable: false,
            skipTaskbar: true,
            title: content.title,
            backgroundColor: (0, confirmWindowLook_1.tripletHex)(look.bg),
            webPreferences: {
                preload: path_1.default.join(__dirname, 'confirmPreload.js'),
                contextIsolation: true,
                sandbox: true,
                nodeIntegration: false,
                nodeIntegrationInSubFrames: false,
                webviewTag: false,
                devTools: false,
                spellcheck: false,
            },
        });
        let done = false;
        let shown = false;
        const fallback = setTimeout(() => state.show(), SHOW_FALLBACK_MS);
        const onParentGone = () => state.settle(false);
        const state = {
            win,
            shownAt: 0,
            show(height) {
                if (shown || done || win.isDestroyed())
                    return;
                shown = true;
                clearTimeout(fallback);
                if (height !== undefined)
                    win.setContentSize(WIDTH, Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.ceil(height))));
                place(win, owner);
                win.show();
                win.focus();
                state.shownAt = Date.now();
            },
            settle(yes) {
                if (done)
                    return;
                done = true;
                clearTimeout(fallback);
                if (active === state)
                    active = null;
                if (owner && !owner.isDestroyed()) {
                    owner.removeListener('hide', onParentGone);
                    owner.removeListener('closed', onParentGone);
                }
                if (!win.isDestroyed())
                    win.close();
                resolve(yes);
            },
        };
        active = state;
        if (owner) {
            owner.once('hide', onParentGone);
            owner.once('closed', onParentGone);
        }
        win.on('closed', () => state.settle(false));
        win.webContents.on('before-input-event', (event, input) => {
            if (input.type === 'keyDown' && input.key === 'Escape') {
                event.preventDefault();
                state.settle(false);
            }
        });
        // Nothing else is ever loaded in it.
        win.webContents.on('will-navigate', (event) => event.preventDefault());
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        win.webContents.on('render-process-gone', () => state.settle(false));
        win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent((0, confirmWindowLook_1.confirmWindowHtml)(content, look))}`).catch(() => state.settle(false));
    });
}
