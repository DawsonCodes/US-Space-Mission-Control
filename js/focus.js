// Keyboard focus across re-renders. Most panels here rebuild with innerHTML, and
// replacing the element that has focus drops the reader back to the top of the
// document, so the next Tab starts over. These helpers find the same control
// again in the new markup. Leaf module: no app imports.

const KEYS = [
  "data-org", "data-color", "data-custom", "data-action", "data-favorite-id",
  "data-details-id", "data-calendar-id", "data-share-id", "data-previous-id",
  "data-previous-back", "data-reset-colors", "data-clear-filters"
];

// A selector that identifies a control by what it does rather than by node.
export function focusKey(el) {
  if (!el || typeof el.getAttribute !== "function") return "";
  if (el.id) return `[id=${JSON.stringify(el.id)}]`;
  return KEYS.map((name) => {
    const value = el.getAttribute(name);
    return value === null || value === undefined ? "" : `[${name}=${JSON.stringify(value)}]`;
  }).join("");
}

// Run a render that may replace the focused control, then put focus back on its
// counterpart. Returns false only when focus was inside and could not be put
// back, so the caller can choose somewhere sensible.
export function keepFocus(container, render) {
  const before = typeof document === "undefined" ? null : document.activeElement;
  const inside = Boolean(before && before !== container && container?.contains?.(before));
  const key = inside ? focusKey(before) : "";
  render();
  if (!inside || container.contains(before)) return true;
  const target = key ? container.querySelector(key) : null;
  if (!target) return false;
  target.focus({ preventScroll: true });
  return true;
}
