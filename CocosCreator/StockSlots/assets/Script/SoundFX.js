// Zero-asset sound effects for Stock Slots, synthesized with the Web Audio API.
//
// The AudioContext is created lazily on the first user gesture (browsers keep
// audio locked until then) and every call is a silent no-op when Web Audio is
// unavailable or muted. The mute setting persists in localStorage.

const STORAGE_KEY = 'stockslots.muted';
const MASTER_LEVEL = 0.7;

let ctx = null;
let master = null;
let noise = null;
let unavailable = false;
let muted = readMuted();
let bed = null;            // spinning-reel whir: { source, filter, gain }
let lastTick = 0;
let warned = false;
const listeners = [];

function readMuted() {
  try { return window.localStorage.getItem(STORAGE_KEY) === '1'; } catch (e) { return false; }
}

function writeMuted(value) {
  try { window.localStorage.setItem(STORAGE_KEY, value ? '1' : '0'); } catch (e) { /* private mode */ }
}

// Create (or resume) the AudioContext. Call from a user gesture handler.
function unlock() {
  if (unavailable) return false;
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { unavailable = true; return false; }
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 12;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.2;
      master = ctx.createGain();
      master.gain.value = muted ? 0 : MASTER_LEVEL;
      master.connect(comp);
      comp.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    // iOS Safari reports 'interrupted' after a call, Siri or the app going to the
    // background; both that and 'suspended' need a resume() from a gesture.
    if ((ctx.state === 'suspended' || ctx.state === 'interrupted') && ctx.resume) {
      const p = ctx.resume();
      if (p && p.catch) p.catch(function () { /* retried on the next gesture */ });
    }
    return true;
  } catch (e) {
    unavailable = true;
    ctx = null;
    return false;
  }
}

function ready() { return !!ctx && !muted && ctx.state !== 'closed'; }

// ---- building blocks --------------------------------------------------------

function env(gainNode, t, peak, attack, decay) {
  const g = gainNode.gain;
  g.setValueAtTime(0.0001, t);
  g.linearRampToValueAtTime(peak, t + attack);
  g.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

// Filtered noise burst: clicks, latches, the attack of a clunk.
function burst(t, freq, q, peak, decay, type) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = type || 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = q;
  const gain = ctx.createGain();
  env(gain, t, peak, 0.001, decay);
  src.connect(filter); filter.connect(gain); gain.connect(master);
  src.start(t, Math.random() * 0.5);
  src.stop(t + decay + 0.05);
}

// Oscillator with a pitch glide and a percussive envelope.
function tone(t, type, f0, f1, peak, attack, decay) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t);
  if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + attack + decay);
  const gain = ctx.createGain();
  env(gain, t, peak, attack, decay);
  osc.connect(gain); gain.connect(master);
  osc.start(t);
  osc.stop(t + attack + decay + 0.05);
}

// A bright two-partial "coin" ping.
function coin(t, peak) {
  const f = 2093 * (1 + (Math.random() - 0.5) * 0.04);
  tone(t, 'sine', f, f, peak, 0.002, 0.16);
  tone(t, 'sine', f * 1.5, f * 1.5, peak * 0.5, 0.002, 0.10);
  burst(t, 7000, 2, peak * 0.25, 0.02);
}

// Brassy note: detuned saws through a lowpass that opens and closes.
function brass(t, freq, peak, length) {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 2;
  filter.frequency.setValueAtTime(freq * 1.5, t);
  filter.frequency.linearRampToValueAtTime(freq * 6, t + 0.05);
  filter.frequency.exponentialRampToValueAtTime(freq * 2, t + length);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(peak, t + 0.02);
  gain.gain.setValueAtTime(peak * 0.8, t + length * 0.6);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  filter.connect(gain); gain.connect(master);
  [-6, 6].forEach(function (cents) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    osc.detune.value = cents;
    osc.connect(filter);
    osc.start(t);
    osc.stop(t + length + 0.05);
  });
}

function note(semitonesFromA4) { return 440 * Math.pow(2, semitonesFromA4 / 12); }

// ---- slot machine sounds ----------------------------------------------------

// Spin press: lever click, latch, and the whir of the reels winding up.
function spinStart() {
  if (!ready()) return;
  const t = ctx.currentTime + 0.005;
  burst(t, 2600, 1.2, 0.55, 0.035);           // lever click
  tone(t, 'sine', 150, 55, 0.35, 0.002, 0.08); // body of the lever
  burst(t + 0.065, 3400, 3, 0.22, 0.018);     // latch

  stopBed(0);
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 0.9;
  filter.frequency.setValueAtTime(260, t);
  filter.frequency.exponentialRampToValueAtTime(1100, t + 0.4);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.05, t + 0.35);
  src.connect(filter); filter.connect(gain); gain.connect(master);
  src.start(t);
  bed = { source: src, filter: filter, gain: gain };
}

