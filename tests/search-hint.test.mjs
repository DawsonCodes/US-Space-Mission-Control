// The typewriter in the search field: when it runs, when it gets out of the way,
// and what it suggests. Time is driven by hand, so nothing here waits.

import assert from "node:assert/strict";

const PLACEHOLDER = "Search missions…";

const events = () => {
  const listeners = {};
  return {
    listeners,
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); },
    fire(type) { (listeners[type] || []).forEach((f) => f({ target: this })); }
  };
};
const makeInput = () => ({ value: "", placeholder: "", ...events() });
const makeHint = () => {
  const term = { textContent: "" };
  const classes = new Set();
  return {
    term,
    hidden: true,
    classes,
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
    querySelector: (sel) => (sel === "[data-term]" ? term : null)
  };
};

let reduced = false;
let activeElement = null;
let visibility = "visible";
const doc = events();
globalThis.document = {
  get activeElement() { return activeElement; },
  get visibilityState() { return visibility; },
  addEventListener: doc.addEventListener,
  removeEventListener: doc.removeEventListener
};
// One timer at a time is all the typewriter ever has.
let pending = null;
globalThis.window = {
  matchMedia: (q) => ({ matches: reduced && /reduce/.test(q) }),
  setTimeout: (fn, ms) => { pending = { fn, ms }; return 1; },
  clearTimeout: () => { pending = null; }
};
const tick = (n = 1) => { for (let i = 0; i < n && pending; i += 1) { const { fn } = pending; pending = null; fn(); } };

const { setupSearchHint, shuffled, TERMS } = await import("../js/search-hint.js");

let failures = 0;
const check = (label, fn) => {
  reduced = false; activeElement = null; visibility = "visible"; pending = null;
  try { fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};
// Every word it types, in order, without waiting for any of them.
const typed = (hint, count) => {
  const words = [];
  let last = "";
  for (let i = 0; i < 20000 && words.length < count; i += 1) {
    tick();
    const now = hint.term.textContent;
    if (now.length < last.length && (words.at(-1) !== last || !words.length) && !words.at(-1)?.startsWith(last)) words.push(last);
    last = now;
  }
  return words;
};

check("reduced motion keeps a plain placeholder", () => {
  reduced = true;
  const input = makeInput(), hint = makeHint();
  setupSearchHint(input, hint)();
  assert.equal(input.placeholder, PLACEHOLDER);
  assert.equal(hint.hidden, true);
});

check("an empty field shows the typewriter in place of the placeholder", () => {
  const input = makeInput(), hint = makeHint();
  const dispose = setupSearchHint(input, hint);
  assert.equal(hint.hidden, false);
  assert.equal(input.placeholder, "", "both would be drawn on top of each other");
  // One step to pick a term and two letters, which is all there is of "H3".
  tick(3);
  assert.equal(hint.term.textContent.length, 2, "nothing was typed");
  dispose();
});

check("the caret is solid while typing and blinks while it waits", () => {
  const input = makeInput(), hint = makeHint();
  const dispose = setupSearchHint(input, hint, { finds: (t) => t === "Starship" });
  assert.ok(!hint.classes.has("is-typing"));
  tick(4);
  assert.ok(hint.classes.has("is-typing"));
  tick(5);
  assert.equal(hint.term.textContent, "Starship");
  assert.ok(!hint.classes.has("is-typing"), "a finished word should sit with a blinking caret");
  assert.ok(pending.ms >= 1500, "the word goes before it can be read");
  dispose();
});

check("focus hands the field over, and leaving it empty brings the typewriter back", () => {
  const input = makeInput(), hint = makeHint();
  const dispose = setupSearchHint(input, hint);
  activeElement = input;
  input.fire("focus");
  assert.equal(hint.hidden, true);
  assert.equal(input.placeholder, PLACEHOLDER);
  activeElement = null;
  input.fire("blur");
  assert.equal(hint.hidden, false);
  dispose();
});

check("it never covers what has been typed", () => {
  const input = makeInput(), hint = makeHint();
  const dispose = setupSearchHint(input, hint);
  input.value = "starship";
  input.fire("input");
  assert.equal(hint.hidden, true);
  activeElement = null;
  input.fire("blur");
  assert.equal(hint.hidden, true);
  dispose();
});

check("a hidden tab stops the timer", () => {
  const input = makeInput(), hint = makeHint();
  const dispose = setupSearchHint(input, hint);
  visibility = "hidden";
  doc.fire("visibilitychange");
  assert.equal(pending, null);
  visibility = "visible";
  doc.fire("visibilitychange");
  assert.ok(pending);
  dispose();
});

check("it only suggests searches that find something", () => {
  const input = makeInput(), hint = makeHint();
  const allowed = new Set(["Japan", "Vega", "Moon"]);
  const dispose = setupSearchHint(input, hint, { finds: (t) => allowed.has(t) });
  const words = typed(hint, 6);
  assert.equal(words.length, 6);
  for (const word of words) assert.ok(allowed.has(word), word);
  words.reduce((a, b) => { assert.notEqual(a, b, "the same word twice running"); return b; });
  dispose();
});

check("nothing to suggest leaves the plain placeholder", () => {
  const input = makeInput(), hint = makeHint();
  const dispose = setupSearchHint(input, hint, { finds: () => false });
  tick(3);
  assert.equal(hint.hidden, true);
  assert.equal(input.placeholder, PLACEHOLDER);
  assert.equal(pending, null);
  dispose();
});

check("disposing removes every listener and the timer", () => {
  const input = makeInput(), hint = makeHint();
  setupSearchHint(input, hint)();
  assert.ok(["focus", "blur", "input"].every((t) => input.listeners[t].length === 0));
  assert.equal(pending, null);
});

check("the list is long, has no repeats, and shuffling keeps all of it", () => {
  assert.ok(TERMS.length >= 50);
  assert.equal(new Set(TERMS.map((t) => t.toLowerCase())).size, TERMS.length);
  assert.deepEqual([...shuffled(TERMS)].sort(), [...TERMS].sort());
});

if (failures > 0) { console.error(`\n${failures} search-hint check(s) failed.`); process.exit(1); }
console.log("\nSearch-hint checks passed.");
