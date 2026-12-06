use std::env;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::process::Command;
use tokio::time::timeout;

use crate::error::AppError;

const MAX_READ_BYTES: usize = 32 * 1024;
const MAX_LIST_ENTRIES: usize = 100;
const DIAGNOSTIC_TIMEOUT: Duration = Duration::from_secs(10);
const APPROVED_CMD_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProposedCommand {
    pub command: String,
    pub explanation: String,
    pub risk_level: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandOutput {
    pub command: String,
    pub stdout: String,
    pub stderr: String,
    pub exit_code: i32,
}

pub enum ToolDispatchOutcome {
    Result(Value),
    ProposedCommand(ProposedCommand),
}

#[must_use]
pub fn function_declarations_json() -> Value {
    json!([
        {
            "name": "read_local_file",
            "description": "Read a local UTF-8 text or source code file (up to 32 KB). Expands '~'. Sensitive credential files (.ssh, .gnupg, .env, /etc/shadow) are blocked.",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "path": {
                        "type": "STRING",
                        "description": "Absolute or ~/ relative path to the file."
                    }
                },
                "required": ["path"]
            }
        },
        {
            "name": "list_directory",
            "description": "List files and folders inside a local directory to explore projects safely without guessing paths.",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "path": {
                        "type": "STRING",
                        "description": "Absolute or ~/ relative directory path."
                    }
                },
                "required": ["path"]
            }
        },
        {
            "name": "run_diagnostic_cmd",
            "description": "Run a strict read-only system diagnostic command from the allowlist: 'uname -a', 'systemctl --failed', 'journalctl -n 30 --no-pager', 'pacman -Qs <pkg>', 'ip -br a', 'df -h', 'free -h', 'git status', or 'git diff'.",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "command": {
                        "type": "STRING",
                        "description": "Exact read-only diagnostic command from the allowlist."
                    }
                },
                "required": ["command"]
            }
        },
        {
            "name": "propose_shell_command",
            "description": "Propose a state-changing or non-allowlisted shell command for explicit human approval in the UI. Never executes directly.",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "command": {
                        "type": "STRING",
                        "description": "The exact shell command to propose to the user."
                    },
                    "explanation": {
                        "type": "STRING",
                        "description": "Concise explanation of what the command does and why it is needed."
                    }
                },
                "required": ["command", "explanation"]
            }
        }
    ])
}

fn expand_tilde(raw_path: &str) -> PathBuf {
    let trimmed = raw_path.trim();
    if trimmed == "~"
        && let Some(home) = env::var_os("HOME")
    {
        return PathBuf::from(home);
    }
    if let Some(rest) = trimmed.strip_prefix("~/")
        && let Some(home) = env::var_os("HOME")
    {
        return PathBuf::from(home).join(rest);
    }
    PathBuf::from(trimmed)
}

fn is_sensitive_env_name(lower: &str) -> bool {
    lower == ".env"
        || lower == ".envrc"
        || (lower.starts_with(".env.") && lower != ".env.example")
}

pub(crate) fn is_sensitive_path(path: &Path) -> bool {
    let normalized = path.to_string_lossy().replace('\\', "/").to_lowercase();
    let segments: Vec<&str> = normalized
        .split('/')
        .filter(|segment| !segment.is_empty())
        .collect();

    let sensitive_components = [".ssh", ".gnupg", ".aws", ".kube"];
    if segments
        .iter()
        .any(|segment| sensitive_components.contains(segment) || is_sensitive_env_name(segment))
    {
        return true;
    }

    if segments.windows(2).any(|pair| {
        pair[0] == "etc"
            && (pair[1] == "shadow"
                || pair[1] == "gshadow"
                || pair[1] == "sudoers"
                || pair[1].starts_with("sudoers."))
    }) {
        return true;
    }

    if let Some(pos) = segments.iter().position(|&segment| segment == "zenith-apex")
        && segments[pos + 1..]
            .iter()
            .any(|&segment| segment == "settings.json" || segment == "zenith.db")
    {
        return true;
    }

    if path.components().any(|comp| {
        matches!(
            comp,
            std::path::Component::Normal(name)
                if name.to_str().is_some_and(|s| {
                    let lower = s.to_lowercase();
                    sensitive_components.contains(&lower.as_str()) || is_sensitive_env_name(&lower)
                })
        )
    }) {
        return true;
    }

    if let Some(file_name) = path.file_name().and_then(|name| name.to_str()) {
        let lower = file_name.trim_end_matches(['/', '\\']).to_lowercase();
        if is_sensitive_env_name(&lower) {
            return true;
        }
    }

    false
}

