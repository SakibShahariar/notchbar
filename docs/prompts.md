# Answering prompts in the island

When a terminal tool needs an answer, the island shows the question and you answer it there.
It is off by default (**Extras → Prompts**).

## What can be answered

| Who asks | How it reaches the island | What you answer |
| --- | --- | --- |
| Claude Code (CLI) | `PermissionRequest` hook | Deny / Allow for a tool call |
| Claude Code (CLI) | `PreToolUse` hook on `AskUserQuestion` | One of Claude's options (several for multi-select) |
| `sudo` | `sudo -A` with `SUDO_ASKPASS` | Your password |
| `ssh` | `SSH_ASKPASS` | Key passphrase, or yes / no for an unknown host |
| `git` | `GIT_ASKPASS` | HTTPS user name and password or token |
| Your scripts | `island ask "Deploy?" yes no` | The option you click, printed on stdout |

What can't be answered:
- **The Claude desktop app.** Its notifications have no way to receive an answer from another
  program.
- **Any other terminal prompt** (for example a script's `[y/N]`). Catching it would mean reading
  terminal output, which this project never does.

## How it works

```
Claude Code hook ─┐
sudo / ssh / git ─┼─► notchbar-ask ──D-Bus Prompts.Ask──► extension ──► island
island ask ───────┘        ◄── answer on stdout / hook JSON ──── (you click or type)
```

- **`notchbar-ask`** (`helper/`, Rust) is a short-lived program that sudo, ssh, git, Claude Code
  or `island ask` start. It makes one D-Bus call through systemd's `busctl` and waits for the
  reply. It has no D-Bus library, because current ones need a newer Rust than Ubuntu ships.
- **The extension** shows the question as an island activity. Its priority is above everything
  but phone codes.
- **The reply** goes out when you answer. With no answer it returns "no answer", and the tool asks
  in the terminal as it normally would. "No answer" happens when:
  - you click **Answer in terminal**;
  - the wait (`prompt-timeout-sec`, default 300 s) runs out;
  - prompts are off;
  - the extension isn't running.
- **Without a desktop daemon.** Nothing extra runs in the background.

D-Bus API (session bus):
- Service `io.github.snehangshu2002.DynamicIsland`, object `/io/github/snehangshu2002/DynamicIsland/Prompts`.
- Method `Prompts.Ask(s kind, s title, s body, as choices, a{sv} meta) → (b answered, s answer)`.
- `kind` is one of:
  - `choice`: buttons from `choices`; `meta.multi` allows several.
  - `confirm`: Deny / Allow.
  - `text`: a field.
  - `secret`: a masked field.
- `meta` may carry `source`, `cwd` and `requester` strings.
- At most 4 prompts wait at once; more are refused.

## Setup

1. Build and install the helper. It needs Rust 1.75 or newer (`sudo apt install cargo` on
   Ubuntu 24.04 is enough) and `busctl`. Crate versions are pinned in `helper/Cargo.lock`.
   ```bash
   ~/.local/share/gnome-shell/extensions/notchbar@snehangshu2002.github.io/helper/install.sh
   ```
   This installs `~/.local/bin/notchbar-ask`.
2. Turn on **Answer prompts in the island**. Turn on **Allow password prompts** too, if you want
   passwords there.
3. **Copy setup lines** in the same group gives you both snippets below.

**sudo, ssh, git.** In `~/.bashrc` or `~/.zshrc`:
```bash
export DI_ASKPASS=1
source ~/.local/share/gnome-shell/extensions/notchbar@snehangshu2002.github.io/tools/shell-hook.sh
```
- This sets `SUDO_ASKPASS`, `SSH_ASKPASS` (with `SSH_ASKPASS_REQUIRE=prefer`) and `GIT_ASKPASS`,
  and aliases `sudo` to `sudo -A`.
- If the island gives no answer, the helper asks on the terminal itself, so `sudo` still works
  with prompts off.

**Claude Code.** Add to the `hooks` object in `~/.claude/settings.json`:
```json
"PermissionRequest": [{"hooks": [{"type": "command", "command": "~/.local/bin/notchbar-ask claude-hook", "timeout": 310}]}],
"PreToolUse": [{"matcher": "AskUserQuestion", "hooks": [{"type": "command", "command": "~/.local/bin/notchbar-ask claude-hook", "timeout": 310}]}]
```
- With no answer, the hook prints nothing and Claude Code asks in the terminal.
- Checked against the hooks reference on 2026-12-12: https://code.claude.com/docs/en/hooks
- If you answer in the terminal while the island is still asking, the island prompt goes away
  once the hook exits. The helper leaves when its parent is gone or after its timeout
  (`NOTCHBAR_ASK_TIMEOUT`, default 300 s).

## Ask in the terminal when you are in it

If the window the question comes from is the focused one, the island stays out of it and the
question is asked there as usual. That window can be your terminal, or the Claude app for its Code
sessions. If you switch to that window while the island is asking, the question moves back to it:
for sudo, the password prompt appears in the terminal.

The island decides this by walking up the asking program's parent processes and comparing them with
the focused window's process. Turn **Ask in the terminal when I am in it** off to always ask in the island.

## Keyboard

- The island never takes the keyboard by itself, so keys you are typing in a terminal can't land in
  a password field.
- To type, click the field or press **Super+Return** (`prompt-focus-shortcut`).
- Enter sends. Esc gives the keyboard back without answering.
- Buttons react on press.

## Security model

- **Nothing is logged or stored.**
  - Prompt text and answers are never logged.
  - A password is cleared from the field as it is sent.
  - The helper wipes its copy when it exits (`zeroize`).
  - The JavaScript string in the Shell can't be wiped reliably; it is dropped right away.
- **Passwords only from the helper.** A `secret` prompt is shown only when **Allow password
  prompts** is on and the caller is the helper at `ask-helper-path` (default
  `~/.local/bin/notchbar-ask`). The check reads `/proc/<pid>/exe`; for a call made through
  `busctl`, it checks busctl's parent. Anything else is refused, never shown.
- **Who is asking.** The island always shows the asking tool, its terminal and folder.
- **What this doesn't protect against.** Any program running as you can talk to your session bus
  and could run the real helper itself to ask for a password with misleading text. That is why
  password prompts are off by default and the asking tool is always named. Treat the island
  prompt like a terminal prompt: answer what you started.
- **Network.** The answer travels only over the local session bus.

## Troubleshooting

- **Nothing shows.**
  - Check that **Answer prompts** is on.
  - Run `notchbar-ask ask "test" a b` and see whether the island shows it.
- **sudo says "no askpass program specified".** `DI_ASKPASS=1` was not set before the hook was
  sourced, or the helper isn't at `~/.local/bin/notchbar-ask`.
- **The password field doesn't take typing.** Click it, or press Super+Return.
