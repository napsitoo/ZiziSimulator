// Procedural Goofy Parisian Musette + 3 Real TikTok Dance Tracks with Live Web Audio FFT Beat Analyser

export const DANCE_TRACKS = [
  {
    id: 'allo-doudou',
    key: '1',
    name: 'Allô Doudou',
    caption: 'ALLÔ DOUDOU',
    spoken: 'Allô Doudou ?',
    audioFile: './audio/allo-doudou.mp3',
    duration: 11.85,
    bpm: 135,
    notes: [523, 0, 659, 587, 523, 659, 784, 659],
    bass: [131, 0, 131, 196, 147, 0, 147, 196]
  },
  {
    id: 'hush-hush',
    key: '2',
    name: 'Hush Hush Hush',
    caption: 'HUSH HUSH HUSH',
    spoken: 'Hush, hush, hush !',
    audioFile: './audio/hush-hush.mp3',
    duration: 10.0,
    bpm: 165,
    notes: [330, 0, 330, 0, 392, 0, 494, 440],
    bass: [82, 0, 82, 0, 98, 0, 110, 0]
  },
  {
    id: 'jalousie',
    key: '3',
    name: 'Ça me jalousait',
    caption: 'ÇA ME JALOUSAIT',
    spoken: 'Je pensais que ça m appréciait, mais ça me jalousait !',
    audioFile: './audio/jalousie.mp3',
    duration: 6.2,
    bpm: 118,
    notes: [440, 523, 659, 622, 659, 0, 523, 440],
    bass: [110, 0, 110, 110, 87, 0, 87, 98]
  }
];

