'use strict';

const LEADERBOARD_KEY = 'leaderboard';
const STOCK_LEADERBOARD_KEY = 'leaderboard:stock';
const PLATES_KEY = 'leaderboard:plates';
const STAGES_KEY = 'leaderboard:stages';
const TOP_LIMIT = 15;
const MIN_NICK_LEN = 2;
const MAX_NICK_LEN = 15;
const MAX_VALID_SCORE = 100000000;
const DAILY_TTL_SEC = 60 * 60 * 48; // 48 hours
const PLATE_REGEX = /^68 [A-Z0-9]{1,3} [A-Z0-9]{1,3}$/;
const VALID_STAGES = new Set(['STOK', 'STG 1', 'STG 2', 'STG 3']);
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

function getDailyStockKey() {
  return `leaderboard:daily:stock:${getTurkeyDateKey()}`;
}

function getRequestedScope(req) {
  try {
    if (req.query && req.query.scope === 'daily') return 'daily';
    if (typeof req.url === 'string' && /[?&]scope=daily(&|$)/.test(req.url)) return 'daily';
  } catch (e) {}
  return 'all';
}

function getRequestedMode(req) {
  try {
    if (req.query && req.query.mode === 'stock') return 'stock';
    if (typeof req.url === 'string' && /[?&]mode=stock(&|$)/.test(req.url)) return 'stock';
  } catch (e) {}
  return 'all';
}

function sanitizeStage(raw) {
  if (typeof raw !== 'string') return '';
  const clean = raw.trim().toUpperCase();
  return VALID_STAGES.has(clean) ? clean : '';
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

function parseTopEntries(rawArray, forcedStage = '') {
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
      plate: '',
      stage: forcedStage
    });
  }
  return entries;
}

