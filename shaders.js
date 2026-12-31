// What the graphics chip does for the sky. Everything is drawn around a camera that stays in the middle, because
// stars are so far apart that only their directions matter; where one is in space goes into `uCam`, in parsecs.

const RED = `
uniform float uRed;
vec3 tint(vec3 c) { return mix(c, vec3(dot(c, vec3(.35, .5, .3)), 0., 0.) * 1.05, uRed); }`;

const NOISE = `
float hash(vec3 p) { p = fract(p * vec3(.3183099, .3678794, .2718282) + vec3(.71, .113, .419)); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float s = 0., a = .5; for (int i = 0; i < 6; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= .5; } return s; }`;

const PLACE = `
uniform vec3 uCam; uniform float uUnknown;
attribute float dist;
/** Towards the star from here, its distance, and how visible it may be: far from the earth one without a known distance is not. */
vec3 toStar(out float d, out float shown) {
  shown = dist > 0. ? 1. : uUnknown;
  vec3 rel = dist > 0. ? position * dist - uCam : position * 1000.;
  d = max(length(rel), 1e-9);
  return rel / d;
}`;

export const stars = {
  vertexShader: `${PLACE}
uniform float uLimit, uDots; uniform int uHidden, uSun; uniform float uSunShown;
attribute float mag; attribute vec3 tone;
varying vec3 vTone; varying float vAlpha, vCore;
void main() {
  float d, shown; vec3 dir = toStar(d, shown);
  float m = dist > 0. ? mag + 5. * log(d / dist) / 2.302585 : mag;
  float over = uLimit - m;
  if (gl_VertexID == uSun) shown *= uSunShown;
  if (over <= 0. || shown <= 0. || gl_VertexID == uHidden) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 0.; return; }
  float size = min(2.2 + .5 * over + .52 * over * over, 72.);
  vAlpha = shown * smoothstep(0., 2.2, over) * mix(.5, 1., min(over / 4., 1.));
  vCore = clamp(1.45 / size + .045, .06, .5);
  vTone = tone;
  gl_PointSize = size * uDots;
  gl_Position = projectionMatrix * viewMatrix * vec4(dir * 10., 1.);
}`,
  fragmentShader: `${RED}
varying vec3 vTone; varying float vAlpha, vCore;
void main() {
  float r = length(gl_PointCoord - .5) * 2.;
  if (r > 1.) discard;
  float core = smoothstep(vCore * 1.9, vCore * .7, r);
  float glow = pow(1. - r, 3.4) * .62;
  gl_FragColor = vec4(tint(mix(vTone * glow, mix(vTone, vec3(1.), .38), core)) * vAlpha, 1.);
}`,
};

export const lines = {
  vertexShader: `${PLACE}
void main() { float d, shown; gl_Position = projectionMatrix * viewMatrix * vec4(toStar(d, shown) * 10., 1.); }`,
  fragmentShader: `${RED} uniform float uAlpha; void main() { gl_FragColor = vec4(tint(vec3(.48, .6, .95)) * uAlpha, 1.); }`,
};

/** The figure of a constellation. Beside `uRoom` it is only a shade: left, bottom, right and top in pixels. */
export const picture = {
  vertexShader: `varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position * 10., 1.); }`,
  fragmentShader: `${RED} varying vec2 vAt; uniform sampler2D uPicture; uniform float uAlpha; uniform vec4 uRoom;
void main() {
  vec2 at = gl_FragCoord.xy, from = smoothstep(uRoom.xy - 50., uRoom.xy + 50., at), to = smoothstep(uRoom.zw + 50., uRoom.zw - 50., at);
  vec4 c = texture2D(uPicture, vAt) * uAlpha * .88 * mix(.07, 1., from.x * from.y * to.x * to.y);
  gl_FragColor = vec4(tint(c.rgb), c.a);
}`,
};

