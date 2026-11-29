// Platform: one big card at a time (owner picks v49 Gallery and the Poster layout). Swipe to move, it loops,
// the small pictures appear between the two arrows after a swipe and tuck away again; tap the card to open the character.
// Only three cards exist in the page at once: the one shown and its two neighbours.
import { esc } from '../util.js';
import { registerOverlay } from '../ui.js';
import { icon } from '../icons.js';
import { small } from '../thumbs.js';

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const mod = (i, n) => ((i % n) + n) % n;
const count = (n) => (n ? `${n} chat${n === 1 ? '' : 's'}` : 'No chats yet');

// The picture of a card: its own, or the built-in face / initial / group mosaic the entry supplies.
const art = (it) => (it.img ? `<img src="${esc(it.img)}" alt="" decoding="async" draggable="false">` : it.fallback);
const thumb = (it) => (it.img ? `<img src="${esc(small(it.img, 120))}" alt="" decoding="async" draggable="false"${it.img.startsWith('data:') ? ' data-small="120"' : ''}>` : it.fallback);

export function browseHTML(items, label) {
  if (!items.length) return '';
  const one = items.length < 2;
  return `<section class="bw" aria-roledescription="carousel" aria-label="Browse characters">
    <div class="bw-deck" id="bwDeck" role="group" aria-label="Characters">${[-1, 0, 1].map((s) => `<div class="bw-c" data-slot="${s}"></div>`).join('')}</div>
    <div class="bw-meta" id="bwMeta"></div>
    ${one ? '' : `<div class="bw-rail" id="bwRail"><button type="button" class="bw-arr press" id="bwPrev" aria-label="Previous character">${icon('back', 18)}</button><div class="bw-strip" id="bwStrip" role="group" aria-label="All characters, scroll to pick">${items.map((it, i) => `<button type="button" class="bw-th" data-i="${i}" tabindex="-1" aria-label="${esc(it.name)}" style="--c:${it.color}"><span class="bw-thp">${thumb(it)}</span></button>`).join('')}</div><button type="button" class="bw-arr press" id="bwNext" aria-label="Next character"><span style="display:grid;transform:scaleX(-1)">${icon('back', 18)}</span></button></div>`}
    <p class="vh" id="bwLive" aria-live="polite" aria-atomic="true"></p>
    <p class="vh">${label ? `Sorted: ${esc(label)}` : ""}</p></section>`;
}

