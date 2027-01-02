// The Earth page: keeps the time, moves the camera, and puts the satellites, the
// launches and their panels together on the globe.

import { AUTO_REFRESH_MS, SNAPSHOT_LAUNCHES } from "./config.js";
import { escapeHtml } from "./utils.js";
import { glide, prefersReducedMotion, replay, rollNumber } from "./motion.js";
import { changeCard, dropPanel, glideHeight, glideWidth, rollText, slideDetails, stepIn, swapText, trade } from "./earth-motion.js";
import { hasLaunchTime } from "./net-precision.js";
import { launchKey } from "./history-data.js";
import { applyOrgColors } from "./org-theme.js";
import { rocketName } from "./organizations.js";
import { EARTH_RADIUS, earthAngle, fromPlace, meanOrbit, positionAt, sunDirection, toEarthFixed, toPlace, orbitMinutes } from "./orbit.js";
import { GROUP_INDEX, orbitOf, POPULAR, SATELLITE_GROUPS, satelliteName, searchSatellites, unpackSatellites } from "./satellite-data.js";
import { createGlobe, toRadii, unpackBorders } from "./globe.js";
import { camera, clamp, dragged, FARTHEST, flight, groundAt, isHidden, mix, MOST_LEAN, NEAREST, placeOf, project, rangeFor, viewOf, wrapLon, zoomed } from "./globe-camera.js";
import { setupControls } from "./globe-controls.js";
import { coordinates, placeName, unpackCountries } from "./places.js";
import { clearSky, SKY_HEIGHT, SKY_WIDTH } from "./clouds.js";
import { download, downloadJson } from "./download.js";
import { flightAt, flightLine, flightPlan, flightStage, FLIGHT_SECONDS, ORBIT_AT } from "./launch-path.js";
import { askStatus, canDraw, isFlyingNow, launchNow, launchSites, launchState, nextLaunches, recentLaunches, WATCH_MS } from "./launch-watch.js";
import { groupRows, launchCard, launchColor, launchPlaceholders, launchRows, launchWhen, miles, missionClock, mph, popularPlaceholders, popularRow, satelliteCard, searchRows, shortName, shortTime } from "./earth-panels.js";

const $ = (id) => document.getElementById(id);
const els = {
  stage: $("earth"), canvas: $("globe"), marks: $("globeMarks"), tip: $("globeTip"), message: $("earthMessage"),
  messageTitle: $("messageTitle"), messageText: $("messageText"), retry: $("btnRetry"),
  sheet: $("earthSheet"), satellites: $("satellitePanel"), launches: $("launchPanel"), card: $("pickCard"),
  shown: $("satellitesShown"), all: $("satellitesAll"), search: $("satelliteSearch"), clearSearch: $("btnClearSatellite"), results: $("satelliteResults"),
  browse: $("satelliteBrowse"), popular: $("satellitePopular"), groups: $("satelliteGroups"), groupHead: $("groupHead"), allGroups: $("btnAllGroups"),
  layers: $("earthLayers"), about: $("earthAbout"), aboutText: $("aboutText"), updated: $("satelliteUpdated"), cloudNote: $("cloudNote"),
  launchSwitch: $("launchSwitch"), launchList: $("launchList"),
  live: $("btnLive"), liveText: $("liveText"), clock: $("earthClock"), slider: $("timeSlider"), speeds: $("speedSwitch"),
  zoomIn: $("btnZoomIn"), zoomOut: $("btnZoomOut"), home: $("btnHome")
};

const MINUTE = 60000;
const HOUR = 3600000;
const DAY = 86400000;
const still = prefersReducedMotion();
const narrow = () => window.innerWidth < 900;

// Clouds from weather satellites, made every three hours. Nothing is drawn when they
// cannot be had or are old.
const CLOUDS = "https://clouds.matteason.co.uk/images";
const CLOUDS_FRESH_MS = 30 * HOUR;

// ---- What is remembered between visits ----------------------------------------

const SAVED_KEY = "us-space-mission-control-earth";
const LAYERS = [["borders", "Borders"], ["clouds", "Clouds"], ["night", "Day and night"], ["sites", "Launch sites"]];

function readSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED_KEY)) || {};
    const known = (list, keys) => new Set((Array.isArray(list) ? list : []).filter((key) => keys.includes(key)));
    return { hidden: known(saved.hidden, SATELLITE_GROUPS.map((g) => g.key)), off: known(saved.off, LAYERS.map(([key]) => key)) };
  } catch {
    return { hidden: new Set(), off: new Set() };
  }
}
const { hidden: hiddenGroups, off: layersOff } = readSaved();

function save() {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify({ hidden: [...hiddenGroups], off: [...layersOff] }));
  } catch {
    // Private windows can refuse. The choice still holds for this visit.
  }
}

// ---- The clock --------------------------------------------------------------------

// `live` follows the real time. Otherwise the clock left `from` at `since` and runs
// `speed` times as fast.
const clock = { live: true, speed: 1, from: 0, since: 0 };
// ANIM-49. Going back to now runs through the time in between. { from, start, ms }
let sweep = null;
const LONGEST_SWEEP = 12.1 * HOUR;

