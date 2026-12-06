'use strict';

const LEADERBOARD_KEY = 'leaderboard';
const PLATES_KEY = 'leaderboard:plates';
const TOP_LIMIT = 15;
const MIN_NICK_LEN = 2;
const MAX_NICK_LEN = 15;
const MAX_VALID_SCORE = 100000000;
const DAILY_TTL_SEC = 60 * 60 * 48; // 48 hours
const PLATE_REGEX = /^68 [A-Z0-9]{1,3} [A-Z0-9]{1,3}$/;
const TR_CHAR_MAP = {
  'Ç': 'C', 'ç': 'C', 'Ğ': 'G', 'ğ': 'G',
  'İ': 'I', 'I': 'I', 'ı': 'I',
  'Ö': 'O', 'ö': 'O', 'Ş': 'S', 'ş': 'S', 'Ü': 'U', 'ü': 'U'
};

function getTurkeyDateKey() {
  const trMs = Date.now() + 3 * 3600 * 1000;
  return new Date(trMs).toISOString().slice(0, 10);
}

function getDailyKey() {
  return `leaderboard:daily:${getTurkeyDateKey()}`;
}

function getRequestedScope(req) {
  try {
    if (req.query && req.query.scope === 'daily') return 'daily';
    if (typeof req.url === 'string' && req.url.includes('scope=daily')) return 'daily';
  } catch (e) {}
  return 'all';
}

function getRedisConfig() {
  const rawUrl = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
  return {
    url: rawUrl.trim().replace(/\/+$/, ''),
    token: token.trim()
  };
}

function sanitizeNickname(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '') // Strip script blocks completely
    .replace(/<[^>]*>/g, '') // Strip remaining HTML tags
    .replace(/[^\p{L}\p{N} _.\-]/gu, '') // Keep Unicode letters (incl. Turkish), digits, space, _, ., -
    .replace(/\s+/g, ' ')
    .trim();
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

function parseTopEntries(rawArray) {
  if (!Array.isArray(rawArray)) return [];
  const entries = [];
  for (let i = 0; i < rawArray.length; i += 2) {
    const member = String(rawArray[i] ?? '');
    const score = Math.floor(Number(rawArray[i + 1]));
    if (!member || !Number.isFinite(score) || score < 0) continue;
    entries.push({
      rank: entries.length + 1,
      nickname: sanitizeNickname(member) || 'Oyuncu',
      score,
      plate: ''
    });
  }
  return entries;
}

async function attachPlates(redis, entryLists) {
  const uniqueMembers = [];
  const seen = new Set();
  for (const list of entryLists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (item && item.nickname && !seen.has(item.nickname)) {
        seen.add(item.nickname);
        uniqueMembers.push(item.nickname);
      }
    }
  }
  if (uniqueMembers.length === 0) return;

  let rawPlates = null;
  try {
    rawPlates = await redisCommand(redis, ['HMGET', PLATES_KEY, ...uniqueMembers]);
  } catch (err) {
    console.error('[leaderboard HMGET plates]', err);
    return;
  }
  if (!Array.isArray(rawPlates)) return;

  const plateMap = new Map();
  for (let i = 0; i < uniqueMembers.length; i++) {
    const p = sanitizePlate(rawPlates[i]);
    if (p) plateMap.set(uniqueMembers[i], p);
  }
  for (const list of entryLists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      item.plate = plateMap.get(item.nickname) || '';
    }
  }
}

