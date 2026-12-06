use std::io::ErrorKind;
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use tauri::State;
use tokio::io::AsyncReadExt;
use tokio::process::Command;
use tokio::time::timeout;

use crate::config::AppState;
use crate::error::AppError;

const CLIPBOARD_READ_TIMEOUT: Duration = Duration::from_secs(2);

/// Reads the current system clipboard text asynchronously.
///
/// Returns `Ok(None)` when the clipboard is empty, contains non-text data,
/// or times out, while returning `Err(AppError::ClipboardUnavailable)` when
/// the configured clipboard executable cannot be found.
pub async fn read_system_clipboard(bin: &str) -> Result<Option<String>, AppError> {
    read_system_clipboard_with_timeout(bin, CLIPBOARD_READ_TIMEOUT).await
}

pub(crate) async fn read_system_clipboard_with_timeout(
    bin: &str,
    read_timeout: Duration,
) -> Result<Option<String>, AppError> {
    let mut command = build_clipboard_command(bin);
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());

    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(err) if err.kind() == ErrorKind::NotFound => {
            return Err(AppError::ClipboardUnavailable(format!(
                "Executable '{bin}' not found in PATH. Install wl-clipboard or configure ZENITH_CLIPBOARD_BIN."
            )));
        }
        Err(err) => {
            return Err(AppError::ClipboardUnavailable(format!(
                "Failed to execute '{bin}': {err}"
            )));
        }
    };

    let mut stdout = child.stdout.take();
    let mut stdout_bytes = Vec::new();

    let wait_result = timeout(read_timeout, async {
        if let Some(ref mut pipe) = stdout {
            pipe.read_to_end(&mut stdout_bytes).await?;
        }
        child.wait().await
    })
    .await;

    let status = match wait_result {
        Ok(Ok(status)) => status,
        Ok(Err(err)) => {
            let _ = child.kill().await;
            return Err(AppError::ClipboardUnavailable(format!(
                "Failed to execute '{bin}': {err}"
            )));
        }
        Err(_) => {
            let _ = child.kill().await;
            return Ok(None);
        }
    };

    if !status.success() {
        return Ok(None);
    }

    let text = String::from_utf8_lossy(&stdout_bytes).trim().to_string();
    if text.is_empty() {
        return Ok(None);
    }

    Ok(Some(text))
}

#[tauri::command]
pub async fn preview_clipboard(state: State<'_, AppState>) -> Result<Option<String>, AppError> {
    let bin = state.snapshot_config().clipboard_bin;
    read_system_clipboard(&bin).await
}

#[cfg(target_os = "windows")]
fn build_clipboard_command(_bin: &str) -> Command {
    let mut command = Command::new("powershell");
    command.kill_on_drop(true);
    command.args(["-NoProfile", "-NonInteractive", "-Command", "Get-Clipboard -Raw"]);
    command
}