/** Painted once into a picture: longitude and latitude of the galaxy. Its shape is right, its clouds are invented. */
export const galaxy = {
  vertexShader: `varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy * 2., 0., 1.); }`,
  fragmentShader: `${NOISE} varying vec2 vAt;
void main() {
  float l = (vAt.x - .5) * 6.2831853, b = (vAt.y - .5) * 3.1415927;
  vec3 p = vec3(cos(b) * cos(l), cos(b) * sin(l), sin(b));
  float inner = pow(.5 + .5 * cos(l), 1.6);
  float wave = (fbm(p * 3. + 31.) - .5) * .12;
  float wide = mix(.085, .16, inner);
  float band = exp(-pow((b + wave) / wide, 2.)) + .5 * exp(-pow(b / (wide * 2.4), 2.));
  float bulge = exp(-(l * l) / .16 - (b * b) / .035);
  float cloud = fbm(p * 7. + 23.);
  float light = band * mix(.24, .8, inner) * smoothstep(.18, .8, cloud + .12) + bulge * .55;
  float dust = exp(-pow((b + wave * 1.3 - .015) / (.05 + .03 * inner), 2.)) * smoothstep(.36, .66, fbm(p * 9. + 41.)) * mix(.45, 1., inner);
  light *= 1. - .85 * dust;
  vec3 c = mix(vec3(.50, .60, .92), vec3(1., .82, .62), clamp(inner * 1.1 - .15 + bulge * .3, 0., 1.));
  gl_FragColor = vec4(c * (1. - exp(-1.5 * pow(light, 1.2))) * .66, 1.);
}`,
};

const AROUND = `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;

export const space = {
  vertexShader: AROUND,
  fragmentShader: `${RED} ${NOISE}
varying vec3 vDir; uniform sampler2D uGalaxy; uniform mat3 uToGalaxy; uniform float uEarth, uMilky;
void main() {
  vec3 dir = normalize(vDir), g = uToGalaxy * dir;
  vec2 at = vec2(atan(g.y, g.x) / 6.2831853 + .5, asin(clamp(g.z, -1., 1.)) / 3.1415927 + .5);
  float up = clamp(dir.y, 0., 1.);
  vec3 c = vec3(.006, .009, .02) + textureLod(uGalaxy, at, 0.).rgb * uMilky * mix(1., smoothstep(-.02, .32, dir.y) * .85, uEarth);
  vec3 air = mix(vec3(.055, .105, .235), vec3(.008, .015, .042), pow(up, .42)) + vec3(.045, .034, .02) * exp(-up * 14.);
  c += air * uEarth;
  gl_FragColor = vec4(tint(c) + (hash(vec3(gl_FragCoord.xy, 1.)) - .5) / 160., 1.);
}`,
};

export const ground = {
  vertexShader: AROUND,
  fragmentShader: `${RED} ${NOISE}
varying vec3 vDir; uniform float uEarth;
void main() {
  vec3 dir = normalize(vDir);
  vec2 flat_ = normalize(dir.xz + 1e-6);
  float hills = fbm(vec3(flat_ * 2.6 + 20., 1.)) * .085 - .012 + fbm(vec3(flat_ * 46. + 90., 4.)) * .012;
  float edge = asin(clamp(dir.y, -1., 1.)) - hills;
  float alpha = smoothstep(.0012, -.0012, edge) * uEarth;
  vec3 c = mix(vec3(.022, .028, .050), vec3(.0314, .0353, .0471), smoothstep(0., -.3, edge));
  gl_FragColor = vec4(tint(c), alpha);
}`,
};

/** The star one has flown to, on a square that faces the camera. */
export const sun = {
  vertexShader: `varying vec2 vAt; void main() { vAt = position.xy * 8.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragmentShader: `${RED} ${NOISE}
varying vec2 vAt; uniform vec3 uTone; uniform float uTime, uAlpha;
void main() {
  float r = length(vAt);
  float corona = pow(max(0., 1. - r / 4.), 3.) * .7 + .5 / (1. + 9. * max(r - 1., 0.)) * smoothstep(4., 1.2, r);
  vec3 c = uTone * corona;
  if (r < 1.02) {
    vec3 n = vec3(vAt, sqrt(max(0., 1. - r * r)));
    float s = sin(uTime * .05), k = cos(uTime * .05);
    n.xz = mat2(k, -s, s, k) * n.xz;
    float grain = fbm(n * 6. + 30. + uTime * .03) * .45 + fbm(n * 21. + 60. - uTime * .05) * .55;
    float limb = pow(max(0., 1. - r * r), .28);
    vec3 disc = mix(uTone * uTone * .75, mix(uTone, vec3(1.), .5), clamp(limb * .72 + (grain - .47) * 1.1, 0., 1.)) * (.86 + .3 * limb);
    c = mix(disc, c, smoothstep(.985, 1.02, r));
  }
  gl_FragColor = vec4(tint(c) * uAlpha, r < 1. ? uAlpha : 0.);
}`,
};
