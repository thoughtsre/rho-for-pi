//! Opens rho in the user's terminal, through a `.command` file.

use std::{
    fs::{self, DirBuilder, OpenOptions},
    io::Write,
    os::unix::fs::{DirBuilderExt, OpenOptionsExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::atomic::{AtomicU32, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

use objc2_app_kit::NSWorkspace;
use objc2_foundation::NSString;

/// A terminal that rho can open.
#[derive(Clone, Copy)]
pub struct Terminal {
    pub name: &'static str,
    id: &'static str,
}

const ITERM: Terminal = Terminal {
    name: "iTerm",
    id: "com.googlecode.iterm2",
};
const TERMINAL: Terminal = Terminal {
    name: "Terminal",
    id: "com.apple.Terminal",
};

/// iTerm if it is installed, and otherwise macOS's own Terminal.
pub fn preferred() -> Terminal {
    let workspace = NSWorkspace::sharedWorkspace();
    let id = NSString::from_str(ITERM.id);
    match workspace.URLForApplicationWithBundleIdentifier(&id) {
        Some(_) => ITERM,
        None => TERMINAL,
    }
}

impl Terminal {
    /// Run a script in a new window.
    pub fn run(self, folder: &Path, script: &str) -> Result<(), String> {
        let file = write_script(folder, script)
            .map_err(|error| format!("rho couldn't write a file for {}: {error}", self.name))?;
        // iTerm asks before it runs a file that another app opens, every time.
        // With AppleScript, macOS asks only once. If the user refuses that,
        // iTerm's own question is still a way to go on.
        if self.id == ITERM.id && run_in_iterm(&file) {
            return Ok(());
        }
        self.open(Some(&file))
    }

    /// Bring its windows to the front.
    pub fn show(self) -> Result<(), String> {
        self.open(None)
    }

    fn open(self, file: Option<&Path>) -> Result<(), String> {
        let status = Command::new("/usr/bin/open")
            .args(["-b", self.id])
            .args(file)
            .status();
        match status {
            Ok(status) if status.success() => Ok(()),
            _ => Err(format!("rho couldn't open {}.", self.name)),
        }
    }
}

/// Resolves to whether iTerm took the file.
fn run_in_iterm(file: &Path) -> bool {
    const SCRIPT: &str = r#"on run {target}
  set toRun to quoted form of target
  tell application id "com.googlecode.iterm2"
    create window with default profile command toRun
    activate
  end tell
end run"#;
    let status = Command::new("/usr/bin/osascript")
        .args(["-e", SCRIPT])
        .arg(file)
        .stderr(Stdio::null())
        .status();
    status.is_ok_and(|status| status.success())
}

/// The script that runs a program in a folder.
///
/// The window stays open if the program fails, so that the user can read why.
pub fn script(folder: &str, path: &str, command: &[&str]) -> Result<String, String> {
    let folder = quote(folder)?;
    let path = quote(path)?;
    let command = command
        .iter()
        .map(|part| quote(part))
        .collect::<Result<Vec<_>, _>>()?
        .join(" ");
    Ok(format!(
        r#"#!/bin/sh
rm -f -- "$0"
clear
cd -- {folder} || exit 1
unset NODE_OPTIONS
PATH={path}
export PATH
{command}
code=$?
if [ "$code" -ne 0 ]; then
  printf '\nPress Return to close this window. '
  read -r _
fi
exit "$code"
"#
    ))
}

/// Quote a value for the shell. Refuses control characters, because a terminal
/// could act on them.
fn quote(value: &str) -> Result<String, String> {
    if value.chars().any(char::is_control) {
        return Err(format!(
            "rho can't use {value:?}, because it has a control character."
        ));
    }
    Ok(format!("'{}'", value.replace('\'', r"'\''")))
}

fn write_script(folder: &Path, script: &str) -> std::io::Result<PathBuf> {
    static COUNT: AtomicU32 = AtomicU32::new(0);
    DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(folder)?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let count = COUNT.fetch_add(1, Ordering::Relaxed);
    let file = folder.join(format!("rho-{now}-{count}.command"));
    let mut open = OpenOptions::new();
    open.write(true)
        .create_new(true)
        .mode(0o700)
        .open(&file)?
        .write_all(script.as_bytes())?;
    Ok(file)
}

/// Delete scripts that never ran. The others delete themselves.
pub fn delete_leftovers(folder: &Path) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for file in entries.flatten().map(|entry| entry.path()) {
        if file
            .extension()
            .is_some_and(|extension| extension == "command")
        {
            let _ = fs::remove_file(file);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    /// Run a script as the terminal would, with nothing to read.
    fn run(folder: &str, command: &[&str]) -> (String, bool, PathBuf) {
        let made = env::temp_dir().join(format!("rho-terminal-test-{}", std::process::id()));
        let text = script(folder, "/usr/bin:/bin", command).unwrap();
        let file = write_script(&made, &text).unwrap();
        let output = Command::new(&file).stdin(Stdio::null()).output().unwrap();
        (
            String::from_utf8(output.stdout).unwrap(),
            output.status.success(),
            file,
        )
    }

    #[test]
    fn passes_every_value_as_it_is() {
        let odd = r#"it's "$HOME" `id` \ $(id); rm -rf x & * ~"#;
        let (text, ok, file) = run("/", &["/usr/bin/printf", "[%s]", odd, "", "-n"]);
        assert!(ok);
        assert!(text.ends_with(&format!("[{odd}][][-n]")), "{text}");
        assert!(!file.exists());
    }

    #[test]
    fn runs_in_the_folder_and_keeps_the_exit_code() {
        let folder = env::temp_dir().join("rho it's a test");
        fs::create_dir_all(&folder).unwrap();
        let (text, ..) = run(folder.to_str().unwrap(), &["/bin/pwd"]);
        assert!(text.contains("rho it's a test"), "{text}");
        fs::remove_dir(&folder).unwrap();
        let (text, ok, _) = run("/", &["/usr/bin/false"]);
        assert!(!ok);
        assert!(text.contains("Press Return"), "{text}");
        let (_, ok, _) = run("/no/such/folder", &["/usr/bin/true"]);
        assert!(!ok);
    }

    #[test]
    fn refuses_control_characters() {
        assert!(script("/a\nb", "/bin", &["x"]).is_err());
        assert!(script("/a", "/bin", &["x\u{1b}]0;title\u{7}"]).is_err());
        assert!(script("/a", "/bin\n", &["x"]).is_err());
    }
}
