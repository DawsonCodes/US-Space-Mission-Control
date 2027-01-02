// Where a satellite is at a given moment, worked out from its published orbit.
//
// This is SGP4, the model those orbits are made for. Everything circling below about
// 5,900 km uses all of it. Higher orbits leave out the slow pull of the Sun and Moon,
// which moves them a few kilometers between updates and cannot be seen on a globe.
//
// Distances are in kilometers and angles in radians unless a name says otherwise.
// Positions are in the TEME frame, which does not turn with the Earth.

export const EARTH_RADIUS = 6378.135;
export const DAY_MS = 86400000;

const TAU = Math.PI * 2;
const RAD = Math.PI / 180;
const XKE = 60 / Math.sqrt((EARTH_RADIUS * EARTH_RADIUS * EARTH_RADIUS) / 398600.8);
const J2 = 0.001082616;
const J3OJ2 = -0.00000253881 / J2;
const J4 = -0.00000165597;
const VKMPERSEC = (EARTH_RADIUS * XKE) / 60;

const wrap = (angle) => {
  const a = angle % TAU;
  return a < 0 ? a + TAU : a;
};

// ---- Setting up --------------------------------------------------------------

// `el` is { epoch in ms, inclination, node, perigee and anomaly in degrees,
// eccentricity, motion in turns a day, drag }.
export function createOrbit(el) {
  const inclo = el.inclination * RAD;
  const nodeo = el.node * RAD;
  const argpo = el.perigee * RAD;
  const mo = el.anomaly * RAD;
  const ecco = Math.min(0.999, Math.max(1e-7, el.eccentricity));
  const bstar = el.drag || 0;
  const kozai = (el.motion * TAU) / 1440;

  const cosio = Math.cos(inclo);
  const sinio = Math.sin(inclo);
  const cosio2 = cosio * cosio;
  const eccsq = ecco * ecco;
  const omeosq = 1 - eccsq;
  const rteosq = Math.sqrt(omeosq);

  // The published mean motion is not quite the one the model needs.
  const ak = (XKE / kozai) ** (2 / 3);
  const d1 = (0.75 * J2 * (3 * cosio2 - 1)) / (rteosq * omeosq);
  let del = d1 / (ak * ak);
  const adel = ak * (1 - del * del - del * (1 / 3 + (134 * del * del) / 81));
  del = d1 / (adel * adel);
  const no = kozai / (1 + del);

  const ao = (XKE / no) ** (2 / 3);
  const po = ao * omeosq;
  const con42 = 1 - 5 * cosio2;
  const con41 = -con42 - 2 * cosio2;
  const posq = po * po;
  const rp = ao * (1 - ecco);

  const deep = TAU / no >= 225;
  const simple = rp < 220 / EARTH_RADIUS + 1;

  let s = 78 / EARTH_RADIUS + 1;
  let qzms24 = ((120 - 78) / EARTH_RADIUS) ** 4;
  const perigeeKm = (rp - 1) * EARTH_RADIUS;
  if (perigeeKm < 156) {
    const low = perigeeKm < 98 ? 20 : perigeeKm - 78;
    qzms24 = ((120 - low) / EARTH_RADIUS) ** 4;
    s = low / EARTH_RADIUS + 1;
  }
  const pinvsq = 1 / posq;
  const tsi = 1 / (ao - s);
  const eta = ao * ecco * tsi;
  const etasq = eta * eta;
  const eeta = ecco * eta;
  const psisq = Math.abs(1 - etasq);
  const coef = qzms24 * tsi ** 4;
  const coef1 = coef / psisq ** 3.5;
  const cc2 =
    coef1 * no *
    (ao * (1 + 1.5 * etasq + eeta * (4 + etasq)) + ((0.375 * J2 * tsi) / psisq) * con41 * (8 + 3 * etasq * (8 + etasq)));
  const cc1 = bstar * cc2;
  const cc3 = ecco > 1e-4 ? (-2 * coef * tsi * J3OJ2 * no * sinio) / ecco : 0;
  const x1mth2 = 1 - cosio2;
  const cc4 =
    2 * no * coef1 * ao * omeosq *
    (eta * (2 + 0.5 * etasq) + ecco * (0.5 + 2 * etasq) -
      ((J2 * tsi) / (ao * psisq)) *
        (-3 * con41 * (1 - 2 * eeta + etasq * (1.5 - 0.5 * eeta)) +
          0.75 * x1mth2 * (2 * etasq - eeta * (1 + etasq)) * Math.cos(2 * argpo)));
  const cc5 = 2 * coef1 * ao * omeosq * (1 + 2.75 * (etasq + eeta) + eeta * etasq);

  const cosio4 = cosio2 * cosio2;
  const temp1 = 1.5 * J2 * pinvsq * no;
  const temp2 = 0.5 * temp1 * J2 * pinvsq;
  const temp3 = -0.46875 * J4 * pinvsq * pinvsq * no;
  const mdot = no + 0.5 * temp1 * rteosq * con41 + 0.0625 * temp2 * rteosq * (13 - 78 * cosio2 + 137 * cosio4);
  const argpdot =
    -0.5 * temp1 * con42 + 0.0625 * temp2 * (7 - 114 * cosio2 + 395 * cosio4) + temp3 * (3 - 36 * cosio2 + 49 * cosio4);
  const xhdot1 = -temp1 * cosio;
  const nodedot = xhdot1 + (0.5 * temp2 * (4 - 19 * cosio2) + 2 * temp3 * (3 - 7 * cosio2)) * cosio;

  const orbit = {
    epoch: el.epoch, inclo, nodeo, argpo, mo, ecco, bstar, no, deep, simple,
    cosio, sinio, con41, x1mth2, x7thm1: 7 * cosio2 - 1, eta, cc1, cc4, cc5, mdot, argpdot, nodedot,
    omgcof: bstar * cc3 * Math.cos(argpo),
    xmcof: ecco > 1e-4 ? ((-2 / 3) * coef * bstar) / eeta : 0,
    nodecf: 3.5 * omeosq * xhdot1 * cc1,
    t2cof: 1.5 * cc1,
    xlcof: (-0.25 * J3OJ2 * sinio * (3 + 5 * cosio)) / (Math.abs(cosio + 1) > 1.5e-12 ? 1 + cosio : 1.5e-12),
    aycof: -0.5 * J3OJ2 * sinio,
    delmo: (1 + eta * Math.cos(mo)) ** 3,
    sinmao: Math.sin(mo)
  };
  if (!simple && !deep) {
    const c1sq = cc1 * cc1;
    orbit.d2 = 4 * ao * tsi * c1sq;
    const t = (orbit.d2 * tsi * cc1) / 3;
    orbit.d3 = (17 * ao + s) * t;
    orbit.d4 = 0.5 * t * ao * tsi * (221 * ao + 31 * s) * cc1;
    orbit.t3cof = orbit.d2 + 2 * c1sq;
    orbit.t4cof = 0.25 * (3 * orbit.d3 + cc1 * (12 * orbit.d2 + 10 * c1sq));
    orbit.t5cof = 0.2 * (3 * orbit.d4 + 12 * cc1 * orbit.d3 + 6 * orbit.d2 * orbit.d2 + 15 * c1sq * (2 * orbit.d2 + c1sq));
  }
  return orbit;
}

