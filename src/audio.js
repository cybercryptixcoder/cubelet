// Sound. Every sound is synthesised when audio first unlocks (on the first tap or key press): no audio
// files are downloaded. Two buses feed the master: sound effects (cube clicks, UI ticks) and music
// (the café tracks and the rain outside). Each has its own volume.
import { rng } from './lib/random.js';

const TAU = Math.PI * 2;
const midiHz = (note) => 440 * 2 ** ((note - 69) / 12);

// ---------------------------------------------------------------------------------------------------
// Sound effects

// The click of a turning layer, per finish. Each is a few decaying resonant modes over a short noise burst:
// [frequency Hz, decay s, level].
const CLICKS = {
  plastic: {
    hit: {
      dur: 0.085,
      seed: 91,
      burstMs: 1.9,
      burstGain: 0.55,
      burstLp: 2400,
      lp: 3600,
      modes: [
        [188, 0.05, 1],
        [286, 0.032, 0.5],
        [452, 0.02, 0.33],
        [980, 0.013, 0.2],
        [1520, 0.008, 0.12],
      ],
    },
    settle: {
      dur: 0.11,
      seed: 92,
      burstMs: 2.4,
      burstGain: 0.5,
      burstLp: 2000,
      lp: 3000,
      modes: [
        [152, 0.058, 1],
        [238, 0.04, 0.5],
        [392, 0.024, 0.3],
        [760, 0.014, 0.16],
      ],
    },
  },
  wood: {
    hit: {
      dur: 0.12,
      seed: 93,
      burstMs: 2.8,
      burstGain: 0.42,
      burstLp: 1500,
      lp: 2400,
      modes: [
        [128, 0.062, 1],
        [206, 0.042, 0.45],
        [332, 0.026, 0.3],
        [565, 0.016, 0.16],
        [915, 0.01, 0.09],
      ],
    },
    settle: {
      dur: 0.15,
      seed: 94,
      burstMs: 3.4,
      burstGain: 0.4,
      burstLp: 1250,
      lp: 2000,
      modes: [
        [108, 0.075, 1],
        [176, 0.05, 0.45],
        [286, 0.03, 0.26],
        [470, 0.018, 0.12],
      ],
    },
  },
};

