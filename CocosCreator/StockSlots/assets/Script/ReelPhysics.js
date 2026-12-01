// Reel motion for Stock Slots: a pure, engine-free model of a mechanical slot reel.
//
// Positions are in pixels along the reel strip and grow as the symbols move down.
// Every reel follows the same analytic timeline, so the result is exact and
// frame-rate independent (no integration, no drift):
//
//   wind-up   brief reverse nudge (symbols lift slightly), eased
//   launch    smooth ease-in from rest to cruising speed
//   cruise    constant high speed
//   brake     ease-out to a stop just past the target (mechanical overshoot)
//   settle    damped spring back into exact alignment with the pay line
//
// Reels launch left to right with a small stagger and stop left to right on a
// steady rhythm. The cruise speed of each reel is solved so that it lands on a
// whole number of stops, which keeps the final position pixel-exact.

const DEFAULTS = {
  tileHeight: 90,          // px between stops
  launchStagger: 0.05,     // s between reel launches, left to right
  firstStop: 0.95,         // s from the spin press until reel 1 hits its stop
  stopInterval: 0.30,      // s between successive reel stops
  windupTime: 0.09,        // s of reverse nudge
  windupFraction: 0.12,    // reverse nudge, as a fraction of a stop
  launchTime: 0.28,        // s to reach cruising speed
  brakeTime: 0.38,         // s to brake from cruising speed to the overshoot
  overshootFraction: 0.15, // overshoot past the line, as a fraction of a stop
  settleTime: 0.34,        // s for the spring to bring the reel to rest
  damping: 0.45,           // spring damping ratio (< 1: one small bounce)
  springHz: 4.2,           // spring natural frequency
  cruiseSpeed: 2100,       // px/s the planner aims for
};

function smoothstep(u) { return u * u * (3 - 2 * u); }

// Plan one reel's motion. `index` is 0 for the leftmost reel.
// Returns a plan whose motion ends exactly `stops` stops further down the strip.
function planReel(index, options) {
  const o = Object.assign({}, DEFAULTS, options || {});
  const start = index * o.launchStagger;
  const lockAt = o.firstStop + index * o.stopInterval;      // overshoot peak (the "clunk")
  const windup = o.windupFraction * o.tileHeight;
  const overshoot = o.overshootFraction * o.tileHeight;
  const cruiseTime = lockAt - start - o.windupTime - o.launchTime - o.brakeTime;
  if (cruiseTime < 0) {
    throw new Error('ReelPhysics: stop times leave no room to cruise for reel ' + index);
  }
  // Distance covered from the bottom of the wind-up at speed v:
  //   launch (smoothstep velocity) v*T/2 + cruise v*T + brake (cubic ease-out) v*T/3
  const effective = o.launchTime / 2 + cruiseTime + o.brakeTime / 3;
  const stops = Math.max(1, Math.round((o.cruiseSpeed * effective - overshoot - windup) / o.tileHeight));
  const distance = stops * o.tileHeight;
  const speed = (distance + overshoot + windup) / effective;
  const omega = 2 * Math.PI * o.springHz;
  return {
    index: index, options: o, start: start, lockAt: lockAt,
    windup: windup, overshoot: overshoot, cruiseTime: cruiseTime,
    stops: stops, distance: distance, speed: speed,
    omega: omega, omegaD: omega * Math.sqrt(1 - o.damping * o.damping),
    settleAt: lockAt + o.settleTime,
  };
}

// Offset (px, relative to the start position) and velocity (px/s) at time t
// (s since the spin press). `phase` is one of
// 'waiting', 'windup', 'launch', 'cruise', 'brake', 'settle', 'stopped'.
function sample(plan, t) {
  const o = plan.options;
  let u = t - plan.start;
  if (u < 0) return { offset: 0, velocity: 0, phase: 'waiting' };

  if (u < o.windupTime) {                      // ease-in-out back by `windup`
    const k = u / o.windupTime;
    return { offset: -plan.windup * smoothstep(k),
             velocity: -plan.windup * 6 * k * (1 - k) / o.windupTime, phase: 'windup' };
  }
  u -= o.windupTime;
  let base = -plan.windup;

  if (u < o.launchTime) {                      // velocity follows a smoothstep 0 -> speed
    const k = u / o.launchTime;
    const dist = plan.speed * o.launchTime * (k * k * k - k * k * k * k / 2);
    return { offset: base + dist, velocity: plan.speed * smoothstep(k), phase: 'launch' };
  }
  u -= o.launchTime;
  base += plan.speed * o.launchTime / 2;

  if (u < plan.cruiseTime) {
    return { offset: base + plan.speed * u, velocity: plan.speed, phase: 'cruise' };
  }
  u -= plan.cruiseTime;
  base += plan.speed * plan.cruiseTime;

  if (u < o.brakeTime) {                       // cubic ease-out to distance + overshoot
    const k = u / o.brakeTime, r = 1 - k;
    const span = plan.speed * o.brakeTime / 3;
    return { offset: base + span * (1 - r * r * r), velocity: plan.speed * r * r, phase: 'brake' };
  }
  u -= o.brakeTime;

  if (u < o.settleTime) {                      // damped spring, zero initial velocity
    const zw = o.damping * plan.omega, wd = plan.omegaD, e = Math.exp(-zw * u);
    const x = plan.overshoot * e * (Math.cos(wd * u) + (zw / wd) * Math.sin(wd * u));
    const v = -plan.overshoot * e * (plan.omega * plan.omega / wd) * Math.sin(wd * u);
    return { offset: plan.distance + x, velocity: v, phase: 'settle' };
  }
  return { offset: plan.distance, velocity: 0, phase: 'stopped' };
}

// Plans for a whole machine; `total` is when the last reel comes to rest.
function planSpin(reelCount, options) {
  const plans = [];
  for (let i = 0; i < reelCount; i++) plans.push(planReel(i, options));
  return { plans: plans, total: plans[reelCount - 1].settleAt };
}

module.exports = { DEFAULTS: DEFAULTS, planReel: planReel, planSpin: planSpin, sample: sample };
