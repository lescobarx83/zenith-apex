use serde::Serialize;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("GEMINI_API_KEY is not configured. Add it in Settings or .env and try again.")]
    MissingApiKey,

    #[error("Gemini rate limit reached for model '{model}' (HTTP 429). {retry_hint}")]
    RateLimited { model: String, retry_hint: String },

    #[error("Clipboard utility unavailable: {0}")]
    ClipboardUnavailable(String),

    #[error("Network request to Gemini API failed: {0}")]
    NetworkError(String),

    #[error("Gemini API error (HTTP {status}): {message}")]
    ApiError { status: u16, message: String },

    #[error("Invalid request: {0}")]
    InvalidInput(String),

    #[error("Failed to update window geometry: {0}")]
    WindowError(String),

    #[error("Screen capture failed: {0}")]
    VisionError(String),

    #[error("Persistent memory error: {0}")]
    MemoryError(String),

    #[error("Local tool execution failed: {0}")]
    ToolError(String),
}

impl AppError {
    #[must_use]
    pub const fn code(&self) -> &'static str {
        match self {
            Self::MissingApiKey => "MISSING_API_KEY",
            Self::RateLimited { .. } => "RATE_LIMITED",
            Self::ClipboardUnavailable(_) => "CLIPBOARD_UNAVAILABLE",
            Self::NetworkError(_) => "NETWORK_ERROR",
            Self::ApiError { .. } => "API_ERROR",
            Self::InvalidInput(_) => "INVALID_INPUT",
            Self::WindowError(_) => "WINDOW_ERROR",
            Self::VisionError(_) => "VISION_ERROR",
            Self::MemoryError(_) => "MEMORY_ERROR",
            Self::ToolError(_) => "TOOL_ERROR",
        }
    }
}

#[derive(Serialize)]
struct SerializedError<'a> {
    code: &'static str,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    model: Option<&'a str>,
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        let model = match self {
            Self::RateLimited { model, .. } => Some(model.as_str()),
            _ => None,
        };

        let payload = SerializedError {
            code: self.code(),
            message: self.to_string(),
            model,
        };

        payload.serialize(serializer)
    }
}
