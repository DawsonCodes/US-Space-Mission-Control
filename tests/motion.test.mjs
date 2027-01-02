// The movement helpers in js/motion.js. Each one has to do its job when nothing
// can move: under reduced motion, in an old browser, or in a test.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let reduced = false;
const frames = [];
globalThis.window = { matchMedia: () => ({ matches: reduced }), innerHeight: 800, requestAnimationFrame: (fn) => frames.push(fn) };

const m = await import("../js/motion.js");
const css = ["base", "layout", "components", "responsive"].map((f) => readFileSync(`styles/${f}.css`, "utf8")).join("\n");

let failures = 0;
const check = (label, fn) => {
  reduced = false; frames.length = 0;
  try { fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

const box = (left, top, width = 100, height = 50) => ({ left, top, width, height, right: left + width, bottom: top + height });
const el = (key, rect, runs = []) => ({
  key, runs, hidden: false, style: {},
  getAttribute: () => key,
  getBoundingClientRect: () => rect,
  animate(steps, options) { const run = { steps, options }; runs.push(run); return run; }
});
const list = (items) => ({ ...el("list", box(0, 0, 900, 4000)), items, querySelectorAll() { return this.items; } });

check("a card that is still there slides from where it was", () => {
  const container = list([el("a", box(0, 0)), el("b", box(300, 0))]);
  const b = el("b", box(0, 0));
  m.glide(container, ".card", "data-id", () => { container.items = [b]; });
  assert.equal(b.runs.length, 1);
  assert.match(b.runs[0].steps[0].transform, /translate\(300px, 0px\)/);
});

check("a card that did not move is left alone, and a new one fades in", () => {
  const container = list([el("a", box(0, 0))]);
  const a = el("a", box(0, 0)), n = el("n", box(300, 0));
  m.glide(container, ".card", "data-id", () => { container.items = [a, n]; });
  assert.equal(a.runs.length, 0);
  assert.equal(n.runs[0].steps[0].opacity, 0);
});

check("nothing below the screen is animated, however long the list is", () => {
  const container = list([]);
  const items = Array.from({ length: 495 }, (_, i) => el(`k${i}`, box(0, i * 60)));
  m.glide(container, ".card", "data-id", () => { container.items = items; });
  const moved = items.filter((i) => i.runs.length).length;
  assert.ok(moved > 0 && moved <= 14, `${moved} of 495 were animated`);
});

check("the render still happens, and its result comes back, with no animation", () => {
  let ran = 0;
  assert.equal(m.glide({ querySelectorAll: () => [] }, "x", "y", () => (ran += 1)), 1);
  reduced = true;
  const container = list([el("a", box(0, 0))]);
  const a = el("a", box(500, 0));
  m.glide(container, "x", "y", () => { container.items = [a]; ran += 1; });
  assert.equal(ran, 2);
  assert.equal(a.runs.length, 0, "reduced motion still moved something");
});

check("opening and closing always ends in the right state", () => {
  const plain = { hidden: true };
  m.slideToggle(plain, true);
  assert.equal(plain.hidden, false);
  m.slideToggle(plain, false);
  assert.equal(plain.hidden, true);

  const animated = el("body", box(0, 0));
  m.slideToggle(animated, false);
  assert.equal(animated.hidden, false, "it has to be visible while it closes");
  animated.runs[0].onfinish();
  assert.equal(animated.hidden, true);
  assert.equal(animated.style.overflow, "");
});

check("a number ends exactly on its value, and is set at once under reduced motion", () => {
  const strong = { textContent: "495" };
  m.rollNumber(strong, 10, 495, 1);
  const end = Date.now() + 15;
  while (Date.now() < end);
  while (frames.length) frames.shift()();
  assert.equal(strong.textContent, "495");
  reduced = true;
  m.rollNumber(strong, 10, 200);
  assert.equal(frames.length, 0);
});

check("a photo that is already loaded does not fade", () => {
  const added = [];
  const img = (complete) => ({ complete, classList: { add: () => added.push(complete), remove() {} }, addEventListener() {} });
  const container = { ...list([]), items: [img(true), img(false)] };
  m.fadeInPhotos(container);
  assert.deepEqual(added, [false]);
});

check("a matchMedia that throws counts as no preference", () => {
  const { matchMedia } = globalThis.window;
  globalThis.window.matchMedia = () => { throw new Error("no"); };
  assert.equal(m.prefersReducedMotion(), false);
  globalThis.window.matchMedia = matchMedia;
});

check("an animation played again runs its full length", () => {
  const { setTimeout: set, clearTimeout: clear } = globalThis;
  const timers = new Map();
  globalThis.setTimeout = (fn) => { timers.set(timers.size + 1, fn); return timers.size; };
  globalThis.clearTimeout = (id) => timers.delete(id);
  try {
    const classes = new Set();
    const button = { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) }, offsetWidth: 0 };
    m.replay(button, "is-saving", 900);
    m.replay(button, "is-saving", 900);
    assert.equal(timers.size, 1, "the first timer would cut the second run short");
    [...timers.values()][0]();
    assert.equal(classes.size, 0);
  } finally {
    Object.assign(globalThis, { setTimeout: set, clearTimeout: clear });
  }
});

// ---------- the stylesheet ---------------------------------------------------
check("every keyframe is used and every animation has keyframes", () => {
  const defined = new Set([...css.matchAll(/@keyframes (\w+)/g)].map((x) => x[1]));
  const rules = css.replace(/@keyframes \w+/g, "");
  for (const name of defined) assert.match(rules, new RegExp(`animation(-name)?:[^;]*\\b${name}\\b`), `${name} is never used`);
  for (const [, value] of rules.matchAll(/animation(?:-name)?:\s*([^;]+);/g)) {
    const name = /^[a-zA-Z]\w+/.exec(value)?.[0];
    if (name && name !== "none") assert.ok(defined.has(name), `${name} has no keyframes`);
  }
});

check("reduced motion also drops delays, so nothing waits to appear or to go", () => {
  const rule = /@media \(prefers-reduced-motion: reduce\) \{\s*\*,[\s\S]*?\n {2}\}/.exec(css)[0];
  for (const prop of ["animation-duration", "animation-delay", "transition-duration", "transition-delay"]) assert.ok(rule.includes(prop), prop);
});

check("a closed dialog cannot be clicked while it is still leaving", () => {
  assert.match(/\n\.overlay \{[^}]*\}/.exec(css)[0], /pointer-events:\s*none/);
});

if (failures > 0) { console.error(`\n${failures} motion check(s) failed.`); process.exit(1); }
console.log("\nMotion checks passed.");
