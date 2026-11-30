// Kill feed: a small list top right, "killer [weapon] victim", each line fades after `life` s. Reusable (offline bots,
// online players): `const feed = killFeed(); feed.add({ killer, victim, weapon, killerTeam, victimTeam })`.
const TEAM = { allies: '#6af', axis: '#f66' };

/** o: { life = 6 s, max = 6 lines, colors: team -> css colour, parent = document.body } */
export function killFeed(o = {}) {
    const { life = 6, max = 6, colors = TEAM, parent = document.body } = o;
    const box = document.createElement('div');
    box.className = 'killfeed';
    box.style.cssText = 'position:fixed;right:16px;top:14px;display:flex;flex-direction:column;align-items:flex-end;gap:3px;font:600 13px system-ui;color:#fff;pointer-events:none;z-index:3;text-shadow:0 1px 2px #000';
    parent.append(box);
    const name = (n, team) => `<b style="color:${colors[team] ?? '#fff'}">${n ?? '?'}</b>`;
    return {
        el: box,
        /** a kill: { killer, victim, weapon, killerTeam, victimTeam, you (bool: involves the local player, highlighted) } */
        add(k) {
            const row = document.createElement('div');
            row.style.cssText = `padding:2px 8px;border-radius:3px;background:${k.you ? '#fff3' : '#0005'};transition:opacity .8s`;
            row.innerHTML = k.killer ? `${name(k.killer, k.killerTeam)} <span style="opacity:.75;font-weight:400">[${k.weapon ?? '?'}]</span> ${name(k.victim, k.victimTeam)}` : `${name(k.victim, k.victimTeam)} <span style="opacity:.75;font-weight:400">died</span>`;
            box.append(row);
            while (box.children.length > max) box.firstChild.remove();
            setTimeout(() => { row.style.opacity = '0'; setTimeout(() => row.remove(), 900); }, life * 1000);
            return row;
        },
        clear() { box.replaceChildren(); },
        destroy() { box.remove(); },
    };
}
