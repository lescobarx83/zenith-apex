use std::path::Path;

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use serde::{Deserialize, Serialize};
use tokio::io::AsyncReadExt;

use crate::error::AppError;
use crate::tools::is_sensitive_path;

pub const MAX_IMAGE_BYTES: usize = 8 * 1024 * 1024;
pub const MAX_TEXT_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DroppedFileAttachment {
    #[serde(rename_all = "camelCase")]
    Image {
        file_name: String,
        mime_type: String,
        base64_data: String,
        preview_data_url: String,
    },
    #[serde(rename_all = "camelCase")]
    Text {
        file_name: String,
        path: String,
        content: String,
        truncated: bool,
    },
}

fn image_mime_for_extension(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        _ => None,
    }
}

fn decode_bounded_utf8(bytes: &[u8], max_bytes: usize) -> Result<(String, bool), AppError> {
    if bytes.contains(&0) {
        return Err(AppError::InvalidInput(
            "Binary files are not supported as text attachments.".to_string(),
        ));
    }

    let truncated = bytes.len() > max_bytes;
    let slice = if truncated {
        &bytes[..max_bytes]
    } else {
        bytes
    };

    match std::str::from_utf8(slice) {
        Ok(text) => Ok((text.to_string(), truncated)),
        Err(err) if truncated && err.error_len().is_none() => {
            let valid = std::str::from_utf8(&slice[..err.valid_up_to()]).map_err(|_| {
                AppError::InvalidInput(
                    "File is not valid UTF-8 text and cannot be attached.".to_string(),
                )
            })?;
            Ok((valid.to_string(), true))
        }
        Err(_) => Err(AppError::InvalidInput(
            "File is not valid UTF-8 text and cannot be attached.".to_string(),
        )),
    }
}

