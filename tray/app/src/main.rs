//! The tray icon and the panel's window. Threads come from `yerba-tray-core`, which also keeps
//! the token; the webview only gets a `PanelState` and an `UpdateState`.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod icon;
mod place;

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use tauri::async_runtime::JoinHandle;
use tauri::image::Image;
use tauri::ipc::Channel;
use tauri::menu::{MenuBuilder, MenuEvent};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Manager, Monitor, PhysicalPosition, PhysicalSize, RunEvent, State, Url, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, Window, WindowEvent,
};
use tokio::sync::{oneshot, watch};
use tokio::time::{MissedTickBehavior, interval, sleep, timeout};
use yerba_tray_core::{Home, PanelState, UpdateState, Updater};

use icon::{Icon, tooltip};
use place::{Area, place};

const TRAY: &str = "tray";
const WINDOW: &str = "panel";
/// `--panel-width` in `tray/panel/src/style.css`.
const WIDTH: f64 = 345.0;
/// Between the panel and the edges of the work area. `tauri.ts` leaves room for it too.
const GAP: f64 = 8.0;
const FRAME: Duration = Duration::from_millis(200);
/// Pressing the tray icon takes the focus from the panel, which hides it just before the press
/// arrives here.
const SAME_PRESS: Duration = Duration::from_millis(300);
/// Revoking the token takes about a second. Past this it is left to expire.
const STOP_LIMIT: Duration = Duration::from_secs(5);

struct Panel {
    state: watch::Receiver<PanelState>,
    /// The page, once it asked for the state.
    page: Mutex<Option<Channel<PanelState>>>,
    update_page: Mutex<Option<Channel<UpdateState>>>,
    /// The last update that was started. It goes on while the panel is hidden.
    update: Mutex<Option<JoinHandle<()>>>,
    /// In logical pixels, as the page measured it.
    height: Mutex<f64>,
    blurred_at: Mutex<Option<Instant>>,
    /// The press under way on the tray icon found the panel open.
    press_closes: AtomicBool,
}

fn main() {
    let (sender, state) = watch::channel(PanelState::Connecting);
    let app = tauri::Builder::default()
        // First, so that a second start ends before it does anything else.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            on_main(app, show);
        }))
        .manage(Panel {
            state,
            page: Mutex::default(),
            update_page: Mutex::default(),
            update: Mutex::default(),
            height: Mutex::new(220.0),
            blurred_at: Mutex::default(),
            press_closes: AtomicBool::new(false),
        })
        .manage(Updater::from_env(Home::from_env()))
        .invoke_handler(tauri::generate_handler![
            subscribe,
            subscribe_update,
            resize,
            open_thread,
            open_app,
            update,
            dismiss_update,
            hide
        ])
        .setup(|app| {
            create_window(app.handle())?;
            create_tray(app.handle())?;
            tauri::async_runtime::spawn(follow(app.handle().clone()));
            tauri::async_runtime::spawn(follow_update(app.handle().clone()));
            tauri::async_runtime::spawn(quit_on_signal(app.handle().clone()));
            Ok(())
        })
        .on_window_event(on_window_event)
        .build(tauri::generate_context!())
        .expect("the tray app starts");

    let (stop, stopped) = oneshot::channel::<()>();
    let core =
        tauri::async_runtime::spawn(yerba_tray_core::watch(Home::from_env(), sender, async {
            let _ = stopped.await;
        }));
    let mut running = Some((stop, core));

    // Exit arrives for every way out: the menu, a signal, and Windows ending the session.
    app.run(move |app, event| {
        if let RunEvent::Exit = event
            && let Some((stop, core)) = running.take()
        {
            if let Some(tray) = app.tray_by_id(TRAY) {
                let _ = tray.set_visible(false);
            }
            let _ = stop.send(());
            let update = app.state::<Panel>().update.lock().unwrap().take();
            if let Some(update) = &update {
                update.abort();
            }
            let _ = tauri::async_runtime::block_on(async {
                timeout(STOP_LIMIT, async {
                    // Waits until its processes were told to end.
                    if let Some(update) = update {
                        let _ = update.await;
                    }
                    let _ = core.await;
                })
                .await
            });
        }
    });
}

