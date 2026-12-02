// Twist: a sudden event or dangerous encounter for the scene. The helper writes a few that fit the
// story so far; you pick one (or let them arrive on their own) and the character is told to bring it in.
import { helperComplete } from './helper.js';
import { extractJson } from './blueprint.js';
import { textOf, named } from './store.js';
import { PROVIDERS } from './providers.js';
import { esc } from './util.js';
import { openSheet, icon, toast } from './ui.js';

export const KINDS = [['any', 'Any'], ['danger', 'Danger'], ['mystery', 'Mystery'], ['people', 'People'], ['world', 'World']];
export const DANGERS = [['calm', 'Calm'], ['tense', 'Tense'], ['deadly', 'Deadly']];
export const STAKES = [['safe', 'Safe'], ['real', 'Real']];
export const STYLES = [['grounded', 'Grounded'], ['pulpy', 'Pulpy'], ['dark', 'Dark']];
export const EVERY = { rarely: 14, sometimes: 8, often: 4 };
export const FREQ = [['rarely', 'Rarely'], ['sometimes', 'Sometimes'], ['often', 'Often']];
const LEVEL = { calm: 1, tense: 2, deadly: 3 };

export const optsOf = (chat) => ({ danger: 'tense', kind: 'any', stakes: 'safe', style: 'grounded', auto: false, every: 'sometimes', ...(chat.twist || {}) });

// Used with the demo connection, or when the helper can't be reached.
const DECK = [
  { kind: 'danger', danger: 1, title: 'A loud crash outside', text: 'Something heavy falls in the street. Everyone stops and listens.' },
  { kind: 'danger', danger: 2, title: 'The lights go out', text: 'A sudden power cut. In the dark, something moves near the door.' },
  { kind: 'danger', danger: 3, title: 'Someone is coming for them', text: 'A figure with a weapon steps into the room and asks for one of them by name.' },
  { kind: 'mystery', danger: 1, title: 'An unsigned note', text: 'A folded note appears on the table. Nobody saw who left it.' },
  { kind: 'mystery', danger: 2, title: 'A locked door opens', text: 'A door that has always been locked is now slightly open, and cold air comes through.' },
  { kind: 'mystery', danger: 3, title: 'The wrong face', text: 'A stranger walks in who looks exactly like someone they know, and says nothing.' },
  { kind: 'people', danger: 1, title: 'An old friend turns up', text: 'Someone from the past appears, delighted, and not at all aware of the timing.' },
  { kind: 'people', danger: 2, title: 'An argument spills over', text: 'Raised voices from the next room. Someone demands to know who started it.' },
  { kind: 'people', danger: 3, title: 'A stranger needs help now', text: 'Someone stumbles in hurt and asks for help. Pursuers are close behind.' },
  { kind: 'world', danger: 1, title: 'The weather turns', text: 'The sky darkens quickly. Rain starts, and travel will be hard.' },
  { kind: 'world', danger: 2, title: 'A warning sounds', text: 'A distant alarm begins. Crowds start moving the same way.' },
  { kind: 'world', danger: 3, title: 'The ground shakes', text: 'A tremor, then a louder one. Something is giving way nearby.' },
];
const demoDraw = (opts, n) => {
  const want = LEVEL[opts.danger] || 2;
  let pool = DECK.filter((d) => (opts.kind === 'any' || d.kind === opts.kind) && d.danger === want);
  if (pool.length < n) pool = [...pool, ...DECK.filter((d) => (opts.kind === 'any' || d.kind === opts.kind) && !pool.includes(d))];
  if (pool.length < n) pool = [...pool, ...DECK.filter((d) => !pool.includes(d))];
  return pool.sort(() => Math.random() - 0.5).slice(0, n);
};

