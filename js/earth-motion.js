// Movement on the Earth page. Each of these changes the page first and then plays the
// difference, so what is on the page is right from the start, however far along the
// movement is. Like js/motion.js they only make the change when nothing may move.

import { canAnimate, EASE_OUT } from "./motion.js";

const isShown = (el) => el.getClientRects().length > 0;
const heightOf = (el) => el.getBoundingClientRect().height;

// One movement of a kind on each element. A new one takes over from wherever the last
// one had got to.
const running = new WeakMap();
function play(el, frames, options) {
  running.get(el)?.cancel();
  const run = el.animate(frames, { easing: EASE_OUT, ...options });
  running.set(el, run);
  return run;
}
const settle = (el) => running.get(el)?.cancel();

// A copy that leaves while the real thing has already changed or gone.
function ghostOf(el) {
  const ghost = el.cloneNode(true);
  for (const node of [ghost, ...ghost.querySelectorAll("[id]")]) node.removeAttribute("id");
  ghost.classList.remove("is-entering");
  ghost.classList.add("is-ghost");
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  return ghost;
}

function sendOff(ghost, frames, duration, whole = ghost) {
  const gone = () => whole.remove();
  ghost.animate(frames, { duration, easing: EASE_OUT, fill: "forwards" }).finished.then(gone, gone);
}

// Things come in one after another. Everything from the seventh on comes together.
export function stepIn(items, { x = 0, y = 8, duration = 340, each = 28, wait = 0 } = {}) {
  Array.from(items).forEach((el, i) => {
    if (!canAnimate(el)) return;
    el.animate([{ opacity: 0, transform: `translate(${x}px, ${y}px)` }, { opacity: 1, transform: "none" }], {
      duration, easing: EASE_OUT, delay: wait + Math.min(i, 7) * each, fill: "backwards"
    });
  });
}

// A panel takes its new height smoothly after a change inside it.
export function glideHeight(panel, change, { duration = 340 } = {}) {
  if (!canAnimate(panel) || !isShown(panel)) return change();
  const from = heightOf(panel);
  settle(panel);
  const result = change();
  const to = heightOf(panel);
  if (Math.abs(from - to) < 1) return result;
  // A scrollbar that is not there at the end should not come and go on the way.
  const scroll = panel.querySelector(".earth-scroll");
  panel.classList.toggle("is-gliding", Boolean(scroll) && scroll.scrollHeight <= scroll.clientHeight + 1);
  const run = play(panel, [{ height: `${from}px` }, { height: `${to}px` }], { duration });
  run.onfinish = () => panel.classList.remove("is-gliding");
  return result;
}

