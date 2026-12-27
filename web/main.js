// The page: garage, buttons, keyboard, gamepads, touch, split screen, saving. The race itself is in race.js.
import * as T from './vendor/three.module.js';
import { Race } from './race.js';
import { car, SHAPES, LIVERIES } from './cars.js';
import { sky, towers, random, clamp, lerp } from './track.js';
import { lights, model, part } from './kit.js';
import * as padMap from './pad.js';
import * as sound from './sound.js';

const $ = (id) => document.getElementById(id), KEY = 'curious-for-speed', CARS = SHAPES.length, PAINTS = LIVERIES.length;
const MINE = ['#ffc94d', '#4fc3ff', '#ff7ab8', '#7be06a']; // each player's own colour in the garage
const spanish = navigator.language.startsWith('es');

// ---------- saving: only player 1's car, how many are won, and the grown-up settings ----------
const save = { won: 1, shape: 0, livery: 0, speed: 1, music: 0.7, sfx: 0.9, openAll: false, pads: {} };
try { // a damaged or old save falls back to the defaults, field by field
  const old = JSON.parse(localStorage.getItem(KEY)) ?? {};
  for (const k in save) if (typeof old[k] === typeof save[k] && old[k] !== null) save[k] = old[k];
} catch { /* defaults */ }
const whole = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : lo);
save.won = whole(save.won, 1, CARS); save.shape = whole(save.shape, 0, CARS - 1); save.livery = whole(save.livery, 0, PAINTS - 1);
save.speed = clamp(save.speed, 0.6, 1.3) || 1; save.music = clamp(save.music, 0, 1) || 0; save.sfx = clamp(save.sfx, 0, 1) || 0;
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private window: play without saving */ } };
const isOpen = (shape) => save.openAll || players >= 3 || shape < save.won;

let players = 1, race = null, paused = false, busy = false, fresh = -1, t = 0, before = 0;
const picks = [{ shape: save.shape, livery: save.livery }, { shape: 1, livery: 1 }, { shape: 5, livery: 5 }, { shape: 7, livery: 3 }];

