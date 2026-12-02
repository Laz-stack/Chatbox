// Adventure mode (per chat): the story's main quest (from the character card, moving forward step by
// step), side quests and the things you carry. Dice checks and suggested moves are separate switches,
// off unless turned on.
import { PROVIDERS } from './providers.js';
import { extractJson } from './blueprint.js';
import { helperComplete } from './helper.js';
import { textOf, named } from './store.js';
import { uid, esc } from './util.js';

export const advOn = (chat) => !!chat?.adv?.on;
export const diceOn = (chat) => advOn(chat) && !!chat.adv.dice;
export const movesOn = (chat) => advOn(chat) && !!chat.adv.moves;
// The main quest's current step (the last one reached).
export const mainStep = (chat) => chat?.main?.steps?.at(-1)?.text || '';
export const mainOpen = (chat) => !!chat?.main?.title && (chat.main.state || 'open') === 'open';
const str = (v) => (v == null ? '' : String(v).trim());
const norm = (s) => str(s).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ');

// ---------- dice ----------
export function roll() {
  const n = 1 + Math.floor(Math.random() * 20);
  const result = n === 20 ? 'crit' : n === 1 ? 'fumble' : n >= 15 ? 'success' : n >= 8 ? 'partial' : 'fail';
  return { n, result };
}
export const RESULT = { crit: 'Critical success', success: 'Success', partial: 'Partial success', fail: 'Failure', fumble: 'Critical failure' };
const HOW = {
  crit: 'it works better than hoped, with a bonus',
  success: 'it works',
  partial: 'it works, but at a cost or with a complication',
  fail: 'it doesn’t work, and the situation gets harder',
  fumble: 'it goes badly wrong in a memorable way',
};
// What the AI is told along with your line.
export const rollNote = (r) => (r ? `[Dice check: d20 = ${r.n}, ${RESULT[r.result].toLowerCase()}. Narrate the outcome of the attempt: ${HOW[r.result]}.]` : '');
// Older rolls, already narrated: just the fact.
export const rollShort = (r) => (r ? `(d20 ${r.n}, ${RESULT[r.result].toLowerCase()})` : '');

// ---------- suggested moves ----------
const isDemo = (conn) => !conn || PROVIDERS[conn.provider]?.format === 'demo';
function recent(chat, cast, persona, n = 8) {
  const you = persona?.name?.trim() || 'User';
  return chat.messages
    .slice(-n)
    .filter((m) => !m.dir && !m.error)
    .map((m) => `${m.role === 'user' ? you : cast.find((p) => p.id === m.speaker)?.name || cast[0]?.name || 'Narrator'}: ${named(textOf(m), cast[0], you, persona).slice(0, 1200)}`)
    .join('\n\n');
}
export async function suggestMoves({ chat, cast, persona, conn, signal }) {
  if (isDemo(conn)) return [{ text: 'Look around the room', risky: false }, { text: 'Ask what’s really going on', risky: false }, { text: 'Try the locked door', risky: true }];
  const you = persona?.name?.trim() || 'the user';
  const brief = {
    you,
    open_quests: (chat.quests || []).filter((q) => q.state === 'open').map((q) => q.title),
    carrying: (chat.items || []).map((i) => i.name),
    recent_story: recent(chat, cast, persona),
  };
  const ask =
    `Suggest three different things ${you} could do next. Return {"moves":[{"text":"...","risky":false}]}. ` +
    `Each text is 2 to 8 words, an action in plain words without a name in front (for example "Force the lock", "Ask Mirelle to stall them"). ` +
    `Make them meaningfully different: one cautious, one bold, one about the people. Mark risky true for at most one move whose outcome is uncertain.`;
  const text = await helperComplete(conn, 'moves', { system: 'You suggest moves for the player of an interactive story. Reply with ONE JSON object and nothing else.', messages: [{ role: 'user', content: JSON.stringify(brief) + '\n\n' + ask }], stream: false, maxTokens: 700, temperature: 0.8, signal });
  const out = extractJson(text);
  return (Array.isArray(out.moves) ? out.moves : [])
    .map((m) => ({ text: str(m.text).replace(/^["“*]+|["”*.]+$/g, '').slice(0, 70), risky: !!m.risky }))
    .filter((m) => m.text)
    .slice(0, 3);
}

