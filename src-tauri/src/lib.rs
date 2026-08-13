mod error;
mod providers;
mod secrets;
mod store;
mod translate;
mod window;

use tauri::{Manager, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // 仅用于在系统浏览器中打开各 Provider 的 Key 申请页；
        // 可打开的地址由 capabilities 中的 scope 限定。
        .plugin(tauri_plugin_opener::init())
        .manage(translate::HttpState::default())
        .manage(window::WindowUiState::default())
        .invoke_handler(tauri::generate_handler![
            translate::translate_stream,
            translate::cancel_translation,
            secrets::save_api_key,
            secrets::delete_api_key,
            secrets::api_key_statuses,
            store::load_settings,
            store::save_settings,
            window::window_status,
            window::set_always_on_top,
            window::set_collapsed,
            window::minimize_window,
            window::set_fullscreen,
            window::reset_window,
            window::start_drag,
            window::close_window,
        ])
        .setup(|app| {
            if let Err(e) = window::initialize(app.handle()) {
                eprintln!("窗口初始化失败：{e}");
                // 初始化失败也要让用户看到窗口，否则应用像是没启动。
                if let Some(w) = app.get_webview_window(window::MAIN_WINDOW) {
                    let _ = w.show();
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed => {
                if let Err(e) = window::persist_geometry(window.app_handle()) {
                    eprintln!("窗口状态保存失败：{e}");
                }
            }
            // 拖动 / 缩放期间节流落盘，异常退出时也能恢复到接近的位置。
            WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
                window::persist_geometry_throttled(window.app_handle());
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("Tauri 应用启动失败");
}
