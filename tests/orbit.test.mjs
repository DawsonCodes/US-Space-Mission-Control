// Where the satellites are: the orbit model against the test case published with it,
// the turning Earth, the Sun, and the camera over the globe.

import assert from "node:assert/strict";
import { createOrbit, earthAngle, EARTH_RADIUS, fromPlace, meanOrbit, orbitMinutes, positionAt, sunDirection, toEarthFixed, toPlace } from "../js/orbit.js";
import { camera, dragged, FARTHEST, flight, groundAt, isHidden, NEAREST, onGlobe, placeOf, project, rangeFor, viewOf, wrapLon, zoomed } from "../js/globe-camera.js";

let failures = 0;
const check = (label, fn) => {
  try { fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};
const near = (actual, expected, within, what = "value") =>
  assert.ok(Math.abs(actual - expected) <= within, `${what} is ${actual}, expected ${expected} within ${within}`);

const MINUTE = 60000;
const RAD = Math.PI / 180;

// Satellite 5 from "Revisiting Spacetrack Report #3" by Vallado and others.
const vanguard = createOrbit({
  epoch: Date.UTC(2000, 0, 1) + (179.78495062 - 1) * 86400000,
  inclination: 34.2682, node: 348.7242, eccentricity: 0.1859667, perigee: 331.7664, anomaly: 19.3264, motion: 10.82419157, drag: 0.28098e-4
});
const station = createOrbit({
  epoch: Date.UTC(2027, 0, 1, 12), inclination: 51.63, node: 120, eccentricity: 0.0006, perigee: 40, anomaly: 200, motion: 15.49, drag: 1.2e-4
});

check("positions match the published test case to a meter", () => {
  const cases = [
    [0, [7022.46529266, -1400.08296755, 0.03995155], [1.893841015, 6.405893759, 4.53480725]],
    [360, [-7154.03120202, -3783.17682504, -3536.19412294], [4.741887409, -4.151817765, -2.093935425]]
  ];
  for (const [minutes, [x, y, z], [vx, vy, vz]] of cases) {
    const p = positionAt(vanguard, vanguard.epoch + minutes * MINUTE);
    for (const [key, want] of Object.entries({ x, y, z })) near(p[key], want, 0.001, `${key} at ${minutes}`);
    for (const [key, want] of Object.entries({ vx, vy, vz })) near(p[key], want, 1e-6, `${key} at ${minutes}`);
  }
});

check("a low orbit has the height, speed and time of one", () => {
  const time = station.epoch + 500 * MINUTE;
  const p = positionAt(station, time);
  const at = toPlace(toEarthFixed(p, earthAngle(time)));
  assert.ok(at.height > 390 && at.height < 450, `height ${at.height}`);
  near(Math.hypot(p.vx, p.vy, p.vz), 7.66, 0.03, "speed");
  near(orbitMinutes(station), 92.96, 0.1, "minutes");
  assert.ok(Math.abs(at.lat) <= 51.9);
});

check("the shape the graphics card draws from stays close to the exact position", () => {
  for (const orbit of [vanguard, station]) {
    const time = orbit.epoch + 777 * MINUTE;
    const m = meanOrbit(orbit, time);
    let E = m.anomaly;
    for (let k = 0; k < 12; k += 1) E -= (E - m.e * Math.sin(E) - m.anomaly) / (1 - m.e * Math.cos(E));
    const x = m.a * (Math.cos(E) - m.e);
    const y = m.a * Math.sqrt(1 - m.e * m.e) * Math.sin(E);
    const u = x * Math.cos(m.perigee) - y * Math.sin(m.perigee);
    const v = x * Math.sin(m.perigee) + y * Math.cos(m.perigee);
    const p = positionAt(orbit, time);
    const off = Math.hypot(
      (Math.cos(m.node) * u - Math.sin(m.node) * Math.cos(m.i) * v) * EARTH_RADIUS - p.x,
      (Math.sin(m.node) * u + Math.cos(m.node) * Math.cos(m.i) * v) * EARTH_RADIUS - p.y,
      Math.sin(m.i) * v * EARTH_RADIUS - p.z
    );
    assert.ok(off < 25, `${off} km apart`);
  }
});

check("the Earth turns once a sidereal day", () => {
  near(earthAngle(Date.UTC(2000, 0, 1, 12)) / RAD, 280.46, 0.01);
  const t = Date.UTC(2027, 5, 1);
  near(Math.cos(earthAngle(t + 86164090.5) - earthAngle(t)), 1, 1e-9);
});

check("the Sun is overhead where it should be", () => {
  near(placeOf(Object.values(sunDirection(Date.UTC(2027, 2, 20, 20, 25)))).lat, 0, 0.02, "equinox");
  near(placeOf(Object.values(sunDirection(Date.UTC(2027, 5, 21, 14, 11)))).lat, 23.43, 0.02, "solstice");
  near(placeOf(Object.values(sunDirection(Date.UTC(2027, 3, 15, 12)))).lon, 0, 0.3, "noon in Greenwich");
});

check("a place and the point it is drawn at agree", () => {
  for (const [lat, lon] of [[28.5, -80.6], [-34.9, 138.6], [85, 10], [0, 180]]) {
    const at = placeOf(fromPlace(lat, lon, 400));
    near(at.lat, lat, 1e-6);
    near(wrapLon(at.lon - lon), 0, 1e-6);
  }
  near(Math.hypot(...fromPlace(10, 20, EARTH_RADIUS)), 2, 1e-9);
});

check("what the camera looks at is in the middle, and the middle is on the ground", () => {
  const view = viewOf(camera({ lat: 28, lon: -80, range: 2, lean: 30, turn: 20 }), 1000, 700, [0.1, -0.05]);
  const p = project(view, onGlobe(28, -80));
  near(p.x, 600, 0.01);
  near(p.y, 315, 0.01);
  const back = project(view, groundAt(view, 640, 400));
  near(back.x, 640, 0.05);
  near(back.y, 400, 0.05);
  assert.equal(groundAt(viewOf(camera({ range: 9 }), 1000, 700), 2, 2), null);
});

check("north is up, east is right, and the far side is hidden", () => {
  const view = viewOf(camera({ lat: 0, lon: 0, range: 2 }), 1000, 700);
  assert.ok(project(view, onGlobe(0, 10)).x > 500);
  assert.ok(project(view, onGlobe(10, 0)).y < 350);
  assert.equal(isHidden(view, onGlobe(0, 0)), false);
  assert.equal(isHidden(view, onGlobe(0, 180)), true);
});

check("the globe follows a drag and stays in range", () => {
  const cam = camera({ lat: 0, lon: 0, range: 2 });
  assert.ok(dragged(cam, 50, 0, 700).lon < 0, "dragging right shows what is to the west");
  assert.ok(dragged(cam, 0, 50, 700).lat > 0, "dragging down shows what is to the north");
  assert.equal(dragged(camera({ lat: 80 }), 0, 9000, 700).lat, 88);
  assert.equal(zoomed(cam, 0).range, NEAREST);
  assert.equal(zoomed(cam, 1e6).range, FARTHEST);
  const towards = zoomed(cam, 1, { lat: 20, lon: 30 });
  assert.ok(towards.lat > 0 && towards.lon > 0);
});

check("the whole globe can be fitted to a number of pixels", () => {
  const view = viewOf(camera({ lat: 0, lon: 0, range: rangeFor(300, 900) }), 900, 900);
  assert.ok(groundAt(view, 450 + 298, 450), "just inside the edge");
  assert.equal(groundAt(view, 450 + 302, 450), null, "just outside it");
});

check("a flight starts and ends where it says and takes the short way", () => {
  const from = camera({ lat: 10, lon: 170, range: 3 });
  const path = flight(from, camera({ lat: -5, lon: -170, range: 1 }));
  near(path.at(0).lon, 170, 1e-6);
  near(path.at(1).lon, -170, 1e-6);
  near(path.at(1).range, 1, 1e-9);
  assert.ok(Math.abs(path.at(0.5).lon) > 175, "it went the long way round");
  assert.ok(path.ms >= 800 && path.ms <= 2600);
});

if (failures > 0) { console.error(`\n${failures} orbit check(s) failed.`); process.exit(1); }
console.log("\nOrbit checks passed.");
