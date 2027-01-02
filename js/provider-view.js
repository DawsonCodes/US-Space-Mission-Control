// Markup for choosing whose launches to look at: the tabs at the top, the tiles
// in Mission overview, and the full list of providers grouped by country. Pure
// string builders; render.js puts them on the page.

import { escapeHtml } from "./utils.js";
import { ORG, orgTags } from "./organizations.js";
import { countCountries, countryFromKey, countryName, countryTotals, orgColor, orgName, providerTotals } from "./providers.js";

// Tabs after "All launches", and tiles before "more". Twelve tiles in all, which
// fills every column count the grid uses.
export const TAB_COUNT = 6;
export const TILE_COUNT = 12;

const launchesLabel = (n) => `${n} launch${n === 1 ? "" : "es"}`;

export function totalsFor(launches, groupBy) {
  return groupBy === "country" ? countryTotals(launches) : providerTotals(launches, orgTags);
}

// The busiest `limit` entries. Whatever is selected is always among them, and so
// is NASA, whose missions fly on other people's rockets and would be easy to lose.
export function featured(totals, limit, active) {
  const wanted = [ORG.NASA, active].filter((key) => totals.some((t) => t.key === key));
  const top = totals.slice(0, limit);
  for (const key of wanted) {
    if (top.some((t) => t.key === key)) continue;
    const spare = top.findLastIndex((t) => !wanted.includes(t.key));
    if (spare >= 0) top.splice(spare, 1, totals.find((t) => t.key === key));
  }
  top.sort((a, b) => totals.indexOf(a) - totals.indexOf(b));
  // A remembered choice that has nothing coming up still needs its tab.
  if (active !== ORG.ALL && !totals.some((t) => t.key === active) && orgName(active)) {
    top.splice(limit - 1, 1, { key: active, name: orgName(active), count: 0, providers: [] });
  }
  return top;
}

export function buildTabsHtml(totals, active) {
  const tab = (key, label) => {
    const selected = key === active;
    const dot = key === ORG.ALL || countryFromKey(key) ? "" : `<span class="org-dot" aria-hidden="true"></span>`;
    return (
      `<button class="org-tab${selected ? " is-active" : ""}" role="tab" type="button" data-org="${escapeHtml(key)}"` +
      ` aria-selected="${selected}"${selected ? "" : ` tabindex="-1"`} style="--org-accent:${escapeHtml(orgColor(key))}">` +
      `${dot}${escapeHtml(label)}</button>`
    );
  };
  return tab(ORG.ALL, "All launches") + featured(totals, TAB_COUNT, active).map((t) => tab(t.key, t.name)).join("");
}

// The narrowest part of a bar worth drawing, as a percentage of the longest bar.
const MIN_SEGMENT = 3;

// One thin bar per tile, all on the same scale. A country's bar is made of its
// providers, so it shows who flies there as well as how much.
function barHtml(parts, max) {
  const total = parts.reduce((sum, p) => sum + p.count, 0);
  const width = total ? Math.max(3, (total / max) * 100) : 0;
  // Only parts wide enough to be seen get a colour of their own. Slivers a pixel
  // or two across turn the end of the bar into noise, so they share a grey one.
  const visible = parts.filter((p, i) => p.count > 0 && (i === 0 || (p.count / max) * 100 >= MIN_SEGMENT));
  const rest = total - visible.reduce((sum, p) => sum + p.count, 0);
  const segment = (count, color) => `<i style="flex:${count} 1 0;background:${escapeHtml(color)}"></i>`;
  const segments =
    visible.map((p) => segment(p.count, orgColor(p.key))).join("") +
    ((rest / max) * 100 >= MIN_SEGMENT ? segment(rest, "rgba(255, 255, 255, 0.28)") : "");
  return `<span class="tile-bar" aria-hidden="true"><span style="width:${width.toFixed(1)}%">${segments}</span></span>`;
}

function countryNote(providers) {
  const names = providers.slice(0, 2).map((p) => p.name).join(", ");
  return providers.length > 2 ? `${names} +${providers.length - 2}` : names;
}

