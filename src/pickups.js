(function (CC) {
  'use strict';

  const CFG = CC.CONFIG;

  // Road pickups: glowing pads in random lanes. Driving over a boost pad gives a speed burst,
  // driving over a slow pad (oil spill) brakes the car hard for a few seconds.
  // World convention (same as traffic): player at z = 0, the road scrolls toward +z.
  const TYPES = {
    boost: { color: '#22d3ee', glow: '#a5f3fc', icon: '⚡', label: 'HIZ' },
    slow: { color: '#ef4444', glow: '#fecaca', icon: '🐢', label: 'YAVAŞ' }
  };

  function makePadTexture(type) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 256;
    const g = c.getContext('2d');
    const t = TYPES[type];
    g.clearRect(0, 0, 128, 256);
    // soft rounded base
    g.fillStyle = type === 'boost' ? 'rgba(8, 47, 73, 0.55)' : 'rgba(30, 10, 10, 0.75)';
    g.beginPath();
    if (g.roundRect) g.roundRect(6, 6, 116, 244, 26); else g.rect(6, 6, 116, 244);
    g.fill();
    g.lineWidth = 7;
    g.strokeStyle = t.color;
    g.stroke();
    g.lineWidth = 16;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = t.glow;
    g.shadowColor = t.color;
    g.shadowBlur = 14;
    // Boost: chevrons pointing forward (up on the texture = away from the driver); slow: pointing back
    for (let i = 0; i < 3; i++) {
      const y = 62 + i * 62;
      g.beginPath();
      if (type === 'boost') { g.moveTo(26, y + 22); g.lineTo(64, y - 14); g.lineTo(102, y + 22); }
      else { g.moveTo(26, y - 14); g.lineTo(64, y + 22); g.lineTo(102, y - 14); }
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function makeIconTexture(type) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    const g = c.getContext('2d');
    const t = TYPES[type];
    const grd = g.createRadialGradient(64, 64, 10, 64, 64, 62);
    grd.addColorStop(0, t.glow);
    grd.addColorStop(0.55, t.color);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(15, 23, 42, 0.85)';
    g.beginPath(); g.arc(64, 64, 40, 0, Math.PI * 2); g.fill();
    g.font = '52px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(t.icon, 64, 68);
    const tex = new THREE.CanvasTexture(c);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  class RoadPickups {
    constructor(scene) {
      this.scene = scene;
      this.pool = [];
      this.spawnTimer = 4;
      const mats = {};
      ['boost', 'slow'].forEach(type => {
        mats[type] = {
          pad: new THREE.MeshBasicMaterial({ map: makePadTexture(type), transparent: true, depthWrite: false, toneMapped: false }),
          icon: new THREE.SpriteMaterial({ map: makeIconTexture(type), transparent: true, depthWrite: false, toneMapped: false })
        };
      });
      const padGeo = new THREE.PlaneGeometry(2.0, 4.0);
      for (let i = 0; i < 6; i++) {
        const group = new THREE.Group();
        const pad = new THREE.Mesh(padGeo, mats.boost.pad);
        pad.rotation.x = -Math.PI / 2;
        pad.position.y = 0.03;
        pad.renderOrder = 2;
        group.add(pad);
        const icon = new THREE.Sprite(mats.boost.icon);
        icon.scale.set(1.25, 1.25, 1);
        icon.position.y = 1.35;
        group.add(icon);
        group.visible = false;
        scene.add(group);
        this.pool.push({ group, pad, icon, type: 'boost', x: 0, z: 0, prevZ: 0, active: false, seed: i * 1.7 });
      }
      this.mats = mats;
    }

    reset() {
      this.spawnTimer = 4;
      for (const p of this.pool) { p.active = false; p.group.visible = false; }
    }

    _spawn(trafficPool) {
      const p = this.pool.find(q => !q.active);
      if (!p) return;
      const lanes = CFG.LANES;
      // Pick a lane whose spawn spot is not on top of a traffic car
      for (let tries = 0; tries < 4; tries++) {
        const x = lanes[Math.floor(Math.random() * lanes.length)];
        const [zNear, zFar] = CFG.PICKUP_SPAWN_Z || [-230, -270];
        const z = zNear + Math.random() * (zFar - zNear);
        const blocked = trafficPool && trafficPool.some(tc => tc.active && Math.abs(tc.x - x) < 1.6 && Math.abs(tc.z - z) < 14);
        if (blocked) continue;
        p.type = Math.random() < (CFG.PICKUP_BOOST_CHANCE || 0.55) ? 'boost' : 'slow';
        p.pad.material = this.mats[p.type].pad;
        p.icon.material = this.mats[p.type].icon;
        p.x = x; p.z = z; p.prevZ = z;
        p.active = true;
        p.group.visible = true;
        p.group.position.set(x, 0, z);
        return;
      }
    }

    // moveZ: metres the road scrolled this frame. Returns 'boost' | 'slow' | null
    update(dt, nowSec, carX, moveZ, trafficPool) {
      let hit = null;
      if (moveZ > 0) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          const [lo, hi] = CFG.PICKUP_SPAWN_SEC || [5, 9];
          this.spawnTimer = lo + Math.random() * (hi - lo);
          this._spawn(trafficPool);
        }
      }
      const halfL = CFG.PLAYER_HALF_L || 2.2;
      const halfW = CFG.PLAYER_HALF_W || 0.95;
      for (const p of this.pool) {
        if (!p.active) continue;
        p.prevZ = p.z;
        p.z += moveZ;
        p.group.position.z = p.z;
        p.icon.position.y = 1.35 + Math.sin(nowSec * 3 + p.seed) * 0.15;
        // Swept overlap between the pad (2 m wide, 4 m long) and the car body
        if (!hit && Math.abs(p.x - carX) < 1.0 + halfW * 0.6 && p.z + 2 >= -halfL && p.prevZ - 2 <= halfL) {
          hit = p.type;
          p.active = false;
          p.group.visible = false;
          continue;
        }
        if (p.z > 20) { p.active = false; p.group.visible = false; }
      }
      return hit;
    }
  }

  CC.RoadPickups = RoadPickups;
})(window.CaddeCity = window.CaddeCity || {});
