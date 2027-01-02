// Telling clouds from cold ground.
//
// The live cloud map is made from infrared pictures, where bright means cold. A high cloud
// is cold, but so are Canada in January and the Sahara at night. So the map is compared
// with how cold the clear parts of the same area are, and only what is colder than that
// is a cloud. js/globe.js does the comparing for every pixel; this works out the level.

export const SKY_WIDTH = 128;
export const SKY_HEIGHT = 64;
// A level is stored as a byte. This is the highest one that fits.
export const COLDEST = 4;

// The map squeezes the coldest temperatures together. This spreads them out again.
export const coldness = (byte) => -Math.log(1.02 - byte / 255);

// From the map at 128 by 64, one byte each, the level of the clear sky in the same layout.
export function clearSky(map) {
  const cold = Float32Array.from(map, coldness);
  let level = new Float32Array(cold.length);
  const around = [];
  for (let y = 0; y < SKY_HEIGHT; y += 1) {
    for (let x = 0; x < SKY_WIDTH; x += 1) {
      around.length = 0;
      for (let dy = -3; dy <= 3; dy += 1) {
        const row = Math.min(SKY_HEIGHT - 1, Math.max(0, y + dy)) * SKY_WIDTH;
        for (let dx = -6; dx <= 6; dx += 1) around.push(cold[row + ((x + dx + SKY_WIDTH) % SKY_WIDTH)]);
      }
      around.sort((a, b) => a - b);
      level[y * SKY_WIDTH + x] = around[around.length >> 2];
    }
  }
  // Smoothed, so that no edge of a square shows.
  for (let pass = 0; pass < 6; pass += 1) {
    const next = new Float32Array(level.length);
    for (let y = 0; y < SKY_HEIGHT; y += 1) {
      const up = Math.max(0, y - 1) * SKY_WIDTH;
      const down = Math.min(SKY_HEIGHT - 1, y + 1) * SKY_WIDTH;
      for (let x = 0; x < SKY_WIDTH; x += 1) {
        const left = (x + SKY_WIDTH - 1) % SKY_WIDTH;
        const right = (x + 1) % SKY_WIDTH;
        const here = y * SKY_WIDTH;
        const across = (row) => level[row + left] + 2 * level[row + x] + level[row + right];
        next[here + x] = (across(up) + 2 * across(here) + across(down)) / 16;
      }
    }
    level = next;
  }
  return Uint8Array.from(level, (v) => Math.round((Math.min(COLDEST, Math.max(0, v)) / COLDEST) * 255));
}
