// Tests for js/api.js fetchLiveLaunches when Launch Library misbehaves: a good
// answer is cached, a failed one throws and leaves the cache alone, and losing a
// later page keeps the launches already received while admitting some are missing.

import assert from "node:assert/strict";

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k)
};

const { fetchLiveLaunches } = await import("../js/api.js");
const { STORAGE_KEYS } = await import("../js/config.js");

const raw = (i) => ({
  id: `l-${i}`, name: `Launch ${i}`, net: "2035-09-01T00:00:00Z", status: { name: "Go for Launch" },
  launch_service_provider: { id: 115, name: "Arianespace" },
  mission: { name: "m", type: "Communications", agencies: [] },
  rocket: { configuration: { full_name: "Ariane 62", families: [] } },
  pad: { name: "Pad", latitude: "", longitude: "", location: { name: "Kourou" } }
});

let total = 3;
let failAt = Infinity; // the offset from which requests stop answering
globalThis.fetch = async (url) => {
  const offset = Number(/[?&]offset=(\d+)/.exec(String(url))?.[1] || 0);
  if (offset >= failAt) throw new Error("network down");
  const size = Math.min(100, Math.max(0, total - offset));
  return { ok: true, json: async () => ({ count: total, results: Array.from({ length: size }, (_, i) => raw(offset + i)) }) };
};

let failures = 0;
const check = async (label, fn) => {
  try { await fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};
const cached = () => JSON.parse(mem.get(STORAGE_KEYS.manifest)).payload.launches.length;

await check("a good answer is returned whole and cached", async () => {
  mem.clear(); total = 3; failAt = Infinity;
  const res = await fetchLiveLaunches();
  assert.equal(res.launches.length, 3);
  assert.equal(res.truncated, false);
  assert.equal(cached(), 3);
});

await check("a failed feed throws and leaves the saved list alone", async () => {
  failAt = 0;
  await assert.rejects(() => fetchLiveLaunches());
  assert.equal(cached(), 3, "the last good list survived");
});

await check("losing the second page keeps the first and says some are missing", async () => {
  mem.clear(); total = 150; failAt = 100;
  const res = await fetchLiveLaunches();
  assert.equal(res.launches.length, 100);
  assert.equal(res.truncated, true);
});

if (failures > 0) { console.error(`\n${failures} api-resilience test(s) failed.`); process.exit(1); }
console.log("\nAll api-resilience tests passed.");
