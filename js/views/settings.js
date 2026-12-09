import { S, activeConnection, saveSettings, savePersona, personaById, newPersona, savePersonaEntry, setDefaultPersona, deletePersona, snapshot, restore, saveCharacter, newChat, saveChat, isPersistent, storyName } from '../store.js';
import { syncSummary } from './sync.js';
import { soundSheet } from './soundsheet.js';
import { dimSheet, dimSummary } from '../dim.js';
import { readCardFile, exportAllCardsJson } from '../cards.js';
import { startImport } from './import.js';
import { textSummary } from '../textstyle.js';
import { LENGTHS, lengthOf } from '../prompt.js';
import { esc, download, resizeImage } from '../util.js';
import { avatarTile, avatarSVG, PRESETS, PRESET_KEYS } from '../avatar.js';
import { sceneCount } from './scenes.js';
import { GUIDES, findHelp, latestChatId, mark } from '../help.js';
import { ttsSupported, voices, speak } from '../tts.js';
import { refreshAwake, askNotify } from '../device.js';
import { qbtn, title2, topbar, group, row, sw, bindSwitch, field, area, toggleRow, bullet, icon, arrow, tabbar, openSheet, openMenu, toast, confirmSheet } from '../ui.js';

// Import character cards (PNG or JSON) from a file input; used on Home and on Backup.
export async function importCardFiles(input) {
  const added = [];
  for (const f of input.files) {
    try {
      const r = await readCardFile(f);
      for (const ch of [].concat(r)) {
        await saveCharacter(ch);
        await saveChat(newChat(ch.id));
        added.push(ch);
      }
    } catch (err) {
      toast(`${f.name}: ${err.message}`, { kind: 'err', ms: 5000 });
    }
  }
  input.value = '';
  if (added.length === 1) {
    toast(`${added[0].name} imported`);
    location.hash = `#/edit/${added[0].id}`;
  } else if (added.length) {
    toast(`${added.length} characters imported`);
    if (location.hash === '#/' || !location.hash) dispatchEvent(new HashChangeEvent('hashchange'));
  }
}

