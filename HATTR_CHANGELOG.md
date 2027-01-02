# Hattr changelog

Hattr's own notes, shown in What's new. Format as Herdr's CHANGELOG.md:
`## [version] - date`, `<!-- spotlight -->` to open the window once after an
update, `- **Headline** detail`.

## [0.7.6] - 2027-01-02
- **Leaving a herd** Settings now says what leaving does on this computer, including when you are its last admin.
- **Leave even when it fails** If leaving a herd fails, you can now remove it from this computer anyway.

## [0.7.5] - 2027-01-01
- **Herd invite codes** Add a machine › Herd now takes Herdr's new `herdr-invite/1:` codes.
- **Newer herdr-core needed** Herd still asks for a herdr-core newer than 0.1.23; everything else works as before.

## [0.7.4] - 2026-12-31
- **About** Settings › About shows Hattr's version and links to its source and licenses; on a Mac, also from Hattr › About Hattr.

## [0.7.3] - 2026-12-30
- **Long output arrives whole** Commands run on a server through its Hattr tunnel no longer lose the end of long output now and then. A server gets this when its hattr-gate is updated.

## [0.7.2] - 2026-12-30
<!-- spotlight -->
- **Updates your way** Settings › Updates: Automatic, Notify only or Off, with a separate Download step.
- **A new Settings** Its own movable window, clearer pages; Add a machine and Setup sit together at the top of Machines.
- **System notifications** Alerts can go to macOS, Windows and Linux notifications; clicking one brings Hattr forward.
- **Faster and steadier** Only changed terminal rows redraw, opening terminals no longer blocks the window, and many fixes from Herdr (editor freezes, Windows scrolling, macOS sleep, Kitty images).

## [0.7.1] - 2026-12-06
- **Setup opens again from Settings** Settings › Machines › Setup now closes Settings first, so the welcome no longer opens hidden behind it.
- **Clearer server setup errors** When Cloudflare refuses the relay Worker, Hattr shows Cloudflare's own message instead of stopping without a word.
- **Linux: one missing library named** The installer tells you when libxkbcommon-x11 is missing, and how to install it.
- **Herdr's latest fixes** Panes fit better when another client controls them, and show when one does.

## [0.7.0] - 2026-12-06
<!-- spotlight -->
- **Hattr on Linux and Windows** Install it with one line on Linux (x86_64, ARM) or Windows (PowerShell); see the README. It updates itself there too.
- **Windows without WSL** Server tools run in Git for Windows' bash, or in WSL2 if you have it; the welcome installs Git and Node for you.
- **Cloudflare login with a code** Log in from any browser, even on your phone: Hattr shows a code and a link to copy. Cancel, try again, or use a browser link instead; it gives up after 5 minutes.
- **Sees your terminal login** If you already ran wrangler login yourself, Hattr finds it; Show details tells why when it doesn't.

## [0.6.0] - 2026-12-04
<!-- spotlight -->
- **Hattr updates itself** Install it once with one line (see the README), no build needed; from then on it downloads new releases and switches when you restart, like Herdr.
- **Get a server ready** After a server is set up, Hattr offers its pick (Claude Code, OpenWolf, cswap) or the agent CLIs you choose, installed without root. Later: Settings › Machines › Tools.
- **Faster server setup** hattr-gate comes ready-made from Hattr's release instead of being built on your Mac.
- **Add a machine stays put** While a server is being set up, Esc and clicks beside the window don't close it; save its .hattr file and copy the passphrase with a button.

## [0.5.0] - 2026-12-03
<!-- spotlight -->
- **Servers with no open port** Add a machine › Set up a server: Hattr sets the server up through your own Cloudflare account (free, no domain) and reaches it with nothing on it open to the internet, not even ssh afterwards.
- **Add from a .hattr file** A server set up this way gives a file and a passphrase; add it on any Mac with Add a machine › From a .hattr file.
- **Which core** Settings › Machines shows how each machine is reached: over ssh, or as a Hattr core through Cloudflare.
- **Setup, step by step** The welcome asks once: only this Mac, or your servers too. For servers it checks what Hattr needs (Node, a Cloudflare login, the account) and installs or logs in for you. Herdr's import shows only when Herdr is here.

## [0.4.5] - 2026-12-03
- **The Herdr yayla** It is always there and holds every space no other yayla picked, so no space gets lost. It can't be removed and shows no badge.
- **One space, one yayla** A yayla shows the spaces you pick into it, from any machine. Choose its machines at the top of its dialog, then tick their spaces below; click a machine's name to fold its list.
- **A face of its own** A new icon, yaylas over a night sky, and the name Hattr across the app.
- **Updates from your repo** Settings › Updates checks GitHub for new Hattr commits and new Herdr ones, and builds the new Hattr for you.
- **Every yayla gets an icon** Like its color, a new yayla starts with an icon no other one uses.

## [0.4.0] - 2026-12-02
- **Settings per yayla** Look, Keyboard and Alerts can differ in each yayla: pick the yayla at the top of those sections. Machines are shared by all.
- **Remove asks first** Removing a yayla asks before it goes; nothing in it closes.

## [0.3.5] - 2026-12-02
- **Import from Herdr** Bring Herdr's machines and spaces over from the Welcome screen. Herdr is only read; remote spaces are shared with it.

## [0.3.0] - 2026-12-02
- **Yaylas** Separate worlds in one window: each yayla has its own spaces, machines, color and icon. Switch with ⌘⌃1–9 or the names beside Files and Changes.
- **Red badges** A yayla in the background shows a red count when an agent there needs you.
