import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {isCancelled} from '../core/signals.js';

// Who is on the other end of a D-Bus call: pid, executable, process name and the terminal (or
// app) it runs in, read from /proc asynchronously. Only names, never arguments or environment.

const MAX_DEPTH = 12;
// Process name (/proc/<pid>/comm, max 15 chars) -> what the prompt shows.
const TERMINALS = {
    'gnome-terminal-': 'Terminal',
    'kgx': 'Console',
    'ptyxis': 'Ptyxis',
    'ptyxis-agent': 'Ptyxis',
    'kitty': 'kitty',
    'alacritty': 'Alacritty',
    'wezterm-gui': 'WezTerm',
    'foot': 'foot',
    'konsole': 'Konsole',
    'tilix': 'Tilix',
    'terminator': 'Terminator',
    'xterm': 'xterm',
    'ghostty': 'Ghostty',
    'warp': 'Warp',
    'code': 'VS Code',
    'cursor': 'Cursor',
    'zed-editor': 'Zed',
    'claude': 'Claude',
    'claude-desktop': 'Claude app',
};

function readText(path, cancellable, cb) {
    Gio.File.new_for_path(path).load_contents_async(cancellable, (f, res) => {
        try {
            const [, bytes] = f.load_contents_finish(res);
            cb(new TextDecoder().decode(bytes));
        } catch (e) {
            if (!isCancelled(e))
                cb(null);
        }
    });
}

// cb(target) for a symlink, cb(path) for a regular file, cb(null) if it can't be read.
export function resolveExe(path, cancellable, cb) {
    const file = Gio.File.new_for_path(path);
    file.query_info_async('standard::is-symlink,standard::symlink-target',
        Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, GLib.PRIORITY_DEFAULT, cancellable, (f, res) => {
            let info;
            try {
                info = f.query_info_finish(res);
            } catch (e) {
                if (!isCancelled(e))
                    cb(null);
                return;
            }
            const target = info.get_is_symlink() ? info.get_symlink_target() : null;
            if (!target)
                cb(path);
            else
                cb(target.startsWith('/') ? target : GLib.build_filenamev([GLib.path_get_dirname(path), target]));
        });
}

// /proc/<pid>/stat: "pid (comm) state ppid ..."; comm may itself hold spaces or parens.
function parentOf(stat) {
    const rest = stat?.slice(stat.lastIndexOf(')') + 2).split(' ');
    const ppid = Number(rest?.[1]);
    return Number.isInteger(ppid) ? ppid : 0;
}

// Walks up from `pid`: every ancestor's pid (so the island can tell whether the asking window
// is the focused one) and the first one that is a known terminal or app.
function walkUp(pid, depth, acc, cancellable, cb) {
    if (pid <= 1 || depth > MAX_DEPTH) {
        cb(acc);
        return;
    }
    readText(`/proc/${pid}/comm`, cancellable, comm => {
        acc.ancestors.push(pid);
        acc.terminal ??= TERMINALS[comm?.trim()] ?? null;
        readText(`/proc/${pid}/stat`, cancellable, stat => walkUp(parentOf(stat), depth + 1, acc, cancellable, cb));
    });
}

// cb({pid, exe, parentExe, comm, terminal, ancestors}) or cb(null) when the sender can't be identified.
export function callerInfo(sender, cancellable, cb) {
    Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
        'GetConnectionUnixProcessID', new GLib.Variant('(s)', [sender]), new GLib.VariantType('(u)'),
        Gio.DBusCallFlags.NONE, -1, cancellable, (conn, res) => {
            let pid;
            try {
                [pid] = conn.call_finish(res).deepUnpack();
            } catch (e) {
                if (!isCancelled(e))
                    cb(null);
                return;
            }
            resolveExe(`/proc/${pid}/exe`, cancellable, exe => {
                readText(`/proc/${pid}/comm`, cancellable, comm => {
                    readText(`/proc/${pid}/stat`, cancellable, stat => {
                        const ppid = parentOf(stat);
                        // The helper talks to us through busctl, so its parent is who really asks.
                        resolveExe(`/proc/${ppid}/exe`, cancellable, parentExe => {
                            walkUp(ppid, 0, {ancestors: [pid], terminal: null}, cancellable, ({ancestors, terminal}) =>
                                cb({pid, exe, parentExe, comm: comm?.trim() ?? '', terminal, ancestors}));
                        });
                    });
                });
            });
        });
}
