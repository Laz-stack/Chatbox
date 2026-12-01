// Drift check (measure only): does a character's voice slowly change over a long chat?
// Everything runs on this phone; nothing is sent anywhere and nothing is saved.
// Each reply is compared with the character's own first replies. A reply is "off" when 3 or more
// signals are off; a character is flagged when 3 of the last 5 replies are off.
import { textOf } from './store.js';

const STOCK = /\b(i understand|of course|i('| a)m here (for|with) you|take (all )?the time you need|i('| a)m (really )?glad you|as an ai|i'd be happy to|i appreciate)\b/gi;
const STOP = new Set('that this with from have they them what your will would there their about just like when then than been were into over some more only also very much even still back here been does said says could should know think want because while after before again never always'.split(' '));
const words = (t) => (t.toLowerCase().match(/[a-z']{3,}/g) || []);
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};
const clean = (t) => t.replace(/\s+/g, ' ').trim();

function measure(text, userName) {
  const t = clean(text);
  const w = words(t);
  const act = (t.match(/\*[^*]+\*/g) || []).join('').length;
  const stock = (t.match(STOCK) || []).length;
  const forUser = userName ? new RegExp(`(^|[.!?*"]\\s*)\\*?${userName.replace(/[^\w ]/g, '')}\\s+(said|says|replied|smiled|nodded|laughed|whispered|asked|felt|took|turned)\\b`, 'i').test(t) : false;
  return { t, n: w.length, w: new Set(w), action: t.length ? act / t.length : 0, stock, forUser };
}

const grams = (t) => {
  const w = words(t);
  const out = new Set();
  for (let i = 0; i + 5 < w.length; i++) out.add(w.slice(i, i + 6).join(' '));
  return out;
};

// chat: a one-person chat. Returns null when it is too short to say anything.
export function checkChat(chat, userName) {
  const replies = (chat.messages || []).filter((m) => m.role === 'assistant' && !m.dir && !m.error && textOf(m).trim());
  if (replies.length < 12) return null;
  const ms = replies.map((m) => measure(textOf(m), userName));
  const base = ms.slice(0, 6);
  const baseLen = median(base.map((x) => x.n)) || 1;
  const baseAct = median(base.map((x) => x.action));
  const baseStock = median(base.map((x) => x.stock));
  // Signature words: used in at least 2 of the first 6 replies.
  const count = new Map();
  for (const b of base) for (const x of b.w) if (!STOP.has(x) && x.length >= 4) count.set(x, (count.get(x) || 0) + 1);
  const sig = new Set([...count].filter(([, c]) => c >= 2).map(([x]) => x));
  const gramSets = ms.map((x) => grams(x.t));
  const rows = ms.map((x, i) => {
    const why = [];
    if (i >= 6) {
      if (x.n < baseLen * 0.55) why.push('much shorter than usual');
      else if (x.n > baseLen * 2) why.push('much longer than usual');
      if (baseAct > 0.1 && x.action < baseAct * 0.4) why.push('far less action');
      if (x.stock > baseStock) why.push('stock phrases (“I understand”…)');
      if (sig.size >= 5 && x.n > 15 && [...x.w].filter((y) => sig.has(y)).length === 0) why.push('none of her usual words');
      if (x.forUser) why.push('speaks for you');
      const prev = new Set(gramSets.slice(Math.max(0, i - 5), i).flatMap((s) => [...s]));
      const mine = gramSets[i];
      if (mine.size && [...mine].filter((g) => prev.has(g)).length / mine.size > 0.3) why.push('repeats earlier replies');
    }
    return { i, off: why.length >= 3, why };
  });
  let flagged = null;
  for (let i = 10; i < rows.length; i++) {
    const win = rows.slice(i - 4, i + 1);
    if (win.filter((r) => r.off).length >= 3) {
      flagged = { at: i + 1, reasons: [...new Set(win.flatMap((r) => r.why))] };
      break;
    }
  }
  const offCount = rows.filter((r) => r.off).length;
  return {
    replies: replies.length,
    offCount,
    flagged,
    early: ms[0].t.slice(0, 160),
    late: flagged ? ms[flagged.at - 1].t.slice(0, 160) : ms.at(-1).t.slice(0, 160),
  };
}
