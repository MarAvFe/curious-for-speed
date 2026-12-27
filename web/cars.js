// The cars, as code. Open gallery.html while you edit this file.
// A car is a side outline [forward, up] pulled across its width with round edges, then pinched in at the ends and the top.
// The spider webs are painted by the shader, so they follow every curve and stay sharp however close the camera is.
import * as T from './vendor/three.module.js';
import { toCreasedNormals, mergeGeometries } from './vendor/BufferGeometryUtils.js';
import { toon, steps, part, geometries, outline, rimMat, ball, turn, both, v2 } from './kit.js';

const INK = '#231f33', GLASS = '#41668f', SHINE = '#b9e2f7', TYRE = '#2b2836', RIM = '#d9d7e6', CHROME = '#c9c8d8';
export const LIVERIES = [ // paint, web
  ['#ff9226', '#1d1826'], ['#403c52', '#f4f2ff'], ['#ef3d45', '#1d1826'], ['#6ad84f', '#1d1826'], ['#3b86f2', '#ffffff'], ['#9a5bea', '#c9ffe6'],
];
export const PLAIN = ['#e9e4da', '#e2c04e', '#8fb3c9', '#c98d8d']; // traffic: no webs, so racers stand out

// top: outline from tail to nose. cab: the glass house [front base, front top, rear top, rear base]. low: underside height.
// wheel: [radius, width, front, rear]. web: [bonnet centre, boot centre] along the car (+ = back).
export const SHAPES = [
  { name: 'stinger', w: 1.98, low: 0.26, wheel: [0.37, 0.36, 1.38, -1.38], web: [-1.5, 1.8], spoiler: 1.02,
    top: [[-2.2, 0.5], [-2.26, 0.82], [-1.8, 0.97], [-0.6, 0.93], [0.7, 0.87], [1.4, 0.86], [2.0, 0.7], [2.28, 0.48], [2.28, 0.36]], cab: [[0.85, 0.79], [0.0, 1.27], [-0.85, 1.29], [-1.75, 0.86]] },
  { name: 'brute', w: 2.04, low: 0.32, wheel: [0.42, 0.4, 1.42, -1.38], web: [-1.4, 1.95], scoop: true,
    top: [[-2.22, 0.5], [-2.3, 0.95], [-1.8, 1.08], [-0.5, 1.02], [1.0, 1.02], [1.95, 0.96], [2.28, 0.8], [2.28, 0.46]], cab: [[0.5, 0.94], [-0.15, 1.5], [-1.0, 1.51], [-1.75, 0.98]] },
  { name: 'hatch', w: 1.84, low: 0.32, wheel: [0.4, 0.3, 1.18, -1.2], web: [-1.35, 1.6],
    top: [[-1.88, 0.5], [-1.95, 1.0], [-1.4, 1.1], [0.2, 1.04], [1.1, 0.98], [1.7, 0.82], [1.94, 0.6], [1.92, 0.42]], cab: [[1.12, 0.9], [0.4, 1.66], [-1.35, 1.68], [-1.86, 1.0]] },
  { name: 'pickup', w: 2.06, low: 0.5, wheel: [0.5, 0.4, 1.5, -1.45], web: [-1.6, 1.6], bed: [-2.15, -0.95, 1.2],
    top: [[-2.36, 0.68], [-2.42, 1.1], [-2.2, 1.24], [-0.8, 1.24], [1.0, 1.22], [1.95, 1.14], [2.38, 0.92], [2.38, 0.62]], cab: [[1.1, 1.14], [0.5, 1.94], [-0.5, 1.96], [-0.8, 1.16]] },
  { name: 'van', w: 2.02, low: 0.4, wheel: [0.44, 0.34, 1.5, -1.5], web: [-1.95, 2.1],
    top: [[-2.3, 0.6], [-2.38, 1.2], [-2.1, 1.3], [0.5, 1.28], [1.55, 1.24], [2.2, 1.0], [2.36, 0.72], [2.34, 0.5]], cab: [[1.85, 1.14], [1.1, 2.16], [-2.05, 2.2], [-2.3, 1.2]] },
  { name: 'bubble', w: 1.84, low: 0.3, wheel: [0.38, 0.32, 1.02, -1.02], web: [-1.2, 1.4],
    top: [[-1.62, 0.5], [-1.74, 0.9], [-1.35, 1.14], [-0.3, 1.12], [0.8, 1.06], [1.42, 0.88], [1.72, 0.62], [1.68, 0.42]], cab: [[1.08, 0.96], [0.5, 1.68], [-0.5, 1.8], [-1.45, 1.06]], round: true },
  { name: 'jeep', w: 2.0, low: 0.68, wheel: [0.58, 0.44, 1.32, -1.32], web: [-1.45, 1.6], spare: true,
    top: [[-2.02, 0.84], [-2.08, 1.3], [-1.9, 1.42], [-0.4, 1.4], [1.1, 1.4], [1.85, 1.34], [2.08, 1.16], [2.06, 0.8]], cab: [[1.05, 1.32], [0.78, 2.14], [-1.75, 2.16], [-1.94, 1.34]] },
  { name: 'monster', w: 1.94, low: 1.06, wheel: [0.76, 0.62, 1.4, -1.4], web: [-1.4, 1.5], bed: [-1.95, -0.85, 1.86],
    top: [[-2.1, 1.3], [-2.16, 1.74], [-1.95, 1.9], [-0.7, 1.9], [0.9, 1.88], [1.7, 1.8], [2.1, 1.58], [2.1, 1.28]], cab: [[1.0, 1.8], [0.45, 2.56], [-0.5, 2.58], [-0.78, 1.82]] },
];

