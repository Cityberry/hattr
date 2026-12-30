//! Hattr: reach a server's herdr-core with no open port on the server.
//!
//! ```text
//! Hattr (Mac)                       Cloudflare                     server
//! herdr-core --via 'hattr-link s1' ─ wss ─ Worker ─ Workers VPC ─ cloudflared ─ hattr-gate ─ sh -c <line>
//! ```
//!
//! - The server only dials out (cloudflared). Nothing listens on a public port:
//!   hattr-gate listens on 127.0.0.1, where cloudflared reaches it.
//! - `hattr-link` is the `--via` command of a herdr-core machine: the core runs
//!   `hattr-link <profile> "<line>"` the way it runs `ssh <host> "<line>"`,
//!   and talks to the remote core over its stdin and stdout.
//! - Inside the WebSocket every byte is end-to-end encrypted and authenticated
//!   with Noise IK (X25519, ChaChaPoly, BLAKE2s): the link knows the gate's
//!   public key, the gate lets in only the links it paired. Cloudflare (or
//!   anyone holding the URL) sees nothing and can do nothing.
//! - Pairing: `hattr-gate pair` writes a `.hattr` file sealed with a
//!   passphrase (scrypt + ChaCha20-Poly1305); `hattr-link import` opens it.
//!
//! Wire: each WebSocket binary message is one Noise message. The first two are
//! the handshake (the link's first payload is `{"line": ...}`, the gate answers
//! `{"ok": true}` or `{"error": ...}`); after that each payload is one frame:
//! a kind byte, then data.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as B64;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::{self, Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::{Duration, Instant};
use tungstenite::{Message, WebSocket};

pub const NOISE: &str = "Noise_IK_25519_ChaChaPoly_BLAKE2s";
pub const PROLOGUE: &[u8] = b"hattr-link/1";
/// The header the gate (and a relay Worker) checks before any crypto: cheap
/// noise filter for a public URL. The real lock is the Noise handshake.
pub const GATE_HEADER: &str = "x-hattr-gate";
/// Bytes of program output or input per frame.
const CHUNK: usize = 32 * 1024;
const POLL: Duration = Duration::from_millis(10);
const HANDSHAKE_WAIT: Duration = Duration::from_secs(20);
const PING_EVERY: Duration = Duration::from_secs(25);
/// How long closing waits for the other side's close.
const CLOSE_WAIT: Duration = Duration::from_secs(5);

/// Frame kinds after the handshake.
pub mod kind {
    /// stdin (link → gate) or stdout (gate → link).
    pub const DATA: u8 = 0;
    /// stdin closed (link → gate).
    pub const EOF: u8 = 1;
    /// The program ended: 4 bytes, its exit code (gate → link). Last frame.
    pub const EXIT: u8 = 2;
    /// stderr (gate → link).
    pub const ERR: u8 = 3;
}

// ---- keys and text ----------------------------------------------------------

pub struct Keys {
    pub private: Vec<u8>,
    pub public: Vec<u8>,
}

pub fn keypair() -> Keys {
    let kp = snow::Builder::new(NOISE.parse().expect("noise params")).generate_keypair().expect("a keypair");
    Keys { private: kp.private, public: kp.public }
}

pub fn b64(bytes: &[u8]) -> String {
    B64.encode(bytes)
}

pub fn unb64(text: &str) -> Result<Vec<u8>, String> {
    B64.decode(text.trim()).map_err(|e| format!("bad base64: {e}"))
}

fn random(n: usize) -> Vec<u8> {
    let mut b = vec![0; n];
    getrandom::getrandom(&mut b).expect("system randomness");
    b
}

/// A passphrase people can type: 16 Crockford base32 characters in groups of
/// four (80 bits), e.g. `7Q2K-9XPM-4HCD-W8RT`.
pub fn passphrase() -> String {
    const ALPHABET: &[u8] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    let bytes = random(16);
    let chars: Vec<char> = bytes.iter().map(|b| ALPHABET[(*b % 32) as usize] as char).collect();
    chars.chunks(4).map(|c| c.iter().collect::<String>()).collect::<Vec<_>>().join("-")
}

/// Typed passphrases: case and dashes don't matter.
fn normalize(pass: &str) -> String {
    pass.chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_ascii_uppercase()).collect()
}

// ---- profiles and the sealed pairing file -----------------------------------

