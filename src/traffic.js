(function (CC) {
  'use strict';

  const M = CC.MathUtil;
  const CFG = CC.CONFIG;

  const SAMPLE_PLATES = [
    '68 AKS 068', '68 EGE 412', '34 IST 412', '68 CAD 680',
    '34 BJK 190', '06 ANK 771', '68 HSK 168', '35 IZM 619',
    '68 TKS 924', '34 FB 1907'
  ];

  // Build a beveled sculpted side-profile ExtrudeGeometry centered along X (width) with -Z = FRONT, +Z = REAR
  function makeVehicleProfileGeo(pointsZY, width, bevel = 0.055) {
    const shape = new THREE.Shape();
    shape.moveTo(pointsZY[0][0], pointsZY[0][1]);
    for (let i = 1; i < pointsZY.length; i++) {
      shape.lineTo(pointsZY[i][0], pointsZY[i][1]);
    }
    shape.closePath();
    const innerW = Math.max(0.08, width - bevel * 2);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: innerW,
      bevelEnabled: bevel > 0,
      bevelThickness: bevel,
      bevelSize: bevel * 0.78,
      bevelSegments: 2,
      curveSegments: 4
    });
    geo.translate(0, 0, -innerW / 2);
    geo.rotateY(-Math.PI / 2); // maps shape X (-hl..+hl) -> world Z (-hl FRONT .. +hl REAR)
    geo.computeVertexNormals();
    return geo;
  }

  class TrafficManager {
    constructor(scene, texFactory) {
      this.scene = scene;
      this.tf = texFactory;
      this.pool = [];
      this.POOL_SIZE = 16;

      // Shared materials & sculpted low-poly geometries (built ONCE for locked 60 FPS!)
      this.glassMat = new THREE.MeshStandardMaterial({ color: 0x0b1526, metalness: 0.86, roughness: 0.10, envMapIntensity: 1.15 });
      this.darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x161b24, roughness: 0.76, metalness: 0.14 });
      this.chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.90, roughness: 0.16 });
      this.treadMat = new THREE.MeshStandardMaterial({ color: 0x11151d, roughness: 0.92 });
      this.rimMat = new THREE.MeshBasicMaterial({ map: texFactory.getWheelRimTexture() });
      this.headMat = new THREE.MeshBasicMaterial({ color: 0xfffce0, toneMapped: false });
      this.amberMarkerMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, toneMapped: false });
      this.shadowMat = new THREE.MeshBasicMaterial({ map: texFactory.getShadowTexture(), transparent: true, depthWrite: false });
      this.taxiSignMat = new THREE.MeshBasicMaterial({ map: texFactory.makeTaxiSignTexture(), toneMapped: false });
      this.dolmusSignMat = new THREE.MeshBasicMaterial({ map: texFactory.makeDolmusSignTexture(), toneMapped: false });
      this.policeSignMat = new THREE.MeshBasicMaterial({ map: texFactory.makePoliceSignTexture(), toneMapped: false });
      this.truckRearMat = new THREE.MeshBasicMaterial({ map: texFactory.makeTruckRearTexture() });
      this.cargoMat = new THREE.MeshStandardMaterial({ color: 0xeef2f6, roughness: 0.52, metalness: 0.12 });
      this.minibusStripeMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.38, metalness: 0.18 });
      this.taxiCheckMat = new THREE.MeshStandardMaterial({ map: this._makeTaxiCheckerTex(), roughness: 0.45 });
      this.headHaloMat = new THREE.SpriteMaterial({
        map: texFactory.getLampHaloTexture(),
        color: 0xfef9c3,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });

      this.carWheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.25, 16);
      this.carWheelGeo.rotateZ(Math.PI / 2);
      this.coupeWheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.28, 16);
      this.coupeWheelGeo.rotateZ(Math.PI / 2);
      this.truckWheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.32, 16);
      this.truckWheelGeo.rotateZ(Math.PI / 2);

      // Shared wheel arch flare half-rings
      this.carArchGeo = new THREE.TorusGeometry(0.38, 0.042, 6, 12, Math.PI);
      this.carArchGeo.rotateY(Math.PI / 2);
      this.truckArchGeo = new THREE.TorusGeometry(0.51, 0.055, 6, 12, Math.PI);
      this.truckArchGeo.rotateY(Math.PI / 2);

      // ---- Pre-Built Sculpted ExtrudeGeometry Silhouettes for all 5 Vehicle Classes ----
      this.geos = {
        // Sedan / Taxi sculpted lower hull & fast-raked greenhouse
        sedanBody: makeVehicleProfileGeo([
          [-2.14, 0.32], [-2.10, 0.62], [-1.88, 0.78], [-1.06, 0.87],
          [1.42, 0.89], [2.10, 0.84], [2.15, 0.56], [2.10, 0.31]
        ], 1.84, 0.06),
        sedanGlass: makeVehicleProfileGeo([
          [-1.08, 0.84], [-0.46, 1.35], [0.76, 1.35], [1.44, 0.86]
        ], 1.50, 0.04),
        sedanRoof: makeVehicleProfileGeo([
          [-0.45, 1.33], [-0.36, 1.40], [0.68, 1.40], [0.78, 1.33]
        ], 1.46, 0.03),

        // Sport Coupe / Fastback Hatchback sculpted wedge
        coupeBody: makeVehicleProfileGeo([
          [-2.08, 0.26], [-2.02, 0.54], [-1.72, 0.72], [-0.94, 0.80],
          [1.36, 0.86], [2.04, 0.82], [2.08, 0.48], [2.02, 0.26]
        ], 1.88, 0.055),
        coupeGlass: makeVehicleProfileGeo([
          [-0.96, 0.78], [-0.24, 1.24], [0.72, 1.23], [1.56, 0.82]
        ], 1.48, 0.038),
        coupeRoof: makeVehicleProfileGeo([
          [-0.22, 1.22], [-0.14, 1.28], [0.64, 1.27], [0.76, 1.21]
        ], 1.42, 0.025),

        // City Dolmuş / Panelvan Minibüs (Transit / Sprinter profile)
        vanBody: makeVehicleProfileGeo([
          [-2.74, 0.38], [-2.70, 0.86], [-2.42, 1.18], [-1.86, 1.98],
          [2.64, 1.98], [2.74, 1.78], [2.74, 0.40]
        ], 1.98, 0.065),
        vanGlass: makeVehicleProfileGeo([
          [-2.40, 1.20], [-1.92, 1.88], [2.46, 1.88], [2.52, 1.20]
        ], 2.01, 0.02),

        // Fiat Doblo (Tall Turkish Commercial MPV Silhouette)
        dobloBody: makeVehicleProfileGeo([
          [-2.20, 0.34], [-2.16, 0.72], [-1.86, 0.96], [-1.18, 1.72],
          [2.06, 1.74], [2.20, 1.56], [2.20, 0.36]
        ], 1.86, 0.055),
        dobloGlass: makeVehicleProfileGeo([
          [-1.68, 1.00], [-1.16, 1.62], [1.96, 1.62], [2.04, 1.00]
        ], 1.88, 0.02),

        // Tofaş Şahin (Iconic 90s Boxy Turkish Sedan Silhouette)
        sahinBody: makeVehicleProfileGeo([
          [-2.10, 0.30], [-2.08, 0.72], [-1.10, 0.80],
          [1.36, 0.82], [2.08, 0.78], [2.10, 0.32]
        ], 1.78, 0.035),
        sahinGlass: makeVehicleProfileGeo([
          [-1.06, 0.80], [-0.66, 1.32], [0.78, 1.32], [1.26, 0.82]
        ], 1.48, 0.025),
        sahinRoof: makeVehicleProfileGeo([
          [-0.66, 1.31], [-0.60, 1.38], [0.72, 1.38], [0.78, 1.31]
        ], 1.46, 0.02),

        // European Cab-Over Semi-Truck / TIR Tractor Cab + Aero Roof Fairing
        truckCab: makeVehicleProfileGeo([
          [-4.02, 0.56], [-4.02, 1.64], [-3.88, 2.58], [-3.54, 2.74],
          [-1.92, 2.74], [-1.92, 0.56]
        ], 2.22, 0.07),
        truckFairing: makeVehicleProfileGeo([
          [-3.45, 2.72], [-2.10, 3.44], [-1.92, 3.44], [-1.92, 2.72]
        ], 2.06, 0.04)
      };

      this._buildPool();
      this._buildPoliceCruiser();
      this.reset(1);
    }

    _buildPoliceCruiser() {
      const root = new THREE.Group();
      const bodyTilt = new THREE.Group();
      root.add(bodyTilt);

      const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.45, roughness: 0.25, envMapIntensity: 0.9 });
      const policeBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, metalness: 0.52, roughness: 0.28 });
      const tailMat = new THREE.MeshBasicMaterial({ color: 0xdc2626, toneMapped: false });

      const sh = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 5.1), this.shadowMat);
      sh.rotation.x = -Math.PI / 2; sh.position.y = 0.02;
      root.add(sh);

      bodyTilt.add(new THREE.Mesh(this.geos.sedanBody, whiteMat));
      bodyTilt.add(new THREE.Mesh(this.geos.sedanGlass, this.glassMat));
      bodyTilt.add(new THREE.Mesh(this.geos.sedanRoof, whiteMat));

      // Blue Traffic Police livery stripe along sides & hood
      const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(1.90, 0.18, 3.65), policeBlueMat);
      sideStripe.position.set(0, 0.62, 0.04);
      bodyTilt.add(sideStripe);

      const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.04, 1.10), policeBlueMat);
      hoodStripe.position.set(0, 0.87, -1.42);
      hoodStripe.rotation.x = 0.08;
      bodyTilt.add(hoodStripe);

      // Rooftop Red & Blue Çakar Lightbar + TRAFİK POLİSİ center badge
      const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.06, 0.24), this.darkTrimMat);
      barBase.position.set(0, 1.44, 0.08);
      bodyTilt.add(barBase);

      const redLightMat = new THREE.MeshBasicMaterial({ color: 0xff1e1e, toneMapped: false });
      const blueLightMat = new THREE.MeshBasicMaterial({ color: 0x2563eb, toneMapped: false });
      const redBar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.20), redLightMat);
      redBar.position.set(-0.34, 1.50, 0.08);
      bodyTilt.add(redBar);
      const blueBar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.20), blueLightMat);
      blueBar.position.set(0.34, 1.50, 0.08);
      bodyTilt.add(blueBar);

      const signBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.22), [
        this.darkTrimMat, this.darkTrimMat, this.darkTrimMat, this.darkTrimMat, this.policeSignMat, this.policeSignMat
      ]);
      signBox.position.set(0, 1.50, 0.08);
      bodyTilt.add(signBox);

      // Additive Red & Blue glow halos
      const redHaloMat = new THREE.SpriteMaterial({
        map: this.tf.getLampHaloTexture(), color: 0xff2222, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false
      });
      const blueHaloMat = new THREE.SpriteMaterial({
        map: this.tf.getLampHaloTexture(), color: 0x3b82f6, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false
      });
      const redHalo = new THREE.Sprite(redHaloMat);
      redHalo.position.set(-0.38, 1.56, 0.08); redHalo.scale.set(2.4, 2.4, 1);
      bodyTilt.add(redHalo);
      const blueHalo = new THREE.Sprite(blueHaloMat);
      blueHalo.position.set(0.38, 1.56, 0.08); blueHalo.scale.set(2.4, 2.4, 1);
      bodyTilt.add(blueHalo);

      // Headlights, taillights & police plates (68 A 1550)
      const plateMat = new THREE.MeshBasicMaterial({ map: this.tf.getLicensePlateTexture('68 A 1550') });
      const plateGeo = new THREE.PlaneGeometry(0.54, 0.13);
      const fp = new THREE.Mesh(plateGeo, plateMat);
      fp.rotation.y = Math.PI; fp.position.set(0, 0.38, -2.19);
      bodyTilt.add(fp);
      const rp = new THREE.Mesh(plateGeo, plateMat);
      rp.position.set(0, 0.48, 2.19);
      bodyTilt.add(rp);

      [-0.66, 0.66].forEach(lx => {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 0.07), this.headMat);
        hl.position.set(lx, 0.63, -2.16);
        bodyTilt.add(hl);
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.13, 0.07), tailMat);
        tl.position.set(lx, 0.72, 2.16);
        bodyTilt.add(tl);
      });

      const wheels = [];
      [[-0.93, -1.34], [0.93, -1.34], [-0.93, 1.34], [0.93, 1.34]].forEach(([wx, wz]) => {
        const w = new THREE.Mesh(this.carWheelGeo, [this.treadMat, this.rimMat, this.rimMat]);
        w.position.set(wx, 0.34, wz);
        root.add(w);
        wheels.push(w);
      });

      root.visible = false;
      this.scene.add(root);
      this.police = {
        active: false,
        mesh: root,
        bodyTilt,
        wheels,
        redLightMat,
        blueLightMat,
        redHaloMat,
        blueHaloMat,
        x: CFG.LANES[2],
        z: 22,
        escapeDist: 0,
        escapeTarget: CFG.POLICE_CHASE_ESCAPE_DIST || 850,
        strobeRed: true,
        cooldown: 0,
        caughtTimer: 0
      };
    }

    startPoliceChase(playerX) {
      if (!this.police || this.police.active) return false;
      this.police.active = true;
      this.police.x = playerX;
      this.police.z = 16.5;
      this.police.escapeDist = 0;
      this.police.caughtTimer = 0;
      this.police.mesh.position.set(this.police.x, 0, this.police.z);
      this.police.mesh.visible = true;
      return true;
    }

    stopPoliceChase() {
      if (!this.police) return;
      this.police.active = false;
      this.police.mesh.visible = false;
      this.police.escapeDist = 0;
      this.police.caughtTimer = 0;
    }

    getPoliceState() {
      const p = this.police;
      if (!p || !p.active) {
        return { active: false, x: 0, z: 99, strobeRed: true, escapeRatio: 0, proximity: 0 };
      }
      const proximity = M.clamp(1 - (p.z - 6) / 26, 0.15, 1.0);
      return {
        active: true,
        x: p.x,
        z: p.z,
        strobeRed: p.strobeRed,
        escapeRatio: M.clamp(p.escapeDist / p.escapeTarget, 0, 1),
        proximity
      };
    }

    updatePolice(dt, nowSec, car, isPlaying) {
      const p = this.police;
      if (!p) return { escaped: false, caught: false };
      if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - dt);
      if (!p.active) return { escaped: false, caught: false };

      // Strobe lights alternate at 9 Hz
      p.strobeRed = Math.floor(nowSec * 9) % 2 === 0;
      p.redLightMat.color.setHex(p.strobeRed ? 0xff1e1e : 0x450a0a);
      p.blueLightMat.color.setHex(p.strobeRed ? 0x172554 : 0x38bdf8);
      p.redHaloMat.opacity = p.strobeRed ? 0.92 : 0.08;
      p.blueHaloMat.opacity = p.strobeRed ? 0.08 : 0.92;

      if (!isPlaying) return { escaped: false, caught: false };

      // Police smoothly mirrors player's lane with slight pursuit sway
      const desiredX = M.clamp(car.x + Math.sin(nowSec * 1.4) * 0.45, -CFG.CURB_LIMIT_X + 0.3, CFG.CURB_LIMIT_X - 0.3);
      const prevX = p.x;
      p.x = M.expDamp(p.x, desiredX, 3.2, dt);
      p.bodyTilt.rotation.z = M.expDamp(p.bodyTilt.rotation.z, -(p.x - prevX) * 0.6, 8, dt);

      // Chase speed vs player speed determines distance & escape progress
      const spd = Math.max(0, car.speed);
      const policeCruiseSpd = 128;
      const relKmh = spd - policeCruiseSpd; // positive = pulling away, negative = police closing in
      const moveM = (spd / 3.6) * dt;

      if (spd >= 132) {
        const fastBoost = spd > 175 ? 1.55 : (spd > 155 ? 1.25 : 1.0);
        p.escapeDist += moveM * fastBoost;
      } else if (spd < 95) {
        p.escapeDist = Math.max(0, p.escapeDist - dt * 32);
      }

      const targetZ = M.clamp(11.5 + relKmh * 0.14 + (p.escapeDist / p.escapeTarget) * 14, 6.2, 30);
      p.z = M.expDamp(p.z, targetZ, 2.2, dt);
      p.mesh.position.set(p.x, 0, p.z);

      const spin = (Math.max(40, spd) / 3.6) * dt / 0.34;
      for (let i = 0; i < p.wheels.length; i++) p.wheels[i].rotation.x -= spin;

      // Caught check: if player practically stops (< 25 km/h) for > 2.2s while chased
      if (spd < 28 && p.z < 9.5) {
        p.caughtTimer += dt;
        if (p.caughtTimer >= 2.2) {
          this.stopPoliceChase();
          p.cooldown = 16;
          return { escaped: false, caught: true };
        }
      } else {
        p.caughtTimer = Math.max(0, p.caughtTimer - dt * 2);
      }

      // Escaped check!
      if (p.escapeDist >= p.escapeTarget) {
        this.stopPoliceChase();
        p.cooldown = 22;
        return { escaped: true, caught: false };
      }

      return { escaped: false, caught: false };
    }

    _makeTaxiCheckerTex() {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 32;
      const g = c.getContext('2d');
      const sq = 16;
      for (let y = 0; y < 2; y++) {
        for (let x = 0; x < 16; x++) {
          g.fillStyle = ((x + y) % 2 === 0) ? '#0f172a' : '#f8fafc';
          g.fillRect(x * sq, y * sq, sq, sq);
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      return this.tf.crisp(tex, true);
    }

    _pickTypeByIndex(index) {
      // Deterministic balanced authentic Turkish street mix across the 16-vehicle pool
      const blueprint = [
        'sahin', 'taxi', 'doblo', 'minibus',
        'sedan', 'truck', 'coupe', 'sahin',
        'doblo', 'taxi', 'minibus', 'sedan',
        'truck', 'coupe', 'sahin', 'doblo'
      ];
      const id = blueprint[index % blueprint.length];
      return CFG.TRAFFIC_TYPES.find(t => t.id === id) || CFG.TRAFFIC_TYPES[0];
    }

    _buildVehicleMesh(typeDef, index) {
      const root = new THREE.Group();
      const bodyTilt = new THREE.Group();
      root.add(bodyTilt);

      const color = typeDef.colors[index % typeDef.colors.length];
      const bodyMat = new THREE.MeshStandardMaterial({
        color,
        metalness: typeDef.id === 'minibus' ? 0.38 : 0.62,
        roughness: typeDef.id === 'minibus' ? 0.34 : 0.24,
        envMapIntensity: 0.95
      });
      // Per-vehicle dynamic lights (brake & left/right turn signals)
      const tailMat = new THREE.MeshBasicMaterial({ color: 0xb91c1c, toneMapped: false });
      const sigLeftMat = new THREE.MeshBasicMaterial({ color: 0x451a03, toneMapped: false });
      const sigRightMat = new THREE.MeshBasicMaterial({ color: 0x451a03, toneMapped: false });
      const wheels = [];

      const hw = typeDef.halfW;
      const hl = typeDef.halfL;

      // Ground contact blob shadow
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2.55, hl * 2.38), this.shadowMat);
      sh.rotation.x = -Math.PI / 2;
      sh.position.y = 0.02;
      root.add(sh);

      const plateText = typeDef.id === 'taxi' ? '68 T ' + (1040 + index * 37) : SAMPLE_PLATES[index % SAMPLE_PLATES.length];
      const plateMat = new THREE.MeshBasicMaterial({ map: this.tf.getLicensePlateTexture(plateText) });
      const plateGeo = new THREE.PlaneGeometry(0.54, 0.13);

      // Shared helper for side wing mirrors
      const addSideMirrors = (mx, my, mz, mw = 0.20, mh = 0.11, md = 0.12) => {
        [-1, 1].forEach(side => {
          const mirror = new THREE.Mesh(new THREE.BoxGeometry(mw, mh, md), bodyMat);
          mirror.position.set(side * mx, my, mz);
          mirror.rotation.y = side * -0.18;
          bodyTilt.add(mirror);
        });
      };

      if (typeDef.id === 'truck') {
        // ---- Sculpted European Cab-Over TIR Tractor + Ribbed Cargo Trailer ----
        bodyTilt.add(new THREE.Mesh(this.geos.truckCab, bodyMat));
        bodyTilt.add(new THREE.Mesh(this.geos.truckFairing, bodyMat));

        // Sloped cab windshield + sun visor brow + side cab windows
        const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.78, 0.12), this.glassMat);
        cabGlass.position.set(0, 2.08, -3.96);
        cabGlass.rotation.x = 0.15;
        bodyTilt.add(cabGlass);

        const cabSideGlass = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.68, 1.05), this.glassMat);
        cabSideGlass.position.set(0, 2.06, -3.15);
        bodyTilt.add(cabSideGlass);

        const sunVisor = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.14, 0.24), this.darkTrimMat);
        sunVisor.position.set(0, 2.54, -4.04);
        sunVisor.rotation.x = 0.25;
        bodyTilt.add(sunVisor);

        // Radiator grille with 3 horizontal chrome accent bars
        const grille = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.76, 0.08), this.darkTrimMat);
        grille.position.set(0, 1.12, -4.05);
        bodyTilt.add(grille);
        [0.92, 1.12, 1.32].forEach(gy => {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.05, 0.10), this.chromeMat);
          bar.position.set(0, gy, -4.06);
          bodyTilt.add(bar);
        });

        // Tall commercial vertical mirrors on brackets
        [-1.24, 1.24].forEach(mx => {
          const mGlass = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.48, 0.14), this.darkTrimMat);
          mGlass.position.set(mx, 2.05, -3.86);
          bodyTilt.add(mGlass);
        });

        // Sculpted Cargo Trailer with roof trim rails, amber side markers & side underrun bars
        const trailer = new THREE.Mesh(new THREE.BoxGeometry(2.34, 2.86, 5.98), this.cargoMat);
        trailer.position.set(0, 2.12, 1.14);
        bodyTilt.add(trailer);

        // Subtle aluminum structural top/bottom trailer edge rails
        [0.74, 3.52].forEach(ry => {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.10, 6.02), this.chromeMat);
          rail.position.set(0, ry, 1.14);
          bodyTilt.add(rail);
        });
        // Side underrun cyclist protection guard bars + amber marker lights
        [-1.14, 1.14].forEach(ux => {
          const guard = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 2.85), this.chromeMat);
          guard.position.set(ux, 0.46, -0.55);
          bodyTilt.add(guard);
          [-1.1, 0.8, 2.9].forEach(mz => {
            const mk = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.16), this.amberMarkerMat);
            mk.position.set(ux * 1.03, 0.78, mz);
            bodyTilt.add(mk);
          });
        });

        const rearDoor = new THREE.Mesh(new THREE.PlaneGeometry(2.24, 2.75), this.truckRearMat);
        rearDoor.position.set(0, 2.12, 4.145);
        bodyTilt.add(rearDoor);

        const chassisBeam = new THREE.Mesh(new THREE.BoxGeometry(2.28, 0.34, 8.22), this.darkTrimMat);
        chassisBeam.position.set(0, 0.56, 0.02);
        bodyTilt.add(chassisBeam);

        // 6 heavy wheels + wheel arch flares
        [[-1.13, -2.85], [1.13, -2.85], [-1.13, 1.32], [1.13, 1.32], [-1.13, 2.82], [1.13, 2.82]].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(this.truckWheelGeo, [this.treadMat, this.rimMat, this.rimMat]);
          w.position.set(wx, 0.46, wz);
          root.add(w);
          wheels.push(w);
          const arch = new THREE.Mesh(this.truckArchGeo, this.darkTrimMat);
          arch.position.set(Math.sign(wx) * 1.15, 0.48, wz);
          bodyTilt.add(arch);
        });

        // Front & Rear License Plates
        const rp = new THREE.Mesh(plateGeo, plateMat);
        rp.position.set(0, 0.56, 4.15);
        bodyTilt.add(rp);
        const fp = new THREE.Mesh(plateGeo, plateMat);
        fp.rotation.y = Math.PI;
        fp.position.set(0, 0.56, -4.11);
        bodyTilt.add(fp);

        // Headlights, Taillights & Turn Signals
        [-0.86, 0.86].forEach(lx => {
          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.08), tailMat);
          tl.position.set(lx, 0.62, 4.14);
          bodyTilt.add(tl);
          const hlm = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.22, 0.08), this.headMat);
          hlm.position.set(lx, 0.78, -4.07);
          bodyTilt.add(hlm);
        });
        const slR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.09), sigLeftMat);
        slR.position.set(-1.08, 0.62, 4.14);
        bodyTilt.add(slR);
        const srR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.09), sigRightMat);
        srR.position.set(1.08, 0.62, 4.14);
        bodyTilt.add(srR);
        const slF = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.09), sigLeftMat);
        slF.position.set(-1.08, 0.78, -4.07);
        bodyTilt.add(slF);
        const srF = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.09), sigRightMat);
        srF.position.set(1.08, 0.78, -4.07);
        bodyTilt.add(srF);
      } else if (typeDef.id === 'minibus') {
        // ---- Sculpted Turkish Dolmuş / Panelvan Minibüs (Transit / Sprinter) ----
        bodyTilt.add(new THREE.Mesh(this.geos.vanBody, bodyMat));
        bodyTilt.add(new THREE.Mesh(this.geos.vanGlass, this.glassMat));

        // Signature Aksaray Dolmuş livery stripe + glowing 68 AKSARAY roof route board + ventilation hatch
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.22, 5.42), this.minibusStripeMat);
        stripe.position.set(0, 0.88, 0.04);
        bodyTilt.add(stripe);

        const dolmusBoard = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.24, 0.16), [
          this.darkTrimMat, this.darkTrimMat, this.darkTrimMat, this.darkTrimMat, this.dolmusSignMat, this.dolmusSignMat
        ]);
        dolmusBoard.position.set(0, 2.11, -1.78);
        bodyTilt.add(dolmusBoard);

        const roofHatch = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.09, 0.68), this.darkTrimMat);
        roofHatch.position.set(0, 2.05, 0.35);
        bodyTilt.add(roofHatch);

        // Molded dark front/rear bumpers & front radiator grille with chrome strip
        const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.26, 5.64), this.darkTrimMat);
        bumper.position.set(0, 0.40, 0.0);
        bodyTilt.add(bumper);

        const grille = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.34, 0.08), this.darkTrimMat);
        grille.position.set(0, 0.76, -2.76);
        bodyTilt.add(grille);
        const gBar = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.05, 0.10), this.chromeMat);
        gBar.position.set(0, 0.80, -2.77);
        bodyTilt.add(gBar);

        // Commercial tall wing mirrors
        addSideMirrors(1.12, 1.38, -1.96, 0.12, 0.32, 0.14);

        // 4 Wheels + dark wheel arch flares
        [[-1.02, -1.72], [1.02, -1.72], [-1.02, 1.72], [1.02, 1.72]].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(this.carWheelGeo, [this.treadMat, this.rimMat, this.rimMat]);
          w.position.set(wx, 0.35, wz);
          root.add(w);
          wheels.push(w);
          const arch = new THREE.Mesh(this.carArchGeo, this.darkTrimMat);
          arch.position.set(Math.sign(wx) * 1.00, 0.38, wz);
          bodyTilt.add(arch);
        });

        // Front & Rear License Plates
        const rp = new THREE.Mesh(plateGeo, plateMat);
        rp.position.set(0, 0.60, 2.83);
        bodyTilt.add(rp);
        const fp = new THREE.Mesh(plateGeo, plateMat);
        fp.rotation.y = Math.PI;
        fp.position.set(0, 0.48, -2.84);
        bodyTilt.add(fp);

        // Tall vertical van taillights + modern headlights & signals
        [-0.82, 0.82].forEach(lx => {
          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.56, 0.08), tailMat);
          tl.position.set(lx, 0.98, 2.79);
          bodyTilt.add(tl);
          const hlm = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.22, 0.08), this.headMat);
          hlm.position.set(lx, 0.80, -2.77);
          bodyTilt.add(hlm);
        });
        const slR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.09), sigLeftMat);
        slR.position.set(-0.82, 0.62, 2.79);
        bodyTilt.add(slR);
        const srR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 0.09), sigRightMat);
        srR.position.set(0.82, 0.62, 2.79);
        bodyTilt.add(srR);
        const slF = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.09), sigLeftMat);
        slF.position.set(-0.94, 0.78, -2.77);
        bodyTilt.add(slF);
        const srF = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.09), sigRightMat);
        srF.position.set(0.94, 0.78, -2.77);
        bodyTilt.add(srF);
      } else if (typeDef.id === 'doblo') {
        // ---- Authentic Turkish Fiat Doblo Commercial MPV ----
        bodyTilt.add(new THREE.Mesh(this.geos.dobloBody, bodyMat));
        bodyTilt.add(new THREE.Mesh(this.geos.dobloGlass, this.glassMat));

        // Roof luggage rails + matte black commercial side rubbing strips
        [-0.74, 0.74].forEach(rx => {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 2.45), this.darkTrimMat);
          rail.position.set(rx, 1.80, 0.45);
          bodyTilt.add(rail);
        });
        const sideRub = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.18, 4.36), this.darkTrimMat);
        sideRub.position.set(0, 0.44, 0);
        bodyTilt.add(sideRub);

        // Twin rear cargo door center seam + front bumper grille
        const rearSeam = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.24, 0.04), this.darkTrimMat);
        rearSeam.position.set(0, 1.04, 2.22);
        bodyTilt.add(rearSeam);
        const grille = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.28, 0.08), this.darkTrimMat);
        grille.position.set(0, 0.62, -2.22);
        bodyTilt.add(grille);

        addSideMirrors(1.04, 1.18, -1.16, 0.16, 0.22, 0.12);

        [[-0.94, -1.36], [0.94, -1.36], [-0.94, 1.38], [0.94, 1.38]].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(this.carWheelGeo, [this.treadMat, this.rimMat, this.rimMat]);
          w.position.set(wx, 0.34, wz);
          root.add(w);
          wheels.push(w);
          const arch = new THREE.Mesh(this.carArchGeo, this.darkTrimMat);
          arch.position.set(Math.sign(wx) * 0.94, 0.36, wz);
          bodyTilt.add(arch);
        });

        const rp = new THREE.Mesh(plateGeo, plateMat);
        rp.position.set(0, 0.56, 2.25);
        bodyTilt.add(rp);
        const fp = new THREE.Mesh(plateGeo, plateMat);
        fp.rotation.y = Math.PI; fp.position.set(0, 0.42, -2.26);
        bodyTilt.add(fp);

        // Tall vertical Doblo taillights + large swept headlights
        [-0.80, 0.80].forEach(lx => {
          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.52, 0.08), tailMat);
          tl.position.set(lx, 1.02, 2.23);
          bodyTilt.add(tl);
          const hlm = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.20, 0.08), this.headMat);
          hlm.position.set(lx, 0.72, -2.21);
          bodyTilt.add(hlm);
        });
        const slR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.09), sigLeftMat);
        slR.position.set(-0.80, 0.68, 2.23); bodyTilt.add(slR);
        const srR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.09), sigRightMat);
        srR.position.set(0.80, 0.68, 2.23); bodyTilt.add(srR);
        const slF = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.09), sigLeftMat);
        slF.position.set(-0.88, 0.68, -2.21); bodyTilt.add(slF);
        const srF = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.09), sigRightMat);
        srF.position.set(0.88, 0.68, -2.21); bodyTilt.add(srF);
      } else if (typeDef.id === 'sahin') {
        // ---- Iconic 90s Turkish Tofaş Şahin Boxy Sedan ----
        bodyTilt.add(new THREE.Mesh(this.geos.sahinBody, bodyMat));
        bodyTilt.add(new THREE.Mesh(this.geos.sahinGlass, this.glassMat));
        bodyTilt.add(new THREE.Mesh(this.geos.sahinRoof, bodyMat));

        // Signature chunky black plastic front/rear bumpers & thin side beltline trim
        const fBump = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.16, 0.20), this.darkTrimMat);
        fBump.position.set(0, 0.36, -2.11); bodyTilt.add(fBump);
        const rBump = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.16, 0.20), this.darkTrimMat);
        rBump.position.set(0, 0.36, 2.11); bodyTilt.add(rBump);
        const sideStrip = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.06, 3.82), this.darkTrimMat);
        sideStrip.position.set(0, 0.56, 0); bodyTilt.add(sideStrip);

        // Classic horizontal-slat black Tofaş grille + chrome badge center
        const grille = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.24, 0.06), this.darkTrimMat);
        grille.position.set(0, 0.58, -2.11); bodyTilt.add(grille);
        const tBadge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.10, 0.08), this.chromeMat);
        tBadge.position.set(0, 0.58, -2.12); bodyTilt.add(tBadge);

        addSideMirrors(0.94, 0.90, -0.68, 0.17, 0.10, 0.10);

        [[-0.89, -1.28], [0.89, -1.28], [-0.89, 1.28], [0.89, 1.28]].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(this.carWheelGeo, [this.treadMat, this.rimMat, this.rimMat]);
          w.position.set(wx, 0.33, wz);
          root.add(w);
          wheels.push(w);
        });

        const rp = new THREE.Mesh(plateGeo, plateMat);
        rp.position.set(0, 0.52, 2.13); bodyTilt.add(rp);
        const fp = new THREE.Mesh(plateGeo, plateMat);
        fp.rotation.y = Math.PI; fp.position.set(0, 0.36, -2.22); bodyTilt.add(fp);

        // Boxy rectangular headlights & classic wrap-around Şahin taillights
        [-0.68, 0.68].forEach(lx => {
          const hlm = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.06), this.headMat);
          hlm.position.set(lx, 0.58, -2.11); bodyTilt.add(hlm);
          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.06), tailMat);
          tl.position.set(lx, 0.60, 2.12); bodyTilt.add(tl);
        });
        const slR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.07), sigLeftMat);
        slR.position.set(-0.84, 0.60, 2.12); bodyTilt.add(slR);
        const srR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.07), sigRightMat);
        srR.position.set(0.84, 0.60, 2.12); bodyTilt.add(srR);
        const slF = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.07), sigLeftMat);
        slF.position.set(-0.86, 0.58, -2.11); bodyTilt.add(slF);
        const srF = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.07), sigRightMat);
        srF.position.set(0.86, 0.58, -2.11); bodyTilt.add(srF);
      } else {
        // ---- Sculpted Low-Poly Sedan, Sarı Taksi, or Fastback Sport Coupe ----
        const isCoupe = typeDef.id === 'coupe';
        const isTaxi = typeDef.id === 'taxi';
        const halfLen = isCoupe ? 2.08 : 2.15;

        // 1. Sculpted beveled lower body + aerodynamic greenhouse + body-colored roof cap
        bodyTilt.add(new THREE.Mesh(isCoupe ? this.geos.coupeBody : this.geos.sedanBody, bodyMat));
        bodyTilt.add(new THREE.Mesh(isCoupe ? this.geos.coupeGlass : this.geos.sedanGlass, this.glassMat));
        bodyTilt.add(new THREE.Mesh(isCoupe ? this.geos.coupeRoof : this.geos.sedanRoof, bodyMat));

        // 2. Dark lower side skirts & molded front/rear diffuser bumpers
        const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.90, 0.13, halfLen * 2 + 0.06), this.darkTrimMat);
        skirt.position.set(0, 0.28, 0);
        bodyTilt.add(skirt);

        // 3. Sculpted radiator grille + chrome bar + lower air intake
        const grille = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.22, 0.07), this.darkTrimMat);
        grille.position.set(0, isCoupe ? 0.48 : 0.56, -halfLen - 0.01);
        bodyTilt.add(grille);
        const grilleChrome = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.04, 0.09), this.chromeMat);
        grilleChrome.position.set(0, isCoupe ? 0.52 : 0.60, -halfLen - 0.015);
        bodyTilt.add(grilleChrome);

        // 4. Body-matched wing mirrors on A-pillars
        addSideMirrors(0.96, isCoupe ? 0.88 : 0.96, -0.58, 0.20, 0.10, 0.12);

        // 5. Rear chrome exhaust tip(s) & subtle trunk chrome bar
        const trunkBar = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.035, 0.05), this.chromeMat);
        trunkBar.position.set(0, isCoupe ? 0.72 : 0.76, halfLen + 0.015);
        bodyTilt.add(trunkBar);
        const exhaustXs = isCoupe ? [-0.52, 0.52] : [0.54];
        exhaustXs.forEach(ex => {
          const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.12, 8), this.chromeMat);
          pipe.rotation.x = Math.PI / 2;
          pipe.position.set(ex, 0.26, halfLen + 0.04);
          bodyTilt.add(pipe);
        });

        if (isCoupe) {
          // Aggressive front splitter lip + raised GT rear wing
          const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.045, 0.26), this.darkTrimMat);
          splitter.position.set(0, 0.23, -halfLen - 0.04);
          bodyTilt.add(splitter);
          const wing = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.055, 0.22), this.darkTrimMat);
          wing.position.set(0, 1.02, halfLen - 0.18);
          bodyTilt.add(wing);
          [-0.58, 0.58].forEach(sx => {
            const strut = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.19, 0.14), this.darkTrimMat);
            strut.position.set(sx, 0.91, halfLen - 0.20);
            bodyTilt.add(strut);
          });
        }

        if (isTaxi) {
          // Authentic Turkish Sarı Taksi checkered side stripe + beveled glowing TAKSİ roof beacon
          const checkSide = new THREE.Mesh(new THREE.BoxGeometry(1.89, 0.11, 2.55), this.taxiCheckMat);
          checkSide.position.set(0, 0.64, 0.04);
          bodyTilt.add(checkSide);
          const sign = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.21, 0.22), [
            this.darkTrimMat, this.darkTrimMat, this.darkTrimMat, this.darkTrimMat, this.taxiSignMat, this.taxiSignMat
          ]);
          sign.position.set(0, 1.50, 0.12);
          bodyTilt.add(sign);
        }

        // 6. Sculpted alloy wheels + dark wheel-arch flares
        const wGeo = isCoupe ? this.coupeWheelGeo : this.carWheelGeo;
        const wZ = isCoupe ? 1.30 : 1.34;
        [[-0.93, -wZ], [0.93, -wZ], [-0.93, wZ], [0.93, wZ]].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(wGeo, [this.treadMat, this.rimMat, this.rimMat]);
          w.position.set(wx, 0.34, wz);
          root.add(w);
          wheels.push(w);
          const arch = new THREE.Mesh(this.carArchGeo, this.darkTrimMat);
          arch.position.set(Math.sign(wx) * 0.92, 0.36, wz);
          bodyTilt.add(arch);
        });

        // 7. Front & Rear TR License Plates
        const rp = new THREE.Mesh(plateGeo, plateMat);
        rp.position.set(0, 0.48, halfLen + 0.035);
        bodyTilt.add(rp);
        const fp = new THREE.Mesh(plateGeo, plateMat);
        fp.rotation.y = Math.PI;
        fp.position.set(0, 0.38, -halfLen - 0.035);
        bodyTilt.add(fp);

        // 8. Sleek Swept Headlights, Taillights & Dynamic Turn Signals
        const lightY = isCoupe ? 0.68 : 0.72;
        const headY = isCoupe ? 0.56 : 0.63;
        [-0.65, 0.65].forEach(lx => {
          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.13, 0.07), tailMat);
          tl.position.set(lx, lightY, halfLen + 0.015);
          bodyTilt.add(tl);
          const hlm = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 0.07), this.headMat);
          hlm.position.set(lx, headY, -halfLen - 0.01);
          bodyTilt.add(hlm);
        });

        const slR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.08), sigLeftMat);
        slR.position.set(-0.84, lightY - 0.09, halfLen + 0.015);
        bodyTilt.add(slR);
        const srR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.08), sigRightMat);
        srR.position.set(0.84, lightY - 0.09, halfLen + 0.015);
        bodyTilt.add(srR);
        const slF = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.08), sigLeftMat);
        slF.position.set(-0.84, headY, -halfLen - 0.01);
        bodyTilt.add(slF);
        const srF = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.08), sigRightMat);
        srF.position.set(0.84, headY, -halfLen - 0.01);
        bodyTilt.add(srF);
      }

      // Subtle night headlight glow halos (visible on oncoming traffic at night/storm)
      const headHalos = [];
      [-hw * 0.68, hw * 0.68].forEach(hx => {
        const sp = new THREE.Sprite(this.headHaloMat);
        sp.position.set(hx, 0.72, -hl - 0.15);
        sp.scale.set(1.8, 1.8, 1);
        bodyTilt.add(sp);
        headHalos.push(sp);
      });

      return { root, bodyTilt, tailMat, sigLeftMat, sigRightMat, wheels, headHalos };
    }

    _buildPool() {
      for (let i = 0; i < this.POOL_SIZE; i++) {
        const typeDef = this._pickTypeByIndex(i);
        const parts = this._buildVehicleMesh(typeDef, i);
        parts.root.visible = false;
        this.scene.add(parts.root);

        this.pool.push({
          index: i,
          active: false,
          type: typeDef,
          mesh: parts.root,
          bodyTilt: parts.bodyTilt,
          tailMat: parts.tailMat,
          sigLeftMat: parts.sigLeftMat,
          sigRightMat: parts.sigRightMat,
          wheels: parts.wheels,
          laneIdx: 2,
          targetLaneIdx: 2,
          x: CFG.LANES[2],
          z: -260,
          prevZ: -260,
          speed: 65,
          baseSpeed: 65,
          oncoming: false,
          braking: false,
          // Lane change state machine: 'none' | 'signaling' | 'changing'
          lcState: 'none',
          lcDir: 0,
          lcTimer: 0,
          lcCooldown: 4 + Math.random() * 6,
          hazardTimer: 0,
          flashBackTimer: 0,
          nearMissed: false,
          honkCooldown: 0,
          wheelRot: 0
        });
      }
    }

    setWeather(mode) {
      this.headHaloMat.opacity = mode === 'night' ? 0.68 : mode === 'storm' ? 0.42 : mode === 'snow' ? 0.18 : 0.0;
    }

    _targetActiveCount(difficultyLevel) {
      return Math.min(this.POOL_SIZE, 8 + Math.floor((difficultyLevel - 1) * 0.9));
    }

    reset(difficultyLevel = 1) {
      this.stopPoliceChase();
      if (this.police) this.police.cooldown = 6;
      const want = this._targetActiveCount(difficultyLevel);
      for (let i = 0; i < this.pool.length; i++) {
        const tc = this.pool[i];
        tc.active = false;
        tc.mesh.visible = false;
        tc.nearMissed = false;
        tc.lcState = 'none';
        tc.lcDir = 0;
        tc.braking = false;
        tc.hazardTimer = 0;
        tc.flashBackTimer = 0;
        tc.bodyTilt.rotation.z = 0;
      }

      // Place initial well-spaced traffic ahead of the player (z <= -42 so start lane is clear!)
      for (let i = 0; i < want; i++) {
        const tc = this.pool[i];
        const zBand = -46 - i * 32 - Math.random() * 10;
        this._spawnVehicle(tc, difficultyLevel, zBand);
      }
    }

    _hasLaneClearance(laneIdx, zPos, halfL, excludeIndex) {
      for (let i = 0; i < this.pool.length; i++) {
        const other = this.pool[i];
        if (!other.active || other.index === excludeIndex) continue;
        if (other.laneIdx !== laneIdx && other.targetLaneIdx !== laneIdx) continue;
        const minGap = halfL + other.type.halfL + 18;
        if (Math.abs(other.z - zPos) < minGap) return false;
      }
      return true;
    }

    _wouldCreateWall(laneIdx, zPos, excludeIndex) {
      // Ensure at least 1 lane out of 4 stays open within a ±15m longitudinal band
      let blockedCount = 0;
      for (let l = 0; l < 4; l++) {
        if (l === laneIdx) { blockedCount++; continue; }
        for (let i = 0; i < this.pool.length; i++) {
          const other = this.pool[i];
          if (!other.active || other.index === excludeIndex) continue;
          if (other.laneIdx === l && Math.abs(other.z - zPos) < 16) {
            blockedCount++;
            break;
          }
        }
      }
      return blockedCount >= 4;
    }

    _spawnVehicle(tc, difficultyLevel, forcedZ = null) {
      const laneOrder = [0, 1, 2, 3];
      // Shuffle lanes
      for (let i = 3; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = laneOrder[i]; laneOrder[i] = laneOrder[j]; laneOrder[j] = tmp;
      }

      const baseZ = forcedZ !== null ? forcedZ : (-235 - Math.random() * 95);
      let chosenLane = -1;
      let chosenZ = baseZ;

      for (let attempt = 0; attempt < 4; attempt++) {
        const zTry = baseZ - attempt * 26;
        for (let k = 0; k < 4; k++) {
          const l = laneOrder[k];
          if (this._hasLaneClearance(l, zTry, tc.type.halfL, tc.index) && !this._wouldCreateWall(l, zTry, tc.index)) {
            chosenLane = l;
            chosenZ = zTry;
            break;
          }
        }
        if (chosenLane !== -1) break;
      }

      if (chosenLane === -1) {
        chosenLane = laneOrder[0];
        chosenZ = -325 - Math.random() * 40;
      }

      const oncoming = chosenLane < 2;
      const spdScale = 1 + (difficultyLevel - 1) * 0.045;
      const spd = oncoming
        ? -(tc.type.oncomingMin + Math.random() * (tc.type.oncomingMax - tc.type.oncomingMin)) * spdScale
        : (tc.type.speedMin + Math.random() * (tc.type.speedMax - tc.type.speedMin)) * spdScale;

      tc.active = true;
      tc.laneIdx = chosenLane;
      tc.targetLaneIdx = chosenLane;
      tc.x = CFG.LANES[chosenLane];
      tc.z = chosenZ;
      tc.prevZ = chosenZ;
      tc.oncoming = oncoming;
      tc.baseSpeed = spd;
      tc.speed = spd;
      tc.braking = false;
      tc.lcState = 'none';
      tc.lcDir = 0;
      tc.lcTimer = 0;
      tc.lcCooldown = 3.5 + Math.random() * (9 - Math.min(5, difficultyLevel * 0.5));
      tc.hazardTimer = 0;
      tc.flashBackTimer = 0;
      tc.nearMissed = false;
      tc.honkCooldown = 0;
      tc.mesh.rotation.y = oncoming ? Math.PI : 0;
      tc.bodyTilt.rotation.z = 0;
      tc.mesh.position.set(tc.x, 0, tc.z);
      tc.mesh.visible = true;
    }

    _canShiftToLane(tc, targetLane, playerX) {
      // Never cut directly onto the player's side!
      const targetX = CFG.LANES[targetLane];
      if (tc.z > -32 && tc.z < 12 && Math.abs(playerX - targetX) < 2.8) return false;
      for (let i = 0; i < this.pool.length; i++) {
        const other = this.pool[i];
        if (!other.active || other.index === tc.index) continue;
        if (other.laneIdx !== targetLane && other.targetLaneIdx !== targetLane) continue;
        const dz = other.z - tc.z; // negative = ahead, positive = behind
        const minFront = tc.type.halfL + other.type.halfL + 16;
        const minBack = tc.type.halfL + other.type.halfL + 14;
        if (dz < minBack && dz > -minFront) return false;
      }
      return true;
    }

    update(dt, nowSec, car, difficultyLevel, allowCollision) {
      const events = { collision: null, nearMisses: [] };
      const wantCount = this._targetActiveCount(difficultyLevel);

      // Activate additional pooled cars as difficulty climbs
      let activeCount = 0;
      for (let i = 0; i < this.pool.length; i++) if (this.pool[i].active) activeCount++;
      if (activeCount < wantCount) {
        for (let i = 0; i < this.pool.length && activeCount < wantCount; i++) {
          if (!this.pool[i].active) {
            this._spawnVehicle(this.pool[i], difficultyLevel, -255 - Math.random() * 70);
            activeCount++;
          }
        }
      }

      const blinkOn = Math.floor(nowSec * 7) % 2 === 0;
      const pHalfW = CFG.PLAYER_HALF_W;
      const pHalfL = CFG.PLAYER_HALF_L;

      for (let i = 0; i < this.pool.length; i++) {
        const tc = this.pool[i];
        if (!tc.active) continue;

        if (tc.honkCooldown > 0) tc.honkCooldown = Math.max(0, tc.honkCooldown - dt);
        if (tc.lcCooldown > 0) tc.lcCooldown = Math.max(0, tc.lcCooldown - dt);
        if (tc.hazardTimer > 0) tc.hazardTimer = Math.max(0, tc.hazardTimer - dt);
        if (tc.flashBackTimer > 0) tc.flashBackTimer = Math.max(0, tc.flashBackTimer - dt);

        tc.prevZ = tc.z;

        // ---- Traffic-to-Traffic AI (Same-direction following + signaled lane changes) ----
        let targetSpeed = tc.baseSpeed;
        tc.braking = false;

        if (!tc.oncoming) {
          let closestAhead = null;
          let closestDist = 999;
          for (let j = 0; j < this.pool.length; j++) {
            const other = this.pool[j];
            if (!other.active || other.index === tc.index || other.oncoming) continue;
            if (Math.abs(other.x - tc.x) > 1.75) continue;
            const dist = (tc.z - other.z) - (tc.type.halfL + other.type.halfL);
            if (dist > 0 && dist < closestDist) {
              closestDist = dist;
              closestAhead = other;
            }
          }

          if (closestAhead && closestDist < 28 && closestAhead.speed < tc.speed + 2) {
            targetSpeed = Math.max(24, closestAhead.speed - (closestDist < 10 ? 8 : 0));
            tc.braking = true;

            // Consider signaling & overtaking around the slower vehicle
            if (tc.type.canLaneChange && tc.lcState === 'none' && tc.lcCooldown <= 0 && tc.z < -26 && tc.z > -185) {
              const altLane = tc.laneIdx === 2 ? 3 : 2;
              if (this._canShiftToLane(tc, altLane, car.x)) {
                tc.lcState = 'signaling';
                tc.targetLaneIdx = altLane;
                tc.lcDir = altLane > tc.laneIdx ? 1 : -1;
                tc.lcTimer = 1.05; // 1.05s realistic turn signal warning before moving!
              }
            }
          } else if (tc.type.canLaneChange && tc.lcState === 'none' && tc.lcCooldown <= 0 && difficultyLevel >= 2 && tc.z < -48 && tc.z > -165) {
            // Occasional organic lane change scaled by difficulty
            const chance = (0.04 + difficultyLevel * 0.015) * dt;
            if (Math.random() < chance) {
              const altLane = tc.laneIdx === 2 ? 3 : 2;
              if (this._canShiftToLane(tc, altLane, car.x)) {
                tc.lcState = 'signaling';
                tc.targetLaneIdx = altLane;
                tc.lcDir = altLane > tc.laneIdx ? 1 : -1;
                tc.lcTimer = 1.15;
              }
            }
          }

          // Execute lane-change state machine
          if (tc.lcState === 'signaling') {
            tc.lcTimer -= dt;
            if (tc.lcTimer <= 0) {
              if (this._canShiftToLane(tc, tc.targetLaneIdx, car.x)) {
                tc.lcState = 'changing';
              } else {
                // Abort safely if blocked last-second
                tc.lcState = 'none';
                tc.targetLaneIdx = tc.laneIdx;
                tc.lcDir = 0;
                tc.lcCooldown = 2.5;
              }
            }
          } else if (tc.lcState === 'changing') {
            const destX = CFG.LANES[tc.targetLaneIdx];
            const diff = destX - tc.x;
            const step = Math.sign(diff) * Math.min(Math.abs(diff), 3.3 * dt);
            tc.x += step;
            tc.bodyTilt.rotation.z = M.expDamp(tc.bodyTilt.rotation.z, -tc.lcDir * 0.065, 10, dt);
            if (Math.abs(destX - tc.x) < 0.04) {
              tc.x = destX;
              tc.laneIdx = tc.targetLaneIdx;
              tc.lcState = 'none';
              tc.lcDir = 0;
              tc.lcCooldown = 4.5 + Math.random() * 6;
            }
          } else {
            tc.bodyTilt.rotation.z = M.expDamp(tc.bodyTilt.rotation.z, 0, 10, dt);
          }
        } else {
          // Oncoming lane spacing protection (prevent trucks/cars passing through each other)
          for (let j = 0; j < this.pool.length; j++) {
            const other = this.pool[j];
            if (!other.active || other.index === tc.index || !other.oncoming) continue;
            if (other.laneIdx !== tc.laneIdx) continue;
            const dist = (other.z - tc.z) - (tc.type.halfL + other.type.halfL);
            if (dist > 0 && dist < 24 && Math.abs(other.speed) < Math.abs(tc.speed)) {
              targetSpeed = other.speed;
              tc.braking = true;
            }
          }
        }

        tc.speed = M.expDamp(tc.speed, targetSpeed, tc.braking ? 7 : 3, dt);

        // Longitudinal relative motion
        const relZ = ((car.speed - tc.speed) / 3.6) * dt;
        tc.z += relZ;

        // Wheel spin
        tc.wheelRot -= (Math.abs(tc.speed) / 3.6) * dt / (tc.type.id === 'truck' ? 0.46 : 0.34);
        for (let w = 0; w < tc.wheels.length; w++) tc.wheels[w].rotation.x = tc.wheelRot;

        // Visual Brake Lights, Hazard Lights & Blinking Turn Signals
        tc.tailMat.color.setHex((tc.braking || tc.hazardTimer > 0.6) ? 0xff2222 : 0x991b1b);
        const sigActive = tc.lcState === 'signaling' || tc.lcState === 'changing';
        const hazardBlink = tc.hazardTimer > 0 && blinkOn;
        tc.sigLeftMat.color.setHex((hazardBlink || (sigActive && tc.lcDir < 0 && blinkOn)) ? 0xffa500 : 0x451a03);
        tc.sigRightMat.color.setHex((hazardBlink || (sigActive && tc.lcDir > 0 && blinkOn)) ? 0xffa500 : 0x451a03);

        tc.mesh.position.set(tc.x, 0, tc.z);

        // ---- Fair Swept-Z Collision & Near-Miss Check ----
        if (allowCollision) {
          const zMin = Math.min(tc.prevZ, tc.z);
          const zMax = Math.max(tc.prevZ, tc.z);
          const hitHalfZ = pHalfL + tc.type.halfL - CFG.HITBOX_FORGIVE_Z;
          const hitHalfX = pHalfW + tc.type.halfW - CFG.HITBOX_FORGIVE_X;
          const dx = Math.abs(tc.x - car.x);

          const zOverlaps = (zMax >= -hitHalfZ) && (zMin <= hitHalfZ);
          if (zOverlaps && dx < hitHalfX) {
            if (car.invulnTimer <= 0 && !events.collision) {
              const pushDir = car.x < tc.x ? -1 : 1;
              events.collision = {
                tc,
                pushDir,
                isHeadOn: tc.oncoming,
                relSpeed: Math.abs(car.speed - tc.speed)
              };
              // Gently push traffic car out of overlap without jarring forward teleport
              tc.z += tc.z < 0 ? -4.5 : 4.5;
              tc.nearMissed = true;
            }
          } else if (!tc.nearMissed && car.speed >= CFG.NEAR_MISS_MIN_SPEED) {
            // Swept pass check: traffic car crossed player's center Z cleanly
            const passedPlayer = (tc.prevZ < 0 && tc.z >= 0) || (tc.prevZ > 0 && tc.z <= 0);
            if (passedPlayer) {
              const edgeGap = dx - (pHalfW + tc.type.halfW);
              if (edgeGap >= -CFG.HITBOX_FORGIVE_X && edgeGap <= CFG.NEAR_MISS_MAX_GAP) {
                tc.nearMissed = true;
                events.nearMisses.push({
                  tc,
                  gapX: Math.max(0, edgeGap),
                  isUltra: edgeGap <= CFG.ULTRA_MISS_MAX_GAP,
                  isOncoming: tc.oncoming,
                  isTruck: tc.type.id === 'truck',
                  side: tc.x < car.x ? -1 : 1,
                  label: tc.type.label
                });
              }
            }
          }
        }

        // Recycle vehicles out of view
        if (tc.z > 36) {
          this._spawnVehicle(tc, difficultyLevel, null);
        } else if (tc.z < -350) {
          this._spawnVehicle(tc, difficultyLevel, -260 - Math.random() * 50);
        }
      }

      return events;
    }

    // Selektör (High-Beam Flash) AI reaction: yields to the right lane if clear, else hazards/honk
    reactToHighBeam(playerX) {
      let targetAhead = null;
      let bestDist = 64;

      for (let i = 0; i < this.pool.length; i++) {
        const tc = this.pool[i];
        if (!tc.active || tc.oncoming) continue;
        if (tc.z < -3.5 && tc.z > -64 && Math.abs(tc.x - playerX) < 2.25) {
          const dist = Math.abs(tc.z);
          if (dist < bestDist) {
            bestDist = dist;
            targetAhead = tc;
          }
        }
      }

      if (!targetAhead) {
        // Check if player flashed an oncoming vehicle directly ahead
        for (let i = 0; i < this.pool.length; i++) {
          const tc = this.pool[i];
          if (!tc.active || !tc.oncoming) continue;
          if (tc.z < -5 && tc.z > -58 && Math.abs(tc.x - playerX) < 2.4) {
            tc.hazardTimer = 0.7;
            return { reaction: 'oncoming_honk', tc };
          }
        }
        return { reaction: 'none', tc: null };
      }

      // Already yielding
      if (targetAhead.lcState !== 'none') {
        return { reaction: 'already_yielding', tc: targetAhead };
      }

      // Prefer yielding to the right lane (lane 3) when in fast lane (lane 2)
      const preferredLane = targetAhead.laneIdx === 2 ? 3 : 2;
      if (this._canShiftToLane(targetAhead, preferredLane, playerX)) {
        targetAhead.lcState = 'signaling';
        targetAhead.targetLaneIdx = preferredLane;
        targetAhead.lcDir = preferredLane > targetAhead.laneIdx ? 1 : -1;
        targetAhead.lcTimer = 0.36; // Quick polite yield reaction!
        targetAhead.lcCooldown = 6.0;
        return {
          reaction: preferredLane === 3 ? 'yield_right' : 'yield_left',
          tc: targetAhead
        };
      }

      // Road beside them is occupied -> flash hazard/brake lights and honk politely
      targetAhead.hazardTimer = 1.25;
      return { reaction: 'blocked_honk', tc: targetAhead };
    }
  }

  CC.TrafficManager = TrafficManager;
})(window.CaddeCity = window.CaddeCity || {});
