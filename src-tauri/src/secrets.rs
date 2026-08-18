//! API Key 的安全存取。
//!
//! Key 只保存在操作系统凭据库（macOS Keychain / Windows Credential Manager），
//! 不写入配置文件、日志或前端可读的任何位置。前端只能拿到「是否已配置」和末 4 位掩码。

use crate::error::{AppError, ErrorCode};
use crate::providers;
use keyring::Entry;
use serde::Serialize;

const SERVICE: &str = "com.sdetranslator.desktop";

fn entry(provider_id: &str) -> Result<Entry, AppError> {
    if providers::find(provider_id).is_none() {
        return Err(AppError::new(
            ErrorCode::InvalidRequest,
            format!("未知的 Provider：{provider_id}"),
        ));
    }
    Entry::new(SERVICE, provider_id).map_err(|e| {
        AppError::new(ErrorCode::Keychain, "无法访问系统凭据库。").with_detail(e.to_string())
    })
}

/// 读取指定 Provider 的 Key；未配置时返回 `MissingKey`。
pub fn read_key(provider_id: &str) -> Result<String, AppError> {
    match entry(provider_id)?.get_password() {
        Ok(key) if !key.trim().is_empty() => Ok(key),
        Ok(_) | Err(keyring::Error::NoEntry) => Err(AppError::new(
            ErrorCode::MissingKey,
            format!("尚未配置 {provider_id} 的 API Key，请在设置中填写。"),
        )),
        Err(e) => Err(
            AppError::new(ErrorCode::Keychain, "读取系统凭据库失败。").with_detail(e.to_string()),
        ),
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyStatus {
    pub provider: String,
    pub configured: bool,
    /// 形如 `••••abcd`；未配置时为 `None`。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub masked: Option<String>,
}

fn mask(key: &str) -> String {
    let tail: String = key.chars().rev().take(4).collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("••••{tail}")
}

#[tauri::command]
pub fn save_api_key(provider: String, key: String) -> Result<KeyStatus, AppError> {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return Err(AppError::new(ErrorCode::InvalidRequest, "API Key 不能为空。"));
    }
    entry(&provider)?.set_password(trimmed).map_err(|e| {
        AppError::new(ErrorCode::Keychain, "写入系统凭据库失败。").with_detail(e.to_string())
    })?;
    Ok(KeyStatus {
        provider,
        configured: true,
        masked: Some(mask(trimmed)),
    })
}

#[tauri::command]
pub fn delete_api_key(provider: String) -> Result<KeyStatus, AppError> {
    match entry(&provider)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(KeyStatus {
            provider,
            configured: false,
            masked: None,
        }),
        Err(e) => Err(
            AppError::new(ErrorCode::Keychain, "删除凭据失败。").with_detail(e.to_string()),
        ),
    }
}

#[tauri::command]
pub fn api_key_statuses() -> Vec<KeyStatus> {
    providers::PROVIDERS
        .iter()
        .map(|spec| match read_key(spec.id) {
            Ok(key) => KeyStatus {
                provider: spec.id.to_string(),
                configured: true,
                masked: Some(mask(&key)),
            },
            Err(_) => KeyStatus {
                provider: spec.id.to_string(),
                configured: false,
                masked: None,
            },
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn masks_all_but_last_four() {
        assert_eq!(mask("sk-1234567890abcd"), "••••abcd");
    }

    #[test]
    fn masking_never_leaks_short_keys_beyond_four_chars() {
        assert_eq!(mask("ab"), "••••ab");
        assert_eq!(mask(""), "••••");
    }

    #[test]
    fn rejects_unknown_provider() {
        let err = entry("openai").unwrap_err();
        assert_eq!(err.code, ErrorCode::InvalidRequest);
    }
}
