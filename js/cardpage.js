// The card's page: the creator's own write-up that came with a card (its "creator's notes": the
// synopsis, character pictures, lore, intros, notes), kept whole on import and shown here as the
// card's site shows it. It's someone else's HTML, so it's cleaned first: only plain formatting tags
// and safe attributes stay; no scripts, frames, forms, event handlers or styles beyond colour and
// alignment. Pictures load from their own links; the download stores them inside the file.
import { esc, download, slug } from './util.js';
import { icon, toast } from './ui.js';
import { compileSheet } from './blueprint.js';
import { nameColor } from './textstyle.js';
import { notAName } from './castnames.js';

const TAGS = new Set('a abbr b blockquote br center code del details div em figcaption figure font h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark ol p pre q s small span strong sub summary sup table tbody td tfoot th thead tr u ul'.split(' '));
const DROP = new Set('script style iframe object embed form input button textarea select link meta base svg math noscript template frame frameset'.split(' '));
const STYLE_OK = /^(color|background-color|text-align|font-weight|font-style|text-decoration|font-size)$/i;
const VALUE_OK = /^[#\w\s.,%()-]{1,60}$/;
const safeUrl = (u, img) => {
  const v = String(u || '').trim();
  if (/^https?:\/\//i.test(v)) return v;
  if (img && /^data:image\/(png|jpe?g|gif|webp|avif);base64,[A-Za-z0-9+/=]+$/i.test(v)) return v;
  return '';
};

// Markdown-ish notes (no tags): headings, bold/italic, links, pictures, lists, line breaks.
function fromMarkdown(t) {
  const inline = (s) =>
    esc(s)
      .replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, '<img src="$2" alt="$1">')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
  return String(t)
    .replace(/^(#{1,4}\s+.+)$/gm, '\n\n$1\n\n')
    .split(/\n{2,}/)
    .filter((b) => b.trim())
    .map((b) => {
      const h = /^(#{1,4})\s+(.*)$/.exec(b.trim());
      if (h) return `<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`;
      if (/^\s*([-*•]|\d+\.)\s/.test(b)) return `<ul>${b.split('\n').map((l) => `<li>${inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ''))}</li>`).join('')}</ul>`;
      if (/^\s*(---|___|\*\*\*)\s*$/.test(b)) return '<hr>';
      return `<p>${inline(b).replace(/\n/g, '<br>')}</p>`;
    })
    .join('');
}

// Someone else's HTML → only what's safe to show inside Chatbox.
export function cleanPage(raw) {
  const src = String(raw || '').trim();
  if (!src) return '';
  const html = /<\/?[a-z][\s\S]*>/i.test(src) ? src : fromMarkdown(src);
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const walk = (node) => {
    for (const el of [...node.children]) {
      const tag = el.tagName.toLowerCase();
      if (DROP.has(tag)) {
        el.remove();
        continue;
      }
      walk(el);
      if (!TAGS.has(tag)) {
        el.replaceWith(...el.childNodes);
        continue;
      }
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase();
        if (n === 'style') {
          const keep = a.value
            .split(';')
            .map((d) => d.split(':').map((x) => x.trim()))
            .filter(([p, v]) => p && v && STYLE_OK.test(p) && VALUE_OK.test(v) && !/url|expression|var/i.test(v))
            .map(([p, v]) => `${p}:${v}`)
            .join(';');
          keep ? el.setAttribute('style', keep) : el.removeAttribute('style');
        } else if (tag === 'img' && n === 'src') {
          const u = safeUrl(a.value, true);
          u ? el.setAttribute('src', u) : el.remove();
        } else if (tag === 'a' && n === 'href') {
          const u = safeUrl(a.value, false);
          u ? el.setAttribute('href', u) : el.removeAttribute('href');
        } else if (tag === 'font' && n === 'color' && VALUE_OK.test(a.value)) {
          el.style.color = a.value;
          el.removeAttribute('color');
        } else if (!['alt', 'title', 'colspan', 'rowspan', 'open', 'align'].includes(n)) el.removeAttribute(n);
      }
      if (tag === 'a') el.setAttribute('target', '_blank'), el.setAttribute('rel', 'noopener noreferrer nofollow');
      if (tag === 'img') el.setAttribute('loading', 'lazy'), el.setAttribute('referrerpolicy', 'no-referrer'), el.setAttribute('decoding', 'async');
      if (tag === 'font') {
        const s = document.createElement('span');
        s.setAttribute('style', el.getAttribute('style') || '');
        s.append(...el.childNodes);
        el.replaceWith(s);
      }
    }
  };
  const root = doc.body.firstElementChild;
  walk(root);
  return root.innerHTML;
}
// The card's page: the creator's own write-up when it was kept, else one made from what the card
// keeps (owner: older imports shouldn't need importing again): the blurb, creator and tags, the
// cast, the scenario or world, the description, and every intro.
// who: a character, or a group ({ ...interchange, people }). Returns { page, made } or null.
export function cardPageOf(who) {
  if (!who) return null;
  if (String(who.cardPage || '').trim()) return { page: who.cardPage, made: false };
  const sec = (title, text) => (String(text || '').trim() ? `<h2>${esc(title)}</h2>${fromMarkdown(String(text).trim())}` : '');
  const t = (v) => String(v || '').trim();
  const lead = t(who.blurb) || (who.narrator ? '' : t(who.tagline));
  const meta = [t(who.creator) && `By ${esc(t(who.creator))}`, (who.tags || []).length ? (who.tags || []).slice(0, 20).map((x) => esc(String(x))).join(' · ') : ''].filter(Boolean);
  const cast = who.people?.length
    ? who.people.map((p) => `<li><b>${esc(p.name)}</b>${t(p.tagline) ? `: ${esc(t(p.tagline))}` : ''}</li>`).join('')
    : (who.cast || []).map((m) => `<li><b>${esc(m.name)}</b>${t(m.about) ? `: ${esc(t(m.about).slice(0, 400))}` : ''}</li>`).join('');
  const desc = who.people ? '' : t(who.persona) || (who.sheet ? t(compileSheet(who)) : '');
  const intros = (who.people ? who.openings || [] : [who.firstMessage, ...(who.greetings || [])]).map(t).filter(Boolean);
  const html = [
    lead ? fromMarkdown(lead) : '',
    meta.length ? `<p><small>${meta.join('<br>')}</small></p>` : '',
    cast ? `<h2>Characters</h2><ul>${cast}</ul>` : '',
    sec('Scenario', who.people ? who.world : who.scenario),
    sec('Description', desc),
    intros.map((x, i) => sec(intros.length > 1 ? `Intro ${i + 1}` : 'Intro', x)).join(''),
  ].join('');
  return html.replace(/<[^>]+>/g, '').trim() ? { page: html, made: true } : null;
}
export const hasPage = (who) => !!cardPageOf(who);
const plainOf = (html) => {
  const d = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html').body;
  d.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
  d.querySelectorAll('p, div, h1, h2, h3, h4, h5, h6, li, tr, hr').forEach((b) => b.append('\n'));
  return d.textContent.replace(/\n{3,}/g, '\n\n').trim();
};

// Full screen, like the book view: the card's picture, its name, then the page.
const TITLE_WORDS = /^(old|young|little|big|the|lady|lord|sir|dame|captain|king|queen|prince|princess|mr|mrs|ms|miss|dr|doctor|father|mother|sister|brother|master|madam|saint|st|aunt|uncle|grand|elder)\.?$/i;
// Names already in the cast wear their colour in the card's text (first and full names).
function colourCast(root, cast) {
  const by = new Map();
  for (const m of cast) {
    const c = nameColor({ id: m.id, line: { color: m.color } });
    const first = m.name.split(/\s+/)[0];
    const firstOk = first !== m.name && !TITLE_WORDS.test(first) && !notAName(first);
    for (const n of firstOk ? [m.name, first] : [m.name]) if (n.length >= 3 && !by.has(n.toLowerCase())) by.set(n.toLowerCase(), c);
  }
  if (!by.size) return;
  const alts = [...by.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'));
  let re;
  try {
    re = new RegExp(`(?<![\\p{L}\\p{N}])(${alts.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  } catch {
    return;
  }
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (t) => (t.parentElement.closest('a,.cp-nm,h1.cp-name') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  const nodes = [];
  while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const t of nodes) {
    const txt = t.nodeValue;
    re.lastIndex = 0;
    if (!re.test(txt)) continue;
    re.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let at = 0;
    for (const mt of txt.matchAll(re)) {
      // A name written with a capital, not the everyday word.
      if (!/^\p{Lu}/u.test(mt[0])) continue;
      frag.append(txt.slice(at, mt.index));
      const sp = document.createElement('span');
      sp.className = 'cp-nm';
      sp.style.setProperty('--c', by.get(mt[0].toLowerCase().replace(/\s+/g, ' ')));
      sp.textContent = mt[0];
      frag.append(sp);
      at = mt.index + mt[0].length;
    }
    frag.append(txt.slice(at));
    t.replaceWith(frag);
  }
}

// pick: { known(name) → cast member or null, onPick(name), onOpen(member) }: hold a name in the text
// and a bar at the bottom offers to add them (or open them, when they're already in the cast).
export function openCardPage({ name, picture, page, made = false, back, cast = [], pick = null }) {
  const body = cleanPage(page);
  if (!body) return toast('This card has no page of its own.');
  const view = document.createElement('div');
  view.className = 'card-page';
  view.setAttribute('role', 'dialog');
  view.setAttribute('aria-modal', 'true');
  view.setAttribute('aria-label', `${name}: card page`);
  view.innerHTML = `<div class="cp-top"><button type="button" class="cp-x press" aria-label="Close the card page">${icon('x', 18)}</button><b>${esc(name)}</b>
      <button type="button" class="cp-b press" data-cp="copy" aria-label="Copy the text">${icon('copy', 17)}</button><button type="button" class="cp-b press" data-cp="save" aria-label="Download the card page">${icon('download', 17)}</button></div>
    <div class="cp-scroll"><article class="cp-body">${picture ? `<img class="cp-hero" src="${esc(picture)}" alt="">` : ''}<h1 class="cp-name">${esc(name)}</h1>${made ? `<p class="cp-made">Made from what this card keeps. Import it again to get the creator’s own page, if the card has one.</p>` : ''}${body}</article></div>`;
  if (cast.length) colourCast(view.querySelector('.cp-body'), cast);
  let onSel = null;
  let after = null;
  if (pick) {
    view.classList.add('cp-picking');
    view.querySelector('.cp-top b').textContent = 'Pick from the card';
    view.querySelectorAll('.cp-b').forEach((b) => b.remove());
    view.querySelector('.cp-top').insertAdjacentHTML('afterend', `<p class="cp-hint">${icon('edit', 18)}<span>Hold a name to highlight it, then add them to the cast.</span></p>`);
    view.insertAdjacentHTML('beforeend', `<div class="cp-bar" role="status" aria-live="polite" hidden><span class="t"><b></b><span></span></span><button type="button" class="cp-go press"></button></div>`);
    const bar = view.querySelector('.cp-bar');
    let held = '';
    let known = null;
    onSel = () => {
      const sel = getSelection();
      const inBody = sel.rangeCount && view.querySelector('.cp-body').contains(sel.getRangeAt(0).commonAncestorContainer);
      const raw = inBody ? sel.toString() : '';
      const n = raw.replace(/\s+/g, ' ').trim().replace(/^[\s"“”'‘’*_(\[{<:;,.!?-]+|[\s"“”'‘’*_)\]}>:;,.!?-]+$/g, '').replace(/['’]s$/i, '').trim();
      if (!n) {
        bar.hidden = true;
        return;
      }
      const ok = n.length >= 2 && n.length <= 40 && n.split(' ').length <= 4;
      held = n;
      known = ok ? pick.known(n) : null;
      bar.hidden = false;
      bar.querySelector('b').textContent = ok ? (known ? known.name : n) : n.slice(0, 40) + (n.length > 40 ? '…' : '');
      bar.querySelector('.t > span').textContent = !ok ? 'Hold just a name, up to four words' : known ? 'Already in the cast' : 'Not in the cast yet';
      const go = bar.querySelector('.cp-go');
      go.hidden = !ok;
      go.classList.toggle('open', !!known);
      go.innerHTML = known ? `${icon('edit', 17)}Open` : `${icon('plus', 18)}Add to cast`;
    };
    // Tapping the bar can clear the selection on a phone before the tap lands: keep the bar up.
    let pressing = false;
    bar.addEventListener('pointerdown', (e) => ((pressing = true), e.preventDefault()));
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) bar.addEventListener(ev, () => setTimeout(() => (pressing = false), 400));
    const onSel0 = onSel;
    onSel = () => !pressing && onSel0();
    document.addEventListener('selectionchange', onSel);
    bar.querySelector('.cp-go').addEventListener('click', () => {
      const n = held;
      const k = known;
      getSelection().removeAllRanges();
      // Once the page's own history step is gone, so the next sheet can take one.
      after = () => (k ? pick.onOpen(k) : pick.onPick(n));
      close();
    });
  }
  document.body.appendChild(view);
  document.documentElement.classList.add('book-open');
  const app = document.getElementById('app');
  if (app) app.inert = true;
  const TOKEN = Math.random().toString(36).slice(2);
  history.pushState({ cardPage: TOKEN }, '', location.href);
  const shut = () => {
    removeEventListener('popstate', shut);
    removeEventListener('keydown', key, true);
    if (onSel) document.removeEventListener('selectionchange', onSel);
    document.documentElement.classList.remove('book-open');
    if (app) app.inert = false;
    view.remove();
    back?.focus?.({ preventScroll: true });
    if (after) setTimeout(after, 0);
  };
  const close = () => (history.state?.cardPage === TOKEN ? history.back() : shut());
  const key = (e) => e.key === 'Escape' && (e.preventDefault(), close());
  addEventListener('popstate', shut);
  addEventListener('keydown', key, true);
  // A picture whose host is gone: hidden, not a broken icon.
  view.querySelectorAll('.cp-body img').forEach((im) => im.addEventListener('error', () => (im.hidden = true), { once: true }));
  view.querySelector('.cp-x').addEventListener('click', close);
  view.querySelector('[data-cp="copy"]')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(plainOf(body));
      toast('Card page copied');
    } catch {
      toast('Couldn’t copy. Long-press the text instead.');
    }
  });
  view.querySelector('[data-cp="save"]')?.addEventListener('click', () => downloadCardPage({ name, picture, page }));
  setTimeout(() => view.querySelector('.cp-x').focus({ preventScroll: true }), 30);
}

// A picture as a data: link, so the saved page works offline. A host that doesn't allow it keeps its link.
async function inline(url) {
  if (!/^https?:/i.test(url)) return url;
  try {
    const r = await fetch(url, { mode: 'cors', referrerPolicy: 'no-referrer' });
    if (!r.ok) return url;
    const b = await r.blob();
    if (!/^image\//.test(b.type) || b.size > 8 * 1024 * 1024) return url;
    return await new Promise((res) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.onerror = () => res(url);
      fr.readAsDataURL(b);
    });
  } catch {
    return url;
  }
}

// One HTML file: the picture, the name and the page, styled to read on a phone, pictures inside.
export async function downloadCardPage({ name, picture, page }) {
  const body = cleanPage(page);
  if (!body) return;
  toast('Saving the card page…', { ms: 20000 });
  const doc = new DOMParser().parseFromString(`<div>${body}</div>`, 'text/html');
  const imgs = [...doc.querySelectorAll('img')];
  let kept = 0;
  await Promise.all(
    imgs.map(async (img) => {
      const was = img.getAttribute('src');
      const now = await inline(was);
      if (now !== was) kept++;
      img.setAttribute('src', now);
    })
  );
  const hero = picture ? await inline(picture) : '';
  const file = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(name)}</title>
<style>body{margin:0;background:#141414;color:#e6e6e6;font:16px/1.6 Georgia,serif}main{max-width:720px;margin:0 auto;padding:24px 18px 60px}h1.n{font:800 28px/1.15 system-ui,sans-serif;margin:16px 0 20px}img{max-width:100%;height:auto;border-radius:12px}img.h{display:block;margin:0 auto;max-height:70vh}a{color:#9cc3ff}hr{border:0;border-top:1px solid #444;margin:24px 0}h2,h3,h4{font-family:system-ui,sans-serif}center,[align=center]{text-align:center}</style></head>
<body><main>${hero ? `<img class="h" src="${esc(hero)}" alt="">` : ''}<h1 class="n">${esc(name)}</h1>${doc.body.firstElementChild.innerHTML}</main></body></html>`;
  download(new Blob([file], { type: 'text/html' }), `${slug(name) || 'card'}-page.html`);
  toast(imgs.length && kept < imgs.length ? `Saved. ${imgs.length - kept} of ${imgs.length} pictures stay as links (their host doesn’t allow saving them).` : 'Card page saved');
}