/// What a link needs to reach one gate.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Profile {
    pub name: String,
    /// `wss://…workers.dev/` (or `ws://127.0.0.1:port/` when testing).
    pub url: String,
    /// The gate's public key (base64).
    pub gate: String,
    /// This link's private key (base64).
    pub key: String,
    /// Sent with the WebSocket upgrade (the gate's [`GATE_HEADER`]).
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
}

#[derive(Serialize, Deserialize)]
struct Sealed {
    hattr: u32,
    kdf: String,
    log_n: u8,
    salt: String,
    nonce: String,
    data: String,
}

const SEAL_LOG_N: u8 = 15;

fn seal_key(pass: &str, salt: &[u8], log_n: u8) -> Result<[u8; 32], String> {
    let params = scrypt::Params::new(log_n, 8, 1, 32).map_err(|e| e.to_string())?;
    let mut key = [0u8; 32];
    scrypt::scrypt(normalize(pass).as_bytes(), salt, &params, &mut key).map_err(|e| e.to_string())?;
    Ok(key)
}

/// The `.hattr` file: the profile sealed with a passphrase.
pub fn seal(profile: &Profile, pass: &str) -> Result<String, String> {
    use chacha20poly1305::aead::{Aead, KeyInit};
    let salt = random(16);
    let nonce = random(12);
    let key = seal_key(pass, &salt, SEAL_LOG_N)?;
    let cipher = chacha20poly1305::ChaCha20Poly1305::new((&key).into());
    let plain = serde_json::to_vec(profile).map_err(|e| e.to_string())?;
    let data = cipher.encrypt(nonce.as_slice().into(), plain.as_slice()).map_err(|_| "cannot seal".to_owned())?;
    let sealed = Sealed { hattr: 1, kdf: "scrypt".into(), log_n: SEAL_LOG_N, salt: b64(&salt), nonce: b64(&nonce), data: b64(&data) };
    serde_json::to_string_pretty(&sealed).map_err(|e| e.to_string())
}

/// Opens a `.hattr` file. A wrong passphrase and a damaged file read the same.
pub fn open(text: &str, pass: &str) -> Result<Profile, String> {
    use chacha20poly1305::aead::{Aead, KeyInit};
    let sealed: Sealed = serde_json::from_str(text).map_err(|_| "not a .hattr file".to_owned())?;
    if sealed.hattr != 1 || sealed.kdf != "scrypt" || !(10..=20).contains(&sealed.log_n) {
        return Err("a .hattr file this version can't read".into());
    }
    let key = seal_key(pass, &unb64(&sealed.salt)?, sealed.log_n)?;
    let cipher = chacha20poly1305::ChaCha20Poly1305::new((&key).into());
    let nonce = unb64(&sealed.nonce)?;
    if nonce.len() != 12 {
        return Err("not a .hattr file".into());
    }
    let plain = cipher
        .decrypt(nonce.as_slice().into(), unb64(&sealed.data)?.as_slice())
        .map_err(|_| "wrong passphrase (or a damaged file)".to_owned())?;
    serde_json::from_slice(&plain).map_err(|_| "not a .hattr file".to_owned())
}

/// Writes a file only its owner can read (on Windows, the profile folder's
/// own permissions already keep it to its owner).
pub fn write_private(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let temp = path.with_extension("new");
    let mut open = std::fs::OpenOptions::new();
    open.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut open, 0o600);
    let mut f = open.open(&temp)?;
    f.write_all(bytes)?;
    f.sync_all()?;
    std::fs::rename(temp, path)
}

/// `$name` from the environment, else `~/.config/<dir>`.
pub fn home_dir(env: &str, dir: &str) -> PathBuf {
    std::env::var_os(env).map(PathBuf::from).unwrap_or_else(|| {
        // HOME, or the profile folder on Windows.
        std::env::home_dir().unwrap_or_default().join(".config").join(dir)
    })
}

/// A plain name for files: letters, digits, `-`, `_`, `.`; 1 to 40.
pub fn check_name(name: &str) -> Result<(), String> {
    let ok = !name.is_empty() && name.len() <= 40 && !name.starts_with('.')
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b));
    if ok { Ok(()) } else { Err(format!("bad name {name:?}: letters, digits, - _ . (up to 40)")) }
}

// ---- the encrypted channel --------------------------------------------------