export class Sound {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.ready = false;
    this.plucks = new Map();
    this.material = 'plastic';
    this.volumes = { music: 0.8, sfx: 1 };
  }

  setEnabled(on) {
    this.enabled = on;
    this.applyVolumes();
  }

  setMaterial(finish) {
    this.material = finish === 'wood' ? 'wood' : 'plastic';
  }

  setVolumes({ music, sfx } = {}) {
    if (music != null) this.volumes.music = music;
    if (sfx != null) this.volumes.sfx = sfx;
    this.applyVolumes();
  }

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const sfx = this.enabled ? this.volumes.sfx : 0;
    this.musicBus.gain.setTargetAtTime(this.volumes.music, t, 0.05);
    this.sfx.gain.setTargetAtTime(sfx, t, 0.05);
    this.sfxSend.gain.setTargetAtTime(sfx, t, 0.05);
  }

  // Browsers only allow audio after a user gesture, so the context is created on the first one.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx());
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 14;
    comp.ratio.value = 3;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    this.master.connect(comp);
    comp.connect(ctx.destination);

    const sfx = this.enabled ? this.volumes.sfx : 0;
    this.sfx = ctx.createGain();
    this.sfx.gain.value = sfx;
    this.sfx.connect(this.master);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.volumes.music;
    this.musicBus.connect(this.master);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeIR(2.4, 3.2);
    const wet = ctx.createGain();
    wet.gain.value = 0.7;
    this.reverb.connect(wet);
    wet.connect(this.master);
    this.sfxSend = ctx.createGain();
    this.sfxSend.gain.value = sfx;
    this.sfxSend.connect(this.reverb);

    this.buildBank();
    this.ready = true;
  }

  // An AudioBuffer of `seconds`, filled by fill(channelData, sampleRate, channel).
  buf(seconds, fill, channels = 1) {
    const rate = this.ctx.sampleRate;
    const b = this.ctx.createBuffer(channels, Math.ceil(seconds * rate), rate);
    for (let c = 0; c < channels; c++) fill(b.getChannelData(c), rate, c);
    return b;
  }

  // Scale to a peak and fade out the last few samples (no click at the end).
  static normalize(d, peak) {
    let max = 0;
    for (let i = 0; i < d.length; i++) max = Math.max(max, Math.abs(d[i]));
    if (max > 0) for (let i = 0; i < d.length; i++) d[i] *= peak / max;
    const n = Math.min(d.length, 256);
    for (let i = 0; i < n; i++) d[d.length - 1 - i] *= i / n;
  }

  // One-pole low-pass, in place.
  static lowpass(d, rate, hz) {
    const k = 1 - Math.exp((-TAU * hz) / rate);
    let y = 0;
    for (let i = 0; i < d.length; i++) {
      y += k * (d[i] - y);
      d[i] = y;
    }
  }

  // Add decaying sine modes [hz, decay, level] starting at sample `at`.
  static modes(d, rate, at, modes, gain, phase) {
    for (const [hz, decay, level] of modes) {
      const ph = phase();
      for (let i = 0; at + i < d.length; i++) {
        const t = i / rate;
        const env = Math.exp(-t / decay);
        if (env < 0.0001) break;
        d[at + i] += gain * level * env * Math.sin(TAU * hz * t + ph);
      }
    }
  }

  // Add a short burst of filtered noise that fades out linearly.
  static burst(d, rate, at, ms, gain, lpHz, random) {
    const n = Math.floor((ms / 1000) * rate);
    const k = 1 - Math.exp((-TAU * lpHz) / rate);
    let y = 0;
    for (let i = 0; i < n && at + i < d.length; i++) {
      y += k * (random() * 2 - 1 - y);
      d[at + i] += gain * y * (1 - i / n);
    }
  }

  // A stereo impulse response for the reverbs: filtered noise with a pre-delay and a power-law decay.
  makeIR(seconds, decay) {
    return this.buf(
      seconds,
      (d, rate, ch) => {
        const random = rng(900 + ch);
        const pre = Math.floor(0.012 * rate);
        let y = 0;
        for (let i = pre; i < d.length; i++) {
          const t = (i - pre) / d.length;
          const k = 0.55 - 0.47 * t;
          y += k * (random() * 2 - 1 - y);
          d[i] = y * (1 - t) ** decay;
        }
      },
      2,
    );
  }

  click(spec) {
    return this.buf(spec.dur, (d, rate) => {
      const random = rng(spec.seed);
      Sound.modes(d, rate, 0, spec.modes, 1, () => random() * TAU * 0.5 - TAU * 0.25);
      Sound.burst(d, rate, 0, spec.burstMs, spec.burstGain, spec.burstLp, random);
      Sound.lowpass(d, rate, spec.lp);
      Sound.normalize(d, spec.norm || 0.9);
    });
  }

  buildBank() {
    this.clicks = {};
    for (const [finish, set] of Object.entries(CLICKS)) {
      this.clicks[finish] = { hit: this.click(set.hit), settle: this.click(set.settle) };
    }

    // Plastic sliding on plastic: band-passed noise with sparse grit, looped under longer turns.
    let loopEnd = 0;
    this.slides = Array.from({ length: 3 }, (_, k) =>
      this.buf(0.7, (d, rate) => {
        const random = rng(200 + k);
        const a = 1 - Math.exp((-TAU * 3000) / rate);
        const b = 1 - Math.exp((-TAU * 650) / rate);
        let lo = 0;
        let hi = 0;
        let grit = 0;
        for (let i = 0; i < d.length; i++) {
          const x = random() * 2 - 1;
          lo += a * (x - lo);
          hi += b * (lo - hi);
          if (random() < 0.004) grit = 1;
          grit *= 0.992;
          d[i] = (lo - hi) * (0.5 + 0.9 * grit);
        }
        // crossfade the tail into the head so the loop is seamless
        const fade = Math.floor(0.05 * rate);
        const end = d.length - fade;
        for (let i = 0; i < fade; i++) d[i] = d[i] * (i / fade) + d[end + i] * (1 - i / fade);
        Sound.normalize(d, 0.8);
        loopEnd = end / rate;
      }),
    );
    for (const s of this.slides) s.loopEnd = loopEnd;

    // The cube landing on the desk.
    this.thud = this.buf(0.6, (d, rate) => {
      const random = rng(300);
      Sound.modes(
        d,
        rate,
        0,
        [
          [92, 0.085, 1],
          [310, 0.05, 0.5],
          [520, 0.032, 0.35],
          [890, 0.02, 0.22],
          [1480, 0.011, 0.12],
        ],
        1,
        () => 0,
      );
      Sound.burst(d, rate, 0, 4, 0.5, 1800, random);
      Sound.modes(
        d,
        rate,
        Math.floor(0.018 * rate),
        [
          [1050, 0.01, 0.18],
          [1660, 0.006, 0.1],
        ],
        1,
        () => random() * TAU,
      );
      Sound.lowpass(d, rate, 3600);
      Sound.normalize(d, 0.95);
    });

    // A rising band of noise for fast scrambles and flourishes.
    this.whoosh = this.buf(0.6, (d, rate) => {
      const random = rng(301);
      let lo = 0;
      let hi = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / d.length;
        const hz = 350 + 1150 * t;
        const a = 1 - Math.exp((-TAU * hz * 1.8) / rate);
        const b = 1 - Math.exp((-TAU * hz * 0.5) / rate);
        lo += a * (random() * 2 - 1 - lo);
        hi += b * (lo - hi);
        d[i] = (lo - hi) * Math.sin(Math.PI * t) ** 1.6;
      }
      Sound.normalize(d, 0.7);
    });

    // Interface ticks.
    this.tapBuf = this.buf(0.05, (d, rate) => {
      Sound.burst(d, rate, 0, 3, 0.7, 2000, rng(302));
      Sound.modes(
        d,
        rate,
        0,
        [
          [280, 0.008, 0.5],
          [1900, 0.003, 0.14],
        ],
        1,
        () => 0,
      );
      Sound.normalize(d, 0.8);
    });
    this.notchBuf = this.buf(0.03, (d, rate) => {
      Sound.burst(d, rate, 0, 1.5, 0.8, 3500, rng(303));
      Sound.modes(d, rate, 0, [[1200, 0.003, 0.3]], 1, () => 0);
      Sound.normalize(d, 0.6);
    });
    this.airBuf = this.buf(0.28, (d, rate) => {
      const random = rng(304);
      for (let i = 0; i < d.length; i++) {
        const t = i / d.length;
        d[i] = (random() * 2 - 1) * Math.min(1, t * 5) * (1 - t) ** 2;
      }
      Sound.lowpass(d, rate, 1400);
      Sound.lowpass(d, rate, 1400);
      Sound.normalize(d, 0.5);
    });
  }

  // A plucked string (Karplus-Strong), cached per pitch and brightness.
  pluckBuffer(hz, brightness = 0.4, seconds = 2.6) {
    const key = `${Math.round(hz * 10)}:${brightness}:${seconds}`;
    if (this.plucks.has(key)) return this.plucks.get(key);
    const b = this.buf(seconds, (d, rate) => {
      const period = Math.max(2, Math.round(rate / hz - 0.5));
      const line = new Float32Array(period);
      const random = rng(Math.round(hz * 7));
      const k = 0.2 + brightness * 0.6;
      let y = 0;
      for (let i = 0; i < period; i++) {
        y += k * (random() * 2 - 1 - y);
        line[i] = y;
      }
      const loss = 0.001 ** (1 / (hz * seconds * 0.7));
      let p = 0;
      for (let i = 0; i < d.length; i++) {
        const x = line[p];
        line[p] = 0.5 * (x + line[(p + 1) % period]) * loss;
        d[i] = x;
        p = (p + 1) % period;
      }
      Sound.lowpass(d, rate, 3200);
      Sound.normalize(d, 0.8);
      for (let i = 0; i < 64; i++) d[i] *= i / 64;
    });
    this.plucks.set(key, b);
    return b;
  }

  // Play a buffer. `dest` defaults to the effects bus; `send` feeds `sendDest` (the effects reverb).
  play(buffer, { when, gain = 1, rate = 1, pan = 0, send = 0, dest, sendDest, loop = false } = {}) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    src.loop = loop;
    if (loop && buffer.loopEnd) {
      src.loopStart = 0;
      src.loopEnd = buffer.loopEnd;
    }
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    let out = g;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      out = p;
    }
    out.connect(dest || this.sfx);
    if (send) {
      const s = ctx.createGain();
      s.gain.value = send;
      out.connect(s);
      s.connect(sendDest || this.sfxSend);
    }
    src.start(when ?? ctx.currentTime);
    return { src, g };
  }

  ok() {
    return this.ctx && this.ready && this.enabled;
  }

  pick(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  get bank() {
    return this.clicks[this.material] || this.clicks.plastic;
  }

  // A layer turn lasting `dur` seconds: a few detent clicks across the turn, the last one seating it.
  // Plastic also gets a soft slide under longer turns. A half turn clicks five times.
  turn(dur, { half = false } = {}) {
    if (!this.ok()) return;
    const bank = this.bank;
    const d = dur || 0.2;
    const t0 = this.ctx.currentTime;
    const n = half ? 5 : Math.max(2, Math.min(4, Math.round(d / 0.075)));
    const at = half
      ? [0.08, 0.3, 0.5, 0.7, 0.92]
      : n === 2
        ? [0.24, 0.8]
        : n === 3
          ? [0.16, 0.52, 0.88]
          : [0.12, 0.4, 0.66, 0.92];
    for (let k = 0; k < n; k++) {
      const last = k === n - 1;
      this.play(last ? bank.settle : bank.hit, {
        when: t0 + d * at[k],
        gain: (last ? 0.5 : 0.34) * (d < 0.09 ? 0.75 : 1),
        rate: last ? 0.935 : 0.96 + Math.random() * 0.09,
        pan: (Math.random() - 0.5) * 0.22,
        send: 0.05,
      });
    }
    if (this.material !== 'wood' && d >= 0.13) {
      const level = Math.min(0.045, d * 0.16);
      const { src, g } = this.play(this.pick(this.slides), {
        when: t0,
        gain: 0,
        rate: d > 0.5 ? 0.85 : 1.12,
        loop: true,
      });
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(level, t0 + d * 0.3);
      g.gain.setValueAtTime(level, t0 + d * 0.72);
      g.gain.linearRampToValueAtTime(0, t0 + d);
      src.stop(t0 + d + 0.06);
    }
  }

  tock(when, gain = 1, rate = 1) {
    if (!this.ok()) return;
    this.play(this.bank.hit, {
      when: when ?? this.ctx.currentTime,
      gain: 0.3 * gain,
      rate,
      pan: (Math.random() - 0.5) * 0.25,
      send: 0.05,
    });
  }

  swish(when, dur = 0.6, gain = 1) {
    if (this.ok())
      this.play(this.whoosh, { when, gain: 0.2 * gain, rate: Math.max(0.6, Math.min(1.6, 0.6 / dur)), send: 0.1 });
  }

  detent() {
    this.tock(this.ctx?.currentTime ?? 0, 0.45, 1.1);
  }

  seat() {
    this.tock(this.ctx?.currentTime ?? 0, 0.8, 1);
  }

  tap() {
    if (!this.ok()) return;
    this.play(this.tapBuf, { gain: 0.3 });
    this.tock(this.ctx.currentTime + 0.012, 0.35, 0.9);
  }

  land() {
    if (!this.ok()) return;
    const t = this.ctx.currentTime;
    this.play(this.thud, { when: t, gain: 0.36, send: 0.08 });
    this.tock(t + 0.035, 0.3, 0.85);
  }

  lift() {
    if (!this.ok()) return;
    const t = this.ctx.currentTime;
    this.play(this.thud, { when: t, gain: 0.1, rate: 1.7 });
    this.play(this.whoosh, { when: t + 0.02, gain: 0.16, rate: 1.1, send: 0.1 });
  }

  ui(kind = 'tap') {
    if (!this.ok()) return;
    if (kind === 'notch') return this.play(this.notchBuf, { gain: 0.16, rate: 0.95 + Math.random() * 0.1 });
    if (kind === 'open') {
      this.play(this.airBuf, { gain: 0.16 });
      return this.play(this.tapBuf, { gain: 0.14 });
    }
    if (kind === 'close') return this.play(this.airBuf, { gain: 0.1, rate: 1.3 });
    if (kind === 'error') {
      const t = this.ctx.currentTime;
      this.play(this.tapBuf, { when: t, gain: 0.3, rate: 0.7 });
      return this.play(this.tapBuf, { when: t + 0.09, gain: 0.25, rate: 0.62 });
    }
    return this.play(this.tapBuf, { gain: 0.14, rate: 0.95 + Math.random() * 0.1 });
  }

  pluck(note, when, gain = 0.2, brightness = 0.4, send = 0.35) {
    if (this.ok())
      this.play(this.pluckBuffer(midiHz(note), brightness), { when, gain, send, pan: ((note % 7) - 3) * 0.06 });
  }

  chime() {
    if (!this.ok()) return;
    const t = this.ctx.currentTime;
    this.pluck(62, t, 0.16);
    this.pluck(69, t + 0.13, 0.13);
  }

  // A soft resolving arpeggio when the cube is solved: darker on wood, a touch brighter on plastic.
  solved() {
    if (!this.ok()) return;
    const t = this.ctx.currentTime;
    if (this.material === 'wood') {
      this.pluck(45, t, 0.12, 0.55, 0.5);
      [52, 57, 62, 65].forEach((n, k) => this.pluck(n, t + 0.06 + k * 0.13, 0.115 - k * 0.01, 0.55, 0.5));
      this.pluck(69, t + 0.62, 0.05, 0.9, 0.55);
    } else {
      this.pluck(50, t, 0.13, 0.45, 0.5);
      [57, 62, 66, 69].forEach((n, k) => this.pluck(n, t + 0.05 + k * 0.11, 0.12 - k * 0.01, 0.42, 0.5));
      this.pluck(74, t + 0.52, 0.06, 0.8, 0.5);
    }
  }

  timerReady() {
    if (this.ok()) this.pluck(81, this.ctx.currentTime, 0.07, 0.5, 0.2);
  }

  timerStop() {
    if (this.ok()) this.pluck(74, this.ctx.currentTime, 0.12, 0.45, 0.3);
  }

  theme(night) {
    if (!this.ok()) return;
    const t = this.ctx.currentTime;
    const [a, b] = night ? [69, 66] : [66, 69];
    this.pluck(a, t, 0.1, 0.35);
    this.pluck(b, t + 0.12, 0.09, 0.35);
  }
}