async fn quit_on_signal(app: AppHandle) {
    #[cfg(unix)]
    let signal = async {
        use tokio::signal::unix::{SignalKind, signal};
        let mut terminate = signal(SignalKind::terminate())?;
        tokio::select! {
            _ = terminate.recv() => Ok(()),
            result = tokio::signal::ctrl_c() => result,
        }
    };
    #[cfg(not(unix))]
    let signal = tokio::signal::ctrl_c();

    if signal.await.is_ok() {
        app.exit(0);
    }
}

/// Windows and GTK only allow their calls on the main thread.
fn on_main(app: &AppHandle, action: impl FnOnce(&AppHandle) + Send + 'static) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || action(&handle));
}

// The tray icon

fn create_tray(app: &AppHandle) -> tauri::Result<()> {
    let mut menu = MenuBuilder::new(app);
    // Linux trays report no clicks, only choices from the menu.
    if cfg!(target_os = "linux") {
        menu = menu.text("show", "Show threads");
    }
    let menu = menu
        .text("open", "Open T3 Code")
        .text("update", "Update yerba")
        .separator()
        .text("quit", "Quit")
        .build()?;
    TrayIconBuilder::with_id(TRAY)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event: MenuEvent| match event.id().as_ref() {
            "show" => show(app),
            "open" => open_app(app.clone()),
            "update" => {
                update(app.clone());
                show(app);
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| on_tray_event(tray.app_handle(), &event))
        .build(app)?;
    let icon = Icon::of(&app.state::<Panel>().state.borrow());
    draw(app, icon, 0);
    Ok(())
}

fn on_tray_event(app: &AppHandle, event: &TrayIconEvent) {
    let panel = app.state::<Panel>();
    match event {
        TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        } => {
            if panel.press_closes.load(Ordering::Relaxed) {
                hide(app.clone());
            } else {
                show(app);
            }
        }
        // The second press of a double click is a `DoubleClick`, ignored so that both presses do
        // the same: people double click to open.
        TrayIconEvent::Click {
            button: MouseButton::Left,
            ..
        } => {
            let just_blurred =
                (panel.blurred_at.lock().unwrap()).is_some_and(|at| at.elapsed() < SAME_PRESS);
            let visible = window(app).is_some_and(|window| window.is_visible().unwrap_or(false));
            panel
                .press_closes
                .store(visible || just_blurred, Ordering::Relaxed);
        }
        _ => {}
    }
}

/// Sends every new state to the page and the tray icon, and moves the steam while it works.
async fn follow(app: AppHandle) {
    let panel = app.state::<Panel>();
    let mut states = panel.state.clone();
    let mut ticks = interval(FRAME);
    ticks.set_missed_tick_behavior(MissedTickBehavior::Delay);
    let mut frame = 0;
    loop {
        let (icon, text) = {
            let page = panel.page.lock().unwrap();
            let state = states.borrow_and_update();
            if let Some(page) = &*page {
                let _ = page.send(state.clone());
            }
            (Icon::of(&state), tooltip(&state))
        };
        // T3 Code restarts to update itself, so its new version comes with a new state.
        app.state::<Updater>().refresh();
        on_main(&app, |app| {
            if let Some(tray) = app.tray_by_id(TRAY) {
                let _ = tray.set_tooltip(Some(text));
            }
        });
        let changed = states.changed();
        tokio::pin!(changed);
        let changed = loop {
            on_main(&app, move |app| draw(app, icon, frame));
            if icon != Icon::Working {
                break changed.await;
            }
            tokio::select! {
                changed = &mut changed => break changed,
                _ = ticks.tick() => frame += 1,
            }
        };
        if changed.is_err() {
            return;
        }
    }
}

