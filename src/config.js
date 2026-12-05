(function (CC) {
  'use strict';

  // Framerate-independent helpers (consistent at 30Hz, 60Hz, 144Hz, 240Hz)
  const MathUtil = {
    clamp(v, min, max) {
      return v < min ? min : v > max ? max : v;
    },
    lerp(a, b, t) {
      return a + (b - a) * t;
    },
    expDamp(current, target, lambda, dt) {
      return current + (target - current) * (1 - Math.exp(-lambda * dt));
    },
    expDecay(val, lambda, dt) {
      return val * Math.exp(-lambda * dt);
    },
    easeInOut(t) {
      return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    },
    hexAlpha(hex, a) {
      const n = parseInt(hex.slice(1), 16);
      return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
    },
    fmtTime(t) {
      if (!isFinite(t) || t < 0) t = 0;
      const m = Math.floor(t / 60);
      const s = Math.floor(t % 60);
      return m + ':' + String(s).padStart(2, '0');
    }
  };

  // Road & Physics Constants (centered cleanly at vehicle geometric center x = car.x)
  const CONFIG = {
    ROAD_WIDTH: 16,
    ROAD_HALF: 8.0,
    LANES: [-5.4, -1.8, 1.8, 5.4],
    PLAYER_HALF_W: 0.94,
    PLAYER_HALF_L: 2.18,
    // Fair collision forgiveness margin (prevents frustrating invisible corner clips)
    HITBOX_FORGIVE_X: 0.10,
    HITBOX_FORGIVE_Z: 0.14,
    // Symmetric curb limit: 8.0 - 0.94 - 0.16 = 6.90
    CURB_LIMIT_X: 6.85,
    // Center offset inside cockpit so driver sits left-hand drive while car.x is geometric center
    COCKPIT_SHIFT_X: -0.33,

    // Gameplay & Scoring
    MAX_HP: 3,
    INVULN_DURATION: 1.65,
    HITSTOP_DURATION: 0.045,
    NEAR_MISS_MIN_SPEED: 75,
    NEAR_MISS_MAX_GAP: 1.20,
    ULTRA_MISS_MAX_GAP: 0.48,
    COMBO_TIMEOUT: 3.8,
    MAX_COMBO: 10,

    // Nitro / Turbo
    NITRO_MAX: 100,
    NITRO_DRAIN_PER_SEC: 28,
    NITRO_PASSIVE_REGEN: 2.8,
    NITRO_SPEED_BONUS: 52,
    NITRO_ACCEL_MULT: 1.85,
    NITRO_NEAR_MISS_GAIN: 16,
    NITRO_ULTRA_MISS_GAIN: 26,

    // 6-Speed Fiat Egea Gear Table
    GEARS: {
      1: { min: 0,   max: 38,  accel: 36,  hx: -0.028, hz: -0.028 },
      2: { min: 28,  max: 72,  accel: 30,  hx: -0.028, hz:  0.028 },
      3: { min: 60,  max: 108, accel: 23,  hx:  0.0,   hz: -0.028 },
      4: { min: 96,  max: 152, accel: 15,  hx:  0.0,   hz:  0.028 },
      5: { min: 140, max: 192, accel: 9.8, hx:  0.028, hz: -0.028 },
      6: { min: 178, max: 235, accel: 6.4, hx:  0.028, hz:  0.028 }
    },

    // Traffic Vehicle Classes
    TRAFFIC_TYPES: [
      {
        id: 'sedan',
        label: 'Sedan',
        weight: 42,
        halfW: 0.94,
        halfL: 2.18,
        speedMin: 50,
        speedMax: 84,
        oncomingMin: 46,
        oncomingMax: 72,
        canLaneChange: true,
        colors: [0x1d4ed8, 0xe2e8f0, 0x334155, 0xdc2626, 0x059669, 0x64748b, 0x4338ca]
      },
      {
        id: 'taxi',
        label: 'Taksi',
        weight: 16,
        halfW: 0.94,
        halfL: 2.18,
        speedMin: 60,
        speedMax: 92,
        oncomingMin: 52,
        oncomingMax: 78,
        canLaneChange: true,
        colors: [0xfacc15]
      },
      {
        id: 'coupe',
        label: 'Spor Coupe',
        weight: 14,
        halfW: 0.96,
        halfL: 2.12,
        speedMin: 82,
        speedMax: 118,
        oncomingMin: 68,
        oncomingMax: 96,
        canLaneChange: true,
        colors: [0xef4444, 0x06b6d4, 0xf97316, 0xa855f7, 0x10b981, 0xf8fafc]
      },
      {
        id: 'minibus',
        label: 'Minibüs',
        weight: 14,
        halfW: 1.04,
        halfL: 2.82,
        speedMin: 44,
        speedMax: 68,
        oncomingMin: 40,
        oncomingMax: 60,
        canLaneChange: true,
        colors: [0xf1f5f9, 0x0284c7, 0x0ea5e9]
      },
      {
        id: 'truck',
        label: 'Ağır Kamyon',
        weight: 14,
        halfW: 1.16,
        halfL: 4.15,
        speedMin: 34,
        speedMax: 52,
        oncomingMin: 34,
        oncomingMax: 50,
        canLaneChange: false,
        colors: [0xdc2626, 0x2563eb, 0x0f766e, 0xd97706, 0x475569]
      }
    ],

    // City Venues (Aksaray & Özel Dükkan İsimleri — 17 Mekan)
    VENUES: [
      { name: 'Kaos Döner',             bg: '#3b0a0a', glow: '#ef4444', awning: 0xdc2626, wall: 0x3b2b2b },
      { name: 'Hot Döner',              bg: '#431407', glow: '#f97316', awning: 0xea580c, wall: 0x3f2e24 },
      { name: 'Kardeşler Restoran',     bg: '#2c1208', glow: '#f59e0b', awning: 0xb45309, wall: 0x3d302a },
      { name: 'Hugo Nargile',           bg: '#230b3d', glow: '#c084fc', awning: 0x9333ea, wall: 0x2b213a },
      { name: 'Elçibey',                bg: '#082f49', glow: '#38bdf8', awning: 0x0284c7, wall: 0x243447 },
      { name: 'Aksaray Kahvecisi',      bg: '#29150b', glow: '#fbbf24', awning: 0x92400e, wall: 0x3a2d28 },
      { name: 'Beren Kırtasiye',        bg: '#0c2742', glow: '#60a5fa', awning: 0x2563eb, wall: 0x2d3a4b },
      { name: 'Terapi Okey Salonu',     bg: '#063322', glow: '#34d399', awning: 0x059669, wall: 0x243832 },
      { name: 'MacBear',                bg: '#1c1917', glow: '#facc15', awning: 0xca8a04, wall: 0x2e2a26 },
      { name: 'Starbucks',              bg: '#052e16', glow: '#22c55e', awning: 0x15803d, wall: 0x24332a },
      { name: 'Anadolu Döner',          bg: '#3f0815', glow: '#fb7185', awning: 0xbe123c, wall: 0x3c2930 },
      { name: 'Akın Gür Mimarlık',      bg: '#172554', glow: '#93c5fd', awning: 0x1d4ed8, wall: 0x2a3346 },
      { name: 'Cockpit Okulları',       bg: '#0f172a', glow: '#38bdf8', awning: 0x0284c7, wall: 0x233042 },
      { name: 'AGA2 Mimarlık',          bg: '#1e1b4b', glow: '#a5b4fc', awning: 0x4f46e5, wall: 0x2d2b44 },
      { name: 'DAM ÇELİK',              bg: '#1e293b', glow: '#94a3b8', awning: 0x475569, wall: 0x2b3440 },
      { name: 'PARKER OTOMOTİV',        bg: '#083344', glow: '#22d3ee', awning: 0x0891b2, wall: 0x21353d },
      { name: 'UDK DİL OKULLARI',       bg: '#14532d', glow: '#4ade80', awning: 0x16a34a, wall: 0x25382c }
    ],

    RAGE_LINES: [
      'Önüne baksana birader! 🤬',
      'Sinyal diye bir şey var be! 🤌',
      'Ehliyeti kasaptan mı aldın?! 💢',
      'Yol bizim değil ama şerit senin de değil! 😤'
    ],

    FLIRT_LINES: [
      'Ooo hanımefendi güneş gibi parlıyorsunuz! 😉🔥',
      'Aksaray bugün ekstra sıcak sanki! 😎✨',
      'Maşallah yürüyüşe bak, yollar şenlendi! 😉',
      'Bi kahve ısmarlayalım mı Aksaray Kahvecisi\'nde? ☕😉'
    ],

    GF_JEALOUS_LINES: [
      'NE DİYOSUN SEN BE?! ÖNÜNE BAK İNDİR BENİ! 😡🔥',
      'GÖZÜNÜ OYARIM SENİN KİME LAF ATIYOSUN?! 🤬💢',
      'BEN BURDA OTURURKEN Mİ?! Bİ DAHA YAP BAKALIM! 😤🔥',
      'ÇEK SAĞA İNİYORUM! YAZIKLAR OLSUN SANA! 😡💔',
      'Kırmızı elbise giydim senin baktığın yere bak! 😤💅',
      'İndir beni şurada taksiye bineceğim! 🤬🚕',
      'Kaldırımdakilere ıslık çalmak ha?! Evde görüşürüz! 😡⚡',
      'YUH SANA! Gözün dışarıda kalmasın önüne bak! 🤬🔥'
    ],

    GF_GREET_LINES: [
      'Selam aşkım, harika sürüyorsun! 😍❤️',
      'Yanında yolculuk etmek dünyanın en güzel şeyi 🥰✨',
      'Bu kırmızı elbisem yakışmış mı aşkım? 💃❤️',
      'Bana öyle bakma yola bak, kaza yapacağız! 😉❤️',
      'Aksaray\'ın en yakışıklı şoförü yanımda 😍🔥',
      'Bi kahve molası versek mi Aksaray Kahvecisi\'nde? ☕💕'
    ],

    GF_GREET_FAST_LINES: [
      'Aşkım 150+ giderken bana bakma önüne bak! 😱❤️',
      'Gözün yolda olsun aşkım, uçuyoruz resmen! 🚀😍',
      'Hem hızlı hem romantik, kalbim dayanmıyor! 💓🔥'
    ],

    GF_LOOK_AT_ME_LINES: [
      'Ne bakıyorsun öyle hayran hayran aşkım? 😉❤️',
      'Bana değil yola bak yakışıklı, çarpacağız! 😍🚗',
      'Gözlerini benden alamıyorsun değil mi? 💅💕',
      'Tamam çok güzelim biliyorum ama direksiyona odaklan! 😘🔥'
    ],

    GF_HORN_REACT: [
      'Aşkım direksiyonu kıracaksın yavaş bas! 😅📯',
      'Ooo ortalık inledi herkes duydu! 😂',
      'Tamam tamam açılır önümüz sakin ol aşkım ❤️',
      'Aşkım bütün Aksaray duydu yeter artık! 😂📯',
      'Tamam kral sensin, yol senin sakin ol 😅❤️'
    ],

    GF_NEARMISS_REACT: [
      'Vayyy jilet gibi geçtin aşkım! 🔥😍',
      'Ay kalbim duracaktı, ne makas attın! 😱❤️',
      'Egea akıyor maşallah! 🚀✨',
      'Şoförlüğüne hayranım ama dikkat et! 😍',
      'Aynayı sıyırdık aşkım nefesim kesildi! 😱🔥',
      'F1 pilotu musun mübarek, helal olsun! 🏆😍',
      'Makyajım bozulacak bu makaslardan aşkım! 💄😂'
    ],

    GF_NITRO_REACT: [
      'VUUU! Koltuğa yapıştım aşkım uçuyoruz! 🚀😱',
      'Aşkım turbo açtın saçlarım dağıldı! 💨😍',
      'Egea değil roket bu mübarek! ⚡🔥',
      'Yavaşla aşkım kalbim yerinden çıkacak! 💓🚀'
    ],

    GF_HIGH_SPEED_REACT: [
      'Aşkım 170 oldu radar yiyeceğiz yavaşla! 📸😱',
      'Bu hızda Aksaray\'dan Ankara\'ya 10 dakikada gideriz! 🚀😅',
      'Egea\'nın ibresi dayanacak aşkım dikkat et! 🔥😳',
      'Rüzgar sesi uçak gibi, yavaşla biraz aşkım! 💨💓'
    ],

    GF_DRINK_REACT: [
      'Aşkım bir yudum da bana ver o Monster\'dan! 🥤💕',
      'Yine mi Monster? Kalbin pır pır edecek aşkım! 😅',
      'Beyaz Monster mı o? Zevkine hayran kaldım 😏🤍',
      'Gözünü yoldan ayırma, içerken bile! 🙄🚗'
    ],

    GF_SMOKE_REACT: [
      'Aşkım dumanı camdan dışarı üfle parfümüm gitti! 💨😤',
      'Of bütün araba duman oldu, aç şu klimayı! 🚬😅',
      'Şu sigarayı azalt artık aşkım ya... 🙄💕',
      'Aşkım elbiseme hep duman sindi, camı az aç! 💨💅'
    ],

    GF_HIGHBEAM_REACT: [
      'Vayy selektörü çaktın hemen sağa çekildi! 💡😎',
      'Aşkım yolun ağası gibisin herkes yol veriyor! 🔥😍',
      'Öndeki korkudan kaçtı resmen 😂💡'
    ],

    GF_MUSIC_REACT: [
      'Bayılıyorum bu şarkıya, sesi biraz daha açsana! 🎵💃',
      'Ooo tam cadde havası, müziğe bak! 🎶✨',
      'Bu kasetle gece gündüz gezilir aşkım! 📼❤️'
    ],

    GF_WEATHER_REACT: {
      sunny: 'Hava mis gibi, güneş gözlüklerimi takayım mı? ☀️😍',
      night: 'Gece Aksaray ışıkları çok romantik görünüyor ✨🌙',
      snow:  'Aşkım kar yağıyor yerler kaygan, dikkatli sür! ❄️🧣',
      storm: 'Ay şimşek çaktı! Silecekleri hızlandır aşkım! ⛈️😱'
    },

    GF_CRASH_HEADON_LINES: [
      'AŞKIM KAFA KAFAYA GİRDİK! 😱💥',
      'EYVAH!! Fren nerede aşkım?! 😱🚗💥',
      'Ödüm koptu aşkım, ters şeritten çık! 😵‍💫💥'
    ],

    GF_CRASH_LINES: [
      'Aşkım dikkat et çarptık! 😱',
      'Ay telefonum elimden uçuyordu! 📱😱',
      'Egea\'nın tampon gitti aşkım yavaş! 😅💥'
    ],

    GF_AMBIENT_CHAT: [
      'Aşkım birazdan Kaos Döner\'de duralım mı acıktım 😋🌯',
      'Telefonuma bakıyorum ama gözüm sende aşkım 😉📱',
      'Atatürk Bulvarı bugün ne kadar güzel görünüyor ✨🌆',
      'Selfie çekelim mi? Kırmızı elbisemle harika çıktım 📸💅',
      'Aksaray Kahvecisi\'nden buzlu latte alsak mı? ☕💕',
      'Bu Egea\'nın içi de baya konforluymuş aşkım 😍🚗',
      'Saçlarım güzel duruyor mu, rüzgardan bozulmasın 💁‍♀️✨',
      'Aşkım akşam nereye gidiyoruz, planın ne? 😉🌙',
      'Yan aynadan arkaya bak, herkes bize bakıyor 😎🔥',
      'Biraz daha cadde turu atalım mı, keyfim yerinde 🎶❤️'
    ]
  };

  CC.MathUtil = MathUtil;
  CC.CONFIG = CONFIG;
})(window.CaddeCity = window.CaddeCity || {});