function moment() {
  if (!clock.live) return clock.from + (Date.now() - clock.since) * clock.speed;
  if (!sweep) return Date.now();
  const t = (performance.now() - sweep.start) / sweep.ms;
  if (t < 1) return mix(sweep.from, Date.now(), t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
  sweep = null;
  return Date.now();
}

function setClock(time, speed = 1, through = null) {
  sweep = through;
  clock.live = time === null;
  clock.speed = clock.live ? 1 : speed;
  clock.from = time ?? 0;
  clock.since = Date.now();
  drawTime(true);
  wake();
}

const clockFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" });
const shortFormat = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const yearFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
// All a phone has room for next to the speeds.
const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
let clockText = "";
let clockTime = 0;

function drawTime(changed = false) {
  const time = moment();
  const near = Math.abs(time - Date.now());
  const old = near > 300 * DAY;
  const format = !narrow() ? (old ? yearFormat : clockFormat) : near < 20 * HOUR ? shortFormat : old || window.innerWidth < 425 ? dateFormat : dayFormat;
  const text = format.format(time);
  if (text !== clockText) {
    clockText = text;
    // Only a clock that ticks rolls its digits. One that runs is easier to read without.
    rollText(els.clock, text, !sweep && clock.speed === 1 && Math.abs(time - clockTime) < 1500);
  }
  clockTime = time;
  if (document.activeElement !== els.slider || changed || sweep) els.slider.value = String(clamp(Math.round((time - Date.now()) / MINUTE), -720, 720));
  if (!changed) return;
  const label = clock.live || narrow() ? "Live" : "Back to live";
  const relabel = () => {
    els.live.classList.toggle("is-live", clock.live);
    swapText(els.liveText, label);
  };
  if (els.liveText.textContent === label) relabel();
  else glideWidth(els.live, relabel);
  els.live.setAttribute("aria-label", clock.live ? "Live" : "Back to live");
  for (const button of els.speeds.querySelectorAll("button")) button.setAttribute("aria-pressed", String(Number(button.dataset.speed) === clock.speed));
}

// ---- The camera --------------------------------------------------------------------

let size = { width: 1, height: 1 };
let dotSize = 1;
let covered = 0;
let cam = camera();
let view = null;
let wantedRange = null;
let zoomPoint = null;
let trip = null;
let coast = [0, 0];
let shift = [0, 0];
let wantedShift = [0, 0];
// Until somebody touches it the globe turns slowly.
let drifting = !still;
// Showing the whole Earth, so it is fitted again when a panel opens or the window
// changes.
let whole = true;
// What the camera stays with: { kind: "satellite" } or { kind: "flight", launch }.
let following = null;

// The part of the window that no panel covers.
function freeArea() {
  const { width, height } = size;
  if (!narrow()) {
    const left = els.satellites.offsetWidth + 20;
    const right = els.sheet.querySelector(".earth-side").offsetWidth + 20;
    return { left, right, top: 30, bottom: 74 };
  }
  const landscape = width > height && height <= 500;
  const sheet = els.sheet.getBoundingClientRect();
  if (landscape) return { left: els.sheet.dataset.open ? sheet.width : 0, right: 50, top: 20, bottom: 10 };
  return { left: 0, right: 0, top: 112, bottom: Math.max(64, els.sheet.dataset.open ? sheet.height : 64) };
}

function wholeRange() {
  const free = freeArea();
  const room = Math.min(size.width - free.left - free.right, size.height - free.top - free.bottom);
  // Smaller dots on a small globe, so that they don't cover it.
  dotSize = clamp(room / 620, window.devicePixelRatio >= 2 ? 0.82 : 0.68, 1);
  return clamp(rangeFor(Math.max(80, room) * (narrow() ? 0.43 : 0.41), size.height), 1, FARTHEST);
}

// A long card can leave the launch list no room. The list comes back when it closes.
function fitSide() {
  const room = els.launches.parentElement.clientHeight - els.card.offsetHeight;
  els.launches.classList.toggle("is-tight", !narrow() && !els.card.hidden && room < 150);
}

function placeView(now = false) {
  fitSide();
  const free = freeArea();
  covered = free.right;
  wantedShift = [(free.left - free.right) / 2 / size.width, (free.top - free.bottom) / 2 / size.height];
  if (now || still) shift = [...wantedShift];
  if (whole && !trip && view) wantedRange = wholeRange();
  wake();
}

function flyTo(target, { then = null } = {}) {
  const to = { lift: 0, lean: 0, turn: 0, ...target };
  to.range = clamp(to.range, NEAREST, FARTHEST);
  coast = [0, 0];
  wantedRange = null;
  drifting = false;
  whole = false;
  if (still) {
    cam = camera(to);
    trip = null;
    then?.();
  } else {
    const path = flight(cam, to);
    trip = { path, start: performance.now(), then };
  }
  wake();
}

// Where the camera should be to stay with something that moves.
function followed(time) {
  if (following.kind === "satellite") {
    const { lat, lon, height } = selectedAt(time);
    return { lat: clamp(lat, -88, 88), lon, lift: height / EARTH_RADIUS };
  }
  const { plan } = following;
  const t = clamp((time - following.net) / 1000, 0, plan.seconds);
  const at = flightAt(plan, t);
  const { lat, lon } = placeOf(at.point);
  const grown = clamp(t / ORBIT_AT, 0, 1);
  return { lat, lon, lift: at.height / EARTH_RADIUS, range: mix(0.3, 0.95, grown * (2 - grown)), lean: mix(66, 48, grown), turn: plan.heading - 62 };
}

function moveCamera(dt, now, time) {
  let moving = false;
  for (const k of [0, 1]) {
    const gap = wantedShift[k] - shift[k];
    if (Math.abs(gap) < 0.0005) shift[k] = wantedShift[k];
    else {
      shift[k] += gap * (1 - Math.exp(-dt * 7));
      moving = true;
    }
  }
  if (trip) {
    const t = (now - trip.start) / trip.path.ms;
    cam = camera(trip.path.at(t));
    if (t >= 1) {
      const { then } = trip;
      trip = null;
      then?.();
    }
    return true;
  }
  if (following) {
    const to = followed(time);
    const k = still ? 1 : 1 - Math.exp(-dt * 9);
    cam = camera({
      ...cam,
      lat: cam.lat + (to.lat - cam.lat) * k,
      lon: wrapLon(cam.lon + wrapLon(to.lon - cam.lon) * k),
      lift: mix(cam.lift, to.lift, k),
      ...(to.range ? { range: mix(cam.range, to.range, k * 0.4), lean: mix(cam.lean, to.lean, k * 0.4), turn: cam.turn + wrapLon(to.turn - cam.turn) * k * 0.4 } : {})
    });
    moving = true;
  }
  if (wantedRange !== null) {
    const next = Math.exp(mix(Math.log(cam.range), Math.log(wantedRange), still ? 1 : 1 - Math.exp(-dt * 11)));
    cam = zoomed(cam, next, following ? null : zoomPoint);
    if (Math.abs(Math.log(cam.range / wantedRange)) < 0.002) wantedRange = null;
    moving = true;
  }
  if (coast[0] || coast[1]) {
    cam = dragged(cam, coast[0] * dt * 1000, coast[1] * dt * 1000, size.height);
    const slow = Math.exp(-dt * 2.6);
    coast = coast.map((v) => v * slow);
    if (Math.hypot(...coast) < 0.012) coast = [0, 0];
    moving = true;
  }
  if (drifting && scene.ready > 0.5) {
    cam = camera({ ...cam, lon: wrapLon(cam.lon - dt * 1.1) });
    moving = true;
  }
  return moving;
}

const stopFollowing = () => {
  if (!following) return;
  following = null;
  els.card.querySelector("[data-follow]")?.setAttribute("aria-pressed", "false");
};

// Straightens up again after a flight, keeping the place.
function level() {
  if (cam.lean < 1 && cam.lift < 0.001) return;
  flyTo({ lat: cam.lat, lon: cam.lon, range: Math.max(cam.range + cam.lift, 1.1) });
}

// ---- What is drawn ------------------------------------------------------------------

let globe = null;
let satellites = [];
let byId = new Map();
let countries = null;
let lines = {};
const wantShow = new Float32Array(12);
const scene = {
  view: null, time: 0, angle: 0, sun: [1, 0, 0], show: new Float32Array(12), grow: 0, skip: -1, ready: 0, starry: 0,
  cloudy: 0, dayOnly: 0, dotSize: 1, lines: [], glows: []
};
const fade = { borders: 0, clouds: 0 };
let haveClouds = false;

let selected = null;
let selectedOrbit = null;

function selectedAt(time) {
  const p = toEarthFixed(positionAt(selectedOrbit, time), earthAngle(time));
  return { point: toRadii(p), ...toPlace(p) };
}

// The path of the last turn and the one ahead, which is the same ring. It is brightest
// just behind the satellite.
const RING = 256;
const ring = new Float32Array((RING + 1) * 4);
// ANIM-52. The ring draws itself, starting at the satellite, and fades when it is done with.
const ORBIT_MS = 1100;
let orbitSince = 0;
let orbitLeft = null;
function drawOrbit(time, drawn) {
  const period = orbitMinutes(selectedOrbit) * MINUTE;
  const angle = earthAngle(time);
  for (let i = 0; i <= RING; i += 1) {
    const p = toEarthFixed(positionAt(selectedOrbit, time - period * (1 - i / RING)), angle);
    ring.set(toRadii(p), i * 4);
    const s = (0.2 + 0.8 * (i / RING) ** 4) * clamp((i / RING - 1 + drawn) * 14, 0.0001, 1);
    ring[i * 4 + 3] = i ? s : -s;
  }
  lines.orbit.set(ring);
}

// Rockets on their way at this moment of the clock. Usually none, now and then one.
let flights = [];
const plans = new Map();
const planOf = (launch) => {
  if (!plans.has(launch.id)) plans.set(launch.id, flightPlan(launch));
  return plans.get(launch.id);
};

function drawFlights(time) {
  const now = Date.now();
  const before = flights.length;
  flights = allLaunches().filter((l) => canDraw(l, time, now)).slice(0, lines.flights.length);
  if (flights.length !== before) drawMarks();
  flights.forEach((launch, i) => {
    const plan = planOf(launch);
    const t = (time - Date.parse(launch.net)) / 1000;
    const end = Math.min(t, plan.seconds);
    const { line, ahead } = lines.flights[i];
    line.set(flightLine(plan, 0, Math.max(1, end), (s) => 0.25 + 0.75 * Math.exp((s - end) / 160)));
    ahead.set(flightLine(plan, end, Math.max(end + 1, plan.hop ? plan.seconds : Math.max(ORBIT_AT + 240, end + 300)), (s) => Math.exp((end - s) / 260)));
    scene.lines.push({ line: ahead, color: "#ffffff", width: 1.4, strength: 0.38 }, { line, color: "#ffb35c", width: 2.6, strength: 1 });
    const { point } = flightAt(plan, end);
    const burning = t < ORBIT_AT && !(plan.hop && t > 150);
    const flicker = still || !burning ? 1 : 0.9 + 0.1 * Math.sin(performance.now() / 47) * Math.sin(performance.now() / 31);
    scene.glows.push({ at: point, color: burning ? "#ff9a3d" : "#cfe2ff", size: (burning ? 74 : 40) * flicker, core: burning ? 0.1 : 0.16, strength: 1 });
  });
  return flights.length > 0;
}

// ---- Names and marks on the globe -----------------------------------------------------

let marks = [];
const NAMED = [25544, 48274, 20580];

// The elements stay from one drawing to the next, so that a mark can change its size or
// leave instead of being swapped for another. ANIM-51 is them coming and going.
const drawn = new Map();
const used = new Set();
let fresh = 0;

function markElement(key, tag, className, html) {
  let mark = drawn.get(key);
  if (!mark) {
    mark = { el: document.createElement(tag), html: "", since: performance.now() };
    mark.el.style.setProperty("--i", String(Math.min(fresh, 10)));
    fresh += 1;
    drawn.set(key, mark);
    els.marks.append(mark.el);
  }
  const { el } = mark;
  if (mark.html !== html) el.innerHTML = mark.html = html;
  el.className = className + (performance.now() - mark.since < 1000 ? " is-new" : "");
  used.add(key);
  return el;
}

function removeMarks() {
  for (const [key, { el }] of drawn) {
    if (used.has(key)) continue;
    drawn.delete(key);
    if (still) el.remove();
    else {
      el.classList.add("is-gone");
      setTimeout(() => el.remove(), 240);
    }
  }
}

function drawMarks() {
  marks = [];
  fresh = 0;
  used.clear();
  const now = Date.now();
  if (!layersOff.has("sites")) {
    const soonest = nextLaunches(launches, now, 1)[0];
    for (const site of launchSites(launches, now)) {
      const launch = site.launches[0];
      const isNext = soonest && site.launches.includes(soonest);
      const el = markElement(`site ${site.key}`, "button", `site-mark${isNext ? " is-next" : ""}`, `<i aria-hidden="true"></i><span>${escapeHtml(site.name)} <b></b></span><em class="sr-only">${site.launches.length} planned ${site.launches.length === 1 ? "launch" : "launches"}</em>`);
      el.type = "button";
      el.dataset.site = launch.id;
      if (selected?.launch && site.launches.some((l) => l.id === selected.launch.id)) el.classList.add("is-picked");
      marks.push({ el, launch, point: fromPlace(site.lat, site.lon, 4), when: el.querySelector("b") });
    }
  }
  const named = NAMED.map((id) => byId.get(id)).filter((s) => s && !hiddenGroups.has(s.group));
  if (selected?.satellite && !named.includes(selected.satellite)) named.push(selected.satellite);
  for (const s of named) {
    const el = markElement(`satellite ${s.id}`, "div", `sat-mark${s === selected?.satellite ? " is-picked" : ""}`, `<span class="sat-name">${escapeHtml(shortName(s))}</span>`);
    el.setAttribute("aria-hidden", "true");
    const orbit = orbitOf(s);
    marks.push({ el, satellite: s, move: (time, angle) => toRadii(toEarthFixed(positionAt(orbit, time), angle)) });
  }
  for (const launch of flights) {
    const plan = planOf(launch);
    const el = markElement(`flight ${launch.id}`, "div", "sat-mark is-flight", `<span class="sat-name">${escapeHtml(rocketName(launch) || "Rocket")}</span>`);
    el.setAttribute("aria-hidden", "true");
    marks.push({ el, move: (time) => flightAt(plan, clamp((time - Date.parse(launch.net)) / 1000, 0, plan.seconds)).point });
  }
  removeMarks();
  drawCounts();
  if (view) placeMarks(moment());
}

function placeMarks(time) {
  const angle = earthAngle(time);
  const old = satellitesAreOld(time);
  // Names stay clear of the panel on the right, and go on the other side of their dot
  // when there is no room for them.
  const edge = size.width - covered;
  for (const mark of marks) {
    const point = mark.move ? mark.move(time, angle) : mark.point;
    const p = project(view, point);
    const away = p.w <= 0 || p.x < -40 || p.y < -40 || p.x > size.width + 40 || p.y > size.height + 40 || isHidden(view, point) || (mark.satellite && (old || p.x > edge));
    if (away !== mark.away) {
      mark.away = away;
      mark.el.classList.toggle("is-away", away);
    }
    const left = p.x > edge - (mark.launch ? 190 : 110);
    if (left !== mark.left) {
      mark.left = left;
      mark.el.classList.toggle("is-left", left);
    }
    if (!away) mark.el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
  }
  els.marks.classList.toggle("is-near", cam.range < 1.15 && !following);
  els.marks.classList.toggle("is-far", cam.range > 9);
  els.marks.classList.toggle("is-flying", following?.kind === "flight");
}

// The countdowns on the marks and in the list, once a second.
function drawCounts() {
  const now = Date.now();
  for (const { launch, when } of marks) if (when) when.textContent = hasLaunchTime(launch) ? launchWhen(launch, now) : "";
  for (const el of els.launchList.querySelectorAll("[data-when]")) {
    const launch = findLaunch(el.dataset.when);
    if (!launch) continue;
    rollText(el, launchWhen(launch, now));
    el.classList.toggle("is-live", isFlyingNow(launch, now));
  }
}

// An orbit a couple of weeks away from its numbers means nothing.
const satellitesAreOld = (time) => Math.abs(time - Date.now()) > 12 * DAY;

// ---- A frame -----------------------------------------------------------------------

let lastFrame = 0;
let lastDraw = 0;
let lastSecond = 0;
let lastFacts = 0;
let awake = 0;
let running = false;

// Keeps drawing every frame for a little while. Otherwise about 20 a second is enough
// for satellites, and easier on a battery.
function wake(ms = 600) {
  awake = Math.max(awake, performance.now() + ms);
}

function frame(now) {
  if (!running) return;
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  const time = moment();
  const moving = moveCamera(dt, now, time);
  const busy = moving || clock.speed !== 1 || flights.length || now < awake || scene.ready < 1 || (satellites.length && scene.grow < 1);
  if (!busy && now - lastDraw < 48) return;
  const since = Math.min(0.1, (now - lastDraw) / 1000);
  lastDraw = now;

  view = viewOf(cam, size.width, size.height, shift);
  scene.view = view;
  scene.time = time;
  scene.angle = earthAngle(time);
  const sun = sunDirection(time);
  scene.sun = [sun.x, sun.y, sun.z];

  const ease = (from, to, rate) => (still || Math.abs(to - from) < 0.004 ? to : from + (to - from) * (1 - Math.exp(-since * rate)));
  scene.ready = ready ? Math.min(1, scene.ready + (still ? 1 : since * 1.3)) : 0;
  scene.starry = scene.ready;
  const old = satellitesAreOld(time);
  scene.grow = satellites.length ? ease(scene.grow, old ? 0 : 1, 3) : 0;
  const quiet = flights.length && following?.kind === "flight" ? 0.3 : selected?.satellite ? 0.55 : 1;
  SATELLITE_GROUPS.forEach((g, i) => {
    wantShow[i] = hiddenGroups.has(g.key) ? 0 : 1;
    scene.show[i] = ease(scene.show[i], wantShow[i] * quiet, 9);
  });
  fade.borders = ease(fade.borders, layersOff.has("borders") ? 0 : 1, 8);
  fade.clouds = ease(fade.clouds, haveClouds && !layersOff.has("clouds") && Math.abs(time - Date.now()) < 2 * DAY ? 1 : 0, 3);
  scene.cloudy = fade.clouds < 0.01 ? 0 : fade.clouds;
  scene.dayOnly = ease(scene.dayOnly, layersOff.has("night") ? 1 : 0, 6);
  scene.dotSize = dotSize;

  scene.lines = [{ line: lines.borders, color: "#ffffff", width: 1, strength: 0.24 * fade.borders * scene.ready }];
  scene.glows = [];
  scene.skip = -1;
  if (selected?.satellite && !old) {
    const t = still ? 1 : clamp((now - orbitSince) / ORBIT_MS, 0, 1);
    const drawn = 1 - (1 - t) ** 3;
    drawOrbit(time, drawn * 1.08);
    const { point } = selectedAt(time);
    const { color } = SATELLITE_GROUPS[GROUP_INDEX[selected.satellite.group]];
    scene.lines.push({ line: lines.orbit, color, width: 2, strength: 0.95 });
    scene.glows.push({ at: point, color, size: 44 * mix(0.3, 1, Math.min(1, drawn * 1.6)), core: 0.16, strength: 1 });
    scene.skip = selected.index;
  } else if (orbitLeft) {
    const strength = 0.95 * (1 - (now - orbitLeft.since) / 320);
    if (strength > 0 && !old) scene.lines.push({ line: lines.orbit, color: orbitLeft.color, width: 2, strength });
    else orbitLeft = null;
  }
  drawFlights(time);
  globe.draw(scene);
  placeMarks(time);

  if (sweep) drawTime();
  if (now - lastFacts > 200) {
    lastFacts = now;
    drawFacts(time);
    drawTime();
    upgradeTextures();
  }
  if (now - lastSecond > 1000) {
    lastSecond = now;
    drawCounts();
  }
}

function start() {
  if (running || !globe || document.hidden) return;
  running = true;
  lastFrame = performance.now();
  requestAnimationFrame(frame);
}

function measure() {
  size = { width: els.stage.clientWidth || 1, height: els.stage.clientHeight || 1 };
  globe?.resize(size.width, size.height, Math.min(2, window.devicePixelRatio || 1));
  placeView(!running);
}

// ---- Picking ---------------------------------------------------------------------------

function address() {
  const url = new URL(window.location.href);
  for (const key of ["sat", "launch", "year"]) url.searchParams.delete(key);
  if (selected?.satellite) url.searchParams.set("sat", String(selected.satellite.id));
  if (selected?.launch) {
    url.searchParams.set("launch", selected.launch.id);
    // A launch leaves the lists in time. The year says which file it is in.
    const flown = recent.includes(selected.launch) ? String(selected.launch.net).slice(0, 4) : "";
    if (selected.year || flown) url.searchParams.set("year", selected.year || flown);
  }
  window.history.replaceState(window.history.state, "", url);
}

// ANIM-42. The card and the launch list under it move together.
let changing = false;
function moveCard(change) {
  if (changing) return change();
  changing = true;
  try {
    return changeCard(els.card, els.launches, change, { wide: !narrow() });
  } finally {
    changing = false;
  }
}

function openCard(kind, html) {
  moveCard(() => {
    els.card.innerHTML = html;
    els.card.dataset.kind = kind;
    els.card.classList.remove("is-flying");
    els.card.hidden = false;
    els.card.scrollTop = 0;
    drawFacts(moment());
    if (narrow()) openSheet("card");
    else fitSide();
  });
  stepIn(els.card.children, { y: 7, each: 32 });
}

function unselect({ refocus = false } = {}) {
  const had = selected;
  if (had?.satellite) orbitLeft = { color: SATELLITE_GROUPS[GROUP_INDEX[had.satellite.group]].color, since: performance.now() };
  selected = null;
  selectedOrbit = null;
  if (following) {
    stopFollowing();
    level();
  }
  if (els.sheet.dataset.open === "card") openSheet("");
  moveCard(() => {
    els.card.hidden = true;
    els.card.innerHTML = "";
    fitSide();
  });
  for (const row of els.launchList.querySelectorAll("[aria-current]")) row.removeAttribute("aria-current");
  address();
  drawMarks();
  wake();
  if (refocus && had) els.canvas.focus({ preventScroll: true });
}

function pickSatellite(id, { fly = false } = {}) {
  const satellite = byId.get(id);
  if (!satellite) return;
  stopFollowing();
  if (hiddenGroups.delete(satellite.group)) drawGroups();
  drifting = false;
  selected = { satellite, index: satellites.indexOf(satellite) };
  selectedOrbit = orbitOf(satellite);
  orbitSince = performance.now();
  openCard("satellite", satelliteCard(satellite));
  address();
  drawMarks();
  wake(ORBIT_MS + 100);
  if (fly) followSatellite();
  else if (cam.lean > 5) level();
}

// A low orbit is watched from above. A high one is seen whole, from the side.
function followSatellite() {
  const at = selectedAt(moment());
  const far = Math.hypot(...at.point);
  if (far < 2) {
    flyTo({ lat: clamp(at.lat, -88, 88), lon: at.lon, lift: at.height / EARTH_RADIUS, range: narrow() ? 2 : 1.5, lean: 42 }, {
      then: () => {
        if (!selected?.satellite) return;
        following = { kind: "satellite" };
        els.card.querySelector("[data-follow]")?.setAttribute("aria-pressed", "true");
      }
    });
    return;
  }
  const { a, e } = meanOrbit(selectedOrbit, moment());
  flyTo({ lat: clamp(at.lat + 16, -70, 70), lon: wrapLon(at.lon + 12), range: clamp(a * (1 + e) * (narrow() ? 4.6 : 3.5), 3, FARTHEST) });
}

// The numbers in the open card.
function drawFacts(time) {
  const set = (name, text, write = (el) => { el.textContent = text; }) => {
    const el = els.card.querySelector(name);
    if (el && el.textContent !== text) write(el, text);
  };
  const ticking = (el, text) => rollText(el, text, clock.live || clock.speed === 1);
  if (selected?.satellite) {
    const p = positionAt(selectedOrbit, time);
    const at = toPlace(toEarthFixed(p, earthAngle(time)));
    set('[data-live="height"]', miles(at.height));
    set('[data-live="speed"]', mph(Math.hypot(p.vx, p.vy, p.vz)));
    const name = countries ? placeName(countries, at.lat, at.lon) : "";
    set('[data-live="over"]', name.slice(0, 1).toUpperCase() + name.slice(1), swapText);
    set('[data-live="at"]', coordinates(at.lat, at.lon));
  } else if (selected?.launch) {
    const { launch } = selected;
    const net = Date.parse(launch.net);
    const now = Date.now();
    const flying = flights.includes(launch);
    const t = (time - net) / 1000;
    const box = els.card.querySelector("[data-flight]");
    if (box && els.card.classList.contains("is-flying") !== flying) {
      moveCard(() => {
        box.hidden = !flying;
        els.card.classList.toggle("is-flying", flying);
        placeView();
      });
    }
    if (flying) {
      const at = flightAt(planOf(launch), Math.min(t, planOf(launch).seconds));
      set("[data-height]", miles(at.height));
      set("[data-speed-now]", mph(at.speed));
      set("[data-stage]", flightStage(planOf(launch), t), swapText);
      set("[data-count]", missionClock(time - net), ticking);
      const isNow = clock.live;
      set("[data-state]", isNow ? "Live. The path and numbers are estimates." : `${net > now ? "Preview" : "Replay"}. The path and numbers are estimates.`);
    } else if (following?.kind === "flight" && following.launch.id === launch.id && t < 0) {
      set("[data-count]", missionClock(time - net), ticking);
      set("[data-state]", "On the pad", swapText);
    } else {
      set("[data-count]", hasLaunchTime(launch) && net > now ? shortTime(net - now) : "", ticking);
      set("[data-state]", hasLaunchTime(launch) && net > now ? "until launch" : launchState(launch, now));
    }
  }
}

// ---- Launches ------------------------------------------------------------------------------

let launches = [];
let recent = [];
let launchKind = "next";
// Whether each list has come: false, true or "failed".
const arrived = { next: false, recent: false };
// A launch from long ago that a link asked for.
let extra = null;

const allLaunches = () => (extra ? [...launches, ...recent, extra] : [...launches, ...recent]);
const findLaunch = (id) => allLaunches().find((l) => l.id === id || launchKey(l) === launchKey({ id }));

function drawLaunches() {
  const now = Date.now();
  const list = launchKind === "next" ? nextLaunches(launches, now) : recentLaunches(recent, now);
  const focus = els.launchList.contains?.(document.activeElement) && document.activeElement.dataset.launch;
  els.launchList.innerHTML = list.length || arrived[launchKind] === true
    ? launchRows(list, launchKind, now)
    : arrived[launchKind] ? `<p class="panel-meta">The launches didn't load. Reload the page to try again.</p>` : launchPlaceholders();
  if (focus) [...els.launchList.querySelectorAll("[data-launch]")].find((row) => row.dataset.launch === focus)?.focus({ preventScroll: true });
  els.sheet.querySelector('[data-panel="launches"]')?.classList.toggle("is-live", launches.some((l) => isFlyingNow(l, now)));
  markCurrent();
}

// ANIM-45. New launches step in, and the ones that were there slide to their place.
const updateLaunches = () => glideHeight(els.launches, () => glide(els.launchList, "[data-launch]", "data-launch", drawLaunches));

function markCurrent() {
  for (const row of els.launchList.querySelectorAll("[data-launch]")) {
    if (row.dataset.launch === selected?.launch?.id) row.setAttribute("aria-current", "true");
    else row.removeAttribute("aria-current");
  }
}

// A launch that has just left is on the home page until the history has it.
const detailsLink = (launch) =>
  launches.includes(launch) ? `./?mission=${encodeURIComponent(launch.id)}` : `history.html?launch=${encodeURIComponent(launchKey(launch))}`;

function pickLaunch(launch, { fly = true, year = "" } = {}) {
  const now = Date.now();
  stopFollowing();
  drifting = false;
  selectedOrbit = null;
  selected = { launch, year };
  const site = launchSites(launches, now).find((s) => s.launches.some((l) => l.id === launch.id));
  openCard("launch", launchCard(launch, now, { more: site ? site.launches.length - 1 : 0, link: detailsLink(launch) }));
  address();
  drawMarks();
  markCurrent();
  if (fly) flyTo({ lat: clamp(launch.padLat - 6, -80, 80), lon: launch.padLon, range: Math.min(wholeRange(), 1.25), lean: 18 });
}

// Runs the clock from just before liftoff and goes along with the rocket.
function playLaunch(launch) {
  const net = Date.parse(launch.net);
  const plan = planOf(launch);
  const isNow = isFlyingNow(launch, Date.now());
  const lead = still ? 0 : 26000;
  if (isNow) setClock(null);
  else setClock(net - lead, 10);
  following = { kind: "flight", launch, plan, net };
  drifting = false;
  const to = followed(isNow ? Date.now() : net);
  flyTo(to, { then: () => wake() });
  drawFacts(moment());
}

function toLive() {
  const from = moment();
  const gap = Math.abs(from - Date.now());
  // Staying with a satellite, the camera would race around the Earth with it.
  const longest = following?.kind === "satellite" ? 10 * MINUTE : LONGEST_SWEEP;
  const through = !still && gap > 20000 && gap < longest ? { from, start: performance.now(), ms: clamp(500 + gap / 50000, 500, 1300) } : null;
  setClock(null, 1, through);
  if (through) wake(through.ms + 200);
  if (following?.kind === "flight") {
    stopFollowing();
    level();
  }
}

// Near a launch the page asks how it went, a few times an hour at most.
let asked = 0;
async function watchLaunch() {
  const now = Date.now();
  const launch = launchNow(launches, now);
  if (!launch || document.hidden || now - asked < WATCH_MS) return;
  const t = now - Date.parse(launch.net);
  if (t < -6 * MINUTE || launch.statusId === 4) return;
  asked = now;
  try {
    const news = await askStatus(launch.id, { signal: AbortSignal.timeout?.(15000) });
    const changed = news.statusId !== launch.statusId;
    Object.assign(launch, news);
    updateLaunches();
    drawMarks();
    if (changed && selected?.launch === launch) pickLaunch(launch, { fly: false });
    wake();
  } catch {
    // The published file is still there, and the next look is a few minutes away.
  }
}

// ---- The panels ------------------------------------------------------------------------------

let satellitesLoading = true;
const numberFormat = new Intl.NumberFormat("en-US");

// ANIM-46. Counts from the number on show to the new one.
function countTo(el, to) {
  const from = Number(el.textContent.replace(/\D/g, ""));
  if (from === to) return;
  el.textContent = numberFormat.format(to);
  rollNumber(el, from, to, 620);
}

function drawGroups() {
  const counts = {};
  for (const s of satellites) counts[s.group] = (counts[s.group] || 0) + 1;
  const wanted = SATELLITE_GROUPS.filter((g) => counts[g.key] || satellitesLoading);
  const rows = [...els.groups.querySelectorAll("[data-group]")];
  if (rows.length === wanted.length && rows.every((row, i) => row.dataset.group === wanted[i].key)) {
    for (const row of rows) {
      const { group } = row.dataset;
      row.setAttribute("aria-pressed", String(!hiddenGroups.has(group)));
      const number = row.querySelector("b");
      if (!counts[group]) continue;
      number.classList.remove("is-loading");
      number.removeAttribute("aria-hidden");
      countTo(number, counts[group]);
    }
  } else {
    const focus = document.activeElement?.dataset?.group;
    els.groups.innerHTML = groupRows(counts, hiddenGroups, { loading: satellitesLoading });
    if (focus) els.groups.querySelector(`[data-group="${focus}"]`)?.focus();
  }
  els.groupHead.hidden = !wanted.length;
  swapText(els.allGroups, hiddenGroups.size ? "Show all" : "Hide all");
  if (!satellites.length) return;
  const shown = SATELLITE_GROUPS.reduce((sum, g) => sum + (hiddenGroups.has(g.key) ? 0 : counts[g.key] || 0), 0);
  countTo(els.shown, shown);
  const all = shown === satellites.length ? "" : ` of ${numberFormat.format(satellites.length)}`;
  const isNew = all && !els.all.textContent;
  els.all.textContent = all;
  if (isNew) stepIn([els.all], { x: 8, y: 0 });
}

function drawLayers() {
  els.layers.innerHTML = LAYERS.filter(([key]) => key !== "clouds" || haveClouds)
    .map(([key, label]) => `<button type="button" class="chip-button" data-layer="${key}" aria-pressed="${!layersOff.has(key)}">${label}</button>`)
    .join("");
}

function drawSearch() {
  const query = els.search.value.trim();
  const was = !els.results.hidden;
  els.clearSearch.hidden = !els.search.value;
  if (!query && !was) return;
  const change = () => {
    els.results.hidden = !query;
    els.browse.hidden = Boolean(query);
    if (query) els.results.innerHTML = searchRows(searchSatellites(satellites, query), { loading: satellitesLoading });
  };
  // ANIM-47. The results take the place of the groups, and move up as the search narrows.
  if (query && was) {
    glideHeight(els.satellites, () => glide(els.results, "[data-satellite]", "data-satellite", change, { duration: 280 }), { duration: 280 });
    return;
  }
  trade(els.satellites.querySelector(".earth-scroll"), change, { rows: () => (query ? els.results : els.browse).children });
}

const PANELS = { satellites: els.satellites, launches: els.launches, card: els.card };

// ANIM-50. On a phone the open panel drops away while the next one comes up.
function openSheet(name) {
  const last = els.sheet.dataset.open;
  if (last && last !== name && narrow()) dropPanel(PANELS[last]);
  els.sheet.dataset.open = name;
  for (const tab of els.sheet.querySelectorAll("[data-panel]")) tab.setAttribute("aria-expanded", String(tab.dataset.panel === name));
  placeView();
}

function setupPanels() {
  els.groups.addEventListener("click", (event) => {
    const key = event.target.closest("[data-group]")?.dataset.group;
    if (!key) return;
    if (!hiddenGroups.delete(key)) hiddenGroups.add(key);
    if (selected?.satellite && hiddenGroups.has(selected.satellite.group)) unselect();
    save();
    drawGroups();
    drawMarks();
    wake();
  });
  els.allGroups.addEventListener("click", () => {
    if (hiddenGroups.size) hiddenGroups.clear();
    else SATELLITE_GROUPS.forEach((g) => hiddenGroups.add(g.key));
    if (selected?.satellite && hiddenGroups.size) unselect();
    save();
    replay(els.groups, "is-sweeping", 700);
    drawGroups();
    drawMarks();
    wake();
  });
  els.layers.addEventListener("click", (event) => {
    const button = event.target.closest("[data-layer]");
    if (!button) return;
    const key = button.dataset.layer;
    if (!layersOff.delete(key)) layersOff.add(key);
    button.setAttribute("aria-pressed", String(!layersOff.has(key)));
    save();
    if (key === "sites") drawMarks();
    wake();
  });
  els.search.addEventListener("input", drawSearch);
  els.search.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    const first = searchSatellites(satellites, els.search.value, 1)[0];
    if (first) pickSatellite(first.id, { fly: true });
  });
  els.clearSearch.addEventListener("click", () => {
    els.search.value = "";
    drawSearch();
    els.search.focus();
  });
  els.satellites.addEventListener("click", (event) => {
    const id = Number(event.target.closest("[data-satellite]")?.dataset.satellite);
    if (id) pickSatellite(id, { fly: true });
  });
  els.launchList.addEventListener("click", (event) => {
    const launch = findLaunch(event.target.closest("[data-launch]")?.dataset.launch || "");
    if (launch) pickLaunch(launch);
  });
  els.launchSwitch.addEventListener("click", (event) => {
    const kind = event.target.closest("[data-launches]")?.dataset.launches;
    if (!kind || kind === launchKind) return;
    launchKind = kind;
    for (const button of els.launchSwitch.children) button.setAttribute("aria-pressed", String(button.dataset.launches === kind));
    // ANIM-43. Recent is on the right of Next, so it comes in from there.
    trade(els.launchList, drawLaunches, { direction: kind === "recent" ? 1 : -1 });
  });
  slideDetails(els.about, els.aboutText);
  els.marks.addEventListener("click", (event) => {
    const launch = findLaunch(event.target.closest("[data-site]")?.dataset.site || "");
    if (launch) pickLaunch(launch);
  });
  els.card.addEventListener("click", (event) => {
    if (event.target.closest("[data-close]")) return unselect({ refocus: true });
    if (event.target.closest("[data-play]")) return playLaunch(selected.launch);
    if (!event.target.closest("[data-follow]")) return undefined;
    if (following) stopFollowing();
    else followSatellite();
    return wake();
  });
  for (const tab of els.sheet.querySelectorAll("[data-panel]")) {
    tab.addEventListener("click", () => openSheet(els.sheet.dataset.open === tab.dataset.panel ? "" : tab.dataset.panel));
  }
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (els.search.value && document.activeElement === els.search) {
      els.search.value = "";
      drawSearch();
    } else if (selected) unselect({ refocus: true });
    else if (els.sheet.dataset.open) openSheet("");
  });
}