/// Sends every change of the update to the page.
async fn follow_update(app: AppHandle) {
    let mut states = app.state::<Updater>().subscribe();
    loop {
        {
            let panel = app.state::<Panel>();
            let page = panel.update_page.lock().unwrap();
            let state = states.borrow_and_update();
            if let Some(page) = &*page {
                let _ = page.send(state.clone());
            }
        }
        if states.changed().await.is_err() {
            return;
        }
    }
}

fn draw(app: &AppHandle, icon: Icon, frame: usize) {
    let scale =
        (app.primary_monitor().ok().flatten()).map_or(1.0, |monitor| monitor.scale_factor());
    let (name, png) = icon.png(frame, scale);
    if let (Some(tray), Ok(image)) = (app.tray_by_id(TRAY), Image::from_bytes(png)) {
        if dry_run() {
            eprintln!("icon {name} {}px", image.width());
        }
        let _ = tray.set_icon(Some(image));
    }
}

// The panel's window

fn create_window(app: &AppHandle) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::default())
        .title("Thread Status")
        .inner_size(WIDTH, 220.0)
        .visible(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        // GTK ignores size changes on a window that is not resizable.
        .resizable(cfg!(target_os = "linux"))
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .build()?;
    Ok(())
}

fn window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(WINDOW)
}

fn on_window_event(window: &Window, event: &WindowEvent) {
    let app = window.app_handle();
    match event {
        WindowEvent::Focused(false) if window.is_visible().unwrap_or(false) => {
            *app.state::<Panel>().blurred_at.lock().unwrap() = Some(Instant::now());
            hide(app.clone());
        }
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            hide(app.clone());
        }
        WindowEvent::ScaleFactorChanged { .. } => {
            fit(app);
            draw(app, Icon::of(&app.state::<Panel>().state.borrow()), 0);
        }
        _ => {}
    }
}

fn show(app: &AppHandle) {
    app.state::<Updater>().refresh();
    fit(app);
    if let Some(window) = window(app) {
        let _ = window.show();
        let _ = window.set_focus();
        // On Linux the window appears a moment later, and Tauri drops the focus asked for before
        // that. Without the focus, neither Esc nor a click outside closes the panel.
        if cfg!(target_os = "linux") {
            tauri::async_runtime::spawn(async move {
                sleep(Duration::from_millis(100)).await;
                if window.is_visible().unwrap_or(false) {
                    let _ = window.set_focus();
                }
            });
        }
    }
}

/// Gives the window the panel's size and puts it next to the tray.
fn fit(app: &AppHandle) {
    let icon = (app.tray_by_id(TRAY))
        .and_then(|tray| tray.rect().ok().flatten())
        .map(|rect| {
            let at = rect.position.to_physical::<f64>(1.0);
            let size = rect.size.to_physical::<f64>(1.0);
            Area {
                x: at.x,
                y: at.y,
                width: size.width,
                height: size.height,
            }
        });
    let monitor = icon
        .and_then(|icon| {
            let (x, y) = icon.center();
            app.monitor_from_point(x, y).ok().flatten()
        })
        .or_else(|| app.primary_monitor().ok().flatten())
        .or_else(|| app.available_monitors().ok()?.into_iter().next());
    let (Some(window), Some(monitor)) = (window(app), monitor) else {
        return;
    };

    let area = monitor.work_area();
    let work = Area {
        x: area.position.x.into(),
        y: area.position.y.into(),
        width: area.size.width.into(),
        height: area.size.height.into(),
    };
    let scale = monitor.scale_factor();
    let gap = (GAP * scale).round();
    let height = *app.state::<Panel>().height.lock().unwrap();
    let size = (
        (WIDTH * scale).ceil(),
        (height * scale).ceil().min(work.height - 2.0 * gap),
    );
    let icon = icon.unwrap_or_else(|| tray_corner(&monitor, work));
    let (x, y) = place(icon, size, work, gap);
    let size = PhysicalSize::new(size.0, size.1);
    if cfg!(target_os = "linux") {
        // In this order the minimum never exceeds the maximum.
        let _ = window.set_min_size(None::<PhysicalSize<f64>>);
        let _ = window.set_max_size(Some(size));
        let _ = window.set_min_size(Some(size));
    }
    let _ = window.set_position(PhysicalPosition::new(x.round(), y.round()));
    let _ = window.set_size(size);
}

