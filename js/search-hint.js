// The typewriter in the search field. "Search" stays put and the example after it
// is typed, held and deleted, at an uneven pace so it reads as typing rather than
// as a ticker. It is drawn over the field instead of inside the placeholder,
// which is what lets the caret blink smoothly. Decorative only: the field keeps a
// fixed accessible name and a plain placeholder for everyone else.

import { prefersReducedMotion } from "./motion.js";

// Anything you can search for: rockets, missions, companies, countries and sites.
// Each one is checked against the schedule before it is typed, so the field never
// suggests a search that finds nothing.
export const TERMS = [
  "Starship", "Artemis", "Falcon Heavy", "New Glenn", "Electron", "Vulcan", "Ariane 6", "Neutron", "Vega", "H3",
  "Long March", "Soyuz", "Atlas V", "Spectrum", "Nova", "Alpha", "Terran R", "Miura 5", "Gaganyaan", "Starliner",
  "NASA", "SpaceX", "Blue Origin", "Rocket Lab", "ISRO", "JAXA", "Arianespace", "Firefly", "Isar Aerospace", "ULA",
  "Japan", "India", "China", "France", "Germany", "South Korea", "Norway", "Brazil",
  "Cape Canaveral", "Vandenberg", "Kennedy", "Tanegashima", "Guiana Space Centre", "Mahia",
  "Moon", "Mars", "Venus", "asteroid", "telescope", "space station", "crew", "cargo", "lander", "rover",
  "GPS", "Galileo", "weather satellite", "radar", "Amazon Leo", "Dragonfly", "Cygnus", "Dream Chaser"
];

const PLACEHOLDER = "Search missions…";
const START_MS = 700;
const HOLD_MS = 1900;
const GAP_MS = 380;

// Uneven on purpose: a beat after a space, quicker in the middle of a word.
const typeDelay = (char) => (char === " " ? 150 : 58) + Math.random() * 62;
const eraseDelay = (left) => (left > 4 ? 26 : 42);

export function shuffled(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// `hint` is the overlay, holding a [data-term] and a [data-caret]. `finds(term)`
// says whether searching for it would show anything.
export function setupSearchHint(input, hint, { finds = () => true } = {}) {
  const term = hint?.querySelector?.("[data-term]");
  if (!input) return () => {};
  input.placeholder = PLACEHOLDER;
  if (!term || prefersReducedMotion()) return () => {};

  let queue = [];
  let word = "";
  let length = 0;
  let erasing = false;
  let timer = null;

  const canRun = () =>
    input.value === "" && document.activeElement !== input && document.visibilityState !== "hidden";

  // Every term once in a random order before any comes round again. What is left of
  // this round may hold nothing to show, so a whole round after it is tried too.
  function nextWord() {
    for (let tries = 0; tries < TERMS.length * 2; tries += 1) {
      if (!queue.length) queue = shuffled(TERMS);
      const candidate = queue.pop();
      if (candidate !== word && finds(candidate)) return candidate;
    }
    return "";
  }

  function paint(typing) {
    term.textContent = word.slice(0, length);
    // A caret holds still while typing and blinks while it waits.
    hint.classList.toggle("is-typing", typing);
  }

  function step() {
    timer = null;
    if (!canRun()) return stop();
    let delay;
    if (erasing && length > 0) {
      length -= 1;
      delay = length ? eraseDelay(length) : GAP_MS;
    } else if (!erasing && word && length < word.length) {
      length += 1;
      delay = length === word.length ? HOLD_MS : typeDelay(word[length]);
      erasing = length === word.length;
    } else {
      word = nextWord();
      length = 0;
      erasing = false;
      if (!word) return stop();
      delay = typeDelay("");
    }
    paint(delay < GAP_MS);
    timer = window.setTimeout(step, delay);
  }

  function start() {
    if (timer || !canRun()) return;
    word = "";
    length = 0;
    erasing = false;
    input.placeholder = "";
    hint.hidden = false;
    paint(false);
    timer = window.setTimeout(step, START_MS);
  }

  function stop() {
    if (timer) window.clearTimeout(timer);
    timer = null;
    hint.hidden = true;
    input.placeholder = PLACEHOLDER;
  }

  const sync = () => (canRun() ? start() : stop());
  input.addEventListener("focus", stop);
  input.addEventListener("blur", sync);
  input.addEventListener("input", sync);
  document.addEventListener("visibilitychange", sync);
  sync();

  return () => {
    stop();
    input.removeEventListener("focus", stop);
    input.removeEventListener("blur", sync);
    input.removeEventListener("input", sync);
    document.removeEventListener("visibilitychange", sync);
  };
}
