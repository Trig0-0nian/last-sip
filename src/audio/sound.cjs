'use strict';

// Every sound is synthesised, so there are no audio files to load. Each voice
// is written against a plain AudioContext, which also lets the demo video
// render the same sounds offline.

function noiseBuffer(ctx) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 12345;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    data[i] = seed / 1073741824 - 1;
  }
  return buffer;
}

function envelope(ctx, out, at, peak, attack, decay) {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  gain.connect(out);
  return gain;
}

function hiss(ctx, out, noise, at, { type, freq, q = 1, peak, decay, offset = 0 }) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;
  src.connect(filter);
  filter.connect(envelope(ctx, out, at, peak, 0.004, decay));
  src.start(at, offset % 0.7, decay + 0.05);
}

function tone(ctx, out, at, { wave = 'sine', from, to = from, peak, decay, attack = 0.004 }) {
  const osc = ctx.createOscillator();
  osc.type = wave;
  osc.frequency.setValueAtTime(from, at);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, at + decay);
  osc.connect(envelope(ctx, out, at, peak, attack, decay));
  osc.start(at);
  osc.stop(at + attack + decay + 0.03);
}

// name, strength 0..1, a number that varies the voice
function play(ctx, out, noise, name, strength, variant, at) {
  const v = ((variant % 17) + 17) % 17;
  const wobble = 1 + (v - 8) * 0.018;
  const s = 0.25 + strength * 0.75;
  switch (name) {
    case 'paper':
      hiss(ctx, out, noise, at, { type: 'bandpass', freq: 3400 * wobble, q: 0.8, peak: 0.16 * s, decay: 0.09, offset: v * 0.04 });
      break;
    case 'cardboard':
      tone(ctx, out, at, { from: 130 * wobble, to: 70, peak: 0.3 * s, decay: 0.12 });
      hiss(ctx, out, noise, at, { type: 'lowpass', freq: 900, peak: 0.16 * s, decay: 0.07, offset: v * 0.03 });
      break;
    case 'plastic':
      tone(ctx, out, at, { from: 430 * wobble, to: 290, peak: 0.17 * s, decay: 0.09 });
      hiss(ctx, out, noise, at, { type: 'highpass', freq: 2600, peak: 0.06 * s, decay: 0.025, offset: v * 0.05 });
      break;
    case 'metal':
      for (const [f, g] of [[1830, 0.09], [2760, 0.06], [4180, 0.035]]) {
        tone(ctx, out, at, { from: f * wobble, peak: g * s, decay: 0.22 });
      }
      break;
    case 'cup':
      tone(ctx, out, at, { wave: 'triangle', from: 760 * wobble, to: 520, peak: 0.14 * s, decay: 0.07 });
      break;
    case 'food':
      hiss(ctx, out, noise, at, { type: 'lowpass', freq: 480 * wobble, peak: 0.28 * s, decay: 0.11, offset: v * 0.02 });
      break;
    case 'film':
      for (let i = 0; i < 3; i++) {
        hiss(ctx, out, noise, at + i * 0.018, { type: 'highpass', freq: 5200, peak: 0.07 * s, decay: 0.018, offset: v * 0.03 + i * 0.1 });
      }
      break;
    case 'soak':
      tone(ctx, out, at, { from: 720 + v * 52, to: 1320 + v * 60, peak: 0.035, decay: 0.055 });
      break;
    case 'drain':
      tone(ctx, out, at, { from: 260 + v * 18, to: 560 + v * 26, peak: 0.09, decay: 0.08 });
      break;
    case 'grab':
      tone(ctx, out, at, { wave: 'triangle', from: 300, to: 420, peak: 0.08, decay: 0.05 });
      break;
    case 'scale':
      tone(ctx, out, at, { from: 175 * wobble, to: 120, peak: 0.24, decay: 0.09 });
      tone(ctx, out, at, { from: 1150 + v * 45, peak: 0.045, decay: 0.07 });
      break;
    case 'reject':
      hiss(ctx, out, noise, at, { type: 'lowpass', freq: 340 * wobble, peak: 0.24, decay: 0.14, offset: v * 0.02 });
      break;
    case 'rain':
      // A short wash of rain: many soft taps under a band of noise.
      hiss(ctx, out, noise, at, { type: 'bandpass', freq: 1800, q: 0.6, peak: 0.1, decay: 1.6, offset: v * 0.03 });
      for (let i = 0; i < 18; i++) {
        hiss(ctx, out, noise, at + i * 0.07 + (i % 3) * 0.013, { type: 'highpass', freq: 3800 + ((i * 431) % 1600), peak: 0.035, decay: 0.02, offset: i * 0.04 });
      }
      break;
    case 'slip':
      for (let i = 0; i < 14; i++) {
        hiss(ctx, out, noise, at + i * 0.036, { type: 'bandpass', freq: 2100, q: 3, peak: 0.09, decay: 0.02, offset: i * 0.05 });
      }
      break;
    default:
      break;
  }
}

const FAMILY_VOICE = { paper: 'paper', cup: 'cup', plastic: 'plastic', metal: 'metal', food: 'food', film: 'film' };

const MIN_GAP = { soak: 0.07, drain: 0.05, paper: 0.045 };

class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.last = {};
    this.count = 0;
    this.listener = null; // the video recorder hooks in here
  }

  unlock() {
    if (this.muted) return;
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.noise = noiseBuffer(this.ctx);
      this.out = this.ctx.createDynamicsCompressor();
      this.out.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setMuted(muted) {
    this.muted = muted;
    if (muted && this.ctx) this.ctx.suspend().catch(() => {});
    else this.unlock();
  }

  emit(name, strength = 0.6) {
    this.count++;
    if (this.listener) this.listener(name, strength, this.count);
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - (this.last[name] || 0) < (MIN_GAP[name] || 0.03)) return;
    this.last[name] = now;
    play(this.ctx, this.out, this.noise, name, strength, this.count, now + 0.005);
  }

  // Turns what happened in the world this frame into sound.
  world(events) {
    for (const e of events) {
      if (e.kind === 'hit') {
        this.emit(e.family === 'paper' && e.strength > 0.5 ? 'cardboard' : FAMILY_VOICE[e.family], e.strength);
      } else this.emit(e.kind);
    }
  }
}

module.exports = { Sound, play, noiseBuffer };
