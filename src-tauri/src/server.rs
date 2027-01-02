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
use tauri::{AppHandle, Manager};

use crate::url::{hostport, is_loopback, port_of};

pub(crate) const DEFAULT_URL: &str = "http://127.0.0.1:8790";

pub(crate) struct ServerChild(pub(crate) Mutex<Option<Child>>);

pub(crate) static STARTING: AtomicBool = AtomicBool::new(false);

pub(crate) struct StartGuard;
impl Drop for StartGuard {
    fn drop(&mut self) {
        STARTING.store(false, SeqCst);
    }
}

/// Stops the server this app started (the macOS standalone server) and its whole process tree.
/// A server run by the Windows task or the macOS launch agent is not ours and keeps running.
pub(crate) fn stop_server(app: &AppHandle) {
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

/// server.json may start with a UTF-8 BOM (Windows PowerShell 5.1 writes one); serde_json rejects it.
fn parse_json(s: &str) -> Option<serde_json::Value> {
    serde_json::from_str(s.trim_start_matches('\u{feff}')).ok()
}

fn read_json(p: &std::path::Path) -> Option<serde_json::Value> {
    parse_json(&std::fs::read_to_string(p).ok()?)
}

pub(crate) fn server_url(app: &AppHandle) -> String {
    let cfg = app.path().app_config_dir().ok().map(|d| d.join("server.json"));
    let url = cfg
        .and_then(|p| read_json(&p))
        .and_then(|v| v["url"].as_str().map(|s| s.trim_end_matches('/').to_string()));
    match url {
        Some(u) if !(cfg!(target_os = "macos") && !is_loopback(&u)) => u,
        _ => DEFAULT_URL.to_string(),
    }
}

pub(crate) fn ipv4_first(mut addrs: Vec<SocketAddr>) -> Vec<SocketAddr> {
    addrs.sort_by_key(|a| a.is_ipv6());
    addrs
}

// The token belongs to the URL server.json names; when server_url fell back to the local default (macOS refuses LAN URLs), there is none.
fn token_of(json: &str, url: &str) -> Option<String> {
    let v = parse_json(json)?;
    if v["url"].as_str()?.trim_end_matches('/') != url {
        return None;
    }
    v["token"].as_str().filter(|t| !t.is_empty()).map(String::from)
}

/// A token in server.json means the server is somewhere else, even when the URL is loopback (an SSH tunnel).
pub(crate) fn server_token(app: &AppHandle, url: &str) -> Option<String> {
    let p = app.path().app_config_dir().ok()?.join("server.json");
    token_of(&std::fs::read_to_string(p).ok()?, url)
}

pub(crate) fn is_remote(url: &str, key: Option<&str>) -> bool {
    !is_loopback(url) || key.is_some()
}

/// The /healthz reply: Some(body) when the server answers 200.
pub(crate) fn health_body(url: &str) -> Option<String> {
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

pub(crate) fn healthy(url: &str) -> bool {
    health_body(url).is_some()
}

/// The version a /healthz body reports. Servers older than the handshake report none.
pub(crate) fn body_version(body: &str) -> Option<String> {
    serde_json::from_str::<serde_json::Value>(body).ok()?["version"].as_str().map(String::from)
}

/// major.minor.patch of a version, ignoring a leading "v" and any -pre or +build suffix.
fn semver_core(v: &str) -> Option<(u64, u64, u64)> {
    let mut it = v.trim_start_matches('v').split(['-', '+']).next()?.split('.');
    let mut n = || it.next()?.parse().ok();
    Some((n()?, n()?, n()?))
}

/// A server that reports an older release restarts so it runs this app's files; a newer one is left alone. A checkout ("dev") and a server from
/// before the handshake (no version) are left alone: a restart would bring back the same files and end every running chat.
/// deploy/install-server.ps1 does the one restart that moves a task onto the installed app.
pub(crate) fn needs_restart(server: Option<&str>, app: &str) -> bool {
    let pre = |v: &str| v.contains('-');
    match (server.and_then(semver_core), semver_core(app)) {
        // At an equal core a prerelease server is older than the release app.
        (Some(s), Some(a)) => s < a || (s == a && server.is_some_and(pre) && !pre(app)),
        _ => false,
    }
}

/// "Agent Watch Server" is the task name on old installs.
#[cfg(windows)]
const TASKS: [&str; 2] = ["Canopy Server", "Agent Watch Server"];

/// Windows: ends the server task and, given a local URL, the process listening on its port, by PID, so files under
/// the install folder are free for the installer. None skips the port, which a tunnel to another PC listens on.
/// Never stops node by image name.
#[cfg(windows)]
pub(crate) fn stop_task_server(local_url: Option<&str>) {
    for t in TASKS {
        let _ = quiet(Command::new("schtasks").args(["/End", "/TN", t])).output();
    }
    let Some(url) = local_url else { return };
    let ps = format!(
        "Get-NetTCPConnection -LocalPort {} -State Listen -ErrorAction SilentlyContinue | ForEach-Object {{ Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }}",
        port_of(url)
    );
    let _ = quiet(Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", &ps])).output();
}

/// Waits until the server answers with this app's version.
pub(crate) fn wait_version(url: &str, version: &str, secs: u64) -> bool {
    let deadline = Instant::now() + Duration::from_secs(secs);
    while Instant::now() < deadline {
        if health_body(url).and_then(|b| body_version(&b)).as_deref() == Some(version) {
            return true;
        }
        sleep(Duration::from_millis(500));
    }
    false
}

pub(crate) fn wait_healthy(url: &str, secs: u64) -> bool {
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

pub(crate) fn quiet(cmd: &mut Command) -> &mut Command {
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
pub(crate) fn restart_local_server(app: &AppHandle, url: &str) {
    let version = app.package_info().version.to_string();
    #[cfg(windows)]
    {
        stop_task_server(Some(url));
        if TASKS.iter().any(|t| quiet(Command::new("schtasks").args(["/Run", "/TN", t])).status().map(|s| s.success()).unwrap_or(false)) {
            wait_version(url, &version, OWNED_START_SECS);
            return;
        }
    }
    #[cfg(target_os = "macos")]
    {
        let uid = String::from_utf8_lossy(&Command::new("id").arg("-u").output().map(|o| o.stdout).unwrap_or_default()).trim().to_string();
        let ok = Command::new("launchctl").args(["kickstart", "-k", &format!("gui/{uid}/com.canopy.server")]).status().map(|s| s.success()).unwrap_or(false);
        if ok {
            wait_version(url, &version, OWNED_START_SECS);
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

/// A server owned by a task or launch agent keeps its own data folder. Right after login it can take minutes to load,
/// and a bundled server started beside it would take the port with an empty one.
const OWNED_START_SECS: u64 = 180;

fn wait_owned(url: &str) -> Result<(), String> {
    if wait_healthy(url, OWNED_START_SECS) { Ok(()) } else { Err(format!("Canopy server at {url} is not answering.")) }
}

pub(crate) fn ensure_server(app: &AppHandle, url: &str) -> Result<(), String> {
    if healthy(url) {
        return Ok(());
    }
    if is_remote(url, server_token(app, url).as_deref()) {
        return if wait_healthy(url, 30) { Ok(()) } else { Err(format!("Canopy server at {url} is not answering.")) };
    }
    #[cfg(windows)]
    {
        if TASKS.iter().any(|t| quiet(Command::new("schtasks").args(["/Run", "/TN", t])).status().map(|s| s.success()).unwrap_or(false)) {
            return wait_owned(url);
        }
    }
    #[cfg(target_os = "macos")]
    {
        let plist = std::env::var("HOME").map(|h| PathBuf::from(h).join("Library/LaunchAgents/com.canopy.server.plist"));
        if plist.map(|p| p.exists()).unwrap_or(false) {
            let uid = String::from_utf8_lossy(&Command::new("id").arg("-u").output().map(|o| o.stdout).unwrap_or_default()).trim().to_string();
            if Command::new("launchctl").args(["kickstart", &format!("gui/{uid}/com.canopy.server")]).status().map(|s| s.success()).unwrap_or(false) {
                return wait_owned(url);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_token_makes_a_loopback_url_remote() {
        let local = "http://localhost:8790";
        assert_eq!(token_of(r#"{"url":"http://localhost:8790","token":"abc"}"#, local), Some("abc".to_string()));
        assert_eq!(token_of(r#"{"url":"http://localhost:8790/","token":"abc"}"#, local), Some("abc".to_string()));
        assert_eq!(token_of("\u{feff}{\"url\":\"http://localhost:8790\",\"token\":\"abc\"}", local), Some("abc".to_string()));
        assert_eq!(token_of(r#"{"url":"http://localhost:8790","token":""}"#, local), None);
        assert_eq!(token_of(r#"{"url":"http://localhost:8790"}"#, local), None);
        assert_eq!(token_of(r#"{"url":"http://192.168.1.20:8790","token":"abc"}"#, local), None);
        assert_eq!(token_of(r#"{"token":"abc"}"#, local), None);
        assert!(is_remote("http://localhost:8790", Some("abc")));
        assert!(!is_remote("http://localhost:8790", None));
        assert!(!is_remote("http://127.0.0.1:8790", None));
        assert!(is_remote("http://192.168.1.20:8790", None));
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
    fn version_handshake() {
        assert!(!needs_restart(Some("0.3.14"), "0.3.14"));
        assert!(needs_restart(Some("0.3.13"), "0.3.14"));
        assert!(!needs_restart(Some("dev"), "0.3.14"));
        assert!(!needs_restart(None, "0.3.14"));
        assert!(!needs_restart(Some("0.3.18"), "0.3.17"));
        assert!(needs_restart(Some("0.3.9"), "0.3.10"));
        assert!(!needs_restart(Some("v0.3.18-rc.1"), "0.3.17"));
        assert!(needs_restart(Some("0.3.16+b5"), "0.3.17"));
        assert!(!needs_restart(Some("garbage"), "0.3.17"));
        assert!(needs_restart(Some("0.3.17-rc.1"), "0.3.17"));
        assert!(!needs_restart(Some("0.3.17"), "0.3.17"));
        assert_eq!(body_version(r#"{"ok":true,"version":"0.3.14","sessions":2}"#).as_deref(), Some("0.3.14"));
        assert_eq!(body_version(r#"{"ok":true,"sessions":2}"#), None);
        assert_eq!(body_version("not json"), None);
    }

    #[test]
    fn server_json_with_bom_parses() {
        let v = parse_json("\u{feff}{\"url\":\"http://MAIN-PC:8790\",\"token\":\"t\"}").unwrap();
        assert_eq!(v["url"].as_str(), Some("http://MAIN-PC:8790"));
        assert_eq!(v["token"].as_str(), Some("t"));
    }

    #[test]
    fn ipv4_sorted_before_ipv6() {
        let v6: SocketAddr = "[fe80::1]:8790".parse().unwrap();
        let v4: SocketAddr = "192.168.1.20:8790".parse().unwrap();
        let v6b: SocketAddr = "[fe80::2]:8790".parse().unwrap();
        assert_eq!(ipv4_first(vec![v6, v6b, v4]), vec![v4, v6, v6b]);
    }
}
