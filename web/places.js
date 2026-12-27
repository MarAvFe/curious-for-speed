// What makes each track its own place: the ground, what stands beside the road, the sky, the weather.
// dress(track, palette, random) returns the objects; one with userData.tick moves by itself. ground(palette) is the material of land and banks.
// hills = size of the bumps far from the road (0 = flat land), bridge(sample) = is the road on legs there, lamps = metres between lamps.
import * as T from './vendor/three.module.js';
import { part, ball, plate, tube } from './kit.js';
import { GROUND, painted, ribbon, stamp, towers, box, place } from './track.js';

const PATCHES = 'c = mix(a, b, step(.3, sin(vAt.x * .06 + sin(vAt.z * .05) * 2.) + sin(vAt.z * .07)));'; // two tones in big soft patches
const plain = (p) => painted({ a: p.ground[1], b: p.ground[2] }, PATCHES);
const flat = (p, x) => { const m = new T.Mesh(new T.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), plain(p)); m.position.set(x, GROUND, 0); return m; };

/** Copies of some models along the road: [variants, how many, nearest, furthest, room it needs]. */
function scatter(tr, r, variants, count, near, far, room, { rim = 0.06, size = [0.8, 1.3], sink = 0, ok = () => true, facing = false } = {}) { // facing: shows its front to who is coming
  const spots = variants.map(() => []);
  for (let i = 0, n = 0; i < count * 8 && n < count; i++) {
    const s = r() * tr.length, x = (r() < 0.5 ? -1 : 1) * (tr.half + tr.curb + near + r() * (far - near)), at = tr.world(s, x), z = size[0] + r() * (size[1] - size[0]);
    if (tr.clear(at) < tr.half + tr.curb + room * z || tr.bridge(Math.round(s / tr.ds)) || tr.place.covered?.(s, tr) || !ok(at, s)) continue;
    if (s < 80 || s > tr.length - 20) if (Math.abs(x) < 40) continue; // the stands are here
    at.y = (Math.abs(x) > 50 ? tr.land(at.x, at.z) : tr.beside(s, x)) - sink * z;
    const a = r() * 6.28, face = facing ? tr.forward(s).multiplyScalar(-1).addScaledVector(tr.right(s), -0.35 * Math.sign(x)) : new T.Vector3(Math.sin(a), 0, Math.cos(a));
    spots[n++ % variants.length].push(place(at, face, z));
  }
  return variants.flatMap((v, i) => (Array.isArray(v) ? stamp(v, spots[i], rim) : copies(v, spots[i])));
}
const copies = ({ g, m }, list) => { if (!list.length) return []; const o = new T.InstancedMesh(g, m, list.length); list.forEach((q, i) => o.setMatrixAt(i, q)); return [o]; };

/** Copies that move: where(i, seconds) says where copy i is. Only for the eyes, nothing can be hit. */
const moving = (parts, count, where, rim) => stamp(parts, Array.from({ length: count }, (_, i) => where(i, 0)), rim).map((m) => {
  m.frustumCulled = false;
  m.userData.tick = (t) => { for (let i = 0; i < count; i++) m.setMatrixAt(i, where(i, t)); m.instanceMatrix.needsUpdate = true; };
  return m;
});

/** A lump of rock: an outline [radius, height] turned round, its edge pushed in and out so no two sides match. */
function lump(outline, r, seg = 26, rough = 0.13) {
  const a = r() * 6, b = r() * 6, g = new T.LatheGeometry(outline.map(([x, y]) => new T.Vector2(x, y)), seg), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const t = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + rough * Math.sin(t * 3 + a) + rough * 0.6 * Math.sin(t * 5 + b + p.getY(i) * 0.05); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  g.computeVertexNormals();
  return g;
}

