// The menu behind every button in the filter bar. One element, moved to whichever
// button opened it: a popover beside the button on a desktop, a sheet from the
// bottom on a phone. It follows the listbox pattern, so the arrow keys, Home,
// End, Enter, Escape and typing all work.

import { filterByText, searchText } from "./provider-view.js";
import { prefersReducedMotion } from "./motion.js";
import { escapeHtml } from "./utils.js";

// Long lists get a search box. Short ones are quicker to read than to search.
export const SEARCH_FROM = 14;
const CLOSE_MS = 130;
const GAP = 8;

const optionId = (i) => `menu-option-${i}`;

export function buildMenuHtml({ label, value, options }) {
  const searchable = options.length >= SEARCH_FROM;
  const groups = [];
  options.forEach((option, i) => {
    const name = option.group || "";
    let group = groups.at(-1);
    if (!group || group.name !== name) groups.push((group = { name, items: [] }));
    group.items.push({ ...option, i });
  });

  const item = ({ value: own, label: text, count, note, color, search, i }, group) => {
    const selected = own === value;
    // Choosing it would empty the page, so it is shown but cannot be picked.
    const empty = count === 0 && !selected;
    return `
        <div class="menu-option" role="option" id="${optionId(i)}" data-value="${escapeHtml(own)}"
          data-search="${escapeHtml(searchText(`${text} ${group} ${search || ""}`))}"
          aria-selected="${selected}"${empty ? ` aria-disabled="true"` : ""}>
          <span class="menu-check" aria-hidden="true"></span>
          ${color ? `<span class="menu-dot" style="background:${escapeHtml(color)}" aria-hidden="true"></span>` : ""}
          <span class="menu-label">${escapeHtml(text)}</span>
          ${count === undefined ? "" : `<span class="menu-count">${count.toLocaleString("en-US")}</span>`}
          ${note ? `<span class="menu-count">${escapeHtml(note)}</span>` : ""}
        </div>`;
  };

  return `
    <div class="menu-head">
      <span class="menu-title" id="menuTitle">${escapeHtml(label)}</span>
      <button class="icon-btn menu-close" type="button" data-menu-close aria-label="Close">✕</button>
    </div>
    ${
      searchable
        ? `<input class="menu-search" id="menuSearch" type="search" role="combobox" aria-label="Search ${escapeHtml(label.toLowerCase())}"
      aria-expanded="true" aria-controls="menuList" aria-autocomplete="list" placeholder="Search" autocomplete="off" spellcheck="false" />`
        : ""
    }
    <div class="menu-list" id="menuList" role="listbox" tabindex="-1" aria-labelledby="menuTitle">
      ${groups
        .map(
          (g) => `
      <div class="menu-group"${g.name ? ` role="group" aria-label="${escapeHtml(g.name)}"` : ` role="presentation"`}>
        ${g.name ? `<div class="menu-group-name" aria-hidden="true">${escapeHtml(g.name)}</div>` : ""}
        ${g.items.map((o) => item(o, g.name)).join("")}
      </div>`
        )
        .join("")}
    </div>
    <p class="menu-empty" role="status" hidden>No matches.</p>`;
}

