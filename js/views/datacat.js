// Browse Datacat: datacat.run inside Chatbox, through Datacat's own embed bridge (the one its
// SillyTavern extension uses). Datacat adds an import button to each character; tapping it sends
// the character card (a PNG) here. Cards wait in the tray under the page and go through the usual
// import review together, so nothing is saved without you seeing it first.
//
// Datacat allows this only on its embed address (dc_embed=st); it closed that for a while in
// December 2026. If the page doesn't say hello, the tray offers #/datacat/steps instead: download
// the card there, then bring the file here.
//
// Safety: the page is Datacat's, running from its own address, so it can't read anything Chatbox
// keeps. Only messages from that frame, from exactly https://datacat.run, carrying this visit's
// random code are accepted, and a card has to be a real PNG under 32 MB. The frame can't steer
// Chatbox away (no top navigation). Chatbox never asks for anything inside it.
import { ibtn, icon, openSheet, toast } from '../ui.js';
import { esc } from '../util.js';
import { startImport } from './import.js';
import { hasApp, browseLink } from '../device.js';

const ORIGIN = 'https://datacat.run';
const START = ORIGIN + '/characters/recent';
// Datacat's pages that load with its import button. Its own search, tags and sort are on the page.
const PAGES = [
  ['Recent', '/characters/recent'],
  ['Fresh', '/fresh'],
  ['Creators', '/creators'],
];
const MSG = {
  init: 'datacat:st-bridge:init',
  ready: 'datacat:st-bridge:ready',
  prepare: 'datacat:st-character-card:prepare',
  card: 'datacat:st-character-card',
  ack: 'datacat:st-character-card:ack',
};
// Datacat's page only connects to a parent that introduces itself this way.
const PARENT = 'sillytavern-datacat-browser';
const MAX = 32 * 1024 * 1024;
const REQ = /^[\w.:-]{1,128}$/;
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// Cards waiting for review. Kept while Chatbox is open, so you can leave this screen and come back.
const tray = [];
// Saved by the import review: those cards leave the tray.
addEventListener('chatbox:imported', (e) => {
  const done = new Set(e.detail?.files || []);
  for (let i = tray.length - 1; i >= 0; i--) if (done.has(tray[i].file)) URL.revokeObjectURL(tray.splice(i, 1)[0].url);
});
const nameOf = (m) => String(m?.characterName || m?.name || 'Character').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Character';
const idOf = (m) => String(m?.datacatCharacterId || m?.characterId || '').trim().toLowerCase().slice(0, 64);

function isPng(buf) {
  if (!(buf instanceof ArrayBuffer) || buf.byteLength < 64 || buf.byteLength > MAX) return false;
  const b = new Uint8Array(buf, 0, 8);
  return PNG.every((x, i) => b[i] === x);
}

