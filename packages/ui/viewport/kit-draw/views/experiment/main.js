import '@polywar/viewport';
import { Renderer } from '@polywar/renderer';
import { building, DEFAULTS } from '@polywar/building-builder';
import { KitDraw } from '@polywar/kit-draw';

// a field of kit houses (instanced, full matrices, lod, far stand-ins); wall paint per house
const $ = s => document.querySelector(s), demo = $('pw-viewport');
await demo.ready;
const renderer = new Renderer(demo.layer);
const K = 'buildings/modular-village/', BAKED = /^(Cobblestone|Stone_Floor|Stone_Wall_)/;
const path = p => BAKED.test(p) ? `${K}baked/${p}/model` : K + p;
const kit = new KitDraw(renderer, (p, lod) => p.includes('/standin/') || p.includes('/baked/') ? (lod ? undefined : `/assets/models/${p}.glb`) : `/assets/models/${p}${lod ? `.lod${lod}` : ''}.glb`,
    p => p.includes('/standin/') ? 'far' : /(Wall_Prop|Prop_|Accent|Support|Wood_|Chimney)/.test(p) ? 'detail' : 'shell');
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
function place() {
    const n = +$('#n').value, out = [];
    for (let i = 0; i < n * n; i++) {
        const x = (i % n - n / 2) * 14, z = (Math.floor(i / n) - n / 2) * 16, gable = i % 3 === 0;
        const b = building({ ...DEFAULTS, width: [gable ? 6 : 8, gable ? 6 : 8], depth: [gable ? 10 : 6, gable ? 10 : 6], floors: [2, 3], shape: 'rect', exact: true, ridge: gable ? 'gable' : 'along', ground: 'off', props: 'off', windmill: 'off', waterwheel: 'off' }, i + 1);
        const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, z, 1], paint = i % 10;
        for (const p of b.pieces) out.push({ piece: path(p.piece), matrix: mul(m, p.matrix), paint });
        for (const p of b.standin) out.push({ piece: K + p.piece, matrix: mul(m, p.matrix), paint });
    }
    kit.place(out);
}
$('#n').onchange = place;
place();
let frames = 0, clock = 0;
demo.tick = dt => { frames++; clock += dt; if (clock < .5) return; $('#info').value = `${kit.drawn} drawn, ${kit.calls} calls, ${(frames / clock).toFixed(0)} fps`; frames = clock = 0; };
demo.draw = camera => { renderer.begin(camera, [.7, .8, .9, 1]); kit.draw(camera); };
demo.look([-150, 80, 150], [0, 0, 0]);
