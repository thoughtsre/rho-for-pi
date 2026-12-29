//! Runs the rho command line that comes with the app.

use std::{
    collections::HashMap,
    env,
    io::{self, BufRead, BufReader, Read, Write},
    os::unix::process::CommandExt,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::Mutex,
    thread,
};

use serde::Serialize;
use tauri::{AppHandle, Manager, ipc::Channel};

use crate::{allow, shell_path};

/// Where the app keeps Node and rho.
#[derive(Clone)]
pub struct Program {
    pub node: PathBuf,
    pub main: PathBuf,
}

impl Program {
    pub fn find(app: &AppHandle) -> Result<Self, String> {
        let program = if tauri::is_dev() {
            // While developing, use the repo's own build, and the Node that
            // started the app.
            let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..");
            Self {
                node: env::var_os("npm_node_execpath")
                    .unwrap_or("node".into())
                    .into(),
                main: repo.canonicalize().unwrap_or(repo).join("dist/cli/main.js"),
            }
        } else {
            let own = env::current_exe().map_err(|error| error.to_string())?;
            let resources = app
                .path()
                .resource_dir()
                .map_err(|error| error.to_string())?;
            Self {
                node: own.with_file_name("node"),
                main: resources.join("rho/dist/cli/main.js"),
            }
        };
        match program.main.is_file() {
            true => Ok(program),
            false => Err("The rho app is damaged. Install it again.".into()),
        }
    }
}

/// What a command printed.
#[derive(Debug, Serialize)]
pub struct Output {
    code: i32,
    stdout: String,
    stderr: String,
}

/// Commands that are running and can be cancelled, by the ID that the
/// interface gave them.
#[derive(Default)]
pub struct Running(Mutex<HashMap<String, i32>>);

/// Run a command and wait for it.
#[tauri::command]
pub async fn rho(
    app: AppHandle,
    args: Vec<String>,
    cwd: Option<String>,
    input: Option<String>,
) -> Result<Output, String> {
    allow::check(&args)?;
    in_background(move || {
        let child = start(&app, &args, cwd, input.is_some())?;
        finish(child, input, |_| {}).map_err(|error| error.to_string())
    })
    .await
}

/// Run a command, and pass on each line when it is printed.
#[tauri::command]
pub async fn rho_lines(
    app: AppHandle,
    id: String,
    args: Vec<String>,
    cwd: Option<String>,
    lines: Channel<String>,
) -> Result<Output, String> {
    allow::check(&args)?;
    in_background(move || {
        let child = start(&app, &args, cwd, false)?;
        let running = app.state::<Running>();
        let pid = i32::try_from(child.id()).map_err(|error| error.to_string())?;
        running.0.lock().unwrap().insert(id.clone(), pid);
        let output = finish(child, None, |line| match line {
            Some(line) => drop(lines.send(line.to_owned())),
            // Its process ID can be used again once finish has waited for it.
            None => drop(running.0.lock().unwrap().remove(&id)),
        });
        output.map_err(|error| error.to_string())
    })
    .await
}

/// Stop a command, as Ctrl+C would in a terminal.
#[tauri::command]
pub fn rho_cancel(running: tauri::State<'_, Running>, id: String) {
    let running = running.0.lock().unwrap();
    if let Some(pid) = running.get(&id) {
        // SAFETY: kill has no memory effects. The process leads its own group,
        // and is still in the map, so nothing else has its ID.
        unsafe { libc::kill(-pid, libc::SIGINT) };
    }
}

async fn in_background<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| error.to_string())?
}

fn start(
    app: &AppHandle,
    args: &[String],
    cwd: Option<String>,
    input: bool,
) -> Result<Child, String> {
    let program = Program::find(app)?;
    let home = app.path().home_dir().map_err(|error| error.to_string())?;
    let cwd = cwd.map_or(home, PathBuf::from);
    if !cwd.is_absolute() || !cwd.is_dir() {
        return Err(format!("{} isn't a folder.", cwd.display()));
    }
    Command::new(program.node)
        .arg(program.main)
        .args(args)
        .current_dir(cwd)
        .env("PATH", shell_path::get())
        .env_remove("NODE_OPTIONS")
        .stdin(if input { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // Its own group, so that cancelling also reaches sbx.
        .process_group(0)
        .spawn()
        .map_err(|error| format!("rho couldn't start: {error}"))
}

/// Read what a process prints until it ends. Calls `each` with every line, then
/// with `None` before it waits for the process.
fn finish(
    mut child: Child,
    input: Option<String>,
    mut each: impl FnMut(Option<&str>),
) -> io::Result<Output> {
    let mut stderr = child.stderr.take().expect("stderr is piped");
    let errors = thread::spawn(move || {
        let mut text = Vec::new();
        let _ = stderr.read_to_end(&mut text);
        String::from_utf8_lossy(&text).into_owned()
    });
    if let (Some(input), Some(mut stdin)) = (input, child.stdin.take()) {
        // A command that has failed already doesn't read this.
        let _ = stdin.write_all(input.as_bytes());
    }
    let mut lines = BufReader::new(child.stdout.take().expect("stdout is piped"));
    let mut stdout = Vec::new();
    loop {
        let from = stdout.len();
        if !lines
            .read_until(b'\n', &mut stdout)
            .is_ok_and(|size| size > 0)
        {
            break;
        }
        each(Some(String::from_utf8_lossy(&stdout[from..]).trim_end()));
    }
    let stderr = errors.join().unwrap_or_default();
    each(None);
    Ok(Output {
        code: child.wait()?.code().unwrap_or(-1),
        stdout: String::from_utf8_lossy(&stdout).into_owned(),
        stderr,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shell(script: &str) -> Child {
        Command::new("/bin/sh")
            .args(["-c", script])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap()
    }

    #[test]
    fn passes_on_each_line_and_keeps_everything() {
        let mut seen = Vec::new();
        let child = shell("cat; echo two; echo bad >&2; exit 3");
        let output = finish(child, Some("one\n".into()), |line| {
            seen.push(line.map(str::to_owned))
        })
        .unwrap();
        assert_eq!(seen, [Some("one".into()), Some("two".into()), None]);
        assert_eq!(
            (output.code, &*output.stdout, &*output.stderr),
            (3, "one\ntwo\n", "bad\n")
        );
    }

    #[test]
    fn reads_a_lot_of_errors_without_waiting_forever() {
        let output = finish(
            shell("head -c 300000 /dev/zero >&2; echo done"),
            None,
            |_| {},
        )
        .unwrap();
        assert_eq!(output.stdout, "done\n");
        assert_eq!(output.stderr.len(), 300_000);
    }
}
