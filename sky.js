// The sky at the top of the page: 119,000 stars over Hanoi, into which one can zoom and fly.
import * as THREE from "./three/three.module.js";
import * as shaders from "./shaders.js";

const LAT = 21.03;
const LON = 105.85;
const ZONE = 7 * 3600000; // Vietnam has no summer time.
const [WIDE, WIDEST, NARROW] = [58, 88, 3]; // degrees from top to bottom; the figures of the East need the widest
const LIGHT_YEARS = 3.26156; // in a parsec
const FLIGHT_MS = 8000;
const FADE_MS = 260;

const $ = (id) => document.getElementById(id);
const hero = $("sky");
const still = matchMedia("(prefers-reduced-motion: reduce)");
const ease = (t) => t * t * t * (t * (6 * t - 15) + 10);
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** In the space of the page x is east, y up and z south. */
const vector = ({ az, alt }) => {
  const flat = Math.cos(alt * RAD);
  return [flat * Math.sin(az * RAD), Math.sin(alt * RAD), -flat * Math.cos(az * RAD)];
};
const angles = ([x, y, z]) => ({ az: (Math.atan2(x, -z) / RAD + 360) % 360, alt: Math.atan2(y, Math.hypot(x, z)) / RAD });
const minus = (a, b) => a.map((v, i) => v - b[i]);
const length = (v) => Math.hypot(...v);

function years(parsecs) {
  const n = parsecs * LIGHT_YEARS;
  const digits = n < 100 ? { maximumFractionDigits: 1 } : { maximumSignificantDigits: 3 };
  return `${n.toLocaleString("vi-VN", digits)} năm ánh sáng`;
}

/** The colour of a star from its colour index, a little stronger than the eye sees it. */
function toneOf(index) {
  const kelvin = 4600 * (1 / (0.92 * index + 1.7) + 1 / (0.92 * index + 0.62));
  const t = clamp(kelvin, 2400, 25000) / 100;
  const red = t <= 66 ? 1 : 1.292936 * (t - 60) ** -0.1332047;
  const green = t <= 66 ? 0.390082 * Math.log(t) - 0.631841 : 1.129891 * (t - 60) ** -0.0755148;
  const blue = t >= 66 ? 1 : 0.543207 * Math.log(t - 10) - 1.19625;
  const c = [red, green, blue].map((v) => clamp(v, 0, 1));
  const grey = (c[0] + c[1] + c[2]) / 3;
  return c.map((v) => clamp(grey + (v - grey) * 1.9, 0, 1) ** 1.35);
}

/** Where a picture lies in the sky, in pieces, as crates/sky-render/src/pictures.rs has it. See scripts/pack-figures.py. */
function spread([x, y, z, left, top, size, ...box], turned) {
  const flat = Math.hypot(x, y);
  const [east, north] = [[-y / flat, x / flat, 0], [(-z * x) / flat, (-z * y) / flat, flat]];
  const sky = (across, down) => {
    const [a, b] = [-(left + (across / 100) * size), -(top + (down / 100) * size)];
    const square = a * a + b * b;
    return turned(...[x, y, z].map((c, i) => (c * (1 - square) + 2 * (east[i] * a + north[i] * b)) / (1 + square)));
  };
  const sheet = new THREE.PlaneGeometry(1, 1, 16, 16);
  const { position, uv } = sheet.attributes;
  for (let i = 0; i < position.count; i++) {
    const [u, v] = [uv.getX(i), 1 - uv.getY(i)];
    position.setXYZ(i, ...sky(box[0] + (box[2] - box[0]) * u, box[1] + (box[3] - box[1]) * v));
  }
  return sheet;
}

async function load(name, how) {
  const answer = await fetch(`data/${name}`);
  if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
  return answer[how]();
}

