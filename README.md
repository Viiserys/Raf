# Raf

**HTML ders sayfalarınız için kişisel kitaplık.** Yapay zekâya yaptırdığınız ya da kendi yazdığınız etkileşimli HTML
sayfalarını Raf'a atın: kitap gibi rafa dizilir, internetsiz açılır ve sayfada yaptığınız her şey (işaretlemeler, form
girdileri, `localStorage` verisi, kaydırma konumu) o sayfaya özel kaydedilir.

![Kitaplık görünümü](docs/kitaplik.png)

* **Yalnızca cihazınızda.** Hesap, sunucu ve takip yok. Raf belgelerinizi hiçbir yere göndermez (eklediğiniz sayfanın kendi kodu internete bağlanabilir).
* **Çevrimdışı.** Sayfanın CDN'den yüklediği kütüphaneler ve fontlar da içe aktarılırken indirilip saklanır.
* **Güvenli.** Her sayfa, uygulamaya ve diğer sayfalara erişemeyen ayrı bir sandbox içinde çalışır.
* **Fazlası.** Dersler, etiketler, arama, notlar, sürümler, çalışma süresi, tam yedek.

| Sınav sayfası | Çevrimdışı etkileşimli sayfa |
|---|---|
| ![Sınav sayfası](docs/sinav.png) | ![Koyu temada türev sayfası](docs/turev.jpg) |

## İndirme

Hazır paketler deponun **Releases** sayfasındadır:

| Dosya | Ne için |
|---|---|
| `Raf-Kurulum-<sürüm>.exe` | Windows kurulum sihirbazı |
| `Raf-Tasinabilir-<sürüm>.exe` | Kurulumsuz, tek dosya Windows sürümü |
| `Raf-<sürüm>.apk` | Android |

* EXE imzasız olduğu için Windows SmartScreen ilk açılışta uyarabilir: **Ek bilgi → Yine de çalıştır**.
* APK için telefonda "bilinmeyen kaynaklardan yükleme" izni istenir.

**Veriniz yalnızca o cihazda durur.** Uygulamayı kaldırmadan ya da cihaz değiştirmeden önce Ayarlar › Yedekleme'den
yedek alın. 0.1 sürümünde hesapla giriş yaptıysanız belgeleriniz ilk açılışta kendiliğinden yerel kitaplığa kopyalanır.

## Kullanım

* **İçe aktarma:** sürükle-bırak, `Ctrl+O`, kod yapıştırma, URL, `.zip` (index.html + varlıklar).
  Dış kaynaklar (script, CSS, `@import`, fontlar, resimler, srcset…) indirilip sha256 ile tekilleştirilerek saklanır.
  Alınamayan kaynak olursa kartta **internet gerekli** rozeti çıkar ve liste gösterilir.
* **Görüntüleyici:** Notlar (markdown), Sürümler (önizle / geri yükle), Durum (form otomatik kaydetme,
  anlık kopya, kopyaya dön, sıfırla),
  Dışa aktar (bağımsız .html, isteğe bağlı durumla), Tam ekran.
* **Çalışma süresi:** Belge açıkken ve kullanılırken geçen süre sayılır (pencere arka plandayken ya da 5 dk
  hiçbir şeye dokunulmazsa durur). Kartlarda toplam süre, kenar çubuğundaki **Çalışma** sayfasında bugün / bu hafta /
  toplam / seri, son 14 gün ve derslere-belgelere göre dağılım.
* **Windows'ta çift tıklayarak açma:** Kurulumdan sonra bir `.html` dosyasına sağ tıklayın → **Birlikte aç → Başka bir
  uygulama seç → Raf** → "Her zaman kullan". Dosya rafta yoksa eklenip açılır; aynı içerikle zaten varsa kopya
  oluşturmadan mevcut belge (ve ilerlemesi) açılır; içerik değiştiyse yeni sürüm olarak eklemek ister misiniz diye sorulur.
* **Kısayollar:** `Ctrl+K` arama, `Ctrl+O` içe aktar, `Esc` kütüphaneye dön.
* **Yedek:** Ayarlar › Yedekleme — tam .zip yedek, birleştirerek ya da üzerine yazarak geri yükleme,
  Chromium'da seçilen klasöre otomatik yedek (son 10 tutulur). Diğer tarayıcılarda haftalık hatırlatıcı.