function setupTime() {
  els.live.addEventListener("click", () => !clock.live && toLive());
  els.speeds.addEventListener("click", (event) => {
    const speed = Number(event.target.closest("[data-speed]")?.dataset.speed);
    if (!speed) return;
    if (speed === 1 && clock.live) return;
    setClock(moment(), speed);
  });
  els.slider.addEventListener("input", () => {
    if (following?.kind === "flight") stopFollowing();
    const minutes = Number(els.slider.value);
    // The middle of the slider is now, and a little sticky.
    if (Math.abs(minutes) < 9) setClock(null);
    else setClock(Date.now() + minutes * MINUTE, 1);
  });
}

function setupCamera() {
  let hoverTimer = 0;
  let hoverAt = null;
  const hover = () => {
    hoverTimer = 0;
    const found = hoverAt && !trip && scene.grow > 0.5 ? globe.satelliteAt({ ...scene, show: wantShow }, hoverAt.x, hoverAt.y, 9) : -1;
    const s = satellites[found];
    els.canvas.classList.toggle("is-over", Boolean(s));
    els.tip.hidden = !s || s === selected?.satellite;
    if (!s) return;
    els.tip.innerHTML = `${escapeHtml(satelliteName(s.name))}<small>${SATELLITE_GROUPS[GROUP_INDEX[s.group]].label}</small>`;
    const left = hoverAt.x > size.width - 260;
    els.tip.style.transform = `translate(${hoverAt.x + (left ? -14 : 14)}px, ${hoverAt.y + 14}px)${left ? " translateX(-100%)" : ""}`;
  };
  const zoom = (factor, at, now = false) => {
    drifting = false;
    whole = false;
    trip = null;
    if (following?.kind === "flight") stopFollowing();
    const range = clamp((wantedRange ?? cam.range) * factor, NEAREST, FARTHEST);
    const ground = at && view ? groundAt(view, at.x, at.y) : null;
    zoomPoint = ground ? placeOf(ground) : null;
    if (now) {
      cam = zoomed(cam, range, following ? null : zoomPoint);
      wantedRange = null;
    } else wantedRange = range;
    wake();
  };
  const home = () => {
    stopFollowing();
    flyTo({ lat: clamp(cam.lat, -35, 35), lon: cam.lon, range: wholeRange() }, { then: () => { whole = true; } });
  };

  setupControls(els.canvas, {
    grab() {
      drifting = false;
      coast = [0, 0];
      wantedRange = null;
      if (trip) trip = null;
      wake();
    },
    drag(dx, dy) {
      stopFollowing();
      cam = camera({ ...dragged(cam, dx, dy, size.height), lift: 0 });
      wake();
    },
    release(vx, vy) {
      if (!still) coast = [clamp(vx, -2.4, 2.4), clamp(vy, -2.4, 2.4)];
      wake();
    },
    lean(dx, dy) {
      stopFollowing();
      cam = camera({ ...cam, lean: clamp(cam.lean - dy * 0.25, 0, MOST_LEAN), turn: wrapLon(cam.turn - dx * 0.25) });
      wake();
    },
    zoom,
    home,
    key(x, y) {
      stopFollowing();
      drifting = false;
      trip = null;
      const step = clamp(cam.range * 5, 2, 12);
      const to = { lat: clamp(cam.lat + y * step, -88, 88), lon: wrapLon(cam.lon + x * step) };
      cam = camera({ ...cam, ...to });
      wake();
    },
    hover(at) {
      hoverAt = at;
      if (!at) hover();
      else if (!hoverTimer) hoverTimer = setTimeout(hover, 50);
    },
    pick(at, pointer) {
      const reach = pointer === "mouse" ? 11 : 24;
      const found = scene.grow > 0.5 ? globe.satelliteAt({ ...scene, show: wantShow }, at.x, at.y, reach) : -1;
      if (found >= 0) pickSatellite(satellites[found].id);
      else if (selected) unselect();
      else if (els.sheet.dataset.open) openSheet("");
    }
  });
  els.zoomIn.addEventListener("click", () => zoom(0.62, null));
  els.zoomOut.addEventListener("click", () => zoom(1.6, null));
  els.home.addEventListener("click", home);
}

