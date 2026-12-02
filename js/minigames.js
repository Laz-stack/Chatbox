// Mini-games: small games that open in the chat when a scene fits (or from ⋯). The rules run here on
// the phone, so they are fair and cost nothing; only the Riddle asks the helper to write a riddle.
// The result goes back into the story as one line the character carries on from.
import { helperComplete } from './helper.js';
import { extractJson } from './blueprint.js';
import { PROVIDERS } from './providers.js';
import { esc } from './util.js';
import { openSheet, toast } from './ui.js';
import { avatarTile } from './avatar.js';

export const GAMES = {
  cards: { title: 'Twenty-One', when: 'Cards, a bet' },
  dice: { title: 'Dice', when: 'A tavern game, luck' },
  lock: { title: 'Lockpick', when: 'A locked door or chest' },
  riddle: { title: 'Riddle', when: 'A test, a guardian' },
  chase: { title: 'Chase', when: 'Running, escaping' },
  aim: { title: 'Aim', when: 'Arrows, darts, throwing' },
};

// Which game fits the last reply. Plain word matching on this phone: no model call.
const CUES = [
  ['cards', /\b(cards?|deck|deal(s|t|ing)?|poker|blackjack|twenty-one|hand of)\b/i],
  ['dice', /\b(dice|die roll|roll(s|ed)? the|gambl\w*|wager)\b/i],
  ['lock', /\b(lock(ed|s)?|lockpick\w*|padlock|chest|vault|cuffs?|shackles?)\b/i],
  ['riddle', /\b(riddles?|puzzle|answer me|solve (this|it)|guess what)\b/i],
  ['chase', /\b(run!|chas(e|ing|ed)|pursu\w+|flee\w*|escape|after (you|us|them)|catch (you|us|them))\b/i],
  ['aim', /\b(arrows?|bows?|darts?|target|throw(s|ing)?|aim(s|ed|ing)?|archery|knife throw)\b/i],
];
export function detectGame(text) {
  const t = String(text || '');
  for (const [k, re] of CUES) if (re.test(t)) return k;
  return null;
}

const LVL = { calm: 0, tense: 1, deadly: 2 };
const isDemo = (conn) => !conn || PROVIDERS[conn.provider]?.format === 'demo';
const rnd = (n) => Math.floor(Math.random() * n);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const RIDDLES = [
  { q: 'I run the length of the city, yet never take a step. Trains lean on me all night. What am I?', a: ['rail', 'rails', 'track', 'tracks', 'railway', 'line'], hint: 'You may be standing near one right now.' },
  { q: 'The more of me you take, the more you leave behind. What am I?', a: ['footstep', 'footsteps', 'steps', 'step'], hint: 'Look down while you walk.' },
  { q: 'I have keys but open no doors, space but no room, and you can enter but not go inside. What am I?', a: ['keyboard', 'a keyboard'], hint: 'You may be touching one.' },
  { q: 'I speak without a mouth and hear without ears. I have no body, but the wind brings me alive. What am I?', a: ['echo', 'an echo'], hint: 'Shout in a canyon.' },
];
async function riddleFor({ conn, scene, signal }) {
  if (isDemo(conn)) return RIDDLES[rnd(RIDDLES.length)];
  try {
    const text = await helperComplete(conn, 'riddle', {
      system: 'You write one riddle for an interactive story. Reply with ONE JSON object and nothing else.',
      messages: [{ role: 'user', content: `Scene so far:\n${String(scene || '').slice(-1500)}\n\nWrite a short riddle that a character in this scene could pose. Return {"q":"the riddle, at most 30 words","a":["the answer","other accepted answers, 1 or 2 words each"],"hint":"a short hint"}. The answer must be a single common word or two.` }],
      stream: false,
      maxTokens: 400,
      signal,
    });
    const o = extractJson(text);
    const a = (Array.isArray(o.a) ? o.a : [o.a]).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
    if (String(o.q || '').trim() && a.length) return { q: String(o.q).slice(0, 240), a, hint: String(o.hint || '').slice(0, 120) };
  } catch (e) {
    if (signal?.aborted) throw e;
  }
  return RIDDLES[rnd(RIDDLES.length)];
}