// ---------- quests and items (from the background read) ----------
export function advBrief(chat) {
  const m = chat.main;
  return {
    main_quest_now: m?.title ? { title: m.title, goal: m.goal || '', state: m.state || 'open', current_step: mainStep(chat), next: m.next || '', steps_so_far: (m.steps || []).slice(-5).map((x) => x.text) } : 'none',
    side_quests_now: (chat.quests || []).filter((q) => q.state === 'open' || Date.now() - (q.at || 0) < 864e5).map((q) => `${q.title} (${q.state})`),
    carrying_now: (chat.items || []).map((i) => `${i.name}${i.qty > 1 ? ` ×${i.qty}` : ''}`),
  };
}
export const advAsk = (you) =>
  `\nAdventure: also return "main":{}, "quests":[] and "items":[].\n` +
  `main: the story's main quest (main_quest_now). Always return "next": the very next concrete thing ${you} has to do for it (4 to 10 words, for example "Finish the trial week without a mistake"). If this part moved it to a clearly new stage, also return "step": where it stands now (4 to 10 words). state "open", or "done"/"failed" only when the overarching goal itself was finally reached or lost. ` +
  `If main_quest_now is "none" (or its state is done or failed) and this part clearly sets one overarching goal for the whole story, return {"title":"a goal with a clear end, 3 to 7 words","goal":"what finishing it looks like, one line","step":"where it starts","next":"the first thing to do"}. Small events are never main-quest steps.\n` +
  `quests (side quests): only real quests, a goal with a clear objective that someone gave ${you} or that ${you} explicitly took on, which will take more than this one scene (for example "Find the missing shipment", "Learn who hired the thugs"). ` +
  `Never count chores, errands finished in a moment, small talk, feelings, moment-to-moment actions ("walk her home", "order a drink"), or steps of the main quest. ` +
  `Twists (lines marked (twist)) are sudden events. A twist that the story is still in the middle of, or that left ${you} something to deal with, IS a side quest while it lasts (twist true): title it as the goal it gives (for example \"Escape the collapsing mine\", \"Find who sent the assassin\"), and mark it done or failed once it's resolved. Only a twist fully resolved inside the same reply is not a quest. ` +
  `Usually there is no new side quest in a part. Return [{"title":"3 to 7 words","state":"open","note":"one short line on where it stands","twist":false}] for new side quests (twist true if it came from a twist), and for side_quests_now that were completed (done), failed, or clearly moved on (same title).\n` +
  `items: things ${you} gained (change 1 or more) or lost or used up (negative) in this part that could matter later (weapons, keys, money, letters, tools, keepsakes), not food eaten or clothes worn; name 1 to 3 words. Return [{"name":"...","change":1,"note":"..."}]. Leave lists empty when nothing changed.`;