// ---- Loading ---------------------------------------------------------------------------------

let ready = false;

const json = downloadJson;
const picture = async (path) => createImageBitmap(await download(path), { colorSpaceConversion: "none", premultiplyAlpha: "none" });

// The maps come in three sizes. The small one is on screen first, the middle one
// follows, and the large one only when somebody zooms in on a machine that can hold it.
let mapSize = 0;
let mapLoading = false;
async function loadMaps(width) {
  if (mapLoading || width <= mapSize || width > globe.largest) return;
  mapLoading = true;
  try {
    const [day, lights] = await Promise.all([picture(`assets/earth/day-${width}.webp`), picture(`assets/earth/lights-${width}.webp`)]);
    globe.setTexture("day", day);
    globe.setTexture("lights", lights);
    day.close();
    lights.close();
    mapSize = width;
    wake();
  } finally {
    mapLoading = false;
  }
}

function upgradeTextures() {
  if (mapLoading || !mapSize || navigator.connection?.saveData) return;
  const pixels = size.height * Math.min(2, window.devicePixelRatio || 1);
  if (mapSize < 4096 && (pixels > 700 || cam.range < 2)) loadMaps(4096).catch(() => { mapSize = Math.max(mapSize, 4096); });
  else if (mapSize === 4096 && cam.range < 1.4 && !narrow() && (navigator.deviceMemory || 8) >= 4) loadMaps(8192).catch(() => { mapSize = 8192; });
}

