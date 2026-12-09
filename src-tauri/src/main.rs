#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{ChildStdin, Command, Stdio},
    sync::Mutex,
    thread,
};
#[cfg(not(windows))]
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{
    ipc::CapabilityBuilder, webview::NewWindowResponse, AppHandle, Manager, Url, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

#[derive(Default)]
struct Desktop {
    input: Mutex<Option<ChildStdin>>,
    origin: Mutex<Option<String>>,
    handoff: Mutex<Option<Url>>,
    member: Mutex<Value>,
    account: Mutex<Value>,
}
impl Desktop {
    fn send(&self, msg: Value) -> Result<(), String> {
        let mut guard = self.input.lock().unwrap();
        let pipe = guard.as_mut().ok_or("桌面服务未启动")?;
        writeln!(pipe, "{msg}").map_err(|_| "桌面服务已退出".into())
    }
}
fn local(url: &Url) -> bool {
    matches!(
        (url.scheme(), url.host_str()),
        ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost"))
    )
}
fn allowed(app: &AppHandle, url: &Url) -> bool {
    local(url)
        || app.state::<Desktop>().origin.lock().unwrap().as_deref()
            == Some(&url.origin().ascii_serialization())
}
fn external(url: &Url) -> bool {
    url.scheme() == "https"
        && url.host_str().is_some()
        && url.username().is_empty()
        && url.password().is_none()
}
#[tauri::command]
fn member_action(window: WebviewWindow, action: String) -> Result<Value, String> {
    let url = window.url().map_err(|e| e.to_string())?;
    if !local(&url) || url.path() != "/member.html" {
        return Err("无权访问".into());
    }
    let state = window.state::<Desktop>();
    if action == "state" {
        return Ok(state.member.lock().unwrap().clone());
    }
    if !matches!(action.as_str(), "check" | "authorize" | "portal" | "reopen") {
        return Err("无效操作".into());
    }
    state.send(json!({"type":"action","action":action}))?;
    Ok(Value::Null)
}
#[tauri::command]
fn account(window: WebviewWindow) -> Result<Value, String> {
    let state = window.state::<Desktop>();
    let url = window.url().map_err(|e| e.to_string())?;
    if state.origin.lock().unwrap().as_deref() != Some(&url.origin().ascii_serialization()) {
        return Err("无权访问".into());
    }
    state.send(json!({"type":"refresh"}))?;
    let snapshot = state.account.lock().unwrap().clone();
    Ok(if snapshot.is_null() {
        json!({"status":"loading"})
    } else {
        snapshot
    })
}
#[tauri::command]
fn window_action(window: WebviewWindow, action: String) -> Result<Value, String> {
    if !cfg!(windows)
        || !allowed(
            window.app_handle(),
            &window.url().map_err(|e| e.to_string())?,
        )
    {
        return Err("无权访问".into());
    }
    let maximized = window.is_maximized().map_err(|e| e.to_string())?;
    let result = match action.as_str() {
        "state" => {
            return Ok(
                json!({"maximized":maximized,"fullscreen":window.is_fullscreen().unwrap_or(false)}),
            )
        }
        "drag" => window.start_dragging(),
        "minimize" => window.minimize(),
        "maximize" => {
            if maximized {
                window.unmaximize()
            } else {
                window.maximize()
            }
        }
        "close" => window.close(),
        "logout" if !local(&window.url().map_err(|e| e.to_string())?) => {
            confirm_logout(window.app_handle());
            return Ok(Value::Null);
        }
        "reload" | "fullscreen" | "larger" | "smaller" | "normal" => view_action(&window, &action),
        _ => return Err("无效操作".into()),
    };
    result.map_err(|e| e.to_string())?;
    Ok(Value::Null)
}
#[cfg(not(target_os = "linux"))]
fn credentials(m: &Value) -> Result<Value, String> {
    let entry = keyring::Entry::new("cc.wiselinkstudio.desktop.membership", "refresh")
        .map_err(|e| e.to_string())?;
    let result = match m["action"].as_str() {
        Some("read") => entry.get_password().map(Value::String),
        Some("save") => entry
            .set_password(m["value"].as_str().ok_or("无效凭据")?)
            .map(|_| Value::Null),
        Some("clear") => entry.delete_credential().map(|_| Value::Null),
        _ => return Err("无效操作".into()),
    };
    match result {
        Err(keyring::Error::NoEntry) => Ok(Value::Null),
        r => r.map_err(|_| "无法访问系统凭据".into()),
    }
}
#[cfg(target_os = "linux")]
fn credentials(m: &Value) -> Result<Value, String> {
    let action = m["action"].as_str().ok_or("无效操作")?;
    let mut cmd = Command::new("secret-tool");
    match action {
        "read" => { cmd.arg("lookup"); }
        "save" => { cmd.args(["store", "--label=PiDash"]); }
        "clear" => { cmd.arg("clear"); }
        _ => return Err("无效操作".into()),
    }
    cmd.args(["application", "cc.wiselinkstudio.desktop", "account", "refresh"])
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let failed = || "无法访问系统凭据".to_string();
    let mut child = cmd.spawn().map_err(|_| failed())?;
    if action == "save" {
        let value = m["value"].as_str().ok_or("无效凭据")?;
        child.stdin.take().ok_or_else(failed)?.write_all(value.as_bytes()).map_err(|_| failed())?;
    }
    let result = child.wait_with_output().map_err(|_| failed())?;
    if !result.status.success() {
        if action != "save" && result.status.code()==Some(1) && result.stderr.is_empty() { return Ok(Value::Null); }
        return Err(failed());
    }
    Ok(if action=="read" {Value::String(String::from_utf8(result.stdout).map_err(|_| failed())?.trim_end().to_owned())} else {Value::Null})
}
fn fail(app: &AppHandle, msg: &str) {
    let handle = app.clone();
    app.dialog()
        .message(msg)
        .title("PiDash")
        .kind(MessageDialogKind::Error)
        .show(move |_| handle.exit(1));
}
fn receive(app: &AppHandle, m: Value) -> Result<(), Box<dyn std::error::Error>> {
    let state = app.state::<Desktop>();
    let Some(win) = app.get_webview_window("main") else {
        return Ok(());
    };
    match m["type"].as_str() {
        Some("credential") => {
            let result = credentials(&m);
            state.send(json!({"type":"credentialResult","id":m["id"],"value":result.as_ref().ok(),"error":result.as_ref().err()}))?;
        }
        Some("state") => {
            *state.member.lock().unwrap() = m["state"].clone();
            win.eval(format!("if(location.pathname==='/member.html')dispatchEvent(new CustomEvent('wls-member',{{detail:{}}}))",m["state"]))?;
        }
        Some("account") => {
            *state.account.lock().unwrap() = m["value"].clone();
            win.eval("dispatchEvent(new Event('wls-account-updated'))")?;
        }
        Some("page") => {
            *state.origin.lock().unwrap() = None;
            *state.account.lock().unwrap() = Value::Null;
            let name = if m["page"] == "member" {
                "member.html"
            } else {
                "index.html"
            };
            win.navigate(Url::parse(&format!(
                "{}/{name}",
                if cfg!(windows) {
                    "http://tauri.localhost"
                } else {
                    "tauri://localhost"
                }
            ))?)?;
        }
        Some("workspace") => {
            let url = Url::parse(m["url"].as_str().ok_or("缺少工作区地址")?)?;
            if url.scheme() != "http"
                || url.host_str() != Some("127.0.0.1")
                || url.port().is_none()
                || !url.query_pairs().any(|(k, _)| k == "token")
            {
                return Err("工作区地址无效".into());
            }
            let origin = url.origin().ascii_serialization();
            // A fresh host uses a random port, but loopback cookies are shared across ports.
            for cookie in win.cookies_for_url(url.clone())? {
                if cookie.name().starts_with("dsh-auth-") {
                    win.delete_cookie(cookie)?;
                }
            }
            let mut cap = CapabilityBuilder::new(format!("workspace-{}", url.port().unwrap()))
                .window("main")
                .local(false)
                .remote(format!("{origin}/*"))
                .permission("allow-account");
            if cfg!(windows) {
                cap = cap.permission("allow-window-action")
            }
            app.add_capability(cap)?;
            *state.origin.lock().unwrap() = Some(origin);
            // Start the token exchange in a first-party document. WebKit withholds
            // the host's SameSite=Strict cookie on a cross-site 303 redirect.
            let landing = url.join("/plugins/wiselink-studio/assets/loading.html")?;
            *state.handoff.lock().unwrap() = Some(url);
            win.navigate(landing)?;
        }
        Some("external") => {
            let url = Url::parse(m["url"].as_str().ok_or("缺少授权地址")?)?;
            if external(&url) && url.host_str() == Some("t.wiselink.cc") {
                open::that_detached(url.as_str())?
            }
        }
        Some("update") => {
            if let Some(version) = m["version"].as_str() {
                app.dialog().message(format!("PiDash {version} 已发布，可前往官网下载适合本机的安装包。"))
                    .title("PiDash 有新版本")
                    .buttons(MessageDialogButtons::OkCancelCustom("前往下载".into(), "稍后".into()))
                    .show(|yes| { if yes { let _ = open::that_detached("https://t.wiselink.cc/pidash/"); } });
            }
        }
        Some("fatal") => fail(app, m["message"].as_str().unwrap_or("工作区启动失败")),
        _ => return Err("未知桌面消息".into()),
    }
    Ok(())
}
fn start_backend(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(target_os = "linux")]
    let resources = PathBuf::from("/usr/lib/pidash");
    #[cfg(not(target_os = "linux"))]
    let resources = app.path().resource_dir()?;
    let modules = resources.join("runtime/node_modules");
    let node = resources.join(if cfg!(windows) {
        "node/node.exe"
    } else {
        "node/bin/node"
    });
    let root = app.path().data_dir()?.join("WiseLink Studio");
    let cwd = app.path().document_dir()?.join("WiseLink Studio");
    let mut command = Command::new(node);
    command
        .arg(resources.join("app/desktop.cjs"))
        .env_remove("NODE_OPTIONS")
        .env_remove("ELECTRON_RUN_AS_NODE")
        .env_remove("WISELINK_API_KEY")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command.spawn()?;
    let state = app.state::<Desktop>();
    *state.input.lock().unwrap() = child.stdin.take();
    let cli = std::env::var_os("WLS_DSH_CLI")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .unwrap_or_else(|| modules.join("@deepseek-ai/dsh/lib/bin.js"));
    state.send(json!({"type":"init","root":root,"cwd":cwd,"cli":cli,"piCore":modules.join("@earendil-works/pi-agent-core/dist/index.js")}))?;
    let stdout = child.stdout.take().unwrap();
    let handle = app.clone();
    thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let result = serde_json::from_str(&line)
                .map_err(|_| "桌面服务响应无效".into())
                .and_then(|m| receive(&handle, m));
            if result.is_err() {
                fail(&handle, "桌面服务通信失败，请重新打开应用。");
                break;
            }
        }
        if child.wait().is_ok()
            && handle
                .state::<Desktop>()
                .input
                .lock()
                .unwrap()
                .take()
                .is_some()
        {
            fail(&handle, "桌面服务已退出，请重新打开应用。");
        }
    });
    Ok(())
}
fn confirm_logout(app: &AppHandle) {
    let handle = app.clone();
    app.dialog()
        .message("退出账号将关闭当前工作区，重新打开登录页。")
        .title("PiDash")
        .buttons(MessageDialogButtons::OkCancelCustom(
            "退出账号".into(),
            "取消".into(),
        ))
        .show(move |yes| {
            if yes {
                let _ = handle.state::<Desktop>().send(json!({"type":"logout"}));
            }
        });
}

