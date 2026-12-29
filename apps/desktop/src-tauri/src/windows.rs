//! The main window, the menu bar icon and its panel.

use std::{
    sync::Mutex,
    time::{Duration, Instant},
};

use serde::Deserialize;
use tauri::{
    ActivationPolicy, AppHandle, LogicalPosition, LogicalSize, Manager, Rect, TitleBarStyle,
    WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
    image::Image,
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    utils::config::BackgroundThrottlingPolicy,
    window::{Effect, EffectState, EffectsBuilder},
};

const MAIN: &str = "main";
const PANEL: &str = "panel";
const TRAY: &str = "rho";
const PANEL_WIDTH: f64 = 320.0;

/// What the menu bar icon shows.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TrayState {
    Idle,
    Starting,
    Running,
    Attention,
}

impl TrayState {
    fn icon(self) -> tauri::Result<Image<'static>> {
        Image::from_bytes(match self {
            Self::Idle => include_bytes!("../icons/tray-idle.png"),
            Self::Starting => include_bytes!("../icons/tray-starting.png"),
            Self::Running => include_bytes!("../icons/tray-running.png"),
            Self::Attention => include_bytes!("../icons/tray-attention.png"),
        })
    }
}

/// When the panel last closed because the user clicked somewhere else.
#[derive(Default)]
pub struct PanelClosed(Mutex<Option<Instant>>);

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    create_main(app)?;
    create_panel(app)?;
    TrayIconBuilder::with_id(TRAY)
        .icon_templated(TrayState::Idle.icon()?)
        .tooltip("rho")
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                rect,
                ..
            } = event
            {
                let _ = toggle_panel(tray.app_handle(), rect);
            }
        })
        .build(app)?;
    Ok(())
}

fn create_main(app: &AppHandle) -> tauri::Result<()> {
    let window = builder(app, MAIN, "index.html")
        .title("rho")
        .inner_size(1280.0, 860.0)
        .min_inner_size(760.0, 520.0)
        .title_bar_style(TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(LogicalPosition::new(20.0, 24.0))
        // Launches go on while the window is closed.
        .background_throttling(BackgroundThrottlingPolicy::Disabled)
        .effects(
            EffectsBuilder::new()
                .effect(Effect::UnderWindowBackground)
                .state(EffectState::FollowsWindowActiveState)
                .build(),
        )
        .build()?;
    let app = app.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = hide_main(&app);
        }
    });
    Ok(())
}

fn create_panel(app: &AppHandle) -> tauri::Result<()> {
    let window = builder(app, PANEL, "panel.html")
        .title("rho menu bar panel")
        .inner_size(PANEL_WIDTH, 200.0)
        .decorations(false)
        .resizable(false)
        .visible(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .accept_first_mouse(true)
        .effects(
            EffectsBuilder::new()
                .effect(Effect::Popover)
                .state(EffectState::Active)
                .radius(14.0)
                .build(),
        )
        .build()?;
    let app = app.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Focused(false) = event {
            *app.state::<PanelClosed>().0.lock().unwrap() = Some(Instant::now());
            let _ = hide_panel(app.clone());
        }
    });
    Ok(())
}

/// Both windows show only the app's own pages.
fn builder<'a>(
    app: &'a AppHandle,
    label: &str,
    page: &str,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let dev = app
        .config()
        .build
        .dev_url
        .clone()
        .filter(|_| tauri::is_dev());
    WebviewWindowBuilder::new(app, label, WebviewUrl::App(page.into()))
        .transparent(true)
        .on_navigation(move |url| {
            url.scheme() == "tauri" || dev.as_ref().is_some_and(|dev| dev.origin() == url.origin())
        })
}

fn window(app: &AppHandle, label: &str) -> tauri::Result<WebviewWindow> {
    app.get_webview_window(label)
        .ok_or(tauri::Error::WindowNotFound)
}

fn toggle_panel(app: &AppHandle, icon: Rect) -> tauri::Result<()> {
    let panel = window(app, PANEL)?;
    // A click on the icon takes the focus from an open panel, which closes it.
    let closed = *app.state::<PanelClosed>().0.lock().unwrap();
    if panel.is_visible()? || closed.is_some_and(|at| at.elapsed() < Duration::from_millis(250)) {
        return panel.hide();
    }
    let scale = panel.scale_factor()?;
    let at: LogicalPosition<f64> = icon.position.to_logical(scale);
    let size: LogicalSize<f64> = icon.size.to_logical(scale);
    let mut left = at.x + size.width / 2.0 - PANEL_WIDTH / 2.0;
    if let Some(monitor) = app.monitor_from_point(at.x * scale, at.y * scale)? {
        let start: LogicalPosition<f64> = monitor.position().to_logical(scale);
        let width: LogicalSize<f64> = monitor.size().to_logical(scale);
        left = left.clamp(start.x + 8.0, start.x + width.width - PANEL_WIDTH - 8.0);
    }
    panel.set_position(LogicalPosition::new(left, at.y + size.height + 4.0))?;
    panel.show()?;
    panel.set_focus()
}

/// Close the main window. rho stays in the menu bar.
fn hide_main(app: &AppHandle) -> tauri::Result<()> {
    window(app, MAIN)?.hide()?;
    app.set_activation_policy(ActivationPolicy::Accessory)
}

#[tauri::command]
pub fn show_main(app: AppHandle) -> tauri::Result<()> {
    app.set_activation_policy(ActivationPolicy::Regular)?;
    let main = window(&app, MAIN)?;
    main.unminimize()?;
    main.show()?;
    main.set_focus()
}

#[tauri::command]
pub fn hide_panel(app: AppHandle) -> tauri::Result<()> {
    window(&app, PANEL)?.hide()
}

#[tauri::command]
pub fn resize_panel(app: AppHandle, height: f64) -> tauri::Result<()> {
    window(&app, PANEL)?.set_size(LogicalSize::new(PANEL_WIDTH, height.clamp(80.0, 900.0)))
}

/// Set the menu bar icon, and the number beside it. One sandbox has no number.
#[tauri::command]
pub fn set_tray(app: AppHandle, state: TrayState, running: u32) -> tauri::Result<()> {
    let Some(tray) = app.tray_by_id(TRAY) else {
        return Ok(());
    };
    tray.set_icon_templated(Some(state.icon()?))?;
    tray.set_title((running > 1).then(|| running.to_string()))
}

#[tauri::command]
pub fn quit(app: AppHandle) {
    app.exit(0);
}
