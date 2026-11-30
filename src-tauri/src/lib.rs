mod server;
mod url;

use std::{
    process::Command,
    sync::{
        atomic::{AtomicBool, Ordering::SeqCst},
        Mutex,
    },
    time::Duration,
};
use tauri::{
    ipc::CapabilityBuilder,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_updater::UpdaterExt;
use tauri_plugin_window_state::StateFlags;

use server::{
    ensure_server, health_body, body_version, needs_restart, is_remote, restart_local_server, server_token, server_url, stop_server,
    quiet, ServerChild, StartGuard, STARTING,
};
use url::{host, is_app_navigation, opens_outside, url_encode};

static UPDATING: AtomicBool = AtomicBool::new(false);

/// Where the server lives and its LAN token, kept for the in-app Update button.
struct Shell(Mutex<Option<(String, Option<String>)>>);

fn loading_message(app: &AppHandle, text: &str) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval(&format!("document.getElementById('err').textContent={}", serde_json::to_string(text).unwrap()));
    }
}

/// Downloads and installs a newer release if the updater endpoint has one, then restarts into it. Runs at app start
/// (no click) and when the page's update bubble navigates to /__canopy/update. True when the new version is starting.
fn update(app: &AppHandle) -> bool {
    if UPDATING.swap(true, SeqCst) {
        return true;
    }
    let Some((url, token)) = app.state::<Shell>().0.lock().unwrap().clone() else {
        UPDATING.store(false, SeqCst);
        return false;
    };
    let Ok(endpoint) = format!("{url}/api/shell-update/latest.json").parse() else {
        UPDATING.store(false, SeqCst);
        return false;
    };
    let found = tauri::async_runtime::block_on(async {
        // Windows: the plugin starts the installer and exits the process itself. Stop our server and the task's
        // server first so no file in the install folder is held open, and so the tray icon goes away.
        let before_exit = app.clone();
        #[cfg_attr(not(windows), allow(unused_variables))]
        let server = url.clone();
        #[cfg_attr(not(windows), allow(unused_variables))]
        let server_token_for_exit = token.clone();
        let mut builder = app.updater_builder().endpoints(vec![endpoint])?.timeout(Duration::from_secs(15)).on_before_exit(move || {
            stop_server(&before_exit);
            #[cfg(windows)]
            if !is_remote(&server, server_token_for_exit.as_deref()) {
                server::stop_task_server(&server);
            }
            before_exit.cleanup_before_exit();
        });
        if let Some(t) = &token {
            builder = builder.header("X-Canopy-Token", t)?;
        }
        builder.build()?.check().await
    });
    if let Ok(Some(update)) = found {
        loading_message(app, &format!("Installing Canopy {}", update.version));
        if tauri::async_runtime::block_on(update.download_and_install(|_, _| {}, || {})).is_ok() {
            // macOS: the new bundle is in place. Stop the old server so the new one serves the new pages,
            // then restart on the main thread, where the tray and windows can be torn down.
            let handle = app.clone();
            if app.run_on_main_thread(move || { stop_server(&handle); handle.restart() }).is_ok() {
                return true;
            }
        }
        loading_message(app, "");
    }
    UPDATING.store(false, SeqCst);
    false
}

/// Runs when the page's update bubble navigates to /__canopy/update.
fn install_update(app: &AppHandle) {
    if !update(app) {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.eval("window.dispatchEvent(new CustomEvent('canopy:update-failed'))");
        }
    }
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn new_chat(app: &AppHandle) {
    show_main(app);
    if let Some(w) = app.get_webview_window("main") {
        let r = w.eval("window.dispatchEvent(new CustomEvent('canopy:new-chat'))");
        eprintln!("canopy: new-chat event dispatched: {:?}", r.is_ok());
    }
}

/// The page on a LAN server draws the title bar, so it needs the window permissions that titlebar.json gives loopback pages.
fn titlebar_capability(url: &str) -> CapabilityBuilder {
    let scheme = url.split("://").next().unwrap_or("http");
    let h = host(url);
    let h = if h.contains(':') { format!("[{h}]") } else { h.to_string() };
    [
        "core:window:allow-minimize",
        "core:window:allow-toggle-maximize",
        "core:window:allow-internal-toggle-maximize",
        "core:window:allow-is-maximized",
        "core:window:allow-close",
        "core:window:allow-start-dragging",
        "core:window:allow-is-fullscreen",
        "core:window:allow-set-fullscreen",
    ]
    .into_iter()
    .fold(CapabilityBuilder::new("titlebar-server").remote(format!("{scheme}://{h}:*")).window("main"), |c, p| c.permission(p))
}

/// The webview drops target="_blank" links and window.open on its own, so links go to the system instead.
fn open_outside(url: tauri::Url) {
    if !opens_outside(&url) {
        return;
    }
    #[cfg(target_os = "macos")]
    let mut cmd = Command::new("open");
    #[cfg(windows)]
    let mut cmd = Command::new("rundll32");
    #[cfg(windows)]
    cmd.arg("url.dll,FileProtocolHandler");
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = Command::new("xdg-open");
    cmd.arg(url.as_str());
    std::thread::spawn(move || quiet(&mut cmd).status());
}

