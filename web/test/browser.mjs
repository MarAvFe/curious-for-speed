// Opens the real page in headless Chrome: garage, buttons, keys, touch, split screen, finish and controllers work, saving works.
// Usage: node web/test/browser.mjs garage|drive|tracks|friends|finish|pad|lan|rejoin [screenshot folder]   (test.sh runs all parts at once; CHROME=/path if not found)
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const root = new URL('..', import.meta.url).pathname, [part, shots] = process.argv.slice(2);
const chrome = process.env.CHROME ?? globSync(join(homedir(), '.cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell')).sort().at(-1);
if (!chrome) { console.log('BROWSER FAIL no Chrome found; set CHROME'); process.exit(1); }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.mp3': 'audio/mpeg', '.jpg': 'image/jpeg' };
const server = createServer((q, a) => {
  const path = normalize(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html');
  try { const b = readFileSync(join(root, path)); a.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'text/plain' }).end(b); } catch { a.writeHead(404).end(); }
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const profile = mkdtempSync(join(tmpdir(), 'curious-for-speed-'));
const proc = spawn(chrome, ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--remote-debugging-port=0', `--window-size=${shots ? '1280,720' : ['lan', 'rejoin', 'finish', 'friends'].includes(part) ? '480,270' : '800,450'}`,
  '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let failed = 0;
const end = () => { proc.once('exit', () => { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); process.exit(failed ? 1 : 0); }); proc.kill(); };
const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${part}: ${name} ${more}`); };
setTimeout(() => { check('time', false, 'over 110 s'); end(); }, 110000);
process.on('uncaughtException', (e) => { check('run', false, e.stack); end(); });

const wsUrl = await new Promise((r) => { let b = ''; proc.stderr.on('data', (d) => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) r(m[0]); }); });
const page = (await (await fetch(`http://127.0.0.1:${new URL(wsUrl).port}/json/list`)).json()).find((p) => p.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const waiting = new Map(), errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description);
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errors.push(m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 600));
  waiting.get(m.id)?.(m.result); waiting.delete(m.id);
});
const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(`${expression}: ${r.exceptionDetails.exception?.description}`);
  return r.result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) if (await js(what)) return true; return false; };
const shot = async (name) => { if (shots) { await sleep(700); writeFileSync(join(shots, `${name}.png`), Buffer.from((await send('Page.captureScreenshot')).data, 'base64')); } };
const key = async (code, ms = 60) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: code }); await sleep(ms); await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: code }); };
const open = async (path = '') => { await send('Page.navigate', { url: base + path }); await until(path ? 'document.readyState === "complete"' : '!!window.game'); };
const visible = (q) => `!document.querySelector('${q}').hidden`;
const press = async (q) => { const [x, y] = await js(`(() => { const e = document.querySelector('${q}'); e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`); for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); };

await send('Runtime.enable'); await send('Page.enable');
// about 20 frames a second: these browsers draw without a graphics card, and flat out they starve each other
const calm = '{ const next = requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => setTimeout(() => next(f), 35); }'
  + (['lan', 'rejoin'].includes(part) && !shots ? 'for (const f of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) WebGL2RenderingContext.prototype[f] = () => {};' : ''); // the two-screen parts check messages, the others check the picture
await send('Page.addScriptToEvaluateOnNewDocument', { source: calm });
await send('Page.addScriptToEvaluateOnNewDocument', { source: 'if (!sessionStorage.kept) { localStorage.clear(); sessionStorage.kept = 1; }' });
const hold = (code, on) => send('Input.dispatchKeyEvent', { type: on ? 'keyDown' : 'keyUp', code, key: code });
const ready = () => until('!document.getElementById("fade").className');
const race = async () => { await js('game.start()'); await until('!!game.race'); await ready(); };
const skipTo = (s, more = '') => js(`(() => { const r = game.race; while (r.state === 'countdown') r.step(1 / 60, r.players.map(() => ({ x: 0, nitro: false }))); r.players.forEach((p, i) => { p.d = ${s} - i * 7; p.x = i * 3 - 3; }); r.views.forEach((v) => r.follow(v, 0, true)); ${more}; })()`);

