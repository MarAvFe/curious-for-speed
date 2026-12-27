// One race. No page, no sound, no clock of its own: main.js draws it, test/bots.mjs drives it.
// step(dt, inputs) with one { x: -1..1, nitro: bool } per player. What happens is reported through on(name, value).
// Nobody can lose: bumps slow a car, nothing stops the race, and the podium is flat.
import * as T from './vendor/three.module.js';
import { car, SHAPES, LIVERIES, PLAIN } from './cars.js';
import { buildTrack, bird, clamp, lerp, mod, random } from './track.js';

const UP = new T.Vector3(0, 1, 0);
const CRUISE = 30, NITRO = 13, STEER = 11, DRIFT = 0.15; // m/s; DRIFT = how hard a bend pushes you outwards, so he leans into it
const HALF_W = 1, HALF_L = 2.3, LANES = [-6.75, -2.25, 2.25, 6.75];
const GRID = [[-6, -3], [-6, 3], [-16, -3], [-16, 3]]; // people start at the back
const TRAFFIC = [2, 4, 3]; // hatch, van, pickup
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const toward = (a, b, d) => (Math.abs(b - a) <= d ? b : a + Math.sign(b - a) * d);

export class Race {
  /** picks: one { shape, livery } per player, 1 to 4 */
  constructor(data, picks, { speed = 1, laps = data.laps, seed = 1, mine, follower = false, on = () => {} } = {}) {
    Object.assign(this, { on, laps, follower, gs: speed, t: 0, clock: 0, state: 'countdown', lights: 0, assist: 0, bumpTimes: [], bumps: 0, nearMisses: 0, leadT: 0, rng: random(seed) });
    this.scene = new T.Scene();
    Object.assign(this, buildTrack(this.scene, data));
    this.length = this.track.length;
    const free = LIVERIES.map((_, i) => (picks[0].livery + 1 + i) % 6).filter((l) => !picks.some((p) => p.livery === l)); // rivals wear colours nobody picked
    const rivals = 4 - picks.length;
    this.racers = GRID.map(([d, x], k) => {
      const mine = k - rivals, p = picks[mine] ?? { shape: [1, 0, 5][k % 3], livery: free[k % free.length] };
      return this.make({ ...p, kind: mine >= 0 ? 'player' : 'rival', who: mine, d, x, tx: x, cruise: CRUISE * speed, skill: [1, 0.97, 1.02, 1][k], lean: [-1.5, 1, 2][k % 3], paint: LIVERIES[p.livery][0], node: car(p.shape, p.livery) });
    });
    this.players = this.racers.slice(rivals);
    this.rivals = this.racers.slice(0, rivals);
    this.traffic = Array.from({ length: data.traffic }, (_, k) => {
      const v = (13 + this.rng() * 6) * speed, x = LANES[(this.rng() * 4) | 0];
      return this.make({ kind: 'traffic', who: -1, d: 80 + (this.length - 160) * k / data.traffic + this.rng() * 40 - 20, x, tx: x, cruise: v, speed: v, node: car(TRAFFIC[k % 3], PLAIN[((k / 3) | 0) % 4]) });
    });
    this.all = [...this.racers, ...this.traffic];
    this.birds = data.birds.flatMap((b) => [0, 1, 2, 3, 4].map((k) => {
      const node = bird();
      node.scale.setScalar(1.5);
      this.scene.add(node);
      return { node, c: this.track.world(b.s, b.x, b.y + k * 1.8), r: 10 + k * 3, phase: k * 1.3 + b.s };
    }));
    this.bits = Array.from({ length: 260 }, () => ({ life: 0, p: new T.Vector3(), v: new T.Vector3(), fall: 0, size: 1 }));
    this.bitMesh = new T.InstancedMesh(new T.IcosahedronGeometry(0.5, 1), new T.MeshBasicMaterial({ fog: false }), this.bits.length);
    this.bitMesh.frustumCulled = false;
    this.bits.forEach((_, i) => this.bitMesh.setColorAt(i, new T.Color('#fff')));
    this.scene.add(this.bitMesh);
    this.nextBit = 0;
    this.mine = mine ?? this.players.map((_, i) => i); // the players at this screen; the others watch on their own
    const watched = this.mine.map((i) => this.players[i]);
    if (watched.length === 3) watched.push(this.racers.find((r) => !watched.includes(r))); // the spare corner follows someone else
    this.views = watched.map((r) => ({ r, camera: new T.PerspectiveCamera(70, 16 / 9, 0.3, 1500), look: new T.Vector3(), t: 0 }));
    this.moveGates(0);
    this.all.forEach((r) => this.pose(r, 0));
    this.views.forEach((v) => this.follow(v, 0, true));
    this.drawBits(0);
  }
  make(o) {
    const r = { vx: 0, speed: 0, ix: 0, nitro: 1, boosting: false, wait: 0, wobble: 0, roll: 0, blinkT: 0, spin: 0, lap: 0, done: false, wasAhead: [], ...o };
    r.shape ??= 0;
    this.scene.add(r.node);
    return r;
  }
  s(r) { return mod(r.d, this.length); }

