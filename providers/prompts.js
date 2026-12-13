import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {Priority} from '../core/activityQueue.js';
import {callerInfo, resolveExe} from './procInfo.js';

export const PROMPTS_PATH = '/io/github/snehangshu2002/DynamicIsland/Prompts';
const IFACE_NAME = 'io.github.snehangshu2002.DynamicIsland.Prompts';

const IFACE_XML = `<node>
  <interface name="${IFACE_NAME}">
    <method name="Ask">
      <arg type="s" name="kind" direction="in"/>
      <arg type="s" name="title" direction="in"/>
      <arg type="s" name="body" direction="in"/>
      <arg type="as" name="choices" direction="in"/>
      <arg type="a{sv}" name="meta" direction="in"/>
      <arg type="b" name="answered" direction="out"/>
      <arg type="s" name="answer" direction="out"/>
    </method>
  </interface>
</node>`;

const KINDS = ['choice', 'confirm', 'secret', 'text'];
// Programs that only carry a call for their parent (the helper uses busctl).
const BUS_TOOLS = ['busctl'];
// Any session client can call us, so keep what a caller can make us hold small.
const MAX_PROMPTS = 4;
const MAX_TITLE = 120;
const MAX_BODY = 400;
const MAX_CHOICES = 6;
const MAX_CHOICE_LEN = 40;
const MAX_META_LEN = 200;
// sudo asks its askpass again after a wrong password; within this window it's a retry.
const RETRY_WINDOW_US = 30 * GLib.USEC_PER_SEC;

function clip(value, max) {
    return typeof value === 'string' ? value.slice(0, max) : '';
}

function metaString(meta, key) {
    const v = meta?.[key];
    return clip(v instanceof GLib.Variant ? v.deepUnpack() : v, MAX_META_LEN);
}

// Questions from the terminal (sudo/ssh/git askpass, a Claude Code hook, `island ask`) shown in
// the island and answered there. The reply to Ask() is held until the user answers, the timeout
// passes, or the caller goes away. Never logs prompt text or answers; a secret is dropped as soon
// as it is sent. No UI here: the island renders the queued activity and calls answer().
export class PromptsProvider {
    constructor(queue, settings) {
        this._queue = queue;
        this._settings = settings;
        this._prompts = new Map(); // id -> {invocation, data, watchId, timeoutId}
        this._nextId = 1;
        this._lastSecret = null; // {requester, at}: for the "wrong password" retry hint
        this._cancellable = new Gio.Cancellable();
        // Checked against GNOME Shell / Mutter 46: MetaDisplay notify::focus-window, and
        // MetaWindow.get_pid() also works for Wayland clients.
        this._focusId = global.display.connect('notify::focus-window', () => this._onFocusChanged());

        this._dbusImpl = Gio.DBusExportedObject.wrapJSObject(IFACE_XML, this);
        this._dbusImpl.export(Gio.DBus.session, PROMPTS_PATH);
    }

    get enabled() {
        return this._settings.get_boolean('enable-prompts');
    }

    // D-Bus: Ask(kind, title, body, choices, meta) -> (answered, answer), replied later.
    AskAsync(params, invocation) {
        try {
            this._ask(params, invocation);
        } catch (e) {
            // Never leave a caller hanging: no answer means it asks in the terminal.
            console.warn(`notchbar: prompt failed: ${e.message}`);
            this._reply(invocation, false, '');
        }
    }

    _ask(params, invocation) {
        const [kind, title, body, choices, meta] = params;
        if (!this.enabled || !KINDS.includes(kind) || this._prompts.size >= MAX_PROMPTS) {
            this._reply(invocation, false, '');
            return;
        }
        const list = (kind === 'choice' ? choices : []).slice(0, MAX_CHOICES)
            .map(c => clip(c, MAX_CHOICE_LEN)).filter(Boolean);
        if (kind === 'choice' && list.length < 1) {
            this._reply(invocation, false, '');
            return;
        }
        const request = {
            kind,
            title: clip(title, MAX_TITLE) || 'Question',
            body: clip(body, MAX_BODY),
            choices: list,
            multi: meta?.multi ? Boolean(meta.multi.deepUnpack?.() ?? meta.multi) : false,
            source: metaString(meta, 'source'),
            cwd: metaString(meta, 'cwd'),
            requester: metaString(meta, 'requester'),
        };
        const sender = invocation.get_sender();
        callerInfo(sender, this._cancellable, info => {
            if (this._cancellable.is_cancelled())
                return;
            if (kind === 'secret') {
                this._checkSecretCaller(info, ok => {
                    if (this._cancellable.is_cancelled())
                        return;
                    if (ok)
                        this._show(invocation, sender, request, info);
                    else
                        this._reply(invocation, false, '');
                });
                return;
            }
            this._show(invocation, sender, request, info);
        });
    }