fn start(app: AppHandle) {
    if STARTING.swap(true, SeqCst) {
        return;
    }
    let _guard = StartGuard;
    let url = server_url(&app);
    let lan_key = server_token(&app, &url);
    match ensure_server(&app, &url) {
        Ok(()) => {
            *app.state::<Shell>().0.lock().unwrap() = Some((url.clone(), lan_key.clone()));
            // A newer release installs first, so the server restarts at most once.
            if update(&app) {
                return;
            }
            if !is_remote(&url, lan_key.as_deref()) {
                let version = app.package_info().version.to_string();
                if needs_restart(health_body(&url).and_then(|b| body_version(&b)).as_deref(), &version) {
                    restart_local_server(&app, &url);
                }
            }
            if is_remote(&url, lan_key.as_deref()) {
                // A retry adds it again; the second add fails and changes nothing.
                let _ = app.add_capability(titlebar_capability(&url));
            }
            let target = match &lan_key {
                Some(t) => format!("{url}/?token={}", url_encode(t)),
                None => url.clone(),
            };
            if let (Some(w), Ok(u)) = (app.get_webview_window("main"), target.parse()) {
                let _ = w.navigate(u);
            }
        }
        Err(msg) => {
            if let Some(w) = app.get_webview_window("main") {
                let js = format!(
                    "document.getElementById('err').textContent={};document.getElementById('retry').hidden=false",
                    serde_json::to_string(&msg).unwrap()
                );
                let _ = w.eval(&js);
            }
        }
    }
}

#[tauri::command]
fn retry(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval("document.getElementById('err').textContent='';document.getElementById('retry').hidden=true");
    }
    std::thread::spawn(move || start(app));
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![retry])
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_main(app)))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(ServerChild(Mutex::new(None)))
        .manage(Shell(Mutex::new(None)))
        .on_menu_event(|app, e| {
            let id = e.id().as_ref();
            if id == "close-tab" || id == "settings" {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.eval(&format!("window.dispatchEvent(new CustomEvent('canopy:menu',{{detail:'{id}'}}))"));
                }
            }
        })
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
                // Cmd+W closes a tab in the page and never the window; the default menu's Close Window would quit the app.
                let settings = MenuItemBuilder::with_id("settings", "Settings...").accelerator("Cmd+,").build(app)?;
                let close_tab = MenuItemBuilder::with_id("close-tab", "Close Tab").accelerator("Cmd+W").build(app)?;
                let app_menu = SubmenuBuilder::new(app, "Canopy")
                    .item(&PredefinedMenuItem::about(app, None, None)?)
                    .separator()
                    .item(&settings)
                    .separator()
                    .hide()
                    .hide_others()
                    .separator()
                    .quit()
                    .build()?;
                let edit = SubmenuBuilder::new(app, "Edit")
                    .undo().redo().separator().cut().copy().paste().select_all()
                    .build()?;
                // Full screen hides the traffic lights; the View menu (Ctrl+Cmd+F) is the native way back.
                let view = SubmenuBuilder::new(app, "View").fullscreen().build()?;
                let window_menu = SubmenuBuilder::new(app, "Window").item(&close_tab).minimize().build()?;
                app.set_menu(MenuBuilder::new(app).items(&[&app_menu, &edit, &view, &window_menu]).build()?)?;
            }
            let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Canopy")
                .inner_size(1280.0, 820.0)
                .min_inner_size(800.0, 560.0)
                // Tauri takes drag events for file drops by default, which stops card and column dragging in the page on Windows.
                .disable_drag_drop_handler()
                // The page shows update bubbles only inside the desktop app, and needs its version for them.
                .initialization_script(&format!("window.__CANOPY_SHELL__={{version:{:?}}};", app.package_info().version.to_string()))
                .on_navigation({
                    let app = app.handle().clone();
                    let server = server_url(&app).parse::<tauri::Url>().ok();
                    move |u| {
                        if !is_app_navigation(u, server.as_ref()) {
                            open_outside(u.clone());
                            return false;
                        }
                        if u.path() != "/__canopy/update"
                            || !server.as_ref().is_some_and(|server| u.origin() == server.origin())
                        {
                            return true;
                        }
                        let app = app.clone();
                        std::thread::spawn(move || install_update(&app));
                        false
                    }
                })
                .on_new_window(|u, _| {
                    open_outside(u);
                    tauri::webview::NewWindowResponse::Deny
                });
            // The page draws its own title bar and window controls; macOS keeps its traffic lights over the page.
            #[cfg(target_os = "macos")]
            let builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
            #[cfg(not(target_os = "macos"))]
            let builder = builder.decorations(false);
            #[cfg_attr(not(windows), allow(unused_variables))]
            let window = builder.build()?;
            #[cfg(windows)]
            let _ = window.with_webview(|wv| unsafe {
                use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
                use windows::core::Interface;
                if let Ok(core) = wv.controller().CoreWebView2() {
                    if let Ok(settings) = core.Settings().and_then(|s| s.cast::<ICoreWebView2Settings3>()) {
                        let _ = settings.SetAreBrowserAcceleratorKeysEnabled(false);
                    }
                }
            });

            let new = MenuItem::with_id(app, "new_chat", "New chat", true, None::<&str>)?;
            let open = MenuItem::with_id(app, "open", "Open", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&new, &open, &quit])?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Canopy")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "new_chat" => new_chat(app),
                    "open" => show_main(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;

            let mods = if cfg!(target_os = "macos") { Modifiers::SUPER | Modifiers::ALT } else { Modifiers::CONTROL | Modifiers::ALT };
            let combo = Shortcut::new(Some(mods), Code::Space);
            if let Err(e) = app.global_shortcut().on_shortcut(combo, |app, _, ev| {
                if ev.state == ShortcutState::Pressed {
                    new_chat(app);
                }
            }) {
                eprintln!("canopy: global shortcut registration failed: {e}");
            }

            let handle = app.handle().clone();
            std::thread::spawn(move || start(handle));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error building Canopy")
        .run(|app, e| {
            // Closing the window quits Canopy on both systems; stop the server it started on the way out.
            if let tauri::RunEvent::Exit = e {
                stop_server(app);
            }
            let _ = (app, e);
        });
}
