use std::{
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::Mutex,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager, State,
};

struct BridgeProcess(Mutex<Option<Child>>);

fn bridge_script(app: &AppHandle) -> Result<PathBuf, String> {
    let bundled = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("bridge/lutra-bridge.mjs");
    if bundled.exists() {
        return Ok(bundled);
    }
    std::env::current_dir()
        .map(|dir| dir.join("bridge/lutra-bridge.mjs"))
        .map_err(|e| e.to_string())
}

fn start_bridge(app: &AppHandle, state: &BridgeProcess) -> Result<(), String> {
    let mut process = state
        .0
        .lock()
        .map_err(|_| "Bridge 状态锁不可用".to_string())?;
    if let Some(child) = process.as_mut() {
        if child.try_wait().map_err(|e| e.to_string())?.is_none() { return Ok(()); }
    }
    let script = bridge_script(app)?;
    let child = Command::new("node")
        .arg(script)
        .arg("serve")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("无法启动本地 Bridge: {e}"))?;
    *process = Some(child);
    Ok(())
}

fn stop_bridge(state: &BridgeProcess) {
    if let Ok(mut process) = state.0.lock() {
        if let Some(mut child) = process.take() {
            let _ = child.kill();
        }
    }
}

#[tauri::command]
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
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            let _ = app.get_webview_window("main").map(|window| window.show());
        }))
        .plugin(tauri_plugin_deep_link::init())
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
            let open = MenuItem::with_id(app, "open", "打开 Kern", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&start, &stop, &open, &quit])?;
            TrayIconBuilder::with_id("kern-bridge")
                .menu(&menu)
                .on_menu_event(move |_tray, event| match event.id().as_ref() {
                    "start" => {
                        let state = handle.state::<BridgeProcess>();
                        let _ = start_bridge(&handle, &state);
                    }
                    "stop" => stop_bridge(&handle.state::<BridgeProcess>()),
                    "open" => {
                        let _ = Command::new("open").arg("http://localhost:5174/").spawn();
                    }
                    "quit" => {
                        stop_bridge(&handle.state::<BridgeProcess>());
                        handle.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;
            let state = app.state::<BridgeProcess>();
            let _ = start_bridge(app.handle(), &state);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Kern Bridge");
}
