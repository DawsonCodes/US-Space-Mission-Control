// One caller for Launch Library 2, shared by the scripts that fetch from it, so
// every request is counted and retried the same way.

import {
  LL2_THROTTLE,
  WORKFLOW_REQUEST_CEILING,
  WORKFLOW_RETRIES,
  WORKFLOW_RETRY_BASE_MS
} from "../js/config.js";

// Overridable so the test harness can drop the polite delays.
const RETRY_BASE_MS = Number(process.env.USMC_RETRY_BASE_MS ?? WORKFLOW_RETRY_BASE_MS);

export const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

export function log(message) {
  console.log(`[fetch-data] ${message}`);
}

// Every call this run makes, so the cost of the schedule is a published number
// rather than a guess. Retries count: they are real requests against the same
// allowance.
export const usage = { total: 0, byFeed: {}, retries: 0 };

// Pages are planned against the budget without the retries. Counting those here
// meant a few failed attempts used up the pages, and the run published a short
// list over a full one.
export const plannedRequests = () => usage.total - usage.retries;

function countRequest(url, { retry = false } = {}) {
  usage.total += 1;
  if (retry) usage.retries += 1;
  const feed = url.includes("net__gte=")
    ? "history"
    : url.includes("/previous/")
      ? "previous"
      : "upcoming";
  usage.byFeed[feed] = (usage.byFeed[feed] || 0) + 1;
}

const HEADERS = { "User-Agent": "Space-Mission-Control data refresh (github.com/DawsonCodes)" };

// How many requests this runner has left this hour, as Launch Library counts them.
// Asking is free, so it is not counted in `usage`.
export async function requestsLeft() {
  const response = await fetch(LL2_THROTTLE, { headers: HEADERS });
  if (!response.ok) throw new Error(`The allowance could not be read: ${response.status}`);
  const { your_request_limit: limit, current_use: used } = await response.json();
  if (!Number.isFinite(limit) || !Number.isFinite(used)) throw new Error("The allowance could not be read");
  return Math.max(0, limit - used);
}

// One request, with retries. A 429 or a 5xx on a CI runner is worth waiting out;
// publishing a partial list would leave every visitor with it until the next run.
export async function request(url, attempt = 0) {
  countRequest(url, { retry: attempt > 0 });
  try {
    const response = await fetch(url, { headers: HEADERS });

    if (response.status === 429 || response.status >= 500) {
      throw new Error(`Launch API returned ${response.status}`);
    }
    if (!response.ok) {
      // A 4xx that is not rate limiting means the query itself is wrong, so
      // retrying it would just fail the same way.
      const error = new Error(`Launch API returned ${response.status}`);
      error.fatal = true;
      throw error;
    }
    return await response.json();
  } catch (error) {
    if (error.fatal || attempt >= WORKFLOW_RETRIES) throw error;
    if (usage.total >= WORKFLOW_REQUEST_CEILING) {
      log(`${error.message}. Not retrying: this run has used its ${WORKFLOW_REQUEST_CEILING} requests.`);
      throw error;
    }
    const wait = RETRY_BASE_MS * 2 ** attempt;
    log(`${error.message}. Retrying in ${wait / 1000}s (attempt ${attempt + 1}/${WORKFLOW_RETRIES}).`);
    await sleep(wait);
    return request(url, attempt + 1);
  }
}
