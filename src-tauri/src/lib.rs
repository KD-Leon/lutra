use std::{
    env, fs,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Mutex, OnceLock,
    },
    thread,
    time::Duration,
};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem},
    path::BaseDirectory,
    tray::TrayIconBuilder,
    AppHandle, Manager, RunEvent, State, Url, Wry,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

const DEFAULT_SITE: &str = if cfg!(debug_assertions) {
    "http://localhost:5174"
} else {
    "https://www.lutra.stream/welcome"
};
const PATH_MARK: &str = "__LUTRA_PATH__";

/// Set up by the script's terminal command, and holds the same port as this app.
const SCRIPT_LOGIN_ITEM: &str = "Library/LaunchAgents/com.lutra.bridge.plist";

struct BridgeProcess(Mutex<Option<Child>>);
struct LoginMenuItem(CheckMenuItem<Wry>);
/// True while the app is asking about a site, so a page can't stack up questions.
struct Asking(AtomicBool);

/// The folder the bridge script keeps its site list, settings and log in.
fn bridge_home() -> Option<PathBuf> {
    env::var_os("LUTRA_BRIDGE_HOME")
        .map(PathBuf::from)
        .or_else(|| env::var_os("HOME").map(|home| PathBuf::from(home).join(".lutra-bridge")))
}

fn bridge_script(app: &AppHandle) -> Result<PathBuf, String> {
    if cfg!(debug_assertions) {
        return Ok(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../bridge/lutra-bridge.mjs"));
    }
    let script = app
        .path()
        .resolve("bridge/lutra-bridge.mjs", BaseDirectory::Resource)
        .map_err(|e| e.to_string())?;
    // The script only runs when node is given its real path, so resolve links.
    fs::canonicalize(&script).map_err(|e| format!("找不到 Bridge 脚本 {}: {e}", script.display()))
}

fn marked_path(output: &str) -> Option<String> {
    let path = output.split(PATH_MARK).nth(1)?.trim();
    (!path.is_empty()).then(|| path.to_string())
}

/// Apps opened from Finder get a minimal PATH, so ask the login shell for the
/// one that has node, codex and claude on it.
fn login_shell_path() -> Option<String> {
    let shell = env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    let mut child = Command::new(shell)
        .args(["-ilc", &format!("printf '{PATH_MARK}%s{PATH_MARK}' \"$PATH\"")])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let (sender, receiver) = mpsc::channel();
    thread::spawn(move || {
        let mut output = Vec::new();
        let _ = std::io::Read::read_to_end(&mut stdout, &mut output);
        let _ = sender.send(output);
    });
    let output = receiver.recv_timeout(Duration::from_secs(5)).ok();
    let _ = child.kill();
    let _ = child.wait();
    marked_path(&String::from_utf8_lossy(&output?))
}

fn search_path() -> String {
    // Asking the login shell can take seconds, and the answer does not change while the app runs.
    static CACHED: OnceLock<String> = OnceLock::new();
    CACHED
        .get_or_init(|| {
            let inherited = env::var("PATH").unwrap_or_default();
            let shell = login_shell_path().unwrap_or_default();
            [shell.as_str(), inherited.as_str(), "/opt/homebrew/bin", "/usr/local/bin"]
                .into_iter()
                .filter(|part| !part.is_empty())
                .collect::<Vec<_>>()
                .join(":")
        })
        .clone()
}

fn log_file() -> Option<fs::File> {
    let home = bridge_home()?;
    fs::create_dir_all(&home).ok()?;
    fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(home.join("log.txt"))
        .ok()
}

fn log_output() -> Stdio {
    log_file().map_or_else(Stdio::null, Stdio::from)
}

fn log_error(error: &str) {
    eprintln!("{error}");
    if let Some(mut log) = log_file() {
        let _ = std::io::Write::write_all(&mut log, format!("{error}\n").as_bytes());
    }
}

/// env resolves node with the PATH set here, not the one this app was given.
fn script_command(script: &Path, path: &str) -> Command {
    let mut command = Command::new("/usr/bin/env");
    command.arg("node").arg(script).env("PATH", path);
    command
}

/// Replaces the script's login item with this app's, so only one bridge wants the port.
fn take_over_login_item(app: &AppHandle, script: &Path, path: &str) -> Result<(), String> {
    let installed = env::var_os("HOME").is_some_and(|home| Path::new(&home).join(SCRIPT_LOGIN_ITEM).exists());
    if cfg!(debug_assertions) || !installed {
        return Ok(());
    }
    // Enable ours first: a failure must not leave the user with neither.
    app.autolaunch().enable().map_err(|e| format!("无法设置登录时启动: {e}"))?;
    let status = script_command(script, path)
        .arg("remove")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(log_output())
        .status()
        .map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("无法移除命令行版的登录启动项".to_string())
    }
}

