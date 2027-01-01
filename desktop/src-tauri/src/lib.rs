use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_notification::NotificationExt;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const HOSTS_START_MARKER: &str = "# >>> EVOLVE-FOCUS-START";
const HOSTS_END_MARKER: &str = "# <<< EVOLVE-FOCUS-END";

const PROTECTED_PROCESSES: &[&str] = &[
    "system",
    "system idle process",
    "registry",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "services.exe",
    "lsass.exe",
    "winlogon.exe",
    "svchost.exe",
    "dwm.exe",
    "explorer.exe",
    "fontdrvhost.exe",
    "sihost.exe",
    "taskhostw.exe",
    "runtimebroker.exe",
    "searchhost.exe",
    "shellexperiencehost.exe",
    "startmenuexperiencehost.exe",
    "ctfmon.exe",
    "conhost.exe",
    "msedgewebview2.exe",
    "evolve.exe",
    "evolve-desktop.exe",
    "taskmgr.exe",
    "audiodg.exe",
    "spoolsv.exe",
    "memory compression",
];

const DEFAULT_BLOCKED_APPS: &[&str] = &[
    "discord.exe",
    "steam.exe",
    "steamwebhelper.exe",
    "epicgameslauncher.exe",
    "riotclientservices.exe",
    "valorant.exe",
    "spotify.exe",
    "telegram.exe",
    "whatsapp.exe",
    "robloxplayerbeta.exe",
    "netflix.exe",
    "battle.net.exe",
];

const DEFAULT_ALLOWED_APPS: &[&str] = &[
    "code.exe",
    "chrome.exe",
    "msedge.exe",
    "firefox.exe",
    "winword.exe",
    "excel.exe",
    "powerpnt.exe",
    "acrord32.exe",
    "foxitpdfreader.exe",
    "obsidian.exe",
    "notion.exe",
    "notepad.exe",
];

const DEFAULT_BLOCKED_WEBSITES: &[&str] = &[
    "youtube.com",
    "tiktok.com",
    "instagram.com",
    "facebook.com",
    "x.com",
    "twitter.com",
    "reddit.com",
    "twitch.tv",
    "netflix.com",
];

