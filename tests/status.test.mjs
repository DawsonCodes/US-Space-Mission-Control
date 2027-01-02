// Tests for js/status-timer.js — how long a notification stays on screen. Pure + deterministic (wall-clock `now` is injected).

import assert from "node:assert/strict";
import { createStatusTimer, statusDuration } from "../js/status-timer.js";

let failures = 0;
const check = (label, fn) => {
  try { fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

check("a message stays up long enough to read, and no longer", () => {
  assert.equal(statusDuration("Filters reset"), 4000, "a short one still needs noticing");
  assert.ok(statusDuration("x".repeat(90)) > statusDuration("x".repeat(40)), "longer takes longer");
  assert.equal(statusDuration("x".repeat(500)), 10000, "nothing stays forever");
});

check("a message with an Undo button leaves time to reach it", () => {
  assert.ok(statusDuration("Removed USSF-494", { hasAction: true }) >= 8000);
});

check("hover/keyboard pause preserves the exact remaining time", () => {
  const t = createStatusTimer();
  t.start(10000, 0);
  t.pause(4000); // 6000 ms remaining
  assert.ok(t.isPaused());
  // Time passes while paused — remaining must NOT change.
  assert.equal(t.remaining(9000), 6000);
});

check("resume continues from the preserved remaining (no random pause/drift)", () => {
  const t = createStatusTimer();
  t.start(10000, 0);
  t.pause(4000); // 6000 remaining
  t.resume(9000); // resumed at now=9000 with 6000 remaining -> deadline 15000
  assert.ok(!t.isPaused());
  assert.equal(t.remaining(9000), 6000);
  assert.equal(t.remaining(12000), 3000);
  assert.ok(t.isExpired(15000));
});

check("double pause / resume-without-pause are no-ops", () => {
  const t = createStatusTimer();
  t.start(10000, 0);
  t.pause(2000);
  t.pause(3000); // ignored
  assert.equal(t.remaining(8000), 8000);
  t.resume(5000);
  t.resume(6000); // ignored (already running)
  assert.equal(t.remaining(6000), 7000);
});

check("a replacement message resets the lifecycle correctly", () => {
  const t = createStatusTimer();
  t.start(10000, 0);
  t.pause(3000);
  t.start(10000, 20000); // new message
  assert.ok(!t.isPaused());
  assert.equal(t.remaining(20000), 10000);
  assert.equal(t.remaining(25000), 5000);
});

check("stop ends the timer; remaining is 0 and not expired", () => {
  const t = createStatusTimer();
  t.start(10000, 0);
  t.stop();
  assert.ok(!t.isActive());
  assert.equal(t.remaining(1000), 0);
  assert.ok(!t.isExpired(99999));
});

check("hidden-tab time jump does not corrupt timing (wall-clock based)", () => {
  const t = createStatusTimer();
  t.start(10000, 0);
  // Tab hidden for a long time, then a single tick at now=8000.
  assert.equal(t.remaining(8000), 2000);
  // Jump past the deadline -> clamps to 0 + expired, never negative.
  assert.equal(t.remaining(50000), 0);
  assert.ok(t.isExpired(50000));
});

if (failures > 0) { console.error(`\n${failures} status-timer test(s) failed.`); process.exit(1); }
console.log("\nAll status-timer tests passed.");
