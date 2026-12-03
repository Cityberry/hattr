//! hattr-link: the `--via` command of a herdr-core machine behind a hattr-gate.
//! herdr-core runs `hattr-link NAME "<line>"` the way it runs `ssh HOST "<line>"`.
use hattr_tunnel::{Profile, check_name, home_dir, open, run_link, write_private};
use std::io::Read as _;
use std::path::{Path, PathBuf};

const HELP: &str = "hattr-link: reach a server's herdr-core through its hattr-gate.

  hattr-link import FILE.hattr [--name NAME]   add a server (asks the passphrase; or $HATTR_PASSPHRASE)
  hattr-link ls                                servers added here
  hattr-link rm NAME                           forget one
  hattr-link test NAME                         check the way there
  hattr-link NAME \"<command>\"                 run a command there (what herdr-core does)

Then: hc machine add --via 'hattr-link NAME' --name NAME
Home: $HATTR_LINK_HOME, else ~/.config/hattr-link.";

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let home = home_dir("HATTR_LINK_HOME", "hattr-link");
    match run(&args, &home) {
        Ok(code) => std::process::exit(code),
        Err(e) => {
            eprintln!("hattr-link: {e}");
            std::process::exit(255);
        }
    }
}

fn profile_path(home: &Path, name: &str) -> Result<PathBuf, String> {
    check_name(name)?;
    Ok(home.join(format!("{name}.json")))
}

fn load(home: &Path, name: &str) -> Result<Profile, String> {
    let path = profile_path(home, name)?;
    let text = std::fs::read_to_string(&path).map_err(|_| format!("no server called {name} (hattr-link ls)"))?;
    serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))
}

/// The passphrase: $HATTR_PASSPHRASE, else typed on the terminal (not shown).
fn ask_pass() -> Result<String, String> {
    if let Ok(p) = std::env::var("HATTR_PASSPHRASE") { return Ok(p); }
    let tty = || std::fs::File::open("/dev/tty").map_err(|_| "no terminal to ask the passphrase: set HATTR_PASSPHRASE".to_owned());
    eprint!("passphrase: ");
    let stty = |arg: &str| std::process::Command::new("stty").arg(arg).stdin(tty().ok().map_or(std::process::Stdio::null(), Into::into)).status();
    let _ = stty("-echo");
    let mut line = String::new();
    let r = std::io::BufRead::read_line(&mut std::io::BufReader::new(tty()?), &mut line);
    let _ = stty("echo");
    eprintln!();
    r.map_err(|e| e.to_string())?;
    Ok(line.trim().to_owned())
}

fn run(args: &[String], home: &Path) -> Result<i32, String> {
    match args.first().map(String::as_str) {
        None | Some("-h" | "--help" | "help") => { println!("{HELP}"); Ok(0) }
        Some("import") => {
            let file = args.get(1).ok_or("import FILE.hattr")?;
            let mut text = String::new();
            std::fs::File::open(file).and_then(|mut f| f.read_to_string(&mut text)).map_err(|e| format!("{file}: {e}"))?;
            let mut profile = open(&text, &ask_pass()?)?;
            if let Some(i) = args.iter().position(|a| a == "--name") {
                profile.name = args.get(i + 1).ok_or("--name NAME")?.clone();
            }
            let path = profile_path(home, &profile.name)?;
            let json = serde_json::to_vec_pretty(&profile).map_err(|e| e.to_string())?;
            write_private(&path, &json).map_err(|e| e.to_string())?;
            let me = std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_else(|_| "hattr-link".into());
            println!("added {}\nnext: hc machine add --via '{me} {}' --name {}", profile.name, profile.name, profile.name);
            Ok(0)
        }
        Some("ls") => {
            let mut names: Vec<String> = std::fs::read_dir(home).into_iter().flatten().flatten()
                .filter_map(|e| e.file_name().to_string_lossy().strip_suffix(".json").map(str::to_owned)).collect();
            names.sort();
            for n in names {
                let url = load(home, &n).map(|p| p.url).unwrap_or_default();
                println!("{n}\t{url}");
            }
            Ok(0)
        }
        Some("rm") => {
            let name = args.get(1).ok_or("rm NAME")?;
            std::fs::remove_file(profile_path(home, name)?).map_err(|_| format!("no server called {name}"))?;
            println!("forgot {name}");
            Ok(0)
        }
        Some("test") => {
            let profile = load(home, args.get(1).ok_or("test NAME")?)?;
            let code = run_link(&profile, "echo \"ok: $(hostname), $(command -v herdr-core || echo 'no herdr-core')\"", Box::new(std::io::empty()), &mut std::io::stdout(), &mut std::io::stderr());
            Ok(code)
        }
        Some(name) => {
            let profile = load(home, name)?;
            let line = args.get(1).ok_or(format!("{name} \"<command>\""))?;
            Ok(run_link(&profile, line, Box::new(std::io::stdin()), &mut std::io::stdout(), &mut std::io::stderr()))
        }
    }
}
