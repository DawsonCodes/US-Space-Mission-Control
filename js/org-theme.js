// Colours the reader has chosen for themselves. Every provider has a default in
// providers.js, written into the page as the fallback of its own custom property:
// var(--org-spacex, #5aa0ff). Choosing a colour sets that property on :root, so
// every badge, stripe and tile follows at once and nothing has to render again.

import { providerByKey } from "./providers.js";

// Namespaced storage key — distinct from saved missions, cache, prefs, etc.
export const ORG_COLORS_KEY = "us-space-mission-control-org-colors";

// Curated, accessible accent swatches offered in the customization panel. All
// are tuned for readable contrast on the dark cinematic background, so users
// can't pick an unreadable accent.
export const CURATED_SWATCHES = [
  "#ff7a90", "#ff5e7e", "#ff8a4c", "#ffa94d", "#ffcf5c", "#ffe066",
  "#51d8a8", "#3ad6c5", "#5aa0ff", "#74c0fc", "#7d8bff", "#b69bff",
  "#e599f7", "#f783ac", "#9fb3c8", "#c0cad8"
];

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

// Parse "#rrggbb" → {r,g,b} or null.
function parseHex(hex) {
  if (typeof hex !== "string" || !HEX_RE.test(hex.trim())) return null;
  const h = hex.trim();
  return {
    r: parseInt(h.slice(1, 3), 16),
    g: parseInt(h.slice(3, 5), 16),
    b: parseInt(h.slice(5, 7), 16)
  };
}

// Relative luminance (sRGB) for a parsed color.
function luminance({ r, g, b }) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

// A valid accent must be a 6-digit hex AND bright enough to read as an accent on
// the dark UI (clamps unreadable custom values from <input type="color">).
export function isReadableAccent(hex) {
  const rgb = parseHex(hex);
  if (!rgb) return false;
  return luminance(rgb) >= 0.12;
}

// Providers outside the built-in list are known by their id until their launches
// have loaded, so a colour saved for one is kept by the shape of its key.
const isColorable = (key) => Boolean(providerByKey(key)) || /^p-\d+$/.test(key);

// Read saved colours, keeping only readable ones. Malformed storage is ignored.
export function loadOrgColors() {
  try {
    const raw = JSON.parse(localStorage.getItem(ORG_COLORS_KEY) || "{}");
    if (!raw || typeof raw !== "object") return {};
    return Object.fromEntries(
      Object.entries(raw)
        .filter(([key, hex]) => isColorable(key) && isReadableAccent(hex))
        .map(([key, hex]) => [key, hex.trim().toLowerCase()])
    );
  } catch {
    return {};
  }
}

export const defaultOrgColor = (key) => providerByKey(key)?.color || "";
export const currentOrgColor = (key) => loadOrgColors()[key] || defaultOrgColor(key);

// Put the saved colours on :root, and take off any that are no longer saved.
let applied = [];

export function applyOrgColors(colors = loadOrgColors()) {
  const style = typeof document !== "undefined" ? document.documentElement?.style : null;
  if (!style) return;
  for (const key of applied) if (!(key in colors)) style.removeProperty(`--org-${key}`);
  for (const [key, hex] of Object.entries(colors)) style.setProperty(`--org-${key}`, hex);
  applied = Object.keys(colors);
}

function save(colors) {
  try {
    if (Object.keys(colors).length) localStorage.setItem(ORG_COLORS_KEY, JSON.stringify(colors));
    else localStorage.removeItem(ORG_COLORS_KEY);
  } catch {
    return false;
  }
  applyOrgColors(colors);
  return true;
}

// Save and apply one colour. Choosing the default again simply forgets it.
export function setOrgColor(key, hex) {
  if (!isColorable(key) || !isReadableAccent(hex)) return false;
  const next = { ...loadOrgColors(), [key]: hex.trim().toLowerCase() };
  if (next[key] === defaultOrgColor(key)) delete next[key];
  return save(next);
}

export function resetOrgColor(key) {
  const next = loadOrgColors();
  delete next[key];
  return save(next);
}

export const resetOrgColors = () => save({});
