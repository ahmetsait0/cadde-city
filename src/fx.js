(function (CC) {
  'use strict';

  const M = CC.MathUtil;

  class FxOverlay {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.w = window.innerWidth;
      this.h = window.innerHeight;
      this.dpr = 1;
      this.qualityMode = 'auto'; // 'auto' | 'low' | 'high'
      this.lowEffects = false;

      this.sparks = [];
      this.popups = [];
      this.hearts = [];
      this.rageIcons = [];
      this.hornWaves = [];
      this.nearMissFlash = { left: 0, right: 0, ultra: false };
      this.radarFlash = 0;

      // Full-screen cigarette exhale smoke (halved duration: 250ms dense hold + 820ms smooth fade)
      this.smokeScreen = {
        active: false,
        elapsed: 0,
        holdDuration: 0.25,
        fadeDuration: 0.82,
        clouds: []
      };

      // Pre-rendered offscreen caches (eliminates per-frame DirectWrite color-emoji rasterization & radial gradient allocation)
      this._emojiCache = new Map();
      this._smokeSprite = this._createSmokeSprite();
      this._grads = null;

      this.windshieldDrops = Array.from({ length: 48 }, () => ({
        x: Math.random(),
        y: Math.random(),
        r: 1.5 + Math.random() * 2.5,
        vy: 0.08 + Math.random() * 0.16
      }));

      // Pre-allocated radial speed lines (with precomputed cos/sin to avoid trig every frame)
      this.speedLines = Array.from({ length: 44 }, () => {
        const ang = Math.random() * Math.PI * 2;
        return {
          angle: ang,
          cos: Math.cos(ang),
          sin: Math.sin(ang),
          dist: 0.25 + Math.random() * 0.75,
          len: 0.08 + Math.random() * 0.18,
          speed: 1.3 + Math.random() * 1.9
        };
      });

      this._warmEmojiCache();
      this.resize();
    }

    _createSmokeSprite() {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(64, 64, 5, 64, 64, 62);
      grd.addColorStop(0, 'rgba(241, 245, 249, 1)');
      grd.addColorStop(0.55, 'rgba(203, 213, 225, 0.52)');
      grd.addColorStop(1, 'rgba(148, 163, 184, 0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 128, 128);
      return c;
    }

    _getEmojiSprite(emoji) {
      let spr = this._emojiCache.get(emoji);
      if (spr) return spr;
      const c = document.createElement('canvas');
      c.width = 56;
      c.height = 56;
      const g = c.getContext('2d');
      g.font = '38px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(emoji, 28, 30);
      this._emojiCache.set(emoji, c);
      return c;
    }

    _warmEmojiCache() {
      ['❤️', '🤬', '🤌', '💢', '😤', '😉', '🔥', '✨', '🎵', '😡', '💔'].forEach(e => this._getEmojiSprite(e));
    }

    _rebuildGradients() {
      const g = this.ctx;
      const w = this.w, h = this.h;
      const cx = w * 0.5, cy = h * 0.44;

      const nitro = g.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, w * 0.72);
      nitro.addColorStop(0, 'rgba(56, 189, 248, 0)');
      nitro.addColorStop(1, 'rgba(14, 165, 233, 0.24)');

      const danger = g.createRadialGradient(w * 0.5, h * 0.5, w * 0.22, w * 0.5, h * 0.5, w * 0.68);
      danger.addColorStop(0, 'rgba(220, 38, 38, 0)');
      danger.addColorStop(1, 'rgba(220, 38, 38, 1)');

      const hbBloom = g.createRadialGradient(cx, cy, 12, cx, cy, w * 0.58);
      hbBloom.addColorStop(0, 'rgba(224, 242, 254, 0.42)');
      hbBloom.addColorStop(0.38, 'rgba(186, 230, 253, 0.20)');
      hbBloom.addColorStop(1, 'rgba(186, 230, 253, 0)');

      const hbStreak = g.createLinearGradient(w * 0.08, cy, w * 0.92, cy);
      hbStreak.addColorStop(0, 'rgba(224, 242, 254, 0)');
      hbStreak.addColorStop(0.5, 'rgba(240, 249, 255, 0.52)');
      hbStreak.addColorStop(1, 'rgba(224, 242, 254, 0)');

      const nmLeftGold = g.createLinearGradient(0, 0, w * 0.22, 0);
      nmLeftGold.addColorStop(0, 'rgba(250, 204, 21, 0.42)');
      nmLeftGold.addColorStop(1, 'rgba(250, 204, 21, 0)');

      const nmLeftCyan = g.createLinearGradient(0, 0, w * 0.22, 0);
      nmLeftCyan.addColorStop(0, 'rgba(56, 189, 248, 0.42)');
      nmLeftCyan.addColorStop(1, 'rgba(56, 189, 248, 0)');

      const nmRightGold = g.createLinearGradient(w, 0, w * 0.78, 0);
      nmRightGold.addColorStop(0, 'rgba(250, 204, 21, 0.42)');
      nmRightGold.addColorStop(1, 'rgba(250, 204, 21, 0)');

      const nmRightCyan = g.createLinearGradient(w, 0, w * 0.78, 0);
      nmRightCyan.addColorStop(0, 'rgba(56, 189, 248, 0.42)');
      nmRightCyan.addColorStop(1, 'rgba(56, 189, 248, 0)');

      const smokeFog = g.createRadialGradient(w * 0.46, h * 0.56, w * 0.08, w * 0.5, h * 0.5, Math.max(w, h) * 0.85);
      smokeFog.addColorStop(0, 'rgba(226, 232, 240, 0.80)');
      smokeFog.addColorStop(0.55, 'rgba(203, 213, 225, 0.72)');
      smokeFog.addColorStop(1, 'rgba(148, 163, 184, 0.58)');

      const policeLeftRed = g.createLinearGradient(0, 0, w * 0.26, 0);
      policeLeftRed.addColorStop(0, 'rgba(239, 68, 68, 0.46)');
      policeLeftRed.addColorStop(1, 'rgba(239, 68, 68, 0)');

      const policeRightBlue = g.createLinearGradient(w, 0, w * 0.74, 0);
      policeRightBlue.addColorStop(0, 'rgba(59, 130, 246, 0.46)');
      policeRightBlue.addColorStop(1, 'rgba(59, 130, 246, 0)');

      const policeLeftBlue = g.createLinearGradient(0, 0, w * 0.26, 0);
      policeLeftBlue.addColorStop(0, 'rgba(59, 130, 246, 0.46)');
      policeLeftBlue.addColorStop(1, 'rgba(59, 130, 246, 0)');

      const policeRightRed = g.createLinearGradient(w, 0, w * 0.74, 0);
      policeRightRed.addColorStop(0, 'rgba(239, 68, 68, 0.46)');
      policeRightRed.addColorStop(1, 'rgba(239, 68, 68, 0)');

      const wrongWay = g.createRadialGradient(w * 0.5, h * 0.5, w * 0.30, w * 0.5, h * 0.5, w * 0.70);
      wrongWay.addColorStop(0, 'rgba(249, 115, 22, 0)');
      wrongWay.addColorStop(1, 'rgba(249, 115, 22, 0.30)');

      this._grads = {
        nitro, danger, hbBloom, hbStreak, nmLeftGold, nmLeftCyan, nmRightGold, nmRightCyan, smokeFog,
        policeLeftRed, policeRightBlue, policeLeftBlue, policeRightRed, wrongWay
      };
    }

    triggerRadarFlash() {
      this.radarFlash = 1.0;
    }

    setQualityMode(mode) {
      const next = (mode === 'low' || mode === 'high') ? mode : 'auto';
      if (this.qualityMode === next) return;
      this.qualityMode = next;
      this.resize();
    }

    resize() {
      const isMobile = document.body.classList.contains('is-mobile-device');
      this.isMobile = isMobile;
      this.lowEffects = this.qualityMode === 'low' || (this.qualityMode === 'auto' && this._dynLow);
      const rawDpr = window.devicePixelRatio || 1;
      // Soft 2D overlay (speed lines, rain, vignette, popups): 1.0x DPR in auto/low saves huge GPU fill-rate on PC!
      if (this.qualityMode === 'low') {
        this.dpr = 1;
      } else if (this.qualityMode === 'high') {
        this.dpr = Math.min(rawDpr, isMobile ? 1.5 : 1.25);
      } else {
        this.dpr = isMobile ? Math.min(rawDpr, 1.15) : 1.0;
      }
      this.w = window.innerWidth;
      this.h = window.innerHeight;
      this.canvas.width = Math.floor(this.w * this.dpr);
      this.canvas.height = Math.floor(this.h * this.dpr);
      this.canvas.style.width = this.w + 'px';
      this.canvas.style.height = this.h + 'px';
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this._isClean = true;
      this._rebuildGradients();
    }

    setDynamicLow(isLow) {
      const next = !!isLow;
      if (this._dynLow === next) return;
      this._dynLow = next;
      this.lowEffects = this.qualityMode === 'low' || (this.qualityMode === 'auto' && this._dynLow);
    }

    reset() {
      this.sparks.length = 0;
      this.popups.length = 0;
      this.hearts.length = 0;
      this.rageIcons.length = 0;
      this.hornWaves.length = 0;
      this.nearMissFlash.left = 0;
      this.nearMissFlash.right = 0;
      this.nearMissFlash.ultra = false;
      this.smokeScreen.active = false;
      this.smokeScreen.elapsed = 0;
      this.smokeScreen.clouds.length = 0;
    }

    // Triggers dense full-screen exhale smoke cloud: blankets screen for exact 500ms, then smoothly dissolves
    triggerSmokeExhale() {
      const s = this.smokeScreen;
      s.active = true;
      s.elapsed = 0;
      s.clouds.length = 0;

      const lightFx = this.lowEffects;
      const cols = lightFx ? 5 : 7;
      const rows = lightFx ? 3 : 4;
      const rBoost = lightFx ? 1.22 : 1.0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const baseX = ((c + 0.5) / cols) * this.w + (Math.random() - 0.5) * (this.w / cols) * 0.7;
          const baseY = ((r + 0.5) / rows) * this.h + (Math.random() - 0.5) * (this.h / rows) * 0.7;
          s.clouds.push({
            x: baseX,
            y: baseY,
            vx: (Math.random() - 0.45) * 62,
            vy: -28 - Math.random() * 44,
            r: Math.max(this.w, this.h) * (0.19 + Math.random() * 0.14) * rBoost,
            grow: 24 + Math.random() * 34,
            alpha: 0.46 + Math.random() * 0.24
          });
        }
      }
      const extraCount = lightFx ? 8 : 14;
      for (let i = 0; i < extraCount; i++) {
        s.clouds.push({
          x: this.w * (0.12 + Math.random() * 0.76),
          y: this.h * (0.35 + Math.random() * 0.58),
          vx: (Math.random() - 0.35) * 95,
          vy: -45 - Math.random() * 65,
          r: Math.max(this.w, this.h) * (0.16 + Math.random() * 0.16) * rBoost,
          grow: 38 + Math.random() * 42,
          alpha: 0.50 + Math.random() * 0.22
        });
      }
    }

    spawnSparks(side = 0, count = 28, isHeavy = true) {
      const cx = this.w * (side < 0 ? 0.24 : side > 0 ? 0.76 : 0.50);
      const cy = this.h * (isHeavy ? 0.56 : 0.68);
      for (let i = 0; i < count; i++) {
        if (this.sparks.length > 72) this.sparks.shift();
        const ang = -Math.PI * 0.92 + Math.random() * Math.PI * 0.84;
        const spd = (isHeavy ? 240 : 150) + Math.random() * (isHeavy ? 520 : 280);
        const isGlass = isHeavy && i % 5 === 0;
        this.sparks.push({
          x: cx + (Math.random() - 0.5) * 90,
          y: cy + (Math.random() - 0.5) * 45,
          vx: Math.cos(ang) * spd + (side !== 0 ? -side * 120 : 0),
          vy: Math.sin(ang) * spd - 90,
          size: isGlass ? (3.5 + Math.random() * 4.5) : (2 + Math.random() * 3),
          life: 0.55 + Math.random() * 0.45,
          maxLife: 1.0,
          color: isGlass ? '#e0f2fe' : (i % 3 === 0 ? '#fef08a' : (i % 2 === 0 ? '#fb923c' : '#ef4444')),
          isGlass
        });
      }
    }

    spawnNearMissPopup(text, subtext, side, isUltra) {
      if (side < 0) this.nearMissFlash.left = 1.0;
      else if (side > 0) this.nearMissFlash.right = 1.0;
      this.nearMissFlash.ultra = isUltra;

      if (this.popups.length > 6) this.popups.shift();
      // Keep popups strictly in the upper windshield zone (16%–21% height) so center road/horizon stays 100% clear
      const px = this.w * (side < 0 ? 0.34 : side > 0 ? 0.66 : 0.5);
      const minY = this.isMobile ? 74 : 110;
      const targetY = this.h * (this.isMobile ? 0.21 : 0.18) + (Math.random() - 0.5) * 14;
      const py = Math.max(minY, Math.min(this.h * 0.25, targetY));
      this.popups.push({
        text,
        subtext,
        x: px,
        y: py,
        vy: -34,
        life: 1.2,
        maxLife: 1.2,
        color: isUltra ? '#38bdf8' : '#facc15',
        scale: (isUltra ? 1.12 : 0.98) * (this.isMobile ? 0.78 : 1.0)
      });
    }

    spawnMultiplierPopup(text, subtext, color = '#4ade80') {
      if (this.popups.length > 6) this.popups.shift();
      const minY = this.isMobile ? 68 : 102;
      const py = Math.max(minY, Math.min(this.h * 0.22, this.h * (this.isMobile ? 0.19 : 0.165)));
      this.popups.push({
        text,
        subtext,
        x: this.w * 0.5,
        y: py,
        vy: -28,
        life: 1.15,
        maxLife: 1.15,
        color,
        scale: this.isMobile ? 0.74 : 0.90
      });
    }

    spawnHearts() {
      const sprite = this._getEmojiSprite('❤️');
      for (let i = 0; i < 6; i++) {
        if (this.hearts.length >= 16) this.hearts.shift();
        this.hearts.push({
          x: this.w * 0.68 + (Math.random() - 0.5) * 90,
          y: this.h * 0.55 + (Math.random() - 0.5) * 40,
          vx: (Math.random() - 0.5) * 45,
          vy: -55 - Math.random() * 55,
          size: 24 + Math.random() * 14,
          sprite,
          life: 1.0
        });
      }
    }

    spawnRageIcons() {
      const emojis = ['🤬', '🤌', '💢', '😤'];
      for (let i = 0; i < 6; i++) {
        if (this.rageIcons.length >= 18) this.rageIcons.shift();
        this.rageIcons.push({
          x: this.w * 0.22 + (Math.random() - 0.5) * 80,
          y: this.h * 0.52 + (Math.random() - 0.5) * 40,
          vx: -25 + (Math.random() - 0.5) * 60,
          vy: -65 - Math.random() * 55,
          size: 26 + Math.random() * 12,
          sprite: this._getEmojiSprite(emojis[i % emojis.length]),
          life: 1.0
        });
      }
    }

    spawnFlirtIcons(side = 1) {
      const emojis = ['😉', '🔥', '✨', '🎵'];
      const baseX = this.w * (side > 0 ? 0.72 : 0.28);
      for (let i = 0; i < 6; i++) {
        if (this.rageIcons.length >= 18) this.rageIcons.shift();
        this.rageIcons.push({
          x: baseX + (Math.random() - 0.5) * 70,
          y: this.h * 0.48 + (Math.random() - 0.5) * 35,
          vx: side * (25 + Math.random() * 35),
          vy: -60 - Math.random() * 50,
          size: 26 + Math.random() * 12,
          sprite: this._getEmojiSprite(emojis[i % emojis.length]),
          life: 1.05
        });
      }
    }

    spawnJealousIcons() {
      const emojis = ['😡', '💢', '🔥', '💔'];
      for (let i = 0; i < 7; i++) {
        if (this.rageIcons.length >= 18) this.rageIcons.shift();
        this.rageIcons.push({
          x: this.w * 0.74 + (Math.random() - 0.5) * 90,
          y: this.h * 0.52 + (Math.random() - 0.5) * 40,
          vx: -20 + (Math.random() - 0.5) * 55,
          vy: -75 - Math.random() * 50,
          size: 28 + Math.random() * 12,
          sprite: this._getEmojiSprite(emojis[i % emojis.length]),
          life: 1.15
        });
      }
    }

    spawnHornWaves(count = 3) {
      for (let w = 0; w < count; w++) {
        if (this.hornWaves.length >= 12) this.hornWaves.shift();
        this.hornWaves.push({
          r: 26 + w * 22,
          maxR: 260 + w * 75,
          life: 1.0 - w * 0.14
        });
      }
    }

    render(dt, state) {
      const g = this.ctx;
      const w = this.w, h = this.h;
      const grads = this._grads;
      const { car, weatherMode, lightningFlash, gameMode, hp, nowSec, isPlaying, policeState, wrongWayIntensity = 0 } = state;

      const spd = Math.abs(car.speed);
      const speedIntensity = M.clamp((spd - 122) / 115, 0, 1);
      const nitroIntensity = car.nitroActive ? 1.0 : 0;
      const lineAlpha = Math.max(speedIntensity * 0.42, nitroIntensity * 0.72);
      const hb = car.highBeam || 0;
      const lowHpPulse = (gameMode === 'overtake' && hp === 1 && isPlaying)
        ? (0.14 + Math.sin(nowSec * 6) * 0.08)
        : 0;
      const dangerAlpha = Math.max(car.hitFlash * 0.65, lowHpPulse);

      const hasWork = (
        lineAlpha > 0.02 ||
        car.nitroActive ||
        hb > 0.02 ||
        this.nearMissFlash.left > 0.01 ||
        this.nearMissFlash.right > 0.01 ||
        dangerAlpha > 0.01 ||
        (wrongWayIntensity > 0.02 && isPlaying) ||
        (policeState && policeState.active && isPlaying) ||
        this.radarFlash > 0.01 ||
        (lightningFlash || 0) > 0.02 ||
        weatherMode === 'storm' ||
        this.sparks.length > 0 ||
        this.hornWaves.length > 0 ||
        this.hearts.length > 0 ||
        this.rageIcons.length > 0 ||
        this.popups.length > 0 ||
        this.smokeScreen.active
      );

      if (!hasWork) {
        if (!this._isClean) {
          g.clearRect(0, 0, w, h);
          this._isClean = true;
        }
        return;
      }

      this._isClean = false;
      g.clearRect(0, 0, w, h);

      // 1. High-Speed Radial Speed Lines (batched into 2 single-stroke passes instead of 46 individual strokes!)
      if (lineAlpha > 0.02) {
        const cx = w * 0.5;
        const cy = h * 0.46;
        const maxR = Math.hypot(cx, cy) * 1.15;
        const stepMult = 1.2 + speedIntensity * 1.6 + nitroIntensity * 1.4;
        const lenMult = 0.7 + nitroIntensity * 0.7;

        g.lineCap = 'round';
        g.lineWidth = car.nitroActive ? 2.4 : 1.7;

        // Pass A (even indices)
        const slStep = this.lowEffects ? 4 : 2;
        g.globalAlpha = lineAlpha * (car.nitroActive ? 0.85 : 0.62);
        g.strokeStyle = car.nitroActive ? '#38bdf8' : '#f1f5f9';
        g.beginPath();
        for (let i = 0; i < this.speedLines.length; i += slStep) {
          const sl = this.speedLines[i];
          if (isPlaying) {
            sl.dist += dt * sl.speed * stepMult;
            if (sl.dist > 1.25) {
              sl.dist = 0.28 + Math.random() * 0.25;
              const ang = Math.random() * Math.PI * 2;
              sl.angle = ang;
              sl.cos = Math.cos(ang);
              sl.sin = Math.sin(ang);
            }
          }
          const r1 = maxR * sl.dist;
          const r2 = maxR * (sl.dist + sl.len * lenMult);
          g.moveTo(cx + sl.cos * r1, cy + sl.sin * r1);
          g.lineTo(cx + sl.cos * r2, cy + sl.sin * r2);
        }
        g.stroke();

        // Pass B (odd indices)
        g.globalAlpha = lineAlpha * (car.nitroActive ? 0.76 : 0.48);
        g.strokeStyle = car.nitroActive ? '#e0f2fe' : '#cbd5e1';
        g.beginPath();
        for (let i = 1; i < this.speedLines.length; i += slStep) {
          const sl = this.speedLines[i];
          if (isPlaying) {
            sl.dist += dt * sl.speed * stepMult;
            if (sl.dist > 1.25) {
              sl.dist = 0.28 + Math.random() * 0.25;
              const ang = Math.random() * Math.PI * 2;
              sl.angle = ang;
              sl.cos = Math.cos(ang);
              sl.sin = Math.sin(ang);
            }
          }
          const r1 = maxR * sl.dist;
          const r2 = maxR * (sl.dist + sl.len * lenMult);
          g.moveTo(cx + sl.cos * r1, cy + sl.sin * r1);
          g.lineTo(cx + sl.cos * r2, cy + sl.sin * r2);
        }
        g.stroke();
        g.globalAlpha = 1;
      }

      // 2. Nitro edge vignette (cached gradient)
      if (car.nitroActive) {
        g.fillStyle = grads.nitro;
        g.fillRect(0, 0, w, h);
      }

      // 2b. High-Beam Selektör Screen Bloom + Anamorphic Light Flare (cached gradients)
      if (hb > 0.02) {
        const cy = h * 0.44;
        g.globalAlpha = hb;
        g.fillStyle = grads.hbBloom;
        g.fillRect(0, 0, w, h);
        g.fillStyle = grads.hbStreak;
        g.fillRect(w * 0.08, cy - 3, w * 0.84, 6);
        g.globalAlpha = 1;
      }

      // 3. Near-Miss directional side flash (cached gradients)
      if (this.nearMissFlash.left > 0.01) {
        this.nearMissFlash.left = Math.max(0, this.nearMissFlash.left - dt * 2.8);
        g.globalAlpha = this.nearMissFlash.left;
        g.fillStyle = this.nearMissFlash.ultra ? grads.nmLeftCyan : grads.nmLeftGold;
        g.fillRect(0, 0, w * 0.24, h);
        g.globalAlpha = 1;
      }
      if (this.nearMissFlash.right > 0.01) {
        this.nearMissFlash.right = Math.max(0, this.nearMissFlash.right - dt * 2.8);
        g.globalAlpha = this.nearMissFlash.right;
        g.fillStyle = this.nearMissFlash.ultra ? grads.nmRightCyan : grads.nmRightGold;
        g.fillRect(w * 0.76, 0, w * 0.24, h);
        g.globalAlpha = 1;
      }

      // 4. Hit flash & Low-HP subtle danger pulse (cached gradient)
      if (dangerAlpha > 0.01) {
        g.globalAlpha = M.clamp(dangerAlpha, 0, 1);
        g.fillStyle = grads.danger;
        g.fillRect(0, 0, w, h);
        g.globalAlpha = 1;
      }

      // 4b. Wrong-Way Risk Amber-Red Edge Pulse
      if (wrongWayIntensity > 0.02 && isPlaying) {
        const pulse = 0.65 + Math.sin(nowSec * 9) * 0.35;
        g.globalAlpha = M.clamp(wrongWayIntensity * pulse, 0, 0.9);
        g.fillStyle = grads.wrongWay;
        g.fillRect(0, 0, w, h);
        g.globalAlpha = 1;
      }

      // 4c. Traffic Police Red/Blue Side Strobe Glow
      if (policeState && policeState.active && isPlaying) {
        const pAlpha = 0.36 + (policeState.proximity || 0.5) * 0.52;
        g.globalAlpha = M.clamp(pAlpha, 0, 0.9);
        if (policeState.strobeRed) {
          g.fillStyle = grads.policeLeftRed;
          g.fillRect(0, 0, w * 0.28, h);
          g.fillStyle = grads.policeRightBlue;
          g.fillRect(w * 0.72, 0, w * 0.28, h);
        } else {
          g.fillStyle = grads.policeLeftBlue;
          g.fillRect(0, 0, w * 0.28, h);
          g.fillStyle = grads.policeRightRed;
          g.fillRect(w * 0.72, 0, w * 0.28, h);
        }
        g.globalAlpha = 1;
      }

      // 4d. EDS Speed Radar Bright Camera Flash
      if (this.radarFlash > 0.01) {
        this.radarFlash = Math.max(0, this.radarFlash - dt * 2.4);
        g.fillStyle = `rgba(255, 253, 240, ${(this.radarFlash * 0.78).toFixed(3)})`;
        g.fillRect(0, 0, w, h);
      }

      // 5. Storm raindrops & lightning flash (batched single path!)
      if (weatherMode === 'storm') {
        g.fillStyle = 'rgba(186, 230, 253, 0.36)';
        g.beginPath();
        const dropStep = this.lowEffects ? 2 : 1;
        for (let i = 0; i < this.windshieldDrops.length; i += dropStep) {
          const d = this.windshieldDrops[i];
          if (isPlaying) {
            d.y += d.vy * dt * (1 + spd * 0.012);
            if (d.y > 1) { d.y = -0.02; d.x = Math.random(); }
          }
          const dx = d.x * w, dy = d.y * h;
          g.moveTo(dx + d.r, dy);
          g.arc(dx, dy, d.r, 0, Math.PI * 2);
        }
        g.fill();
        if (lightningFlash > 0.1) {
          g.fillStyle = `rgba(241, 245, 249, ${(lightningFlash * 0.28).toFixed(3)})`;
          g.fillRect(0, 0, w, h);
        }
      }

      // 6. Impact sparks & debris particles
      if (this.sparks.length > 0) {
        g.lineCap = 'round';
        for (let i = this.sparks.length - 1; i >= 0; i--) {
          const p = this.sparks[i];
          if (isPlaying) {
            p.vy += 880 * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.life -= dt;
          }
          if (p.life <= 0) { this.sparks.splice(i, 1); continue; }
          g.globalAlpha = M.clamp(p.life / 0.55, 0, 1);
          if (p.isGlass) {
            g.save();
            g.fillStyle = p.color;
            g.translate(p.x, p.y);
            g.rotate(p.life * 9);
            g.fillRect(-p.size * 0.5, -p.size * 0.5, p.size, p.size * 0.7);
            g.restore();
          } else {
            g.strokeStyle = p.color;
            g.lineWidth = p.size;
            g.beginPath();
            g.moveTo(p.x, p.y);
            g.lineTo(p.x - p.vx * 0.026, p.y - p.vy * 0.026);
            g.stroke();
          }
        }
        g.globalAlpha = 1;
      }

      // 7. Horn wave arcs
      if (this.hornWaves.length > 0) {
        g.strokeStyle = '#fde047';
        for (let i = this.hornWaves.length - 1; i >= 0; i--) {
          const hw = this.hornWaves[i];
          if (isPlaying) {
            hw.r += dt * 460;
            hw.life -= dt * 2.1;
          }
          if (hw.life <= 0 || hw.r > hw.maxR) { this.hornWaves.splice(i, 1); continue; }
          g.globalAlpha = Math.max(0, hw.life * 0.45);
          g.lineWidth = 3 + hw.life * 3;
          g.beginPath();
          g.arc(w * 0.47, h * 0.72, hw.r, Math.PI * 1.15, Math.PI * 1.85);
          g.stroke();
        }
        g.globalAlpha = 1;
      }

      // 8. Girlfriend hearts & Flirt / Jealousy / Rage icons (pre-cached offscreen sprites — zero fillText/glyph rasterization!)
      if (this.hearts.length > 0) {
        for (let i = this.hearts.length - 1; i >= 0; i--) {
          const p = this.hearts[i];
          if (isPlaying) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt * 0.9; }
          if (p.life <= 0) { this.hearts.splice(i, 1); continue; }
          g.globalAlpha = M.clamp(p.life, 0, 1);
          const half = p.size * 0.5;
          g.drawImage(p.sprite, p.x - half, p.y - half, p.size, p.size);
        }
        g.globalAlpha = 1;
      }
      if (this.rageIcons.length > 0) {
        for (let i = this.rageIcons.length - 1; i >= 0; i--) {
          const rp = this.rageIcons[i];
          if (isPlaying) { rp.x += rp.vx * dt; rp.y += rp.vy * dt; rp.life -= dt * 0.95; }
          if (rp.life <= 0) { this.rageIcons.splice(i, 1); continue; }
          g.globalAlpha = M.clamp(rp.life, 0, 1);
          const half = rp.size * 0.5;
          g.drawImage(rp.sprite, rp.x - half, rp.y - half, rp.size, rp.size);
        }
        g.globalAlpha = 1;
      }

      // 9. Kinetic Floating Near-Miss Score Popups (crisp 2-pass shadow instead of CPU-heavy shadowBlur!)
      for (let i = this.popups.length - 1; i >= 0; i--) {
        const pop = this.popups[i];
        if (isPlaying) {
          pop.y += pop.vy * dt;
          pop.vy *= Math.exp(-2.4 * dt);
          pop.life -= dt;
        }
        if (pop.life <= 0) { this.popups.splice(i, 1); continue; }
        const progress = 1 - pop.life / pop.maxLife;
        const popScale = progress < 0.14 ? (0.65 + (progress / 0.14) * 0.5) : (1.15 - Math.min(0.15, (progress - 0.14) * 0.4));
        const alpha = pop.life < 0.35 ? pop.life / 0.35 : 1;

        g.save();
        g.globalAlpha = M.clamp(alpha, 0, 1);
        g.translate(pop.x, pop.y);
        g.scale(popScale * pop.scale, popScale * pop.scale);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = '900 26px "Inter", "Segoe UI", sans-serif';
        g.fillStyle = 'rgba(0, 0, 0, 0.82)';
        g.fillText(pop.text, 2, 2);
        g.fillStyle = pop.color;
        g.fillText(pop.text, 0, 0);
        if (pop.subtext) {
          g.font = '800 13px "Inter", "Segoe UI", sans-serif';
          g.fillStyle = 'rgba(0, 0, 0, 0.82)';
          g.fillText(pop.subtext, 1.5, 23.5);
          g.fillStyle = '#f8fafc';
          g.fillText(pop.subtext, 0, 22);
        }
        g.restore();
      }

      // 10. Full-Screen Cigarette Exhale Smoke Cloud (exact 500ms dense hold -> smooth dissipation via cached sprite!)
      const sm = this.smokeScreen;
      if (sm.active) {
        if (isPlaying) sm.elapsed += dt;
        const totalDur = sm.holdDuration + sm.fadeDuration;
        if (sm.elapsed >= totalDur) {
          sm.active = false;
          sm.clouds.length = 0;
        } else {
          let density = 1.0;
          if (sm.elapsed < 0.06) {
            density = sm.elapsed / 0.06;
          } else if (sm.elapsed > sm.holdDuration) {
            const ft = (sm.elapsed - sm.holdDuration) / sm.fadeDuration;
            density = Math.pow(1 - M.clamp(ft, 0, 1), 1.65);
          }

          // Translucent full-screen smoke fog blanket (cached radial gradient)
          g.globalAlpha = M.clamp(density, 0, 1);
          g.fillStyle = grads.smokeFog;
          g.fillRect(0, 0, w, h);

          // Billowing volumetric smoke clouds drawn from single pre-rendered sprite (0 gradient allocations/frame!)
          const spr = this._smokeSprite;
          for (let i = 0; i < sm.clouds.length; i++) {
            const cl = sm.clouds[i];
            if (isPlaying) {
              cl.x += cl.vx * dt;
              cl.y += cl.vy * dt;
              cl.r += cl.grow * dt;
            }
            const a = cl.alpha * density;
            if (a <= 0.01) continue;
            g.globalAlpha = a;
            const d = cl.r * 2;
            g.drawImage(spr, cl.x - cl.r, cl.y - cl.r, d, d);
          }
          g.globalAlpha = 1;
        }
      }
    }
  }

  CC.FxOverlay = FxOverlay;
})(window.CaddeCity = window.CaddeCity || {});
