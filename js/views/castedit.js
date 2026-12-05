// Edit › Cast: the people a card plays. One row each (tap to edit name, colour and what they're like),
// plus two ways to add someone: hold their name in the card's own text, or type it. Either way the
// connection reads the whole card and writes their looks, personality, way of talking and how they
// treat you. Everything stays on the clone being edited (d) until Save character.
import { S, connectionFor, LINE_COLORS, castOf } from '../store.js';
import { helperJson } from '../helper.js';
import { openCardPage, cardPageOf } from '../cardpage.js';
import { notAName } from '../castnames.js';
import { esc, uid } from '../util.js';
import { bullet, icon, openSheet, toast, autosize, field } from '../ui.js';

// What a person's "about" holds: labelled lines the connection writes, then free notes (an imported
// card's own paragraph stays here).
export const PARTS = [
  ['looks', 'Looks'],
  ['personality', 'Personality'],
  ['talk', 'How they talk'],
  ['you', 'With you'],
];
const LABEL_RE = /^(looks|personality|how (?:they|he|she) talks?|with you)\s*:\s*(.*)$/i;
const keyOfLabel = (l) => (/^looks/i.test(l) ? 'looks' : /^personality/i.test(l) ? 'personality' : /^how/i.test(l) ? 'talk' : 'you');
export function splitAbout(about) {
  const out = { looks: '', personality: '', talk: '', you: '', notes: '' };
  const rest = [];
  for (const line of String(about || '').split('\n')) {
    const m = LABEL_RE.exec(line.trim());
    if (m) out[keyOfLabel(m[1])] = m[2].trim();
    else rest.push(line);
  }
  out.notes = rest.join('\n').trim();
  return out;
}
export const joinAbout = (p) =>
  [PARTS.filter(([k]) => p[k]?.trim()).map(([k, l]) => `${l}: ${p[k].trim().replace(/\s*\n+\s*/g, ' ')}`).join('\n'), String(p.notes || '').trim()].filter(Boolean).join('\n\n').slice(0, 6000);

const firstLine = (m) => {
  const p = splitAbout(m.about);
  return (p.looks || p.personality || p.notes || '').replace(/\s+/g, ' ').trim();
};
const textOf = (html) => {
  const b = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html').body;
  b.querySelectorAll('br').forEach((x) => x.replaceWith('\n'));
  b.querySelectorAll('p,div,li,h1,h2,h3,h4,hr').forEach((x) => x.append('\n'));
  return b.textContent.replace(/\n{3,}/g, '\n\n').trim();
};
// Everything the card says, for the connection to read.
const cardText = (d) =>
  [
    ['Description', d.persona],
    ['Scenario', d.scenario],
    ['Creator’s page', textOf(d.cardPage)],
    ['First message', d.firstMessage],
    ...(d.greetings || []).slice(0, 3).map((g, i) => [`Other opening ${i + 1}`, g]),
  ]
    .filter(([, t]) => String(t || '').trim())
    .map(([k, t]) => `## ${k}\n${String(t).trim().slice(0, 9000)}`)
    .join('\n\n')
    .slice(0, 24000);
export const hasCardText = (d) => !!cardText(d).trim();

