// Platform: one big card at a time (owner picks v49: Gallery, Poster layout, and the fan "C Dial").
// Swipe the card to move (it loops). Swipe up under the name and a fan of small pictures pops up; swipe it
// sideways to run through the characters fast, tap one to land on it, swipe down to close. Tap the card to open the character.
// Only three cards exist in the page at once: the one shown and its two neighbours.
import { esc } from '../util.js';
import { registerOverlay } from '../ui.js';
import { icon } from '../icons.js';
import { small } from '../thumbs.js';

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const mod = (i, n) => ((i % n) + n) % n;
const count = (n) => (n ? `${n} chat${n === 1 ? '' : 's'}` : 'No chats yet');
const FAN_MIN = 4; // below this the arrows are enough
const TOKEN = Math.random().toString(36).slice(2); // marks the history entry this page load pushed for its fan

// The picture of a card: its own, or the built-in face / initial / group mosaic the entry supplies.
const art = (it) => (it.img ? `<img src="${esc(it.img)}" alt="" decoding="async" draggable="false">` : it.fallback);
const thumb = (it) => (it.img ? `<img src="${esc(small(it.img, 120))}" alt="" decoding="async" draggable="false"${it.img.startsWith('data:') ? ' data-small="120"' : ''}>` : it.fallback);

export function browseHTML(items, label) {
  if (!items.length) return '';
  const n = items.length;
  return `<section class="bw" aria-roledescription="carousel" aria-label="Browse characters">
    <div class="bw-deck" id="bwDeck" role="group" aria-label="Characters">${[-1, 0, 1].map((s) => `<div class="bw-c" data-slot="${s}"></div>`).join('')}</div>
    <div class="bw-meta" id="bwMeta"><h3 class="bw-name" id="bwName"></h3><p class="bw-tag" id="bwTag"></p><p class="bw-last"><i aria-hidden="true" id="bwDot"></i><span id="bwLast"></span></p></div>
    ${n < 2 ? '' : `<div class="bw-rail" id="bwRail"><button type="button" class="bw-arr press" id="bwPrev" aria-label="Previous character">${icon('back', 18)}</button>${n >= FAN_MIN ? `<button type="button" class="bw-grab press" id="bwGrab" aria-haspopup="listbox" aria-expanded="false" aria-label="Open all ${n} characters"><svg width="14" height="9" viewBox="0 0 14 9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 7.5L7 2l5.5 5.5"/></svg><span>${n} characters</span></button>` : ''}<button type="button" class="bw-arr press" id="bwNext" aria-label="Next character"><span style="display:grid;transform:scaleX(-1)">${icon('back', 18)}</span></button></div>`}
    ${n >= FAN_MIN ? `<div class="bw-fan" id="bwFan" hidden><div class="bw-fh"><span class="bw-fpos" id="bwFpos" aria-hidden="true"></span><button type="button" class="bw-fx press" id="bwFx">Close</button></div><div class="bw-frow" id="bwFrow" role="listbox" aria-label="All characters" aria-orientation="horizontal"></div></div>` : ''}
    <p class="vh" id="bwLive" aria-live="polite" aria-atomic="true"></p>
    <p class="vh">${label ? `Sorted: ${esc(label)}` : ''}</p></section>`;
}

