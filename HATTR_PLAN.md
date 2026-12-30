# Hattr — yapılanlar

Hattr, [herdr-app](https://github.com/herdrdev/herdr-app) (Apache-2.0) üzerine kurulu bir fork.

> **Yayla**: sürünün mevsime göre taşındığı yer. Her yayla kendi space'lerini, makinelerini
> ve ayarlarını taşır; yaylalar arasında tek kısayolla geçilir.

## Temel kararlar

- Hiyerarşi: Yayla → Space → Tab → Pane. Bir space tek yaylada olur.
- Makine tanımı ortaktır (core'da); yayla hangi space'leri göstereceğini seçer.
- Upstream'den soft fork, düzenli merge. Upstream'e PR/issue açılmaz.
- herdr-core değiştirilmez; Hattr yanına hattr-gate koyar.
- Sunucuda yeni gelen port açılmaz.

## Yapılanlar

- **Fork hijyeni:** izole geliştirme (`scripts/hattr-dev`), ayrı uygulama kimliği ve core session.
- **Yayla modeli:** filtreleme, üst çubukta geçiş, renk ve rozetler, kısayollar, kalıcı "Herdr" yaylası.
- **Herdr'dan taşıma ve karşılama ekranı.**
- **Yayla bazlı ayarlar** ve Hattr markası.
- **Kendi Cloudflare hesabınla sunucu:** `hattr-gate` + `hattr-link` (Noise IK, `.hattr` dosyası + parola),
  `scripts/hattr-server`, uygulama içinden "Set up a server" ve sunucu araçları penceresi.
- **Kendini güncelleme** ve GitHub Actions release'i.
- **Platformlar:** macOS arm64, Linux x86_64/arm64, Windows x86_64 (WSL2 veya Git Bash).

## Bundan sonrası

Yeni özellik planı yok: upstream merge'leri, düzeltmeler ve güvenlik (bkz. HATTR_UPSTREAM.md).