async function begin() {
  const glass = $("canvas");
  const renderer = new THREE.WebGLRenderer({ canvas: glass, antialias: false, powerPreference: "low-power" });
  renderer.autoClear = false;
  const pen = $("words").getContext("2d");
  const [bytes, names, table, art] = await Promise.all([
    load("stars.bin", "arrayBuffer"), load("names.json", "json"), load("constellations.json", "json"), load("figures.json", "json"),
  ]);

  // At night it is the sky of this moment, by day that of the coming evening.
  const now = Date.now();
  const local = new Date(now + ZONE);
  const hour = local.getUTCHours() + local.getUTCMinutes() / 60;
  const dark = hour >= 18.5 || hour < 5.25;
  const time = dark ? now : Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 21) - ZONE;
  const clock = dark ? `Hà Nội · ${new Date(time + ZONE).toISOString().slice(11, 16)}, ngay lúc này` : "Hà Nội · 21:00 tối nay";

  // From the axes of the catalogue to those of the page.
  const axes = [[0, 0], [90, 0], [0, 90]].map(([ra, dec]) => vector(altAz(ra, dec, time, LAT, LON)));
  const turned = (x, y, z) => [0, 1, 2].map((i) => axes[0][i] * x + axes[1][i] * y + axes[2][i] * z);

  // Unpack. The last one is the sun, which is not in the file.
  const count = bytes.byteLength / 8 + 1;
  const SUN = count - 1;
  const data = new DataView(bytes);
  const [place, dist, mag, tone] = [new Float32Array(count * 3), new Float32Array(count), new Float32Array(count), new Float32Array(count * 3)];
  for (let i = 0; i < SUN; i++) {
    const ra = (data.getUint16(i * 8, true) / 65536) * 2 * Math.PI;
    const dec = (data.getInt16(i * 8 + 2, true) / 32767) * 90 * RAD;
    const far = data.getUint16(i * 8 + 4, true);
    place.set(turned(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)), i * 3);
    dist[i] = far ? 0.1 * 10 ** ((6 * (far - 1)) / 65534) : 0;
    mag[i] = data.getUint8(i * 8 + 6) / 15 - 2;
    tone.set(toneOf(data.getUint8(i * 8 + 7) / 100 - 0.5), i * 3);
  }
  place.set([0, 0, -1], SUN * 3);
  dist[SUN] = 1e-4;
  mag[SUN] = 4.85 - 25;
  tone.set(toneOf(0.656), SUN * 3);

  const at = (i) => [place[i * 3], place[i * 3 + 1], place[i * 3 + 2]].map((v) => v * (dist[i] || 1000));
  const named = names.stars.map(([i, name, vietnamese]) => ({
    i, name, short: vietnamese || name, full: vietnamese ? `${name} · ${vietnamese}` : name, minor: /^[α-ω]/.test(name), at: at(i), far: dist[i], mag: mag[i],
  }));
  const sun = { i: SUN, name: "Sun", short: "Mặt Trời", full: "Mặt Trời", minor: false, at: [0, 0, 0], far: 1e-4, mag: mag[SUN] };

  // The things to draw, from the back to the front.
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(WIDE, 1, 0.1, 100);
  camera.rotation.order = "YXZ";
  const shared = { uRed: { value: 0 }, uCam: { value: new THREE.Vector3() }, uUnknown: { value: 1 }, uEarth: { value: 1 } };
  const add = (Kind, geometry, shader, uniforms, options, order) => {
    const material = new THREE.ShaderMaterial({ ...shader, uniforms: { ...shared, ...uniforms }, depthTest: false, depthWrite: false, transparent: true, ...options });
    const thing = new Kind(geometry, material);
    thing.frustumCulled = false;
    thing.renderOrder = order;
    scene.add(thing);
    return thing;
  };
  const light = { blending: THREE.AdditiveBlending };
  const around = new THREE.SphereGeometry(20, 48, 32);

  const picture = new THREE.WebGLRenderTarget(2048, 1024, { depthBuffer: false, wrapS: THREE.RepeatWrapping });
  {
    const once = new THREE.Scene();
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ ...shaders.galaxy, depthTest: false }));
    sheet.frustumCulled = false;
    once.add(sheet);
    renderer.setRenderTarget(picture);
    renderer.render(once, camera);
    renderer.setRenderTarget(null);
    sheet.geometry.dispose();
    sheet.material.dispose();
  }
  const GALAXY = [[-0.0548755604, -0.8734370902, -0.4838350155], [0.4941094279, -0.44482963, 0.7469822445], [-0.867666149, -0.1980763734, 0.4559837762]];
  const toGalaxy = new THREE.Matrix3().set(...GALAXY.flatMap((row) => turned(...row)));
  const space = add(THREE.Mesh, around, shaders.space, { uGalaxy: { value: picture.texture }, uToGalaxy: { value: toGalaxy }, uMilky: { value: 1 } }, { side: THREE.BackSide, transparent: false }, 0);

  const starShape = new THREE.BufferGeometry();
  starShape.setAttribute("position", new THREE.BufferAttribute(place, 3));
  starShape.setAttribute("dist", new THREE.BufferAttribute(dist, 1));
  starShape.setAttribute("mag", new THREE.BufferAttribute(mag, 1));
  starShape.setAttribute("tone", new THREE.BufferAttribute(tone, 3));
  const dots = add(THREE.Points, starShape, shaders.stars, {
    uLimit: { value: 7 }, uDots: { value: 1 }, uHidden: { value: -1 }, uSun: { value: SUN }, uSunShown: { value: 0 },
  }, light, 2);

  // As in the app: the lines of the main ones are always there, the figure only of the one in the middle.
  const main = new Set(table.filter((row) => row[2]).map(([id]) => id));
  const pairs = (rows) => rows.flatMap((row) => row.slice(1).flatMap((star, k) => [row[k], star]));
  const ends = Object.entries(names.constellations).filter(([id]) => main.has(id)).flatMap(([, rows]) => pairs(rows));
  const lineShape = new THREE.BufferGeometry();
  lineShape.setAttribute("position", new THREE.BufferAttribute(new Float32Array(ends.flatMap((i) => [...place.subarray(i * 3, i * 3 + 3)])), 3));
  lineShape.setAttribute("dist", new THREE.BufferAttribute(new Float32Array(ends.map((i) => dist[i] || 1000)), 1));
  const lines = add(THREE.LineSegments, lineShape, shaders.lines, { uAlpha: { value: 0.3 } }, light, 1);
  const figures = table.map(([id, name, always]) => {
    const rows = names.constellations[id] || [];
    const point = (i) => [...place.subarray(i * 3, i * 3 + 3)];
    const all = [...new Set(rows.flat())].map(point);
    const sum = [0, 1, 2].map((axis) => all.reduce((total, v) => total + v[axis], 0));
    const figure = art.eastern[art.shared[id]];
    const eastern = figure && { key: `asia/${art.shared[id]}`, name: figure.name, lines: pairs(figure.lines).map((v) => turned(...v)) };
    return { greek: { key: `greek/${id}`, name, lines: pairs(rows).map(point) }, eastern, always, all, at: sum.map((v) => v / (length(sum) || 1)) };
  });
  let focus = null; // the constellation in the middle
  let since = -1e9;
  let eastern = false; // whose figures are shown
  const drawn = (f) => (eastern && f.eastern) || f.greek;

  // Each picture comes when one first looks at it, and lies under the stars.
  const loader = new THREE.TextureLoader();
  const pictures = new Map();
  const room = { value: new THREE.Vector4() };
  function pictureOf(key) {
    if (pictures.has(key)) return pictures.get(key);
    const texture = loader.load(`figures/${key}.webp`, () => { mesh.came = performance.now(); ask(); });
    texture.anisotropy = 4;
    texture.premultiplyAlpha = true;
    const mesh = add(THREE.Mesh, spread(art.pictures[key], turned), shaders.picture, { uPicture: { value: texture }, uAlpha: { value: 0 }, uRoom: room }, {
      side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }, 0.5);
    mesh.visible = false;
    // Only the last few stay with the chip.
    const old = pictures.size > 7 && [...pictures].find(([, { visible }]) => !visible);
    if (old) {
      const [name, { geometry, material }] = old;
      scene.remove(old[1]);
      geometry.dispose();
      material.uniforms.uPicture.value.dispose();
      material.dispose();
      pictures.delete(name);
    }
    pictures.set(key, mesh);
    return mesh;
  }

  add(THREE.Mesh, around, shaders.ground, {}, { side: THREE.BackSide }, 4);
  const near = add(THREE.Mesh, new THREE.PlaneGeometry(1, 1), shaders.sun, { uTone: { value: new THREE.Vector3() }, uTime: { value: 0 }, uAlpha: { value: 0 } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }, 3);

  // Where one is and looks.
  const view = { az: 0, alt: 31 };
  let fov = WIDE;
  let cam = [0, 0, 0]; // in parsecs from the sun
  let mode = "earth"; // or "flight", "star"
  let target = null;
  let host = null; // the star one is at or flies to
  let withLines = true;
  let motion = null; // called for each picture until it returns false
  let box, middle, words, panel, tools, choice, colours;

  const direct = (star) => angles(minus(star.at, cam));
  const limit = () => 7.1 + 4.4 * Math.log10(WIDE / fov);
  /** The size of a star that one flies to: like the true one, but thousands of times larger, or it stayed a dot. */
  const radius = (star) => 4e-5 * clamp(10 ** ((4.85 - (star.mag - 5 * Math.log10(star.far / 10))) * 0.1), 0.6, 4);

  // Begins at a constellation that people know and that is well placed now.
  const KNOWN = ["Ori", "Sco", "Leo", "Cyg", "Sgr", "Tau", "UMa", "Gem", "Boo", "Peg", "Cen", "Cas", "Aql", "Vir"];
  const heights = KNOWN.map((id) => angles(figures[table.findIndex((row) => row[0] === id)].at));
  const opening = heights.find(({ alt }) => alt > 28 && alt < 58) || heights.reduce((a, b) => (a.alt > b.alt ? a : b));
  view.az = opening.az;
  view.alt = clamp(opening.alt - 4, 31, 54);

  function measure() {
    const all = hero.getBoundingClientRect();
    const spot = (id) => {
      const r = $(id).getBoundingClientRect();
      return { x: r.left - all.left, y: r.top - all.top, w: r.width, h: r.height };
    };
    const free = spot("view");
    words = spot("intro");
    panel = spot("finder");
    tools = spot("tools");
    choice = spot("art");
    box = { w: all.width, h: all.height, free };
    // Beside the free part a picture is only a shade, so that one can read the words there.
    const ratio = Math.min(devicePixelRatio || 1, 2);
    room.value.set(free.x - 24, box.h - free.y - free.h + 40, free.x + free.w + 84, box.h - free.y - 50).multiplyScalar(ratio);
    middle = { x: free.x + free.w / 2, y: free.y + free.h / 2 + 12 };
    const fine = Math.min(devicePixelRatio || 1, 2);
    renderer.setPixelRatio(fine);
    renderer.setSize(box.w, box.h, false);
    dots.material.uniforms.uDots.value = fine;
    pen.canvas.width = Math.round(box.w * fine);
    pen.canvas.height = Math.round(box.h * fine);
    pen.setTransform(fine, 0, 0, fine, 0, 0);
    camera.aspect = box.w / box.h;
    camera.setViewOffset(box.w, box.h, box.w / 2 - middle.x, box.h / 2 - middle.y, box.w, box.h);
    const style = getComputedStyle(document.documentElement);
    colours = Object.fromEntries(["text", "quiet", "gold", "ground"].map((n) => [n, style.getPropertyValue(`--${n}`).trim()]));
    shared.uRed.value = document.documentElement.hasAttribute("data-red") ? 1 : 0;
    ask();
  }

  let asked = 0;
  let visible = true;
  const ask = () => { if (!asked && visible) asked = requestAnimationFrame(frame); };

  function frame(at) {
    asked = 0;
    if (motion && !motion(at)) motion = null;
    draw(at);
    const fading = [...pictures.values()].some((mesh) => mesh.fading);
    if (motion || fading || (mode === "star" && !still.matches) || at - since < FADE_MS) ask();
  }

  function draw(at) {
    const away = length(cam);
    shared.uCam.value.set(...cam);
    shared.uUnknown.value = 1 - smooth(0.5, 12, away);
    camera.fov = fov;
    camera.rotation.set(view.alt * RAD, -view.az * RAD, 0);
    camera.updateProjectionMatrix();
    dots.material.uniforms.uLimit.value = limit();
    dots.material.uniforms.uSunShown.value = away > 0.02 ? 1 : 0;
    space.material.uniforms.uMilky.value = 0.25 + 0.75 * smooth(6, 40, fov);
    lines.visible = withLines && away < 60;
    lines.material.uniforms.uAlpha.value = 0.36 * (1 - smooth(4, 60, away));

    // The star one is at: a disc as soon as it is larger than its dot.
    let shown = 0;
    if (host && host !== sun) {
      const rel = minus(host.at, cam);
      const far = length(rel);
      const size = (radius(host) / far) * (box.h / 2 / Math.tan((fov / 2) * RAD));
      shown = smooth(1.5, 7, size);
      const scale = (radius(host) / far) * 10 * 8;
      near.position.set(...rel.map((v) => (v / far) * 10));
      near.quaternion.copy(camera.quaternion);
      near.scale.setScalar(scale / 2);
      near.material.uniforms.uTone.value.set(...tone.subarray(host.i * 3, host.i * 3 + 3));
      near.material.uniforms.uTime.value = at / 1000;
      near.material.uniforms.uAlpha.value = shown;
    }
    near.visible = shown > 0;
    dots.material.uniforms.uHidden.value = shown > 0.6 ? host.i : -1;
    choose(at);
    renderer.render(scene, camera);
    write(at);
  }

  /** Where a direction is on the page, or null if it is not in front. */
  function spot(rel) {
    const [x, y, z] = relative(view, angles(rel));
    if (z < 0.08) return null;
    const k = box.h / 2 / Math.tan((fov / 2) * RAD) / z;
    return [middle.x + x * k, middle.y - y * k];
  }

  function label(text, x, y, size, colour, align = "center") {
    pen.save();
    pen.font = `500 ${size}px "Be Vietnam Pro", system-ui, sans-serif`;
    pen.textAlign = align;
    // Dark around it, as it may lie on a picture.
    pen.strokeStyle = "rgba(4, 6, 12, .75)";
    pen.lineWidth = 4;
    pen.lineJoin = "round";
    pen.strokeText(text, x, y);
    pen.fillStyle = colour;
    pen.fillText(text, x, y);
    pen.restore();
  }

  const underWords = (x, y) => [words, panel, tools, choice].some((r) => r.w > 0 && x < r.x + r.w + 8 && x > r.x - 90 && y < r.y + r.h + 14 && y > r.y - 12);
  const magnitude = (star) => {
    const d = length(minus(star.at, cam));
    return star.far ? star.mag + 5 * Math.log10(d / star.far) : length(cam) > 6 ? 99 : star.mag;
  };
  const buried = (rel) => mode === "earth" && angles(rel).alt < 1.5;
  const known = () => (length(cam) > 0.02 ? [...named, sun] : named);

  /** The constellation one looks at. It stays until another one is clearly nearer. */
  function pointed() {
    if (!withLines || mode !== "earth" || fov < 14) return null;
    const front = vector(view);
    const far = (v) => Math.acos(clamp(v[0] * front[0] + v[1] * front[1] + v[2] * front[2], -1, 1)) / RAD;
    let [best, least] = [null, 17];
    for (const f of figures) {
      if (!f.all.length || buried(f.at)) continue;
      const off = 0.5 * far(f.at) + 0.5 * Math.min(...f.all.map(far)) + (f.always ? 0 : 6) - (f === focus ? 2 : 0);
      if (off < least) [best, least] = [f, off];
    }
    return best;
  }

  /** Which picture is there. The one before goes while the new one comes. */
  function choose(at) {
    const next = pointed();
    if (next !== focus) [focus, since] = [next, at];
    const shown = focus && pictureOf(drawn(focus).key);
    const step = still.matches ? 1 : 1 / 16;
    for (const mesh of pictures.values()) {
      const alpha = mesh.material.uniforms.uAlpha;
      const goal = mesh === shown && mesh.came ? 1 : 0;
      alpha.value = clamp(alpha.value + Math.sign(goal - alpha.value) * step, 0, 1);
      mesh.fading = alpha.value !== goal;
      mesh.visible = alpha.value > 0;
    }
  }

  /** Its lines, only above the hills. */
  function paint(f, alpha) {
    const [s, c] = [Math.sin(view.az * RAD), Math.cos(view.az * RAD)];
    const [high, flat] = [Math.sin(view.alt * RAD), Math.cos(view.alt * RAD)];
    const k = box.h / 2 / Math.tan((fov / 2) * RAD);
    const to = ([x, y, z]) => {
      const level = x * s - z * c;
      const ahead = flat * level + high * y;
      return ahead < 0.1 ? null : [middle.x + ((x * c + z * s) * k) / ahead, middle.y - ((flat * y - high * level) * k) / ahead];
    };
    const trace = (points, begins) => points.forEach((v, i) => {
      const p = to(v);
      if (p) pen[begins(i) ? "moveTo" : "lineTo"](...p);
    });
    const red = shared.uRed.value;
    pen.save();
    pen.beginPath();
    pen.moveTo(-9999, -9999);
    for (let x = -76; x <= 76; x += 4) {
      const p = to(vector({ az: view.az + x, alt: 3 }));
      if (p) pen.lineTo(...p);
    }
    pen.lineTo(9999, -9999);
    pen.clip();
    pen.globalAlpha = alpha;
    pen.lineJoin = pen.lineCap = "round";
    pen.beginPath();
    trace(drawn(f).lines, (i) => i % 2 === 0);
    pen.strokeStyle = red ? "#ff5a4a" : "#b9d0ff";
    pen.lineWidth = 1.4;
    pen.stroke();
    pen.restore();
  }

  function write(at) {
    pen.clearRect(0, 0, box.w, box.h);
    if (focus) paint(focus, still.matches ? 1 : clamp((at - since) / FADE_MS, 0, 1));
    // On a narrow screen the words are above: there the figure fades, so that one can read them.
    if (focus && words.w > 0 && words.y + words.h <= box.free.y + 1) {
      const end = words.y + words.h + 20;
      const fade = pen.createLinearGradient(0, end - 90, 0, end);
      fade.addColorStop(0, "rgba(0, 0, 0, .9)");
      fade.addColorStop(1, "rgba(0, 0, 0, 0)");
      pen.save();
      pen.globalCompositeOperation = "destination-out";
      pen.fillStyle = fade;
      pen.fillRect(0, 0, box.w, end);
      pen.restore();
    }
    const taken = [];
    const free = (x, y, w) => {
      const r = [x, y - 14, x + w, y + 6];
      if (taken.some((t) => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1])) return false;
      taken.push(r);
      return true;
    };
    const { free: open } = box;
    if (mode === "earth") {
      taken.push([open.x, 0, open.x + open.w, open.y + 66]);
      for (let i = 0; i < 8; i++) {
        const p = spot(vector({ az: i * 45, alt: 0 }));
        if (p && !underWords(...p)) label(DIRECTIONS[i], p[0], p[1] + 30, 14, shared.uRed.value ? colours.quiet : "#8fd6a4");
      }
    }
    const title = (f, name, at, colour) => {
      const p = !buried(at) && spot(at);
      if (!p || p[0] < 40 || p[0] > box.w - 40 || p[1] < 20 || p[1] > box.h || underWords(...p)) return;
      pen.font = `500 13px "Be Vietnam Pro", system-ui, sans-serif`;
      const w = pen.measureText(name).width;
      if (!free(p[0] - w / 2, p[1], w)) return;
      pen.globalAlpha = 0.85;
      label(name, ...p, 13, colour);
      pen.globalAlpha = 1;
    };
    if (focus) title(focus, drawn(focus).name, eastern && focus.eastern ? middleOf(focus.eastern.key) : focus.at, colours.text);
    const faintest = mode === "flight" ? 1.2 : 2.1 + 5.5 * Math.log10(WIDE / fov);
    const candidates = known()
      .map((s) => ({ s, m: s === target || s === sun ? -50 : magnitude(s) }))
      .filter(({ s, m }) => m < faintest && (!s.minor || fov < 30 || s === target))
      .sort((a, b) => a.m - b.m);
    let left = 18;
    for (const { s } of candidates) {
      const rel = minus(s.at, cam);
      if (buried(rel) || (s === host && mode === "star" && s !== target)) continue;
      const p = spot(rel);
      if (!p || p[0] < 0 || p[0] > box.w || p[1] < 0 || p[1] > box.h || underWords(...p)) continue;
      if (s === host && near.visible) continue;
      pen.font = `500 14px "Be Vietnam Pro", system-ui, sans-serif`;
      const x = p[0] + (s === target ? 27 : 11);
      if (!free(x, p[1] + 5, pen.measureText(s.short).width)) continue;
      label(s.short, x, p[1] + 5, 14, s === target || s === sun ? colours.gold : colours.quiet, "left");
      if (!--left) break;
    }
    if (withLines && length(cam) < 1.5 && fov > 14) {
      // A figure of the East lies over many of the old ones, whose names would only be in its way.
      const under = (f) => eastern && focus?.eastern && f.eastern?.key === focus.eastern.key;
      for (const f of figures) if (f.always && f !== focus && !under(f)) title(f, f.greek.name, f.at, shared.uRed.value ? colours.quiet : "#8296c8");
    }
    if (target && mode !== "flight") lead();
    if (mode === "earth") ruler();
  }

  /** The ring around what was looked for, or the arrow to it at the edge. */
  function lead() {
    const rel = minus(target.at, cam);
    if (length(rel) < 0.02) return;
    const [x, y] = relative(view, angles(rel));
    const p = spot(rel);
    const { free } = box;
    const half = { x: free.w / 2 - 30, y: free.h / 2 - 66 };
    pen.strokeStyle = pen.fillStyle = colours.gold;
    if (p && Math.abs(p[0] - middle.x) < half.x && Math.abs(p[1] - middle.y) < half.y + 26) {
      pen.lineWidth = 1.5;
      pen.beginPath();
      pen.arc(...p, 20, 0, 7);
      pen.stroke();
      return;
    }
    const [dx, dy] = [x, -y].map((v) => v / (Math.hypot(x, y) || 1));
    const far = Math.min(half.x / Math.max(Math.abs(dx), 1e-6), half.y / Math.max(Math.abs(dy), 1e-6));
    pen.save();
    pen.translate(middle.x + dx * far, middle.y + dy * far);
    pen.rotate(Math.atan2(dy, dx));
    pen.beginPath();
    for (const q of [[18, 0], [-10, -12], [-4, 0], [-10, 12]]) pen.lineTo(...q);
    pen.fill();
    pen.restore();
  }

  function ruler() {
    const { free } = box;
    const y = free.y + 34;
    const wide = Math.min(free.w / 2, 330);
    const each = wide / 45;
    label(`${directionOf(view.az)} ${Math.round(view.az) % 360}°`, middle.x, y - 14, 19, colours.text);
    pen.strokeStyle = colours.quiet;
    pen.lineWidth = 1;
    pen.beginPath();
    pen.moveTo(middle.x - wide, y);
    pen.lineTo(middle.x + wide, y);
    for (let d = Math.ceil((view.az - 45) / 5) * 5; d <= view.az + 45; d += 5) {
      const x = middle.x + (d - view.az) * each;
      const deg = (d + 360) % 360;
      pen.moveTo(x, y);
      pen.lineTo(x, y + (deg % 15 ? 5 : 10));
      if (deg % 15 || Math.abs(x - middle.x) > wide - 26) continue;
      label(deg % 45 ? String(deg) : DIRECTIONS[deg / 45], x, y + 28, 13, deg % 45 ? colours.quiet : colours.text);
    }
    pen.stroke();
    pen.fillStyle = colours.text;
    pen.fillRect(middle.x - 1.5, y - 2, 3, 14);
  }

  // What the card says and offers.
  const say = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };

  function tell() {
    const away = length(cam);
    if (mode === "flight") {
      say("name", host === sun ? "Về Trái Đất" : `Đang bay tới ${host.short}`);
      say("where", `Cách Trái Đất ${years(away)}`);
      say("guide", `Còn ${years(length(minus(host.at, cam)))}`);
    } else if (!target) {
      say("name", mode === "earth" ? "" : host.full);
      say("where", mode === "earth" ? "" : `Cách Trái Đất ${years(away)}`);
      say("guide", "");
    } else if (target === host) {
      say("name", target.full);
      say("where", `Cách Trái Đất ${years(away)}`);
      say("guide", `Ánh sáng từ đây về đến Trái Đất mất ${years(away).replace(" ánh sáng", "")}.`);
    } else {
      const to = direct(target);
      const far = target === sun ? away : target.far;
      say("name", target.full);
      const distance = far ? `cách ${mode === "earth" || target === sun ? "" : "Trái Đất "}${years(far)}` : "chưa đo được khoảng cách đáng tin";
      say("where", mode === "earth" ? `${directionOf(to.az)}, cao ${Math.round(to.alt)}°, ${distance}` : distance[0].toUpperCase() + distance.slice(1));
      say("guide", target === sun
        ? (magnitude(sun) < 6 ? "Từ đây Mặt Trời chỉ là một chấm sáng." : "Từ đây mắt thường không còn thấy Mặt Trời.")
        : guide(view, to));
    }
    $("card").hidden = !$("name").textContent;
    $("fly").hidden = mode === "flight" || !target || target === host || target === sun || !target.far;
    $("art").hidden = mode !== "earth" || !withLines;
    $("back").hidden = mode !== "star" || target === sun;
    $("home").hidden = mode !== "star";
    $("when").textContent = mode === "earth" ? clock : "Màu sao theo số đo. Bề mặt sao và Dải Ngân Hà là hình minh hoạ.";
    for (const b of $("chips").children) b.setAttribute("aria-pressed", String(b.star === (mode === "flight" ? host : target)));
  }

  const lowest = () => (mode === "earth" ? 2 : -89);

  function look(az, alt) {
    view.az = (((view.az + az) % 360) + 360) % 360;
    view.alt = clamp(view.alt + alt, lowest(), 89);
    tell();
    ask();
  }

  function zoom(by) {
    fov = clamp(fov * by, NARROW, eastern ? WIDEST : WIDE);
    tell();
    ask();
  }

  /** Turns to it as somebody would who follows the sentence, after a moment to read that. */
  function turnTo(star, wait, then, wide = Math.max(fov, 40)) {
    const from = { ...view, fov };
    const to = direct(star);
    const [az, alt] = [wrap(to.az - from.az), clamp(to.alt, lowest(), 89) - from.alt];
    const long = still.matches ? 1 : 700 + 13 * Math.hypot(az, alt);
    let start = 0;
    return (at) => {
      start ||= at + (still.matches ? 0 : wait);
      const t = clamp((at - start) / long, 0, 1);
      view.az = (from.az + az * ease(t) + 360) % 360;
      view.alt = from.alt + alt * ease(t);
      fov = from.fov + (wide - from.fov) * ease(t);
      tell();
      if (t < 1) return true;
      return then ? then(at) : false;
    };
  }

  function find(star) {
    if (mode === "flight") return;
    target = star;
    tell();
    say("spoken", `${star.full}. ${$("where").textContent}. ${$("guide").textContent}`);
    motion = turnTo(star, 800);
    ask();
  }

  function fly(star) {
    if (mode === "flight" || star === host) return;
    explore(true);
    const leaving = mode === "earth";
    const from = [...cam];
    motion = turnTo(star, 0, (now_) => {
      mode = "flight";
      host = star;
      target = star === sun ? null : star;
      const apart = minus(from, star.at);
      const far = length(apart);
      const end = star === sun ? 1e-4 : radius(star) * 5.5;
      const deep = Math.log(far / end);
      const wide = fov;
      const flight = (at) => {
        const t = clamp((at - now_) / (still.matches ? 1 : FLIGHT_MS), 0, 1);
        // First ever faster, then slower the nearer it comes.
        const rest = Math.exp(-deep * t ** 2.3);
        cam = star.at.map((v, i) => v + apart[i] * rest);
        fov = wide + (WIDE - wide) * smooth(0, 0.5, t);
        if (leaving) shared.uEarth.value = 1 - smooth(0, 0.2, t);
        if (star === sun) shared.uEarth.value = smooth(0.86, 1, t);
        if (t === 1) arrive(star);
        tell();
        if (t === 1 && star === sun && view.alt < 25) {
          motion = lift();
          return true;
        }
        return t < 1;
      };
      motion = flight;
      return true;
    });
    ask();
  }

  function arrive(star) {
    if (star === sun) {
      cam = [0, 0, 0];
      mode = "earth";
      host = target = null;
    } else mode = "star";
    say("spoken", mode === "earth" ? "Đã về Trái Đất." : `Đã tới ${star.full}.`);
  }

  // Back on the ground one must not look into it.
  function lift() {
    const from = view.alt;
    let start = 0;
    return (at) => {
      start ||= at;
      const t = still.matches ? 1 : clamp((at - start) / 1200, 0, 1);
      view.alt = from + (31 - from) * ease(t);
      return t < 1;
    };
  }

  const middleOf = (key) => turned(...art.pictures[key].slice(0, 3));
  const nearness = (v) => {
    const { az, alt } = angles(v);
    return Math.abs(wrap(az - view.az)) + (alt < 25 ? 400 : 0);
  };

  function explore(on) {
    if (hero.classList.contains("exploring") === on) return;
    hero.classList.toggle("exploring", on);
    document.body.classList.toggle("held", on);
    $("full").title = on ? "Về trang" : "Xem toàn màn hình";
    $("full").setAttribute("aria-label", $("full").title);
    $("full").setAttribute("aria-pressed", String(on));
    if (!on) scrollTo(0, 0);
    measure();
  }

  // Fingers, mouse and keys.
  const fingers = new Map();
  let travelled = 0;
  const gap = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  glass.addEventListener("pointerdown", (e) => {
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 1) travelled = 0;
    if (mode !== "flight") motion = null;
    glass.setPointerCapture(e.pointerId);
  });
  glass.addEventListener("pointermove", (e) => {
    const last = fingers.get(e.pointerId);
    if (!last) return;
    const before = fingers.size === 2 ? gap() : 0;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    const [dx, dy] = [e.clientX - last[0], e.clientY - last[1]];
    travelled += Math.hypot(dx, dy);
    if (before) return void zoom(before / Math.max(gap(), 1));
    if (mode === "flight" || travelled < 4) return;
    const by = fov / box.h;
    // A finger that moves up or down scrolls the page, unless the sky fills the screen.
    const scrolls = e.pointerType === "touch" && !hero.classList.contains("exploring");
    look((-dx * by) / Math.max(0.3, Math.cos(view.alt * RAD)), scrolls ? 0 : dy * by);
  });
  for (const end of ["pointerup", "pointercancel"]) {
    glass.addEventListener(end, (e) => {
      const tap = fingers.size === 1 && travelled < 6 && end === "pointerup";
      fingers.delete(e.pointerId);
      if (tap && mode !== "flight") pick(e);
    });
  }

  function pick(e) {
    const all = glass.getBoundingClientRect();
    const [x, y] = [e.clientX - all.left, e.clientY - all.top];
    let best = null;
    let least = e.pointerType === "touch" ? 34 : 24;
    for (const s of known()) {
      const rel = minus(s.at, cam);
      const p = magnitude(s) < limit() && !buried(rel) && spot(rel);
      // Of two that are near, the brighter one is meant.
      const off = p ? Math.hypot(p[0] - x, p[1] - y) + Math.max(0, magnitude(s)) * 1.5 : 99;
      if (off < least) [best, least] = [s, off];
    }
    if (best) find(best);
  }

  glass.addEventListener("wheel", (e) => {
    // Outside the full screen the wheel scrolls the page; a pinch on a touchpad comes with ctrlKey.
    if (!hero.classList.contains("exploring") && !e.ctrlKey) return;
    e.preventDefault();
    if (mode !== "flight") zoom(Math.exp(clamp(e.deltaY, -60, 60) * (e.ctrlKey ? 0.012 : 0.003)));
  }, { passive: false });
  glass.addEventListener("keydown", (e) => {
    const step = fov / 12;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (mode === "flight" || (!by && !"+=-".includes(e.key))) return;
    e.preventDefault();
    motion = null;
    if (by) look(...by);
    else zoom(e.key === "-" ? 1.3 : 1 / 1.3);
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && mode !== "flight") explore(false); });

  function glide(by) {
    if (mode === "flight") return;
    const from = fov;
    const to = clamp(fov * by, NARROW, eastern ? WIDEST : WIDE);
    let start = 0;
    motion = (at) => {
      start ||= at;
      const t = still.matches ? 1 : clamp((at - start) / 350, 0, 1);
      fov = from * (to / from) ** ease(t);
      return t < 1;
    };
    ask();
  }
  $("closer").addEventListener("click", () => glide(1 / 1.7));
  $("wider").addEventListener("click", () => glide(1.7));
  $("full").addEventListener("click", () => explore(!hero.classList.contains("exploring")));
  $("lines").addEventListener("click", () => {
    withLines = !withLines;
    $("art").hidden = !withLines;
    $("lines").setAttribute("aria-pressed", String(withLines));
    ask();
  });
  for (const button of $("art").children) button.addEventListener("click", () => {
    eastern = button.value === "asia";
    for (const b of $("art").children) b.setAttribute("aria-pressed", String(b === button));
    // Its figures are large, so to the middle of one that stands high now.
    if (eastern && mode === "earth") {
      const all = [...new Set(figures.map((f) => f.eastern?.key).filter(Boolean))].map(middleOf);
      const best = all.reduce((a, b) => (nearness(a) < nearness(b) ? a : b));
      motion = turnTo({ at: best }, 0, null, WIDEST);
    } else if (fov > WIDE) glide(WIDE / fov);
    ask();
  });
  $("fly").addEventListener("click", () => fly(target));
  $("home").addEventListener("click", () => fly(sun));
  $("back").addEventListener("click", () => find(sun));

  const above = named.filter((s) => s.i < 60 && !s.minor && s.far && direct(s).alt > 12);
  const wanted = ["Sirius", "Betelgeuse", "Vega", "Altair", "Antares", "Rigel", "Deneb", "Arcturus", "Aldebaran"];
  const rank = (s) => { const k = wanted.indexOf(s.name); return k < 0 ? 50 + s.i : k; };
  const offered = [...above.sort((a, b) => rank(a) - rank(b)).slice(0, 4), named.find((s) => s.name === "Polaris")];
  for (const star of offered) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = star.short;
    button.star = star;
    button.addEventListener("click", () => find(star));
    $("chips").append(button);
  }

  document.addEventListener("themechange", measure);
  // The card takes room from the free part of the sky.
  const sizes = new ResizeObserver(measure);
  for (const part of [hero, $("view")]) sizes.observe(part);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; ask(); }).observe(hero);
  document.fonts.ready.then(measure);
  hero.classList.add("ready");
  measure();
  tell();
}

begin().catch((e) => {
  console.error(e);
  $("name").textContent = "Không mở được bầu trời 3D";
  $("where").textContent = "Trình duyệt này không vẽ được 3D, hoặc mạng bị ngắt. Phần còn lại của trang vẫn đọc được.";
});