// ---- Moving along ------------------------------------------------------------

// The slowly changing shape of the orbit at a moment: everything but the small
// wobbles within each turn. The globe draws thousands of satellites from this.
export function meanOrbit(orbit, time) {
  const t = (time - orbit.epoch) / 60000;
  const t2 = t * t;
  const xmdf = orbit.mo + orbit.mdot * t;
  const argpdf = orbit.argpo + orbit.argpdot * t;
  let argpm = argpdf;
  let mm = xmdf;
  const nodem = orbit.nodeo + orbit.nodedot * t + orbit.nodecf * t2;
  let tempa = 1 - orbit.cc1 * t;
  let tempe = orbit.bstar * orbit.cc4 * t;
  let templ = orbit.t2cof * t2;
  if (orbit.d2 !== undefined) {
    const delm = orbit.xmcof * ((1 + orbit.eta * Math.cos(xmdf)) ** 3 - orbit.delmo);
    const shift = orbit.omgcof * t + delm;
    mm = xmdf + shift;
    argpm = argpdf - shift;
    const t3 = t2 * t;
    const t4 = t3 * t;
    tempa -= orbit.d2 * t2 + orbit.d3 * t3 + orbit.d4 * t4;
    tempe += orbit.bstar * orbit.cc5 * (Math.sin(mm) - orbit.sinmao);
    templ += orbit.t3cof * t3 + t4 * (orbit.t4cof + t * orbit.t5cof);
  }
  const am = (XKE / orbit.no) ** (2 / 3) * tempa * tempa;
  const em = Math.min(0.999, Math.max(1e-6, orbit.ecco - tempe));
  mm += orbit.no * templ;
  return { a: am, e: em, i: orbit.inclo, node: wrap(nodem), perigee: wrap(argpm), anomaly: wrap(mm) };
}

