// Draws the globe: the Earth by day and night, the air around it, the stars, every
// satellite, and the lines and marks on top. Plain WebGL 2, no library.
//
// The axes turn with the Earth: x goes through 0°N 0°E and z through the North Pole.
// Satellites are worked out on the graphics card, from the shape of each orbit, so
// 17,000 of them move smoothly at any speed.

import { meanOrbit, EARTH_RADIUS } from "./orbit.js";

const GROUP_SLOTS = 12;
// How often the orbits are worked out again from the published numbers.
const REBASE_SECONDS = 3600;

// ---- Shaders ----------------------------------------------------------------------

const HEAD = "#version 300 es\nprecision highp float;\n";

const EARTH_VERTEX = `${HEAD}
layout(location=0) in vec2 aUv;
uniform mat4 uMatrix;
out vec2 vUv;
out vec3 vAt;
void main() {
  float lon = (aUv.x - 0.5) * 6.28318530718;
  float lat = (0.5 - aUv.y) * 3.14159265359;
  vAt = vec3(cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat));
  vUv = aUv;
  gl_Position = uMatrix * vec4(vAt, 1.0);
}`;

const EARTH_FRAGMENT = `${HEAD}
in vec2 vUv;
in vec3 vAt;
uniform sampler2D uDay;
uniform sampler2D uLights;
uniform sampler2D uClouds;
uniform sampler2D uClearSky;
uniform vec3 uSun;
uniform vec3 uEye;
uniform float uReady;
uniform float uCloudy;
uniform float uDayOnly;
out vec4 color;

vec3 tone(vec3 c) {
  c = c * (1.0 + c * 0.16) / (1.0 + c * 0.42);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}

// How much cloud there is: what is colder than the ground around it. See js/clouds.js.
float cloudAt(vec2 uv) {
  float cold = -log(1.02 - texture(uClouds, uv).r);
  float clear = texture(uClearSky, uv).r * 4.0;
  return smoothstep(max(0.9, clear + 0.15), max(2.3, clear + 1.1), cold);
}

void main() {
  vec3 n = normalize(vAt);
  vec3 toEye = normalize(uEye - n);
  float facing = max(dot(n, toEye), 0.0);
  float sun = mix(dot(n, uSun), 0.55 + 0.45 * facing, uDayOnly);

  vec3 day = texture(uDay, vUv).rgb;
  float lights = max(0.0, texture(uLights, vUv).r - 0.04) * 1.04;

  // Water is where blue leads. It is where the Sun glints.
  float water = smoothstep(0.05, 0.3, (day.b - max(day.r, day.g * 0.92)) / (day.b + 0.0012));
  day = mix(day, day * vec3(0.92, 1.0, 1.06) + vec3(0.0, 0.0015, 0.004), water);

  float lit = smoothstep(-0.09, 0.24, sun);
  float full = max(sun, 0.0);
  vec3 sunlight = mix(vec3(1.0, 0.62, 0.4), vec3(1.0, 0.985, 0.95), smoothstep(-0.02, 0.22, sun));
  float level = 0.85 + 1.75 * sqrt(full);
  vec3 base = day * sunlight * lit * level;

  // Clouds, and the shadow each one throws away from the Sun.
  float cloud = 0.0;
  if (uCloudy > 0.0) {
    vec3 east = normalize(vec3(-n.y, n.x, 0.0001));
    vec3 north = cross(n, east);
    vec2 away = vec2(dot(uSun, east) / max(0.2, length(n.xy)), -dot(uSun, north)) * vec2(0.5, 1.0) * 0.0016;
    cloud = cloudAt(vUv);
    float shade = cloudAt(vUv + away);
    // The satellites that make the map sit above the equator and cannot see the poles.
    float seen = (1.0 - smoothstep(0.82, 0.91, abs(n.z))) * uCloudy;
    cloud *= seen;
    shade *= seen;
    base *= 1.0 - 0.5 * shade * (1.0 - cloud);
  }

  vec3 halfway = normalize(uSun + toEye);
  float glint = max(dot(n, halfway), 0.0);
  float shine = (pow(glint, 180.0) * 0.34 + pow(glint, 22.0) * 0.06) * water * full * (1.0 - cloud) * (1.0 - uDayOnly);
  base += vec3(1.0, 0.93, 0.8) * shine;

  float night = 1.0 - smoothstep(-0.16, 0.05, sun);
  vec3 dark = (day * vec3(0.5, 0.64, 1.0) * 0.17 + vec3(0.0006, 0.0012, 0.0032)) * night;
  float close = mix(0.5, 1.0, smoothstep(0.4, 2.2, length(uEye - n)));
  // The picture shows a city as one flat patch. A blurred copy of it tells the middle from
  // the edge, so that a city glows from the inside.
  float glow = texture(uLights, vUv, 3.0).r;
  float afar = smoothstep(1.2, 2.8, length(uEye - n));
  float heart = lights * smoothstep(0.1, 0.95, glow);
  vec3 city = close * (vec3(1.0, 0.56, 0.2) * lights * mix(0.3 + 0.55 * glow, 1.0, afar) + vec3(1.0, 0.84, 0.58) * (heart * heart * 1.15 + afar * 0.5 * pow(lights, 3.0)) + vec3(1.0, 0.5, 0.18) * glow * 0.07) * night * (1.0 - cloud * 0.45);
  base += dark + city * 0.95;
  base = mix(base, (vec3(0.86, 0.89, 0.93) * sunlight * lit * (0.22 + 1.0 * full)) + vec3(0.008, 0.011, 0.02) * night, cloud * mix(0.92, 0.3, night));

  // The air in front of the ground, thicker towards the edge.
  float haze = pow(1.0 - facing, 4.0);
  float airlight = smoothstep(-0.16, 0.3, sun);
  vec3 air = mix(vec3(0.62, 0.27, 0.16), vec3(0.17, 0.44, 1.0), smoothstep(-0.1, 0.16, sun));
  base = mix(base, air * 0.95, clamp(haze * 0.8 + 0.012, 0.0, 1.0) * airlight);

  color = vec4(tone(base) * uReady, 1.0);
}`;