if (part === 'garage') {
  if (shots) { await open('gallery.html'); await sleep(2500); await shot('gallery'); }
  await open(); await sleep(800); await shot('garage');
  await key('KeyD');
  check('D shows the next car, still locked', await js('game.picks[0].shape') === 1 && await js('game.save.shape') === 0);
  await key('Enter'); await sleep(600);
  check('a locked car does not start', !await js('!!game.race'));
  await key('ArrowLeft'); await key('KeyS');
  check('arrows work too when alone, and S changes the colour', await js('game.picks[0].shape + "," + game.picks[0].livery') === '0,1');
  await press('.paint:nth-of-type(3)');
  check('tapping a colour picks it, and only that one is marked', await js('game.save.livery') === 2 && await js('[...document.querySelectorAll(".paint")].map((b) => b.ariaPressed === "true" ? 1 : 0).join("")') === '001000');
  await key('Digit3');
  check('3 picks the third track', await js('game.save.track') === 3);
  await press('#tracks button:nth-child(2)');
  check('tapping a road picks that track, and only it is marked', await js('game.save.track + [...document.querySelectorAll("#tracks button")].map((b) => b.ariaPressed === "true" ? 1 : 0).join("")') === '20100');
  check('and that place appears outside the window', await until('game.outside === 2'));
  await press('#count button:nth-child(2)'); await sleep(200);
  check('two players open a second car', await js('game.save.won') === 2 && await js('document.querySelectorAll(".slot").length') === 2);
  await key('ArrowRight');
  check('the arrows are now player 2', await js('game.picks[0].shape + "," + game.picks[1].shape') === '0,2');
  await press('#count button:nth-child(4)'); await sleep(300); await shot('garage-4');
  await key('F1', 1500);
  check('a short hold does not open the grown-up menu', !await js(visible('#parent')));
  await hold('F1', true);
  check('a 3 second hold opens it', await until(visible('#parent'), 9000));
  await hold('F1', false); await shot('grown-ups');
  await press('#openAll'); await press('#done');
  await open(); await sleep(300);
  check('settings and car survive a reload', await js('game.save.openAll && game.picks[0].livery === 2'));
  await js(`localStorage['curious-for-speed'] = JSON.stringify({ won: 99, shape: -3, livery: 'red', speed: 1 / 0, pads: null })`);
  await open();
  check('a damaged save is repaired', await js('JSON.stringify([game.save.won, game.save.shape, game.save.livery, game.save.speed, game.save.pads])') === '[1,0,0,1,{}]');
}

if (part === 'drive') {
  await open();
  await press('#go');
  check('play starts a race', await until('!!game.race')); await ready();
  await shot('start');
  await skipTo(60);
  await hold('ArrowRight', true);
  check('arrow key steers right', await until('game.race.players[0].x > 2'));
  await hold('ArrowRight', false);
  await hold('Space', true);
  check('Space is nitro', await until('game.race.players[0].boosting'));
  await hold('Space', false);
  await key('Escape');
  check('Escape pauses', await js(visible('#paused')));
  const d = await js('game.race.players[0].d'); await sleep(400);
  check('nothing moves while paused', await js('game.race.players[0].d') === d);
  await key('Escape');
  check('Escape again goes on', await until(`game.race.players[0].d > ${d}`));
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const x = await js('game.race.players[0].x');
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 400, y: 250 }] });
  await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: 250 }] });
  check('dragging a finger left steers left', await until(`game.race.players[0].x < ${x} - 1.5`));
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  for (const s of [350, 800, 1270, 1600, 1950]) { await skipTo(s); await sleep(shots ? 900 : 200); await shot(`track-${s}`); }
  check('the track draws', await js('game.race.players[0].d') >= 1950, await js('game.drawn()'));
  await js('window.dispatchEvent(new Event("blur"))');
  check('leaving the window pauses', await js(visible('#paused')));
  await press('#again'); await until('game.race.state === "countdown"'); await ready();
  check('start again goes back to the lights', await js('game.race.players[0].d') < 0);
  await js('game.pause()'); await press('#home');
  check('home goes back to the garage', await until('!game.race'));
}

if (part === 'tracks') {
  await open();
  const songs = new Set();
  for (const [n, spots] of [[2, [250, 1500]], [3, [120, 500]], [4, [215, 1130]]]) {
    await js(`game.pickTrack(${n})`); await race();
    check(`track ${n} has its own things that move`, await js('game.race.alive.length') > 0 && await js('game.race.track.data.name') === ['', '', 'Red Canyon', 'Neon Downtown', 'Frost Pass'][n]);
    for (const s of spots) { await skipTo(s); await until(`game.race.players[0].d > ${s} + 3`); await shot(`track-${n}-${s}`); }
    songs.add(await js('game.race.track.data.music'));
    check(`track ${n} draws`, await js('+game.drawn().match(/[0-9]+k/)[0].slice(0, -1)') > 20, await js('game.drawn()'));
    await js('game.pause()'); await press('#home'); await until('!game.race'); await ready();
  }
  check('each track has its own song', songs.size === 3);
}

