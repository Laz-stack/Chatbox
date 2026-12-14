// Lounge (owner picks v49 Part 23: C2 home + Room 1): your characters as 3D models standing in a room.
// Home: the chosen one full screen in her room, her last line over her head, a strip of faces to switch.
// Room: talk face to face. Her replies float in a bar over her head; she reacts with her face and body,
// and to touch (pat her head, poke her cheek, high five). The Lounge talk is its own conversation,
// separate from the chats on Lines. A setting opens the Lounge straight into one character's room.
import { S, character, connectionFor, saveCharacters, saveSettings, storyName, meter, recordFare } from '../store.js';
import * as db from '../db.js';
import { esc, uid, estimateTokens, formatMessage, ago, reducedMotion } from '../util.js';
import { safeColor } from '../safe.js';
import { tabbar, toast, openMenu, openSheet, confirmSheet, autosize, arrow } from '../ui.js';
import { avatarTile } from '../avatar.js';
import { icon } from '../icons.js';
import { complete } from '../providers.js';
import { buildPrompt } from '../prompt.js';
import { listen, sttSupported, speakParts, stopParts } from '../voice.js';
import { ttsSupported } from '../tts.js';

// The 3D engine is big: it loads with the Lounge, not with the app.
const engine = () => import('../lounge3d.js');
// Names and picture lists, kept here too so screens can draw before the engine arrives.
const MODELS = [
  ['shino', 'Shino'],
  ['shibu', 'Shibu'],
  ['vivi', 'Vivi'],
  ['vita', 'Vita'],
  ['victoria', 'Victoria'],
  ['fumiriya', 'Fumiriya'],
];
const ROOMS = [
  ['comfy-cafe', 'Cafe', 0.5],
  ['metro-noord', 'Station', 4.71],
  ['lythwood-room', 'Garden window', 2.3],
  ['hotel-room', 'Bedroom', 3.14],
  ['reading-room', 'Reading room', 0],
  ['wooden-lounge', 'Lounge', 0],
];
const roomOf = (k) => ROOMS.find((r) => r[0] === k) || ROOMS[0];
const MOOD_NAME = { calm: 'Calm', happy: 'Happy', flustered: 'Flustered', sleepy: 'Sleepy', excited: 'Excited', sad: 'Sad', angry: 'Angry' };

const inLounge = () => S.characters.filter((c) => c.lounge?.model && !c.hidden);
const colorOf = (ch) => safeColor(ch?.line?.color);
const SEL = 'chatbox-lounge-sel';
const getSel = () => {
  try {
    return localStorage.getItem(SEL) || '';
  } catch {
    return '';
  }
};
const setSel = (id) => {
  try {
    localStorage.setItem(SEL, id);
  } catch {}
};

// A character's Lounge record (this device only): the Lounge conversation, her mood, your last visit.
async function visitOf(id) {
  const v = (await db.get('lounge:' + id)) || {};
  return { messages: [], mood: 'calm', lastVisit: 0, ...v };
}
const saveVisit = (id, v) => db.set('lounge:' + id, v);
const plainLine = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const lastLine = (v) => [...v.messages].reverse().find((m) => m.role === 'assistant' && !m.error);

// What the model is asked for in the Lounge, after your message: a short spoken reply and a hidden note.
const LOUNGE_ASK = (ch, room, you) =>
  `[Lounge: ${storyName(ch)} and ${you} are together in the ${room.toLowerCase()}, face to face. Reply as ${storyName(ch)} speaking out loud: one to three short sentences, small actions in *asterisks* only when they matter. Don't describe what ${you} does. At the very end add this note: [mood: calm|happy|flustered|sleepy|excited|sad|angry, move: none|wave|bow|nod|shake|jump|stretch|spin|clap|cheer|tilt]]`;
