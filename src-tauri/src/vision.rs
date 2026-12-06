use std::io::ErrorKind;
use std::path::PathBuf;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use serde::{Deserialize, Serialize};
use tokio::process::Command;
use tokio::time::timeout;

use crate::error::AppError;

const CAPTURE_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenAttachment {
    pub mime_type: String,
    pub base64_data: String,
    pub preview_data_url: String,
}

fn temp_capture_path() -> PathBuf {
    std::env::temp_dir().join("zenith-apex-cap.png")
}

#[cfg(target_os = "linux")]
async fn run_linux_region_capture(cap_path: &std::path::Path) -> Result<(), AppError> {
    let cap_str = cap_path.to_string_lossy().to_string();

    let spectacle_attempt = timeout(
        CAPTURE_TIMEOUT,
        Command::new("spectacle")
            .args(["-b", "-n", "-r", "-o", &cap_str])
            .output(),
    )
    .await;

    match spectacle_attempt {
        Ok(Ok(output)) if output.status.success() => return Ok(()),
        Ok(Ok(output)) => {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let detail = if stderr.is_empty() {
                "Region selection cancelled or spectacle failed.".to_string()
            } else {
                stderr
            };
            return Err(AppError::VisionError(detail));
        }
        Ok(Err(err)) if err.kind() == ErrorKind::NotFound => {
            // Fall through to grim + slurp for wlroots / Hyprland compositors.
        }
        Ok(Err(err)) => {
            return Err(AppError::VisionError(format!(
                "Failed to launch spectacle: {err}"
            )));
        }
        Err(_) => {
            return Err(AppError::VisionError(
                "Screen region capture timed out.".to_string(),
            ));
        }
    }

    let slurp_output = timeout(CAPTURE_TIMEOUT, Command::new("slurp").output())
        .await
        .map_err(|_| AppError::VisionError("Region selection timed out.".to_string()))?
        .map_err(|err| {
            if err.kind() == ErrorKind::NotFound {
                AppError::VisionError(
                    "Neither 'spectacle' nor 'slurp'/'grim' was found in PATH.".to_string(),
                )
            } else {
                AppError::VisionError(format!("Failed to launch slurp: {err}"))
            }
        })?;

    if !slurp_output.status.success() {
        return Err(AppError::VisionError(
            "Screen region selection cancelled.".to_string(),
        ));
    }

    let geometry = String::from_utf8_lossy(&slurp_output.stdout)
        .trim()
        .to_string();
    if geometry.is_empty() {
        return Err(AppError::VisionError(
            "Empty region returned by slurp.".to_string(),
        ));
    }

    let grim_output = timeout(
        CAPTURE_TIMEOUT,
        Command::new("grim")
            .args(["-g", &geometry, &cap_str])
            .output(),
    )
    .await
    .map_err(|_| AppError::VisionError("grim capture timed out.".to_string()))?
    .map_err(|err| AppError::VisionError(format!("Failed to launch grim: {err}")))?;

    if !grim_output.status.success() {
        let stderr = String::from_utf8_lossy(&grim_output.stderr).trim().to_string();
        return Err(AppError::VisionError(if stderr.is_empty() {
            "grim failed to capture selected region.".to_string()
        } else {
            stderr
        }));
    }

    Ok(())
}

#[cfg(not(target_os = "linux"))]
async fn run_linux_region_capture(_cap_path: &std::path::Path) -> Result<(), AppError> {
    Err(AppError::VisionError(
        "Region capture currently requires Linux Wayland (spectacle or grim + slurp).".to_string(),
    ))
}

#[tauri::command]
pub async fn capture_screen_region() -> Result<ScreenAttachment, AppError> {
    let cap_path = temp_capture_path();
    let _ = tokio::fs::remove_file(&cap_path).await;

    let capture_result = run_linux_region_capture(&cap_path).await;
    if let Err(err) = capture_result {
        let _ = tokio::fs::remove_file(&cap_path).await;
        return Err(err);
    }

    let bytes = tokio::fs::read(&cap_path).await.map_err(|err| {
        AppError::VisionError(format!(
            "Captured screenshot could not be read from temporary file: {err}"
        ))
    });
    let _ = tokio::fs::remove_file(&cap_path).await;

    let bytes = bytes?;
    if bytes.is_empty() {
        return Err(AppError::VisionError(
            "Captured screenshot file was empty.".to_string(),
        ));
    }

    let base64_data = BASE64_STANDARD.encode(&bytes);
    let preview_data_url = format!("data:image/png;base64,{base64_data}");

    Ok(ScreenAttachment {
        mime_type: "image/png".to_string(),
        base64_data,
        preview_data_url,
    })
}