// Fade the whir as reels stop (`spinning` of `total` reels still moving).
function setSpinning(spinning, total) {
  if (!bed || !ctx) return;
  const t = ctx.currentTime;
  const level = 0.05 * spinning / total;
  bed.gain.gain.cancelScheduledValues(t);
  bed.gain.gain.setTargetAtTime(Math.max(level, 0.0001), t, 0.06);
  bed.filter.frequency.cancelScheduledValues(t);
  bed.filter.frequency.setTargetAtTime(500 + 600 * spinning / total, t, 0.08);
  if (spinning === 0) stopBed(0.25);
}

function stopBed(after) {
  if (!bed || !ctx) { bed = null; return; }
  try {
    const t = ctx.currentTime;
    bed.gain.gain.setTargetAtTime(0.0001, t, 0.05);
    bed.source.stop(t + (after || 0) + 0.05);
  } catch (e) { /* already stopped */ }
  bed = null;
}

// A faint tick as a stop passes the pawl. Rate-limited so five fast reels
// stay a soft patter instead of a buzz.
function tick(reel) {
  if (!ready()) return;
  const now = ctx.currentTime;
  if (now - lastTick < 0.045) return;
  lastTick = now;
  burst(now + 0.002, 3800 + reel * 180, 4, 0.045, 0.012);
}

// Weighted clunk as a reel locks; pitch steps up left to right.
function reelStop(reel) {
  if (!ready()) return;
  const t = ctx.currentTime + 0.002;
  const f = 92 * Math.pow(2, reel * 2 / 12);
  tone(t, 'sine', f * 1.6, f, 0.55, 0.002, 0.13);       // thud body
  tone(t, 'triangle', f * 3, f * 2, 0.12, 0.002, 0.06); // wooden knock
  burst(t, 1500 + reel * 120, 1.4, 0.32, 0.04);         // impact
  burst(t + 0.012, 5200, 5, 0.10, 0.012);               // stop latch
}

// ---- Bulls and Bears ----------------------------------------------------------

// Low, rough voice: detuned saws gliding down through a closing lowpass.
function growl(t, f0, f1, peak, length) {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 6;
  filter.frequency.setValueAtTime(f0 * 5, t);
  filter.frequency.exponentialRampToValueAtTime(f1 * 2, t + length);
  const gain = ctx.createGain();
  env(gain, t, peak, 0.03, length);
  filter.connect(gain); gain.connect(master);
  [-14, 0, 14].forEach(function (cents) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f1, t + length);
    osc.detune.value = cents;
    osc.connect(filter);
    osc.start(t);
    osc.stop(t + length + 0.08);
  });
}

// A Bull lands in view: a bright rising two-note chime over the reel clunk.
function bullLand(reel) {
  if (!ready()) return;
  const t = ctx.currentTime + 0.05;
  const n = 10 + reel;                               // a little higher on each reel
  tone(t, 'triangle', note(n), note(n), 0.11, 0.004, 0.12);
  tone(t + 0.08, 'triangle', note(n + 7), note(n + 7), 0.12, 0.004, 0.22);
  tone(t + 0.08, 'sine', note(n + 19), note(n + 19), 0.03, 0.004, 0.18);
}

// A Bear lands in view: a short low growl.
function bearLand(reel) {
  if (!ready()) return;
  const t = ctx.currentTime + 0.04;
  growl(t, 98 - reel * 4, 62 - reel * 2, 0.16, 0.32);
  burst(t, 260, 0.8, 0.10, 0.18, 'lowpass');
}

// A paying ticker was doubled by a Bull: quick upward sparkle.
function bullBoost() {
  if (!ready()) return;
  const t = ctx.currentTime + 0.05;
  tone(t, 'sine', note(15), note(34), 0.07, 0.01, 0.28);
  [27, 31, 34].forEach(function (n, i) { tone(t + 0.12 + i * 0.05, 'triangle', note(n), note(n), 0.05, 0.003, 0.12); });
}

// A paying ticker was halved by a Bear: a sagging two-note "wah-wah".
function bearDrag() {
  if (!ready()) return;
  const t = ctx.currentTime + 0.05;
  brass(t, note(-5), 0.06, 0.22);
  growl(t + 0.24, note(-6), note(-9), 0.10, 0.45);
}

