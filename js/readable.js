// Owner pick (reading 3A): long paragraphs are broken up on screen only. Narration splits every two or
// three sentences, and a spoken line that stands as its own sentence starts its own piece; a short
// action right before a line stays with it. Only paragraphs over LONG words are touched, and the text
// the model sees never changes.
const LONG = 90;
const SHORT_ACTION = 14; // words: an action this short stays with the line after it
export const words = (s) => (String(s).replace(/[—–]/g, ' ').match(/\S+/g) || []).length;

// Sentences inside a run of narration (keeps closing quotes/brackets with their sentence).
const sentences = (s) => String(s).match(/[^.!?…]+(?:[.!?…]+["”’)\]]*|$)\s*/g)?.map((x) => x.trim()).filter(Boolean) || [s];

// Narration in chunks of about two or three sentences (at most ~55 words).
function chunks(text) {
  const out = [];
  let cur = [];
  let n = 0;
  for (const s of sentences(text)) {
    const w = words(s);
    if (cur.length && (cur.length >= 3 || n + w > 55)) out.push(cur.join(' ')), (cur = []), (n = 0);
    cur.push(s);
    n += w;
  }
  if (cur.length) out.push(cur.join(' '));
  return out;
}

// One paragraph's runs: italic *actions*, quotes ("…", with a "Name:" in front if there is one),
// and plain text.
function runs(p) {
  const re = /(\*[^*\n]+\*)|((?:[A-Z][\p{L}'’ .-]{0,28}:\s*)?["“][^"”\n]*["”])|([^*"“]+)/gu;
  const out = [];
  let m;
  while ((m = re.exec(p))) {
    if (m[1]) out.push({ kind: 'act', text: m[1].slice(1, -1).trim() });
    else if (m[2]) out.push({ kind: 'say', text: m[2].trim() });
    else if (m[3].trim()) out.push({ kind: 'plain', text: m[3].trim() });
  }
  // "Ika:" read as plain text before its quote: it's the speaker, part of the line.
  for (let i = out.length - 2; i >= 0; i--)
    if (out[i].kind === 'plain' && out[i + 1].kind === 'say' && /^[A-Z][\p{L}'’ .-]{0,28}:$/u.test(out[i].text)) out.splice(i, 2, { kind: 'say', text: `${out[i].text} ${out[i + 1].text}` });
  return out;
}
const endsSentence = (t) => /[.!?…—–-]["”’)\]*]*$/.test(t.trim());

// One paragraph → pieces [{ text, say }] (markdown kept), or null to leave it as written.
function splitPara(para) {
  if (words(para) <= LONG) return null;
  // Line breaks inside (a letter, a poem), lists, headings, code: leave them alone.
  if (/\n/.test(para.trim()) || /^\s*(```|>|[-*] |#)/.test(para) || (para.match(/(^|\s)\d+[.)]\s/g) || []).length >= 2) return null;
  const rs = runs(para);
  // A quote only stands on its own when it's a sentence by itself: what comes before it ends a
  // sentence (or nothing does) and what follows doesn't carry on in lowercase ("…," he said).
  const lifted = rs.map((r, i) => r.kind === 'say' && (i === 0 || endsSentence(rs[i - 1].text)) && !(rs[i + 1] && /^[a-z,;]/.test(rs[i + 1].text)));
  const groups = [];
  rs.forEach((r, i) => {
    const text = r.kind === 'act' ? `*${r.text}*` : r.text;
    const last = groups[groups.length - 1];
    if (lifted[i]) {
      // A short action right before the line stays with it ("*She stopped.* Ika: "Hey."").
      if (last && !last.say && words(last.text) <= SHORT_ACTION) (last.text += ' ' + text), (last.say = true);
      else groups.push({ text, say: true });
      return;
    }
    // A quote inside a sentence, or text carrying on a sentence, stays with what came before it.
    const carries = last && !last.say && (r.kind === 'say' || !endsSentence(rs[i - 1].text) || (rs[i - 1].kind === 'say' && !lifted[i - 1]));
    if (carries) last.text += ' ' + text;
    else groups.push({ text, say: false });
  });
  // Long narration groups split into two or three sentences each (inside the same *italics*).
  const out = [];
  for (const g of groups) {
    if (g.say || words(g.text) <= 55) {
      out.push({ text: g.text, say: g.say });
      continue;
    }
    const it = /^\*[^*]+\*$/.test(g.text);
    const body = it ? g.text.slice(1, -1) : g.text;
    if (/\*/.test(body)) {
      out.push({ text: g.text, say: false });
      continue;
    }
    for (const c of chunks(body)) out.push({ text: it ? `*${c}*` : c, say: false });
  }
  // Anything we couldn't read cleanly: leave the paragraph as written.
  const same = (s) => s.replace(/[*\s]/g, '');
  if (!out.length || same(out.map((o) => o.text).join('')) !== same(para)) return null;
  return out.length > 1 ? out : null;
}

// A block's text → pieces [{ text, say }], or null when nothing needs breaking up.
export function splitPieces(text) {
  const src = String(text || '');
  if (words(src) <= LONG) return null;
  let changed = false;
  const out = [];
  for (const para of src.split(/\n{2,}/)) {
    const ps = splitPara(para);
    if (ps) (changed = true), out.push(...ps);
    else out.push({ text: para, say: /["“]/.test(para) });
  }
  return changed ? out : null;
}

// The bubbles layout: the same pieces as paragraphs.
export function splitWalls(text) {
  const ps = splitPieces(text);
  return ps ? ps.map((p) => p.text).join('\n\n') : String(text || '');
}
