// The camera over the globe, as plain numbers: where it looks, how far away it is and
// how it leans. Distances are in globe radii and angles in degrees. No page in here.

const RAD = Math.PI / 180;
export const FIELD = 32;
const HALF_FIELD = Math.tan((FIELD * RAD) / 2);

export const NEAREST = 0.22;
export const FARTHEST = 36;
export const MOST_LEAN = 78;

export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const wrapLon = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => scale(a, 1 / (Math.hypot(...a) || 1));

export const onGlobe = (lat, lon) => [
  Math.cos(lat * RAD) * Math.cos(lon * RAD),
  Math.cos(lat * RAD) * Math.sin(lon * RAD),
  Math.sin(lat * RAD)
];
export const placeOf = (p) => ({ lat: Math.atan2(p[2], Math.hypot(p[0], p[1])) / RAD, lon: Math.atan2(p[1], p[0]) / RAD });

// `lat`, `lon` and `lift` are the point looked at, `range` the distance from it,
// `lean` how far the view is tipped towards the horizon and `turn` the compass
// direction that is up.
export const camera = (values = {}) => ({ lat: 20, lon: -60, lift: 0, range: 3, lean: 0, turn: 0, ...values });

// How far away the camera has to be for the globe to be `radius` pixels wide from its
// middle to its edge, in a picture `height` pixels tall.
export const rangeFor = (radius, height) => Math.hypot(1, height / (2 * HALF_FIELD * radius)) - 1;

// Everything drawing and pointing need. `shift` moves the middle of the picture, in
// fractions of its width and height, to make room for the panels.
export function viewOf(cam, width, height, shift = [0, 0]) {
  const up = onGlobe(cam.lat, cam.lon);
  const east = [-Math.sin(cam.lon * RAD), Math.cos(cam.lon * RAD), 0];
  const north = cross(up, east);
  const ahead = add(scale(north, Math.cos(cam.turn * RAD)), east, Math.sin(cam.turn * RAD));
  const lean = cam.lean * RAD;
  const back = add(scale(up, Math.cos(lean)), ahead, -Math.sin(lean));
  const eye = add(scale(up, 1 + cam.lift), back, cam.range);
  const forward = scale(back, -1);
  const top = add(scale(ahead, Math.cos(lean)), up, Math.sin(lean));
  const right = cross(forward, top);

  const height0 = Math.hypot(...eye) - 1;
  const near = Math.max(0.004, Math.min(height0 * 0.5, cam.range * 0.5));
  const far = cam.range + 40;
  const fy = 1 / HALF_FIELD;
  const fx = (fy * height) / width;
  const a = (far + near) / (near - far);
  const b = (2 * far * near) / (near - far);
  const sx = shift[0] * 2;
  const sy = -shift[1] * 2;
  const tx = -dot(right, eye);
  const ty = -dot(top, eye);
  const tz = dot(forward, eye);
  // Projection times view, by columns. The shift is added after the divide.
  const matrix = new Float32Array(16);
  for (let k = 0; k < 3; k += 1) {
    matrix[k * 4] = fx * right[k] + sx * forward[k];
    matrix[k * 4 + 1] = fy * top[k] + sy * forward[k];
    matrix[k * 4 + 2] = -a * forward[k];
    matrix[k * 4 + 3] = forward[k];
  }
  matrix[12] = fx * tx - sx * tz;
  matrix[13] = fy * ty - sy * tz;
  matrix[14] = a * tz + b;
  matrix[15] = -tz;
  return { eye, forward, right, top, matrix, width, height, fx, fy, sx, sy, altitude: height0 };
}