// ---------- drawing ----------
const renderer = new T.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); // shortcut: fixed quality; lower it from measured frame time if a phone struggles
const garage = (() => {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(30, 1, 0.5, 2000);
  scene.add(sky({ sky: ['#2b2357', '#ff9a6b'], fog: '#8a5a86' }));
  lights(scene, '#ffe9d4');
  const floor = new T.Mesh(new T.CircleGeometry(400, 40).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: '#4a3a70' }));
  floor.position.y = -0.4;
  scene.add(floor);
  const r = random(4), city = Array.from({ length: 44 }, (_, i) => ({ at: new T.Vector3((i - 21.5) * 13 + r() * 6, -1, -95 - r() * 70), size: [9 + r() * 6, 10 + r() ** 2 * 34, 10], colour: ['#474168', '#5c4c73', '#47536c', '#664866'][(r() * 4) | 0], turn: r() * 0.5 - 0.25 }));
  scene.add(towers(city, { win: ['#ffd37a', '#ffe6a8', '#8ff0ff'] }));
  const slots = MINE.map((c) => { const g = model([part('#fffaf3', new T.CylinderGeometry(3, 3.1, 0.3, 48), { at: [0, -0.16, 0] }), part(c, new T.TorusGeometry(3.02, 0.09, 8, 60), { at: [0, -0.03, 0], rot: [90, 0, 0], glow: true })], 0.04); scene.add(g); return { g, node: null, shake: 0, pop: 0, reveal: 0 }; });
  return { scene, camera, slots };
})();
function dress(i) {
  const s = garage.slots[i], p = picks[i];
  s.node?.removeFromParent();
  s.node = car(p.shape, isOpen(p.shape) && !(i === 0 && fresh === p.shape) ? p.livery : null);
  s.g.add(s.node);
  const by = [...$('slots').children][i];
  if (by) [...by.querySelectorAll('.paint')].forEach((b, k) => b.setAttribute('aria-pressed', k === p.livery));
}
const CAPS = [['A', 'D', 'W', 'S'], ['←', '→', '↑', '↓'], ['J', 'L', 'I', 'K'], ['V', 'N', 'G', 'B']];
function setPlayers(n) {
  players = n;
  if (n === 2 && save.won < 2) { save.won = 2; store(); } // two people never share the only car
  $('count').replaceChildren(...MINE.map((_, i) => {
    const b = document.createElement('button');
    b.className = i + 1 === n ? 'on' : '';
    b.innerHTML = '<i></i>'.repeat(i + 1);
    b.setAttribute('aria-label', `${i + 1} player${i ? 's' : ''}`);
    b.onclick = () => { setPlayers(i + 1); sound.play('blip', 1 + i * 0.12); $('go').focus({ focusVisible: false }); };
    return b;
  }));
  $('slots').replaceChildren(...MINE.slice(0, n).map((c, i) => {
    const d = document.createElement('div');
    d.className = 'slot';
    d.style.setProperty('--mine', c);
    d.innerHTML = [['shape left', 'Previous car', 'M16 5v14L6 12z'], ['shape right', 'Next car', 'M8 5v14l10-7z']].map(([k, name, path], j) =>
      `<button type="button" class="${k}" tabindex="-1" aria-label="${name}, player ${i + 1}"><svg viewBox="0 0 24 24"><path d="${path}"/></svg><span class="key">${CAPS[i][j]}</span></button>`).join('')
      + `<div class="paints"><span class="key">${CAPS[i][2]}</span><span class="key">${CAPS[i][3]}</span>${LIVERIES.map(([a, b], k) => // always all six, always in this order: up and down move the mark
        `<button type="button" class="paint" tabindex="-1" aria-label="Colour ${k + 1}, player ${i + 1}" style="background:linear-gradient(135deg, ${a} 66%, ${b} 67%)"></button>`).join('')}</div>`;
    d.querySelectorAll('.shape').forEach((b, j) => { b.onclick = () => { cycle(i, j ? 1 : -1, 0); $('go').focus({ focusVisible: false }); }; });
    d.querySelectorAll('.paint').forEach((b, k) => { b.onclick = () => { cycle(i, 0, k - picks[i].livery); $('go').focus({ focusVisible: false }); }; });
    return d;
  }));
  for (let i = 0; i < 4; i++) { garage.slots[i].g.visible = i < n; if (i < n) dress(i); }
  resize();
}
function cycle(i, shape, livery) {
  if (race || busy || i >= players) return;
  const p = picks[i];
  p.shape = (p.shape + shape + CARS) % CARS;
  p.livery = (p.livery + livery + PAINTS) % PAINTS;
  dress(i);
  garage.slots[i].pop = 1;
  sound.play('blip', 0.9 + p.shape * 0.05 + p.livery * 0.03);
  if (i === 0 && isOpen(p.shape)) { save.shape = p.shape; save.livery = p.livery; store(); }
}

// Where each view sits: 1 = all, 2 = top and bottom, 3 and 4 = quarters. As shares of the window, from the top left.
const RECTS = [[[0, 0, 1, 1]], [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]], [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]]];
const rects = () => RECTS[Math.min(race.views.length, 3) - 1];
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  const { camera, slots } = garage, a = innerWidth / innerHeight, gap = 7.4;
  camera.aspect = a;
  const wide = Math.max(players * gap, 9.5) / 2 / Math.tan(camera.fov * Math.PI / 360) / a; // far enough back that every turntable fits
  const far = Math.max(wide, 18);
  camera.position.set(0, far * 0.19, far); camera.lookAt(0, far * 0.055, 0); camera.updateProjectionMatrix(); // the same angles however far back
  slots.forEach((s, i) => { s.g.position.x = (i - (players - 1) / 2) * camera.position.length() * Math.tan(camera.fov * Math.PI / 360) * 2 * a / players; });
}
addEventListener('resize', resize);

