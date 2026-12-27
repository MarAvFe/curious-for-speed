// The page: garage, buttons, keyboard, gamepads, touch, split screen, saving. The race itself is in race.js.
import * as T from './vendor/three.module.js';
import { Race } from './race.js';
import { car, SHAPES, LIVERIES } from './cars.js';
import { clamp, lerp } from './track.js';
import { makeRoom } from './room.js';
import { lights, model, part } from './kit.js';
import * as padMap from './pad.js';
import * as sound from './sound.js';
import * as net from './net.js';
import qrcode from './vendor/qrcode.js';

const $ = (id) => document.getElementById(id), KEY = 'curious-for-speed', CARS = SHAPES.length, PAINTS = LIVERIES.length;
const TRACKS = 4, MINE = ['#ffc94d', '#4fc3ff', '#ff7ab8', '#7be06a']; // each player's own colour in the garage
const spanish = navigator.language.startsWith('es');

// ---------- saving: only player 1's car, how many are won, and the grown-up settings ----------
const save = { won: 1, shape: 0, livery: 0, track: 1, speed: 1, music: 0.7, sfx: 0.9, openAll: false, pads: {} };
try { // a damaged or old save falls back to the defaults, field by field
  const old = JSON.parse(localStorage.getItem(KEY)) ?? {};
  for (const k in save) if (typeof old[k] === typeof save[k] && old[k] !== null) save[k] = old[k];
} catch { /* defaults */ }
const whole = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : lo);
save.won = whole(save.won, 1, CARS); save.shape = whole(save.shape, 0, CARS - 1); save.livery = whole(save.livery, 0, PAINTS - 1); save.track = whole(save.track, 1, TRACKS);
save.speed = clamp(save.speed, 0.6, 1.3) || 1; save.music = clamp(save.music, 0, 1) || 0; save.sfx = clamp(save.sfx, 0, 1) || 0;
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private window: play without saving */ } };
const openCars = () => (guest ? guest.open : save.openAll || players >= 3 ? CARS : save.won), isOpen = (shape) => shape < openCars();

// Seats: the people at this screen first (locals), then those on their own screens (guests). picks[seat] is that seat's car.
// host = this screen shares its game; guest = this screen joined someone else's (?lan=code) and only drives seat guest.me.
const LAN = new URLSearchParams(location.search).get('lan')?.toLowerCase();
if (LAN) sessionStorage.me ??= net.newId(); // a reloaded phone gets its own seat back
let locals = 1, guests = [], host = null, guest = net.isCode(LAN) ? { link: null, me: 0, open: save.won, snapAt: 0, id: sessionStorage.me } : null;
let players = 1, race = null, paused = false, busy = false, fresh = -1, t = 0, before = 0;
const own = [{ shape: save.shape, livery: save.livery }, { shape: 1, livery: 1 }, { shape: 5, livery: 5 }, { shape: 7, livery: 3 }];
let picks = [own[0]], track = save.track;
const seatOf = (control) => (guest ? guest.me : control), here = () => (guest ? [guest.me] : picks.slice(0, locals).map((_, i) => i)), shown = () => (guest ? [guest.me] : picks.map((_, i) => i));

