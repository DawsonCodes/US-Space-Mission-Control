// Launch-image resolver.
//
// Priority order (deterministic — the same launch always resolves the same way):
//  1. LL2 mission image (a photograph)
//  2. Launch-pad photo
//  3. Rocket-configuration image (shared by every flight of that rocket)
//  4. Neutral placeholder
//
// Mission patches and program logos are left out. They are artwork rather than
// photographs, and a round logo looks wrong in a landscape photo frame. No images
// are bundled; see assets/images/ATTRIBUTION.md.

import { safeUrl } from "./utils.js";

// Returns { src, kind } where kind is "mission" | "rocket" | "placeholder".
// src is null for the placeholder — callers render the neutral panel instead
// of an <img>, which also covers missing and malformed URLs (safeUrl rejects
// non-http(s) values).
export function resolveLaunchImage(launch) {
  // Photographs only, most specific first. Mission patches were tried above the
  // photo and it was a mistake: a patch is a circular logo, so a card that
  // should show a rocket showed a Starlink roundel instead. Patches are not used
  // at all; a repeated photo of the right vehicle beats a crisp picture of the
  // wrong thing.
  for (const [kind, value] of [
    ["mission", launch?.missionImage || launch?.image],
    ["pad", launch?.padImage],
    ["rocket", launch?.rocketImage]
  ]) {
    const src = safeUrl(value);
    if (src) return { src, kind };
  }

  return { src: null, kind: "placeholder" };
}

// How to describe where a picture came from, for the caption under it.
const IMAGE_SOURCE_LABEL = {
  patch: "Mission patch",
  mission: "Mission image",
  pad: "Launch pad",
  program: "Program image",
  rocket: "Rocket image"
};

export function launchImageLabel(kind) {
  return IMAGE_SOURCE_LABEL[kind] || "Mission image";
}

// Meaningful alt text: mission name plus provider context when available.
export function launchImageAlt(launch) {
  const name = launch?.name || launch?.missionName || "Upcoming mission";
  const provider = launch?.providerName || launch?.provider || "";
  return provider ? `${name} — ${provider}` : name;
}

// A picture that did not load is replaced by the same neutral panel as no picture.
// Call once; errors do not bubble, so it listens on the way down.
export function setupImageFallback() {
  document.addEventListener(
    "error",
    (event) => {
      const img = event.target;
      if (!(img instanceof HTMLImageElement)) return;
      // The detail views caption their picture, so the whole figure goes: a
      // caption crediting an image that never loaded is worse than none.
      const figure = img.closest(".details-media");
      if (figure) {
        const empty = document.createElement("div");
        empty.className = "details-media is-empty";
        empty.setAttribute("aria-hidden", "true");
        empty.textContent = "No mission image available";
        figure.replaceWith(empty);
        return;
      }
      const media = img.closest(".launch-card-media");
      if (!media) return;
      media.querySelector("img")?.remove();
      if (!media.querySelector(".media-fallback")) {
        const fallback = document.createElement("div");
        fallback.className = "media-fallback";
        fallback.textContent = "No mission image available";
        media.prepend(fallback);
      }
    },
    true
  );
}