const isDemo = (conn) => !conn || PROVIDERS[conn.provider]?.format === 'demo';
const str = (v) => String(v ?? '').trim();
const clean = (v, max) => String(v ?? '').replace(/[\[\]{}<>\n\r]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function recent(chat, cast, persona, n = 10) {
  const you = persona?.name?.trim() || 'User';
  return chat.messages
    .slice(-n)
    .filter((m) => !m.error)
    .map((m) => (m.dir === 'twist' ? `[Event: ${m.twist?.title}]` : m.dir === 'game' ? `[${m.game?.line || 'A mini-game'}]` : m.dir ? '' : `${m.role === 'user' ? you : cast.find((p) => p.id === m.speaker)?.name || cast[0]?.name || 'Narrator'}: ${named(textOf(m), cast[0], you, persona).slice(0, 900)}`))
    .filter(Boolean)
    .join('\n\n');
}

export async function drawTwists({ chat, cast, persona, conn, opts, n = 3, signal }) {
  if (isDemo(conn)) return demoDraw(opts, n);
  const you = persona?.name?.trim() || 'the user';
  const brief = { you, characters: cast.map((p) => p.name), recent_story: recent(chat, cast, persona), previous_events: (chat.messages || []).filter((m) => m.dir === 'twist').slice(-4).map((m) => m.twist?.title) };
  const level = { calm: 'a small surprise, not a threat', tense: 'real pressure or a worrying turn, nothing certain to hurt anyone', deadly: 'a serious, life-threatening danger or confrontation' }[opts.danger] || 'real pressure';
  const kind = { any: 'any kind of event that suits the scene', danger: 'a dangerous encounter or threat', mystery: 'a mystery, a clue or something unexplained', people: 'a person arriving or a conflict between people', world: 'something in the world around them: weather, a place, an alarm, an accident' }[opts.kind] || 'any kind';
  const style = { grounded: 'realistic and grounded in the story so far', pulpy: 'bold, fast and a little theatrical', dark: 'dark and tense in tone' }[opts.style] || 'grounded';
  const stakes = (opts.stakes === 'real' ? 'Consequences may be real and lasting, but never decide what happens to anyone at the end of the event.' : `Nobody is permanently harmed by the event itself, including ${you} and the main characters; give them room to react and survive.`) + ` Aim any threat at the scene and at other people, never at ${you}: do not injure, capture or kill ${you}.`;
  const ask =
    `Write ${n} different sudden events that could interrupt this scene. Return {"twists":[{"title":"...","text":"...","danger":2}]}. ` +
    `Level: ${level}. Kind: ${kind}. Style: ${style}. ${stakes} ` +
    `title: 2 to 5 words. text: one or two sentences saying what suddenly happens, concrete and specific to this story, in plain words. Do not write anyone's dialogue, do not say what ${you} does or feels, and do not resolve the event. ` +
    `Make the ${n} events clearly different from each other and from previous_events. danger is 1 (calm), 2 (tense) or 3 (deadly).`;
  const text = await helperComplete(conn, 'twist', { system: 'You are the director of an interactive story. Reply with ONE JSON object and nothing else.', messages: [{ role: 'user', content: JSON.stringify(brief) + '\n\n' + ask }], stream: false, maxTokens: 900, signal });
  const out = extractJson(text);
  const list = (Array.isArray(out.twists) ? out.twists : [])
    .map((t) => ({ title: clean(t.title, 48), text: clean(t.text, 260), danger: Math.min(3, Math.max(1, +t.danger || LEVEL[opts.danger] || 2)), kind: opts.kind }))
    .filter((t) => t.title && t.text)
    .slice(0, n);
  return list.length ? list : demoDraw(opts, n);
}

// What the character is told when you accept one.
export function twistNote(t, you, opts) {
  const stakes = (opts.stakes === 'real' ? 'The consequences can be real and lasting.' : `Nobody is permanently harmed by this event itself; ${you} and the main characters can react and survive.`) + ` Never narrate harm, capture or death for ${you}; aim any threat at the scene and at other people.`;
  return `Sudden event: ${clean(t.title, 48)}. ${clean(t.text, 260)} Bring this into the scene naturally in your next reply: show it happening and let the characters react in their own way. Do not decide what ${you} does or says, and do not resolve it all at once. ${stakes}`;
}

// A "Station alert" arrives on its own: counted in replies since the last one.
export function autoDue(chat) {
  const o = optsOf(chat);
  if (!o.auto || chat.twistOffer) return false;
  const replies = chat.messages.filter((m) => m.role === 'assistant' && !m.dir && !m.error).length;
  if (replies < 4) return false;
  return replies - (chat.twistAt || 0) >= (EVERY[o.every] || 8) + (chat.twistJit || 0);
}
export function markTwist(chat) {
  chat.twistAt = chat.messages.filter((m) => m.role === 'assistant' && !m.dir && !m.error).length;
  chat.twistJit = Math.floor(Math.random() * 3);
}

const seg = (id, label, list, cur) =>
  `<div class="tw-seg" role="radiogroup" aria-label="${label}" data-seg="${id}">${list.map(([v, l]) => `<button type="button" class="press" role="radio" aria-checked="${cur === v}" data-v="${v}">${l}</button>`).join('')}</div>`;

// The deck: three face-down cards, tap to flip, Accept. cb: { chat, cast, persona, conn, save, onAccept }
export function openTwistSheet(cb) {
  const { chat } = cb;
  chat.twist = optsOf(chat);
  let cards = [];
  let pick = -1;
  let tries = 0;
  let ctl = null;
  const pips = (d) => `<span class="tw-pips" aria-label="Danger ${d} of 3">${[1, 2, 3].map((i) => `<i${i <= d ? ' class="on"' : ''}></i>`).join('')}</span>`;
  const html = `<h2 class="sheet-title">Pick a twist</h2>
    <p class="tw-sub" id="twSub" aria-live="polite">Tap a card to flip it.</p>
    ${seg('danger', 'Danger', DANGERS, chat.twist.danger)}
    ${seg('kind', 'Kind', KINDS, chat.twist.kind)}
    <div class="tw-cards" id="twCards" role="group" aria-label="Twist cards"></div>
    <button type="button" class="btn-primary press tw-go" id="twGo" disabled><span>Accept this twist</span></button>
    <div class="tw-btns"><button type="button" class="press" id="twAgain">Draw again</button><button type="button" class="press" id="twEdit" disabled>Edit first</button></div>
    <details class="ed-d tw-moreset"><summary><span class="ed-k">More settings</span><span class="ed-v">Stakes, style, surprises</span></summary><div class="ed-b">
      <div><p class="tw-l">Stakes</p>${seg('stakes', 'Stakes', STAKES, chat.twist.stakes)}<p class="tw-h">Safe: nobody is permanently hurt. Real: consequences can stick.</p></div>
      <div><p class="tw-l">Style</p>${seg('style', 'Style', STYLES, chat.twist.style)}</div>
      <div><label class="tw-sw"><span><b>Surprises on their own</b><small>A Station alert appears now and then. You can accept or dodge it.</small></span><button type="button" class="switch" role="switch" id="twAuto" aria-checked="${!!chat.twist.auto}" aria-label="Surprises on their own"><span class="knob"></span></button></label>
      <div id="twFreq"${chat.twist.auto ? '' : ' hidden'}><p class="tw-l">How often</p>${seg('every', 'How often', FREQ, chat.twist.every)}</div></div>
    </div></details>`;
  openSheet({
    label: 'Pick a twist',
    html,
    onMount(s, close) {
      const $ = (q) => s.querySelector(q);
      const paint = (loading) => {
        $('#twCards').innerHTML = loading
          ? [0, 1, 2].map(() => `<div class="tw-card back loading" aria-hidden="true"><span>…</span></div>`).join('')
          : cards
              .map((c, i) =>
                c.open
                  ? `<div class="tw-card up${i === pick ? ' on' : ''}" data-i="${i}" role="button" tabindex="0" aria-pressed="${i === pick}" aria-label="${esc(c.title)}. ${esc(c.text)}"><div><div class="tw-k">${esc((c.kind || 'any').toUpperCase())}</div><h5>${esc(c.title)}</h5><p class="tw-t">${esc(c.text)}</p></div>${pips(c.danger)}</div>`
                  : `<button type="button" class="tw-card back press" data-i="${i}" aria-label="Twist card ${i + 1}, face down. Tap to flip.">?</button>`
              )
              .join('');
        $('#twGo').disabled = loading || pick < 0;
        $('#twEdit').disabled = loading || pick < 0;
        $('#twAgain').disabled = !!loading;
      };
      const draw = async () => {
        ctl?.abort();
        const my = (ctl = new AbortController());
        pick = -1;
        paint(true);
        $('#twSub').textContent = 'Drawing…';
        try {
          cards = (await drawTwists({ chat, cast: cb.cast, persona: cb.persona, conn: cb.conn, opts: chat.twist, signal: my.signal })).map((c) => ({ ...c, open: false }));
          if (my.signal.aborted) return;
        } catch (e) {
          if (my.signal.aborted) return;
          cards = (await drawTwists({ chat, cast: cb.cast, persona: cb.persona, conn: null, opts: chat.twist })).map((c) => ({ ...c, open: false }));
          toast('Couldn’t reach the helper. Showing ready-made twists.');
        }
        pick = -1;
        $('#twSub').textContent = 'Tap a card to flip it.';
        paint(false);
      };
      const save = () => cb.save?.();
      let accepted = false;
      s.addEventListener('click', async (e) => {
        if (e.target.closest('[contenteditable]')) return;
        const sg = e.target.closest('[data-seg] button');
        if (sg) {
          const id = sg.parentElement.dataset.seg;
          chat.twist[id] = sg.dataset.v;
          sg.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b === sg)));
          save();
          if (id === 'danger' || id === 'kind') draw();
          return;
        }
        const cd = e.target.closest('.tw-card[data-i]');
        if (cd && !cd.classList.contains('loading')) {
          const i = +cd.dataset.i;
          cards[i].open = true;
          pick = i;
          paint(false);
          $('#twCards').querySelector(`[data-i="${i}"]`)?.focus();
          return;
        }
        if (e.target.closest('#twAgain')) return draw();
        if (e.target.closest('#twEdit')) {
          const t = $('#twCards .tw-card.on .tw-t');
          if (!t) return;
          t.contentEditable = 'plaintext-only';
          if (t.contentEditable !== 'plaintext-only') t.contentEditable = 'true';
          t.setAttribute('role', 'textbox');
          t.setAttribute('aria-label', 'Edit the twist text');
          t.focus();
          return;
        }
        if (e.target.closest('#twAuto')) {
          const sw = $('#twAuto');
          const v = sw.getAttribute('aria-checked') !== 'true';
          sw.setAttribute('aria-checked', String(v));
          chat.twist.auto = v;
          $('#twFreq').hidden = !v;
          if (v && !chat.twistAt) markTwist(chat);
          save();
          return;
        }
        if (e.target.closest('#twGo') && pick >= 0 && !accepted) {
          accepted = true;
          const card = $('#twCards .tw-card.on');
          const c = { ...cards[pick], text: clean(card?.querySelector('.tw-t')?.textContent, 260) || cards[pick].text };
          close();
          setTimeout(() => cb.onAccept(c), 60);
        }
      });
      s.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('tw-card') && e.target.getAttribute('role') === 'button' && !e.target.isContentEditable) {
          e.preventDefault();
          e.target.click();
        }
      });
      draw();
    },
    onClose() {
      ctl?.abort();
    },
  });
}

export const twistOfferHTML = (o) =>
  `<div class="tw-offer-in" role="group" aria-label="Station alert" aria-live="polite"><div class="tw-k">STATION ALERT</div><b>${esc(o.title)}</b><p>${esc(o.text)}</p><div class="tw-btns"><button type="button" class="press tw-p" data-tw="go">Let it happen</button><button type="button" class="press" data-tw="dodge">Dodge</button></div></div>`;
