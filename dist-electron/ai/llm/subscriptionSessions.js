"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.subscriptionSessions = exports.SubscriptionSessions = void 0;
const presets_1 = require("./presets");
/** An account change retires every turn bound to the previous session, including turns
 * still gathering context or waiting for the user's permission to run a NoteFlow tool. */
class SubscriptionSessions {
    constructor() {
        this.sessions = new Map();
        this.revisions = new Map();
    }
    revision(preset) { return this.revisions.get(preset) ?? 0; }
    signal(preset, cancel) {
        if (!(0, presets_1.isSubscription)(preset))
            return cancel;
        let session = this.sessions.get(preset);
        if (!session) {
            session = new AbortController();
            this.sessions.set(preset, session);
        }
        return cancel ? AbortSignal.any([cancel, session.signal]) : session.signal;
    }
    beginChange(preset) {
        const signal = this.signal(preset);
        if (!signal || signal.aborted)
            return false;
        this.sessions.get(preset).abort();
        return true;
    }
    endChange(preset) {
        this.sessions.delete(preset);
        this.revisions.set(preset, this.revision(preset) + 1);
    }
}
exports.SubscriptionSessions = SubscriptionSessions;
exports.subscriptionSessions = new SubscriptionSessions();