// ---------- drawing ----------
const renderer = new T.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); // shortcut: fixed quality; lower it from measured frame time if a phone struggles
async function load(n) {
  const r = await fetch(`tracks/track_${n}.json`);
  if (!r.ok) throw new Error(`track ${n}: ${r.status}`);
  return r.json();
}
const garage = (() => {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(30, 1, 0.5, 2000);
  lights(scene, '#ffe9d4');
  const slots = MINE.map((c) => { const g = model([part('#fffaf3', new T.CylinderGeometry(3, 3.1, 0.3, 48), { at: [0, -0.16, 0] }), part(c, new T.TorusGeometry(3.02, 0.09, 8, 60), { at: [0, -0.03, 0], rot: [90, 0, 0], glow: true })], 0.04); scene.add(g); return { g, node: null, shake: 0, pop: 0, reveal: 0 }; });
  return { scene, camera, slots, room: makeRoom(scene, scene.children[0], load) };
})();
function dress(i) {
  const s = garage.slots[i], p = picks[i];
  s.node?.removeFromParent();
  s.node = car(p.shape, isOpen(p.shape) && !(!guest && i === 0 && fresh === p.shape) ? p.livery : null);
  s.g.add(s.node);
  const by = $('slots').children[shown().indexOf(i)];
  if (by) [...by.querySelectorAll('.paint')].forEach((b, k) => b.setAttribute('aria-pressed', k === p.livery));
}
const CAPS = [['A', 'D', 'W', 'S'], ['←', '→', '↑', '↓'], ['J', 'L', 'I', 'K'], ['V', 'N', 'G', 'B']];
/** n = everybody, on this screen and on others. */
function setPlayers(n) {
  if (!guest) {
    locals = clamp(n - guests.length, 1, 4 - guests.length);
    picks = [...own.slice(0, locals), ...guests.map((g) => g.pick)];
  }
  players = n = picks.length;
  if (!guest && n === 2 && save.won < 2) { save.won = 2; store(); } // two people never share the only car
  $('count').replaceChildren(...MINE.map((_, i) => {
    const b = document.createElement('button');
    b.className = i + 1 === n ? 'on' : '';
    b.innerHTML = '<i></i>'.repeat(i + 1);
    b.setAttribute('aria-label', `${i + 1} player${i ? 's' : ''}`);
    b.onclick = () => { setPlayers(i + 1); sound.play('blip', 1 + i * 0.12); $('go').focus({ focusVisible: false }); };
    return b;
  }));
  $('slots').replaceChildren(...shown().map((i) => {
    const c = MINE[i], control = here().indexOf(i), caps = CAPS[control] ?? ['', '', '', '']; // no keys: that player has their own screen
    const d = document.createElement('div');
    d.className = control < 0 ? 'slot elsewhere' : 'slot';
    d.style.setProperty('--mine', c);
    d.innerHTML = [['shape left', 'Previous car', 'M16 5v14L6 12z'], ['shape right', 'Next car', 'M8 5v14l10-7z']].map(([k, name, path], j) =>
      `<button type="button" class="${k}" tabindex="-1" aria-label="${name}, player ${i + 1}"><svg viewBox="0 0 24 24"><path d="${path}"/></svg><span class="key">${caps[j]}</span></button>`).join('')
      + `<div class="paints"><span class="key">${caps[2]}</span><span class="key">${caps[3]}</span>${LIVERIES.map(([a, b], k) => // always all six, always in this order: up and down move the mark
        `<button type="button" class="paint" tabindex="-1" aria-label="Colour ${k + 1}, player ${i + 1}" style="background:linear-gradient(135deg, ${a} 66%, ${b} 67%)"></button>`).join('')}</div>`;
    d.querySelectorAll('.shape').forEach((b, j) => { b.onclick = () => { cycle(i, j ? 1 : -1, 0); $('go').focus({ focusVisible: false }); }; });
    d.querySelectorAll('.paint').forEach((b, k) => { b.onclick = () => { cycle(i, 0, k - picks[i].livery); $('go').focus({ focusVisible: false }); }; });
    return d;
  }));
  for (let i = 0; i < 4; i++) { const on = i < n; garage.slots[i].g.visible = on; if (on) dress(i); }
  resize();
  tellGarage();
}
function cycle(i, shape, livery) {
  if (race || busy || !here().includes(i)) return;
  const p = picks[i];
  p.shape = (p.shape + shape + CARS) % CARS;
  p.livery = (p.livery + livery + PAINTS) % PAINTS;
  dress(i);
  garage.slots[i].pop = 1;
  sound.play('blip', 0.9 + p.shape * 0.05 + p.livery * 0.03);
  if (guest) { guest.last = { ...p }; guest.link?.say({ t: 'pick', ...p }); return; }
  tellGarage();
  if (i === 0 && isOpen(p.shape)) { save.shape = p.shape; save.livery = p.livery; store(); }
}

