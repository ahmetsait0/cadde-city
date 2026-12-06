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

    // Temporary +0.5x Action Buffs (Compliment/Caress: 5s | Monster & Cigarette: 10s — independent timers, zero extra cooldown)
    ACTION_BUFF_DURATION: 5.0,
    CONSUMABLE_BUFF_DURATION: 10.0,
    ACTION_BUFF_BONUS: 0.5,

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
        oncomingMin: 38,
        oncomingMax: 56,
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
        oncomingMin: 40,
        oncomingMax: 58,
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
        oncomingMin: 44,
        oncomingMax: 64,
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
        oncomingMin: 34,
        oncomingMax: 48,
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
        oncomingMin: 36,
        oncomingMax: 52,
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
        oncomingMin: 38,
        oncomingMax: 54,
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
        oncomingMin: 30,
        oncomingMax: 44,
        canLaneChange: false,
        colors: [0xdc2626, 0x2563eb, 0x0f766e, 0xd97706, 0x475569]
      },
      {
        id: 'undercover',
        label: 'Sivil Polis',
        weight: 0, // 1M+ E-90 endgame only (explicitly scheduled by Traffic Director)
        halfW: 0.94,
        halfL: 2.18,
        speedMin: 70,
        speedMax: 94,
        oncomingMin: 46,
        oncomingMax: 60,
        canLaneChange: false,
        colors: [0x090d16, 0x111827, 0x0f172a]
      },
      {
        id: 'long_tir',
        label: 'Uzun Şehirlerarası TIR',
        weight: 0, // 1M+ E-90 endgame only (2.75x sedan length: 12.0m, outer lanes only)
        halfW: 1.18,
        halfL: 6.00,
        speedMin: 38,
        speedMax: 54,
        oncomingMin: 34,
        oncomingMax: 46,
        canLaneChange: false,
        colors: [0x1e293b, 0xb91c1c, 0x1d4ed8, 0x0f766e, 0xe2e8f0]
      }
    ],

    // Player Vehicle (Fiat Egea 1.6)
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
      }
    ],

    PAINT_COLORS: [
      { id: 'red',   name: 'Kırmızı',     hex: 0xb01418, css: '#dc2626', cost: 0 },
      { id: 'white', name: 'Beyaz',       hex: 0xeef2f6, css: '#f1f5f9', cost: 350 },
      { id: 'nardo', name: 'Füme',        hex: 0x525d6d, css: '#64748b', cost: 500 },
      { id: 'black', name: 'Siyah',       hex: 0x111827, css: '#111827', cost: 550 },
      { id: 'blue',  name: 'Gece Mavisi', hex: 0x1d4ed8, css: '#2563eb', cost: 750 },
      { id: 'gold',  name: 'Altın Bronz', hex: 0xd97706, css: '#d97706', cost: 950 }
    ],

    LED_COLORS: [
      { id: 'none',    name: 'Kapalı',        hex: 0x000000, css: '#1e293b', cost: 0 },
      { id: 'red',     name: 'Kırmızı',       hex: 0xff2d2d, css: '#ff2d2d', cost: 0 },
      { id: 'cyan',    name: 'Buz Mavisi',    hex: 0x38bdf8, css: '#38bdf8', cost: 300 },
      { id: 'purple',  name: 'Mor',           hex: 0xc084fc, css: '#c084fc', cost: 400 },
      { id: 'emerald', name: 'Zümrüt Yeşil',  hex: 0x22c55e, css: '#22c55e', cost: 400 },
      { id: 'gold',    name: 'Altın Sarı',    hex: 0xfacc15, css: '#facc15', cost: 500 },
      { id: 'rgb',     name: 'Gökkuşağı RGB', hex: 0xff2d2d, css: 'linear-gradient(90deg,#ef4444,#eab308,#22c55e,#38bdf8,#a855f7)', cost: 850, animated: true }
    ],

    MIRROR_ORNAMENTS: [
      { id: 'none',   name: 'Yok',              css: '#1e293b', cost: 0 },
      { id: 'tesbih', name: 'Tesbih',           css: '#d9730b', cost: 300 },
      { id: 'nazar',  name: 'Nazar Boncuğu',    css: 'radial-gradient(circle,#0f172a 18%,#38bdf8 34%,#f8fafc 54%,#1d4ed8 72%)', cost: 450 },
      { id: 'pine',   name: 'Sarı Çam Kokusu',  css: '#eab308', cost: 350 }
    ],

    NEEDLE_STYLES: [
      { id: 'standard',  name: 'Standart Beyaz', css: '#e2e8f0', cost: 0 },
      { id: 'sport_red', name: 'Spor Kırmızı',   css: '#ff2222', cost: 400 }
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
    XENON_COST: 950,

    // Underglow Neon LED Strips under the car
    UNDERGLOW_COLORS: [
      { id: 'none',   name: 'Kapalı',        hex: 0x000000, css: '#1e293b', cost: 0 },
      { id: 'cyan',   name: 'Buz Mavisi',    hex: 0x38bdf8, css: '#38bdf8', cost: 550 },
      { id: 'red',    name: 'Ateş Kırmızısı',hex: 0xef4444, css: '#ef4444', cost: 600 },
      { id: 'purple', name: 'Mor Neon',      hex: 0xa855f7, css: '#a855f7', cost: 650 },
      { id: 'green',  name: 'Neon Yeşil',    hex: 0x22c55e, css: '#22c55e', cost: 650 },
      { id: 'gold',   name: 'Kehribar Sarı', hex: 0xfacc15, css: '#facc15', cost: 700 },
      { id: 'white',  name: 'Kristal Beyaz', hex: 0xf8fafc, css: '#f8fafc', cost: 750 },
      { id: 'rgb',    name: 'Gökkuşağı RGB', hex: 0x38bdf8, css: 'linear-gradient(90deg,#ef4444,#eab308,#22c55e,#38bdf8,#a855f7)', cost: 1150, animated: true }
    ],

    VALID_STAGES: ['STOK', 'STG 1', 'STG 2', 'STG 3'],

    // 5 Performance Categories × 3 Tiers (0 = Stock -> 1 -> 2 -> 3, First-3-Minutes Fair Pricing Curve)
    PERF_UPGRADE_ORDER: ['accel', 'topSpeed', 'led', 'handling', 'nitro'],
    PERF_UPGRADES: {
      accel: {
        id: 'accel',
        storageKey: 'upgradeAccel',
        icon: '⚡',
        title: 'Hızlanma (Motor)',
        tiers: [
          { level: 0, name: 'Stok 1.6 Motor',         mult: 0.72, cost: 0,    preview: '%72 İvme' },
          { level: 1, name: 'Stage 1 Hava & Yazılım', mult: 0.86, cost: 500,  preview: '%86 İvme' },
          { level: 2, name: 'Büyük Turbo & Cooler',   mult: 1.00, cost: 1400, preview: '%100 İvme' },
          { level: 3, name: 'Stage 3 Yarış Motoru',   mult: 1.16, cost: 3200, preview: '%116 İvme' }
        ]
      },
      topSpeed: {
        id: 'topSpeed',
        storageKey: 'upgradeTopSpeed',
        icon: '🏁',
        title: 'Son Hız (Şanzıman)',
        tiers: [
          { level: 0, name: 'Stok Şanzıman',          mult: 0.75, cost: 0,    preview: '176 km/h' },
          { level: 1, name: 'Hız Limiti İptali',      mult: 0.88, cost: 550,  preview: '207 km/h' },
          { level: 2, name: 'Uzun 6 İleri Oran',      mult: 1.00, cost: 1500, preview: '235 km/h' },
          { level: 3, name: 'Stage 3 Otoban ECU',     mult: 1.13, cost: 3500, preview: '266 km/h' }
        ]
      },
      led: {
        id: 'led',
        storageKey: 'upgradeLed',
        icon: '💡',
        title: 'Şimşek LED / Zenon',
        tiers: [
          { level: 0, name: 'Halojen Standart',       range: 58, yieldDelay: 0.58, latRate: 2.55, persuadeChance: 0.00, glowMult: 1.00, colorHex: 0xffe49e, cost: 0,    preview: '58m / 0.58s' },
          { level: 1, name: 'Beyaz LED Şimşek',       range: 68, yieldDelay: 0.50, latRate: 2.75, persuadeChance: 0.15, glowMult: 1.25, colorHex: 0xf0f9ff, cost: 450,  preview: '68m / 0.50s • +%15 İkna' },
          { level: 2, name: '6000K Zenon Kiti',       range: 78, yieldDelay: 0.42, latRate: 2.95, persuadeChance: 0.28, glowMult: 1.50, colorHex: 0xe0f2fe, cost: 1250, preview: '78m / 0.42s • +%28 İkna' },
          { level: 3, name: 'Şimşek Bi-LED Pro',      range: 88, yieldDelay: 0.35, latRate: 3.15, persuadeChance: 0.40, glowMult: 1.85, colorHex: 0xcffafe, cost: 2800, preview: '88m / 0.35s • +%40 İkna' }
        ]
      },
      handling: {
        id: 'handling',
        storageKey: 'upgradeHandling',
        icon: '🛞',
        title: 'Fren & Coilover (Yol Tutuş)',
        tiers: [
          { level: 0, name: 'Stok Süspansiyon',       brakeMult: 1.00, steerMult: 1.00, cost: 0,    preview: '%100 Fren / %100 Makas' },
          { level: 1, name: 'Spor Balata & Yay',      brakeMult: 1.14, steerMult: 1.10, cost: 450,  preview: '%114 Fren / %110 Makas' },
          { level: 2, name: 'Yarış Disk & Coilover',  brakeMult: 1.28, steerMult: 1.20, cost: 1300, preview: '%128 Fren / %120 Makas' },
          { level: 3, name: 'Brembo & Pro Coilover',  brakeMult: 1.42, steerMult: 1.32, cost: 2900, preview: '%142 Fren / %132 Makas' }
        ]
      },
      nitro: {
        id: 'nitro',
        storageKey: 'upgradeNitro',
        icon: '🔥',
        title: 'Nitro / Turbo Kiti',
        tiers: [
          { level: 0, name: 'Stok Nitro Tüpü',        regenMult: 1.00, drainMult: 1.000, cost: 0,    preview: '%100 Dolum / %100 Süre' },
          { level: 1, name: 'Hızlı Dolum Valfi',      regenMult: 1.20, drainMult: 0.850, cost: 500,  preview: '%120 Dolum / %118 Süre' },
          { level: 2, name: 'Çift Enjektör Kiti',     regenMult: 1.45, drainMult: 0.725, cost: 1400, preview: '%145 Dolum / %138 Süre' },
          { level: 3, name: 'Stage 3 Turbo-NOS',      regenMult: 1.75, drainMult: 0.625, cost: 3100, preview: '%175 Dolum / %160 Süre' }
        ]
      }
    },

    // EDS Radar & Police Chase Tuning
    EDS_SPEED_LIMIT: 115,
    EDS_INTERVAL_METERS: 3000, // 3 km between EDS radar checks
    POLICE_CHASE_ESCAPE_DIST: 850, // meters needed to lose the police cruiser

    // Mini Street Missions Pool (3 active missions per run; shown in Start & Pause, toast-only during driving)
    MISSIONS: [
      { id: 'high_beam_4',      icon: '💡', title: 'Tek turda 4 araca selektörle yol verdir', type: 'high_beam',      target: 4,    unit: '',  rewardScore: 800,  rewardCash: 250 },
      { id: 'triple_buff',      icon: '🔥', title: 'Monster + Sigara + İltifat aynı anda aç', type: 'triple_buff',    target: 1,    unit: '',  rewardScore: 1000, rewardCash: 350 },
      { id: 'fast_near_miss_5', icon: '✂️', title: '140 km/s üstünde 5 yakın geçiş yap',      type: 'fast_near_miss', target: 5,    unit: '',  rewardScore: 900,  rewardCash: 300 },
      { id: 'clean_dist_1500',  icon: '🛡️', title: 'Çarpmadan 1.5 km ilerle',                 type: 'clean_dist',     target: 1500, unit: 'm', rewardScore: 850,  rewardCash: 250 },
      { id: 'nitro_use_3',      icon: '⚡', title: 'Tek turda 3 kez nitro kullan',            type: 'nitro_use',      target: 3,    unit: '',  rewardScore: 700,  rewardCash: 200 },
      { id: 'police_escape_1',  icon: '🚨', title: 'Polis takibinden yakalanmadan kurtul',    type: 'police_escape',  target: 1,    unit: '',  rewardScore: 1200, rewardCash: 400 }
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
      { id: 'romantik_sofor',   icon: '💖', name: 'Romantik Şoför',    desc: 'Yan koltuğa iltifat edip gönlünü kazan',      rewardCash: 200 },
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

    COMPLIMENT_LINES: [
      'Bugün her zamankinden de güzelsin aşkım 💖',
      'Yanımda sen olunca bu yollar hiç bitmesin ✨',
      'Bu elbise sana fena yakışmış sevgilim 😍',
      'Aksaray\'ın en güzel manzarası yanımda ❤️'
    ],

    GF_COMPLIMENT_REACT: [
      'Ayy aşkım şımartıyorsun beni ya! 🥰💖',
      'Utandırdın beni, gözün yolda olsun yakışıklı! 😊❤️',
      'Senin yanında kendimi prenses gibi hissediyorum ✨💕',
      'Hımm çok tatlısın, akşam kahveler benden! 😘☕',
      'Kalbim hızlandı aşkım, harika sürüyorsun! 💓😍',
      'Böyle iltifat edersen arabadan inmem bak! 🥰🔥'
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

  // Shared Stage Calculator (0 = STOK, 1-5 = STG 1, 6-10 = STG 2, 11-15 = STG 3; stockTestMode forces STOK)
  function computeStageInfo(gCfg) {
    const clampTier = (v) => Math.max(0, Math.min(3, Math.floor(Number(v) || 0)));
    const ownedTotal =
      clampTier(gCfg && gCfg.upgradeAccel) +
      clampTier(gCfg && gCfg.upgradeTopSpeed) +
      clampTier(gCfg && gCfg.upgradeLed) +
      clampTier(gCfg && gCfg.upgradeHandling) +
      clampTier(gCfg && gCfg.upgradeNitro);
    const stockTest = !!(gCfg && gCfg.stockTestMode);
    const activeTotal = stockTest ? 0 : ownedTotal;

    const toMeta = (tot) => {
      if (tot <= 0) return { label: 'STOK', num: 0, cls: 'stage-stok' };
      if (tot <= 5) return { label: 'STG 1', num: 1, cls: 'stage-1' };
      if (tot <= 10) return { label: 'STG 2', num: 2, cls: 'stage-2' };
      return { label: 'STG 3', num: 3, cls: 'stage-3' };
    };
    const act = toMeta(activeTotal);
    const own = toMeta(ownedTotal);
    return {
      stage: act.label,
      stageNum: act.num,
      stageClass: act.cls,
      activeTotal,
      ownedTotal,
      ownedStage: own.label,
      ownedStageNum: own.num,
      stockTestMode: stockTest
    };
  }

  CC.MathUtil = MathUtil;
  CC.CONFIG = CONFIG;
  CC.computeStageInfo = computeStageInfo;
})(window.CaddeCity = window.CaddeCity || {});
