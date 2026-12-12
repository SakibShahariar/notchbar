// The askpass protocol sudo (-A, SUDO_ASKPASS), ssh (SSH_ASKPASS) and git (GIT_ASKPASS) use:
// the prompt is argv[1], the answer goes to stdout with a newline, exit 0. With no answer from
// the island (prompts off, not running, "Answer in terminal") it asks on the terminal instead,
// like the tool would have; with no terminal either it exits 1, as a cancelled dialog does.

use std::io::{BufRead, BufReader, Write};

use zeroize::Zeroizing;

use crate::island::{self, Kind, Meta, Question};

pub struct Classified {
    pub kind: Kind,
    pub title: String,
    pub choices: Vec<&'static str>,
}

/// What kind of answer a prompt wants, from its wording.
pub fn classify(prompt: &str) -> Classified {
    let clean = prompt.trim().trim_end_matches(':').trim().to_string();
    let lower = clean.to_lowercase();
    // ssh: "Are you sure you want to continue connecting (yes/no/[fingerprint])?"
    if lower.contains("(yes/no") {
        return Classified { kind: Kind::Choice, title: clean, choices: vec!["yes", "no"] };
    }
    // git: "Username for 'https://github.com'"
    if lower.starts_with("username") {
        return Classified { kind: Kind::Text, title: clean, choices: vec![] };
    }
    let title = if clean.is_empty() { "Password".to_string() } else { clean };
    Classified { kind: Kind::Secret, title, choices: vec![] }
}

/// Which tool is asking, from the parent's process name.
pub fn source_from_comm(comm: &str) -> String {
    let c = comm.trim();
    if c.starts_with("git") {
        "git".into()
    } else if c.starts_with("ssh") {
        "ssh".into()
    } else if c.is_empty() {
        "A program".into()
    } else {
        c.into()
    }
}

fn parent_comm(ppid: u32) -> String {
    std::fs::read_to_string(format!("/proc/{ppid}/comm")).unwrap_or_default()
}

pub fn run(prompt: &str) -> i32 {
    let c = classify(prompt);
    let ppid = std::os::unix::process::parent_id();
    let q = Question {
        kind: c.kind,
        title: &c.title,
        body: "",
        choices: c.choices,
        meta: Meta {
            source: source_from_comm(&parent_comm(ppid)),
            cwd: island::current_cwd(),
            // sudo runs us again from the same process after a wrong password.
            requester: ppid.to_string(),
            multi: false,
        },
    };
    // Only once the island has really taken the question (a refusal comes back at once).
    let waiting = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(true));
    let flag = waiting.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(800));
        if flag.load(std::sync::atomic::Ordering::SeqCst) {
            tell_terminal("Waiting for your answer in the island (or click \"Answer in terminal\" there)\n");
        }
    });
    let from_island = island::ask(&q);
    waiting.store(false, std::sync::atomic::Ordering::SeqCst);
    let answer = from_island.or_else(|| {
        crate::TERMINAL.store(true, std::sync::atomic::Ordering::SeqCst);
        ask_terminal(c.kind, prompt)
    });
    match answer {
        Some(answer) => {
            let mut out = std::io::stdout().lock();
            let ok = out.write_all(answer.as_bytes()).is_ok() && out.write_all(b"\n").is_ok() && out.flush().is_ok();
            if ok { 0 } else { 1 }
        }
        None => 1,
    }
}

// A line on the terminal so a waiting sudo doesn't look hung. Silently nothing without one.
fn tell_terminal(text: &str) {
    if let Ok(mut tty) = std::fs::OpenOptions::new().write(true).open("/dev/tty") {
        let _ = tty.write_all(text.as_bytes());
    }
}

// Reads from /dev/tty (not stdin, which the tool may own), echo off for secrets.
fn ask_terminal(kind: Kind, prompt: &str) -> Option<Zeroizing<String>> {
    use std::os::fd::AsRawFd;
    let mut tty = std::fs::OpenOptions::new().read(true).write(true).open("/dev/tty").ok()?;
    tty.write_all(prompt.as_bytes()).ok()?;
    tty.flush().ok()?;
    let fd = tty.as_raw_fd();
    // SAFETY: termios is plain data; tcgetattr fills it for an open terminal fd.
    let mut saved: libc::termios = unsafe { std::mem::zeroed() };
    let hide = kind == Kind::Secret && unsafe { libc::tcgetattr(fd, &mut saved) } == 0;
    if hide {
        let mut quiet = saved;
        quiet.c_lflag &= !libc::ECHO;
        quiet.c_lflag |= libc::ECHONL;
        // SAFETY: same fd, a termios copied from the one the terminal gave us.
        unsafe { libc::tcsetattr(fd, libc::TCSANOW, &quiet) };
    }
    let mut line = Zeroizing::new(String::new());
    let read = BufReader::new(&tty).read_line(&mut line);
    if hide {
        // SAFETY: restores exactly what tcgetattr returned.
        unsafe { libc::tcsetattr(fd, libc::TCSANOW, &saved) };
    }
    read.ok()?;
    Some(Zeroizing::new(line.trim_end_matches(['\r', '\n']).to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sudo_prompt_is_secret() {
        let c = classify("[sudo] password for u: ");
        assert_eq!(c.kind, Kind::Secret);
        assert_eq!(c.title, "[sudo] password for u");
    }

    #[test]
    fn ssh_host_key_is_yes_no() {
        let c = classify("Are you sure you want to continue connecting (yes/no/[fingerprint])? ");
        assert_eq!(c.kind, Kind::Choice);
        assert_eq!(c.choices, vec!["yes", "no"]);
    }

    #[test]
    fn git_username_is_text() {
        assert_eq!(classify("Username for 'https://github.com': ").kind, Kind::Text);
        assert_eq!(classify("Password for 'https://u@github.com': ").kind, Kind::Secret);
    }

    #[test]
    fn empty_prompt_still_has_a_title() {
        assert_eq!(classify("").title, "Password");
    }

    #[test]
    fn sources() {
        assert_eq!(source_from_comm("git-remote-http\n"), "git");
        assert_eq!(source_from_comm("ssh"), "ssh");
        assert_eq!(source_from_comm("sudo\n"), "sudo");
        assert_eq!(source_from_comm(""), "A program");
    }
}
