(function (CC) {
  'use strict';

  const STORAGE_KEY = 'caddeCity_egea_v2';

  function getTodayKey() {
    // Turkey UTC+3 daily date bucket so local & online daily leaderboards align
    const trMs = Date.now() + 3 * 3600 * 1000;
    return new Date(trMs).toISOString().slice(0, 10);
  }

  const DEFAULTS = {
    highScore: 0,
    bestCombo: 0,
    bestNearMisses: 0,
    bestSpeed: 0,
    masterVol: 75,
    tapeVol: 85,
    muted: false,
    camViewMode: 'ideal',
    gameMode: 'overtake', // 'overtake' | 'freeroam'
    weatherMode: 'sunny',
    manualMode: false,
    mouseLook: true,
    graphicsQuality: 'auto', // 'auto' | 'low' | 'high'
    nickname: '',
    spotifyUri: '',
    localLeaderboard: [],
    localDailyLeaderboard: { date: '', entries: [] },
    localStockLeaderboard: [],
    localDailyStockLeaderboard: { date: '', entries: [] },
    // Garage, Economy & Customization
    cash: 500,
    carModel: 'egea',
    ownedCars: ['egea'],
    paintColor: 'red',
    ownedPaints: ['red'],
    ledColor: 'red',
    ownedLeds: ['none', 'red'],
    underglowColor: 'none',
    ownedUnderglows: ['none'],
    tesbihColor: 'amber',
    ownedTesbihs: ['amber'],
    mirrorOrnament: 'none',
    ownedMirrorOrnaments: ['none'],
    needleStyle: 'standard',
    ownedNeedles: ['standard'],
    rimStyle: 'sport',
    ownedRims: ['sport'],
    popBangOwned: false,
    popBangEnabled: false,
    xenonOwned: false,
    xenonEnabled: false,
    plateText: '68 AKS 068',
    // 5 Performance Categories × 3 Tiers (0 = Stock, 1..3 = Upgraded) + Temporary Stock Mode Toggle
    upgradeAccel: 0,
    upgradeTopSpeed: 0,
    upgradeLed: 0,
    upgradeHandling: 0,
    upgradeNitro: 0,
    stockTestMode: false,
    // 3-Slot Street Missions & Progression
    activeMissions: [],
    achievements: [],
    totalMissionsDone: 0,
    totalPoliceEscapes: 0,
    totalRadarsTriggered: 0
  };

  function cloneDefaults() {
    return Object.assign({}, DEFAULTS, {
      localLeaderboard: [],
      localDailyLeaderboard: { date: getTodayKey(), entries: [] },
      localStockLeaderboard: [],
      localDailyStockLeaderboard: { date: getTodayKey(), entries: [] },
      ownedCars: ['egea'],
      ownedPaints: ['red'],
      ownedLeds: ['none', 'red'],
      ownedUnderglows: ['none'],
      ownedTesbihs: ['amber'],
      ownedMirrorOrnaments: ['none'],
      ownedNeedles: ['standard'],
      ownedRims: ['sport'],
      activeMissions: [],
      achievements: []
    });
  }

  const VALID_STAGES = ['STOK', 'STG 1', 'STG 2', 'STG 3'];
  function sanitizeStage(raw) {
    if (typeof raw !== 'string') return '';
    const s = raw.trim().toUpperCase();
    return VALID_STAGES.includes(s) ? s : '';
  }

  const PLATE_REGEX = /^68 [A-Z0-9]{1,3} [A-Z0-9]{1,3}$/;
  const TR_CHAR_MAP = {
    'Ç': 'C', 'ç': 'C', 'Ğ': 'G', 'ğ': 'G',
    'İ': 'I', 'I': 'I', 'ı': 'I',
    'Ö': 'O', 'ö': 'O', 'Ş': 'S', 'ş': 'S', 'Ü': 'U', 'ü': 'U'
  };

  function sanitizePlate(raw) {
    if (typeof raw !== 'string') return '';
    const clean = raw
      .replace(/[ÇçĞğİIıÖöŞşÜü]/g, ch => TR_CHAR_MAP[ch] || ch)
      .toUpperCase()
      .replace(/[^A-Z0-9 ]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return PLATE_REGEX.test(clean) ? clean : '';
  }

  function sanitizeLbArray(arr) {
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(item => item && typeof item.nickname === 'string' && Number.isFinite(Number(item.score)) && Number(item.score) > 0)
      .map(item => ({
        nickname: item.nickname.slice(0, 15),
        score: Math.floor(Number(item.score)),
        plate: sanitizePlate(typeof item.plate === 'string' ? item.plate : ''),
        stage: sanitizeStage(typeof item.stage === 'string' ? item.stage : '')
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 15);
  }

  class StorageManager {
    constructor() {
      this.data = cloneDefaults();
      this.load();
    }

    load() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const stringArrays = [
            'ownedCars', 'ownedPaints', 'ownedLeds', 'ownedUnderglows',
            'ownedTesbihs', 'ownedMirrorOrnaments', 'ownedNeedles', 'ownedRims', 'achievements'
          ];
          const today = getTodayKey();
          for (const k of Object.keys(DEFAULTS)) {
            if (k === 'localLeaderboard' || k === 'localStockLeaderboard') {
              this.data[k] = sanitizeLbArray(parsed[k]);
            } else if (k === 'localDailyLeaderboard' || k === 'localDailyStockLeaderboard') {
              if (parsed[k] && parsed[k].date === today) {
                this.data[k] = {
                  date: today,
                  entries: sanitizeLbArray(parsed[k].entries)
                };
              } else {
                this.data[k] = { date: today, entries: [] };
              }
            } else if (k === 'activeMissions') {
              if (Array.isArray(parsed.activeMissions)) {
                this.data.activeMissions = parsed.activeMissions
                  .filter(m => m && typeof m.id === 'string')
                  .slice(0, 3)
                  .map(m => ({ id: m.id, progress: Math.max(0, Number(m.progress) || 0), done: !!m.done }));
              }
            } else if (stringArrays.includes(k)) {
              if (Array.isArray(parsed[k])) {
                const clean = parsed[k].filter(x => typeof x === 'string');
                if (clean.length > 0 || k === 'achievements') {
                  this.data[k] = Array.from(new Set(clean));
                }
              }
            } else if (parsed[k] !== undefined && typeof parsed[k] === typeof DEFAULTS[k]) {
              this.data[k] = parsed[k];
            }
          }
          // Guarantee default items are always owned (Fiat Egea only)
          this.data.carModel = 'egea';
          this.data.ownedCars = ['egea'];
          if (!this.data.ownedPaints.includes('red')) this.data.ownedPaints.unshift('red');
          if (!this.data.ownedLeds.includes('red')) this.data.ownedLeds.unshift('red');
          if (!this.data.ownedLeds.includes('none')) this.data.ownedLeds.unshift('none');
          if (!this.data.ownedUnderglows.includes('none')) this.data.ownedUnderglows.unshift('none');
          if (!this.data.ownedTesbihs.includes('amber')) this.data.ownedTesbihs.unshift('amber');
          if (!this.data.ownedMirrorOrnaments.includes('none')) this.data.ownedMirrorOrnaments.unshift('none');
          if (!this.data.ownedNeedles.includes('standard')) this.data.ownedNeedles.unshift('standard');
          if (!this.data.ownedRims.includes('sport')) this.data.ownedRims.unshift('sport');
          if (!Number.isFinite(this.data.cash) || this.data.cash < 0) this.data.cash = 0;

          const clamp3 = v => Math.max(0, Math.min(3, Math.floor(Number(v) || 0)));
          this.data.upgradeAccel = clamp3(this.data.upgradeAccel);
          this.data.upgradeTopSpeed = clamp3(this.data.upgradeTopSpeed);
          this.data.upgradeLed = clamp3(this.data.upgradeLed);
          this.data.upgradeHandling = clamp3(this.data.upgradeHandling);
          this.data.upgradeNitro = clamp3(this.data.upgradeNitro);
          // Backwards-compatible migration: legacy Xenon owners start at LED/Zenon Tier 1!
          if (this.data.xenonOwned && this.data.upgradeLed === 0) {
            this.data.upgradeLed = 1;
          }
          this.data.stockTestMode = !!this.data.stockTestMode;
          if (typeof parsed.plateText === 'string') {
            this.data.plateText = parsed.plateText.trim() === '' ? '' : (sanitizePlate(parsed.plateText) || '68 AKS 068');
          }
        }
      } catch (e) {
        // localStorage unavailable (private browsing / sandboxed file)
      }
    }

    save() {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      } catch (e) {
        // ignore quota/security errors
      }
    }

    get(key) {
      return this.data[key];
    }

    set(key, val) {
      this.data[key] = val;
      this.save();
    }

    addCash(amount) {
      const add = Math.floor(Number(amount) || 0);
      if (add === 0) return this.data.cash;
      this.data.cash = Math.max(0, Math.floor((this.data.cash || 0) + add));
      this.save();
      return this.data.cash;
    }

    spendCash(amount) {
      const cost = Math.max(0, Math.floor(Number(amount) || 0));
      if ((this.data.cash || 0) < cost) return false;
      this.data.cash = Math.floor(this.data.cash - cost);
      this.save();
      return true;
    }

    hasAchievement(id) {
      return Array.isArray(this.data.achievements) && this.data.achievements.includes(id);
    }

    unlockAchievement(id) {
      if (!id || this.hasAchievement(id)) return false;
      this.data.achievements.push(id);
      this.save();
      return true;
    }

    addOwnedItem(listKey, itemId) {
      if (!Array.isArray(this.data[listKey])) this.data[listKey] = [];
      if (!this.data[listKey].includes(itemId)) {
        this.data[listKey].push(itemId);
        this.save();
      }
    }

    getGarageConfig() {
      const clamp3 = v => Math.max(0, Math.min(3, Math.floor(Number(v) || 0)));
      const stockTest = !!this.data.stockTestMode;
      const upgradeAccel = clamp3(this.data.upgradeAccel);
      const upgradeTopSpeed = clamp3(this.data.upgradeTopSpeed);
      const upgradeLed = clamp3(this.data.upgradeLed);
      const upgradeHandling = clamp3(this.data.upgradeHandling);
      const upgradeNitro = clamp3(this.data.upgradeNitro);
      const effectiveLed = stockTest ? 0 : upgradeLed;
      return {
        carModel: 'egea',
        paintColor: this.data.paintColor || 'red',
        ledColor: this.data.ledColor || 'red',
        underglowColor: this.data.underglowColor || 'none',
        tesbihColor: this.data.tesbihColor || 'amber',
        mirrorOrnament: this.data.mirrorOrnament || 'none',
        needleStyle: this.data.needleStyle || 'standard',
        rimStyle: this.data.rimStyle || 'sport',
        popBangEnabled: !!(this.data.popBangOwned && this.data.popBangEnabled),
        xenonEnabled: effectiveLed >= 1 || (!stockTest && !!(this.data.xenonOwned && this.data.xenonEnabled)),
        effectiveLedLevel: effectiveLed,
        plateText: this.data.plateText || '68 AKS 068',
        upgradeAccel,
        upgradeTopSpeed,
        upgradeLed,
        upgradeHandling,
        upgradeNitro,
        stockTestMode: stockTest
      };
    }

    // Mirrors Redis `ZADD leaderboard GT score nickname` + `leaderboard:plates` + `leaderboard:stages` + `leaderboard:stock`
    saveLocalScore(nickname, rawScore, rawPlate = '', rawStage = '') {
      const nick = String(nickname || '').trim().slice(0, 15);
      const score = Math.floor(Number(rawScore) || 0);
      const plate = sanitizePlate(rawPlate || this.data.plateText || '');
      const stage = sanitizeStage(rawStage || '');
      if (nick.length < 2 || score <= 0) return false;

      const upsert = (list, forcedStage) => {
        const existing = list.find(e => e.nickname === nick);
        let changed = false;
        if (existing) {
          if (score > existing.score) {
            existing.score = score;
            if (forcedStage || stage) existing.stage = forcedStage || stage;
            changed = true;
          }
          if (plate && existing.plate !== plate) { existing.plate = plate; changed = true; }
        } else {
          list.push({ nickname: nick, score, plate, stage: forcedStage || stage });
          changed = true;
        }
        list.sort((a, b) => b.score - a.score);
        return { list: list.slice(0, 15), changed };
      };

      const allRes = upsert(Array.isArray(this.data.localLeaderboard) ? this.data.localLeaderboard : [], '');
      this.data.localLeaderboard = allRes.list;

      const today = getTodayKey();
      if (!this.data.localDailyLeaderboard || this.data.localDailyLeaderboard.date !== today) {
        this.data.localDailyLeaderboard = { date: today, entries: [] };
      }
      const dailyRes = upsert(this.data.localDailyLeaderboard.entries, '');
      this.data.localDailyLeaderboard.entries = dailyRes.list;

      let stockChanged = false;
      if (stage === 'STOK') {
        const sAll = upsert(Array.isArray(this.data.localStockLeaderboard) ? this.data.localStockLeaderboard : [], 'STOK');
        this.data.localStockLeaderboard = sAll.list;
        if (!this.data.localDailyStockLeaderboard || this.data.localDailyStockLeaderboard.date !== today) {
          this.data.localDailyStockLeaderboard = { date: today, entries: [] };
        }
        const sDaily = upsert(this.data.localDailyStockLeaderboard.entries, 'STOK');
        this.data.localDailyStockLeaderboard.entries = sDaily.list;
        stockChanged = sAll.changed || sDaily.changed;
      }

      this.save();
      return allRes.changed || dailyRes.changed || stockChanged;
    }

    updateLocalPlate(nickname, rawPlate) {
      const nick = String(nickname || '').trim().slice(0, 15);
      if (nick.length < 2) return false;
      const plate = sanitizePlate(rawPlate || '');
      let changed = false;
      const applyTo = (list) => {
        if (!Array.isArray(list)) return;
        list.forEach(e => {
          if (e && e.nickname === nick && e.plate !== plate) {
            e.plate = plate;
            changed = true;
          }
        });
      };
      applyTo(this.data.localLeaderboard);
      applyTo(this.data.localStockLeaderboard);
      if (this.data.localDailyLeaderboard) applyTo(this.data.localDailyLeaderboard.entries);
      if (this.data.localDailyStockLeaderboard) applyTo(this.data.localDailyStockLeaderboard.entries);
      if (changed) this.save();
      return changed;
    }

    getLocalLeaderboard(limit = 10, scope = 'all', mode = 'all') {
      const isStock = mode === 'stock';
      let list;
      const today = getTodayKey();
      if (scope === 'daily') {
        const key = isStock ? 'localDailyStockLeaderboard' : 'localDailyLeaderboard';
        if (!this.data[key] || this.data[key].date !== today) {
          this.data[key] = { date: today, entries: [] };
        }
        list = this.data[key].entries.slice();
      } else if (isStock) {
        list = Array.isArray(this.data.localStockLeaderboard) ? this.data.localStockLeaderboard.slice() : [];
      } else {
        list = Array.isArray(this.data.localLeaderboard) ? this.data.localLeaderboard.slice() : [];
        if (list.length === 0 && this.data.highScore > 0 && this.data.nickname && this.data.nickname.length >= 2) {
          list.push({
            nickname: this.data.nickname,
            score: Math.floor(this.data.highScore),
            plate: sanitizePlate(this.data.plateText || ''),
            stage: ''
          });
        }
      }
      list.sort((a, b) => b.score - a.score);
      return list.slice(0, limit).map((item, idx) => ({
        rank: idx + 1,
        nickname: item.nickname,
        score: Math.floor(item.score),
        plate: sanitizePlate(item.plate || ''),
        stage: isStock ? 'STOK' : sanitizeStage(item.stage || '')
      }));
    }

    recordRun(stats) {
      let isNewRecord = false;
      const score = Math.floor(stats.score || 0);
      if (score > this.data.highScore) {
        this.data.highScore = score;
        isNewRecord = true;
      }
      if ((stats.maxCombo || 0) > this.data.bestCombo) {
        this.data.bestCombo = stats.maxCombo;
      }
      if ((stats.nearMisses || 0) > this.data.bestNearMisses) {
        this.data.bestNearMisses = stats.nearMisses;
      }
      const maxSpd = Math.round(stats.maxSpeed || 0);
      if (maxSpd > this.data.bestSpeed) {
        this.data.bestSpeed = maxSpd;
      }
      this.save();
      return isNewRecord;
    }
  }

  StorageManager.getTodayKey = getTodayKey;
  CC.StorageManager = StorageManager;
})(window.CaddeCity = window.CaddeCity || {});
