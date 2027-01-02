// Pieces of a launch that more than one view draws: its colors, badges, picture,
// dates, pad map and weather, and the whole view of a launch that has flown. Used
// by the dashboard (js/render.js) and the history page. Builds markup only; no DOM
// access and no page state.

import { escapeHtml, safeUrl } from "./utils.js";
import { RECORDED_WEATHER_DAYS } from "./config.js";
import { hasLaunchTime, netPeriodLabel } from "./net-precision.js";
import {
  orgTags,
  rocketVersion,
  classifyMissionType,
  missionTypeBadgeClass,
  MISSION_TYPE_LABELS,
  flightType,
  FLIGHT_TYPE_LABELS,
  launchOutcome,
  outcomeBadgeClass,
  OUTCOME_LABELS,
  OUTCOME_MEANING
} from "./organizations.js";
import { orgColor, orgName } from "./providers.js";
import { resolveLaunchImage, launchImageAlt, launchImageLabel } from "./images.js";
import { weatherCodeLabel, formatTemperature, formatSpeed, formatDistance } from "./weather.js";

// Format a launch date explicitly in local or UTC, independent of the global
// time-mode toggle (the details modal shows both).
export function detailDate(dateString, utc = false) {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "Unknown time";
  const options = {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short"
  };
  if (utc) options.timeZone = "UTC";
  const format = new Intl.DateTimeFormat(undefined, options);
  if (utc || date.getTime() >= 0) return format.format(date);

  // Browsers name a time zone from 1970 on, and write "GMT-4" for a launch before
  // that. So the name comes from a later day with the same offset.
  const offset = date.getTimezoneOffset();
  const later = [new Date(1985, 0, 1), new Date(1985, 6, 1)].find((day) => day.getTimezoneOffset() === offset);
  const zoneOf = (day) => format.formatToParts(day).find((part) => part.type === "timeZoneName")?.value;
  const zone = later && zoneOf(later);
  return format.formatToParts(date).map((part) => (part.type === "timeZoneName" ? zone || part.value : part.value)).join("");
}

// ----- Organization accent stripe -----------------------------------------
// The coloured edge on a card. One organization gets a solid stripe; a shared
// mission (a NASA payload on a SpaceX rocket, say) splits the stripe into an
// equal band per organization, so you can tell at a glance whose launch it is
// and when two of them are flying it together.

// Bands stay readable up to three; beyond that the stripe would be mush.
const MAX_ACCENT_BANDS = 3;

// The stripe references the live :root tokens rather than resolved hex values,
// so a colour customized in the panel restyles every stripe immediately.
export function accentStripe(launch) {
  const bands = orgTags(launch).slice(0, MAX_ACCENT_BANDS);

  if (bands.length === 0) return { primary: "", bands: 0, style: "" };
  return {
    primary: bands[0],
    bands: bands.length,
    style: bands.map((tag, i) => `--accent-${i + 1}:${orgColor(tag)}`).join(";")
  };
}

// Ready-made attributes for an element that should carry the stripe.
export function accentAttrs(launch, extraStyle = "") {
  const stripe = accentStripe(launch);
  if (!stripe.bands) return extraStyle ? ` style="${escapeHtml(extraStyle)}"` : "";
  const style = [stripe.style, extraStyle].filter(Boolean).join(";");
  return ` data-accent="${escapeHtml(stripe.primary)}" data-accent-bands="${stripe.bands}" style="${escapeHtml(style)}"`;
}

// ----- Badge builders -----------------------------------------------------

export function orgBadgesHtml(launch) {
  return orgTags(launch)
    .map((tag) => `<span class="badge org-badge" style="--org-accent:${escapeHtml(orgColor(tag))}">${escapeHtml(orgName(tag))}</span>`)
    .join("");
}

export function missionTypeBadgeHtml(launch) {
  const type = classifyMissionType(launch);
  return `<span class="badge ${missionTypeBadgeClass(type)}">${escapeHtml(MISSION_TYPE_LABELS[type])}</span>`;
}

// Flight-type badge — omitted entirely when the type is unknown (no claim).
export function flightTypeBadgeHtml(launch) {
  const ft = flightType(launch);
  if (ft === "unknown") return "";
  return `<span class="badge flight-${ft}">${escapeHtml(FLIGHT_TYPE_LABELS[ft])}</span>`;
}

// ----- Picture and pad ----------------------------------------------------

