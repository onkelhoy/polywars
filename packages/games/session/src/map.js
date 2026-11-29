// The map (rough first pass): the world from above on a canvas, shaded heights, sea, roads, towns, military sites,
// you (arrow) + whatever the mode marks (`marks()`: [{ x, z, color, r, label }]). `toggle()` shows / hides it.
const PX = 512;

export function worldMap(s, { marks = () => [] } = {}) {
    const { terrain, world, player } = s, SIZE = terrain.options.size, H = terrain.options.height ?? 1, SEA = (terrain.options.sea ?? 0) * H;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PX;
    canvas.style.cssText = 'position:fixed;left:50%;top:50%;width:min(80vmin,720px);height:min(80vmin,720px);transform:translate(-50%,-50%);border:2px solid #fff8;border-radius:6px;display:none;z-index:3;pointer-events:none;box-shadow:0 4px 24px #0008';
    document.body.append(canvas);
    const ctx = canvas.getContext('2d');
    const px = x => (x / SIZE + .5) * PX;
    // the land, once: heights shaded by slope (light from the north west)
    let base;
    function bake() {
        const img = ctx.createImageData(PX, PX), step = SIZE / PX;
        for (let j = 0; j < PX; j++) for (let i = 0; i < PX; i++)
        {
            const x = (i + .5) * step - SIZE / 2, z = (j + .5) * step - SIZE / 2, h = terrain.groundAt(x, z);
            const shade = Math.max(-1, Math.min(1, (terrain.groundAt(x - step, z - step) - h) / step * 1.5));
            const k = (j * PX + i) * 4;
            let c;
            if (h < SEA) c = [70, 110, 150];
            else { const t = Math.min(1, (h - SEA) / Math.max(1, H * .6)); c = [110 + t * 90, 140 + t * 50, 80 + t * 90]; }
            const l = 1 + shade * .35;
            img.data[k] = c[0] * l; img.data[k + 1] = c[1] * l; img.data[k + 2] = c[2] * l; img.data[k + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
        ctx.lineCap = 'round';
        for (const r of world.roads?.roads?.network?.roads ?? [])
        {
            ctx.strokeStyle = r.class === 'rail' ? '#333' : r.class === 'highway' ? '#f4e2b0' : '#d9c9a0';
            ctx.lineWidth = r.class === 'highway' ? 2 : r.class === 'path' ? .6 : 1.2;
            ctx.beginPath();
            r.points.forEach(([x, , z], i) => i ? ctx.lineTo(px(x), px(z)) : ctx.moveTo(px(x), px(z)));
            ctx.stroke();
        }
        ctx.fillStyle = '#8a5a44';
        for (const t of world.settlements ?? []) { const c = t.site ?? t.center ?? t; if (c.x === undefined) continue; ctx.beginPath(); ctx.arc(px(c.x), px(c.z), Math.max(3, (t.radius ?? c.radius ?? 60) / SIZE * PX), 0, Math.PI * 2); ctx.fill(); }
        ctx.strokeStyle = '#556'; ctx.lineWidth = 1.5;
        for (const m of world.military ?? []) { const a = m.layout.area; ctx.strokeRect(px(a.x) - 4, px(a.z) - 4, 8, 8); }
        base = ctx.getImageData(0, 0, PX, PX);
    }
    function draw() {
        if (!base) bake();
        ctx.putImageData(base, 0, 0);
        for (const m of marks())
        {
            ctx.fillStyle = m.color ?? '#fff'; ctx.beginPath(); ctx.arc(px(m.x), px(m.z), m.r ?? 4, 0, Math.PI * 2); ctx.fill();
            if (m.label) { ctx.fillStyle = '#fff'; ctx.font = '11px system-ui'; ctx.fillText(m.label, px(m.x) + 6, px(m.z) - 6); }
        }
        // you: an arrow along the view (forward = -sin yaw, -cos yaw)
        const f = player.mover.feet, yaw = player.yaw ?? 0, x = px(f[0]), z = px(f[2]);
        ctx.save(); ctx.translate(x, z); ctx.rotate(-yaw);
        ctx.fillStyle = '#ff3'; ctx.strokeStyle = '#000'; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 6); ctx.lineTo(0, 3); ctx.lineTo(-6, 6); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
    }
    let open = false, clock = 0;
    s.tick(dt => { if (open && (clock -= dt) <= 0) { clock = .25; draw(); } });
    return {
        canvas,
        get open() { return open; },
        toggle(on = !open) { open = on; canvas.style.display = open ? 'block' : 'none'; if (open) { clock = 0; draw(); } },
        draw,
    };
}
