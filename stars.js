// Where a star is in the sky and how to turn to it, by the same rules as the app.
"use strict";

const RAD = Math.PI / 180;
const DIRECTIONS = ["Bắc", "Đông Bắc", "Đông", "Đông Nam", "Nam", "Tây Nam", "Tây", "Tây Bắc"];

const wrap = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;

/** Azimuth (from north over east) and altitude in degrees, without the bending of light by the air. */
function altAz(ra, dec, date, lat, lon) {
  const days = date / 86400000 - 10957.5;
  const century = days / 36525;
  // The axis of the earth turns slowly: from the year 2000 to today.
  const [zeta, z, theta] = [0.6406161, 0.6406161, 0.556753].map((v) => v * century * RAD);
  const a = ra * RAD + zeta;
  const d = dec * RAD;
  const x = Math.cos(theta) * Math.cos(d) * Math.cos(a) - Math.sin(theta) * Math.sin(d);
  const y = Math.cos(d) * Math.sin(a);
  const up = Math.sin(theta) * Math.cos(d) * Math.cos(a) + Math.cos(theta) * Math.sin(d);
  const sidereal = (280.46061837 + 360.98564736629 * days + lon) * RAD;
  const hour = sidereal - Math.atan2(y, x) - z;
  const flat = Math.hypot(x, y);
  const [s, c] = [Math.sin(lat * RAD), Math.cos(lat * RAD)];
  const north = up * c - flat * Math.cos(hour) * s;
  const east = -flat * Math.sin(hour);
  const high = up * s + flat * Math.cos(hour) * c;
  return { az: (Math.atan2(east, north) / RAD + 360) % 360, alt: Math.atan2(high, Math.hypot(east, north)) / RAD };
}

/** To the right, upwards and to the front, for somebody who looks at `view`. */
function relative(view, to) {
  const turn = (to.az - view.az) * RAD;
  const [s, c] = [Math.sin(view.alt * RAD), Math.cos(view.alt * RAD)];
  const [high, flat] = [Math.sin(to.alt * RAD), Math.cos(to.alt * RAD)];
  return [flat * Math.sin(turn), high * c - flat * s * Math.cos(turn), high * s + flat * c * Math.cos(turn)];
}

/** The sentence of the app. */
function guide(view, to) {
  const [x, y, z] = relative(view, to);
  const away = Math.atan2(Math.hypot(x, y), z) / RAD;
  if (away < 4) return "Ngay trước mặt bạn";
  const turn = wrap(to.az - view.az);
  // Near the zenith a small movement is a large turn, there only the arrow helps.
  if (Math.abs(view.alt) > 70 || (Math.abs(turn) > 90 && away < 75)) return `Đi theo mũi tên, còn ${Math.round(away)}°`;
  const tilt = to.alt - view.alt;
  const parts = [];
  if (Math.abs(turn) >= 2) parts.push(`quay ${turn > 0 ? "phải" : "trái"} ${Math.round(Math.abs(turn))}°`);
  if (Math.abs(tilt) >= 2) parts.push(`${tilt > 0 ? "ngẩng lên" : "cúi xuống"} ${Math.round(Math.abs(tilt))}°`);
  const text = parts.join(", ") || `còn ${Math.round(away)}°`;
  return text[0].toUpperCase() + text.slice(1);
}

const directionOf = (az) => DIRECTIONS[Math.round(az / 45) % 8];

if (typeof module !== "undefined") module.exports = { altAz, guide, relative, directionOf };