  // ---------------- one frame ----------------
  step(dt, inputs) {
    this.t += dt; this.clock += dt;
    const { players, rivals, all } = this;
    this.moveGates(dt);
    this.moveBirds();
    this.drawBits(dt);
    players.forEach((p, i) => { p.ix = toward(p.ix, inputs[i].x, dt / (Math.abs(inputs[i].x) > Math.abs(p.ix) ? 0.12 : 0.08)); }); // keys feel like a stick
    if (this.state === 'countdown') {
      const n = Math.min(Math.floor(this.t), 4);
      if (n > this.lights) { this.lights = n; this.on('light', n); }
      if (n === 4) {
        this.state = 'race';
        players.forEach((p, i) => { p.speed = (inputs[i].nitro ? 12 : 4) * this.gs; }); // nitro held through green = a rocket start
        rivals.forEach((r) => { r.speed = 6 * this.gs; });
      }
      all.forEach((r) => this.pose(r, dt));
      this.views.forEach((v) => this.follow(v, dt));
      return;
    }
    if (this.state === 'podium') { this.podiumStep(dt); return; }
    this.updateAssist(dt);
    players.forEach((p, i) => this.drive(p, inputs[i], dt));
    rivals.forEach((r) => this.driveRival(r, dt));
    this.driveTraffic(dt);
    this.collide(dt);
    for (const r of all) { r.wait -= dt; this.pose(r, dt); }
    if (this.state === 'race' && rivals.every((r) => players[0].d > r.d)) this.leadT += dt;
    for (const p of players) {
      if (p.done) continue;
      const lap = Math.floor(p.d / this.length);
      if (lap > p.lap && lap < this.laps) this.on('lap', p);
      p.lap = Math.max(lap, 0);
      if (p.d >= this.laps * this.length) {
        p.done = true; p.boosting = false;
        this.on('home', p);
        if (players.every((q) => q.done || q.away)) { this.state = 'finish'; this.endT = 0; this.shown = 0; this.on('finish'); }
      }
    }
    for (const v of this.views) if (v.r.done) this.swingRound(v, dt); else this.follow(v, dt);
    if (this.state === 'finish') {
      this.endT += dt;
      if (this.endT > 0.7 * (this.shown + 1) && this.shown < 6) {
        const p = players[this.shown++ % players.length], s = this.s(p);
        this.firework(this.track.world(s - 36, (this.rng() - 0.5) * 40, 16 + this.rng() * 10));
      }
      if (this.endT > 5.6) this.podium();
    }
  }

