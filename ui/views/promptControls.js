import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {VERTICAL} from '../../core/compat.js';

// The answer row of a prompt: choice buttons, Deny/Allow, or a text/password field.
// handlers: {submit(value), focus()}. Built fresh per prompt; owns no timers or signals that
// outlive its actor.

function button(label, styleClass, onClick) {
    const btn = new St.Button({style_class: `di-prompt-btn ${styleClass}`.trim(), label, can_focus: true, y_align: Clutter.ActorAlign.CENTER});
    btn.connect('clicked', onClick);
    return btn;
}

// Choices wrap into rows of this many so long option lists stay readable.
export const PER_ROW = 3;

export function buildChoices(data, handlers) {
    const box = new St.BoxLayout({style_class: 'di-prompt-choices', ...VERTICAL, x_expand: true});
    const picked = new Set();
    let row = null;
    data.choices.forEach((label, i) => {
        if (i % PER_ROW === 0) {
            row = new St.BoxLayout({style_class: 'di-prompt-row', x_expand: true});
            box.add_child(row);
        }
        // The recommended option comes first and reads as the primary one.
        const btn = button(label, i === 0 ? 'di-prompt-primary' : '', () => {
            if (!data.multi) {
                handlers.submit(label);
                return;
            }
            if (picked.has(label))
                picked.delete(label);
            else
                picked.add(label);
            btn.checked = picked.has(label);
            done.reactive = picked.size > 0;
            done.opacity = picked.size > 0 ? 255 : 110;
        });
        btn.x_expand = true;
        if (data.multi)
            btn.toggle_mode = true;
        row.add_child(btn);
    });
    let done = null;
    if (data.multi) {
        done = button('Done', 'di-prompt-primary', () => {
            if (picked.size)
                handlers.submit(data.choices.filter(c => picked.has(c)).join(', '));
        });
        done.reactive = false;
        done.opacity = 110;
        const last = new St.BoxLayout({style_class: 'di-prompt-row', x_expand: true});
        last.add_child(new St.Widget({x_expand: true}));
        last.add_child(done);
        box.add_child(last);
    }
    return {actor: box, focus: null};
}

// Deny on the left, Allow (primary) on the right: the GNOME order for an affirmative action.
export function buildConfirm(data, handlers) {
    const row = new St.BoxLayout({style_class: 'di-prompt-row', x_expand: true});
    const [no, yes] = data.choices;
    row.add_child(new St.Widget({x_expand: true}));
    row.add_child(button(no, 'di-prompt-secondary', () => handlers.submit(no)));
    row.add_child(button(yes, 'di-prompt-primary', () => handlers.submit(yes)));
    return {actor: row, focus: null};
}

export function buildEntry(data, handlers) {
    const secret = data.kind === 'secret';
    const row = new St.BoxLayout({style_class: 'di-prompt-row', x_expand: true});
    const params = {
        style_class: 'di-prompt-entry',
        hint_text: secret ? 'Password' : 'Type your answer',
        can_focus: true,
        x_expand: true,
    };
    const entry = secret ? new St.PasswordEntry({...params, show_peek_icon: true}) : new St.Entry(params);
    const send = () => {
        const value = entry.text;
        if (!value && !secret)
            return;
        // Out of the widget at once: the secret lives only as long as the reply takes.
        entry.text = '';
        handlers.submit(value);
    };
    entry.clutter_text.connect('activate', send);
    // Typing needs the island's keyboard grab; never taken unasked (keys meant for the terminal
    // would land in the field), so a click on the field asks for it.
    entry.connect('button-press-event', () => {
        handlers.focus();
        return Clutter.EVENT_PROPAGATE;
    });
    row.add_child(entry);
    row.add_child(button(secret ? 'Unlock' : 'Send', 'di-prompt-primary', send));
    return {actor: row, focus: () => entry.grab_key_focus(), clear: () => {
        entry.text = '';
    }};
}
