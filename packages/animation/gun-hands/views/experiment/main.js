import { GunHands, plan } from '@polywar/gun-hands';

const SETS = {
    'rifle-mag': { kind: 'rifle', action: 'auto', cues: [[.15, 'mag-out'], [.55, 'mag-in'], [.85, 'slide']], cycle: false },
    'pistol': { kind: 'pistol', action: 'pistol', cues: [[.15, 'mag-out'], [.55, 'mag-in'], [.85, 'slide']], cycle: false },
    'bolt-clip': { kind: 'rifle', action: 'bolt', cues: [[.1, 'bolt-open'], [.4, 'clip-in'], [.82, 'bolt-close']], cycle: false },
    'bolt-cycle': { kind: 'rifle', action: 'bolt', cues: [[.3, 'bolt-open'], [.33, 'eject'], [.7, 'bolt-close']], cycle: true },
    'lever-rounds': { kind: 'rifle', action: 'lever', cues: [[.1, 'round-in'], [.3, 'round-in'], [.5, 'round-in'], [.7, 'round-in'], [.9, 'round-in']], cycle: false },
    'pump-cycle': { kind: 'rifle', action: 'pump', cues: [[.2, 'bolt-open'], [.23, 'eject'], [.5, 'bolt-close']], cycle: true },
    'break': { kind: 'rifle', action: 'break', cues: [[.1, 'bolt-open'], [.16, 'eject'], [.4, 'round-in'], [.6, 'round-in'], [.85, 'bolt-close']], cycle: false },
};
const $ = s => document.querySelector(s), ctx = $('#c').getContext('2d');
const X = z => 450 + z * 900, Y = y => 220 - y * 900;
let t0 = performance.now();
const frame = now => {
    const set = SETS[$('#kind').value], pistol = set.kind === 'pistol';
    const g = new GunHands({ kind: set.kind, action: set.action, points: pistol ? { grip: [0, 0, .05] } : { grip: [0, 0, .2], fore: [0, .02, -.2], bolt: [.04, .03, .03], eject: [.01, .04, .0] } });
    const p = plan(+$('#stress').value, +$('#seed').value);
    const run = t => set.cycle ? g.cycle(t, set.cues, p) : g.reload(t, set.cues, p);
    const t = ((now - t0) / 1000 / (2.5 * p.rate)) % 1;
    ctx.clearRect(0, 0, 900, 500);
    ctx.fillStyle = '#444';
    if (pistol) ctx.fillRect(X(-.1), Y(.06), .22 * 900, .04 * 900); else ctx.fillRect(X(-.5), Y(.06), 1 * 900, .07 * 900);
    for (const h of [0, 1]) {
        ctx.strokeStyle = h ? '#59f' : '#f93'; ctx.beginPath();
        for (let i = 0; i <= 200; i++) { const a = run(i / 200).hands[h].at; i ? ctx.lineTo(X(a[2]), Y(a[1])) : ctx.moveTo(X(a[2]), Y(a[1])); }
        ctx.stroke();
        const s = run(t).hands[h];
        ctx.fillStyle = s.holds ? '#5f5' : (h ? '#59f' : '#f93');
        ctx.beginPath(); ctx.arc(X(s.at[2]), Y(s.at[1]), s.close < 0 ? 12 : 5 + (1 - s.close) * 6, 0, 7); ctx.fill();
    }
    const s = run(t);
    $('#out').value = ` t ${t.toFixed(2)} · roll ${s.gun.roll.toFixed(2)} pitch ${s.gun.pitch.toFixed(2)} · plan ${JSON.stringify(p)}`;
    requestAnimationFrame(frame);
};
requestAnimationFrame(frame);
