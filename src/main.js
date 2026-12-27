(function (CC) {
  'use strict';

  const M = CC.MathUtil;
  const CFG = CC.CONFIG;

  function waitForThree(timeoutMs = 6000) {
    return new Promise((resolve, reject) => {
      if (typeof window.THREE !== 'undefined') { resolve(); return; }
      const start = performance.now();
      const iv = setInterval(() => {
        if (typeof window.THREE !== 'undefined') {
          clearInterval(iv);
          resolve();
        } else if (performance.now() - start > timeoutMs) {
          clearInterval(iv);
          reject(new Error('Three.js yüklenemedi'));
        }
      }, 60);
    });
  }

  function detectMobileDevice() {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('mobile') === '1' || params.get('touch') === '1') return true;
      if (params.get('mobile') === '0' || params.get('desktop') === '1') return false;
    } catch (e) {}
    const coarse = !!(window.matchMedia && (
      window.matchMedia('(pointer: coarse)').matches ||
      window.matchMedia('(any-pointer: coarse)').matches
    ));
    const noHover = !!(window.matchMedia && window.matchMedia('(hover: none)').matches);
    const maxTouch = (navigator.maxTouchPoints || 0) > 0 || ('ontouchstart' in window);
    const ua = navigator.userAgent || '';
    const uaMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet|Silk/i.test(ua);
    const isIpadDesktopUA = /Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1;
    return Boolean(uaMobile || isIpadDesktopUA || coarse || (maxTouch && noHover));
  }

  // Apply mobile & portrait classes immediately (before WebGL boot) to prevent any 1-frame flash in portrait
  if (document.body) {
    const earlyMobile = detectMobileDevice();
    document.body.classList.toggle('is-mobile-device', earlyMobile);
    document.body.classList.toggle('is-portrait-lock', earlyMobile && window.innerHeight > window.innerWidth);
  }

  function bootGame() {
    const store = new CC.StorageManager();
    let isMobileDevice = detectMobileDevice();
    let isPortraitBlocked = isMobileDevice && window.innerHeight > window.innerWidth;
    let pausedByPortrait = false;
    document.body.classList.toggle('is-mobile-device', isMobileDevice);
    document.body.classList.toggle('is-portrait-lock', isPortraitBlocked);

    // ==================== 1. RENDERER, SCENE, CAMERA & ADAPTIVE DPR ====================
    const container = document.getElementById('webgl-container');
    const fxCanvas = document.getElementById('fx-canvas');

    let renderer;
    let rendererAntialias = true;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch (e) {
      rendererAntialias = false;
      renderer = new THREE.WebGLRenderer({ antialias: false });
    }

    const AUTO_DPR_LADDER_MOBILE = [1.0, 1.25, 1.5, 2.0, 2.25];
    const AUTO_DPR_LADDER_DESKTOP = [0.85, 1.0, 1.15, 1.25, 1.5];
    let graphicsQuality = store.get('graphicsQuality');
    if (graphicsQuality !== 'low' && graphicsQuality !== 'high') graphicsQuality = 'auto';
    document.body.classList.toggle('quality-low', graphicsQuality === 'low');

    function getAutoDprRungs() {
      const devDpr = window.devicePixelRatio || 1;
      const ladder = isMobileDevice ? AUTO_DPR_LADDER_MOBILE : AUTO_DPR_LADDER_DESKTOP;
      const maxAuto = isMobileDevice ? Math.min(devDpr, 2.25) : Math.min(Math.max(devDpr, 1.0), 1.5);
      const rungs = ladder.filter(v => v <= maxAuto + 0.001);
      if (rungs.length === 0) rungs.push(Math.min(devDpr, 1.0));
      else if (maxAuto - rungs[rungs.length - 1] > 0.05) rungs.push(Number(maxAuto.toFixed(2)));
      return rungs;
    }

    function getInitialAutoDpr() {
      const devDpr = window.devicePixelRatio || 1;
      return isMobileDevice ? Math.min(devDpr, 2.0) : Math.min(devDpr, 1.25);
    }

    const dynRes = {
      targetDpr: getInitialAutoDpr(),
      appliedDpr: -1,
      sampleFrames: 0,
      sampleTime: 0,
      highFpsStreak: 0,
      cooldown: 0,
      lastAvgFps: 60
    };

    function computeDesiredDpr() {
      const devDpr = window.devicePixelRatio || 1;
      if (graphicsQuality === 'low') return isMobileDevice ? 1.0 : 0.9;
      if (graphicsQuality === 'high') return Math.min(devDpr, isMobileDevice ? 2.5 : 2.0);
      const maxAuto = isMobileDevice ? Math.min(devDpr, 2.25) : Math.min(Math.max(devDpr, 1.0), 1.5);
      return M.clamp(dynRes.targetDpr, isMobileDevice ? 1.0 : 0.85, maxAuto);
    }

    const initialDpr = Number(computeDesiredDpr().toFixed(2));
    dynRes.appliedDpr = initialDpr;
    renderer.setPixelRatio(initialDpr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.shadowMap.enabled = false;
    if ('outputEncoding' in renderer && THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    if (THREE.ACESFilmicToneMapping !== undefined) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.96;
    }
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x8ec5e8);
    scene.fog = new THREE.FogExp2(0xd8e6f0, 0.0044);

    const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 640);
    camera.rotation.order = 'YXZ';

    // Procedural Day & Night PMREM environment reflections (warm horizon + crisp sky top -> natural automotive speculars!)
    const envMaps = { day: null, night: null };
    try {
      if (THREE.PMREMGenerator) {
        const pmrem = new THREE.PMREMGenerator(renderer);
        const dayEnv = new THREE.Scene();
        dayEnv.background = new THREE.Color(0x5fa6de);
        dayEnv.add(new THREE.Mesh(
          new THREE.SphereGeometry(20, 14, 10),
          new THREE.MeshBasicMaterial({ color: 0xe6f2ff, side: THREE.BackSide })
        ));
        const warmBand = new THREE.Mesh(
          new THREE.CylinderGeometry(19, 19, 6, 16, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xf7e3c6, side: THREE.BackSide })
        );
        warmBand.position.y = -1.0;
        dayEnv.add(warmBand);
        envMaps.day = pmrem.fromScene(dayEnv, 0.04).texture;

        const nightEnv = new THREE.Scene();
        nightEnv.background = new THREE.Color(0x070d1e);
        const cityGlow = new THREE.Mesh(
          new THREE.CylinderGeometry(18, 18, 5, 16, 1, true),
          new THREE.MeshBasicMaterial({ color: 0x3b2c1a, side: THREE.BackSide })
        );
        cityGlow.position.y = 1.5;
        nightEnv.add(cityGlow);
        envMaps.night = pmrem.fromScene(nightEnv, 0.05).texture;

        scene.environment = envMaps.day;
        pmrem.dispose();
      }
    } catch (err) {}

    // ==================== 2. CORE SUBSYSTEMS ====================
    const texFactory = new CC.TextureFactory(renderer);
    const world = new CC.CityWorld(scene, texFactory);
    const playerCar = new CC.PlayerCar(scene, texFactory);
    if (typeof playerCar.setDisplayQuality === 'function') {
      playerCar.setDisplayQuality(graphicsQuality === 'low' || isMobileDevice);
    }
    const traffic = new CC.TrafficManager(scene, texFactory);
    const opponentPool = CC.OpponentPool ? new CC.OpponentPool(scene, texFactory) : null;
    const fx = new CC.FxOverlay(fxCanvas);
    fx.setQualityMode(graphicsQuality);
    fx.setDynamicLow(graphicsQuality === 'auto' && isMobileDevice && dynRes.appliedDpr <= 1.25);
    const leaderboard = new CC.LeaderboardClient(store);

    const audio = new CC.DeepAudioEngine({
      masterVol: store.get('masterVol') / 100,
      tapeVol: store.get('tapeVol') / 100,
      muted: store.get('muted')
    });

    const activeTimeouts = new Set();
    function scheduleSafe(fn, ms) {
      const id = setTimeout(() => {
        activeTimeouts.delete(id);
        fn();
      }, ms);
      activeTimeouts.add(id);
      return id;
    }
    function clearScheduled() {
      activeTimeouts.forEach(id => clearTimeout(id));
      activeTimeouts.clear();
    }

    // ==================== 3. GAME STATE & CAR PHYSICS STATE ====================
    let gameState = 'menu';
    let camViewMode = store.get('camViewMode') || 'ideal';
    let weatherMode = store.get('weatherMode') || 'sunny';
    let manualMode = !!store.get('manualMode');
    let mouseLookEnabled = store.get('mouseLook') !== false;
    let hitStopTimer = 0;

    const keys = { w: false, s: false, a: false, d: false, nitro: false };

    const run = {
      mode: store.get('gameMode') || 'overtake',
      score: 0,
      hp: CFG.MAX_HP,
      combo: 0,
      comboTimer: 0,
      maxCombo: 1,
      nearMisses: 0,
      maxSpeed: 0,
      difficulty: 1,
      vibeMultBonus: 0,
      highwayPhase: 0, // 0 = Aksaray City, 1 = 1M+ E-90 Night Rain & Hasan Dağı, 2 = 2M+ Endgame
      nextDuelScore: 1000000,
      duelPending: false,
      duelWinMultTimer: 0,
      testMode: false
    };

    // Independent +0.5x temporary buff timers (Compliment: 5s | Monster & Cigarette: 10s — zero extra cooldown!)
    const ACTION_BUFF_DUR = CFG.ACTION_BUFF_DURATION || 5.0;
    const CONSUMABLE_BUFF_DUR = CFG.CONSUMABLE_BUFF_DURATION || 10.0;
    const ACTION_BUFF_VAL = CFG.ACTION_BUFF_BONUS || 0.5;
    const actionBuffs = {
      compliment: { timer: 0, duration: ACTION_BUFF_DUR, bonus: ACTION_BUFF_VAL },
      monster:    { timer: 0, duration: CONSUMABLE_BUFF_DUR, bonus: ACTION_BUFF_VAL },
      smoke:      { timer: 0, duration: CONSUMABLE_BUFF_DUR, bonus: ACTION_BUFF_VAL }
    };

    function syncActionBuffBonus() {
      const total =
        (actionBuffs.compliment.timer > 0 ? actionBuffs.compliment.bonus : 0) +
        (actionBuffs.monster.timer > 0 ? actionBuffs.monster.bonus : 0) +
        (actionBuffs.smoke.timer > 0 ? actionBuffs.smoke.bonus : 0) +
        (run.duelWinMultTimer > 0 ? 1.0 : 0);
      run.vibeMultBonus = Math.round(total * 10) / 10;
      return run.vibeMultBonus;
    }

    const car = {
      x: CFG.LANES[2],
      speed: 0,
      prevSpeed: 0,
      accelForce: 0,
      steer: 0,
      wheelRot: 0,
      gear: 1,
      rpm: 900,
      throttle: 0,
      shiftClutch: 0,
      highBeam: 0,
      highBeamTimer: 0,
      highBeamCooldown: 0,
      nitro: 65,
      nitroActive: false,
      wasNitroActive: false,
      pitchOffset: 0,
      shake: 0,
      hitFlash: 0,
      invulnTimer: 0,
      hazardActive: false,
      curbSparkTimer: 0,
      highwayRainActive: false,
      highwayNightActive: false,
      odo: 48215.4,
      trip: 0
    };

    const shiftAnim = {
      timer: 0, duration: 0.34,
      fromX: -0.028, fromZ: -0.028,
      toX: -0.028, toZ: -0.028,
      curX: -0.028, curZ: -0.028
    };
    const tesbihPhys = { angle: 0, angVel: 0, pitch: 0, pitchVel: 0 };
    const acState = { level: 0, knobAngle: -0.6 };
    const gfState = {
      greetTimer: 0, lookTimer: 0, shockTimer: 0, complimentTimer: 0,
      chatCooldown: 5, ambientTimer: 16, stareTimer: 0, stareCooldown: 0,
      nitroCooldown: 0, highSpeedCooldown: 0, smokeCooldown: 0, drinkCooldown: 0, highBeamCooldown: 0, musicCooldown: 0,
      lastLine: ''
    };

    function pickGfLine(pool) {
      if (!pool || !pool.length) return '';
      if (pool.length === 1) return pool[0];
      let chosen = pool[Math.floor(Math.random() * pool.length)];
      if (chosen === gfState.lastLine) {
        chosen = pool[(pool.indexOf(chosen) + 1) % pool.length];
      }
      gfState.lastLine = chosen;
      return chosen;
    }

    function speakGf(poolOrText, ms = 2400, force = false) {
      if (!force && gfState.chatCooldown > 0) return false;
      const line = Array.isArray(poolOrText) ? pickGfLine(poolOrText) : poolOrText;
      if (!line) return false;
      ui.showGfBubble(line, ms);
      gfState.chatCooldown = Math.max(2.4, ms / 1000 + 0.35);
      gfState.ambientTimer = 18 + Math.random() * 12;
      return true;
    }
    const rageState = { timer: 0, leanAmount: 0 };
    const smokeState = { timer: 0, phase: 'idle', exhaled: false };
    // Monster sip ('V' key): elapsed runs 0..DRINK_DURATION while the right hand lifts the can from the console
    const DRINK_DURATION = 2.7;
    const drinkState = { active: false, elapsed: 0, duration: DRINK_DURATION, headTilt: 0 };
    // Combined Compliment + Leg Caress ('L' key): smooth right-hand leg caress + 0.30s glance toward passenger (PC & Mobile)
    const complimentState = {
      active: false, elapsed: 0, duration: 1.45,
      camActive: false, camElapsed: 0, camIn: 0.18, camHold: 0.30, camOut: 0.22
    };
    const hornState = {
      held: false, active: false, phase: 0, impacted: false,
      minHoldTimer: 0, releaseTimer: 0,
      padDepth: 0, wheelRecoil: 0, camRecoil: 0, reactCooldown: 0
    };
    const lookState = { yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0, mouseNormX: 0, mouseNormY: 0 };
    const chaseCam = { x: CFG.LANES[2], fov: 72 };

    // ==================== 3b. GARAGE, WRONG-WAY, MISSIONS, POLICE & BADGES STATE ====================
    let activeCarDef = (CFG.PLAYER_CARS || []).find(c => c.id === store.get('carModel')) || (CFG.PLAYER_CARS && CFG.PLAYER_CARS[0]);
    const lbScopes = { start: 'all', gameover: 'all' };
    const lbModes = { start: 'all', gameover: 'all' };
    const wrongWayState = {
      active: false,
      dist: 0,
      time: 0,
      mult: 2.0,
      warnCooldown: 0,
      campDuration: 0,
      wantedRatio: 0,
      campAlertCooldown: 0,
      rewardPaused: false
    };
    const missionState = { list: [], completedThisRun: 0 };
    let popBangCooldown = 0;
    let prevThrottleKey = false;
    let bankedScoreForCash = 0;

    function checkUnlockBadge(id) {
      if (run.testMode) return false;
      if (!store.unlockAchievement(id)) return false;
      const badge = (CFG.ACHIEVEMENTS || []).find(b => b.id === id);
      if (!badge) return false;
      if (badge.rewardCash > 0) store.addCash(badge.rewardCash);
      audio.playRewardChime(true);
      ui.showBadgeUnlock(badge);
      ui.syncEconomySummary(store);
      return true;
    }

    function persistActiveMissions() {
      if (run.testMode) return;
      const compact = missionState.list.map(m => ({ id: m.id, progress: m.done ? m.target : Math.floor(m.progress || 0), done: !!m.done }));
      store.set('activeMissions', compact);
    }

    function ensureActiveMissions(replaceCompleted = false, resetProgressForRun = false) {
      const pool = CFG.MISSIONS || [];
      if (!pool.length) { missionState.list = []; return missionState.list; }
      const byId = Object.create(null);
      for (let i = 0; i < pool.length; i++) byId[pool[i].id] = pool[i];

      let base = missionState.list.length ? missionState.list : (store.get('activeMissions') || []);
      const kept = [];
      const usedIds = new Set();
      const replacedIds = new Set();

      for (let i = 0; i < base.length && kept.length < 3; i++) {
        const raw = base[i];
        if (!raw || !byId[raw.id] || usedIds.has(raw.id)) continue;
        if (replaceCompleted && raw.done) {
          replacedIds.add(raw.id);
          continue;
        }
        const def = byId[raw.id];
        usedIds.add(def.id);
        kept.push(Object.assign({}, def, {
          progress: raw.done ? def.target : (resetProgressForRun ? 0 : Math.max(0, Number(raw.progress) || 0)),
          done: !!raw.done
        }));
      }

      // Fill missing slots up to 3 distinct street missions (prefer ones not just completed)
      const avail = pool.filter(m => !usedIds.has(m.id) && !replacedIds.has(m.id));
      const fallback = pool.filter(m => !usedIds.has(m.id) && replacedIds.has(m.id));
      const pickFrom = (arr) => {
        if (!arr.length) return null;
        const idx = Math.floor(Math.random() * arr.length);
        return arr.splice(idx, 1)[0];
      };

      while (kept.length < 3 && (avail.length || fallback.length)) {
        const picked = pickFrom(avail) || pickFrom(fallback);
        if (!picked) break;
        usedIds.add(picked.id);
        kept.push(Object.assign({}, picked, { progress: 0, done: false }));
      }

      missionState.list = kept;
      persistActiveMissions();
      if (ui && ui.renderMissionsSummary) ui.renderMissionsSummary(missionState.list);
      return missionState.list;
    }

    function resetCleanDistMission() {
      for (let i = 0; i < missionState.list.length; i++) {
        const m = missionState.list[i];
        if (m && !m.done && m.type === 'clean_dist') m.progress = 0;
      }
    }

    function advanceMission(type, amount) {
      if (!missionState.list.length || amount <= 0) return;
      for (let i = 0; i < missionState.list.length; i++) {
        const m = missionState.list[i];
        if (!m || m.done || m.type !== type) continue;
        m.progress = Math.min(m.target, m.progress + amount);
        if (m.progress >= m.target) {
          m.done = true;
          m.progress = m.target;
          const rewardScore = m.rewardScore || 800;
          const rewardCash = m.rewardCash || 250;
          run.score += rewardScore;
          missionState.completedThisRun++;
          if (!run.testMode) {
            store.addCash(rewardCash);
            const totalDone = (store.get('totalMissionsDone') || 0) + 1;
            store.set('totalMissionsDone', totalDone);
            persistActiveMissions();
            if (totalDone >= 3) checkUnlockBadge('gorev_ustasi');
            ui.syncEconomySummary(store);
          }
          audio.playRewardChime(false);
          // Upper toast only during driving (never covers center windshield!)
          ui.showToast(`🎯 Görev Tamamlandı! +${rewardCash} ₺ — ${m.title}`, 2600);
          speakGf(CFG.GF_MISSION_REACT, 2300, false);
          if (ui.renderMissionsSummary) ui.renderMissionsSummary(missionState.list);
        }
      }
    }

    function checkTripleBuffMission() {
      if (actionBuffs.compliment.timer > 0 && actionBuffs.monster.timer > 0 && actionBuffs.smoke.timer > 0) {
        advanceMission('triple_buff', 1);
      }
    }

    function triggerPoliceChase(reasonText) {
      if (!traffic.startPoliceChase(car.x)) return;
      audio.playRadarFlash();
      ui.showToast(reasonText || '🚨 TRAFİK POLİSİ PEŞİNDE! Hızlanıp atlat!', 2800);
      gfState.shockTimer = 1.25;
      speakGf(CFG.GF_POLICE_START, 2600, true);
    }

    function triggerPopBangEffect(burstCount = 3) {
      if (!store.get('popBangOwned') || !store.get('popBangEnabled')) return;
      if (popBangCooldown > 0) return;
      popBangCooldown = 0.75;
      audio.playPopBang(burstCount);
      playerCar.triggerPopBangFlame();
    }

    let _perfUpCache = null;
    let _perfUpCacheStockKey = null;

    function invalidatePerfCache() {
      _perfUpCache = null;
      _perfUpCacheStockKey = null;
    }

    function getPerfUpgradeMultipliers() {
      const onlineStock = !!(onlineRun && onlineRun.active && onlineRun.rule === 'stock');
      if (_perfUpCache && _perfUpCacheStockKey === onlineStock) return _perfUpCache;
      const pu = CFG.PERF_UPGRADES;
      const gCfg = store.getGarageConfig();
      const stageInfo = CC.computeStageInfo(gCfg);
      const isStock = stageInfo.stockTestMode || onlineStock;

      const effTier = (key) => {
        if (!pu || !pu[key]) return { level: 0 };
        const lvl = isStock ? 0 : Math.max(0, Math.min(3, Math.floor(Number(gCfg[pu[key].storageKey]) || 0)));
        return pu[key].tiers[lvl] || pu[key].tiers[0];
      };

      const accTier = effTier('accel');
      const spdTier = effTier('topSpeed');
      const ledTier = effTier('led');
      const hndTier = effTier('handling');
      const nitTier = effTier('nitro');

      _perfUpCacheStockKey = onlineStock;
      _perfUpCache = {
        accelMult: accTier.mult !== undefined ? accTier.mult : 1.0,
        speedMult: spdTier.mult !== undefined ? spdTier.mult : 1.0,
        brakeMult: hndTier.brakeMult !== undefined ? hndTier.brakeMult : 1.0,
        steerMult: hndTier.steerMult !== undefined ? hndTier.steerMult : 1.0,
        nitroRegenMult: nitTier.regenMult !== undefined ? nitTier.regenMult : 1.0,
        nitroDrainMult: nitTier.drainMult !== undefined ? nitTier.drainMult : 1.0,
        accelLevel: accTier.level || 0,
        speedLevel: spdTier.level || 0,
        ledLevel: ledTier.level || 0,
        handlingLevel: hndTier.level || 0,
        nitroLevel: nitTier.level || 0,
        stage: isStock ? 'STOK' : stageInfo.stage,
        stageNum: isStock ? 0 : stageInfo.stageNum,
        stageClass: isStock ? 'stok' : stageInfo.stageClass,
        stockTestMode: isStock,
        ownedTotal: stageInfo.ownedTotal,
        activeTotal: stageInfo.activeTotal
      };
      return _perfUpCache;
    }

    function applyGarageToGame() {
      invalidatePerfCache();
      const gCfg = store.getGarageConfig();
      const stageInfo = CC.computeStageInfo(gCfg);
      activeCarDef = (CFG.PLAYER_CARS || []).find(c => c.id === gCfg.carModel) || (CFG.PLAYER_CARS && CFG.PLAYER_CARS[0]);
      playerCar.applyGarageConfig(gCfg);
      audio.setEngineProfile(activeCarDef);
      audio.setStageLevel(stageInfo.stageNum);
      ui.syncEconomySummary(store);
    }

    function handleToggleStockTestMode() {
      audio.init();
      audio.resume();
      const next = !store.get('stockTestMode');
      store.set('stockTestMode', next);
      audio.playGarageClick();
      applyGarageToGame();
      ui.renderGarage(store);
      ui.showToast(
        next
          ? '🏁 Stok Modda Sür: AÇIK — Parçaların korunur, bu tur STOK sayılır!'
          : '⚡ Stok Mod: KAPALI — Yükseltmelerin tekrar aktif!',
        2200
      );
    }

    function handleBuyPerfUpgrade(category) {
      audio.init();
      audio.resume();
      const cat = CFG.PERF_UPGRADES && CFG.PERF_UPGRADES[category];
      if (!cat) return;
      const curLvl = Math.max(0, Math.min(3, Math.floor(Number(store.get(cat.storageKey)) || 0)));
      if (curLvl >= 3) {
        ui.showToast(`✓ ${cat.title} zaten maksimum seviyede!`, 1800);
        return;
      }
      const nextTier = cat.tiers[curLvl + 1];
      if (!nextTier) return;
      if (!store.spendCash(nextTier.cost)) {
        ui.showToast(`💰 Yetersiz bakiye! ${nextTier.cost.toLocaleString('tr-TR')} ₺ gerekiyor.`, 2100);
        return;
      }
      store.set(cat.storageKey, curLvl + 1);
      // If buying LED/Zenon, keep legacy xenon flags aligned cleanly
      if (category === 'led') {
        store.set('xenonOwned', true);
        store.set('xenonEnabled', true);
      }
      audio.playRewardChime(false);
      applyGarageToGame();
      ui.renderGarage(store);
      const stInfo = CC.computeStageInfo(store.getGarageConfig());
      ui.showToast(`✅ ${cat.icon} Kademe ${curLvl + 1} takıldı: ${nextTier.name} (${stInfo.ownedStage})`, 2300);
      checkUnlockBadge('modifiyeci');
    }

    function handleSelectGarageItem(itemType, itemId) {
      audio.init();
      audio.resume();
      const hiScore = Math.floor(store.get('highScore') || 0);
      let list = [], ownedKey = '', activeKey = '', label = '';

      if (itemType === 'paint') { list = CFG.PAINT_COLORS; ownedKey = 'ownedPaints'; activeKey = 'paintColor'; label = 'Boya'; }
      else if (itemType === 'led') { list = CFG.LED_COLORS; ownedKey = 'ownedLeds'; activeKey = 'ledColor'; label = 'Ambiyans LED'; }
      else if (itemType === 'mirrorOrnament') { list = CFG.MIRROR_ORNAMENTS; ownedKey = 'ownedMirrorOrnaments'; activeKey = 'mirrorOrnament'; label = 'Ayna Süsü'; }
      else if (itemType === 'needle') { list = CFG.NEEDLE_STYLES; ownedKey = 'ownedNeedles'; activeKey = 'needleStyle'; label = 'Kadran İbresi'; }
      else if (itemType === 'underglow') { list = CFG.UNDERGLOW_COLORS; ownedKey = 'ownedUnderglows'; activeKey = 'underglowColor'; label = 'Araç Altı LED'; }
      else if (itemType === 'tesbih') { list = CFG.TESBIH_COLORS; ownedKey = 'ownedTesbihs'; activeKey = 'tesbihColor'; label = 'Vites Tesbihi'; }
      else if (itemType === 'rim') { list = CFG.RIM_STYLES; ownedKey = 'ownedRims'; activeKey = 'rimStyle'; label = 'Jant'; }
      else return;

      const item = (list || []).find(x => x.id === itemId);
      if (!item) return;

      const owned = store.get(ownedKey) || [];
      const freeByScore = itemType === 'car' && item.unlockScore > 0 && hiScore >= item.unlockScore;
      let isOwned = owned.includes(item.id) || item.cost === 0 || freeByScore;

      if (!isOwned) {
        if (!store.spendCash(item.cost)) {
          ui.showToast(`💰 Yetersiz bakiye! ${item.cost.toLocaleString('tr-TR')} ₺ gerekiyor.`, 2200);
          return;
        }
        store.addOwnedItem(ownedKey, item.id);
        ui.showToast(`✅ Satın alındı & takıldı: ${item.name}`, 2100);
        audio.playRewardChime(false);
      } else {
        if (freeByScore && !owned.includes(item.id)) store.addOwnedItem(ownedKey, item.id);
        audio.playGarageClick();
        ui.showToast(`🔧 ${label} seçildi: ${item.name}`, 1600);
      }

      store.set(activeKey, item.id);
      applyGarageToGame();
      ui.renderGarage(store);
      checkUnlockBadge('modifiyeci');
    }

    function getActivePlate() {
      const uiPlate = ui.getPlateValue ? ui.getPlateValue() : '';
      return CC.LeaderboardClient.sanitizePlate(uiPlate || store.get('plateText') || '');
    }

    function syncOnlinePlateIfPossible(cleanPlate) {
      const activeNick = getActiveNickname();
      if (!activeNick) return;
      const scope = gameState === 'gameover' ? lbScopes.gameover : lbScopes.start;
      const mode = gameState === 'gameover' ? lbModes.gameover : lbModes.start;
      leaderboard.updatePlate(activeNick, cleanPlate, 10, scope, mode).then(res => {
        if (gameState === 'gameover') {
          ui.renderLeaderboard('gameover', res, activeNick, Math.floor(run.score));
        } else if (gameState === 'menu') {
          ui.renderLeaderboard('start', res, activeNick);
        }
      });
    }

    function handlePlateLiveChange(cleanPlate) {
      if (cleanPlate) {
        store.set('plateText', cleanPlate);
        applyGarageToGame();
      }
    }

    function handlePlateCommit(cleanPlate, mid = '', end = '', notify = false) {
      if (!cleanPlate && !mid && !end) {
        store.set('plateText', '');
        applyGarageToGame();
        syncOnlinePlateIfPossible('');
        return;
      }
      if (!cleanPlate) return;
      store.set('plateText', cleanPlate);
      applyGarageToGame();
      syncOnlinePlateIfPossible(cleanPlate);
      if (notify) ui.showToast(`🪪 Plaka ayarlandı: ${cleanPlate}`, 1700);
    }

    function handleSavePlate(rawPlate, mid = '', end = '') {
      audio.init();
      audio.resume();
      const clean = CC.LeaderboardClient.sanitizePlate(rawPlate || '');
      if (!clean && !mid && !end) {
        store.set('plateText', '');
        applyGarageToGame();
        ui.renderGarage(store);
        syncOnlinePlateIfPossible('');
        ui.showToast('🪪 Özel plaka temizlendi', 1600);
        return;
      }
      if (!clean) {
        ui.showToast('🪪 Plakanın her iki bölümünü doldur (örn: 68 AKS 068)', 2100);
        return;
      }
      store.set('plateText', clean);
      applyGarageToGame();
      audio.playGarageClick();
      ui.renderGarage(store);
      syncOnlinePlateIfPossible(clean);
      ui.showToast(`🪪 Özel plaka takıldı: ${clean}`, 1900);
      checkUnlockBadge('modifiyeci');
    }

    function handleTogglePopBang() {
      audio.init();
      audio.resume();
      if (!store.get('popBangOwned')) {
        const cost = CFG.POPBANG_COST || 1200;
        if (!store.spendCash(cost)) {
          ui.showToast(`💰 Yetersiz bakiye! Egzoz Pop-Bang için ${cost.toLocaleString('tr-TR')} ₺ gerek.`, 2200);
          return;
        }
        store.set('popBangOwned', true);
        store.set('popBangEnabled', true);
        audio.playPopBang(3);
        ui.showToast('🔥 Egzoz Pop-Bang takıldı ve açıldı!', 2200);
        checkUnlockBadge('modifiyeci');
      } else {
        const next = !store.get('popBangEnabled');
        store.set('popBangEnabled', next);
        if (next) audio.playPopBang(2);
        else audio.playGarageClick();
        ui.showToast(next ? '🔥 Egzoz Pop-Bang: AÇIK' : '🔇 Egzoz Pop-Bang: KAPALI', 1600);
      }
      applyGarageToGame();
      ui.renderGarage(store);
    }

    function handleToggleXenon() {
      audio.init();
      audio.resume();
      if (!store.get('xenonOwned')) {
        const cost = CFG.XENON_COST || 950;
        if (!store.spendCash(cost)) {
          ui.showToast(`💰 Yetersiz bakiye! Xenon Far için ${cost.toLocaleString('tr-TR')} ₺ gerek.`, 2200);
          return;
        }
        store.set('xenonOwned', true);
        store.set('xenonEnabled', true);
        audio.playRewardChime(false);
        ui.showToast('💎 6000K Xenon Far takıldı!', 2200);
        checkUnlockBadge('modifiyeci');
      } else {
        const next = !store.get('xenonEnabled');
        store.set('xenonEnabled', next);
        audio.playHighBeamClick();
        ui.showToast(next ? '💎 Xenon Far: AÇIK' : '🟡 Halojen Sarı Far: AKTİF', 1700);
      }
      applyGarageToGame();
      ui.renderGarage(store);
    }

    function handleCustomMp3Files(fileList) {
      const files = Array.from(fileList || []).filter(f =>
        (f.type && f.type.startsWith('audio/')) || /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(f.name)
      );
      if (!files.length) {
        ui.showToast('⚠️ Geçerli bir MP3/ses dosyası seç', 2000);
        return;
      }
      const palette = [
        ['#f59e0b', '#b45309'], ['#ec4899', '#7c3aed'],
        ['#06b6d4', '#1d4ed8'], ['#22c55e', '#0f766e']
      ];
      let firstNewIdx = -1;
      files.forEach((file, idx) => {
        const blobUrl = URL.createObjectURL(file);
        createdBlobUrls.push(blobUrl);
        const cleanName = file.name.replace(/\.[^/.]+$/, '').trim();
        let artist = 'SENİN KASETİN';
        let title = cleanName.toUpperCase();
        if (cleanName.includes(' - ')) {
          const parts = cleanName.split(' - ');
          artist = parts[0].trim().toUpperCase().slice(0, 20) || artist;
          title = parts.slice(1).join(' - ').trim().toUpperCase().slice(0, 24) || title;
        } else {
          title = title.slice(0, 24) || 'ÖZEL PARÇA';
        }
        const cols = palette[(tapeState.tracks.length + idx) % palette.length];
        const trackObj = {
          title,
          artist,
          sub: 'ÖZEL MP3 KASET',
          type: 'mp3',
          url: blobUrl,
          pos: 0,
          color: cols[0],
          color2: cols[1]
        };
        const newIdx = tapeState.tracks.length;
        tapeState.tracks.push(trackObj);
        if (firstNewIdx === -1) firstNewIdx = newIdx;
      });

      if (firstNewIdx !== -1) {
        pauseTrackPlayback();
        tapeState.trackIndex = firstNewIdx;
        const tr = currentTrack();
        playerCar.drawCassetteLabel(tr);
        if (!tapeState.inserted) {
          tapeState.inserted = true;
          tapeState.animState = 'idle';
          playerCar.cassetteMesh.visible = false;
        }
        if (gameState === 'playing') {
          startTrackPlayback(true);
        }
        ui.showToast(`📼 Kasete takıldı (${files.length} parça): ${trackName(tr)}`, 2600);
        checkUnlockBadge('dj_kaset');
      }
    }

    // ==================== 4. BUILT-IN CASSETTE PLAYER (PERMANENT ASSETS) ====================
    const htmlAudio = new Audio();
    let spotify = null;
    let spotifyPausedByGame = false;
    // Using the cassette deck brings its own UI back onto the multimedia screen
    function showTapeOnScreen() { if (spotify) spotify.setOnScreen(false); }
    function updateSpotifyScreen() {
      if (!spotify) return;
      const inCar = (gameState === 'playing' || gameState === 'paused') && camViewMode !== 'chase' &&
        playerCar.cockpitRoot && playerCar.cockpitRoot.visible;
      spotify.updateScreen(camera, playerCar.radioScreen, inCar);
    }
    htmlAudio.loop = false;
    htmlAudio.preload = 'auto';
    htmlAudio.preservesPitch = false;
    htmlAudio.mozPreservesPitch = false;
    htmlAudio.webkitPreservesPitch = false;

    const createdBlobUrls = [];

    window.addEventListener('beforeunload', () => {
      persistBestProgress();
      createdBlobUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch (e) {} });
    });

    const tapeState = {
      inserted: false,
      playing: false,
      animState: 'idle',
      animProg: 0,
      mechPlayed: false,
      rate: 1,
      lookTimer: 0,
      volShow: 0,
      beatAccum: 0,
      beatStep: 0,
      reelAngle: 0,
      trackIndex: 0,
      loadedUrl: null,
      btnFlash: {},
      hover: null,
      tracks: [
        {
          title: 'SORMA', artist: 'KAVAK & BAKAN', sub: 'CADDE MIX • 1 DK',
          type: 'mp3', url: 'assets/music/sorma.mp3', pos: 0, color: '#f59e0b', color2: '#b45309'
        },
        {
          title: 'YAPMAYA DEVAM EDEYİM', artist: 'ROXY REMIX', sub: 'HACE CALOR MIX • 1 DK',
          type: 'mp3', url: 'assets/music/yapmaya-devam-edeyim.mp3', pos: 0, color: '#ef4444', color2: '#991b1b'
        },
        {
          title: 'YOK SENDEN BAŞKA', artist: 'ELSEN PRO & DENİZ BOLAT', sub: 'DEEP CLUB REMIX • 1 DK',
          type: 'mp3', url: 'assets/music/yok-senden-baska.mp3', pos: 0, color: '#06b6d4', color2: '#1d4ed8'
        },
        {
          title: 'ABİLERE SELAM', artist: 'DJ JANTİ', sub: 'ÇATIŞMAYA DEVAM • 1 DK',
          type: 'mp3', url: 'assets/music/abilere-selam.mp3', pos: 0, color: '#a855f7', color2: '#ec4899'
        },
        {
          title: 'CENNETTEN ÇİÇEK', artist: 'CADDE CLUB REMIX', sub: 'GECE SÜRÜŞ MIX • 1 DK',
          type: 'mp3', url: 'assets/music/cennetten-cicek.mp3', pos: 0, color: '#f43f5e', color2: '#9f1239'
        },
        {
          title: 'YOLU UZUN BU AŞKIN', artist: 'DEEP CLUB REMIX', sub: 'SADECE ALIŞTIM • 1 DK',
          type: 'mp3', url: 'assets/music/yolu-uzun-bu-askin.mp3', pos: 0, color: '#3b82f6', color2: '#1e3a8a'
        },
        {
          title: 'EZER GEÇERİM', artist: 'CADDE CLUB REMIX', sub: 'BEN SENİN YERİNDE OLSAM • 1 DK',
          type: 'mp3', url: 'assets/music/ezer-gecerim.mp3', pos: 0, color: '#f97316', color2: '#9a3412'
        },
        {
          title: 'GİTME BABA', artist: 'CADDE REMIX', sub: 'KADER HEP KADER • 1 DK',
          type: 'mp3', url: 'assets/music/gitme-baba.mp3', pos: 0, color: '#8b5cf6', color2: '#4c1d95'
        },
        {
          title: 'ÇİNGENEM', artist: 'ORIENTAL CLUB REMIX', sub: 'KARA GÖZLÜ • 1 DK',
          type: 'mp3', url: 'assets/music/cingenem.mp3', pos: 0, color: '#eab308', color2: '#a16207'
        },
        {
          title: 'YAR YAR', artist: 'ANADOLU CLUB REMIX', sub: 'EDALINA MOLANA • 1 DK',
          type: 'mp3', url: 'assets/music/yar-yar.mp3', pos: 0, color: '#22c55e', color2: '#15803d'
        },
        {
          title: 'DÜNYADAN UZAK', artist: 'DEEP CLUB REMIX', sub: 'DERYAYA YAKIN • 1 DK',
          type: 'mp3', url: 'assets/music/dunyadan-uzak.mp3', pos: 0, color: '#0ea5e9', color2: '#0369a1'
        },
        {
          title: 'YAK GEL', artist: 'CADDE CLUB REMIX', sub: 'VAKTİMİZ DARALDI • 1 DK',
          type: 'mp3', url: 'assets/music/yak-gel.mp3', pos: 0, color: '#e11d48', color2: '#881337'
        },
        {
          title: 'YANA YANA (TUTTUR)', artist: 'CLUB REMIX', sub: 'GİTMEM SENDEN • 1 DK',
          type: 'mp3', url: 'assets/music/yana-yana-tuttur.mp3', pos: 0, color: '#d946ef', color2: '#86198f'
        },
        {
          title: 'BONCUK BONCUK', artist: 'DEEP CLUB REMIX', sub: 'AKLIMI ALDIN SEN • 1 DK',
          type: 'mp3', url: 'assets/music/boncuk-boncuk.mp3', pos: 0, color: '#14b8a6', color2: '#115e59'
        },
        {
          title: 'SAKLA', artist: 'PINAR SOYKAN', sub: 'ERHAN BORAER REMIX',
          type: 'mp3', url: 'assets/music/sakla.mp3', pos: 0, color: '#ec4899', color2: '#7c3aed'
        }
      ]
    };
    tapeState.tracks.push({
      title: 'DÖN GEL', artist: 'KASET MIX', sub: 'OTO TEYP SENTEZ',
      type: 'synth', pos: 0, color: '#10b981', color2: '#0e7490'
    });

    // Auto-advance seamlessly to the next song in the car stereo playlist when a 1-minute track finishes
    htmlAudio.addEventListener('ended', () => {
      const tr = currentTrack();
      if (tr) tr.pos = 0;
      if (tapeState.inserted && tapeState.playing && tapeState.animState === 'idle') {
        switchTrack(1);
      }
    });

    function currentTrack() { return tapeState.tracks[tapeState.trackIndex]; }
    function trackName(tr) { return tr ? (tr.artist + ' - ' + tr.title) : ''; }

    function ensureTrackLoaded(tr) {
      if (!tr || tr.type !== 'mp3') return;
      if (tapeState.loadedUrl !== tr.url) {
        htmlAudio.src = tr.url;
        tapeState.loadedUrl = tr.url;
        const want = tr.pos || 0;
        const restore = () => {
          try { if (want > 0) htmlAudio.currentTime = want; } catch (e) {}
          htmlAudio.removeEventListener('loadedmetadata', restore);
        };
        htmlAudio.addEventListener('loadedmetadata', restore);
      }
    }

    function saveTrackPos() {
      const tr = currentTrack();
      if (tr && tr.type === 'mp3' && tapeState.loadedUrl === tr.url) tr.pos = htmlAudio.currentTime || 0;
    }

    function startTrackPlayback(spinUp) {
      const tr = currentTrack();
      if (!tr) return;
      audio.init();
      audio.resume();
      audio.attachMediaElement(htmlAudio);
      if (spotify) spotify.pause();
      tapeState.playing = true;
      tapeState.rate = spinUp ? 0.55 : 1;
      if (tr.type === 'mp3') {
        ensureTrackLoaded(tr);
        try { htmlAudio.playbackRate = tapeState.rate; } catch (e) {}
        const p = htmlAudio.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            tapeState.playing = false;
            ui.showToast('▶ Çalmak için radyonun ⏯ tuşuna veya O tuşuna bas');
          });
        }
      } else {
        try { htmlAudio.pause(); } catch (e) {}
      }
    }

    function pauseTrackPlayback() {
      saveTrackPos();
      tapeState.playing = false;
      try { htmlAudio.pause(); } catch (e) {}
    }

    function flashRadioBtn(id) { tapeState.btnFlash[id] = 0.18; }

    function toggleCassetteInsert() {
      audio.init();
      audio.resume();
      if (tapeState.animState !== 'idle' || !currentTrack()) return;
      flashRadioBtn('eject');
      if (!tapeState.inserted) {
        tapeState.inserted = true;
        tapeState.playing = false;
        tapeState.animState = 'inserting';
        tapeState.animProg = 0;
        tapeState.mechPlayed = false;
        tapeState.lookTimer = 1.45;
        playerCar.drawCassetteLabel(currentTrack());
        playerCar.cassetteMesh.visible = true;
        ui.showToast('📼 Kaset takılıyor: ' + trackName(currentTrack()));
      } else {
        tapeState.animState = 'spindown';
        tapeState.animProg = 0;
        tapeState.lookTimer = 1.3;
      }
    }

    function toggleTapePlay() {
      flashRadioBtn('play');
      if (!tapeState.inserted) { toggleCassetteInsert(); return; }
      if (tapeState.animState !== 'idle') return;
      if (tapeState.playing) {
        pauseTrackPlayback();
        ui.showToast('❚❚ Kaset duraklatıldı');
      } else {
        startTrackPlayback(true);
        ui.showToast('▶ ' + trackName(currentTrack()));
      }
    }

    function switchTrack(dir) {
      const n = tapeState.tracks.length;
      flashRadioBtn(dir > 0 ? 'next' : 'prev');
      if (n < 2) {
        if (tapeState.loadedUrl && isFinite(htmlAudio.duration)) {
          htmlAudio.currentTime = M.clamp(htmlAudio.currentTime + dir * 10, 0, Math.max(0, htmlAudio.duration - 1));
        }
        return;
      }
      if (tapeState.animState !== 'idle') return;
      const wasPlaying = tapeState.playing;
      pauseTrackPlayback();
      tapeState.trackIndex = (tapeState.trackIndex + dir + n) % n;
      const nextTr = currentTrack();
      if (nextTr && nextTr.pos > 57) nextTr.pos = 0;
      playerCar.drawCassetteLabel(nextTr);
      if (tapeState.inserted && wasPlaying) startTrackPlayback(true);
      ui.showToast(`📼 [${tapeState.trackIndex + 1}/${n}] ` + trackName(nextTr));
      if (gameState === 'playing' && gfState.musicCooldown <= 0) {
        gfState.musicCooldown = 14;
        scheduleSafe(() => { if (gameState === 'playing') speakGf(CFG.GF_MUSIC_REACT, 2400, false); }, 550);
      }
    }

    function changeTapeVolume(delta) {
      audio.init();
      const v = M.clamp(Math.round((audio.tapeVol + delta) * 20) / 20, 0, 1);
      audio.setTapeVolume(v);
      store.set('tapeVol', Math.round(v * 100));
      ui.tapeVol.value = Math.round(v * 100);
      tapeState.volShow = 1.6;
      flashRadioBtn(delta > 0 ? 'volup' : 'voldown');
    }

    // ==================== 5. ACTIONS: SELEKTÖR, SİGARA, MONSTER, İLTİFAT+OKŞAMA & EMOTES ====================
    function triggerHighBeam() {
      if (gameState !== 'playing') return;
      audio.init();
      audio.resume();
      if (car.highBeamCooldown > 0) return;

      car.highBeamTimer = 0.44;
      car.highBeamCooldown = 0.85;
      audio.playHighBeamClick();
      ui.setHighBeamFlashing(true);
      scheduleSafe(() => ui.setHighBeamFlashing(false), 430);

      const perfUp = getPerfUpgradeMultipliers();
      const res = traffic.reactToHighBeam(car.x, perfUp.ledLevel);
      if (res.reaction === 'yield_right') {
        advanceMission('high_beam', 1);
        ui.showToast('💡 Selektör! Öndeki araç sağ şeride geçiyor', 1650);
        if (gfState.highBeamCooldown <= 0) {
          gfState.highBeamCooldown = 11;
          scheduleSafe(() => { if (gameState === 'playing') speakGf(CFG.GF_HIGHBEAM_REACT, 2200, false); }, 420);
        }
      } else if (res.reaction === 'yield_left') {
        advanceMission('high_beam', 1);
        ui.showToast('💡 Selektör! Öndeki araç yol veriyor', 1650);
        if (gfState.highBeamCooldown <= 0) {
          gfState.highBeamCooldown = 11;
          scheduleSafe(() => { if (gameState === 'playing') speakGf(CFG.GF_HIGHBEAM_REACT, 2200, false); }, 420);
        }
      } else if (res.reaction === 'blocked_honk') {
        scheduleSafe(() => { if (gameState === 'playing') audio.playHorn(330, 415, 0.22, 0.14); }, 180);
        ui.showToast('🚫 Sağ şerit dolu — öndeki araç geçemiyor!', 1600);
      } else if (res.reaction === 'stubborn_ignore') {
        scheduleSafe(() => { if (gameState === 'playing') audio.playHorn(295, 370, 0.18, 0.12); }, 180);
        ui.showToast('😤 İnatçı sürücü yol vermiyor — makas veya ters şerit!', 1650);
      } else if (res.reaction === 'oncoming_honk') {
        scheduleSafe(() => { if (gameState === 'playing') audio.playHorn(370, 465, 0.28, 0.17); }, 160);
      }
    }

    // White Monster sip ('V' key): 10s +0.5x temporary multiplier buff (re-triggerable immediately when 10s ends!)
    function triggerMonsterSip() {
      if (gameState !== 'playing' || actionBuffs.monster.timer > 0 || drinkState.active) return;
      audio.init();
      audio.resume();
      actionBuffs.monster.timer = actionBuffs.monster.duration;
      const totalBonus = syncActionBuffBonus();
      checkTripleBuffMission();
      drinkState.active = true;
      drinkState.elapsed = 0;
      audio.playMonsterSip(0.95, 3);
      ui.showToast(`🥤 White Monster • +0.5x (10 sn • Toplam +${totalBonus.toFixed(1)}x)`, 1700);
      if (gfState.drinkCooldown <= 0) {
        gfState.drinkCooldown = 14;
        scheduleSafe(() => { if (gameState === 'playing') speakGf(CFG.GF_DRINK_REACT, 2400, false); }, 1500);
      }
    }

    // Cigarette Quick Deep Puff ('X' key): 10s +0.5x temporary buff + 0.25s dense smoke hold -> smooth fade
    function triggerSmokePuff() {
      if (gameState !== 'playing' || actionBuffs.smoke.timer > 0) return;
      audio.init();
      audio.resume();
      actionBuffs.smoke.timer = actionBuffs.smoke.duration;
      const totalBonus = syncActionBuffBonus();
      checkTripleBuffMission();

      smokeState.timer = 0.90;
      smokeState.phase = 'inhale';
      smokeState.exhaled = false;

      audio.playSmokePuff();
      ui.setSmokePuffing(true);
      ui.showToast(`🚬 Derin Nefes • +0.5x (10 sn • Toplam +${totalBonus.toFixed(1)}x)`, 1700);
      scheduleSafe(() => ui.setSmokePuffing(false), 900);
      if (gfState.smokeCooldown <= 0) {
        gfState.smokeCooldown = 12;
        scheduleSafe(() => { if (gameState === 'playing') speakGf(CFG.GF_SMOKE_REACT, 2400, false); }, 580);
      }
    }

    // Combined Compliment + Leg Caress ('L' key): right-hand smooth leg caress + 0.30s passenger glance (PC & Mobile) + 5s +0.5x buff
    function triggerComplimentCaress() {
      if (gameState !== 'playing' || actionBuffs.compliment.timer > 0) return;
      audio.init();
      audio.resume();

      actionBuffs.compliment.timer = ACTION_BUFF_DUR;
      const totalBonus = syncActionBuffBonus();
      checkTripleBuffMission();

      complimentState.active = true;
      complimentState.elapsed = 0;
      complimentState.camActive = true;
      complimentState.camElapsed = 0;
      gfState.complimentTimer = 2.4;

      audio.playComplimentChime();
      fx.spawnHearts();

      const compPool = CFG.COMPLIMENT_LINES || ['Harika görünüyorsun aşkım 💖'];
      const compLine = compPool[Math.floor(Math.random() * compPool.length)];
      ui.showToast(`💖 ${compLine} • +0.5x (5 sn • Toplam +${totalBonus.toFixed(1)}x)`, 2100);

      scheduleSafe(() => {
        if (gameState !== 'playing') return;
        speakGf(CFG.GF_COMPLIMENT_REACT, 2500, true);
        checkUnlockBadge('romantik_sofor');
      }, 280);
    }

    function triggerShiftAnim(newGear) {
      const gInfo = CFG.GEARS[newGear] || CFG.GEARS[1];
      shiftAnim.fromX = shiftAnim.curX;
      shiftAnim.fromZ = shiftAnim.curZ;
      shiftAnim.toX = gInfo.hx;
      shiftAnim.toZ = gInfo.hz;
      shiftAnim.timer = shiftAnim.duration;
      tesbihPhys.pitchVel += 3.2;
    }

    function manualShift(delta) {
      if (gameState !== 'playing') return;
      if (!manualMode) {
        manualMode = true;
        store.set('manualMode', true);
        ui.syncManualMode(true);
      }
      if (car.gear === -1 && delta < 0) return;
      const prevG = car.gear;
      const nextG = M.clamp((car.gear < 1 ? 1 : car.gear) + delta, 1, 6);
      if (nextG !== car.gear) {
        car.gear = nextG;
        car.shiftClutch = 0.22;
        triggerShiftAnim(car.gear);
        audio.onGearShift(car.gear, nextG > prevG, car.rpm);
        if (nextG < prevG && car.speed > 55) triggerPopBangEffect(3);
        ui.showToast('⚙️ Vites: ' + car.gear, 1200);
      }
    }

    function cancelEmoteToWheel() {
      gfState.greetTimer = 0;
      gfState.lookTimer = 0;
      rageState.timer = 0;
    }

    function triggerGreetEmote() {
      if (gameState !== 'playing') return;
      if (gfState.greetTimer > 0) { cancelEmoteToWheel(); return; }
      rageState.timer = 0;
      gfState.greetTimer = 1.15;
      gfState.lookTimer = 0.80;
      fx.spawnHearts();
      if (Math.abs(car.speed) > 140) speakGf(CFG.GF_GREET_FAST_LINES, 2300, true);
      else speakGf(CFG.GF_GREET_LINES, 2300, true);
    }

    function triggerRageEmote() {
      if (gameState !== 'playing') return;
      if (rageState.timer > 0) { cancelEmoteToWheel(); return; }
      gfState.greetTimer = 0;
      gfState.lookTimer = 0;
      rageState.timer = 1.15;
      audio.init();
      audio.resume();
      audio.playWindRush();
      audio.playHorn(410, 512, 0.14, 0.22);
      scheduleSafe(() => { if (gameState === 'playing') audio.playHorn(410, 512, 0.16, 0.24); }, 190);
      ui.showRageBubble(CFG.RAGE_LINES[Math.floor(Math.random() * CFG.RAGE_LINES.length)], 1700);
      scheduleSafe(() => { if (gameState === 'playing') ui.showGfBubble('Aşkım gir içeri boşver, bulaşma trafikte! 😅', 2000); }, 650);
      fx.spawnRageIcons();
    }

    function pressCarHorn() {
      if (gameState !== 'playing') return;
      audio.init();
      audio.resume();
      if (hornState.held) return;
      if (gfState.greetTimer > 0) gfState.greetTimer = 0;
      hornState.held = true;
      hornState.active = true;
      hornState.phase = 0;
      hornState.impacted = false;
      hornState.minHoldTimer = 0.24;
      hornState.releaseTimer = 0;
      ui.setHornHonking(true);
    }

    function releaseCarHorn() {
      if (!hornState.held) return;
      hornState.held = false;
      ui.setHornHonking(false);
    }

    function setCameraMode(mode, notify = true) {
      camViewMode = mode;
      store.set('camViewMode', mode);
      playerCar.setViewMode(mode);
      ui.syncCameraLabel(mode);
      ui.syncStartCamButtons(mode);
      if (notify) {
        const names = { ideal: '🎥 1. Şahıs Kokpit', high: '🎥 Üstten Kokpit', chase: '🚗 3. Şahıs Takip Kamerası' };
        ui.showToast(names[mode] || mode);
      }
    }

    function cycleCameraMode() {
      const order = ['ideal', 'chase', 'high'];
      const next = order[(order.indexOf(camViewMode) + 1) % order.length];
      setCameraMode(next, true);
    }

    function applyWeather(mode, notify = true) {
      weatherMode = mode;
      store.set('weatherMode', mode);
      world.setWeather(mode, playerCar, envMaps);
      traffic.setWeather(world.highwayMix >= 0.42 ? 'night' : mode);
      ui.syncWeather(mode);
      if (notify) {
        const names = { sunny: '☀️ Güneşli Cadde', snow: '❄️ Karlı & Kaygan Yol', storm: '⛈️ Fırtına & Şimşek', night: '🌆 Gece Cadde Modu' };
        ui.showToast(names[mode] || mode);
        if (gameState === 'playing' && CFG.GF_WEATHER_REACT && CFG.GF_WEATHER_REACT[mode]) {
          scheduleSafe(() => { if (gameState === 'playing') speakGf(CFG.GF_WEATHER_REACT[mode], 2400, true); }, 350);
        }
      }
    }

    function persistBestProgress() {
      // Sandbox guard: window.testPhase() & Online Multiplayer runs NEVER pollute cash, local high score, or Redis leaderboard!
      if (run.testMode || onlineRun.active) return false;
      const scoreNow = Math.floor(run.score || 0);
      if (scoreNow > bankedScoreForCash) {
        const deltaCash = Math.floor((scoreNow - bankedScoreForCash) / 25);
        if (deltaCash > 0) {
          bankedScoreForCash += deltaCash * 25;
          store.addCash(deltaCash);
          ui.syncEconomySummary(store);
        }
      }
      if (run.score > 0 || run.nearMisses > 0 || run.maxSpeed > 0) {
        return store.recordRun({
          score: run.score,
          maxCombo: run.maxCombo,
          nearMisses: run.nearMisses,
          maxSpeed: run.maxSpeed
        });
      }
      return false;
    }

    function resetRunState() {
      clearScheduled();
      releaseCarHorn();
      keys.w = keys.s = keys.a = keys.d = keys.nitro = false;

      run.score = 0;
      run.hp = CFG.MAX_HP;
      run.combo = 0;
      run.comboTimer = 0;
      run.maxCombo = 1;
      run.nearMisses = 0;
      run.maxSpeed = 0;
      run.difficulty = 1;
      run.vibeMultBonus = 0;
      run.highwayPhase = 0;
      run.nextDuelScore = 1000000;
      run.duelPending = false;
      run.duelWinMultTimer = 0;
      run.testMode = false;
      actionBuffs.compliment.timer = 0;
      actionBuffs.monster.timer = 0;
      actionBuffs.smoke.timer = 0;

      car.x = CFG.LANES[2];
      car.speed = 24;
      car.prevSpeed = 24;
      car.accelForce = 0;
      car.steer = 0;
      car.wheelRot = 0;
      car.gear = 1;
      car.rpm = 2200;
      car.throttle = 0;
      car.shiftClutch = 0;
      car.highBeam = 0;
      car.highBeamTimer = 0;
      car.highBeamCooldown = 0;
      car.nitro = 65;
      car.nitroActive = false;
      car.wasNitroActive = false;
      car.pitchOffset = 0;
      car.shake = 0;
      car.hitFlash = 0;
      car.invulnTimer = 0;
      car.hazardActive = false;
      car.curbSparkTimer = 0;
      car.highwayRainActive = false;
      car.highwayNightActive = false;
      car.trip = 0;

      shiftAnim.timer = 0;
      shiftAnim.curX = CFG.GEARS[1].hx;
      shiftAnim.curZ = CFG.GEARS[1].hz;
      tesbihPhys.angle = tesbihPhys.angVel = tesbihPhys.pitch = tesbihPhys.pitchVel = 0;
      gfState.greetTimer = gfState.lookTimer = gfState.shockTimer = gfState.complimentTimer = 0;
      gfState.chatCooldown = 3.2;
      gfState.ambientTimer = 14 + Math.random() * 8;
      gfState.stareTimer = 0;
      gfState.stareCooldown = 0;
      gfState.nitroCooldown = 0;
      gfState.highSpeedCooldown = 0;
      gfState.smokeCooldown = 0;
      gfState.drinkCooldown = 0;
      gfState.highBeamCooldown = 0;
      gfState.musicCooldown = 0;
      rageState.timer = rageState.leanAmount = 0;
      smokeState.timer = 0;
      smokeState.phase = 'idle';
      smokeState.exhaled = false;
      drinkState.active = false;
      drinkState.elapsed = 0;
      drinkState.headTilt = 0;
      complimentState.active = false;
      complimentState.elapsed = 0;
      complimentState.camActive = false;
      complimentState.camElapsed = 0;
      lookState.yaw = lookState.pitch = lookState.mouseNormX = lookState.mouseNormY = 0;
      chaseCam.x = car.x;
      hitStopTimer = 0;

      fx.reset();
      ui.clearBubbles();
      ui.setSmokePuffing(false);
      world.resetEds();
      world.setHighwayPhase(false, true, playerCar, envMaps, traffic);
      traffic.setEndgamePhase(0);
      traffic.reset(1);
      audio.updatePoliceSiren(false, 0, 0);
      audio.updateHeliRotor(false, 0, false, 0);
      wrongWayState.active = false;
      wrongWayState.dist = 0;
      wrongWayState.time = 0;
      wrongWayState.mult = 2.0;
      wrongWayState.warnCooldown = 0;
      wrongWayState.campDuration = 0;
      wrongWayState.wantedRatio = 0;
      wrongWayState.campAlertCooldown = 0;
      wrongWayState.rewardPaused = false;
      missionState.completedThisRun = 0;
      bankedScoreForCash = 0;
      popBangCooldown = 0;
      const curStageInfo = CC.computeStageInfo(store.getGarageConfig());
      run.stage = curStageInfo.stage;
      run.stageNum = curStageInfo.stageNum;
      audio.setStageLevel(curStageInfo.stageNum);
      ensureActiveMissions(true, true);
    }

    function getActiveNickname() {
      const fromInput = ui.getNicknameInputValue();
      const check = CC.LeaderboardClient.validateNickname(fromInput || store.get('nickname') || '');
      return check.valid ? check.value : '';
    }

    function refreshStartLeaderboard(scopeOverride, modeOverride) {
      const scope = scopeOverride || lbScopes.start || 'all';
      const mode = modeOverride || lbModes.start || 'all';
      lbScopes.start = scope;
      lbModes.start = mode;
      ui.syncLeaderboardScope('start', scope, mode);
      ui.setLeaderboardLoading('start', mode === 'stock' ? 'Stok skor tablosu yükleniyor...' : (scope === 'daily' ? 'Günlük skor tablosu yükleniyor...' : 'Skor tablosu yükleniyor...'));
      const activeNick = getActiveNickname();
      leaderboard.fetchTop(10, scope, mode).then(res => {
        ui.renderLeaderboard('start', res, activeNick);
      });
    }

    function refreshGameOverLeaderboard(scopeOverride, modeOverride) {
      const scope = scopeOverride || lbScopes.gameover || 'all';
      const mode = modeOverride || lbModes.gameover || 'all';
      lbScopes.gameover = scope;
      lbModes.gameover = mode;
      ui.syncLeaderboardScope('gameover', scope, mode);
      ui.setLeaderboardLoading('gameover', mode === 'stock' ? 'Stok skor tablosu yükleniyor...' : (scope === 'daily' ? 'Günlük skor tablosu yükleniyor...' : 'Skor tablosu yükleniyor...'));
      const activeNick = getActiveNickname() || 'Sürücü';
      leaderboard.fetchTop(10, scope, mode).then(res => {
        if (gameState === 'gameover') {
          ui.renderLeaderboard('gameover', res, activeNick, Math.floor(run.score));
        }
      });
    }

    function startGame() {
      if (isPortraitBlocked) return;
      const nickCheck = ui.syncNickname(ui.getNicknameInputValue(), false);
      if (!nickCheck.valid) {
        ui.nudgeNicknameError(nickCheck.error);
        return;
      }
      store.set('nickname', nickCheck.value);
      ui.syncNickname(nickCheck.value, true);
      ui.blurNicknameInput();
      const startPlate = getActivePlate();
      store.set('plateText', startPlate);
      applyGarageToGame();

      // Bonus: best-effort landscape orientation lock on supporting mobile browsers (silent fallback on iOS Safari)
      tryLockLandscape();

      audio.init();
      audio.resume();
      audio.attachMediaElement(htmlAudio);
      audio.setPaused(false);

      // Guarantee Single Player always uses normal non-seeded traffic & hides opponent pool
      onlineRun.active = false;
      onlineRun.countdown = false;
      onlineRun.finished = false;
      onlineRun.podiumShown = false;
      onlineRun.rewardGranted = false;
      onlineRun.graceEndMs = 0;
      onlineRun.crashTimer = 0;
      onlineHudState.active = false;
      if (opponentPool) opponentPool.hideAll();
      traffic.setOnlineSync(false);
      ui.showOnlineCountdown('');
      ui.hideOnlinePodium();
      ui.setOnlinePauseMode(false);

      resetRunState();
      gameState = 'playing';
      pausedByPortrait = false;
      ui.setScreenState('playing');
      ui.updateHud(run, car, store.get('highScore'), {
        cash: store.get('cash'),
        wrongWay: wrongWayState,
        policeState: traffic.getPoliceState(),
        duelState: traffic.getDuelState(),
        duelWinTimer: run.duelWinMultTimer,
        mission: null,
        actionBuffs
      });
      requestAnimationFrame(() => {
        if (!ui.minimapCollapsed) {
          minimap.resize();
          minimap.render(car, traffic.pool, performance.now() * 0.001);
        }
      });

      // Play warm synthetic engine startup purr
      scheduleSafe(() => { if (gameState === 'playing') audio.playEngineStartup(); }, 180);

      const modeLabel = run.mode === 'overtake'
        ? (isMobileDevice
            ? `🏁 İyi sürüşler ${nickCheck.value}! Aksaray caddesi senin!`
            : `🏁 İyi sürüşler ${nickCheck.value}! Selektör [H], Sigara [J], Monster [K], İltifat [L]!`)
        : `🌆 Hoş geldin ${nickCheck.value} — Aksaray Serbest Cadde!`;
      ui.showToast(modeLabel, 2600);

      scheduleSafe(() => {
        if (gameState === 'playing' && !tapeState.inserted && tapeState.animState === 'idle') {
          toggleCassetteInsert();
        }
      }, 1250);
    }

    function togglePause() {
      if (gameState === 'podium' || (onlineRun.active && onlineRun.countdown)) return;
      if (gameState === 'playing') {
        persistBestProgress();
        gameState = 'paused';
        audio.setPaused(true);
        try { if (!htmlAudio.paused) htmlAudio.pause(); } catch (e) {}
        spotifyPausedByGame = !!(spotify && spotify.pause());
        keys.w = keys.s = keys.a = keys.d = keys.nitro = false;
        releaseCarHorn();
        ui.setOnlinePauseMode(!!onlineRun.active);
        ui.setScreenState('paused', { score: run.score, trip: car.trip, missions: missionState.list });
      } else if (gameState === 'paused') {
        if (isPortraitBlocked) return;
        pausedByPortrait = false;
        gameState = 'playing';
        audio.resume();
        audio.setPaused(false);
        const tr = currentTrack();
        if (tapeState.inserted && tapeState.playing && tr && tr.type === 'mp3') {
          try { htmlAudio.play().catch(() => {}); } catch (e) {}
        }
        if (spotifyPausedByGame && spotify) spotify.resume();
        spotifyPausedByGame = false;
        ui.setScreenState('playing');
        requestAnimationFrame(() => {
          resizeAll();
        });
      }
    }

    function restartGame() {
      if (onlineRun.active) {
        ui.showToast('🌐 Online yarışta yeniden başlatma kapalı!', 1600);
        return;
      }
      if (gameState === 'menu') { startGame(); return; }
      persistBestProgress();
      audio.init();
      audio.resume();
      audio.setPaused(false);
      resetRunState();
      audio.onGearShift(1, false);
      gameState = 'playing';
      ui.setScreenState('playing');
      ui.updateHud(run, car, store.get('highScore'), {
        cash: store.get('cash'),
        wrongWay: wrongWayState,
        policeState: traffic.getPoliceState(),
        duelState: traffic.getDuelState(),
        duelWinTimer: run.duelWinMultTimer,
        mission: null,
        actionBuffs
      });
      ui.showToast('🔄 Yeni Tur Başladı!', 1400);
    }

    function returnToMenu() {
      const prevMode = run.mode;
      const prevScore = Math.floor(run.score);
      const activeNick = getActiveNickname();

      persistBestProgress();
      clearScheduled();
      releaseCarHorn();
      gameState = 'menu';
      audio.setPaused(true);
      if (spotify) spotify.pause();
      spotifyPausedByGame = false;
      car.speed = 0;
      car.nitroActive = false;
      ui.setScreenState('menu', { highScore: store.get('highScore'), missions: missionState.list });
      ui.syncEconomySummary(store);
      audio.updatePoliceSiren(false, 0, 0);
      audio.updateHeliRotor(false, 0, false, 0);
      traffic.stopPoliceChase(true);
      traffic.stopRivalDuel();
      traffic.setOnlineSync(false);
      onlineRun.active = false;
      onlineRun.countdown = false;
      onlineRun.finished = false;
      onlineRun.podiumShown = false;
      onlineRun.rewardGranted = false;
      onlineRun.graceEndMs = 0;
      onlineRun.crashTimer = 0;
      onlineHudState.active = false;
      if (opponentPool) opponentPool.hideAll();
      ui.showOnlineCountdown('');
      ui.hideOnlinePodium();
      ui.setOnlinePauseMode(false);
      if (multiplayer && multiplayer.connected) {
        multiplayer.leaveRoom();
      }
      world.setHighwayPhase(false, true, playerCar, envMaps, traffic);

      if (!onlineRun.active && !run.testMode && prevMode === 'freeroam' && prevScore > 0 && activeNick) {
        ui.setLeaderboardLoading('start', 'Skor güncelleniyor...');
        leaderboard.submitScore(activeNick, prevScore, 10, lbScopes.start, getActivePlate(), run.stage || 'STOK', lbModes.start).then(res => {
          ui.renderLeaderboard('start', res, activeNick);
        });
      } else {
        refreshStartLeaderboard();
      }
    }

    function triggerGameOver(opts = {}) {
      const bustedByPolice = !!(opts && opts.bustedByPolice);
      gameState = 'gameover';
      releaseCarHorn();
      traffic.stopPoliceChase(true);
      traffic.stopRivalDuel();
      audio.updatePoliceSiren(false, 0, 0);
      audio.updateHeliRotor(false, 0, false, 0);
      keys.w = keys.s = keys.a = keys.d = keys.nitro = false;
      car.nitroActive = false;

      const finalScore = Math.floor(run.score);
      const activeNick = getActiveNickname() || 'Sürücü';
      const isNewRecord = persistBestProgress();

      scheduleSafe(() => {
        audio.setPaused(true);
        ui.setScreenState('gameover', {
          isNewRecord,
          bustedByPolice,
          nickname: activeNick,
          score: finalScore,
          highScore: store.get('highScore'),
          nearMisses: run.nearMisses,
          maxCombo: run.maxCombo,
          maxSpeed: run.maxSpeed,
          trip: car.trip
        });

        if (run.testMode) {
          ui.syncLeaderboardScope('gameover', lbScopes.gameover, lbModes.gameover);
          refreshGameOverLeaderboard(lbScopes.gameover, lbModes.gameover);
        } else {
          ui.setLeaderboardLoading('gameover', 'Skorun tabloya kaydediliyor...');
          ui.syncLeaderboardScope('gameover', lbScopes.gameover, lbModes.gameover);
          leaderboard.submitScore(activeNick, finalScore, 10, lbScopes.gameover, getActivePlate(), run.stage || 'STOK', lbModes.gameover).then(res => {
            if (gameState === 'gameover') {
              ui.renderLeaderboard('gameover', res, activeNick, finalScore);
            }
          });
        }
      }, 480);
    }

    function isDocumentFullscreen() {
      return !!(document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement);
    }

    function tryLockLandscape() {
      if (!isMobileDevice) return;
      try {
        if (screen.orientation && typeof screen.orientation.lock === 'function') {
          Promise.resolve(screen.orientation.lock('landscape')).catch(() => {});
        }
      } catch (e) {}
    }

    function toggleFullscreen() {
      const root = document.documentElement;
      if (isDocumentFullscreen()) {
        const exitFn = document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen;
        if (exitFn) {
          try { Promise.resolve(exitFn.call(document)).catch(() => {}); } catch (e) {}
        }
        return;
      }
      const reqFn = root.requestFullscreen || root.webkitRequestFullscreen || root.msRequestFullscreen;
      if (!reqFn) {
        tryLockLandscape();
        ui.showToast('📱 Tam ekran için Paylaş → Ana Ekrana Ekle kullanabilirsin', 2600);
        return;
      }
      try {
        Promise.resolve(reqFn.call(root, { navigationUI: 'hide' })).then(() => {
          tryLockLandscape();
        }).catch(() => {
          ui.showToast('📱 Tam ekran tarayıcı tarafından engellendi', 2000);
        });
      } catch (e) {
        ui.showToast('📱 Tam ekran bu tarayıcıda desteklenmiyor', 2000);
      }
    }

    // ==================== 6. UI & AKSARAY MINIMAP WIRING ====================
    let multiplayer = null;
    const onlineRun = {
      active: false,
      countdown: false,
      rule: 'stock',
      distanceKm: 2,
      seed: 0,
      startTimeMs: 0,
      finishTimeSec: 0,
      finished: false,
      sendAccum: 0,
      crashTimer: 0,
      graceEndMs: 0,
      podiumShown: false,
      rewardGranted: false
    };
    const ONLINE_REWARDS = [1000, 600, 350, 150];
    // Optional URL override (?onlineTestDist=0.12) strictly for quick end-to-end finish testing
    let onlineTestDistKm = 0;
    try {
      const otd = Number(new URLSearchParams(window.location.search).get('onlineTestDist'));
      if (Number.isFinite(otd) && otd >= 0.05 && otd <= 6) onlineTestDistKm = otd;
    } catch (e) {}
    // Pre-allocated Zero-GC HUD summary object for #online-race-hud
    const onlineHudState = {
      active: false,
      roomCode: '',
      rule: 'stock',
      rank: 1,
      total: 1,
      remainingKm: 2,
      playerRatio: 0,
      finished: false,
      graceRemSec: 0,
      oppRatios: [-1, -1, -1]
    };

    function updateOnlineRaceProgress(nowMs) {
      if (!onlineRun.active) {
        onlineHudState.active = false;
        return;
      }
      const totalMeters = Math.max(50, onlineRun.distanceKm * 1000);
      const myMeters = car.trip * 1000;
      const slots = opponentPool ? opponentPool.getActiveSlots() : [];

      let aheadCount = 0;
      let totalCount = 1;
      let anyFinished = !!onlineRun.finished;
      let allFinished = !!onlineRun.finished;

      for (let i = 0; i < 3; i++) onlineHudState.oppRatios[i] = -1;
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        if (!s || !s.active) continue;
        totalCount++;
        const rIdx = s.index < 3 ? s.index : i;
        onlineHudState.oppRatios[rIdx] = M.clamp(s.renderZ / totalMeters, 0, 1);
        if (s.finished) anyFinished = true;
        else allFinished = false;

        let oppAhead = false;
        if (s.finished && !onlineRun.finished) oppAhead = true;
        else if (s.finished && onlineRun.finished) oppAhead = (s.finishTime > 0 && s.finishTime < onlineRun.finishTimeSec);
        else if (!s.finished && !onlineRun.finished) oppAhead = s.renderZ > myMeters;
        if (oppAhead) aheadCount++;
      }

      onlineHudState.active = true;
      onlineHudState.roomCode = multiplayer ? multiplayer.roomCode : '';
      onlineHudState.rule = onlineRun.rule;
      onlineHudState.rank = aheadCount + 1;
      onlineHudState.total = totalCount;
      onlineHudState.remainingKm = Math.max(0, onlineRun.distanceKm - car.trip);
      onlineHudState.playerRatio = M.clamp(myMeters / totalMeters, 0, 1);
      onlineHudState.finished = !!onlineRun.finished;

      if (!onlineRun.countdown && !onlineRun.podiumShown && anyFinished && onlineRun.graceEndMs === 0) {
        onlineRun.graceEndMs = nowMs + 15000;
        if (!onlineRun.finished) {
          ui.showToast('🏁 İlk sürücü bitirdi! Bitiş için 15 sn kaldı!', 2600);
        }
      }

      if (onlineRun.graceEndMs > 0 && !onlineRun.podiumShown) {
        const remMs = Math.max(0, onlineRun.graceEndMs - nowMs);
        onlineHudState.graceRemSec = Math.ceil(remMs / 1000);
        if (allFinished || remMs <= 0) {
          finalizeOnlinePodium();
        }
      } else {
        onlineHudState.graceRemSec = 0;
      }
    }

    function finalizeOnlinePodium() {
      if (onlineRun.podiumShown) return;
      onlineRun.podiumShown = true;
      onlineHudState.graceRemSec = 0;
      releaseCarHorn();
      keys.w = keys.s = keys.a = keys.d = keys.nitro = false;
      car.nitroActive = false;
      gameState = 'podium';
      audio.setPaused(true);
      if (multiplayer) multiplayer.setRaceFinished();

      const me = getOnlineProfile();
      const entries = [{
        id: multiplayer ? multiplayer.myId : 'me',
        isMe: true,
        nickname: me.nickname,
        plate: me.plate,
        stage: onlineRun.rule === 'stock' ? 'STOK' : me.stage,
        finished: !!onlineRun.finished,
        finishTime: onlineRun.finishTimeSec || 0,
        distMeters: car.trip * 1000,
        reward: 0
      }];

      const slots = opponentPool ? opponentPool.getActiveSlots() : [];
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        if (!s || !s.active) continue;
        entries.push({
          id: s.peerId,
          isMe: false,
          nickname: s.nickname || 'Rakip',
          plate: s.plate || '',
          stage: onlineRun.rule === 'stock' ? 'STOK' : (s.stage || 'STOK'),
          finished: !!s.finished,
          finishTime: s.finishTime || 0,
          distMeters: Math.max(0, s.renderZ || 0),
          reward: 0
        });
      }

      entries.sort((a, b) => {
        if (a.finished && !b.finished) return -1;
        if (!a.finished && b.finished) return 1;
        if (a.finished && b.finished) return a.finishTime - b.finishTime;
        return b.distMeters - a.distMeters;
      });

      let myRank = 1;
      let myReward = 0;
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        e.reward = e.finished ? (ONLINE_REWARDS[i] || 150) : 0;
        if (e.isMe) {
          myRank = i + 1;
          myReward = e.reward;
        }
      }

      if (!onlineRun.rewardGranted && myReward > 0) {
        onlineRun.rewardGranted = true;
        store.addCash(myReward);
        ui.syncEconomySummary(store);
      }
      audio.playRewardChime(myRank === 1);
      ui.showOnlinePodium({
        roomCode: multiplayer ? multiplayer.roomCode : '',
        rule: onlineRun.rule,
        distanceKm: onlineRun.distanceKm,
        isHost: !!(multiplayer && multiplayer.isHost),
        myRank,
        myReward,
        entries
      });
    }
    // Pre-allocated Zero-GC broadcast packet object (reused at 18 Hz)
    const onlineStatePacket = {
      id: '', x: 0, z: 0, speed: 0, steer: 0,
      flash: false, brake: false, hazard: false, nitro: false,
      crashed: false, finished: false, finishTime: 0
    };
    const ONLINE_GRID_X = [1.8, 5.4, 0.2, 3.6];

    function buildOnlineStartXMap(players) {
      const map = Object.create(null);
      const list = Array.isArray(players) ? players : [];
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (p && p.id) map[p.id] = ONLINE_GRID_X[i % ONLINE_GRID_X.length];
      }
      return map;
    }

    function sendOnlinePlayerState(isBraking, forceSend = false) {
      if (!onlineRun.active || !multiplayer || !multiplayer.connected) return;
      if (!forceSend && onlineRun.sendAccum < 0.070) return; // ~14 Hz (smooth with lerp+dead reckoning, safe under Supabase Free tier limits!)
      onlineRun.sendAccum = 0;
      onlineStatePacket.id = multiplayer.myId;
      onlineStatePacket.x = Math.round(car.x * 100) / 100;
      onlineStatePacket.z = Math.round(car.trip * 10000) / 10;
      onlineStatePacket.speed = Math.round(car.speed);
      onlineStatePacket.steer = Math.round(car.steer * 100) / 100;
      onlineStatePacket.flash = car.highBeam > 0.15;
      onlineStatePacket.brake = !!isBraking;
      onlineStatePacket.hazard = !!(car.hazardActive || onlineRun.crashTimer > 0);
      onlineStatePacket.nitro = !!car.nitroActive;
      onlineStatePacket.crashed = onlineRun.crashTimer > 0;
      onlineStatePacket.finished = !!onlineRun.finished;
      onlineStatePacket.finishTime = Math.round(onlineRun.finishTimeSec * 100) / 100;
      multiplayer.sendPlayerState(onlineStatePacket);
    }

    function getOnlineProfile() {
      const nickCheck = ui.syncNickname(ui.getNicknameInputValue(), false);
      const gCfg = store.getGarageConfig();
      const stInfo = CC.computeStageInfo(gCfg);
      return {
        nickname: (nickCheck.valid ? nickCheck.value : (store.get('nickname') || 'Sürücü')).slice(0, 15),
        plate: getActivePlate() || '68 AKS 068',
        paintColor: gCfg.paintColor || 'red',
        stage: stInfo.label || 'STOK'
      };
    }

    function openOnlineLobbyModal(preselectTab) {
      const nickCheck = ui.syncNickname(ui.getNicknameInputValue(), false);
      if (!nickCheck.valid) {
        ui.nudgeNicknameError(nickCheck.error);
        return;
      }
      store.set('nickname', nickCheck.value);
      ui.syncNickname(nickCheck.value, true);
      ui.blurNicknameInput();

      if (preselectTab) ui.setOnlineTab(preselectTab);
      if (!multiplayer || !multiplayer.isConfigured()) {
        ui.setOnlineStatus('⚠️ Bağlantı yapılandırılmadı: src/supabaseConfig.js dosyasına Supabase Project URL ve Anon Key ekle.', 'warn');
      } else {
        ui.setOnlineStatus('');
      }
      ui.setOnlineModalOpen(true);
      if (multiplayer) multiplayer._emitLobbyUpdate();
    }

    const ui = new CC.UIManager({
      onToggleFullscreen: toggleFullscreen,
      onGraphicsQuality: (q) => setGraphicsQuality(q, true),
      onMinimapToggle: (collapsed) => {
        if (!collapsed) {
          requestAnimationFrame(() => {
            minimap.resize();
            minimap.render(car, traffic.pool, performance.now() * 0.001);
          });
        }
      },
      onSelectMode: (m) => { run.mode = m; store.set('gameMode', m); },
      onSelectCamera: (c) => setCameraMode(c, false),
      onNicknameInput: (val) => {
        const res = ui.syncNickname(val, false);
        if (res.valid) store.set('nickname', res.value);
      },
      onNicknameCommit: (val) => {
        const res = ui.syncNickname(val, true);
        if (res.valid) {
          store.set('nickname', res.value);
          // Re-highlight player's row on start leaderboard immediately when nickname changes
          leaderboard.fetchTop(10, lbScopes.start, lbModes.start).then(lb => ui.renderLeaderboard('start', lb, res.value));
        }
      },
      onRefreshLeaderboard: () => refreshStartLeaderboard(lbScopes.start, lbModes.start),
      onLeaderboardScopeChange: (target, scope) => {
        if (target === 'gameover') refreshGameOverLeaderboard(scope, lbModes.gameover);
        else refreshStartLeaderboard(scope, lbModes.start);
      },
      onLeaderboardModeChange: (target, mode) => {
        if (target === 'gameover') refreshGameOverLeaderboard(lbScopes.gameover, mode);
        else refreshStartLeaderboard(lbScopes.start, mode);
      },
      onOpenGarage: (tab) => {
        audio.init();
        audio.resume();
        ui.openGarage(store, tab);
      },
      onSelectGarageItem: handleSelectGarageItem,
      onBuyPerfUpgrade: handleBuyPerfUpgrade,
      onToggleStockTestMode: handleToggleStockTestMode,
      onPlateLiveChange: handlePlateLiveChange,
      onPlateCommit: handlePlateCommit,
      onSavePlate: handleSavePlate,
      onTogglePopBang: handleTogglePopBang,
      onToggleXenon: handleToggleXenon,
      onCustomMp3Files: handleCustomMp3Files,
      onStartGame: startGame,
      onOpenOnline: () => openOnlineLobbyModal(),
      onCloseOnline: () => {
        if (multiplayer && multiplayer.connected && multiplayer.settings.phase === 'lobby') {
          multiplayer.leaveRoom();
        }
        ui.setOnlineModalOpen(false);
        ui.setOnlineStatus('');
      },
      onOnlineCreateRoom: async () => {
        if (!multiplayer) return;
        if (!multiplayer.isConfigured()) {
          ui.setOnlineStatus('⚠️ Bağlantı yapılandırılmadı: src/supabaseConfig.js dosyasına Supabase Project URL ve Anon Key ekle.', 'warn');
          ui.showToast('⚠️ Supabase bağlantısı yapılandırılmadı', 2400);
          return;
        }
        ui.setOnlineStatus('⏳ Oda kuruluyor...', 'info');
        const res = await multiplayer.createRoom(getOnlineProfile());
        if (!res.ok) {
          ui.setOnlineStatus('❌ ' + res.error, 'error');
        } else {
          ui.setOnlineStatus(`✅ Oda #${res.code} kuruldu! Kodu arkadaşlarınla paylaş.`, 'info');
        }
      },
      onOnlineJoinRoom: async (code) => {
        if (!multiplayer) return;
        if (!multiplayer.isConfigured()) {
          ui.setOnlineStatus('⚠️ Bağlantı yapılandırılmadı: src/supabaseConfig.js dosyasına Supabase Project URL ve Anon Key ekle.', 'warn');
          ui.showToast('⚠️ Supabase bağlantısı yapılandırılmadı', 2400);
          return;
        }
        ui.setOnlineStatus(`⏳ Oda #${code} bağlantısı kuruluyor...`, 'info');
        const res = await multiplayer.joinRoom(code, getOnlineProfile());
        if (!res.ok) {
          ui.setOnlineStatus('❌ ' + res.error, 'error');
        } else {
          ui.setOnlineStatus(`✅ Oda #${res.code} lobisine katıldın!`, 'info');
        }
      },
      onOnlineCopyCode: async () => {
        if (!multiplayer || !multiplayer.roomCode) return;
        try {
          await navigator.clipboard.writeText(multiplayer.roomCode);
          ui.showToast(`📋 Oda kodu kopyalandı: ${multiplayer.roomCode}`, 1800);
        } catch (e) {
          ui.showToast(`Oda kodu: ${multiplayer.roomCode}`, 2000);
        }
      },
      onOnlineShareLink: async () => {
        if (!multiplayer || !multiplayer.roomCode) return;
        const shareUrl = multiplayer.getShareUrl();
        try {
          if (navigator.share) {
            await navigator.share({
              title: 'Cadde City — Online Kapışma',
              text: `Oda #${multiplayer.roomCode} ile Fiat Egea online kapışmasına katıl!`,
              url: shareUrl
            });
            return;
          }
        } catch (e) {}
        try {
          await navigator.clipboard.writeText(shareUrl);
          ui.showToast('🔗 Davet linki kopyalandı!', 1800);
        } catch (e) {
          ui.showToast(shareUrl, 2400);
        }
      },
      onOnlineUpdateSettings: (patch) => {
        if (multiplayer) multiplayer.updateHostSettings(patch);
      },
      onOnlineToggleReady: () => {
        if (multiplayer) multiplayer.setReady(!multiplayer.localMeta.ready);
      },
      onOnlineStartRace: () => {
        if (multiplayer) multiplayer.startRace();
      },
      onOnlineLeaveRoom: async () => {
        if (opponentPool) opponentPool.hideAll();
        onlineRun.active = false;
        onlineRun.countdown = false;
        onlineRun.podiumShown = false;
        onlineHudState.active = false;
        traffic.setOnlineSync(false);
        ui.hideOnlinePodium();
        if (multiplayer) await multiplayer.leaveRoom();
        ui.setOnlineStatus('');
      },
      onOnlineRematch: () => {
        ui.hideOnlinePodium();
        onlineRun.active = false;
        onlineRun.countdown = false;
        onlineRun.finished = false;
        onlineRun.podiumShown = false;
        onlineRun.rewardGranted = false;
        onlineRun.graceEndMs = 0;
        onlineHudState.active = false;
        if (opponentPool) opponentPool.hideAll();
        traffic.setOnlineSync(false);
        if (multiplayer) multiplayer.requestRematch();
        ui.setScreenState('menu', { highScore: store.get('highScore'), missions: missionState.list });
        ui.setOnlineModalOpen(true);
      },
      onOnlinePodiumLeave: () => {
        ui.hideOnlinePodium();
        returnToMenu();
      },
      onTogglePause: togglePause,
      onRestart: restartGame,
      onReturnToMenu: returnToMenu,
      onHighBeam: triggerHighBeam,
      onSmokePuff: triggerSmokePuff,
      onMonsterSip: triggerMonsterSip,
      onCompliment: triggerComplimentCaress,
      onToggleMute: () => {
        const next = !audio.muted;
        audio.setMuted(next);
        store.set('muted', next);
        ui.syncMute(next);
        ui.showToast(next ? '🔇 Ses Kapatıldı' : '🔊 Ses Açıldı', 1200);
      },
      onMasterVol: (v) => {
        audio.setMasterVolume(v);
        store.set('masterVol', Math.round(v * 100));
      },
      onTapeVol: (v) => {
        audio.setTapeVolume(v);
        store.set('tapeVol', Math.round(v * 100));
      },
      onCycleCamera: cycleCameraMode,
      onWeather: (w) => applyWeather(w, true),
      onToggleManualMode: () => {
        manualMode = !manualMode;
        store.set('manualMode', manualMode);
        ui.syncManualMode(manualMode);
        ui.showToast(manualMode ? '⚙️ Manuel Vites (J: Yükselt, G: Düşür)' : '⚙️ Otomatik Vites');
      },
      onCycleAc: () => {
        audio.init();
        audio.resume();
        acState.level = (acState.level + 1) % 4;
        ui.syncAc(acState.level);
        playerCar.updateAcScreen(acState.level);
        if (acState.level === 3) ui.showGfBubble('Aşkım buz gibi oldu dondum! 🥶❄️', 2200);
        ui.showToast('❄️ Klima Kademesi: ' + acState.level);
      },
      onToggleMouseLook: () => {
        mouseLookEnabled = !mouseLookEnabled;
        store.set('mouseLook', mouseLookEnabled);
        if (!mouseLookEnabled) { lookState.mouseNormX = 0; lookState.mouseNormY = 0; }
        ui.syncMouseLook(mouseLookEnabled);
      },
      onGreet: triggerGreetEmote,
      onRage: triggerRageEmote,
      onHornPress: pressCarHorn,
      onHornRelease: releaseCarHorn,
      onTapeEject: () => { showTapeOnScreen(); toggleCassetteInsert(); },
      onTapePlay: () => { showTapeOnScreen(); toggleTapePlay(); },
      onTapeNext: () => { showTapeOnScreen(); switchTrack(1); },
      onTouchKey: (k, down) => {
        keys[k] = down;
        if (down && (k === 'a' || k === 'd' || k === 's')) cancelEmoteToWheel();
      }
    });

    // Supabase Realtime Multiplayer Manager (Phase 1: Lobby, Presence, Host Failover, Seeded Sync)
    if (CC.MultiplayerManager) {
      multiplayer = new CC.MultiplayerManager({
        onLobbyUpdate: (state) => ui.renderOnlineLobby(state),
        onStatus: (msg) => ui.setOnlineStatus(msg, 'info'),
        onPeerLeave: (peerId, nick) => {
          if (opponentPool) opponentPool.removePeer(peerId);
          ui.showToast(`👋 ${nick} odadan ayrıldı`, 1800);
          if (onlineRun.active && !onlineRun.podiumShown) {
            updateOnlineRaceProgress(performance.now());
          }
        },
        onHostPromoted: () => {
          ui.showToast('👑 Oda kurucusu ayrıldı — yeni Oda Kurucusu sensin!', 2800);
          if (onlineRun.podiumShown) ui.updateOnlinePodiumHost(true);
        },
        onPeerState: (pkt, peerMeta) => {
          if (opponentPool && onlineRun.active) opponentPool.applyPeerState(pkt, peerMeta);
        },
        onCountdownStart: (info) => {
          onlineRun.active = true;
          onlineRun.countdown = true;
          onlineRun.finished = false;
          onlineRun.finishTimeSec = 0;
          onlineRun.crashTimer = 0;
          onlineRun.sendAccum = 0;
          onlineRun.graceEndMs = 0;
          onlineRun.podiumShown = false;
          onlineRun.rewardGranted = false;
          onlineRun.rule = info.rule || 'stock';
          onlineRun.distanceKm = onlineTestDistKm > 0 ? onlineTestDistKm : (info.distanceKm || 2);
          onlineRun.seed = info.seed || 1;
          ui.hideOnlinePodium();
          ui.setOnlineModalOpen(false);
          traffic.setOnlineSync(true, onlineRun.seed);
          resetRunState();
          // Re-apply temporary stock/free audio stage without touching store
          audio.setStageLevel(onlineRun.rule === 'stock' ? 0 : run.stageNum);
          // Line up all players side-by-side on the deterministic starting grid
          const startXMap = buildOnlineStartXMap(info.players);
          if (typeof startXMap[multiplayer.myId] === 'number') {
            car.x = startXMap[multiplayer.myId];
            chaseCam.x = car.x;
          }
          car.speed = 0;
          car.prevSpeed = 0;
          car.trip = 0;
          if (opponentPool) {
            opponentPool.syncRoster(multiplayer.getRemotePlayers(), startXMap);
            opponentPool.update(0.016, performance.now() * 0.001, 0);
          }
          gameState = 'playing';
          ui.setScreenState('playing');
          const ruleTxt = onlineRun.rule === 'stock' ? 'SADECE STOK' : 'SERBEST MODİFİYE';
          ui.showOnlineCountdown('3', `${ruleTxt} • ${onlineRun.distanceKm} KM`, false);
        },
        onCountdownTick: (sec, label) => {
          const ruleTxt = onlineRun.rule === 'stock' ? 'SADECE STOK' : 'SERBEST MODİFİYE';
          ui.showOnlineCountdown(label, `${ruleTxt} • ${onlineRun.distanceKm} KM`, sec === 0);
          if (sec === 0) {
            setTimeout(() => ui.showOnlineCountdown(''), 750);
          }
        },
        onRaceGo: () => {
          onlineRun.countdown = false;
          onlineRun.startTimeMs = performance.now();
          audio.init();
          audio.resume();
          audio.playEngineStartup();
        },
        onRematch: () => {
          onlineRun.active = false;
          onlineRun.countdown = false;
          onlineRun.finished = false;
          onlineRun.podiumShown = false;
          onlineRun.rewardGranted = false;
          onlineRun.graceEndMs = 0;
          onlineRun.crashTimer = 0;
          onlineHudState.active = false;
          if (opponentPool) opponentPool.hideAll();
          traffic.setOnlineSync(false);
          ui.showOnlineCountdown('');
          ui.hideOnlinePodium();
          ui.setScreenState('menu', { highScore: store.get('highScore'), missions: missionState.list });
          ui.setOnlineModalOpen(true);
        }
      });

      // Auto-fill ?room=XXXX invite link on startup
      const inviteCode = CC.MultiplayerManager.getUrlRoomCode();
      if (inviteCode) {
        ui.setOnlineJoinCode(inviteCode);
        ui.setOnlineTab('join');
        ui.showToast(`🔗 Oda #${inviteCode} davet kodu hazır — Online Kapışma'ya tıkla!`, 3200);
      }
      const cleanupOnlineChannel = (ev) => {
        if (ev && ev.persisted) return; // Ignore bfcache / transient mobile sheet transitions
        if (multiplayer && multiplayer.connected) multiplayer.leaveRoom();
      };
      window.addEventListener('beforeunload', cleanupOnlineChannel);
      window.addEventListener('pagehide', cleanupOnlineChannel);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && multiplayer && multiplayer.connected) {
          multiplayer.ensurePresenceAlive();
        }
      });
      window.addEventListener('online', () => {
        if (multiplayer && multiplayer.connected) {
          multiplayer.ensurePresenceAlive();
        }
      });
    }

    // Spotify playlist player in the Araç drawer; it and the cassette deck never play over each other
    spotify = CC.SpotifyPlayer ? new CC.SpotifyPlayer({
      store,
      toast: (msg) => ui.showToast(msg, 1600),
      onPlay: () => {
        if (tapeState.playing) {
          pauseTrackPlayback();
          ui.showToast('📼 Kaset duraklatıldı — Spotify çalıyor', 1600);
        }
      }
    }) : null;

    const minimap = new CC.AksarayMinimap(ui.minimapCanvas, ui.minimapStreet);
    const rotateOverlayEl = document.getElementById('rotate-overlay');

    if (rotateOverlayEl) {
      const blockRotateEvent = e => {
        if (isPortraitBlocked) {
          e.preventDefault();
          e.stopPropagation();
        }
      };
      ['touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointermove', 'click'].forEach(ev => {
        rotateOverlayEl.addEventListener(ev, blockRotateEvent, { passive: false });
      });
    }

    function syncOrientationOverlay() {
      const portrait = isMobileDevice && window.innerHeight > window.innerWidth;
      document.body.classList.toggle('is-portrait-lock', portrait);
      if (rotateOverlayEl) {
        rotateOverlayEl.setAttribute('aria-hidden', portrait ? 'false' : 'true');
      }

      if (portrait && !isPortraitBlocked) {
        isPortraitBlocked = true;
        keys.w = keys.s = keys.a = keys.d = keys.nitro = false;
        releaseCarHorn();
        if (gameState === 'playing') {
          pausedByPortrait = true;
          togglePause();
        } else {
          audio.setPaused(true);
        }
      } else if (!portrait && isPortraitBlocked) {
        isPortraitBlocked = false;
        if (pausedByPortrait && gameState === 'paused') {
          pausedByPortrait = false;
          ui.showToast('📱 Yatay moda geçildi — sürüşe dönmek için ▶ Devam Et\'e dokun', 2600);
        } else {
          pausedByPortrait = false;
        }
      }
    }

    function applyRendererResolution(forceResize = false) {
      const nextDpr = Number(computeDesiredDpr().toFixed(2));
      const dprChanged = Math.abs(nextDpr - dynRes.appliedDpr) > 0.005;
      if (dprChanged) {
        dynRes.appliedDpr = nextDpr;
        renderer.setPixelRatio(nextDpr);
        renderer.setSize(window.innerWidth, window.innerHeight, false);
        fx.setDynamicLow(graphicsQuality === 'auto' && nextDpr <= (isMobileDevice ? 1.25 : 1.0));
      } else if (forceResize) {
        renderer.setSize(window.innerWidth, window.innerHeight, false);
      }
    }

    function resetDynamicSampler() {
      dynRes.sampleFrames = 0;
      dynRes.sampleTime = 0;
      dynRes.highFpsStreak = 0;
    }

    function setGraphicsQuality(mode, notify = true) {
      const next = (mode === 'low' || mode === 'high') ? mode : 'auto';
      graphicsQuality = next;
      store.set('graphicsQuality', next);
      document.body.classList.toggle('quality-low', next === 'low');
      if (typeof playerCar.setDisplayQuality === 'function') {
        playerCar.setDisplayQuality(next === 'low' || isMobileDevice);
      }
      if (next === 'auto') {
        dynRes.targetDpr = getInitialAutoDpr();
        dynRes.cooldown = 3.0;
        resetDynamicSampler();
      }
      fx.setQualityMode(next);
      applyRendererResolution(true);
      ui.syncGraphicsQuality(next);
      if (notify) {
        const labels = {
          auto: `✨ Grafik: Oto (${dynRes.appliedDpr.toFixed(2)}x Dinamik)`,
          low: '⚡ Grafik: Düşük (1.0x • Maks. FPS)',
          high: `💎 Grafik: Yüksek (${dynRes.appliedDpr.toFixed(2)}x Tam Netlik)`
        };
        ui.showToast(labels[next], 2100);
      }
    }

    function tickDynamicResolution(rawDt) {
      if (graphicsQuality !== 'auto' || gameState !== 'playing' || isPortraitBlocked || document.hidden) {
        dynRes.sampleFrames = 0;
        dynRes.sampleTime = 0;
        return;
      }
      if (rawDt <= 0 || rawDt > 0.25) return;

      if (dynRes.cooldown > 0) {
        dynRes.cooldown = Math.max(0, dynRes.cooldown - rawDt);
        return;
      }

      dynRes.sampleFrames++;
      dynRes.sampleTime += rawDt;
      if (dynRes.sampleTime < 2.0) return;

      const avgFps = dynRes.sampleFrames / dynRes.sampleTime;
      dynRes.lastAvgFps = Math.round(avgFps);
      dynRes.sampleFrames = 0;
      dynRes.sampleTime = 0;

      const rungs = getAutoDprRungs();
      let curIdx = 0;
      let bestDiff = Infinity;
      for (let i = 0; i < rungs.length; i++) {
        const d = Math.abs(rungs[i] - dynRes.targetDpr);
        if (d < bestDiff) { bestDiff = d; curIdx = i; }
      }

      if (avgFps < 45) {
        dynRes.highFpsStreak = 0;
        if (curIdx > 0) {
          dynRes.targetDpr = rungs[curIdx - 1];
          dynRes.cooldown = 3.0;
          applyRendererResolution(false);
        }
      } else if (avgFps >= 55) {
        dynRes.highFpsStreak++;
        if (dynRes.highFpsStreak >= 2 && curIdx < rungs.length - 1) {
          dynRes.highFpsStreak = 0;
          dynRes.targetDpr = rungs[curIdx + 1];
          dynRes.cooldown = 3.0;
          applyRendererResolution(false);
        }
      } else {
        dynRes.highFpsStreak = 0;
      }
    }

    function resizeAll() {
      const nextMobile = detectMobileDevice();
      if (nextMobile !== isMobileDevice) {
        isMobileDevice = nextMobile;
        document.body.classList.toggle('is-mobile-device', isMobileDevice);
        if (typeof playerCar.setDisplayQuality === 'function') {
          playerCar.setDisplayQuality(graphicsQuality === 'low' || isMobileDevice);
        }
        if (graphicsQuality === 'auto') {
          dynRes.targetDpr = getInitialAutoDpr();
          resetDynamicSampler();
        }
        ui.syncManualMode(manualMode);
        ui.syncAc(acState.level);
      }
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      camera.aspect = vw / Math.max(1, vh);
      camera.updateProjectionMatrix();
      applyRendererResolution(true);
      fx.resize();
      if (!ui.minimapCollapsed) minimap.resize();
      syncOrientationOverlay();
    }
    window.addEventListener('resize', resizeAll);
    window.addEventListener('orientationchange', () => {
      resizeAll();
      setTimeout(resizeAll, 140);
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', resizeAll);
    }
    try {
      const portraitMql = window.matchMedia('(orientation: portrait)');
      if (portraitMql) {
        if (typeof portraitMql.addEventListener === 'function') {
          portraitMql.addEventListener('change', () => { resizeAll(); setTimeout(resizeAll, 100); });
        } else if (typeof portraitMql.addListener === 'function') {
          portraitMql.addListener(() => { resizeAll(); setTimeout(resizeAll, 100); });
        }
      }
    } catch (e) {}

    const syncFsUi = () => {
      ui.syncFullscreen(isDocumentFullscreen());
      setTimeout(resizeAll, 80);
    };
    document.addEventListener('fullscreenchange', syncFsUi);
    document.addEventListener('webkitfullscreenchange', syncFsUi);

    // Sync initial orientation overlay state immediately after UI boot
    syncOrientationOverlay();

    // Expose read-only runtime telemetry for verification & diagnostics
    CC.getDebugState = () => ({
      isMobileDevice,
      isPortraitBlocked,
      gameState,
      camViewMode,
      graphicsQuality,
      appliedDpr: dynRes.appliedDpr,
      deviceDpr: window.devicePixelRatio || 1,
      lastAvgFps: dynRes.lastAvgFps,
      antialias: rendererAntialias,
      maxAnisotropy: Math.min(8, texFactory.maxAniso || 1),
      camAspect: camera.aspect,
      canvasW: renderer.domElement.width,
      canvasH: renderer.domElement.height,
      camPosX: camera.position.x,
      camRotY: camera.rotation.y,
      camRotZ: camera.rotation.z,
      lookYaw: lookState.yaw,
      carX: car.x,
      carSpeed: car.speed,
      carSteer: car.steer,
      keys: { ...keys },
      minimapCollapsed: ui.minimapCollapsed,
      duel: traffic.getDuelState(),
      duelWinTimer: run.duelWinMultTimer,
      score: Math.floor(run.score),
      testMode: run.testMode
    });

    // Apply persisted preferences, prepare 3 active street missions & load initial Top 10 Global/Local Leaderboard
    ui.syncInitialSettings(store);
    applyGarageToGame();
    ensureActiveMissions(false, false);
    refreshStartLeaderboard();
    if (!isMobileDevice && !store.get('nickname')) {
      setTimeout(() => { if (gameState === 'menu') ui.focusNicknameInput(); }, 120);
    }
    setCameraMode(camViewMode, false);
    applyWeather(weatherMode, false);
    playerCar.updateAcScreen(0);
    playerCar.drawCassetteLabel(currentTrack());
    playerCar.drawRadioScreen(0, 0.016, tapeState, htmlAudio, audio);
    playerCar.updateCluster(0, car, weatherMode, manualMode, acState.level, tapeState);
    playerCar.updateMirror(car.x, weatherMode, traffic.pool);

    // Pre-compile all shaders (including hidden 1M+ Hasan Dağı, E-90 highway pool & 3 rival duel cars) to guarantee ZERO transition stutter!
    try {
      const prevHwVis = world.highwayGroup ? world.highwayGroup.visible : false;
      const prevHdVis = world.hasanDagiGroup ? world.hasanDagiGroup.visible : false;
      const prevRainVis = world.rainLines ? world.rainLines.visible : false;
      const prevHeliVis = traffic.heliGroup ? traffic.heliGroup.visible : false;
      const prevRivalVis = [];
      let sampleUc = null;
      let sampleTir = null;
      if (world.highwayGroup) world.highwayGroup.visible = true;
      if (world.hasanDagiGroup) world.hasanDagiGroup.visible = true;
      if (world.rainLines) world.rainLines.visible = true;
      if (traffic.heliGroup) traffic.heliGroup.visible = true;
      if (traffic.rivalMeshes) {
        for (let i = 0; i < traffic.rivalMeshes.length; i++) {
          prevRivalVis.push(traffic.rivalMeshes[i].visible);
          traffic.rivalMeshes[i].visible = true;
        }
      }
      for (let i = 0; i < traffic.pool.length; i++) {
        const ptc = traffic.pool[i];
        if (!sampleUc && ptc.type.id === 'undercover') {
          sampleUc = ptc;
          ptc.mesh.visible = true;
          if (ptc.undercoverLights) ptc.undercoverLights.group.visible = true;
        } else if (!sampleTir && ptc.type.id === 'long_tir') {
          sampleTir = ptc;
          ptc.mesh.visible = true;
        }
      }
      renderer.compile(scene, camera);
      if (world.highwayGroup) world.highwayGroup.visible = prevHwVis;
      if (world.hasanDagiGroup) world.hasanDagiGroup.visible = prevHdVis;
      if (world.rainLines) world.rainLines.visible = prevRainVis;
      if (traffic.heliGroup) traffic.heliGroup.visible = prevHeliVis;
      if (traffic.rivalMeshes) {
        for (let i = 0; i < traffic.rivalMeshes.length; i++) {
          traffic.rivalMeshes[i].visible = prevRivalVis[i];
        }
      }
      if (sampleUc) {
        sampleUc.mesh.visible = sampleUc.active;
        if (sampleUc.undercoverLights) sampleUc.undercoverLights.group.visible = sampleUc.undercoverTriggered;
      }
      if (sampleTir) sampleTir.mesh.visible = sampleTir.active;
    } catch (e) {}

    // Developer / Endgame Testing Shortcut (e.g. window.testPhase(1000000) or window.testPhase(2000000))
    // Marks session as testMode=true so global Upstash Redis leaderboard is NEVER polluted!
    window.testPhase = function (targetScore = 1000000, instant = false) {
      const sc = Math.max(0, Math.floor(Number(targetScore) || 0));
      if (gameState !== 'playing') {
        if (!store.get('nickname')) store.set('nickname', 'TestPilot68');
        startGame();
      }
      run.testMode = true;
      run.score = sc;
      if (sc >= 1000000) {
        run.highwayPhase = sc >= 2000000 ? 2 : 1;
        run.nextDuelScore = Math.floor(sc / 1000000) * 1000000 + 1000000;
        traffic.setEndgamePhase(run.highwayPhase);
        world.setHighwayPhase(true, !!instant, playerCar, envMaps, traffic);
        car.highwayRainActive = !!world.highwayRainActive;
        car.highwayNightActive = world.highwayMix >= 0.42;
        ui.showToast(
          sc >= 2000000
            ? '🧪 TEST FAZI (2M) • E-90 & Hasan Dağı aktif (Skor tabloya gitmez)'
            : '🧪 TEST FAZI (1M) • E-90 GECE YAĞMURU • DİKKAT: KAYGAN ZEMİN',
          3400
        );
      } else {
        run.highwayPhase = 0;
        run.nextDuelScore = 1000000;
        run.duelPending = false;
        traffic.setEndgamePhase(0);
        traffic.stopRivalDuel();
        world.setHighwayPhase(false, true, playerCar, envMaps, traffic);
        car.highwayRainActive = false;
        car.highwayNightActive = false;
        ui.showToast('🧪 TEST FAZI (0) • Aksaray Şehir Merkezine dönüldü', 2200);
      }
      return {
        score: run.score,
        highwayPhase: run.highwayPhase,
        testMode: run.testMode,
        highwayMix: world.highwayMix,
        highwayRainActive: world.highwayRainActive
      };
    };

    // Developer / Endgame Duel Testing Shortcut: window.testDuel(0|1|2, targetDistMeters)
    window.testDuel = function (rivalIdx = -1, targetDistM = 2500) {
      if (gameState !== 'playing') {
        if (!store.get('nickname')) store.set('nickname', 'TestPilot68');
        startGame();
      }
      run.testMode = true;
      traffic.stopPoliceChase();
      traffic.stopRivalDuel();
      if (car.speed < 110) car.speed = 135;
      const started = traffic.startRivalDuel(car.x, car.speed, Number.isInteger(rivalIdx) ? rivalIdx : -1);
      if (started && targetDistM > 50) {
        traffic.duel.targetDist = Math.floor(targetDistM);
      }
      return traffic.getDuelState();
    };

    // Developer / Endgame 1M+ Threats Testing Shortcut: window.testThreat('both' | 'undercover' | 'long_tir')
    window.testThreat = function (kind = 'both') {
      if (gameState !== 'playing') {
        if (!store.get('nickname')) store.set('nickname', 'TestPilot68');
        startGame();
      }
      run.testMode = true;
      traffic.setEndgamePhase(Math.max(1, run.highwayPhase || 1));
      if (car.speed < 130) car.speed = 165;
      return traffic.spawnTestThreat(kind, car);
    };

    // Developer / Endgame 2M+ Police Helicopter Searchlight Shortcut: window.testHeli()
    window.testHeli = function () {
      window.testPhase(2000000, true);
      if (car.speed < 125) car.speed = 148;
      if (traffic.police) traffic.police.cooldown = 0;
      traffic.stopRivalDuel();
      if (!traffic.police.active) {
        triggerPoliceChase('🚁 2M+ POLİS HELİKOPTERİ HAVALANDI! PROJEKTÖRDEN KAÇ!');
      }
      if (traffic.heli) {
        traffic.heli.x = car.x;
        traffic.heli.z = -1.5;
        traffic.heli.alpha = 0.85;
      }
      return traffic.getPoliceState();
    };

    // Optional URL shortcuts for rapid visual verification (e.g. ?testPhase=2000000&testHeli=1)
    try {
      const qs = new URLSearchParams(window.location.search);
      const tpRaw = qs.get('testPhase');
      const tdRaw = qs.get('testDuel');
      const ttRaw = qs.get('testThreat');
      const thRaw = qs.get('testHeli');
      const tdDistRaw = qs.get('testDuelDist');
      const tdDist = (tdDistRaw !== null && Number.isFinite(Number(tdDistRaw)) && Number(tdDistRaw) >= 60)
        ? Math.floor(Number(tdDistRaw))
        : 2500;
      if (thRaw !== null && thRaw !== '') {
        setTimeout(() => { window.testHeli(); }, 280);
      } else if (tpRaw !== null && tpRaw !== '') {
        const tpVal = Number(tpRaw);
        if (Number.isFinite(tpVal) && tpVal > 0) {
          setTimeout(() => {
            window.testPhase(tpVal, tdRaw !== null || ttRaw !== null);
            if (tdRaw !== null && tdRaw !== '') {
              const rIdx = tdRaw === '0' || tdRaw === '1' || tdRaw === '2' ? Number(tdRaw) : 0;
              setTimeout(() => { window.testDuel(rIdx, tdDist); }, 350);
            }
            if (ttRaw !== null && ttRaw !== '') {
              const tKind = (ttRaw === 'undercover' || ttRaw === 'long_tir') ? ttRaw : 'both';
              setTimeout(() => { window.testThreat(tKind); }, 350);
            }
          }, 250);
        }
      } else if (tdRaw !== null && tdRaw !== '') {
        const rIdx = tdRaw === '0' || tdRaw === '1' || tdRaw === '2' ? Number(tdRaw) : 0;
        setTimeout(() => { window.testDuel(rIdx, tdDist); }, 350);
      } else if (ttRaw !== null && ttRaw !== '') {
        const tKind = (ttRaw === 'undercover' || ttRaw === 'long_tir') ? ttRaw : 'both';
        setTimeout(() => { window.testThreat(tKind); }, 350);
      }
    } catch (e) {}
    minimap.render(car, traffic.pool, 0);

    // ==================== 7. INPUT & 3D RADIO RAYCASTER ====================
    const radioRay = new THREE.Raycaster();
    const radioNdc = new THREE.Vector2();

    function radioHitTest(clientX, clientY) {
      if (camViewMode === 'chase') return null;
      radioNdc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
      radioRay.setFromCamera(radioNdc, camera);
      const hits = radioRay.intersectObjects(playerCar.radioInteractive, false);
      if (!hits.length) return null;
      const h = hits[0];
      const kind = h.object.userData.radio;
      if (kind === 'screen' && h.uv) {
        const px = h.uv.x * playerCar.RADIO_W;
        const py = (1 - h.uv.y) * playerCar.RADIO_H;
        for (let i = 0; i < playerCar.RADIO_BTNS.length; i++) {
          const b = playerCar.RADIO_BTNS[i];
          if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) return { kind: 'btn', id: b.id };
        }
        const A = playerCar.RADIO_CASS_AREA;
        if (px >= A.x && px <= A.x + A.w && py >= A.y && py <= A.y + A.h) return { kind: 'btn', id: 'eject' };
        return { kind: 'screen', id: null };
      }
      return { kind: 'deck', id: kind, obj: h.object };
    }

    function runRadioAction(id) {
      if (id === 'eject' || id === 'play' || id === 'vol' || id === 'next' || id === 'prev') showTapeOnScreen();
      if (id === 'eject') toggleCassetteInsert();
      else if (id === 'play' || id === 'vol') toggleTapePlay();
      else if (id === 'next') switchTrack(1);
      else if (id === 'prev') switchTrack(-1);
      else if (id === 'volup') changeTapeVolume(0.05);
      else if (id === 'voldown') changeTapeVolume(-0.05);
    }

    let _lastRadioRaycastAt = 0;
    let _lastRadioHover = false;
    window.addEventListener('mousemove', e => {
      if (isMobileDevice || gameState !== 'playing') return;
      const vw = window.innerWidth, vh = window.innerHeight;
      const inDashZone = e.clientX > vw * 0.34 && e.clientY > vh * 0.40;
      let hit = null;
      if (inDashZone && (e.target === renderer.domElement || e.target === fxCanvas)) {
        const nowMs = performance.now();
        if (nowMs - _lastRadioRaycastAt >= 65) {
          _lastRadioRaycastAt = nowMs;
          hit = radioHitTest(e.clientX, e.clientY);
          tapeState.hover = hit && hit.kind === 'btn' ? hit.id : null;
          const nextHover = !!(hit && hit.kind !== 'screen');
          if (nextHover !== _lastRadioHover) {
            _lastRadioHover = nextHover;
            document.body.classList.toggle('radio-hover', nextHover);
          }
        }
      } else if (_lastRadioHover || tapeState.hover) {
        tapeState.hover = null;
        _lastRadioHover = false;
        document.body.classList.remove('radio-hover');
      }
      if (hit || !mouseLookEnabled || camViewMode === 'chase') return;
      let nx = (e.clientX / vw) * 2 - 1;
      let ny = (e.clientY / vh) * 2 - 1;
      if (Math.abs(nx) < 0.14) nx = 0; else nx = (nx - Math.sign(nx) * 0.14) / 0.86;
      if (Math.abs(ny) < 0.18) ny = 0; else ny = (ny - Math.sign(ny) * 0.18) / 0.82;
      lookState.mouseNormX = M.clamp(nx, -1, 1);
      lookState.mouseNormY = M.clamp(ny, -1, 1);
    });

    window.addEventListener('dblclick', e => {
      if (isMobileDevice) return;
      if (radioHitTest(e.clientX, e.clientY)) return;
      lookState.mouseNormX = 0; lookState.mouseNormY = 0;
    });

    renderer.domElement.addEventListener('pointerdown', e => {
      if (gameState !== 'playing') return;
      if (audio.ctx && audio.ctx.state === 'suspended') audio.resume();
      const hit = radioHitTest(e.clientX, e.clientY);
      if (hit) {
        e.preventDefault();
        if (hit.kind === 'deck' && hit.obj) hit.obj.userData.pressT = 0.16;
        if (hit.id) runRadioAction(hit.id);
        return;
      }
      cancelEmoteToWheel();
    });

    renderer.domElement.addEventListener('wheel', e => {
      if (gameState !== 'playing') return;
      const hit = radioHitTest(e.clientX, e.clientY);
      if (hit) {
        e.preventDefault();
        changeTapeVolume(e.deltaY < 0 ? 0.05 : -0.05);
      }
    }, { passive: false });

    window.addEventListener('keydown', e => {
      const code = e.code;
      const activeTag = document.activeElement && document.activeElement.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
        if (code === 'Enter' && !e.repeat && gameState === 'menu' && document.activeElement.id === 'nickname-input') {
          e.preventDefault();
          startGame();
        }
        return;
      }

      if (code === 'Space' || code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight') {
        e.preventDefault();
      }

      if ((code === 'Escape' || code === 'KeyP') && !e.repeat) {
        if (code === 'Escape' && ui.garageModal && !ui.garageModal.classList.contains('hidden')) {
          ui.closeGarage();
          return;
        }
        if (code === 'Escape' && ui.onlineModal && !ui.onlineModal.classList.contains('hidden')) {
          if (multiplayer && multiplayer.connected && multiplayer.settings.phase === 'lobby') {
            multiplayer.leaveRoom();
          }
          ui.setOnlineModalOpen(false);
          ui.setOnlineStatus('');
          return;
        }
        if (gameState === 'playing' || gameState === 'paused') togglePause();
        return;
      }
      if (code === 'KeyR' && !e.repeat && !onlineRun.active && (gameState === 'playing' || gameState === 'paused' || gameState === 'gameover')) {
        restartGame();
        return;
      }
      if (code === 'Enter' && !e.repeat) {
        if (gameState === 'menu') { startGame(); return; }
        if (gameState === 'gameover') { restartGame(); return; }
      }

      if (gameState !== 'playing') return;

      if (code === 'KeyW' || code === 'ArrowUp') keys.w = true;
      if (code === 'KeyS' || code === 'ArrowDown') { keys.s = true; cancelEmoteToWheel(); }
      if (code === 'KeyA' || code === 'ArrowLeft') { keys.a = true; cancelEmoteToWheel(); }
      if (code === 'KeyD' || code === 'ArrowRight') { keys.d = true; cancelEmoteToWheel(); }
      if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') keys.nitro = true;

      // Selektör: H | Sigara Nefesi: J | Monster İç: K | İltifat & Bacak Okşa: L
      if (code === 'KeyH' && !e.repeat) triggerHighBeam();
      if (code === 'KeyJ' && !e.repeat) triggerSmokePuff();
      if (code === 'KeyK' && !e.repeat) triggerMonsterSip();
      if (code === 'KeyL' && !e.repeat) triggerComplimentCaress();

      if (code === 'KeyF' && !e.repeat) pressCarHorn();
      if (code === 'KeyE' && !e.repeat) triggerGreetEmote();
      if (code === 'KeyQ' && !e.repeat) triggerRageEmote();
      if (code === 'KeyV' && !e.repeat) ui.acBtn.click();
      if (code === 'KeyT' && !e.repeat) { showTapeOnScreen(); toggleCassetteInsert(); }
      if (code === 'KeyO' && !e.repeat) { showTapeOnScreen(); toggleTapePlay(); }
      if (code === 'KeyN' && !e.repeat) { showTapeOnScreen(); switchTrack(1); }
      if (code === 'Equal' || code === 'NumpadAdd') changeTapeVolume(0.05);
      if (code === 'Minus' || code === 'NumpadSubtract') changeTapeVolume(-0.05);
      if (code === 'KeyM' && !e.repeat) ui.gearModeBtn.click();
      if ((code === 'KeyU' || code === 'PageUp') && !e.repeat) manualShift(1);
      if ((code === 'KeyG' || code === 'PageDown') && !e.repeat) manualShift(-1);
      if (code === 'KeyB' && !e.repeat) cycleCameraMode();
      if (code === 'KeyZ' && !e.repeat) {
        car.hazardActive = !car.hazardActive;
        ui.showToast(car.hazardActive ? '⚠️ Dörtlü Flaşör: AÇIK [Z]' : '⚠️ Dörtlü Flaşör: KAPALI [Z]', 1400);
      }
      if (code === 'KeyC' && !e.repeat) { lookState.mouseNormX = 0; lookState.mouseNormY = 0; cancelEmoteToWheel(); }
    });

    window.addEventListener('keyup', e => {
      const code = e.code;
      if (code === 'KeyW' || code === 'ArrowUp') keys.w = false;
      if (code === 'KeyS' || code === 'ArrowDown') keys.s = false;
      if (code === 'KeyA' || code === 'ArrowLeft') keys.a = false;
      if (code === 'KeyD' || code === 'ArrowRight') keys.d = false;
      if (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight') keys.nitro = false;
      if (code === 'KeyF') releaseCarHorn();
    });

    window.addEventListener('blur', () => {
      releaseCarHorn();
      keys.w = keys.s = keys.a = keys.d = keys.nitro = false;
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && gameState === 'playing') togglePause();
    });

    // ==================== 8. ZERO-GC PHYSICS & SCORING STEP ====================
    // Staggered initial offsets so cluster, radio, mirror & minimap NEVER upload GPU textures on the same frame!
    let clusterRefreshAccum = 0.0;
    let radioRefreshAccum = 0.037;
    let mirrorRefreshAccum = 0.021;
    let minimapRefreshAccum = 0.011;

    // Pre-allocated Zero-GC frame buffers (reused every animation frame — 0 object literals allocated in hot loop!)
    const _animStateBuf = {
      car, keys, weatherMode, shiftAnim, tesbihPhys, acState, gfState,
      rageState, hornState, tapeState, smokeState, drinkState, complimentState,
      audio, lookYaw: 0
    };
    const _hudExtraBuf = {
      cash: 0,
      wrongWay: wrongWayState,
      policeState: null,
      duelState: null,
      duelWinTimer: 0,
      mission: null,
      actionBuffs,
      onlineHud: onlineHudState
    };
    const _fxStateBuf = {
      car,
      weatherMode: 'sunny',
      lightningFlash: 0,
      gameMode: 'overtake',
      hp: CFG.MAX_HP,
      nowSec: 0,
      isPlaying: false,
      policeState: null,
      wrongWayIntensity: 0
    };
    const _polEmptyRes = { escaped: false, caught: false, heliJustDeployed: false };
    const _duelEmptyRes = { challengeStarted: false, raceStarted: false, won: false, lost: false };

    function updateCassetteLogic(dt) {
      if (tapeState.lookTimer > 0) tapeState.lookTimer = Math.max(0, tapeState.lookTimer - dt);
      if (tapeState.volShow > 0) tapeState.volShow = Math.max(0, tapeState.volShow - dt);
      for (const k in tapeState.btnFlash) tapeState.btnFlash[k] = Math.max(0, tapeState.btnFlash[k] - dt);

      if (tapeState.animState === 'inserting') {
        tapeState.animProg = Math.min(1, tapeState.animProg + dt * 1.15);
        if (tapeState.animProg >= 0.66 && !tapeState.mechPlayed) {
          tapeState.mechPlayed = true;
          audio.playCassetteMech(true);
          car.shake = Math.max(car.shake, 0.06);
        }
        if (tapeState.animProg >= 1) {
          tapeState.animState = 'idle';
          playerCar.cassetteMesh.visible = false;
          startTrackPlayback(true);
        }
      } else if (tapeState.animState === 'spindown') {
        tapeState.animProg += dt;
        if (tapeState.playing) tapeState.rate = Math.max(0.5, tapeState.rate - dt * 1.6);
        if (tapeState.animProg >= (tapeState.playing ? 0.32 : 0.12)) {
          pauseTrackPlayback();
          tapeState.rate = 1;
          try { htmlAudio.playbackRate = 1; } catch (e) {}
          tapeState.animState = 'ejecting';
          tapeState.animProg = 0;
          playerCar.cassetteMesh.visible = true;
          audio.playCassetteMech(false);
          ui.showToast('⏏ Kaset çıkarıldı');
        }
      } else if (tapeState.animState === 'ejecting') {
        tapeState.animProg = Math.min(1, tapeState.animProg + dt * 1.5);
        if (tapeState.animProg >= 1) {
          tapeState.animState = 'idle';
          tapeState.inserted = false;
          playerCar.cassetteMesh.visible = false;
        }
      }

      if (tapeState.playing && tapeState.animState === 'idle' && tapeState.rate < 1) {
        tapeState.rate = Math.min(1, tapeState.rate + dt * 0.85);
      }
      const tr = currentTrack();
      if (tr && tr.type === 'mp3' && tapeState.playing) {
        const want = Math.round(tapeState.rate * 100) / 100;
        if (Math.abs(htmlAudio.playbackRate - want) > 0.005) {
          try { htmlAudio.playbackRate = want; } catch (e) {}
        }
      }
      if (tapeState.inserted && tapeState.playing) {
        tapeState.reelAngle += dt * 5.5 * tapeState.rate;
        if (tr && tr.type === 'synth' && tapeState.animState === 'idle') {
          tapeState.beatAccum += dt;
          while (tapeState.beatAccum >= 0.121) {
            tapeState.beatAccum -= 0.121;
            audio.playCassetteBeatStep(tapeState.beatStep++);
          }
        }
      }
    }

    function updatePlayingPhysics(dt, nowSec) {
      // Synchronized Online 3-2-1 countdown freeze (allows revving engine on the grid!)
      if (onlineRun.active && onlineRun.countdown) {
        car.speed = 0;
        car.prevSpeed = 0;
        car.throttle = keys.w ? 1 : 0;
        car.rpm = M.expDamp(car.rpm, keys.w ? 4100 : 940, 12, dt);
        car.highBeamTimer = Math.max(0, car.highBeamTimer - dt);
        car.highBeam = car.highBeamTimer > 0 ? Math.abs(Math.sin((1 - car.highBeamTimer / 0.44) * Math.PI * 2)) : 0;
        _animStateBuf.weatherMode = weatherMode;
        _animStateBuf.lookYaw = lookState.yaw;
        playerCar.updateAnimations(dt, nowSec, _animStateBuf);
        updateCamera(dt, nowSec);
        if (opponentPool) opponentPool.update(dt, nowSec, 0);
        updateOnlineRaceProgress(performance.now());
        audio.updateEngine(car.rpm, 0, car.throttle, 1, acState.level, false, 0, 235);
        _hudExtraBuf.cash = store.get('cash');
        _hudExtraBuf.policeState = traffic.getPoliceState();
        _hudExtraBuf.duelState = traffic.getDuelState();
        _hudExtraBuf.duelWinTimer = 0;
        _hudExtraBuf.onlineHud = onlineHudState;
        ui.updateHud(run, car, store.get('highScore'), _hudExtraBuf);
        return;
      }

      if (onlineRun.active && onlineRun.finished && !onlineRun.podiumShown) {
        car.invulnTimer = 0.5; // Safe post-finish coasting while waiting for remaining players
      }

      if (onlineRun.active && onlineRun.crashTimer > 0) {
        onlineRun.crashTimer = Math.max(0, onlineRun.crashTimer - dt);
      }

      car.prevSpeed = car.speed;
      if (car.invulnTimer > 0) car.invulnTimer = Math.max(0, car.invulnTimer - dt);
      if (car.curbSparkTimer > 0) car.curbSparkTimer = Math.max(0, car.curbSparkTimer - dt);
      if (car.highBeamCooldown > 0) car.highBeamCooldown = Math.max(0, car.highBeamCooldown - dt);

      // Independent 5-second +0.5x temporary buff timers + 10-second +1.0x Duel Victory multiplier!
      if (actionBuffs.compliment.timer > 0) actionBuffs.compliment.timer = Math.max(0, actionBuffs.compliment.timer - dt);
      if (actionBuffs.monster.timer > 0) actionBuffs.monster.timer = Math.max(0, actionBuffs.monster.timer - dt);
      if (actionBuffs.smoke.timer > 0) actionBuffs.smoke.timer = Math.max(0, actionBuffs.smoke.timer - dt);
      if (run.duelWinMultTimer > 0) run.duelWinMultTimer = Math.max(0, run.duelWinMultTimer - dt);
      syncActionBuffBonus();

      if (drinkState.active) {
        drinkState.elapsed += dt;
        if (drinkState.elapsed >= drinkState.duration) { drinkState.active = false; drinkState.elapsed = 0; }
      }
      if (complimentState.active) {
        complimentState.elapsed += dt;
        if (complimentState.elapsed >= complimentState.duration) {
          complimentState.active = false;
          complimentState.elapsed = 0;
        }
      }
      if (complimentState.camActive) {
        complimentState.camElapsed += dt;
        const camTotal = complimentState.camIn + complimentState.camHold + complimentState.camOut;
        if (complimentState.camElapsed >= camTotal) {
          complimentState.camActive = false;
          complimentState.camElapsed = 0;
        }
      }
      // Head tips back while the can is at the mouth
      {
        const dp = drinkState.active ? drinkState.elapsed / drinkState.duration : 1;
        const tiltTarget = (dp > 0.30 && dp < 0.76) ? 0.11 : 0;
        drinkState.headTilt = M.expDamp(drinkState.headTilt, tiltTarget, 5, dt);
      }

      // Cigarette puff state machine (quick inhale -> 0.25s dense full-screen exhale smoke + smooth fade)
      if (smokeState.timer > 0) {
        smokeState.timer = Math.max(0, smokeState.timer - dt);
        if (smokeState.timer <= 0.52 && !smokeState.exhaled) {
          smokeState.exhaled = true;
          smokeState.phase = 'exhale';
          fx.triggerSmokeExhale();
        }
        if (smokeState.timer <= 0) {
          smokeState.phase = 'idle';
        }
      }

      // Selektör crisp double-pulse envelope
      if (car.highBeamTimer > 0) {
        car.highBeamTimer = Math.max(0, car.highBeamTimer - dt);
        const p = 1 - (car.highBeamTimer / 0.44);
        if (p < 0.34) car.highBeam = Math.sin((p / 0.34) * Math.PI);
        else if (p < 0.52) car.highBeam = 0.06;
        else car.highBeam = Math.sin(((p - 0.52) / 0.48) * Math.PI);
      } else {
        car.highBeam = 0;
      }

      const grip = weatherMode === 'snow' ? 0.56 : weatherMode === 'storm' ? 0.80 : 1.0;

      const perfUp = getPerfUpgradeMultipliers();

      // Nitro logic (scaled by Nitro / Turbo Kit upgrade: faster regen + longer boost duration!)
      const wantsNitro = keys.nitro && car.speed > 25 && car.gear >= 1 && car.nitro > 2 && !keys.s;
      car.nitroActive = wantsNitro;
      if (car.nitroActive) {
        if (!car.wasNitroActive) {
          audio.playNitroIgnite();
          advanceMission('nitro_use', 1);
          car.shake = Math.max(car.shake, 0.22);
          if (gfState.nitroCooldown <= 0) {
            gfState.nitroCooldown = 11;
            gfState.shockTimer = 0.85;
            speakGf(CFG.GF_NITRO_REACT, 2300, false);
          }
        }
        car.nitro = Math.max(0, car.nitro - CFG.NITRO_DRAIN_PER_SEC * perfUp.nitroDrainMult * dt);
      } else {
        const fastBonus = car.speed > 110 ? 1.8 : 0.7;
        car.nitro = Math.min(CFG.NITRO_MAX, car.nitro + CFG.NITRO_PASSIVE_REGEN * perfUp.nitroRegenMult * fastBonus * dt);
      }
      car.wasNitroActive = car.nitroActive;

      car.throttle = (keys.w || car.nitroActive) ? 1 : 0;
      if (popBangCooldown > 0) popBangCooldown = Math.max(0, popBangCooldown - dt);
      if (prevThrottleKey && !keys.w && !car.nitroActive && car.rpm > 4700 && car.speed > 75) {
        triggerPopBangEffect(2);
      }
      prevThrottleKey = !!keys.w;
      if (car.shiftClutch > 0) car.shiftClutch = Math.max(0, car.shiftClutch - dt);

      const cSpdMult = (activeCarDef ? activeCarDef.speedMult : 1.0) * perfUp.speedMult;
      const cAccMult = (activeCarDef ? activeCarDef.accelMult : 1.0) * perfUp.accelMult;
      const cNitMult = (activeCarDef ? activeCarDef.nitroMult : 1.0) * perfUp.speedMult;
      const cStrMult = (activeCarDef ? activeCarDef.steerMult : 1.0) * perfUp.steerMult;
      // Wet E-90 night rain extends braking distance slightly (+18% -> 0.82x decel) for authentic wet-asphalt feel
      const wetBrakeFactor = (weatherMode === 'storm' || car.highwayRainActive) ? 0.82 : 1.0;
      const brakeDecel = (CFG.BRAKE_DECEL || 88) * perfUp.brakeMult * wetBrakeFactor;
      const isBraking = !!(keys.s && !keys.w && !car.nitroActive && car.speed > 1.5);

      if (keys.w || car.nitroActive) {
        if (car.gear === -1 && car.speed < 2) {
          car.gear = 1;
          triggerShiftAnim(1);
          audio.onGearShift(1, true, car.rpm);
        }
        const gInfo = CFG.GEARS[car.gear] || CFG.GEARS[1];
        const gearMax = gInfo.max * cSpdMult;
        const maxAllowed = gearMax + (car.nitroActive ? CFG.NITRO_SPEED_BONUS * cNitMult : 0);
        const accelMult = (car.nitroActive ? CFG.NITRO_ACCEL_MULT : 1.0) * cAccMult;
        const accelPower = (car.shiftClutch > 0 ? gInfo.accel * 0.3 : gInfo.accel) * accelMult;
        if (car.speed < maxAllowed) {
          car.speed = Math.min(maxAllowed, car.speed + accelPower * grip * dt);
        } else if (!car.nitroActive && car.speed > gearMax) {
          car.speed = M.expDamp(car.speed, gearMax, 1.35, dt);
        }
      } else if (keys.s) {
        if (car.speed > 1.5) car.speed = Math.max(0, car.speed - brakeDecel * grip * dt);
        else { car.gear = -1; car.speed = Math.max(-28, car.speed - 22 * dt); }
      } else {
        if (car.speed > 0) car.speed = Math.max(0, car.speed - (7 + car.speed * 0.085) * dt);
        else if (car.speed < 0) car.speed = Math.min(0, car.speed + 16 * dt);
      }

      // Automatic 6-Speed Shifting — synchronized directly with Web Audio synthetic engine + Stage 3 Blow-Off + Pop-Bang
      if (!manualMode && car.gear >= 1) {
        const gInfo = CFG.GEARS[car.gear] || CFG.GEARS[1];
        if (car.speed >= (gInfo.max * cSpdMult) - 1 && car.gear < 6 && (keys.w || car.nitroActive)) {
          car.gear++;
          car.shiftClutch = 0.20;
          triggerShiftAnim(car.gear);
          audio.onGearShift(car.gear, true, car.rpm);
        } else if (car.speed < (gInfo.min * cSpdMult) && car.gear > 1) {
          car.gear--;
          triggerShiftAnim(car.gear);
          audio.onGearShift(car.gear, false, car.rpm);
          if (car.speed > 55) triggerPopBangEffect(3);
        }
      }

      // Dynamic Upgrade-Scaled RPM Calculation (keeps audio & tachometer clean at all 0..3 top-speed tiers & during braking)
      if (car.gear >= 1) {
        const gInfo = CFG.GEARS[car.gear] || CFG.GEARS[1];
        const gMin = gInfo.min * cSpdMult;
        const gMax = gInfo.max * cSpdMult;
        const span = Math.max(1, gMax - gMin);
        const ratio = M.clamp((car.speed - gMin) / span, 0, 1.12);
        const targetRpm = car.shiftClutch > 0 ? 3100 : (920 + ratio * 5450 + (car.throttle ? 260 : 0) + (car.nitroActive ? 350 : 0));
        car.rpm = M.expDamp(car.rpm, targetRpm, isBraking ? 13.5 : 11, dt);
      } else {
        const revRpm = 950 + Math.abs(car.speed) * 110;
        car.rpm = M.expDamp(car.rpm, revRpm, 10, dt);
      }

      car.accelForce = (car.speed - car.prevSpeed) / dt;

      // Speed-sensitive steering + Handling Coilover sharpness + Stage 2/3 high-speed skill risk-reward
      const steerTarget = (keys.a ? -1 : 0) + (keys.d ? 1 : 0);
      const steerSnappiness = 11.5 * (1 + (perfUp.handlingLevel || 0) * 0.12);
      car.steer = M.expDamp(car.steer, steerTarget, steerSnappiness, dt);
      const steerFactor = M.clamp(Math.abs(car.speed) / 20, 0, 1);
      const highSpeedBoost = 1 + M.clamp((car.speed - 90) / 180, 0, 0.32);
      // STG 2 & STG 3 demand sharper precision at extreme speeds (185+ / 200+ km/h)
      const stageSkillMult = (perfUp.stageNum >= 3 && car.speed > 200)
        ? 1.14
        : ((perfUp.stageNum === 2 && car.speed > 185) ? 1.08 : 1.0);
      if (perfUp.stageNum >= 3 && car.speed > 225) {
        car.shake = Math.max(car.shake, 0.032);
      }
      car.x += car.steer * steerFactor * (7.9 * grip * highSpeedBoost * cStrMult * stageSkillMult) * dt;

      // Symmetric Fair Curb Physics
      const curbLim = CFG.CURB_LIMIT_X;
      if (car.x < -curbLim || car.x > curbLim) {
        const side = car.x < 0 ? -1 : 1;
        car.x = side * curbLim;
        if (Math.abs(car.speed) > 15) {
          car.speed = M.expDecay(car.speed, 1.85, dt);
          car.shake = Math.max(car.shake, 0.24);
          car.hitFlash = Math.max(car.hitFlash, 0.22);
          audio.playCurbScrape();
          tesbihPhys.angVel -= side * 14 * dt;
          if (car.curbSparkTimer <= 0) {
            car.curbSparkTimer = 0.14;
            fx.spawnSparks(side, 7, false);
          }
        }
      }

      const hardBrake = keys.s && car.speed > 70;
      const hardSwerve = Math.abs(car.steer) > 0.72 && car.speed > 105;
      const screech = hardBrake ? 0.85 : (hardSwerve ? M.clamp((car.speed - 100) / 120, 0, 0.65) : 0);

      // Distance, Score, Wrong-Way Risk Bonus, Anti-Camping Police Trigger, Missions & Difficulty
      const moveZ = (car.speed / 3.6) * dt;
      if (wrongWayState.warnCooldown > 0) wrongWayState.warnCooldown = Math.max(0, wrongWayState.warnCooldown - dt);
      if (wrongWayState.campAlertCooldown > 0) wrongWayState.campAlertCooldown = Math.max(0, wrongWayState.campAlertCooldown - dt);
      wrongWayState.campDuration = (traffic && traffic.director) ? (traffic.director.wrongWayDuration || 0) : 0;

      if (car.speed > 0) {
        const kmStep = (car.speed / 3600) * dt;
        car.odo += kmStep;
        car.trip += kmStep;
        if (car.speed > run.maxSpeed) run.maxSpeed = car.speed;

        // Wrong-Way Risk Bonus (continuous multiplier & nitro — NEVER cut off; police NEVER triggered by wrong-way!)
        if (car.x < -0.55 && car.speed > 65) {
          wrongWayState.active = true;
          wrongWayState.dist += moveZ;
          wrongWayState.time += dt;
          wrongWayState.rewardPaused = false;
          wrongWayState.mult = M.clamp(2.0 + wrongWayState.dist / 350, 2.0, 3.5);
          car.nitro = Math.min(CFG.NITRO_MAX, car.nitro + dt * 4.5);
          advanceMission('wrong_way', moveZ);
          if (wrongWayState.dist > 130 && wrongWayState.warnCooldown <= 0) {
            wrongWayState.warnCooldown = 16;
            speakGf(CFG.GF_WRONGWAY_REACT, 2300, false);
          }
          if (wrongWayState.dist >= 500) checkUnlockBadge('ters_serit_delisi');
        } else if (wrongWayState.active) {
          if (wrongWayState.dist >= 70) {
            const wwBonus = Math.round(wrongWayState.dist * 1.45);
            const wwCash = Math.max(10, Math.round(wrongWayState.dist * 0.14));
            const label = wrongWayState.dist >= 140 ? 'TERS ŞERİT BONUSU' : 'TERS ŞERİT SOLLAMA';
            run.score += wwBonus;
            if (!run.testMode && !onlineRun.active) store.addCash(wwCash);
            fx.spawnNearMissPopup(`+${wwBonus}`, `⚡ ${label} (${Math.floor(wrongWayState.dist)}m) • +${wwCash} ₺`, -1, true);
          }
          wrongWayState.active = false;
          wrongWayState.dist = 0;
          wrongWayState.time = 0;
          wrongWayState.mult = 2.0;
          wrongWayState.rewardPaused = false;
        }

        // Upper warning when oncoming anti-camping traffic pressure ramps up (>5s), with ZERO police trigger
        wrongWayState.wantedRatio = 0;
        if (wrongWayState.campDuration > 5.0 && car.x < -0.55 && car.speed > 35) {
          if (wrongWayState.campAlertCooldown <= 0) {
            wrongWayState.campAlertCooldown = 3.6;
            ui.showToast('⚠️ TERS ŞERİT! Karşı trafik yoğunlaşıyor', 2100);
          }
        }

        // Street Mission tracking: clean distance without crash
        advanceMission('clean_dist', moveZ);
        if (car.speed >= 200) checkUnlockBadge('roket_200');

        const oncomingMult = wrongWayState.active ? wrongWayState.mult : (car.x < -0.5 ? 1.85 : 1.0);
        const speedBonus = car.speed > 120 ? 1.4 : 1.0;
        const nitroMult = car.nitroActive ? 1.5 : 1.0;
        const vibeMult = 1 + (run.vibeMultBonus || 0);
        run.score += moveZ * 0.85 * oncomingMult * speedBonus * nitroMult * vibeMult;
        if (run.score >= 30000) checkUnlockBadge('aksaray_krali');

        // 1.000.000 & 2.000.000 Endgame Phase Triggers (Single Player only — disabled during Online races)
        if (!onlineRun.active && run.score >= 1000000 && run.highwayPhase < 1) {
          run.highwayPhase = 1;
          traffic.setEndgamePhase(1);
          world.setHighwayPhase(true, false, playerCar, envMaps, traffic);
          ui.showToast('🌧️ E-90 GECE YAĞMURU • DİKKAT: KAYGAN ZEMİN', 3400);
        }
        if (!onlineRun.active && run.score >= 2000000 && run.highwayPhase < 2) {
          run.highwayPhase = 2;
          traffic.setEndgamePhase(2);
          ui.showToast('⚡ 2.000.000 PUAN! E-90 USTA FAZI AKTİF!', 2800);
        }
        // Queue a 2.5 KM "Cadde Kapışması" rival duel at every 1M milestone (Single Player only)
        if (!onlineRun.active && run.score >= run.nextDuelScore) {
          run.duelPending = true;
          while (run.score >= run.nextDuelScore) run.nextDuelScore += 1000000;
        }
      }
      car.highwayRainActive = !!world.highwayRainActive;
      car.highwayNightActive = world.highwayMix >= 0.42;

      // Launch queued Rival Duel once police chase is clear & highway atmosphere is underway
      if (!onlineRun.active && run.duelPending && !traffic.police.active && !traffic.duel.active && world.highwayMix >= 0.35) {
        if (traffic.startRivalDuel(car.x, car.speed)) {
          run.duelPending = false;
        }
      }

      if (run.comboTimer > 0) {
        run.comboTimer = Math.max(0, run.comboTimer - dt);
        if (run.comboTimer <= 0) run.combo = 0;
      }

      // Online mode uses strictly deterministic distance-based difficulty so all rooms spawn identical traffic waves
      run.difficulty = onlineRun.active
        ? M.clamp(1 + Math.floor(car.trip / 0.55), 1, 8)
        : M.clamp(1 + Math.floor(car.trip / 0.55 + run.score / 1800), 1, 10);

      const worldEvents = world.update(dt, nowSec, car.x, moveZ, audio, true);
      const tEvents = traffic.update(dt, nowSec, car, run.difficulty, true);

      // Update 3-car Online Opponent Egea Pool (Zero-GC interpolation + NO player-to-player collision!)
      if (onlineRun.active) {
        if (opponentPool) opponentPool.update(dt, nowSec, car.trip * 1000);
        if (!onlineRun.finished && car.trip >= onlineRun.distanceKm) {
          onlineRun.finished = true;
          onlineRun.finishTimeSec = Math.max(0.1, (performance.now() - onlineRun.startTimeMs) / 1000);
          audio.playRewardChime(true);
          ui.showToast(`🏁 BİTİŞ ÇİZGİSİNİ GEÇTİN! Süre: ${onlineRun.finishTimeSec.toFixed(2)} sn`, 3800);
          sendOnlinePlayerState(isBraking, true);
        } else {
          onlineRun.sendAccum += dt;
          sendOnlinePlayerState(isBraking, false);
        }
        updateOnlineRaceProgress(performance.now());
      }

      // 1M+ Undercover Police Trap Trigger (Single Player only)
      if (!onlineRun.active && tEvents && tEvents.undercoverTriggered) {
        audio.playRadarFlash();
        audio.playHorn(440, 560, 0.20, 0.16);
        gfState.shockTimer = 1.1;
        speakGf('Eyvah aşkım o siyah araba sivil polismiş, çakarları yaktı! 🚨', 2500, true);
        if (traffic.police) traffic.police.cooldown = 0;
        if (!traffic.police.active) {
          triggerPoliceChase('🚨 SİVİL EKİBE YAKALANDIN!');
        } else {
          ui.showToast('🚨 SİVİL EKİBE YAKALANDIN!', 2800);
        }
      }

      // EDS Speed Radar Detection & Police Chase Trigger (Single Player only)
      if (!onlineRun.active && worldEvents && worldEvents.edsPassed) {
        const spdInt = Math.round(Math.abs(car.speed));
        const limit = CFG.EDS_SPEED_LIMIT || 115;
        if (spdInt > limit) {
          worldEvents.edsPassed.flashTimer = 0.28;
          fx.triggerRadarFlash();
          audio.playRadarFlash();
          if (!run.testMode) store.set('totalRadarsTriggered', (store.get('totalRadarsTriggered') || 0) + 1);
          fx.spawnNearMissPopup('📸 EDS RADAR!', `${spdInt} km/h (Limit ${limit})`, 0, true);
          gfState.shockTimer = 1.05;
          speakGf(CFG.GF_RADAR_REACT, 2400, true);
          if (spdInt >= 160) checkUnlockBadge('radar_avcisi');
          // Risk-Reward Police Tolerance: tighter on STG 2 (+10) and STG 3 (+5) vs STOK/STG 1 (+15)
          const edsPoliceTol = perfUp.stageNum >= 3 ? 5 : (perfUp.stageNum === 2 ? 10 : 15);
          if (!traffic.police.active && traffic.police.cooldown <= 0 && spdInt >= limit + edsPoliceTol) {
            triggerPoliceChase(`🚨 EDS RADAR (${spdInt} km/h)! Trafik Polisi peşine düştü!`);
          }
        }
      }

      // Police Chase Update (Single Player only)
      const polRes = onlineRun.active ? _polEmptyRes : traffic.updatePolice(dt, nowSec, car, true);
      if (polRes.heliJustDeployed) {
        ui.showToast('🚁 POLİS HELİKOPTERİ HAVALANDI! PROJEKTÖRDEN KAÇ!', 3200);
        speakGf('Aşkım tepemizde polis helikopteri var! Işıktan çık hemen! 🚁😱', 2600, true);
      }
      if (polRes.escaped) {
        run.score += 1800;
        if (!run.testMode) {
          store.addCash(380);
          store.set('totalPoliceEscapes', (store.get('totalPoliceEscapes') || 0) + 1);
        }
        audio.playRewardChime(false);
        fx.spawnNearMissPopup('+1800', '🚨 POLİS ATLATILDI! • +380 ₺', 0, true);
        ui.showToast('🚨 Trafik Polisini atlattın! +1.800 Puan, +380 ₺', 2800);
        speakGf(CFG.GF_POLICE_ESCAPE, 2500, true);
        advanceMission('police_escape', 1);
        checkUnlockBadge('polis_atlatan');
      } else if (polRes.caught) {
        if (!run.testMode) store.spendCash(150);
        ui.showToast(
          polRes.caughtByHeli
            ? '🚁 Helikopter projektöründe yakalandın! Ceza: -150 ₺'
            : '🚨 Trafik Polisi yakaladı! Hız cezası: -150 ₺',
          2800
        );
      }

      // 1M+ "Cadde Kapışması" 2.5 KM Rival Duel Update (Single Player only)
      const upgradedTopKmh = (CFG.GEARS[6] ? CFG.GEARS[6].max : 235) * cSpdMult;
      const duelRes = onlineRun.active
        ? _duelEmptyRes
        : traffic.updateRivalDuel(dt, nowSec, car, upgradedTopKmh, true);
      if (duelRes.challengeStarted) {
        audio.playHighBeamClick();
        audio.playHorn(385, 480, 0.22, 0.19);
        scheduleSafe(() => { if (gameState === 'playing') audio.playHorn(385, 480, 0.24, 0.20); }, 260);
        ui.showToast(`🏁 CADDEDE KAPIŞMA BAŞLADI! • ${duelRes.rivalName} (2.5 KM)`, 3000);
        speakGf(`Aşkım yanımızdaki ${duelRes.rivalName} dörtlü yaktı, kapışmaya çağırıyor! 🔥`, 2600, true);
      } else if (duelRes.raceStarted) {
        audio.playHighBeamClick();
      } else if (duelRes.won) {
        if (!run.testMode) {
          store.addCash(1500);
          ui.syncEconomySummary(store);
        }
        run.duelWinMultTimer = 10.0;
        syncActionBuffBonus();
        audio.playRewardChime(true);
        fx.spawnNearMissPopup('🏆 +1.500 ₺', `${duelRes.rivalName} GEÇİLDİ • 10 sn +1.0x!`, 0, true);
        ui.showToast(`🏆 KAPIŞMAYI KAZANDIN! +1.500 ₺ • 10 sn +1.0x ÇARPAN!`, 3400);
        speakGf('Helal olsun aşkım! Egea ile tozunu attırdın! 🏆🔥', 2600, true);
      } else if (duelRes.lost) {
        audio.playHorn(310, 390, 0.28, 0.16);
        ui.showToast(`💨 ${duelRes.rivalName} öne geçti — sürüşe devam!`, 2700);
      }

      // Near-Misses
      for (let i = 0; i < tEvents.nearMisses.length; i++) {
        const nm = tEvents.nearMisses[i];
        run.nearMisses++;
        run.combo = Math.min(CFG.MAX_COMBO, run.combo + 1);
        run.comboTimer = CFG.COMBO_TIMEOUT;
        if (run.combo > run.maxCombo) run.maxCombo = run.combo;
        if (car.speed >= 140) advanceMission('fast_near_miss', 1);
        if (run.combo >= 5) checkUnlockBadge('jilet_makasci');
        // Risk-Reward Police Combo Trigger: STG 2 (x5 @ 150+) & STG 3 (x4 @ 145+) vs STOK/STG 1 (x6 @ 155+)
        const polComboMin = perfUp.stageNum >= 3 ? 4 : (perfUp.stageNum === 2 ? 5 : 6);
        const polSpdMin = perfUp.stageNum >= 3 ? 145 : (perfUp.stageNum === 2 ? 150 : 155);
        if (run.combo >= polComboMin && car.speed > polSpdMin && !onlineRun.active && !traffic.police.active && traffic.police.cooldown <= 0) {
          triggerPoliceChase('🚨 Çılgın makas serisi! Trafik Polisi peşine takıldı!');
        }

        let basePts = nm.isUltra ? 240 : 130;
        if (nm.isOncoming) basePts += 110;
        if (nm.isTruck) basePts += 90;
        const effectiveCombo = run.combo + (run.vibeMultBonus || 0);
        const gained = Math.round(basePts * effectiveCombo);
        run.score += gained;

        const baseNitroGain = nm.isUltra ? CFG.NITRO_ULTRA_MISS_GAIN : CFG.NITRO_NEAR_MISS_GAIN;
        const nitroGain = Math.round(baseNitroGain * perfUp.nitroRegenMult);
        car.nitro = Math.min(CFG.NITRO_MAX, car.nitro + nitroGain);
        audio.playNearMiss(run.combo, nm.isUltra, nm.isOncoming);

        const tag = nm.isOncoming ? 'TERS ŞERİT MAKAS!' : (nm.isTruck ? 'TIR SOLLAMA!' : (nm.isUltra ? 'JİLET MAKAS!' : 'YAKIN GEÇİŞ!'));
        fx.spawnNearMissPopup(`+${gained}`, `${tag} • x${run.combo} • ⚡+${nitroGain}% NITRO`, nm.side, nm.isUltra || nm.isOncoming);

        if (run.combo >= 3 && Math.random() < 0.55) {
          speakGf(CFG.GF_NEARMISS_REACT, 2100, false);
        }
      }

      // Collision
      if (tEvents.collision) {
        const col = tEvents.collision;
        const policeActiveAtCrash = !!(traffic.police && traffic.police.active);
        hitStopTimer = CFG.HITSTOP_DURATION;
        car.x = M.clamp(car.x + col.pushDir * 1.15, -curbLim, curbLim);
        car.speed *= col.isHeadOn ? 0.28 : 0.46;
        car.shake = 1.0;
        car.hitFlash = 1.0;
        car.invulnTimer = CFG.INVULN_DURATION;
        tesbihPhys.angVel += col.pushDir * 12;

        run.combo = 0;
        run.comboTimer = 0;
        resetCleanDistMission();

        audio.playCrash(col.isHeadOn ? 1.0 : 0.85);
        audio.playHorn(330, 415, 0.35, 0.2);
        fx.spawnSparks(-col.pushDir, 36, true);
        gfState.shockTimer = 1.4;
        speakGf(col.isHeadOn ? CFG.GF_CRASH_HEADON_LINES : CFG.GF_CRASH_LINES, 2300, true);

        // Online race: non-lethal 1.5s slowdown & invulnerability blink — keep racing!
        if (onlineRun.active) {
          car.speed = Math.max(22, car.speed);
          car.invulnTimer = 1.5;
          onlineRun.crashTimer = 1.5;
          ui.showToast('💥 Kaza! 1.5 sn toparlanma — yarış devam ediyor!', 1800);
          sendOnlinePlayerState(isBraking, true);
        } else if (policeActiveAtCrash) {
          // During an active police chase, 1 single crash immediately results in police arrest (Game Over)
          run.hp = 0;
          ui.showToast('🚨 Kaza yaptın — Trafik Polisi seni yakaladı!', 2600);
          triggerGameOver({ bustedByPolice: true });
        } else if (run.mode === 'overtake') {
          const dmg = (col.isHeadOn && col.relSpeed > 155) ? 2 : 1;
          run.hp = Math.max(0, run.hp - dmg);
          if (run.hp <= 0) triggerGameOver();
        }
      }

      // Steering wheel & Horn slam
      car.wheelRot = M.expDamp(car.wheelRot, -car.steer * 1.15, 12, dt);

      if (hornState.reactCooldown > 0) hornState.reactCooldown = Math.max(0, hornState.reactCooldown - dt);
      if (hornState.releaseTimer > 0) hornState.releaseTimer = Math.max(0, hornState.releaseTimer - dt);

      if (hornState.active) {
        hornState.phase = Math.min(1, hornState.phase + dt * 4.4);
        if (hornState.phase >= 0.22 && !hornState.impacted) {
          hornState.impacted = true;
          audio.playHornSlamThud();
          audio.startCarHorn();
          hornState.padDepth = 0.022;
          hornState.wheelRecoil = 0.022;
          hornState.camRecoil = 0.032;
          car.shake = Math.max(car.shake, 0.28);
          tesbihPhys.angVel += (Math.random() > 0.5 ? 1 : -1) * 7.2;
          fx.spawnHornWaves(3);

          for (let i = 0; i < traffic.pool.length; i++) {
            const tc = traffic.pool[i];
            if (tc.active && tc.z < 2 && tc.z > -32 && Math.abs(tc.x - car.x) < 4.5 && tc.honkCooldown <= 0) {
              tc.honkCooldown = 3.2;
              scheduleSafe(() => { if (gameState === 'playing') audio.playHorn(325, 398, 0.26, 0.14); }, 320);
              break;
            }
          }
          if (hornState.reactCooldown <= 0) {
            hornState.reactCooldown = 5.5;
            gfState.shockTimer = 0.95;
            speakGf(CFG.GF_HORN_REACT, 2100, true);
          }
        }
        if (hornState.impacted) {
          hornState.minHoldTimer = Math.max(0, hornState.minHoldTimer - dt);
          const pressTremor = Math.sin(nowSec * 68) * 0.0022;
          hornState.padDepth = M.expDamp(hornState.padDepth, 0.019 + pressTremor, 30, dt);
          if (hornState.held && Math.random() < (1 - Math.exp(-4.5 * dt))) fx.spawnHornWaves(1);
          if (!hornState.held && hornState.minHoldTimer <= 0) {
            hornState.active = false;
            hornState.releaseTimer = 0.20;
            audio.stopCarHorn();
          }
        }
      } else {
        hornState.padDepth = M.expDamp(hornState.padDepth, 0, 22, dt);
      }

      hornState.wheelRecoil = M.expDamp(hornState.wheelRecoil, 0, 18, dt);
      hornState.camRecoil = M.expDamp(hornState.camRecoil, 0, 16, dt);

      if (shiftAnim.timer > 0) {
        shiftAnim.timer = Math.max(0, shiftAnim.timer - dt);
        const t = 1 - (shiftAnim.timer / shiftAnim.duration);
        const ease = M.easeInOut(t);
        shiftAnim.curX = M.lerp(shiftAnim.fromX, shiftAnim.toX, ease);
        shiftAnim.curZ = M.lerp(shiftAnim.fromZ, shiftAnim.toZ, ease);
      }

      // Tesbih pendulum physics
      const latForce = -car.steer * Math.min(1, Math.abs(car.speed) / 40) * 9.5;
      tesbihPhys.angVel += (latForce - tesbihPhys.angle * 28) * dt;
      tesbihPhys.angVel *= Math.pow(0.14, dt);
      tesbihPhys.angle = M.clamp(tesbihPhys.angle + tesbihPhys.angVel * dt, -0.85, 0.85);

      tesbihPhys.pitchVel += (M.clamp(car.accelForce, -140, 140) * 0.12 - tesbihPhys.pitch * 26) * dt;
      tesbihPhys.pitchVel *= Math.pow(0.16, dt);
      tesbihPhys.pitch = M.clamp(tesbihPhys.pitch + tesbihPhys.pitchVel * dt, -0.55, 0.55);

      updateCassetteLogic(dt);

      // Emote & Living Passenger Dialogue Timers
      if (gfState.greetTimer > 0) gfState.greetTimer = Math.max(0, gfState.greetTimer - dt);
      if (gfState.lookTimer > 0) gfState.lookTimer = Math.max(0, gfState.lookTimer - dt);
      if (gfState.shockTimer > 0) gfState.shockTimer = Math.max(0, gfState.shockTimer - dt);
      if (gfState.complimentTimer > 0) gfState.complimentTimer = Math.max(0, gfState.complimentTimer - dt);
      if (gfState.chatCooldown > 0) gfState.chatCooldown = Math.max(0, gfState.chatCooldown - dt);
      if (gfState.stareCooldown > 0) gfState.stareCooldown = Math.max(0, gfState.stareCooldown - dt);
      if (gfState.nitroCooldown > 0) gfState.nitroCooldown = Math.max(0, gfState.nitroCooldown - dt);
      if (gfState.highSpeedCooldown > 0) gfState.highSpeedCooldown = Math.max(0, gfState.highSpeedCooldown - dt);
      if (gfState.smokeCooldown > 0) gfState.smokeCooldown = Math.max(0, gfState.smokeCooldown - dt);
      if (gfState.drinkCooldown > 0) gfState.drinkCooldown = Math.max(0, gfState.drinkCooldown - dt);
      if (gfState.highBeamCooldown > 0) gfState.highBeamCooldown = Math.max(0, gfState.highBeamCooldown - dt);
      if (gfState.musicCooldown > 0) gfState.musicCooldown = Math.max(0, gfState.musicCooldown - dt);

      // Context-aware living passenger reactions (staring at her, high speed > 165, spontaneous Aksaray cruising chat)
      if (camViewMode !== 'chase') {
        if (lookState.yaw < -0.52 && !complimentState.camActive) {
          gfState.stareTimer += dt;
          if (gfState.stareTimer > 1.5 && gfState.stareCooldown <= 0) {
            gfState.stareTimer = 0;
            gfState.stareCooldown = 16;
            if (speakGf(CFG.GF_LOOK_AT_ME_LINES, 2500, false)) fx.spawnHearts();
          }
        } else {
          gfState.stareTimer = Math.max(0, gfState.stareTimer - dt * 2);
        }
      }
      if (car.speed > 165 && gfState.highSpeedCooldown <= 0) {
        gfState.highSpeedCooldown = 24;
        speakGf(CFG.GF_HIGH_SPEED_REACT, 2400, false);
      }
      gfState.ambientTimer -= dt;
      if (gfState.ambientTimer <= 0) {
        if (car.speed > 12 && gfState.chatCooldown <= 0) {
          speakGf(CFG.GF_AMBIENT_CHAT, 2800, false);
        } else {
          gfState.ambientTimer = 8 + Math.random() * 6;
        }
      }

      if (rageState.timer > 0) {
        rageState.timer = Math.max(0, rageState.timer - dt);
        rageState.leanAmount = M.expDamp(rageState.leanAmount, 1, 11, dt);
      } else {
        rageState.leanAmount = M.expDamp(rageState.leanAmount, 0, 10, dt);
      }

      car.shake = Math.max(0, car.shake - dt * 1.9);
      car.hitFlash = Math.max(0, car.hitFlash - dt * 2.3);
      const targetPitch = M.clamp(car.accelForce * 0.00045, -0.028, 0.028);
      car.pitchOffset = M.expDamp(car.pitchOffset, targetPitch, 7, dt);

      _animStateBuf.weatherMode = weatherMode;
      _animStateBuf.lookYaw = lookState.yaw;
      playerCar.updateAnimations(dt, nowSec, _animStateBuf);
      updateCamera(dt, nowSec);

      // Staggered GPU & 2D Canvas refreshes (max 1 heavy WebGL texImage2D upload per frame -> zero PC micro-stutter!)
      const lightCadence = graphicsQuality === 'low' || (graphicsQuality === 'auto' && dynRes.appliedDpr <= (isMobileDevice ? 1.25 : 1.0));
      const clusterInterval = lightCadence ? 0.095 : (isMobileDevice ? 0.075 : 0.068);
      const radioInterval = lightCadence ? 0.16 : (isMobileDevice ? 0.13 : 0.115);
      const mirrorInterval = lightCadence ? 0.12 : (isMobileDevice ? 0.095 : 0.088);
      const minimapInterval = lightCadence ? 0.085 : (isMobileDevice ? 0.068 : 0.062);

      const polState = traffic.getPoliceState();
      let didTextureUpload = false;

      clusterRefreshAccum += dt;
      if (clusterRefreshAccum >= clusterInterval) {
        if (camViewMode !== 'chase' && lookState.yaw > -0.58 && lookState.yaw < 0.65) {
          playerCar.updateCluster(nowSec, car, weatherMode, manualMode, acState.level, tapeState);
          didTextureUpload = true;
        }
        clusterRefreshAccum = 0;
      }

      radioRefreshAccum += dt;
      if (!didTextureUpload && radioRefreshAccum >= radioInterval) {
        const spotifyCovers = !!(spotify && spotify.isVisibleOnScreen());
        if (camViewMode !== 'chase' && !spotifyCovers && lookState.yaw > -1.25 && lookState.yaw < 0.85) {
          playerCar.drawRadioScreen(nowSec, radioRefreshAccum, tapeState, htmlAudio, audio);
          didTextureUpload = true;
        }
        radioRefreshAccum = 0;
      }

      mirrorRefreshAccum += dt;
      if (!didTextureUpload && mirrorRefreshAccum >= mirrorInterval) {
        if (camViewMode !== 'chase' && lookState.yaw > -0.75 && lookState.yaw < 1.15) {
          playerCar.updateMirror(car.x, car.highwayNightActive ? 'night' : weatherMode, traffic.pool, polState);
          didTextureUpload = true;
        }
        mirrorRefreshAccum = 0;
      }

      minimapRefreshAccum += dt;
      if (minimapRefreshAccum >= minimapInterval) {
        if (!ui.minimapCollapsed) {
          minimap.render(car, traffic.pool, nowSec, (onlineRun.active && opponentPool) ? opponentPool.getActiveSlots() : null);
        }
        minimapRefreshAccum = 0;
      }

      // Update gear- & RPM-responsive warm lowpass Web Audio synthetic engine + Police Siren + 2M+ Helicopter Rotor
      audio.updateEngine(car.rpm, Math.abs(car.speed), car.throttle, car.gear, acState.level, car.nitroActive, screech, upgradedTopKmh);
      audio.updatePoliceSiren(polState.active, polState.proximity, nowSec);
      audio.updateHeliRotor(polState.heliAlpha > 0.01, polState.heliAlpha, polState.heliInBeam, nowSec);
      _hudExtraBuf.cash = store.get('cash');
      _hudExtraBuf.policeState = polState;
      _hudExtraBuf.duelState = traffic.getDuelState();
      _hudExtraBuf.duelWinTimer = run.duelWinMultTimer;
      _hudExtraBuf.onlineHud = onlineHudState;
      ui.updateHud(run, car, store.get('highScore'), _hudExtraBuf);
    }

    function getComplimentGlanceWeight() {
      if (!complimentState.camActive) return 0;
      const t = complimentState.camElapsed;
      const tIn = complimentState.camIn;
      const tHoldEnd = tIn + complimentState.camHold;
      const tTotal = tHoldEnd + complimentState.camOut;
      if (t <= 0 || t >= tTotal) return 0;
      if (t < tIn) return M.easeInOut(t / tIn);
      if (t < tHoldEnd) return 1.0; // Exact 0.30s (300ms) hold looking at passenger!
      return 1.0 - M.easeInOut((t - tHoldEnd) / complimentState.camOut);
    }

    function updateCamera(dt, nowSec) {
      const roadVib = Math.sin(nowSec * 45) * Math.min(0.0045, Math.abs(car.speed) * 0.00003);
      const shakeX = (Math.random() - 0.5) * car.shake * 0.11;
      const shakeY = (Math.random() - 0.5) * car.shake * 0.11;
      const glanceW = getComplimentGlanceWeight();

      const speedFov = M.clamp((Math.abs(car.speed) - 80) * 0.055, 0, 8.5);
      const targetFov = (camViewMode === 'chase' ? 68 : 75) + speedFov + (car.nitroActive ? 8.5 : 0);
      chaseCam.fov = M.expDamp(chaseCam.fov, targetFov, 7, dt);
      if (Math.abs(camera.fov - chaseCam.fov) > 0.12) {
        camera.fov = chaseCam.fov;
        camera.updateProjectionMatrix();
      }

      if (camViewMode === 'chase') {
        chaseCam.x = M.expDamp(chaseCam.x, car.x, 7.5, dt);
        const speedPull = M.clamp(Math.abs(car.speed) * 0.0045, 0, 0.9) + (car.nitroActive ? 0.55 : 0);
        camera.position.set(
          chaseCam.x + shakeX * 1.4,
          2.62 + roadVib + shakeY * 1.4,
          6.25 + speedPull
        );
        camera.rotation.y = isMobileDevice ? 0 : -(car.x - chaseCam.x) * 0.09;
        camera.rotation.x = -0.145 + car.pitchOffset * 0.35;
        camera.rotation.z = isMobileDevice ? 0 : -car.steer * 0.028;
      } else if (isMobileDevice) {
        // Mobile & Tablet: general camera stays strictly locked forward — ONLY the combined Compliment+Caress triggers a smooth 0.30s glance!
        lookState.targetYaw = 0;
        lookState.targetPitch = 0;
        lookState.mouseNormX = 0;
        lookState.mouseNormY = 0;
        const glanceYaw = -0.82 * glanceW;
        const glancePitch = -0.10 * glanceW;
        lookState.yaw = glanceYaw;
        lookState.pitch = glancePitch;

        const baseCamY = camViewMode === 'high' ? 1.44 : 1.32;
        const baseCamZ = camViewMode === 'high' ? 0.30 : 0.275;
        const baseCamPitch = camViewMode === 'high' ? -0.19 : -0.175;
        const driverOffsetX = CFG.COCKPIT_SHIFT_X - 0.02;

        camera.position.set(
          car.x + driverOffsetX + shakeX,
          baseCamY + roadVib + shakeY,
          baseCamZ
        );
        camera.rotation.y = glanceYaw;
        camera.rotation.x = M.clamp(baseCamPitch + glancePitch + drinkState.headTilt + car.pitchOffset * 0.45, -0.42, 0.22);
        camera.rotation.z = 0;
      } else {
        if (gfState.lookTimer > 0) {
          lookState.targetYaw = -0.95; lookState.targetPitch = -0.05;
        } else if (rageState.timer > 0) {
          lookState.targetYaw = 0.32; lookState.targetPitch = -0.04;
        } else if (tapeState.lookTimer > 0) {
          lookState.targetYaw = -0.42; lookState.targetPitch = -0.30;
        } else if (mouseLookEnabled) {
          // Natural full-cabin head turn: right shoulder sweeps smoothly back to -148° (rear seats & rear window!), left up to +125°
          const mx = lookState.mouseNormX;
          lookState.targetYaw = mx >= 0 ? (-mx * 2.58) : (-mx * 2.18);
          lookState.targetPitch = M.clamp(-lookState.mouseNormY * 0.24, -0.24, 0.20);
        } else {
          lookState.targetYaw = 0; lookState.targetPitch = 0;
        }

        lookState.yaw = M.expDamp(lookState.yaw, lookState.targetYaw, 10, dt);
        lookState.pitch = M.expDamp(lookState.pitch, lookState.targetPitch, 10, dt);

        // Blend desktop camera cleanly into the 0.30s passenger glance & back without altering mouse-look state
        const finalYaw = glanceW > 0 ? M.lerp(lookState.yaw, -0.82, glanceW) : lookState.yaw;
        const finalPitch = glanceW > 0 ? M.lerp(lookState.pitch, -0.10, glanceW) : lookState.pitch;

        // Subtle natural driver shoulder lean inward toward center aisle when glancing over right shoulder into rear cabin (zero clipping!)
        const backLookFactor = M.clamp((-finalYaw - 1.20) / 1.35, 0, 1);
        const shoulderShiftX = backLookFactor * 0.14;
        const shoulderShiftZ = -backLookFactor * 0.05;

        const windBuffet = rageState.leanAmount * Math.sin(nowSec * 50) * 0.006;
        const baseCamY = camViewMode === 'high' ? 1.44 : 1.32;
        const baseCamZ = camViewMode === 'high' ? 0.30 : 0.275;
        const baseCamPitch = camViewMode === 'high' ? -0.19 : -0.175;

        const driverOffsetX = CFG.COCKPIT_SHIFT_X - 0.02;
        camera.position.set(
          car.x + driverOffsetX + shoulderShiftX - rageState.leanAmount * 0.42 + shakeX + windBuffet,
          baseCamY + roadVib + shakeY + rageState.leanAmount * 0.02 - hornState.camRecoil * 0.35,
          baseCamZ + shoulderShiftZ - rageState.leanAmount * 0.14 - hornState.camRecoil * 0.85
        );
        camera.rotation.y = finalYaw;
        // Level out downward dashboard pitch smoothly when looking back so rear seats & rear window sit naturally at eye level
        const rearLevelPitch = backLookFactor * 0.11;
        camera.rotation.x = M.clamp(baseCamPitch + rearLevelPitch + finalPitch + drinkState.headTilt + car.pitchOffset * 0.65 - hornState.camRecoil * 0.42, -0.42, 0.22);
        camera.rotation.z = -car.steer * 0.024 + rageState.leanAmount * 0.04;
      }
    }

    function updateMenuBackdrop(dt, nowSec) {
      const previewSpeed = 48;
      const moveZ = (previewSpeed / 3.6) * dt;
      world.update(dt, nowSec, car.x, moveZ, null, false);
      car.speed = previewSpeed;
      traffic.update(dt, nowSec, car, 1, false);
      _animStateBuf.weatherMode = weatherMode;
      _animStateBuf.lookYaw = lookState.yaw;
      playerCar.updateAnimations(dt, nowSec, _animStateBuf);
      updateCamera(dt, nowSec);
    }

    // ==================== 9. MAIN REQUESTANIMATIONFRAME LOOP ====================
    let lastTime = performance.now();
    function animate(now) {
      requestAnimationFrame(animate);
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = M.clamp(rawDt, 0.001, 0.05);
      const nowSec = now * 0.001;

      tickDynamicResolution(rawDt);

      if (gameState === 'playing') {
        if (hitStopTimer > 0) {
          hitStopTimer = Math.max(0, hitStopTimer - dt);
          updateCamera(dt * 0.15, nowSec);
          renderer.render(scene, camera);
          updateSpotifyScreen();
          _fxStateBuf.weatherMode = weatherMode;
          _fxStateBuf.lightningFlash = world.lightningFlash;
          _fxStateBuf.gameMode = run.mode;
          _fxStateBuf.hp = run.hp;
          _fxStateBuf.nowSec = nowSec;
          _fxStateBuf.isPlaying = true;
          _fxStateBuf.policeState = null;
          _fxStateBuf.wrongWayIntensity = 0;
          fx.render(dt * 0.35, _fxStateBuf);
          return;
        }
        updatePlayingPhysics(dt, nowSec);
      } else if (gameState === 'menu') {
        updateMenuBackdrop(dt, nowSec);
      } else if (gameState === 'podium') {
        car.speed = M.expDamp(car.speed, 45, 2.0, dt);
        const moveZ = (car.speed / 3.6) * dt;
        world.update(dt, nowSec, car.x, moveZ, null, false);
        traffic.update(dt, nowSec, car, run.difficulty, false);
        if (opponentPool) opponentPool.update(dt, nowSec, car.trip * 1000);
        updateCamera(dt, nowSec);
      } else if (gameState === 'gameover') {
        car.speed = M.expDecay(car.speed, 3.0, dt);
        car.shake = Math.max(0, car.shake - dt * 2.2);
        car.hitFlash = Math.max(0, car.hitFlash - dt * 1.4);
        const moveZ = (car.speed / 3.6) * dt;
        world.update(dt, nowSec, car.x, moveZ, null, false);
        traffic.update(dt, nowSec, car, run.difficulty, false);
        updateCamera(dt, nowSec);
      }

      renderer.render(scene, camera);
      updateSpotifyScreen();
      _fxStateBuf.weatherMode = (car.highwayRainActive && weatherMode !== 'storm') ? 'e90_rain' : weatherMode;
      _fxStateBuf.lightningFlash = world.lightningFlash;
      _fxStateBuf.gameMode = run.mode;
      _fxStateBuf.hp = run.hp;
      _fxStateBuf.nowSec = nowSec;
      _fxStateBuf.isPlaying = gameState === 'playing' || gameState === 'gameover';
      _fxStateBuf.policeState = traffic.getPoliceState();
      _fxStateBuf.wrongWayIntensity = wrongWayState.active ? M.clamp(0.45 + wrongWayState.dist / 450, 0.45, 1.0) : 0;
      fx.render(dt, _fxStateBuf);
    }
    requestAnimationFrame(animate);
  }

  window.addEventListener('load', () => {
    waitForThree()
      .then(() => {
        try {
          bootGame();
        } catch (err) {
          console.error('Cadde City bootGame error:', err);
        }
      })
      .catch(() => {
        document.body.innerHTML = '<div style="display:flex;height:100vh;align-items:center;justify-content:center;color:#fff;font-family:sans-serif;text-align:center;padding:20px;"><h2>Three.js yüklenemedi. Lütfen internet bağlantınızı kontrol edip sayfayı yenileyin.</h2></div>';
      });
  });
})(window.CaddeCity = window.CaddeCity || {});