// ---------- Night Harbor ----------
const palm = (p, r) => {
  const lean = r() * 1.6 - 0.8, h = 6.5 + r() * 2, out = [part(p.trunk[3], tube([[0, -2, 0], [lean * 0.3, h * 0.4, 0], [lean, h, 0]], 0.26))];
  for (let k = 0; k < 7; k++) out.push(part(p.leaf[3 + (k & 1)], plate([[0, -0.12], [1.3, -0.5], [2.6, -0.32], [3.3, 0], [2.6, 0.32], [1.3, 0.5], [0, 0.12]], 0.08), { at: [lean, h, 0], rot: [0, k * 51.4 + r() * 14, -16 - (k % 3) * 9] }));
  return [...out, ...[0, 1, 2].map((k) => part(p.trunk[1], ball(0.24, 1), { at: [lean + Math.cos(k * 2.1) * 0.3, h - 0.25, Math.sin(k * 2.1) * 0.3] }))];
};
const crane = () => {
  const c = '#e8505b', d = '#b23350';
  return [...[-6, 6].flatMap((x) => [-7, 7].map((z) => part(c, box(1.1, 26, 1.1), { at: [x, 13, z] }))), part(d, box(14, 1.4, 1.4), { at: [0, 15, -7] }), part(d, box(14, 1.4, 1.4), { at: [0, 15, 7] }), part(c, box(3, 1.8, 62), { at: [0, 27, 10] }),
    part(c, box(1.2, 14, 1.2), { at: [0, 34, -4] }), part(d, tube([[0, 41, -4], [0, 34, 17], [0, 27.5, 38]], 0.22)), part(d, tube([[0, 41, -4], [0, 34, -12], [0, 27.5, -20]], 0.22)), part('#ffe08a', box(3.6, 3, 4), { at: [0, 24.6, 16] })];
};
const ship = (r) => { // container ship: a chunky hull with a stack of colourful boxes
  const out = [part('#c4475a', plate([[-30, -7], [26, -7], [36, 0], [26, 7], [-30, 7]], 7), { at: [0, 1.5, 0] }), part('#f4efe6', box(8, 13, 11), { at: [-24, 11, 0] }), part('#3b3f63', box(8.3, 1.8, 11.3), { at: [-24, 15, 0], rim: false })];
  for (let x = -15; x < 24; x += 7.5) for (let k = 0; k < 2 + r() * 2.4; k++) out.push(part(['#f2a541', '#4fa3d8', '#e8505b', '#6bc28f', '#b98be0'][(r() * 5) | 0], box(7, 3, 11), { at: [x, 6.6 + k * 3.1, 0] }));
  return out;
};

function city(tr, p, r, { count, near, spread, high, power, neon, ok = () => true }) {
  const list = [];
  for (let i = 0, n = 0; i < 1600 && n < count; i++) {
    const s = r() * tr.length, x = (r() < 0.5 ? -1 : 1) * (tr.half + near + r() * spread), at = tr.world(s, x).setY(GROUND - 1), w = 13 + r() * 11, d = 13 + r() * 11;
    if (!ok(at) || tr.clear(at) < tr.half + tr.curb + 5 + Math.max(w, d) * 0.72 || list.some((b) => b.at.distanceTo(at) < (b.size[0] + w) * 0.62)) continue;
    const h = high[0] + r() ** power * high[1], colour = p.bld[(r() * 4) | 0][2 + ((r() * 2) | 0)], turn = Math.atan2(tr.right(s).x, tr.right(s).z);
    n++;
    list.push({ at, size: [w, h, d], colour, turn });
    if (r() < 0.55) list.push({ at: at.clone().setY(at.y + h), size: [w * 0.66, 5 + r() * 14, d * 0.66], colour, turn });
  }
  return towers(list, p, neon);
}
const harbor = {
  hills: 0, lamps: 30, ground: plain, bridge: (q) => q[0] > 400 && q[2] > -140 && q[2] < 160,
  dress(tr, p, r) {
    const out = [city(tr, p, r, { count: 125, near: 24, spread: 85, high: [16, 58], power: 1.6, ok: (at) => at.x < 372 })]; // the harbour side stays open water
    out.push(...scatter(tr, r, [palm(p, r), palm(p, r), palm(p, r)], 90, 4, 13, 2.5, { size: [0.9, 1.3], ok: (at) => at.x < 395 }));
    const sea = painted({ a: p.water[2], b: p.water[3], hot: '#ff9d7a' }, `
      float n = sin(vAt.z * .16 + sin(vAt.x * .05) * 2.) * sin(vAt.x * .09 + sin(vAt.z * .04) * 3.);
      c = mix(a, b, step(.35, n)); c = mix(c, hot, step(.86, n));`);
    const water = new T.Mesh(new T.PlaneGeometry(1400, 2000).rotateX(-Math.PI / 2), sea);
    water.position.set(372 + 700, -2, 0);
    out.push(water, flat(p, 372 - 2000), ...stamp(crane(), [-270, -100, 60, 210].map((z) => place(new T.Vector3(540, -2, z), new T.Vector3(-1, 0, 0))), 0.14));
    [[640, -190, 0.4], [760, 120, 1.9], [600, 330, 2.6]].forEach(([x, z, a]) => out.push(...stamp(ship(r), [place(new T.Vector3(x, -1, z), new T.Vector3(Math.sin(a), 0, Math.cos(a)))], 0.14)));
    return out;
  },
};

