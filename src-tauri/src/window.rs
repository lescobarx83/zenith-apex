use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Position, Size, State, Window};

use crate::config::{AVAILABLE_MODELS, AppConfig, AppState, UpdateSettingsParams};
use crate::error::AppError;
use crate::gemini::validate_model_id;

pub const COLLAPSED_WIDTH: f64 = 180.0;
pub const COLLAPSED_HEIGHT: f64 = 62.0;
pub const EXPANDED_WIDTH: f64 = 460.0;
pub const EXPANDED_HEIGHT: f64 = 460.0;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStatus {
    pub has_api_key: bool,
    pub default_model: String,
    pub clipboard_bin: String,
    pub timeout_secs: u64,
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
    pub custom_system_prompt: String,
    pub available_models: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSettingsRequest {
    pub run_in_background: bool,
    pub default_model: String,
    pub timeout_secs: u64,
    pub clipboard_bin: String,
    #[serde(default)]
    pub island_style: Option<String>,
    #[serde(default)]
    pub theme_mode: Option<String>,
    #[serde(default)]
    pub accent_color: Option<String>,
    #[serde(default)]
    pub font_family: Option<String>,
    #[serde(default)]
    pub font_size: Option<String>,
    #[serde(default)]
    pub mascot_style: Option<String>,
    #[serde(default)]
    pub glass_opacity: Option<u8>,
    #[serde(default)]
    pub show_aura: Option<bool>,
    #[serde(default)]
    pub collapse_on_blur: Option<bool>,
    #[serde(default)]
    pub default_web_search: Option<bool>,
    #[serde(default)]
    pub custom_system_prompt: Option<String>,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub clear_api_key: bool,
}

impl From<&AppConfig> for RuntimeStatus {
    fn from(config: &AppConfig) -> Self {
        Self {
            has_api_key: config.api_key.is_some(),
            default_model: config.default_model.clone(),
            clipboard_bin: config.clipboard_bin.clone(),
            timeout_secs: config.timeout_secs,
            run_in_background: config.run_in_background,
            island_style: config.island_style.clone(),
            theme_mode: config.theme_mode.clone(),
            accent_color: config.accent_color.clone(),
            font_family: config.font_family.clone(),
            font_size: config.font_size.clone(),
            mascot_style: config.mascot_style.clone(),
            glass_opacity: config.glass_opacity,
            show_aura: config.show_aura,
            collapse_on_blur: config.collapse_on_blur,
            default_web_search: config.default_web_search,
            custom_system_prompt: config.custom_system_prompt.clone().unwrap_or_default(),
            available_models: AVAILABLE_MODELS
                .iter()
                .map(|model| (*model).to_string())
                .collect(),
        }
    }
}

pub fn apply_island_geometry(window: &Window, expanded: bool) -> Result<(), AppError> {
    let (width, height) = if expanded {
        (EXPANDED_WIDTH, EXPANDED_HEIGHT)
    } else {
        (COLLAPSED_WIDTH, COLLAPSED_HEIGHT)
    };

    let size = Size::Logical(LogicalSize::new(width, height));

    window
        .set_min_size(Some(size))
        .map_err(|err| AppError::WindowError(err.to_string()))?;
    window
        .set_max_size(Some(size))
        .map_err(|err| AppError::WindowError(err.to_string()))?;
    window
        .set_size(size)
        .map_err(|err| AppError::WindowError(err.to_string()))?;

    if let Ok(Some(monitor)) = window.current_monitor() {
        let scale = monitor.scale_factor();
        let monitor_logical_width = f64::from(monitor.size().width) / scale;
        let x = ((monitor_logical_width - width) / 2.0).max(0.0);
        let _ = window.set_position(Position::Logical(LogicalPosition::new(x, 0.0)));
    }

    Ok(())
}

#[tauri::command]
pub fn set_island_mode(window: Window, expanded: bool) -> Result<(), AppError> {
    apply_island_geometry(&window, expanded)
}

#[tauri::command]
pub fn get_runtime_status(state: State<'_, AppState>) -> RuntimeStatus {
    let config = state.snapshot_config();
    RuntimeStatus::from(&config)
}

#[tauri::command]
pub fn open_settings_window(app: AppHandle) -> Result<(), AppError> {
    let settings_window = app.get_webview_window("settings").ok_or_else(|| {
        AppError::WindowError("Settings window is not registered.".to_string())
    })?;

    let _ = settings_window.unminimize();
    settings_window
        .show()
        .map_err(|err| AppError::WindowError(err.to_string()))?;
    let _ = settings_window.set_focus();
    Ok(())
}

#[tauri::command]
pub fn minimize_settings_window(app: AppHandle) -> Result<(), AppError> {
    let settings_window = app.get_webview_window("settings").ok_or_else(|| {
        AppError::WindowError("Settings window is not registered.".to_string())
    })?;

    settings_window
        .minimize()
        .map_err(|err| AppError::WindowError(err.to_string()))
}

#[tauri::command]
pub fn close_settings_window(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), AppError> {
    let run_in_background = state.snapshot_config().run_in_background;
    if run_in_background {
        if let Some(settings_window) = app.get_webview_window("settings") {
            settings_window
                .hide()
                .map_err(|err| AppError::WindowError(err.to_string()))?;
        }
    } else {
        app.exit(0);
    }
    Ok(())
}

pub(crate) fn validate_and_normalize_update(
    payload: UpdateSettingsRequest,
    current: &AppConfig,
) -> Result<UpdateSettingsParams, AppError> {
    let model = payload.default_model.trim().to_string();
    validate_model_id(&model)?;

    let clipboard_bin = payload.clipboard_bin.trim().to_string();
    if clipboard_bin.is_empty() {
        return Err(AppError::InvalidInput(
            "Clipboard executable cannot be empty.".to_string(),
        ));
    }

    if payload.timeout_secs == 0 || payload.timeout_secs > 300 {
        return Err(AppError::InvalidInput(
            "Timeout must be between 1 and 300 seconds.".to_string(),
        ));
    }

    let island_style = match payload.island_style.as_deref() {
        Some("notch") => "notch".to_string(),
        Some("island") => "island".to_string(),
        None => current.island_style.clone(),
        Some(other) => {
            return Err(AppError::InvalidInput(format!(
                "Invalid island style: '{other}'"
            )));
        }
    };

    let theme_mode = match payload.theme_mode.as_deref() {
        Some("dark") => "dark".to_string(),
        Some("light") => "light".to_string(),
        Some("system") => "system".to_string(),
        None => current.theme_mode.clone(),
        Some(other) => {
            return Err(AppError::InvalidInput(format!(
                "Invalid theme mode: '{other}'"
            )));
        }
    };

    let accent_color = match payload.accent_color.as_deref() {
        Some(val @ ("violet" | "cyan" | "emerald" | "rose" | "amber" | "mono")) => val.to_string(),
        None => current.accent_color.clone(),
        Some(other) => {
            return Err(AppError::InvalidInput(format!(
                "Invalid accent color: '{other}'"
            )));
        }
    };

    let font_family = match payload.font_family.as_deref() {
        Some(val @ ("sans" | "mono" | "rounded" | "system")) => val.to_string(),
        None => current.font_family.clone(),
        Some(other) => {
            return Err(AppError::InvalidInput(format!(
                "Invalid font family: '{other}'"
            )));
        }
    };

    let font_size = match payload.font_size.as_deref() {
        Some(val @ ("sm" | "md" | "lg")) => val.to_string(),
        None => current.font_size.clone(),
        Some(other) => {
            return Err(AppError::InvalidInput(format!(
                "Invalid font size: '{other}'"
            )));
        }
    };

    let mascot_style = match payload.mascot_style.as_deref() {
        Some(val @ ("bot" | "cat" | "ghost" | "orb")) => val.to_string(),
        None => current.mascot_style.clone(),
        Some(other) => {
            return Err(AppError::InvalidInput(format!(
                "Invalid mascot style: '{other}'"
            )));
        }
    };

    let glass_opacity = payload
        .glass_opacity
        .unwrap_or(current.glass_opacity)
        .clamp(70, 100);

    let custom_system_prompt = payload
        .custom_system_prompt
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);

    Ok(UpdateSettingsParams {
        run_in_background: payload.run_in_background,
        default_model: model,
        timeout_secs: payload.timeout_secs,
        clipboard_bin,
        island_style,
        theme_mode,
        accent_color,
        font_family,
        font_size,
        mascot_style,
        glass_opacity,
        show_aura: payload.show_aura.unwrap_or(current.show_aura),
        collapse_on_blur: payload.collapse_on_blur.unwrap_or(current.collapse_on_blur),
        default_web_search: payload
            .default_web_search
            .unwrap_or(current.default_web_search),
        custom_system_prompt,
        api_key_input: payload.api_key,
        clear_api_key: payload.clear_api_key,
    })
}

