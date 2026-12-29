# Mazlum TV Player

Vestel / Hisense VIDAA Smart TV tarayıcısı için Türkçe canlı TV oynatıcı. Statik HTML/CSS/JS; kumandayla kullanılır. Oynatıcı katmanı FıratFlix TV player düzenini kullanır: video `#videoContainer` içinde, `#videoPlayer` normal akışta, `object-fit: contain`.

## Yayın adresleri

- GitHub Pages: https://mazlumkizilkaya60-tech.github.io/mazlum-tv-player/
- Ana yayın: https://mazlum-tv-player-ugnctz.freebuff.site/

Yeni kaynak klasörü: `firat-player/` (eski sürüm `site/` klasöründe yedek olarak durur).

## TV'ye kurulum (VIDAA)

1. TV'de **Browser** uygulamasını açın ve adres çubuğuna `hisense://debug` yazın.
2. **App Name:** `Mazlum TV`
3. **URL:** `https://mazlumkizilkaya60-tech.github.io/mazlum-tv-player/`
4. **Icon URL:** `https://mazlumkizilkaya60-tech.github.io/mazlum-tv-player/icon.png`
5. **Install** deyin. Ana ekranda "Mazlum TV" kısayolu oluşur ve tam ekran açılır.

## Kumanda

- **Ana ekran:** ▲▼◀▶ gezinir, OK açar/seçer. İlk sekme **Tümü** (174 kanal). Sonra gruplar: Kürtçe, Haber, Spor, Çocuk, Müzik, Belgesel & Kültür, Ulusal, Diğer / Yerel. Ayrıca Favoriler, Son İzlenenler, Yayın Akışı, Kanal Ara, Ayarlar.
- **İzlerken:** ▲▼ veya P+/P- (PageUp/PageDown) kanal değiştirir. OK kanal listesini açar; kanal bilgi kartı ekranın ortasında görünür. ◀▶ OSD düğmelerini seçer. KIRMIZI favori, YEŞİL rehber, SARI kanal listesi, MAVİ sessiz. `0-9` kanal numarası. `E` oynatıcı motorunu değiştirir.
- **GERİ / BACK:** oynatıcıdan çıkar, kanal listesine / ana ekrana döner. Uygulamadan çıkmaz.
- **Ayarlar:** "HTTP yayınlara izin ver" (açıkken `http://` kanallar doğrudan denenir, olmazsa HTTPS alternatifi aranır) ve "Oynatıcı motoru" (Otomatik / TV (yerleşik) / HLS.js). Tercihler cihazda saklanır.

## Oynatıcı

- TV ortamında (VIDAA/Hisense) otomatik olarak TV'nin yerleşik HLS oynatıcısı (`video.src = url`) önce denenir; masaüstünde önce HLS.js denenir.
- HLS.js yerel dosyadan yüklenir (`hls.min.js`), CDN kullanılmaz. TV ortamında `enableWorker` kapalıdır (düşük RAM'li TV'ler için).
- Oynatma başladıktan 5 saniye sonra kare gelmezse (`videoWidth/Height = 0`) uygulama bunu "görüntü yok" sayar ve diğer motoru dener.
- Yükleme ve hata durumunda otomatik yeniden bağlanma vardır. İki motor da olmazsa hata kartı açılır.
- İleride bulut proxy eklemek için `firat-player/app.js` içindeki `PROXY_PREFIX` değişkenine adres yazmak yeterli (varsayılan boş = doğrudan bağlantı).

## Dosyalar

| Dosya | Açıklama |
| --- | --- |
| `index.html` | Uygulama kabuğu (sürüm sorgulu linkler) |
| `style.css` | Koyu tema, video kapsayıcı düzeni |
| `app.js` | Kanal listesi, oynatıcı, EPG, kumanda tuşları, ayarlar |
| `data.js` | 174 kanal + EPG programları (derleme çıktısı) |
| `hls.min.js` | hls.js 1.5.20 (yerel kopya) |
| `icon.png` | TV ana ekran simgesi |

## Eşitleme

`.github/workflows/sync-player.yml` her push'ta `app.js`, `data.js`, `hls.min.js`, `icon.png` dosyalarını ana yayından indirir ve gerçek kopya olarak repoya yazar. Yönlendirici (stub) dosya yoktur; GitHub Pages de gerçek dosyalarla çalışır.