async function redisCommand(config, commandArgs) {
  const response = await fetch(config.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commandArgs)
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Upstash HTTP ${response.status}: ${errText.slice(0, 160)}`);
  }

  const data = await response.json();
  if (data && data.error) {
    throw new Error(`Upstash Redis error: ${data.error}`);
  }
  return data ? data.result : null;
}

async function parseJsonBody(req) {
  if (Buffer.isBuffer(req.body)) {
    try { return JSON.parse(req.body.toString('utf8')); } catch (e) { return null; }
  }
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body);
    } catch (e) {
      return null;
    }
  }
  if (req.body === undefined && typeof req[Symbol.asyncIterator] === 'function') {
    try {
      const chunks = [];
      let total = 0;
      for await (const chunk of req) {
        total += chunk.length;
        if (total > 8192) return null;
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }
  return null;
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(payload));
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const redis = getRedisConfig();
  if (!redis.url || !redis.token) {
    sendJson(res, 503, {
      ok: false,
      error: 'Redis bağlantı değişkenleri tanımlı değil (UPSTASH_REDIS_REST_URL / KV_REST_API_URL).'
    });
    return;
  }

  const scope = getRequestedScope(req);
  const dateKey = getTurkeyDateKey();
  const dailyRedisKey = getDailyKey();

  if (req.method === 'GET') {
    try {
      const targetKey = scope === 'daily' ? dailyRedisKey : LEADERBOARD_KEY;
      const raw = await redisCommand(redis, [
        'ZREVRANGE',
        targetKey,
        0,
        TOP_LIMIT - 1,
        'WITHSCORES'
      ]);
      const entries = parseTopEntries(raw);
      await attachPlates(redis, [entries]);
      sendJson(res, 200, { ok: true, scope, date: dateKey, entries });
    } catch (err) {
      console.error('[leaderboard GET]', err);
      sendJson(res, 502, { ok: false, error: 'Skor tablosu alınamadı.' });
    }
    return;
  }

  if (req.method === 'POST') {
    const body = await parseJsonBody(req);
    if (!body) {
      sendJson(res, 400, { ok: false, error: 'Geçersiz JSON isteği.' });
      return;
    }

    const nickname = sanitizeNickname(body.nickname);
    if (nickname.length < MIN_NICK_LEN || nickname.length > MAX_NICK_LEN) {
      sendJson(res, 400, {
        ok: false,
        error: `Takma ad ${MIN_NICK_LEN} ile ${MAX_NICK_LEN} karakter arasında olmalıdır.`
      });
      return;
    }

    const rawPlate = typeof body.plate === 'string' ? body.plate.trim() : '';
    const cleanPlate = rawPlate ? sanitizePlate(rawPlate) : '';
    const isPlateOnly = body.plateOnly === true || (body.score === undefined && rawPlate !== '');

    if (isPlateOnly) {
      if (rawPlate && !cleanPlate) {
        sendJson(res, 400, {
          ok: false,
          error: 'Plaka formatı "68 XXX XXX" şeklinde olmalıdır.'
        });
        return;
      }
      try {
        if (cleanPlate) {
          await redisCommand(redis, ['HSET', PLATES_KEY, nickname, cleanPlate]);
        } else {
          await redisCommand(redis, ['HDEL', PLATES_KEY, nickname]);
        }
        const respScope = body.scope === 'daily' ? 'daily' : scope;
        const [rawAll, rawDaily] = await Promise.all([
          redisCommand(redis, ['ZREVRANGE', LEADERBOARD_KEY, 0, TOP_LIMIT - 1, 'WITHSCORES']),
          redisCommand(redis, ['ZREVRANGE', dailyRedisKey, 0, TOP_LIMIT - 1, 'WITHSCORES'])
        ]);
        const allEntries = parseTopEntries(rawAll);
        const dailyEntries = parseTopEntries(rawDaily);
        await attachPlates(redis, [allEntries, dailyEntries]);
        sendJson(res, 200, {
          ok: true,
          scope: respScope,
          date: dateKey,
          plateUpdated: { nickname, plate: cleanPlate },
          entries: respScope === 'daily' ? dailyEntries : allEntries,
          allEntries,
          dailyEntries
        });
      } catch (err) {
        console.error('[leaderboard POST plateOnly]', err);
        sendJson(res, 502, { ok: false, error: 'Plaka kaydedilemedi.' });
      }
      return;
    }

    const rawScore = body.score;
    const isValidScore =
      typeof rawScore === 'number' &&
      Number.isFinite(rawScore) &&
      Number.isInteger(rawScore) &&
      rawScore > 0 &&
      rawScore <= MAX_VALID_SCORE;

    if (!isValidScore) {
      sendJson(res, 400, {
        ok: false,
        error: 'Skor geçerli bir pozitif tam sayı olmalıdır.'
      });
      return;
    }

    try {
      // Update BOTH All-Time and Today's Daily Leaderboard (strictly greater scores only via GT)
      // Always keep valid plate up-to-date in separate hash even if score did not beat PB
      const writes = [
        redisCommand(redis, ['ZADD', LEADERBOARD_KEY, 'GT', String(rawScore), nickname]),
        redisCommand(redis, ['ZADD', dailyRedisKey, 'GT', String(rawScore), nickname])
      ];
      if (cleanPlate) {
        writes.push(redisCommand(redis, ['HSET', PLATES_KEY, nickname, cleanPlate]));
      }
      await Promise.all(writes);
      // Ensure daily key expires cleanly after 48h
      redisCommand(redis, ['EXPIRE', dailyRedisKey, String(DAILY_TTL_SEC)]).catch(() => {});

      const respScope = body.scope === 'daily' ? 'daily' : scope;
      const [rawAll, rawDaily] = await Promise.all([
        redisCommand(redis, ['ZREVRANGE', LEADERBOARD_KEY, 0, TOP_LIMIT - 1, 'WITHSCORES']),
        redisCommand(redis, ['ZREVRANGE', dailyRedisKey, 0, TOP_LIMIT - 1, 'WITHSCORES'])
      ]);
      const allEntries = parseTopEntries(rawAll);
      const dailyEntries = parseTopEntries(rawDaily);
      await attachPlates(redis, [allEntries, dailyEntries]);

      sendJson(res, 200, {
        ok: true,
        scope: respScope,
        date: dateKey,
        submitted: { nickname, score: rawScore, plate: cleanPlate },
        entries: respScope === 'daily' ? dailyEntries : allEntries,
        allEntries,
        dailyEntries
      });
    } catch (err) {
      console.error('[leaderboard POST]', err);
      sendJson(res, 502, { ok: false, error: 'Skor kaydedilemedi.' });
    }
    return;
  }

  res.setHeader('Allow', 'GET, POST, OPTIONS');
  sendJson(res, 405, { ok: false, error: 'Desteklenmeyen HTTP metodu.' });
};
