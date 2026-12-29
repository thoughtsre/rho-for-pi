//! The user's `PATH`.
//!
//! Apps that Finder starts get only macOS's own folders, so rho couldn't find
//! `sbx`. The login shell knows the rest.

use std::{
    env,
    io::Read,
    os::unix::{fs::PermissionsExt, process::CommandExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{OnceLock, mpsc},
    thread,
    time::Duration,
};

const MARK: &str = "rho-path-4f1c";
/// Where `sbx` and Git usually are, in case the shell gives no answer.
const USUAL: &[&str] = &[
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
    "/usr/sbin",
    "/sbin",
];
const WAIT: Duration = Duration::from_secs(8);

/// The user's `PATH`. Asks the login shell once, then remembers the answer.
pub fn get() -> &'static str {
    static PATH: OnceLock<String> = OnceLock::new();
    PATH.get_or_init(|| {
        let own = env::var("PATH").unwrap_or_default();
        merge(&[&ask_shell().unwrap_or_default(), &own])
    })
}

/// Whether the user can run this program by name.
pub fn has(program: &str) -> bool {
    find(program, get()).is_some()
}

fn find(program: &str, path: &str) -> Option<PathBuf> {
    path.split(':')
        .map(|folder| Path::new(folder).join(program))
        .find(|file| {
            file.metadata()
                .is_ok_and(|found| found.is_file() && found.permissions().mode() & 0o111 != 0)
        })
}

/// Join lists of folders, with the usual ones last. Leaves out repeats, and
/// relative folders, which would depend on where rho runs.
fn merge(paths: &[&str]) -> String {
    let mut folders: Vec<&str> = Vec::new();
    for folder in paths
        .iter()
        .flat_map(|path| path.split(':'))
        .chain(USUAL.iter().copied())
    {
        if folder.starts_with('/')
            && !folder.chars().any(char::is_control)
            && !folders.contains(&folder)
        {
            folders.push(folder);
        }
    }
    folders.join(":")
}

fn ask_shell() -> Option<String> {
    let shell = env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    // Some people set PATH in a file that only interactive shells read.
    let script = format!("echo {MARK}; /usr/bin/printenv PATH; echo {MARK}");
    let mut command = Command::new(shell);
    command
        .args(["-l", "-i", "-c", &script])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    // SAFETY: setsid is safe to call between fork and exec. Without its own
    // session, an interactive shell could take over the terminal that started
    // the app.
    unsafe {
        command.pre_exec(|| {
            libc::setsid();
            Ok(())
        });
    }
    let mut child = command.spawn().ok()?;
    let mut stdout = child.stdout.take()?;
    let (send, receive) = mpsc::channel();
    thread::spawn(move || {
        let mut text = String::new();
        let mut chunk = [0; 4096];
        // Stop at the second mark, because something that the shell started
        // could keep the pipe open.
        while text.matches(MARK).count() < 2 {
            match stdout.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(size) => text.push_str(&String::from_utf8_lossy(&chunk[..size])),
            }
        }
        let _ = send.send(text);
    });
    let text = receive.recv_timeout(WAIT);
    let _ = child.kill();
    let _ = child.wait();
    between_marks(&text.ok()?)
}

fn between_marks(text: &str) -> Option<String> {
    let mut parts = text.split(MARK);
    let (_, path, _) = (parts.next()?, parts.next()?, parts.next()?);
    let path = path.trim();
    (!path.is_empty()).then(|| path.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ignores_what_the_shell_prints_at_its_start() {
        let text = format!("Welcome!\n{MARK}\n/a/bin:/b/bin\n{MARK}\n");
        assert_eq!(between_marks(&text).as_deref(), Some("/a/bin:/b/bin"));
        assert_eq!(between_marks("Welcome!"), None);
        assert_eq!(between_marks(&format!("{MARK}\n\n{MARK}")), None);
    }

    #[test]
    fn keeps_the_order_and_adds_the_usual_folders() {
        assert_eq!(
            merge(&["/a:/usr/bin:relative::/a", "/b"]),
            "/a:/usr/bin:/b:/opt/homebrew/bin:/usr/local/bin:/bin:/usr/sbin:/sbin"
        );
    }

    #[test]
    fn asks_a_real_shell() {
        let path = get();
        assert!(path.split(':').any(|folder| folder == "/usr/bin"), "{path}");
        assert!(find("ls", path).is_some());
        assert!(find("no-such-program-4f1c", path).is_none());
    }
}
