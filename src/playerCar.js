(function (CC) {
  'use strict';

  const M = CC.MathUtil;
  const CFG = CC.CONFIG;

  function roundRectPath(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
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

      // Shared cabin light
      this.cabinLight = new THREE.PointLight(0xfff1e6, 0.92, 4.5);
      this.cabinLight.position.set(0.15, 1.38, -0.05);
      this.cockpitRoot.add(this.cabinLight);

      // Headlight beams (low road-hugging pools visible in night/storm)
      this.headlightBeamMat = new THREE.MeshBasicMaterial({
        color: 0xfef9c3,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      [-0.64, 0.64].forEach(x => {
        const beam = new THREE.Mesh(new THREE.ConeGeometry(2.6, 26, 14, 1, true), this.headlightBeamMat);
        beam.rotation.x = Math.PI / 2;
        beam.scale.set(1, 1, 0.36);
        beam.position.set(x, 0.46, -15.4);
        this.root.add(beam);
      });

      // High-Beam Selektör Cones + Glare Flares (Xenon cool-white intense flash!)
      this.highBeamMat = new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      this.highBeamFlareMat = new THREE.SpriteMaterial({
        map: texFactory.getLampHaloTexture(),
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      [-0.66, 0.66].forEach(x => {
        const hb = new THREE.Mesh(new THREE.ConeGeometry(4.2, 56, 14, 1, true), this.highBeamMat);
        hb.rotation.x = Math.PI / 2;
        hb.scale.set(1, 1, 0.42);
        hb.position.set(x, 0.62, -30.2);
        this.root.add(hb);

        const flare = new THREE.Sprite(this.highBeamFlareMat);
        flare.position.set(x, 0.68, -2.35);
        flare.scale.set(2.4, 2.4, 1);
        this.root.add(flare);
      });

      // Shared materials
      this.dashMat = new THREE.MeshStandardMaterial({ color: 0x181c24, roughness: 0.78, metalness: 0.12 });
      this.trimMat = new THREE.MeshStandardMaterial({ color: 0x262c38, roughness: 0.6, metalness: 0.25 });
      this.chromeMat = new THREE.MeshStandardMaterial({ color: 0xdbeafe, metalness: 0.9, roughness: 0.18 });
      this.leatherMat = new THREE.MeshStandardMaterial({ color: 0x14171f, roughness: 0.72, metalness: 0.08 });
      this.egeaRedMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, metalness: 0.72, roughness: 0.22 });
      this.skinMat = new THREE.MeshStandardMaterial({ color: 0xe6b89c, roughness: 0.65 });
      this.wheelLeatherMat = new THREE.MeshStandardMaterial({ color: 0x08090c, roughness: 0.55, metalness: 0.08 });
      this.pianoBlackMat = new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 0.1, metalness: 0.45 });
      this.aluMat = new THREE.MeshStandardMaterial({ color: 0xc9ced8, roughness: 0.3, metalness: 0.9 });
      this.stitchMat = new THREE.MeshBasicMaterial({ color: 0xe11d2a });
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
      this._vCassHand = new THREE.Vector3(0.43, 0.95, -0.25);
      this._vCassSlot = new THREE.Vector3(0.338, 0.851, -0.392);
      this._vCassIn = new THREE.Vector3(0.338, 0.851, -0.505);
      this._vTemp = new THREE.Vector3();

      this.RADIO_W = 768;
      this.RADIO_H = 432;
      this.RADIO_BTNS = ['eject', 'prev', 'play', 'next', 'voldown', 'volup'].map((id, i) => ({
        id, x: 22 + i * 122.4, y: 352, w: 112, h: 62
      }));
      this.RADIO_CASS_AREA = { x: 26, y: 66, w: 292, h: 270 };
      this.specLevels = new Array(28).fill(0);
      this.SHIFT_X = 0.245;
      this.SHIFT_Y = 0.832;
      this.SHIFT_Z = -0.345;

      this._buildCockpit();
      this._buildExterior();

      // Damp dark leather/plastic reflections inside cabin
      this.cockpitRoot.traverse(o => {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach(m => {
          if (m && m.isMeshStandardMaterial) m.envMapIntensity = m.metalness >= 0.8 ? 0.9 : 0.25;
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
      this.headlightBeamMat.opacity = beamOpacity;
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

      // Wipers
      const wiperMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6 });
      const makeWiper = (px) => {
        const piv = new THREE.Group();
        piv.position.set(px, 0.94, -0.78);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.56, 0.02), wiperMat);
        arm.position.y = 0.28;
        piv.add(arm);
        piv.rotation.z = -1.28;
        cg.add(piv);
        return piv;
      };
      this.wiperLeft = makeWiper(-0.28);
      this.wiperRight = makeWiper(0.34);

      // Dashboard, Console, Pillars, Doors, Roof
      const dashTop = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.14, 0.36), this.dashMat);
      dashTop.position.set(0.34, 0.89, -0.72);
      cg.add(dashTop);

      const dashLower = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.34, 0.24), this.trimMat);
      dashLower.position.set(0.34, 0.66, -0.66);
      cg.add(dashLower);

      const centerConsole = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.18), this.dashMat);
      centerConsole.position.set(0.35, 0.72, -0.54);
      cg.add(centerConsole);

      const centerTunnel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.85), this.trimMat);
      centerTunnel.position.set(0.33, 0.56, -0.18);
      cg.add(centerTunnel);

      const pillarGeo = new THREE.BoxGeometry(0.085, 0.86, 0.09);
      const pillarL = new THREE.Mesh(pillarGeo, this.dashMat);
      pillarL.position.set(-0.56, 1.32, -0.58);
      pillarL.rotation.x = 0.46;
      cg.add(pillarL);

      const pillarR = new THREE.Mesh(pillarGeo, this.dashMat);
      pillarR.position.set(1.22, 1.32, -0.58);
      pillarR.rotation.x = 0.46;
      cg.add(pillarR);

      const roofBar = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.07, 1.45), this.dashMat);
      roofBar.position.set(0.33, 1.72, 0.06);
      cg.add(roofBar);

      const leftDoor = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.52, 1.2), this.trimMat);
      leftDoor.position.set(-0.62, 0.76, -0.12);
      cg.add(leftDoor);

      const rightDoor = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.52, 1.2), this.trimMat);
      rightDoor.position.set(1.28, 0.76, -0.12);
      cg.add(rightDoor);

      const glovebox = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.22, 0.04), this.leatherMat);
      glovebox.position.set(0.92, 0.68, -0.53);
      cg.add(glovebox);

      // Mirrors
      this.mirrorCanvas = document.createElement('canvas');
      this.mirrorCanvas.width = 256; this.mirrorCanvas.height = 96;
      this.mirrorCtx = this.mirrorCanvas.getContext('2d');
      this.mirrorTex = tf.crisp(new THREE.CanvasTexture(this.mirrorCanvas));

      const rearMirrorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.095, 0.025), this.dashMat);
      rearMirrorFrame.position.set(0.32, 1.56, -0.36);
      cg.add(rearMirrorFrame);
      const rearMirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.075), new THREE.MeshBasicMaterial({ map: this.mirrorTex }));
      rearMirrorGlass.position.set(0.32, 1.56, -0.346);
      cg.add(rearMirrorGlass);

      const leftMirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 0.05), this.egeaRedMat);
      leftMirror.position.set(-0.74, 1.04, -0.56);
      cg.add(leftMirror);
      const leftMirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.085), new THREE.MeshBasicMaterial({ map: this.mirrorTex }));
      leftMirrorGlass.position.set(-0.74, 1.04, -0.532);
      leftMirrorGlass.rotation.y = 0.25;
      cg.add(leftMirrorGlass);

      const rightMirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 0.05), this.egeaRedMat);
      rightMirror.position.set(1.40, 1.04, -0.56);
      cg.add(rightMirror);

      // Digital HD Instrument Cluster
      this.clusterCanvas = document.createElement('canvas');
      this.clusterCanvas.width = 1024; this.clusterCanvas.height = 384;
      this.clusterCtx = this.clusterCanvas.getContext('2d');
      this.clusterTex = tf.crisp(new THREE.CanvasTexture(this.clusterCanvas));

      const clusterPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(0.40, 0.15),
        new THREE.MeshBasicMaterial({ map: this.clusterTex, toneMapped: false })
      );
      clusterPlane.position.set(-0.02, 0.99, -0.528);
      clusterPlane.rotation.x = -0.08;
      cg.add(clusterPlane);

      const clusterBack = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.17, 0.03), this.dashMat);
      clusterBack.position.set(-0.02, 0.99, -0.548);
      clusterBack.rotation.x = -0.08;
      cg.add(clusterBack);

      const visor = new THREE.Mesh(
        new THREE.CylinderGeometry(0.26, 0.26, 0.1, 36, 1, true, -1.15, 2.3),
        new THREE.MeshStandardMaterial({ color: 0x14171d, roughness: 0.82, side: THREE.DoubleSide })
      );
      visor.rotation.x = Math.PI / 2;
      visor.rotation.y = Math.PI;
      visor.scale.set(1, 1, 0.21);
      visor.position.set(-0.02, 1.04, -0.52);
      cg.add(visor);

      const ambientLed = new THREE.Mesh(new THREE.BoxGeometry(1.70, 0.0035, 0.004), this.ambientLedMat);
      ambientLed.position.set(0.34, 0.818, -0.537);
      cg.add(ambientLed);

      // D-Cut Sport Steering Wheel
      this._buildSteeringWheel(cg);

      // Center Console: Vents, A/C, Warwick Frame, Radio Screen, 3D Cassette Deck
      this._buildCenterStack(cg);

      // 6-Speed Shifter + Amber Tesbih
      this._buildShifterAndTesbih(cg);

      // Driver Hands & Girlfriend Passenger
      this._buildHandsAndPassenger(cg);
    }

    _buildSteeringWheel(cg) {
      const tf = this.tf;
      this.wheelGroup = new THREE.Group();
      this.wheelGroup.position.set(-0.02, 0.895, -0.255);
      this.wheelGroup.rotation.x = -0.24;
      cg.add(this.wheelGroup);

      const WHEEL_R = 0.168;
      const WHEEL_FLAT_Y = -0.136;
      function wheelRimPoint(t, scale = 1, target = new THREE.Vector3()) {
        const a = t * Math.PI * 2;
        const x = Math.cos(a) * WHEEL_R;
        let y = Math.sin(a) * WHEEL_R;
        if (y < WHEEL_FLAT_Y) y = WHEEL_FLAT_Y + (y - WHEEL_FLAT_Y) * 0.14;
        return target.set(x * scale, y * scale, 0);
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
      this.wheelGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new RimArc(0, 1), 120, 0.0205, 12, true), this.wheelLeatherMat));
      [[-0.095, 0.095], [0.405, 0.595]].forEach(([a, b]) => {
        this.wheelGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new RimArc(a, b), 36, 0.0236, 12, false), gripMat));
      });
      this.wheelGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new RimArc(0.238, 0.262), 10, 0.0214, 12, false), this.egeaRedMat));
      [0.0045, -0.0045].forEach(z => {
        this.wheelGroup.add(new THREE.Mesh(new THREE.TubeGeometry(new RimArc(0, 1, 0.884, z), 120, 0.0016, 5, true), this.stitchMat));
      });

      [-1, 1].forEach(side => {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.096, 0.054, 0.02), this.pianoBlackMat);
        spoke.position.set(side * 0.104, -0.006, 0);
        this.wheelGroup.add(spoke);
        const panel = new THREE.Mesh(
          new THREE.PlaneGeometry(0.084, 0.046),
          new THREE.MeshBasicMaterial({ map: tf.makeSpokePanelTexture(side < 0), toneMapped: false })
        );
        panel.position.set(side * 0.104, -0.006, 0.0105);
        this.wheelGroup.add(panel);
        const chromeLip = new THREE.Mesh(new THREE.BoxGeometry(0.096, 0.004, 0.022), this.aluMat);
        chromeLip.position.set(side * 0.104, -0.035, 0);
        this.wheelGroup.add(chromeLip);

        const v = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.092, 0.016), this.aluMat);
        v.position.set(side * 0.026, -0.094, 0);
        v.rotation.z = side * 0.34;
        this.wheelGroup.add(v);
      });

      const steeringCol = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.05, 0.28, 16), this.dashMat);
      steeringCol.rotation.x = Math.PI / 2;
      steeringCol.position.set(-0.02, 0.895, -0.41);
      cg.add(steeringCol);

      const paddleGroup = new THREE.Group();
      paddleGroup.position.set(-0.02, 0.895, -0.285);
      paddleGroup.rotation.x = -0.24;
      cg.add(paddleGroup);
      [-1, 1].forEach(side => {
        const pd = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.074, 0.005), this.aluMat);
        pd.position.set(side * 0.118, 0.03, 0);
        pd.rotation.z = side * -0.18;
        paddleGroup.add(pd);
        const pdLbl = new THREE.Mesh(new THREE.PlaneGeometry(0.012, 0.012), new THREE.MeshBasicMaterial({ color: side < 0 ? 0x38bdf8 : 0xef4444 }));
        pdLbl.position.set(side * 0.122, 0.052, 0.003);
        paddleGroup.add(pdLbl);
      });

      this.hornPadGroup = new THREE.Group();
      this.wheelGroup.add(this.hornPadGroup);

      const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.073, 0.028, 32), this.wheelLeatherMat);
      wheelHub.rotation.x = Math.PI / 2;
      this.hornPadGroup.add(wheelHub);
      const hubCushion = new THREE.Mesh(new THREE.SphereGeometry(0.07, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), this.wheelLeatherMat);
      hubCushion.rotation.x = Math.PI / 2;
      hubCushion.scale.set(1, 0.2, 1);
      hubCushion.position.z = 0.013;
      this.hornPadGroup.add(hubCushion);

      const hornTrimRing = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.0028, 10, 36), this.aluMat);
      hornTrimRing.position.z = 0.0235;
      this.hornPadGroup.add(hornTrimRing);

      const fiatBadge = new THREE.Mesh(
        new THREE.CircleGeometry(0.041, 36),
        new THREE.MeshBasicMaterial({ map: tf.makeFiatLogoTexture(), transparent: true })
      );
      fiatBadge.position.z = 0.0285;
      this.hornPadGroup.add(fiatBadge);
    }

    _buildCenterStack(cg) {
      const tf = this.tf;
      const stackBezel = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.205, 0.006), this.pianoBlackMat);
      stackBezel.position.set(0.35, 0.842, -0.449);
      cg.add(stackBezel);

      [-0.07, 0.07].forEach(ox => {
        const ventBox = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.05, 0.02), this.leatherMat);
        ventBox.position.set(0.35 + ox, 0.915, -0.442);
        cg.add(ventBox);
        const ventRim = new THREE.Mesh(new THREE.BoxGeometry(0.119, 0.054, 0.016), this.aluMat);
        ventRim.position.set(0.35 + ox, 0.915, -0.446);
        cg.add(ventRim);
        for (let ly = -0.016; ly <= 0.0161; ly += 0.008) {
          const louver = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.0035, 0.024), this.trimMat);
          louver.position.set(0.35 + ox, 0.915 + ly, -0.437);
          cg.add(louver);
        }
      });

      // A/C Screen & Knobs
      this.acCanvas = document.createElement('canvas');
      this.acCanvas.width = 256; this.acCanvas.height = 84;
      this.acCtx = this.acCanvas.getContext('2d');
      this.acTex = tf.crisp(new THREE.CanvasTexture(this.acCanvas));

      const acScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.043), new THREE.MeshBasicMaterial({ map: this.acTex, toneMapped: false }));
      acScreen.position.set(0.35, 0.785, -0.442);
      cg.add(acScreen);

      this.acKnobs = [];
      [-0.1, 0.1].forEach(ox => {
        const kg = new THREE.Group();
        kg.position.set(0.35 + ox, 0.785, -0.442);
        const kBase = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.021, 0.018, 24), this.aluMat);
        kBase.rotation.x = Math.PI / 2;
        kg.add(kBase);
        const kRing = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.0022, 8, 24), new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false }));
        kRing.position.z = 0.009;
        kg.add(kRing);
        const kDot = new THREE.Mesh(new THREE.BoxGeometry(0.0035, 0.011, 0.02), new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
        kDot.position.y = 0.009;
        kg.add(kDot);
        cg.add(kg);
        this.acKnobs.push(kg);
      });

      this.acLedMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });
      const acLed = new THREE.Mesh(new THREE.CircleGeometry(0.0055, 12), this.acLedMat);
      acLed.position.set(0.35, 0.756, -0.4405);
      cg.add(acLed);

      this.acMistGroup = new THREE.Group();
      this.acMistGroup.position.set(0.35, 0.915, -0.43);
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

      // Warwick Photo Frame
      const warwickFrameGroup = new THREE.Group();
      warwickFrameGroup.position.set(0.61, 0.96, -0.47);
      warwickFrameGroup.rotation.y = -0.32;
      warwickFrameGroup.rotation.x = -0.06;
      cg.add(warwickFrameGroup);
      warwickFrameGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.195, 0.135, 0.016), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.5 })));
      const wfGlowBorder = new THREE.Mesh(new THREE.PlaneGeometry(0.184, 0.124), new THREE.MeshBasicMaterial({ color: 0x22c55e }));
      wfGlowBorder.position.z = 0.0085;
      warwickFrameGroup.add(wfGlowBorder);
      const wfPhoto = new THREE.Mesh(new THREE.PlaneGeometry(0.174, 0.114), new THREE.MeshBasicMaterial({ map: tf.makeWarwickTexture() }));
      wfPhoto.position.z = 0.0095;
      warwickFrameGroup.add(wfPhoto);
      const wfStand = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.05), this.dashMat);
      wfStand.position.set(0, -0.075, -0.01);
      warwickFrameGroup.add(wfStand);

      // Egea Media Touchscreen Radio
      this.radioCanvas = document.createElement('canvas');
      this.radioCanvas.width = this.RADIO_W; this.radioCanvas.height = this.RADIO_H;
      this.radioCtx = this.radioCanvas.getContext('2d');
      this.radioTex = tf.crisp(new THREE.CanvasTexture(this.radioCanvas));

      const radioGroup = new THREE.Group();
      radioGroup.position.set(0.345, 1.078, -0.61);
      radioGroup.rotation.order = 'YXZ';
      radioGroup.rotation.y = -0.2;
      radioGroup.rotation.x = -0.2;
      radioGroup.scale.setScalar(1.12);
      cg.add(radioGroup);

      radioGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.272, 0.162, 0.016), this.pianoBlackMat));
      const radioEdge = new THREE.Mesh(new THREE.BoxGeometry(0.276, 0.004, 0.017), this.aluMat);
      radioEdge.position.y = -0.082;
      radioGroup.add(radioEdge);
      this.radioScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.256, 0.144), new THREE.MeshBasicMaterial({ map: this.radioTex, toneMapped: false }));
      this.radioScreen.position.z = 0.0085;
      this.radioScreen.userData.radio = 'screen';
      radioGroup.add(this.radioScreen);
      const radioStand = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 0.03), this.dashMat);
      radioStand.position.set(0, -0.1, -0.02);
      radioStand.scale.y = 1.6;
      radioGroup.add(radioStand);

      // 3D Cassette Deck
      const deckGroup = new THREE.Group();
      deckGroup.position.set(0.35, 0.851, -0.444);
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
      const bridgeLed = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.003, 0.003), this.ambientLedMat);
      bridgeLed.position.set(SX, SY - 0.03, SZ + 0.126);
      cg.add(bridgeLed);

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
      this.shifterPivot.scale.setScalar(1.12);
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

      // ---- Girlfriend Passenger (Updated Design: Contoured Top, Mini Skirt, Seated Legs + Anger Rig) ----
      this.gfGroup = new THREE.Group();
      this.gfGroup.position.set(0.84, 0.56, 0.04);
      cg.add(this.gfGroup);

      // Passenger Seat Back & Cushion
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.64, 0.12), this.leatherMat);
      seatBack.position.set(0, 0.36, 0.18);
      seatBack.rotation.x = -0.14;
      this.gfGroup.add(seatBack);

      const seatCushion = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.10, 0.48), this.leatherMat);
      seatCushion.position.set(0, 0.04, -0.04);
      this.gfGroup.add(seatCushion);

      // Seated Upper Legs / Thighs resting naturally on cushion
      const thighGeo = new THREE.CylinderGeometry(0.068, 0.056, 0.36, 12);
      thighGeo.rotateX(Math.PI / 2);
      [-0.085, 0.085].forEach(lx => {
        const thigh = new THREE.Mesh(thighGeo, this.skinMat);
        thigh.position.set(lx, 0.135, -0.17);
        thigh.rotation.x = 0.08;
        this.gfGroup.add(thigh);
        const knee = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), this.skinMat);
        knee.position.set(lx, 0.125, -0.34);
        this.gfGroup.add(knee);
      });

      // Flared Stylish Mini Skirt
      const skirtMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.62, metalness: 0.12 });
      const gfSkirt = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.205, 0.20, 16), skirtMat);
      gfSkirt.position.set(0, 0.175, -0.015);
      gfSkirt.rotation.x = 0.22;
      this.gfGroup.add(gfSkirt);

      // Skirt hem accent trim
      const skirtTrim = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.008, 6, 18), new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.5 }));
      skirtTrim.rotation.x = Math.PI / 2 + 0.22;
      skirtTrim.position.set(0, 0.095, -0.04);
      this.gfGroup.add(skirtTrim);

      // Slender Waist + Fitted Top with Defined Bust Contour
      const topMat = new THREE.MeshStandardMaterial({ color: 0xec4899, roughness: 0.62, metalness: 0.08 });
      const gfWaist = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.132, 0.16, 14), topMat);
      gfWaist.position.set(0, 0.31, 0.02);
      this.gfGroup.add(gfWaist);

      const gfUpperTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.136, 0.114, 0.24, 14), topMat);
      gfUpperTorso.position.set(0, 0.455, 0.025);
      this.gfGroup.add(gfUpperTorso);

      // Defined contoured bust detail
      const bustGeo = new THREE.SphereGeometry(0.078, 14, 12);
      [-0.066, 0.066].forEach(bx => {
        const bust = new THREE.Mesh(bustGeo, topMat);
        bust.scale.set(1.0, 0.94, 1.08);
        bust.position.set(bx, 0.445, -0.088);
        this.gfGroup.add(bust);
      });

      // Neck & Collarbone skin detail
      const gfNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.052, 0.11, 10), this.skinMat);
      gfNeck.position.set(0, 0.59, 0.02);
      this.gfGroup.add(gfNeck);

      // Head & Expressive Face Rig (Smile + Angry Eyebrows/Scowl/Blush)
      this.gfHeadGroup = new THREE.Group();
      this.gfHeadGroup.position.set(0, 0.69, 0.01);
      this.gfGroup.add(this.gfHeadGroup);

      this.gfHeadGroup.add(new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 16), this.skinMat));
      const hairMat = new THREE.MeshStandardMaterial({ color: 0x3b1d0f, roughness: 0.7 });
      const gfHairTop = new THREE.Mesh(new THREE.SphereGeometry(0.123, 14, 14), hairMat);
      gfHairTop.position.set(0, 0.024, 0.024);
      this.gfHeadGroup.add(gfHairTop);
      [-0.095, 0.095].forEach(hx => {
        const strand = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, 0.27, 8), hairMat);
        strand.position.set(hx, -0.08, 0.012);
        this.gfHeadGroup.add(strand);
      });

      const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });
      [-0.038, 0.038].forEach(ex => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 8), eyeMat);
        eye.position.set(ex, 0.008, -0.106);
        this.gfHeadGroup.add(eye);
      });

      // Expressive Eyebrows (rotate into sharp V-frown when jealous/angry)
      const browMat = new THREE.MeshBasicMaterial({ color: 0x2a1409 });
      const browGeo = new THREE.BoxGeometry(0.032, 0.007, 0.008);
      this.gfBrowL = new THREE.Mesh(browGeo, browMat);
      this.gfBrowL.position.set(-0.038, 0.028, -0.109);
      this.gfHeadGroup.add(this.gfBrowL);
      this.gfBrowR = new THREE.Mesh(browGeo, browMat);
      this.gfBrowR.position.set(0.038, 0.028, -0.109);
      this.gfHeadGroup.add(this.gfBrowR);

      // Flushed cheeks (glows red when angry)
      this.gfBlushMat = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.0 });
      [-0.056, 0.056].forEach(cx => {
        const blush = new THREE.Mesh(new THREE.CircleGeometry(0.018, 10), this.gfBlushMat);
        blush.position.set(cx, -0.014, -0.102);
        blush.rotation.y = Math.PI;
        this.gfHeadGroup.add(blush);
      });

      // Mouth (rotates from smile to angry frown!)
      this.gfMouthMat = new THREE.MeshBasicMaterial({ color: 0xbe123c });
      this.gfSmile = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0045, 8, 12, Math.PI), this.gfMouthMat);
      this.gfSmile.rotation.z = Math.PI;
      this.gfSmile.position.set(0, -0.036, -0.108);
      this.gfHeadGroup.add(this.gfSmile);

      // Animated Left Arm (waves happily on greet, shakes furiously on jealousy!)
      this.gfWaveArm = new THREE.Group();
      this.gfWaveArm.position.set(-0.155, 0.51, 0.01);
      this.gfGroup.add(this.gfWaveArm);
      const gfArmMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.25, 10), this.skinMat);
      gfArmMesh.position.y = -0.115;
      this.gfWaveArm.add(gfArmMesh);
      const gfHandMesh = new THREE.Mesh(new THREE.SphereGeometry(0.033, 10, 10), this.skinMat);
      gfHandMesh.position.y = -0.245;
      this.gfWaveArm.add(gfHandMesh);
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

      const paintMat = new THREE.MeshStandardMaterial({ color: 0xb01418, metalness: 0.62, roughness: 0.24, envMapIntensity: 0.72 });
      const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x0b0e14, roughness: 0.68, metalness: 0.22, envMapIntensity: 0.35 });
      const glassMat = new THREE.MeshStandardMaterial({ color: 0x060b14, metalness: 0.88, roughness: 0.08, envMapIntensity: 0.65 });
      const diffuserMat = new THREE.MeshStandardMaterial({ color: 0x0f141e, roughness: 0.75, metalness: 0.2, envMapIntensity: 0.25 });

      // Lower chassis, sculpted wheel-arch shoulders & rear diffuser
      const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.50, 4.38), paintMat);
      lowerBody.position.set(0, 0.56, 0);
      bt.add(lowerBody);

      const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.90, 0.22, 0.28), diffuserMat);
      rearBumper.position.set(0, 0.32, 2.08);
      bt.add(rearBumper);

      const lowerSkirt = new THREE.Mesh(new THREE.BoxGeometry(1.90, 0.14, 4.40), darkTrimMat);
      lowerSkirt.position.set(0, 0.28, 0);
      bt.add(lowerSkirt);

      // Sculpted hood & trunk deck
      const hood = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.10, 1.38), paintMat);
      hood.position.set(0, 0.83, -1.42);
      hood.rotation.x = 0.06;
      bt.add(hood);

      const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.80, 0.13, 0.96), paintMat);
      trunk.position.set(0, 0.85, 1.66);
      bt.add(trunk);

      // Sport trunk lip spoiler
      const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.05, 0.13), this.pianoBlackMat);
      spoiler.position.set(0, 0.935, 2.09);
      spoiler.rotation.x = -0.15;
      bt.add(spoiler);

      // Sleek Flush Greenhouse + Tapered Roof + Integrated Rear Glass & C-Pillars (no awkward step!)
      const greenhouse = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.44, 1.88), glassMat);
      greenhouse.position.set(0, 1.07, 0.04);
      bt.add(greenhouse);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.07, 1.66), paintMat);
      roof.position.set(0, 1.31, 0.04);
      bt.add(roof);

      // Flush sloped rear fastback window + painted C-pillars framing it
      const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.05, 0.72), glassMat);
      rearGlass.position.set(0, 1.09, 1.12);
      rearGlass.rotation.x = -0.62;
      bt.add(rearGlass);
      [-0.72, 0.72].forEach(px => {
        const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.78), paintMat);
        cPillar.position.set(px, 1.09, 1.12);
        cPillar.rotation.x = -0.62;
        bt.add(cPillar);
        const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 0.78), paintMat);
        aPillar.position.set(px, 1.08, -0.96);
        aPillar.rotation.x = 0.62;
        bt.add(aPillar);
      });
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.05, 0.76), glassMat);
      windshield.position.set(0, 1.08, -0.96);
      windshield.rotation.x = 0.62;
      bt.add(windshield);

      // Side mirrors
      [-1.02, 1.02].forEach(sx => {
        const sm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.10, 0.14), paintMat);
        sm.position.set(sx, 0.94, -0.64);
        bt.add(sm);
      });

      // Front grille + Fiat badge
      const grille = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.24, 0.06), darkTrimMat);
      grille.position.set(0, 0.55, -2.19);
      bt.add(grille);
      const badgeGeo = new THREE.CircleGeometry(0.08, 20);
      const badgeMat = new THREE.MeshBasicMaterial({ map: tf.makeFiatLogoTexture(), transparent: true });
      const frontBadge = new THREE.Mesh(badgeGeo, badgeMat);
      frontBadge.position.set(0, 0.58, -2.225);
      frontBadge.rotation.y = Math.PI;
      bt.add(frontBadge);
      const rearBadge = new THREE.Mesh(badgeGeo, badgeMat);
      rearBadge.position.set(0, 0.78, 2.205);
      bt.add(rearBadge);

      // Turkish license plates (34 EGE 26)
      const plateMat = new THREE.MeshBasicMaterial({ map: tf.getLicensePlateTexture('34 EGE 26') });
      const plateGeo = new THREE.PlaneGeometry(0.56, 0.13);
      const rearPlate = new THREE.Mesh(plateGeo, plateMat);
      rearPlate.position.set(0, 0.48, 2.228);
      bt.add(rearPlate);
      const frontPlate = new THREE.Mesh(plateGeo, plateMat);
      frontPlate.position.set(0, 0.36, -2.228);
      frontPlate.rotation.y = Math.PI;
      bt.add(frontPlate);

      // Headlights (white LED)
      const headMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, toneMapped: false });
      [-0.68, 0.68].forEach(hx => {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.13, 0.06), headMat);
        hl.position.set(hx, 0.64, -2.19);
        bt.add(hl);
      });

      // Smoked Housing + High-Contrast Glowing Rear LED Taillights + 3rd Brake Bar
      this.extTailMat = new THREE.MeshBasicMaterial({ color: 0xff2424, toneMapped: false });
      this.extCenterBrakeMat = new THREE.MeshBasicMaterial({ color: 0x3b0a0a, toneMapped: false });
      [-0.66, 0.66].forEach(tx => {
        const housing = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.19, 0.05), darkTrimMat);
        housing.position.set(tx, 0.72, 2.185);
        bt.add(housing);
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.06), this.extTailMat);
        tl.position.set(tx, 0.74, 2.20);
        bt.add(tl);
      });
      const thirdBrake = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.036, 0.04), this.extCenterBrakeMat);
      thirdBrake.position.set(0, 1.25, 0.98);
      bt.add(thirdBrake);

      // Dynamic Rear Turn Signals (left & right amber inside smoked taillight bezel)
      this.extSigLeftMat = new THREE.MeshBasicMaterial({ color: 0x451a03, toneMapped: false });
      this.extSigRightMat = new THREE.MeshBasicMaterial({ color: 0x451a03, toneMapped: false });
      const sigL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.055, 0.065), this.extSigLeftMat);
      sigL.position.set(-0.80, 0.66, 2.202);
      bt.add(sigL);
      const sigR = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.055, 0.065), this.extSigRightMat);
      sigR.position.set(0.80, 0.66, 2.202);
      bt.add(sigR);

      // Dual Chrome Exhaust Tips with Realistic Dark Inner Bores + Nitro Flames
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
        bt.add(pipe);
        const bore = new THREE.Mesh(boreGeo, boreMat);
        bore.position.set(ex, 0.25, 2.315);
        bt.add(bore);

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

      // 4 Detailed Rotating Wheels (front wheels steer!)
      this.extWheels = [];
      this.extFrontWheelPivots = [];
      const treadMat = new THREE.MeshStandardMaterial({ color: 0x11151d, roughness: 0.92 });
      const rimMat = new THREE.MeshBasicMaterial({ map: tf.getWheelRimTexture() });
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
        eg.add(piv);
        this.extWheels.push(mesh);
        if (w.front) this.extFrontWheelPivots.push(piv);
      });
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

    drawRadioScreen(nowSec, dt, tapeState, htmlAudio, audio) {
      const g = this.radioCtx, W = this.RADIO_W, H = this.RADIO_H;
      const tr = tapeState.tracks[tapeState.trackIndex];
      if (!tr) return;
      const st = tapeState.animState;

      const bg = g.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#060912'); bg.addColorStop(1, '#101a2e');
      g.fillStyle = bg; g.fillRect(0, 0, W, H);

      const glow = g.createRadialGradient(170, 200, 10, 170, 200, 300);
      glow.addColorStop(0, M.hexAlpha(tr.color, tapeState.playing ? 0.32 : 0.16));
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = glow; g.fillRect(0, 0, W, H);

      // Top bar
      g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(0, 0, W, 48);
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      g.fillStyle = '#f1f5f9'; g.font = '900 21px "Segoe UI", sans-serif';
      g.fillText('EGEA MEDYA', 20, 32);
      g.fillStyle = tr.color; g.font = 'bold 18px "Segoe UI", sans-serif';
      g.fillText('●  KASET ÇALAR', 158, 31);
      const d = new Date();
      g.textAlign = 'right'; g.fillStyle = '#e2e8f0'; g.font = 'bold 22px "Segoe UI", sans-serif';
      g.fillText(String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'), W - 20, 32);
      g.fillStyle = '#94a3b8'; g.font = 'bold 15px "Segoe UI", sans-serif';
      g.fillText('🔊 ' + Math.round(audio.tapeVol * 100), W - 100, 31);

      this._drawCassetteArt(g, tr, tapeState, htmlAudio);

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
      const pg2 = g.createLinearGradient(ix, 0, ix + iw, 0);
      pg2.addColorStop(0, tr.color); pg2.addColorStop(1, tr.color2);
      g.fillStyle = pg2; roundRectPath(g, ix, 224, Math.max(8, iw * pr), 8, 4); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(ix + iw * pr, 228, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#94a3b8'; g.font = 'bold 15px monospace';
      g.fillText(M.fmtTime(cur), ix, 254);
      g.textAlign = 'right';
      g.fillText(dur > 0 ? M.fmtTime(dur) : '∞', ix + iw, 254);
      g.textAlign = 'left';

      // Spectrum analyzer
      const spec = (tapeState.playing && audio.ready) ? audio.getSpectrum() : null;
      const nb = this.specLevels.length, bw = iw / nb;
      for (let i = 0; i < nb; i++) {
        const v = spec ? spec[Math.min(spec.length - 1, 1 + Math.floor(i * 1.9))] / 255 : 0;
        this.specLevels[i] = Math.max(v, this.specLevels[i] - dt * 1.8);
        const bh = 4 + this.specLevels[i] * 66;
        const by = 336 - bh;
        const sg = g.createLinearGradient(0, 336, 0, 270);
        sg.addColorStop(0, tr.color2); sg.addColorStop(1, tr.color);
        g.fillStyle = sg;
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
        [-9, 7].forEach(o => {
          g.beginPath();
          g.moveTo(cx + o * d - 8 * d, cy - 12); g.lineTo(cx + o * d + 8 * d, cy); g.lineTo(cx + o * d - 8 * d, cy + 12);
          g.closePath(); g.fill();
        });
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

    _drawCassetteArt(g, tr, tapeState, htmlAudio) {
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
      const shell = g.createLinearGradient(x, y, x, y + h);
      shell.addColorStop(0, '#262d3b'); shell.addColorStop(1, '#141822');
      g.fillStyle = shell; roundRectPath(g, x, y, w, h, 16); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 2; g.stroke();
      const lg = g.createLinearGradient(x, 0, x + w, 0);
      lg.addColorStop(0, tr.color); lg.addColorStop(1, tr.color2);
      g.fillStyle = lg; roundRectPath(g, x + 12, y + 10, w - 24, 112, 10); g.fill();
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
      const reels = [
        { cx: x + w * 0.33, r: rMin + (rMax - rMin) * (1 - prog) },
        { cx: x + w * 0.67, r: rMin + (rMax - rMin) * prog }
      ];
      const cy = wy + wh / 2;
      g.fillStyle = '#4a2f1b';
      g.beginPath(); g.moveTo(reels[0].cx, cy + reels[0].r); g.lineTo(reels[1].cx, cy + reels[1].r); g.lineTo(reels[1].cx, cy + reels[1].r - 2); g.lineTo(reels[0].cx, cy + reels[0].r - 2); g.fill();
      reels.forEach(rl => {
        g.fillStyle = '#3b2416'; g.beginPath(); g.arc(rl.cx, cy, Math.min(rl.r, wh / 2 - 2), 0, Math.PI * 2); g.fill();
        g.fillStyle = '#f1f5f9'; g.beginPath(); g.arc(rl.cx, cy, 11, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#111827';
        for (let k = 0; k < 6; k++) {
          const a = tapeState.reelAngle + k * Math.PI / 3;
          g.beginPath(); g.arc(rl.cx + Math.cos(a) * 7, cy + Math.sin(a) * 7, 2.2, 0, Math.PI * 2); g.fill();
        }
        g.beginPath(); g.arc(rl.cx, cy, 3, 0, Math.PI * 2); g.fill();
      });
      g.fillStyle = '#e2e8f0'; g.font = 'bold 15px "Segoe UI", sans-serif'; g.textAlign = 'center';
      g.fillText(tr.sub, x + w / 2, y + 146);
      g.fillStyle = '#64748b'; g.font = 'bold 12px monospace';
      g.fillText('SIDE A  •  TYPE II  •  DOLBY B', x + w / 2, y + 168);
      g.restore();
    }

    updateCluster(nowSec, car, weatherMode, manualMode, acLevel, tapeState) {
      const g = this.clusterCtx, W = 1024, H = 384;
      const night = weatherMode === 'night' || weatherMode === 'storm';
      const bg = g.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#0a0f1c'); bg.addColorStop(1, '#020409');
      g.fillStyle = bg; g.fillRect(0, 0, W, H);

      const A0 = Math.PI * 0.75, A1 = Math.PI * 2.25;
      const rpm = car.rpm, spd = Math.abs(car.speed);

      const ringGauge = (cx, cy, r, ratio, ticks, labels, c0, c1, redFrom, unit, sub) => {
        g.lineCap = 'round';
        g.strokeStyle = 'rgba(148,163,184,0.16)'; g.lineWidth = 16;
        g.beginPath(); g.arc(cx, cy, r, A0, A1); g.stroke();
        if (redFrom !== null) {
          g.strokeStyle = 'rgba(239,68,68,0.35)';
          g.beginPath(); g.arc(cx, cy, r, A0 + (A1 - A0) * redFrom, A1); g.stroke();
        }
        const aEnd = A0 + (A1 - A0) * Math.max(0.002, Math.min(1, ratio));
        const grad = g.createLinearGradient(cx - r, cy + r, cx + r, cy - r);
        grad.addColorStop(0, c0); grad.addColorStop(1, c1);
        g.strokeStyle = M.hexAlpha(c0, 0.22); g.lineWidth = 28;
        g.beginPath(); g.arc(cx, cy, r, A0, aEnd); g.stroke();
        g.strokeStyle = grad; g.lineWidth = 14;
        g.beginPath(); g.arc(cx, cy, r, A0, aEnd); g.stroke();

        g.lineCap = 'butt';
        for (let i = 0; i <= ticks; i++) {
          const a = A0 + (A1 - A0) * (i / ticks);
          const major = labels && i % 2 === 0;
          const ri = r - (major ? 34 : 26), ro = r - 16;
          const isRed = redFrom !== null && i / ticks >= redFrom;
          g.strokeStyle = isRed ? '#f87171' : (major ? '#e2e8f0' : '#64748b');
          g.lineWidth = major ? 4 : 2;
          g.beginPath();
          g.moveTo(cx + Math.cos(a) * ri, cy + Math.sin(a) * ri);
          g.lineTo(cx + Math.cos(a) * ro, cy + Math.sin(a) * ro);
          g.stroke();
          if (major) {
            const lr = r - 56;
            g.fillStyle = isRed ? '#f87171' : '#cbd5e1';
            g.font = 'bold 22px "Segoe UI", sans-serif';
            g.textAlign = 'center'; g.textBaseline = 'middle';
            g.fillText(labels[i / 2], cx + Math.cos(a) * lr, cy + Math.sin(a) * lr);
          }
        }
        g.strokeStyle = '#ff3b3b'; g.lineWidth = 4; g.lineCap = 'round';
        g.beginPath(); g.moveTo(cx + Math.cos(aEnd) * 26, cy + Math.sin(aEnd) * 26); g.lineTo(cx + Math.cos(aEnd) * (r - 10), cy + Math.sin(aEnd) * (r - 10)); g.stroke();
        g.fillStyle = '#182032'; g.beginPath(); g.arc(cx, cy, 24, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 2; g.stroke();
        g.fillStyle = '#94a3b8'; g.font = 'bold 17px "Segoe UI", sans-serif'; g.textAlign = 'center';
        g.fillText(unit, cx, cy + 66);
        if (sub) { g.fillStyle = '#f8fafc'; g.font = '900 30px "Segoe UI", sans-serif'; g.fillText(sub, cx, cy + 102); }
      };

      ringGauge(178, 196, 152, rpm / 7000, 14, ['0', '1', '2', '3', '4', '5', '6', '7'], '#22d3ee', rpm > 6000 ? '#ef4444' : '#6366f1', 6 / 7, 'x1000 RPM', (rpm / 1000).toFixed(1));
      ringGauge(846, 196, 152, spd / 280, 14, ['0', '40', '80', '120', '160', '200', '240', '280'], car.nitroActive ? '#38bdf8' : '#38bdf8', car.nitroActive ? '#22d3ee' : (spd > 170 ? '#f43f5e' : '#a78bfa'), null, 'KM/H', null);

      const px = 352, py = 26, pw = 320, ph = 332;
      g.fillStyle = 'rgba(15,23,42,0.88)'; roundRectPath(g, px, py, pw, ph, 26); g.fill();
      g.strokeStyle = car.nitroActive ? '#38bdf8' : 'rgba(56,189,248,0.28)'; g.lineWidth = car.nitroActive ? 3 : 2; g.stroke();

      if (rpm > 6200 && Math.floor(nowSec * 10) % 2 === 0) {
        g.fillStyle = 'rgba(239,68,68,0.9)'; roundRectPath(g, px + 70, py + 6, pw - 140, 8, 4); g.fill();
      }
      const d = new Date();
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      g.fillStyle = '#cbd5e1'; g.font = 'bold 20px "Segoe UI", sans-serif';
      g.fillText(String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'), px + 22, py + 42);
      const outT = weatherMode === 'snow' ? '-3°C ❄' : weatherMode === 'storm' ? '9°C' : weatherMode === 'night' ? '14°C' : '24°C';
      g.textAlign = 'right'; g.fillText(outT, px + pw - 22, py + 42);

      g.textAlign = 'center';
      g.fillStyle = car.nitroActive ? '#22d3ee' : '#38bdf8'; g.font = 'bold 15px "Segoe UI", sans-serif';
      g.fillText(car.nitroActive ? '⚡ NITRO BOOST' : 'FIAT EGEA', px + pw / 2, py + 42);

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
        g.fillText('EGEA 1.4', px + 22, gy + 38);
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

    updateMirror(carX, weatherMode, trafficPool) {
      if (!this.cockpitRoot.visible) return; // Skip GPU upload in chase cam
      const m = this.mirrorCtx;
      m.fillStyle = weatherMode === 'night' ? '#070b18' : weatherMode === 'storm' ? '#334155' : '#60a5fa';
      m.fillRect(0, 0, 256, 44);
      m.fillStyle = '#262b36';
      m.fillRect(0, 44, 256, 52);
      m.strokeStyle = '#facc15'; m.lineWidth = 2;
      m.beginPath(); m.moveTo(128, 44); m.lineTo(128 - carX * 5, 96); m.stroke();

      for (let i = 0; i < trafficPool.length; i++) {
        const tc = trafficPool[i];
        if (!tc.active) continue;
        if (tc.z > 2 && tc.z < 58) {
          const s = Math.max(0.2, 1 - tc.z / 58);
          const mx = 128 + (tc.x - carX) * 14 * s;
          const my = 46 + s * 32;
          m.fillStyle = tc.type.id === 'truck' ? '#f59e0b' : '#f8fafc';
          m.fillRect(mx - 12 * s, my - 6 * s, 24 * s, 12 * s);
        }
      }
      this.mirrorTex.needsUpdate = true;
    }

    // ==================== PER-FRAME ZERO-GC ANIMATION UPDATE ====================
    updateAnimations(dt, nowSec, state) {
      const { car, keys, weatherMode, shiftAnim, tesbihPhys, acState, gfState, rageState, hornState, tapeState, smokeState, audio, lookYaw = 0 } = state;

      this.root.position.set(car.x, 0, 0);

      // 3D High-Beam Selektör Cones & Headlight Flare
      const hb = car.highBeam || 0;
      this.highBeamMat.opacity = hb * 0.34;
      this.highBeamFlareMat.opacity = hb * 0.92;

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

        // Spin wheels & turn front wheels
        this._wheelSpin -= (car.speed / 3.6) * dt / 0.35;
        for (let i = 0; i < this.extWheels.length; i++) {
          this.extWheels[i].rotation.x = this._wheelSpin;
        }
        const frontAngle = -car.steer * 0.32;
        for (let i = 0; i < this.extFrontWheelPivots.length; i++) {
          this.extFrontWheelPivots[i].rotation.y = frontAngle;
        }

        // Dynamic brake lights
        const braking = keys.s && car.speed > 2;
        this.extTailMat.color.setHex(braking ? 0xff4545 : 0xdc1e1e);
        this.extCenterBrakeMat.color.setHex(braking ? 0xff3b3b : 0x2a0808);

        // Turn signals on firm steering
        const blink = Math.floor(nowSec * 6.5) % 2 === 0;
        const leftSig = car.steer < -0.35 && blink;
        const rightSig = car.steer > 0.35 && blink;
        this.extSigLeftMat.color.setHex(leftSig ? 0xffa500 : 0x451a03);
        this.extSigRightMat.color.setHex(rightSig ? 0xffa500 : 0x451a03);

        // Nitro flames only (Varex removed)
        const showFlame = car.nitroActive;
        for (let i = 0; i < this.nitroFlames.length; i++) {
          const fg = this.nitroFlames[i];
          fg.visible = showFlame;
          if (showFlame) {
            const flicker = 0.78 + Math.random() * 0.52;
            this.flameOuterMat.color.setHex(0x38bdf8);
            this.flameInnerMat.color.setHex(0xf0f9ff);
            fg.scale.set(1.0 + Math.random() * 0.2, 1.0 + Math.random() * 0.2, flicker * 1.35);
          }
        }
        // Ambient invulnerability blink
        if (car.invulnTimer > 0) {
          this.extBodyTilt.visible = Math.floor(nowSec * 18) % 2 === 0;
        } else {
          this.extBodyTilt.visible = true;
        }
      }

      // Cockpit animations (wipers, wheel, horn pad, shifter, tesbih, A/C, cassette, hands, GF)
      if (weatherMode === 'storm' || weatherMode === 'snow') {
        const wSpeed = weatherMode === 'storm' ? 4.8 : 2.4;
        const wSweep = Math.sin(nowSec * wSpeed) * 0.5 + 0.5;
        const wAng = -1.28 + wSweep * 1.45;
        this.wiperLeft.rotation.z = wAng;
        this.wiperRight.rotation.z = wAng;
      } else {
        this.wiperLeft.rotation.z = M.expDamp(this.wiperLeft.rotation.z, -1.28, 6, dt);
        this.wiperRight.rotation.z = M.expDamp(this.wiperRight.rotation.z, -1.28, 6, dt);
      }

      this.wheelGroup.rotation.z = car.wheelRot;
      this.hornPadGroup.position.z = -hornState.padDepth;
      this.wheelGroup.position.z = -0.255 - hornState.wheelRecoil;

      this.shifterPivot.rotation.z = -shiftAnim.curX * 8.5;
      this.shifterPivot.rotation.x = shiftAnim.curZ * 8.5;
      this.tesbihPivot.rotation.z = tesbihPhys.angle;
      this.tesbihPivot.rotation.x = tesbihPhys.pitch;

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

      // Right Hand (zero-GC!)
      const handAngle = car.wheelRot - 0.32;
      this._vWheelHand.set(
        -0.02 + Math.cos(handAngle) * 0.168,
        0.895 + Math.sin(handAngle) * 0.168,
        -0.235 - hornState.wheelRecoil
      );

      if (hornState.active || hornState.releaseTimer > 0) {
        this._vSlam.set(-0.018, 0.895, -0.215 - hornState.padDepth - hornState.wheelRecoil);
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
        this._vHandRight.set(0.455, 0.872, -0.395);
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

      // Girlfriend passenger animation (Angry Jealousy vs Greet vs Idle)
      const isAngry = (gfState.angryTimer || 0) > 0;
      if (isAngry) {
        const shakeHead = Math.sin(nowSec * 24) * 0.16;
        const armWag = Math.sin(nowSec * 20) * 0.42;
        this.gfHeadGroup.rotation.y = M.expDamp(this.gfHeadGroup.rotation.y, 1.02 + shakeHead, 16, dt);
        this.gfHeadGroup.rotation.z = M.expDamp(this.gfHeadGroup.rotation.z, Math.sin(nowSec * 18) * 0.10, 14, dt);
        this.gfWaveArm.rotation.z = M.expDamp(this.gfWaveArm.rotation.z, 1.55 + armWag, 16, dt);
        this.gfWaveArm.rotation.x = M.expDamp(this.gfWaveArm.rotation.x, -0.82 + Math.cos(nowSec * 20) * 0.18, 16, dt);
        // Angry facial expression: sharp V eyebrows, flipped scowl mouth, red blush!
        this.gfBrowL.rotation.z = M.expDamp(this.gfBrowL.rotation.z, -0.38, 16, dt);
        this.gfBrowR.rotation.z = M.expDamp(this.gfBrowR.rotation.z, 0.38, 16, dt);
        this.gfSmile.rotation.z = M.expDamp(this.gfSmile.rotation.z, 0, 16, dt);
        this.gfSmile.position.y = M.expDamp(this.gfSmile.position.y, -0.048, 16, dt);
        this.gfMouthMat.color.setHex(0x7f1d1d);
        this.gfBlushMat.opacity = M.expDamp(this.gfBlushMat.opacity, 0.55, 10, dt);
      } else if (gfState.greetTimer > 0) {
        this.gfHeadGroup.rotation.y = M.expDamp(this.gfHeadGroup.rotation.y, 0.85, 12, dt);
        this.gfHeadGroup.rotation.z = M.expDamp(this.gfHeadGroup.rotation.z, 0, 12, dt);
        this.gfWaveArm.rotation.z = M.expDamp(this.gfWaveArm.rotation.z, 2.1 + Math.sin(nowSec * 24) * 0.32, 14, dt);
        this.gfWaveArm.rotation.x = M.expDamp(this.gfWaveArm.rotation.x, -0.45, 14, dt);
        this.gfBrowL.rotation.z = M.expDamp(this.gfBrowL.rotation.z, 0.08, 12, dt);
        this.gfBrowR.rotation.z = M.expDamp(this.gfBrowR.rotation.z, -0.08, 12, dt);
        this.gfSmile.rotation.z = M.expDamp(this.gfSmile.rotation.z, Math.PI, 12, dt);
        this.gfSmile.position.y = M.expDamp(this.gfSmile.position.y, -0.036, 12, dt);
        this.gfMouthMat.color.setHex(0xbe123c);
        this.gfBlushMat.opacity = M.expDamp(this.gfBlushMat.opacity, 0.15, 8, dt);
      } else {
        const idleLook = gfState.shockTimer > 0 ? 0.78 : (Math.sin(nowSec * 0.7) * 0.20 + 0.25);
        this.gfHeadGroup.rotation.y = M.expDamp(this.gfHeadGroup.rotation.y, idleLook, 8, dt);
        this.gfHeadGroup.rotation.z = M.expDamp(this.gfHeadGroup.rotation.z, 0, 10, dt);
        this.gfWaveArm.rotation.z = M.expDamp(this.gfWaveArm.rotation.z, 0.12, 9, dt);
        this.gfWaveArm.rotation.x = M.expDamp(this.gfWaveArm.rotation.x, 0, 9, dt);
        this.gfBrowL.rotation.z = M.expDamp(this.gfBrowL.rotation.z, 0, 10, dt);
        this.gfBrowR.rotation.z = M.expDamp(this.gfBrowR.rotation.z, 0, 10, dt);
        this.gfSmile.rotation.z = M.expDamp(this.gfSmile.rotation.z, Math.PI, 10, dt);
        this.gfSmile.position.y = M.expDamp(this.gfSmile.position.y, -0.036, 10, dt);
        this.gfMouthMat.color.setHex(0xbe123c);
        this.gfBlushMat.opacity = M.expDamp(this.gfBlushMat.opacity, 0, 8, dt);
      }
      const angryBounce = isAngry ? Math.abs(Math.sin(nowSec * 16)) * 0.015 : 0;
      this.gfGroup.position.y = 0.56 + Math.sin(nowSec * 4) * 0.004 + car.shake * 0.02 + angryBounce;
    }
  }

  CC.PlayerCar = PlayerCar;
})(window.CaddeCity = window.CaddeCity || {});