// Position in kilometers and velocity in kilometers a second.
export function positionAt(orbit, time) {
  const { a: am, e: em, node: nodem, perigee: argpm, anomaly: mm } = meanOrbit(orbit, time);
  const nm = XKE / am ** 1.5;

  // Long wobbles, from the Earth being slightly pear shaped.
  const axnl = em * Math.cos(argpm);
  let temp = 1 / (am * (1 - em * em));
  const aynl = em * Math.sin(argpm) + temp * orbit.aycof;
  const xl = mm + argpm + nodem + temp * orbit.xlcof * axnl;

  // Kepler's equation.
  const u = wrap(xl - nodem);
  let eo1 = u;
  let sineo1 = 0;
  let coseo1 = 0;
  for (let k = 0; k < 10; k += 1) {
    sineo1 = Math.sin(eo1);
    coseo1 = Math.cos(eo1);
    let step = (u - aynl * coseo1 + axnl * sineo1 - eo1) / (1 - coseo1 * axnl - sineo1 * aynl);
    if (Math.abs(step) >= 0.95) step = step > 0 ? 0.95 : -0.95;
    eo1 += step;
    if (Math.abs(step) < 1e-12) break;
  }

  // Short wobbles, twice in each turn.
  const ecose = axnl * coseo1 + aynl * sineo1;
  const esine = axnl * sineo1 - aynl * coseo1;
  const el2 = axnl * axnl + aynl * aynl;
  const pl = am * (1 - el2);
  const rl = am * (1 - ecose);
  const rdotl = (Math.sqrt(am) * esine) / rl;
  const rvdotl = Math.sqrt(pl) / rl;
  const betal = Math.sqrt(1 - el2);
  temp = esine / (1 + betal);
  const sinu = (am / rl) * (sineo1 - aynl - axnl * temp);
  const cosu = (am / rl) * (coseo1 - axnl + aynl * temp);
  let su = Math.atan2(sinu, cosu);
  const sin2u = (cosu + cosu) * sinu;
  const cos2u = 1 - 2 * sinu * sinu;
  temp = 1 / pl;
  const temp1 = 0.5 * J2 * temp;
  const temp2 = temp1 * temp;
  const mrt = rl * (1 - 1.5 * temp2 * betal * orbit.con41) + 0.5 * temp1 * orbit.x1mth2 * cos2u;
  su -= 0.25 * temp2 * orbit.x7thm1 * sin2u;
  const xnode = nodem + 1.5 * temp2 * orbit.cosio * sin2u;
  const xinc = orbit.inclo + 1.5 * temp2 * orbit.cosio * orbit.sinio * cos2u;
  const mvt = rdotl - (nm * temp1 * orbit.x1mth2 * sin2u) / XKE;
  const rvdot = rvdotl + (nm * temp1 * (orbit.x1mth2 * cos2u + 1.5 * orbit.con41)) / XKE;

  const sinsu = Math.sin(su);
  const cossu = Math.cos(su);
  const snod = Math.sin(xnode);
  const cnod = Math.cos(xnode);
  const sini = Math.sin(xinc);
  const cosi = Math.cos(xinc);
  const xmx = -snod * cosi;
  const xmy = cnod * cosi;
  const ux = xmx * sinsu + cnod * cossu;
  const uy = xmy * sinsu + snod * cossu;
  const uz = sini * sinsu;
  const r = mrt * EARTH_RADIUS;
  return {
    x: r * ux,
    y: r * uy,
    z: r * uz,
    vx: (mvt * ux + rvdot * (xmx * cossu - cnod * sinsu)) * VKMPERSEC,
    vy: (mvt * uy + rvdot * (xmy * cossu - snod * sinsu)) * VKMPERSEC,
    vz: (mvt * uz + rvdot * sini * cossu) * VKMPERSEC
  };
}

