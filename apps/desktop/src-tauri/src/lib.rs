//! The rho desktop app.
//!
//! It runs the rho command line, opens the user's terminal, shows files in
//! Finder, and owns the windows and the menu bar icon. Everything else is in
//! the command line's own code.

mod allow;
mod rho;
mod shell_path;
mod terminal;
mod windows;

use std::{
    path::{Path, PathBuf},
    process::Command,
    thread,
};

use objc2_app_kit::NSWorkspace;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, RunEvent};
use tauri_plugin_dialog::DialogExt;

/// What the interface needs to know about this Mac.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct About {
    home: PathBuf,
    /// The terminal that Pi opens in.
    terminal: &'static str,
    /// The user can type `rho` in a terminal.
    has_command: bool,
    reduce_transparency: bool,
}

#[tauri::command]
async fn about(app: AppHandle) -> Result<About, String> {
    Ok(About {
        home: home(&app)?,
        terminal: terminal::preferred().name,
        has_command: shell_path::has("rho"),
        reduce_transparency: NSWorkspace::sharedWorkspace()
            .accessibilityDisplayShouldReduceTransparency(),
    })
}

/// Run a command in the user's terminal.
#[tauri::command]
async fn open_terminal(
    app: AppHandle,
    args: Vec<String>,
    cwd: Option<String>,
) -> Result<(), String> {
    allow::check_in_terminal(&args)?;
    let program = rho::Program::find(&app)?;
    let home = home(&app)?;
    let cwd = cwd.map_or(home, PathBuf::from);
    if !cwd.is_absolute() || !cwd.is_dir() {
        return Err(format!("{} isn't a folder.", cwd.display()));
    }
    let mut command = vec![text(&program.node)?, text(&program.main)?];
    command.extend(args.iter().map(String::as_str));
    let script = terminal::script(text(&cwd)?, shell_path::get(), &command)?;
    terminal::preferred().run(&scripts(&app)?, &script)
}

#[tauri::command]
async fn show_terminal() -> Result<(), String> {
    terminal::preferred().show()
}

/// Show one of rho's own files in Finder.
#[tauri::command]
async fn show_in_finder(app: AppHandle, path: PathBuf) -> Result<(), String> {
    let home = home(&app)?;
    let path = path
        .canonicalize()
        .map_err(|_| "These files no longer exist.")?;
    if !is_own_file(&home, &path) {
        return Err("The app only shows rho's own files.".into());
    }
    let status = Command::new("/usr/bin/open").arg("-R").arg(path).status();
    match status {
        Ok(status) if status.success() => Ok(()),
        _ => Err("rho couldn't open Finder.".into()),
    }
}

/// Whether a path is in one of the folders that rho made. Links must be
/// followed first.
fn is_own_file(home: &Path, path: &Path) -> bool {
    [".config/rho", ".cache/rho"]
        .iter()
        .filter_map(|folder| home.join(folder).canonicalize().ok())
        .any(|folder| path.starts_with(folder))
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Choice {
    File,
    Folder,
}

/// Let the user choose a file or folder. Resolves to nothing if they cancel.
#[tauri::command]
async fn choose(app: AppHandle, kind: Choice, title: String) -> Result<Option<String>, String> {
    let dialog = app
        .dialog()
        .file()
        .set_title(title)
        .set_can_create_directories(true);
    let dialog = match app.get_webview_window("main") {
        Some(window) => dialog.set_parent(&window),
        None => dialog,
    };
    let chosen = match kind {
        Choice::File => dialog.blocking_pick_file(),
        Choice::Folder => dialog.blocking_pick_folder(),
    };
    let Some(chosen) = chosen else {
        return Ok(None);
    };
    let path = chosen.into_path().map_err(|error| error.to_string())?;
    text(&path).map(|path| Some(path.to_owned()))
}

fn home(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().home_dir().map_err(|error| error.to_string())
}

/// Where the scripts for the terminal go.
fn scripts(app: &AppHandle) -> Result<PathBuf, String> {
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|error| error.to_string())?;
    Ok(cache.join("terminal"))
}

fn text(path: &Path) -> Result<&str, String> {
    path.to_str()
        .ok_or_else(|| format!("rho can't read the name of {}.", path.display()))
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(rho::Running::default())
        .manage(windows::PanelClosed::default())
        .invoke_handler(tauri::generate_handler![
            about,
            choose,
            open_terminal,
            show_in_finder,
            show_terminal,
            rho::rho,
            rho::rho_cancel,
            rho::rho_lines,
            windows::hide_panel,
            windows::quit,
            windows::resize_panel,
            windows::set_tray,
            windows::show_main,
        ])
        .setup(|app| {
            if let Ok(folder) = scripts(app.handle()) {
                terminal::delete_leftovers(&folder);
            }
            // Asking the shell takes a moment, so start before a screen needs it.
            thread::spawn(shell_path::get);
            windows::create(app.handle())?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the app couldn't start")
        .run(|app, event| {
            // The user opened the app again from the Dock or Finder.
            if let RunEvent::Reopen { .. } = event {
                let _ = windows::show_main(app.clone());
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, os::unix::fs::symlink};

    #[test]
    fn shows_only_files_that_rho_made() {
        let home = std::env::temp_dir().join(format!("rho-home-test-{}", std::process::id()));
        let inside = home.join(".config/rho/projects/app");
        fs::create_dir_all(&inside).unwrap();
        fs::create_dir_all(home.join(".config/rho-other")).unwrap();
        fs::create_dir_all(home.join(".ssh")).unwrap();
        symlink(home.join(".ssh"), inside.join("link")).unwrap();
        let allowed = |path: &str| is_own_file(&home, &home.join(path).canonicalize().unwrap());
        assert!(allowed(".config/rho/projects/app"));
        assert!(!allowed(".config/rho-other"));
        assert!(!allowed(".config/rho/projects/app/link"));
        assert!(!allowed(".ssh"));
        fs::remove_dir_all(&home).unwrap();
    }
}