export function mountBrowse(root, items, { sortLabel = '', openCard, onMove, start = 0 } = {}) {
  const sec = root.querySelector('.bw');
  if (!sec || !items.length) return () => {};
  const n = items.length;
  const deck = sec.querySelector('#bwDeck');
  const meta = sec.querySelector('#bwMeta');
  const strip = sec.querySelector('#bwStrip');
  const rail = sec.querySelector('#bwRail');
  const live = sec.querySelector('#bwLive');
  const slots = [...deck.children];
  const ths = strip ? [...strip.children] : [];
  let idx = mod(start, n);
  let off = 0; // finger offset in px, from -step to +step
  let settling = false;
  let timer = 0, finishT = 0, jumpT = 0, scrubT = 0;
  let dead = false;
  // The neighbours sit close behind the card (they are smaller), so a blurred sliver of each shows at the sides.
  const step = () => Math.round((deck.querySelector('.bw-c')?.offsetWidth || 276) * 0.935 + 12);
  const itemAt = (slot) => items[mod(idx + slot, n)];

  // Re-deal the three cards. A focused card stays focused (the keyboard keeps working).
  const fill = () => {
    const had = deck.contains(document.activeElement);
    slots.forEach((el) => {
      const slot = +el.dataset.slot;
      const it = itemAt(slot);
      el.style.setProperty('--c', it.color);
      el.hidden = n === 1 && slot !== 0;
      el.innerHTML =
        slot === 0
          ? `<button type="button" class="bw-open" aria-label="Open ${esc(it.name)}"><span class="bw-art">${art(it)}</span></button>`
          : `<span class="bw-art" aria-hidden="true">${art(it)}</span>`;
    });
    if (had) deck.querySelector('.bw-open')?.focus({ preventScroll: true });
  };
  const place = (animate) => {
    const w = step();
    slots.forEach((el) => {
      const slot = +el.dataset.slot;
      const rel = slot + off / w;
      const a = Math.min(1, Math.abs(rel));
      el.style.transition = animate && !reduce() ? 'transform .5s cubic-bezier(.16,1,.3,1), filter .5s ease, opacity .5s ease' : 'none';
      el.style.transform = `translateX(${rel * w}px) scale(${1 - a * 0.14})`;
      el.style.filter = reduce() || a < 0.02 ? 'none' : `blur(${(a * 6).toFixed(1)}px)`;
      el.style.opacity = String(1 - Math.min(1, a) * 0.35);
      el.style.zIndex = String(10 - Math.round(Math.abs(rel) * 2));
      el.style.pointerEvents = Math.abs(rel) < 0.5 ? 'auto' : 'none';
    });
  };
  const text = (swap) => {
    const it = items[idx];
    const set = () => {
      if (dead) return;
      meta.innerHTML = `<h3 class="bw-name">${esc(it.name)}</h3><p class="bw-tag">${esc(it.tagline)}</p><p class="bw-last"><i aria-hidden="true" style="background:${it.color}"></i>${count(it.n)} · ${esc(it.when)}</p>`;
      live.textContent = `${it.name}, ${idx + 1} of ${n}`;
      meta.classList.remove('swap');
    };
    clearTimeout(timer);
    if (swap && !reduce()) {
      meta.classList.add('swap');
      timer = setTimeout(set, 170);
    } else set();
    ths.forEach((t, i) => {
      t.setAttribute('aria-current', String(i === idx));
      t.tabIndex = i === idx ? 0 : -1;
    });
    onMove?.(it);
  };
  let progScroll = 0;
  let userScrolling = false;
  let letGo = 0;
  let disarmIfArmed = () => {};
  let hideT = 0;
  // The small pictures show while you are moving through the cards, then tuck away.
  const hide = () => {
    if (dead || !rail) return;
    if (userScrolling || strip.contains(document.activeElement)) {
      hideT = setTimeout(hide, 1200);
      return;
    }
    rail.classList.remove('show');
  };
  const reveal = (centre = true) => {
    if (!rail) return;
    rail.classList.add('show');
    clearTimeout(hideT);
    hideT = setTimeout(hide, 2800);
    if (!centre) return; // a finger is on the row: do not pull it back
    setTimeout(() => !dead && !userScrolling && centreThumb(true), reduce() ? 0 : 60);
    setTimeout(() => !dead && !userScrolling && centreThumb(true), reduce() ? 0 : 480);
  };
  const centreThumb = (force) => {
    if (!strip || (userScrolling && !force)) return;
    const t = ths[idx];
    progScroll = Date.now();
    strip.scrollTo({ left: t.offsetLeft - strip.clientWidth / 2 + t.offsetWidth / 2, behavior: reduce() ? 'auto' : 'smooth' });
  };

  // Move by d cards (looped): slide, then re-deal the three cards and put them back at rest.
  const go = (d) => {
    if (n < 2 || settling) return;
    if (!d) {
      off = 0;
      place(true);
      return;
    }
    settling = true;
    reveal();
    off = -d * step();
    place(true);
    const finish = () => {
      if (dead) return;
      idx = mod(idx + d, n);
      off = 0;
      fill();
      place(false);
      text(true);
      centreThumb();
      settling = false;
    };
    if (reduce()) finish();
    else finishT = setTimeout(finish, 480);
  };
  // Jump to a card from the small pictures: no long slide, just a soft swap.
  const jump = (i) => {
    i = mod(i, n);
    if (i === idx || settling) return;
    const d = i - idx;
    if (Math.abs(d) === 1 || Math.abs(d) === n - 1) return go(Math.abs(d) === 1 ? Math.sign(d) : -Math.sign(d));
    settling = true;
    reveal();
    idx = i;
    off = 0;
    deck.classList.add('bw-swap');
    text(true);
    centreThumb(true);
    jumpT = setTimeout(
      () => {
        if (dead) return;
        fill();
        place(false);
        deck.classList.remove('bw-swap');
        settling = false;
      },
      reduce() ? 0 : 140,
    );
  };

  // Dragging the card. A cancelled gesture (the browser took the touch) only snaps back; it never opens anything.
  let x0 = 0, y0 = 0, pid = null, moved = false, t0 = 0;
  deck.addEventListener('pointerdown', (e) => {
    if (e.button || n < 2 || settling) return;
    pid = e.pointerId;
    x0 = e.clientX;
    y0 = e.clientY;
    t0 = performance.now();
    moved = false;
  });
  deck.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pid) return;
    const dx = e.clientX - x0;
    if (!moved) {
      if (Math.abs(dx) < 8) return;
      if (Math.abs(e.clientY - y0) > Math.abs(dx)) {
        pid = null; // the page is scrolling, not this card
        return;
      }
      moved = true;
      deck.setPointerCapture(pid);
      reveal();
    }
    off = Math.max(-step(), Math.min(step(), dx));
    place(false);
  });
  const release = (e, cancelled) => {
    if (e.pointerId !== pid) return;
    pid = null;
    if (!moved) return;
    const dx = e.clientX - x0;
    const v = dx / Math.max(performance.now() - t0, 1);
    if (cancelled) return go(0);
    go(dx < -step() * 0.25 || v < -0.45 ? 1 : dx > step() * 0.25 || v > 0.45 ? -1 : 0);
  };
  deck.addEventListener('pointerup', (e) => release(e, false));
  deck.addEventListener('pointercancel', (e) => release(e, true));
  // A drag must not count as a tap on the picture.
  deck.addEventListener(
    'click',
    (e) => {
      if (moved) {
        e.stopPropagation();
        e.preventDefault();
        moved = false;
        return;
      }
      const b = e.target.closest('.bw-open');
      if (b) openCard(items[idx], b.closest('.bw-c'));
    },
    true,
  );
  deck.addEventListener('lostpointercapture', () => setTimeout(() => (moved = false), 0));

  sec.querySelector('#bwPrev')?.addEventListener('click', () => go(-1));
  sec.querySelector('#bwNext')?.addEventListener('click', () => go(1));
  rail?.addEventListener('focusin', reveal);
  sec.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key === 'ArrowRight') (e.preventDefault(), go(1));
    else if (e.key === 'ArrowLeft') (e.preventDefault(), go(-1));
  });

  // The small pictures: tap one to jump; scrolling the row and letting go picks the one in the middle.
  if (strip) {
    strip.addEventListener('click', (e) => {
      const b = e.target.closest('.bw-th');
      if (b) jump(+b.dataset.i);
    });
    strip.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      const to = mod(idx + d, n);
      jump(to);
      setTimeout(() => ths[to]?.focus({ preventScroll: true }), 0);
    });
    const arm = () => {
      userScrolling = true;
      reveal(false);
      clearTimeout(letGo);
      letGo = setTimeout(() => (userScrolling = false), 4000); // never stuck: a wheel or a drag that ends elsewhere
    };
    const disarm = () => {
      clearTimeout(letGo);
      letGo = setTimeout(() => (userScrolling = false), 1500); // no scroll followed the touch: stop waiting
    };
    strip.addEventListener('pointerdown', arm);
    strip.addEventListener('touchstart', arm, { passive: true });
    strip.addEventListener('wheel', () => (arm(), disarm()), { passive: true });
    disarmIfArmed = () => userScrolling && disarm();
    addEventListener('pointerup', disarmIfArmed, true);
    addEventListener('pointercancel', disarmIfArmed, true);
    ['pointerup', 'pointercancel', 'touchend', 'touchcancel'].forEach((ev) => strip.addEventListener(ev, disarm, { passive: true }));
    const commit = () => {
      const mid = strip.scrollLeft + strip.clientWidth / 2;
      let best = idx, bd = Infinity;
      ths.forEach((t, i) => {
        const d = Math.abs(t.offsetLeft + t.offsetWidth / 2 - mid);
        if (d < bd) (bd = d), (best = i);
      });
      userScrolling = false;
      if (best !== idx) jump(best);
    };
    strip.addEventListener(
      'scroll',
      () => {
        if (!userScrolling) return; // only a finger on the row moves the card; our own centring and the row collapsing do not
        clearTimeout(scrubT);
        scrubT = setTimeout(commit, 160);
      },
      { passive: true },
    );
  }

  fill();
  place(false);
  text(false);
  if (strip) {
    requestAnimationFrame(() => {
      const t = ths[idx];
      strip.scrollLeft = t.offsetLeft - strip.clientWidth / 2 + t.offsetWidth / 2;
    });
  }
  return () => {
    dead = true;
    [timer, finishT, jumpT, scrubT, hideT, letGo].forEach(clearTimeout);
    removeEventListener('pointerup', disarmIfArmed, true);
    removeEventListener('pointercancel', disarmIfArmed, true);
  };
}