export function datacatView() {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('');
  const embed = (path) => {
    const u = new URL(ORIGIN + path);
    u.searchParams.set('dc_embed', 'st');
    u.searchParams.set('dc_bridge_nonce', nonce);
    return u.href;
  };
  const html = `<div class="screen no-tab dc-screen">
    <div class="topbar">${ibtn('back', 'Back', { href: '#/' })}<h1 class="tb-title dc-tt">Datacat<small>“Open in SillyTavern” sends it here</small></h1><a class="ibtn ghost press" href="${START}" target="_blank" rel="noopener noreferrer" aria-label="Open Datacat in your browser">${icon('link', 18)}</a></div>
    <div class="dc-pages" id="dcPages" role="group" aria-label="Datacat pages">${PAGES.map(([t, p], i) => `<button type="button" class="press" data-p="${p}" aria-pressed="${!i}">${t}</button>`).join('')}</div>
    <div class="dc-frame" id="dcBox"><p class="dc-wait" id="dcWait">Opening Datacat…</p>
      <iframe id="dcFrame" title="Datacat’s page (datacat.run)" src="${esc(embed(PAGES[0][1]))}" referrerpolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals"></iframe>
      <div class="dc-tray" id="dcTray">
        <button type="button" class="dc-list press" id="dcList"><span class="dc-stack" id="dcStack" aria-hidden="true"></span><span class="dc-tx"><b id="dcT"></b><small id="dcS"></small></span></button>
        <button type="button" class="dc-go press" id="dcGo">Review</button>
        <a class="dc-go press" id="dcOpen" href="#/datacat/steps" hidden>Other way</a>
      </div>
    </div>
    <p class="vh" id="dcSt" role="status" aria-live="polite"></p>
  </div>`;

  let root = null;
  let frame, trayEl, connected = false, quiet = false, quietTimer = 0;
  const post = (data) => frame?.contentWindow?.postMessage({ ...data, nonce }, ORIGIN);
  const ack = (requestId, status, message) => post({ type: MSG.ack, requestId, status, message });

  // The tray is updated in place: the status line stays one element (so it's announced), focus
  // stays where it was, and only a newly arrived picture animates in.
  // The tray slides up only when there's something in it (or Datacat isn't answering), floating
  // at the foot of the page; the page shortens under it so Datacat's own buttons stay reachable.
  // It's updated in place, so focus stays put, and only a newly arrived card pops in.
  const paint = (added = false) => {
    if (!root) return;
    const $ = (x) => root.querySelector(x);
    const n = tray.length;
    const on = n > 0 || quiet;
    $('#dcTray').classList.toggle('on', on);
    $('#dcBox').classList.toggle('tray-on', on);
    $('#dcT').textContent = n ? `${n} card${n === 1 ? '' : 's'} waiting` : 'Datacat isn’t answering';
    $('#dcS').textContent = n ? tray.map((c) => c.name).join(', ') : 'Download a card instead';
    const st = n ? `${n} card${n === 1 ? '' : 's'} waiting: ${tray.at(-1).name} arrived.` : quiet ? 'Datacat isn’t answering. Download a card instead.' : '';
    if ($('#dcSt').textContent !== st) $('#dcSt').textContent = st;
    const stack = $('#dcStack');
    const shown = tray.slice(-3);
    stack.replaceChildren(...shown.map((c, i) => Object.assign(document.createElement('img'), { src: c.url, alt: '', className: added && i === shown.length - 1 ? 'pop' : '' })));
    stack.querySelectorAll('img').forEach((im, i) => im.style.setProperty('--r', [-6, 4, -2][i] + 'deg'));
    stack.hidden = !n;
    $('#dcList').disabled = !n;
    $('#dcList').setAttribute('aria-label', n ? `See the ${n} waiting card${n === 1 ? '' : 's'}` : 'Datacat isn’t answering');
    $('#dcGo').hidden = !n;
    $('#dcOpen').hidden = !!n || !quiet;
  };
  const LIMIT = 20;
  const LIMIT_BYTES = 120 * 1024 * 1024;

  function onMessage(e) {
    if (!frame || e.source !== frame.contentWindow || e.origin !== ORIGIN) return;
    const d = e.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === MSG.ready) {
      // Introduce ourselves when Datacat asks (first load, or after it reloads inside the frame).
      if (d.needsInit || d.nonce !== nonce) return post({ type: MSG.init, source: PARENT });
      if (!connected) (connected = true), (quiet = false), clearTimeout(quietTimer), (root.querySelector('#dcWait').hidden = true), paint();
      return;
    }
    if (d.nonce !== nonce || !REQ.test(String(d.requestId || ''))) return;
    const m = d.metadata && typeof d.metadata === 'object' ? d.metadata : {};
    if (d.type === MSG.prepare) {
      const id = idOf(m);
      if (id && tray.some((c) => c.id === id)) return ack(d.requestId, 'existing', 'Already waiting in Chatbox. Review it there.');
      if (tray.length >= LIMIT) return ack(d.requestId, 'error', `Chatbox holds ${LIMIT} cards at a time. Review those first.`);
      return ack(d.requestId, 'need-card', 'Ready for the card.');
    }
    if (d.type === MSG.card) {
      if (!isPng(d.png)) return ack(d.requestId, 'error', 'Chatbox couldn’t read that card.');
      const id = idOf(m);
      if (id && tray.some((c) => c.id === id)) return ack(d.requestId, 'existing', 'Already waiting in Chatbox. Review it there.');
      if (tray.length >= LIMIT || tray.reduce((a, c) => a + c.file.size, 0) + d.png.byteLength > LIMIT_BYTES) return ack(d.requestId, 'error', 'Chatbox’s tray is full. Review those cards first.');
      const name = nameOf(m);
      const blob = new Blob([d.png], { type: 'image/png' });
      const file = new File([blob], `${name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'character'}.png`, { type: 'image/png' });
      file.cardTitle = name; // the title as Datacat shows it, kept for the character's name
      tray.push({ id, name, file, url: URL.createObjectURL(blob) });
      paint(true);
      ack(d.requestId, 'ok', `Added to Chatbox. ${tray.length} waiting for review.`);
    }
  }

  // If Datacat never says hello (changed bridge, blocked page), say so instead of waiting forever.
  const listen = () => {
    connected = quiet = false;
    clearTimeout(quietTimer);
    quietTimer = setTimeout(() => !connected && ((quiet = true), paint()), 15000);
    paint();
  };
  // replace(): the frame's pages don't pile up behind the phone's Back button.
  function open(b) {
    root.querySelectorAll('#dcPages button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    root.querySelector('#dcWait').hidden = false;
    frame.contentWindow.location.replace(embed(b.dataset.p));
    listen();
  }

  function manage() {
    openSheet({
      label: 'Waiting cards',
      // Back on the tray, focus lands on something that's still there.
      onClose: refocus,
      html: `<h2 class="sheet-title">Waiting to review</h2><div class="group dc-wl" id="dcWl"></div>
        <div class="sheet-actions"><button type="button" class="btn-primary plate press" data-x><span>Keep browsing</span></button><button type="button" class="btn-primary press" data-go><span>Review</span></button></div>`,
      onMount(s, close) {
        const list = s.querySelector('#dcWl');
        const draw = () =>
          (list.innerHTML = tray.length
            ? tray.map((c, i) => `<div class="dc-wr"><img src="${c.url}" alt=""><b>${esc(c.name)}</b><button type="button" class="ibtn ghost press" data-rm="${i}" aria-label="Remove ${esc(c.name)}">${icon('x', 16)}</button></div>`).join('')
            : `<p class="dc-none">Nothing waiting.</p>`);
        draw();
        list.addEventListener('click', (e) => {
          const b = e.target.closest('[data-rm]');
          if (!b) return;
          const [gone] = tray.splice(+b.dataset.rm, 1);
          if (gone) URL.revokeObjectURL(gone.url);
          draw();
          paint();
          (list.querySelector('[data-rm]') || s.querySelector('[data-x]')).focus();
        });
        s.querySelector('[data-x]').addEventListener('click', () => close());
        s.querySelector('[data-go]').addEventListener('click', () => (close(), review()));
      },
    });
  }
  function refocus() {
    setTimeout(() => {
      const a = document.activeElement;
      if (a && a !== document.body && !a.closest('[hidden]')) return;
      (root?.querySelector('.dc-tray.on #dcList:not(:disabled)') || root?.querySelector('.topbar .ibtn'))?.focus();
    }, 360);
  }
  // Cards stay in the tray until the import review saves them; backing out keeps them.
  function review() {
    if (!tray.length) return toast('Nothing waiting yet.');
    startImport(tray.map((c) => c.file));
  }

  return {
    html,
    depth: 2,
    mount(r) {
      root = r;
      frame = r.querySelector('#dcFrame');
      trayEl = r.querySelector('#dcTray');
      addEventListener('message', onMessage);
      listen();
      r.querySelector('#dcPages').addEventListener('click', (e) => {
        const b = e.target.closest('[data-p]');
        if (b) open(b);
      });
      trayEl.addEventListener('click', (e) => {
        if (e.target.closest('#dcGo')) review();
        else if (e.target.closest('#dcList')) manage();
      });
    },
    unmount() {
      removeEventListener('message', onMessage);
      clearTimeout(quietTimer);
      frame = null;
    },
  };
}

