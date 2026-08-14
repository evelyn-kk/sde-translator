//! 本地非敏感配置的持久化。
//!
//! 只存放界面偏好与窗口几何信息，**绝不**存放 API Key（见 `secrets.rs`）。
//! 文件位于系统的应用配置目录，损坏时回退到默认值而非阻断启动。

use crate::error::{AppError, ErrorCode};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

const STATE_FILE: &str = "state.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    /// 当前选中的 Provider id。
    pub provider: String,
    /// 每个 Provider 上次选择的模型：`{ "kimi": "kimi-latest" }`。
    #[serde(default)]
    pub models: std::collections::HashMap<String, String>,
    pub always_on_top: bool,
    /// `system` | `light` | `dark`
    pub theme: String,
    /// 是否在译文流式返回时逐字展示。
    pub streaming: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            provider: "deepseek".to_string(),
            models: std::collections::HashMap::new(),
            always_on_top: true,
            theme: "system".to_string(),
            streaming: true,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowGeometry {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedState {
    #[serde(default)]
    pub settings: Settings,
    /// 首次启动为 `None`，由窗口层按屏幕尺寸计算默认值。
    #[serde(default)]
    pub window: Option<WindowGeometry>,
}

fn state_path(app: &AppHandle) -> Result<PathBuf, AppError> {
    let dir = app.path().app_config_dir().map_err(|e| {
        AppError::new(ErrorCode::Storage, "无法定位应用配置目录。").with_detail(e.to_string())
    })?;
    Ok(dir.join(STATE_FILE))
}

/// 读取持久化状态；文件缺失或损坏时返回默认值。
pub fn load(app: &AppHandle) -> PersistedState {
    let Ok(path) = state_path(app) else {
        return PersistedState::default();
    };
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return PersistedState::default();
    };
    serde_json::from_str(&raw).unwrap_or_else(|e| {
        eprintln!("配置文件解析失败，已回退到默认值：{e}");
        PersistedState::default()
    })
}

pub fn save(app: &AppHandle, state: &PersistedState) -> Result<(), AppError> {
    let path = state_path(app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| {
            AppError::new(ErrorCode::Storage, "无法创建应用配置目录。").with_detail(e.to_string())
        })?;
    }
    let raw = serde_json::to_string_pretty(state).map_err(|e| {
        AppError::new(ErrorCode::Storage, "配置序列化失败。").with_detail(e.to_string())
    })?;
    std::fs::write(&path, raw).map_err(|e| {
        AppError::new(ErrorCode::Storage, "写入配置文件失败。").with_detail(e.to_string())
    })
}

/// 局部更新：读出、修改、写回。
pub fn update<F>(app: &AppHandle, mutate: F) -> Result<PersistedState, AppError>
where
    F: FnOnce(&mut PersistedState),
{
    let mut state = load(app);
    mutate(&mut state);
    save(app, &state)?;
    Ok(state)
}

#[tauri::command]
pub fn load_settings(app: AppHandle) -> Settings {
    load(&app).settings
}

#[tauri::command]
pub fn save_settings(app: AppHandle, settings: Settings) -> Result<(), AppError> {
    update(&app, |state| state.settings = settings).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_settings_are_usable() {
        let s = Settings::default();
        assert!(s.always_on_top, "浮窗默认置顶");
        assert!(crate::providers::find(&s.provider).is_some());
    }

    #[test]
    fn missing_fields_fall_back_to_defaults() {
        let parsed: PersistedState = serde_json::from_str("{}").unwrap();
        assert!(parsed.window.is_none());
        assert_eq!(parsed.settings.theme, "system");
    }

    #[test]
    fn round_trips_window_geometry() {
        let state = PersistedState {
            settings: Settings::default(),
            window: Some(WindowGeometry {
                x: 100.0,
                y: 20.0,
                width: 380.0,
                height: 260.0,
            }),
        };
        let raw = serde_json::to_string(&state).unwrap();
        let back: PersistedState = serde_json::from_str(&raw).unwrap();
        assert_eq!(back.window.unwrap().width, 380.0);
    }

    #[test]
    fn corrupt_json_does_not_panic_on_parse() {
        assert!(serde_json::from_str::<PersistedState>("{ not json").is_err());
    }
}