export class GoofyAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.musicEnabled = true;
    this.engineOsc = null;
    this.engineGain = null;
    this.rotorOsc = null;
    this.rotorGain = null;
    this.sirenOsc = null;
    this.sirenGain = null;

    this.analyser = null;
    this.freqData = null;
    this.mediaSource = null;

    this.musicTimer = null;
    this.danceTimer = null;
    this.danceAudioEl = null;
    this.isDancing = false;
    this.step = 0;
    this.tempoBoost = 1.0;
    this.playing = false;
    this.smoothBass = 0;
    this.smoothMid = 0;
    this.smoothHigh = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();

    this.master = this.ctx.createDynamicsCompressor();
    this.master.threshold.value = -14;
    this.master.ratio.value = 4;
    this.master.connect(this.ctx.destination);

    // Real-time FFT Analyser for beat-synced TikTok dances!
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.62;
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

    // Car engine
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 290;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(flt); flt.connect(this.engineGain); this.engineGain.connect(this.master);
    this.engineOsc.start();

    // Zizicoptère rotor chop
    this.rotorOsc = this.ctx.createOscillator();
    this.rotorOsc.type = 'triangle';
    this.rotorOsc.frequency.value = 34;
    this.rotorGain = this.ctx.createGain();
    this.rotorGain.gain.value = 0;
    this.rotorOsc.connect(this.rotorGain); this.rotorGain.connect(this.master);
    this.rotorOsc.start();

    // French Police Pin-Pon Siren
    this.sirenOsc = this.ctx.createOscillator();
    this.sirenOsc.type = 'triangle';
    this.sirenGain = this.ctx.createGain();
    this.sirenGain.gain.value = 0;
    this.sirenOsc.connect(this.sirenGain); this.sirenGain.connect(this.master);
    this.sirenOsc.start();
  }

  startMusic() {
    this.init();
    if (this.musicTimer) return;
    this.playing = true;
    const scheduleTick = () => {
      if (!this.playing) return;
      if (this.ctx && !this.muted && this.musicEnabled && !this.isDancing && this.ctx.state === 'running') {
        this.playGoofyStep(this.step);
        this.step = (this.step + 1) % 32;
      }
      this.musicTimer = setTimeout(scheduleTick, Math.round(165 / this.tempoBoost));
    };
    scheduleTick();
  }

  stopDanceAudio() {
    this.isDancing = false;
    this.smoothBass = 0;
    this.smoothMid = 0;
    this.smoothHigh = 0;
    if (this.danceTimer) {
      clearTimeout(this.danceTimer);
      this.danceTimer = null;
    }
    if (this.danceAudioEl) {
      this.danceAudioEl.pause();
      this.danceAudioEl.currentTime = 0;
      this.danceAudioEl = null;
    }
    if (this.mediaSource) {
      try { this.mediaSource.disconnect(); } catch {}
      this.mediaSource = null;
    }
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
  }

  // Play real audio file piped through Web Audio AnalyserNode for millisecond beat-reactive animations!
  startDanceTrack(track, customUrl = null) {
    this.init();
    this.stopDanceAudio();
    if (this.muted) return;
    this.isDancing = true;

    const srcUrl = customUrl || track.audioFile;
    if (srcUrl) {
      const el = new Audio(srcUrl);
      el.crossOrigin = 'anonymous';
      el.volume = 0.95;
      this.danceAudioEl = el;

      if (this.ctx && this.analyser) {
        try {
          this.mediaSource = this.ctx.createMediaElementSource(el);
          this.mediaSource.connect(this.analyser);
          this.analyser.connect(this.master);
        } catch {
          // Fallback: play element directly without analyser graph if browser restricts
        }
      }

      el.play().catch(() => {
        if (!this.isDancing || this.muted) return;
        this.playDanceSynthLoop(track);
      });
      return;
    }

    this.playDanceSynthLoop(track);
  }

  // Live FFT beat metrics (0..1 bass/mid/high + exact playback currentTime)
  getDanceMetrics(fallbackElapsed) {
    const currentTime = (this.danceAudioEl && !Number.isNaN(this.danceAudioEl.currentTime) && this.danceAudioEl.currentTime > 0)
      ? this.danceAudioEl.currentTime
      : fallbackElapsed;

    let rawBass = 0, rawMid = 0, rawHigh = 0;
    if (this.analyser && this.freqData && this.isDancing && !this.muted) {
      this.analyser.getByteFrequencyData(this.freqData);
      for (let i = 0; i < 8; i++) rawBass += this.freqData[i];
      for (let i = 8; i < 28; i++) rawMid += this.freqData[i];
      for (let i = 28; i < 64; i++) rawHigh += this.freqData[i];
      rawBass /= (8 * 255);
      rawMid /= (20 * 255);
      rawHigh /= (36 * 255);
    }

    // If audio is muted or analyser returns 0 (e.g. headless autoplay block), synthesize rhythmic fallback pulse
    if (rawBass < 0.01 && rawMid < 0.01) {
      const pulse = Math.pow(Math.max(0, Math.sin(currentTime * 14.0)), 2);
      rawBass = 0.25 + pulse * 0.65;
      rawMid = 0.2 + Math.abs(Math.cos(currentTime * 9.0)) * 0.45;
      rawHigh = 0.15 + Math.abs(Math.sin(currentTime * 19.0)) * 0.4;
    }

    this.smoothBass += (rawBass - this.smoothBass) * 0.42;
    this.smoothMid += (rawMid - this.smoothMid) * 0.35;
    this.smoothHigh += (rawHigh - this.smoothHigh) * 0.35;

    // Sharp punchy kick detector when bass spikes above average
    const kick = Math.max(0, Math.min(1, (rawBass - 0.38) * 2.2));
    return {
      currentTime,
      bass: this.smoothBass,
      mid: this.smoothMid,
      high: this.smoothHigh,
      kick
    };
  }

  playDanceSynthLoop(track) {
    let idx = 0;
    const stepMs = Math.round((60 / track.bpm / 2) * 1000);
    const tick = () => {
      if (!this.isDancing || this.muted || !this.ctx) return;
      const t = this.ctx.currentTime;
      const note = track.notes[idx % track.notes.length];
      const bass = track.bass[idx % track.bass.length];
      if (idx % 4 === 0) {
        const ko = this.ctx.createOscillator(), kg = this.ctx.createGain();
        ko.type = 'sine'; ko.frequency.setValueAtTime(140, t); ko.frequency.exponentialRampToValueAtTime(42, t + 0.14);
        kg.gain.setValueAtTime(0.22, t); kg.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        ko.connect(kg); kg.connect(this.master); ko.start(t); ko.stop(t + 0.19);
      }
      if (note > 0) {
        const o = this.ctx.createOscillator(), g = this.ctx.createGain();
        o.type = 'sawtooth'; o.frequency.setValueAtTime(note, t);
        g.gain.setValueAtTime(0.07, t); g.gain.exponentialRampToValueAtTime(0.001, t + stepMs / 1000 * 0.9);
        o.connect(g); g.connect(this.master); o.start(t); o.stop(t + stepMs / 1000);
      }
      if (bass > 0) {
        const o = this.ctx.createOscillator(), g = this.ctx.createGain();
        o.type = 'triangle'; o.frequency.setValueAtTime(bass, t);
        g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + stepMs / 1000 * 0.95);
        o.connect(g); g.connect(this.master); o.start(t); o.stop(t + stepMs / 1000);
      }
      idx++;
      this.danceTimer = setTimeout(tick, stepMs);
    };
    tick();
  }

  playGoofyStep(s) {
    const t = this.ctx.currentTime;
    const melodyNotes = [
      523.25, 0, 659.25, 587.33, 659.25, 783.99, 659.25, 0,
      880.00, 783.99, 659.25, 587.33, 523.25, 0, 392.00, 0,
      587.33, 0, 698.46, 659.25, 587.33, 523.25, 493.88, 587.33,
      659.25, 783.99, 1046.5, 0, 783.99, 659.25, 523.25, 0
    ];
    const bassNotes = [
      130.81, 0, 196.00, 0, 130.81, 0, 196.00, 0,
      174.61, 0, 220.00, 0, 130.81, 0, 196.00, 0,
      146.83, 0, 196.00, 0, 123.47, 0, 196.00, 0,
      130.81, 0, 196.00, 0, 130.81, 146.83, 164.81, 196.00
    ];
    const chordRoot = (s < 8) ? [261.63, 329.63, 392.0] :
                      (s < 16) ? [220.0, 261.63, 329.63] :
                      (s < 24) ? [196.0, 246.94, 293.66] :
                                 [261.63, 329.63, 392.0];

    const m = melodyNotes[s];
    if (m > 0) {
      [-3.5, 3.5].forEach(det => {
        const o = this.ctx.createOscillator(), g = this.ctx.createGain(), flt = this.ctx.createBiquadFilter();
        o.type = 'sawtooth'; o.frequency.setValueAtTime(m, t); o.detune.value = det;
        flt.type = 'bandpass'; flt.frequency.value = m * 2.1; flt.Q.value = 1.8;
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.032, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.145);
        o.connect(flt); flt.connect(g); g.connect(this.master);
        o.start(t); o.stop(t + 0.16);
      });
    }
    const b = bassNotes[s];
    if (b > 0) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(b * 1.06, t); o.frequency.exponentialRampToValueAtTime(b, t + 0.04);
      g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.17);
    }
    if (s % 2 === 1) {
      chordRoot.forEach(freq => {
        const o = this.ctx.createOscillator(), g = this.ctx.createGain(), flt = this.ctx.createBiquadFilter();
        o.type = 'square'; o.frequency.value = freq;
        flt.type = 'lowpass'; flt.frequency.value = 900;
        g.gain.setValueAtTime(0.012, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
        o.connect(flt); flt.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.09);
      });
    }
  }

  setMuted(m) {
    this.muted = m;
    if (m) {
      this.stopDanceAudio();
      if (this.engineGain) this.engineGain.gain.value = 0;
      if (this.rotorGain) this.rotorGain.gain.value = 0;
      if (this.sirenGain) this.sirenGain.gain.value = 0;
    }
  }

  setMusicEnabled(enabled) { this.musicEnabled = enabled; }

  updateEngine(speedRatio, isHelico, active, boosting = false, policeProximity = 0, timeScale = 1.0) {
    this.tempoBoost = (boosting ? 1.24 : (isHelico ? 1.09 : 1.0)) * Math.max(0.45, timeScale);
    if (!this.ctx || this.muted || !active || this.isDancing) {
      const now = this.ctx ? this.ctx.currentTime : 0;
      if (this.engineGain) this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      if (this.rotorGain) this.rotorGain.gain.setTargetAtTime(0, now, 0.08);
      if (this.sirenGain) this.sirenGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const t = this.ctx.currentTime;
    const pitchScale = 0.55 + 0.45 * timeScale;
    if (isHelico) {
      this.engineGain.gain.setTargetAtTime(0.012, t, 0.08);
      this.engineOsc.frequency.setTargetAtTime((110 + speedRatio * 75) * pitchScale, t, 0.08);
      const pulse = 0.045 + 0.032 * Math.sin(t * 46 * timeScale);
      this.rotorGain.gain.setTargetAtTime(pulse, t, 0.03);
      this.rotorOsc.frequency.setTargetAtTime((34 + speedRatio * 24) * pitchScale, t, 0.08);
    } else {
      this.rotorGain.gain.setTargetAtTime(0, t, 0.08);
      this.engineGain.gain.setTargetAtTime(0.018 + speedRatio * 0.032, t, 0.08);
      this.engineOsc.frequency.setTargetAtTime((56 + speedRatio * 145) * pitchScale, t, 0.06);
    }
    if (policeProximity > 0.05) {
      const pinPon = Math.floor(t * 2.4) % 2 === 0 ? 435 : 580;
      this.sirenOsc.frequency.setTargetAtTime(pinPon * pitchScale, t, 0.02);
      this.sirenGain.gain.setTargetAtTime(policeProximity * 0.026, t, 0.08);
    } else {
      this.sirenGain.gain.setTargetAtTime(0, t, 0.12);
    }
  }

  tone(freq, endFreq, dur, type = 'sine', vol = 0.12, delay = 0) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (endFreq !== null) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }

  playCoin() { this.tone(784, 1318, 0.15, 'sine', 0.13); this.tone(1046, 1568, 0.12, 'triangle', 0.08, 0.05); }
  playRing() { this.tone(440, 880, 0.18, 'triangle', 0.14); this.tone(660, 1320, 0.24, 'sine', 0.12, 0.07); }
  playBoing() { this.tone(160, 620, 0.14, 'sine', 0.16, 0); this.tone(580, 260, 0.12, 'sine', 0.12, 0.12); }
  playSlowMoWhoosh() { this.tone(240, 58, 0.65, 'sine', 0.22); }
  playFireworkPop() {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    // Soft muffled punch + subtle crackle so it doesn't overpower the TikTok track
    this.tone(180, 48, 0.22, 'sine', 0.065);
    const len = Math.floor(this.ctx.sampleRate * 0.14);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800;
    const g = this.ctx.createGain(); g.gain.value = 0.045;
    src.connect(bp); bp.connect(g); g.connect(this.master);
    src.start(t);
  }

  playSparksCrash() { this.tone(140, 42, 0.28, 'sawtooth', 0.16); this.tone(920, 220, 0.22, 'triangle', 0.10, 0.03); }
  playPinHit() { this.tone(240 + Math.random() * 140, 90, 0.18, 'square', 0.08); this.tone(540, 260, 0.12, 'triangle', 0.08); }
  playSwitch(toHelico) { this.tone(toHelico ? 220 : 620, toHelico ? 740 : 190, 0.22, 'triangle', 0.13); }
  playHorn() {
    this.tone(311, 345, 0.12, 'sawtooth', 0.08, 0); this.tone(392, 430, 0.12, 'sawtooth', 0.08, 0);
    this.tone(345, 290, 0.18, 'sawtooth', 0.08, 0.14); this.tone(430, 360, 0.18, 'sawtooth', 0.08, 0.14);
  }
  playJumpscare() { this.init(); [110, 155, 290, 466].forEach(f => this.tone(f, f * 1.9, 0.9, 'sawtooth', 0.11)); }
  playVictory() { [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, f, 0.28, 'triangle', 0.12, i * 0.1)); }
}
