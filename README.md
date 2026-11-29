# Coolfy

Spotify için şeffaf masaüstü widget'ı: ortada dönen albüm kapağı, solda şarkıyla senkronize akan sözler ve sol altta tıklanabilir "Sıradaki" listesi.

- Spotify Web API (PKCE ile giriş, istemci gizli anahtarı gerekmez)
- Senkronize sözler: [LRCLIB](https://lrclib.net)
- Electron, tamamen şeffaf ve çerçevesiz pencere

## Kurulum (kullanıcılar için)

[Releases](../../releases) sayfasından `Coolfy Setup x.y.z.exe` dosyasını indir ve çift tıkla. Kurulum bitince uygulama açılır, tarayıcıda Spotify hesabını bağlaman istenir. Bu kadar.

Windows "tanınmayan uygulama" uyarısı gösterirse **Ek bilgi → Yine de çalıştır** de (uygulama imzasız).

## Geliştirici kurulumu

1. [Spotify Developer Dashboard](https://developer.spotify.com/dashboard)'da bir uygulama oluştur.
   - Redirect URI: `http://127.0.0.1:8888/callback`
   - API: **Web API**
2. Projeyi indir ve bağımlılıkları kur:
   ```
   npm install
   ```
3. `config.example.json` dosyasını `config.json` olarak kopyala ve Client ID'ni yaz.
4. Başlat:
   ```
   npm start
   ```
   Terminalsiz açmak için `Coolfy.vbs` dosyasına çift tıkla.

İlk açılışta tarayıcıda Spotify izni istenir.

## Kullanım

- Tepsideki (sistem çubuğu) Coolfy simgesinden gizleyebilir, tıklama geçirmeyi açıp kapatabilir, hesaptan çıkabilir ve uygulamadan çıkabilirsin.
- "Sıradaki" listesindeki bir şarkıya tıklarsan o şarkıya geçilir. Bu özellik **Spotify Premium** gerektirir. Spotify API'si kuyruğa doğrudan atlamayı desteklemediği için uygulama "sonraki" komutunu gerektiği kadar gönderir.
- Söz bulunamayan şarkılarda "Senkronize söz bulunamadı" yazar.

## Lisans

MIT
