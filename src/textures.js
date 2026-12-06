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
      this.skyCache = new Map();
      this.wallCache = new Map();
      this.awningCache = new Map();
      this.shopfrontCache = new Map();
      this.trafficSignCache = new Map();
      this.menuBoardCache = new Map();
      this.gantryCache = new Map();
      this._shadowTex = null;
      this._steppeTex = null;
      this._contactShadowTex = null;
      this._asphaltBumpTex = null;
      this._wheelRimTex = null;
      this._rimCache = new Map();
      this._lampHaloTex = null;
      this._smokePuffTex = null;
    }

    crisp(tex, isColor = true) {
      if (isColor && THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
      tex.anisotropy = Math.min(8, this.maxAniso);
      return tex;
    }

    // Procedural 360° Gradient Sky Dome Texture (cached per weather mode — Art of Rally daylight/sunset/storm/night palette)
    getSkyDomeTexture(weatherMode = 'sunny') {
      if (this.skyCache.has(weatherMode)) return this.skyCache.get(weatherMode);
      const c = document.createElement('canvas');
      c.width = 512; c.height = 256;
      const g = c.getContext('2d');

      const grad = g.createLinearGradient(0, 0, 0, 256);
      if (weatherMode === 'sunny') {
        // Tailored for 1st-person windshield elevation band (0°..+16° sits at y=0.50..0.41)
        grad.addColorStop(0.00, '#1049a6'); // Deep cobalt zenith
        grad.addColorStop(0.24, '#1e6fd1'); // Rich cerulean upper sky
        grad.addColorStop(0.39, '#3d98e6'); // Vivid Art-of-Rally azure (upper windshield!)
        grad.addColorStop(0.455, '#7cc3f2'); // Crisp mid-sky blue
        grad.addColorStop(0.488, '#d4e9f7'); // Soft horizon atmosphere
        grad.addColorStop(0.506, '#fae4c4'); // Warm sunlit Anatolian horizon glow
        grad.addColorStop(0.545, '#dad4c8'); // Ground-horizon blend
        grad.addColorStop(1.00, '#8d99a6');
      } else if (weatherMode === 'snow') {
        grad.addColorStop(0.00, '#5a728f');
        grad.addColorStop(0.34, '#8fa6be');
        grad.addColorStop(0.47, '#ccd8e6');
        grad.addColorStop(0.52, '#e2e9f2');
        grad.addColorStop(0.66, '#cbd5e1');
        grad.addColorStop(1.00, '#94a3b8');
      } else if (weatherMode === 'storm') {
        grad.addColorStop(0.00, '#070e1c');
        grad.addColorStop(0.32, '#132036');
        grad.addColorStop(0.46, '#23344d');
        grad.addColorStop(0.51, '#31445e');
        grad.addColorStop(0.62, '#1a2436');
        grad.addColorStop(1.00, '#0f172a');
      } else if (weatherMode === 'e90_night') {
        // E-90 Aksaray Exit / Hasan Dağı Moonlit Night: deep velvety indigo zenith + silvery moon-haze horizon behind mountain silhouette
        grad.addColorStop(0.00, '#01040c');
        grad.addColorStop(0.28, '#040b1e');
        grad.addColorStop(0.41, '#0b1838');
        grad.addColorStop(0.475, '#192f5c'); // Crisp moonlit rim contrast right behind Büyük & Küçük Hasan Dağı!
        grad.addColorStop(0.508, '#213a66');
        grad.addColorStop(0.545, '#111d36');
        grad.addColorStop(0.66, '#070d1c');
        grad.addColorStop(1.00, '#03060f');
      } else {
        // Night: velvety deep indigo sky + subtle warm Aksaray city glow along horizon
        grad.addColorStop(0.00, '#02040b');
        grad.addColorStop(0.34, '#050c1f');
        grad.addColorStop(0.45, '#0f1c3a');
        grad.addColorStop(0.495, '#272440'); // Subtle warm city bounce right on horizon
        grad.addColorStop(0.53, '#17192d');
        grad.addColorStop(0.62, '#090e1c');
        grad.addColorStop(1.00, '#04070e');
      }
      g.fillStyle = grad;
      g.fillRect(0, 0, 512, 256);

      if (weatherMode === 'sunny') {
        // Warm golden sun glow peeking in front-right daylight sky (u≈0.71, elev≈+9°)
        const sx = 364, sy = 115;
        const sunHalo = g.createRadialGradient(sx, sy, 3, sx, sy, 58);
        sunHalo.addColorStop(0.0, 'rgba(255, 253, 236, 0.94)');
        sunHalo.addColorStop(0.18, 'rgba(255, 241, 198, 0.55)');
        sunHalo.addColorStop(0.52, 'rgba(255, 224, 168, 0.18)');
        sunHalo.addColorStop(1.0, 'rgba(255, 224, 168, 0)');
        g.fillStyle = sunHalo;
        g.fillRect(sx - 60, sy - 60, 120, 120);
      } else if (weatherMode === 'night' || weatherMode === 'e90_night') {
        // Crisp deterministic starfield including windshield elevation band (y=68..122)
        const starCount = weatherMode === 'e90_night' ? 300 : 220;
        for (let i = 0; i < starCount; i++) {
          const sx = ((i * 197 + 31) % 512);
          const sy = (i < 150)
            ? (66 + ((i * 37 + 11) % 52))
            : ((i * 83 + 17) % 116);
          const sz = (i % 7 === 0) ? 1.9 : 1.1;
          const alpha = (weatherMode === 'e90_night' ? 0.50 : 0.42) + ((i * 41) % 50) / 100;
          g.fillStyle = `rgba(232, 244, 255, ${Math.min(1, alpha).toFixed(2)})`;
          g.fillRect(sx, sy, sz, sz);
        }
        if (weatherMode === 'e90_night') {
          // Luminous silver-blue Anatolian full moon & atmospheric halo high above Küçük Hasan Dağı (front-left sky)
          const mx = 408, my = 96;
          const mHalo = g.createRadialGradient(mx, my, 4, mx, my, 52);
          mHalo.addColorStop(0.0, 'rgba(241, 248, 255, 0.96)');
          mHalo.addColorStop(0.16, 'rgba(219, 234, 254, 0.62)');
          mHalo.addColorStop(0.45, 'rgba(147, 197, 253, 0.18)');
          mHalo.addColorStop(1.0, 'rgba(147, 197, 253, 0)');
          g.fillStyle = mHalo;
          g.fillRect(mx - 54, my - 54, 108, 108);
          g.beginPath();
          g.arc(mx, my, 7.5, 0, Math.PI * 2);
          g.fillStyle = '#f8fafc';
          g.fill();
        }
      } else if (weatherMode === 'storm') {
        // Subtle brooding low-poly cloud streaks
        g.fillStyle = 'rgba(15, 23, 42, 0.35)';
        for (let i = 0; i < 14; i++) {
          g.fillRect((i * 47) % 480, 42 + (i % 5) * 14, 70 + (i % 4) * 24, 10);
        }
      }

      const tex = new THREE.CanvasTexture(c);
      if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
      this.skyCache.set(weatherMode, tex);
      return tex;
    }

    makeAsphaltTexture() {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 1024;
      const g = c.getContext('2d');

      // Base warm-charcoal asphalt (avoids cold flat grey)
      g.fillStyle = '#252932';
      g.fillRect(0, 0, 512, 1024);

      // Subtle gutter concrete aprons on far left & right edges
      g.fillStyle = '#333945';
      g.fillRect(0, 0, 18, 1024);
      g.fillRect(494, 0, 18, 1024);

      // Multi-scale aggregate asphalt grain noise (warm & cool mineral flecks)
      for (let i = 0; i < 11500; i++) {
        const v = 26 + ((i * 29 + Math.floor(Math.random() * 19)) % 34);
        const warm = (i % 4 === 0) ? 3 : 0;
        g.fillStyle = `rgb(${v + warm},${v + 2},${v + 5})`;
        const sz = (i % 7 === 0) ? 3 : 2;
        g.fillRect(Math.random() * 512, Math.random() * 1024, sz, sz);
      }

      // Subtle longitudinal paving seam & occasional tar patch crack lines
      g.strokeStyle = 'rgba(14, 17, 23, 0.45)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(128, 0); g.lineTo(128, 1024);
      g.moveTo(384, 0); g.lineTo(384, 1024);
      g.stroke();

      // Subtle darker polished tire tracks along all 4 lanes
      [68, 194, 318, 444].forEach(x => {
        const tg = g.createLinearGradient(x - 26, 0, x + 26, 0);
        tg.addColorStop(0.0, 'rgba(12, 14, 20, 0)');
        tg.addColorStop(0.25, 'rgba(12, 14, 20, 0.32)');
        tg.addColorStop(0.45, 'rgba(12, 14, 20, 0.08)');
        tg.addColorStop(0.75, 'rgba(12, 14, 20, 0.32)');
        tg.addColorStop(1.0, 'rgba(12, 14, 20, 0)');
        g.fillStyle = tg;
        g.fillRect(x - 26, 0, 52, 1024);
      });

      // Roadside Storm-Drain Grates (Yağmur Suyu Mazgalları) along left & right gutters
      const drawDrainGrate = (gx, gy) => {
        g.fillStyle = '#181c24';
        g.fillRect(gx, gy, 15, 42);
        g.strokeStyle = '#525b6c';
        g.lineWidth = 2;
        g.strokeRect(gx, gy, 15, 42);
        g.fillStyle = '#090b10';
        for (let sy = gy + 4; sy < gy + 38; sy += 6) {
          g.fillRect(gx + 2, sy, 11, 3);
        }
      };
      [180, 692].forEach(gy => {
        drawDrainGrate(3, gy);
        drawDrainGrate(494, gy);
      });

      // Crisp weathered white outer shoulder lines
      g.fillStyle = '#e5e9f0';
      g.fillRect(18, 0, 6, 1024);
      g.fillRect(488, 0, 6, 1024);

      // Double golden-yellow center divider + recessed amber reflective cats-eyes
      g.fillStyle = '#eab308';
      g.fillRect(249, 0, 5, 1024);
      g.fillRect(258, 0, 5, 1024);
      for (let y = 48; y < 1024; y += 256) {
        g.fillStyle = '#1e293b';
        g.fillRect(252, y - 2, 8, 12);
        g.fillStyle = '#fef08a';
        g.fillRect(254, y, 4, 8);
      }

      // Dashed white lane dividers (clean road-spec spacing)
      g.fillStyle = '#f1f5f9';
      for (let y = 24; y < 1024; y += 128) {
        g.fillRect(128, y, 6, 56);
        g.fillRect(378, y, 6, 56);
      }

      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1, 11);
      return this.crisp(tex, true);
    }

    getAsphaltBumpTexture() {
      if (this._asphaltBumpTex) return this._asphaltBumpTex;
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#808080';
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 6500; i++) {
        const v = 96 + Math.floor(Math.random() * 68);
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(2, 22);
      this._asphaltBumpTex = this.crisp(tex, false);
      return this._asphaltBumpTex;
    }

    makeSidewalkTexture() {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 512;
      const g = c.getContext('2d');

      // Warm stone mortar grout base
      g.fillStyle = '#5c636e';
      g.fillRect(0, 0, 512, 512);

      // Detailed Interlocking Turkish Paving Tiles (Karo / Kilit Taşı) with subtle warm/cool tone variation
      const tileW = 64, tileH = 64;
      const tilePalette = ['#8f969e', '#868d96', '#969ba1', '#7f8791', '#9a9d9e'];
      for (let row = 0; row < 8; row++) {
        const xOff = (row % 2 === 1) ? 32 : 0;
        for (let col = -1; col <= 8; col++) {
          const tx = col * tileW + xOff;
          const ty = row * tileH;
          const idx = Math.abs(row * 7 + col * 13) % tilePalette.length;
          g.fillStyle = tilePalette[idx];
          g.fillRect(tx + 2, ty + 2, tileW - 4, tileH - 4);

          // Top-left subtle sunlit bevel highlight & bottom-right chamfer shadow
          g.fillStyle = 'rgba(255, 255, 255, 0.14)';
          g.fillRect(tx + 2, ty + 2, tileW - 4, 3);
          g.fillRect(tx + 2, ty + 2, 3, tileH - 4);
          g.fillStyle = 'rgba(15, 23, 42, 0.16)';
          g.fillRect(tx + 2, ty + tileH - 5, tileW - 4, 3);
          g.fillRect(tx + tileW - 5, ty + 2, 3, tileH - 4);
        }
      }

      // Fine granite pebble speckle
      for (let i = 0; i < 2400; i++) {
        g.fillStyle = (i % 2 === 0) ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.09)';
        g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
      }

      // Tactile Ribbed Yellow Pedestrian Guide Strip
      g.fillStyle = '#e5b822';
      g.fillRect(54, 0, 26, 512);
      g.fillStyle = 'rgba(120, 80, 0, 0.28)';
      for (let x = 58; x <= 74; x += 6) {
        g.fillRect(x, 0, 2, 512);
      }
      g.strokeStyle = 'rgba(15, 23, 42, 0.25)';
      g.lineWidth = 2;
      for (let y = 0; y < 512; y += 64) {
        g.beginPath(); g.moveTo(54, y); g.lineTo(80, y); g.stroke();
      }

      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1, 22);
      return this.crisp(tex, true);
    }

    makeCurbTexture() {
      const c = document.createElement('canvas');
      c.width = 64; c.height = 512;
      const g = c.getContext('2d');
      for (let i = 0; i < 8; i++) {
        const y = i * 64;
        // Slightly desaturated warm terracotta-red & off-white curb blocks with realistic joints
        g.fillStyle = i % 2 === 0 ? '#c93434' : '#e7e5e0';
        g.fillRect(0, y + 2, 64, 60);
        // Top highlight bevel & stone mortar joint
        g.fillStyle = 'rgba(255,255,255,0.18)';
        g.fillRect(0, y + 2, 64, 4);
        g.fillStyle = '#333945';
        g.fillRect(0, y, 64, 2);
        g.fillRect(0, y + 62, 64, 2);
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

      // Deep gradient lightbox backing
      const bgGrad = g.createLinearGradient(0, 0, 0, 128);
      bgGrad.addColorStop(0, venue.bg);
      bgGrad.addColorStop(1, '#090d16');
      g.fillStyle = bgGrad;
      g.fillRect(0, 0, 512, 128);

      // Subtle glossy upper acrylic reflection band
      const shine = g.createLinearGradient(0, 0, 0, 56);
      shine.addColorStop(0, 'rgba(255,255,255,0.16)');
      shine.addColorStop(1, 'rgba(255,255,255,0.0)');
      g.fillStyle = shine;
      g.fillRect(10, 10, 492, 48);

      // Outer brushed frame + inner luminous brand border
      g.strokeStyle = 'rgba(226, 232, 240, 0.35)';
      g.lineWidth = 3;
      g.strokeRect(3, 3, 506, 122);

      g.strokeStyle = venue.glow;
      g.lineWidth = 7;
      g.strokeRect(10, 10, 492, 108);

      // Corner mounting accents
      g.fillStyle = venue.glow;
      [[18, 18], [494, 18], [18, 110], [494, 110]].forEach(([rx, ry]) => {
        g.beginPath();
        g.arc(rx, ry, 3.2, 0, Math.PI * 2);
        g.fill();
      });

      g.shadowColor = venue.glow;
      g.shadowBlur = 16;
      g.fillStyle = '#ffffff';
      // Auto-fit font size so longer venue names like "Terapi Okey Salonu" stay crisp inside border
      let fontSize = 44;
      g.font = `900 ${fontSize}px "Segoe UI", sans-serif`;
      const label = venue.name.toLocaleUpperCase('tr-TR');
      while (fontSize > 20 && g.measureText(label).width > 448) {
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

    // Procedural architectural building wall texture (stucco / travertine panels / brick-band)
    getBuildingWallTexture(styleIdx = 0) {
      if (this.wallCache.has(styleIdx)) return this.wallCache.get(styleIdx);
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');

      // Neutral bright warm-white base (tinted cleanly by material.color!)
      g.fillStyle = '#edeae4';
      g.fillRect(0, 0, 256, 256);

      if (styleIdx === 0) {
        // Style 0: Anatolian matte stucco plaster with subtle horizontal floor moldings
        for (let i = 0; i < 2400; i++) {
          const v = 220 + ((i * 31) % 26);
          g.fillStyle = `rgb(${v},${v - 2},${v - 5})`;
          g.fillRect((i * 73) % 256, (i * 131) % 256, 3, 2);
        }
        g.fillStyle = 'rgba(20, 24, 34, 0.08)';
        g.fillRect(0, 124, 256, 4);
        g.fillRect(0, 252, 256, 4);
        g.fillStyle = 'rgba(255, 255, 255, 0.22)';
        g.fillRect(0, 121, 256, 3);
      } else if (styleIdx === 1) {
        // Style 1: Modern travertine / limestone cladding panels with crisp ashlar seams
        const rows = 4, cols = 4;
        const pw = 256 / cols, ph = 256 / rows;
        for (let r = 0; r < rows; r++) {
          const off = (r % 2) * (pw * 0.5);
          for (let col = -1; col <= cols; col++) {
            const x = col * pw + off;
            const y = r * ph;
            const v = 226 + ((r * 7 + col * 11 + 16) % 18);
            g.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
            g.fillRect(x + 2, y + 2, pw - 4, ph - 4);
            g.fillStyle = 'rgba(255,255,255,0.20)';
            g.fillRect(x + 2, y + 2, pw - 4, 2);
            g.fillStyle = 'rgba(15,23,42,0.12)';
            g.fillRect(x, y, pw, 2);
            g.fillRect(x, y, 2, ph);
          }
        }
      } else {
        // Style 2: Warm banded clinker / ribbed facade courses
        for (let y = 0; y < 256; y += 16) {
          const offset = ((y / 16) % 2) * 24;
          for (let x = -24; x < 256; x += 48) {
            const v = 216 + (((x + y * 3) & 15) + 6);
            g.fillStyle = `rgb(${v + 4},${v},${v - 5})`;
            g.fillRect(x + offset + 1, y + 1, 46, 14);
          }
          g.fillStyle = 'rgba(20, 24, 34, 0.13)';
          g.fillRect(0, y, 256, 2);
        }
      }

      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(2, 2);
      this.crisp(tex, true);
      this.wallCache.set(styleIdx, tex);
      return tex;
    }

    // Crisp striped cafe/shop awning texture cached per awning hex color
    getAwningTexture(hexNum) {
      if (this.awningCache.has(hexNum)) return this.awningCache.get(hexNum);
      const c = document.createElement('canvas');
      c.width = 256; c.height = 128;
      const g = c.getContext('2d');

      const r = (hexNum >> 16) & 255;
      const gr = (hexNum >> 8) & 255;
      const b = hexNum & 255;
      const mainColor = `rgb(${r},${gr},${b})`;
      const darkColor = `rgb(${Math.floor(r * 0.68)},${Math.floor(gr * 0.68)},${Math.floor(b * 0.68)})`;

      const stripeCount = 16;
      const sw = 256 / stripeCount;
      for (let i = 0; i < stripeCount; i++) {
        g.fillStyle = (i % 2 === 0) ? mainColor : '#f7f4ec';
        g.fillRect(i * sw, 0, sw + 0.5, 128);
        // Subtle fabric seam shadow
        g.fillStyle = 'rgba(15, 23, 42, 0.14)';
        g.fillRect(i * sw, 0, 1.5, 128);
      }

      // Top shadow against wall + bottom valance border stripe
      const topSh = g.createLinearGradient(0, 0, 0, 28);
      topSh.addColorStop(0, 'rgba(0,0,0,0.28)');
      topSh.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = topSh;
      g.fillRect(0, 0, 256, 28);

      g.fillStyle = darkColor;
      g.fillRect(0, 114, 256, 14);
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.fillRect(0, 112, 256, 2);

      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      this.crisp(tex, true);
      this.awningCache.set(hexNum, tex);
      return tex;
    }

    // Detailed recessed retail storefront vitrin (glass showcase bays + double door + interior depth)
    getStorefrontTexture(variant = 0, weatherMode = 'sunny') {
      const key = `${variant}_${weatherMode}`;
      if (this.shopfrontCache.has(key)) return this.shopfrontCache.get(key);

      const c = document.createElement('canvas');
      c.width = 512; c.height = 128;
      const g = c.getContext('2d');

      const isNightLike = (weatherMode === 'night' || weatherMode === 'storm');
      const isSnow = (weatherMode === 'snow');

      // Dark anthracite retail aluminum surround & stone plinth kickplate
      g.fillStyle = '#1e2530';
      g.fillRect(0, 0, 512, 128);

      // Granite lower kickplate strip
      g.fillStyle = '#334155';
      g.fillRect(0, 108, 512, 20);
      g.fillStyle = '#475569';
      g.fillRect(0, 108, 512, 3);

      // Helper to paint an illuminated / reflective retail bay window
      const drawBay = (x, y, w, h, hasInterior) => {
        const bg = g.createLinearGradient(x, y, x, y + h);
        if (isNightLike) {
          bg.addColorStop(0.0, variant === 1 ? '#fde68a' : '#fed7aa');
          bg.addColorStop(0.55, variant === 1 ? '#d97706' : '#c2692c');
          bg.addColorStop(1.0, '#432818');
        } else if (isSnow) {
          bg.addColorStop(0.0, '#fef3c7');
          bg.addColorStop(0.65, '#94a3b8');
          bg.addColorStop(1.0, '#334155');
        } else {
          // Daylight: warm subtle interior tint behind crisp blue-sky glass reflection
          bg.addColorStop(0.0, '#7ab8df');
          bg.addColorStop(0.45, '#466a88');
          bg.addColorStop(1.0, '#273647');
        }
        g.fillStyle = bg;
        g.fillRect(x, y, w, h);

        // Interior depth silhouettes (hanging pendant lamps, counter, merchandise shelves)
        if (hasInterior) {
          g.fillStyle = isNightLike ? 'rgba(30, 18, 12, 0.42)' : 'rgba(15, 23, 42, 0.36)';
          // Back counter & silhouette display
          g.fillRect(x + 8, y + h - 26, w - 16, 26);
          if (variant % 2 === 0) {
            // Cafe / restaurant hanging lamps
            for (let lx = x + 28; lx < x + w - 20; lx += 44) {
              g.fillStyle = '#0f172a';
              g.fillRect(lx, y, 2, 18);
              g.fillStyle = isNightLike ? '#fffbeb' : '#e2e8f0';
              g.beginPath();
              g.arc(lx + 1, y + 20, 7, Math.PI, 0);
              g.fill();
            }
          } else {
            // Retail shelves / racks
            g.fillStyle = isNightLike ? 'rgba(255, 248, 220, 0.25)' : 'rgba(226, 232, 240, 0.16)';
            g.fillRect(x + 12, y + 22, w - 24, 5);
            g.fillRect(x + 12, y + 44, w - 24, 5);
          }
        }

        // Crisp diagonal daylight glass reflection streak
        g.fillStyle = isNightLike ? 'rgba(255,255,255,0.09)' : 'rgba(236, 248, 255, 0.28)';
        g.beginPath();
        g.moveTo(x + 8, y);
        g.lineTo(x + 42, y);
        g.lineTo(x + 12, y + h);
        g.lineTo(x, y + h);
        g.closePath();
        g.fill();

        g.fillStyle = isNightLike ? 'rgba(255,255,255,0.05)' : 'rgba(236, 248, 255, 0.15)';
        g.beginPath();
        g.moveTo(x + 54, y);
        g.lineTo(x + 68, y);
        g.lineTo(x + 38, y + h);
        g.lineTo(x + 24, y + h);
        g.closePath();
        g.fill();

        // Subtle inner shadow frame
        g.strokeStyle = '#0f172a';
        g.lineWidth = 3;
        g.strokeRect(x, y, w, h);
      };

      // Left showcase bay, central double glass entrance door, right showcase bay
      drawBay(12, 10, 178, 96, true);
      drawBay(322, 10, 178, 96, true);

      // Central recessed entrance door portal
      g.fillStyle = '#0f172a';
      g.fillRect(202, 8, 108, 118);
      drawBay(208, 12, 46, 108, false);
      drawBay(258, 12, 46, 108, false);

      // Chrome vertical door push handles
      g.fillStyle = '#e2e8f0';
      g.fillRect(247, 56, 4, 24);
      g.fillRect(261, 56, 4, 24);

      // Small glowing "AÇIK" sign inside door glass
      g.fillStyle = isNightLike ? '#22c55e' : '#0ea5e9';
      g.fillRect(218, 34, 26, 11);
      g.fillStyle = '#ffffff';
      g.font = '800 8px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('AÇIK', 231, 40);

      // Top transom bar highlight
      g.fillStyle = '#334155';
      g.fillRect(0, 0, 512, 7);

      const tex = this.crisp(new THREE.CanvasTexture(c), true);
      this.shopfrontCache.set(key, tex);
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
        sunny: { warm: '#4c7ea8', cool: '#376186', dark: '#1e2f44', hi: 'rgba(232, 246, 255, 0.36)', curtain: 'rgba(248, 244, 234, 0.30)' },
        snow:  { warm: '#fde68a', cool: '#93c5fd', dark: '#1e293b', hi: 'rgba(255, 255, 255, 0.25)', curtain: 'rgba(255, 255, 255, 0.22)' },
        storm: { warm: '#fcd34d', cool: '#60a5fa', dark: '#0f172a', hi: 'rgba(224, 242, 254, 0.18)', curtain: 'rgba(255, 240, 200, 0.18)' },
        night: { warm: '#fbbf24', cool: '#38bdf8', dark: '#0b1222', hi: 'rgba(254, 243, 199, 0.26)', curtain: 'rgba(255, 232, 160, 0.28)' }
      };
      const pal = palettes[weatherMode] || palettes.sunny;
      const pvcColor = (variant === 0) ? '#e2e8f0' : '#334155';

      // 4 columns x 2 floors per tile
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 4; col++) {
          const wx = col * 64 + 13;
          const wy = row * 128 + 24;
          const ww = 38;
          const wh = 76;

          // Recessed drop shadow lintel + protruding travertine stone sill
          g.fillStyle = 'rgba(10, 15, 28, 0.55)';
          g.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
          g.fillStyle = '#cbd5e1';
          g.fillRect(wx - 6, wy + wh + 2, ww + 12, 6);
          g.fillStyle = '#64748b';
          g.fillRect(wx - 6, wy + wh + 6, ww + 12, 2);

          // Outer PVC window frame
          g.fillStyle = pvcColor;
          g.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);

          // Glass fill (deterministic warm / cool / dark pattern per variant)
          const mod = (variant * 3 + col * 5 + row * 7) % 4;
          g.fillStyle = mod === 0 ? pal.dark : (mod === 2 ? pal.cool : pal.warm);
          g.fillRect(wx, wy, ww, wh);

          // Subtle interior curtain/blind drape on upper half of alternating windows
          if ((col + row + variant) % 2 === 0) {
            g.fillStyle = pal.curtain;
            g.fillRect(wx, wy, ww * 0.34, wh);
            g.fillRect(wx + ww * 0.66, wy, ww * 0.34, wh);
          }

          // Subtle glass sheen diagonal
          g.fillStyle = pal.hi;
          g.beginPath();
          g.moveTo(wx + 2, wy + 2);
          g.lineTo(wx + 22, wy + 2);
          g.lineTo(wx + 2, wy + 40);
          g.closePath();
          g.fill();

          // Window mullions (PVC cross-frame)
          g.fillStyle = pvcColor;
          g.fillRect(wx + Math.floor(ww * 0.5) - 1, wy, 3, wh);
          g.fillRect(wx, wy + Math.floor(wh * 0.36), ww, 3);
        }
      }

      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      this.crisp(tex, true);
      this.facadeCache.set(key, tex);
      return tex;
    }

    // Turkish Boulevard Road Traffic Sign & Bus Stop Totem Textures
    getTrafficSignTexture(kind = 'limit50') {
      if (this.trafficSignCache.has(kind)) return this.trafficSignCache.get(kind);
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const g = c.getContext('2d');
      g.clearRect(0, 0, 128, 128);

      if (kind === 'limit50') {
        g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2);
        g.fillStyle = '#dc2626'; g.fill();
        g.beginPath(); g.arc(64, 64, 44, 0, Math.PI * 2);
        g.fillStyle = '#f8fafc'; g.fill();
        g.fillStyle = '#0f172a';
        g.font = '900 46px "Segoe UI", sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('50', 64, 67);
      } else if (kind === 'nopark') {
        g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2);
        g.fillStyle = '#dc2626'; g.fill();
        g.beginPath(); g.arc(64, 64, 44, 0, Math.PI * 2);
        g.fillStyle = '#1d4ed8'; g.fill();
        g.strokeStyle = '#dc2626'; g.lineWidth = 14;
        g.beginPath(); g.moveTo(28, 28); g.lineTo(100, 100); g.stroke();
      } else if (kind === 'pedestrian') {
        g.fillStyle = '#1d4ed8';
        g.fillRect(6, 6, 116, 116);
        g.strokeStyle = '#f8fafc'; g.lineWidth = 5;
        g.strokeRect(10, 10, 108, 108);
        // White triangle
        g.fillStyle = '#f8fafc';
        g.beginPath();
        g.moveTo(64, 22); g.lineTo(106, 104); g.lineTo(22, 104);
        g.closePath(); g.fill();
        // Stylized walking pedestrian silhouette
        g.fillStyle = '#0f172a';
        g.beginPath(); g.arc(64, 52, 7, 0, Math.PI * 2); g.fill();
        g.fillRect(60, 61, 8, 20);
        g.lineWidth = 5; g.strokeStyle = '#0f172a';
        g.beginPath();
        g.moveTo(63, 79); g.lineTo(52, 98);
        g.moveTo(66, 79); g.lineTo(76, 98);
        g.moveTo(62, 65); g.lineTo(50, 75);
        g.moveTo(66, 65); g.lineTo(78, 74);
        g.stroke();
      } else {
        // Aksaray Bus Stop 'D' sign
        g.fillStyle = '#0284c7';
        g.fillRect(6, 6, 116, 116);
        g.strokeStyle = '#f8fafc'; g.lineWidth = 6;
        g.strokeRect(10, 10, 108, 108);
        g.fillStyle = '#ffffff';
        g.font = '900 72px "Segoe UI", sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('D', 64, 58);
        g.font = '800 18px "Segoe UI", sans-serif';
        g.fillText('DURAK', 64, 104);
      }

      const tex = this.crisp(new THREE.CanvasTexture(c), true);
      this.trafficSignCache.set(kind, tex);
      return tex;
    }

    // Wooden A-Frame Sidewalk Cafe / Döner Menu Board Texture
    getMenuBoardTexture(variant = 0) {
      if (this.menuBoardCache.has(variant)) return this.menuBoardCache.get(variant);
      const c = document.createElement('canvas');
      c.width = 128; c.height = 192;
      const g = c.getContext('2d');

      // Warm oak wooden frame
      g.fillStyle = '#78350f';
      g.fillRect(0, 0, 128, 192);
      // Matte slate chalkboard inner surface
      g.fillStyle = '#1e293b';
      g.fillRect(10, 10, 108, 172);
      g.strokeStyle = '#f59e0b';
      g.lineWidth = 3;
      g.strokeRect(16, 16, 96, 160);

      const titles = ['KAHVE', 'DÖNER', 'ÇAY'];
      const subs = ['LATTE • TÜRK', 'TAVUK • ET', 'TOST • SİMİT'];
      g.fillStyle = '#fef3c7';
      g.font = '900 24px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.fillText(titles[variant % 3], 64, 54);
      g.fillStyle = '#fbbf24';
      g.fillRect(28, 66, 72, 2);
      g.fillStyle = '#e2e8f0';
      g.font = '700 13px "Segoe UI", sans-serif';
      g.fillText(subs[variant % 3], 64, 92);

      // Decorative chalk lines
      g.fillStyle = 'rgba(226, 232, 240, 0.55)';
      g.fillRect(26, 114, 76, 5);
      g.fillRect(32, 130, 64, 5);
      g.fillRect(28, 146, 72, 5);

      const tex = this.crisp(new THREE.CanvasTexture(c), true);
      this.menuBoardCache.set(variant, tex);
      return tex;
    }

    getLicensePlateTexture(plateText) {
      const text = String(plateText || '68 AKS 068').trim() || '68 AKS 068';
      if (this.plateCache.has(text)) return this.plateCache.get(text);
      const c = document.createElement('canvas');
      c.width = 256; c.height = 64;
      const g = c.getContext('2d');
      // Crisp white metallic TR license plate surface
      const bg = g.createLinearGradient(0, 0, 0, 64);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(1, '#e8eef5');
      g.fillStyle = bg;
      g.fillRect(0, 0, 256, 64);
      g.strokeStyle = '#0f172a';
      g.lineWidth = 4;
      g.strokeRect(2, 2, 252, 60);
      // Authentic TR blue left strip
      g.fillStyle = '#1d4ed8';
      g.fillRect(4, 4, 30, 56);
      g.fillStyle = '#ffffff';
      g.font = '900 15px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('TR', 19, 44);
      // Plate characters auto-fitted neatly to plate width
      g.fillStyle = '#0f172a';
      const fontSize = text.length > 9 ? 31 : 34;
      g.font = `900 ${fontSize}px "Segoe UI", monospace`;
      g.fillText(text, 145, 34, 210);
      const tex = this.crisp(new THREE.CanvasTexture(c));
      this.plateCache.set(text, tex);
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

    // Soft circular contact blob shadow for grounding trees, tables, lamps, signs, bollards & pedestrians
    getContactShadowTexture() {
      if (this._contactShadowTex) return this._contactShadowTex;
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(64, 64, 6, 64, 64, 60);
      grd.addColorStop(0.0, 'rgba(8, 12, 20, 0.72)');
      grd.addColorStop(0.55, 'rgba(8, 12, 20, 0.34)');
      grd.addColorStop(1.0, 'rgba(8, 12, 20, 0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 128, 128);
      this._contactShadowTex = new THREE.CanvasTexture(c);
      return this._contactShadowTex;
    }

    // Cached 2M+ Police Helicopter Searchlight ground decal (0 SpotLights, 0 shadow maps!)
    getHeliSearchlightTexture() {
      if (this._heliSpotTex) return this._heliSpotTex;
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(128, 128, 10, 128, 128, 124);
      grd.addColorStop(0.00, 'rgba(255, 255, 255, 0.96)');
      grd.addColorStop(0.38, 'rgba(235, 248, 255, 0.78)');
      grd.addColorStop(0.72, 'rgba(186, 230, 253, 0.36)');
      grd.addColorStop(0.88, 'rgba(224, 242, 254, 0.22)');
      grd.addColorStop(1.00, 'rgba(255, 255, 255, 0.00)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 256, 256);
      // Subtle crisp spotlight edge ring
      g.strokeStyle = 'rgba(255, 255, 255, 0.32)';
      g.lineWidth = 5;
      g.beginPath();
      g.arc(128, 128, 102, 0, Math.PI * 2);
      g.stroke();
      this._heliSpotTex = new THREE.CanvasTexture(c);
      return this._heliSpotTex;
    }

    // Cached 2M+ Police Helicopter downward light-shaft cone texture
    getHeliBeamTexture() {
      if (this._heliBeamTex) return this._heliBeamTex;
      const c = document.createElement('canvas');
      c.width = 64; c.height = 128;
      const g = c.getContext('2d');
      const grd = g.createLinearGradient(0, 0, 0, 128);
      grd.addColorStop(0.00, 'rgba(224, 242, 254, 0.04)');
      grd.addColorStop(0.22, 'rgba(224, 242, 254, 0.30)');
      grd.addColorStop(0.75, 'rgba(240, 249, 255, 0.55)');
      grd.addColorStop(1.00, 'rgba(255, 255, 255, 0.00)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 128);
      this._heliBeamTex = new THREE.CanvasTexture(c);
      return this._heliBeamTex;
    }

    getWheelRimTexture(style = 'sport') {
      const key = style || 'sport';
      if (this._rimCache.has(key)) return this._rimCache.get(key);
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#111827';
      g.fillRect(0, 0, 128, 128);
      // Tire outer sidewall
      g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fillStyle = '#0f131a'; g.fill();
      // Rim styling per garage selection
      const rimBg = key === 'black' ? '#111827' : (key === 'gold' ? '#451a03' : (key === 'chrome' ? '#475569' : '#334155'));
      const lipCol = key === 'black' ? '#ef4444' : (key === 'gold' ? '#fde047' : (key === 'chrome' ? '#ffffff' : '#cbd5e1'));
      const spokeCol = key === 'black' ? '#1f2937' : (key === 'gold' ? '#f59e0b' : (key === 'chrome' ? '#f8fafc' : '#e2e8f0'));
      const spokeCount = key === 'gold' ? 10 : (key === 'chrome' ? 8 : 5);
      const spokeW = key === 'gold' ? 4 : (key === 'chrome' ? 5 : 7);

      g.beginPath(); g.arc(64, 64, 42, 0, Math.PI * 2); g.fillStyle = rimBg; g.fill();
      g.strokeStyle = lipCol; g.lineWidth = key === 'gold' ? 5 : 4; g.stroke();
      g.strokeStyle = spokeCol; g.lineWidth = spokeW; g.lineCap = 'round';
      for (let i = 0; i < spokeCount; i++) {
        const a = (i / spokeCount) * Math.PI * 2;
        g.beginPath();
        g.moveTo(64, 64);
        g.lineTo(64 + Math.cos(a) * 38, 64 + Math.sin(a) * 38);
        g.stroke();
      }
      // Brake caliper / center hub
      g.beginPath(); g.arc(64, 64, 11, 0, Math.PI * 2); g.fillStyle = key === 'gold' ? '#111827' : '#dc2626'; g.fill();
      g.beginPath(); g.arc(64, 64, 5, 0, Math.PI * 2); g.fillStyle = key === 'gold' ? '#facc15' : '#f8fafc'; g.fill();
      const tex = this.crisp(new THREE.CanvasTexture(c));
      this._rimCache.set(key, tex);
      if (key === 'sport') this._wheelRimTex = tex;
      return tex;
    }

    makeDolmusSignTexture() {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 64;
      const g = c.getContext('2d');
      g.fillStyle = '#0284c7';
      g.fillRect(0, 0, 256, 64);
      g.strokeStyle = '#f8fafc'; g.lineWidth = 4; g.strokeRect(3, 3, 250, 58);
      g.fillStyle = '#ffffff';
      g.font = '900 22px "Segoe UI", sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('68 AKSARAY', 128, 23);
      g.fillStyle = '#fde047';
      g.font = 'bold 16px "Segoe UI", sans-serif';
      g.fillText('ATATÜRK BULVARI • MERKEZ', 128, 46);
      return this.crisp(new THREE.CanvasTexture(c));
    }

    makePoliceSignTexture() {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 64;
      const g = c.getContext('2d');
      g.fillStyle = '#0f172a';
      g.fillRect(0, 0, 256, 64);
      g.fillStyle = '#2563eb';
      g.fillRect(4, 4, 248, 56);
      g.fillStyle = '#ffffff';
      g.font = '900 26px "Segoe UI", sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('TRAFİK POLİSİ', 128, 34);
      return this.crisp(new THREE.CanvasTexture(c));
    }

    makeEdsSignTexture(limit = 115) {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#0f172a';
      g.fillRect(0, 0, 512, 128);
      g.strokeStyle = '#facc15'; g.lineWidth = 6; g.strokeRect(5, 5, 502, 118);
      // Left red speed-limit circle
      g.beginPath(); g.arc(76, 64, 44, 0, Math.PI * 2); g.fillStyle = '#ffffff'; g.fill();
      g.lineWidth = 10; g.strokeStyle = '#dc2626'; g.stroke();
      g.fillStyle = '#0f172a';
      g.font = '900 34px "Segoe UI", sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(limit), 76, 66);
      // Right EDS warning text
      g.fillStyle = '#facc15';
      g.font = '900 34px "Segoe UI", sans-serif';
      g.textAlign = 'left';
      g.fillText('📸 EDS RADAR', 142, 48);
      g.fillStyle = '#f8fafc';
      g.font = 'bold 22px "Segoe UI", sans-serif';
      g.fillText('AKSARAY HIZ KONTROL KORİDORU', 142, 88);
      return this.crisp(new THREE.CanvasTexture(c));
    }

    // Cached Turkish E-90 Highway Overhead Gantry Sign Textures (zero runtime allocations!)
    getHighwayGantryTexture(kind = 'konya_ankara') {
      if (this.gantryCache.has(kind)) return this.gantryCache.get(kind);
      const c = document.createElement('canvas');
      c.width = 1024; c.height = 256;
      const g = c.getContext('2d');

      const configs = {
        konya_ankara: {
          bg: '#0b4a9e', border: '#e2e8f0', badgeBg: '#15803d', badgeText: 'E-90',
          line1: 'KONYA  /  ANKARA', line2: 'OTOYOL DÜZLÜĞÜ • AKSARAY ÇIKIŞI',
          rightTag: 'HASAN DAĞI ↗', rightBg: '#78350f'
        },
        hasan_dagi: {
          bg: '#6b3410', border: '#fde68a', badgeBg: '#15803d', badgeText: 'E-90',
          line1: 'HASAN DAĞI', line2: '3268 m • VOLKANİK MİLLİ MANZARA',
          rightTag: 'AKSARAY 68', rightBg: '#0b4a9e'
        },
        tuz_golu: {
          bg: '#0c5499', border: '#e0f2fe', badgeBg: '#15803d', badgeText: 'E-90',
          line1: 'TUZ GÖLÜ', line2: 'ŞEREFLİKOÇHİSAR • ANKARA İSTİKAMETİ',
          rightTag: 'D-750', rightBg: '#1d4ed8'
        },
        e90: {
          bg: '#146b3a', border: '#dcfce7', badgeBg: '#0f172a', badgeText: 'E-90',
          line1: 'E-90  OTOYOLU', line2: 'ANKARA 220 km   •   KONYA 145 km',
          rightTag: 'TUZ GÖLÜ ↗', rightBg: '#0b4a9e'
        }
      };
      const cfg = configs[kind] || configs.konya_ankara;

      g.fillStyle = cfg.bg;
      g.fillRect(0, 0, 1024, 256);
      const sheen = g.createLinearGradient(0, 0, 0, 256);
      sheen.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
      sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.04)');
      sheen.addColorStop(1, 'rgba(0, 0, 0, 0.20)');
      g.fillStyle = sheen;
      g.fillRect(0, 0, 1024, 256);

      g.strokeStyle = cfg.border;
      g.lineWidth = 10;
      g.strokeRect(12, 12, 1000, 232);

      // Left green E-90 route shield
      g.fillStyle = cfg.badgeBg;
      g.fillRect(36, 36, 178, 86);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 5;
      g.strokeRect(36, 36, 178, 86);
      g.fillStyle = '#ffffff';
      g.font = '900 50px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(cfg.badgeText, 125, 82);

      // Right destination / tourism pill
      g.fillStyle = cfg.rightBg;
      g.fillRect(748, 36, 238, 72);
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.lineWidth = 4;
      g.strokeRect(748, 36, 238, 72);
      g.fillStyle = '#fef9c3';
      g.font = '900 26px "Segoe UI", sans-serif';
      g.fillText(cfg.rightTag, 867, 74);

      // Main crisp highway headline
      g.fillStyle = '#ffffff';
      g.font = '900 58px "Segoe UI", sans-serif';
      g.textAlign = 'left';
      g.fillText(cfg.line1, 240, 82);

      // Sub-caption
      g.fillStyle = '#e2e8f0';
      g.font = '700 24px "Segoe UI", sans-serif';
      g.fillText(cfg.line2, 242, 146);

      // Twin downward lane arrows over forward lanes (right side of gantry)
      g.fillStyle = '#ffffff';
      g.font = '900 54px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.fillText('↓', 605, 206);
      g.fillText('↓', 825, 206);

      const tex = this.crisp(new THREE.CanvasTexture(c));
      this.gantryCache.set(kind, tex);
      return tex;
    }

    // Cached Moonlit Tuz Gölü Salt-Flat & Central Anatolian Steppe Texture
    getSteppeGroundTexture() {
      if (this._steppeTex) return this._steppeTex;
      const c = document.createElement('canvas');
      c.width = 512; c.height = 512;
      const g = c.getContext('2d');
      g.fillStyle = '#182235';
      g.fillRect(0, 0, 512, 512);

      for (let i = 0; i < 65; i++) {
        const x = (i * 97 + 19) % 512;
        const y = (i * 151 + 43) % 512;
        const rx = 28 + (i % 5) * 18;
        const ry = 16 + (i % 4) * 12;
        const grd = g.createRadialGradient(x, y, 2, x, y, rx);
        if (i % 3 === 0) {
          grd.addColorStop(0, 'rgba(148, 178, 214, 0.22)');
          grd.addColorStop(1, 'rgba(148, 178, 214, 0)');
        } else {
          grd.addColorStop(0, 'rgba(12, 18, 30, 0.34)');
          grd.addColorStop(1, 'rgba(12, 18, 30, 0)');
        }
        g.fillStyle = grd;
        g.beginPath();
        g.ellipse(x, y, rx, ry, (i % 6) * 0.4, 0, Math.PI * 2);
        g.fill();
      }

      const tex = this.crisp(new THREE.CanvasTexture(c));
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(8, 14);
      this._steppeTex = tex;
      return tex;
    }

    getLampHaloTexture() {
      if (this._lampHaloTex) return this._lampHaloTex;
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
      grd.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
      grd.addColorStop(0.35, 'rgba(255, 255, 255, 0.48)');
      grd.addColorStop(1, 'rgba(255, 255, 255, 0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 128, 128);
      this._lampHaloTex = new THREE.CanvasTexture(c);
      return this._lampHaloTex;
    }

    // Aesthetic dual-beam automotive headlight projection on the asphalt (tinted white so Halogen/Xenon color applies cleanly)
    getHeadlightRoadTexture() {
      if (this._headlightRoadTex) return this._headlightRoadTex;
      const c = document.createElement('canvas');
      c.width = 512; c.height = 512;
      const g = c.getContext('2d');
      g.clearRect(0, 0, 512, 512);
      g.globalCompositeOperation = 'lighter';

      // Dual primary low-beam throw fans (bottom = bumper y=512, top = far road y=0)
      const drawBeam = (cx, cy, rx, ry, rot, alpha) => {
        g.save();
        g.translate(cx, cy);
        g.rotate(rot);
        g.scale(rx, ry);
        const grd = g.createRadialGradient(0, 0, 0.04, 0, 0, 1);
        grd.addColorStop(0, `rgba(255,255,255,${alpha})`);
        grd.addColorStop(0.36, `rgba(255,255,255,${(alpha * 0.62).toFixed(3)})`);
        grd.addColorStop(0.72, `rgba(255,255,255,${(alpha * 0.22).toFixed(3)})`);
        grd.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grd;
        g.beginPath();
        g.arc(0, 0, 1, 0, Math.PI * 2);
        g.fill();
        g.restore();
      };

      // Wide soft road-hugging spread
      drawBeam(256, 325, 215, 235, 0, 0.34);
      // Left & right focused headlamp corridors
      drawBeam(196, 330, 118, 225, -0.10, 0.50);
      drawBeam(316, 330, 118, 225,  0.10, 0.50);
      // Crisp bright foreground hot-cores near the lamps
      drawBeam(186, 442, 66, 92, -0.06, 0.62);
      drawBeam(326, 442, 66, 92,  0.06, 0.62);
      // Center lane merge pool
      drawBeam(256, 412, 95, 115, 0, 0.32);

      // Soft edge vignette mask so zero rectangle borders ever show on asphalt
      g.globalCompositeOperation = 'destination-in';
      const vMask = g.createLinearGradient(0, 0, 0, 512);
      vMask.addColorStop(0.0, 'rgba(255,255,255,0)');
      vMask.addColorStop(0.18, 'rgba(255,255,255,0.65)');
      vMask.addColorStop(0.45, 'rgba(255,255,255,1)');
      vMask.addColorStop(0.92, 'rgba(255,255,255,0.92)');
      vMask.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = vMask;
      g.fillRect(0, 0, 512, 512);

      const hMask = g.createLinearGradient(0, 0, 512, 0);
      hMask.addColorStop(0.0, 'rgba(255,255,255,0)');
      hMask.addColorStop(0.14, 'rgba(255,255,255,1)');
      hMask.addColorStop(0.86, 'rgba(255,255,255,1)');
      hMask.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = hMask;
      g.fillRect(0, 0, 512, 512);

      const tex = new THREE.CanvasTexture(c);
      tex.needsUpdate = true;
      this._headlightRoadTex = tex;
      return tex;
    }

    // Soft longitudinal fade texture for subtle volumetric headlight/selektör cones
    getBeamFadeTexture() {
      if (this._beamFadeTex) return this._beamFadeTex;
      const c = document.createElement('canvas');
      c.width = 64; c.height = 256;
      const g = c.getContext('2d');
      const grd = g.createLinearGradient(0, 0, 0, 256);
      grd.addColorStop(0.0, 'rgba(255,255,255,0.85)');
      grd.addColorStop(0.28, 'rgba(255,255,255,0.42)');
      grd.addColorStop(0.68, 'rgba(255,255,255,0.12)');
      grd.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 64, 256);
      const tex = new THREE.CanvasTexture(c);
      this._beamFadeTex = tex;
      return tex;
    }

    // Soft neon underbody halo pool texture for Underglow LED (pure white so any color/RGB tints cleanly)
    getUnderglowTexture() {
      if (this._underglowTex) return this._underglowTex;
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      g.clearRect(0, 0, 256, 256);

      // Soft outer neon spill around the car footprint
      g.save();
      g.translate(128, 128);
      g.scale(1.0, 1.0);
      const outer = g.createRadialGradient(0, 0, 22, 0, 0, 122);
      outer.addColorStop(0.0, 'rgba(255,255,255,0.95)');
      outer.addColorStop(0.42, 'rgba(255,255,255,0.72)');
      outer.addColorStop(0.72, 'rgba(255,255,255,0.24)');
      outer.addColorStop(1.0, 'rgba(255,255,255,0)');
      g.fillStyle = outer;
      g.beginPath();
      g.arc(0, 0, 124, 0, Math.PI * 2);
      g.fill();
      g.restore();

      // Brighter side-skirt & bumper glow strips
      g.globalCompositeOperation = 'lighter';
      const drawStrip = (x, y, rx, ry, a) => {
        g.save();
        g.translate(x, y);
        g.scale(rx, ry);
        const s = g.createRadialGradient(0, 0, 0.08, 0, 0, 1);
        s.addColorStop(0, `rgba(255,255,255,${a})`);
        s.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = s;
        g.beginPath();
        g.arc(0, 0, 1, 0, Math.PI * 2);
        g.fill();
        g.restore();
      };
      drawStrip(76, 128, 30, 86, 0.42);
      drawStrip(180, 128, 30, 86, 0.42);
      drawStrip(128, 56, 62, 24, 0.34);
      drawStrip(128, 200, 62, 24, 0.34);

      const tex = new THREE.CanvasTexture(c);
      this._underglowTex = tex;
      return tex;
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
      c.width = 256; c.height = 148;
      const g = c.getContext('2d');
      g.fillStyle = '#0c0e12'; g.fillRect(0, 0, 256, 148);
      // Authentic Fiat Egea matte-black multi-function steering button pod with subtle orange-red/white backlighting
      const labels = isLeft
        ? [
            { t: '▲', col: '#f8fafc' }, { t: '📞', col: '#fb923c' },
            { t: '◀  OK  ▶', col: '#f8fafc' }, { t: '🎙', col: '#fb923c' },
            { t: '▼', col: '#f8fafc' }, { t: '↩', col: '#fda4af' }
          ]
        : [
            { t: 'SET+', col: '#f8fafc' }, { t: 'RES', col: '#fb923c' },
            { t: 'SET−', col: '#f8fafc' }, { t: 'CANC', col: '#fda4af' },
            { t: 'CRUISE', col: '#38bdf8' }, { t: 'LIM', col: '#fb923c' }
          ];
      labels.forEach((item, i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const bx = 10 + col * 122;
        const by = 8 + row * 46;
        const grd = g.createLinearGradient(bx, by, bx, by + 38);
        grd.addColorStop(0, '#232832'); grd.addColorStop(1, '#12151c');
        g.fillStyle = grd;
        g.beginPath();
        if (g.roundRect) g.roundRect(bx, by, 114, 38, 9); else g.rect(bx, by, 114, 38);
        g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 1.5; g.stroke();
        g.fillStyle = item.col;
        g.font = 'bold 19px "Segoe UI", sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(item.t, bx + 57, by + 20);
      });
      return this.crisp(new THREE.CanvasTexture(c));
    }

    makeEgeaCenterSwitchesTexture() {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 64;
      const g = c.getContext('2d');
      g.fillStyle = '#12151b';
      g.fillRect(0, 0, 512, 64);
      const btns = [
        { x: 14,  w: 66, label: 'CITY', col: '#f8fafc', bg: '#1e242e' },
        { x: 90,  w: 66, label: 'A/OFF', col: '#cbd5e1', bg: '#1e242e' },
        { x: 168, w: 60, label: '🔒', col: '#fb923c', bg: '#1e242e' },
        { x: 238, w: 72, label: '⚠', col: '#ffffff', bg: '#dc2626' },
        { x: 320, w: 60, label: '🚗', col: '#cbd5e1', bg: '#1e242e' },
        { x: 390, w: 108, label: 'AIRBAG', col: '#fbbf24', bg: '#181d25' }
      ];
      btns.forEach(b => {
        g.fillStyle = b.bg;
        g.beginPath();
        if (g.roundRect) g.roundRect(b.x, 10, b.w, 44, 8); else g.rect(b.x, 10, b.w, 44);
        g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 1.5; g.stroke();
        g.fillStyle = b.col;
        g.font = 'bold 18px "Segoe UI", sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(b.label, b.x + b.w / 2, 33);
      });
      return this.crisp(new THREE.CanvasTexture(c));
    }

    makeDoorWindowSwitchTexture() {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#0f1218';
      g.fillRect(0, 0, 128, 256);
      // Mirror adjuster joystick at top
      g.fillStyle = '#1f2530';
      g.beginPath(); g.arc(64, 42, 22, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#64748b'; g.lineWidth = 2; g.stroke();
      g.fillStyle = '#e2e8f0'; g.font = 'bold 11px sans-serif'; g.textAlign = 'center';
      g.fillText('L • R', 64, 46);
      // 4 window switches (front L/R, rear L/R) with subtle Egea amber backlit markers
      [[24, 92], [72, 92], [24, 152], [72, 152]].forEach(([x, y]) => {
        g.fillStyle = '#1e242e';
        g.fillRect(x, y, 32, 46);
        g.strokeStyle = '#334155'; g.lineWidth = 2; g.strokeRect(x, y, 32, 46);
        g.fillStyle = '#fb923c';
        g.fillRect(x + 10, y + 18, 12, 5);
      });
      // Window lock button
      g.fillStyle = '#1e242e';
      g.fillRect(36, 212, 56, 28);
      g.fillStyle = '#94a3b8'; g.font = 'bold 12px sans-serif';
      g.fillText('LOCK', 64, 230);
      return this.crisp(new THREE.CanvasTexture(c));
    }

    makeAirbagStickerTexture() {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 96;
      const g = c.getContext('2d');
      g.fillStyle = '#e2e8f0'; g.fillRect(0, 0, 256, 96);
      g.fillStyle = '#facc15'; g.fillRect(4, 4, 248, 24);
      g.fillStyle = '#0f172a'; g.font = '900 15px sans-serif'; g.textAlign = 'center';
      g.fillText('⚠ AIRBAG WARNING', 128, 21);
      g.strokeStyle = '#dc2626'; g.lineWidth = 5;
      g.beginPath(); g.arc(54, 62, 22, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(39, 47); g.lineTo(69, 77); g.stroke();
      g.fillStyle = '#1e293b'; g.font = 'bold 12px sans-serif'; g.textAlign = 'left';
      g.fillText('DO NOT PLACE', 90, 56);
      g.fillText('REAR-FACING SEAT', 90, 74);
      return this.crisp(new THREE.CanvasTexture(c));
    }

    makeSeatFabricTexture() {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#1b1f27'; g.fillRect(0, 0, 128, 128);
      // Subtle woven dark charcoal Egea upholstery pattern + light contrast double-stitch lines
      g.fillStyle = 'rgba(255,255,255,0.045)';
      for (let y = 0; y < 128; y += 4) {
        for (let x = (y % 8 === 0 ? 0 : 2); x < 128; x += 4) {
          g.fillRect(x, y, 2, 2);
        }
      }
      g.strokeStyle = 'rgba(203,213,225,0.22)';
      g.lineWidth = 1.5;
      g.setLineDash([4, 4]);
      g.beginPath();
      g.moveTo(14, 0); g.lineTo(14, 128);
      g.moveTo(114, 0); g.lineTo(114, 128);
      g.stroke();
      const tex = this.crisp(new THREE.CanvasTexture(c));
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(2, 2);
      return tex;
    }

    makeClimateDialFaceTexture(kind) {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#090b10';
      g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#334155'; g.lineWidth = 5; g.stroke();
      if (kind === 'temp') {
        // Blue->Red outer arc + amber temp display (signature Egea automatic climate dial!)
        g.strokeStyle = '#38bdf8'; g.lineWidth = 6;
        g.beginPath(); g.arc(64, 64, 50, Math.PI * 0.78, Math.PI * 1.45); g.stroke();
        g.strokeStyle = '#ef4444';
        g.beginPath(); g.arc(64, 64, 50, Math.PI * 1.55, Math.PI * 2.22); g.stroke();
        g.fillStyle = '#fb923c'; g.font = '900 28px monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('21°', 64, 60);
        g.fillStyle = '#94a3b8'; g.font = 'bold 13px sans-serif';
        g.fillText('AUTO', 64, 86);
      } else if (kind === 'fan') {
        g.strokeStyle = '#fb923c'; g.lineWidth = 4;
        g.beginPath(); g.arc(64, 64, 48, Math.PI * 0.85, Math.PI * 2.15); g.stroke();
        g.fillStyle = '#f8fafc'; g.font = '900 26px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('❄', 64, 56);
        g.fillStyle = '#fb923c'; g.font = 'bold 14px sans-serif';
        g.fillText('FAN', 64, 84);
      } else {
        g.strokeStyle = '#fb923c'; g.lineWidth = 4;
        g.beginPath(); g.arc(64, 64, 48, Math.PI * 0.85, Math.PI * 2.15); g.stroke();
        g.fillStyle = '#fb923c'; g.font = '900 20px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('A/C', 64, 56);
        g.fillStyle = '#cbd5e1'; g.font = 'bold 13px sans-serif';
        g.fillText('MAX', 64, 82);
      }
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

    // Painterly Glamorous Almond Eye Texture (winged cat-eye eyeliner, hazel-emerald iris, dual specular catchlights)
    makeGlamEyeTexture(isOuterRight = false) {
      const c = document.createElement('canvas');
      c.width = 160; c.height = 112;
      const g = c.getContext('2d');
      g.clearRect(0, 0, 160, 112);

      if (isOuterRight) {
        // Mirror horizontally so cat-eye wing sweeps outward cleanly on both sides
        g.translate(160, 0);
        g.scale(-1, 1);
      }

      // 1. Soft warm rose-bronze eyeshadow blend above upper lid
      const shGrad = g.createRadialGradient(84, 42, 8, 84, 42, 62);
      shGrad.addColorStop(0.0, 'rgba(138, 72, 66, 0.42)');
      shGrad.addColorStop(0.65, 'rgba(165, 96, 84, 0.16)');
      shGrad.addColorStop(1.0, 'rgba(165, 96, 84, 0.0)');
      g.fillStyle = shGrad;
      g.fillRect(0, 0, 160, 112);

      // 2. Almond eye clip path (inner corner on right x=136, lifted cat-eye outer corner on left x=24)
      const traceAlmond = () => {
        g.beginPath();
        g.moveTo(26, 54);
        g.bezierCurveTo(50, 26, 108, 28, 136, 60);
        g.bezierCurveTo(108, 84, 52, 82, 26, 54);
        g.closePath();
      };

      g.save();
      traceAlmond();
      g.clip();

      // Warm ivory sclera with gentle edge shading
      const scGrad = g.createRadialGradient(82, 56, 12, 82, 56, 62);
      scGrad.addColorStop(0.0, '#ffffff');
      scGrad.addColorStop(0.75, '#f6eeeb');
      scGrad.addColorStop(1.0, '#d8c2bc');
      g.fillStyle = scGrad;
      g.fillRect(16, 20, 130, 74);

      // Rich emerald-hazel multi-ring iris
      const ix = 82, iy = 54, ir = 26;
      const irisG = g.createRadialGradient(ix, iy + 3, 5, ix, iy, ir);
      irisG.addColorStop(0.0, '#d99a3a');   // Warm golden-amber center flecks
      irisG.addColorStop(0.42, '#2e7d5b');  // Deep luminous emerald-hazel
      irisG.addColorStop(0.84, '#134034');  // Rich forest rim
      irisG.addColorStop(1.0, '#0a1f1b');   // Crisp dark limbal ring
      g.fillStyle = irisG;
      g.beginPath(); g.arc(ix, iy, ir, 0, Math.PI * 2); g.fill();

      // Delicate radial iris texture fibers
      g.strokeStyle = 'rgba(248, 214, 122, 0.28)';
      g.lineWidth = 1.4;
      for (let k = 0; k < 18; k++) {
        const a = (k / 18) * Math.PI * 2;
        g.beginPath();
        g.moveTo(ix + Math.cos(a) * 10, iy + Math.sin(a) * 10);
        g.lineTo(ix + Math.cos(a) * 21, iy + Math.sin(a) * 21);
        g.stroke();
      }

      // Glossy deep pupil
      g.fillStyle = '#070a0f';
      g.beginPath(); g.arc(ix, iy, 11.5, 0, Math.PI * 2); g.fill();

      // Soft upper-eyelid shadow across top of iris & sclera (creates relaxed, alluring gaze!)
      const lidSh = g.createLinearGradient(0, 26, 0, 56);
      lidSh.addColorStop(0.0, 'rgba(18, 12, 16, 0.52)');
      lidSh.addColorStop(0.65, 'rgba(18, 12, 16, 0.14)');
      lidSh.addColorStop(1.0, 'rgba(18, 12, 16, 0.0)');
      g.fillStyle = lidSh;
      g.fillRect(16, 20, 130, 38);

      // Crisp dual specular catchlights
      g.fillStyle = 'rgba(255, 255, 255, 0.96)';
      g.beginPath(); g.ellipse(ix - 9, iy - 8, 5.4, 4.2, -0.35, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255, 250, 240, 0.72)';
      g.beginPath(); g.arc(ix + 10, iy + 8, 2.5, 0, Math.PI * 2); g.fill();
      g.restore();

      // 3. Soft lower lash line
      g.strokeStyle = 'rgba(42, 22, 22, 0.45)';
      g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(32, 58);
      g.bezierCurveTo(56, 81, 108, 82, 134, 61);
      g.stroke();

      // 4. Sleek dark winged cat-eye eyeliner & curled lashes sweeping upward on outer corner!
      g.fillStyle = '#110c0e';
      g.beginPath();
      g.moveTo(8, 38);                                // Sharp lifted cat-eye wing tip
      g.quadraticCurveTo(22, 46, 26, 52);
      g.bezierCurveTo(50, 23, 108, 24, 138, 59);      // Upper lid top curve
      g.bezierCurveTo(108, 34, 54, 33, 30, 56);       // Inner lash rim
      g.quadraticCurveTo(18, 50, 8, 38);
      g.closePath();
      g.fill();

      // Delicate outer curled lash wisps
      g.strokeStyle = '#110c0e';
      g.lineWidth = 2.3;
      g.lineCap = 'round';
      [[24, 46, 12, 30], [34, 39, 22, 23], [48, 33, 39, 19], [64, 30, 58, 17]].forEach(([x0, y0, x1, y1]) => {
        g.beginPath();
        g.moveTo(x0, y0);
        g.quadraticCurveTo((x0 + x1) * 0.5 - 3, (y0 + y1) * 0.5 + 3, x1, y1);
        g.stroke();
      });

      // Subtle upper eyelid crease arc
      g.strokeStyle = 'rgba(110, 56, 48, 0.42)';
      g.lineWidth = 2.0;
      g.beginPath();
      g.moveTo(32, 30);
      g.bezierCurveTo(64, 14, 108, 18, 134, 44);
      g.stroke();

      return this.crisp(new THREE.CanvasTexture(c), true);
    }

    // Soft radial peach-rose blush texture for cheeks (natural glow instead of flat circle!)
    getSoftBlushTexture() {
      if (this._blushTex) return this._blushTex;
      const c = document.createElement('canvas');
      c.width = 96; c.height = 96;
      const g = c.getContext('2d');
      const grd = g.createRadialGradient(48, 48, 4, 48, 48, 44);
      grd.addColorStop(0.0, 'rgba(235, 92, 112, 0.85)');
      grd.addColorStop(0.5, 'rgba(235, 112, 128, 0.38)');
      grd.addColorStop(1.0, 'rgba(235, 112, 128, 0.0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, 96, 96);
      this._blushTex = this.crisp(new THREE.CanvasTexture(c), true);
      return this._blushTex;
    }

    // Fine satin crimson dress fabric sheen texture
    makeDressSatinTexture() {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, 128, 128);
      grad.addColorStop(0.0, '#c81e46');
      grad.addColorStop(0.45, '#a81437');
      grad.addColorStop(0.75, '#d4264f');
      grad.addColorStop(1.0, '#8f102e');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
      // Subtle silk twill micro-grain
      g.strokeStyle = 'rgba(255, 220, 230, 0.06)';
      g.lineWidth = 1;
      for (let i = -128; i < 256; i += 4) {
        g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.stroke();
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(3, 3);
      return this.crisp(tex, true);
    }

    // Glowing modern smartphone screen texture for passenger's hand
    makePhoneScreenTexture() {
      const c = document.createElement('canvas');
      c.width = 64; c.height = 128;
      const g = c.getContext('2d');
      const bg = g.createLinearGradient(0, 0, 64, 128);
      bg.addColorStop(0, '#ec4899');
      bg.addColorStop(0.55, '#6366f1');
      bg.addColorStop(1, '#0f172a');
      g.fillStyle = bg;
      g.fillRect(0, 0, 64, 128);
      g.fillStyle = 'rgba(255,255,255,0.92)';
      g.font = 'bold 16px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.fillText('15:04', 32, 34);
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.fillRect(8, 52, 48, 18);
      g.fillRect(8, 76, 48, 18);
      g.fillStyle = 'rgba(255,255,255,0.75)';
      g.fillRect(14, 58, 28, 4);
      g.fillRect(14, 82, 34, 4);
      return this.crisp(new THREE.CanvasTexture(c), true);
    }

    // ---- Phase 4: Automotive Cockpit Micro-Grain Bump & Authentic Fiat Egea Control Panel Textures ----

    // Fine pebbled soft-touch TPU/vinyl grain bumpMap for Fiat Egea dashboard & upper door trim
    getDashGrainBumpTexture() {
      if (this._dashBumpTex) return this._dashBumpTex;
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#808080';
      g.fillRect(0, 0, 256, 256);
      // Fine deterministic automotive pebble micro-grain
      for (let i = 0; i < 6400; i++) {
        const x = (i * 73 + (i % 17) * 19) % 256;
        const y = (i * 137 + (i % 29) * 11) % 256;
        const v = 104 + ((i * 31) % 52);
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect(x, y, 2, 2);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(10, 10);
      this._dashBumpTex = this.crisp(tex, false);
      return this._dashBumpTex;
    }

    // Grained automotive leather bumpMap for steering wheel, hub, armrest, bolsters & shifter knob
    getLeatherGrainBumpTexture() {
      if (this._leatherBumpTex) return this._leatherBumpTex;
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#787878';
      g.fillRect(0, 0, 256, 256);
      // Organic pebble-leather cell pattern
      for (let y = 0; y < 256; y += 6) {
        for (let x = 0; x < 256; x += 6) {
          const jitterX = ((x * 13 + y * 7) % 3) - 1;
          const jitterY = ((x * 5 + y * 11) % 3) - 1;
          const hi = 142 + ((x * 7 + y * 13) % 36);
          g.fillStyle = `rgb(${hi},${hi},${hi})`;
          g.beginPath();
          g.arc(x + 3 + jitterX, y + 3 + jitterY, 2.3, 0, Math.PI * 2);
          g.fill();
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(8, 8);
      this._leatherBumpTex = this.crisp(tex, false);
      return this._leatherBumpTex;
    }

    // Woven charcoal upholstery bumpMap matching Fiat Egea seat fabric
    getSeatFabricBumpTexture() {
      if (this._seatBumpTex) return this._seatBumpTex;
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#707070';
      g.fillRect(0, 0, 128, 128);
      for (let y = 0; y < 128; y += 4) {
        for (let x = 0; x < 128; x += 4) {
          const diag = ((x + y) / 4) % 2 === 0;
          g.fillStyle = diag ? '#a6a6a6' : '#525252';
          g.fillRect(x, y, 3, 2);
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(8, 8);
      this._seatBumpTex = this.crisp(tex, false);
      return this._seatBumpTex;
    }

    // Woven headliner tricot fabric bumpMap for light-grey roof & A/B/C pillars
    getHeadlinerBumpTexture() {
      if (this._headlinerBumpTex) return this._headlinerBumpTex;
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#808080';
      g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 2200; i++) {
        const v = 112 + ((i * 19) % 34);
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect((i * 41) % 128, (i * 89) % 128, 2, 1);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(14, 14);
      this._headlinerBumpTex = this.crisp(tex, false);
      return this._headlinerBumpTex;
    }

    // Decorative Fiat Egea Left-of-Steering-Wheel Control Pod (Headlight Leveling, Cluster Dimmer, Fog Lamps, Trunk/ASR)
    makeLeftDashSwitchPodTexture() {
      const c = document.createElement('canvas');
      c.width = 384; c.height = 192;
      const g = c.getContext('2d');

      // Matte obsidian bezel backing with subtle upper bevel
      const bg = g.createLinearGradient(0, 0, 0, 192);
      bg.addColorStop(0, '#181c24');
      bg.addColorStop(1, '#090b10');
      g.fillStyle = bg;
      g.fillRect(0, 0, 384, 192);
      g.strokeStyle = '#334155';
      g.lineWidth = 4;
      g.strokeRect(4, 4, 376, 184);

      const drawBtn = (x, y, w, h, topLbl, subLbl, accent = '#e2e8f0', glow = false) => {
        g.fillStyle = '#121620';
        g.fillRect(x, y, w, h);
        g.strokeStyle = '#2a3344';
        g.lineWidth = 2;
        g.strokeRect(x, y, w, h);
        // Subtle top button bevel highlight
        g.fillStyle = 'rgba(255,255,255,0.06)';
        g.fillRect(x + 2, y + 2, w - 4, 5);

        if (glow) {
          g.shadowColor = accent;
          g.shadowBlur = 7;
        }
        g.fillStyle = accent;
        g.font = '800 22px "Segoe UI", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(topLbl, x + w / 2, y + h * (subLbl ? 0.38 : 0.52));
        if (subLbl) {
          g.font = '700 13px "Segoe UI", sans-serif';
          g.fillStyle = '#94a3b8';
          g.fillText(subLbl, x + w / 2, y + h * 0.76);
        }
        g.shadowBlur = 0;
      };

      // Top row: Far Yükseklik Ayarı (▲ / ▼), Kadran Işık Şiddeti (+ / -), Ön Sis Farı
      drawBtn(16,  16, 80, 74, '▲  ▼', 'FAR AYAR', '#fde68a', true);
      drawBtn(106, 16, 84, 74, '☀ +/-', 'KADRAN', '#fb923c', true);
      drawBtn(200, 16, 80, 74, '≡D', 'ÖN SİS', '#4ade80', true);
      drawBtn(290, 16, 78, 74, 'D≡', 'ARKA SİS', '#f59e0b', true);

      // Bottom row: Far Seviye Göstergesi (0-1-2-3), ASR/ESP OFF, Bagaj Açma, Menü
      // Illuminated rotary level scale indicator (0 1 2 3)
      g.fillStyle = '#0c1018';
      g.fillRect(16, 102, 174, 74);
      g.strokeStyle = '#2a3344';
      g.lineWidth = 2;
      g.strokeRect(16, 102, 174, 74);
      g.fillStyle = '#94a3b8';
      g.font = '700 12px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.fillText('FAR SEVİYE • IŞIK', 103, 120);
      ['0', '1', '2', '3'].forEach((n, idx) => {
        const bx = 38 + idx * 42;
        const active = idx === 1;
        g.fillStyle = active ? '#fb923c' : '#cbd5e1';
        if (active) {
          g.fillStyle = 'rgba(251, 146, 60, 0.22)';
          g.fillRect(bx - 13, 134, 26, 28);
          g.fillStyle = '#fb923c';
        }
        g.font = '900 20px monospace';
        g.fillText(n, bx, 150);
      });

      drawBtn(200, 102, 80, 74, 'ESP', 'OFF', '#cbd5e1', false);
      drawBtn(290, 102, 78, 74, '🚘', 'BAGAJ', '#e2e8f0', false);

      return this.crisp(new THREE.CanvasTexture(c), true);
    }

    // Center Console Recessed USB / AUX / 12V Power Socket Panel (matches Fiat Egea reference photo!)
    makeUsbAuxPanelTexture() {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 64;
      const g = c.getContext('2d');
      g.fillStyle = '#090b10';
      g.fillRect(0, 0, 256, 64);
      g.strokeStyle = '#27303f';
      g.lineWidth = 2;
      g.strokeRect(2, 2, 252, 60);

      // Backlit USB port
      g.fillStyle = '#1e293b';
      g.fillRect(26, 22, 34, 18);
      g.strokeStyle = '#94a3b8';
      g.strokeRect(26, 22, 34, 18);
      g.fillStyle = '#38bdf8';
      g.fillRect(32, 28, 22, 4);
      g.fillStyle = '#cbd5e1';
      g.font = '800 11px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.fillText('USB', 43, 52);

      // AUX 3.5mm jack
      g.beginPath(); g.arc(106, 31, 9, 0, Math.PI * 2);
      g.fillStyle = '#020408'; g.fill();
      g.strokeStyle = '#cbd5e1'; g.lineWidth = 2.5; g.stroke();
      g.fillStyle = '#cbd5e1';
      g.fillText('AUX', 106, 52);

      // 12V Power Socket Cap with chrome outer ring
      g.beginPath(); g.arc(194, 31, 18, 0, Math.PI * 2);
      g.fillStyle = '#11151d'; g.fill();
      g.strokeStyle = '#cbd5e1'; g.lineWidth = 3; g.stroke();
      g.fillStyle = '#f8fafc';
      g.font = '900 12px monospace';
      g.textBaseline = 'middle';
      g.fillText('12V', 194, 32);

      return this.crisp(new THREE.CanvasTexture(c), true);
    }

    // Fine perforated acoustic door speaker grille texture
    makeSpeakerGrilleTexture() {
      if (this._speakerTex) return this._speakerTex;
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#11151d';
      g.fillRect(0, 0, 128, 128);
      g.fillStyle = '#05070b';
      for (let y = 6; y < 128; y += 8) {
        const off = ((y / 8) % 2) * 4;
        for (let x = 6; x < 128; x += 8) {
          g.beginPath();
          g.arc(x + off, y, 2.3, 0, Math.PI * 2);
          g.fill();
        }
      }
      this._speakerTex = this.crisp(new THREE.CanvasTexture(c), true);
      return this._speakerTex;
    }

    // Subtle embossed passenger dashboard 'AIRBAG' badge matching Fiat Egea reference photo
    makeDashAirbagEmbossedTexture() {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 32;
      const g = c.getContext('2d');
      g.clearRect(0, 0, 128, 32);
      g.fillStyle = 'rgba(148, 163, 184, 0.55)';
      g.font = '800 16px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('AIRBAG', 64, 16);
      return this.crisp(new THREE.CanvasTexture(c), true);
    }
  }

  CC.TextureFactory = TextureFactory;
})(window.CaddeCity = window.CaddeCity || {});