// Bull Run! A charging brass fanfare that rides over the win sound.
function bullRun() {
  if (!ready()) return;
  const t = ctx.currentTime + 0.08;
  [-9, -2, 3, 10].forEach(function (n, i) { brass(t + i * 0.09, note(n), 0.09, 0.14); });
  [10, 15, 22].forEach(function (n) { brass(t + 0.4, note(n), 0.06, 0.8); });
  for (let i = 0; i < 10; i++) coin(t + 0.5 + i * 0.06, 0.05);
}

// Bear Market! A long falling slide into a low crash.
function bearMarket() {
  if (!ready()) return;
  const t = ctx.currentTime + 0.06;
  growl(t, note(-9), note(-33), 0.18, 1.1);
  tone(t + 0.9, 'sine', 70, 38, 0.5, 0.004, 0.5);   // floor thud
  burst(t + 0.9, 900, 0.5, 0.25, 0.7, 'lowpass');   // crash
}

// Win sound scaled by payout: 'small', 'medium' or 'big'.
function win(tier) {
  if (!ready()) return;
  const t = ctx.currentTime + 0.06;
  if (tier === 'big') {
    // G4 C5 E5 G5 rising, then a held C major chord with a coin shower
    [-2, 3, 7, 10].forEach(function (n, i) { brass(t + i * 0.11, note(n), 0.11, 0.16); });
    const c = t + 0.46;
    [3, 7, 10, 15].forEach(function (n) { brass(c, note(n), 0.075, 0.9); });
    tone(c, 'triangle', note(27), note(27), 0.06, 0.01, 0.9);
    for (let i = 0; i < 16; i++) coin(c + 0.15 + i * 0.07 + Math.random() * 0.02, 0.07);
  } else if (tier === 'medium') {
    // C5 E5 G5 C6 E6 chime with a short coin run
    [3, 7, 10, 15, 19].forEach(function (n, i) {
      tone(t + i * 0.07, 'triangle', note(n), note(n), 0.16, 0.004, 0.35);
      tone(t + i * 0.07, 'sine', note(n + 12), note(n + 12), 0.05, 0.004, 0.25);
    });
    for (let i = 0; i < 7; i++) coin(t + 0.4 + i * 0.065, 0.06);
  } else {
    // C6 E6 G6: a bright little arpeggio
    [15, 19, 22].forEach(function (n, i) {
      tone(t + i * 0.065, 'triangle', note(n), note(n), 0.14, 0.003, 0.2);
    });
    coin(t + 0.22, 0.05);
  }
}

// ---- mute ---------------------------------------------------------------------

function isMuted() { return muted; }

function setMuted(value) {
  muted = !!value;
  writeMuted(muted);
  if (master && ctx) {
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(muted ? 0 : MASTER_LEVEL, ctx.currentTime, 0.02);
  }
  if (muted) stopBed(0);
  listeners.forEach(function (fn) { try { fn(muted); } catch (e) { /* ignore */ } });
  return muted;
}

function toggleMuted() { return setMuted(!muted); }

function onMuteChange(fn) { listeners.push(fn); }

// Payout tier for win(): total payout in dollars against the bet.
function tierFor(payout, bet) {
  if (payout >= 20 * bet) return 'big';
  if (payout >= 5 * bet) return 'medium';
  return 'small';
}

function wrap(fn) {
  return function () {
    try {
      return fn.apply(null, arguments);
    } catch (e) {
      if (!warned) { warned = true; console.warn('SoundFX:', e); }  // sound must never break the game
      return undefined;
    }
  };
}

module.exports = {
  unlock: wrap(unlock),
  spinStart: wrap(spinStart),
  setSpinning: wrap(setSpinning),
  tick: wrap(tick),
  reelStop: wrap(reelStop),
  win: wrap(win),
  bullLand: wrap(bullLand),
  bearLand: wrap(bearLand),
  bullBoost: wrap(bullBoost),
  bearDrag: wrap(bearDrag),
  bullRun: wrap(bullRun),
  bearMarket: wrap(bearMarket),
  isMuted: isMuted,
  setMuted: setMuted,
  toggleMuted: toggleMuted,
  onMuteChange: onMuteChange,
  tierFor: tierFor,
  isAvailable: function () { return !unavailable && !!(window.AudioContext || window.webkitAudioContext); },
  _context: function () { return ctx; },
};
