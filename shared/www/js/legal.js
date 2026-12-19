// Debater yasal metinleri: KVKK Aydınlatma Metni, Kullanım Şartları, Gizlilik Politikası, Sorumluluk Reddi ve Yasal
// Uyarı. İlk açılışta her biri ayrı sayfada gösterilir; sonuna kadar kaydırılmadan onay kutusu açılmaz.
// Aynı metinler indirme sitesinde de yayınlanır (web/yasal.html bu dosyayı okur). Metin değişirse VERSION artırılır:
// herkes yeniden onaylar.
export const VERSION = 1;
export const UPDATED = '19 Aralık 2026';
export const OWNER = 'Mustafa Şahin (QAI)';
export const EMAIL = 'mustafassahin5546@gmail.com';
export const WEB = 'https://debater-by-qai.vercel.app';
const APP = 'Debater';

const THIRD_PARTIES = [
  '• Seçtiğin yapay zekâ sağlayıcısı (ör. OpenAI, Anthropic, Google Gemini, Groq, OpenRouter, xAI, DeepSeek, Mistral ya da kendi girdiğin adres): sorun, ekranın metni ve (görsel destekleyen modellerde) ekran görüntüsü, kısa konuşma geçmişi; senin API anahtarınla. "Cihazda çalışan model" seçiliyse bunlar cihazından hiç çıkmaz.',
  '• Kanıt araması: arama sorgusu Wikipedia (wikipedia.org) ve OpenAlex (openalex.org) hizmetlerine; anahtarını girdiysen Brave Search, Tavily, Serper ya da kendi SearXNG adresine gider. Bulunan bağlantıların açık olup olmadığı ilgili sitelere kısa bir istekle denetlenir.',
  '• Model indirme: model dosyaları Hugging Face\'ten (huggingface.co) indirilir.',
  '• Doğal okuma sesleri: seçersen okunacak cevap metni Microsoft\'un sesli okuma hizmetine gider. Cihaz sesi seçiliyse metin cihazdan çıkmaz.',
  '• Android\'de sistem ses tanıyıcısı (çoğu telefonda Google) kullanılırsa söylediğin komut, telefonunun ayarlarına göre bu hizmete gidebilir. Çevrimdışı tanıma seçiliyse ses cihazdan çıkmaz.',
  '• Güncelleme denetimi: yeni sürüm olup olmadığı GitHub\'dan (github.com) okunur.',
].join('\n');