async function loadClouds() {
  const when = await download(`${CLOUDS}/clouds-captured-datetime.txt`, { cache: "no-cache" }).then((file) => file.text());
  const taken = Date.parse(when.trim());
  if (!(Date.now() - taken < CLOUDS_FRESH_MS)) return;
  const image = await picture(`${CLOUDS}/${narrow() ? "2048x1024" : "4096x2048"}/clouds.jpg`);
  const small = Object.assign(document.createElement("canvas"), { width: SKY_WIDTH, height: SKY_HEIGHT }).getContext("2d");
  small.imageSmoothingQuality = "high";
  small.drawImage(image, 0, 0, SKY_WIDTH, SKY_HEIGHT);
  const map = small.getImageData(0, 0, SKY_WIDTH, SKY_HEIGHT).data.filter((_, i) => i % 4 === 0);
  globe.setGrid("clearSky", clearSky(map), SKY_WIDTH, SKY_HEIGHT);
  globe.setTexture("clouds", image);
  image.close();
  haveClouds = true;
  const ago = Math.max(1, Math.round((Date.now() - taken) / HOUR));
  els.cloudNote.hidden = false;
  els.cloudNote.innerHTML = `Clouds are as weather satellites saw them about ${ago} ${ago === 1 ? "hour" : "hours"} ago. Contains modified EUMETSAT data, by way of <a href="https://github.com/matteason/live-cloud-maps" target="_blank" rel="noopener">Live Cloud Maps</a>.`;
  glideHeight(els.satellites, () => glide(els.layers, "[data-layer]", "data-layer", drawLayers));
  wake(1500);
}