fn start_bridge(app: &AppHandle, state: &BridgeProcess) -> Result<(), String> {
    let mut process = state
        .0
        .lock()
        .map_err(|_| "Bridge 状态锁不可用".to_string())?;
    if let Some(child) = process.as_mut() {
        if child.try_wait().map_err(|e| e.to_string())?.is_none() {
            return Ok(());
        }
    }
    let script = bridge_script(app)?;
    let path = search_path();
    if let Err(error) = take_over_login_item(app, &script, &path) {
        log_error(&error);
    }
    let child = script_command(&script, &path)
        .args(["serve", "--with-parent"])
        .stdin(Stdio::piped())
        .stdout(log_output())
        .stderr(log_output())
        .spawn()
        .map_err(|e| format!("无法启动本地 Bridge: {e}"))?;
    *process = Some(child);
    Ok(())
}

/// Reading the shell's PATH can take seconds, so never start on the UI thread.
fn start_in_background(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || {
        if let Err(error) = start_bridge(&app, &app.state::<BridgeProcess>()) {
            log_error(&error);
        }
        show_login_setting(&app);
    });
}

fn stop_bridge(state: &BridgeProcess) {
    if let Ok(mut process) = state.0.lock() {
        if let Some(mut child) = process.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

/// Never call this while holding the process lock: it waits for the UI thread.
fn show_login_setting(app: &AppHandle) {
    let enabled = app.autolaunch().is_enabled().unwrap_or(false);
    let _ = app.state::<LoginMenuItem>().0.set_checked(enabled);
}

fn toggle_login_setting(app: &AppHandle) {
    let login = app.autolaunch();
    let result = if login.is_enabled().unwrap_or(false) { login.disable() } else { login.enable() };
    if let Err(error) = result {
        log_error(&format!("无法更改登录时启动: {error}"));
    }
    show_login_setting(app);
}

/// The site a `lutra://connect?site=…` link asks for. Any page can open such a
/// link, so this only reads the request; the user still has to agree.
fn requested_site(link: &Url) -> Option<String> {
    if link.scheme() != "lutra" || link.host_str() != Some("connect") {
        return None;
    }
    let (_, address) = link.query_pairs().find(|(key, _)| key == "site")?;
    let site = Url::parse(&address).ok()?;
    let local = matches!(site.host_str(), Some("localhost" | "127.0.0.1"));
    (site.scheme() == "https" || (site.scheme() == "http" && local)).then(|| site.origin().ascii_serialization())
}

fn is_allowed(site: &str) -> bool {
    bridge_home()
        .and_then(|home| fs::read_to_string(home.join("sites.json")).ok())
        .and_then(|sites| serde_json::from_str::<Vec<String>>(&sites).ok())
        .is_some_and(|sites| sites.iter().any(|allowed| allowed == site))
}

fn allow_site(app: &AppHandle, site: &str) -> Result<(), String> {
    let status = script_command(&bridge_script(app)?, &search_path())
        .args(["allow", site])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(log_output())
        .status()
        .map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("无法允许 {site}"))
    }
}

fn connect_site(app: &AppHandle, site: &str) {
    if !is_allowed(site) {
        let agreed = app
            .dialog()
            .message(format!("{site}\n\n允许后，这个网站可以通过这台电脑上的 Codex 和 Claude Code 生成回答，会消耗你的用量。请只允许你信任的网站。"))
            .title("允许这个网站使用本机 AI？")
            .buttons(MessageDialogButtons::OkCancelCustom("允许".into(), "不允许".into()))
            .blocking_show();
        if !agreed {
            return;
        }
        if let Err(error) = allow_site(app, site) {
            log_error(&error);
            app.dialog()
                .message("没能保存这个网站。具体原因记录在 ~/.lutra-bridge/log.txt。")
                .title("连接失败")
                .blocking_show();
            return;
        }
    }
    start_in_background(app);
}

fn open_links(app: &AppHandle, links: &[Url]) {
    let Some(site) = links.iter().find_map(requested_site) else { return };
    if app.state::<Asking>().0.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    thread::spawn(move || {
        connect_site(&app, &site);
        app.state::<Asking>().0.store(false, Ordering::SeqCst);
    });
}

