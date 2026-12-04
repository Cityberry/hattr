# hattr-tunnel: reach a server with no open port

Hattr reaches a server's herdr-core through **Cloudflare**, on your own free
account, with **no inbound port** on the server and **no domain**:

```
Hattr ─ hattr-link ─wss─► your Worker (*.workers.dev) ─► Cloudflare Tunnel ─► cloudflared ─► hattr-gate (127.0.0.1) ─► herdr-core
            └──────────────── Noise, end to end: Cloudflare sees only ciphertext ────────────────┘
```

- **hattr-gate** runs on the server and listens on `127.0.0.1` only. The
  tunnel's `cloudflared` connects *out* to Cloudflare, so the firewall can stay
  closed.
- **hattr-link** runs on your Mac. herdr-core uses it the way it uses `ssh`:
  `hc machine add --via 'hattr-link NAME'`.
- **The relay** is a 10-line Worker ([relay/](relay/)). It hands each WebSocket to
  the tunnel through a Workers VPC binding and never reads the bytes.
- **Pairing** happens by file: `hattr-gate pair` writes a `.hattr` file
  (sealed with scrypt + ChaCha20-Poly1305) and prints its passphrase. Each
  paired Hattr has its own key, and `hattr-gate revoke NAME` cuts it off at once.

## One command

On the Mac, in the Hattr repo:

```sh
npx wrangler login                                   # once: the only permission step
scripts/hattr-server add myserver --ssh 'ssh me@1.2.3.4'
```

It does everything below. It creates the tunnel, the VPC service and the relay
on your account. It downloads hattr-gate for the server (Linux x86_64 or arm64)
from Hattr's release and installs it with cloudflared as systemd user services
(no root). Then it pairs this Mac and adds the machine to Hattr, which installs
herdr-core there from Herdr's release.
ssh is used once, for the setup. Afterwards the server needs no open port, and
it survives reboots.

- `--account ID`: needed when your login sees more than one Cloudflare account.
- It also writes `myserver.hattr` and prints a passphrase. Together they add
  this server to another Mac: `hattr-link import myserver.hattr`.
- Running it again repairs the setup and re-pairs this Mac.
- `scripts/hattr-server rm myserver --ssh '…'` removes all of it, on Cloudflare
  and on the server.

> [!NOTE]
> Workers VPC is in beta. This setup was tested on the free plan: WebSocket
> works, and the Worker never hits the CPU limit because it doesn't touch bytes.

## Setup from zero, by hand

You need:
- a Cloudflare account (free is fine);
- a server with herdr-core;
- a Mac with Hattr (`hattr-link` comes inside the release's Hattr.app, or
  `scripts/install-hattr-macos` puts it in `~/.local/bin`);
- a Linux server, x86_64 or arm64 (hattr-gate is built for those).

### 1. On the Mac: let Cloudflare in

```sh
npx wrangler login                      # opens the browser; this is the only permission step
npx wrangler whoami                     # note your account id
export CLOUDFLARE_ACCOUNT_ID=<account id>
```

### 2. On the Mac: create the tunnel and the relay

```sh
npx wrangler tunnel create hattr-myserver          # prints the tunnel ID
npx wrangler vpc service create hattr-myserver \
  --type http --tunnel-id <tunnel ID> --ipv4 127.0.0.1 --http-port 8790   # prints the service id

# The token cloudflared needs on the server:
curl -s -H "Authorization: Bearer $(npx wrangler auth token | tail -1)" \
  "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/cfd_tunnel/<tunnel ID>/token" \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["result"])' > tunnel.token

cd crates/hattr-tunnel/relay
sed -e 's/hattr-relay-SERVER/hattr-relay-myserver/' -e 's/VPC_SERVICE_ID/<service id>/' \
  wrangler.example.jsonc > wrangler.jsonc
npx wrangler deploy                     # prints https://hattr-relay-myserver.<you>.workers.dev
```

Copy `tunnel.token` to the server, for example with `scp`. Treat it like a
password: anyone who has it can run your tunnel. It still can't get past
hattr-gate.

### 3. On the server: cloudflared and hattr-gate (no root)

```sh
# cloudflared, as a single binary (use the -arm64 build on ARM servers):
mkdir -p ~/.local/bin
curl -fsSL -o ~/.local/bin/cloudflared \
  https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
chmod +x ~/.local/bin/cloudflared

# hattr-gate, from Hattr's latest release (hattr-gate-aarch64-linux-musl on ARM servers);
# check it against the release's SHA256SUMS:
curl -fsSL -o ~/.local/bin/hattr-gate \
  https://github.com/Cityberry/hattr/releases/latest/download/hattr-gate-x86_64-linux-musl
chmod +x ~/.local/bin/hattr-gate

hattr-gate init --url https://hattr-relay-myserver.<you>.workers.dev/
```

Keep both running. One way is systemd user units (`loginctl enable-linger $USER`
keeps them up after logout):

```ini
# ~/.config/systemd/user/hattr-gate.service
[Service]
Environment=PATH=%h/.local/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=%h/.local/bin/hattr-gate serve
Restart=always
[Install]
WantedBy=default.target
```

```ini
# ~/.config/systemd/user/hattr-tunnel.service
[Service]
ExecStart=/bin/sh -c 'exec %h/.local/bin/cloudflared tunnel --no-autoupdate run --token "$(cat %h/.config/hattr-gate/tunnel.token)"'
Restart=always
[Install]
WantedBy=default.target
```

```sh
mv tunnel.token ~/.config/hattr-gate/ && chmod 600 ~/.config/hattr-gate/tunnel.token
systemctl --user daemon-reload && systemctl --user enable --now hattr-gate hattr-tunnel
```

### 4. On the server: pair your Mac

```sh
hattr-gate pair my-mac        # writes my-mac.hattr and prints a passphrase
```

Copy `my-mac.hattr` to the Mac. Send the passphrase **another way**, or just
read it off the screen.

### 5. On the Mac: add the server

```sh
hattr-link import my-mac.hattr --name myserver   # asks the passphrase
hattr-link test myserver                         # ok: <server>, <herdr-core path>
HC_SESSION=hattr hc machine add --via 'hattr-link myserver' --name myserver
```

The server shows up in Hattr like any other machine.

## Day to day

| | |
|---|---|
| `hattr-gate links` | Hattrs paired with this server |
| `hattr-gate revoke NAME` | unpair one; takes effect on its next connection |
| `hattr-gate show` | the gate's public key, relay url, env |
| `hattr-link ls` / `rm NAME` | servers this Mac knows |

## What protects what

- **Ports:** none open. `cloudflared` dials out, and hattr-gate binds `127.0.0.1`.
- **The relay URL is public**, so the gate first checks a secret header and
  answers 404 without it, before any crypto runs.
- **Inside:** Noise IK (X25519, ChaCha20-Poly1305, BLAKE2s). The Mac checks the
  gate's key and the gate checks the Mac's key against `links/`. Cloudflare
  carries ciphertext only.
- **On the server**, a paired Hattr can run commands as the gate's user, the
  same as ssh. Run the gate as the user whose herdr-core you want to reach.

Cleanup on Cloudflare: `wrangler delete hattr-relay-myserver`,
`wrangler vpc service delete <id>`, `wrangler tunnel delete <tunnel ID>`.