const KVKK = {
  id: 'kvkk',
  title: 'KVKK Aydınlatma Metni',
  summary: '6698 sayılı Kişisel Verilerin Korunması Kanunu\'nun 10. maddesi gereğince bilgilendirme',
  consent: 'KVKK Aydınlatma Metni\'ni okudum, anladım ve bilgilendirildiğimi kabul ediyorum.',
  sections: [
    ['1. Veri sorumlusu',
      `Bu aydınlatma metni, 6698 sayılı Kişisel Verilerin Korunması Kanunu ("KVKK") ve Aydınlatma Yükümlülüğünün Yerine Getirilmesinde Uyulacak Usul ve Esaslar Hakkında Tebliğ uyarınca ${APP} uygulamasının ("Uygulama") geliştiricisi ${OWNER} ("Geliştirici") tarafından hazırlanmıştır. İletişim: ${EMAIL}`],
    ['2. Geliştirici kişisel veri toplamaz',
      'Uygulama\'nın sunucusu, kullanıcı hesabı, reklamı, analitiği, çökme raporlayıcısı ya da takip aracı yoktur. Geliştirici; ekranını, konuşmalarını, sesini, API anahtarlarını, cihaz bilgilerini veya başka herhangi bir kişisel verini toplamaz, görmez, saklamaz, satmaz ve kimseye aktarmaz. Uygulama\'nın kullandığı veriler yalnızca senin cihazında ve senin kontrolünde işlenir.'],
    ['3. Cihazında işlenen veriler ve amaçları',
      [
        'Uygulama\'nın senin istediğin işi yapabilmesi için aşağıdaki veriler yalnızca cihazında işlenir:',
        '• Ekran içeriği: yalnızca "Hey Debater" dediğinde, paneli açıp bir şey sorduğunda ya da "Takip" modunu açtığında, o an ekranda olan uygulamanın yazıları (Windows\'ta karakter tanıma ile, Android\'de erişilebilirlik servisiyle) ve gerekirse ekran görüntüsü okunur. Amaç; tartışmayı değerlendirmek, cevap taslağı hazırlamak ve kanıt aramaktır. Ekran görüntüsü diske kaydedilmez.',
        '• Mikrofon sesi: yalnızca "Hey Debater" dinlemesini açarsan, uyandırma ifadesini algılamak ve komutunu yazıya çevirmek için işlenir. Ses kaydedilmez ve saklanmaz.',
        '• Hangi uygulamada olduğun (ör. X, Instagram, WhatsApp): mesajın karakter sınırına göre cevap hazırlamak için okunur.',
        '• Pano: yalnızca hazırladığın cevap mesajını yapıştırabilmen için panoya yazılır; panodaki başka içerik okunmaz.',
        '• Ayarlar, şifrelenmiş API anahtarları (Windows\'ta DPAPI, Android\'de Android Keystore ile), son konuşmalar ve indirdiğin model dosyaları cihazında saklanır; Uygulama\'dan silebilirsin.',
      ].join('\n')],
    ['4. Üçüncü kişilere ait veriler',
      'Ekranında tartıştığın kişilerin mesajları, kullanıcı adları ve profil görselleri yer alabilir. Bu veriler yalnızca senin isteğinle ve yalnızca tartışmayı değerlendirmek amacıyla işlenir. Başkalarına ait kişisel verileri hukuka uygun şekilde işlemek, saklamamak ve ifşa etmemek senin sorumluluğundadır.'],
    ['5. Verilerin aktarıldığı yerler',
      'Geliştiriciye hiçbir veri aktarılmaz. Aşağıdaki hizmetlere yalnızca sen ilgili özelliği kullandığında, doğrudan cihazından ve senin hesabınla bağlanılır; bu hizmetlerin bir kısmı yurt dışındadır ve kendi gizlilik koşullarına tabidir:\n' + THIRD_PARTIES],
    ['6. Hukuki sebepler',
      'Cihazındaki işleme, istediğin hizmetin sunulması (KVKK m.5/2-c) ve meşru menfaat (m.5/2-f) kapsamındadır. Bulut yapay zekâ sağlayıcısı kullanmayı seçtiğinde ekran içeriğinin yurt dışındaki sağlayıcıya gönderilmesi, Uygulama içinde ayrıca verdiğin açık rızaya (m.5/1 ve m.9) dayanır; bu rızayı istediğin an "Cihazda çalışan model" seçeneğine geçerek geri alabilirsin.'],
    ['7. Saklama süresi',
      'Ekran içeriği ve ses yalnızca işlem süresince bellekte tutulur. Son konuşmalar ayarlardan kapatılabilir ve tek dokunuşla silinebilir. Uygulama kaldırıldığında cihazdaki tüm veriler silinir (Windows\'ta "%APPDATA%\\Debater" klasörü kaldırma sırasında silinmezse elle silinebilir).'],
    ['8. Haklarınız (KVKK m.11)',
      `Kişisel verilerinin işlenip işlenmediğini öğrenme, işlenmişse bilgi talep etme, amacını öğrenme, aktarıldığı üçüncü kişileri bilme, düzeltilmesini, silinmesini ya da yok edilmesini isteme, itiraz etme ve zarara uğraman hâlinde giderilmesini talep etme haklarına sahipsin. Geliştirici verilerini tutmadığı için bu hakların çoğunu Uygulama içinden kendin kullanabilirsin. Başvurularını ${EMAIL} adresine iletebilirsin; en geç 30 gün içinde cevaplanır.`],
  ],
};

