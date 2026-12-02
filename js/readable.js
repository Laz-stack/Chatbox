// Owner pick (reading 3A): long paragraphs are broken up on screen only. Narration splits every two or
// three sentences, and each spoken line ('Name: "…"' or a quote) starts its own paragraph; a short
// action right before a line stays with it. Only paragraphs over LONG words are touched, and the
// text the model sees never changes.
const LONG = 90;
const SHORT_ACTION = 14; // words: an action this short stays with the line after it
const words = (s) => (String(s).replace(/[—–]/g, ' ').match(/\S+/g) || []).length;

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

// One paragraph → its pieces: narration (italic *…* or plain) and speech (Name: "…" / "…").
function pieces(p) {
  const re = /(\*[^*\n]+\*)|((?:[A-Z][\p{L}'’ .-]{0,28}:\s*)?["“][^"”\n]*["”])|([^*"“]+)/gu;
  const out = [];
  let m;
  while ((m = re.exec(p))) {
    if (m[1]) out.push({ kind: 'act', text: m[1].slice(1, -1).trim() });
    else if (m[2]) out.push({ kind: 'say', text: m[2].trim() });
    else if (m[3].trim()) {
      // A bare "Name:" before an italic action belongs to the speech that follows; keep plain text as narration.
      out.push({ kind: 'plain', text: m[3].trim() });
    }
  }
  return out;
}

export function splitWalls(text) {
  const src = String(text || '');
  if (words(src) <= LONG) return src;
  return src
    .split(/\n{2,}/)
    .map((para) => {
      if (words(para) <= LONG || /^\s*(```|>|[-*] |\d+\. |#)/.test(para)) return para;
      const blocks = [];
      for (const pc of pieces(para)) {
        if (pc.kind === 'say') {
          const last = blocks[blocks.length - 1];
          // A short action right before the line stays with it ("*She stopped.* Ika: "Hey."").
          if (last && !last.say && words(last.text) <= SHORT_ACTION) last.text += ' ' + pc.text, (last.say = true);
          else blocks.push({ text: pc.text, say: true });
          continue;
        }
        const wrap = pc.kind === 'act' ? (s) => `*${s}*` : (s) => s;
        for (const c of chunks(pc.text)) blocks.push({ text: wrap(c), say: false });
      }
      // Something we couldn't read cleanly: leave the paragraph as written.
      if (!blocks.length || blocks.map((b) => b.text).join(' ').replace(/[*\s]/g, '').length < para.replace(/[*\s]/g, '').length * 0.9) return para;
      return blocks.map((b) => b.text).join('\n\n');
    })
    .join('\n\n');
}
