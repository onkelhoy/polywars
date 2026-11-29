// White star on a blue disc (US style) on vehicles: a flat decal mesh drawn with the car. Where: vehicle.json
// `insignia: [{ at: [x, y, z], side: 'top' | 'left' | 'right', size }]` (local, size = radius m); else a guess per kind
// (planes: top of both wings, jeeps: the hood). Rough first pass: geometry, not a texture.
import { MeshBuilder, upload } from '@papit/game-mesh';

const BLUE = '#1d2f6b', WHITE = '#e8e6dc';

function decal() {
    const b = new MeshBuilder(), tri = (a, c, d, col) => { b.triangle(a, c, d, col); b.triangle(a, d, c, col); };
    const n = 20;
    for (let i = 0; i < n; i++) {
        const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
        tri([0, 0, 0], [Math.cos(a0), 0, Math.sin(a0)], [Math.cos(a1), 0, Math.sin(a1)], BLUE);
    }
    // the star: 5 points, inner radius .38, a hair above the disc
    const y = .004, pt = k => { const a = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? .38 : .95; return [Math.cos(a) * r, y, Math.sin(a) * r]; };
    for (let k = 0; k < 10; k++) tri([0, y, 0], pt(k), pt(k + 1), WHITE);
    return b.build();
}

function guess(spec) {
    const s = spec.size ?? [2, 2, 4];
    if (spec.kind === 'plane' && spec.wing) {
        const t = spec.wing.tips, r = Math.min(.9, spec.wing.span * .06);
        return t.map(p => ({ at: [p[0] * .7, p[1] + .04, p[2] + .1], side: 'top', size: r }));
    }
    if (!spec.kind || spec.kind === 'car') return [{ at: [0, s[1] * .55, -s[2] * .3], side: 'top', size: .32 }];
    return [];
}

export function insignia({ gl, renderer }) {
    const mesh = upload(gl, decal()), out = new Float32Array(16);
    const place = (m, { at, side = 'top', size = .4 }) => {
        // local frame of the decal: its y = the face normal
        const S = size, f = side === 'left' ? [[0, 1, 0], [-1, 0, 0], [0, 0, 1]] : side === 'right' ? [[0, -1, 0], [1, 0, 0], [0, 0, 1]] : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
        for (let c = 0; c < 3; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = (m[r] * f[c][0] + m[4 + r] * f[c][1] + m[8 + r] * f[c][2]) * S;
        for (let r = 0; r < 4; r++) out[12 + r] = m[r] * at[0] + m[4 + r] * at[1] + m[8 + r] * at[2] + m[12 + r];
        return out;
    };
    return {
        /** with the car's draw matrix `m` (dents included) */
        draw(c, m) {
            if (c.dead || c.enemy) return;
            c.insignia ??= c.spec.insignia ?? guess(c.spec);
            for (const d of c.insignia) renderer.draw(mesh, place(m, d));
        },
    };
}
