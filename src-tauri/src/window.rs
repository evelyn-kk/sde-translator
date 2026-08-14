//! 浮窗几何、置顶与折叠等原生窗口能力。
//!
//! 首次启动按「当前屏幕可用区域宽 1/5、高 1/4，贴靠右上角」初始化；
//! 之后启动恢复用户调整过的位置与尺寸，并保证窗口仍落在某块屏幕的可见范围内。

use crate::error::{AppError, ErrorCode};
use crate::store::{self, WindowGeometry};
use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, State, WebviewWindow};

/// 最小尺寸要低于「主流笔记本 1/5 宽」，否则默认尺寸会被下限吃掉：
/// 1440×900 的 MacBook 上 1/5 = 288，若下限取 340 就永远拿不到计划规定的默认宽度。
pub const MIN_WIDTH: f64 = 280.0;
pub const MIN_HEIGHT: f64 = 200.0;
/// 默认尺寸的上限：4K 屏上 1/5 宽会大到不像浮窗。
const MAX_DEFAULT_WIDTH: f64 = 720.0;
const MAX_DEFAULT_HEIGHT: f64 = 720.0;
const EDGE_MARGIN: f64 = 12.0;
/// 折叠后仅保留标题栏高度。
const COLLAPSED_HEIGHT: f64 = 40.0;

pub const MAIN_WINDOW: &str = "main";

/// 拖动与缩放会高频触发窗口事件，落盘按此间隔节流。
const PERSIST_THROTTLE: std::time::Duration = std::time::Duration::from_millis(600);

#[derive(Default)]
pub struct WindowUiState {
    /// 折叠前的高度，用于展开时还原。
    expanded_height: Mutex<Option<f64>>,
    /// 上次落盘时间，用于节流。
    last_persist: Mutex<Option<std::time::Instant>>,
}

/// 屏幕可用区域（逻辑像素）。
#[derive(Debug, Clone, Copy)]
pub struct WorkArea {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// 依据可用区域计算默认浮窗几何：宽 1/5、高 1/4，右上角对齐。
///
/// 与平台无关，便于单测覆盖极端屏幕尺寸。
pub fn compute_default_geometry(area: WorkArea) -> WindowGeometry {
    let width = (area.width / 5.0).clamp(MIN_WIDTH, MAX_DEFAULT_WIDTH.min(area.width));
    let height = (area.height / 4.0).clamp(MIN_HEIGHT, MAX_DEFAULT_HEIGHT.min(area.height));
    let x = area.x + (area.width - width - EDGE_MARGIN).max(0.0);
    let y = area.y + EDGE_MARGIN.min((area.height - height).max(0.0));
    WindowGeometry {
        x,
        y,
        width,
        height,
    }
}

/// 把恢复出来的几何夹回可用区域，避免外接屏拔掉后窗口落在屏幕外。
pub fn clamp_to_area(geometry: WindowGeometry, area: WorkArea) -> WindowGeometry {
    let width = geometry.width.clamp(MIN_WIDTH, area.width.max(MIN_WIDTH));
    let height = geometry.height.clamp(MIN_HEIGHT, area.height.max(MIN_HEIGHT));
    let max_x = area.x + (area.width - width).max(0.0);
    let max_y = area.y + (area.height - height).max(0.0);
    WindowGeometry {
        x: geometry.x.clamp(area.x, max_x),
        y: geometry.y.clamp(area.y, max_y),
        width,
        height,
    }
}

/// macOS 菜单栏的保守高度上限：标准显示器 24pt，带刘海的机型更高。
const MACOS_MENU_BAR_GUARD: f64 = 38.0;

/// 修正 macOS 上 work_area 原点未扣除菜单栏的问题。
///
/// tao 在 macOS 返回的 work_area 是「visibleFrame 的尺寸 + 整块屏幕的原点」，
/// 实测为 `pos=(0,0) size=1920×992`，而屏幕是 1920×1080。若直接按该原点贴顶，
/// 窗口会压在菜单栏下面——置顶窗口的层级低于菜单栏，标题栏按钮会点不到。
///
/// 因此当原点没有相对屏幕下移时，从「缺失的高度」里取一段保守值作为顶部内边距，
/// 并把高度同步收窄，避免底部反过来伸进 Dock。系统日后修正原点后此逻辑自动失效。
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn guard_menu_bar(monitor: WorkArea, area: WorkArea) -> WorkArea {
    if area.y > monitor.y {
        return area; // 系统已正确扣除菜单栏
    }
    let missing = (monitor.height - area.height).max(0.0);
    let inset = missing.min(MACOS_MENU_BAR_GUARD);
    WorkArea {
        y: area.y + inset,
        height: (area.height - inset).max(0.0),
        ..area
    }
}

/// 读取窗口所在屏幕的可用区域；取不到时回退到整块屏幕，再退到一个保守默认值。
fn work_area(window: &WebviewWindow) -> WorkArea {
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten());