// ---- The turning Earth and the Sun --------------------------------------------

const daysSince2000 = (time) => time / DAY_MS - 10957.5;

// How far the Earth has turned, in radians: the angle from the TEME frame to the map.
export function earthAngle(time) {
  const d = daysSince2000(time);
  const t = d / 36525;
  return wrap((280.46061837 + 360.98564736629 * d + 0.000387933 * t * t - (t * t * t) / 38710000) * RAD);
}

// The same point on axes that turn with the Earth: x through 0°N 0°E, z through the
// North Pole.
export function toEarthFixed({ x, y, z }, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: c * x + s * y, y: c * y - s * x, z };
}

// A unit vector towards the Sun on those turning axes. Good to about 0.01 degrees.
export function sunDirection(time) {
  const d = daysSince2000(time);
  const g = (357.529 + 0.98560028 * d) * RAD;
  const lon = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const tilt = (23.439 - 0.00000036 * d) * RAD;
  return toEarthFixed(
    { x: Math.cos(lon), y: Math.cos(tilt) * Math.sin(lon), z: Math.sin(tilt) * Math.sin(lon) },
    earthAngle(time)
  );
}

// ---- Places on the Earth --------------------------------------------------------

// The Earth is a little wider at the equator, which matters for a height but not
// for drawing: the globe itself is a plain sphere.
const FLATTENING = 1 / 298.26;
const E2 = FLATTENING * (2 - FLATTENING);

// Latitude and longitude in degrees and height in kilometers, from turning axes.
export function toPlace({ x, y, z }) {
  const r = Math.hypot(x, y);
  let lat = Math.atan2(z, r);
  let c = 1;
  for (let k = 0; k < 5; k += 1) {
    const sin = Math.sin(lat);
    c = 1 / Math.sqrt(1 - E2 * sin * sin);
    lat = Math.atan2(z + EARTH_RADIUS * c * E2 * sin, r);
  }
  const height = Math.abs(lat) > 1.4
    ? Math.abs(z) / Math.abs(Math.sin(lat)) - EARTH_RADIUS * c * (1 - E2)
    : r / Math.cos(lat) - EARTH_RADIUS * c;
  return { lat: lat / RAD, lon: Math.atan2(y, x) / RAD, height };
}

// A point on or above the globe, in globe radii.
export function fromPlace(lat, lon, height = 0) {
  const r = 1 + height / EARTH_RADIUS;
  const c = Math.cos(lat * RAD) * r;
  return [c * Math.cos(lon * RAD), c * Math.sin(lon * RAD), Math.sin(lat * RAD) * r];
}

// Minutes for one turn.
export const orbitMinutes = (orbit) => TAU / orbit.no;