/// A socket whose reads time out, so one thread can both read and write.
pub trait Pollable: Read + Write {
    fn set_poll(&mut self, every: Option<Duration>) -> io::Result<()>;
}

impl Pollable for TcpStream {
    fn set_poll(&mut self, every: Option<Duration>) -> io::Result<()> {
        self.set_read_timeout(every)
    }
}

impl Pollable for tungstenite::stream::MaybeTlsStream<TcpStream> {
    fn set_poll(&mut self, every: Option<Duration>) -> io::Result<()> {
        match self {
            tungstenite::stream::MaybeTlsStream::Plain(s) => s.set_read_timeout(every),
            tungstenite::stream::MaybeTlsStream::Rustls(s) => s.sock.set_read_timeout(every),
            _ => Ok(()),
        }
    }
}

fn timed_out(e: &tungstenite::Error) -> bool {
    matches!(e, tungstenite::Error::Io(io) if matches!(io.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut))
}

/// One received thing.
enum Got {
    Noise(Vec<u8>),
    Nothing,
    Closed,
}

fn read_ws<S: Pollable>(ws: &mut WebSocket<S>) -> Result<Got, String> {
    match ws.read() {
        Ok(Message::Binary(b)) => Ok(Got::Noise(b.to_vec())),
        Ok(Message::Close(_)) => Ok(Got::Closed),
        Ok(_) => Ok(Got::Nothing),
        Err(e) if timed_out(&e) => Ok(Got::Nothing),
        Err(tungstenite::Error::ConnectionClosed | tungstenite::Error::AlreadyClosed) => Ok(Got::Closed),
        Err(e) => Err(e.to_string()),
    }
}

/// The next handshake message, waiting up to [`HANDSHAKE_WAIT`].
fn read_handshake<S: Pollable>(ws: &mut WebSocket<S>) -> Result<Vec<u8>, String> {
    let until = Instant::now() + HANDSHAKE_WAIT;
    loop {
        match read_ws(ws)? {
            Got::Noise(m) => return Ok(m),
            Got::Closed => return Err("the gate closed the connection".into()),
            Got::Nothing if Instant::now() > until => return Err("no answer from the gate".into()),
            Got::Nothing => {}
        }
    }
}

pub struct Channel<S: Pollable> {
    ws: WebSocket<S>,
    noise: snow::TransportState,
    buf: Vec<u8>,
}

impl<S: Pollable> Channel<S> {
    pub fn send(&mut self, kind: u8, data: &[u8]) -> Result<(), String> {
        let mut payload = Vec::with_capacity(data.len() + 1);
        payload.push(kind);
        payload.extend_from_slice(data);
        let n = self.noise.write_message(&payload, &mut self.buf).map_err(|e| e.to_string())?;
        self.ws.send(Message::Binary(self.buf[..n].to_vec().into())).map_err(|e| e.to_string())
    }

    /// One frame, None if nothing came in time, Err when it's over.
    fn recv(&mut self) -> Result<Option<(u8, Vec<u8>)>, String> {
        match read_ws(&mut self.ws)? {
            Got::Nothing => Ok(None),
            Got::Closed => Err("closed".into()),
            Got::Noise(m) => {
                let mut out = vec![0u8; m.len()];
                let n = self.noise.read_message(&m, &mut out).map_err(|_| "a frame failed authentication".to_owned())?;
                let (&k, data) = out[..n].split_first().ok_or("an empty frame")?;
                Ok(Some((k, data.to_vec())))
            }
        }
    }

    fn ping(&mut self) {
        let _ = self.ws.send(Message::Ping(Vec::new().into()));
    }

    fn close(&mut self) {
        let _ = self.ws.close(None);
        let _ = self.ws.flush();
        // Read what the peer already sent, up to its close: dropping a socket
        // with unread data resets it, and the peer loses the end of our output.
        let until = Instant::now() + CLOSE_WAIT;
        while Instant::now() < until && !matches!(read_ws(&mut self.ws), Ok(Got::Closed) | Err(_)) {}
    }
}

#[derive(Serialize, Deserialize)]
struct Hello {
    line: String,
}

#[derive(Serialize, Deserialize, Default)]
struct Answer {
    #[serde(default)]
    ok: bool,
    #[serde(default)]
    error: Option<String>,
}

// ---- the link (client) ------------------------------------------------------

