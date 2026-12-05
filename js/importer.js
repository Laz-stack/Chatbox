// Import anything people share: a ZIP, a card PNG/JSON (V2/V3), or a SillyTavern lorebook.
// readFiles() turns the files into a plan the review screen shows; applyPlan() saves what was chosen.
import { pngTextChunks, b64utf8 } from './cards.js';
import { PROVIDERS } from './providers.js';
import { helperComplete } from './helper.js';
import { extractJson } from './blueprint.js';
import { S, blankCharacter, saveCharacter, saveChat, newChat, LINE_COLORS, saveInterchange, saveLore, saveImages, memberColor } from './store.js';
import { resizeImage, originalImage, uid } from './util.js';

// ---------- ZIP (no dependencies: stored or deflate, via the browser's DecompressionStream) ----------
async function unzip(buf) {
  const v = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--)
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error('This ZIP looks damaged.');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true);
    const xlen = v.getUint16(p + 30, true);
    const clen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nlen));
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/') || /(^|\/)(__MACOSX|\.)/.test(name)) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = new Uint8Array(buf, start, csize);
    let data;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else continue;
    out.push({ name: name.split('/').pop(), path: name, data });
  }
  return out;
}

// ---------- cards and lorebooks ----------
const str = (v) => (v == null ? '' : String(v));
const isCard = (j) => j && typeof j === 'object' && ((j.data && j.data.name != null) || (j.name != null && (j.first_mes != null || j.description != null)));
const isLorebook = (j) => j && typeof j === 'object' && j.entries && !isCard(j);
const cardData = (j) => (j.data && typeof j.data === 'object' ? j.data : j);

// SillyTavern / V2 character_book entries -> our Lorebook entries.
function loreFrom(book, bookName) {
  const list = Array.isArray(book.entries) ? book.entries : Object.values(book.entries || {});
  return list
    .map((e) => {
      const keys = [].concat(e.key || e.keys || []).map((k) => str(k).trim()).filter(Boolean);
      const text = str(e.content).trim();
      if (!text) return null;
      return {
        title: str(e.comment || e.name || keys[0] || '').trim().slice(0, 80),
        keys: [...new Set(keys)].slice(0, 60),
        text: text.slice(0, 6000),
        always: !!e.constant,
        on: !(e.disable || e.enabled === false),
        book: bookName,
      };
    })
    .filter(Boolean);
}

// Names a multi-character card is about: "A | B | C", "A & B", "A, B and C", or double spaces.
function castNames(d, meta = {}) {
  const sources = [str(meta.janitor_character_chatname), str(d.name)];
  for (const s of sources) {
    const parts = s.split(/\s*\|\s*|\s*&\s*|\s*,\s*|\s+and\s+|\s*\/\s*|\s{2,}/).map((x) => x.trim()).filter((x) => x && x.length <= 30);
    if (parts.length >= 2) return parts;
  }
  return [];
}