// Apply; returns a list of changes (for the log row and for undo).
export function applyAdv(chat, res, msgId) {
  const changes = [];
  chat.quests ||= [];
  chat.items ||= [];
  // The main quest: set by the story when there is none, or moved one step on.
  const mq = res?.main && typeof res.main === 'object' ? res.main : null;
  if (mq) {
    const step = str(mq.step).slice(0, 90);
    const next = str(mq.next).slice(0, 90);
    if (str(mq.title) && !mainOpen(chat)) {
      // No main quest yet, or the last one is finished: the story sets a new one (a finished one moves to Done).
      const prevMain = chat.main?.title ? chat.main : null;
      if (prevMain) (chat.mainDone ||= []).push(prevMain);
      chat.main = { id: uid(), title: str(mq.title).slice(0, 70), goal: str(mq.goal).slice(0, 140), steps: step ? [{ text: step, at: Date.now(), msgId }] : [], next, state: 'open', from: 'story', at: Date.now() };
      changes.push({ kind: 'main', created: true, id: chat.main.id, title: chat.main.title, prevMain });
    } else if (mainOpen(chat)) {
      const m = chat.main;
      m.id ||= uid();
      const prev = { next: m.next || '', state: m.state || 'open' };
      const state = ['open', 'done', 'failed'].includes(mq.state) ? mq.state : 'open';
      const moved = step && norm(step) !== norm(mainStep(chat)) && !(m.steps || []).some((x) => norm(x.text) === norm(step));
      if (moved) {
        (m.steps ||= []).push({ text: step, at: Date.now(), msgId });
        if (m.steps.length > 30) m.steps = m.steps.slice(-30);
      }
      if (moved || state !== 'open') {
        m.next = state === 'open' ? next || (moved ? '' : m.next || '') : '';
        m.state = state;
        m.at = Date.now();
        changes.push({ kind: 'main', id: m.id, msgId, title: m.title, step: moved ? step : '', state, prev });
      } else if (next && norm(next) !== norm(m.next)) {
        // Only the next thing to do changed: kept quietly (no log row), but undoable.
        m.next = next;
        changes.push({ kind: 'main', id: m.id, msgId, title: m.title, step: '', state, prev, quiet: true });
      }
    }
  }
  const mainKey = norm(chat.main?.title);
  for (const q of Array.isArray(res?.quests) ? res.quests.slice(0, 4) : []) {
    const title = str(q.title).slice(0, 70);
    if (!title || (mainKey && norm(title) === mainKey)) continue;
    const state = ['open', 'done', 'failed'].includes(q.state) ? q.state : 'open';
    const cur = chat.quests.find((x) => norm(x.title) === norm(title));
    if (cur?.set) continue; // you edited it: the story doesn't overwrite it
    if (!cur) {
      if (state !== 'open') continue;
      const n = { id: uid(), title, state, note: str(q.note).slice(0, 140), at: Date.now(), msgId, ...(q.twist === true ? { twist: true } : {}) };
      chat.quests.push(n);
      changes.push({ kind: 'quest', id: n.id, title, state, created: true });
    } else if (cur.state !== state || (q.note && str(q.note) !== cur.note)) {
      changes.push({ kind: 'quest', id: cur.id, title: cur.title, state, prev: { state: cur.state, note: cur.note } });
      cur.state = state;
      if (q.note) cur.note = str(q.note).slice(0, 140);
      cur.at = Date.now();
    }
  }
  for (const it of Array.isArray(res?.items) ? res.items.slice(0, 6) : []) {
    const name = str(it.name).slice(0, 40);
    const change = Math.round(Number(it.change) || 0);
    if (!name || !change) continue;
    const cur = chat.items.find((x) => norm(x.name) === norm(name));
    if (cur?.set) continue;
    if (!cur) {
      if (change < 0) continue;
      const n = { id: uid(), name, qty: change, note: str(it.note).slice(0, 80), at: Date.now() };
      chat.items.push(n);
      changes.push({ kind: 'item', id: n.id, name, change, created: true });
    } else {
      const was = cur.qty;
      cur.qty = Math.max(0, cur.qty + change);
      if (it.note) cur.note = str(it.note).slice(0, 80);
      changes.push({ kind: 'item', id: cur.id, name: cur.name, change: cur.qty - was, prevQty: was });
      if (!cur.qty) chat.items = chat.items.filter((x) => x !== cur);
    }
  }
  return changes;
}
// Take back one reply's changes (regenerate / delete).
export function undoAdv(chat, changes) {
  for (const c of [...(changes || [])].reverse()) {
    if (c.kind === 'main') {
      if (chat.main?.id !== c.id) continue; // a different main quest now: leave it alone
      if (c.created) {
        if (chat.main.set) continue; // you edited it: keep it
        chat.main = c.prevMain || null;
        if (c.prevMain) chat.mainDone = (chat.mainDone || []).filter((x) => x !== c.prevMain && x.id !== c.prevMain.id);
        continue;
      }
      // Take back the step this reply added (even after your edits), and its next stop and state.
      if (c.step) chat.main.steps = (chat.main.steps || []).filter((x) => !(x.msgId === c.msgId && x.text === c.step));
      if (c.prev && !chat.main.set) {
        chat.main.next = c.prev.next;
        chat.main.state = c.prev.state;
      } else if (c.prev && c.state !== 'open') chat.main.state = c.prev.state;
      if ((chat.main.state || 'open') === 'open') chat.mainOffer = null;
      continue;
    }
    if (c.kind === 'quest') {
      const q = (chat.quests || []).find((x) => x.id === c.id);
      if (!q || q.set) continue;
      if (c.created) chat.quests = chat.quests.filter((x) => x !== q);
      else Object.assign(q, c.prev);
    } else {
      const it = (chat.items || []).find((x) => x.id === c.id);
      if (it?.set) continue;
      if (c.created) chat.items = (chat.items || []).filter((x) => x.id !== c.id);
      else if (it) it.qty = c.prevQty;
      else chat.items.push({ id: c.id, name: c.name, qty: c.prevQty, note: '' });
    }
  }
}
// One slim log row for a reply's changes.
export function advRowText(changes) {
  changes = (changes || []).filter((c) => !c.quiet);
  if (!changes.length) return '';
  if (changes.length > 1) return `${changes.length} changes · Quests and items`;
  const c = changes[0];
  if (c.kind === 'main') return c.created ? `Main quest · ${c.title}` : c.state === 'done' ? `Main quest done · ${c.title}` : c.state === 'failed' ? `Main quest failed · ${c.title}` : `Main quest · ${c.step}`;
  if (c.kind === 'quest') return `${c.created ? 'Quest added' : c.state === 'done' ? 'Quest done' : c.state === 'failed' ? 'Quest failed' : 'Quest updated'} · ${c.title}`;
  return `Item · ${c.name} ${c.change > 0 ? '+' : '−'}${Math.abs(c.change)}`;
}

