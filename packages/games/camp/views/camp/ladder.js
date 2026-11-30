// A ladder in the camp (@polywar/mover climb mode): a 4 m lookout platform near the spawn with a ladder up its
// front. E near the foot / top grabs it, W / S climb, E / Space lets go. Rung 7 is broken: climbing onto it you fall.
import { MeshBuilder, upload } from '@papit/game-mesh';
import { Matrix4 } from '@papit/matrix';

export function ladders({ gl, renderer, range, player, at }) {
    const H = 4, ground = range.ground(at[0], at[2]), yaw = 0, SP = .3, BROKEN = [7];
    // the platform: 2.4 x 2.4 m deck on four posts, the ladder on its +z side (you face -z climbing)
    const deck = { kind: 'box', name: 'Ladder deck', min: [at[0] - 1.2, ground + H - .15, at[2] - 1.2], max: [at[0] + 1.2, ground + H, at[2] + 1.2], surface: 'wood' };
    range.addSolid(deck);
    const b = new MeshBuilder(), wood = '#7a5a3a', dark = '#5b4129';
    b.box(wood, { at: [0, H - .075, 0], scale: [2.4, .15, 2.4] });
    for (const [x, z] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) b.box(dark, { at: [x, (H - .15) / 2, z], scale: [.12, H - .15, .12] });
    // rails + rungs (a gap where the broken one is: a stub left on one side)
    const lz = 1.35;
    for (const x of [-.25, .25]) b.box(dark, { at: [x, H / 2 + .3, lz], scale: [.06, H + .6, .06] });
    for (let i = 1; i * SP < H; i++)
        if (BROKEN.includes(i)) b.box(wood, { at: [-.19, i * SP, lz], scale: [.12, .04, .04] });
        else b.box(wood, { at: [0, i * SP, lz], scale: [.5, .04, .04] });
    const mesh = upload(gl, b.build()), matrix = Matrix4.create([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, at[0], ground, at[2], 1]);
    const ladder = { at: [at[0], ground, at[2] + lz + .35], top: ground + H, yaw, spacing: SP, broken: BROKEN };
    const m = player.mover;
    const near = () => {
        const f = m.feet, d = Math.hypot(f[0] - ladder.at[0], f[2] - ladder.at[2]);
        const top = Math.abs(f[1] - ladder.top) < .3 && Math.hypot(f[0] - at[0], f[2] - (at[2] + 1)) < .7;
        return (d < .8 && f[1] < ground + .5) || top ? (top ? 'top' : 'foot') : '';
    };
    addEventListener('keydown', e => {
        const k = e.key.toLowerCase();
        if (m.ladder && (k === 'e' || k === ' ')) { m.release(); return; }
        if (k !== 'e' || m.ladder) return;
        const n = near();
        if (!n) return;
        m.grab(ladder);
        if (n === 'top') { m.climbed = H - .4; }
    });
    // hands on the rungs above, feet on the ones below while climbing (player body IK, `limbs`); index 0 = right (+x, facing -z)
    const rz = at[2] + lz;
    const before = player.setting.limbs;
    player.setting.limbs = () => {
        const r = m.ladder === ladder && m.rungs();
        if (!r) return before?.();
        const side = [.2, -.2];
        return {
            hands: side.map((x, i) => ({ at: [at[0] + x, r.hands[i] + .02, rz + .05], axis: [1, 0, 0], palm: [0, 0, -1] })),
            elbows: side.map(x => [Math.sign(x) * .7, -.6, .3]),
            feet: side.map((x, i) => [at[0] + x * .7, r.feet[i] + .03, rz + .1]),
            knees: side.map((x, i) => [at[0] + x, r.feet[i] + .5, rz - .4]),
        };
    };
    return {
        ladder,
        prompt: () => m.ladder ? `W / S climb · E let go${m.rungs() ? '' : ''}` : near() ? 'E  climb the ladder' : '',
        update() {
            if (!m.ladder) return;
            const k = n => player.input?.key(n) ? 1 : 0;
            m.climb = k('w') - k('s');
        },
        draw() { renderer.draw(mesh, matrix); },
    };
}
