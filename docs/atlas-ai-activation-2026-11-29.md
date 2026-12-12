# AtlasAI sınıf görünümü ve kaynak kontrollü aktivasyon

Onaylı konu bulunmadığında öğrencinin mevcut sınıfı ve dersleri artık kaybolmaz. Kapsam yanıtı gerçek sınıfları, yetkili dersleri ve her sınıf–ders çiftinin geçerli onay sayısını ayrı döndürür. Aktif sınıf bulunmaması, ders ataması olmaması, profil uyuşmazlığı ve müfredat onayı beklenmesi ayrı gösterilir. Bu metadata ders üretimine erişim sağlamaz. Seçim verilmemiş veya yalnız konu seçilmiş isteklerde de onaylar, veritabanı limitinden önce gerçek sınıf–ders yetkileriyle kesiştirilir; tek başına bir ortak dersin onaylanması ücretli ders erişimi oluşturmaz.

Sohbette seçilen sınıf ve ders sunucuda doğrulanır; isteğe bağlı konu seçimi bu kapsamı daraltır. Ders seçmek ilk üniteyi kendiliğinden seçmez. Hesap, öğrenci, sınıf, ders veya konu değiştiğinde devam eden istekler ve ses işlemleri iptal edilir; önceki kapsamın konuşması yeni kapsama taşınmaz. AtlasAI görünümü mevcut Atlas Derslik geyik varlığını kullanır; mobil seçimler tam genişliktedir.

Ekranda bildirilen “Merhaba nasılsın sana bir şey anlatacağım” gibi kapalı selamlaşmalar, aktif hesap kontrolünden sonra sabit bir karşılama yanıtı alır. Bu yol sağlayıcı çağırmaz ve geçmişi yorumlamaz. Ders sorusu, talimat eki, fotoğraf, geçmişte fotoğraf veya görsel üretim modu aynı yolu kullanamaz. Gerçek ders yanıtları, çalışma planı, PDF ve video özeti güncel müfredat ve erişim kontrollerinden geçer.

## İncelenen resmî kapsam

2026–2027 için hazırlanan kaynak paketi:

| Ders | Program | Ünite | Kazanım |
| --- | --- | ---: | ---: |
| Fen 5 | TYMM 07.08.2026/74 | 7 | 27 |
| Fen 6 | TYMM 07.08.2026/74 | 7 | 36 |
| Fen 7 | TYMM 07.08.2026/74 | 7 | 35 |
| Fen 8 | Önceki program 19.01.2018/11 | 7 | 61 |
| İngilizce 7 | Önceki program 19.01.2018/15 | 10 | 63 |
| İngilizce 8 | Önceki program 19.01.2018/15 | 10 | 70 |

Toplam 48 ünite ve 292 benzersiz resmî kazanım vardır. Aynı kazanımın alt süreçleri ve kapsam kısıtları aynı metinde korunur. Aktarım grubu başına en fazla 40 kazanım ve kazanım başına en fazla 1500 karakter sınırı aşılmaz. Belge ve plan dosyalarının SHA-256 değerleri, sayfa/hücre konumları ve görsel kaynak denetimi özel operasyon kanıtında tutulur.

Dayanaklar: [MEB güncel yıllık planları](https://tymm.meb.gov.tr/taslak-cerceve-planlari/temel-egitim), [güncel Fen programı](https://mufredat.meb.gov.tr/ProgramDetay.aspx?PID=2334), [2018 Fen programı](https://mufredat.meb.gov.tr/Dosyalar/201812312311937-FEN%20B%C4%B0L%C4%B0MLER%C4%B0%20%C3%96%C4%9ERET%C4%B0M%20PROGRAMI2018.pdf), [2018 İngilizce programı](https://mufredat.meb.gov.tr/Dosyalar/201812411191321-%C4%B0NG%C4%B0L%C4%B0ZCE%20%C3%96%C4%9ERET%C4%B0M%20PROGRAMI%20Klas%C3%B6r%C3%BC.pdf).

İngilizce 6'nın resmî ham kaynağı incelenmiştir; hedef sözcük/gramer bağlamı mevcut kayıt sınırını aştığı için kayıplı aktarım yapılarak onaylanmaz. Bu paket dışındaki dersler için ayrıca kaynak incelemesi ve onay gerekir. Eski katalog başlıkları ve serbest `objective` metinleri kendiliğinden resmî kazanım kabul edilmez.

## Canlı aktarım ve denetim izi

İncelenen aktarım planı, mevcut 8 ortaokul sınıfı için 106 ayrı sınıf–konu onayı içerir. Kurum sahibinin 29 Kasım aktivasyon talebine dayanarak, açıkça otomasyon olarak adlandırılmış yönetici kimliği gerçek `saveDraft` ve `approve` iş kurallarını çalıştırır. İnceleme notu resmî URL, belge sürümü ve kaynak hashini kaydeder; insan öğretmen incelemesi yapıldığı iddia edilmez. İşlem sonunda bu operatörün hesabı devre dışı bırakılır, audit kimliği korunur.

Aktarım somut plan, veritabanı önkoşulu, benzersiz indeks ve her kayıt için karşılaştırmalı hash doğrulaması gerektirir. Mevcut öğretmen/öğrenci erişimleri veya konuya bağlı içerikler başka sınıflara taşınmaz. Dört eski profil seviyesi, tek ve geçerli manuel kurum atamasının seviyesiyle karşılaştırmalı güncellenmiştir; yeni ders erişimi verilmemiştir.

## Doğrulama

- API: 33 takım, 955 test.
- Gerçek Chrome bileşen/sağlayıcı bağlama kontrolleri: 16 senaryo; gerçek öğrenci verisi veya sağlayıcı çağrısı kullanılmaz.
- `pnpm verify:atlas-activation`: gerçek Nest API, giriş, DTO, Mongo sorguları, onay hashleri, ücretli/manuel sınıf sınırları, selamlama ve değiştirilmiş/eski onay reddi için 15 geçici veritabanı senaryosu. Sağlayıcı çağrısı ve bütçe tüketimi sıfırdır.
- API ve 69 sayfalık web üretim derlemeleri; standalone, font ve görsel/video ikili dosya kontrolleri.

Canlı sağlayıcı yanıtı, bu yerel kontrollerden ayrıca geçici ve gerçek giriş yapan öğrenci hesabıyla sınanır. Üretim bütçesi ve 30 günlük sayaç sıfırlanmaz; anahtar istemciye veya kaynak dosyasına yazılmaz. Kaynak doğrulaması ve model denetimleri mutlak anlamsal doğruluk garantisi değildir.
