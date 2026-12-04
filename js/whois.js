// Who's who: tap a name in a reply (a person, a place, a spell, an item…) for a short card saying
// who or what it is and what last happened with it.
// Where the notes come from:
// - the cast (the card's people), the lorebook, Adventure items and World map places, as they are;
// - the background reader (Track the story), which also lists the named things in each part it reads;
// - a short helper call when a card is opened and nothing is known yet (or it's out of date).
// Notes live on the chat (chat.whois); nothing here goes into the prompt.
import { helperJson } from './helper.js';
import { textOf, named } from './store.js';

export const KIND = { person: 'Person', place: 'Place', spell: 'Spell or power', item: 'Item', creature: 'Creature', group: 'Group', event: 'Event', thing: 'Thing' };
export const KIND_ICON = { person: 'user', place: 'mappin', spell: 'spark', item: 'box', creature: 'flag', group: 'layers', event: 'clock', thing: 'card' };
const str = (v) => (v == null ? '' : String(v).trim());
export const keyOf = (name) => str(name).toLowerCase().replace(/\s+/g, ' ');
const COMMON = new Set(['the', 'a', 'an', 'my', 'your', 'our', 'his', 'her', 'their', 'this', 'that', 'you', 'i', 'we', 'it', 'he', 'she', 'they', 'me', 'him', 'them', 'magic', 'mana', 'love', 'home', 'house', 'room', 'door', 'sword', 'money', 'coin', 'gold', 'school', 'city', 'town', 'village', 'forest', 'castle']);
const store = (chat) => (chat.whois ||= { t: {}, hide: [] });
export const hidden = (chat, key) => (chat.whois?.hide || []).includes(key);

// For the background reader: ask for the named things in this part, and what each cast member last did.
export const whoisAsk = (you) =>
  `\nAlso return "names":[{"name":"...","kind":"...","note":"...","last":"..."}]: named things in this part a reader might want explained: people outside the cast, places, spells and powers, items, creatures, groups, events. ` +
  `Write each name exactly as it appears in the story. At most 6, only ones that matter to the story; skip ${you}, the cast, and everyday words (a door, a sword, the city) unless they have a name. ` +
  `kind: one of ${Object.keys(KIND).join(', ')}. note: what it is, under 20 words, from the story and the card only. last: what happened with it in this part, under 14 words. ` +
  `And "cast_now":{"Name":"what they last did in this part, under 14 words"} for each cast member who appears in it.`;