// Cards whose title doesn't list the people ("The S-Rank Party Thinks…") often still lay them out as
// sections: a heading or a bold line with a name, then a paragraph about them. Find those names in the
// description and the creator's page, keeping only names the card's text really uses.
// Returns [{ name, about }] (2 to 8 people) or [].
const NOT_NAMES = /^(you|user|me|narrator|\{\{user\}\}|\{\{char\}\}|personality|appearance|background|backstory|scenario|story|setting|world|world ?info|lore|notes?|intro(duction)?|about|summary|description|characters?|the cast|cast|rules?|relationships?|bio|history|plot|tags?|credits?|warnings?|tw|cw|updates?|changelog|greetings?|alternate greetings|first message|scenarios?|the party|party|members?|main characters?|side characters?|age|gender|sex|species|race|likes|dislikes|traits|speech|voice|outfit|clothing|body|kinks?|quirks?|goals?|skills?|abilities|powers?|equipment|weapons?|occupation|job|role|faction|location|locations|places|links?|socials?|support|disclaimer|content|overview|info|information|details|extra|bonus|other|misc|features?|commands?|instructions?|guidelines?|format|style|prompt|system|status|stats|inventory|magic|combat|appearance and personality)$/i;
const cleanName = (s) =>
  str(s)
    .replace(/<[^>]+>/g, '')
    .replace(/[*_#`~[\]{}"“”]/g, '')
    .split(/\s+[-–—|:(]\s*|\s*[(:,–—]\s*/)[0]
    .replace(/^(the|lady|lord|sir|dame|princess|prince|queen|king)\s+/i, '')
    .trim();
const looksLikeName = (n) => n.length >= 2 && n.length <= 30 && n.split(/\s+/).length <= 3 && /^\p{Lu}/u.test(n) && !NOT_NAMES.test(n) && !/\d{2,}|https?:/i.test(n);
// The creator's page (HTML or Markdown) as plain lines, one per block.
const pageLines = (html) =>
  str(html)
    .replace(/<\s*(br|\/p|\/h[1-6]|\/div|\/li|\/blockquote|hr)[^>]*>/gi, '\n')
    .replace(/<img[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&rsquo;/g, '’')
    .split(/\n/)
    .map((x) => x.trim());
export function findCast(d) {
  const desc = str(d.description);
  const notes = str(d.creator_notes);
  const all = [desc, str(d.personality), str(d.scenario), str(d.first_mes), ...[].concat(d.alternate_greetings || []).map(str), notes].join('\n');
  const uses = (n) => (all.match(new RegExp(`(?<![\\p{L}])${n.split(/\s+/)[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'gu')) || []).length;
  const found = new Map();
  const add = (raw, about = '') => {
    const n = cleanName(raw);
    if (!looksLikeName(n)) return;
    const k = n.toLowerCase().split(/\s+/)[0];
    if (!found.has(k)) found.set(k, { name: n, about: str(about).trim().slice(0, 1200) });
    else if (about && !found.get(k).about) found.get(k).about = str(about).trim().slice(0, 1200);
  };
  // In the description: "# Name" / "[Name]" / "**Name**" headings, "Name:" lines alone, Name: fields, W++.
  const fromDesc = [];
  for (const m of desc.matchAll(/^\s*(?:#{1,4}\s*\[?([^\n#\]]{2,40})\]?|\[([^\]\n]{2,30})\]|\*\*([^*\n]{2,40})\*\*\s*:?|([\p{Lu}][\p{L}'’-]+(?: [\p{Lu}][\p{L}'’-]+){0,2})\s*:)\s*$/gmu)) fromDesc.push(m[1] || m[2] || m[3] || m[4]);
  for (const m of desc.matchAll(/^\s*(?:full\s+)?(?:name|character(?:\s+name)?)\s*[:=]\s*["']?([^\n"';(,]{2,40})/gim)) fromDesc.push(m[1]);
  for (const m of desc.matchAll(/\[\s*character\s*\(\s*"([^"]{2,40})"\s*\)/gi)) fromDesc.push(m[1]);
  // Section text for each heading name, from the description.
  const sectionAbout = (n) => {
    const at = desc.search(new RegExp(`^\\s*(?:#{1,4}\\s*|\\[|\\*\\*)?(?:the\\s+)?${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b.*$`, 'im'));
    if (at < 0) return '';
    const rest = desc.slice(at);
    const next = rest.slice(1).search(/^\s*(?:#{1,4}\s|\[[^\]\n]{2,30}\]\s*$|\*\*[^*\n]{2,40}\*\*\s*:?\s*$|={3,})/m);
    return (next > 0 ? rest.slice(0, next + 1) : rest).slice(0, 1600);
  };
  for (const r of fromDesc) add(r, sectionAbout(cleanName(r)));
  // On the creator's page: a short line with a name, then a paragraph about them.
  const lines = pageLines(notes);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l || l.length > 34 || /[.!?]$/.test(l)) continue;
    let j = i + 1;
    while (j < lines.length && !lines[j]) j++;
    const para = lines[j] || '';
    if (para.length >= 60 && /[.!?"”]$/.test(para)) add(l, para);
  }
  const list = [...found.values()].filter((p) => uses(p.name) >= 2);
  return list.length >= 2 && list.length <= 8 ? list : [];
}

// Rules: split the description into chunks ("===" lines, else "# " headings) and match chunk headings to names.
function splitByRules(desc, names) {
  const first = (s) => s.trim().split(/\s+/)[0].toLowerCase();
  let chunks = desc.split(/^\s*={3,}\s*$/m);
  if (chunks.length < 2) chunks = desc.split(/^(?=#\s+[^#])/m);
  const chars = [];
  const world = [];
  for (const c of chunks) {
    const head = c.match(/^\s*#{1,3}\s*([^\n#]+)$/m);
    const title = head ? head[1].trim() : '';
    const hit = title && names.find((n) => first(title) === first(n) || title.toLowerCase().startsWith(n.toLowerCase()));
    if (hit && !chars.some((x) => x.key === first(hit))) {
      const role = c.match(/^#+\s*Role:\s*([^\n]+)/im)?.[1] || '';
      chars.push({ key: first(hit), name: title.replace(/\s+/g, ' ').slice(0, 60), tagline: role.split(/[;.,]/)[0].trim().slice(0, 60), text: c.trim() });
    } else if (c.trim()) world.push(c.trim());
  }
  return { chars, world: world.join('\n\n') };
}

// AI fallback for messy multi-character cards: short sheets per character; the full text stays as world.
async function splitByAI(conn, d, names) {
  const system = 'You organize roleplay character cards. Reply with ONE JSON object and nothing else. Every character is an adult.';
  const ask =
    `This card describes several characters${names.length ? ` (${names.join(', ')})` : ''}. Return {"characters":[{"name":"...","tagline":"short role, under 10 words","sheet":"their appearance, personality, speech and relationships in 120 to 200 words, using only facts from the card"}]}. ` +
    'Only main characters, not background extras.';
  const text = await helperComplete(conn, 'import', { system, messages: [{ role: 'user', content: `${str(d.description).slice(0, 30000)}\n\n${ask}` }], stream: false, maxTokens: 3000, temperature: 0.3 });
  const out = extractJson(text);
  return (out.characters || []).filter((c) => c?.name).map((c) => ({ key: str(c.name).toLowerCase(), name: str(c.name).slice(0, 60), tagline: str(c.tagline).slice(0, 80), text: str(c.sheet) }));
}

// Build the plan for one card. kind: 'single' | 'multi' (rules found sections) | 'unsure' (names, no sections).
function planCard(json, image, sourceName, cardTitle = '') {
  const d = cardData(json);
  const meta = json.metadata || {};
  let names = castNames(d, meta);
  // No people in the title: look for them in the description and the creator's page.
  const found = names.length >= 2 ? [] : findCast(d);
  if (found.length >= 2) names = found.map((p) => p.name);
  const split = names.length >= 2 ? splitByRules(str(d.description), names) : { chars: [], world: '' };
  const kind = names.length < 2 ? 'single' : split.chars.length >= 2 ? 'multi' : 'unsure';
  const tags = [].concat(d.tags || []).map(str).filter(Boolean);
  const nsfw = !!meta.janitor_is_nsfw || tags.some((t) => /nsfw|18\+|explicit|smut|dead dove/i.test(t));
  const openings = [str(d.first_mes), ...[].concat(d.alternate_greetings || []).map(str)].filter((t) => t.trim());
  // The card's own title: the one Datacat shows when it came from there, else the card's name.
  const title = str(cardTitle).trim() || str(meta.janitor_character_name || '').trim() || str(d.name).trim();
  return {
    id: uid(),
    sourceName,
    title: title.slice(0, 80) || 'Imported story',
    names,
    abouts: Object.fromEntries(found.map((p) => [p.name, p.about])),
    kind,
    cast: split.chars,
    world: split.world,
    card: d,
    image,
    tags,
    nsfw,
    creator: str(meta.janitor_creator_name || d.creator || '').replace(/^https?:\/\/\S+$/, '').trim(),
    openings,
    lore: d.character_book ? loreFrom(d.character_book, title) : [],
    blurb: str(d.creator_notes).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400),
  };
}

// The card's picture exactly as it came (only the character data inside the PNG is left out).
const readImage = (bytes, name) => originalImage(new File([bytes], name, { type: 'image/png' }));

// Files in -> { cards: [plan], lore: [entries without a card], errors: [] }.
export async function readFiles(files) {
  const items = [];
  for (const f of files) {
    const buf = await f.arrayBuffer();
    if (/\.zip$/i.test(f.name) || new DataView(buf).getUint32(0, true) === 0x04034b50) items.push(...(await unzip(buf)));
    else items.push({ name: f.name, path: f.name, data: new Uint8Array(buf), cardTitle: f.cardTitle });
  }
  const cards = [];
  const loose = [];
  const errors = [];
  const pngs = new Map();
  // PNGs first: a card's image (or a PNG card itself).
  for (const it of items.filter((x) => /\.png$/i.test(x.name))) {
    try {
      const chunks = pngTextChunks(it.data.buffer.slice(it.data.byteOffset, it.data.byteOffset + it.data.byteLength));
      const raw = chunks.ccv3 || chunks.chara;
      const image = await readImage(it.data, it.name);
      if (raw) pngs.set(it.name.replace(/\.png$/i, ''), { json: JSON.parse(b64utf8(raw)), image, cardTitle: it.cardTitle });
      else pngs.set(it.name.replace(/\.png$/i, ''), { image });
    } catch (e) {
      errors.push(`${it.name}: ${e.message}`);
    }
  }
  const jsons = items.filter((x) => /\.json$/i.test(x.name));
  for (const it of jsons) {
    let j;
    try {
      j = JSON.parse(new TextDecoder().decode(it.data));
    } catch {
      errors.push(`${it.name}: not readable JSON`);
      continue;
    }
    if (j?.app === 'chatbox') {
      errors.push(`${it.name}: this is a full Chatbox backup. Use Depot › Backup › Restore.`);
      continue;
    }
    const base = it.name.replace(/\.json$/i, '');
    if (isCard(j)) {
      const png = pngs.get(base);
      cards.push(planCard(j, png?.image || null, it.name, it.cardTitle || png?.cardTitle));
      if (png) png.used = true;
    } else if (isLorebook(j)) loose.push(...loreFrom(j, j.name || base.replace(/_?sillytavern_?lorebook/i, '').replace(/[_-]+/g, ' ').trim() || 'Lorebook'));
    else errors.push(`${it.name}: not a card or a lorebook`);
  }
  // PNG cards with no JSON twin.
  for (const [base, png] of pngs) if (png.json && !png.used && !cards.some((c) => c.card.name === cardData(png.json).name)) cards.push(planCard(png.json, png.image, base + '.png', png.cardTitle));
  // A lone image beside a single card is its picture.
  if (cards.length === 1 && !cards[0].image) cards[0].image = [...pngs.values()].find((x) => x.image)?.image || null;
  // Loose lorebooks belong to the card when there is exactly one.
  if (cards.length === 1 && loose.length) {
    cards[0].lore.push(...loose.map((e) => ({ ...e, book: cards[0].title })));
    loose.length = 0;
  }
  return { cards, lore: loose, errors };
}

// Ask the AI to find the characters in a messy card (only when the user asks for a Story and rules failed).
export async function resolveUnsure(plan, conn) {
  if (!conn || PROVIDERS[conn.provider]?.format === 'demo') return false;
  const cast = await splitByAI(conn, plan.card, plan.names);
  if (cast.length < 2) return false;
  plan.cast = cast;
  plan.world = str(plan.card.description);
  plan.kind = 'multi';
  return true;
}

// ---------- images inside openings: saved into the app when the site allows it ----------
const IMG = /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g;
async function saveMessageImages(texts) {
  let saved = 0;
  let failed = 0;
  for (const t of texts)
    for (const m of t.matchAll(IMG)) {
      const url = m[1];
      if (S.images[url]) continue;
      try {
        const r = await fetch(url, { mode: 'cors' });
        if (!r.ok) throw new Error();
        const blob = await r.blob();
        S.images[url] = await resizeImage(new File([blob], 'img', { type: blob.type || 'image/webp' }), 1024);
        saved++;
      } catch {
        failed++;
      }
    }
  if (saved) await saveImages();
  return { saved, failed };
}

// ---------- save ----------
export const nextColors = (n) => {
  const used = new Set(S.characters.map((c) => c.line?.color));
  const free = LINE_COLORS.filter((c) => !used.has(c) && c !== '#ECECEC');
  return Array.from({ length: n }, (_, i) => free[i] || LINE_COLORS[(S.characters.length + i) % LINE_COLORS.length]);
};

// mode: 'story' (split cast into a One-scene Carriage) or 'narrator' (one character plays everyone).
export async function applyPlan(plan, mode) {
  const d = plan.card;
  const images = await saveMessageImages(plan.openings);
  let target;
  let open;
  if (mode === 'story') {
    const colors = nextColors(plan.cast.length);
    const people = [];
    for (const [i, c] of plan.cast.entries()) {
      const ch = blankCharacter();
      Object.assign(ch, {
        name: c.name,
        tagline: c.tagline || `From ${plan.title}`,
        persona: c.text,
        line: { letter: c.name[0]?.toUpperCase() || 'C', color: colors[i] },
        preset: 'initial',
        mature: plan.nsfw,
        source: { story: plan.title, creator: plan.creator },
      });
      await saveCharacter(ch);
      await saveChat(newChat(ch.id), false);
      people.push(ch);
    }
    const ix = {
      id: 'ix-' + uid(),
      name: plan.title,
      members: people.map((p) => p.id),
      scene: '',
      world: [plan.world, d.scenario && `# Scenario\n${d.scenario}`, d.system_prompt].filter((x) => str(x).trim()).join('\n\n'),
      openings: plan.openings,
      cover: plan.image,
      tags: plan.tags,
      nsfw: plan.nsfw,
      creator: plan.creator,
      blurb: plan.blurb,
      cardPage: str(d.creator_notes).slice(0, 300000),
      mode: 'scene',
      passengers: true,
      createdAt: Date.now(),
    };
    await saveInterchange(ix);
    await saveChat(newChat(ix.id), false);
    target = ix.id;
    open = `#/chat/${ix.id}`;
  } else {
    const ch = blankCharacter();
    Object.assign(ch, {
      // Always the card's original title, for one character as for a narrator…
      name: (plan.title || str(d.name)).slice(0, 80),
      // …and inside the story a single character keeps the name the card gives them.
      callAs: plan.names.length < 2 && str(d.name).trim() && str(d.name).trim() !== plan.title ? str(d.name).trim().slice(0, 60) : '',
      tagline: plan.names.length >= 2 ? `Plays ${plan.names.join(', ')}`.slice(0, 80) : str(plan.blurb).split(/[.!?]/)[0].slice(0, 80),
      narrator: plan.names.length >= 2,
      // The people it plays, each with a colour and (when the card splits cleanly) their own description.
      cast: plan.names.length >= 2 ? (plan.cast?.length >= 2 ? plan.cast.map((c) => ({ name: c.name, about: c.text || '' })) : plan.names.map((n) => ({ name: n, about: plan.abouts?.[n] || '' }))) : undefined,
      persona: [str(d.description), d.personality && `Personality: ${d.personality}`, d.system_prompt, d.mes_example && `Example dialogue:\n${d.mes_example}`].filter((x) => str(x).trim()).join('\n\n'),
      scenario: str(d.scenario),
      firstMessage: plan.openings[0] || '',
      greetings: plan.openings.slice(1),
      avatarImage: plan.image,
      preset: plan.image ? 'mika' : 'initial',
      mature: plan.nsfw,
      tags: plan.tags,
      creator: plan.creator,
      source: { story: plan.title, creator: plan.creator },
      // The creator's own write-up (their page on the card site), whole: shown as the card page.
      cardPage: str(d.creator_notes).slice(0, 300000),
    });
    if (ch.cast) ch.cast = ch.cast.map((m, i) => ({ id: `${ch.id}-${i + 1}`, color: memberColor(ch, i), ...m }));
    await saveCharacter(ch);
    await saveChat(newChat(ch.id), false);
    target = ch.id;
    open = `#/chat/${ch.id}`;
  }
  // Lorebook: tied to what was imported, grouped under the card's name; repeats are skipped.
  let added = 0;
  for (const e of plan.lore) {
    // Already there (the same card imported again): link it to this import too.
    const same = S.lore.find((x) => x.book === e.book && x.title === e.title && x.text === e.text);
    if (same) {
      if (same.scope === 'lines' && !same.lines.includes(target)) same.lines.push(target), added++;
      continue;
    }
    S.lore.push({ id: 'lore-' + uid(), createdAt: Date.now(), ...e, scope: 'lines', lines: [target] });
    added++;
  }
  if (added) await saveLore();
  return { open, lore: added, images };
}

// Lorebooks dropped on their own.
export async function applyLooseLore(entries) {
  let added = 0;
  for (const e of entries) {
    if (S.lore.some((x) => x.book === e.book && x.title === e.title && x.text === e.text)) continue;
    S.lore.push({ id: 'lore-' + uid(), createdAt: Date.now(), ...e, scope: 'all', lines: [] });
    added++;
  }
  if (added) await saveLore();
  return added;
}