  drive(p, input, dt) {
    if (p.done || p.away) { p.boosting = false; this.driveRival(p, dt); p.speed = Math.min(p.speed, CRUISE * this.gs * 0.8); return; } // over the line, or its screen went away: cruise on by itself
    const was = p.boosting;
    p.boosting = input.nitro && p.nitro > (was ? 0.02 : 0.3); // once dry it waits for 30 %, so holding it for ever still gives bursts
    if (p.boosting && !was) this.on('nitro', p); else if (input.nitro && !p.pressed && !p.boosting) this.on('empty', p);
    p.pressed = input.nitro;
    const want = p.cruise + (p.boosting ? NITRO * this.gs : 0);
    if (p.boosting) p.nitro = Math.max(p.nitro - 0.28 * dt, 0);
    p.nitro = Math.min(p.nitro + 0.03 * dt, 1);
    p.speed = lerp(p.speed, want, ease(want > p.speed ? 0.9 : 2.2, dt));
    p.vx = lerp(p.vx, p.ix * STEER * clamp(p.speed / 18, 0.4, 1), ease(7, dt));
    this.move(p, dt, DRIFT * (1 - 0.6 * this.assist));
  }
  move(r, dt, drift) {
    const { track } = this, limit = track.limit;
    r.x += (r.vx - track.curve(this.s(r)) * r.speed * r.speed * drift) * dt;
    if (this.held(r, dt)) r.speed = 0; else r.d += r.speed * dt;
    if (Math.abs(r.x) > limit) {
      const side = Math.sign(r.x);
      r.x = side * limit; r.vx = -side * 1.5;
      r.speed *= 1 - 0.5 * dt; // scraping: a little slower, never stopped
      if (r.who >= 0) {
        this.on('scrape', r);
        if (this.rng() < 0.4) this.spray(r.node.position.clone().addScaledVector(track.right(this.s(r)), side).setY(r.node.position.y + 0.4), 1, 5, '#ffc46b', 0.35, 0.3);
      }
    }
  }
  /** Is a closed arm or barrier right in front of this car? */
  held(r, dt) {
    for (const g of this.gates) {
      const front = this.track.ahead(g.s, this.s(r)) - HALF_L;
      if (front < -0.2 || front > r.speed * dt + 0.5 || !this.blocked(g, r.x)) continue;
      if (r.speed > 6 && this.bumped(r) && r.who >= 0) this.countBump(r);
      return true;
    }
    return false;
  }
  blocked(g, x) {
    const w = HALF_W + 0.2;
    if (g.kind === 'cross') return (g.angle[0] < 0.6 && x - w < 0.3) || (g.angle[1] < 0.6 && x + w > -0.3);
    return Math.abs(x - g.cx) < g.width / 2 + w;
  }
  moveGates(dt) {
    for (const g of this.gates) {
      if (g.kind === 'cross') {
        const down = (this.clock % g.period) / g.period < 0.5 ? 0 : 1;
        if (down !== g.down) {
          g.down = down;
          if (this.players.some((p) => Math.abs(this.track.ahead(g.s, this.s(p))) < 140)) this.on('bell');
        }
        for (const k of [0, 1]) {
          g.angle[k] = toward(g.angle[k], k === down ? 0 : 1.35, 1.8 * dt);
          g.arms[k].rotation.z = g.angle[k];
          g.lamps[k].material.color.set(k === down ? '#ff3040' : '#4dff8f');
        }
      } else {
        g.cx = g.amp * Math.sin(2 * Math.PI * this.clock / g.period);
        g.node.position.copy(this.track.world(g.s, g.cx));
        g.node.lookAt(g.node.position.clone().add(this.track.forward(g.s)));
      }
    }
  }

