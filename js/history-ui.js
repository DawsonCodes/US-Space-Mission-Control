// What the History and Stats pages have in common: loading the list, the figures at
// the top and the filter buttons.

import { HISTORY_LIST } from "./config.js";
import { replay, rollNumber } from "./motion.js";
import { number, unpackHistory } from "./history-data.js";
import { historyLabel } from "./history-filters.js";

export async function loadHistory() {
  const response = await fetch(HISTORY_LIST, { cache: "no-cache" });
  if (!response.ok) throw new Error(`History request failed: ${response.status}`);
  return unpackHistory(await response.json());
}

// `figures` are [value, label, unit]. Each one counts from the number before it.
export function drawFigures(container, figures) {
  const before = Array.from(container.querySelectorAll("b"), (b) => Number(b.textContent.replace(/,/g, "")));
  container.innerHTML = figures
    .map(([value, label, unit = ""]) => `<div class="overview-stat"><strong><b>${number.format(value)}</b>${unit}</strong><span>${label}</span></div>`)
    .join("");
  container.querySelectorAll("b").forEach((b, i) => rollNumber(b, before[i] ?? 0, figures[i][0]));
}

// What is picked in each filter, on its own button.
export function drawFilters(bar, keys, launches, choices) {
  for (const key of keys) {
    const filter = bar.querySelector(`[data-filter="${key}"]`);
    const value = filter.querySelector("[data-value]");
    const text = historyLabel(key, launches, choices);
    const active = choices[key] !== "all";
    if (value.textContent !== text) {
      value.textContent = text;
      replay(value, "is-changed", 400);
    }
    filter.classList.toggle("is-set", active);
    filter.querySelector("[data-clear-filter]").hidden = !active;
  }
}
