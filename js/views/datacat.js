// Browse Datacat: datacat.run stopped letting other sites show it inside them (it now sends
// frame-ancestors 'self'), so this screen no longer embeds it. Short ways instead:
// 1. Open Datacat in the browser, Download a card, then pick it here (the file picker lists the
//    newest downloads first).
// 2. Quicker on Android: Download, then Share › Chatbox. The installed app is a share target
//    (manifest share_target; sw.js hands the file to #/shared), and it lands in the same review.
// 3. With the Chatbox Android app (android/): Datacat opens in the app's own browser, which sends
//    each Download straight to the review.
// Either way nothing is saved until you tap Import in the review.
import { icon, ibtn, toast } from '../ui.js';
import { startImport } from './import.js';
import { hasApp, browseLink } from '../device.js';

const START = 'https://datacat.run/characters/recent';
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export function datacatView() {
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