// Which tiles appear, and in what order, comes from the whole schedule, so they
// hold still while the filters change the numbers on them.
export function buildTilesHtml({ launches, base, groupBy, active }) {
  const totals = totalsFor(launches, groupBy);
  const counted = new Map(totalsFor(base, groupBy).map((t) => [t.key, t]));
  const fits = totals.length <= TILE_COUNT;
  const shown = featured(totals, fits ? TILE_COUNT : TILE_COUNT - 1, active);
  const max = Math.max(1, ...[...counted.values()].map((t) => t.count));

  const tile = (entry) => {
    const now = counted.get(entry.key);
    const count = now?.count || 0;
    const country = groupBy === "country";
    const parts = country ? now?.providers || [] : [{ key: entry.key, count }];
    const note = country ? countryNote(entry.providers) : countryName(entry.country);
    return `
      <button class="overview-tile is-org" data-org="${escapeHtml(entry.key)}" data-count-key="${escapeHtml(entry.key)}" data-count="${count}"
        type="button" aria-pressed="${entry.key === active}" style="--org-accent:${escapeHtml(orgColor(entry.key))}">
        <span class="tile-head"><span class="tile-name">${escapeHtml(entry.name)}</span><strong>${count}</strong></span>
        ${barHtml(parts, max)}
        <span class="tile-note">${escapeHtml(note)}</span>
      </button>`;
  };

  const rest = totals.filter((t) => !shown.includes(t));
  const dots = rest
    .slice(0, 10)
    .map((t) => `<i style="background:${escapeHtml(orgColor(t.providers?.[0]?.key || t.key))}"></i>`)
    .join("");
  const more = rest.length
    ? `
      <button class="overview-tile is-more" data-action="providers" type="button" aria-haspopup="dialog">
        <span class="tile-head"><span class="tile-name">${rest.length} more</span></span>
        <span class="tile-dots" aria-hidden="true">${dots}</span>
        <span class="tile-note">${groupBy === "country" ? "See every country" : "See every provider"}</span>
      </button>`
    : "";
  return shown.map(tile).join("") + more;
}

// ----- Every provider, by country -------------------------------------------

// Lower-case, and without accents, so "cote" finds "Côte".
export const searchText = (text) => String(text).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function buildDirectoryHtml(launches, active) {
  const providers = providerTotals(launches, orgTags);
  const countries = countryTotals(launches);
  // NASA counts the missions it is on as well as the rockets it flies, so its
  // number comes from the providers rather than from its country.
  const groups = countries.map((c) => ({ ...c, members: providers.filter((p) => countryName(p.country) === c.name) }));
  const placed = countCountries(countries);
  const unplaced = providers.filter((p) => !p.country);
  if (unplaced.length) groups.push({ key: "", name: "Country not listed", count: 0, members: unplaced });

  const item = (p, country) => `
        <button class="directory-item" type="button" data-org="${escapeHtml(p.key)}" aria-pressed="${p.key === active}"
          data-search="${escapeHtml(searchText(`${p.name} ${p.full} ${country}`))}" style="--org-accent:${escapeHtml(orgColor(p.key))}">
          <span class="org-dot" aria-hidden="true"></span>
          <span class="directory-name">${escapeHtml(p.name)}${p.full !== p.name ? `<small>${escapeHtml(p.full)}</small>` : ""}</span>
          <span class="directory-count">${p.count}</span>
        </button>`;

  const group = (g) => `
      <section class="directory-group">
        <h3 class="directory-head">
          ${
            g.key
              ? `<button class="directory-country" type="button" data-org="${escapeHtml(g.key)}" aria-pressed="${g.key === active}"><span>${escapeHtml(g.name)}</span><small>${launchesLabel(g.count)}</small></button>`
              : `<span class="directory-country">${escapeHtml(g.name)}</span>`
          }
        </h3>
        <div class="directory-list">${g.members.map((p) => item(p, g.name)).join("")}</div>
      </section>`;

  return `
    <header class="dialog-head">
      <h2 id="providersTitle" class="dialog-title">Every provider</h2>
      <p class="dialog-sub">${providers.length} providers from ${placed} ${placed === 1 ? "country" : "countries"} have launches coming up. Pick one, or a whole country.</p>
    </header>
    <label class="directory-search">
      <span class="sr-only">Search providers and countries</span>
      <input type="search" id="providerSearch" placeholder="Search providers or countries" autocomplete="off" spellcheck="false" />
    </label>
    <div class="directory">${groups.map(group).join("")}</div>
    <p class="directory-empty" role="status" hidden>Nothing matches that.</p>`;
}

// Hide what does not match, in place, so the search box keeps its caret. Returns
// the first match still showing.
export function filterByText(container, query, { item, group }) {
  const words = searchText(query).split(/\s+/).filter(Boolean);
  let first = null;
  for (const el of container.querySelectorAll(item)) {
    const text = el.getAttribute("data-search") || "";
    el.hidden = !words.every((word) => text.includes(word));
    if (!el.hidden && !first) first = el;
  }
  if (group) {
    for (const el of container.querySelectorAll(group)) {
      el.hidden = !el.querySelector(`${item}:not([hidden])`);
    }
  }
  const empty = container.querySelector(".directory-empty");
  if (empty) empty.hidden = Boolean(first);
  return first;
}