    let Some(monitor) = monitor else {
        return WorkArea {
            x: 0.0,
            y: 0.0,
            width: 1440.0,
            height: 900.0,
        };
    };

    let scale = monitor.scale_factor();
    let size = monitor.size().to_logical::<f64>(scale);
    let position = monitor.position().to_logical::<f64>(scale);

    // work_area 会扣除 macOS 菜单栏 / Dock 与 Windows 任务栏。
    let area = monitor.work_area();
    let area_size = area.size.to_logical::<f64>(scale);
    let area_position = area.position.to_logical::<f64>(scale);

    // 屏幕相关的定位问题很难靠日志之外的手段复现，留一个开关方便用户回报。
    if std::env::var_os("SDE_TRANSLATOR_DEBUG_WINDOW").is_some() {
        eprintln!(
            "[window] monitor pos=({}, {}) size=({}, {}) scale={scale} | work_area pos=({}, {}) size=({}, {})",
            position.x,
            position.y,
            size.width,
            size.height,
            area_position.x,
            area_position.y,
            area_size.width,
            area_size.height,
        );
    }

    let screen = WorkArea {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    };

    if area_size.width <= 0.0 || area_size.height <= 0.0 {
        return screen;
    }

    let area = WorkArea {
        x: area_position.x,
        y: area_position.y,
        width: area_size.width,
        height: area_size.height,
    };

    #[cfg(target_os = "macos")]
    let area = guard_menu_bar(screen, area);

    area
}

fn apply(window: &WebviewWindow, geometry: WindowGeometry) -> Result<(), AppError> {
    window
        .set_size(LogicalSize::new(geometry.width, geometry.height))
        .map_err(window_error)?;
    window
        .set_position(LogicalPosition::new(geometry.x, geometry.y))
        .map_err(window_error)?;
    Ok(())
}

fn window_error(e: tauri::Error) -> AppError {
    AppError::new(ErrorCode::Internal, "窗口操作失败。").with_detail(e.to_string())
}

fn main_window(app: &AppHandle) -> Result<WebviewWindow, AppError> {
    app.get_webview_window(MAIN_WINDOW)
        .ok_or_else(|| AppError::new(ErrorCode::Internal, "主窗口不存在。"))
}

/// 启动时定位窗口并应用置顶偏好，随后显示（避免在错误位置闪一下）。
pub fn initialize(app: &AppHandle) -> Result<(), AppError> {
    let window = main_window(app)?;
    let persisted = store::load(app);
    let area = work_area(&window);

    let geometry = match persisted.window {
        Some(saved) => clamp_to_area(saved, area),
        None => compute_default_geometry(area),
    };

    apply(&window, geometry)?;
    window
        .set_always_on_top(persisted.settings.always_on_top)
        .map_err(window_error)?;
    window.show().map_err(window_error)?;

    // 首次启动立即记录默认几何：若进程被强制结束，下次启动仍能恢复。
    store::update(app, |s| s.window = Some(geometry))?;
    Ok(())
}