// ---------- which track: the shape of its road. Any screen may choose; the host's choice counts ----------
const ROADS = [ // drawn from tracks/*.json: the loop, the part that crosses above, the start line
  ['M13.2 33.9L13.1 31.5L13.2 29.2L13.2 26.9L13.2 24.6L13.1 22.2L13.1 19.9L13.0 17.6L13.1 15.3L13.3 12.9L13.6 10.6L14.1 8.4L15.3 6.4L17.3 5.1L19.5 4.4L21.8 4.0L24.1 4.1L26.4 4.6L28.4 5.6L30.2 7.1L31.7 8.9L32.8 10.9L33.7 13.1L34.2 15.4L34.6 17.7L34.8 20.0L34.9 22.3L35.0 24.6L35.0 26.9L34.9 29.3L34.9 31.6L34.8 33.9L34.5 36.2L33.7 38.4L32.6 40.5L31.1 42.2L29.1 43.3L26.8 43.9L24.5 43.8L22.3 43.1L20.0 43.0L17.7 43.1L15.6 42.2L14.2 40.3L13.6 38.1L13.3 35.8z', '', 'M8.7 33.9L17.7 33.4'],
  ['M36.9 33.1L37.0 30.7L37.1 28.2L37.2 25.8L37.1 23.3L36.9 20.9L36.5 18.4L36.0 16.1L35.2 13.7L34.2 11.5L32.9 9.4L31.3 7.6L29.4 6.0L27.3 4.7L24.9 4.1L22.5 4.0L20.1 4.4L17.8 5.4L15.9 7.0L14.4 8.9L13.3 11.0L12.7 13.4L13.1 15.8L13.8 18.2L14.3 20.6L14.0 23.0L13.0 25.3L11.9 27.4L11.0 29.7L11.0 32.1L11.7 34.5L12.8 36.7L14.2 38.7L15.8 40.6L17.7 42.1L19.9 43.2L22.2 43.9L24.7 43.9L27.0 43.1L29.3 42.2L31.7 41.6L34.0 41.0L35.8 39.4L36.5 37.1L36.8 34.6z', '', 'M32.4 32.6L41.4 33.3'],
  ['M27.2 20.4L29.1 19.2L31.1 18.2L33.3 17.6L35.6 17.4L37.8 17.5L39.9 18.2L41.7 19.6L43.1 21.4L43.9 23.4L43.6 25.6L42.4 27.5L40.9 29.1L38.9 30.2L36.7 30.6L34.5 30.5L32.3 30.2L30.2 29.4L28.2 28.2L26.3 27.0L24.6 25.6L22.9 24.1L21.3 22.5L19.7 21.0L17.9 19.6L16.0 18.4L13.9 17.7L11.6 17.4L9.4 17.5L7.3 18.4L5.8 20.0L4.6 21.9L4.0 24.1L4.6 26.2L5.8 28.1L7.4 29.7L9.5 30.5L11.7 30.6L14.0 30.3L16.1 29.5L18.0 28.3L19.8 27.0L21.4 25.4L23.0 23.9L24.7 22.4L26.4 20.9z', 'M30.7 29.6L30.4 29.5L30.1 29.3L29.8 29.2L29.5 29.0L29.2 28.9L29.0 28.7L28.7 28.5L28.4 28.4L28.2 28.2L27.9 28.0L27.6 27.8L27.3 27.7L27.1 27.5L26.8 27.3L26.5 27.1L26.3 26.9L26.0 26.7L25.8 26.5L25.5 26.3L25.3 26.1L25.0 25.9L24.8 25.7L24.5 25.5L24.3 25.3L24.1 25.1L23.8 24.9L23.6 24.6L23.4 24.4L23.1 24.2L22.9 24.0L22.6 23.8L22.4 23.6L22.2 23.4L21.9 23.1L21.7 22.9L21.5 22.7L21.3 22.4L21.0 22.2L20.8 22.0L20.6 21.8L20.3 21.5L20.1 21.3L19.9 21.1L19.6 20.9L19.4 20.7L19.1 20.5L18.9 20.3L18.6 20.1L18.3 19.9L18.1 19.8L17.8 19.6L17.6 19.4L17.3 19.2L17.0 19.0L16.7 18.9L16.5 18.7L16.2 18.6L15.9 18.4', 'M24.9 16.5L29.8 24.1'],
  ['M36.7 33.5L36.9 31.0L37.1 28.6L37.1 26.2L37.1 23.7L36.9 21.3L36.6 18.9L36.1 16.5L35.4 14.2L34.4 12.0L33.2 9.8L31.6 8.0L29.8 6.4L27.7 5.2L25.4 4.3L23.0 4.0L20.6 4.3L18.3 5.0L16.1 6.2L14.3 7.7L12.9 9.7L11.8 11.9L11.1 14.2L10.9 16.6L11.5 19.0L12.6 21.2L13.7 23.3L14.4 25.6L14.3 28.1L13.7 30.4L13.0 32.8L12.8 35.2L13.6 37.5L14.8 39.6L16.4 41.5L18.2 43.0L20.5 43.8L22.9 44.0L25.4 43.9L27.8 43.6L30.2 43.2L32.5 42.5L34.6 41.2L35.8 39.2L36.4 36.8L36.7 34.4z', '', 'M32.3 32.9L41.2 33.7']];
$('tracks').replaceChildren(...ROADS.map(([loop, above, line], i) => {
  const b = document.createElement('button'), road = (d) => `<path class="edge" d="${d}"/><path class="road" d="${d}"/>`;
  b.type = 'button';
  b.setAttribute('aria-label', `Track ${i + 1}`);
  b.innerHTML = `<svg viewBox="0 0 48 48">${road(loop)}${above && road(above)}<path class="line" d="${line}"/></svg><span class="key">${i + 1}</span>`;
  b.onclick = () => { pickTrack(i + 1); $('go').focus({ focusVisible: false }); };
  return b;
}));
function showTrack(n) { track = n; [...$('tracks').children].forEach((b, i) => b.setAttribute('aria-pressed', i + 1 === n)); garage.room.show(n); }
function pickTrack(n) {
  if (race || busy) return;
  sound.play('blip', 0.8 + n * 0.1);
  if (guest) { guest.link?.say({ t: 'track', n }); return; }
  showTrack(n);
  save.track = n; store();
  tellGarage();
}

