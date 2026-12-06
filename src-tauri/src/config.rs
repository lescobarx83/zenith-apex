use std::env;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::RwLock;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::error::AppError;
use crate::memory::MemoryStore;

pub const DEFAULT_MODEL: &str = "gemini-4-hydrogen";
pub const DEFAULT_TIMEOUT_SECS: u64 = 30;
pub const DEFAULT_CLIPBOARD_BIN: &str = "wl-paste";
pub const DEFAULT_ISLAND_STYLE: &str = "island";
pub const DEFAULT_THEME_MODE: &str = "system";
pub const DEFAULT_ACCENT_COLOR: &str = "violet";
pub const DEFAULT_FONT_FAMILY: &str = "sans";
pub const DEFAULT_FONT_SIZE: &str = "md";
pub const DEFAULT_MASCOT_STYLE: &str = "bot";
pub const DEFAULT_GLASS_OPACITY: u8 = 90;

pub const AVAILABLE_MODELS: [&str; 3] = [
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "gemini-3.5-flash-lite",
];

const fn default_true() -> bool {
    true
}

const fn default_false() -> bool {
    false
}

const fn default_glass_opacity() -> u8 {
    DEFAULT_GLASS_OPACITY
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UserSettings {
    #[serde(default = "default_true")]
    pub run_in_background: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timeout_secs: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clipboard_bin: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub api_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub island_style: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub theme_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accent_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_family: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_size: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mascot_style: Option<String>,
    #[serde(default = "default_glass_opacity")]
    pub glass_opacity: u8,
    #[serde(default = "default_true")]
    pub show_aura: bool,
    #[serde(default = "default_true")]
    pub collapse_on_blur: bool,
    #[serde(default = "default_false")]
    pub default_web_search: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_system_prompt: Option<String>,
}

impl Default for UserSettings {
    fn default() -> Self {
        Self {
            run_in_background: true,
            default_model: None,
            timeout_secs: None,
            clipboard_bin: None,
            api_key: None,
            island_style: None,
            theme_mode: None,
            accent_color: None,
            font_family: None,
            font_size: None,
            mascot_style: None,
            glass_opacity: DEFAULT_GLASS_OPACITY,
            show_aura: true,
            collapse_on_blur: true,
            default_web_search: false,
            custom_system_prompt: None,
        }
    }
}

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub api_key: Option<String>,
    pub env_api_key: Option<String>,
    pub default_model: String,
    pub timeout_secs: u64,
    pub clipboard_bin: String,
    pub run_in_background: bool,
    pub island_style: String,
    pub theme_mode: String,
    pub accent_color: String,
    pub font_family: String,
    pub font_size: String,
    pub mascot_style: String,
    pub glass_opacity: u8,
    pub show_aura: bool,
    pub collapse_on_blur: bool,
    pub default_web_search: bool,
    pub custom_system_prompt: Option<String>,
    pub user_settings: UserSettings,
}

impl AppConfig {
    #[must_use]
    pub fn load() -> Self {
        let env_api_key = env::var("GEMINI_API_KEY")
            .ok()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());