const DEMO_LINES = [
  ['*smiles* You came! I was hoping you would.', 'happy', 'wave'],
  ['*tilts head* Hm? What is it?', 'calm', 'tilt'],
  ['*looks away, cheeks pink* D-don’t stare like that…', 'flustered', 'none'],
  ['*stretches* It’s been a slow day. Stay a bit?', 'sleepy', 'stretch'],
  ['*claps* That’s great news!', 'excited', 'clap'],
];
let demoN = 0;
// Little things she does on her own while you're both quiet. Not saved, no AI.
const IDLE = {
  calm: ['*hums quietly*', '*looks around the room*', '*smooths her clothes*', '*waits for you to say something*'],
  happy: ['*smiles at you*', '*sways a little*', '*hums a happy tune*'],
  flustered: ['*glances at you, then away*', '*fidgets*', 'U-um…'],
  sleepy: ['*yawns*', '*rubs her eyes*', 'Mm… sleepy…'],
  excited: ['*bounces on her heels*', 'So? So?', '*can’t stop grinning*'],
  sad: ['*sighs*', '*stares at the floor*', '…'],
  angry: ['Hmph.', '*crosses her arms*', '*taps her foot*'],
};
// Quick replies above the dock: touches and small talk.
const QUICK = (n) => [`*pats ${n}'s head*`, 'High five!', 'How was your day?', `*hugs ${n}*`, 'You look nice today.'];
const TOUCH_TEXT = { pet: (n) => `*pats ${n}'s head*`, bonk: (n) => `*bonks ${n} on the head*`, bonk3: (n) => `*keeps bonking ${n}'s head*`, cheek: (n) => `*pokes ${n}'s cheek*`, five: () => '*high five*', poke: (n) => `*pokes ${n}*` };