// The prompt layer.
export function advLayer(chat, youName) {
  if (!advOn(chat)) return '';
  const open = (chat.quests || []).filter((q) => q.state === 'open').slice(-8);
  const items = (chat.items || []).slice(-8);
  const m = chat.main;
  return (
    `Adventure mode: treat this as an interactive story with real stakes and keep track of what ${youName} is trying to do.` +
    (diceOn(chat) ? ` When a line from ${youName} comes with a dice check in [brackets], narrate the outcome it gives; never ignore it.` : '') +
    (m?.title ? `\nMain quest: ${m.title}${m.goal ? ` (goal: ${m.goal})` : ''}${mainOpen(chat) ? `${mainStep(chat) ? `. Where it stands: ${mainStep(chat)}` : ''}${m.next ? `. Next: ${m.next}` : ''}.` : m.state === 'done' ? ' (done).' : ' (failed).'}` : '') +
    (open.length ? `\nSide quests: ${open.map((q) => q.title + (q.note ? ` (${q.note})` : '')).join('; ')}.` : '') +
    (items.length ? `\n${youName} carries: ${items.map((i) => i.name + (i.qty > 1 ? ` ×${i.qty}` : '') + (i.note ? ` (${i.note})` : '')).join(', ')}. Only these; ${youName} can't use things they don't have.` : '')
  );
}

// ---------- the main quest from the character card ----------
// Reads the card (scenario, description, opening) for one overarching goal. Returns
// { title, step, why } or null when the card sets none.
export async function readMainQuest({ cardText, you, conn, signal }) {
  if (isDemo(conn)) return null;
  const text = await helperComplete(conn, 'mainquest', {
    system: 'You read roleplay character cards. Reply with ONE JSON object and nothing else.',
    messages: [{ role: 'user', content: `The card (${you} is the user's character):\n${String(cardText).slice(0, 6000)}\n\nDoes this card set up one overarching goal for ${you}'s story, a main quest that would take many scenes (for example "Join the legendary hero party", "Find the lost heir", "Survive the academy's first year")? Ignore one-off situations and the character's own personality. Return {"has":true,"title":"a goal with a clear end, 3 to 7 words","goal":"what finishing it looks like, one line","step":"where the story starts, 4 to 10 words","next":"the first concrete thing to do, 4 to 10 words","why":"the words from the card that set it, under 25 words"} or {"has":false}.` }],
    stream: false,
    maxTokens: 400,
    temperature: 0.3,
    signal,
  });
  const o = extractJson(text);
  if (!o?.has || !str(o.title)) return null;
  return { title: str(o.title).slice(0, 70), goal: str(o.goal).slice(0, 140), step: str(o.step).slice(0, 90), next: str(o.next).slice(0, 90), why: str(o.why).slice(0, 200) };
}