  // ---------------- other drivers ----------------
  /** Where a car would like to be: the inside of the bend, round whatever is in the way. The good bot uses it too. */
  bestX(r, look = 40) {
    const { track } = this, s = this.s(r), limit = track.limit;
    const line = clamp(track.curve(s + 30) * 320, -5.5, 5.5) + (r.kind === 'rival' ? r.lean : 0);
    const near = this.all.filter((o) => { if (o === r || o.speed >= r.speed + 2) return false; const a = track.ahead(this.s(o), s); return a > 0 && a < look; });
    const gates = this.gates.map((g) => [g, track.ahead(g.s, s)]).filter(([, a]) => a > 0 && a < look + 20);
    let best = r.x, least = Infinity;
    for (let c of [line, r.x, ...LANES, r.x - 3.5, r.x + 3.5]) {
      c = clamp(c, -limit, limit);
      let cost = Math.abs(c - line) * 0.15 + Math.abs(c - r.x) * 0.1;
      for (const o of near) if (Math.abs(o.x - c) < 2.6) cost += 55 - 50 * track.ahead(this.s(o), s) / look;
      for (const [g, a] of gates) {
        if (g.kind === 'slide') { // aim for where the barrier will be, not where it is
          const cx = g.amp * Math.sin(2 * Math.PI * (this.clock + a / Math.max(r.speed, 5)) / g.period);
          if (Math.abs(c - cx) < g.width / 2 + 1.6) cost += 80;
        } else if (this.blocked(g, c)) cost += 60;
      }
      if (cost < least) { least = cost; best = c; }
    }
    return best;
  }
  driveRival(r, dt) {
    r.tx = this.bestX(r);
    r.vx = lerp(r.vx, clamp((r.tx - r.x) * 1.6, -8, 8), ease(5, dt));
    const last = this.players.filter((p) => !p.done && !p.away).sort((a, b) => a.d - b.d)[0], gap = last ? r.d - last.d : 0; // rivals wait for whoever is furthest back
    let band = last ? clamp(1 - gap / 450, 0.88, 1.04) : 1; // leaders ease off a lot, chasers hardly speed up: an overtake can be held
    if (r.kind === 'rival' && gap > 0) band -= 0.06 * this.assist;
    let want = r.cruise * r.skill * band;
    r.boosting = r.kind === 'rival' && !!last && gap < -40 && r.nitro > 0.3;
    if (r.boosting) { want += NITRO * this.gs * 0.8; r.nitro -= 0.25 * dt; }
    r.nitro = Math.min(r.nitro + 0.04 * dt, 1);
    for (const o of this.all) {
      if (o === r || Math.abs(o.x - r.x) >= 2.2) continue;
      const a = this.track.ahead(this.s(o), this.s(r));
      if (a > 0 && a < 12) want = Math.min(want, o.speed + 1);
    }
    r.speed = lerp(r.speed, want, ease(1, dt));
    this.move(r, dt, DRIFT * 0.5);
  }
  driveTraffic(dt) {
    const { track } = this;
    for (const t of this.traffic) {
      const s = this.s(t);
      let want = t.cruise;
      for (const o of this.all) {
        if (o === t || Math.abs(o.x - t.x) >= 2.4) continue;
        const a = track.ahead(this.s(o), s);
        if (a > 0 && a < 18) want = Math.min(want, o.speed - 1);
      }
      for (const g of this.gates) { const a = track.ahead(g.s, s); if (a > 0 && a < 14 && this.blocked(g, t.x)) want = 0; } // queue politely
      t.speed = lerp(t.speed, Math.max(want, 0), ease(2, dt));
      t.vx = clamp((t.tx - t.x) * 1.5, -3, 3);
      if (Math.abs(t.tx - t.x) > 0.3) t.blinkT = Math.max(t.blinkT, 0.3);
      t.x += t.vx * dt;
      if (!this.held(t, dt)) t.d += t.speed * dt;
      if (!this.follower && this.state === 'race' && this.players.every((p) => track.ahead(this.s(t), this.s(p)) < -120)) this.recycle(t);
    }
  }
  recycle(t) { // left far behind: comes back ahead of someone, where there is room
    const { track } = this, from = this.players[(this.rng() * this.players.length) | 0].d;
    for (let i = 0; i < 8; i++) {
      const d = from + 260 + this.rng() * 220, x = LANES[(this.rng() * 4) | 0], s = mod(d, this.length);
      if (this.traffic.some((o) => o !== t && Math.abs(track.ahead(this.s(o), s)) < 30 && Math.abs(o.x - x) < 3) || this.gates.some((g) => Math.abs(track.ahead(g.s, s)) < 40)) continue;
      Object.assign(t, { d, x, tx: x, speed: t.cruise, wasAhead: [] });
      return;
    }
  }
  /** Traffic in the way ahead moves over a lane with its lights flashing. */
  honk(who) {
    const me = this.players[who];
    if (!me || this.state !== 'race') return;
    for (const t of this.traffic) {
      const a = this.track.ahead(this.s(t), this.s(me)), dx = t.x - me.x;
      if (a <= 0 || a >= 80 || Math.abs(dx) >= 3.5) continue;
      const away = Math.abs(dx) > 0.5 ? Math.sign(dx) : t.x < 0 ? 1 : -1;
      const lane = LANES.reduce((b, l, i) => (Math.abs(l - t.x) < Math.abs(LANES[b] - t.x) ? i : b), 0), to = clamp(lane + away, 0, 3);
      t.tx = LANES[to === lane ? clamp(lane - away, 0, 3) : to];
      t.blinkT = 2;
    }
  }