/// Connects to the gate and runs `line` there, with `input` as its stdin.
/// Returns its exit code (255: the link itself failed, as ssh does).
pub fn run_link(profile: &Profile, line: &str, input: Box<dyn Read + Send>, out: &mut dyn Write, err: &mut dyn Write) -> i32 {
    match link(profile, line, input, out, err) {
        Ok(code) => code,
        Err(e) => {
            let _ = writeln!(err, "hattr-link {}: {e}", profile.name);
            255
        }
    }
}

fn link(profile: &Profile, line: &str, input: Box<dyn Read + Send>, out: &mut dyn Write, err: &mut dyn Write) -> Result<i32, String> {
    use tungstenite::client::IntoClientRequest as _;
    let mut request = profile.url.as_str().into_client_request().map_err(|e| format!("bad url {}: {e}", profile.url))?;
    for (k, v) in &profile.headers {
        let name = tungstenite::http::HeaderName::from_bytes(k.as_bytes()).map_err(|e| e.to_string())?;
        request.headers_mut().insert(name, v.parse().map_err(|_| format!("bad header {k}"))?);
    }
    // wss:// needs a rustls provider; installing twice is harmless.
    let _ = rustls::crypto::ring::default_provider().install_default();
    let (mut ws, _) = tungstenite::connect(request).map_err(|e| format!("cannot reach {}: {e}", profile.url))?;
    ws.get_mut().set_poll(Some(POLL)).map_err(|e| e.to_string())?;

    let mut hs = snow::Builder::new(NOISE.parse().expect("noise params"))
        .local_private_key(&unb64(&profile.key)?).map_err(|e| e.to_string())?
        .remote_public_key(&unb64(&profile.gate)?).map_err(|e| e.to_string())?
        .prologue(PROLOGUE).map_err(|e| e.to_string())?
        .build_initiator().map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 65535];
    let hello = serde_json::to_vec(&Hello { line: line.into() }).map_err(|e| e.to_string())?;
    if hello.len() > 60000 {
        return Err("the command is too long".into());
    }
    let n = hs.write_message(&hello, &mut buf).map_err(|e| e.to_string())?;
    ws.send(Message::Binary(buf[..n].to_vec().into())).map_err(|e| e.to_string())?;
    let reply = read_handshake(&mut ws)?;
    let n = hs.read_message(&reply, &mut buf).map_err(|_| "the gate isn't the one this profile was paired with".to_owned())?;
    let answer: Answer = serde_json::from_slice(&buf[..n]).unwrap_or_default();
    if !answer.ok {
        return Err(answer.error.unwrap_or_else(|| "the gate said no".into()));
    }
    let noise = hs.into_transport_mode().map_err(|e| e.to_string())?;
    let mut ch = Channel { ws, noise, buf };

    // stdin on its own thread; the socket stays with this one.
    let (tx, rx) = mpsc::channel::<Option<Vec<u8>>>();
    std::thread::spawn(move || {
        let mut input = input;
        let mut chunk = vec![0u8; CHUNK];
        loop {
            match input.read(&mut chunk) {
                Ok(0) | Err(_) => { let _ = tx.send(None); return; }
                Ok(n) => if tx.send(Some(chunk[..n].to_vec())).is_err() { return },
            }
        }
    });
    let mut last = Instant::now();
    let mut stdin_open = true;
    loop {
        while stdin_open {
            match rx.try_recv() {
                Ok(Some(data)) => { ch.send(kind::DATA, &data)?; last = Instant::now(); }
                Ok(None) | Err(mpsc::TryRecvError::Disconnected) => { ch.send(kind::EOF, &[])?; stdin_open = false; }
                Err(mpsc::TryRecvError::Empty) => break,
            }
        }
        match ch.recv() {
            Ok(Some((kind::DATA, data))) => { out.write_all(&data).map_err(|e| e.to_string())?; out.flush().map_err(|e| e.to_string())?; }
            Ok(Some((kind::ERR, data))) => { let _ = err.write_all(&data); let _ = err.flush(); }
            Ok(Some((kind::EXIT, data))) => {
                ch.close();
                return Ok(data.get(..4).map_or(255, |b| i32::from_be_bytes([b[0], b[1], b[2], b[3]])));
            }
            Ok(Some(_)) => {}
            Ok(None) => if last.elapsed() > PING_EVERY { ch.ping(); last = Instant::now(); },
            Err(e) => return Err(if e == "closed" { "the connection closed".into() } else { e }),
        }
    }
}

