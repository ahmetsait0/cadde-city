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
      this.cityRoadEdges = [];
      this.highwayPoleChunks = [];
      this.highwayGantries = [];

      // 1M+ Aksaray Exit / E-90 Night Rain & Hasan Dağı Transition State (Zero-GC!)
      this.highwayTarget = false;
      this.highwayActive = false;
      this.highwayMix = 0; // 0 = Aksaray City Center, 1 = E-90 / Tuz Gölü Night Highway
      this.highwayRainActive = false;
      this._hwSwappedEnv = false;
      this._hwScrollOffset = 0;
      this._cFromBg = new THREE.Color(0x6fb7e8);
      this._cFromFog = new THREE.Color(0xd2e5f3);
      this._cFromHemi = new THREE.Color(0xbbe1ff);
      this._cFromHemiG = new THREE.Color(0x4b423a);
      this._cFromSun = new THREE.Color(0xfff1d4);
      this._cFromCloud = new THREE.Color(0xfffaf2);
      this._cE90Bg = new THREE.Color(0x030816);
      this._cE90Fog = new THREE.Color(0x0a1428);
      this._cE90Hemi = new THREE.Color(0x3a5485);
      this._cE90HemiG = new THREE.Color(0x090f1d);
      this._cE90Sun = new THREE.Color(0x9ec5ff);
      this._cE90Cloud = new THREE.Color(0x162238);
      this._fromFogDens = 0.0041;
      this._fromHemiInt = 0.88;
      this._fromSunInt = 1.28;
      this._fromRoadRough = 0.86;
      this._fromRoadEnv = 0.18;
      this._fromCloudOp = 0.92;
      this._lastEnvMaps = null;
      this._lastPlayerCar = null;
      this._lastTraffic = null;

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
      this._buildHasanDagi();
      this._buildHighwayEnvironment();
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
      this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(560, 24, 14), this.skyDomeMat);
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
      this.roadTex.repeat.y = 13.75; // Scaled 1.25x for 450m horizon road (preserves exact line spacing)
      this.roadBumpTex = tf.getAsphaltBumpTexture();
      this.roadBumpTex.repeat.y = 27.5;
      this.sidewalkTex = tf.makeSidewalkTexture();
      this.sidewalkTex.repeat.y = 27.5;
      this.curbTex = tf.makeCurbTexture();
      this.curbTex.repeat.y = 30;

      this.roadMat = new THREE.MeshStandardMaterial({
        map: this.roadTex,
        bumpMap: this.roadBumpTex,
        bumpScale: 0.035,
        roughness: 0.86,
        metalness: 0.05,
        envMapIntensity: 0.18
      });
      // Extended to z = -410 so traffic spawning behind deep fog emerges seamlessly on real asphalt
      const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(16, 450), this.roadMat);
      roadMesh.rotation.x = -Math.PI / 2;
      roadMesh.position.set(0, 0, -185);
      this.scene.add(roadMesh);

      const curbGeo = new THREE.BoxGeometry(0.45, 0.22, 450);
      const curbMat = new THREE.MeshStandardMaterial({ map: this.curbTex, roughness: 0.75, envMapIntensity: 0.25 });
      [-8.2, 8.2].forEach(x => {
        const curb = new THREE.Mesh(curbGeo, curbMat);
        curb.position.set(x, 0.11, -185);
        this.scene.add(curb);
        this.cityRoadEdges.push(curb);
      });

      const swMat = new THREE.MeshStandardMaterial({ map: this.sidewalkTex, roughness: 0.88, envMapIntensity: 0.2 });
      const swGeo = new THREE.BoxGeometry(8.2, 0.18, 450);
      [-12.5, 12.5].forEach(x => {
        const sw = new THREE.Mesh(swGeo, swMat);
        sw.position.set(x, 0.09, -185);
        this.scene.add(sw);
        this.cityRoadEdges.push(sw);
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
        // Keep the distant skyline towers that cross the asphalt corridor behind the deep fog spawn line
        const sz = Math.abs(sx) < 22 ? -415 - ((i * 7) % 18) : -295 - ((i * 13) % 40);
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
      this.skylineGroup = skylineGroup;
      this.scene.add(skylineGroup);
    }

    // ==================== 1M+ ICONIC TWIN-PEAK HASAN DAĞI SILHOUETTE (BÜYÜK + KÜÇÜK HASAN DAĞI) ====================
    _buildHasanDagi() {
      const grp = new THREE.Group();
      grp.position.set(0, 0, -455);
      grp.visible = false;

      // Sculpted low-poly volcanic stratovolcano matching the iconic twin-peak reference photo:
      // Left: Küçük Hasan Dağı (~76m) + curved saddle -> Center-Right: Büyük Hasan Dağı (~116m) with twin-crest summit!
      const W = 540, D = 210, segX = 68, segZ = 24;
      const geo = new THREE.PlaneGeometry(W, D, segX, segZ);
      geo.rotateX(-Math.PI / 2);

      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const cFog = new THREE.Color(0x0a1428);
      const cBase = new THREE.Color(0x132038);
      const cMid = new THREE.Color(0x203252);
      const cRidge = new THREE.Color(0x3a527a);
      const cSnow = new THREE.Color(0x9ab9df);
      const cMoonPeak = new THREE.Color(0xcce0f8);
      const tmp = new THREE.Color();

      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);

        // 1. Büyük Hasan Dağı (authentic wide-shouldered stratovolcano with iconic twin-crest crater crown!)
        const bx = (x - 24) / 138;
        const bz = (z + 4) / 86;
        const bd = Math.sqrt(bx * bx + bz * bz);
        let hMain = 96 * Math.exp(-Math.pow(bd, 1.38) * 1.42);

        // Twin-crest summit detail matching reference photo (left shoulder crown & sharper slightly taller right tooth)
        const dxL = (x - 4) / 28, dzL = (z + 2) / 22;
        const dxR = (x - 38) / 24, dzR = (z + 4) / 20;
        hMain += 15 * Math.exp(-(dxL * dxL + dzL * dzL));
        hMain += 20 * Math.exp(-(dxR * dxR + dzR * dzR));
        // Volcanic crater dip between the two summit crests
        const dxC = (x - 20) / 14, dzC = (z + 3) / 14;
        hMain -= 11.5 * Math.exp(-(dxC * dxC + dzC * dzC));

        // 2. Küçük Hasan Dağı (distinct left peak ~68% height + sweeping concave saddle!)
        const kx = (x + 124) / 86;
        const kz = (z - 10) / 68;
        const kd = Math.sqrt(kx * kx + kz * kz);
        const hSmall = 68 * Math.exp(-Math.pow(kd, 1.46) * 1.48);

        // 3. Sweeping wide Anatolian flanks & terraced front foothills
        const sx = (x - 135) / 145;
        const sz = (z - 16) / 76;
        const hFlankR = 38 * Math.exp(-(sx * sx + sz * sz) * 1.35);
        const lx = (x + 205) / 108;
        const lz = (z - 14) / 70;
        const hFlankL = 32 * Math.exp(-(lx * lx + lz * lz) * 1.35);
        const terrace = 14 * Math.exp(-Math.pow((z - 46) / 38, 2)) * Math.exp(-Math.pow((x + 12) / 215, 2));

        let h = Math.max(hMain, hSmall) + hFlankR * 0.44 + hFlankL * 0.42 + terrace * 0.55;

        // Radial volcanic erosion gullies & sharp low-poly ridge facets
        const angMain = Math.atan2(z + 4, x - 24);
        const angSmall = Math.atan2(z - 10, x + 124);
        const gully = (Math.sin(angMain * 11 + bd * 4.5) * 0.55 + Math.cos(angMain * 7 - bd * 3.0) * 0.45) * Math.min(1, bd * 1.4);
        const gullyS = Math.sin(angSmall * 8 + kd * 3.8) * Math.min(1, kd * 1.5);
        h += (gully * 5.0 + gullyS * 2.4) * Math.min(1, h / 26);

        // Taper smoothly to 0 along the outer perimeter edges so base melts cleanly into steppe horizon
        const edgeX = Math.max(0, 1 - Math.pow(Math.abs(x) / (W * 0.48), 4));
        const edgeZ = Math.max(0, 1 - Math.pow(Math.abs(z) / (D * 0.47), 3.2));
        h = Math.max(0, h * edgeX * edgeZ);
        pos.setY(i, h);

        // Height- & moonlight-shaded vertex colors (rich dark volcanic rock below, crisp moonlit snow on upper ridges!)
        const hn = Math.min(1, h / 108);
        const moonSide = Math.max(0, Math.min(1, 0.52 - (x - 10) / 260));
        if (hn < 0.16) {
          tmp.copy(cFog).lerp(cBase, hn / 0.16);
        } else if (hn < 0.54) {
          tmp.copy(cBase).lerp(cMid, (hn - 0.16) / 0.38);
        } else if (hn < 0.76) {
          tmp.copy(cMid).lerp(cRidge, (hn - 0.54) / 0.22);
        } else {
          const snowMix = Math.min(1, (hn - 0.76) / 0.22 + (gully > 0.18 ? 0.16 : 0) + moonSide * 0.12);
          tmp.copy(cRidge).lerp(cSnow, snowMix);
          if (hn > 0.88) tmp.lerp(cMoonPeak, (hn - 0.88) / 0.12 * 0.55);
        }
        if (hn > 0.32) {
          tmp.lerp(cMoonPeak, moonSide * hn * 0.10);
        }
        colors[i * 3] = tmp.r;
        colors[i * 3 + 1] = tmp.g;
        colors[i * 3 + 2] = tmp.b;
      }

      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();

      // fog: false so the towering twin-peak silhouette stays crisp against the moonlit night sky while base vertex colors match fog!
      this.hasanDagiMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        roughness: 0.92,
        metalness: 0.04,
        fog: false,
        emissive: new THREE.Color(0x0c172c),
        emissiveIntensity: 0.55
      });
      const mountainMesh = new THREE.Mesh(geo, this.hasanDagiMat);
      grp.add(mountainMesh);

      // Soft translucent mist veil hugging ONLY the lower foothills (leaves the majestic summit 100% crisp!)
      const mistCanvas = document.createElement('canvas');
      mistCanvas.width = 64; mistCanvas.height = 128;
      const mg = mistCanvas.getContext('2d');
      const mGrd = mg.createLinearGradient(0, 0, 0, 128);
      mGrd.addColorStop(0.0, 'rgba(10, 20, 40, 0)');
      mGrd.addColorStop(0.45, 'rgba(10, 20, 40, 0.35)');
      mGrd.addColorStop(0.80, 'rgba(10, 20, 40, 0.82)');
      mGrd.addColorStop(1.0, 'rgba(10, 20, 40, 0.96)');
      mg.fillStyle = mGrd;
      mg.fillRect(0, 0, 64, 128);
      const mistTex = new THREE.CanvasTexture(mistCanvas);
      const mistRibbon = new THREE.Mesh(
        new THREE.PlaneGeometry(560, 34),
        new THREE.MeshBasicMaterial({ map: mistTex, transparent: true, depthWrite: false, fog: false })
      );
      mistRibbon.position.set(0, 13, 86);
      grp.add(mistRibbon);

      // Subtle warm glowing village / Aksaray foothill lights nestled along the mountain base
      const vCount = 46;
      const vPos = new Float32Array(vCount * 3);
      for (let i = 0; i < vCount; i++) {
        // Cluster slightly into natural Central Anatolian village pockets along the base
        const cluster = (i % 4) * 95 - 145;
        vPos[i * 3] = cluster + ((i * 37) % 58) - 29;
        vPos[i * 3 + 1] = 2.6 + ((i * 19) % 10);
        vPos[i * 3 + 2] = 74 + ((i * 13) % 16);
      }
      const vGeo = new THREE.BufferGeometry();
      vGeo.setAttribute('position', new THREE.BufferAttribute(vPos, 3));
      const vLights = new THREE.Points(
        vGeo,
        new THREE.PointsMaterial({ color: 0xfde68a, size: 2.3, sizeAttenuation: true, transparent: true, opacity: 0.82, fog: false })
      );
      grp.add(vLights);

      this.hasanDagiGroup = grp;
      this.scene.add(grp);
    }

    // ==================== 1M+ E-90 / TUZ GÖLÜ HIGHWAY ENVIRONMENT POOL (ZERO EXTRA POINTLIGHTS!) ====================
    _buildHighwayEnvironment() {
      const tf = this.texFactory;
      const hw = new THREE.Group();
      hw.visible = false;

      // 1. Vast flat Tuz Gölü / Central Anatolian moonlit steppe plains flanking both sides of E-90
      this.steppeTex = tf.getSteppeGroundTexture();
      const steppeMat = new THREE.MeshStandardMaterial({
        map: this.steppeTex,
        roughness: 0.84,
        metalness: 0.08,
        envMapIntensity: 0.25
      });
      const steppeGeo = new THREE.PlaneGeometry(260, 480);
      [-138.4, 138.4].forEach(sx => {
        const plain = new THREE.Mesh(steppeGeo, steppeMat);
        plain.rotation.x = -Math.PI / 2;
        plain.position.set(sx, -0.02, -195);
        hw.add(plain);
      });

      // Gravel highway shoulders directly outside the asphalt lanes
      const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x1e2636, roughness: 0.90, metalness: 0.04 });
      const shoulderGeo = new THREE.PlaneGeometry(2.6, 450);
      [-9.3, 9.3].forEach(sx => {
        const sh = new THREE.Mesh(shoulderGeo, shoulderMat);
        sh.rotation.x = -Math.PI / 2;
        sh.position.set(sx, 0.006, -185);
        hw.add(sh);
      });

      // 2. Continuous brushed metallic E-90 W-beam guardrails on both shoulders
      const railMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.78, roughness: 0.32, envMapIntensity: 0.75 });
      const railBeamGeo = new THREE.BoxGeometry(0.14, 0.26, 450);
      [-8.35, 8.35].forEach(rx => {
        const beam = new THREE.Mesh(railBeamGeo, railMat);
        beam.position.set(rx, 0.66, -185);
        hw.add(beam);
      });

      // 3. InstancedMesh guardrail posts + red/white reflective roadside cat's-eyes (only 3 draw calls total!)
      const postCount = 112; // 56 per side, every 8m over 448m
      const postGeo = new THREE.BoxGeometry(0.10, 0.76, 0.10);
      const postMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.65, roughness: 0.45 });
      const postInst = new THREE.InstancedMesh(postGeo, postMat, postCount);

      const eyeGeo = new THREE.BoxGeometry(0.08, 0.14, 0.16);
      const redEyeMat = new THREE.MeshBasicMaterial({ color: 0xff2b2b, toneMapped: false });
      const whiteEyeMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, toneMapped: false });
      const redEyeInst = new THREE.InstancedMesh(eyeGeo, redEyeMat, postCount / 2);
      const whiteEyeInst = new THREE.InstancedMesh(eyeGeo, whiteEyeMat, postCount / 2);

      const dummy = new THREE.Object3D();
      let idxP = 0, idxR = 0, idxW = 0;
      for (let k = 0; k < postCount / 2; k++) {
        const pz = 24 - k * 8;
        // Left shoulder (oncoming side -> crisp white reflectors)
        dummy.position.set(-8.46, 0.38, pz);
        dummy.updateMatrix();
        postInst.setMatrixAt(idxP++, dummy.matrix);
        dummy.position.set(-8.26, 0.70, pz);
        dummy.updateMatrix();
        whiteEyeInst.setMatrixAt(idxW++, dummy.matrix);

        // Right shoulder (forward side -> bright red reflectors)
        dummy.position.set(8.46, 0.38, pz);
        dummy.updateMatrix();
        postInst.setMatrixAt(idxP++, dummy.matrix);
        dummy.position.set(8.26, 0.70, pz);
        dummy.updateMatrix();
        redEyeInst.setMatrixAt(idxR++, dummy.matrix);
      }
      postInst.instanceMatrix.needsUpdate = true;
      redEyeInst.instanceMatrix.needsUpdate = true;
      whiteEyeInst.instanceMatrix.needsUpdate = true;

      this.hwReflectorGroup = new THREE.Group();
      this.hwReflectorGroup.add(postInst, redEyeInst, whiteEyeInst);
      hw.add(this.hwReflectorGroup);

      // 4. Tall Highway Lighting Poles (emissive heads + static wet-shoulder glow decals — ZERO extra PointLights!)
      const hwPoleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.78, roughness: 0.32 });
      const hwBulbMat = new THREE.MeshBasicMaterial({ color: 0xffedd5, toneMapped: false });
      const hwHaloMat = new THREE.SpriteMaterial({
        map: tf.getLampHaloTexture(), color: 0xfde68a, transparent: true, opacity: 0.72,
        blending: THREE.AdditiveBlending, depthWrite: false
      });
      const hwGroundGlowMat = new THREE.MeshBasicMaterial({
        map: tf.getLampHaloTexture(), color: 0xfef3c7, transparent: true, opacity: 0.22,
        blending: THREE.AdditiveBlending, depthWrite: false
      });

      const tallPoleGeo = new THREE.CylinderGeometry(0.08, 0.14, 9.6, 6);
      const tallArmGeo = new THREE.BoxGeometry(2.4, 0.12, 0.14);
      const tallHeadGeo = new THREE.BoxGeometry(0.85, 0.14, 0.34);
      const tallLensGeo = new THREE.PlaneGeometry(0.72, 0.24);
      const groundGlowGeo = new THREE.PlaneGeometry(10.5, 11.5);

      for (let i = 0; i < 14; i++) {
        const pGrp = new THREE.Group();
        pGrp.position.z = 16 - i * 32;
        [-1, 1].forEach(side => {
          const px = side * 9.35;
          const pole = new THREE.Mesh(tallPoleGeo, hwPoleMat);
          pole.position.set(px, 4.8, 0);
          pGrp.add(pole);

          const arm = new THREE.Mesh(tallArmGeo, hwPoleMat);
          arm.position.set(px - side * 1.15, 9.45, 0);
          arm.rotation.z = -side * 0.12;
          pGrp.add(arm);

          const head = new THREE.Mesh(tallHeadGeo, hwPoleMat);
          head.position.set(px - side * 2.25, 9.58, 0);
          pGrp.add(head);

          const lens = new THREE.Mesh(tallLensGeo, hwBulbMat);
          lens.rotation.x = Math.PI / 2;
          lens.position.set(px - side * 2.25, 9.49, 0);
          pGrp.add(lens);

          const halo = new THREE.Sprite(hwHaloMat);
          halo.position.set(px - side * 2.25, 9.25, 0);
          halo.scale.set(6.2, 6.2, 1);
          pGrp.add(halo);

          // Static zero-cost wet shoulder light pool on asphalt
          const gPool = new THREE.Mesh(groundGlowGeo, hwGroundGlowMat);
          gPool.rotation.x = -Math.PI / 2;
          gPool.position.set(side * 6.4, 0.018, 0);
          pGrp.add(gPool);
        });
        hw.add(pGrp);
        this.highwayPoleChunks.push(pGrp);
      }

      // 5. 4 Periodic Overhead Turkish Highway Directional Gantries (cached procedural signs!)
      const gantryKinds = ['konya_ankara', 'hasan_dagi', 'tuz_golu', 'e90'];
      const gPillarGeo = new THREE.BoxGeometry(0.42, 7.6, 0.42);
      const gBeamGeo = new THREE.BoxGeometry(19.6, 0.42, 0.42);
      const gSubBeamGeo = new THREE.BoxGeometry(19.6, 0.16, 0.16);
      const gBackMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.3 });

      for (let i = 0; i < gantryKinds.length; i++) {
        const gg = new THREE.Group();
        [-9.5, 9.5].forEach(gx => {
          const pil = new THREE.Mesh(gPillarGeo, hwPoleMat);
          pil.position.set(gx, 3.8, 0);
          gg.add(pil);
        });
        const topBeam = new THREE.Mesh(gBeamGeo, hwPoleMat);
        topBeam.position.set(0, 7.35, 0);
        gg.add(topBeam);
        const lowBeam = new THREE.Mesh(gSubBeamGeo, hwPoleMat);
        lowBeam.position.set(0, 6.25, 0);
        gg.add(lowBeam);

        const signMat = new THREE.MeshBasicMaterial({ map: tf.getHighwayGantryTexture(gantryKinds[i]) });
        const board = new THREE.Mesh(new THREE.BoxGeometry(10.6, 2.55, 0.16), [
          gBackMat, gBackMat, gBackMat, gBackMat, signMat, gBackMat
        ]);
        board.position.set(0, 6.75, 0.28);
        gg.add(board);

        gg.position.z = -95 - i * 112;
        hw.add(gg);
        this.highwayGantries.push(gg);
      }

      this.highwayGroup = hw;
      this.scene.add(hw);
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
      this.rainMat = new THREE.LineBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.55 });
      this.rainLines = new THREE.LineSegments(this.rainGeo, this.rainMat);
      this.rainLines.visible = false;
      this.scene.add(this.rainLines);
    }

    // Trigger smooth 3.5s City -> E-90 / Tuz Gölü Night Rain + Hasan Dağı transition (or instant reset for new runs/tests)
    setHighwayPhase(active, instant = false, playerCar = null, envMaps = null, traffic = null) {
      if (playerCar) this._lastPlayerCar = playerCar;
      if (envMaps) this._lastEnvMaps = envMaps;
      if (traffic) this._lastTraffic = traffic;

      const want = !!active;
      if (want && !this.highwayTarget) {
        // Snapshot current atmosphere so the 3.5s lerp blends smoothly without any jarring jump!
        this._cFromBg.copy(this.scene.background);
        this._cFromFog.copy(this.scene.fog.color);
        this._fromFogDens = this.scene.fog.density;
        this._cFromHemi.copy(this.hemiLight.color);
        this._cFromHemiG.copy(this.hemiLight.groundColor);
        this._fromHemiInt = this.hemiLight.intensity;
        this._cFromSun.copy(this.sunLight.color);
        this._fromSunInt = this.sunLight.intensity;
        this._fromRoadRough = this.roadMat.roughness;
        this._fromRoadEnv = this.roadMat.envMapIntensity;
        this._cFromCloud.copy(this.cloudMat.color);
        this._fromCloudOp = this.cloudMat.opacity;
      }

      this.highwayTarget = want;
      if (instant) {
        this.highwayMix = want ? 1.0 : 0.0;
        this._applyHighwayMix(this.highwayMix);
        if (!want) {
          this.highwayActive = false;
          this.highwayRainActive = false;
          this._hwSwappedEnv = false;
          this.setWeather(this.weatherMode, this._lastPlayerCar, this._lastEnvMaps);
          if (this._lastTraffic) this._lastTraffic.setWeather(this.weatherMode);
        }
      }
    }

    _applyHighwayMix(mix) {
      const m = Math.max(0, Math.min(1, mix));
      const inHighway = m >= 0.42;
      this.highwayActive = m > 0.05;
      this.highwayRainActive = m >= 0.35;

      // Toggle city vs E-90 highway pools cleanly once past midpoint (zero overlap!)
      if (this.highwayGroup) this.highwayGroup.visible = inHighway;
      if (this.hasanDagiGroup) {
        this.hasanDagiGroup.visible = m > 0.12;
        // Majestic slow rise from horizon mist as we exit Aksaray!
        const riseT = Math.min(1, Math.max(0, (m - 0.12) / 0.88));
        this.hasanDagiGroup.position.y = (1 - riseT) * -28;
      }
      if (this.skylineGroup) this.skylineGroup.visible = !inHighway;
      for (let i = 0; i < this.cityRoadEdges.length; i++) this.cityRoadEdges[i].visible = !inHighway;
      for (let i = 0; i < this.crosswalks.length; i++) this.crosswalks[i].visible = !inHighway;
      for (let i = 0; i < this.cityChunks.length; i++) this.cityChunks[i].visible = !inHighway;

      if (m <= 0.001) return;

      // Smoothly interpolate sky, fog, moonlit lighting & wet asphalt specular reflections (Zero-GC!)
      this.scene.background.copy(this._cFromBg).lerp(this._cE90Bg, m);
      this.scene.fog.color.copy(this._cFromFog).lerp(this._cE90Fog, m);
      this.scene.fog.density = this._fromFogDens + (0.0053 - this._fromFogDens) * m;

      this.hemiLight.color.copy(this._cFromHemi).lerp(this._cE90Hemi, m);
      this.hemiLight.groundColor.copy(this._cFromHemiG).lerp(this._cE90HemiG, m);
      this.hemiLight.intensity = this._fromHemiInt + (0.42 - this._fromHemiInt) * m;

      this.sunLight.color.copy(this._cFromSun).lerp(this._cE90Sun, m);
      this.sunLight.intensity = this._fromSunInt + (0.28 - this._fromSunInt) * m;

      // Wet rain-slicked E-90 asphalt sheen
      this.roadMat.roughness = this._fromRoadRough + (0.24 - this._fromRoadRough) * m;
      this.roadMat.envMapIntensity = this._fromRoadEnv + (0.38 - this._fromRoadEnv) * m;
      this.cloudMat.color.copy(this._cFromCloud).lerp(this._cE90Cloud, m);
      this.cloudMat.opacity = this._fromCloudOp * (1 - m);
      for (let i = 0; i < this.clouds.length; i++) {
        this.clouds[i].group.visible = (m < 0.88);
      }

      // Gentle stylized night rain lines (lighter & sleeker than heavy thunderstorm)
      if (this.rainLines && this.rainMat) {
        const showRain = this.highwayRainActive || this.weatherMode === 'storm';
        this.rainLines.visible = showRain;
        if (this.highwayRainActive && this.weatherMode !== 'storm') {
          this.rainMat.opacity = 0.34 * Math.min(1, (m - 0.30) / 0.50);
        }
      }

      if (inHighway && !this._hwSwappedEnv) {
        this._hwSwappedEnv = true;
        if (this.skyDomeMat) {
          this.skyDomeMat.map = this.texFactory.getSkyDomeTexture('e90_night');
          this.skyDomeMat.needsUpdate = true;
        }
        if (this._lastEnvMaps && this._lastEnvMaps.night) {
          this.scene.environment = this._lastEnvMaps.night;
        }
        if (this._lastPlayerCar) {
          // Boost cockpit dash/LED/screen contrast + headlight road spread in E-90 night!
          this._lastPlayerCar.setLighting(0.76, 0.22);
        }
        if (this._lastTraffic) {
          this._lastTraffic.setWeather('night');
        }
      }
    }

    setWeather(mode, playerCar, envMaps) {
      this.weatherMode = mode;
      if (playerCar) this._lastPlayerCar = playerCar;
      if (envMaps) this._lastEnvMaps = envMaps;
      if (this.highwayMix >= 0.42) {
        // Keep E-90 night rain & Hasan Dağı atmosphere active while in 1M+ Highway phase
        this.snowPoints.visible = false;
        this.rainLines.visible = true;
        if (this.rainMat) this.rainMat.opacity = mode === 'storm' ? 0.55 : 0.34;
        return;
      }
      for (let i = 0; i < this.clouds.length; i++) this.clouds[i].group.visible = true;
      this.snowPoints.visible = (mode === 'snow');
      this.rainLines.visible = (mode === 'storm');
      if (this.rainMat) this.rainMat.opacity = 0.55;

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
      // Smooth 3.5-second City <-> E-90 Night Rain transition step
      if (this.highwayTarget && this.highwayMix < 1.0) {
        this.highwayMix = Math.min(1.0, this.highwayMix + dt / 3.5);
        this._applyHighwayMix(this.highwayMix);
      } else if (!this.highwayTarget && this.highwayMix > 0.0) {
        this.highwayMix = Math.max(0.0, this.highwayMix - dt / 2.5);
        this._applyHighwayMix(this.highwayMix);
        if (this.highwayMix <= 0.001) {
          this._hwSwappedEnv = false;
          this.setWeather(this.weatherMode, this._lastPlayerCar, this._lastEnvMaps);
          if (this._lastTraffic) this._lastTraffic.setWeather(this.weatherMode);
        }
      }

      // Keep asphalt, bump grain, sidewalk karo tiles, steppe plains & curbs scrolling seamlessly in sync
      this.roadTex.offset.y += moveZ * 0.031;
      if (this.roadBumpTex) this.roadBumpTex.offset.y += moveZ * 0.062;
      if (this.steppeTex && this.highwayMix >= 0.42) {
        this.steppeTex.offset.y += moveZ * 0.029;
      } else {
        this.sidewalkTex.offset.y += moveZ * 0.062;
        this.curbTex.offset.y += moveZ * 0.062;
      }

      // Center 360° sky dome subtly on car lateral position & anchor Hasan Dağı on the distant horizon with gentle parallax!
      if (this.skyDome) this.skyDome.position.x = carX;
      if (this.hasanDagiGroup && this.hasanDagiGroup.visible) {
        this.hasanDagiGroup.position.x = carX * 0.85;
      }
      for (let i = 0; i < this.clouds.length; i++) {
        const cl = this.clouds[i];
        cl.group.position.x += cl.drift * dt;
        cl.group.position.z += moveZ * 0.12;
        if (cl.group.position.x > 165) cl.group.position.x = -165;
        if (cl.group.position.z > 75) cl.group.position.z -= 370;
      }

      if (this.highwayMix >= 0.42) {
        // Scroll E-90 highway reflector posts/cat's-eyes (8m period), light poles (448m loop) & overhead gantries (448m loop)
        this._hwScrollOffset = ((this._hwScrollOffset + moveZ) % 8 + 8) % 8;
        if (this.hwReflectorGroup) this.hwReflectorGroup.position.z = this._hwScrollOffset;

        for (let i = 0; i < this.highwayPoleChunks.length; i++) {
          const pg = this.highwayPoleChunks[i];
          pg.position.z += moveZ;
          if (pg.position.z > 24) pg.position.z -= 448;
          if (pg.position.z < -424) pg.position.z += 448;
        }
        for (let i = 0; i < this.highwayGantries.length; i++) {
          const gg = this.highwayGantries[i];
          gg.position.z += moveZ;
          if (gg.position.z > 28) gg.position.z -= 448;
          if (gg.position.z < -420) gg.position.z += 448;
        }
      } else {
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

      // Animate sidewalk bikini NPCs only when in City Center (skip completely during E-90 highway phase!)
      if (this.highwayMix < 0.42) {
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
        }
      }

      if (this.weatherMode === 'snow' && !this.highwayRainActive) {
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
      } else if (this.weatherMode === 'storm' || this.highwayRainActive) {
        const isLightE90Rain = this.highwayRainActive && this.weatherMode !== 'storm';
        const fallSpeed = isLightE90Rain ? 18 : 24;
        const streakLen = isLightE90Rain ? 0.72 : 0.95;
        const arr = this.rainGeo.attributes.position.array;
        for (let i = 0; i < this.RAIN_COUNT; i++) {
          const idx = i * 6;
          arr[idx + 1] -= dt * fallSpeed;
          arr[idx + 4] = arr[idx + 1] - streakLen;
          arr[idx + 2] += moveZ * 0.9 + dt * 10;
          arr[idx + 5] = arr[idx + 2];
          if (arr[idx + 1] < 0 || arr[idx + 2] > 6) {
            const rx = carX + (Math.random() - 0.5) * 38;
            const ry = 14 + Math.random() * 6;
            const rz = -Math.random() * 68;
            arr[idx] = rx; arr[idx + 1] = ry; arr[idx + 2] = rz;
            arr[idx + 3] = rx - 0.08; arr[idx + 4] = ry - streakLen; arr[idx + 5] = rz;
          }
        }
        this.rainGeo.attributes.position.needsUpdate = true;

        if (isPlaying && this.weatherMode === 'storm') {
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
        const baseHemi = this.highwayMix >= 0.42 ? 0.42 : 0.48;
        const baseSun = this.highwayMix >= 0.42 ? 0.28 : 0.34;
        this.hemiLight.intensity = baseHemi + this.lightningFlash * 2.2;
        this.sunLight.intensity = baseSun + this.lightningFlash * 2.8;
      }

      if (!this._updateEvents) this._updateEvents = { edsPassed: null };
      this._updateEvents.edsPassed = edsPassed;
      return this._updateEvents;
    }
  }

  CC.CityWorld = CityWorld;
})(window.CaddeCity = window.CaddeCity || {});
