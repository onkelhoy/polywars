// Warfare "know what to do" (12.9): intro card, kill feed (s.feed, shared with the online versus), area markers on
// screen (letter + distance, colour by owner), "Area B captured" banner, the objective line.
import { introCard, killFeed, screenMarkers } from '@polywar/session';

const COLOR = { axis: '#f55', allies: '#5af' };
export const letter = i => String.fromCharCode(65 + i);

export function brief(s, fight) {
    const { player, hud } = s;
    const intro = s.intro = introCard({ title: 'warfare', goal: 'Take the enemy areas, hold yours. A side with no tickets or no areas loses.', keys: [['WASD', 'move · shift run'], ['click', 'fire · R reload'], ['M', 'map with the areas'], ['E', 'planes / doors']] });
    const feed = s.feed = killFeed();
    fight.onkill = k => feed.add(k);
    // banner: big, short, middle top
    const banner = document.createElement('div');
    banner.style.cssText = 'position:fixed;left:50%;top:22%;transform:translateX(-50%);font:800 28px system-ui;letter-spacing:.06em;color:#fff;text-shadow:0 2px 6px #000;pointer-events:none;opacity:0;transition:opacity .4s;z-index:3;text-transform:uppercase';
    document.body.append(banner);
    let bannerFor = 0;
    fight.onnews = text => {
        const m = /^(.*) taken by the (\w+)$/.exec(text), i = m ? fight.areas.findIndex(a => a.name === m[1]) : -1;
        banner.textContent = i >= 0 ? `Area ${letter(i)} ${m[2] === 'allies' ? 'captured' : 'lost'} · ${m[1]}` : text;
        banner.style.color = m ? COLOR[m[2]] : '#fff'; banner.style.opacity = '1'; bannerFor = 3.5;
    };
    const marks = s.marks = screenMarkers(() => fight.areas.map((a, i) => ({ x: a.x, y: s.ground(a.x, a.z) + 6, z: a.z, label: letter(i), color: COLOR[a.owner] })));
    const near = () => { const f = player.mover.feet; return (list) => list.reduce((b, x) => !b || Math.hypot(x.x - f[0], x.z - f[2]) < Math.hypot(b.x - f[0], b.z - f[2]) ? x : b, undefined); };
    s.tick(dt => {
        if ((bannerFor -= dt) <= 0) banner.style.opacity = '0';
        marks.el.style.display = s.map?.open ? 'none' : 'block';
        marks.update(s.layer.camera);
        const t = fight.tickets, held = fight.areas.filter(a => a.owner === 'allies').length;
        const target = near()(fight.areas.filter(a => a.owner !== 'allies')), ti = fight.areas.indexOf(target);
        hud.goal.value = (target ? `Capture the ${target.name} (${letter(ti)})` : 'Hold every area') + `: ${held} of ${fight.areas.length} areas held · tickets ${t.allies} / ${t.axis}`;
    });
    // first play: the card
    let shown = false;
    s.tick(() => { if (!shown) { shown = true; intro.show(); } });
    return { intro, feed, marks, banner };
}
