// Bots race every track through the same input a child uses. Good: drives the clean line. Bad: mashes at random.
// Usage: node web/test/bots.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { Race } from '../race.js';
import { random } from '../track.js';

let failed = 0;
const dir = new URL('../tracks/', import.meta.url), many = (n) => Array.from({ length: n }, (_, i) => ({ shape: i, livery: i }));
for (const file of readdirSync(dir).sort()) for (const [bot, players, seed] of [['good', 1, 1], ['good', 2, 2], ['good', 4, 3], ['bad', 1, 1], ['bad', 1, 2], ['bad', 2, 3]]) {
  const race = new Race(JSON.parse(readFileSync(new URL(file, dir))), many(players), { seed }), r = random(seed + 50);
  const inputs = race.players.map(() => ({ x: 0, nitro: false })), wait = inputs.map(() => 0);
  let honk = 4, lowest = 0, still = 0, stray = 0;
  while (race.state !== 'podium' && race.t < 600) {
    race.players.forEach((p, i) => {
      if (bot === 'bad') { if ((wait[i] -= 1 / 60) <= 0) { wait[i] = 0.2 + r() * 1.3; inputs[i] = { x: Math.round(r() * 2 - 1), nitro: r() < 0.5 }; if (r() < 0.3) race.honk(i); } return; }
      const e = race.state === 'race' ? race.bestX(p) - p.x : 0;
      inputs[i] = { x: Math.abs(e) < 0.3 ? 0 : Math.max(-1, Math.min(1, e / 2)), nitro: p.nitro > 0.5 && Math.abs(e) < 1 };
    });
    if ((honk -= 1 / 60) <= 0) { honk = 4; race.players.forEach((_, i) => race.honk(i)); }
    race.step(1 / 60, inputs);
    still = race.state === 'race' && race.players[0].speed < 1 ? still + 1 / 60 : 0;
    lowest = Math.max(lowest, still);
    if (race.state === 'race' && players === 1) stray = Math.max(stray, race.track.clear(race.views[0].camera.position)); // the camera stays over the road
    if (!race.all.every((q) => Number.isFinite(q.d + q.x + q.speed) && Math.abs(q.x) < 12)) throw new Error('a car left the road');
  }
  // In Godot the good bot took 143 s on track 1 with 10 bumps and led for 135 s.
  const ok = race.state === 'podium' && lowest < 8 && stray < 10 && (bot === 'bad' || players > 1 || (race.bumps < 20 && race.leadT > 20));
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${file} ${bot.padEnd(4)} ${players}p ${race.t.toFixed(0)}s bumps ${race.bumps} near ${race.nearMisses} led ${race.leadT.toFixed(0)}s longest stop ${lowest.toFixed(1)}s${stray ? ` camera ${stray.toFixed(1)} m off centre` : ''}`);
}
console.log(failed ? `BOTS FAIL (${failed})` : 'BOTS PASS');
process.exit(failed ? 1 : 0);
