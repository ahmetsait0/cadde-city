(function (CC) {
  'use strict';

  const STORAGE_KEY = 'caddeCity_egea_v2';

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
    mouseLook: true
  };

  class StorageManager {
    constructor() {
      this.data = Object.assign({}, DEFAULTS);
      this.load();
    }

    load() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (const k of Object.keys(DEFAULTS)) {
            if (parsed[k] !== undefined && typeof parsed[k] === typeof DEFAULTS[k]) {
              this.data[k] = parsed[k];
            }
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

  CC.StorageManager = StorageManager;
})(window.CaddeCity = window.CaddeCity || {});