        let env_model = env::var("ZENITH_MODEL")
            .ok()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| DEFAULT_MODEL.to_string());

        let env_timeout = env::var("ZENITH_TIMEOUT_SECS")
            .ok()
            .and_then(|value| value.trim().parse::<u64>().ok())
            .filter(|&secs| secs > 0)
            .unwrap_or(DEFAULT_TIMEOUT_SECS);

        let env_clipboard = env::var("ZENITH_CLIPBOARD_BIN")
            .ok()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| DEFAULT_CLIPBOARD_BIN.to_string());

        let user_settings = load_user_settings().unwrap_or_default();

        let api_key = user_settings
            .api_key
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .or_else(|| env_api_key.clone());

        let default_model = user_settings
            .default_model
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .unwrap_or(env_model);

        let timeout_secs = user_settings
            .timeout_secs
            .filter(|&secs| secs > 0)
            .unwrap_or(env_timeout);

        let clipboard_bin = user_settings
            .clipboard_bin
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .unwrap_or(env_clipboard);

        let island_style = match user_settings.island_style.as_deref() {
            Some("notch") => "notch".to_string(),
            _ => DEFAULT_ISLAND_STYLE.to_string(),
        };

        let theme_mode = match user_settings.theme_mode.as_deref() {
            Some("dark") => "dark".to_string(),
            Some("light") => "light".to_string(),
            _ => DEFAULT_THEME_MODE.to_string(),
        };

        let accent_color = match user_settings.accent_color.as_deref() {
            Some("cyan" | "emerald" | "rose" | "amber" | "mono") => user_settings
                .accent_color
                .clone()
                .unwrap_or_else(|| DEFAULT_ACCENT_COLOR.to_string()),
            _ => DEFAULT_ACCENT_COLOR.to_string(),
        };

        let font_family = match user_settings.font_family.as_deref() {
            Some("mono" | "rounded" | "system") => user_settings
                .font_family
                .clone()
                .unwrap_or_else(|| DEFAULT_FONT_FAMILY.to_string()),
            _ => DEFAULT_FONT_FAMILY.to_string(),
        };

        let font_size = match user_settings.font_size.as_deref() {
            Some("sm" | "lg") => user_settings
                .font_size
                .clone()
                .unwrap_or_else(|| DEFAULT_FONT_SIZE.to_string()),
            _ => DEFAULT_FONT_SIZE.to_string(),
        };

        let mascot_style = match user_settings.mascot_style.as_deref() {
            Some("cat" | "ghost" | "orb") => user_settings
                .mascot_style
                .clone()
                .unwrap_or_else(|| DEFAULT_MASCOT_STYLE.to_string()),
            _ => DEFAULT_MASCOT_STYLE.to_string(),
        };

        let glass_opacity = user_settings.glass_opacity.clamp(70, 100);

        let custom_system_prompt = user_settings
            .custom_system_prompt
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);

        Self {
            api_key,
            env_api_key,
            default_model,
            timeout_secs,
            clipboard_bin,
            run_in_background: user_settings.run_in_background,
            island_style,
            theme_mode,
            accent_color,
            font_family,
            font_size,
            mascot_style,
            glass_opacity,
            show_aura: user_settings.show_aura,
            collapse_on_blur: user_settings.collapse_on_blur,
            default_web_search: user_settings.default_web_search,
            custom_system_prompt,
            user_settings,
        }
    }
}

fn settings_file_path() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let base_dir = env::var_os("APPDATA").map(PathBuf::from);

    #[cfg(not(target_os = "windows"))]
    let base_dir = env::var_os("XDG_CONFIG_HOME")
        .filter(|path| !path.is_empty())
        .map(PathBuf::from)
        .or_else(|| env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")));

    base_dir.map(|dir| dir.join("zenith-apex").join("settings.json"))
}

fn load_user_settings() -> Option<UserSettings> {
    let path = settings_file_path()?;
    load_user_settings_from_path(&path)
}

pub(crate) fn load_user_settings_from_path(path: &Path) -> Option<UserSettings> {
    let contents = fs::read_to_string(path).ok()?;
    serde_json::from_str::<UserSettings>(&contents).ok()
}

static SETTINGS_TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

pub(crate) fn persist_user_settings_to_path(
    path: &Path,
    settings: &UserSettings,
) -> Result<(), AppError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| {
            AppError::InvalidInput(format!("Failed to create settings directory: {err}"))
        })?;
    }

    let serialized = serde_json::to_string_pretty(settings)
        .map_err(|err| AppError::InvalidInput(format!("Failed to serialize settings: {err}")))?;

    let parent_dir = path
        .parent()
        .filter(|dir| !dir.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let file_stem = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("settings.json");
    let seq = SETTINGS_TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp_path = parent_dir.join(format!(".{file_stem}.tmp.{}.{seq}", std::process::id()));

    let write_result: Result<(), AppError> = (|| {
        #[cfg(unix)]
        let mut file = {
            use std::os::unix::fs::OpenOptionsExt;
            OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(&tmp_path)
                .map_err(|err| {
                    AppError::InvalidInput(format!("Failed to create settings temp file: {err}"))
                })?
        };

        #[cfg(not(unix))]
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)
            .map_err(|err| {
                AppError::InvalidInput(format!("Failed to create settings temp file: {err}"))
            })?;

        file.write_all(serialized.as_bytes()).map_err(|err| {
            AppError::InvalidInput(format!("Failed to write settings file: {err}"))
        })?;
        file.sync_all().map_err(|err| {
            AppError::InvalidInput(format!("Failed to flush settings file: {err}"))
        })?;
        drop(file);

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let perms = fs::Permissions::from_mode(0o600);
            fs::set_permissions(&tmp_path, perms).map_err(|err| {
                AppError::InvalidInput(format!("Failed to set settings file permissions: {err}"))
            })?;
        }

        fs::rename(&tmp_path, path).map_err(|err| {
            AppError::InvalidInput(format!("Failed to write settings file: {err}"))
        })?;

        Ok(())
    })();

    if write_result.is_err() {
        let _ = fs::remove_file(&tmp_path);
    }

    write_result
}

