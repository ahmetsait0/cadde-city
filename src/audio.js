(function (CC) {
  'use strict';

  // Exact timestamp slices from permanent asset assets/motor-sesi.mp3 (104.75s recording):
  // Idle steady rumble, startup crank+bark, progressive 1st..6th gear acceleration climbs, and shift blip.
  const ENGINE_ASSET_URL = 'assets/motor-sesi.mp3';
  const GEAR_SEGMENTS = {
    startup: { start: 14.55, end: 17.15 },
    idle:    { start: 22.30, end: 28.10, xfade: 0.12 },
    1:       { start: 48.00, end: 51.30, xfade: 0.10, minRate: 0.80, maxRate: 1.32 },
    2:       { start: 52.30, end: 55.25, xfade: 0.10, minRate: 0.84, maxRate: 1.30 },
    3:       { start: 56.15, end: 59.35, xfade: 0.10, minRate: 0.86, maxRate: 1.28 },
    4:       { start: 60.45, end: 65.20, xfade: 0.12, minRate: 0.88, maxRate: 1.26 },
    5:       { start: 66.20, end: 72.40, xfade: 0.14, minRate: 0.90, maxRate: 1.26 },
    6:       { start: 73.40, end: 78.30, xfade: 0.14, minRate: 0.92, maxRate: 1.32 },
    revblip: { start: 121.8, end: 123.0 } // fallback clamped safely to buffer duration
  };

  class DeepAudioEngine {
    constructor(opts = {}) {
      this.ctx = null;
      this.ready = false;
      this.masterVol = opts.masterVol !== undefined ? opts.masterVol : 0.75;
      this.tapeVol = opts.tapeVol !== undefined ? opts.tapeVol : 0.85;
      this.muted = !!opts.muted;
      this.paused = false;

      this.hornNodes = null;
      this.mediaSrc = null;
      this.mediaFallback = false;
      this.htmlAudioEl = null;
      this.analyser = null;
      this.freqData = null;

      // Multi-Gear Crossfaded Permanent Engine Asset Engine
      this.engineReady = false;
      this._engineLoading = false;
      this.rawEngineBuffer = null;
      this.gearBuffers = {};

      // Continuous Idle Layer + Active Gear Voice
      this.idleSource = null;
      this.idleGain = null;
      this.activeGear = 1;
      this.activeVoice = null; // { src, gain, gear }
      this.engineFilter = null;
      this.engineOut = null;

      this._lastCurbSound = 0;
    }

    init() {
      if (this.ready) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();

      // Master SFX & Engine Bus
      this.master = this.ctx.createGain();
      this.master.gain.value = this._effectiveMasterGain();
      this.master.connect(this.ctx.destination);

      // Independent Tape / Music Bus
      this.tapeMaster = this.ctx.createGain();
      this.tapeMaster.gain.value = this._effectiveTapeGain();
      this.tapeBass = this.ctx.createBiquadFilter();
      this.tapeBass.type = 'lowshelf';
      this.tapeBass.frequency.value = 110;
      this.tapeBass.gain.value = 3.5;

      this.tapeComp = this.ctx.createDynamicsCompressor();
      this.tapeComp.threshold.value = -14;
      this.tapeComp.ratio.value = 3;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.78;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

      this.tapeMaster.connect(this.tapeBass);
      this.tapeBass.connect(this.tapeComp);
      this.tapeComp.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      // Shared white noise buffer for non-engine SFX (screech, crash, wind, smoke, A/C, nitro)
      this.noiseBuf = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      // Engine Output Chain (Warm Lowpass + Master Engine Gain)
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 2600;
      this.engineFilter.Q.value = 0.65;

      this.engineOut = this.ctx.createGain();
      this.engineOut.gain.value = 0.78;

      this.engineFilter.connect(this.engineOut);
      this.engineOut.connect(this.master);

      // Continuous Nitro Roar
      this.nitroNoise = this.ctx.createBufferSource();
      this.nitroNoise.buffer = this.noiseBuf;
      this.nitroNoise.loop = true;
      this.nitroFilter = this.ctx.createBiquadFilter();
      this.nitroFilter.type = 'bandpass';
      this.nitroFilter.frequency.value = 320;
      this.nitroFilter.Q.value = 1.1;
      this.nitroGain = this.ctx.createGain();
      this.nitroGain.gain.value = 0.0001;
      this.nitroNoise.connect(this.nitroFilter);
      this.nitroFilter.connect(this.nitroGain);
      this.nitroGain.connect(this.master);
      this.nitroNoise.start();

      // Tire Screech Layer
      this.screechNoise = this.ctx.createBufferSource();
      this.screechNoise.buffer = this.noiseBuf;
      this.screechNoise.loop = true;
      this.screechFilter = this.ctx.createBiquadFilter();
      this.screechFilter.type = 'bandpass';
      this.screechFilter.frequency.value = 1650;
      this.screechFilter.Q.value = 7.5;
      this.screechGain = this.ctx.createGain();
      this.screechGain.gain.value = 0.0001;
      this.screechNoise.connect(this.screechFilter);
      this.screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.master);
      this.screechNoise.start();

      // A/C Fan Noise
      this.acNoise = this.ctx.createBufferSource();
      this.acNoise.buffer = this.noiseBuf;
      this.acNoise.loop = true;
      this.acFilter = this.ctx.createBiquadFilter();
      this.acFilter.type = 'bandpass';
      this.acFilter.frequency.value = 520;
      this.acFilter.Q.value = 0.8;
      this.acGain = this.ctx.createGain();
      this.acGain.gain.value = 0.0001;
      this.acNoise.connect(this.acFilter);
      this.acFilter.connect(this.acGain);
      this.acGain.connect(this.master);
      this.acNoise.start();

      this.ready = true;
      this._loadPermanentEngineAsset();
    }

    // Creates a mathematically click-free seamless looping AudioBuffer slice using equal-power cosine crossfade
    _sliceSeamlessLoop(rawBuf, startSec, endSec, xfadeSec = 0.10) {
      const sr = rawBuf.sampleRate;
      const numCh = rawBuf.numberOfChannels;
      const dur = rawBuf.duration;
      const s0 = Math.max(0, Math.min(dur - 0.5, startSec));
      const s1 = Math.max(s0 + 0.4, Math.min(dur, endSec));

      const rawStart = Math.floor(s0 * sr);
      const rawEnd = Math.floor(s1 * sr);
      const xfadeLen = Math.min(Math.floor(xfadeSec * sr), Math.floor((rawEnd - rawStart) * 0.25));
      const outLen = Math.max(1024, (rawEnd - rawStart) - xfadeLen);

      const outBuf = this.ctx.createBuffer(numCh, outLen, sr);
      for (let c = 0; c < numCh; c++) {
        const src = rawBuf.getChannelData(c);
        const dst = outBuf.getChannelData(c);
        // Copy core segment
        for (let i = 0; i < outLen; i++) {
          dst[i] = src[rawStart + i];
        }
        // Equal-power crossfade tail into loop start so wraparound is completely seamless
        for (let i = 0; i < xfadeLen; i++) {
          const t = i / xfadeLen;
          const fadeIn = Math.sin(t * Math.PI * 0.5);
          const fadeOut = Math.cos(t * Math.PI * 0.5);
          const headSample = src[rawStart + i];
          const tailSample = src[rawStart + outLen + i];
          dst[i] = headSample * fadeIn + tailSample * fadeOut;
        }
      }
      return outBuf;
    }

    _decodeBase64ToArrayBuffer(b64) {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes.buffer;
    }

    async _loadPermanentEngineAsset() {
      if (this._engineLoading || this.engineReady || !this.ctx) return;
      this._engineLoading = true;
      let arrBuf = null;

      // 1) Primary permanent asset fetch (http://localhost or deployed web)
      if (window.location.protocol !== 'file:') {
        try {
          const resp = await fetch(ENGINE_ASSET_URL);
          if (resp.ok) arrBuf = await resp.arrayBuffer();
        } catch (e) {}
      }

      // 2) Seamless offline fallback (direct file:// double-click) using permanent embedded asset data
      if (!arrBuf && CC.EMBEDDED_ENGINE_B64) {
        try {
          arrBuf = this._decodeBase64ToArrayBuffer(CC.EMBEDDED_ENGINE_B64);
          CC.EMBEDDED_ENGINE_B64 = null; // Free RAM immediately after decode
        } catch (e) {}
      }

      if (!arrBuf || !this.ctx) {
        this._engineLoading = false;
        return;
      }

      try {
        const decoded = await this.ctx.decodeAudioData(arrBuf);
        this.rawEngineBuffer = decoded;

        // Pre-slice all gear loops & idle loop with click-free equal-power crossfades
        this.gearBuffers.idle = this._sliceSeamlessLoop(decoded, GEAR_SEGMENTS.idle.start, GEAR_SEGMENTS.idle.end, GEAR_SEGMENTS.idle.xfade);
        for (let g = 1; g <= 6; g++) {
          const seg = GEAR_SEGMENTS[g];
          this.gearBuffers[g] = this._sliceSeamlessLoop(decoded, seg.start, seg.end, seg.xfade);
        }

        this.engineReady = true;
        this._startIdleAndGearVoices(this.activeGear);
      } catch (e) {
        this._engineLoading = false;
      }
    }

    _startIdleAndGearVoices(initialGear = 1) {
      if (!this.engineReady || !this.ctx) return;

      // Start continuous steady idle layer
      if (this.idleSource) {
        try { this.idleSource.stop(); this.idleSource.disconnect(); } catch (e) {}
      }
      this.idleGain = this.ctx.createGain();
      this.idleGain.gain.value = 0.55;
      this.idleSource = this.ctx.createBufferSource();
      this.idleSource.buffer = this.gearBuffers.idle;
      this.idleSource.loop = true;
      this.idleSource.playbackRate.value = 0.96;
      this.idleSource.connect(this.idleGain);
      this.idleGain.connect(this.engineFilter);
      this.idleSource.start(0);

      // Start active gear voice
      this._crossfadeToGear(Math.max(1, Math.min(6, initialGear)), true);
    }

    // Natural equal-power crossfade when shifting gears (1 -> 2 -> 3 -> 4 -> 5 -> 6 or downshifting)
    _crossfadeToGear(newGear, immediate = false) {
      if (!this.engineReady || !this.ctx) return;
      const gIdx = Math.max(1, Math.min(6, newGear < 1 ? 1 : newGear));
      const buf = this.gearBuffers[gIdx];
      if (!buf) return;

      const now = this.ctx.currentTime;
      const fadeDur = immediate ? 0.04 : 0.16;

      // Smoothly fade out outgoing gear voice with slight clutch rev-drop
      if (this.activeVoice) {
        const old = this.activeVoice;
        try {
          old.gain.gain.cancelScheduledValues(now);
          old.gain.gain.setValueAtTime(Math.max(0.0001, old.gain.gain.value), now);
          old.gain.gain.exponentialRampToValueAtTime(0.0001, now + fadeDur);
          old.src.playbackRate.setTargetAtTime(Math.max(0.7, old.src.playbackRate.value * 0.88), now, 0.05);
          old.src.onended = () => {
            try { old.src.disconnect(); old.gain.disconnect(); } catch (e) {}
          };
          old.src.stop(now + fadeDur + 0.04);
        } catch (e) {}
      }

      // Spin up incoming gear voice from the start of that gear's RPM climb
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = GEAR_SEGMENTS[gIdx].minRate + 0.05;

      const gNode = this.ctx.createGain();
      gNode.gain.setValueAtTime(0.0001, now);
      gNode.gain.linearRampToValueAtTime(0.50, now + fadeDur);

      src.connect(gNode);
      gNode.connect(this.engineFilter);
      src.start(now, 0);

      this.activeGear = gIdx;
      this.activeVoice = { src, gain: gNode, gear: gIdx };
    }

    // Plays the real engine ignition crank + startup roar from assets/motor-sesi.mp3 (14.55s..17.15s)
    playEngineStartup() {
      if (!this.engineReady || !this.ctx || !this.rawEngineBuffer || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      const seg = GEAR_SEGMENTS.startup;
      const dur = Math.min(2.6, Math.max(0.5, seg.end - seg.start));
      const src = this.ctx.createBufferSource();
      src.buffer = this.rawEngineBuffer;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.75, now + 0.12);
      g.gain.setValueAtTime(0.72, now + dur - 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(g);
      g.connect(this.master);
      this._autoClean(src, [src, g]);
      src.start(now, seg.start, dur);
    }

    // Subtle gear shift transition trigger called directly by transmission logic
    onGearShift(newGear, isUpshift) {
      const targetGear = Math.max(1, Math.min(6, newGear < 1 ? 1 : newGear));
      this.activeGear = targetGear;
      if (!this.engineReady || !this.ctx) return;
      this._crossfadeToGear(targetGear, false);

      // Subtle mechanical exhaust burble on crisp upshift/downshift
      if (!this.muted && !this.paused && this.rawEngineBuffer) {
        const now = this.ctx.currentTime;
        const src = this.ctx.createBufferSource();
        src.buffer = this.rawEngineBuffer;
        src.playbackRate.value = isUpshift ? 1.05 : 0.92;
        const g = this.ctx.createGain();
        const blipStart = isUpshift ? 46.85 : 30.15;
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.24, now + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
        src.connect(g); g.connect(this.engineFilter);
        this._autoClean(src, [src, g]);
        src.start(now, blipStart, 0.26);
      }
    }

    _effectiveMasterGain() {
      return (this.muted || this.paused) ? 0.0001 : Math.max(0.0001, this.masterVol);
    }

    _effectiveTapeGain() {
      return this.muted ? 0.0001 : (this.paused ? Math.max(0.0001, this.tapeVol * 0.25) : Math.max(0.0001, this.tapeVol));
    }

    _applyBusGains() {
      if (this.ctx && this.master) {
        const now = this.ctx.currentTime;
        this.master.gain.setTargetAtTime(this._effectiveMasterGain(), now, 0.04);
      }
      if (this.ctx && this.tapeMaster) {
        const now = this.ctx.currentTime;
        this.tapeMaster.gain.setTargetAtTime(this._effectiveTapeGain(), now, 0.04);
      }
      if (this.mediaFallback && this.htmlAudioEl) {
        this.htmlAudioEl.volume = this.muted ? 0 : (this.paused ? this.tapeVol * 0.25 : this.tapeVol);
      }
    }

    resume() {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    setMasterVolume(v) {
      this.masterVol = Math.max(0, Math.min(1, v));
      this._applyBusGains();
    }

    setTapeVolume(v) {
      this.tapeVol = Math.max(0, Math.min(1, v));
      this._applyBusGains();
    }

    setMuted(m) {
      this.muted = !!m;
      if (this.muted) this.stopCarHorn();
      this._applyBusGains();
    }

    setPaused(p) {
      this.paused = !!p;
      if (this.paused) this.stopCarHorn();
      this._applyBusGains();
    }

    _autoClean(src, nodes) {
      src.onended = () => {
        for (let i = 0; i < nodes.length; i++) {
          try { nodes[i].disconnect(); } catch (e) {}
        }
      };
    }

    // Progressive Gear-Synchronized Engine Update (tracks gear, RPM ratio inside gear, speed, throttle & Nitro)
    updateEngine(rpm, speedKmh, throttle, gear, acLevel, nitroActive, screechIntensity) {
      if (!this.ready || !this.ctx) return;
      const now = this.ctx.currentTime;
      const gIdx = Math.max(1, Math.min(6, gear < 1 ? 1 : gear));
      const rpmNorm = Math.max(0, Math.min(1.12, (rpm - 900) / 5600));
      const spdNorm = Math.max(0, Math.min(1.25, speedKmh / 235));

      if (this.engineReady) {
        // Ensure active voice tracks current gear cleanly
        if (!this.activeVoice || this.activeVoice.gear !== gIdx) {
          this._crossfadeToGear(gIdx, false);
        }

        // Crossfade smoothly between Idle rumble (standstill / low speed) and Active Gear pull voice
        const driveMix = Math.max(0, Math.min(1, (speedKmh / 22) * 0.72 + throttle * 0.45 + rpmNorm * 0.35));
        const idleTargetGain = Math.max(0.06, (1 - driveMix * 0.85) * 0.62);
        const gearTargetGain = Math.min(0.95, 0.14 + driveMix * 0.56 + throttle * 0.18 + (nitroActive ? 0.14 : 0));

        if (this.idleGain && this.idleSource) {
          this.idleGain.gain.setTargetAtTime(idleTargetGain, now, 0.08);
          this.idleSource.playbackRate.setTargetAtTime(0.92 + rpmNorm * 0.25, now, 0.07);
        }

        if (this.activeVoice) {
          const seg = GEAR_SEGMENTS[gIdx];
          const gearPitch = seg.minRate + rpmNorm * (seg.maxRate - seg.minRate) + (nitroActive ? 0.14 : 0) + (gear === -1 ? -0.10 : 0);
          this.activeVoice.src.playbackRate.setTargetAtTime(Math.max(0.65, Math.min(1.65, gearPitch)), now, 0.05);
          this.activeVoice.gain.gain.setTargetAtTime(gearTargetGain, now, 0.07);
        }

        // Dynamic load tone filter: darker rumble when coasting, open roar under throttle/high RPM
        const cutoff = 1250 + rpmNorm * 4200 + throttle * 2600 + (nitroActive ? 2500 : 0);
        this.engineFilter.frequency.setTargetAtTime(Math.min(14000, cutoff), now, 0.06);
      }

      // Nitro continuous thrust roar
      this.nitroGain.gain.setTargetAtTime(nitroActive ? 0.20 : 0.0001, now, 0.08);
      this.nitroFilter.frequency.setTargetAtTime(nitroActive ? (360 + spdNorm * 420) : 240, now, 0.08);

      // Tire screech
      const scr = Math.max(0, Math.min(1, screechIntensity || 0));
      this.screechGain.gain.setTargetAtTime(scr > 0.05 ? scr * 0.095 : 0.0001, now, 0.04);
      this.screechFilter.frequency.setTargetAtTime(1400 + scr * 550, now, 0.05);

      // A/C fan
      const acTarget = acLevel === 0 ? 0.0001 : (0.028 + acLevel * 0.04);
      this.acGain.gain.setTargetAtTime(acTarget, now, 0.12);
      this.acFilter.frequency.setTargetAtTime(420 + acLevel * 220, now, 0.12);
    }

    // Cigarette deep inhale crackle + heavy exhale whoosh ('X' key)
    playSmokePuff() {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;

      // 1. Quick intense inhale draw + subtle tobacco crackle (0..0.38s)
      const inSrc = this.ctx.createBufferSource();
      inSrc.buffer = this.noiseBuf;
      const inFlt = this.ctx.createBiquadFilter();
      inFlt.type = 'bandpass';
      inFlt.frequency.setValueAtTime(1900, now);
      inFlt.frequency.linearRampToValueAtTime(2900, now + 0.34);
      inFlt.Q.value = 2.8;
      const inG = this.ctx.createGain();
      inG.gain.setValueAtTime(0.001, now);
      inG.gain.linearRampToValueAtTime(0.24, now + 0.06);
      inG.gain.setValueAtTime(0.22, now + 0.28);
      inG.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
      inSrc.connect(inFlt); inFlt.connect(inG); inG.connect(this.master);
      this._autoClean(inSrc, [inSrc, inFlt, inG]);
      inSrc.start(now); inSrc.stop(now + 0.40);

      // 2. Heavy exhale cloud blow (0.40s..1.25s)
      const tEx = now + 0.40;
      const exSrc = this.ctx.createBufferSource();
      exSrc.buffer = this.noiseBuf;
      const exFlt = this.ctx.createBiquadFilter();
      exFlt.type = 'bandpass';
      exFlt.frequency.setValueAtTime(920, tEx);
      exFlt.frequency.exponentialRampToValueAtTime(340, tEx + 0.78);
      exFlt.Q.value = 1.1;
      const exG = this.ctx.createGain();
      exG.gain.setValueAtTime(0.001, tEx);
      exG.gain.linearRampToValueAtTime(0.32, tEx + 0.09);
      exG.gain.setValueAtTime(0.24, tEx + 0.42);
      exG.gain.exponentialRampToValueAtTime(0.0001, tEx + 0.85);
      exSrc.connect(exFlt); exFlt.connect(exG); exG.connect(this.master);
      this._autoClean(exSrc, [exSrc, exFlt, exG]);
      exSrc.start(tEx); exSrc.stop(tEx + 0.88);
    }

    playHighBeamClick() {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      [0, 0.13].forEach((offset) => {
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(1350, now + offset);
        o.frequency.exponentialRampToValueAtTime(320, now + offset + 0.025);
        g.gain.setValueAtTime(0.16, now + offset);
        g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.032);
        o.connect(g); g.connect(this.master);
        this._autoClean(o, [o, g]);
        o.start(now + offset); o.stop(now + offset + 0.038);
      });
    }

    playWhistle() {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      const o1 = this.ctx.createOscillator();
      const g1 = this.ctx.createGain();
      o1.type = 'sine';
      o1.frequency.setValueAtTime(980, now);
      o1.frequency.exponentialRampToValueAtTime(1780, now + 0.17);
      g1.gain.setValueAtTime(0.001, now);
      g1.gain.linearRampToValueAtTime(0.20, now + 0.03);
      g1.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
      o1.connect(g1); g1.connect(this.master);
      this._autoClean(o1, [o1, g1]);
      o1.start(now); o1.stop(now + 0.20);

      const t2 = now + 0.22;
      const o2 = this.ctx.createOscillator();
      const g2 = this.ctx.createGain();
      o2.type = 'sine';
      o2.frequency.setValueAtTime(1250, t2);
      o2.frequency.exponentialRampToValueAtTime(2050, t2 + 0.11);
      o2.frequency.exponentialRampToValueAtTime(860, t2 + 0.42);
      g2.gain.setValueAtTime(0.001, t2);
      g2.gain.linearRampToValueAtTime(0.22, t2 + 0.04);
      g2.gain.setValueAtTime(0.19, t2 + 0.26);
      g2.gain.exponentialRampToValueAtTime(0.0001, t2 + 0.45);
      o2.connect(g2); g2.connect(this.master);
      this._autoClean(o2, [o2, g2]);
      o2.start(t2); o2.stop(t2 + 0.47);
    }

    playAngryScold() {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      [660, 587, 440].forEach((f, idx) => {
        const t = now + idx * 0.085;
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'sawtooth';
        const flt = this.ctx.createBiquadFilter();
        flt.type = 'bandpass'; flt.frequency.value = 1100; flt.Q.value = 2.0;
        o.frequency.setValueAtTime(f, t);
        o.frequency.linearRampToValueAtTime(f * 0.92, t + 0.075);
        g.gain.setValueAtTime(0.14, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
        o.connect(flt); flt.connect(g); g.connect(this.master);
        this._autoClean(o, [o, flt, g]);
        o.start(t); o.stop(t + 0.09);
      });
    }

    playNitroIgnite() {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(140, now);
      o.frequency.exponentialRampToValueAtTime(44, now + 0.22);
      og.gain.setValueAtTime(0.32, now);
      og.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
      o.connect(og); og.connect(this.master);
      this._autoClean(o, [o, og]);
      o.start(now); o.stop(now + 0.26);

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(650, now);
      flt.frequency.exponentialRampToValueAtTime(1800, now + 0.18);
      flt.Q.value = 1.4;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.28, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      src.connect(flt); flt.connect(g); g.connect(this.master);
      this._autoClean(src, [src, flt, g]);
      src.start(now); src.stop(now + 0.30);
    }

    playNearMiss(combo, isUltra, isOncoming) {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass'; flt.Q.value = 1.9;
      flt.frequency.setValueAtTime(isUltra ? 1900 : 1450, now);
      flt.frequency.exponentialRampToValueAtTime(240, now + 0.26);
      const wg = this.ctx.createGain();
      wg.gain.setValueAtTime(0.001, now);
      wg.gain.linearRampToValueAtTime(isUltra ? 0.36 : 0.24, now + 0.045);
      wg.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      src.connect(flt); flt.connect(wg); wg.connect(this.master);
      this._autoClean(src, [src, flt, wg]);
      src.start(now); src.stop(now + 0.30);

      const semitones = Math.min(12, Math.max(0, combo - 1));
      const baseNote = 523.25 * Math.pow(2, semitones / 12);
      const freqs = isUltra ? [baseNote, baseNote * 1.25, baseNote * 1.5] : (isOncoming ? [baseNote, baseNote * 1.5] : [baseNote]);
      freqs.forEach((f, idx) => {
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = idx === 0 ? 'triangle' : 'sine';
        const t0 = now + idx * 0.032;
        o.frequency.setValueAtTime(f, t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.14 / (idx + 1), t0 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24);
        o.connect(g); g.connect(this.master);
        this._autoClean(o, [o, g]);
        o.start(t0); o.stop(t0 + 0.26);
      });
    }

    playCurbScrape() {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      if (now - this._lastCurbSound < 0.22) return;
      this._lastCurbSound = now;

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass'; flt.frequency.value = 580; flt.Q.value = 1.4;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      src.connect(flt); flt.connect(g); g.connect(this.master);
      this._autoClean(src, [src, flt, g]);
      src.start(now); src.stop(now + 0.18);
    }

    playCrash(intensity = 0.9) {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(920, now);
      flt.frequency.exponentialRampToValueAtTime(95, now + 0.42);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(Math.min(0.7, 0.28 + intensity * 0.42), now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);
      src.connect(flt); flt.connect(g); g.connect(this.master);
      this._autoClean(src, [src, flt, g]);
      src.start(now); src.stop(now + 0.46);

      const boom = this.ctx.createOscillator();
      const bg = this.ctx.createGain();
      boom.type = 'sine';
      boom.frequency.setValueAtTime(125, now);
      boom.frequency.exponentialRampToValueAtTime(28, now + 0.30);
      bg.gain.setValueAtTime(0.55 * intensity, now);
      bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
      boom.connect(bg); bg.connect(this.master);
      this._autoClean(boom, [boom, bg]);
      boom.start(now); boom.stop(now + 0.34);

      if (intensity > 0.5) {
        const gSrc = this.ctx.createBufferSource();
        gSrc.buffer = this.noiseBuf;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass'; hp.frequency.value = 3800;
        const gg = this.ctx.createGain();
        gg.gain.setValueAtTime(0.24 * intensity, now + 0.02);
        gg.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
        gSrc.connect(hp); hp.connect(gg); gg.connect(this.master);
        this._autoClean(gSrc, [gSrc, hp, gg]);
        gSrc.start(now + 0.02); gSrc.stop(now + 0.27);
      }
    }

    playThunder() {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass'; flt.frequency.value = 180;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.42, now + 0.15);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.8);
      src.connect(flt); flt.connect(g); g.connect(this.master);
      this._autoClean(src, [src, flt, g]);
      src.start(now); src.stop(now + 1.85);
    }

    playWindRush() {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass'; flt.frequency.value = 460;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.18);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
      src.connect(flt); flt.connect(g); g.connect(this.master);
      this._autoClean(src, [src, flt, g]);
      src.start(now); src.stop(now + 1.05);
    }

    playHorn(f1, f2, dur, vol) {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      [f1, f2].forEach(f => {
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.value = f;
        g.gain.setValueAtTime(vol, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        o.connect(g); g.connect(this.master);
        this._autoClean(o, [o, g]);
        o.start(now); o.stop(now + dur + 0.02);
      });
    }

    playHornSlamThud() {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      const thud = this.ctx.createOscillator();
      const tGain = this.ctx.createGain();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(150, now);
      thud.frequency.exponentialRampToValueAtTime(36, now + 0.11);
      tGain.gain.setValueAtTime(0.5, now);
      tGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
      thud.connect(tGain); tGain.connect(this.master);
      this._autoClean(thud, [thud, tGain]);
      thud.start(now); thud.stop(now + 0.14);

      const slap = this.ctx.createBufferSource();
      slap.buffer = this.noiseBuf;
      const sFlt = this.ctx.createBiquadFilter();
      sFlt.type = 'bandpass'; sFlt.frequency.value = 540; sFlt.Q.value = 1.2;
      const sGain = this.ctx.createGain();
      sGain.gain.setValueAtTime(0.42, now);
      sGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
      slap.connect(sFlt); sFlt.connect(sGain); sGain.connect(this.master);
      this._autoClean(slap, [slap, sFlt, sGain]);
      slap.start(now); slap.stop(now + 0.09);
    }

    startCarHorn() {
      if (!this.ready || !this.ctx || this.hornNodes || this.muted || this.paused) return;
      this.resume();
      const now = this.ctx.currentTime;
      const outGain = this.ctx.createGain();
      outGain.gain.setValueAtTime(0.001, now);
      outGain.gain.linearRampToValueAtTime(0.34, now + 0.014);

      const toneFilter = this.ctx.createBiquadFilter();
      toneFilter.type = 'lowpass'; toneFilter.frequency.value = 1850; toneFilter.Q.value = 2.4;
      toneFilter.connect(outGain); outGain.connect(this.master);

      const specs = [
        { type: 'sawtooth', freq: 408, gain: 0.44 },
        { type: 'sawtooth', freq: 510, gain: 0.42 },
        { type: 'triangle', freq: 204, gain: 0.24 }
      ];
      const oscs = specs.map(sp => {
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = sp.type;
        o.frequency.setValueAtTime(sp.freq * 0.96, now);
        o.frequency.exponentialRampToValueAtTime(sp.freq, now + 0.025);
        g.gain.value = sp.gain;
        o.connect(g); g.connect(toneFilter);
        o.start(now);
        return { o, g };
      });
      this.hornNodes = { oscs, toneFilter, outGain };
    }

    stopCarHorn() {
      if (!this.hornNodes || !this.ctx) return;
      const { oscs, toneFilter, outGain } = this.hornNodes;
      this.hornNodes = null;
      const now = this.ctx.currentTime;
      try {
        outGain.gain.cancelScheduledValues(now);
        outGain.gain.setValueAtTime(Math.max(0.001, outGain.gain.value), now);
        outGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
        oscs.forEach(({ o, g }) => {
          o.onended = () => {
            try { o.disconnect(); g.disconnect(); toneFilter.disconnect(); outGain.disconnect(); } catch (e) {}
          };
          try { o.stop(now + 0.065); } catch (e) {}
        });
      } catch (e) {}
    }

    playCassetteMech(isInsert) {
      if (!this.ready || !this.ctx || this.muted) return;
      const now = this.ctx.currentTime;
      const clicks = isInsert ? [0.05, 0.24, 0.36] : [0.02, 0.16];
      clicks.forEach((d, idx) => {
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'square';
        o.frequency.setValueAtTime(idx === 1 ? 260 : 420, now + d);
        o.frequency.exponentialRampToValueAtTime(90, now + d + 0.04);
        g.gain.setValueAtTime(0.18, now + d);
        g.gain.exponentialRampToValueAtTime(0.0001, now + d + 0.045);
        o.connect(g); g.connect(this.tapeMaster);
        this._autoClean(o, [o, g]);
        o.start(now + d); o.stop(now + d + 0.05);
      });
    }

    playCassetteBeatStep(step) {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      const s = step % 16;

      if (s % 4 === 0) {
        const k = this.ctx.createOscillator();
        const kg = this.ctx.createGain();
        k.type = 'sine';
        k.frequency.setValueAtTime(135, now);
        k.frequency.exponentialRampToValueAtTime(42, now + 0.11);
        kg.gain.setValueAtTime(0.55, now);
        kg.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
        k.connect(kg); kg.connect(this.tapeMaster);
        this._autoClean(k, [k, kg]);
        k.start(now); k.stop(now + 0.19);
      }
      if (s % 4 === 2) {
        const hh = this.ctx.createBufferSource();
        hh.buffer = this.noiseBuf;
        const hf = this.ctx.createBiquadFilter();
        hf.type = 'highpass'; hf.frequency.value = 6500;
        const hg = this.ctx.createGain();
        hg.gain.setValueAtTime(0.14, now);
        hg.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
        hh.connect(hf); hf.connect(hg); hg.connect(this.tapeMaster);
        this._autoClean(hh, [hh, hf, hg]);
        hh.start(now); hh.stop(now + 0.06);
      }
      const bassNotes = [73.42, 0, 73.42, 87.31, 0, 73.42, 65.41, 0, 58.27, 0, 58.27, 65.41, 0, 82.41, 73.42, 0];
      if (bassNotes[s] > 0) {
        const b = this.ctx.createOscillator();
        const bf = this.ctx.createBiquadFilter();
        const bg = this.ctx.createGain();
        b.type = 'sawtooth';
        b.frequency.value = bassNotes[s];
        bf.type = 'lowpass'; bf.frequency.value = 340;
        bg.gain.setValueAtTime(0.32, now);
        bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
        b.connect(bf); bf.connect(bg); bg.connect(this.tapeMaster);
        this._autoClean(b, [b, bf, bg]);
        b.start(now); b.stop(now + 0.24);
      }
      const melNotes = [293.66, 0, 311.13, 369.99, 0, 392.0, 369.99, 0, 311.13, 293.66, 0, 277.18, 293.66, 0, 440.0, 0];
      if (melNotes[s] > 0) {
        const m = this.ctx.createOscillator();
        const mf = this.ctx.createBiquadFilter();
        const mg = this.ctx.createGain();
        m.type = 'triangle';
        m.frequency.value = melNotes[s];
        mf.type = 'lowpass'; mf.frequency.value = 1800;
        mg.gain.setValueAtTime(0.26, now);
        mg.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
        m.connect(mf); mf.connect(mg); mg.connect(this.tapeMaster);
        this._autoClean(m, [m, mf, mg]);
        m.start(now); m.stop(now + 0.28);
      }
    }

    attachMediaElement(el) {
      this.htmlAudioEl = el;
      if (!this.ready || this.mediaSrc || this.mediaFallback) return;
      try {
        this.mediaSrc = this.ctx.createMediaElementSource(el);
        this.mediaSrc.connect(this.tapeMaster);
        el.volume = 1;
      } catch (e) {
        this.mediaFallback = true;
        el.volume = this.muted ? 0 : this.tapeVol;
      }
    }

    getSpectrum() {
      if (!this.analyser || this.muted) return null;
      this.analyser.getByteFrequencyData(this.freqData);
      return this.freqData;
    }
  }

  CC.DeepAudioEngine = DeepAudioEngine;
})(window.CaddeCity = window.CaddeCity || {});
