use std::{
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::Mutex,
    thread::sleep,
    time::{Duration, Instant},
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_updater::UpdaterExt;
use tauri_plugin_window_state::StateFlags;

const DEFAULT_URL: &str = "http://127.0.0.1:8790";

struct ServerChild(Mutex<Option<Child>>);

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn hostport(url: &str) -> &str {
    url.split("://").nth(1).unwrap_or("").split('/').next().unwrap_or("")
}

fn is_loopback(url: &str) -> bool {
    let h = hostport(url);
    h.starts_with("127.0.0.1") || h.starts_with("localhost") || h.starts_with("[::1]")
}

fn server_url(app: &AppHandle) -> String {
    let cfg = app.path().app_config_dir().ok().map(|d| d.join("server.json"));
    let url = cfg
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v["url"].as_str().map(|s| s.trim_end_matches('/').to_string()));
    match url {
        Some(u) if !(cfg!(target_os = "macos") && !is_loopback(&u)) => u,
        _ => DEFAULT_URL.to_string(),
    }
}

fn healthy(url: &str) -> bool {
    use std::io::{Read, Write};
    use std::net::{TcpStream, ToSocketAddrs};
    let hp = hostport(url);
    let addr = if hp.contains(':') { hp.to_string() } else { format!("{hp}:80") };
    let Some(sa) = addr.to_socket_addrs().ok().and_then(|mut a| a.next()) else { return false };
    let Ok(mut s) = TcpStream::connect_timeout(&sa, Duration::from_secs(2)) else { return false };
    let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
    let req = format!("GET /healthz HTTP/1.0\r\nHost: {hp}\r\nConnection: close\r\n\r\n");
    if s.write_all(req.as_bytes()).is_err() {
        return false;
    }
    let mut buf = [0u8; 16];
    let n = s.read(&mut buf).unwrap_or(0);
    std::str::from_utf8(&buf[..n]).map(|t| t.contains(" 200")).unwrap_or(false)
}

fn wait_healthy(url: &str, secs: u64) -> bool {
    let end = Instant::now() + Duration::from_secs(secs);
    while Instant::now() < end {
        if healthy(url) {
            return true;
        }
        sleep(Duration::from_millis(500));
    }
    healthy(url)
}

fn find_node() -> PathBuf {
    if cfg!(target_os = "macos") {
        for p in ["/opt/homebrew/bin/node", "/usr/local/bin/node"] {
            if std::path::Path::new(p).exists() {
                return p.into();
            }
        }
    }
    "node".into()
}

fn quiet(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd
}

fn spawn_server(app: &AppHandle, url: &str) -> Result<Child, String> {
    let res = app.path().resource_dir().map_err(|e| e.to_string())?;
    let script = res.join("server").join("server.mjs");
    let script = PathBuf::from(script.to_string_lossy().trim_start_matches(r"\\?\").to_string());
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let port = hostport(url).rsplit(':').next().and_then(|p| p.parse::<u16>().ok()).unwrap_or(8790);
    let mut cmd = Command::new(find_node());
    cmd.arg(&script)
        .env("PORT", port.to_string())
        .env("HOST", "127.0.0.1")
        .env("AGENT_WATCH_DATA", data.join("data"))
        .env("AGENT_WATCH_SESSIONS", data.join("sessions"))
        .env("CANOPY_CONFIG", data.join("config.json"))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if cfg!(target_os = "macos") {
        cmd.env("CANOPY_STANDALONE", "1");
    }
    quiet(&mut cmd)
        .spawn()
        .map_err(|e| format!("Could not start node ({e}). Install Node.js and relaunch Canopy."))
}

fn ensure_server(app: &AppHandle, url: &str) -> Result<(), String> {
    if healthy(url) {
        return Ok(());
    }
    if !is_loopback(url) {
        return Err(format!("Canopy server at {url} is not answering."));
    }
    if cfg!(windows) {
        let _ = quiet(Command::new("schtasks").args(["/Run", "/TN", "Agent Watch Server"])).output();
        if wait_healthy(url, 15) {
            return Ok(());
        }
    }
    let child = spawn_server(app, url)?;
    *app.state::<ServerChild>().0.lock().unwrap() = Some(child);
    if wait_healthy(url, 20) {
        Ok(())
    } else {
        Err(format!("Canopy server did not start at {url}."))
    }
}

fn check_update(app: &AppHandle, url: &str) {
    let Ok(endpoint) = format!("{url}/api/shell-update/latest.json").parse() else { return };
    let found = tauri::async_runtime::block_on(async {
        let updater = app.updater_builder().endpoints(vec![endpoint])?.build()?;
        updater.check().await
    });
    let Ok(Some(update)) = found else { return };
    let yes = app
        .dialog()
        .message(format!("Canopy {} is ready. Restart to update?", update.version))
        .title("Canopy update")
        .buttons(MessageDialogButtons::YesNo)
        .blocking_show();
    if yes && tauri::async_runtime::block_on(update.download_and_install(|_, _| {}, || {})).is_ok() {
        app.restart();
    }
}

fn start(app: AppHandle) {
    let url = server_url(&app);
    match ensure_server(&app, &url) {
        Ok(()) => {
            if let (Some(w), Ok(u)) = (app.get_webview_window("main"), url.parse()) {
                let _ = w.navigate(u);
            }
            loop {
                check_update(&app, &url);
                sleep(Duration::from_secs(4 * 3600));
            }
        }
        Err(msg) => {
            if let Some(w) = app.get_webview_window("main") {
                let js = format!("document.getElementById('err').textContent={}", serde_json::to_string(&msg).unwrap());
                let _ = w.eval(&js);
            }
        }
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_main(app)))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .manage(ServerChild(Mutex::new(None)))
        .setup(|app| {
            let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Canopy")
                .inner_size(1280.0, 820.0);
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

            let open = MenuItem::with_id(app, "open", "Open", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Canopy")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "open" => show_main(app),
                    "quit" => {
                        if let Some(mut c) = app.state::<ServerChild>().0.lock().unwrap().take() {
                            let _ = c.kill();
                        }
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;

            let handle = app.handle().clone();
            std::thread::spawn(move || start(handle));
            Ok(())
        })
        .on_window_event(|w, e| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                let _ = w.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("error building Canopy")
        .run(|app, e| {
            // macOS: clicking the dock icon brings the hidden window back.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = e {
                show_main(app);
            }
            let _ = (app, e);
        });
}
