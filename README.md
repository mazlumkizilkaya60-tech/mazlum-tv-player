# Mazlum TV Player

Vestel / Hisense VIDAA Smart TV tarayıcısı için Türkçe canlı TV oynatıcı. Statik HTML/CSS/JS; kumandayla kullanılır.

## Yayın adresleri

- GitHub Pages: https://mazlumkizilkaya60-tech.github.io/mazlum-tv-player/
- Ana yayın: https://mazlum-tv-player-ugnctz.freebuff.site/

## TV'ye kurulum (VIDAA)

1. TV'de **Browser** uygulamasını açın ve adres çubuğuna `hisense://debug` yazın.
2. **App Name:** `Mazlum TV`
3. **URL:** `https://mazlumkizilkaya60-tech.github.io/mazlum-tv-player/`
4. **Icon URL:** `https://mazlumkizilkaya60-tech.github.io/mazlum-tv-player/icon.png`
5. **Install** deyin. Ana ekranda "Mazlum TV" kısayolu oluşur ve tam ekran açılır.

## Kumanda

- **Ana ekran:** yön tuşları gezinir, OK açar, `0-9` kanal numarası, KIRMIZI favori, YEŞİL rehber, SARI arama klavyesi, BACK aramayı temizler.
- **İzlerken:** ▲▼ kanal değiştirir, OK kanal listesini açar, ◀▶ OSD düğmelerini seçer, BACK listeye döner. KIRMIZI favori, YEŞİL rehber, SARI kanal listesi, MAVİ sessiz. `0-9` kanal numarası. 415 oynat, 19 duraklat, 463 oynat/duraklat. PageUp/PageDown önceki/sonraki kanal.
- **Rehber:** ▲▼ kanal, ◀▶ program, OK kanalı açar, BACK geri.
- **Oynatıcı motoru:** İzlerken OSD'deki `Oynatıcı` düğmesi ya da `E` tuşu motoru değiştirir: Otomatik → TV (yerleşik) → HLS.js → Otomatik. Tercih cihazda saklanır. OSD başlığında etkin oynatıcı yazar (ör. `Oynatıcı: Oto (TV (yerleşik))`).

## Oynatıcı

- TV ortamında (VIDAA/Hisense) otomatik olarak TV'nin yerleşik HLS oynatıcısı (`video.src = url`) önce denenir; masaüstünde önce HLS.js (MSE) denenir.
- Oynatma başladıktan sonra 5 saniye içinde kare gelmezse (`videoWidth/Height = 0` ya da hiç kare çizilmezse) uygulama bunu "görüntü yok" sayar ve diğer motoru kendisi dener.
- İki motor da olmazsa hata kartı açılır; kartta etkin oynatıcı ve `Oynatıcıyı değiştir: TV ↔ HLS.js` düğmesi bulunur.

## Dosyalar

| Dosya | Açıklama |
| --- | --- |
| `index.html` | Uygulama kabuğu |
| `style.css` | Koyu tema, TV için ölçekli stiller |
| `app.js` | Kanal listesi, oynatıcı, EPG rehberi, kumanda tuşları |
| `data.js` | 174 kanal + EPG programları (derleme çıktısı) |
| `hls.min.js` | hls.js 1.5.20 (yerel kopya) |
| `icon.png` | TV ana ekran simgesi |

## Not

Bu repodaki `data.js` ve `hls.min.js` birer yönlendiricidir; büyük dosyalar ana yayından (`https://mazlum-tv-player-ugnctz.freebuff.site/`) yüklenir. Bu iki dosyayı ana yayındaki gerçek kopyalarıyla değiştirirseniz GitHub Pages sürümü tamamen bağımsız çalışır. Kod değişikliği gerekmez.