pub(crate) fn update_config_at_path(
    lock: &RwLock<AppConfig>,
    params: UpdateSettingsParams,
    path: &Path,
) -> Result<AppConfig, AppError> {
    let mut guard = lock.write().expect("config lock poisoned");

    let mut next_settings = guard.user_settings.clone();
    next_settings.run_in_background = params.run_in_background;
    next_settings.default_model = Some(params.default_model.clone());
    next_settings.timeout_secs = Some(params.timeout_secs);
    next_settings.clipboard_bin = Some(params.clipboard_bin.clone());
    next_settings.island_style = Some(params.island_style.clone());
    next_settings.theme_mode = Some(params.theme_mode.clone());
    next_settings.accent_color = Some(params.accent_color.clone());
    next_settings.font_family = Some(params.font_family.clone());
    next_settings.font_size = Some(params.font_size.clone());
    next_settings.mascot_style = Some(params.mascot_style.clone());
    next_settings.glass_opacity = params.glass_opacity;
    next_settings.show_aura = params.show_aura;
    next_settings.collapse_on_blur = params.collapse_on_blur;
    next_settings.default_web_search = params.default_web_search;
    next_settings.custom_system_prompt = params.custom_system_prompt.clone();

    if params.clear_api_key {
        next_settings.api_key = None;
    } else if let Some(raw_key) = params.api_key_input {
        let trimmed = raw_key.trim();
        if !trimmed.is_empty() {
            next_settings.api_key = Some(trimmed.to_string());
        }
    }

    persist_user_settings_to_path(path, &next_settings)?;

    guard.run_in_background = params.run_in_background;
    guard.default_model = params.default_model;
    guard.timeout_secs = params.timeout_secs;
    guard.clipboard_bin = params.clipboard_bin;
    guard.island_style = params.island_style;
    guard.theme_mode = params.theme_mode;
    guard.accent_color = params.accent_color;
    guard.font_family = params.font_family;
    guard.font_size = params.font_size;
    guard.mascot_style = params.mascot_style;
    guard.glass_opacity = params.glass_opacity;
    guard.show_aura = params.show_aura;
    guard.collapse_on_blur = params.collapse_on_blur;
    guard.default_web_search = params.default_web_search;
    guard.custom_system_prompt = params.custom_system_prompt;
    guard.api_key = next_settings
        .api_key
        .clone()
        .or_else(|| guard.env_api_key.clone());
    guard.user_settings = next_settings;

    Ok(guard.clone())
}

pub struct AppState {
    pub client: reqwest::Client,
    pub memory: MemoryStore,
    config: RwLock<AppConfig>,
}

pub struct UpdateSettingsParams {
    pub run_in_background: bool,
    pub default_model: String,
    pub timeout_secs: u64,
    pub clipboard_bin: String,
    pub island_style: String,
    pub theme_mode: String,
    pub accent_color: String,
    pub font_family: String,
    pub font_size: String,
    pub mascot_style: String,
    pub glass_opacity: u8,
    pub show_aura: bool,
    pub collapse_on_blur: bool,
    pub default_web_search: bool,
    pub custom_system_prompt: Option<String>,
    pub api_key_input: Option<String>,
    pub clear_api_key: bool,
}

impl AppState {
    pub fn new(config: AppConfig, memory: MemoryStore) -> Result<Self, AppError> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(config.timeout_secs))
            .user_agent(concat!("zenith-apex/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|err| AppError::NetworkError(format!("Failed to initialize HTTP client: {err}")))?;

        Ok(Self {
            client,
            memory,
            config: RwLock::new(config),
        })
    }

    pub fn snapshot_config(&self) -> AppConfig {
        self.config
            .read()
            .expect("config lock poisoned")
            .clone()
    }

    pub fn update_settings(&self, params: UpdateSettingsParams) -> Result<AppConfig, AppError> {
        let path = settings_file_path().ok_or_else(|| {
            AppError::InvalidInput("Unable to resolve user configuration directory.".to_string())
        })?;
        update_config_at_path(&self.config, params, &path)
    }
}

#[cfg(test)]
impl AppConfig {
    pub(crate) fn default_for_test() -> Self {
        Self {
            api_key: None,
            env_api_key: None,
            default_model: DEFAULT_MODEL.to_string(),
            timeout_secs: DEFAULT_TIMEOUT_SECS,
            clipboard_bin: DEFAULT_CLIPBOARD_BIN.to_string(),
            run_in_background: true,
            island_style: DEFAULT_ISLAND_STYLE.to_string(),
            theme_mode: DEFAULT_THEME_MODE.to_string(),
            accent_color: DEFAULT_ACCENT_COLOR.to_string(),
            font_family: DEFAULT_FONT_FAMILY.to_string(),
            font_size: DEFAULT_FONT_SIZE.to_string(),
            mascot_style: DEFAULT_MASCOT_STYLE.to_string(),
            glass_opacity: DEFAULT_GLASS_OPACITY,
            show_aura: true,
            collapse_on_blur: true,
            default_web_search: false,
            custom_system_prompt: None,
            user_settings: UserSettings::default(),
        }
    }
}

