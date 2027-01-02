// Local weather outlook via Open-Meteo (free, keyless). Fetched only for the
// next-launch hero card and the open mission-details modal — never for every
// card. Responses are cached in sessionStorage (~15 min) and identical in-flight
// requests are de-duplicated. This module is self-contained: it imports only
// config and manages its own guarded cache. Fetching/cancellation is driven by
// main.js; render.js imports only the pure formatting helpers.

import { hasFlown, hasLaunchTime } from "./net-precision.js";
import {
  OPEN_METEO_URL,
  WEATHER_TTL_MS,
  WEATHER_FORECAST_DAYS,
  RECORDED_WEATHER_DAYS,
  STORAGE_KEYS
} from "./config.js";

const HOUR_MS = 1000 * 60 * 60;
const DAY_MS = HOUR_MS * 24;
const RETRY_MS = 1500;

// WMO weather interpretation codes → short human label.
const WEATHER_CODES = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Freezing fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Dense drizzle",
  56: "Light freezing drizzle",
  57: "Dense freezing drizzle",
  61: "Light rain",
  63: "Moderate rain",
  65: "Heavy rain",
  66: "Light freezing rain",
  67: "Heavy freezing rain",
  71: "Light snow",
  73: "Moderate snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Light rain showers",
  81: "Moderate rain showers",
  82: "Heavy rain showers",
  85: "Light snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with light hail",
  99: "Thunderstorm with heavy hail"
};

export function weatherCodeLabel(code) {
  return WEATHER_CODES[code] ?? "Unknown conditions";
}

// Format an Open-Meteo Celsius temperature for display as Fahrenheit first,
// then Celsius (e.g. "73°F / 23°C"). Returns null when no value is available so
// callers can render a graceful placeholder. Centralizes the C→F conversion so
// rendering code never duplicates it.
export function formatTemperature(celsius) {
  if (celsius === null || celsius === undefined) return null;
  const c = Number(celsius);
  if (Number.isNaN(c)) return null;
  const roundedC = Math.round(c);
  const roundedF = Math.round((c * 9) / 5 + 32);
  return { c: roundedC, f: roundedF, text: `${roundedF}°F / ${roundedC}°C` };
}

// Speed, American first then metric, matching how temperature is shown. Open-Meteo
// returns km/h unless asked otherwise.
export function formatSpeed(kmh) {
  if (kmh === null || kmh === undefined) return null;
  const k = Number(kmh);
  if (Number.isNaN(k)) return null;
  return {
    kmh: Math.round(k),
    mph: Math.round(k * 0.621371),
    text: `${Math.round(k * 0.621371)} mph / ${Math.round(k)} km/h`
  };
}

// Distance the same way. Open-Meteo reports visibility in metres.
export function formatDistance(metres) {
  if (metres === null || metres === undefined) return null;
  const m = Number(metres);
  if (Number.isNaN(m)) return null;
  return {
    km: Math.round(m / 1000),
    miles: Math.round(m / 1609.344),
    text: `${Math.round(m / 1609.344)} mi / ${Math.round(m / 1000)} km`
  };
}

// In-memory de-dupe of concurrent requests for the same cache key.
const inflight = new Map();

function cacheKey(lat, lon, launchMs) {
  return `${lat.toFixed(2)},${lon.toFixed(2)},${Math.round(launchMs / HOUR_MS)}`;
}

function readCache(key) {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEYS.weather);
    if (!raw) return null;
    const map = JSON.parse(raw);
    if (!map || typeof map !== "object") return null;
    const entry = map[key];
    if (!entry || typeof entry !== "object") return null;
    if (Date.now() - Number(entry.savedAt || 0) > WEATHER_TTL_MS) return null;
    return entry.data || null;
  } catch {
    return null;
  }
}

function writeCache(key, data) {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEYS.weather);
    let map = {};
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") map = parsed;
    }
    // Drop expired entries so the blob can't grow without bound.
    const now = Date.now();
    for (const k of Object.keys(map)) {
      if (now - Number(map[k]?.savedAt || 0) > WEATHER_TTL_MS) delete map[k];
    }
    map[key] = { savedAt: now, data };
    sessionStorage.setItem(STORAGE_KEYS.weather, JSON.stringify(map));
  } catch {
    // Caching is best-effort; ignore quota/serialization failures.
  }
}

