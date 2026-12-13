import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

const PREVIEW_CHARS = 120;

// A pinned text snippet on the Shelf (memory only): click copies it, ✕ unpins it.
// handlers: {copy(text), remove(item)}
export class ShelfTextItem {
    constructor(text, handlers) {
        this.text = text;

        this.row = new St.BoxLayout({style_class: 'di-shelf-item', x_expand: true});
        const main = new St.Button({style_class: 'di-shelf-item-main', x_expand: true});
        const content = new St.BoxLayout({style_class: 'di-shelf-item-content', x_expand: true});
        content.add_child(new St.Icon({style_class: 'di-shelf-item-icon', icon_name: 'edit-paste-symbolic', icon_size: 16, y_align: Clutter.ActorAlign.CENTER}));
        const label = new St.Label({
            style_class: 'di-shelf-item-name',
            text: text.replace(/\s+/g, ' ').trim().slice(0, PREVIEW_CHARS),
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        content.add_child(label);
        main.set_child(content);
        main.connect('clicked', () => {
            handlers.copy(text);
            this.row.add_style_pseudo_class('copied');
        });

        const close = new St.Button({
            style_class: 'di-shelf-item-close',
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: 'Unpin',
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 14}),
        });
        close.connect('clicked', () => handlers.remove(this));
        this.row.add_child(main);
        this.row.add_child(close);
    }
}
