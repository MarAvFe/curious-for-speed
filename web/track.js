// Turns one track file into a place: road, walls, ground, city, moving gates.
// Track coordinates everywhere: s = metres along the centre line (a loop), x = metres to the right of it.
import * as T from './vendor/three.module.js';
import { steps, geometries, model, part, ball, plate, lights, joint, tube } from './kit.js';
import { LIVERIES } from './cars.js';
import { PLACES } from './places.js';

export const UP = new T.Vector3(0, 1, 0), GROUND = -2.4;
export const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
export const lerp = (a, b, k) => a + (b - a) * k;
export const mod = (a, n) => ((a % n) + n) % n;
export function random(seed) { // same seed, same city
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export class Track { // samples every ds metres: [x, y, z, curvature (+ = turning right)]
  constructor(data) {
    Object.assign(this, { data, place: PLACES[data.name], a: data.samples, ds: data.ds, half: data.width, curb: data.curb, n: data.samples.length });
    this.length = this.n * this.ds;
    this.gates = [...data.gates, ...data.slides];
    this.limit = this.half + this.curb - 1.1; // how far out a car's centre can go
  }
  at(k, s) { const f = mod(s, this.length) / this.ds, i = Math.floor(f) % this.n; return lerp(this.a[i][k], this.a[(i + 1) % this.n][k], f - Math.floor(f)); }
  point(s) { return new T.Vector3(this.at(0, s), this.at(1, s), this.at(2, s)); }
  curve(s) { return this.at(3, s); }
  forward(s) { return this.point(s + 2).sub(this.point(s - 2)).normalize(); }
  right(s) { const f = this.forward(s); f.y = 0; return f.normalize().cross(UP); } // the road never tilts sideways
  world(s, x, y = 0) { return this.point(s).addScaledVector(this.right(s), x).addScaledVector(UP, y); }
  /** How far a is ahead of b, the short way round. */
  ahead(a, b) { return mod(a - b + this.length / 2, this.length) - this.length / 2; }
  /** Height of the land at a spot on the map. Hilly places follow the road's own climbs, and always stay under it. */
  land(x, z) {
    if (!this.place.hills) return GROUND;
    let sum = 0, all = 0, near = Infinity;
    for (let i = 0; i < this.n; i += 4) { const q = this.a[i], d = (q[0] - x) ** 2 + (q[2] - z) ** 2, w = 1 / (d + 60) ** 2; sum += q[1] * w; all += w; near = Math.min(near, d); }
    const far = clamp((Math.sqrt(near) - 50) / 160, 0, 1), y = sum / all - 4 + far * this.place.hills * (Math.sin(x * 0.013 + Math.sin(z * 0.009) * 2) + Math.sin(z * 0.017 + 1));
    return this.place.dip ? this.place.dip(x, z, y) : y;
  }
  /** Height of what you see beside the road: the bank, or the land where that is higher. */
  beside(s, x) {
    const p = this.world(s, x), off = Math.abs(x) - this.half - this.curb, y = this.at(1, s);
    if (!this.place.hills) return Math.min(y, 0) - 0.4;
    return Math.max(this.land(p.x, p.z), y - (off < 12 ? 0.1 + off * 0.12 : off < 26 ? 1.5 + (off - 12) * 0.2 : 99)) - 0.35;
  }
  /** Is this bit of road a bridge? */
  bridge(i) { return this.place.bridge(this.a[mod(i, this.n)]); }
  /** Distance from a spot on the map to the nearest bit of road. */
  clear(p) { let d = Infinity; for (const q of this.a) d = Math.min(d, (q[0] - p.x) ** 2 + (q[2] - p.z) ** 2); return Math.sqrt(d); }
}

// ---------- ribbons along the road ----------
export function ribbon(tr, rows, from, to, mat) { // rows = [[x, y], ...] from left to right; u = metres across, v = metres along
  const pos = [], uv = [], idx = [], w = rows.length;
  for (let i = from; i <= to; i++) {
    const s = i * tr.ds, p = tr.point(s), r = tr.right(s);
    for (const [x, y] of rows) { pos.push(p.x + r.x * x, y === GROUND ? y : p.y + y, p.z + r.z * x); uv.push(x, s); }
  }
  for (let i = 0; i < to - from; i++) for (let j = 0; j < w - 1; j++) { const a = i * w + j, b = a + 1, c = a + w, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(pos, 3)).setAttribute('uv', new T.Float32BufferAttribute(uv, 2)).setIndex(idx);
  g.computeVertexNormals();
  return new T.Mesh(g, mat);
}
/** A toon material whose colour is worked out per pixel from (across, along), so lines stay crisp. */
export function painted(colours, code, extra = {}) {
  const m = new T.MeshToonMaterial({ gradientMap: steps, ...extra });
  m.onBeforeCompile = (k) => {
    for (const [n, c] of Object.entries(colours)) k.uniforms[n] = { value: typeof c === 'number' ? c : new T.Color(c) };
    k.vertexShader = 'varying vec2 vWhere; varying vec3 vAt;\n' + k.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vWhere = uv; vec4 spot = vec4(position, 1.);\n#ifdef USE_INSTANCING\n spot = instanceMatrix * spot;\n#endif\n vAt = (modelMatrix * spot).xyz;');
    k.fragmentShader = `varying vec2 vWhere; varying vec3 vAt; uniform vec3 ${Object.keys(colours).filter((n) => typeof colours[n] !== 'number').join(', ')};
      ${Object.keys(colours).filter((n) => typeof colours[n] === 'number').map((n) => `uniform float ${n};`).join('')}
      float band(float v, float mid, float half_) { float a = max(fwidth(v), .0005); return smoothstep(half_ + a, half_ - a, abs(v - mid)); }\n`
      + k.fragmentShader.replace('#include <color_fragment>', `float x = vWhere.x, s = vWhere.y, ax = abs(x); vec3 c; ${code} diffuseColor.rgb = c;`);
  };
  m.customProgramCacheKey = () => code;
  return m;
}

function road(tr, p) {
  const { half: w, curb } = tr, out = [], wx = w + curb;
  const asphalt = painted({ a: p.road[1], b: p.road[2], paint: p.line[0], c1: p.curb[0][2], c2: '#fdf8f2', w, len: tr.length }, `
    float n = sin(vAt.x * .21 + sin(vAt.z * .13) * 2.) + sin(vAt.z * .17 + sin(vAt.x * .09) * 2.);
    c = mix(a, b, step(.5, n));
    float dash = step(fract(s / 9.), .36);
    c = mix(c, paint, max(dash * max(band(ax, 0., .09), band(ax, 4.5, .09)), band(ax, w - .4, .09)));
    if (ax > w) c = fract(s / 8.) < .5 ? c1 : c2;
    float line = min(s, len - s);
    if (line < 2.4 && ax < w) c = mod(floor(x / 1.2) + floor((s > len * .5 ? s - len : s) / 1.2), 2.) < .5 ? vec3(.03) : vec3(.95);`);
  const rail = painted({ a: p.wall[2], b: p.wall[4], neon: p.neon[0] }, 'c = mix(a, b, step(.5, fract(s / 6.))); c = mix(c, neon, step(.86, vWhere.x * 0. + fract(s / 48.)));');
  const bank = tr.place.ground(p);
  const deck = new T.MeshToonMaterial({ color: p.wall[1], gradientMap: steps, side: T.DoubleSide });
  for (let i = 0; i < tr.n;) { // pieces of 200 m at most, so what is behind isn't drawn; a bridge starts its own piece
    const up = tr.bridge(i);
    let j = i + 1;
    while (j < tr.n && j - i < 100 && tr.bridge(j) === up) j++;
    out.push(ribbon(tr, [[-wx, 0.05], [-w, 0], [w, 0], [wx, 0.05]], i, j, asphalt));
    for (const k of [-1, 1]) {
      const add = (rows, mat) => { const r = rows.map(([x, y]) => [x * k, y]); out.push(ribbon(tr, k > 0 ? r : r.reverse(), i, j, mat)); };
      add([[wx, 0], [wx + 0.12, 0.8], [wx + 0.3, 0.98], [wx + 0.6, 0.98], [wx + 0.8, 0.8], [wx + 0.9, -0.8]], rail);
      if (!up) add(tr.place.hills ? [[wx + 0.8, -0.1], [wx + 12, -1.5], [wx + 26, -4.4], [wx + 40, -14]] : [[wx + 0.8, -0.1], [wx + 12, -1.2], [wx + 30, GROUND]], bank); // hills: the bank dives under the land
    }
    if (up) out.push(ribbon(tr, [[-wx - 0.9, -0.8], [wx + 0.9, -0.8]], i, j, deck));
    if (up !== tr.bridge(j)) { const h = tr.a[j % tr.n][1] + 5, end = new T.Mesh(box(2 * wx + 2, h, 3), deck); end.applyMatrix4(place(tr.world(j * tr.ds, 0, -h / 2 - 0.5), tr.forward(j * tr.ds))); out.push(end); }
    i = j;
  }
  return out;
}

// ---------- things beside the road ----------
/** Boxes with lit windows, all drawn in one go. Each: { at, size: [w, h, d], colour, turn } */
export function towers(list, p, neon = false) { // neon: whole floors light up in one colour
  const m = new T.MeshToonMaterial({ gradientMap: steps }), win = [0, 1, 2, 3, 4].map((i) => new T.Color(p.win[i % p.win.length]));
  m.onBeforeCompile = (k) => {
    k.uniforms.win = { value: win };
    k.vertexShader = 'varying vec3 vBox, vSize, vOut; flat varying float vId;\n' + k.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vBox = position * vSize; vOut = normal;
      vId = fract(instanceMatrix[3].x * .137 + instanceMatrix[3].z * .311);`);
    k.fragmentShader = `uniform vec3 win[5]; varying vec3 vBox, vSize, vOut; flat varying float vId; // flat: the slightest rounding would turn the random windows into static
      float hash(vec2 q) { return fract(sin(dot(q, vec2(12.99, 78.23)) + vId * 41.) * 43758.5); }\n` + k.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float lamp = 0.; vec3 light = vec3(0.);
        if (abs(vOut.y) < .5) {
          vec2 q = vec2(abs(vOut.x) > .5 ? vBox.z : vBox.x, vBox.y), cell = vec2(vId > .5 ? 2.6 : 3.4, 3.4), i = floor(q / cell), f = fract(q / cell);
          ${neon ? 'i.x = vId > .5 ? 0. : floor(q.x / 6.); f.x = .5;' : ''}
          float wide = abs(vOut.x) > .5 ? vSize.z : vSize.x;
          lamp = step(.2, f.x) * step(f.x, .8) * step(.28, f.y) * step(f.y, .74) * step(abs(q.x), wide * .5 - .7) * step(3., q.y) * step(q.y, vSize.y - 2.4);
          float r = hash(i + (abs(vOut.x) > .5 ? 7. : 0.));
          light = ${neon ? 'r < .14 ? win[0] : r < .28 ? win[1] : r < .4 ? win[2] : r < .5 ? win[3] : r < .6 ? win[4]' : 'r < .34 ? win[0] : r < .5 ? win[1] : r < .6 ? win[2]'} : diffuseColor.rgb * .55;
          diffuseColor.rgb = mix(diffuseColor.rgb, light, lamp); lamp *= step(r, .6);
          if (vBox.y > vSize.y - 1.) diffuseColor.rgb *= 1.35;
        }`)
      .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, light, lamp);\n#include <opaque_fragment>'); // lit windows ignore the shade
  };
  m.customProgramCacheKey = () => `towers${neon}`;
  const g = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), mesh = new T.InstancedMesh(g, m, list.length);
  list.forEach((b, i) => {
    mesh.setMatrixAt(i, new T.Matrix4().compose(b.at, new T.Quaternion().setFromAxisAngle(UP, b.turn), new T.Vector3(...b.size)));
    mesh.setColorAt(i, new T.Color(b.colour));
  });
  return mesh;
}
/** Many copies of one model in as few draws as possible. places = matrices */
export function stamp(parts, places, rim = 0.06) {
  return places.length ? geometries(parts, rim).map(([g, mat]) => { const m = new T.InstancedMesh(g, mat, places.length); places.forEach((p, i) => m.setMatrixAt(i, p)); return m; }) : [];
}
export const box = (x, y, z) => new T.BoxGeometry(x, y, z);
export const place = (at, face, scale = 1) => new T.Matrix4().compose(at, new T.Quaternion().setFromAxisAngle(UP, Math.atan2(face.x, face.z)), new T.Vector3().setScalar(scale)); // local +Z looks along face