// ---- the gate (server) ------------------------------------------------------

/// The gate's home: `gate.json` (its key and settings) and `links/<name>.pub`
/// (one paired link each; deleting the file revokes it at once).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct GateConfig {
    /// Private key (base64).
    pub key: String,
    /// Public key (base64): what pairing files carry.
    pub public: String,
    /// The [`GATE_HEADER`] value a connection must send.
    pub secret: String,
    /// The public address links use (the Worker), written into pairing files.
    #[serde(default)]
    pub url: Option<String>,
    /// Environment for the programs links run (e.g. an isolated HC_SESSION).
    #[serde(default)]
    pub env: BTreeMap<String, String>,
}

impl Default for GateConfig {
    fn default() -> Self { Self::new() }
}

impl GateConfig {
    pub fn new() -> GateConfig {
        let keys = keypair();
        GateConfig { key: b64(&keys.private), public: b64(&keys.public), secret: b64(&random(18)), url: None, env: BTreeMap::new() }
    }

    pub fn load(home: &Path) -> Result<GateConfig, String> {
        let file = home.join("gate.json");
        let text = std::fs::read_to_string(&file).map_err(|e| format!("{}: {e} (run `hattr-gate init` first)", file.display()))?;
        serde_json::from_str(&text).map_err(|e| format!("{}: {e}", file.display()))
    }

    pub fn save(&self, home: &Path) -> Result<(), String> {
        let text = serde_json::to_vec_pretty(self).map_err(|e| e.to_string())?;
        write_private(&home.join("gate.json"), &text).map_err(|e| e.to_string())
    }
}

/// Pairs a new link: authorizes its key and returns the sealed file and the
/// passphrase that opens it.
pub fn pair(home: &Path, config: &GateConfig, name: &str, url: &str) -> Result<(String, String), String> {
    check_name(name)?;
    let pub_file = home.join("links").join(format!("{name}.pub"));
    if pub_file.exists() {
        return Err(format!("a link called {name} is already paired (hattr-gate revoke {name} first)"));
    }
    let keys = keypair();
    let profile = Profile {
        name: name.into(),
        url: url.into(),
        gate: config.public.clone(),
        key: b64(&keys.private),
        headers: [(GATE_HEADER.to_owned(), config.secret.clone())].into(),
    };
    let pass = passphrase();
    let file = seal(&profile, &pass)?;
    write_private(&pub_file, b64(&keys.public).as_bytes()).map_err(|e| e.to_string())?;
    Ok((file, pass))
}

/// The paired links' names and public keys, read now (so revoking is instant).
pub fn links(home: &Path) -> Vec<(String, Vec<u8>)> {
    let Ok(dir) = std::fs::read_dir(home.join("links")) else { return Vec::new() };
    let mut out: Vec<(String, Vec<u8>)> = dir.flatten().filter_map(|e| {
        let name = e.file_name().to_string_lossy().strip_suffix(".pub")?.to_owned();
        let key = unb64(&std::fs::read_to_string(e.path()).ok()?).ok()?;
        Some((name, key))
    }).collect();
    out.sort();
    out
}

/// Serves links on `listener` (127.0.0.1, behind cloudflared) until it fails.
pub fn serve(listener: std::net::TcpListener, home: PathBuf, log: fn(&str)) -> io::Result<()> {
    for stream in listener.incoming() {
        let Ok(stream) = stream else { continue };
        let home = home.clone();
        std::thread::spawn(move || {
            if let Err(e) = gate_one(stream, &home, log) {
                log(&format!("connection: {e}"));
            }
        });
    }
    Ok(())
}