// Where each view sits: 1 = all, 2 = top and bottom, 3 and 4 = quarters. As shares of the window, from the top left.
const RECTS = [[[0, 0, 1, 1]], [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]], [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]]];
const rects = () => RECTS[Math.min(race.views.length, 3) - 1];
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  const { camera, slots } = garage, a = innerWidth / innerHeight, gap = 7.4, list = shown(), n = list.length;
  camera.aspect = a;
  const wide = Math.max(n * gap, 9.5) / 2 / Math.tan(camera.fov * Math.PI / 360) / a; // far enough back that every turntable fits
  const far = Math.max(wide, 18);
  camera.position.set(0, far * 0.19, far); camera.lookAt(0, far * 0.055, 0); camera.updateProjectionMatrix(); // the same angles however far back
  garage.room.fit(camera, guest && n < picks.length ? -1.45 * far : -0.5 * far); // on a joined screen the others stand behind, still inside
  for (const s of slots) s.g.position.set(0, 0, 0);
  if (guest) { // on your own screen: your car in front with its buttons, the others in a row behind, clear of its roof
    const others = picks.map((_, i) => i).filter((i) => i !== guest.me), room = 2.2 * far * Math.tan(camera.fov * Math.PI / 360) * 2 * a * (a > 1.2 ? 0.41 : 0.33); // sideways: out past the colours
    others.forEach((seat, i) => { slots[seat].g.position.set((i - (others.length === 1 ? 1 : (others.length - 1) / 2)) * room * (others.length === 2 ? 2 : 1), 0, -1.2 * far); });
    return;
  }
  list.forEach((seat, i) => { slots[seat].g.position.x = (i - (n - 1) / 2) * camera.position.length() * Math.tan(camera.fov * Math.PI / 360) * 2 * a / n; });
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
    if (!paused && !waiting(now)) {
      race.step(dt, race.players.map((p, i) => { const c = race.mine.indexOf(i); return c >= 0 ? input(c) : p.input ?? IDLE; }));
      talk(now);
      if (race.state !== 'podium') { const p = race.mine.map((i) => race.players[i]).reduce((a, b) => (a.speed > b.speed ? a : b)); sound.motor(p.speed / (30 * race.gs)); }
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
  garage.room.draw(renderer, garage.camera, dt, t);
}

