(function (CC) {
  'use strict';

  const CFG = CC.CONFIG;

  class UIManager {
    constructor(callbacks) {
      this.cb = callbacks;

      // Screens & Overlays
      this.startScreen = document.getElementById('start-screen');
      this.pauseScreen = document.getElementById('pause-screen');
      this.gameOverScreen = document.getElementById('gameover-screen');
      this.gameHud = document.getElementById('game-hud');
      this.settingsDrawer = document.getElementById('settings-drawer');
      this.touchPad = document.getElementById('touch-pad');

      // Minimap elements
      this.minimapWrap = document.getElementById('minimap-wrap');
      this.minimapCanvas = document.getElementById('minimap-canvas');
      this.minimapStreet = document.getElementById('minimap-street');
      this.minimapCollapsed = false;
      this._drawerOpenedFromPause = false;

      // HUD telemetry elements
      this.hudPlayerNick = document.getElementById('hud-player-nick');
      this.hudScore = document.getElementById('hud-score');
      this.hudHigh = document.getElementById('hud-high');
      this.hudDist = document.getElementById('hud-dist');
      this.hudLevel = document.getElementById('hud-level');
      this.hudLives = document.getElementById('hud-lives');
      this.comboWrap = document.getElementById('combo-wrap');
      this.comboVal = document.getElementById('combo-val');
      this.comboBarFill = document.getElementById('combo-bar-fill');
      this.hudSpeed = document.getElementById('hud-speed');
      this.hudGear = document.getElementById('hud-gear');
      this.hudRpmFill = document.getElementById('hud-rpm-fill');
      this.hudNitroFill = document.getElementById('hud-nitro-fill');
      this.hudNitroCard = document.getElementById('hud-cluster');

      // Start & End Screen Stats + Nickname + Leaderboard Elements
      this.startBtn = document.getElementById('start-btn');
      this.nickBox = document.getElementById('nick-box');
      this.nicknameInput = document.getElementById('nickname-input');
      this.nicknameCount = document.getElementById('nickname-count');
      this.nicknameHint = document.getElementById('nickname-hint');
      this.startHighScore = document.getElementById('start-high-score');
      this.startLbBadge = document.getElementById('start-lb-badge');
      this.startLbList = document.getElementById('start-lb-list');
      this.startLbRefresh = document.getElementById('start-lb-refresh');

      this.pauseScore = document.getElementById('pause-score');
      this.pauseDist = document.getElementById('pause-dist');
      this.goTitle = document.getElementById('go-title');
      this.goRecordBadge = document.getElementById('go-record-badge');
      this.goPlayerNick = document.getElementById('go-player-nick');
      this.goScore = document.getElementById('go-score');
      this.goHigh = document.getElementById('go-high');
      this.goMisses = document.getElementById('go-misses');
      this.goMaxSpeed = document.getElementById('go-max-speed');
      this.goLbBadge = document.getElementById('go-lb-badge');
      this.goLbStatus = document.getElementById('go-lb-status');
      this.goLbList = document.getElementById('go-lb-list');
      this.goLbFooter = document.getElementById('go-lb-footer');

      // Controls & Buttons (zero audio file inputs — permanent assets only)
      this.highBeamBtn = document.getElementById('highbeam-btn');
      this.touchFlashBtn = document.getElementById('t-flash');
      this.smokeHudBtn = document.getElementById('smoke-hud-btn');
      this.smokeBtn = document.getElementById('smoke-btn');
      this.muteBtn = document.getElementById('mute-btn');
      this.pauseMuteBtn = document.getElementById('pause-mute-btn');
      this.pauseCamBtn = document.getElementById('pause-cam-btn');
      this.pauseDrawerBtn = document.getElementById('pause-drawer-btn');
      this.fullscreenBtn = document.getElementById('fullscreen-btn');
      this.camBtn = document.getElementById('cam-btn');
      this.drawerBtn = document.getElementById('drawer-btn');
      this.gearModeBtn = document.getElementById('gear-mode-btn');
      this.acBtn = document.getElementById('ac-btn');
      this.lookBtn = document.getElementById('look-btn');
      this.hornBtn = document.getElementById('horn-btn');
      this.flirtBtn = document.getElementById('flirt-btn');
      this.masterVol = document.getElementById('master-vol');
      this.pauseMasterVol = document.getElementById('pause-master-vol');
      this.tapeVol = document.getElementById('tape-vol');

      // Toast & Speech Bubbles
      this.toastEl = document.getElementById('toast');
      this.gfBubbleEl = document.getElementById('gf-bubble');
      this.rageBubbleEl = document.getElementById('rage-bubble');
      this._toastTid = null;
      this._gfTid = null;
      this._rageTid = null;

      this._last = {
        score: -1, high: -1, dist: '', level: -1, hp: -99, mode: '',
        combo: -1, comboPct: -1, speed: -1, gear: '', rpmPct: -1, redline: false,
        nitroPct: -1, nitroActive: false
      };

      this._bindControls();
    }

    _bindControls() {
      const cb = this.cb;

      document.querySelectorAll('[data-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
          cb.onSelectMode(btn.dataset.mode);
          this.syncModeButtons(btn.dataset.mode);
        });
      });
      document.querySelectorAll('[data-start-cam]').forEach(btn => {
        btn.addEventListener('click', () => {
          cb.onSelectCamera(btn.dataset.startCam);
          this.syncStartCamButtons(btn.dataset.startCam);
        });
      });

      this.startBtn.addEventListener('click', () => cb.onStartGame());

      // Nickname input live validation & persistence
      if (this.nicknameInput) {
        this.nicknameInput.addEventListener('input', () => {
          if (cb.onNicknameInput) cb.onNicknameInput(this.nicknameInput.value);
        });
        this.nicknameInput.addEventListener('blur', () => {
          if (cb.onNicknameCommit) cb.onNicknameCommit(this.nicknameInput.value);
        });
      }
      if (this.startLbRefresh) {
        this.startLbRefresh.addEventListener('click', e => {
          if (cb.onRefreshLeaderboard) cb.onRefreshLeaderboard();
          e.currentTarget.blur();
        });
      }

      // Pause & GameOver buttons
      document.getElementById('pause-btn').addEventListener('click', e => { cb.onTogglePause(); e.currentTarget.blur(); });
      document.getElementById('resume-btn').addEventListener('click', () => cb.onTogglePause());
      document.getElementById('pause-restart-btn').addEventListener('click', () => cb.onRestart());
      document.getElementById('pause-menu-btn').addEventListener('click', () => cb.onReturnToMenu());
      document.getElementById('go-restart-btn').addEventListener('click', () => cb.onRestart());
      document.getElementById('go-menu-btn').addEventListener('click', () => cb.onReturnToMenu());

      // Selektör & Cigarette Puff buttons
      this.highBeamBtn.addEventListener('click', e => { cb.onHighBeam(); e.currentTarget.blur(); });
      this.smokeHudBtn.addEventListener('click', e => { cb.onSmokePuff(); e.currentTarget.blur(); });
      ['monster-hud-btn', 'monster-btn'].forEach(id => {
        const b = document.getElementById(id);
        if (b) b.addEventListener('click', e => { cb.onMonsterSip(); e.currentTarget.blur(); });
      });
      this.smokeBtn.addEventListener('click', e => { cb.onSmokePuff(); e.currentTarget.blur(); });

      // Mute & Volume
      const toggleMute = (e) => { cb.onToggleMute(); if (e && e.currentTarget) e.currentTarget.blur(); };
      this.muteBtn.addEventListener('click', toggleMute);
      this.pauseMuteBtn.addEventListener('click', toggleMute);

      const onVolChange = (val) => {
        this.masterVol.value = val;
        this.pauseMasterVol.value = val;
        cb.onMasterVol(Number(val) / 100);
      };
      this.masterVol.addEventListener('input', e => onVolChange(e.target.value));
      this.pauseMasterVol.addEventListener('input', e => onVolChange(e.target.value));
      this.tapeVol.addEventListener('input', e => cb.onTapeVol(Number(e.target.value) / 100));

      // Drawer toggle (supports opening from Pause menu on mobile without resuming traffic)
      this.drawerBtn.addEventListener('click', e => { this._drawerOpenedFromPause = false; this.toggleDrawer(); e.currentTarget.blur(); });
      document.getElementById('drawer-close-btn').addEventListener('click', () => {
        this.toggleDrawer(false);
        if (this._drawerOpenedFromPause) {
          this._drawerOpenedFromPause = false;
          this.pauseScreen.classList.remove('hidden');
        }
      });

      if (this.pauseDrawerBtn) {
        this.pauseDrawerBtn.addEventListener('click', e => {
          this._drawerOpenedFromPause = true;
          this.pauseScreen.classList.add('hidden');
          this.toggleDrawer(true);
          e.currentTarget.blur();
        });
      }

      if (this.fullscreenBtn) {
        this.fullscreenBtn.addEventListener('click', e => {
          if (cb.onToggleFullscreen) cb.onToggleFullscreen();
          e.currentTarget.blur();
        });
      }

      // Tap minimap on mobile/tablet to collapse/expand it cleanly
      if (this.minimapWrap) {
        this.minimapWrap.addEventListener('click', () => {
          if (!document.body.classList.contains('is-mobile-device')) return;
          this.minimapCollapsed = !this.minimapCollapsed;
          this.minimapWrap.classList.toggle('minimap-collapsed', this.minimapCollapsed);
          if (cb.onMinimapToggle) cb.onMinimapToggle(this.minimapCollapsed);
        });
      }

      // Camera & Weather
      this.camBtn.addEventListener('click', e => { cb.onCycleCamera(); e.currentTarget.blur(); });
      if (this.pauseCamBtn) {
        this.pauseCamBtn.addEventListener('click', e => { cb.onCycleCamera(); e.currentTarget.blur(); });
      }
      document.querySelectorAll('[data-weather]').forEach(btn => {
        btn.addEventListener('click', () => { cb.onWeather(btn.dataset.weather); btn.blur(); });
      });

      // Pause Menu Graphics Quality Selector (Oto / Düşük / Yüksek)
      document.querySelectorAll('[data-quality]').forEach(btn => {
        btn.addEventListener('click', () => {
          if (cb.onGraphicsQuality) cb.onGraphicsQuality(btn.dataset.quality);
          btn.blur();
        });
      });

      // Gear, A/C, Look, Cassette, Emotes, Flirt
      this.gearModeBtn.addEventListener('click', e => { cb.onToggleManualMode(); e.currentTarget.blur(); });
      this.acBtn.addEventListener('click', e => { cb.onCycleAc(); e.currentTarget.blur(); });
      this.lookBtn.addEventListener('click', e => { cb.onToggleMouseLook(); e.currentTarget.blur(); });
      this.flirtBtn.addEventListener('click', e => { cb.onFlirt(); e.currentTarget.blur(); });
      document.getElementById('greet-btn').addEventListener('click', e => { cb.onGreet(); e.currentTarget.blur(); });
      document.getElementById('rage-btn').addEventListener('click', e => { cb.onRage(); e.currentTarget.blur(); });
      document.getElementById('tape-eject-btn').addEventListener('click', e => { cb.onTapeEject(); e.currentTarget.blur(); });
      document.getElementById('tape-play-btn').addEventListener('click', e => { cb.onTapePlay(); e.currentTarget.blur(); });
      document.getElementById('tape-next-btn').addEventListener('click', e => { cb.onTapeNext(); e.currentTarget.blur(); });

      // Horn hold button
      this.hornBtn.addEventListener('pointerdown', e => { e.preventDefault(); cb.onHornPress(); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => {
        this.hornBtn.addEventListener(ev, () => { cb.onHornRelease(); this.hornBtn.blur(); });
      });

      // Multi-touch PointerEvent mobile pad (with instant thumb-slide Left <-> Right steering!)
      this._bindSteerCluster();
      this._bindPointerKey('t-gas', 'w');
      this._bindPointerKey('t-brake', 's');
      this._bindPointerKey('t-nitro', 'nitro');

      const tMonster = document.getElementById('t-monster');
      if (tMonster) {
        tMonster.addEventListener('pointerdown', e => { e.preventDefault(); tMonster.classList.add('pressed'); cb.onMonsterSip(); });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => tMonster.addEventListener(ev, () => tMonster.classList.remove('pressed')));
      }
      const tSmoke = document.getElementById('t-smoke');
      if (tSmoke) {
        tSmoke.addEventListener('pointerdown', e => { e.preventDefault(); tSmoke.classList.add('pressed'); cb.onSmokePuff(); });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => tSmoke.addEventListener(ev, () => tSmoke.classList.remove('pressed')));
      }

      const tFlash = document.getElementById('t-flash');
      if (tFlash) {
        tFlash.addEventListener('pointerdown', e => { e.preventDefault(); tFlash.classList.add('pressed'); cb.onHighBeam(); });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => tFlash.addEventListener(ev, () => tFlash.classList.remove('pressed')));
      }

      const tFlirt = document.getElementById('t-flirt');
      if (tFlirt) {
        tFlirt.addEventListener('pointerdown', e => { e.preventDefault(); tFlirt.classList.add('pressed'); cb.onFlirt(); });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => tFlirt.addEventListener(ev, () => tFlirt.classList.remove('pressed')));
      }

      const tHorn = document.getElementById('t-horn');
      if (tHorn) {
        const activeIds = new Set();
        tHorn.addEventListener('pointerdown', e => {
          e.preventDefault();
          try { tHorn.setPointerCapture(e.pointerId); } catch (err) {}
          activeIds.add(e.pointerId);
          tHorn.classList.add('pressed');
          cb.onHornPress();
        });
        const release = e => {
          if (!activeIds.has(e.pointerId)) return;
          activeIds.delete(e.pointerId);
          if (activeIds.size === 0) {
            tHorn.classList.remove('pressed');
            cb.onHornRelease();
          }
        };
        tHorn.addEventListener('pointerup', release);
        tHorn.addEventListener('pointercancel', release);
        tHorn.addEventListener('lostpointercapture', release);
      }
    }

    _bindSteerCluster() {
      const pad = document.getElementById('touch-steer-pad');
      const leftBtn = document.getElementById('t-left');
      const rightBtn = document.getElementById('t-right');
      if (!pad || !leftBtn || !rightBtn) return;

      const activePointers = new Map(); // pointerId/touchId -> 'a' | 'd'
      let curA = false;
      let curD = false;

      const syncSteer = () => {
        let wantA = false;
        let wantD = false;
        activePointers.forEach(dir => {
          if (dir === 'a') wantA = true;
          else if (dir === 'd') wantD = true;
        });
        if (wantA !== curA) {
          curA = wantA;
          leftBtn.classList.toggle('pressed', wantA);
          this.cb.onTouchKey('a', wantA);
        }
        if (wantD !== curD) {
          curD = wantD;
          rightBtn.classList.toggle('pressed', wantD);
          this.cb.onTouchKey('d', wantD);
        }
      };

      const resolveDir = (clientX, clientY, isMove, prevDir) => {
        const lr = leftBtn.getBoundingClientRect();
        const rr = rightBtn.getBoundingClientRect();
        if (!isMove) {
          if (clientX >= lr.left - 8 && clientX <= lr.right + 2 && clientY >= lr.top - 8 && clientY <= lr.bottom + 8) return 'a';
          if (clientX >= rr.left - 2 && clientX <= rr.right + 8 && clientY >= rr.top - 8 && clientY <= rr.bottom + 8) return 'd';
          return null;
        }
        const midX = (lr.right + rr.left) * 0.5;
        if (clientX < midX - 3) return 'a';
        if (clientX > midX + 3) return 'd';
        return prevDir || null;
      };

      if (window.PointerEvent) {
        pad.addEventListener('pointerdown', e => {
          const dir = resolveDir(e.clientX, e.clientY, false, null);
          if (!dir) return;
          e.preventDefault();
          try { pad.setPointerCapture(e.pointerId); } catch (err) {}
          activePointers.set(e.pointerId, dir);
          syncSteer();
        });
        pad.addEventListener('pointermove', e => {
          if (!activePointers.has(e.pointerId)) return;
          e.preventDefault();
          const prev = activePointers.get(e.pointerId);
          const next = resolveDir(e.clientX, e.clientY, true, prev);
          if (next && next !== prev) {
            activePointers.set(e.pointerId, next);
            syncSteer();
          }
        });
        const release = e => {
          if (!activePointers.has(e.pointerId)) return;
          activePointers.delete(e.pointerId);
          syncSteer();
        };
        pad.addEventListener('pointerup', release);
        pad.addEventListener('pointercancel', release);
        pad.addEventListener('lostpointercapture', release);
      } else {
        pad.addEventListener('touchstart', e => {
          let handled = false;
          for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i];
            const dir = resolveDir(t.clientX, t.clientY, false, null);
            if (dir) {
              activePointers.set(t.identifier, dir);
              handled = true;
            }
          }
          if (handled) { e.preventDefault(); syncSteer(); }
        }, { passive: false });
        pad.addEventListener('touchmove', e => {
          let changed = false;
          for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i];
            if (!activePointers.has(t.identifier)) continue;
            const prev = activePointers.get(t.identifier);
            const next = resolveDir(t.clientX, t.clientY, true, prev);
            if (next && next !== prev) {
              activePointers.set(t.identifier, next);
              changed = true;
            }
          }
          if (changed) { e.preventDefault(); syncSteer(); }
        }, { passive: false });
        const releaseTouch = e => {
          let changed = false;
          for (let i = 0; i < e.changedTouches.length; i++) {
            if (activePointers.delete(e.changedTouches[i].identifier)) changed = true;
          }
          if (changed) syncSteer();
        };
        pad.addEventListener('touchend', releaseTouch);
        pad.addEventListener('touchcancel', releaseTouch);
      }

      this._clearSteerPointers = () => {
        activePointers.clear();
        curA = false;
        curD = false;
        leftBtn.classList.remove('pressed');
        rightBtn.classList.remove('pressed');
      };
    }

    _bindPointerKey(elemId, keyName) {
      const el = document.getElementById(elemId);
      if (!el) return;
      const activeIds = new Set();
      el.addEventListener('pointerdown', e => {
        e.preventDefault();
        try { el.setPointerCapture(e.pointerId); } catch (err) {}
        activeIds.add(e.pointerId);
        el.classList.add('pressed');
        this.cb.onTouchKey(keyName, true);
      });
      const release = e => {
        if (!activeIds.has(e.pointerId)) return;
        activeIds.delete(e.pointerId);
        if (activeIds.size === 0) {
          el.classList.remove('pressed');
          this.cb.onTouchKey(keyName, false);
        }
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('lostpointercapture', release);
    }

    toggleDrawer(forceState) {
      const isOpen = forceState !== undefined ? forceState : !this.settingsDrawer.classList.contains('open');
      this.settingsDrawer.classList.toggle('open', isOpen);
      this.drawerBtn.classList.toggle('active', isOpen);
    }

    syncInitialSettings(store) {
      this.startHighScore.textContent = store.get('highScore').toLocaleString('tr-TR');
      this.masterVol.value = store.get('masterVol');
      this.pauseMasterVol.value = store.get('masterVol');
      this.tapeVol.value = store.get('tapeVol');
      this.syncMute(store.get('muted'));
      this.syncManualMode(store.get('manualMode'));
      this.syncMouseLook(store.get('mouseLook'));
      this.syncWeather(store.get('weatherMode'));
      this.syncGraphicsQuality(store.get('graphicsQuality') || 'auto');
      this.syncCameraLabel(store.get('camViewMode'));
      this.syncModeButtons(store.get('gameMode'));
      this.syncStartCamButtons(store.get('camViewMode'));
      this.syncNickname(store.get('nickname') || '', true);
    }

    getNicknameInputValue() {
      return this.nicknameInput ? this.nicknameInput.value : '';
    }

    blurNicknameInput() {
      if (this.nicknameInput) this.nicknameInput.blur();
    }

    focusNicknameInput() {
      if (this.nicknameInput) {
        try { this.nicknameInput.focus(); } catch (e) {}
      }
    }

    syncNickname(rawVal, setInputValue = false) {
      const check = CC.LeaderboardClient.validateNickname(rawVal);
      if (setInputValue && this.nicknameInput) {
        this.nicknameInput.value = check.value || String(rawVal || '').slice(0, 15);
      }
      const typedLen = this.nicknameInput ? this.nicknameInput.value.length : check.value.length;
      if (this.nicknameCount) {
        this.nicknameCount.textContent = `${typedLen}/15`;
      }
      if (this.startBtn) {
        this.startBtn.disabled = !check.valid;
      }
      if (this.nickBox) {
        this.nickBox.classList.toggle('valid', check.valid);
        this.nickBox.classList.toggle('invalid', !check.valid && typedLen > 0);
      }
      if (this.nicknameHint) {
        if (check.valid) {
          this.nicknameHint.textContent = `✓ Hazırsın, ${check.value}!`;
          this.nicknameHint.className = 'nick-hint ok';
        } else if (typedLen > 0) {
          this.nicknameHint.textContent = check.error;
          this.nicknameHint.className = 'nick-hint err';
        } else {
          this.nicknameHint.textContent = 'Başlamak için 2–15 karakterlik bir takma ad gir.';
          this.nicknameHint.className = 'nick-hint';
        }
      }
      if (check.valid) {
        if (this.hudPlayerNick) this.hudPlayerNick.textContent = check.value;
        if (this.goPlayerNick) this.goPlayerNick.textContent = check.value;
      }
      return check;
    }

    nudgeNicknameError(msg) {
      if (this.nicknameHint) {
        this.nicknameHint.textContent = msg || 'Geçerli bir takma ad gir (2–15 karakter).';
        this.nicknameHint.className = 'nick-hint err';
      }
      if (this.nickBox) {
        this.nickBox.classList.add('invalid');
        this.nickBox.classList.remove('shake');
        void this.nickBox.offsetWidth;
        this.nickBox.classList.add('shake');
      }
      this.focusNicknameInput();
    }

    setLeaderboardLoading(target, statusText) {
      const isGo = target === 'gameover';
      const badgeEl = isGo ? this.goLbBadge : this.startLbBadge;
      const listEl = isGo ? this.goLbList : this.startLbList;
      if (badgeEl) {
        badgeEl.textContent = isGo ? '⏳ KAYDEDİLİYOR' : '⏳ YÜKLENİYOR';
        badgeEl.className = 'lb-source-badge loading';
      }
      if (isGo && this.goLbStatus) {
        this.goLbStatus.textContent = statusText || 'Skorun tabloya işleniyor...';
      }
      if (isGo && this.goLbFooter) {
        this.goLbFooter.classList.add('hidden');
      }
      if (listEl && listEl.children.length === 0) {
        listEl.textContent = '';
        const empty = document.createElement('div');
        empty.className = 'lb-empty';
        empty.textContent = statusText || 'Skor tablosu yükleniyor...';
        listEl.appendChild(empty);
      }
    }

    // XSS-safe DOM builder for Top 10 Global/Local Leaderboard
    renderLeaderboard(target, result, currentNickname, lastRunScore = 0) {
      const isGo = target === 'gameover';
      const badgeEl = isGo ? this.goLbBadge : this.startLbBadge;
      const listEl = isGo ? this.goLbList : this.startLbList;
      if (!listEl) return;

      const source = (result && result.source === 'online') ? 'online' : 'local';
      const entries = (result && Array.isArray(result.entries)) ? result.entries.slice(0, 10) : [];
      const selfNick = CC.LeaderboardClient.sanitizeNickname(currentNickname || '');

      if (badgeEl) {
        badgeEl.textContent = source === 'online' ? '🌐 ONLINE' : '💾 YEREL';
        badgeEl.className = `lb-source-badge ${source}`;
      }
      if (isGo && this.goLbStatus) {
        if (source === 'online') {
          this.goLbStatus.textContent = result && result.submitted
            ? 'Global skor tablosu güncellendi!'
            : 'Global skor tablosu (sadece daha yüksek skorlar güncellenir)';
        } else {
          this.goLbStatus.textContent = 'Yerel mod — skorlar bu tarayıcıda saklanıyor';
        }
      }

      listEl.textContent = '';

      if (entries.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'lb-empty';
        empty.textContent = 'Henüz skor kaydı yok — ilk rekoru sen kır! 🏁';
        listEl.appendChild(empty);
        if (isGo && this.goLbFooter) this.goLbFooter.classList.add('hidden');
        return;
      }

      let selfFound = false;
      const medals = ['🥇', '🥈', '🥉'];

      entries.forEach((entry, idx) => {
        const rank = idx + 1;
        const isSelf = !!selfNick && entry.nickname === selfNick;
        if (isSelf) selfFound = true;

        const row = document.createElement('div');
        row.className = 'lb-row';
        if (rank <= 3) row.classList.add(`rank-${rank}`);
        if (isSelf) row.classList.add('is-self');

        const rankEl = document.createElement('span');
        rankEl.className = 'lb-rank';
        rankEl.textContent = rank <= 3 ? medals[rank - 1] : `#${rank}`;

        const nickWrap = document.createElement('span');
        nickWrap.className = 'lb-nick';

        const nickTxt = document.createElement('span');
        nickTxt.className = 'lb-nick-text';
        nickTxt.textContent = entry.nickname;
        nickWrap.appendChild(nickTxt);

        if (isSelf) {
          const selfTag = document.createElement('span');
          selfTag.className = 'lb-self-tag';
          selfTag.textContent = 'SEN';
          nickWrap.appendChild(selfTag);
        }

        const scoreEl = document.createElement('span');
        scoreEl.className = 'lb-score';
        scoreEl.textContent = Math.floor(entry.score || 0).toLocaleString('tr-TR');

        row.appendChild(rankEl);
        row.appendChild(nickWrap);
        row.appendChild(scoreEl);
        listEl.appendChild(row);
      });

      if (isGo && this.goLbFooter) {
        if (!selfFound && selfNick && lastRunScore > 0) {
          this.goLbFooter.textContent = `👤 ${selfNick} • Bu tur: ${Math.floor(lastRunScore).toLocaleString('tr-TR')} puan (Top 10 dışı)`;
          this.goLbFooter.classList.remove('hidden');
        } else {
          this.goLbFooter.classList.add('hidden');
        }
      }
    }

    setHighBeamFlashing(isOn) {
      if (this.highBeamBtn) this.highBeamBtn.classList.toggle('flashing', isOn);
      if (this.touchFlashBtn) this.touchFlashBtn.classList.toggle('flashing', isOn);
    }

    syncGraphicsQuality(mode) {
      document.querySelectorAll('[data-quality]').forEach(b => b.classList.toggle('active', b.dataset.quality === mode));
    }

    setSmokePuffing(isOn) {
      if (this.smokeHudBtn) this.smokeHudBtn.classList.toggle('puffing', isOn);
      if (this.smokeBtn) this.smokeBtn.classList.toggle('puffing', isOn);
    }

    syncModeButtons(mode) {
      document.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    }

    syncStartCamButtons(cam) {
      document.querySelectorAll('[data-start-cam]').forEach(b => b.classList.toggle('active', b.dataset.startCam === cam));
    }

    syncWeather(mode) {
      document.querySelectorAll('[data-weather]').forEach(b => b.classList.toggle('active', b.dataset.weather === mode));
    }

    syncMute(muted) {
      this.muteBtn.textContent = muted ? '🔇' : '🔊';
      this.muteBtn.title = muted ? 'Sesi Aç' : 'Sesi Kapat';
      this.muteBtn.classList.toggle('muted', muted);
      this.pauseMuteBtn.textContent = muted ? '🔇 Ses Kapalı (Aç)' : '🔊 Ses Açık (Kapat)';
    }

    syncManualMode(manual) {
      const mobile = document.body.classList.contains('is-mobile-device');
      this.gearModeBtn.textContent = manual
        ? (mobile ? '⚙️ MANUEL' : '⚙️ MANUEL [M]')
        : (mobile ? '⚙️ OTO' : '⚙️ OTO [M]');
      this.gearModeBtn.classList.toggle('active', manual);
    }

    syncAc(level) {
      const mobile = document.body.classList.contains('is-mobile-device');
      const names = ['KAPALI', '1 (22°C)', '2 (19°C)', '3 BUZ (16°C)'];
      this.acBtn.textContent = mobile
        ? `❄️ Klima: ${names[level]}`
        : `❄️ Klima: ${names[level]} [K]`;
      this.acBtn.classList.toggle('ac-on', level > 0);
    }

    syncMouseLook(on) {
      this.lookBtn.classList.toggle('active', on);
      this.lookBtn.textContent = on ? '👁️ Fare Bakışı: AÇIK' : '👁️ Fare Bakışı: KAPALI';
    }

    syncCameraLabel(mode) {
      const map = { ideal: '🎥 Kokpit', high: '🎥 Üst Kokpit', chase: '🎥 3. Şahıs' };
      const lbl = map[mode] || '🎥 Kamera';
      this.camBtn.textContent = lbl;
      if (this.pauseCamBtn) this.pauseCamBtn.textContent = lbl;
    }

    syncFullscreen(isFs) {
      if (!this.fullscreenBtn) return;
      this.fullscreenBtn.classList.toggle('active', isFs);
      this.fullscreenBtn.title = isFs ? 'Tam Ekrandan Çık' : 'Tam Ekran';
      this.fullscreenBtn.setAttribute('aria-label', isFs ? 'Tam Ekrandan Çık' : 'Tam Ekran');
    }

    setHornHonking(isHonking) {
      this.hornBtn.classList.toggle('honking', isHonking);
    }

    setScreenState(state, info = {}) {
      this.startScreen.classList.toggle('hidden', state !== 'menu');
      this.pauseScreen.classList.toggle('hidden', state !== 'paused');
      this.gameOverScreen.classList.toggle('hidden', state !== 'gameover');
      this.gameHud.classList.toggle('hidden', state === 'menu');

      if (state !== 'playing' || this._drawerOpenedFromPause) {
        this.toggleDrawer(false);
      }
      if (state !== 'paused') this._drawerOpenedFromPause = false;
      if (state !== 'playing' && this.touchPad) {
        if (this._clearSteerPointers) this._clearSteerPointers();
        this.touchPad.querySelectorAll('.touch-btn.pressed').forEach(el => el.classList.remove('pressed'));
      }

      if (state === 'menu' && info.highScore !== undefined) {
        this.startHighScore.textContent = Math.floor(info.highScore).toLocaleString('tr-TR');
      }

      if (state === 'paused') {
        this.pauseScore.textContent = Math.floor(info.score || 0).toLocaleString('tr-TR');
        this.pauseDist.textContent = (info.trip || 0).toFixed(2) + ' km';
      }

      if (state === 'gameover') {
        this.goTitle.textContent = info.isNewRecord ? 'YENİ REKOR! 🏆' : 'KAZA YAPTIN! 💥';
        this.goRecordBadge.classList.toggle('hidden', !info.isNewRecord);
        if (this.goPlayerNick && info.nickname) this.goPlayerNick.textContent = info.nickname;
        this.goScore.textContent = Math.floor(info.score || 0).toLocaleString('tr-TR');
        this.goHigh.textContent = Math.floor(info.highScore || 0).toLocaleString('tr-TR');
        this.goMisses.textContent = `${info.nearMisses || 0} Makas (x${info.maxCombo || 1})`;
        this.goMaxSpeed.textContent = `${Math.round(info.maxSpeed || 0)} km/h • ${(info.trip || 0).toFixed(2)} km`;
      }
    }

    updateHud(run, car, highScore) {
      const scoreInt = Math.floor(run.score);
      const hiInt = Math.max(scoreInt, Math.floor(highScore));
      if (this._last.score !== scoreInt) {
        this._last.score = scoreInt;
        this.hudScore.textContent = scoreInt.toLocaleString('tr-TR');
      }
      if (this._last.high !== hiInt) {
        this._last.high = hiInt;
        this.hudHigh.textContent = hiInt.toLocaleString('tr-TR');
      }
      const distStr = car.trip.toFixed(2) + ' km';
      if (this._last.dist !== distStr) {
        this._last.dist = distStr;
        this.hudDist.textContent = distStr;
      }
      if (this._last.level !== run.difficulty) {
        this._last.level = run.difficulty;
        this.hudLevel.textContent = 'SVY ' + run.difficulty;
      }
      if (this._last.hp !== run.hp || this._last.mode !== run.mode) {
        this._last.hp = run.hp;
        this._last.mode = run.mode;
        if (run.mode === 'freeroam') {
          this.hudLives.innerHTML = '<span class="free-badge">∞ SERBEST</span>';
        } else {
          let html = '';
          for (let i = 0; i < CFG.MAX_HP; i++) {
            html += `<span class="life-pip ${i < run.hp ? 'on' : 'off'}"></span>`;
          }
          this.hudLives.innerHTML = html;
        }
      }

      if (run.combo > 1 && run.comboTimer > 0) {
        if (this._last.combo !== run.combo) {
          this.comboWrap.classList.add('show');
          this._last.combo = run.combo;
          this.comboVal.textContent = 'x' + run.combo + ' KOMBO';
          this.comboWrap.classList.remove('pop');
          void this.comboWrap.offsetWidth;
          this.comboWrap.classList.add('pop');
        }
        const comboQ = Math.round(Math.max(0, Math.min(100, (run.comboTimer / CFG.COMBO_TIMEOUT) * 100)));
        if (this._last.comboPct !== comboQ) {
          this._last.comboPct = comboQ;
          this.comboBarFill.style.transform = `scaleX(${(comboQ * 0.01).toFixed(2)})`;
        }
      } else if (this._last.combo !== 0) {
        this.comboWrap.classList.remove('show');
        this._last.combo = 0;
        this._last.comboPct = -1;
      }

      const spdInt = Math.round(Math.abs(car.speed));
      if (this._last.speed !== spdInt) {
        this._last.speed = spdInt;
        this.hudSpeed.textContent = spdInt;
      }
      const gearTxt = car.gear === -1 ? 'R' : String(car.gear);
      if (this._last.gear !== gearTxt) {
        this._last.gear = gearTxt;
        this.hudGear.textContent = gearTxt;
      }
      const rpmQ = Math.round(Math.max(0, Math.min(100, (car.rpm / 7000) * 100)));
      if (this._last.rpmPct !== rpmQ) {
        this._last.rpmPct = rpmQ;
        this.hudRpmFill.style.transform = `scaleX(${(rpmQ * 0.01).toFixed(2)})`;
      }
      const isRedline = car.rpm > 5900;
      if (this._last.redline !== isRedline) {
        this._last.redline = isRedline;
        this.hudRpmFill.classList.toggle('redline', isRedline);
      }

      const nitroQ = Math.round(Math.max(0, Math.min(100, (car.nitro / CFG.NITRO_MAX) * 100)));
      if (this._last.nitroPct !== nitroQ) {
        this._last.nitroPct = nitroQ;
        this.hudNitroFill.style.transform = `scaleX(${(nitroQ * 0.01).toFixed(2)})`;
      }
      if (this._last.nitroActive !== car.nitroActive) {
        this._last.nitroActive = car.nitroActive;
        this.hudNitroCard.classList.toggle('nitro-active', car.nitroActive);
      }
    }

    showToast(msg, ms = 2100) {
      this.toastEl.textContent = msg;
      this.toastEl.classList.add('show');
      clearTimeout(this._toastTid);
      this._toastTid = setTimeout(() => this.toastEl.classList.remove('show'), ms);
    }

    showGfBubble(msg, ms = 2200, isAngry = false) {
      this.gfBubbleEl.textContent = msg;
      this.gfBubbleEl.classList.toggle('angry', isAngry);
      this.gfBubbleEl.classList.add('show');
      clearTimeout(this._gfTid);
      this._gfTid = setTimeout(() => {
        this.gfBubbleEl.classList.remove('show');
        this.gfBubbleEl.classList.remove('angry');
      }, ms);
    }

    showRageBubble(msg, ms = 1800) {
      this.rageBubbleEl.textContent = msg;
      this.rageBubbleEl.classList.add('show');
      clearTimeout(this._rageTid);
      this._rageTid = setTimeout(() => this.rageBubbleEl.classList.remove('show'), ms);
    }

    clearBubbles() {
      this.gfBubbleEl.classList.remove('show', 'angry');
      this.rageBubbleEl.classList.remove('show');
      clearTimeout(this._gfTid);
      clearTimeout(this._rageTid);
    }
  }

  CC.UIManager = UIManager;
})(window.CaddeCity = window.CaddeCity || {});