let popularHtml = "";
function addSatellites(file) {
  satellites = [...satellites, ...unpackSatellites(file)];
  byId = new Map(satellites.map((s) => [s.id, s]));
  globe.setSatellites(satellites.map((s) => ({ orbit: orbitOf(s), group: GROUP_INDEX[s.group] })));
  if (selected?.satellite) selected.index = satellites.indexOf(selected.satellite);
  const popular = popularRow(POPULAR.map((id) => byId.get(id)).filter(Boolean));
  if (popular !== popularHtml) {
    popularHtml = popular;
    glideHeight(els.satellites, () => { els.popular.innerHTML = popular; });
    stepIn(els.popular.children);
  }
  const updated = Math.min(Date.now(), Date.parse(file.updated));
  els.updated.textContent = `Every satellite listed as active is shown. The orbits were last collected on ${new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric" }).format(updated)}.`;
  drawGroups();
  drawMarks();
  drawSearch();
  wake(1500);
}

async function loadLaunches() {
  launches = (await json(SNAPSHOT_LAUNCHES)).launches || [];
  arrived.next = true;
  if (selected?.launch) selected.launch = findLaunch(selected.launch.id) || selected.launch;
  updateLaunches();
  drawMarks();
  wake();
}

const yearFile = async (year) => (await json(`data/history/${year}.json`)).launches || [];