function loadingHTML() {
  return `<div class="lg-load" id="lgLoad" role="status" aria-live="polite"><span class="lg-spin" aria-hidden="true"></span><span id="lgPct">Getting ready…</span></div>`;
}
const noWebGL = () => {
  try {
    const c = document.createElement('canvas');
    return !(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return true;
  }
};

// Load her model (built-in key or your own file) into a stage, with progress text.
async function loadInto(stage, ch, root) {
  const pct = root.querySelector('#lgPct');
  const box = root.querySelector('#lgLoad');
  box.hidden = false;
  box.classList.remove('err');
  pct.textContent = 'Getting ready…';
  const m = ch.lounge.model;
  let src = m;
  if (m === 'own') {
    src = await db.get('vrm:' + ch.id);
    if (!src) throw new Error('Her own model is on another device. Pick a body for this one in ⋯ › Change look.');
  }
  const ok = await stage.load(src, { onProgress: (p) => (pct.textContent = `Getting ${storyName(ch)} ready… ${Math.round(p * 100)}%`) });
  if (ok) box.hidden = true;
  return ok;
}
const failLoad = (root, e) => {
  const box = root.querySelector('#lgLoad');
  if (!box) return;
  box.hidden = false;
  box.classList.add('err');
  root.querySelector('#lgPct').textContent = navigator.onLine ? `Couldn’t load: ${e?.message || e}` : 'The first visit needs a connection to download her.';
};

// ---------- home (C2) ----------
export function loungeView({ home = false } = {}) {
  const list = inLounge();
  const main = S.settings.loungeMain && character(S.settings.loungeMain)?.lounge?.model ? S.settings.loungeMain : '';
  // The Lounge tab opens straight into your main character's room (Depot setting / ⋯ menu).
  if (!home && main) return loungeRoomView(main, { fromMain: true });
  if (!list.length) {
    return {
      html: `<div class="screen lg-empty"><h1>Lounge</h1>
        <p>Your characters as 3D models in a room of their own. Talk face to face, pat their head, see them react.</p>
        <a class="lg-cta press" href="#/lounge/add">${icon('plus', 18)} Add a character</a>
        <p class="lg-fine">Separate from your chats on Lines. Each model is a 6 to 8 MB download the first time.</p>
      </div>${tabbar('lounge')}`,
      depth: 0,
    };
  }
  let selId = list.some((c) => c.id === getSel()) ? getSel() : list[0].id;
  const tiles = () =>
    list
      .map(
        (c) =>
          `<button type="button" class="lg-tile press${c.id === selId ? ' on' : ''}" data-id="${esc(c.id)}" style="--c:${colorOf(c)}" aria-pressed="${c.id === selId}" aria-label="${esc(storyName(c))}">${c.lounge?.model && c.lounge.model !== 'own' ? `<img class="lg-face" src="lounge/models/${esc(c.lounge.model)}-face.webp" alt="" width="56" height="72">` : avatarTile(c, 56, { radius: 14 })}${c.id === main ? `<i class="lg-main" aria-hidden="true">${icon('pin', 12)}</i>` : ''}</button>`
      )
      .join('') + `<a class="lg-tile lg-add press" href="#/lounge/add" aria-label="Add a character">${icon('plus', 22)}</a>`;
  const html = `<div class="screen lg lg-home">
    <div class="lg-stage" id="lgStage">${loadingHTML()}</div>
    <button type="button" class="lg-go" id="lgGo"><span class="vh" id="lgGoTx"></span></button>
    <div class="lg-bar home" id="lgBar" hidden><b class="lg-who" id="lgWho"></b><span class="lg-tx" id="lgTx"></span></div>
    <button type="button" class="lg-round lg-more press" id="lgMore" aria-haspopup="menu" aria-label="More">${icon('more', 22)}</button>
    <div class="lg-shade" aria-hidden="true"></div>
    <div class="lg-meta"><h1 id="lgName"></h1><p id="lgMood"></p></div>
    <div class="lg-strip" id="lgStrip" role="group" aria-label="Characters in the Lounge">${tiles()}</div>
    <p class="lg-hint" aria-hidden="true">Tap to go in</p>
  </div>${tabbar('lounge')}`;

  let stage = null;
  let un = null;
  let dead = false;
  return {
    html,
    depth: 0,
    async mount(root) {
      const $ = (s) => root.querySelector(s);
      const bar = $('#lgBar');
      const show = async (id) => {
        selId = id;
        setSel(id);
        const ch = character(id);
        root.querySelectorAll('.lg-tile[data-id]').forEach((b) => {
          b.classList.toggle('on', b.dataset.id === id);
          b.setAttribute('aria-pressed', String(b.dataset.id === id));
        });
        root.querySelector('.lg-home')?.style.setProperty('--c', colorOf(ch));
        $('#lgName').textContent = storyName(ch);
        $('#lgGoTx').textContent = `Go in to ${storyName(ch)}’s room`;
        const v = await visitOf(id);
        if (dead || selId !== id) return;
        const line = lastLine(v);
        $('#lgMood').innerHTML = `<i class="lg-dot" aria-hidden="true"></i>${esc(MOOD_NAME[v.mood] || 'Calm')}${v.lastVisit ? ` · visited ${esc(ago(v.lastVisit) === 'now' ? 'just now' : ago(v.lastVisit) + ' ago')}` : ' · hasn’t met you here yet'}`;
        $('#lgWho').textContent = storyName(ch);
        $('#lgTx').innerHTML = formatMessage(line ? plainLine(line.alts[line.alt]).slice(0, 140) : v.lastVisit ? '*waves* Come in!' : '*looks up* Oh! Hi there.');
        bar.hidden = true;
        if (!stage) return;
        try {
          const r = roomOf(ch.lounge.room);
          await Promise.all([loadInto(stage, ch, root), stage.setRoom(r[0], r[2])]);
          if (dead || selId !== id) return;
          stage.setView('home');
          stage.setMood(v.mood || 'calm', true);
        } catch (e) {
          if (!dead && selId === id) failLoad(root, e);
        }
      };
      $('#lgStrip').addEventListener('click', (e) => {
        const b = e.target.closest('.lg-tile[data-id]');
        if (b && b.dataset.id !== selId) show(b.dataset.id);
      });
      $('#lgGo').addEventListener('click', () => (location.hash = '#/lounge/room/' + encodeURIComponent(selId)));
      $('#lgMore').addEventListener('click', (e) => homeMenu(e.currentTarget, selId, () => dispatchEvent(new HashChangeEvent('hashchange'))));
      if (noWebGL()) return failLoad(root, new Error('This browser can’t show 3D.'));
      try {
        const { createStage } = await engine();
        if (dead) return;
        stage = await createStage($('#lgStage'));
        if (dead) return stage.dispose();
        // Her line floats over her head once she's standing there.
        un = stage.onFrame(() => placeBar(stage, bar, $('#lgStage'), 0.14));
        await show(selId);
      } catch (e) {
        failLoad(root, e);
      }
    },
    unmount() {
      dead = true;
      un?.();
      stage?.dispose();
    },
  };
}

// Keep the bar over her head, inside the screen, with its tail pointing at her.
function placeBar(stage, bar, host, up) {
  if (!stage.loaded) return;
  const p = stage.headPoint(up);
  if (!p) return;
  if (bar.hidden) bar.hidden = false;
  const w = host.clientWidth;
  const bw = bar.offsetWidth;
  const top = parseFloat(getComputedStyle(bar).getPropertyValue('--top')) || 70;
  const x = Math.min(w - 12 - bw / 2, Math.max(12 + bw / 2, p.x));
  const y = Math.max(top + bar.offsetHeight, p.y);
  // No room above her head: drop the tail rather than point at nothing.
  bar.classList.toggle('no-tail', p.y < top + bar.offsetHeight - 4);
  bar.style.transform = `translate(${(x - bw / 2).toFixed(1)}px, ${(y - bar.offsetHeight).toFixed(1)}px)`;
  bar.style.setProperty('--tail', `${Math.min(bw - 22, Math.max(22, p.x - (x - bw / 2))).toFixed(1)}px`);
}

function homeMenu(anchor, id, refresh) {
  const ch = character(id);
  if (!ch) return;
  const isMain = S.settings.loungeMain === id;
  openMenu(anchor, [
    { icon: 'pin', label: isMain ? `Stop opening into ${storyName(ch)}’s room` : `Open the Lounge in ${storyName(ch)}’s room`, on: () => setMain(isMain ? '' : id, refresh) },
    { icon: 'edit', label: 'Change look or room', on: () => (location.hash = '#/lounge/edit/' + encodeURIComponent(id)) },
    { icon: 'plus', label: 'Add a character', on: () => (location.hash = '#/lounge/add') },
    '-',
    { icon: 'trash', label: 'Remove from the Lounge', danger: true, on: () => removeFromLounge(id) },
  ]);
}
function setMain(id, after) {
  S.settings.loungeMain = id;
  saveSettings();
  const ch = id && character(id);
  toast(ch ? `The Lounge now opens straight into ${storyName(ch)}’s room.` : 'The Lounge opens on everyone again.');
  after?.();
}
async function removeFromLounge(id) {
  const ch = character(id);
  if (!ch) return;
  const ok = await confirmSheet({ title: `Remove ${storyName(ch)} from the Lounge?`, body: 'Your Lounge talk with them is deleted too. Their chats on Lines stay.', ok: 'Remove', danger: true });
  if (!ok) return;
  delete ch.lounge;
  if (S.settings.loungeMain === id) (S.settings.loungeMain = ''), saveSettings();
  await Promise.all([saveCharacters(), db.del('lounge:' + id), db.del('vrm:' + id)]);
  toast(`${storyName(ch)} left the Lounge.`);
  if (location.hash === '#/lounge/home') dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = '#/lounge/home';
}

// ---------- setup: who, which body, which room ----------
export function loungeSetupView(editId = '') {
  const editing = editId && character(editId);
  const who = S.characters.filter((c) => !c.hidden && (editing ? c.id === editId : !c.lounge?.model));
  if (!who.length && !editing) {
    return {
      html: `<div class="screen lg-setup">${topbarHTML('Add to the Lounge')}<p class="lg-fine">${S.characters.length ? 'Everyone is already in the Lounge.' : 'Make a character on Lines first.'}</p></div>`,
      depth: 1,
    };
  }
  const pre = editing ? editId : new URLSearchParams(location.hash.split('?')[1] || '').get('c') || who[0].id;
  const st = { id: who.some((c) => c.id === pre) ? pre : who[0].id, model: editing?.lounge?.model || 'shino', room: editing?.lounge?.room || 'comfy-cafe', file: null };
  const html = `<div class="screen lg-setup">${topbarHTML(editing ? `${esc(storyName(editing))}’s look` : 'Add to the Lounge')}
    ${editing ? '' : `<h2 class="lg-h">Who</h2><div class="lg-who-row" role="radiogroup" aria-label="Who">${who
      .map((c) => `<button type="button" role="radio" class="lg-pick-who press" data-id="${esc(c.id)}" style="--c:${colorOf(c)}" aria-checked="${c.id === st.id}">${avatarTile(c, 64, { radius: 18 })}<span>${esc(storyName(c))}</span></button>`)
      .join('')}</div>`}
    <h2 class="lg-h">Body</h2>
    <div class="lg-grid" role="radiogroup" aria-label="Body">${MODELS.map(([k, n]) => `<button type="button" role="radio" class="lg-pick-model press" data-k="${k}" aria-checked="${st.model === k}"><img src="lounge/models/${k}.webp" alt="" width="150" height="200" loading="lazy"><span>${n}</span></button>`).join('')}
      <label class="lg-pick-model lg-own press" data-k="own" aria-checked="${st.model === 'own'}" role="radio" tabindex="0"><input type="file" accept=".vrm,.glb" class="vh" id="lgFile"><span class="lg-own-in">${icon('upload', 26)}<b>My own .vrm</b><small id="lgFileName">${st.model === 'own' ? 'On this phone' : 'From VRoid Studio or VRoid Hub'}</small></span></label>
    </div>
    <h2 class="lg-h">Room</h2>
    <div class="lg-grid rooms" role="radiogroup" aria-label="Room">${ROOMS.map(([k, n]) => `<button type="button" role="radio" class="lg-pick-room press" data-k="${k}" aria-checked="${st.room === k}"><img src="lounge/rooms/${k}-s.jpg" alt="" width="320" height="160" loading="lazy"><span>${n}</span></button>`).join('')}</div>
    <div class="lg-save sticky-cta"><span class="lg-sum" id="lgSum" aria-live="polite"></span><button type="button" class="lg-cta press" id="lgSave">${editing ? 'Save' : 'Add to the Lounge'}</button></div>
    <p class="lg-fine">Models: VRoid sample characters (pixiv), free to use. Rooms: Poly Haven (CC0).</p>
  </div>`;
  return {
    html,
    depth: 1,
    mount(root) {
      // What you're about to add, on the bar with the button, so the Room choice is never missed.
      const sum = () => {
        const who = character(st.id);
        const m = st.model === 'own' ? 'Own model' : MODELS.find(([k]) => k === st.model)?.[1];
        const r = ROOMS.find(([k]) => k === st.room)?.[1];
        root.querySelector('#lgSum').textContent = [who && storyName(who), m, r].filter(Boolean).join(' · ');
      };
      const pick = (sel, key, attr) =>
        root.querySelectorAll(sel).forEach((b) =>
          b.addEventListener('click', (e) => {
            if (b.dataset.k === 'own' && !st.file && !(editing?.lounge?.model === 'own')) return; // the file picker decides
            if (b.tagName === 'LABEL' && e.target.id === 'lgFile') return;
            st[key] = b.dataset[attr];
            root.querySelectorAll(sel).forEach((x) => x.setAttribute('aria-checked', String(x === b)));
            sum();
          })
        );
      sum();
      pick('.lg-pick-who', 'id', 'id');
      pick('.lg-pick-model', 'model', 'k');
      pick('.lg-pick-room', 'room', 'k');
      const own = root.querySelector('.lg-own');
      own.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), root.querySelector('#lgFile').click()));
      root.querySelector('#lgFile').addEventListener('change', (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        if (!/\.(vrm|glb)$/i.test(f.name)) return toast('Pick a .vrm file.', { kind: 'err' });
        if (f.size > 80 * 1024 * 1024) return toast('That model is over 80 MB, too big for a phone.', { kind: 'err' });
        st.file = f;
        st.model = 'own';
        root.querySelector('#lgFileName').textContent = f.name;
        root.querySelectorAll('.lg-pick-model').forEach((x) => x.setAttribute('aria-checked', String(x === own)));
        sum();
      });
      root.querySelector('#lgSave').addEventListener('click', async () => {
        const ch = character(st.id);
        if (!ch) return;
        try {
          if (st.model === 'own' && st.file) await db.set('vrm:' + ch.id, new Blob([await st.file.arrayBuffer()], { type: 'model/gltf-binary' }));
          else if (st.model !== 'own') await db.del('vrm:' + ch.id);
        } catch {
          return toast('Not enough space on this phone for that model.', { kind: 'err' });
        }
        ch.lounge = { ...(ch.lounge || {}), model: st.model, room: st.room, at: ch.lounge?.at || Date.now() };
        await saveCharacters();
        setSel(ch.id);
        location.hash = '#/lounge/room/' + encodeURIComponent(ch.id);
      });
    },
  };
}
const topbarHTML = (t) => `<header class="lg-top"><a class="lg-round press" href="#/lounge/home" aria-label="Back">${icon('back', 20)}</a><h1>${t}</h1></header>`;