// ---------- #/datacat/steps: the way in when Datacat won't show inside Chatbox ----------
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export function datacatStepsView() {
  const share = installed()
    ? `<p class="dcb-tip"><b>Quicker:</b> after Download, tap <b>Share › Chatbox</b> in Chrome’s download message (or in Downloads). It opens the review straight away.</p>`
    : `<p class="dcb-tip"><b>Quicker:</b> install Chatbox (Chrome ⋮ › Add to Home screen). Then after Download, tap <b>Share › Chatbox</b> and the card opens here straight away.</p>`;
  // With the Chatbox Android app: Datacat opens in its own browser, and Download goes straight to
  // the review. Nothing to pick.
  if (hasApp())
    return {
      html: `<div class="screen no-tab dcb-screen">
    <div class="topbar">${ibtn('back', 'Back', { href: '#/' })}</div>
    <h1 class="t2 dcb-h">Datacat<span class="sub">Find a character there, bring the card here</span></h1>
    <ol class="dcb-steps">
      <li><a class="dcb-step press" href="${browseLink(START)}"><span class="dcb-n" aria-hidden="true">1</span><span class="dcb-tx"><b>Browse Datacat</b><small>Find a character and tap Download. The card comes straight back here.</small></span>${icon('link', 20)}</a></li>
      <li><label class="dcb-step press"><span class="dcb-n dcb-n-alt" aria-hidden="true">or</span><span class="dcb-tx"><b>Import a card I already have</b><small>PNG, JSON, ZIP or CHARX</small></span>${icon('upload', 20)}<input type="file" class="vh" id="dcFile" multiple accept=".png,.json,.zip,.charx,image/png,application/json,application/zip"></label></li>
    </ol>
    <p class="dcb-tip"><b>Also:</b> any card file on your phone has <b>Open with › Chatbox</b> and <b>Share › Import to Chatbox</b>.</p>
    <p class="fhint">You check each card in the review before anything is saved.</p>
  </div>`,
      depth: 2,
      mount: pickFiles,
    };
  const html = `<div class="screen no-tab dcb-screen">
    <div class="topbar">${ibtn('back', 'Back', { href: '#/' })}</div>
    <h1 class="t2 dcb-h">Datacat<span class="sub">Find a character there, bring the card here</span></h1>
    <ol class="dcb-steps">
      <li><a class="dcb-step press" href="${START}" target="_blank" rel="noopener noreferrer"><span class="dcb-n" aria-hidden="true">1</span><span class="dcb-tx"><b>Open Datacat</b><small>Opens in Chrome. Find a character and tap Download.</small></span>${icon('link', 20)}</a></li>
      <li><label class="dcb-step press"><span class="dcb-n" aria-hidden="true">2</span><span class="dcb-tx"><b>Import the card I downloaded</b><small>Your newest downloads are at the top</small></span>${icon('upload', 20)}<input type="file" class="vh" id="dcFile" multiple accept=".png,.json,.zip,.charx,image/png,application/json,application/zip"></label></li>
    </ol>
    ${share}
    <p class="fhint">You check each card in the review before anything is saved.</p>
  </div>`;
  return {
    html,
    depth: 2,
    mount: pickFiles,
  };
}

