// eval for mode-check: walks a test mover over every bridge / tunnel span. node tools/mode-check.mjs /packages/games/explore/views/explore/ 1 "$(cat tools/road-walk.js)"
(() => {
    const s = window.session, w = s.world, M = s.player.mover.constructor, set = s.player.mover.setting, res = {};
    for (const r of w.roads.roads.network.roads) for (const sp of r.spans) {
        if (sp.kind === "ground" || r.class === "rail") continue;
        const i0 = Math.max(0, sp.from - 2), i1 = Math.min(r.points.length - 1, sp.to + 2), a = r.points[i0];
        const m = new M(set); m.place(a[0], a[2], set.ground(a[0], a[2], a[1] + .45));
        let minY = 0, ok = true;
        for (let i = i0 + 1; i <= i1 && ok; i++) {
            const b = r.points[i]; let t = 0;
            for (; t < 10; t += 1 / 30) { const dx = b[0] - m.feet[0], dz = b[2] - m.feet[2], L = Math.hypot(dx, dz); if (L < .6) break; m.update(1 / 30, { x: dx / L * 5, z: dz / L * 5 }); minY = Math.min(minY, m.feet[1] - b[1]); }
            if (t >= 10 || minY < -2) ok = false;
        }
        const k = sp.kind; res[k] ??= { n: 0, fail: 0, ex: [] }; res[k].n++;
        if (!ok) { res[k].fail++; if (res[k].ex.length < 4) res[k].ex.push([r.class, m.feet.map(n => +n.toFixed(1)), +minY.toFixed(1)]); }
    }
    return res;
})()