// ---------- Red Canyon ----------
const strata = (p) => painted({ a: p.rock[1], b: p.rock[2], d: p.rock[3], e: p.rock2[2], f: p.rock2[3] }, `
  float y = vAt.y + sin(vAt.x * .06) * 1.3 + sin(vAt.z * .05 + vAt.x * .02) * 1.5, k = fract(y / 17.);
  c = k < .22 ? a : k < .42 ? b : k < .5 ? f : k < .72 ? b : k < .84 ? d : e;`, { side: T.DoubleSide });
const cactus = (p, r) => {
  const c = p.cactus[3], h = 2.6 + r() * 1.6, out = [part(c, new T.CapsuleGeometry(0.42, h, 5, 10), { at: [0, h / 2, 0] })];
  for (const k of [-1, 1]) if (r() < 0.8) { const y = h * (0.35 + r() * 0.25), up = 0.8 + r() * 0.9; out.push(part(c, tube([[0, y, 0], [k * 0.8, y + 0.05, 0], [k * 1.05, y + 0.4, 0], [k * 1.05, y + up, 0]], 0.26)), part(c, ball(0.26, 2), { at: [k * 1.05, y + up, 0], rim: false })); }
  return r() < 0.5 ? [...out, part('#ff6fae', ball(0.22, 1), { at: [0, h + 0.42, 0] })] : out;
};
const boulder = (colour, cap) => (r) => { const w = 1.2 + r(), h = 0.8 + r() * 0.5, g = ball(1, 1), a = r() * 6; return [part(colour, g, { at: [0, h * 0.3, 0], scale: [w, h, 1.2 + r() * 0.8], rot: [0, a * 57, 8] }), ...(cap ? [part(cap, g, { at: [0, h * 0.62, 0], scale: [w * 0.86, h * 0.75, 1], rot: [0, a * 57, 8], rim: false })] : [])]; };
const balloon = ([a, b]) => [part(a, ball(5, 3), { at: [0, 11, 0], scale: [1, 1.08, 1] }), part(a, new T.CylinderGeometry(3.9, 1.1, 4.4, 20, 1, true), { at: [0, 5.9, 0] }), part('#a4603c', box(1.9, 1.4, 1.9), { at: [0, 0.7, 0] }), part('#ffd37a', ball(0.45, 1), { at: [0, 3.1, 0], glow: true, rim: false }),
  ...[0, 1, 2, 3].flatMap((k) => { const x = k & 1 ? 0.85 : -0.85, z = k & 2 ? 0.85 : -0.85; return [part('#6b4a3a', tube([[x, 1.2, z], [x * 1.1, 4, z * 1.1]], 0.06), { rim: false })]; }), ...[0, 30, 60, 90, 120, 150].map((d) => part(b, new T.TorusGeometry(5.02, 0.34, 4, 40), { at: [0, 11, 0], scale: [1, 1.08, 1], rot: [0, d, 0], rim: false }))];
