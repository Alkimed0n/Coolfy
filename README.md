<div align="center">
  <img src="assets/icon.png" alt="Coolfy Logo" width="140" height="140" />
  <h1>Coolfy</h1>
  <p><strong>Spotify için tamamen şeffaf, tıklama geçirgen ve senkronize şarkı sözlü Windows masaüstü widget'ı.</strong></p>
  <p>
    <a href="https://github.com/Alkimed0n/Coolfy/releases/latest"><img src="https://img.shields.io/github/v/release/Alkimed0n/Coolfy?style=flat-square&label=Son%20S%C3%BCr%C3%BCm&color=000000" alt="Son Sürüm" /></a>
    <img src="https://img.shields.io/badge/Platform-Windows%2010%20%7C%2011-0078D6?style=flat-square" alt="Platform" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/Lisans-MIT-22c55e?style=flat-square" alt="Lisans" /></a>
  </p>
</div>

---

## ✨ Özellikler

- **Hesap veya API Anahtarı Gerekmez:** Spotify geliştirici hesabı ya da `Client ID` kurulumu istemez. Çalan parçayı doğrudan Windows'un yerel medya oturumundan (**SMTC**) gerçek zamanlı okur; indirip anında kullanabilirsin.
- **Senkronize Akan Şarkı Sözleri:** Şarkı sözlerini [LRCLIB](https://lrclib.net) üzerinden zaman damgalı olarak çeker ve çalan saniyeyle tam uyumlu, akıcı animasyonla gösterir.
- **Dönen Plak Görünümü:** Yüksek çözünürlüklü albüm kapağını otomatik bulur, ortada dönen plak şeklinde sergiler ve şarkı duraklatıldığında dönüşü durdurur.
- **Masaüstü Oynatma Kontrolleri:** Albüm kapağının hemen altında yer alan **Önceki**, **Oynat / Duraklat** ve **Sonraki** tuşlarıyla Spotify'a geçmeden müziği doğrudan masaüstünden kontrol edebilirsin.
- **Tamamen Şeffaf & Tıklama Geçirgen:** Oynatma tuşları dışındaki alanlar tıklamaları arkaya geçirir; masaüstü simgelerini veya arkadaki pencereleri engellemez, görev çubuğunda yer kaplamaz ve pencere odağını çalmaz.
- **Tek Tıkla Otomatik Güncelleme:** Sistem tepsisindeki **Coolfy** simgesinden GitHub üzerindeki yeni sürümleri kontrol edip tek tıkla güncelleyebilirsin.

---

## 🆕 Yenilikler

### v1.2.0
- Albüm kapağının altına **Önceki**, **Duraklat / Oynat** ve **Sonraki** masaüstü oynatma kontrol tuşları eklendi.
- Kontroller Windows yerel medya oturumu (**SMTC**) üzerinden doğrudan ve anlık çalışır; şarkı çalmıyorken kendiliğinden gizlenir.

---

## 🚀 Kurulum (Kullanıcılar İçin)

1. [**Releases**](https://github.com/Alkimed0n/Coolfy/releases/latest) sayfasından en güncel `Coolfy-Setup-x.y.z.exe` kurulum dosyasını indir ve çalıştır.
2. Windows SmartScreen *"Tanınmayan uygulama"* uyarısı gösterirse **Ek bilgi → Yine de çalıştır** seçeneğine tıkla.
3. Kurulum tamamlandığında **Coolfy** otomatik başlar. Masaüstü **Spotify** uygulamasından bir şarkı açman yeterli!

---

## 🖥️ Kullanım

Ekranın sağ alt köşesindeki **sistem tepsisi (tray)** alanında bulunan **Coolfy** logosuna sağ tıklayarak tüm ayarlara ulaşabilirsin:

| Menü Seçeneği | Açıklama |
| :--- | :--- |
| **Pencereyi göster/gizle** | Masaüstü widget'ını anında gizler veya tekrar görünür yapar. |
| **Windows ile başlat** | Bilgisayar açıldığında Coolfy'ın otomatik başlamasını sağlar. |
| **Güncellemeleri kontrol et** | GitHub Releases üzerinden yeni sürüm varsa indirip kurar. |
| **Yeniden başlat** | Uygulamayı hızlıca yeniden başlatır. |
| **Çıkış** | Arka plan izleyicisini kapatarak uygulamadan tamamen çıkar. |

---

## 🛠️ Geliştirici Kurulumu

Projeyi kaynak koddan çalıştırmak veya kendi kurulum paketini derlemek için:

```bash
git clone https://github.com/Alkimed0n/Coolfy.git
cd Coolfy
npm install
npm start
```

- **Terminalsiz başlatmak için:** Klasördeki `Coolfy.vbs` dosyasına çift tıklayabilirsin.
- **Kurulum paketi (`.exe`) oluşturmak için:**
  ```bash
  npm run dist
  ```
  Derlenen kurulum dosyası `dist/Coolfy-Setup-x.y.z.exe` konumuna oluşturulur.

---

## 📄 Lisans

Bu proje [MIT](LICENSE) lisansı altında lisanslanmıştır.
