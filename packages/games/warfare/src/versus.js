// Online warfare extras (12.11): Tab scoreboard (kills, deaths, team), player kill feed (session killFeed), name tags over
// teammates (all players in free-for-all), and a share box (code + link to copy) for the host.
import { killFeed } from '@polywar/session';

const COLOR = { allies: '#6af', axis: '#f66' };

/** s: the session (needs s.link); returns a part for s.add (draw: name tags) */
export function versus(s, feed = killFeed()) {
    const link = s.link;
    link.onKill(k => feed.add({ killer: k.killerName, victim: k.victimName, weapon: k.weapon, killerTeam: k.killerTeam, victimTeam: k.victimTeam, you: k.you }));
    // scoreboard
    const board = document.createElement('div');
    board.className = 'scoreboard';
    board.style.cssText = 'position:fixed;left:50%;top:12%;transform:translateX(-50%);min-width:420px;display:none;padding:14px 18px;z-index:5;color:#f3efe4;font:14px system-ui;background:rgba(22,28,24,.55);backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.22);border-radius:12px;box-shadow:0 12px 40px #0006';
    document.body.append(board);
    const row = (cells, head) => `<tr style="${head ? 'opacity:.6;font-size:12px;text-transform:uppercase;letter-spacing:.1em' : ''}">${cells.map((c, i) => `<td style="padding:3px 10px;${i ? 'text-align:right' : ''}">${c}</td>`).join('')}</tr>`;
    const show = () => {
        const list = [...link.scores.entries()].sort((a, b) => b[1].kills - a[1].kills || a[1].deaths - b[1].deaths);
        board.innerHTML = `<div style="display:flex;justify-content:space-between;margin-bottom:8px"><b style="letter-spacing:.12em">SCOREBOARD · ${link.ffa ? 'FREE-FOR-ALL' : 'TEAMS'}</b>
            <span>code <b>${link.game.code}</b> <button data-copy style="margin-left:6px;cursor:pointer;background:#d9b45a;border:0;border-radius:4px;padding:2px 8px;font-weight:600">copy link</button></span></div>
            <table style="border-collapse:collapse;width:100%">${row(['player', 'team', 'kills', 'deaths'], true)}${list.map(([id, p]) =>
                row([`<b style="color:${COLOR[p.team] ?? '#fff'}">${p.name}</b>${id === link.me ? ' (you)' : ''}`, link.ffa ? '-' : p.team ?? '…', p.kills, p.deaths])).join('')}</table>`;
    };
    board.addEventListener('click', e => { if (e.target.closest('[data-copy]')) navigator.clipboard?.writeText(link.share).then(() => e.target.textContent = 'copied'); });
    addEventListener('keydown', e => { if (e.key === 'Tab') { e.preventDefault(); show(); board.style.display = 'block'; } });
    addEventListener('keyup', e => { if (e.key === 'Tab') board.style.display = 'none'; });
    // share box for the host: a few seconds at the start, again with Tab
    if (link.host) { show(); board.style.display = 'block'; setTimeout(() => board.style.display = 'none', 8000); }
    // name tags
    const tags = new Map();
    const tag = id => { let el = tags.get(id); if (!el) { el = document.createElement('div'); el.style.cssText = 'position:fixed;transform:translate(-50%,-100%);font:600 12px system-ui;text-shadow:0 1px 2px #000;pointer-events:none;z-index:2;white-space:nowrap'; document.body.append(el); tags.set(id, el); } return el; };
    const draw = view => {
        const v = view?.viewMatrix, p = view?.projectionMatrix;
        for (const [id, el] of tags) if (!link.others.has(id)) { el.remove(); tags.delete(id); }
        if (!v || !p) return;
        for (const [id, o] of link.others) {
            const el = tag(id), mate = link.ffa || (o.team && o.team === link.team);
            if (o.dead || o.at[1] < -900 || !(mate || link.ffa)) { el.style.display = 'none'; continue; }
            const w = clip(p, v, [o.at[0], o.at[1] + 2.1, o.at[2]]);
            if (!w || w[2] < 0) { el.style.display = 'none'; continue; }
            el.style.display = 'block';
            el.style.left = `${(w[0] * .5 + .5) * innerWidth}px`; el.style.top = `${(.5 - w[1] * .5) * innerHeight}px`;
            el.style.color = link.ffa ? '#fff' : COLOR[o.team] ?? '#fff';
            el.textContent = o.name ?? id;
        }
    };
    return { draw, board, feed, show };
}

/** world point -> NDC [x, y, depth 0..] via column-major projection * view, null behind */
function clip(p, v, [x, y, z]) {
    const vx = v[0] * x + v[4] * y + v[8] * z + v[12], vy = v[1] * x + v[5] * y + v[9] * z + v[13], vz = v[2] * x + v[6] * y + v[10] * z + v[14], vw = v[3] * x + v[7] * y + v[11] * z + v[15];
    const cx = p[0] * vx + p[4] * vy + p[8] * vz + p[12] * vw, cy = p[1] * vx + p[5] * vy + p[9] * vz + p[13] * vw, cw = p[3] * vx + p[7] * vy + p[11] * vz + p[15] * vw;
    if (cw <= .01) return null;
    return [cx / cw, cy / cw, cw];
}
