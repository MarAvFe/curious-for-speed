// Several screens, one race. Browsers cannot listen on an address, but two of them can talk directly (WebRTC) once they have
// swapped one hello. That hello goes through PeerJS's free public server, only while sharing is on; the game itself never does.
const BROKER = 'wss://0.peerjs.com/peerjs?key=peerjs&version=1.5.4', PREFIX = 'curious-for-speed-', ABC = 'abcdefghjkmnpqrstuvwxyz23456789';
const letters = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((v) => ABC[v % ABC.length]).join('');
export const newCode = () => letters(4), newId = () => letters(12); // 4 letters: short enough to type. It only opens a game on the same network
export const isCode = (c) => /^[a-z0-9]{4}$/.test(c ?? ''), isId = (c) => /^[a-z0-9]{12}$/.test(c ?? '');

function broker(id, token, onMail, onState, onTaken) {
  let ws, beat, over = false;
  (function open() {
    ws = new WebSocket(`${BROKER}&id=${id}&token=${token}`);
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m.type === 'OPEN') onState(true); else if (m.type === 'ID-TAKEN' && onTaken) onTaken(); else if (m.type === 'ID-TAKEN' || m.type === 'ERROR') ws.close(); else onMail(m); };
    ws.onclose = () => { clearInterval(beat); if (over) return; onState(false); setTimeout(() => over || open(), 3000); };
    beat = setInterval(() => ws.readyState === 1 && ws.send('{"type":"HEARTBEAT"}'), 5000);
  })();
  return { mail: (type, dst, payload) => ws.readyState === 1 && ws.send(JSON.stringify({ type, payload, dst })), close() { over = true; clearInterval(beat); ws.close(); } };
}

/** A direct line to one other screen: say() always arrives, shout() may get lost but never waits. */
class Link {
  constructor(onOpen) {
    this.pc = new RTCPeerConnection(); // no STUN: same network only, and nobody learns the home's public address
    this.talk = this.pc.createDataChannel('talk', { negotiated: true, id: 0 });
    this.fast = this.pc.createDataChannel('fast', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
    this.heard = performance.now(); this.isOpen = false; this.onSay = this.onClose = () => {};
    for (const c of [this.talk, this.fast]) c.onmessage = (e) => { this.heard = performance.now(); let m; try { m = JSON.parse(e.data); } catch { return; } if (m && m.t !== 'ping') this.onSay(m); };
    this.talk.onopen = () => { this.isOpen = true; this.heard = performance.now(); onOpen(this); };
    this.talk.onclose = () => this.close();
    this.pc.onconnectionstatechange = () => { if (this.pc.connectionState === 'failed') this.close(); };
    this.timer = setInterval(() => { if (performance.now() - this.heard > (this.isOpen ? 8000 : 12000)) this.close(); else this.say({ t: 'ping' }); }, 1000);
  }
  say(m) { if (this.talk.readyState === 'open') this.talk.send(JSON.stringify(m)); }
  shout(m) { if (this.fast.readyState === 'open' && this.fast.bufferedAmount < 20000) this.fast.send(JSON.stringify(m)); }
  /** My half of the hello, with every way to reach me already inside. */
  async hello() {
    await this.pc.setLocalDescription();
    if (this.pc.iceGatheringState !== 'complete') await new Promise((r) => { this.pc.onicegatheringstatechange = () => this.pc.iceGatheringState === 'complete' && r(); setTimeout(r, 1500); });
    const { type, sdp } = this.pc.localDescription;
    return { type: 'data', connectionId: 'dc_race', label: 'dc_race', reliable: true, serialization: 'json', sdp: { type, sdp } }; // the server hangs up on a hello without all of these
  }
  close() { if (this.gone) return; this.gone = true; clearInterval(this.timer); this.pc.close(); this.onClose(); }
}

export function host({ code, token, onGuest, onState, onTaken }) {
  const links = new Set();
  const b = broker(PREFIX + code, token, async (m) => {
    if (m.type !== 'OFFER' || links.size > 8) return;
    const link = new Link(onGuest);
    links.add(link);
    link.onClose = () => links.delete(link);
    try { await link.pc.setRemoteDescription(m.payload.sdp); b.mail('ANSWER', m.src, await link.hello()); } catch (e) { console.warn('bad hello', e); link.close(); }
  }, onState, onTaken);
  return { close() { b.close(); for (const l of [...links]) l.close(); } };
}
/** Keeps trying until stop(): a phone that slept comes back by itself. */
export function join(code, { onOpen, onLost, onNobody }) {
  let link, b, found, over = false;
  (function attempt() {
    if (over) return;
    found = false;
    b = broker(PREFIX + newId(), newId(), (m) => {
      if (m.type === 'ANSWER') { found = true; link?.pc.setRemoteDescription(m.payload.sdp).catch(() => link.close()); }
      else if (m.type === 'EXPIRE') { link?.close(); onNobody(); } // nobody is sharing that code (yet)
    }, async (ok) => {
      if (!ok || link) return;
      link = new Link((l) => { b.close(); onOpen(l); });
      link.onClose = () => { const blocked = found && !link.isOpen; b.close(); link = null; onLost(blocked); setTimeout(attempt, 1500); };
      try { b.mail('OFFER', PREFIX + code, await link.hello()); } catch { link?.close(); }
    });
  })();
  return { stop() { over = true; b.close(); link?.close(); } };
}
