import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import {gnomeConflicts} from './shortcutConflict.js';

export function makeShortcutAdder(settings) {
    // Accelerator entry for an 'as' key; invalid text snaps back to the stored value. A note
    // below it names any GNOME action using the same keys, so the user can pick another.
    return (grp, key, title) => {
        const row = new Adw.EntryRow({title, use_markup: false, show_apply_button: true});
        const clash = new Adw.ActionRow({use_markup: false, visible: false});
        clash.add_prefix(new Gtk.Image({icon_name: 'dialog-warning-symbolic'}));
        const sync = () => {
            row.text = settings.get_strv(key)[0] ?? '';
            const names = gnomeConflicts(row.text);
            clash.visible = names.length > 0;
            clash.title = `GNOME also uses this shortcut: ${names.join(', ')}`;
            clash.subtitle = "On GNOME 50 and later, GNOME's shortcut wins over the island's. Choose another one above, or clear it in GNOME Settings → Keyboard.";
        };
        sync();
        const id = settings.connect(`changed::${key}`, sync);
        row.connect('destroy', () => settings.disconnect(id));
        row.connect('apply', () => {
            const text = row.text.trim();
            if (text === '' || Gtk.accelerator_parse(text)[0])
                settings.set_strv(key, text ? [text] : []);
            else
                sync();
        });
        grp.add(row);
        grp.add(clash);
    };
}