  // ---------------- touching ----------------
  bumped(r) { r.wobble = 0.35; if (r.wait > 0) return false; r.wait = 0.5; return true; }
  countBump(r) { this.bumps++; this.bumpTimes.push(this.clock); this.on('bump', r); }
  collide(dt) {
    const { all, track } = this;
    for (let i = 0; i < this.racers.length; i++) for (let j = i + 1; j < all.length; j++) { // traffic never minds other traffic
      const a = all[i], b = all[j], dx = a.x - b.x;
      if (Math.abs(dx) >= HALF_W * 2) continue;
      const ds = track.ahead(this.s(a), this.s(b));
      if (Math.abs(ds) >= HALF_L * 2) continue;
      const push = (HALF_W * 2 - Math.abs(dx)) / 2 + 0.05, side = Math.sign(dx) || 1, kb = b.kind === 'traffic' ? 0.25 : 1; // traffic is heavier
      a.x += side * push; b.x -= side * push * kb;
      a.vx = side * 3; b.vx = -side * 3 * kb;
      const [back, front] = ds > 0 ? [b, a] : [a, b];
      back.speed = Math.min(back.speed, front.speed * 0.9);
      const ha = this.bumped(a), hb = this.bumped(b);
      if (a.who >= 0 && ha) this.countBump(a); else if (b.who >= 0 && hb) this.countBump(b);
    }
    for (const p of this.players) {
      if (p.done) continue;
      for (const t of this.traffic) { // passing close without touching fills the tank
        const rel = track.ahead(this.s(t), this.s(p)), gap = Math.abs(t.x - p.x) - HALF_W * 2;
        if (t.wasAhead[p.who] && rel <= 0 && rel > -6 && gap > 0 && gap < 1.6 && p.speed > t.speed + 4) { p.nitro = Math.min(p.nitro + 0.2, 1); this.nearMisses++; this.on('near', p); }
        t.wasAhead[p.who] = rel > 0;
      }
      for (const r of this.racers) { const a = track.ahead(this.s(r), this.s(p)); if (r !== p && a > 4 && a < 18 && Math.abs(r.x - p.x) < 1.8) p.nitro = Math.min(p.nitro + 0.12 * dt, 1); } // so does tucking in behind
    }
  }
  /** Many bumps lately: bends push less and rivals ease off. Never harder. */
  updateAssist(dt) {
    while (this.bumpTimes.length && this.clock - this.bumpTimes[0] > 20) this.bumpTimes.shift();
    const want = clamp(this.bumpTimes.length / 6, 0, 1);
    this.assist = toward(this.assist, want, (want > this.assist ? 0.5 : 0.03) * dt);
  }
  progress(r) { return this.state === 'podium' ? 1 : clamp(r.d / (this.laps * this.length), 0, 1); }