// ---------------------------------------------------------------------------------------------------
// Music: slow generative café tracks, plus rain outside the window.

// Each track: chord progression (MIDI notes), melody scale, seconds between chords and between melody
// notes, the noise bed's level and colour, and the level of the soft saw pad.
export const TRACKS = {
  coffee: {
    name: 'Coffee shop',
    chords: [
      [50, 57, 64, 66],
      [47, 54, 57, 64],
      [43, 50, 59, 66],
      [45, 52, 59, 64],
    ],
    scale: [62, 64, 66, 69, 71, 74, 76, 78, 81],
    chordEvery: 9.5,
    pluckEvery: 3.6,
    bedGain: 0.05,
    bedHz: 420,
    padGain: 0,
  },
  milano: {
    name: 'Café Milano',
    chords: [
      [52, 59, 64, 71],
      [48, 55, 60, 67],
      [45, 52, 57, 64],
      [43, 50, 57, 62],
    ],
    scale: [59, 62, 64, 66, 67, 69, 71, 72, 74, 76],
    chordEvery: 8.2,
    pluckEvery: 2.8,
    bedGain: 0.04,
    bedHz: 520,
    padGain: 0.05,
  },
  paris: {
    name: 'Café de Paris',
    chords: [
      [45, 52, 57, 64],
      [43, 50, 55, 62],
      [41, 48, 53, 60],
      [38, 45, 50, 57],
    ],
    scale: [60, 62, 63, 65, 67, 68, 70, 72, 74],
    chordEvery: 10.5,
    pluckEvery: 4.4,
    bedGain: 0.045,
    bedHz: 470,
    padGain: 0.06,
  },
  night: {
    name: 'Late night',
    chords: [
      [45, 52, 57, 60],
      [43, 50, 55, 58],
      [41, 48, 53, 56],
      [40, 47, 52, 55],
    ],
    scale: [57, 60, 62, 63, 65, 67, 68, 70],
    chordEvery: 12,
    pluckEvery: 5.6,
    bedGain: 0.06,
    bedHz: 320,
    padGain: 0.055,
  },
};