const TERMS = {
  id: 'terms',
  title: 'Kullanım Şartları',
  summary: 'Debater\'ı kullanma koşulları',
  consent: 'Kullanım Şartları\'nı okudum ve kabul ediyorum.',
  sections: [
    ['1. Taraflar ve kabul',
      `Bu şartlar ${APP} uygulamasını kullanan kişi ("Kullanıcı") ile Geliştirici ${OWNER} arasındadır. Uygulama\'yı kurarak ya da kullanarak bu şartları kabul etmiş sayılırsın. 18 yaşından küçüksen Uygulama\'yı yalnızca veli ya da vasinin izni ve gözetimiyle kullanabilirsin.`],
    ['2. Uygulama ne yapar?',
      'Debater, internette yazışarak tartıştığın yerlerde ekranı senin isteğinle okuyan, tartışmayı değerlendiren, mantık hatalarını gösteren, kanıt arayan ve senin adına gönderebileceğin bir cevap taslağı hazırlayıp panoya kopyalayan bir yapay zekâ yardımcısıdır. Debater hiçbir mesajı kendisi göndermez, hiçbir hesaba girmez ve hiçbir platformda senin yerine işlem yapmaz: mesajı gönderip göndermemek her zaman senin kararındır.'],
    ['3. Kabul edilemez kullanım',
      [
        'Uygulama\'yı aşağıdaki amaçlarla kullanmamayı kabul edersin:',
        '• Hakaret, tehdit, taciz, ısrarlı takip (stalking), şantaj ya da bir kişiyi aşağılama;',
        '• Irk, etnik köken, din, dil, cinsiyet, cinsel yönelim, engellilik veya başka bir özelliğe dayalı nefret söylemi ve ayrımcılık;',
        '• Bilerek yanlış bilgi, dezenformasyon ya da halkı yanıltıcı içerik yayma; seçim ve kamuoyu manipülasyonu;',
        '• Başkasının kimliğine bürünme, sahte hesaplarla toplu mesajlaşma, spam veya platformların otomasyon kurallarını ihlal etme;',
        '• Başkalarına ait kişisel verileri izinsiz toplama, saklama ya da ifşa etme;',
        '• Fikrî mülkiyet haklarını ihlal etme ve her türlü yasa dışı faaliyet.',
      ].join('\n')],
    ['4. Senin sorumluluğun',
      'Uygulama\'nın hazırladığı her taslağı göndermeden önce okumak, düzeltmek ve gönderip göndermemeye karar vermek senin sorumluluğundadır. Gönderdiğin mesajların hukuki ve cezai sorumluluğu tamamen sana aittir. Kullandığın sosyal medya ve mesajlaşma platformlarının kurallarına uymak da senin sorumluluğundadır.'],
    ['5. Yapay zekâ çıktıları',
      'Yapay zekâ cevapları hatalı, eksik, yanlı ya da güncelliğini yitirmiş olabilir. "Haklısın" ya da "haksızsın" değerlendirmesi bir görüştür, kesin hüküm değildir. Debater kaynak bağlantılarını gerçek arama sonuçlarından alır ve açık olup olmadıklarını denetler; yine de içeriklerini kendin okumalısın. Uygulama hukuki, tıbbi, mali veya başka bir profesyonel danışmanlık vermez.'],
    ['6. Sansürsüz modeller',
      'Model kütüphanesinde "Sansürsüz" olarak işaretli, üreticilerinin güvenlik filtreleri kaldırılmış açık modeller bulunur. Bu modeller uygunsuz, saldırgan veya zararlı içerik üretebilir. Bu modelleri indirmek ve kullanmak tamamen senin tercihin ve sorumluluğundadır; ürettikleri içeriği yasa dışı amaçlarla kullanamazsın.'],
    ['7. Üçüncü taraf hizmetler ve lisanslar',
      'Bulut yapay zekâ sağlayıcıları, arama hizmetleri, Hugging Face ve model dosyaları kendi şartlarına ve lisanslarına tabidir (ör. Apache 2.0, MIT, Gemma, Llama, CC BY-NC). Bir modeli indirmeden önce lisansını okumak ve ona uymak senin sorumluluğundadır. Uygulama; llama.cpp (MIT), Vosk (Apache 2.0), Electron (MIT) ve diğer açık kaynak bileşenleri kullanır.'],
    ['8. Garanti reddi ve sorumluluğun sınırlanması',
      'Uygulama ücretsiz olarak ve "olduğu gibi" sunulur; kesintisiz, hatasız veya belirli bir amaca uygun olacağı garanti edilmez. Yürürlükteki mevzuatın izin verdiği en geniş ölçüde Geliştirici; Uygulama\'nın kullanımından, yapay zekâ çıktılarından, gönderdiğin mesajlardan, platform hesaplarının kısıtlanmasından, veri kaybından ya da üçüncü taraf hizmetlerinden doğan doğrudan veya dolaylı zararlardan sorumlu değildir.'],
    ['9. Değişiklikler ve uygulanacak hukuk',
      'Geliştirici bu şartları güncelleyebilir; önemli değişikliklerde Uygulama seni yeniden onaya çağırır. Bu şartlar Türkiye Cumhuriyeti hukukuna tabidir; uyuşmazlıklarda Türkiye Cumhuriyeti mahkemeleri ve icra daireleri yetkilidir. Tüketici sıfatıyla sahip olduğun yasal haklar saklıdır.'],
  ],
};

