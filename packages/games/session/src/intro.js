// Intro card: a mode's goal in one line + a few key controls, shown on play; click / any key closes it, "?" shows it again.
// `introCard({ title, goal, keys: [[key, what], ...] })` -> { show(), hide(), el }
export function introCard({ title = '', goal = '', keys = [], parent = document.body } = {}) {
    const card = document.createElement('div');
    card.className = 'intro-card';
    card.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);min-width:320px;max-width:460px;padding:20px 26px;background:#11161bcc;backdrop-filter:blur(8px);border:1px solid #fff3;border-radius:10px;color:#eee;font:14px system-ui;z-index:5;display:none;box-shadow:0 8px 30px #0008';
    card.innerHTML = `<div style="font:700 13px system-ui;letter-spacing:.2em;text-transform:uppercase;opacity:.6">${title}</div>
<div style="font:600 20px system-ui;margin:6px 0 14px">${goal}</div>
${keys.map(([k, w]) => `<div style="margin:5px 0"><kbd style="display:inline-block;min-width:22px;padding:1px 7px;margin-right:10px;border:1px solid #fff6;border-radius:4px;text-align:center;font:600 12px monospace">${k}</kbd>${w}</div>`).join('')}
<div style="margin-top:14px;opacity:.55;font-size:12px">click or any key to start · <b>?</b> shows this again</div>`;
    parent.append(card);
    let open = false;
    const hide = () => { if (!open) return; open = false; card.style.display = 'none'; };
    const show = () => { open = true; card.style.display = 'block'; };
    addEventListener('keydown', e => { if (e.key === '?') { open ? hide() : show(); return; } if (open && e.key !== 'Shift') hide(); });
    addEventListener('mousedown', () => hide());
    return { el: card, show, hide, get open() { return open; } };
}
