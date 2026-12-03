"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
window.addEventListener('DOMContentLoaded', () => {
    const box = document.getElementById('box');
    const cancel = document.getElementById('cancel');
    const confirm = document.getElementById('confirm');
    if (!box || !cancel || !confirm)
        return;
    let answered = false;
    const answer = (yes) => {
        if (answered)
            return;
        answered = true;
        cancel.disabled = true;
        confirm.disabled = true;
        electron_1.ipcRenderer.send('confirm-window:answer', yes);
    };
    cancel.addEventListener('click', () => answer(false));
    confirm.addEventListener('click', () => answer(true));
    // A yes main did not take (too soon after the window showed): nothing was confirmed — ask again.
    electron_1.ipcRenderer.on('confirm-window:not-armed', () => {
        answered = false;
        cancel.disabled = false;
        confirm.disabled = false;
    });
    // Cancel has the focus (Enter = Cancel), with its ring shown until the focus moves.
    cancel.classList.add('is-focused');
    cancel.addEventListener('blur', () => cancel.classList.remove('is-focused'), { once: true });
    cancel.focus();
    // The window is shown after this runs: give the focus back to Cancel if it was lost on the way.
    window.addEventListener('focus', () => {
        if (!answered && (document.activeElement === document.body || document.activeElement === null))
            cancel.focus();
    });
    // Laid out already (the styles are inline): the size of the window is the size of this.
    electron_1.ipcRenderer.send('confirm-window:ready', Math.ceil(box.getBoundingClientRect().height));
});