fn latest_site(sites: &str) -> Option<String> {
    serde_json::from_str::<Vec<String>>(sites)
        .ok()?
        .into_iter()
        .rev()
        .find(|site| site.starts_with("https://") || site.starts_with("http://"))
}

/// The site connected most recently, so self-hosted users get their own.
fn site_to_open() -> String {
    bridge_home()
        .and_then(|home| fs::read_to_string(home.join("sites.json")).ok())
        .and_then(|sites| latest_site(&sites))
        .unwrap_or_else(|| DEFAULT_SITE.to_string())
}

#[tauri::command(async)]
fn bridge_start(app: AppHandle, state: State<'_, BridgeProcess>) -> Result<(), String> {
    start_bridge(&app, &state)
}

#[tauri::command]
fn bridge_stop(state: State<'_, BridgeProcess>) {
    stop_bridge(&state);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default()
        .manage(BridgeProcess(Mutex::new(None)))
        .manage(Asking(AtomicBool::new(false)))
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            let _ = app.get_webview_window("main").map(|window| window.show());
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![bridge_start, bridge_stop]);

    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ));
    }

    builder
        .setup(|app| {
            let handle = app.handle().clone();
            let start = MenuItem::with_id(app, "start", "启动 Bridge", true, None::<&str>)?;
            let stop = MenuItem::with_id(app, "stop", "停止 Bridge", true, None::<&str>)?;
            let open = MenuItem::with_id(app, "open", "打开 Lutra", true, None::<&str>)?;
            let login = CheckMenuItem::with_id(app, "login", "登录时启动", true, false, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&start, &stop, &open, &login, &quit])?;
            app.manage(LoginMenuItem(login));
            let mut tray = TrayIconBuilder::with_id("kern-bridge").menu(&menu);
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.on_menu_event(move |_tray, event| match event.id().as_ref() {
                "start" => start_in_background(&handle),
                "stop" => stop_bridge(&handle.state::<BridgeProcess>()),
                "open" => {
                    let _ = Command::new("open").arg(site_to_open()).spawn();
                }
                "login" => toggle_login_setting(&handle),
                "quit" => handle.exit(0),
                _ => {}
            })
            .build(app)?;
            start_in_background(app.handle());

            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| open_links(&handle, &event.urls()));
            // The link that launched the app may have arrived before the listener.
            if let Ok(Some(links)) = app.deep_link().get_current() {
                open_links(app.handle(), &links);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while running Kern Bridge")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                stop_bridge(&app.state::<BridgeProcess>());
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_path_between_markers_despite_shell_startup_output() {
        let output = format!("Welcome!\n{PATH_MARK}/opt/homebrew/bin:/usr/bin{PATH_MARK}\nbye");
        assert_eq!(marked_path(&output).as_deref(), Some("/opt/homebrew/bin:/usr/bin"));
        assert_eq!(marked_path("no markers"), None);
        assert_eq!(marked_path(&format!("{PATH_MARK}{PATH_MARK}")), None);
    }

    #[test]
    fn reads_only_web_origins_from_connect_links() {
        let site = |link: &str| requested_site(&Url::parse(link).unwrap());
        assert_eq!(site("lutra://connect?site=https%3A%2F%2Fnotes.example%2Fnote%2F1").as_deref(), Some("https://notes.example"));
        assert_eq!(site("lutra://connect?site=http%3A%2F%2Flocalhost%3A5174").as_deref(), Some("http://localhost:5174"));
        assert_eq!(site("lutra://connect?site=https%3A%2F%2Ftrusted.example%40evil.example").as_deref(), Some("https://evil.example"));
        assert_eq!(site("lutra://connect?site=http%3A%2F%2Fnotes.example"), None);
        assert_eq!(site("lutra://connect?site=file%3A%2F%2F%2Fetc%2Fpasswd"), None);
        assert_eq!(site("lutra://connect"), None);
        assert_eq!(site("lutra://start?site=https%3A%2F%2Fnotes.example"), None);
    }

    #[test]
    fn opens_the_most_recent_web_site_only() {
        assert_eq!(latest_site(r#"["https://a.example","https://b.example"]"#).as_deref(), Some("https://b.example"));
        assert_eq!(latest_site(r#"["https://a.example","file:///etc/passwd"]"#).as_deref(), Some("https://a.example"));
        assert_eq!(latest_site("[]"), None);
        assert_eq!(latest_site("not json"), None);
    }
}