// The glow around the edge, from how close each line of sight passes to the ground.
const AIR_VERTEX = `${HEAD}
layout(location=0) in vec2 aUv;
uniform mat4 uMatrix;
out vec3 vAt;
void main() {
  float lon = (aUv.x - 0.5) * 6.28318530718;
  float lat = (0.5 - aUv.y) * 3.14159265359;
  vAt = vec3(cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat)) * 1.16;
  gl_Position = uMatrix * vec4(vAt, 1.0);
}`;

const AIR_FRAGMENT = `${HEAD}
in vec3 vAt;
uniform vec3 uSun;
uniform vec3 uEye;
uniform float uReady;
uniform float uDayOnly;
out vec4 color;
void main() {
  vec3 ray = normalize(vAt - uEye);
  vec3 near = uEye - ray * dot(uEye, ray);
  float miss = length(near);
  float height = max(miss - 1.0, 0.0);
  vec3 n = near / miss;
  float sun = mix(dot(n, uSun), 0.7, uDayOnly);
  float thin = exp(-height * 62.0) * 0.92 + exp(-height * 18.0) * 0.15;
  thin *= 1.0 - smoothstep(0.11, 0.155, height);
  float lit = smoothstep(-0.32, 0.3, sun);
  float ahead = pow(max(dot(ray, uSun), 0.0), 6.0) * (1.0 - uDayOnly);
  vec3 air = mix(vec3(1.0, 0.42, 0.16), vec3(0.24, 0.53, 1.0), smoothstep(-0.16, 0.16, sun));
  vec3 c = air * thin * (lit + ahead * 0.38) * 1.05;
  color = vec4(pow(c, vec3(1.0 / 1.5)) * uReady, 0.0);
}`;