// One list makes way for another. The old one leaves to one side and the new one comes
// in from the other, a row at a time. Without a direction they change where they are.
export function trade(list, change, { direction = 0, rows = () => list.children } = {}) {
  const panel = list.parentElement;
  if (!canAnimate(list) || !isShown(list)) return change();
  panel.querySelectorAll(".ghost-frame").forEach((el) => el.remove());
  const ghost = ghostOf(list);
  Object.assign(ghost.style, { top: `${list.offsetTop}px`, left: `${list.offsetLeft}px`, width: `${list.offsetWidth}px`, height: `${list.offsetHeight}px` });
  const { scrollTop } = list;
  const result = glideHeight(panel, () => {
    const made = change();
    list.scrollTop = 0;
    return made;
  });
  // The frame has the size of the panel, so nothing shows outside it as it shrinks.
  const frame = Object.assign(document.createElement("div"), { className: "ghost-frame" });
  frame.append(ghost);
  panel.append(frame);
  ghost.scrollTop = scrollTop;
  sendOff(ghost, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateX(${-26 * direction}px)` }], direction ? 200 : 140, frame);
  stepIn(rows(), { x: 26 * direction, y: direction ? 0 : 8, each: 24, wait: 60 });
  return result;
}

// An explanation that opens and closes by its height, and stays in view as it grows.
export function slideDetails(details, body) {
  details.querySelector("summary")?.addEventListener("click", (event) => {
    if (!canAnimate(body)) return;
    event.preventDefault();
    const open = !details.open || details.classList.contains("is-closing");
    const from = details.open ? heightOf(body) : 0;
    settle(body);
    details.open = true;
    details.classList.toggle("is-closing", !open);
    const at = (height) => ({ height: `${height}px`, opacity: height ? 1 : 0, overflow: "hidden" });
    const run = play(body, [at(from), at(open ? heightOf(body) : 0)], { duration: open ? 360 : 260 });
    run.onfinish = () => {
      if (open) return;
      details.open = false;
      details.classList.remove("is-closing");
    };
    const scroll = details.closest(".earth-scroll");
    const follow = () => {
      if (!scroll || !open || run.playState !== "running") return;
      const inside = scroll.getBoundingClientRect();
      const box = details.getBoundingClientRect();
      const under = box.bottom + 8 - inside.bottom;
      if (under > 0) scroll.scrollTop += Math.min(under, box.top - inside.top);
      requestAnimationFrame(follow);
    };
    follow();
  });
}

// The card of whatever is picked, and the launch list under it. The card opens and closes
// by its height and the list follows, because it is laid out below it.
const GAP = 12;
export function changeCard(card, list, change, { wide = true } = {}) {
  if (!canAnimate(card)) return change();
  const side = card.parentElement;
  const last = side.querySelector(".earth-card.is-ghost");
  const cardWas = isShown(card);
  const from = cardWas ? heightOf(card) : last ? heightOf(last) : 0;
  const listWas = wide && isShown(list);
  const oldCard = wide && cardWas ? ghostOf(card) : null;
  const oldList = listWas ? ghostOf(list) : null;
  const scrolled = card.scrollTop;
  settle(card);
  side.querySelectorAll(".is-ghost").forEach((el) => el.remove());

  const result = change();
  const closed = { height: "34px", marginBottom: `${-34 - GAP}px`, opacity: 0, overflow: "hidden" };
  const open = (height) => ({ height: `${height}px`, marginBottom: "0px", opacity: 1, overflow: "hidden" });
  if (isShown(card)) {
    const to = heightOf(card);
    // On a phone the sheet brings the card in.
    if (from) play(card, [{ ...open(from), opacity: cardWas ? 1 : 0.4 }, open(to)], { duration: 380 });
    else if (wide) play(card, [closed, open(to)], { duration: 420 });
  } else if (oldCard) {
    card.before(oldCard);
    oldCard.scrollTop = scrolled;
    sendOff(oldCard, [open(from), { ...closed, offset: 1 }], 300);
  }
  if (!wide) return result;
  if (oldList && !isShown(list)) {
    list.after(oldList);
    sendOff(oldList, [{ opacity: 1 }, { opacity: 0 }], 240);
  } else if (!listWas && isShown(list)) {
    list.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 360, easing: EASE_OUT });
  }
  return result;
}

// A panel of the phone sheet drops away while the next one comes up.
export function dropPanel(panel) {
  if (!canAnimate(panel) || !isShown(panel)) return;
  const sheet = panel.closest(".earth-sheet");
  sheet.querySelectorAll(".is-dropping").forEach((el) => el.remove());
  const box = panel.getBoundingClientRect();
  const outside = sheet.getBoundingClientRect();
  const ghost = ghostOf(panel);
  ghost.classList.add("is-dropping");
  Object.assign(ghost.style, { left: `${box.left - outside.left}px`, bottom: `${outside.bottom - box.bottom}px`, width: `${box.width}px`, height: `${box.height}px` });
  sheet.prepend(ghost);
  sendOff(ghost, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(36px)" }], 200);
}

// A button takes the width of its new words.
export function glideWidth(el, change) {
  if (!canAnimate(el) || !isShown(el)) return change();
  const from = el.getBoundingClientRect().width;
  settle(el);
  const result = change();
  const to = el.getBoundingClientRect().width;
  if (Math.abs(from - to) > 1) play(el, [{ width: `${from}px`, overflow: "hidden" }, { width: `${to}px`, overflow: "hidden" }], { duration: 340 });
  return result;
}

// New words slide up into their place. Nothing happens when they are the same.
export function swapText(el, text) {
  if (!el || el.textContent === text) return;
  const had = el.textContent;
  el.textContent = text;
  if (had && canAnimate(el)) el.animate([{ opacity: 0, transform: "translateY(5px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: EASE_OUT });
}

// Writes a time, and rolls the digits that changed the way the countdowns on the other
// pages do. The digits are only apart while they roll. Afterwards it is plain text.
const DIGIT = /\d/;
const tidy = new WeakMap();
export function rollText(el, text, roll = true) {
  const was = el.textContent;
  if (was === text) return;
  clearTimeout(tidy.get(el));
  const sameShape = was.length === text.length && [...text].every((c, i) => c === was[i] || (DIGIT.test(c) && DIGIT.test(was[i])));
  if (!roll || !sameShape || !canAnimate(el)) {
    el.textContent = text;
    return;
  }
  const parts = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === was[i]) {
      if (typeof parts.at(-1) === "string") parts.push(parts.pop() + text[i]);
      else parts.push(text[i]);
      continue;
    }
    const digit = document.createElement("span");
    digit.className = "roll-digit";
    digit.dataset.was = was[i];
    digit.textContent = text[i];
    parts.push(digit);
  }
  el.replaceChildren(...parts);
  tidy.set(el, setTimeout(() => { el.textContent = text; }, 420));
}
