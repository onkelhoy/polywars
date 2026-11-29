import '@polywar/viewport';
import { MeshBuilder, upload } from '@papit/game-mesh';
import { Renderer } from '@polywar/renderer';
import { Painterly } from '@polywar/painterly';

// a few lit shapes, filtered by the pass
const $ = s => document.querySelector(s);
const demo = $('#view');
await demo.ready;
const gl = demo.gl, renderer = new Renderer(demo.layer), paint = new Painterly(demo.layer);
const box = color => upload(gl, new MeshBuilder().box(color, {}).build());
const ball = color => upload(gl, new MeshBuilder().sphere(color, {}, 2).build());
const at = (x, y, z, sx, sy, sz) => [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, x, y, z, 1];
const parts = [
    [box([.35, .55, .3]), at(0, -.05, 0, 12, .1, 12)],
    [box([.75, .72, .66]), at(-2, 1, -1, 1.5, 2, 1.5)],
    [box([.55, .4, .25]), at(1, .5, 1, 1, 1, 1)],
    [ball([.4, .8, .6]), at(1.5, 1, -1.5, 2, 2, 2)],
    [ball([.8, .4, .3]), at(-1, .6, 2, 1.2, 1.2, 1.2)],
];
demo.draw = camera => {
    const o = paint.options;
    o.mode = $('#mode').value;
    for (const k of ['radius', 'sharpness', 'alpha', 'shift', 'saturation', 'posterize', 'size', 'jitter', 'stretch', 'ragged', 'amount']) o[k] = Number($('#' + k).value);
    const on = $('#on').checked;
    if (on) paint.begin();
    renderer.begin(camera, demo.background);
    for (const [mesh, matrix] of parts) renderer.draw(mesh, matrix);
    if (on) paint.end(camera);
};
demo.look([6, 5, 7], [0, .7, 0]);
