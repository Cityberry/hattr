# HATTR — plan (herdr-app tabanı)

HATTR, [herdr-app](https://github.com/herdrdev/herdr-app) (Apache-2.0) üzerine kurulu kişisel bir fork.
Kullanıcı günlük olarak Herdr.app + herdr-core kullanıyor; TUI (`herdr`) fork'u (`~/Projects/hattr`)
ilk denemeydi, oradaki kararlar ve `yayla.rs` mantığı buraya taşınır.

> **Yayla**: sürünün mevsime göre taşındığı yer. Her yayla kendi space'lerini, makinelerini
> ve ayarlarını taşır; yaylalar arasında tek kısayolla geçilir.

## 1. Kararlar

| Konu | Karar |
|---|---|
| Kavram adı | **Yayla**. Hiyerarşi: Yayla → Space → Tab → Pane |
| Switcher | Sağ kenarda dikey şerit (layout bloğu + mod), kısayollar |
| Makine | Tanım ortak (core'da). Yayla sadece hangi makinenin space'lerini göstereceğini seçer |
| Arka plan yaylaları | Bağlı kalır; şeritte agent rozeti |
| Ayarlar | Global + yayla bazlı override (env, dizin/shell, renk, bildirim) |
| Atanmamış space | Varsayılan yaylada görünür, hiçbir şey kaybolmaz |
| Upstream | Soft fork, düzenli rebase. Upstream'e PR/issue yok |
| Core | **Dokunulmaz** (core kuralı: layout/workspace kavramı core'a girmez). `hattr-core` fork'u sadece referans/izole test için |

## 2. Mimari özet

- App = gpui (vendored) + JSON layout ağacı (`defaults/layouts/main.json`) + QuickJS mod'ları (`defaults/mods/*`).
- `Space { id, name, folder, machine, tabs, active, rest }` (`src/model.rs:31`). Paylaşılan kısmı her makinenin
  core'unda `"herdr-app"` dokümanı olarak (`src/mirror*.rs`); ekran başı durum `view.json`.
  `rest` bilinmeyen alanları korur → `"yayla": "<id>"` etiketi şema kırmadan saklanır.
- Space geçişi: `space.select/next/prev` (`src/window.rs:3397`), tüm space'leri indeksliyor.
- Makineler core'da (`hc machine add ... [--via cmd]`); app `machine.list` ile okur, space'leri makineye göre gruplar.
- Mod API (`defaults/herdr.d.ts`): `spaces()`, `machines()`, `agents()`, `run()`, `hc()`, `shared/setShared`,
  `openOverlay`, `notify`, `setBadge`, `theme()`. Mod'lar filtreleme yapamaz → küçük Rust yaması gerekli.
- Core'un auth modeli yok: socket'e erişen = tam shell. Misafir/mobil için ayrı gateway şart.

## 3. Ortam ve güvenlik kuralları

- Rust 1.95.0 (CI pin), zig 0.16.0 (`~/.local/zig/...`), submodule `vendor/ghostty`.
- **Asla**: `just install` (Herdr.app'i ezer), hattr-core'da `just install` (gerçek core'u değiştirir/restart eder),
  `HERDR_APP_HOME` olmadan binary başlatmak, agent shell'inden çıplak `hc` çalıştırmak.
- Dev çalıştırma: `HC_SESSION=hattr-dev HERDR_APP_HOME=<scratch> HERDR_APP_ID=<ayrı id> target/debug/herdr-app`
  (bkz. `scripts/sandbox`). → Faz 0'da `just hattr-dev` tarifi.

## 4. Fazlar

### Faz 0 — Fork hijyeni ✅ (izole build+çalıştırma; HATTR.app kurulumu henüz çalıştırılmadı)
1. ✅ `just hattr-dev` (`scripts/hattr-dev`): `/var/tmp/hattr-dev` altında izole home/core/state, app id `hattr-dev`. Doğrulandı: gerçek core ve SSH bağlantıları etkilenmiyor.
2. ✅ `just hattr-install` (`scripts/install-hattr-macos`): `~/Applications/HATTR.app`, bundle `dev.hattr.app`, core session `hattr`, home `~/.config/hattr-app`, CLI `~/.local/bin/hattr-app`. Not: makineler Herdr'dan ayrı, HATTR'a yeniden eklenir.
3. ✅ Kaynaktan build güncelleme yapmaz (`src/update.rs`, `HERDR_APP_RELEASE` yok). CLI link sadece `Herdr.app` yolunda çalışır. HATTR, kurulu upstream `herdr-core` binary'sini ayrı session ile kullanır.
4. Görünen branding: uygulama adı, pencere başlığı, ikon (sonra).
5. ✅ `just upstream-sync` (upstream/master). README notu: sonra.

### Faz 1 — Yayla modeli (~1 oturum)
- `src/yayla.rs`: TUI'deki `yayla.rs` mantığının portu. Yayla listesi app home'da `yayla.json`
  (`id, label, short, color, machines`), aktif yayla ekran başı (`view.json` yanında).
- Space üyeliği: space'in `rest.yayla` alanı (core dokümanında, tüm ekranlarda tutarlı).

### Faz 2 — Filtreleme ✅ (kullanıcı testi 2026-12-02)
- `spaces()` yayınında, `space.select/next/prev` indekslemesinde ve aktif-space fallback'inde aktif yaylaya filtre.
- `space.new` aktif yaylayı etiketler. Komutlar: `yayla.select:N`, `yayla.next`, `yayla.prev`, `space.move-to-yayla`.
- Makine filtresi: yaylanın makinelerinin space'leri görünür; bağlantılar kopmaz.

### Faz 3 — Sağ şerit ✅ (kullanıcı testi 2026-12-02)
- Layout: geçiş üst tab çubuğunda (Files/Changes yanında, `sheet-tabs/yayla.js`); pencere sağ kenarında 3px yayla renginde çizgi (`mods/yayla`, blok `yayla-edge`). İlk 44px şerit kullanıcı isteğiyle kaldırıldı.
- `defaults/mods/yayla/`: kısa ad + renk, aktif vurgu, `+`, tıkla-geç, `agents()` ile diğer yaylalarda rozet.
- Kısayollar `keys.macos.json`: `cmd-ctrl-1..9`, `cmd-ctrl-[`/`]`.
- Her yaylaya paletten otomatik, tekrarsız renk (`yayla::PALETTE`); şeritte renkli kare + aktif yayla renginde kenar çizgisi (kullanıcı isteği).
- Mod API: `yaylas()` (`YaylaInfo`: name, short, color, spaces, blocked, done, current...). `+` isim sorar (prompt mod).

### Faz 3.5 — Herdr'dan taşıma + onboarding
✅ Taşıma (2026-12-02): `scripts/hattr-import-herdr [--dev] [--by-machine] [--apply]` (varsayılan kuru çalıştırma).
HATTR.app kuruldu; makineler ve yerel space'ler taşındı, makine başına bir yayla. Uzak space'ler ortak (Herdr ile aynı core).
Kural: etiketsiz space, Ana o makineyi gösteriyorsa Ana'da; değilse o makineyi açan yaylalarda → uzağa yazmadan dağıtım.
✅ Onboarding: "Welcome to HATTR" + Yayla tanıtımı + "Import from Herdr" butonu.
✅ App içinden içe aktarma: `yayla.import` komutu → `mods/yayla/import.js` diyaloğu (okur, gösterir, onayla ekler; taşınmışları atlar).

**Tek seferlik taşıma (kullanıcının Mac'i)** ve aynı mantıkla kalıcı "Herdr'dan içe aktar" özelliği:
- Makineler: gerçek core'dan **salt okuma** `HC_SESSION=default hc machine ls --json`, sonra HATTR core'una
  aynı `target`/`via`/`session` ile `hc machine add`. Gerçek core'a yazma YOK.
- Uzak space'ler: kendiliğinden gelir. Makinenin `session` alanı boşsa uzak tarafın varsayılan core'una
  bağlanılır; space'ler orada `"herdr-app"` dokümanında. Herdr ve HATTR aynı uzak space'leri "iki ekran" gibi paylaşır.
  `rest` alanı korunduğu için HATTR'ın `yayla` etiketi Herdr'da bozulmaz. Doğrulanacak.
- Yerel space'ler: gerçek core'daki `"herdr-app"` dokümanı okunur, HATTR'da space'ler klasör/isim/tab yapısıyla
  yeniden oluşturulur. Çalışan terminal süreçleri taşınmaz (core'lar ayrı), pane'ler klasörlerinde yeniden açılır.
- Taşıma sonrası: "Yaylalara dağıt" ekranı (space'leri sürükle/seç → yayla).
- **Onboarding güncellemesi**: açılıştaki karşılama (`frame-welcome` overlay) HATTR markası + Yayla tanıtımı +
  "Herdr'dan içe aktar" adımı.

### Faz 4 — Yayla bazlı ayarlar ✅ (2026-12-02, kullanıcı testi bekliyor)
- 2026-12-03: kalıcı "Herdr" yaylası (id `herdr`, silinemez/adı değişmez, rozet yok):
  başka hiçbir yaylanın göstermediği space'leri gösterir → "hiçbir yaylada olmayan
  space" sorunu bitti. Eski kitaplar ilk açılışta Herdr'ı başa ekler. Yeni yaylalar
  boş başlar. Yayla adları benzersiz; içe aktarma yaylaları ada göre değil
  gösterdiği makineye göre eşler.
- 2026-12-03 (2): yayla sadece seçtiği space'leri gösterir (bir space = bir yayla);
  makineler sadece "nereden seçer" listesi. Diyalogda alt liste sadece üstte seçili
  makinelerin space'leri, makine başlığına tıklayınca katlanır. İkon yoksa rastgele.
  yayla.json v2: v1'in makine bazlı yaylaları, space'ler yüklendikçe seçime çevrilir.
- Faz 4.5 — Branding ✅ (2026-12-03): logo = gece zemininde yayla renkli üç sırt,
  en üst sırtın zirvelerinde > biçimli kar (assets/icons/hattr-icon.svg, HATTR.icns,
  uygulama içi frame/welcome/herdr.png). Ad metinlerde "Hattr" (Herdr gibi);
  görünen yerler değişti, komut açıklamaları/loglar upstream'deki gibi. App: ~/Applications/Hattr.app.
- `yaylas/<id>.json` settings.json'ın üstüne anahtar anahtar; Settings'te "Settings for: All yaylas | <yayla>" (Look/Keyboard/Alerts). Makineler ortak.
- Yayla diyaloğu: makine seçimi + tek tek space seçimi (`yayla.pick`, yerel, uzağa yazmaz), silmede onay, son yayla silinirse "YAYLA".
- Sol alt makine menüsü sadece yaylanın makineleri.
- Not: env/varsayılan klasör/shell ayarı Herdr'da yok; istenirse ayrı iş.
- `settings.json` global; `yayla.json` içinde override. Renk/tema `theme()` ile.
- Env / varsayılan dizin / shell: `space.new`/`tab.new` (`window.rs:3303`, `src/spawn.rs`) spawn argümanlarına enjeksiyon.

### Faz 5 — Hattr core + gömülü tünel (vizyon 2026-12-03)
Vizyon: Herdr kullanan biri sunucusuna tek komutla "hattr-core" kurar; kurulum
güvenliği/tüneli halleder, sonunda şifreli bir bağlantı dosyası (+ parola) verir.
Hattr desktop ilk açılışta sorar: core Herdr mı Hattr mı, yerel mi uzak mı?
Makine eklerken karşıdaki core türü tespit edilir. Masaüstünde sistem VPN'i YOK
(tünel Hattr'ın içinde, userspace). Mobilde de uygulama-içi userspace tünel
(kendi soketleri) ile sistem VPN'i gerekmeyebilir (arka planda kopma kısıtı).
Kararlar:
- hattr-core = herdr-core (DEĞİŞMEZ) + yanında küçük **hattr-gate**. Core forku yok.
- **Sunucuda yeni gelen port YOK** (kullanıcı kuralı: VPS'ler VPN dışı kapalı,
  dışarıya tunnel ile açılıyor). Yollar:
  1. Cloudflare Tunnel (outbound) — varsayılan. Domain'siz ücretsiz yol adayı:
     Workers VPC (beta) + kullanıcının `*.workers.dev` Worker'ı tünele özel
     binding ile ulaşır → domain/port yok. WebSocket bu yoldan geçiyor mu:
     DENEME GEREKİYOR (Faz 5a-0). Olmazsa: kendi domain'ini bağla.
  2. ~~Mevcut WireGuard VPN'ine ayrı peer~~ İPTAL: tek yol Cloudflare (2026-12-03)
     (boringtun + smoltcp, root/TUN yok; sistem VPN'i ile aynı key olmaz).
  Her iki yolda iç katmanda uçtan uca şifreleme (CF içeriği göremez).
- Eşleşme: kurulumun verdiği şifreli dosya + parola.
- `--via`: core `<komut> <uzak satır>` çalıştırır (ssh yerine) → `hattr-wg`/
  `hattr-link` kimliği doğrulanmış peer için uzak satırı gate'te çalıştırır.
- Test: önce Mac'te (dev, iki uç da yerel), sonra kullanıcının vereceği test VPS'i.
  s02/abox/dbox'taki çalışan core'lara dokunulmaz.
- **5a-0 sonucu ✅ (2026-12-03, kişisel Free hesap):** Worker (workers.dev, domain yok)
  → VPC Service (http, tunnel, 127.0.0.1:8787) → cloudflared → yerel WebSocket:
  WebSocket geçiyor; Worker baytlara dokunmadan `env.GATE.fetch(request)` ile
  devrediyor → 3 dk/152 MB akışta Free planın 10 ms CPU sınırına takılmadı.
  RTT ~130-150 ms, ~0.5 MB/s (iki uç aynı Mac, ev bağlantısından iki kez geçiyor),
  200 sn sessiz bağlantı açık kaldı. Test kaynakları silindi.
- **5a ✅ (2026-12-03):** `crates/hattr-tunnel` → `hattr-gate` (sunucu, 127.0.0.1) +
  `hattr-link` (Mac, `--via`) + `relay/` Worker. Noise IK uçtan uca, `.hattr` dosya
  (scrypt + ChaCha20-Poly1305) + parola, `revoke` anında. Gerçek CF üzerinden
  (Free hesap) uçtan uca denendi: dev Hattr'da makine "connected", 5 MB ~6 sn.
  Elle kurulum adımları: `crates/hattr-tunnel/README.md`. Test kaynakları silindi.
Adımlar: 5a-0 Workers VPC + WebSocket denemesi → 5a gate + istemci (CF yolu)
→ 5b ✅ (2026-12-03) Add a machine'da 3 sekme: Over ssh (Herdr core) / From a .hattr
  file / Set up a server (Hattr core; Cloudflare girişi, hesap seçimi, ilerleme).
  Welcome 2. sayfada "Keep your servers closed?" kartı; Settings › Machines'te
  core türü; ssh ile eklenende hattr-gate varsa not. `mod.open` artık `props` alıyor.
  Dev'de UI'dan uçtan uca denendi (VM + Free CF), sonra temizlendi
→ 5c ✅ (2026-12-03) `scripts/hattr-server add NAME --ssh '…'` / `rm`; Mac'teki Lima
  VM'i `hattr-vps` (Ubuntu arm64) üzerinde uçtan uca denendi: makine connected,
  `hc exec`/`run` çalışıyor, reboot sonrası kendiliğinden geri bağlandı, yeniden
  çalıştırma ve `rm` temiz. herdr-core'u `machine add --install` kendisi kopyalıyor.
  Eski plan notu: tek komut kurulum: Mac'te `wrangler login` (tek yetki adımı) → betik tunnel +
  VPC service + relay'i kurar, token'ı alır; sunucuya ssh/kopya ile cloudflared +
  hattr-gate (root'suz, systemd --user) kurar, pair eder, `.hattr` + parolayı verir.
  Linux için hazır hattr-gate binary'leri (GitHub release).
→ ~~5d mevcut VPN'e peer~~ İPTAL (2026-12-03, kullanıcı kararı): tek yol Cloudflare.
→ 5e kurulum akışı: ilk açılışta zorunlu "Sadece bu Mac / Sunucularım da (mobil de)".
  Uzakta CF hesabı + wrangler zorunlu; Homebrew/Node/Rust+Zig/CF girişi sırayla
  kontrol edilir, Hattr eksikleri kurar (brew install node, wrangler login), hesap
  seçtirir (shared "hattr.setup"). Herdr varsa aktarma sayfası, yoksa sıfırdan.
  Cevap yoksa Welcome her açılışta gelir. README: Why Hattr + Getting started.
İş modeli, hattr-os, misafir erişimi, reseller paketi: [HATTR_ARCHIVE.md](HATTR_ARCHIVE.md) (hatırlatılmaz).

### Sürüm yolu (karar 2026-12-06)
- 0.6 kendini güncelleme ✅ → 0.7 tüm platformlar ✅ → **1.0.0 stable**: welcome
  "Set up a server" düzeltmesi, upstream merge, Windows testleri (sunucu kurma, WSL),
  eski kendini-derleyen kurulumların release'e geçişi.
- **1.0'dan sonra Hattr park:** yeni özellik yok; belirli aralıklarla upstream herdr-app
  merge'i, düzeltmeler ve güvenlik. Aşağıdaki sunucu araçları v2, senkron (Faz 8) ve mobil
  (Faz 7) Hattr'ın kapsamı dışında kaldı; notlar kayıt için duruyor.

### Faz 6 — Self-update
- ✅ **Kendini güncelleme** (2026-12-04): `.github/workflows/hattr-release.yml` (sadece elle):
  `hattr-v<HATTR_VERSION>` release'i = Hattr.app (ad hoc imzalı, `scripts/package-hattr`),
  Linux hattr-gate'ler, SHA256SUMS, `hattr-latest.json`. Release build (`HATTR_RELEASE`,
  asla `HERDR_APP_RELEASE` = Herdr telemetrisi) saatte bir GitHub'daki latest'e bakar,
  indirir, doğrular, yeniden açılışta geçer (upstream'in hattı, Hattr adları/sürümüyle).
  İlk kurulum: `curl … scripts/get-hattr | sh`. Bundle `Resources/hattr`'da hattr-server,
  relay ve hattr-link taşır: "Set up a server" repo olmadan çalışır. Ayarlar (HC_SESSION
  vb.) plist'te değil binary'de (`main.rs hattr_defaults`). Lokal uçtan uca test edildi
  (0.6.0 → sahte 0.6.1). Yeni sürüm: HATTR_VERSION + update_notes.rs + changelog, workflow.
- herdr-core: Mac'te her Hattr saatte bir Herdr'ın core release'ine bakar (Settings ›
  Updates › Update herdr-core); sunucular Settings › Machines › Update ile Mac'in core'unu
  alır. Core'u değiştirirsek kendi core release kanalımız gerekecek.
- **Self-update + core güncellemesi** (kullanıcı notu 2026-12-03): Hattr kendini
  repodan derlemeden güncelleyebilsin (imzalı release / indirme), herdr-core
  güncellemesiyle birlikte düşün. Şimdilik Ayarlar › Updates: GitHub'dan çek + derle.
- ✅ **Hazır hattr-gate** (2026-12-04): `.github/workflows/hattr-gate.yml`, sadece elle
  tetiklenir (Actions › hattr-gate › Run workflow), `hattr-gate-v<crate sürümü>` release'i
  + SHA256SUMS. hattr-server önce onu indirir (sha256 kontrolü), yoksa derler
  (`HATTR_BUILD=1` zorla derler). hattr-gate değişince crates/hattr-tunnel sürümünü
  artır, workflow'u tekrar çalıştır. herdr-core zaten upstream'in hazır release'inden
  iniyor (hattr-core = upstream); core'u değiştirdiğimizde kendi release kanalımız
  gerekecek (`releases.rs`'teki URL env ile değişiyor). Sıradaki: core güncellemesiyle
  birlikte tetikleme + uygulamanın kendini, sunucudaki ve Mac'teki core'u güncellemesi.

### Faz 6b — Tüm platformlar (kullanıcı kararı 2026-12-04: hepsi, GitHub Actions release'iyle)
- Bugün: core her yerde (Herdr release'i). Hattr app release'i sadece macOS arm64;
  hattr-gate sadece Linux (sunucu ucu, öyle kalacak).
- **Linux** (x86_64 + arm64): `hattr-release.yml`'e job; klasör paketi (upstream'in
  `scripts/package` düzeni) + `hattr/` (hattr-server, relay, Linux hattr-link). get-hattr
  Linux'a kurar (~/.local/share/hattr + .desktop). Welcome: brew yerine Node kontrolü
  (nvm ile kurabilir).
- **Windows: WSL2 zorunlu.** Upstream'in WSL modunda "This computer" bir dağıtım; mod
  exec'leri onun içinde çalışır. Böylece hattr-server (bash), wrangler (Node) ve Linux
  hattr-link WSL içinde aynen çalışır. Welcome ilk adımı: WSL2 + dağıtım seçimi (upstream
  ekranı). Paket: zip/klasör + PowerShell kurulum (`get-hattr.ps1`).
- **Windows, WSL'siz (Git Bash modu):** WSL yoksa mod'lar Git for Windows'un
  `bin\bash.exe`'sini bulup kullanır (welcome: winget ile Git + Node.js LTS);
  paketteki `hattr-link.exe` (Windows build'i), `--via` satırı tırnaklı Windows yolu,
  makineyi `hc machine add` mod'dan ekler. Windows VM'de elle test bekliyor.
- Ortak: Hattr ayarlarının tetiklenmesi `Hattr.app` adı yerine paketteki `hattr/`
  klasörüne bakacak (`hattr_defaults`, `hattr_files`).
- Intel Mac: upstream de çıkarmıyor; istenirse `macos-13` runner ile eklenir.

### Faz 8 — Senkron (Termius tarzı, kullanıcı fikri 2026-12-04) — kapsam dışı (2026-12-06)
- Ne: makineler, yaylalar (+ space etiketleri), ayarlar, .hattr bağlantıları cihazlar arası.
- Nerede: kullanıcının kendi Cloudflare hesabı. **R2 kapalı geliyor** (test hesabında
  "Please enable R2 through the Cloudflare Dashboard", code 10042; açarken kart istenebilir).
  **Workers KV** ücretsiz planda hiçbir şey açmadan çalışıyor (1 GB, günde 100k okuma / 1k
  yazma; config'ler için fazlasıyla yeter). Öneri: bir `hattr-sync` Worker + KV; R2 açıksa
  ileride büyük dosyalar için.
- Güvenlik: veriler cihazda şifrelenir (passphrase'ten türetilen anahtar, .hattr gibi);
  Cloudflare sadece şifreli blob görür. Yeni cihaz = CF login + passphrase.
- Çakışma: kayıt başına sürüm + son yazan kazanır; yayla id'leri cihazdan bağımsız olur
  (4c'deki bilinen sınırı da çözer).

### Faz 7 — Mobil (iOS/iPadOS/Android) — kapsam dışı (2026-12-06)
- Kaynak upstream'de yok. Mobil istemci gateway'e (Faz 6) WebSocket/TLS ile bağlanır; core yerel socket'te kalır.
- Ara çözüm bugün: telefonda WireGuard app + AllowedIPs sadece sunucu subnet'leri (split tunnel) + SSH app.

### Sunucuyu hazırla penceresi (ilk sürüm ✅ 2026-12-04, tasarım birlikte gelişecek)
- `defaults/mods/server-tools`: kurulum bitince "Next: tools for it", sonra Settings ›
  Machines › Tools. Claude Code, Codex, Antigravity CLI (agy), Node.js (nvm), skills.sh
  (`npx skills add owner/repo -g -a claude-code -a codex -y`). Hepsi root'suz, home'a.
- Kapsam dışı (2026-12-06), kayıt için: **tmux** ve **git** kurulsun; **GitHub / GitLab
  bağlansın** (gh / glab CLI'ları + sunucuda tarayıcısız giriş: cihaz kodu). tmux'un resmi
  root'suz binary'si yok: sudo varsa apt, yoksa conda-forge (micromamba) ile home'a.
- Sonra: plugin'ler, giriş (login) yardımı.

## 4c. Bilinen sınırlar (Faz 2 incelemesi)
- Yayla id'leri Mac'e özel, etiket (`rest.yayla`) ise core'da paylaşılıyor: başka Mac'in etiketi burada
  "Ana" görünür; burada o space'i Ana'ya taşımak diğer Mac'in etiketini siler. → Termius tarzı senkron gündeminde çöz.
- Başka ekran bir space'i yeniden etiketlerse bu ekran o space'i takip ederek yayla değiştirebilir.
- Gizli yaylalardaki agent'lar toast/ses verir ama mod'lara giden agent listesinde yok → Faz 3 rozetleri.

## 5. Açık sorular
Kararlar (2026-12-02):
1. Space tek yaylada olur (tek etiket).
2. Yayla listesi Mac'e özel. **Sonraki gündem: Termius tarzı senkron** (makineler, yaylalar, tüneller cihazlar arası).
3. Yayla kısayolu `cmd-ctrl-1..9` (+ `cmd-ctrl-[` / `]` önceki/sonraki).