const lamp = (p) => [part(p.metal[2], tube([[0, -1, 0], [0, 5, 0], [0, 6.6, 0.5], [0, 7, 2.2]], 0.1)), part(p.lamp[0], ball(1, 2), { at: [0, 6.9, 2.4], scale: [0.35, 0.18, 0.6], glow: true })];
const billboard = ([paint, ink]) => [part('#565071', box(0.5, 6, 0.5), { at: [-3, 1, 0] }), part('#565071', box(0.5, 6, 0.5), { at: [3, 1, 0] }), part('#f8f3ea', box(9.6, 5.2, 0.5), { at: [0, 5.6, 0] }), part(paint, box(9, 4.6, 0.1), { at: [0, 5.6, 0.3], glow: true }),
  ...Array.from({ length: 8 }, (_, k) => k * Math.PI / 8).map((a) => part(ink, box(Math.min(8.8, 4.4 / Math.max(Math.abs(Math.sin(a)), 0.01)), 0.09, 0.04), { at: [0, 5.6, 0.38], rot: [0, 0, a * 180 / Math.PI], glow: true })),
  ...[0.8, 1.4, 2.0].map((q) => part(ink, new T.TorusGeometry(q, 0.05, 4, 16), { at: [0, 5.6, 0.38], glow: true }))];