function drawRace() {
  const W = innerWidth, H = innerHeight, R = rects();
  renderer.setScissorTest(R.length > 1);
  race.views.forEach((v, i) => {
    const [x, y, w, h] = R[i], c = v.camera, a = w * W / (h * H);
    c.aspect = a;
    c.fov = clamp((a > 2.4 ? 56 : 70 + Math.max(1.3 - a, 0) * 26) + (v.wide ?? 0), 40, 98); // wide strip: closer; upright phone: see more
    c.updateProjectionMatrix();
    race.dome.position.copy(c.position);
    renderer.setViewport(x * W, (1 - y - h) * H, w * W, h * H);
    renderer.setScissor(x * W, (1 - y - h) * H, w * W, h * H);
    renderer.render(race.scene, c);
  });
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, W, H);
}
function frame(now) {
  requestAnimationFrame(frame);
  const real = (now - before) / 1000, dt = Math.min(real, 0.05); // after a hiccup the game slows down instead of jumping
  before = now; t += dt;
  readPads();
  watchHold(Math.min(real, 0.5));
  if (race) {
    if (!paused) {
      race.step(dt, race.players.map((_, i) => input(i)));
      if (race.state !== 'podium') { const p = race.players.reduce((a, b) => (a.speed > b.speed ? a : b)); sound.motor(p.speed / (30 * save.speed)); }
      drawHud();
    }
    drawRace();
    return;
  }
  garage.slots.forEach((s, i) => {
    if (!s.node) return;
    s.shake = Math.max(s.shake - dt, 0); s.pop = lerp(s.pop, 0, 1 - Math.exp(-7 * dt));
    if (i === 0 && fresh >= 0 && !busy && (s.reveal += dt) > 1.3) { fresh = -1; dress(0); s.pop = 2; sound.play('fanfare'); }
    s.node.rotation.y = Math.PI + 0.55 + t * 0.5 + i * 0.7 + Math.sin(s.shake * 26) * s.shake * 0.5;
    s.node.scale.setScalar(1.12 + s.pop * 0.1);
    s.node.userData.axles.forEach((a) => { a.rotation.x = -t * 2; });
  });
  renderer.render(garage.scene, garage.camera);
}

// ---------- on-track display, one per view ----------
let huds = [];
function buildHuds() {
  const R = rects();
  huds = race.views.map((v, i) => {
    const d = document.createElement('div'), [x, y, w, h] = R[i], human = v.r.who >= 0;
    d.className = 'hud';
    d.style.cssText = `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%`;
    d.innerHTML = `<div class="bar">${race.racers.map((r) => `<i class="${r === v.r ? 'me' : ''}" style="background:${r.paint}"></i>`).join('')}</div>${human ? `<div class="tank"><i></i></div>
      <button class="round touch horn" tabindex="-1" aria-label="Horn"><svg viewBox="0 0 24 24"><path d="M3 9v6h4l6 5V4L7 9zm13-1v8a5 5 0 0 0 0-8z"/></svg></button><button class="round touch boost" tabindex="-1" aria-label="Nitro"><svg viewBox="0 0 24 24"><path d="M13 2 5 14h5l-2 8 10-13h-6z"/></svg></button>` : ''}
      <div class="start"><i></i><i></i><i></i></div>`;
    if (human) {
      const boost = d.querySelector('.boost');
      d.querySelector('.horn').onpointerdown = () => honk(i);
      boost.onpointerdown = (e) => { boost.setPointerCapture(e.pointerId); thumbs[i] = true; };
      boost.onpointerup = boost.onpointercancel = () => { thumbs[i] = false; };
    }
    return { d, dots: [...d.querySelectorAll('.bar i')], tank: d.querySelector('.tank'), r: v.r };
  });
  $('huds').replaceChildren(...huds.map((h) => h.d));
}
function drawHud() {
  for (const h of huds) {
    race.racers.forEach((r, i) => { h.dots[i].style.left = `${race.progress(r) * 100}%`; });
    if (h.tank) { h.tank.firstChild.style.transform = `scaleY(${h.r.nitro})`; h.tank.classList.toggle('low', h.r.nitro < 0.3 && !h.r.boosting); }
  }
}
const showLights = (n) => { for (const h of huds) { [...h.d.querySelectorAll('.start i')].forEach((l, i) => { l.className = n === 4 ? 'green' : i < n ? 'red' : ''; }); h.d.querySelector('.start').classList.toggle('gone', n === 4); } };

