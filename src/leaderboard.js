(function (CC) {
  'use strict';

  const API_ENDPOINT = '/api/leaderboard';
  const MIN_NICK_LEN = 2;
  const MAX_NICK_LEN = 15;
  const FETCH_TIMEOUT_MS = 4500;

  function sanitizeNickname(raw) {
    if (typeof raw !== 'string') return '';
    return raw
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<[^>]*>/g, '')
      .replace(/[^\p{L}\p{N} _.\-]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function validateNickname(raw) {
    const clean = sanitizeNickname(raw);
    if (!clean) {
      return { valid: false, value: '', error: 'Başlamak için 2–15 karakterlik bir takma ad gir.' };
    }
    if (clean.length < MIN_NICK_LEN) {
      return { valid: false, value: clean, error: 'Takma ad en az 2 karakter olmalıdır.' };
    }
    if (clean.length > MAX_NICK_LEN) {
      return { valid: false, value: clean.slice(0, MAX_NICK_LEN), error: 'Takma ad en fazla 15 karakter olabilir.' };
    }
    return { valid: true, value: clean, error: '' };
  }

  async function fetchJsonWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tid = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, Object.assign({}, options, ctrl ? { signal: ctrl.signal } : {}));
      if (!res.ok) return null;
      const ctype = (res.headers.get('content-type') || '').toLowerCase();
      if (!ctype.includes('application/json')) return null;
      return await res.json();
    } catch (e) {
      return null;
    } finally {
      if (tid) clearTimeout(tid);
    }
  }

  function mapEntries(arr, limit) {
    return (arr || []).slice(0, limit).map((e, i) => ({
      rank: i + 1,
      nickname: sanitizeNickname(String(e.nickname || '')) || 'Oyuncu',
      score: Math.max(0, Math.floor(Number(e.score) || 0))
    }));
  }

  class LeaderboardClient {
    constructor(store) {
      this.store = store;
      this.canCallApi = (window.location.protocol === 'http:' || window.location.protocol === 'https:');
    }

    async fetchTop(limit = 10, scope = 'all') {
      const safeScope = scope === 'daily' ? 'daily' : 'all';
      if (this.canCallApi) {
        const url = safeScope === 'daily' ? `${API_ENDPOINT}?scope=daily` : API_ENDPOINT;
        const data = await fetchJsonWithTimeout(url, {
          method: 'GET',
          cache: 'no-store'
        });
        if (data && data.ok && Array.isArray(data.entries)) {
          return {
            source: 'online',
            scope: safeScope,
            date: data.date || '',
            entries: mapEntries(data.entries, limit)
          };
        }
      }

      return {
        source: 'local',
        scope: safeScope,
        entries: this.store.getLocalLeaderboard(limit, safeScope)
      };
    }

    async submitScore(nickname, rawScore, limit = 10, scope = 'all') {
      const safeScope = scope === 'daily' ? 'daily' : 'all';
      const check = validateNickname(nickname);
      const score = Math.floor(Number(rawScore) || 0);

      if (check.valid && score > 0) {
        this.store.saveLocalScore(check.value, score);
      }

      if (!check.valid || score <= 0) {
        const top = await this.fetchTop(limit, safeScope);
        return Object.assign({ submitted: false }, top);
      }

      if (this.canCallApi) {
        const data = await fetchJsonWithTimeout(API_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nickname: check.value, score, scope: safeScope })
        }, 5000);

        if (data && data.ok) {
          const picked = safeScope === 'daily'
            ? (Array.isArray(data.dailyEntries) ? data.dailyEntries : data.entries)
            : (Array.isArray(data.allEntries) ? data.allEntries : data.entries);
          if (Array.isArray(picked)) {
            return {
              source: 'online',
              scope: safeScope,
              submitted: true,
              entries: mapEntries(picked, limit),
              allEntries: Array.isArray(data.allEntries) ? mapEntries(data.allEntries, limit) : null,
              dailyEntries: Array.isArray(data.dailyEntries) ? mapEntries(data.dailyEntries, limit) : null
            };
          }
          const fresh = await this.fetchTop(limit, safeScope);
          return Object.assign({ submitted: fresh.source === 'online' }, fresh);
        }
      }

      return {
        source: 'local',
        scope: safeScope,
        submitted: false,
        entries: this.store.getLocalLeaderboard(limit, safeScope)
      };
    }
  }

  LeaderboardClient.sanitizeNickname = sanitizeNickname;
  LeaderboardClient.validateNickname = validateNickname;
  LeaderboardClient.MIN_NICK_LEN = MIN_NICK_LEN;
  LeaderboardClient.MAX_NICK_LEN = MAX_NICK_LEN;

  CC.LeaderboardClient = LeaderboardClient;
})(window.CaddeCity = window.CaddeCity || {});
