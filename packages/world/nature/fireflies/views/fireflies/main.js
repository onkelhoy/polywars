import '@polywar/viewport';
import { Renderer } from '@polywar/renderer';
import { MeshBuilder, upload } from '@papit/game-mesh';
import { Matrix4 } from '@papit/matrix';
import { Glow } from '@polywar/light';
import { Fireflies } from '@polywar/fireflies';

const $ = s => document.querySelector(s);
const demo = $('pw-viewport');
await demo.ready;
const gl = demo.gl, renderer = new Renderer(demo.layer);
const ground = (x, z) => Math.sin(x * .05) * Math.cos(z * .06) * 2;
const road = (x, z) => Math.abs(z - 10) < 3;
const size = 120, n = 120, b = new MeshBuilder();
const at = (i, j) => { const x = -size / 2 + i * size / n, z = -size / 2 + j * size / n; return [x, ground(x, z), z]; };
for (let i = 0; i < n; i++) for (let j = 0; j < n; j++)
{
    const x = -size / 2 + (i + .5) * size / n, z = -size / 2 + (j + .5) * size / n;
    b.quad(at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), at(i, j), road(x, z) ? '#3a3937' : '#2c3d24');
}
const mesh = upload(gl, b.build()), identity = Matrix4.create();
let flies = new Fireflies({ ground, allowed: (x, z) => !road(x, z) });
const glow = new Glow(demo.layer, { size: .12, intensity: 1 });
demo.walking = { ground, colliders: () => [], slope: 40 };
demo.look([0, 2, 14], [0, 1, 0]);
$('#walk').onclick = () => { demo.mode = 'walk'; };
for (const i of document.querySelectorAll('input')) { i.nextElementSibling.textContent = i.value; i.addEventListener('input', () => i.nextElementSibling.textContent = i.value); }
$('#count').onchange = e => { flies = new Fireflies({ ground, allowed: (x, z) => !road(x, z), count: +e.target.value }); };
let last = performance.now();
demo.draw = camera => {
    const now = performance.now(), dt = Math.min(.1, (now - last) / 1000); last = now;
    const e = camera.worldPosition;
    flies.night = +$('#night').value;
    flies.update(dt, [e.x ?? e[0], e.y ?? e[1], e.z ?? e[2]]);
    $('#info').value = `${flies.list.length} lit`;
    renderer.begin(camera, [.03, .04, .07, 1]);
    renderer.draw(mesh, identity);
    glow.draw(camera, flies);
};
