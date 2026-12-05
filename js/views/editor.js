import { S, character, blankCharacter, takeDraft, saveCharacter, deleteCharacter, setHidden, getChat, connection, LINE_COLORS, newChat, saveChat } from '../store.js';
import { ttsSupported, voices } from '../tts.js';
import { voiceSheet } from './voicesheet.js';
import { esc, resizeImage, originalImage, download, slug, motion } from '../util.js';
import { avatarTile, avatarSVG, PRESETS, PRESET_KEYS, EXPRESSIONS } from '../avatar.js';
import { windowSheet, soundsLikeName } from '../scenepicker.js';
import { exportCardPng, exportCardJson } from '../cards.js';
import { openCardPage, cardPageOf } from '../cardpage.js';
import { blueprintHTML, bindBlueprint } from './blueprint-ui.js';
import { castSectionHTML, bindCast } from './castedit.js';
import { topbar, ibtn, field, area, group, row, toggleRow, bindSwitch, bullet, icon, arrow, openSheet, openMenu, toast, confirmSheet } from '../ui.js';

const winLabel = (d) => `${d.win === 'sign' ? 'Sign only' : 'Card picture'} · sounds like ${soundsLikeName(d.scene).toLowerCase()}`;

const COLOR_NAMES = { '#2EAA67': 'Green', '#FB4DAA': 'Pink', '#FE6500': 'Orange', '#B8ACFE': 'Lilac', '#065BFE': 'Blue', '#12A5A5': 'Teal', '#5BC2F2': 'Sky', '#8A5530': 'Brown', '#ECECEC': 'Silver' };

