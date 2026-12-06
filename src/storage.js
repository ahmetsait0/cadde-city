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
    // Garage, Economy & Customization
    cash: 500,
    carModel: 'egea',
    ownedCars: ['egea'],
    paintColor: 'red',
    ownedPaints: ['red'],
    ledColor: 'red',
    ownedLeds: ['red'],
    underglowColor: 'none',
    ownedUnderglows: ['none'],
    tesbihColor: 'amber',
    ownedTesbihs: ['amber'],
    rimStyle: 'sport',
    ownedRims: ['sport'],
    popBangOwned: false,
    popBangEnabled: false,
    xenonOwned: false,
    xenonEnabled: false,
    plateText: '68 AKS 068',
    // 3-Tier Performance Upgrades (0 = Stock, 1..3 = Upgraded)
    upgradeAccel: 0,
    upgradeTopSpeed: 0,
    // Progression & Badges
    achievements: [],
    totalMissionsDone: 0,
    totalPoliceEscapes: 0,
    totalRadarsTriggered: 0
  };

  function cloneDefaults() {
    return Object.assign({}, DEFAULTS, {
      localLeaderboard: [],
      localDailyLeaderboard: { date: getTodayKey(), entries: [] },
      ownedCars: ['egea'],
      ownedPaints: ['red'],
      ownedLeds: ['red'],
      ownedUnderglows: ['none'],
      ownedTesbihs: ['amber'],
      ownedRims: ['sport'],
      achievements: []
    });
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
        plate: sanitizePlate(typeof item.plate === 'string' ? item.plate : '')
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
          const stringArrays = ['ownedCars', 'ownedPaints', 'ownedLeds', 'ownedUnderglows', 'ownedTesbihs', 'ownedRims', 'achievements'];
          for (const k of Object.keys(DEFAULTS)) {
            if (k === 'localLeaderboard') {
              this.data.localLeaderboard = sanitizeLbArray(parsed.localLeaderboard);
            } else if (k === 'localDailyLeaderboard') {
              const today = getTodayKey();
              if (parsed.localDailyLeaderboard && parsed.localDailyLeaderboard.date === today) {
                this.data.localDailyLeaderboard = {
                  date: today,
                  entries: sanitizeLbArray(parsed.localDailyLeaderboard.entries)
                };
              } else {
                this.data.localDailyLeaderboard = { date: today, entries: [] };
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
          if (!this.data.ownedUnderglows.includes('none')) this.data.ownedUnderglows.unshift('none');
          if (!this.data.ownedTesbihs.includes('amber')) this.data.ownedTesbihs.unshift('amber');
          if (!this.data.ownedRims.includes('sport')) this.data.ownedRims.unshift('sport');
          if (!Number.isFinite(this.data.cash) || this.data.cash < 0) this.data.cash = 0;
          this.data.upgradeAccel = Math.max(0, Math.min(3, Math.floor(Number(this.data.upgradeAccel) || 0)));
          this.data.upgradeTopSpeed = Math.max(0, Math.min(3, Math.floor(Number(this.data.upgradeTopSpeed) || 0)));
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
      return {
        carModel: 'egea',
        paintColor: this.data.paintColor || 'red',
        ledColor: this.data.ledColor || 'red',
        underglowColor: this.data.underglowColor || 'none',
        tesbihColor: this.data.tesbihColor || 'amber',
        rimStyle: this.data.rimStyle || 'sport',
        popBangEnabled: !!(this.data.popBangOwned && this.data.popBangEnabled),
        xenonEnabled: !!(this.data.xenonOwned && this.data.xenonEnabled),
        plateText: this.data.plateText || '68 AKS 068',
        upgradeAccel: Math.max(0, Math.min(3, Math.floor(Number(this.data.upgradeAccel) || 0))),
        upgradeTopSpeed: Math.max(0, Math.min(3, Math.floor(Number(this.data.upgradeTopSpeed) || 0)))
      };
    }

    // Mirrors Redis `ZADD leaderboard GT score nickname` + `HSET leaderboard:plates` locally
    saveLocalScore(nickname, rawScore, rawPlate = '') {
      const nick = String(nickname || '').trim().slice(0, 15);
      const score = Math.floor(Number(rawScore) || 0);
      const plate = sanitizePlate(rawPlate || this.data.plateText || '');
      if (nick.length < 2 || score <= 0) return false;

      const upsert = (list) => {
        const existing = list.find(e => e.nickname === nick);
        let changed = false;
        if (existing) {
          if (score > existing.score) { existing.score = score; changed = true; }
          if (plate && existing.plate !== plate) { existing.plate = plate; changed = true; }
        } else {
          list.push({ nickname: nick, score, plate });
          changed = true;
        }
        list.sort((a, b) => b.score - a.score);
        return { list: list.slice(0, 15), changed };
      };

      const allRes = upsert(Array.isArray(this.data.localLeaderboard) ? this.data.localLeaderboard : []);
      this.data.localLeaderboard = allRes.list;

      const today = getTodayKey();
      if (!this.data.localDailyLeaderboard || this.data.localDailyLeaderboard.date !== today) {
        this.data.localDailyLeaderboard = { date: today, entries: [] };
      }
      const dailyRes = upsert(this.data.localDailyLeaderboard.entries);
      this.data.localDailyLeaderboard.entries = dailyRes.list;

      this.save();
      return allRes.changed || dailyRes.changed;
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
      if (this.data.localDailyLeaderboard) applyTo(this.data.localDailyLeaderboard.entries);
      if (changed) this.save();
      return changed;
    }

    getLocalLeaderboard(limit = 10, scope = 'all') {
      let list;
      if (scope === 'daily') {
        const today = getTodayKey();
        if (!this.data.localDailyLeaderboard || this.data.localDailyLeaderboard.date !== today) {
          this.data.localDailyLeaderboard = { date: today, entries: [] };
        }
        list = this.data.localDailyLeaderboard.entries.slice();
      } else {
        list = Array.isArray(this.data.localLeaderboard) ? this.data.localLeaderboard.slice() : [];
        if (list.length === 0 && this.data.highScore > 0 && this.data.nickname && this.data.nickname.length >= 2) {
          list.push({
            nickname: this.data.nickname,
            score: Math.floor(this.data.highScore),
            plate: sanitizePlate(this.data.plateText || '')
          });
        }
      }
      list.sort((a, b) => b.score - a.score);
      return list.slice(0, limit).map((item, idx) => ({
        rank: idx + 1,
        nickname: item.nickname,
        score: Math.floor(item.score),
        plate: sanitizePlate(item.plate || '')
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