// A note per face, played softly as moves happen while music is on.
const FACE_NOTES = { U: 74, R: 69, F: 66, D: 62, L: 64, B: 71, M: 71, E: 64, S: 66 };

// Plucks went through the effects bus at these levels; the music chain's dry path is at 0.5, so notes
// are boosted to match.
const NOTE_GAIN = 1.8;

export class Ambient {
  constructor(sound) {
    this.sound = sound;
    this.on = false;
    this.running = false;
    this.track = 'coffee';
    this.rainOn = false;
    this.rain = null;
    this.lastMoveNote = 0;
  }

  get current() {
    return TRACKS[this.track] || TRACKS.coffee;
  }

  setTrack(id) {
    this.track = TRACKS[id] ? id : 'coffee';
    if (this.running) {
      const tr = this.current;
      const t = this.sound.ctx.currentTime;
      this.bedFilter.frequency.setTargetAtTime(tr.bedHz, t, 1);
      this.bedGain.gain.setTargetAtTime(tr.bedGain, t, 1);
    }
  }

  start() {
    const s = this.sound;
    s.unlock();
    if (!s.ctx) return;
    this.on = true;
    if (this.running) {
      // fading out: fade back in
      const t = s.ctx.currentTime;
      this.stopAt = null;
      this.bus.gain.cancelScheduledValues(t);
      this.bus.gain.setTargetAtTime(1, t, 1.2);
      return;
    }
    this.build();
  }

