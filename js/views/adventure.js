// ⋯ › Adventure: the Adventure mode switches for this chat, the main quest (a route line that opens
// to its steps), side quests, what you carry, and everything finished under Done.
import { S, getChat, saveChat, character, interchange, isInterchangeId, connectionFor, personaFor, castOf } from '../store.js';
import { readLine } from '../chronicle.js';
import { advOn, questLineHTML, mainOpen, readMainQuest, catchUp, takeMainOffer } from '../adventure.js';
import { compileSheet } from '../blueprint.js';
import { esc, uid, agoLong } from '../util.js';
import { topbar, icon, toggleRow, bindSwitch, openSheet, confirmSheet, toast, clearToasts } from '../ui.js';

const STATES = [['open', 'Open'], ['done', 'Done'], ['failed', 'Failed']];

// What the card says, for reading a main quest out of it.
function cardOf(chat) {
  if (isInterchangeId(chat.characterId)) {
    const ix = interchange(chat.characterId);
    return { text: [ix?.world, ix?.scene, ...(ix?.people || []).map((p) => `${p.name}: ${p.tagline || ''}`)].filter(Boolean).join('\n\n'), who: ix?.people?.[0], cast: ix?.people || [], color: null };
  }
  const ch = character(chat.characterId);
  return { text: [ch?.tagline, ch?.scenario, ch ? compileSheet(ch) : '', ch?.firstMessage].filter((x) => String(x || '').trim()).join('\n\n'), who: ch, cast: ch ? castOf(ch) : [], color: ch?.line?.color || null };
}

