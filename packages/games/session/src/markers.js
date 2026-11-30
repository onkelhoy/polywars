// On-screen markers for points in the world: a label + distance, clamped to the screen edge when behind / off screen.
// `screenMarkers(layer, () => [{ x, y, z, label, color }])`, call `update(camera)` every frame (a session tick).
export function screenMarkers(points, { parent = document.body } = {}) {
    const box = document.createElement('div');
    box.className = 'screen-markers';
    box.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2';
    parent.append(box);
    const els = [];
    return {
        el: box,
        update(camera) {
            const list = points(), m = camera?.worldMatrix;
            while (els.length < list.length) { const e = document.createElement('div'); e.style.cssText = 'position:absolute;transform:translate(-50%,-100%);text-align:center;font:700 13px system-ui;text-shadow:0 1px 2px #000;white-space:nowrap'; box.append(e); els.push(e); }
            els.forEach((e, i) => { e.style.display = i < list.length && m ? 'block' : 'none'; });
            if (!m) return;
            const W = innerWidth, H = innerHeight, t = Math.tan(camera.fov / 2) / (camera.zoom ?? 1), aspect = W / H;
            list.forEach((p, i) => {
                const rx = p.x - m[12], ry = p.y - m[13], rz = p.z - m[14];
                const cx = rx * m[0] + ry * m[1] + rz * m[2], cy = rx * m[4] + ry * m[5] + rz * m[6], cz = rx * m[8] + ry * m[9] + rz * m[10];
                let sx, sy;
                if (cz < -.1) { sx = cx / -cz / (t * aspect); sy = cy / -cz / t; }
                else { const l = Math.hypot(cx, cy) || 1; sx = cx / l * 2; sy = cy / l * 2 - (cz >= -.1 ? 1 : 0); }
                const edge = Math.abs(sx) > .95 || Math.abs(sy) > .9 || cz >= -.1;
                sx = Math.max(-.95, Math.min(.95, sx)); sy = Math.max(-.9, Math.min(.9, sy));
                const d = Math.hypot(rx, rz), e = els[i];
                e.style.left = `${(sx + 1) / 2 * W}px`; e.style.top = `${(1 - sy) / 2 * H}px`;
                e.style.color = p.color ?? '#fff'; e.style.opacity = edge ? .6 : 1;
                e.innerHTML = `<div style="font-size:16px">${p.label ?? ''}</div><div style="font:600 11px system-ui;color:#fff">${d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(1) + ' km'}</div><div style="margin:2px auto 0;width:0;height:0;border:5px solid transparent;border-top-color:currentColor;border-bottom:0"></div>`;
            });
        },
        destroy() { box.remove(); },
    };
}
