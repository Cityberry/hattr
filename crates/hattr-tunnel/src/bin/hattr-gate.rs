//! hattr-gate: runs on the server, next to herdr-core. Listens on 127.0.0.1
//! only (cloudflared reaches it there); lets in the links it paired.
use hattr_tunnel::{GateConfig, home_dir, links, pair};
use std::path::PathBuf;

const HELP: &str = "hattr-gate: lets paired Hattr apps reach this server's herdr-core, with no open port.

  hattr-gate init [--url URL] [--env K=V]...   make the gate's key (once); URL: the public relay
                                                (https://NAME.SUB.workers.dev/), env: for programs it runs
  hattr-gate serve [--listen 127.0.0.1:8790]   serve (keep it running: cloudflared forwards here)
  hattr-gate pair NAME [--url URL] [--out F]   pair a new Hattr: writes NAME.hattr and prints its passphrase
  hattr-gate links                             paired Hattrs
  hattr-gate revoke NAME                       unpair one (takes effect at once)
  hattr-gate show                              the public key, url and env

Home: $HATTR_GATE_HOME, else ~/.config/hattr-gate.";

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let home = home_dir("HATTR_GATE_HOME", "hattr-gate");
    if let Err(e) = run(&args, home) {
        eprintln!("hattr-gate: {e}");
        std::process::exit(1);
    }
}

fn flag(args: &[String], name: &str) -> Option<String> {
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned()
}

fn flags(args: &[String], name: &str) -> Vec<String> {
    args.windows(2).filter(|w| w[0] == name).map(|w| w[1].clone()).collect()
}

fn to_ws(url: &str) -> String {
    let url = url.trim();
    if let Some(rest) = url.strip_prefix("https://") { format!("wss://{rest}") }
    else if let Some(rest) = url.strip_prefix("http://") { format!("ws://{rest}") }
    else { url.to_owned() }
}

fn run(args: &[String], home: PathBuf) -> Result<(), String> {
    match args.first().map(String::as_str) {
        Some("init") => {
            let mut config = match GateConfig::load(&home) {
                Ok(c) => c,
                Err(_) => GateConfig::new(),
            };
            if let Some(url) = flag(args, "--url") { config.url = Some(to_ws(&url)); }
            for kv in flags(args, "--env") {
                let (k, v) = kv.split_once('=').ok_or(format!("--env {kv}: write K=V"))?;
                config.env.insert(k.into(), v.into());
            }
            config.save(&home)?;
            println!("gate ready in {}\npublic key {}", home.display(), config.public);
            Ok(())
        }
        Some("serve") => {
            let addr = flag(args, "--listen").unwrap_or_else(|| "127.0.0.1:8790".into());
            GateConfig::load(&home)?;
            let listener = std::net::TcpListener::bind(&addr).map_err(|e| format!("cannot listen on {addr}: {e}"))?;
            eprintln!("hattr-gate on {addr}, home {}", home.display());
            hattr_tunnel::serve(listener, home, |m| eprintln!("hattr-gate: {m}")).map_err(|e| e.to_string())
        }
        Some("pair") => {
            let name = args.get(1).filter(|n| !n.starts_with('-')).ok_or("pair NAME")?;
            let config = GateConfig::load(&home)?;
            let url = flag(args, "--url").map(|u| to_ws(&u)).or(config.url.clone())
                .ok_or("no relay url: give --url (or set it with init --url)")?;
            let (file, pass) = pair(&home, &config, name, &url)?;
            let out = PathBuf::from(flag(args, "--out").unwrap_or_else(|| format!("{name}.hattr")));
            hattr_tunnel::write_private(&out, file.as_bytes()).map_err(|e| format!("{}: {e}", out.display()))?;
            println!("paired {name}\nfile        {}\npassphrase  {pass}\nIn Hattr: Settings › Machines › Add from file, or `hattr-link import {}`.", out.display(), out.display());
            Ok(())
        }
        Some("links") => {
            for (name, _) in links(&home) { println!("{name}"); }
            Ok(())
        }
        Some("revoke") => {
            let name = args.get(1).ok_or("revoke NAME")?;
            hattr_tunnel::check_name(name)?;
            std::fs::remove_file(home.join("links").join(format!("{name}.pub"))).map_err(|_| format!("no link called {name}"))?;
            println!("revoked {name}");
            Ok(())
        }
        Some("show") => {
            let c = GateConfig::load(&home)?;
            println!("public key {}\nurl        {}\nenv        {:?}", c.public, c.url.as_deref().unwrap_or("(none)"), c.env);
            Ok(())
        }
        _ => { println!("{HELP}"); Ok(()) }
    }
}
