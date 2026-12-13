// `notchbar-ask claude-hook`: a Claude Code hook that puts Claude's questions in the island.
//
// - PermissionRequest: "Allow <tool>?" with Deny / Allow.
// - PreToolUse on AskUserQuestion: each question with its options; the answers go back as
//   updatedInput.answers, keyed by question text (multi-select labels joined with ", ").
//
// No answer (prompts off, extension not running, "Answer in terminal", timeout) prints nothing
// and exits 0, so Claude Code asks in the terminal as usual. Hooks reference (checked
// 2026-12-12): https://code.claude.com/docs/en/hooks

use std::io::Read;

use serde_json::{json, Map, Value};

use crate::island::{self, Kind, Meta, Question};

const MAX_SUMMARY: usize = 400;
const MAX_OPTIONS: usize = 6;

fn truncate(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_string();
    }
    let mut out: String = s.chars().take(max.saturating_sub(1)).collect();
    out.push('…');
    out
}

/// One readable line for what the tool is about to do.
pub fn summarize(tool: &str, input: &Value) -> String {
    let field = |k: &str| input.get(k).and_then(Value::as_str).map(str::to_string);
    let text = match tool {
        "Bash" => field("command"),
        "Edit" | "Write" | "Read" | "MultiEdit" | "NotebookEdit" => field("file_path").or_else(|| field("notebook_path")),
        "WebFetch" => field("url"),
        "WebSearch" => field("query"),
        "Glob" | "Grep" => field("pattern"),
        _ => None,
    };
    truncate(&text.unwrap_or_else(|| input.to_string()), MAX_SUMMARY)
}

pub fn permission_output(allow: bool) -> Value {
    let decision = if allow {
        json!({"behavior": "allow"})
    } else {
        json!({"behavior": "deny", "message": "Denied from the island"})
    };
    json!({"hookSpecificOutput": {"hookEventName": "PermissionRequest", "decision": decision}})
}

pub fn questions_output(tool_input: &Value, answers: Map<String, Value>) -> Value {
    let mut updated = tool_input.clone();
    if let Some(obj) = updated.as_object_mut() {
        obj.insert("answers".into(), Value::Object(answers));
    }
    json!({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "allow",
        "updatedInput": updated,
    }})
}

fn meta(event: &Value) -> Meta {
    let cwd = event.get("cwd").and_then(Value::as_str).unwrap_or_default();
    Meta {
        source: "Claude Code".into(),
        cwd: island::short_cwd(cwd),
        requester: event.get("session_id").and_then(Value::as_str).unwrap_or_default().into(),
        multi: false,
    }
}

fn on_permission(event: &Value) -> Option<Value> {
    let tool = event.get("tool_name")?.as_str()?;
    // These need their own answers (updatedInput); a bare allow would skip the question.
    if tool == "AskUserQuestion" || tool == "ExitPlanMode" {
        return None;
    }
    let input = event.get("tool_input").cloned().unwrap_or(Value::Null);
    let title = format!("Allow {tool}?");
    let body = summarize(tool, &input);
    let q = Question { kind: Kind::Confirm, title: &title, body: &body, choices: vec![], meta: meta(event) };
    let answer = island::ask(&q)?;
    Some(permission_output(answer.as_str() == "Allow"))
}

fn on_ask_user_question(event: &Value) -> Option<Value> {
    let input = event.get("tool_input")?;
    let questions = input.get("questions")?.as_array()?;
    let mut answers = Map::new();
    for item in questions {
        let text = item.get("question")?.as_str()?;
        let header = item.get("header").and_then(Value::as_str).unwrap_or("Claude asks");
        let labels: Vec<&str> = item
            .get("options")?
            .as_array()?
            .iter()
            .filter_map(|o| o.get("label").and_then(Value::as_str))
            .take(MAX_OPTIONS)
            .collect();
        if labels.is_empty() {
            return None;
        }
        let mut m = meta(event);
        m.multi = item.get("multiSelect").and_then(Value::as_bool).unwrap_or(false);
        let q = Question { kind: Kind::Choice, title: header, body: text, choices: labels, meta: m };
        // One unanswered question sends the whole set back to the terminal.
        let answer = island::ask(&q)?;
        answers.insert(text.to_string(), Value::String(answer.as_str().to_string()));
    }
    Some(questions_output(input, answers))
}

pub fn handle(event: &Value) -> Option<Value> {
    match event.get("hook_event_name").and_then(Value::as_str)? {
        "PermissionRequest" => on_permission(event),
        "PreToolUse" if event.get("tool_name").and_then(Value::as_str) == Some("AskUserQuestion") => on_ask_user_question(event),
        _ => None,
    }
}

pub fn run() -> i32 {
    let mut raw = String::new();
    if std::io::stdin().read_to_string(&mut raw).is_err() {
        return 0;
    }
    let Ok(event) = serde_json::from_str::<Value>(&raw) else {
        return 0;
    };
    if let Some(out) = handle(&event) {
        println!("{out}");
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bash_summary_is_the_command() {
        assert_eq!(summarize("Bash", &json!({"command": "rm -rf build"})), "rm -rf build");
        assert_eq!(summarize("Edit", &json!({"file_path": "/a/b.rs", "old_string": "x"})), "/a/b.rs");
    }

    #[test]
    fn long_summaries_are_cut() {
        let long = "x".repeat(1000);
        let s = summarize("Bash", &json!({"command": long}));
        assert_eq!(s.chars().count(), MAX_SUMMARY);
        assert!(s.ends_with('…'));
    }

    #[test]
    fn unknown_tools_show_their_input() {
        assert_eq!(summarize("mcp__x__y", &json!({"a": 1})), "{\"a\":1}");
    }

    #[test]
    fn permission_json_shape() {
        let allow = permission_output(true);
        assert_eq!(allow["hookSpecificOutput"]["hookEventName"], "PermissionRequest");
        assert_eq!(allow["hookSpecificOutput"]["decision"]["behavior"], "allow");
        let deny = permission_output(false);
        assert_eq!(deny["hookSpecificOutput"]["decision"]["behavior"], "deny");
        assert!(deny["hookSpecificOutput"]["decision"]["message"].is_string());
    }

    #[test]
    fn answers_keep_the_questions() {
        let input = json!({"questions": [{"question": "Which?", "header": "Pick", "options": [{"label": "A"}], "multiSelect": false}]});
        let mut answers = Map::new();
        answers.insert("Which?".into(), json!("A"));
        let out = questions_output(&input, answers);
        let upd = &out["hookSpecificOutput"]["updatedInput"];
        assert_eq!(out["hookSpecificOutput"]["permissionDecision"], "allow");
        assert_eq!(upd["questions"][0]["question"], "Which?");
        assert_eq!(upd["answers"]["Which?"], "A");
    }

    #[test]
    fn other_events_are_ignored() {
        assert!(handle(&json!({"hook_event_name": "Stop"})).is_none());
        assert!(handle(&json!({"hook_event_name": "PreToolUse", "tool_name": "Bash"})).is_none());
        assert!(handle(&json!({"hook_event_name": "PermissionRequest", "tool_name": "ExitPlanMode"})).is_none());
    }
}