#[cfg(test)]
mod tests {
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
                "zenith_apex_config_test_{prefix}_{}_{}",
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

    fn sample_params() -> UpdateSettingsParams {
        UpdateSettingsParams {
            run_in_background: false,
            default_model: "gemini-3.8-flash".to_string(),
            timeout_secs: 45,
            clipboard_bin: "xclip".to_string(),
            island_style: "notch".to_string(),
            theme_mode: "dark".to_string(),
            accent_color: "cyan".to_string(),
            font_family: "mono".to_string(),
            font_size: "lg".to_string(),
            mascot_style: "cat".to_string(),
            glass_opacity: 82,
            show_aura: false,
            collapse_on_blur: false,
            default_web_search: true,
            custom_system_prompt: Some("Concise answers".to_string()),
            api_key_input: None,
            clear_api_key: false,
        }
    }

    #[test]
    fn user_settings_camel_case_round_trip_and_defaults() {
        let populated = UserSettings {
            run_in_background: false,
            default_model: Some("gemini-3.8-flash".to_string()),
            timeout_secs: Some(60),
            clipboard_bin: Some("xclip".to_string()),
            api_key: Some("secret-key".to_string()),
            island_style: Some("notch".to_string()),
            theme_mode: Some("light".to_string()),
            accent_color: Some("rose".to_string()),
            font_family: Some("rounded".to_string()),
            font_size: Some("sm".to_string()),
            mascot_style: Some("ghost".to_string()),
            glass_opacity: 75,
            show_aura: false,
            collapse_on_blur: false,
            default_web_search: true,
            custom_system_prompt: Some("Be brief".to_string()),
        };

        let json_val: Value =
            serde_json::to_value(&populated).expect("UserSettings should serialize");
        assert_eq!(json_val.get("runInBackground"), Some(&Value::Bool(false)));
        assert_eq!(
            json_val.get("defaultModel"),
            Some(&Value::String("gemini-3.8-flash".to_string()))
        );
        assert_eq!(json_val.get("glassOpacity"), Some(&Value::from(75)));
        assert_eq!(
            json_val.get("customSystemPrompt"),
            Some(&Value::String("Be brief".to_string()))
        );
        assert_eq!(
            json_val.get("apiKey"),
            Some(&Value::String("secret-key".to_string()))
        );

        let serialized = serde_json::to_string(&populated).expect("serialize string");
        let round_tripped: UserSettings =
            serde_json::from_str(&serialized).expect("deserialize round-trip");
        assert_eq!(round_tripped, populated);

        let defaults_val: Value =
            serde_json::to_value(UserSettings::default()).expect("serialize default");
        assert!(defaults_val.get("apiKey").is_none());
        assert!(defaults_val.get("defaultModel").is_none());

        let from_empty: UserSettings = serde_json::from_str("{}").expect("empty object defaults");
        assert!(from_empty.run_in_background);
        assert_eq!(from_empty.glass_opacity, DEFAULT_GLASS_OPACITY);
        assert!(from_empty.show_aura);
        assert!(from_empty.collapse_on_blur);
        assert!(!from_empty.default_web_search);
        assert!(from_empty.api_key.is_none());
    }