const TUNNEL = [[40, -6], [34, 9], [26, 19], [12, 25], [-12, 25], [-26, 19], [-34, 9], [-40, -6]];
const canyon = {
  hills: 7, lamps: 60, ground: (p) => painted({ a: p.ground[2], b: p.ground[3], d: p.ground[1] }, PATCHES + ' c = mix(c, d, .55 * step(.93, sin(vAt.x * .11 + sin(vAt.z * .06) * 3.) * sin(vAt.z * .045)));'), bridge: () => false,
  sky: { sun: [-0.5, 0.13, -1], sunColour: '#fff0b8', stars: 0 },
  covered: (s, tr) => s > tr.data.tunnel[0] - 14 && s < tr.data.tunnel[1] + 14,
  dress(tr, p, r) {
    const rock = strata(p), [t0, t1] = tr.data.tunnel.map((s) => Math.round(s / tr.ds)), wx = tr.half + tr.curb + 1.4, out = [];
    // the tunnel: a vault inside, a butte outside, and a wall round each mouth
    const vault = Array.from({ length: 15 }, (_, k) => { const a = Math.PI * k / 14; return [-wx * Math.cos(a), -0.6 + 9.6 * Math.sin(a) ** 0.8]; });
    out.push(ribbon(tr, vault, t0, t1, painted({ a: p.rock[0], b: p.rock[1], lit: p.lamp[0] }, 'c = mix(a, b, step(.5, fract(s / 14.))); if (ax < 1.1 && fract(s / 10.) < .3) c = lit * 1.6;', { side: T.DoubleSide })), ribbon(tr, [...TUNNEL].reverse(), t0, t1, rock));
    const wall = new T.Shape(TUNNEL.map(([x, y]) => new T.Vector2(x, y)));
    wall.holes.push(new T.Path(vault.map(([x, y]) => new T.Vector2(x, y))));
    const face = new T.ExtrudeGeometry(wall, { depth: 2, bevelEnabled: false }).translate(0, 0, -1);
    for (const i of [t0, t1]) { const m = new T.Mesh(face, rock); m.applyMatrix4(place(tr.point(i * tr.ds), tr.forward(i * tr.ds))); out.push(m); }
    // a natural arch over the road, somewhere straight
    const s = [...Array(40)].map((_, k) => 300 + k * 4).sort((a, b) => Math.abs(tr.curve(a)) - Math.abs(tr.curve(b)))[0], g = new T.TorusGeometry(19, 5, 9, 30, Math.PI), q = g.attributes.position;
    for (let i = 0; i < q.count; i++) { const k = 1 + 0.07 * Math.sin(q.getX(i) * 0.5) + 0.05 * Math.sin(q.getY(i) * 0.7 + q.getZ(i)); q.setX(i, q.getX(i) * k); q.setY(i, q.getY(i) * k - 4); q.setZ(i, q.getZ(i) * 1.3); }
    g.computeVertexNormals();
    const arch = new T.Mesh(g, rock); arch.applyMatrix4(place(tr.point(s), tr.forward(s))); out.push(arch);
    [['#ff5f7a', '#fff3df'], ['#4fc3ff', '#ffe066'], ['#ffc94d', '#ff7a3d'], ['#8be36a', '#f4f0ff']].forEach((c, k) => out.push(...moving(balloon(c), 3, (i, t) => {
      const n = i * 4 + k, s = 60 + n * tr.length / 12, at = tr.world(s, (n & 1 ? 1 : -1) * (22 + (n * 7) % 26)); // slowly up and down, drifting round
      return place(at.add(new T.Vector3(Math.sin(t * 0.11 + n) * 8, 15 + (n * 5) % 17 + Math.sin(t * 0.35 + n * 2) * 2.5, Math.cos(t * 0.11 + n) * 8)), new T.Vector3(Math.sin(n), 0, Math.cos(n)), 1 + (n % 3) * 0.25);
    }, 0.1)));
    const mesa = () => ({ g: lump([[25, -14], [21, 3], [16.5, 8], [15.5, 24], [14, 27], [0, 28]], r), m: rock }), spire = () => ({ g: lump([[8, -10], [6, 3], [3.6, 9], [4.2, 24], [2.4, 29], [0, 30]], r, 16), m: rock });
    out.push(...scatter(tr, r, [mesa(), mesa(), mesa(), mesa()], 34, 40, 190, 29, { size: [0.7, 1.7] }), ...scatter(tr, r, [mesa(), mesa()], 22, 220, 480, 60, { size: [1.6, 3] }), ...scatter(tr, r, [spire(), spire(), spire()], 22, 18, 110, 11, { size: [0.6, 1.3] }));
    out.push(...scatter(tr, r, [1, 2, 3, 4, 5].map(() => cactus(p, r)), 110, 4, 34, 1.6), ...scatter(tr, r, [1, 2, 3].map(() => boulder(p.rock[2])(r)), 50, 4, 38, 3, { size: [0.6, 1.6] }));
    return out;
  },
};