// ---------- on-track display, one per view ----------
let huds = [];
function buildHuds() {
  const R = rects();
  huds = race.views.map((v, i) => {
    const d = document.createElement('div'), [x, y, w, h] = R[i], human = race.mine.includes(v.r.who);
    d.className = 'hud';
    d.style.cssText = `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%`;
    d.innerHTML = `<div class="bar">${race.racers.map((r) => `<i class="${r === v.r ? 'me' : ''}" style="background:${r.paint}"></i>`).join('')}</div>${human ? `<div class="tank"><i></i></div><i class="side"></i><i class="side"></i>
      <button class="round touch horn" tabindex="-1" aria-label="Horn"><svg viewBox="0 0 24 24"><path d="M3 9v6h4l6 5V4L7 9zm13-1v8a5 5 0 0 0 0-8z"/></svg></button><button class="round touch boost" tabindex="-1" aria-label="Nitro"><svg viewBox="0 0 24 24"><path d="M13 2 5 14h5l-2 8 10-13h-6z"/></svg></button>` : ''}
      <div class="start"><i></i><i></i><i></i></div>`;
    if (human) {
      const boost = d.querySelector('.boost');
      d.querySelector('.horn').onpointerdown = () => honk(i);
      boost.onpointerdown = (e) => { boost.setPointerCapture(e.pointerId); thumbs[i] = true; burst[i] = performance.now() + 1500; }; // a tap is a whole burst, so the thumb can go back to steering
      boost.onpointerup = boost.onpointercancel = () => { thumbs[i] = false; };
    }
    return { d, dots: [...d.querySelectorAll('.bar i')], tank: d.querySelector('.tank'), boost: d.querySelector('.boost'), sides: [...d.querySelectorAll('.side')], r: v.r };
  });
  $('huds').replaceChildren(...huds.map((h) => h.d));
}
function drawHud() {
  huds.forEach((h, c) => {
    race.racers.forEach((r, i) => { h.dots[i].style.left = `${race.progress(r) * 100}%`; });
    if (!h.tank) return;
    const low = h.r.nitro < 0.3 && !h.r.boosting;
    h.tank.firstChild.style.transform = `scaleY(${h.r.nitro})`; h.tank.classList.toggle('low', low);
    h.boost.style.setProperty('--full', `${h.r.nitro * 100}%`); h.boost.classList.toggle('low', low); // on a touch screen the button is the tank
    h.sides.forEach((s, k) => s.classList.toggle('on', [...fingers.values()].some((f) => f.i === c && f.x === (k ? 1 : -1))));
  });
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
  for (const g of guests) g.seat = null;
  guests = guests.filter((g) => g.link);
  if (guest) guest.racing = false;
  if (fresh >= 0) { own[0].shape = save.shape = fresh; garage.slots[0].reveal = 0; store(); }
  setPlayers(locals + guests.length);
  $('go').focus({ focusVisible: false });
}
const shakeHead = (seats) => { seats.forEach((i) => { if (garage.slots[i]) garage.slots[i].shake = 0.7; }); sound.play('boop'); };
function go() {
  if (race || busy || (!$('parent').hidden && !guests.length)) return;
  if (guest) { if (guest.link) guest.link.say({ t: 'go' }); else shakeHead([guest.me]); return; }
  const locked = picks.slice(0, players).map((p, i) => (isOpen(p.shape) ? -1 : i)).filter((i) => i >= 0);
  if (locked.length) { shakeHead(locked); tellAll({ t: 'no', seats: locked }); return; } // not won yet: the shape shakes its head
  fresh = -1;
  change(start);
}
async function start() {
  guests = guests.filter((g) => g.link);
  picks = [...own.slice(0, locals), ...guests.map((g) => g.pick)]; players = picks.length;
  info = { t: 'race', track, picks: picks.map((p) => ({ ...p })), seed: (Math.random() * 1e9) | 0, speed: save.speed };
  guests.forEach((g, i) => { Object.assign(g, { seat: locals + i, ready: false, input: IDLE, heard: performance.now() }); g.link.say({ ...info, me: g.seat }); });
  await build(info, here(), false);
  patience = performance.now() + 8000;
}
async function build({ track, picks, seed, speed }, mine, follower) {
  const data = await load(track);
  race?.dispose();
  paused = false;
  burst.fill(0);
  race = new Race(data, picks, { speed, seed, mine, follower, on: happened });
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
  finish: () => { sound.play('fanfare'); if (guest) return; if (!save.openAll && save.won < CARS) { fresh = save.won++; } store(); },
  podium: () => { sound.motor(null); sound.music('music_podium'); document.body.classList.add('podium'); }, over: () => guest || change(leave),
};
const happened = (what, value) => { if (!race || !(value?.who >= 0) || race.mine.includes(value.who)) NOISE[what]?.(value); }; // other people's nitro is heard on their own screen
const skipPodium = () => { if (race?.state === 'podium' && race.endT > 2) { goHome(); return true; } return false; };

function pause() {
  if (!race || paused || busy || !$('parent').hidden || race.state === 'podium') return;
  setPaused(true);
  tellAll({ t: 'pause', on: true });
}
function resume() { setPaused(false); tellAll({ t: 'pause', on: false }); }
function setPaused(on) {
  if (!race || paused === on) return;
  paused = on;
  if (!on) { sound.duck(false); $('paused').hidden = true; document.activeElement?.blur(); return; }
  sound.motor(null); sound.duck(true);
  $('paused').hidden = false;
  $('resume').focus({ focusVisible: false });
}
const goHome = () => (guest?.link ? guest.link.say({ t: 'home' }) : change(leave)), again = () => (guest ? guest.link?.say({ t: 'again' }) : change(start));
$('go').onclick = go;
$('pause').onclick = pause;
$('resume').onclick = resume;
$('again').onclick = again;
$('home').onclick = goHome;