/// 当前几何（逻辑像素），供持久化与前端展示使用。
fn current_geometry(window: &WebviewWindow) -> Result<WindowGeometry, AppError> {
    let scale = window.scale_factor().map_err(window_error)?;
    let size = window.outer_size().map_err(window_error)?.to_logical::<f64>(scale);
    let position = window
        .outer_position()
        .map_err(window_error)?
        .to_logical::<f64>(scale);
    Ok(WindowGeometry {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    })
}

/// 保存当前窗口几何。折叠或全屏状态下不保存，以免下次启动被记成一条细缝。
pub fn persist_geometry(app: &AppHandle) -> Result<(), AppError> {
    let window = main_window(app)?;
    if window.is_fullscreen().unwrap_or(false) || window.is_minimized().unwrap_or(false) {
        return Ok(());
    }
    let state: State<'_, WindowUiState> = app.state();
    if state.expanded_height.lock().expect("窗口状态被污染").is_some() {
        return Ok(());
    }
    let geometry = current_geometry(&window)?;
    store::update(app, |s| s.window = Some(geometry)).map(|_| ())
}

/// 移动 / 缩放过程中的节流保存：拖动一次窗口会产生上百个事件，不能每个都写盘。
/// 关闭时还有一次无条件保存兜底，因此丢掉节流窗口内的中间状态没有影响。
pub fn persist_geometry_throttled(app: &AppHandle) {
    let state: State<'_, WindowUiState> = app.state();
    {
        let mut last = state.last_persist.lock().expect("窗口状态被污染");
        let now = std::time::Instant::now();
        if let Some(previous) = *last {
            if now.duration_since(previous) < PERSIST_THROTTLE {
                return;
            }
        }
        *last = Some(now);
    }
    if let Err(e) = persist_geometry(app) {
        eprintln!("窗口状态保存失败：{e}");
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowStatus {
    pub always_on_top: bool,
    pub collapsed: bool,
    pub fullscreen: bool,
}

#[tauri::command]
pub fn window_status(
    app: AppHandle,
    state: State<'_, WindowUiState>,
) -> Result<WindowStatus, AppError> {
    let window = main_window(&app)?;
    let settings = store::load(&app).settings;
    Ok(WindowStatus {
        always_on_top: settings.always_on_top,
        collapsed: state.expanded_height.lock().expect("窗口状态被污染").is_some(),
        fullscreen: window.is_fullscreen().unwrap_or(false),
    })
}

#[tauri::command]
pub fn set_always_on_top(app: AppHandle, value: bool) -> Result<(), AppError> {
    let window = main_window(&app)?;
    window.set_always_on_top(value).map_err(window_error)?;
    store::update(&app, |s| s.settings.always_on_top = value).map(|_| ())
}

/// 折叠：把窗口压到标题栏高度并禁止改变尺寸；展开：还原折叠前高度。
#[tauri::command]
pub fn set_collapsed(
    app: AppHandle,
    state: State<'_, WindowUiState>,
    value: bool,
) -> Result<(), AppError> {
    let window = main_window(&app)?;
    let mut stored = state.expanded_height.lock().expect("窗口状态被污染");

    if value {
        if stored.is_some() {
            return Ok(());
        }
        let geometry = current_geometry(&window)?;
        // 折叠前先把展开状态存盘，避免折叠时退出丢失尺寸。
        store::update(&app, |s| s.window = Some(geometry))?;
        *stored = Some(geometry.height);
        window.set_resizable(false).map_err(window_error)?;
        window
            .set_size(LogicalSize::new(geometry.width, COLLAPSED_HEIGHT))
            .map_err(window_error)?;
    } else {
        let Some(height) = stored.take() else {
            return Ok(());
        };
        let geometry = current_geometry(&window)?;
        window.set_resizable(true).map_err(window_error)?;
        window
            .set_size(LogicalSize::new(geometry.width, height))
            .map_err(window_error)?;
    }
    Ok(())
}

#[tauri::command]
pub fn minimize_window(app: AppHandle) -> Result<(), AppError> {
    main_window(&app)?.minimize().map_err(window_error)
}

#[tauri::command]
pub fn set_fullscreen(app: AppHandle, value: bool) -> Result<(), AppError> {
    let window = main_window(&app)?;
    if value {
        // 进全屏前先记住当前几何，退出全屏才能还原。
        persist_geometry(&app)?;
    }
    window.set_fullscreen(value).map_err(window_error)?;
    if !value {
        if let Some(saved) = store::load(&app).window {
            let area = work_area(&window);
            apply(&window, clamp_to_area(saved, area))?;
        }
    }
    Ok(())
}

/// 恢复到默认浮窗尺寸与右上角位置。
#[tauri::command]
pub fn reset_window(app: AppHandle, state: State<'_, WindowUiState>) -> Result<(), AppError> {
    let window = main_window(&app)?;
    if window.is_fullscreen().unwrap_or(false) {
        window.set_fullscreen(false).map_err(window_error)?;
    }
    *state.expanded_height.lock().expect("窗口状态被污染") = None;
    window.set_resizable(true).map_err(window_error)?;

    let geometry = compute_default_geometry(work_area(&window));
    apply(&window, geometry)?;
    store::update(&app, |s| s.window = Some(geometry)).map(|_| ())
}

/// 无边框窗口的自定义标题栏需要显式发起拖拽。
#[tauri::command]
pub fn start_drag(app: AppHandle) -> Result<(), AppError> {
    main_window(&app)?.start_dragging().map_err(window_error)
}

#[tauri::command]
pub fn close_window(app: AppHandle) -> Result<(), AppError> {
    persist_geometry(&app)?;
    main_window(&app)?.close().map_err(window_error)
}

#[cfg(test)]
mod tests {
    use super::*;

    const LAPTOP: WorkArea = WorkArea {
        x: 0.0,
        y: 25.0,
        width: 1440.0,
        height: 875.0,
    };

    #[test]
    fn default_geometry_is_one_fifth_by_one_quarter() {
        // 1440×900 的 MacBook（扣掉菜单栏）必须拿到未被下限截断的默认尺寸。
        let g = compute_default_geometry(LAPTOP);
        assert_eq!(g.width, 1440.0 / 5.0);
        assert_eq!(g.height, 875.0 / 4.0);
        assert!(g.width >= MIN_WIDTH && g.height >= MIN_HEIGHT);
    }

    #[test]
    fn default_geometry_hugs_top_right_corner() {
        let g = compute_default_geometry(LAPTOP);
        assert_eq!(g.x + g.width + EDGE_MARGIN, LAPTOP.x + LAPTOP.width);
        assert_eq!(g.y, LAPTOP.y + EDGE_MARGIN);
    }

    #[test]
    fn respects_work_area_offset_of_secondary_monitor() {
        let external = WorkArea {
            x: 1440.0,
            y: 0.0,
            width: 2560.0,
            height: 1440.0,
        };
        let g = compute_default_geometry(external);
        assert!(g.x >= external.x);
        assert_eq!(g.x + g.width + EDGE_MARGIN, external.x + external.width);
    }

    #[test]
    fn clamps_default_size_on_very_large_screens() {
        let huge = WorkArea {
            x: 0.0,
            y: 0.0,
            width: 5120.0,
            height: 2880.0,
        };
        let g = compute_default_geometry(huge);
        assert_eq!(g.width, MAX_DEFAULT_WIDTH);
        assert_eq!(g.height, MAX_DEFAULT_HEIGHT);
    }

    #[test]
    fn enforces_minimum_size_on_tiny_screens() {
        let tiny = WorkArea {
            x: 0.0,
            y: 0.0,
            width: 1024.0,
            height: 600.0,
        };
        let g = compute_default_geometry(tiny);
        assert_eq!(g.width, MIN_WIDTH);
        assert_eq!(g.height, MIN_HEIGHT);
        assert!(g.x >= tiny.x && g.x + g.width <= tiny.x + tiny.width);
    }

    #[test]
    fn clamp_pulls_offscreen_window_back() {
        let saved = WindowGeometry {
            x: 3000.0,
            y: 2000.0,
            width: 400.0,
            height: 300.0,
        };
        let g = clamp_to_area(saved, LAPTOP);
        assert!(g.x + g.width <= LAPTOP.x + LAPTOP.width);
        assert!(g.y + g.height <= LAPTOP.y + LAPTOP.height);
        assert!(g.y >= LAPTOP.y);
    }

    #[test]
    fn clamp_keeps_valid_geometry_untouched() {
        let saved = WindowGeometry {
            x: 500.0,
            y: 100.0,
            width: 420.0,
            height: 320.0,
        };
        let g = clamp_to_area(saved, LAPTOP);
        assert_eq!(g.x, saved.x);
        assert_eq!(g.y, saved.y);
        assert_eq!(g.width, saved.width);
        assert_eq!(g.height, saved.height);
    }

    /// 实测数据：1920×1080 逻辑分辨率的外接屏，Dock 在底部，tao 返回 pos=(0,0) size=1920×992。
    const MACOS_SCREEN: WorkArea = WorkArea {
        x: 0.0,
        y: 0.0,
        width: 1920.0,
        height: 1080.0,
    };
    const MACOS_REPORTED_AREA: WorkArea = WorkArea {
        x: 0.0,
        y: 0.0,
        width: 1920.0,
        height: 992.0,
    };

    #[test]
    fn menu_bar_guard_pushes_window_below_the_menu_bar() {
        let area = guard_menu_bar(MACOS_SCREEN, MACOS_REPORTED_AREA);
        assert_eq!(area.y, MACOS_MENU_BAR_GUARD);
        // 顶部让出多少，高度就收窄多少，底部不会反过来伸进 Dock。
        assert_eq!(area.y + area.height, MACOS_REPORTED_AREA.height);

        let geometry = compute_default_geometry(area);
        assert!(
            geometry.y >= MACOS_MENU_BAR_GUARD,
            "窗口顶边 {} 必须在菜单栏之下",
            geometry.y
        );
    }

    #[test]
    fn menu_bar_guard_is_exact_when_only_the_menu_bar_is_missing() {
        let area = WorkArea {
            height: 1056.0, // 1080 - 24（无 Dock）
            ..MACOS_REPORTED_AREA
        };
        assert_eq!(guard_menu_bar(MACOS_SCREEN, area).y, 24.0);
    }

    #[test]
    fn menu_bar_guard_leaves_correctly_reported_areas_alone() {
        let area = WorkArea {
            y: 32.0,
            height: 1016.0,
            ..MACOS_REPORTED_AREA
        };
        assert_eq!(guard_menu_bar(MACOS_SCREEN, area).y, 32.0);
        assert_eq!(guard_menu_bar(MACOS_SCREEN, area).height, 1016.0);
    }

    #[test]
    fn menu_bar_guard_is_a_noop_when_nothing_is_missing() {
        assert_eq!(guard_menu_bar(MACOS_SCREEN, MACOS_SCREEN).y, MACOS_SCREEN.y);
    }

    #[test]
    fn clamp_raises_undersized_window_to_minimum() {
        let saved = WindowGeometry {
            x: 10.0,
            y: 30.0,
            width: 80.0,
            height: 20.0,
        };
        let g = clamp_to_area(saved, LAPTOP);
        assert_eq!(g.width, MIN_WIDTH);
        assert_eq!(g.height, MIN_HEIGHT);
    }
}
