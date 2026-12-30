// Do not open a console window in Windows production builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{webview::NewWindowResponse, Manager, Url, WebviewUrl, WebviewWindowBuilder};

const WORKSPACE: &str = "https://celestial-v2-beta.vercel.app/workspace/connect";
const HOST: &str = "celestial-v2-beta.vercel.app";

// The desktop client is a narrowly scoped renderer, not a general web browser.
// Allow all paths on the deployed origin so public lookup, sample workspace,
// sign-in and all existing routes keep working. Reject redirects elsewhere.
fn allowed_navigation(url: &Url) -> bool {
    url.scheme() == "https"
        && url.host_str() == Some(HOST)
        && url.port_or_known_default() == Some(443)
        && url.username().is_empty()
        && url.password().is_none()
}

fn main() {
    tauri::Builder::default()
        // First plugin: prevent accidental duplicate WebView2 processes/windows.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            let url = Url::parse(WORKSPACE)?;
            // Stable, version-independent per-user WebView2 profile. Supabase
            // owns the session lifecycle; no password or token is handled by Rust.
            let profile = app.path().app_local_data_dir()?.join("webview");
            std::fs::create_dir_all(&profile)?;

            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("Celestial")
                .inner_size(1120.0, 760.0)
                .min_inner_size(360.0, 420.0)
                .center()
                .data_directory(profile)
                .incognito(false)
                .disable_drag_drop_handler()
                .on_navigation(allowed_navigation)
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .build()?;

            // No tray, background server, timers, native IPC commands, plugins
            // with remote permissions, or hidden extra windows.
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Celestial could not start; verify the WebView2 runtime is installed");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_exact_https_origin_is_allowed() {
        for url in [
            WORKSPACE,
            "https://celestial-v2-beta.vercel.app/",
            "https://celestial-v2-beta.vercel.app/?public=1",
            "https://celestial-v2-beta.vercel.app:443/admin",
        ] {
            assert!(allowed_navigation(&Url::parse(url).unwrap()), "{url}");
        }
        for url in [
            "http://celestial-v2-beta.vercel.app/",
            "https://celestial-v2-beta.vercel.app:444/",
            "https://celestial-v2-beta.vercel.app.evil.test/",
            "https://evil.test/",
            "https://evil.test@celestial-v2-beta.vercel.app/",
            "file:///C:/Windows/",
            "data:text/html,test",
        ] {
            assert!(!allowed_navigation(&Url::parse(url).unwrap()), "{url}");
        }
    }
}