// Choose the hourly record nearest to the scheduled launch time.
function pickNearestHour(hourly, launchMs) {
  const times = hourly?.time;
  if (!Array.isArray(times) || times.length === 0) return -1;
  const targetSec = Math.round(launchMs / 1000);
  let bestIdx = -1;
  let bestDiff = Infinity;
  for (let i = 0; i < times.length; i += 1) {
    const diff = Math.abs(Number(times[i]) - targetSec);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return bestIdx;
}

const HOURLY_FIELDS =
  "temperature_2m,precipitation_probability,weather_code,cloud_cover,visibility,wind_speed_10m,wind_gusts_10m";

// Asks again once if the request is lost or the service fails. Without this, one
// dropped request left the weather missing until the page was reloaded.
async function fetchWithRetry(url, signal) {
  try {
    const response = await fetch(url, { signal });
    if (response.ok || response.status < 500) return response;
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  return fetch(url, { signal });
}

// Shared request + nearest-hour extraction. `key` is optional: forecasts are
// cached in sessionStorage, recorded conditions are stored by the caller.
async function requestHourly(params, launchMs, signal, key) {
  const response = await fetchWithRetry(`${OPEN_METEO_URL}?${params.toString()}`, signal);
  if (!response.ok) return { status: "error" };

  const json = await response.json();
  const hourly = json?.hourly;
  const idx = pickNearestHour(hourly, launchMs);
  if (idx < 0) return { status: "error" };
  // The days on offer are whole ones at the pad, so the last of them can end hours
  // before a launch sixteen days out. Its closing hour is not that launch's weather.
  if (Math.abs(Number(hourly.time[idx]) * 1000 - launchMs) > HOUR_MS) return { status: "beyond-horizon" };

  const at = (arr) => (Array.isArray(arr) ? arr[idx] : null);
  const data = {
    time: Number(hourly.time[idx]) * 1000,
    temperature: at(hourly.temperature_2m),
    precipitationProbability: at(hourly.precipitation_probability),
    weatherCode: at(hourly.weather_code),
    cloudCover: at(hourly.cloud_cover),
    visibility: at(hourly.visibility),
    windSpeed: at(hourly.wind_speed_10m),
    windGusts: at(hourly.wind_gusts_10m),
    units: json?.hourly_units || {}
  };

  if (key) writeCache(key, data);
  return { status: "ok", data };
}

async function fetchWeather(lat, lon, launchMs, signal, key) {
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    hourly: HOURLY_FIELDS,
    timezone: "auto",
    forecast_days: String(WEATHER_FORECAST_DAYS),
    timeformat: "unixtime"
  });
  return requestHourly(params, launchMs, signal, key);
}

// UTC calendar date (YYYY-MM-DD) offset by whole days.
function utcDateStamp(ms, dayOffset = 0) {
  return new Date(ms + dayOffset * DAY_MS).toISOString().slice(0, 10);
}

async function fetchRecordedWeather(lat, lon, launchMs, signal) {
  // A one-day window either side of the launch date, so a launch near a UTC
  // midnight still has its true nearest hour available.
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    hourly: HOURLY_FIELDS,
    timezone: "UTC",
    start_date: utcDateStamp(launchMs, -1),
    end_date: utcDateStamp(launchMs, 1),
    timeformat: "unixtime"
  });
  return requestHourly(params, launchMs, signal, null);
}

// Conditions recorded at the pad for a launch that already happened. Uses the
// same keyless Open-Meteo endpoint, which serves past hours for roughly the
// last RECORDED_WEATHER_DAYS days. Anything older reports honestly instead of
// guessing. The caller is expected to store the result against the launch so
// this costs at most one request per launch, ever.
export async function getRecordedWeatherForLaunch(launch, { signal } = {}) {
  const lat = launch?.padLat;
  const lon = launch?.padLon;
  if (typeof lat !== "number" || typeof lon !== "number") {
    return { status: "unavailable-coords" };
  }

  const launchMs = new Date(launch?.net).getTime();
  if (!launch?.net || Number.isNaN(launchMs)) return { status: "invalid-time" };
  if (Date.now() - launchMs > RECORDED_WEATHER_DAYS * DAY_MS) {
    return { status: "beyond-archive" };
  }

  try {
    return await fetchRecordedWeather(lat, lon, launchMs, signal);
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    return { status: "error" };
  }
}

// Resolve a weather outlook for a launch. Returns a status object the UI can
// render directly. Throws only on AbortError (so callers can ignore stale
// requests); all other failures resolve to { status: "error" }.
export async function getWeatherForLaunch(launch, { signal } = {}) {
  const lat = launch?.padLat;
  const lon = launch?.padLon;
  if (typeof lat !== "number" || typeof lon !== "number") {
    return { status: "unavailable-coords" };
  }

  const launchMs = new Date(launch?.net).getTime();
  if (!launch?.net || Number.isNaN(launchMs)) {
    return { status: "invalid-time" };
  }

  // A forecast is for an hour. Without a launch time the hour being asked about
  // is a placeholder midnight, and its weather says nothing about the launch.
  if (!hasLaunchTime(launch)) {
    return { status: "unscheduled" };
  }

  if (launchMs - Date.now() > WEATHER_FORECAST_DAYS * DAY_MS) {
    return { status: "beyond-horizon" };
  }

  // Only the future was bounded, so once a NET passed this went on asking the
  // forecast endpoint and presented whatever came back, today's conditions, as
  // that mission's "Local weather outlook". Conditions at a launch that has
  // already flown are a different question, answered by
  // getRecordedWeatherForLaunch against the archive.
  // Not the moment the clock hits zero, though: a launch minutes past its time
  // may be in a hold, and calling it flown would be a guess.
  if (hasFlown(launch)) {
    return { status: "already-flown" };
  }

  const key = cacheKey(lat, lon, launchMs);
  const cached = readCache(key);
  if (cached) return { status: "ok", data: cached, cached: true };

  if (inflight.has(key)) return inflight.get(key);

  const promise = (async () => {
    try {
      return await fetchWeather(lat, lon, launchMs, signal, key);
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      return { status: "error" };
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, promise);
  return promise;
}