fn gate_one(stream: TcpStream, home: &Path, log: fn(&str)) -> Result<(), String> {
    use tungstenite::handshake::server::{ErrorResponse, Request, Response};
    let config = GateConfig::load(home)?;
    let secret = config.secret.clone();
    // Cheap filter before any crypto: the URL is public, the header isn't.
    // (tungstenite's callback type fixes the Err shape.)
    #[allow(clippy::result_large_err)]
    let check = move |req: &Request, resp: Response| -> Result<Response, ErrorResponse> {
        let ok = req.headers().get(GATE_HEADER).and_then(|v| v.to_str().ok()) == Some(secret.as_str());
        if ok {
            Ok(resp)
        } else {
            let mut no = ErrorResponse::new(Some("not found".into()));
            *no.status_mut() = tungstenite::http::StatusCode::NOT_FOUND;
            Err(no)
        }
    };
    stream.set_read_timeout(Some(HANDSHAKE_WAIT)).map_err(|e| e.to_string())?;
    let mut ws = tungstenite::accept_hdr(stream, check).map_err(|e| format!("upgrade: {e}"))?;
    ws.get_mut().set_poll(Some(POLL)).map_err(|e| e.to_string())?;

    let mut hs = snow::Builder::new(NOISE.parse().expect("noise params"))
        .local_private_key(&unb64(&config.key)?).map_err(|e| e.to_string())?
        .prologue(PROLOGUE).map_err(|e| e.to_string())?
        .build_responder().map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 65535];
    let first = read_handshake(&mut ws)?;
    let n = hs.read_message(&first, &mut buf).map_err(|_| "a handshake that didn't decrypt".to_owned())?;
    let hello: Hello = serde_json::from_slice(&buf[..n]).map_err(|_| "a bad hello".to_owned())?;
    let remote = hs.get_remote_static().map(<[u8]>::to_vec).unwrap_or_default();
    let who = links(home).into_iter().find(|(_, k)| *k == remote).map(|(name, _)| name);
    let answer = match &who {
        Some(_) => Answer { ok: true, error: None },
        None => Answer { ok: false, error: Some("this link isn't paired with the gate (or was revoked)".into()) },
    };
    let n = hs.write_message(&serde_json::to_vec(&answer).unwrap_or_default(), &mut buf).map_err(|e| e.to_string())?;
    ws.send(Message::Binary(buf[..n].to_vec().into())).map_err(|e| e.to_string())?;
    let Some(who) = who else {
        let _ = ws.close(None);
        return Err("refused an unpaired key".into());
    };
    log(&format!("{who}: {}", hello.line.chars().take(120).collect::<String>()));
    let noise = hs.into_transport_mode().map_err(|e| e.to_string())?;
    let mut ch = Channel { ws, noise, buf };
    let code = run_program(&mut ch, &hello.line, &config.env)?;
    log(&format!("{who}: exit {code}"));
    Ok(())
}

enum Out {
    Data(u8, Vec<u8>),
    Exit(i32),
}