// Clean a held selection into a name: no quotes, asterisks, trailing punctuation or "'s".
export function cleanPick(s) {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s"“”'‘’*_(\[{<:;,.!?-]+|[\s"“”'‘’*_)\]}>:;,.!?-]+$/g, '')
    .replace(/['’]s$/i, '')
    .trim();
}
const nameOk = (n) => n.length >= 2 && n.length <= 40 && n.split(' ').length <= 4 && !/[\n{}<>]/.test(n);
const sameName = (a, b) => {
  const x = a.toLowerCase(), y = b.toLowerCase();
  return x === y || x.split(' ')[0] === y || y.split(' ')[0] === x;
};
const COLOR_NAMES = { '#2EAA67': 'Green', '#FB4DAA': 'Pink', '#FE6500': 'Orange', '#B8ACFE': 'Lilac', '#065BFE': 'Blue', '#12A5A5': 'Teal', '#5BC2F2': 'Sky', '#8A5530': 'Brown' };
// The card's own character, when its name reads as one ("Ika", not "The S-Rank Party Thinks You’re Useless").
const soloName = (d) => {
  const n = String(d.callAs || d.name || '').replace(/\s+/g, ' ').trim();
  return !d.narrator && nameOk(n) && n.split(' ').length <= 3 && !/^(the|a|an|my|your)\b/i.test(n) && !notAName(n) ? n : '';
};
const freeColor = (d) => {
  const used = new Set([d.line?.color, ...(d.cast || []).map((m) => m.color)]);
  const pool = LINE_COLORS.filter((c) => c !== '#ECECEC' && c !== d.line?.color);
  return pool.find((c) => !used.has(c)) || pool[(d.cast || []).length % pool.length];
};

// Ask the connection who this is, from the card alone.
async function readPerson(d, name, signal) {
  const conn = connectionFor(d);
  if (!conn) throw new Error('Add a connection first');
  const you = S.persona?.name?.trim() || 'the user';
  const res = await helperJson(conn, 'cast', {
    system: 'You read roleplay character cards and describe one person in them for the story’s narrator. Reply with ONE JSON object and nothing else. Every character is an adult.',
    messages: [
      {
        role: 'user',
        content:
          `${cardText(d)}\n\n---\n` +
          `Return {"name":"...","looks":"...","personality":"...","talk":"...","you":"..."} for "${name}". ` +
          `name: how the card writes their name (the fuller form if it gives one). looks: appearance, body, hair, eyes, clothes, under 45 words. ` +
          `personality: traits, behaviour, habits, what drives them, under 55 words. talk: how they speak, tone, words or phrases they use, under 30 words. ` +
          `you: how they treat and feel about {{user}} (${you}), under 30 words. ` +
          `Use only what the card says or clearly shows; "" for anything it doesn't cover. If the card never mentions them, return {"missing":true}.`,
      },
    ],
    stream: false,
    maxTokens: 700,
    temperature: 0.3,
    signal,
  });
  if (res?.missing) return null;
  const s = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  return { name: s(res?.name, 40), looks: s(res?.looks, 420), personality: s(res?.personality, 520), talk: s(res?.talk, 300), you: s(res?.you, 300) };
}

// The phone's Back closes a sheet opened here instead of leaving Edit (and the unsaved changes).
// A sheet that closes another way takes its history step back first; the next one waits for that.
let settled = Promise.resolve();
function withBack(close) {
  const tok = Math.random().toString(36).slice(2);
  let on = false;
  let done = false;
  const onPop = () => {
    if (history.state?.ce === tok) return;
    done = true;
    removeEventListener('popstate', onPop);
    close();
  };
  settled.then(() => {
    if (done) return;
    history.pushState({ ce: tok }, '', location.href);
    on = true;
    addEventListener('popstate', onPop);
  });
  return () => {
    if (done) return;
    done = true;
    removeEventListener('popstate', onPop);
    if (on && history.state?.ce === tok)
      settled = new Promise((res) => {
        const f = () => (removeEventListener('popstate', f), res());
        addEventListener('popstate', f);
        setTimeout(f, 700);
        history.back();
      });
  };
}

export function castSectionHTML(d) {
  return `<details class="ed-d" id="dCast"><summary><span class="ed-k">Cast</span><span class="ed-v" id="sCast"></span></summary><div class="ed-b"><div class="ce-rows" id="ceRows"></div>
    <div class="ce-adds">${hasCardText(d) ? `<button type="button" class="ce-add press" id="cePick">${icon('card', 18)}Pick from the card</button>` : ''}<button type="button" class="ce-add press" id="ceType">${icon('plus', 18)}Type a name</button></div>
    <p class="ce-hint" id="ceHint"></p></div></details>`;
}

export function bindCast(root, d, { onChange } = {}) {
  const $ = (s) => root.querySelector(s);
  const typed = new WeakMap(); // member → parts typed by hand in this visit (Read again leaves them)
  const reading = new Map(); // member → AbortController
  let sheet = null; // { m, paint } while a person's sheet is open
  // An older narrator whose people are only in its "Plays A, B" tagline: list them first.
  if (d.narrator && (d.cast || []).length < 2) castOf(d);
  const changed = () => {
    d.narrator = (d.cast || []).length >= 2;
    // A "Plays …" tagline follows the cast.
    if (/^Plays /.test(d.tagline || '') && d.cast.length >= 2) d.tagline = `Plays ${d.cast.map((m) => m.name).join(', ')}`.slice(0, 80);
    paintRows();
    sheet?.paint();
    onChange?.();
  };
  function paintRows() {
    const cast = d.cast || [];
    $('#sCast').textContent = cast.length ? `${cast.length} ${cast.length === 1 ? 'person' : 'people'}` : 'Just them';
    $('#ceRows').innerHTML = cast
      .map(
        (m, i) =>
          `<button type="button" class="ce-row press" data-i="${i}">${bullet(esc((m.name[0] || '?').toUpperCase()), m.color, null, 40)}<span class="nm">${esc(m.name)}<small>${reading.has(m) ? 'Reading the card…' : esc(firstLine(m)) || 'Uses the card’s description'}</small></span><span class="chev" aria-hidden="true">›</span></button>`
      )
      .join('');
    $('#ceHint').textContent = !cast.length
      ? soloName(d)
        ? `${soloName(d)} is the only character. Add someone else from the card and ${soloName(d)} stays in the cast too, each with their own colour, Bonds and Diary.`
        : 'Add the people this card plays to give each their own colour, Bonds and Diary.'
      : cast.length === 1
        ? 'Add one more person to make this card a cast.'
        : 'Tap someone to change their name, colour or what they’re like.';
  }
  paintRows();

  // Read (or read again) one person from the card.
  async function read(m) {
    if (reading.has(m)) return;
    if (!connectionFor(d)) return toast('Add a connection to have people written from the card.');
    const ctl = new AbortController();
    reading.set(m, ctl);
    changed();
    try {
      const r = await readPerson(d, m.name, ctl.signal);
      if (!(d.cast || []).includes(m)) return;
      if (!r) {
        toast(`The card doesn’t say anything about ${m.name}. Write them yourself.`);
        return;
      }
      const p = splitAbout(m.about);
      const mine = typed.get(m) || new Set();
      for (const [k] of PARTS) if (r[k] && !mine.has(k)) p[k] = r[k];
      m.about = joinAbout(p);
      // The card's fuller form of a held first name ("Isabella" → "Isabella Venweave").
      if (r.name && r.name.toLowerCase() !== m.name.toLowerCase() && r.name.toLowerCase().startsWith(m.name.toLowerCase() + ' ') && !notAName(r.name) && !d.cast.some((x) => x !== m && sameName(x.name, r.name))) m.name = r.name;
    } catch (e) {
      if (!ctl.signal.aborted) toast(`Couldn’t read the card: ${e.message || e}`, { kind: 'err' });
    } finally {
      reading.delete(m);
      changed();
    }
  }

  function add(name, { from = 'card' } = {}) {
    name = cleanPick(name);
    if (!nameOk(name)) return toast('Use just a name, up to four words.');
    if (notAName(name)) return toast(`“${name}” looks like part of the card, not a person.`);
    const dup = (d.cast || []).find((m) => sameName(m.name, name));
    if (dup) return personSheet(dup);
    d.cast = d.cast || [];
    // A one-character card that gains someone keeps its own character in the cast, first.
    if (!d.cast.length && soloName(d) && !sameName(soloName(d), name)) d.cast.push({ id: `${d.id}-${uid().slice(0, 6)}`, name: soloName(d), color: d.line?.color && d.line.color !== '#ECECEC' ? d.line.color : freeColor(d), about: '' });
    const m = { id: `${d.id}-${uid().slice(0, 6)}`, name, color: freeColor(d), about: '' };
    d.cast.push(m);
    changed();
    personSheet(m, { isNew: from });
    if (hasCardText(d)) read(m);
  }

  // One person: name, what they're like (four parts and notes), colour, read again, remove.
  function personSheet(m, { isNew } = {}) {
    const p = () => splitAbout(m.about);
    const cols = LINE_COLORS.filter((c) => c !== '#ECECEC' && c !== d.line?.color);
    let unBack = () => {};
    openSheet({
      label: m.name,
      html: `<h2 class="vh">${esc(m.name)}</h2><div class="ce-head"><span id="ceBul">${bullet(esc((m.name[0] || '?').toUpperCase()), m.color, null, 48)}</span><span class="ce-hn"><label class="vh" for="ceName">Name</label><input class="ce-name" id="ceName" value="${esc(m.name)}" maxlength="40" autocomplete="off" enterkeyhint="done"><small id="ceSub"></small></span></div>
        <p class="ce-live" id="ceLive" role="status" hidden><i></i><span></span></p>
        <div class="ce-facts" id="ceFacts">${[...PARTS, ['notes', 'Notes']].map(([k, l]) => `<div class="ce-fact"><label for="ce-${k}">${l}</label><textarea id="ce-${k}" data-k="${k}" rows="1" placeholder="${k === 'notes' ? 'Anything else' : 'Not written yet'}"></textarea></div>`).join('')}</div>
        <p class="ce-lab" id="ceColLab">Colour</p><div class="ce-sw" role="radiogroup" aria-labelledby="ceColLab">${cols.map((c) => `<button type="button" class="press" role="radio" data-c="${c}" style="--c:${c}" aria-label="${COLOR_NAMES[c] || c}${(d.cast || []).some((x) => x !== m && x.color === c) ? ', used by someone else' : ''}"></button>`).join('')}</div>
        <div class="ce-btns">${hasCardText(d) ? `<button type="button" class="ce-btn press" id="ceRead">${icon('refresh', 17)}<span>Read the card again</span></button>` : ''}<button type="button" class="ce-btn dz press" id="ceDel">${icon('trash', 17)}Remove</button></div>`,
      onMount(s, close) {
        const fits = [];
        const paint = () => {
          const busy = reading.has(m);
          const parts = p();
          s.querySelector('#ceBul').innerHTML = bullet(esc((m.name[0] || '?').toUpperCase()), m.color, null, 48);
          const nm = s.querySelector('#ceName');
          if (document.activeElement !== nm) nm.value = m.name;
          s.querySelector('#ceSub').textContent = busy ? (isNew ? 'New in the cast' : m.name) : !m.about ? (hasCardText(d) ? 'Uses the card’s description until written' : 'Write what they’re like') : 'Edit anything';
          const live = s.querySelector('#ceLive');
          live.hidden = !busy;
          live.querySelector('span').textContent = busy ? `Reading the card for ${m.name}…` : '';
          s.querySelector('#ceFacts').classList.toggle('wait', busy);
          s.querySelectorAll('#ceFacts textarea').forEach((t) => {
            if (document.activeElement !== t) t.value = parts[t.dataset.k] || '';
            t.disabled = busy;
            t.placeholder = busy ? '' : t.dataset.k === 'notes' ? 'Anything else' : 'Not written yet';
          });
          fits.forEach((f) => f());
          const sws = [...s.querySelectorAll('.ce-sw [data-c]')];
          const on = sws.find((b) => b.dataset.c === m.color) || sws[0];
          sws.forEach((b) => (b.setAttribute('aria-checked', b === on && b.dataset.c === m.color), (b.tabIndex = b === on ? 0 : -1)));
          s.querySelector('h2.vh').textContent = m.name;
          s.setAttribute('aria-label', m.name);
          const rb = s.querySelector('#ceRead');
          if (rb) rb.disabled = busy;
        };
        s.querySelectorAll('#ceFacts textarea').forEach((t) => {
          fits.push(autosize(t, 320));
          t.addEventListener('input', () => {
            const parts = p();
            parts[t.dataset.k] = t.value;
            m.about = joinAbout(parts);
            if (!typed.has(m)) typed.set(m, new Set());
            typed.get(m).add(t.dataset.k);
            paintRows();
            onChange?.();
          });
        });
        s.querySelector('#ceName').addEventListener('input', (e) => {
          const v = e.target.value.replace(/\s+/g, ' ').trimStart();
          if (!v.trim()) return;
          m.name = v.trim();
          s.querySelector('#ceBul').innerHTML = bullet(esc((m.name[0] || '?').toUpperCase()), m.color, null, 48);
          changed();
        });
        s.querySelector('#ceName').addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), e.target.blur()));
        s.querySelector('#ceName').addEventListener('blur', (e) => (e.target.value = m.name));
        s.querySelector('.ce-sw').addEventListener('click', (e) => {
          const b = e.target.closest('[data-c]');
          if (!b) return;
          m.color = b.dataset.c;
          changed();
        });
        s.querySelector('.ce-sw').addEventListener('keydown', (e) => {
          const bs = [...s.querySelectorAll('.ce-sw [data-c]')];
          const i = bs.indexOf(document.activeElement);
          if (i < 0 || !/^Arrow(Left|Right|Up|Down)$/.test(e.key)) return;
          e.preventDefault();
          const n = bs[(i + (/Right|Down/.test(e.key) ? 1 : -1) + bs.length) % bs.length];
          n.focus();
          n.click();
        });
        s.querySelector('#ceRead')?.addEventListener('click', () => read(m));
        s.querySelector('#ceDel').addEventListener('click', () => {
          const at = d.cast.indexOf(m);
          reading.get(m)?.abort();
          d.cast.splice(at, 1);
          close();
          changed();
          toast(`${m.name} removed from the cast`, { action: 'Undo', onAction: () => (d.cast.splice(at, 0, m), changed()) });
        });
        sheet = { m, paint };
        paint();
        unBack = withBack(close);
      },
      onClose() {
        if (sheet?.m === m) sheet = null;
        unBack();
      },
    });
  }

  function typeSheet() {
    let unBack = () => {};
    openSheet({
      label: 'Add someone',
      html: `<h2 class="sheet-title">Add someone</h2><p class="sheet-p">${hasCardText(d) ? 'Type their name as the card writes it. Your connection then reads the card and writes them.' : 'Type their name, then write what they’re like.'}</p>
        <form id="ceTypeF" class="stack" style="gap:14px">${field('ceNew', 'Name', '', { ph: 'Old Brann', attrs: 'maxlength="40" autocomplete="off" enterkeyhint="done" required' })}<button type="submit" class="btn-primary danger press"><span>Add to the cast</span>${icon('plus', 22)}</button></form>`,
      onMount(s, close) {
        const inp = s.querySelector('#ceNew');
        unBack = withBack(close);
        setTimeout(() => inp.focus(), 300);
        s.querySelector('#ceTypeF').addEventListener('submit', (e) => {
          e.preventDefault();
          const n = cleanPick(inp.value);
          if (!nameOk(n)) return toast('Use just a name, up to four words.');
          close();
          add(n, { from: 'typed' });
        });
      },
      onClose: () => unBack(),
    });
  }

  // The card's own text, with a bar at the bottom for the held name (Chrome's own Copy / Share bar
  // sits just above the selection, so ours stays out of its way).
  function pick(btn) {
    const own = cardPageOf(d);
    const made = cardPageOf({ ...d, cardPage: '', cast: [], tagline: '', blurb: '', creator: '', tags: [] });
    const page = [own && !own.made ? own.page : '', made?.page ? `${own && !own.made ? '<hr>' : ''}${made.page}` : ''].join('');
    openCardPage({
      name: d.name || 'This card',
      picture: null,
      page,
      back: btn,
      cast: d.cast || [],
      pick: {
        known: (n) => (d.cast || []).find((m) => sameName(m.name, n)),
        onPick: (n) => add(n),
        onOpen: (m) => personSheet(m),
      },
    });
  }

  $('#ceRows').addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    if (b) personSheet(d.cast[+b.dataset.i]);
  });
  $('#ceType').addEventListener('click', typeSheet);
  $('#cePick')?.addEventListener('click', (e) => pick(e.currentTarget));
  return {
    // Reads still running (Save waits for them); stop them all when leaving.
    busy: () => [...reading.keys()].map((m) => m.name),
    settle: () => new Promise((res) => { const t = setInterval(() => !reading.size && (clearInterval(t), res()), 150); }),
    stop: () => reading.forEach((c) => c.abort()),
    open: (id) => { const m = (d.cast || []).find((x) => x.id === id); if (m) { $('#dCast').open = true; personSheet(m); } } };
}