  // ---------------- several screens ----------------
  /** Everything another screen needs to agree with this one. */
  snapshot() {
    const n = (v) => Math.round(v * 100) / 100;
    return { t: 'snap', at: n(this.t), clock: n(this.clock), state: this.state, cars: this.all.map((r) => [n(r.d), n(r.x), n(r.speed), n(r.vx), (r.boosting ? 1 : 0) + (r.done ? 2 : 0) + (r.away ? 4 : 0) + (r.pressed ? 8 : 0) + (r.blinkT > 0.3 ? 16 : 0), r.kind === 'traffic' ? r.tx : n(r.nitro), n(r.ix)]) };
  }
  /** This screen runs the same race by itself, so its own car answers at once; every snapshot pulls it back towards the truth. */
  correct(s) {
    if (this.state === 'podium') return;
    if (s.state === 'podium') { this.podium(); return; }
    if (this.state === 'countdown' && s.state !== 'countdown') { this.state = 'race'; this.lights = 4; this.on('light', 4); }
    const pull = (a, b, k, far) => (Math.abs(b - a) > far ? b : a + (b - a) * k);
    this.t = pull(this.t, s.at, 0.2, 0.5); this.clock = pull(this.clock, s.clock, 0.2, 0.5);
    this.all.forEach((r, i) => {
      const [d, x, speed, vx, flags, extra, ix] = s.cars[i], own = this.mine.includes(r.who), jump = Math.abs(d - r.d) > 12;
      r.d = pull(r.d, d, own ? 0.1 : 0.25, 12);
      r.x = jump ? x : pull(r.x, x, own ? 0.1 : 0.35, 3);
      r.away = !!(flags & 4);
      if (r.kind === 'traffic') r.tx = extra; else r.nitro = pull(r.nitro, extra, 0.2, 0.3);
      if (flags & 16) r.blinkT = Math.max(r.blinkT, 0.4);
      if (jump) r.wasAhead = [];
      if (own) { r.speed = pull(r.speed, speed, 0.15, 12); return; }
      r.speed = speed; r.vx = vx;
      r.input = { x: ix, nitro: !!(flags & 8) };
    });
    if (s.state === 'finish' && this.state === 'race') { this.players.forEach((p) => { p.done = true; }); Object.assign(this, { state: 'finish', endT: 0, shown: 0 }); this.on('finish'); }
  }