  build() {
    const s = this.sound;
    const ctx = s.ctx;
    const now = ctx.currentTime;
    const tr = this.current;

    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.bus.connect(s.musicBus);
    this.verb = ctx.createConvolver();
    this.verb.buffer = s.makeIR(4.5, 2.4);
    const wet = ctx.createGain();
    wet.gain.value = 0.85;
    this.verb.connect(wet);
    wet.connect(this.bus);
    this.dry = ctx.createGain();
    this.dry.gain.value = 0.5;
    this.dry.connect(this.bus);

    // a dark feedback delay under the melody
    this.delay = ctx.createDelay(2);
    this.delay.delayTime.value = 0.43;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.36;
    const dark = ctx.createBiquadFilter();
    dark.type = 'lowpass';
    dark.frequency.value = 1650;
    this.delay.connect(dark);
    dark.connect(feedback);
    feedback.connect(this.delay);
    const echo = ctx.createGain();
    echo.gain.value = 0.45;
    dark.connect(echo);
    echo.connect(this.dry);
    echo.connect(this.verb);

    // a warm brown-noise bed, looped with a crossfade
    const bed = s.buf(6, (d) => {
      const random = rng(155);
      let y = 0;
      for (let i = 0; i < d.length; i++) {
        y = (y + 0.02 * (random() * 2 - 1)) / 1.02;
        d[i] = y;
      }
      let max = 0;
      for (let i = 0; i < d.length; i++) max = Math.max(max, Math.abs(d[i]));
      const fade = Math.floor(d.length * 0.1);
      const end = d.length - fade;
      for (let i = 0; i < fade; i++) d[i] = d[i] * (i / fade) + d[end + i] * (1 - i / fade);
      for (let i = 0; i < d.length; i++) d[i] /= max;
    });
    this.bed = ctx.createBufferSource();
    this.bed.buffer = bed;
    this.bed.loop = true;
    this.bed.loopEnd = (bed.length - Math.floor(bed.length * 0.1)) / ctx.sampleRate;
    this.bedFilter = ctx.createBiquadFilter();
    this.bedFilter.type = 'lowpass';
    this.bedFilter.frequency.value = tr.bedHz;
    this.bedGain = ctx.createGain();
    this.bedGain.gain.value = 0;
    this.bed.connect(this.bedFilter);
    this.bedFilter.connect(this.bedGain);
    this.bedGain.connect(this.bus);
    this.bed.start();
    this.bedGain.gain.setTargetAtTime(tr.bedGain, now, 1.2);

    // four detuned saw voices through a slowly swept low-pass (silent on tracks without a pad)
    this.padGain = ctx.createGain();
    this.padGain.gain.value = 0;
    this.padGain.connect(this.bus);
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 760;
    this.padFilter.connect(this.padGain);
    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = 0.07;
    const sweep = ctx.createGain();
    sweep.gain.value = 170;
    this.lfo.connect(sweep);
    sweep.connect(this.padFilter.frequency);
    this.lfo.start();
    this.pad = [];
    const chord = tr.chords[0];
    for (let k = 0; k < 4; k++) {
      const a = ctx.createOscillator();
      const b = ctx.createOscillator();
      a.type = b.type = 'sawtooth';
      a.frequency.value = midiHz(chord[k]) / 2;
      b.frequency.value = (midiHz(chord[k]) / 2) * 1.004;
      const g = ctx.createGain();
      g.gain.value = 0.15;
      a.connect(g);
      b.connect(g);
      g.connect(this.padFilter);
      a.start();
      b.start();
      this.pad.push({ a, b });
    }

    this.bus.gain.setTargetAtTime(1, now, 1.5);
    this.running = true;
    this.stopAt = null;
    this.chordIdx = 0;
    this.nextChord = now + 0.1;
    this.nextPluck = now + 3.2;
    this.timer = setInterval(() => this.tick(), 200);
  }

