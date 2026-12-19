(function (CC) {
  'use strict';

  const MAX_PLAYERS = 4;
  const VALID_DISTANCES = [2, 4, 6];
  const VALID_RULES = ['stock', 'free'];
  const SUPABASE_ESM_CDN = 'https://esm.sh/@supabase/supabase-js@2';
  const JOIN_SYNC_WAIT_MS = 1800;

  let _supabaseModPromise = null;

  function loadSupabaseModule() {
    if (_supabaseModPromise) return _supabaseModPromise;
    // Dynamic ESM import (lazy-loaded ONLY when Online mode is used; 0ms impact on Single Player boot)
    _supabaseModPromise = import(SUPABASE_ESM_CDN).catch((err) => {
      _supabaseModPromise = null;
      throw err;
    });
    return _supabaseModPromise;
  }

  function randomClientId() {
    try {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return 'p_' + crypto.randomUUID().slice(0, 10);
      }
    } catch (e) {}
    return 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  }

  function randomRoomCode() {
    return String(1000 + Math.floor(Math.random() * 9000));
  }

  function randomSeed() {
    return (1 + Math.floor(Math.random() * 2147483640)) >>> 0;
  }

  function sanitizeRoomCode(raw) {
    if (typeof raw !== 'string' && typeof raw !== 'number') return '';
    const digits = String(raw).replace(/\D/g, '').slice(0, 4);
    return digits.length === 4 ? digits : '';
  }

  class MultiplayerManager {
    constructor(callbacks = {}) {
      this.cb = callbacks;
      this.client = null;
      this.channel = null;

      this.myId = randomClientId();
      this.roomCode = '';
      this.connected = false;
      this.connecting = false;
      this.isHost = false;
      this.joinedAt = 0;

      // Authoritative Room Settings (controlled by Host, synced via Presence + Broadcast)
      this.settings = {
        rule: 'stock',     // 'stock' | 'free'
        distanceKm: 2,     // 2 | 4 | 6
        seed: 0,
        phase: 'lobby'     // 'lobby' | 'countdown' | 'racing' | 'finished'
      };

      // Local player metadata (shared once via Presence, NEVER repeated in 18Hz player_state!)
      this.localMeta = {
        id: this.myId,
        nickname: 'Sürücü',
        plate: '68 AKS 068',
        paintColor: 'red',
        stage: 'STOK',
        ready: false
      };

      // Map<playerId, playerPresenceInfo>
      this.players = new Map();
      this._countdownTimer = null;
      this._countdownEndMs = 0;
      this._lastCountdownTick = -1;
      this._destroyed = false;
    }

    static getUrlRoomCode() {
      try {
        const params = new URLSearchParams(window.location.search || '');
        return sanitizeRoomCode(params.get('room') || '');
      } catch (e) {
        return '';
      }
    }

    static sanitizeRoomCode(raw) {
      return sanitizeRoomCode(raw);
    }

    getShareUrl() {
      if (!this.roomCode) return '';
      try {
        const u = new URL(window.location.href);
        u.searchParams.set('room', this.roomCode);
        return u.toString();
      } catch (e) {
        return `?room=${this.roomCode}`;
      }
    }

    isConfigured() {
      return typeof CC.isSupabaseConfigured === 'function' && CC.isSupabaseConfigured();
    }

    async _ensureClient() {
      if (this.client) return this.client;
      if (!this.isConfigured()) {
        throw new Error('Bağlantı yapılandırılmadı. src/supabaseConfig.js içine Supabase URL ve Anon Key ekle.');
      }
      const mod = await loadSupabaseModule();
      if (!mod || typeof mod.createClient !== 'function') {
        throw new Error('Supabase istemcisi yüklenemedi (internet bağlantını kontrol et).');
      }
      const cfg = CC.SUPABASE_CONFIG;
      this.client = mod.createClient(cfg.url.trim(), cfg.anonKey.trim(), {
        realtime: {
          params: { eventsPerSecond: 30 }
        }
      });
      return this.client;
    }

    setLocalProfile(profile) {
      if (!profile) return;
      if (typeof profile.nickname === 'string' && profile.nickname.trim()) {
        this.localMeta.nickname = profile.nickname.trim().slice(0, 15);
      }
      if (typeof profile.plate === 'string') {
        this.localMeta.plate = profile.plate.trim().slice(0, 12);
      }
      if (typeof profile.paintColor === 'string' && profile.paintColor) {
        this.localMeta.paintColor = profile.paintColor;
      }
      if (typeof profile.stage === 'string' && profile.stage) {
        this.localMeta.stage = profile.stage;
      }
    }

    _buildPresencePayload() {
      const payload = {
        id: this.myId,
        nickname: this.localMeta.nickname,
        plate: this.localMeta.plate,
        paintColor: this.localMeta.paintColor,
        stage: this.localMeta.stage,
        ready: !!this.localMeta.ready,
        isHost: !!this.isHost,
        joinedAt: this.joinedAt
      };
      if (this.isHost) {
        payload.roomMeta = {
          rule: this.settings.rule,
          distanceKm: this.settings.distanceKm,
          seed: this.settings.seed,
          phase: this.settings.phase
        };
      }
      return payload;
    }

    async _trackPresence() {
      if (!this.channel || !this.connected) return;
      try {
        await this.channel.track(this._buildPresencePayload());
      } catch (e) {}
    }

    getPlayerList() {
      const arr = Array.from(this.players.values());
      arr.sort((a, b) => {
        if (a.isHost && !b.isHost) return -1;
        if (!a.isHost && b.isHost) return 1;
        if ((a.joinedAt || 0) !== (b.joinedAt || 0)) return (a.joinedAt || 0) - (b.joinedAt || 0);
        return String(a.id).localeCompare(String(b.id));
      });
      return arr;
    }

    getRemotePlayers() {
      return this.getPlayerList().filter(p => p.id !== this.myId);
    }

    canStartRace() {
      if (!this.isHost || !this.connected || this.settings.phase !== 'lobby') return false;
      const list = this.getPlayerList();
      return list.length >= 2;
    }

    async createRoom(profile) {
      await this.leaveRoom();
      this.setLocalProfile(profile);
      this.connecting = true;
      this._emitStatus('Oda kuruluyor...');

      try {
        const client = await this._ensureClient();
        const code = randomRoomCode();
        this.roomCode = code;
        this.isHost = true;
        this.joinedAt = Date.now();
        this.localMeta.ready = true;
        this.settings = {
          rule: 'stock',
          distanceKm: 2,
          seed: randomSeed(),
          phase: 'lobby'
        };

        await this._subscribeChannel(client, code, true);
        this.connecting = false;
        this._emitLobbyUpdate();
        return { ok: true, code };
      } catch (err) {
        this.connecting = false;
        await this.leaveRoom();
        return { ok: false, error: (err && err.message) || 'Oda kurulamadı.' };
      }
    }

    async joinRoom(rawCode, profile) {
      const code = sanitizeRoomCode(rawCode);
      if (!code) {
        return { ok: false, error: 'Lütfen 4 haneli geçerli bir oda kodu gir.' };
      }
      await this.leaveRoom();
      this.setLocalProfile(profile);
      this.connecting = true;
      this._emitStatus(`Oda #${code} aranıyor...`);

      try {
        const client = await this._ensureClient();
        this.roomCode = code;
        this.isHost = false;
        this.joinedAt = Date.now();
        this.localMeta.ready = false;
        this.settings = {
          rule: 'stock',
          distanceKm: 2,
          seed: 0,
          phase: 'lobby'
        };

        await this._subscribeChannel(client, code, false);
        this.connecting = false;
        this._emitLobbyUpdate();
        return { ok: true, code };
      } catch (err) {
        this.connecting = false;
        await this.leaveRoom();
        return { ok: false, error: (err && err.message) || 'Odaya katılınamadı.' };
      }
    }

    _subscribeChannel(client, code, asHost) {
      return new Promise((resolve, reject) => {
        let settled = false;
        let syncCheckTid = null;

        const finishErr = (msg) => {
          if (settled) return;
          settled = true;
          if (syncCheckTid) { clearTimeout(syncCheckTid); syncCheckTid = null; }
          reject(new Error(msg));
        };
        const finishOk = () => {
          if (settled) return;
          settled = true;
          if (syncCheckTid) { clearTimeout(syncCheckTid); syncCheckTid = null; }
          resolve();
        };

        const channel = client.channel(`room:${code}`, {
          config: {
            broadcast: { self: false, ack: false },
            presence: { key: this.myId }
          }
        });
        this.channel = channel;

        const validateGuestRoomState = () => {
          if (asHost || settled) return;
          const state = channel.presenceState() || {};
          const existing = [];
          for (const key of Object.keys(state)) {
            const arr = state[key];
            if (Array.isArray(arr) && arr.length > 0) {
              const p = arr[0];
              if (p && p.id !== this.myId) existing.push(p);
            }
          }
          if (existing.length === 0) return; // wait a bit for sync or timeout

          if (existing.length >= MAX_PLAYERS) {
            finishErr(`Oda #${code} dolu (maks. ${MAX_PLAYERS} oyuncu).`);
            return;
          }
          const hostPeer = existing.find(p => p.isHost && p.roomMeta) || existing.find(p => p.roomMeta);
          if (hostPeer && hostPeer.roomMeta) {
            const rm = hostPeer.roomMeta;
            if (rm.phase && rm.phase !== 'lobby') {
              finishErr(`Oda #${code} yarışı zaten başlamış.`);
              return;
            }
            this._applySettings(rm);
          }
          // All checks passed: track our presence now!
          this._trackPresence().then(() => {
            this._syncPlayersFromPresence();
            finishOk();
          });
        };

        channel.on('presence', { event: 'sync' }, () => {
          if (!asHost && !settled) {
            validateGuestRoomState();
          } else {
            this._syncPlayersFromPresence();
          }
        });

        channel.on('presence', { event: 'leave' }, ({ leftPresences }) => {
          this._syncPlayersFromPresence();
          if (Array.isArray(leftPresences)) {
            for (let i = 0; i < leftPresences.length; i++) {
              const lp = leftPresences[i];
              if (lp && lp.id && lp.id !== this.myId && typeof this.cb.onPeerLeave === 'function') {
                this.cb.onPeerLeave(lp.id, lp.nickname || 'Rakip');
              }
            }
          }
          this._checkHostFailover();
        });

        channel.on('broadcast', { event: 'room_settings' }, ({ payload }) => {
          if (!payload) return;
          this._applySettings(payload);
          this._emitLobbyUpdate();
        });

        channel.on('broadcast', { event: 'race_start' }, ({ payload }) => {
          if (!payload) return;
          this._handleRaceStartPayload(payload);
        });

        channel.on('broadcast', { event: 'race_rematch' }, ({ payload }) => {
          this._handleRematchPayload(payload || {});
        });

        channel.on('broadcast', { event: 'player_state' }, ({ payload }) => {
          if (!payload || !payload.id || payload.id === this.myId) return;
          if (typeof this.cb.onPeerState === 'function') {
            this.cb.onPeerState(payload);
          }
        });

        channel.subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            this.connected = true;
            if (asHost) {
              await this._trackPresence();
              this._syncPlayersFromPresence();
              finishOk();
            } else {
              // Give Presence sync up to JOIN_SYNC_WAIT_MS to detect existing room host
              validateGuestRoomState();
              if (!settled) {
                syncCheckTid = setTimeout(() => {
                  if (settled) return;
                  const state = channel.presenceState() || {};
                  const otherCount = Object.keys(state).filter(k => k !== this.myId).length;
                  if (otherCount === 0) {
                    finishErr(`Oda #${code} bulunamadı. Kodu kontrol et veya yeni oda kur.`);
                  } else {
                    validateGuestRoomState();
                    if (!settled) {
                      this._trackPresence().then(() => {
                        this._syncPlayersFromPresence();
                        finishOk();
                      });
                    }
                  }
                }, JOIN_SYNC_WAIT_MS);
              }
            }
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            finishErr('Supabase Realtime bağlantısı kurulamadı. URL/Key veya internet bağlantını kontrol et.');
          }
        });
      });
    }

    _applySettings(rm) {
      if (!rm || typeof rm !== 'object') return;
      if (VALID_RULES.includes(rm.rule)) this.settings.rule = rm.rule;
      const dist = Number(rm.distanceKm);
      if (VALID_DISTANCES.includes(dist)) this.settings.distanceKm = dist;
      const seed = Number(rm.seed);
      if (Number.isFinite(seed) && seed > 0) this.settings.seed = (seed >>> 0);
      if (typeof rm.phase === 'string') this.settings.phase = rm.phase;
    }

    _syncPlayersFromPresence() {
      if (!this.channel) return;
      const state = this.channel.presenceState() || {};
      this.players.clear();
      let hostMeta = null;
      for (const key of Object.keys(state)) {
        const arr = state[key];
        if (!Array.isArray(arr) || arr.length === 0) continue;
        const p = arr[0];
        if (!p || !p.id) continue;
        this.players.set(p.id, {
          id: p.id,
          nickname: String(p.nickname || 'Sürücü').slice(0, 15),
          plate: String(p.plate || '').slice(0, 12),
          paintColor: String(p.paintColor || 'red'),
          stage: String(p.stage || 'STOK'),
          ready: !!p.ready,
          isHost: !!p.isHost,
          joinedAt: Number(p.joinedAt) || 0,
          roomMeta: p.roomMeta || null
        });
        if (p.isHost && p.roomMeta) hostMeta = p.roomMeta;
      }
      if (!this.isHost && hostMeta) {
        this._applySettings(hostMeta);
      }
      this._emitLobbyUpdate();
    }

    _checkHostFailover() {
      if (!this.connected || this.isHost) return;
      const list = this.getPlayerList();
      if (list.length === 0) return;
      const hasHost = list.some(p => p.isHost);
      if (hasHost) return;

      // Deterministic election: earliest joinedAt (tie-broken by id) becomes new Host
      const sorted = list.slice().sort((a, b) => {
        if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
        return String(a.id).localeCompare(String(b.id));
      });
      if (sorted[0] && sorted[0].id === this.myId) {
        this.isHost = true;
        this.localMeta.ready = true;
        if (!this.settings.seed) this.settings.seed = randomSeed();
        this._trackPresence();
        this._emitStatus('Oda kurucusu ayrıldı — yeni Oda Kurucusu sensin! 👑');
        this._emitLobbyUpdate();
      }
    }

    async setReady(ready) {
      if (!this.connected || this.isHost) return;
      this.localMeta.ready = !!ready;
      await this._trackPresence();
      this._emitLobbyUpdate();
    }

    async updateHostSettings(patch) {
      if (!this.connected || !this.isHost || this.settings.phase !== 'lobby') return;
      this._applySettings(patch);
      await this._trackPresence();
      this._broadcast('room_settings', {
        rule: this.settings.rule,
        distanceKm: this.settings.distanceKm,
        seed: this.settings.seed,
        phase: this.settings.phase
      });
      this._emitLobbyUpdate();
    }

    async startRace() {
      if (!this.canStartRace()) return false;
      const nextSeed = this.settings.seed || randomSeed();
      this.settings.seed = nextSeed;
      this.settings.phase = 'countdown';
      await this._trackPresence();

      const payload = {
        seed: nextSeed,
        rule: this.settings.rule,
        distanceKm: this.settings.distanceKm,
        countdownSec: 3,
        issuedAt: Date.now()
      };
      this._broadcast('race_start', payload);
      this._handleRaceStartPayload(payload);
      return true;
    }

    _handleRaceStartPayload(payload) {
      this._applySettings({
        seed: payload.seed,
        rule: payload.rule,
        distanceKm: payload.distanceKm,
        phase: 'countdown'
      });
      this._clearCountdown();

      const countdownSec = Math.max(1, Math.min(5, Number(payload.countdownSec) || 3));
      this._countdownEndMs = performance.now() + countdownSec * 1000;
      this._lastCountdownTick = -1;

      if (typeof this.cb.onCountdownStart === 'function') {
        this.cb.onCountdownStart({
          seed: this.settings.seed,
          rule: this.settings.rule,
          distanceKm: this.settings.distanceKm,
          players: this.getPlayerList()
        });
      }

      const step = () => {
        const remMs = this._countdownEndMs - performance.now();
        if (remMs <= 0) {
          this._clearCountdown();
          this.settings.phase = 'racing';
          if (this.isHost) this._trackPresence();
          if (typeof this.cb.onCountdownTick === 'function') this.cb.onCountdownTick(0, 'GAZ!');
          if (typeof this.cb.onRaceGo === 'function') {
            this.cb.onRaceGo({
              seed: this.settings.seed,
              rule: this.settings.rule,
              distanceKm: this.settings.distanceKm,
              players: this.getPlayerList()
            });
          }
          return;
        }
        const sec = Math.ceil(remMs / 1000);
        if (sec !== this._lastCountdownTick) {
          this._lastCountdownTick = sec;
          if (typeof this.cb.onCountdownTick === 'function') this.cb.onCountdownTick(sec, String(sec));
        }
        this._countdownTimer = setTimeout(step, 50);
      };
      step();
    }

    async requestRematch() {
      if (!this.connected) return;
      this._clearCountdown();
      if (this.isHost) {
        this.settings.seed = randomSeed();
        this.settings.phase = 'lobby';
        this.localMeta.ready = true;
        await this._trackPresence();
        this._broadcast('race_rematch', { seed: this.settings.seed });
      } else {
        this.localMeta.ready = false;
        this.settings.phase = 'lobby';
        await this._trackPresence();
      }
      this._emitLobbyUpdate();
      if (typeof this.cb.onRematch === 'function') this.cb.onRematch();
    }

    _handleRematchPayload(payload) {
      this._clearCountdown();
      this.settings.phase = 'lobby';
      if (payload && payload.seed) this.settings.seed = (Number(payload.seed) >>> 0);
      if (!this.isHost) this.localMeta.ready = false;
      this._trackPresence();
      this._emitLobbyUpdate();
      if (typeof this.cb.onRematch === 'function') this.cb.onRematch();
    }

    sendPlayerState(stateObj) {
      if (!this.channel || !this.connected) return;
      // Zero-ack low-latency broadcast (~15-20Hz called from main loop in Phase 2)
      this.channel.send({
        type: 'broadcast',
        event: 'player_state',
        payload: stateObj
      });
    }

    _broadcast(event, payload) {
      if (!this.channel || !this.connected) return;
      try {
        this.channel.send({ type: 'broadcast', event, payload });
      } catch (e) {}
    }

    _clearCountdown() {
      if (this._countdownTimer) {
        clearTimeout(this._countdownTimer);
        this._countdownTimer = null;
      }
    }

    async leaveRoom() {
      this._clearCountdown();
      const ch = this.channel;
      this.channel = null;
      this.connected = false;
      this.connecting = false;
      this.isHost = false;
      this.roomCode = '';
      this.players.clear();
      this.settings.phase = 'lobby';
      this.localMeta.ready = false;

      if (ch && this.client) {
        try { await ch.untrack(); } catch (e) {}
        try { await this.client.removeChannel(ch); } catch (e) {}
      }
      this._emitLobbyUpdate();
    }

    _emitLobbyUpdate() {
      if (typeof this.cb.onLobbyUpdate === 'function') {
        this.cb.onLobbyUpdate({
          connected: this.connected,
          connecting: this.connecting,
          roomCode: this.roomCode,
          isHost: this.isHost,
          myId: this.myId,
          ready: this.localMeta.ready,
          settings: Object.assign({}, this.settings),
          players: this.getPlayerList(),
          canStart: this.canStartRace()
        });
      }
    }

    _emitStatus(msg) {
      if (typeof this.cb.onStatus === 'function') this.cb.onStatus(msg);
    }
  }

  CC.MultiplayerManager = MultiplayerManager;
})(window.CaddeCity = window.CaddeCity || {});