// ---------- screens ----------
const later = (ms) => new Promise((r) => setTimeout(r, ms));
async function change(to) { // fade out, swap, fade in; presses in between are ignored
  if (busy) return;
  busy = true;
  $('fade').className = 'on';
  await later(420);
  try { await to(); } catch (e) { console.error(e); leave(); }
  before = performance.now();
  $('fade').className = '';
  busy = false;
}
function leave() {
  race?.dispose();
  race = null; paused = false;
  sound.motor(null); sound.duck(false);
  sound.music('music_title');
  document.body.classList.remove('racing', 'podium');
  $('paused').hidden = true;
  if (fresh >= 0) { picks[0].shape = save.shape = fresh; garage.slots[0].reveal = 0; store(); }
  setPlayers(players);
  $('go').focus({ focusVisible: false });
}
function go() {
  if (race || busy || !$('parent').hidden) return;
  const locked = picks.slice(0, players).map((p, i) => (isOpen(p.shape) ? -1 : i)).filter((i) => i >= 0);
  if (locked.length) { locked.forEach((i) => { garage.slots[i].shake = 0.7; }); sound.play('boop'); return; } // not won yet: the shape shakes its head
  fresh = -1;
  change(start);
}
async function start(n = 1) {
  const r = await fetch(`tracks/track_${n}.json`);
  if (!r.ok) throw new Error(`track ${n}: ${r.status}`);
  const data = await r.json();
  race?.dispose();
  paused = false;
  race = new Race(data, picks.slice(0, players).map((p) => ({ ...p })), { speed: save.speed, seed: (Math.random() * 1e9) | 0, on: happened });
  buildHuds();
  $('paused').hidden = true;
  document.body.classList.remove('podium');
  document.body.classList.add('racing');
  document.activeElement?.blur();
  sound.duck(false);
  sound.music(data.music);
}
const NOISE = {
  light: (n) => { sound.play(n === 4 ? 'beep_high' : 'beep_low'); showLights(n); }, nitro: () => sound.play('nitro'), empty: () => sound.play('boop'), scrape: () => sound.play('scrape', 1, 260), bump: () => sound.play('bump'),
  near: () => sound.play('whoosh'), bell: () => sound.play('bell', 1, 900), lap: () => sound.play('lap'), home: () => sound.play('lap', 1.2), pop: () => sound.play('pop', 0.9 + Math.random() * 0.2),
  finish: () => { sound.play('fanfare'); if (!save.openAll && save.won < CARS) { fresh = save.won++; } store(); },
  podium: () => { sound.motor(null); sound.music('music_podium'); document.body.classList.add('podium'); }, over: () => change(leave),
};
const happened = (what, value) => NOISE[what]?.(value);
const skipPodium = () => { if (race?.state === 'podium' && race.endT > 2) { change(leave); return true; } return false; };

function pause() {
  if (!race || paused || busy || !$('parent').hidden || race.state === 'podium') return;
  paused = true;
  sound.motor(null); sound.duck(true);
  $('paused').hidden = false;
  $('resume').focus({ focusVisible: false });
}
function resume() {
  paused = false;
  sound.duck(false);
  $('paused').hidden = true;
  document.activeElement?.blur();
}
$('go').onclick = go;
$('pause').onclick = pause;
$('resume').onclick = resume;
$('again').onclick = () => change(start);
$('home').onclick = () => change(leave);

