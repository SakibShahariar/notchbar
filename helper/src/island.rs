// The one D-Bus call: Prompts.Ask on the running extension, made through systemd's `busctl`
// (no D-Bus crate: the current ones need a newer Rust than distro packages ship). Arguments go
// straight to the process, never through a shell. Blocks until the user answers in the island,
// the extension's own timeout passes, or something fails; every failure is "no answer", so the
// calling tool asks in the terminal as it normally would.

use std::io::Read;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};

use serde_json::Value;
use zeroize::Zeroizing;

const DEST: &str = "io.github.snehangshu2002.DynamicIsland";
const PATH: &str = "/io/github/snehangshu2002/DynamicIsland/Prompts";
const IFACE: &str = "io.github.snehangshu2002.DynamicIsland.Prompts";
// Longer than any wait the extension allows (prompt-timeout-sec max 3600); our own watchdog
// ends the call sooner.
const BUS_TIMEOUT_SEC: u32 = 3700;

/// The running busctl, so the watchdog can stop it: otherwise it would keep the prompt on the
/// island after we are gone.
pub static CHILD: AtomicU32 = AtomicU32::new(0);

pub fn stop_child() {
    let pid = CHILD.swap(0, Ordering::SeqCst);
    if pid > 0 {
        // SAFETY: plain kill(2) on a pid we spawned and have not reaped yet.
        unsafe {
            libc::kill(pid as libc::pid_t, libc::SIGTERM);
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Choice,
    Confirm,
    Secret,
    Text,
}

impl Kind {
    fn as_str(self) -> &'static str {
        match self {
            Kind::Choice => "choice",
            Kind::Confirm => "confirm",
            Kind::Secret => "secret",
            Kind::Text => "text",
        }
    }
}

#[derive(Debug, Default)]
pub struct Meta {
    pub source: String,
    pub cwd: String,
    pub requester: String,
    pub multi: bool,
}

pub struct Question<'a> {
    pub kind: Kind,
    pub title: &'a str,
    pub body: &'a str,
    pub choices: Vec<&'a str>,
    pub meta: Meta,
}

/// busctl's argument list for Ask(s kind, s title, s body, as choices, a{sv} meta).
pub fn busctl_args(q: &Question) -> Vec<String> {
    let mut a: Vec<String> = vec![
        "--user".into(),
        "--json=short".into(),
        format!("--timeout={BUS_TIMEOUT_SEC}"),
        "call".into(),
        DEST.into(),
        PATH.into(),
        IFACE.into(),
        "Ask".into(),
        "sssasa{sv}".into(),
        q.kind.as_str().into(),
        q.title.into(),
        q.body.into(),
        q.choices.len().to_string(),
    ];
    a.extend(q.choices.iter().map(|c| c.to_string()));
    let strings = [("source", &q.meta.source), ("cwd", &q.meta.cwd), ("requester", &q.meta.requester)];
    let present: Vec<_> = strings.iter().filter(|(_, v)| !v.is_empty()).collect();
    a.push((present.len() + usize::from(q.meta.multi)).to_string());
    for (k, v) in present {
        a.extend([k.to_string(), "s".into(), v.to_string()]);
    }
    if q.meta.multi {
        a.extend(["multi".into(), "b".into(), "true".into()]);
    }
    a
}

/// `{"type":"bs","data":[true,"answer"]}` -> the answer, if one was given.
pub fn parse_reply(raw: &[u8]) -> Option<Zeroizing<String>> {
    let v: Value = serde_json::from_slice(raw).ok()?;
    let data = v.get("data")?.as_array()?;
    if !data.first()?.as_bool()? {
        return None;
    }
    Some(Zeroizing::new(data.get(1)?.as_str()?.to_string()))
}

/// The answer, wiped from memory when dropped; None when there is no answer to give.
pub fn ask(q: &Question) -> Option<Zeroizing<String>> {
    let mut child = Command::new("busctl")
        .args(busctl_args(q))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    CHILD.store(child.id(), Ordering::SeqCst);
    let mut raw = Zeroizing::new(Vec::new());
    let read = child.stdout.take().map(|mut out| out.read_to_end(&mut raw));
    let status = child.wait();
    CHILD.store(0, Ordering::SeqCst);
    if !matches!(read, Some(Ok(_))) || !status.ok()?.success() {
        return None;
    }
    parse_reply(&raw)
}

/// The working folder, with the home folder shown as ~ (for the prompt's "where" line).
pub fn short_cwd(cwd: &str) -> String {
    match std::env::var("HOME") {
        Ok(home) if !home.is_empty() && cwd.starts_with(&home) => format!("~{}", &cwd[home.len()..]),
        _ => cwd.to_string(),
    }
}

pub fn current_cwd() -> String {
    std::env::current_dir()
        .map(|p| short_cwd(&p.to_string_lossy()))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn home_is_shortened() {
        std::env::set_var("HOME", "/home/u");
        assert_eq!(short_cwd("/home/u/proj"), "~/proj");
        assert_eq!(short_cwd("/srv/x"), "/srv/x");
    }

    #[test]
    fn args_encode_choices_and_meta() {
        let q = Question {
            kind: Kind::Choice,
            title: "Pick",
            body: "",
            choices: vec!["a", "b c"],
            meta: Meta { source: "git".into(), cwd: String::new(), requester: "42".into(), multi: true },
        };
        let a = busctl_args(&q);
        let tail: Vec<&str> = a[9..].iter().map(String::as_str).collect();
        assert_eq!(tail, ["choice", "Pick", "", "2", "a", "b c", "3", "source", "s", "git", "requester", "s", "42", "multi", "b", "true"]);
    }

    #[test]
    fn replies() {
        assert_eq!(parse_reply(br#"{"type":"bs","data":[true,"hunter2"]}"#).as_deref().map(String::as_str), Some("hunter2"));
        assert!(parse_reply(br#"{"type":"bs","data":[false,""]}"#).is_none());
        assert!(parse_reply(b"garbage").is_none());
    }
}