function pickFiles(root) {
  root.querySelector('#dcFile').addEventListener('change', (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (files.length) startImport(files);
  });
}

// #/shared: what Android's Share sheet sent to the installed app. The service worker kept the files
// (and any link) in a cache for a moment; take them out and open the usual import review.
export async function sharedView() {
  let files = [];
  let link = '';
  let info = '';
  try {
    const cache = await caches.open('chatbox-share');
    for (const req of await cache.keys()) {
      const res = await cache.match(req);
      const path = new URL(req.url).pathname;
      if (path.endsWith('/shared/link')) link = (await res.text()).trim();
      else if (path.endsWith('/shared/info')) info = (await res.text()).trim();
      else {
        const name = decodeURIComponent(res.headers.get('x-name') || 'card.png');
        files.push(new File([await res.blob()], name, { type: res.headers.get('content-type') || '' }));
      }
      await cache.delete(req);
    }
  } catch {}
  setTimeout(async () => {
    // Replace #/shared first, so Back from the review doesn't land here again.
    if (files.length) return location.replace('#/'), setTimeout(() => startImport(files), 0);
    if (link) {
      const { linkImportSheet } = await import('../linkimport.js');
      location.replace('#/');
      setTimeout(() => linkImportSheet(link), 300);
      return;
    }
    location.replace('#/');
    toast(`Nothing came through. Share the downloaded card file, not the page.${info ? ` (Chatbox got: ${info})` : ''}`, { ms: 12000 });
  }, 0);
  return { html: `<div class="screen no-tab"><p class="dcb-wait">Opening the card…</p></div>`, depth: 2, mount() {} };
}

// #/take?p=PORT&t=CODE&n=COUNT: the Chatbox Android app downloaded cards in its card browser and
// is holding them for two minutes on this phone only (127.0.0.1), behind a one-time code. Fetch
// them and open the import review.
export async function takeView() {
  const q = new URLSearchParams(location.hash.slice(location.hash.indexOf('?') + 1));
  const port = Number(q.get('p'));
  const code = String(q.get('t') || '');
  const n = Math.min(20, Number(q.get('n')) || 1);
  const files = [];
  let why = '';
  if (port > 0 && port < 65536 && /^[0-9a-f]{16,64}$/.test(code))
    for (let i = 0; i < n; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/card/${i}?t=${code}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`the app said ${res.status}`);
        const name = decodeURIComponent(res.headers.get('x-name') || 'card.zip');
        files.push(new File([await res.blob()], name, { type: res.headers.get('content-type') || '' }));
      } catch (e) {
        why = e?.message || String(e);
      }
    }
  else why = 'the link was incomplete';
  setTimeout(() => {
    location.replace('#/');
    if (files.length) return setTimeout(() => startImport(files), 0);
    toast(`Couldn't get the card from the app (${why}). Download it again; if Chrome asks to allow access to devices on your network, tap Allow.`, { ms: 12000 });
  }, 0);
  return { html: `<div class="screen no-tab"><p class="dcb-wait">Opening the card…</p></div>`, depth: 2, mount() {} };
}