## Kendi sayfalarınızda ilerlemeyi kaydetmek

* **Form alanları** (metin kutusu, seçim düğmesi, onay kutusu, açılır liste) varsayılan olarak otomatik
  kaydedilir; Durum menüsünden belge başına kapatılabilir.
* Sayfanın **yalnızca bellekte tuttuğu durumlar** (ör. bir algoritmanın "adım 3/5"i) ancak sayfa bunları
  `localStorage`'a yazarsa kaydedilir. Raf, sayfanın `localStorage`'ını belgeye özel saklar.
* Sayfa bir bölümün durumunu kendisi saklıyorsa, o bölüme `data-raf-ignore` niteliği ekleyin; Raf'ın form
  kaydı o bölüme karışmaz (ör. "Sıfırla" düğmesinin doğru çalışması için).

## Geliştirme

Node.js 24 gerekir.

```bash
npm install
npm run dev          # geliştirme (http://localhost:5173)
npm run build        # üretim derlemesi (CSP + service worker)
npm run preview      # derlemeyi sun (http://localhost:4173)
```

### Testler

```bash
npm test                              # Vitest birim testleri
npx playwright install chromium       # bir kez
npm run build && npm run test:e2e     # tarayıcı testleri
npm run test:electron                 # paketlenmiş .exe (önce npm run dist:win)
npx playwright test -c playwright.android.config.ts   # APK, açık emülatörde (önce npm run android:apk)
```

> Android testi, bağlı cihazdaki Raf verisini siler. Kendi telefonunuzda çalıştırmayın.

Kabul testleri (`e2e/acceptance.spec.ts`):

1. localStorage kullanan yapılacaklar listesi → 3 madde → uygulama kapatılıp açılır → maddeler duruyor
2. CDN'den Chart.js yükleyen sayfa → ağ kapatılır (SW + `setOffline`) → grafik çiziliyor
3. Aynı dosya yeniden yüklenir → "Yeni sürüm olarak ekle" → 2 sürüm, durum korunuyor
4. Form otomatik kaydetme (metin, textarea, checkbox, radio, select) → yeniden açılınca yerinde, `change` olayı tetikleniyor
5. Tam yedek → IndexedDB silinir → geri yükleme → belgeler, durumlar, notlar eksiksiz
6. `window.parent.document`'e erişmeye çalışan sayfa → `SecurityError`, uygulama etkilenmiyor
7. 200 belgede arama < 100 ms
8. Depolama köprüsü gerçek sandbox iframe'inde `Storage` gibi davranıyor (+ birim testleri)
\+ Bağımsız `.html` dışa aktarma durumu taşıyor ve `file://` ile açılıyor

### Paketleme

```bash
npm run dist:win      # release/Raf-Kurulum-*.exe ve Raf-Tasinabilir-*.exe (Electron)
npm run android:apk   # release/Raf-*.apk (Capacitor; Android Studio'nun JDK ve SDK'sı kullanılır)
```

İlk APK derlemesinde `android/raf-release.jks` imza anahtarı ve `android/keystore.properties` oluşturulur. Git'e girmezler.
**Yedekleyin:** telefondaki uygulamayı güncellemek için aynı anahtar gerekir.

## Bilinen sınırlamalar (1. sürüm)

* Sayfaların kendi **IndexedDB** ve **cookie** kullanımı kalıcı değildir; erişim yakalanır ve kullanıcıya bildirilir.
* URL'den içe aktarma CORS'a takılır (çoğu site). Sayfayı `.html` olarak kaydedip sürükleyin.
* Android'de dışa aktarma/yedek indirme, paylaşım menüsüyle yapılır (Dosyalar'a / Drive'a kaydet).
* Tek dosya `.html` içe aktarmada göreli yollar (`style.css`) çözülemez; bu durumda `.zip` kullanın.
* `allow-same-origin` verilmediği için sayfanın kendi service worker'ı, `BroadcastChannel` vb. origin'e bağlı API'leri çalışmaz.

* Cihazlar arasında eşitleme yoktur. Kitaplığı başka cihaza taşımak için yedek alıp orada geri yükleyin.

Mimari ayrıntılar: [ARCHITECTURE.md](ARCHITECTURE.md)

## Lisans

[MIT](LICENSE)
