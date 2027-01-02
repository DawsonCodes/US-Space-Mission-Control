// What a satellite is over: a country from a small lookup map, or the name of the sea.

// The lookup is rows of a quarter degree, stored as runs of the same country.
export function unpackCountries({ width, height, names, runs }) {
  const cells = new Uint8Array(width * height);
  for (let k = 0, at = 0; k < runs.length; k += 2) {
    cells.fill(runs[k], at, at + runs[k + 1]);
    at += runs[k + 1];
  }
  return { width, height, names, cells };
}

const within = (lat, lon, south, north, west, east) => lat >= south && lat <= north && lon >= west && lon <= east;

// The smaller seas are boxes, which is close enough for water that no country covers.
const SEAS = [
  ["the Caspian Sea", 36, 47.5, 46.5, 55],
  ["the Black Sea", 41, 47.5, 27.5, 42],
  ["the Mediterranean Sea", 30, 46, -5.5, 36.5],
  ["the Red Sea", 12.5, 30, 32, 43.5],
  ["the Persian Gulf", 24, 30.5, 47.5, 56.5],
  ["the Baltic Sea", 53.5, 66, 12, 30],
  ["the North Sea", 51, 61, -3, 9],
  ["Hudson Bay", 51, 64, -95, -77],
  ["the Gulf of Mexico", 18, 31, -98, -81],
  ["the Caribbean Sea", 15, 21.5, -88.5, -61],
  ["the Caribbean Sea", 9, 15, -83.5, -61],
  ["the Sea of Japan", 35, 48, 128, 140],
  ["the South China Sea", 0, 23, 104, 120]
];

export function seaName(lat, lon) {
  if (lat > 66) return "the Arctic Ocean";
  if (lat < -60) return "the Southern Ocean";
  const sea = SEAS.find(([, south, north, west, east]) => within(lat, lon, south, north, west, east));
  if (sea) return sea[0];
  // The Americas are the western shore of the Atlantic.
  const shore = lat > 17 ? -98 : lat > 9 ? -84 : lat > 0 ? -78 : -68;
  if (lon > shore && lon < 20) return "the Atlantic Ocean";
  const east = lat > 0 ? 100 : lat > -10 ? 106 : lat > -30 ? 130 : 147;
  if (lon >= 20 && lon < east && lat < 30) return "the Indian Ocean";
  return "the Pacific Ocean";
}

export function placeName(map, lat, lon) {
  if (map) {
    const y = Math.min(map.height - 1, Math.max(0, Math.floor(((90 - lat) / 180) * map.height)));
    const x = Math.floor(((lon + 180) / 360) * map.width) % map.width;
    const name = map.names[map.cells[y * map.width + x]];
    if (name) return name;
  }
  return seaName(lat, lon);
}

export function coordinates(lat, lon) {
  return `${Math.abs(lat).toFixed(1)}° ${lat < 0 ? "S" : "N"}, ${Math.abs(lon).toFixed(1)}° ${lon < 0 ? "W" : "E"}`;
}
