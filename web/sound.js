// Songs plus short effects. The browser only allows sound after the first press; unlock() is that press.
let ctx, musicOut, sfxOut, wanted, playing, engine;
const files = {}, last = {}, songs = {}, volume = { music: 0.7, sfx: 0.9 };

const load = (name) => (files[name] ??= fetch(`audio/${name}.mp3`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b))
  .catch((e) => { console.warn('no sound', name, e); return null; }));

export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new AudioContext();
  const limit = new DynamicsCompressorNode(ctx, { threshold: -6, ratio: 12 });
  limit.connect(ctx.destination);
  [musicOut, sfxOut] = [0, 0].map(() => { const g = ctx.createGain(); g.connect(limit); return g; });
  setVolume(volume.music, volume.sfx);
  for (const s of ['beep_low', 'beep_high', 'blip', 'honk', 'bump', 'nitro', 'whoosh', 'pop', 'fanfare']) load('sfx_' + s);
  if (wanted) music(wanted);
}
export function setVolume(m, s) {
  volume.music = m; volume.sfx = s;
  if (ctx) { musicOut.gain.value = m; sfxOut.gain.value = s; }
}
export const sleep = (on) => ctx?.[on ? 'suspend' : 'resume']();
/** The song steps back while the game is paused. */
export const duck = (on) => ctx && musicOut.gain.setTargetAtTime(volume.music * (on ? 0.25 : 1), ctx.currentTime, 0.2);

/** Songs are minutes long, so they stream through <audio> instead of being decoded into memory. */
export function music(name) {
  wanted = name;
  if (!ctx || playing === songs[name] && playing) return;
  const old = playing;
  if (old) { old.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.4); setTimeout(() => { if (playing !== old) old.tag.pause(); }, 1600); }
  if (!songs[name]) {
    const tag = new Audio(`audio/${name}.mp3`), gain = ctx.createGain();
    tag.loop = true;
    gain.gain.value = 0;
    ctx.createMediaElementSource(tag).connect(gain).connect(musicOut);
    songs[name] = { tag, gain };
  }
  playing = songs[name];
  playing.tag.currentTime = 0;
  playing.tag.play().catch(() => { playing = null; }); // not allowed yet: the next press tries again
  playing.gain.gain.setTargetAtTime(1, ctx.currentTime, 0.4);
}

/** Engine: k = speed as a share of cruising speed, null = silence. A pretend gearbox makes the pitch climb and drop. */
export async function motor(k) {
  if (!ctx) return;
  if (k === null) { if (engine?.gain) { engine.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.12); engine.node.stop(ctx.currentTime + 0.8); } engine = null; return; }
  if (!engine) {
    const mine = engine = {}, buffer = await load('loop_engine');
    if (engine !== mine || !buffer) return;
    const node = new AudioBufferSourceNode(ctx, { buffer, loop: true }), gain = ctx.createGain(); // mp3 adds a little silence at the ends: skip it
    node.loopStart = 0.05; node.loopEnd = buffer.duration - 0.05;
    gain.gain.value = 0;
    node.connect(gain).connect(sfxOut);
    node.start(0, 0.05);
    Object.assign(engine, { node, gain });
  }
  if (!engine.node) return;
  const g = Math.min(Math.max(k, 0) * 3, 3.999), gear = Math.floor(g);
  engine.node.playbackRate.setTargetAtTime(0.7 + gear * 0.12 + (g - gear) * 0.42, ctx.currentTime, 0.06);
  engine.gain.gain.setTargetAtTime(0.16 + 0.16 * Math.min(k, 1.4), ctx.currentTime, 0.1);
}
export async function play(name, rate = 1, gap = 70) {
  if (!ctx) return;
  const now = performance.now();
  if (now - (last[name] ?? -1000) < gap) return; // the same sound never stacks on itself
  last[name] = now;
  const buffer = await load('sfx_' + name);
  if (!buffer) return;
  const n = new AudioBufferSourceNode(ctx, { buffer, playbackRate: rate });
  n.connect(sfxOut);
  n.start();
}
