//! Which rho commands the app may run.
//!
//! The webview asks for a command as a list of arguments. Anything that isn't
//! listed here is refused, so a bug in the interface can't delete something
//! without a preview, or run another program.

/// One rho command, and the arguments that the app may give it.
struct Rule {
    words: &'static [&'static str],
    /// The fewest and most names or paths after the command.
    names: (usize, usize),
    /// Options without a value.
    flags: &'static [&'static str],
    /// Options with one value.
    values: &'static [&'static str],
    /// Options with one or more values.
    lists: &'static [&'static str],
    /// At least one of these must be there.
    needs: &'static [&'static str],
}

const RULE: Rule = Rule {
    words: &[],
    names: (0, 0),
    flags: &[],
    values: &[],
    lists: &[],
    needs: &[],
};

const JSON: &[&str] = &["--json"];
const APPROVAL: &[&str] = &["--preview", "--approve"];
const PROFILE_LISTS: &[&str] = &[
    "--add",
    "--remove",
    "--repo-level",
    "--user-level",
    "--set",
    "--unset",
    "--models",
    "--keys",
    "--env",
    "--mcp-servers",
];
const PROFILE_EDIT_LISTS: &[&str] = &[
    "--add",
    "--remove",
    "--repo-level",
    "--user-level",
    "--set",
    "--unset",
    "--models",
    "--keys",
    "--env",
    "--unset-env",
    "--mcp-servers",
];
const ANY: usize = usize::MAX;

/// Commands that print a result.
const COMMANDS: &[Rule] = &[
    Rule {
        words: &["project", "list"],
        flags: JSON,
        needs: JSON,
        ..RULE
    },
    Rule {
        words: &["project", "show"],
        names: (1, 1),
        flags: JSON,
        needs: JSON,
        ..RULE
    },
    Rule {
        words: &["project", "move"],
        names: (2, 2),
        flags: JSON,
        needs: JSON,
        ..RULE
    },
    approved(&["project", "remove"], (1, 1)),
    Rule {
        words: &["sandbox", "list"],
        flags: JSON,
        needs: JSON,
        ..RULE
    },
    approved(&["sandbox", "reset"], (1, 1)),
    approved(&["sandbox", "remove"], (1, 1)),
    approved(&["sandbox", "prune"], (0, 0)),
    Rule {
        words: &["sessions"],
        flags: &["--json", "--no-start"],
        needs: JSON,
        ..RULE
    },
    Rule {
        words: &["init"],
        flags: &["--update", "--reset", "--keep-existing", "--preview"],
        values: &["--profile", "--approve"],
        needs: APPROVAL,
        ..RULE
    },
    Rule {
        words: &["launch"],
        names: (0, 1),
        flags: &["--prepare", "--json"],
        needs: &["--prepare"],
        ..RULE
    },
    Rule {
        words: &["resource", "list"],
        flags: JSON,
        needs: JSON,
        ..RULE
    },
    Rule {
        words: &["resource", "add"],
        names: (1, ANY),
        flags: &["--keep-existing", "--preview"],
        values: &["--use-case", "--type", "--name", "--approve"],
        lists: &["--keys"],
        needs: APPROVAL,
    },
    approved(&["resource", "remove"], (1, 1)),
    Rule {
        words: &["profile", "list"],
        flags: JSON,
        needs: JSON,
        ..RULE
    },
    Rule {
        words: &["profile", "show"],
        names: (1, 1),
        flags: JSON,
        needs: JSON,
        ..RULE
    },
    Rule {
        words: &["profile", "create"],
        names: (1, 1),
        flags: JSON,
        lists: PROFILE_LISTS,
        needs: JSON,
        ..RULE
    },
    Rule {
        words: &["profile", "edit"],
        names: (1, 1),
        flags: &[
            "--json",
            "--default-models",
            "--no-keys",
            "--no-mcp-servers",
        ],
        lists: PROFILE_EDIT_LISTS,
        needs: JSON,
        ..RULE
    },
    approved(&["profile", "remove"], (1, 1)),
    Rule {
        words: &["model", "list"],
        flags: &["--json", "--no-check"],
        needs: JSON,
        ..RULE
    },
    Rule {
        words: &["model", "probe"],
        names: (1, 1),
        flags: JSON,
        needs: JSON,
        ..RULE
    },
    Rule {
        words: &["model", "add"],
        flags: &["--json-input"],
        needs: &["--json-input"],
        ..RULE
    },
    Rule {
        words: &["model", "add"],
        names: (1, 1),
        flags: &["--start"],
        values: &["--provider"],
        needs: &["--start"],
        ..RULE
    },
    // Without an ID, rho adds only models that it knows, which are OpenAI's.
    Rule {
        words: &["model", "add"],
        values: &["--url"],
        needs: &["--url"],
        ..RULE
    },
    approved(&["model", "remove"], (1, 1)),
    Rule {
        words: &["model", "remove"],
        flags: &["--preview"],
        values: &["--provider", "--approve"],
        needs: APPROVAL,
        ..RULE
    },
    Rule {
        words: &["key", "list"],
        flags: JSON,
        needs: JSON,
        ..RULE
    },
    Rule {
        words: &["mcp", "list"],
        flags: JSON,
        needs: JSON,
        ..RULE
    },
    Rule {
        words: &["wizard", "status"],
        flags: JSON,
        needs: JSON,
        ..RULE
    },
    Rule {
        words: &["wizard", "review"],
        flags: JSON,
        needs: JSON,
        ..RULE
    },
    Rule {
        words: &["wizard", "save"],
        names: (1, 1),
        flags: JSON,
        needs: JSON,
        ..RULE
    },
    Rule {
        words: &["wizard", "discard"],
        flags: &["--json", "--yes"],
        needs: &["--yes"],
        ..RULE
    },
    Rule {
        words: &["wizard", "finish"],
        flags: JSON,
        needs: JSON,
        ..RULE
    },
    Rule {
        words: &["doctor"],
        names: (0, 1),
        flags: &["--json", "--no-start"],
        needs: JSON,
        ..RULE
    },
];