const PRIVACY = {
  id: 'privacy',
  title: 'Gizlilik Politikası',
  summary: 'Hangi veri nerede işlenir, nereye gider, nasıl silinir',
  consent: 'Gizlilik Politikası\'nı okudum ve kabul ediyorum.',
  sections: [
    ['Kısaca',
      'Debater senin cihazında çalışır. Geliştiricinin sunucusu yoktur; hiçbir veri Geliştiriciye gönderilmez. Ekranın yalnızca sen istediğinde okunur. Hangi yapay zekânın kullanılacağına sen karar verirsin: cihazda çalışan modelde hiçbir şey cihazdan çıkmaz.'],
    ['İzinler',
      [
        '• Windows: ekran okuma için ekran görüntüsü ve Windows\'un yerleşik karakter tanıması (OCR); "Hey Debater" için mikrofon. Hepsi ayarlardan kapatılabilir.',
        '• Android – Erişilebilirlik servisi: senin isteğinle ekrandaki uygulamanın yazılarını okumak, paneli diğer uygulamaların üzerinde göstermek ve takip modunda yeni mesajları fark etmek için. Debater bu izinle hiçbir tuşa basmaz, hiçbir şey göndermez, şifre alanlarını okumaz.',
        '• Android – Mikrofon ve bildirim: "Hey Debater" dinlemesi ön plan servisiyle çalışır ve bunu bildirim çubuğunda gösterir.',
      ].join('\n')],
    ['Ne saklanır?',
      'Ayarlar, şifrelenmiş API anahtarları, son konuşmaların kısa özeti (kapatılabilir) ve indirilen modeller cihazında saklanır. Ekran görüntüleri, ses ve ekran metinleri saklanmaz; işlem bitince bellekten atılır.'],
    ['Nereye gider?', THIRD_PARTIES],
    ['Çocuklar',
      'Uygulama 18 yaşından küçükler için tasarlanmamıştır. 18 yaşından küçükler yalnızca veli veya vasi gözetiminde kullanabilir.'],
    ['Güvenlik',
      'API anahtarların işletim sisteminin güvenli deposuyla şifrelenir ve arayüze hiçbir zaman açık hâlde gönderilmez. Yapay zekâ ve arama isteklerinde anahtar, isteğe yalnızca cihazın kendi ağ katmanında eklenir.'],
    ['İletişim', `Sorular ve başvurular için: ${EMAIL}`],
  ],
};