async fn read_local_file_tool(raw_path: &str) -> Value {
    let expanded = expand_tilde(raw_path);
    let canonical = match tokio::fs::canonicalize(&expanded).await {
        Ok(path) => path,
        Err(err) => {
            return json!({ "error": format!("Cannot resolve path '{}': {err}", expanded.display()) });
        }
    };

    if is_sensitive_path(&canonical) {
        return json!({
            "error": format!("Access denied to sensitive path '{}'.", canonical.display())
        });
    }

    match tokio::fs::metadata(&canonical).await {
        Ok(meta) if !meta.is_file() => {
            return json!({ "error": format!("Path '{}' is not a regular file.", canonical.display()) });
        }
        Err(err) => {
            return json!({ "error": format!("Cannot inspect '{}': {err}", canonical.display()) });
        }
        _ => {}
    }

    let bytes = match tokio::fs::read(&canonical).await {
        Ok(bytes) => bytes,
        Err(err) => {
            return json!({ "error": format!("Failed to read '{}': {err}", canonical.display()) });
        }
    };

    let truncated = bytes.len() > MAX_READ_BYTES;
    let slice = if truncated {
        &bytes[..MAX_READ_BYTES]
    } else {
        &bytes[..]
    };

    let content = String::from_utf8_lossy(slice).to_string();
    json!({
        "path": canonical.to_string_lossy(),
        "truncated": truncated,
        "content": content
    })
}

async fn list_directory_tool(raw_path: &str) -> Value {
    let expanded = expand_tilde(raw_path);
    let canonical = match tokio::fs::canonicalize(&expanded).await {
        Ok(path) => path,
        Err(err) => {
            return json!({ "error": format!("Cannot resolve directory '{}': {err}", expanded.display()) });
        }
    };

    if is_sensitive_path(&canonical) {
        return json!({
            "error": format!("Access denied to sensitive directory '{}'.", canonical.display())
        });
    }

    let mut reader = match tokio::fs::read_dir(&canonical).await {
        Ok(reader) => reader,
        Err(err) => {
            return json!({ "error": format!("Failed to list '{}': {err}", canonical.display()) });
        }
    };

    let mut entries = Vec::new();
    let mut truncated = false;

    while let Ok(Some(entry)) = reader.next_entry().await {
        if entries.len() >= MAX_LIST_ENTRIES {
            truncated = true;
            break;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let kind = match entry.file_type().await {
            Ok(ft) if ft.is_dir() => "dir",
            Ok(ft) if ft.is_symlink() => "symlink",
            _ => "file",
        };
        entries.push(json!({ "name": name, "type": kind }));
    }

    json!({
        "path": canonical.to_string_lossy(),
        "truncated": truncated,
        "entries": entries
    })
}

fn contains_shell_metacharacters(command: &str) -> bool {
    const FORBIDDEN: [char; 11] = [';', '&', '|', '>', '<', '`', '$', '(', ')', '\n', '\r'];
    command.chars().any(|ch| FORBIDDEN.contains(&ch))
}

fn parse_allowlisted_diagnostic(raw: &str) -> Option<(String, Vec<String>)> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || contains_shell_metacharacters(trimmed) {
        return None;
    }

    let parts: Vec<&str> = trimmed.split_whitespace().collect();
    match parts.as_slice() {
        ["uname", "-a"] => Some(("uname".into(), vec!["-a".into()])),
        ["systemctl", "--failed"] => Some(("systemctl".into(), vec!["--failed".into()])),
        ["systemctl", "--failed", "--no-pager"] => Some((
            "systemctl".into(),
            vec!["--failed".into(), "--no-pager".into()],
        )),
        ["journalctl", "-n", n, "--no-pager"]
            if n.parse::<u16>().is_ok_and(|val| val > 0 && val <= 50) =>
        {
            Some((
                "journalctl".into(),
                vec!["-n".into(), (*n).into(), "--no-pager".into()],
            ))
        }
        ["pacman", "-Qs"] => Some(("pacman".into(), vec!["-Qs".into()])),
        ["pacman", "-Qs", pkg]
            if pkg
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '+')) =>
        {
            Some(("pacman".into(), vec!["-Qs".into(), (*pkg).into()]))
        }
        ["ip", "-br", "a"] | ["ip", "-br", "addr"] => {
            Some(("ip".into(), vec!["-br".into(), "a".into()]))
        }
        ["df", "-h"] => Some(("df".into(), vec!["-h".into()])),
        ["free", "-h"] => Some(("free".into(), vec!["-h".into()])),
        ["git", "status"] => Some(("git".into(), vec!["status".into()])),
        ["git", "diff"] => Some(("git".into(), vec!["diff".into()])),
        ["git", "diff", "--stat"] => Some(("git".into(), vec!["diff".into(), "--stat".into()])),
        _ => None,
    }
}

