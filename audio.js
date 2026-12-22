// Procedural Web Audio sound engine: chiptune BGM + SFX, no audio asset files.
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.noiseBuffer = null;
    this.volume = 0.5;
    this.muted = false;
    this.musicTimer = null;
    this.musicPlaying = false;
    this.step = 0;
    this.nextNoteTime = 0;
  }

  ensureContext() {
    if (this.ctx) return true;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
    } catch (e) {
      return false;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.master.connect(this.ctx.destination);

    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = 0.42;
    this.musicBus.connect(this.master);

    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.master);

    const length = this.ctx.sampleRate * 0.5;
    this.noiseBuffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return true;
  }

  unlock() {
    if (!this.ensureContext()) return false;
    if (this.ctx.state === "suspended") {
      const resumed = this.ctx.resume();
      if (resumed && typeof resumed.catch === "function") resumed.catch(() => {});
    }
    return true;
  }

  effectiveVolume() {
    return this.muted ? 0 : this.volume;
  }

  setVolume(value) {
    const v = Number(value);
    this.volume = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.effectiveVolume(), this.ctx.currentTime, 0.03);
    }
    return this.volume;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.effectiveVolume(), this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  toneAt(freq, type, time, duration, vol, dest) {
    if (!this.ctx || !freq) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type || "square";
    osc.frequency.setValueAtTime(freq, time);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(gain);
    gain.connect(dest || this.sfxBus);
    osc.start(time);
    osc.stop(time + duration + 0.03);
  }

  slideTone(fromFreq, toFreq, type, duration, vol, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(fromFreq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(toFreq, 1), t + duration);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + duration + 0.03);
  }

  noiseAt(time, duration, vol, filterFreq, dest) {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = filterFreq || 1200;
    filter.Q.value = 0.8;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest || this.sfxBus);
    src.start(time);
    src.stop(time + duration + 0.03);
  }

  // 32-step cheerful chiptune loop (C major), 0 = rest.
  melody() {
    const C5 = 523.25, D5 = 587.33, E5 = 659.25, F5 = 698.46, G5 = 783.99, A5 = 880.0;
    const C6 = 1046.5, G4 = 392.0, A4 = 440.0, B4 = 493.88, E4 = 329.63, F4 = 349.23;
    return [
      C5, E5, G5, E5, A4, C5, E5, C5,
      F4, A4, C5, A4, G4, B4, D5, B4,
      C5, E5, G5, A5, G5, E5, C5, 0,
      D5, E5, F5, E5, C6, G5, E5, 0,
    ];
  }

  bassRoots() {
    return [130.81, 98.0, 110.0, 87.31]; // C3 G2 A2 F2
  }

  scheduleStep(step, time) {
    const lead = this.melody()[step % 32];
    if (lead) this.toneAt(lead, "square", time, 0.16, 0.1, this.musicBus);
    if (step % 4 === 0) {
      const root = this.bassRoots()[Math.floor(step / 4) % 4];
      this.toneAt(root, "triangle", time, 0.32, 0.16, this.musicBus);
      this.toneAt(root * 2, "sine", time, 0.2, 0.05, this.musicBus);
    }
    if (step % 2 === 1) this.noiseAt(time, 0.03, 0.02, 6000, this.musicBus);
  }

  startMusic() {
    if (this.musicPlaying) return true;
    if (!this.unlock()) return false;
    this.musicPlaying = true;
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(0.42, this.ctx.currentTime, 0.03);
    this.step = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.08;
    this.musicTimer = setInterval(() => {
      if (!this.ctx) return;
      while (this.nextNoteTime < this.ctx.currentTime + 0.28) {
        this.scheduleStep(this.step, this.nextNoteTime);
        this.step += 1;
        this.nextNoteTime += 0.21;
      }
    }, 80);
    return true;
  }

  stopMusic() {
    this.musicPlaying = false;
    if (this.ctx && this.musicBus) {
      this.musicBus.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.03);
    }
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  uiClick() {
    if (!this.ctx) return;
    this.toneAt(700, "square", this.ctx.currentTime, 0.07, 0.08);
  }

  pickup(combo = 1) {
    if (!this.ctx) return;
    const base = 620 * Math.pow(1.059, Math.min(combo - 1, 6));
    const t = this.ctx.currentTime;
    this.toneAt(base, "sine", t, 0.09, 0.16);
    this.toneAt(base * 1.5, "sine", t + 0.06, 0.12, 0.16);
  }

  heart() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.toneAt(f, "triangle", t + i * 0.07, 0.12, 0.16));
  }

  doorUnlock() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noiseAt(t, 0.12, 0.08, 500);
    [392.0, 523.25, 659.25].forEach((f, i) => this.toneAt(f, "square", t + 0.05 + i * 0.08, 0.14, 0.12));
  }

  hurt() {
    if (!this.ctx) return;
    this.slideTone(280, 70, "sawtooth", 0.28, 0.2);
    this.noiseAt(this.ctx.currentTime, 0.18, 0.14, 700);
  }

  alert() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.toneAt(220, "square", t, 0.12, 0.18);
    this.toneAt(185, "square", t + 0.12, 0.16, 0.18);
    this.noiseAt(t, 0.2, 0.06, 900);
  }

  rustle() {
    if (!this.ctx) return;
    this.noiseAt(this.ctx.currentTime, 0.22, 0.16, 2600);
    this.noiseAt(this.ctx.currentTime + 0.08, 0.14, 0.1, 1800);
  }

  jingle(notes, stepDur = 0.13, type = "square") {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    notes.forEach((f, i) => this.toneAt(f, type, t + i * stepDur, stepDur * 1.4, 0.15));
  }

  levelComplete() {
    this.jingle([523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5], 0.12);
  }

  gameOver() {
    this.jingle([392.0, 349.23, 329.63, 261.63], 0.22, "triangle");
  }

  victory() {
    this.jingle([523.25, 523.25, 523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5], 0.14);
  }
}

globalThis.SoundEngine = SoundEngine;