// ---------- the games: each fills `box` and calls done({ outcome, line }) once ----------
function cards(box, ctx, done) {
  const S = ['♠', '♥', '♦', '♣'];
  let deck = [];
  for (const s of S) for (let r = 1; r <= 13; r++) deck.push({ r, s });
  deck.sort(() => Math.random() - 0.5);
  const val = (h) => {
    let t = 0;
    let a = 0;
    for (const c of h) {
      t += c.r > 10 ? 10 : c.r === 1 ? 11 : c.r;
      if (c.r === 1) a++;
    }
    while (t > 21 && a) (t -= 10), a--;
    return t;
  };
  const face = (c, down) => {
    if (down) return '<span class="mg-card down" aria-label="Face-down card"></span>';
    const n = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }[c.r] || c.r;
    return `<span class="mg-card${c.s === '♥' || c.s === '♦' ? ' r' : ''}" aria-label="${n} of ${c.s}">${n}<small aria-hidden="true">${c.s}</small></span>`;
  };
  const you = [deck.pop(), deck.pop()];
  const them = [deck.pop(), deck.pop()];
  let over = false;
  const standAt = [16, 17, 18][LVL[ctx.danger] ?? 1];
  box.innerHTML = `<p class="mg-goal">Beat ${esc(ctx.name)} without going over 21</p>
    <div class="mg-row"><span>${esc(ctx.name)}</span><b id="mgT">?</b></div><div class="mg-hand" id="mgTH"></div>
    <div class="mg-row"><span>You</span><b id="mgY"></b></div><div class="mg-hand" id="mgYH"></div>
    <div class="mg-btns"><button type="button" class="mg-b p press" id="mgHit">Hit</button><button type="button" class="mg-b press" id="mgStand">Stand</button></div>`;
  const paint = () => {
    box.querySelector('#mgYH').innerHTML = you.map((c) => face(c)).join('');
    box.querySelector('#mgTH').innerHTML = them.map((c, i) => face(c, i === 1 && !over)).join('');
    box.querySelector('#mgY').textContent = val(you);
    box.querySelector('#mgT').textContent = over ? val(them) : '?';
  };
  const end = () => {
    over = true;
    while (val(them) < standAt) them.push(deck.pop());
    paint();
    const p = val(you);
    const d = val(them);
    box.querySelector('#mgHit').disabled = box.querySelector('#mgStand').disabled = true;
    if (p > 21) done({ outcome: 'lose', line: `You went over 21 and lost the hand of Twenty-One to ${ctx.name}.` });
    else if (d > 21 || p > d) done({ outcome: 'win', line: `You beat ${ctx.name} at Twenty-One, ${p} to ${d > 21 ? 'a bust' : d}.` });
    else if (p === d) done({ outcome: 'draw', line: `Your hand of Twenty-One against ${ctx.name} ended in a draw at ${p}.` });
    else done({ outcome: 'lose', line: `${ctx.name} won the hand of Twenty-One, ${d} to ${p}.` });
  };
  box.querySelector('#mgHit').onclick = () => {
    you.push(deck.pop());
    paint();
    if (val(you) > 21) end();
  };
  box.querySelector('#mgStand').onclick = end;
  paint();
}

function dice(box, ctx, done) {
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const res = [];
  box.innerHTML = `<p class="mg-goal">Best of three against ${esc(ctx.name)}</p>
    <div class="mg-dice"><div><span class="mg-die" id="mgD1"></span><small>You</small></div><div><span class="mg-die" id="mgD2"></span><small>${esc(ctx.name)}</small></div></div>
    <div class="mg-tally" id="mgTally" aria-live="polite"><i></i><i></i><i></i></div>
    <div class="mg-btns"><button type="button" class="mg-b p press" id="mgRoll">Roll</button></div>`;
  const dEl = [box.querySelector('#mgD1'), box.querySelector('#mgD2')];
  const face = (el, n) => {
    el.innerHTML = Array.from({ length: 9 }, (_, i) => `<i${PIPS[n].includes(i) ? ' class="on"' : ''}></i>`).join('');
    el.setAttribute('aria-label', `Shows ${n}`);
  };
  face(dEl[0], 1);
  face(dEl[1], 1);
  box.querySelector('#mgRoll').onclick = () => {
    const a = 1 + rnd(6);
    const b = 1 + rnd(6);
    for (const d of dEl) {
      d.classList.remove('roll');
      void d.offsetWidth;
      if (!reduced()) d.classList.add('roll');
    }
    face(dEl[0], a);
    face(dEl[1], b);
    if (a === b) return;
    res.push(a > b ? 'w' : 'l');
    box.querySelector('#mgTally').innerHTML = [0, 1, 2].map((i) => `<i class="${res[i] || ''}"></i>`).join('');
    const w = res.filter((x) => x === 'w').length;
    const l = res.length - w;
    if (w >= 2 || l >= 2) {
      box.querySelector('#mgRoll').disabled = true;
      done(w >= 2 ? { outcome: 'win', line: `You beat ${ctx.name} at dice, ${w} rolls to ${l}.` } : { outcome: 'lose', line: `${ctx.name} beat you at dice, ${l} rolls to ${w}.` });
    }
  };
}