// Where a point lands on the picture, in pixels from the top left. `w` is how far in
// front of the camera it is.
export function project(view, [x, y, z]) {
  const m = view.matrix;
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  return {
    x: (((m[0] * x + m[4] * y + m[8] * z + m[12]) / w) * 0.5 + 0.5) * view.width,
    y: (0.5 - ((m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * 0.5) * view.height,
    w
  };
}

// The direction out of the camera through a pixel.
export function rayAt(view, x, y) {
  const nx = ((x / view.width) * 2 - 1 - view.sx) / view.fx;
  const ny = (1 - (y / view.height) * 2 - view.sy) / view.fy;
  return unit(add(add(view.forward, view.right, nx), view.top, ny));
}

// The point of the globe under a pixel, or null over empty space.
export function groundAt(view, x, y) {
  const ray = rayAt(view, x, y);
  const along = -dot(view.eye, ray);
  const gap = 1 - (dot(view.eye, view.eye) - along * along);
  if (gap < 0 || along < 0) return null;
  return add(view.eye, ray, along - Math.sqrt(gap));
}

// Whether the globe is in the way of a point.
export function isHidden(view, point) {
  const line = add(point, view.eye, -1);
  const length = Math.hypot(...line);
  const ray = scale(line, 1 / length);
  const along = -dot(view.eye, ray);
  if (along <= 0 || along >= length) return false;
  return dot(view.eye, view.eye) - along * along < 0.9985;
}

// Degrees the globe turns for a drag of one pixel, so that the ground keeps up with
// the pointer.
export function dragScale(cam, height) {
  const perPixel = (2 * HALF_FIELD * cam.range) / height / RAD;
  return Math.min(perPixel, 0.42);
}

export function dragged(cam, dx, dy, height) {
  const k = dragScale(cam, height);
  const c = Math.cos(cam.turn * RAD);
  const s = Math.sin(cam.turn * RAD);
  const side = -dx * k;
  const front = dy * k;
  const east = side * c + front * s;
  const north = front * c - side * s;
  return {
    ...cam,
    lat: clamp(cam.lat + north, -88, 88),
    lon: wrapLon(cam.lon + east / Math.max(0.3, Math.cos(cam.lat * RAD)))
  };
}

// A new range with the point under the pointer staying roughly where it is.
export function zoomed(cam, range, towards = null) {
  const next = clamp(range, NEAREST, FARTHEST);
  const moved = 1 - next / cam.range;
  if (!towards || cam.lean > 5 || next > 4) return { ...cam, range: next };
  const k = clamp(moved, -0.5, 1);
  return {
    ...cam,
    range: next,
    lat: clamp(cam.lat + (towards.lat - cam.lat) * k, -88, 88),
    lon: wrapLon(cam.lon + wrapLon(towards.lon - cam.lon) * k)
  };
}

// The camera part of the way along a flight. It follows the shortest way over the
// ground and backs away in the middle of a long one.
export function flight(from, to) {
  const a = onGlobe(from.lat, from.lon);
  const b = onGlobe(to.lat, to.lon);
  const angle = Math.acos(clamp(dot(a, b), -1, 1));
  const turn = wrapLon(to.turn - from.turn);
  const lift = Math.max(0, angle * 0.9 - Math.max(from.range, to.range) * 0.35);
  return {
    ms: clamp(700 + angle * 620 + Math.abs(Math.log(to.range / from.range)) * 340, 800, 2600),
    at(t) {
      const k = smooth(clamp(t, 0, 1));
      const s = Math.sin(angle);
      const p = s < 1e-4 ? { lat: mix(from.lat, to.lat, k), lon: from.lon + wrapLon(to.lon - from.lon) * k }
        : placeOf(add(scale(a, Math.sin((1 - k) * angle) / s), b, Math.sin(k * angle) / s));
      return {
        lat: p.lat,
        lon: wrapLon(p.lon),
        lift: mix(from.lift, to.lift, k),
        range: Math.exp(mix(Math.log(from.range), Math.log(to.range), k)) + lift * Math.sin(Math.PI * k) ** 2,
        lean: mix(from.lean, to.lean, k),
        turn: from.turn + turn * k
      };
    }
  };
}