export function applyWhois(chat, res, cast, lastId) {
  const w = store(chat);
  let n = 0;
  for (const r of Array.isArray(res?.names) ? res.names.slice(0, 8) : []) {
    const name = str(r?.name).replace(/^["“'*]+|["”'*.,!?]+$/g, '').slice(0, 48);
    const key = keyOf(name);
    if (name.length < 3 || name.split(/\s+/).length > 5 || COMMON.has(key) || cast.some((p) => keyOf(p.name) === key || keyOf(p.name).split(' ')[0] === key)) continue;
    const prev = w.t[key];
    if (prev?.edited) continue;
    const kind = KIND[r.kind] ? r.kind : prev?.kind || 'thing';
    const note = str(r.note).slice(0, 220) || prev?.note || '';
    const last = str(r.last).slice(0, 160);
    w.t[key] = { ...(prev || {}), name: prev?.name || name, kind, note, ...(last ? { last, msgId: lastId, at: Date.now() } : {}), src: prev?.src || 'read' };
    n++;
  }
  const now = res?.cast_now && typeof res.cast_now === 'object' ? res.cast_now : {};
  for (const [who, did] of Object.entries(now)) {
    const p = cast.find((x) => keyOf(x.name) === keyOf(who)) || cast.find((x) => keyOf(x.name).split(' ')[0] === keyOf(who).split(' ')[0]);
    const last = str(did).slice(0, 160);
    if (!p || !last) continue;
    const k = 'c:' + p.id;
    w.t[k] = { ...(w.t[k] || {}), name: p.name, kind: 'person', last, msgId: lastId, at: Date.now() };
    n++;
  }
  // Keep the newest 240.
  const keys = Object.keys(w.t);
  if (keys.length > 240) keys.sort((a, b) => (w.t[a].at || 0) - (w.t[b].at || 0)).slice(0, keys.length - 240).forEach((k) => delete w.t[k]);
  return n;
}

// Everything in this chat that can be tapped, apart from cast names already wearing their colour.
// Each: { key, name, kind, src }.
export function termsOf(chat, { cast = [], lore = [], castToo = false } = {}) {
  const out = new Map();
  const add = (name, kind, src, key = keyOf(name)) => {
    name = str(name);
    if (name.length < 3 || COMMON.has(key) || out.has(key) || hidden(chat, key)) return;
    out.set(key, { key, name, kind, src });
  };
  if (castToo) for (const p of cast) add(p.name.split(/\s+/)[0], 'person', 'cast', 'c:' + p.id);
  const castKeys = new Set(cast.flatMap((p) => [keyOf(p.name), keyOf(p.name).split(' ')[0]]));
  for (const [k, t] of Object.entries(chat.whois?.t || {})) if (!k.startsWith('c:') && !castKeys.has(k)) add(t.name, t.kind, 'note', k);
  for (const i of chat.items || []) if (!castKeys.has(keyOf(i.name))) add(i.name, 'item', 'item');
  for (const p of chat.map?.places || []) if (!castKeys.has(keyOf(p.name))) add(p.name, 'place', 'map');
  // Lorebook: an entry's title, and its keywords written with a capital (names, not everyday words).
  for (const e of lore) {
    for (const k of [e.title, ...(e.keys || [])]) {
      const s = str(k);
      if (s && /^\p{Lu}/u.test(s) && s.split(/\s+/).length <= 4 && !castKeys.has(keyOf(s))) add(s, 'thing', 'lore:' + e.id);
    }
  }
  return [...out.values()];
}

// Wrap the first mention of each term in every paragraph of formatted HTML (names already in a
// coloured .who are left alone).
export function markTerms(html, terms) {
  if (!terms.length) return html;
  const byName = new Map(terms.map((t) => [t.name.toLowerCase(), t]));
  const alts = [...byName.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'));
  let re;
  try {
    re = new RegExp(`(?<![\\p{L}\\p{N}])(${alts.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  } catch {
    return html;
  }
  let seen = new Set();
  let inside = 0; // inside a .who or a link
  return html
    .split(/(<[^>]+>)/)
    .map((part) => {
      if (part.startsWith('<')) {
        if (/^<p\b|class="pg"|class="choice/.test(part)) seen = new Set();
        if (inside) {
          if (/^<span\b|^<a\b/.test(part)) inside++;
          else if (/^<\/span>|^<\/a>/.test(part)) inside--;
        } else if (/^<span class="who"|^<a\b/.test(part)) inside = 1;
        return part;
      }
      if (inside) return part;
      return part.replace(re, (w) => {
        const t = byName.get(w.toLowerCase().replace(/\s+/g, ' '));
        if (!t || seen.has(t.key)) return w;
        // A name written with a capital ("Will", "Rose") isn't the everyday word ("will", "rose").
        if (/^\p{Lu}/u.test(t.name) && /^\p{Ll}/u.test(w)) return w;
        seen.add(t.key);
        return `<span class="term" role="button" tabindex="0" data-term="${t.key.replace(/"/g, '&quot;')}" data-kind="${t.kind}">${w}</span>`;
      });
    })
    .join('');
}

// Ask the helper who or what this is, and what last happened with it.
export async function askWhois({ conn, chat, name, kind, known = '', card = '', lore = '', cast = [], you = 'the user', persona, signal }) {
  const recent = chat.messages
    .filter((m) => !m.dir || m.dir === 'twist')
    .slice(-16)
    .map((m) => {
      const t = m.dir === 'twist' ? `(twist) ${m.twist?.title || ''}: ${m.twist?.text || ''}` : named(textOf(m), cast.find((p) => p.id === m.speaker) || cast[0], you, persona);
      return `${m.role === 'user' ? you : 'Story'}: ${str(t).slice(0, 700)}`;
    })
    .join('\n\n');
  const brief = { name, kind_guess: kind || '', known_note: known, card: str(card).slice(0, 2400), lorebook: str(lore).slice(0, 1200), story_so_far: str(chat.summary?.text).slice(0, 1600), recent_story: recent };
  const ask =
    `Return {"kind":"...","note":"...","last":"..."} about "${name}". kind: one of ${Object.keys(KIND).join(', ')}. ` +
    `note: who or what it is, one or two sentences under 32 words, from the card, lorebook and story only; don't invent. ` +
    `last: what last happened with it in recent_story (or the story so far), one sentence under 18 words, in past tense; "" if it hasn't come up yet.`;
  const res = await helperJson(conn, 'whois', {
    system: 'You explain the names in an ongoing roleplay story to its reader. Reply with ONE JSON object and nothing else. Every character is an adult.',
    messages: [{ role: 'user', content: JSON.stringify(brief) + '\n\n' + ask }],
    stream: false,
    maxTokens: 400,
    temperature: 0.3,
    signal,
  });
  return { kind: KIND[res?.kind] ? res.kind : kind || 'thing', note: str(res?.note).slice(0, 260), last: str(res?.last).slice(0, 180) };
}

export function saveNote(chat, key, name, d, lastId) {
  const w = store(chat);
  w.t[key] = { ...(w.t[key] || {}), name, kind: d.kind, ...(d.note ? { note: d.note } : {}), ...(d.last ? { last: d.last, msgId: lastId } : {}), at: Date.now(), asked: chat.messages.length, src: w.t[key]?.src || 'ask' };
  return w.t[key];
}
export function hideTerm(chat, key) {
  const w = store(chat);
  if (!w.hide.includes(key)) w.hide.push(key);
}