// The timing games share a "let a dice roll decide" button for anyone who'd rather not race the clock.
function rollInstead(box, done, win, lose, need) {
  const b = box.querySelector('.mg-easy');
  b.onclick = () => {
    const r = 1 + rnd(20);
    box.querySelector('.mg-note').textContent = `d20 = ${r}`;
    b.disabled = true;
    box.querySelectorAll('.mg-b').forEach((x) => (x.disabled = true));
    done(r >= need ? { outcome: 'win', line: win + ` (a d20 roll of ${r})` } : { outcome: 'lose', line: lose + ` (a d20 roll of ${r})` });
  };
}

function lock(box, ctx, done) {
  const lvl = LVL[ctx.danger] ?? 1;
  const width = [0.34, 0.26, 0.19][lvl];
  const speed = [0.035, 0.045, 0.058][lvl];
  let ang = 0;
  let notch = Math.random() * 6.28;
  const pins = [];
  let run = true;
  box.innerHTML = `<p class="mg-goal">Tap when the needle is in the notch</p>
    <canvas class="mg-cv" width="180" height="180" aria-hidden="true"></canvas>
    <div class="mg-pins" aria-live="polite"><i></i><i></i><i></i></div><p class="mg-note">Three pins. Three misses and someone hears.</p>
    <div class="mg-btns"><button type="button" class="mg-b p press" id="mgTap">Tap</button></div><button type="button" class="mg-easy press">Let a dice roll decide</button>`;
  const cv = box.querySelector('canvas');
  const g = cv.getContext('2d');
  const draw = () => {
    g.clearRect(0, 0, 180, 180);
    g.lineWidth = 14;
    g.strokeStyle = 'rgba(236,236,236,.16)';
    g.beginPath();
    g.arc(90, 90, 66, 0, 7);
    g.stroke();
    g.strokeStyle = '#ECECEC';
    g.beginPath();
    g.arc(90, 90, 66, notch - width, notch + width);
    g.stroke();
    g.fillStyle = '#0A0A0A';
    g.beginPath();
    g.arc(90 + Math.cos(notch) * 66, 90 + Math.sin(notch) * 66, 4, 0, 7);
    g.fill();
    g.strokeStyle = '#ECECEC';
    g.lineWidth = 5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(90, 90);
    g.lineTo(90 + Math.cos(ang) * 56, 90 + Math.sin(ang) * 56);
    g.stroke();
    g.fillStyle = '#ECECEC';
    g.beginPath();
    g.arc(90, 90, 9, 0, 7);
    g.fill();
  };
  let raf = 0;
  const loop = () => {
    if (run && !reduced()) ang += speed;
    draw();
    raf = requestAnimationFrame(loop);
  };
  loop();
  const paintPins = () => (box.querySelector('.mg-pins').innerHTML = [0, 1, 2].map((i) => `<i class="${pins[i] || ''}"></i>`).join(''));
  box.querySelector('#mgTap').onclick = () => {
    if (!run) return;
    const d = Math.atan2(Math.sin(ang - notch), Math.cos(ang - notch));
    const hit = reduced() ? Math.random() < 0.6 : Math.abs(d) < width + 0.04;
    pins.push(hit ? 'ok' : 'miss');
    if (hit) notch = Math.random() * 6.28;
    paintPins();
    box.querySelector('.mg-note').textContent = hit ? 'Pin set' : 'Click. Too early or too late';
    const ok = pins.filter((x) => x === 'ok').length;
    const miss = pins.length - ok;
    if (ok >= 3 || miss >= 3) {
      run = false;
      box.querySelector('#mgTap').disabled = true;
      box.querySelector('.mg-easy').disabled = true;
      done(ok >= 3 ? { outcome: 'win', line: 'You picked the lock quietly.' } : { outcome: 'lose', line: 'You fumbled the lock and made enough noise to be heard.' });
    }
  };
  rollInstead(box, done, 'You picked the lock', 'You fumbled the lock and made noise', [6, 9, 12][lvl]);
  return () => cancelAnimationFrame(raf);
}