    #[test]
    fn persist_and_load_round_trip_and_permissions() {
        let dir = TempTestDir::new("persist");
        let settings_path = dir.path.join("nested").join("settings.json");

        let settings = UserSettings {
            api_key: Some("super-secret".to_string()),
            accent_color: Some("emerald".to_string()),
            glass_opacity: 88,
            ..UserSettings::default()
        };

        persist_user_settings_to_path(&settings_path, &settings)
            .expect("persist_user_settings_to_path should succeed");

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&settings_path)
                .expect("metadata")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600, "settings.json must have 0o600 permissions");
        }

        let loaded = load_user_settings_from_path(&settings_path)
            .expect("load_user_settings_from_path should load saved file");
        assert_eq!(loaded, settings);

        assert!(load_user_settings_from_path(&dir.path.join("missing.json")).is_none());

        let bad_json = dir.path.join("bad.json");
        fs::write(&bad_json, "{ not valid json").expect("write bad json");
        assert!(load_user_settings_from_path(&bad_json).is_none());
    }

    #[test]
    fn update_config_at_path_updates_rwlock_and_handles_api_key_lifecycle() {
        let dir = TempTestDir::new("rwlock_update");
        let settings_path = dir.path.join("settings.json");

        let mut initial = AppConfig::default_for_test();
        initial.env_api_key = Some("env-key".to_string());
        initial.api_key = Some("env-key".to_string());
        let lock = RwLock::new(initial);

        // 1. Set explicit API key (trimmed)
        let mut p1 = sample_params();
        p1.api_key_input = Some("  user-key-123  ".to_string());
        let u1 = update_config_at_path(&lock, p1, &settings_path).expect("first update");
        assert_eq!(u1.api_key.as_deref(), Some("user-key-123"));
        assert_eq!(u1.user_settings.api_key.as_deref(), Some("user-key-123"));
        assert_eq!(u1.accent_color, "cyan");
        assert_eq!(u1.glass_opacity, 82);

        let disk = load_user_settings_from_path(&settings_path).expect("reload disk");
        assert_eq!(disk.api_key.as_deref(), Some("user-key-123"));

        // 2. Whitespace-only API key preserves existing stored key
        let mut p2 = sample_params();
        p2.api_key_input = Some("   \t  ".to_string());
        let u2 = update_config_at_path(&lock, p2, &settings_path).expect("whitespace update");
        assert_eq!(u2.api_key.as_deref(), Some("user-key-123"));
        assert_eq!(u2.user_settings.api_key.as_deref(), Some("user-key-123"));

        // 3. clear_api_key clears stored key and falls back to env_api_key
        let mut p3 = sample_params();
        p3.clear_api_key = true;
        p3.api_key_input = Some("ignored-because-clear".to_string());
        let u3 = update_config_at_path(&lock, p3, &settings_path).expect("clear with env");
        assert_eq!(u3.user_settings.api_key, None);
        assert_eq!(u3.api_key.as_deref(), Some("env-key"));

        // 4. clear_api_key without env_api_key leaves api_key as None
        let lock_no_env = RwLock::new(AppConfig::default_for_test());
        let mut p4 = sample_params();
        p4.clear_api_key = true;
        let u4 = update_config_at_path(&lock_no_env, p4, &settings_path).expect("clear no env");
        assert_eq!(u4.api_key, None);
        assert_eq!(u4.user_settings.api_key, None);
    }

    #[test]
    fn update_config_at_path_preserves_state_on_persist_failure() {
        let dir = TempTestDir::new("atomic_err");
        let blocker_file = dir.path.join("not-a-dir");
        fs::write(&blocker_file, "blocker").expect("create blocker file");
        let impossible_path = blocker_file.join("settings.json");

        let mut initial = AppConfig::default_for_test();
        initial.accent_color = "violet".to_string();
        initial.glass_opacity = 90;
        initial.api_key = Some("keep-me".to_string());
        let lock = RwLock::new(initial);

        let mut params = sample_params();
        params.accent_color = "rose".to_string();
        params.glass_opacity = 72;
        params.clear_api_key = true;

        let err = update_config_at_path(&lock, params, &impossible_path)
            .expect_err("persisting under a regular file must fail");
        assert_eq!(err.code(), "INVALID_INPUT");

        let guard = lock.read().expect("read lock");
        assert_eq!(guard.accent_color, "violet");
        assert_eq!(guard.glass_opacity, 90);
        assert_eq!(guard.api_key.as_deref(), Some("keep-me"));
    }

    #[cfg(unix)]
    #[test]
    fn persist_atomically_replaces_existing_file_with_0o600_and_leaves_no_tmp() {
        use std::os::unix::fs::PermissionsExt;

        let dir = TempTestDir::new("atomic_perm");
        let settings_path = dir.path.join("settings.json");
        fs::write(&settings_path, "{}").expect("seed existing file");
        fs::set_permissions(&settings_path, fs::Permissions::from_mode(0o644))
            .expect("set initial 0o644 permissions");

        let settings = UserSettings {
            api_key: Some("atomic-secret".to_string()),
            ..UserSettings::default()
        };

        persist_user_settings_to_path(&settings_path, &settings)
            .expect("atomic overwrite should succeed");

        let mode = fs::metadata(&settings_path)
            .expect("metadata")
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(mode, 0o600);

        let entries: Vec<String> = fs::read_dir(&dir.path)
            .expect("read_dir")
            .map(|e| e.expect("entry").file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(entries, vec!["settings.json".to_string()]);
    }
}