// ---------- catching up with a story already under way ----------
// Reads the card AND the story so far (memory, stations, chapters, twists, recent messages) to say
// where the main quest really stands now, plus side quests (lasting twists included) and items.
// Returns { main: {title, steps[], next, state} | null, side: [{title, note, state, twist}], items: [{name, qty, note}] }.
export async function catchUp({ chat, cardText, cast, persona, conn, signal }) {
  const you = persona?.name?.trim() || 'the user';
  if (isDemo(conn))
    return { main: { title: 'Get to know each other', goal: 'Become real friends', steps: ['First meeting', 'Talking over coffee'], next: 'Meet again tomorrow', state: 'open', why: 'Demo catch-up.' }, side: [], items: [] };
  const msgs = (chat.messages || []).filter((m) => !m.error);
  const lines = [];
  for (const m of msgs.slice(-40)) {
    if (m.dir === 'twist' && m.twist?.title) lines.push(`(twist) ${m.twist.title}: ${str(m.twist.text).slice(0, 300)}`);
    else if (!m.dir) lines.push(`${m.role === 'user' ? you : cast.find((p) => p.id === m.speaker)?.name || cast[0]?.name || 'Narrator'}: ${named(textOf(m), cast[0], you, persona).replace(/\s+/g, ' ').slice(0, 600)}`);
  }
  const brief = {
    user: you,
    card: String(cardText || '').slice(0, 4000),
    story_so_far: str(chat.summary?.text).slice(0, 4000),
    turning_points: (chat.route || []).slice(-20).map((x) => `${x.title}${x.line ? ': ' + x.line : ''}`),
    chapters: (chat.chapters || []).map((c) => c.title),
    remembered: (chat.facts || []).slice(-20).map((f) => f.text),
    twists_so_far: msgs.filter((m) => m.dir === 'twist' && m.twist?.title).slice(-10).map((m) => `${m.twist.title}: ${str(m.twist.text).slice(0, 200)}`),
    main_quest_now: chat.main?.title ? { title: chat.main.title, steps: (chat.main.steps || []).map((x) => x.text), state: chat.main.state || 'open' } : 'none',
    side_quests_now: (chat.quests || []).map((q) => `${q.title} (${q.state})`),
    carrying_now: (chat.items || []).map((i) => i.name),
    recent_messages: lines.join('\n\n').slice(-14000),
  };
  const ask =
    `This story is already under way. Work out where its quests stand NOW, from the story, not from where the card begins.\n` +
    `main: the overarching goal for ${you}'s story, as a goal with a clear end (not an ongoing state: "Become a full member of the party", not "Serve as a member"). Start from the card's goal, then check the story: if that goal has already been reached (for example the card says ${you} interviews to join a party and the story shows ${you} already joined), the main quest is the bigger goal the story is pursuing now, with the reached goal as its first step. ` +
    `goal: what finishing it looks like, one line. steps: the milestones already reached, oldest first, 2 to 8 of them, each 4 to 10 words (only real milestones). The last one is where it stands now. next: always, the very next concrete thing ${you} has to do for it (4 to 10 words). state: "open", or "done"/"failed" only if the whole story's goal is finished.\n` +
    `side: real side quests still going or finished in the story: goals given to ${you} or taken on that outlast a scene. Twists (lines marked (twist)) are sudden events. A twist that the story is still in the middle of, or that left ${you} something to deal with, IS a side quest while it lasts (twist true): title it as the goal it gives (for example \"Escape the collapsing mine\", \"Find who sent the assassin\"), and mark it done or failed once it's resolved. Only a twist fully resolved inside the same reply is not a quest. Leave out anything already in side_quests_now. Never chores or moment-to-moment actions.\n` +
    `items: things ${you} has now that could matter later, not already in carrying_now.\n` +
    `Return {"main":{"title":"3 to 7 words","goal":"...","steps":["..."],"next":"...","state":"open","why":"under 20 words: what in the story shows where it stands"},"side":[{"title":"3 to 7 words","note":"one short line","state":"open","twist":false}],"items":[{"name":"1 to 3 words","qty":1,"note":""}]}. Use {"main":null} if there is no overarching goal.`;
  const text = await helperComplete(conn, 'catchup', { system: 'You keep continuity notes for an ongoing roleplay story. Reply with ONE JSON object and nothing else. Every character is an adult.', messages: [{ role: 'user', content: JSON.stringify(brief) + '\n\n' + ask }], stream: false, maxTokens: 1400, temperature: 0.3, signal });
  const o = extractJson(text) || {};
  const mm = o.main && str(o.main.title) ? o.main : null;
  return {
    main: mm ? { title: str(mm.title).slice(0, 70), goal: str(mm.goal).slice(0, 140), steps: (Array.isArray(mm.steps) ? mm.steps : []).map((x) => str(x).slice(0, 90)).filter(Boolean).slice(0, 12), next: str(mm.next).slice(0, 90), state: ['open', 'done', 'failed'].includes(mm.state) ? mm.state : 'open', why: str(mm.why).slice(0, 160) } : null,
    side: (Array.isArray(o.side) ? o.side : []).map((q) => ({ title: str(q.title).slice(0, 70), note: str(q.note).slice(0, 140), state: ['open', 'done', 'failed'].includes(q.state) ? q.state : 'open', twist: q.twist === true })).filter((q) => q.title && !(chat.quests || []).some((x) => norm(x.title) === norm(q.title))).slice(0, 8),
    items: (Array.isArray(o.items) ? o.items : []).map((it) => ({ name: str(it.name).slice(0, 40), qty: Math.max(1, Math.round(Number(it.qty) || 1)), note: str(it.note).slice(0, 80) })).filter((it) => it.name && !(chat.items || []).some((x) => norm(x.name) === norm(it.name))).slice(0, 10),
  };
}

