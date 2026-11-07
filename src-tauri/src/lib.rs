use std::{
    net::{SocketAddr, TcpStream, ToSocketAddrs},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering::SeqCst},
        Mutex,
    },
    thread::sleep,
    time::{Duration, Instant},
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

const DEFAULT_URL: &str = "http://127.0.0.1:8790";

struct ServerChild(Mutex<Option<Child>>);

static STARTING: AtomicBool = AtomicBool::new(false);
static UPDATING: AtomicBool = AtomicBool::new(false);

struct StartGuard;
impl Drop for StartGuard {
    fn drop(&mut self) {
        STARTING.store(false, SeqCst);
    }
}

/// Stops the server this app started (the macOS standalone server) and its whole process tree.
/// A server run by the Windows task or the macOS launch agent is not ours and keeps running.
fn stop_server(app: &AppHandle) {
    let Some(mut c) = app.state::<ServerChild>().0.lock().unwrap().take() else { return };
    let pid = c.id();
    #[cfg(windows)]
    {
        let _ = quiet(Command::new("taskkill").args(["/PID", &pid.to_string(), "/T", "/F"])).output();
    }
    #[cfg(unix)]
    {
        // Claude children run detached in their own session, so collect them before the server exits.
        let mut pids = vec![pid];
        let mut i = 0;
        while i < pids.len() {
            let out = Command::new("pgrep").args(["-P", &pids[i].to_string()]).output().map(|o| o.stdout).unwrap_or_default();
            pids.extend(String::from_utf8_lossy(&out).split_whitespace().filter_map(|p| p.parse::<u32>().ok()));
            i += 1;
        }
        let _ = Command::new("kill").args(["-TERM", &pid.to_string()]).status();
        let deadline = Instant::now() + Duration::from_secs(5);
        while c.try_wait().ok().flatten().is_none() && Instant::now() < deadline {
            sleep(Duration::from_millis(100));
        }
        for p in &pids[1..] {
            let _ = Command::new("kill").args(["-KILL", &p.to_string()]).stderr(Stdio::null()).status();
        }
    }
    let _ = c.kill();
    let _ = c.wait();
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

fn hostport(url: &str) -> &str {
    url.split("://").nth(1).unwrap_or("").split('/').next().unwrap_or("")
}

fn host(url: &str) -> &str {
    let hp = hostport(url);
    match hp.strip_prefix('[') {
        Some(v6) => v6.split(']').next().unwrap_or(""),
        None => hp.split(':').next().unwrap_or(""),
    }
}

fn is_loopback(url: &str) -> bool {
    matches!(host(url).to_ascii_lowercase().as_str(), "127.0.0.1" | "localhost" | "::1")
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
    ]
    .into_iter()
    .fold(CapabilityBuilder::new("titlebar-server").remote(format!("{scheme}://{h}:*")).window("main"), |c, p| c.permission(p))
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

fn ipv4_first(mut addrs: Vec<SocketAddr>) -> Vec<SocketAddr> {
    addrs.sort_by_key(|a| a.is_ipv6());
    addrs
}

fn server_token(app: &AppHandle, url: &str) -> Option<String> {
    if is_loopback(url) {
        return None;
    }
    let p = app.path().app_config_dir().ok()?.join("server.json");
    let v = serde_json::from_str::<serde_json::Value>(&std::fs::read_to_string(p).ok()?).ok()?;
    v["token"].as_str().filter(|t| !t.is_empty()).map(String::from)
}

fn url_encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// The /healthz reply: Some(body) when the server answers 200.
fn health_body(url: &str) -> Option<String> {
    use std::io::{Read, Write};
    let hp = hostport(url);
    let addr = if hp.contains(':') { hp.to_string() } else { format!("{hp}:80") };
    let found = addr.to_socket_addrs().ok()?;
    for sa in ipv4_first(found.collect()) {
        let Ok(mut s) = TcpStream::connect_timeout(&sa, Duration::from_secs(1)) else { continue };
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        let req = format!("GET /healthz HTTP/1.0\r\nHost: {hp}\r\nConnection: close\r\n\r\n");
        if s.write_all(req.as_bytes()).is_err() {
            continue;
        }
        let mut raw = Vec::new();
        let _ = Read::take(&mut s, 64 * 1024).read_to_end(&mut raw);
        let text = String::from_utf8_lossy(&raw).to_string();
        if text.lines().next().map(|l| l.contains(" 200")).unwrap_or(false) {
            return Some(text.split_once("\r\n\r\n").map(|(_, b)| b.to_string()).unwrap_or_default());
        }
    }
    None
}

fn healthy(url: &str) -> bool {
    health_body(url).is_some()
}

/// The version a /healthz body reports. Servers older than the handshake report none.
fn body_version(body: &str) -> Option<String> {
    serde_json::from_str::<serde_json::Value>(body).ok()?["version"].as_str().map(String::from)
}

/// A server that reports another release restarts so it runs this app's files. A checkout ("dev") and a server from
/// before the handshake (no version) are left alone: a restart would bring back the same files and end every running chat.
/// deploy/install-server.ps1 does the one restart that moves a task onto the installed app.
fn needs_restart(server: Option<&str>, app: &str) -> bool {
    matches!(server, Some(v) if v != "dev" && v != app)
}

fn port_of(url: &str) -> u16 {
    hostport(url).rsplit(':').next().and_then(|p| p.parse::<u16>().ok()).unwrap_or(8790)
}

/// "Agent Watch Server" is the task name on old installs.
#[cfg(windows)]
const TASKS: [&str; 2] = ["Canopy Server", "Agent Watch Server"];

/// Windows: ends the server task and the process listening on the port, by PID, so its files under the install
/// folder are free for the installer. Never stops node by image name.
#[cfg(windows)]
fn stop_task_server(url: &str) {
    for t in TASKS {
        let _ = quiet(Command::new("schtasks").args(["/End", "/TN", t])).output();
    }
    let ps = format!(
        "Get-NetTCPConnection -LocalPort {} -State Listen -ErrorAction SilentlyContinue | ForEach-Object {{ Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }}",
        port_of(url)
    );
    let _ = quiet(Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", &ps])).output();
}

/// Waits until the server answers with this app's version.
fn wait_version(url: &str, version: &str, secs: u64) -> bool {
    let deadline = Instant::now() + Duration::from_secs(secs);
    while Instant::now() < deadline {
        if health_body(url).and_then(|b| body_version(&b)).as_deref() == Some(version) {
            return true;
        }
        sleep(Duration::from_millis(500));
    }
    false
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

/// The newest Node that nvm installed, since a Dock-launched app does not get nvm's PATH.
fn nvm_bin(home: &str) -> Option<PathBuf> {
    let mut best: Option<(Vec<u64>, PathBuf)> = None;
    for e in std::fs::read_dir(PathBuf::from(home).join(".nvm/versions/node")).ok()?.flatten() {
        let version: Vec<u64> = e.file_name().to_string_lossy().trim_start_matches('v').split('.').filter_map(|p| p.parse().ok()).collect();
        let bin = e.path().join("bin");
        if bin.join("node").exists() && best.as_ref().map_or(true, |(v, _)| version > *v) {
            best = Some((version, bin));
        }
    }
    best.map(|(_, bin)| bin)
}

fn find_node() -> PathBuf {
    if cfg!(target_os = "macos") {
        for p in ["/opt/homebrew/bin/node", "/usr/local/bin/node"] {
            if std::path::Path::new(p).exists() {
                return p.into();
            }
        }
        if let Some(bin) = nvm_bin(&std::env::var("HOME").unwrap_or_default()) {
            return bin.join("node");
        }
    }
    "node".into()
}

/// The links the page may hand to the system browser or app: the set web/src/safeHref.ts lets through.
fn opens_outside(u: &tauri::Url) -> bool {
    matches!(u.scheme(), "http" | "https" | "mailto") || (u.scheme() == "obsidian" && u.host_str() == Some("open"))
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
    let port = port_of(url);
    let mut cmd = Command::new(find_node());
    cmd.arg(&script)
        .env("PORT", port.to_string())
        .env("HOST", "127.0.0.1")
        .env("CANOPY_DATA", data.join("data"))
        .env("CANOPY_SESSIONS", data.join("sessions"))
        .env("CANOPY_CONFIG", data.join("config.json"))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if cfg!(target_os = "macos") {
        cmd.env("CANOPY_STANDALONE", "1");
        // Apps opened from the Dock get a short PATH; add the usual CLI folders so gh, claude and codex are found.
        let home = std::env::var("HOME").unwrap_or_default();
        let path = std::env::var("PATH").unwrap_or_default();
        let nvm = nvm_bin(&home).map(|b| format!("{}:", b.display())).unwrap_or_default();
        cmd.env("PATH", format!("/opt/homebrew/bin:/usr/local/bin:{home}/.local/bin:{home}/.npm-global/bin:{nvm}{path}"));
    }
    quiet(&mut cmd)
        .spawn()
        .map_err(|e| format!("Could not start node ({e}). Install Node.js and relaunch Canopy."))
}

/// Restarts the local server so it runs the files this app installed. Never stops node by image name.
fn restart_local_server(app: &AppHandle, url: &str) {
    let version = app.package_info().version.to_string();
    #[cfg(windows)]
    {
        stop_task_server(url);
        if TASKS.iter().any(|t| quiet(Command::new("schtasks").args(["/Run", "/TN", t])).status().map(|s| s.success()).unwrap_or(false))
            && wait_version(url, &version, 20)
        {
            return;
        }
    }
    #[cfg(target_os = "macos")]
    {
        let uid = String::from_utf8_lossy(&Command::new("id").arg("-u").output().map(|o| o.stdout).unwrap_or_default()).trim().to_string();
        let ok = Command::new("launchctl").args(["kickstart", "-k", &format!("gui/{uid}/com.canopy.server")]).status().map(|s| s.success()).unwrap_or(false);
        if ok && wait_version(url, &version, 20) {
            return;
        }
    }
    // No task or launch agent owns it: stop the child this app started, or start the bundled server.
    stop_server(app);
    if healthy(url) {
        return;
    }
    if let Ok(child) = spawn_server(app, url) {
        *app.state::<ServerChild>().0.lock().unwrap() = Some(child);
        wait_healthy(url, 20);
    }
}

fn ensure_server(app: &AppHandle, url: &str) -> Result<(), String> {
    if healthy(url) {
        return Ok(());
    }
    if !is_loopback(url) {
        return if wait_healthy(url, 30) { Ok(()) } else { Err(format!("Canopy server at {url} is not answering.")) };
    }
    #[cfg(windows)]
    {
        let _ = TASKS.iter().any(|t| quiet(Command::new("schtasks").args(["/Run", "/TN", t])).status().map(|s| s.success()).unwrap_or(false));
        if wait_healthy(url, 15) {
            return Ok(());
        }
    }
    #[cfg(target_os = "macos")]
    {
        let plist = std::env::var("HOME").map(|h| PathBuf::from(h).join("Library/LaunchAgents/com.canopy.server.plist"));
        if plist.map(|p| p.exists()).unwrap_or(false) {
            let uid = String::from_utf8_lossy(&Command::new("id").arg("-u").output().map(|o| o.stdout).unwrap_or_default()).trim().to_string();
            let _ = Command::new("launchctl").args(["kickstart", &format!("gui/{uid}/com.canopy.server")]).output();
            if wait_healthy(url, 15) {
                return Ok(());
            }
        }
    }
    stop_server(app);
    let child = spawn_server(app, url)?;
    *app.state::<ServerChild>().0.lock().unwrap() = Some(child);
    if wait_healthy(url, 20) {
        Ok(())
    } else {
        Err(format!("Canopy server did not start at {url}."))
    }
}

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
        let mut builder = app.updater_builder().endpoints(vec![endpoint])?.timeout(Duration::from_secs(15)).on_before_exit(move || {
            stop_server(&before_exit);
            #[cfg(windows)]
            if is_loopback(&server) {
                stop_task_server(&server);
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
            if is_loopback(&url) {
                let version = app.package_info().version.to_string();
                if needs_restart(health_body(&url).and_then(|b| body_version(&b)).as_deref(), &version) {
                    restart_local_server(&app, &url);
                }
            }
            if !is_loopback(&url) {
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
                let window_menu = SubmenuBuilder::new(app, "Window").item(&close_tab).minimize().build()?;
                app.set_menu(MenuBuilder::new(app).items(&[&app_menu, &edit, &window_menu]).build()?)?;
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
                    move |u| {
                        // obsidian: and mailto: links open in the same frame, which the webview cannot load.
                        if matches!(u.scheme(), "obsidian" | "mailto") {
                            open_outside(u.clone());
                            return false;
                        }
                        if u.path() != "/__canopy/update" {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_is_encoded() {
        assert_eq!(url_encode("ab-1_.~"), "ab-1_.~");
        assert_eq!(url_encode("a b&c"), "a%20b%26c");
    }

    #[test]
    fn loopback_is_the_whole_host_name() {
        for u in ["http://127.0.0.1:8790", "http://localhost", "http://LOCALHOST:8790/x", "http://[::1]:8790"] {
            assert!(is_loopback(u), "{u}");
        }
        for u in ["http://localhost.example.com:8790", "http://127.0.0.1.example.com:8790", "http://MAIN-PC:8790", "http://[::2]:8790"] {
            assert!(!is_loopback(u), "{u}");
        }
    }

    #[test]
    fn newest_nvm_node_is_found() {
        let home = std::env::temp_dir().join(format!("canopy-nvm-test-{}", std::process::id()));
        for v in ["v9.0.0", "v24.1.0", "v22.12.0"] {
            let bin = home.join(".nvm/versions/node").join(v).join("bin");
            std::fs::create_dir_all(&bin).unwrap();
            std::fs::write(bin.join("node"), "").unwrap();
        }
        let found = nvm_bin(home.to_str().unwrap());
        let _ = std::fs::remove_dir_all(&home);
        assert_eq!(found, Some(home.join(".nvm/versions/node/v24.1.0/bin")));
        assert_eq!(nvm_bin("/no/such/home"), None);
    }

    #[test]
    fn only_safe_links_leave_the_app() {
        for u in ["https://github.com/x", "http://127.0.0.1:8790/?chat=a", "mailto:a@b.c", "obsidian://open?vault=V&file=F"] {
            assert!(opens_outside(&u.parse().unwrap()), "{u}");
        }
        for u in ["file:///Applications/Calculator.app", "javascript:alert(1)", "obsidian://advanced-uri?x=1", "smb://host/share"] {
            assert!(!opens_outside(&u.parse().unwrap()), "{u}");
        }
    }

    #[test]
    fn version_handshake() {
        assert!(!needs_restart(Some("0.3.14"), "0.3.14"));
        assert!(needs_restart(Some("0.3.13"), "0.3.14"));
        assert!(!needs_restart(Some("dev"), "0.3.14"));
        assert!(!needs_restart(None, "0.3.14"));
        assert_eq!(body_version(r#"{"ok":true,"version":"0.3.14","sessions":2}"#).as_deref(), Some("0.3.14"));
        assert_eq!(body_version(r#"{"ok":true,"sessions":2}"#), None);
        assert_eq!(body_version("not json"), None);
    }

    #[test]
    fn ipv4_sorted_before_ipv6() {
        let v6: SocketAddr = "[fe80::1]:8790".parse().unwrap();
        let v4: SocketAddr = "192.168.1.20:8790".parse().unwrap();
        let v6b: SocketAddr = "[fe80::2]:8790".parse().unwrap();
        assert_eq!(ipv4_first(vec![v6, v6b, v4]), vec![v4, v6, v6b]);
    }
}