// ---------- grown-up menu: only behind a 3 second hold ----------
let gearDown = false, padHold = false, held = 0, heldR = 0;
function watchHold(dt) {
  const on = gearDown || padHold || keys.has('F1');
  $('gear').classList.toggle('holding', on);
  held = on ? held + dt : 0;
  heldR = keys.has('KeyR') && playing() ? heldR + dt : 0;
  if (heldR >= 1) { heldR = 0; keys.delete('KeyR'); change(start); }
  if (held >= 3 && $('parent').hidden) {
    gearDown = false; held = -1e9;
    if (race) pause();
    for (const k of ['speed', 'music', 'sfx']) $(k).value = save[k];
    $('openAll').checked = save.openAll;
    $('say').hidden = true;
    $('parent').hidden = false;
    $('done').focus({ focusVisible: false });
  }
}
$('gear').onpointerdown = () => { gearDown = true; };
addEventListener('pointerup', () => { gearDown = false; });
addEventListener('pointercancel', () => { gearDown = false; });
$('parent').oninput = (e) => {
  save[e.target.id] = e.target.type === 'checkbox' ? e.target.checked : +e.target.value;
  sound.setVolume(save.music, save.sfx);
  store();
};
$('parent').firstElementChild.onsubmit = (e) => e.preventDefault();
$('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {});
$('done').onclick = () => { lesson = null; $('parent').hidden = true; if (!race) { setPlayers(players); $('go').focus({ focusVisible: false }); } else $('resume').focus({ focusVisible: false }); };
if (spanish) {
  document.documentElement.lang = 'es';
  for (const e of document.querySelectorAll('[data-es]')) e.textContent = e.dataset.es;
}

// ---------- keyboard: four keys per player ----------
const keys = new Set(), pads = [], fingers = new Map(), thumbs = [false, false, false, false];
const PLAY = {}; // key -> [player, left | right | horn | nitro]
[['KeyA', 'KeyD', 'KeyW', 'KeyS'], ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'], ['KeyJ', 'KeyL', 'KeyI', 'KeyK'], ['KeyV', 'KeyN', 'KeyG', 'KeyB']]
  .forEach((row, i) => row.forEach((k, j) => { PLAY[k] = [i, ['left', 'right', 'horn', 'nitro'][j]]; }));
const EXTRA = { Space: [0, 'nitro'], ShiftLeft: [0, 'nitro'], ShiftRight: [0, 'nitro'] };
/** Alone, the arrows are yours as well. */
function meaning(code) {
  const m = PLAY[code] ?? EXTRA[code];
  if (!m) return null;
  return players === 1 && m[0] === 1 ? [0, m[1]] : m[0] < players ? m : null;
}
const playing = () => race && !paused;
function input(i) {
  let x = pads[i]?.x ?? 0, nitro = !!pads[i]?.nitro || thumbs[i];
  for (const k of keys) { const m = meaning(k); if (m?.[0] === i) { if (m[1] === 'left') x--; if (m[1] === 'right') x++; if (m[1] === 'nitro') nitro = true; } }
  for (const f of fingers.values()) if (f.i === i) x += f.x;
  return { x: clamp(x, -1, 1), nitro };
}
function honk(i = 0) {
  sound.play('honk', [1, 0.84, 1.19, 0.71][i] * (0.97 + Math.random() * 0.06), 110);
  if (playing()) race.honk(i);
}
/** In the pause and grown-up screens, arrows or stick move between the buttons. */
function move(dir) {
  const top = [$('parent'), $('paused')].find((s) => !s.hidden);
  if (!top) return;
  const list = [...top.querySelectorAll('button, input')], i = list.indexOf(document.activeElement);
  list[(i + dir + list.length) % list.length].focus({ focusVisible: true });
}
const menuOpen = () => !$('parent').hidden || !$('paused').hidden;
addEventListener('keydown', (e) => {
  sound.unlock();
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const arrow = e.code.startsWith('Arrow');
  if (e.code === 'F1' || ((arrow || (e.code === 'Space' && !menuOpen() && race)) && e.target.type !== 'range')) e.preventDefault();
  if (e.repeat || skipPodium()) return;
  keys.add(e.code);
  if (e.code === 'Escape') { if (!$('parent').hidden) $('done').click(); else if (paused) resume(); else pause(); return; }
  const m = meaning(e.code);
  if (menuOpen()) { if (m && e.target.type !== 'range' && PLAY[e.code]) move(m[1] === 'left' || m[1] === 'horn' ? -1 : 1); return; }
  if (race) { if (m ? m[1] === 'horn' : !['F1', 'Tab'].includes(e.code)) honk(m?.[0]); return; }
  if (m && PLAY[e.code]) cycle(m[0], m[1] === 'left' ? -1 : m[1] === 'right' ? 1 : 0, m[1] === 'horn' ? -1 : m[1] === 'nitro' ? 1 : 0);
  else if (['Enter', 'Space'].includes(e.code)) { if (e.target.tagName !== 'BUTTON') go(); } // on a button the browser presses it
  else if (!['Tab', 'F1', 'ShiftLeft', 'ShiftRight'].includes(e.code)) honk();
});
addEventListener('keyup', (e) => keys.delete(e.code));

// ---------- touch or mouse: drag sideways inside your own view ----------
const view = $('view');
view.onpointerdown = (e) => {
  if (skipPodium()) return;
  if (!playing()) { honk(); return; }
  const x = e.clientX / innerWidth, y = e.clientY / innerHeight, i = rects().findIndex((r) => x >= r[0] && x < r[0] + r[2] && y >= r[1] && y < r[1] + r[3]);
  if (i < 0 || i >= players || [...fingers.values()].some((f) => f.i === i)) { honk(Math.max(i, 0) % players); return; }
  fingers.set(e.pointerId, { i, x0: e.clientX, x: 0 });
  view.setPointerCapture(e.pointerId);
};
view.onpointermove = (e) => { const f = fingers.get(e.pointerId); if (f) f.x = clamp((e.clientX - f.x0) / (Math.min(innerWidth, innerHeight) * 0.15), -1, 1); };
view.onpointerup = view.onpointercancel = (e) => fingers.delete(e.pointerId);
addEventListener('pointerdown', sound.unlock);
addEventListener('pointerup', sound.unlock); // phones only accept the release as "the first press"
addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- gamepads: the first is player 1, the second player 2, and so on ----------
let was = [], count = 0, lesson = null;
function readPads() {
  const list = [...(navigator.getGamepads?.() ?? [])].filter((g) => g?.connected).slice(0, 4);
  if (list.length < count) pause(); // someone's controller dropped out
  count = list.length; pads.length = count; padHold = false;
  if (lesson) { teach(list); return; }
  list.forEach((p, i) => readPad(p, i));
  if (!count) was = [];
}
function readPad(p, i) {
  const taught = save.pads[p.id], own = padMap.isTaught(taught), now = padMap.read(p, taught), old = was[i] ?? { other: now.other, nitro: now.nitro, pause: now.pause };
  const press = (k) => now[k] && !old[k], fresh = now.other.filter((b) => !old.other.includes(b));
  const x = Math.abs(now.x) > 0.5 ? Math.sign(now.x) : 0, y = Math.abs(now.y) > 0.5 ? Math.sign(now.y) : 0;
  was[i] = { ...now, sx: x, sy: y };
  pads[i] = now;
  padHold ||= now.hold;
  const any = press('nitro') || press('pause') || fresh.length > 0, sx = x !== (old.sx ?? 0) ? x : 0, sy = y !== (old.sy ?? 0) ? y : 0;
  if (any) { sound.unlock(); if (skipPodium()) return; }
  const start = press('pause') && !(now.hold && !own); // Start + Select is the grown-up hold, not a press
  const unknown = p.mapping !== 'standard' && !own; // nobody has set this pad up: its buttons can be anywhere, so any of them works
  if (playing()) {
    if (start) pause(); else if (fresh.length && i < players) honk(i);
  } else if (menuOpen()) {
    if (sx || sy) move(sx || -sy);
    if (press('nitro') || (unknown && fresh.length)) document.activeElement?.click?.();
    else if (start && $('parent').hidden) resume();
  } else if (i >= players) { if (any && !busy) { setPlayers(i + 1); sound.play('blip', 1.3); } } // a new friend joins
  else {
    if (sx || sy) cycle(i, sx, sx ? 0 : -sy);
    if (press('nitro') || start || (unknown && fresh.length)) go(); else if (fresh.length) honk(i);
  }
}
const ASK = { left: ['LEFT', 'IZQUIERDA'], right: ['RIGHT', 'DERECHA'], up: ['UP', 'ARRIBA'], down: ['DOWN', 'ABAJO'], nitro: ['the button for NITRO', 'el botón del NITRO'], pause: ['the button to PAUSE', 'el botón de PAUSA'] };
function say(en, es) { $('say').hidden = false; $('say').textContent = spanish ? es : en; }
function teach(list) {
  lesson.id ??= list.find((p) => p.buttons.some((b) => b.pressed))?.index; // whichever controller presses first is the one being taught
  const p = list.find((g) => g.index === lesson.id);
  if (!p) return;
  const r = lesson.step(p);
  if (r.step) { say(`Press ${ASK[r.step][0]}`, `Presione ${ASK[r.step][1]}`); return; }
  save.pads[p.id] = r.done; store();
  lesson = null;
  was = list.map((g) => { const n = padMap.read(g, save.pads[g.id]); return { ...n, sx: Math.sign(n.x), sy: Math.sign(n.y) }; }); // the last press must not also count in the menu
  say('Ready. Hold the pause button 3 seconds for this menu.', 'Listo. Mantenga el botón de pausa 3 segundos para abrir este menú.');
}
$('teach').onclick = () => { lesson = { step: padMap.teacher() }; say('Press any button on the controller, then let go.', 'Presione cualquier botón del control y suéltelo.'); };
$('usual').onclick = () => { lesson = null; save.pads = {}; store(); say('Using the normal layout.', 'Se usa la configuración normal.'); };
const away = () => { keys.clear(); fingers.clear(); thumbs.fill(false); pause(); };
addEventListener('blur', away);
document.addEventListener('visibilitychange', () => { if (document.hidden) away(); sound.sleep(document.hidden); });

sound.setVolume(save.music, save.sfx);
leave();
requestAnimationFrame(frame);
window.game = { get race() { return race; }, get players() { return players; }, picks, save, pause, setPlayers, start: () => change(start), drawn: () => `${renderer.info.render.calls} draws, ${Math.round(renderer.info.render.triangles / 1000)}k triangles` }; // for test/browser.mjs