    // Passwords only from the notchbar-ask helper named in prefs, and only when allowed. Any
    // program running as the user could still imitate it; this keeps a plain gdbus call from
    // popping a password box, it is not a sandbox (see docs/prompts.md).
    _checkSecretCaller(info, cb) {
        if (!this._settings.get_boolean('prompt-allow-passwords') || !info?.exe) {
            cb(false);
            return;
        }
        let path = this._settings.get_string('ask-helper-path').trim();
        if (!path)
            path = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'notchbar-ask']);
        else if (path.startsWith('~/'))
            path = GLib.build_filenamev([GLib.get_home_dir(), path.slice(2)]);
        // notchbar-ask makes its call through busctl, so busctl's parent must be the helper.
        const viaBus = BUS_TOOLS.includes(GLib.path_get_basename(info.exe));
        const asker = viaBus ? info.parentExe : info.exe;
        resolveExe(path, this._cancellable, real => cb(Boolean(real && asker) && (real === asker || path === asker)));
    }

    // Is the window the question comes from (the terminal, the Claude app) the one in use?
    // Then the question belongs there, not in the island.
    _askerFocused(ancestors) {
        if (!this._settings.get_boolean('prompt-skip-focused') || !ancestors?.length)
            return false;
        const pid = global.display.focus_window?.get_pid?.() ?? -1;
        return pid > 0 && ancestors.includes(pid);
    }

    // Switching to the asking window while the island waits hands the question back to it.
    _onFocusChanged() {
        for (const [id, entry] of [...this._prompts])
            if (this._askerFocused(entry.ancestors))
                this._finish(id, false, '');
    }

    _show(invocation, sender, request, info) {
        if (!this.enabled || this._prompts.size >= MAX_PROMPTS || this._askerFocused(info?.ancestors)) {
            this._reply(invocation, false, '');
            return;
        }
        const id = `prompt-${this._nextId++}`;
        const requester = request.requester || String(info?.pid ?? '');
        const now = GLib.get_monotonic_time();
        const retry = request.kind === 'secret' && this._lastSecret?.requester === requester &&
            now - this._lastSecret.at < RETRY_WINDOW_US;
        const data = {
            id,
            kind: request.kind,
            title: request.title,
            body: request.body,
            choices: request.kind === 'confirm' ? ['Deny', 'Allow'] : request.choices,
            multi: request.multi,
            source: request.source || info?.comm || 'A program',
            where: [info?.terminal, request.cwd].filter(Boolean).join(' · '),
            retry,
            requester,
        };
        const entry = {invocation, data, ancestors: info?.ancestors ?? [], watchId: 0, timeoutId: 0};
        // The caller died (answered in the terminal, Ctrl+C, its own timeout): drop the prompt.
        entry.watchId = Gio.bus_watch_name_on_connection(Gio.DBus.session, sender,
            Gio.BusNameWatcherFlags.NONE, null, () => this._finish(id, false, ''));
        const timeoutSec = Math.max(10, this._settings.get_int('prompt-timeout-sec'));
        entry.timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, timeoutSec, () => {
            entry.timeoutId = 0;
            this._finish(id, false, '');
            return GLib.SOURCE_REMOVE;
        });
        this._prompts.set(id, entry);
        this._sync();
    }

    // From the view. answered=false means "answer in the terminal instead" (no reply given).
    answer(id, answered, value = '') {
        const entry = this._prompts.get(id);
        if (!entry)
            return;
        if (answered && entry.data.kind === 'secret')
            this._lastSecret = {requester: entry.data.requester, at: GLib.get_monotonic_time()};
        this._finish(id, answered, answered ? String(value) : '');
    }

    _finish(id, answered, value) {
        const entry = this._prompts.get(id);
        if (!entry)
            return;
        this._prompts.delete(id);
        if (entry.watchId)
            Gio.bus_unwatch_name(entry.watchId);
        if (entry.timeoutId)
            GLib.source_remove(entry.timeoutId);
        this._reply(entry.invocation, answered, value);
        this._queue.remove(id);
        this._sync();
    }

    _reply(invocation, answered, value) {
        try {
            invocation.return_value(new GLib.Variant('(bs)', [answered, value]));
        } catch (e) {
            // The caller may be gone already. Message only: never the answer.
            console.debug(`notchbar: prompt reply failed: ${e.message}`);
        }
    }

    // Prompts show one at a time in arrival order; each carries its place in the line.
    _sync() {
        const ids = [...this._prompts.keys()];
        ids.forEach((id, i) => {
            const data = {...this._prompts.get(id).data, index: i + 1, total: ids.length};
            this._queue.push({id, source: 'prompts', priority: Priority.PROMPT, view: 'prompt', data, sticky: true});
        });
    }

    // Prompts switched off in prefs: let every waiting caller fall back to the terminal.
    cancelAll() {
        for (const id of [...this._prompts.keys()])
            this._finish(id, false, '');
    }

    destroy() {
        this._cancellable.cancel();
        global.display.disconnect(this._focusId);
        this.cancelAll();
        this._dbusImpl.unexport();
        this._dbusImpl = null;
        this._queue = null;
        this._settings = null;
    }
}