const MODE_NAMES = { short: 'Short', normal: 'Normal', long: 'Long' };
const styleSummary = () => {
  const rs = S.settings.replyStyle || {};
  const len = lengthOf(rs);
  const l = len.mode === 'custom' ? `Length ${len.level}/10 (up to ${LENGTHS[len.level - 1][1].toLocaleString()} words${rs.cap !== false ? ', hard cap' : ''})` : `${MODE_NAMES[len.mode] || 'Normal'} length`;
  return `${l} · ${rs.person === 'first' ? 'first person' : rs.person === 'third' ? 'third person' : 'point of view as written'}${rs.format === 'written' ? ' · formatting as written' : ''}`;
};
// How characters write: length, point of view and formatting. "Normal" and "As written" leave it to your prompts.
export function replyStyleSheet(onDone) {
  const rs = { person: 'written', format: 'asterisks', ...(S.settings.replyStyle || {}) };
  const len0 = lengthOf(rs);
  rs.length = len0.mode === 'none' ? 'normal' : len0.mode;
  rs.level = len0.level;
  rs.cap = rs.cap !== false;
  const most = (v) => LENGTHS[v - 1][1].toLocaleString();
  const lenText = (v) => `${LENGTHS[v - 1][0]} · up to ${most(v)} words`;
  const capSub = (v, on) => (on ? `Stops at ${most(v)} words and trims back to the last full sentence` : 'Off: the limit is only asked for, and models often run over');
  const pct = (v) => ((v - 1) / 9) * 100;
  const edge = (v) => (sh) => sh.querySelectorAll('[data-lstep]').forEach((b) => (b.disabled = (+b.dataset.lstep < 0 && v <= 1) || (+b.dataset.lstep > 0 && v >= 10)));
  const seg = (name, opts) =>
    `<div class="seg ${opts.length === 3 ? 'three' : 'two'}" role="group" aria-label="${name}">${opts
      .map(([k, b, sub]) => `<button type="button" class="press" data-${name}="${k}" aria-pressed="${rs[name] === k}"><b>${b}</b><span>${sub}</span></button>`)
      .join('')}</div>`;
  const save = () => {
    S.settings.replyStyle = { ...rs };
    saveSettings();
    onDone?.();
  };
  openSheet({
    label: 'Reply style',
    html: `<h2 class="sheet-title">Reply style</h2><p class="sheet-p">Applies to every chat. Normal and As written leave it to your prompts and characters.</p>
      <div class="field"><div class="flabel"><span>Length</span></div>${seg('length', [['short', 'Short', 'Under 60 words'], ['normal', 'Normal', 'As prompted'], ['long', 'Long', '250–400 words'], ['custom', 'Slider', 'Pick 1 to 10']])}</div>
      <div class="field rl" id="rlBox"${rs.length === 'custom' ? '' : ' hidden'}><div class="kr-lbl"><span>Slider</span><b class="num" id="rlNum" aria-hidden="true">${rs.level}</b></div>
        <div class="kr-rng"><button type="button" class="kr-end press" data-lstep="-1" aria-label="Shorter">−</button>
          <span class="kr-track"><span class="kr-rail"><span class="kr-fill" id="rlFill" style="width:${pct(rs.level)}%"></span></span><span class="kr-ticks" aria-hidden="true">${'<i></i>'.repeat(10)}</span><input type="range" id="rlRange" min="1" max="10" step="1" value="${rs.level}" aria-label="Reply length, 1 short to 10 long" aria-valuetext="${rs.level}: ${lenText(rs.level)}"></span>
          <button type="button" class="kr-end press" data-lstep="1" aria-label="Longer">+</button></div>
        <div class="rl-marks" aria-hidden="true"><span style="left:0%">${LENGTHS[0][0]}</span><span style="left:${pct(5)}%">${LENGTHS[4][0]}</span><span style="left:100%">${LENGTHS[9][0]}</span></div>
        <p class="rl-now" id="rlNow">${lenText(rs.level)}</p>
        <div class="trow rl-cap"><div><div class="trow-t">Hard cap</div><div class="trow-s" id="rlCapS">${capSub(rs.level, rs.cap)}</div></div>${sw('rlCap', rs.cap, 'Hard cap')}</div>
        <details class="rl-all"><summary>All 10 levels</summary><div class="rl-list" role="group" aria-label="Pick a level">${LENGTHS.map(([n, max], i) => `<button type="button" class="press" data-lv="${i + 1}" aria-pressed="${rs.level === i + 1}"><b class="num">${i + 1}</b><span>${n}</span><small>up to ${max.toLocaleString()} words</small></button>`).join('')}</div></details>
        <p class="fhint" style="margin-top:6px">The longest levels need a model that can write that much in one reply; the reply’s token room grows to match.</p></div>
      <div class="field" style="margin-top:16px"><div class="flabel"><span>Point of view</span></div>${seg('person', [['written', 'As written', 'Follow the character'], ['third', 'Third', '“She smiles.”'], ['first', 'First', '“I smile.”']])}</div>
      <div class="field" style="margin-top:16px"><div class="flabel"><span>Formatting</span></div>${seg('format', [['asterisks', 'Asterisks', '*Actions*, “speech”'], ['written', 'As written', 'The model’s own style']])}</div>
      <p class="fhint" style="margin-top:10px">Carriage scenes always use a narrator, so point of view applies to one-on-one chats and turns.</p>`,
    onMount(sh) {
      const rng = sh.querySelector('#rlRange');
      const box = sh.querySelector('#rlBox');
      const setLevel = (v) => {
        v = Math.max(1, Math.min(10, v));
        rs.level = v;
        rng.value = v;
        rng.setAttribute('aria-valuetext', `${v}: ${lenText(v)}`);
        sh.querySelector('#rlNum').textContent = v;
        sh.querySelector('#rlFill').style.width = `${pct(v)}%`;
        sh.querySelector('#rlNow').textContent = lenText(v);
        sh.querySelectorAll('[data-lv]').forEach((x) => x.setAttribute('aria-pressed', +x.dataset.lv === v));
        sh.querySelector('#rlCapS').textContent = capSub(v, rs.cap);
        edge(v)(sh);
        save();
      };
      edge(rs.level)(sh);
      bindSwitch(sh.querySelector('#rlCap'), (on) => {
        rs.cap = on;
        sh.querySelector('#rlCapS').textContent = capSub(rs.level, on);
        save();
      });
      rng.addEventListener('input', () => setLevel(+rng.value));
      sh.addEventListener('click', (e) => {
        const st = e.target.closest('[data-lstep]');
        if (st) return setLevel(rs.level + +st.dataset.lstep);
        const lv = e.target.closest('[data-lv]');
        if (lv) return setLevel(+lv.dataset.lv);
        const b = e.target.closest('[data-length],[data-person],[data-format]');
        if (!b) return;
        const key = b.dataset.length ? 'length' : b.dataset.person ? 'person' : 'format';
        rs[key] = b.dataset[key];
        sh.querySelectorAll(`[data-${key}]`).forEach((x) => x.setAttribute('aria-pressed', x === b));
        if (key === 'length') box.hidden = rs.length !== 'custom';
        save();
      });
    },
  });
}