// Mission or rocket imagery for the detail views. Same resolver the cards use,
// so it falls back to the neutral placeholder rather than stand-in artwork, and
// it carries the compositor hints that keep the bitmap from resampling.
export function detailsMediaHtml(launch) {
  const { src, kind } = resolveLaunchImage(launch);
  if (!src) {
    return `
      <div class="details-media is-empty" aria-hidden="true">
        <span>No mission image available</span>
      </div>`;
  }
  return `
    <figure class="details-media">
      <img src="${escapeHtml(src)}" alt="${escapeHtml(launchImageAlt(launch))}" loading="lazy" decoding="async" />
      <figcaption>${escapeHtml(launchImageLabel(kind))} from Launch Library 2</figcaption>
    </figure>`;
}

// The Earth page can play back or preview any launch with a pad on the map. One that
// has flown needs its year, which is the file it is in.
export function globeLinkHtml(launch, year = "") {
  if (!Number.isFinite(launch.padLat) || !Number.isFinite(launch.padLon)) return "";
  const query = `launch=${encodeURIComponent(launch.id)}${year ? `&year=${encodeURIComponent(year)}` : ""}`;
  return `<a class="card-link" href="${escapeHtml(`earth.html?${query}`)}">See it on the globe</a>`;
}

// Keyless OpenStreetMap link for a launch pad. Built only from validated
// finite coordinates, run through safeUrl, and opened by the user on demand —
// no map tiles or third-party requests are loaded into the app itself.
export function padMapSectionHtml(launch) {
  const lat = launch.padLat;
  const lon = launch.padLon;
  if (typeof lat !== "number" || typeof lon !== "number") return "";
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return "";
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return "";

  const la = lat.toFixed(5);
  const lo = lon.toFixed(5);
  const url = safeUrl(
    `https://www.openstreetmap.org/?mlat=${encodeURIComponent(la)}&mlon=${encodeURIComponent(lo)}#map=15/${encodeURIComponent(la)}/${encodeURIComponent(lo)}`
  );
  if (!url) return "";

  const padLabel = launch.padName || "launch pad";
  const place = [launch.padName, launch.location].filter(Boolean).map(escapeHtml).join("<br />");
  return `
    <section class="pad-map">
      <h3 class="pad-map-heading">Launch pad map</h3>
      ${place ? `<p class="pad-map-place">${place}</p>` : ""}
      <a class="card-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(`Open pad map for ${padLabel}`)}">Open pad map</a>
      <p class="pad-map-attribution">Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors.</p>
    </section>
  `;
}

// ----- Weather rendering --------------------------------------------------

function weatherRow(label, value) {
  return `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`;
}

export function buildWeatherHtml(result, { compact = false, recorded = false } = {}) {
  const heading = recorded
    ? `<h3 class="weather-heading">Weather recorded at launch</h3>`
    : `<h3 class="weather-heading">Weather at the pad</h3>`;
  const note = recorded
    ? `<p class="weather-note">Recorded at the pad for the launch hour. Data from Open-Meteo.</p>`
    : `<p class="weather-note">Data from Open-Meteo. Not an official launch forecast.</p>`;
  const wrap = (inner, extraNote = false) => `${heading}${inner}${extraNote ? note : ""}`;

  if (!result || result.status === "loading") {
    return wrap(
      `<p class="weather-msg">${recorded ? "Loading recorded conditions…" : "Loading local weather…"}</p>`
    );
  }
  if (result.status === "beyond-horizon") {
    return wrap(`<p class="weather-msg">Available closer to launch.</p>`);
  }
  if (result.status === "unscheduled") {
    return wrap(`<p class="weather-msg">Available once a launch time is set.</p>`);
  }
  if (result.status === "beyond-archive") {
    return wrap(`<p class="weather-msg">No recorded weather is available for this date.</p>`);
  }
  if (result.status === "already-flown") {
    return wrap(`<p class="weather-note">This launch has flown. Its result will be on the History page.</p>`);
  }
  if (result.status === "unavailable-coords") {
    return wrap(`<p class="weather-msg">Not available for this pad.</p>`);
  }
  if (result.status === "ok" && result.data) {
    const d = result.data;
    const fmt = (v, unit) => (v === null || v === undefined ? "—" : `${Math.round(Number(v))}${unit || ""}`);
    const tempParts = formatTemperature(d.temperature);
    const temp = tempParts ? tempParts.text : "—";
    const condition = weatherCodeLabel(d.weatherCode);

    if (compact) {
      const precip =
        d.precipitationProbability === null || d.precipitationProbability === undefined
          ? ""
          : ` · ${Math.round(Number(d.precipitationProbability))}% precip`;
      return wrap(
        `<p class="weather-compact"><strong>${escapeHtml(condition)}</strong> · ${escapeHtml(temp)}${escapeHtml(precip)}</p>`,
        true
      );
    }

    // American units first, then metric, the same way temperature is shown.
    const visibility = formatDistance(d.visibility);
    const wind = formatSpeed(d.windSpeed);
    const gusts = formatSpeed(d.windGusts);
    const rows = [
      weatherRow("Conditions", condition),
      weatherRow("Temperature", temp),
      weatherRow("Precipitation", d.precipitationProbability === null ? "—" : `${fmt(d.precipitationProbability, "%")}`),
      weatherRow("Cloud cover", d.cloudCover === null ? "—" : `${fmt(d.cloudCover, "%")}`),
      weatherRow("Visibility", visibility ? visibility.text : "—"),
      weatherRow("Wind", wind ? wind.text : "—"),
      weatherRow("Gusts", gusts ? gusts.text : "—")
    ].join("");
    return wrap(`<dl class="weather-grid">${rows}</dl>`, true);
  }

  return wrap(
    `<p class="weather-msg">${recorded ? "Not available for this launch." : "Not available right now."}</p>`
  );
}

