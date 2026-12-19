(function (CC) {
  'use strict';

  const M = CC.MathUtil;
  const CFG = CC.CONFIG;

  // Deterministic 32-bit PRNG (Mulberry32) used ONLY in Online Multiplayer mode
  // so every player in the same room spawns identical traffic waves from the shared room seed.
  function createMulberry32(seed) {
    let a = (Number(seed) >>> 0) || 1;
    return function mulberry32() {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const SAMPLE_PLATES = [
    '68 AKS 068', '68 EGE 412', '34 IST 412', '68 CAD 680',
    '34 BJK 190', '06 ANK 771', '68 HSK 168', '35 IZM 619',
    '68 TKS 924', '34 FB 1907', '68 AKS 190', '68 EGE 068'
  ];

  // 38-Vehicle Typed Object Pool Blueprint (34 core city/highway + 2 pre-allocated 1M+ Undercover Police + 2 Long Intercity TIRs)
  // 10 sedan, 5 coupe, 5 sahin, 4 taxi, 4 doblo, 3 minibus, 3 truck, 2 undercover, 2 long_tir
  const POOL_BLUEPRINT = [
    'sedan', 'doblo', 'sahin', 'minibus', 'coupe', 'taxi', 'truck', 'sedan',
    'doblo', 'sedan', 'minibus', 'coupe', 'taxi', 'sahin', 'truck', 'sedan',
    'doblo', 'sedan', 'minibus', 'coupe', 'taxi', 'sahin', 'truck', 'sedan',
    'sedan', 'coupe', 'sahin', 'sedan', 'taxi', 'doblo', 'sedan', 'coupe',
    'sahin', 'sedan',
    'undercover', 'long_tir', 'undercover', 'long_tir'
  ];

  // Static lane-hierarchy type priority lists (zero runtime array allocations)
  const LANE_TYPES_RIGHT_CALM   = ['doblo', 'minibus', 'taxi', 'truck', 'sahin'];   // Lane 3: commercial / calm right lane
  const LANE_TYPES_RIGHT_CONVOY = ['truck', 'minibus', 'doblo', 'taxi'];            // Lane 3: staggered convoy commercial mix
  const LANE_TYPES_LEFT_FAST    = ['sedan', 'coupe', 'sahin', 'taxi'];              // Lane 2: agile / fluid left lane (never TIR/minibus)
  const LANE_TYPES_SLALOM_LEFT  = ['sedan', 'coupe', 'sahin'];                      // Lane 2: makas slalom agile cars
  const LANE_TYPES_SLALOM_RIGHT = ['taxi', 'doblo', 'sahin', 'minibus', 'sedan'];   // Lane 3: makas slalom right cars
  const LANE_TYPES_HIGHBEAM     = ['sedan', 'sahin', 'doblo', 'taxi'];              // Lane 2: Selektör yield scenario cruiser
  const LANE_TYPES_ONC_INNER    = ['sedan', 'coupe', 'taxi', 'sahin'];              // Lane 1: oncoming inner (fast)
  const LANE_TYPES_ONC_OUTER    = ['truck', 'minibus', 'doblo', 'taxi', 'sedan'];   // Lane 0: oncoming outer (calm/commercial)
  // 1M+ E-90 Endgame threat type lists (strictly gated behind endgamePhase >= 1)
  const LANE_TYPES_UNDERCOVER_ONLY = ['undercover'];
  const LANE_TYPES_LONG_TIR_ONLY   = ['long_tir'];
  const LANE_TYPES_ONC_OUTER_E90   = ['long_tir', 'truck', 'minibus', 'doblo', 'sedan'];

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
      this.POOL_SIZE = POOL_BLUEPRINT.length; // 24 pre-allocated pooled vehicles
      this.createdMeshesCount = 0;
      this.onlineMode = false;
      this._onlineSeed = 0;
      this._rng = null;

      // Fast lookup map for vehicle type definitions
      this.typeMap = Object.create(null);
      for (let i = 0; i < CFG.TRAFFIC_TYPES.length; i++) {
        this.typeMap[CFG.TRAFFIC_TYPES[i].id] = CFG.TRAFFIC_TYPES[i];
      }

      // ---- Shared Materials (built ONCE for minimal draw-call & VRAM overhead) ----
      this.glassMat = new THREE.MeshStandardMaterial({ color: 0x0b1526, metalness: 0.86, roughness: 0.10, envMapIntensity: 1.15 });
      this.darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x161b24, roughness: 0.76, metalness: 0.14 });
      this.chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.90, roughness: 0.16 });
      this.treadMat = new THREE.MeshStandardMaterial({ color: 0x11151d, roughness: 0.92 });
      this.rimMat = new THREE.MeshBasicMaterial({ map: texFactory.getWheelRimTexture() });
      this.headMat = new THREE.MeshBasicMaterial({ color: 0xfffce0, toneMapped: false });
      this.oncomingHeadMat = new THREE.MeshBasicMaterial({ color: 0xfffff2, toneMapped: false, fog: false });
      this.amberMarkerMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, toneMapped: false });
      this.redContourMat = new THREE.MeshBasicMaterial({ color: 0xff2233, toneMapped: false });
      this.undercoverGlassMat = new THREE.MeshStandardMaterial({ color: 0x050912, metalness: 0.92, roughness: 0.08, envMapIntensity: 1.25 });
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
      // Early-visibility oncoming headlight glow (pierces atmospheric mist from afar — ZERO extra PointLights!)
      this.oncomingHeadHaloMat = new THREE.SpriteMaterial({
        map: texFactory.getLampHaloTexture(),
        color: 0xfff8cc,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false
      });

      // Shared wheel material array & plate textures cache (reused across all 24 vehicles)
      this.wheelMats = [this.treadMat, this.rimMat, this.rimMat];
      this.plateMats = [];
      for (let i = 0; i < SAMPLE_PLATES.length; i++) {
        this.plateMats.push(new THREE.MeshBasicMaterial({ map: texFactory.getLicensePlateTexture(SAMPLE_PLATES[i]) }));
      }
      this.taxiPlateMats = [
        new THREE.MeshBasicMaterial({ map: texFactory.getLicensePlateTexture('68 T 1068') }),
        new THREE.MeshBasicMaterial({ map: texFactory.getLicensePlateTexture('68 T 1453') }),
        new THREE.MeshBasicMaterial({ map: texFactory.getLicensePlateTexture('68 T 1923') })
      ];

      // ---- Shared Reusable Primitive & Sculpted Geometries (built ONCE!) ----
      this.carWheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.25, 16);
      this.carWheelGeo.rotateZ(Math.PI / 2);
      this.coupeWheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.28, 16);
      this.coupeWheelGeo.rotateZ(Math.PI / 2);
      this.truckWheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.32, 16);
      this.truckWheelGeo.rotateZ(Math.PI / 2);

      this.carArchGeo = new THREE.TorusGeometry(0.38, 0.042, 6, 12, Math.PI);
      this.carArchGeo.rotateY(Math.PI / 2);
      this.truckArchGeo = new THREE.TorusGeometry(0.51, 0.055, 6, 12, Math.PI);
      this.truckArchGeo.rotateY(Math.PI / 2);

      this.shadowUnitGeo = new THREE.PlaneGeometry(1, 1);
      this.plateGeo = new THREE.PlaneGeometry(0.54, 0.13);
      this.exhaustGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.12, 8);
      this.exhaustGeo.rotateX(Math.PI / 2);

      this.pGeos = {
        sedanHead: new THREE.BoxGeometry(0.42, 0.13, 0.07),
        sedanTail: new THREE.BoxGeometry(0.46, 0.13, 0.07),
        sedanSig:  new THREE.BoxGeometry(0.14, 0.11, 0.08),
        sedanMirror: new THREE.BoxGeometry(0.20, 0.10, 0.12),
        sedanSkirt: new THREE.BoxGeometry(1.90, 0.13, 4.36),
        coupeSkirt: new THREE.BoxGeometry(1.90, 0.13, 4.22),
        sedanGrille: new THREE.BoxGeometry(1.06, 0.22, 0.07),
        sedanGrilleChrome: new THREE.BoxGeometry(0.96, 0.04, 0.09),
        trunkBar: new THREE.BoxGeometry(1.02, 0.035, 0.05),
        coupeSplitter: new THREE.BoxGeometry(1.88, 0.045, 0.26),
        coupeWing: new THREE.BoxGeometry(1.78, 0.055, 0.22),
        coupeStrut: new THREE.BoxGeometry(0.05, 0.19, 0.14),
        taxiCheck: new THREE.BoxGeometry(1.89, 0.11, 2.55),
        taxiSign: new THREE.BoxGeometry(0.64, 0.21, 0.22),

        sahinBump: new THREE.BoxGeometry(1.86, 0.16, 0.20),
        sahinStrip: new THREE.BoxGeometry(1.84, 0.06, 3.82),
        sahinGrille: new THREE.BoxGeometry(0.96, 0.24, 0.06),
        sahinBadge: new THREE.BoxGeometry(0.12, 0.10, 0.08),
        sahinMirror: new THREE.BoxGeometry(0.17, 0.10, 0.10),
        sahinHead: new THREE.BoxGeometry(0.36, 0.18, 0.06),
        sahinTail: new THREE.BoxGeometry(0.46, 0.18, 0.06),
        sahinSigR: new THREE.BoxGeometry(0.14, 0.16, 0.07),
        sahinSigF: new THREE.BoxGeometry(0.12, 0.16, 0.07),

        dobloRail: new THREE.BoxGeometry(0.06, 0.07, 2.45),
        dobloRub: new THREE.BoxGeometry(1.92, 0.18, 4.36),
        dobloSeam: new THREE.BoxGeometry(0.03, 1.24, 0.04),
        dobloGrille: new THREE.BoxGeometry(1.12, 0.28, 0.08),
        dobloMirror: new THREE.BoxGeometry(0.16, 0.22, 0.12),
        dobloTail: new THREE.BoxGeometry(0.18, 0.52, 0.08),
        dobloHead: new THREE.BoxGeometry(0.36, 0.20, 0.08),
        dobloSigR: new THREE.BoxGeometry(0.16, 0.14, 0.09),
        dobloSigF: new THREE.BoxGeometry(0.14, 0.14, 0.09),

        vanStripe: new THREE.BoxGeometry(2.04, 0.22, 5.42),
        vanBoard: new THREE.BoxGeometry(1.18, 0.24, 0.16),
        vanHatch: new THREE.BoxGeometry(0.76, 0.09, 0.68),
        vanBumper: new THREE.BoxGeometry(2.05, 0.26, 5.64),
        vanGrille: new THREE.BoxGeometry(1.18, 0.34, 0.08),
        vanGBar: new THREE.BoxGeometry(1.06, 0.05, 0.10),
        vanMirror: new THREE.BoxGeometry(0.12, 0.32, 0.14),
        vanTail: new THREE.BoxGeometry(0.24, 0.56, 0.08),
        vanHead: new THREE.BoxGeometry(0.40, 0.22, 0.08),
        vanSigR: new THREE.BoxGeometry(0.18, 0.16, 0.09),
        vanSigF: new THREE.BoxGeometry(0.16, 0.16, 0.09),

        truckCabGlass: new THREE.BoxGeometry(2.04, 0.78, 0.12),
        truckCabSideGlass: new THREE.BoxGeometry(2.26, 0.68, 1.05),
        truckVisor: new THREE.BoxGeometry(2.14, 0.14, 0.24),
        truckGrille: new THREE.BoxGeometry(1.76, 0.76, 0.08),
        truckGBar: new THREE.BoxGeometry(1.62, 0.05, 0.10),
        truckMirror: new THREE.BoxGeometry(0.10, 0.48, 0.14),
        truckTrailer: new THREE.BoxGeometry(2.34, 2.86, 5.98),
        truckRail: new THREE.BoxGeometry(2.38, 0.10, 6.02),
        truckGuard: new THREE.BoxGeometry(0.06, 0.18, 2.85),
        truckMarker: new THREE.BoxGeometry(0.06, 0.08, 0.16),
        truckRearDoor: new THREE.PlaneGeometry(2.24, 2.75),
        truckChassis: new THREE.BoxGeometry(2.28, 0.34, 8.22),
        truckTail: new THREE.BoxGeometry(0.42, 0.18, 0.08),
        truckHead: new THREE.BoxGeometry(0.44, 0.22, 0.08),
        truckSig: new THREE.BoxGeometry(0.18, 0.18, 0.09),

        // 1M+ Long Intercity TIR (12.0m, 2.75x sedan length) & Undercover Police shared primitives
        longTirTrailer: new THREE.BoxGeometry(2.38, 2.94, 9.45),
        longTirRail: new THREE.BoxGeometry(2.42, 0.10, 9.50),
        longTirGuard: new THREE.BoxGeometry(0.06, 0.20, 4.40),
        longTirChassis: new THREE.BoxGeometry(2.30, 0.36, 11.70),
        longTirContourV: new THREE.BoxGeometry(0.075, 2.86, 0.05),
        longTirContourH: new THREE.BoxGeometry(2.34, 0.075, 0.05),
        undercoverAntenna: new THREE.CylinderGeometry(0.011, 0.015, 0.46, 5),
        undercoverStrobe: new THREE.BoxGeometry(0.24, 0.065, 0.06)
      };

      // ---- Pre-Built Sculpted ExtrudeGeometry Silhouettes for all 7 Vehicle Classes ----
      this.geos = {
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

        vanBody: makeVehicleProfileGeo([
          [-2.74, 0.38], [-2.70, 0.86], [-2.42, 1.18], [-1.86, 1.98],
          [2.64, 1.98], [2.74, 1.78], [2.74, 0.40]
        ], 1.98, 0.065),
        vanGlass: makeVehicleProfileGeo([
          [-2.40, 1.20], [-1.92, 1.88], [2.46, 1.88], [2.52, 1.20]
        ], 2.01, 0.02),

        dobloBody: makeVehicleProfileGeo([
          [-2.20, 0.34], [-2.16, 0.72], [-1.86, 0.96], [-1.18, 1.72],
          [2.06, 1.74], [2.20, 1.56], [2.20, 0.36]
        ], 1.86, 0.055),
        dobloGlass: makeVehicleProfileGeo([
          [-1.68, 1.00], [-1.16, 1.62], [1.96, 1.62], [2.04, 1.00]
        ], 1.88, 0.02),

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

        truckCab: makeVehicleProfileGeo([
          [-4.02, 0.56], [-4.02, 1.64], [-3.88, 2.58], [-3.54, 2.74],
          [-1.92, 2.74], [-1.92, 0.56]
        ], 2.22, 0.07),
        truckFairing: makeVehicleProfileGeo([
          [-3.45, 2.72], [-2.10, 3.44], [-1.92, 3.44], [-1.92, 2.72]
        ], 2.06, 0.04),
        longTirCab: makeVehicleProfileGeo([
          [-5.88, 0.58], [-5.88, 1.68], [-5.72, 2.66], [-5.34, 2.82],
          [-3.72, 2.82], [-3.72, 0.58]
        ], 2.26, 0.07),
        longTirFairing: makeVehicleProfileGeo([
          [-5.26, 2.80], [-3.90, 3.56], [-3.72, 3.56], [-3.72, 2.80]
        ], 2.10, 0.04)
      };

      // ---- Zero-GC Reusable Frame Buffers & Pattern Queue ----
      this.endgamePhase = 0; // 0 = City (<1M), 1 = 1M+ E-90, 2 = 2M+ Endgame
      this._events = { collision: null, nearMisses: [], undercoverTriggered: null };
      this._collisionBuf = { tc: null, pushDir: 1, isHeadOn: false, relSpeed: 0 };
      this._undercoverBuf = { tc: null, speedKmh: 0, isNearMiss: false };
      this._nearMissPool = [];
      for (let i = 0; i < 8; i++) {
        this._nearMissPool.push({
          tc: null, gapX: 0, isUltra: false, isOncoming: false, isTruck: false, side: 1, label: ''
        });
      }
      this._policeStateBuf = {
        active: false, x: 0, z: 99, strobeRed: true, escapeRatio: 0, proximity: 0,
        heliActive: false, heliAlpha: 0, heliInBeam: false, heliLockRatio: 0
      };
      this._policeResBuf = { escaped: false, caught: false, caughtByHeli: false, heliJustDeployed: false };
      this._duelStateBuf = {
        active: false,
        phase: 'idle',
        rivalId: '',
        rivalName: '',
        rivalPlate: '',
        playerRatio: 0,
        rivalRatio: 0,
        remainingKm: 2.5,
        leadMeters: 0,
        rivalX: 0,
        rivalZ: 99
      };
      this._duelResBuf = {
        challengeStarted: false,
        raceStarted: false,
        won: false,
        lost: false,
        rivalName: '',
        rivalId: ''
      };
      this._rivalAheadBuf = { car: null, dist: 999 };
      this._highBeamResBuf = { reaction: 'none', tc: null };
      this._highBeamActionCooldown = 0;

      // Pre-allocated 6-slot pattern step queue (zero runtime allocations!)
      this._patternSlots = [];
      for (let i = 0; i < 6; i++) {
        this._patternSlots.push({
          lane: 2,
          types: LANE_TYPES_LEFT_FAST,
          waitMeters: 0,
          speedMin: 0,
          speedMax: 0,
          isYield: false,
          tag: ''
        });
      }
      this._patternHead = 0;
      this._patternCount = 0;
      this._patternBreathAfter = 0;

      // ---- Smart Traffic Director State ----
      this.director = {
        forwardMeterAccum: 0,
        oncomingMeterAccum: 0,
        nextForwardTriggerM: 46,
        nextOncomingTriggerM: 92,
        breathDistRemaining: 0,
        rightLaneReserveM: 0,
        distSinceHighBeam: 110,
        wavesCompleted: 0,
        lastPatternName: 'init',
        lastSoloLane: 3,
        totalSpawns: 0,
        forwardSpawns: 0,
        oncomingSpawns: 0,
        stubbornSpawns: 0,
        stubbornRefusals: 0,
        rightBlockedRefusals: 0,
        overtakeWindowProtected: 0,
        // Anti-Camping Oncoming Pressure State (Zero-GC!)
        wrongWayDuration: 0,
        normalLaneStayTimer: 0,
        campingPressure: 0,
        roadblockDistAccum: 0,
        nextRoadblockDistM: 105,
        campingRoadblocksSpawned: 0,
        campingTargetedSpawns: 0,
        campingForwardReturnReserveM: 0,
        wallPrevented: 0,
        movingWallPrevented: 0,
        clipCorrections: 0,
        highBeamScenarios: 0,
        distSinceUndercover: 180,
        distSinceLongTir: 140,
        undercoverSpawns: 0,
        undercoverTriggers: 0,
        longTirSpawns: 0,
        colorCycle: 0
      };

      this._buildPool();
      this._buildPoliceCruiser();
      this._buildHeliSearchlight();
      this._buildRivalPool();
      this.reset(1);
    }

    // ==================== 1. POLICE CRUISER (UNCHANGED BEHAVIOR, ZERO-GC) ====================
    _buildPoliceCruiser() {
      const root = new THREE.Group();
      const bodyTilt = new THREE.Group();
      root.add(bodyTilt);

      const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.45, roughness: 0.25, envMapIntensity: 0.9 });
      const policeBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, metalness: 0.52, roughness: 0.28 });
      const tailMat = new THREE.MeshBasicMaterial({ color: 0xdc2626, toneMapped: false });

      const sh = new THREE.Mesh(this.shadowUnitGeo, this.shadowMat);
      sh.scale.set(2.4, 5.1, 1);
      sh.rotation.x = -Math.PI / 2; sh.position.y = 0.02;
      root.add(sh);

      bodyTilt.add(new THREE.Mesh(this.geos.sedanBody, whiteMat));
      bodyTilt.add(new THREE.Mesh(this.geos.sedanGlass, this.glassMat));
      bodyTilt.add(new THREE.Mesh(this.geos.sedanRoof, whiteMat));

      const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(1.90, 0.18, 3.65), policeBlueMat);
      sideStripe.position.set(0, 0.62, 0.04);
      bodyTilt.add(sideStripe);

      const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.04, 1.10), policeBlueMat);
      hoodStripe.position.set(0, 0.87, -1.42);
      hoodStripe.rotation.x = 0.08;
      bodyTilt.add(hoodStripe);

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

      const plateMat = new THREE.MeshBasicMaterial({ map: this.tf.getLicensePlateTexture('68 A 1550') });
      const fp = new THREE.Mesh(this.plateGeo, plateMat);
      fp.rotation.y = Math.PI; fp.position.set(0, 0.38, -2.19);
      bodyTilt.add(fp);
      const rp = new THREE.Mesh(this.plateGeo, plateMat);
      rp.position.set(0, 0.48, 2.19);
      bodyTilt.add(rp);

      [-0.66, 0.66].forEach(lx => {
        const hl = new THREE.Mesh(this.pGeos.sedanHead, this.headMat);
        hl.position.set(lx, 0.63, -2.16);
        bodyTilt.add(hl);
        const tl = new THREE.Mesh(this.pGeos.sedanTail, tailMat);
        tl.position.set(lx, 0.72, 2.16);
        bodyTilt.add(tl);
      });

      const wheels = [];
      [[-0.93, -1.34], [0.93, -1.34], [-0.93, 1.34], [0.93, 1.34]].forEach(([wx, wz]) => {
        const w = new THREE.Mesh(this.carWheelGeo, this.wheelMats);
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

    // ==================== 1a-2. 2M+ POLICE HELICOPTER SEARCHLIGHT (0 SPOTLIGHTS, 0 SHADOW MAPS, ZERO-GC!) ====================
    _buildHeliSearchlight() {
      const group = new THREE.Group();

      // 1. Bright ground searchlight decal (y = 0.05, soft radial gradient, AdditiveBlending, depthWrite: false)
      const spotMat = new THREE.MeshBasicMaterial({
        map: this.tf.getHeliSearchlightTexture(),
        color: 0xf8fafc,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false
      });
      const spotDisc = new THREE.Mesh(new THREE.PlaneGeometry(10.8, 12.6), spotMat);
      spotDisc.rotation.x = -Math.PI / 2;
      spotDisc.position.y = 0.05;
      group.add(spotDisc);

      // 2. Red/White warning lock-on rim (flashes sharply when player lingers inside searchlight!)
      const rimMat = new THREE.MeshBasicMaterial({
        color: 0xff2626,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false
      });
      const rimRing = new THREE.Mesh(new THREE.RingGeometry(4.35, 5.10, 36), rimMat);
      rimRing.rotation.x = -Math.PI / 2;
      rimRing.scale.set(1.0, 1.15, 1.0);
      rimRing.position.y = 0.06;
      group.add(rimRing);

      // 3. Faint translucent downward searchlight cone (open cylinder shaft from night sky -> asphalt decal)
      const coneMat = new THREE.MeshBasicMaterial({
        map: this.tf.getHeliBeamTexture(),
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false
      });
      const beamCone = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 5.1, 28, 20, 1, true), coneMat);
      beamCone.position.set(2.0, 13.6, -2.4);
      beamCone.rotation.set(0.09, 0, 0.14);
      group.add(beamCone);

      group.visible = false;
      this.scene.add(group);
      this.heliGroup = group;

      this.heli = {
        active: false,
        announced: false,
        alpha: 0,
        x: CFG.LANES[2],
        z: -4.5,
        inBeam: false,
        lockDanger: 0, // 0..1 capture pressure while trapped inside searchlight beam
        group,
        spotMat,
        rimMat,
        coneMat,
        beamCone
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
      if (this.heli) {
        this.heli.announced = false;
        this.heli.lockDanger = 0;
        this.heli.inBeam = false;
        this.heli.x = M.clamp(playerX + (playerX > 0 ? -2.2 : 2.2), -5.8, 5.8);
        this.heli.z = -5.5;
      }
      return true;
    }

    stopPoliceChase(immediate = false) {
      if (!this.police) return;
      this.police.active = false;
      this.police.mesh.visible = false;
      this.police.escapeDist = 0;
      this.police.caughtTimer = 0;
      if (this.heli) {
        this.heli.active = false;
        this.heli.inBeam = false;
        this.heli.lockDanger = 0;
        this.heli.announced = false;
        if (immediate) {
          this.heli.alpha = 0;
          this.heli.group.visible = false;
        }
      }
    }

    getPoliceState() {
      const p = this.police;
      const h = this.heli;
      const b = this._policeStateBuf;
      b.heliActive = !!(h && h.active && h.alpha > 0.05);
      b.heliAlpha = h ? h.alpha : 0;
      b.heliInBeam = !!(h && h.inBeam);
      b.heliLockRatio = h ? M.clamp(h.lockDanger, 0, 1) : 0;
      if (!p || !p.active) {
        b.active = false; b.x = 0; b.z = 99; b.strobeRed = true; b.escapeRatio = 0; b.proximity = 0;
        return b;
      }
      b.active = true;
      b.x = p.x;
      b.z = p.z;
      b.strobeRed = p.strobeRed;
      b.escapeRatio = M.clamp(p.escapeDist / p.escapeTarget, 0, 1);
      b.proximity = M.clamp(1 - (p.z - 6) / 26, 0.15, 1.0);
      return b;
    }

    updatePolice(dt, nowSec, car, isPlaying) {
      const p = this.police;
      const h = this.heli;
      const res = this._policeResBuf;
      res.escaped = false;
      res.caught = false;
      res.caughtByHeli = false;
      res.heliJustDeployed = false;
      if (!p) return res;
      if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - dt);

      // Update 2M+ Helicopter Searchlight smooth fade-out even after police chase ends!
      const wantHeli = !!(p.active && this.endgamePhase >= 2 && isPlaying);
      if (h) {
        if (wantHeli) {
          if (!h.announced) {
            h.announced = true;
            res.heliJustDeployed = true;
          }
          h.active = true;
          h.alpha = Math.min(1, h.alpha + dt * 1.45);
        } else {
          h.active = false;
          h.inBeam = false;
          h.lockDanger = Math.max(0, h.lockDanger - dt * 1.2);
          h.alpha = Math.max(0, h.alpha - dt * 1.35);
        }

        if (h.alpha > 0.01) {
          h.group.visible = true;
          if (wantHeli) {
            // Smooth sweep across highway lanes + lazy helicopter tracking (escapable with crisp makas / lane switch!)
            const sweepX = Math.sin(nowSec * 0.92) * 3.7 + Math.cos(nowSec * 0.43) * 1.45;
            const targetHX = M.clamp(car.x * 0.56 + sweepX, -6.8, 6.8);
            const targetHZ = -2.4 + Math.sin(nowSec * 0.68) * 4.4;
            h.x = M.expDamp(h.x, targetHX, 1.55, dt);
            h.z = M.expDamp(h.z, targetHZ, 1.80, dt);

            const dxH = car.x - h.x;
            const dzH = 0 - h.z;
            h.inBeam = h.alpha > 0.35 && (((dxH * dxH) / (4.65 * 4.65) + (dzH * dzH) / (5.45 * 5.45)) <= 1.0);
            if (h.inBeam) {
              h.lockDanger = Math.min(1, h.lockDanger + dt * 0.21);
            } else {
              h.lockDanger = Math.max(0, h.lockDanger - dt * 0.34);
            }
          }

          h.group.position.set(h.x, 0, h.z);
          // Subtle overhead helicopter hover sway on the translucent light shaft
          h.beamCone.rotation.z = 0.14 + Math.sin(nowSec * 0.7) * 0.05;
          h.beamCone.rotation.x = 0.09 + Math.cos(nowSec * 0.55) * 0.04;

          const flashRed = Math.floor(nowSec * 10) % 2 === 0;
          if (h.inBeam) {
            h.spotMat.color.setHex(flashRed ? 0xffd6d6 : 0xffffff);
            h.spotMat.opacity = h.alpha * (flashRed ? 0.96 : 0.84);
            h.rimMat.color.setHex(flashRed ? 0xff1e1e : 0xffffff);
            h.rimMat.opacity = h.alpha * (0.62 + h.lockDanger * 0.35);
            h.coneMat.color.setHex(flashRed ? 0xfca5a5 : 0xe0f2fe);
            h.coneMat.opacity = h.alpha * 0.11;
          } else {
            h.spotMat.color.setHex(0xf8fafc);
            h.spotMat.opacity = h.alpha * 0.80;
            h.rimMat.opacity = h.alpha * 0.14;
            h.rimMat.color.setHex(0xbae6fd);
            h.coneMat.color.setHex(0xe0f2fe);
            h.coneMat.opacity = h.alpha * 0.075;
          }
        } else {
          h.group.visible = false;
        }
      }

      if (!p.active) return res;

      p.strobeRed = Math.floor(nowSec * 9) % 2 === 0;
      p.redLightMat.color.setHex(p.strobeRed ? 0xff1e1e : 0x450a0a);
      p.blueLightMat.color.setHex(p.strobeRed ? 0x172554 : 0x38bdf8);
      p.redHaloMat.opacity = p.strobeRed ? 0.92 : 0.08;
      p.blueHaloMat.opacity = p.strobeRed ? 0.08 : 0.92;

      if (!isPlaying) return res;

      const desiredX = M.clamp(car.x + Math.sin(nowSec * 1.4) * 0.45, -CFG.CURB_LIMIT_X + 0.3, CFG.CURB_LIMIT_X - 0.3);
      const prevX = p.x;
      p.x = M.expDamp(p.x, desiredX, 3.2, dt);
      p.bodyTilt.rotation.z = M.expDamp(p.bodyTilt.rotation.z, -(p.x - prevX) * 0.6, 8, dt);

      const spd = Math.max(0, car.speed);
      const policeCruiseSpd = 128;
      const relKmh = spd - policeCruiseSpd;
      const moveM = (spd / 3.6) * dt;
      const heliLocked = !!(h && h.inBeam);

      if (heliLocked) {
        // Caught inside helicopter searchlight: suppresses escape progress & applies strong capture pressure!
        if (spd < 175) {
          p.escapeDist = Math.max(0, p.escapeDist - dt * 26);
        } else {
          p.escapeDist += moveM * 0.22;
        }
      } else if (spd >= 132) {
        const fastBoost = spd > 175 ? 1.55 : (spd > 155 ? 1.25 : 1.0);
        p.escapeDist += moveM * fastBoost;
      } else if (spd < 95) {
        p.escapeDist = Math.max(0, p.escapeDist - dt * 32);
      }

      const targetZ = M.clamp(11.5 + relKmh * 0.14 + (p.escapeDist / p.escapeTarget) * 14 - (heliLocked ? 3.5 : 0), 6.2, 30);
      p.z = M.expDamp(p.z, targetZ, 2.2, dt);
      p.mesh.position.set(p.x, 0, p.z);

      const spin = (Math.max(40, spd) / 3.6) * dt / 0.34;
      for (let i = 0; i < p.wheels.length; i++) p.wheels[i].rotation.x -= spin;

      // Sustained lock inside 2M+ Helicopter Searchlight fills capture danger to 100% -> caught!
      if (h && h.active && h.lockDanger >= 1.0) {
        this.stopPoliceChase(false);
        p.cooldown = 16;
        res.caught = true;
        res.caughtByHeli = true;
        return res;
      }

      if (spd < 28 && p.z < 9.5) {
        p.caughtTimer += dt;
        if (p.caughtTimer >= 2.2) {
          this.stopPoliceChase(false);
          p.cooldown = 16;
          res.caught = true;
          return res;
        }
      } else {
        p.caughtTimer = Math.max(0, p.caughtTimer - dt * 2);
      }

      if (p.escapeDist >= p.escapeTarget) {
        this.stopPoliceChase();
        p.cooldown = 22;
        res.escaped = true;
        return res;
      }

      return res;
    }

    // ==================== 1b. 1M+ "CADDE KAPIŞMASI" — 3 POOLED LOW-POLY RIVAL CARS & 2.5 KM DUEL AI ====================
    _buildRivalPool() {
      const specs = [
        { id: 'passat_black', name: 'Siyah Passat', plate: '68 PST 068', halfW: 0.94, halfL: 2.18 },
        { id: 'sahin_white',  name: 'Beyaz Tofaş Şahin', plate: '68 SHN 068', halfW: 0.90, halfL: 2.10 },
        { id: 'civic_sport',  name: 'Spor Civic', plate: '68 CVC 068', halfW: 0.95, halfL: 2.12 }
      ];

      this.rivalPool = [];
      this.rivalMeshes = [];
      const pg = this.pGeos;
      const darkLimousineGlass = new THREE.MeshStandardMaterial({
        color: 0x050912, metalness: 0.92, roughness: 0.08, envMapIntensity: 1.25
      });
      const yellowFogMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, toneMapped: false });
      const redAccentMat = new THREE.MeshBasicMaterial({ color: 0xef4444, toneMapped: false });
      const cyanAccentMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false });

      for (let i = 0; i < specs.length; i++) {
        const sp = specs[i];
        const root = new THREE.Group();
        const bodyTilt = new THREE.Group();
        root.add(bodyTilt);

        const tailMat = new THREE.MeshBasicMaterial({ color: 0xdc2626, toneMapped: false });
        const headMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, toneMapped: false });
        const sigLeftMat = new THREE.MeshBasicMaterial({ color: 0x451a03, toneMapped: false });
        const sigRightMat = new THREE.MeshBasicMaterial({ color: 0x451a03, toneMapped: false });
        const plateMat = new THREE.MeshBasicMaterial({ map: this.tf.getLicensePlateTexture(sp.plate) });
        const wheels = [];

        const sh = new THREE.Mesh(this.shadowUnitGeo, this.shadowMat);
        sh.scale.set(sp.halfW * 2.55, sp.halfL * 2.38, 1);
        sh.rotation.x = -Math.PI / 2;
        sh.position.y = 0.02;
        root.add(sh);

        const headHaloMat = new THREE.SpriteMaterial({
          map: this.tf.getLampHaloTexture(),
          color: sp.id === 'sahin_white' ? 0xfef08a : 0xe0f2fe,
          transparent: true,
          opacity: 0.62,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        });
        const headHalos = [];

        if (sp.id === 'passat_black') {
          // 1. Modifiyeli Siyah Passat — lowered jet-black chassis, dark tint, crisp LED front/rear signatures
          const bodyMat = new THREE.MeshStandardMaterial({
            color: 0x0c1118, metalness: 0.84, roughness: 0.16, envMapIntensity: 1.2
          });
          bodyTilt.position.y = -0.05;
          bodyTilt.add(new THREE.Mesh(this.geos.sedanBody, bodyMat));
          bodyTilt.add(new THREE.Mesh(this.geos.sedanGlass, darkLimousineGlass));
          bodyTilt.add(new THREE.Mesh(this.geos.sedanRoof, bodyMat));

          const skirt = new THREE.Mesh(pg.sedanSkirt, this.darkTrimMat);
          skirt.position.set(0, 0.25, 0); bodyTilt.add(skirt);
          const frontLip = new THREE.Mesh(pg.coupeSplitter, this.darkTrimMat);
          frontLip.position.set(0, 0.23, -2.18); bodyTilt.add(frontLip);
          const grille = new THREE.Mesh(pg.sedanGrille, this.darkTrimMat);
          grille.position.set(0, 0.56, -2.16); bodyTilt.add(grille);
          const chromeBar1 = new THREE.Mesh(pg.sedanGrilleChrome, this.chromeMat);
          chromeBar1.position.set(0, 0.61, -2.17); bodyTilt.add(chromeBar1);
          const chromeBar2 = new THREE.Mesh(pg.sedanGrilleChrome, this.chromeMat);
          chromeBar2.position.set(0, 0.52, -2.17); bodyTilt.add(chromeBar2);
          // Sharp LED DRL strip + full-width rear LED tail signature
          const frontLedBar = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.038, 0.06), headMat);
          frontLedBar.position.set(0, 0.66, -2.17); bodyTilt.add(frontLedBar);
          const rearLedBar = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.045, 0.06), tailMat);
          rearLedBar.position.set(0, 0.74, 2.17); bodyTilt.add(rearLedBar);
          const lipSpoiler = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.05, 0.14), this.darkTrimMat);
          lipSpoiler.position.set(0, 0.90, 2.02); bodyTilt.add(lipSpoiler);

          [-0.64, 0.64].forEach(lx => {
            const hl = new THREE.Mesh(pg.sedanHead, headMat);
            hl.position.set(lx, 0.63, -2.16); bodyTilt.add(hl);
            const tl = new THREE.Mesh(pg.sedanTail, tailMat);
            tl.position.set(lx, 0.72, 2.16); bodyTilt.add(tl);
            const halo = new THREE.Sprite(headHaloMat);
            halo.position.set(lx, 0.63, -2.26); halo.scale.set(2.0, 2.0, 1);
            bodyTilt.add(halo); headHalos.push(halo);
          });
          [-0.56, 0.56].forEach(ex => {
            const pipe = new THREE.Mesh(this.exhaustGeo, this.chromeMat);
            pipe.position.set(ex, 0.25, 2.19); bodyTilt.add(pipe);
          });
          for (let s = -1; s <= 1; s += 2) {
            const m = new THREE.Mesh(pg.sedanMirror, bodyMat);
            m.position.set(s * 0.96, 0.95, -0.58); m.rotation.y = s * -0.18; bodyTilt.add(m);
          }
          const slR = new THREE.Mesh(pg.sedanSig, sigLeftMat); slR.position.set(-0.86, 0.72, 2.17); bodyTilt.add(slR);
          const srR = new THREE.Mesh(pg.sedanSig, sigRightMat); srR.position.set(0.86, 0.72, 2.17); bodyTilt.add(srR);
          const slF = new THREE.Mesh(pg.sedanSig, sigLeftMat); slF.position.set(-0.86, 0.63, -2.16); bodyTilt.add(slF);
          const srF = new THREE.Mesh(pg.sedanSig, sigRightMat); srF.position.set(0.86, 0.63, -2.16); bodyTilt.add(srF);

          const fp = new THREE.Mesh(this.plateGeo, plateMat); fp.rotation.y = Math.PI; fp.position.set(0, 0.37, -2.20); bodyTilt.add(fp);
          const rp = new THREE.Mesh(this.plateGeo, plateMat); rp.position.set(0, 0.49, 2.20); bodyTilt.add(rp);

          [[-0.93, -1.34], [0.93, -1.34], [-0.93, 1.34], [0.93, 1.34]].forEach(([wx, wz]) => {
            const w = new THREE.Mesh(this.coupeWheelGeo, this.wheelMats);
            w.position.set(wx, 0.33, wz); root.add(w); wheels.push(w);
          });
        } else if (sp.id === 'sahin_white') {
          // 2. Klasik Beyaz Tofaş Şahin — boxy white body, rear-window sun-visor louver, iconic yellow fog lamps!
          const bodyMat = new THREE.MeshStandardMaterial({
            color: 0xf8fafc, metalness: 0.42, roughness: 0.24, envMapIntensity: 0.95
          });
          bodyTilt.add(new THREE.Mesh(this.geos.sahinBody, bodyMat));
          bodyTilt.add(new THREE.Mesh(this.geos.sahinGlass, this.glassMat));
          bodyTilt.add(new THREE.Mesh(this.geos.sahinRoof, bodyMat));

          const fBump = new THREE.Mesh(pg.sahinBump, this.darkTrimMat);
          fBump.position.set(0, 0.36, -2.11); bodyTilt.add(fBump);
          const rBump = new THREE.Mesh(pg.sahinBump, this.darkTrimMat);
          rBump.position.set(0, 0.36, 2.11); bodyTilt.add(rBump);
          const sideStrip = new THREE.Mesh(pg.sahinStrip, this.darkTrimMat);
          sideStrip.position.set(0, 0.56, 0); bodyTilt.add(sideStrip);
          const grille = new THREE.Mesh(pg.sahinGrille, this.darkTrimMat);
          grille.position.set(0, 0.58, -2.11); bodyTilt.add(grille);
          const tBadge = new THREE.Mesh(pg.sahinBadge, this.chromeMat);
          tBadge.position.set(0, 0.58, -2.12); bodyTilt.add(tBadge);

          // Iconic black rear-window sun-visor louver (panjur / güneşlik)
          const louverGeo = new THREE.BoxGeometry(1.38, 0.045, 0.14);
          for (let lv = 0; lv < 4; lv++) {
            const slat = new THREE.Mesh(louverGeo, this.darkTrimMat);
            slat.position.set(0, 1.25 - lv * 0.11, 0.86 + lv * 0.105);
            slat.rotation.x = 0.24;
            bodyTilt.add(slat);
          }
          // Iconic warm golden-yellow front fog lamps under bumper
          const fogGeo = new THREE.BoxGeometry(0.24, 0.12, 0.08);
          const fogHaloMat = new THREE.SpriteMaterial({
            map: this.tf.getLampHaloTexture(), color: 0xfacc15, transparent: true, opacity: 0.82,
            blending: THREE.AdditiveBlending, depthWrite: false
          });
          [-0.56, 0.56].forEach(fx => {
            const fog = new THREE.Mesh(fogGeo, yellowFogMat);
            fog.position.set(fx, 0.28, -2.18); bodyTilt.add(fog);
            const fh = new THREE.Sprite(fogHaloMat);
            fh.position.set(fx, 0.28, -2.26); fh.scale.set(1.55, 1.55, 1); bodyTilt.add(fh);
          });

          for (let s = -1; s <= 1; s += 2) {
            const m = new THREE.Mesh(pg.sahinMirror, this.darkTrimMat);
            m.position.set(s * 0.94, 0.90, -0.68); m.rotation.y = s * -0.18; bodyTilt.add(m);
          }
          [-0.68, 0.68].forEach(lx => {
            const hl = new THREE.Mesh(pg.sahinHead, headMat);
            hl.position.set(lx, 0.58, -2.11); bodyTilt.add(hl);
            const tl = new THREE.Mesh(pg.sahinTail, tailMat);
            tl.position.set(lx, 0.60, 2.12); bodyTilt.add(tl);
            const halo = new THREE.Sprite(headHaloMat);
            halo.position.set(lx, 0.58, -2.22); halo.scale.set(1.85, 1.85, 1);
            bodyTilt.add(halo); headHalos.push(halo);
          });
          const slR = new THREE.Mesh(pg.sahinSigR, sigLeftMat); slR.position.set(-0.84, 0.60, 2.13); bodyTilt.add(slR);
          const srR = new THREE.Mesh(pg.sahinSigR, sigRightMat); srR.position.set(0.84, 0.60, 2.13); bodyTilt.add(srR);
          const slF = new THREE.Mesh(pg.sahinSigF, sigLeftMat); slF.position.set(-0.86, 0.58, -2.12); bodyTilt.add(slF);
          const srF = new THREE.Mesh(pg.sahinSigF, sigRightMat); srF.position.set(0.86, 0.58, -2.12); bodyTilt.add(srF);

          const rp = new THREE.Mesh(this.plateGeo, plateMat); rp.position.set(0, 0.52, 2.14); bodyTilt.add(rp);
          const fp = new THREE.Mesh(this.plateGeo, plateMat); fp.rotation.y = Math.PI; fp.position.set(0, 0.36, -2.23); bodyTilt.add(fp);

          [[-0.89, -1.28], [0.89, -1.28], [-0.89, 1.28], [0.89, 1.28]].forEach(([wx, wz]) => {
            const w = new THREE.Mesh(this.carWheelGeo, this.wheelMats);
            w.position.set(wx, 0.33, wz); root.add(w); wheels.push(w);
          });
        } else {
          // 3. Spor Civic — electric sporty coupe, aggressive front splitter, high black GT rear wing, dual exhaust
          const bodyMat = new THREE.MeshStandardMaterial({
            color: 0x1d4ed8, metalness: 0.74, roughness: 0.18, envMapIntensity: 1.15
          });
          bodyTilt.position.y = -0.04;
          bodyTilt.add(new THREE.Mesh(this.geos.coupeBody, bodyMat));
          bodyTilt.add(new THREE.Mesh(this.geos.coupeGlass, darkLimousineGlass));
          bodyTilt.add(new THREE.Mesh(this.geos.coupeRoof, this.darkTrimMat)); // black sport roof

          const skirt = new THREE.Mesh(pg.coupeSkirt, this.darkTrimMat);
          skirt.position.set(0, 0.25, 0); bodyTilt.add(skirt);
          const splitter = new THREE.Mesh(pg.coupeSplitter, this.darkTrimMat);
          splitter.position.set(0, 0.22, -2.14); bodyTilt.add(splitter);
          const redLip = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.025, 0.05), redAccentMat);
          redLip.position.set(0, 0.23, -2.26); bodyTilt.add(redLip);
          const grille = new THREE.Mesh(pg.sedanGrille, this.darkTrimMat);
          grille.position.set(0, 0.48, -2.09); bodyTilt.add(grille);

          // High black GT rear spoiler wing + twin endplates
          const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.055, 0.26), this.darkTrimMat);
          wingBlade.position.set(0, 1.12, 1.94); wingBlade.rotation.x = 0.08; bodyTilt.add(wingBlade);
          const endPlateGeo = new THREE.BoxGeometry(0.04, 0.22, 0.32);
          [-0.94, 0.94].forEach(ex => {
            const ep = new THREE.Mesh(endPlateGeo, this.darkTrimMat);
            ep.position.set(ex, 1.11, 1.94); bodyTilt.add(ep);
          });
          [-0.56, 0.56].forEach(sx => {
            const st = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.30, 0.14), this.darkTrimMat);
            st.position.set(sx, 0.96, 1.92); bodyTilt.add(st);
          });

          // Rear diffuser & dual large chrome exhaust pipes + subtle sport side accent
          const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.16, 0.14), this.darkTrimMat);
          diffuser.position.set(0, 0.27, 2.08); bodyTilt.add(diffuser);
          [-0.54, 0.54].forEach(ex => {
            const pipe = new THREE.Mesh(this.exhaustGeo, this.chromeMat);
            pipe.scale.set(1.25, 1.25, 1.2);
            pipe.position.set(ex, 0.26, 2.14); bodyTilt.add(pipe);
          });
          const rearGlowStrip = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.03, 0.05), cyanAccentMat);
          rearGlowStrip.position.set(0, 0.20, 2.09); bodyTilt.add(rearGlowStrip);

          for (let s = -1; s <= 1; s += 2) {
            const m = new THREE.Mesh(pg.sedanMirror, this.darkTrimMat);
            m.position.set(s * 0.96, 0.88, -0.58); m.rotation.y = s * -0.18; bodyTilt.add(m);
          }
          [-0.64, 0.64].forEach(lx => {
            const hl = new THREE.Mesh(pg.sedanHead, headMat);
            hl.position.set(lx, 0.57, -2.09); bodyTilt.add(hl);
            const tl = new THREE.Mesh(pg.sedanTail, tailMat);
            tl.position.set(lx, 0.68, 2.09); bodyTilt.add(tl);
            const halo = new THREE.Sprite(headHaloMat);
            halo.position.set(lx, 0.57, -2.20); halo.scale.set(2.0, 2.0, 1);
            bodyTilt.add(halo); headHalos.push(halo);
          });
          const slR = new THREE.Mesh(pg.sedanSig, sigLeftMat); slR.position.set(-0.86, 0.68, 2.10); bodyTilt.add(slR);
          const srR = new THREE.Mesh(pg.sedanSig, sigRightMat); srR.position.set(0.86, 0.68, 2.10); bodyTilt.add(srR);
          const slF = new THREE.Mesh(pg.sedanSig, sigLeftMat); slF.position.set(-0.86, 0.57, -2.09); bodyTilt.add(slF);
          const srF = new THREE.Mesh(pg.sedanSig, sigRightMat); srF.position.set(0.86, 0.57, -2.09); bodyTilt.add(srF);

          const fp = new THREE.Mesh(this.plateGeo, plateMat); fp.rotation.y = Math.PI; fp.position.set(0, 0.35, -2.14); bodyTilt.add(fp);
          const rp = new THREE.Mesh(this.plateGeo, plateMat); rp.position.set(0, 0.47, 2.14); bodyTilt.add(rp);

          [[-0.95, -1.32], [0.95, -1.32], [-0.95, 1.32], [0.95, 1.32]].forEach(([wx, wz]) => {
            const w = new THREE.Mesh(this.coupeWheelGeo, this.wheelMats);
            w.position.set(wx, 0.33, wz); root.add(w); wheels.push(w);
          });
        }

        root.visible = false;
        this.scene.add(root);
        this.rivalMeshes.push(root);
        this.rivalPool.push({
          id: sp.id,
          name: sp.name,
          plate: sp.plate,
          halfW: sp.halfW,
          halfL: sp.halfL,
          mesh: root,
          bodyTilt,
          wheels,
          tailMat,
          headMat,
          sigLeftMat,
          sigRightMat,
          headHaloMat,
          headHalos
        });
      }

      this.duel = {
        active: false,
        state: 'idle', // 'idle' | 'approach' | 'challenge' | 'racing' | 'outro_win' | 'outro_lose'
        rivalIdx: 0,
        nextCycleIdx: 0,
        activeRival: null,
        laneIdx: 3,
        targetLaneIdx: 3,
        x: CFG.LANES[3],
        z: 26,
        prevZ: 26,
        speed: 140,
        playerDist: 0,
        rivalDist: 0,
        targetDist: 2500,
        stateTimer: 0,
        lcCooldown: 0,
        lcDir: 0,
        braking: false,
        wheelRot: 0
      };
    }

    startRivalDuel(playerX, playerSpeedKmh, preferredIdx = -1) {
      if (!this.duel || this.duel.active || !this.rivalPool || !this.rivalPool.length) return false;
      const d = this.duel;
      const idx = (preferredIdx >= 0 && preferredIdx < this.rivalPool.length)
        ? preferredIdx
        : (d.nextCycleIdx % this.rivalPool.length);
      d.nextCycleIdx = (idx + 1) % this.rivalPool.length;
      d.rivalIdx = idx;
      const r = this.rivalPool[idx];
      d.activeRival = r;

      // Pick the adjacent open forward lane so the rival pulls alongside cleanly without colliding
      const playerInRight = playerX > (CFG.LANES[2] + CFG.LANES[3]) * 0.5;
      const startLane = playerInRight ? 2 : 3;
      d.laneIdx = startLane;
      d.targetLaneIdx = startLane;
      d.x = CFG.LANES[startLane];
      d.z = 24;
      d.prevZ = 24;
      d.speed = Math.max(135, (playerSpeedKmh || 100) + 46);
      d.playerDist = 0;
      d.rivalDist = 0;
      d.targetDist = 2500;
      d.stateTimer = 0;
      d.lcCooldown = 0.8;
      d.lcDir = 0;
      d.braking = false;
      d.state = 'approach';
      d.active = true;

      r.mesh.position.set(d.x, 0, d.z);
      r.bodyTilt.rotation.set(0, 0, 0);
      r.mesh.visible = true;
      return true;
    }

    stopRivalDuel() {
      if (!this.duel) return;
      if (this.duel.activeRival) {
        this.duel.activeRival.mesh.visible = false;
        this.duel.activeRival.bodyTilt.rotation.set(0, 0, 0);
      }
      this.duel.active = false;
      this.duel.state = 'idle';
      this.duel.activeRival = null;
      this.duel.playerDist = 0;
      this.duel.rivalDist = 0;
      this.duel.stateTimer = 0;
    }

    getDuelState() {
      const d = this.duel;
      const b = this._duelStateBuf;
      if (!d || !d.active || !d.activeRival) {
        b.active = false;
        b.phase = 'idle';
        b.rivalId = '';
        b.rivalName = '';
        b.rivalPlate = '';
        b.playerRatio = 0;
        b.rivalRatio = 0;
        b.remainingKm = 2.5;
        b.leadMeters = 0;
        b.rivalX = 0;
        b.rivalZ = 99;
        return b;
      }
      const tgt = Math.max(1, d.targetDist);
      b.active = true;
      b.phase = d.state;
      b.rivalId = d.activeRival.id;
      b.rivalName = d.activeRival.name;
      b.rivalPlate = d.activeRival.plate;
      b.playerRatio = M.clamp(d.playerDist / tgt, 0, 1);
      b.rivalRatio = M.clamp(d.rivalDist / tgt, 0, 1);
      b.remainingKm = Math.max(0, (tgt - Math.max(d.playerDist, d.rivalDist)) / 1000);
      b.leadMeters = d.playerDist - d.rivalDist;
      b.rivalX = d.x;
      b.rivalZ = d.z;
      return b;
    }

    // Zero-GC clearance check so the rival ALWAYS weaves realistically around traffic (NEVER clips/ghosts!)
    _isRivalLaneClear(targetLane, rivalZ, rivalHalfL, playerX) {
      const targetX = CFG.LANES[targetLane];
      // Do not side-swipe directly into the player's Egea!
      if (Math.abs(rivalZ) < 6.8 && Math.abs(playerX - targetX) < 2.65) return false;

      for (let i = 0; i < this.pool.length; i++) {
        const o = this.pool[i];
        if (!o.active || o.oncoming) continue;
        if (Math.abs(o.x - targetX) > 1.75 && o.laneIdx !== targetLane && o.targetLaneIdx !== targetLane) continue;
        const dz = o.z - rivalZ; // negative = ahead, positive = behind
        const sumL = rivalHalfL + o.type.halfL;
        if (dz > -(sumL + 22) && dz < (sumL + 15)) {
          return false;
        }
      }
      return true;
    }

    // Zero-GC helper: find closest forward traffic vehicle directly ahead in rival's lane
    _findRivalAhead(checkX, checkZ, rivalHalfL) {
      let bestDist = 999;
      let bestCar = null;
      for (let i = 0; i < this.pool.length; i++) {
        const o = this.pool[i];
        if (!o.active || o.oncoming) continue;
        if (Math.abs(o.x - checkX) > 1.55) continue;
        const gap = (checkZ - o.z) - (rivalHalfL + o.type.halfL);
        if (gap > -1.5 && gap < bestDist) {
          bestDist = gap;
          bestCar = o;
        }
      }
      this._rivalAheadBuf.car = bestCar;
      this._rivalAheadBuf.dist = bestDist;
      return this._rivalAheadBuf;
    }

    updateRivalDuel(dt, nowSec, car, playerTopKmh, isPlaying) {
      const res = this._duelResBuf;
      res.challengeStarted = false;
      res.raceStarted = false;
      res.won = false;
      res.lost = false;
      res.rivalName = '';
      res.rivalId = '';

      const d = this.duel;
      if (!d || !d.active || !d.activeRival) return res;
      const r = d.activeRival;
      res.rivalName = r.name;
      res.rivalId = r.id;

      if (!isPlaying) return res;

      d.prevZ = d.z;
      d.stateTimer += dt;
      if (d.lcCooldown > 0) d.lcCooldown = Math.max(0, d.lcCooldown - dt);

      const pSpd = Math.max(0, car.speed);
      const topKmh = Math.max(185, playerTopKmh || 225);
      const blinkOn = Math.floor(nowSec * 8) % 2 === 0;
      let hazardsOn = false;
      let flashBeams = false;
      d.braking = false;

      if (d.state === 'approach') {
        // Rapidly close from behind into the adjacent open forward lane to pull right alongside player's hood
        const playerInRight = car.x > (CFG.LANES[2] + CFG.LANES[3]) * 0.5;
        const idealLane = playerInRight ? 2 : 3;
        if (d.targetLaneIdx !== idealLane && d.z > 6) {
          d.targetLaneIdx = idealLane;
        }
        const targetSpeed = Math.max(pSpd + 48, 130);
        d.speed = M.expDamp(d.speed, targetSpeed, 5.5, dt);
        d.z += ((pSpd - d.speed) / 3.6) * dt;
        flashBeams = blinkOn;

        if (d.z <= -2.2 || d.stateTimer > 4.2) {
          d.z = M.clamp(d.z, -4.5, -1.5);
          d.state = 'challenge';
          d.stateTimer = 0;
          res.challengeStarted = true;
        }
      } else if (d.state === 'challenge') {
        // Hold alongside player's front fender for 1.65s flashing hazards (dörtlü) & headlights!
        hazardsOn = true;
        flashBeams = Math.floor(nowSec * 12) % 2 === 0;
        const desiredZ = -2.8;
        const zErr = desiredZ - d.z; // negative if we need to go more forward
        const paceSpeed = Math.max(60, pSpd - zErr * 16);
        d.speed = M.expDamp(d.speed, paceSpeed, 7.5, dt);
        d.z = M.expDamp(d.z, desiredZ, 4.5, dt);

        // Still respect any traffic ahead during challenge!
        const ahead = this._findRivalAhead(d.x, d.z, r.halfL);
        if (ahead.car && ahead.dist < 22) {
          const alt = d.targetLaneIdx === 2 ? 3 : 2;
          if (this._isRivalLaneClear(alt, d.z, r.halfL, car.x)) {
            d.targetLaneIdx = alt;
          } else {
            d.speed = Math.min(d.speed, ahead.car.speed - 2);
            d.braking = true;
          }
        }

        if (d.stateTimer >= 1.65) {
          d.state = 'racing';
          d.stateTimer = 0;
          d.playerDist = 0;
          d.rivalDist = Math.max(0, -d.z);
          res.raceStarted = true;
        }
      } else if (d.state === 'racing') {
        // Smart Stage-scaled rubber-banding: thrilling & competitive, always beatable with skill + Nitro!
        const leadMeters = d.playerDist - d.rivalDist;
        let desiredSpeed = M.clamp(topKmh * 0.87, 148, 292);
        if (leadMeters > 48) {
          desiredSpeed = M.clamp(topKmh * 0.945, 165, 308);
        } else if (leadMeters > 20) {
          desiredSpeed = M.clamp(topKmh * 0.905, 156, 298);
        } else if (leadMeters < -42) {
          desiredSpeed = M.clamp(topKmh * 0.77, 132, 260);
        } else if (leadMeters < -18) {
          desiredSpeed = M.clamp(topKmh * 0.82, 140, 275);
        }

        // Authentic Traffic Avoidance AI: check forward lane, switch smoothly when open, brake when boxed in!
        const ahead = this._findRivalAhead(d.x, d.z, r.halfL);
        if (ahead.car && ahead.dist < 46) {
          const altLane = d.targetLaneIdx === 2 ? 3 : 2;
          if (d.lcCooldown <= 0 && this._isRivalLaneClear(altLane, d.z, r.halfL, car.x)) {
            d.targetLaneIdx = altLane;
            d.lcCooldown = 1.05;
          } else if (ahead.dist < 26) {
            const safeSpd = Math.max(36, ahead.car.speed - (ahead.dist < 11 ? 10 : 3));
            if (desiredSpeed > safeSpd) {
              desiredSpeed = safeSpd;
              d.braking = true;
            }
          }
        }

        d.speed = M.expDamp(d.speed, desiredSpeed, d.braking ? 9.5 : 3.2, dt);

        // Advance both racers along the 2,500 m rolling highway duel
        d.playerDist += (pSpd / 3.6) * dt;
        d.rivalDist += (d.speed / 3.6) * dt;
        d.z = M.clamp(d.playerDist - d.rivalDist, -185, 58);

        // Hard anti-clipping safety against forward traffic so rival NEVER ghosts through any traffic car
        for (let i = 0; i < this.pool.length; i++) {
          const o = this.pool[i];
          if (!o.active || o.oncoming) continue;
          if (Math.abs(o.x - d.x) < (r.halfW + o.type.halfW + 0.25)) {
            const minSep = r.halfL + o.type.halfL + 2.8;
            const dz = d.z - o.z;
            if (dz > -minSep && dz < minSep) {
              if (dz >= 0) {
                d.z = o.z + minSep;
                d.rivalDist = d.playerDist - d.z;
                if (d.speed > o.speed) d.speed = o.speed;
                d.braking = true;
              } else {
                d.z = o.z - minSep;
                d.rivalDist = d.playerDist - d.z;
              }
            }
          }
        }

        // Check 2.5 KM finish line!
        if (d.playerDist >= d.targetDist || d.rivalDist >= d.targetDist) {
          if (d.playerDist >= d.rivalDist) {
            d.state = 'outro_win';
            d.stateTimer = 0;
            res.won = true;
          } else {
            d.state = 'outro_lose';
            d.stateTimer = 0;
            res.lost = true;
          }
        }
      } else if (d.state === 'outro_win') {
        // Player won! Rival eases off the gas and drops cleanly behind back into the pool
        d.braking = true;
        d.speed = M.expDamp(d.speed, Math.max(60, pSpd * 0.62), 3.0, dt);
        d.z += ((pSpd - d.speed) / 3.6) * dt;
        if (d.z > 46 || d.stateTimer > 3.2) {
          this.stopRivalDuel();
          return res;
        }
      } else if (d.state === 'outro_lose') {
        // Rival won! Flashes hazards (dörtlü), surges cleanly ahead, game continues without ending!
        hazardsOn = true;
        const ahead = this._findRivalAhead(d.x, d.z, r.halfL);
        if (ahead.car && ahead.dist < 38) {
          const altLane = d.targetLaneIdx === 2 ? 3 : 2;
          if (d.lcCooldown <= 0 && this._isRivalLaneClear(altLane, d.z, r.halfL, car.x)) {
            d.targetLaneIdx = altLane;
            d.lcCooldown = 0.9;
          }
        }
        d.speed = M.expDamp(d.speed, Math.max(pSpd + 45, topKmh * 0.96), 4.0, dt);
        d.z += ((pSpd - d.speed) / 3.6) * dt;
        if (d.z < -215 || d.stateTimer > 3.2) {
          this.stopRivalDuel();
          return res;
        }
      }

      // Smooth lateral lane-change glide + subtle suspension roll
      const targetX = CFG.LANES[d.targetLaneIdx];
      const diffX = targetX - d.x;
      if (Math.abs(diffX) > 0.04) {
        d.lcDir = Math.sign(diffX);
        const step = d.lcDir * Math.min(Math.abs(diffX), 4.3 * dt);
        d.x += step;
        r.bodyTilt.rotation.z = M.expDamp(r.bodyTilt.rotation.z, -d.lcDir * 0.075, 10, dt);
      } else {
        d.x = targetX;
        d.laneIdx = d.targetLaneIdx;
        d.lcDir = 0;
        r.bodyTilt.rotation.z = M.expDamp(r.bodyTilt.rotation.z, 0, 10, dt);
      }

      // Gentle player-vs-rival side bumper cushion so the two cars never visually intersect during door-to-door racing
      const zOverlap = Math.abs(d.z) < (CFG.PLAYER_HALF_L + r.halfL - 0.15);
      const minSideX = CFG.PLAYER_HALF_W + r.halfW + 0.18;
      if (zOverlap && Math.abs(d.x - car.x) < minSideX) {
        const pushDir = d.x >= car.x ? 1 : -1;
        d.x = M.clamp(car.x + pushDir * minSideX, CFG.LANES[2] - 0.35, CFG.LANES[3] + 0.35);
      }

      // Visual sync: wheels, lights, hazards, high-beam challenge flash
      r.mesh.position.set(d.x, 0, d.z);
      d.wheelRot -= (Math.max(25, d.speed) / 3.6) * dt / 0.33;
      for (let w = 0; w < r.wheels.length; w++) r.wheels[w].rotation.x = d.wheelRot;

      r.tailMat.color.setHex(d.braking ? 0xff2222 : 0xb91c1c);
      r.headMat.color.setHex(flashBeams ? 0xffffff : 0xe2f2ff);
      r.headHaloMat.opacity = flashBeams ? 0.96 : 0.62;
      const sigL = (hazardsOn && blinkOn) || (d.lcDir < 0 && blinkOn);
      const sigR = (hazardsOn && blinkOn) || (d.lcDir > 0 && blinkOn);
      r.sigLeftMat.color.setHex(sigL ? 0xffa500 : 0x451a03);
      r.sigRightMat.color.setHex(sigR ? 0xffa500 : 0x451a03);

      return res;
    }

    // ==================== 2. 24-VEHICLE OBJECT POOL CONSTRUCTION ====================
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
      const id = POOL_BLUEPRINT[index % POOL_BLUEPRINT.length];
      return this.typeMap[id] || CFG.TRAFFIC_TYPES[0];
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
      const tailMat = new THREE.MeshBasicMaterial({ color: 0x991b1b, toneMapped: false });
      const sigLeftMat = new THREE.MeshBasicMaterial({ color: 0x451a03, toneMapped: false });
      const sigRightMat = new THREE.MeshBasicMaterial({ color: 0x451a03, toneMapped: false });
      const wheels = [];
      const headMeshes = [];

      const hw = typeDef.halfW;
      const hl = typeDef.halfL;
      const pg = this.pGeos;

      // Ground contact blob shadow (uses shared unit PlaneGeometry)
      const shadowMesh = new THREE.Mesh(this.shadowUnitGeo, this.shadowMat);
      shadowMesh.scale.set(hw * 2.55, hl * 2.38, 1);
      shadowMesh.rotation.x = -Math.PI / 2;
      shadowMesh.position.y = 0.02;
      root.add(shadowMesh);

      const plateMat = typeDef.id === 'taxi'
        ? this.taxiPlateMats[index % this.taxiPlateMats.length]
        : this.plateMats[index % this.plateMats.length];

      const addSideMirrors = (geo, mx, my, mz) => {
        for (let s = -1; s <= 1; s += 2) {
          const mirror = new THREE.Mesh(geo, bodyMat);
          mirror.position.set(s * mx, my, mz);
          mirror.rotation.y = s * -0.18;
          bodyTilt.add(mirror);
        }
      };

      if (typeDef.id === 'long_tir') {
        // 1M+ Uzun Şehirlerarası TIR (12.0m = 2.75x sedan length, tractor + 9.45m long trailer + glowing night contours!)
        bodyTilt.add(new THREE.Mesh(this.geos.longTirCab, bodyMat));
        bodyTilt.add(new THREE.Mesh(this.geos.longTirFairing, bodyMat));

        const cabGlass = new THREE.Mesh(pg.truckCabGlass, this.glassMat);
        cabGlass.position.set(0, 2.14, -5.82); cabGlass.rotation.x = 0.15; bodyTilt.add(cabGlass);
        const cabSideGlass = new THREE.Mesh(pg.truckCabSideGlass, this.glassMat);
        cabSideGlass.position.set(0, 2.12, -4.96); bodyTilt.add(cabSideGlass);
        const sunVisor = new THREE.Mesh(pg.truckVisor, this.darkTrimMat);
        sunVisor.position.set(0, 2.62, -5.90); sunVisor.rotation.x = 0.25; bodyTilt.add(sunVisor);
        const grille = new THREE.Mesh(pg.truckGrille, this.darkTrimMat);
        grille.position.set(0, 1.15, -5.91); bodyTilt.add(grille);
        [0.95, 1.15, 1.35].forEach(gy => {
          const bar = new THREE.Mesh(pg.truckGBar, this.chromeMat);
          bar.position.set(0, gy, -5.92); bodyTilt.add(bar);
        });
        [-1.26, 1.26].forEach(mx => {
          const mGlass = new THREE.Mesh(pg.truckMirror, this.darkTrimMat);
          mGlass.position.set(mx, 2.10, -5.70); bodyTilt.add(mGlass);
        });

        // 9.45m long intercity cargo trailer
        const trailer = new THREE.Mesh(pg.longTirTrailer, this.cargoMat);
        trailer.position.set(0, 2.18, 1.18); bodyTilt.add(trailer);
        [0.74, 3.64].forEach(ry => {
          const rail = new THREE.Mesh(pg.longTirRail, this.chromeMat);
          rail.position.set(0, ry, 1.18); bodyTilt.add(rail);
        });
        // Bright amber side-marker lights along full 9.45m trailer for instant night-highway length readability!
        [-1.16, 1.16].forEach(ux => {
          const guard = new THREE.Mesh(pg.longTirGuard, this.chromeMat);
          guard.position.set(ux, 0.48, -0.35); bodyTilt.add(guard);
          [-3.0, -1.2, 0.6, 2.4, 4.2, 5.45].forEach(mz => {
            const mk = new THREE.Mesh(pg.truckMarker, this.amberMarkerMat);
            mk.position.set(ux * 1.04, 0.80, mz); bodyTilt.add(mk);
          });
        });

        // Rear door + glowing red night contour frame (high-visibility intercity TIR signature!)
        const rearDoor = new THREE.Mesh(pg.truckRearDoor, this.truckRearMat);
        rearDoor.position.set(0, 2.18, 5.91); bodyTilt.add(rearDoor);
        [-1.16, 1.16].forEach(cx => {
          const cv = new THREE.Mesh(pg.longTirContourV, this.redContourMat);
          cv.position.set(cx, 2.18, 5.93); bodyTilt.add(cv);
        });
        [3.62, 0.78].forEach(cy => {
          const ch = new THREE.Mesh(pg.longTirContourH, this.redContourMat);
          ch.position.set(0, cy, 5.93); bodyTilt.add(ch);
        });

        const chassisBeam = new THREE.Mesh(pg.longTirChassis, this.darkTrimMat);
        chassisBeam.position.set(0, 0.56, 0.02); bodyTilt.add(chassisBeam);

        // 5 heavy axles (10 rotating wheels: 2 tractor + 3 rear trailer axles)
        [[-1.14, -4.65], [1.14, -4.65], [-1.14, -3.10], [1.14, -3.10],
         [-1.14, 2.35], [1.14, 2.35], [-1.14, 3.65], [1.14, 3.65], [-1.14, 4.95], [1.14, 4.95]].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(this.truckWheelGeo, this.wheelMats);
          w.position.set(wx, 0.46, wz); root.add(w); wheels.push(w);
          const arch = new THREE.Mesh(this.truckArchGeo, this.darkTrimMat);
          arch.position.set(Math.sign(wx) * 1.16, 0.48, wz); bodyTilt.add(arch);
        });

        const rp = new THREE.Mesh(this.plateGeo, plateMat);
        rp.position.set(0, 0.56, 5.93); bodyTilt.add(rp);
        const fp = new THREE.Mesh(this.plateGeo, plateMat);
        fp.rotation.y = Math.PI; fp.position.set(0, 0.56, -5.96); bodyTilt.add(fp);

        [-0.88, 0.88].forEach(lx => {
          const tl = new THREE.Mesh(pg.truckTail, tailMat);
          tl.position.set(lx, 0.62, 5.92); bodyTilt.add(tl);
          const hlm = new THREE.Mesh(pg.truckHead, this.headMat);
          hlm.position.set(lx, 0.80, -5.93); bodyTilt.add(hlm);
          headMeshes.push(hlm);
        });
        const slR = new THREE.Mesh(pg.truckSig, sigLeftMat); slR.position.set(-1.10, 0.62, 5.92); bodyTilt.add(slR);
        const srR = new THREE.Mesh(pg.truckSig, sigRightMat); srR.position.set(1.10, 0.62, 5.92); bodyTilt.add(srR);
        const slF = new THREE.Mesh(pg.truckSig, sigLeftMat); slF.position.set(-1.10, 0.80, -5.93); bodyTilt.add(slF);
        const srF = new THREE.Mesh(pg.truckSig, sigRightMat); srF.position.set(1.10, 0.80, -5.93); bodyTilt.add(srF);
      } else if (typeDef.id === 'truck') {
        bodyTilt.add(new THREE.Mesh(this.geos.truckCab, bodyMat));
        bodyTilt.add(new THREE.Mesh(this.geos.truckFairing, bodyMat));

        const cabGlass = new THREE.Mesh(pg.truckCabGlass, this.glassMat);
        cabGlass.position.set(0, 2.08, -3.96);
        cabGlass.rotation.x = 0.15;
        bodyTilt.add(cabGlass);

        const cabSideGlass = new THREE.Mesh(pg.truckCabSideGlass, this.glassMat);
        cabSideGlass.position.set(0, 2.06, -3.15);
        bodyTilt.add(cabSideGlass);

        const sunVisor = new THREE.Mesh(pg.truckVisor, this.darkTrimMat);
        sunVisor.position.set(0, 2.54, -4.04);
        sunVisor.rotation.x = 0.25;
        bodyTilt.add(sunVisor);

        const grille = new THREE.Mesh(pg.truckGrille, this.darkTrimMat);
        grille.position.set(0, 1.12, -4.05);
        bodyTilt.add(grille);
        [0.92, 1.12, 1.32].forEach(gy => {
          const bar = new THREE.Mesh(pg.truckGBar, this.chromeMat);
          bar.position.set(0, gy, -4.06);
          bodyTilt.add(bar);
        });

        [-1.24, 1.24].forEach(mx => {
          const mGlass = new THREE.Mesh(pg.truckMirror, this.darkTrimMat);
          mGlass.position.set(mx, 2.05, -3.86);
          bodyTilt.add(mGlass);
        });

        const trailer = new THREE.Mesh(pg.truckTrailer, this.cargoMat);
        trailer.position.set(0, 2.12, 1.14);
        bodyTilt.add(trailer);

        [0.74, 3.52].forEach(ry => {
          const rail = new THREE.Mesh(pg.truckRail, this.chromeMat);
          rail.position.set(0, ry, 1.14);
          bodyTilt.add(rail);
        });
        [-1.14, 1.14].forEach(ux => {
          const guard = new THREE.Mesh(pg.truckGuard, this.chromeMat);
          guard.position.set(ux, 0.46, -0.55);
          bodyTilt.add(guard);
          [-1.1, 0.8, 2.9].forEach(mz => {
            const mk = new THREE.Mesh(pg.truckMarker, this.amberMarkerMat);
            mk.position.set(ux * 1.03, 0.78, mz);
            bodyTilt.add(mk);
          });
        });

        const rearDoor = new THREE.Mesh(pg.truckRearDoor, this.truckRearMat);
        rearDoor.position.set(0, 2.12, 4.145);
        bodyTilt.add(rearDoor);

        const chassisBeam = new THREE.Mesh(pg.truckChassis, this.darkTrimMat);
        chassisBeam.position.set(0, 0.56, 0.02);
        bodyTilt.add(chassisBeam);

        [[-1.13, -2.85], [1.13, -2.85], [-1.13, 1.32], [1.13, 1.32], [-1.13, 2.82], [1.13, 2.82]].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(this.truckWheelGeo, this.wheelMats);
          w.position.set(wx, 0.46, wz);
          root.add(w);
          wheels.push(w);
          const arch = new THREE.Mesh(this.truckArchGeo, this.darkTrimMat);
          arch.position.set(Math.sign(wx) * 1.15, 0.48, wz);
          bodyTilt.add(arch);
        });

        const rp = new THREE.Mesh(this.plateGeo, plateMat);
        rp.position.set(0, 0.56, 4.15);
        bodyTilt.add(rp);
        const fp = new THREE.Mesh(this.plateGeo, plateMat);
        fp.rotation.y = Math.PI;
        fp.position.set(0, 0.56, -4.11);
        bodyTilt.add(fp);

        [-0.86, 0.86].forEach(lx => {
          const tl = new THREE.Mesh(pg.truckTail, tailMat);
          tl.position.set(lx, 0.62, 4.14);
          bodyTilt.add(tl);
          const hlm = new THREE.Mesh(pg.truckHead, this.headMat);
          hlm.position.set(lx, 0.78, -4.07);
          bodyTilt.add(hlm);
          headMeshes.push(hlm);
        });
        const slR = new THREE.Mesh(pg.truckSig, sigLeftMat);
        slR.position.set(-1.08, 0.62, 4.14); bodyTilt.add(slR);
        const srR = new THREE.Mesh(pg.truckSig, sigRightMat);
        srR.position.set(1.08, 0.62, 4.14); bodyTilt.add(srR);
        const slF = new THREE.Mesh(pg.truckSig, sigLeftMat);
        slF.position.set(-1.08, 0.78, -4.07); bodyTilt.add(slF);
        const srF = new THREE.Mesh(pg.truckSig, sigRightMat);
        srF.position.set(1.08, 0.78, -4.07); bodyTilt.add(srF);
      } else if (typeDef.id === 'minibus') {
        bodyTilt.add(new THREE.Mesh(this.geos.vanBody, bodyMat));
        bodyTilt.add(new THREE.Mesh(this.geos.vanGlass, this.glassMat));

        const stripe = new THREE.Mesh(pg.vanStripe, this.minibusStripeMat);
        stripe.position.set(0, 0.88, 0.04);
        bodyTilt.add(stripe);

        const dolmusBoard = new THREE.Mesh(pg.vanBoard, [
          this.darkTrimMat, this.darkTrimMat, this.darkTrimMat, this.darkTrimMat, this.dolmusSignMat, this.dolmusSignMat
        ]);
        dolmusBoard.position.set(0, 2.11, -1.78);
        bodyTilt.add(dolmusBoard);

        const roofHatch = new THREE.Mesh(pg.vanHatch, this.darkTrimMat);
        roofHatch.position.set(0, 2.05, 0.35);
        bodyTilt.add(roofHatch);

        const bumper = new THREE.Mesh(pg.vanBumper, this.darkTrimMat);
        bumper.position.set(0, 0.40, 0.0);
        bodyTilt.add(bumper);

        const grille = new THREE.Mesh(pg.vanGrille, this.darkTrimMat);
        grille.position.set(0, 0.76, -2.76);
        bodyTilt.add(grille);
        const gBar = new THREE.Mesh(pg.vanGBar, this.chromeMat);
        gBar.position.set(0, 0.80, -2.77);
        bodyTilt.add(gBar);

        addSideMirrors(pg.vanMirror, 1.12, 1.38, -1.96);

        [[-1.02, -1.72], [1.02, -1.72], [-1.02, 1.72], [1.02, 1.72]].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(this.carWheelGeo, this.wheelMats);
          w.position.set(wx, 0.35, wz);
          root.add(w);
          wheels.push(w);
          const arch = new THREE.Mesh(this.carArchGeo, this.darkTrimMat);
          arch.position.set(Math.sign(wx) * 1.00, 0.38, wz);
          bodyTilt.add(arch);
        });

        const rp = new THREE.Mesh(this.plateGeo, plateMat);
        rp.position.set(0, 0.60, 2.83); bodyTilt.add(rp);
        const fp = new THREE.Mesh(this.plateGeo, plateMat);
        fp.rotation.y = Math.PI; fp.position.set(0, 0.48, -2.84); bodyTilt.add(fp);

        [-0.82, 0.82].forEach(lx => {
          const tl = new THREE.Mesh(pg.vanTail, tailMat);
          tl.position.set(lx, 0.98, 2.79); bodyTilt.add(tl);
          const hlm = new THREE.Mesh(pg.vanHead, this.headMat);
          hlm.position.set(lx, 0.80, -2.77); bodyTilt.add(hlm);
          headMeshes.push(hlm);
        });
        const slR = new THREE.Mesh(pg.vanSigR, sigLeftMat);
        slR.position.set(-0.82, 0.62, 2.79); bodyTilt.add(slR);
        const srR = new THREE.Mesh(pg.vanSigR, sigRightMat);
        srR.position.set(0.82, 0.62, 2.79); bodyTilt.add(srR);
        const slF = new THREE.Mesh(pg.vanSigF, sigLeftMat);
        slF.position.set(-0.94, 0.78, -2.77); bodyTilt.add(slF);
        const srF = new THREE.Mesh(pg.vanSigF, sigRightMat);
        srF.position.set(0.94, 0.78, -2.77); bodyTilt.add(srF);
      } else if (typeDef.id === 'doblo') {
        bodyTilt.add(new THREE.Mesh(this.geos.dobloBody, bodyMat));
        bodyTilt.add(new THREE.Mesh(this.geos.dobloGlass, this.glassMat));

        [-0.74, 0.74].forEach(rx => {
          const rail = new THREE.Mesh(pg.dobloRail, this.darkTrimMat);
          rail.position.set(rx, 1.80, 0.45); bodyTilt.add(rail);
        });
        const sideRub = new THREE.Mesh(pg.dobloRub, this.darkTrimMat);
        sideRub.position.set(0, 0.44, 0); bodyTilt.add(sideRub);

        const rearSeam = new THREE.Mesh(pg.dobloSeam, this.darkTrimMat);
        rearSeam.position.set(0, 1.04, 2.22); bodyTilt.add(rearSeam);
        const grille = new THREE.Mesh(pg.dobloGrille, this.darkTrimMat);
        grille.position.set(0, 0.62, -2.22); bodyTilt.add(grille);

        addSideMirrors(pg.dobloMirror, 1.04, 1.18, -1.16);

        [[-0.94, -1.36], [0.94, -1.36], [-0.94, 1.38], [0.94, 1.38]].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(this.carWheelGeo, this.wheelMats);
          w.position.set(wx, 0.34, wz);
          root.add(w);
          wheels.push(w);
          const arch = new THREE.Mesh(this.carArchGeo, this.darkTrimMat);
          arch.position.set(Math.sign(wx) * 0.94, 0.36, wz);
          bodyTilt.add(arch);
        });

        const rp = new THREE.Mesh(this.plateGeo, plateMat);
        rp.position.set(0, 0.56, 2.25); bodyTilt.add(rp);
        const fp = new THREE.Mesh(this.plateGeo, plateMat);
        fp.rotation.y = Math.PI; fp.position.set(0, 0.42, -2.26); bodyTilt.add(fp);

        [-0.80, 0.80].forEach(lx => {
          const tl = new THREE.Mesh(pg.dobloTail, tailMat);
          tl.position.set(lx, 1.02, 2.23); bodyTilt.add(tl);
          const hlm = new THREE.Mesh(pg.dobloHead, this.headMat);
          hlm.position.set(lx, 0.72, -2.21); bodyTilt.add(hlm);
          headMeshes.push(hlm);
        });
        const slR = new THREE.Mesh(pg.dobloSigR, sigLeftMat);
        slR.position.set(-0.80, 0.68, 2.23); bodyTilt.add(slR);
        const srR = new THREE.Mesh(pg.dobloSigR, sigRightMat);
        srR.position.set(0.80, 0.68, 2.23); bodyTilt.add(srR);
        const slF = new THREE.Mesh(pg.dobloSigF, sigLeftMat);
        slF.position.set(-0.88, 0.68, -2.21); bodyTilt.add(slF);
        const srF = new THREE.Mesh(pg.dobloSigF, sigRightMat);
        srF.position.set(0.88, 0.68, -2.21); bodyTilt.add(srF);
      } else if (typeDef.id === 'sahin') {
        bodyTilt.add(new THREE.Mesh(this.geos.sahinBody, bodyMat));
        bodyTilt.add(new THREE.Mesh(this.geos.sahinGlass, this.glassMat));
        bodyTilt.add(new THREE.Mesh(this.geos.sahinRoof, bodyMat));

        const fBump = new THREE.Mesh(pg.sahinBump, this.darkTrimMat);
        fBump.position.set(0, 0.36, -2.11); bodyTilt.add(fBump);
        const rBump = new THREE.Mesh(pg.sahinBump, this.darkTrimMat);
        rBump.position.set(0, 0.36, 2.11); bodyTilt.add(rBump);
        const sideStrip = new THREE.Mesh(pg.sahinStrip, this.darkTrimMat);
        sideStrip.position.set(0, 0.56, 0); bodyTilt.add(sideStrip);

        const grille = new THREE.Mesh(pg.sahinGrille, this.darkTrimMat);
        grille.position.set(0, 0.58, -2.11); bodyTilt.add(grille);
        const tBadge = new THREE.Mesh(pg.sahinBadge, this.chromeMat);
        tBadge.position.set(0, 0.58, -2.12); bodyTilt.add(tBadge);

        addSideMirrors(pg.sahinMirror, 0.94, 0.90, -0.68);

        [[-0.89, -1.28], [0.89, -1.28], [-0.89, 1.28], [0.89, 1.28]].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(this.carWheelGeo, this.wheelMats);
          w.position.set(wx, 0.33, wz);
          root.add(w);
          wheels.push(w);
        });

        const rp = new THREE.Mesh(this.plateGeo, plateMat);
        rp.position.set(0, 0.52, 2.13); bodyTilt.add(rp);
        const fp = new THREE.Mesh(this.plateGeo, plateMat);
        fp.rotation.y = Math.PI; fp.position.set(0, 0.36, -2.22); bodyTilt.add(fp);

        [-0.68, 0.68].forEach(lx => {
          const hlm = new THREE.Mesh(pg.sahinHead, this.headMat);
          hlm.position.set(lx, 0.58, -2.11); bodyTilt.add(hlm);
          headMeshes.push(hlm);
          const tl = new THREE.Mesh(pg.sahinTail, tailMat);
          tl.position.set(lx, 0.60, 2.12); bodyTilt.add(tl);
        });
        const slR = new THREE.Mesh(pg.sahinSigR, sigLeftMat);
        slR.position.set(-0.84, 0.60, 2.12); bodyTilt.add(slR);
        const srR = new THREE.Mesh(pg.sahinSigR, sigRightMat);
        srR.position.set(0.84, 0.60, 2.12); bodyTilt.add(srR);
        const slF = new THREE.Mesh(pg.sahinSigF, sigLeftMat);
        slF.position.set(-0.86, 0.58, -2.11); bodyTilt.add(slF);
        const srF = new THREE.Mesh(pg.sahinSigF, sigRightMat);
        srF.position.set(0.86, 0.58, -2.11); bodyTilt.add(srF);
      } else {
        const isCoupe = typeDef.id === 'coupe';
        const isTaxi = typeDef.id === 'taxi';
        const halfLen = isCoupe ? 2.08 : 2.15;

        bodyTilt.add(new THREE.Mesh(isCoupe ? this.geos.coupeBody : this.geos.sedanBody, bodyMat));
        bodyTilt.add(new THREE.Mesh(isCoupe ? this.geos.coupeGlass : this.geos.sedanGlass, this.glassMat));
        bodyTilt.add(new THREE.Mesh(isCoupe ? this.geos.coupeRoof : this.geos.sedanRoof, bodyMat));

        const skirt = new THREE.Mesh(isCoupe ? pg.coupeSkirt : pg.sedanSkirt, this.darkTrimMat);
        skirt.position.set(0, 0.28, 0); bodyTilt.add(skirt);

        const grille = new THREE.Mesh(pg.sedanGrille, this.darkTrimMat);
        grille.position.set(0, isCoupe ? 0.48 : 0.56, -halfLen - 0.01); bodyTilt.add(grille);
        const grilleChrome = new THREE.Mesh(pg.sedanGrilleChrome, this.chromeMat);
        grilleChrome.position.set(0, isCoupe ? 0.52 : 0.60, -halfLen - 0.015); bodyTilt.add(grilleChrome);

        addSideMirrors(pg.sedanMirror, 0.96, isCoupe ? 0.88 : 0.96, -0.58);

        const trunkBar = new THREE.Mesh(pg.trunkBar, this.chromeMat);
        trunkBar.position.set(0, isCoupe ? 0.72 : 0.76, halfLen + 0.015); bodyTilt.add(trunkBar);
        const exhaustXs = isCoupe ? [-0.52, 0.52] : [0.54];
        exhaustXs.forEach(ex => {
          const pipe = new THREE.Mesh(this.exhaustGeo, this.chromeMat);
          pipe.position.set(ex, 0.26, halfLen + 0.04); bodyTilt.add(pipe);
        });

        if (isCoupe) {
          const splitter = new THREE.Mesh(pg.coupeSplitter, this.darkTrimMat);
          splitter.position.set(0, 0.23, -halfLen - 0.04); bodyTilt.add(splitter);
          const wing = new THREE.Mesh(pg.coupeWing, this.darkTrimMat);
          wing.position.set(0, 1.02, halfLen - 0.18); bodyTilt.add(wing);
          [-0.58, 0.58].forEach(sx => {
            const strut = new THREE.Mesh(pg.coupeStrut, this.darkTrimMat);
            strut.position.set(sx, 0.91, halfLen - 0.20); bodyTilt.add(strut);
          });
        }

        if (isTaxi) {
          const checkSide = new THREE.Mesh(pg.taxiCheck, this.taxiCheckMat);
          checkSide.position.set(0, 0.64, 0.04); bodyTilt.add(checkSide);
          const sign = new THREE.Mesh(pg.taxiSign, [
            this.darkTrimMat, this.darkTrimMat, this.darkTrimMat, this.darkTrimMat, this.taxiSignMat, this.taxiSignMat
          ]);
          sign.position.set(0, 1.50, 0.12); bodyTilt.add(sign);
        }

        const wGeo = isCoupe ? this.coupeWheelGeo : this.carWheelGeo;
        const wZ = isCoupe ? 1.30 : 1.34;
        [[-0.93, -wZ], [0.93, -wZ], [-0.93, wZ], [0.93, wZ]].forEach(([wx, wz]) => {
          const w = new THREE.Mesh(wGeo, this.wheelMats);
          w.position.set(wx, 0.34, wz);
          root.add(w);
          wheels.push(w);
          const arch = new THREE.Mesh(this.carArchGeo, this.darkTrimMat);
          arch.position.set(Math.sign(wx) * 0.92, 0.36, wz);
          bodyTilt.add(arch);
        });

        const rp = new THREE.Mesh(this.plateGeo, plateMat);
        rp.position.set(0, 0.48, halfLen + 0.035); bodyTilt.add(rp);
        const fp = new THREE.Mesh(this.plateGeo, plateMat);
        fp.rotation.y = Math.PI; fp.position.set(0, 0.38, -halfLen - 0.035); bodyTilt.add(fp);

        const lightY = isCoupe ? 0.68 : 0.72;
        const headY = isCoupe ? 0.56 : 0.63;
        [-0.65, 0.65].forEach(lx => {
          const tl = new THREE.Mesh(pg.sedanTail, tailMat);
          tl.position.set(lx, lightY, halfLen + 0.015); bodyTilt.add(tl);
          const hlm = new THREE.Mesh(pg.sedanHead, this.headMat);
          hlm.position.set(lx, headY, -halfLen - 0.01); bodyTilt.add(hlm);
          headMeshes.push(hlm);
        });

        const slR = new THREE.Mesh(pg.sedanSig, sigLeftMat);
        slR.position.set(-0.84, lightY - 0.09, halfLen + 0.015); bodyTilt.add(slR);
        const srR = new THREE.Mesh(pg.sedanSig, sigRightMat);
        srR.position.set(0.84, lightY - 0.09, halfLen + 0.015); bodyTilt.add(srR);
        const slF = new THREE.Mesh(pg.sedanSig, sigLeftMat);
        slF.position.set(-0.84, headY, -halfLen - 0.01); bodyTilt.add(slF);
        const srF = new THREE.Mesh(pg.sedanSig, sigRightMat);
        srF.position.set(0.84, headY, -halfLen - 0.01); bodyTilt.add(srF);
      }

      let undercoverLights = null;
      if (typeDef.id === 'undercover') {
        // Dark limo-tinted stealth sedan + subtle roof whip antenna + concealed grille & rear-window strobes!
        bodyMat.metalness = 0.78;
        bodyMat.roughness = 0.18;
        bodyTilt.children.forEach(ch => {
          if (ch.material === this.glassMat) ch.material = this.undercoverGlassMat;
        });

        // Subtle roof whip antenna (visual tell for eagle-eyed E-90 drivers!)
        const antenna = new THREE.Mesh(pg.undercoverAntenna, this.darkTrimMat);
        antenna.position.set(0, 1.61, 0.56);
        antenna.rotation.x = -0.18;
        bodyTilt.add(antenna);

        // Concealed Red & Blue Strobe Group (hidden until player blows past at >= 150 km/h or near-misses!)
        const strobeGroup = new THREE.Group();
        strobeGroup.visible = false;
        const ucRedMat = new THREE.MeshBasicMaterial({ color: 0xff1e1e, toneMapped: false });
        const ucBlueMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false });
        const ucRedHaloMat = new THREE.SpriteMaterial({
          map: this.tf.getLampHaloTexture(), color: 0xff2222, transparent: true, opacity: 0.92,
          blending: THREE.AdditiveBlending, depthWrite: false
        });
        const ucBlueHaloMat = new THREE.SpriteMaterial({
          map: this.tf.getLampHaloTexture(), color: 0x38bdf8, transparent: true, opacity: 0.92,
          blending: THREE.AdditiveBlending, depthWrite: false
        });

        // Front grille hidden strobes
        const fgRed = new THREE.Mesh(pg.undercoverStrobe, ucRedMat);
        fgRed.position.set(-0.28, 0.57, -2.18); strobeGroup.add(fgRed);
        const fgBlue = new THREE.Mesh(pg.undercoverStrobe, ucBlueMat);
        fgBlue.position.set(0.28, 0.57, -2.18); strobeGroup.add(fgBlue);

        // Rear-window deck hidden strobes (immediately visible in mirrors / as you fly past!)
        const rwRed = new THREE.Mesh(pg.undercoverStrobe, ucRedMat);
        rwRed.position.set(-0.34, 1.08, 1.18); strobeGroup.add(rwRed);
        const rwBlue = new THREE.Mesh(pg.undercoverStrobe, ucBlueMat);
        rwBlue.position.set(0.34, 1.08, 1.18); strobeGroup.add(rwBlue);

        const rHalo = new THREE.Sprite(ucRedHaloMat);
        rHalo.position.set(-0.36, 1.16, 1.18); rHalo.scale.set(2.3, 2.3, 1); strobeGroup.add(rHalo);
        const bHalo = new THREE.Sprite(ucBlueHaloMat);
        bHalo.position.set(0.36, 1.16, 1.18); bHalo.scale.set(2.3, 2.3, 1); strobeGroup.add(bHalo);
        const rHaloF = new THREE.Sprite(ucRedHaloMat);
        rHaloF.position.set(-0.30, 0.60, -2.26); rHaloF.scale.set(2.0, 2.0, 1); strobeGroup.add(rHaloF);
        const bHaloF = new THREE.Sprite(ucBlueHaloMat);
        bHaloF.position.set(0.30, 0.60, -2.26); bHaloF.scale.set(2.0, 2.0, 1); strobeGroup.add(bHaloF);

        bodyTilt.add(strobeGroup);
        undercoverLights = { group: strobeGroup, redMat: ucRedMat, blueMat: ucBlueMat, redHaloMat: ucRedHaloMat, blueHaloMat: ucBlueHaloMat };
      }

      const headHalos = [];
      [-hw * 0.68, hw * 0.68].forEach(hx => {
        const sp = new THREE.Sprite(this.headHaloMat);
        sp.position.set(hx, 0.72, -hl - 0.15);
        sp.scale.set(1.8, 1.8, 1);
        bodyTilt.add(sp);
        headHalos.push(sp);
      });

      return { root, bodyTilt, bodyMat, shadowMesh, tailMat, sigLeftMat, sigRightMat, wheels, headHalos, headMeshes, undercoverLights };
    }

    _buildPool() {
      for (let i = 0; i < this.POOL_SIZE; i++) {
        const typeDef = this._pickTypeByIndex(i);
        const parts = this._buildVehicleMesh(typeDef, i);
        parts.root.visible = false;
        this.scene.add(parts.root);
        this.createdMeshesCount++;

        this.pool.push({
          index: i,
          active: false,
          type: typeDef,
          mesh: parts.root,
          bodyTilt: parts.bodyTilt,
          bodyMat: parts.bodyMat,
          shadowMesh: parts.shadowMesh,
          tailMat: parts.tailMat,
          sigLeftMat: parts.sigLeftMat,
          sigRightMat: parts.sigRightMat,
          wheels: parts.wheels,
          headHalos: parts.headHalos,
          headMeshes: parts.headMeshes,
          undercoverLights: parts.undercoverLights || null,
          undercoverTriggered: false,
          laneIdx: 2,
          targetLaneIdx: 2,
          x: CFG.LANES[2],
          z: -390,
          prevZ: -390,
          speed: 75,
          baseSpeed: 75,
          oncoming: false,
          braking: false,
          // Lane change state machine: 'none' | 'signaling' | 'changing'
          lcState: 'none',
          lcDir: 0,
          lcTimer: 0,
          lcCooldown: 4,
          lcForcedByPlayer: false,
          lcLedLevel: 0,
          isYieldScenario: false,
          stubborn: false,
          stubbornChecked: false,
          stubbornRefused: false,
          brakeFlashTimer: 0,
          patternTag: '',
          hazardTimer: 0,
          flashBackTimer: 0,
          nearMissed: false,
          honkCooldown: 0,
          wheelRot: 0
        });
      }
    }

    // Pull a matching inactive vehicle from the Object Pool (zero allocations!)
    _acquireFromPool(preferredTypes) {
      const start = Math.floor(this._rand() * this.POOL_SIZE);
      if (preferredTypes && preferredTypes.length > 0) {
        // Pick a random preferred type first for variety, then scan remaining preferred types
        const tStart = Math.floor(this._rand() * preferredTypes.length);
        for (let tOff = 0; tOff < preferredTypes.length; tOff++) {
          const wantId = preferredTypes[(tStart + tOff) % preferredTypes.length];
          for (let k = 0; k < this.POOL_SIZE; k++) {
            const tc = this.pool[(start + k) % this.POOL_SIZE];
            if (!tc.active && tc.type.id === wantId) return tc;
          }
        }
      }
      // Fallback to any inactive regular slot (NEVER accidentally pull 1M+ 'undercover' or 'long_tir' unless explicitly requested!)
      for (let k = 0; k < this.POOL_SIZE; k++) {
        const tc = this.pool[(start + k) % this.POOL_SIZE];
        if (!tc.active && tc.type.id !== 'undercover' && tc.type.id !== 'long_tir') return tc;
      }
      return null;
    }

    _rand() {
      return this._rng ? this._rng() : Math.random();
    }

    setOnlineSync(enabled, seed = 0) {
      if (enabled) {
        this.onlineMode = true;
        this._onlineSeed = (Number(seed) >>> 0) || 1;
        this._rng = createMulberry32(this._onlineSeed);
        this.endgamePhase = 0;
      } else {
        this.onlineMode = false;
        this._onlineSeed = 0;
        this._rng = null;
      }
    }

    setEndgamePhase(phase) {
      this.endgamePhase = this.onlineMode ? 0 : Math.max(0, Math.floor(Number(phase) || 0));
    }

    // Developer / verification helper: spawns a pooled 1M+ Undercover Police and/or 12m Long TIR cleanly ahead
    spawnTestThreat(kind, car) {
      const pSpd = Math.max(85, (car && car.speed) || 120);
      const out = { undercover: false, longTir: false };
      if (kind === 'undercover' || kind === 'both') {
        const uc = this._activateVehicle(3, LANE_TYPES_UNDERCOVER_ONLY, -54, 8, pSpd, {
          speedMin: 76, speedMax: 84, tag: 'undercover_test', fixedZ: true
        }) || this._activateVehicle(3, LANE_TYPES_UNDERCOVER_ONLY, -82, 8, pSpd, {
          speedMin: 76, speedMax: 84, tag: 'undercover_test'
        });
        if (uc) {
          this.director.undercoverSpawns++;
          out.undercover = true;
        }
      }
      if (kind === 'long_tir' || kind === 'both') {
        const zTir = kind === 'both' ? -128 : -88;
        const tir = this._activateVehicle(3, LANE_TYPES_LONG_TIR_ONLY, zTir, 8, pSpd, {
          speedMin: 44, speedMax: 50, tag: 'long_tir_test', fixedZ: true
        }) || this._activateVehicle(3, LANE_TYPES_LONG_TIR_ONLY, zTir - 44, 8, pSpd, {
          speedMin: 44, speedMax: 50, tag: 'long_tir_test'
        });
        if (tir) {
          this.director.longTirSpawns++;
          out.longTir = true;
        }
      }
      return out;
    }

    // Cleanly return a vehicle to the passive Object Pool (NEVER remove/dispose!)
    _releaseToPool(tc) {
      tc.active = false;
      tc.mesh.visible = false;
      tc.nearMissed = false;
      tc.braking = false;
      tc.undercoverTriggered = false;
      if (tc.undercoverLights) tc.undercoverLights.group.visible = false;
      tc.lcState = 'none';
      tc.lcDir = 0;
      tc.lcTimer = 0;
      tc.lcForcedByPlayer = false;
      tc.lcLedLevel = 0;
      tc.isYieldScenario = false;
      tc.stubborn = false;
      tc.stubbornChecked = false;
      tc.stubbornRefused = false;
      tc.brakeFlashTimer = 0;
      tc.patternTag = '';
      tc.hazardTimer = 0;
      tc.flashBackTimer = 0;
      tc.honkCooldown = 0;
      tc.bodyTilt.rotation.set(0, 0, 0);
      tc.tailMat.color.setHex(0x991b1b);
      tc.sigLeftMat.color.setHex(0x451a03);
      tc.sigRightMat.color.setHex(0x451a03);
      if (tc.shadowMesh) tc.shadowMesh.visible = true;
    }

    setWeather(mode) {
      this.headHaloMat.opacity = mode === 'night' ? 0.68 : mode === 'storm' ? 0.42 : mode === 'snow' ? 0.18 : 0.0;
      // Keep oncoming headlights clearly visible through daytime, night, snow & storm mist!
      this.oncomingHeadHaloMat.opacity = mode === 'night' ? 0.92 : mode === 'storm' ? 0.86 : mode === 'snow' ? 0.80 : 0.62;
    }

    // ==================== 3. BEHIND-THE-FOG SPAWN LINE & FAIR CORRIDOR VALIDATOR ====================
    _getFogSpawnZ() {
      const d = (this.scene && this.scene.fog && this.scene.fog.density) ? this.scene.fog.density : 0.0044;
      // Exponential fog factor exp(-(d * dist)^2) <= 0.073 (>= 92.7% veiled in mist across all 4 weather modes!)
      return -M.clamp(1.62 / Math.max(0.0038, d), 255, 392);
    }

    // Spawn oncoming traffic deeper ahead so players at Stage 3 + Nitro speed read headlights early & safely!
    _getOncomingSpawnZ(playerSpeedKmh) {
      const fogZ = this._getFogSpawnZ();
      const extraDepth = 80 + M.clamp((Math.max(80, playerSpeedKmh || 90) - 95) * 0.32, 0, 58);
      return Math.max(-540, fogZ - extraDepth);
    }

    _computeLaneSpeed(laneIdx, typeDef, difficultyLevel, speedMinOverride, speedMaxOverride) {
      const lvl = M.clamp(difficultyLevel, 1, 10);
      // Keep realistic boulevard speed scaling (max +16% forward, calm +8% oncoming at Lv10)
      const lvlScale = 1 + (lvl - 1) * 0.018;
      const lvlScaleOnc = 1 + (lvl - 1) * 0.009;

      if (speedMinOverride > 0 && speedMaxOverride >= speedMinOverride) {
        const s = speedMinOverride + this._rand() * (speedMaxOverride - speedMinOverride);
        return laneIdx < 2 ? -s * lvlScaleOnc : s * lvlScale;
      }

      if (laneIdx === 2) {
        // Lane 2 (Sol Gidiş): agile/fluid fast lane (78..108 km/h)
        const lo = Math.max(78, typeDef.speedMin + 14);
        const hi = Math.max(lo + 12, Math.min(108, typeDef.speedMax + 6));
        return (lo + this._rand() * (hi - lo)) * lvlScale;
      }
      if (laneIdx === 3) {
        // Lane 3 (Sağ Gidiş): calm commercial/cruising lane (44..74 km/h)
        const lo = Math.max(44, typeDef.speedMin);
        const hi = Math.min(74, Math.max(lo + 10, typeDef.speedMax - 8));
        return (lo + this._rand() * (hi - lo)) * lvlScale;
      }
      if (laneIdx === 1) {
        // Lane 1 (Karşı İç): crisp urban oncoming tempo (-48..-68 km/h) — readable from afar, no empty corridor
        const lo = Math.max(48, typeDef.oncomingMin + 8);
        const hi = Math.max(lo + 10, Math.min(68, typeDef.oncomingMax + 4));
        return -(lo + this._rand() * (hi - lo)) * lvlScaleOnc;
      }
      // Lane 0 (Karşı Dış): balanced commercial oncoming tempo (-38..-54 km/h)
      const lo = Math.max(38, typeDef.oncomingMin + 2);
      const hi = Math.min(54, Math.max(lo + 8, typeDef.oncomingMax - 2));
      return -(lo + this._rand() * (hi - lo)) * lvlScaleOnc;
    }

    // Helper: checks if an active forward vehicle currently has another forward vehicle nearby in the opposite lane
    _hasCloseForwardNeighbor(fwdCar, rangeM) {
      const oppLane = fwdCar.laneIdx === 2 ? 3 : 2;
      for (let j = 0; j < this.pool.length; j++) {
        const p = this.pool[j];
        if (!p.active || p.oncoming || p.index === fwdCar.index) continue;
        if (p.laneIdx === oppLane || p.targetLaneIdx === oppLane) {
          if (Math.abs(p.z - fwdCar.z) < (fwdCar.type.halfL + p.type.halfL + rangeM)) {
            return true;
          }
        }
      }
      return false;
    }

    // Core Pillar 1 + Coordinated Overtaking Window + Anti-Camping Fair Return Invariant:
    // Guarantees (a) same-lane clearance, (b) NO forward-lane impossible wall,
    // (c) tuned oncoming gaps (+25-30% baseline, tightening sharply under wrong-way camping pressure > 5s),
    // (d) coordinated forward <-> oncoming overtaking windows during fair 0-5s overtakes,
    // and (e) ALWAYS leaves >=1 forward lane clear whenever an anti-camping oncoming roadblock seals Lanes 0+1!
    _isPlacementFair(laneIdx, zPos, halfL, speedKmh, playerSpeedKmh, excludeIndex, opts) {
      const isForward = laneIdx >= 2;
      const pSpd = Math.max(60, playerSpeedKmh || 90);
      const policeActive = !!(this.police && this.police.active);
      const campPressure = this.director.campingPressure || 0;
      const isRoadblock = !!(opts && opts.isRoadblock);

      // Speed-adaptive fair corridor window: 16m at low speeds -> 24m at Stage 3+Nitro (+4m during Police Chase!)
      // Slightly wider when forcing player back from wrong-way camping so return to forward lanes is ALWAYS fair!
      const forwardCorridorWin = M.clamp(16 + (pSpd / 260) * 8, 16, 24) + (policeActive ? 4 : 0) + (campPressure > 0.1 ? 6 : 0);
      // Baseline oncoming gaps tuned ~25-30% denser than before, tightening dynamically during wrong-way camping (>5s)
      const baseOncSame = M.clamp(46 + Math.max(0, pSpd - 90) * 0.30, 46, 106);
      const baseOncAdj  = M.clamp(38 + Math.max(0, pSpd - 90) * 0.24, 38, 86);
      const oncSameGap = isRoadblock ? 34 : M.lerp(baseOncSame, 26, campPressure);
      const oncAdjGap  = isRoadblock ? 0  : M.lerp(baseOncAdj, 14, campPressure);
      const adjLane = laneIdx === 2 ? 3 : (laneIdx === 3 ? 2 : (laneIdx === 0 ? 1 : 0));

      let otherBlockedInBand = 0;
      let b0 = false, b1 = false, b2 = false, b3 = false;
      let forwardHasCloseAdj = false;
      let lane1NearAtPos = false;

      for (let i = 0; i < this.pool.length; i++) {
        const o = this.pool[i];
        if (!o.active || o.index === excludeIndex) continue;

        const dz = Math.abs(o.z - zPos);
        const sumHalfL = halfL + o.type.halfL;

        // 1. Same-lane front/back minimum safety spacing (honors full 12m long_tir length!)
        if (o.laneIdx === laneIdx || o.targetLaneIdx === laneIdx) {
          const isBigTir = halfL >= 5.0 || o.type.halfL >= 5.0;
          const truckExtra = isBigTir ? 10 : ((halfL > 3.2 || o.type.halfL > 3.2) ? 6 : 0);
          const minSameGap = sumHalfL + (isForward ? 15 : oncSameGap) + truckExtra;
          if (dz < minSameGap) return false;

          // Prevent spawning a much faster car immediately behind a slower car in the same lane
          if (isForward && ((zPos > o.z && speedKmh > o.speed + 12) || (zPos < o.z && o.speed > speedKmh + 12)) && dz < sumHalfL + 28) {
            return false;
          }
          if (!isForward && !isRoadblock && ((zPos < o.z && Math.abs(speedKmh) > Math.abs(o.speed) + 10) || (zPos > o.z && Math.abs(o.speed) > Math.abs(speedKmh) + 10)) && dz < sumHalfL + 36) {
            return false;
          }
        }

        // 1b. Strict Anti-Double-TIR Invariant: NEVER spawn two giant TIRs/trucks side-by-side or crowding opposite lanes!
        if (halfL >= 5.0 && o.type.halfL >= 3.8 && dz < sumHalfL + 42) {
          this.director.wallPrevented++;
          return false;
        }

        // 2. Adjacent same-direction corridor protection ("İmkansız Duvar" + "Hareketli Duvar" engelleme!)
        // Note: intentionally bypassed for paired anti-camping oncoming roadblocks on Lanes 0+1!
        if (o.laneIdx === adjLane || o.targetLaneIdx === adjLane) {
          if (!isRoadblock) {
            const longTirPad = (halfL >= 5.0 || o.type.halfL >= 5.0) ? 6 : 0;
            const win = (isForward ? forwardCorridorWin : oncAdjGap) + longTirPad;
            if (dz < sumHalfL + win) {
              this.director.wallPrevented++;
              return false;
            }
          }

          if (isForward && dz < sumHalfL + 38) {
            forwardHasCloseAdj = true;
          }
          if (!isForward && o.laneIdx === 1 && dz < sumHalfL + 52) {
            lane1NearAtPos = true;
          }

          // Extra protection: keep Lane 3 open beside an active Selektör scenario car in Lane 2
          if (laneIdx === 3 && o.isYieldScenario && dz < sumHalfL + 34) {
            this.director.wallPrevented++;
            return false;
          }

          // Predictive Moving-Wall Check for forward lanes (lanes 2 & 3)
          if (isForward) {
            const dvMps = (o.speed - speedKmh) / 3.6;
            if (Math.abs(dvMps) > 0.25) {
              const tClosest = M.clamp(-(zPos - o.z) / dvMps, 0, 10.5);
              if (tClosest > 0.05) {
                const futureGap = Math.abs((zPos - o.z) + dvMps * tClosest);
                const zAtMeet = zPos + ((pSpd - speedKmh) / 3.6) * tClosest;
                if (zAtMeet > -255 && zAtMeet < 28 && futureGap < sumHalfL + 14) {
                  this.director.movingWallPrevented++;
                  return false;
                }
              }
            }
          }
        }

        // 3. Coordinated Forward <-> Oncoming Overtaking Window Protection!
        // Active during fair 0-5s overtakes (campPressure === 0): protects Lane 1 overtaking pockets beside forward pinches!
        // During Anti-Camping (>5s), we instead guarantee >=1 FORWARD lane is open for a fair return!
        if (!isForward && !o.oncoming && campPressure <= 0.01 && !isRoadblock) {
          const closingMps = (o.speed - speedKmh) / 3.6;
          if (closingMps > 5 && zPos < o.z + 24) {
            const tMeet = Math.max(0, (o.z - zPos) / closingMps);
            if (tMeet <= 8.5) {
              const zMeet = o.z + ((pSpd - o.speed) / 3.6) * tMeet;
              if (zMeet > -175 && zMeet < 25) {
                const isForwardPinch = (o.laneIdx === 2 && o.stubborn) || this._hasCloseForwardNeighbor(o, 25);
                if (isForwardPinch && (laneIdx === 1 || lane1NearAtPos)) {
                  this.director.overtakeWindowProtected++;
                  return false;
                }
              }
            }
          }
        }

        // 4. Track global 4-lane occupancy within ±26m to prevent sealing 3+ lanes simultaneously
        if (dz < sumHalfL + 26) {
          if (o.laneIdx === 0) b0 = true;
          else if (o.laneIdx === 1) b1 = true;
          else if (o.laneIdx === 2) b2 = true;
          else if (o.laneIdx === 3) b3 = true;
        }
      }

      // Symmetric Coordinated Check: when placing a FORWARD car that forms a tight forward pair,
      // reject if an approaching Lane 1 oncoming car (or anti-camping roadblock!) is projected to cross that zone!
      if (isForward && forwardHasCloseAdj) {
        for (let i = 0; i < this.pool.length; i++) {
          const o = this.pool[i];
          if (!o.active || !o.oncoming || o.laneIdx !== 1) continue;
          const closingMps = (speedKmh - o.speed) / 3.6;
          if (closingMps > 5 && o.z < zPos + 24) {
            const tMeet = Math.max(0, (zPos - o.z) / closingMps);
            if (tMeet <= 11.0) {
              const zMeet = zPos + ((pSpd - speedKmh) / 3.6) * tMeet;
              if (zMeet > -225 && zMeet < 30) {
                this.director.overtakeWindowProtected++;
                return false;
              }
            }
          }
        }
      }

      // Anti-Camping Fair Return Guard: if a paired oncoming roadblock is sealing Lanes 0+1, NEVER let both forward lanes close!
      if (isRoadblock) {
        if (b2 && b3) {
          this.director.wallPrevented++;
          return false;
        }
        return true;
      }

      if (b0 && laneIdx !== 0) otherBlockedInBand++;
      if (b1 && laneIdx !== 1) otherBlockedInBand++;
      if (b2 && laneIdx !== 2) otherBlockedInBand++;
      if (b3 && laneIdx !== 3) otherBlockedInBand++;
      if (otherBlockedInBand >= 2) {
        this.director.wallPrevented++;
        return false;
      }

      return true;
    }

    // Helper: verifies that at the crossing zone of an anti-camping oncoming roadblock (zCand, speedKmh),
    // AT LEAST ONE normal forward lane (Lane 2 or Lane 3) remains cleanly open so the player is forced back — NEVER trapped!
    _hasFairForwardReturnForRoadblock(zCand, roadblockSpdKmh, playerSpeedKmh) {
      const pSpd = Math.max(70, playerSpeedKmh || 120);
      for (let i = 0; i < this.pool.length; i++) {
        const a = this.pool[i];
        if (!a.active || a.oncoming || a.laneIdx !== 2) continue;
        // Check if Lane 2 car a will meet this roadblock inside the player approach/escape zone
        const closingMps = (a.speed - roadblockSpdKmh) / 3.6;
        if (closingMps <= 4 || zCand > a.z + 20) continue;
        const tMeet = Math.max(0, (a.z - zCand) / closingMps);
        if (tMeet > 11.5) continue;
        const zMeet = a.z + ((pSpd - a.speed) / 3.6) * tMeet;
        if (zMeet < -240 || zMeet > 35) continue;
        // If Lane 2 car a meets the roadblock here, check if Lane 3 ALSO has a car within ±30m of a!
        if (this._hasCloseForwardNeighbor(a, 30)) {
          return false; // Both forward lanes would be tight right at the roadblock -> try another Z!
        }
      }
      return true;
    }

    // Spawn a side-by-side oncoming pair sealing BOTH Lane 0 & Lane 1 from the existing Object Pool (Zero-GC!)
    // Forces a wrong-way camper (>5s) back into normal forward lanes while guaranteeing >=1 forward lane stays open!
    _spawnOncomingRoadblock(zBase, difficultyLevel, playerSpeedKmh) {
      const lvl = M.clamp(difficultyLevel, 1, 10);
      const rbSpd = -(54 + Math.min(14, lvl * 1.3) + this._rand() * 6); // -55..-72 km/h synchronized side-by-side pair

      // Find a fair Z where neither oncoming lane clips AND at least 1 forward lane is guaranteed open at crossing
      let chosenZ = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        const zCand = zBase - attempt * 26;
        if (!this._hasFairForwardReturnForRoadblock(zCand, rbSpd, playerSpeedKmh)) continue;
        if (!this._isPlacementFair(0, zCand, 2.8, rbSpd, playerSpeedKmh, -1, { isRoadblock: true })) continue;
        if (!this._isPlacementFair(1, zCand, 2.3, rbSpd, playerSpeedKmh, -1, { isRoadblock: true })) continue;
        chosenZ = zCand;
        break;
      }
      if (chosenZ === null) return false;

      // Pull two pooled vehicles directly (zero allocations!)
      const c0 = this._activateVehicle(0, LANE_TYPES_ONC_OUTER, chosenZ, lvl, playerSpeedKmh, {
        speedMin: Math.abs(rbSpd), speedMax: Math.abs(rbSpd), tag: 'roadblock', isRoadblock: true, fixedZ: true
      });
      if (!c0) return false;
      const c1 = this._activateVehicle(1, LANE_TYPES_ONC_INNER, chosenZ - 1.5, lvl, playerSpeedKmh, {
        speedMin: Math.abs(rbSpd), speedMax: Math.abs(rbSpd), tag: 'roadblock', isRoadblock: true, fixedZ: true
      });
      if (!c1) {
        // Keep single vehicle as targeted pressure rather than wasting it
        return false;
      }
      // Lock identical speeds so the pair stays side-by-side like an unmistakable oncoming wall!
      c1.baseSpeed = c0.baseSpeed;
      c1.speed = c0.speed;
      this.director.campingRoadblocksSpawned++;
      this.director.campingForwardReturnReserveM = Math.max(this.director.campingForwardReturnReserveM, 42);
      return true;
    }

    // Activate a pooled vehicle with full state reset, paint variation, and fairness verification
    _activateVehicle(laneIdx, preferredTypes, zTryBase, difficultyLevel, playerSpeedKmh, opts) {
      const tc = this._acquireFromPool(preferredTypes);
      if (!tc) return null;

      // Guard lane hierarchy strictly: never place slow TIR/long_tir/minibus in left fast lane (Lane 2)
      if (laneIdx === 2 && (tc.type.id === 'truck' || tc.type.id === 'long_tir' || tc.type.id === 'minibus')) {
        return null;
      }

      const speedMinOv = opts && opts.speedMin ? opts.speedMin : 0;
      const speedMaxOv = opts && opts.speedMax ? opts.speedMax : 0;
      const spd = this._computeLaneSpeed(laneIdx, tc.type, difficultyLevel, speedMinOv, speedMaxOv);

      // Try base Z and up to 2 slightly deeper behind-fog offsets; if none is fair, SKIP (NO blind fallback!)
      let chosenZ = null;
      const maxAttempts = (opts && opts.fixedZ) ? 1 : 3;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const zCand = zTryBase - attempt * 24;
        if (this._isPlacementFair(laneIdx, zCand, tc.type.halfL, spd, playerSpeedKmh, tc.index, opts)) {
          chosenZ = zCand;
          break;
        }
      }
      if (chosenZ === null) return null;

      const oncoming = laneIdx < 2;

      // Refresh paint color variation directly on existing bodyMat (zero allocations!)
      const colors = tc.type.colors;
      if (colors && colors.length > 1) {
        this.director.colorCycle = (this.director.colorCycle + 1 + (tc.index % 3)) % colors.length;
        tc.bodyMat.color.setHex(colors[this.director.colorCycle]);
      }

      tc.active = true;
      tc.laneIdx = laneIdx;
      tc.targetLaneIdx = laneIdx;
      tc.x = CFG.LANES[laneIdx];
      tc.z = chosenZ;
      tc.prevZ = chosenZ;
      tc.oncoming = oncoming;
      tc.baseSpeed = spd;
      tc.speed = spd;
      tc.braking = false;
      tc.lcState = 'none';
      tc.lcDir = 0;
      tc.lcTimer = 0;
      tc.lcForcedByPlayer = false;
      tc.lcLedLevel = 0;
      tc.lcCooldown = 3.8 + this._rand() * Math.max(2.5, 7.5 - difficultyLevel * 0.45);
      tc.isYieldScenario = !!(opts && opts.isYield);
      // Realistic ~32-34% stubborn drivers (higher on commercial/doblo/taxi/sahin; 0% on dedicated mission yield cruisers!)
      if (!oncoming && !tc.isYieldScenario) {
        const stubProb = (tc.type.id === 'doblo' || tc.type.id === 'taxi' || tc.type.id === 'sahin')
          ? 0.38
          : (tc.type.id === 'truck' || tc.type.id === 'minibus') ? 0.45 : 0.28;
        tc.stubborn = this._rand() < stubProb;
        // Symmetric safety: if this stubborn Lane 2 car would cross an existing Lane 1 oncoming car inside the player's
        // approach zone, keep it yieldable so the player ALWAYS has a clean escape (never a no-escape wall)!
        if (tc.stubborn && laneIdx === 2) {
          const pSpd = Math.max(60, playerSpeedKmh || 90);
          for (let j = 0; j < this.pool.length; j++) {
            const o = this.pool[j];
            if (!o.active || !o.oncoming || o.laneIdx !== 1) continue;
            const closingMps = (spd - o.speed) / 3.6;
            if (closingMps > 5 && o.z < chosenZ + 24) {
              const tMeet = Math.max(0, (chosenZ - o.z) / closingMps);
              if (tMeet <= 11.0) {
                const zMeet = chosenZ + ((pSpd - spd) / 3.6) * tMeet;
                if (zMeet > -225 && zMeet < 30) {
                  tc.stubborn = false;
                  this.director.overtakeWindowProtected++;
                  break;
                }
              }
            }
          }
        }
      } else {
        tc.stubborn = false;
      }
      tc.stubbornChecked = false;
      tc.stubbornRefused = false;
      tc.brakeFlashTimer = 0;
      tc.patternTag = (opts && opts.tag) ? opts.tag : 'solo';
      tc.hazardTimer = 0;
      tc.flashBackTimer = 0;
      tc.nearMissed = false;
      tc.honkCooldown = 0;
      tc.mesh.rotation.y = oncoming ? Math.PI : 0;
      tc.bodyTilt.rotation.set(0, 0, 0);
      tc.tailMat.color.setHex(0x991b1b);
      tc.sigLeftMat.color.setHex(0x451a03);
      tc.sigRightMat.color.setHex(0x451a03);
      // Swap shared fog-piercing headlight glow material for oncoming traffic (Zero-GC!)
      if (tc.headHalos) {
        const hMat = oncoming ? this.oncomingHeadHaloMat : this.headHaloMat;
        const hScale = oncoming ? 2.45 : 1.8;
        for (let k = 0; k < tc.headHalos.length; k++) {
          tc.headHalos[k].material = hMat;
          tc.headHalos[k].scale.set(hScale, hScale, 1);
        }
      }
      if (tc.headMeshes) {
        const bMat = oncoming ? this.oncomingHeadMat : this.headMat;
        for (let k = 0; k < tc.headMeshes.length; k++) {
          tc.headMeshes[k].material = bMat;
        }
      }
      if (tc.shadowMesh) tc.shadowMesh.visible = true;
      tc.mesh.position.set(tc.x, 0, tc.z);
      tc.mesh.visible = true;

      this.director.totalSpawns++;
      if (oncoming) this.director.oncomingSpawns++;
      else {
        this.director.forwardSpawns++;
        if (tc.stubborn) this.director.stubbornSpawns++;
      }
      if (tc.isYieldScenario) this.director.highBeamScenarios++;
      return tc;
    }

    // ==================== 4. WAVE & PATTERN DIRECTOR (DISTANCE & SPEED DRIVEN) ====================
    _clearPatternQueue() {
      this._patternHead = 0;
      this._patternCount = 0;
      this._patternBreathAfter = 0;
    }

    _pushPatternStep(lane, types, waitMeters, speedMin, speedMax, isYield, tag) {
      if (this._patternCount >= this._patternSlots.length) return;
      const idx = (this._patternHead + this._patternCount) % this._patternSlots.length;
      const slot = this._patternSlots[idx];
      slot.lane = lane;
      slot.types = types;
      slot.waitMeters = waitMeters;
      slot.speedMin = speedMin;
      slot.speedMax = speedMax;
      slot.isYield = isYield;
      slot.tag = tag;
      this._patternCount++;
    }

    _enqueueNextWave(difficultyLevel, carSpeedKmh) {
      const lvl = M.clamp(difficultyLevel, 1, 10);
      const pSpd = Math.max(70, carSpeedKmh || 90);
      const policeActive = !!(this.police && this.police.active);
      const d = this.director;

      // Speed-scaled spacing inside patterns aligned strictly above forwardCorridorWin
      // so every slalom step lands cleanly on attempt 0 from Stock 80 km/h up to Stage 3+Nitro 318 km/h
      const forwardCorridorWin = M.clamp(16 + (pSpd / 260) * 8, 16, 24) + (policeActive ? 4 : 0);
      const slalomGap = forwardCorridorWin + M.lerp(8, 5, (lvl - 1) / 9);

      // Priority 0: While forcing a wrong-way camper back to forward lanes, spawn only clean solo traffic so >=1 lane stays open!
      if (d.campingForwardReturnReserveM > 0 || d.campingPressure > 0.15) {
        d.lastPatternName = 'camping_return_solo';
        const lane = d.lastSoloLane === 2 ? 3 : 2;
        d.lastSoloLane = lane;
        this._pushPatternStep(lane, lane === 3 ? LANE_TYPES_RIGHT_CALM : LANE_TYPES_LEFT_FAST, 0, 0, 0, false, 'solo');
        this._patternBreathAfter = 0.75;
        return;
      }

      // Priority 1b (1M+ E-90 Endgame): Periodic 12m Long Intercity TIR in right outer lane (Lane 3) with open left lane!
      if (this.endgamePhase >= 1 && d.rightLaneReserveM <= 0 && d.distSinceLongTir >= 265) {
        d.distSinceLongTir = 0;
        d.lastPatternName = 'e90_long_tir';
        this._pushPatternStep(3, LANE_TYPES_LONG_TIR_ONLY, 0, 40, 50, false, 'long_tir');
        this._patternBreathAfter = 0.75;
        return;
      }

      // Priority 1c (1M+ E-90 Endgame): Periodic Stealth Undercover Police Sedan in forward lanes (when not already chased!)
      if (this.endgamePhase >= 1 && !policeActive && pSpd >= 95 && d.distSinceUndercover >= 320) {
        d.distSinceUndercover = 0;
        d.lastPatternName = 'e90_undercover';
        const ucLane = (d.rightLaneReserveM > 0 || this._rand() < 0.45) ? 2 : 3;
        this._pushPatternStep(ucLane, LANE_TYPES_UNDERCOVER_ONLY, 0, 74, 90, false, 'undercover');
        this._patternBreathAfter = 0.65;
        return;
      }

      // Priority 1: Periodic Selektör (High-Beam) Cruiser opportunity in Lane 2 with open Lane 3!
      if (!policeActive && pSpd >= 90 && d.distSinceHighBeam >= (195 - lvl * 5)) {
        d.distSinceHighBeam = 0;
        d.lastPatternName = 'highbeam_cruiser';
        d.rightLaneReserveM = Math.max(d.rightLaneReserveM, 36);
        this._pushPatternStep(2, LANE_TYPES_HIGHBEAM, 0, 68, 82, true, 'highbeam');
        this._patternBreathAfter = 0;
        return;
      }

      // Weighted selection of rhythmic traffic patterns scaling smoothly with difficulty level
      const roll = this._rand();
      const slalomChance = 0.36 + (lvl - 1) * 0.018;  // 36% at Lv1 -> ~52% at Lv10
      const convoyChance = 0.24 + (lvl - 1) * 0.014;  // 24% at Lv1 -> ~36% at Lv10

      if (roll < slalomChance) {
        // PATTERN A: Makas Slalomu (3-4 diagonally alternating vehicles across Lanes 2 & 3)
        d.lastPatternName = 'makas_slalom';
        const count = (lvl >= 2 && this._rand() < 0.60 && !policeActive) ? 4 : 3;
        let lane = this._rand() < 0.5 ? 2 : 3;
        // Balanced speed band so slalom cars stay cleanly diagonally staggered and NEVER collapse into a wall!
        const baseLo = 72;
        const baseHi = 82;
        for (let k = 0; k < count; k++) {
          const isLeft = lane === 2;
          this._pushPatternStep(
            lane,
            isLeft ? LANE_TYPES_SLALOM_LEFT : LANE_TYPES_SLALOM_RIGHT,
            k === 0 ? 0 : slalomGap,
            isLeft ? baseLo + 6 : baseLo - 4,
            isLeft ? baseHi + 8 : baseHi - 2,
            false,
            'slalom'
          );
          lane = lane === 2 ? 3 : 2;
        }
        // Crisp 0.90-1.35s breathing room after completing a multi-car slalom wave
        this._patternBreathAfter = 0.90 + this._rand() * 0.45;
        return;
      }

      if (roll < slalomChance + convoyChance) {
        // PATTERN B: Kademeli Yoğunluk (2 calm commercial vehicles in Lane 3 + offset Lane 2 cruiser with guaranteed open escape corridor)
        d.lastPatternName = 'staggered_convoy';
        const convoyGap = M.clamp(24 + (pSpd / 280) * 8, 24, 34);
        const fastPullAhead = this._rand() < 0.65;
        if (fastPullAhead) {
          this._pushPatternStep(3, LANE_TYPES_RIGHT_CONVOY, 0, 50, 62, false, 'convoy');
          this._pushPatternStep(3, LANE_TYPES_RIGHT_CALM, convoyGap, 50, 62, false, 'convoy');
          this._pushPatternStep(2, LANE_TYPES_LEFT_FAST, slalomGap + 3, 88, 102, false, 'convoy');
        } else {
          this._pushPatternStep(2, LANE_TYPES_LEFT_FAST, 0, 74, 82, false, 'convoy');
          this._pushPatternStep(3, LANE_TYPES_RIGHT_CONVOY, slalomGap + 6, 56, 64, false, 'convoy');
          this._pushPatternStep(3, LANE_TYPES_RIGHT_CALM, convoyGap, 54, 62, false, 'convoy');
        }
        // Crisp 0.85-1.25s breathing gap after staggered convoy
        this._patternBreathAfter = 0.85 + this._rand() * 0.40;
        return;
      }

      // PATTERN C: Solo Fluid Traffic respecting strict lane hierarchy (Lane 3 calm commercial / Lane 2 agile sedan-coupe)
      d.lastPatternName = 'solo_flow';
      let lane;
      if (d.rightLaneReserveM > 0) {
        lane = 2;
      } else {
        lane = (d.lastSoloLane === 3) ? (this._rand() < 0.58 ? 2 : 3) : (this._rand() < 0.62 ? 3 : 2);
      }
      d.lastSoloLane = lane;
      this._pushPatternStep(
        lane,
        lane === 3 ? LANE_TYPES_RIGHT_CALM : LANE_TYPES_LEFT_FAST,
        0,
        0,
        0,
        false,
        'solo'
      );
      this._patternBreathAfter = ((d.wavesCompleted % 6) === 5) ? (0.85 + this._rand() * 0.35) : 0;
    }

    _updateDirector(dt, car, difficultyLevel) {
      const d = this.director;
      const lvl = M.clamp(difficultyLevel, 1, 10);
      const pSpd = Math.max(0, car.speed);
      const policeActive = !!(this.police && this.police.active);

      // Count active vehicles by direction (zero allocations)
      let activeForward = 0;
      let activeOncoming = 0;
      for (let i = 0; i < this.pool.length; i++) {
        const tc = this.pool[i];
        if (!tc.active) continue;
        if (tc.oncoming) activeOncoming++;
        else activeForward++;
      }

      // Anti-Camping Continuous Wrong-Way Timer (Zero-GC!)
      // 0-5s: Fair overtaking window; >5s: escalating oncoming pressure & side-by-side oncoming roadblocks!
      // Returning to normal forward lanes for >= 1.75s smoothly resets the camping counter.
      if (this.onlineMode) {
        d.wrongWayDuration = 0;
        d.normalLaneStayTimer = 0;
        d.campingPressure = 0;
      } else if (car.x < -0.55 && pSpd > 35) {
        d.wrongWayDuration += dt;
        d.normalLaneStayTimer = 0;
      } else if (car.x >= -0.35) {
        d.normalLaneStayTimer += dt;
        if (d.normalLaneStayTimer >= 1.75) {
          d.wrongWayDuration = Math.max(0, d.wrongWayDuration - dt * 6.0);
        } else {
          // Slow decay during brief lane dips so dipping right for 0.3s cannot exploit-reset the timer!
          d.wrongWayDuration = Math.max(0, d.wrongWayDuration - dt * 0.35);
        }
      }
      d.campingPressure = this.onlineMode ? 0 : (d.wrongWayDuration > 5.0 ? M.clamp((d.wrongWayDuration - 5.0) / 5.0, 0, 1) : 0);
      const campPressure = d.campingPressure;

      // Speed-adaptive active caps:
      // Baseline oncoming +25-30% denser (4..7); under wrong-way camping (>5s) dynamically scales up to 11 from existing 34-car pool!
      const highSpeedBonus = pSpd > 160 ? (pSpd > 230 ? 4 : 2) : 0;
      let maxForward = M.clamp(12 + Math.floor(lvl * 0.8) + highSpeedBonus, 12, 21);
      if (pSpd < 65) maxForward = Math.min(maxForward, 9);
      if (policeActive) maxForward = Math.min(maxForward, 18);
      if (campPressure > 0.2) maxForward = Math.min(maxForward, 14); // Guarantee generous forward return room during anti-camping!
      const baseMaxOncoming = M.clamp(4 + Math.floor((lvl - 1) * 0.35), 4, 7);
      const maxOncoming = Math.min(12, baseMaxOncoming + Math.round(campPressure * 5));

      // Distance & true closing-speed driven progress (NO fixed timers!)
      const playerMoveM = (pSpd / 3.6) * dt;
      let forwardFlowMps;
      if (pSpd > 80) {
        forwardFlowMps = (pSpd - 56) / 3.6;
      } else if (pSpd > 20) {
        forwardFlowMps = activeForward < 10 ? Math.max(9.2, (pSpd - 42) / 3.6) : Math.max(3.6, (pSpd - 54) / 3.6);
      } else {
        forwardFlowMps = activeForward < 6 ? 6.0 : 1.1;
      }
      const fwdDeltaM = forwardFlowMps * dt;

      // Oncoming traffic closes at (playerSpeed + ~56 km/h balanced city tempo)
      const oncDeltaM = ((Math.max(25, pSpd) + 56) / 3.6) * dt;

      d.distSinceHighBeam += playerMoveM;
      if (this.endgamePhase >= 1) {
        d.distSinceUndercover += playerMoveM;
        d.distSinceLongTir += playerMoveM;
      }
      if (d.rightLaneReserveM > 0) d.rightLaneReserveM = Math.max(0, d.rightLaneReserveM - fwdDeltaM);
      if (d.campingForwardReturnReserveM > 0) d.campingForwardReturnReserveM = Math.max(0, d.campingForwardReturnReserveM - fwdDeltaM);

      const fogZ = this._getFogSpawnZ();

      // ---- 1. Forward Wave & Pattern Spawning ----
      if (d.breathDistRemaining > 0) {
        d.breathDistRemaining = Math.max(0, d.breathDistRemaining - fwdDeltaM);
      } else {
        d.forwardMeterAccum += fwdDeltaM;

        if (this._patternCount > 0) {
          const step = this._patternSlots[this._patternHead];
          if (d.forwardMeterAccum >= step.waitMeters) {
            if (activeForward < maxForward) {
              const spawnedFwd = this._activateVehicle(
                step.lane,
                step.types,
                fogZ - this._rand() * 12,
                lvl,
                pSpd,
                { speedMin: step.speedMin, speedMax: step.speedMax, isYield: step.isYield, tag: step.tag }
              );
              if (spawnedFwd) {
                if (spawnedFwd.type.id === 'undercover') d.undercoverSpawns++;
                else if (spawnedFwd.type.id === 'long_tir') d.longTirSpawns++;
              }
              d.forwardMeterAccum = 0;
              this._patternHead = (this._patternHead + 1) % this._patternSlots.length;
              this._patternCount--;

              if (this._patternCount === 0) {
                d.wavesCompleted++;
                if (this._patternBreathAfter > 0) {
                  d.breathDistRemaining = Math.max(26, (Math.max(85, pSpd) / 3.6) * this._patternBreathAfter);
                  this._patternBreathAfter = 0;
                }
                const baseDist = M.lerp(28, 14, (lvl - 1) / 9);
                d.nextForwardTriggerM = baseDist * (0.84 + this._rand() * 0.28);
              }
            } else {
              d.forwardMeterAccum = step.waitMeters;
            }
          }
        } else if (d.forwardMeterAccum >= d.nextForwardTriggerM && activeForward < maxForward) {
          d.forwardMeterAccum = 0;
          this._enqueueNextWave(lvl, pSpd);
          if (this._patternCount > 0 && this._patternSlots[this._patternHead].waitMeters <= 0) {
            const s0 = this._patternSlots[this._patternHead];
            this._activateVehicle(
              s0.lane,
              s0.types,
              fogZ - this._rand() * 12,
              lvl,
              pSpd,
              { speedMin: s0.speedMin, speedMax: s0.speedMax, isYield: s0.isYield, tag: s0.tag }
            );
            this._patternHead = (this._patternHead + 1) % this._patternSlots.length;
            this._patternCount--;
            if (this._patternCount === 0) {
              d.wavesCompleted++;
              if (this._patternBreathAfter > 0) {
                d.breathDistRemaining = Math.max(26, (Math.max(85, pSpd) / 3.6) * this._patternBreathAfter);
                this._patternBreathAfter = 0;
              }
              const baseDist = M.lerp(28, 14, (lvl - 1) / 9);
              d.nextForwardTriggerM = baseDist * (0.84 + this._rand() * 0.28);
            }
          }
        }
      }

      // ---- 2. Oncoming Distance-Based Spawning (+25-30% tuned baseline + Dynamic Anti-Camping Pressure & Roadblocks!) ----
      d.oncomingMeterAccum += oncDeltaM;

      // Anti-Camping Side-by-Side Oncoming Roadblock (seals BOTH Lane 0 & Lane 1 when camping > 5s!)
      let roadblockPending = false;
      if (d.wrongWayDuration > 5.0) {
        d.roadblockDistAccum += oncDeltaM;
        // First roadblock fires quickly past 5.0s; subsequent roadblocks repeat every ~105-145m with priority over solo spawns!
        if (d.roadblockDistAccum >= d.nextRoadblockDistM) {
          roadblockPending = true;
          if (activeOncoming <= maxOncoming - 2) {
            const rbZ = this._getOncomingSpawnZ(pSpd) + 35; // Far ahead with clear headlights (~420-495m), unmistakable wall!
            const placedRb = this._spawnOncomingRoadblock(rbZ, lvl, pSpd);
            if (placedRb) {
              d.roadblockDistAccum = 0;
              d.nextRoadblockDistM = M.lerp(135, 95, campPressure) + this._rand() * 22;
              d.oncomingMeterAccum = 0;
              roadblockPending = false;
            }
          }
        }
      } else {
        // Prime first roadblock so it deploys swiftly once wrongWayDuration crosses 5.0s!
        d.roadblockDistAccum = 78;
        d.nextRoadblockDistM = 95;
      }

      // Compute dynamic oncoming trigger interval (baseline +25-30% tighter, compressing sharply under camping pressure!)
      const baseOnc = M.lerp(94, 58, (lvl - 1) / 9);
      const speedGapBonus = Math.max(0, (pSpd - 110) * 0.32);
      const campIntervalScale = M.lerp(1.0, 0.36, campPressure);
      const effectiveOncTrigger = Math.min(d.nextOncomingTriggerM, (baseOnc + speedGapBonus) * campIntervalScale);

      // Pause solo oncoming spawns briefly while a side-by-side roadblock is queued so solo cars never block the pair!
      if (!roadblockPending && d.oncomingMeterAccum >= effectiveOncTrigger && activeOncoming < maxOncoming) {
        let oncLane;
        let targetedCamp = false;
        if (d.wrongWayDuration > 5.0 && this._rand() < M.lerp(0.68, 0.86, campPressure)) {
          // Actively target the exact oncoming lane the camper is occupying!
          oncLane = car.x < -3.6 ? 0 : 1;
          targetedCamp = true;
        } else {
          // Normal baseline: balanced mix across Lane 0 (52%) & Lane 1 (48%) so neither lane is endlessly empty
          oncLane = this._rand() < (0.46 + (lvl - 1) * 0.01) ? 1 : 0;
        }
        const oncTypes = oncLane === 1
          ? LANE_TYPES_ONC_INNER
          : ((this.endgamePhase >= 1 && campPressure <= 0.05 && this._rand() < 0.28) ? LANE_TYPES_ONC_OUTER_E90 : LANE_TYPES_ONC_OUTER);
        const oncSpawnZ = this._getOncomingSpawnZ(pSpd) - this._rand() * 18;
        const spawned = this._activateVehicle(oncLane, oncTypes, oncSpawnZ, lvl, pSpd, { tag: targetedCamp ? 'camp_target' : 'oncoming' });
        if (spawned) {
          if (targetedCamp) d.campingTargetedSpawns++;
          if (spawned.type.id === 'long_tir') d.longTirSpawns++;
        }
        d.oncomingMeterAccum = 0;
        d.nextOncomingTriggerM = spawned
          ? (baseOnc + speedGapBonus) * campIntervalScale * (0.84 + this._rand() * 0.32)
          : (18 + speedGapBonus * 0.15);
      }
    }

    // ==================== 5. RESET & INITIAL BOULEVARD POPULATION ====================
    reset(difficultyLevel = 1) {
      if (this.onlineMode && this._onlineSeed > 0) {
        this._rng = createMulberry32(this._onlineSeed);
      }
      this.stopPoliceChase(true);
      this.stopRivalDuel();
      if (this.police) this.police.cooldown = 6;

      for (let i = 0; i < this.pool.length; i++) {
        this._releaseToPool(this.pool[i]);
      }
      this._clearPatternQueue();

      const d = this.director;
      d.forwardMeterAccum = 0;
      d.oncomingMeterAccum = 0;
      d.nextForwardTriggerM = 22;
      d.nextOncomingTriggerM = 90;
      d.breathDistRemaining = 0;
      d.rightLaneReserveM = 0;
      d.distSinceHighBeam = 120;
      d.wavesCompleted = 0;
      d.lastPatternName = 'opening';
      d.lastSoloLane = 3;
      d.totalSpawns = 0;
      d.forwardSpawns = 0;
      d.oncomingSpawns = 0;
      d.stubbornSpawns = 0;
      d.stubbornRefusals = 0;
      d.rightBlockedRefusals = 0;
      d.overtakeWindowProtected = 0;
      d.wrongWayDuration = 0;
      d.normalLaneStayTimer = 0;
      d.campingPressure = 0;
      d.roadblockDistAccum = 72;
      d.nextRoadblockDistM = 95;
      d.campingRoadblocksSpawned = 0;
      d.campingTargetedSpawns = 0;
      d.campingForwardReturnReserveM = 0;
      d.wallPrevented = 0;
      d.movingWallPrevented = 0;
      d.clipCorrections = 0;
      d.highBeamScenarios = 0;
      d.distSinceUndercover = 190;
      d.distSinceLongTir = 160;
      d.undercoverSpawns = 0;
      d.undercoverTriggers = 0;
      d.longTirSpawns = 0;
      this._highBeamActionCooldown = 0;

      // Seed a lively boulevard opening (10 staggered forward + 3 well-spaced oncoming)
      this._activateVehicle(3, LANE_TYPES_RIGHT_CALM, -48, difficultyLevel, 80, { speedMin: 56, speedMax: 64, tag: 'opening' });
      this._activateVehicle(2, LANE_TYPES_HIGHBEAM, -86, difficultyLevel, 80, { speedMin: 72, speedMax: 78, isYield: true, tag: 'highbeam' });
      this._activateVehicle(3, LANE_TYPES_RIGHT_CONVOY, -124, difficultyLevel, 80, { speedMin: 52, speedMax: 60, tag: 'opening' });
      this._activateVehicle(2, LANE_TYPES_LEFT_FAST, -162, difficultyLevel, 80, { speedMin: 86, speedMax: 94, tag: 'opening' });
      this._activateVehicle(3, LANE_TYPES_RIGHT_CALM, -200, difficultyLevel, 80, { speedMin: 56, speedMax: 64, tag: 'opening' });
      this._activateVehicle(2, LANE_TYPES_SLALOM_LEFT, -238, difficultyLevel, 80, { speedMin: 84, speedMax: 92, tag: 'opening' });
      this._activateVehicle(3, LANE_TYPES_RIGHT_CONVOY, -276, difficultyLevel, 80, { speedMin: 54, speedMax: 62, tag: 'opening' });
      this._activateVehicle(2, LANE_TYPES_LEFT_FAST, -314, difficultyLevel, 80, { speedMin: 86, speedMax: 96, tag: 'opening' });
      this._activateVehicle(3, LANE_TYPES_RIGHT_CALM, -352, difficultyLevel, 80, { speedMin: 56, speedMax: 64, tag: 'opening' });
      this._activateVehicle(2, LANE_TYPES_SLALOM_LEFT, -386, difficultyLevel, 80, { speedMin: 84, speedMax: 94, tag: 'opening' });
      this._activateVehicle(0, LANE_TYPES_ONC_OUTER, -155, difficultyLevel, 80, { tag: 'oncoming' });
      this._activateVehicle(1, LANE_TYPES_ONC_INNER, -295, difficultyLevel, 80, { tag: 'oncoming' });
      this._activateVehicle(0, LANE_TYPES_ONC_OUTER, -425, difficultyLevel, 80, { tag: 'oncoming' });
    }

    // ==================== 6. SAFE LANE-CHANGE VALIDATOR ====================
    _canShiftToLane(tc, targetLane, playerX, playerSpeedKmh, isHighBeamYield) {
      // Respect strict lane hierarchy: never shift a truck/long_tir/minibus into fast left lane (Lane 2)
      if (targetLane === 2 && (tc.type.id === 'truck' || tc.type.id === 'long_tir' || tc.type.id === 'minibus')) return false;

      const targetX = CFG.LANES[targetLane];
      // Never cut directly onto the player's side!
      if (tc.z > -34 && tc.z < 14 && Math.abs(playerX - targetX) < 3.0) return false;

      // Strict safety envelope: if ANY car is beside or within ±20–21m (bumper-to-bumper) in the target lane,
      // Selektör yield is STRICTLY blocked so the player cannot force cars into occupied right lanes!
      const minFrontExtra = isHighBeamYield ? 21 : 20;
      const minBackExtra  = isHighBeamYield ? 20 : 18;

      for (let i = 0; i < this.pool.length; i++) {
        const o = this.pool[i];
        if (!o.active || o.index === tc.index) continue;

        if (o.laneIdx === targetLane || o.targetLaneIdx === targetLane) {
          const dz = o.z - tc.z; // negative = ahead, positive = behind
          const sumHalfL = tc.type.halfL + o.type.halfL;
          if (dz < sumHalfL + minBackExtra && dz > -(sumHalfL + minFrontExtra)) {
            return false;
          }
        }
      }

      // If this is an organic AI lane change (not player-requested Selektör yield),
      // also make sure shifting won't seal the other forward lane into a side-by-side wall!
      if (!isHighBeamYield && (targetLane === 2 || targetLane === 3)) {
        const otherFwd = targetLane === 2 ? 3 : 2;
        const wallGuard = M.clamp(28 + (Math.max(0, playerSpeedKmh || 90) / 260) * 12, 28, 40);
        for (let i = 0; i < this.pool.length; i++) {
          const o = this.pool[i];
          if (!o.active || o.index === tc.index) continue;
          if (o.laneIdx === otherFwd || o.targetLaneIdx === otherFwd) {
            if (Math.abs(o.z - tc.z) < tc.type.halfL + o.type.halfL + wallGuard) {
              return false;
            }
          }
        }
      }

      return true;
    }

    // ==================== 7. FRAME UPDATE: DIRECTOR + ANTI-CLIPPING AI + COLLISION ====================
    update(dt, nowSec, car, difficultyLevel, allowCollision) {
      const events = this._events;
      events.collision = null;
      events.nearMisses.length = 0;
      events.undercoverTriggered = null;
      let nmCount = 0;

      if (this._highBeamActionCooldown > 0) {
        this._highBeamActionCooldown = Math.max(0, this._highBeamActionCooldown - dt);
      }

      // 1. Run Distance & Pattern Traffic Director
      this._updateDirector(dt, car, difficultyLevel);

      const blinkOn = Math.floor(nowSec * 7) % 2 === 0;
      const pHalfW = CFG.PLAYER_HALF_W;
      const pHalfL = CFG.PLAYER_HALF_L;
      const lvl = M.clamp(difficultyLevel, 1, 10);

      // 2. Per-Vehicle AI (Lane-Hierarchy Speed, Anti-Wall Staggering, Following & Signaled Overtaking)
      for (let i = 0; i < this.pool.length; i++) {
        const tc = this.pool[i];
        if (!tc.active) continue;

        if (tc.honkCooldown > 0) tc.honkCooldown = Math.max(0, tc.honkCooldown - dt);
        if (tc.lcCooldown > 0) tc.lcCooldown = Math.max(0, tc.lcCooldown - dt);
        if (tc.hazardTimer > 0) tc.hazardTimer = Math.max(0, tc.hazardTimer - dt);
        if (tc.brakeFlashTimer > 0) tc.brakeFlashTimer = Math.max(0, tc.brakeFlashTimer - dt);
        if (tc.flashBackTimer > 0) tc.flashBackTimer = Math.max(0, tc.flashBackTimer - dt);

        tc.prevZ = tc.z;

        let targetSpeed = tc.baseSpeed;
        tc.braking = false;

        if (!tc.oncoming) {
          // Find closest forward vehicle ahead in the same lateral corridor AND any leading adjacent-lane vehicle
          let closestAhead = null;
          let closestDist = 999;
          let adjLeadCar = null;
          let adjLeadGap = 999;
          let adjTrailCar = null;
          let adjTrailGap = 999;
          const adjLane = tc.laneIdx === 2 ? 3 : 2;

          for (let j = 0; j < this.pool.length; j++) {
            const o = this.pool[j];
            if (!o.active || o.index === tc.index || o.oncoming) continue;

            const sameCorridor =
              Math.abs(o.x - tc.x) < (tc.type.halfW + o.type.halfW + 0.50) ||
              o.targetLaneIdx === tc.laneIdx ||
              (tc.lcState !== 'none' && (o.laneIdx === tc.targetLaneIdx || o.targetLaneIdx === tc.targetLaneIdx));

            if (sameCorridor) {
              const dist = (tc.z - o.z) - (tc.type.halfL + o.type.halfL);
              if (dist > -2.5 && dist < closestDist) {
                closestDist = dist;
                closestAhead = o;
              }
            } else if ((o.laneIdx === adjLane || o.targetLaneIdx === adjLane) && !tc.lcForcedByPlayer && !o.lcForcedByPlayer) {
              // Signed bumper-to-bumper longitudinal gap:
              // positive leadDist => o is AHEAD of tc (-Z); positive trailDist => o is BEHIND tc (+Z)
              const sumL = tc.type.halfL + o.type.halfL;
              const leadDist = (tc.z - o.z) - sumL;
              const trailDist = (o.z - tc.z) - sumL;
              if (o.z <= tc.z && leadDist < adjLeadGap) {
                adjLeadGap = leadDist;
                adjLeadCar = o;
              } else if (o.z > tc.z && trailDist < adjTrailGap) {
                adjTrailGap = trailDist;
                adjTrailCar = o;
              }
            }
          }

          // Smooth Traffic-to-Traffic Following & Brake Lights
          if (closestAhead && closestDist < 34 && closestAhead.speed < tc.speed + 2.5) {
            const extraSlow = closestDist < 12 ? 12 : (closestDist < 20 ? 5 : 0);
            targetSpeed = Math.max(24, closestAhead.speed - extraSlow);
            tc.braking = true;

            // Polite Signaled Overtake if side lane is completely open & wall-safe
            if (tc.type.canLaneChange && tc.lcState === 'none' && tc.lcCooldown <= 0 &&
                tc.z < -34 && tc.z > -220 && tc.baseSpeed > closestAhead.speed + 6) {
              const altLane = tc.laneIdx === 2 ? 3 : 2;
              if (this._canShiftToLane(tc, altLane, car.x, car.speed, false)) {
                tc.lcState = 'signaling';
                tc.targetLaneIdx = altLane;
                tc.lcDir = altLane > tc.laneIdx ? 1 : -1;
                tc.lcTimer = 0.95; // Clear turn-signal warning before moving
                tc.lcForcedByPlayer = false;
              }
            }
          } else if (tc.type.canLaneChange && !tc.isYieldScenario && tc.lcState === 'none' &&
              tc.lcCooldown <= 0 && lvl >= 2 && tc.z < -56 && tc.z > -195) {
            // Occasional level-scaled organic lane change (never creates walls, never moves TIR into Lane 2)
            const chance = (0.028 + (lvl - 1) * 0.011) * dt;
            if (this._rand() < chance) {
              const altLane = tc.laneIdx === 2 ? 3 : 2;
              if (this._canShiftToLane(tc, altLane, car.x, car.speed, false)) {
                tc.lcState = 'signaling';
                tc.targetLaneIdx = altLane;
                tc.lcDir = altLane > tc.laneIdx ? 1 : -1;
                tc.lcTimer = 1.05;
                tc.lcForcedByPlayer = false;
              }
            }
          }

          // Runtime Moving-Wall Breaker (Direction-Aware Stagger Hold — ALWAYS active in approach zone!):
          // Never let a faster trailing vehicle pull side-by-side with a slower leading vehicle in the
          // adjacent forward lane while approaching the player — preserves a permanent >=14m makas corridor!
          const inApproachZone = tc.z < 12 && tc.z > -320;
          const staggerFloor = (this.police && this.police.active) ? 20 : 16.5;
          if (inApproachZone && adjLeadCar && adjLeadGap < staggerFloor) {
            const holdTarget = Math.max(28, adjLeadCar.speed - (adjLeadGap < 14 ? 12 : 4));
            if (targetSpeed > holdTarget) {
              targetSpeed = holdTarget;
              if (tc.speed > holdTarget + 2.5) tc.braking = true;
            }
          } else if (inApproachZone && adjTrailCar && adjTrailGap < 15 && (!closestAhead || closestDist > 30)) {
            targetSpeed = Math.min(126, Math.max(targetSpeed, adjTrailCar.speed + 8));
          }

          // Execute Lane-Change State Machine
          if (tc.lcState === 'signaling') {
            tc.lcTimer -= dt;
            if (tc.lcTimer <= 0) {
              if (this._canShiftToLane(tc, tc.targetLaneIdx, car.x, car.speed, tc.lcForcedByPlayer)) {
                tc.lcState = 'changing';
              } else {
                tc.lcState = 'none';
                tc.targetLaneIdx = tc.laneIdx;
                tc.lcDir = 0;
                tc.lcForcedByPlayer = false;
                tc.lcCooldown = 2.4;
              }
            }
          } else if (tc.lcState === 'changing') {
            const destX = CFG.LANES[tc.targetLaneIdx];
            const diff = destX - tc.x;
            // Smooth, natural lane-change glide (never instant teleporting, subtly crisper on higher LED tiers)
            const ledTiers = CFG.PERF_UPGRADES && CFG.PERF_UPGRADES.led && CFG.PERF_UPGRADES.led.tiers;
            const tDef = ledTiers && ledTiers[tc.lcLedLevel || 0];
            const latRate = tc.lcForcedByPlayer ? ((tDef && tDef.latRate) || (2.55 + (tc.lcLedLevel || 0) * 0.20)) : 2.85;
            const step = Math.sign(diff) * Math.min(Math.abs(diff), latRate * dt);
            tc.x += step;
            tc.bodyTilt.rotation.z = M.expDamp(tc.bodyTilt.rotation.z, -tc.lcDir * 0.065, 10, dt);
            if (Math.abs(destX - tc.x) < 0.04) {
              tc.x = destX;
              tc.laneIdx = tc.targetLaneIdx;
              tc.lcState = 'none';
              tc.lcDir = 0;
              tc.lcForcedByPlayer = false;
              tc.isYieldScenario = false;
              tc.lcCooldown = 4.5 + this._rand() * 5.5;
            }
          } else {
            tc.bodyTilt.rotation.z = M.expDamp(tc.bodyTilt.rotation.z, 0, 10, dt);
          }
        } else {
          // Oncoming lane following (oncoming vehicles travel toward +Z, so "ahead" means other.z > tc.z)
          let closestOncDist = 999;
          let closestOnc = null;
          for (let j = 0; j < this.pool.length; j++) {
            const o = this.pool[j];
            if (!o.active || o.index === tc.index || !o.oncoming) continue;
            if (o.laneIdx !== tc.laneIdx) continue;
            const dist = (o.z - tc.z) - (tc.type.halfL + o.type.halfL);
            if (dist > -2.5 && dist < closestOncDist) {
              closestOncDist = dist;
              closestOnc = o;
            }
          }
          if (closestOnc && closestOncDist < 30 && Math.abs(closestOnc.speed) < Math.abs(tc.speed) + 2) {
            targetSpeed = closestOnc.speed; // negative speed, slower = closer to 0
            tc.braking = true;
          }
        }

        // Apply speed damping (crisp braking when pacing or holding corridor stagger!)
        tc.speed = M.expDamp(tc.speed, targetSpeed, tc.braking ? 10.5 : 3.4, dt);

        // Longitudinal relative motion
        const relZ = ((car.speed - tc.speed) / 3.6) * dt;
        tc.z += relZ;
      }

      // 3. Hard Traffic-to-Traffic Anti-Clipping Separation Pass (Guaranteed 0% Overlap!)
      const MIN_BUMPER_GAP = 3.0;
      for (let i = 0; i < this.pool.length; i++) {
        const a = this.pool[i];
        if (!a.active) continue;
        for (let j = i + 1; j < this.pool.length; j++) {
          const b = this.pool[j];
          if (!b.active || a.oncoming !== b.oncoming) continue;
          const lateralOverlap = Math.abs(a.x - b.x) < (a.type.halfW + b.type.halfW + 0.30);
          if (!lateralOverlap) continue;

          const minCenterDist = a.type.halfL + b.type.halfL + MIN_BUMPER_GAP;
          const dz = Math.abs(a.z - b.z);
          if (dz < minCenterDist) {
            if (!a.oncoming) {
              // Forward traffic (-Z): smaller z is leading, larger z is trailing
              const lead  = a.z <= b.z ? a : b;
              const trail = a.z <= b.z ? b : a;
              trail.z = lead.z + minCenterDist;
              if (trail.speed > lead.speed) trail.speed = lead.speed;
              trail.braking = true;
            } else {
              // Oncoming traffic (+Z): larger z is leading, smaller z is trailing
              const lead  = a.z >= b.z ? a : b;
              const trail = a.z >= b.z ? b : a;
              trail.z = lead.z - minCenterDist;
              if (trail.speed < lead.speed) trail.speed = lead.speed; // negative speeds
              trail.braking = true;
            }
            this.director.clipCorrections++;
          }
        }
      }

      // 4. Visual Sync, Swept Collision / Near-Miss Detection & Prompt Despawn Back to Pool
      for (let i = 0; i < this.pool.length; i++) {
        const tc = this.pool[i];
        if (!tc.active) continue;

        // Wheel spin (trucks & 12m long intercity TIRs share 0.46m wheel radius)
        const isHeavyWheel = tc.type.id === 'truck' || tc.type.id === 'long_tir';
        tc.wheelRot -= (Math.abs(tc.speed) / 3.6) * dt / (isHeavyWheel ? 0.46 : 0.34);
        for (let w = 0; w < tc.wheels.length; w++) tc.wheels[w].rotation.x = tc.wheelRot;

        // Animate triggered Undercover Police concealed red/blue grille & rear-window strobes!
        if (tc.undercoverTriggered && tc.undercoverLights) {
          const ucRedOn = Math.floor(nowSec * 12) % 2 === 0;
          tc.undercoverLights.redMat.color.setHex(ucRedOn ? 0xff1e1e : 0x3b0707);
          tc.undercoverLights.blueMat.color.setHex(ucRedOn ? 0x0c1e4a : 0x38bdf8);
          tc.undercoverLights.redHaloMat.opacity = ucRedOn ? 0.94 : 0.08;
          tc.undercoverLights.blueHaloMat.opacity = ucRedOn ? 0.08 : 0.94;
        }

        // Dynamic Brake Lights, Hazard Lights & Blinking Turn Signals
        tc.tailMat.color.setHex((tc.braking || tc.brakeFlashTimer > 0 || tc.hazardTimer > 0.6) ? 0xff2222 : 0x991b1b);
        const sigActive = tc.lcState === 'signaling' || tc.lcState === 'changing';
        const hazardBlink = tc.hazardTimer > 0 && blinkOn;
        tc.sigLeftMat.color.setHex((hazardBlink || (sigActive && tc.lcDir < 0 && blinkOn)) ? 0xffa500 : 0x451a03);
        tc.sigRightMat.color.setHex((hazardBlink || (sigActive && tc.lcDir > 0 && blinkOn)) ? 0xffa500 : 0x451a03);

        // Distant oncoming headlight beacon scaling (reads clearly through mist from 450-540m without blowing out close up!)
        if (tc.oncoming && tc.headHalos) {
          const distAhead = Math.max(0, -tc.z);
          const haloSc = M.clamp(2.05 + (distAhead / 380) * 1.15, 2.05, 3.20);
          for (let k = 0; k < tc.headHalos.length; k++) {
            tc.headHalos[k].scale.set(haloSc, haloSc, 1);
          }
        }

        tc.mesh.position.set(tc.x, 0, tc.z);

        // Fair Swept-Z Collision & Near-Miss Check
        if (allowCollision) {
          const zMin = Math.min(tc.prevZ, tc.z);
          const zMax = Math.max(tc.prevZ, tc.z);
          const hitHalfZ = pHalfL + tc.type.halfL - CFG.HITBOX_FORGIVE_Z;
          const hitHalfX = pHalfW + tc.type.halfW - CFG.HITBOX_FORGIVE_X;
          const dx = Math.abs(tc.x - car.x);

          const zOverlaps = (zMax >= -hitHalfZ) && (zMin <= hitHalfZ);
          if (zOverlaps && dx < hitHalfX) {
            if (car.invulnTimer <= 0 && !events.collision) {
              const col = this._collisionBuf;
              col.tc = tc;
              col.pushDir = car.x < tc.x ? -1 : 1;
              col.isHeadOn = tc.oncoming;
              col.relSpeed = Math.abs(car.speed - tc.speed);
              events.collision = col;

              tc.z += tc.z < 0 ? -4.5 : 4.5;
              tc.mesh.position.z = tc.z;
              tc.nearMissed = true;
            }
          } else if (!tc.nearMissed && car.speed >= CFG.NEAR_MISS_MIN_SPEED) {
            const passedPlayer = (tc.prevZ < 0 && tc.z >= 0) || (tc.prevZ > 0 && tc.z <= 0);
            if (passedPlayer) {
              const edgeGap = dx - (pHalfW + tc.type.halfW);
              if (edgeGap >= -CFG.HITBOX_FORGIVE_X && edgeGap <= CFG.NEAR_MISS_MAX_GAP) {
                tc.nearMissed = true;
                if (nmCount < this._nearMissPool.length) {
                  const nm = this._nearMissPool[nmCount++];
                  nm.tc = tc;
                  nm.gapX = Math.max(0, edgeGap);
                  nm.isUltra = edgeGap <= CFG.ULTRA_MISS_MAX_GAP;
                  nm.isOncoming = tc.oncoming;
                  nm.isTruck = tc.type.id === 'truck' || tc.type.id === 'long_tir';
                  nm.side = tc.x < car.x ? -1 : 1;
                  nm.label = tc.type.label;
                  events.nearMisses.push(nm);
                }
              }
            }
          }

          // 1M+ Undercover Police Detection: triggers concealed strobes + Police Chase on >=150 km/h pass OR close near-miss!
          if (tc.type.id === 'undercover' && !tc.undercoverTriggered && !tc.oncoming) {
            const passedOrBeside = (tc.prevZ < 0 && tc.z >= 0) || (Math.abs(tc.z) < 4.5 && dx < 4.6);
            if (passedOrBeside) {
              const edgeGap = dx - (pHalfW + tc.type.halfW);
              const highSpeedPass = car.speed >= 150 && dx < 5.2;
              const closePass = edgeGap <= CFG.NEAR_MISS_MAX_GAP + 0.35 && car.speed >= 105;
              if (highSpeedPass || closePass) {
                tc.undercoverTriggered = true;
                if (tc.undercoverLights) tc.undercoverLights.group.visible = true;
                this.director.undercoverTriggers++;
                const ucBuf = this._undercoverBuf;
                ucBuf.tc = tc;
                ucBuf.speedKmh = Math.round(car.speed);
                ucBuf.isNearMiss = closePass;
                events.undercoverTriggered = ucBuf;
              }
            }
          }
        }

        // Prompt Despawn back to passive Object Pool (extended far Z=-620 to support early deep oncoming spawns!)
        const despawnBehindZ = tc.oncoming ? 28 : 44;
        if (tc.z > despawnBehindZ || tc.z < -620) {
          this._releaseToPool(tc);
        }
      }

      return events;
    }

    // ==================== 8. SELEKTÖR (HIGH-BEAM FLASH) AI REACTION (REALISTIC & BALANCED) ====================
    reactToHighBeam(playerX, ledLevel = 0) {
      const res = this._highBeamResBuf;
      if (this._highBeamActionCooldown > 0) {
        res.reaction = 'cooldown';
        res.tc = null;
        return res;
      }

      const lvl = Math.max(0, Math.min(3, Math.floor(Number(ledLevel) || 0)));
      const ledTiers = CFG.PERF_UPGRADES && CFG.PERF_UPGRADES.led && CFG.PERF_UPGRADES.led.tiers;
      const tier = (ledTiers && ledTiers[lvl]) || { range: 58, yieldDelay: 0.58, persuadeChance: 0 };
      const maxRange = tier.range || 58;
      const baseYieldDelay = tier.yieldDelay || 0.58;
      const persuadeChance = tier.persuadeChance || 0;

      // Target ONLY the single closest forward vehicle directly ahead in the player's lane within range
      let targetAhead = null;
      let bestDist = maxRange;

      for (let i = 0; i < this.pool.length; i++) {
        const tc = this.pool[i];
        if (!tc.active || tc.oncoming) continue;
        if (tc.z < -3.5 && tc.z > -maxRange && Math.abs(tc.x - playerX) < 2.15) {
          const dist = Math.abs(tc.z);
          if (dist < bestDist) {
            bestDist = dist;
            targetAhead = tc;
          }
        }
      }

      if (!targetAhead) {
        for (let i = 0; i < this.pool.length; i++) {
          const tc = this.pool[i];
          if (!tc.active || !tc.oncoming) continue;
          if (tc.z < -5 && tc.z > -Math.min(82, maxRange) && Math.abs(tc.x - playerX) < 2.35) {
            tc.hazardTimer = 0.7;
            this._highBeamActionCooldown = 0.65;
            res.reaction = 'oncoming_honk';
            res.tc = tc;
            return res;
          }
        }
        res.reaction = 'none';
        res.tc = null;
        return res;
      }

      // Never skip over an already-yielding vehicle to pull multiple cars down the horizon!
      if (targetAhead.lcState !== 'none') {
        res.reaction = 'already_yielding';
        res.tc = targetAhead;
        return res;
      }

      // Rule 1: Strict Right/Target Lane Clearance (±20-21m bumper safety envelope)
      // If the adjacent lane is occupied, the car CANNOT merge — brief brake/hazard tap only!
      const preferredLane = targetAhead.laneIdx === 2 ? 3 : 2;
      if (!this._canShiftToLane(targetAhead, preferredLane, playerX, 140, true)) {
        targetAhead.brakeFlashTimer = 0.65;
        targetAhead.hazardTimer = 0.85;
        this.director.rightBlockedRefusals++;
        this._highBeamActionCooldown = 0.75;
        res.reaction = 'blocked_honk';
        res.tc = targetAhead;
        return res;
      }

      // Rule 2: Realistic Stubborn Drivers (~32% of regular cars refuse to yield; LED upgrades persuade only a portion)
      if (targetAhead.stubborn) {
        if (!targetAhead.stubbornChecked) {
          targetAhead.stubbornChecked = true;
          if (this._rand() >= persuadeChance) {
            targetAhead.stubbornRefused = true;
          }
        }
        if (targetAhead.stubbornRefused) {
          targetAhead.brakeFlashTimer = 0.55;
          this.director.stubbornRefusals++;
          this._highBeamActionCooldown = 0.75;
          res.reaction = 'stubborn_ignore';
          res.tc = targetAhead;
          return res;
        }
      }

      // Rule 3: Natural Human Reaction Delay (0.35s–0.65s range) + Smooth Lane-Change Glide
      const humanDelay = M.clamp(baseYieldDelay * (0.90 + this._rand() * 0.22), 0.32, 0.68);
      targetAhead.lcState = 'signaling';
      targetAhead.targetLaneIdx = preferredLane;
      targetAhead.lcDir = preferredLane > targetAhead.laneIdx ? 1 : -1;
      targetAhead.lcTimer = humanDelay;
      targetAhead.lcForcedByPlayer = true;
      targetAhead.lcLedLevel = lvl;
      targetAhead.lcCooldown = 6.0;
      this._highBeamActionCooldown = 0.85;
      res.reaction = preferredLane === 3 ? 'yield_right' : 'yield_left';
      res.tc = targetAhead;
      return res;
    }

    // Read-only diagnostics for verifying Object Pool, Corridor Fairness, Stubbornness & Overtake Windows
    getDirectorStats() {
      let activeCount = 0;
      let activeForward = 0;
      let activeOncoming = 0;
      let activeUndercover = 0;
      let activeLongTir = 0;
      for (let i = 0; i < this.pool.length; i++) {
        if (this.pool[i].active) {
          activeCount++;
          if (this.pool[i].oncoming) activeOncoming++;
          else activeForward++;
          if (this.pool[i].type.id === 'undercover') activeUndercover++;
          else if (this.pool[i].type.id === 'long_tir') activeLongTir++;
        }
      }
      return {
        poolSize: this.POOL_SIZE,
        createdMeshesCount: this.createdMeshesCount,
        endgamePhase: this.endgamePhase,
        activeCount,
        activeForward,
        activeOncoming,
        activeUndercover,
        activeLongTir,
        undercoverSpawns: this.director.undercoverSpawns,
        undercoverTriggers: this.director.undercoverTriggers,
        longTirSpawns: this.director.longTirSpawns,
        lastPattern: this.director.lastPatternName,
        totalSpawns: this.director.totalSpawns,
        forwardSpawns: this.director.forwardSpawns,
        oncomingSpawns: this.director.oncomingSpawns,
        stubbornSpawns: this.director.stubbornSpawns,
        stubbornRefusals: this.director.stubbornRefusals,
        rightBlockedRefusals: this.director.rightBlockedRefusals,
        overtakeWindowProtected: this.director.overtakeWindowProtected,
        wrongWayDuration: +this.director.wrongWayDuration.toFixed(2),
        campingPressure: +this.director.campingPressure.toFixed(2),
        campingRoadblocksSpawned: this.director.campingRoadblocksSpawned,
        campingTargetedSpawns: this.director.campingTargetedSpawns,
        wallPrevented: this.director.wallPrevented,
        movingWallPrevented: this.director.movingWallPrevented,
        clipCorrections: this.director.clipCorrections,
        highBeamScenarios: this.director.highBeamScenarios,
        fogSpawnZ: Math.round(this._getFogSpawnZ()),
        oncomingSpawnZ: Math.round(this._getOncomingSpawnZ(260))
      };
    }
  }

  CC.TrafficManager = TrafficManager;
})(window.CaddeCity = window.CaddeCity || {});