// Depot search (owner pick v46 A): every setting and feature, wherever it lives, with how to get there.
function findHTML(q) {
  const hits = findHelp(q);
  if (!hits.length) return `<p class="search-none">Nothing matches “${esc(q)}”. Try another word, or clear the search to see the Help guides.</p>`;
  const chat = latestChatId();
  const one = (e) => {
    const now = liveVal(e);
    const sub = `<b>${esc(e.where)}</b>${now ? ` · ${esc(now)}` : ''}`;
    const k = hits.indexOf(e);
    if (typeof e.go === 'string') return row({ href: e.go, ic: e.ic, title: mark(e.t, q), sub });
    if (typeof e.go === 'function' && chat) return row({ href: e.go(encodeURIComponent(chat)), ic: e.ic, title: mark(e.t, q), sub: `${sub} · opens in your latest chat` });
    return `<button type="button" class="row press" data-hit="${k}"><span class="row-ic" style="background:var(--plate2);color:var(--cream)">${icon(e.ic, 19)}</span><span class="row-tx"><span class="row-t">${mark(e.t, q)}</span><span class="row-s">${sub}</span></span><span class="row-chev">${icon('chev', 18)}</span></button>`;
  };
  const part = (name, list) => (list.length ? `<h2 class="sec">${name}</h2>${group(...list.map(one))}` : '');
  return part('Settings', hits.filter((e) => e.kind === 'set')) + part('In a chat', hits.filter((e) => e.kind === 'chat')) + part('Help', hits.filter((e) => e.kind === 'guide'));
}
// What a Depot setting is set to now, shown after where it lives (as on its own row).
const onOff = (v) => (v ? 'On' : 'Off');
function liveVal(e) {
  const r = e.go?.row;
  if (r === 'dimRow') return dimSummary();
  if (r === 'styleRow') return styleSummary();
  if (r === 'tAuto') return onOff(S.settings.autoSummary);
  if (r === 'tRecap') return onOff(S.settings.recaps !== false);
  if (r === 'tDrawer') return onOff(S.settings.activity !== 'off');
  if (r === 'tCounter') return onOff(S.settings.showCounter);
  if (r === 'tAdult') return onOff(S.settings.mature);
  if (e.go === '#/text') return textSummary();
  return '';
}
function bindFind(root) {
  const input = root.querySelector('#dq');
  const box = root.querySelector('#dFind');
  const body = root.querySelector('#dBody');
  const count = root.querySelector('#dCount');
  const clear = root.querySelector('#dClear');
  let hits = [];
  const show = () => {
    const q = input.value.trim();
    box.hidden = !q;
    body.hidden = !!q;
    clear.hidden = !q;
    hits = q ? findHelp(q) : [];
    box.innerHTML = q ? findHTML(q) : '';
    // One short line for screen readers instead of the whole list on every keystroke.
    count.textContent = !q ? '' : hits.length ? `${hits.length} result${hits.length === 1 ? '' : 's'} for ${q}` : `Nothing matches ${q}`;
  };
  clear.addEventListener('click', () => ((input.value = ''), show(), input.focus()));
  input.addEventListener('input', show);
  input.addEventListener('keydown', (e) => e.key === 'Escape' && input.value && ((input.value = ''), show()));
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-hit]');
    if (!b) return;
    const h = hits[+b.dataset.hit];
    if (!h) return;
    if (h.go?.row) {
      // A setting on this screen: clear the search, bring the row into view and open or point at it.
      input.value = '';
      show();
      const el = root.querySelector('#' + h.go.row);
      const rowEl = el?.closest('.row') || el;
      if (!rowEl) return;
      rowEl.scrollIntoView({ block: 'center' });
      rowEl.classList.add('d-here');
      setTimeout(() => rowEl.classList.remove('d-here'), 1600);
      // Focus first, so a sheet it opens hands focus back here when it closes.
      el.focus({ preventScroll: true });
      if (el.matches('button.row')) el.click();
      return;
    }
    // In a chat: say where it is (no chat yet, or a menu item with no screen of its own).
    const chat = latestChatId();
    toast(`${h.where} › ${h.t}`, chat ? { action: 'Open my last chat', ms: 7000, onAction: () => (location.hash = `#/chat/${encodeURIComponent(chat)}`) } : { ms: 6000 });
  });
}