function riddle(box, ctx, done) {
  let tries = 3;
  const ctl = new AbortController();
  box.innerHTML = `<p class="mg-note">${esc(ctx.name)} is thinking of a riddle…</p>`;
  riddleFor({ conn: ctx.conn, scene: ctx.scene, signal: ctl.signal })
    .then((r) => {
      if (!box.isConnected) return;
      box.innerHTML = `<p class="mg-rid">${esc(r.q)}</p><p class="mg-note" aria-live="polite">3 tries</p>
        <form class="mg-ans"><input class="mg-in" maxlength="40" placeholder="Your answer" autocomplete="off" aria-label="Your answer"><button class="mg-b p press">Answer</button></form>
        ${r.hint ? '<button type="button" class="mg-easy press">Hint (costs a try)</button>' : ''}`;
      const note = box.querySelector('.mg-note');
      const inp = box.querySelector('.mg-in');
      box.querySelector('form').onsubmit = (e) => {
        e.preventDefault();
        const a = inp.value.trim().toLowerCase().replace(/^(an?|the)\s+/, '').replace(/[^a-z\s'-]/g, '');
        if (!a || tries <= 0) return;
        if (r.a.some((x) => a === x.replace(/^(an?|the)\s+/, '') || a.split(/\s+/).includes(x))) {
          tries = 0;
          note.textContent = 'Correct';
          inp.disabled = true;
          return done({ outcome: 'win', line: `You solved ${ctx.name}'s riddle: the answer was "${r.a[0]}".` });
        }
        tries--;
        inp.value = '';
        note.textContent = tries ? `Not that. ${tries} ${tries === 1 ? 'try' : 'tries'} left` : `No tries left. It was "${r.a[0]}".`;
        if (!tries) {
          inp.disabled = true;
          done({ outcome: 'lose', line: `You couldn't solve ${ctx.name}'s riddle (the answer was "${r.a[0]}").` });
        }
      };
      const h = box.querySelector('.mg-easy');
      if (h)
        h.onclick = () => {
          if (tries <= 1) return;
          tries--;
          note.textContent = `${tries} tries left · ${r.hint}`;
          h.disabled = true;
        };
      setTimeout(() => inp.focus(), 60);
    })
    .catch(() => {});
  return () => ctl.abort();
}

function chase(box, ctx, done) {
  const lvl = LVL[ctx.danger] ?? 1;
  let lane = 1;
  let obs = [];
  let tick = null;
  let passed = 0;
  let hits = 0;
  box.innerHTML = `<p class="mg-goal">Tap a lane to dodge. Get past 10.</p>
    <div class="mg-track"><button type="button" class="mg-lane" data-l="0" aria-label="Left lane"></button><button type="button" class="mg-lane" data-l="1" aria-label="Middle lane"></button><button type="button" class="mg-lane" data-l="2" aria-label="Right lane"></button><span class="mg-me"></span></div>
    <p class="mg-note" aria-live="polite">Two hits and they catch you</p>
    <div class="mg-btns"><button type="button" class="mg-b p press" id="mgGo">Run</button></div><button type="button" class="mg-easy press">Let a dice roll decide</button>`;
  const tr = box.querySelector('.mg-track');
  const me = box.querySelector('.mg-me');
  const move = () => (me.style.left = `${lane * 33.33 + 16.66}%`);
  move();
  tr.querySelectorAll('.mg-lane').forEach((b) => (b.onclick = () => ((lane = +b.dataset.l), move())));
  const stop = (r) => {
    clearInterval(tick);
    tick = null;
    obs.forEach((o) => o.el.remove());
    obs = [];
    box.querySelector('#mgGo').disabled = true;
    box.querySelector('.mg-easy').disabled = true;
    done(r);
  };
  box.querySelector('#mgGo').onclick = () => {
    if (tick) return;
    box.querySelector('#mgGo').disabled = true;
    box.querySelector('.mg-easy').disabled = true;
    tick = setInterval(
      () => {
        const h = tr.clientHeight - 44;
        obs.forEach((o) => {
          o.y++;
          o.el.style.top = `${(o.y * h) / 6}px`;
        });
        obs = obs.filter((o) => {
          if (o.y === 6) {
            if (o.l === lane) {
              hits++;
              box.querySelector('.mg-note').textContent = hits < 2 ? 'Hit! One more and they catch you' : 'Caught';
            } else passed++;
          }
          if (o.y > 7) {
            o.el.remove();
            return false;
          }
          return true;
        });
        if (hits >= 2) return stop({ outcome: 'lose', line: 'You were caught in the chase.' });
        if (passed >= 10) return stop({ outcome: 'win', line: 'You got away in the chase.' });
        if (Math.random() < [0.45, 0.55, 0.65][lvl]) {
          const l = rnd(3);
          const el = document.createElement('span');
          el.className = 'mg-obs';
          el.style.left = `${l * 33.33 + 1.66}%`;
          el.style.top = '-16px';
          tr.appendChild(el);
          obs.push({ l, y: 0, el });
        }
      },
      reduced() ? 720 : [520, 430, 360][lvl]
    );
  };
  rollInstead(box, done, 'You got away in the chase', 'You were caught in the chase', [6, 9, 12][lvl]);
  return () => clearInterval(tick);
}

function aim(box, ctx, done) {
  const lvl = LVL[ctx.danger] ?? 1;
  const toBeat = [18, 22, 25][lvl];
  let pos = 20;
  let dir = 1;
  const shots = [];
  let run = true;
  box.innerHTML = `<p class="mg-goal">Three shots. Beat ${esc(ctx.name)}'s ${toBeat}.</p>
    <canvas class="mg-cv" width="260" height="110" aria-hidden="true"></canvas><p class="mg-note" aria-live="polite">Score 0 · 3 shots</p>
    <div class="mg-btns"><button type="button" class="mg-b p press" id="mgShoot">Shoot</button></div><button type="button" class="mg-easy press">Let a dice roll decide</button>`;
  const g = box.querySelector('canvas').getContext('2d');
  const pts = (x) => {
    const d = Math.abs(x - 130);
    return d <= 10 ? 10 : d <= 34 ? 8 : d <= 70 ? 5 : d <= 110 ? 2 : 0;
  };
  const draw = () => {
    g.clearRect(0, 0, 260, 110);
    for (const [w, c] of [[110, 'rgba(236,236,236,.12)'], [70, 'rgba(236,236,236,.22)'], [34, 'rgba(236,236,236,.36)'], [10, '#ECECEC']]) {
      g.fillStyle = c;
      g.fillRect(130 - w, 41, w * 2, 28);
    }
    g.fillStyle = '#0A0A0A';
    for (const s of shots) g.fillRect(s - 1.5, 37, 3, 36);
    g.fillStyle = '#ECECEC';
    g.beginPath();
    g.moveTo(pos, 31);
    g.lineTo(pos - 7, 19);
    g.lineTo(pos + 7, 19);
    g.fill();
    g.fillRect(pos - 1, 31, 2, 48);
  };
  let raf = 0;
  const loop = () => {
    if (run && !reduced()) {
      pos += dir * [2.6, 3.2, 4][lvl];
      if (pos > 250 || pos < 10) dir *= -1;
    }
    draw();
    raf = requestAnimationFrame(loop);
  };
  loop();
  box.querySelector('#mgShoot').onclick = () => {
    if (!run) return;
    shots.push(reduced() ? 130 + (Math.random() * 120 - 60) : pos);
    const t = shots.reduce((a, s) => a + pts(s), 0);
    box.querySelector('.mg-note').textContent = `Score ${t} · ${3 - shots.length} shots left`;
    if (shots.length >= 3) {
      run = false;
      box.querySelector('#mgShoot').disabled = true;
      box.querySelector('.mg-easy').disabled = true;
      done(t > toBeat ? { outcome: 'win', line: `You out-shot ${ctx.name}, ${t} to ${toBeat}.` } : t === toBeat ? { outcome: 'draw', line: `You tied ${ctx.name}'s score of ${toBeat}.` } : { outcome: 'lose', line: `${ctx.name} out-shot you, ${toBeat} to ${t}.` });
    }
  };
  rollInstead(box, done, `You out-shot ${ctx.name}`, `${ctx.name} out-shot you`, [7, 10, 13][lvl]);
  return () => cancelAnimationFrame(raf);
}

const PLAY = { cards, dice, lock, riddle, chase, aim };

// Opens the game in a sheet. ctx: { kind, ch (character or person), name, chat, conn, danger, scene, onResult(r) }
export function openGame(ctx) {
  const g = GAMES[ctx.kind];
  if (!g) return;
  let stop = null;
  let result = null;
  const pic = ctx.ch?.avatarImage ? `<img src="${esc(ctx.ch.avatarImage)}" alt="">` : ctx.ch ? avatarTile(ctx.ch, 120, { radius: 30 }) : '';
  openSheet({
    label: g.title,
    html: `<div class="mg-hero" style="--mg-c:${esc(ctx.ch?.line?.color || '#2EAA67')}">${ctx.ch?.avatarImage ? `<img class="mg-bg" src="${esc(ctx.ch.avatarImage)}" alt="" aria-hidden="true">` : ''}<div class="mg-pic" aria-hidden="true">${pic}</div><div class="mg-ht"><h2 class="mg-title" tabindex="-1">${esc(g.title)} with ${esc(ctx.name)}</h2></div></div>
      <div class="mg-box" id="mgBox"></div>
      <div class="mg-end" id="mgEnd" hidden></div>`,
    onMount(s, close) {
      s.classList.add('mg-sheet');
      const box = s.querySelector('#mgBox');
      const endEl = s.querySelector('#mgEnd');
      const done = (r) => {
        if (result) return;
        result = { ...r, kind: ctx.kind, title: g.title };
        box.querySelectorAll('.mg-btns, .mg-easy').forEach((x) => (x.hidden = true));
        endEl.hidden = false;
        endEl.innerHTML = `<p class="mg-res ${r.outcome}" role="status">${r.outcome === 'win' ? 'You win' : r.outcome === 'draw' ? 'A draw' : 'You lose'}</p><p class="mg-line">${esc(r.line)}</p><button type="button" class="mg-b p press mg-back">Back to the story</button>`;
        endEl.querySelector('.mg-back').onclick = () => close();
        setTimeout(() => endEl.querySelector('.mg-back')?.focus({ preventScroll: true }), 60);
      };
      try {
        stop = PLAY[ctx.kind](box, ctx, done) || null;
      } catch (e) {
        toast('That game didn’t start.', { kind: 'err' });
        close();
      }
    },
    onClose() {
      stop?.();
      if (result) ctx.onResult(result);
    },
  });
}

// The six, to choose from (from ⋯ › Story › Mini-games).
export function openGamePicker(ctx) {
  openSheet({
    label: 'Mini-games',
    html: `<h2 class="sheet-title mg-ph" tabindex="-1">Play a mini-game</h2><p class="mg-sub">With ${esc(ctx.name)}. The result goes into the story.</p>
      <div class="mg-pick">${Object.entries(GAMES).map(([k, g]) => `<button type="button" class="mg-tile press" data-g="${k}"><b>${esc(g.title)}</b><small>${esc(g.when)}</small></button>`).join('')}</div>`,
    onMount(s, close) {
      s.querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => {
        close();
        setTimeout(() => openGame({ ...ctx, kind: b.dataset.g }), 260);
      }));
    },
  });
}

// What the character is told: the result, to carry on from naturally.
export const gameNote = (r) => `Mini-game result (${r.title}): ${r.line} Continue the scene from this outcome in your next reply, naturally and in character. Do not replay the game.`;
