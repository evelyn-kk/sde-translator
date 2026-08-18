use serde::Serialize;

/// 统一的应用错误码。前端按 `code` 决定提示文案与可行动建议，
/// 因此新增变体时必须同步更新 `src/services/errors.ts`。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    /// 未配置 API Key。
    MissingKey,
    /// 鉴权失败：Key 无效、过期或无权限。
    Auth,
    /// 触发服务端限流。
    RateLimit,
    /// 模型不存在或当前账号不可用。
    ModelUnavailable,
    /// 请求参数被服务端拒绝。
    BadRequest,
    /// Provider 返回 5xx。
    ProviderError,
    /// 请求超时。
    Timeout,
    /// 网络不可达 / DNS / TLS 失败。
    Network,
    /// 用户主动取消。
    Canceled,
    /// 本地凭据库读写失败。
    Keychain,
    /// 本地配置读写失败。
    Storage,
    /// 请求未通过本地校验（如 URL 不在 Provider 白名单内）。
    InvalidRequest,
    /// 其余未分类错误。
    Internal,
}

/// 跨 IPC 边界返回给前端的错误。
///
/// 注意：`message` 会展示给用户，**不得**包含 API Key 或完整鉴权头。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
    /// Provider 原始错误摘要，仅用于排查，已截断。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    /// HTTP 状态码（若有）。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<u16>,
}

impl AppError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            detail: None,
            status: None,
        }
    }

    pub fn with_detail(mut self, detail: impl Into<String>) -> Self {
        self.detail = Some(truncate(detail.into(), 600));
        self
    }

    pub fn with_status(mut self, status: u16) -> Self {
        self.status = Some(status);
        self
    }

    /// 将 HTTP 状态码归一化为应用错误码。
    pub fn from_status(status: u16, body: &str) -> Self {
        let code = match status {
            400 | 422 => ErrorCode::BadRequest,
            401 | 403 => ErrorCode::Auth,
            404 => ErrorCode::ModelUnavailable,
            408 => ErrorCode::Timeout,
            429 => ErrorCode::RateLimit,
            500..=599 => ErrorCode::ProviderError,
            _ => ErrorCode::Internal,
        };
        let message = match code {
            ErrorCode::BadRequest => "请求被服务端拒绝，请检查模型与输入长度。",
            ErrorCode::Auth => "鉴权失败，请检查 API Key 是否有效。",
            ErrorCode::ModelUnavailable => "模型不可用，请更换模型或检查账号权限。",
            ErrorCode::Timeout => "服务端处理超时，请重试。",
            ErrorCode::RateLimit => "触发限流，请稍后重试或更换模型。",
            ErrorCode::ProviderError => "服务端错误，请稍后重试。",
            _ => "请求失败。",
        };
        Self::new(code, message)
            .with_status(status)
            .with_detail(extract_provider_message(body))
    }
}

impl From<reqwest::Error> for AppError {
    fn from(err: reqwest::Error) -> Self {
        if err.is_timeout() {
            AppError::new(ErrorCode::Timeout, "请求超时，请检查网络后重试。")
        } else if err.is_connect() || err.is_request() {
            AppError::new(
                ErrorCode::Network,
                "无法连接到服务端，请检查网络或代理设置。",
            )
        } else {
            AppError::new(ErrorCode::Network, "网络请求失败，请重试。")
        }
        .with_detail(err.to_string())
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for AppError {}

/// 从 Provider 的 JSON 错误体中提取可读信息；失败则回退到截断的原文。
fn extract_provider_message(body: &str) -> String {
    if let Ok(value) = serde_json::from_str::<serde_json::Value>(body) {
        // OpenAI 兼容（Kimi / DeepSeek）：{"error":{"message":"..."}}
        // Gemini：{"error":{"message":"...","status":"..."}}
        if let Some(msg) = value
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
        {
            return msg.to_string();
        }
        if let Some(msg) = value.get("message").and_then(|m| m.as_str()) {
            return msg.to_string();
        }
    }
    body.trim().to_string()
}

fn truncate(mut s: String, max: usize) -> String {
    if s.chars().count() <= max {
        return s;
    }
    s = s.chars().take(max).collect();
    s.push('…');
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_http_status_to_codes() {
        assert_eq!(AppError::from_status(401, "").code, ErrorCode::Auth);
        assert_eq!(AppError::from_status(403, "").code, ErrorCode::Auth);
        assert_eq!(
            AppError::from_status(404, "").code,
            ErrorCode::ModelUnavailable
        );
        assert_eq!(AppError::from_status(429, "").code, ErrorCode::RateLimit);
        assert_eq!(AppError::from_status(500, "").code, ErrorCode::ProviderError);
        assert_eq!(AppError::from_status(503, "").code, ErrorCode::ProviderError);
        assert_eq!(AppError::from_status(400, "").code, ErrorCode::BadRequest);
    }

    #[test]
    fn extracts_openai_style_error_message() {
        let body = r#"{"error":{"message":"Invalid API key","type":"auth_error"}}"#;
        let err = AppError::from_status(401, body);
        assert_eq!(err.detail.as_deref(), Some("Invalid API key"));
        assert_eq!(err.status, Some(401));
    }

    #[test]
    fn falls_back_to_raw_body_for_unknown_shape() {
        let err = AppError::from_status(500, "upstream exploded");
        assert_eq!(err.detail.as_deref(), Some("upstream exploded"));
    }

    #[test]
    fn truncates_long_detail() {
        let long = "x".repeat(2000);
        let err = AppError::new(ErrorCode::Internal, "boom").with_detail(long);
        assert_eq!(err.detail.unwrap().chars().count(), 601);
    }
}
