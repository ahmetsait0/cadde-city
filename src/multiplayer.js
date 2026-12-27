(function (CC) {
  'use strict';

  const MAX_PLAYERS = 4;
  const VALID_DISTANCES = [2, 4, 6];
  const VALID_RULES = ['stock', 'free'];
  const SUPABASE_ESM_CDN = 'https://esm.sh/@supabase/supabase-js@2';
  const JOIN_SYNC_WAIT_MS = 4500;
  const LOBBY_LEAVE_GRACE_MS = 2500;
  const RACE_LEAVE_GRACE_MS = 3500;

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
      this._knownMeta = new Map();
      this._pendingLeaves = new Map();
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
          heartbeatIntervalMs: 15000,
          timeout: 20000,
          params: { eventsPerSecond: 20 }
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
        let guestValidating = false;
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
          if (asHost || settled || guestValidating) return;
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
          // All checks passed: track our presence once!
          guestValidating = true;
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

        channel.on('presence', { event: 'join' }, ({ newPresences }) => {
          this._syncPlayersFromPresence();
          if (Array.isArray(newPresences)) {
            for (let i = 0; i < newPresences.length; i++) {
              const np = newPresences[i];
              if (np && np.id) this._cancelPendingLeave(np.id);
            }
          }
        });

        channel.on('presence', { event: 'leave' }, ({ currentPresences, leftPresences }) => {
          this._syncPlayersFromPresence();
          // CRITICAL: Phoenix Presence emits `leave` on EVERY channel.track() update (old phx_ref leaves while new phx_ref stays)!
          // If currentPresences is non-empty, the player NEVER disconnected — ignore!
          if (Array.isArray(currentPresences) && currentPresences.length > 0) return;
          const isInRace = this.settings.phase === 'racing' || this.settings.phase === 'countdown';
          const graceMs = isInRace ? RACE_LEAVE_GRACE_MS : LOBBY_LEAVE_GRACE_MS;
          if (Array.isArray(leftPresences)) {
            for (let i = 0; i < leftPresences.length; i++) {
              const lp = leftPresences[i];
              if (!lp || !lp.id || lp.id === this.myId) continue;
              // Double-check against synced presence map before treating as a real leave
              if (this.players.has(lp.id)) continue;
              // Absorb brief mobile/4G/WhatsApp-switch Presence drops before notifying or failing over Host
              // (Intentional exits still remove instantaneously at 0ms via `peer_left` broadcast!)
              this._schedulePendingLeave(lp.id, lp.nickname || 'Rakip', graceMs);
            }
          }
        });

        channel.on('broadcast', { event: 'peer_left' }, ({ payload }) => {
          if (!payload || !payload.id || payload.id === this.myId) return;
          this._cancelPendingLeave(payload.id);
          this.players.delete(payload.id);
          this._finalizePeerLeave(payload.id, payload.nickname || 'Rakip');
          this._checkHostFailover();
          this._emitLobbyUpdate();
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
          // Receiving live state cancels any transient Presence disconnect grace timer!
          this._cancelPendingLeave(payload.id);
          if (typeof this.cb.onPeerState === 'function') {
            this.cb.onPeerState(payload, this._knownMeta.get(payload.id) || this.players.get(payload.id) || null);
          }
        });

        channel.subscribe(async (status) => {
          if (status === 'SUBSCRIBED') {
            this.connected = true;
            if (settled) {
              // Automatic WebSocket reconnect after transient network/mobile drop: re-track our Presence cleanly!
              await this._trackPresence();
              this._syncPlayersFromPresence();
              return;
            }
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
            if (!settled) {
              finishErr('Supabase Realtime bağlantısı kurulamadı. URL/Key veya internet bağlantını kontrol et.');
            } else {
              this._emitStatus('⚠️ Bağlantı dalgalandı, yeniden bağlanılıyor...');
            }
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
        const info = {
          id: p.id,
          nickname: String(p.nickname || 'Sürücü').slice(0, 15),
          plate: String(p.plate || '').slice(0, 12),
          paintColor: String(p.paintColor || 'red'),
          stage: String(p.stage || 'STOK'),
          ready: !!p.ready,
          isHost: !!p.isHost,
          joinedAt: Number(p.joinedAt) || 0,
          roomMeta: p.roomMeta || null
        };
        this.players.set(p.id, info);
        this._knownMeta.set(p.id, info);
        this._cancelPendingLeave(p.id);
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
        const me = this.players.get(this.myId);
        if (me) {
          me.isHost = true;
          me.ready = true;
        }
        this._trackPresence();
        this._emitStatus('Oda kurucusu ayrıldı — yeni Oda Kurucusu sensin! 👑');
        this._emitLobbyUpdate();
        if (typeof this.cb.onHostPromoted === 'function') this.cb.onHostPromoted();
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

    async setRaceFinished() {
      if (!this.connected || !this.isHost) return;
      this.settings.phase = 'finished';
      await this._trackPresence();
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
      // Zero-ack low-latency broadcast (~14Hz called from main loop; swallow transient reconnect rejections)
      try {
        const res = this.channel.send({
          type: 'broadcast',
          event: 'player_state',
          payload: stateObj
        });
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch (e) {}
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

    _cancelPendingLeave(peerId) {
      const tid = this._pendingLeaves.get(peerId);
      if (tid) {
        clearTimeout(tid);
        this._pendingLeaves.delete(peerId);
      }
    }

    _clearAllPendingLeaves() {
      this._pendingLeaves.forEach(tid => clearTimeout(tid));
      this._pendingLeaves.clear();
    }

    _schedulePendingLeave(peerId, nick, graceMs = RACE_LEAVE_GRACE_MS) {
      if (this._pendingLeaves.has(peerId)) return;
      const tid = setTimeout(() => {
        this._pendingLeaves.delete(peerId);
        if (!this.connected || this.players.has(peerId)) return;
        this._finalizePeerLeave(peerId, nick);
        this._checkHostFailover();
        this._emitLobbyUpdate();
      }, graceMs);
      this._pendingLeaves.set(peerId, tid);
    }

    _finalizePeerLeave(peerId, nick) {
      if (typeof this.cb.onPeerLeave === 'function') {
        this.cb.onPeerLeave(peerId, nick);
      }
    }

    async ensurePresenceAlive() {
      if (!this.channel || !this.connected) return;
      try {
        if (this.client && this.client.realtime && typeof this.client.realtime.isConnected === 'function') {
          if (!this.client.realtime.isConnected()) {
            this.client.realtime.connect();
          }
        }
        const chState = this.channel.state;
        if (chState === 'closed' || chState === 'errored') {
          this.channel.subscribe();
          return;
        }
      } catch (e) {}
      await this._trackPresence();
    }

    async leaveRoom() {
      this._clearCountdown();
      this._clearAllPendingLeaves();
      const ch = this.channel;
      const wasConnected = this.connected;
      const leavingId = this.myId;
      const leavingNick = this.localMeta.nickname;

      if (ch && wasConnected) {
        try {
          ch.send({ type: 'broadcast', event: 'peer_left', payload: { id: leavingId, nickname: leavingNick } });
        } catch (e) {}
      }

      this.channel = null;
      this.connected = false;
      this.connecting = false;
      this.isHost = false;
      this.roomCode = '';
      this.players.clear();
      this._knownMeta.clear();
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

  // ==================== 3-CAR OPPONENT FIAT EGEA OBJECT POOL (ZERO-GC) ====================
  const OPP_POOL_SIZE = 3;
  const OPP_WHEEL_RADIUS = 0.324;

  function findPaintHex(paintId) {
    const list = (CC.CONFIG && CC.CONFIG.PAINT_COLORS) || [];
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === paintId) return list[i].hex;
    }
    return 0xdc2626;
  }

  function makeRoundedTagRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  class OpponentPool {
    constructor(scene, texFactory) {
      this.scene = scene;
      this.tf = texFactory;
      this.slots = [];
      this._glbAttached = false;

      // Shared geometries & materials built ONCE (Zero runtime allocations!)
      const shadowGeo = new THREE.PlaneGeometry(2.55, 5.25);
      shadowGeo.rotateX(-Math.PI / 2);
      const shadowMat = new THREE.MeshBasicMaterial({
        map: texFactory.getShadowTexture(),
        transparent: true,
        depthWrite: false
      });

      const plateGeo = new THREE.PlaneGeometry(0.54, 0.13);
      const fbBodyGeo = new THREE.BoxGeometry(1.86, 0.62, 4.38);
      const fbCabinGeo = new THREE.BoxGeometry(1.56, 0.56, 2.28);
      const fbWheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14);
      fbWheelGeo.rotateZ(Math.PI / 2);
      const fbGlassMat = new THREE.MeshStandardMaterial({ color: 0x0b1526, metalness: 0.82, roughness: 0.12 });
      const fbTireMat = new THREE.MeshStandardMaterial({ color: 0x11151d, roughness: 0.9 });
      const sigGeo = new THREE.BoxGeometry(0.18, 0.10, 0.08);
      const tailFbGeo = new THREE.BoxGeometry(0.42, 0.12, 0.06);
      const flameOuterGeo = new THREE.ConeGeometry(0.13, 0.82, 8);
      flameOuterGeo.rotateX(Math.PI / 2);
      const flameInnerGeo = new THREE.ConeGeometry(0.065, 0.48, 8);
      flameInnerGeo.rotateX(Math.PI / 2);
      const flameOuterMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const flameInnerMat = new THREE.MeshBasicMaterial({ color: 0xf0f9ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const lampHaloTex = texFactory.getLampHaloTexture();

      for (let i = 0; i < OPP_POOL_SIZE; i++) {
        const root = new THREE.Group();
        root.visible = false; // Layer 0 -> visible in main cam AND 30 FPS cockpit mirrors automatically
        scene.add(root);

        const bodyTilt = new THREE.Group();
        root.add(bodyTilt);

        const sh = new THREE.Mesh(shadowGeo, shadowMat);
        sh.position.y = 0.025;
        root.add(sh);

        const paintMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.58, roughness: 0.24, envMapIntensity: 1.0 });
        const headlightMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc, toneMapped: false });
        const tailMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, emissive: 0xdc1414, emissiveIntensity: 0.65, roughness: 0.35 });
        const sigMat = new THREE.MeshBasicMaterial({ color: 0xffa500, toneMapped: false });
        const plateMat = new THREE.MeshBasicMaterial({ map: texFactory.getLicensePlateTexture('68 AKS 068') });
        const flashHaloMat = new THREE.SpriteMaterial({
          map: lampHaloTex,
          color: 0xffffff,
          transparent: true,
          opacity: 0.0,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        });

        // Procedural low-poly Fiat Egea fallback (hidden once GLB clones attach)
        const fallbackBody = new THREE.Group();
        const lower = new THREE.Mesh(fbBodyGeo, paintMat);
        lower.position.y = 0.60;
        const cabin = new THREE.Mesh(fbCabinGeo, fbGlassMat);
        cabin.position.set(0, 1.15, 0.14);
        const fbTailL = new THREE.Mesh(tailFbGeo, tailMat);
        fbTailL.position.set(-0.62, 0.84, 2.20);
        const fbTailR = new THREE.Mesh(tailFbGeo, tailMat);
        fbTailR.position.set(0.62, 0.84, 2.20);
        fallbackBody.add(lower, cabin, fbTailL, fbTailR);
        bodyTilt.add(fallbackBody);

        const fallbackWheels = new THREE.Group();
        const fbWheelMeshes = [];
        const fbFrontPivots = [];
        const wCoords = [
          [-0.86, 0.34, -1.32, true],
          [0.86, 0.34, -1.32, true],
          [-0.86, 0.34, 1.32, false],
          [0.86, 0.34, 1.32, false]
        ];
        for (let wi = 0; wi < wCoords.length; wi++) {
          const [wx, wy, wz, isFront] = wCoords[wi];
          const piv = new THREE.Group();
          piv.position.set(wx, wy, wz);
          const wm = new THREE.Mesh(fbWheelGeo, fbTireMat);
          piv.add(wm);
          fallbackWheels.add(piv);
          fbWheelMeshes.push(wm);
          if (isFront) fbFrontPivots.push(piv);
        }
        root.add(fallbackWheels);

        // Customizable 68 AKS plates (front & rear flush to Fiat Tipo/Egea Sedan)
        const rearPlate = new THREE.Mesh(plateGeo, plateMat);
        rearPlate.position.set(0, 0.868, 2.295);
        rearPlate.rotation.set(-0.08, 0, 0);
        rearPlate.scale.set(0.92, 0.88, 1);
        bodyTilt.add(rearPlate);

        const frontPlate = new THREE.Mesh(plateGeo, plateMat);
        frontPlate.position.set(0, 0.468, -2.164);
        frontPlate.rotation.set(0, Math.PI, 0);
        frontPlate.scale.set(0.92, 0.86, 1);
        bodyTilt.add(frontPlate);

        // Amber Hazard / Dörtlü indicators (rear + front)
        const sigRL = new THREE.Mesh(sigGeo, sigMat);
        sigRL.position.set(-0.63, 0.895, 2.165);
        const sigRR = new THREE.Mesh(sigGeo, sigMat);
        sigRR.position.set(0.63, 0.895, 2.165);
        const sigFL = new THREE.Mesh(sigGeo, sigMat);
        sigFL.position.set(-0.70, 0.62, -2.155);
        const sigFR = new THREE.Mesh(sigGeo, sigMat);
        sigFR.position.set(0.70, 0.62, -2.155);
        sigRL.visible = sigRR.visible = sigFL.visible = sigFR.visible = false;
        bodyTilt.add(sigRL, sigRR, sigFL, sigFR);

        // High-beam Selektör glare sprites
        const flashL = new THREE.Sprite(flashHaloMat);
        flashL.position.set(-0.66, 0.66, -2.34);
        flashL.scale.set(2.35, 2.35, 1);
        const flashR = new THREE.Sprite(flashHaloMat);
        flashR.position.set(0.66, 0.66, -2.34);
        flashR.scale.set(2.35, 2.35, 1);
        bodyTilt.add(flashL, flashR);

        // Dual Nitro exhaust flames
        const nitroFlames = [];
        const flameXs = [-0.50, 0.50];
        for (let fi = 0; fi < flameXs.length; fi++) {
          const fg = new THREE.Group();
          fg.position.set(flameXs[fi], 0.24, 2.68);
          const fOut = new THREE.Mesh(flameOuterGeo, flameOuterMat);
          fOut.position.z = 0.22;
          const fIn = new THREE.Mesh(flameInnerGeo, flameInnerMat);
          fIn.position.z = 0.14;
          fg.add(fOut, fIn);
          fg.visible = false;
          bodyTilt.add(fg);
          nitroFlames.push(fg);
        }

        // Overhead Nick + Distance Sprite (256x64 cached canvas — redrawn ONLY when string changes!)
        const labelCanvas = document.createElement('canvas');
        labelCanvas.width = 256;
        labelCanvas.height = 64;
        const labelCtx = labelCanvas.getContext('2d');
        const labelTex = new THREE.CanvasTexture(labelCanvas);
        if (typeof texFactory.crisp === 'function') texFactory.crisp(labelTex);
        const labelMat = new THREE.SpriteMaterial({
          map: labelTex,
          transparent: true,
          depthTest: false,
          depthWrite: false
        });
        const labelSprite = new THREE.Sprite(labelMat);
        labelSprite.position.set(0, 2.12, 0);
        labelSprite.scale.set(2.85, 0.72, 1);
        labelSprite.renderOrder = 12;
        root.add(labelSprite);

        this.slots.push({
          index: i,
          root,
          bodyTilt,
          paintMat,
          headlightMat,
          tailMat,
          sigMat,
          plateMat,
          flashHaloMat,
          fallbackBody,
          fallbackWheels,
          sigMeshes: [sigRL, sigRR, sigFL, sigFR],
          nitroFlames,
          wheelMeshes: fbWheelMeshes,
          frontPivots: fbFrontPivots,
          glbWheelsGroup: null,
          glbTailMats: [],
          labelCanvas,
          labelCtx,
          labelTex,
          labelSprite,
          // Runtime state (Zero-GC scalar fields)
          active: false,
          peerId: '',
          nickname: '',
          plate: '',
          paintColor: '',
          stage: 'STOK',
          hasPacket: false,
          lastPacketMs: 0,
          targetX: 1.8,
          targetZ: 0,
          targetSteer: 0,
          targetSpeed: 0,
          renderX: 1.8,
          renderZ: 0,
          renderSteer: 0,
          renderRoll: 0,
          wheelSpin: 0,
          flash: false,
          brake: false,
          hazard: false,
          nitro: false,
          crashed: false,
          finished: false,
          finishTime: 0,
          lastRelZ: 0,
          lastLabelKey: ''
        });
      }

      if (typeof CC.onEgeaGlbReady === 'function') {
        CC.onEgeaGlbReady((tpl) => this._attachGlbAll(tpl));
      }
    }

    _attachGlbAll(tpl) {
      if (this._glbAttached || !tpl) return;
      this._glbAttached = true;

      for (let i = 0; i < this.slots.length; i++) {
        const slot = this.slots[i];
        const model = tpl.clone(true);
        const chassisNode = model.getObjectByName('Chassis') || model;
        const wheelSpecs = [
          ['Wheel_FL', true],
          ['Wheel_FR', true],
          ['Wheel_RL', false],
          ['Wheel_RR', false]
        ];
        const foundWheels = [];
        for (let wi = 0; wi < wheelSpecs.length; wi++) {
          const wObj = model.getObjectByName(wheelSpecs[wi][0]);
          if (wObj) foundWheels.push({ node: wObj, isFront: wheelSpecs[wi][1] });
        }

        slot.glbTailMats.length = 0;
        const tailMap = new Map();
        model.traverse((child) => {
          if (!child.isMesh || !child.material) return;
          const mName = (child.material.name || '').toLowerCase();
          if (mName === 'body') {
            child.material = slot.paintMat;
          } else if (mName === 'white_led') {
            child.material = slot.headlightMat;
          } else if (mName === 'r_glass') {
            let cloned = tailMap.get(child.material);
            if (!cloned) {
              cloned = child.material.clone();
              cloned.emissive = new THREE.Color(0xdc1414);
              cloned.emissiveIntensity = 0.65;
              cloned.envMapIntensity = 0.75;
              tailMap.set(child.material, cloned);
              slot.glbTailMats.push(cloned);
            }
            child.material = cloned;
          } else if (mName === 'd_glass') {
            child.material.transparent = true;
            child.material.opacity = 0.90;
          } else if (mName === 'glass') {
            child.material.transparent = true;
            child.material.depthWrite = false;
          }
        });

        if (chassisNode.parent) chassisNode.parent.remove(chassisNode);
        slot.bodyTilt.add(chassisNode);

        if (foundWheels.length === 4) {
          const wg = new THREE.Group();
          slot.root.add(wg);
          slot.glbWheelsGroup = wg;
          slot.wheelMeshes = [];
          slot.frontPivots = [];
          for (let wi = 0; wi < foundWheels.length; wi++) {
            const { node, isFront } = foundWheels[wi];
            const pos = node.position.clone();
            if (node.parent) node.parent.remove(node);
            node.position.set(0, 0, 0);
            const piv = new THREE.Group();
            piv.position.copy(pos);
            piv.add(node);
            wg.add(piv);
            slot.wheelMeshes.push(node);
            if (isFront) slot.frontPivots.push(piv);
          }
        }

        slot.fallbackBody.visible = false;
        slot.fallbackWheels.visible = false;
      }
    }

    _drawLabel(slot, nick, distText, isFinished) {
      const key = `${nick}|${distText}|${isFinished ? 1 : 0}`;
      if (slot.lastLabelKey === key) return;
      slot.lastLabelKey = key;

      const g = slot.labelCtx;
      g.clearRect(0, 0, 256, 64);

      makeRoundedTagRect(g, 10, 10, 236, 44, 16);
      g.fillStyle = isFinished ? 'rgba(20, 83, 45, 0.88)' : 'rgba(9, 14, 28, 0.82)';
      g.fill();
      g.lineWidth = 2.5;
      g.strokeStyle = isFinished ? 'rgba(74, 222, 128, 0.92)' : 'rgba(56, 189, 248, 0.85)';
      g.stroke();

      g.font = '800 22px "Segoe UI", system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#f8fafc';
      const label = `${nick.slice(0, 10)} • ${distText}`;
      g.fillText(label, 128, 33, 218);

      slot.labelTex.needsUpdate = true;
    }

    _clearSlot(slot) {
      slot.active = false;
      slot.peerId = '';
      slot.hasPacket = false;
      slot.lastPacketMs = 0;
      slot.flash = false;
      slot.brake = false;
      slot.hazard = false;
      slot.nitro = false;
      slot.crashed = false;
      slot.finished = false;
      slot.finishTime = 0;
      slot.lastLabelKey = '';
      slot.root.visible = false;
      slot.bodyTilt.visible = true;
      slot.flashHaloMat.opacity = 0;
      for (let i = 0; i < slot.nitroFlames.length; i++) slot.nitroFlames[i].visible = false;
      for (let i = 0; i < slot.sigMeshes.length; i++) slot.sigMeshes[i].visible = false;
    }

    syncRoster(remotePlayers, startXMap) {
      const list = Array.isArray(remotePlayers) ? remotePlayers.slice(0, OPP_POOL_SIZE) : [];
      const keepIds = new Set();
      for (let i = 0; i < list.length; i++) {
        if (list[i] && list[i].id) keepIds.add(list[i].id);
      }

      // Release slots no longer in room
      for (let i = 0; i < this.slots.length; i++) {
        const s = this.slots[i];
        if (s.active && !keepIds.has(s.peerId)) this._clearSlot(s);
      }

      // Bind each remote player into existing or free slot
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (!p || !p.id) continue;
        let slot = null;
        for (let k = 0; k < this.slots.length; k++) {
          if (this.slots[k].active && this.slots[k].peerId === p.id) { slot = this.slots[k]; break; }
        }
        if (!slot) {
          for (let k = 0; k < this.slots.length; k++) {
            if (!this.slots[k].active) { slot = this.slots[k]; break; }
          }
        }
        if (!slot) break;

        slot.active = true;
        slot.peerId = p.id;
        slot.nickname = String(p.nickname || 'Rakip').slice(0, 15);
        slot.stage = String(p.stage || 'STOK');

        const nextPaint = String(p.paintColor || 'red');
        if (slot.paintColor !== nextPaint) {
          slot.paintColor = nextPaint;
          slot.paintMat.color.setHex(findPaintHex(nextPaint));
        }

        const nextPlate = String(p.plate || '68 AKS 068');
        if (slot.plate !== nextPlate) {
          slot.plate = nextPlate;
          slot.plateMat.map = this.tf.getLicensePlateTexture(nextPlate);
          slot.plateMat.needsUpdate = true;
        }

        if (!slot.hasPacket) {
          const sx = (startXMap && typeof startXMap[p.id] === 'number') ? startXMap[p.id] : 5.4;
          slot.targetX = slot.renderX = sx;
          slot.targetZ = slot.renderZ = 0;
          slot.targetSteer = slot.renderSteer = 0;
          slot.targetSpeed = 0;
          slot.renderRoll = 0;
          slot.lastPacketMs = performance.now();
          slot.root.visible = true;
          this._drawLabel(slot, slot.nickname, 'HAZIR', false);
        }
      }
    }

    applyPeerState(pkt, peerMeta = null) {
      if (!pkt || !pkt.id) return;
      let slot = null;
      for (let i = 0; i < this.slots.length; i++) {
        if (this.slots[i].active && this.slots[i].peerId === pkt.id) { slot = this.slots[i]; break; }
      }
      // Auto-rebind if peer recovered after a transient disconnect blip during an active race!
      if (!slot) {
        for (let i = 0; i < this.slots.length; i++) {
          if (!this.slots[i].active) { slot = this.slots[i]; break; }
        }
        if (!slot) return;
        slot.active = true;
        slot.peerId = pkt.id;
        slot.hasPacket = false;
        slot.nickname = String((peerMeta && peerMeta.nickname) || 'Rakip').slice(0, 15);
        slot.stage = String((peerMeta && peerMeta.stage) || 'STOK');
        const nextPaint = String((peerMeta && peerMeta.paintColor) || 'red');
        if (slot.paintColor !== nextPaint) {
          slot.paintColor = nextPaint;
          slot.paintMat.color.setHex(findPaintHex(nextPaint));
        }
        const nextPlate = String((peerMeta && peerMeta.plate) || '68 AKS 068');
        if (slot.plate !== nextPlate) {
          slot.plate = nextPlate;
          slot.plateMat.map = this.tf.getLicensePlateTexture(nextPlate);
          slot.plateMat.needsUpdate = true;
        }
      }

      const x = Number(pkt.x);
      const z = Number(pkt.z);
      const spd = Number(pkt.speed);
      const str = Number(pkt.steer);
      slot.targetX = Number.isFinite(x) ? (x < -7.2 ? -7.2 : x > 7.2 ? 7.2 : x) : slot.targetX;
      slot.targetZ = Number.isFinite(z) && z >= 0 ? z : slot.targetZ;
      slot.targetSpeed = Number.isFinite(spd) ? (spd < -40 ? -40 : spd > 380 ? 380 : spd) : slot.targetSpeed;
      slot.targetSteer = Number.isFinite(str) ? (str < -1 ? -1 : str > 1 ? 1 : str) : slot.targetSteer;
      slot.flash = !!pkt.flash;
      slot.brake = !!pkt.brake;
      slot.hazard = !!pkt.hazard;
      slot.nitro = !!pkt.nitro;
      slot.crashed = !!pkt.crashed;
      slot.finished = !!pkt.finished;
      slot.finishTime = Number(pkt.finishTime) || 0;
      slot.lastPacketMs = performance.now();

      if (!slot.hasPacket) {
        slot.renderX = slot.targetX;
        slot.renderZ = slot.targetZ;
        slot.renderSteer = slot.targetSteer;
        slot.hasPacket = true;
      }
    }

    removePeer(peerId) {
      for (let i = 0; i < this.slots.length; i++) {
        if (this.slots[i].active && this.slots[i].peerId === peerId) {
          this._clearSlot(this.slots[i]);
        }
      }
    }

    hideAll() {
      for (let i = 0; i < this.slots.length; i++) {
        this._clearSlot(this.slots[i]);
      }
    }

    update(dt, nowSec, myWorldZ) {
      const M = CC.MathUtil;
      const nowMs = performance.now();
      const blink = Math.floor(nowSec * 6.5) % 2 === 0;
      const crashBlink = Math.floor(nowSec * 18) % 2 === 0;

      for (let i = 0; i < this.slots.length; i++) {
        const slot = this.slots[i];
        if (!slot.active) continue;

        // Dead reckoning capped at 180ms + exponential smoothing (Zero-GC!)
        const dtSince = slot.hasPacket ? Math.min(0.18, Math.max(0, (nowMs - slot.lastPacketMs) * 0.001)) : 0;
        const predZ = slot.hasPacket ? (slot.targetZ + (slot.targetSpeed / 3.6) * dtSince) : slot.targetZ;
        if (Math.abs(predZ - slot.renderZ) > 95) {
          slot.renderZ = predZ;
        } else {
          slot.renderZ = M.expDamp(slot.renderZ, predZ, 12, dt);
        }
        slot.renderX = M.expDamp(slot.renderX, slot.targetX, 14, dt);
        slot.renderSteer = M.expDamp(slot.renderSteer, slot.targetSteer, 14, dt);

        // Player faces -Z, so opponent ahead has negative relZ
        const relZ = -(slot.renderZ - myWorldZ);
        slot.lastRelZ = relZ;
        const inView = relZ > -380 && relZ < 140;
        slot.root.visible = inView;
        if (!inView) continue;

        slot.root.position.set(slot.renderX, 0, relZ);
        slot.renderRoll = M.expDamp(slot.renderRoll, -slot.renderSteer * 0.085, 11, dt);
        slot.bodyTilt.rotation.z = slot.renderRoll;
        slot.bodyTilt.visible = slot.crashed ? crashBlink : true;

        // Wheel spin & steering
        slot.wheelSpin -= (slot.targetSpeed / 3.6) * dt / OPP_WHEEL_RADIUS;
        for (let wi = 0; wi < slot.wheelMeshes.length; wi++) {
          slot.wheelMeshes[wi].rotation.x = slot.wheelSpin;
        }
        const fAng = -slot.renderSteer * 0.32;
        for (let wi = 0; wi < slot.frontPivots.length; wi++) {
          slot.frontPivots[wi].rotation.y = fAng;
        }

        // Brake lights (independent per opponent slot!)
        const tailInt = slot.brake ? 2.6 : 0.65;
        slot.tailMat.color.setHex(slot.brake ? 0xff4545 : 0x991b1b);
        slot.tailMat.emissiveIntensity = tailInt;
        for (let ti = 0; ti < slot.glbTailMats.length; ti++) {
          slot.glbTailMats[ti].emissiveIntensity = tailInt;
        }

        // Selektör flash
        slot.flashHaloMat.opacity = slot.flash ? 0.95 : 0.0;
        slot.headlightMat.color.setHex(slot.flash ? 0xffffff : 0xfff8dc);

        // Hazard / Dörtlü indicators (also blinks while recovering from a crash)
        const hzOn = (slot.hazard || slot.crashed) && blink;
        for (let si = 0; si < slot.sigMeshes.length; si++) {
          slot.sigMeshes[si].visible = hzOn;
        }

        // Nitro exhaust flames (deterministic sine flicker — Zero-GC)
        for (let fi = 0; fi < slot.nitroFlames.length; fi++) {
          const fg = slot.nitroFlames[fi];
          fg.visible = slot.nitro;
          if (slot.nitro) {
            const flick = 1.05 + Math.sin(nowSec * 46 + i * 2.1 + fi * 1.4) * 0.32;
            fg.scale.set(1.0, 1.0, flick);
          }
        }

        // Overhead Nick + Distance delta label (canvas redrawn ONLY when integer delta changes!)
        const diffM = Math.round(slot.renderZ - myWorldZ);
        let distText;
        if (slot.finished) {
          distText = '🏁 BİTTİ';
        } else if (diffM > 0) {
          distText = '+' + diffM + 'm';
        } else if (diffM < 0) {
          distText = diffM + 'm';
        } else {
          distText = 'YAN YANA';
        }
        this._drawLabel(slot, slot.nickname, distText, slot.finished);
      }
    }

    getActiveSlots() {
      return this.slots;
    }
  }

  CC.OpponentPool = OpponentPool;
})(window.CaddeCity = window.CaddeCity || {});
