(function (CC) {
  'use strict';

  const M = CC.MathUtil;
  const CFG = CC.CONFIG;

  // Shared pristine Fiat Egea GLB template registry for Online OpponentPool (Zero extra network fetches!)
  CC._egeaGlbTemplate = CC._egeaGlbTemplate || null;
  CC._egeaGlbWaiters = CC._egeaGlbWaiters || [];
  CC.onEgeaGlbReady = function onEgeaGlbReady(cb) {
    if (typeof cb !== 'function') return;
    if (CC._egeaGlbTemplate) {
      try { cb(CC._egeaGlbTemplate); } catch (e) {}
    } else {
      CC._egeaGlbWaiters.push(cb);
    }
  };

  // Merge static non-interactive GLB sub-meshes under a node into 1 vertex-colored BufferGeometry
  // Cuts Fiat Tipo/Egea Sedan from 51 draw calls down to 15 draw calls (-71%) across Player + 3 Online Rivals!
  function mergeStaticSubMeshes(parentNode, keepMatNames, matOpts) {
    if (!parentNode) return;
    parentNode.updateMatrixWorld(true);
    const invParent = new THREE.Matrix4().copy(parentNode.matrixWorld).invert();
    const relMat = new THREE.Matrix4();
    const normMat = new THREE.Matrix3();
    const vPos = new THREE.Vector3();
    const vNorm = new THREE.Vector3();

    const toMerge = [];
    parentNode.traverse((child) => {
      if (!child.isMesh || !child.geometry || !child.material) return;
      const mName = (child.material.name || '').toLowerCase();
      if (keepMatNames.has(mName)) return;
      const posAttr = child.geometry.attributes.position;
      if (!posAttr || posAttr.count === 0) return;
      toMerge.push(child);
    });
    if (toMerge.length < 2) return;

    let totalVerts = 0;
    for (let i = 0; i < toMerge.length; i++) {
      const geo = toMerge[i].geometry;
      totalVerts += geo.index ? geo.index.count : geo.attributes.position.count;
    }
    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const colors = new Float32Array(totalVerts * 3);

    let ptr = 0;
    for (let i = 0; i < toMerge.length; i++) {
      const mesh = toMerge[i];
      const geo = mesh.geometry;
      const posAttr = geo.attributes.position;
      const normAttr = geo.attributes.normal;
      const idxAttr = geo.index;
      const col = mesh.material.color || new THREE.Color(0x22262e);
      const r = col.r, g = col.g, b = col.b;

      relMat.multiplyMatrices(invParent, mesh.matrixWorld);
      normMat.getNormalMatrix(relMat);

      const count = idxAttr ? idxAttr.count : posAttr.count;
      for (let k = 0; k < count; k++) {
        const vi = idxAttr ? idxAttr.getX(k) : k;
        vPos.set(posAttr.getX(vi), posAttr.getY(vi), posAttr.getZ(vi)).applyMatrix4(relMat);
        positions[ptr] = vPos.x;
        positions[ptr + 1] = vPos.y;
        positions[ptr + 2] = vPos.z;

        if (normAttr) {
          vNorm.set(normAttr.getX(vi), normAttr.getY(vi), normAttr.getZ(vi)).applyMatrix3(normMat).normalize();
          normals[ptr] = vNorm.x;
          normals[ptr + 1] = vNorm.y;
          normals[ptr + 2] = vNorm.z;
        } else {
          normals[ptr] = 0; normals[ptr + 1] = 1; normals[ptr + 2] = 0;
        }
        colors[ptr] = r;
        colors[ptr + 1] = g;
        colors[ptr + 2] = b;
        ptr += 3;
      }
    }

    const mergedGeo = new THREE.BufferGeometry();
    mergedGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    mergedGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    mergedGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mergedMat = new THREE.MeshStandardMaterial(Object.assign({
      name: 'merged_static_trim',
      vertexColors: true,
      roughness: 0.56,
      metalness: 0.26,
      envMapIntensity: 0.85
    }, matOpts || {}));
    const mergedMesh = new THREE.Mesh(mergedGeo, mergedMat);
    mergedMesh.name = parentNode.name + '_MergedTrim';

    for (let i = 0; i < toMerge.length; i++) {
      const m = toMerge[i];
      if (m.parent) m.parent.remove(m);
      try { m.geometry.dispose(); } catch (e) {}
    }
    parentNode.add(mergedMesh);
  }

  function optimizeEgeaGlbInPlace(model) {
    try {
      const chassisKeep = new Set(['body', 'white_led', 'r_glass', 'd_glass', 'glass', 'chrome']);
      const wheelKeep = new Set(['silver']);
      const chassis = model.getObjectByName('Chassis');
      if (chassis) mergeStaticSubMeshes(chassis, chassisKeep, { roughness: 0.54, metalness: 0.28 });
      const wheelNames = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'];
      for (let i = 0; i < wheelNames.length; i++) {
        const wObj = model.getObjectByName(wheelNames[i]);
        if (wObj) mergeStaticSubMeshes(wObj, wheelKeep, { roughness: 0.78, metalness: 0.22 });
      }
    } catch (e) {}
  }

  function roundRectPath(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  // Smooth rounded-corner 3D automotive panel helper (low-poly beveled ExtrudeGeometry, centered at origin)
  function makeRoundedBoxGeo(w, h, d, r = 0.014, bevel = 0.005, curveSegs = 8) {
    const hw = w * 0.5, hh = h * 0.5;
    const rad = Math.min(r, hw * 0.92, hh * 0.92);
    const s = new THREE.Shape();
    s.moveTo(-hw + rad, -hh);
    s.lineTo(hw - rad, -hh);
    s.quadraticCurveTo(hw, -hh, hw, -hh + rad);
    s.lineTo(hw, hh - rad);
    s.quadraticCurveTo(hw, hh, hw - rad, hh);
    s.lineTo(-hw + rad, hh);
    s.quadraticCurveTo(-hw, hh, -hw, hh - rad);
    s.lineTo(-hw, -hh + rad);
    s.quadraticCurveTo(-hw, -hh, -hw + rad, -hh);

    const b = Math.min(bevel, d * 0.42);
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: Math.max(0.002, d - b * 2),
      bevelEnabled: b > 0,
      bevelThickness: b,
      bevelSize: b,
      bevelSegments: 3,
      curveSegments: curveSegs
    });
    geo.center();
    return geo;
  }

  // Flat rounded-corner 2D mesh with properly normalized [0..1] UVs (for flush mirror glass surfaces)
  function makeRoundedPlaneGeo(w, h, r = 0.015, curveSegs = 8) {
    const hw = w * 0.5, hh = h * 0.5;
    const rad = Math.min(r, hw * 0.92, hh * 0.92);
    const s = new THREE.Shape();
    s.moveTo(-hw + rad, -hh);
    s.lineTo(hw - rad, -hh);
    s.quadraticCurveTo(hw, -hh, hw, -hh + rad);
    s.lineTo(hw, hh - rad);
    s.quadraticCurveTo(hw, hh, hw - rad, hh);
    s.lineTo(-hw + rad, hh);
    s.quadraticCurveTo(-hw, hh, -hw, hh - rad);
    s.lineTo(-hw, -hh + rad);
    s.quadraticCurveTo(-hw, -hh, -hw + rad, -hh);

    const geo = new THREE.ShapeGeometry(s, curveSegs);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, (pos.getX(i) + hw) / w, (pos.getY(i) + hh) / h);
    }
    uv.needsUpdate = true;
    return geo;
  }

  // Flowing sculpted Fiat Egea curved dashboard body (cross-section in Z/Y extruded smoothly across cabin X)
  function makeSculptedDashGeo(width) {
    const s = new THREE.Shape();
    // Shape X -> -Z (depth forward), Shape Y -> Y (height)
    // Back (windshield base) at sx = 0.44, driver-facing rounded bullnose lip at sx = -0.02
    s.moveTo(0.44, -0.05);
    s.lineTo(0.44, 0.08);
    // Gentle curved top surface sweeping softly up toward driver brow
    s.quadraticCurveTo(0.24, 0.138, 0.05, 0.132);
    // Smooth rounded automotive bullnose edge facing cabin
    s.quadraticCurveTo(-0.02, 0.126, -0.028, 0.068);
    // Softly tucked lower edge curving cleanly back toward knee bolster
    s.quadraticCurveTo(-0.025, 0.010, 0.04, -0.03);
    s.lineTo(0.44, -0.05);

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: width - 0.04,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.018,
      bevelSegments: 4,
      curveSegments: 10
    });
    geo.translate(0, 0, -(width - 0.04) * 0.5);
    // Rotate +90° around Y so shape X maps to -Z (forward) and extrusion depth maps cleanly along cabin X
    geo.rotateY(Math.PI / 2);
    geo.computeVertexNormals();
    return geo;
  }

  // Smooth wide-shouldered Fiat Egea domed gauge binnacle hood (clears both twin circular dials 100%!)
  function makeCurvedBinnacleHoodGeo(outerW, outerH, depth, wall = 0.020) {
    const hw = outerW * 0.5;
    const s = new THREE.Shape();
    s.moveTo(-hw, 0);
    s.bezierCurveTo(-hw - 0.004, outerH * 0.88, -hw * 0.62, outerH + 0.018, 0, outerH + 0.022);
    s.bezierCurveTo(hw * 0.62, outerH + 0.018, hw + 0.004, outerH * 0.88, hw, 0);
    s.lineTo(hw - wall, 0);
    s.bezierCurveTo(hw - wall, outerH * 0.82, hw * 0.56, outerH + 0.018 - wall, 0, outerH + 0.022 - wall);
    s.bezierCurveTo(-(hw * 0.56), outerH + 0.018 - wall, -(hw - wall), outerH * 0.82, -(hw - wall), 0);
    s.closePath();

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: depth,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.007,
      bevelSegments: 3,
      curveSegments: 16
    });
    geo.translate(0, 0, -depth * 0.5);
    geo.computeVertexNormals();
    return geo;
  }

  class PlayerCar {
    constructor(scene, texFactory) {
      this.scene = scene;
      this.tf = texFactory;

      // Root sits cleanly at geometric vehicle center (car.x, 0, 0)
      this.root = new THREE.Group();
      scene.add(this.root);

      // Cockpit sub-root shifted so driver is LHD while car body stays symmetric at x=0
      this.cockpitRoot = new THREE.Group();
      this.cockpitRoot.position.x = CFG.COCKPIT_SHIFT_X;
      this.root.add(this.cockpitRoot);

      // Exterior sub-root (visible in 3rd-person Chase Cam)
      this.exteriorRoot = new THREE.Group();
      this.exteriorRoot.visible = false;
      this.root.add(this.exteriorRoot);

      // Shared cabin light (softly illuminates both Egea front cockpit and enclosed rear cabin)
      this.cabinLight = new THREE.PointLight(0xfff4eb, 0.95, 6.2);
      this.cabinLight.position.set(0.24, 1.44, 0.25);
      this.cockpitRoot.add(this.cabinLight);

      // Aesthetic Headlight Road Projection (Default: Warm Halogen Yellow; Upgradeable: 6000K Ice-White Xenon)
      this._xenonMode = false;
      this._baseBeamOpacity = 0.0;
      this._underglowActive = false;
      this._underglowRgbMode = false;

      const roadBeamTex = texFactory.getHeadlightRoadTexture();
      const beamFadeTex = texFactory.getBeamFadeTexture();
      const underglowTex = texFactory.getUnderglowTexture();

      this.headlightRoadMat = new THREE.MeshBasicMaterial({
        map: roadBeamTex,
        color: 0xffcc66, // Default warm Halogen yellow
        transparent: true,
        opacity: 0.14,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      this.headlightRoadMesh = new THREE.Mesh(new THREE.PlaneGeometry(8.8, 34), this.headlightRoadMat);
      this.headlightRoadMesh.rotation.x = -Math.PI / 2;
      this.headlightRoadMesh.position.set(0, 0.042, -18.8);
      this.root.add(this.headlightRoadMesh);

      // Subtle volumetric low-beam haze cones (soft longitudinal fade, zero hard edges)
      this.headlightBeamMat = new THREE.MeshBasicMaterial({
        map: beamFadeTex,
        color: 0xffd97d,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      [-0.64, 0.64].forEach(x => {
        const beam = new THREE.Mesh(new THREE.ConeGeometry(2.1, 22, 16, 1, true), this.headlightBeamMat);
        beam.rotation.x = Math.PI / 2 - 0.05;
        beam.scale.set(1, 1, 0.30);
        beam.position.set(x, 0.44, -12.8);
        this.root.add(beam);
      });

      // Soft headlamp lens glow sprites (visible in front reflections / chase cam)
      this.lowBeamHaloMat = new THREE.SpriteMaterial({
        map: texFactory.getLampHaloTexture(),
        color: 0xffd670,
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      [-0.68, 0.68].forEach(x => {
        const hHalo = new THREE.Sprite(this.lowBeamHaloMat);
        hHalo.position.set(x, 0.64, -2.26);
        hHalo.scale.set(1.25, 0.95, 1);
        this.root.add(hHalo);
      });

      // Underglow Neon Road Pool (mounted on root so asphalt glow renders smoothly under the Fiat Egea)
      this.underglowRoadMat = new THREE.MeshBasicMaterial({
        map: underglowTex,
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      this.underglowRoadMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 6.2), this.underglowRoadMat);
      this.underglowRoadMesh.rotation.x = -Math.PI / 2;
      this.underglowRoadMesh.position.set(0, 0.036, 0.0);
      this.underglowRoadMesh.visible = false;
      this.root.add(this.underglowRoadMesh);

      // High-Beam Selektör Cones + Glare Flares (warm halogen bright or cool-white Xenon flash)
      this.highBeamMat = new THREE.MeshBasicMaterial({
        map: beamFadeTex,
        color: 0xffe49e,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      this.highBeamFlareMat = new THREE.SpriteMaterial({
        map: texFactory.getLampHaloTexture(),
        color: 0xffe49e,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      [-0.66, 0.66].forEach(x => {
        const hb = new THREE.Mesh(new THREE.ConeGeometry(3.9, 52, 16, 1, true), this.highBeamMat);
        hb.rotation.x = Math.PI / 2 - 0.03;
        hb.scale.set(1, 1, 0.36);
        hb.position.set(x, 0.56, -27.5);
        this.root.add(hb);

        const flare = new THREE.Sprite(this.highBeamFlareMat);
        flare.position.set(x, 0.66, -2.32);
        flare.scale.set(2.3, 2.3, 1);
        this.root.add(flare);
      });

      // Shared materials (Phase 4: True sRGB->Linear deep Fiat Egea charcoal-black palette + procedural micro-grain bumpMaps + crisp satin-chrome contrast!)
      const srgbCol = (hex) => new THREE.Color(hex).convertSRGBToLinear();
      const dashBump = texFactory.getDashGrainBumpTexture();
      const leatherBump = texFactory.getLeatherGrainBumpTexture();
      const seatBump = texFactory.getSeatFabricBumpTexture();
      const headlinerBump = texFactory.getHeadlinerBumpTexture();

      this.dashMat = new THREE.MeshStandardMaterial({
        color: srgbCol(0x232730),
        bumpMap: dashBump,
        bumpScale: 0.0024,
        roughness: 0.84,
        metalness: 0.05
      });
      this.trimMat = new THREE.MeshStandardMaterial({
        color: srgbCol(0x2b303c),
        bumpMap: dashBump,
        bumpScale: 0.0018,
        roughness: 0.68,
        metalness: 0.14
      });
      this.chromeMat = new THREE.MeshStandardMaterial({
        color: srgbCol(0xf1f5f9),
        metalness: 0.96,
        roughness: 0.12
      });
      this.leatherMat = new THREE.MeshStandardMaterial({
        color: srgbCol(0x1b1e26),
        bumpMap: leatherBump,
        bumpScale: 0.0028,
        roughness: 0.60,
        metalness: 0.07
      });
      this.headlinerMat = new THREE.MeshStandardMaterial({
        color: srgbCol(0xb6bcc6),
        bumpMap: headlinerBump,
        bumpScale: 0.0015,
        roughness: 0.92,
        metalness: 0.02
      });
      this.seatFabricMat = new THREE.MeshStandardMaterial({
        map: texFactory.makeSeatFabricTexture(),
        bumpMap: seatBump,
        bumpScale: 0.0032,
        roughness: 0.86,
        metalness: 0.04
      });
      this.carpetMat = new THREE.MeshStandardMaterial({
        color: srgbCol(0x14171f),
        bumpMap: seatBump,
        bumpScale: 0.004,
        roughness: 0.96,
        metalness: 0.02
      });
      this.egeaRedMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, metalness: 0.72, roughness: 0.22 });
      this.skinMat = new THREE.MeshStandardMaterial({ color: srgbCol(0xdca280), roughness: 0.56 });
      this.wheelLeatherMat = new THREE.MeshStandardMaterial({
        color: srgbCol(0x16181f),
        bumpMap: leatherBump,
        bumpScale: 0.0032,
        roughness: 0.52,
        metalness: 0.06
      });
      this.pianoBlackMat = new THREE.MeshStandardMaterial({
        color: srgbCol(0x0b0d12),
        roughness: 0.11,
        metalness: 0.42
      });
      this.aluMat = new THREE.MeshStandardMaterial({
        color: srgbCol(0xdce3ec),
        roughness: 0.19,
        metalness: 0.92
      });
      this.stitchMat = new THREE.MeshBasicMaterial({ color: 0xdbe4ee });
      this.ambientLedMat = new THREE.MeshBasicMaterial({ color: 0xff2d2d, toneMapped: false });

      // Pre-allocated scratch vectors (ZERO per-frame GC!)
      this._vHandLeft = new THREE.Vector3();
      this._vHandRight = new THREE.Vector3();
      this._vWheelHand = new THREE.Vector3();
      this._vLeftWindowPose = new THREE.Vector3(-0.62, 1.035, -0.34);
      this._vLeftPuffPose = new THREE.Vector3(-0.11, 1.18, -0.05);
      this._vSmokeOrigin = new THREE.Vector3();
      this._vWindup = new THREE.Vector3(0.068, 1.015, -0.105);
      this._vSlam = new THREE.Vector3();
      this._vBack = new THREE.Vector3();
      this._vCassHand = new THREE.Vector3(0.46, 0.78, -0.25);
      this._vCassSlot = new THREE.Vector3(0.398, 0.674, -0.425);
      this._vCassIn = new THREE.Vector3(0.398, 0.674, -0.535);
      this._vTemp = new THREE.Vector3();
      this._vCanMouth = new THREE.Vector3(-0.025, 1.185, 0.20);
      this._vCanPos = new THREE.Vector3();
      this._vCanGrip = new THREE.Vector3();
      // Pre-allocated vectors for smooth zero-GC right-hand leg caress animation
      this._vCaressStart = new THREE.Vector3(0.67, 0.755, -0.09);
      this._vCaressEnd = new THREE.Vector3(0.71, 0.735, -0.26);
      this._vCaressCur = new THREE.Vector3();

      this.RADIO_W = 768;
      this.RADIO_H = 432;
      this.RADIO_BTNS = ['eject', 'prev', 'play', 'next', 'voldown', 'volup'].map((id, i) => ({
        id, x: 22 + i * 122.4, y: 352, w: 112, h: 62
      }));
      this.RADIO_CASS_AREA = { x: 26, y: 66, w: 292, h: 270 };
      this.specLevels = new Array(28).fill(0);
      // Centered cleanly on the tunnel squarely between driver (-0.02) and passenger (+0.84)
      this.SHIFT_X = 0.41;
      this.SHIFT_Y = 0.650;
      this.SHIFT_Z = -0.22;

      this._buildCockpit();
      this._buildExterior();

      // Calibrate interior reflections: gleaming satin chrome & piano black vs refined matte-grained leather/dash
      this.cockpitRoot.traverse(o => {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach(m => {
          if (m && m.isMeshStandardMaterial) {
            if (m.metalness >= 0.85) m.envMapIntensity = 1.32;
            else if (m.roughness <= 0.15) m.envMapIntensity = 0.95;
            else m.envMapIntensity = 0.30;
          }
        });
      });

      this._extRoll = 0;
      this._extPitch = 0;
      this._wheelSpin = 0;
    }

    setViewMode(mode) {
      const isChase = mode === 'chase';
      this.cockpitRoot.visible = !isChase;
      this.exteriorRoot.visible = isChase;
    }

    setLighting(cabinIntensity, beamOpacity) {
      this.cabinLight.intensity = cabinIntensity;
      this._baseBeamOpacity = beamOpacity || 0;
      this._syncHeadlightAndUnderglowIntensity();
    }

    _syncHeadlightAndUnderglowIntensity() {
      const b = this._baseBeamOpacity || 0;
      const isXenon = !!this._xenonMode;
      // Aesthetic road-hugging projection: subtle warm/xenon cast in daytime, vivid projector spread in night/storm
      const roadOp = b > 0.01
        ? Math.min(isXenon ? 0.94 : 0.78, 0.28 + b * (isXenon ? 3.5 : 2.8))
        : (isXenon ? 0.22 : 0.14);
      if (this.headlightRoadMat) this.headlightRoadMat.opacity = roadOp;
      if (this.headlightRoadMesh) {
        this.headlightRoadMesh.scale.set(isXenon ? 1.08 : 1.0, isXenon ? 1.18 : 1.0, 1);
      }
      // Subtle volumetric haze only when dusk/night/storm/snow
      if (this.headlightBeamMat) {
        this.headlightBeamMat.opacity = b > 0.01 ? b * (isXenon ? 0.62 : 0.46) : 0.0;
      }
      if (this.lowBeamHaloMat) {
        this.lowBeamHaloMat.opacity = b > 0.01 ? (isXenon ? 0.78 : 0.60) : (isXenon ? 0.36 : 0.24);
      }
      // Underglow road halo intensity (brighter at night/storm, clean tasteful neon in daylight)
      if (this.underglowRoadMat && this.underglowRoadMesh) {
        const showUg = !!this._underglowActive;
        this.underglowRoadMesh.visible = showUg;
        this.underglowRoadMat.opacity = showUg ? (b > 0.08 ? 0.90 : 0.56) : 0.0;
      }
      if (this.underglowTubeGroup) {
        this.underglowTubeGroup.visible = !!this._underglowActive;
      }
    }

    // ==================== 1ST PERSON FIAT EGEA COCKPIT ====================
    _buildCockpit() {
      const cg = this.cockpitRoot;
      const tf = this.tf;

      // Red Egea Hood
      const hoodMesh = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.06, 1.45), this.egeaRedMat);
      hoodMesh.position.set(0.32, 0.87, -1.42);
      hoodMesh.rotation.x = 0.09;
      cg.add(hoodMesh);
      [-0.22, 0.86].forEach(x => {
        const crease = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.025, 1.35), this.egeaRedMat);
        crease.position.set(x, 0.905, -1.42);
        crease.rotation.x = 0.09;
        cg.add(crease);
      });

      // Sleek Articulated Dual Fiat Egea Windshield Wipers (cockpit-only, slim non-obstructing blades tilted flush to glass!)
      const wiperArmMat = new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.48, metalness: 0.35 });
      const wiperBladeMat = new THREE.MeshStandardMaterial({ color: 0x05070a, roughness: 0.85, metalness: 0.05 });
      const makeWiper = (px, armLen, bladeLen) => {
        const mount = new THREE.Group();
        mount.position.set(px, 0.935, -0.76);
        mount.rotation.x = -0.54; // Matches Egea windshield slope so blades glide smoothly across the glass
        const piv = new THREE.Group();
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.016, 8), wiperArmMat);
        hub.rotation.x = Math.PI / 2;
        piv.add(hub);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.011, armLen, 0.010), wiperArmMat);
        arm.position.y = armLen * 0.5;
        piv.add(arm);
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.008, bladeLen, 0.013), wiperBladeMat);
        blade.position.set(0.004, armLen * 0.78, -0.006);
        piv.add(blade);
        piv.rotation.z = -1.36; // Parked cleanly out of sightline at lower windshield cowl
        mount.add(piv);
        cg.add(mount);
        return piv;
      };
      this.wiperLeft = makeWiper(-0.24, 0.42, 0.36);
      this.wiperRight = makeWiper(0.32, 0.40, 0.34);

      // Sculpted Curved Fiat Egea Dashboard, Soft-Beveled Console, Sweeping Chrome Trim & Pill Side Vents
      const dashSculpted = new THREE.Mesh(makeSculptedDashGeo(1.84), this.dashMat);
      dashSculpted.position.set(0.33, 0.805, -0.522);
      cg.add(dashSculpted);

      // Softly beveled lower knee-bolster dash apron
      const dashLower = new THREE.Mesh(makeRoundedBoxGeo(1.82, 0.36, 0.24, 0.032, 0.012, 8), this.trimMat);
      dashLower.position.set(0.33, 0.675, -0.625);
      cg.add(dashLower);

      // Softly rounded Center Console Body (blends smoothly into curved dash top around y=0.985)
      const centerConsole = new THREE.Mesh(makeRoundedBoxGeo(0.365, 0.41, 0.20, 0.032, 0.012, 8), this.dashMat);
      centerConsole.position.set(0.41, 0.785, -0.588);
      cg.add(centerConsole);

      // Softly beveled Center Tunnel running cleanly between driver & passenger seats
      const centerTunnel = new THREE.Mesh(makeRoundedBoxGeo(0.34, 0.24, 1.12, 0.032, 0.014, 8), this.trimMat);
      centerTunnel.position.set(0.41, 0.51, -0.06);
      cg.add(centerTunnel);

      // Signature Fiat Egea sweeping brushed satin-chrome horizontal dash accent bar (rounded ends)
      const dashChromeRight = new THREE.Mesh(makeRoundedBoxGeo(0.62, 0.010, 0.014, 0.004, 0.002, 6), this.aluMat);
      dashChromeRight.position.set(0.90, 0.855, -0.506);
      cg.add(dashChromeRight);

      const dashChromeLeft = new THREE.Mesh(makeRoundedBoxGeo(0.28, 0.010, 0.014, 0.004, 0.002, 6), this.aluMat);
      dashChromeLeft.position.set(-0.36, 0.875, -0.516);
      cg.add(dashChromeLeft);

      // ---- Decorative Left-of-Steering-Wheel Fiat Egea Control Pod (Headlight Leveling, Cluster Dimmer, Fog Lamps, ESP/Trunk — purely decorative!) ----
      const leftPodGroup = new THREE.Group();
      leftPodGroup.position.set(-0.335, 0.802, -0.464);
      leftPodGroup.rotation.y = 0.16;
      leftPodGroup.rotation.x = -0.06;
      cg.add(leftPodGroup);

      const leftPodHousing = new THREE.Mesh(makeRoundedBoxGeo(0.148, 0.074, 0.018, 0.010, 0.003, 6), this.pianoBlackMat);
      leftPodGroup.add(leftPodHousing);
      const leftPodChrome = new THREE.Mesh(makeRoundedBoxGeo(0.144, 0.005, 0.020, 0.002, 0.001, 4), this.aluMat);
      leftPodChrome.position.set(0, -0.036, 0.002);
      leftPodGroup.add(leftPodChrome);
      const leftPodFace = new THREE.Mesh(
        new THREE.PlaneGeometry(0.136, 0.066),
        new THREE.MeshBasicMaterial({ map: tf.makeLeftDashSwitchPodTexture(), toneMapped: false })
      );
      leftPodFace.position.z = 0.0096;
      leftPodGroup.add(leftPodFace);
      // Tactile 3D decorative rotary dimmer thumbwheel & top button bevel ridge
      const dimmerWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.010, 14), this.trimMat);
      dimmerWheel.rotation.z = Math.PI / 2;
      dimmerWheel.position.set(-0.056, -0.015, 0.010);
      leftPodGroup.add(dimmerWheel);
      [-0.044, -0.014, 0.018, 0.048].forEach(bx => {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.005, 0.005), this.trimMat);
        cap.position.set(bx, 0.027, 0.011);
        leftPodGroup.add(cap);
      });

      // Top-of-Dashboard Slotted Windshield Defroster Vent Grilles + Subtle Passenger AIRBAG Embossing (from Fiat Egea photo!)
      [-0.02, 0.72].forEach(dx => {
        const defVent = new THREE.Mesh(makeRoundedBoxGeo(0.42, 0.008, 0.032, 0.006, 0.002, 6), this.pianoBlackMat);
        defVent.position.set(dx, 0.996, -0.66);
        cg.add(defVent);
      });
      const dashAirbagBadge = new THREE.Mesh(
        new THREE.PlaneGeometry(0.105, 0.024),
        new THREE.MeshBasicMaterial({ map: tf.makeDashAirbagEmbossedTexture(), transparent: true, depthWrite: false })
      );
      dashAirbagBadge.position.set(0.90, 0.916, -0.502);
      cg.add(dashAirbagBadge);

      // Driver Footwell 3-Pedal Assembly (Clutch, Brake, Gas) & Dead-Pedal Footrest (brushed aluminum + dark rubber grips)
      const pedalSpecs = [
        { x: -0.145, w: 0.048, h: 0.068, y: 0.405, z: -0.57 }, // Clutch
        { x: -0.045, w: 0.054, h: 0.068, y: 0.408, z: -0.56 }, // Brake
        { x:  0.062, w: 0.040, h: 0.095, y: 0.395, z: -0.58 }  // Gas
      ];
      pedalSpecs.forEach(p => {
        const stem = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.14, 0.012), this.trimMat);
        stem.position.set(p.x, p.y + 0.08, p.z - 0.02);
        stem.rotation.x = 0.25;
        cg.add(stem);
        const pad = new THREE.Mesh(makeRoundedBoxGeo(p.w, p.h, 0.010, 0.008, 0.002, 4), this.aluMat);
        pad.position.set(p.x, p.y, p.z);
        pad.rotation.x = -0.35;
        cg.add(pad);
        const grip = new THREE.Mesh(new THREE.BoxGeometry(p.w * 0.72, p.h * 0.72, 0.012), this.pianoBlackMat);
        grip.position.set(p.x, p.y, p.z + 0.001);
        grip.rotation.x = -0.35;
        cg.add(grip);
      });
      const deadPedal = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.14, 0.012), this.trimMat);
      deadPedal.position.set(-0.245, 0.38, -0.56);
      deadPedal.rotation.x = -0.45;
      cg.add(deadPedal);

      // Pill-Rounded Side Fiat Egea Air Vents (Left & Right ends of dashboard)
      const sideVentFrameGeo = makeRoundedBoxGeo(0.145, 0.054, 0.018, 0.022, 0.004, 8);
      const sideVentCoreGeo = makeRoundedBoxGeo(0.130, 0.040, 0.022, 0.018, 0.003, 8);
      const sideVentLouverGeo = new THREE.BoxGeometry(0.114, 0.004, 0.025);
      [-0.44, 1.10].forEach(vx => {
        const vg = new THREE.Group();
        vg.position.set(vx, 0.888, vx < 0 ? -0.478 : -0.492);
        vg.rotation.y = vx < 0 ? 0.22 : -0.22;
        vg.add(new THREE.Mesh(sideVentFrameGeo, this.aluMat));
        vg.add(new THREE.Mesh(sideVentCoreGeo, this.pianoBlackMat));
        [-0.011, 0, 0.011].forEach(ly => {
          const lv = new THREE.Mesh(sideVentLouverGeo, this.trimMat);
          lv.position.y = ly;
          vg.add(lv);
        });
        cg.add(vg);
      });

      // Soft-cornered Glovebox with Egea satin-chrome latch handle
      const glovebox = new THREE.Mesh(makeRoundedBoxGeo(0.56, 0.22, 0.04, 0.022, 0.008, 8), this.leatherMat);
      glovebox.position.set(0.92, 0.70, -0.518);
      cg.add(glovebox);
      const gloveHandle = new THREE.Mesh(makeRoundedBoxGeo(0.095, 0.020, 0.016, 0.007, 0.003, 6), this.aluMat);
      gloveHandle.position.set(0.76, 0.78, -0.493);
      cg.add(gloveHandle);

      // A-Pillars (Authentic Fiat Egea light-grey headliner inner trim + dark exterior backing)
      const pillarInnerGeo = new THREE.BoxGeometry(0.088, 0.88, 0.082);
      const pillarOuterGeo = new THREE.BoxGeometry(0.094, 0.88, 0.024);
      [-0.56, 1.22].forEach(px => {
        const pg = new THREE.Group();
        pg.position.set(px, 1.32, -0.58);
        pg.rotation.x = 0.46;
        pg.rotation.z = px < 0 ? -0.05 : 0.05;
        pg.add(new THREE.Mesh(pillarInnerGeo, this.headlinerMat));
        const pOut = new THREE.Mesh(pillarOuterGeo, this.dashMat);
        pOut.position.z = -0.042;
        pg.add(pOut);
        cg.add(pg);
      });

      // Full Light-Grey Headliner Roof (stretches seamlessly from windshield header all the way to C-pillars)
      const roofHeadliner = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.06, 2.22), this.headlinerMat);
      roofHeadliner.position.set(0.33, 1.71, 0.56);
      cg.add(roofHeadliner);
      const roofFrontHeader = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.09, 0.22), this.headlinerMat);
      roofFrontHeader.position.set(0.33, 1.67, -0.44);
      cg.add(roofFrontHeader);

      // Sun Visors (Driver & Passenger with Airbag Warning Sticker like in Egea photo!)
      const visorGeo = new THREE.BoxGeometry(0.46, 0.022, 0.16);
      const visorDriver = new THREE.Mesh(visorGeo, this.headlinerMat);
      visorDriver.position.set(-0.04, 1.635, -0.43);
      visorDriver.rotation.x = 0.18;
      cg.add(visorDriver);

      const visorPass = new THREE.Mesh(visorGeo, this.headlinerMat);
      visorPass.position.set(0.76, 1.635, -0.43);
      visorPass.rotation.x = 0.18;
      cg.add(visorPass);

      const airbagSticker = new THREE.Mesh(
        new THREE.PlaneGeometry(0.16, 0.058),
        new THREE.MeshBasicMaterial({ map: tf.makeAirbagStickerTexture() })
      );
      airbagSticker.position.set(0.76, 1.622, -0.43);
      airbagSticker.rotation.x = Math.PI / 2 + 0.18;
      cg.add(airbagSticker);

      // Overhead Sculpted Fiat Egea Dome Map-Light Console + Rain/Light Sensor Windshield Shroud (from reference photo!)
      const domeConsole = new THREE.Mesh(makeRoundedBoxGeo(0.25, 0.038, 0.145, 0.018, 0.006, 8), this.trimMat);
      domeConsole.position.set(0.33, 1.655, -0.34);
      cg.add(domeConsole);
      const domeChromeTrim = new THREE.Mesh(makeRoundedBoxGeo(0.22, 0.006, 0.115, 0.012, 0.002, 6), this.aluMat);
      domeChromeTrim.position.set(0.33, 1.637, -0.34);
      cg.add(domeChromeTrim);
      const domeLensMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
      [-0.062, 0.062].forEach(lx => {
        const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.064, 0.044), domeLensMat);
        lens.rotation.x = Math.PI / 2;
        lens.position.set(0.33 + lx, 1.6335, -0.34);
        cg.add(lens);
      });
      // Center map-light rocker switches & Bluetooth microphone slots
      [-0.016, 0, 0.016].forEach(sx => {
        const sw = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.008, 0.022), this.pianoBlackMat);
        sw.position.set(0.33 + sx, 1.635, -0.325);
        cg.add(sw);
      });
      const rainSensorPod = new THREE.Mesh(makeRoundedBoxGeo(0.088, 0.048, 0.105, 0.014, 0.005, 6), this.pianoBlackMat);
      rainSensorPod.position.set(0.32, 1.635, -0.455);
      rainSensorPod.rotation.x = 0.42;
      cg.add(rainSensorPod);

      // Front Doors (Detailed Egea upper sill, chrome door handles, contoured armrests, driver 4-window switch pod & speakers)
      const doorUpperGeo = new THREE.BoxGeometry(0.10, 0.24, 1.18);
      const doorLowerGeo = new THREE.BoxGeometry(0.11, 0.44, 1.18);
      const doorArmrestGeo = new THREE.BoxGeometry(0.085, 0.065, 0.68);
      const doorHandleRecessGeo = new THREE.BoxGeometry(0.022, 0.056, 0.15);
      const doorHandleLeverGeo = new THREE.BoxGeometry(0.018, 0.022, 0.115);
      const speakerRingGeo = new THREE.TorusGeometry(0.075, 0.006, 6, 18);
      const speakerConeGeo = new THREE.CircleGeometry(0.072, 16);

      [-1, 1].forEach(side => {
        const dx = side < 0 ? -0.61 : 1.27;
        const innerDir = side < 0 ? 1 : -1;

        const dUpper = new THREE.Mesh(doorUpperGeo, this.dashMat);
        dUpper.position.set(dx, 0.86, -0.10);
        cg.add(dUpper);

        const dLower = new THREE.Mesh(doorLowerGeo, this.trimMat);
        dLower.position.set(dx, 0.52, -0.10);
        cg.add(dLower);

        // Sculpted padded leather armrest
        const armrest = new THREE.Mesh(doorArmrestGeo, this.leatherMat);
        armrest.position.set(dx + innerDir * 0.045, 0.72, -0.06);
        cg.add(armrest);

        // Chrome inner door pull handle inside dark recess
        const recess = new THREE.Mesh(doorHandleRecessGeo, this.pianoBlackMat);
        recess.position.set(dx + innerDir * 0.050, 0.875, -0.32);
        cg.add(recess);

        const lever = new THREE.Mesh(doorHandleLeverGeo, this.aluMat);
        lever.position.set(dx + innerDir * 0.060, 0.875, -0.32);
        cg.add(lever);

        // Door lower speaker grille (perforated acoustic texture + satin-chrome trim ring)
        const spkRing = new THREE.Mesh(speakerRingGeo, this.aluMat);
        spkRing.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
        spkRing.position.set(dx + innerDir * 0.058, 0.50, -0.38);
        cg.add(spkRing);

        const spkCone = new THREE.Mesh(speakerConeGeo, new THREE.MeshStandardMaterial({
          map: tf.makeSpeakerGrilleTexture(),
          roughness: 0.72,
          metalness: 0.25
        }));
        spkCone.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
        spkCone.position.set(dx + innerDir * 0.057, 0.50, -0.38);
        cg.add(spkCone);

        // A-Pillar corner tweeter pod + curved door grab handle recess + contrasting armrest stitching (from Egea photo!)
        const tweeterPod = new THREE.Mesh(makeRoundedBoxGeo(0.036, 0.075, 0.088, 0.010, 0.004, 6), this.pianoBlackMat);
        tweeterPod.position.set(dx + innerDir * 0.032, 0.995, -0.51);
        cg.add(tweeterPod);

        const pullPocket = new THREE.Mesh(makeRoundedBoxGeo(0.032, 0.032, 0.16, 0.008, 0.003, 6), this.pianoBlackMat);
        pullPocket.position.set(dx + innerDir * 0.060, 0.755, -0.22);
        cg.add(pullPocket);

        const armStitch = new THREE.Mesh(new THREE.BoxGeometry(0.0028, 0.0028, 0.64), this.stitchMat);
        armStitch.position.set(dx + innerDir * 0.082, 0.753, -0.06);
        cg.add(armStitch);
      });

      // Driver-side Left Door 4-Window Electric Switch Panel + Mirror Joystick
      const winSwitchPanel = new THREE.Mesh(
        new THREE.PlaneGeometry(0.062, 0.165),
        new THREE.MeshBasicMaterial({ map: tf.makeDoorWindowSwitchTexture(), toneMapped: false })
      );
      winSwitchPanel.rotation.x = -Math.PI / 2 + 0.16;
      winSwitchPanel.rotation.z = 0.04;
      winSwitchPanel.position.set(-0.562, 0.758, -0.24);
      cg.add(winSwitchPanel);

      // Mirrors (Sculpted Egea Interior Auto-Dim Mirror with green LED + Black Aerodynamic Side Mirrors)
      this.mirrorCanvas = document.createElement('canvas');
      this.mirrorCanvas.width = 256; this.mirrorCanvas.height = 96;
      this.mirrorCtx = this.mirrorCanvas.getContext('2d');
      this.mirrorTex = tf.crisp(new THREE.CanvasTexture(this.mirrorCanvas));

      const mirrorStalk = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.12, 8), this.pianoBlackMat);
      mirrorStalk.position.set(0.32, 1.61, -0.39);
      mirrorStalk.rotation.x = 0.35;
      cg.add(mirrorStalk);

      const rearMirrorFrame = new THREE.Mesh(makeRoundedBoxGeo(0.33, 0.092, 0.026, 0.022, 0.005, 8), this.pianoBlackMat);
      rearMirrorFrame.position.set(0.32, 1.545, -0.36);
      cg.add(rearMirrorFrame);
      const rearMirrorGlass = new THREE.Mesh(makeRoundedPlaneGeo(0.304, 0.072, 0.015, 8), new THREE.MeshBasicMaterial({ map: this.mirrorTex }));
      rearMirrorGlass.position.set(0.32, 1.545, -0.3455);
      cg.add(rearMirrorGlass);
      const mirrorAutoLed = new THREE.Mesh(new THREE.CircleGeometry(0.004, 8), new THREE.MeshBasicMaterial({ color: 0x22c55e, toneMapped: false }));
      mirrorAutoLed.position.set(0.32, 1.506, -0.3445);
      cg.add(mirrorAutoLed);

      // Rearview Mirror Hanging Ornament (Pre-built ONCE at startup; toggled via .visible — ZERO GC / ZERO mirror render overhead!)
      this.mirrorOrnamentPivot = new THREE.Group();
      this.mirrorOrnamentPivot.position.set(0.32, 1.498, -0.358);
      cg.add(this.mirrorOrnamentPivot);
      this.ornamentMeshes = Object.create(null);

      const cordMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
      const cordGeo = new THREE.CylinderGeometry(0.0012, 0.0012, 0.036, 5);

      // Ornament 1: Mini Mirror Tesbih (amber beads + gold tassel)
      const ornTesbih = new THREE.Group();
      const tCord = new THREE.Mesh(cordGeo, cordMat);
      tCord.position.y = -0.018;
      ornTesbih.add(tCord);
      const mtBeadGeo = new THREE.SphereGeometry(0.0052, 6, 6);
      const mtBeadMat = new THREE.MeshStandardMaterial({ color: 0xd9730b, emissive: 0x5c1f08, roughness: 0.22, metalness: 0.12 });
      for (let i = 0; i < 6; i++) {
        const yy = -0.036 - i * 0.0095;
        const spread = Math.sin((i / 5) * Math.PI) * 0.012 + 0.003;
        const bL = new THREE.Mesh(mtBeadGeo, mtBeadMat);
        bL.position.set(-spread, yy, 0);
        ornTesbih.add(bL);
        const bR = new THREE.Mesh(mtBeadGeo, mtBeadMat);
        bR.position.set(spread, yy, 0);
        ornTesbih.add(bR);
      }
      const mtTassel = new THREE.Mesh(new THREE.ConeGeometry(0.0075, 0.022, 6), new THREE.MeshStandardMaterial({ color: 0xfde047, roughness: 0.5 }));
      mtTassel.position.set(0, -0.102, 0);
      ornTesbih.add(mtTassel);
      ornTesbih.visible = false;
      this.mirrorOrnamentPivot.add(ornTesbih);
      this.ornamentMeshes.tesbih = ornTesbih;

      // Ornament 2: Authentic Turkish Nazar Boncuğu (Blue Evil Eye Amulet)
      const ornNazar = new THREE.Group();
      const nCord = new THREE.Mesh(cordGeo, cordMat);
      nCord.position.y = -0.020;
      ornNazar.add(nCord);
      const makeNazarRing = (r, thick, hex) => {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, thick, 14), new THREE.MeshStandardMaterial({ color: hex, roughness: 0.18, metalness: 0.15 }));
        m.rotation.x = Math.PI / 2;
        m.position.y = -0.062;
        return m;
      };
      ornNazar.add(makeNazarRing(0.026, 0.007, 0x1d4ed8));
      ornNazar.add(makeNazarRing(0.0185, 0.0085, 0xf8fafc));
      ornNazar.add(makeNazarRing(0.012, 0.0098, 0x38bdf8));
      ornNazar.add(makeNazarRing(0.0062, 0.011, 0x0f172a));
      ornNazar.visible = false;
      this.mirrorOrnamentPivot.add(ornNazar);
      this.ornamentMeshes.nazar = ornNazar;

      // Ornament 3: Sarı Çam Kokusu (Classic Yellow Pine Tree Air Freshener)
      const ornPine = new THREE.Group();
      const pCord = new THREE.Mesh(cordGeo, cordMat);
      pCord.position.y = -0.018;
      ornPine.add(pCord);
      const pineMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0x422006, roughness: 0.52 });
      const tierSpecs = [
        [0.016, 0.022, -0.046],
        [0.023, 0.024, -0.062],
        [0.029, 0.026, -0.079]
      ];
      for (let i = 0; i < tierSpecs.length; i++) {
        const [r, h, y] = tierSpecs[i];
        const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 4), pineMat);
        cone.scale.set(1, 1, 0.22);
        cone.position.y = y;
        ornPine.add(cone);
      }
      const pTrunk = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.014, 0.005), new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.8 }));
      pTrunk.position.y = -0.097;
      ornPine.add(pTrunk);
      ornPine.visible = false;
      this.mirrorOrnamentPivot.add(ornPine);
      this.ornamentMeshes.pine = ornPine;

      // Aerodynamic Left & Right Exterior Wing Mirrors (unified rotated assemblies so glass sits 100% flush & centered inside frame!)
      const wingStemGeo = makeRoundedBoxGeo(0.085, 0.032, 0.044, 0.010, 0.004, 6);
      const wingShellGeo = makeRoundedBoxGeo(0.205, 0.122, 0.066, 0.026, 0.010, 8);
      const wingInnerRimGeo = makeRoundedBoxGeo(0.184, 0.102, 0.010, 0.020, 0.002, 8);
      const wingGlassGeo = makeRoundedPlaneGeo(0.172, 0.090, 0.016, 8);
      const sideMirrorGlassMat = new THREE.MeshBasicMaterial({ map: this.mirrorTex });

      const buildWingMirror = (side) => {
        const stem = new THREE.Mesh(wingStemGeo, this.pianoBlackMat);
        stem.position.set(side < 0 ? -0.655 : 1.315, 1.015, -0.56);
        cg.add(stem);

        const grp = new THREE.Group();
        grp.position.set(side < 0 ? -0.765 : 1.425, 1.048, -0.555);
        // Entire assembly (housing + bezel + glass) rotates together toward driver -> ZERO overflow or clipping!
        grp.rotation.y = side < 0 ? 0.22 : -0.26;
        grp.add(new THREE.Mesh(wingShellGeo, this.pianoBlackMat));

        const innerRim = new THREE.Mesh(wingInnerRimGeo, this.dashMat);
        innerRim.position.z = 0.030;
        grp.add(innerRim);

        const glass = new THREE.Mesh(wingGlassGeo, sideMirrorGlassMat);
        glass.position.z = 0.0365;
        grp.add(glass);

        cg.add(grp);
      };
      buildWingMirror(-1);
      buildWingMirror(1);

      // Fiat Egea Twin-Dial + Central TFT Instrument Cluster (balanced cleanly above the raised steering wheel!)
      this.clusterCanvas = document.createElement('canvas');
      this.clusterCanvas.width = 1024; this.clusterCanvas.height = 384;
      this.clusterCtx = this.clusterCanvas.getContext('2d');
      this.clusterTex = tf.crisp(new THREE.CanvasTexture(this.clusterCanvas));
      this._buildClusterStaticBg();

      const clusterPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(0.39, 0.144),
        new THREE.MeshBasicMaterial({ map: this.clusterTex, toneMapped: false })
      );
      clusterPlane.position.set(-0.02, 1.028, -0.542);
      clusterPlane.rotation.x = -0.09;
      cg.add(clusterPlane);

      const clusterBack = new THREE.Mesh(makeRoundedBoxGeo(0.415, 0.146, 0.036, 0.045, 0.008, 10), this.dashMat);
      clusterBack.position.set(-0.02, 1.024, -0.568);
      clusterBack.rotation.x = -0.09;
      cg.add(clusterBack);

      // Smooth wide-shouldered Fiat Egea domed gauge binnacle hood framing BOTH circular dials cleanly
      const visor = new THREE.Mesh(makeCurvedBinnacleHoodGeo(0.50, 0.156, 0.125, 0.020), this.dashMat);
      visor.position.set(-0.02, 0.950, -0.556);
      cg.add(visor);

      // Sleek Dash Ambient LED Strip (emissive MeshBasicMaterial only — ZERO extra PointLights!)
      this.ambientLedMesh = new THREE.Mesh(new THREE.BoxGeometry(1.70, 0.005, 0.005), this.ambientLedMat);
      this.ambientLedMesh.position.set(0.33, 0.838, -0.511);
      cg.add(this.ambientLedMesh);

      // Authentic 3-Spoke Fiat Egea Steering Wheel + Signal/Wiper Stalks
      this._buildSteeringWheel(cg);

      // Center Console: Floating Uconnect Screen, Wide Egea Vents, Switch Bar, 3-Dial Climate, Cassette Deck
      this._buildCenterStack(cg);

      // Egea 6-Speed Shifter, Handbrake, Center Armrest + Amber Tesbih
      this._buildShifterAndTesbih(cg);

      // Driver Hands & Girlfriend Passenger (with upgraded contoured passenger seat & headrest)
      this._buildHandsAndPassenger(cg);

      // Complete Enclosed Rear Cabin (B/C pillars, rear doors, 3-headrest rear bench seat, pandizot & rear window)
      this._buildRearCabin(cg);
    }

    _buildSteeringWheel(cg) {
      const tf = this.tf;
      // Raised (+3.5cm higher) ergonomic steering wheel with refined 0.156m radius so full wheel + lower V-spoke sit high while gauges stay 100% unobstructed!
      this.wheelGroup = new THREE.Group();
      this.wheelGroup.position.set(-0.02, 0.905, -0.250);
      this.wheelGroup.rotation.x = -0.20;
      cg.add(this.wheelGroup);

      // Authentic Fiat Egea round ergonomic 3-spoke leather wheel
      const WHEEL_R = 0.156;
      function wheelRimPoint(t, scale = 1, target = new THREE.Vector3()) {
        const a = t * Math.PI * 2;
        return target.set(Math.cos(a) * WHEEL_R * scale, Math.sin(a) * WHEEL_R * scale, 0);
      }
      class RimArc extends THREE.Curve {
        constructor(t0, t1, scale = 1, z = 0) { super(); this.t0 = t0; this.t1 = t1; this.sc = scale; this.z = z; }
        getPoint(t, target = new THREE.Vector3()) {
          wheelRimPoint(this.t0 + (this.t1 - this.t0) * t, this.sc, target);
          target.z = this.z;
          return target;
        }
      }

      const gripMat = new THREE.MeshStandardMaterial({ map: tf.makePerfLeatherTexture(), roughness: 0.78, metalness: 0.02 });
      this.wheelGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new RimArc(0, 1), 72, 0.0192, 10, true), this.wheelLeatherMat));
      // Ergonomic thumb bolster grips at 9–10 and 2–3 o'clock
      [[-0.08, 0.095], [0.405, 0.58]].forEach(([a, b]) => {
        this.wheelGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new RimArc(a, b), 22, 0.0218, 10, false), gripMat));
      });
      // Subtle grey inner leather seam stitching
      this.wheelGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new RimArc(0, 1, 0.885, 0.004), 72, 0.0014, 4, true), this.stitchMat));

      // 3-Spoke Layout: Chunky Multi-Function Left & Right Spokes + Open V Lower Chrome Spoke
      [-1, 1].forEach(side => {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.060, 0.022), this.dashMat);
        spoke.position.set(side * 0.100, -0.005, 0);
        this.wheelGroup.add(spoke);
        const panel = new THREE.Mesh(
          new THREE.PlaneGeometry(0.082, 0.050),
          new THREE.MeshBasicMaterial({ map: tf.makeSpokePanelTexture(side < 0), toneMapped: false })
        );
        panel.position.set(side * 0.100, -0.005, 0.0115);
        this.wheelGroup.add(panel);
        const chromeLip = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.0045, 0.023), this.aluMat);
        chromeLip.position.set(side * 0.100, -0.036, 0);
        this.wheelGroup.add(chromeLip);

        // Lower 6-o'clock V-spoke arms with brushed satin-silver inner trim (Fiat Egea signature!)
        const vOuter = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.090, 0.018), this.dashMat);
        vOuter.position.set(side * 0.029, -0.098, 0);
        vOuter.rotation.z = side * 0.28;
        this.wheelGroup.add(vOuter);
        const vChrome = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.084, 0.020), this.aluMat);
        vChrome.position.set(side * 0.021, -0.098, 0.002);
        vChrome.rotation.z = side * 0.28;
        this.wheelGroup.add(vChrome);
      });
      const vBottomCap = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.014, 0.021), this.aluMat);
      vBottomCap.position.set(0, -0.141, 0.001);
      this.wheelGroup.add(vBottomCap);

      // Steering Column: Aligned directly with raised wheel height (y = 0.905) & angled cleanly downward behind FIAT hub!
      const steeringCol = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.039, 0.24, 14), this.dashMat);
      steeringCol.rotation.x = Math.PI / 2 + 0.20;
      steeringCol.position.set(-0.02, 0.870, -0.382);
      cg.add(steeringCol);

      // Column shroud collar tucked strictly behind the circular airbag hub at new height
      const colShroud = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.09, 14), this.pianoBlackMat);
      colShroud.rotation.x = Math.PI / 2 + 0.20;
      colShroud.position.set(-0.02, 0.892, -0.308);
      cg.add(colShroud);

      const stalkGroup = new THREE.Group();
      stalkGroup.position.set(-0.02, 0.898, -0.315);
      stalkGroup.rotation.x = -0.20;
      cg.add(stalkGroup);

      const stalkShaftGeo = new THREE.CylinderGeometry(0.006, 0.007, 0.122, 8);
      const stalkTipGeo = new THREE.CylinderGeometry(0.009, 0.008, 0.040, 10);
      [-1, 1].forEach(side => {
        const sg = new THREE.Group();
        sg.position.set(side * 0.042, 0.010, 0);
        sg.rotation.z = side * -1.36;
        sg.rotation.y = side * -0.12;
        const shaft = new THREE.Mesh(stalkShaftGeo, this.trimMat);
        shaft.position.y = 0.061;
        sg.add(shaft);
        const tip = new THREE.Mesh(stalkTipGeo, this.pianoBlackMat);
        tip.position.y = 0.122;
        sg.add(tip);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0084, 0.0014, 6, 12), this.aluMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.102;
        sg.add(ring);
        stalkGroup.add(sg);
      });

      // Authentic Fiat Egea Ignition Barrel + Black Flip-Key + Dangling Silver Keychain (visible at 4-o'clock right behind wheel, straight from photo!)
      const ignCollar = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0025, 8, 16), this.aluMat);
      ignCollar.position.set(0.092, 0.838, -0.338);
      ignCollar.rotation.y = -0.55;
      cg.add(ignCollar);

      const ignKey = new THREE.Mesh(makeRoundedBoxGeo(0.036, 0.016, 0.022, 0.005, 0.002, 4), this.pianoBlackMat);
      ignKey.position.set(0.114, 0.832, -0.330);
      ignKey.rotation.set(0.10, -0.25, -0.22);
      cg.add(ignKey);

      this.keychainPivot = new THREE.Group();
      this.keychainPivot.position.set(0.128, 0.824, -0.326);
      cg.add(this.keychainPivot);
      const keyRing = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0016, 6, 14), this.chromeMat);
      keyRing.position.y = -0.008;
      this.keychainPivot.add(keyRing);
      for (let lk = 0; lk < 4; lk++) {
        const link = new THREE.Mesh(new THREE.TorusGeometry(0.0045, 0.0012, 5, 10), this.chromeMat);
        link.position.y = -0.020 - lk * 0.0075;
        link.rotation.y = (lk % 2) * (Math.PI / 2);
        this.keychainPivot.add(link);
      }
      const keyTag = new THREE.Mesh(makeRoundedBoxGeo(0.016, 0.028, 0.004, 0.004, 0.001, 4), this.aluMat);
      keyTag.position.y = -0.060;
      this.keychainPivot.add(keyTag);

      this.hornPadGroup = new THREE.Group();
      this.wheelGroup.add(this.hornPadGroup);

      // Rounded Egea Center Airbag Hub + Recessed Satin-Chrome Ring + Classic Red/Chrome FIAT Badge
      const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.069, 0.074, 0.028, 24), this.wheelLeatherMat);
      wheelHub.rotation.x = Math.PI / 2;
      this.hornPadGroup.add(wheelHub);
      const hubCushion = new THREE.Mesh(new THREE.SphereGeometry(0.069, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), this.wheelLeatherMat);
      hubCushion.rotation.x = Math.PI / 2;
      hubCushion.scale.set(1, 0.22, 1);
      hubCushion.position.z = 0.013;
      this.hornPadGroup.add(hubCushion);

      const hornOuterRing = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.0028, 8, 28), this.aluMat);
      hornOuterRing.position.z = 0.0225;
      this.hornPadGroup.add(hornOuterRing);

      const fiatBadge = new THREE.Mesh(
        new THREE.CircleGeometry(0.036, 28),
        new THREE.MeshBasicMaterial({ map: tf.makeFiatLogoTexture(), transparent: true })
      );
      fiatBadge.position.z = 0.0285;
      this.hornPadGroup.add(fiatBadge);
    }

    _buildCenterStack(cg) {
      const tf = this.tf;
      const CX = 0.41; // True horizontal center between driver (-0.02) and passenger (+0.84)

      // Smooth rounded gloss-black center stack fascia cleanly framing vents, switches, climate & cassette below the 16:9 tablet
      const stackBezel = new THREE.Mesh(makeRoundedBoxGeo(0.322, 0.242, 0.016, 0.022, 0.005, 8), this.pianoBlackMat);
      stackBezel.position.set(CX, 0.764, -0.494);
      cg.add(stackBezel);

      // Subtle rounded satin-chrome accent frame around the lower console stack
      [-0.161, 0.161].forEach(ox => {
        const vTrim = new THREE.Mesh(makeRoundedBoxGeo(0.006, 0.205, 0.014, 0.003, 0.001, 4), this.aluMat);
        vTrim.position.set(CX + ox, 0.764, -0.491);
        cg.add(vTrim);
      });

      // 1. TRUE 16:9 Widescreen Fiat Egea Semi-Integrated Multimedia Display
      // Lower body integrates smoothly into center console while top rises gently (~5.5cm) above dashboard contour!
      this.radioCanvas = document.createElement('canvas');
      this.radioCanvas.width = this.RADIO_W; this.radioCanvas.height = this.RADIO_H; // 768x432 = exact 16:9
      this.radioCtx = this.radioCanvas.getContext('2d');
      this.radioTex = tf.crisp(new THREE.CanvasTexture(this.radioCanvas));
      this._displayLightMode = false;
      this._clockStr = '12:00';
      this._clockNextAt = -1;
      this._radioGradKey = '';
      this._radioGrads = null;

      const radioGroup = new THREE.Group();
      radioGroup.position.set(CX, 0.968, -0.496);
      radioGroup.rotation.x = -0.07;
      cg.add(radioGroup);

      // Sculpted rounded-corner gloss-black tablet bezel + smooth rear housing + chrome bottom accent lip
      const tabletBezel = new THREE.Mesh(makeRoundedBoxGeo(0.292, 0.172, 0.020, 0.018, 0.006, 10), this.pianoBlackMat);
      radioGroup.add(tabletBezel);

      const tabletBackTrim = new THREE.Mesh(makeRoundedBoxGeo(0.298, 0.178, 0.010, 0.020, 0.004, 10), this.dashMat);
      tabletBackTrim.position.z = -0.008;
      radioGroup.add(tabletBackTrim);

      // Integrated sculpted collar joining lower half of 16:9 screen smoothly into the dashboard top
      const tabletBaseCollar = new THREE.Mesh(makeRoundedBoxGeo(0.250, 0.055, 0.055, 0.014, 0.006, 8), this.dashMat);
      tabletBaseCollar.position.set(0, -0.075, -0.024);
      radioGroup.add(tabletBaseCollar);

      const radioEdge = new THREE.Mesh(makeRoundedBoxGeo(0.268, 0.0045, 0.008, 0.002, 0.001, 4), this.aluMat);
      radioEdge.position.set(0, -0.084, 0.008);
      radioGroup.add(radioEdge);

      // Exact 16:9 screen plane (0.272 / 0.153 = 1.7778 -> zero vertical squashing!)
      this.radioScreen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.272, 0.153),
        new THREE.MeshBasicMaterial({ map: this.radioTex, toneMapped: false })
      );
      this.radioScreen.position.z = 0.0108;
      this.radioScreen.userData.radio = 'screen';
      radioGroup.add(this.radioScreen);

      // 2. True Pill-Shaped Fiat Egea Satin-Chrome Twin Horizontal Center Air Vents (right below 16:9 screen!)
      const ventOuterRim = new THREE.Mesh(makeRoundedBoxGeo(0.286, 0.048, 0.016, 0.022, 0.004, 10), this.aluMat);
      ventOuterRim.position.set(CX, 0.848, -0.487);
      cg.add(ventOuterRim);
      const ventOuterCore = new THREE.Mesh(makeRoundedBoxGeo(0.274, 0.038, 0.020, 0.017, 0.003, 10), this.pianoBlackMat);
      ventOuterCore.position.set(CX, 0.848, -0.483);
      cg.add(ventOuterCore);
      const ventDivider = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.038, 0.024), this.dashMat);
      ventDivider.position.set(CX, 0.848, -0.480);
      cg.add(ventDivider);
      const louverGeo = new THREE.BoxGeometry(0.114, 0.0032, 0.024);
      [-0.068, 0.068].forEach(ox => {
        for (let ly = -0.011; ly <= 0.0111; ly += 0.0055) {
          const louver = new THREE.Mesh(louverGeo, this.trimMat);
          louver.position.set(CX + ox, 0.848 + ly, -0.479);
          cg.add(louver);
        }
      });

      // 3. Signature Egea Center Control Switch Row (CITY / A-OFF / Lock / Red Hazard Triangle / Airbag)
      const switchBar = new THREE.Mesh(
        new THREE.PlaneGeometry(0.248, 0.025),
        new THREE.MeshBasicMaterial({ map: tf.makeEgeaCenterSwitchesTexture(), toneMapped: false })
      );
      switchBar.position.set(CX, 0.807, -0.485);
      cg.add(switchBar);

      // 4. 3 Authentic Round Fiat Egea Climate Control Dials (Temp, Fan, A/C — clearly visible in driver POV!)
      this.acCanvas = document.createElement('canvas');
      this.acCanvas.width = 256; this.acCanvas.height = 84;
      this.acCtx = this.acCanvas.getContext('2d');
      this.acTex = tf.crisp(new THREE.CanvasTexture(this.acCanvas));

      const acScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.132, 0.024), new THREE.MeshBasicMaterial({ map: this.acTex, toneMapped: false }));
      acScreen.position.set(CX, 0.716, -0.485);
      cg.add(acScreen);

      this.acKnobs = [];
      const dialSpecs = [
        { ox: -0.088, kind: 'temp', r: 0.022 },
        { ox:  0.000, kind: 'fan',  r: 0.019 },
        { ox:  0.088, kind: 'ac',   r: 0.022 }
      ];
      dialSpecs.forEach(sp => {
        // Static upright digital center face (never rotates upside-down!)
        const kFace = new THREE.Mesh(
          new THREE.CircleGeometry(sp.r - 0.0025, 20),
          new THREE.MeshBasicMaterial({ map: tf.makeClimateDialFaceTexture(sp.kind), toneMapped: false })
        );
        kFace.position.set(CX + sp.ox, 0.758, -0.474);
        cg.add(kFace);

        // Rotating outer knurled chrome bezel + indicator notch
        const kg = new THREE.Group();
        kg.position.set(CX + sp.ox, 0.758, -0.484);
        const kBase = new THREE.Mesh(new THREE.CylinderGeometry(sp.r, sp.r + 0.0025, 0.018, 20), this.aluMat);
        kBase.rotation.x = Math.PI / 2;
        kg.add(kBase);
        const kRing = new THREE.Mesh(
          new THREE.TorusGeometry(sp.r, 0.0018, 6, 20),
          new THREE.MeshBasicMaterial({ color: 0xfb923c, toneMapped: false })
        );
        kRing.position.z = 0.0085;
        kg.add(kRing);
        const kNotch = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.006, 0.004), new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
        kNotch.position.set(0, sp.r - 0.001, 0.0095);
        kg.add(kNotch);
        cg.add(kg);
        this.acKnobs.push(kg);
      });

      this.acLedMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });
      const acLed = new THREE.Mesh(new THREE.CircleGeometry(0.0045, 10), this.acLedMat);
      acLed.position.set(CX, 0.733, -0.483);
      cg.add(acLed);

      this.acMistGroup = new THREE.Group();
      this.acMistGroup.position.set(CX, 0.848, -0.472);
      this.acMistGroup.visible = false;
      cg.add(this.acMistGroup);
      this.acStreaks = [];
      this.mistMat = new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.32 });
      const streakGeo = new THREE.BoxGeometry(0.005, 0.005, 0.08);
      for (let i = 0; i < 12; i++) {
        const s = new THREE.Mesh(streakGeo, this.mistMat);
        const bx = (i < 6 ? -0.07 : 0.07) + (Math.random() - 0.5) * 0.06;
        const by = (Math.random() - 0.5) * 0.03;
        s.position.set(bx, by, Math.random() * 0.32);
        this.acMistGroup.add(s);
        this.acStreaks.push({ mesh: s, baseX: bx, baseY: by, z: s.position.z });
      }

      // Warwick Photo Frame (rests naturally on the curved passenger dash to the right of the center console)
      const warwickFrameGroup = new THREE.Group();
      warwickFrameGroup.position.set(0.79, 1.015, -0.56);
      warwickFrameGroup.rotation.y = -0.34;
      warwickFrameGroup.rotation.x = -0.06;
      cg.add(warwickFrameGroup);
      warwickFrameGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.175, 0.120, 0.016), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.5 })));
      const wfGlowBorder = new THREE.Mesh(new THREE.PlaneGeometry(0.165, 0.110), new THREE.MeshBasicMaterial({ color: 0x22c55e }));
      wfGlowBorder.position.z = 0.0085;
      warwickFrameGroup.add(wfGlowBorder);
      const wfPhoto = new THREE.Mesh(new THREE.PlaneGeometry(0.155, 0.100), new THREE.MeshBasicMaterial({ map: tf.makeWarwickTexture() }));
      wfPhoto.position.z = 0.0095;
      warwickFrameGroup.add(wfPhoto);
      const wfStand = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.05), this.dashMat);
      wfStand.position.set(0, -0.065, -0.01);
      warwickFrameGroup.add(wfStand);

      // 5. 3D Cassette Deck (integrated neatly in lower center console bay beneath the 3 climate dials)
      const deckGroup = new THREE.Group();
      deckGroup.position.set(CX, 0.674, -0.484);
      cg.add(deckGroup);
      deckGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.054, 0.014), this.pianoBlackMat));
      const deckTrim = new THREE.Mesh(new THREE.BoxGeometry(0.168, 0.024, 0.004), this.aluMat);
      deckTrim.position.set(-0.012, 0, 0.0075);
      deckGroup.add(deckTrim);
      const slotHole = new THREE.Mesh(new THREE.PlaneGeometry(0.156, 0.014), new THREE.MeshBasicMaterial({ color: 0x010204 }));
      slotHole.position.set(-0.012, 0, 0.0098);
      deckGroup.add(slotHole);

      this.tapeFlapPivot = new THREE.Group();
      this.tapeFlapPivot.position.set(-0.012, 0.007, 0.0104);
      deckGroup.add(this.tapeFlapPivot);
      const tapeFlap = new THREE.Mesh(new THREE.BoxGeometry(0.152, 0.0135, 0.0025), this.trimMat);
      tapeFlap.position.set(0, -0.0068, 0);
      this.tapeFlapPivot.add(tapeFlap);

      this.deckLedMat = new THREE.MeshBasicMaterial({ color: 0x1f2937, toneMapped: false });
      const deckLed = new THREE.Mesh(new THREE.CircleGeometry(0.0035, 12), this.deckLedMat);
      deckLed.position.set(-0.012, -0.019, 0.0072);
      deckGroup.add(deckLed);

      this.deckButtons = [];
      [['eject', '⏏', 0.012], ['play', '▶❚❚', -0.012]].forEach(([kind, glyph, oy]) => {
        const b = new THREE.Mesh(
          new THREE.BoxGeometry(0.028, 0.017, 0.008),
          [this.aluMat, this.aluMat, this.aluMat, this.aluMat, new THREE.MeshBasicMaterial({ map: tf.makeDeckBtnTexture(glyph) }), this.aluMat]
        );
        b.position.set(0.105, oy, 0.008);
        b.userData.radio = kind;
        b.userData.baseZ = 0.008;
        b.userData.pressT = 0;
        deckGroup.add(b);
        this.deckButtons.push(b);
      });

      this.volKnob = new THREE.Group();
      this.volKnob.position.set(-0.112, 0, 0.012);
      deckGroup.add(this.volKnob);
      const volKnobBody = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.016, 28), this.aluMat);
      volKnobBody.rotation.x = Math.PI / 2;
      volKnobBody.userData.radio = 'vol';
      this.volKnob.add(volKnobBody);
      const volKnobCap = new THREE.Mesh(new THREE.CircleGeometry(0.0145, 28), this.pianoBlackMat);
      volKnobCap.position.z = 0.0082;
      volKnobCap.userData.radio = 'vol';
      this.volKnob.add(volKnobCap);
      const volKnobDot = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.009, 0.002), new THREE.MeshBasicMaterial({ color: 0x34d399, toneMapped: false }));
      volKnobDot.position.set(0, 0.009, 0.0092);
      this.volKnob.add(volKnobDot);

      this.radioInteractive = [this.radioScreen, volKnobBody, volKnobCap, ...this.deckButtons];

      // 3D Cassette Tape Mesh
      this.cassLabelCanvas = document.createElement('canvas');
      this.cassLabelCanvas.width = 320; this.cassLabelCanvas.height = 200;
      this.cassLabelCtx = this.cassLabelCanvas.getContext('2d');
      this.cassLabelTex = tf.crisp(new THREE.CanvasTexture(this.cassLabelCanvas));

      this.cassetteMesh = new THREE.Group();
      this.cassetteMesh.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.012, 0.064), new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.35, metalness: 0.1 })));
      const cassLabel = new THREE.Mesh(new THREE.PlaneGeometry(0.094, 0.058), new THREE.MeshBasicMaterial({ map: this.cassLabelTex }));
      cassLabel.rotation.x = -Math.PI / 2;
      cassLabel.position.y = 0.0062;
      this.cassetteMesh.add(cassLabel);
      this.cassetteMesh.visible = false;
      cg.add(this.cassetteMesh);
    }

    _buildShifterAndTesbih(cg) {
      const SX = this.SHIFT_X, SY = this.SHIFT_Y, SZ = this.SHIFT_Z;
      const consoleBridge = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.135, 0.27), this.dashMat);
      consoleBridge.position.set(SX, SY - 0.068, SZ - 0.01);
      cg.add(consoleBridge);
      const bridgeTop = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.006, 0.26), this.pianoBlackMat);
      bridgeTop.position.set(SX, SY - 0.001, SZ - 0.01);
      cg.add(bridgeTop);
      [-1, 1].forEach(side => {
        const trimLine = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.004, 0.26), this.aluMat);
        trimLine.position.set(SX + side * 0.096, SY + 0.002, SZ - 0.01);
        cg.add(trimLine);
      });
      this.bridgeLedMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.003, 0.003), this.ambientLedMat);
      this.bridgeLedMesh.position.set(SX, SY - 0.03, SZ + 0.126);
      cg.add(this.bridgeLedMesh);

      const shiftBezel = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.0055, 10, 36), this.aluMat);
      shiftBezel.rotation.x = Math.PI / 2;
      shiftBezel.position.set(SX, SY + 0.001, SZ);
      cg.add(shiftBezel);

      const bootMat = new THREE.MeshStandardMaterial({ color: 0x060709, roughness: 0.8, metalness: 0.03, side: THREE.DoubleSide });
      const bootPts = [];
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        const r = 0.063 * (1 - t) + 0.013 * t + Math.sin(t * Math.PI * 6) * 0.0035 * (1 - t);
        bootPts.push(new THREE.Vector2(r, t * 0.07));
      }
      const shiftBoot = new THREE.Mesh(new THREE.LatheGeometry(bootPts, 32), bootMat);
      shiftBoot.position.set(SX, SY + 0.001, SZ);
      cg.add(shiftBoot);
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2 + Math.PI / 4;
        const seamPts = bootPts.map(p => new THREE.Vector3(Math.cos(a) * (p.x + 0.0008), p.y, Math.sin(a) * (p.x + 0.0008)));
        const seam = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seamPts), 20, 0.0011, 4, false), this.stitchMat);
        seam.position.copy(shiftBoot.position);
        cg.add(seam);
      }

      this.shifterPivot = new THREE.Group();
      this.shifterPivot.position.set(SX, SY + 0.02, SZ);
      this.shifterPivot.scale.setScalar(0.98);
      cg.add(this.shifterPivot);

      const shifterStick = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.011, 0.14, 12), this.aluMat);
      shifterStick.position.y = 0.07;
      this.shifterPivot.add(shifterStick);

      const knobProfile = [
        [0.0, 0.0], [0.011, 0.0], [0.013, 0.006], [0.018, 0.016], [0.025, 0.028],
        [0.029, 0.04], [0.0305, 0.05], [0.029, 0.058], [0.025, 0.063], [0.0, 0.064]
      ].map(([r, y]) => new THREE.Vector2(r, y));
      const shifterKnob = new THREE.Mesh(new THREE.LatheGeometry(knobProfile, 32), this.wheelLeatherMat);
      shifterKnob.position.y = 0.128;
      this.shifterPivot.add(shifterKnob);

      const knobCollar = new THREE.Mesh(new THREE.TorusGeometry(0.0125, 0.0024, 8, 24), this.aluMat);
      knobCollar.rotation.x = Math.PI / 2;
      knobCollar.position.y = 0.13;
      this.shifterPivot.add(knobCollar);

      const knobCap = new THREE.Mesh(new THREE.CircleGeometry(0.0235, 32), new THREE.MeshBasicMaterial({ map: this.tf.makeShiftPatternTexture() }));
      knobCap.rotation.x = -Math.PI / 2;
      knobCap.position.y = 0.1925;
      this.shifterPivot.add(knobCap);
      const knobCapRing = new THREE.Mesh(new THREE.TorusGeometry(0.0245, 0.0018, 8, 32), this.aluMat);
      knobCapRing.rotation.x = Math.PI / 2;
      knobCapRing.position.y = 0.192;
      this.shifterPivot.add(knobCapRing);

      // Amber Tesbih Pendulum
      this.tesbihPivot = new THREE.Group();
      this.tesbihPivot.position.set(0, 0.132, 0.02);
      this.shifterPivot.add(this.tesbihPivot);

      const amberMat = new THREE.MeshStandardMaterial({
        color: 0xd9730b, emissive: 0x7c2d12, emissiveIntensity: 0.45, roughness: 0.14, metalness: 0.2
      });
      this.tesbihBeadMat = amberMat;
      const beadGeo = new THREE.SphereGeometry(0.0095, 8, 8);
      for (let b = 0; b < 9; b++) {
        const t = b / 8;
        const xOff = Math.sin(t * Math.PI) * 0.022;
        const yOff = -b * 0.0155;
        const bL = new THREE.Mesh(beadGeo, amberMat);
        bL.position.set(-xOff - 0.006, yOff, 0);
        this.tesbihPivot.add(bL);
        const bR = new THREE.Mesh(beadGeo, amberMat);
        bR.position.set(xOff + 0.006, yOff, 0);
        this.tesbihPivot.add(bR);
      }
      const imame = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.011, 0.026, 8), amberMat);
      imame.position.set(0, -0.148, 0);
      this.tesbihPivot.add(imame);
      const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.038, 8), new THREE.MeshStandardMaterial({ color: 0xfde047 }));
      tassel.position.set(0, -0.178, 0);
      this.tesbihPivot.add(tassel);

      // Manual Handbrake Lever alongside centered shifter + Padded Egea Center Armrest between front seats
      const hbGroup = new THREE.Group();
      hbGroup.position.set(0.285, 0.655, 0.02);
      hbGroup.rotation.x = 0.15;
      const hbGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.22, 10), this.wheelLeatherMat);
      hbGrip.rotation.x = Math.PI / 2;
      hbGroup.add(hbGrip);
      const hbBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.02, 8), this.aluMat);
      hbBtn.rotation.x = Math.PI / 2;
      hbBtn.position.z = -0.115;
      hbGroup.add(hbBtn);
      cg.add(hbGroup);

      // Center Console Recessed USB / AUX / 12V Power Socket Bay ahead of gear shifter (matching Fiat Egea photo!)
      const usbBay = new THREE.Mesh(makeRoundedBoxGeo(0.185, 0.048, 0.014, 0.008, 0.003, 6), this.pianoBlackMat);
      usbBay.position.set(SX, SY - 0.015, -0.458);
      usbBay.rotation.x = -0.25;
      cg.add(usbBay);
      const usbPanel = new THREE.Mesh(
        new THREE.PlaneGeometry(0.168, 0.040),
        new THREE.MeshBasicMaterial({ map: this.tf.makeUsbAuxPanelTexture(), toneMapped: false })
      );
      usbPanel.position.set(SX, SY - 0.015, -0.449);
      usbPanel.rotation.x = -0.25;
      cg.add(usbPanel);

      // Recessed Chrome-Rimmed front console cupholder (just ahead of the gear shifter) + White Monster can
      const cupX = 0.462, cupY = 0.654, cupZ = -0.318;
      const cupRim = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.0038, 8, 22), this.aluMat);
      cupRim.rotation.x = Math.PI / 2;
      cupRim.position.set(cupX, cupY, cupZ);
      cg.add(cupRim);
      const cupWell = new THREE.Mesh(new THREE.CircleGeometry(0.039, 18), this.pianoBlackMat);
      cupWell.rotation.x = -Math.PI / 2;
      cupWell.position.set(cupX, cupY - 0.001, cupZ);
      cg.add(cupWell);
      // White Monster Ultra Zero can standing in the front console cupholder (GLTF model, procedural fallback)
      this.monsterCanHome = new THREE.Vector3(cupX, cupY - 0.004, cupZ);
      this.monsterCan = new THREE.Group();
      this.monsterCan.position.copy(this.monsterCanHome);
      this.monsterCan.rotation.y = -0.6;
      cg.add(this.monsterCan);
      this._loadMonsterCan();

      const centerArmrestBase = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.18, 0.44), this.dashMat);
      centerArmrestBase.position.set(0.41, 0.59, 0.22);
      cg.add(centerArmrestBase);
      const centerArmrestPad = new THREE.Mesh(makeRoundedBoxGeo(0.24, 0.068, 0.46, 0.024, 0.008, 8), this.leatherMat);
      centerArmrestPad.position.set(0.41, 0.705, 0.21);
      cg.add(centerArmrestPad);
      // Contrasting white/silver double stitching along center armrest lid (matching Egea leather photo!)
      [-0.095, 0.095].forEach(sx => {
        const st = new THREE.Mesh(new THREE.BoxGeometry(0.0028, 0.0025, 0.40), this.stitchMat);
        st.position.set(0.41 + sx, 0.740, 0.21);
        cg.add(st);
      });
    }

    _loadMonsterCan() {
      const CAN_HEIGHT = 0.168; // 500 ml can
      const fit = (obj) => {
        obj.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(obj);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const k = CAN_HEIGHT / Math.max(1e-6, size.y);
        obj.scale.multiplyScalar(k);
        // Bottom of the can sits at the group origin (cupholder floor), centered on X/Z
        obj.position.set(-center.x * k, -box.min.y * k, -center.z * k);
      };

      const buildFallback = () => {
        if (this.monsterCanReady) return;
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(0.033, 0.033, CAN_HEIGHT - 0.012, 20),
          new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.32, metalness: 0.55 })
        );
        body.position.y = CAN_HEIGHT * 0.5;
        this.monsterCan.add(body);
        const top = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.033, 0.012, 20), this.aluMat);
        top.position.y = CAN_HEIGHT - 0.006;
        this.monsterCan.add(top);
        const claw = new THREE.Mesh(
          new THREE.BoxGeometry(0.004, 0.07, 0.002),
          new THREE.MeshBasicMaterial({ color: 0x1f2937 })
        );
        [-0.009, 0, 0.009].forEach(dx => {
          const c = claw.clone();
          c.position.set(dx, CAN_HEIGHT * 0.55, 0.0335);
          c.rotation.z = dx * 6;
          this.monsterCan.add(c);
        });
        this.monsterCanReady = true;
      };

      const canFetch = (typeof THREE.GLTFLoader === 'function') &&
        (window.location.protocol === 'http:' || window.location.protocol === 'https:');
      if (!canFetch) { buildFallback(); return; }

      new THREE.GLTFLoader().load(
        'assets/models/monster/monster.gltf?v=1',
        (gltf) => {
          const model = gltf.scene || (gltf.scenes && gltf.scenes[0]);
          if (!model) { buildFallback(); return; }
          model.traverse((child) => {
            if (!child.isMesh) return;
            child.castShadow = false;
            child.receiveShadow = false;
            const mats = Array.isArray(child.material) ? child.material : [child.material];
            for (const m of mats) {
              if (!m) continue;
              if ('envMapIntensity' in m) m.envMapIntensity = 0.9;
              if (m.map && THREE.sRGBEncoding) m.map.encoding = THREE.sRGBEncoding;
              m.needsUpdate = true;
            }
          });
          const holder = new THREE.Group();
          holder.add(model);
          fit(holder);
          this.monsterCan.add(holder);
          this.monsterCanReady = true;
        },
        undefined,
        () => buildFallback()
      );
    }

    _buildHandsAndPassenger(cg) {
      const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
      const makeHand = (isRight) => {
        const grp = new THREE.Group();
        const piv = new THREE.Group();
        grp.add(piv);
        piv.add(new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.032, 0.082), this.skinMat));
        for (let f = 0; f < 4; f++) {
          const fing = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.016, 0.048), this.skinMat);
          fing.position.set(-0.024 + f * 0.016, -0.004, -0.056);
          piv.add(fing);
        }
        const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.044, 0.24, 10), sleeveMat);
        sleeve.rotation.x = Math.PI / 2;
        sleeve.position.set(isRight ? 0.01 : -0.01, -0.01, 0.14);
        piv.add(sleeve);
        cg.add(grp);
        return { grp, piv };
      };
      const rh = makeHand(true);
      const lh = makeHand(false);
      this.rightHandGroup = rh.grp; this.rightHandPivot = rh.piv;
      this.leftHandGroup = lh.grp; this.leftHandPivot = lh.piv;
      // Left hand rests continuously outside the left window sill
      this.leftHandGroup.position.set(-0.62, 1.035, -0.34);

      // ---- Burning Cigarette held between left fingers + Dense 3D Smoke Trail ----
      const cigGroup = new THREE.Group();
      cigGroup.position.set(0.022, 0.024, -0.058);
      cigGroup.rotation.set(0.32, -0.38, -0.18);
      this.leftHandPivot.add(cigGroup);
      this.cigGroup = cigGroup;

      const filterMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.7 });
      const paperMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.8 });
      const ashMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.95 });
      this.cigEmberMat = new THREE.MeshBasicMaterial({ color: 0xff5500, toneMapped: false });

      const cigFilter = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 0.024, 8), filterMat);
      cigFilter.rotation.x = Math.PI / 2;
      cigFilter.position.z = 0.011;
      cigGroup.add(cigFilter);

      const cigPaper = new THREE.Mesh(new THREE.CylinderGeometry(0.0046, 0.0046, 0.058, 8), paperMat);
      cigPaper.rotation.x = Math.PI / 2;
      cigPaper.position.z = -0.030;
      cigGroup.add(cigPaper);

      const cigAsh = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0042, 0.011, 8), ashMat);
      cigAsh.rotation.x = Math.PI / 2;
      cigAsh.position.z = -0.062;
      cigGroup.add(cigAsh);

      this.cigTipMarker = new THREE.Mesh(new THREE.SphereGeometry(0.0052, 8, 8), this.cigEmberMat);
      this.cigTipMarker.position.z = -0.069;
      cigGroup.add(this.cigTipMarker);

      // Warm glowing ember halo sprite at cigarette tip
      this.cigEmberHaloMat = new THREE.SpriteMaterial({
        map: this.tf.getLampHaloTexture(),
        color: 0xff6a00,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      this.cigEmberHalo = new THREE.Sprite(this.cigEmberHaloMat);
      this.cigEmberHalo.position.z = -0.070;
      this.cigEmberHalo.scale.set(0.032, 0.032, 1);
      cigGroup.add(this.cigEmberHalo);

      // Pool of 30 rich, clearly visible 3D smoke puffs rising continuously from cigarette tip
      const smokeTex = this.tf.getSmokePuffTexture();
      this.cigSmokeGroup = new THREE.Group();
      cg.add(this.cigSmokeGroup);
      this.cigSmokePuffs = [];
      for (let i = 0; i < 30; i++) {
        const smMat = new THREE.SpriteMaterial({
          map: smokeTex,
          color: 0xf1f5f9,
          transparent: true,
          opacity: 0,
          depthWrite: false
        });
        const sp = new THREE.Sprite(smMat);
        sp.scale.set(0.038, 0.038, 1);
        this.cigSmokeGroup.add(sp);
        this.cigSmokePuffs.push({
          sprite: sp,
          mat: smMat,
          age: (i / 30) * 1.85,
          maxAge: 1.75 + (i % 5) * 0.16,
          vx: 0,
          vy: 0.11,
          vz: 0.025,
          seed: i * 1.73,
          heavy: false
        });
      }

      // ---- Stationary Passenger Seat (Bolted rigidly to cabin chassis — ZERO bobbing or Y-bounce!) ----
      const passengerSeatGroup = new THREE.Group();
      passengerSeatGroup.position.set(0.84, 0.56, 0.04);
      cg.add(passengerSeatGroup);

      // Seat Cushion (soft rounded edges, fixed to chassis)
      const seatCushion = new THREE.Mesh(makeRoundedBoxGeo(0.48, 0.11, 0.48, 0.035, 0.012, 8), this.seatFabricMat);
      seatCushion.position.set(0, 0.04, -0.04);
      passengerSeatGroup.add(seatCushion);

      // Passenger Seat Backrest Pivot reclined backward ~15.5° (+0.27 rad toward +Z, fixed to chassis!)
      const RECLINE_RAD = 0.27; // +15.5 deg natural backward recline
      const seatBackPivot = new THREE.Group();
      seatBackPivot.position.set(0, 0.08, 0.15);
      seatBackPivot.rotation.x = RECLINE_RAD;
      passengerSeatGroup.add(seatBackPivot);

      const seatBack = new THREE.Mesh(makeRoundedBoxGeo(0.46, 0.62, 0.11, 0.038, 0.012, 8), this.seatFabricMat);
      seatBack.position.set(0, 0.31, 0.045);
      seatBackPivot.add(seatBack);

      const bolsterGeo = makeRoundedBoxGeo(0.082, 0.54, 0.13, 0.028, 0.010, 6);
      [-0.215, 0.215].forEach(bx => {
        const b = new THREE.Mesh(bolsterGeo, this.leatherMat);
        b.position.set(bx, 0.30, 0.015);
        seatBackPivot.add(b);
        // Subtle contrasting Fiat Egea white seat bolster seam stitching
        const st = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.48, 0.003), this.stitchMat);
        st.position.set(bx - Math.sign(bx) * 0.036, 0.30, -0.050);
        seatBackPivot.add(st);
      });

      // Passenger Headrest + twin chrome posts moving naturally with the 15° reclined backrest
      const hrPostGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.11, 6);
      [-0.068, 0.068].forEach(px => {
        const post = new THREE.Mesh(hrPostGeo, this.aluMat);
        post.position.set(px, 0.65, 0.055);
        seatBackPivot.add(post);
      });
      const passHeadrest = new THREE.Mesh(makeRoundedBoxGeo(0.24, 0.17, 0.10, 0.036, 0.012, 8), this.leatherMat);
      passHeadrest.position.set(0, 0.75, 0.065);
      passHeadrest.rotation.x = -0.06;
      seatBackPivot.add(passHeadrest);

      // ---- Passenger Character (Optimized GLB Model with fallback to procedural passenger on file:// or load failure) ----
      this.gfGroup = new THREE.Group();
      this.gfGroup.position.set(0.84, 0.56, 0.04);
      cg.add(this.gfGroup);

      this.gfGlbReady = false;
      this.gfModelPivot = null;
      this.gfTorsoPivot = new THREE.Group();
      this.gfTorsoPivot.position.set(0, 0.155, 0.022);
      this.gfGroup.add(this.gfTorsoPivot);

      this._loadPassengerGlb(RECLINE_RAD);
    }

    _loadPassengerGlb(RECLINE_RAD) {
      const canFetchGlb = (typeof THREE !== 'undefined' && typeof THREE.GLTFLoader === 'function') &&
        (window.location.protocol === 'http:' || window.location.protocol === 'https:');

      if (!canFetchGlb) {
        this._buildFallbackProceduralPassenger(RECLINE_RAD);
        return;
      }

      const loader = new THREE.GLTFLoader();
      loader.load(
        'assets/models/passenger.glb?v=2',
        (gltf) => {
          const model = gltf.scene || (gltf.scenes && gltf.scenes[0]);
          if (!model) {
            this._buildFallbackProceduralPassenger(RECLINE_RAD);
            return;
          }

          model.traverse((child) => {
            if (!child.isMesh) return;
            child.frustumCulled = false;
            child.castShadow = false;
            child.receiveShadow = false;
            const mats = Array.isArray(child.material) ? child.material : [child.material];
            for (let i = 0; i < mats.length; i++) {
              const m = mats[i];
              if (!m) continue;
              m.side = THREE.DoubleSide;
              if ('envMapIntensity' in m) m.envMapIntensity = 0.52;
              if (m.map && THREE.sRGBEncoding) m.map.encoding = THREE.sRGBEncoding;
              m.needsUpdate = true;
            }
          });

          const pivot = new THREE.Group();
          pivot.position.set(0, 0, 0);

          // Calibrated to Fiat Egea right passenger seat (seated Little Black Dress GLB, separate from stationary seat!)
          const PASSENGER_SCALE = 0.76;
          model.scale.setScalar(PASSENGER_SCALE);
          model.position.set(0.0, 0.046, 0.04);
          model.rotation.set(0, Math.PI + 0.16, 0);

          pivot.add(model);
          this.gfTorsoPivot.rotation.set(0, 0, 0);
          this.gfTorsoPivot.add(pivot);
          this.gfModelPivot = pivot;
          this.gfGlbReady = true;
        },
        undefined,
        () => {
          this._buildFallbackProceduralPassenger(RECLINE_RAD);
        }
      );
    }

    _buildFallbackProceduralPassenger(RECLINE_RAD) {
      if (this.gfHeadGroup || this.gfGlbReady) return;
      this.gfTorsoPivot.rotation.x = RECLINE_RAD;

      // Helper: convert hex sRGB color cleanly to Linear so skin/hair/dress stay rich under sRGB + ACESFilmic lighting
      const srgbCol = (hex) => new THREE.Color(hex).convertSRGBToLinear();

      // Helper: build a silky tapered flat-ribbon hair lock along a 3D CatmullRomCurve3 (zero sausage pipes or blunt ends)
      const makeTaperedHairLockGeo = (rawPts, baseW, baseD, radialSegs = 8, lenSegs = 18) => {
        const curve = new THREE.CatmullRomCurve3(rawPts.map(p => new THREE.Vector3(p[0], p[1], p[2])));
        const frames = curve.computeFrenetFrames(lenSegs, false);
        const positions = [];
        const indices = [];
        for (let i = 0; i <= lenSegs; i++) {
          const t = i / lenSegs;
          const pt = curve.getPointAt(t);
          const profile = t < 0.14 ? (0.62 + (t / 0.14) * 0.38) : Math.pow(Math.max(0.015, 1 - (t - 0.14) / 0.86), 0.68);
          const w = baseW * profile;
          const d = baseD * profile;
          const N = frames.normals[i];
          const B = frames.binormals[i];
          for (let j = 0; j < radialSegs; j++) {
            const a = (j / radialSegs) * Math.PI * 2;
            const ca = Math.cos(a) * w;
            const sa = Math.sin(a) * d;
            positions.push(
              pt.x + N.x * ca + B.x * sa,
              pt.y + N.y * ca + B.y * sa,
              pt.z + N.z * ca + B.z * sa
            );
          }
        }
        for (let i = 0; i < lenSegs; i++) {
          for (let j = 0; j < radialSegs; j++) {
            const jNext = (j + 1) % radialSegs;
            const a = i * radialSegs + j;
            const b = (i + 1) * radialSegs + j;
            const c = (i + 1) * radialSegs + jNext;
            const d = i * radialSegs + jNext;
            indices.push(a, b, d, b, c, d);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        return geo;
      };

      // Helper: build a SINGLE continuous smooth tapered limb (shoulder -> elbow -> wrist) with ZERO ball-joint doll seams!
      const makeSeamlessLimbGeo = (rawPts, radii, radialSegs = 14, lenSegs = 22) => {
        const curve = new THREE.CatmullRomCurve3(rawPts.map(p => new THREE.Vector3(p[0], p[1], p[2])));
        const frames = curve.computeFrenetFrames(lenSegs, false);
        const positions = [];
        const indices = [];
        const sampleR = (t) => {
          const scaled = t * (radii.length - 1);
          const idx = Math.min(radii.length - 2, Math.floor(scaled));
          const frac = scaled - idx;
          return radii[idx] * (1 - frac) + radii[idx + 1] * frac;
        };
        for (let i = 0; i <= lenSegs; i++) {
          const t = i / lenSegs;
          const pt = curve.getPointAt(t);
          const r = sampleR(t);
          const N = frames.normals[i];
          const B = frames.binormals[i];
          for (let j = 0; j < radialSegs; j++) {
            const a = (j / radialSegs) * Math.PI * 2;
            const ca = Math.cos(a) * r;
            const sa = Math.sin(a) * r;
            positions.push(
              pt.x + N.x * ca + B.x * sa,
              pt.y + N.y * ca + B.y * sa,
              pt.z + N.z * ca + B.z * sa
            );
          }
        }
        for (let i = 0; i < lenSegs; i++) {
          for (let j = 0; j < radialSegs; j++) {
            const jNext = (j + 1) % radialSegs;
            const a = i * radialSegs + j;
            const b = (i + 1) * radialSegs + j;
            const c = (i + 1) * radialSegs + jNext;
            const d = i * radialSegs + jNext;
            indices.push(a, b, d, b, c, d);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        return geo;
      };

      // Warm sun-kissed Mediterranean satin skin, deep ruby-crimson velvet dress, silky espresso-chestnut hair & 18k gold jewelry
      const gfSkinMat = new THREE.MeshStandardMaterial({
        color: srgbCol(0xdca07e),
        roughness: 0.44,
        metalness: 0.02,
        envMapIntensity: 0.25
      });
      const gfDressMat = new THREE.MeshStandardMaterial({
        color: srgbCol(0xc21e3e),
        map: this.tf.makeDressSatinTexture(),
        roughness: 0.34,
        metalness: 0.14,
        envMapIntensity: 0.52
      });
      const gfGoldMat = new THREE.MeshStandardMaterial({
        color: srgbCol(0xf6cf65),
        roughness: 0.16,
        metalness: 0.94,
        envMapIntensity: 1.2
      });
      const gfHairMainMat = new THREE.MeshStandardMaterial({
        color: srgbCol(0x211009),
        roughness: 0.36,
        metalness: 0.10,
        envMapIntensity: 0.45
      });
      const gfHairHighlightMat = new THREE.MeshStandardMaterial({
        color: srgbCol(0x4a2513),
        roughness: 0.34,
        metalness: 0.12,
        envMapIntensity: 0.50
      });
      const gfLashMat = new THREE.MeshStandardMaterial({ color: srgbCol(0x0b0708), roughness: 0.65 });
      const gfNailMat = new THREE.MeshStandardMaterial({ color: srgbCol(0xb91c3c), roughness: 0.20, metalness: 0.12 });
      const gfSunglassLensMat = new THREE.MeshStandardMaterial({ color: srgbCol(0x090d16), roughness: 0.08, metalness: 0.88 });

      // Smooth seamless LatheGeometry sun-kissed thighs + calves poised gracefully on stationary cushion
      const thighPts = [
        [0.072, 0.00], [0.077, 0.07], [0.074, 0.15], [0.065, 0.25], [0.054, 0.34], [0.045, 0.39], [0.024, 0.415], [0.0, 0.422]
      ].map(([r, y]) => new THREE.Vector2(r, y));
      const thighGeo = new THREE.LatheGeometry(thighPts, 22);
      thighGeo.rotateX(-Math.PI / 2);

      const calfPts = [
        [0.028, 0.00], [0.034, 0.08], [0.044, 0.18], [0.048, 0.27], [0.044, 0.34]
      ].map(([r, y]) => new THREE.Vector2(r, y));
      const calfGeo = new THREE.LatheGeometry(calfPts, 16);

      [-1, 1].forEach(side => {
        const legG = new THREE.Group();
        legG.position.set(side * 0.076, 0.130, 0.02);
        legG.rotation.y = side * 0.07;
        const thigh = new THREE.Mesh(thighGeo, gfSkinMat);
        thigh.rotation.x = -0.045;
        legG.add(thigh);
        const calf = new THREE.Mesh(calfGeo, gfSkinMat);
        calf.position.set(0, -0.355, -0.405);
        calf.rotation.x = 0.14;
        legG.add(calf);
        this.gfGroup.add(legG);
      });

      // Seamless Seated Mini-Dress Lap Drape hugging upper thighs (crisp hem proud of thighs — ZERO z-fighting!)
      const lapSkirtPts = [
        [0.145, 0.00], [0.156, 0.06], [0.155, 0.13], [0.148, 0.19], [0.142, 0.232], [0.108, 0.234]
      ].map(([r, y]) => new THREE.Vector2(r, y));
      const lapSkirtGeo = new THREE.LatheGeometry(lapSkirtPts, 28);
      lapSkirtGeo.rotateX(-Math.PI / 2); // wraps cleanly forward along upper thighs (-Z)
      const gfLapSkirt = new THREE.Mesh(lapSkirtGeo, gfDressMat);
      gfLapSkirt.scale.set(1.09, 0.68, 1.0);
      gfLapSkirt.position.set(0, 0.140, 0.035);
      gfLapSkirt.rotation.x = -0.04;
      this.gfGroup.add(gfLapSkirt);

      // Character Upper Body Pivot reclined at EXACTLY RECLINE_RAD (+15.5°), anchored cleanly inside seated hip-hinge!
      const gfTorsoPivot = this.gfTorsoPivot;
      gfTorsoPivot.position.set(0, 0.155, 0.022);
      gfTorsoPivot.rotation.x = RECLINE_RAD;

      // ONE Continuous Seamless Sculpted Crimson Satin Dress (rounded seated hip base -> narrow waist -> tailored sweetheart bodice!)
      const dressPts = [
        [0.095, -0.078],
        [0.148, -0.055],
        [0.162, -0.015],
        [0.145,  0.035],
        [0.112,  0.088],
        [0.089,  0.140], // sleek defined hourglass waist (zero waist step or clip!)
        [0.096,  0.195],
        [0.110,  0.255],
        [0.111,  0.295],
        [0.102,  0.316]
      ].map(([r, y]) => new THREE.Vector2(r, y));
      const gfBodice = new THREE.Mesh(new THREE.LatheGeometry(dressPts, 32), gfDressMat);
      gfBodice.scale.set(1.06, 1.0, 0.78);
      gfTorsoPivot.add(gfBodice);

      // Flush-Fitted 18k Gold Waist Belt + Delicate Front Gold Buckle Clasp (hugs waist radius 0.089 cleanly!)
      const waistBelt = new THREE.Mesh(new THREE.TorusGeometry(0.0915, 0.0044, 8, 32), gfGoldMat);
      waistBelt.scale.set(1.06, 0.78, 1.0);
      waistBelt.rotation.x = Math.PI / 2;
      waistBelt.position.set(0, 0.140, 0);
      gfTorsoPivot.add(waistBelt);
      const beltBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.013, 0.008), gfGoldMat);
      beltBuckle.position.set(0, 0.140, -0.073);
      gfTorsoPivot.add(beltBuckle);

      // Smooth Bare Sun-Kissed Upper Chest / Décolletage & Collarbone seamlessly rising from Sweetheart Neckline
      const upperChestPts = [
        [0.110, 0.298], [0.116, 0.345], [0.104, 0.382], [0.062, 0.402], [0.041, 0.415]
      ].map(([r, y]) => new THREE.Vector2(r, y));
      const gfUpperChest = new THREE.Mesh(new THREE.LatheGeometry(upperChestPts, 26), gfSkinMat);
      gfUpperChest.scale.set(1.08, 1.0, 0.70);
      gfTorsoPivot.add(gfUpperChest);

      // Refined, Natural Tailored Sweetheart Bust Contour (sleek haute-couture drape, zero stuck-on spheres!)
      const bustGeo = new THREE.SphereGeometry(0.064, 22, 18);
      [-1, 1].forEach(side => {
        const cup = new THREE.Mesh(bustGeo, gfDressMat);
        cup.scale.set(1.04, 0.94, 0.86);
        cup.position.set(side * 0.052, 0.268, -0.058);
        gfTorsoPivot.add(cup);

        // Delicate crimson-satin spaghetti strap hugging bare shoulder cleanly
        const strapCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.070, 0.304, -0.076),
          new THREE.Vector3(side * 0.096, 0.384, -0.016),
          new THREE.Vector3(side * 0.092, 0.366,  0.062),
          new THREE.Vector3(side * 0.082, 0.294,  0.084)
        ]);
        gfTorsoPivot.add(new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 14, 0.0038, 6, false), gfDressMat));
      });
      // Smooth tailored bodice center & sweetheart gold neckline piping
      const sweetheartBridge = new THREE.Mesh(new THREE.SphereGeometry(0.050, 14, 12), gfDressMat);
      sweetheartBridge.scale.set(1.12, 0.84, 0.74);
      sweetheartBridge.position.set(0, 0.258, -0.060);
      gfTorsoPivot.add(sweetheartBridge);

      const necklineTrimCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.092, 0.304, -0.048),
        new THREE.Vector3(-0.056, 0.312, -0.092),
        new THREE.Vector3( 0.000, 0.284, -0.098),
        new THREE.Vector3( 0.056, 0.312, -0.092),
        new THREE.Vector3( 0.092, 0.304, -0.048)
      ]);
      gfTorsoPivot.add(new THREE.Mesh(new THREE.TubeGeometry(necklineTrimCurve, 20, 0.0024, 6, false), gfGoldMat));

      // Slender Sculpted Neck + Shimmering Gold Chain Necklace & Sparkling Diamond Pendant
      const neckPts = [
        [0.047, 0.00], [0.037, 0.045], [0.035, 0.092], [0.039, 0.120]
      ].map(([r, y]) => new THREE.Vector2(r, y));
      const gfNeck = new THREE.Mesh(new THREE.LatheGeometry(neckPts, 20), gfSkinMat);
      gfNeck.position.set(0, 0.396, -0.008);
      gfTorsoPivot.add(gfNeck);

      const necklaceCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.042, 0.405,  0.012),
        new THREE.Vector3(-0.042, 0.386, -0.054),
        new THREE.Vector3( 0.000, 0.354, -0.084),
        new THREE.Vector3( 0.042, 0.386, -0.054),
        new THREE.Vector3( 0.042, 0.405,  0.012)
      ]);
      gfTorsoPivot.add(new THREE.Mesh(new THREE.TubeGeometry(necklaceCurve, 22, 0.0022, 6, false), gfGoldMat));
      const pendant = new THREE.Mesh(new THREE.OctahedronGeometry(0.0085, 0), new THREE.MeshStandardMaterial({
        color: 0xffffff, emissive: 0xfef3c7, emissiveIntensity: 0.55, roughness: 0.06, metalness: 0.9
      }));
      pendant.scale.set(0.85, 1.15, 0.55);
      pendant.position.set(0, 0.347, -0.087);
      gfTorsoPivot.add(pendant);

      // ---- Head & High-Detail Sculpted Glamorous Face Rig ----
      this.gfHeadGroup = new THREE.Group();
      this.gfHeadGroup.position.set(0, 0.526, -0.014);
      this.gfHeadGroup.rotation.x = -0.18;
      gfTorsoPivot.add(this.gfHeadGroup);

      // Sleek Sculpted Feminine Heart-Shaped Head (refined jawline, graceful chin tip & soft high cheekbones!)
      const headGeo = new THREE.SphereGeometry(0.102, 30, 26);
      const hp = headGeo.attributes.position;
      for (let k = 0; k < hp.count; k++) {
        let x = hp.getX(k), y = hp.getY(k), z = hp.getZ(k);
        y *= 1.09;
        x *= 0.84;
        // Graceful tapered V-jawline & delicate softly contoured chin
        if (y < -0.008) {
          const t = Math.min(1, (-y - 0.008) / 0.102);
          x *= (1 - t * 0.44);
          if (z < 0) {
            const chinBump = Math.exp(-Math.pow((y + 0.084) / 0.020, 2)) * 0.008;
            const underLipDip = Math.exp(-Math.pow((y + 0.060) / 0.015, 2)) * 0.004;
            z = z * (1 - t * 0.07) - chinBump + underLipDip;
            y -= t * 0.002;
          } else {
            z *= (1 - t * 0.30);
          }
        }
        // Subtle high cheekbones catching warm daylight cleanly
        if (z < -0.018 && Math.abs(y + 0.004) < 0.032) {
          const ck = 1 - Math.abs(y + 0.004) / 0.032;
          x *= (1 + ck * 0.058);
        }
        hp.setXYZ(k, x, y, z);
      }
      headGeo.computeVertexNormals();
      this.gfHeadGroup.add(new THREE.Mesh(headGeo, gfSkinMat));

      // Delicate Sculpted Upturned Nose (refined slender bridge + cute tiny tip!)
      const noseBridge = new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0064, 0.029, 10), gfSkinMat);
      noseBridge.position.set(0, -0.003, -0.097);
      noseBridge.rotation.x = 0.24;
      this.gfHeadGroup.add(noseBridge);
      const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.0062, 12, 10), gfSkinMat);
      noseTip.scale.set(1.0, 0.78, 0.92);
      noseTip.position.set(0, -0.015, -0.1045);
      this.gfHeadGroup.add(noseTip);

      // Luminous Almond Eyes + 3D Curved Fluttering Upper Eyelashes (gorgeous from BOTH front & 3/4 profile!)
      const makeCurvedEyeGeo = () => {
        const g = new THREE.PlaneGeometry(0.049, 0.035, 8, 4);
        const pos = g.attributes.position;
        for (let k = 0; k < pos.count; k++) {
          const px = pos.getX(k), py = pos.getY(k);
          pos.setZ(k, -(px * px * 5.8 + py * py * 4.2));
        }
        g.computeVertexNormals();
        return g;
      };
      const curvedEyeGeo = makeCurvedEyeGeo();
      const eyeRightMat = new THREE.MeshBasicMaterial({ map: this.tf.makeGlamEyeTexture(false), transparent: true, alphaTest: 0.02, depthWrite: false });
      const eyeLeftMat = new THREE.MeshBasicMaterial({ map: this.tf.makeGlamEyeTexture(true), transparent: true, alphaTest: 0.02, depthWrite: false });

      const eyeR = new THREE.Mesh(curvedEyeGeo, eyeRightMat);
      eyeR.position.set(0.033, 0.010, -0.0955);
      eyeR.rotation.y = Math.PI - 0.30;
      this.gfHeadGroup.add(eyeR);

      const eyeL = new THREE.Mesh(curvedEyeGeo, eyeLeftMat);
      eyeL.position.set(-0.033, 0.010, -0.0955);
      eyeL.rotation.y = Math.PI + 0.30;
      this.gfHeadGroup.add(eyeL);

      // 3D Sculpted Curved Upper Lash Fringe (visibly fluttering in profile!)
      [-1, 1].forEach(side => {
        const lashCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.016, 0.013, -0.098),
          new THREE.Vector3(side * 0.034, 0.021, -0.100),
          new THREE.Vector3(side * 0.052, 0.018, -0.092),
          new THREE.Vector3(side * 0.057, 0.022, -0.088)
        ]);
        this.gfHeadGroup.add(new THREE.Mesh(new THREE.TubeGeometry(lashCurve, 10, 0.0017, 6, false), gfLashMat));
      });

      // Sleek Arched Dark Espresso Eyebrows (keeps gfBrowL/gfBrowR refs!)
      const browMat = new THREE.MeshStandardMaterial({ color: srgbCol(0x1c0d06), roughness: 0.72 });
      const makeBrowArch = (side) => {
        const bc = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-side * 0.019, -0.002, 0.003),
          new THREE.Vector3( 0.000,         0.0055, -0.002),
          new THREE.Vector3( side * 0.019, -0.001, 0.007)
        ]);
        return new THREE.Mesh(new THREE.TubeGeometry(bc, 10, 0.0021, 6, false), browMat);
      };
      this.gfBrowL = makeBrowArch(-1);
      this.gfBrowL.position.set(-0.034, 0.031, -0.094);
      this.gfHeadGroup.add(this.gfBrowL);
      this.gfBrowR = makeBrowArch(1);
      this.gfBrowR.position.set(0.034, 0.031, -0.094);
      this.gfHeadGroup.add(this.gfBrowR);

      // Soft Radial Peach-Rose Cheek Blush
      this.gfBlushMat = new THREE.MeshBasicMaterial({
        map: this.tf.getSoftBlushTexture(),
        transparent: true,
        opacity: 0.22,
        depthWrite: false
      });
      [-1, 1].forEach(side => {
        const blush = new THREE.Mesh(new THREE.PlaneGeometry(0.040, 0.028), this.gfBlushMat);
        blush.position.set(side * 0.048, -0.015, -0.084);
        blush.rotation.y = Math.PI - side * 0.46;
        this.gfHeadGroup.add(blush);
      });

      // Natural Rosewood-Berry Glossy Lips (refined Cupid's bow tucked flush into sculpted mouth contour!)
      this.gfMouthMat = new THREE.MeshStandardMaterial({
        color: srgbCol(0xa82e46),
        roughness: 0.22,
        metalness: 0.08,
        envMapIntensity: 0.65
      });
      this.gfSmile = new THREE.Group();
      this.gfSmile.position.set(0, -0.042, -0.091);
      this.gfHeadGroup.add(this.gfSmile);

      const upperLipCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.016,  0.000,  0.004),
        new THREE.Vector3(-0.0065, 0.0032, -0.0015),
        new THREE.Vector3( 0.000,  0.0016, -0.0028),
        new THREE.Vector3( 0.0065, 0.0032, -0.0015),
        new THREE.Vector3( 0.016,  0.000,  0.004)
      ]);
      const upperLip = new THREE.Mesh(new THREE.TubeGeometry(upperLipCurve, 14, 0.0027, 8, false), this.gfMouthMat);
      upperLip.position.y = 0.0016;
      this.gfSmile.add(upperLip);

      const lowerLipCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.014,  0.000,  0.004),
        new THREE.Vector3(-0.0055, -0.0034, -0.0020),
        new THREE.Vector3( 0.000,  -0.0042, -0.0028),
        new THREE.Vector3( 0.0055, -0.0034, -0.0020),
        new THREE.Vector3( 0.014,  0.000,  0.004)
      ]);
      const lowerLip = new THREE.Mesh(new THREE.TubeGeometry(lowerLipCurve, 14, 0.0033, 8, false), this.gfMouthMat);
      lowerLip.position.y = -0.0011;
      this.gfSmile.add(lowerLip);

      // Delicate Sculpted Ears + Sparkling 18k Gold Hoop Earrings (cleanly revealed by tucked side hair!)
      [-1, 1].forEach(side => {
        const ear = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 10), gfSkinMat);
        ear.scale.set(0.42, 1.15, 0.72);
        ear.position.set(side * 0.086, -0.005, 0.006);
        this.gfHeadGroup.add(ear);

        const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.0022, 8, 24), gfGoldMat);
        hoop.position.set(side * 0.090, -0.030, 0.000);
        hoop.rotation.y = Math.PI / 2 - side * 0.18;
        this.gfHeadGroup.add(hoop);
      });

      // ---- Salon-Blowout Layered Flowing Wavy Hair (clean hairline exposing jawline & sparkling gold hoop earring!) ----
      const hairCapGeo = new THREE.SphereGeometry(0.106, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.56);
      hairCapGeo.scale(0.91, 1.09, 1.02);
      const hairCrown = new THREE.Mesh(hairCapGeo, gfHairMainMat);
      hairCrown.position.set(0, 0.020, 0.012);
      hairCrown.rotation.x = -0.10;
      this.gfHeadGroup.add(hairCrown);

      // Soft feathered side-part bangs + gentle salon S-wave cascading locks (zero clipping through headrest!)
      const ribbonSpecs = [
        // Delicate sweeping curtain bangs framing forehead & cheekbones (leaving jawline & gold earring visible!)
        { w: 0.024, d: 0.009, mat: gfHairHighlightMat, pts: [[-0.010, 0.114, -0.044], [-0.058, 0.086, -0.072], [-0.086, 0.024, -0.058], [-0.088, -0.038, -0.036]] },
        { w: 0.022, d: 0.009, mat: gfHairMainMat,      pts: [[ 0.008, 0.116, -0.046], [ 0.058, 0.086, -0.072], [ 0.088, 0.020, -0.056], [ 0.092, -0.045, -0.034]] },
        // Soft wavy chestnut/honey locks swept behind ear & cascading over shoulder/back (left side — facing driver!)
        { w: 0.030, d: 0.012, mat: gfHairHighlightMat, pts: [[-0.068, 0.082,  0.006], [-0.096, 0.008,  0.024], [-0.106, -0.105,  0.008], [-0.095, -0.225, -0.026], [-0.082, -0.305, -0.048]] },
        { w: 0.032, d: 0.013, mat: gfHairMainMat,      pts: [[-0.066, 0.070,  0.036], [-0.104, -0.025, 0.044], [-0.112, -0.145,  0.026], [-0.094, -0.270,  0.004]] },
        { w: 0.028, d: 0.012, mat: gfHairMainMat,      pts: [[-0.054, 0.058,  0.064], [-0.092, -0.055, 0.068], [-0.094, -0.175,  0.052], [-0.076, -0.285,  0.032]] },
        // Soft wavy chestnut/honey locks cascading gracefully on right side
        { w: 0.030, d: 0.012, mat: gfHairHighlightMat, pts: [[ 0.068, 0.082, -0.006], [ 0.102, 0.004,  0.006], [ 0.106, -0.115, -0.018], [ 0.094, -0.245, -0.046]] },
        { w: 0.032, d: 0.013, mat: gfHairMainMat,      pts: [[ 0.066, 0.070,  0.032], [ 0.104, -0.028, 0.038], [ 0.110, -0.150,  0.020], [ 0.094, -0.275,  0.000]] },
        { w: 0.028, d: 0.012, mat: gfHairMainMat,      pts: [[ 0.054, 0.058,  0.064], [ 0.092, -0.055, 0.068], [ 0.094, -0.175,  0.052], [ 0.076, -0.285,  0.032]] },
        // Silky layered back hair cape (kept neatly <= z=+0.108 so ZERO clipping through reclined headrest!)
        { w: 0.042, d: 0.015, mat: gfHairMainMat,      pts: [[-0.042, 0.064,  0.084], [-0.050, -0.058, 0.086], [-0.044, -0.195,  0.072]] },
        { w: 0.046, d: 0.016, mat: gfHairHighlightMat, pts: [[ 0.000, 0.070,  0.090], [ 0.002, -0.064, 0.092], [-0.002, -0.205,  0.076]] },
        { w: 0.042, d: 0.015, mat: gfHairMainMat,      pts: [[ 0.042, 0.064,  0.084], [ 0.050, -0.058, 0.086], [ 0.044, -0.195,  0.072]] }
      ];
      ribbonSpecs.forEach(st => {
        this.gfHeadGroup.add(new THREE.Mesh(makeTaperedHairLockGeo(st.pts, st.w, st.d), st.mat));
      });

      // Chic Cat-Eye Gold-Framed Sunglasses perched prominently on her sleek hair crown!
      const sgGroup = new THREE.Group();
      sgGroup.position.set(0, 0.107, -0.046);
      sgGroup.rotation.x = -0.46;
      this.gfHeadGroup.add(sgGroup);
      [-1, 1].forEach(side => {
        const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.004, 16), gfSunglassLensMat);
        lens.rotation.x = Math.PI / 2;
        lens.scale.set(1.26, 0.84, 1.0);
        lens.rotation.z = side * 0.17;
        lens.position.set(side * 0.032, 0, 0);
        sgGroup.add(lens);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0022, 6, 20), gfGoldMat);
        rim.scale.set(1.26, 0.84, 1.0);
        rim.rotation.z = side * 0.17;
        rim.position.set(side * 0.032, 0, -0.001);
        sgGroup.add(rim);
      });
      const sgBridge = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.003, 0.003), gfGoldMat);
      sgBridge.position.set(0, 0.003, -0.001);
      sgGroup.add(sgBridge);

      // ---- Continuous Seamless Bare Arms (ZERO ball-joint seams & clean clearance outside dress bodice!) ----
      // Left Arm (driver side -X -> animated cleanly via this.gfWaveArm!)
      this.gfWaveArm = new THREE.Group();
      this.gfWaveArm.position.set(-0.130, 0.354, -0.006);
      gfTorsoPivot.add(this.gfWaveArm);

      const leftArmGeo = makeSeamlessLimbGeo(
        [
          [ 0.016,  0.004,  0.004], // blends smoothly into bare upper shoulder
          [-0.010, -0.010, -0.004], // smooth rounded bare shoulder clear of dress bodice
          [-0.022, -0.105, -0.014], // slender upper arm hanging cleanly outside bodice
          [-0.022, -0.198, -0.034], // smooth curved elbow
          [ 0.000, -0.252, -0.106], // graceful tapered forearm
          [ 0.024, -0.282, -0.178]  // delicate wrist
        ],
        [0.028, 0.032, 0.026, 0.023, 0.020, 0.016]
      );
      this.gfWaveArm.add(new THREE.Mesh(leftArmGeo, gfSkinMat));

      // Slim 18k gold wrist bracelet
      const braceletL = new THREE.Mesh(new THREE.TorusGeometry(0.0185, 0.0024, 6, 18), gfGoldMat);
      braceletL.position.set(0.022, -0.278, -0.170);
      braceletL.rotation.x = 0.42;
      this.gfWaveArm.add(braceletL);

      // Graceful sculpted hand, gently relaxed fingers, red manicure & subtle gold ring
      const handL = new THREE.Mesh(new THREE.SphereGeometry(0.021, 12, 10), gfSkinMat);
      handL.scale.set(0.92, 0.56, 1.32);
      handL.position.set(0.031, -0.289, -0.200);
      this.gfWaveArm.add(handL);
      for (let f = 0; f < 4; f++) {
        const fg = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0026, 0.029, 6), gfSkinMat);
        fg.rotation.x = Math.PI / 2 + 0.14;
        fg.position.set(0.018 + f * 0.0085, -0.292, -0.230);
        this.gfWaveArm.add(fg);
        const nail = new THREE.Mesh(new THREE.BoxGeometry(0.0052, 0.0020, 0.0072), gfNailMat);
        nail.position.set(0.018 + f * 0.0085, -0.291, -0.244);
        this.gfWaveArm.add(nail);
      }

      // Right Arm (door side +X -> single seamless sculpted limb holding glowing rose-gold smartphone!)
      const rightArmG = new THREE.Group();
      rightArmG.position.set(0.130, 0.354, -0.006);
      gfTorsoPivot.add(rightArmG);

      const rightArmGeo = makeSeamlessLimbGeo(
        [
          [-0.016,  0.004,  0.004],
          [ 0.010, -0.010, -0.004],
          [ 0.022, -0.105, -0.016],
          [ 0.022, -0.198, -0.036],
          [-0.010, -0.250, -0.112],
          [-0.044, -0.278, -0.180]
        ],
        [0.028, 0.032, 0.026, 0.023, 0.020, 0.016]
      );
      rightArmG.add(new THREE.Mesh(rightArmGeo, gfSkinMat));

      const handR = new THREE.Mesh(new THREE.SphereGeometry(0.021, 12, 10), gfSkinMat);
      handR.scale.set(0.94, 0.60, 1.24);
      handR.position.set(-0.050, -0.282, -0.196);
      rightArmG.add(handR);

      // Rose-gold smartphone resting naturally in her right hand
      const phoneG = new THREE.Group();
      phoneG.position.set(-0.058, -0.264, -0.205);
      phoneG.rotation.set(-0.82, -0.28, 0.14);
      const phoneBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.054, 0.108, 0.007),
        new THREE.MeshStandardMaterial({ color: srgbCol(0xe6a89c), roughness: 0.24, metalness: 0.82 })
      );
      phoneG.add(phoneBody);
      const phoneScr = new THREE.Mesh(
        new THREE.PlaneGeometry(0.048, 0.098),
        new THREE.MeshBasicMaterial({ map: this.tf.makePhoneScreenTexture(), toneMapped: false })
      );
      phoneScr.position.z = 0.004;
      phoneG.add(phoneScr);
      rightArmG.add(phoneG);
    }

    // ==================== ENCLOSED REAR CABIN & FIAT EGEA REAR SEATS ====================
    _buildRearCabin(cg) {
      // 1. Sealed Cabin Floor Pan & Rear Footwell Center Hump (prevents asphalt bleeding through interior)
      const floorPan = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.06, 2.58), this.carpetMat);
      floorPan.position.set(0.33, 0.28, 0.72);
      cg.add(floorPan);

      const rearTunnel = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.13, 1.08), this.carpetMat);
      rearTunnel.position.set(0.33, 0.37, 0.80);
      cg.add(rearTunnel);

      // 2. Driver Front Seat Base & Shoulder Backrest (positioned cleanly behind & below camera eye so 180° turns never clip!)
      const drvCushion = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.10, 0.48), this.seatFabricMat);
      drvCushion.position.set(-0.02, 0.56, 0.06);
      cg.add(drvCushion);

      const drvBack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.54, 0.12), this.seatFabricMat);
      drvBack.position.set(-0.02, 0.84, 0.44);
      drvBack.rotation.x = -0.15;
      cg.add(drvBack);

      const drvBolsterGeo = new THREE.BoxGeometry(0.075, 0.48, 0.13);
      [-0.23, 0.19].forEach(bx => {
        const b = new THREE.Mesh(drvBolsterGeo, this.leatherMat);
        b.position.set(bx, 0.83, 0.41);
        b.rotation.x = -0.15;
        cg.add(b);
      });

      // 3. B-Pillars (Left & Right), Seatbelt Sliders, Upper Roof Side Rails & Grab Handles
      const bLowerGeo = new THREE.BoxGeometry(0.11, 0.72, 0.14);
      const bUpperGeo = new THREE.BoxGeometry(0.095, 0.74, 0.12);
      const beltStrapGeo = new THREE.BoxGeometry(0.012, 0.62, 0.042);
      const roofRailGeo = new THREE.BoxGeometry(0.09, 0.08, 2.16);
      const grabGeo = new THREE.TorusGeometry(0.055, 0.010, 6, 12, Math.PI);

      [-1, 1].forEach(side => {
        const px = side < 0 ? -0.60 : 1.26;
        const inner = side < 0 ? 1 : -1;

        const bLow = new THREE.Mesh(bLowerGeo, this.trimMat);
        bLow.position.set(px, 0.64, 0.44);
        cg.add(bLow);

        const bUp = new THREE.Mesh(bUpperGeo, this.headlinerMat);
        bUp.position.set(px + inner * 0.01, 1.34, 0.44);
        bUp.rotation.z = side * 0.06;
        cg.add(bUp);

        // Seatbelt anchor + descending strap
        const beltAnchor = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.08, 0.045), this.pianoBlackMat);
        beltAnchor.position.set(px + inner * 0.052, 1.36, 0.44);
        cg.add(beltAnchor);
        const belt = new THREE.Mesh(beltStrapGeo, this.pianoBlackMat);
        belt.position.set(px + inner * 0.048, 1.03, 0.42);
        belt.rotation.x = 0.08;
        cg.add(belt);

        // Upper roof side rail framing front & rear windows
        const rail = new THREE.Mesh(roofRailGeo, this.headlinerMat);
        rail.position.set(px + inner * 0.04, 1.66, 0.56);
        cg.add(rail);

        // Roof Grab Handles (above front & rear windows like real Egea!)
        [0.06, 1.04].forEach(gz => {
          const gh = new THREE.Mesh(grabGeo, this.headlinerMat);
          gh.position.set(px + inner * 0.07, 1.63, gz);
          gh.rotation.y = Math.PI / 2;
          gh.rotation.z = Math.PI;
          cg.add(gh);
        });
      });

      // 4. Rear Doors (Lower Panels, Armrests, Chrome Handles) — upper glass area stays open so city streams past!
      const rearDoorGeo = new THREE.BoxGeometry(0.11, 0.68, 1.08);
      const rearArmGeo = new THREE.BoxGeometry(0.08, 0.06, 0.54);
      const rearHandleGeo = new THREE.BoxGeometry(0.018, 0.022, 0.105);
      const rearSillGeo = new THREE.BoxGeometry(0.12, 0.05, 1.08);

      [-1, 1].forEach(side => {
        const dx = side < 0 ? -0.61 : 1.27;
        const inner = side < 0 ? 1 : -1;

        const rDoor = new THREE.Mesh(rearDoorGeo, this.trimMat);
        rDoor.position.set(dx, 0.64, 0.98);
        cg.add(rDoor);

        const rSill = new THREE.Mesh(rearSillGeo, this.dashMat);
        rSill.position.set(dx, 0.99, 0.98);
        cg.add(rSill);

        const rArm = new THREE.Mesh(rearArmGeo, this.leatherMat);
        rArm.position.set(dx + inner * 0.045, 0.74, 0.98);
        cg.add(rArm);

        const rHandle = new THREE.Mesh(rearHandleGeo, this.aluMat);
        rHandle.position.set(dx + inner * 0.055, 0.89, 0.72);
        cg.add(rHandle);
      });

      // 5. Fiat Egea Dark Charcoal Fabric 3-Passenger Rear Bench Seat + 3 Headrests
      const rearBenchBase = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.24, 0.58), this.trimMat);
      rearBenchBase.position.set(0.33, 0.42, 1.24);
      cg.add(rearBenchBase);

      const rearBenchCushion = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.14, 0.58), this.seatFabricMat);
      rearBenchCushion.position.set(0.33, 0.58, 1.22);
      rearBenchCushion.rotation.x = 0.05;
      cg.add(rearBenchCushion);

      // Left & Right contoured rear seat thigh cushions + side bolsters
      const rearContourGeo = new THREE.BoxGeometry(0.54, 0.05, 0.52);
      [-0.18, 0.84].forEach(sx => {
        const rc = new THREE.Mesh(rearContourGeo, this.seatFabricMat);
        rc.position.set(sx, 0.655, 1.20);
        rc.rotation.x = 0.06;
        cg.add(rc);
      });

      // Reclined Rear Backrest + Side Shoulder Bolsters + 60/40 Split Seam
      const rearBackrest = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.64, 0.16), this.seatFabricMat);
      rearBackrest.position.set(0.33, 0.93, 1.56);
      rearBackrest.rotation.x = -0.20;
      cg.add(rearBackrest);

      const rearSideBolsterGeo = new THREE.BoxGeometry(0.14, 0.62, 0.18);
      [-0.48, 1.14].forEach(bx => {
        const sb = new THREE.Mesh(rearSideBolsterGeo, this.leatherMat);
        sb.position.set(bx, 0.93, 1.52);
        sb.rotation.x = -0.20;
        cg.add(sb);
      });

      const splitSeam = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.60, 0.02), this.pianoBlackMat);
      splitSeam.position.set(0.08, 0.93, 1.48);
      splitSeam.rotation.x = -0.20;
      cg.add(splitSeam);

      // 3 Authentic Fiat Egea Rear Headrests (softly rounded — low-profile center headrest preserves rear window view!)
      const rearHrOuterGeo = makeRoundedBoxGeo(0.24, 0.17, 0.095, 0.034, 0.010, 8);
      const rearHrCenterGeo = makeRoundedBoxGeo(0.22, 0.13, 0.09, 0.028, 0.010, 8);
      const rearHrPostGeo = new THREE.CylinderGeometry(0.0065, 0.0065, 0.09, 6);

      [
        { x: -0.18, y: 1.32, geo: rearHrOuterGeo },
        { x:  0.33, y: 1.28, geo: rearHrCenterGeo },
        { x:  0.84, y: 1.32, geo: rearHrOuterGeo }
      ].forEach(hr => {
        const hMesh = new THREE.Mesh(hr.geo, this.leatherMat);
        hMesh.position.set(hr.x, hr.y, 1.625);
        hMesh.rotation.x = -0.14;
        cg.add(hMesh);
        [-0.065, 0.065].forEach(ox => {
          const p = new THREE.Mesh(rearHrPostGeo, this.aluMat);
          p.position.set(hr.x + ox, hr.y - 0.095, 1.615);
          cg.add(p);
        });
      });

      // 6. C-Pillars (Sloped Sedan Fastback Profile), Rear Roof Header, Parcel Shelf (Pandizot) & Sealed Trunk Bulkhead
      const cPillarGeo = new THREE.BoxGeometry(0.14, 0.72, 0.24);
      [-1, 1].forEach(side => {
        const cp = new THREE.Mesh(cPillarGeo, this.headlinerMat);
        cp.position.set(side < 0 ? -0.55 : 1.21, 1.40, 1.72);
        cp.rotation.x = -0.62;
        cp.rotation.z = side * 0.08;
        cg.add(cp);

        // Lower rear quarter wheel-arch trim panel
        const qTrim = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.66, 0.56), this.trimMat);
        qTrim.position.set(side < 0 ? -0.58 : 1.24, 0.88, 1.76);
        cg.add(qTrim);
      });

      const rearRoofHeader = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.09, 0.18), this.headlinerMat);
      rearRoofHeader.position.set(0.33, 1.66, 1.56);
      cg.add(rearRoofHeader);

      // Rear Parcel Shelf (Pandizot) + Center High-Mount 3rd Brake Light Housing
      const pandizot = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.06, 0.44), this.dashMat);
      pandizot.position.set(0.33, 1.18, 1.84);
      cg.add(pandizot);

      const thirdBrakeHousing = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.048, 0.09), this.pianoBlackMat);
      thirdBrakeHousing.position.set(0.33, 1.225, 1.98);
      cg.add(thirdBrakeHousing);
      const thirdBrakeLed = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.014, 0.01), new THREE.MeshBasicMaterial({ color: 0x7f1d1d }));
      thirdBrakeLed.position.set(0.33, 1.225, 1.934);
      cg.add(thirdBrakeLed);

      // Rear Window Frame Trim + 1 Single Lightweight Defroster LineSegments (clear view of trailing road & sky!)
      const rearWinBottomTrim = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.04, 0.05), this.pianoBlackMat);
      rearWinBottomTrim.position.set(0.33, 1.21, 2.04);
      cg.add(rearWinBottomTrim);

      const defrosterPos = [];
      for (let i = 0; i < 8; i++) {
        const t = (i + 1) / 9;
        const y = 1.23 + t * 0.39;
        const z = 2.02 - t * 0.40;
        const halfW = 0.78 - t * 0.06;
        defrosterPos.push(0.33 - halfW, y, z, 0.33 + halfW, y, z);
      }
      const defrosterGeo = new THREE.BufferGeometry();
      defrosterGeo.setAttribute('position', new THREE.Float32BufferAttribute(defrosterPos, 3));
      const defrosterLines = new THREE.LineSegments(
        defrosterGeo,
        new THREE.LineBasicMaterial({ color: 0xb45309, transparent: true, opacity: 0.34 })
      );
      cg.add(defrosterLines);

      // Sealed Trunk Bulkhead Wall beneath Pandizot (zero void visible underneath rear bench)
      const trunkBulkhead = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.92, 0.08), this.carpetMat);
      trunkBulkhead.position.set(0.33, 0.72, 2.05);
      cg.add(trunkBulkhead);
    }

    // ==================== 3RD-PERSON FIAT EGEA EXTERIOR ====================
    _buildExterior() {
      const eg = this.exteriorRoot;
      const tf = this.tf;

      // Ground blob shadow
      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(2.45, 5.15),
        new THREE.MeshBasicMaterial({ map: tf.getShadowTexture(), transparent: true, depthWrite: false })
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(0, 0.02, 0);
      eg.add(shadow);

      // Chassis group tilts/rolls dynamically when steering, accelerating & braking
      this.extBodyTilt = new THREE.Group();
      eg.add(this.extBodyTilt);
      const bt = this.extBodyTilt;

      // Procedural fallback chassis group (visible while GLB loads or offline, hidden once Fiat Tipo Sedan GLB loads!)
      this.extProceduralBody = new THREE.Group();
      bt.add(this.extProceduralBody);
      const pb = this.extProceduralBody;

      const paintMat = new THREE.MeshStandardMaterial({ color: 0xb01418, metalness: 0.62, roughness: 0.24, envMapIntensity: 0.72 });
      this.extPaintMat = paintMat;
      const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x0b0e14, roughness: 0.68, metalness: 0.22, envMapIntensity: 0.35 });
      const glassMat = new THREE.MeshStandardMaterial({ color: 0x060b14, metalness: 0.88, roughness: 0.08, envMapIntensity: 0.65 });
      const diffuserMat = new THREE.MeshStandardMaterial({ color: 0x0f141e, roughness: 0.75, metalness: 0.2, envMapIntensity: 0.25 });

      // Lower chassis, sculpted wheel-arch shoulders & rear diffuser (fallback)
      const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.50, 4.38), paintMat);
      lowerBody.position.set(0, 0.56, 0);
      pb.add(lowerBody);

      const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.90, 0.22, 0.28), diffuserMat);
      rearBumper.position.set(0, 0.32, 2.08);
      pb.add(rearBumper);

      const lowerSkirt = new THREE.Mesh(new THREE.BoxGeometry(1.90, 0.14, 4.40), darkTrimMat);
      lowerSkirt.position.set(0, 0.28, 0);
      pb.add(lowerSkirt);

      // Sculpted hood & trunk deck
      const hood = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.10, 1.38), paintMat);
      hood.position.set(0, 0.83, -1.42);
      hood.rotation.x = 0.06;
      pb.add(hood);

      const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.80, 0.13, 0.96), paintMat);
      trunk.position.set(0, 0.85, 1.66);
      pb.add(trunk);

      // Sport trunk lip spoiler
      const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.05, 0.13), this.pianoBlackMat);
      spoiler.position.set(0, 0.935, 2.09);
      spoiler.rotation.x = -0.15;
      pb.add(spoiler);
      this.extSpoiler = spoiler;

      // Sleek Flush Greenhouse + Tapered Roof + Integrated Rear Glass & C-Pillars
      const greenhouse = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.44, 1.88), glassMat);
      greenhouse.position.set(0, 1.07, 0.04);
      pb.add(greenhouse);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.07, 1.66), paintMat);
      roof.position.set(0, 1.31, 0.04);
      pb.add(roof);

      const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.05, 0.72), glassMat);
      rearGlass.position.set(0, 1.09, 1.12);
      rearGlass.rotation.x = -0.62;
      pb.add(rearGlass);
      [-0.72, 0.72].forEach(px => {
        const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.78), paintMat);
        cPillar.position.set(px, 1.09, 1.12);
        cPillar.rotation.x = -0.62;
        pb.add(cPillar);
        const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.78), paintMat);
        aPillar.position.set(px, 1.08, -0.96);
        aPillar.rotation.x = 0.62;
        pb.add(aPillar);
      });
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.05, 0.76), glassMat);
      windshield.position.set(0, 1.08, -0.96);
      windshield.rotation.x = 0.62;
      pb.add(windshield);

      // Side mirrors
      [-1.02, 1.02].forEach(sx => {
        const sm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.10, 0.14), paintMat);
        sm.position.set(sx, 0.94, -0.64);
        pb.add(sm);
      });

      // Front grille + Fiat badge
      const grille = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.24, 0.06), darkTrimMat);
      grille.position.set(0, 0.55, -2.19);
      pb.add(grille);
      const badgeGeo = new THREE.CircleGeometry(0.08, 20);
      const badgeMat = new THREE.MeshBasicMaterial({ map: tf.makeFiatLogoTexture(), transparent: true });
      const frontBadge = new THREE.Mesh(badgeGeo, badgeMat);
      frontBadge.position.set(0, 0.58, -2.225);
      frontBadge.rotation.y = Math.PI;
      pb.add(frontBadge);
      const rearBadge = new THREE.Mesh(badgeGeo, badgeMat);
      rearBadge.position.set(0, 0.78, 2.205);
      pb.add(rearBadge);

      // Turkish license plates (customizable 68 AKS 068 — kept on bt so GLB exterior shares them live!)
      const plateMat = new THREE.MeshBasicMaterial({ map: tf.getLicensePlateTexture('68 AKS 068') });
      this.extPlateMat = plateMat;
      const plateGeo = new THREE.PlaneGeometry(0.56, 0.13);
      const rearPlate = new THREE.Mesh(plateGeo, plateMat);
      rearPlate.position.set(0, 0.48, 2.228);
      bt.add(rearPlate);
      this.extRearPlate = rearPlate;
      const frontPlate = new THREE.Mesh(plateGeo, plateMat);
      frontPlate.position.set(0, 0.36, -2.228);
      frontPlate.rotation.y = Math.PI;
      bt.add(frontPlate);
      this.extFrontPlate = frontPlate;

      // Headlights (Default warm Halogen yellow; upgrades to crisp ice-white LED/Xenon)
      this.extHeadlightMat = new THREE.MeshBasicMaterial({ color: 0xffe184, toneMapped: false });
      [-0.68, 0.68].forEach(hx => {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.13, 0.06), this.extHeadlightMat);
        hl.position.set(hx, 0.64, -2.19);
        pb.add(hl);
      });

      // Underglow Neon LED Tubes mounted under side skirts, front lip & rear diffuser
      this.underglowTubeMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false });
      this.underglowTubeGroup = new THREE.Group();
      this.underglowTubeGroup.visible = false;
      const sideTubeGeo = new THREE.BoxGeometry(0.045, 0.032, 2.55);
      [-0.90, 0.90].forEach(sx => {
        const tube = new THREE.Mesh(sideTubeGeo, this.underglowTubeMat);
        tube.position.set(sx, 0.17, 0.0);
        this.underglowTubeGroup.add(tube);
      });
      const endTubeGeo = new THREE.BoxGeometry(1.42, 0.032, 0.045);
      [-2.08, 2.08].forEach(sz => {
        const tube = new THREE.Mesh(endTubeGeo, this.underglowTubeMat);
        tube.position.set(0, 0.18, sz);
        this.underglowTubeGroup.add(tube);
      });
      bt.add(this.underglowTubeGroup);

      // Smoked Housing + High-Contrast Glowing Rear LED Taillights + 3rd Brake Bar (fallback)
      this.extTailMat = new THREE.MeshBasicMaterial({ color: 0xff2424, toneMapped: false });
      this.extCenterBrakeMat = new THREE.MeshBasicMaterial({ color: 0x3b0a0a, toneMapped: false });
      [-0.66, 0.66].forEach(tx => {
        const housing = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.19, 0.05), darkTrimMat);
        housing.position.set(tx, 0.72, 2.185);
        pb.add(housing);
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.06), this.extTailMat);
        tl.position.set(tx, 0.74, 2.20);
        pb.add(tl);
      });
      const thirdBrake = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.036, 0.04), this.extCenterBrakeMat);
      thirdBrake.position.set(0, 1.25, 0.98);
      pb.add(thirdBrake);

      // Dynamic Rear Turn Signals (kept on bt & aligned to GLB taillight clusters on load)
      this.extSigLeftMat = new THREE.MeshBasicMaterial({ color: 0x451a03, toneMapped: false });
      this.extSigRightMat = new THREE.MeshBasicMaterial({ color: 0x451a03, toneMapped: false });
      const sigL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.055, 0.065), this.extSigLeftMat);
      sigL.position.set(-0.80, 0.66, 2.202);
      bt.add(sigL);
      this.extSigLeftMesh = sigL;
      const sigR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.055, 0.065), this.extSigRightMat);
      sigR.position.set(0.80, 0.66, 2.202);
      bt.add(sigR);
      this.extSigRightMesh = sigR;

      // Dual Chrome Exhaust Tips (fallback) + Nitro Flames (shared with GLB exterior!)
      this.nitroFlames = [];
      const exhaustGeo = new THREE.CylinderGeometry(0.062, 0.068, 0.22, 16);
      exhaustGeo.rotateX(Math.PI / 2);
      const boreGeo = new THREE.CircleGeometry(0.048, 14);
      const boreMat = new THREE.MeshBasicMaterial({ color: 0x05070c });
      const outerFlameGeo = new THREE.ConeGeometry(0.11, 0.95, 10);
      outerFlameGeo.rotateX(Math.PI / 2);
      const innerFlameGeo = new THREE.ConeGeometry(0.06, 0.62, 10);
      innerFlameGeo.rotateX(Math.PI / 2);

      this.flameOuterMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false
      });
      this.flameInnerMat = new THREE.MeshBasicMaterial({
        color: 0xf8fafc, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false
      });

      [-0.56, 0.56].forEach(ex => {
        const pipe = new THREE.Mesh(exhaustGeo, this.aluMat);
        pipe.position.set(ex, 0.25, 2.20);
        pb.add(pipe);
        const bore = new THREE.Mesh(boreGeo, boreMat);
        bore.position.set(ex, 0.25, 2.315);
        pb.add(bore);

        const fg = new THREE.Group();
        fg.position.set(ex, 0.25, 2.74);
        fg.visible = false;
        const outer = new THREE.Mesh(outerFlameGeo, this.flameOuterMat);
        const inner = new THREE.Mesh(innerFlameGeo, this.flameInnerMat);
        inner.position.z = -0.14;
        fg.add(outer);
        fg.add(inner);
        bt.add(fg);
        this.nitroFlames.push(fg);
      });

      // 4 Procedural Fallback Rotating Wheels (hidden once Fiat Tipo Sedan GLB wheels mount!)
      this.extProceduralWheels = new THREE.Group();
      eg.add(this.extProceduralWheels);
      this.extWheels = [];
      this.extFrontWheelPivots = [];
      const treadMat = new THREE.MeshStandardMaterial({ color: 0x11151d, roughness: 0.92 });
      const rimMat = new THREE.MeshBasicMaterial({ map: tf.getWheelRimTexture('sport') });
      this.extRimMat = rimMat;
      this.extGlbRimMat = new THREE.MeshStandardMaterial({
        color: 0xd0d7e2, metalness: 0.78, roughness: 0.22, envMapIntensity: 0.95
      });
      this.extGlbTailMats = [];
      this.extGlbReady = false;
      this._lastGarageCfg = null;
      this.popBangFlameTimer = 0;
      this._ledRgbMode = false;
      this._carDef = (CFG.PLAYER_CARS && CFG.PLAYER_CARS[0]) || { id: 'egea', clusterName: 'FIAT EGEA', clusterSub: '1.6 MULTIJET' };
      const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.25, 18);
      wheelGeo.rotateZ(Math.PI / 2);

      [
        { x: -0.94, z: -1.36, front: true },
        { x:  0.94, z: -1.36, front: true },
        { x: -0.94, z:  1.38, front: false },
        { x:  0.94, z:  1.38, front: false }
      ].forEach(w => {
        const piv = new THREE.Group();
        piv.position.set(w.x, 0.35, w.z);
        const mesh = new THREE.Mesh(wheelGeo, [treadMat, rimMat, rimMat]);
        piv.add(mesh);
        this.extProceduralWheels.add(piv);
        this.extWheels.push(mesh);
        if (w.front) this.extFrontWheelPivots.push(piv);
      });

      // Load real 3D Fiat Tipo / Egea Sedan exterior GLB (replaces exterior ONLY; interior cockpit stays 100% untouched!)
      this._loadExteriorGlb();
    }

    _loadExteriorGlb() {
      const canFetchGlb = (typeof THREE !== 'undefined' && typeof THREE.GLTFLoader === 'function') &&
        (window.location.protocol === 'http:' || window.location.protocol === 'https:');
      if (!canFetchGlb) return;

      const loader = new THREE.GLTFLoader();
      loader.load(
        'assets/models/fiat_tipo_sedan.glb?v=1',
        (gltf) => {
          const model = gltf.scene || (gltf.scenes && gltf.scenes[0]);
          if (!model) return;

          // Optimize GLB ONCE (51 -> 15 draw calls per car!) BEFORE caching shared template for Online Rivals
          optimizeEgeaGlbInPlace(model);

          // Cache pristine clone BEFORE mutating materials or reparenting Chassis/Wheel_* nodes
          if (!CC._egeaGlbTemplate) {
            CC._egeaGlbTemplate = model.clone(true);
            const waiters = CC._egeaGlbWaiters.splice(0);
            for (let wi = 0; wi < waiters.length; wi++) {
              try { waiters[wi](CC._egeaGlbTemplate); } catch (e) {}
            }
          }

          const chassisNode = model.getObjectByName('Chassis') || model;
          const wheelSpecs = [
            ['Wheel_FL', true],
            ['Wheel_FR', true],
            ['Wheel_RL', false],
            ['Wheel_RR', false]
          ];
          const foundWheels = [];
          for (let i = 0; i < wheelSpecs.length; i++) {
            const wObj = model.getObjectByName(wheelSpecs[i][0]);
            if (wObj) foundWheels.push({ node: wObj, isFront: wheelSpecs[i][1] });
          }

          // Bind live Garage & Driving materials cleanly onto GLB meshes (Zero-GC at runtime!)
          this.extGlbTailMats.length = 0;
          const tailSet = new Set();
          model.traverse((child) => {
            if (!child.isMesh || !child.material) return;
            const mName = (child.material.name || '').toLowerCase();
            const isWheelChild = !!(child.parent && /^Wheel_/.test(child.parent.name || ''));

            if (mName === 'body') {
              child.material = this.extPaintMat;
            } else if (mName === 'white_led') {
              child.material = this.extHeadlightMat;
            } else if (mName === 'silver' && isWheelChild) {
              child.material = this.extGlbRimMat;
            } else if (mName === 'r_glass') {
              if (!tailSet.has(child.material)) {
                tailSet.add(child.material);
                child.material.emissive = new THREE.Color(0xdc1414);
                child.material.emissiveIntensity = 0.65;
                child.material.envMapIntensity = 0.75;
                this.extGlbTailMats.push(child.material);
              }
            } else if (mName === 'd_glass') {
              child.material.transparent = true;
              child.material.opacity = 0.90;
              child.material.envMapIntensity = 0.95;
            } else if (mName === 'glass') {
              child.material.transparent = true;
              child.material.depthWrite = false;
              child.material.envMapIntensity = 0.90;
            } else if (child.material.isMeshStandardMaterial) {
              child.material.envMapIntensity = 0.85;
            }
          });

          // Mount sculpted Chassis inside extBodyTilt so roll, squat & dive animate naturally
          if (chassisNode.parent) chassisNode.parent.remove(chassisNode);
          this.extBodyTilt.add(chassisNode);
          this.extGlbChassis = chassisNode;

          // Mount 4 centered GLB wheels with steering & rolling pivots
          if (foundWheels.length === 4) {
            this.extGlbWheelsGroup = new THREE.Group();
            this.exteriorRoot.add(this.extGlbWheelsGroup);
            this.extWheels = [];
            this.extFrontWheelPivots = [];
            for (let i = 0; i < foundWheels.length; i++) {
              const { node, isFront } = foundWheels[i];
              const pos = node.position.clone();
              if (node.parent) node.parent.remove(node);
              node.position.set(0, 0, 0);
              const piv = new THREE.Group();
              piv.position.copy(pos);
              piv.add(node);
              this.extGlbWheelsGroup.add(piv);
              this.extWheels.push(node);
              if (isFront) this.extFrontWheelPivots.push(piv);
            }
          }

          // Align customizable 68 Aksaray plates, turn signals, underglow & nitro exhaust flames flush to Fiat Tipo Sedan
          if (this.extRearPlate) {
            this.extRearPlate.position.set(0, 0.868, 2.295);
            this.extRearPlate.rotation.set(-0.08, 0, 0);
            this.extRearPlate.scale.set(0.92, 0.88, 1);
          }
          if (this.extFrontPlate) {
            this.extFrontPlate.position.set(0, 0.468, -2.164);
            this.extFrontPlate.rotation.set(0, Math.PI, 0);
            this.extFrontPlate.scale.set(0.92, 0.86, 1);
          }
          if (this.extSigLeftMesh && this.extSigRightMesh) {
            this.extSigLeftMesh.position.set(-0.63, 0.895, 2.155);
            this.extSigRightMesh.position.set(0.63, 0.895, 2.155);
            this.extSigLeftMesh.scale.set(0.76, 0.70, 0.60);
            this.extSigRightMesh.scale.set(0.76, 0.70, 0.60);
            this.extSigLeftMesh.visible = false;
            this.extSigRightMesh.visible = false;
          }
          if (this.nitroFlames && this.nitroFlames.length >= 2) {
            this.nitroFlames[0].position.set(-0.50, 0.24, 2.68);
            this.nitroFlames[1].position.set(0.50, 0.24, 2.68);
          }
          if (this.underglowTubeGroup) {
            this.underglowTubeGroup.position.set(0, -0.02, 0.04);
            this.underglowTubeGroup.scale.set(0.93, 1, 1.02);
          }

          // Hide procedural exterior fallback cleanly
          if (this.extProceduralBody) this.extProceduralBody.visible = false;
          if (this.extProceduralWheels) this.extProceduralWheels.visible = false;
          this.extGlbReady = true;

          if (this._lastGarageCfg) {
            this.applyGarageConfig(this._lastGarageCfg);
          }
        },
        undefined,
        () => {
          // Graceful fallback: procedural exterior remains visible if GLB cannot be fetched
        }
      );
    }

    // Apply live Garage customizations (paint, plate, cabin RGB LED, underglow LED, halogen/xenon headlights, tesbih, rims)
    applyGarageConfig(cfg) {
      if (!cfg) return;
      this._lastGarageCfg = cfg;
      const carDef = (CFG.PLAYER_CARS && CFG.PLAYER_CARS[0]) || { id: 'egea', clusterName: 'FIAT EGEA', clusterSub: '1.6 MULTIJET' };
      this._carDef = carDef;
      if (this.extBodyTilt) {
        this.extBodyTilt.scale.set(1, 1, 1);
        if (this.extSpoiler) { this.extSpoiler.visible = true; this.extSpoiler.scale.set(1, 1, 1); }
      }

      // Paint color (synced between cockpit hood and 3rd-person exterior body)
      const paintDef = (CFG.PAINT_COLORS || []).find(p => p.id === cfg.paintColor);
      if (paintDef) {
        if (this.egeaRedMat) this.egeaRedMat.color.setHex(paintDef.hex);
        if (this.extPaintMat) this.extPaintMat.color.setHex(paintDef.hex);
      }

      // Cabin Ambient LED (off, static color, or animated rainbow RGB — ZERO extra PointLights!)
      const ledDef = (CFG.LED_COLORS || []).find(l => l.id === cfg.ledColor);
      const ledOff = !ledDef || ledDef.id === 'none';
      this._ledRgbMode = !ledOff && !!ledDef.animated;
      if (this.ambientLedMesh) this.ambientLedMesh.visible = !ledOff;
      if (this.bridgeLedMesh) this.bridgeLedMesh.visible = !ledOff;
      if (!ledOff && !this._ledRgbMode && this.ambientLedMat) {
        this.ambientLedMat.color.setHex(ledDef.hex);
      }

      // Rearview Mirror Hanging Ornament (toggled via pre-built .visible — ZERO allocations!)
      const ornId = cfg.mirrorOrnament || 'none';
      if (this.ornamentMeshes) {
        for (const key in this.ornamentMeshes) {
          this.ornamentMeshes[key].visible = (key === ornId);
        }
      }

      // Instrument Cluster Analog Needle Style ('standard' crisp white vs 'sport_red' glowing racing red)
      this._sportNeedles = (cfg.needleStyle === 'sport_red');

      // Underglow Neon LED under the car (off, solid color, or animated rainbow RGB)
      const ugDef = (CFG.UNDERGLOW_COLORS || []).find(u => u.id === cfg.underglowColor);
      this._underglowActive = !!(ugDef && ugDef.id !== 'none');
      this._underglowRgbMode = !!(ugDef && ugDef.animated);
      if (ugDef && this._underglowActive && !this._underglowRgbMode) {
        if (this.underglowRoadMat) this.underglowRoadMat.color.setHex(ugDef.hex);
        if (this.underglowTubeMat) this.underglowTubeMat.color.setHex(ugDef.hex);
      }

      // Headlights & 3-Tier Şimşek LED / Zenon High-Beam Color + Intensity
      const ledTierLevel = Math.max(0, Math.min(3, Math.floor(Number(cfg.effectiveLedLevel) || 0)));
      this._ledLevel = ledTierLevel;
      const ledTiers = CFG.PERF_UPGRADES && CFG.PERF_UPGRADES.led && CFG.PERF_UPGRADES.led.tiers;
      const ledTierObj = (ledTiers && ledTiers[ledTierLevel]) || { glowMult: 1.0, colorHex: 0xffe49e };
      this._highBeamGlowMult = ledTierObj.glowMult || 1.0;
      this._xenonMode = ledTierLevel >= 1 || !!cfg.xenonEnabled;
      if (this._xenonMode) {
        const hbCol = ledTierObj.colorHex || 0xe0f2fe;
        if (this.headlightRoadMat) this.headlightRoadMat.color.setHex(ledTierLevel >= 3 ? 0xcffafe : 0xd8f3ff);
        if (this.headlightBeamMat) this.headlightBeamMat.color.setHex(0xbae6fd);
        if (this.lowBeamHaloMat) this.lowBeamHaloMat.color.setHex(hbCol);
        if (this.extHeadlightMat) this.extHeadlightMat.color.setHex(0xf0f9ff);
        if (this.highBeamMat) this.highBeamMat.color.setHex(hbCol);
        if (this.highBeamFlareMat) this.highBeamFlareMat.color.setHex(hbCol);
      } else {
        if (this.headlightRoadMat) this.headlightRoadMat.color.setHex(0xffcc66);
        if (this.headlightBeamMat) this.headlightBeamMat.color.setHex(0xffd97d);
        if (this.lowBeamHaloMat) this.lowBeamHaloMat.color.setHex(0xffd670);
        if (this.extHeadlightMat) this.extHeadlightMat.color.setHex(0xffe184);
        if (this.highBeamMat) this.highBeamMat.color.setHex(0xffe49e);
        if (this.highBeamFlareMat) this.highBeamFlareMat.color.setHex(0xffe49e);
      }
      this._syncHeadlightAndUnderglowIntensity();

      // Tesbih bead color
      const tesbihDef = (CFG.TESBIH_COLORS || []).find(t => t.id === cfg.tesbihColor);
      if (tesbihDef && this.tesbihBeadMat) {
        this.tesbihBeadMat.color.setHex(tesbihDef.hex);
        this.tesbihBeadMat.emissive.setHex(tesbihDef.emissive || 0x111111);
      }

      // Wheel rim texture (procedural fallback) + real 3D GLB alloy rim finish!
      if (this.extRimMat && cfg.rimStyle) {
        this.extRimMat.map = this.tf.getWheelRimTexture(cfg.rimStyle);
        this.extRimMat.needsUpdate = true;
      }
      if (this.extGlbRimMat && cfg.rimStyle) {
        if (cfg.rimStyle === 'black') {
          this.extGlbRimMat.color.setHex(0x161b24);
          this.extGlbRimMat.metalness = 0.35;
          this.extGlbRimMat.roughness = 0.52;
        } else if (cfg.rimStyle === 'gold') {
          this.extGlbRimMat.color.setHex(0xd9a11e);
          this.extGlbRimMat.metalness = 0.86;
          this.extGlbRimMat.roughness = 0.22;
        } else if (cfg.rimStyle === 'chrome') {
          this.extGlbRimMat.color.setHex(0xf4f7fb);
          this.extGlbRimMat.metalness = 0.96;
          this.extGlbRimMat.roughness = 0.08;
        } else {
          this.extGlbRimMat.color.setHex(0xd0d7e2);
          this.extGlbRimMat.metalness = 0.78;
          this.extGlbRimMat.roughness = 0.22;
        }
      }

      // Custom 68 license plate (front & rear bumper procedural canvas texture)
      if (this.extPlateMat) {
        const cleanPlate = (CC.LeaderboardClient && CC.LeaderboardClient.sanitizePlate(cfg.plateText || '')) || '68 AKS 068';
        this.extPlateMat.map = this.tf.getLicensePlateTexture(cleanPlate);
        this.extPlateMat.needsUpdate = true;
      }
    }

    triggerPopBangFlame() {
      this.popBangFlameTimer = 0.24;
    }

    // ==================== CANVAS SCREEN UPDATES ====================
    updateAcScreen(acLevel) {
      const labels = ['KAPALI', '1 - 22°C', '2 - 19°C', '3 BUZ 16°C'];
      const g = this.acCtx;
      g.fillStyle = acLevel === 0 ? '#0f172a' : '#082f49';
      g.fillRect(0, 0, 256, 84);
      g.strokeStyle = acLevel === 0 ? '#334155' : '#38bdf8';
      g.lineWidth = 4;
      g.strokeRect(2, 2, 252, 80);
      g.fillStyle = acLevel === 0 ? '#64748b' : '#7dd3fc';
      g.font = 'bold 20px sans-serif';
      g.fillText('A/C KLİMA', 14, 28);
      g.fillStyle = acLevel === 0 ? '#94a3b8' : '#ffffff';
      g.font = '900 28px monospace';
      g.fillText(labels[acLevel], 14, 66);
      this.acTex.needsUpdate = true;

      this.acLedMat.color.setHex(acLevel > 0 ? 0x38bdf8 : 0x1e293b);
      this.acMistGroup.visible = acLevel > 0;
    }

    drawCassetteLabel(tr) {
      if (!tr) return;
      const g = this.cassLabelCtx, W = 320, H = 200;
      g.clearRect(0, 0, W, H);
      g.fillStyle = '#151a24'; roundRectPath(g, 0, 0, W, H, 18); g.fill();
      const lg = g.createLinearGradient(0, 0, W, 0);
      lg.addColorStop(0, tr.color); lg.addColorStop(1, tr.color2);
      g.fillStyle = lg; roundRectPath(g, 14, 12, W - 28, 128, 12); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.92)'; g.fillRect(14, 26, W - 28, 34);
      g.fillStyle = '#111827'; g.font = '900 24px "Segoe UI", sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillText((tr.artist + ' - ' + tr.title).slice(0, 22), 24, 44);
      g.fillStyle = 'rgba(0,0,0,0.65)'; roundRectPath(g, 78, 72, 164, 52, 22); g.fill();
      [120, 200].forEach(cx => {
        g.fillStyle = '#f8fafc'; g.beginPath(); g.arc(cx, 98, 17, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#111827'; g.beginPath(); g.arc(cx, 98, 8, 0, Math.PI * 2); g.fill();
      });
      g.fillStyle = '#e5e7eb'; g.font = 'bold 18px "Segoe UI", sans-serif'; g.textAlign = 'center';
      g.fillText(tr.sub, W / 2, 166);
      g.fillStyle = '#9ca3af'; g.font = 'bold 14px monospace'; g.fillText('A  •  TYPE II  •  90 MIN', W / 2, 188);
      this.cassLabelTex.needsUpdate = true;
    }

    _getClockText(nowSec) {
      if (this._clockNextAt < 0 || nowSec >= this._clockNextAt) {
        const d = new Date();
        this._clockStr = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        this._clockNextAt = nowSec + 5.0;
      }
      return this._clockStr;
    }

    // Dynamic cockpit display resolution: 512x192 cluster & 512x288 radio on mobile/low cuts GPU texImage2D upload by 56-75%!
    setDisplayQuality(isLight) {
      const light = !!isLight;
      if (this._displayLightMode === light) return;
      this._displayLightMode = light;
      const cScale = light ? 0.5 : 1.0;
      const rScale = light ? (2 / 3) : 1.0;

      if (this.clusterCanvas && this.clusterCtx) {
        this.clusterCanvas.width = Math.round(1024 * cScale);
        this.clusterCanvas.height = Math.round(384 * cScale);
        this.clusterCtx.setTransform(cScale, 0, 0, cScale, 0, 0);
        if (this.clusterTex) this.clusterTex.needsUpdate = true;
      }
      if (this.radioCanvas && this.radioCtx) {
        this.radioCanvas.width = Math.round(this.RADIO_W * rScale);
        this.radioCanvas.height = Math.round(this.RADIO_H * rScale);
        this.radioCtx.setTransform(rScale, 0, 0, rScale, 0, 0);
        this._radioGradKey = '';
        this._radioGrads = null;
        if (this.radioTex) this.radioTex.needsUpdate = true;
      }
    }

    _ensureRadioGradients(tr, playing) {
      const key = `${tr.color}|${tr.color2}|${playing ? 1 : 0}`;
      if (this._radioGradKey === key && this._radioGrads) return this._radioGrads;
      this._radioGradKey = key;
      const g = this.radioCtx, W = this.RADIO_W, H = this.RADIO_H;
      const ix = 342, iw = W - ix - 22;
      const A = this.RADIO_CASS_AREA;
      const cx = A.x + 6, cw = A.w - 12;

      const bg = g.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#060912'); bg.addColorStop(1, '#101a2e');

      const glow = g.createRadialGradient(170, 200, 10, 170, 200, 300);
      glow.addColorStop(0, M.hexAlpha(tr.color, playing ? 0.32 : 0.16));
      glow.addColorStop(1, 'rgba(0,0,0,0)');

      const pg2 = g.createLinearGradient(ix, 0, ix + iw, 0);
      pg2.addColorStop(0, tr.color); pg2.addColorStop(1, tr.color2);

      const sg = g.createLinearGradient(0, 336, 0, 270);
      sg.addColorStop(0, tr.color2); sg.addColorStop(1, tr.color);

      const cassLabel = g.createLinearGradient(cx, 0, cx + cw, 0);
      cassLabel.addColorStop(0, tr.color); cassLabel.addColorStop(1, tr.color2);

      this._radioGrads = { bg, glow, pg2, sg, cassLabel };
      return this._radioGrads;
    }

    drawRadioScreen(nowSec, dt, tapeState, htmlAudio, audio) {
      const g = this.radioCtx, W = this.RADIO_W, H = this.RADIO_H;
      const tr = tapeState.tracks[tapeState.trackIndex];
      if (!tr) return;
      const st = tapeState.animState;
      const grads = this._ensureRadioGradients(tr, tapeState.playing);

      g.fillStyle = grads.bg; g.fillRect(0, 0, W, H);
      g.fillStyle = grads.glow; g.fillRect(0, 0, W, H);

      // Top bar
      g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(0, 0, W, 48);
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      g.fillStyle = '#f1f5f9'; g.font = '900 21px "Segoe UI", sans-serif';
      g.fillText('EGEA MEDYA', 20, 32);
      g.fillStyle = tr.color; g.font = 'bold 18px "Segoe UI", sans-serif';
      g.fillText(`●  PARÇA ${tapeState.trackIndex + 1}/${tapeState.tracks.length}`, 158, 31);
      g.textAlign = 'right'; g.fillStyle = '#e2e8f0'; g.font = 'bold 22px "Segoe UI", sans-serif';
      g.fillText(this._getClockText(nowSec), W - 20, 32);
      g.fillStyle = '#94a3b8'; g.font = 'bold 15px "Segoe UI", sans-serif';
      g.fillText('🔊 ' + Math.round(audio.tapeVol * 100), W - 100, 31);

      this._drawCassetteArt(g, tr, tapeState, htmlAudio, grads.cassLabel);

      const ix = 342, iw = W - ix - 22;
      let status = '■ KASET YOK', stColor = '#64748b';
      if (st === 'inserting') { status = '⏩ KASET YÜKLENİYOR'; stColor = '#facc15'; }
      else if (st === 'spindown' || st === 'ejecting') { status = '⏏ KASET ÇIKARILIYOR'; stColor = '#fb923c'; }
      else if (tapeState.inserted && tapeState.playing) { status = '▶ ÇALIYOR'; stColor = '#34d399'; }
      else if (tapeState.inserted) { status = '❚❚ DURAKLATILDI'; stColor = '#fbbf24'; }
      g.textAlign = 'left';
      g.fillStyle = stColor; g.font = 'bold 17px "Segoe UI", sans-serif';
      g.fillText(status, ix, 86);

      g.save();
      g.beginPath(); g.rect(ix, 96, iw, 56); g.clip();
      g.fillStyle = '#ffffff'; g.font = '900 44px "Segoe UI", sans-serif';
      const tw = g.measureText(tr.title).width;
      let tx = ix;
      if (tw > iw) {
        const span = tw + 80;
        tx = ix - ((nowSec * 60) % span);
        g.fillText(tr.title, tx + span, 140);
      }
      g.fillText(tr.title, tx, 140);
      g.restore();

      g.fillStyle = '#cbd5e1'; g.font = 'bold 24px "Segoe UI", sans-serif';
      g.fillText(tr.artist, ix, 178);
      g.fillStyle = tr.color; g.font = 'bold 17px "Segoe UI", sans-serif';
      g.fillText(tr.sub, ix, 204);

      let cur = 0, dur = 0;
      if (tr.type === 'mp3' && tapeState.loadedUrl === tr.url) {
        cur = htmlAudio.currentTime || 0;
        dur = isFinite(htmlAudio.duration) ? htmlAudio.duration : 0;
      } else if (tr.type === 'mp3') {
        cur = tr.pos || 0;
      } else {
        cur = tapeState.beatStep * 0.121;
      }
      g.fillStyle = 'rgba(255,255,255,0.12)'; roundRectPath(g, ix, 224, iw, 8, 4); g.fill();
      const pr = dur > 0 ? Math.min(1, cur / dur) : (tr.type === 'synth' ? ((tapeState.beatStep % 512) / 512) : 0);
      g.fillStyle = grads.pg2; roundRectPath(g, ix, 224, Math.max(8, iw * pr), 8, 4); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(ix + iw * pr, 228, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#94a3b8'; g.font = 'bold 15px monospace';
      g.fillText(M.fmtTime(cur), ix, 254);
      g.textAlign = 'right';
      g.fillText(dur > 0 ? M.fmtTime(dur) : '∞', ix + iw, 254);
      g.textAlign = 'left';

      // Spectrum analyzer (cached per-track gradient — zero allocations!)
      const spec = (tapeState.playing && audio.ready) ? audio.getSpectrum() : null;
      const nb = this.specLevels.length, bw = iw / nb;
      g.fillStyle = grads.sg;
      for (let i = 0; i < nb; i++) {
        const v = spec ? spec[Math.min(spec.length - 1, 1 + Math.floor(i * 1.9))] / 255 : 0;
        this.specLevels[i] = Math.max(v, this.specLevels[i] - dt * 1.8);
        const bh = 4 + this.specLevels[i] * 66;
        const by = 336 - bh;
        roundRectPath(g, ix + i * bw + 2, by, bw - 4, bh, 3); g.fill();
      }

      // Bottom touch buttons
      for (let i = 0; i < this.RADIO_BTNS.length; i++) {
        const b = this.RADIO_BTNS[i];
        const flash = tapeState.btnFlash[b.id] || 0;
        const hov = tapeState.hover === b.id;
        g.fillStyle = flash > 0 ? M.hexAlpha(tr.color, 0.75) : (hov ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.07)');
        roundRectPath(g, b.x, b.y, b.w, b.h, 14); g.fill();
        g.strokeStyle = hov ? M.hexAlpha(tr.color, 0.9) : 'rgba(255,255,255,0.12)'; g.lineWidth = 2; g.stroke();
        this._drawRadioIcon(g, b.id, b.x + b.w / 2, b.y + b.h / 2, tapeState.playing);
      }

      if (tapeState.volShow > 0) {
        const a = Math.min(1, tapeState.volShow * 2);
        g.globalAlpha = a;
        g.fillStyle = 'rgba(2,6,23,0.88)'; roundRectPath(g, W / 2 - 170, 150, 340, 74, 18); g.fill();
        g.strokeStyle = M.hexAlpha(tr.color, 0.8); g.lineWidth = 2; g.stroke();
        g.fillStyle = '#fff'; g.font = 'bold 20px "Segoe UI", sans-serif'; g.textAlign = 'center';
        g.fillText('TEYP SESİ  ' + Math.round(audio.tapeVol * 100), W / 2, 180);
        g.fillStyle = 'rgba(255,255,255,0.15)'; roundRectPath(g, W / 2 - 140, 196, 280, 10, 5); g.fill();
        g.fillStyle = tr.color; roundRectPath(g, W / 2 - 140, 196, Math.max(10, 280 * audio.tapeVol), 10, 5); g.fill();
        g.globalAlpha = 1;
        g.textAlign = 'left';
      }
      this.radioTex.needsUpdate = true;
    }

    _drawRadioIcon(g, id, cx, cy, playing) {
      g.fillStyle = '#f8fafc';
      g.strokeStyle = '#f8fafc';
      g.lineWidth = 5; g.lineCap = 'round';
      g.beginPath();
      if (id === 'eject') {
        g.moveTo(cx - 16, cy + 2); g.lineTo(cx, cy - 16); g.lineTo(cx + 16, cy + 2); g.closePath(); g.fill();
        g.fillRect(cx - 16, cy + 8, 32, 6);
      } else if (id === 'prev' || id === 'next') {
        const d = id === 'next' ? 1 : -1;
        for (let oi = 0; oi < 2; oi++) {
          const o = oi === 0 ? -9 : 7;
          g.beginPath();
          g.moveTo(cx + o * d - 8 * d, cy - 12); g.lineTo(cx + o * d + 8 * d, cy); g.lineTo(cx + o * d - 8 * d, cy + 12);
          g.closePath(); g.fill();
        }
        g.fillRect(id === 'next' ? cx + 16 : cx - 20, cy - 12, 4, 24);
      } else if (id === 'play') {
        if (playing) { g.fillRect(cx - 12, cy - 14, 8, 28); g.fillRect(cx + 4, cy - 14, 8, 28); }
        else { g.moveTo(cx - 10, cy - 15); g.lineTo(cx + 14, cy); g.lineTo(cx - 10, cy + 15); g.closePath(); g.fill(); }
      } else if (id === 'voldown' || id === 'volup') {
        g.moveTo(cx - 22, cy - 6); g.lineTo(cx - 14, cy - 6); g.lineTo(cx - 4, cy - 14); g.lineTo(cx - 4, cy + 14);
        g.lineTo(cx - 14, cy + 6); g.lineTo(cx - 22, cy + 6); g.closePath(); g.fill();
        g.beginPath(); g.moveTo(cx + 5, cy); g.lineTo(cx + 21, cy); g.stroke();
        if (id === 'volup') { g.beginPath(); g.moveTo(cx + 13, cy - 8); g.lineTo(cx + 13, cy + 8); g.stroke(); }
      }
    }

    _drawCassetteArt(g, tr, tapeState, htmlAudio, cassLabelGrad) {
      const A = this.RADIO_CASS_AREA;
      const st = tapeState.animState;
      if (!tapeState.inserted && st === 'idle') {
        g.save();
        g.setLineDash([10, 8]); g.strokeStyle = 'rgba(148,163,184,0.55)'; g.lineWidth = 3;
        roundRectPath(g, A.x + 10, A.y + 40, A.w - 20, 170, 18); g.stroke();
        g.restore();
        g.fillStyle = '#cbd5e1'; g.font = '900 28px "Segoe UI", sans-serif'; g.textAlign = 'center';
        g.fillText('KASET YOK', A.x + A.w / 2, A.y + 118);
        g.fillStyle = M.hexAlpha(tr.color, 0.95); g.font = 'bold 18px "Segoe UI", sans-serif';
        g.fillText('⏏ dokun ya da T tuşu', A.x + A.w / 2, A.y + 150);
        g.fillStyle = '#64748b'; g.font = '16px "Segoe UI", sans-serif';
        g.fillText('Hazır kaset: ' + tr.title, A.x + A.w / 2, A.y + 178);
        return;
      }
      let slide = 0;
      if (st === 'inserting') slide = (1 - Math.min(1, tapeState.animProg / 0.85)) * 230;
      else if (st === 'ejecting') slide = Math.min(1, tapeState.animProg) * 230;
      const x = A.x + 6, y = A.y + 34 + slide, w = A.w - 12, h = 182;
      g.save();
      g.beginPath(); g.rect(A.x - 4, A.y, A.w + 8, A.h - 20); g.clip();
      g.fillStyle = '#1d2431'; roundRectPath(g, x, y, w, h, 16); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 2; g.stroke();
      g.fillStyle = cassLabelGrad || tr.color; roundRectPath(g, x + 12, y + 10, w - 24, 112, 10); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(x + 12, y + 18, w - 24, 26);
      g.fillStyle = '#111827'; g.font = '900 17px "Segoe UI", sans-serif'; g.textAlign = 'left';
      g.fillText((tr.artist + ' - ' + tr.title).slice(0, 26), x + 20, y + 37);
      const wx = x + 50, wy = y + 56, ww = w - 100, wh = 56;
      g.fillStyle = 'rgba(5,7,12,0.82)'; roundRectPath(g, wx, wy, ww, wh, 26); g.fill();
      let prog = 0.5;
      if (tr.type === 'mp3' && tapeState.loadedUrl === tr.url && isFinite(htmlAudio.duration) && htmlAudio.duration > 0) {
        prog = htmlAudio.currentTime / htmlAudio.duration;
      } else if (tr.type === 'synth') {
        prog = ((tapeState.beatStep % 512) / 512);
      }
      const rMin = 13, rMax = 25;
      const r0x = x + w * 0.33, r0r = rMin + (rMax - rMin) * (1 - prog);
      const r1x = x + w * 0.67, r1r = rMin + (rMax - rMin) * prog;
      const cy = wy + wh / 2;
      g.fillStyle = '#4a2f1b';
      g.beginPath(); g.moveTo(r0x, cy + r0r); g.lineTo(r1x, cy + r1r); g.lineTo(r1x, cy + r1r - 2); g.lineTo(r0x, cy + r0r - 2); g.fill();
      for (let ri = 0; ri < 2; ri++) {
        const rcx = ri === 0 ? r0x : r1x;
        const rr = ri === 0 ? r0r : r1r;
        g.fillStyle = '#3b2416'; g.beginPath(); g.arc(rcx, cy, Math.min(rr, wh / 2 - 2), 0, Math.PI * 2); g.fill();
        g.fillStyle = '#f1f5f9'; g.beginPath(); g.arc(rcx, cy, 11, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#111827';
        for (let k = 0; k < 6; k++) {
          const a = tapeState.reelAngle + k * Math.PI / 3;
          g.beginPath(); g.arc(rcx + Math.cos(a) * 7, cy + Math.sin(a) * 7, 2.2, 0, Math.PI * 2); g.fill();
        }
        g.beginPath(); g.arc(rcx, cy, 3, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = '#e2e8f0'; g.font = 'bold 15px "Segoe UI", sans-serif'; g.textAlign = 'center';
      g.fillText(tr.sub, x + w / 2, y + 146);
      g.fillStyle = '#64748b'; g.font = 'bold 12px monospace';
      g.fillText('SIDE A  •  TYPE II  •  DOLBY B', x + w / 2, y + 168);
      g.restore();
    }

    // Pre-render static Fiat Egea twin-dial chrome bezels, ticks & numbers once (cuts per-refresh 2D draw cost!)
    _buildClusterStaticBg() {
      const c = document.createElement('canvas');
      c.width = 1024; c.height = 384;
      const g = c.getContext('2d');
      const W = 1024, H = 384;

      const bg = g.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#0a0e18'); bg.addColorStop(1, '#020408');
      g.fillStyle = bg; g.fillRect(0, 0, W, H);

      const A0 = Math.PI * 0.75, A1 = Math.PI * 2.25;
      const drawStaticDial = (cx, cy, r, ticks, labels, redFrom, unit) => {
        // Deep dial dish
        const dish = g.createRadialGradient(cx, cy, 18, cx, cy, r + 14);
        dish.addColorStop(0, '#0c1220');
        dish.addColorStop(0.84, '#050810');
        dish.addColorStop(1, '#1e293b');
        g.fillStyle = dish;
        g.beginPath(); g.arc(cx, cy, r + 14, 0, Math.PI * 2); g.fill();

        // Satin-chrome outer Fiat Egea gauge bezel ring
        const bezel = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
        bezel.addColorStop(0, '#e2e8f0');
        bezel.addColorStop(0.5, '#64748b');
        bezel.addColorStop(1, '#cbd5e1');
        g.strokeStyle = bezel;
        g.lineWidth = 7;
        g.beginPath(); g.arc(cx, cy, r + 12, 0, Math.PI * 2); g.stroke();

        // Base arc track + redline band
        g.lineCap = 'round';
        g.strokeStyle = 'rgba(148,163,184,0.16)'; g.lineWidth = 12;
        g.beginPath(); g.arc(cx, cy, r - 6, A0, A1); g.stroke();
        if (redFrom !== null) {
          g.strokeStyle = 'rgba(239,68,68,0.48)';
          g.beginPath(); g.arc(cx, cy, r - 6, A0 + (A1 - A0) * redFrom, A1); g.stroke();
        }

        // Crisp Egea analog ticks & numerals
        g.lineCap = 'butt';
        for (let i = 0; i <= ticks; i++) {
          const a = A0 + (A1 - A0) * (i / ticks);
          const major = labels && i % 2 === 0;
          const ri = r - (major ? 36 : 26), ro = r - 14;
          const isRed = redFrom !== null && i / ticks >= redFrom;
          g.strokeStyle = isRed ? '#ef4444' : (major ? '#f8fafc' : '#64748b');
          g.lineWidth = major ? 4 : 2;
          g.beginPath();
          g.moveTo(cx + Math.cos(a) * ri, cy + Math.sin(a) * ri);
          g.lineTo(cx + Math.cos(a) * ro, cy + Math.sin(a) * ro);
          g.stroke();
          if (major) {
            const lr = r - 56;
            g.fillStyle = isRed ? '#f87171' : '#f1f5f9';
            g.font = 'bold 23px "Segoe UI", sans-serif';
            g.textAlign = 'center'; g.textBaseline = 'middle';
            g.fillText(labels[i / 2], cx + Math.cos(a) * lr, cy + Math.sin(a) * lr);
          }
        }
        g.fillStyle = '#94a3b8'; g.font = 'bold 16px "Segoe UI", sans-serif'; g.textAlign = 'center';
        g.fillText(unit, cx, cy + 68);
      };

      drawStaticDial(176, 196, 148, 14, ['0', '1', '2', '3', '4', '5', '6', '7'], 6 / 7, 'x1000 RPM');
      drawStaticDial(848, 196, 148, 14, ['0', '40', '80', '120', '160', '200', '240', '280'], null, 'KM/H');

      this._clusterStaticCanvas = c;
    }

    updateCluster(nowSec, car, weatherMode, manualMode, acLevel, tapeState) {
      const g = this.clusterCtx;
      const night = weatherMode === 'night' || weatherMode === 'storm' || !!(car && car.highwayNightActive);

      // Blit cached twin-dial Egea background in 1 single drawImage call
      g.drawImage(this._clusterStaticCanvas, 0, 0);

      const A0 = Math.PI * 0.75, A1 = Math.PI * 2.25;
      const rpm = car.rpm, spd = Math.abs(car.speed);

      const drawDynamicNeedle = (cx, cy, r, ratio, col, sub) => {
        const clamped = Math.max(0.002, Math.min(1, ratio));
        const aEnd = A0 + (A1 - A0) * clamped;
        g.lineCap = 'round';
        g.strokeStyle = col; g.lineWidth = 10;
        g.beginPath(); g.arc(cx, cy, r - 6, A0, aEnd); g.stroke();

        // Analog cluster needle: Standard crisp white vs Upgraded Sport Racing Red
        const x1 = cx + Math.cos(aEnd) * 20, y1 = cy + Math.sin(aEnd) * 20;
        const x2 = cx + Math.cos(aEnd) * (r - 12), y2 = cy + Math.sin(aEnd) * (r - 12);
        if (this._sportNeedles) {
          g.strokeStyle = 'rgba(255, 36, 36, 0.38)'; g.lineWidth = 10;
          g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
          g.strokeStyle = '#ff2222'; g.lineWidth = 5.5;
          g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
        } else {
          g.strokeStyle = '#f1f5f9'; g.lineWidth = 4.5;
          g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
        }

        // Metallic needle center cap
        g.fillStyle = '#182032'; g.beginPath(); g.arc(cx, cy, 24, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#cbd5e1'; g.lineWidth = 2.5; g.stroke();
        if (sub) {
          g.fillStyle = '#f8fafc'; g.font = '900 28px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(sub, cx, cy + 104);
        }
      };

      drawDynamicNeedle(176, 196, 148, rpm / 7000, rpm > 6000 ? '#ef4444' : '#38bdf8', (rpm / 1000).toFixed(1));
      drawDynamicNeedle(848, 196, 148, spd / 280, car.nitroActive ? '#22d3ee' : (spd > 170 ? '#f43f5e' : '#38bdf8'), null);

      // Central Rectangular Fiat Egea Trip-Computer TFT Screen
      const px = 358, py = 26, pw = 308, ph = 332;
      g.fillStyle = 'rgba(10,16,28,0.94)'; roundRectPath(g, px, py, pw, ph, 14); g.fill();
      g.strokeStyle = car.nitroActive ? '#38bdf8' : 'rgba(148,163,184,0.42)'; g.lineWidth = car.nitroActive ? 3 : 2.5; g.stroke();

      if (rpm > 6200 && Math.floor(nowSec * 10) % 2 === 0) {
        g.fillStyle = 'rgba(239,68,68,0.9)'; roundRectPath(g, px + 70, py + 6, pw - 140, 8, 4); g.fill();
      }
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      g.fillStyle = '#cbd5e1'; g.font = 'bold 20px "Segoe UI", sans-serif';
      g.fillText(this._getClockText(nowSec), px + 22, py + 42);
      const outT = weatherMode === 'snow' ? '-3°C ❄' : weatherMode === 'storm' ? '9°C' : weatherMode === 'night' ? '14°C' : '24°C';
      g.textAlign = 'right'; g.fillText(outT, px + pw - 22, py + 42);

      g.textAlign = 'center';
      g.fillStyle = car.nitroActive ? '#22d3ee' : '#38bdf8'; g.font = 'bold 15px "Segoe UI", sans-serif';
      g.fillText(car.nitroActive ? '⚡ NITRO BOOST' : (this._carDef ? this._carDef.clusterName : 'FIAT EGEA'), px + pw / 2, py + 42);

      g.fillStyle = car.nitroActive ? '#67e8f9' : '#ffffff'; g.font = '200 112px "Segoe UI", sans-serif';
      g.fillText(String(Math.round(spd)), px + pw / 2, py + 158);
      g.fillStyle = '#94a3b8'; g.font = 'bold 18px "Segoe UI", sans-serif';
      g.fillText('km/h', px + pw / 2, py + 184);

      const gearTxt = car.gear === -1 ? 'R' : String(car.gear);
      const gx = px + pw / 2 - 42, gy = py + 200;
      g.fillStyle = car.gear === -1 ? 'rgba(250,204,21,0.16)' : 'rgba(74,222,128,0.12)';
      roundRectPath(g, gx, gy, 84, 62, 14); g.fill();
      g.strokeStyle = car.gear === -1 ? '#facc15' : '#4ade80'; g.lineWidth = 2; g.stroke();
      g.fillStyle = car.gear === -1 ? '#facc15' : '#4ade80';
      g.font = '900 44px "Segoe UI", sans-serif';
      g.fillText(gearTxt, px + pw / 2 + (manualMode ? 8 : 0), gy + 48);
      g.font = 'bold 14px "Segoe UI", sans-serif';
      if (manualMode) { g.textAlign = 'left'; g.fillText('M', gx + 10, gy + 22); g.textAlign = 'center'; }
      g.fillStyle = '#94a3b8'; g.font = 'bold 13px "Segoe UI", sans-serif';
      g.fillText(manualMode ? 'MANUEL' : 'OTOMATİK', px + pw / 2, gy + 82);

      g.font = 'bold 14px "Segoe UI", sans-serif';
      if (car.highBeam > 0.08) {
        g.fillStyle = '#38bdf8';
        g.textAlign = 'left';
        g.fillText('≡D UZUN FAR', px + 22, gy + 38);
      } else {
        g.fillStyle = '#64748b';
        g.textAlign = 'left';
        g.fillText(this._carDef ? this._carDef.clusterSub : 'EGEA 1.6', px + 22, gy + 38);
      }
      g.fillStyle = acLevel > 0 ? '#7dd3fc' : '#475569';
      g.textAlign = 'right'; g.fillText(acLevel > 0 ? '❄ A/C ' + acLevel : 'A/C OFF', px + pw - 22, gy + 38);
      if (night) { g.fillStyle = '#4ade80'; g.textAlign = 'left'; g.fillText('◐ FAR', px + 22, gy + 60); }

      const tr = tapeState.tracks[tapeState.trackIndex];
      g.textAlign = 'center'; g.font = 'bold 15px "Segoe UI", sans-serif';
      if (tapeState.inserted && tapeState.playing && tr) {
        g.fillStyle = tr.color;
        g.fillText(('♪ ' + tr.artist + ' – ' + tr.title).slice(0, 34), px + pw / 2, py + ph - 18);
      } else {
        g.fillStyle = '#64748b';
        g.fillText('ODO ' + Math.floor(car.odo).toLocaleString('tr-TR') + ' km • TRIP ' + car.trip.toFixed(1), px + pw / 2, py + ph - 18);
      }

      const miniBar = (x, y, w, ratio, col, label) => {
        g.fillStyle = 'rgba(148,163,184,0.18)'; roundRectPath(g, x, y, w, 8, 4); g.fill();
        g.fillStyle = col; roundRectPath(g, x, y, Math.max(8, w * M.clamp(ratio, 0, 1)), 8, 4); g.fill();
        g.fillStyle = '#94a3b8'; g.font = 'bold 13px "Segoe UI", sans-serif'; g.textAlign = 'left';
        g.fillText(label, x, y - 6);
      };
      miniBar(108, 356, 140, car.nitro / CFG.NITRO_MAX, car.nitroActive ? '#22d3ee' : '#38bdf8', '⚡ NITRO');
      miniBar(776, 356, 140, 0.35 + Math.min(0.45, car.rpm / 16000), car.rpm > 6100 ? '#f87171' : '#38bdf8', '🌡 HARARET');

      this.clusterTex.needsUpdate = true;
    }

    updateMirror(carX, weatherMode, trafficPool, policeState) {
      if (!this.cockpitRoot.visible) return; // Skip GPU upload in chase cam
      const m = this.mirrorCtx;
      const W = 256, H = 96;
      const horizonY = 42;

      m.save();
      m.beginPath();
      m.rect(0, 0, W, H);
      m.clip();

      // Sky & horizon backdrop
      m.fillStyle = weatherMode === 'night' ? '#070c1a' : weatherMode === 'storm' ? '#334155' : weatherMode === 'snow' ? '#cbd5e1' : '#60a5fa';
      m.fillRect(0, 0, W, horizonY);

      // Subtle distant skyline silhouette along horizon
      m.fillStyle = weatherMode === 'night' ? '#0f172a' : '#475569';
      m.fillRect(0, horizonY - 8, 52, 8);
      m.fillRect(198, horizonY - 10, 58, 10);

      // Rear asphalt road with centered perspective & side curbs
      m.fillStyle = '#252b37';
      m.fillRect(0, horizonY, W, H - horizonY);

      const vanishX = 128 - M.clamp(carX, -6.5, 6.5) * 4.5;
      // Road edge curb lines
      m.strokeStyle = 'rgba(226, 232, 240, 0.55)';
      m.lineWidth = 2;
      m.beginPath();
      m.moveTo(vanishX - 38, horizonY); m.lineTo(14, H);
      m.moveTo(vanishX + 38, horizonY); m.lineTo(W - 14, H);
      m.stroke();

      // Yellow center road divider
      m.strokeStyle = '#facc15';
      m.lineWidth = 2;
      m.beginPath();
      m.moveTo(vanishX, horizonY);
      m.lineTo(128 - carX * 7, H);
      m.stroke();

      // Trailing traffic cars cleanly clipped inside mirror bounds
      for (let i = 0; i < trafficPool.length; i++) {
        const tc = trafficPool[i];
        if (!tc.active) continue;
        if (tc.z > 2 && tc.z < 58) {
          const s = Math.max(0.22, 1 - tc.z / 58);
          const mx = 128 + (tc.x - carX) * 13 * s;
          const my = horizonY + 4 + s * 34;
          const isHeavy = tc.type.id === 'truck' || tc.type.id === 'long_tir';
          const cw = (isHeavy ? 28 : 22) * s;
          const ch = (isHeavy ? 16 : 11) * s;
          m.fillStyle = isHeavy ? '#f59e0b' : '#e2e8f0';
          m.fillRect(mx - cw * 0.5, my - ch * 0.5, cw, ch);
          // Subtle headlight dots facing us
          m.fillStyle = '#fef9c3';
          m.fillRect(mx - cw * 0.42, my, Math.max(2, cw * 0.16), Math.max(1.5, ch * 0.25));
          m.fillRect(mx + cw * 0.26, my, Math.max(2, cw * 0.16), Math.max(1.5, ch * 0.25));
        }
      }

      // Trailing Police Cruiser with Flashing Red/Blue Çakar Reflection in Rearview Mirror!
      if (policeState && policeState.active) {
        const s = Math.max(0.32, Math.min(1.0, 1 - (policeState.z - 4) / 36));
        const mx = 128 + (policeState.x - carX) * 14 * s;
        const my = horizonY + 8 + s * 36;
        const cw = 28 * s;
        const ch = 14 * s;
        // Ambient red/blue light wash across the mirror glass
        m.fillStyle = policeState.strobeRed ? 'rgba(239, 68, 68, 0.22)' : 'rgba(59, 130, 246, 0.22)';
        m.fillRect(0, 0, W, H);
        // Police car silhouette (white body + blue stripe)
        m.fillStyle = '#f8fafc';
        m.fillRect(mx - cw * 0.5, my - ch * 0.5, cw, ch);
        m.fillStyle = '#1d4ed8';
        m.fillRect(mx - cw * 0.5, my - ch * 0.08, cw, ch * 0.28);
        // Bright headlights
        m.fillStyle = '#fef9c3';
        m.fillRect(mx - cw * 0.44, my + ch * 0.15, Math.max(3, cw * 0.18), Math.max(2, ch * 0.22));
        m.fillRect(mx + cw * 0.26, my + ch * 0.15, Math.max(3, cw * 0.18), Math.max(2, ch * 0.22));
        // Flashing rooftop red & blue çakar beacons
        const rRad = (policeState.strobeRed ? 16 : 6) * s;
        const bRad = (policeState.strobeRed ? 6 : 16) * s;
        m.fillStyle = policeState.strobeRed ? 'rgba(255, 36, 36, 0.95)' : 'rgba(127, 29, 29, 0.5)';
        m.beginPath(); m.arc(mx - cw * 0.24, my - ch * 0.62, rRad * 0.55, 0, Math.PI * 2); m.fill();
        m.fillStyle = policeState.strobeRed ? 'rgba(30, 58, 138, 0.5)' : 'rgba(56, 189, 248, 0.98)';
        m.beginPath(); m.arc(mx + cw * 0.24, my - ch * 0.62, bRad * 0.55, 0, Math.PI * 2); m.fill();
      }

      // Crisp inner subtle glass bezel shading
      m.strokeStyle = 'rgba(15, 23, 42, 0.55)';
      m.lineWidth = 3;
      m.strokeRect(1.5, 1.5, W - 3, H - 3);
      m.restore();

      this.mirrorTex.needsUpdate = true;
    }

    // ==================== PER-FRAME ZERO-GC ANIMATION UPDATE ====================
    updateAnimations(dt, nowSec, state) {
      const { car, keys, weatherMode, shiftAnim, tesbihPhys, acState, gfState, rageState, hornState, tapeState, smokeState, drinkState, complimentState, audio, lookYaw = 0 } = state;

      this.root.position.set(car.x, 0, 0);

      // 3D High-Beam Selektör Cones & Headlight Flare (scaled by Şimşek LED / Zenon upgrade tier)
      const hb = car.highBeam || 0;
      const hbGlow = this._highBeamGlowMult || 1.0;
      this.highBeamMat.opacity = Math.min(0.62, hb * 0.34 * hbGlow);
      this.highBeamFlareMat.opacity = Math.min(1.0, hb * 0.92 * Math.min(1.25, hbGlow));

      // Exterior Chase-Cam animations (body roll/tilt, pitch, brake lights, turn signals, wheels, nitro flames)
      if (this.exteriorRoot.visible) {
        const speedNorm = M.clamp(Math.abs(car.speed) / 140, 0, 1);
        const targetRoll = -car.steer * (0.075 + speedNorm * 0.045);
        const targetPitch = M.clamp(car.accelForce * 0.00065, -0.045, 0.045) + (car.nitroActive ? 0.025 : 0);
        this._extRoll = M.expDamp(this._extRoll, targetRoll, 11, dt);
        this._extPitch = M.expDamp(this._extPitch, targetPitch, 9, dt);

        this.extBodyTilt.rotation.z = this._extRoll;
        this.extBodyTilt.rotation.x = this._extPitch;
        this.extBodyTilt.position.y = Math.sin(nowSec * 36) * Math.min(0.008, Math.abs(car.speed) * 0.00005);

        // Spin wheels & turn front wheels (uses exact 0.324m tire radius for GLB Fiat Tipo Sedan)
        const wheelRad = this.extGlbReady ? 0.324 : 0.35;
        this._wheelSpin -= (car.speed / 3.6) * dt / wheelRad;
        for (let i = 0; i < this.extWheels.length; i++) {
          this.extWheels[i].rotation.x = this._wheelSpin;
        }
        const frontAngle = -car.steer * 0.32;
        for (let i = 0; i < this.extFrontWheelPivots.length; i++) {
          this.extFrontWheelPivots[i].rotation.y = frontAngle;
        }

        // Dynamic brake lights (procedural fallback + real GLB LED taillights)
        const braking = keys.s && car.speed > 2;
        this.extTailMat.color.setHex(braking ? 0xff4545 : 0xdc1e1e);
        this.extCenterBrakeMat.color.setHex(braking ? 0xff3b3b : 0x2a0808);
        if (this.extGlbTailMats && this.extGlbTailMats.length) {
          const tailInt = braking ? 2.4 : 0.65;
          for (let i = 0; i < this.extGlbTailMats.length; i++) {
            this.extGlbTailMats[i].emissiveIntensity = tailInt;
          }
        }

        // Turn signals on firm steering & Dörtlü Flaşör (hazard)
        const blink = Math.floor(nowSec * 6.5) % 2 === 0;
        const hazardOn = !!(car.hazardActive) && blink;
        const leftSig = (car.steer < -0.35 && blink) || hazardOn;
        const rightSig = (car.steer > 0.35 && blink) || hazardOn;
        this.extSigLeftMat.color.setHex(leftSig ? 0xffa500 : 0x451a03);
        this.extSigRightMat.color.setHex(rightSig ? 0xffa500 : 0x451a03);
        if (this.extGlbReady && this.extSigLeftMesh && this.extSigRightMesh) {
          this.extSigLeftMesh.visible = leftSig;
          this.extSigRightMesh.visible = rightSig;
        }

        // Nitro flames & Pop-Bang exhaust backfire bursts
        if (this.popBangFlameTimer > 0) this.popBangFlameTimer = Math.max(0, this.popBangFlameTimer - dt);
        const isPopFlame = !car.nitroActive && this.popBangFlameTimer > 0 && (Math.floor(nowSec * 36) % 2 === 0);
        const showFlame = car.nitroActive || isPopFlame;
        for (let i = 0; i < this.nitroFlames.length; i++) {
          const fg = this.nitroFlames[i];
          fg.visible = showFlame;
          if (showFlame) {
            const flicker = 0.78 + Math.random() * 0.52;
            if (car.nitroActive) {
              this.flameOuterMat.color.setHex(0x38bdf8);
              this.flameInnerMat.color.setHex(0xf0f9ff);
              fg.scale.set(1.0 + Math.random() * 0.2, 1.0 + Math.random() * 0.2, flicker * 1.35);
            } else {
              this.flameOuterMat.color.setHex(0xf97316);
              this.flameInnerMat.color.setHex(0xfef08a);
              fg.scale.set(0.95, 0.95, flicker * 0.72);
            }
          }
        }
        // Ambient invulnerability blink
        if (car.invulnTimer > 0) {
          this.extBodyTilt.visible = Math.floor(nowSec * 18) % 2 === 0;
        } else {
          this.extBodyTilt.visible = true;
        }
      }

      // Live Rainbow RGB Cabin Ambient LED & Underglow Neon animation
      if (this._ledRgbMode && this.ambientLedMat) {
        this.ambientLedMat.color.setHSL((nowSec * 0.22) % 1, 0.95, 0.55);
      }
      if (this._underglowActive && this._underglowRgbMode) {
        const h = (nowSec * 0.25) % 1;
        if (this.underglowRoadMat) this.underglowRoadMat.color.setHSL(h, 0.98, 0.56);
        if (this.underglowTubeMat) this.underglowTubeMat.color.setHSL(h, 0.98, 0.62);
      }

      // Cockpit animations (synchronized Egea wipers during storm, snow & 1M+ E-90 night rain!)
      const e90Rain = !!(car && car.highwayRainActive);
      if (weatherMode === 'storm' || weatherMode === 'snow' || e90Rain) {
        const wSpeed = weatherMode === 'storm' ? 4.8 : (e90Rain ? 3.5 : 2.4);
        const wSweep = 0.5 - 0.5 * Math.cos(nowSec * wSpeed);
        const wAng = -1.36 + wSweep * 1.48;
        this.wiperLeft.rotation.z = wAng;
        this.wiperRight.rotation.z = wAng;
      } else {
        this.wiperLeft.rotation.z = M.expDamp(this.wiperLeft.rotation.z, -1.36, 6, dt);
        this.wiperRight.rotation.z = M.expDamp(this.wiperRight.rotation.z, -1.36, 6, dt);
      }

      this.wheelGroup.rotation.z = car.wheelRot;
      this.hornPadGroup.position.z = -hornState.padDepth;
      this.wheelGroup.position.z = -0.250 - hornState.wheelRecoil;

      this.shifterPivot.rotation.z = -shiftAnim.curX * 8.5;
      this.shifterPivot.rotation.x = shiftAnim.curZ * 8.5;
      this.tesbihPivot.rotation.z = tesbihPhys.angle;
      this.tesbihPivot.rotation.x = tesbihPhys.pitch;
      if (this.mirrorOrnamentPivot) {
        this.mirrorOrnamentPivot.rotation.z = tesbihPhys.angle * 0.62;
        this.mirrorOrnamentPivot.rotation.x = tesbihPhys.pitch * 0.52;
      }
      if (this.keychainPivot) {
        this.keychainPivot.rotation.z = tesbihPhys.angle * 0.42;
        this.keychainPivot.rotation.x = tesbihPhys.pitch * 0.35;
      }

      const targetKnob = -0.6 + acState.level * 0.55;
      acState.knobAngle = M.expDamp(acState.knobAngle, targetKnob, 12, dt);
      for (let ki = 0; ki < this.acKnobs.length; ki++) {
        this.acKnobs[ki].rotation.z = -acState.knobAngle * (ki === 0 ? 0.7 : 1);
      }
      if (acState.level > 0) {
        const flowSpd = 0.25 + acState.level * 0.22;
        this.mistMat.opacity = 0.18 + acState.level * 0.14;
        for (let i = 0; i < this.acStreaks.length; i++) {
          const st = this.acStreaks[i];
          st.z += dt * flowSpd;
          if (st.z > 0.34) st.z = 0.02;
          st.mesh.position.set(st.baseX + Math.sin(nowSec * 3 + st.baseY * 40) * 0.006, st.baseY + st.z * 0.06, st.z);
        }
      }

      // Cassette mesh transform (zero-GC!)
      if (tapeState.animState === 'inserting') {
        const p = tapeState.animProg;
        if (p < 0.55) {
          const t = M.easeInOut(p / 0.55);
          this.cassetteMesh.position.lerpVectors(this._vCassHand, this._vCassSlot, t);
          this.cassetteMesh.rotation.set(0.55 * (1 - t), -0.35 * (1 - t), 0.25 * (1 - t));
        } else {
          const t = M.easeInOut((p - 0.55) / 0.45);
          this.cassetteMesh.position.lerpVectors(this._vCassSlot, this._vCassIn, t);
          this.cassetteMesh.rotation.set(0, 0, 0);
        }
        const flapOpen = p < 0.45 ? 0 : p < 0.55 ? (p - 0.45) / 0.1 : p < 0.9 ? 1 : 1 - (p - 0.9) / 0.1;
        this.tapeFlapPivot.rotation.x = 1.35 * Math.max(0, flapOpen);
      } else if (tapeState.animState === 'ejecting') {
        const p = tapeState.animProg;
        if (p < 0.35) {
          const t = 1 - Math.pow(1 - p / 0.35, 3);
          this.cassetteMesh.position.lerpVectors(this._vCassIn, this._vCassSlot, t);
          this.cassetteMesh.rotation.set(0, 0, 0);
          this.tapeFlapPivot.rotation.x = 1.35 * Math.min(1, p / 0.12);
        } else {
          const t = M.easeInOut((p - 0.35) / 0.65);
          this.cassetteMesh.position.lerpVectors(this._vCassSlot, this._vCassHand, t);
          this.cassetteMesh.rotation.set(0.55 * t, -0.35 * t, 0.25 * t);
          this.tapeFlapPivot.rotation.x = 1.35 * Math.max(0, 1 - (p - 0.35) / 0.12);
        }
      } else {
        this.tapeFlapPivot.rotation.x = 0;
      }

      // Deck buttons, volume knob, LED
      for (let i = 0; i < this.deckButtons.length; i++) {
        const b = this.deckButtons[i];
        if (b.userData.pressT > 0) b.userData.pressT = Math.max(0, b.userData.pressT - dt);
        b.position.z = b.userData.baseZ - (b.userData.pressT > 0 ? 0.0035 : 0);
      }
      if (tapeState.animState === 'spindown') this.deckButtons[0].position.z = this.deckButtons[0].userData.baseZ - 0.0035;
      this.volKnob.rotation.z = M.expDamp(this.volKnob.rotation.z, -(audio.tapeVol - 0.5) * 4.2, 14, dt);
      if (tapeState.inserted && tapeState.playing) {
        this.deckLedMat.color.setHex(Math.sin(nowSec * 6) > -0.2 ? 0x22c55e : 0x166534);
      } else if (tapeState.inserted) {
        this.deckLedMat.color.setHex(0xf59e0b);
      } else {
        this.deckLedMat.color.setHex(0x1f2937);
      }

      // Left Hand permanently hanging outside the left window sill (briefly lifts for 'X' cigarette puff or 'Q' rage)
      const alphaL18 = 1 - Math.exp(-18 * dt);
      const alphaL14 = 1 - Math.exp(-14 * dt);
      const isPuffInhale = smokeState && smokeState.timer > 0 && smokeState.phase === 'inhale';
      const isPuffExhale = smokeState && smokeState.timer > 0 && smokeState.phase === 'exhale';

      if (isPuffInhale) {
        // Quick intense drag: bring cigarette swiftly up toward mouth
        this.leftHandGroup.position.lerp(this._vLeftPuffPose, 1 - Math.exp(-22 * dt));
        this.leftHandGroup.rotation.x = M.expDamp(this.leftHandGroup.rotation.x, 0.52, 20, dt);
        this.leftHandGroup.rotation.y = M.expDamp(this.leftHandGroup.rotation.y, -0.78, 20, dt);
        this.leftHandGroup.rotation.z = M.expDamp(this.leftHandGroup.rotation.z, -0.35, 20, dt);
        this.leftHandPivot.rotation.x = M.expDamp(this.leftHandPivot.rotation.x, 0.28, 20, dt);
      } else if (rageState.leanAmount > 0.05) {
        const wave = Math.sin(nowSec * 22);
        this._vHandLeft.set(-0.88 - rageState.leanAmount * 0.24, 1.06 + wave * 0.05, -0.30);
        this.leftHandGroup.position.lerp(this._vHandLeft, alphaL18);
        this.leftHandGroup.rotation.set(-0.35 + wave * 0.28, 0.55, 0.45 + wave * 0.35);
        this.leftHandPivot.rotation.x = wave * 0.32;
      } else {
        // Permanently resting/hanging outside the open left door window edge (NOT on steering wheel!)
        const idleBob = Math.sin(nowSec * 3.4) * 0.007;
        const speedWind = Math.min(0.018, Math.abs(car.speed) * 0.0001);
        this._vHandLeft.set(
          this._vLeftWindowPose.x - speedWind,
          this._vLeftWindowPose.y + idleBob,
          this._vLeftWindowPose.z + speedWind * 0.6
        );
        this.leftHandGroup.position.lerp(this._vHandLeft, alphaL14);
        this.leftHandGroup.rotation.x = M.expDamp(this.leftHandGroup.rotation.x, 0.14, 12, dt);
        this.leftHandGroup.rotation.y = M.expDamp(this.leftHandGroup.rotation.y, 0.44, 12, dt);
        this.leftHandGroup.rotation.z = M.expDamp(this.leftHandGroup.rotation.z, 0.36, 12, dt);
        this.leftHandPivot.rotation.x = M.expDamp(this.leftHandPivot.rotation.x, 0.10, 12, dt);
      }

      // Cigarette intense ember glow + abundant visible 3D smoke plumes
      // Skip updating & cull left-window smoke sprites when driver looks sharply right at passenger (off-screen!)
      const showCigSmoke = this.cockpitRoot.visible && (lookYaw > -0.60 || isPuffInhale || isPuffExhale);
      this.cigSmokeGroup.visible = showCigSmoke;
      if (showCigSmoke) {
        const dragFlare = isPuffInhale ? 1.0 : 0.0;
        const glowPulse = 0.55 + 0.45 * Math.sin(nowSec * 4.2);
        const emberIntensity = Math.min(1, glowPulse * 0.65 + dragFlare * 0.95);
        this.cigEmberMat.color.setRGB(1.0, 0.25 + emberIntensity * 0.55, 0.02 + dragFlare * 0.35);
        this.cigEmberHaloMat.opacity = 0.45 + emberIntensity * 0.52;
        const haloSz = 0.028 + emberIntensity * 0.038;
        this.cigEmberHalo.scale.set(haloSz, haloSz, 1);

        // Local 3-node matrix chain (eliminates full-cockpit updateMatrixWorld + worldToLocal matrix inversion!)
        this.leftHandGroup.updateMatrix();
        this.leftHandPivot.updateMatrix();
        this.cigGroup.updateMatrix();
        this._vSmokeOrigin.set(0, 0, -0.069)
          .applyMatrix4(this.cigGroup.matrix)
          .applyMatrix4(this.leftHandPivot.matrix)
          .applyMatrix4(this.leftHandGroup.matrix);

        const airflowZ = 0.032 + acState.level * 0.025 + Math.min(0.06, Math.abs(car.speed) * 0.00028);
        const puffBoost = isPuffExhale ? 1.75 : (isPuffInhale ? 1.35 : 1.0);
        for (let i = 0; i < this.cigSmokePuffs.length; i++) {
          const p = this.cigSmokePuffs[i];
          p.age += dt * (isPuffExhale ? 1.45 : 1.0);
          if (p.age >= p.maxAge) {
            p.age = 0;
            p.sprite.position.copy(this._vSmokeOrigin);
            p.heavy = isPuffInhale || isPuffExhale;
            p.vx = (Math.random() - 0.5) * 0.028 + (p.heavy ? 0.04 : 0.015);
            p.vy = (0.10 + Math.random() * 0.048) * puffBoost;
            p.vz = airflowZ + (Math.random() - 0.5) * 0.022;
          } else {
            const t = p.age / p.maxAge;
            p.sprite.position.x += (p.vx - car.steer * 0.038 + Math.sin(nowSec * 3.4 + p.seed) * 0.022) * dt;
            p.sprite.position.y += p.vy * dt;
            p.sprite.position.z += p.vz * dt;
            const baseSz = p.heavy ? 0.042 : 0.028;
            const growSz = p.heavy ? 0.24 : 0.165;
            const sz = baseSz + t * growSz;
            p.sprite.scale.set(sz, sz, 1);
            const peakAlpha = p.heavy ? 0.84 : 0.68;
            const alpha = t < 0.14 ? (t / 0.14) * peakAlpha : (1 - (t - 0.14) / 0.86) * peakAlpha;
            p.mat.opacity = Math.max(0, alpha);
          }
        }
      }

      // White Monster sip: can travels cupholder -> mouth -> cupholder, right hand grips it the whole way
      const isDrinking = !!(drinkState && drinkState.active && this.monsterCan);
      let drinkGrip = false;
      if (this.monsterCan) {
        const can = this.monsterCan;
        const H = 0.168;
        if (isDrinking) {
          const p = drinkState.elapsed / drinkState.duration;
          // Phases: 0-.16 reach | .16-.34 lift | .34-.74 drink (gulps) | .74-.90 lower | .90-1 release
          let lift = 0, tilt = 0;
          if (p < 0.16) { lift = 0; tilt = 0; }
          else if (p < 0.34) { const t = M.easeInOut((p - 0.16) / 0.18); lift = t; tilt = 1.55 * t; }
          else if (p < 0.74) {
            const t = (p - 0.34) / 0.40;
            lift = 1;
            tilt = 1.55 + 0.75 * M.easeInOut(Math.min(1, t * 2.5)) + Math.sin(t * Math.PI * 6) * 0.05;
          } else if (p < 0.90) { const t = M.easeInOut((p - 0.74) / 0.16); lift = 1 - t; tilt = 2.3 * (1 - t); }
          drinkGrip = p >= 0.12 && p < 0.93;

          // Can origin is its bottom: keep the rim at the mouth while the can tips toward the driver
          const st = Math.sin(tilt), ct = Math.cos(tilt);
          this._vCanPos.set(
            this._vCanMouth.x,
            this._vCanMouth.y - H * ct,
            this._vCanMouth.z - H * st
          );
          can.position.lerpVectors(this.monsterCanHome, this._vCanPos, lift);
          // Small arc so the can clears the dashboard on the way up
          can.position.y += Math.sin(lift * Math.PI) * 0.06;
          can.rotation.set(tilt, -0.6 * (1 - lift), -0.18 * lift);
        } else {
          can.position.copy(this.monsterCanHome);
          can.rotation.set(0, -0.6, 0);
        }
        // Grip point: right side of the can body, halfway up its (tilted) axis
        const half = H * 0.5;
        this._vCanGrip.set(
          can.position.x + 0.040,
          can.position.y + half * Math.cos(can.rotation.x) - 0.004,
          can.position.z + half * Math.sin(can.rotation.x) + 0.012
        );
      }

      // Right Hand (zero-GC!)
      const handAngle = car.wheelRot - 0.32;
      this._vWheelHand.set(
        -0.02 + Math.cos(handAngle) * 0.156,
        0.905 + Math.sin(handAngle) * 0.156,
        -0.230 - hornState.wheelRecoil
      );

      const isCaressing = !!(complimentState && complimentState.active);

      if (isDrinking) {
        // Reach to the cupholder, then ride along with the can
        this.rightHandGroup.position.lerp(this._vCanGrip, 1 - Math.exp(-(drinkGrip ? 40 : 14) * dt));
        const ct = this.monsterCan.rotation.x;
        this.rightHandGroup.rotation.x = M.expDamp(this.rightHandGroup.rotation.x, ct * 0.9 - 0.15, 22, dt);
        this.rightHandGroup.rotation.y = M.expDamp(this.rightHandGroup.rotation.y, 1.15, 22, dt);
        this.rightHandGroup.rotation.z = M.expDamp(this.rightHandGroup.rotation.z, 0.25, 22, dt);
        this.rightHandPivot.rotation.x = M.expDamp(this.rightHandPivot.rotation.x, 0.35, 22, dt);
      } else if (isCaressing) {
        // Combined Compliment + Leg Caress: right hand glides smoothly over center console to passenger's thigh/knee, strokes gently, and returns (zero-GC!)
        const p = M.clamp(complimentState.elapsed / Math.max(0.01, complimentState.duration), 0, 1);
        let reachBlend = 0;
        let strokePhase = 0;
        if (p < 0.24) {
          reachBlend = M.easeInOut(p / 0.24);
          strokePhase = 0;
        } else if (p < 0.76) {
          reachBlend = 1;
          const st = (p - 0.24) / 0.52;
          // Smooth back-and-forth caress along thigh toward knee and back
          strokePhase = 0.5 - 0.5 * Math.cos(st * Math.PI * 2.0);
        } else {
          reachBlend = 1 - M.easeInOut((p - 0.76) / 0.24);
          strokePhase = 0;
        }
        this._vCaressCur.lerpVectors(this._vCaressStart, this._vCaressEnd, strokePhase);
        // Gentle contour lift while stroking along thigh
        this._vCaressCur.y += Math.sin(strokePhase * Math.PI) * 0.014;
        this._vHandRight.lerpVectors(this._vWheelHand, this._vCaressCur, reachBlend);
        // Clear center console & gear shifter gracefully during reach-out & return transitions
        this._vHandRight.y += Math.sin(reachBlend * Math.PI) * 0.085;
        this.rightHandGroup.position.lerp(this._vHandRight, 1 - Math.exp(-22 * dt));
        this.rightHandGroup.rotation.x = M.expDamp(this.rightHandGroup.rotation.x, -0.24 * reachBlend, 18, dt);
        this.rightHandGroup.rotation.y = M.expDamp(this.rightHandGroup.rotation.y, -0.72 * reachBlend, 18, dt);
        this.rightHandGroup.rotation.z = M.expDamp(this.rightHandGroup.rotation.z, (0.26 + Math.sin(strokePhase * Math.PI) * 0.08) * reachBlend, 18, dt);
        this.rightHandPivot.rotation.x = M.expDamp(this.rightHandPivot.rotation.x, -0.14 * reachBlend, 18, dt);
      } else if (hornState.active || hornState.releaseTimer > 0) {
        this._vSlam.set(-0.018, 0.905, -0.210 - hornState.padDepth - hornState.wheelRecoil);
        if (hornState.active && !hornState.impacted) {
          const wt = Math.min(1, hornState.phase / 0.22);
          const easeW = 1 - Math.pow(1 - wt, 2);
          this.rightHandGroup.position.lerpVectors(this._vWheelHand, this._vWindup, easeW);
          this.rightHandGroup.rotation.set(-0.42 * easeW, 0.18 * easeW, 0.32 * easeW);
          this.rightHandPivot.rotation.x = 0.25 * easeW;
        } else if (hornState.active && hornState.impacted) {
          const vibX = Math.sin(nowSec * 88) * 0.004;
          const vibY = Math.cos(nowSec * 95) * 0.004;
          this._vHandRight.set(this._vSlam.x + vibX, this._vSlam.y + vibY, this._vSlam.z);
          this.rightHandGroup.position.lerp(this._vHandRight, 1 - Math.exp(-42 * dt));
          this.rightHandGroup.rotation.x = M.expDamp(this.rightHandGroup.rotation.x, -1.18, 34, dt);
          this.rightHandGroup.rotation.y = M.expDamp(this.rightHandGroup.rotation.y, 0.10, 34, dt);
          this.rightHandGroup.rotation.z = M.expDamp(this.rightHandGroup.rotation.z, 0.24, 34, dt);
          this.rightHandPivot.rotation.x = M.expDamp(this.rightHandPivot.rotation.x, -0.18, 34, dt);
        } else {
          const rt = 1 - (hornState.releaseTimer / 0.20);
          const bounceLift = Math.sin(rt * Math.PI) * 0.045;
          this._vBack.lerpVectors(this._vSlam, this._vWheelHand, rt);
          this._vBack.y += bounceLift;
          this._vBack.z += bounceLift * 0.9;
          this.rightHandGroup.position.lerp(this._vBack, 1 - Math.exp(-28 * dt));
          this.rightHandGroup.rotation.x = M.expDamp(this.rightHandGroup.rotation.x, 0, 20, dt);
          this.rightHandGroup.rotation.y = M.expDamp(this.rightHandGroup.rotation.y, 0, 20, dt);
          this.rightHandGroup.rotation.z = M.expDamp(this.rightHandGroup.rotation.z, 0, 20, dt);
          this.rightHandPivot.rotation.x = M.expDamp(this.rightHandPivot.rotation.x, 0, 20, dt);
        }
      } else if (gfState.greetTimer > 0) {
        const wave = Math.sin(nowSec * 22);
        this._vHandRight.set(0.24 + wave * 0.045, 1.03, -0.22);
        this.rightHandGroup.position.lerp(this._vHandRight, 1 - Math.exp(-16 * dt));
        this.rightHandGroup.rotation.set(-0.95, -0.35, wave * 0.35);
        this.rightHandPivot.rotation.x = 0;
      } else if (tapeState.animState === 'spindown') {
        this._vHandRight.set(0.515, 0.695, -0.435);
        this.rightHandGroup.position.lerp(this._vHandRight, 1 - Math.exp(-20 * dt));
        this.rightHandGroup.rotation.set(-0.5, -0.25, 0.1);
        this.rightHandPivot.rotation.x = 0.2;
      } else if (tapeState.animState !== 'idle') {
        this._vTemp.copy(this.cassetteMesh.position);
        this._vTemp.z += 0.06;
        this.rightHandGroup.position.lerp(this._vTemp, 1 - Math.exp(-18 * dt));
        this.rightHandGroup.rotation.set(-0.25, -0.20, 0);
        this.rightHandPivot.rotation.x = 0;
      } else if (shiftAnim.timer > 0) {
        this._vHandRight.set(this.SHIFT_X + shiftAnim.curX * 0.9, this.SHIFT_Y + 0.185, this.SHIFT_Z + 0.02 + shiftAnim.curZ * 0.9);
        this.rightHandGroup.position.lerp(this._vHandRight, 1 - Math.exp(-22 * dt));
        this.rightHandGroup.rotation.set(-0.32, -0.15, 0.12);
        this.rightHandPivot.rotation.x = 0;
      } else {
        this.rightHandGroup.position.lerp(this._vWheelHand, 1 - Math.exp(-16 * dt));
        this.rightHandGroup.rotation.x = M.expDamp(this.rightHandGroup.rotation.x, 0, 14, dt);
        this.rightHandGroup.rotation.y = M.expDamp(this.rightHandGroup.rotation.y, 0, 14, dt);
        this.rightHandGroup.rotation.z = M.expDamp(this.rightHandGroup.rotation.z, 0, 14, dt);
        this.rightHandPivot.rotation.x = M.expDamp(this.rightHandPivot.rotation.x, 0, 14, dt);
      }

      // Girlfriend passenger animation (Happy Compliment/Caress vs Greet vs Shock vs Look-at-her vs Idle)
      const isComplimented = (gfState.complimentTimer || 0) > 0;
      const driverLookingAtHer = (lookYaw < -0.52);

      if (this.gfGlbReady && this.gfModelPivot) {
        const steerLean = -M.clamp(car.steer || 0, -1, 1) * 0.055;
        let targetY = Math.sin(nowSec * 0.55) * 0.05;
        let targetX = Math.sin(nowSec * 1.4) * 0.012;
        let targetZ = steerLean + Math.sin(nowSec * 0.65) * 0.014;

        if (isComplimented) {
          targetY = 0.38 + Math.sin(nowSec * 6.5) * 0.045;
          targetX = 0.055 + Math.sin(nowSec * 9.0) * 0.025;
          targetZ = steerLean * 0.5 - 0.065;
        } else if (gfState.greetTimer > 0) {
          targetY = 0.34 + Math.sin(nowSec * 10) * 0.05;
          targetX = 0.045 + Math.sin(nowSec * 14) * 0.032;
          targetZ = steerLean * 0.6 - 0.045;
        } else if (gfState.shockTimer > 0) {
          targetY = 0.24;
          targetX = -0.075;
          targetZ = steerLean * 0.5 + 0.03;
        } else if (driverLookingAtHer) {
          targetY = 0.28 + Math.sin(nowSec * 1.3) * 0.04;
          targetX = 0.018;
          targetZ = steerLean * 0.7 - 0.04;
        }

        const dampRate = (isComplimented || gfState.greetTimer > 0 || gfState.shockTimer > 0) ? 12 : 8;
        this.gfModelPivot.rotation.y = M.expDamp(this.gfModelPivot.rotation.y, targetY, dampRate, dt);
        this.gfModelPivot.rotation.x = M.expDamp(this.gfModelPivot.rotation.x, targetX, dampRate, dt);
        this.gfModelPivot.rotation.z = M.expDamp(this.gfModelPivot.rotation.z, targetZ, dampRate, dt);
      } else if (this.gfHeadGroup && this.gfWaveArm) {
        if (isComplimented) {
          this.gfHeadGroup.rotation.y = M.expDamp(this.gfHeadGroup.rotation.y, 0.92 + Math.sin(nowSec * 5.5) * 0.05, 13, dt);
          this.gfHeadGroup.rotation.z = M.expDamp(this.gfHeadGroup.rotation.z, -0.09 + Math.sin(nowSec * 4.5) * 0.03, 12, dt);
          this.gfWaveArm.rotation.z = M.expDamp(this.gfWaveArm.rotation.z, 0.22, 12, dt);
          this.gfWaveArm.rotation.x = M.expDamp(this.gfWaveArm.rotation.x, -0.14, 12, dt);
          this.gfBrowL.rotation.z = M.expDamp(this.gfBrowL.rotation.z, 0.12, 12, dt);
          this.gfBrowR.rotation.z = M.expDamp(this.gfBrowR.rotation.z, -0.12, 12, dt);
          this.gfSmile.scale.set(
            M.expDamp(this.gfSmile.scale.x, 1.14, 12, dt),
            M.expDamp(this.gfSmile.scale.y, 1.06, 12, dt),
            1
          );
          this.gfSmile.position.y = M.expDamp(this.gfSmile.position.y, -0.041, 12, dt);
          this.gfMouthMat.color.setHex(0xa8163a);
          this.gfBlushMat.opacity = M.expDamp(this.gfBlushMat.opacity, 0.44, 9, dt);
        } else if (gfState.greetTimer > 0) {
          this.gfHeadGroup.rotation.y = M.expDamp(this.gfHeadGroup.rotation.y, 0.88, 12, dt);
          this.gfHeadGroup.rotation.z = M.expDamp(this.gfHeadGroup.rotation.z, -0.06, 12, dt);
          this.gfWaveArm.rotation.z = M.expDamp(this.gfWaveArm.rotation.z, 0.82 + Math.sin(nowSec * 18) * 0.20, 14, dt);
          this.gfWaveArm.rotation.x = M.expDamp(this.gfWaveArm.rotation.x, -0.25, 14, dt);
          this.gfBrowL.rotation.z = M.expDamp(this.gfBrowL.rotation.z, 0.10, 12, dt);
          this.gfBrowR.rotation.z = M.expDamp(this.gfBrowR.rotation.z, -0.10, 12, dt);
          this.gfSmile.scale.set(
            M.expDamp(this.gfSmile.scale.x, 1.08, 12, dt),
            M.expDamp(this.gfSmile.scale.y, 1.02, 12, dt),
            1
          );
          this.gfSmile.position.y = M.expDamp(this.gfSmile.position.y, -0.042, 12, dt);
          this.gfMouthMat.color.setHex(0x9a1332);
          this.gfBlushMat.opacity = M.expDamp(this.gfBlushMat.opacity, 0.34, 8, dt);
        } else {
          // When driver turns head right to look at her, she notices and turns her face warmly toward us!
          const idleLook = gfState.shockTimer > 0
            ? 0.82
            : (driverLookingAtHer ? (0.86 + Math.sin(nowSec * 1.4) * 0.08) : (Math.sin(nowSec * 0.65) * 0.25 + 0.48));
          this.gfHeadGroup.rotation.y = M.expDamp(this.gfHeadGroup.rotation.y, idleLook, 8, dt);
          this.gfHeadGroup.rotation.z = M.expDamp(this.gfHeadGroup.rotation.z, Math.sin(nowSec * 0.5) * 0.04 - (driverLookingAtHer ? 0.07 : 0.03), 10, dt);
          this.gfWaveArm.rotation.z = M.expDamp(this.gfWaveArm.rotation.z, 0.04, 9, dt);
          this.gfWaveArm.rotation.x = M.expDamp(this.gfWaveArm.rotation.x, 0.0, 9, dt);
          this.gfBrowL.rotation.z = M.expDamp(this.gfBrowL.rotation.z, driverLookingAtHer ? 0.07 : 0.03, 10, dt);
          this.gfBrowR.rotation.z = M.expDamp(this.gfBrowR.rotation.z, driverLookingAtHer ? -0.07 : -0.03, 10, dt);
          this.gfSmile.scale.set(
            M.expDamp(this.gfSmile.scale.x, driverLookingAtHer ? 1.06 : 1.0, 10, dt),
            M.expDamp(this.gfSmile.scale.y, 1.0, 10, dt),
            1
          );
          this.gfSmile.position.y = M.expDamp(this.gfSmile.position.y, -0.042, 10, dt);
          this.gfMouthMat.color.setHex(0x881f36);
          this.gfBlushMat.opacity = M.expDamp(this.gfBlushMat.opacity, driverLookingAtHer ? 0.30 : 0.22, 8, dt);
        }
      }
      // Passenger seat is bolted rigidly to chassis (never bounces!); subtle breathing/happy bounce applies strictly to character torso!
      const happyBounce = (isComplimented || gfState.greetTimer > 0) ? Math.abs(Math.sin(nowSec * 10)) * 0.0045 : 0;
      if (this.gfTorsoPivot) {
        this.gfTorsoPivot.position.y = 0.155 + Math.sin(nowSec * 3.0) * 0.0028 + happyBounce;
      }
    }
  }

  CC.PlayerCar = PlayerCar;
})(window.CaddeCity = window.CaddeCity || {});