/// Commands that need a terminal, because they run Pi or `sbx` asks something.
const IN_TERMINAL: &[Rule] = &[
    Rule {
        words: &["launch"],
        names: (0, 1),
        flags: &["--prepared"],
        needs: &["--prepared"],
        ..RULE
    },
    Rule {
        words: &["resume"],
        names: (1, 1),
        ..RULE
    },
    Rule {
        words: &["wizard"],
        flags: &["--review-later"],
        needs: &["--review-later"],
        ..RULE
    },
    Rule {
        words: &["key", "set"],
        names: (1, 1),
        ..RULE
    },
    Rule {
        words: &["key", "remove"],
        names: (1, 1),
        ..RULE
    },
    Rule {
        words: &["key", "add"],
        names: (1, 1),
        values: &["--header"],
        lists: &["--host"],
        needs: &["--host"],
        ..RULE
    },
    Rule {
        words: &["mcp", "add"],
        names: (1, 1),
        values: &["--url", "--header"],
        needs: &["--url"],
        ..RULE
    },
    Rule {
        words: &["mcp", "login"],
        names: (1, 1),
        ..RULE
    },
    Rule {
        words: &["mcp", "remove"],
        names: (1, 1),
        ..RULE
    },
];

/// A command that deletes something, so it needs a preview or its approval.
const fn approved(words: &'static [&'static str], names: (usize, usize)) -> Rule {
    Rule {
        words,
        names,
        flags: &["--preview"],
        values: &["--approve"],
        needs: APPROVAL,
        ..RULE
    }
}

/// Check a command that the app reads the result of.
pub fn check(args: &[String]) -> Result<(), String> {
    check_against(COMMANDS, args)
}

/// Check a command that runs in the user's terminal.
pub fn check_in_terminal(args: &[String]) -> Result<(), String> {
    // "Resume latest" is the only option that the app gives to Pi.
    let args = match args {
        [first, rest @ .., dashes, option]
            if first == "launch" && dashes == "--" && option == "--continue" =>
        {
            let kept = rest.len() + 1;
            &args[..kept]
        }
        _ => args,
    };
    check_against(IN_TERMINAL, args)
}

fn check_against(rules: &[Rule], args: &[String]) -> Result<(), String> {
    if let Some(bad) = args.iter().find(|arg| arg.chars().any(char::is_control)) {
        return Err(format!(
            "rho can't use {bad:?}, because it has a control character."
        ));
    }
    if rules.iter().any(|rule| rule.accepts(args)) {
        return Ok(());
    }
    Err(format!(
        "The app isn't allowed to run \"rho {}\".",
        args.join(" ")
    ))
}

