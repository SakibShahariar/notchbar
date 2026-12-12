import {SignalTracker} from './signals.js';
import {rebindKey} from './keybinding.js';
import {PromptsProvider} from '../providers/prompts.js';

const FOCUS_KEY = 'prompt-focus-shortcut';

// Glue for answering terminal prompts in the island, kept out of extension.js: owns the D-Bus
// provider and the "type into the prompt" shortcut. The view only gets `actions`.
//
// host: {queue, settings, focusPrompt() -> bool}
export class PromptBridge {
    constructor(host) {
        this._host = host;
        this._settings = host.settings;
        this._signals = new SignalTracker();
        this._keybound = false;
        this._provider = new PromptsProvider(host.queue, this._settings);

        this.actions = {
            answer: (id, answered, value) => this._provider?.answer(id, answered, value),
            focus: () => this._host?.focusPrompt(),
        };

        this._signals.connect(this._settings, 'changed::enable-prompts', () => this._sync());
        this._signals.connect(this._settings, `changed::${FOCUS_KEY}`, () => this._syncKey());
        this._sync();
    }

    _sync() {
        if (!this._settings.get_boolean('enable-prompts'))
            this._provider.cancelAll();
        this._syncKey();
    }

    _syncKey() {
        const enabled = this._settings.get_boolean('enable-prompts');
        this._keybound = rebindKey(this._keybound, FOCUS_KEY, this._settings, enabled,
            () => this._host?.focusPrompt());
        if (enabled && !this._keybound)
            console.warn('notchbar: could not bind the prompt shortcut (already taken?)');
    }

    destroy() {
        this._keybound = rebindKey(this._keybound, FOCUS_KEY, this._settings, false);
        this._signals.destroy();
        this._provider.destroy();
        this._provider = null;
        this._host = null;
        this._settings = null;
    }
}
