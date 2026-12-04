# Hattr arşivi: gelecek paketler

Şimdilik **yapılmayacak** fikirler. Kural (kullanıcı kararı 2026-12-04): bunlar
kullanıcı kendisi açana kadar hatırlatılmaz. Tek istisna: **Hattr 1.0.0 stable**
çıktıktan sonra Claude bu listeyi bir kez kendiliğinden hatırlatır.

## Misafir erişimi
- Core'da auth yok, o yüzden bir **gateway** gerekiyor. Gateway yerel socket'i tutar, süreli
  ve geri alınabilir token verir. Sadece `attach` (view-only'de `observe` zorlanır), `read` ve
  `events` iletir, yayla/space kapsamına göre filtreler.
- Hızlı MVP: `authorized_keys` + `restrict,pty,expiry-time,command=` ile tek pane paylaşımı.
- Misafir de sunucuya Cloudflare yolundan girer (hattr-gate'te kısıtlı bir link türü).

## Hazır VPS paketi (reseller)
- Hazır image destekleyen bir VPS sağlayıcısıyla reseller anlaşması.
- Hattr ve araçları (hattr-gate, cloudflared, agent CLI'ları, OpenWolf, cswap…) image'a
  gömülü tam paket.
- Gelir komisyon üzerinden.

## İş modeli
- Ücretsiz: kullanıcının kendi Cloudflare hesabı.
- Ayda $5: alt alan adı, VPS ve yönetilen tüneli biz veririz.

## hattr-os
- Ultralite bir işletim sistemi: sadece Hattr ve Chrome, çok hızlı.