impl Rule {
    fn accepts(&self, args: &[String]) -> bool {
        let words = self.words.len();
        if args.len() < words || args[..words].iter().ne(self.words.iter()) {
            return false;
        }
        let rest = &args[words..];
        let mut names = 0;
        let mut needed = self.needs.is_empty();
        let mut at = 0;
        while at < rest.len() {
            let arg = rest[at].as_str();
            at += 1;
            if !arg.starts_with('-') {
                names += 1;
                continue;
            }
            needed |= self.needs.contains(&arg);
            let following = rest[at..]
                .iter()
                .take_while(|next| !next.starts_with('-'))
                .count();
            if self.flags.contains(&arg) {
                continue;
            } else if self.values.contains(&arg) && following > 0 {
                at += 1;
            } else if self.lists.contains(&arg) && following > 0 {
                at += following;
            } else {
                return false;
            }
        }
        needed && names >= self.names.0 && names <= self.names.1
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(line: &str) -> Vec<String> {
        line.split(' ').map(str::to_owned).collect()
    }

    #[test]
    fn accepts_what_the_screens_use() {
        for line in [
            "project list --json",
            "project show app-1a2b3c --json",
            "project remove app-1a2b3c --preview",
            "sandbox prune --approve 0f0f",
            "sessions --json --no-start",
            "init --profile coding --reset --approve 0f0f --keep-existing",
            "launch app-1a2b3c --prepare --json",
            "launch --prepare --json",
            "resource add /a/b /a/c --use-case coding --type skill --preview",
            "profile edit coding --add a b --repo-level a --set x=1 --unset y --json",
            "model add --json-input",
            "model add qwen --provider local --start",
            "model add --url https://api.openai.com/v1",
            "model remove --provider openai-api --preview",
            "profile edit coding --models local/a paid/b --json",
            "profile edit coding --default-models --json",
            "profile edit coding --keys A_KEY B_KEY --env LOG_LEVEL=debug --json",
            "profile edit coding --unset-env LOG_LEVEL --mcp-servers linear --json",
            "profile edit coding --no-keys --no-mcp-servers --json",
            "profile create coding --keys A_KEY --mcp-servers linear --json",
            "resource add npm:a@1.2.3 --type mcp --name a --keys A_KEY --use-case b --preview",
            "key list --json",
            "mcp list --json",
            "wizard discard --yes",
            "doctor app-1a2b3c --json --no-start",
        ] {
            assert_eq!(check(&args(line)), Ok(()), "{line}");
        }
    }

    /// The interface's own tests write this list, so both sides stay the same.
    #[test]
    fn accepts_every_command_of_the_interface() {
        let commands: std::collections::BTreeMap<String, Vec<Vec<String>>> =
            serde_json::from_str(include_str!("../../src/rho/commands.json")).unwrap();
        for command in &commands["run"] {
            assert_eq!(check(command), Ok(()), "{command:?}");
        }
        for command in &commands["terminal"] {
            assert_eq!(check_in_terminal(command), Ok(()), "{command:?}");
        }
    }

    #[test]
    fn refuses_everything_else() {
        for line in [
            "",
            "wizard",
            "launch app-1a2b3c",
            "launch app-1a2b3c --prepare --prepared",
            "launch app-1a2b3c --prepare -- --continue",
            "project",
            "project remove app-1a2b3c",
            "project remove app-1a2b3c --yes",
            "project remove app-1a2b3c --preview --yes",
            "project remove app-1a2b3c --approve",
            "project remove --preview",
            "sandbox prune -y",
            "init --profile coding",
            "init --profile=coding --preview",
            "resource add /a/b --yes",
            "model add qwen --url https://example.com",
            "model add --url https://example.com --key",
            "model remove --provider local",
            "model remove --provider local --yes",
            "profile create coding --default-models --json",
            "profile create coding --no-keys --json",
            "profile create coding --unset-env LOG_LEVEL --json",
            "key set openai-api",
            "key remove openai-api",
            "key add A_KEY --host api.example.com",
            "mcp list",
            "mcp add linear --url https://mcp.example.com",
            "mcp login linear",
            "mcp remove linear",
            "profile edit coding --add",
            "project show a b --json",
            "project list",
        ] {
            assert!(check(&args(line)).is_err(), "{line}");
        }
    }

    #[test]
    fn runs_only_pi_and_prompts_in_a_terminal() {
        for line in [
            "launch app-1a2b3c --prepared",
            "launch --prepared -- --continue",
            "resume a41f09",
            "wizard --review-later",
            "key set openai-api",
            "key remove openai-api",
            "key add A_KEY --host api.example.com *.example.org --header X-Key",
            "mcp add linear --url https://mcp.example.com/mcp",
            "mcp add linear --url https://mcp.example.com/mcp --header Authorization",
            "mcp login linear",
            "mcp remove linear",
        ] {
            assert_eq!(check_in_terminal(&args(line)), Ok(()), "{line}");
        }
        for line in [
            "launch app-1a2b3c",
            "launch app-1a2b3c --prepared -- --extension /tmp/x.ts",
            "launch app-1a2b3c --prepared -- --continue --extension",
            "resume",
            "resume a41f09 -- --continue",
            "wizard",
            "wizard discard --yes",
            "project list --json",
            "key set",
            "key set openai-api office",
            "key remove",
            "key remove openai-api --force",
            "key list --json",
            "key add A_KEY",
            "key add A_KEY --host",
            "mcp list --json",
            "mcp add linear",
            "mcp add linear --url https://mcp.example.com --yes",
            "mcp add linear docs --url https://mcp.example.com",
            "mcp login",
            "mcp remove linear --force",
        ] {
            assert!(check_in_terminal(&args(line)).is_err(), "{line}");
        }
    }

    #[test]
    fn refuses_control_characters() {
        for name in ["a\nb", "a\u{1b}[31m", "a\u{0}", "a\u{85}b"] {
            let args = ["project", "show", name, "--json"].map(str::to_owned);
            assert!(check(&args).is_err(), "{name:?}");
        }
    }
}