// ---------- Neon Downtown ----------
const sign = (p, k) => {
  const [a, b] = [p.neon[k % 4], p.neon[(k + 1) % 4]], lit = (g, c, at, rot) => part(c, g, { at, rot, glow: true });
  const art = [[lit(new T.TorusGeometry(0.62, 0.12, 6, 20), a, [0, 6.9, 0.3]), lit(new T.TorusGeometry(0.28, 0.1, 6, 14), b, [0, 6.9, 0.3]), lit(box(1.5, 0.2, 0.1), b, [0, 5.3, 0.3]), lit(box(1.5, 0.2, 0.1), a, [0, 4.8, 0.3])],
    [0, 1, 2, 3].map((i) => lit(plate([[-0.7, 0.35], [0, -0.35], [0.7, 0.35], [0.7, 0], [0, -0.7], [-0.7, 0]], 0.1, 0.02), i & 1 ? b : a, [0, 4.8 + i * 0.8, 0.3], [90, 0, 0])),
    [lit(plate([[0.2, -1.6], [-0.7, 0.2], [-0.05, 0.2], [-0.3, 1.6], [0.7, -0.3], [0.05, -0.3]], 0.1, 0.02), a, [0, 6, 0.3], [90, 0, 0])]][k % 3];
  return [part(p.metal[1], box(0.3, 5, 0.3), { at: [0, 1.5, 0] }), part('#14111f', box(2, 4.4, 0.4), { at: [0, 6, 0] }), lit(box(2.2, 0.12, 0.5), b, [0, 8.25, 0]), lit(box(2.2, 0.12, 0.5), b, [0, 3.75, 0]), ...art];
};
const neon = {
  hills: 0, lamps: 36, ground: plain, bridge: (q) => q[1] > 3,
  sky: { sun: [0.5, 0.32, -1], sunColour: '#e9e2ff', glow: 0.35 },
  dress(tr, p, r) {
    const out = [flat(p, 0), city(tr, p, r, { count: 170, near: 17, spread: 80, high: [26, 74], power: 1.5, neon: true })], wx = tr.half + tr.curb;
    out.push(...scatter(tr, r, [0, 1, 2, 3, 4, 5].map((k) => sign(p, k)), 46, 3.5, 7, 1.8, { size: [0.9, 1.2], facing: true }));
    // flying cars: two streams above the road, one each way
    p.neon.forEach((c, k) => out.push(...moving([part('#2b2450', box(2.2, 0.8, 4.6)), part(c, box(1.5, 0.7, 2), { at: [0, 0.6, -0.2] }), part('#fff3c4', box(1.9, 0.25, 0.2), { at: [0, 0, 2.3], glow: true, rim: false }), part('#ff4a5e', box(1.9, 0.25, 0.2), { at: [0, 0, -2.3], glow: true, rim: false }), part(c, box(2.5, 0.12, 4), { at: [0, -0.5, 0], glow: true, rim: false })], 9, (i, t) => {
      const n = i * 4 + k, way = n & 1 ? 1 : -1, s = n * tr.length / 36 + way * t * 24 + tr.length * 99;
      return place(tr.world(s, way * 5).setY(24 + way * 3 + Math.sin(t * 0.8 + n) * 0.6), tr.forward(s).multiplyScalar(way), 1.15);
    })));
    // rings of light to drive through, on flat road away from the crossing
    let last = -200;
    const rings = [];
    for (let s = 150; s < tr.length - 60; s += 10) {
      const i = Math.round(s / tr.ds), at = tr.point(s);
      if (s - last < 260 || at.y > 0.6 || tr.gates.some((g) => Math.abs(tr.ahead(g.s, s)) < 50) || tr.a.some((q, j) => Math.min(Math.abs(i - j), tr.n - Math.abs(i - j)) > 40 && Math.hypot(q[0] - at.x, q[2] - at.z) < 40)) continue;
      last = s;
      for (let k = 0; k < 3; k++) rings.push([s + k * 5, p.neon[(rings.length / 3 | 0) % 4]]);
    }
    for (const c of p.neon) out.push(...stamp([part(c, new T.TorusGeometry(wx + 1.6, 0.17, 6, 40, Math.PI), { at: [0, -0.8, 0], glow: true })], rings.filter((q) => q[1] === c).map(([s]) => place(tr.point(s), tr.forward(s)))));
    return out;
  },
};

