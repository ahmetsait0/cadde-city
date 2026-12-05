(function (CC) {
  'use strict';

  const M = CC.MathUtil;
  const CFG = CC.CONFIG;

  const SAMPLE_PLATES = [
    '34 IST 412', '34 BJK 190', '34 FB 1907', '34 GS 1905',
    '34 CAD 558', '34 KDK 804', '34 BES 316', '06 ANK 771',
    '35 IZM 619', '34 TKS 924'
  ];

  class TrafficManager {
    constructor(scene, texFactory) {
      this.scene = scene;
      this.tf = texFactory;
      this.pool = [];
      this.POOL_SIZE = 16;

      // Shared materials & geometries
      this.glassMat = new THREE.MeshStandardMaterial({ color: 0x0b1220, metalness: 0.9, roughness: 0.12 });
      this.darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x11151d, roughness: 0.75 });
      this.treadMat = new THREE.MeshStandardMaterial({ color: 0x11151d, roughness: 0.92 });
      this.rimMat = new THREE.MeshBasicMaterial({ map: texFactory.getWheelRimTexture() });
      this.headMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3, toneMapped: false });
      this.shadowMat = new THREE.MeshBasicMaterial({ map: texFactory.getShadowTexture(), transparent: true, depthWrite: false });
      this.taxiSignMat = new THREE.MeshBasicMaterial({ map: texFactory.makeTaxiSignTexture(), toneMapped: false });
      this.truckRearMat = new THREE.MeshBasicMaterial({ map: texFactory.makeTruckRearTexture() });
      this.cargoMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55, metalness: 0.1 });
      this.minibusStripeMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4 });
      this.headHaloMat = new THREE.SpriteMaterial({
        map: texFactory.getLampHaloTexture(),
        color: 0xfef9c3,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });

      this.carWheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14);
      this.carWheelGeo.rotateZ(Math.PI / 2);
      this.truckWheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.30, 14);
      this.truckWheelGeo.rotateZ(Math.PI / 2);

      this._buildPool();
      this.reset(1);
    }

    _pickTypeByIndex(index) {
      // Deterministic balanced mix across the 16-vehicle pool
      const blueprint = [
        'sedan', 'taxi', 'truck', 'sedan',
        'coupe', 'minibus', 'sedan', 'taxi',
        'sedan', 'truck', 'coupe', 'minibus',
        'sedan', 'coupe', 'sedan', 'minibus'
      ];
      const id = blueprint[index % blueprint.length];
      return CFG.TRAFFIC_TYPES.find(t => t.id === id) || CFG.TRAFFIC_TYPES[0];
    }

    _buildVehicleMesh(typeDef, index) {
      const root = new THREE.Group();
      const bodyTilt = new THREE.Group();
      root.add(bodyTilt);

      const color = typeDef.colors[index % typeDef.colors.length];
      const bodyMat = new THREE.MeshStandardMaterial({ color, metalness: 0.65, roughness: 0.28 });
      // Per-vehicle dynamic lights (brake & left/right turn signals)
      const tailMat = new THREE.MeshBasicMaterial({ color: 0xb91c1c, toneMapped: false });
      const sigLeftMat = new THREE.MeshBasicMaterial({ color: 0x451a03, toneMapped: false });
      const sigRightMat = new THREE.MeshBasicMaterial({ color: 0x451a03, toneMapped: false });
      const wheels = [];

      const hw = typeDef.halfW;
      const hl = typeDef.halfL;

      // Ground blob shadow
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2.55, hl * 2.35), this.shadowMat);
      sh.rotation.x = -Math.PI / 2;
      sh.position.y = 0.02;
      root.add(sh);

      const plateText = typeDef.id === 'taxi' ? '34 TKS ' + (100 + index * 37) : SAMPLE_PLATES[index % SAMPLE_PLATES.length];
      const plateMat = new THREE.MeshBasicMaterial({ map: this.tf.getLicensePlateTexture(plateText) });
      const plateGeo = new THREE.PlaneGeometry(0.54, 0.13);

      if (typeDef.id === 'truck') {
        // Heavy Cab + Long Cargo Trailer
        const cab = new THREE.Mesh(new THREE.BoxGeometry(2.26, 2.25, 2.1), bodyMat);
        cab.position.set(0, 1.56, -2.95);
        bodyTilt.add(cab);

        const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.85, 0.12), this.glassMat);
        cabGlass.position.set(0, 2.02, -3.98);
        bodyTilt.add(cabGlass);

        const grille = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.72, 0.08), this.darkTrimMat);
        grille.position.set(0, 1.05, -4.0);
        bodyTilt.add(grille);

        const trailer = new THREE.Mesh(new THREE.BoxGeometry(2.32, 2.85, 5.95), this.cargoMat);
        trailer.position.set(0, 2.08, 1.15);
        bodyTilt.add(trailer);

        const rearDoor = new THREE.Mesh(new THREE.PlaneGeometry(2.24, 2.75), this.truckRearMat);
        rearDoor.position.set(0, 2.08, 4.135);
        bodyTilt.add(rearDoor);

        const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.32, 0.34, 8.2), this.darkTrimMat);
        bumper.position.set(0, 0.54, 0);
        bodyTilt.add(bumper);

        // 6 heavy wheels
        [[-1.12, -2.8], [1.12, -2.8], [-1.12, 1.3], [1.12, 1.3], [-1.12, 2.8], [1.12, 2.8]].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(this.truckWheelGeo, [this.treadMat, this.rimMat, this.rimMat]);
          w.position.set(wx, 0.46, wz);
          root.add(w);
          wheels.push(w);
        });

        // Rear plate & lights
        const rp = new THREE.Mesh(plateGeo, plateMat);
        rp.position.set(0, 0.56, 4.12);
        bodyTilt.add(rp);

        [-0.86, 0.86].forEach(lx => {
          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.08), tailMat);
          tl.position.set(lx, 0.62, 4.12);
          bodyTilt.add(tl);
          const hlm = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.08), this.headMat);
          hlm.position.set(lx, 0.82, -4.02);
          bodyTilt.add(hlm);
        });
        const slR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.09), sigLeftMat);
        slR.position.set(-1.08, 0.62, 4.12);
        bodyTilt.add(slR);
        const srR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.09), sigRightMat);
        srR.position.set(1.08, 0.62, 4.12);
        bodyTilt.add(srR);
        const slF = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.09), sigLeftMat);
        slF.position.set(-1.08, 0.82, -4.02);
        bodyTilt.add(slF);
        const srF = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.09), sigRightMat);
        srF.position.set(1.08, 0.82, -4.02);
        bodyTilt.add(srF);
      } else if (typeDef.id === 'minibus') {
        // City Dolmuş / Minibüs
        const body = new THREE.Mesh(new THREE.BoxGeometry(2.04, 1.72, 5.56), bodyMat);
        body.position.set(0, 1.24, 0);
        bodyTilt.add(body);

        const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.26, 5.58), this.minibusStripeMat);
        stripe.position.set(0, 0.86, 0);
        bodyTilt.add(stripe);

        const winBand = new THREE.Mesh(new THREE.BoxGeometry(2.07, 0.68, 4.9), this.glassMat);
        winBand.position.set(0, 1.56, 0.06);
        bodyTilt.add(winBand);

        const frontWin = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.72, 0.08), this.glassMat);
        frontWin.position.set(0, 1.54, -2.76);
        bodyTilt.add(frontWin);

        const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.28, 5.64), this.darkTrimMat);
        bumper.position.set(0, 0.42, 0);
        bodyTilt.add(bumper);

        [[-1.02, -1.75], [1.02, -1.75], [-1.02, 1.75], [1.02, 1.75]].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(this.carWheelGeo, [this.treadMat, this.rimMat, this.rimMat]);
          w.position.set(wx, 0.36, wz);
          root.add(w);
          wheels.push(w);
        });

        const rp = new THREE.Mesh(plateGeo, plateMat);
        rp.position.set(0, 0.56, 2.83);
        bodyTilt.add(rp);

        [-0.78, 0.78].forEach(lx => {
          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.08), tailMat);
          tl.position.set(lx, 0.82, 2.80);
          bodyTilt.add(tl);
          const hlm = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.20, 0.08), this.headMat);
          hlm.position.set(lx, 0.72, -2.80);
          bodyTilt.add(hlm);
        });
        const slR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.09), sigLeftMat);
        slR.position.set(-0.92, 0.62, 2.80);
        bodyTilt.add(slR);
        const srR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.09), sigRightMat);
        srR.position.set(0.92, 0.62, 2.80);
        bodyTilt.add(srR);
        const slF = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.09), sigLeftMat);
        slF.position.set(-0.92, 0.72, -2.80);
        bodyTilt.add(slF);
        const srF = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.09), sigRightMat);
        srF.position.set(0.92, 0.72, -2.80);
        bodyTilt.add(srF);
      } else {
        // Sedan, Taxi, or Sport Coupe
        const isCoupe = typeDef.id === 'coupe';
        const isTaxi = typeDef.id === 'taxi';
        const bodyH = isCoupe ? 0.48 : 0.56;
        const bodyL = isCoupe ? 4.22 : 4.35;
        const halfLen = bodyL / 2;

        const lower = new THREE.Mesh(new THREE.BoxGeometry(1.88, bodyH, bodyL), bodyMat);
        lower.position.set(0, 0.54, 0);
        bodyTilt.add(lower);

        const skirt = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.14, bodyL + 0.06), this.darkTrimMat);
        skirt.position.set(0, 0.28, 0);
        bodyTilt.add(skirt);

        const cabinH = isCoupe ? 0.44 : 0.52;
        const cabinL = isCoupe ? 1.92 : 2.15;
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.56, cabinH, cabinL), this.glassMat);
        cabin.position.set(0, 0.54 + bodyH / 2 + cabinH / 2 - 0.04, 0.10);
        bodyTilt.add(cabin);

        const roof = new THREE.Mesh(new THREE.BoxGeometry(1.50, 0.07, cabinL - 0.42), bodyMat);
        roof.position.set(0, 0.54 + bodyH / 2 + cabinH - 0.02, 0.12);
        bodyTilt.add(roof);

        // Front grille
        const grille = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.20, 0.06), this.darkTrimMat);
        grille.position.set(0, 0.52, -halfLen - 0.01);
        bodyTilt.add(grille);

        if (isCoupe) {
          const wing = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.06, 0.22), this.darkTrimMat);
          wing.position.set(0, 0.96, halfLen - 0.14);
          bodyTilt.add(wing);
          [-0.58, 0.58].forEach(sx => {
            const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.14), this.darkTrimMat);
            strut.position.set(sx, 0.86, halfLen - 0.16);
            bodyTilt.add(strut);
          });
        }

        if (isTaxi) {
          const sign = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.20, 0.22), [
            this.darkTrimMat, this.darkTrimMat, this.darkTrimMat, this.darkTrimMat, this.taxiSignMat, this.taxiSignMat
          ]);
          sign.position.set(0, 1.44, 0.05);
          bodyTilt.add(sign);
        }

        // Wheels
        [[-0.94, -1.34], [0.94, -1.34], [-0.94, 1.34], [0.94, 1.34]].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(this.carWheelGeo, [this.treadMat, this.rimMat, this.rimMat]);
          w.position.set(wx, 0.34, wz);
          root.add(w);
          wheels.push(w);
        });

        // License plate
        const rp = new THREE.Mesh(plateGeo, plateMat);
        rp.position.set(0, 0.48, halfLen + 0.035);
        bodyTilt.add(rp);

        // Headlights & Taillights
        [-0.66, 0.66].forEach(lx => {
          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.07), tailMat);
          tl.position.set(lx, 0.68, halfLen + 0.01);
          bodyTilt.add(tl);
          const hlm = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.07), this.headMat);
          hlm.position.set(lx, 0.62, -halfLen - 0.01);
          bodyTilt.add(hlm);
        });

        // Left & Right Turn Signals (Rear + Front)
        const slR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.08), sigLeftMat);
        slR.position.set(-0.84, 0.58, halfLen + 0.01);
        bodyTilt.add(slR);
        const srR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.08), sigRightMat);
        srR.position.set(0.84, 0.58, halfLen + 0.01);
        bodyTilt.add(srR);
        const slF = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.08), sigLeftMat);
        slF.position.set(-0.84, 0.62, -halfLen - 0.01);
        bodyTilt.add(slF);
        const srF = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.08), sigRightMat);
        srF.position.set(0.84, 0.62, -halfLen - 0.01);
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