export function editorView(id) {
  const isNew = id === 'new';
  const fromDraft = isNew ? takeDraft() : null;
  const src = isNew ? fromDraft || blankCharacter() : character(id);
  if (!src) return null;
  const d = structuredClone(src);
  let autoLetter = !d.line.letter || d.line.letter === (d.name?.[0] || '').toUpperCase();

  const exprRow = () =>
    d.avatarImage
      ? `<p class="fhint" style="margin:0">Expressions work with the drawn avatars. Uploaded pictures stay the same in every mood.</p>`
      : `<div style="display:flex;justify-content:space-between">${EXPRESSIONS.map(
          (x, i) => `<span style="display:flex;flex-direction:column;align-items:center;gap:8px;animation:popIn .4s var(--out) ${0.04 * i}s both">${avatarTile(d, 74, { expr: x, radius: 20 })}<span class="small" style="text-transform:capitalize">${x}</span></span>`
        ).join('')}</div>`;

  const voiceLabel = () => {
    const v = d.voice;
    const name = v?.uri ? voices().find((x) => x.voiceURI === v.uri)?.name || (voices().length ? 'Not on this device (default used)' : 'Saved voice') : 'Default (narrator)';
    return v && (v.pitch !== 1 || v.rate !== 1) ? `${name} · pitch ${(+v.pitch).toFixed(1)} · speed ${(+v.rate).toFixed(1)}` : name;
  };
  const connLabel = () => {
    const c = d.connectionId && connection(d.connectionId);
    return c ? `${esc(c.name || c.provider)} · ${esc(c.model)}` : 'Use the active connection';
  };

  const heroPic = () => (d.avatarImage ? `<img class="ed-pic" src="${esc(d.avatarImage)}" alt="">` : avatarTile(d, 150, { radius: 36 }));
  const html = `<div class="screen no-tab ed-screen">
    ${topbar({
      back: isNew ? '#/' : `#/chat/${d.id}`,
      backIcon: 'x',
      backLabel: 'Close without saving',
      title: isNew ? 'New character' : 'Character card',
      right: isNew ? '' : ibtn('download', 'Export this card', { id: 'exportBtn' }),
    })}
    <div class="ed-hero">
      <button type="button" class="avbtn ed-av press" id="avBtn" aria-label="Change picture"><span id="heroAv">${heroPic()}</span><span class="cam">${icon('cam', 19)}</span></button>
      <span id="heroBullet" class="ed-bullet">${bullet(esc(d.line.letter || '?'), d.line.color, null, 40, 'box-shadow:0 0 0 4px var(--bg)')}</span>
      <div class="ed-id">
        ${field('fName', 'Name', d.name, { ph: 'Their name', attrs: 'maxlength="80" autocomplete="off"' })}
        ${field('fTag', 'Tagline', d.tagline, { ph: 'A few words', attrs: 'maxlength="80" autocomplete="off"' })}
      </div>
    </div>
    <div class="stack ed-list" style="gap:10px">
      ${cardPageOf(d) ? `<button type="button" class="ed-d ed-page press" id="cardPg"><span class="ed-k">Card page</span><span class="ed-v">${cardPageOf(d).made ? 'From the saved card' : 'The creator’s write-up'}</span></button>` : ''}
      ${castSectionHTML(d)}
      <details class="ed-d" id="dTags"><summary><span class="ed-k">Tags</span><span class="ed-v" id="sTags"></span></summary><div class="ed-b">
        ${field('fTags', 'Tags', (d.tags || []).join(', '), { ph: 'Female, Magical, Romance', attrs: 'maxlength="200" autocomplete="off"' })}
        ${field('fTagName', 'Name on speech tags', d.tagName || '', { ph: 'Empty: their name', attrs: 'maxlength="40" autocomplete="off"' })}
        ${d.callAs ? field('fCall', 'Name in the story', d.callAs, { ph: 'What the story calls them', attrs: 'maxlength="60" autocomplete="off"' }) : ''}
      </div></details>
      <details class="ed-d" id="dLine"><summary><span class="ed-k">Line</span><span class="ed-v"><span class="ed-dot" id="sLine"></span></span></summary><div class="ed-b">
        <div style="display:flex;gap:12px;align-items:center">
          <input class="input" id="fLetter" value="${esc(d.line.letter)}" maxlength="2" aria-label="Line letter" style="width:64px;text-align:center;font-weight:800;font-size:20px;flex:none">
          <div class="swatches" id="swatches" role="group" aria-label="Line colour">${LINE_COLORS.map((c) => `<button type="button" class="swatch press" data-c="${c}" aria-label="${COLOR_NAMES[c] || c}" title="${COLOR_NAMES[c] || c}" aria-pressed="${c === d.line.color}">${bullet('', c, null, 32)}</button>`).join('')}</div>
        </div>
      </div></details>
      <details class="ed-d" id="dBp"><summary><span class="ed-k">Blueprint</span><span class="ed-v">Write it for me</span></summary><div class="ed-b">${blueprintHTML(d)}</div></details>
      <details class="ed-d" id="dFirst"><summary><span class="ed-k">First message</span><span class="ed-v" id="sFirst"></span></summary><div class="ed-b">
        ${area('fFirst', 'First message', d.firstMessage, { rows: 3, ph: 'How they open the chat. *Actions* go in asterisks.' })}
        ${d.greetings?.length ? `<p class="fhint">Plus ${d.greetings.length} more opening${d.greetings.length === 1 ? '' : 's'} from the imported card. In a new chat, swipe the first message to pick one.</p>` : ''}
      </div></details>
      <details class="ed-d" id="dChat"><summary><span class="ed-k">In chat</span><span class="ed-v">Window, connection, voice</span></summary><div class="ed-b">
        <div id="exprSec"${d.avatarImage ? ' hidden' : ''}><div class="hrow"><h2 class="h">Expressions</h2></div><div id="exprRow">${exprRow()}</div></div>
        ${group(
          row({ id: 'sceneRow', lead: `<span class="row-ic" style="overflow:hidden;background:var(--plate2)" id="sceneThumb">${icon('image', 19)}</span>`, title: 'Window', sub: `<span id="sceneName">${winLabel(d)}</span>` }),
          row({ id: 'connRow', ic: 'link', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'Connection', sub: `<span id="connName">${connLabel()}</span>` }),
          ...(ttsSupported ? [row({ id: 'voiceRowE', ic: 'speaker', bc: 'var(--plate2)', fc: 'var(--cream)', title: 'Voice', sub: `<span id="voiceNameE">${esc(voiceLabel())}</span>` })] : [])
        )}
        <div>${toggleRow('tGlobal', 'Use global prompt', 'Turn off to send only this card', d.useGlobal !== false)}${toggleRow('tStream', 'Stream replies', 'Words appear as they are written', d.stream !== false)}</div>
      </div></details>
      ${isNew ? '' : `<div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap"><button type="button" class="btn-text press" id="hideBtn">${icon(d.hidden ? 'eye' : 'eyeoff', 18)}${d.hidden ? 'Show on Lines' : 'Hide character'}</button><button type="button" class="btn-text danger press" id="delBtn">${icon('trash', 18)}Delete character</button></div>`}
    </div>
    <div class="sticky-cta">${`<button type="button" class="btn-primary press" id="saveBtn"><span>${isNew ? 'Create character' : 'Save character'}</span>${arrow(30)}</button>`}</div>
  </div>`;

  // Voice: which of the phone's voices reads this character, at what pitch and speed.
  function $voiceHook(root) {
    root.querySelector('#voiceRowE')?.addEventListener('click', () =>
      voiceSheet(d, {
        onSave: (v) => {
          d.voice = v;
          root.querySelector('#voiceNameE').textContent = voiceLabel();
        },
      })
    );
  }
  function mount(root) {
    root.querySelector('#cardPg')?.addEventListener('click', (e) => openCardPage({ name: d.name, picture: d.avatarImage, ...cardPageOf(d), back: e.currentTarget, cast: d.narrator ? d.cast || [] : [] }));
    $voiceHook(root);
    // Arriving with a character written from a picture: start at the name.
    if (fromDraft) setTimeout(() => root.querySelector('#fName')?.focus(), 350);
    const $ = (s) => root.querySelector(s);
    // A character written from a picture isn't saved yet: leaving asks first.
    const pristine = fromDraft ? '' : JSON.stringify(d);
    let leaving = false;
    root.querySelector('.topbar a').addEventListener('click', async (e) => {
      if (leaving || JSON.stringify(d) === pristine) return;
      e.preventDefault();
      const href = e.currentTarget.getAttribute('href');
      if (!(await confirmSheet({ title: 'Discard your changes?', body: isNew ? 'This character has not been created yet.' : `Your edits to ${esc(d.name || 'this character')} have not been saved.`, ok: 'Discard', danger: true }))) return;
      leaving = true;
      location.hash = href;
    });
    const paintBullet = () => ($('#heroBullet').innerHTML = bullet(esc(d.line.letter || (d.name?.[0] || '?').toUpperCase()), d.line.color, null, 40, 'box-shadow:0 0 0 4px var(--bg)'));
    const paintAv = () => {
      $('#heroAv').innerHTML = heroPic();
      motion($('#heroAv').firstElementChild, [{ opacity: 0.4 }, { opacity: 1 }], { duration: 320, easing: 'cubic-bezier(.16,1,.3,1)' });
      $('#exprRow').innerHTML = exprRow();
      $('#exprSec').hidden = !!d.avatarImage;
    };
    const count = () => {
      const n = $('#fPersona').value.length;
      const c = $('#cPersona');
      c.textContent = `${n.toLocaleString()} / 50,000`;
      c.classList.toggle('over', n > 50000);
    };
    count();
    // Each pill shows what is inside it.
    const sums = () => {
      const t = (d.tags || []).join(', ');
      $('#sTags').textContent = t || 'None';
      const f = (d.firstMessage || '').trim().replace(/\s+/g, ' ');
      $('#sFirst').textContent = f ? f.slice(0, 28) + (f.length > 28 ? '…' : '') : 'None';
      $('#sLine').style.background = d.line.color;
    };
    sums();
    root.addEventListener('input', () => setTimeout(sums, 0));
    root.addEventListener('click', () => setTimeout(sums, 0));

    $('#fCall')?.addEventListener('input', (e) => (d.callAs = e.target.value));
    $('#fName').addEventListener('input', (e) => {
      d.name = e.target.value;
      if (autoLetter) {
        d.line.letter = (d.name.trim()[0] || '').toUpperCase();
        $('#fLetter').value = d.line.letter;
      }
      paintBullet();
    });
    $('#fLetter').addEventListener('input', (e) => {
      d.line.letter = e.target.value.toUpperCase();
      e.target.value = d.line.letter;
      autoLetter = !d.line.letter;
      paintBullet();
    });
    $('#fTag').addEventListener('input', (e) => (d.tagline = e.target.value));
    // What the name tag over their lines says (empty: their name; a narrator with no one named: no tag).
    $('#fTagName').addEventListener('input', (e) => (d.tagName = e.target.value.slice(0, 40)));
    // The people a card plays (Edit › Cast). Two or more make it a narrator that keeps each of them
    // (own colour, Bonds, Diary, picture face).
    const castUI = bindCast(root, d, {
      onChange: () => {
        if (!$('#fTag').matches(':focus')) $('#fTag').value = d.tagline;
      },
    });
    // Arriving from a chat (Who's who › Edit in the cast): that person's sheet.
    let want = null; // set by Who's who › Edit in the cast
    try {
      want = sessionStorage.getItem('castOpen');
      sessionStorage.removeItem('castOpen');
    } catch {}
    if (want) setTimeout(() => castUI.open(want), 380);
    addEventListener('hashchange', castUI.stop, { once: true });
    // Tags, comma-separated: shown on the Lines cards and used by Lines › Filters.
    $('#fTags').addEventListener('input', (e) => (d.tags = [...new Set(e.target.value.split(',').map((t) => t.trim()).filter(Boolean))].slice(0, 12)));
    $('#fPersona').addEventListener('input', (e) => ((d.persona = e.target.value), count()));
    bindBlueprint(root, d, {
      onName(n) {
        d.name = n || '';
        $('#fName').value = d.name;
        if (autoLetter) {
          d.line.letter = (d.name.trim()[0] || '').toUpperCase();
          $('#fLetter').value = d.line.letter;
        }
        paintBullet();
      },
    });
    $('#fFirst').addEventListener('input', (e) => (d.firstMessage = e.target.value));
    $('#swatches').addEventListener('click', (e) => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      d.line.color = b.dataset.c;
      root.querySelectorAll('.swatch').forEach((x) => x.setAttribute('aria-pressed', x === b));
      motion(b.firstElementChild, [{ transform: 'scale(.85)' }, { transform: 'scale(1)' }], { duration: 240, easing: 'cubic-bezier(.16,1,.3,1)' });
      paintBullet();
      paintAv();
    });
    bindSwitch($('#tGlobal'), (v) => (d.useGlobal = v));
    bindSwitch($('#tStream'), (v) => (d.stream = v));

    $('#avBtn').addEventListener('click', () =>
      openSheet({
        label: 'Picture',
        html: `<h2 class="sheet-title">Picture</h2><p class="sheet-p">Pick a drawn avatar (it changes expression with the mood) or upload your own image.</p>
        <div class="grid3" id="pgrid">${PRESET_KEYS.map((k) => `<button type="button" class="pick press" data-p="${k}" aria-pressed="${!d.avatarImage && d.preset === k}"><span class="thumb">${avatarSVG(k, 120, 'happy', d.line.color)}<span class="check"><span class="bullet" style="width:24px;height:24px;background:var(--yellow);color:var(--bg)">${icon('check', 13)}</span></span></span><span class="nm">${PRESETS[k].name}</span></button>`).join('')}</div>
        <div class="stack" style="margin-top:18px;gap:10px"><label class="btn-primary plate press" style="cursor:pointer"><span>Upload an image</span>${icon('upload', 22)}<input type="file" accept="image/*" id="upl" class="vh"></label>${d.avatarImage ? `<button type="button" class="btn-text danger press" id="rmImg" style="align-self:center">${icon('trash', 18)}Remove uploaded image</button>` : ''}</div>`,
        onMount(s, close) {
          s.querySelector('#pgrid').addEventListener('click', (e) => {
            const b = e.target.closest('[data-p]');
            if (!b) return;
            d.preset = b.dataset.p;
            d.avatarImage = null;
            paintAv();
            close();
          });
          s.querySelector('#upl').addEventListener('change', async (e) => {
            const f = e.target.files[0];
            if (!f) return;
            try {
              d.avatarImage = await originalImage(f);
              paintAv();
              close();
            } catch {
              toast('That image could not be read.', { kind: 'err' });
            }
          });
          s.querySelector('#rmImg')?.addEventListener('click', () => {
            d.avatarImage = null;
            paintAv();
            close();
          });
        },
      })
    );

    $('#sceneRow').addEventListener('click', () =>
      windowSheet({
        value: { win: d.win, scene: d.scene },
        pic: d.avatarImage,
        name: d.name || 'this character',
        letter: d.line?.letter,
        color: d.line?.color || '#0A0A0A',
        onSave(v) {
          Object.assign(d, { win: v.win, scene: v.scene });
          $('#sceneName').textContent = winLabel(d);
        },
      })
    );


    $('#connRow').addEventListener('click', (e) =>
      openMenu(e.currentTarget, [
        { icon: 'check', label: 'Use the active connection', on: () => ((d.connectionId = null), ($('#connName').innerHTML = connLabel())) },
        ...S.connections.map((c) => ({ icon: 'link', label: `${c.name || c.provider} · ${c.model}`, on: () => ((d.connectionId = c.id), ($('#connName').innerHTML = connLabel())) })),
      ])
    );

    $('#exportBtn')?.addEventListener('click', (e) =>
      openMenu(e.currentTarget, [
        { icon: 'image', label: 'Export as PNG card', on: async () => download(await exportCardPng(d), slug(d.name) + '.card.png') },
        { icon: 'file', label: 'Export as JSON', on: () => download(exportCardJson(d), slug(d.name) + '.card.json') },
      ])
    );

    // Hide: off Platform and Lines with all their chats; Platform › ⋯ › Grid view › Hidden brings them back.
    $('#hideBtn')?.addEventListener('click', async () => {
      // Changes only the saved character's hidden flag; whatever is being edited here stays.
      const flip = async (on) => {
        await setHidden('char', d.id, on);
        d.hidden = on || undefined;
        const b = $('#hideBtn');
        if (b) b.innerHTML = `${icon(on ? 'eye' : 'eyeoff', 18)}${on ? 'Show on Lines' : 'Hide character'}`;
      };
      const on = !character(d.id)?.hidden;
      await flip(on);
      toast(on ? `${d.name || 'Character'} hidden · find them in Platform › ⋯ › Grid view › Hidden` : `${d.name || 'Character'} is back on Lines`, on ? { ms: 6500, action: 'Undo', onAction: () => flip(false) } : {});
    });

    $('#delBtn')?.addEventListener('click', async () => {
      if (!(await confirmSheet({ title: `Delete ${esc(d.name)}?`, body: 'This removes the character and the whole chat. It cannot be undone.', ok: 'Delete', danger: true }))) return;
      await deleteCharacter(d.id);
      toast(`${d.name} deleted`);
      location.hash = '#/';
    });

    $('#saveBtn').addEventListener('click', async () => {
      d.name = d.name.trim();
      if (!d.name) {
        $('#fName').focus();
        motion($('#fName'), [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], { duration: 260 });
        return toast('Give your character a name.');
      }
      // A person still being read from the card: wait for them, so what the card says is saved too.
      if (castUI.busy().length) {
        toast(`Still reading the card for ${castUI.busy().join(', ')}…`);
        $('#saveBtn').classList.add('busy');
        await castUI.settle();
        $('#saveBtn').classList.remove('busy');
      }
      if (!d.line.letter) d.line.letter = d.name[0].toUpperCase();
      d.tagline = d.tagline.trim();
      await saveCharacter(d);
      if (isNew) await saveChat(newChat(d.id));
      else {
        // If the chat has not started, refresh its opening line.
        const chat = await getChat(d.id);
        if (!chat.messages.some((m) => m.role === 'user')) {
          const fresh = newChat(d.id, chat.id);
          fresh.notes = chat.notes;
          await saveChat(fresh, false);
        }
      }
      location.hash = `#/chat/${d.id}`;
    });
  }

  return { html, depth: isNew ? 1 : 2, mount };
}
