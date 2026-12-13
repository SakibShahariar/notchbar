import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

// "Prompts": answering terminal questions in the island. Nothing here edits dotfiles; the
// setup lines are copied for the user to paste where they want them.
export function addPromptsGroup(page, settings, extPath, {group, addSwitch, addSpin, addEntry, addShortcut}) {
    const g = group(page, 'Prompts',
        'Answer Claude Code, sudo, ssh and git in the island. Needs the notchbar-ask helper (helper/install.sh in the extension folder).');
    addSwitch(g, 'enable-prompts', 'Answer prompts in the island', 'Off: every tool asks in the terminal as usual');
    addSwitch(g, 'prompt-allow-passwords', 'Allow password prompts',
        'Only from notchbar-ask. Other programs running as you could imitate it; see docs/prompts.md');
    addSwitch(g, 'prompt-skip-focused', 'Ask in the terminal when I am in it',
        'On: the island asks only while you are in another window. Off: the island always asks');
    addSpin(g, 'prompt-timeout-sec', 'Wait for an answer', 'Seconds; then the tool asks in the terminal', 3600, 10);
    addShortcut(g, 'prompt-focus-shortcut', 'Type into the prompt (e.g. <Super>Return)');
    addEntry(g, 'ask-helper-path', 'Helper path (empty = ~/.local/bin/notchbar-ask)');

    const lines = [
        '# ~/.bashrc or ~/.zshrc: passwords for sudo, ssh and git in the island',
        'export DI_ASKPASS=1',
        `source ${extPath}/tools/shell-hook.sh`,
        '',
        '# ~/.claude/settings.json, inside "hooks": Claude Code questions in the island',
        '"PermissionRequest": [{"hooks": [{"type": "command", "command": "~/.local/bin/notchbar-ask claude-hook", "timeout": 310}]}],',
        '"PreToolUse": [{"matcher": "AskUserQuestion", "hooks": [{"type": "command", "command": "~/.local/bin/notchbar-ask claude-hook", "timeout": 310}]}]',
    ].join('\n');
    const row = new Adw.ActionRow({title: 'Setup lines', subtitle: 'Shell and Claude Code snippets to paste yourself'});
    const copy = new Gtk.Button({label: 'Copy', valign: Gtk.Align.CENTER});
    copy.connect('clicked', () => {
        copy.get_clipboard().set(lines);
        copy.label = 'Copied';
    });
    row.add_suffix(copy);
    g.add(row);
}
