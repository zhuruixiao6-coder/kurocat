//! 多猫同屏：伙伴猫独立窗口。
//!
//! 结构上不碰主窗口的猫：伙伴猫是一个独立的透明 WebView（`companion.html`），
//! 里面单独跑一个 3D 引擎实例（只画猫、隐藏键鼠台面），自己在桌面底部巡逻，
//! 主窗口打字时通过 `companion_typing` 事件让它跟着敲两下。

use tauri::{AppHandle, Emitter, Manager, PhysicalPosition};

const COMPANION_LABEL: &str = "companion";
const COMPANION_W: f64 = 300.0;
const COMPANION_H: f64 = 320.0;

#[tauri::command]
pub async fn set_companion_enabled(app: AppHandle, enabled: bool) -> Result<(), String> {
    if enabled {
        ensure_window(&app)?;
        let _ = app.emit_to(COMPANION_LABEL, "kuro-companion-settings", ());
        Ok(())
    } else {
        if let Some(win) = app.get_webview_window(COMPANION_LABEL) {
            let _ = win.close();
        }
        Ok(())
    }
}

/// 主窗口每敲若干个键调一次，让伙伴猫也跟着动两下。
#[tauri::command]
pub fn companion_typing(app: AppHandle) {
    let _ = app.emit_to(COMPANION_LABEL, "kuro-companion-typing", ());
}

fn ensure_window(app: &AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window(COMPANION_LABEL) {
        let _ = win.show();
        let _ = win.set_always_on_top(true);
        return Ok(());
    }

    #[cfg(windows)]
    let use_transparent = !crate::win_needs_win7_ulw();
    #[cfg(not(windows))]
    let use_transparent = true;

    let created = tauri::WebviewWindowBuilder::new(
        app,
        COMPANION_LABEL,
        tauri::WebviewUrl::App("companion.html".into()),
    )
    .title("KuroCat Companion")
    .inner_size(COMPANION_W, COMPANION_H)
    .decorations(false)
    .resizable(false)
    .transparent(use_transparent)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(false)
    // 必须和主窗口的 additionalBrowserArgs 完全一致，否则 WebView2 会用
    // 0x8007139F 拒绝在同一 userDataFolder 里开第二个窗口
    .additional_browser_args("--autoplay-policy=no-user-gesture-required")
    .visible(true)
    .build()
    .map_err(|e| e.to_string())?;

    let _ = created.set_ignore_cursor_events(true);

    if let Ok(Some(monitor)) = app.primary_monitor() {
        let size = monitor.size();
        let pos = monitor.position();
        let scale = monitor.scale_factor();
        let h = (COMPANION_H * scale) as i32;
        let x = pos.x + (140.0 * scale) as i32;
        let y = pos.y + size.height as i32 - h - (110.0 * scale) as i32;
        let _ = created.set_position(PhysicalPosition::new(x, y.max(pos.y)));
    }

    // 伙伴猫关掉后要让主窗口菜单状态复位（菜单勾选由 settings 驱动，这里只需无事发生）
    Ok(())
}