// The character, opened from the card: the picture grows to fill the screen.
export function openDetail(it, fromEl, { onContinue, onNew } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'bw-det';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-label', it.name);
  wrap.style.setProperty('--c', it.color);
  wrap.innerHTML = `<div class="bw-dp"><div class="bw-dart">${art(it)}</div></div><button type="button" class="bw-x press" aria-label="Close">${icon('x', 22)}</button>
  <div class="bw-db"><h3>${esc(it.name)}</h3><p>${esc(it.tagline)}</p>
  <div class="bw-rows"><div class="bw-rw">Chats<span>${it.n || 'None yet'}</span></div><div class="bw-rw">Last ride<span>${esc(it.when)}</span></div></div>
  <div class="bw-acts"><button type="button" class="bw-go press" data-go>${icon('talk', 20)}${it.n ? 'Continue' : 'Start chat'}</button>${it.kind === 'char' && it.n ? '<button type="button" class="bw-alt press" data-new>New chat</button>' : ''}</div></div>`;
  const behind = [document.getElementById('app'), ...document.querySelectorAll('.tabbar')].filter(Boolean);
  const prev = document.activeElement;
  document.body.appendChild(wrap);
  behind.forEach((el) => (el.inert = true));
  const r = fromEl.getBoundingClientRect();
  const W = innerWidth, H = innerHeight;
  const cut = (rr, rad) => `inset(${rr.top}px ${W - rr.right}px ${H - rr.bottom}px ${rr.left}px round ${rad}px)`;
  wrap.style.clipPath = cut(r, 28);
  const quick = reduce();
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      wrap.style.transition = quick ? 'none' : 'clip-path .52s cubic-bezier(.16,1,.3,1)';
      wrap.style.clipPath = 'inset(0px 0px 0px 0px round 0px)';
      wrap.classList.add('shown');
    }),
  );
  let closed = false;
  let unreg = () => {};
  const onKey = (e) => {
    if (e.key === 'Escape') return close();
    if (e.key !== 'Tab') return;
    const f = [...wrap.querySelectorAll('button:not([disabled])')];
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) (e.preventDefault(), f.at(-1).focus());
    else if (!e.shiftKey && (i === f.length - 1 || i < 0)) (e.preventDefault(), f[0].focus());
  };
  // Gone at once (a route change, or Continue / New chat): nothing lingers over the next screen.
  const drop = (refocus) => {
    if (closed) return;
    closed = true;
    unreg();
    document.removeEventListener('keydown', onKey);
    wrap.remove();
    behind.forEach((el) => (el.inert = false));
    if (refocus) prev?.focus?.({ preventScroll: true });
  };
  const close = () => {
    if (closed) return;
    closed = true;
    unreg();
    document.removeEventListener('keydown', onKey);
    wrap.classList.remove('shown');
    const rr = fromEl.isConnected ? fromEl.getBoundingClientRect() : r;
    wrap.style.clipPath = cut(rr, 28);
    setTimeout(
      () => {
        wrap.remove();
        behind.forEach((el) => (el.inert = false));
        prev?.focus?.({ preventScroll: true });
      },
      quick ? 10 : 520,
    );
  };
  unreg = registerOverlay(() => drop(false)); // the screen changed underneath (back gesture, a link)
  document.addEventListener('keydown', onKey);
  wrap.querySelector('.bw-x').onclick = () => close();
  let used = false;
  const act = (fn) => () => {
    if (used) return;
    used = true;
    drop(false);
    fn?.(it);
  };
  wrap.querySelector('[data-go]').onclick = act(onContinue);
  const nw = wrap.querySelector('[data-new]');
  if (nw) nw.onclick = act(onNew);
  setTimeout(() => !closed && wrap.querySelector('.bw-x').focus({ preventScroll: true }), 60);
}