/// Linux does not tell where the icon is. Desktops keep the tray at the right end of their bar,
/// at the top or at the bottom of the screen.
fn tray_corner(monitor: &Monitor, work: Area) -> Area {
    let top = f64::from(monitor.position().y);
    Area {
        x: f64::from(monitor.position().x) + f64::from(monitor.size().width),
        y: if work.y > top {
            top
        } else {
            top + f64::from(monitor.size().height)
        },
        width: 0.0,
        height: 0.0,
    }
}

// What the page can ask for

#[tauri::command]
fn subscribe(panel: State<Panel>, states: Channel<PanelState>) {
    let mut page = panel.page.lock().unwrap();
    let _ = states.send(panel.state.borrow().clone());
    *page = Some(states);
}

#[tauri::command]
fn subscribe_update(panel: State<Panel>, updater: State<Updater>, states: Channel<UpdateState>) {
    let mut page = panel.update_page.lock().unwrap();
    let _ = states.send(updater.subscribe().borrow().clone());
    *page = Some(states);
}

#[tauri::command]
fn resize(app: AppHandle, height: f64) {
    *app.state::<Panel>().height.lock().unwrap() = height.clamp(1.0, 2000.0);
    fit(&app);
}

#[tauri::command]
fn open_thread(app: AppHandle, panel: State<Panel>, environment_id: String, id: String) {
    let known = matches!(
        &*panel.state.borrow(),
        PanelState::Live { rows, .. }
            if rows.iter().any(|row| row.id == id && row.environment_id == environment_id)
    );
    if known {
        open(&["threads", &environment_id, &id]);
        hide(app);
    }
}

/// T3 Code 0.1.17 starts or comes to the front for any link of its own, even one it does not know.
#[tauri::command]
fn open_app(app: AppHandle) {
    open(&["open"]);
    hide(app);
}

/// Only a click gets here. It does nothing while an update is running.
#[tauri::command]
fn update(app: AppHandle) {
    if dry_run() {
        eprintln!("update yerba");
        return;
    }
    let panel = app.state::<Panel>();
    let mut update = panel.update.lock().unwrap();
    // Replacing the handle of a running update would leave nothing to end it with.
    if (update.as_ref()).is_none_or(|update| update.inner().is_finished()) {
        let updater = app.state::<Updater>().inner().clone();
        *update = Some(tauri::async_runtime::spawn(async move {
            updater.update().await;
        }));
    }
}

#[tauri::command]
fn dismiss_update(updater: State<Updater>) {
    updater.dismiss();
}

#[tauri::command]
fn hide(app: AppHandle) {
    if let Some(window) = window(&app) {
        let _ = window.hide();
    }
}

/// Opens `t3code://<host>/<segments>`. Hide the panel after this, not before: Windows lets T3 Code
/// come to the front because the app that opens the link is in front.
fn open(link: &[&str]) {
    let mut url = Url::parse(&format!("t3code://{}", link[0])).expect("a fixed host");
    if link.len() > 1
        && let Ok(mut path) = url.path_segments_mut()
    {
        path.extend(&link[1..]);
    }
    if dry_run() {
        eprintln!("open {url}");
    } else if tauri_plugin_opener::open_url(url, None::<&str>).is_err() {
        eprintln!("T3 Code did not open: nothing handles t3code:// links");
    }
}

/// `YERBA_TRAY_DRY_RUN` prints links, icon changes and updates, and opens or runs nothing. Debug builds only.
fn dry_run() -> bool {
    cfg!(debug_assertions) && std::env::var_os("YERBA_TRAY_DRY_RUN").is_some()
}