async function loadRecent() {
  const { years } = await json("data/history/index.json");
  const year = new Date().getUTCFullYear();
  const files = await Promise.allSettled([year, year - 1].filter((y) => years[y]).map(yearFile));
  recent = recentLaunches(files.flatMap((f) => f.value || []), Date.now(), 24);
  arrived.recent = true;
  updateLaunches();
  wake();
}

// A link can name a satellite, or a launch from any year. It waits only for the file the
// answer is in, and gives way when something has been picked by then.
async function openLink(files) {
  const params = new URLSearchParams(window.location.search);
  const sat = Number(params.get("sat"));
  const id = params.get("launch");
  if (sat) {
    await files.main;
    if (!byId.has(sat)) await files.networks;
    if (!selected) pickSatellite(sat, { fly: true });
  }
  if (!id) return;
  const year = /^\d{4}$/.test(params.get("year") || "") ? params.get("year") : "";
  await files.launches;
  let launch = findLaunch(id);
  if (!launch && year) {
    launch = (await yearFile(year)).find((l) => launchKey(l) === launchKey({ id }));
    extra = launch || null;
  } else if (!launch) {
    await files.recent;
    launch = findLaunch(id);
  }
  if (!launch || selected || !Number.isFinite(launch.padLat)) return;
  pickLaunch(launch, { year: extra ? year : "" });
}

