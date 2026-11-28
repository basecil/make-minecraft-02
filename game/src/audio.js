// Procedural WebAudio: every cue is synthesised from oscillators and one
// generated noise buffer. No sample files, no network requests.
//
// The context is created lazily on the first gesture (Play, Resume, mute or a
// canvas press) because browsers refuse to start audio earlier. `cueLog` is
// kept for the verification harness.

export function createAudio() {
  let ctx = null;
  let master = null;
  let muted = false;
  let unlocked = false;
  let noise = null;
  const cueLog = [];

  function ensure() {
    if (ctx) return ctx;
    const AudioContext = window.AudioContext ?? window.webkitAudioContext;
    if (!AudioContext) return null;
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.4;
    master.connect(ctx.destination);
    return ctx;
  }

  function noiseBuffer() {
    if (noise) return noise;
    const c = ensure();
    if (!c) return null;
    const length = Math.floor(c.sampleRate * 1.2);
    noise = c.createBuffer(1, length, c.sampleRate);
    const data = noise.getChannelData(0);
    let seed = 0x51ed270b;
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 4294967296) * 2 - 1;
    }
    return noise;
  }

  function envelope(node, at, attack, hold, release, peak) {
    const g = node.gain;
    g.setValueAtTime(0.0001, at);
    g.exponentialRampToValueAtTime(peak, at + attack);
    g.setValueAtTime(peak, at + attack + hold);
    g.exponentialRampToValueAtTime(0.0001, at + attack + hold + release);
  }

  function tone({ freq, to = null, type = 'sine', dur = 0.16, gain = 0.2, delay = 0 }) {
    const c = ensure();
    if (!c) return;
    const at = c.currentTime + delay;
    const osc = c.createOscillator();
    const amp = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (to !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + dur);
    envelope(amp, at, 0.008, dur * 0.35, dur * 0.65, gain);
    osc.connect(amp).connect(master);
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }

  function hiss({ dur = 0.2, gain = 0.18, cutoff = 1400, q = 0.8, type = 'bandpass', delay = 0 }) {
    const c = ensure();
    const buffer = noiseBuffer();
    if (!c || !buffer) return;
    const at = c.currentTime + delay;
    const src = c.createBufferSource();
    const filter = c.createBiquadFilter();
    const amp = c.createGain();
    src.buffer = buffer;
    filter.type = type;
    filter.frequency.value = cutoff;
    filter.Q.value = q;
    envelope(amp, at, 0.004, dur * 0.3, dur * 0.7, gain);
    src.connect(filter).connect(amp).connect(master);
    src.start(at);
    src.stop(at + dur + 0.05);
  }

  function play(name) {
    if (!unlocked || muted) return false;
    cueLog.push(name);
    if (cueLog.length > 64) cueLog.shift();
    switch (name) {
      case 'mine':
        hiss({ dur: 0.11, gain: 0.2, cutoff: 1700, q: 0.9 });
        tone({ freq: 190, to: 104, type: 'square', dur: 0.1, gain: 0.1 });
        break;
      case 'place':
        tone({ freq: 300, to: 232, type: 'triangle', dur: 0.08, gain: 0.14 });
        hiss({ dur: 0.045, gain: 0.06, cutoff: 2600, q: 0.6 });
        break;
      case 'scan':
        tone({ freq: 520, to: 1560, type: 'sine', dur: 0.42, gain: 0.1 });
        tone({ freq: 780, to: 2340, type: 'sine', dur: 0.5, gain: 0.06, delay: 0.05 });
        hiss({ dur: 0.55, gain: 0.05, cutoff: 3200, q: 0.4 });
        break;
      case 'low':
        tone({ freq: 720, type: 'sine', dur: 0.16, gain: 0.12 });
        break;
      case 'medium':
        [780, 1040].forEach((freq, i) => tone({ freq, type: 'triangle', dur: 0.22, gain: 0.12, delay: i * 0.07 }));
        break;
      case 'high':
        [660, 880, 1320].forEach((freq, i) => tone({ freq, type: 'triangle', dur: 0.3, gain: 0.12, delay: i * 0.08 }));
        break;
      case 'critical':
        [523, 784, 1046, 1568, 2093].forEach((freq, i) => tone({ freq, type: 'sine', dur: 0.5, gain: 0.11, delay: i * 0.07 }));
        break;
      case 'collapse':
        hiss({ dur: 0.9, gain: 0.26, cutoff: 240, q: 0.5, type: 'lowpass' });
        tone({ freq: 58, to: 32, type: 'sawtooth', dur: 0.85, gain: 0.16 });
        tone({ freq: 96, to: 54, type: 'sine', dur: 0.7, gain: 0.09, delay: 0.05 });
        break;
      case 'skip':
        tone({ freq: 260, to: 130, type: 'sawtooth', dur: 0.4, gain: 0.12 });
        break;
      case 'win':
        [523, 659, 784, 1046].forEach((freq, i) => tone({ freq, type: 'triangle', dur: 0.42, gain: 0.14, delay: i * 0.1 }));
        break;
      case 'fail':
        tone({ freq: 240, to: 92, type: 'sawtooth', dur: 0.7, gain: 0.15 });
        tone({ freq: 120, to: 52, type: 'sine', dur: 0.9, gain: 0.1, delay: 0.08 });
        break;
      default:
        break;
    }
    return true;
  }

  return {
    cueLog,
    play,
    get unlocked() { return unlocked; },
    get muted() { return muted; },
    get contextState() { return ctx ? ctx.state : 'uninitialized'; },
    get lastCue() { return cueLog[cueLog.length - 1] ?? null; },
    unlock() {
      const c = ensure();
      if (!c) return false;
      if (c.state === 'suspended') c.resume();
      unlocked = true;
      return true;
    },
    toggle() {
      muted = !muted;
      if (ctx && !muted && ctx.state === 'suspended') ctx.resume();
      return muted;
    },
    mine() { return play('mine'); },
    place() { return play('place'); },
    scan() { return play('scan'); },
    tier(tier) { return play(String(tier).toLowerCase()); },
    collapse() { return play('collapse'); },
    skip() { return play('skip'); },
    win() { return play('win'); },
    fail() { return play('fail'); },
  };
}
