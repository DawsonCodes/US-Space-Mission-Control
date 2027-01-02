// Collects every past launch into data/history/, back to 1957.
//
// The scheduled refresh keeps the history current and fills small gaps by
// itself, 100 launches a run. This is for building it from nothing, which is
// about eighty requests. It spaces them to stay inside Launch Library's fifteen
// an hour, so it takes over five hours, and it saves after every page: stop it
// whenever you like and run it again to carry on.
//
//   node scripts/fetch-history.mjs

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { LL2_HOURLY_BUDGET } from "../js/config.js";
import { request, sleep } from "./launch-library.mjs";
import { catchUp, readHistory, writeHistory } from "./history-store.mjs";

const DIR = process.env.USMC_DATA_DIR
  ? resolve(process.env.USMC_DATA_DIR, "history")
  : resolve(dirname(fileURLToPath(import.meta.url)), "..", "data", "history");

// One request short of the allowance, so a page opened meanwhile still works.
const GAP_MS = Number(process.env.USMC_REQUEST_GAP_MS ?? (60 * 60 * 1000) / (LL2_HOURLY_BUDGET - 1));

const history = await readHistory(DIR);
let first = true;

await catchUp(history, {
  maxRequests: Infinity,
  request: async (url) => {
    if (!first) await sleep(GAP_MS);
    first = false;
    return request(url);
  },
  onPage: async () => {
    await writeHistory(DIR, history);
    console.log(`[fetch-history] ${history.rows.size} launches, up to ${history.through.slice(0, 10)}`);
  }
});

console.log("[fetch-history] Complete.");