  stop() {
    this.on = false;
    if (!this.running) return;
    const t = this.sound.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setTargetAtTime(0, t, 0.9);
    this.stopAt = t + 5;
  }

  teardown() {
    clearInterval(this.timer);
    this.timer = null;
    for (const node of [this.bed, this.lfo, ...this.pad.flatMap((v) => [v.a, v.b])]) {
      try {
        node.stop();
      } catch {
        // already stopped
      }
    }
    this.bus.disconnect();
    this.running = false;
    this.stopAt = null;
  }

  tick() {
    if (!this.running) return;
    const t = this.sound.ctx.currentTime;
    if (this.stopAt && t > this.stopAt) {
      this.teardown();
      return;
    }
    const tr = this.current;
    if (t >= this.nextChord) {
      this.chord(tr, t);
      this.chordIdx = (this.chordIdx + 1) % tr.chords.length;
      this.nextChord = t + tr.chordEvery * (0.92 + Math.random() * 0.16);
    }
    for (let guard = 0; t >= this.nextPluck && guard < 8; guard++) {
      this.melody(tr, this.nextPluck);
      this.nextPluck += tr.pluckEvery * (0.55 + Math.random() * 1.1);
    }
  }

  // A plucked note through the music chain (bus, reverb and, for the melody, the echo).
  note(midi, when, gain, brightness = 0.45, echo = false) {
    const s = this.sound;
    if (!this.running) return;
    const src = s.ctx.createBufferSource();
    src.buffer = s.pluckBuffer(midiHz(midi), brightness);
    const g = s.ctx.createGain();
    g.gain.value = gain * NOTE_GAIN;
    src.connect(g);
    g.connect(this.dry);
    g.connect(this.verb);
    if (echo) g.connect(this.delay);
    src.start(when);
  }