const STAR_VERTEX = `${HEAD}
layout(location=0) in vec4 aStar;
uniform mat4 uMatrix;
uniform vec3 uEye;
uniform float uAngle;
uniform float uDpr;
out vec4 vColor;
void main() {
  float ra = aStar.x - uAngle;
  vec3 at = vec3(cos(aStar.y) * cos(ra), cos(aStar.y) * sin(ra), sin(aStar.y));
  gl_Position = uMatrix * vec4(uEye + at * 20.0, 1.0);
  float bright = clamp(1.3 - aStar.z * 0.16, 0.3, 1.25);
  gl_PointSize = (1.5 + max(0.0, 4.2 - aStar.z) * 0.46) * uDpr;
  float warm = clamp(aStar.w, -0.3, 1.7);
  vec3 tint = warm < 0.4 ? mix(vec3(0.72, 0.82, 1.0), vec3(1.0), (warm + 0.3) / 0.7) : mix(vec3(1.0), vec3(1.0, 0.76, 0.5), (warm - 0.4) / 1.3);
  vColor = vec4(tint * bright * 0.82, 1.0);
}`;

const STAR_FRAGMENT = `${HEAD}
in vec4 vColor;
uniform float uReady;
out vec4 color;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  color = vec4(vColor.rgb * (1.0 - smoothstep(0.35, 1.0, d)) * uReady, 0.0);
}`;

const SATELLITE_VERTEX = `${HEAD}
layout(location=0) in vec4 aShape;   // size in globe radii, eccentricity, tilt, group
layout(location=1) in vec4 aPlace;   // node, perigee, anomaly, radians a second
layout(location=2) in vec2 aDrift;   // node and perigee, radians a second
uniform mat4 uMatrix;
uniform float uSeconds;
uniform float uAngle;
uniform float uDpr;
uniform float uZoom;
uniform float uGrow;
uniform vec4 uGroups[${GROUP_SLOTS}];
uniform float uShow[${GROUP_SLOTS}];
uniform int uSkip;
out vec3 vColor;
out float vAlpha;
out float vSize;
void main() {
  int group = int(aShape.w);
  float show = uShow[group] * uGrow;
  float e = aShape.y;
  float m = mod(aPlace.z + aPlace.w * uSeconds, 6.28318530718);
  float E = m + e * sin(m) * (1.0 + e * cos(m));
  for (int k = 0; k < 5; k++) E -= (E - e * sin(E) - m) / (1.0 - e * cos(E));
  float x = aShape.x * (cos(E) - e);
  float y = aShape.x * sqrt(1.0 - e * e) * sin(E);
  float w = aPlace.y + aDrift.y * uSeconds;
  float node = aPlace.x + aDrift.x * uSeconds - uAngle;
  float u = x * cos(w) - y * sin(w);
  float v = x * sin(w) + y * cos(w);
  vec3 at = vec3(cos(node) * u - sin(node) * cos(aShape.z) * v, sin(node) * u + cos(node) * cos(aShape.z) * v, sin(aShape.z) * v);
  gl_Position = uMatrix * vec4(at, 1.0);
  float size = uGroups[group].w * uZoom * clamp(pow(3.2 / gl_Position.w, 0.35), 0.75, 1.7);
  vSize = size * uDpr + 1.5;
  vColor = uGroups[group].rgb;
  vAlpha = show;
  gl_PointSize = vSize;
  if (show < 0.01 || gl_VertexID == uSkip) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const SATELLITE_FRAGMENT = `${HEAD}