#[cfg(not(target_os = "windows"))]
fn build_clipboard_command(bin: &str) -> Command {
    let binary_name = Path::new(bin)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(bin);

    let mut command = Command::new(bin);
    command.kill_on_drop(true);
    match binary_name {
        "wl-paste" => {
            command.arg("--no-newline");
        }
        "xclip" => {
            command.args(["-o", "-selection", "clipboard"]);
        }
        "xsel" => {
            command.args(["--clipboard", "--output"]);
        }
        _ => {}
    }

    command
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::Duration;

    use super::*;

    static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

    struct TempTestDir {
        path: PathBuf,
    }

    impl TempTestDir {
        fn new(prefix: &str) -> Self {
            let id = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "zenith_apex_clipboard_test_{prefix}_{}_{}",
                std::process::id(),
                id
            ));
            fs::create_dir_all(&path).expect("failed to create temp test dir");
            Self { path }
        }
    }

    impl Drop for TempTestDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn build_clipboard_command_flags_match_known_bins() {
        let wl = build_clipboard_command("wl-paste");
        let wl_args: Vec<&str> = wl
            .as_std()
            .get_args()
            .map(|a| a.to_str().unwrap_or_default())
            .collect();
        assert_eq!(wl_args, vec!["--no-newline"]);

        let xclip = build_clipboard_command("/usr/bin/xclip");
        let xclip_args: Vec<&str> = xclip
            .as_std()
            .get_args()
            .map(|a| a.to_str().unwrap_or_default())
            .collect();
        assert_eq!(xclip_args, vec!["-o", "-selection", "clipboard"]);

        let xsel = build_clipboard_command("xsel");
        let xsel_args: Vec<&str> = xsel
            .as_std()
            .get_args()
            .map(|a| a.to_str().unwrap_or_default())
            .collect();
        assert_eq!(xsel_args, vec!["--clipboard", "--output"]);

        let custom = build_clipboard_command("/tmp/custom-clip.sh");
        assert_eq!(custom.as_std().get_args().count(), 0);
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn missing_executable_returns_clipboard_unavailable() {
        let err = tauri::async_runtime::block_on(read_system_clipboard(
            "/nonexistent/zenith-missing-clipboard-bin",
        ))
        .expect_err("missing binary must return ClipboardUnavailable");
        assert_eq!(err.code(), "CLIPBOARD_UNAVAILABLE");
    }

    #[cfg(unix)]
    fn write_executable_script(path: &Path, body: &str) {
        use std::io::Write;
        use std::os::unix::fs::PermissionsExt;

        let mut file = fs::File::create(path).expect("create script");
        file.write_all(body.as_bytes()).expect("write script");
        file.sync_all().expect("sync script");
        drop(file);

        let perms = fs::Permissions::from_mode(0o755);
        fs::set_permissions(path, perms).expect("chmod 0755 script");
    }

    #[cfg(unix)]
    #[test]
    fn mock_script_returns_trimmed_clipboard_text() {
        let dir = TempTestDir::new("ok");
        let script = dir.path.join("mock_clip.sh");
        write_executable_script(&script, "#!/bin/sh\nprintf '  hello zenith  \\n'\n");

        let result = tauri::async_runtime::block_on(read_system_clipboard(
            script.to_str().expect("utf8 path"),
        ))
        .expect("script execution should succeed");

        assert_eq!(result, Some("hello zenith".to_string()));
    }

    #[cfg(unix)]
    #[test]
    fn mock_script_empty_or_nonzero_returns_none() {
        let dir = TempTestDir::new("empty_nonzero");

        let empty_script = dir.path.join("empty_clip.sh");
        write_executable_script(&empty_script, "#!/bin/sh\nprintf '   \\n'\n");
        let empty_res = tauri::async_runtime::block_on(read_system_clipboard(
            empty_script.to_str().expect("utf8 path"),
        ))
        .expect("empty script should return Ok(None)");
        assert_eq!(empty_res, None);

        let fail_script = dir.path.join("fail_clip.sh");
        write_executable_script(&fail_script, "#!/bin/sh\nexit 1\n");
        let fail_res = tauri::async_runtime::block_on(read_system_clipboard(
            fail_script.to_str().expect("utf8 path"),
        ))
        .expect("non-zero exit should return Ok(None)");
        assert_eq!(fail_res, None);
    }

    #[cfg(unix)]
    #[test]
    fn mock_script_timeout_returns_none() {
        let dir = TempTestDir::new("timeout");
        let slow_script = dir.path.join("slow_clip.sh");
        write_executable_script(&slow_script, "#!/bin/sh\nsleep 1\nprintf 'late'\n");

        let result = tauri::async_runtime::block_on(read_system_clipboard_with_timeout(
            slow_script.to_str().expect("utf8 path"),
            Duration::from_millis(50),
        ))
        .expect("timeout should return Ok(None)");

        assert_eq!(result, None);
    }

    #[cfg(unix)]
    #[test]
    fn mock_script_timeout_kills_child_and_returns_none() {
        let dir = TempTestDir::new("timeout_kill");
        let marker = dir.path.join("orphan_marker");
        let slow_script = dir.path.join("slow_marker.sh");
        let body = format!(
            "#!/bin/sh\nsleep 0.5\ntouch '{}'\n",
            marker.to_str().expect("utf8 marker path")
        );
        write_executable_script(&slow_script, &body);

        let result = tauri::async_runtime::block_on(read_system_clipboard_with_timeout(
            slow_script.to_str().expect("utf8 path"),
            Duration::from_millis(50),
        ))
        .expect("timeout should return Ok(None)");

        assert_eq!(result, None);
        std::thread::sleep(Duration::from_millis(600));
        assert!(
            !marker.exists(),
            "timed-out child process must be killed and never create marker file"
        );
    }
}
