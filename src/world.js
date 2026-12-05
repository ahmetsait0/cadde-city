(function (CC) {
  'use strict';

  class CityWorld {
    constructor(scene, texFactory) {
      this.scene = scene;
      this.texFactory = texFactory;
      this.weatherMode = 'sunny';
      this.lightningTimer = 7;
      this.lightningFlash = 0;

      this.cityChunks = [];
      this.crosswalks = [];
      this.trafficLightBulbs = [];
      this.beaconMats = [];
      this.lampHalos = [];
      this.sidewalkNpcs = [];

      // Lights
      this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x334155, 0.98);
      scene.add(this.hemiLight);

      this.sunLight = new THREE.DirectionalLight(0xfffbeb, 1.18);
      this.sunLight.position.set(28, 48, 18);
      scene.add(this.sunLight);

      this._buildRoadAndSidewalks();
      this._buildCityChunks();
      this._buildSkyline();
      this._buildWeatherParticles();
    }

    _buildRoadAndSidewalks() {
      const tf = this.texFactory;
      this.roadTex = tf.makeAsphaltTexture();
      this.sidewalkTex = tf.makeSidewalkTexture();
      this.curbTex = tf.makeCurbTexture();

      this.roadMat = new THREE.MeshStandardMaterial({
        map: this.roadTex,
        roughness: 0.82,
        metalness: 0.08,
        envMapIntensity: 0.22
      });
      const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(16, 360), this.roadMat);
      roadMesh.rotation.x = -Math.PI / 2;
      roadMesh.position.set(0, 0, -140);
      this.scene.add(roadMesh);

      const curbGeo = new THREE.BoxGeometry(0.45, 0.22, 360);
      const curbMat = new THREE.MeshStandardMaterial({ map: this.curbTex, roughness: 0.75, envMapIntensity: 0.25 });
      [-8.2, 8.2].forEach(x => {
        const curb = new THREE.Mesh(curbGeo, curbMat);
        curb.position.set(x, 0.11, -140);
        this.scene.add(curb);
      });

      const swMat = new THREE.MeshStandardMaterial({ map: this.sidewalkTex, roughness: 0.88, envMapIntensity: 0.2 });
      const swGeo = new THREE.BoxGeometry(8.2, 0.18, 360);
      [-12.5, 12.5].forEach(x => {
        const sw = new THREE.Mesh(swGeo, swMat);
        sw.position.set(x, 0.09, -140);
        this.scene.add(sw);
      });

      // Crosswalks
      const cwMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
      const barGeo = new THREE.PlaneGeometry(0.75, 4.2);
      for (let z = -35; z > -310; z -= 85) {
        const cwGroup = new THREE.Group();
        for (let sx = -6.2; sx <= 6.2; sx += 1.55) {
          const bar = new THREE.Mesh(barGeo, cwMat);
          bar.rotation.x = -Math.PI / 2;
          bar.position.set(sx, 0.015, 0);
          cwGroup.add(bar);
        }
        cwGroup.position.z = z;
        this.scene.add(cwGroup);
        this.crosswalks.push(cwGroup);
      }
    }

    _buildCityChunks() {
      const VENUES = CC.CONFIG.VENUES;
      const tf = this.texFactory;

      // Shared materials (drastically lowers draw call overhead & VRAM)
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.35 });
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.8 });
      const tableTopMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
      const planterMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.8 });
      const stopGlassMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.34, roughness: 0.2 });
      const benchMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.7 });
      const tlHousingMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6 });

      // Dynamic day/night shared window & lamp materials
      this.shopWinMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
      this.facadeWinMats = [
        new THREE.MeshBasicMaterial({ map: tf.getFacadeWindowTexture(0, 'sunny'), alphaTest: 0.5 }),
        new THREE.MeshBasicMaterial({ map: tf.getFacadeWindowTexture(1, 'sunny'), alphaTest: 0.5 })
      ];
      this.lampBulbMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
      this.reflectorRedMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b });
      this.reflectorWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

      this.lampHaloMat = new THREE.SpriteMaterial({
        map: tf.getLampHaloTexture(),
        color: 0xfef08a,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });

      // Shared geometries (cached per floor count so 28 buildings use 28 window planes instead of ~560!)
      const facadeGeos = new Map();
      const getFacadeGeo = (floors) => {
        if (facadeGeos.has(floors)) return facadeGeos.get(floors);
        const geo = new THREE.PlaneGeometry(16, floors * 3.0);
        const uv = geo.attributes.uv;
        for (let k = 0; k < uv.count; k++) {
          uv.setY(k, uv.getY(k) * (floors / 2));
        }
        facadeGeos.set(floors, geo);
        return geo;
      };
      const shopWinGeo = new THREE.PlaneGeometry(15, 3.2);
      const signGeo = new THREE.PlaneGeometry(14, 2.0);
      const awningGeo = new THREE.BoxGeometry(2.2, 0.32, 16);
      const bolGeo = new THREE.CylinderGeometry(0.10, 0.12, 0.72, 8);
      const reflGeo = new THREE.BoxGeometry(0.06, 0.14, 0.06);
      const poleGeo = new THREE.CylinderGeometry(0.09, 0.14, 7.6, 8);
      const armGeo = new THREE.BoxGeometry(2.2, 0.12, 0.12);
      const bulbGeo = new THREE.SphereGeometry(0.28, 10, 10);
      const tableGeo = new THREE.CylinderGeometry(0.65, 0.65, 0.08, 12);
      const legGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.85, 8);
      const umbGeo = new THREE.ConeGeometry(1.5, 0.55, 10);
      const umbPoleGeo = new THREE.CylinderGeometry(0.04, 0.04, 2.3, 6);
      const planterGeo = new THREE.BoxGeometry(1.4, 0.5, 1.4);
      const trunkGeo = new THREE.CylinderGeometry(0.14, 0.18, 2.2, 8);
      const crownGeo = new THREE.DodecahedronGeometry(1.55, 0);

      // Shared venue materials cache
      const wallMats = new Map();
      const awningMats = new Map();
      const signMats = new Map();
      VENUES.forEach(v => {
        wallMats.set(v.name, new THREE.MeshStandardMaterial({ color: v.wall, roughness: 0.88, envMapIntensity: 0.22 }));
        awningMats.set(v.name, new THREE.MeshStandardMaterial({ color: v.awning, roughness: 0.65, envMapIntensity: 0.25 }));
        signMats.set(v.name, new THREE.MeshBasicMaterial({ map: tf.getSignTexture(v) }));
      });

      // Shared sidewalk NPC geometries & palettes (bikini summer pedestrians)
      const npcSkinTones = [0xf1c29b, 0xe5b18a, 0xd89f78, 0xf5cfb0];
      const npcBikiniColors = [0xec4899, 0x06b6d4, 0xef4444, 0xfacc15, 0xf97316, 0xa855f7, 0x10b981];
      const npcHairColors = [0x1c1411, 0x4a2511, 0xd9a048, 0x7c2d12, 0x2b1810];
      const npcSkinMats = npcSkinTones.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.65, envMapIntensity: 0.25 }));
      const npcBikiniMats = npcBikiniColors.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, envMapIntensity: 0.3 }));
      const npcHairMats = npcHairColors.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.72, envMapIntensity: 0.2 }));

      const npcHeadGeo = new THREE.SphereGeometry(0.125, 10, 10);
      const npcHairGeo = new THREE.SphereGeometry(0.135, 10, 10);
      const npcHairTailGeo = new THREE.CylinderGeometry(0.06, 0.085, 0.26, 8);
      const npcTorsoGeo = new THREE.CylinderGeometry(0.12, 0.10, 0.42, 10);
      const npcTopBandGeo = new THREE.CylinderGeometry(0.128, 0.122, 0.13, 10);
      const npcBustGeo = new THREE.SphereGeometry(0.062, 8, 8);
      const npcHipGeo = new THREE.CylinderGeometry(0.11, 0.145, 0.18, 10);
      const npcLegGeo = new THREE.CylinderGeometry(0.052, 0.038, 0.78, 8);
      const npcArmGeo = new THREE.CylinderGeometry(0.032, 0.026, 0.56, 8);

      const makeBikiniNpc = (seedIdx, side, localZ) => {
        const skinM = npcSkinMats[seedIdx % npcSkinMats.length];
        const bikiniM = npcBikiniMats[seedIdx % npcBikiniMats.length];
        const hairM = npcHairMats[seedIdx % npcHairMats.length];

        const root = new THREE.Group();
        const dir = (seedIdx % 2 === 0) ? 1 : -1; // walking along sidewalk
        root.position.set(side * (9.75 + (seedIdx % 3) * 0.42), 0.18, localZ);
        root.rotation.y = dir > 0 ? 0 : Math.PI;

        // Legs (pivoted at hip)
        const legLPiv = new THREE.Group();
        legLPiv.position.set(-0.075, 0.78, 0);
        const legL = new THREE.Mesh(npcLegGeo, skinM);
        legL.position.y = -0.39;
        legLPiv.add(legL);
        root.add(legLPiv);

        const legRPiv = new THREE.Group();
        legRPiv.position.set(0.075, 0.78, 0);
        const legR = new THREE.Mesh(npcLegGeo, skinM);
        legR.position.y = -0.39;
        legRPiv.add(legR);
        root.add(legRPiv);

        // Bikini bottom / hips
        const hips = new THREE.Mesh(npcHipGeo, bikiniM);
        hips.position.y = 0.84;
        root.add(hips);

        // Midriff & torso (skin) + bikini top band & cups
        const torso = new THREE.Mesh(npcTorsoGeo, skinM);
        torso.position.y = 1.13;
        root.add(torso);

        const topBand = new THREE.Mesh(npcTopBandGeo, bikiniM);
        topBand.position.y = 1.21;
        root.add(topBand);

        [-0.056, 0.056].forEach(bx => {
          const cup = new THREE.Mesh(npcBustGeo, bikiniM);
          cup.position.set(bx, 1.21, 0.088);
          root.add(cup);
        });

        // Arms (pivoted at shoulders)
        const armLPiv = new THREE.Group();
        armLPiv.position.set(-0.16, 1.30, 0);
        const armL = new THREE.Mesh(npcArmGeo, skinM);
        armL.position.y = -0.26;
        armLPiv.add(armL);
        root.add(armLPiv);

        const armRPiv = new THREE.Group();
        armRPiv.position.set(0.16, 1.30, 0);
        const armR = new THREE.Mesh(npcArmGeo, skinM);
        armR.position.y = -0.26;
        armRPiv.add(armR);
        root.add(armRPiv);

        // Head & long hair
        const headGroup = new THREE.Group();
        headGroup.position.y = 1.48;
        headGroup.add(new THREE.Mesh(npcHeadGeo, skinM));
        const hairTop = new THREE.Mesh(npcHairGeo, hairM);
        hairTop.position.set(0, 0.025, -0.02);
        headGroup.add(hairTop);
        const hairBack = new THREE.Mesh(npcHairTailGeo, hairM);
        hairBack.position.set(0, -0.11, -0.08);
        headGroup.add(hairBack);
        root.add(headGroup);

        return {
          root,
          headGroup,
          legLPiv,
          legRPiv,
          armLPiv,
          armRPiv,
          side,
          dir,
          baseRotY: dir > 0 ? 0 : Math.PI,
          walkSpeed: 1.35 + (seedIdx % 4) * 0.25,
          phase: seedIdx * 1.7,
          reactTimer: 0
        };
      };

      const redM = new THREE.MeshBasicMaterial({ color: 0x450a0a });
      const grnM = new THREE.MeshBasicMaterial({ color: 0x22c55e });
      this.trafficLightBulbs.push({ redM, grnM });

      let npcSeed = 0;
      for (let i = 0; i < 14; i++) {
        const chunk = new THREE.Group();
        chunk.position.z = 10 - i * 24;

        [-1, 1].forEach((side, sIdx) => {
          const v = VENUES[(i * 2 + sIdx) % VENUES.length];
          const bWidth = 10;
          const bHeight = 11 + ((i * 3 + sIdx * 5) % 9);
          const bDepth = 18;
          const bx = side * 19.5;

          const bMesh = new THREE.Mesh(new THREE.BoxGeometry(bWidth, bHeight, bDepth), wallMats.get(v.name));
          bMesh.position.set(bx, bHeight / 2, 0);
          chunk.add(bMesh);

          const shopWin = new THREE.Mesh(shopWinGeo, this.shopWinMat);
          shopWin.position.set(bx - side * (bWidth / 2 + 0.04), 2.1, 0);
          shopWin.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
          chunk.add(shopWin);

          const upperFloors = Math.max(1, Math.floor((bHeight - 6.0) / 3.0));
          const facadeWin = new THREE.Mesh(getFacadeGeo(upperFloors), this.facadeWinMats[(i + sIdx) & 1]);
          facadeWin.position.set(bx - side * (bWidth / 2 + 0.04), 6.2 + upperFloors * 1.5, 0);
          facadeWin.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
          chunk.add(facadeWin);

          const awning = new THREE.Mesh(awningGeo, awningMats.get(v.name));
          awning.position.set(bx - side * (bWidth / 2 + 1.0), 3.9, 0);
          awning.rotation.z = side * 0.25;
          chunk.add(awning);

          const signMesh = new THREE.Mesh(signGeo, signMats.get(v.name));
          signMesh.position.set(bx - side * (bWidth / 2 + 0.08), 5.1, 0);
          signMesh.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
          chunk.add(signMesh);

          // Outdoor cafe table & umbrella
          if ((i + sIdx) % 2 === 0) {
            const tx = side * 12.6;
            const table = new THREE.Mesh(tableGeo, tableTopMat);
            table.position.set(tx, 0.9, 2.5);
            chunk.add(table);
            const leg = new THREE.Mesh(legGeo, poleMat);
            leg.position.set(tx, 0.45, 2.5);
            chunk.add(leg);
            const umb = new THREE.Mesh(umbGeo, awningMats.get(v.name));
            umb.position.set(tx, 2.4, 2.5);
            chunk.add(umb);
            const umbPole = new THREE.Mesh(umbPoleGeo, poleMat);
            umbPole.position.set(tx, 1.25, 2.5);
            chunk.add(umbPole);
          }

          // Sidewalk bollards with glowing cat's-eye reflector strips (great high-speed parallax!)
          for (let dz = -8; dz <= 8; dz += 8) {
            const bol = new THREE.Mesh(bolGeo, poleMat);
            bol.position.set(side * 8.55, 0.48, dz);
            chunk.add(bol);
            const refl = new THREE.Mesh(reflGeo, side === 1 ? this.reflectorRedMat : this.reflectorWhiteMat);
            refl.position.set(side * 8.46, 0.68, dz);
            chunk.add(refl);
          }

          // Street lamp + night halo sprite
          const lampX = side * 9.0;
          const pole = new THREE.Mesh(poleGeo, poleMat);
          pole.position.set(lampX, 3.8, -5);
          chunk.add(pole);
          const arm = new THREE.Mesh(armGeo, poleMat);
          arm.position.set(lampX - side * 1.0, 7.5, -5);
          chunk.add(arm);
          const bulb = new THREE.Mesh(bulbGeo, this.lampBulbMat);
          bulb.position.set(lampX - side * 1.9, 7.32, -5);
          chunk.add(bulb);

          const halo = new THREE.Sprite(this.lampHaloMat);
          halo.position.set(lampX - side * 1.9, 7.25, -5);
          halo.scale.set(5.2, 5.2, 1);
          chunk.add(halo);
          this.lampHalos.push(halo);

          // Potted trees
          if (i % 2 === 1) {
            const treeX = side * 10.6;
            const planter = new THREE.Mesh(planterGeo, planterMat);
            planter.position.set(treeX, 0.35, 6);
            chunk.add(planter);
            const trunk = new THREE.Mesh(trunkGeo, trunkMat);
            trunk.position.set(treeX, 1.6, 6);
            chunk.add(trunk);
            const crown = new THREE.Mesh(crownGeo, leafMat);
            crown.position.set(treeX, 3.5, 6);
            chunk.add(crown);
          }

          // Sidewalk walking bikini NPC (placed cleanly along walkable strip)
          if ((i + sIdx) % 2 === 0 || i % 3 === 1) {
            const npc = makeBikiniNpc(npcSeed++, side, -4 + (npcSeed % 3) * 5.2);
            npc.chunk = chunk;
            chunk.add(npc.root);
            this.sidewalkNpcs.push(npc);
          }
        });

        // Bus stop every 4 blocks
        if (i % 4 === 1) {
          const stopG = new THREE.Group();
          stopG.position.set(10.8, 0.18, -1);
          const roof = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 5.2), poleMat);
          roof.position.y = 2.6;
          stopG.add(roof);
          const glass = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.4, 4.8), stopGlassMat);
          glass.position.set(0.95, 1.3, 0);
          stopG.add(glass);
          const bench = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 3.6), benchMat);
          bench.position.set(0.45, 0.55, 0);
          stopG.add(bench);
          chunk.add(stopG);
        }

        // Traffic light every 5 blocks
        if (i % 5 === 2) {
          const tlX = 8.7;
          const tlPole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 5.4, 8), poleMat);
          tlPole.position.set(tlX, 2.7, 9);
          chunk.add(tlPole);
          const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.4, 0.45), tlHousingMat);
          box.position.set(tlX, 4.7, 9);
          chunk.add(box);
          const rBulb = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12), redM);
          rBulb.position.set(tlX, 5.08, 9.24);
          chunk.add(rBulb);
          const gBulb = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12), grnM);
          gBulb.position.set(tlX, 4.35, 9.24);
          chunk.add(gBulb);
        }

        this.scene.add(chunk);
        this.cityChunks.push(chunk);
      }
    }

    _buildSkyline() {
      const skylineGroup = new THREE.Group();
      const skyMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });
      const beaconMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
      this.beaconMats.push(beaconMat);
      const beaconGeo = new THREE.SphereGeometry(0.75, 8, 8);

      for (let i = 0; i < 16; i++) {
        const h = 38 + ((i * 29) % 58);
        const w = 12 + ((i * 7) % 14);
        const sk = new THREE.Mesh(new THREE.BoxGeometry(w, h, 14), skyMat);
        sk.position.set(-140 + i * 19, h / 2, -295 - ((i * 13) % 40));
        skylineGroup.add(sk);
        if (h > 64) {
          const b = new THREE.Mesh(beaconGeo, beaconMat);
          b.position.set(sk.position.x, h + 1.2, sk.position.z);
          skylineGroup.add(b);
        }
      }
      this.scene.add(skylineGroup);
    }

    _buildWeatherParticles() {
      this.SNOW_COUNT = 650;
      this.snowGeo = new THREE.BufferGeometry();
      const snowPos = new Float32Array(this.SNOW_COUNT * 3);
      for (let i = 0; i < this.SNOW_COUNT; i++) {
        snowPos[i * 3] = (Math.random() - 0.5) * 40;
        snowPos[i * 3 + 1] = Math.random() * 17;
        snowPos[i * 3 + 2] = -Math.random() * 75;
      }
      this.snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
      this.snowPoints = new THREE.Points(
        this.snowGeo,
        new THREE.PointsMaterial({ color: 0xffffff, size: 0.16, transparent: true, opacity: 0.85 })
      );
      this.snowPoints.visible = false;
      this.scene.add(this.snowPoints);

      this.RAIN_COUNT = 600;
      this.rainGeo = new THREE.BufferGeometry();
      const rainPos = new Float32Array(this.RAIN_COUNT * 6);
      for (let i = 0; i < this.RAIN_COUNT; i++) {
        const rx = (Math.random() - 0.5) * 38;
        const ry = Math.random() * 18;
        const rz = -Math.random() * 70;
        rainPos[i * 6] = rx; rainPos[i * 6 + 1] = ry; rainPos[i * 6 + 2] = rz;
        rainPos[i * 6 + 3] = rx - 0.08; rainPos[i * 6 + 4] = ry - 0.95; rainPos[i * 6 + 5] = rz;
      }
      this.rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
      this.rainLines = new THREE.LineSegments(
        this.rainGeo,
        new THREE.LineBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.55 })
      );
      this.rainLines.visible = false;
      this.scene.add(this.rainLines);
    }

    setWeather(mode, playerCar, envMaps) {
      this.weatherMode = mode;
      this.snowPoints.visible = (mode === 'snow');
      this.rainLines.visible = (mode === 'storm');

      // Swap cached upper-building window textures cleanly for the selected weather lighting
      for (let v = 0; v < this.facadeWinMats.length; v++) {
        this.facadeWinMats[v].map = this.texFactory.getFacadeWindowTexture(v, mode);
        this.facadeWinMats[v].needsUpdate = true;
      }

      if (mode === 'sunny') {
        this.scene.background.setHex(0x87ceeb);
        this.scene.fog.color.setHex(0x9ec5e8);
        this.scene.fog.density = 0.0046;
        if (envMaps && envMaps.day) this.scene.environment = envMaps.day;
        this.hemiLight.color.setHex(0xdbeafe);
        this.hemiLight.groundColor.setHex(0x334155);
        this.hemiLight.intensity = 0.96;
        this.sunLight.intensity = 1.15;
        this.roadMat.roughness = 0.82;
        this.roadMat.envMapIntensity = 0.20;
        this.lampHaloMat.opacity = 0.0;
        this.lampBulbMat.color.setHex(0xe2e8f0);
        this.shopWinMat.color.setHex(0xcbd5e1);
        if (playerCar) playerCar.setLighting(0.92, 0.0);
      } else if (mode === 'snow') {
        this.scene.background.setHex(0xcbd5e1);
        this.scene.fog.color.setHex(0xcbd5e1);
        this.scene.fog.density = 0.0078;
        if (envMaps && envMaps.day) this.scene.environment = envMaps.day;
        this.hemiLight.color.setHex(0xe2e8f0);
        this.hemiLight.groundColor.setHex(0x475569);
        this.hemiLight.intensity = 0.88;
        this.sunLight.intensity = 0.68;
        this.roadMat.roughness = 0.45;
        this.roadMat.envMapIntensity = 0.28;
        this.lampHaloMat.opacity = 0.28;
        this.lampBulbMat.color.setHex(0xfef08a);
        this.shopWinMat.color.setHex(0xfef3c7);
        if (playerCar) playerCar.setLighting(0.95, 0.08);
      } else if (mode === 'storm') {
        this.scene.background.setHex(0x111a2c);
        this.scene.fog.color.setHex(0x111a2c);
        this.scene.fog.density = 0.0088;
        if (envMaps && envMaps.night) this.scene.environment = envMaps.night;
        this.hemiLight.color.setHex(0x64748b);
        this.hemiLight.groundColor.setHex(0x0f172a);
        this.hemiLight.intensity = 0.46;
        this.sunLight.intensity = 0.32;
        this.roadMat.roughness = 0.22;
        this.roadMat.envMapIntensity = 0.35;
        this.lampHaloMat.opacity = 0.62;
        this.lampBulbMat.color.setHex(0xfef08a);
        this.shopWinMat.color.setHex(0xfef08a);
        if (playerCar) playerCar.setLighting(0.85, 0.14);
      } else if (mode === 'night') {
        this.scene.background.setHex(0x03060f);
        this.scene.fog.color.setHex(0x050914);
        this.scene.fog.density = 0.0066;
        if (envMaps && envMaps.night) this.scene.environment = envMaps.night;
        this.hemiLight.color.setHex(0x3b4d70);
        this.hemiLight.groundColor.setHex(0x090d16);
        this.hemiLight.intensity = 0.32;
        this.sunLight.intensity = 0.18;
        this.roadMat.roughness = 0.36;
        this.roadMat.envMapIntensity = 0.22;
        this.lampHaloMat.opacity = 0.92;
        this.lampBulbMat.color.setHex(0xfffbeb);
        this.shopWinMat.color.setHex(0xfde68a);
        if (playerCar) playerCar.setLighting(0.80, 0.19);
      }
    }

    update(dt, nowSec, carX, moveZ, audio, isPlaying) {
      this.roadTex.offset.y += moveZ * 0.062;
      this.sidewalkTex.offset.y += moveZ * 0.062;
      this.curbTex.offset.y += moveZ * 0.062;

      const totalLen = this.cityChunks.length * 24;
      for (let i = 0; i < this.cityChunks.length; i++) {
        const chunk = this.cityChunks[i];
        chunk.position.z += moveZ;
        if (chunk.position.z > 24) chunk.position.z -= totalLen;
        if (chunk.position.z < -totalLen + 24) chunk.position.z += totalLen;
      }
      for (let i = 0; i < this.crosswalks.length; i++) {
        const cw = this.crosswalks[i];
        cw.position.z += moveZ;
        if (cw.position.z > 20) cw.position.z -= 340;
        if (cw.position.z < -320) cw.position.z += 340;
      }

      const isGreen = Math.floor(nowSec / 6) % 2 === 0;
      for (let i = 0; i < this.trafficLightBulbs.length; i++) {
        const tl = this.trafficLightBulbs[i];
        tl.redM.color.setHex(isGreen ? 0x450a0a : 0xff2222);
        tl.grnM.color.setHex(isGreen ? 0x22c55e : 0x052e16);
      }
      const beaconOn = Math.floor(nowSec * 2) % 2 === 0;
      for (let i = 0; i < this.beaconMats.length; i++) {
        this.beaconMats[i].color.setHex(beaconOn ? 0xff2222 : 0x450a0a);
      }

      // Animate sidewalk bikini NPCs walking & reactions (skip distant off-screen chunks to save CPU/GPU matrix updates)
      for (let i = 0; i < this.sidewalkNpcs.length; i++) {
        const npc = this.sidewalkNpcs[i];
        const worldZ = npc.chunk.position.z + npc.root.position.z;
        const inViewRange = worldZ > -108 && worldZ < 15;
        if (!inViewRange) {
          if (npc.reactTimer > 0) npc.reactTimer = Math.max(0, npc.reactTimer - dt);
          npc.root.visible = false;
          continue;
        }
        npc.root.visible = true;
        npc.phase += dt * npc.walkSpeed * 4.2;
        npc.root.position.z += npc.dir * npc.walkSpeed * dt;
        if (npc.root.position.z > 10.5) npc.root.position.z = -10.5;
        if (npc.root.position.z < -10.5) npc.root.position.z = 10.5;

        const swing = Math.sin(npc.phase);
        npc.legLPiv.rotation.x = swing * 0.45;
        npc.legRPiv.rotation.x = -swing * 0.45;
        npc.armLPiv.rotation.x = -swing * 0.34;
        npc.armRPiv.rotation.x = swing * 0.34;
        npc.root.position.y = 0.18 + Math.abs(Math.cos(npc.phase)) * 0.035;

        if (npc.reactTimer > 0) {
          npc.reactTimer = Math.max(0, npc.reactTimer - dt);
          // Turn head toward road and give quick wave when player flirts
          npc.headGroup.rotation.y = (npc.side > 0 ? -0.9 : 0.9) * (npc.dir > 0 ? 1 : -1);
          npc.armRPiv.rotation.z = Math.sin(nowSec * 16) * 0.35 + (npc.side > 0 ? -2.2 : 2.2);
        } else {
          npc.headGroup.rotation.y *= Math.exp(-8 * dt);
          npc.armRPiv.rotation.z *= Math.exp(-8 * dt);
        }
      }

      if (this.weatherMode === 'snow') {
        const arr = this.snowGeo.attributes.position.array;
        for (let i = 0; i < this.SNOW_COUNT; i++) {
          arr[i * 3] += Math.sin(nowSec + i) * dt * 0.8;
          arr[i * 3 + 1] -= dt * 3.4;
          arr[i * 3 + 2] += moveZ * 0.85 + dt * 4;
          if (arr[i * 3 + 1] < 0) arr[i * 3 + 1] = 17;
          if (arr[i * 3 + 2] > 6) {
            arr[i * 3 + 2] = -68;
            arr[i * 3] = carX + (Math.random() - 0.5) * 40;
          }
        }
        this.snowGeo.attributes.position.needsUpdate = true;
      } else if (this.weatherMode === 'storm') {
        const arr = this.rainGeo.attributes.position.array;
        for (let i = 0; i < this.RAIN_COUNT; i++) {
          const idx = i * 6;
          arr[idx + 1] -= dt * 24;
          arr[idx + 4] = arr[idx + 1] - 0.95;
          arr[idx + 2] += moveZ * 0.9 + dt * 10;
          arr[idx + 5] = arr[idx + 2];
          if (arr[idx + 1] < 0 || arr[idx + 2] > 6) {
            const rx = carX + (Math.random() - 0.5) * 38;
            const ry = 14 + Math.random() * 6;
            const rz = -Math.random() * 68;
            arr[idx] = rx; arr[idx + 1] = ry; arr[idx + 2] = rz;
            arr[idx + 3] = rx - 0.08; arr[idx + 4] = ry - 0.95; arr[idx + 5] = rz;
          }
        }
        this.rainGeo.attributes.position.needsUpdate = true;

        if (isPlaying) {
          this.lightningTimer -= dt;
          if (this.lightningTimer <= 0) {
            this.lightningTimer = 6.5 + Math.random() * 8;
            this.lightningFlash = 1.0;
            if (audio) audio.playThunder();
          }
        }
      }

      if (this.lightningFlash > 0) {
        this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.2);
        this.hemiLight.intensity = 0.56 + this.lightningFlash * 2.2;
        this.sunLight.intensity = 0.42 + this.lightningFlash * 2.8;
      }
    }

    // Trigger reaction on nearby sidewalk bikini NPCs when player flirts ('L')
    triggerSidewalkFlirtReaction(carX) {
      let nearest = null;
      let bestDist = 42;
      for (let i = 0; i < this.sidewalkNpcs.length; i++) {
        const npc = this.sidewalkNpcs[i];
        const worldZ = npc.chunk.position.z + npc.root.position.z;
        const worldX = npc.root.position.x;
        if (worldZ > -38 && worldZ < 10) {
          const d = Math.hypot(worldX - carX, worldZ);
          if (d < bestDist) {
            bestDist = d;
            nearest = npc;
          }
        }
      }
      if (nearest) {
        nearest.reactTimer = 2.4;
        return { found: true, side: nearest.side };
      }
      return { found: false, side: carX >= 0 ? 1 : -1 };
    }
  }

  CC.CityWorld = CityWorld;
})(window.CaddeCity = window.CaddeCity || {});
