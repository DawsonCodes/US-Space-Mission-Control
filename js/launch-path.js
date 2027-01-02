// Where a rocket goes after liftoff, estimated. Nobody publishes live rocket positions,
// so the direction comes from the launch site and the orbit it is going to, and the
// climb is that of a typical rocket. The page says so wherever it is shown.

import { EARTH_RADIUS } from "./orbit.js";

const RAD = Math.PI / 180;
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

// ---- Direction --------------------------------------------------------------------

const ISS = /international space station|\biss\b|\bcrs-|\bcrew-\d|progress ms|soyuz ms|cygnus|expedition \d|dream chaser/i;
const TIANGONG = /tiangong|shenzhou|tianzhou|mengzhou/i;

// The angle the orbit makes with the equator, in degrees.
export function orbitTilt(launch) {
  const text = `${launch.name} ${launch.missionName} ${launch.program}`;
  const lat = Math.abs(launch.padLat);
  const fromWest = launch.padLon < -115 && launch.padLon > -125 && launch.padLat > 30;
  if (ISS.test(text)) return 51.6;
  if (TIANGONG.test(text)) return 41.5;
  switch (launch.orbitAbbrev) {
    case "SSO": return 97.5;
    case "PO": return 90;
    case "MEO": return 55;
    case "GTO": case "GSTO": case "GSO": case "GEO": case "Direct-GEO": case "LO": case "L1-point": case "L2":
    case "Mars": case "Venus": case "Helio-N/A": case "Asteroid":
      return lat;
    default:
  }
  const starlink = /starlink group (\d+)/i.exec(text);
  if (starlink) {
    const group = Number(starlink[1]);
    if (group === 17) return 97.6;
    if (group === 15) return 70;
    return fromWest || group === 10 || group === 11 ? 53 : 43;
  }
  if (/amazon leo|kuiper/i.test(text)) return 51.9;
  if (/oneweb/i.test(text)) return 87.9;
  if (fromWest) return 70;
  return Math.max(lat, 45);
}

// Ranges that open to the south. The rest send an inclined launch north-east.
const SOUTHWARD = /vandenberg|mahia|rocket lab|satish dhawan|tanegashima|uchinoura|kii|hokkaido|naro|taiyuan|jiuquan|xichang|wenchang|haiyang|sea launch|kodiak|wallops|semnan|shahroud|sohae|jeju|hainan|yellow sea|south china sea/i;

// The compass direction the rocket leaves in, in degrees.
export function launchHeading(launch) {
  const place = `${launch.location} ${launch.padName}`;
  // Israel launches over the sea, against the turn of the Earth.
  if (/palmachim/i.test(place)) return 288;
  const tilt = orbitTilt(launch);
  const east = Math.asin(clamp(Math.cos(tilt * RAD) / Math.cos(launch.padLat * RAD), -1, 1)) / RAD;
  const south = SOUTHWARD.test(place) || (launch.padLat > 25 && launch.padLon < -79 && launch.padLon > -82 && tilt > 60);
  return ((south ? 180 - east : east) + 360) % 360;
}

// ---- The climb -------------------------------------------------------------------

// Seconds after liftoff, distance over the ground and height, in kilometers.
const CLIMB = [
  [0, 0, 0], [20, 0.1, 1.2], [45, 1.6, 7], [70, 7, 17], [100, 24, 35], [130, 56, 56], [155, 98, 74], [190, 182, 98],
  [240, 330, 128], [300, 560, 155], [360, 850, 175], [420, 1210, 189], [480, 1640, 197], [520, 1950, 200]
];
const LAST = CLIMB.at(-1);
const ORBIT_SPEED = 7.35;
export const ORBIT_AT = LAST[0];
// A rocket that only goes up and comes back.
const HOP = { apogee: 105, length: 620, range: 60 };
// How long after liftoff a rocket is drawn.
export const FLIGHT_SECONDS = 45 * 60;

function climbAt(t) {
  if (t >= LAST[0]) return [LAST[1] + (t - LAST[0]) * ORBIT_SPEED, LAST[2]];
  let k = 0;
  while (CLIMB[k + 1][0] <= t) k += 1;
  const at = (i) => CLIMB[clamp(i, 0, CLIMB.length - 1)];
  const [p0, p1, p2, p3] = [at(k - 1), at(k), at(k + 1), at(k + 2)];
  const span = p2[0] - p1[0];
  const s = (t - p1[0]) / span;
  return [1, 2].map((c) => {
    const m1 = k === 0 ? 0 : ((p2[c] - p0[c]) / (p2[0] - p0[0])) * span;
    const m2 = p3 === p2 ? (c === 1 ? ORBIT_SPEED * span : 0) : ((p3[c] - p1[c]) / (p3[0] - p1[0])) * span;
    const s2 = s * s;
    const s3 = s2 * s;
    return Math.max(0, (2 * s3 - 3 * s2 + 1) * p1[c] + (s3 - 2 * s2 + s) * m1 + (3 * s2 - 2 * s3) * p2[c] + (s3 - s2) * m2);
  });
}

const hopAt = (t) => {
  const s = clamp(t / HOP.length, 0, 1);
  return [HOP.range * s, HOP.apogee * 4 * s * (1 - s)];
};

export function flightPlan(launch) {
  const lat = launch.padLat * RAD;
  const lon = launch.padLon * RAD;
  const heading = launchHeading(launch) * RAD;
  const up = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  const east = [-Math.sin(lon), Math.cos(lon), 0];
  const north = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)];
  const ahead = up.map((_, i) => north[i] * Math.cos(heading) + east[i] * Math.sin(heading));
  const hop = launch.orbitAbbrev === "Sub" && !/starship/i.test(launch.rocket || "");
  return { up, ahead, heading: heading / RAD, hop, seconds: hop ? HOP.length : FLIGHT_SECONDS };
}

// Where the rocket is `t` seconds after liftoff: a point in globe radii, and its height
// and speed.
export function flightAt(plan, t) {
  const at = plan.hop ? hopAt : climbAt;
  const clock = Math.max(0, t);
  const [along, height] = at(clock);
  const [along2, height2] = at(clock + 0.5);
  const angle = along / EARTH_RADIUS;
  const r = 1 + height / EARTH_RADIUS;
  return {
    point: plan.up.map((v, i) => (v * Math.cos(angle) + plan.ahead[i] * Math.sin(angle)) * r),
    height,
    along,
    speed: Math.hypot(along2 - along, height2 - height) / 0.5
  };
}

// The line of a flight between two moments, as the globe draws lines: x, y, z and
// strength, which `strength(t)` gives.
export function flightLine(plan, from, to, strength) {
  const steps = Math.max(2, Math.ceil((to - from) / 12));
  const out = new Float32Array((steps + 1) * 4);
  for (let i = 0; i <= steps; i += 1) {
    const t = from + ((to - from) * i) / steps;
    out.set(flightAt(plan, t).point, i * 4);
    out[i * 4 + 3] = i ? strength(t) : -Math.max(1e-4, strength(t));
  }
  return out;
}

const STAGES = [[0, "Liftoff"], [25, "Climbing"], [155, "First stage separates"], [185, "Second stage burning"], [ORBIT_AT, "In orbit"]];

export function flightStage(plan, t) {
  if (t < 0) return "On the pad";
  if (plan.hop) return t < 150 ? "Climbing" : t < 420 ? "At the edge of space" : t < HOP.length ? "Coming down" : "Landed";
  return STAGES.findLast(([from]) => t >= from)[1];
}