// ---------- the next main quest, once one is finished ----------
// Suggests what the story's next overarching goal is, from the finished quest, the card and where
// the story is now. Returns { title, goal, step, next, why } or null.
export async function nextMainQuest({ chat, cardText, cast, persona, conn, signal }) {
  const you = persona?.name?.trim() || 'the user';
  const done = chat.main;
  if (isDemo(conn)) return { title: 'Make a name in the city', goal: 'Become known as someone people trust', step: 'A fresh start after the last quest', next: 'Find work worth doing', why: 'Demo suggestion.' };
  const recent = (chat.messages || []).filter((m) => !m.error).slice(-20).map((m) => (m.dir === 'twist' && m.twist?.title ? `(twist) ${m.twist.title}` : m.dir ? '' : `${m.role === 'user' ? you : cast.find((p) => p.id === m.speaker)?.name || cast[0]?.name || 'Narrator'}: ${named(textOf(m), cast[0], you, persona).replace(/\s+/g, ' ').slice(0, 500)}`)).filter(Boolean).join('\n\n');
  const brief = {
    user: you,
    finished_main_quest: done?.title ? { title: done.title, goal: done.goal || '', how_it_ended: done.state, steps: (done.steps || []).map((x) => x.text) } : 'none',
    earlier_main_quests: (chat.mainDone || []).map((x) => x.title),
    card: String(cardText || '').slice(0, 3000),
    story_so_far: str(chat.summary?.text).slice(0, 3000),
    open_side_quests: (chat.quests || []).filter((q) => q.state === 'open').map((q) => q.title),
    recent_messages: recent.slice(-9000),
  };
  const ask =
    `The main quest above just ended. Suggest the next main quest for ${you}'s story: the next overarching goal the story is heading toward (from what's set up in the story, the card's world, open threads), one that takes many scenes and has a clear end. Not a repeat of an earlier one, not a small errand. ` +
    `Return {"title":"a goal with a clear end, 3 to 7 words","goal":"what finishing it looks like, one line","step":"where it starts now, 4 to 10 words","next":"the first concrete thing to do, 4 to 10 words","why":"under 20 words: what in the story points to it"}, or {"title":""} if the story gives nothing to build on.`;
  const text = await helperComplete(conn, 'mainquest', { system: 'You keep continuity notes for an ongoing roleplay story. Reply with ONE JSON object and nothing else. Every character is an adult.', messages: [{ role: 'user', content: JSON.stringify(brief) + '\n\n' + ask }], stream: false, maxTokens: 500, temperature: 0.5, signal });
  const o = extractJson(text) || {};
  if (!str(o.title)) return null;
  return { title: str(o.title).slice(0, 70), goal: str(o.goal).slice(0, 140), step: str(o.step).slice(0, 90), next: str(o.next).slice(0, 90), why: str(o.why).slice(0, 160) };
}
// Keep the suggestion: the finished main quest moves to Done, the suggestion becomes the main quest.
export function takeMainOffer(chat, edit = null) {
  const o = { ...(chat.mainOffer || {}), ...(edit || {}) };
  if (!str(o.title)) return;
  if (chat.main?.title) (chat.mainDone ||= []).push(chat.main);
  chat.main = { id: uid(), title: o.title, goal: o.goal || '', steps: o.step ? [{ text: o.step, at: Date.now() }] : [], next: o.next || '', state: 'open', from: 'story', at: Date.now() };
  chat.mainOffer = null;
}