#[tauri::command]
pub fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: UpdateSettingsRequest,
) -> Result<RuntimeStatus, AppError> {
    let current = state.snapshot_config();
    let params = validate_and_normalize_update(payload, &current)?;
    let updated = state.update_settings(params)?;

    let status = RuntimeStatus::from(&updated);
    let _ = app.emit("zenith://settings-updated", &status);

    Ok(status)
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;

    fn valid_request() -> UpdateSettingsRequest {
        UpdateSettingsRequest {
            run_in_background: true,
            default_model: "gemini-4-hydrogen".to_string(),
            timeout_secs: 30,
            clipboard_bin: "wl-paste".to_string(),
            island_style: None,
            theme_mode: None,
            accent_color: None,
            font_family: None,
            font_size: None,
            mascot_style: None,
            glass_opacity: None,
            show_aura: None,
            collapse_on_blur: None,
            default_web_search: None,
            custom_system_prompt: None,
            api_key: None,
            clear_api_key: false,
        }
    }

    #[test]
    fn validate_and_normalize_accepts_all_valid_enums_and_clamps_opacity() {
        let mut current = AppConfig::default_for_test();
        current.show_aura = false;
        current.collapse_on_blur = false;
        current.default_web_search = true;

        for island in ["island", "notch"] {
            let mut req = valid_request();
            req.island_style = Some(island.to_string());
            let res = validate_and_normalize_update(req, &current).expect("valid islandStyle");
            assert_eq!(res.island_style, island);
        }

        for theme in ["system", "dark", "light"] {
            let mut req = valid_request();
            req.theme_mode = Some(theme.to_string());
            let res = validate_and_normalize_update(req, &current).expect("valid themeMode");
            assert_eq!(res.theme_mode, theme);
        }

        for accent in ["violet", "cyan", "emerald", "rose", "amber", "mono"] {
            let mut req = valid_request();
            req.accent_color = Some(accent.to_string());
            let res = validate_and_normalize_update(req, &current).expect("valid accentColor");
            assert_eq!(res.accent_color, accent);
        }

        for font in ["sans", "mono", "rounded", "system"] {
            let mut req = valid_request();
            req.font_family = Some(font.to_string());
            let res = validate_and_normalize_update(req, &current).expect("valid fontFamily");
            assert_eq!(res.font_family, font);
        }

        for size in ["sm", "md", "lg"] {
            let mut req = valid_request();
            req.font_size = Some(size.to_string());
            let res = validate_and_normalize_update(req, &current).expect("valid fontSize");
            assert_eq!(res.font_size, size);
        }

        for mascot in ["bot", "cat", "ghost", "orb"] {
            let mut req = valid_request();
            req.mascot_style = Some(mascot.to_string());
            let res = validate_and_normalize_update(req, &current).expect("valid mascotStyle");
            assert_eq!(res.mascot_style, mascot);
        }

        for (raw_opacity, expected) in [
            (None, 90u8),
            (Some(0), 70),
            (Some(69), 70),
            (Some(70), 70),
            (Some(88), 88),
            (Some(100), 100),
            (Some(255), 100),
        ] {
            let mut req = valid_request();
            req.glass_opacity = raw_opacity;
            let res = validate_and_normalize_update(req, &current).expect("opacity clamping");
            assert_eq!(res.glass_opacity, expected);
        }

        for boundary_timeout in [1u64, 300u64] {
            let mut req = valid_request();
            req.timeout_secs = boundary_timeout;
            let res = validate_and_normalize_update(req, &current).expect("timeout boundary");
            assert_eq!(res.timeout_secs, boundary_timeout);
        }

        let mut req_prompt = valid_request();
        req_prompt.default_model = "  gemini-3.8-flash  ".to_string();
        req_prompt.clipboard_bin = "  xclip  ".to_string();
        req_prompt.custom_system_prompt = Some("  Be concise  ".to_string());
        let res_prompt =
            validate_and_normalize_update(req_prompt, &current).expect("trimmed prompt");
        assert_eq!(res_prompt.default_model, "gemini-3.8-flash");
        assert_eq!(res_prompt.clipboard_bin, "xclip");
        assert_eq!(
            res_prompt.custom_system_prompt.as_deref(),
            Some("Be concise")
        );
        // None booleans inherit from current AppConfig
        assert!(!res_prompt.show_aura);
        assert!(!res_prompt.collapse_on_blur);
        assert!(res_prompt.default_web_search);

        let mut req_blank_prompt = valid_request();
        req_blank_prompt.custom_system_prompt = Some("   \n\t ".to_string());
        let res_blank =
            validate_and_normalize_update(req_blank_prompt, &current).expect("blank prompt -> None");
        assert_eq!(res_blank.custom_system_prompt, None);
    }

    #[test]
    fn validate_and_normalize_rejects_invalid_inputs() {
        let current = AppConfig::default_for_test();

        let cases: Vec<UpdateSettingsRequest> = vec![
            {
                let mut r = valid_request();
                r.timeout_secs = 0;
                r
            },
            {
                let mut r = valid_request();
                r.timeout_secs = 301;
                r
            },
            {
                let mut r = valid_request();
                r.clipboard_bin = "   ".to_string();
                r
            },
            {
                let mut r = valid_request();
                r.default_model = "".to_string();
                r
            },
            {
                let mut r = valid_request();
                r.default_model = "bad model!".to_string();
                r
            },
            {
                let mut r = valid_request();
                r.island_style = Some("pill".to_string());
                r
            },
            {
                let mut r = valid_request();
                r.theme_mode = Some("sepia".to_string());
                r
            },
            {
                let mut r = valid_request();
                r.accent_color = Some("neon".to_string());
                r
            },
            {
                let mut r = valid_request();
                r.font_family = Some("comic".to_string());
                r
            },
            {
                let mut r = valid_request();
                r.font_size = Some("xl".to_string());
                r
            },
            {
                let mut r = valid_request();
                r.mascot_style = Some("dog".to_string());
                r
            },
        ];

        for bad_req in cases {
            let err = validate_and_normalize_update(bad_req, &current)
                .err()
                .expect("invalid input must error");
            assert_eq!(err.code(), "INVALID_INPUT");
        }
    }

    #[test]
    fn update_settings_request_deserializes_camel_case_and_defaults() {
        let json = r#"{
            "runInBackground": false,
            "defaultModel": "gemini-4-hydrogen",
            "timeoutSecs": 45,
            "clipboardBin": "xclip"
        }"#;
        let parsed: UpdateSettingsRequest =
            serde_json::from_str(json).expect("minimal UpdateSettingsRequest should deserialize");
        assert!(!parsed.run_in_background);
        assert_eq!(parsed.default_model, "gemini-4-hydrogen");
        assert_eq!(parsed.timeout_secs, 45);
        assert_eq!(parsed.clipboard_bin, "xclip");
        assert!(parsed.island_style.is_none());
        assert!(parsed.glass_opacity.is_none());
        assert!(!parsed.clear_api_key);
    }

    #[test]
    fn runtime_status_from_app_config_and_camel_case_json() {
        let mut cfg = AppConfig::default_for_test();
        cfg.api_key = Some("live-key".to_string());
        cfg.accent_color = "amber".to_string();
        cfg.mascot_style = "orb".to_string();
        cfg.glass_opacity = 84;
        cfg.custom_system_prompt = Some("Use Rust".to_string());

        let status = RuntimeStatus::from(&cfg);
        assert!(status.has_api_key);
        assert_eq!(status.custom_system_prompt, "Use Rust");
        assert_eq!(
            status.available_models,
            AVAILABLE_MODELS
                .iter()
                .map(|m| (*m).to_string())
                .collect::<Vec<_>>()
        );

        let val: Value = serde_json::to_value(&status).expect("RuntimeStatus should serialize");
        let obj = val.as_object().expect("JSON object");
        for expected_key in [
            "hasApiKey",
            "defaultModel",
            "clipboardBin",
            "timeoutSecs",
            "runInBackground",
            "islandStyle",
            "themeMode",
            "accentColor",
            "fontFamily",
            "fontSize",
            "mascotStyle",
            "glassOpacity",
            "showAura",
            "collapseOnBlur",
            "defaultWebSearch",
            "customSystemPrompt",
            "availableModels",
        ] {
            assert!(
                obj.contains_key(expected_key),
                "missing camelCase key '{expected_key}' in RuntimeStatus JSON"
            );
        }

        cfg.api_key = None;
        cfg.custom_system_prompt = None;
        let status_empty = RuntimeStatus::from(&cfg);
        assert!(!status_empty.has_api_key);
        assert_eq!(status_empty.custom_system_prompt, "");
    }

    #[test]
    fn validate_and_normalize_omitted_optional_fields_preserve_current_values() {
        let mut current = AppConfig::default_for_test();
        current.island_style = "notch".to_string();
        current.theme_mode = "dark".to_string();
        current.accent_color = "emerald".to_string();
        current.font_family = "mono".to_string();
        current.font_size = "lg".to_string();
        current.mascot_style = "cat".to_string();
        current.glass_opacity = 77;
        current.show_aura = false;
        current.collapse_on_blur = false;
        current.default_web_search = true;

        let req = valid_request();
        let params =
            validate_and_normalize_update(req, &current).expect("omitted fields should succeed");

        assert_eq!(params.island_style, "notch");
        assert_eq!(params.theme_mode, "dark");
        assert_eq!(params.accent_color, "emerald");
        assert_eq!(params.font_family, "mono");
        assert_eq!(params.font_size, "lg");
        assert_eq!(params.mascot_style, "cat");
        assert_eq!(params.glass_opacity, 77);
        assert!(!params.show_aura);
        assert!(!params.collapse_on_blur);
        assert!(params.default_web_search);
    }
}