if (part === 'friends') {
  await open();
  for (const n of [2, 3, 4]) {
    await js(`game.setPlayers(${n}); game.picks.forEach((p, i) => { if (${n} === 2) p.shape = i % 2; })`);
    await race(); await skipTo(300);
    const code = ['ArrowRight', 'KeyL', 'KeyN'][n - 2], who = n - 1, x = await js(`game.race.players.map((p) => p.x)`);
    await hold(code, true);
    check(`${n} players: the last one steers with their own key`, await until(`game.race.players[${who}].x > ${x[who]} + 1`) && await js(`game.race.views.length`) === (n === 2 ? 2 : 4), await js('game.drawn()'));
    await hold(code, false);
    await shot(`split-${n}`);
    await js('game.pause()'); await press('#home'); await until('!game.race'); await ready();
  }
}

if (part === 'finish') {
  await open(); await race(); await skipTo(60);
  await js('game.race.players[0].d = 2 * game.race.length - 25');
  check('crossing the line ends the race', await until('game.race.state === "finish"'));
  await until('game.race.endT > 3.5', 30000); await shot('finish');
  check('a car is won and saved', (await js('localStorage["curious-for-speed"]')).includes('"won":2'));
  check('then the podium', await until('game.race.state === "podium"', 40000));
  await until('game.race.endT > 2.5', 30000); await shot('podium');
  await key('KeyX');
  check('any press goes back to the garage, with the new car', await until('!game.race && game.picks[0].shape === 1', 20000));
  await sleep(2500); await shot('new-car');
}

