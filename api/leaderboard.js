'use strict';

const LEADERBOARD_KEY = 'leaderboard';
const TOP_LIMIT = 15;
const MIN_NICK_LEN = 2;
const MAX_NICK_LEN = 15;
const MAX_VALID_SCORE = 100000000;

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
      score
    });
  }
  return entries;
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
  // CORS headers for safe browser access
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

  if (req.method === 'GET') {
    try {
      const raw = await redisCommand(redis, [
        'ZREVRANGE',
        LEADERBOARD_KEY,
        0,
        TOP_LIMIT - 1,
        'WITHSCORES'
      ]);
      const entries = parseTopEntries(raw);
      sendJson(res, 200, { ok: true, entries });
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
      // ZADD leaderboard GT score nickname:
      // Adds new player OR updates existing player ONLY if new score is strictly greater!
      await redisCommand(redis, [
        'ZADD',
        LEADERBOARD_KEY,
        'GT',
        String(rawScore),
        nickname
      ]);

      // Fetch fresh top 15 immediately so client can render updated rankings in one round-trip
      const raw = await redisCommand(redis, [
        'ZREVRANGE',
        LEADERBOARD_KEY,
        0,
        TOP_LIMIT - 1,
        'WITHSCORES'
      ]);
      const entries = parseTopEntries(raw);

      sendJson(res, 200, {
        ok: true,
        submitted: { nickname, score: rawScore },
        entries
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
