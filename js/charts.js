// The two charts on the Stats page: columns stacked for each year, and a line over
// the same years. Plain SVG, one path for each series however many years there are,
// so redrawing all of them for every frame of an animation stays cheap.

import { prefersReducedMotion } from "./motion.js";

const SVG = "http://www.w3.org/2000/svg";
const LEFT = 38;
const BOTTOM = 26;
const TOP = 10;
const MS = 560;
// Each year starts a little after the one before it.
const STEP_MS = 4;

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const easeOut = (t) => 1 - Math.pow(1 - t, 4);

// ---- Scales, without the DOM ----------------------------------------------------

// Round numbers up the side: a top at or above the highest value, and the lines on
// the way to it.
export function axisScale(max) {
  if (!(max > 0)) return { top: 1, ticks: [0, 1] };
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough));
  const top = Math.ceil(max / step) * step;
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
}

// Which years get a label, as far apart as the width needs.
export function yearLabels(years, width) {
  const room = Math.max(1, Math.floor(width / 44));
  const step = [1, 2, 5, 10, 20].find((n) => years.length / n <= room) || 20;
  return years.flatMap((year, i) => (Number(year) % step === 0 ? [i] : []));
}

// Where each year's column goes, on whole pixels so they all come out the same width.
export function columns(count, width) {
  const slot = width / count;
  const gap = slot > 9 ? 2 : 1;
  const size = clamp(Math.floor(slot) - gap, 1, 24);
  return Array.from({ length: count }, (_, i) => ({ x: Math.round(i * slot + (slot - size) / 2), size, center: (i + 0.5) * slot, slot }));
}

// Paths for a stack. `series` holds fractions of the full height, bottom first.
export function stackPaths(series, cols, height) {
  const paths = series.map(() => "");
  cols.forEach(({ x, size }, i) => {
    const parts = series.map((s, n) => ({ n, h: (s[i] || 0) * height })).filter((p) => p.h > 0.2);
    let y = height;
    parts.forEach(({ n, h }, place) => {
      const last = place === parts.length - 1;
      // A sliver of background between parts tall enough to spare it.
      const top = y - h + (!last && h > 3 ? 1 : 0);
      const r = last && size > 3 ? Math.min(3, size / 2, y - top) : 0;
      paths[n] += r
        ? `M${x} ${y.toFixed(1)}V${(top + r).toFixed(1)}q0 ${-r} ${r} ${-r}h${size - 2 * r}q${r} 0 ${r} ${r}V${y.toFixed(1)}z`
        : `M${x} ${y.toFixed(1)}V${top.toFixed(1)}h${size}V${y.toFixed(1)}z`;
      y -= h;
    });
  });
  return paths;
}

// A line that breaks where there is nothing to show. A year on its own is a dot.
export function linePath(values, cols, height) {
  const has = (i) => values[i] !== null && values[i] !== undefined;
  return values
    .map((value, i) => {
      if (!has(i)) return "";
      const at = `${cols[i].center.toFixed(1)} ${((1 - value) * height).toFixed(1)}`;
      if (has(i - 1)) return `L${at}`;
      return has(i + 1) ? `M${at}` : `M${at}h0.01`;
    })
    .join("");
}

// ---- A chart ----------------------------------------------------------------------

const make = (name, attributes = {}, parent = null) => {
  const el = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
  parent?.append(el);
  return el;
};