const notifyAllowed = () => 'Notification' in window && Notification.permission === 'granted';
const short = (t) => String(t).split(' · ')[0]; // just the state: "Off", "Size 3"
// A row with a switch; the explanation sits behind the small ?
// The Lounge tab opens straight into one character's room, or on everyone (its home).
const loungeMainOf = () => {
  const c = S.settings.loungeMain && S.characters.find((x) => x.id === S.settings.loungeMain && x.lounge?.model);
  return c || null;
};
const loungeSummary = () => (loungeMainOf() ? `${storyName(loungeMainOf())}’s room` : 'Everyone');
function loungeSheet(onDone) {
  const list = S.characters.filter((c) => c.lounge?.model && !c.hidden);
  const cur = loungeMainOf()?.id || '';
  const opt = (id, label, sub) => `<button type="button" role="radio" class="row press" data-id="${esc(id)}" aria-checked="${id === cur}"><span class="row-tx"><span class="row-t">${esc(label)}</span><span class="row-s">${esc(sub)}</span></span>${id === cur ? icon('check', 20) : ''}</button>`;
  openSheet({
    label: 'Lounge opens in',
    html: `<h2 class="sheet-title">Lounge opens in</h2><p class="sheet-p">Pick a character and the Lounge tab takes you straight into their room. The back arrow there shows everyone.</p>
      <div class="group" role="radiogroup" aria-label="Lounge opens in">${opt('', 'Everyone', 'The Lounge home, with everyone’s faces')}${list.map((c) => opt(c.id, `${storyName(c)}’s room`, 'Straight in')).join('')}</div>
      ${list.length ? '' : '<p class="sheet-p">Nobody is in the Lounge yet. Add someone from the Lounge tab.</p>'}`,
    onMount(sheet, close) {
      sheet.querySelectorAll('[data-id]').forEach((b) =>
        b.addEventListener('click', () => {
          S.settings.loungeMain = b.dataset.id;
          saveSettings();
          onDone();
          close();
        })
      );
    },
  });
}
const trow = (ic, label, id, on, desc) => `<div class="row"><span class="row-ic" style="background:var(--plate2);color:var(--cream)">${icon(ic, 19)}</span><span class="row-tx"><span class="row-t">${label}</span></span>${qbtn(label, desc)}${sw(id, on, label)}</div>`;