// ---------- several screens: the host runs the race, the others follow it (net.js carries the messages) ----------
const IDLE = { x: 0, nitro: false };
let info = null, patience = 0, sentAt = 0, queue = Promise.resolve();
const tellAll = (m, except) => { if (guest) guest.link?.say(m); else for (const g of guests) if (g !== except) g.link?.say(m); };
const inRace = (g) => race && g.seat !== null;
function tellGarage() { if (!guest) guests.forEach((g, i) => { if (!inRace(g)) g.link?.say({ t: 'garage', picks, track, me: locals + i, open: openCars() }); }); }
/** The host waits for every screen to have the track ready; a guest stands still when it stops hearing from the host. */
function waiting(now) { return guest ? now - guest.snapAt > 1200 : now < patience && guests.some((g) => inRace(g) && g.link && !g.ready); }
function talk(now) {
  if (now - sentAt < (guest ? 30 : 50)) return;
  sentAt = now;
  if (guest) { guest.link?.shout({ t: 'input', ...input(0) }); return; }
  if (!guests.length) return;
  for (const g of guests) if (inRace(g)) Object.assign(race.players[g.seat], { input: g.input, away: !g.link || now - g.heard > 2500 }); // a phone that sleeps: its car drives itself
  const snap = race.snapshot();
  for (const g of guests) if (inRace(g)) g.link?.shout(snap);
}
function welcome(link) { // host: someone scanned the code. Nothing they send is trusted: numbers are checked, the rest is ignored
  let g = null;
  const redraw = () => { if (!race) setPlayers(locals + guests.length); showLan(); };
  link.onSay = (m) => {
    if (!g) {
      if (m.t !== 'hello' || !net.isId(m.id)) return;
      g = guests.find((o) => o.id === m.id);
      if (g) { const old = g.link; g.link = link; old?.close(); } // the same phone, back again
      else {
        if (locals + guests.length >= 4) { link.say({ t: 'full' }); return; }
        const free = LIVERIES.findIndex((_, l) => !picks.some((p) => p.livery === l));
        g = { id: m.id, link, seat: null, ready: false, input: IDLE, heard: 0, pick: { shape: m.pick ? whole(m.pick.shape, 0, CARS - 1) : 1, livery: m.pick ? whole(m.pick.livery, 0, PAINTS - 1) : free } };
        guests.push(g);
      }
      if (inRace(g)) { g.ready = true; g.heard = performance.now(); link.say({ ...info, me: g.seat }); if (paused) link.say({ t: 'pause', on: true }); }
      redraw(); if (race) tellGarage();
      sound.play('blip', 1.3);
      return;
    }
    if (g.link !== link) return;
    const seat = g.seat ?? locals + guests.indexOf(g);
    if (m.t === 'input') { g.heard = performance.now(); g.input = { x: clamp(Number(m.x) || 0, -1, 1), nitro: m.nitro === true }; }
    else if (m.t === 'pick' && !race) { g.pick.shape = whole(m.shape, 0, CARS - 1); g.pick.livery = whole(m.livery, 0, PAINTS - 1); dress(seat); garage.slots[seat].pop = 1; tellGarage(); }
    else if (m.t === 'track' && Number.isInteger(m.n) && m.n >= 1 && m.n <= TRACKS) pickTrack(m.n);
    else if (m.t === 'ready') g.ready = true;
    else if (m.t === 'honk') { honkFrom(seat); tellAll({ t: 'honk', seat }, g); }
    else if (m.t === 'go') go();
    else if (!inRace(g)) return;
    else if (m.t === 'pause' && (m.on !== true || race.state !== 'podium')) { setPaused(m.on === true); tellAll({ t: 'pause', on: paused }, g); }
    else if (m.t === 'again') again();
    else if (m.t === 'home' && (paused || (race.state === 'podium' && race.endT > 2))) goHome();
  };
  const forget = link.onClose;
  link.onClose = () => {
    forget();
    if (g?.link !== link) return;
    g.link = null;
    if (!inRace(g)) guests = guests.filter((o) => o !== g); // mid-race the seat stays theirs
    redraw();
  };
}
const queued = (to) => { queue = queue.then(async () => { while (busy) await later(60); await change(to); }); };
function follow(link) { // guest: what the host tells us
  guest.link = link;
  linkSays('on');
  link.say({ t: 'hello', id: guest.id, pick: guest.last });
  link.onSay = (m) => {
    if (m.t === 'garage') {
      Object.assign(guest, { me: m.me, open: m.open }); picks = m.picks; showTrack(m.track);
      if (guest.racing) { guest.racing = false; queued(leave); } else if (!race) setPlayers();
    } else if (m.t === 'race') {
      guest.racing = true; guest.me = m.me; picks = m.picks; guest.snapAt = 0;
      queued(async () => { await build(m, [m.me], true); link.say({ t: 'ready' }); });
    } else if (m.t === 'snap') { if (race && guest.racing && m.cars.length === race.all.length && !(m.at < guest.at && guest.at - m.at < 1)) { guest.at = m.at; guest.snapAt = performance.now(); race.correct(m); } } // late ones are dropped
    else if (m.t === 'honk') honkFrom(m.seat);
    else if (m.t === 'pause') setPaused(m.on);
    else if (m.t === 'no') shakeHead(m.seats);
    else if (m.t === 'full') linkSays('full');
  };
}
const linkSays = (state) => { $('link').className = state; $('link').textContent = { on: '', full: spanish ? 'Ya hay 4 jugadores' : 'Already 4 players', blocked: spanish ? 'Encontré el juego, pero este navegador no logra llegar a él. Use el mismo Wi-Fi, apague la VPN o pruebe con Chrome.' : 'Found the game, but this browser cannot reach it. Use the same Wi-Fi, turn off any VPN, or try Chrome.', none: `${spanish ? 'Nadie comparte el código' : 'Nobody is sharing the code'} ${LAN}`, off: spanish ? 'Conectando…' : 'Connecting…' }[state]; };
const isLocalhost = /^(localhost|127\.|\[::1\])/.test(location.hostname);
function share(on) {
  if (!on) { host?.close(); host = null; sessionStorage.removeItem('lan'); showLan(); return; }
  let kept; try { kept = JSON.parse(sessionStorage.lan); } catch { /* first time */ }
  if (!net.isCode(kept?.code)) kept = { code: net.newCode(), token: net.newId() }; // kept so a reload does not kill the QR
  sessionStorage.lan = JSON.stringify(kept);
  host = { ok: false, url: `${location.origin}${location.pathname}?lan=${kept.code}`, ...net.host({ ...kept, onGuest: welcome, onState: (ok) => { host.ok = ok; showLan(); }, onTaken: () => { share(false); share(true); } }) }; // taken: another family got the same letters, draw again
  const q = qrcode(0, 'M');
  q.addData(host.url); q.make();
  $('qr').innerHTML = q.createSvgTag({ scalable: true, margin: 12 });
  showLan();
}
function showLan() {
  $('lan').textContent = guest ? (spanish ? 'Salir del juego compartido' : 'Leave the shared game') : host ? (spanish ? 'Dejar de compartir' : 'Stop sharing') : (spanish ? 'Jugar en varias pantallas' : 'Play on several screens');
  $('qr').hidden = $('lanSay').hidden = $('lanUrl').hidden = !host;
  if (!host) return;
  $('qr').hidden = !host.ok || isLocalhost;
  const n = guests.filter((g) => g.link).length;
  $('lanSay').textContent = isLocalhost ? (spanish ? 'Abra esta página con la dirección de red de este equipo (192.168…), no con localhost, para que otros puedan entrar.' : 'Open this page by this computer\'s network address (192.168…), not localhost, so others can get in.')
    : !host.ok ? (spanish ? 'Conectando… (se necesita internet solo para entrar)' : 'Connecting… (internet is needed only to join)')
      : `${spanish ? 'Escanee con el otro teléfono, en el mismo Wi-Fi. Conectados' : 'Scan with the other phone, on the same Wi-Fi. Connected'}: ${n}`;
  $('lanUrl').textContent = $('qr').hidden ? '' : host.url.replace(/^https?:\/\//, '');
}
$('lan').onclick = () => { if (guest) location.search = ''; else share(!host); };

// ---------- grown-up menu: only behind a 3 second hold ----------
let gearDown = false, padHold = false, held = 0, heldR = 0;
function watchHold(dt) {
  const on = gearDown || padHold || keys.has('F1');
  $('gear').classList.toggle('holding', on);
  held = on ? held + dt : 0;
  heldR = keys.has('KeyR') && playing() ? heldR + dt : 0;
  if (heldR >= 1) { heldR = 0; keys.delete('KeyR'); again(); }
  if (held >= 3 && $('parent').hidden) {
    gearDown = false; held = -1e9;
    if (race) pause();
    for (const k of ['speed', 'music', 'sfx']) $(k).value = save[k];
    $('openAll').checked = save.openAll;
    $('say').hidden = true;
    showLan();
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
$('done').onclick = () => { lesson = null; $('parent').hidden = true; if (!race) { setPlayers(players);  $('go').focus({ focusVisible: false }); } else $('resume').focus({ focusVisible: false }); };
if (spanish) {
  document.documentElement.lang = 'es';
  for (const e of document.querySelectorAll('[data-es]')) e.textContent = e.dataset.es;
}

// ---------- keyboard: four keys per player ----------
const keys = new Set(), pads = [], fingers = new Map(), thumbs = [false, false, false, false], burst = [0, 0, 0, 0];
const PLAY = {}; // key -> [player, left | right | horn | nitro]
[['KeyA', 'KeyD', 'KeyW', 'KeyS'], ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'], ['KeyJ', 'KeyL', 'KeyI', 'KeyK'], ['KeyV', 'KeyN', 'KeyG', 'KeyB']]
  .forEach((row, i) => row.forEach((k, j) => { PLAY[k] = [i, ['left', 'right', 'horn', 'nitro'][j]]; }));
const EXTRA = { Space: [0, 'nitro'], ShiftLeft: [0, 'nitro'], ShiftRight: [0, 'nitro'] };
/** Alone, the arrows are yours as well. */
function meaning(code) {
  const m = PLAY[code] ?? EXTRA[code];
  if (!m) return null;
  return locals === 1 && m[0] === 1 ? [0, m[1]] : m[0] < locals ? m : null;
}
const playing = () => race && !paused;
function input(i) {
  let x = pads[i]?.x ?? 0, nitro = !!pads[i]?.nitro || thumbs[i] || performance.now() < burst[i];
  for (const k of keys) { const m = meaning(k); if (m?.[0] === i) { if (m[1] === 'left') x--; if (m[1] === 'right') x++; if (m[1] === 'nitro') nitro = true; } }
  for (const f of fingers.values()) if (f.i === i) x += f.x;
  return { x: clamp(x, -1, 1), nitro };
}
function honk(control = 0) {
  const seat = seatOf(control);
  honkFrom(seat);
  tellAll({ t: 'honk', seat });
}
function honkFrom(seat) {
  sound.play('honk', [1, 0.84, 1.19, 0.71][seat] * (0.97 + Math.random() * 0.06), 110);
  if (playing()) race.honk(seat);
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
  if (/^Digit[1-4]$/.test(e.code)) pickTrack(+e.code[5]);
  else if (m && PLAY[e.code]) cycle(seatOf(m[0]), m[1] === 'left' ? -1 : m[1] === 'right' ? 1 : 0, m[1] === 'horn' ? -1 : m[1] === 'nitro' ? 1 : 0);
  else if (['Enter', 'Space'].includes(e.code)) { if (e.target.tagName !== 'BUTTON') go(); } // on a button the browser presses it
  else if (!['Tab', 'F1', 'ShiftLeft', 'ShiftRight'].includes(e.code)) honk();
});
addEventListener('keyup', (e) => keys.delete(e.code));

// ---------- touch or mouse: hold the left or right half of your own view to steer ----------
const view = $('view');
view.onpointerdown = (e) => {
  if (skipPodium()) return;
  if (!playing()) { honk(); return; }
  const x = e.clientX / innerWidth, y = e.clientY / innerHeight, i = rects().findIndex((r) => x >= r[0] && x < r[0] + r[2] && y >= r[1] && y < r[1] + r[3]);
  if (!race.mine.includes(race.views[i]?.r.who)) return;
  fingers.set(e.pointerId, { i, x: side(e, i) });
  view.setPointerCapture(e.pointerId);
};
const side = (e, i) => (e.clientX / innerWidth < rects()[i][0] + rects()[i][2] / 2 ? -1 : 1);
view.onpointermove = (e) => { const f = fingers.get(e.pointerId); if (f && race) f.x = side(e, f.i); }; // slide across to turn the other way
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
    if (start) pause(); else if (fresh.length && i < locals) honk(i);
  } else if (menuOpen()) {
    if (sx || sy) move(sx || -sy);
    if (press('nitro') || (unknown && fresh.length)) document.activeElement?.click?.();
    else if (start && $('parent').hidden) resume();
  } else if (i >= locals) { if (any && !busy && !guest && players < 4) { setPlayers(players + 1); sound.play('blip', 1.3); } } // a new friend joins
  else {
    if (sx || sy) cycle(seatOf(i), sx, sx ? 0 : -sy);
    if (press('nitro') || start || (unknown && fresh.length)) go(); else if (fresh.length && i === 0) pickTrack((track - 1 + (fresh[0] === 4 ? TRACKS - 1 : 1)) % TRACKS + 1); // player 1's spare buttons turn the pages; 4 = left shoulder
    else if (fresh.length) honk(i);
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
const letGo = () => { keys.clear(); fingers.clear(); thumbs.fill(false); };
addEventListener('blur', () => { letGo(); if (!guest && !guests.length) pause(); }); // with several screens, looking away on one must not stop the others
document.addEventListener('visibilitychange', () => { if (document.hidden) { letGo(); if (!guest) pause(); } sound.sleep(document.hidden); });

sound.setVolume(save.music, save.sfx);
showTrack(track);
if (guest) { document.body.classList.add('guest'); linkSays('off'); net.join(LAN, { onOpen: follow, onLost: (blocked) => { guest.link = null; if (blocked) linkSays('blocked'); else if ($('link').className !== 'none') linkSays('off'); }, onNobody: () => linkSays('none') }); }
leave();
if (!guest && sessionStorage.lan) share(true);
requestAnimationFrame(frame);
window.game = { get race() { return race; }, get players() { return players; }, get picks() { return picks; }, get guests() { return guests; }, get guest() { return guest; }, get host() { return host; }, get track() { return track; }, get outside() { return garage.room.shown; }, pickTrack, share, lobby: () => garage.slots.filter((s) => s.g.visible && s.node), save, pause, setPlayers, start: () => change(start), drawn: () => `${renderer.info.render.calls} draws, ${Math.round(renderer.info.render.triangles / 1000)}k triangles` }; // for test/browser.mjs
