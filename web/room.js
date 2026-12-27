// The garage's room: floor, back wall and one huge window. Outside is the chosen track itself, drawn first by its own camera.
// A shutter covers the window while another track is being built.
import * as T from './vendor/three.module.js';
import { lights, model, part } from './kit.js';
import { buildTrack, box, clamp, lerp, UP } from './track.js';

// Where the garage stands on each track: metres along the road, to the right, above it; turned right (degrees); the light it lets in.
const SPOTS = [[790, 4, 3.4, 0, '#ffe0c8'], [222, -3, 3.4, 0, '#ffd2b0'], [92, 2, 3.4, 0, '#d9c8ff'], [1112, 3, 4, 0, '#eef4ff']];
const flat = (color) => new T.MeshBasicMaterial({ color });

export function makeRoom(scene, light, load) {
  const beam = flat('#3a2f5c'), wall = flat('#5a4a86'), low = flat('#4c3d75'), edge = flat('#fffaf3');
  const slab = (mat) => { const m = new T.Mesh(box(1, 1, 1), mat); scene.add(m); return m; };
  const set = (m, x0, x1, y0, y1, z, deep = 0.6) => { m.position.set((x0 + x1) / 2, (y0 + y1) / 2, z); m.scale.set(x1 - x0, y1 - y0, deep); };
  const floor = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), flat('#6a5a94')), stripe = slab(flat('#ffc94d'));
  scene.add(floor);
  const under = slab(low), left = slab(wall), right = slab(wall), top = slab(beam), sill = slab(edge), bars = [slab(beam), slab(beam)];
  const shutter = model(Array.from({ length: 14 }, (_, k) => part(k & 1 ? '#8f84b8' : '#7d71a8', box(1, 1 / 14, 1), { at: [0, (k + 0.5) / 14, 0] })), 0);
  const tyres = (n) => model(Array.from({ length: n }, (_, k) => [part(k & 1 ? '#5b5280' : '#4a4269', new T.TorusGeometry(0.75, 0.34, 10, 24), { at: [k % 2 * 0.12, 0.34 + k * 0.62, 0], rot: [90, 0, 0] }), part('#cfc8e6', new T.CylinderGeometry(0.42, 0.42, 0.3, 16), { at: [k % 2 * 0.12, 0.34 + k * 0.62, 0], rim: false })]).flat(), 0.05);
  const chest = model([part('#ff5f7a', box(3, 2.4, 1.4), { at: [0, 1.5, 0] }), ...[0.75, 1.5, 2.25].map((y) => part('#fffaf3', box(2.2, 0.14, 0.1), { at: [0, y, 0.74], rim: false })), ...[-1.1, 1.1].map((x) => part('#2b2440', box(0.4, 0.5, 0.6), { at: [x, 0.1, 0], rim: false })), part('#4fc3ff', box(1.2, 0.6, 0.8), { at: [-0.5, 3, 0] })], 0.05);
  const stacks = [tyres(4), tyres(2)];
  scene.add(shutter, chest, ...stacks);

  const eye = new T.PerspectiveCamera(46, 1, 0.5, 2000);
  let want = 0, shown = 0, busy = false, open = 0, world = null, hole = [0, 1];
  async function swap() {
    busy = true;
    const n = want;
    try {
      const data = await load(n);
      world?.scene.traverse((o) => { o.geometry?.dispose(); if (o.isInstancedMesh) o.dispose(); });
      const outside = new T.Scene();
      world = { scene: outside, ...buildTrack(outside, data) };
      const [s, x, y, turn, tint] = SPOTS[n - 1], tr = world.track;
      eye.position.copy(tr.world(s, x, y));
      eye.lookAt(eye.position.clone().add(tr.forward(s).applyAxisAngle(UP, -turn * Math.PI / 180)).addScaledVector(UP, -0.13)); // a little down, so the skyline is in the middle of the window
      world.dome.position.copy(eye.position);
      light.color.set(tint);
      shown = n;
    } catch (e) { console.error(e); await new Promise((r) => setTimeout(r, 2000)); } // the shutter stays down, then it tries again
    busy = false;
  }
  return {
    show(n) { want = n; },
    get shown() { return open > 0.99 ? shown : 0; },
    /** Fit the room to what the camera sees; back = where the wall stands. */
    fit(camera, back) {
      const { y } = camera.position, dist = camera.position.z - back, tan = Math.tan(camera.fov * Math.PI / 360), w = dist * tan * camera.aspect, k = dist / 26; // k: how much bigger than on a wide screen with one player
      const roof = y + dist * Math.tan(camera.fov * Math.PI / 360 + camera.rotation.x), post = Math.min(w * 0.05, 1.2 * k), foot = 0.9 * k, wide = w - post, high = roof - 0.35 * k; // rotation.x is negative: the camera looks down
      set(under, -w * 1.2, w * 1.2, -0.4, foot, back); set(sill, -wide - 0.1, wide + 0.1, foot - 0.12 * k, foot + 0.12 * k, back + 0.4, 1);
      set(left, -w * 1.2, -wide, foot, roof * 1.2, back); set(right, wide, w * 1.2, foot, roof * 1.2, back); set(top, -w * 1.2, w * 1.2, high, roof * 1.3, back + 0.1);
      bars.forEach((b, i) => { const x = (i * 2 - 1) * wide / 3; set(b, x - 0.1 * k, x + 0.1 * k, foot, roof * 1.2, back + 0.1, 0.3); });
      floor.position.set(0, -0.4, back + dist / 2); floor.scale.set(w * 2.6, 1, dist * 1.2);
      set(stripe, -w * 1.2, w * 1.2, -0.39, -0.37, back + 1.6 * k, 0.5 * k);
      shutter.scale.set(wide * 2, high - foot, 0.2); shutter.position.set(0, foot, back - 0.3); hole = [foot, high];
      const size = 0.85 * k, prop = (o, x) => { o.position.set(x, -0.4, back + 1.5 * size); o.scale.setScalar(size); };
      prop(chest, -w * 0.8); prop(stacks[0], w * 0.86); prop(stacks[1], w * 0.86 - 2.1 * size);
      const small = camera.aspect < 1; chest.visible = stacks[1].visible = !small;
      eye.aspect = camera.aspect; eye.fov = clamp(46 + (1.3 - camera.aspect) * 14, 46, 58); eye.updateProjectionMatrix();
    },
    draw(renderer, camera, dt, t) {
      const ready = want === shown;
      open = clamp(open + (ready ? 1 : -1) * dt / (ready ? 0.7 : 0.35), 0, 1);
      if (!ready && open === 0 && !busy) swap();
      shutter.position.y = lerp(hole[0], hole[1], open * open * (3 - 2 * open)); // it rolls up behind the top beam
      shutter.visible = open < 1;
      if (world && open > 0) { for (const o of world.alive) o.userData.tick(t); renderer.render(world.scene, eye); } else renderer.clear();
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(scene, camera);
      renderer.autoClear = true;
    },
  };
}
