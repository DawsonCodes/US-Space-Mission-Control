// The colour panel: one row per provider, busiest first, with a search box. A row
// opens to show its swatches, because thirty-odd providers with sixteen each
// would be a wall of six hundred dots. Choosing a colour applies it immediately.

import { countryName } from "./providers.js";
import { keepFocus } from "./focus.js";
import { slideToggle } from "./motion.js";
import { filterByText, searchText } from "./provider-view.js";
import { escapeHtml } from "./utils.js";
import {
  CURATED_SWATCHES,
  currentOrgColor,
  defaultOrgColor,
  resetOrgColor,
  resetOrgColors,
  setOrgColor
} from "./org-theme.js";

function swatchesHtml({ key, name }, current) {
  // The provider's own colour comes first, since it is the way back.
  const choices = [...new Set([defaultOrgColor(key), ...CURATED_SWATCHES])];
  const swatches = choices
    .map((hex) => {
      const selected = hex === current;
      const label = hex === defaultOrgColor(key) ? "default" : hex;
      return `<button type="button" class="swatch${selected ? " is-selected" : ""}" role="radio" aria-checked="${selected}"
          data-org="${escapeHtml(key)}" data-color="${hex}" style="--swatch:${hex}"
          aria-label="${escapeHtml(name)}: ${label}" title="${label}"></button>`;
    })
    .join("");
  return `
      <div class="customize-swatches" role="radiogroup" aria-label="${escapeHtml(name)} color">
        ${swatches}
        <label class="swatch-custom" title="Any color bright enough to read">
          <span class="sr-only">Custom color for ${escapeHtml(name)}</span>
          <input type="color" data-org="${escapeHtml(key)}" data-custom value="${current}" />
        </label>
      </div>`;
}

export function buildColorRowsHtml(providers, open = "") {
  return providers
    .map((p) => {
      const current = currentOrgColor(p.key);
      const isOpen = p.key === open;
      const changed = current !== defaultOrgColor(p.key);
      const country = countryName(p.country);
      return `
    <div class="customize-row" data-search="${escapeHtml(searchText(`${p.name} ${p.full} ${country}`))}">
      <div class="customize-row-head">
        <button type="button" class="customize-toggle" data-edit-color="${escapeHtml(p.key)}" aria-expanded="${isOpen}">
          <span class="customize-dot" style="--swatch:${current}" aria-hidden="true"></span>
          <span class="customize-org">${escapeHtml(p.name)}</span>
          <span class="customize-country">${escapeHtml(country)}</span>
        </button>
        ${changed ? `<button type="button" class="customize-undo" data-reset-color="${escapeHtml(p.key)}" aria-label="Reset the color for ${escapeHtml(p.name)}">Reset</button>` : ""}
      </div>
      ${isOpen ? swatchesHtml(p, current) : ""}
    </div>`;
    })
    .join("");
}

export function buildColorCustomizerContent(providers) {
  return `
    <header class="dialog-head">
      <h2 id="orgColorsTitle" class="dialog-title">Provider colors</h2>
      <p class="dialog-sub">Choose a provider to change its color. Saved on this device.</p>
    </header>
    <label class="directory-search">
      <span class="sr-only">Search providers</span>
      <input type="search" id="colorSearch" placeholder="Search providers or countries" autocomplete="off" spellcheck="false" />
    </label>
    <div class="customize-rows" data-customize-rows>${buildColorRowsHtml(providers)}</div>
    <p class="directory-empty" role="status" hidden>No matches.</p>
    <div class="customize-actions">
      <button type="button" class="btn btn-danger-outline" data-reset-colors>Reset all colors</button>
    </div>`;
}

// Wire delegated handlers onto the panel container. `getProviders` is asked each
// time, because a refresh can bring in a provider while the panel is open.
export function wireColorCustomizer(container, getProviders) {
  if (!container) return;
  let open = "";

  const applySearch = () =>
    filterByText(container, container.querySelector("#colorSearch")?.value || "", { item: ".customize-row" });

  const refresh = () => {
    const rows = container.querySelector("[data-customize-rows]");
    if (!rows) return;
    const kept = keepFocus(rows, () => {
      rows.innerHTML = buildColorRowsHtml(getProviders(), open);
    });
    applySearch();
    // Resetting a row removes the button that did it.
    if (!kept) rows.querySelector(`[data-edit-color="${open}"]`)?.focus({ preventScroll: true });
  };

  container.addEventListener("input", (event) => {
    if (event.target.id === "colorSearch") applySearch();
  });

  container.addEventListener("click", (event) => {
    const toggle = event.target.closest("[data-edit-color]");
    if (toggle) {
      const key = toggle.getAttribute("data-edit-color");
      open = open === key ? "" : key;
      refresh();
      const swatches = container.querySelector(".customize-swatches");
      if (swatches) {
        swatches.hidden = true;
        slideToggle(swatches, true); // ANIM-35
      }
      return;
    }
    const swatch = event.target.closest(".swatch[data-color]");
    if (swatch) {
      if (setOrgColor(swatch.getAttribute("data-org"), swatch.getAttribute("data-color"))) refresh();
      return;
    }
    const undo = event.target.closest("[data-reset-color]");
    if (undo) {
      open = undo.getAttribute("data-reset-color");
      resetOrgColor(open);
      refresh();
      return;
    }
    if (event.target.closest("[data-reset-colors]")) {
      resetOrgColors();
      refresh();
    }
  });

  // Native colour input: only applied when it is bright enough to read.
  container.addEventListener("change", (event) => {
    const input = event.target.closest('input[type="color"][data-custom]');
    if (!input) return;
    const key = input.getAttribute("data-org");
    if (setOrgColor(key, input.value)) refresh();
    else input.value = currentOrgColor(key);
  });
}