const RESET_SHIELD_DOMAINS: &[&str] = &[
    "pornhub.com",
    "xvideos.com",
    "xnxx.com",
    "xhamster.com",
    "redtube.com",
    "youporn.com",
    "spankbang.com",
    "chaturbate.com",
    "onlyfans.com",
    "stripchat.com",
    "eporner.com",
    "tube8.com",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopConfig {
    pub blocked_apps: Vec<String>,
    pub allowed_apps: Vec<String>,
    pub block_websites_during_focus: bool,
    pub blocked_websites: Vec<String>,
    pub reset_shield_enabled: bool,
    pub close_to_tray: bool,
    pub show_mini_on_focus: bool,
    pub notifications_enabled: bool,
}

impl Default for DesktopConfig {
    fn default() -> Self {
        Self {
            blocked_apps: DEFAULT_BLOCKED_APPS.iter().map(|s| s.to_string()).collect(),
            allowed_apps: DEFAULT_ALLOWED_APPS.iter().map(|s| s.to_string()).collect(),
            block_websites_during_focus: true,
            blocked_websites: DEFAULT_BLOCKED_WEBSITES.iter().map(|s| s.to_string()).collect(),
            reset_shield_enabled: false,
            close_to_tray: true,
            show_mini_on_focus: true,
            notifications_enabled: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusStatus {
    pub active: bool,
    pub label: String,
    pub ends_at_unix: Option<u64>,
    pub blocked_count: u32,
    pub last_blocked_app: Option<String>,
    pub hosts_status: String,
}

impl Default for FocusStatus {
    fn default() -> Self {
        Self {
            active: false,
            label: "Study Lockdown".to_string(),
            ends_at_unix: None,
            blocked_count: 0,
            last_blocked_app: None,
            hosts_status: "off".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MiniTimerState {
    pub active: bool,
    pub title: String,
    pub seconds_left: u32,
    pub total_seconds: u32,
    pub is_running: bool,
    pub paused_seconds: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopStatusResponse {
    pub version: String,
    pub focus: FocusStatus,
    pub config: DesktopConfig,
    pub autostart_enabled: bool,
    pub mini_visible: bool,
    pub is_windows: bool,
    pub config_path: String,
}

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Mutex<DesktopConfig>>,
    pub focus: Arc<Mutex<FocusStatus>>,
    pub mini: Arc<Mutex<MiniTimerState>>,
    pub config_path: PathBuf,
    pub quitting: Arc<Mutex<bool>>,
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn normalize_exe_name(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_matches('"').to_lowercase();
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.ends_with(".exe") {
        Some(trimmed)
    } else {
        Some(format!("{trimmed}.exe"))
    }
}

fn normalize_domain(raw: &str) -> Option<String> {
    let mut s = raw.trim().to_lowercase();
    if s.is_empty() {
        return None;
    }
    if let Some(rest) = s.strip_prefix("https://") {
        s = rest.to_string();
    } else if let Some(rest) = s.strip_prefix("http://") {
        s = rest.to_string();
    }
    if let Some(rest) = s.strip_prefix("www.") {
        s = rest.to_string();
    }
    let host = s.split('/').next().unwrap_or("").trim();
    if host.is_empty() || !host.contains('.') || host.contains(' ') {
        return None;
    }
    Some(host.to_string())
}

fn resolve_config_path(app: &AppHandle) -> PathBuf {
    if let Ok(dir) = app.path().app_config_dir() {
        let _ = fs::create_dir_all(&dir);
        return dir.join("desktop-config.json");
    }
    PathBuf::from("evolve-desktop-config.json")
}

fn load_config(path: &PathBuf) -> DesktopConfig {
    match fs::read_to_string(path) {
        Ok(text) => serde_json::from_str::<DesktopConfig>(&text).unwrap_or_default(),
        Err(_) => DesktopConfig::default(),
    }
}

fn save_config_file(path: &PathBuf, cfg: &DesktopConfig) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

#[cfg(target_os = "windows")]
fn run_silent_command(program: &str, args: &[&str]) -> Option<String> {
    let output = Command::new(program)
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    Some(String::from_utf8_lossy(&output.stdout).to_string())
}

#[cfg(not(target_os = "windows"))]
fn run_silent_command(_program: &str, _args: &[&str]) -> Option<String> {
    None
}

fn list_running_exe_names() -> Vec<String> {
    let Some(stdout) = run_silent_command("tasklist", &["/FO", "CSV", "/NH"]) else {
        return Vec::new();
    };
    let protected: HashSet<&str> = PROTECTED_PROCESSES.iter().copied().collect();
    let mut set = HashSet::new();
    for line in stdout.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let first_col = line.split(',').next().unwrap_or("");
        if let Some(exe) = normalize_exe_name(first_col) {
            if !protected.contains(exe.as_str()) {
                set.insert(exe);
            }
        }
    }
    let mut list: Vec<String> = set.into_iter().collect();
    list.sort();
    list
}

fn hosts_file_path() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        PathBuf::from(r"C:\Windows\System32\drivers\etc\hosts")
    }
    #[cfg(not(target_os = "windows"))]
    {
        PathBuf::from("/etc/hosts")
    }
}

fn sync_hosts_block(cfg: &DesktopConfig, focus_active: bool) -> String {
    let mut domains: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    if focus_active && cfg.block_websites_during_focus {
        for raw in &cfg.blocked_websites {
            if let Some(d) = normalize_domain(raw) {
                if seen.insert(d.clone()) {
                    domains.push(d);
                }
            }
        }
    }
    if cfg.reset_shield_enabled {
        for raw in RESET_SHIELD_DOMAINS {
            if let Some(d) = normalize_domain(raw) {
                if seen.insert(d.clone()) {
                    domains.push(d);
                }
            }
        }
    }

    let path = hosts_file_path();
    let existing = match fs::read_to_string(&path) {
        Ok(content) => content,
        Err(_) => return if domains.is_empty() { "off".into() } else { "needs_admin".into() },
    };

    // Strip any existing Evolve-managed block cleanly
    let mut kept_lines: Vec<&str> = Vec::new();
    let mut skipping = false;
    for line in existing.lines() {
        let trimmed = line.trim();
        if trimmed == HOSTS_START_MARKER {
            skipping = true;
            continue;
        }
        if trimmed == HOSTS_END_MARKER {
            skipping = false;
            continue;
        }
        if !skipping {
            kept_lines.push(line);
        }
    }
    while kept_lines.last().map(|l| l.trim().is_empty()).unwrap_or(false) {
        kept_lines.pop();
    }

    let mut next_content = kept_lines.join("\r\n");
    if !domains.is_empty() {
        if !next_content.is_empty() {
            next_content.push_str("\r\n\r\n");
        }
        next_content.push_str(HOSTS_START_MARKER);
        next_content.push_str("\r\n");
        for d in &domains {
            next_content.push_str(&format!("0.0.0.0 {d}\r\n"));
            if !d.starts_with("www.") {
                next_content.push_str(&format!("0.0.0.0 www.{d}\r\n"));
            }
        }
        next_content.push_str(HOSTS_END_MARKER);
        next_content.push_str("\r\n");
    } else if !next_content.is_empty() {
        next_content.push_str("\r\n");
    }

    if next_content != existing {
        match fs::write(&path, next_content) {
            Ok(_) => {
                let _ = run_silent_command("ipconfig", &["/flushdns"]);
            }
            Err(err) => {
                if err.kind() == std::io::ErrorKind::PermissionDenied {
                    return "needs_admin".into();
                }
                return "error".into();
            }
        }
    }

    if domains.is_empty() {
        "off".into()
    } else {
        "active".into()
    }
}

fn send_toast(app: &AppHandle, enabled: bool, title: &str, body: &str) {
    if !enabled {
        return;
    }
    let _ = app
        .notification()
        .builder()
        .title(title)
        .body(body)
        .show();
}

fn focus_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[tauri::command]
fn get_desktop_status(app: AppHandle, state: State<'_, AppState>) -> DesktopStatusResponse {
    let config = state.config.lock().unwrap().clone();
    let focus = state.focus.lock().unwrap().clone();
    let autostart_enabled = app.autolaunch().is_enabled().unwrap_or(false);
    let mini_visible = app
        .get_webview_window("mini")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);

    DesktopStatusResponse {
        version: app.package_info().version.to_string(),
        focus,
        config,
        autostart_enabled,
        mini_visible,
        is_windows: cfg!(target_os = "windows"),
        config_path: state.config_path.to_string_lossy().to_string(),
    }
}

#[tauri::command]
fn save_desktop_config(
    state: State<'_, AppState>,
    config: DesktopConfig,
) -> Result<DesktopStatusResponse, String> {
    let cleaned = DesktopConfig {
        blocked_apps: config
            .blocked_apps
            .iter()
            .filter_map(|s| normalize_exe_name(s))
            .collect(),
        allowed_apps: config
            .allowed_apps
            .iter()
            .filter_map(|s| normalize_exe_name(s))
            .collect(),
        block_websites_during_focus: config.block_websites_during_focus,
        blocked_websites: config
            .blocked_websites
            .iter()
            .filter_map(|s| normalize_domain(s))
            .collect(),
        reset_shield_enabled: config.reset_shield_enabled,
        close_to_tray: config.close_to_tray,
        show_mini_on_focus: config.show_mini_on_focus,
        notifications_enabled: config.notifications_enabled,
    };

    save_config_file(&state.config_path, &cleaned)?;
    let focus_active = {
        let mut guard = state.config.lock().unwrap();
        *guard = cleaned.clone();
        state.focus.lock().unwrap().active
    };

    let hosts_status = sync_hosts_block(&cleaned, focus_active);
    let focus = {
        let mut fg = state.focus.lock().unwrap();
        fg.hosts_status = hosts_status;
        fg.clone()
    };

    Ok(DesktopStatusResponse {
        version: env!("CARGO_PKG_VERSION").to_string(),
        focus,
        config: cleaned,
        autostart_enabled: false,
        mini_visible: false,
        is_windows: cfg!(target_os = "windows"),
        config_path: state.config_path.to_string_lossy().to_string(),
    })
}

#[tauri::command]
fn start_focus_block(
    app: AppHandle,
    state: State<'_, AppState>,
    duration_seconds: u64,
    label: Option<String>,
) -> FocusStatus {
    let cfg = state.config.lock().unwrap().clone();
    let ends_at = if duration_seconds > 0 {
        Some(now_unix_secs() + duration_seconds)
    } else {
        None
    };
    let clean_label = label
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Study Lockdown".to_string());

    let hosts_status = sync_hosts_block(&cfg, true);

    let snapshot = {
        let mut fg = state.focus.lock().unwrap();
        let was_active = fg.active;
        fg.active = true;
        fg.label = clean_label.clone();
        fg.ends_at_unix = ends_at;
        fg.hosts_status = hosts_status;
        if !was_active {
            fg.blocked_count = 0;
            fg.last_blocked_app = None;
            send_toast(
                &app,
                cfg.notifications_enabled,
                "Evolve Study Lockdown Active",
                &format!("Blocking distracting apps for {clean_label}."),
            );
        }
        fg.clone()
    };

    if cfg.show_mini_on_focus {
        if let Some(mini) = app.get_webview_window("mini") {
            let _ = mini.show();
        }
    }

    snapshot
}

#[tauri::command]
fn stop_focus_block(app: AppHandle, state: State<'_, AppState>) -> FocusStatus {
    let cfg = state.config.lock().unwrap().clone();
    let hosts_status = sync_hosts_block(&cfg, false);

    let mut fg = state.focus.lock().unwrap();
    let was_active = fg.active;
    fg.active = false;
    fg.ends_at_unix = None;
    fg.hosts_status = hosts_status;
    let snapshot = fg.clone();
    drop(fg);

    if was_active {
        send_toast(
            &app,
            cfg.notifications_enabled,
            "Study Lockdown Paused",
            "Blocked apps and websites are unlocked.",
        );
    }

    snapshot
}

#[tauri::command]
fn list_running_apps() -> Vec<String> {
    list_running_exe_names()
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let manager = app.autolaunch();
    if enabled {
        manager.enable().map_err(|e| e.to_string())?;
    } else {
        manager.disable().map_err(|e| e.to_string())?;
    }
    manager.is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn set_mini_timer_visible(app: AppHandle, visible: bool) -> bool {
    if let Some(mini) = app.get_webview_window("mini") {
        if visible {
            let _ = mini.show();
            let _ = mini.set_focus();
            return true;
        } else {
            let _ = mini.hide();
            return false;
        }
    }
    false
}

#[tauri::command]
fn update_mini_timer(app: AppHandle, state: State<'_, AppState>, payload: MiniTimerState) {
    {
        let mut mg = state.mini.lock().unwrap();
        *mg = payload.clone();
    }
    let _ = app.emit("evolve://timer-update", payload);
}

#[tauri::command]
fn get_mini_timer_state(state: State<'_, AppState>) -> MiniTimerState {
    state.mini.lock().unwrap().clone()
}

#[tauri::command]
fn emit_timer_action(app: AppHandle, action: String) {
    let _ = app.emit("evolve://timer-action", action);
}

#[tauri::command]
fn show_main_window(app: AppHandle) {
    focus_main_window(&app);
}

#[tauri::command]
fn start_mini_drag(app: AppHandle) {
    if let Some(mini) = app.get_webview_window("mini") {
        let _ = mini.start_dragging();
    }
}

#[tauri::command]
fn notify_desktop(app: AppHandle, state: State<'_, AppState>, title: String, body: String) {
    let enabled = state.config.lock().unwrap().notifications_enabled;
    send_toast(&app, enabled, &title, &body);
}

fn spawn_focus_watchdog(app: AppHandle, state: AppState) {
    thread::spawn(move || {
        let mut last_notify: HashMap<String, u64> = HashMap::new();
        let protected: HashSet<&str> = PROTECTED_PROCESSES.iter().copied().collect();

        loop {
            thread::sleep(Duration::from_secs(2));

            let (active, ends_at) = {
                let fg = state.focus.lock().unwrap();
                (fg.active, fg.ends_at_unix)
            };

            if !active {
                continue;
            }

            let now = now_unix_secs();
            if let Some(end) = ends_at {
                if now >= end {
                    let cfg = state.config.lock().unwrap().clone();
                    let hosts_status = sync_hosts_block(&cfg, false);
                    let mut fg = state.focus.lock().unwrap();
                    fg.active = false;
                    fg.ends_at_unix = None;
                    fg.hosts_status = hosts_status;
                    continue;
                }
            }

            let cfg = state.config.lock().unwrap().clone();
            let allowed: HashSet<String> = cfg
                .allowed_apps
                .iter()
                .filter_map(|s| normalize_exe_name(s))
                .collect();
            let blocked: HashSet<String> = cfg
                .blocked_apps
                .iter()
                .filter_map(|s| normalize_exe_name(s))
                .collect();

            if blocked.is_empty() {
                continue;
            }

            let running = list_running_exe_names();
            for exe in running {
                if protected.contains(exe.as_str()) || allowed.contains(&exe) {
                    continue;
                }
                if blocked.contains(&exe) {
                    let _ = run_silent_command("taskkill", &["/F", "/IM", &exe]);
                    {
                        let mut fg = state.focus.lock().unwrap();
                        fg.blocked_count = fg.blocked_count.saturating_add(1);
                        fg.last_blocked_app = Some(exe.clone());
                    }
                    let should_notify = match last_notify.get(&exe) {
                        Some(prev) => now.saturating_sub(*prev) >= 20,
                        None => true,
                    };
                    if should_notify {
                        last_notify.insert(exe.clone(), now);
                        send_toast(
                            &app,
                            cfg.notifications_enabled,
                            "Distraction Blocked",
                            &format!("Closed {exe} while Study Lockdown is active."),
                        );
                    }
                }
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            focus_main_window(app);
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .setup(|app| {
            let handle = app.handle().clone();
            let config_path = resolve_config_path(&handle);
            let config = load_config(&config_path);

            // Re-apply Reset Mode permanent shield on startup if enabled
            let initial_hosts_status = sync_hosts_block(&config, false);
            let initial_focus = FocusStatus {
                hosts_status: initial_hosts_status,
                ..FocusStatus::default()
            };

            let app_state = AppState {
                config: Arc::new(Mutex::new(config)),
                focus: Arc::new(Mutex::new(initial_focus)),
                mini: Arc::new(Mutex::new(MiniTimerState::default())),
                config_path,
                quitting: Arc::new(Mutex::new(false)),
            };

            app.manage(app_state.clone());
            spawn_focus_watchdog(handle.clone(), app_state.clone());

            // Build Windows System Tray menu
            let item_open = MenuItem::with_id(app, "open", "Open Evolve", true, None::<&str>)?;
            let item_mini =
                MenuItem::with_id(app, "mini", "Toggle Mini Timer", true, None::<&str>)?;
            let item_unlock =
                MenuItem::with_id(app, "unlock", "Stop Focus Block", true, None::<&str>)?;
            let item_quit = MenuItem::with_id(app, "quit", "Quit Evolve", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&item_open, &item_mini, &item_unlock, &item_quit])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Evolve — AI Study & Focus Companion")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => focus_main_window(app),
                    "mini" => {
                        if let Some(mini) = app.get_webview_window("mini") {
                            let visible = mini.is_visible().unwrap_or(false);
                            if visible {
                                let _ = mini.hide();
                            } else {
                                let _ = mini.show();
                            }
                        }
                    }
                    "unlock" => {
                        let st = app.state::<AppState>();
                        let cfg = st.config.lock().unwrap().clone();
                        let hs = sync_hosts_block(&cfg, false);
                        let mut fg = st.focus.lock().unwrap();
                        fg.active = false;
                        fg.ends_at_unix = None;
                        fg.hosts_status = hs;
                    }
                    "quit" => {
                        let st = app.state::<AppState>();
                        let cfg = st.config.lock().unwrap().clone();
                        let _ = sync_hosts_block(&cfg, false);
                        *st.quitting.lock().unwrap() = true;
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        focus_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            let _tray = tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let st = window.app_handle().state::<AppState>();
                let quitting = *st.quitting.lock().unwrap();
                if quitting {
                    return;
                }
                if window.label() == "mini" {
                    api.prevent_close();
                    let _ = window.hide();
                    return;
                }
                let close_to_tray = st.config.lock().unwrap().close_to_tray;
                if window.label() == "main" && close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                } else {
                    let cfg = st.config.lock().unwrap().clone();
                    let _ = sync_hosts_block(&cfg, false);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_desktop_status,
            save_desktop_config,
            start_focus_block,
            stop_focus_block,
            list_running_apps,
            set_autostart,
            set_mini_timer_visible,
            update_mini_timer,
            get_mini_timer_state,
            emit_timer_action,
            show_main_window,
            start_mini_drag,
            notify_desktop
        ])
        .run(tauri::generate_context!())
        .expect("error while running Evolve Desktop");
}