#[tauri::command]
pub async fn read_dropped_file(path: String) -> Result<DroppedFileAttachment, AppError> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput(
            "Dropped file path cannot be empty.".to_string(),
        ));
    }

    let raw_path = Path::new(trimmed);
    if is_sensitive_path(raw_path) {
        return Err(AppError::InvalidInput(format!(
            "Access denied to sensitive path '{trimmed}'."
        )));
    }

    let canonical = tokio::fs::canonicalize(raw_path).await.map_err(|err| {
        AppError::InvalidInput(format!("Cannot resolve dropped file '{trimmed}': {err}"))
    })?;

    if is_sensitive_path(&canonical) {
        return Err(AppError::InvalidInput(format!(
            "Access denied to sensitive path '{}'.",
            canonical.display()
        )));
    }

    let meta = tokio::fs::metadata(&canonical).await.map_err(|err| {
        AppError::ToolError(format!("Cannot inspect '{}': {err}", canonical.display()))
    })?;

    if !meta.is_file() {
        return Err(AppError::InvalidInput(format!(
            "Dropped path '{}' is not a regular file.",
            canonical.display()
        )));
    }

    let file_name = canonical
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .ok_or_else(|| {
            AppError::InvalidInput("Dropped file must have a valid UTF-8 file name.".to_string())
        })?
        .to_string();

    if let Some(mime_type) = image_mime_for_extension(&canonical) {
        if meta.len() == 0 {
            return Err(AppError::InvalidInput(format!(
                "Image '{file_name}' is empty."
            )));
        }
        if meta.len() > MAX_IMAGE_BYTES as u64 {
            return Err(AppError::InvalidInput(format!(
                "Image '{file_name}' exceeds the 8 MiB size limit."
            )));
        }

        let file = tokio::fs::File::open(&canonical).await.map_err(|err| {
            AppError::ToolError(format!("Failed to open '{}': {err}", canonical.display()))
        })?;
        let mut bytes = Vec::new();
        file.take((MAX_IMAGE_BYTES + 1) as u64)
            .read_to_end(&mut bytes)
            .await
            .map_err(|err| {
                AppError::ToolError(format!("Failed to read '{}': {err}", canonical.display()))
            })?;

        if bytes.is_empty() {
            return Err(AppError::InvalidInput(format!(
                "Image '{file_name}' is empty."
            )));
        }
        if bytes.len() > MAX_IMAGE_BYTES {
            return Err(AppError::InvalidInput(format!(
                "Image '{file_name}' exceeds the 8 MiB size limit."
            )));
        }

        let base64_data = BASE64_STANDARD.encode(&bytes);
        let preview_data_url = format!("data:{mime_type};base64,{base64_data}");

        Ok(DroppedFileAttachment::Image {
            file_name,
            mime_type: mime_type.to_string(),
            base64_data,
            preview_data_url,
        })
    } else {
        let file = tokio::fs::File::open(&canonical).await.map_err(|err| {
            AppError::ToolError(format!("Failed to open '{}': {err}", canonical.display()))
        })?;
        let mut bytes = Vec::new();
        file.take((MAX_TEXT_BYTES + 1) as u64)
            .read_to_end(&mut bytes)
            .await
            .map_err(|err| {
                AppError::ToolError(format!("Failed to read '{}': {err}", canonical.display()))
            })?;

        let (content, truncated) = decode_bounded_utf8(&bytes, MAX_TEXT_BYTES)?;

        Ok(DroppedFileAttachment::Text {
            file_name,
            path: canonical.to_string_lossy().to_string(),
            content,
            truncated,
        })
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    use serde_json::Value;

    use super::*;

    static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

    struct TempTestDir {
        path: PathBuf,
    }

    impl TempTestDir {
        fn new(prefix: &str) -> Self {
            let id = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "zenith_apex_attachments_test_{prefix}_{}_{}",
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

    #[test]
    fn read_dropped_file_rejects_empty_missing_and_directory() {
        let dir = TempTestDir::new("reject_basic");

        let empty_err = tauri::async_runtime::block_on(read_dropped_file("   ".to_string()))
            .expect_err("empty path should fail");
        assert_eq!(empty_err.code(), "INVALID_INPUT");

        let missing_path = dir.path.join("does-not-exist.txt");
        let missing_err = tauri::async_runtime::block_on(read_dropped_file(
            missing_path.to_string_lossy().to_string(),
        ))
        .expect_err("missing file should fail");
        assert_eq!(missing_err.code(), "INVALID_INPUT");

        let dir_err = tauri::async_runtime::block_on(read_dropped_file(
            dir.path.to_string_lossy().to_string(),
        ))
        .expect_err("directory should fail");
        assert_eq!(dir_err.code(), "INVALID_INPUT");
    }

    #[cfg(unix)]
    #[test]
    fn read_dropped_file_blocks_sensitive_paths_and_symlinks() {
        use std::os::unix::fs::symlink;

        let dir = TempTestDir::new("sensitive_symlink");

        let ssh_dir = dir.path.join(".ssh");
        fs::create_dir_all(&ssh_dir).expect("create .ssh");
        let ssh_key = ssh_dir.join("id_rsa");
        fs::write(&ssh_key, "PRIVATE KEY").expect("write fake key");

        let direct_err = tauri::async_runtime::block_on(read_dropped_file(
            ssh_key.to_string_lossy().to_string(),
        ))
        .expect_err("direct .ssh path must fail");
        assert_eq!(direct_err.code(), "INVALID_INPUT");

        let innocent_link = dir.path.join("notes.txt");
        symlink(&ssh_key, &innocent_link).expect("create symlink to .ssh/id_rsa");
        let symlink_target_err = tauri::async_runtime::block_on(read_dropped_file(
            innocent_link.to_string_lossy().to_string(),
        ))
        .expect_err("symlink pointing to sensitive target must fail");
        assert_eq!(symlink_target_err.code(), "INVALID_INPUT");

        let safe_file = dir.path.join("harmless.txt");
        fs::write(&safe_file, "ok").expect("write safe file");
        let sensitive_named_link = dir.path.join(".env");
        symlink(&safe_file, &sensitive_named_link).expect("create .env symlink");
        let symlink_name_err = tauri::async_runtime::block_on(read_dropped_file(
            sensitive_named_link.to_string_lossy().to_string(),
        ))
        .expect_err("sensitive symlink name must fail");
        assert_eq!(symlink_name_err.code(), "INVALID_INPUT");
    }

    #[test]
    fn read_dropped_file_reads_images_case_insensitive_and_camel_case_json() {
        let dir = TempTestDir::new("images");
        let cases = [
            ("shot.PNG", "image/png"),
            ("photo.jpg", "image/jpeg"),
            ("photo2.JPEG", "image/jpeg"),
            ("anim.webp", "image/webp"),
            ("icon.gif", "image/gif"),
        ];

        for (name, expected_mime) in cases {
            let path = dir.path.join(name);
            let payload = [0x89u8, 0x50, 0x4E, 0x47, 0x00, 0x01];
            fs::write(&path, payload).expect("write image bytes");

            let attachment = tauri::async_runtime::block_on(read_dropped_file(
                path.to_string_lossy().to_string(),
            ))
            .expect("image should be read");

            let expected_b64 = BASE64_STANDARD.encode(payload);
            let expected_url = format!("data:{expected_mime};base64,{expected_b64}");

            match &attachment {
                DroppedFileAttachment::Image {
                    file_name,
                    mime_type,
                    base64_data,
                    preview_data_url,
                } => {
                    assert_eq!(file_name, name);
                    assert_eq!(mime_type, expected_mime);
                    assert_eq!(base64_data, &expected_b64);
                    assert_eq!(preview_data_url, &expected_url);
                }
                DroppedFileAttachment::Text { .. } => panic!("expected Image variant"),
            }

            let json_val: Value =
                serde_json::to_value(&attachment).expect("serialize image attachment");
            assert_eq!(json_val.get("kind").and_then(Value::as_str), Some("image"));
            assert_eq!(json_val.get("fileName").and_then(Value::as_str), Some(name));
            assert_eq!(
                json_val.get("mimeType").and_then(Value::as_str),
                Some(expected_mime)
            );
            assert_eq!(
                json_val.get("base64Data").and_then(Value::as_str),
                Some(expected_b64.as_str())
            );
            assert_eq!(
                json_val.get("previewDataUrl").and_then(Value::as_str),
                Some(expected_url.as_str())
            );
        }
    }

    #[test]
    fn read_dropped_file_rejects_empty_and_oversized_image() {
        let dir = TempTestDir::new("image_limits");

        let empty_img = dir.path.join("empty.png");
        fs::write(&empty_img, b"").expect("write empty png");
        let empty_err = tauri::async_runtime::block_on(read_dropped_file(
            empty_img.to_string_lossy().to_string(),
        ))
        .expect_err("empty image should fail");
        assert_eq!(empty_err.code(), "INVALID_INPUT");

        let big_img = dir.path.join("oversized.png");
        let file = fs::File::create(&big_img).expect("create oversized png");
        file.set_len((MAX_IMAGE_BYTES + 1) as u64)
            .expect("set sparse len");
        drop(file);

        let big_err = tauri::async_runtime::block_on(read_dropped_file(
            big_img.to_string_lossy().to_string(),
        ))
        .expect_err("oversized image should fail");
        assert_eq!(big_err.code(), "INVALID_INPUT");
    }

    #[test]
    fn read_dropped_file_reads_utf8_text_and_camel_case_json() {
        let dir = TempTestDir::new("text_ok");
        let path = dir.path.join("main.rs");
        let body = "fn main() {\n    println!(\"Hola Zenith 🦀\");\n}\n";
        fs::write(&path, body).expect("write rust file");

        let attachment =
            tauri::async_runtime::block_on(read_dropped_file(path.to_string_lossy().to_string()))
                .expect("text file should succeed");

        let canonical_str = fs::canonicalize(&path)
            .expect("canonicalize")
            .to_string_lossy()
            .to_string();

        match &attachment {
            DroppedFileAttachment::Text {
                file_name,
                path: resolved_path,
                content,
                truncated,
            } => {
                assert_eq!(file_name, "main.rs");
                assert_eq!(resolved_path, &canonical_str);
                assert_eq!(content, body);
                assert!(!truncated);
            }
            DroppedFileAttachment::Image { .. } => panic!("expected Text variant"),
        }

        let json_val: Value = serde_json::to_value(&attachment).expect("serialize text attachment");
        assert_eq!(json_val.get("kind").and_then(Value::as_str), Some("text"));
        assert_eq!(
            json_val.get("fileName").and_then(Value::as_str),
            Some("main.rs")
        );
        assert_eq!(
            json_val.get("path").and_then(Value::as_str),
            Some(canonical_str.as_str())
        );
        assert_eq!(json_val.get("content").and_then(Value::as_str), Some(body));
        assert_eq!(
            json_val.get("truncated").and_then(Value::as_bool),
            Some(false)
        );
    }

    #[test]
    fn read_dropped_file_truncates_at_64kib_on_utf8_char_boundary() {
        let dir = TempTestDir::new("text_truncate");
        let path = dir.path.join("large.log");

        // 65_534 ASCII bytes + 4-byte '🦀' (65_538 bytes total, splits across 65_536 boundary)
        let mut payload = "a".repeat(MAX_TEXT_BYTES - 2);
        payload.push('🦀');
        payload.push_str("tail");
        fs::write(&path, &payload).expect("write large utf8 file");

        let attachment =
            tauri::async_runtime::block_on(read_dropped_file(path.to_string_lossy().to_string()))
                .expect("large utf8 file should truncate cleanly");

        match attachment {
            DroppedFileAttachment::Text {
                content, truncated, ..
            } => {
                assert!(truncated);
                assert_eq!(content.len(), MAX_TEXT_BYTES - 2);
                assert!(content.chars().all(|ch| ch == 'a'));
            }
            DroppedFileAttachment::Image { .. } => panic!("expected Text variant"),
        }
    }

    #[test]
    fn read_dropped_file_rejects_nul_binary_and_invalid_utf8() {
        let dir = TempTestDir::new("binary_reject");

        let nul_bin = dir.path.join("app.bin");
        fs::write(&nul_bin, b"ELF\x00header").expect("write nul bin");
        let nul_err = tauri::async_runtime::block_on(read_dropped_file(
            nul_bin.to_string_lossy().to_string(),
        ))
        .expect_err("NUL binary should be rejected");
        assert_eq!(nul_err.code(), "INVALID_INPUT");

        let invalid_utf8 = dir.path.join("bad_utf8.txt");
        fs::write(&invalid_utf8, [0xFFu8, 0xFE, 0xFD]).expect("write invalid utf8");
        let utf8_err = tauri::async_runtime::block_on(read_dropped_file(
            invalid_utf8.to_string_lossy().to_string(),
        ))
        .expect_err("invalid UTF-8 should be rejected");
        assert_eq!(utf8_err.code(), "INVALID_INPUT");
    }

    #[cfg(unix)]
    #[test]
    fn read_dropped_file_blocks_envrc_trailing_backslash_nested_env_and_zenith_db() {
        let dir = TempTestDir::new("extra_sensitive");

        let envrc = dir.path.join(".envrc");
        fs::write(&envrc, "export GEMINI_API_KEY=secret").expect("write .envrc");

        let literal_backslash_env = dir.path.join(".env\\");
        fs::write(&literal_backslash_env, "SECRET=1").expect("write .env\\");

        let nested_env_dir = dir.path.join("foo").join(".env");
        fs::create_dir_all(&nested_env_dir).expect("create foo/.env");
        let nested_env_secret = nested_env_dir.join("secret.txt");
        fs::write(&nested_env_secret, "SECRET=2").expect("write foo/.env/secret.txt");

        let zenith_dir = dir.path.join("zenith-apex");
        fs::create_dir_all(&zenith_dir).expect("create zenith-apex");
        let zenith_db = zenith_dir.join("zenith.db");
        fs::write(&zenith_db, "sqlite placeholder").expect("write zenith.db");

        for blocked in [envrc, literal_backslash_env, nested_env_secret, zenith_db] {
            let err = tauri::async_runtime::block_on(read_dropped_file(
                blocked.to_string_lossy().to_string(),
            ))
            .expect_err("sensitive file must be rejected");
            assert_eq!(err.code(), "INVALID_INPUT");
        }
    }
}
