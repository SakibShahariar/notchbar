import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {setDefaultGlow, setGlowTextRgb} from './islandFx.js';
import {COLORS} from './views/dashboard/graph.js';

// Fork: live Matugen palette. stylesheet.css carries canonical fallback hexes
// (the OLD_* values below, currently the green palette they were themed with);
// at runtime we read ~/.config/gtk-4.0/colors.css, rewrite those hexes in the
// stylesheet text, and load the result as an override stylesheet on top of the
// static one. A file monitor re-applies on palette changes (wallpaper switch)
// with no relogin and no manual re-theme step. Graph/glow JS colours are
// updated in place. Any failure leaves the static fallback untouched.
const OLD_HEX = {
    'surface_container': '#1c211b',
    'surface_container_high': '#272b25',
    'on_surface': '#e0e4db',
    'primary': '#a0d49b',
    'on_primary': '#073910',
    'outline_variant': '#424940',
    'primary_container': '#225025',
    'primary_fixed': '#bbf0b6',
    'error': '#ffb4ab',
};
const OLD_RGB = {
    'primary': '160, 212, 155',
    'on_surface': '224, 228, 219',
};
const DEBOUNCE_MS = 300;

function hexToRgb(hex) {
    return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}

function cssRgb(hex) {
    return hexToRgb(hex).join(', ');
}

export class MaterialPalette {
    constructor(extensionPath) {
        this._destroyed = false;
        this._cancellable = new Gio.Cancellable();
        this._colorsFile = Gio.File.new_for_path(
            `${GLib.get_user_config_dir()}/gtk-4.0/colors.css`);
        this._cssFile = Gio.File.new_for_path(`${extensionPath}/stylesheet.css`);
        this._monitor = null;
        this._monitorId = 0;
        this._debounceId = 0;
        this._overridePath = `${GLib.get_user_cache_dir()}/notchbar/material-palette.css`;
        this._overrideLoaded = false;
    }

    start() {
        try {
            this._monitor = this._colorsFile.monitor_file(Gio.FileMonitorFlags.NONE, null);
            this._monitorId = this._monitor.connect('changed', (_m, _f, _o, event) => {
                if (event === Gio.FileMonitorEvent.CHANGES_DONE_HINT ||
                    event === Gio.FileMonitorEvent.CREATED)
                    this._queue();
            });
        } catch {
            this._monitor = null;
        }
        this._reload();
    }

    _queue() {
        if (this._debounceId)
            GLib.source_remove(this._debounceId);
        this._debounceId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DEBOUNCE_MS, () => {
            this._debounceId = 0;
            this._reload();
            return GLib.SOURCE_REMOVE;
        });
    }

    _readText(file, callback) {
        file.load_contents_async(this._cancellable, (f, res) => {
            if (this._destroyed)
                return;
            try {
                const [, bytes] = f.load_contents_finish(res);
                callback(new TextDecoder().decode(bytes));
            } catch (e) {
                if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    return;
                // No Matugen palette (fresh nested test config): static fallback is fine.
                if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                    console.warn(`dynamic-island: material palette read failed: ${e.message}`);
                callback(null);
            }
        });
    }

    _parse(text) {
        if (!text)
            return null;
        const found = {};
        for (const m of text.matchAll(/--([a-z_]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g))
            found[m[1]] = m[2].toLowerCase();
        for (const name of Object.keys(OLD_HEX)) {
            if (!found[name])
                return null;
        }
        return found;
    }

    _reload() {
        this._readText(this._colorsFile, colorsText => {
            const palette = this._parse(colorsText);
            if (!palette || this._destroyed)
                return;
            this._readText(this._cssFile, cssText => {
                if (cssText == null || this._destroyed)
                    return;
                this._apply(this._transform(cssText, palette), palette);
            });
        });
    }

    _transform(text, palette) {
        const pairs = [
            ...Object.entries(OLD_HEX).map(([name, old]) => [old, palette[name]]),
            ...Object.entries(OLD_RGB).map(([name, old]) => [old, cssRgb(palette[name])]),
        ];
        // Placeholder pass first so a new value equal to another token's old
        // value is not rewritten twice.
        pairs.forEach(([old], i) => {
            text = text.split(old).join(`@@MATPAL${i}@@`);
        });
        pairs.forEach(([, neu], i) => {
            text = text.split(`@@MATPAL${i}@@`).join(neu);
        });
        // Custom stylesheets lose to the extension's own sheet at equal
        // specificity (checked on GNOME 51): double every .di- class so the
        // override wins on specificity instead of load order.
        return text.replace(/\.di-[a-zA-Z0-9_-]+/g, m => m + m);
    }

    _unload(theme) {
        if (!this._overrideLoaded)
            return;
        try {
            theme.unload_stylesheet(Gio.File.new_for_path(this._overridePath));
        } catch {
            // Already gone; the static stylesheet underneath still applies.
        }
        this._overrideLoaded = false;
    }

    _apply(cssText, palette) {
        const theme = St.ThemeContext.get_for_stage(global.stage)?.get_theme();
        if (!theme)
            return;
        // St.Theme has no from-data loader (GNOME 51): go through a cache file.
        // The write is tiny and only happens on palette changes (debounced).
        this._unload(theme);
        const canonical = Object.entries(OLD_HEX).every(([name, old]) => palette[name] === old);
        if (!canonical) {
            try {
                GLib.mkdir_with_parents(`${GLib.get_user_cache_dir()}/notchbar`, 0o755);
                if (GLib.file_set_contents(this._overridePath, cssText) &&
                    theme.load_stylesheet(Gio.File.new_for_path(this._overridePath)))
                    this._overrideLoaded = true;
            } catch (e) {
                console.warn(`dynamic-island: material palette apply failed: ${e.message}`);
            }
        }
        // JS-side colours (media glow, dashboard graphs): mutate in place so
        // holders of the arrays see the new values on their next paint.
        const primaryRgb = hexToRgb(palette['primary']);
        const onSurfaceRgb = hexToRgb(palette['on_surface']);
        setDefaultGlow(primaryRgb);
        setGlowTextRgb(onSurfaceRgb);
        const put = (target, hex) => hexToRgb(hex).forEach((v, i) => {
            target[i] = v / 255;
        });
        put(COLORS.normal, palette['primary']);
        put(COLORS.down, palette['primary']);
        put(COLORS.crit, palette['error']);
        put(COLORS.dim, palette['on_surface']);
    }

    destroy() {
        this._destroyed = true;
        this._cancellable?.cancel();
        this._cancellable = null;
        if (this._debounceId) {
            GLib.source_remove(this._debounceId);
            this._debounceId = 0;
        }
        if (this._monitor) {
            if (this._monitorId)
                this._monitor.disconnect(this._monitorId);
            this._monitorId = 0;
            this._monitor.cancel();
            this._monitor = null;
        }
        if (this._overrideLoaded) {
            try {
                const theme = St.ThemeContext.get_for_stage(global.stage)?.get_theme();
                if (theme)
                    this._unload(theme);
            } catch {
                // Stage/theme already gone at shutdown; nothing left to unload into.
            }
            this._overrideLoaded = false;
        }
    }
}
