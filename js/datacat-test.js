// Test page for Datacat's embed bridge (datacat-test.html). Shows Datacat, takes one card at a time
// and shows what Chatbox reads from it. Nothing is saved. Remove once the real screen is back.
import { readFiles } from './importer.js';

const ORIGIN = 'https://datacat.run';
const MSG = {
  init: 'datacat:st-bridge:init',
  ready: 'datacat:st-bridge:ready',
  prepare: 'datacat:st-character-card:prepare',
  card: 'datacat:st-character-card',
  ack: 'datacat:st-character-card:ack',
};
const MAX = 32 * 1024 * 1024;
const REQ = /^[\w.:-]{1,128}$/;
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const $ = (id) => document.getElementById(id);
const say = (t) => ($('status').textContent = t);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('');
const frame = $('frame');
const post = (data) => frame.contentWindow.postMessage({ ...data, nonce }, ORIGIN);
let connected = false;
let picUrl = '';

const isPng = (buf) => buf instanceof ArrayBuffer && buf.byteLength >= 64 && buf.byteLength <= MAX && PNG.every((x, i) => new Uint8Array(buf, 0, 8)[i] === x);

async function take(d) {
  const ack = (status, message) => post({ type: MSG.ack, requestId: d.requestId, status, message });
  if (!isPng(d.png)) {
    say('Failed: something arrived, but it isn’t a PNG card.');
    return ack('error', 'Chatbox couldn’t read that card.');
  }
  const m = d.metadata || {};
  const title = String(m.characterName || m.name || '').trim().slice(0, 80);
  const file = new File([d.png], 'card.png', { type: 'image/png' });
  file.cardTitle = title;
  try {
    const { cards, errors } = await readFiles([file]);
    const c = cards[0];
    if (!c) throw new Error(errors[0] || 'no character inside the picture');
    URL.revokeObjectURL(picUrl);
    $('pic').src = picUrl = URL.createObjectURL(file);
    $('name').textContent = c.title;
    $('info').textContent = `${plural(c.openings.length, 'opening')}, ${plural(c.lore.length, 'lore entry').replace('entrys', 'entries')}, ${Math.max(1, Math.round(file.size / 1024))} KB`;
    $('card').hidden = false;
    say('It works. The card arrived and Chatbox can read it. Nothing was saved.');
    ack('ok', 'Chatbox test: the card arrived.');
  } catch (e) {
    say(`Failed: the card arrived, but Chatbox couldn’t read it (${e?.message || e}).`);
    ack('error', 'Chatbox couldn’t read that card.');
  }
}

addEventListener('message', (e) => {
  if (e.source !== frame.contentWindow || e.origin !== ORIGIN) return;
  const d = e.data;
  if (!d || typeof d !== 'object') return;
  if (d.type === MSG.ready) {
    if (d.needsInit || d.nonce !== nonce) return post({ type: MSG.init, source: 'sillytavern-datacat-browser' });
    if (!connected) say('Connected. Open a character, then tap “Open in SillyTavern”.');
    connected = true;
    return;
  }
  if (d.nonce !== nonce || !REQ.test(String(d.requestId || ''))) return;
  if (d.type === MSG.prepare) {
    say('Datacat is building the card…');
    post({ type: MSG.ack, requestId: d.requestId, status: 'need-card', message: 'Ready for the card.' });
  } else if (d.type === MSG.card) take(d);
});

setTimeout(() => !connected && say('Failed: Datacat didn’t connect within 20 seconds.'), 20000);
const src = new URL(ORIGIN + '/characters/recent');
src.searchParams.set('dc_embed', 'st');
src.searchParams.set('dc_bridge_nonce', nonce);
frame.src = src.href;