async fn run_diagnostic_cmd_tool(raw_command: &str) -> Value {
    let Some((program, args)) = parse_allowlisted_diagnostic(raw_command) else {
        return json!({
            "error": "Command is not in the read-only diagnostic allowlist. Use 'propose_shell_command' to request human approval."
        });
    };

    let output = match timeout(
        DIAGNOSTIC_TIMEOUT,
        Command::new(&program).args(&args).output(),
    )
    .await
    {
        Ok(Ok(output)) => output,
        Ok(Err(err)) => {
            return json!({ "error": format!("Failed to execute '{program}': {err}") });
        }
        Err(_) => {
            return json!({ "error": "Diagnostic command timed out." });
        }
    };

    json!({
        "command": raw_command.trim(),
        "exitCode": output.status.code().unwrap_or(-1),
        "stdout": String::from_utf8_lossy(&output.stdout),
        "stderr": String::from_utf8_lossy(&output.stderr),
    })
}

#[must_use]
pub fn evaluate_command_risk(command: &str) -> &'static str {
    let lower = format!(" {} ", command.to_lowercase());
    let high_risk_tokens = [
        " sudo ",
        " rm ",
        " rm\t",
        " dd ",
        " mkfs",
        " chmod -r",
        " chown -r",
        " fdisk ",
        " parted ",
        " wipefs ",
        " reboot",
        " shutdown",
        " poweroff",
        " systemctl stop ",
        " systemctl disable ",
        " kill -9 ",
        ">/dev/",
        "> /dev/",
        "| sh",
        "| bash",
    ];

    if high_risk_tokens
        .iter()
        .any(|token| lower.contains(token))
        || lower.trim_start().starts_with("sudo ")
        || lower.trim_start().starts_with("rm ")
    {
        "high"
    } else {
        "moderate"
    }
}

pub async fn dispatch_tool_call(name: &str, args: &Value) -> ToolDispatchOutcome {
    match name {
        "read_local_file" => {
            let path = args
                .get("path")
                .and_then(Value::as_str)
                .unwrap_or_default();
            ToolDispatchOutcome::Result(read_local_file_tool(path).await)
        }
        "list_directory" => {
            let path = args
                .get("path")
                .and_then(Value::as_str)
                .unwrap_or_default();
            ToolDispatchOutcome::Result(list_directory_tool(path).await)
        }
        "run_diagnostic_cmd" => {
            let command = args
                .get("command")
                .and_then(Value::as_str)
                .unwrap_or_default();
            ToolDispatchOutcome::Result(run_diagnostic_cmd_tool(command).await)
        }
        "propose_shell_command" => {
            let command = args
                .get("command")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .trim()
                .to_string();
            let explanation = args
                .get("explanation")
                .and_then(Value::as_str)
                .unwrap_or("Command requires explicit user confirmation before execution.")
                .trim()
                .to_string();

            if command.is_empty() {
                return ToolDispatchOutcome::Result(json!({
                    "error": "Proposed command cannot be empty."
                }));
            }

            let risk_level = evaluate_command_risk(&command).to_string();
            ToolDispatchOutcome::ProposedCommand(ProposedCommand {
                command,
                explanation,
                risk_level,
            })
        }
        _ => ToolDispatchOutcome::Result(json!({
            "error": format!("Unknown tool '{name}'.")
        })),
    }
}

