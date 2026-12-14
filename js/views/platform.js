// Platform: the big Browse card (owner picks v49: Gallery, then the Poster layout).
// Grid view, Search and Filters sit behind the ⋯. The old Platform home (Continue card, Departures, Logbook) is the Lines tab now.
import { S, startNewChat, character, interchange, activeConnection, saveSettings } from '../store.js';
import { openCardPage, cardPageOf } from '../cardpage.js';
import { tabbar, toast, openMenu, emptySign } from '../ui.js';
import { icon } from '../icons.js';
import { browseHTML, mountBrowse, openDetail } from './browse.js';
import { browseEntries, filterSheet, filtersOn, resetFilters, currentSort, SORTS, askSearch } from './lines.js';

let seenId = ''; // the card you were on, so coming back (or changing a filter) keeps your place

export function platformView() {
  const body = () => {
    const anyone = S.characters.some((c) => !c.hidden) || S.interchanges.some((x) => !x.hidden);
    if (!anyone && (S.characters.length || S.interchanges.length)) return emptySign('Everyone is hidden', 'Platform › ⋯ › Grid view › Hidden brings them back.', `<a class="pill press" href="#/lines/all">Grid view</a>`, 'Platform');
    if (!anyone) return emptySign('No lines yet', 'Create your first character, or import a card.', `<a class="pill press" href="#/edit/new">New line</a>`, 'Platform');
    const items = browseEntries();
    return items.length
      ? browseHTML(items, SORTS.find(([k]) => k === currentSort())?.[1] || '')
      : `<div class="pf-none"><p>Nobody matches these filters.</p><button type="button" class="pill press" id="pfReset">Reset filters</button></div>`;
  };
  const html = `<div class="screen pf"><h1 class="vh">Platform</h1>
    <button type="button" class="pf-more press" id="pfMore" aria-haspopup="menu" aria-label="More: grid view, search and filters${filtersOn() ? ' (filters on)' : ''}">${icon('more', 22)}<em class="pf-dot" aria-hidden="true"${filtersOn() ? '' : ' hidden'}></em></button>
    ${activeConnection()?.provider === 'demo' && !S.settings.seenStart ? `<div class="pf-start" id="pfStart"><a class="press" href="#/connection/new"><b>Demo replies</b>Connect your AI ›</a><a class="press pf-guide" href="#/help/start">Guide</a><button type="button" class="press" id="pfStartX" aria-label="Hide this tip">${icon('x', 14)}</button></div>` : ''}
    <div class="pf-body" id="pfBody">${body()}</div>
    <button type="button" class="pf-build press" id="pfBuild" data-build aria-haspopup="dialog" aria-label="Build: a new character, or import a card">${icon('plus', 24)}</button>
  </div>${tabbar('home')}`;

  let unBr = null;
  return {
    html,
    depth: 0,
    unmount() {
      unBr?.();
    },
    mount(root) {
      const holder = root.querySelector('#pfBody');
      const dot = root.querySelector('.pf-dot');
      const fab = root.querySelector('#pfBuild');
      // The Build + sits at the right end of the arrows row when there is one, else above the tab bar.
      const placeFab = () => {
        const rail = holder.querySelector('#bwRail');
        if (rail) rail.append(fab);
        else root.querySelector('.pf').append(fab);
        fab.classList.toggle('in-rail', !!rail);
      };
      const draw = () => {
        unBr?.();
        unBr = null;
        root.querySelector('.pf').append(fab);
        holder.innerHTML = body();
        dot.hidden = !filtersOn();
        root.querySelector('#pfMore').setAttribute('aria-label', `More: grid view, search and filters${filtersOn() ? ' (filters on)' : ''}`);
        const items = browseEntries();
        if (!holder.querySelector('.bw')) return placeFab();
        unBr = mountBrowse(holder, items, {
          start: Math.max(0, items.findIndex((x) => x.id === seenId)),
          onMove: (it) => (seenId = it.id),
          sortLabel: SORTS.find(([k]) => k === currentSort())?.[1],
          openCard: (it, el) =>
            openDetail(it, el, {
              onContinue: (x) => (location.hash = `#/chat/${x.id}`),
              onPage: (x, btn) => {
                const ix = x.kind === 'ix' ? interchange(x.id) : null;
                const ch = ix ? null : character(x.id);
                const cp = cardPageOf(ix || ch);
                if (!cp) return toast('This card has no page of its own.');
                openCardPage({ name: x.name, picture: ix ? ix.cover : ch.avatarImage, page: cp.page, made: cp.made, back: btn, cast: ch?.narrator ? ch.cast || [] : [] });
              },
              onNew: async (x) => {
                const c = await startNewChat(x.id);
                location.hash = `#/chat/${c.id}`;
                toast(`New chat with ${x.name}. Your other chats are under Chats.`, { ms: 2400 });
              },
            }),
        });
        placeFab();
      };
      draw();
      root.querySelector('#pfStartX')?.addEventListener('click', () => {
        S.settings.seenStart = true;
        saveSettings();
        root.querySelector('#pfStart')?.remove();
      });
      holder.addEventListener('click', (e) => {
        if (!e.target.closest('#pfReset')) return;
        resetFilters();
        seenId = '';
        draw();
        (holder.querySelector('.bw-open') || root.querySelector('#pfMore')).focus();
      });
      root.querySelector('#pfMore').addEventListener('click', (e) => {
        openMenu(e.currentTarget, [
          { icon: 'card', label: 'Grid view', on: () => (location.hash = '#/lines/all') },
          { icon: 'search', label: 'Search', on: () => (askSearch(), (location.hash = '#/lines/all')) },
          '-',
          { icon: 'sliders', label: filtersOn() ? 'Filters · on' : 'Filters', on: () => filterSheet(draw, true) },
        ]);
      });
    },
  };
}
