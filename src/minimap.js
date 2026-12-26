(function (CC) {
  'use strict';

  const M = CC.MathUtil;
  const CFG = CC.CONFIG;

  // Stylized Aksaray City Center landmarks & arterial intersections along the main boulevard
  const AKSARAY_SEGMENTS = [
    { name: 'ATATÜRK BULVARI',        cross: 'Ebulfeyz Elçibey Cd.', type: 'roundabout', poi: '15 TEMMUZ MEYDANI', park: 'right' },
    { name: 'TAŞPAZAR MERKEZ',        cross: 'Bankalar Caddesi',     type: 'cross',      poi: 'AKSARAY KAHVECİSİ', park: 'none' },
    { name: 'EBULFEYZ ELÇİBEY CD.',   cross: 'Alparslan Türkeş Blv.',type: 'roundabout', poi: 'KÜLTÜRPARK',        park: 'left' },
    { name: 'E-90 ANKARA YOLU',       cross: 'Adana Çevre Yolu',     type: 'junction',   poi: 'SOMUNCU BABA BLV.', park: 'right' },
    { name: 'KILIÇARSLAN BULVARI',    cross: 'Hastane Caddesi',      type: 'cross',      poi: 'HUGO & MACBEAR',    park: 'left' }
  ];

  const OPP_COLORS = ['#f97316', '#c084fc', '#4ade80'];

  class AksarayMinimap {
    constructor(canvas, streetLabelEl) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.streetLabelEl = streetLabelEl;
      this.w = 196;
      this.h = 136;
      this.dpr = 1;
      this._lastStreet = '';
      this.resize();
    }

    resize() {
      const isMobile = document.body.classList.contains('is-mobile-device');
      this.dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 2);
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width >= 10 && rect.height >= 10) {
        this.w = Math.max(64, Math.round(rect.width));
        this.h = Math.max(64, Math.round(rect.height));
      } else if (!this.w || !this.h) {
        this.w = isMobile ? 80 : 192;
        this.h = isMobile ? 80 : 132;
      }
      this.canvas.width = Math.floor(this.w * this.dpr);
      this.canvas.height = Math.floor(this.h * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    render(car, trafficPool, nowSec, onlineOpponents = null) {
      const g = this.ctx;
      const W = this.w, H = this.h;
      const cx = W * 0.5;
      const playerY = H * 0.72;
      const s = Math.min(1, Math.min(W / 184, H / 128));
      const isCompact = W < 120;

      // 1. Tactical GTA dark map background
      g.fillStyle = '#09101d';
      g.fillRect(0, 0, W, H);

      // Subtle map block grid (Aksaray city blocks)
      const distMeters = car.trip * 1000;
      const pxPerMeter = 1.05 * (0.62 + 0.38 * s);
      const scrollPx = distMeters * pxPerMeter;
      const segSpacing = 170 * (0.62 + 0.38 * s);

      // Subtle stylized Uluırmak stream curving on the far right
      g.save();
      g.strokeStyle = 'rgba(14, 116, 144, 0.34)';
      g.lineWidth = Math.max(4, 10 * s);
      g.lineCap = 'round';
      g.beginPath();
      const streamStep = isCompact ? 12 : 16;
      for (let y = -streamStep; y <= H + streamStep; y += streamStep) {
        const wy = y - scrollPx * 0.6;
        const rx = W - Math.max(6, 14 * s) + Math.sin(wy * 0.018) * (10 * s);
        if (y === -streamStep) g.moveTo(rx, y);
        else g.lineTo(rx, y);
      }
      g.stroke();
      g.restore();

      // Secondary urban street grid & green parks (Kültürpark / Kılıçarslan)
      const firstSegIdx = Math.floor((scrollPx - H) / segSpacing) - 1;
      const lastSegIdx = Math.ceil((scrollPx + H) / segSpacing) + 1;
      const roadW = Math.max(18, Math.round(34 * (0.48 + 0.52 * s)));
      const halfRoad = roadW * 0.5;

      for (let idx = firstSegIdx; idx <= lastSegIdx; idx++) {
        const seg = AKSARAY_SEGMENTS[((idx % AKSARAY_SEGMENTS.length) + AKSARAY_SEGMENTS.length) % AKSARAY_SEGMENTS.length];
        const sy = playerY - (idx * segSpacing - scrollPx);
        if (sy < -80 * s || sy > H + 80 * s) continue;

        // Park patches (Kültürpark / Kılıçarslan Parkı)
        const pad = Math.max(4, 8 * s);
        const sideGap = halfRoad + Math.max(4, 9 * s);
        if (seg.park === 'left') {
          g.fillStyle = 'rgba(21, 128, 61, 0.25)';
          g.fillRect(pad, sy - 62 * s, Math.max(6, cx - sideGap - pad), 46 * s);
        } else if (seg.park === 'right') {
          g.fillStyle = 'rgba(21, 128, 61, 0.25)';
          g.fillRect(cx + sideGap, sy - 58 * s, Math.max(6, W - cx - sideGap - pad), 44 * s);
        }

        // Building footprint blocks along Aksaray avenues
        g.fillStyle = 'rgba(30, 41, 59, 0.62)';
        const blkL = Math.max(5, cx - sideGap - pad * 1.4);
        const blkR = Math.max(5, W - cx - sideGap - pad * 1.4);
        g.fillRect(pad * 1.3, sy + 14 * s, blkL, 26 * s);
        g.fillRect(cx + sideGap, sy + 16 * s, blkR, 24 * s);
        g.fillRect(pad * 1.5, sy + 52 * s, Math.max(4, blkL - 3 * s), 22 * s);
        g.fillRect(cx + sideGap, sy + 50 * s, Math.max(4, blkR - 2 * s), 26 * s);

        // Cross-street / Arterial Road
        g.strokeStyle = '#1e293b';
        g.lineWidth = Math.max(5, (seg.type === 'junction' ? 14 : 11) * s);
        g.beginPath();
        g.moveTo(0, sy);
        g.lineTo(W, sy);
        g.stroke();

        // Diagonal feeder street for Aksaray's radial center feel
        if (seg.type === 'roundabout' || seg.type === 'junction') {
          g.strokeStyle = '#1e293b';
          g.lineWidth = Math.max(4, 8 * s);
          g.beginPath();
          g.moveTo(cx, sy);
          g.lineTo(W, sy - 64 * s);
          g.moveTo(cx, sy);
          g.lineTo(0, sy + 52 * s);
          g.stroke();
        }

        // Cross-street center dashed hint
        g.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(0, sy);
        g.lineTo(W, sy);
        g.stroke();

        // Roundabout ring (15 Temmuz Meydanı / Kültürpark Kavşağı)
        if (seg.type === 'roundabout') {
          g.fillStyle = '#1e293b';
          g.beginPath(); g.arc(cx, sy, Math.max(11, 22 * s), 0, Math.PI * 2); g.fill();
          g.strokeStyle = 'rgba(148, 163, 184, 0.4)';
          g.lineWidth = Math.max(1, 1.5 * s);
          g.stroke();
          g.fillStyle = '#0f291e';
          g.beginPath(); g.arc(cx, sy, Math.max(4.5, 9 * s), 0, Math.PI * 2); g.fill();
        }

        // Subtle landmark label (omitted on compact mobile square to keep radar crisp)
        if (!isCompact) {
          g.fillStyle = 'rgba(148, 163, 184, 0.65)';
          g.font = '700 8px "Segoe UI", sans-serif';
          g.textAlign = 'left';
          g.fillText(seg.poi, 8, sy - 10);
        }
      }

      // 2. Main Vertical Boulevard (Atatürk Bulvarı - 4 Lanes)
      g.fillStyle = '#243044';
      g.fillRect(cx - halfRoad, 0, roadW, H);

      // Road borders
      g.strokeStyle = 'rgba(226, 232, 240, 0.45)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(cx - halfRoad, 0); g.lineTo(cx - halfRoad, H);
      g.moveTo(cx + halfRoad, 0); g.lineTo(cx + halfRoad, H);
      g.stroke();

      // Double yellow center divider
      g.strokeStyle = 'rgba(250, 204, 21, 0.65)';
      g.lineWidth = Math.max(1, 1.4 * s);
      g.beginPath();
      g.moveTo(cx, 0); g.lineTo(cx, H);
      g.stroke();

      // GTA-style Glowing GPS Route Highlight ahead of player (lightweight dual-stroke instead of shadowBlur)
      const gpsOff = roadW * (8 / 34);
      g.strokeStyle = car.nitroActive ? 'rgba(56, 189, 248, 0.28)' : 'rgba(168, 85, 247, 0.28)';
      g.lineWidth = Math.max(4.5, 7.5 * (0.55 + 0.45 * s));
      g.beginPath();
      g.moveTo(cx + gpsOff, playerY);
      g.lineTo(cx + gpsOff, 0);
      g.stroke();

      g.strokeStyle = car.nitroActive ? 'rgba(56, 189, 248, 0.92)' : 'rgba(192, 132, 252, 0.90)';
      g.lineWidth = Math.max(2, 3.0 * (0.55 + 0.45 * s));
      g.beginPath();
      g.moveTo(cx + gpsOff, playerY);
      g.lineTo(cx + gpsOff, 0);
      g.stroke();

      // 3. Nearby Traffic Radar Blips
      const laneScale = (roadW * 0.44) / CFG.ROAD_HALF;
      const zScale = 0.85 * (0.65 + 0.35 * s);
      const blipScale = 0.72 + 0.28 * s;
      for (let i = 0; i < trafficPool.length; i++) {
        const tc = trafficPool[i];
        if (!tc.active) continue;
        const by = playerY + tc.z * zScale;
        if (by < -8 || by > H + 8) continue;
        const bx = cx + tc.x * laneScale;
        const isLongTir = tc.type.id === 'long_tir';
        const isTruck = tc.type.id === 'truck' || isLongTir;
        g.fillStyle = tc.oncoming ? '#f87171' : (isTruck ? '#fbbf24' : '#e2e8f0');
        const bw = (isTruck ? 4.4 : 3.2) * blipScale;
        const bh = (isLongTir ? 12.2 : (isTruck ? 8.5 : 5.2)) * blipScale;
        g.fillRect(bx - bw / 2, by - bh / 2, bw, bh);
      }

      // 3b. Online Opponent Fiat Egea Markers (distinct orange/purple/green chevrons — Zero-GC!)
      const arrowScale = 0.72 + 0.28 * s;
      if (onlineOpponents && onlineOpponents.length > 0) {
        for (let i = 0; i < onlineOpponents.length; i++) {
          const slot = onlineOpponents[i];
          if (!slot || !slot.active) continue;
          const bx = cx + slot.renderX * laneScale;
          const rawBy = playerY + slot.lastRelZ * zScale;
          const col = OPP_COLORS[slot.index % OPP_COLORS.length];

          if (rawBy >= 12 && rawBy <= H - 8) {
            g.save();
            g.translate(bx, rawBy);
            g.scale(arrowScale, arrowScale);
            g.fillStyle = col;
            g.globalAlpha = 0.28;
            g.beginPath();
            g.arc(0, 0, 8.2, 0, Math.PI * 2);
            g.fill();
            g.globalAlpha = 1;
            g.beginPath();
            g.moveTo(0, -6.5);
            g.lineTo(5.0, 5.0);
            g.lineTo(0, 2.4);
            g.lineTo(-5.0, 5.0);
            g.closePath();
            g.fill();
            g.strokeStyle = '#0f172a';
            g.lineWidth = 1.2;
            g.stroke();
            g.restore();
          } else {
            const atTop = rawBy < 12;
            const ey = atTop ? 10 : (H - 7);
            const dir = atTop ? -1 : 1;
            g.fillStyle = col;
            g.strokeStyle = '#0f172a';
            g.lineWidth = 1;
            g.beginPath();
            g.moveTo(bx, ey + dir * 4.5 * arrowScale);
            g.lineTo(bx - 4.0 * arrowScale, ey - dir * 3.2 * arrowScale);
            g.lineTo(bx + 4.0 * arrowScale, ey - dir * 3.2 * arrowScale);
            g.closePath();
            g.fill();
            g.stroke();
          }
        }
      }

      // 4. Player Directional Arrow (follows lateral car.x & steering yaw!)
      const px = cx + car.x * laneScale;
      const yaw = M.clamp(car.steer * 0.32, -0.35, 0.35);

      // Subtle radar pulse ring
      const pulse = (nowSec * 1.4) % 1;
      g.strokeStyle = `rgba(56, 189, 248, ${(1 - pulse) * 0.42})`;
      g.lineWidth = 1.3;
      g.beginPath();
      g.arc(px, playerY, (6 + pulse * 14) * arrowScale, 0, Math.PI * 2);
      g.stroke();

      // Directional GTA arrow (fast under-halo instead of shadowBlur)
      g.save();
      g.translate(px, playerY);
      g.rotate(yaw);
      g.scale(arrowScale, arrowScale);
      g.fillStyle = 'rgba(56, 189, 248, 0.34)';
      g.beginPath();
      g.arc(0, 0, 9.5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(0, -8.5);
      g.lineTo(6.2, 6.5);
      g.lineTo(0, 3.2);
      g.lineTo(-6.2, 6.5);
      g.closePath();
      g.fill();
      g.strokeStyle = '#0f172a';
      g.lineWidth = 1.2;
      g.stroke();
      g.restore();

      // 5. Top Compass 'N' badge
      const compR = isCompact ? 6.4 : 8.5;
      const compY = isCompact ? 8.5 : 11;
      g.fillStyle = 'rgba(2, 6, 23, 0.85)';
      g.beginPath();
      g.arc(cx, compY, compR, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      g.lineWidth = 1;
      g.stroke();
      g.fillStyle = '#f8fafc';
      g.font = isCompact ? '900 7.5px "Segoe UI", sans-serif' : '900 9px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('N', cx, compY + 0.4);

      // 6. Update active street / E-90 highway name ticker (dirty-checked)
      let labelText;
      if (car && car.highwayNightActive) {
        const hwNames = ['E-90 OTOYOLU • HASAN DAĞI', 'TUZ GÖLÜ DÜZLÜĞÜ • E-90', 'E-90 • KONYA / ANKARA'];
        const hwIdx = Math.floor(scrollPx / (segSpacing * 1.4)) % hwNames.length;
        labelText = '📍 ' + hwNames[hwIdx < 0 ? 0 : hwIdx];
      } else {
        const curSegIdx = Math.floor(scrollPx / segSpacing);
        const curSeg = AKSARAY_SEGMENTS[((curSegIdx % AKSARAY_SEGMENTS.length) + AKSARAY_SEGMENTS.length) % AKSARAY_SEGMENTS.length];
        labelText = '📍 ' + curSeg.name + ' • AKSARAY';
      }
      if (this.streetLabelEl && this._lastStreet !== labelText) {
        this._lastStreet = labelText;
        this.streetLabelEl.textContent = labelText;
      }
    }
  }

  CC.AksarayMinimap = AksarayMinimap;
})(window.CaddeCity = window.CaddeCity || {});