#[tauri::command]
pub async fn execute_approved_command(command: String) -> Result<CommandOutput, AppError> {
    let trimmed = command.trim().to_string();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput(
            "Approved command cannot be empty.".to_string(),
        ));
    }

    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = Command::new("cmd");
        c.args(["/C", &trimmed]);
        c
    };

    #[cfg(not(target_os = "windows"))]
    let mut cmd = {
        let mut c = Command::new("sh");
        c.args(["-c", &trimmed]);
        c
    };

    let output = timeout(APPROVED_CMD_TIMEOUT, cmd.output())
        .await
        .map_err(|_| {
            AppError::ToolError(format!(
                "Approved command timed out after {}s.",
                APPROVED_CMD_TIMEOUT.as_secs()
            ))
        })?
        .map_err(|err| AppError::ToolError(format!("Failed to run command: {err}")))?;

    Ok(CommandOutput {
        command: trimmed,
        stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        exit_code: output.status.code().unwrap_or(-1),
    })
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::is_sensitive_path;

    #[test]
    fn is_sensitive_path_blocks_unix_credential_paths() {
        let blocked = [
            "/home/user/.ssh/id_rsa",
            "/home/user/.gnupg/secring.gpg",
            "/home/user/.aws/credentials",
            "/home/user/.kube/config",
            "/etc/shadow",
            "/etc/gshadow",
            "/etc/sudoers",
            "/etc/sudoers.d/wheel",
            "/home/user/.config/zenith-apex/settings.json",
        ];

        for raw in blocked {
            assert!(
                is_sensitive_path(Path::new(raw)),
                "expected '{raw}' to be blocked"
            );
        }
    }

    #[test]
    fn is_sensitive_path_blocks_relative_windows_sep_and_case_variants() {
        let blocked = [
            ".ssh/id_ed25519",
            ".ssh\\id_rsa",
            ".gnupg/pubring.kbx",
            "creds/.aws/config",
            ".kube/config",
            "zenith-apex/settings.json",
            "zenith-apex\\settings.json",
            "/HOME/USER/.SSH/ID_RSA",
            "subdir\\.ENV",
        ];

        for raw in blocked {
            assert!(
                is_sensitive_path(Path::new(raw)),
                "expected '{raw}' to be blocked"
            );
        }
    }

    #[test]
    fn is_sensitive_path_env_rules_and_allows_safe_files() {
        assert!(is_sensitive_path(Path::new("/app/.env")));
        assert!(is_sensitive_path(Path::new(".env")));
        assert!(is_sensitive_path(Path::new("/app/.env.local")));
        assert!(is_sensitive_path(Path::new("/app/.ENV.prod")));

        assert!(!is_sensitive_path(Path::new("/app/.env.example")));
        assert!(!is_sensitive_path(Path::new(".env.example")));
        assert!(!is_sensitive_path(Path::new("/home/user/project/src/main.rs")));
        assert!(!is_sensitive_path(Path::new("README.md")));
    }

    #[test]
    fn is_sensitive_path_blocks_envrc_trailing_backslash_nested_env_zenith_db_and_double_slashes() {
        let blocked = [
            ".envrc",
            "/home/user/.envrc",
            "project/.envrc",
            ".env\\",
            "foo/.env\\",
            "foo/.env/",
            "foo/.env/secret.txt",
            "foo\\.env\\secret.txt",
            "/etc//shadow",
            "etc/shadow",
            "/etc//gshadow",
            "etc/sudoers",
            "zenith-apex/zenith.db",
            "/home/user/.local/share/zenith-apex/zenith.db",
            "C:\\Users\\test\\AppData\\Roaming\\zenith-apex\\zenith.db",
        ];

        for raw in blocked {
            assert!(
                is_sensitive_path(Path::new(raw)),
                "expected '{raw}' to be blocked"
            );
        }

        // Unrelated db outside zenith-apex or .env.example remain allowed
        assert!(!is_sensitive_path(Path::new("/home/user/project/zenith.db")));
        assert!(!is_sensitive_path(Path::new("/home/user/project/.env.example")));
    }
}
