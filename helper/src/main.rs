// notchbar-ask: asks the Notchbar GNOME Shell extension a question and prints the answer.
// A short-lived client of the extension's session D-Bus service (through busctl); nothing runs
// in the background.
//
//   notchbar-ask "<prompt>"                  askpass for sudo -A, SSH_ASKPASS, GIT_ASKPASS
//   notchbar-ask ask "<question>" [opt...]   for scripts: prints the chosen option (or typed text)
//   notchbar-ask claude-hook                 Claude Code hook (JSON on stdin, JSON on stdout)
//
// Exit 0 with the answer on stdout; exit 1 when there is no answer (the hook always exits 0).
// Docs: docs/prompts.md

mod askpass;
mod claude_hook;
mod island;

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Set once askpass falls back to the terminal: then only the user's typing ends the wait.
pub static TERMINAL: AtomicBool = AtomicBool::new(false);

const DEFAULT_TIMEOUT_SEC: u64 = 300;

fn usage() -> i32 {
    eprintln!("usage: notchbar-ask <prompt> | ask <question> [option...] | claude-hook");
    2
}

// Our own deadline, and an exit when whoever started us is gone (Claude Code may not kill a
// hook you already answered in the terminal). The extension drops the prompt once we vanish.
fn start_watchdog(fail_code: i32) {
    let timeout = std::env::var("NOTCHBAR_ASK_TIMEOUT")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
        .filter(|&s| s > 0)
        .unwrap_or(DEFAULT_TIMEOUT_SEC);
    let parent = std::os::unix::process::parent_id();
    std::thread::spawn(move || {
        let start = Instant::now();
        loop {
            std::thread::sleep(Duration::from_millis(500));
            let orphaned = std::os::unix::process::parent_id() != parent;
            let expired = start.elapsed() >= Duration::from_secs(timeout) && !TERMINAL.load(Ordering::SeqCst);
            if orphaned || expired {
                island::stop_child();
                std::process::exit(fail_code);
            }
        }
    });
}

fn ask_cmd(args: &[String]) -> i32 {
    let Some(question) = args.first() else {
        return usage();
    };
    let choices: Vec<&str> = args[1..].iter().map(String::as_str).collect();
    let kind = if choices.is_empty() { island::Kind::Text } else { island::Kind::Choice };
    let q = island::Question {
        kind,
        title: question,
        body: "",
        choices,
        meta: island::Meta {
            // Named after whoever ran us (a script's interpreter, or `island`'s caller).
            source: std::env::var("NOTCHBAR_ASK_SOURCE").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| {
                let ppid = std::os::unix::process::parent_id();
                std::fs::read_to_string(format!("/proc/{ppid}/comm")).unwrap_or_default().trim().to_string()
            }),
            cwd: island::current_cwd(),
            requester: String::new(),
            multi: false,
        },
    };
    match island::ask(&q) {
        Some(answer) => {
            println!("{}", answer.as_str());
            0
        }
        None => 1,
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let code = match args.first().map(String::as_str) {
        None | Some("-h") | Some("--help") => usage(),
        Some("claude-hook") => {
            start_watchdog(0);
            claude_hook::run()
        }
        Some("ask") => {
            start_watchdog(1);
            ask_cmd(&args[1..])
        }
        Some(prompt) => {
            start_watchdog(1);
            askpass::run(prompt)
        }
    };
    std::process::exit(code);
}