/// Runs `line` with `sh -c`, wiring its stdin, stdout and stderr to `ch`.
fn run_program<S: Pollable>(ch: &mut Channel<S>, line: &str, env: &BTreeMap<String, String>) -> Result<i32, String> {
    use std::process::{Command, Stdio};
    let mut child = Command::new("/bin/sh")
        .arg("-c").arg(line)
        .envs(env)
        .current_dir(std::env::var_os("HOME").unwrap_or_else(|| "/".into()))
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped())
        .spawn().map_err(|e| format!("cannot start sh: {e}"))?;
    let (tx, rx) = mpsc::channel::<Out>();
    let pipe = |mut from: Box<dyn Read + Send>, k: u8, tx: mpsc::Sender<Out>| std::thread::spawn(move || {
        let mut chunk = vec![0u8; CHUNK];
        while let Ok(n) = from.read(&mut chunk) {
            if n == 0 || tx.send(Out::Data(k, chunk[..n].to_vec())).is_err() { break }
        }
    });
    let outs = [
        pipe(Box::new(child.stdout.take().expect("piped")), kind::DATA, tx.clone()),
        pipe(Box::new(child.stderr.take().expect("piped")), kind::ERR, tx.clone()),
    ];
    let mut stdin = child.stdin.take();
    let child = std::sync::Arc::new(std::sync::Mutex::new(child));
    let waiter = child.clone();
    std::thread::spawn(move || {
        for t in outs { let _ = t.join(); }
        // Output first, then the exit code (the channel keeps order).
        let code = loop {
            match waiter.lock().expect("child").try_wait() {
                Ok(Some(s)) => break s.code().unwrap_or(255),
                Ok(None) => {}
                Err(_) => break 255,
            }
            std::thread::sleep(POLL);
        };
        let _ = tx.send(Out::Exit(code));
    });
    loop {
        loop {
            match rx.try_recv() {
                Ok(Out::Data(k, data)) => ch.send(k, &data)?,
                Ok(Out::Exit(code)) => {
                    ch.send(kind::EXIT, &code.to_be_bytes())?;
                    ch.close();
                    return Ok(code);
                }
                Err(_) => break,
            }
        }
        match ch.recv() {
            Ok(Some((kind::DATA, data))) => {
                if let Some(s) = stdin.as_mut() && s.write_all(&data).and_then(|_| s.flush()).is_err() {
                    stdin = None;
                }
            }
            Ok(Some((kind::EOF, _))) => stdin = None,
            Ok(_) => {}
            Err(_) => {
                // The link went away: so does the program.
                let _ = child.lock().expect("child").kill();
                return Ok(255);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hattr-tunnel-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn sealed_files_open_only_with_their_passphrase() {
        let p = Profile { name: "s1".into(), url: "wss://x.workers.dev/".into(), gate: b64(&[1; 32]), key: b64(&[2; 32]), headers: BTreeMap::new() };
        let pass = passphrase();
        assert_eq!(pass.len(), 19);
        let file = seal(&p, &pass).unwrap();
        assert!(!file.contains("workers.dev"), "nothing readable inside");
        assert_eq!(open(&file, &pass.to_lowercase().replace('-', " ")).unwrap(), p, "case and dashes don't matter");
        assert!(open(&file, "AAAA-BBBB-CCCC-DDDD").is_err());
        assert!(open("{}", &pass).is_err());
    }

    /// A gate on 127.0.0.1 and a link to it, as cloudflared would connect them.
    fn gate(name: &str) -> (PathBuf, GateConfig, String) {
        let home = temp(name);
        let mut config = GateConfig::new();
        config.env.insert("HATTR_TEST".into(), "from-gate".into());
        config.save(&home).unwrap();
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("ws://{}/", listener.local_addr().unwrap());
        let h = home.clone();
        std::thread::spawn(move || serve(listener, h, |_| {}));
        (home, config, url)
    }

    fn run(profile: &Profile, line: &str, input: &'static [u8]) -> (i32, String, String) {
        let (mut out, mut err) = (Vec::new(), Vec::new());
        let code = run_link(profile, line, Box::new(input), &mut out, &mut err);
        (code, String::from_utf8_lossy(&out).into(), String::from_utf8_lossy(&err).into())
    }

    #[test]
    fn a_paired_link_runs_commands_with_stdin_stdout_stderr_and_exit_code() {
        let (home, config, url) = gate("run");
        let (file, pass) = pair(&home, &config, "mac", &url).unwrap();
        let profile = open(&file, &pass).unwrap();
        let (code, out, err) = run(&profile, "echo \"$HATTR_TEST\"; wc -c; echo oops >&2; exit 7", b"twelve bytes");
        assert_eq!((code, out.split_whitespace().collect::<Vec<_>>(), err.trim()), (7, vec!["from-gate", "12"], "oops"));
        // Big output arrives whole and in order.
        let (code, out, _) = run(&profile, "seq 1 200000", b"");
        assert_eq!(code, 0);
        assert_eq!(out.lines().count(), 200000);
        assert_eq!(out.lines().last(), Some("200000"));
        assert!(pair(&home, &config, "mac", &url).is_err(), "names are unique");
    }

    #[test]
    fn strangers_and_revoked_links_get_nothing() {
        let (home, config, url) = gate("deny");
        let (file, pass) = pair(&home, &config, "mac", &url).unwrap();
        let profile = open(&file, &pass).unwrap();
        // A key the gate never paired.
        let stranger = Profile { key: b64(&keypair().private), ..profile.clone() };
        let (code, out, err) = run(&stranger, "echo hi", b"");
        assert_eq!((code, out.as_str()), (255, ""));
        assert!(err.contains("isn't paired"), "{err}");
        // The right key without the header doesn't even get a WebSocket.
        let headless = Profile { headers: BTreeMap::new(), ..profile.clone() };
        assert_eq!(run(&headless, "echo hi", b"").0, 255);
        // A gate with another key: the link notices.
        let fake = Profile { gate: b64(&keypair().public), ..profile.clone() };
        assert_eq!(run(&fake, "echo hi", b"").0, 255);
        assert_eq!(run(&profile, "echo hi", b"").1.trim(), "hi");
        std::fs::remove_file(home.join("links/mac.pub")).unwrap();
        assert_eq!(run(&profile, "echo hi", b"").0, 255, "revoked at once");
    }
}