// ---------- room (Room 1) ----------
export function loungeRoomView(id, { fromMain = false } = {}) {
  const ch = character(id);
  if (!ch?.lounge?.model) return null;
  const name = storyName(ch);
  const html = `<div class="screen lg lg-room" style="--c:${colorOf(ch)}">
    <div class="lg-stage" id="lgStage">${loadingHTML()}</div>
    <div class="lg-bar" id="lgBar" hidden><b class="lg-who">${esc(name)}</b><span class="lg-tx" id="lgTx" aria-live="polite"></span></div>
    <header class="lg-rtop">
      <a class="lg-round press" href="#/lounge/home" aria-label="${fromMain ? 'Everyone in the Lounge' : 'Back'}">${icon('back', 20)}</a>
      <div class="lg-chip">${ch.lounge?.model && ch.lounge.model !== 'own' ? `<img class="lg-chip-face" src="lounge/models/${esc(ch.lounge.model)}-face.webp" alt="" width="34" height="34">` : avatarTile(ch, 34, { radius: 17 })}<span><b>${esc(name)}</b><small id="lgMood">Calm</small></span></div>
      <button type="button" class="lg-round press" id="lgMore" aria-haspopup="menu" aria-label="More">${icon('more', 22)}</button>
    </header>
    <div class="lg-dock" id="lgDock">
      <button type="button" class="lg-pull press" id="lgHist" aria-haspopup="dialog">${icon('talk', 14)}<span id="lgCount">Talk so far</span></button>
      <div class="lg-quick" id="lgQuick">${QUICK(name).map((q) => `<button type="button" class="press" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <div class="lg-acts" id="lgActs">
        <button type="button" class="lg-act press" id="lgMoves" aria-haspopup="menu">${icon('moves', 22)}<span>Moves</span></button>
        <button type="button" class="lg-act big press" id="lgTalk"${sttSupported ? '' : ' hidden'}>${icon('mic', 30)}<span>Talk</span></button>
        <button type="button" class="lg-act press" id="lgType">${icon('talk', 22)}<span>Type</span></button>
      </div>
      <form class="lg-comp" id="lgComp" hidden>
        <button type="button" class="lg-round press" id="lgCompX" aria-label="Close the keyboard">${icon('x', 18)}</button>
        <textarea id="lgIn" rows="1" placeholder="Say something to ${esc(name)}…" aria-label="Your message" enterkeyhint="send"></textarea>
        <button type="submit" class="lg-send press" id="lgSend" aria-label="Send">${arrow(22, 'currentColor')}</button>
      </form>
    </div>
  </div>`;

  let stage = null;
  let un = null;
  let dead = false;
  let busy = false;
  let ctl = null;
  let idleT = 0;
  let mic = null;
  let voiceTurn = false;
  return {
    html,
    depth: 1,
    async mount(root) {
      const $ = (s) => root.querySelector(s);
      const bar = $('#lgBar');
      const tx = $('#lgTx');
      const visit = await visitOf(id);
      const since = visit.lastVisit ? Date.now() - visit.lastVisit : Infinity;
      const save = () => saveVisit(id, visit);
      const count = () => {
        const n = visit.messages.filter((m) => !m.touch).length;
        $('#lgCount').textContent = n ? `Talk so far · ${n}` : 'Nothing said yet';
      };
      count();
      const setMoodText = (m) => ($('#lgMood').textContent = MOOD_NAME[m] || 'Calm');
      setMoodText(visit.mood);
      const sayLine = (text, { live = false, idle = false } = {}) => {
        tx.innerHTML = text ? formatMessage(text) + (live ? '<span class="caret" aria-hidden="true"></span>' : '') : '<span class="lg-dots" aria-label="Thinking"><i></i><i></i><i></i></span>';
        bar.classList.toggle('idle', idle);
        tx.scrollTop = live ? 1e6 : 0;
      };
      const last = lastLine(visit);
      if (last) sayLine(plainLine(last.alts[last.alt]));
      else sayLine(`*looks up at you* Oh! Hi. I’m ${name}.`);
      // Idle chatter: when you're both quiet for a while she does something small on her own.
      const idleAgain = () => {
        clearTimeout(idleT);
        idleT = setTimeout(() => {
          if (dead || busy || document.hidden) return idleAgain();
          const lines = IDLE[stage?.mood] || IDLE.calm;
          const line = lines[(Math.random() * lines.length) | 0];
          sayLine(line, { idle: true });
          if (!/^\*/.test(line)) stage?.speak(line);
          idleAgain();
        }, 35000 + Math.random() * 40000);
      };

      // ---------- talking ----------
      const youName = S.persona?.name?.trim() || 'you';
      async function generate(arrival = '') {
        const conn = connectionFor(ch);
        if (!conn) return toast('Add a connection first.', { action: 'Add', onAction: () => (location.hash = '#/connection/new') });
        busy = true;
        root.querySelector('.lg-room')?.classList.add('busy');
        const at = visit.messages.length;
        sayLine('');
        const chatLike = { id: 'lounge:' + id, characterId: id, messages: arrival ? [...visit.messages, { id: 'arr', role: 'user', alts: [arrival], alt: 0 }] : visit.messages, notes: [], summary: null };
        const built = buildPrompt({ char: ch, chat: chatLike, conn, settings: S.settings, persona: S.persona, mode: 'reply' });
        const lastTurn = built.messages[built.messages.length - 1];
        if (lastTurn?.role === 'user') lastTurn.content += '\n\n' + LOUNGE_ASK(ch, roomOf(ch.lounge.room)[1], youName);
        const { stripNote, readThem } = await engine();
        let text = '';
        let error = null;
        const mt = meter();
        ctl = new AbortController();
        const d = DEMO_LINES[demoN++ % DEMO_LINES.length];
        try {
          await complete(conn, {
            system: built.system,
            messages: built.messages,
            signal: ctl.signal,
            stream: ch.stream !== false,
            maxTokens: 400,
            temperature: conn.temperature,
            character: { ...ch, demoText: () => `${d[0]} [mood: ${d[1]}, move: ${d[2]}]` },
            onUsage: mt.onUsage,
            onDelta(x) {
              if (dead) return;
              text += x;
              // Hide the note while it's being written.
              sayLine(stripNote(text).replace(/\[[^\]]*$/, '').trimEnd(), { live: true });
            },
          });
        } catch (e) {
          if (e.name !== 'AbortError') error = e;
        }
        ctl = null;
        busy = false;
        root.querySelector('.lg-room')?.classList.remove('busy');
        if (dead) return;
        if (!text.trim()) {
          sayLine(error ? `*looks confused* (Couldn’t reach the AI: ${error.message || error})` : '…', { idle: true });
          if (waiting && !error) {
            waiting = false;
            return generate();
          }
          waiting = false;
          return idleAgain();
        }
        const r = readThem(text);
        const clean = r.clean.replace(/\[[^\]]*$/, '').trim() || '…';
        sayLine(clean);
        stage?.setMood(r.mood);
        if (r.move) stage?.play(r.move);
        setMoodText(r.mood);
        // After you spoke with Talk, she answers out loud.
        if (voiceTurn && ttsSupported) {
          stage?.speak(clean);
          speakParts([{ text: clean, who: ch }], { onEnd: () => stage?.hush() });
        } else stage?.speak(clean);
        // Anything you said while she was talking goes after her line.
        const add = [{ id: uid(), role: 'assistant', alts: [clean], alt: 0, mood: r.mood, at: Date.now() }];
        if (arrival) add.unshift({ id: uid(), role: 'user', alts: [arrival], alt: 0, at: Date.now(), touch: true });
        visit.messages.splice(at, 0, ...add);
        visit.mood = r.mood;
        visit.lastVisit = Date.now();
        await save();
        count();
        mt.commit(built.total, estimateTokens(text), (i, o, c) => recordFare(conn, ch.id, i, o, c)).catch(() => {});
        if (waiting) {
          waiting = false;
          return generate();
        }
        idleAgain();
      }
      let waiting = false;
      async function send(text, { voice = false } = {}) {
        text = String(text || '').trim();
        if (!text) return;
        voiceTurn = voice;
        stopParts();
        const { readYou } = await engine();
        stage?.react(readYou(text));
        visit.messages.push({ id: uid(), role: 'user', alts: [text], alt: 0, at: Date.now() });
        visit.lastVisit = Date.now();
        await save();
        count();
        // She finishes her line first, then answers.
        if (busy) waiting = true;
        else generate();
      }

      // Touching her goes into the talk as an action, sent along with your next message.
      const onTouch = (kind) => {
        const t = TOUCH_TEXT[kind]?.(name);
        if (!t) return;
        const prev = visit.messages[visit.messages.length - 1];
        if (prev?.touch && prev.role === 'user' && prev.alts[0] === t) return;
        visit.messages.push({ id: uid(), role: 'user', alts: [t], alt: 0, at: Date.now(), touch: true });
        save();
        idleAgain();
      };

      // ---------- controls ----------
      const comp = $('#lgComp');
      const input = $('#lgIn');
      const openComp = (on) => {
        comp.hidden = !on;
        $('#lgActs').hidden = on;
        if (on) input.focus();
      };
      $('#lgType').addEventListener('click', () => openComp(true));
      $('#lgCompX').addEventListener('click', () => openComp(false));
      input.addEventListener('input', () => autosize(input, 120));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer: coarse)').matches) (e.preventDefault(), comp.requestSubmit());
      });
      comp.addEventListener('submit', (e) => {
        e.preventDefault();
        const t = input.value;
        input.value = '';
        autosize(input, 120);
        send(t);
      });
      $('#lgQuick').addEventListener('click', (e) => {
        const b = e.target.closest('[data-q]');
        if (b) send(b.dataset.q);
      });
      $('#lgMoves').addEventListener('click', async (e) => {
        const { MOVE_NAMES } = await engine();
        openMenu(
          e.currentTarget,
          Object.entries(MOVE_NAMES).map(([k, n]) => ({ label: n, on: () => stage?.play(k) }))
        );
      });
      const talk = $('#lgTalk');
      talk.addEventListener('click', () => {
        if (mic) return mic.stop(true);
        stopParts();
        talk.classList.add('on');
        talk.querySelector('span').textContent = 'Listening';
        sayLine('*listens*', { idle: true });
        mic = listen({
          onInterim: (t) => t && sayLine(`*listens* “${t}”`, { idle: true }),
          onFinal: (t) => send(t, { voice: true }),
          onEnd: () => {
            mic = null;
            talk.classList.remove('on');
            talk.querySelector('span').textContent = 'Talk';
          },
          onError: (why) => toast(why === 'blocked' ? 'Chatbox isn’t allowed to use the microphone. Allow it in the browser’s site settings.' : 'The microphone didn’t work. Try again, or tap Type.', { kind: 'err' }),
        });
      });
      $('#lgHist').addEventListener('click', () => historySheet(ch, visit, async () => {
        visit.messages = [];
        visit.mood = 'calm';
        await save();
        count();
        stage?.setMood('calm', true);
        setMoodText('calm');
        sayLine(`*smiles* Hi again.`);
      }));
      $('#lgMore').addEventListener('click', (e) => homeMenu(e.currentTarget, id, () => {}));

      if (noWebGL()) return failLoad(root, new Error('This browser can’t show 3D.'));
      try {
        const { createStage } = await engine();
        if (dead) return;
        stage = await createStage($('#lgStage'), { onTouch });
        if (dead) return stage.dispose();
        un = stage.onFrame(() => placeBar(stage, bar, $('#lgStage'), 0.2));
        const r = roomOf(ch.lounge.room);
        await Promise.all([loadInto(stage, ch, root), stage.setRoom(r[0], r[2])]);
        if (dead) return;
        stage.setView('room');
        stage.setMood(visit.mood || 'calm', true);
        setSel(id);
        // Back after a while: she notices you come in (one short AI line), else just a wave.
        if (since > 30 * 60 * 1000 && connectionFor(ch)) {
          const gap = since === Infinity ? 'This is the first time I visit you here.' : `I come back after ${ago(visit.lastVisit)} away.`;
          setTimeout(() => !dead && !busy && generate(`*walks into the room* (${gap})`), reducedMotion() ? 0 : 600);
        } else {
          stage.play('wave');
          idleAgain();
        }
        visit.lastVisit = Date.now();
        save();
      } catch (e) {
        failLoad(root, e);
      }
    },
    unmount() {
      dead = true;
      clearTimeout(idleT);
      ctl?.abort();
      mic?.stop(false);
      stopParts();
      un?.();
      stage?.dispose();
    },
  };
}

function historySheet(ch, visit, onClear) {
  const name = storyName(ch);
  const rows = visit.messages
    .map((m) =>
      m.role === 'assistant'
        ? `<div class="lg-h-them" style="--c:${colorOf(ch)}"><b>${esc(name)}</b><p>${formatMessage(m.alts[m.alt])}</p></div>`
        : `<div class="lg-h-you${m.touch ? ' touch' : ''}"><p>${formatMessage(m.alts[m.alt])}</p></div>`
    )
    .join('');
  openSheet({
    label: 'Talk so far',
    html: `<h2 class="sheet-title">Talk so far</h2><p class="lg-fine">Only in the Lounge, separate from your chats with ${esc(name)} on Lines.</p>
      <div class="lg-hist" id="lgHistLog">${rows || `<p class="lg-fine">Nothing said yet.</p>`}</div>
      ${visit.messages.length ? `<button type="button" class="pill press" id="lgClear">Start over</button>` : ''}`,
    onMount(sheet, close) {
      const log = sheet.querySelector('#lgHistLog');
      log.scrollTop = 1e6;
      sheet.querySelector('#lgClear')?.addEventListener('click', async () => {
        const ok = await confirmSheet({ title: 'Start the Lounge talk over?', body: `${name} forgets what you said here. Chats on Lines stay.`, ok: 'Start over', danger: true });
        if (!ok) return;
        await onClear();
        close();
      });
    },
  });
}