export function settingsView() {
  const conn = activeConnection();
  const v = ttsSupported ? voices().find((x) => x.voiceURI === S.settings.voiceURI) : null;
  const html = `<div class="screen">
    <div class="d-top">${title2('Depot')}<button type="button" class="rb2 press" id="dSearchBtn" aria-label="Search settings">${icon('search', 22)}</button></div>
    <label class="search d-search" id="dSearchBox" hidden>${icon('search', 20)}<input id="dq" type="search" placeholder="Find a setting or feature" aria-label="Find a setting or feature" autocomplete="off" enterkeyhint="search"><button type="button" class="d-clear press" id="dClear" aria-label="Clear search" hidden>${icon('x', 12)}</button></label>
    <p class="vh" id="dCount" role="status"></p>
    <div id="dFind" class="d-find" hidden></div>
    <div id="dBody">
    <a class="rider q press" href="#/persona" style="margin-top:16px">${avatarTile(S.persona, 62, { radius: 18, rot: -3 })}<span class="nm">${esc(S.persona.name || 'You')}</span>${bullet(arrow(20, '#ECECEC'), '#0A0A0A', '#ECECEC', 44)}</a>
    <h2 class="sec">AI</h2>
    ${group(
      row({ href: '#/connections', ic: 'link', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'Connections', sub: conn ? esc(conn.name) : 'None yet' }),
      row({ href: '#/lore', ic: 'book', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'Lorebook', sub: S.lore.length ? String(S.lore.length) : 'None' }),
      row({ href: '#/prompts', ic: 'file', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'Prompts', sub: S.settings.globalOn ? 'On' : 'Off' })
    )}
    <h2 class="sec">Chat</h2>
    ${group(
      row({ href: '#/text', ic: 'edit', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'Reading text', sub: esc(short(textSummary())) }),
      row({ id: 'dimRow', ic: 'eye', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'Dim mode', sub: `<span id="dimSub">${esc(short(dimSummary()))}</span>` }),
      row({ id: 'styleRow', ic: 'sliders', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'Reply style', sub: `<span id="styleSub">${esc(short(styleSummary()))}</span>` }),
      row({ id: 'soundRow', ic: 'speaker', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'Sound' }),
      trow('spark', 'Auto-summary', 'tAuto', S.settings.autoSummary, 'Long chats are condensed in the background so the story keeps fitting, without sending every message each time.'),
      trow('restart', 'Recap when you come back', 'tRecap', S.settings.recaps !== false, 'After six hours or more away, a short “Previously” appears at the end of the chat. It uses one small Helper request.'),
      trow('bell', 'Activity drawer', 'tDrawer', S.settings.activity !== 'off', 'Story changes and twists collect in a drawer at the side of the chat. Off: they show as lines in the story.'),
      trow('layers', 'Token counter', 'tCounter', S.settings.showCounter, 'Shows the token estimate in the chat’s ⋯ menu and under the chat title.'),
      trow('clock', 'Keep screen on', 'tAwake', S.settings.keepAwake !== false, 'The screen doesn’t turn off while a reply is being written, or while voice mode is on.'),
      trow('bell', 'Tell me when it replies', 'tNotify', !!S.settings.notifyReplies && notifyAllowed(), 'A notification when a reply is ready and you’re in another app. It shows who replied, not what they said.'),
      ttsSupported
        ? row({ id: 'voiceRow', ic: 'user', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'Voice', sub: `<span id="voiceName">${esc(v?.name || 'Browser default')}</span>` })
        : ''
    )}
    <h2 class="sec">Lounge</h2>
    ${group(row({ id: 'loungeRow', ic: 'pin', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'Lounge opens in', sub: `<span id="loungeSub">${esc(loungeSummary())}</span>` }))}
    <h2 class="sec">Content</h2>
    ${group(
      trow('shield', '18+ content', 'tAdult', S.settings.mature, 'Characters can write explicit adult scenes, if your AI provider allows them. Characters are always adults. When off, stories fade to black.')
    )}
    <h2 class="sec">Data</h2>
    ${group(row({ href: '#/scenes', ic: 'layers', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'Scenes', sub: (() => { const n = sceneCount(); return n ? String(n) : ''; })() }), row({ href: '#/sync', ic: 'refresh', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'Sync', sub: esc(syncSummary()) }), row({ href: '#/backup', ic: 'box', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'Backup and cards', sub: S.settings.lastBackup ? `Last backup ${new Date(S.settings.lastBackup).toLocaleDateString()}` : 'No backup yet' }))}
    <h2 class="sec">Help</h2>
    ${group(...GUIDES.map((g) => row({ href: `#/help/${g.id}`, ic: g.ic, title: esc(g.t) })))}
    <div id="aboutBox" hidden><div class="note" style="margin-top:18px">${icon('shield', 18)}<span>${isPersistent() ? (S.settings.sync?.connected ? 'Saved in this browser and synced to your own Google Drive. Nothing goes to a server of ours.' : 'Everything is saved in this browser only. Nothing goes to a server of ours.') : 'This browser is blocking storage (private mode?), so changes will be lost when you close the tab.'}</span><p class="small"><a class="press" href="#/drift-check" style="text-decoration:underline">Drift check (preview)</a></p></div>
    <p class="credits">Faces: Open Peeps by Pablo Stanley (CC0). Icons: Phosphor (MIT). Platform train: OpenMoji high-speed train, recoloured (CC BY-SA 4.0).</p></div>
    ${group(row({ id: 'aboutRow', ic: 'shield', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'About and privacy' }))}
    </div>
  </div>${tabbar('settings')}`;
  return {
    html,
    depth: 0,
    mount(root) {
      bindFind(root);
      const dq = root.querySelector('#dq');
      const dBox = root.querySelector('#dSearchBox');
      root.querySelector('#dSearchBtn').addEventListener('click', () => {
        dBox.hidden = false;
        dq.focus();
      });
      dq.addEventListener('blur', () => setTimeout(() => !dq.value && (dBox.hidden = true), 150));
      root.querySelector('#aboutRow')?.addEventListener('click', () => openSheet({ label: 'About and privacy', html: `<h2 class="sheet-title">About and privacy</h2><div class="about-sheet">${root.querySelector('#aboutBox').innerHTML}</div>` }));
      root.querySelector('#soundRow')?.addEventListener('click', () => soundSheet());
      root.querySelector('#loungeRow')?.addEventListener('click', () => loungeSheet(() => (root.querySelector('#loungeSub').textContent = loungeSummary())));
      root.querySelector('#dimRow')?.addEventListener('click', () => dimSheet({ onChange: () => (root.querySelector('#dimSub').textContent = short(dimSummary())) }));
      root.querySelector('#styleRow')?.addEventListener('click', () => replyStyleSheet(() => (root.querySelector('#styleSub').textContent = short(styleSummary()))));
      const tAdult = root.querySelector('#tAdult');
      bindSwitch(tAdult, async (on) => {
        if (on) {
          const ok = await confirmSheet({
            title: 'Are you 18 or older?',
            body: 'Turning this on lets characters write explicit adult scenes, if your AI provider allows them, and unlocks Mature details in the Character Builder. Characters are always adults. You can turn it off any time.',
            ok: 'I’m 18 or older, turn it on',
          });
          if (!ok) return tAdult.setAttribute('aria-checked', 'false');
          S.settings.ageConfirmedAt = Date.now();
        }
        S.settings.mature = on;
        await saveSettings();
        toast(on ? '18+ content is on' : '18+ content is off. Stories fade to black.');
      });
      bindSwitch(root.querySelector('#tAuto'), (x) => ((S.settings.autoSummary = x), saveSettings()));
      bindSwitch(root.querySelector('#tRecap'), (x) => ((S.settings.recaps = x), saveSettings()));
      bindSwitch(root.querySelector('#tDrawer'), (x) => ((S.settings.activity = x ? 'drawer' : 'off'), saveSettings()));
      bindSwitch(root.querySelector('#tCounter'), (x) => ((S.settings.showCounter = x), saveSettings()));
      bindSwitch(root.querySelector('#tAwake'), (x) => ((S.settings.keepAwake = x), saveSettings(), refreshAwake()));
      bindSwitch(root.querySelector('#tNotify'), async (x) => {
        const el = root.querySelector('#tNotify');
        if (x) {
          const got = await askNotify();
          if (got !== 'granted') {
            el.setAttribute('aria-checked', 'false');
            return toast(got === 'unsupported' ? 'This browser can’t show notifications.' : 'Notifications are blocked for Chatbox. Allow them in the phone’s settings for Chrome (or the Chatbox app), then try again.', { ms: 7000 });
          }
        }
        S.settings.notifyReplies = x;
        saveSettings();
      });
      root.querySelector('#voiceRow')?.addEventListener('click', (e) => {
        const list = voices().filter((x) => /^en|^id/i.test(x.lang)).slice(0, 14);
        const all = list.length ? list : voices().slice(0, 14);
        openMenu(e.currentTarget, [
          { icon: 'check', label: 'Browser default', on: () => pick(null) },
          ...all.map((x) => ({ icon: 'speaker', label: `${x.name} (${x.lang})`, on: () => pick(x) })),
        ]);
        function pick(x) {
          S.settings.voiceURI = x?.voiceURI || '';
          saveSettings();
          root.querySelector('#voiceName').textContent = x?.name || 'Browser default';
          speak('Hello! This is how I sound.');
        }
      });
    },
  };
}

// Everyone you can play. The default is used in every chat that hasn't picked someone else.
export function personasView() {
  const used = (id) => [...S.chats.values()].filter((c) => c.personaId === id).length;
  const card = (p) => {
    const def = p.id === S.persona.id;
    const n = used(p.id);
    const about = p.about?.trim().slice(0, 60);
    const sub = def ? about || 'Used in every chat' : [n ? `In ${n} chat${n === 1 ? '' : 's'}` : 'Not in any chat yet', about].filter(Boolean).join(' · ');
    return `<a class="rider prow press" href="#/persona/${p.id}">${avatarTile(p, 56, { radius: 16, rot: -3 })}<span class="nm">${esc(p.name || 'You')}<small>${esc(sub)}</small></span>${def ? '<span class="def-chip">Default</span>' : ''}${icon('chev', 20)}</a>`;
  };
  const html = `<div class="screen no-tab">
    ${topbar({ back: '#/settings', right: `<a class="ibtn yellow press" href="#/persona/new" aria-label="New persona">${icon('plus')}</a>` })}
    ${title2('Riders', 'Your personas')}
    <p class="lore-intro">Each chat uses your default persona unless you pick another from the chat's menu.</p>
    <div class="plist">${S.personas.map(card).join('')}</div>
    <a class="dashed press" href="#/persona/new" style="margin-top:12px">${icon('plus', 20)}New persona</a>
  </div>`;
  return { html, depth: 1 };
}

export function personaView(id = S.persona.id) {
  const isNew = id === 'new';
  const src = isNew ? newPersona() : personaById(id);
  if (!src) return null;
  const d = structuredClone(src);
  const wasDefault = !isNew && d.id === S.persona.id;
  let makeDefault = wasDefault;
  const html = `<div class="screen no-tab">
    ${topbar({ back: '#/persona', title: isNew ? 'New persona' : 'Persona', right: !isNew && S.personas.length > 1 ? `<button type="button" class="ibtn press" id="delP" aria-label="Delete persona">${icon('trash')}</button>` : '' })}
    <div class="stack" style="gap:16px">
      <div class="pcard">
        <span class="deco">${arrow(170, '#0A0A0A', 90)}</span>
        <div class="top"><button type="button" class="avbtn press" id="avBtn" aria-label="Change picture"><span id="pAv">${avatarTile(d, 96, { radius: 26, rot: -3 })}</span><span class="cam">${icon('cam', 18)}</span></button><span id="pBullet">${bullet(esc((d.name || 'Y')[0].toUpperCase()), d.color || '#065BFE', null, 44)}</span></div>
        <div class="who"><span id="pName">${esc(d.name || 'You')}</span><small>How characters see you</small></div>
      </div>
      ${field('pNameIn', 'Name', d.name, { ph: 'What characters call you', attrs: 'maxlength="40" autocomplete="off"' })}
      ${area('pAbout', 'About you', d.about, { rows: 4, ph: 'A quiet student who studies at the cafe by the window…', right: '<span class="counter" id="pCount"></span>' })}
      <div class="${wasDefault ? 'locked-row' : ''}">${toggleRow('tDefault', 'Default persona', wasDefault ? 'This is your default. To change it, open another persona and make it the default.' : 'Make this who you are in every chat that hasn’t picked someone else.', makeDefault)}</div><div>
      ${toggleRow('tEvery', 'Tell characters about me', 'Send your name and description with each reply.', d.useEverywhere)}</div>
    </div>
    <div class="sticky-cta"><button type="button" class="btn-primary press" id="saveBtn"><span>${isNew ? 'Add persona' : 'Save persona'}</span>${arrow(30)}</button></div>
  </div>`;
  return {
    html,
    depth: 1,
    mount(root) {
      const $ = (s) => root.querySelector(s);
      const cnt = () => ($('#pCount').textContent = `${$('#pAbout').value.length.toLocaleString()} / 1,000`);
      cnt();
      $('#pNameIn').addEventListener('input', (e) => {
        d.name = e.target.value;
        $('#pName').textContent = d.name || 'You';
        $('#pBullet').innerHTML = bullet(esc((d.name || 'Y')[0].toUpperCase()), d.color || '#065BFE', null, 44);
      });
      $('#pAbout').addEventListener('input', (e) => ((d.about = e.target.value), cnt()));
      bindSwitch($('#tEvery'), (v) => (d.useEverywhere = v));
      // The default can't be switched off here; another persona takes over by becoming the default.
      if (wasDefault) $('#tDefault').setAttribute('aria-disabled', 'true');
      else bindSwitch($('#tDefault'), (v) => (makeDefault = v));
      $('#delP')?.addEventListener('click', async () => {
        if (wasDefault) return toast('This is your default. Make another persona the default first.', { kind: 'err' });
        const n = [...S.chats.values()].filter((c) => c.personaId === d.id).length;
        if (!(await confirmSheet({ title: `Delete ${esc(d.name || 'this persona')}?`, body: n ? `${n} chat${n === 1 ? '' : 's'} will switch to your default persona.` : 'No chats use this persona.', ok: 'Delete', danger: true }))) return;
        await deletePersona(d.id);
        toast('Persona deleted');
        location.hash = '#/persona';
      });
      $('#avBtn').addEventListener('click', () =>
        openSheet({
          label: 'Picture',
          html: `<h2 class="sheet-title">Your picture</h2><div class="grid3" id="pg">${PRESET_KEYS.map((k) => `<button type="button" class="pick press" data-p="${k}" aria-pressed="${!d.avatarImage && d.preset === k}"><span class="thumb">${avatarSVG(k, 120, 'happy', d.color || '#065BFE')}</span><span class="nm">${PRESETS[k].name}</span></button>`).join('')}</div><label class="btn-primary plate press" style="margin-top:16px;cursor:pointer"><span>Upload an image</span>${icon('upload', 22)}<input type="file" accept="image/*" id="upl" class="vh"></label>`,
          onMount(s, close) {
            s.querySelector('#pg').addEventListener('click', (e) => {
              const b = e.target.closest('[data-p]');
              if (!b) return;
              d.preset = b.dataset.p;
              d.avatarImage = null;
              $('#pAv').innerHTML = avatarTile(d, 96, { radius: 26, rot: -3 });
              close();
            });
            s.querySelector('#upl').addEventListener('change', async (e) => {
              const f = e.target.files[0];
              if (!f) return;
              d.avatarImage = await resizeImage(f, 512);
              $('#pAv').innerHTML = avatarTile(d, 96, { radius: 26, rot: -3 });
              close();
            });
          },
        })
      );
      $('#saveBtn').addEventListener('click', async () => {
        d.name = d.name.trim();
        if (!d.name && S.personas.length > (isNew ? 0 : 1)) return toast('Give this persona a name so you can tell them apart.', { kind: 'err' });
        await savePersonaEntry(d);
        if (makeDefault && !wasDefault) await setDefaultPersona(d.id);
        toast(isNew ? 'Persona added' : 'Persona saved');
        location.hash = '#/persona';
      });
    },
  };
}

export function backupView() {
  const kb = Math.max(1, Math.round(new Blob([JSON.stringify(snapshot())]).size / 1024));
  const html = `<div class="screen no-tab">
    ${topbar({ back: '#/settings', title: 'Backup and cards' })}
    <div class="stack">
      <button type="button" class="exitsign press" id="exportAll"><span class="big">Export<span>everything</span></span>${arrow(78, '#FFFFFF', 135)}<span class="sz num">${kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB'}</span></button>
      <div style="display:flex;justify-content:space-between;padding:0 4px" class="small"><span>${S.settings.lastBackup ? 'Last backup ' + new Date(S.settings.lastBackup).toLocaleString() : 'No backup yet'}</span><span>Chats, cards, settings</span></div>
      ${toggleRow('tKeys', 'Include API keys', 'Off by default. Turn on only for a copy you keep to yourself.', S.settings.includeKeysInBackup)}
      <div class="note">${icon('shield', 18)}<span>Everything lives only in this browser. Clearing site data erases it, so export a backup now and then.</span></div>
      <div><div class="hrow"><h2 class="h">Restore</h2></div>
        <label class="drop" id="drop">${bullet(arrow(18, '#0A0A0A', -45), '#FDCD15', '#0A0A0A', 40)}<b>Drop a backup file here</b><span class="pill">Choose file</span><input type="file" accept=".json,application/json" id="restoreIn" class="vh"></label></div>
      <div><div class="hrow"><h2 class="h">Character cards</h2></div>
        ${group(
          `<label class="row press" style="cursor:pointer"><span class="row-ic" style="background:var(--plate2);color:var(--cream)">${icon('upload', 19)}</span><span class="row-tx"><span class="row-t">Import a card</span><span class="row-s">PNG or JSON from other sites</span></span><span class="row-chev">${icon('chev', 18)}</span><input type="file" accept=".zip,.png,.json,application/zip,image/png,application/json" id="cardIn" class="vh" multiple></label>`,
          row({ id: 'exportCards', ic: 'download', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'Export all cards', sub: 'Every character in one JSON file' })
        )}
        <p class="fhint">To export one character as a PNG card, open it and use the export button.</p>
      </div>
      ${toggleRow('tRemind', 'Remind me weekly', 'A small banner on Home when a backup is due', S.settings.remindBackup)}
    </div>
  </div>`;
  return {
    html,
    depth: 1,
    mount(root) {
      const $ = (s) => root.querySelector(s);
      bindSwitch($('#tKeys'), (v) => ((S.settings.includeKeysInBackup = v), saveSettings()));
      bindSwitch($('#tRemind'), (v) => ((S.settings.remindBackup = v), saveSettings()));
      $('#exportAll').addEventListener('click', async () => {
        const data = snapshot({ includeKeys: S.settings.includeKeysInBackup });
        download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `chatbox-backup-${new Date().toISOString().slice(0, 10)}.json`);
        S.settings.lastBackup = Date.now();
        await saveSettings();
        toast(S.settings.includeKeysInBackup ? 'Backup downloaded, with API keys' : 'Backup downloaded (API keys left out)');
      });
      $('#exportCards').addEventListener('click', () => download(exportAllCardsJson(), 'chatbox-cards.json'));

      async function doRestore(file) {
        let data;
        try {
          data = JSON.parse(await file.text());
        } catch {
          return toast('That file is not valid JSON.', { kind: 'err' });
        }
        if (data?.app !== 'chatbox') return toast('That is not a Chatbox backup. To add a character, use Import a card.', { kind: 'err' });
        const n = (data.characters || []).length;
        if (!(await confirmSheet({ title: 'Replace everything?', body: `This backup has ${n} character${n === 1 ? '' : 's'}. Restoring replaces all chats, characters and settings in this browser.`, ok: 'Restore', danger: true }))) return;
        try {
          await restore(data);
          toast('Backup restored');
          location.hash = '#/';
        } catch (e) {
          toast(e.message, { kind: 'err' });
        }
      }
      $('#restoreIn').addEventListener('change', (e) => e.target.files[0] && doRestore(e.target.files[0]));
      const drop = $('#drop');
      ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => (e.preventDefault(), drop.classList.add('over'))));
      ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('over')));
      drop.addEventListener('drop', (e) => {
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (f) doRestore(f);
      });

      $('#cardIn').addEventListener('change', (e) => (startImport([...e.target.files]), (e.target.value = '')));
    },
  };
}
