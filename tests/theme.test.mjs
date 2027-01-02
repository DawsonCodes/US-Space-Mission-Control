// Static checks for the v3.4 charcoal theme, the search/input clipping fix, and
// reduced-motion background behavior. (Real visual review is still a manual
// browser step — see the report.)

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const base = readFileSync("styles/base.css", "utf8");
const components = readFileSync("styles/components.css", "utf8");
const starfield = readFileSync("js/starfield.js", "utf8");

let failures = 0;
const check = (label, fn) => { try { fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); } };

check("background tokens moved toward near-black / charcoal", () => {
  assert.match(base, /--bg-0:\s*#0[0-9a-f]{5}/i);
  // The old blue body wash (rgba(115, 182, 255, 0.16)) must be gone.
  assert.ok(!base.includes("rgba(115, 182, 255, 0.16)"), "no heavy blue body radial");
});

check("body still has a layered space gradient (not a flat color)", () => {
  assert.match(base, /body\s*\{[\s\S]*background:[\s\S]*linear-gradient\(180deg,\s*var\(--bg-0\)/);
});

check("starfield glow is neutral gray (no blue/purple wash)", () => {
  assert.ok(!starfield.includes("rgba(115, 182, 255, 0.12)"), "old blue glow removed");
  assert.ok(!starfield.includes("rgba(157, 125, 255, 0.08)"), "old purple glow removed");
  assert.match(starfield, /rgba\(150, 160, 180/, "neutral gray glow present");
});

check("shooting stars still exist but are gated off under reduced motion", () => {
  assert.match(starfield, /spawnShootingStar/);
  assert.match(starfield, /!reducedMotion\s*&&\s*shootingStars\.length\s*<\s*1/, "rare + reduced-motion-gated");
});

check("star twinkle is frozen under reduced motion", () => {
  assert.match(starfield, /reducedMotion\s*\?\s*0\s*:\s*star\.twinkleSpeed/);
});

check("search/input clipping fix: explicit line-height + fixed height on inputs", () => {
  const inputRule = components.match(/\ninput \{[\s\S]*?\}/);
  assert.ok(inputRule, "input rule present");
  assert.match(inputRule[0], /line-height:\s*1\.4/);
  assert.match(inputRule[0], /height:\s*44px/);
});

check("search input is appearance-normalized so native chrome can't clip text", () => {
  assert.match(components, /input\[type="search"\]\s*\{[\s\S]*appearance:\s*none/);
});

// ---- a filter looks open only while it is open ------------------------------
check("the open look of a filter follows aria-expanded, not focus", () => {
  // Focus returns to the button when its menu closes. Styling the open state by
  // focus left it looking open after that.
  const open = /\.filter-button\[aria-expanded="true"\] \{[^}]*\}/s.exec(components);
  assert.ok(open, "an open filter looks the same as a closed one");
  assert.match(components, /\.filter-button\[aria-expanded="true"\]::after/, "the chevron does not turn");
  assert.ok(!/\.filter-button:focus(?!-visible)/.test(components), "a mouse click would leave a focus ring behind");
});

check("filters keep a focus ring for keyboard users", () => {
  const focus = /\.filter-button:focus-visible \{[^}]*\}/s.exec(components);
  assert.ok(focus && /--focus-ring/.test(focus[0]));
});

check("a card highlights on keyboard focus, not after a modal closes", () => {
  // Focus is deliberately restored to the Details button inside the card, so
  // plain :focus-within left the card lit with no way to clear it.
  assert.match(components, /\.launch-card:has\(:focus-visible\)/, "no :has-based card focus rule");
  const plain = /\.launch-card:focus-within \{/.test(components);
  if (plain) {
    // Only acceptable inside an @supports fallback for engines without :has.
    assert.match(components, /@supports not selector\(:has\(\*\)\)[\s\S]*?\.launch-card:focus-within/);
  }
});

if (failures > 0) { console.error(`\n${failures} theme test(s) failed.`); process.exit(1); }
console.log("\nAll theme tests passed.");
