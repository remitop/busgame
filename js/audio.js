/**
 * Moteur audio procédural Web Audio API
 * Fonctionne instantanément hors-ligne sur PC et smartphone (sans fichiers MP3 externes)
 */

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.sfxEnabled = true;
    this.musicEnabled = true;
    this.unlocked = false;
    this.musicTimer = null;
    this.musicStep = 0;
  }

  init() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.85;
    this.masterGain.connect(this.ctx.destination);

    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = this.sfxEnabled ? 0.9 : 0;
    this.sfxGain.connect(this.masterGain);

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.musicEnabled ? 0.14 : 0;
    this.musicGain.connect(this.masterGain);
  }

  unlock() {
    this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.unlocked) {
      this.unlocked = true;
      // Silent micro-buffer for iOS unlock
      const buf = this.ctx.createBuffer(1, 1, 22050);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.ctx.destination);
      src.start(0);
      this.startMusicLoop();
    }
  }

  setSfxEnabled(val) {
    this.sfxEnabled = Boolean(val);
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.sfxEnabled ? 0.9 : 0, this.ctx.currentTime, 0.03);
    }
  }

  setMusicEnabled(val) {
    this.musicEnabled = Boolean(val);
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(this.musicEnabled ? 0.14 : 0, this.ctx.currentTime, 0.08);
    }
  }

  _tone({
    freq = 440,
    endFreq = null,
    type = 'sine',
    duration = 0.12,
    volume = 0.25,
    delay = 0,
    attack = 0.008,
    dest = null,
  }) {
    if (!this.ctx || !this.sfxGain) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(dest || this.sfxGain);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  _noise({ duration = 0.12, filterFreq = 1800, filterType = 'bandpass', volume = 0.15, delay = 0 }) {
    if (!this.ctx || !this.sfxGain) return;
    const t0 = this.ctx.currentTime + delay;
    const length = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, t0);
    filter.Q.value = 1.6;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  playClick() {
    if (!this.sfxEnabled) return;
    this._tone({ freq: 620, endFreq: 420, type: 'triangle', duration: 0.055, volume: 0.18 });
  }

  playDispatch() {
    if (!this.sfxEnabled) return;
    // Petit vrombissement sympathique + whoosh
    this._tone({ freq: 145, endFreq: 290, type: 'sawtooth', duration: 0.14, volume: 0.07 });
    this._tone({ freq: 290, endFreq: 520, type: 'triangle', duration: 0.12, volume: 0.14, delay: 0.02 });
    this._noise({ duration: 0.16, filterFreq: 900, filterType: 'bandpass', volume: 0.08, delay: 0.02 });
  }

  playPark() {
    if (!this.sfxEnabled) return;
    this._noise({ duration: 0.08, filterFreq: 2400, filterType: 'highpass', volume: 0.06 });
    this._tone({ freq: 280, endFreq: 190, type: 'sine', duration: 0.07, volume: 0.1 });
  }

  playBlockedHorn() {
    if (!this.sfxEnabled) return;
    const detune = 0.96 + Math.random() * 0.08;
    // Double klaxon cartoon doux ("tut-tut")
    [0, 0.115].forEach((d) => {
      this._tone({ freq: 349.23 * detune, type: 'square', duration: 0.085, volume: 0.055, delay: d });
      this._tone({ freq: 440.0 * detune, type: 'triangle', duration: 0.085, volume: 0.085, delay: d });
    });
    // Petit choc amorti
    this._tone({ freq: 110, endFreq: 55, type: 'sine', duration: 0.09, volume: 0.2 });
  }

  playBoardPop(comboIndex = 0) {
    if (!this.sfxEnabled) return;
    const f = PENTATONIC[comboIndex % PENTATONIC.length];
    this._tone({ freq: f * 0.85, endFreq: f, type: 'sine', duration: 0.11, volume: 0.22 });
    this._tone({ freq: f * 2, type: 'triangle', duration: 0.06, volume: 0.06 });
  }

  playBusFull() {
    if (!this.sfxEnabled) return;
    // Joyeux double-bip + arpège majeur + petit frein à air
    this._tone({ freq: 523.25, type: 'triangle', duration: 0.09, volume: 0.18, delay: 0.0 });
    this._tone({ freq: 659.25, type: 'triangle', duration: 0.09, volume: 0.18, delay: 0.065 });
    this._tone({ freq: 783.99, type: 'triangle', duration: 0.11, volume: 0.2, delay: 0.13 });
    this._tone({ freq: 1046.5, type: 'sine', duration: 0.24, volume: 0.2, delay: 0.195 });
    this._noise({ duration: 0.18, filterFreq: 3200, filterType: 'bandpass', volume: 0.07, delay: 0.12 });
  }

  playIceCrack() {
    if (!this.sfxEnabled) return;
    this._noise({ duration: 0.14, filterFreq: 4200, filterType: 'highpass', volume: 0.16 });
    this._tone({ freq: 1760, endFreq: 1320, type: 'sine', duration: 0.16, volume: 0.12 });
    this._tone({ freq: 2349, endFreq: 1975, type: 'triangle', duration: 0.12, volume: 0.08, delay: 0.03 });
  }

  playMysteryReveal() {
    if (!this.sfxEnabled) return;
    [587.33, 739.99, 880, 1174.66].forEach((f, idx) => {
      this._tone({ freq: f, type: 'sine', duration: 0.18, volume: 0.12, delay: idx * 0.045 });
    });
  }

  playShuffle() {
    if (!this.sfxEnabled) return;
    for (let i = 0; i < 6; i++) {
      this._tone({
        freq: 360 + i * 75,
        endFreq: 420 + i * 80,
        type: 'triangle',
        duration: 0.065,
        volume: 0.12,
        delay: i * 0.045,
      });
    }
    this._noise({ duration: 0.25, filterFreq: 1600, filterType: 'bandpass', volume: 0.07 });
  }

  playVipLift() {
    if (!this.sfxEnabled) return;
    this._tone({ freq: 440, endFreq: 987.77, type: 'sine', duration: 0.26, volume: 0.18 });
    this._tone({ freq: 659.25, endFreq: 1318.5, type: 'triangle', duration: 0.26, volume: 0.1, delay: 0.04 });
    this._noise({ duration: 0.28, filterFreq: 700, filterType: 'bandpass', volume: 0.09 });
  }

  playExtraBay() {
    if (!this.sfxEnabled) return;
    [440, 554.37, 659.25, 880].forEach((f, i) => {
      this._tone({ freq: f, type: 'triangle', duration: 0.15, volume: 0.16, delay: i * 0.055 });
    });
  }

  playVictory() {
    if (!this.sfxEnabled) return;
    const notes = [
      { f: 523.25, d: 0.0, t: 0.14 },
      { f: 659.25, d: 0.1, t: 0.14 },
      { f: 783.99, d: 0.2, t: 0.14 },
      { f: 1046.5, d: 0.32, t: 0.36 },
      { f: 783.99, d: 0.46, t: 0.14 },
      { f: 1046.5, d: 0.58, t: 0.5 },
    ];
    notes.forEach((n) => {
      this._tone({ freq: n.f, type: 'triangle', duration: n.t, volume: 0.22, delay: n.d });
      this._tone({ freq: n.f * 0.5, type: 'sine', duration: n.t, volume: 0.1, delay: n.d });
    });
    this._noise({ duration: 0.14, filterFreq: 3800, filterType: 'highpass', volume: 0.08, delay: 0.32 });
  }

  playGameOver() {
    if (!this.sfxEnabled) return;
    const notes = [
      { f: 349.23, e: 329.63, d: 0.0, t: 0.22 },
      { f: 311.13, e: 293.66, d: 0.22, t: 0.22 },
      { f: 261.63, e: 215.0, d: 0.46, t: 0.45 },
    ];
    notes.forEach((n) => {
      this._tone({ freq: n.f, endFreq: n.e, type: 'sawtooth', duration: n.t, volume: 0.06, delay: n.d });
      this._tone({ freq: n.f, endFreq: n.e, type: 'triangle', duration: n.t, volume: 0.14, delay: n.d });
    });
  }

  startMusicLoop() {
    if (this.musicTimer) return;
    // Boucle lo-fi marimba ensoleillée très douce (C - Am - F - G)
    const chords = [
      [261.63, 329.63, 392.0, 523.25],
      [220.0, 261.63, 329.63, 440.0],
      [174.61, 220.0, 261.63, 349.23],
      [196.0, 246.94, 293.66, 392.0],
    ];
    const pattern = [0, 2, 1, 3, 2, 1, 3, 2];
    const bassPattern = [0, -1, -1, -1, 0, -1, 2, -1];

    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicEnabled || this.ctx.state !== 'running') return;
      const chordIdx = Math.floor(this.musicStep / 8) % chords.length;
      const stepInBar = this.musicStep % 8;
      const chord = chords[chordIdx];

      const noteIdx = pattern[stepInBar];
      this._tone({
        freq: chord[noteIdx] * (stepInBar === 3 || stepInBar === 7 ? 2 : 1),
        type: 'sine',
        duration: 0.24,
        volume: 0.24,
        dest: this.musicGain,
      });

      const bIdx = bassPattern[stepInBar];
      if (bIdx >= 0) {
        this._tone({
          freq: chord[bIdx] * 0.5,
          type: 'triangle',
          duration: 0.34,
          volume: 0.26,
          dest: this.musicGain,
        });
      }
      this.musicStep++;
    }, 310);
  }

  stopMusicLoop() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }
}