const stand = (r) => {
  const out = [];
  for (let k = 0; k < 5; k++) {
    out.push(part(k & 1 ? '#7d78a8' : '#918cbd', box(46, 1.1, 1.8), { at: [0, k * 1.1 + 0.2, -k * 1.8] }));
    for (let i = 0; i < 22; i++) if (r() < 0.82) { const x = i * 2 - 21 + r() * 0.5; out.push(part(['#ff8a3d', '#4ff3ff', '#ff5fa8', '#ffd84d', '#8be36a', '#f4f0ff'][(r() * 6) | 0], ball(0.45, 1), { at: [x, k * 1.1 + 1.2, -k * 1.8], scale: [1, 1.3, 0.8], rim: false }), part(['#ffd9b8', '#c98f68', '#8a5a44'][(r() * 3) | 0], ball(0.3, 1), { at: [x, k * 1.1 + 2.0, -k * 1.8], rim: false })); }
  }
  return [...out, part('#ff5f7a', plate([[-24, -6], [24, -6], [24, 6], [-24, 6]], 0.4), { at: [0, 10.2, -4], rot: [8, 0, 0] }), ...[-22, 0, 22].map((x) => part('#565071', box(0.5, 11, 0.5), { at: [x, 5, -9] }))];
};

function scenery(tr, p) { // what every place has; places.js adds the rest
  const { place: here } = tr, r = random(5), out = here.dress(tr, p, r), wx = tr.half + tr.curb, lamps = [], boards = LIVERIES.map(() => []), stands = [];
  const inward = (s, x) => tr.right(s).multiplyScalar(-Math.sign(x)), dry = (s) => !tr.bridge(Math.round(s / tr.ds)) && !here.covered?.(s, tr);
  for (let s = 14, k = 0; s < tr.length - 10; s += here.lamps, k++) { const x = (k & 1 ? 1 : -1) * (wx + 1.6); if (!here.covered?.(s, tr) && tr.clear(tr.world(s, x)) > wx) lamps.push(place(tr.world(s, x), inward(s, x))); }
  for (let k = 0; k < 9; k++) { // turned towards who is coming
    const s = 130 + k * (tr.length - 200) / 9, x = (k & 1 ? 1 : -1) * (tr.half + 7), at = tr.world(s, x).setY(tr.beside(s, x));
    if (dry(s) && tr.clear(at) > tr.half + 5) boards[k % 6].push(place(at, inward(s, x).addScaledVector(tr.forward(s), -1.1)));
  }
  for (const x of [-1, 1]) { const at = tr.world(38, x * (tr.half + 8)); at.y = Math.min(at.y, 0) - 0.4; stands.push(place(at, inward(38, x))); }
  out.push(...stamp(lamp(p), lamps), ...stamp(stand(r), stands, 0.05));
  boards.forEach((m, i) => out.push(...stamp(billboard(LIVERIES[i]), m)));
  // start gantry
  const g = 2 * wx + 2.4, arch = [...[-1, 1].map((x) => part('#565071', box(0.9, 9, 0.9), { at: [x * g / 2, 4, 0] })), part('#f8f3ea', box(g + 1, 2, 0.8), { at: [0, 8.2, 0] })];
  for (let k = 0; k < 24; k++) arch.push(part('#1d1826', box(g / 24, 0.9, 0.94), { at: [(k - 11.5) * g / 24, 8.2 + (k & 1 ? 0.45 : -0.45), 0], rim: false }));
  out.push(...stamp(arch, [place(tr.point(3), tr.forward(3).negate())]));
  // legs under bridges, never on another stretch of road
  const legs = [];
  for (let i = 0; i < tr.n; i += 12) if (tr.bridge(i) && tr.a[i][1] > 1) for (const x of [-1, 1]) {
    const s = i * tr.ds, at = tr.world(s, x * (tr.half - 1));
    if (tr.a.every((q, j) => Math.min(Math.abs(i - j), tr.n - Math.abs(i - j)) < 30 || Math.hypot(q[0] - at.x, q[2] - at.z) > wx + 3)) legs.push(place(at, tr.forward(s)));
  }
  out.push(...stamp([part(p.metal[1], new T.CylinderGeometry(0.9, 1.1, 16, 12), { at: [0, -8.9, 0] })], legs));
  if (here.hills) { // the land itself: a coarse sheet, its height worked out from the road
    const xs = tr.a.map((q) => q[0]), zs = tr.a.map((q) => q[2]), x0 = Math.min(...xs) - 780, z0 = Math.min(...zs) - 780, w = Math.max(...xs) + 780 - x0, d = Math.max(...zs) + 780 - z0;
    const sheet = new T.PlaneGeometry(w, d, Math.round(w / 22), Math.round(d / 22)).rotateX(-Math.PI / 2).translate(x0 + w / 2, 0, z0 + d / 2), q = sheet.attributes.position;
    for (let i = 0; i < q.count; i++) q.setY(i, tr.land(q.getX(i), q.getZ(i)));
    sheet.computeVertexNormals();
    out.push(new T.Mesh(sheet, here.ground(p)));
  }
  return out;
}