/** Pull a [forward, up] outline across the car; bend(z, y) says how wide it is there (1 = full). */
function pull(shape, width, round, bend) {
  const g = new T.ExtrudeGeometry(shape, { depth: width - round * 2, bevelThickness: round, bevelSize: round, bevelOffset: -round, bevelSegments: 5, curveSegments: 14 });
  g.translate(0, 0, round - width / 2).rotateY(Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * bend(p.getZ(i), p.getY(i)));
  return toCreasedNormals(g, 0.75);
}

function bodyShape(m) {
  const [r, , f, b] = m.wheel, R = r + 0.05, drop = m.low - r, a = Math.sqrt(Math.max(R * R - drop * drop, 0)), t = Math.atan2(drop, a);
  const s = new T.Shape([new T.Vector2(m.top[0][0], m.low), ...new T.SplineCurve(v2(m.top)).getPoints(44)]);
  s.lineTo(m.top.at(-1)[0] - 0.06, m.low);
  if (R > Math.abs(drop)) for (const c of [f, b]) { s.lineTo(c + a, m.low); s.absarc(c, r, R, t, Math.PI - t, false); }
  s.closePath();
  return s;
}

const cache = new Map();
function build(i) {
  if (cache.has(i)) return cache.get(i);
  const m = SHAPES[i], [r, tw, f, b] = m.wheel, half = m.top.reduce((k, p) => Math.max(k, Math.abs(p[0])), 0);
  const belt = m.cab[0][1], roofY = Math.max(m.cab[1][1], m.cab[2][1]), tall = roofY - belt;
  const pinch = (z) => 1 - (m.round ? 0.3 : 0.17) * Math.abs(z / half) ** 4;
  const cabIn = (z, y) => (0.9 - 0.2 * Math.max(0, (y - belt) / tall)) * (1 - 0.06 * Math.abs(z / half) ** 2);
  const cab = new T.Shape(new T.SplineCurve(v2([[m.cab[3][0] - 0.05, belt - 0.1], ...[...m.cab].reverse(), [m.cab[0][0] + 0.05, belt - 0.1]])).getPoints(36));
  cab.closePath();
  // roof: the top slice of the cabin, a touch bigger, in paint
  const lid = new T.SplineCurve(v2([...m.cab].reverse())).getPoints(60).filter((p) => p.y > roofY - 0.13);
  const roof = new T.Shape([...lid.map((p) => new T.Vector2(p.x, p.y + 0.035)), ...lid.map((p) => new T.Vector2(p.x, p.y - 0.03)).reverse()]);
  roof.closePath();
  const pillarAt = (m.cab[1][0] + m.cab[2][0]) / 2;
  const pillar = new T.Shape(v2([[pillarAt - 0.07, belt - 0.05], [pillarAt + 0.09, belt - 0.05], [pillarAt + 0.06, roofY - 0.03], [pillarAt - 0.06, roofY - 0.03]]));
  const paint = mergeGeometries([
    part('#ffffff', pull(bodyShape(m), m.w, 0.17, (z, y) => pinch(z) * (1 - 0.09 * Math.max(0, y - m.low - 0.3)))),
    part('#ffffff', pull(roof, m.w + 0.03, 0.03, cabIn)),
    part('#ffffff', pull(pillar, m.w + 0.035, 0.02, cabIn)),
  ]);

  const nose = m.top.at(-1), tail = m.top[1], w = m.w / 2, zn = -nose[0], zt = -tail[0], yn = nose[1] + (m.low < 0.3 ? 0.13 : 0.2), yt = tail[1] - 0.12;
  const box = (x, y, z) => new T.BoxGeometry(x, y, z);
  const rest = [
    part(GLASS, pull(cab, m.w, 0.1, cabIn), { rim: false }),
    part(INK, box(m.w * 0.6, 0.42, half * 1.64), { at: [0, m.low + 0.23, 0], rim: false }), // what you see through the wheel arches
    part(INK, box(m.w * 0.5, 0.14, 0.12), { at: [0, yn - 0.1, zn + 0.02], rim: false }), // grille
    part(CHROME, box(m.w * 0.72, 0.13, 0.16), { at: [0, m.low + 0.1, zn + 0.02] }),
    part(CHROME, box(m.w * 0.76, 0.14, 0.16), { at: [0, m.low + 0.1, zt - 0.02] }),
    part('#f2efe6', box(0.5, 0.17, 0.05), { at: [0, m.low + 0.33, zt + 0.0], rim: false }), // number plate, no number
    // a stripe of light across the windscreen and the back window
    ...[[m.cab[0], m.cab[1]], [m.cab[3], m.cab[2]]].map(([lo, hi], k) => part(SHINE, box(0.13, Math.hypot(hi[0] - lo[0], hi[1] - lo[1]) * 0.55, 0.02),
      { at: [-0.32, (lo[1] + hi[1]) / 2 + 0.02, -(lo[0] + hi[0]) / 2 + (k ? 0.045 : -0.045)], rot: [Math.atan2(hi[0] - lo[0], hi[1] - lo[1]) * -180 / Math.PI, 0, -14], rim: false })),
    ...both((x) => [
      part(INK, turn([[0, -0.2], [0.085, -0.2], [0.085, 0.1], [0.05, 0.1], [0, 0.02]], 10), { at: [x * w * 0.52, m.low + 0.02, zt + 0.02], rot: [90, 0, 0], rim: false }),
      part('#ffffff', ball(0.13, 2), { at: [x * (w * 0.96), belt + 0.12, -m.cab[0][0] + 0.32], scale: [0.9, 0.7, 0.6] }),
    ]),
  ];
  if (m.spoiler) rest.push(part(INK, box(m.w * 0.94, 0.07, 0.4), { at: [0, m.spoiler + 0.24, zt - 0.22], rot: [-6, 0, 0] }), ...both((x) => [part(INK, box(0.07, 0.32, 0.22), { at: [x * w * 0.62, m.spoiler + 0.06, zt - 0.28] })]));
  if (m.scoop) rest.push(part(INK, ball(1, 3), { at: [0, 1.06, -1.2], scale: [0.34, 0.2, 0.48] }));
  if (m.bed) rest.push(part(INK, box(m.w * 0.7, 0.16, m.bed[1] - m.bed[0]), { at: [0, m.bed[2], -(m.bed[0] + m.bed[1]) / 2], rim: false }));
  if (m.spare) rest.push(...wheelParts(0.42, 0.24, [0, 1.28, zt + 0.1], 90));
  if (m.name === 'monster') rest.push(...both((x) => [part('#ffcf4a', box(0.09, 0.5, 0.09), { at: [x * 0.4, 0.95, f * -0.9], rot: [0, 0, x * 24] }), part('#ffcf4a', box(0.09, 0.5, 0.09), { at: [x * 0.4, 0.95, b * -0.9], rot: [0, 0, x * 24] })]));
  const lit = both((x) => [
    part('#fff6cf', ball(1, 3), { at: [x * w * 0.62, yn + 0.05, zn + 0.1], scale: [0.21, m.low < 0.3 ? 0.09 : 0.16, 0.14], glow: true }),
    part('#ff3b4e', ball(1, 3), { at: [x * w * 0.6, yt, zt - 0.03], scale: [0.25, 0.09, 0.08], glow: true }),
  ]);
  const blink = both((x) => [zn + 0.28, zt - 0.2].map((z) => part('#ffb021', ball(0.12, 2), { at: [x * w * 0.9, yt, z], glow: true })));
  const axle = geometries(both((x) => wheelParts(r, tw, [x * (w - tw * 0.36), 0, 0], 0, x)), 0.035);
  const made = { m, paint, edge: outline(paint, 0.035), rest: geometries([...rest, ...lit], 0.03), axle, blink: mergeGeometries(blink), back: [w * 0.52, m.low + 0.02, zt + 0.1] };
  cache.set(i, made);
  return made;
}
function wheelParts(r, w, at, turnY, side = 1) { // the bolts are off-centre dots so you can see it spin
  const wheel = turn([[0, -w / 2], [r * 0.8, -w / 2], [r, -w * 0.3], [r, w * 0.3], [r * 0.8, w / 2], [0, w / 2]], 24), rot = turnY ? [90, 0, 0] : [0, 0, 90];
  const out = (k) => (turnY ? [at[0], at[1], at[2] + k] : [at[0] + side * k, at[1], at[2]]);
  return [part(TYRE, wheel, { at, rot }), part(RIM, new T.CylinderGeometry(r * 0.6, r * 0.6, 0.04, 20), { at: out(w / 2), rot, rim: false }),
    ...[0, 1, 2, 3, 4].map((k) => { const a = k * 1.2566, p = out(w / 2 + 0.02), c = Math.cos(a) * r * 0.36, s = Math.sin(a) * r * 0.36;
      return part('#6f6b85', new T.CylinderGeometry(r * 0.13, r * 0.13, 0.03, 8), { at: turnY ? [p[0] + c, p[1] + s, p[2]] : [p[0], p[1] + c, p[2] + s], rot, rim: false }); })];
}

