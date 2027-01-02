// The Earth page's downloads: one that hangs is tried again, one that is only slow is
// left to finish, and a refusal is not repeated.

import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

import { download, downloadJson, QUIET_MS } from "../js/download.js";

let failures = 0;
const check = async (label, fn) => {
  try { await fn(); console.log(`ok  - ${label}`); } catch (e) { failures++; console.error(`FAIL - ${label}: ${e.message}`); }
};

const QUIET = 250;
const asked = {};
const server = createServer((request, response) => {
  const path = request.url;
  asked[path] = (asked[path] || 0) + 1;
  if (path === "/missing") {
    response.writeHead(404);
    return response.end();
  }
  if (path === "/hangs") return undefined;
  if (path === "/hangs-once" && asked[path] === 1) return undefined;
  response.writeHead(200, { "content-type": "application/json" });
  if (path === "/half" && asked[path] === 1) return response.write('{"a":');
  if (path === "/slow") {
    // Longer in all than the limit, and never quiet for that long.
    const parts = ['{"a"', ":", "1", ",", '"b"', ":", "2", "}"];
    const next = () => (parts.length ? (response.write(parts.shift()), setTimeout(next, 60)) : response.end());
    return next();
  }
  return response.end('{"a":1}');
});
await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
const at = (path) => `http://127.0.0.1:${server.address().port}${path}`;

await Promise.all([
  check("a file arrives whole, with its type", async () => {
    const file = await download(at("/fine"), {}, QUIET);
    assert.equal(file.type, "application/json");
    assert.equal(await file.text(), '{"a":1}');
  }),
  check("one that never answers is asked for again", async () => {
    assert.deepEqual(await downloadJson(at("/hangs-once"), QUIET), { a: 1 });
    assert.equal(asked["/hangs-once"], 2);
  }),
  check("one that stops halfway starts over and keeps nothing of the first half", async () => {
    assert.deepEqual(await downloadJson(at("/half"), QUIET), { a: 1 });
    assert.equal(asked["/half"], 2);
  }),
  check("a slow one that keeps moving is not cut off", async () => {
    assert.deepEqual(await downloadJson(at("/slow"), QUIET), { a: 1, b: 2 });
    assert.equal(asked["/slow"], 1);
  }),
  check("it gives up after the second time", async () => {
    await assert.rejects(download(at("/hangs"), {}, QUIET));
    assert.equal(asked["/hangs"], 2);
  }),
  check("a missing file is not asked for twice", async () => {
    await assert.rejects(download(at("/missing"), {}, QUIET), /404/);
    assert.equal(asked["/missing"], 1);
  })
]);
server.closeAllConnections();
server.close();

await check("the Earth page downloads nothing in any other way", () => {
  assert.doesNotMatch(readFileSync("js/earth-page.js", "utf8"), /\bfetch\(/);
  assert.ok(QUIET_MS >= 10000, "too little time for a slow phone");
});

if (failures > 0) { console.error(`\n${failures} download check(s) failed.`); process.exit(1); }
console.log("\nDownload checks passed.");
