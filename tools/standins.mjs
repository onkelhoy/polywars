// Writes the far stand-in pieces for kit houses (stretched per house by its matrix):
//   standin/Block.glb  unit box x -.5...5, y 0..1, z -.5...5, plaster (takes the wall paint)
//   standin/Roof.glb   unit gable roof: ridge along x, x -.5...5, y 0..1 (eaves at 0, ridge at 1), z -.5...5, tiles + plaster gables
// node tools/standins.mjs
import fs from 'fs';
const out = 'assets/models/buildings/modular-village/standin';
const PLASTER = [.94, .89, .82, 1], TILE = [.58, .27, .19, 1];

function glb(prims) {
    // prims: [{ color, tris: [[x,y,z]x3]... }] flat shaded
    const bin = [], views = [], accessors = [], meshes = [{ primitives: [] }], materials = [];
    let offset = 0;
    const push = (arr, target) => { const b = Buffer.from(new Float32Array(arr).buffer); views.push({ buffer: 0, byteOffset: offset, byteLength: b.length, target }); bin.push(b); offset += b.length; return views.length - 1; };
    prims.forEach((p, i) => {
        const pos = [], nor = [];
        for (const [a, b, c] of p.tris) {
            const u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]);
            const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n);
            for (const v of [a, b, c]) { pos.push(...v); nor.push(...n.map(x => x / l)); }
        }
        const min = [0, 1, 2].map(k => Math.min(...pos.filter((_, j) => j % 3 === k))), max = [0, 1, 2].map(k => Math.max(...pos.filter((_, j) => j % 3 === k)));
        accessors.push({ bufferView: push(pos, 34962), componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max });
        accessors.push({ bufferView: push(nor, 34962), componentType: 5126, count: nor.length / 3, type: 'VEC3' });
        materials.push({ name: p.name, pbrMetallicRoughness: { baseColorFactor: p.color, metallicFactor: 0, roughnessFactor: 1 } });
        meshes[0].primitives.push({ attributes: { POSITION: i * 2, NORMAL: i * 2 + 1 }, material: i });
    });
    const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes, materials, accessors, bufferViews: views, buffers: [{ byteLength: offset }] };
    let j = Buffer.from(JSON.stringify(json)); j = Buffer.concat([j, Buffer.alloc((4 - j.length % 4) % 4, 32)]);
    const b = Buffer.concat(bin), head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
    head.writeUInt32LE(0x46546C67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + j.length + 8 + b.length, 8);
    jh.writeUInt32LE(j.length, 0); jh.writeUInt32LE(0x4E4F534A, 4); bh.writeUInt32LE(b.length, 0); bh.writeUInt32LE(0x004E4942, 4);
    return Buffer.concat([head, jh, j, bh, b]);
}
const quad = (a, b, c, d) => [[a, b, c], [a, c, d]];
const h = .5;
// box: counter-clockwise seen from outside
const box = [
    ...quad([-h, 0, h], [h, 0, h], [h, 1, h], [-h, 1, h]), ...quad([h, 0, -h], [-h, 0, -h], [-h, 1, -h], [h, 1, -h]),
    ...quad([h, 0, h], [h, 0, -h], [h, 1, -h], [h, 1, h]), ...quad([-h, 0, -h], [-h, 0, h], [-h, 1, h], [-h, 1, -h]),
];
fs.writeFileSync(`${out}/Block.glb`, glb([{ name: 'Stucco', color: PLASTER, tris: box }]));
// roof: slopes out .08 past the walls, gables plaster
const o = .58;
const slopes = [...quad([-o, 0, o], [o, 0, o], [o, 1, 0], [-o, 1, 0]), ...quad([o, 0, -o], [-o, 0, -o], [-o, 1, 0], [o, 1, 0])];
const gables = [[[h, 0, h], [h, 0, -h], [h, 1, 0]], [[-h, 0, -h], [-h, 0, h], [-h, 1, 0]]];
fs.writeFileSync(`${out}/Roof.glb`, glb([{ name: 'Red_Roof', color: TILE, tris: slopes }, { name: 'Stucco', color: PLASTER, tris: gables }]));
console.log('wrote', out);