// `kind` is "stack" or "line". `onPick` gets the year that was clicked.
// The returned function draws: years, series of { key, color, values }, the scale,
// how to write a number on it, which years are picked and the text for each year.
export function yearChart(root, { kind, height, onPick }) {
  const svg = make("svg", { "aria-hidden": "true", height: height + TOP + BOTTOM });
  const grid = make("g", { class: "chart-grid" }, svg);
  const over = make("rect", { class: "chart-over", y: TOP, height }, svg);
  const marks = make("g", { transform: `translate(${LEFT} ${TOP})` }, svg);
  const veils = [0, 1].map(() => make("rect", { class: "chart-veil", y: 0, height: height + TOP }, svg));
  const dot = make("circle", { class: "chart-dot", r: 4.5 }, svg);
  const tip = document.createElement("div");
  tip.className = "chart-tip";
  root.append(svg, tip);

  let data = null;
  let cols = [];
  let shown = new Map();
  let frame = 0;
  let hovered = -1;

  const width = () => Math.max(40, root.clientWidth - LEFT);

  function paint() {
    const list = [...shown.values()];
    while (marks.children.length < list.length) make("path", {}, marks);
    while (marks.children.length > list.length) marks.lastChild.remove();
    const paths = kind === "stack" ? stackPaths(list.map((s) => s.values), cols, height) : list.map((s) => linePath(s.values, cols, height));
    list.forEach((s, i) => {
      const path = marks.children[i];
      path.setAttribute("class", kind === "stack" ? "chart-part" : "chart-line");
      path.setAttribute("d", paths[i]);
      path.style.setProperty("--mark", s.color);
    });
  }

  // Everything that only depends on the size and the years.
  function frameUp() {
    const w = width();
    const { years, ticks, top, format, picked } = data;
    cols = columns(years.length, w);
    svg.setAttribute("width", w + LEFT);
    grid.replaceChildren();
    for (const tick of ticks) {
      const y = Math.round(TOP + height * (1 - tick / top)) + 0.5;
      make("line", { x1: LEFT, x2: LEFT + w, y1: y, y2: y, class: tick === 0 ? "is-base" : "" }, grid);
      make("text", { x: LEFT - 8, y: y + 4, "text-anchor": "end" }, grid).textContent = format(tick);
    }
    for (const i of yearLabels(years, w)) {
      make("text", { x: LEFT + cols[i].center, y: TOP + height + 19, "text-anchor": "middle" }, grid).textContent = years[i];
    }
    const [from, to] = picked || [0, years.length - 1];
    const edges = [[0, from], [to + 1, years.length]];
    veils.forEach((veil, n) => {
      const slot = w / years.length;
      veil.setAttribute("x", LEFT + edges[n][0] * slot);
      veil.setAttribute("width", Math.max(0, (edges[n][1] - edges[n][0]) * slot));
    });
  }

  // ANIM-40. From the numbers on screen to the new ones. A series that has gone
  // shrinks to nothing while the ones taking its place grow.
  function update(next) {
    window.cancelAnimationFrame(frame);
    const before = data?.years.length === next.years.length && data.years[0] === next.years[0] ? shown : new Map();
    data = next;
    root.setAttribute("aria-label", next.label);
    const count = next.years.length;
    const empty = Array(count).fill(kind === "stack" || !before.size ? 0 : null);
    const to = new Map(next.series.map((s) => [s.key, { color: s.color, values: s.values.map((v) => (v === null ? null : v / next.top)) }]));
    const moves = new Map();
    for (const [key, s] of to) moves.set(key, { color: s.color, from: before.get(key)?.values || empty, to: s.values });
    for (const [key, s] of before) if (!to.has(key)) moves.set(key, { color: s.color, from: s.values, to: empty });
    hide();
    frameUp();

    if (prefersReducedMotion()) {
      shown = to;
      paint();
      return;
    }
    const start = performance.now();
    const step = (now) => {
      const passed = now - start;
      shown = new Map(
        [...moves].map(([key, { color, from, to: end }]) => [
          key,
          {
            color,
            values: end.map((target, i) => {
              const t = easeOut(clamp((passed - i * STEP_MS) / MS, 0, 1));
              if (target === null) return t < 1 && kind === "stack" ? from[i] : null;
              return (from[i] ?? (kind === "stack" ? 0 : target)) * (1 - t) + target * t;
            })
          }
        ])
      );
      const done = passed >= MS + count * STEP_MS;
      if (done) shown = to;
      paint();
      if (!done) frame = window.requestAnimationFrame(step);
    };
    step(start);
  }

  // ---- Pointing at a year

  function hide() {
    hovered = -1;
    tip.classList.remove("is-shown");
    over.classList.remove("is-shown");
    dot.classList.remove("is-shown");
  }

  const yearAt = (event) => {
    const x = event.clientX - root.getBoundingClientRect().left - LEFT;
    return clamp(Math.floor(x / (width() / data.years.length)), 0, data.years.length - 1);
  };

  function show(event) {
    if (!data?.years.length) return;
    const i = yearAt(event);
    if (i === hovered) return;
    hovered = i;
    const { center, slot } = cols[i];
    over.setAttribute("x", LEFT + center - slot / 2);
    over.setAttribute("width", slot);
    over.classList.add("is-shown");
    if (kind === "line") {
      const value = data.series[0]?.values[i];
      dot.classList.toggle("is-shown", value !== null && value !== undefined);
      dot.setAttribute("cx", LEFT + center);
      dot.setAttribute("cy", TOP + height * (1 - (value || 0) / data.top));
    }
    tip.innerHTML = data.tip(i);
    // Beside the year, on whichever side there is room.
    const size = tip.offsetWidth;
    const right = LEFT + center + slot / 2 + 10;
    const left = LEFT + center - slot / 2 - 10 - size;
    const x = right + size <= root.clientWidth ? right : Math.max(0, left);
    tip.style.transform = `translate(${x.toFixed(1)}px, ${TOP}px)`;
    tip.classList.add("is-shown");
  }

  root.addEventListener("pointermove", show);
  root.addEventListener("pointerdown", show);
  // A finger lifts straight after a tap, so its label stays until the next one.
  root.addEventListener("pointerleave", (event) => event.pointerType === "mouse" && hide());
  document.addEventListener("pointerdown", (event) => !root.contains(event.target) && hide());
  // Columns are a few pixels wide on a phone, so there a tap only reads a year.
  root.addEventListener("click", (event) => {
    if (data?.years.length && event.pointerType !== "touch") onPick(data.years[yearAt(event)]);
  });

  let lastWidth = 0;
  new ResizeObserver(() => {
    if (!data || root.clientWidth === lastWidth) return;
    lastWidth = root.clientWidth;
    hide();
    frameUp();
    paint();
  }).observe(root);

  return update;
}
