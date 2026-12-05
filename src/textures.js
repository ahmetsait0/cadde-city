(function (CC) {
  'use strict';

  class TextureFactory {
    constructor(renderer) {
      this.maxAniso = (renderer.capabilities && renderer.capabilities.getMaxAnisotropy)
        ? renderer.capabilities.getMaxAnisotropy()
        : 1;
      this.signCache = new Map();
      this.plateCache = new Map();
      this.facadeCache = new Map();
      this._shadowTex = null;
      this._wheelRimTex = null;
      this._lampHaloTex = null;
      this._smokePuffTex = null;
    }

    crisp(tex, isColor = true) {
      if (isColor && THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
      tex.anisotropy = Math.min(8, this.maxAniso);
      return tex;
    }

    makeAsphaltTexture() {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 512;
      const g = c.getContext('2d');
      g.fillStyle = '#20242d';
      g.fillRect(0, 0, 512, 512);

      // Fine asphalt aggregate grain
      for (let i = 0; i < 5200; i++) {
        const v = 24 + Math.floor(Math.random() * 26);
        g.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
        g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
      }

      // Tire wear tracks per lane
      g.fillStyle = 'rgba(10, 12, 18, 0.38)';
      [68, 196, 316, 444].forEach(x => {
        g.fillRect(x - 16, 0, 11, 512);
        g.fillRect(x + 5, 0, 11, 512);
      });

      // Crisp edge lines
      g.fillStyle = '#e2e8f0';
      g.fillRect(8, 0, 6, 512);
      g.fillRect(498, 0, 6, 512);

      // Double yellow center divider + subtle amber cats-eyes
      g.fillStyle = '#facc15';
      g.fillRect(250, 0, 4, 512);
      g.fillRect(258, 0, 4, 512);
      g.fillStyle = '#fef08a';
      for (let y = 32; y < 512; y += 128) {
        g.fillRect(253, y, 6, 8);
      }

      // Dashed white lane dividers
      g.fillStyle = '#f8fafc';
      for (let y = 16; y < 512; y += 96) {
        g.fillRect(128, y, 5, 48);
        g.fillRect(380, y, 5, 48);
      }

      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1, 22);
      return this.crisp(tex, false);
    }

    makeSidewalkTexture() {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#64748b';
      g.fillRect(0, 0, 256, 256);
      g.strokeStyle = '#475569';
      g.lineWidth = 2;
      for (let y = 0; y < 256; y += 32) {
        g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke();
      }
      for (let x = 0; x < 256; x += 32) {
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke();
      }
      g.fillStyle = '#eab308';
      g.fillRect(28, 0, 14, 256);
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1, 24);
      return this.crisp(tex, false);
    }

    makeCurbTexture() {
      const c = document.createElement('canvas');
      c.width = 64; c.height = 512;
      const g = c.getContext('2d');
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 === 0 ? '#dc2626' : '#f8fafc';
        g.fillRect(0, i * 64, 64, 64);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1, 24);
      return this.crisp(tex, true);
    }

    getSignTexture(venue) {
      if (this.signCache.has(venue.name)) return this.signCache.get(venue.name);
      const c = document.createElement('canvas');
      c.width = 512; c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = venue.bg;
      g.fillRect(0, 0, 512, 128);
      g.strokeStyle = venue.glow;
      g.lineWidth = 8;
      g.strokeRect(8, 8, 496, 112);
      g.shadowColor = venue.glow;
      g.shadowBlur = 18;
      g.fillStyle = '#ffffff';
      // Auto-fit font size so longer venue names like "Terapi Okey Salonu" stay crisp inside border
      let fontSize = 44;
      g.font = `900 ${fontSize}px "Segoe UI", sans-serif`;
      const label = venue.name.toLocaleUpperCase('tr-TR');
      while (fontSize > 20 && g.measureText(label).width > 456) {
        fontSize -= 2;
        g.font = `900 ${fontSize}px "Segoe UI", sans-serif`;
      }
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(label, 256, 66);
      const tex = this.crisp(new THREE.CanvasTexture(c));
      this.signCache.set(venue.name, tex);
      return tex;
    }

    // Procedural alpha-tested upper-building window grid (replaces ~560 separate window draw calls with 28 single planes!)
    getFacadeWindowTexture(variant = 0, weatherMode = 'sunny') {
      const key = `${variant}_${weatherMode}`;
      if (this.facadeCache.has(key)) return this.facadeCache.get(key);

      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const g = c.getContext('2d');
      g.clearRect(0, 0, 256, 256);

      const palettes = {
        sunny: { warm: '#64748b', cool: '#475569', dark: '#1e293b', hi: 'rgba(226, 232, 240, 0.28)' },
        snow:  { warm: '#fde68a', cool: '#93c5fd', dark: '#1e293b', hi: 'rgba(255, 255, 255, 0.22)' },
        storm: { warm: '#fcd34d', cool: '#7dd3fc', dark: '#0f172a', hi: 'rgba(224, 242, 254, 0.18)' },
        night: { warm: '#fbbf24', cool: '#38bdf8', dark: '#0f172a', hi: 'rgba(254, 243, 199, 0.24)' }
      };
      const pal = palettes[weatherMode] || palettes.sunny;

      // 4 columns x 2 floors per tile
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 4; col++) {
          const wx = col * 64 + 14;
          const wy = row * 128 + 26;
          const ww = 36;
          const wh = 74;

          // Outer architectural window frame & sill
          g.fillStyle = '#0f172a';
          g.fillRect(wx - 3, wy - 3, ww + 6, wh + 8);
          g.fillStyle = '#334155';
          g.fillRect(wx - 4, wy + wh + 2, ww + 8, 5);

          // Glass fill (deterministic warm / cool / dark pattern per variant)
          const mod = (variant * 3 + col * 5 + row * 7) % 4;
          g.fillStyle = mod === 0 ? pal.dark : (mod === 2 ? pal.cool : pal.warm);
          g.fillRect(wx, wy, ww, wh);

          // Subtle glass sheen diagonal
          g.fillStyle = pal.hi;
          g.beginPath();
          g.moveTo(wx + 2, wy + 2);
          g.lineTo(wx + 18, wy + 2);
          g.lineTo(wx + 2, wy + 34);
          g.closePath();
          g.fill();

          // Window mullions
          g.fillStyle = '#1e293b';
          g.fillRect(wx + Math.floor(ww * 0.5) - 1, wy, 2, wh);
          g.fillRect(wx, wy + Math.floor(wh * 0.45), ww, 2);
        }
      }

      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      this.crisp(tex, true);
      this.facadeCache.set(key, tex);
      return tex;
    }

    getLicensePlateTexture(plateText) {
      if (this.plateCache.has(plateText)) return this.plateCache.get(plateText);
      const c = document.createElement('canvas');
      c.width = 256; c.height = 64;
      const g = c.getContext('2d');
      g.fillStyle = '#f8fafc';
      g.fillRect(0, 0, 256, 64);
      g.strokeStyle = '#0f172a';
      g.lineWidth = 4;
      g.strokeRect(2, 2, 252, 60);
      // TR blue strip
      g.fillStyle = '#1d4ed8';
      g.fillRect(4, 4, 28, 56);
      g.fillStyle = '#ffffff';
      g.font = '900 15px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('TR', 18, 44);
      // Plate characters
      g.fillStyle = '#0f172a';
      g.font = '900 34px "Segoe UI", monospace';
      g.fillText(plateText, 144, 34);
      const tex = this.crisp(new THREE.CanvasTexture(c));
      this.plateCache.set(plateText, tex);
      return tex;
    }

    getShadowTexture() {
      if (this._shadowTex) return this._shadowTex;
      const c = document.createElement('canvas');
      c.width = 128; c.height = 256;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(64, 128, 12, 64, 128, 62);
      grd.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
      grd.addColorStop(0.6, 'rgba(0, 0, 0, 0.42)');
      grd.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 128, 256);
      this._shadowTex = new THREE.CanvasTexture(c);
      return this._shadowTex;
    }

    getWheelRimTexture() {
      if (this._wheelRimTex) return this._wheelRimTex;
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#111827';
      g.fillRect(0, 0, 128, 128);
      // Tire outer sidewall
      g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fillStyle = '#0f131a'; g.fill();
      // Alloy rim circle
      g.beginPath(); g.arc(64, 64, 42, 0, Math.PI * 2); g.fillStyle = '#334155'; g.fill();
      g.strokeStyle = '#cbd5e1'; g.lineWidth = 4; g.stroke();
      // 5 sport spokes
      g.strokeStyle = '#e2e8f0'; g.lineWidth = 7; g.lineCap = 'round';
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        g.beginPath();
        g.moveTo(64, 64);
        g.lineTo(64 + Math.cos(a) * 38, 64 + Math.sin(a) * 38);
        g.stroke();
      }
      // Red brake caliper / center hub
      g.beginPath(); g.arc(64, 64, 11, 0, Math.PI * 2); g.fillStyle = '#dc2626'; g.fill();
      g.beginPath(); g.arc(64, 64, 5, 0, Math.PI * 2); g.fillStyle = '#f8fafc'; g.fill();
      this._wheelRimTex = this.crisp(new THREE.CanvasTexture(c));
      return this._wheelRimTex;
    }

    getLampHaloTexture() {
      if (this._lampHaloTex) return this._lampHaloTex;
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
      grd.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
      grd.addColorStop(0.35, 'rgba(251, 191, 36, 0.45)');
      grd.addColorStop(1, 'rgba(251, 191, 36, 0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 128, 128);
      this._lampHaloTex = new THREE.CanvasTexture(c);
      return this._lampHaloTex;
    }

    getSmokePuffTexture() {
      if (this._smokePuffTex) return this._smokePuffTex;
      const c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(32, 32, 2, 32, 32, 30);
      grd.addColorStop(0, 'rgba(226, 232, 240, 0.65)');
      grd.addColorStop(0.45, 'rgba(203, 213, 225, 0.28)');
      grd.addColorStop(1, 'rgba(148, 163, 184, 0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 64);
      this._smokePuffTex = new THREE.CanvasTexture(c);
      return this._smokePuffTex;
    }

    makeTaxiSignTexture() {
      const c = document.createElement('canvas');
      c.width = 192; c.height = 64;
      const g = c.getContext('2d');
      g.fillStyle = '#facc15';
      g.fillRect(0, 0, 192, 64);
      g.strokeStyle = '#111827'; g.lineWidth = 4; g.strokeRect(2, 2, 188, 60);
      g.fillStyle = '#111827';
      g.font = '900 36px "Segoe UI", sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('TAKSİ', 96, 34);
      return this.crisp(new THREE.CanvasTexture(c));
    }

    makeTruckRearTexture() {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#e2e8f0';
      g.fillRect(0, 0, 256, 256);
      // Center seam
      g.strokeStyle = '#94a3b8'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(128, 10); g.lineTo(128, 220); g.stroke();
      g.strokeRect(8, 8, 240, 240);
      // Reflective red/yellow hazard chevron bars
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 === 0 ? '#ef4444' : '#facc15';
        g.fillRect(16 + i * 28, 214, 24, 24);
      }
      g.fillStyle = '#334155';
      g.font = '900 22px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.fillText('LOJİSTİK', 128, 96);
      g.fillStyle = '#dc2626';
      g.font = 'bold 16px monospace';
      g.fillText('UZUN ARAÇ • 80 KM', 128, 132);
      return this.crisp(new THREE.CanvasTexture(c));
    }

    makeFiatLogoTexture() {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      g.clearRect(0, 0, 256, 256);
      const ring = g.createLinearGradient(0, 0, 256, 256);
      ring.addColorStop(0, '#f8fafc');
      ring.addColorStop(0.5, '#94a3b8');
      ring.addColorStop(1, '#f1f5f9');
      g.beginPath(); g.arc(128, 128, 122, 0, Math.PI * 2);
      g.fillStyle = ring; g.fill();
      const bg = g.createRadialGradient(128, 96, 20, 128, 128, 108);
      bg.addColorStop(0, '#dc2626');
      bg.addColorStop(1, '#7f1d1d');
      g.beginPath(); g.arc(128, 128, 106, 0, Math.PI * 2);
      g.fillStyle = bg; g.fill();
      g.fillStyle = '#f8fafc';
      g.font = '900 72px Georgia, serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('FIAT', 128, 134);
      return this.crisp(new THREE.CanvasTexture(c));
    }

    makeWarwickTexture() {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 340;
      const g = c.getContext('2d');
      const bg = g.createRadialGradient(310, 140, 20, 260, 170, 320);
      bg.addColorStop(0, '#14532d');
      bg.addColorStop(0.45, '#0c1f17');
      bg.addColorStop(1, '#05080a');
      g.fillStyle = bg; g.fillRect(0, 0, 512, 340);

      g.fillStyle = 'rgba(34, 197, 94, 0.16)';
      for (let i = 0; i < 6; i++) {
        g.beginPath(); g.arc(90 + i * 78, 80 + (i % 2) * 50, 70, 0, Math.PI * 2); g.fill();
      }
      const tankGrad = g.createLinearGradient(290, 20, 390, 130);
      tankGrad.addColorStop(0, '#4ade80'); tankGrad.addColorStop(0.5, '#16a34a'); tankGrad.addColorStop(1, '#052e16');
      g.fillStyle = '#451a03'; g.fillRect(298, 28, 78, 86);
      g.fillStyle = tankGrad; g.fillRect(308, 36, 58, 66);
      g.strokeStyle = '#22c55e'; g.lineWidth = 8;
      g.beginPath(); g.moveTo(306, 62); g.quadraticCurveTo(255, 35, 220, 95); g.stroke();

      g.fillStyle = '#0f171a';
      g.beginPath(); g.moveTo(150, 330); g.quadraticCurveTo(180, 120, 340, 105); g.quadraticCurveTo(460, 120, 480, 330); g.closePath(); g.fill();

      const brGrad = g.createLinearGradient(70, 70, 210, 280);
      brGrad.addColorStop(0, '#a16207'); brGrad.addColorStop(0.5, '#713f12'); brGrad.addColorStop(1, '#291506');
      g.fillStyle = brGrad;
      g.beginPath(); g.moveTo(95, 55); g.lineTo(225, 85); g.lineTo(245, 235); g.lineTo(118, 255); g.closePath(); g.fill();
      const vial = g.createLinearGradient(155, 110, 210, 220);
      vial.addColorStop(0, '#86efac'); vial.addColorStop(0.5, '#22c55e'); vial.addColorStop(1, '#14532d');
      g.fillStyle = vial; g.fillRect(156, 118, 44, 96);
      g.strokeStyle = '#ca8a04'; g.lineWidth = 5; g.strokeRect(156, 118, 44, 96);

      g.fillStyle = '#eab308';
      [[118, 248, 72, 315], [156, 252, 128, 326], [198, 248, 192, 325], [234, 236, 256, 308]].forEach(([x1, y1, x2, y2]) => {
        g.beginPath(); g.moveTo(x1 - 12, y1); g.lineTo(x1 + 12, y1); g.lineTo(x2, y2); g.closePath(); g.fill();
      });

      g.fillStyle = '#111827';
      g.beginPath(); g.moveTo(300, 150); g.lineTo(290, 56); g.lineTo(342, 128); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(378, 148); g.lineTo(465, 58); g.lineTo(418, 170); g.closePath(); g.fill();
      g.strokeStyle = '#ef4444'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(395, 138); g.lineTo(460, 64); g.stroke();

      g.fillStyle = '#131c24';
      g.beginPath(); g.ellipse(348, 190, 62, 54, 0.15, 0, Math.PI * 2); g.fill();

      g.shadowColor = '#ef4444'; g.shadowBlur = 16; g.fillStyle = '#ff2a2a';
      g.beginPath(); g.moveTo(312, 180); g.lineTo(336, 186); g.lineTo(318, 194); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(378, 186); g.lineTo(352, 191); g.lineTo(372, 199); g.closePath(); g.fill();
      g.shadowBlur = 0;

      g.fillStyle = '#fef08a';
      for (let i = 0; i < 6; i++) {
        const dx = 310 + i * 11;
        g.beginPath(); g.moveTo(dx, 218); g.lineTo(dx + 5, 234 + (i % 2) * 5); g.lineTo(dx + 10, 218); g.closePath(); g.fill();
      }
      g.fillStyle = 'rgba(0, 0, 0, 0.55)'; g.fillRect(0, 306, 512, 34);
      g.fillStyle = '#4ade80'; g.font = 'bold 16px sans-serif'; g.fillText('WARWICK // ZAUN', 14, 328);
      return this.crisp(new THREE.CanvasTexture(c));
    }

    makePerfLeatherTexture() {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 64;
      const g = c.getContext('2d');
      g.fillStyle = '#23262d'; g.fillRect(0, 0, 128, 64);
      g.fillStyle = '#0b0c0f';
      for (let py = 4; py < 64; py += 8) {
        for (let px = (py % 16 === 4 ? 4 : 8); px < 128; px += 8) {
          g.beginPath(); g.arc(px, py, 1.6, 0, Math.PI * 2); g.fill();
        }
      }
      const tex = this.crisp(new THREE.CanvasTexture(c));
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(6, 2);
      return tex;
    }

    makeSpokePanelTexture(isLeft) {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 140;
      const g = c.getContext('2d');
      g.fillStyle = '#07080b'; g.fillRect(0, 0, 256, 140);
      const labels = isLeft ? ['VOL+', '▶▶', 'VOL−', '◀◀'] : ['SET+', 'RES', 'SET−', 'CC'];
      labels.forEach((lb, i) => {
        const bx = 14 + (i % 2) * 120, by = 14 + Math.floor(i / 2) * 62;
        const grd = g.createLinearGradient(bx, by, bx, by + 50);
        grd.addColorStop(0, '#2a2f3a'); grd.addColorStop(1, '#14171d');
        g.fillStyle = grd;
        g.beginPath();
        if (g.roundRect) g.roundRect(bx, by, 108, 50, 12); else g.rect(bx, by, 108, 50);
        g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.14)'; g.lineWidth = 2; g.stroke();
        g.fillStyle = '#e5e7eb'; g.font = 'bold 26px "Segoe UI", sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(lb, bx + 54, by + 27);
      });
      return this.crisp(new THREE.CanvasTexture(c));
    }

    makeDeckBtnTexture(glyph) {
      const c = document.createElement('canvas'); c.width = 64; c.height = 40;
      const g = c.getContext('2d');
      g.fillStyle = '#d9dde5'; g.fillRect(0, 0, 64, 40);
      g.fillStyle = '#0b0d12'; g.font = 'bold 24px "Segoe UI", sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(glyph, 32, 21);
      return this.crisp(new THREE.CanvasTexture(c));
    }

    makeShiftPatternTexture() {
      const c = document.createElement('canvas'); c.width = 160; c.height = 160;
      const g = c.getContext('2d');
      const bg = g.createRadialGradient(64, 54, 8, 80, 80, 84);
      bg.addColorStop(0, '#1f2430'); bg.addColorStop(1, '#030407');
      g.fillStyle = bg; g.beginPath(); g.arc(80, 80, 80, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#e5e7eb'; g.lineWidth = 5; g.lineCap = 'round';
      g.beginPath();
      g.moveTo(34, 80); g.lineTo(126, 80);
      [34, 66, 94, 126].forEach(x => { g.moveTo(x, 44); g.lineTo(x, 116); });
      g.stroke();
      g.fillStyle = '#f8fafc'; g.font = 'bold 24px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('1', 66, 32); g.fillText('3', 94, 32); g.fillText('5', 126, 32);
      g.fillText('2', 66, 130); g.fillText('4', 94, 130); g.fillText('6', 126, 130);
      g.fillStyle = '#ef4444'; g.fillText('R', 34, 32);
      return this.crisp(new THREE.CanvasTexture(c));
    }
  }

  CC.TextureFactory = TextureFactory;
})(window.CaddeCity = window.CaddeCity || {});
