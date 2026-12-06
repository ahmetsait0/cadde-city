(function (CC) {
  'use strict';

  const API_ENDPOINT = '/api/leaderboard';
  const MIN_NICK_LEN = 2;
  const MAX_NICK_LEN = 15;
  const FETCH_TIMEOUT_MS = 4500;
  const PLATE_REGEX = /^68 [A-Z0-9]{1,3} [A-Z0-9]{1,3}$/;
  const TR_CHAR_MAP = {
    'Ç': 'C', 'ç': 'C', 'Ğ': 'G', 'ğ': 'G',
    'İ': 'I', 'I': 'I', 'ı': 'I',
    'Ö': 'O', 'ö': 'O', 'Ş': 'S', 'ş': 'S', 'Ü': 'U', 'ü': 'U'
  };
  const RANDOM_PLATE_PRESETS = [
    ['AKS', '068'], ['EGA', '680'], ['CAD', '068'], ['TRB', '686'],
    ['MKS', '068'], ['HIZ', '680'], ['KRL', '068'], ['RDR', '688'],
    ['AS', '068'],  ['GT', '680'],  ['RS', '068'],  ['PRO', '68']
  ];

  function sanitizePlatePart(raw, maxLen = 3) {
    if (typeof raw !== 'string') return '';
    return raw
      .replace(/<[^>]*>/g, '')
      .replace(/[ÇçĞğİIıÖöŞşÜü]/g, ch => TR_CHAR_MAP[ch] || ch)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, maxLen);
  }

  function sanitizePlate(raw) {
    if (typeof raw !== 'string') return '';
    const clean = raw
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<[^>]*>/g, '')
      .replace(/[ÇçĞğİIıÖöŞşÜü]/g, ch => TR_CHAR_MAP[ch] || ch)
      .toUpperCase()
      .replace(/[^A-Z0-9 ]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return PLATE_REGEX.test(clean) ? clean : '';
  }

  function formatPlate(midRaw, endRaw) {
    const mid = sanitizePlatePart(midRaw, 3);
    const end = sanitizePlatePart(endRaw, 3);
    if (!mid || !end) return '';
    return sanitizePlate(`68 ${mid} ${end}`);
  }

  function parsePlateParts(rawPlate) {
    const clean = sanitizePlate(rawPlate);
    if (!clean) return { mid: '', end: '' };
    const parts = clean.split(' ');
    return { mid: parts[1] || '', end: parts[2] || '' };
  }

  function randomPlate(avoidPlate = '') {
    if (Math.random() < 0.65) {
      const pool = RANDOM_PLATE_PRESETS.map(([m, e]) => `68 ${m} ${e}`).filter(p => p !== avoidPlate);
      return pool[Math.floor(Math.random() * pool.length)] || '68 AKS 068';
    }
    const letters = 'ABCDEFGHKLMNPRSTUVYZ';
    const midLen = Math.random() < 0.35 ? 2 : 3;
    let mid = '';
    for (let i = 0; i < midLen; i++) mid += letters[Math.floor(Math.random() * letters.length)];
    const num = String(Math.floor(10 + Math.random() * 989)).padStart(3, '0');
    return `68 ${mid} ${num}`;
  }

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

  const VALID_STAGES = ['STOK', 'STG 1', 'STG 2', 'STG 3'];

  function sanitizeStage(raw) {
    if (typeof raw !== 'string') return '';
    const s = raw.trim().toUpperCase();
    return VALID_STAGES.includes(s) ? s : '';
  }

  function mapEntries(arr, limit, forcedStage = '') {
    return (arr || []).slice(0, limit).map((e, i) => ({
      rank: i + 1,
      nickname: sanitizeNickname(String(e.nickname || '')) || 'Oyuncu',
      score: Math.max(0, Math.floor(Number(e.score) || 0)),
      plate: sanitizePlate(String(e.plate || '')),
      stage: forcedStage || sanitizeStage(String(e.stage || ''))
    }));
  }

  class LeaderboardClient {
    constructor(store) {
      this.store = store;
      this.canCallApi = (window.location.protocol === 'http:' || window.location.protocol === 'https:');
    }

    async fetchTop(limit = 10, scope = 'all', mode = 'all') {
      const safeScope = scope === 'daily' ? 'daily' : 'all';
      const safeMode = mode === 'stock' ? 'stock' : 'all';
      if (this.canCallApi) {
        const params = [];
        if (safeScope === 'daily') params.push('scope=daily');
        if (safeMode === 'stock') params.push('mode=stock');
        const url = params.length ? `${API_ENDPOINT}?${params.join('&')}` : API_ENDPOINT;
        const data = await fetchJsonWithTimeout(url, {
          method: 'GET',
          cache: 'no-store'
        });
        if (data && data.ok && Array.isArray(data.entries)) {
          return {
            source: 'online',
            scope: safeScope,
            mode: safeMode,
            date: data.date || '',
            entries: mapEntries(data.entries, limit, safeMode === 'stock' ? 'STOK' : '')
          };
        }
      }

      return {
        source: 'local',
        scope: safeScope,
        mode: safeMode,
        entries: this.store.getLocalLeaderboard(limit, safeScope, safeMode)
      };
    }

    async submitScore(nickname, rawScore, limit = 10, scope = 'all', rawPlate = '', rawStage = '', mode = 'all') {
      const safeScope = scope === 'daily' ? 'daily' : 'all';
      const safeMode = mode === 'stock' ? 'stock' : 'all';
      const check = validateNickname(nickname);
      const score = Math.floor(Number(rawScore) || 0);
      const plate = sanitizePlate(rawPlate || (this.store ? this.store.get('plateText') : '') || '');
      const stage = sanitizeStage(rawStage || '');

      if (check.valid && score > 0) {
        this.store.saveLocalScore(check.value, score, plate, stage);
      }

      if (!check.valid || score <= 0) {
        const top = await this.fetchTop(limit, safeScope, safeMode);
        return Object.assign({ submitted: false }, top);
      }

      if (this.canCallApi) {
        const payload = { nickname: check.value, score, scope: safeScope, mode: safeMode };
        if (plate) payload.plate = plate;
        if (stage) payload.stage = stage;
        const data = await fetchJsonWithTimeout(API_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }, 5000);

        if (data && data.ok) {
          let picked = data.entries;
          if (safeMode === 'stock') {
            picked = safeScope === 'daily'
              ? (Array.isArray(data.dailyStockEntries) ? data.dailyStockEntries : data.entries)
              : (Array.isArray(data.stockEntries) ? data.stockEntries : data.entries);
          } else {
            picked = safeScope === 'daily'
              ? (Array.isArray(data.dailyEntries) ? data.dailyEntries : data.entries)
              : (Array.isArray(data.allEntries) ? data.allEntries : data.entries);
          }
          if (Array.isArray(picked)) {
            return {
              source: 'online',
              scope: safeScope,
              mode: safeMode,
              submitted: true,
              entries: mapEntries(picked, limit, safeMode === 'stock' ? 'STOK' : ''),
              allEntries: Array.isArray(data.allEntries) ? mapEntries(data.allEntries, limit) : null,
              dailyEntries: Array.isArray(data.dailyEntries) ? mapEntries(data.dailyEntries, limit) : null,
              stockEntries: Array.isArray(data.stockEntries) ? mapEntries(data.stockEntries, limit, 'STOK') : null,
              dailyStockEntries: Array.isArray(data.dailyStockEntries) ? mapEntries(data.dailyStockEntries, limit, 'STOK') : null
            };
          }
          const fresh = await this.fetchTop(limit, safeScope, safeMode);
          return Object.assign({ submitted: fresh.source === 'online' }, fresh);
        }
      }

      return {
        source: 'local',
        scope: safeScope,
        mode: safeMode,
        submitted: false,
        entries: this.store.getLocalLeaderboard(limit, safeScope, safeMode)
      };
    }

    async updatePlate(nickname, rawPlate, limit = 10, scope = 'all', mode = 'all') {
      const safeScope = scope === 'daily' ? 'daily' : 'all';
      const safeMode = mode === 'stock' ? 'stock' : 'all';
      const check = validateNickname(nickname);
      const plate = sanitizePlate(rawPlate || '');

      if (check.valid && this.store && typeof this.store.updateLocalPlate === 'function') {
        this.store.updateLocalPlate(check.value, plate);
      }

      if (!check.valid || !this.canCallApi) {
        return {
          source: 'local',
          scope: safeScope,
          mode: safeMode,
          entries: this.store.getLocalLeaderboard(limit, safeScope, safeMode)
        };
      }

      const data = await fetchJsonWithTimeout(API_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nickname: check.value, plate, plateOnly: true, scope: safeScope, mode: safeMode })
      }, 4500);

      if (data && data.ok) {
        let picked = data.entries;
        if (safeMode === 'stock') {
          picked = safeScope === 'daily'
            ? (Array.isArray(data.dailyStockEntries) ? data.dailyStockEntries : data.entries)
            : (Array.isArray(data.stockEntries) ? data.stockEntries : data.entries);
        } else {
          picked = safeScope === 'daily'
            ? (Array.isArray(data.dailyEntries) ? data.dailyEntries : data.entries)
            : (Array.isArray(data.allEntries) ? data.allEntries : data.entries);
        }
        if (Array.isArray(picked)) {
          return {
            source: 'online',
            scope: safeScope,
            mode: safeMode,
            entries: mapEntries(picked, limit, safeMode === 'stock' ? 'STOK' : '')
          };
        }
      }
      return this.fetchTop(limit, safeScope, safeMode);
    }
  }

  LeaderboardClient.sanitizeStage = sanitizeStage;

  LeaderboardClient.sanitizeNickname = sanitizeNickname;
  LeaderboardClient.validateNickname = validateNickname;
  LeaderboardClient.sanitizePlatePart = sanitizePlatePart;
  LeaderboardClient.sanitizePlate = sanitizePlate;
  LeaderboardClient.formatPlate = formatPlate;
  LeaderboardClient.parsePlateParts = parsePlateParts;
  LeaderboardClient.randomPlate = randomPlate;
  LeaderboardClient.MIN_NICK_LEN = MIN_NICK_LEN;
  LeaderboardClient.MAX_NICK_LEN = MAX_NICK_LEN;

  CC.LeaderboardClient = LeaderboardClient;
})(window.CaddeCity = window.CaddeCity || {});