  chord(tr, t) {
    const chord = tr.chords[this.chordIdx % tr.chords.length];
    chord.forEach((n, k) => this.note(n, t + k * 0.09, 0.055, 0.5));
    this.pad.forEach((v, k) => {
      const hz = midiHz(chord[k % chord.length]) / 2;
      v.a.frequency.setTargetAtTime(hz, t, 1.4);
      v.b.frequency.setTargetAtTime(hz * 1.004, t, 1.4);
    });
    this.padGain.gain.setTargetAtTime(tr.padGain || 0, t, 1.6);
  }

  melody(tr, t) {
    const sc = tr.scale;
    const pick = () => sc[Math.floor(Math.random() * sc.length)];
    let n = pick();
    if (this.lastNote != null && Math.abs(n - this.lastNote) > 7) n = pick(); // prefer small leaps
    this.lastNote = n;
    this.note(n, t, 0.045 + Math.random() * 0.03, 0.45, true);
    if (Math.random() < 0.14) this.note(pick(), t + 0.22, 0.04, 0.45, true);
  }

  // A resolving chord when the cube is solved.
  resolve() {
    if (!this.running || !this.on) return;
    const t = this.sound.ctx.currentTime;
    const ch = this.current.chords[0];
    ch.forEach((n, k) => this.note(n, t + k * 0.08, 0.06, 0.6));
    this.note(ch[0] + 12, t + 0.5, 0.05, 0.9);
  }