// ----- A launch that has flown --------------------------------------------

// Recorded weather only goes back so far. Older launches leave the section out.
export const hasRecordedWeather = (launch, now = Date.now()) =>
  typeof launch?.padLat === "number" &&
  typeof launch?.padLon === "number" &&
  hasLaunchTime(launch) &&
  now - Date.parse(launch.net) < RECORDED_WEATHER_DAYS * 86400000;

export function buildPastLaunch(launch) {
  const outcome = launchOutcome(launch);
  const video = safeUrl(launch.webcast);
  const official = safeUrl(launch.official);
  const exact = hasLaunchTime(launch);

  // Only a failure or a partial failure has a cause, and none is ever made up.
  const cause =
    outcome === "failure" || outcome === "partial"
      ? `<p class="past-cause">
           <strong>What went wrong:</strong>
           ${escapeHtml(launch.failReason || "No cause has been published.")}
         </p>`
      : "";

  const row = (label, value) =>
    value ? `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>` : "";
  const agencies = (launch.agencies || []).map((a) => a?.name).filter(Boolean).join(", ");

  return `
    <div class="details-head past-head"${accentAttrs(launch)}>
      <div class="badge-row">
        ${orgBadgesHtml(launch)}
        ${missionTypeBadgeHtml(launch)}
        ${flightTypeBadgeHtml(launch)}
        <span class="badge ${outcomeBadgeClass(outcome)}">${escapeHtml(OUTCOME_LABELS[outcome])}</span>
      </div>
      <h2 id="pastTitle" class="details-title">${escapeHtml(launch.name)}</h2>
      <p class="past-meaning">${escapeHtml(OUTCOME_MEANING[outcome])}</p>
      ${cause}
    </div>

    ${detailsMediaHtml(launch)}

    <dl class="details-grid">
      ${exact ? row("Launched (UTC)", detailDate(launch.net, true)) : row("Launched", netPeriodLabel(launch))}
      ${exact ? row("Launched (local)", detailDate(launch.net, false)) : ""}
      ${row("Rocket", rocketVersion(launch) || "Not listed")}
      ${row("Pad & location", [launch.padName, launch.location].filter(Boolean).join(" • ") || "Not listed")}
      ${row("Launch provider", launch.providerName)}
      ${row("Mission agencies", agencies)}
      ${row("Orbit", launch.orbitName)}
    </dl>

    <p class="details-description">${escapeHtml(launch.details || "No description available.")}</p>

    ${hasRecordedWeather(launch) ? `<section class="weather-block" data-weather aria-live="polite">${buildWeatherHtml({ status: "loading" }, { recorded: true })}</section>` : ""}

    ${padMapSectionHtml(launch)}

    <div class="card-actions details-actions">
      ${video ? `<a class="card-link" href="${escapeHtml(video)}" target="_blank" rel="noopener noreferrer">▶ Watch launch</a>` : ""}
      ${globeLinkHtml(launch, String(launch.net).slice(0, 4))}
      ${official ? `<a class="card-link" href="${escapeHtml(official)}" target="_blank" rel="noopener noreferrer">Official page</a>` : ""}
    </div>
  `;
}
