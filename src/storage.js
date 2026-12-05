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
    mouseLook: true,
    graphicsQuality: 'auto', // 'auto' | 'low' | 'high'
    nickname: '',
    spotifyUri: '',
    localLeaderboard: []
  };

  class StorageManager {
    constructor() {
      this.data = Object.assign({}, DEFAULTS, { localLeaderboard: [] });
      this.load();
    }

    load() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (const k of Object.keys(DEFAULTS)) {
            if (k === 'localLeaderboard') {
              if (Array.isArray(parsed.localLeaderboard)) {
                this.data.localLeaderboard = parsed.localLeaderboard
                  .filter(item => item && typeof item.nickname === 'string' && Number.isFinite(Number(item.score)) && Number(item.score) > 0)
                  .map(item => ({
                    nickname: item.nickname.slice(0, 15),
                    score: Math.floor(Number(item.score))
                  }))
                  .sort((a, b) => b.score - a.score)
                  .slice(0, 15);
              }
            } else if (parsed[k] !== undefined && typeof parsed[k] === typeof DEFAULTS[k]) {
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

    // Mirrors Redis `ZADD leaderboard GT score nickname` locally for seamless offline fallback
    saveLocalScore(nickname, rawScore) {
      const nick = String(nickname || '').trim().slice(0, 15);
      const score = Math.floor(Number(rawScore) || 0);
      if (nick.length < 2 || score <= 0) return false;

      const list = Array.isArray(this.data.localLeaderboard) ? this.data.localLeaderboard : [];
      const existing = list.find(e => e.nickname === nick);
      let updated = false;

      if (existing) {
        if (score > existing.score) {
          existing.score = score;
          updated = true;
        }
      } else {
        list.push({ nickname: nick, score });
        updated = true;
      }

      list.sort((a, b) => b.score - a.score);
      this.data.localLeaderboard = list.slice(0, 15);
      this.save();
      return updated;
    }

    getLocalLeaderboard(limit = 10) {
      let list = Array.isArray(this.data.localLeaderboard) ? this.data.localLeaderboard.slice() : [];
      // Seed from legacy personal highScore if user already played before leaderboard was added
      if (list.length === 0 && this.data.highScore > 0 && this.data.nickname && this.data.nickname.length >= 2) {
        list.push({ nickname: this.data.nickname, score: Math.floor(this.data.highScore) });
      }
      list.sort((a, b) => b.score - a.score);
      return list.slice(0, limit).map((item, idx) => ({
        rank: idx + 1,
        nickname: item.nickname,
        score: Math.floor(item.score)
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

  CC.StorageManager = StorageManager;
})(window.CaddeCity = window.CaddeCity || {});