const DISCLAIMER = {
  id: 'disclaimer',
  title: 'Sorumluluk Reddi ve Yasal Uyarı',
  summary: 'Sorumluluk tamamen kullanıcıya aittir',
  consent: 'Sorumluluğun tamamen bana ait olduğunu ve Debater\'ı yasa dışı amaçlarla kullanmayacağımı kabul ediyorum.',
  sections: [
    ['Sorumluluk tamamen kullanıcıya aittir',
      'Debater yalnızca öneri sunan bir araçtır. Hazırlanan taslakları gönderen, düzenleyen ve kullanan sensin; gönderdiğin her mesajın, paylaştığın her bağlantının ve verdiğin her kararın hukuki ve cezai sorumluluğu tamamen sana aittir. Geliştirici, kullanıcıların Uygulama\'yı nasıl kullandığından sorumlu tutulamaz.'],
    ['Yasa dışı yollarda kullanmayınız',
      [
        'Debater\'ı yasa dışı amaçlarla kullanmak kesinlikle yasaktır. İnternette yapılan paylaşımlar da hukuken bağlayıcıdır; örneğin aşağıdaki eylemler Türk hukukunda suç teşkil edebilir:',
        '• Hakaret (5237 sayılı Türk Ceza Kanunu m.125) ve tehdit (m.106);',
        '• Halkı kin ve düşmanlığa tahrik veya aşağılama (m.216) ve nefret ve ayrımcılık (m.122);',
        '• Halkı yanıltıcı bilgiyi alenen yayma (m.217/A);',
        '• Özel hayatın gizliliğini ihlal (m.134) ile kişisel verilerin hukuka aykırı kaydedilmesi, verilmesi veya ele geçirilmesi (m.135–136);',
        '• 5651 sayılı Kanun, 6698 sayılı KVKK ve 5846 sayılı Fikir ve Sanat Eserleri Kanunu\'na aykırı fiiller.',
        'Debater, karşı taraf hakaret etse bile sakin, saygılı ve kanıta dayalı cevaplar hazırlayacak şekilde tasarlanmıştır. Bu tasarımı aşmaya çalışmak ve ortaya çıkan içeriği kullanmak senin sorumluluğundadır.',
      ].join('\n')],
    ['Yapay zekâ hata yapabilir',
      'Değerlendirmeler, özetler ve taslaklar hatalı veya yanlı olabilir. Bir konuda haklı olup olmadığına dair yorum, bilimsel ya da hukuki bir hüküm değildir. Önemli konularda bağlantıları açıp kaynağı kendin okumalısın.'],
    ['Platform kuralları',
      'Sosyal medya ve mesajlaşma platformlarının yapay zekâ ile üretilmiş içerik, otomasyon ve spam kuralları olabilir. Hesabının kısıtlanması veya kapatılması dâhil bu kuralların ihlalinden doğan sonuçlar senin sorumluluğundadır.'],
    ['Sansürsüz modeller',
      'Sansürsüz modeller güvenlik filtrelerinden arındırılmıştır ve zararlı içerik üretebilir. Bu modellerin çıktıları Geliştiricinin görüşlerini yansıtmaz.'],
    ['İletişim', `Hukuki bildirimler için: ${EMAIL}`],
  ],
};

export const DOCUMENTS = [KVKK, TERMS, PRIVACY, DISCLAIMER];

export const CLOUD_CONSENT =
  'Bulut yapay zekâ kullandığımda sorumun, ekranın metninin ve gerekirse ekran görüntüsünün, seçtiğim sağlayıcının (yurt dışında olabilecek) sunucularına benim API anahtarımla gönderileceğini; bu sağlayıcının kendi gizlilik koşullarına tabi olduğunu anlıyor ve buna açıkça rıza gösteriyorum.';

export const AGE_CONSENT = '18 yaşından büyüğüm ya da Debater\'ı veli/vasimin izni ve gözetimiyle kullanıyorum.';

/** Bir belgeyi güvenli HTML'e çevirir (metinler sabit; yine de kaçışlanır). */
export function docHtml(doc) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<p class="muted small">Son güncelleme: ${UPDATED} · Sürüm ${VERSION}</p>` +
    doc.sections.map(([h, b]) => `<h3>${esc(h)}</h3><p>${esc(b)}</p>`).join('');
}