export async function adventureView(id) {
  const chat = await getChat(id);
  if (!chat) return null;
  const title = isInterchangeId(chat.characterId) ? interchange(chat.characterId)?.title : character(chat.characterId)?.name;
  chat.quests ||= [];
  chat.items ||= [];
  const card = cardOf(chat);
  const you = personaFor(chat)?.name?.trim() || 'you';
  // A story already under way: quests are read from where it is now, not where the card begins.
  const underway = () => chat.messages.filter((m) => !m.dir && !m.error).length >= 4;
  const catchChip = () => (underway() ? `<button type="button" class="ad-chip press" id="adCatch">${icon('refresh', 16)}Catch up with the story</button>` : '');

  const twTag = (q) => (q.twist ? ' <em class="q-tw">Twist</em>' : '');
  const qRow = (q) => `<button type="button" class="ad-r press${q.state !== 'open' ? ' closed' : ''}" data-q="${esc(q.id)}"><span class="ad-t"><b>${esc(q.title)}${twTag(q)}</b>${q.note ? `<small>${esc(q.note)}</small>` : ''}</span>${q.state !== 'open' ? `<span class="ad-s">${q.state === 'done' ? 'Done' : 'Failed'}</span>` : ''}</button>`;
  const mainHTML = () => {
    if (!chat.main?.title) return `<p class="ad-none">No main quest yet. ${card.text.trim() ? 'Read it from the card, write one, or let the story set it.' : 'Write one, or let the story set it.'}</p>
        <div class="ad-mq-acts">${underway() ? catchChip() : card.text.trim() ? `<button type="button" class="ad-chip press" id="adCard">${icon('book', 16)}Read the card</button>` : ''}<button type="button" class="ad-chip press" data-add="m">${icon('plus', 16)}Write one</button></div>`;
    if (!mainOpen(chat) && chat.mainOffer) {
      const o = chat.mainOffer;
      return `<p class="ad-none">The main quest is finished. Next main quest?</p><div class="ad-offer"><b>${esc(o.title)}</b>${o.goal ? `<p>${esc(o.goal)}</p>` : ''}${o.next ? `<p><span class="ql-nl">Next</span> ${esc(o.next)}</p>` : ''}${o.why ? `<p class="mq-why">${esc(o.why)}</p>` : ''}</div>
        <div class="ad-mq-acts"><button type="button" class="ad-chip press keep" data-mo="keep">Keep it</button><button type="button" class="ad-chip press" data-mo="edit">${icon('edit', 16)}Edit</button><button type="button" class="ad-chip press" data-mo="skip">Skip</button></div>`;
    }
    if (!mainOpen(chat)) return `<p class="ad-none">The main quest is finished. It’s under Done.</p><div class="ad-mq-acts"><button type="button" class="ad-chip press" data-add="m">${icon('plus', 16)}New main quest</button>${catchChip()}</div>`;
    return questLineHTML(chat, { color: card.color, cls: 'ql-page', extra: `<div class="ad-mq-acts"><button type="button" class="ad-chip press ad-edit" data-main>${icon('edit', 16)}Edit</button>${catchChip()}</div>` });
  };
  const boards = () => {
    const open = chat.quests.filter((q) => q.state === 'open');
    const closed = chat.quests.filter((q) => q.state !== 'open');
    const mainDone = chat.main?.title && !mainOpen(chat);
    const oldMains = (chat.mainDone || []).slice().reverse();
    const doneMain = (m) => `<div class="ad-r closed"><span class="ad-t"><b>${esc(m.title)} <em class="q-tw">Main</em></b><small>${esc(m.steps?.at(-1)?.text || '')}</small></span><span class="ad-s">${m.state === 'failed' ? 'Failed' : 'Done'}</span></div>`;
    return `<section class="ad-sec" aria-labelledby="adM"><h2 class="ad-k" id="adM">Main quest${chat.main?.from === 'card' ? ' · from the card' : ''}</h2><div class="ad-mq">${mainHTML()}</div></section>
      <section class="ad-sec" aria-labelledby="adQ"><h2 class="ad-k" id="adQ">Side quests${open.length ? ` · ${open.length}` : ''}</h2>
        <div class="ad-list">${open.length ? open.map(qRow).join('') : `<p class="ad-none">${closed.length ? 'None going on now.' : 'None yet. They appear as the story gives you real goals.'}</p>`}
        <button type="button" class="ad-add press" data-add="q">${icon('plus', 17)}Add a side quest</button></div></section>
      <section class="ad-sec" aria-labelledby="adI"><h2 class="ad-k" id="adI">You carry${chat.items.length ? ` · ${chat.items.length}` : ''}</h2>
        <div class="ad-items">${chat.items.map((it) => `<button type="button" class="ad-chip press" data-i="${esc(it.id)}">${esc(it.name)}${it.qty > 1 ? ` <em>×${it.qty}</em>` : ''}</button>`).join('')}<button type="button" class="ad-chip add press" data-add="i">${icon('plus', 16)}Add an item</button></div></section>
      ${mainDone || oldMains.length || closed.length ? `<section class="ad-sec" aria-labelledby="adD"><h2 class="ad-k" id="adD">Done</h2><div class="ad-list">${mainDone ? `<button type="button" class="ad-r press closed" data-main><span class="ad-t"><b>${esc(chat.main.title)} <em class="q-tw">Main</em></b><small>${esc(chat.main.steps?.at(-1)?.text || '')}</small></span><span class="ad-s">${chat.main.state === 'done' ? 'Done' : 'Failed'}</span></button>` : ''}${oldMains.map(doneMain).join('')}${closed.map(qRow).join('')}</div></section>` : ''}`;
  };
  const sw = () => `<div class="ad-tog">${toggleRow('adOn', 'Adventure mode', 'Remembers the main quest, side quests and what you carry, and keeps them in the side drawer. Checked in the background every couple of replies.', advOn(chat), 'Main quest, side quests and items')}
      ${toggleRow('adDice', 'Dice rolls', 'A d20 button by the message box, and a roll on risky actions. The character is told the result.', !!chat.adv?.dice, 'A d20 for risky actions')}
      ${toggleRow('adMoves', 'Suggested moves', 'Three ideas for what to do next under each reply. One short extra AI call per reply.', !!chat.adv?.moves, 'Three ideas after each reply')}</div>`;

  const html = `<div class="screen no-tab cr-screen">
    ${topbar({ back: `#/chat/${encodeURIComponent(chat.id)}` })}
    <h1 class="t2 cr-t2"><span>Quests and items</span><span class="sub">${esc(title || 'This story')}</span></h1>
    <p class="cr-read" id="adRead">${esc(advOn(chat) ? readLine(chat, S.settings, agoLong) : 'Adventure mode is off. Turn it on to keep track of quests and items.')}</p>
    ${sw()}
    <div id="adBoards">${boards()}</div>
    <p class="fhint">A quest is a goal you were given or took on that lasts beyond one scene. A twist you're still in the middle of becomes a side quest until it's resolved; you can also add any twist yourself. Anything you edit stays the way you set it.</p>
  </div>`;

  return {
    html,
    depth: 2,
    mount(root) {
      const box = root.querySelector('#adBoards');
      const redraw = () => {
        box.classList.add('still');
        box.innerHTML = boards();
      };
      const proposeFromCard = async (quiet) => {
        const conn = connectionFor(card.who);
        chat.adv = { ...(chat.adv || {}), cardAsked: true };
        await saveChat(chat);
        if (!card.text.trim()) return quiet || toast('This card has nothing to read a quest from.');
        toast('Reading the card for a main quest…');
        let mq = null;
        try {
          mq = await readMainQuest({ cardText: card.text.replace(/\{\{?\s*user\s*\}?\}|<\s*user\s*>/gi, you), you, conn });
        } catch (e) {
          return toast('Couldn’t read the card. Try again from Quests and items.', { kind: 'err' });
        }
        if (!root.isConnected) return;
        if (!mq) return toast('The card doesn’t set a main quest. The story can set one later.');
        clearToasts();
        mainSheet(chat, null, redraw, { proposal: mq });
      };
      const runCatchUp = async () => {
        const conn = connectionFor(card.who);
        chat.adv = { ...(chat.adv || {}), cardAsked: true };
        await saveChat(chat);
        toast('Catching up with the story…', { ms: 20000 });
        let res = null;
        try {
          res = await catchUp({ chat, cardText: card.text.replace(/\{\{?\s*user\s*\}?\}|<\s*user\s*>/gi, you), cast: card.cast, persona: personaFor(chat), conn });
        } catch (e) {
          clearToasts();
          return toast('Couldn’t read the story. Try again in a moment.', { kind: 'err' });
        }
        clearToasts();
        if (!root.isConnected) return;
        if (!res.main && !res.side.length && !res.items.length) return toast('Nothing new to add: the quests match the story.');
        catchUpSheet(chat, res, redraw);
      };
      bindSwitch(root.querySelector('#adOn'), async (on) => {
        chat.adv = { ...(chat.adv || {}), on };
        await saveChat(chat);
        root.querySelector('#adRead').textContent = on ? readLine(chat, S.settings, agoLong) : 'Adventure mode is off. Turn it on to keep track of quests and items.';
        if (on && !chat.main?.title && !chat.adv.cardAsked) underway() ? runCatchUp() : proposeFromCard(true);
      });
      for (const [sel, key] of [['#adDice', 'dice'], ['#adMoves', 'moves']])
        bindSwitch(root.querySelector(sel), async (on) => {
          chat.adv = { ...(chat.adv || {}), [key]: on };
          await saveChat(chat);
        });
      box.addEventListener('click', (e) => {
        if (e.target.closest('summary')) return; // opening the quest line
        const q = e.target.closest('[data-q]');
        const it = e.target.closest('[data-i]');
        const add = e.target.closest('[data-add]');
        if (e.target.closest('#adCard')) return proposeFromCard(false);
        if (e.target.closest('#adCatch')) return runCatchUp();
        const mo = e.target.closest('[data-mo]');
        if (mo && chat.mainOffer) {
          if (mo.dataset.mo === 'edit') return mainSheet(chat, null, redraw, { proposal: { ...chat.mainOffer, offer: true } });
          if (mo.dataset.mo === 'keep') takeMainOffer(chat);
          else chat.mainOffer = null;
          saveChat(chat).then(redraw);
          return;
        }
        if (e.target.closest('[data-main]')) return mainSheet(chat, chat.main, redraw);
        if (q) questSheet(chat, chat.quests.find((x) => x.id === q.dataset.q), redraw);
        else if (it) itemSheet(chat, chat.items.find((x) => x.id === it.dataset.i), redraw);
        else if (add) ({ q: questSheet, i: itemSheet, m: mainSheet })[add.dataset.add](chat, null, redraw);
      });
    },
  };
}

// What the catch-up found: the main quest where it stands now (editable), and new side quests and
// items to tick. Apply takes what's ticked.
function catchUpSheet(chat, res, after) {
  const m = res.main;
  const side = res.side.map((q) => ({ ...q, on: true }));
  const items = res.items.map((it) => ({ ...it, on: true }));
  const tick = (kind, k, x) => `<button type="button" class="cu-t press" role="checkbox" aria-checked="true" data-${kind}="${k}"><i aria-hidden="true"></i><span><b>${esc(x.title || x.name)}${x.twist ? ' <em class="q-tw">Twist</em>' : ''}${x.qty > 1 ? ` ×${x.qty}` : ''}</b>${x.note ? `<small>${esc(x.note)}</small>` : ''}${x.state && x.state !== 'open' ? `<small>${x.state === 'done' ? 'Done' : 'Failed'}</small>` : ''}</span></button>`;
  openSheet({
    label: 'Caught up with the story',
    html: `<h2 class="sheet-title">Caught up with the story</h2><p class="sheet-p">Where things stand now, read from the card and the story so far. Change anything, untick what you don’t want, then apply.</p>
      ${m ? `<p class="tx-lbl">Main quest${m.state !== 'open' ? ` · ${m.state === 'done' ? 'done' : 'failed'}` : ''}</p>
      <div class="field"><input class="input" id="cuT" maxlength="70" value="${esc(m.title)}" aria-label="Main quest" autocomplete="off"></div>
      <div class="field" style="margin-top:8px"><div class="flabel"><label for="cuG">Goal</label></div><input class="input" id="cuG" maxlength="140" value="${esc(m.goal || '')}" placeholder="What finishing it looks like" autocomplete="off"></div>
      <div class="field" style="margin-top:8px"><div class="flabel"><label for="cuS">Steps reached, one per line (the last is now)</label></div><textarea class="input area" id="cuS" rows="4">${esc(m.steps.join('\n'))}</textarea></div>
      <div class="field" style="margin-top:8px"><div class="flabel"><label for="cuN">Next to do</label></div><input class="input" id="cuN" maxlength="90" value="${esc(m.next || '')}" placeholder="The next thing to do" autocomplete="off"></div>
      ${m.why ? `<p class="mq-why">${esc(m.why)}</p>` : ''}
      ${chat.main?.title && chat.main.title !== m.title ? `<p class="fhint">Replaces “${esc(chat.main.title)}”.</p>` : ''}` : ''}
      ${side.length ? `<p class="tx-lbl">Side quests to add</p><div class="cu-list">${side.map((q, k) => tick('cs', k, q)).join('')}</div>` : ''}
      ${items.length ? `<p class="tx-lbl">Things you carry</p><div class="cu-list">${items.map((it, k) => tick('ci', k, it)).join('')}</div>` : ''}
      <div class="sheet-actions" style="margin-top:18px"><button type="button" class="btn-primary plate press" id="cuNo"><span>Cancel</span></button><button type="button" class="btn-primary press" id="cuOk"><span>Apply</span></button></div>`,
    onMount(s, close) {
      s.addEventListener('click', (e) => {
        const b = e.target.closest('[data-cs],[data-ci]');
        if (!b) return;
        const x = b.dataset.cs != null ? side[+b.dataset.cs] : items[+b.dataset.ci];
        x.on = !x.on;
        b.setAttribute('aria-checked', String(x.on));
      });
      s.querySelector('#cuNo').addEventListener('click', () => close());
      s.querySelector('#cuOk').addEventListener('click', async () => {
        if (m) {
          const title = s.querySelector('#cuT').value.trim() || m.title;
          const steps = s.querySelector('#cuS').value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 30);
          const next = s.querySelector('#cuN')?.value.trim() || '';
          const same = chat.main?.title && chat.main.title.toLowerCase() === title.toLowerCase();
          if (chat.main?.title && !same && chat.main.state && chat.main.state !== 'open') (chat.mainDone ||= []).push(chat.main);
          const goal = s.querySelector('#cuG').value.trim().slice(0, 140);
          chat.main = { id: same ? chat.main.id : uid(), title, goal, steps: steps.map((t) => ({ text: t.slice(0, 90), at: Date.now() })), next: m.state === 'open' ? next : '', state: m.state, from: same ? chat.main.from : 'story', at: Date.now() };
        }
        for (const q of side.filter((x) => x.on)) chat.quests.push({ id: uid(), title: q.title, note: q.note, state: q.state, at: Date.now(), ...(q.twist ? { twist: true } : {}) });
        for (const it of items.filter((x) => x.on)) chat.items.push({ id: uid(), name: it.name, qty: it.qty, note: it.note, at: Date.now() });
        chat.adv = { ...(chat.adv || {}), caughtUp: Date.now() };
        await saveChat(chat);
        close();
        after();
        toast('Quests caught up');
      });
    },
  });
}

// The main quest: its name, the steps reached (the last is where it stands), the next stop, its state.
// With a proposal (read from the card): Keep it / Skip.
function mainSheet(chat, m, after, { proposal } = {}) {
  const d = m ? { ...m, steps: [...(m.steps || [])] } : { id: uid(), title: proposal?.title || '', goal: proposal?.goal || '', steps: proposal?.step ? [{ text: proposal.step, at: Date.now() }] : [], next: proposal?.next || '', state: 'open', from: proposal ? 'card' : 'you' };
  openSheet({
    label: proposal ? 'Main quest from the card' : m ? 'Main quest' : 'New main quest',
    html: `<h2 class="sheet-title">${proposal?.offer ? 'Next main quest' : proposal ? 'Main quest from the card' : m ? 'Main quest' : 'New main quest'}</h2>
      ${proposal ? `<p class="sheet-p">${proposal.offer ? 'Suggested from where the story is now.' : 'Read from the card.'} Keep it, edit it, or skip it and let the story set one.</p>` : ''}
      <div class="field"><div class="flabel"><label for="mqT">Main quest</label></div><input class="input" id="mqT" maxlength="70" value="${esc(d.title)}" placeholder="e.g. Join the hero party" autocomplete="off"></div>
      <div class="field" style="margin-top:12px"><div class="flabel"><label for="mqG">Goal</label></div><input class="input" id="mqG" maxlength="140" value="${esc(d.goal || '')}" placeholder="What finishing it looks like" autocomplete="off"></div>
      <div class="field" style="margin-top:12px"><div class="flabel"><label for="mqS">${proposal ? 'Where it starts' : 'Steps so far, one per line'}</label></div><textarea class="input area" id="mqS" rows="${proposal ? 2 : 4}" placeholder="The last line is where it stands now">${esc(d.steps.map((x) => x.text).join('\n'))}</textarea></div>
      <div class="field" style="margin-top:12px"><div class="flabel"><label for="mqN">Next to do</label></div><input class="input" id="mqN" maxlength="90" value="${esc(d.next || '')}" placeholder="The next thing to do" autocomplete="off"></div>
      ${proposal ? (proposal.why ? `<p class="mq-why">${proposal.offer ? esc(proposal.why) : `From the card: “${esc(proposal.why)}”`}</p>` : '') : `
      <p class="tx-lbl">State</p><div class="ad-states" role="radiogroup" aria-label="State">${STATES.map(([k, l]) => `<button type="button" class="press" role="radio" aria-checked="${(d.state || 'open') === k}" data-st="${k}">${l}</button>`).join('')}</div>`}
      <div class="ad-acts">${proposal ? '<button type="button" class="btn-primary plate press" id="mqSkip"><span>Skip</span></button>' : m ? `<button type="button" class="btn-text danger press" id="mqDel">${icon('trash', 16)}Delete</button>` : '<span></span>'}<button type="button" class="btn-primary press" id="mqSave"><span>${proposal ? 'Keep it' : 'Save'}</span></button></div>`,
    onMount(s, close) {
      s.querySelector('.ad-states')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-st]');
        if (!b) return;
        d.state = b.dataset.st;
        s.querySelectorAll('[data-st]').forEach((x) => x.setAttribute('aria-checked', x === b));
      });
      s.querySelector('#mqSave').addEventListener('click', async () => {
        d.title = s.querySelector('#mqT').value.trim();
        if (!d.title) return s.querySelector('#mqT').focus();
        const lines = s.querySelector('#mqS').value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 30);
        d.steps = lines.map((t) => d.steps.find((x) => x.text === t) || { text: t.slice(0, 90), at: Date.now() });
        d.next = s.querySelector('#mqN').value.trim().slice(0, 90);
        d.goal = s.querySelector('#mqG').value.trim().slice(0, 140);
        d.at = Date.now();
        // A new main quest after a finished one: the finished one stays under Done.
        if (!m && chat.main?.title && chat.main.state && chat.main.state !== 'open') (chat.mainDone ||= []).push(chat.main);
        if (proposal?.offer) chat.mainOffer = null;
        chat.main = { ...d, ...(proposal ? {} : { set: true }) };
        await saveChat(chat);
        close();
        after();
      });
      s.querySelector('#mqSkip')?.addEventListener('click', () => close());
      s.querySelector('#mqDel')?.addEventListener('click', async () => {
        close();
        if (!(await confirmSheet({ title: 'Delete the main quest?', body: 'The story can set a new one later.', ok: 'Delete', danger: true }))) return;
        chat.main = null;
        await saveChat(chat);
        after();
      });
    },
  });
}

function questSheet(chat, q, after) {
  const d = q ? { ...q } : { id: uid(), title: '', note: '', state: 'open' };
  // New side quest: any twist from this chat can start it (newest first, not already a quest).
  const twists = q ? [] : chat.messages.filter((m) => m.dir === 'twist' && m.twist?.title && !chat.quests.some((x) => x.twistMsg === m.id || x.title.toLowerCase() === String(m.twist.title).toLowerCase())).reverse().slice(0, 6);
  openSheet({
    label: q ? 'Edit side quest' : 'Add a side quest',
    html: `<h2 class="sheet-title">${q ? 'Side quest' : 'New side quest'}</h2>
      ${twists.length ? `<p class="tx-lbl">From a twist</p><div class="ad-twl">${twists.map((m) => `<button type="button" class="ad-chip press" data-twm="${esc(m.id)}" aria-pressed="false">${esc(m.twist.title)}</button>`).join('')}</div>` : ''}
      <div class="field"${twists.length ? ' style="margin-top:12px"' : ''}><div class="flabel"><label for="adT">Goal</label></div><input class="input" id="adT" maxlength="70" value="${esc(d.title)}" placeholder="e.g. Get into the archive" autocomplete="off"></div>
      <div class="field" style="margin-top:12px"><div class="flabel"><label for="adN">Where it stands</label></div><input class="input" id="adN" maxlength="140" value="${esc(d.note)}" placeholder="One short line" autocomplete="off"></div>
      <p class="tx-lbl">State</p><div class="ad-states" role="radiogroup" aria-label="State">${STATES.map(([k, l]) => `<button type="button" class="press" role="radio" aria-checked="${d.state === k}" data-st="${k}">${l}</button>`).join('')}</div>
      <div class="ad-acts">${q ? `<button type="button" class="btn-text danger press" id="adDel">${icon('trash', 16)}Delete</button>` : '<span></span>'}<button type="button" class="btn-primary press" id="adSave"><span>Save</span></button></div>`,
    onMount(s, close) {
      s.querySelector('.ad-twl')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-twm]');
        if (!b) return;
        const m = twists.find((x) => x.id === b.dataset.twm);
        const on = b.getAttribute('aria-pressed') !== 'true';
        s.querySelectorAll('[data-twm]').forEach((x) => x.setAttribute('aria-pressed', String(on && x === b)));
        d.twist = on;
        d.twistMsg = on ? m.id : undefined;
        if (on) {
          s.querySelector('#adT').value = String(m.twist.title).slice(0, 70);
          s.querySelector('#adN').value = String(m.twist.text || '').slice(0, 140);
        }
      });
      s.querySelector('.ad-states').addEventListener('click', (e) => {
        const b = e.target.closest('[data-st]');
        if (!b) return;
        d.state = b.dataset.st;
        s.querySelectorAll('[data-st]').forEach((x) => x.setAttribute('aria-checked', x === b));
      });
      s.querySelector('#adSave').addEventListener('click', async () => {
        d.title = s.querySelector('#adT').value.trim();
        d.note = s.querySelector('#adN').value.trim();
        if (!d.title) return s.querySelector('#adT').focus();
        d.set = true;
        d.at = Date.now();
        if (q) Object.assign(q, d);
        else chat.quests.push(d);
        await saveChat(chat);
        close();
        after();
      });
      s.querySelector('#adDel')?.addEventListener('click', async () => {
        close();
        if (!(await confirmSheet({ title: 'Delete this side quest?', ok: 'Delete', danger: true }))) return;
        chat.quests = chat.quests.filter((x) => x !== q);
        await saveChat(chat);
        after();
      });
    },
  });
}

function itemSheet(chat, it, after) {
  const d = it ? { ...it } : { id: uid(), name: '', note: '', qty: 1 };
  openSheet({
    label: it ? 'Edit item' : 'Add an item',
    html: `<h2 class="sheet-title">${it ? 'Item' : 'New item'}</h2>
      <div class="field"><div class="flabel"><label for="adT">Name</label></div><input class="input" id="adT" maxlength="40" value="${esc(d.name)}" placeholder="e.g. Lockpicks" autocomplete="off"></div>
      <div class="field" style="margin-top:12px"><div class="flabel"><label for="adN">Note</label></div><input class="input" id="adN" maxlength="80" value="${esc(d.note)}" placeholder="Optional" autocomplete="off"></div>
      <p class="tx-lbl">How many</p><div class="ck-step"><button type="button" class="press" data-q="-1" aria-label="One less">−</button><b class="num" id="adQty">${d.qty}</b><button type="button" class="press" data-q="1" aria-label="One more">+</button></div>
      <div class="ad-acts">${it ? `<button type="button" class="btn-text danger press" id="adDel">${icon('trash', 16)}Remove</button>` : '<span></span>'}<button type="button" class="btn-primary press" id="adSave"><span>Save</span></button></div>`,
    onMount(s, close) {
      s.querySelector('.ck-step').addEventListener('click', (e) => {
        const b = e.target.closest('[data-q]');
        if (!b) return;
        d.qty = Math.max(1, d.qty + Number(b.dataset.q));
        s.querySelector('#adQty').textContent = d.qty;
      });
      s.querySelector('#adSave').addEventListener('click', async () => {
        d.name = s.querySelector('#adT').value.trim();
        d.note = s.querySelector('#adN').value.trim();
        if (!d.name) return s.querySelector('#adT').focus();
        d.set = true;
        if (it) Object.assign(it, d);
        else chat.items.push(d);
        await saveChat(chat);
        close();
        after();
      });
      s.querySelector('#adDel')?.addEventListener('click', async () => {
        chat.items = chat.items.filter((x) => x !== it);
        await saveChat(chat);
        close();
        after();
      });
    },
  });
}