function fail(title, text, canRetry = true) {
  els.messageTitle.textContent = title;
  els.messageText.textContent = text;
  els.retry.hidden = !canRetry;
  els.message.hidden = false;
  els.stage.classList.add("is-off");
}

function gaveUp(kind) {
  if (arrived[kind]) return;
  arrived[kind] = "failed";
  updateLaunches();
}

async function load() {
  // The same first view wherever it is opened: the visitor's own side of the world,
  // going by the time zone.
  const lon = clamp(-new Date().getTimezoneOffset() / 4, -180, 180);
  cam = camera({ lat: 22, lon, range: wholeRange() });
  const quietly = (work) => work.catch((error) => console.warn("[Earth]", error));
  const details = [
    quietly(json("assets/earth/stars.json").then(globe.setStars)),
    quietly(json("assets/earth/borders.json").then((file) => lines.borders.set(unpackBorders(file))))
  ];
  // Only the map is needed to show the globe.
  await loadMaps(2048);
  ready = true;
  if (!still) {
    const to = cam;
    cam = camera({ ...to, lon: wrapLon(to.lon + 34), range: to.range * 1.45 });
    flyTo(to, { then: () => { drifting = whole = !selected; } });
  }
  start();

  // Nothing below waits for more than it uses, so one missing file costs one feature.
  const main = quietly(json("data/satellites/main.json").then(addSatellites));
  const files = {
    main,
    networks: main.then(() => quietly(json("data/satellites/networks.json").then(addSatellites))),
    launches: quietly(loadLaunches()).then(() => gaveUp("next")),
    recent: quietly(loadRecent()).then(() => gaveUp("recent"))
  };
  files.networks.then(() => {
    satellitesLoading = false;
    glideHeight(els.satellites, () => {
      drawGroups();
      if (!satellites.length) els.popular.innerHTML = `<p class="panel-meta">The satellites didn't load. Reload the page to try again.</p>`;
    });
    drawSearch();
  });
  details.push(quietly(json("assets/earth/countries.json").then((file) => { countries = unpackCountries(file); })));
  const link = quietly(openLink(files));
  const live = Promise.all([files.launches, link]).then(watchLaunch).then(() => {
    // Opened while a rocket is on its way up: that is the thing to see.
    const flying = launches.find((l) => isFlyingNow(l, Date.now()));
    if (flying && !selected) pickLaunch(flying);
  });
  files.networks.then(loadClouds).catch(() => {});
  await Promise.all([...details, ...Object.values(files), link, live]);
  els.stage.dataset.ready = "true";
}

function init() {
  applyOrgColors();
  drawLayers();
  drawGroups();
  els.popular.innerHTML = popularPlaceholders();
  drawLaunches();
  drawTime(true);
  // ANIM-44 has been and gone by then.
  setTimeout(() => els.stage.classList.remove("is-opening"), 1600);
  els.retry.addEventListener("click", () => window.location.reload());
  globe = createGlobe(els.canvas);
  if (!globe) {
    fail("The globe can't be drawn here", "It needs WebGL 2, which this browser does not have or has turned off. A current version of any major browser has it.", false);
    return;
  }
  globe.setGroupStyles(SATELLITE_GROUPS);
  lines = {
    borders: globe.createLine(),
    orbit: globe.createLine(),
    flights: [0, 1, 2].map(() => ({ line: globe.createLine(), ahead: globe.createLine() }))
  };
  setupPanels();
  setupTime();
  setupCamera();
  measure();
  window.addEventListener("resize", measure);
  els.canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    running = false;
    fail("The globe stopped", "The browser closed it to free up memory. Try again to carry on.");
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) running = false;
    else {
      start();
      watchLaunch();
    }
  });
  setInterval(watchLaunch, 20000);
  setInterval(() => !document.hidden && loadLaunches().catch(() => {}), AUTO_REFRESH_MS);
  load().catch((error) => {
    console.error("[Earth]", error);
    fail("The globe didn't load", "Check your connection and try again.");
  });
}

init();
