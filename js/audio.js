(function (MM) {
  'use strict';

  // Tiny procedural SFX/music: no assets, no network. Created on first user input.
  class AudioFX {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.engine = null;
      this.nitro = null;
      this.water = null;
      this.sand = null;
      this.music = null;
      this.enabled = true;
      this.musicEnabled = true;
      this._musicTimer = 0;
      this._step = 0;
    }

    ensure() {
      if (this.ctx || !this.enabled) return;
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = this.ctx = new Ctx();
      const master = this.master = ctx.createGain();
      master.gain.value = 0.72;
      master.connect(ctx.destination);

      // Engine: smoother body (triangle) + low thump. Kept soft to avoid buzz.
      const engGain = ctx.createGain(); engGain.gain.value = 0.0;
      const engFilter = ctx.createBiquadFilter(); engFilter.type = 'lowpass'; engFilter.frequency.value = 280; engFilter.Q.value = 0.7;
      const body = ctx.createOscillator(); body.type = 'triangle'; body.frequency.value = 70;
      const sub = ctx.createOscillator(); sub.type = 'sine'; sub.frequency.value = 42;
      const bodyG = ctx.createGain(); bodyG.gain.value = 0.08;
      const subG = ctx.createGain(); subG.gain.value = 0.10;
      body.connect(bodyG).connect(engFilter);
      sub.connect(subG).connect(engFilter);
      engFilter.connect(engGain).connect(master);
      body.start(); sub.start();
      this.engine = { gain: engGain, body, sub, filter: engFilter };

      // Nitro: noisy roar.
      const nBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const nd = nBuf.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      const nSrc = ctx.createBufferSource(); nSrc.buffer = nBuf; nSrc.loop = true;
      const nBp = ctx.createBiquadFilter(); nBp.type = 'bandpass'; nBp.frequency.value = 900; nBp.Q.value = 0.8;
      const nLp = ctx.createBiquadFilter(); nLp.type = 'lowpass'; nLp.frequency.value = 2400;
      const nGain = ctx.createGain(); nGain.gain.value = 0.0;
      nSrc.connect(nBp).connect(nLp).connect(nGain).connect(master);
      nSrc.start();
      this.nitro = { gain: nGain, bp: nBp };

      // Water hiss.
      const wBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const wd = wBuf.getChannelData(0);
      for (let i = 0; i < wd.length; i++) wd[i] = Math.random() * 2 - 1;
      const wSrc = ctx.createBufferSource(); wSrc.buffer = wBuf; wSrc.loop = true;
      const wHp = ctx.createBiquadFilter(); wHp.type = 'highpass'; wHp.frequency.value = 1200;
      const wLp = ctx.createBiquadFilter(); wLp.type = 'lowpass'; wLp.frequency.value = 5200;
      const wGain = ctx.createGain(); wGain.gain.value = 0.0;
      wSrc.connect(wHp).connect(wLp).connect(wGain).connect(master);
      wSrc.start();
      this.water = { gain: wGain };

      // Sand/grit hiss.
      const sBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const sd = sBuf.getChannelData(0);
      for (let i = 0; i < sd.length; i++) sd[i] = (Math.random() * 2 - 1) * (Math.random() * 0.8);
      const sSrc = ctx.createBufferSource(); sSrc.buffer = sBuf; sSrc.loop = true;
      const sBp = ctx.createBiquadFilter(); sBp.type = 'bandpass'; sBp.frequency.value = 1800; sBp.Q.value = 1.2;
      const sGain = ctx.createGain(); sGain.gain.value = 0.0;
      sSrc.connect(sBp).connect(sGain).connect(master);
      sSrc.start();
      this.sand = { gain: sGain };

      // Original industrial-thriller score bus: loud, punchy and compressed so
      // it is clearly audible over the engine without clipping.
      const mGain = ctx.createGain(); mGain.gain.value = 0.0;
      const mFilter = ctx.createBiquadFilter(); mFilter.type = 'lowpass'; mFilter.frequency.value = 5200;
      const mComp = ctx.createDynamicsCompressor();
      mComp.threshold.value = -14; mComp.knee.value = 8; mComp.ratio.value = 6;
      mComp.attack.value = 0.003; mComp.release.value = 0.14;
      mFilter.connect(mComp).connect(mGain).connect(master);
      const bassLP = ctx.createBiquadFilter(); bassLP.type = 'lowpass';
      bassLP.frequency.value = 760; bassLP.Q.value = 2.4;
      bassLP.connect(mFilter);
      this.music = { gain: mGain, filter: mFilter, bassLP };

      // Ominous detuned sub drone with a slow filter sweep.
      const droneLP = ctx.createBiquadFilter(); droneLP.type = 'lowpass';
      droneLP.frequency.value = 220; droneLP.Q.value = 1.2;
      const droneGain = ctx.createGain(); droneGain.gain.value = 0.0;
      for (const [type, freq, g] of [['sawtooth', 55, 0.10], ['sawtooth', 55.55, 0.10], ['sine', 27.5, 0.16]]) {
        const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
        const og = ctx.createGain(); og.gain.value = g;
        o.connect(og).connect(droneLP); o.start();
      }
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.09;
      const lfoG = ctx.createGain(); lfoG.gain.value = 120;
      lfo.connect(lfoG).connect(droneLP.frequency); lfo.start();
      droneLP.connect(droneGain).connect(mFilter);
      this.music.droneGain = droneGain;
      this.music.droneLP = droneLP;

      // Dissonant minor-second suspense pad (A2 + Bb2 + E3).
      const padBP = ctx.createBiquadFilter(); padBP.type = 'bandpass';
      padBP.frequency.value = 430; padBP.Q.value = 0.8;
      const padGain = ctx.createGain(); padGain.gain.value = 0.0;
      for (const [freq, g] of [[110, 0.05], [116.54, 0.05], [164.81, 0.03]]) {
        const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = freq;
        const og = ctx.createGain(); og.gain.value = g;
        o.connect(og).connect(padBP); o.start();
      }
      padBP.connect(padGain).connect(mFilter);
      this.music.padGain = padGain;
    }

    resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }

    _tone(freq, t, dur, type, gain, dest, slideTo) {
      const ctx = this.ctx; if (!ctx) return;
      const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(dest || this.master);
      o.start(t); o.stop(t + dur + 0.02);
    }

    _noise(t, dur, gain, hp, lp, dest) {
      const ctx = this.ctx; if (!ctx) return;
      const n = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = buf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource(); src.buffer = buf;
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let node = src;
      if (hp) { const f = ctx.createBiquadFilter(); f.type='highpass'; f.frequency.value=hp; node.connect(f); node=f; }
      if (lp) { const f = ctx.createBiquadFilter(); f.type='lowpass'; f.frequency.value=lp; node.connect(f); node=f; }
      node.connect(g).connect(dest || this.master);
      src.start(t); src.stop(t + dur + 0.02);
    }

    // One-shot impacts.
    bump(strength) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      this._noise(t, 0.18, 0.22 * strength, 120, 1800, this.master);
      this._tone(90, t, 0.18, 'sine', 0.22 * strength, this.master, 35);
    }
    land(strength) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      this._noise(t, 0.35, 0.35 * strength, 60, 900, this.master);
      this._tone(70, t, 0.28, 'triangle', 0.18 * strength, this.master, 28);
    }

    // Cinematic tension cues + impacts for the 1 - 2 - 3 - GO! sequence.
    countdown(stage) {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const dest = this.music ? this.music.filter : this.master;
      if (stage === 'GO!') {
        // Sub boom, metallic crash and a driving power chord.
        this._tone(66, t, 0.65, 'sine', 0.65, dest, 28);
        this._noise(t, 0.75, 0.28, 1400, 6500, dest);
        for (const f of [110, 164.81, 220]) this._tone(f, t, 0.55, 'sawtooth', 0.14, dest);
      } else {
        const f = stage === '1' ? 110 : stage === '2' ? 146.83 : 196;
        this._tone(f, t, 0.42, 'triangle', 0.28, dest, f * 0.5);
        // Rising filtered noise swell builds suspense toward the next beat.
        const n = Math.floor(this.ctx.sampleRate * 0.55);
        const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (i / n);
        const src = this.ctx.createBufferSource(); src.buffer = buf;
        const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
        bp.frequency.setValueAtTime(400, t);
        bp.frequency.exponentialRampToValueAtTime(2600, t + 0.55);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.16, t + 0.48);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
        src.connect(bp).connect(g).connect(dest);
        src.start(t); src.stop(t + 0.57);
      }
    }

    // Continuous mix updated per frame.
    update(dt, state) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const spd = Math.min(1, Math.abs(state.speed) / 55);
      const throttle = state.throttle || 0;
      const boost = state.boost || 0;
      // Engine (smooth, not buzzy)
      if (this.engine) {
        const target = (0.010 + spd * 0.06 + Math.max(0, throttle) * 0.018) * (state.paused ? 0 : 1);
        this.engine.gain.gain.setTargetAtTime(target, t, 0.12);
        this.engine.body.frequency.setTargetAtTime(58 + spd * 90 + boost * 35, t, 0.12);
        this.engine.sub.frequency.setTargetAtTime(34 + spd * 40, t, 0.12);
        this.engine.filter.frequency.setTargetAtTime(220 + spd * 700 + boost * 500, t, 0.12);
      }
      // Nitro roar
      if (this.nitro) {
        this.nitro.gain.gain.setTargetAtTime((state.paused ? 0 : boost * 0.22), t, 0.06);
        this.nitro.bp.frequency.setTargetAtTime(700 + boost * 1400, t, 0.08);
      }
      // Water
      if (this.water) {
        const w = state.inWater ? (0.05 + spd * 0.18) : 0.0;
        this.water.gain.gain.setTargetAtTime(state.paused ? 0 : w, t, 0.12);
      }
      // Sand/grit at speed off-road feel (subtle when fast)
      if (this.sand) {
        const s = (state.onSand ? (0.01 + spd * 0.07) : 0.0);
        this.sand.gain.gain.setTargetAtTime(state.paused ? 0 : s, t, 0.12);
      }

      // Original industrial-thriller chase score: ominous drone, dissonant pad,
      // 128 BPM four-on-the-floor kick, snare/clap, hats and a sawtooth bass riff.
      if (this.music) {
        const phase = state.phase || 'race';
        const duck = state.paused ? 0.04 : 1.0;
        const bus = this.musicEnabled
          ? (phase === 'cinematic' ? 0.78 : phase === 'countdown' ? 0.88 : 0.95) * duck : 0.0;
        this.music.gain.gain.setTargetAtTime(bus, t, 0.15);
        this.music.droneGain.gain.setTargetAtTime(
          (this.musicEnabled ? (phase === 'countdown' ? 0.62 : phase === 'cinematic' ? 0.55 : 0.34) : 0) * duck, t, 0.3);
        this.music.padGain.gain.setTargetAtTime(
          (this.musicEnabled ? (phase === 'race' ? 0.24 : 0.40) : 0) * duck, t, 0.3);
        this.music.droneLP.frequency.setTargetAtTime(
          phase === 'countdown' ? 340 : phase === 'race' ? 260 + spd * 180 : 190, t, 0.4);

        this._musicTimer -= dt;
        if (!state.paused && this.musicEnabled && this._musicTimer <= 0) {
          this._musicTimer = 0.234375; // 128 BPM eighth notes
          const step = this._step++;
          const intensity = phase === 'cinematic' ? 0.62 : phase === 'countdown' ? 0.72 : 1.0;
          const dest = this.music.filter;
          const b = step % 8;
          // Driving A-phrygian bass riff.
          const bass = [55, 55, 65.41, 55, 49, 55, 58.27, 51.91];
          const note = bass[b];
          this._tone(note, t, 0.21, 'sawtooth', 0.34 * intensity, this.music.bassLP);
          this._tone(note * 0.5, t, 0.21, 'sine', 0.16 * intensity, this.music.bassLP);
          // Four-on-the-floor kick + transient click.
          if (step % 2 === 0) {
            this._tone(155, t, 0.22, 'sine', 0.90 * intensity, dest, 42);
            this._noise(t, 0.02, 0.10 * intensity, 1800, 6000, dest);
          }
          // Snare / metallic clap on beats 2 & 4.
          if (b === 2 || b === 6) {
            this._noise(t, 0.15, 0.34 * intensity, 900, 7500, dest);
            this._tone(190, t, 0.10, 'triangle', 0.22 * intensity, dest, 120);
          }
          // Offbeat hi-hat.
          if (step % 2 === 1) this._noise(t, 0.035, 0.11 * intensity, 5500, 11000, dest);
          // Staccato industrial synth stab with a minor-second edge.
          if (step % 2 === 0) {
            const chord = [110, 116.54, 130.81, 98][(step >> 2) % 4];
            this._tone(chord, t, 0.18, 'sawtooth', 0.10 * intensity, dest);
            this._tone(chord * 1.006, t, 0.18, 'sawtooth', 0.10 * intensity, dest);
          }
          // Suspense stab / crash every two bars.
          if (step % 16 === 0) {
            this._tone(220, t, 0.42, 'sawtooth', 0.10 * intensity, dest);
            this._tone(233.08, t, 0.42, 'sawtooth', 0.10 * intensity, dest);
            this._noise(t, 0.35, 0.14 * intensity, 1600, 8000, dest);
          }
        }
      }
    }

    setMusicEnabled(on) {
      this.musicEnabled = !!on;
      if (!on && this.music) this.music.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    }

    setEnabled(on) {
      this.enabled = on;
      if (!on && this.ctx) this.ctx.suspend();
      if (on && this.ctx) this.ctx.resume();
    }
  }

  MM.AudioFX = AudioFX;
})(window.MM = window.MM || {});
