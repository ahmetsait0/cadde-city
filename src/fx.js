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

      this.sparks = [];
      this.popups = [];
      this.hearts = [];
      this.rageIcons = [];
      this.hornWaves = [];
      this.nearMissFlash = { left: 0, right: 0, ultra: false };

      // Full-screen heavy cigarette exhale smoke (500ms dense full cover + smooth dissipation)
      this.smokeScreen = {
        active: false,
        elapsed: 0,
        holdDuration: 0.50,  // Exact 500ms full-screen heavy smoke coverage
        fadeDuration: 1.65,  // Smooth soft dissipation afterwards
        clouds: []
      };

      this.windshieldDrops = Array.from({ length: 48 }, () => ({
        x: Math.random(),
        y: Math.random(),
        r: 1.5 + Math.random() * 2.5,
        vy: 0.08 + Math.random() * 0.16
      }));

      // Pre-allocated radial speed lines
      this.speedLines = Array.from({ length: 46 }, () => ({
        angle: Math.random() * Math.PI * 2,
        dist: 0.25 + Math.random() * 0.75,
        len: 0.08 + Math.random() * 0.18,
        speed: 1.3 + Math.random() * 1.9,
        width: 1.2 + Math.random() * 2.2
      }));

      this.resize();
    }

    resize() {
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.w = window.innerWidth;
      this.h = window.innerHeight;
      this.canvas.width = Math.floor(this.w * this.dpr);
      this.canvas.height = Math.floor(this.h * this.dpr);
      this.canvas.style.width = this.w + 'px';
      this.canvas.style.height = this.h + 'px';
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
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

      const cols = 8;
      const rows = 5;
      // Full-coverage volumetric smoke grid + extra billowing center/bottom-left plumes
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const baseX = ((c + 0.5) / cols) * this.w + (Math.random() - 0.5) * (this.w / cols) * 0.7;
          const baseY = ((r + 0.5) / rows) * this.h + (Math.random() - 0.5) * (this.h / rows) * 0.7;
          s.clouds.push({
            x: baseX,
            y: baseY,
            vx: (Math.random() - 0.45) * 62,
            vy: -28 - Math.random() * 44,
            r: Math.max(this.w, this.h) * (0.17 + Math.random() * 0.14),
            grow: 24 + Math.random() * 34,
            alpha: 0.44 + Math.random() * 0.24
          });
        }
      }
      for (let i = 0; i < 18; i++) {
        s.clouds.push({
          x: this.w * (0.12 + Math.random() * 0.76),
          y: this.h * (0.35 + Math.random() * 0.58),
          vx: (Math.random() - 0.35) * 95,
          vy: -45 - Math.random() * 65,
          r: Math.max(this.w, this.h) * (0.14 + Math.random() * 0.16),
          grow: 38 + Math.random() * 42,
          alpha: 0.48 + Math.random() * 0.22
        });
      }
    }

    spawnSparks(side = 0, count = 28, isHeavy = true) {
      const cx = this.w * (side < 0 ? 0.24 : side > 0 ? 0.76 : 0.50);
      const cy = this.h * (isHeavy ? 0.56 : 0.68);
      for (let i = 0; i < count; i++) {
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
      else this.nearMissFlash.right = 1.0;
      this.nearMissFlash.ultra = isUltra;

      const px = this.w * (side < 0 ? 0.32 : side > 0 ? 0.68 : 0.5);
      const py = this.h * 0.40 + (Math.random() - 0.5) * 32;
      this.popups.push({
        text,
        subtext,
        x: px,
        y: py,
        vy: -78,
        life: 1.25,
        maxLife: 1.25,
        color: isUltra ? '#38bdf8' : '#facc15',
        scale: isUltra ? 1.18 : 1.0
      });
    }

    spawnHearts() {
      for (let i = 0; i < 6; i++) {
        this.hearts.push({
          x: this.w * 0.68 + (Math.random() - 0.5) * 90,
          y: this.h * 0.55 + (Math.random() - 0.5) * 40,
          vx: (Math.random() - 0.5) * 45,
          vy: -55 - Math.random() * 55,
          size: 18 + Math.random() * 14,
          life: 1.0
        });
      }
    }

    spawnRageIcons() {
      const emojis = ['🤬', '🤌', '💢', '😤'];
      for (let i = 0; i < 6; i++) {
        this.rageIcons.push({
          x: this.w * 0.22 + (Math.random() - 0.5) * 80,
          y: this.h * 0.52 + (Math.random() - 0.5) * 40,
          vx: -25 + (Math.random() - 0.5) * 60,
          vy: -65 - Math.random() * 55,
          size: 20 + Math.random() * 12,
          emoji: emojis[i % emojis.length],
          life: 1.0
        });
      }
    }

    spawnFlirtIcons(side = 1) {
      const emojis = ['😉', '🔥', '✨', '🎵'];
      const baseX = this.w * (side > 0 ? 0.72 : 0.28);
      for (let i = 0; i < 6; i++) {
        this.rageIcons.push({
          x: baseX + (Math.random() - 0.5) * 70,
          y: this.h * 0.48 + (Math.random() - 0.5) * 35,
          vx: side * (25 + Math.random() * 35),
          vy: -60 - Math.random() * 50,
          size: 20 + Math.random() * 12,
          emoji: emojis[i % emojis.length],
          life: 1.05
        });
      }
    }

    spawnJealousIcons() {
      const emojis = ['😡', '💢', '🔥', '💔'];
      for (let i = 0; i < 7; i++) {
        this.rageIcons.push({
          x: this.w * 0.74 + (Math.random() - 0.5) * 90,
          y: this.h * 0.52 + (Math.random() - 0.5) * 40,
          vx: -20 + (Math.random() - 0.5) * 55,
          vy: -75 - Math.random() * 50,
          size: 22 + Math.random() * 12,
          emoji: emojis[i % emojis.length],
          life: 1.15
        });
      }
    }

    spawnHornWaves(count = 3) {
      for (let w = 0; w < count; w++) {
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
      const { car, weatherMode, lightningFlash, gameMode, hp, nowSec, isPlaying } = state;

      g.clearRect(0, 0, w, h);

      // 1. High-Speed Radial Speed Lines (appear smoothly >125 km/h & intensify with Nitro)
      const spd = Math.abs(car.speed);
      const speedIntensity = M.clamp((spd - 122) / 115, 0, 1);
      const nitroIntensity = car.nitroActive ? 1.0 : 0;
      const lineAlpha = Math.max(speedIntensity * 0.42, nitroIntensity * 0.72);

      if (lineAlpha > 0.02) {
        const cx = w * 0.5;
        const cy = h * 0.46;
        const maxR = Math.hypot(cx, cy) * 1.15;
        g.save();
        g.lineCap = 'round';
        for (let i = 0; i < this.speedLines.length; i++) {
          const sl = this.speedLines[i];
          if (isPlaying) {
            sl.dist += dt * sl.speed * (1.2 + speedIntensity * 1.6 + nitroIntensity * 1.4);
            if (sl.dist > 1.25) {
              sl.dist = 0.28 + Math.random() * 0.25;
              sl.angle = Math.random() * Math.PI * 2;
            }
          }
          const r1 = maxR * sl.dist;
          const r2 = maxR * (sl.dist + sl.len * (0.7 + nitroIntensity * 0.7));
          const cos = Math.cos(sl.angle);
          const sin = Math.sin(sl.angle);
          const a = lineAlpha * M.clamp((sl.dist - 0.22) * 1.5, 0, 1);
          g.strokeStyle = car.nitroActive
            ? (i % 2 === 0 ? `rgba(56, 189, 248, ${a})` : `rgba(224, 242, 254, ${a * 0.9})`)
            : `rgba(241, 245, 249, ${a * 0.75})`;
          g.lineWidth = sl.width * (car.nitroActive ? 1.25 : 1.0);
          g.beginPath();
          g.moveTo(cx + cos * r1, cy + sin * r1);
          g.lineTo(cx + cos * r2, cy + sin * r2);
          g.stroke();
        }
        g.restore();
      }

      // 2. Nitro edge vignette
      if (car.nitroActive) {
        const nGrad = g.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, w * 0.72);
        nGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
        nGrad.addColorStop(1, 'rgba(14, 165, 233, 0.24)');
        g.fillStyle = nGrad;
        g.fillRect(0, 0, w, h);
      }

      // 2b. High-Beam Selektör Screen Bloom + Anamorphic Light Flare
      const hb = car.highBeam || 0;
      if (hb > 0.02) {
        const cx = w * 0.5;
        const cy = h * 0.44;
        const bloom = g.createRadialGradient(cx, cy, 12, cx, cy, w * 0.58);
        bloom.addColorStop(0, `rgba(224, 242, 254, ${hb * 0.42})`);
        bloom.addColorStop(0.38, `rgba(186, 230, 253, ${hb * 0.20})`);
        bloom.addColorStop(1, 'rgba(186, 230, 253, 0)');
        g.fillStyle = bloom;
        g.fillRect(0, 0, w, h);

        // Horizontal xenon lens flare streak
        const streak = g.createLinearGradient(w * 0.08, cy, w * 0.92, cy);
        streak.addColorStop(0, 'rgba(224, 242, 254, 0)');
        streak.addColorStop(0.5, `rgba(240, 249, 255, ${hb * 0.52})`);
        streak.addColorStop(1, 'rgba(224, 242, 254, 0)');
        g.fillStyle = streak;
        g.fillRect(w * 0.08, cy - 3, w * 0.84, 6);
      }

      // 3. Near-Miss directional side flash
      if (this.nearMissFlash.left > 0.01) {
        this.nearMissFlash.left = Math.max(0, this.nearMissFlash.left - dt * 2.8);
        const col = this.nearMissFlash.ultra ? '56, 189, 248' : '250, 204, 21';
        const lg = g.createLinearGradient(0, 0, w * 0.22, 0);
        lg.addColorStop(0, `rgba(${col}, ${this.nearMissFlash.left * 0.42})`);
        lg.addColorStop(1, `rgba(${col}, 0)`);
        g.fillStyle = lg;
        g.fillRect(0, 0, w * 0.24, h);
      }
      if (this.nearMissFlash.right > 0.01) {
        this.nearMissFlash.right = Math.max(0, this.nearMissFlash.right - dt * 2.8);
        const col = this.nearMissFlash.ultra ? '56, 189, 248' : '250, 204, 21';
        const rg = g.createLinearGradient(w, 0, w * 0.78, 0);
        rg.addColorStop(0, `rgba(${col}, ${this.nearMissFlash.right * 0.42})`);
        rg.addColorStop(1, `rgba(${col}, 0)`);
        g.fillStyle = rg;
        g.fillRect(w * 0.76, 0, w * 0.24, h);
      }

      // 4. Hit flash & Low-HP subtle danger pulse
      const lowHpPulse = (gameMode === 'overtake' && hp === 1 && isPlaying)
        ? (0.14 + Math.sin(nowSec * 6) * 0.08)
        : 0;
      const dangerAlpha = Math.max(car.hitFlash * 0.65, lowHpPulse);
      if (dangerAlpha > 0.01) {
        const grad = g.createRadialGradient(w * 0.5, h * 0.5, w * 0.22, w * 0.5, h * 0.5, w * 0.68);
        grad.addColorStop(0, 'rgba(220, 38, 38, 0)');
        grad.addColorStop(1, `rgba(220, 38, 38, ${dangerAlpha})`);
        g.fillStyle = grad;
        g.fillRect(0, 0, w, h);
      }

      // 5. Storm raindrops & lightning flash
      if (weatherMode === 'storm') {
        g.fillStyle = 'rgba(186, 230, 253, 0.36)';
        for (let i = 0; i < this.windshieldDrops.length; i++) {
          const d = this.windshieldDrops[i];
          if (isPlaying) {
            d.y += d.vy * dt * (1 + spd * 0.012);
            if (d.y > 1) { d.y = -0.02; d.x = Math.random(); }
          }
          g.beginPath();
          g.arc(d.x * w, d.y * h, d.r, 0, Math.PI * 2);
          g.fill();
        }
        if (lightningFlash > 0.1) {
          g.fillStyle = `rgba(241, 245, 249, ${lightningFlash * 0.28})`;
          g.fillRect(0, 0, w, h);
        }
      }

      // 6. Impact sparks & debris particles
      for (let i = this.sparks.length - 1; i >= 0; i--) {
        const p = this.sparks[i];
        if (isPlaying) {
          p.vy += 880 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.life -= dt;
        }
        if (p.life <= 0) { this.sparks.splice(i, 1); continue; }
        const alpha = M.clamp(p.life / 0.55, 0, 1);
        g.save();
        g.globalAlpha = alpha;
        if (p.isGlass) {
          g.fillStyle = p.color;
          g.translate(p.x, p.y);
          g.rotate(p.life * 9);
          g.fillRect(-p.size * 0.5, -p.size * 0.5, p.size, p.size * 0.7);
        } else {
          g.strokeStyle = p.color;
          g.lineWidth = p.size;
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(p.x, p.y);
          g.lineTo(p.x - p.vx * 0.026, p.y - p.vy * 0.026);
          g.stroke();
        }
        g.restore();
      }

      // 7. Horn wave arcs
      for (let i = this.hornWaves.length - 1; i >= 0; i--) {
        const hw = this.hornWaves[i];
        if (isPlaying) {
          hw.r += dt * 460;
          hw.life -= dt * 2.1;
        }
        if (hw.life <= 0 || hw.r > hw.maxR) { this.hornWaves.splice(i, 1); continue; }
        g.save();
        g.strokeStyle = `rgba(253, 224, 71, ${Math.max(0, hw.life * 0.45)})`;
        g.lineWidth = 3 + hw.life * 3;
        g.beginPath();
        g.arc(w * 0.47, h * 0.72, hw.r, Math.PI * 1.15, Math.PI * 1.85);
        g.stroke();
        g.restore();
      }

      // 8. Girlfriend hearts & Rage icons
      for (let i = this.hearts.length - 1; i >= 0; i--) {
        const p = this.hearts[i];
        if (isPlaying) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt * 0.9; }
        if (p.life <= 0) { this.hearts.splice(i, 1); continue; }
        g.globalAlpha = M.clamp(p.life, 0, 1);
        g.font = `${p.size}px sans-serif`;
        g.fillText('❤️', p.x, p.y);
        g.globalAlpha = 1;
      }
      for (let i = this.rageIcons.length - 1; i >= 0; i--) {
        const rp = this.rageIcons[i];
        if (isPlaying) { rp.x += rp.vx * dt; rp.y += rp.vy * dt; rp.life -= dt * 0.95; }
        if (rp.life <= 0) { this.rageIcons.splice(i, 1); continue; }
        g.globalAlpha = M.clamp(rp.life, 0, 1);
        g.font = `${rp.size}px sans-serif`;
        g.fillText(rp.emoji, rp.x, rp.y);
        g.globalAlpha = 1;
      }

      // 9. Kinetic Floating Near-Miss Score Popups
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
        g.shadowColor = 'rgba(0,0,0,0.85)';
        g.shadowBlur = 12;
        g.font = '900 26px "Inter", "Segoe UI", sans-serif';
        g.fillStyle = pop.color;
        g.fillText(pop.text, 0, 0);
        if (pop.subtext) {
          g.font = '800 13px "Inter", "Segoe UI", sans-serif';
          g.fillStyle = '#f8fafc';
          g.fillText(pop.subtext, 0, 22);
        }
        g.restore();
      }

      // 10. Full-Screen Cigarette Exhale Smoke Cloud (exact 500ms dense hold -> smooth dissipation)
      const sm = this.smokeScreen;
      if (sm.active) {
        if (isPlaying) sm.elapsed += dt;
        const totalDur = sm.holdDuration + sm.fadeDuration;
        if (sm.elapsed >= totalDur) {
          sm.active = false;
          sm.clouds.length = 0;
        } else {
          // Envelope: fast swell in 0..0.06s, full dense hold up to 0.50s (500ms!), smooth cubic fade out
          let density = 1.0;
          if (sm.elapsed < 0.06) {
            density = sm.elapsed / 0.06;
          } else if (sm.elapsed > sm.holdDuration) {
            const ft = (sm.elapsed - sm.holdDuration) / sm.fadeDuration;
            density = Math.pow(1 - M.clamp(ft, 0, 1), 1.65);
          }

          // Translucent full-screen smoke fog blanket
          g.save();
          const fogGrad = g.createRadialGradient(w * 0.46, h * 0.56, w * 0.08, w * 0.5, h * 0.5, Math.max(w, h) * 0.85);
          fogGrad.addColorStop(0, `rgba(226, 232, 240, ${(density * 0.80).toFixed(3)})`);
          fogGrad.addColorStop(0.55, `rgba(203, 213, 225, ${(density * 0.72).toFixed(3)})`);
          fogGrad.addColorStop(1, `rgba(148, 163, 184, ${(density * 0.58).toFixed(3)})`);
          g.fillStyle = fogGrad;
          g.fillRect(0, 0, w, h);

          // Billowing volumetric smoke cloud particles drifting & dissolving
          for (let i = 0; i < sm.clouds.length; i++) {
            const cl = sm.clouds[i];
            if (isPlaying) {
              cl.x += cl.vx * dt;
              cl.y += cl.vy * dt;
              cl.r += cl.grow * dt;
            }
            const a = cl.alpha * density;
            if (a <= 0.01) continue;
            const cg = g.createRadialGradient(cl.x, cl.y, cl.r * 0.08, cl.x, cl.y, cl.r);
            cg.addColorStop(0, `rgba(241, 245, 249, ${a.toFixed(3)})`);
            cg.addColorStop(0.55, `rgba(203, 213, 225, ${(a * 0.52).toFixed(3)})`);
            cg.addColorStop(1, 'rgba(148, 163, 184, 0)');
            g.fillStyle = cg;
            g.beginPath();
            g.arc(cl.x, cl.y, cl.r, 0, Math.PI * 2);
            g.fill();
          }
          g.restore();
        }
      }
    }
  }

  CC.FxOverlay = FxOverlay;
})(window.CaddeCity = window.CaddeCity || {});