fn view_action(window: &WebviewWindow, action: &str) -> tauri::Result<()> {
    match action {
        "reload" => window.reload(),
        "fullscreen" => window.set_fullscreen(!window.is_fullscreen()?),
        "larger" | "smaller" | "normal" => {
            let mut zoom = ZOOM.lock().unwrap();
            let next = match action {
                "larger" => (*zoom * 1.2).min(3.),
                "smaller" => (*zoom / 1.2).max(0.5),
                _ => 1.,
            };
            window.set_zoom(next)?;
            *zoom = next;
            Ok(())
        }
        _ => Ok(()),
    }
}

#[cfg(not(windows))]
fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let m = Menu::new(app)?;
    #[cfg(target_os = "macos")]
    {
        let a = Submenu::with_items(
            app,
            "PiDash",
            true,
            &[
                &PredefinedMenuItem::about(app, None, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::hide(app, None)?,
                &PredefinedMenuItem::quit(app, None)?,
            ],
        )?;
        m.append(&a)?;
    }
    let edit = Submenu::with_id_and_items(
        app,
        "edit",
        "编辑",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let item = |id: &str, text: &str, shortcut: Option<&str>| {
        MenuItem::with_id(app, id, text, true, shortcut)
    };
    let view = Submenu::with_id_and_items(
        app,
        "view",
        "视图",
        true,
        &[
            &item("reload", "重新加载", Some("CmdOrCtrl+R"))?,
            &item("larger", "放大", Some("CmdOrCtrl+Plus"))?,
            &item("smaller", "缩小", Some("CmdOrCtrl+-"))?,
            &item("normal", "实际大小", Some("CmdOrCtrl+0"))?,
            &item("fullscreen", "切换全屏", Some("F11"))?,
        ],
    )?;
    let member = Submenu::with_id_and_items(
        app,
        "member",
        "会员",
        true,
        &[
            &item("portal", "打开会员中心", None)?,
            &item("logout", "退出会员账号并重新登录", None)?,
        ],
    )?;
    m.append(&edit)?;
    m.append(&view)?;
    m.append(&member)?;
    Ok(m)
}
fn main() {
    let builder = tauri::Builder::default()
        .manage(Desktop::default())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            member_action,
            account,
            window_action
        ]);
    #[cfg(not(windows))]
    let builder = builder.menu(menu).on_menu_event(|app, event| {
        let Some(w) = app.get_webview_window("main") else {
            return;
        };
        match event.id().as_ref() {
            "portal" => {
                let _ = open::that_detached("https://t.wiselink.cc/studio/activate");
            }
            "logout" => confirm_logout(app),
            id => {
                let _ = view_action(&w, id);
            }
        }
    });
    let app = builder
        .setup(|app| {
            let handle = app.handle().clone();
            let mut builder = WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::App(PathBuf::from("index.html")),
            )
            .title("PiDash")
            .inner_size(1200., 840.)
            .min_inner_size(680., 460.)
            .initialization_script(include_str!("bridge.js"))
            .on_navigation(move |url| allowed(&handle, url))
            .on_page_load(|w, event| {
                const LANDING: &str = "/plugins/wiselink-studio/assets/loading.html";
                if event.event() != tauri::webview::PageLoadEvent::Finished
                    || event.url().path() != LANDING
                {
                    return;
                }
                let state = w.state::<Desktop>();
                let mut pending = state.handoff.lock().unwrap();
                if pending
                    .as_ref()
                    .is_some_and(|u| u.origin() == event.url().origin())
                {
                    let url = pending.take().unwrap();
                    let _ = w.eval(format!(
                        "if(location.origin==={} && location.pathname==={})location.replace({})",
                        json!(url.origin().ascii_serialization()),
                        json!(LANDING),
                        json!(url.as_str())
                    ));
                }
            })
            .on_new_window(|url, _| {
                if external(&url) {
                    let _ = open::that_detached(url.as_str());
                }
                NewWindowResponse::Deny
            });
            if cfg!(windows) {
                builder = builder
                    .decorations(false)
                    .initialization_script(include_str!("caption.js"))
            }
            let w = builder.build()?;
            if !cfg!(windows) {
                let factor = w.scale_factor()?;
                let frame = (w.outer_size()?.height - w.inner_size()?.height) as f64 / factor;
                w.set_size(tauri::LogicalSize::new(1200., 840. - frame))?;
            }
            if let Err(e) = start_backend(app.handle()) {
                fail(
                    app.handle(),
                    &format!("桌面组件无法启动，请完整安装 PiDash。\n{e}"),
                )
            }
            Ok(())
        })
        .build(tauri::generate_context!());
    let app = app.unwrap_or_else(|error| {
        #[cfg(windows)]
        rfd::MessageDialog::new()
            .set_level(rfd::MessageLevel::Error)
            .set_title("PiDash")
            .set_description(format!("无法打开桌面窗口。请确认已完整解压应用，且系统已安装 Microsoft Edge WebView2 Runtime。\n\n{error}"))
            .show();
        eprintln!("无法打开 PiDash：{error}");
        std::process::exit(1);
    });
    app.run(|app, event| {
        if let tauri::RunEvent::Exit = event {
            app.state::<Desktop>().input.lock().unwrap().take();
        }
    });
}
static ZOOM: Mutex<f64> = Mutex::new(1.);
