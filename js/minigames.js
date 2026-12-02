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

// A drawn mark for each game (the picker tiles).
const MARK = {
  cards: '<rect x="9" y="7" width="17" height="24" rx="3" transform="rotate(-10 17 19)"/><rect x="16" y="9" width="17" height="24" rx="3" fill="var(--cream)" stroke="var(--plate)" stroke-width="2"/>',
  dice: '<rect x="8" y="8" width="24" height="24" rx="6" fill="var(--cream)"/><g fill="var(--plate)"><circle cx="14" cy="14" r="2.4"/><circle cx="20" cy="20" r="2.4"/><circle cx="26" cy="26" r="2.4"/></g>',
  lock: '<path d="M13 18v-4a7 7 0 0 1 14 0v4" fill="none" stroke="var(--cream)" stroke-width="3.4"/><rect x="9" y="18" width="22" height="16" rx="4" fill="var(--cream)"/><path d="M20 23v5" stroke="var(--plate)" stroke-width="3" stroke-linecap="round"/>',
  riddle: '<circle cx="20" cy="20" r="14" fill="none" stroke="var(--cream)" stroke-width="3.4"/><path d="M16 16a4 4 0 1 1 5.5 3.7c-1 .5-1.5 1.2-1.5 2.3v1" fill="none" stroke="var(--cream)" stroke-width="3" stroke-linecap="round"/><circle cx="20" cy="27.5" r="1.9" fill="var(--cream)"/>',
  chase: '<g stroke="var(--cream)" stroke-width="2" stroke-dasharray="3 3"><path d="M15 6v28M25 6v28"/></g><rect x="4" y="11" width="9" height="4" rx="2" fill="var(--muted)"/><rect x="27" y="18" width="9" height="4" rx="2" fill="var(--muted)"/><circle cx="20" cy="29" r="4" fill="var(--cream)"/>',
  aim: '<circle cx="20" cy="20" r="14" fill="none" stroke="var(--cream)" stroke-width="3"/><circle cx="20" cy="20" r="8" fill="none" stroke="var(--cream)" stroke-width="3"/><circle cx="20" cy="20" r="2.6" fill="var(--cream)"/>',
};

