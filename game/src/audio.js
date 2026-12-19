// audio.js — tiny WebAudio synth: engine hum, gate chime, stall horn, touchdown thump.
// Everything is oscillators and filtered noise; no audio files, works offline.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.propOsc = null;
  }

  // Browsers only allow audio after a user gesture, so we build the graph lazily.
  wake() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(this.ctx.destination);

    // Engine: a low sawtooth through a muffling lowpass, pitch follows throttle.
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 62;
    const muffle = this.ctx.createBiquadFilter();
    muffle.type = 'lowpass'; muffle.frequency.value = 420; muffle.Q.value = 2;
    this.engineGain = this.ctx.createGain(); this.engineGain.gain.value = 0.0;
    this.engineOsc.connect(muffle).connect(this.engineGain).connect(this.master);
    this.engineOsc.start();

    // Propeller chop: a square wave an octave-ish above, quieter, adds the putter.
    this.propOsc = this.ctx.createOscillator();
    this.propOsc.type = 'square';
    this.propOsc.frequency.value = 124;
    const propGain = this.ctx.createGain(); propGain.gain.value = 0.012;
    this.propOsc.connect(propGain).connect(this.master);
    this.propOsc.start();
    this.propGain = propGain;
  }

  setEngine(throttle, speedKt, running) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = running ? 52 + throttle * 58 + speedKt * 0.12 : 0;
    this.engineOsc.frequency.setTargetAtTime(Math.max(base, 1), t, 0.08);
    this.propOsc.frequency.setTargetAtTime(Math.max(base * 2.02, 1), t, 0.08);
    this.engineGain.gain.setTargetAtTime(running ? 0.05 + throttle * 0.075 : 0, t, 0.1);
    this.propGain.gain.setTargetAtTime(running ? 0.008 + throttle * 0.02 : 0, t, 0.1);
  }

  blip(freqA, freqB, dur, gain, type = 'sine') {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqA, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(freqB, 1), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  gateChime(perfect) {
    // A rising two-note chime; a dead-center gate gets a third sparkle note.
    this.blip(880, 880, 0.16, 0.16);
    setTimeout(() => this.blip(1318, 1318, 0.22, 0.16), 90);
    if (perfect) setTimeout(() => this.blip(1760, 1760, 0.3, 0.14), 190);
  }

  missBuzz() { this.blip(196, 147, 0.28, 0.12, 'triangle'); }
  stallHorn() { this.blip(740, 740, 0.14, 0.07, 'square'); }
  gustWhoosh() { this.blip(300, 90, 0.5, 0.05, 'sawtooth'); }

  thump(hard) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const len = 0.25;
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = this.ctx.createBufferSource(); src.buffer = buffer;
    const low = this.ctx.createBiquadFilter(); low.type = 'lowpass';
    low.frequency.value = hard ? 900 : 380;
    const g = this.ctx.createGain(); g.gain.value = hard ? 0.5 : 0.28;
    src.connect(low).connect(g).connect(this.master);
    src.start(t);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }
}
