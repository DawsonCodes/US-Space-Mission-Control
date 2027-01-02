// How long a notification stays up. A deadline timestamp rather than a counter,
// so a backgrounded tab cannot corrupt it, and pausing keeps the exact time
// left. DOM-free and unit-tested.

// Long enough to read, and no longer. Around 60ms a character is an unhurried
// reading pace; the floor covers noticing it at all.
const MIN_MS = 4000;
const MAX_MS = 10000;
const ACTION_MS = 8000;

export function statusDuration(message, { hasAction = false } = {}) {
  const reading = 2000 + String(message || "").length * 60;
  return Math.min(MAX_MS, Math.max(hasAction ? ACTION_MS : MIN_MS, reading));
}

export function createStatusTimer() {
  let deadline = 0;
  let remainingWhenPaused = null; // ms remaining while paused; null when running
  let active = false;

  return {
    // Begin (or restart) a fresh countdown. Resets any paused state.
    start(durationMs, now = Date.now()) {
      active = true;
      remainingWhenPaused = null;
      deadline = now + durationMs;
    },

    // Stop entirely (e.g. a persistent message replaces a temporary one).
    stop() {
      active = false;
      remainingWhenPaused = null;
      deadline = 0;
    },

    isActive() {
      return active;
    },

    isPaused() {
      return active && remainingWhenPaused !== null;
    },

    // Freeze the remaining time (hover / keyboard focus).
    pause(now = Date.now()) {
      if (!active || remainingWhenPaused !== null) return;
      remainingWhenPaused = Math.max(0, deadline - now);
    },

    // Continue from exactly where it was paused.
    resume(now = Date.now()) {
      if (!active || remainingWhenPaused === null) return;
      deadline = now + remainingWhenPaused;
      remainingWhenPaused = null;
    },

    // Milliseconds left (0 when stopped/expired).
    remaining(now = Date.now()) {
      if (!active) return 0;
      if (remainingWhenPaused !== null) return remainingWhenPaused;
      return Math.max(0, deadline - now);
    },

    // True once a running (non-paused) timer has reached its deadline.
    isExpired(now = Date.now()) {
      return active && remainingWhenPaused === null && now >= deadline;
    }
  };
}
