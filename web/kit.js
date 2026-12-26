// Tools for making models out of code: shapes, parts, outlines, cartoon shading. Shared with rail-shooter (web/art.js there).
// 1 unit = 1 m, up = +Y, vehicles point to -Z.
import * as T from './vendor/three.module.js';
import { mergeGeometries, mergeVertices, toCreasedNormals } from './vendor/BufferGeometryUtils.js';

// ---------- materials: shading happens per pixel, so a curve stays a curve however few triangles it has ----------
export const steps = new T.DataTexture(new Uint8Array([70, 120, 215, 255]), 4, 1, T.RedFormat);
steps.needsUpdate = true;
export const toon = new T.MeshToonMaterial({ vertexColors: true, gradientMap: steps });
export const glow = new T.MeshBasicMaterial({ vertexColors: true, fog: false });
export const rimMat = new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide });

export function lights(scene, colour = '#ffffff') {
  const sun = new T.DirectionalLight(colour, 2.1);
  sun.position.set(-0.45, 0.8, 0.55);
  scene.add(sun, new T.HemisphereLight('#ffffff', '#a99ad0', 1.75)); // lilac from below keeps shadows soft, never black
}

// ---------- shapes ----------
export const v2 = (p) => p.map(([x, y]) => new T.Vector2(x, y));
export const ball = (r = 1, detail = 4) => new T.IcosahedronGeometry(r, detail);
/** Revolve [radius, height] points round Y, as a smooth curve through the points. */
export const turn = (points, seg = 20) => new T.LatheGeometry(
  new T.SplineCurve(v2(points)).getPoints(points.length * 3).map((p) => new T.Vector2(Math.max(p.x, 0), p.y)), seg);
/** A flat outline seen from above ([x, z] points) with rounded edges. */
export function plate(points, thick, round = thick * 0.45) {
  const g = new T.ExtrudeGeometry(new T.Shape(v2(points)), { depth: thick, bevelThickness: round, bevelSize: round, bevelSegments: 3 });
  g.translate(0, 0, -thick / 2).rotateX(Math.PI / 2);
  return toCreasedNormals(g, 0.7);
}
export const tube = (points, r) => new T.TubeGeometry(new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p))), 10, r, 6);

// ---------- parts -> model ----------
/** One coloured piece. opt: at [x,y,z], rot [deg,deg,deg], scale n | [x,y,z] (negative mirrors), glow, rim: false */
export function part(colour, geometry, opt = {}) {
  let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const { at = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = opt;
  const e = new T.Euler(...rot.map((d) => d * Math.PI / 180));
  g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(...at), new T.Quaternion().setFromEuler(e),
    new T.Vector3(...(Array.isArray(scale) ? scale : [scale, scale, scale]))));
  faceOutward(g);
  paint(g, colour);
  g.userData = opt;
  return g;
}

function paint(g, colour) {
  const c = new T.Color(colour), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new T.BufferAttribute(a, 3));
}

/** Mirroring and some shapes turn triangles inside out; put them right by the sign of the volume. */
export function faceOutward(g) {
  const p = g.attributes.position, n = g.attributes.normal;
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), m = new T.Vector3();
  g.computeBoundingBox();
  const o = g.boundingBox.getCenter(new T.Vector3());
  let vol = 0;
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i).sub(o); b.fromBufferAttribute(p, i + 1).sub(o); c.fromBufferAttribute(p, i + 2).sub(o);
    vol += a.dot(b.cross(c));
  }
  if (vol < 0) for (const at of [p, n]) for (let i = 0; i < p.count; i += 3) for (let k = 0; k < 3; k++) {
    const t = at.array[(i + 1) * 3 + k]; at.array[(i + 1) * 3 + k] = at.array[(i + 2) * 3 + k]; at.array[(i + 2) * 3 + k] = t;
  }
  let agree = 0;
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a);
    agree += b.cross(c).dot(m.fromBufferAttribute(n, i));
  }
  if (agree < 0) for (let i = 0; i < n.array.length; i++) n.array[i] *= -1;
}

/** Outline: the same shape, slightly fatter, dark, drawn from the inside. */
export function outline(g, width) {
  const w = new T.BufferGeometry();
  w.setAttribute('position', g.attributes.position.clone());
  const m = mergeVertices(w, 1e-3);
  m.computeVertexNormals();
  const p = m.attributes.position, n = m.attributes.normal;
  for (let i = 0; i < p.array.length; i++) p.array[i] += n.array[i] * width;
  const out = m.toNonIndexed(), dark = new T.Color().fromBufferAttribute(g.attributes.color, 0);
  dark.lerp(new T.Color('#2b2147'), 0.72);
  paint(out, dark);
  return out;
}

/** Merge parts into at most three meshes: shaded, glowing, outline. */
export function geometries(parts, rim = 0.07) {
  const solid = parts.filter((p) => !p.userData.glow), lit = parts.filter((p) => p.userData.glow);
  const rims = rim ? solid.filter((p) => p.userData.rim !== false).map((p) => outline(p, rim)) : [];
  return [[solid, toon], [lit, glow], [rims, rimMat]].filter(([l]) => l.length).map(([l, mat]) => [mergeGeometries(l), mat]);
}
export function model(parts, rim) {
  const o = new T.Group();
  for (const [g, m] of geometries(parts, rim)) o.add(new T.Mesh(g, m));
  return o;
}
/** Hang a moving piece on a model, e.g. a wing: base.userData.wingL.rotation.z = ... */
export function joint(base, name, at, parts, rim) {
  const j = model(parts, rim);
  j.position.set(...at);
  base.add(j);
  base.userData[name] = j;
}
export const both = (f) => [-1, 1].map(f).flat();