in vec3 vColor;
in float vAlpha;
in float vSize;
out vec4 color;
void main() {
  float d = length(gl_PointCoord - 0.5) * vSize;
  float r = vSize * 0.5 - 0.75;
  float inside = 1.0 - smoothstep(r - 0.75, r + 0.75, d);
  vec3 c = mix(vColor, vec3(1.0), 0.25 * (1.0 - smoothstep(0.0, r, d)));
  color = vec4(c, 1.0) * inside * vAlpha;
}`;

// A line with a width, drawn as one thin rectangle for each step of it.
const LINE_VERTEX = `${HEAD}
layout(location=0) in vec4 aFrom;
layout(location=1) in vec4 aTo;
uniform mat4 uMatrix;
uniform vec2 uSize;
uniform float uWidth;
out float vAcross;
out float vFade;
void main() {
  float end = float(gl_VertexID & 1);
  float side = float(gl_VertexID >> 1) * 2.0 - 1.0;
  vec4 a = uMatrix * vec4(aFrom.xyz, 1.0);
  vec4 b = uMatrix * vec4(aTo.xyz, 1.0);
  float near = 0.002;
  if (a.w < near && b.w < near || aTo.w < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if (a.w < near) a = mix(a, b, (near - a.w) / (b.w - a.w));
  if (b.w < near) b = mix(b, a, (near - b.w) / (a.w - b.w));
  vec2 along = (b.xy / b.w - a.xy / a.w) * uSize;
  along = length(along) > 0.0001 ? normalize(along) : vec2(1.0, 0.0);
  vec4 at = mix(a, b, end);
  float reach = uWidth * 0.5 + 1.0;
  at.xy += (vec2(-along.y, along.x) * side + along * (end * 2.0 - 1.0) * 0.25) * reach * 2.0 / uSize * at.w;
  gl_Position = at;
  vAcross = side * reach;
  vFade = mix(abs(aFrom.w), aTo.w, end);
}`;

const LINE_FRAGMENT = `${HEAD}
in float vAcross;
in float vFade;
uniform vec4 uColor;
uniform float uWidth;
out vec4 color;
void main() {
  float edge = 1.0 - smoothstep(uWidth * 0.5 - 0.5, uWidth * 0.5 + 0.9, abs(vAcross));
  color = vec4(uColor.rgb, 1.0) * uColor.a * vFade * edge;
}`;

// Soft round lights: the Sun, a rocket's flame, the satellite that is picked.
const GLOW_VERTEX = `${HEAD}
uniform mat4 uMatrix;
uniform vec3 uAt;
uniform float uPixels;
void main() {
  gl_Position = uMatrix * vec4(uAt, 1.0);
  gl_PointSize = uPixels;
}`;

const GLOW_FRAGMENT = `${HEAD}
uniform vec4 uColor;
uniform float uCore;
out vec4 color;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float halo = pow(max(1.0 - d, 0.0), 2.6);
  float core = 1.0 - smoothstep(uCore * 0.8, uCore * 1.05 + 0.02, d);
  vec3 c = uColor.rgb * halo * 0.75 + mix(uColor.rgb, vec3(1.0), 0.75) * core;
  color = vec4(c * uColor.a, core * uColor.a);
}`;

// ---- Helpers --------------------------------------------------------------------

const hex = (color) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);

function sphere(columns, rows) {
  const points = new Float32Array((columns + 1) * (rows + 1) * 2);
  let k = 0;
  for (let y = 0; y <= rows; y += 1) {
    for (let x = 0; x <= columns; x += 1) {
      points[k++] = x / columns;
      points[k++] = y / rows;
    }
  }
  const faces = new Uint16Array(columns * rows * 6);
  k = 0;
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      const a = y * (columns + 1) + x;
      const b = a + columns + 1;
      faces.set([a, b, a + 1, a + 1, b, b + 1], k);
      k += 6;
    }
  }
  return { points, faces };
}

// ---- The globe --------------------------------------------------------------------

// Returns null where WebGL 2 is missing.
export function createGlobe(canvas) {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, depth: true, powerPreference: "high-performance" });
  if (!gl) return null;

  const program = (vertex, fragment) => {
    const p = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(p, shader);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const notes = gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)).join("\n");
      throw new Error(`Globe program failed: ${gl.getProgramInfoLog(p)} ${notes}`);
    }
    const at = {};
    const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i += 1) {
      const name = gl.getActiveUniform(p, i).name.replace("[0]", "");
      at[name] = gl.getUniformLocation(p, name);
    }
    return { p, at };
  };

  const programs = {
    earth: program(EARTH_VERTEX, EARTH_FRAGMENT),
    air: program(AIR_VERTEX, AIR_FRAGMENT),
    star: program(STAR_VERTEX, STAR_FRAGMENT),
    satellite: program(SATELLITE_VERTEX, SATELLITE_FRAGMENT),
    line: program(LINE_VERTEX, LINE_FRAGMENT),
    glow: program(GLOW_VERTEX, GLOW_FRAGMENT)
  };

  const fill = (target, data, usage = gl.STATIC_DRAW) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(target, buffer);
    gl.bufferData(target, data, usage);
    return buffer;
  };
  const attribute = (slot, size, stride = 0, offset = 0) => {
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, size, gl.FLOAT, false, stride, offset);
  };

  const ball = sphere(256, 128);
  const ballArray = gl.createVertexArray();
  gl.bindVertexArray(ballArray);
  fill(gl.ARRAY_BUFFER, ball.points);
  attribute(0, 2);
  fill(gl.ELEMENT_ARRAY_BUFFER, ball.faces);
  gl.bindVertexArray(null);
  const emptyArray = gl.createVertexArray();

  const anisotropy = gl.getExtension("EXT_texture_filter_anisotropic");
  const largest = gl.getParameter(gl.MAX_TEXTURE_SIZE);

  // One dark pixel until the picture is in.
  const blank = () => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    return texture;
  };
  const textures = { day: blank(), lights: blank(), clouds: blank(), clearSky: blank() };

  // One byte for each point of a small grid.
  function setGrid(name, bytes, width, height) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.deleteTexture(textures[name]);
    textures[name] = texture;
  }

  function setTexture(name, image) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (name === "day") gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (anisotropy) {
      const most = gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
      gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, most));
    }
    gl.deleteTexture(textures[name]);
    textures[name] = texture;
  }

  // ---- Stars

  let starArray = null;
  let starCount = 0;
  function setStars(file) {
    const data = new Float32Array(file.stars.length);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = (file.stars[i] / 100) * (Math.PI / 180);
      data[i + 1] = (file.stars[i + 1] / 100) * (Math.PI / 180);
      data[i + 2] = file.stars[i + 2] / 100;
      data[i + 3] = file.stars[i + 3] / 100;
    }
    starArray = gl.createVertexArray();
    gl.bindVertexArray(starArray);
    fill(gl.ARRAY_BUFFER, data);
    attribute(0, 4);
    gl.bindVertexArray(null);
    starCount = file.count;
  }

  // ---- Satellites

  const satelliteArray = gl.createVertexArray();
  let satelliteBuffer = null;
  let orbits = [];
  let groups = [];
  let numbers = new Float32Array(0);
  let baseTime = 0;
  const groupColors = new Float32Array(GROUP_SLOTS * 4);

  function setGroupStyles(styles) {
    styles.forEach(({ color, size }, i) => groupColors.set([...hex(color), size], i * 4));
  }

  // `list` is every satellite's orbit, with the number of its group.
  function setSatellites(list) {
    orbits = list.map((s) => s.orbit);
    groups = list.map((s) => s.group);
    numbers = new Float32Array(orbits.length * 10);
    baseTime = 0;
    gl.bindVertexArray(satelliteArray);
    if (satelliteBuffer) gl.deleteBuffer(satelliteBuffer);
    satelliteBuffer = fill(gl.ARRAY_BUFFER, numbers, gl.DYNAMIC_DRAW);
    attribute(0, 4, 40, 0);
    attribute(1, 4, 40, 16);
    attribute(2, 2, 40, 32);
    gl.bindVertexArray(null);
  }

  function rebase(time) {
    for (let i = 0, k = 0; i < orbits.length; i += 1, k += 10) {
      const orbit = orbits[i];
      const m = meanOrbit(orbit, time);
      numbers[k] = m.a;
      numbers[k + 1] = m.e;
      numbers[k + 2] = m.i;
      numbers[k + 3] = groups[i];
      numbers[k + 4] = m.node;
      numbers[k + 5] = m.perigee;
      numbers[k + 6] = m.anomaly;
      numbers[k + 7] = orbit.mdot / 60;
      numbers[k + 8] = orbit.nodedot / 60;
      numbers[k + 9] = orbit.argpdot / 60;
    }
    baseTime = time;
    gl.bindBuffer(gl.ARRAY_BUFFER, satelliteBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, numbers);
  }

  // The satellite closest to a pixel, or -1. The same sums as the graphics card does.
  function satelliteAt({ view, time, angle, show }, x, y, reach) {
    if (!orbits.length || !baseTime) return -1;
    const seconds = (time - baseTime) / 1000;
    const m = view.matrix;
    const { eye } = view;
    const eye2 = eye[0] ** 2 + eye[1] ** 2 + eye[2] ** 2;
    let best = -1;
    let least = reach * reach;
    for (let i = 0, k = 0; i < orbits.length; i += 1, k += 10) {
      if (!(show[numbers[k + 3]] > 0.5)) continue;
      const e = numbers[k + 1];
      const anomaly = (numbers[k + 6] + numbers[k + 7] * seconds) % 6.283185307179586;
      let E = anomaly + e * Math.sin(anomaly);
      for (let n = e < 0.02 ? 1 : 5; n > 0; n -= 1) E -= (E - e * Math.sin(E) - anomaly) / (1 - e * Math.cos(E));
      const a = numbers[k];
      const px = a * (Math.cos(E) - e);
      const py = a * Math.sqrt(1 - e * e) * Math.sin(E);
      const w = numbers[k + 5] + numbers[k + 9] * seconds;
      const node = numbers[k + 4] + numbers[k + 8] * seconds - angle;
      const cw = Math.cos(w);
      const sw = Math.sin(w);
      const u = px * cw - py * sw;
      const v = px * sw + py * cw;
      const ci = Math.cos(numbers[k + 2]) * v;
      const X = Math.cos(node) * u - Math.sin(node) * ci;
      const Y = Math.sin(node) * u + Math.cos(node) * ci;
      const Z = Math.sin(numbers[k + 2]) * v;
      const cw2 = m[3] * X + m[7] * Y + m[11] * Z + m[15];
      if (cw2 <= 0) continue;
      const sx = ((m[0] * X + m[4] * Y + m[8] * Z + m[12]) / cw2 * 0.5 + 0.5) * view.width - x;
      const sy = (0.5 - (m[1] * X + m[5] * Y + m[9] * Z + m[13]) / cw2 * 0.5) * view.height - y;
      const far = sx * sx + sy * sy;
      if (far >= least) continue;
      // Behind the globe?
      const dx = X - eye[0];
      const dy = Y - eye[1];
      const dz = Z - eye[2];
      const length2 = dx * dx + dy * dy + dz * dz;
      const along = -(eye[0] * dx + eye[1] * dy + eye[2] * dz);
      if (along > 0 && along < length2 && eye2 - (along * along) / length2 < 1) continue;
      least = far;
      best = i;
    }
    return best;
  }

  // ---- Lines

  // `points` is a flat list of x, y, z and how strong the line is there. A strength
  // below zero starts a new line.
  function createLine() {
    const array = gl.createVertexArray();
    const buffer = gl.createBuffer();
    let steps = 0;
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    attribute(0, 4, 16, 0);
    attribute(1, 4, 16, 16);
    gl.vertexAttribDivisor(0, 1);
    gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
    return {
      set(points) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, points, gl.DYNAMIC_DRAW);
        steps = Math.max(0, points.length / 4 - 1);
      },
      get steps() { return steps; },
      array
    };
  }

  // ---- A frame

  let dpr = 1;
  function resize(width, height, ratio) {
    dpr = ratio;
    const w = Math.max(1, Math.round(width * ratio));
    const h = Math.max(1, Math.round(height * ratio));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  const use = ({ p, at }, view) => {
    gl.useProgram(p);
    gl.uniformMatrix4fv(at.uMatrix, false, view.matrix);
    return at;
  };
  const bind = (slot, location, texture) => {
    gl.activeTexture(gl.TEXTURE0 + slot);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(location, slot);
  };

  function glow(view, { at, color, size, core = 0.12, strength = 1 }) {
    const u = use(programs.glow, view);
    gl.bindVertexArray(emptyArray);
    gl.uniform3fv(u.uAt, at);
    gl.uniform4f(u.uColor, ...hex(color), strength);
    gl.uniform1f(u.uPixels, size * dpr);
    gl.uniform1f(u.uCore, core);
    gl.drawArrays(gl.POINTS, 0, 1);
  }

  // `scene` is { view, time, angle, sun, show, grow, skip, ready, cloudy, dayOnly,
  // lines, glows, starry }.
  function draw(scene) {
    const { view, sun } = scene;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.016, 0.02, 0.031, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    if (starArray && scene.starry > 0) {
      const u = use(programs.star, view);
      gl.uniform3fv(u.uEye, view.eye);
      gl.uniform1f(u.uAngle, scene.angle);
      gl.uniform1f(u.uDpr, dpr);
      gl.uniform1f(u.uReady, scene.starry);
      gl.bindVertexArray(starArray);
      gl.drawArrays(gl.POINTS, 0, starCount);
    }
    if (!scene.dayOnly) {
      const at = view.eye.map((v, i) => v + sun[i] * 20);
      glow(view, { at, color: "#ffe2b0", size: 260, core: 0.09, strength: 0.95 * scene.ready });
    }

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.bindVertexArray(ballArray);
    let u = use(programs.earth, view);
    bind(0, u.uDay, textures.day);
    bind(1, u.uLights, textures.lights);
    bind(2, u.uClouds, textures.clouds);
    bind(3, u.uClearSky, textures.clearSky);
    gl.uniform3fv(u.uSun, sun);
    gl.uniform3fv(u.uEye, view.eye);
    gl.uniform1f(u.uReady, scene.ready);
    gl.uniform1f(u.uCloudy, scene.cloudy);
    gl.uniform1f(u.uDayOnly, scene.dayOnly);
    gl.drawElements(gl.TRIANGLES, ball.faces.length, gl.UNSIGNED_SHORT, 0);

    gl.depthMask(false);
    gl.cullFace(gl.FRONT);
    u = use(programs.air, view);
    gl.uniform3fv(u.uSun, sun);
    gl.uniform3fv(u.uEye, view.eye);
    gl.uniform1f(u.uReady, scene.ready);
    gl.uniform1f(u.uDayOnly, scene.dayOnly);
    gl.drawElements(gl.TRIANGLES, ball.faces.length, gl.UNSIGNED_SHORT, 0);
    gl.disable(gl.CULL_FACE);

    u = use(programs.line, view);
    gl.uniform2f(u.uSize, canvas.width, canvas.height);
    for (const { line, color, width, strength } of scene.lines) {
      if (!line.steps || strength <= 0.005) continue;
      gl.uniform4f(u.uColor, ...hex(color), strength);
      gl.uniform1f(u.uWidth, width * dpr);
      gl.bindVertexArray(line.array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, line.steps);
    }

    if (orbits.length && scene.grow > 0) {
      if (!baseTime || Math.abs(scene.time - baseTime) > REBASE_SECONDS * 1000) rebase(scene.time);
      u = use(programs.satellite, view);
      gl.uniform1f(u.uSeconds, (scene.time - baseTime) / 1000);
      gl.uniform1f(u.uAngle, scene.angle);
      gl.uniform1f(u.uDpr, dpr);
      gl.uniform1f(u.uZoom, scene.dotSize);
      gl.uniform1f(u.uGrow, scene.grow);
      gl.uniform4fv(u.uGroups, groupColors);
      gl.uniform1fv(u.uShow, scene.show);
      gl.uniform1i(u.uSkip, scene.skip);
      gl.bindVertexArray(satelliteArray);
      gl.drawArrays(gl.POINTS, 0, orbits.length);
    }
    for (const light of scene.glows) glow(view, light);
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }

  return { draw, resize, setTexture, setGrid, setStars, setGroupStyles, setSatellites, satelliteAt, createLine, largest, context: gl };
}

// Borders as published: whole numbers, each line as steps from its first point.
export function unpackBorders({ unit, lines }, radius = 1.0012) {
  const out = [];
  const rad = Math.PI / 180 / unit;
  for (let k = 0; k < lines.length;) {
    const count = lines[k++];
    let x = 0;
    let y = 0;
    for (let i = 0; i < count; i += 1) {
      x += lines[k++];
      y += lines[k++];
      const c = Math.cos(y * rad) * radius;
      out.push(c * Math.cos(x * rad), c * Math.sin(x * rad), Math.sin(y * rad) * radius, i ? 1 : -1);
    }
  }
  return new Float32Array(out);
}

export const toRadii = ({ x, y, z }) => [x / EARTH_RADIUS, y / EARTH_RADIUS, z / EARTH_RADIUS];