// `menuFor(key)` describes a menu and `onSelect(key, value)` applies a choice.
// Buttons opt in with data-menu="<key>".
export function setupMenus(root, scrim, { menuFor, onSelect }) {
  if (!root || typeof root.addEventListener !== "function") return;
  let opener = null;
  let active = -1;
  let typed = "";
  let typedAt = 0;
  let closing = 0;

  const isSheet = () => window.matchMedia("(max-width: 600px)").matches;
  const list = () => root.querySelector("#menuList");
  const search = () => root.querySelector("#menuSearch");
  const options = () => Array.from(root.querySelectorAll(".menu-option:not([hidden])"));
  const holder = () => (document.activeElement === search() ? search() : list());

  function setActive(index, { scroll = true } = {}) {
    const all = options();
    root.querySelector(".menu-option.is-active")?.classList.remove("is-active");
    active = all.length ? Math.max(0, Math.min(index, all.length - 1)) : -1;
    const el = all[active];
    for (const node of [search(), list()]) {
      if (el) node?.setAttribute("aria-activedescendant", el.id);
      else node?.removeAttribute("aria-activedescendant");
    }
    if (!el) return;
    el.classList.add("is-active");
    if (scroll) el.scrollIntoView({ block: "nearest" });
  }

  function place() {
    if (!opener) return;
    root.classList.toggle("is-sheet", isSheet());
    if (isSheet()) {
      root.removeAttribute("style");
      return;
    }
    const box = opener.getBoundingClientRect();
    // The button has been scrolled away, so there is nothing left to point at.
    if (box.bottom < 0 || box.top > window.innerHeight) return close({ focus: false });

    const width = Math.min(Math.max(box.width, 264), window.innerWidth - 24);
    const left = Math.max(12, Math.min(box.left, window.innerWidth - width - 12));
    const below = window.innerHeight - box.bottom - GAP - 12;
    const above = box.top - GAP - 12;
    const up = below < 260 && above > below;
    root.classList.toggle("is-up", up);
    root.style.width = `${width}px`;
    root.style.left = `${left}px`;
    root.style.maxHeight = `${Math.min(460, up ? above : below)}px`;
    root.style.top = up ? "auto" : `${box.bottom + GAP}px`;
    root.style.bottom = up ? `${window.innerHeight - box.top + GAP}px` : "auto";
  }

  function open(button) {
    const key = button.getAttribute("data-menu");
    const menu = menuFor(key);
    if (!menu) return;
    window.clearTimeout(closing);
    opener?.setAttribute("aria-expanded", "false");
    opener = button;
    root.innerHTML = buildMenuHtml(menu);
    root.classList.remove("is-closing", "is-open");
    root.hidden = false;
    if (scrim) scrim.hidden = false;
    button.setAttribute("aria-expanded", "true");
    place();
    void root.offsetWidth;
    root.classList.add("is-open");
    scrim?.classList.add("is-open");
    // A phone would raise its keyboard over the sheet.
    const box = window.matchMedia("(pointer: coarse)").matches ? list() : search() || list();
    box.focus({ preventScroll: true });
    setActive(options().findIndex((o) => o.getAttribute("aria-selected") === "true"));
  }

  function close({ focus = true } = {}) {
    if (!opener) return;
    const button = opener;
    opener = null;
    button.setAttribute("aria-expanded", "false");
    root.classList.remove("is-open");
    root.classList.add("is-closing");
    scrim?.classList.remove("is-open");
    const finish = () => {
      root.hidden = true;
      root.innerHTML = "";
      root.classList.remove("is-closing");
      if (scrim) scrim.hidden = true;
    };
    window.clearTimeout(closing);
    if (prefersReducedMotion()) finish();
    else closing = window.setTimeout(finish, CLOSE_MS);
    if (focus) button.focus({ preventScroll: true });
  }

  function choose(el) {
    if (!el || el.getAttribute("aria-disabled") === "true" || !opener) return;
    const key = opener.getAttribute("data-menu");
    const value = el.getAttribute("data-value");
    close();
    onSelect(key, value);
  }

  // Typing in a menu with no search box jumps to the next option starting that way.
  function typeAhead(letter) {
    const now = Date.now();
    typed = now - typedAt < 700 ? typed + letter : letter;
    typedAt = now;
    const all = options();
    const text = (el) => searchText(el.querySelector(".menu-label").textContent);
    const from = typed.length > 1 ? active : active + 1;
    const at = [...all.slice(from), ...all.slice(0, from)].find((el) => text(el).startsWith(searchText(typed)));
    if (at) setActive(all.indexOf(at));
  }

  function onKey(event) {
    if (!opener) return;
    const moves = { ArrowDown: active + 1, ArrowUp: active - 1, PageDown: active + 8, PageUp: active - 8, Home: 0, End: Infinity };
    const inSearch = holder() === search();
    if (event.key in moves && !(inSearch && (event.key === "Home" || event.key === "End"))) {
      event.preventDefault();
      // Off one end and round to the other, for a single step only.
      const count = options().length;
      const to = moves[event.key];
      setActive(event.key === "ArrowDown" && to >= count ? 0 : event.key === "ArrowUp" && to < 0 ? count - 1 : to);
    } else if (event.key === "Enter" || (event.key === " " && !inSearch)) {
      event.preventDefault();
      choose(options()[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Tab") {
      close();
    } else if (!inSearch && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      typeAhead(event.key);
    }
  }

  root.addEventListener("keydown", onKey);
  root.addEventListener("input", (event) => {
    if (event.target.id !== "menuSearch") return;
    filterByText(root, event.target.value, { item: ".menu-option", group: ".menu-group" });
    root.querySelector(".menu-empty").hidden = options().length > 0;
    // "All rockets" matches nothing useful, so the first real match leads.
    setActive(0);
  });
  root.addEventListener("click", (event) => {
    if (event.target.closest("[data-menu-close]")) close();
    else choose(event.target.closest(".menu-option"));
  });
  root.addEventListener("pointermove", (event) => {
    const el = event.target.closest(".menu-option");
    if (el && !el.classList.contains("is-active")) setActive(options().indexOf(el), { scroll: false });
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest?.("[data-menu]");
    if (!button) return;
    if (opener === button) close();
    else open(button);
  });
  document.addEventListener("keydown", (event) => {
    const button = event.target.closest?.("[data-menu]");
    if (!button || opener || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    event.preventDefault();
    open(button);
  });
  document.addEventListener("pointerdown", (event) => {
    if (!opener || root.contains(event.target) || event.target.closest?.("[data-menu]") === opener) return;
    close({ focus: false });
  });

  // The filter bar sticks to the top as the page scrolls, so the menu follows it.
  let queued = false;
  const follow = (event) => {
    if (!opener || queued || root.contains(event.target)) return;
    queued = true;
    window.requestAnimationFrame(() => {
      queued = false;
      place();
    });
  };
  window.addEventListener("scroll", follow, { capture: true, passive: true });
  window.addEventListener("resize", follow);
}
