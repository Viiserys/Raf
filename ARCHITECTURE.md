# Raf — Mimari

Raf, kendi HTML sayfalarınızı ders notu gibi saklayan, tamamen cihazda çalışan (backend'siz) bir PWA'dır.

## Katmanlar

```
┌──────────────────────────── Uygulama (React, sıkı CSP) ────────────────────────────┐
│  ui/pages  (Kütüphane, Görüntüleyici, Çalışma, Ayarlar)                              │
│  ui/components (DocFrame, Sidebar, SearchPalette, ImportDialog …)                   │
│        │                                                                            │
│  core/  ── saf, çerçeveden bağımsız mantık                                          │
│    bridge/     depolama köprüsü (iframe içinde çalışan runtime + mesaj doğrulama)   │
│    snapshot/   içe aktarma: tarama, CSS url()/@import, sha256, satır içi gömme      │
│    render.ts   saklanan sürüm + durum → iframe'e verilecek son HTML                 │
│    search.ts   MiniSearch indeksi                                                   │
│        │                                                                            │
│  storage/StorageAdapter.ts  ◄── tek veri arayüzü                                    │
│    dexie/DexieAdapter.ts    (PWA: IndexedDB)                                        │
│    (2. aşama) tauri/FsAdapter.ts  (~/Raf/<doc>/index.html, state.json, notes.md …)  │
│  backup/  zip yedek + otomatik klasör yedeği (File System Access API)               │
└─────────────────────────────────────────────────────────────────────────────────────┘
          │ postMessage (origin = uygulama)            ▲ yalnızca token'lı raf:* mesajları
          ▼                                            │
┌──── public/frame.html  (aynı origin, kendi gevşek CSP'si, SW ile önbellekte) ────────┐
│   iframe sandbox="allow-scripts allow-forms allow-modals allow-popups               │
│                   allow-popups-to-escape-sandbox allow-downloads"  srcdoc=…          │
│   (allow-same-origin YOK → opak origin)                                              │
│   ┌──────── Belge ────────┐                                                          │
│   │ <head> köprü scripti  │  localStorage/sessionStorage shim, form, kaydırma, link  │
│   │ sayfanın kendi kodu   │                                                          │
│   └───────────────────────┘                                                          │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

### Neden ara katman (frame.html)?
`srcdoc` belgeleri ebeveynin CSP'sini **miras alır**. Belgeler satır içi script, `eval`,
data: URI ve (çevrimdışı hazır değilse) CDN'lere erişim ister. Bunları ana uygulamanın
CSP'sine eklemek uygulamanın korumasını boşa çıkarırdı. Bu yüzden:

* Ana uygulama: `script-src 'self'` gibi sıkı bir CSP (yalnızca üretim derlemesinde eklenir).
* `frame.html`: kendi (gevşek) CSP'si olan, aynı origin'den gelen küçük bir aktarıcı.
  Service worker tarafından önbelleğe alındığı için çevrimdışı açılır (opak origin'li
  iframe'in SW kullanmasına güvenmiyoruz — aktarıcı opak değil, belge iframe'i ise tüm
  varlıkları satır içinde taşır).
* Belge iframe'i `frame.html` içinde, `allow-same-origin` olmadan oluşturulur.

Mesaj doğrulaması iki katmanlıdır: `frame.js` yalnızca kendi çocuk iframe'inden gelen ve
token'ı eşleşen `raf:*` mesajlarını iletir; uygulama da `event.source === hostIframe.contentWindow`,
`event.origin === location.origin` ve token eşleşmesini kontrol eder, mesaj şemasını doğrular.

## Depolama köprüsü (`src/core/bridge/bridgeRuntime.js`)
Düz, bağımlılıksız bir JS dosyası. Uygulama onu `?raw` ile metin olarak alır ve render
sırasında `<head>`'in en başına `(<runtime>)(window, config)` biçiminde gömer. Birim testler
aynı dosyayı jsdom'da çalıştırır — test edilen kod, gömülen kodun ta kendisidir.

* `Storage` arayüzünün tamamı + Proxy (`localStorage.foo`, `localStorage["foo"]`,
  `delete`, `Object.keys`, `JSON.stringify`), `instanceof Storage`.
* Her yazmada `parent.postMessage({type:"raf:storage", token, op, key, value}, "*")`.
* `sessionStorage`: yalnızca bellekte.
* Form otomatik kaydetme (id > name > DOM yolu), kaydırma konumu, dış linkleri yeni sekmede açma,
  `#çapa` linkleri, Esc/Ctrl+K iletimi.
* `indexedDB.open` ve `document.cookie` yakalanır, kullanıcıya bilgi verilir (1. sürümde desteklenmez).

## İçe aktarma / snapshot
1. DOMParser ile dış kaynaklar bulunur (script, stylesheet, img/srcset, source, video, audio,
   poster, favicon, satır içi `<style>` ve `style=""`).
2. Her kaynak indirilir, sha256 ile `assets` tablosuna yazılır (aynı içerik = tek kopya).
   CSS içindeki `url()` ve `@import` özyinelemeli işlenir; CSS, içindeki referanslar
   `raf-asset:<hash>` olarak yeniden yazılmış hâliyle saklanır.
3. HTML'de referans `raf-asset:<hash>` ile değiştirilir. Alınamayanlar orijinal URL olarak
   kalır, belge `offlineReady=false` olur ve `missingAssets` listelenir.
4. Render sırasında `raf-asset:` referansları satır içine gömülür (script → `<script>`,
   CSS → `<style>`, resim/font → data: URI). `defer/async/module` scriptler semantiği
   korunsun diye data: URI `src` olarak gömülür.

## 2. aşamaya hazırlık (Tauri — artık isteğe bağlı)
* Tüm veri erişimi `StorageAdapter` arkasında; UI Dexie'yi hiç bilmez (`useLive` kancası
  adapter'ın `subscribe` olayını dinler).
* Yedek biçimi (`docs/<id>/document.json, versions/*.html, state.json, notes.md`) Tauri'deki
  `~/Raf/` klasör yapısıyla aynı tasarlandı.
* Render stratejisi `core/render.ts`'de tek noktada: Tauri'de `raf://<doc-id>/` protokolü ile
  köprüsüz render eklenecek.

## Klasör yapısı
```
src/
  core/        bridge/, snapshot/, render.ts, exportHtml.ts, search.ts, text.ts, types.ts
  storage/     StorageAdapter.ts, dexie/, index.ts
  backup/      zipBackup.ts, autoBackup.ts
  platform/    dosya indirme/seçme, ortam algılama
  ui/          App, pages/, components/, hooks/
  sample/      örnek etkileşimli yapılacaklar sayfası
public/        frame.html, frame.js, simgeler
tests/unit/    Vitest
e2e/           Playwright kabul testleri
```

## Eski hesap kitaplıkları
0.1 sürümünde isteğe bağlı hesap ve Supabase eşitlemesi vardı; 0.2'de kaldırıldı. Hesapla kullanılan kitaplık
`raf-u-<kullanıcı>` adlı ayrı bir IndexedDB veritabanındaydı. `storage/legacyAccounts.ts` bunları açılışta bir kez yerel
`raf` kitaplığına kopyalar, her belge ve sürümün geldiğini doğrular ve eski veritabanını silmez.

## Paketler
* **Windows:** Electron (`electron/main.cjs`) dist/'i `app://raf/` güvenli özel şemasından sunar; dış linkler
  varsayılan tarayıcıda açılır. `npm run dist:win`.
* **Android:** Capacitor (`android/`), origin `https://localhost`. İndirmeler paylaşım menüsüyle.
  Şifresiz http yalnızca cihazın kendisine (yerel test) izinli. `npm run android:apk`.
