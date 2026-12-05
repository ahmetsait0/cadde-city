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
      this.minimapCanvas = document.getElementById('minimap-canvas');
      this.minimapStreet = document.getElementById('minimap-street');

      // HUD telemetry elements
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

      // Start & End Screen Stats
      this.startHighScore = document.getElementById('start-high-score');
      this.pauseScore = document.getElementById('pause-score');
      this.pauseDist = document.getElementById('pause-dist');
      this.goTitle = document.getElementById('go-title');
      this.goRecordBadge = document.getElementById('go-record-badge');
      this.goScore = document.getElementById('go-score');
      this.goHigh = document.getElementById('go-high');
      this.goMisses = document.getElementById('go-misses');
      this.goMaxSpeed = document.getElementById('go-max-speed');

      // Controls & Buttons (zero audio file inputs — permanent assets only)
      this.highBeamBtn = document.getElementById('highbeam-btn');
      this.smokeHudBtn = document.getElementById('smoke-hud-btn');
      this.smokeBtn = document.getElementById('smoke-btn');
      this.muteBtn = document.getElementById('mute-btn');
      this.pauseMuteBtn = document.getElementById('pause-mute-btn');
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

      document.getElementById('start-btn').addEventListener('click', () => cb.onStartGame());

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

      // Drawer toggle
      this.drawerBtn.addEventListener('click', e => { this.toggleDrawer(); e.currentTarget.blur(); });
      document.getElementById('drawer-close-btn').addEventListener('click', () => this.toggleDrawer(false));

      // Camera & Weather
      this.camBtn.addEventListener('click', e => { cb.onCycleCamera(); e.currentTarget.blur(); });
      document.querySelectorAll('[data-weather]').forEach(btn => {
        btn.addEventListener('click', () => { cb.onWeather(btn.dataset.weather); btn.blur(); });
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

      // Multi-touch PointerEvent mobile pad
      this._bindPointerKey('t-left', 'a');
      this._bindPointerKey('t-right', 'd');
      this._bindPointerKey('t-gas', 'w');
      this._bindPointerKey('t-brake', 's');
      this._bindPointerKey('t-nitro', 'nitro');

      const tSmoke = document.getElementById('t-smoke');
      if (tSmoke) {
        tSmoke.addEventListener('pointerdown', e => { e.preventDefault(); tSmoke.classList.add('pressed'); cb.onSmokePuff(); });
        ['pointerup', 'pointercancel'].forEach(ev => tSmoke.addEventListener(ev, () => tSmoke.classList.remove('pressed')));
      }

      const tFlash = document.getElementById('t-flash');
      if (tFlash) {
        tFlash.addEventListener('pointerdown', e => { e.preventDefault(); tFlash.classList.add('pressed'); cb.onHighBeam(); });
        ['pointerup', 'pointercancel'].forEach(ev => tFlash.addEventListener(ev, () => tFlash.classList.remove('pressed')));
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
      }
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
      this.syncCameraLabel(store.get('camViewMode'));
      this.syncModeButtons(store.get('gameMode'));
      this.syncStartCamButtons(store.get('camViewMode'));
    }

    setHighBeamFlashing(isOn) {
      if (this.highBeamBtn) this.highBeamBtn.classList.toggle('flashing', isOn);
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
      this.gearModeBtn.textContent = manual ? '⚙️ MANUEL [M]' : '⚙️ OTO [M]';
      this.gearModeBtn.classList.toggle('active', manual);
    }

    syncAc(level) {
      const names = ['KAPALI', '1 (22°C)', '2 (19°C)', '3 BUZ (16°C)'];
      this.acBtn.textContent = `❄️ Klima: ${names[level]} [K]`;
      this.acBtn.classList.toggle('ac-on', level > 0);
    }

    syncMouseLook(on) {
      this.lookBtn.classList.toggle('active', on);
      this.lookBtn.textContent = on ? '👁️ Fare Bakışı: AÇIK' : '👁️ Fare Bakışı: KAPALI';
    }

    syncCameraLabel(mode) {
      const map = { ideal: '🎥 Kokpit', high: '🎥 Üst Kokpit', chase: '🎥 3. Şahıs' };
      this.camBtn.textContent = map[mode] || '🎥 Kamera';
    }

    setHornHonking(isHonking) {
      this.hornBtn.classList.toggle('honking', isHonking);
    }

    setScreenState(state, info = {}) {
      this.startScreen.classList.toggle('hidden', state !== 'menu');
      this.pauseScreen.classList.toggle('hidden', state !== 'paused');
      this.gameOverScreen.classList.toggle('hidden', state !== 'gameover');
      this.gameHud.classList.toggle('hidden', state === 'menu');

      if (state !== 'playing') this.toggleDrawer(false);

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