// ---------- paint ----------
const paints = new Map();
function paintFor(shape, colour, web) {
  const key = `${shape}/${colour}/${web}`;
  if (paints.has(key)) return paints.get(key);
  const m = new T.MeshToonMaterial({ color: colour, gradientMap: steps }), s = SHAPES[shape];
  const uni = { ink: { value: new T.Color(web ?? colour) }, hood: { value: s.web[0] }, boot: { value: s.web[1] }, mid: { value: s.top[1][1] * 0.62 + s.low * 0.38 }, low: { value: s.low }, on: { value: web ? 1 : 0 } };
  m.onBeforeCompile = (k) => {
    Object.assign(k.uniforms, uni);
    k.vertexShader = 'varying vec3 vAt, vOut;\n' + k.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vAt = position; vOut = normal;');
    k.fragmentShader = `uniform vec3 ink; uniform float hood, boot, mid, low, on; varying vec3 vAt, vOut;
      float line(float d, float w) { float a = max(fwidth(d), .0005); return 1. - smoothstep(w - a, w + a, d); }
      float web(vec2 p, float spokes, float gap, float reach) { // straight spokes, threads sagging between them
        float r = length(p), f = fract(atan(p.y, p.x) / 6.28318 * spokes + .25), k = abs(f - .5) * 2.;
        float spoke = r * sin((1. - k) * 3.14159 / spokes), ring = r * (1. + .24 * (1. - (2. * f - 1.) * (2. * f - 1.)));
        float thread = abs(fract(ring / gap + .5) - .5) * gap;
        float a = max(line(spoke, .021), line(thread, .017) * step(gap * .5, ring));
        return a * (1. - smoothstep(reach * .92, reach, r));
      }\n` + k.fragmentShader.replace('#include <color_fragment>', `
        if (on > .5) {
          vec3 n = abs(vOut); float w;
          if (n.y > .55) w = vAt.z < 0. ? web(vec2(vAt.x, vAt.z - hood), 10., .27, 1.25) : web(vec2(vAt.x, vAt.z - boot), 9., .25, 1.15);
          else if (n.z > n.x) w = web(vec2(vAt.x, vAt.y - mid), 10., .23, 1.2);
          else w = web(vec2(vAt.z - boot * .62, vAt.y - mid - .28), 12., .27, 1.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, ink, w);
        }
        diffuseColor.rgb *= mix(.42, 1., smoothstep(low + .1, low + .115, vAt.y));`);
  };
  m.customProgramCacheKey = () => 'paint';
  paints.set(key, m);
  return m;
}
const edgeMat = new T.MeshBasicMaterial({ color: '#241c3c', side: T.BackSide });
const black = new T.MeshBasicMaterial({ color: '#0d0a16' }), flameMat = new T.MeshBasicMaterial({ color: '#8fe9ff', transparent: true, opacity: 0.9, fog: false });
const shade = new T.MeshBasicMaterial({ color: '#0b0716', transparent: true, opacity: 0.42, depthWrite: false });
const flameShape = turn([[0, 0], [0.13, 0.08], [0.1, 0.5], [0, 1.1]], 10).rotateX(Math.PI / 2), shadeShape = new T.CircleGeometry(1, 24).rotateX(-Math.PI / 2);