export function sky(pal, { sun = [0.45, 0.1, -1], sunColour = '#ffd18c', glow = 1, stars = 1 } = {}) { // gradient, big soft sun or moon, stars up high
  const c = (h) => ({ value: new T.Color(h) });
  const m = new T.Mesh(new T.SphereGeometry(1200, 32, 20), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false, uniforms: { top: c(pal.sky[0]), low: c(pal.sky[1]), haze: c(pal.fog), sun: { value: new T.Vector3(...sun).normalize() }, disc: c(sunColour), halo: { value: glow }, stars: { value: stars } },
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform vec3 top, low, haze, sun, disc; uniform float halo, stars; varying vec3 d;
      void main() {
        vec3 n = normalize(d), c = mix(haze, low, smoothstep(-.02, .06, n.y));
        c = mix(c, mix(low, top, .55), smoothstep(.05, .22, n.y)); c = mix(c, top, smoothstep(.2, .6, n.y));
        float a = dot(n, sun);
        c = mix(c, disc, .4 * halo * smoothstep(.95, .985, a) + (1. - .4 * halo) * smoothstep(.9925, .9935, a));
        vec2 q = vec2(atan(n.x, n.z) * 40., n.y * 60.), i = floor(q), f = fract(q) - .5;
        float h = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5);
        c += step(.93, h) * smoothstep(.12, .04, length(f)) * smoothstep(.3, .55, n.y) * .8 * stars;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }` }));
  m.renderOrder = -1; m.frustumCulled = false;
  return m;
}

// ---------- moving pieces ----------
function crossing(tr, g, scene) { // two arms take turns, so one half of the road is always open
  const reach = tr.half + tr.curb, arms = [], lampsOn = [];
  for (const k of [-1, 1]) {
    const across = tr.right(g.s).multiplyScalar(-k), px = k * (reach + 0.7);
    const post = model([part('#565071', box(0.5, 3.4, 0.5), { at: [0, 1.7, 0] }), part('#ffd84d', ball(0.42, 2), { at: [0, 1.15, 0] }), part('#2b2545', box(0.8, 1.6, 0.3), { at: [0, 3.4, 0] })], 0.05);
    post.applyMatrix4(place(tr.world(g.s, px), tr.forward(g.s).negate()));
    const light = new T.Mesh(new T.SphereGeometry(0.36, 14, 10), new T.MeshBasicMaterial({ color: '#ff3040', fog: false }));
    light.position.set(0, 3.4, 0.2);
    post.add(light);
    const pivot = new T.Group(), arm = model(Array.from({ length: 6 }, (_, i) => part(i & 1 ? '#fbf7f0' : '#ff3d55', box(reach / 6, 0.34, 0.2), { at: [reach / 12 + i * reach / 6 + 0.3, 0, 0], glow: true })), 0);
    pivot.applyMatrix4(new T.Matrix4().makeBasis(across, UP, across.clone().cross(UP)).setPosition(tr.world(g.s, px, 1.15)));
    pivot.add(arm);
    scene.add(post, pivot);
    arms.push(arm); lampsOn.push(light);
  }
  for (const k of [-0.8, 0.8]) { const rail = new T.Mesh(box(2 * reach, 0.06, 0.16), new T.MeshToonMaterial({ color: '#b9b4cf', gradientMap: steps })); rail.applyMatrix4(place(tr.world(g.s + 3 + k, 0, 0.03), tr.forward(g.s))); scene.add(rail); }
  return { ...g, arms, lamps: lampsOn, angle: [0, 0], down: -1 };
}
function slider(tr, g, scene) { // a barrier sweeping from side to side
  const w = g.width, node = model([part('#fbf7f0', box(w, 1, 0.5), { at: [0, 0.9, 0] }), ...Array.from({ length: 5 }, (_, i) => part('#ff7a2e', box(w / 10, 1.02, 0.52), { at: [(i - 2) * w / 5, 0.9, 0], rim: false })), ...[-1, 1].flatMap((k) => [part('#565071', box(0.3, 0.8, 1.2), { at: [k * w * 0.4, 0.35, 0] }), part('#ffb021', ball(0.25, 2), { at: [k * w * 0.42, 1.65, 0], glow: true })])], 0.05);
  scene.add(node);
  return { ...g, kind: 'slide', node, cx: 0 };
}
export function bird() {
  const m = model([part('#2c2745', ball(1, 2), { scale: [0.35, 0.32, 0.95] })], 0);
  for (const x of [-1, 1]) joint(m, x < 0 ? 'wingL' : 'wingR', [x * 0.2, 0, 0], [part('#2c2745', plate([[0, -0.4], [1.3, -0.15], [2.4, 0.5], [1.2, 0.45], [0, 0.4]], 0.06), { scale: [x, 1, 1] })], 0);
  return m;
}

export function buildTrack(scene, data) {
  const tr = new Track(data), p = data.palette, dome = sky(p, tr.place.sky), things = [...road(tr, p), ...scenery(tr, p)];
  scene.fog = new T.Fog(p.fog, data.fog[0], data.fog[1]);
  lights(scene, p.light);
  scene.add(dome, ...things);
  const gates = [...data.gates.map((g) => crossing(tr, g, scene)), ...data.slides.map((g) => slider(tr, g, scene))];
  return { track: tr, dome, gates, alive: things.filter((o) => o.userData.tick) }; // alive: moves by itself, tick(seconds)
}
