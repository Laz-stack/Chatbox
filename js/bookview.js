// Owner pick (reading 6A): a long reply opened as a book. Full screen in the reader's own font, page
// colour and grain; the reply is laid out in pages (CSS columns) and turned with a tap on the right
// or left, a swipe, or the arrow keys. ✕, Escape, Back or a swipe down closes it.
import { esc, reducedMotion } from './util.js';
import { icon } from './ui.js';

let open = null;

export function openBook({ msgEl, title, words }) {
  if (open || !msgEl) return;
  const bubble = msgEl.querySelector('.bubble');
  if (!bubble) return;
  const body = bubble.cloneNode(true);
  body.querySelectorAll('.bk-chip, .tr-pill, .star-b, .caret, .rib, .spk-tag, .choices, .scn-save').forEach((x) => x.remove());
  // Names you can tap and peek frames only work in the chat itself.
  body.querySelectorAll('.tr-peek-l, .tr-live').forEach((x) => x.remove());
  body.querySelectorAll('.tr-peek').forEach((x) => x.classList.remove('tr-peek'));
  body.querySelectorAll('.term, .who[role="button"]').forEach((x) => (x.removeAttribute('role'), x.removeAttribute('tabindex'), x.classList.remove('term')));
  body.removeAttribute('tabindex');
  body.removeAttribute('aria-describedby');
  body.removeAttribute('style');
  const msgCls = msgEl.className.replace(/\b(enter|starred|past|lifted)\b/g, '');
  const back = document.activeElement;
  const view = document.createElement('div');
  view.className = 'chat book-view';
  view.setAttribute('role', 'dialog');
  view.setAttribute('aria-modal', 'true');
  view.setAttribute('aria-label', `Reading: ${title}`);
  view.innerHTML = `<div class="bv-top"><button type="button" class="bv-x press" aria-label="Close the book">${icon('x', 18)}</button><div class="bv-t"><b>${esc(title)}</b><small>Reply · ${words.toLocaleString()} words</small></div></div>
    <div class="bv-frame"><div class="bv-cols"><div class="${esc(msgCls)} bv-msg"></div></div></div>
    <div class="bv-foot"><button type="button" class="bv-nav prev press" data-d="-1" aria-label="Previous page">${icon('chev', 20)}</button><span class="bv-dots" aria-hidden="true"></span><span class="bv-n" aria-live="polite"></span><button type="button" class="bv-nav press" data-d="1" aria-label="Next page">${icon('chev', 20)}</button></div>`;
  body.classList.add('bv-body');
  view.querySelector('.bv-msg').appendChild(body);
  document.body.appendChild(view);
  document.documentElement.classList.add('book-open');
  // Everything behind the book is out of reach (Tab, TalkBack) while it's open.
  const app = document.getElementById('app');
  if (app) app.inert = true;
  // The phone's Back button closes the book, not the chat: the book has its own history step.
  const TOKEN = Math.random().toString(36).slice(2);
  history.pushState({ book: TOKEN }, '', location.href);

  const frame = view.querySelector('.bv-frame');
  const cols = view.querySelector('.bv-cols');
  const GAP = 48;
  let page = 0;
  let pages = 1;
  const layout = () => {
    const w = frame.clientWidth;
    cols.style.width = `${w}px`;
    cols.style.height = `${frame.clientHeight}px`;
    cols.style.columnWidth = `${w}px`;
    cols.style.columnGap = `${GAP}px`;
    pages = Math.max(1, Math.round((cols.scrollWidth + GAP) / (w + GAP)));
    page = Math.min(page, pages - 1);
    go(page, true);
  };
  const go = (n, now = false) => {
    page = Math.max(0, Math.min(pages - 1, n));
    const w = frame.clientWidth + GAP;
    cols.style.transition = now || reducedMotion() ? 'none' : 'transform .32s cubic-bezier(.2,.7,.2,1)';
    cols.style.transform = `translateX(${-page * w}px)`;
    view.querySelector('.bv-dots').innerHTML = Array.from({ length: Math.min(pages, 12) }, (_, i) => `<i${i === Math.min(page, 11) ? ' class="on"' : ''}></i>`).join('');
    view.querySelector('.bv-n').textContent = `${page + 1} / ${pages}`;
    view.querySelectorAll('.bv-nav').forEach((b) => (b.disabled = (+b.dataset.d < 0 && page === 0) || (+b.dataset.d > 0 && page === pages - 1)));
  };
  const shut = () => {
    if (!open) return;
    open = null;
    removeEventListener('keydown', onKey, true);
    removeEventListener('resize', layout);
    removeEventListener('popstate', onPop);
    removeEventListener('hashchange', shut);
    document.documentElement.classList.remove('book-open');
    if (app) app.inert = false;
    view.remove();
    back?.focus?.({ preventScroll: true });
  };
  // ✕, Escape, swipe down: step back out of the book's history entry (which closes it).
  const close = () => (history.state?.book === TOKEN ? history.back() : shut());
  const onPop = () => shut();
  const onKey = (e) => {
    if (e.key === 'Escape') return e.preventDefault(), close();
    if (['ArrowRight', 'PageDown', ' '].includes(e.key)) return e.preventDefault(), go(page + 1);
    if (['ArrowLeft', 'PageUp'].includes(e.key)) return e.preventDefault(), go(page - 1);
  };
  view.querySelector('.bv-x').addEventListener('click', close);
  view.querySelectorAll('.bv-nav').forEach((b) => b.addEventListener('click', () => go(page + +b.dataset.d)));
  // Tap the right two thirds for the next page, the left third for the one before.
  frame.addEventListener('click', (e) => {
    if (e.target.closest('a, button')) return;
    const r = frame.getBoundingClientRect();
    go(page + (e.clientX - r.left < r.width / 3 ? -1 : 1));
  });
  // Swipes: sideways turns the page, down closes.
  let sx = 0;
  let sy = 0;
  frame.addEventListener('touchstart', (e) => ((sx = e.touches[0].clientX), (sy = e.touches[0].clientY)), { passive: true });
  frame.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - sx;
    const dy = e.changedTouches[0].clientY - sy;
    if (dy > 90 && Math.abs(dy) > Math.abs(dx) * 1.4) return close();
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(page + (dx < 0 ? 1 : -1));
  });
  addEventListener('keydown', onKey, true);
  addEventListener('resize', layout);
  addEventListener('popstate', onPop);
  addEventListener('hashchange', shut);
  open = { close };
  (document.fonts?.ready || Promise.resolve()).then(layout);
  layout();
  setTimeout(() => view.querySelector('.bv-x').focus({ preventScroll: true }), 30);
  return close;
}
export const closeBook = () => open?.close();
