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
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = this.canvas.getBoundingClientRect();
      this.w = Math.max(150, Math.round(rect.width || 196));
      this.h = Math.max(110, Math.round(rect.height || 136));
      this.canvas.width = Math.floor(this.w * this.dpr);
      this.canvas.height = Math.floor(this.h * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    render(car, trafficPool, nowSec) {
      const g = this.ctx;
      const W = this.w, H = this.h;
      const cx = W * 0.5;
      const playerY = H * 0.72;

      // 1. Tactical GTA dark map background
      g.fillStyle = '#09101d';
      g.fillRect(0, 0, W, H);

      // Subtle map block grid (Aksaray city blocks)
      const distMeters = car.trip * 1000;
      const pxPerMeter = 1.05;
      const scrollPx = distMeters * pxPerMeter;
      const segSpacing = 170;

      // Subtle stylized Uluırmak stream curving on the far right
      g.save();
      g.strokeStyle = 'rgba(14, 116, 144, 0.34)';
      g.lineWidth = 10;
      g.lineCap = 'round';
      g.beginPath();
      for (let y = -16; y <= H + 16; y += 16) {
        const wy = y - scrollPx * 0.6;
        const rx = W - 14 + Math.sin(wy * 0.018) * 10;
        if (y === -16) g.moveTo(rx, y);
        else g.lineTo(rx, y);
      }
      g.stroke();
      g.restore();

      // Secondary urban street grid & green parks (Kültürpark / Kılıçarslan)
      const firstSegIdx = Math.floor((scrollPx - H) / segSpacing) - 1;
      const lastSegIdx = Math.ceil((scrollPx + H) / segSpacing) + 1;

      for (let idx = firstSegIdx; idx <= lastSegIdx; idx++) {
        const seg = AKSARAY_SEGMENTS[((idx % AKSARAY_SEGMENTS.length) + AKSARAY_SEGMENTS.length) % AKSARAY_SEGMENTS.length];
        const sy = playerY - (idx * segSpacing - scrollPx);
        if (sy < -80 || sy > H + 80) continue;

        // Park patches (Kültürpark / Kılıçarslan Parkı)
        if (seg.park === 'left') {
          g.fillStyle = 'rgba(21, 128, 61, 0.25)';
          g.fillRect(8, sy - 62, cx - 34, 46);
        } else if (seg.park === 'right') {
          g.fillStyle = 'rgba(21, 128, 61, 0.25)';
          g.fillRect(cx + 26, sy - 58, W - cx - 44, 44);
        }

        // Building footprint blocks along Aksaray avenues
        g.fillStyle = 'rgba(30, 41, 59, 0.62)';
        g.fillRect(14, sy + 14, cx - 40, 26);
        g.fillRect(cx + 26, sy + 16, W - cx - 44, 24);
        g.fillRect(18, sy + 52, cx - 44, 22);
        g.fillRect(cx + 26, sy + 50, W - cx - 46, 26);

        // Cross-street / Arterial Road
        g.strokeStyle = '#1e293b';
        g.lineWidth = seg.type === 'junction' ? 14 : 11;
        g.beginPath();
        g.moveTo(0, sy);
        g.lineTo(W, sy);
        g.stroke();

        // Diagonal feeder street for Aksaray's radial center feel
        if (seg.type === 'roundabout' || seg.type === 'junction') {
          g.strokeStyle = '#1e293b';
          g.lineWidth = 8;
          g.beginPath();
          g.moveTo(cx, sy);
          g.lineTo(W, sy - 64);
          g.moveTo(cx, sy);
          g.lineTo(0, sy + 52);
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
          g.beginPath(); g.arc(cx, sy, 22, 0, Math.PI * 2); g.fill();
          g.strokeStyle = 'rgba(148, 163, 184, 0.4)';
          g.lineWidth = 1.5;
          g.stroke();
          g.fillStyle = '#0f291e';
          g.beginPath(); g.arc(cx, sy, 9, 0, Math.PI * 2); g.fill();
        }

        // Subtle landmark label
        g.fillStyle = 'rgba(148, 163, 184, 0.65)';
        g.font = '700 8px "Segoe UI", sans-serif';
        g.textAlign = 'left';
        g.fillText(seg.poi, 8, sy - 10);
      }

      // 2. Main Vertical Boulevard (Atatürk Bulvarı - 4 Lanes)
      const roadW = 34;
      g.fillStyle = '#243044';
      g.fillRect(cx - roadW / 2, 0, roadW, H);

      // Road borders
      g.strokeStyle = 'rgba(226, 232, 240, 0.45)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(cx - roadW / 2, 0); g.lineTo(cx - roadW / 2, H);
      g.moveTo(cx + roadW / 2, 0); g.lineTo(cx + roadW / 2, H);
      g.stroke();

      // Double yellow center divider
      g.strokeStyle = 'rgba(250, 204, 21, 0.65)';
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(cx, 0); g.lineTo(cx, H);
      g.stroke();

      // GTA-style Glowing GPS Route Highlight ahead of player (lightweight dual-stroke instead of shadowBlur)
      g.strokeStyle = car.nitroActive ? 'rgba(56, 189, 248, 0.28)' : 'rgba(168, 85, 247, 0.28)';
      g.lineWidth = 7.5;
      g.beginPath();
      g.moveTo(cx + 8, playerY);
      g.lineTo(cx + 8, 0);
      g.stroke();

      g.strokeStyle = car.nitroActive ? 'rgba(56, 189, 248, 0.92)' : 'rgba(192, 132, 252, 0.90)';
      g.lineWidth = 3.0;
      g.beginPath();
      g.moveTo(cx + 8, playerY);
      g.lineTo(cx + 8, 0);
      g.stroke();

      // 3. Nearby Traffic Radar Blips
      const laneScale = (roadW * 0.44) / CFG.ROAD_HALF;
      const zScale = 0.85; // 1 meter in Z -> 0.85px on radar
      for (let i = 0; i < trafficPool.length; i++) {
        const tc = trafficPool[i];
        if (!tc.active) continue;
        const by = playerY + tc.z * zScale;
        if (by < -8 || by > H + 8) continue;
        const bx = cx + tc.x * laneScale;
        const isTruck = tc.type.id === 'truck';
        g.fillStyle = tc.oncoming ? '#f87171' : (isTruck ? '#fbbf24' : '#e2e8f0');
        const bw = isTruck ? 4.4 : 3.2;
        const bh = isTruck ? 8.5 : 5.2;
        g.fillRect(bx - bw / 2, by - bh / 2, bw, bh);
      }

      // 4. Player Directional Arrow (follows lateral car.x & steering yaw!)
      const px = cx + car.x * laneScale;
      const yaw = M.clamp(car.steer * 0.32, -0.35, 0.35);

      // Subtle radar pulse ring
      const pulse = (nowSec * 1.4) % 1;
      g.strokeStyle = `rgba(56, 189, 248, ${(1 - pulse) * 0.42})`;
      g.lineWidth = 1.4;
      g.beginPath();
      g.arc(px, playerY, 6 + pulse * 14, 0, Math.PI * 2);
      g.stroke();

      // Directional GTA arrow (fast under-halo instead of shadowBlur)
      g.save();
      g.translate(px, playerY);
      g.rotate(yaw);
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
      g.fillStyle = 'rgba(2, 6, 23, 0.85)';
      g.beginPath();
      g.arc(cx, 11, 8.5, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      g.lineWidth = 1;
      g.stroke();
      g.fillStyle = '#f8fafc';
      g.font = '900 9px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('N', cx, 11.5);

      // 6. Update active Aksaray street name ticker (dirty-checked)
      const curSegIdx = Math.floor(scrollPx / segSpacing);
      const curSeg = AKSARAY_SEGMENTS[((curSegIdx % AKSARAY_SEGMENTS.length) + AKSARAY_SEGMENTS.length) % AKSARAY_SEGMENTS.length];
      if (this.streetLabelEl && this._lastStreet !== curSeg.name) {
        this._lastStreet = curSeg.name;
        this.streetLabelEl.textContent = '📍 ' + curSeg.name + ' • AKSARAY';
      }
    }
  }

  CC.AksarayMinimap = AksarayMinimap;
})(window.CaddeCity = window.CaddeCity || {});
