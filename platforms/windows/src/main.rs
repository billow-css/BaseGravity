#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

use std::time::Duration;
use tauri::{Manager, WebviewWindowBuilder};

const API: &str = "https://api.github.com/repos/billow-css/BaseGravity/releases";

// The web workspace cannot supply a URL, path, command line or request headers.
#[tauri::command]
async fn release_data(asset: Option<String>) -> Result<String, String> {
    let base = "https://github.com/billow-css/BaseGravity/releases";
    let (url, accept, limit) = match asset.as_deref() {
        Some("feed") => (format!("{base}.atom"), "*/*", 2_097_152),
        Some(path) => {
            let (tag, name) = path.split_once('/').ok_or("invalid path")?;
            let build = name.strip_prefix("BaseGravity-Workspace-b")
                .and_then(|n| n.strip_suffix(".bgupdate")).ok_or("invalid name")?;
            if tag.len() > 101 || !tag.starts_with(|c: char| c.is_ascii_alphanumeric())
                || !tag.bytes().all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
                || build.is_empty() || !build.bytes().all(|c| c.is_ascii_digit()) {
                return Err("invalid workspace".into());
            }
            (format!("{base}/download/{path}"), "*/*", 8_388_608)
        }
        None => (format!("{API}?per_page=50"), "application/vnd.github+json", 2_097_152),
    };
    let client = reqwest::Client::builder()
        .user_agent("BaseGravity-Desktop")
        .https_only(true)
        .timeout(Duration::from_secs(45))
        .build().map_err(|e| e.to_string())?;
    let mut res = client.get(url).header("Accept", accept).send().await
        .and_then(|r| r.error_for_status()).map_err(|e| e.to_string())?;
    let mut data = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|e| e.to_string())? {
        if data.len() + chunk.len() > limit { return Err("Release too large".into()); }
        data.extend_from_slice(&chunk);
    }
    String::from_utf8(data).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_releases() -> Result<(), String> {
    #[cfg(target_os = "linux")]
    let opener = "xdg-open";
    #[cfg(windows)]
    let opener = "explorer.exe";
    std::process::Command::new(opener)
        .arg("https://github.com/billow-css/BaseGravity/releases")
        .spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(target_os = "linux")]
#[tauri::command]
fn smoke_done(ok: bool, detail: String) {
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--smoke")) {
        eprintln!("BaseGravity smoke: {:?}", detail.chars().take(500).collect::<String>());
        std::process::exit(if ok { 0 } else { 1 });
    }
}

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.invoke_handler(tauri::generate_handler![release_data, open_releases]);
    #[cfg(target_os = "linux")]
    let builder = builder.invoke_handler(tauri::generate_handler![release_data, open_releases, smoke_done]);
    builder
        .setup(|app| {
            let config = &app.config().app.windows[0];
            let window = WebviewWindowBuilder::from_config(app, config)?;
            #[cfg(target_os = "linux")]
            let window = if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--smoke")) {
                window.initialization_script(include_str!("../../fedora/smoke.js"))
            } else { window };
            window.on_navigation(|url| {
                #[cfg(target_os = "linux")]
                let local = url.scheme() == "tauri" && url.host_str() == Some("localhost");
                #[cfg(windows)]
                let local = matches!(url.scheme(), "http" | "https") && url.host_str() == Some("tauri.localhost");
                (local && matches!(url.path(), "/" | "/index.html")) || url.scheme() == "blob"
            }).build()?;
            Ok(())
        })
        .menu(|app| {
            use tauri::menu::{Menu, SubmenuBuilder};
            let view = SubmenuBuilder::new(app, "工作区")
                .text("work", "Work")
                .text("explore", "Explore")
                .separator()
                .text("assets", "资产库    Q")
                .text("inspector", "属性")
                .text("settings", "设置")
                .build()?;
            let help = SubmenuBuilder::new(app, "帮助")
                .text("guide", "快捷键")
                .text("updates", "检查更新…")
                .build()?;
            Menu::with_items(app, &[&view, &help])
        })
        .on_menu_event(|app, event| {
            let cmd = event.id().as_ref();
            if matches!(cmd, "work"|"explore"|"assets"|"inspector"|"settings"|"guide"|"updates") {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.eval(format!("window.BGDesktop?.action('{cmd}')"));
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("BaseGravity desktop initialization failed");
}
