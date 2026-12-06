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
      this.edsGantries = [];
      this.trafficLightBulbs = [];
      this.beaconMats = [];
      this.lampHalos = [];
      this.sidewalkNpcs = [];
      this.clouds = [];

      // Cinematic Low-Poly Lighting: Sky/Warm-Ground Bounce + Warm Angled Sunlight
      this.hemiLight = new THREE.HemisphereLight(0xbbe1ff, 0x4b423a, 0.88);
      scene.add(this.hemiLight);

      this.sunLight = new THREE.DirectionalLight(0xfff1d4, 1.28);
      this.sunLight.position.set(42, 34, 24);
      scene.add(this.sunLight);

      // Shared soft contact blob shadow material & unit plane (grounds all street props & NPCs at near-zero cost!)
      this.contactShadowMat = new THREE.MeshBasicMaterial({
        map: texFactory.getContactShadowTexture(),
        transparent: true,
        opacity: 0.56,
        depthWrite: false
      });
      this.contactShadowGeo = new THREE.PlaneGeometry(1, 1);

      this._buildSkyAndClouds();
      this._buildRoadAndSidewalks();
      this._buildEdsGantries();
      this._buildCityChunks();
      this._buildSkyline();
      this._buildWeatherParticles();
    }

    _buildEdsGantries() {
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.34 });
      const darkCamMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.52, metalness: 0.35 });
      const limit = (CC.CONFIG && CC.CONFIG.EDS_SPEED_LIMIT) ? CC.CONFIG.EDS_SPEED_LIMIT : 115;
      const signMat = new THREE.MeshBasicMaterial({ map: this.texFactory.makeEdsSignTexture(limit) });
      const signBackMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });

      const pillarGeo = new THREE.BoxGeometry(0.36, 6.2, 0.36);
      const beamGeo = new THREE.BoxGeometry(17.8, 0.34, 0.34);
      const camBoxGeo = new THREE.BoxGeometry(0.38, 0.28, 0.56);
      const lensGeo = new THREE.CircleGeometry(0.095, 12);

      // 1 EDS speed-camera gantry spaced strictly every 3 km (3000 m) along Atatürk Boulevard
      const edsInterval = (CC.CONFIG && CC.CONFIG.EDS_INTERVAL_METERS) ? CC.CONFIG.EDS_INTERVAL_METERS : 3000;
      [-edsInterval].forEach(startZ => {
        const grp = new THREE.Group();
        [-8.6, 8.6].forEach(px => {
          const p = new THREE.Mesh(pillarGeo, poleMat);
          p.position.set(px, 3.1, 0);
          grp.add(p);
        });
        const beam = new THREE.Mesh(beamGeo, poleMat);
        beam.position.set(0, 5.95, 0);
        grp.add(beam);

        // Overhead glowing EDS sign facing incoming driver (+Z face)
        const board = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.35, 0.14), [
          signBackMat, signBackMat, signBackMat, signBackMat, signMat, signBackMat
        ]);
        board.position.set(0, 5.95, 0.24);
        grp.add(board);

        // Twin camera pods with live strobe flash lens
        const flashMat = new THREE.MeshBasicMaterial({ color: 0xef4444, toneMapped: false });
        [-3.4, 3.4].forEach(cx => {
          const cam = new THREE.Mesh(camBoxGeo, darkCamMat);
          cam.position.set(cx, 5.48, 0.20);
          cam.rotation.x = 0.28;
          grp.add(cam);
          const lens = new THREE.Mesh(lensGeo, flashMat);
          lens.position.set(cx, 5.42, 0.49);
          grp.add(lens);
        });

        grp.position.z = startZ;
        grp.visible = false;
        this.scene.add(grp);
        this.edsGantries.push({
          group: grp,
          flashMat,
          triggered: false,
          flashTimer: 0
        });
      });
    }

    resetEds() {
      const edsInterval = (CC.CONFIG && CC.CONFIG.EDS_INTERVAL_METERS) ? CC.CONFIG.EDS_INTERVAL_METERS : 3000;
      for (let i = 0; i < this.edsGantries.length; i++) {
        const g = this.edsGantries[i];
        g.group.position.z = -edsInterval * (i + 1);
        g.group.visible = false;
        g.triggered = false;
        g.flashTimer = 0;
        g.flashMat.color.setHex(0xef4444);
      }
    }

    _addContactShadow(parent, x, z, sx, sz = sx, y = 0.188) {
      const sh = new THREE.Mesh(this.contactShadowGeo, this.contactShadowMat);
      sh.rotation.x = -Math.PI / 2;
      sh.scale.set(sx, sz, 1);
      sh.position.set(x, y, z);
      parent.add(sh);
      return sh;
    }

    _buildSkyAndClouds() {
      // 360° Procedural Gradient Sky Dome (visible forward, sideways, and through rear window!)
      this.skyDomeMat = new THREE.MeshBasicMaterial({
        map: this.texFactory.getSkyDomeTexture('sunny'),
        side: THREE.BackSide,
        fog: false,
        depthWrite: false
      });
      this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(370, 24, 14), this.skyDomeMat);
      this.skyDome.renderOrder = -1;
      this.scene.add(this.skyDome);

      // Stylized Art-of-Rally Low-Poly Faceted Clouds drifting high across the boulevard
      this.cloudMat = new THREE.MeshStandardMaterial({
        color: 0xfffaf2,
        roughness: 0.94,
        metalness: 0.0,
        flatShading: true,
        transparent: true,
        opacity: 0.92
      });
      const puffGeo = new THREE.IcosahedronGeometry(1, 0);

      for (let i = 0; i < 14; i++) {
        const cg = new THREE.Group();
        const puffSpecs = [
          { x: 0,    y: 0.4, z: 0,    sx: 6.4, sy: 2.9, sz: 4.2 },
          { x: -4.9, y: -0.2, z: 0.7, sx: 4.5, sy: 2.2, sz: 3.4 },
          { x: 5.1,  y: -0.3, z: -0.5, sx: 4.8, sy: 2.1, sz: 3.5 },
          { x: 1.2,  y: 1.4, z: -0.6, sx: 3.9, sy: 2.0, sz: 3.0 }
        ];
        for (let p = 0; p < puffSpecs.length; p++) {
          const sp = puffSpecs[p];
          const m = new THREE.Mesh(puffGeo, this.cloudMat);
          m.position.set(sp.x, sp.y, sp.z);
          m.scale.set(sp.sx, sp.sy, sp.sz);
          m.rotation.set((i + p) * 0.4, (i * 0.7 + p) * 0.5, 0);
          cg.add(m);
        }
        const scale = 0.78 + (i % 4) * 0.24;
        cg.scale.setScalar(scale);
        const cx = -96 + ((i * 47 + 22) % 192);
        const cy = 33 + (i % 4) * 6.2;
        const cz = -295 + i * 24;
        cg.position.set(cx, cy, cz);
        this.scene.add(cg);
        this.clouds.push({ group: cg, drift: 0.75 + (i % 3) * 0.4 });
      }
    }

    _buildRoadAndSidewalks() {
      const tf = this.texFactory;
      this.roadTex = tf.makeAsphaltTexture();
      this.roadBumpTex = tf.getAsphaltBumpTexture();
      this.sidewalkTex = tf.makeSidewalkTexture();
      this.curbTex = tf.makeCurbTexture();

      this.roadMat = new THREE.MeshStandardMaterial({
        map: this.roadTex,
        bumpMap: this.roadBumpTex,
        bumpScale: 0.035,
        roughness: 0.86,
        metalness: 0.05,
        envMapIntensity: 0.18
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

    _stylizeWallColor(hex) {
      // Lift dark venue wall hexes gently into a warm sunlit Art-of-Rally Anatolian palette while preserving venue identity
      const c = new THREE.Color(hex);
      const hsl = {};
      c.getHSL(hsl);
      const targetL = 0.56 + (hsl.l * 0.28);
      const targetS = Math.min(0.32, Math.max(0.11, hsl.s * 0.72));
      c.setHSL(hsl.h, targetS, Math.min(0.76, targetL));
      return c;
    }

    _buildCityChunks() {
      const VENUES = CC.CONFIG.VENUES;
      const tf = this.texFactory;

      // Shared materials (drastically lowers draw call overhead & VRAM)
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x2b3442, metalness: 0.72, roughness: 0.34 });
      const silverPoleMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.78, roughness: 0.30 });
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4b38, roughness: 0.92, flatShading: true });
      const soilMat = new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 0.96 });
      const leafMats = [
        new THREE.MeshStandardMaterial({ color: 0x246b3b, roughness: 0.88, envMapIntensity: 0.10, flatShading: true }),
        new THREE.MeshStandardMaterial({ color: 0x337d3e, roughness: 0.86, envMapIntensity: 0.10, flatShading: true }),
        new THREE.MeshStandardMaterial({ color: 0x458c38, roughness: 0.84, envMapIntensity: 0.10, flatShading: true })
      ];
      const tableTopMat = new THREE.MeshStandardMaterial({ color: 0xf8f6f0, roughness: 0.38 });
      const chairMat = new THREE.MeshStandardMaterial({ color: 0x7c4a2d, roughness: 0.72 });
      const planterMat = new THREE.MeshStandardMaterial({ color: 0xcbd2d9, roughness: 0.84 });
      const planterRimMat = new THREE.MeshStandardMaterial({ color: 0x9aa5b1, roughness: 0.78 });
      const stopGlassMat = new THREE.MeshStandardMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.36, roughness: 0.16, metalness: 0.1 });
      const benchMat = new THREE.MeshStandardMaterial({ color: 0xb46927, roughness: 0.70 });
      const tlHousingMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55 });
      const corniceMat = new THREE.MeshStandardMaterial({ color: 0xd9d4c9, roughness: 0.82 });
      const darkStoneMat = new THREE.MeshStandardMaterial({ color: 0x333c4a, roughness: 0.76 });
      const signBoxMat = new THREE.MeshStandardMaterial({ color: 0x161c26, metalness: 0.58, roughness: 0.38 });
      const balcSlabMat = new THREE.MeshStandardMaterial({ color: 0xe3dfd6, roughness: 0.82 });
      const balcGlassMat = new THREE.MeshStandardMaterial({ color: 0x5b8fb9, transparent: true, opacity: 0.42, roughness: 0.15, metalness: 0.25 });
      const acBodyMat = new THREE.MeshStandardMaterial({ color: 0xe2e5ea, roughness: 0.58 });
      const acFanMat = new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.85 });
      const roofUnitMat = new THREE.MeshStandardMaterial({ color: 0x9aa3b0, roughness: 0.82 });
      const solarGlassMat = new THREE.MeshStandardMaterial({ color: 0x1d3557, metalness: 0.45, roughness: 0.22 });
      const trashBinMat = new THREE.MeshStandardMaterial({ color: 0x1f5f46, roughness: 0.65, metalness: 0.22 });
      const woodFrameMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.78 });
      const signBackMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.6, roughness: 0.42 });

      // Dynamic day/night shared storefront, upper-window & lamp materials
      this.shopWinMats = [
        new THREE.MeshBasicMaterial({ map: tf.getStorefrontTexture(0, 'sunny') }),
        new THREE.MeshBasicMaterial({ map: tf.getStorefrontTexture(1, 'sunny') })
      ];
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

      // Traffic sign & menu board shared materials
      const trafficSignKinds = ['limit50', 'pedestrian', 'nopark'];
      const trafficSignMats = trafficSignKinds.map(k => new THREE.MeshBasicMaterial({
        map: tf.getTrafficSignTexture(k),
        transparent: true,
        alphaTest: 0.2
      }));
      const busStopSignMat = new THREE.MeshBasicMaterial({ map: tf.getTrafficSignTexture('busstop') });
      const menuBoardMats = [0, 1, 2].map(v => new THREE.MeshStandardMaterial({
        map: tf.getMenuBoardTexture(v),
        roughness: 0.78
      }));

      // Shared geometries (cached to keep draw calls & VRAM ultra-lightweight at 60 FPS)
      const facadeGeos = new Map();
      const getFacadeGeo = (floors) => {
        if (facadeGeos.has(floors)) return facadeGeos.get(floors);
        const geo = new THREE.PlaneGeometry(15.6, floors * 3.0);
        const uv = geo.attributes.uv;
        for (let k = 0; k < uv.count; k++) {
          uv.setY(k, uv.getY(k) * (floors / 2));
        }
        facadeGeos.set(floors, geo);
        return geo;
      };
      const shopWinGeo = new THREE.PlaneGeometry(14.8, 3.65);
      const pilasterGeo = new THREE.BoxGeometry(0.42, 4.35, 1.05);
      const signBoxGeo = new THREE.BoxGeometry(0.34, 2.08, 14.35);
      const signGeo = new THREE.PlaneGeometry(14.0, 1.92);
      const awningGeo = new THREE.BoxGeometry(15.8, 0.16, 2.15);
      const awningValanceGeo = new THREE.BoxGeometry(15.82, 0.34, 0.08);

      // Balcony & A/C unit shared geometries
      const balcSlabGeo = new THREE.BoxGeometry(1.06, 0.16, 4.15);
      const balcGlassGeo = new THREE.BoxGeometry(0.06, 0.88, 3.96);
      const balcTopRailGeo = new THREE.BoxGeometry(0.10, 0.07, 4.16);
      const balcSideRailGeo = new THREE.BoxGeometry(1.04, 0.07, 0.07);
      const balcPostGeo = new THREE.BoxGeometry(0.08, 0.94, 0.08);
      const acBoxGeo = new THREE.BoxGeometry(0.36, 0.54, 0.78);
      const acFanGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.04, 10);
      const roofPentGeo = new THREE.BoxGeometry(4.2, 1.9, 5.0);
      const solarTankGeo = new THREE.CylinderGeometry(0.28, 0.28, 1.5, 8);
      const solarPanelGeo = new THREE.BoxGeometry(1.3, 0.08, 1.6);

      // Street furniture shared geometries
      const bolGeo = new THREE.CylinderGeometry(0.10, 0.125, 0.74, 8);
      const bolCapGeo = new THREE.SphereGeometry(0.105, 8, 6);
      const reflGeo = new THREE.CylinderGeometry(0.112, 0.112, 0.10, 8);
      const poleBaseGeo = new THREE.CylinderGeometry(0.20, 0.26, 0.65, 8);
      const poleGeo = new THREE.CylinderGeometry(0.085, 0.14, 7.2, 8);
      const armGeo = new THREE.BoxGeometry(2.35, 0.11, 0.11);
      const lampHeadGeo = new THREE.BoxGeometry(0.86, 0.12, 0.34);
      const lampLensGeo = new THREE.PlaneGeometry(0.68, 0.24);
      const tableGeo = new THREE.CylinderGeometry(0.64, 0.64, 0.07, 12);
      const tableBaseGeo = new THREE.CylinderGeometry(0.32, 0.36, 0.05, 10);
      const legGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.82, 8);
      const chairSeatGeo = new THREE.BoxGeometry(0.42, 0.06, 0.42);
      const chairBackGeo = new THREE.BoxGeometry(0.40, 0.44, 0.06);
      const chairLegGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.44, 6);
      const umbGeo = new THREE.ConeGeometry(1.48, 0.50, 8);
      const umbPoleGeo = new THREE.CylinderGeometry(0.04, 0.04, 2.28, 6);
      const menuPanelGeo = new THREE.BoxGeometry(0.62, 0.92, 0.05);
      const planterBaseGeo = new THREE.CylinderGeometry(0.88, 0.72, 0.56, 6);
      const planterRimGeo = new THREE.CylinderGeometry(0.95, 0.90, 0.11, 6);
      const soilGeo = new THREE.CylinderGeometry(0.80, 0.80, 0.06, 6);
      const trunkGeo = new THREE.CylinderGeometry(0.13, 0.21, 2.35, 7);
      const branchGeo = new THREE.CylinderGeometry(0.06, 0.10, 1.05, 6);
      const crownClusterGeo = new THREE.IcosahedronGeometry(1.0, 0);
      const binBodyGeo = new THREE.CylinderGeometry(0.24, 0.20, 0.82, 8);
      const binHoodGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.14, 8);
      const signPoleGeo = new THREE.CylinderGeometry(0.045, 0.052, 2.95, 6);
      const signCircleGeo = new THREE.CircleGeometry(0.44, 16);
      const signSquareGeo = new THREE.PlaneGeometry(0.82, 0.82);
      const signCircleBackGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.03, 14);
      const signSquareBackGeo = new THREE.BoxGeometry(0.84, 0.84, 0.03);

      // Shared venue materials cache (procedural architectural wall textures + crisp striped awnings + 3D lightbox signs)
      const wallMats = new Map();
      const awningMats = new Map();
      const signMats = new Map();
      VENUES.forEach((v, vIdx) => {
        wallMats.set(v.name, new THREE.MeshStandardMaterial({
          color: this._stylizeWallColor(v.wall),
          map: tf.getBuildingWallTexture(vIdx % 3),
          roughness: 0.88,
          envMapIntensity: 0.20
        }));
        awningMats.set(v.name, new THREE.MeshStandardMaterial({
          map: tf.getAwningTexture(v.awning),
          roughness: 0.72,
          envMapIntensity: 0.22
        }));
        signMats.set(v.name, new THREE.MeshBasicMaterial({ map: tf.getSignTexture(v) }));
      });

      // Shared stylized low-poly sidewalk NPC geometries & palettes (sculpted summer pedestrians)
      const npcSkinTones = [0xf0bf9a, 0xe4b088, 0xd89e77, 0xf4ccb0];
      const npcBikiniColors = [0xe11d48, 0x06b6d4, 0xf97316, 0xeab308, 0xa855f7, 0x10b981, 0xec4899];
      const npcHairColors = [0x1c1411, 0x452210, 0xd49c48, 0x732810, 0x29150e];
      const npcSkinMats = npcSkinTones.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.48, envMapIntensity: 0.30 }));
      const npcBikiniMats = npcBikiniColors.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.38, metalness: 0.10, envMapIntensity: 0.40 }));
      const npcHairMats = npcHairColors.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.44, envMapIntensity: 0.38 }));
      const npcGlassMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.10, metalness: 0.85 });
      const npcBagMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.50, metalness: 0.25 });

      const npcHeadGeo = new THREE.SphereGeometry(0.116, 14, 12);
      npcHeadGeo.scale(0.90, 1.08, 0.94);
      const npcHairGeo = new THREE.SphereGeometry(0.125, 12, 12);
      npcHairGeo.scale(0.96, 1.06, 1.02);
      const npcHairBackGeo = new THREE.LatheGeometry(
        [[0.055, 0.0], [0.092, 0.10], [0.102, 0.24], [0.088, 0.34], [0.042, 0.38]].map(([r, y]) => new THREE.Vector2(r, y)), 10
      );
      const npcTorsoGeo = new THREE.LatheGeometry(
        [[0.098, 0.0], [0.082, 0.14], [0.098, 0.26], [0.118, 0.37], [0.092, 0.43], [0.044, 0.48]].map(([r, y]) => new THREE.Vector2(r, y)), 14
      );
      npcTorsoGeo.scale(1.06, 1.0, 0.80);
      const npcHipGeo = new THREE.LatheGeometry(
        [[0.126, 0.0], [0.148, 0.08], [0.132, 0.16], [0.102, 0.22]].map(([r, y]) => new THREE.Vector2(r, y)), 14
      );
      npcHipGeo.scale(1.06, 1.0, 0.84);
      const npcTopBandGeo = new THREE.CylinderGeometry(0.122, 0.112, 0.12, 12);
      npcTopBandGeo.scale(1.06, 1.0, 0.82);
      const npcBustGeo = new THREE.SphereGeometry(0.064, 10, 10);
      const npcLegGeo = new THREE.LatheGeometry(
        [[0.026, 0.0], [0.032, 0.18], [0.044, 0.34], [0.040, 0.44], [0.056, 0.64], [0.062, 0.78]].map(([r, y]) => new THREE.Vector2(r, y)), 10
      );
      const npcArmGeo = new THREE.CylinderGeometry(0.030, 0.022, 0.55, 10);
      const npcSunglassGeo = new THREE.BoxGeometry(0.15, 0.036, 0.028);
      const npcBagGeo = new THREE.BoxGeometry(0.06, 0.19, 0.22);

      const makeBikiniNpc = (seedIdx, side, localZ) => {
        const skinM = npcSkinMats[seedIdx % npcSkinMats.length];
        const bikiniM = npcBikiniMats[seedIdx % npcBikiniMats.length];
        const hairM = npcHairMats[seedIdx % npcHairMats.length];

        const root = new THREE.Group();
        const dir = (seedIdx % 2 === 0) ? 1 : -1; // walking along sidewalk
        root.position.set(side * (9.75 + (seedIdx % 3) * 0.36), 0.18, localZ);
        root.rotation.y = dir > 0 ? 0 : Math.PI;

        // Ground contact shadow right under pedestrian feet (moves cleanly with walking NPC!)
        const npcShadow = new THREE.Mesh(this.contactShadowGeo, this.contactShadowMat);
        npcShadow.rotation.x = -Math.PI / 2;
        npcShadow.scale.set(0.68, 0.68, 1);
        npcShadow.position.y = 0.012;
        root.add(npcShadow);

        // Sculpted tapered legs (pivoted at hip)
        const legLPiv = new THREE.Group();
        legLPiv.position.set(-0.070, 0.78, 0);
        const legL = new THREE.Mesh(npcLegGeo, skinM);
        legL.position.y = -0.78;
        legLPiv.add(legL);
        root.add(legLPiv);

        const legRPiv = new THREE.Group();
        legRPiv.position.set(0.070, 0.78, 0);
        const legR = new THREE.Mesh(npcLegGeo, skinM);
        legR.position.y = -0.78;
        legRPiv.add(legR);
        root.add(legRPiv);

        // Sculpted hips / summer mini-skirt or bikini bottom
        const hips = new THREE.Mesh(npcHipGeo, bikiniM);
        hips.position.y = 0.74;
        root.add(hips);

        // Sculpted hourglass waist & torso + stylish summer top
        const torso = new THREE.Mesh(npcTorsoGeo, skinM);
        torso.position.y = 0.92;
        root.add(torso);

        const topBand = new THREE.Mesh(npcTopBandGeo, bikiniM);
        topBand.position.y = 1.24;
        root.add(topBand);

        [-0.056, 0.056].forEach(bx => {
          const cup = new THREE.Mesh(npcBustGeo, bikiniM);
          cup.position.set(bx, 1.24, 0.074);
          root.add(cup);
        });

        // Graceful tapered arms + chic handbag on left arm
        const armLPiv = new THREE.Group();
        armLPiv.position.set(-0.155, 1.32, 0);
        const armL = new THREE.Mesh(npcArmGeo, skinM);
        armL.position.y = -0.26;
        armLPiv.add(armL);
        if (seedIdx % 2 === 0) {
          const bag = new THREE.Mesh(npcBagGeo, npcBagMat);
          bag.position.set(-0.04, -0.52, 0.02);
          armLPiv.add(bag);
        }
        root.add(armLPiv);

        const armRPiv = new THREE.Group();
        armRPiv.position.set(0.155, 1.32, 0);
        const armR = new THREE.Mesh(npcArmGeo, skinM);
        armR.position.y = -0.26;
        armRPiv.add(armR);
        root.add(armRPiv);

        // Sculpted head, flowing layered long hair & summer sunglasses
        const headGroup = new THREE.Group();
        headGroup.position.y = 1.49;
        headGroup.add(new THREE.Mesh(npcHeadGeo, skinM));
        const hairTop = new THREE.Mesh(npcHairGeo, hairM);
        hairTop.position.set(0, 0.024, -0.020);
        headGroup.add(hairTop);
        const hairBack = new THREE.Mesh(npcHairBackGeo, hairM);
        hairBack.position.set(0, -0.30, -0.065);
        headGroup.add(hairBack);
        const shades = new THREE.Mesh(npcSunglassGeo, npcGlassMat);
        shades.position.set(0, 0.014, 0.102);
        headGroup.add(shades);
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

      // Helper: Add a 3D protruding apartment balcony with glass panel & anthracite railing
      const addBalcony = (parent, facadeX, side, y, z) => {
        const bg = new THREE.Group();
        bg.position.set(facadeX - side * 0.52, y, z);
        bg.add(new THREE.Mesh(balcSlabGeo, balcSlabMat));

        const frontX = -side * 0.48;
        const glass = new THREE.Mesh(balcGlassGeo, balcGlassMat);
        glass.position.set(frontX, 0.50, 0);
        bg.add(glass);

        const topRail = new THREE.Mesh(balcTopRailGeo, poleMat);
        topRail.position.set(frontX, 0.96, 0);
        bg.add(topRail);

        [-2.02, 2.02].forEach(sz => {
          const sRail = new THREE.Mesh(balcSideRailGeo, poleMat);
          sRail.position.set(0, 0.96, sz);
          bg.add(sRail);
          const post = new THREE.Mesh(balcPostGeo, poleMat);
          post.position.set(frontX, 0.50, sz);
          bg.add(post);
        });
        parent.add(bg);
      };

      // Helper: Add a compact exterior A/C outdoor condenser unit (klima dış ünitesi)
      const addAcUnit = (parent, facadeX, side, y, z) => {
        const ac = new THREE.Mesh(acBoxGeo, acBodyMat);
        ac.position.set(facadeX - side * 0.19, y, z);
        parent.add(ac);
        const fan = new THREE.Mesh(acFanGeo, acFanMat);
        fan.rotation.z = Math.PI / 2;
        fan.position.set(facadeX - side * 0.37, y, z - 0.12);
        parent.add(fan);
      };

      // Helper: Add a multi-cluster faceted Art-of-Rally low-poly boulevard tree in a hexagonal planter
      const addLowPolyTree = (parent, x, z, seed) => {
        this._addContactShadow(parent, x, z, 3.25, 3.25);
        const tg = new THREE.Group();
        tg.position.set(x, 0.18, z);

        const planter = new THREE.Mesh(planterBaseGeo, planterMat);
        planter.position.y = 0.28;
        tg.add(planter);
        const rim = new THREE.Mesh(planterRimGeo, planterRimMat);
        rim.position.y = 0.57;
        tg.add(rim);
        const soil = new THREE.Mesh(soilGeo, soilMat);
        soil.position.y = 0.56;
        tg.add(soil);

        const trunk = new THREE.Mesh(trunkGeo, trunkMat);
        trunk.position.y = 1.65;
        tg.add(trunk);

        // Forked upper branch
        const branch = new THREE.Mesh(branchGeo, trunkMat);
        branch.position.set((seed % 2 === 0 ? 0.22 : -0.22), 2.45, 0.10);
        branch.rotation.z = (seed % 2 === 0 ? -0.45 : 0.45);
        tg.add(branch);

        // 4 overlapping faceted foliage clusters in complementary sunlit greens
        const mainLeafMat = leafMats[seed % leafMats.length];
        const accentLeafMat = leafMats[(seed + 1) % leafMats.length];
        const puffs = [
          { x: 0.0,   y: 3.55, z: 0.0,   sx: 1.38, sy: 1.22, sz: 1.32, mat: mainLeafMat },
          { x: 0.72,  y: 3.15, z: 0.48,  sx: 0.94, sy: 0.82, sz: 0.92, mat: accentLeafMat },
          { x: -0.68, y: 3.22, z: -0.42, sx: 0.96, sy: 0.86, sz: 0.90, mat: mainLeafMat },
          { x: 0.12,  y: 4.32, z: -0.14, sx: 0.88, sy: 0.78, sz: 0.86, mat: accentLeafMat }
        ];
        for (let p = 0; p < puffs.length; p++) {
          const sp = puffs[p];
          const m = new THREE.Mesh(crownClusterGeo, sp.mat);
          m.position.set(sp.x, sp.y, sp.z);
          m.scale.set(sp.sx, sp.sy, sp.sz);
          m.rotation.set(seed * 0.7 + p, seed * 0.4 + p * 1.1, p * 0.3);
          tg.add(m);
        }
        parent.add(tg);
      };

      const redM = new THREE.MeshBasicMaterial({ color: 0x450a0a });
      const amberM = new THREE.MeshBasicMaterial({ color: 0x451a03 });
      const grnM = new THREE.MeshBasicMaterial({ color: 0x22c55e });
      this.trafficLightBulbs.push({ redM, grnM });

      let npcSeed = 0;
      for (let i = 0; i < 14; i++) {
        const chunk = new THREE.Group();
        chunk.position.z = 10 - i * 24;

        [-1, 1].forEach((side, sIdx) => {
          const vIdx = (i * 2 + sIdx) % VENUES.length;
          const v = VENUES[vIdx];
          const bWidth = 10.2;
          const bHeight = 11.5 + ((i * 3 + sIdx * 5) % 9);
          const bDepth = (i + sIdx) % 3 === 0 ? 17.6 : 18.4;
          const depthSetback = ((i + sIdx) % 2 === 0) ? 0.0 : 0.42;
          const facadeX = side * (14.5 + depthSetback);
          const bx = facadeX + side * (bWidth / 2);
          const faceRotY = (side === -1) ? Math.PI / 2 : -Math.PI / 2;

          // 1. Main architectural building volume (textured stucco / travertine / brick)
          const bMesh = new THREE.Mesh(new THREE.BoxGeometry(bWidth, bHeight, bDepth), wallMats.get(v.name));
          bMesh.position.set(bx, bHeight / 2, 0);
          chunk.add(bMesh);

          // 2. Rooftop parapet cornice lip + alternating rooftop mechanical penthouse / solar water heater
          const parapet = new THREE.Mesh(new THREE.BoxGeometry(bWidth + 0.52, 0.52, bDepth + 0.52), corniceMat);
          parapet.position.set(bx, bHeight + 0.22, 0);
          chunk.add(parapet);

          if ((i + sIdx) % 2 === 0) {
            const pent = new THREE.Mesh(roofPentGeo, roofUnitMat);
            pent.position.set(bx + side * 0.4, bHeight + 1.15, ((i % 3) - 1) * 3.0);
            chunk.add(pent);
          } else if ((i + sIdx) % 3 === 1) {
            // Iconic Turkish rooftop solar water heater (güneş enerjisi)
            const sx = bx - side * 1.4;
            const tank = new THREE.Mesh(solarTankGeo, silverPoleMat);
            tank.rotation.x = Math.PI / 2;
            tank.position.set(sx, bHeight + 1.35, -2.5);
            chunk.add(tank);
            const panel = new THREE.Mesh(solarPanelGeo, solarGlassMat);
            panel.position.set(sx - side * 0.55, bHeight + 0.92, -2.5);
            panel.rotation.z = side * 0.52;
            chunk.add(panel);
          }

          // 3. Ground-floor dark-stone commercial pilasters & upper residential belt-course molding
          [-1, 1].forEach(ez => {
            const pil = new THREE.Mesh(pilasterGeo, darkStoneMat);
            pil.position.set(facadeX - side * 0.14, 2.18, ez * (bDepth / 2 - 0.52));
            chunk.add(pil);
          });
          const beltCourse = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.28, bDepth + 0.34), corniceMat);
          beltCourse.position.set(facadeX - side * 0.16, 6.36, 0);
          chunk.add(beltCourse);

          // 4. Detailed recessed retail storefront vitrin (glass bays + central entrance door + interior depth)
          const shopWin = new THREE.Mesh(shopWinGeo, this.shopWinMats[(i + sIdx) & 1]);
          shopWin.position.set(facadeX - side * 0.05, 2.02, 0);
          shopWin.rotation.y = faceRotY;
          chunk.add(shopWin);

          // 5. Striped sloped cafe/shop awning + trimmed front valance
          const awningMat = awningMats.get(v.name);
          const awning = new THREE.Mesh(awningGeo, awningMat);
          awning.position.set(facadeX - side * 1.02, 4.08, 0);
          awning.rotation.order = 'YXZ';
          awning.rotation.y = faceRotY;
          awning.rotation.x = 0.28;
          chunk.add(awning);
          const valance = new THREE.Mesh(awningValanceGeo, awningMat);
          valance.position.set(facadeX - side * 2.04, 3.68, 0);
          valance.rotation.y = faceRotY;
          chunk.add(valance);

          // 6. 3D Protruding Illuminated Sign Lightbox (preserves all 17 Aksaray venue names!)
          const signBox = new THREE.Mesh(signBoxGeo, signBoxMat);
          signBox.position.set(facadeX - side * 0.17, 5.26, 0);
          chunk.add(signBox);
          const signMesh = new THREE.Mesh(signGeo, signMats.get(v.name));
          signMesh.position.set(facadeX - side * 0.35, 5.26, 0);
          signMesh.rotation.y = faceRotY;
          chunk.add(signMesh);

          // 7. Upper-floor architectural PVC window plane
          const upperFloors = Math.max(1, Math.floor((bHeight - 6.2) / 3.0));
          const facadeWin = new THREE.Mesh(getFacadeGeo(upperFloors), this.facadeWinMats[(i + sIdx) & 1]);
          facadeWin.position.set(facadeX - side * 0.05, 6.52 + upperFloors * 1.5, 0);
          facadeWin.rotation.y = faceRotY;
          chunk.add(facadeWin);

          // 8. Protruding 3D Upper-Floor Balconies + Exterior A/C Outdoor Units (Klima Dış Ünitesi)
          if (upperFloors >= 2) {
            const balcZ = ((i + sIdx) % 2 === 0) ? -3.8 : 3.8;
            addBalcony(chunk, facadeX, side, 6.62, balcZ);
            addAcUnit(chunk, facadeX, side, 7.25, -balcZ + 1.8);
            if (upperFloors >= 3) {
              addBalcony(chunk, facadeX, side, 9.62, -balcZ);
              if ((i + sIdx) % 2 === 1) addAcUnit(chunk, facadeX, side, 10.25, balcZ - 1.7);
            }
          } else {
            addAcUnit(chunk, facadeX, side, 7.15, 4.4);
          }

          // 9. Outdoor cafe bistro set (table + 2 low-poly chairs + striped umbrella + wooden A-frame menu board)
          if ((i + sIdx) % 2 === 0) {
            const tx = side * 12.85;
            const tz = 2.6;
            this._addContactShadow(chunk, tx, tz, 2.85, 2.85);
            const tBase = new THREE.Mesh(tableBaseGeo, poleMat);
            tBase.position.set(tx, 0.21, tz);
            chunk.add(tBase);
            const leg = new THREE.Mesh(legGeo, poleMat);
            leg.position.set(tx, 0.60, tz);
            chunk.add(leg);
            const table = new THREE.Mesh(tableGeo, tableTopMat);
            table.position.set(tx, 1.00, tz);
            chunk.add(table);
            const umbPole = new THREE.Mesh(umbPoleGeo, poleMat);
            umbPole.position.set(tx, 1.38, tz);
            chunk.add(umbPole);
            const umb = new THREE.Mesh(umbGeo, awningMat);
            umb.position.set(tx, 2.52, tz);
            chunk.add(umb);

            // 2 low-poly bistro chairs flanking table
            [-0.92, 0.92].forEach(cdz => {
              const ch = new THREE.Group();
              ch.position.set(tx, 0.18, tz + cdz);
              ch.rotation.y = cdz < 0 ? 0 : Math.PI;
              const seat = new THREE.Mesh(chairSeatGeo, chairMat);
              seat.position.y = 0.46;
              ch.add(seat);
              const back = new THREE.Mesh(chairBackGeo, chairMat);
              back.position.set(0, 0.70, -0.18);
              ch.add(back);
              [[-0.16, -0.16], [0.16, -0.16], [-0.16, 0.16], [0.16, 0.16]].forEach(([lx, lz]) => {
                const cl = new THREE.Mesh(chairLegGeo, poleMat);
                cl.position.set(lx, 0.22, lz);
                ch.add(cl);
              });
              chunk.add(ch);
            });

            // Wooden A-frame sidewalk menu board near shop entrance (facing approaching player)
            const mbX = side * 13.55;
            const mbZ = -3.8;
            this._addContactShadow(chunk, mbX, mbZ, 0.95, 0.85);
            const mbG = new THREE.Group();
            mbG.position.set(mbX, 0.18, mbZ);
            mbG.rotation.y = -side * 0.28;
            const pFront = new THREE.Mesh(menuPanelGeo, menuBoardMats[(i + sIdx) % 3]);
            pFront.position.set(0, 0.44, 0.15);
            pFront.rotation.x = -0.22;
            mbG.add(pFront);
            const pBack = new THREE.Mesh(menuPanelGeo, woodFrameMat);
            pBack.position.set(0, 0.44, -0.15);
            pBack.rotation.x = 0.22;
            mbG.add(pBack);
            chunk.add(mbG);
          }

          // 10. Detailed cast-iron sidewalk bollards with dome caps & reflective collars + contact shadows
          for (let dz = -8; dz <= 8; dz += 8) {
            this._addContactShadow(chunk, side * 8.55, dz, 0.56, 0.56);
            const bol = new THREE.Mesh(bolGeo, poleMat);
            bol.position.set(side * 8.55, 0.52, dz);
            chunk.add(bol);
            const cap = new THREE.Mesh(bolCapGeo, poleMat);
            cap.position.set(side * 8.55, 0.89, dz);
            chunk.add(cap);
            const refl = new THREE.Mesh(reflGeo, side === 1 ? this.reflectorRedMat : this.reflectorWhiteMat);
            refl.position.set(side * 8.55, 0.74, dz);
            chunk.add(refl);
          }

          // 11. Modern curved boulevard street lamp (cast base + angled cantilever arm + LED head + night halo)
          const lampX = side * 9.0;
          this._addContactShadow(chunk, lampX, -5, 1.05, 1.05);
          const pBase = new THREE.Mesh(poleBaseGeo, poleMat);
          pBase.position.set(lampX, 0.48, -5);
          chunk.add(pBase);
          const pole = new THREE.Mesh(poleGeo, poleMat);
          pole.position.set(lampX, 4.15, -5);
          chunk.add(pole);
          const arm = new THREE.Mesh(armGeo, poleMat);
          arm.position.set(lampX - side * 1.05, 7.82, -5);
          arm.rotation.z = -side * 0.18;
          chunk.add(arm);
          const head = new THREE.Mesh(lampHeadGeo, poleMat);
          head.position.set(lampX - side * 2.15, 7.98, -5);
          chunk.add(head);
          const lens = new THREE.Mesh(lampLensGeo, this.lampBulbMat);
          lens.rotation.x = Math.PI / 2;
          lens.position.set(lampX - side * 2.15, 7.91, -5);
          chunk.add(lens);

          const halo = new THREE.Sprite(this.lampHaloMat);
          halo.position.set(lampX - side * 2.15, 7.72, -5);
          halo.scale.set(5.4, 5.4, 1);
          chunk.add(halo);
          this.lampHalos.push(halo);

          // 12. Multi-cluster faceted Art-of-Rally low-poly boulevard trees
          if (i % 2 === 1) {
            addLowPolyTree(chunk, side * 11.35, 6.2, i * 3 + sIdx);
          }

          // 13. Municipal trash bin (çöp kovası) along alternating blocks
          if ((i + sIdx) % 2 === 1) {
            const bxBin = side * 8.88;
            const bzBin = 2.0;
            this._addContactShadow(chunk, bxBin, bzBin, 0.72, 0.72);
            const bin = new THREE.Mesh(binBodyGeo, trashBinMat);
            bin.position.set(bxBin, 0.59, bzBin);
            chunk.add(bin);
            const hood = new THREE.Mesh(binHoodGeo, poleMat);
            hood.position.set(bxBin, 1.08, bzBin);
            chunk.add(hood);
          }

          // 14. Turkish Road Traffic Signs (50 / YAYA GEÇİDİ / PARK YASAK) facing player traffic
          if ((i + sIdx) % 3 === 0) {
            const sx = side * 8.68;
            const sz = -10.0;
            const kindIdx = (i + sIdx) % trafficSignKinds.length;
            const isRound = (trafficSignKinds[kindIdx] !== 'pedestrian');
            this._addContactShadow(chunk, sx, sz, 0.55, 0.55);
            const sPole = new THREE.Mesh(signPoleGeo, silverPoleMat);
            sPole.position.set(sx, 1.65, sz);
            chunk.add(sPole);

            const backM = new THREE.Mesh(isRound ? signCircleBackGeo : signSquareBackGeo, signBackMat);
            if (isRound) backM.rotation.x = Math.PI / 2;
            backM.position.set(sx, 3.12, sz);
            chunk.add(backM);

            const faceM = new THREE.Mesh(isRound ? signCircleGeo : signSquareGeo, trafficSignMats[kindIdx]);
            faceM.position.set(sx, 3.12, sz + 0.025);
            chunk.add(faceM);
          }

          // 15. Sidewalk walking bikini NPC (placed cleanly along walkable strip)
          if ((i + sIdx) % 2 === 0 || i % 3 === 1) {
            const npc = makeBikiniNpc(npcSeed++, side, -4 + (npcSeed % 3) * 5.2);
            npc.chunk = chunk;
            chunk.add(npc.root);
            this.sidewalkNpcs.push(npc);
          }
        });

        // Detailed Modern Aksaray Bus Stop every 4 blocks (+ soft ground contact shadow + blue 'D DURAK' totem)
        if (i % 4 === 1) {
          this._addContactShadow(chunk, 11.45, -1, 2.9, 5.8);
          const stopG = new THREE.Group();
          stopG.position.set(11.45, 0.18, -1);

          // Sloped dark-metal cantilever canopy + twin rear columns
          const roof = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.12, 5.4), poleMat);
          roof.position.set(0, 2.72, 0);
          roof.rotation.z = -0.06;
          stopG.add(roof);
          [-2.2, 2.2].forEach(pz => {
            const col = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.68, 0.12), poleMat);
            col.position.set(0.95, 1.34, pz);
            stopG.add(col);
          });
          // Tinted glass back windbreak + side glass panel
          const glass = new THREE.Mesh(new THREE.BoxGeometry(0.07, 2.38, 4.5), stopGlassMat);
          glass.position.set(0.95, 1.32, 0);
          stopG.add(glass);
          const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.32, 0.07), stopGlassMat);
          sideGlass.position.set(0.12, 1.30, -2.25);
          stopG.add(sideGlass);
          // Wooden slatted bench
          const bench = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.10, 3.5), benchMat);
          bench.position.set(0.42, 0.54, 0.25);
          stopG.add(bench);
          [-1.3, 1.8].forEach(lz => {
            const bl = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.50, 0.08), poleMat);
            bl.position.set(0.42, 0.25, lz);
            stopG.add(bl);
          });
          // Blue 'D DURAK' roadside totem pole
          const totemPole = new THREE.Mesh(signPoleGeo, silverPoleMat);
          totemPole.position.set(-1.35, 1.48, 2.65);
          stopG.add(totemPole);
          const totemSign = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.68, 0.10), busStopSignMat);
          totemSign.position.set(-1.35, 2.96, 2.65);
          stopG.add(totemSign);

          chunk.add(stopG);
        }

        // Upgraded 3-Aspect Cantilevered Traffic Light every 5 blocks
        if (i % 5 === 2) {
          const tlX = 8.72;
          this._addContactShadow(chunk, tlX, 9, 0.85, 0.85);
          const tlPole = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.13, 5.8, 8), poleMat);
          tlPole.position.set(tlX, 2.9, 9);
          chunk.add(tlPole);
          const tlArm = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.12, 0.12), poleMat);
          tlArm.position.set(tlX - 0.82, 5.72, 9);
          chunk.add(tlArm);
          const box = new THREE.Mesh(new THREE.BoxGeometry(0.54, 1.56, 0.44), tlHousingMat);
          box.position.set(tlX - 1.55, 5.15, 9);
          chunk.add(box);
          const rBulb = new THREE.Mesh(new THREE.CircleGeometry(0.15, 12), redM);
          rBulb.position.set(tlX - 1.55, 5.62, 9.23);
          chunk.add(rBulb);
          const aBulb = new THREE.Mesh(new THREE.CircleGeometry(0.15, 12), amberM);
          aBulb.position.set(tlX - 1.55, 5.15, 9.23);
          chunk.add(aBulb);
          const gBulb = new THREE.Mesh(new THREE.CircleGeometry(0.15, 12), grnM);
          gBulb.position.set(tlX - 1.55, 4.68, 9.23);
          chunk.add(gBulb);
        }

        this.scene.add(chunk);
        this.cityChunks.push(chunk);
      }
    }

    _buildSkyline() {
      const skylineGroup = new THREE.Group();
      this.skylineMat = new THREE.MeshBasicMaterial({ color: 0x8ea9c4 });
      const beaconMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
      this.beaconMats.push(beaconMat);
      const beaconGeo = new THREE.SphereGeometry(0.75, 8, 8);
      const antennaGeo = new THREE.CylinderGeometry(0.18, 0.35, 9, 5);

      for (let i = 0; i < 16; i++) {
        const h = 38 + ((i * 29) % 58);
        const w = 12 + ((i * 7) % 14);
        const sx = -140 + i * 19;
        const sz = -295 - ((i * 13) % 40);
        const sk = new THREE.Mesh(new THREE.BoxGeometry(w, h, 14), this.skylineMat);
        sk.position.set(sx, h / 2, sz);
        skylineGroup.add(sk);

        // Stepped modern tower crown setback
        if (i % 2 === 0) {
          const capH = 7 + (i % 4) * 3;
          const cap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.64, capH, 10), this.skylineMat);
          cap.position.set(sx, h + capH / 2, sz);
          skylineGroup.add(cap);
          if (h > 58) {
            const ant = new THREE.Mesh(antennaGeo, this.skylineMat);
            ant.position.set(sx, h + capH + 4.5, sz);
            skylineGroup.add(ant);
            const b = new THREE.Mesh(beaconGeo, beaconMat);
            b.position.set(sx, h + capH + 9.2, sz);
            skylineGroup.add(b);
          }
        } else if (h > 64) {
          const b = new THREE.Mesh(beaconGeo, beaconMat);
          b.position.set(sx, h + 1.2, sz);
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

      // Swap cached storefront, upper-building window textures & 360° gradient sky dome cleanly for the selected weather
      for (let v = 0; v < this.shopWinMats.length; v++) {
        this.shopWinMats[v].map = this.texFactory.getStorefrontTexture(v, mode);
        this.shopWinMats[v].needsUpdate = true;
      }
      for (let v = 0; v < this.facadeWinMats.length; v++) {
        this.facadeWinMats[v].map = this.texFactory.getFacadeWindowTexture(v, mode);
        this.facadeWinMats[v].needsUpdate = true;
      }
      if (this.skyDomeMat) {
        this.skyDomeMat.map = this.texFactory.getSkyDomeTexture(mode);
        this.skyDomeMat.needsUpdate = true;
      }

      if (mode === 'sunny') {
        this.scene.background.setHex(0x6fb7e8);
        this.scene.fog.color.setHex(0xd2e5f3); // Crisp daylight horizon haze blending into sky dome
        this.scene.fog.density = 0.0041;
        if (envMaps && envMaps.day) this.scene.environment = envMaps.day;
        this.hemiLight.color.setHex(0xbbe1ff);
        this.hemiLight.groundColor.setHex(0x4b423a);
        this.hemiLight.intensity = 0.88;
        this.sunLight.color.setHex(0xfff1d4);
        this.sunLight.intensity = 1.28;
        this.roadMat.roughness = 0.86;
        this.roadMat.envMapIntensity = 0.18;
        this.contactShadowMat.opacity = 0.56;
        this.cloudMat.color.setHex(0xfffaf2);
        this.cloudMat.opacity = 0.92;
        if (this.skylineMat) this.skylineMat.color.setHex(0x8ea9c4);
        this.lampHaloMat.opacity = 0.0;
        this.lampBulbMat.color.setHex(0xe2e8f0);
        if (playerCar) playerCar.setLighting(0.88, 0.0);
      } else if (mode === 'snow') {
        this.scene.background.setHex(0xcbd5e1);
        this.scene.fog.color.setHex(0xd4dee8);
        this.scene.fog.density = 0.0074;
        if (envMaps && envMaps.day) this.scene.environment = envMaps.day;
        this.hemiLight.color.setHex(0xe2e8f0);
        this.hemiLight.groundColor.setHex(0x525e70);
        this.hemiLight.intensity = 0.90;
        this.sunLight.color.setHex(0xf1f5f9);
        this.sunLight.intensity = 0.72;
        this.roadMat.roughness = 0.45;
        this.roadMat.envMapIntensity = 0.28;
        this.contactShadowMat.opacity = 0.34;
        this.cloudMat.color.setHex(0xe2e8f0);
        this.cloudMat.opacity = 0.85;
        if (this.skylineMat) this.skylineMat.color.setHex(0xa3b3c4);
        this.lampHaloMat.opacity = 0.28;
        this.lampBulbMat.color.setHex(0xfef08a);
        if (playerCar) playerCar.setLighting(0.92, 0.08);
      } else if (mode === 'storm') {
        this.scene.background.setHex(0x131d30);
        this.scene.fog.color.setHex(0x1b283d);
        this.scene.fog.density = 0.0082;
        if (envMaps && envMaps.night) this.scene.environment = envMaps.night;
        this.hemiLight.color.setHex(0x64748b);
        this.hemiLight.groundColor.setHex(0x0f172a);
        this.hemiLight.intensity = 0.48;
        this.sunLight.color.setHex(0xcbd5e1);
        this.sunLight.intensity = 0.34;
        this.roadMat.roughness = 0.22;
        this.roadMat.envMapIntensity = 0.36;
        this.contactShadowMat.opacity = 0.36;
        this.cloudMat.color.setHex(0x334155);
        this.cloudMat.opacity = 0.88;
        if (this.skylineMat) this.skylineMat.color.setHex(0x18253a);
        this.lampHaloMat.opacity = 0.62;
        this.lampBulbMat.color.setHex(0xfef08a);
        if (playerCar) playerCar.setLighting(0.84, 0.14);
      } else if (mode === 'night') {
        this.scene.background.setHex(0x040814);
        this.scene.fog.color.setHex(0x090f20);
        this.scene.fog.density = 0.0062;
        if (envMaps && envMaps.night) this.scene.environment = envMaps.night;
        this.hemiLight.color.setHex(0x3b4d70);
        this.hemiLight.groundColor.setHex(0x0a0e18);
        this.hemiLight.intensity = 0.34;
        this.sunLight.color.setHex(0x93c5fd);
        this.sunLight.intensity = 0.20;
        this.roadMat.roughness = 0.36;
        this.roadMat.envMapIntensity = 0.22;
        this.contactShadowMat.opacity = 0.48;
        this.cloudMat.color.setHex(0x1e293b);
        this.cloudMat.opacity = 0.45;
        if (this.skylineMat) this.skylineMat.color.setHex(0x0d1629);
        this.lampHaloMat.opacity = 0.92;
        this.lampBulbMat.color.setHex(0xfffbeb);
        if (playerCar) playerCar.setLighting(0.80, 0.19);
      }
    }

    update(dt, nowSec, carX, moveZ, audio, isPlaying) {
      // Keep asphalt, bump grain, sidewalk karo tiles & curbs scrolling seamlessly in sync
      this.roadTex.offset.y += moveZ * 0.031;
      if (this.roadBumpTex) this.roadBumpTex.offset.y += moveZ * 0.062;
      this.sidewalkTex.offset.y += moveZ * 0.062;
      this.curbTex.offset.y += moveZ * 0.062;

      // Center 360° sky dome subtly on car lateral position & gently drift low-poly clouds
      if (this.skyDome) this.skyDome.position.x = carX;
      for (let i = 0; i < this.clouds.length; i++) {
        const cl = this.clouds[i];
        cl.group.position.x += cl.drift * dt;
        cl.group.position.z += moveZ * 0.12;
        if (cl.group.position.x > 165) cl.group.position.x = -165;
        if (cl.group.position.z > 75) cl.group.position.z -= 370;
      }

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

      // EDS Speed Radar Gantry: appears strictly once every 3 km (3000 m) during active play
      let edsPassed = null;
      const edsInterval = (CC.CONFIG && CC.CONFIG.EDS_INTERVAL_METERS) ? CC.CONFIG.EDS_INTERVAL_METERS : 3000;
      for (let i = 0; i < this.edsGantries.length; i++) {
        const eds = this.edsGantries[i];
        if (isPlaying) {
          const prevZ = eds.group.position.z;
          eds.group.position.z += moveZ;
          if (!eds.triggered && prevZ < -1.0 && eds.group.position.z >= -1.0) {
            eds.triggered = true;
            edsPassed = eds;
          }
          if (eds.group.position.z > 28) {
            eds.group.position.z -= edsInterval;
            eds.triggered = false;
            eds.flashTimer = 0;
          }
          if (eds.group.position.z < -edsInterval - 60) {
            eds.group.position.z = -edsInterval;
            eds.triggered = false;
          }
        }
        eds.group.visible = isPlaying && eds.group.position.z > -360 && eds.group.position.z < 36;
        if (eds.group.visible) {
          if (eds.flashTimer > 0) {
            eds.flashTimer = Math.max(0, eds.flashTimer - dt);
            eds.flashMat.color.setHex(eds.flashTimer > 0.08 ? 0xffffff : 0xef4444);
          } else {
            const irPulse = Math.floor(nowSec * 3) % 2 === 0;
            eds.flashMat.color.setHex(irPulse ? 0xff2222 : 0x7f1d1d);
          }
        }
      }

      const isGreen = Math.floor(nowSec / 6) % 2 === 0;
      if (this._lastTlGreen !== isGreen) {
        this._lastTlGreen = isGreen;
        for (let i = 0; i < this.trafficLightBulbs.length; i++) {
          const tl = this.trafficLightBulbs[i];
          tl.redM.color.setHex(isGreen ? 0x450a0a : 0xff2222);
          tl.grnM.color.setHex(isGreen ? 0x22c55e : 0x052e16);
        }
      }
      const beaconOn = Math.floor(nowSec * 2) % 2 === 0;
      if (this._lastBeaconOn !== beaconOn) {
        this._lastBeaconOn = beaconOn;
        for (let i = 0; i < this.beaconMats.length; i++) {
          this.beaconMats[i].color.setHex(beaconOn ? 0xff2222 : 0x450a0a);
        }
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

      return { edsPassed };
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
