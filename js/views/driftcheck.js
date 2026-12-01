// Depot › About › Drift check (preview): measures your own long chats and shows where a voice changed.
// Read-only. It runs on this phone and changes nothing.
import { S, character, personaFor } from '../store.js';
import { checkChat } from '../drift.js';
import { esc } from '../util.js';
import { topbar, title2, icon } from '../ui.js';

export function driftCheckView() {
  const html = `<div class="screen no-tab">
    ${topbar({ back: '#/settings' })}
    ${title2('Drift check')}
    <p class="lead dc-lead">Looks at your long one-character chats and shows where a character's replies stopped sounding like their first ones. Runs on this phone. Nothing is sent or saved.</p>
    <div id="dcBody"><button type="button" class="btn-primary press" id="dcRun"><span>Check my chats</span>${icon('search', 22)}</button></div>
  </div>`;
  return {
    html,
    depth: 2,
    mount(root) {
      root.querySelector('#dcRun').addEventListener('click', () => {
        const body = root.querySelector('#dcBody');
        body.innerHTML = '<p class="dc-lead">Checking…</p>';
        setTimeout(() => {
          const out = [];
          let tooShort = 0;
          for (const chat of S.chats.values()) {
            const c = character(chat.characterId);
            if (!c) continue; // one-character chats only
            const user = personaFor(chat)?.name?.trim() || '';
            const r = checkChat(chat, user);
            if (!r) {
              tooShort++;
              continue;
            }
            out.push({ chat, c, r });
          }
          out.sort((a, b) => (b.r.flagged ? 1 : 0) - (a.r.flagged ? 1 : 0) || b.r.offCount - a.r.offCount);
          const fl = out.filter((x) => x.r.flagged).length;
          body.innerHTML =
            `<p class="dc-sum">${out.length} long chat${out.length === 1 ? '' : 's'} checked, <b>${fl}</b> flagged. ${tooShort} shorter than 12 replies skipped.</p>` +
            out
              .map(
                ({ chat, c, r }) => `<a class="dc-card press" href="#/chat/${esc(chat.id)}"><div class="dc-h"><b>${esc(c.name)}</b><span>${r.flagged ? `Flagged at reply ${r.flagged.at}` : 'Steady'}</span></div>
              <div class="dc-m">${r.replies} replies · ${r.offCount} looked off${r.flagged ? ` · ${esc(r.flagged.reasons.join(', '))}` : ''}</div>
              <div class="dc-q"><small>Early</small>${esc(r.early)}</div><div class="dc-q"><small>${r.flagged ? 'When flagged' : 'Latest'}</small>${esc(r.late)}</div></a>`
              )
              .join('') +
            (out.length ? '' : '<p class="dc-lead">No chat is long enough yet (it needs at least 12 replies from one character).</p>');
        }, 50);
      });
    },
  };
}