// ---------- Frost Pass ----------
const pine = (p, r) => {
  const h = 5.5 + r() * 3, out = [part(p.trunk[2], new T.CylinderGeometry(0.28, 0.38, 2.4, 7), { at: [0, 0.4, 0] })];
  for (let k = 0; k < 3; k++) { const w = 2.1 - k * 0.5, y = 1.2 + k * h * 0.25, t = h * 0.42; out.push(part(p.leaf[2 + (k > 1)], new T.ConeGeometry(w, t, 9), { at: [0, y + t / 2, 0], rot: [0, k * 25, 0] }), part(p.snow[3], new T.ConeGeometry(w * 0.6, t * 0.56, 9), { at: [0, y + t * 0.76, 0], rot: [0, k * 25, 0], rim: false })); }
  return out;
};
const cabin = (p, k) => [part(['#a4603c', '#8d4b3a', '#b5774a'][k], box(6, 3.4, 5), { at: [0, 1.4, 0] }), part('#6d3b2e', box(1.2, 2.2, 0.2), { at: [1.4, 0.9, 2.5], rim: false }), part('#ffd37a', box(1.3, 1.1, 0.1), { at: [-1.2, 1.7, 2.52], glow: true }), part('#ffd37a', box(0.1, 1.1, 1.3), { at: [-3.02, 1.7, 0], glow: true }),
  ...[-1, 1].map((x) => part(p.snow[4], box(4.6, 0.6, 6.4), { at: [x * 1.75, 4.1, 0], rot: [0, 0, x * -36] })), part('#6b6478', box(0.8, 2, 0.8), { at: [1.8, 5, -1] }), part(p.snow[4], box(1, 0.3, 1), { at: [1.8, 6.1, -1], rim: false })];
function snowfall() { // slow snow that surrounds whichever camera is drawing
  const n = 700, a = new Float32Array(n * 3).map(() => Math.random() * 60), g = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(a, 3));
  const m = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { time: { value: 0 }, eye: { value: new T.Vector3() }, big: { value: 1 } },
    vertexShader: 'uniform float time, big; uniform vec3 eye; varying float far; void main() { vec3 q = position + vec3(sin(time * .5 + position.y) * 1.2, -time * 2.2, time * .6); q = mod(q - eye, 60.) - 30. + eye; vec4 v = viewMatrix * vec4(q, 1.); far = smoothstep(30., 18., -v.z) * smoothstep(2., 6., -v.z); gl_PointSize = clamp(big * .1 / -v.z, 1., big * .012); gl_Position = projectionMatrix * v; }',
    fragmentShader: 'varying float far; void main() { float d = length(gl_PointCoord - .5); gl_FragColor = vec4(1., 1., 1., .8 * far * smoothstep(.5, .3, d)); }' });
  const o = new T.Points(g, m), size = new T.Vector2();
  o.frustumCulled = false;
  o.userData.tick = (t) => { m.uniforms.time.value = t; };
  o.onBeforeRender = (renderer, _, camera) => { m.uniforms.eye.value.copy(camera.position); m.uniforms.big.value = renderer.getDrawingBufferSize(size).y; m.uniformsNeedUpdate = true; };
  return o;
}