/** livery: number = webbed racer, colour string = plain traffic, null = a car you haven't won yet (black). */
export function car(shape, livery) {
  const b = build(shape), root = new T.Group(), body = new T.Group(), locked = livery === null;
  const [colour, web] = typeof livery === 'number' ? LIVERIES[livery] : [livery ?? '#000000', null];
  body.add(new T.Mesh(b.paint, locked ? black : paintFor(shape, colour, web)), ...(locked ? [] : [new T.Mesh(b.edge, edgeMat)]), ...b.rest.map(([g, m]) => new T.Mesh(g, locked ? black : m)));
  const axles = [b.m.wheel[2], b.m.wheel[3]].map((z) => {
    const a = new T.Group().add(...b.axle.map(([g, m]) => new T.Mesh(g, locked ? black : m)));
    a.position.set(0, b.m.wheel[0], -z);
    return a;
  });
  const flames = [-1, 1].map((x) => { const f = new T.Mesh(flameShape, flameMat); f.position.set(b.back[0] * x, b.back[1], b.back[2]); f.visible = false; return f; });
  const blink = new T.Mesh(b.blink, glowPlain);
  blink.visible = false;
  body.add(...flames, blink);
  const shadow = new T.Mesh(shadeShape, shade);
  shadow.scale.set(b.m.w * 0.62, 1, Math.abs(b.m.top[1][0]) * 1.14);
  shadow.position.y = 0.05;
  root.add(shadow, body, ...axles);
  root.userData = { body, axles, flames, blink, r: b.m.wheel[0] };
  return root;
}
const glowPlain = new T.MeshBasicMaterial({ vertexColors: true, fog: false });