async function attachPlatesAndStages(redis, entryLists, stockLists = []) {
  const uniqueMembers = [];
  const seen = new Set();
  const allGroups = [...entryLists, ...stockLists];
  for (const list of allGroups) {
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
  let rawStages = null;
  try {
    const jobs = [redisCommand(redis, ['HMGET', PLATES_KEY, ...uniqueMembers])];
    if (entryLists.length > 0) {
      jobs.push(redisCommand(redis, ['HMGET', STAGES_KEY, ...uniqueMembers]));
    }
    const res = await Promise.all(jobs);
    rawPlates = res[0];
    rawStages = res[1] || null;
  } catch (err) {
    console.error('[leaderboard HMGET plates/stages]', err);
    return;
  }

  const plateMap = new Map();
  if (Array.isArray(rawPlates)) {
    for (let i = 0; i < uniqueMembers.length; i++) {
      const p = sanitizePlate(rawPlates[i]);
      if (p) plateMap.set(uniqueMembers[i], p);
    }
  }
  const stageMap = new Map();
  if (Array.isArray(rawStages)) {
    for (let i = 0; i < uniqueMembers.length; i++) {
      const st = sanitizeStage(rawStages[i]);
      if (st) stageMap.set(uniqueMembers[i], st);
    }
  }

  for (const list of entryLists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      item.plate = plateMap.get(item.nickname) || '';
      item.stage = stageMap.get(item.nickname) || '';
    }
  }
  for (const list of stockLists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      item.plate = plateMap.get(item.nickname) || '';
      item.stage = 'STOK';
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
  const mode = getRequestedMode(req);
  const dateKey = getTurkeyDateKey();
  const dailyRedisKey = getDailyKey();
  const dailyStockRedisKey = getDailyStockKey();

  if (req.method === 'GET') {
    try {
      const targetKey = mode === 'stock'
        ? (scope === 'daily' ? dailyStockRedisKey : STOCK_LEADERBOARD_KEY)
        : (scope === 'daily' ? dailyRedisKey : LEADERBOARD_KEY);
      const raw = await redisCommand(redis, [
        'ZREVRANGE',
        targetKey,
        0,
        TOP_LIMIT - 1,
        'WITHSCORES'
      ]);
      const entries = parseTopEntries(raw, mode === 'stock' ? 'STOK' : '');
      if (mode === 'stock') {
        await attachPlatesAndStages(redis, [], [entries]);
      } else {
        await attachPlatesAndStages(redis, [entries], []);
      }
      sendJson(res, 200, { ok: true, scope, mode, date: dateKey, entries });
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
        const respMode = body.mode === 'stock' ? 'stock' : mode;
        const [rawAll, rawDaily, rawStock, rawDailyStock] = await Promise.all([
          redisCommand(redis, ['ZREVRANGE', LEADERBOARD_KEY, 0, TOP_LIMIT - 1, 'WITHSCORES']),
          redisCommand(redis, ['ZREVRANGE', dailyRedisKey, 0, TOP_LIMIT - 1, 'WITHSCORES']),
          redisCommand(redis, ['ZREVRANGE', STOCK_LEADERBOARD_KEY, 0, TOP_LIMIT - 1, 'WITHSCORES']),
          redisCommand(redis, ['ZREVRANGE', dailyStockRedisKey, 0, TOP_LIMIT - 1, 'WITHSCORES'])
        ]);
        const allEntries = parseTopEntries(rawAll);
        const dailyEntries = parseTopEntries(rawDaily);
        const stockEntries = parseTopEntries(rawStock, 'STOK');
        const dailyStockEntries = parseTopEntries(rawDailyStock, 'STOK');
        await attachPlatesAndStages(redis, [allEntries, dailyEntries], [stockEntries, dailyStockEntries]);
        const pickedEntries = respMode === 'stock'
          ? (respScope === 'daily' ? dailyStockEntries : stockEntries)
          : (respScope === 'daily' ? dailyEntries : allEntries);
        sendJson(res, 200, {
          ok: true,
          scope: respScope,
          mode: respMode,
          date: dateKey,
          plateUpdated: { nickname, plate: cleanPlate },
          entries: pickedEntries,
          allEntries,
          dailyEntries,
          stockEntries,
          dailyStockEntries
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

    const cleanStage = sanitizeStage(body.stage);

    try {
      // Update All-Time & Daily Leaderboards (strictly greater scores only via GT; CH returns 1 iff PB updated)
      // Preserve existing `leaderboard` and `leaderboard:plates` keys untouched!
      const [allCh] = await Promise.all([
        redisCommand(redis, ['ZADD', LEADERBOARD_KEY, 'GT', 'CH', String(rawScore), nickname]),
        redisCommand(redis, ['ZADD', dailyRedisKey, 'GT', String(rawScore), nickname]),
        ...(cleanPlate ? [redisCommand(redis, ['HSET', PLATES_KEY, nickname, cleanPlate])] : []),
        ...(cleanStage === 'STOK' ? [
          redisCommand(redis, ['ZADD', STOCK_LEADERBOARD_KEY, 'GT', String(rawScore), nickname]),
          redisCommand(redis, ['ZADD', dailyStockRedisKey, 'GT', String(rawScore), nickname])
        ] : [])
      ]);

      // Update leaderboard:stages ONLY when player's all-time PB was newly created or beaten!
      if (cleanStage && Number(allCh) > 0) {
        await redisCommand(redis, ['HSET', STAGES_KEY, nickname, cleanStage]);
      }

      // Ensure daily keys expire cleanly after 48h
      redisCommand(redis, ['EXPIRE', dailyRedisKey, String(DAILY_TTL_SEC)]).catch(() => {});
      if (cleanStage === 'STOK') {
        redisCommand(redis, ['EXPIRE', dailyStockRedisKey, String(DAILY_TTL_SEC)]).catch(() => {});
      }

      const respScope = body.scope === 'daily' ? 'daily' : scope;
      const respMode = body.mode === 'stock' ? 'stock' : mode;
      const [rawAll, rawDaily, rawStock, rawDailyStock] = await Promise.all([
        redisCommand(redis, ['ZREVRANGE', LEADERBOARD_KEY, 0, TOP_LIMIT - 1, 'WITHSCORES']),
        redisCommand(redis, ['ZREVRANGE', dailyRedisKey, 0, TOP_LIMIT - 1, 'WITHSCORES']),
        redisCommand(redis, ['ZREVRANGE', STOCK_LEADERBOARD_KEY, 0, TOP_LIMIT - 1, 'WITHSCORES']),
        redisCommand(redis, ['ZREVRANGE', dailyStockRedisKey, 0, TOP_LIMIT - 1, 'WITHSCORES'])
      ]);
      const allEntries = parseTopEntries(rawAll);
      const dailyEntries = parseTopEntries(rawDaily);
      const stockEntries = parseTopEntries(rawStock, 'STOK');
      const dailyStockEntries = parseTopEntries(rawDailyStock, 'STOK');
      await attachPlatesAndStages(redis, [allEntries, dailyEntries], [stockEntries, dailyStockEntries]);

      const pickedEntries = respMode === 'stock'
        ? (respScope === 'daily' ? dailyStockEntries : stockEntries)
        : (respScope === 'daily' ? dailyEntries : allEntries);

      sendJson(res, 200, {
        ok: true,
        scope: respScope,
        mode: respMode,
        date: dateKey,
        submitted: { nickname, score: rawScore, plate: cleanPlate, stage: cleanStage },
        entries: pickedEntries,
        allEntries,
        dailyEntries,
        stockEntries,
        dailyStockEntries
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