if (part === 'pad') { // a fake PS2 adapter: d-pad is one axis resting at 1.28, buttons are in odd places. A normal pad joins later.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.fakes = [{ index: 0, id: 'ps2', connected: true, mapping: '', axes: [0, 0, 1.28], buttons: Array.from({ length: 12 }, () => ({ pressed: false })) }];
    navigator.getGamepads = () => window.fakes;` });
  await open();
  const frames = () => js('new Promise((r) => { let n = 4; const f = () => (n-- ? requestAnimationFrame(f) : r()); f(); })'); // the game reads the pads once per frame
  const b = async (i, k = 0) => { await js(`fakes[${k}].buttons[${i}].pressed = true`); await frames(); await js(`fakes[${k}].buttons[${i}].pressed = false`); await frames(); };
  const hat = async (v) => { await js(`fakes[0].axes[2] = ${v}`); await frames(); await js('fakes[0].axes[2] = 1.28'); await frames(); };
  await sleep(500);
  for (const i of [9, 5]) { // straight out of the box
    await b(i);
    check(`button ${i} starts the race on a pad nobody has set up`, await until('!!game.race')); await ready();
    await js('game.pause()'); await press('#home');
    await until('!game.race'); await ready();
  }
  await hold('F1', true); await until(visible('#parent')); await hold('F1', false);
  await press('#teach'); await frames();
  await b(2);
  await hat(0.71); await hat(-0.43); await hat(-1); await hat(0.14);
  await b(7); await b(7); // the same button twice must not be taken for pause as well
  check('teaching waits for a button not used yet', (await js('document.getElementById("say").textContent')).includes('PAUSE'));
  await b(3);
  check('the controller is learned', await js('JSON.stringify(Object.keys(game.save.pads.ps2 ?? {}))') === '["left","right","up","down","nitro","pause"]');
  await press('#done'); await frames();
  await hat(-0.43);
  check('its d-pad picks the next car', await js('game.picks[0].shape') === 1);
  await hat(0.71);
  await js(`fakes.push({ index: 1, id: 'normal', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) })`); await frames();
  await b(0, 1);
  check('a second controller joins by pressing a button', await js('game.players') === 2 && !await js('!!game.race'));
  const was = await js('game.track'); await b(5);
  check('a spare button turns to the next track', await js('game.track') === was % 4 + 1);
  await b(0, 1);
  check('and can start the race', await until('!!game.race')); await ready();
  await skipTo(60);
  const x = await js('game.race.players.map((p) => p.x)');
  await js('fakes[0].axes[2] = -0.43; fakes[1].axes[0] = -1');
  check('each controller steers its own car', await until(`game.race.players[0].x > ${x[0]} + 1 && game.race.players[1].x < ${x[1]} - 1`));
  await js('fakes[0].axes[2] = 1.28; fakes[1].axes[0] = 0');
  await js('fakes[0].buttons[7].pressed = true');
  check('its nitro button works', await until('game.race.players[0].boosting && !game.race.players[1].boosting'));
  await js('fakes[0].buttons[7].pressed = false');
  await b(3); check('its pause button pauses', await js(visible('#paused')));
  await b(3); check('and goes on', !await js(visible('#paused')));
  await js('fakes.pop()');
  check('unplugging a controller pauses', await until(visible('#paused')));
}

if (part === 'lan' || part === 'rejoin') { // two screens: this tab hosts, a second tab scans the code. LIVE=1 uses the real public server for the hello
  const fake = `{ const Real = WebSocket; window.WebSocket = class {
    constructor(u) { if (!u.includes('peerjs')) return new Real(u); this.readyState = 0; this.id = new URL(u).searchParams.get('id'); this.c = new BroadcastChannel('broker');
      this.c.onmessage = (e) => { if (e.data.dst === this.id) this.onmessage({ data: JSON.stringify(e.data) }); };
      setTimeout(() => { this.readyState = 1; this.onmessage({ data: '{"type":"OPEN"}' }); }, 20); }
    send(d) { d = JSON.parse(d); if (d.dst) this.c.postMessage({ ...d, src: this.id }); }
    close() { this.readyState = 3; this.c.close(); } }; }`;
  const live = !!process.env.LIVE;
  if (!live) await send('Page.addScriptToEvaluateOnNewDocument', { source: fake });
  await open();
  if (part === 'rejoin') await js('game.share(true)');
  else {
  await hold('F1', true); await until(visible('#parent'), 9000); await hold('F1', false);
  check('nothing is shared until asked', await js('!game.host && document.getElementById("qr").hidden'));
  await press('#lan');
  }
  await until('game.host?.ok');
  if (shots) await js('document.getElementById("qr").hidden = false; document.getElementById("qr").scrollIntoView()'); await shot('lan-menu'); // hidden on localhost, where a phone could not follow it
  const url = await js('game.host.url');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const two = new WebSocket(page.webSocketDebuggerUrl.replace(/[^/]+$/, targetId));
  await new Promise((r) => two.addEventListener('open', r));
  const wait2 = new Map(); let id2 = 0;
  two.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') errors.push(`guest: ${m.params.exceptionDetails.exception?.description}`); wait2.get(m.id)?.(m.result); wait2.delete(m.id); });
  const send2 = (method, params = {}) => new Promise((r) => { wait2.set(++id2, r); two.send(JSON.stringify({ id: id2, method, params })); });
  const js2 = async (expression) => { const r = await Promise.race([send2('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }), sleep(4000)]); if (!r) return undefined; if (r.exceptionDetails) throw new Error(`${expression}: ${r.exceptionDetails.exception?.description}`); return r.result.value; };
  // without a graphics card, a tab that loads while the other one races can freeze for half a minute, hence the 4 s limit above (3 s in all on a real one)
  const until2 = async (what, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) if (await js2(what)) return true; return false; };
  const shot2 = async (name) => { if (shots) writeFileSync(join(shots, `${name}.png`), Buffer.from((await send2('Page.captureScreenshot')).data, 'base64')); };
  const touch2 = (type, ...p) => send2('Input.dispatchTouchEvent', { type, touchPoints: p.map(([x, y], i) => ({ x, y, id: i })) });
  await send2('Runtime.enable'); await send2('Page.enable');
  await send2('Page.addScriptToEvaluateOnNewDocument', { source: calm });
  if (!live) await send2('Page.addScriptToEvaluateOnNewDocument', { source: fake });
  await send2('Emulation.setDeviceMetricsOverride', { width: shots ? 740 : 370, height: shots ? 360 : 180, deviceScaleFactor: 1, mobile: true });
  await send2('Emulation.setTouchEmulationEnabled', { enabled: true });
  await send2('Page.navigate', { url });
  check('the second screen joins', await until('game.players === 2 && !!game.guests[0]?.link', 30000) && await until2('!!game.guest?.link && game.guest.me === 1'));
  if (part === 'lan') {
  await press('#done');
  check('and sees every car in the lobby', await until2('game.lobby().length === 2'));
  if (shots) { await js(`game.setPlayers(4)`); await until2('game.lobby().length === 4'); await sleep(900); await shot2('lan-phone-garage-4');
    await send2('Emulation.setDeviceMetricsOverride', { width: 390, height: 760, deviceScaleFactor: 1, mobile: true }); await sleep(900); await shot2('lan-phone-upright-4');
    await js('game.setPlayers(2)'); await until2('game.lobby().length === 2'); await sleep(900); await shot2('lan-phone-upright-2');
    await send2('Emulation.setDeviceMetricsOverride', { width: 740, height: 360, deviceScaleFactor: 1, mobile: true }); await sleep(900); }
  await shot2('lan-phone-garage');
  await js2('document.querySelectorAll(".paint")[4].click(); document.querySelector(".shape.right").click(); 0');
  check('its choices show on the first screen', await until('game.picks[1].livery === 4 && game.picks[1].shape === 2')); await shot('lan-garage');
  await js2('document.querySelector("#tracks button:nth-child(4)").click(); 0');
  check('either screen picks the track, both show it', await until('game.track === 4') && await until2('game.track === 4'));
  await js2('document.getElementById("go").click()'); await sleep(400);
  check('a locked car does not start there either', !await js('!!game.race'));
  await js2('document.querySelector(".shape.left").click(); 0'); await until('game.picks[1].shape === 1');
  await js2('document.getElementById("go").click()');
  check('either screen can start, each with its own full view', await until('!!game.race && game.race.views.length === 1 && game.race.views[0].r.who === 0') && await until2('!!game.race && game.race.views.length === 1 && game.race.views[0].r.who === 1'));
  check('both race on the chosen track', await js('game.race.track.data.name') === 'Frost Pass' && await js2('game.race.track.data.name') === 'Frost Pass');
  check('both leave the lights together', await until('game.race.state === "race"', 40000) && await until2('game.race.state === "race"'));
  await until('game.race.players[1].d > 20', 30000);
  await touch2('touchStart', shots ? [600, 150] : [320, 80]);
  check('holding the right side of the phone steers its car on both screens', await until2('game.race.players[1].x > 4') && await until('game.race.players[1].x > 3.5'));
  await touch2('touchEnd');
  await touch2('touchStart', shots ? [370, 290] : [185, 140]); await touch2('touchEnd');
  check('one tap on the middle button is a burst of nitro', await until('game.race.players[1].boosting')); await shot2('lan-phone-race');
  const far = []; for (let i = 0; i < 8; i++) { await sleep(250); const [a, b] = await Promise.all([js('game.race.all.map((r) => r.d)'), js2('game.race.all.map((r) => r.d)')]); far.push(Math.max(...a.slice(0, 4).map((d, k) => Math.abs(d - b[k])))); }
  far.sort((a, b) => a - b); check('both screens agree where the racers are', far[4] < 8, `(${far[4].toFixed(1)} m apart, ${await js2('Math.round(performance.now() - game.guest.snapAt)')} ms old)`);
  await js2('document.getElementById("pause").click()');
  check('pausing one pauses both', await until(visible('#paused')) && await until2(visible('#paused')));
  await js('document.getElementById("resume").click()');
  check('and going on too', await until2('document.getElementById("paused").hidden'));
  } else {
  await js('game.start()'); await until('game.race?.state === "race"', 40000); await until2('game.race?.state === "race"');
  await send2('Page.reload'); await sleep(300);
  check('a phone that drops out: its car drives on by itself', await until('game.race.players[1].away', 15000));
  check('and gets the same car back', await until2('window.game?.race?.state === "race" && game.race.views[0].r.who === 1', 60000) && await until('!game.race.players[1].away && game.guests.length === 1'));
  await js('game.race.players.forEach((p) => { p.d = 2 * game.race.length - 30; }); 0');
  check('the podium comes on both', await until('game.race.state === "podium"', 50000) && await until2('game.race.state === "podium"'));
  await until('game.race.endT > 2.2', 30000); await key('KeyX');
  check('and both go back to the garage', await until('!game.race', 20000) && await until2('!game.race', 20000) && await js('game.players') === 2);
  await send('Target.closeTarget', { targetId });
  check('leaving frees the seat', await until('game.players === 1', 15000));
  }
}

check('no errors in the console', errors.length === 0, errors.join('\n'));
end();
