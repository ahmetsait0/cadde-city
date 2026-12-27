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
      this.hudCash = document.getElementById('hud-cash');
      this.hudDist = document.getElementById('hud-dist');
      this.hudVibeMult = document.getElementById('hud-vibe-mult');
      this.hudLevel = document.getElementById('hud-level');
      this.hudLives = document.getElementById('hud-lives');
      this.comboWrap = document.getElementById('combo-wrap');
      this.comboVal = document.getElementById('combo-val');
      this.comboBarFill = document.getElementById('combo-bar-fill');
      this.wrongWayBadge = document.getElementById('wrongway-badge');
      this.wrongWayText = document.getElementById('wrongway-text');
      this.wrongWayDist = document.getElementById('wrongway-dist');
      this.policeHud = document.getElementById('police-hud');
      this.policeHeadLabel = document.getElementById('police-head-label');
      this.policeBarFill = document.getElementById('police-bar-fill');
      this.duelHud = document.getElementById('duel-hud');
      this.duelRivalName = document.getElementById('duel-rival-name');
      this.duelDist = document.getElementById('duel-dist');
      this.duelPlayerFill = document.getElementById('duel-player-fill');
      this.duelPlayerDot = document.getElementById('duel-player-dot');
      this.duelRivalDot = document.getElementById('duel-rival-dot');
      this.missionCard = document.getElementById('mission-card');
      this.missionTitle = document.getElementById('mission-title');
      this.missionProgTxt = document.getElementById('mission-prog-txt');
      this.missionBarFill = document.getElementById('mission-bar-fill');
      this.hudSpeed = document.getElementById('hud-speed');
      this.hudGear = document.getElementById('hud-gear');
      this.hudRpmFill = document.getElementById('hud-rpm-fill');
      this.hudNitroFill = document.getElementById('hud-nitro-fill');
      this.hudNitroCard = document.getElementById('hud-cluster');

      // Start & End Screen Stats + Nickname + Leaderboard Elements
      this.startBtn = document.getElementById('start-btn');
      this.openOnlineBtn = document.getElementById('open-online-btn');
      this.onlineModal = document.getElementById('online-modal');
      this.onlineCloseBtn = document.getElementById('online-close-btn');
      this.onlineStatusBanner = document.getElementById('online-status-banner');
      this.onlineEntryView = document.getElementById('online-entry-view');
      this.onlineRoomView = document.getElementById('online-room-view');
      this.onlinePaneHost = document.getElementById('online-pane-host');
      this.onlinePaneJoin = document.getElementById('online-pane-join');
      this.onlineCreateBtn = document.getElementById('online-create-btn');
      this.onlineCodeInput = document.getElementById('online-code-input');
      this.onlineJoinBtn = document.getElementById('online-join-btn');
      this.onlineRoomCodeEl = document.getElementById('online-room-code');
      this.onlineCopyCodeBtn = document.getElementById('online-copy-code-btn');
      this.onlineShareLinkBtn = document.getElementById('online-share-link-btn');
      this.onlineSettingsRole = document.getElementById('online-settings-role');
      this.onlinePlayersCount = document.getElementById('online-players-count');
      this.onlinePlayersList = document.getElementById('online-players-list');
      this.onlineLeaveBtn = document.getElementById('online-leave-btn');
      this.onlineReadyBtn = document.getElementById('online-ready-btn');
      this.onlineStartRaceBtn = document.getElementById('online-start-race-btn');
      this.onlineCountdownEl = document.getElementById('online-countdown');
      this.onlineCountdownNum = document.getElementById('online-countdown-num');
      this.onlineCountdownSub = document.getElementById('online-countdown-sub');
      // Online Race Live Ranking Bar & Podium Elements
      this.onlineRaceHud = document.getElementById('online-race-hud');
      this.onlineRaceRank = document.getElementById('online-race-rank');
      this.onlineRaceMeta = document.getElementById('online-race-meta');
      this.onlineRaceDist = document.getElementById('online-race-dist');
      this.onlineRacePlayerFill = document.getElementById('online-race-player-fill');
      this.onlineRacePlayerDot = document.getElementById('online-race-player-dot');
      this.onlineRaceOppDots = [
        document.getElementById('online-race-opp-0'),
        document.getElementById('online-race-opp-1'),
        document.getElementById('online-race-opp-2')
      ];
      this.onlineRaceGrace = document.getElementById('online-race-grace');
      this.onlinePodiumModal = document.getElementById('online-podium-modal');
      this.onlinePodiumMeta = document.getElementById('online-podium-meta');
      this.onlinePodiumTitle = document.getElementById('online-podium-title');
      this.onlinePodiumRewardBanner = document.getElementById('online-podium-reward-banner');
      this.onlinePodiumList = document.getElementById('online-podium-list');
      this.onlineRematchBtn = document.getElementById('online-rematch-btn');
      this.onlinePodiumLeaveBtn = document.getElementById('online-podium-leave-btn');
      this.pauseRestartBtn = document.getElementById('pause-restart-btn');
      this.pauseMenuBtn = document.getElementById('pause-menu-btn');
      this.nickBox = document.getElementById('nick-box');
      this.nicknameInput = document.getElementById('nickname-input');
      this.nicknameCount = document.getElementById('nickname-count');
      this.nicknameHint = document.getElementById('nickname-hint');
      this.startPlateMid = document.getElementById('start-plate-mid');
      this.startPlateEnd = document.getElementById('start-plate-end');
      this.startPlateRand = document.getElementById('start-plate-rand');
      this.startPlatePreviewTxt = document.getElementById('start-plate-preview-txt');
      this.startHighScore = document.getElementById('start-high-score');
      this.startCash = document.getElementById('start-cash');
      this.startBadgesCount = document.getElementById('start-badges-count');
      this.startLbTitle = document.getElementById('start-lb-title');
      this.startLbBadge = document.getElementById('start-lb-badge');
      this.startLbList = document.getElementById('start-lb-list');
      this.startLbRefresh = document.getElementById('start-lb-refresh');

      this.goLbTitle = document.getElementById('go-lb-title');
      this.garageModal = document.getElementById('garage-modal');
      this.garageCash = document.getElementById('garage-cash');
      this.garageStageBadge = document.getElementById('garage-stage-badge');
      this.garageStockToggle = document.getElementById('garage-stock-toggle');
      this.garageBadgesCount = document.getElementById('garage-badges-count');
      this.garageBadgesBack = document.getElementById('garage-badges-back');
      this.perfUpgradesGrid = document.getElementById('perf-upgrades-grid');
      this.perfCarSummary = document.getElementById('perf-car-summary');
      this.perfStockBanner = document.getElementById('perf-stock-banner');
      this.modOrnamentList = document.getElementById('mod-ornament-list');
      this.modNeedleList = document.getElementById('mod-needle-list');
      this.modUnderglowList = document.getElementById('mod-underglow-list');
      this.modXenonBtn = document.getElementById('mod-xenon-btn');
      this.modPaintList = document.getElementById('mod-paint-list');
      this.modLedList = document.getElementById('mod-led-list');
      this.modTesbihList = document.getElementById('mod-tesbih-list');
      this.modRimList = document.getElementById('mod-rim-list');
      this.garagePlateMid = document.getElementById('garage-plate-mid');
      this.garagePlateEnd = document.getElementById('garage-plate-end');
      this.garagePlateRand = document.getElementById('garage-plate-rand');
      this.garagePlatePreviewTxt = document.getElementById('garage-plate-preview-txt');
      this.garagePlateSave = document.getElementById('garage-plate-save');
      this.modPopBangBtn = document.getElementById('mod-popbang-btn');
      this.garageBadgesGrid = document.getElementById('garage-badges-grid');
      this.startMissionsList = document.getElementById('start-missions-list');
      this.pauseMissionsList = document.getElementById('pause-missions-list');
      this.tapeUploadBtn = document.getElementById('tape-upload-btn');
      this.tapeFileInput = document.getElementById('tape-file-input');

      // Badge Popup
      this.badgePopup = document.getElementById('badge-popup');
      this.badgePopIcon = document.getElementById('badge-pop-icon');
      this.badgePopName = document.getElementById('badge-pop-name');
      this.badgePopSub = document.getElementById('badge-pop-sub');
      this._badgeTid = null;
      this._garageActiveTab = 'perf';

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
      this.monsterHudBtn = document.getElementById('monster-hud-btn');
      this.monsterBtn = document.getElementById('monster-btn');
      this.complimentHudBtn = document.getElementById('compliment-hud-btn');
      this.complimentBtn = document.getElementById('compliment-btn');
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
      this.masterVol = document.getElementById('master-vol');
      this.pauseMasterVol = document.getElementById('pause-master-vol');
      this.tapeVol = document.getElementById('tape-vol');

      // Cached 5-second buff button groups (desktop HUD + drawer + mobile touch)
      this._buffGroups = {
        smoke: [this.smokeHudBtn, this.smokeBtn, document.getElementById('t-smoke')].filter(Boolean).map(el => ({ el, cd: el.querySelector('.buff-cd') })),
        monster: [this.monsterHudBtn, this.monsterBtn, document.getElementById('t-monster')].filter(Boolean).map(el => ({ el, cd: el.querySelector('.buff-cd') })),
        compliment: [this.complimentHudBtn, this.complimentBtn, document.getElementById('t-compliment')].filter(Boolean).map(el => ({ el, cd: el.querySelector('.buff-cd') }))
      };

      // Toast & Speech Bubbles
      this.toastEl = document.getElementById('toast');
      this.gfBubbleEl = document.getElementById('gf-bubble');
      this.rageBubbleEl = document.getElementById('rage-bubble');
      this._toastTid = null;
      this._gfTid = null;
      this._rageTid = null;

      this._last = {
        score: -1, high: -1, cash: -1, dist: '', vibeMult: '', level: -1, hp: -99, mode: '',
        combo: -1, comboPct: -1, speed: -1, gear: '', rpmPct: -1, redline: false,
        nitroPct: -1, nitroActive: false, wwOn: false, wwDist: -1, wwMult: '',
        policeOn: false, policePct: -1, policeHeliMode: '', missionKey: '', missionPct: -1,
        duelOn: false, duelRival: '', duelDist: '', duelPPct: -1, duelRPct: -1,
        buffSmoke: '', buffMonster: '', buffCompliment: ''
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
      if (this.openOnlineBtn) {
        this.openOnlineBtn.addEventListener('click', () => {
          if (cb.onOpenOnline) cb.onOpenOnline();
        });
      }
      if (this.onlineCloseBtn) {
        this.onlineCloseBtn.addEventListener('click', () => {
          if (cb.onCloseOnline) cb.onCloseOnline();
        });
      }
      document.querySelectorAll('[data-online-tab]').forEach(btn => {
        btn.addEventListener('click', () => this.setOnlineTab(btn.dataset.onlineTab));
      });
      if (this.onlineCreateBtn) {
        this.onlineCreateBtn.addEventListener('click', () => {
          if (cb.onOnlineCreateRoom) cb.onOnlineCreateRoom();
        });
      }
      if (this.onlineCodeInput) {
        this.onlineCodeInput.addEventListener('input', () => {
          this.onlineCodeInput.value = this.onlineCodeInput.value.replace(/\D/g, '').slice(0, 4);
        });
        this.onlineCodeInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && cb.onOnlineJoinRoom) {
            cb.onOnlineJoinRoom(this.onlineCodeInput.value);
          }
        });
      }
      if (this.onlineJoinBtn) {
        this.onlineJoinBtn.addEventListener('click', () => {
          if (cb.onOnlineJoinRoom) cb.onOnlineJoinRoom(this.onlineCodeInput ? this.onlineCodeInput.value : '');
        });
      }
      if (this.onlineCopyCodeBtn) {
        this.onlineCopyCodeBtn.addEventListener('click', () => {
          if (cb.onOnlineCopyCode) cb.onOnlineCopyCode();
        });
      }
      if (this.onlineShareLinkBtn) {
        this.onlineShareLinkBtn.addEventListener('click', () => {
          if (cb.onOnlineShareLink) cb.onOnlineShareLink();
        });
      }
      document.querySelectorAll('[data-online-rule]').forEach(btn => {
        btn.addEventListener('click', () => {
          if (!btn.disabled && cb.onOnlineUpdateSettings) {
            cb.onOnlineUpdateSettings({ rule: btn.dataset.onlineRule });
          }
        });
      });
      document.querySelectorAll('[data-online-dist]').forEach(btn => {
        btn.addEventListener('click', () => {
          if (!btn.disabled && cb.onOnlineUpdateSettings) {
            cb.onOnlineUpdateSettings({ distanceKm: Number(btn.dataset.onlineDist) });
          }
        });
      });
      if (this.onlineReadyBtn) {
        this.onlineReadyBtn.addEventListener('click', () => {
          if (cb.onOnlineToggleReady) cb.onOnlineToggleReady();
        });
      }
      if (this.onlineStartRaceBtn) {
        this.onlineStartRaceBtn.addEventListener('click', () => {
          if (cb.onOnlineStartRace) cb.onOnlineStartRace();
        });
      }
      if (this.onlineLeaveBtn) {
        this.onlineLeaveBtn.addEventListener('click', () => {
          if (cb.onOnlineLeaveRoom) cb.onOnlineLeaveRoom();
        });
      }
      if (this.onlineRematchBtn) {
        this.onlineRematchBtn.addEventListener('click', () => {
          if (cb.onOnlineRematch) cb.onOnlineRematch();
        });
      }
      if (this.onlinePodiumLeaveBtn) {
        this.onlinePodiumLeaveBtn.addEventListener('click', () => {
          if (cb.onOnlinePodiumLeave) cb.onOnlinePodiumLeave();
        });
      }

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

      // Gear, A/C, Look, Cassette, Emotes, Compliment + Leg Caress
      this.gearModeBtn.addEventListener('click', e => { cb.onToggleManualMode(); e.currentTarget.blur(); });
      this.acBtn.addEventListener('click', e => { cb.onCycleAc(); e.currentTarget.blur(); });
      this.lookBtn.addEventListener('click', e => { cb.onToggleMouseLook(); e.currentTarget.blur(); });
      if (this.complimentHudBtn) this.complimentHudBtn.addEventListener('click', e => { if (cb.onCompliment) cb.onCompliment(); e.currentTarget.blur(); });
      if (this.complimentBtn) this.complimentBtn.addEventListener('click', e => { if (cb.onCompliment) cb.onCompliment(); e.currentTarget.blur(); });
      document.getElementById('greet-btn').addEventListener('click', e => { cb.onGreet(); e.currentTarget.blur(); });
      document.getElementById('rage-btn').addEventListener('click', e => { cb.onRage(); e.currentTarget.blur(); });
      document.getElementById('tape-eject-btn').addEventListener('click', e => { cb.onTapeEject(); e.currentTarget.blur(); });
      document.getElementById('tape-play-btn').addEventListener('click', e => { cb.onTapePlay(); e.currentTarget.blur(); });
      document.getElementById('tape-next-btn').addEventListener('click', e => { cb.onTapeNext(); e.currentTarget.blur(); });

      // Custom MP3 upload + drag-and-drop onto page
      if (this.tapeUploadBtn && this.tapeFileInput) {
        this.tapeUploadBtn.addEventListener('click', e => {
          this.tapeFileInput.value = '';
          this.tapeFileInput.click();
          e.currentTarget.blur();
        });
        this.tapeFileInput.addEventListener('change', e => {
          if (e.target.files && e.target.files.length > 0 && cb.onCustomMp3Files) {
            cb.onCustomMp3Files(e.target.files);
          }
        });
      }
      window.addEventListener('dragover', e => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
          e.preventDefault();
        }
      });
      window.addEventListener('drop', e => {
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          const audioFiles = Array.from(e.dataTransfer.files).filter(f =>
            (f.type && f.type.startsWith('audio/')) || /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(f.name)
          );
          if (audioFiles.length > 0) {
            e.preventDefault();
            if (cb.onCustomMp3Files) cb.onCustomMp3Files(audioFiles);
          }
        }
      });

      // Daily / All-Time Leaderboard Scope Tabs
      document.querySelectorAll('[data-lb-scope]').forEach(btn => {
        btn.addEventListener('click', () => {
          const target = btn.dataset.lbTarget;
          const scope = btn.dataset.lbScope;
          this.syncLeaderboardScope(target, scope);
          if (cb.onLeaderboardScopeChange) cb.onLeaderboardScopeChange(target, scope);
          btn.blur();
        });
      });

      // Leaderboard Mode Filter Tabs ('all' Tümü vs 'stock' Sadece Stok)
      document.querySelectorAll('[data-lb-mode-target]').forEach(btn => {
        btn.addEventListener('click', () => {
          const target = btn.dataset.lbModeTarget;
          const mode = btn.dataset.lbMode;
          if (cb.onLeaderboardModeChange) cb.onLeaderboardModeChange(target, mode);
          btn.blur();
        });
      });

      // Garage & Badges Modal Triggers (3 clean tabs: perf | cosmetic | plate + badges view)
      const openGarageBtn = document.getElementById('open-garage-btn');
      const openBadgesBtn = document.getElementById('open-badges-btn');
      const goGarageBtn = document.getElementById('go-garage-btn');
      const garageCloseBtn = document.getElementById('garage-close-btn');
      if (openGarageBtn) openGarageBtn.addEventListener('click', () => { if (cb.onOpenGarage) cb.onOpenGarage('perf'); });
      if (openBadgesBtn) openBadgesBtn.addEventListener('click', () => { if (cb.onOpenGarage) cb.onOpenGarage('badges'); });
      if (goGarageBtn) goGarageBtn.addEventListener('click', () => { if (cb.onOpenGarage) cb.onOpenGarage('perf'); });
      if (garageCloseBtn) garageCloseBtn.addEventListener('click', () => this.closeGarage());
      if (this.garageBadgesBack) this.garageBadgesBack.addEventListener('click', () => this.switchGarageTab('perf'));
      if (this.garageStockToggle) {
        this.garageStockToggle.addEventListener('click', () => {
          if (cb.onToggleStockTestMode) cb.onToggleStockTestMode();
        });
      }
      if (this.garageModal) {
        this.garageModal.addEventListener('click', e => {
          if (e.target === this.garageModal) this.closeGarage();
        });
      }
      document.querySelectorAll('[data-garage-tab]').forEach(btn => {
        btn.addEventListener('click', () => this.switchGarageTab(btn.dataset.garageTab));
      });
      // Segmented 68 XXX XXX License Plate Editors (Start Screen + Garage synced)
      const bindPlatePair = (midEl, endEl, randEl, isStart) => {
        if (!midEl || !endEl) return;
        const readClean = () => {
          const mid = CC.LeaderboardClient.sanitizePlatePart(midEl.value, 3);
          const end = CC.LeaderboardClient.sanitizePlatePart(endEl.value, 3);
          if (midEl.value !== mid) midEl.value = mid;
          if (endEl.value !== end) endEl.value = end;
          return { mid, end, full: CC.LeaderboardClient.formatPlate(mid, end) };
        };
        const onLive = (autoFocusEnd) => {
          const { mid, end, full } = readClean();
          this.syncPlateInputs(full, isStart ? 'start' : 'garage', mid, end);
          if (autoFocusEnd && mid.length === 3 && document.activeElement === midEl) {
            try { endEl.focus(); } catch (e) {}
          }
          if (cb.onPlateLiveChange) cb.onPlateLiveChange(full, mid, end);
        };
        const onCommit = () => {
          const { mid, end, full } = readClean();
          if (isStart) {
            if (cb.onPlateCommit) cb.onPlateCommit(full, mid, end, false);
          } else {
            if (cb.onSavePlate) cb.onSavePlate(full, mid, end);
          }
        };
        midEl.addEventListener('input', () => onLive(true));
        endEl.addEventListener('input', () => onLive(false));
        endEl.addEventListener('keydown', e => {
          if (e.key === 'Backspace' && endEl.value.length === 0) {
            try { midEl.focus(); } catch (err) {}
          } else if (e.key === 'Enter') {
            e.preventDefault();
            onCommit();
          }
        });
        midEl.addEventListener('keydown', e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (endEl.value.length === 0) { try { endEl.focus(); } catch (err) {} }
            else onCommit();
          }
        });
        if (isStart) {
          midEl.addEventListener('blur', () => onCommit());
          endEl.addEventListener('blur', () => onCommit());
        }
        if (randEl) {
          randEl.addEventListener('click', e => {
            const cur = this.getPlateValue();
            const rnd = CC.LeaderboardClient.randomPlate(cur);
            this.syncPlateInputs(rnd);
            if (cb.onPlateLiveChange) cb.onPlateLiveChange(rnd);
            if (isStart && cb.onPlateCommit) cb.onPlateCommit(rnd, '', '', true);
            else if (!isStart && cb.onSavePlate) cb.onSavePlate(rnd);
            e.currentTarget.blur();
          });
        }
      };

      bindPlatePair(this.startPlateMid, this.startPlateEnd, this.startPlateRand, true);
      bindPlatePair(this.garagePlateMid, this.garagePlateEnd, this.garagePlateRand, false);

      if (this.garagePlateSave && this.garagePlateMid && this.garagePlateEnd) {
        this.garagePlateSave.addEventListener('click', () => {
          const mid = CC.LeaderboardClient.sanitizePlatePart(this.garagePlateMid.value, 3);
          const end = CC.LeaderboardClient.sanitizePlatePart(this.garagePlateEnd.value, 3);
          const full = CC.LeaderboardClient.formatPlate(mid, end);
          if (cb.onSavePlate) cb.onSavePlate(full, mid, end);
        });
      }
      if (this.modPopBangBtn) {
        this.modPopBangBtn.addEventListener('click', () => {
          if (cb.onTogglePopBang) cb.onTogglePopBang();
        });
      }
      if (this.modXenonBtn) {
        this.modXenonBtn.addEventListener('click', () => {
          if (cb.onToggleXenon) cb.onToggleXenon();
        });
      }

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

      const tCompliment = document.getElementById('t-compliment');
      if (tCompliment) {
        tCompliment.addEventListener('pointerdown', e => { e.preventDefault(); tCompliment.classList.add('pressed'); if (cb.onCompliment) cb.onCompliment(); });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => tCompliment.addEventListener(ev, () => tCompliment.classList.remove('pressed')));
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
      this.syncEconomySummary(store);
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
      this.syncPlateInputs(store.get('plateText') || '');
    }

    syncPlateInputs(fullPlate, skipSource = '', rawMid = null, rawEnd = null) {
      const clean = CC.LeaderboardClient.sanitizePlate(fullPlate || '');
      const parsed = clean ? CC.LeaderboardClient.parsePlateParts(clean) : {
        mid: rawMid !== null ? CC.LeaderboardClient.sanitizePlatePart(rawMid, 3) : '',
        end: rawEnd !== null ? CC.LeaderboardClient.sanitizePlatePart(rawEnd, 3) : ''
      };
      if (skipSource !== 'start') {
        if (this.startPlateMid) this.startPlateMid.value = parsed.mid;
        if (this.startPlateEnd) this.startPlateEnd.value = parsed.end;
      }
      if (skipSource !== 'garage') {
        if (this.garagePlateMid) this.garagePlateMid.value = parsed.mid;
        if (this.garagePlateEnd) this.garagePlateEnd.value = parsed.end;
      }
      const badgeText = clean || ((parsed.mid || parsed.end) ? `68 ${parsed.mid || '---'} ${parsed.end || '---'}` : 'Plaka Yok');
      const isEmpty = !clean;
      [this.startPlatePreviewTxt, this.garagePlatePreviewTxt].forEach(el => {
        if (!el) return;
        el.textContent = badgeText;
        el.classList.toggle('empty', isEmpty);
      });
      return clean;
    }

    getPlateValue() {
      if (this.startPlateMid && this.startPlateEnd) {
        return CC.LeaderboardClient.formatPlate(this.startPlateMid.value, this.startPlateEnd.value);
      }
      if (this.garagePlateMid && this.garagePlateEnd) {
        return CC.LeaderboardClient.formatPlate(this.garagePlateMid.value, this.garagePlateEnd.value);
      }
      return '';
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
      if (this.openOnlineBtn) {
        this.openOnlineBtn.disabled = !check.valid;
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

        const cleanPlate = CC.LeaderboardClient.sanitizePlate(entry.plate || '');
        if (cleanPlate) {
          const plateBadge = document.createElement('span');
          plateBadge.className = 'lb-plate';
          plateBadge.setAttribute('aria-label', `Plaka ${cleanPlate}`);
          const trBar = document.createElement('span');
          trBar.className = 'lb-plate-tr';
          trBar.textContent = 'TR';
          const pTxt = document.createElement('span');
          pTxt.className = 'lb-plate-txt';
          pTxt.textContent = cleanPlate;
          plateBadge.appendChild(trBar);
          plateBadge.appendChild(pTxt);
          nickWrap.appendChild(plateBadge);
        }

        const cleanStage = CC.LeaderboardClient.sanitizeStage ? CC.LeaderboardClient.sanitizeStage(entry.stage || '') : '';
        if (cleanStage) {
          const stageEl = document.createElement('span');
          const stCls = cleanStage === 'STOK' ? 'stage-stok'
            : (cleanStage === 'STG 1' ? 'stage-1' : (cleanStage === 'STG 2' ? 'stage-2' : 'stage-3'));
          stageEl.className = `lb-stage-badge ${stCls}`;
          stageEl.textContent = cleanStage;
          nickWrap.appendChild(stageEl);
        }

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
        : `❄️ Klima: ${names[level]} [V]`;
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
      if (state !== 'playing') {
        document.body.classList.remove('duel-active');
        if (this.duelHud) this.duelHud.classList.add('hidden');
        this._last.duelOn = false;
      }
      if (state !== 'paused') this._drawerOpenedFromPause = false;
      if (state !== 'playing' && this.touchPad) {
        if (this._clearSteerPointers) this._clearSteerPointers();
        this.touchPad.querySelectorAll('.touch-btn.pressed').forEach(el => el.classList.remove('pressed'));
      }

      if (state === 'menu' && info.highScore !== undefined) {
        this.startHighScore.textContent = Math.floor(info.highScore).toLocaleString('tr-TR');
      }
      if ((state === 'menu' || state === 'paused') && Array.isArray(info.missions)) {
        this.renderMissionsSummary(info.missions);
      }

      if (state === 'paused') {
        this.pauseScore.textContent = Math.floor(info.score || 0).toLocaleString('tr-TR');
        this.pauseDist.textContent = (info.trip || 0).toFixed(2) + ' km';
      }

      if (state === 'gameover') {
        this.goTitle.textContent = info.bustedByPolice
          ? 'POLİS YAKALADI! 🚨'
          : (info.isNewRecord ? 'YENİ REKOR! 🏆' : 'KAZA YAPTIN! 💥');
        this.goRecordBadge.classList.toggle('hidden', !info.isNewRecord);
        if (this.goPlayerNick && info.nickname) this.goPlayerNick.textContent = info.nickname;
        this.goScore.textContent = Math.floor(info.score || 0).toLocaleString('tr-TR');
        this.goHigh.textContent = Math.floor(info.highScore || 0).toLocaleString('tr-TR');
        this.goMisses.textContent = `${info.nearMisses || 0} Makas (x${info.maxCombo || 1})`;
        this.goMaxSpeed.textContent = `${Math.round(info.maxSpeed || 0)} km/h • ${(info.trip || 0).toFixed(2)} km`;
      }
    }

    syncEconomySummary(store) {
      if (!store) return;
      const cash = Math.floor(store.get('cash') || 0);
      const unlocked = (store.get('achievements') || []).length;
      const total = (CFG.ACHIEVEMENTS || []).length;
      if (this.startCash) this.startCash.textContent = `${cash.toLocaleString('tr-TR')} ₺`;
      if (this.startBadgesCount) this.startBadgesCount.textContent = `${unlocked}/${total}`;
      if (this.garageCash) this.garageCash.textContent = cash.toLocaleString('tr-TR');
      if (this.garageBadgesCount) this.garageBadgesCount.textContent = `${unlocked}/${total}`;
    }

    syncLeaderboardScope(target, scope, mode = 'all') {
      const safeScope = scope === 'daily' ? 'daily' : 'all';
      const safeMode = mode === 'stock' ? 'stock' : 'all';
      document.querySelectorAll(`[data-lb-target="${target}"]`).forEach(btn => {
        btn.classList.toggle('active', btn.dataset.lbScope === safeScope);
      });
      document.querySelectorAll(`[data-lb-mode-target="${target}"]`).forEach(btn => {
        btn.classList.toggle('active', btn.dataset.lbMode === safeMode);
      });
      const titleEl = target === 'gameover' ? this.goLbTitle : this.startLbTitle;
      if (titleEl) {
        if (safeMode === 'stock') {
          titleEl.textContent = safeScope === 'daily' ? '🏁 GÜNLÜK STOK TOP 10' : '🏁 SADECE STOK TOP 10';
        } else {
          titleEl.textContent = safeScope === 'daily' ? '📅 GÜNLÜK TOP 10' : '🏆 GLOBAL TOP 10';
        }
      }
    }

    renderMissionsSummary(missions) {
      const list = Array.isArray(missions) ? missions.slice(0, 3) : [];
      const renderInto = (container) => {
        if (!container) return;
        container.textContent = '';
        if (!list.length) return;
        list.forEach(m => {
          const isDone = !!m.done;
          const prog = isDone ? m.target : Math.min(m.target, Math.floor(m.progress || 0));
          const pct = Math.max(0, Math.min(100, Math.round((prog / Math.max(1, m.target)) * 100)));
          const unit = m.unit || '';

          const row = document.createElement('div');
          row.className = 'mission-mini-row' + (isDone ? ' done' : '');

          const top = document.createElement('div');
          top.className = 'mission-mini-top';

          const titleEl = document.createElement('span');
          titleEl.className = 'mission-mini-title';
          titleEl.textContent = `${m.icon || '🎯'} ${m.title}`;

          const rightWrap = document.createElement('span');
          rightWrap.className = 'mission-mini-meta';

          const progEl = document.createElement('span');
          progEl.className = 'mission-mini-prog';
          progEl.textContent = isDone ? '✓ TAMAM' : `${prog}/${m.target}${unit}`;

          const cashEl = document.createElement('span');
          cashEl.className = 'mission-mini-reward';
          cashEl.textContent = `+${m.rewardCash || 250} ₺`;

          rightWrap.appendChild(progEl);
          rightWrap.appendChild(cashEl);
          top.appendChild(titleEl);
          top.appendChild(rightWrap);

          const track = document.createElement('div');
          track.className = 'mission-mini-track';
          const fill = document.createElement('div');
          fill.className = 'mission-mini-fill';
          fill.style.width = pct + '%';
          track.appendChild(fill);

          row.appendChild(top);
          row.appendChild(track);
          container.appendChild(row);
        });
      };
      renderInto(this.startMissionsList);
      renderInto(this.pauseMissionsList);
    }

    openGarage(store, tab = 'perf') {
      if (!this.garageModal) return;
      this.renderGarage(store);
      this.switchGarageTab(tab || 'perf');
      this.garageModal.classList.remove('hidden');
    }

    closeGarage() {
      if (this.garageModal) this.garageModal.classList.add('hidden');
    }

    switchGarageTab(tab) {
      const normalized = tab === 'mods' ? 'perf' : tab;
      const validTabs = ['perf', 'cosmetic', 'plate', 'badges'];
      const safeTab = validTabs.includes(normalized) ? normalized : 'perf';
      this._garageActiveTab = safeTab;
      document.querySelectorAll('[data-garage-tab]').forEach(b => b.classList.toggle('active', b.dataset.garageTab === safeTab));
      validTabs.forEach(id => {
        const pane = document.getElementById(`garage-pane-${id}`);
        if (pane) pane.classList.toggle('hidden', id !== safeTab);
      });
      const body = this.garageModal ? this.garageModal.querySelector('.garage-scroll-body') : null;
      if (body) body.scrollTop = 0;
    }

    renderGarage(store) {
      if (!store) return;
      this.syncEconomySummary(store);
      const cb = this.cb;
      const cash = Math.floor(store.get('cash') || 0);
      const activeCar = (CFG.PLAYER_CARS && CFG.PLAYER_CARS[0]) || { id: 'egea', name: 'Fiat Egea 1.6', speedMult: 1, accelMult: 1 };
      const gCfg = store.getGarageConfig();
      const stInfo = CC.computeStageInfo(gCfg);

      // Sticky Garage Header: Live Stage Badge + Temporary "Stok Modda Sür" Toggle
      if (this.garageStageBadge) {
        this.garageStageBadge.className = `stage-badge ${stInfo.stageClass}`;
        this.garageStageBadge.textContent = stInfo.stockTestMode
          ? `STOK (Test • Sahip: ${stInfo.ownedStage})`
          : `${stInfo.stage} • ${stInfo.ownedTotal}/15`;
      }
      if (this.garageStockToggle) {
        this.garageStockToggle.classList.toggle('active', stInfo.stockTestMode);
        this.garageStockToggle.setAttribute('aria-pressed', stInfo.stockTestMode ? 'true' : 'false');
        const lbl = this.garageStockToggle.querySelector('.stock-lbl');
        if (lbl) lbl.textContent = stInfo.stockTestMode ? 'Stok Mod: AÇIK' : 'Stok Modda Sür';
      }
      if (this.perfStockBanner) {
        this.perfStockBanner.classList.toggle('hidden', !stInfo.stockTestMode);
      }

      // 1. 5 Performance Categories × 3 Tiers
      if (this.perfCarSummary) {
        this.perfCarSummary.textContent = stInfo.stockTestMode
          ? `${activeCar.name} • STOK Test Modu (${stInfo.ownedTotal}/15 kayıtlı)`
          : `${activeCar.name} • ${stInfo.stage} (${stInfo.ownedTotal}/15)`;
      }
      if (this.perfUpgradesGrid && CFG.PERF_UPGRADES) {
        this.perfUpgradesGrid.textContent = '';
        const baseTop = Math.round((CFG.GEARS[6] ? CFG.GEARS[6].max : 235) * (activeCar ? activeCar.speedMult : 1));
        const baseAcc = activeCar ? activeCar.accelMult : 1;
        const order = CFG.PERF_UPGRADE_ORDER || ['accel', 'topSpeed', 'led', 'handling', 'nitro'];

        order.forEach(catKey => {
          const cat = CFG.PERF_UPGRADES[catKey];
          if (!cat || !Array.isArray(cat.tiers)) return;
          const lvl = Math.max(0, Math.min(3, Math.floor(Number(store.get(cat.storageKey)) || 0)));
          const curTier = cat.tiers[lvl] || cat.tiers[0];
          const nextTier = lvl < 3 ? cat.tiers[lvl + 1] : null;
          const isMax = !nextTier;

          const fmtVal = (tier) => {
            if (catKey === 'topSpeed') return `${Math.round(baseTop * tier.mult)} km/h`;
            if (catKey === 'accel') return `%${Math.round(baseAcc * tier.mult * 100)} İvme`;
            return tier.preview || '';
          };

          const card = document.createElement('div');
          card.className = 'perf-card' + (isMax ? ' maxed' : '') + (stInfo.stockTestMode && lvl > 0 ? ' stock-paused' : '');

          const top = document.createElement('div');
          top.className = 'perf-card-top';
          const title = document.createElement('div');
          title.className = 'perf-card-title';
          title.textContent = `${cat.icon} ${cat.title}`;
          const tag = document.createElement('span');
          tag.className = 'perf-level-tag';
          tag.textContent = isMax ? '3/3 • MAKS' : (lvl === 0 ? 'STOK 0/3' : `KADEME ${lvl}/3`);
          top.appendChild(title);
          top.appendChild(tag);

          const tierName = document.createElement('div');
          tierName.className = 'perf-tier-name';
          tierName.textContent = isMax
            ? `Takılı: ${curTier.name}`
            : `Mevcut: ${curTier.name} → Sonraki: ${nextTier.name}`;

          const segBar = document.createElement('div');
          segBar.className = 'perf-seg-bar';
          for (let s = 1; s <= 3; s++) {
            const seg = document.createElement('div');
            seg.className = 'perf-seg' + (lvl >= s ? ' filled' : '');
            segBar.appendChild(seg);
          }

          const preview = document.createElement('div');
          preview.className = 'perf-preview-row';
          const curSpan = document.createElement('span');
          curSpan.textContent = `Mevcut: ${fmtVal(curTier)}`;
          const nextSpan = document.createElement('span');
          nextSpan.className = 'perf-preview-next';
          nextSpan.textContent = isMax ? '✓ MAKSİMUM' : `→ ${fmtVal(nextTier)}`;
          preview.appendChild(curSpan);
          preview.appendChild(nextSpan);

          const btn = document.createElement('button');
          btn.className = 'perf-upgrade-btn' + (isMax ? ' maxed' : '');
          if (isMax) {
            btn.textContent = '✓ MAKS';
            btn.disabled = true;
          } else {
            const canAfford = cash >= nextTier.cost;
            btn.textContent = `⬆️ Kademe ${lvl + 1} Yükselt — ${nextTier.cost.toLocaleString('tr-TR')} ₺`;
            btn.disabled = !canAfford;
            btn.addEventListener('click', () => {
              if (cb.onBuyPerfUpgrade) cb.onBuyPerfUpgrade(catKey);
            });
          }

          card.appendChild(top);
          card.appendChild(tierName);
          card.appendChild(segBar);
          card.appendChild(preview);
          card.appendChild(btn);
          this.perfUpgradesGrid.appendChild(card);
        });
      }

      // 2. Cosmetics Tab Swatches (Rearview Ornament, Dash Ambient LED, Paint, Cluster Needles, Underglow, Shifter Tesbih)
      const renderSwatches = (container, items, ownedKey, activeKey, itemType) => {
        if (!container) return;
        container.textContent = '';
        const owned = store.get(ownedKey) || [];
        const active = store.get(activeKey);
        items.forEach(item => {
          const isOwned = owned.includes(item.id) || item.cost === 0;
          const isActive = active === item.id;
          const btn = document.createElement('button');
          btn.className = 'swatch-btn' + (isActive ? ' active' : '');
          const dot = document.createElement('span');
          dot.className = 'swatch-dot';
          dot.style.background = item.css;
          const lbl = document.createElement('span');
          lbl.textContent = item.name;
          btn.appendChild(dot); btn.appendChild(lbl);
          if (!isOwned) {
            const pr = document.createElement('span');
            pr.className = 'swatch-price';
            pr.textContent = `${item.cost}₺`;
            btn.appendChild(pr);
          }
          btn.addEventListener('click', () => {
            if (cb.onSelectGarageItem) cb.onSelectGarageItem(itemType, item.id);
          });
          container.appendChild(btn);
        });
      };

      renderSwatches(this.modOrnamentList, CFG.MIRROR_ORNAMENTS || [], 'ownedMirrorOrnaments', 'mirrorOrnament', 'mirrorOrnament');
      renderSwatches(this.modLedList, CFG.LED_COLORS || [], 'ownedLeds', 'ledColor', 'led');
      renderSwatches(this.modPaintList, CFG.PAINT_COLORS || [], 'ownedPaints', 'paintColor', 'paint');
      renderSwatches(this.modNeedleList, CFG.NEEDLE_STYLES || [], 'ownedNeedles', 'needleStyle', 'needle');
      renderSwatches(this.modUnderglowList, CFG.UNDERGLOW_COLORS || [], 'ownedUnderglows', 'underglowColor', 'underglow');
      renderSwatches(this.modTesbihList, CFG.TESBIH_COLORS || [], 'ownedTesbihs', 'tesbihColor', 'tesbih');

      // Xenon Headlight Upgrade button (Default: Halojen Sarı -> Upgradeable: Xenon Far)
      if (this.modXenonBtn) {
        const xOwned = !!store.get('xenonOwned');
        const xEnabled = !!store.get('xenonEnabled');
        this.modXenonBtn.classList.toggle('active', xOwned && xEnabled);
        if (!xOwned) {
          this.modXenonBtn.textContent = `🔒 Xenon Far Yükselt — ${(CFG.XENON_COST || 950).toLocaleString('tr-TR')} ₺`;
        } else {
          this.modXenonBtn.textContent = xEnabled ? '💎 Xenon Far: AÇIK (Halojen Sarıya Dön)' : '🟡 Halojen Sarı: AKTİF (Xenon Aç)';
        }
      }

      // Wheel rims
      if (this.modRimList) {
        this.modRimList.textContent = '';
        const ownedRims = store.get('ownedRims') || ['sport'];
        const curRim = store.get('rimStyle') || 'sport';
        (CFG.RIM_STYLES || []).forEach(r => {
          const isOwned = ownedRims.includes(r.id) || r.cost === 0;
          const btn = document.createElement('button');
          btn.className = 'swatch-btn' + (curRim === r.id ? ' active' : '');
          btn.textContent = isOwned ? r.name : `${r.name} (${r.cost}₺)`;
          btn.addEventListener('click', () => {
            if (cb.onSelectGarageItem) cb.onSelectGarageItem('rim', r.id);
          });
          this.modRimList.appendChild(btn);
        });
      }

      // Plate inputs synced with saved plate
      this.syncPlateInputs(store.get('plateText') || '');

      // Exhaust Pop-Bang button
      if (this.modPopBangBtn) {
        const owned = !!store.get('popBangOwned');
        const enabled = !!store.get('popBangEnabled');
        this.modPopBangBtn.classList.toggle('active', owned && enabled);
        if (!owned) {
          this.modPopBangBtn.textContent = `🔒 Satın Al & Tak — ${(CFG.POPBANG_COST || 1200).toLocaleString('tr-TR')} ₺`;
        } else {
          this.modPopBangBtn.textContent = enabled ? '🔥 Egzoz Pop-Bang: AÇIK (Kapat)' : '🔇 Egzoz Pop-Bang: KAPALI (Aç)';
        }
      }

      // 3. Badges Grid
      if (this.garageBadgesGrid) {
        this.garageBadgesGrid.textContent = '';
        const unlocked = store.get('achievements') || [];
        (CFG.ACHIEVEMENTS || []).forEach(b => {
          const isDone = unlocked.includes(b.id);
          const card = document.createElement('div');
          card.className = 'badge-card' + (isDone ? ' unlocked' : '');
          const icon = document.createElement('div');
          icon.className = 'badge-card-icon';
          icon.textContent = isDone ? b.icon : '🔒';
          const body = document.createElement('div');
          const name = document.createElement('div');
          name.className = 'badge-card-name';
          name.textContent = b.name;
          const desc = document.createElement('div');
          desc.className = 'badge-card-desc';
          desc.textContent = b.desc;
          const state = document.createElement('div');
          state.className = 'badge-card-state';
          state.textContent = isDone ? `✓ AÇILDI (+${b.rewardCash} ₺)` : `Ödül: +${b.rewardCash} ₺`;
          body.appendChild(name); body.appendChild(desc); body.appendChild(state);
          card.appendChild(icon); card.appendChild(body);
          this.garageBadgesGrid.appendChild(card);
        });
      }
    }

    showBadgeUnlock(badge) {
      if (!this.badgePopup || !badge) return;
      this.badgePopIcon.textContent = badge.icon || '🏆';
      this.badgePopName.textContent = badge.name;
      this.badgePopSub.textContent = `+${badge.rewardCash || 0} ₺ • ${badge.desc}`;
      this.badgePopup.classList.remove('hidden');
      requestAnimationFrame(() => this.badgePopup.classList.add('show'));
      clearTimeout(this._badgeTid);
      this._badgeTid = setTimeout(() => {
        this.badgePopup.classList.remove('show');
        setTimeout(() => this.badgePopup.classList.add('hidden'), 300);
      }, 3600);
    }

    _updateBuffBtnGroup(key, lastField, b) {
      const t = b && b.timer > 0 ? b.timer : 0;
      const dur = (b && b.duration) || 5.0;
      const q = t > 0 ? Math.max(1, Math.round(t * 10)) : 0; // 0.1s resolution
      const stateKey = q > 0 ? String(q) : '';
      if (this._last[lastField] === stateKey) return;
      this._last[lastField] = stateKey;
      const pct = q > 0 ? (t / dur).toFixed(2) : '0';
      const lbl = q > 0 ? `${(q / 10).toFixed(1)}s` : '';
      const group = this._buffGroups[key];
      if (!group) return;
      for (let i = 0; i < group.length; i++) {
        const item = group[i];
        item.el.classList.toggle('buff-active', q > 0);
        item.el.style.setProperty('--buff-p', pct);
        if (item.cd) item.cd.textContent = lbl;
      }
    }

    updateHud(run, car, highScore, extra = {}) {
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
      if (this.hudCash && extra.cash !== undefined) {
        const cInt = Math.floor(extra.cash);
        if (this._last.cash !== cInt) {
          this._last.cash = cInt;
          this.hudCash.textContent = cInt.toLocaleString('tr-TR');
        }
      }
      const distStr = car.trip.toFixed(2) + ' km';
      if (this._last.dist !== distStr) {
        this._last.dist = distStr;
        this.hudDist.textContent = distStr;
      }
      // Independent +0.5x Action Buff Indicators (buttons + upper HUD pill, Zero-GC dirty-checked for 60 FPS)
      const buffs = extra.actionBuffs;
      if (buffs) {
        this._updateBuffBtnGroup('smoke', 'buffSmoke', buffs.smoke);
        this._updateBuffBtnGroup('monster', 'buffMonster', buffs.monster);
        this._updateBuffBtnGroup('compliment', 'buffCompliment', buffs.compliment);
      }

      if (this.hudVibeMult) {
        const vb = Number(run.vibeMultBonus || 0);
        let detail = '';
        if (vb > 0.005) {
          if (extra.duelWinTimer && extra.duelWinTimer > 0) detail += `🏆${Math.ceil(extra.duelWinTimer)}s`;
          if (buffs && buffs.compliment && buffs.compliment.timer > 0) detail += (detail ? ' ' : '') + `💖${Math.ceil(buffs.compliment.timer)}s`;
          if (buffs && buffs.monster && buffs.monster.timer > 0) detail += (detail ? ' ' : '') + `🥤${Math.ceil(buffs.monster.timer)}s`;
          if (buffs && buffs.smoke && buffs.smoke.timer > 0) detail += (detail ? ' ' : '') + `🚬${Math.ceil(buffs.smoke.timer)}s`;
          if (detail) detail = ' • ' + detail;
        }
        const vbKey = vb > 0.005 ? `+${vb.toFixed(1)}x${detail}` : '';
        if (this._last.vibeMult !== vbKey) {
          this._last.vibeMult = vbKey;
          if (vbKey) {
            this.hudVibeMult.textContent = `⚡ ${vbKey}`;
            this.hudVibeMult.classList.remove('hidden');
          } else {
            this.hudVibeMult.classList.add('hidden');
          }
        }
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
          if (this._comboPopRaf) cancelAnimationFrame(this._comboPopRaf);
          this._comboPopRaf = requestAnimationFrame(() => {
            this._comboPopRaf = 0;
            if (this._last.combo > 1) this.comboWrap.classList.add('pop');
          });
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

      // Wrong-Way Risk Bonus Pill (reward always stays active!)
      const ww = extra.wrongWay;
      const wwOn = !!(ww && ww.active);
      if (this.wrongWayBadge) {
        if (this._last.wwOn !== wwOn) {
          this._last.wwOn = wwOn;
          this.wrongWayBadge.classList.toggle('hidden', !wwOn);
        }
        if (wwOn) {
          const isDanger = (ww.campDuration || 0) > 5.0;
          if (this._last.wwDanger !== isDanger) {
            this._last.wwDanger = isDanger;
            this.wrongWayBadge.classList.toggle('ww-danger', isDanger);
          }
          const multStr = `TERS ŞERİT x${ww.mult.toFixed(1)}`;
          const distInt = Math.floor(ww.dist);
          if (this._last.wwMult !== multStr) {
            this._last.wwMult = multStr;
            this.wrongWayText.textContent = multStr;
          }
          if (this._last.wwDist !== distInt) {
            this._last.wwDist = distInt;
            this.wrongWayDist.textContent = `${distInt}m`;
          }
        }
      }

      // Police Chase Escape Bar + 2M+ Helicopter Searchlight Lock Pressure
      const ps = extra.policeState;
      const polOn = !!(ps && ps.active);
      if (this.policeHud) {
        if (this._last.policeOn !== polOn) {
          this._last.policeOn = polOn;
          this.policeHud.classList.toggle('hidden', !polOn);
          this.policeHud.classList.remove('police-wanted-mode', 'heli-active', 'heli-locked');
          this._last.policeHeliMode = '';
          this._last.policePct = -1;
        }
        if (polOn) {
          const heliMode = ps.heliActive ? (ps.heliInBeam ? 'heli_lock' : 'heli') : 'normal';
          if (this._last.policeHeliMode !== heliMode) {
            this._last.policeHeliMode = heliMode;
            const mobile = document.body.classList.contains('is-mobile-device');
            this.policeHud.classList.toggle('heli-active', heliMode === 'heli');
            this.policeHud.classList.toggle('heli-locked', heliMode === 'heli_lock');
            if (this.policeHeadLabel) {
              if (heliMode === 'heli_lock') {
                this.policeHeadLabel.textContent = mobile ? '🔦 PROJEKTÖRDEN KAÇ!' : '🔦 PROJEKTÖR KİLİTLENDİ! ŞERİT DEĞİŞ!';
              } else if (heliMode === 'heli') {
                this.policeHeadLabel.textContent = mobile ? '🚁 HELİKOPTER — KAÇ!' : '🚁 HELİKOPTER + POLİS — KAÇ!';
              } else {
                this.policeHeadLabel.textContent = '🚨 POLİS TAKİBİ — KAÇ!';
              }
            }
          }
          const barRatio = (ps.heliActive && ps.heliInBeam) ? (ps.heliLockRatio || 0) : (ps.escapeRatio || 0);
          const pQ = Math.round(Math.max(0, Math.min(100, barRatio * 100)));
          if (this._last.policePct !== pQ) {
            this._last.policePct = pQ;
            this.policeBarFill.style.transform = `scaleX(${(pQ * 0.01).toFixed(2)})`;
          }
        }
      }

      // 1M+ "Cadde Kapışması" Slim Top 2.5 KM Duel Progress Bar
      const ds = extra.duelState;
      const duelOn = !!(ds && ds.active && (ds.phase === 'challenge' || ds.phase === 'racing'));
      if (this.duelHud) {
        if (this._last.duelOn !== duelOn) {
          this._last.duelOn = duelOn;
          this.duelHud.classList.toggle('hidden', !duelOn);
          document.body.classList.toggle('duel-active', duelOn);
        }
        if (duelOn) {
          const rName = ds.rivalName || 'Rakip';
          if (this._last.duelRival !== rName) {
            this._last.duelRival = rName;
            if (this.duelRivalName) this.duelRivalName.textContent = rName;
          }
          const remTxt = ds.phase === 'challenge'
            ? 'HAZIRLAN!'
            : `${Math.max(0, ds.remainingKm || 0).toFixed(2)} km`;
          if (this._last.duelDist !== remTxt) {
            this._last.duelDist = remTxt;
            if (this.duelDist) this.duelDist.textContent = remTxt;
          }
          const pQ = Math.round(Math.max(0, Math.min(100, (ds.playerRatio || 0) * 100)));
          const rQ = Math.round(Math.max(0, Math.min(100, (ds.rivalRatio || 0) * 100)));
          if (this._last.duelPPct !== pQ) {
            this._last.duelPPct = pQ;
            if (this.duelPlayerFill) this.duelPlayerFill.style.transform = `scaleX(${(pQ * 0.01).toFixed(2)})`;
            if (this.duelPlayerDot) this.duelPlayerDot.style.left = `${pQ}%`;
          }
          if (this._last.duelRPct !== rQ) {
            this._last.duelRPct = rQ;
            if (this.duelRivalDot) this.duelRivalDot.style.left = `${rQ}%`;
          }
        }
      }

      // Online Multiplayer Live Ranking Bar (1/4, remaining distance, opponent dots, 15s grace timer)
      const oh = extra.onlineHud;
      const ohOn = !!(oh && oh.active);
      if (this.onlineRaceHud) {
        if (this._last.ohOn !== ohOn) {
          this._last.ohOn = ohOn;
          this.onlineRaceHud.classList.toggle('hidden', !ohOn);
          if (!ohOn) {
            this._last.ohRankKey = '';
            this._last.ohMetaKey = '';
            this._last.ohDistKey = '';
            this._last.ohPPct = -1;
            this._last.ohGraceKey = '';
            this._last.ohOpp0 = -2;
            this._last.ohOpp1 = -2;
            this._last.ohOpp2 = -2;
          }
        }
        if (ohOn) {
          const medal = oh.rank === 1 ? '🥇' : (oh.rank === 2 ? '🥈' : (oh.rank === 3 ? '🥉' : '#'));
          const rkKey = oh.rank <= 3 ? `${medal} ${oh.rank}/${oh.total}` : `#${oh.rank}/${oh.total}`;
          if (this._last.ohRankKey !== rkKey) {
            this._last.ohRankKey = rkKey;
            if (this.onlineRaceRank) this.onlineRaceRank.textContent = rkKey;
          }
          const ruleShort = oh.rule === 'stock' ? 'STOK' : 'MODİFİYE';
          const metaKey = `🌐 #${oh.roomCode || '----'} • ${ruleShort}`;
          if (this._last.ohMetaKey !== metaKey) {
            this._last.ohMetaKey = metaKey;
            if (this.onlineRaceMeta) this.onlineRaceMeta.textContent = metaKey;
          }
          const distKey = oh.finished ? '🏁 BİTTİ' : `${Math.max(0, oh.remainingKm || 0).toFixed(2)} km`;
          if (this._last.ohDistKey !== distKey) {
            this._last.ohDistKey = distKey;
            if (this.onlineRaceDist) this.onlineRaceDist.textContent = distKey;
          }
          const pQ = Math.round(Math.max(0, Math.min(100, (oh.playerRatio || 0) * 100)));
          if (this._last.ohPPct !== pQ) {
            this._last.ohPPct = pQ;
            if (this.onlineRacePlayerFill) this.onlineRacePlayerFill.style.transform = `scaleX(${(pQ * 0.01).toFixed(2)})`;
            if (this.onlineRacePlayerDot) this.onlineRacePlayerDot.style.left = `${pQ}%`;
          }
          const ratios = oh.oppRatios;
          if (ratios) {
            for (let oi = 0; oi < 3; oi++) {
              const dotEl = this.onlineRaceOppDots[oi];
              if (!dotEl) continue;
              const rv = ratios[oi];
              const oQ = rv >= 0 ? Math.round(Math.max(0, Math.min(100, rv * 100))) : -1;
              const field = oi === 0 ? 'ohOpp0' : (oi === 1 ? 'ohOpp1' : 'ohOpp2');
              if (this._last[field] !== oQ) {
                this._last[field] = oQ;
                if (oQ < 0) {
                  dotEl.classList.add('hidden');
                } else {
                  dotEl.classList.remove('hidden');
                  dotEl.style.left = `${oQ}%`;
                }
              }
            }
          }
          const gSec = oh.graceRemSec || 0;
          const gKey = gSec > 0 ? (oh.finished ? `⏱️ Diğer sürücüler bekleniyor: ${gSec} sn` : `⏱️ Bitiş için son ${gSec} sn!`) : '';
          if (this._last.ohGraceKey !== gKey) {
            this._last.ohGraceKey = gKey;
            if (this.onlineRaceGrace) {
              if (!gKey) {
                this.onlineRaceGrace.classList.add('hidden');
              } else {
                this.onlineRaceGrace.textContent = gKey;
                this.onlineRaceGrace.classList.remove('hidden');
              }
            }
          }
        }
      }

      // Active Dynamic Mission Card
      const m = extra.mission;
      if (this.missionCard) {
        if (!m) {
          this.missionCard.classList.add('hidden');
        } else {
          this.missionCard.classList.remove('hidden');
          const key = `${m.id}:${Math.floor(m.progress)}/${m.target}`;
          if (this._last.missionKey !== key) {
            this._last.missionKey = key;
            this.missionTitle.textContent = `${m.icon} ${m.title}`;
            const unit = (m.type === 'wrong_way' || m.type === 'nitro_dist') ? 'm' : (m.type === 'high_speed' ? 'sn' : '');
            this.missionProgTxt.textContent = `${Math.min(m.target, Math.floor(m.progress))}/${m.target}${unit}`;
          }
          const mQ = Math.round(Math.max(0, Math.min(100, (m.progress / Math.max(1, m.target)) * 100)));
          if (this._last.missionPct !== mQ) {
            this._last.missionPct = mQ;
            this.missionBarFill.style.transform = `scaleX(${(mQ * 0.01).toFixed(2)})`;
          }
        }
      }
    }

    showToast(msg, ms = 2100) {
      this.toastEl.textContent = msg;
      this.toastEl.classList.add('show');
      clearTimeout(this._toastTid);
      this._toastTid = setTimeout(() => this.toastEl.classList.remove('show'), ms);
    }

    showGfBubble(msg, ms = 2200) {
      this.gfBubbleEl.textContent = msg;
      this.gfBubbleEl.classList.add('show');
      clearTimeout(this._gfTid);
      this._gfTid = setTimeout(() => {
        this.gfBubbleEl.classList.remove('show');
      }, ms);
    }

    showRageBubble(msg, ms = 1800) {
      this.rageBubbleEl.textContent = msg;
      this.rageBubbleEl.classList.add('show');
      clearTimeout(this._rageTid);
      this._rageTid = setTimeout(() => this.rageBubbleEl.classList.remove('show'), ms);
    }

    clearBubbles() {
      this.gfBubbleEl.classList.remove('show');
      this.rageBubbleEl.classList.remove('show');
      clearTimeout(this._gfTid);
      clearTimeout(this._rageTid);
    }

    // ==================== ONLINE LOBBY & COUNTDOWN UI ====================
    setOnlineModalOpen(open) {
      if (!this.onlineModal) return;
      this.onlineModal.classList.toggle('hidden', !open);
    }

    setOnlineTab(tab) {
      const isJoin = tab === 'join';
      document.querySelectorAll('[data-online-tab]').forEach(b => {
        b.classList.toggle('active', b.dataset.onlineTab === (isJoin ? 'join' : 'host'));
      });
      if (this.onlinePaneHost) this.onlinePaneHost.classList.toggle('hidden', isJoin);
      if (this.onlinePaneJoin) this.onlinePaneJoin.classList.toggle('hidden', !isJoin);
      if (isJoin && this.onlineCodeInput) {
        setTimeout(() => { try { this.onlineCodeInput.focus(); } catch (e) {} }, 40);
      }
    }

    setOnlineJoinCode(code) {
      if (this.onlineCodeInput) {
        this.onlineCodeInput.value = String(code || '').replace(/\D/g, '').slice(0, 4);
      }
    }

    setOnlineStatus(msg, level = 'info') {
      if (!this.onlineStatusBanner) return;
      if (!msg) {
        this.onlineStatusBanner.classList.add('hidden');
        this.onlineStatusBanner.textContent = '';
        this.onlineStatusBanner.className = 'online-status-banner hidden';
        return;
      }
      this.onlineStatusBanner.textContent = msg;
      this.onlineStatusBanner.className = 'online-status-banner' + (level === 'error' ? ' error' : level === 'warn' ? ' warn' : '');
    }

    renderOnlineLobby(state) {
      if (!this.onlineEntryView || !this.onlineRoomView) return;
      const inRoom = !!(state && state.connected && state.roomCode);
      const busy = !!(state && state.connecting);

      this.onlineEntryView.classList.toggle('hidden', inRoom);
      this.onlineRoomView.classList.toggle('hidden', !inRoom);
      if (this.onlineCreateBtn) this.onlineCreateBtn.disabled = busy;
      if (this.onlineJoinBtn) this.onlineJoinBtn.disabled = busy;

      if (!inRoom) return;

      if (this.onlineRoomCodeEl) this.onlineRoomCodeEl.textContent = state.roomCode;
      if (this.onlineSettingsRole) {
        this.onlineSettingsRole.textContent = state.isHost ? '👑 SEN (HOST)' : '👀 CANLI';
      }

      const rule = (state.settings && state.settings.rule) || 'stock';
      const distKm = (state.settings && state.settings.distanceKm) || 2;
      const canEdit = !!(state.isHost && state.settings && state.settings.phase === 'lobby');

      document.querySelectorAll('[data-online-rule]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.onlineRule === rule);
        btn.disabled = !canEdit;
      });
      document.querySelectorAll('[data-online-dist]').forEach(btn => {
        btn.classList.toggle('active', Number(btn.dataset.onlineDist) === distKm);
        btn.disabled = !canEdit;
      });

      const players = Array.isArray(state.players) ? state.players : [];
      if (this.onlinePlayersCount) {
        this.onlinePlayersCount.textContent = `${players.length}/4`;
      }

      if (this.onlinePlayersList) {
        const frag = document.createDocumentFragment();
        const paints = CFG.PAINT_COLORS || [];
        for (let i = 0; i < 4; i++) {
          const p = players[i];
          const row = document.createElement('div');
          if (!p) {
            row.className = 'online-player-row is-empty';
            row.textContent = 'Boş slot — arkadaşın bekleniyor...';
            frag.appendChild(row);
            continue;
          }
          const isMe = p.id === state.myId;
          row.className = 'online-player-row' + (isMe ? ' is-me' : '');

          const main = document.createElement('div');
          main.className = 'online-player-main';

          const dot = document.createElement('span');
          dot.className = 'online-color-dot';
          const pDef = paints.find(c => c.id === p.paintColor);
          dot.style.background = pDef ? pDef.css : '#ef4444';
          main.appendChild(dot);

          const nick = document.createElement('span');
          nick.className = 'online-player-nick';
          nick.textContent = (p.isHost ? '👑 ' : '') + p.nickname + (isMe ? ' (Sen)' : '');
          main.appendChild(nick);

          if (p.plate) {
            const plate = document.createElement('span');
            plate.className = 'lb-plate';
            const tr = document.createElement('span');
            tr.className = 'lb-plate-tr';
            tr.textContent = 'TR';
            const txt = document.createElement('span');
            txt.className = 'lb-plate-txt';
            txt.textContent = p.plate;
            plate.appendChild(tr);
            plate.appendChild(txt);
            main.appendChild(plate);
          }

          const meta = document.createElement('div');
          meta.className = 'online-player-meta';

          const st = document.createElement('span');
          st.className = 'lb-stage-badge ' + (p.stage === 'STG 3' ? 'stg3' : p.stage === 'STG 2' ? 'stg2' : p.stage === 'STG 1' ? 'stg1' : 'stok');
          st.textContent = rule === 'stock' ? 'STOK' : (p.stage || 'STOK');
          meta.appendChild(st);

          const readyPill = document.createElement('span');
          readyPill.className = 'online-ready-pill' + (p.ready || p.isHost ? ' ready' : '');
          readyPill.textContent = p.isHost ? 'HOST' : (p.ready ? '✓ Hazır' : 'Bekliyor');
          meta.appendChild(readyPill);

          row.appendChild(main);
          row.appendChild(meta);
          frag.appendChild(row);
        }
        this.onlinePlayersList.textContent = '';
        this.onlinePlayersList.appendChild(frag);
      }

      if (this.onlineReadyBtn) {
        this.onlineReadyBtn.classList.toggle('hidden', !!state.isHost);
        this.onlineReadyBtn.textContent = state.ready ? '⏳ Hazır İptal' : '✅ Hazırım';
      }
      if (this.onlineStartRaceBtn) {
        this.onlineStartRaceBtn.classList.toggle('hidden', !state.isHost);
        this.onlineStartRaceBtn.disabled = !state.canStart;
        this.onlineStartRaceBtn.textContent = players.length < 2
          ? '🏁 En az 2 sürücü gerekli'
          : '🏁 Yarışı Başlat';
      }
    }

    showOnlineCountdown(text, subText = '', isGo = false) {
      if (!this.onlineCountdownEl) return;
      if (!text) {
        this.onlineCountdownEl.classList.add('hidden');
        return;
      }
      this.onlineCountdownEl.classList.remove('hidden');
      if (this.onlineCountdownNum) {
        this.onlineCountdownNum.textContent = text;
        this.onlineCountdownNum.classList.toggle('go', !!isGo);
      }
      if (this.onlineCountdownSub && subText) {
        this.onlineCountdownSub.textContent = subText;
      }
    }

    showOnlinePodium(data) {
      if (!this.onlinePodiumModal || !data) return;
      if (this.onlinePodiumMeta) {
        const rTxt = data.rule === 'stock' ? 'SADECE STOK' : 'SERBEST MODİFİYE';
        this.onlinePodiumMeta.textContent = `🌐 ODA #${data.roomCode || '----'} • ${rTxt} • ${data.distanceKm} KM`;
      }
      if (this.onlinePodiumTitle) {
        this.onlinePodiumTitle.textContent = data.myRank === 1
          ? '🥇 ŞAMPİYON OLDUN!'
          : `🏆 KAPIŞMA BİTTİ — ${data.myRank}. OLDUN`;
      }
      if (this.onlinePodiumRewardBanner) {
        if (data.myReward > 0) {
          this.onlinePodiumRewardBanner.textContent = `💰 +${data.myReward.toLocaleString('tr-TR')} ₺ Online Kapışma Ödülü cüzdanına eklendi!`;
          this.onlinePodiumRewardBanner.classList.remove('hidden');
        } else {
          this.onlinePodiumRewardBanner.classList.add('hidden');
        }
      }
      if (this.onlinePodiumList) {
        const frag = document.createDocumentFragment();
        const entries = Array.isArray(data.entries) ? data.entries : [];
        for (let i = 0; i < entries.length; i++) {
          const e = entries[i];
          const row = document.createElement('div');
          const rNum = i + 1;
          row.className = `podium-row rank-${Math.min(3, rNum)}` + (e.isMe ? ' is-me' : '');

          const left = document.createElement('div');
          left.className = 'podium-left';

          const medal = document.createElement('span');
          medal.className = 'podium-medal';
          medal.textContent = rNum === 1 ? '🥇' : (rNum === 2 ? '🥈' : (rNum === 3 ? '🥉' : `#${rNum}`));
          left.appendChild(medal);

          const nick = document.createElement('span');
          nick.className = 'podium-nick';
          nick.textContent = e.nickname + (e.isMe ? ' (Sen)' : '');
          left.appendChild(nick);

          if (e.plate) {
            const plate = document.createElement('span');
            plate.className = 'lb-plate';
            const tr = document.createElement('span');
            tr.className = 'lb-plate-tr';
            tr.textContent = 'TR';
            const txt = document.createElement('span');
            txt.className = 'lb-plate-txt';
            txt.textContent = e.plate;
            plate.appendChild(tr);
            plate.appendChild(txt);
            left.appendChild(plate);
          }

          const right = document.createElement('div');
          right.className = 'podium-right';

          const st = document.createElement('span');
          const stCode = data.rule === 'stock' ? 'STOK' : (e.stage || 'STOK');
          st.className = 'lb-stage-badge ' + (stCode === 'STG 3' ? 'stg3' : stCode === 'STG 2' ? 'stg2' : stCode === 'STG 1' ? 'stg1' : 'stok');
          st.textContent = stCode;
          right.appendChild(st);

          const timeEl = document.createElement('span');
          timeEl.className = 'podium-time';
          timeEl.textContent = e.finished ? `${e.finishTime.toFixed(2)} sn` : `DNF • ${(e.distMeters / 1000).toFixed(2)} km`;
          right.appendChild(timeEl);

          const cashEl = document.createElement('span');
          cashEl.className = 'podium-cash' + (e.reward > 0 ? '' : ' dnf');
          cashEl.textContent = e.reward > 0 ? `+${e.reward.toLocaleString('tr-TR')} ₺` : '0 ₺';
          right.appendChild(cashEl);

          row.appendChild(left);
          row.appendChild(right);
          frag.appendChild(row);
        }
        this.onlinePodiumList.textContent = '';
        this.onlinePodiumList.appendChild(frag);
      }
      if (this.onlineRematchBtn) {
        this.onlineRematchBtn.textContent = data.isHost
          ? '🔄 Tekrar Yarış (Aynı Oda)'
          : '🔄 Lobiye Dön (Aynı Oda)';
      }
      this.onlinePodiumModal.classList.remove('hidden');
    }

    hideOnlinePodium() {
      if (this.onlinePodiumModal) this.onlinePodiumModal.classList.add('hidden');
    }

    updateOnlinePodiumHost(isHost) {
      if (this.onlineRematchBtn) {
        this.onlineRematchBtn.textContent = isHost
          ? '🔄 Tekrar Yarış (Aynı Oda)'
          : '🔄 Lobiye Dön (Aynı Oda)';
      }
    }

    setOnlinePauseMode(isOnline) {
      if (this.pauseRestartBtn) {
        this.pauseRestartBtn.style.display = isOnline ? 'none' : '';
      }
      if (this.pauseMenuBtn) {
        this.pauseMenuBtn.textContent = isOnline ? '🚪 Odadan Çık & Menü' : '🏠 Ana Menü';
      }
    }
  }

  CC.UIManager = UIManager;
})(window.CaddeCity = window.CaddeCity || {});
