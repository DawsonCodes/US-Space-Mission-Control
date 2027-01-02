// Movement that CSS cannot do alone. Most panels here are rebuilt from scratch on
// every change, which throws away the elements a CSS transition would have run
// on, so these measure where things were and play the difference afterwards.
// Everything does nothing under prefers-reduced-motion and where the browser, or
// a test, has no Web Animations.

export const EASE_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";

export function prefersReducedMotion() {
  try {
    return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  } catch {
    return false;
  }
}

export function canAnimate(el) {
  return typeof el?.animate === "function" && !prefersReducedMotion();
}

// Restart a CSS animation that hangs off a class, and take the class off again
// once it has played so the next render does not inherit it. Restarted on the way,
// it gets its full time again.
const replaying = new WeakMap();

export function replay(el, className, ms = 0) {
  if (!el?.classList) return;
  const timers = replaying.get(el) || {};
  replaying.set(el, timers);
  clearTimeout(timers[className]);
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
  if (ms) timers[className] = setTimeout(() => el.classList.remove(className), ms);
}

// Run a render, then slide everything that is still there from its old place to
// its new one and fade in what was not there before. Only what is on screen is
// animated, however long the list is.
export function glide(container, selector, keyAttr, render, { duration = 380 } = {}) {
  if (!canAnimate(container)) return render();

  const measure = () => {
    const origin = container.getBoundingClientRect();
    return Array.from(container.querySelectorAll(selector), (el) => {
      const box = el.getBoundingClientRect();
      return { el, key: el.getAttribute(keyAttr), x: box.left - origin.left, y: box.top - origin.top, top: box.top, bottom: box.bottom };
    });
  };

  const before = new Map(measure().map((item) => [item.key, item]));
  const result = render();
  const screen = window.innerHeight;
  const visible = measure().filter((item) => item.bottom > 0 && item.top < screen);

  let fresh = 0;
  for (const { el, key, x, y } of visible) {
    const old = before.get(key);
    const dx = old ? old.x - x : 0;
    const dy = old ? old.y - y : 0;
    // From further away than a screen it would streak across everything else.
    if (old && Math.abs(dy) < screen) {
      if (Math.abs(dx) + Math.abs(dy) < 1) continue;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration, easing: EASE_OUT });
    } else {
      el.animate(
        [{ opacity: 0, transform: "translateY(10px) scale(0.985)" }, { opacity: 1, transform: "none" }],
        { duration, easing: EASE_OUT, delay: Math.min(fresh, 6) * 30, fill: "backwards" }
      );
      fresh += 1;
    }
  }
  return result;
}

// The highlight behind the chosen tab travels from the last one to this one. The
// tabs are new elements by now, so it starts from where the old one was measured.
export function slideHighlight(from, tab) {
  if (!from || !canAnimate(tab)) return;
  const to = tab.getBoundingClientRect();
  if (!to.width || (from.left === to.left && from.top === to.top)) return;
  tab.animate(
    [
      { left: `${from.left - to.left - 1}px`, top: `${from.top - to.top - 1}px`, width: `${from.width}px` },
      { left: "-1px", top: "-1px", width: `${to.width}px` }
    ],
    { duration: 380, easing: EASE_OUT, pseudoElement: "::before" }
  );
}

// Grow or shrink a bar from the length it had before.
export function stretch(el, from, to, delay = 0) {
  if (!canAnimate(el) || !to || Math.abs(from - to) < 0.5) return;
  el.animate([{ transform: `scaleX(${from / to})` }, { transform: "none" }], {
    duration: 560,
    easing: EASE_OUT,
    delay,
    fill: "backwards"
  });
}

// Open or close a block by its height. `hidden` still decides what is shown, and
// without animation it changes at once.
export function slideToggle(el, open) {
  if (!el) return;
  if (!canAnimate(el)) {
    el.hidden = !open;
    return;
  }
  const from = el.hidden ? 0 : el.getBoundingClientRect().height;
  el.getAnimations?.().forEach((a) => a.cancel());
  el.hidden = false;
  const to = open ? el.getBoundingClientRect().height : 0;
  el.style.overflow = "hidden";
  const run = el.animate(
    [{ height: `${from}px`, opacity: from ? 1 : 0 }, { height: `${to}px`, opacity: open ? 1 : 0 }],
    { duration: open ? 320 : 220, easing: EASE_OUT }
  );
  run.onfinish = () => {
    el.hidden = !open;
    el.style.overflow = "";
  };
}

// Count from the last number shown to the new one. The final value is already in
// the markup, so anything reading the page straight away gets the right number. A
// second change on the way takes over from the first.
const counting = new WeakMap();

export function rollNumber(el, from, to, duration = 480) {
  if (!el || from === to || !Number.isFinite(from) || !Number.isFinite(to) || prefersReducedMotion()) return;
  if (typeof window.requestAnimationFrame !== "function") return;
  const now = () => (typeof performance === "undefined" ? Date.now() : performance.now());
  const start = now();
  const turn = {};
  counting.set(el, turn);
  const step = () => {
    if (counting.get(el) !== turn) return;
    const t = Math.min(1, (now() - start) / duration);
    el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - t, 4))).toLocaleString("en-US");
    if (t < 1) window.requestAnimationFrame(step);
  };
  window.requestAnimationFrame(step);
}

// New cards below the screen wait, and come in when they are scrolled to. Cards
// already on screen are left to their own entrance.
let watcher = null;

export function revealOnScroll(cards) {
  const list = Array.from(cards);
  if (!list.length || !canAnimate(list[0]) || typeof IntersectionObserver !== "function") return;
  watcher ||= new IntersectionObserver((entries) => {
    entries
      .filter((entry) => entry.isIntersecting)
      .forEach(({ target }, i) => {
        target.style.setProperty("--card-index", String(Math.min(i, 5)));
        target.classList.remove("is-waiting");
        watcher.unobserve(target);
      });
  });
  const screen = window.innerHeight;
  const below = list.filter((card) => card.getBoundingClientRect().top > screen);
  for (const card of below) {
    card.classList.add("is-waiting");
    watcher.observe(card);
  }
}

// Photographs fade in when they arrive instead of appearing in one frame. One
// that is already loaded is left alone.
export function fadeInPhotos(container) {
  if (!canAnimate(container)) return;
  for (const img of container.querySelectorAll("img")) {
    if (img.complete) continue;
    img.classList.add("is-loading");
    const done = () => img.classList.remove("is-loading");
    img.addEventListener("load", done, { once: true });
    img.addEventListener("error", done, { once: true });
  }
}

// Rebuilding a card makes a new <img>, which shows blank for a frame or two even
// from cache. Put the picture that is already on screen back in its place.
export function keepPhotos(container, render) {
  if (!canAnimate(container)) return render();
  const loaded = new Map();
  for (const img of container.querySelectorAll("img")) {
    if (img.complete && img.naturalWidth) loaded.set(`${img.closest("[data-launch-id]")?.dataset.launchId}|${img.src}`, img);
  }
  const result = render();
  for (const img of container.querySelectorAll("img")) {
    const old = loaded.get(`${img.closest("[data-launch-id]")?.dataset.launchId}|${img.src}`);
    if (old) img.replaceWith(old);
  }
  return result;
}