  // ---------------- looks ----------------
  pose(r, dt) {
    const s = this.s(r), { track } = this, u = r.node.userData, at = track.world(s, r.x);
    r.node.position.copy(at);
    r.node.lookAt(at.sub(track.forward(s).addScaledVector(track.right(s), clamp(r.vx / Math.max(r.speed, 4), -0.5, 0.5)))); // lookAt turns +Z there; the nose is -Z
    r.wobble = Math.max(r.wobble - dt, 0);
    r.blinkT = Math.max(r.blinkT - dt, 0);
    r.roll = lerp(r.roll, clamp(r.vx * 0.014, -0.09, 0.09), ease(6, dt));
    r.spin -= r.speed * dt / u.r;
    u.body.rotation.set(r.boosting ? 0.025 : 0, Math.sin(r.wobble * 28) * r.wobble * 0.25, r.roll + Math.sin(r.wobble * 22) * r.wobble * 0.12);
    u.body.position.y = Math.sin(this.t * 17 + r.x) * 0.012 * Math.min(r.speed / 10, 1);
    u.axles.forEach((a) => { a.rotation.x = r.spin; });
    u.flames.forEach((f, i) => { f.visible = r.boosting; f.scale.set(1.3, 1.3, 1.2 + 0.4 * Math.sin(this.t * 40 + i)); });
    u.blink.visible = r.blinkT > 0 && this.t % 0.5 < 0.28;
  }
  follow(v, dt, snap) {
    const { r, camera } = v, { track } = this, s = this.s(r);
    const want = r.node.position.clone().addScaledVector(track.forward(s), -7.6).addScaledVector(UP, 3.1).addScaledVector(track.right(s), -r.x * 0.15);
    camera.position.lerp(want, snap ? 1 : ease(10, dt));
    v.look.lerp(track.world(s + 14, r.x * 0.6, 1.2), snap ? 1 : ease(5.5, dt));
    camera.lookAt(v.look);
    v.wide = lerp(v.wide ?? 0, 9 * clamp((r.speed - CRUISE * this.gs) / (NITRO * this.gs), 0, 1), ease(3, dt)); // a gentle widening on nitro, main.js adds it
  }
  swingRound(v, dt) { // after the line, glide round to see the front of the car. Eased, no roll.
    v.t += dt; v.wide = lerp(v.wide, 0, ease(3, dt));
    const k = clamp(v.t / 4, 0, 1), at = v.r.node.position;
    const arm = this.track.forward(this.s(v.r)).multiplyScalar(-9).applyAxisAngle(UP, 140 * Math.PI / 180 * k * k * (3 - 2 * k));
    v.camera.position.lerp(arm.add(at).addScaledVector(UP, 3 - k), ease(12, dt));
    v.look.lerp(at.clone().addScaledVector(UP, 0.8), ease(7, dt));
    v.camera.lookAt(v.look);
  }
  /** All four side by side, same height, same light. No places. */
  podium() {
    this.state = 'podium';
    this.endT = 0; this.shown = 0;
    [0, 1, 3, 2].forEach((n, k) => { const r = this.racers[3 - n]; Object.assign(r, { done: true, boosting: false, speed: 0, vx: 0, d: 34, x: LANES[k] * 0.8, wobble: 0 }); this.pose(r, 0); });
    this.traffic.forEach((t) => { t.node.visible = false; });
    this.views.length = 1;
    this.podiumStep(0);
    this.on('podium');
  }
  podiumStep(dt) {
    this.endT += dt;
    const { camera } = this.views[0], t = this.endT;
    this.views[0].wide = -8;
    camera.position.copy(this.track.world(52, Math.sin(t * 0.35) * 6, 3.4));
    camera.lookAt(this.track.world(34, 0, 1.4));
    this.racers.forEach((r, i) => { r.node.userData.body.position.y = Math.abs(Math.sin(t * 3 + i * 0.8)) * 0.14; });
    if (this.rng() < dt * 34) this.spray(this.track.world(40, (this.rng() - 0.5) * 24, 9), 1, 1.5, null, 4, 0.4, 0.6);
    if (t > 1 + this.shown * 0.8 && this.shown < 5) this.firework(this.track.world(4, (this.shown++ - 2) * 11, 20));
    if (t > 10 && !this.over) { this.over = true; this.on('over'); }
  }
  firework(at) { const c = ['#ff4fb5', '#4ff3ff', '#ffd23d', '#b6ff4f'][(this.rng() * 4) | 0]; this.spray(at, 40, 17, c, 1.5, 1, 4); this.on('pop'); }
  spray(at, n, speed, colour, life, size, fall = 6) {
    for (let i = 0; i < n; i++) {
      const k = this.nextBit = (this.nextBit + 1) % this.bits.length, b = this.bits[k];
      Object.assign(b, { life, full: life, size, fall });
      b.p.copy(at); b.v.randomDirection().multiplyScalar(speed * (0.5 + Math.random() * 0.5));
      this.bitMesh.setColorAt(k, new T.Color(colour ?? ['#ff4fb5', '#4ff3ff', '#ffd23d', '#b6ff4f'][k % 4]));
    }
    this.bitMesh.instanceColor.needsUpdate = true;
  }
  drawBits(dt) {
    const m = new T.Matrix4();
    this.bits.forEach((b, i) => {
      if (b.life > 0) { b.life -= dt; b.v.multiplyScalar(1 - Math.min(dt * 1.6, 1)); b.v.y -= b.fall * dt; b.p.addScaledVector(b.v, dt); }
      const z = b.life > 0 ? b.size * Math.min(1, b.life / b.full * 1.6) : 0;
      this.bitMesh.setMatrixAt(i, m.makeScale(z, z, z).setPosition(b.p));
    });
    this.bitMesh.instanceMatrix.needsUpdate = true;
  }
  moveBirds() {
    for (const o of this.alive) o.userData.tick(this.t);
    for (const b of this.birds) {
      const a = this.t * 0.4 + b.phase, y = Math.sin(a * 2) * 1.5, at = (k) => new T.Vector3(b.c.x + Math.cos(k) * b.r, b.c.y + y, b.c.z + Math.sin(k) * b.r), f = Math.sin(this.t * 9 + b.phase) * 0.45;
      b.node.position.copy(at(a)); b.node.lookAt(at(a + 0.2));
      b.node.userData.wingL.rotation.z = -f; b.node.userData.wingR.rotation.z = f;
    }
  }
  dispose() {
    const cars = new Set(this.all.map((r) => r.node));
    for (const o of this.scene.children) if (!cars.has(o)) o.traverse((n) => { n.geometry?.dispose(); if (n.isInstancedMesh) n.dispose(); }); // car shapes are kept for the next race
  }
}