/** A cable car across the road: two towers, a cable, cabins that go over and come back. */
function lift(tr, p, s, k) {
  const side = tr.right(s), mid = tr.point(s), ends = [-1, 1].map((x) => { const at = mid.clone().addScaledVector(side, x * 85); at.y = Math.max(tr.land(at.x, at.z), mid.y) + 21; return at; });
  const along = ends[1].clone().sub(ends[0]), long = along.length(), cable = new T.Mesh(box(0.22, 0.22, 1).scale(1, 1, long), new T.MeshBasicMaterial({ color: '#3a3558' }));
  cable.position.copy(ends[0]).lerp(ends[1], 0.5); cable.lookAt(ends[1]);
  const tower = [part(p.metal[2], new T.CylinderGeometry(0.7, 1.3, 40, 10), { at: [0, -20, 0] }), part(p.metal[2], box(1, 1, 5), { at: [0, 0.2, 0] }), part('#ff5f7a', ball(1, 2), { at: [0, 1.4, 0] })];
  const cabin = ['#ff5f7a', '#ffc94d', '#4fc3ff'].map((c) => [part('#3a3558', box(0.2, 2.6, 0.2), { at: [0, -1.2, 0], rim: false }), part(c, box(3, 2.6, 4), { at: [0, -3.8, 0] }), part('#bff1ff', box(3.1, 1.1, 3), { at: [0, -3.4, 0], rim: false }), part('#fffaf3', box(3.2, 0.3, 4.2), { at: [0, -2.4, 0], rim: false })]);
  return [cable, ...stamp(tower, ends.map((at) => place(at, along.clone().setY(0)))), ...cabin.flatMap((c, i) => moving(c, 1, (_, t) => place(ends[0].clone().lerp(ends[1], 0.5 - 0.46 * Math.cos(t * 0.09 + i * 2.1 + k)), along.clone().setY(0))))];
}
const LAKE = [-590, -350, -120, 300]; // x0, x1, z0, z1
const frost = {
  hills: 10, lamps: 60, ground: (p) => painted({ a: p.ground[3], b: p.ground[4], d: p.ground[2] }, PATCHES + ' c = mix(c, d, .5 * step(.6, sin(vAt.x * .025 + sin(vAt.z * .03) * 2.) * sin(vAt.z * .021)));'),
  sky: { sun: [0.6, 0.17, -1], sunColour: '#fff6dc', stars: 0 },
  bridge: (q) => q[0] > LAKE[0] + 30 && q[0] < LAKE[1] - 30 && q[2] > LAKE[2] + 30 && q[2] < LAKE[3] - 30,
  dip(x, z, y) { const inside = Math.min(x - LAKE[0], LAKE[1] - x, z - LAKE[2], LAKE[3] - z) / 42, k = Math.min(Math.max(inside, 0), 1); return y + (-6 - y) * k * k * (3 - 2 * k); },
  dress(tr, p, r) {
    const ice = new T.Mesh(new T.PlaneGeometry(LAKE[1] - LAKE[0], LAKE[3] - LAKE[2]).rotateX(-Math.PI / 2), painted({ a: p.water[2], b: p.water[3], w: p.water[4] }, `
      c = mix(a, b, step(.2, sin(vAt.x * .05 + sin(vAt.z * .04) * 2.) + sin(vAt.z * .06)));
      vec2 q = vAt.xz * .035; float k = min(abs(sin(q.x * 2.1 + sin(q.y * 1.7) * 1.4)), abs(sin(q.y * 1.9 + sin(q.x * 2.3) * 1.2))); c = mix(w, c, smoothstep(.012, .03, k));`));
    ice.position.set((LAKE[0] + LAKE[1]) / 2, -2, (LAKE[2] + LAKE[3]) / 2);
    const stone = painted({ a: p.rock[2], b: p.rock[3], snow: p.snow[3] }, 'float y = vAt.y + sin(vAt.x * .16 + sin(vAt.z * .1)) * 5. + sin(vAt.z * .21) * 4.; c = mix(a, b, step(.5, fract(y / 23.))); c = mix(c, snow, step(52., y));');
    const peak = () => ({ g: lump([[62, -20], [44, 14], [27, 48], [13, 78], [5, 96], [0, 100]], r, 22, 0.1), m: stone }), dry = (at) => tr.land(at.x, at.z) > -1.5;
    return [ice, ...scatter(tr, r, [peak(), peak(), peak(), peak()], 26, 110, 460, 62, { size: [0.7, 1.7], ok: dry }), ...scatter(tr, r, [1, 2, 3, 4, 5].map(() => pine(p, r)), 230, 3.5, 60, 2.6, { ok: dry }),
      ...scatter(tr, r, [1, 2, 3].map(() => boulder(p.rock[3], p.snow[4])(r)), 36, 4, 34, 3, { ok: dry }), ...scatter(tr, r, [0, 1, 2].map((k) => cabin(p, k)), 14, 12, 30, 7, { size: [0.95, 1.2], ok: dry }), ...[260, 1000, 1750].flatMap((s, k) => lift(tr, p, s, k)), snowfall()];
  },
};

export const PLACES = { 'Night Harbor': harbor, 'Red Canyon': canyon, 'Neon Downtown': neon, 'Frost Pass': frost };
