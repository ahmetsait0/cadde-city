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

    // Nitro / Turbo & Braking
    NITRO_MAX: 100,
    NITRO_DRAIN_PER_SEC: 28,
    NITRO_PASSIVE_REGEN: 2.8,
    NITRO_SPEED_BONUS: 52,
    NITRO_ACCEL_MULT: 1.85,
    NITRO_NEAR_MISS_GAIN: 16,
    NITRO_ULTRA_MISS_GAIN: 26,
    BRAKE_DECEL: 88, // +12.8% over previous 78 km/h·s for firmer, natural high-speed braking

    // Monster & Cigarette Multiplier Bonus (gentle additive boost with anti-spam cap)
    VIBE_MULT_MONSTER_GAIN: 0.10,
    VIBE_MULT_SMOKE_GAIN: 0.10,
    VIBE_MULT_MAX_BONUS: 0.60,
    VIBE_MULT_MIN_SPEED: 25,
    VIBE_MULT_COOLDOWN: 4.5,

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
        label: 'Aksaray Dolmuşu',
        weight: 13,
        halfW: 1.04,
        halfL: 2.82,
        speedMin: 44,
        speedMax: 68,
        oncomingMin: 40,
        oncomingMax: 60,
        canLaneChange: true,
        colors: [0xf1f5f9, 0xe0f2fe, 0xf8fafc]
      },
      {
        id: 'doblo',
        label: 'Fiat Doblo',
        weight: 13,
        halfW: 0.96,
        halfL: 2.24,
        speedMin: 52,
        speedMax: 80,
        oncomingMin: 46,
        oncomingMax: 70,
        canLaneChange: true,
        colors: [0xf8fafc, 0x94a3b8, 0x475569, 0xdc2626, 0x1e3a8a]
      },
      {
        id: 'sahin',
        label: 'Tofaş Şahin',
        weight: 12,
        halfW: 0.92,
        halfL: 2.12,
        speedMin: 56,
        speedMax: 88,
        oncomingMin: 48,
        oncomingMax: 74,
        canLaneChange: true,
        colors: [0xf8fafc, 0x7f1d1d, 0x1e3a8a, 0xd6d3d1, 0x15803d]
      },
      {
        id: 'truck',
        label: 'Ağır Kamyon',
        weight: 12,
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

    // Selectable Player Vehicles (Unlockable with Cadde ₺ Cash or High Score)
    PLAYER_CARS: [
      {
        id: 'egea',
        name: 'Fiat Egea 1.6',
        badge: 'EGEA',
        clusterName: 'FIAT EGEA',
        clusterSub: '1.6 MULTIJET',
        cost: 0,
        unlockScore: 0,
        speedMult: 1.00,
        accelMult: 1.00,
        nitroMult: 1.00,
        steerMult: 1.00,
        enginePitch: 1.00,
        engineGrit: 0.16,
        engineCutoff: 1.00,
        desc: 'Dengeli ve akıcı Aksaray klasiği',
        stats: { speed: 78, accel: 76, handling: 82 }
      },
      {
        id: 'sahin',
        name: 'Tofaş Şahin 1.6S',
        badge: 'ŞAHİN',
        clusterName: 'TOFAŞ ŞAHİN',
        clusterSub: '1.6 S KARB.',
        cost: 1500,
        unlockScore: 6000,
        speedMult: 0.97,
        accelMult: 1.10,
        nitroMult: 1.12,
        steerMult: 1.12,
        enginePitch: 0.85,
        engineGrit: 0.34,
        engineCutoff: 0.92,
        desc: 'Kıvrak direksiyon, tok karbüratör sesi',
        stats: { speed: 74, accel: 85, handling: 92 }
      },
      {
        id: 'civic',
        name: 'Honda Civic RS',
        badge: 'CIVIC',
        clusterName: 'HONDA CIVIC',
        clusterSub: 'VTEC TURBO',
        cost: 3500,
        unlockScore: 16000,
        speedMult: 1.09,
        accelMult: 1.18,
        nitroMult: 1.16,
        steerMult: 1.08,
        enginePitch: 1.24,
        engineGrit: 0.24,
        engineCutoff: 1.18,
        desc: 'Yüksek devir VTEC sesi & agresif hızlanma',
        stats: { speed: 90, accel: 94, handling: 88 }
      },
      {
        id: 'passat',
        name: 'VW Passat 2.0 TSI',
        badge: 'PASSAT',
        clusterName: 'VW PASSAT',
        clusterSub: '2.0 TSI R-LINE',
        cost: 6000,
        unlockScore: 30000,
        speedMult: 1.16,
        accelMult: 1.14,
        nitroMult: 1.22,
        steerMult: 1.02,
        enginePitch: 0.78,
        engineGrit: 0.22,
        engineCutoff: 0.96,
        desc: 'Otoban kralı, derin motor & en yüksek son hız',
        stats: { speed: 98, accel: 90, handling: 84 }
      }
    ],

    PAINT_COLORS: [
      { id: 'red',   name: 'Ateş Kırmızısı', hex: 0xb01418, css: '#dc2626', cost: 0 },
      { id: 'white', name: 'İnci Beyazı',    hex: 0xeef2f6, css: '#f1f5f9', cost: 400 },
      { id: 'black', name: 'Gece Siyahı',    hex: 0x111827, css: '#111827', cost: 600 },
      { id: 'nardo', name: 'Nardo Gri',      hex: 0x64748b, css: '#64748b', cost: 750 },
      { id: 'blue',  name: 'Gece Mavisi',    hex: 0x1d4ed8, css: '#2563eb', cost: 900 },
      { id: 'gold',  name: 'Altın Bronz',    hex: 0xd97706, css: '#d97706', cost: 1200 }
    ],

    LED_COLORS: [
      { id: 'red',     name: 'Kırmızı',       hex: 0xff2d2d, css: '#ff2d2d', cost: 0 },
      { id: 'cyan',    name: 'Buz Mavisi',    hex: 0x38bdf8, css: '#38bdf8', cost: 300 },
      { id: 'purple',  name: 'Mor Neon',      hex: 0xc084fc, css: '#c084fc', cost: 400 },
      { id: 'emerald', name: 'Zümrüt Yeşil',  hex: 0x22c55e, css: '#22c55e', cost: 400 },
      { id: 'gold',    name: 'Altın Sarı',    hex: 0xfacc15, css: '#facc15', cost: 500 },
      { id: 'rgb',     name: 'Gökkuşağı RGB', hex: 0xff2d2d, css: 'linear-gradient(90deg,#ef4444,#eab308,#22c55e,#38bdf8,#a855f7)', cost: 950, animated: true }
    ],

    TESBIH_COLORS: [
      { id: 'amber',     name: 'Kehribar',       hex: 0xd9730b, emissive: 0x7c2d12, css: '#d9730b', cost: 0 },
      { id: 'onyx',      name: 'Oltu Siyahı',    hex: 0x18181b, emissive: 0x09090b, css: '#18181b', cost: 300 },
      { id: 'coral',     name: 'Mercan Kırmızı', hex: 0xdc2626, emissive: 0x7f1d1d, css: '#dc2626', cost: 400 },
      { id: 'turquoise', name: 'Firuze Mavi',    hex: 0x06b6d4, emissive: 0x155e75, css: '#06b6d4', cost: 500 },
      { id: 'gold',      name: 'Altın Kaplama',  hex: 0xfacc15, emissive: 0x854d0e, css: '#facc15', cost: 750 }
    ],

    RIM_STYLES: [
      { id: 'sport',  name: 'Standart Spor',  cost: 0 },
      { id: 'black',  name: 'Siyah Mat Jant', cost: 500 },
      { id: 'gold',   name: 'Altın BBS',      cost: 900 },
      { id: 'chrome', name: 'Krom Çok Kollu', cost: 1100 }
    ],

    POPBANG_COST: 1200,

    // 3-Tier Performance Upgrades (Stock 0 -> Tier 1 -> Tier 2 -> Tier 3)
    PERF_UPGRADES: {
      accel: {
        id: 'accel',
        storageKey: 'upgradeAccel',
        icon: '⚡',
        title: 'Hızlanma (Motor / Performans)',
        tiers: [
          { level: 0, name: 'Stok 1.6 Motor',        mult: 0.72, cost: 0,    preview: '%72 İvme' },
          { level: 1, name: 'Stage 1 Hava & Yazılım', mult: 0.86, cost: 600,  preview: '%86 İvme' },
          { level: 2, name: 'Büyük Turbo & Cooler',  mult: 1.00, cost: 1400, preview: '%100 İvme' },
          { level: 3, name: 'Stage 3 Yarış Motoru',  mult: 1.16, cost: 2800, preview: '%116 İvme' }
        ]
      },
      topSpeed: {
        id: 'topSpeed',
        storageKey: 'upgradeTopSpeed',
        icon: '🏁',
        title: 'Son Hız (Şanzıman / Yazılım)',
        tiers: [
          { level: 0, name: 'Stok Şanzıman',         mult: 0.75, cost: 0,    preview: '176 km/h' },
          { level: 1, name: 'Hız Limiti İptali',     mult: 0.88, cost: 600,  preview: '207 km/h' },
          { level: 2, name: 'Uzun 6 İleri Oran',     mult: 1.00, cost: 1400, preview: '235 km/h' },
          { level: 3, name: 'Stage 3 Otoban ECU',    mult: 1.13, cost: 2800, preview: '266 km/h' }
        ]
      }
    },

    // EDS Radar & Police Chase Tuning
    EDS_SPEED_LIMIT: 115,
    EDS_INTERVAL_METERS: 3000, // 3 km between EDS radar checks
    POLICE_CHASE_ESCAPE_DIST: 850, // meters needed to lose the police cruiser

    // Dynamic Mini-Missions Pool
    MISSIONS: [
      { id: 'near_miss',     icon: '✂️', title: '5 Yakın Makas Yap',          type: 'near_miss',     target: 5,   rewardScore: 1200, rewardCash: 260 },
      { id: 'high_speed',    icon: '🚀', title: '175+ km/h Hızda 5 sn Kal',   type: 'high_speed',    target: 5,   rewardScore: 1400, rewardCash: 300 },
      { id: 'wrong_way',     icon: '⚡', title: 'Ters Şeritte 350m Git',      type: 'wrong_way',     target: 350, rewardScore: 1600, rewardCash: 360 },
      { id: 'high_beam',     icon: '💡', title: '2 Araca Selektörle Yol Aç',  type: 'high_beam',     target: 2,   rewardScore: 1000, rewardCash: 220 },
      { id: 'nitro_dist',    icon: '🔥', title: 'Nitro ile 300m Uç',          type: 'nitro_dist',    target: 300, rewardScore: 1300, rewardCash: 280 },
      { id: 'police_escape', icon: '🚨', title: 'Polis Takibini Atlat',       type: 'police_escape', target: 1,   rewardScore: 2200, rewardCash: 500 }
    ],

    // Achievements / Badges
    ACHIEVEMENTS: [
      { id: 'jilet_makasci',    icon: '✂️', name: 'Jilet Makasçı',     desc: 'Tek seride x5 makas kombosuna ulaş',          rewardCash: 300 },
      { id: 'ters_serit_delisi',icon: '⚡', name: 'Ters Şerit Delisi', desc: 'Tek seferde ters şeritte 500m sür',            rewardCash: 400 },
      { id: 'radar_avcisi',     icon: '📸', name: 'Radar Avcısı',      desc: 'EDS radarına 160+ km/h hızla yakalan',        rewardCash: 350 },
      { id: 'polis_atlatan',    icon: '🚨', name: 'Polis Atlatan',     desc: 'Çakarlı trafik polisinden kaçıp kurtul',      rewardCash: 500 },
      { id: 'aksaray_krali',    icon: '👑', name: 'Aksaray Kralı',     desc: 'Tek turda 30.000 puana ulaş',                  rewardCash: 800 },
      { id: 'modifiyeci',       icon: '🔧', name: 'Cadde Modifiyeci',  desc: 'Garajdan araç veya parça özelleştir',         rewardCash: 200 },
      { id: 'dj_kaset',         icon: '📼', name: 'DJ Kaset',          desc: 'Kendi MP3 parçanı teybe takıp çal',           rewardCash: 250 },
      { id: 'kiskanclik_krizi', icon: '😡', name: 'Kıskançlık Krizi',  desc: 'Kaldırımdakilere laf atıp trip ye',           rewardCash: 200 },
      { id: 'roket_200',        icon: '🚀', name: '200+ Roket',        desc: '200 km/h hız sınırını aş',                    rewardCash: 350 },
      { id: 'gorev_ustasi',     icon: '🎯', name: 'Görev Ustası',      desc: 'Toplam 3 dinamik görev tamamla',              rewardCash: 450 }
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
      'Siyah elbise giydim senin baktığın yere bak! 😤💅',
      'İndir beni şurada taksiye bineceğim! 🤬🚕',
      'Kaldırımdakilere ıslık çalmak ha?! Evde görüşürüz! 😡⚡',
      'YUH SANA! Gözün dışarıda kalmasın önüne bak! 🤬🔥'
    ],

    GF_GREET_LINES: [
      'Selam aşkım, harika sürüyorsun! 😍❤️',
      'Yanında yolculuk etmek dünyanın en güzel şeyi 🥰✨',
      'Bu siyah elbisem yakışmış mı aşkım? 💃❤️',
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
      'Selfie çekelim mi? Siyah elbisemle harika çıktım 📸💅',
      'Aksaray Kahvecisi\'nden buzlu latte alsak mı? ☕💕',
      'Bu Egea\'nın içi de baya konforluymuş aşkım 😍🚗',
      'Saçlarım güzel duruyor mu, rüzgardan bozulmasın 💁‍♀️✨',
      'Aşkım akşam nereye gidiyoruz, planın ne? 😉🌙',
      'Yan aynadan arkaya bak, herkes bize bakıyor 😎🔥',
      'Biraz daha cadde turu atalım mı, keyfim yerinde 🎶❤️'
    ],

    GF_RADAR_REACT: [
      'EYVAH!! EDS flaş patladı ceza yedik aşkım! 📸😱',
      'Ben sana 115\'i geçme demiştim, radar çekti bizi! 📸😅',
      'Aşkım gülümse, EDS güzel yakaladı! 😂📸'
    ],

    GF_POLICE_START: [
      'AŞKIM ARKADA ÇAKAR VAR! POLİS PEŞİMİZDE! 🚨😱',
      'EYVAH TRAFİK POLİSİ SİREN AÇTI, BAS GAZA! 🚨🔥',
      'Aynaya bak aşkım mavi-kırmızı yanıyor, kaçalım! 😱🚨'
    ],

    GF_POLICE_ESCAPE: [
      'OH BE! Polisi atlattık aşkım kalbim duruyordu! 😮‍💨❤️',
      'Efsane kaçtık, kimse yetişemez bize! 🔥🏆',
      'Aşkım tozunu yutturdun polislere! 😎💨'
    ],

    GF_WRONGWAY_REACT: [
      'AŞKIM TERS ŞERİTTESİN KARŞIDAN GELİYORLAR! 😱⚡',
      'Ters şeritte makas mı atılır delirdin mi aşkım?! 😨🔥',
      'Kalbim ağzımda! Çabuk sağ şeride geç aşkım! 💓😱'
    ],

    GF_MISSION_REACT: [
      'Görevi kaptık aşkım, harikasın! 🎯❤️',
      'İşte bu! Aksaray caddesi senden sorulur! 🏆✨'
    ]
  };

  CC.MathUtil = MathUtil;
  CC.CONFIG = CONFIG;
})(window.CaddeCity = window.CaddeCity || {});