// ---------- the quest line (drawer card and Quests page) ----------
const hexRgb = (h) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim());
  return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null;
};
const lum = ([r, g, b]) => [r, g, b].map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
// The character's line colour, nudged toward ink or cream until it stands out (3:1) on the ground.
export function readable(color, ground) {
  const g = hexRgb(ground);
  let c = hexRgb(color);
  if (!g || !c) return null;
  const to = lum(g) > 0.4 ? [10, 10, 10] : [236, 236, 236];
  for (let k = 0; k < 10 && ratio(c, g) < 3; k++) c = c.map((v, i) => Math.round(v + (to[i] - v) * 0.2));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}
// The main quest as a route line: only the header shows until it's opened (steps passed, the one
// you're at, the next stop if known). color: the character's own line colour. short: the drawer
// card shows only the last two stops passed.
export function questLineHTML(chat, { color, open = false, cls = '', extra = '', ground = '#1E1E1E', short = false } = {}) {
  const m = chat.main;
  if (!m?.title) return '';
  const ink = lum(hexRgb(ground) || [30, 30, 30]) > 0.4 ? '#0A0A0A' : '#ECECEC';
  const col = (color && readable(color, ground)) || ink;
  const all = m.steps || [];
  const n = all.length;
  const st = m.state || 'open';
  const shown = short && n > 3 ? all.slice(-3) : all;
  const hidden = n - shown.length;
  const sub = st === 'done' ? 'Done' : st === 'failed' ? 'Failed' : n ? `Step ${n}` : 'Just started';
  const rows =
    (hidden ? `<li class="ql-more">${hidden} earlier stop${hidden === 1 ? '' : 's'}</li>` : '') +
    shown.map((x, i) => (i === shown.length - 1 && st === 'open' ? `<li class="ql-st now" aria-current="step"><span class="vh">Now: </span>${esc(x.text)}</li>` : `<li class="ql-st past"><span class="vh">Passed: </span>${esc(x.text)}</li>`)).join('') +
    (st === 'open' && m.next ? `<li class="ql-st next"><span class="ql-nl">Next</span> ${esc(m.next)}</li>` : '') +
    (!n ? `<li class="ql-st next">The story hasn’t moved it on yet</li>` : '');
  return `<details class="ql ${cls}"${open ? ' open' : ''} style="--ql:${esc(col)}"><summary><span class="ql-h"><b>${esc(m.title)}</b><small>${sub}</small></span><i class="ql-chev" aria-hidden="true"></i></summary>${m.goal ? `<p class="ql-goal"><b>Goal</b> ${esc(m.goal)}</p>` : ''}<ol class="ql-line" aria-label="Progress">${rows}</ol>${extra}</details>`;
}