export function mountBrowse(root, items, { sortLabel = '', openCard, onMove, start = 0 } = {}) {
  const sec = root.querySelector('.bw');
  if (!sec || !items.length) return () => {};
  const n = items.length;
  const deck = sec.querySelector('#bwDeck');
  const rail = sec.querySelector('#bwRail');
  const fan = sec.querySelector('#bwFan');
  const frow = sec.querySelector('#bwFrow');
  const live = sec.querySelector('#bwLive');
  const slots = [...deck.children];
  let idx = mod(start, n);
  let off = 0; // finger offset in px, from -step to +step
  let settling = false;
  let finishT = 0, liveT = 0, swapT = 0, closeT = 0;
  let dead = false;
  const step = () => Math.round((deck.querySelector('.bw-c')?.offsetWidth || 276) * 0.935 + 12);
  const itemAt = (slot) => items[mod(idx + slot, n)];

  // ---------- the big card ----------
  const tpl = new Map(); // index -> a ready-made picture node (parsed once, cloned per use)
  const artNode = (i) => {
    let t = tpl.get(i);
    if (!t) {
      t = document.createElement('span');
      t.className = 'bw-art';
      t.innerHTML = art(items[i]);
      tpl.set(i, t);
      if (tpl.size > 9) tpl.delete(tpl.keys().next().value);
    }
    return t.cloneNode(true);
  };
  const fill = () => {
    const had = deck.contains(document.activeElement);
    slots.forEach((el) => {
      const slot = +el.dataset.slot;
      const i = mod(idx + slot, n);
      const key = `${i}:${slot === 0 ? 'c' : 'n'}`;
      if (el.dataset.k === key) return;
      el.dataset.k = key;
      const it = items[i];
      el.style.setProperty('--c', it.color);
      el.hidden = n === 1 && slot !== 0;
      const a = artNode(i);
      if (slot === 0) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bw-open';
        btn.setAttribute('aria-label', `Open ${it.name}`);
        btn.appendChild(a);
        el.replaceChildren(btn);
      } else {
        a.setAttribute('aria-hidden', 'true');
        el.replaceChildren(a);
      }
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
      el.style.transform = `translateX(${rel * w}px) scale(${1 - a * 0.13})`;
      el.style.filter = reduce() || a < 0.02 ? 'none' : `blur(${(a * 6).toFixed(1)}px)`;
      el.style.opacity = String(1 - Math.min(1, a) * 0.35);
      el.style.zIndex = String(10 - Math.round(Math.abs(rel) * 2));
      el.style.pointerEvents = Math.abs(rel) < 0.5 ? 'auto' : 'none';
    });
  };
  const meta = { name: sec.querySelector('#bwName'), tag: sec.querySelector('#bwTag'), last: sec.querySelector('#bwLast'), dot: sec.querySelector('#bwDot'), el: sec.querySelector('#bwMeta') };
  const setMeta = (swap) => {
    const it = items[idx];
    const set = () => {
      if (dead) return;
      meta.name.textContent = it.name;
      meta.tag.textContent = it.tagline;
      meta.last.textContent = `${count(it.n)} · ${it.when}`;
      meta.dot.style.background = it.color;
      meta.el.classList.remove('swap');
    };
    clearTimeout(swapT);
    if (swap && !reduce()) {
      meta.el.classList.add('swap');
      swapT = setTimeout(set, 170);
    } else set();
  };
  // Screen readers hear the name once it settles, not every card that flies past.
  const announce = () => {
    clearTimeout(liveT);
    if (fan && fan.contains(document.activeElement) && fopen) return; // the focused option already says it
    liveT = setTimeout(() => !dead && (live.textContent = `${items[idx].name}, ${idx + 1} of ${n}`), 350);
  };
  let stale = false; // the three big cards are redrawn once the fan settles, not on every card that flies past
  const setIdx = (i, swap, lazy) => {
    i = mod(i, n);
    if (i === idx && !stale) return;
    if (i !== idx) {
      idx = i;
      setMeta(swap);
      announce();
      onMove?.(items[idx]);
    }
    off = 0;
    if (lazy) {
      stale = true;
      return;
    }
    stale = false;
    fill();
    place(false);
  };

  // Move by d cards (looped): slide, then re-deal the three cards and put them back at rest.
  const go = (d) => {
    if (n < 2 || settling || fopen) return;
    if (!d) {
      off = 0;
      place(true);
      return;
    }
    settling = true;
    off = -d * step();
    place(true);
    const finish = () => {
      if (dead) return;
      setIdx(idx + d, true);
      f = idx;
      settling = false;
    };
    if (reduce()) finish();
    else finishT = setTimeout(finish, 480);
  };

  // ---------- dragging the card ----------
  let x0 = 0, y0 = 0, pid = null, moved = false, t0 = 0;
  deck.addEventListener('pointerdown', (e) => {
    if (e.button || n < 2 || settling || fopen) return;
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
  // A drag must not count as a tap on the picture; with the fan open a tap on the card just closes the fan.
  deck.addEventListener(
    'click',
    (e) => {
      if (moved) {
        e.stopPropagation();
        e.preventDefault();
        moved = false;
        return;
      }
      if (fopen) {
        e.stopPropagation();
        e.preventDefault();
        closeFan(true);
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

  // ---------- the fan (Dial) ----------
  let fopen = false;
  let f = idx; // position in cards, can be fractional while you drag
  let fanAnim = 0, coastRaf = 0;
  let pushed = false, unreg = () => {};
  const PER = 48; // px of finger travel per card
  const VIS = 5; // cards shown each side
  const fcs = new Map(); // index -> element, made when first needed
  const fpos = sec.querySelector('#bwFpos');
  const fcFor = (i) => {
    let el = fcs.get(i);
    if (!el) {
      const it = items[i];
      el = document.createElement('button');
      el.type = 'button';
      el.className = 'bw-fc';
      el.setAttribute('role', 'option');
      el.tabIndex = -1;
      el.setAttribute('aria-label', it.name);
      el.setAttribute('aria-posinset', String(i + 1));
      el.setAttribute('aria-setsize', String(n));
      el.dataset.i = i;
      el.style.setProperty('--c', it.color);
      el.innerHTML = `<span class="bw-fp">${thumb(it)}</span>`;
      frow.appendChild(el);
      fcs.set(i, el);
    }
    return el;
  };
  let fast = false;
  const layoutFan = (stagger) => {
    const cur = mod(Math.round(f), n);
    const shown = new Set();
    for (let j = -VIS - 1; j <= VIS + 1; j++) {
      const i = mod(Math.round(f) + j, n);
      if (shown.has(i)) continue; // short lists: each picture once
      shown.add(i);
      const k = mod(i - f + n / 2, n) - n / 2;
      if (Math.abs(k) > VIS + 0.5) continue;
      const el = fcFor(i);
      const ak = Math.abs(k), sg = Math.sign(k);
      const x = k * PER + sg * Math.min(ak, 1) * 10;
      const y = Math.min(12, 0.45 * k * k) - 18 * Math.max(0, 1 - ak);
      const rot = Math.max(-8, Math.min(8, k * 2));
      const sc = 1.2 - Math.min(ak, 4) * 0.045;
      el.hidden = false;
      el.style.transition = stagger && !reduce() ? `transform .5s cubic-bezier(.34,1.3,.64,1) ${Math.round(ak * 26)}ms, opacity .25s ease ${Math.round(ak * 26)}ms` : 'none';
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${rot.toFixed(1)}deg) scale(${sc.toFixed(3)})`;
      el.style.opacity = String(Math.max(0, Math.min(1, VIS + 0.6 - ak)));
      el.style.zIndex = String(100 - Math.round(ak * 10));
      const sel = i === cur;
      el.classList.toggle('sel', sel && !fast);
      el.setAttribute('aria-selected', String(sel));
      el.tabIndex = sel ? 0 : -1;
      el.style.pointerEvents = 'auto';
    }
    fcs.forEach((el, i) => {
      if (!shown.has(i) || Math.abs(mod(i - f + n / 2, n) - n / 2) > VIS + 0.5) el.hidden = true;
    });
    fpos.textContent = `${cur + 1} / ${n}`;
  };
  const scrubTo = () => setIdx(Math.round(f), false, fast);
  const stopMotion = () => {
    cancelAnimationFrame(fanAnim);
    cancelAnimationFrame(coastRaf);
  };
  const tween = (target, ms, done) => {
    stopMotion();
    const f0 = f, t0 = performance.now();
    if (reduce() || ms <= 0) {
      f = target;
      scrubTo();
      layoutFan(false);
      done?.();
      return;
    }
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - p, 3);
      f = f0 + (target - f0) * e;
      scrubTo();
      layoutFan(false);
      if (p < 1) fanAnim = requestAnimationFrame(tick);
      else done?.();
    };
    fanAnim = requestAnimationFrame(tick);
  };
  // Friction-based inertia: it keeps the speed of the finger, slows down, then settles on a card.
  const coast = (v) => {
    stopMotion();
    if (reduce()) return tween(Math.round(f + v * 150), 0);
    const f0 = f;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(34, now - last);
      last = now;
      f += v * dt;
      v *= Math.pow(0.95, dt / 16.7);
      if (Math.abs(f - f0) > 14) v = 0; // never runs away on a long list
      fast = Math.abs(v) > 0.012;
      scrubTo();
      layoutFan(false);
      if (Math.abs(v) > 0.0008) coastRaf = requestAnimationFrame(tick);
      else {
        fast = false;
        tween(Math.round(f), 160);
      }
    };
    coastRaf = requestAnimationFrame(tick);
  };

  const gripGuard = (x) => x < 24 || x > innerWidth - 24; // leave the screen edges to the system back gesture
  function openFan() {
    if (fopen || n < FAN_MIN || settling) return;
    fopen = true;
    f = idx;
    clearTimeout(closeT);
    fan.hidden = false;
    const H = deck.clientHeight || 400;
    sec.style.setProperty('--fan-s', String(Math.max(0.6, Math.min(0.9, (H - 92) / H)).toFixed(3)));
    sec.classList.add('fan-open');
    rail?.setAttribute('inert', '');
    layoutFan(false);
    fcs.forEach((el) => {
      el.style.transition = 'none';
      el.style.opacity = '0';
      el.style.transform = 'translate(0, 40px) scale(.5)';
    });
    void fan.offsetWidth; // start the pop from the stacked pose
    requestAnimationFrame(() => !dead && fopen && layoutFan(true));
    unreg = registerOverlay(() => closeFan(false, true)); // the screen changed underneath
    document.addEventListener('keydown', onDocKey);
    addEventListener('resize', onResize);
    sec.querySelector('#bwGrab')?.setAttribute('aria-expanded', 'true');
    if (pageScrolls()) fan.scrollIntoView({ block: 'end' });
    try {
      history.pushState({ bwFan: TOKEN }, '', location.href); // the back button closes the fan first
      pushed = true;
    } catch {}
    setTimeout(() => fopen && fan.querySelector('.bw-fc.sel')?.focus({ preventScroll: true }), 80);
  }
  function closeFan(refocus, instant) {
    if (!fopen) return;
    fopen = false;
    stopMotion();
    clearTimeout(closeT);
    fast = false;
    unreg();
    unreg = () => {};
    document.removeEventListener('keydown', onDocKey);
    removeEventListener('resize', onResize);
    sec.querySelector('#bwGrab')?.setAttribute('aria-expanded', 'false');
    if (pushed) {
      pushed = false;
      if (history.state?.bwFan === TOKEN) {
        popping = true;
        history.back();
      }
    }
    sec.classList.remove('fan-open');
    rail?.removeAttribute('inert');
    fcs.forEach((el) => {
      el.style.transition = reduce() || instant ? 'none' : 'transform .3s var(--out), opacity .2s ease';
      el.style.opacity = '0';
      el.style.transform = 'translate(0, 40px) scale(.5)';
    });
    f = idx;
    const done = () => {
      if (!fopen) fan.hidden = true;
    };
    if (reduce() || instant) done();
    else closeT = setTimeout(done, 320);
    if (refocus) sec.querySelector('#bwGrab')?.focus({ preventScroll: true });
  }
  let popping = false;
  const pageScrolls = () => document.scrollingElement.scrollHeight > innerHeight + 4; // short screens: the page scrolls
  const onDocKey = (e) => e.key === 'Escape' && fopen && (e.preventDefault(), closeFan(true));
  const onResize = () => fopen && closeFan(false);
  const onPop = () => {
    if (popping) {
      popping = false;
      return;
    }
    if (fopen) {
      pushed = false;
      closeFan(true);
    }
  };
  addEventListener('popstate', onPop);
  if (history.state?.bwFan) {
    try {
      if (history.state.bwFan === TOKEN) history.back(); // came back onto our own old fan entry: step over it
      else history.replaceState(null, '', location.href); // left over from before a reload
    } catch {}
  }

  if (fan) {
    sec.querySelector('#bwGrab')?.addEventListener('click', () => (justSwiped ? 0 : openFan()));
    sec.querySelector('#bwFx')?.addEventListener('click', () => closeFan(true));
    // Opening: swipe up on the name or the bar under it.
    let ux = 0, uy = 0, upid = null, justSwiped = false;
    const zone = [sec.querySelector('#bwMeta'), rail].filter(Boolean);
    zone.forEach((z) => {
      z.addEventListener('pointerdown', (e) => {
        if (e.button || fopen || settling) return;
        upid = e.pointerId;
        ux = e.clientX;
        uy = e.clientY;
      });
      z.addEventListener('pointermove', (e) => {
        if (e.pointerId !== upid || fopen || pageScrolls()) return;
        const dy = e.clientY - uy, dx = e.clientX - ux;
        if (dy <= -24 && -dy > Math.abs(dx) * 1.5) {
          upid = null;
          justSwiped = true;
          setTimeout(() => (justSwiped = false), 350);
          openFan();
        }
      });
      const end = (e) => e.pointerId === upid && (upid = null);
      z.addEventListener('pointerup', end);
      z.addEventListener('pointercancel', end);
    });
    // Using the fan: sideways scrolls (and keeps its speed when you let go), down closes, a tap on a picture lands on it.
    let handled = false; // the pointer already dealt with this tap
    const land = (i) => {
      const k = mod(i - f + n / 2, n) - n / 2;
      tween(f + k, 300, () => (closeT = setTimeout(() => closeFan(true), reduce() ? 0 : 140)));
    };
    frow.addEventListener('click', (e) => {
      // a screen reader or switch activating a picture sends only a click
      if (handled) return;
      const el = e.target.closest('.bw-fc');
      if (el) land(+el.dataset.i);
    });
    let fid = null, fx0 = 0, fy0 = 0, ff0 = 0, fmoved = false, flastX = 0, flastT = 0, fv = 0;
    fan.addEventListener('pointerdown', (e) => {
      if (!fopen || e.button || e.target.closest('#bwFx') || fid !== null) return;
      if (gripGuard(e.clientX)) return;
      fid = e.pointerId;
      fx0 = flastX = e.clientX;
      fy0 = e.clientY;
      ff0 = f;
      fmoved = false;
      fv = 0;
      flastT = performance.now();
      stopMotion();
      clearTimeout(closeT);
    });
    fan.addEventListener('pointermove', (e) => {
      if (e.pointerId !== fid) return;
      const dx = e.clientX - fx0;
      if (!fmoved) {
        if (Math.hypot(dx, e.clientY - fy0) < 8) return;
        fmoved = true;
        fan.setPointerCapture(fid);
      }
      const now = performance.now();
      fv = fv * 0.6 + ((-(e.clientX - flastX) / PER) / Math.max(1, now - flastT)) * 0.4;
      flastX = e.clientX;
      flastT = now;
      f = ff0 - dx / PER;
      fast = Math.abs(fv) > 0.012;
      scrubTo();
      layoutFan(false);
    });
    const fend = (e, cancelled) => {
      if (e.pointerId !== fid) return;
      fid = null;
      if (cancelled && !fmoved) return;
      handled = true;
      setTimeout(() => (handled = false), 400);
      const dy = e.clientY - fy0, dx = e.clientX - fx0;
      fast = false;
      if (!fmoved) {
        const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('.bw-fc');
        if (el) {
          land(+el.dataset.i);
        } else if (!e.target.closest('.bw-fh')) closeFan(true);
        return;
      }
      if (cancelled) return tween(Math.round(f), 160);
      if (dy > 50 && Math.abs(dx) < 50) return closeFan(true);
      if (performance.now() - flastT > 80) fv = 0; // a finger held still has no speed
      coast(fv);
    };
    fan.addEventListener('pointerup', (e) => fend(e, false));
    fan.addEventListener('pointercancel', (e) => fend(e, true));
    // Keyboard and switch access: the fan is a list box.
    fan.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeFan(true);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        tween(Math.round(f) + (e.key === 'ArrowRight' ? 1 : -1), 200, () => fan.querySelector('.bw-fc.sel')?.focus({ preventScroll: true }));
      } else if (e.key === 'Enter' || e.key === ' ') {
        if (e.target.closest('#bwFx')) return;
        e.preventDefault();
        closeFan(true);
      }
    });
    sec.querySelector('#bwGrab')?.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        openFan();
      }
    });
  }
  // The meta box moves with the fan: a tap on it while the fan is open closes the fan.
  meta.el.addEventListener('click', () => fopen && closeFan(true));

  // Arrow keys step the card (only from the card or the arrows, never from a text field)
  sec.addEventListener('keydown', (e) => {
    if (fopen || e.target.closest('input, textarea') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key === 'ArrowRight') (e.preventDefault(), go(1));
    else if (e.key === 'ArrowLeft') (e.preventDefault(), go(-1));
  });

  fill();
  place(false);
  setMeta(false);
  announce();
  if (n >= FAN_MIN) (window.requestIdleCallback || ((fn) => setTimeout(fn, 600)))(() => items.forEach((it) => it.img && small(it.img, 120)));
  return () => {
    dead = true;
    stopMotion();
    [finishT, liveT, swapT, closeT].forEach(clearTimeout);
    removeEventListener('popstate', onPop);
    if (fopen) {
      fopen = false;
      unreg();
      if (pushed && history.state?.bwFan === TOKEN) history.back();
    }
  };
}

// The character, opened from the card: the picture grows to fill the screen.
export function openDetail(it, fromEl, { onContinue, onNew, onPage } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'bw-det';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-label', it.name);
  wrap.style.setProperty('--c', it.color);
  wrap.innerHTML = `<div class="bw-dp"><div class="bw-dart">${art(it)}</div></div><button type="button" class="bw-x press" aria-label="Close">${icon('x', 22)}</button>
  <div class="bw-db"><h3>${esc(it.name)}</h3><p>${esc(it.tagline)}</p>
  <div class="bw-rows"><div class="bw-rw">Chats<span>${it.n || 'None yet'}</span></div><div class="bw-rw">Last ride<span>${esc(it.when)}</span></div>${onPage ? `<button type="button" class="bw-rw bw-pg press" data-page>Card page<span>Read${icon('chev', 16)}</span></button>` : ''}</div>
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
  // The card page opens on top; closing it comes back here.
  wrap.querySelector('[data-page]')?.addEventListener('click', (e) => onPage(it, e.currentTarget));
  const nw = wrap.querySelector('[data-new]');
  if (nw) nw.onclick = act(onNew);
  setTimeout(() => !closed && wrap.querySelector('.bw-x').focus({ preventScroll: true }), 60);
}
