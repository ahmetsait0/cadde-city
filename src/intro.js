(function (CC) {
  'use strict';

  const M = CC.MathUtil;

  // Opening cutscene: the driver walks out of T.C. Aksaray Valiliği, crosses to the parked car,
  // opens the driver door and gets in. Then the camera blends into the normal driving view.
  // World convention: player car at z = 0, road scrolls toward +z; right sidewalk x 8.2 .. 16.6.

  const ENTRANCE_Z = -3.0;
  const FRONT_X = 11.6;            // building facade (faces the road, -x side)
  const WALK_SPEED = 2.05;         // m/s, brisk walk
  const DOOR_OPEN = 1.05;          // rad

  function canvasTex(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    if (THREE.sRGBEncoding) t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 4;
    return t;
  }

  function drawStar(g, cx, cy, rOut, rIn, rot) {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? rOut : rIn;
      const a = rot + i * Math.PI / 5;
      g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
  }

  // Turkish flag proportions (G = height): crescent outer circle at 0.5G, inner offset 0.0625G
  function makeFlagTexture() {
    return canvasTex(300, 200, (g, w, h) => {
      g.fillStyle = '#e30a17';
      g.fillRect(0, 0, w, h);
      const G = h;
      g.fillStyle = '#ffffff';
      g.beginPath(); g.arc(0.5 * G, h / 2, 0.25 * G, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#e30a17';
      g.beginPath(); g.arc(0.5625 * G, h / 2, 0.2 * G, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffffff';
      drawStar(g, 0.5625 * G + 0.2 * G + 0.1667 * G * 0.75, h / 2, 0.125 * G, 0.05 * G, Math.PI);
    });
  }

  function makeSignTexture() {
    return canvasTex(1024, 112, (g, w, h) => {
      const grd = g.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, '#f5f0e4'); grd.addColorStop(1, '#ddd3bd');
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#a88a4a'; g.lineWidth = 5; g.strokeRect(6, 6, w - 12, h - 12);
      g.fillStyle = '#7a1018';
      g.beginPath(); g.arc(70, h / 2, 34, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(66, h / 2, 20, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#7a1018';
      g.beginPath(); g.arc(71, h / 2, 16, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff';
      drawStar(g, 90, h / 2, 9, 3.6, Math.PI);
      g.fillStyle = '#1e2a44';
      g.font = 'bold 62px "Times New Roman", Georgia, serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('T.C. AKSARAY VALİLİĞİ', w / 2 + 34, h / 2 + 3);
    });
  }

  // Front facade: light stone with 4 floors of windows, the centre bottom is left for the portico
  function makeFacadeTexture() {
    return canvasTex(1024, 768, (g, w, h) => {
      g.fillStyle = '#e8dfcb'; g.fillRect(0, 0, w, h);
      // stone courses
      g.strokeStyle = 'rgba(120, 100, 70, 0.18)'; g.lineWidth = 2;
      for (let y = 0; y < h; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      // horizontal bands between floors
      g.fillStyle = '#cbbd9c';
      [h * 0.62, h * 0.43, h * 0.24].forEach(y => g.fillRect(0, y, w, 10));
      g.fillStyle = '#b7a27a'; g.fillRect(0, 0, w, 22);
      const cols = 9;
      for (let floor = 0; floor < 4; floor++) {
        const y0 = h * (0.06 + floor * 0.19);
        for (let c = 0; c < cols; c++) {
          const x0 = w * (0.035 + c * 0.108);
          // ground floor centre is behind the portico
          if (floor === 3 && c >= 3 && c <= 5) continue;
          g.fillStyle = '#8c7a58'; g.fillRect(x0 - 4, y0 - 4, w * 0.07 + 8, h * 0.13 + 8);
          const wg = g.createLinearGradient(0, y0, 0, y0 + h * 0.13);
          wg.addColorStop(0, '#3d5a7a'); wg.addColorStop(1, '#16243a');
          g.fillStyle = wg; g.fillRect(x0, y0, w * 0.07, h * 0.13);
          g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x0 + w * 0.035 - 2, y0, 4, h * 0.13);
          g.fillRect(x0, y0 + h * 0.05, w * 0.07, 3);
        }
      }
    });
  }

  function buildBuilding() {
    const root = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: 0xe3d9c3, roughness: 0.82, metalness: 0.02 });
    const stoneDark = new THREE.MeshStandardMaterial({ color: 0xc9bb9a, roughness: 0.85 });
    const facadeMat = new THREE.MeshStandardMaterial({ map: makeFacadeTexture(), roughness: 0.8 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0d1a2a, roughness: 0.12, metalness: 0.75 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xd6dbe2, roughness: 0.3, metalness: 0.85 });

    // Main volume: x 11.6 .. 23.6, z -12 .. 6, 13 m tall. Material index 1 = -x face (towards the road)
    const W = 18, D = 12, H = 13;
    const body = new THREE.Mesh(new THREE.BoxGeometry(D, H, W), [stone, facadeMat, stoneDark, stone, stone, stone]);
    body.position.set(FRONT_X + D / 2, H / 2 + 0.18, ENTRANCE_Z);
    root.add(body);
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(D + 0.8, 0.55, W + 0.8), stoneDark);
    cornice.position.set(FRONT_X + D / 2, H + 0.45, ENTRANCE_Z);
    root.add(cornice);

    // Steps: three marble steps up to the entrance terrace
    const stepW = 7.2;
    [[9.9, 0.15], [10.4, 0.30], [10.9, 0.45]].forEach(([x0, top]) => {
      const len = FRONT_X - x0;
      const s = new THREE.Mesh(new THREE.BoxGeometry(len, top, stepW), stone);
      s.position.set(x0 + len / 2, 0.18 + top / 2, ENTRANCE_Z);
      root.add(s);
    });

    // Portico: four columns and a canopy carrying the sign
    [-2.6, -1.0, 1.0, 2.6].forEach(dz => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 4.8, 14), stone);
      col.position.set(10.75, 0.63 + 2.4, ENTRANCE_Z + dz);
      root.add(col);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.2, 0.66), stoneDark);
      base.position.set(10.75, 0.73, ENTRANCE_Z + dz);
      root.add(base);
    });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.7, 7.4), stoneDark);
    canopy.position.set(10.85, 5.78, ENTRANCE_Z);
    root.add(canopy);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 0.66), new THREE.MeshBasicMaterial({ map: makeSignTexture(), toneMapped: false }));
    sign.position.set(10.09, 5.78, ENTRANCE_Z);
    sign.rotation.y = -Math.PI / 2;
    root.add(sign);

    // Glass entrance doors (left leaf slides open as the driver walks out)
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.3, 3.0), steel);
    doorFrame.position.set(FRONT_X - 0.02, 0.63 + 1.65, ENTRANCE_Z);
    root.add(doorFrame);
    const doorBack = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 3.05), new THREE.MeshBasicMaterial({ color: 0x1a1408 }));
    doorBack.position.set(FRONT_X - 0.09, 0.63 + 1.55, ENTRANCE_Z);
    doorBack.rotation.y = -Math.PI / 2;
    root.add(doorBack);
    const leafGeo = new THREE.BoxGeometry(0.05, 3.0, 1.33);
    const leafL = new THREE.Mesh(leafGeo, glass);
    const leafR = new THREE.Mesh(leafGeo, glass);
    leafL.position.set(FRONT_X - 0.12, 0.63 + 1.52, ENTRANCE_Z - 0.68);
    leafR.position.set(FRONT_X - 0.12, 0.63 + 1.52, ENTRANCE_Z + 0.68);
    root.add(leafL, leafR);

    // Flagpoles with waving Turkish flags
    const flagTex = makeFlagTexture();
    const flags = [];
    [-5.4, 5.4].forEach(dz => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 9.6, 10), steel);
      pole.position.set(9.2, 0.18 + 4.8, ENTRANCE_Z + dz);
      root.add(pole);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.9, roughness: 0.25 }));
      ball.position.set(9.2, 0.18 + 9.68, ENTRANCE_Z + dz);
      root.add(ball);
      const geo = new THREE.PlaneGeometry(2.55, 1.7, 14, 1);
      geo.translate(1.275, 0, 0);
      const flag = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: 0.75 }));
      flag.position.set(9.2, 0.18 + 8.65, ENTRANCE_Z + dz);
      flag.rotation.y = Math.PI * 0.62;
      root.add(flag);
      flags.push({ mesh: flag, base: geo.attributes.position.array.slice(0), seed: dz });
    });

    return { root, leafL, flags };
  }

  // Low-poly driver: jacket, jeans, sneakers. Origin at the feet, facing +z
  function buildDriver() {
    const root = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial({ color: 0xd9a77e, roughness: 0.7 });
    const jacket = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.6 });
    const shirt = new THREE.MeshStandardMaterial({ color: 0xf1f1f1, roughness: 0.8 });
    const jeans = new THREE.MeshStandardMaterial({ color: 0x2b4466, roughness: 0.85 });
    const shoe = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });
    const hair = new THREE.MeshStandardMaterial({ color: 0x1b120c, roughness: 0.9 });

    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.34, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.015;
    root.add(shadow);

    const hips = new THREE.Group();
    hips.position.y = 0.92;
    root.add(hips);

    const legs = [];
    [-0.1, 0.1].forEach(x => {
      const piv = new THREE.Group();
      piv.position.set(x, 0, 0);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.86, 0.17), jeans);
      leg.position.y = -0.43;
      piv.add(leg);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.09, 0.28), shoe);
      foot.position.set(0, -0.875, 0.05);
      piv.add(foot);
      hips.add(piv);
      legs.push(piv);
    });

    const torso = new THREE.Group();
    hips.add(torso);
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.62, 0.25), jacket);
    chest.position.y = 0.33;
    torso.add(chest);
    const tee = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.5, 0.02), shirt);
    tee.position.set(0, 0.36, 0.13);
    torso.add(tee);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.1, 8), skin);
    neck.position.y = 0.69;
    torso.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), skin);
    head.scale.set(1, 1.12, 1.02);
    head.position.y = 0.84;
    torso.add(head);
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
    hairCap.position.set(0, 0.875, -0.008);
    torso.add(hairCap);

    const arms = [];
    [-0.27, 0.27].forEach(x => {
      const piv = new THREE.Group();
      piv.position.set(x, 0.6, 0);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.6, 0.13), jacket);
      arm.position.y = -0.3;
      piv.add(arm);
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 0.1), skin);
      hand.position.y = -0.65;
      piv.add(hand);
      torso.add(piv);
      arms.push(piv);
    });

    return { root, hips, torso, legs, arms };
  }

  // Driver-door overlay on the exterior car body (the body itself has no separate door mesh)
  function buildCarDoor(playerCar) {
    const parent = playerCar.extBodyTilt || playerCar.exteriorRoot;
    const paint = playerCar.extPaintMat || new THREE.MeshStandardMaterial({ color: 0xb01418 });
    const hingeZ = -0.86;
    const hinge = new THREE.Group();
    hinge.position.set(-0.955, 0, hingeZ);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.52, 1.1), paint);
    panel.position.set(0, 0.57, 0.55);
    hinge.add(panel);
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.4, 0.98),
      new THREE.MeshStandardMaterial({ color: 0x0a1220, metalness: 0.85, roughness: 0.1 }));
    win.position.set(0.12, 1.05, 0.56);
    win.rotation.z = 0.3;
    hinge.add(win);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.035, 0.16),
      new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5 }));
    handle.position.set(-0.035, 0.74, 0.86);
    hinge.add(handle);
    hinge.visible = false;
    parent.add(hinge);

    // Dark cabin opening revealed once the door swings out
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.92), new THREE.MeshBasicMaterial({ color: 0x0b0d12 }));
    hole.position.set(-0.958, 0.86, hingeZ + 0.55);
    hole.rotation.y = -Math.PI / 2;
    hole.visible = false;
    parent.add(hole);
    return { hinge, hole };
  }

  class IntroScene {
    constructor(scene, playerCar) {
      this.scene = scene;
      this.playerCar = playerCar;
      const b = buildBuilding();
      this.building = b.root;
      this.entranceLeaf = b.leafL;
      this.flags = b.flags;
      this.building.visible = false;
      scene.add(this.building);

      const d = buildDriver();
      this.driver = d;
      d.root.visible = false;
      scene.add(d.root);

      this.door = null; // built lazily once the exterior car exists
      this.active = false;
      this.phase = 'idle';
      this.t = 0;
      this.camPos = new THREE.Vector3();
      this.camLook = new THREE.Vector3();
      this._v = new THREE.Vector3();
      this._buildOverlay();
    }

    _buildOverlay() {
      const el = document.createElement('div');
      el.id = 'intro-overlay';
      el.className = 'hidden';
      el.innerHTML = '<div class="intro-bar top"></div><div class="intro-bar bottom"></div>' +
        '<div class="intro-caption"><span class="intro-pin">📍</span><div><b>T.C. Aksaray Valiliği</b><small>Aksaray • Merkez</small></div></div>' +
        '<button type="button" class="intro-skip">Geç ⏭</button><div class="intro-fade"></div>';
      document.body.appendChild(el);
      this.overlay = el;
      this.skipBtn = el.querySelector('.intro-skip');
      this.fadeEl = el.querySelector('.intro-fade');
      this.skipBtn.addEventListener('click', (e) => { e.currentTarget.blur(); this.skip(); });
    }

    // Ground height under the driver: road 0, curb/sidewalk 0.18, then the three steps
    _groundY(x) {
      if (x >= 10.9) return 0.63;
      if (x >= 10.4) return 0.48;
      if (x >= 9.9) return 0.33;
      if (x >= 8.0) return 0.18;
      return 0;
    }

    start(carX, onBlend, onDone) {
      if (!this.door && this.playerCar.exteriorRoot) this.door = buildCarDoor(this.playerCar);
      this.onBlend = onBlend;
      this.onDone = onDone;
      this.carX = carX;
      this.active = true;
      this.phase = 'walk';
      this.t = 0;
      this.building.position.set(0, 0, 0);
      this.building.visible = true;
      this.driver.root.visible = true;
      this.driver.root.scale.set(1, 1, 1);
      this.overlay.classList.remove('hidden', 'out');
      this.fadeEl.style.opacity = '0';
      if (this.door) { this.door.hinge.visible = false; this.door.hole.visible = false; this.door.hinge.rotation.y = 0; }

      const cx = carX;
      // Walk path: out of the doors, down the steps, around the front bumper, along the driver side
      this.path = [
        [12.4, ENTRANCE_Z], [10.2, ENTRANCE_Z - 0.2], [7.7, -3.35],
        [cx + 0.2, -3.45], [cx - 1.3, -2.75], [cx - 1.32, 0.12]
      ];
      this.segLens = [];
      this.pathLen = 0;
      for (let i = 1; i < this.path.length; i++) {
        const l = Math.hypot(this.path[i][0] - this.path[i - 1][0], this.path[i][1] - this.path[i - 1][1]);
        this.segLens.push(l);
        this.pathLen += l;
      }
      this.walkDist = 0;
      this.heading = -Math.PI / 2;
      this.footY = this._groundY(12.4);
      this._placeDriver(12.4, ENTRANCE_Z, 0);

      // Opening shot: from across the road, looking at the entrance
      this.camPos.set(cx - 4.6, 1.9, 6.2);
      this.camLook.set(11.2, 3.0, ENTRANCE_Z - 0.4);
    }

    _pointAt(dist) {
      let d = dist;
      for (let i = 0; i < this.segLens.length; i++) {
        if (d <= this.segLens[i] || i === this.segLens.length - 1) {
          const a = this.path[i], b = this.path[i + 1];
          const f = M.clamp(d / this.segLens[i], 0, 1);
          return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(b[0] - a[0], b[1] - a[1])];
        }
        d -= this.segLens[i];
      }
      const last = this.path[this.path.length - 1];
      return [last[0], last[1], 0];
    }

    _placeDriver(x, z, dt) {
      const gy = this._groundY(x);
      this.footY = dt > 0 ? M.expDamp(this.footY, gy, 14, dt) : gy;
      this.driver.root.position.set(x, this.footY, z);
    }

    _animateWalk(cycle, amount) {
      const d = this.driver;
      const s = Math.sin(cycle) * amount;
      d.legs[0].rotation.x = s * 0.62;
      d.legs[1].rotation.x = -s * 0.62;
      d.arms[0].rotation.x = -s * 0.5;
      d.arms[1].rotation.x = s * 0.5;
      d.hips.position.y = 0.92 + Math.abs(Math.cos(cycle)) * 0.035 * amount;
      d.torso.rotation.x = 0.05 * amount;
    }

    skip() {
      if (!this.active || this.phase === 'blend') return;
      this._enterBlend(true);
    }

    _enterBlend(skipped) {
      this.phase = 'blend';
      this.t = 0;
      this.driver.root.visible = false;
      if (this.door) { this.door.hinge.visible = false; this.door.hole.visible = false; }
      this.overlay.classList.add('out');
      this.blendDur = skipped ? 0.5 : 0.9;
      if (this.onBlend) this.onBlend(skipped);
    }

    _finish() {
      this.active = false;
      this.phase = 'idle';
      this.overlay.classList.add('hidden');
      if (this.onDone) this.onDone();
    }

    // Returns the blend weight (0..1) toward the gameplay camera, or -1 while the intro owns the camera
    update(dt, nowSec, camera, audio) {
      this._waveFlags(nowSec);
      if (!this.active) return -1;
      this.t += dt;
      const d = this.driver;
      const cx = this.carX;

      // Entrance door slides open while the driver walks out
      if (this.phase === 'walk') this.entranceLeaf.position.z = ENTRANCE_Z - 0.68 - M.clamp(this.t * 1.6, 0, 1.25);

      if (this.phase === 'walk') {
        const startDelay = 0.55;
        if (this.t > startDelay) this.walkDist = Math.min(this.pathLen, this.walkDist + WALK_SPEED * dt);
        const [x, z, hdg] = this._pointAt(this.walkDist);
        const turnRate = 9;
        let diff = hdg - this.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.heading += diff * Math.min(1, turnRate * dt);
        d.root.rotation.y = this.heading;
        this._placeDriver(x, z, dt);
        const moving = this.t > startDelay && this.walkDist < this.pathLen;
        this._animateWalk(this.walkDist * 3.1, moving ? 1 : 0);

        // Camera: wide establishing shot, then a smooth follow from the road side
        const follow = M.clamp((this.t - 1.6) / 1.6, 0, 1);
        const wantPos = this._v.set(
          M.lerp(cx - 4.6, Math.min(x - 4.6, cx - 4.0), follow),
          M.lerp(1.9, 2.25, follow),
          M.lerp(6.2, z + 6.2, follow)
        );
        this.camPos.x = M.expDamp(this.camPos.x, wantPos.x, 2.4, dt);
        this.camPos.y = M.expDamp(this.camPos.y, wantPos.y, 2.4, dt);
        this.camPos.z = M.expDamp(this.camPos.z, wantPos.z, 2.4, dt);
        const lookX = M.lerp(11.2, x, follow), lookY = M.lerp(3.0, this.footY + 1.15, follow), lookZ = M.lerp(ENTRANCE_Z - 0.4, z, follow);
        this.camLook.x = M.expDamp(this.camLook.x, lookX, 3.2, dt);
        this.camLook.y = M.expDamp(this.camLook.y, lookY, 3.2, dt);
        this.camLook.z = M.expDamp(this.camLook.z, lookZ, 3.2, dt);

        if (this.walkDist >= this.pathLen) {
          this.phase = 'door';
          this.t = 0;
          this.doorSoundDone = false;
          this.doorOpenSound = false;
          if (this.door) { this.door.hinge.visible = true; }
        }
      } else if (this.phase === 'door') {
        // 0-0.35 turn to the car, 0.35-0.95 door opens, 0.95-1.75 step in, 1.75-2.3 door shuts
        const t = this.t;
        const turn = M.clamp(t / 0.35, 0, 1);
        let diff = Math.PI / 2 - this.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        d.root.rotation.y = this.heading + diff * M.easeInOut(turn);
        this._animateWalk(0, 0);
        d.arms[1].rotation.x = -1.1 * M.clamp((t - 0.2) / 0.25, 0, 1) * (1 - M.clamp((t - 0.95) / 0.3, 0, 1));

        let open = 0;
        if (t < 0.35) open = 0;
        else if (t < 0.95) open = M.easeInOut((t - 0.35) / 0.6);
        else if (t < 1.75) open = 1;
        else open = 1 - M.easeInOut(M.clamp((t - 1.75) / 0.42, 0, 1));
        if (this.door) {
          this.door.hinge.rotation.y = -open * DOOR_OPEN;
          this.door.hole.visible = open > 0.04;
        }
        if (t > 0.35 && !this.doorOpenSound) { this.doorOpenSound = true; if (audio && audio.playCarDoor) audio.playCarDoor(false); }

        // Step in: slide toward the seat, duck and shrink out of sight behind the door frame
        const inF = M.easeInOut(M.clamp((t - 0.95) / 0.8, 0, 1));
        const px = M.lerp(cx - 1.32, cx - 0.42, inF);
        const pz = M.lerp(0.12, 0.05, inF);
        d.root.position.set(px, M.lerp(0, 0.12, inF), pz);
        d.root.rotation.y = M.lerp(Math.PI / 2, Math.PI, inF);
        d.torso.rotation.x = 0.55 * Math.sin(inF * Math.PI);
        d.hips.position.y = 0.92 - inF * 0.38;
        d.legs[0].rotation.x = d.legs[1].rotation.x = -1.2 * inF;
        d.root.visible = inF < 0.98;

        if (t > 2.05 && !this.doorSoundDone) {
          this.doorSoundDone = true;
          if (audio && audio.playCarDoor) audio.playCarDoor(true);
        }

        this.camPos.x = M.expDamp(this.camPos.x, cx - 4.3, 2.0, dt);
        this.camPos.y = M.expDamp(this.camPos.y, 1.8, 2.0, dt);
        this.camPos.z = M.expDamp(this.camPos.z, 3.9, 2.0, dt);
        this.camLook.x = M.expDamp(this.camLook.x, cx - 0.9, 3, dt);
        this.camLook.y = M.expDamp(this.camLook.y, 1.0, 3, dt);
        this.camLook.z = M.expDamp(this.camLook.z, -0.3, 3, dt);

        if (t >= 2.3) this._enterBlend(false);
      }

      if (this.phase === 'blend') {
        // Dip to black, cut to the driver's seat at the darkest point, then fade back in
        const w = M.clamp(this.t / this.blendDur, 0, 1);
        this.fadeEl.style.opacity = (1 - Math.abs(2 * w - 1)).toFixed(3);
        if (this.t >= this.blendDur) { this.fadeEl.style.opacity = '0'; this._finish(); return 1; }
        return w;
      }

      camera.position.copy(this.camPos);
      camera.lookAt(this.camLook);
      return -1;
    }

    // The last intro camera pose, used by the caller to blend into the gameplay camera
    getPose(outPos, outQuat, camera) {
      outPos.copy(this.camPos);
      camera.position.copy(this.camPos);
      camera.lookAt(this.camLook);
      outQuat.copy(camera.quaternion);
    }

    _waveFlags(nowSec) {
      if (!this.building.visible) return;
      for (const f of this.flags) {
        const pos = f.mesh.geometry.attributes.position;
        const arr = pos.array, base = f.base;
        for (let i = 0; i < arr.length; i += 3) {
          const x = base[i];
          arr[i + 2] = Math.sin(x * 2.4 - nowSec * 5.2 + f.seed) * 0.13 * (x / 2.55);
        }
        pos.needsUpdate = true;
      }
    }

    // Driving: the building scrolls past with the road and is hidden once it is far behind
    scroll(moveZ) {
      if (!this.building.visible || this.active) return;
      this.building.position.z += moveZ;
      if (this.building.position.z > 60) this.building.visible = false;
    }

    hide() {
      this.active = false;
      this.phase = 'idle';
      this.building.visible = false;
      this.driver.root.visible = false;
      this.overlay.classList.add('hidden');
      if (this.door) { this.door.hinge.visible = false; this.door.hole.visible = false; }
    }
  }

  CC.IntroScene = IntroScene;
})(window.CaddeCity = window.CaddeCity || {});
