// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use tauri::{LogicalSize, WebviewWindowBuilder};

fn stale_service_worker_dir() -> Option<PathBuf> {
    let local = std::env::var_os("LOCALAPPDATA")?;
    Some(
        PathBuf::from(local)
            .join("top.eridu.openreader")
            .join("EBWebView")
            .join("Default")
            .join("Service Worker"),
    )
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            // Older desktop builds registered the PWA service worker, which
            // cannot update over the tauri:// protocol and kept serving the
            // previous exe's page. Remove only that cache (localStorage and
            // IndexedDB with the books and notes stay untouched); this build
            // never registers it again.
            if let Some(dir) = stale_service_worker_dir() {
                let _ = std::fs::remove_dir_all(dir);
            }

            if let Some(config) = app.config().app.windows.first().cloned() {
                let window = WebviewWindowBuilder::from_config(app.handle(), &config)?
                    .visible(false)
                    .build()?;

                // Fit small or scaled screens (1366x768, 1440x900 at 200%): the
                // configured 1320x880 is too tall for their work area.
                if let Ok(Some(monitor)) = window.current_monitor() {
                    let scale = monitor.scale_factor();
                    let area = monitor.work_area();
                    let avail_w = area.size.width as f64 / scale;
                    let avail_h = area.size.height as f64 / scale;
                    let width = 1320_f64.min((avail_w * 0.94).max(840.0));
                    let height = 880_f64.min((avail_h * 0.92).max(580.0));
                    let _ = window.set_size(LogicalSize::new(width, height));
                }
                let _ = window.center();
                window.show()?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Open Reader");
}
