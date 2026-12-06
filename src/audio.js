(function (CC) {
  'use strict';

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

      this._lastCurbSound = 0;
      this._shiftDipUntil = 0;
      this._engineProfile = { pitch: 1.0, grit: 0.16, cutoff: 1.0 };
      this._stageLevel = 0; // 0=STOK, 1=STG 1, 2=STG 2, 3=STG 3
      this._sirenNodes = null;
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

      // Shared white noise buffer for SFX (intake breath, screech, crash, wind, smoke, A/C, nitro)
      this.noiseBuf = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      // ==================== WARM LOWPASS-FILTERED SYNTHETIC ENGINE (ZERO EXTERNAL FILES) ====================
      // Mild warm saturation shaper (rounds transients without harsh clipping/buzz)
      this.engShaper = this.ctx.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const x = (i * 2) / 256 - 1;
        curve[i] = Math.tanh(x * 1.25);
      }
      this.engShaper.curve = curve;

      // Dual cascaded lowpass filters (24 dB/oct roll-off) for deep, smooth, non-buzzy cabin motor tone
      this.engLp1 = this.ctx.createBiquadFilter();
      this.engLp1.type = 'lowpass';
      this.engLp1.frequency.value = 220;
      this.engLp1.Q.value = 1.1;

      this.engLp2 = this.ctx.createBiquadFilter();
      this.engLp2.type = 'lowpass';
      this.engLp2.frequency.value = 280;
      this.engLp2.Q.value = 0.7;

      // Warm low-end cabinet body
      this.engBody = this.ctx.createBiquadFilter();
      this.engBody.type = 'lowshelf';
      this.engBody.frequency.value = 115;
      this.engBody.gain.value = 6.5;

      this.engOut = this.ctx.createGain();
      this.engOut.gain.value = 0.0001;

      // 3 Harmonically tuned oscillators (4-cylinder warm combustion character)
      this.oscSub = this.ctx.createOscillator();
      this.oscSub.type = 'sine';
      this.gSub = this.ctx.createGain();
      this.gSub.gain.value = 0.72;

      this.oscPrimary = this.ctx.createOscillator();
      this.oscPrimary.type = 'triangle';
      this.gPrimary = this.ctx.createGain();
      this.gPrimary.gain.value = 0.56;

      this.oscHarmonic = this.ctx.createOscillator();
      this.oscHarmonic.type = 'sawtooth';
      this.gHarmonic = this.ctx.createGain();
      this.gHarmonic.gain.value = 0.16; // Kept subtle & smooth through 24dB/oct lowpass

      this.oscSub.connect(this.gSub);
      this.gSub.connect(this.engShaper);
      this.oscPrimary.connect(this.gPrimary);
      this.gPrimary.connect(this.engShaper);
      this.oscHarmonic.connect(this.gHarmonic);
      this.gHarmonic.connect(this.engShaper);

      // Subtle engine air-intake / exhaust breath under throttle load
      this.intakeNoise = this.ctx.createBufferSource();
      this.intakeNoise.buffer = this.noiseBuf;
      this.intakeNoise.loop = true;
      this.intakeFilter = this.ctx.createBiquadFilter();
      this.intakeFilter.type = 'bandpass';
      this.intakeFilter.frequency.value = 240;
      this.intakeFilter.Q.value = 1.6;
      this.intakeGain = this.ctx.createGain();
      this.intakeGain.gain.value = 0.0001;
      this.intakeNoise.connect(this.intakeFilter);
      this.intakeFilter.connect(this.intakeGain);
      this.intakeGain.connect(this.engLp1);

      this.engShaper.connect(this.engLp1);
      this.engLp1.connect(this.engLp2);
      this.engLp2.connect(this.engBody);
      this.engBody.connect(this.engOut);
      this.engOut.connect(this.master);

      this.oscSub.start();
      this.oscPrimary.start();
      this.oscHarmonic.start();
      this.intakeNoise.start();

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

      // Persistent Zero-GC Traffic Police Two-Tone / Wail Siren (muted until police chase triggers)
      this.sirenOsc = this.ctx.createOscillator();
      this.sirenOsc.type = 'sawtooth';
      this.sirenOsc.frequency.value = 680;
      this.sirenFilter = this.ctx.createBiquadFilter();
      this.sirenFilter.type = 'bandpass';
      this.sirenFilter.frequency.value = 960;
      this.sirenFilter.Q.value = 2.2;
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0.0001;
      this.sirenOsc.connect(this.sirenFilter);
      this.sirenFilter.connect(this.sirenGain);
      this.sirenGain.connect(this.master);
      this.sirenOsc.start();

      // Apply any car profile & Stage level selected before audio.init()
      this._applyStageTone();

      this.ready = true;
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

    // Subtle synthetic ignition startup purr when starting a drive
    playEngineStartup() {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const flt = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(42, now);
      o.frequency.exponentialRampToValueAtTime(118, now + 0.26);
      o.frequency.exponentialRampToValueAtTime(66, now + 0.62);
      flt.type = 'lowpass';
      flt.frequency.value = 320;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.32, now + 0.14);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.68);
      o.connect(flt); flt.connect(g); g.connect(this.master);
      this._autoClean(o, [o, flt, g]);
      o.start(now); o.stop(now + 0.72);
    }

    // Smooth mechanical clutch/shift breath + Stage 3 high-RPM turbo blow-off whistle
    onGearShift(newGear, isUpshift, rpm = 0) {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      this._shiftDipUntil = now + 0.17;

      // Subtle lowpass-muffled shift whoosh (no harsh pop/backfire)
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(isUpshift ? 360 : 440, now);
      flt.frequency.exponentialRampToValueAtTime(140, now + 0.14);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
      src.connect(flt); flt.connect(g); g.connect(this.master);
      this._autoClean(src, [src, flt, g]);
      src.start(now); src.stop(now + 0.17);

      // Stage 3 signature: brief, crisp turbo blow-off / flutter whistle on high-RPM upshift!
      if (this._stageLevel >= 3 && isUpshift && rpm >= 4000) {
        const bSrc = this.ctx.createBufferSource();
        bSrc.buffer = this.noiseBuf;
        const bFlt = this.ctx.createBiquadFilter();
        bFlt.type = 'bandpass';
        bFlt.Q.value = 5.2;
        bFlt.frequency.setValueAtTime(2650, now);
        bFlt.frequency.exponentialRampToValueAtTime(1250, now + 0.18);
        const bGain = this.ctx.createGain();
        bGain.gain.setValueAtTime(0.0001, now);
        bGain.gain.linearRampToValueAtTime(0.068, now + 0.022);
        bGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
        bSrc.connect(bFlt); bFlt.connect(bGain); bGain.connect(this.master);
        this._autoClean(bSrc, [bSrc, bFlt, bGain]);
        bSrc.start(now); bSrc.stop(now + 0.21);

        // Soft tonal turbo spool-down chirp
        const wOsc = this.ctx.createOscillator();
        wOsc.type = 'sine';
        wOsc.frequency.setValueAtTime(2150, now);
        wOsc.frequency.exponentialRampToValueAtTime(1180, now + 0.16);
        const wGain = this.ctx.createGain();
        wGain.gain.setValueAtTime(0.0001, now);
        wGain.gain.linearRampToValueAtTime(0.026, now + 0.018);
        wGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.165);
        wOsc.connect(wGain); wGain.connect(this.master);
        this._autoClean(wOsc, [wOsc, wGain]);
        wOsc.start(now); wOsc.stop(now + 0.18);
      }
    }

    _applyStageTone() {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const st = this._stageLevel || 0;
      const baseGrit = this._engineProfile ? this._engineProfile.grit : 0.16;
      const gritAdd = st === 0 ? 0 : (st === 1 ? 0.04 : (st === 2 ? 0.10 : 0.15));
      const bodyDb  = st === 0 ? 6.5 : (st === 1 ? 7.6 : (st === 2 ? 9.8 : 11.4));
      const subGain = st === 0 ? 0.72 : (st === 1 ? 0.76 : (st === 2 ? 0.82 : 0.86));
      if (this.gHarmonic) this.gHarmonic.gain.setTargetAtTime(baseGrit + gritAdd, now, 0.06);
      if (this.engBody) this.engBody.gain.setTargetAtTime(bodyDb, now, 0.06);
      if (this.gSub) this.gSub.gain.setTargetAtTime(subGain, now, 0.06);
    }

    setStageLevel(stageNum) {
      this._stageLevel = Math.max(0, Math.min(3, Math.floor(Number(stageNum) || 0)));
      if (this.ready && this.ctx) this._applyStageTone();
    }

    setEngineProfile(carDef) {
      if (!carDef) return;
      this._engineProfile = {
        pitch: carDef.enginePitch || 1.0,
        grit: carDef.engineGrit !== undefined ? carDef.engineGrit : 0.16,
        cutoff: carDef.engineCutoff || 1.0
      };
      if (this.ready && this.ctx) this._applyStageTone();
    }

    // Gear- & RPM-Proportional Warm Lowpass Synthetic Engine
    updateEngine(rpm, speedKmh, throttle, gear, acLevel, nitroActive, screechIntensity, topSpeedKmh = 235) {
      if (!this.ready || !this.ctx) return;
      const now = this.ctx.currentTime;
      const gIdx = Math.max(1, Math.min(6, gear < 1 ? 1 : gear));
      const rpmNorm = Math.max(0, Math.min(1.12, (rpm - 850) / 5750));
      const maxSpd = Math.max(140, topSpeedKmh || 235);
      const spdNorm = Math.max(0, Math.min(1.20, speedKmh / maxSpd));
      const prof = this._engineProfile || { pitch: 1.0, grit: 0.16, cutoff: 1.0 };

      // Firing frequency directly proportional to engine RPM + per-vehicle character
      const gearPitchFactor = 1.0 + (gIdx - 1) * 0.028;
      const nitroFactor = nitroActive ? 1.12 : 1.0;
      const primaryHz = (62 + rpmNorm * 134) * gearPitchFactor * nitroFactor * prof.pitch;

      this.oscPrimary.frequency.setTargetAtTime(primaryHz, now, 0.04);
      this.oscSub.frequency.setTargetAtTime(primaryHz * 0.5, now, 0.04);
      this.oscHarmonic.frequency.setTargetAtTime(primaryHz * 1.5 + 0.7, now, 0.04);

      // Warm 24dB/oct cascaded lowpass filter opens smoothly on throttle & high RPM (deeper/richer on STG 2 & STG 3)
      const st = this._stageLevel || 0;
      const stageCutoffMult = st === 0 ? 1.0 : (st === 1 ? 1.06 : (st === 2 ? 1.15 : 1.24));
      const stageIntakeMult = st === 0 ? 1.0 : (st === 1 ? 1.16 : (st === 2 ? 1.42 : 1.65));
      const targetCutoff = (175 + rpmNorm * 380 + throttle * 210 + (gIdx - 1) * 24 + (nitroActive ? 220 : 0)) * prof.cutoff * stageCutoffMult;
      this.engLp1.frequency.setTargetAtTime(targetCutoff, now, 0.055);
      this.engLp2.frequency.setTargetAtTime(targetCutoff * 1.32, now, 0.055);

      // Subtle dip during clutch shift transition so gear changes feel tactile & organic (clock-based, refresh-rate independent)
      const shiftDip = now < this._shiftDipUntil ? 0.72 : 1.0;

      // Calm quiet idle -> smooth progressive swell with RPM, throttle load & speed
      const idleVol = 0.13 + st * 0.008;
      const loadVol = (Math.pow(Math.min(1.05, rpmNorm), 1.15) * (0.28 + st * 0.015) + throttle * 0.12 + spdNorm * 0.08 + (nitroActive ? 0.08 : 0));
      this.engOut.gain.setTargetAtTime(Math.min(0.66, (idleVol + loadVol) * shiftDip), now, 0.055);

      // Air-intake / turbo induction breath under throttle (noticeably deeper & fuller on STG 2 & STG 3)
      const intakeVol = (throttle * 0.045 + rpmNorm * 0.032 + (nitroActive ? 0.04 : 0)) * stageIntakeMult * shiftDip;
      this.intakeGain.gain.setTargetAtTime(Math.max(0.0001, Math.min(0.18, intakeVol)), now, 0.06);
      this.intakeFilter.frequency.setTargetAtTime(190 + rpmNorm * 420 + throttle * 160 + st * 45, now, 0.06);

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

    // Continuous zero-GC Turkish Traffic Police siren modulation
    updatePoliceSiren(active, proximity, nowSec) {
      if (!this.ready || !this.ctx || !this.sirenGain || !this.sirenOsc) return;
      const now = this.ctx.currentTime;
      if (!active || this.muted || this.paused) {
        this.sirenGain.gain.setTargetAtTime(0.0001, now, 0.08);
        return;
      }
      const prox = Math.max(0.18, Math.min(1.0, proximity || 0.5));
      // Alternate hi-lo two-tone (640Hz / 880Hz) with occasional Yelp modulation
      const cycle = (nowSec * 2.4) % 2;
      const freq = cycle < 1 ? 650 : 910;
      this.sirenOsc.frequency.setTargetAtTime(freq, now, 0.035);
      this.sirenFilter.frequency.setTargetAtTime(freq * 1.25, now, 0.04);
      this.sirenGain.gain.setTargetAtTime(0.045 + prox * 0.085, now, 0.07);
    }

    // Exhaust Pop-Bang crackle on downshift / throttle lift (when Pop-Bang upgrade enabled)
    playPopBang(burstCount = 3) {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      const n = Math.max(1, Math.min(4, burstCount));
      for (let i = 0; i < n; i++) {
        const delay = i * 0.072 + Math.random() * 0.028;
        const t0 = now + delay;
        // Low exhaust thump
        const o = this.ctx.createOscillator();
        const og = this.ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(165 + Math.random() * 45, t0);
        o.frequency.exponentialRampToValueAtTime(38, t0 + 0.075);
        og.gain.setValueAtTime(0.34 - i * 0.05, t0);
        og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.085);
        o.connect(og); og.connect(this.master);
        this._autoClean(o, [o, og]);
        o.start(t0); o.stop(t0 + 0.09);

        // Crisp backfire crackle burst
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const flt = this.ctx.createBiquadFilter();
        flt.type = 'bandpass';
        flt.frequency.value = 680 + Math.random() * 420;
        flt.Q.value = 1.6;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.32 - i * 0.04, t0);
        ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.068);
        src.connect(flt); flt.connect(ng); ng.connect(this.master);
        this._autoClean(src, [src, flt, ng]);
        src.start(t0); src.stop(t0 + 0.075);
      }
    }

    // EDS Speed Camera shutter click + warning double-beep
    playRadarFlash() {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      // Camera shutter snap
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'highpass';
      flt.frequency.value = 2400;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.38, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      src.connect(flt); flt.connect(g); g.connect(this.master);
      this._autoClean(src, [src, flt, g]);
      src.start(now); src.stop(now + 0.065);

      // Alert double beep
      [0.05, 0.16].forEach((d, idx) => {
        const o = this.ctx.createOscillator();
        const og = this.ctx.createGain();
        o.type = 'square';
        o.frequency.value = idx === 0 ? 1180 : 940;
        og.gain.setValueAtTime(0.11, now + d);
        og.gain.exponentialRampToValueAtTime(0.0001, now + d + 0.085);
        o.connect(og); og.connect(this.master);
        this._autoClean(o, [o, og]);
        o.start(now + d); o.stop(now + d + 0.095);
      });
    }

    // Uplifting arpeggio chime for Missions, Police Escapes & Achievement Badges
    playRewardChime(isBadge = false) {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      const notes = isBadge ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 739.99, 880.0];
      notes.forEach((freq, i) => {
        const t0 = now + i * 0.075;
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'triangle';
        o.frequency.value = freq;
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.22, t0 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);
        o.connect(g); g.connect(this.master);
        this._autoClean(o, [o, g]);
        o.start(t0); o.stop(t0 + 0.30);
      });
    }

    playGarageClick() {
      if (!this.ready || !this.ctx || this.muted) return;
      const now = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(620, now);
      o.frequency.exponentialRampToValueAtTime(240, now + 0.06);
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
      o.connect(g); g.connect(this.master);
      this._autoClean(o, [o, g]);
      o.start(now); o.stop(now + 0.08);
    }

    // Cigarette deep inhale crackle + heavy exhale whoosh ('X' key)
    playSmokePuff() {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;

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

    // Monster can: short carbonation hiss as it leaves the cupholder, then a few gulps
    playMonsterSip(gulpDelay = 0.95, gulps = 3) {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;

      const hSrc = this.ctx.createBufferSource();
      hSrc.buffer = this.noiseBuf;
      const hFlt = this.ctx.createBiquadFilter();
      hFlt.type = 'highpass';
      hFlt.frequency.value = 3800;
      const hG = this.ctx.createGain();
      hG.gain.setValueAtTime(0.001, now + 0.25);
      hG.gain.linearRampToValueAtTime(0.09, now + 0.30);
      hG.gain.exponentialRampToValueAtTime(0.0001, now + 0.75);
      hSrc.connect(hFlt); hFlt.connect(hG); hG.connect(this.master);
      this._autoClean(hSrc, [hSrc, hFlt, hG]);
      hSrc.start(now + 0.25); hSrc.stop(now + 0.78);

      for (let i = 0; i < gulps; i++) {
        const t = now + gulpDelay + i * 0.30;
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const flt = this.ctx.createBiquadFilter();
        o.type = 'sine';
        o.frequency.setValueAtTime(210, t);
        o.frequency.exponentialRampToValueAtTime(95, t + 0.11);
        flt.type = 'lowpass';
        flt.frequency.value = 700;
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.30, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
        o.connect(flt); flt.connect(g); g.connect(this.master);
        this._autoClean(o, [o, flt, g]);
        o.start(t); o.stop(t + 0.16);
      }
    }

    // Road boost pad: rising whoosh + bright double chime
    playBoostPad() {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.Q.value = 1.6;
      flt.frequency.setValueAtTime(500, now);
      flt.frequency.exponentialRampToValueAtTime(4200, now + 0.45);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.28, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
      src.connect(flt); flt.connect(g); g.connect(this.master);
      this._autoClean(src, [src, flt, g]);
      src.start(now); src.stop(now + 0.58);
      [880, 1320].forEach((f, i) => {
        const o = this.ctx.createOscillator();
        const og = this.ctx.createGain();
        const t = now + 0.05 + i * 0.09;
        o.type = 'triangle';
        o.frequency.setValueAtTime(f, t);
        og.gain.setValueAtTime(0.001, t);
        og.gain.linearRampToValueAtTime(0.14, t + 0.015);
        og.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
        o.connect(og); og.connect(this.master);
        this._autoClean(o, [o, og]);
        o.start(t); o.stop(t + 0.24);
      });
    }

    // Car door: soft latch click when opening, a deep body thud when shutting
    playCarDoor(closing) {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = closing ? 'lowpass' : 'bandpass';
      flt.frequency.value = closing ? 420 : 2600;
      const g = this.ctx.createGain();
      const dur = closing ? 0.28 : 0.09;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(closing ? 0.55 : 0.16, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(flt); flt.connect(g); g.connect(this.master);
      this._autoClean(src, [src, flt, g]);
      src.start(now); src.stop(now + dur + 0.02);
      if (closing) {
        const o = this.ctx.createOscillator();
        const og = this.ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(95, now);
        o.frequency.exponentialRampToValueAtTime(48, now + 0.22);
        og.gain.setValueAtTime(0.001, now);
        og.gain.linearRampToValueAtTime(0.45, now + 0.01);
        og.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
        o.connect(og); og.connect(this.master);
        this._autoClean(o, [o, og]);
        o.start(now); o.stop(now + 0.28);
      }
    }

    // Road slow pad (oil spill): wet skid hiss + falling "wah" tone
    playSlowPad() {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(2400, now);
      flt.frequency.exponentialRampToValueAtTime(300, now + 0.7);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.3, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.75);
      src.connect(flt); flt.connect(g); g.connect(this.master);
      this._autoClean(src, [src, flt, g]);
      src.start(now); src.stop(now + 0.78);
      const o = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(420, now);
      o.frequency.exponentialRampToValueAtTime(90, now + 0.6);
      const of = this.ctx.createBiquadFilter();
      of.type = 'lowpass';
      of.frequency.value = 900;
      og.gain.setValueAtTime(0.001, now);
      og.gain.linearRampToValueAtTime(0.12, now + 0.03);
      og.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
      o.connect(of); of.connect(og); og.connect(this.master);
      this._autoClean(o, [o, of, og]);
      o.start(now); o.stop(now + 0.68);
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

    // Soft warm romantic chime for combined Compliment + Leg Caress action
    playComplimentChime() {
      if (!this.ready || !this.ctx || this.muted || this.paused) return;
      const now = this.ctx.currentTime;
      [587.33, 880.0].forEach((freq, idx) => {
        const t = now + idx * 0.085;
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq, t);
        o.frequency.exponentialRampToValueAtTime(freq * 1.015, t + 0.24);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.11, t + 0.025);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
        o.connect(g); g.connect(this.master);
        this._autoClean(o, [o, g]);
        o.start(t); o.stop(t + 0.30);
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