  // A soft note for a move; skipped for fast sequences (more than ~4 moves a second).
  moveNote(move, rate = 1) {
    if (!this.running || !this.on || rate > 4.5) return;
    const t = this.sound.ctx.currentTime;
    if (t - this.lastMoveNote < 0.18) return;
    const n = FACE_NOTES[move.base[0].toUpperCase()];
    if (n == null) return;
    this.lastMoveNote = t;
    this.note(n, t, 0.032, 0.4);
  }

  // Rain outside: two looping layers of filtered noise with a slow sway, plus occasional drops on the
  // window. It runs on its own, with or without a music track, at the music volume.
  setRain(on) {
    this.rainOn = !!on;
    if (on) {
      this.sound.unlock();
      if (this.sound.ctx) this.startRain();
    } else this.stopRain();
  }

  startRain() {
    const s = this.sound;
    if (!s.ctx || this.rain) return;
    const ctx = s.ctx;
    const hiss = (seed) =>
      s.buf(4, (d, rate) => {
        const random = rng(seed);
        for (let i = 0; i < d.length; i++) d[i] = random() * 2 - 1;
        Sound.lowpass(d, rate, 5200);
        Sound.lowpass(d, rate, 5200);
        let lo = 0;
        for (let i = 0; i < d.length; i++) {
          const x = d[i];
          lo += 0.04 * (x - lo);
          d[i] = x - lo; // take out the rumble
        }
        Sound.normalize(d, 0.5);
      });
    if (!this.dropBuf) {
      this.dropBuf = s.buf(0.09, (d, rate) => {
        const random = rng(609);
        Sound.modes(
          d,
          rate,
          0,
          [
            [2100, 0.008, 0.5],
            [3200, 0.005, 0.3],
          ],
          0.8,
          () => random() * TAU * 0.5 - TAU * 0.25,
        );
        Sound.burst(d, rate, 0, 1.2, 0.5, 5200, random);
        Sound.lowpass(d, rate, 6000);
        Sound.normalize(d, 0.5);
      });
    }
    const bus = ctx.createGain();
    bus.connect(s.musicBus);
    const verb = ctx.createConvolver();
    verb.buffer = s.reverb.buffer;
    const wet = ctx.createGain();
    wet.gain.value = 0.7;
    verb.connect(wet);
    wet.connect(bus);

    const a = ctx.createBufferSource();
    a.buffer = hiss(601);
    a.loop = true;
    const b = ctx.createBufferSource();
    b.buffer = hiss(602);
    b.loop = true;
    b.playbackRate.value = 1.03;
    const g = ctx.createGain();
    g.gain.value = 0;
    const sway = ctx.createOscillator();
    sway.frequency.value = 0.06;
    const depth = ctx.createGain();
    depth.gain.value = 0.25;
    sway.connect(depth);
    depth.connect(g.gain);
    sway.start();
    a.connect(g);
    b.connect(g);
    g.connect(bus);
    a.start();
    b.start();
    g.gain.setTargetAtTime(0.115, ctx.currentTime, 1.6);

    this.rain = { a, b, g, sway, bus, verb, nextDrop: ctx.currentTime + 0.6 };
    this.rain.timer = setInterval(() => this.drops(), 200);
  }

  stopRain() {
    const r = this.rain;
    if (!r) return;
    this.rain = null;
    clearInterval(r.timer);
    r.g.gain.setTargetAtTime(0, this.sound.ctx.currentTime, 0.8);
    setTimeout(() => {
      try {
        r.a.stop();
        r.b.stop();
        r.sway.stop();
      } catch {
        // already stopped
      }
      r.bus.disconnect();
    }, 2600);
  }

  drops() {
    const r = this.rain;
    if (!r) return;
    const t = this.sound.ctx.currentTime;
    if (t < r.nextDrop) return;
    this.sound.play(this.dropBuf, {
      when: t,
      gain: 0.016 + Math.random() * 0.02,
      rate: 0.75 + Math.random() * 0.5,
      pan: (Math.random() - 0.5) * 0.9,
      send: 0.25,
      dest: r.bus,
      sendDest: r.verb,
    });
    r.nextDrop = t + 0.3 + Math.random() * 1.7;
  }
}