// Which game fits the last reply. Plain phrase matching on this phone (no model call), and only on
// phrases that really mean a game, so ordinary prose ("her chest", "she bows") doesn't offer one.
const CUES = [
  ['cards', /\b(deck of cards|playing cards|cards? game|game of cards|deals? (the |a |out )?cards|(shuffles?|shuffled|shuffling) the (deck|cards)|poker|blackjack|twenty-one|a hand of cards)\b/i],
  ['dice', /\b(dice|roll(s|ed)? the bones|game of bones|a die\b)/i],
  ['lock', /\b(pick(s|ed|ing)? (the |a |its )?locks?|lockpick\w*|locked (door|chest|gate|box|drawer|cell|vault|safe)|padlock\w*|unlock (the|it))\b/i],
  ['riddle', /\b(riddles?|answer my riddle|solve (this|my) (riddle|puzzle))\b/i],
  ['chase', /\b(run!|chas(es|ed|ing) (you|us|them|after)|give chase|pursu(e|es|ed|ing|it)|on (your|our|their) heels|they'?re coming|flee(s|ing)?\b|catch (you|us|them)!?)/i],
  ['aim', /\b(bow and arrows?|arrows?|archery|darts?|dartboard|knife[- ]throw\w*|throwing knives?|take aim|hit the (target|bullseye|mark)|bullseye)\b/i],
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
// With reduced motion the needle and marker still move (the game is the motion), but slower and evenly.
const pace = () => (reduced() ? 0.4 : 1);
// A sharp canvas on a phone screen: the backing store follows the screen's pixel density.
function sharp(cv, w, h) {
  const r = Math.min(3, window.devicePixelRatio || 1);
  cv.width = w * r;
  cv.height = h * r;
  cv.style.width = `${w}px`;
  const g = cv.getContext('2d');
  g.setTransform(r, 0, 0, r, 0, 0);
  return g;
}
// Frame-rate independent motion: the step is per 1/60 s, whatever the screen's refresh rate.
function ticker(step) {
  let raf = 0;
  let last = 0;
  const loop = (t) => {
    const dt = last ? Math.min(50, t - last) : 16.67;
    last = t;
    step(dt / 16.67);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(raf);
}

// Riddle answers: compare like with like (case, accents, punctuation, a/an/the, a plural s).
const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s'-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(an?|the) /, '')
    .replace(/s$/, '');

const RIDDLES = [
  { q: 'I run the length of the city, yet never take a step. Trains lean on me all night. What am I?', a: ['rail', 'track', 'railway', 'line'], hint: 'You may be standing near one right now.' },
  { q: 'The more of me you take, the more you leave behind. What am I?', a: ['footstep', 'step'], hint: 'Look down while you walk.' },
  { q: 'I have keys but open no doors, space but no room, and you can enter but not go inside. What am I?', a: ['keyboard'], hint: 'You may be touching one.' },
  { q: 'I speak without a mouth and hear without ears. I have no body, but the wind brings me alive. What am I?', a: ['echo'], hint: 'Shout in a canyon.' },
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
    const a = (Array.isArray(o.a) ? o.a : [o.a]).map((x) => String(x || '').trim()).filter((x) => norm(x));
    if (String(o.q || '').trim() && a.length) return { q: String(o.q).slice(0, 240), a, hint: String(o.hint || '').slice(0, 120) };
  } catch (e) {
    if (signal?.aborted) throw e;
  }
  return RIDDLES[rnd(RIDDLES.length)];
}

// ---------- the games: each fills `box`, speaks through ctx.say, and calls done({ outcome, line }) once ----------
function cards(box, ctx, done) {
  const S = ['♠', '♥', '♦', '♣'];
  const deck = [];
  for (const s of S) for (let r = 1; r <= 13; r++) deck.push({ r, s });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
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
  const SUIT = { '♠': 'spades', '♥': 'hearts', '♦': 'diamonds', '♣': 'clubs' };
  const nm = (c) => ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' })[c.r] || c.r;
  const face = (c, down) => {
    if (down) return '<span class="mg-card down" role="img" aria-label="Face-down card"></span>';
    return `<span class="mg-card${c.s === '♥' || c.s === '♦' ? ' r' : ''}" role="img" aria-label="${nm(c)} of ${SUIT[c.s]}">${nm(c)}<small aria-hidden="true">${c.s}</small></span>`;
  };
  const you = [deck.pop(), deck.pop()];
  const them = [deck.pop(), deck.pop()];
  let over = false;
  const standAt = [16, 17, 18][LVL[ctx.danger] ?? 1];
  box.innerHTML = `<p class="mg-goal">Beat ${esc(ctx.name)} without going over 21</p>
    <div class="mg-row"><span>${esc(ctx.name)}</span><b id="mgT">?</b></div><div class="mg-hand" id="mgTH"></div>
    <div class="mg-row"><span>You</span><b id="mgY"></b></div><div class="mg-hand" id="mgYH"></div>
    <p class="mg-note">The story waits for your hand</p>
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
    if (p > 21) done({ outcome: 'lose', line: `You went over 21 and lost the hand of Twenty-One to ${ctx.name}.` });
    else if (d > 21 || p > d) done({ outcome: 'win', line: `You beat ${ctx.name} at Twenty-One, ${p} to ${d > 21 ? 'a bust' : d}.` });
    else if (p === d) done({ outcome: 'draw', line: `Your hand of Twenty-One against ${ctx.name} ended in a draw at ${p}.` });
    else done({ outcome: 'lose', line: `${ctx.name} won the hand of Twenty-One, ${d} to ${p}.` });
  };
  box.querySelector('#mgHit').onclick = () => {
    const c = deck.pop();
    you.push(c);
    paint();
    ctx.say(`You drew the ${nm(c)} of ${SUIT[c.s]}. You have ${val(you)}.`);
    if (val(you) > 21) end();
  };
  box.querySelector('#mgStand').onclick = end;
  paint();
  ctx.say(`You have ${you.map((c) => `the ${nm(c)} of ${SUIT[c.s]}`).join(' and ')}: ${val(you)}. ${ctx.name} shows the ${nm(them[0])} of ${SUIT[them[0].s]}.`);
}

function dice(box, ctx, done) {
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const res = [];
  box.innerHTML = `<p class="mg-goal">Best of three against ${esc(ctx.name)}</p>
    <div class="mg-dice"><div><span class="mg-die" role="img" id="mgD1"></span><small>You</small></div><div><span class="mg-die" role="img" id="mgD2"></span><small>${esc(ctx.name)}</small></div></div>
    <div class="mg-tally" id="mgTally" aria-hidden="true"><i></i><i></i><i></i></div><p class="mg-note">Roll to start</p>
    <div class="mg-btns"><button type="button" class="mg-b p press" id="mgRoll">Roll</button></div>`;
  const dEl = [box.querySelector('#mgD1'), box.querySelector('#mgD2')];
  const note = box.querySelector('.mg-note');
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
    const said = `You rolled ${a}, ${ctx.name} rolled ${b}.`;
    if (a === b) {
      note.textContent = 'Tie, roll again';
      return ctx.say(`${said} Tie, roll again.`);
    }
    res.push(a > b ? 'w' : 'l');
    box.querySelector('#mgTally').innerHTML = [0, 1, 2].map((i) => `<i class="${res[i] || ''}"></i>`).join('');
    const w = res.filter((x) => x === 'w').length;
    const l = res.length - w;
    note.textContent = a > b ? 'You take this roll' : `${ctx.name} takes this roll`;
    ctx.say(`${said} ${note.textContent}. ${w} to ${l}.`);
    if (w >= 2 || l >= 2) done(w >= 2 ? { outcome: 'win', line: `You beat ${ctx.name} at dice, ${w} rolls to ${l}.` } : { outcome: 'lose', line: `${ctx.name} beat you at dice, ${l} rolls to ${w}.` });
  };
}

// The timing games share a "let a dice roll decide" button for anyone who'd rather not race the clock.
// It goes away once you've started playing, so it can't undo a bad start.
function rollInstead(box, done, win, lose, need) {
  const b = box.querySelector('.mg-easy');
  b.onclick = () => {
    const r = 1 + rnd(20);
    box.querySelector('.mg-note').textContent = `d20 = ${r}`;
    done(r >= need ? { outcome: 'win', line: win + ` (a d20 roll of ${r})` } : { outcome: 'lose', line: lose + ` (a d20 roll of ${r})` });
  };
  return () => (b.hidden = true);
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
    <canvas class="mg-cv" aria-hidden="true"></canvas>
    <div class="mg-pins" aria-hidden="true"><i></i><i></i><i></i></div><p class="mg-note">Three pins. Three misses and someone hears.</p>
    <div class="mg-btns"><button type="button" class="mg-b p press" id="mgTap">Tap</button></div><button type="button" class="mg-easy press">Let a dice roll decide</button>`;
  const g = sharp(box.querySelector('canvas'), 180, 180);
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
  const stop = ticker((k) => {
    if (run) ang += speed * pace() * k;
    draw();
  });
  const hideEasy = rollInstead(box, done, 'You picked the lock', 'You fumbled the lock and made noise', [6, 9, 12][lvl]);
  const paintPins = () => (box.querySelector('.mg-pins').innerHTML = [0, 1, 2].map((i) => `<i class="${pins[i] || ''}"></i>`).join(''));
  box.querySelector('#mgTap').onclick = () => {
    if (!run) return;
    hideEasy();
    const d = Math.atan2(Math.sin(ang - notch), Math.cos(ang - notch));
    const hit = Math.abs(d) < width + 0.04;
    pins.push(hit ? 'ok' : 'miss');
    if (hit) notch = Math.random() * 6.28;
    paintPins();
    const ok = pins.filter((x) => x === 'ok').length;
    const miss = pins.length - ok;
    box.querySelector('.mg-note').textContent = hit ? `Pin set, ${ok} of 3` : `Click. Too early or too late. ${miss} of 3 misses`;
    ctx.say(box.querySelector('.mg-note').textContent);
    if (ok >= 3 || miss >= 3) {
      run = false;
      done(ok >= 3 ? { outcome: 'win', line: 'You picked the lock quietly.' } : { outcome: 'lose', line: 'You fumbled the lock and made enough noise to be heard.' });
    }
  };
  return stop;
}

function riddle(box, ctx, done) {
  let tries = 3;
  const ctl = new AbortController();
  box.innerHTML = `<p class="mg-note">${esc(ctx.name)} is thinking of a riddle…</p>`;
  riddleFor({ conn: ctx.conn, scene: ctx.scene, signal: ctl.signal })
    .then((r) => {
      if (!box.isConnected) return;
      const answers = r.a.map(norm).filter(Boolean);
      box.innerHTML = `<p class="mg-rid">${esc(r.q)}</p><p class="mg-note">3 tries</p>
        <form class="mg-ans"><input class="mg-in" maxlength="40" placeholder="Your answer" autocomplete="off" aria-label="Your answer"><button class="mg-b p press">Answer</button></form>
        ${r.hint ? '<button type="button" class="mg-easy press">Hint (costs a try)</button>' : ''}`;
      const note = box.querySelector('.mg-note');
      const inp = box.querySelector('.mg-in');
      ctx.say(r.q);
      box.querySelector('form').onsubmit = (e) => {
        e.preventDefault();
        const a = norm(inp.value);
        if (!a || tries <= 0) return;
        if (answers.includes(a)) {
          tries = 0;
          note.textContent = 'Correct';
          inp.disabled = true;
          return done({ outcome: 'win', line: `You solved ${ctx.name}'s riddle: the answer was "${r.a[0]}".` });
        }
        tries--;
        inp.value = '';
        note.textContent = tries ? `Not that. ${tries} ${tries === 1 ? 'try' : 'tries'} left` : `No tries left. It was "${r.a[0]}".`;
        ctx.say(note.textContent);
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
          ctx.say(`Hint: ${r.hint}. ${tries} tries left.`);
          h.hidden = true;
          inp.focus();
        };
      setTimeout(() => inp.focus(), 60);
    })
    .catch(() => {});
  return () => ctl.abort();
}

function chase(box, ctx, done) {
  const lvl = LVL[ctx.danger] ?? 1;
  const NAMES = ['left', 'middle', 'right'];
  let lane = 1;
  let obs = [];
  let tick = null;
  let passed = 0;
  let hits = 0;
  box.innerHTML = `<p class="mg-goal">Tap a lane to dodge. Get past 10.</p>
    <div class="mg-track"><button type="button" class="mg-lane" data-l="0" aria-label="Left lane"></button><button type="button" class="mg-lane" data-l="1" aria-label="Middle lane"></button><button type="button" class="mg-lane" data-l="2" aria-label="Right lane"></button><span class="mg-me"></span></div>
    <p class="mg-note">Two hits and they catch you. Arrow keys work too.</p>
    <div class="mg-btns"><button type="button" class="mg-b p press" id="mgGo">Run</button></div><button type="button" class="mg-easy press">Let a dice roll decide</button>`;
  const tr = box.querySelector('.mg-track');
  const me = box.querySelector('.mg-me');
  const move = () => (me.style.left = `${lane * 33.33 + 16.66}%`);
  move();
  tr.querySelectorAll('.mg-lane').forEach((b) => (b.onclick = () => ((lane = +b.dataset.l), move())));
  tr.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    lane = Math.max(0, Math.min(2, lane + (e.key === 'ArrowLeft' ? -1 : 1)));
    move();
    tr.querySelector(`[data-l="${lane}"]`).focus();
  });
  const hideEasy = rollInstead(box, done, 'You got away in the chase', 'You were caught in the chase', [6, 9, 12][lvl]);
  const stop = (r) => {
    clearInterval(tick);
    tick = null;
    obs.forEach((o) => o.el.remove());
    obs = [];
    done(r);
  };
  box.querySelector('#mgGo').onclick = () => {
    if (tick) return;
    box.querySelector('#mgGo').disabled = true;
    hideEasy();
    tr.querySelector(`[data-l="${lane}"]`).focus({ preventScroll: true });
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
              ctx.say(box.querySelector('.mg-note').textContent);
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
        // Something coming: said once, early, so a screen reader user can move in time.
        if (Math.random() < [0.45, 0.55, 0.65][lvl]) {
          const l = rnd(3);
          const el = document.createElement('span');
          el.className = 'mg-obs';
          el.style.left = `${l * 33.33 + 1.66}%`;
          el.style.top = '-16px';
          tr.appendChild(el);
          obs.push({ l, y: 0, el });
          ctx.say(`Coming, ${NAMES[l]}`);
        }
      },
      reduced() ? 720 : [520, 430, 360][lvl]
    );
  };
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
    <canvas class="mg-cv" aria-hidden="true"></canvas><p class="mg-note">Score 0 · 3 shots</p>
    <div class="mg-btns"><button type="button" class="mg-b p press" id="mgShoot">Shoot</button></div><button type="button" class="mg-easy press">Let a dice roll decide</button>`;
  const g = sharp(box.querySelector('canvas'), 260, 110);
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
    // Where each shot landed: cream with a dark edge, readable on every band.
    for (const s of shots) {
      g.fillStyle = '#0A0A0A';
      g.fillRect(s - 3, 35, 6, 40);
      g.fillStyle = '#ECECEC';
      g.fillRect(s - 1.5, 36, 3, 38);
    }
    g.fillStyle = '#ECECEC';
    g.beginPath();
    g.moveTo(pos, 31);
    g.lineTo(pos - 7, 19);
    g.lineTo(pos + 7, 19);
    g.fill();
    g.fillRect(pos - 1, 31, 2, 48);
  };
  const stop = ticker((k) => {
    if (run) {
      pos += dir * [2.6, 3.2, 4][lvl] * pace() * k;
      if (pos > 250) (pos = 250), (dir = -1);
      if (pos < 10) (pos = 10), (dir = 1);
    }
    draw();
  });
  const hideEasy = rollInstead(box, done, `You out-shot ${ctx.name}`, `${ctx.name} out-shot you`, [7, 10, 13][lvl]);
  box.querySelector('#mgShoot').onclick = () => {
    if (!run) return;
    hideEasy();
    shots.push(pos);
    const t = shots.reduce((a, s) => a + pts(s), 0);
    box.querySelector('.mg-note').textContent = `Score ${t} · ${3 - shots.length} shots left`;
    ctx.say(`${pts(pos)} points. ${box.querySelector('.mg-note').textContent}.`);
    if (shots.length >= 3) {
      run = false;
      done(t > toBeat ? { outcome: 'win', line: `You out-shot ${ctx.name}, ${t} to ${toBeat}.` } : t === toBeat ? { outcome: 'draw', line: `You tied ${ctx.name}'s score of ${toBeat}.` } : { outcome: 'lose', line: `${ctx.name} out-shot you, ${toBeat} to ${t}.` });
    }
  };
  return stop;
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
      <div class="mg-end" id="mgEnd" hidden></div>
      <p class="vh" aria-live="polite" id="mgSay"></p>`,
    onMount(s, close) {
      s.classList.add('mg-sheet');
      const box = s.querySelector('#mgBox');
      const endEl = s.querySelector('#mgEnd');
      const sayEl = s.querySelector('#mgSay');
      // One polite live line for everything the game wants heard (cleared first so repeats are re-read).
      const say = (t) => {
        sayEl.textContent = '';
        setTimeout(() => (sayEl.textContent = t), 30);
      };
      const done = (r) => {
        if (result) return;
        result = { ...r, kind: ctx.kind, title: g.title };
        box.querySelectorAll('.mg-btns, .mg-easy').forEach((x) => (x.hidden = true));
        const head = r.outcome === 'win' ? 'You win' : r.outcome === 'draw' ? 'A draw' : 'You lose';
        endEl.hidden = false;
        endEl.innerHTML = `<p class="mg-res ${r.outcome}">${head}</p><p class="mg-line">${esc(r.line)}</p><button type="button" class="mg-b p press mg-back">Back to the story</button>`;
        endEl.querySelector('.mg-back').onclick = () => close();
        say(`${head}. ${r.line}`);
        setTimeout(() => endEl.querySelector('.mg-back')?.focus({ preventScroll: true }), 400);
        endEl.scrollIntoView?.({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
      };
      try {
        stop = PLAY[ctx.kind](box, { ...ctx, say }, done) || null;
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

// The six, to choose from (from ⋯ › Story › Mini-games): a drawn mark and a name each.
export function openGamePicker(ctx) {
  openSheet({
    label: 'Mini-games',
    html: `<h2 class="sheet-title mg-ph" tabindex="-1">Play a mini-game</h2><p class="mg-sub">With ${esc(ctx.name)}. The result goes into the story.</p>
      <div class="mg-pick">${Object.entries(GAMES).map(([k, g]) => `<button type="button" class="mg-tile press" data-g="${k}" aria-label="${esc(g.title)}: ${esc(g.when)}"><svg viewBox="0 0 40 40" width="44" height="44" aria-hidden="true" fill="var(--muted)">${MARK[k]}</svg><b>${esc(g.title)}</b></button>`).join('')}</div>`,
    onMount(s, close) {
      s.querySelectorAll('[data-g]').forEach(
        (b) =>
          (b.onclick = () => {
            close();
            setTimeout(() => openGame({ ...ctx, kind: b.dataset.g }), 260);
          })
      );
    },
  });
}

// What the character is told: the result, to carry on from naturally.
export const gameNote = (r) => `Mini-game result (${r.title}): ${r.line} Continue the scene from this outcome in your next reply, naturally and in character. Do not replay the game.`;
